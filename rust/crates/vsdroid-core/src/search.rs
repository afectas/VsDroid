//! Búsqueda de texto recursiva en el workspace.

use std::fs;
use std::path::Path;

use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::workspace::{is_ignored, MAX_CHILDREN_PER_DIR};

pub const DEFAULT_MAX_RESULTS: usize = 500;
pub const HARD_MAX_RESULTS: usize = 5000;
pub const DEFAULT_MAX_FILE_BYTES: u64 = 1_000_000;
const BINARY_PROBE_BYTES: usize = 8192;
const PREVIEW_MAX_CHARS: usize = 160;
const PREVIEW_LEAD: usize = 40;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SearchOptions {
    pub case_sensitive: bool,
    pub use_regex: bool,
    pub max_results: usize,
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self {
            case_sensitive: false,
            use_regex: false,
            max_results: DEFAULT_MAX_RESULTS,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SearchHit {
    pub path: String,
    /// 1-based.
    pub line: u32,
    /// 1-based, en caracteres dentro de la línea.
    pub column: u32,
    /// Longitud del match en caracteres.
    pub length: u32,
    pub preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct SearchOutcome {
    pub hits: Vec<SearchHit>,
    pub files_scanned: usize,
    pub limit_reached: bool,
}

/// Compila la consulta en regex (literal escapada o regex del usuario).
pub fn build_matcher(query: &str, options: &SearchOptions) -> Result<Regex, CoreError> {
    if query.is_empty() {
        return Err(CoreError::Invalid("consulta de búsqueda vacía".into()));
    }
    let pattern = if options.use_regex {
        query.to_string()
    } else {
        regex::escape(query)
    };
    RegexBuilder::new(&pattern)
        .case_insensitive(!options.case_sensitive)
        .size_limit(2 * 1024 * 1024)
        .build()
        .map_err(|e| CoreError::Invalid(format!("regex inválida: {e}")))
}

fn char_index(line: &str, byte_idx: usize) -> usize {
    line[..byte_idx].chars().count()
}

fn make_preview(line: &str, start_byte: usize, end_byte: usize) -> String {
    let chars: Vec<char> = line.chars().collect();
    let total = chars.len();
    if total <= PREVIEW_MAX_CHARS {
        return line.trim().replace('\t', " ");
    }
    let start = char_index(line, start_byte);
    let end = char_index(line, end_byte);
    let mut window_start = start.saturating_sub(PREVIEW_LEAD);
    let mut window_end = (window_start + PREVIEW_MAX_CHARS).min(total);
    if end > window_end {
        window_start = end.saturating_sub(PREVIEW_MAX_CHARS / 2);
        window_end = (window_start + PREVIEW_MAX_CHARS).min(total);
    }
    let mut out = String::new();
    if window_start > 0 {
        out.push('…');
    }
    out.extend(chars[window_start..window_end].iter().map(|c| if *c == '\t' { ' ' } else { *c }));
    if window_end < total {
        out.push('…');
    }
    out
}

/// Busca todas las coincidencias no vacías de `regex` en `text`.
pub fn search_in_text(path: &str, text: &str, regex: &Regex, cap: usize) -> Vec<SearchHit> {
    let mut hits = Vec::new();
    if cap == 0 {
        return hits;
    }
    for (line_idx, line) in text.lines().enumerate() {
        for m in regex.find_iter(line) {
            if m.start() == m.end() {
                continue;
            }
            let column = char_index(line, m.start()) as u32 + 1;
            let length = line[m.start()..m.end()].chars().count() as u32;
            hits.push(SearchHit {
                path: path.to_string(),
                line: line_idx as u32 + 1,
                column,
                length,
                preview: make_preview(line, m.start(), m.end()),
            });
            if hits.len() >= cap {
                return hits;
            }
        }
    }
    hits
}

/// Recorre `root` buscando la consulta en archivos de texto.
pub fn search_workspace(
    root: &str,
    query: &str,
    options: &SearchOptions,
) -> Result<SearchOutcome, CoreError> {
    let regex = build_matcher(query, options)?;
    let root_path = Path::new(root);
    let meta = fs::metadata(root_path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => CoreError::NotFound(root.to_string()),
        _ => CoreError::io(root, e),
    })?;
    if !meta.is_dir() {
        return Err(CoreError::NotADirectory(root.to_string()));
    }
    let max_results = if options.max_results == 0 {
        DEFAULT_MAX_RESULTS
    } else {
        options.max_results.min(HARD_MAX_RESULTS)
    };
    let mut outcome = SearchOutcome::default();
    walk(root_path, &regex, max_results, &mut outcome);
    Ok(outcome)
}

fn walk(dir: &Path, regex: &Regex, max_results: usize, out: &mut SearchOutcome) {
    if out.limit_reached {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|entry| entry.file_name());
    let mut visited = 0usize;
    for entry in entries {
        if visited >= MAX_CHILDREN_PER_DIR {
            break;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_ignored(&name) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        visited += 1;
        if meta.is_dir() {
            walk(&path, regex, max_results, out);
            if out.limit_reached {
                return;
            }
            continue;
        }
        if !meta.is_file() || meta.len() > DEFAULT_MAX_FILE_BYTES {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if bytes[..bytes.len().min(BINARY_PROBE_BYTES)].contains(&0) {
            continue;
        }
        let Ok(text) = String::from_utf8(bytes) else {
            continue;
        };
        out.files_scanned += 1;
        let remaining = max_results.saturating_sub(out.hits.len());
        let display_path = path.to_string_lossy().into_owned();
        let hits = search_in_text(&display_path, &text, regex, remaining + 1);
        if hits.len() > remaining {
            out.hits.extend(hits.into_iter().take(remaining));
            out.limit_reached = true;
            return;
        }
        out.hits.extend(hits);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static COUNTER: AtomicU64 = AtomicU64::new(0);

    fn scratch_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "vsdroid-search-{tag}-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn literal_case_insensitive_unicode() {
        let opts = SearchOptions::default();
        let regex = build_matcher("ñandú", &opts).unwrap();
        let text = "Un Ñandú corre\nen la pampa, un ñandú más\n";
        let hits = search_in_text("a.txt", text, &regex, 10);
        assert_eq!(hits.len(), 2);
        assert_eq!((hits[0].line, hits[0].column, hits[0].length), (1, 4, 5));
        assert_eq!((hits[1].line, hits[1].column, hits[1].length), (2, 17, 5));
        assert_eq!(hits[0].preview, "Un Ñandú corre");
    }

    #[test]
    fn case_sensitive_and_regex() {
        let opts = SearchOptions {
            case_sensitive: true,
            use_regex: false,
            max_results: 10,
        };
        let regex = build_matcher("TODO", &opts).unwrap();
        let hits = search_in_text("a.txt", "todo\nTODO\nTODO TODO\n", &regex, 10);
        assert_eq!(hits.len(), 3);
        assert_eq!((hits[0].line, hits[0].column), (2, 1));

        let regex_opts = SearchOptions {
            case_sensitive: true,
            use_regex: true,
            max_results: 10,
        };
        let regex = build_matcher(r"fn\s+\w+", &regex_opts).unwrap();
        let hits = search_in_text("b.rs", "fn main() {}\nfn helper() {}", &regex, 10);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].length, 7);
    }

    #[test]
    fn invalid_regex_is_reported() {
        let opts = SearchOptions {
            use_regex: true,
            ..Default::default()
        };
        let err = build_matcher("(unclosed", &opts).unwrap_err();
        assert!(matches!(err, CoreError::Invalid(_)));
        assert!(build_matcher("", &SearchOptions::default()).is_err());
    }

    #[test]
    fn preview_truncates_long_lines_around_match() {
        let opts = SearchOptions {
            case_sensitive: true,
            ..Default::default()
        };
        let regex = build_matcher("NEEDLE", &opts).unwrap();
        let line = format!("{}NEEDLE{}", "a".repeat(300), "b".repeat(300));
        let hits = search_in_text("x.txt", &line, &regex, 5);
        assert_eq!(hits.len(), 1);
        assert!(hits[0].preview.contains("NEEDLE"));
        assert!(hits[0].preview.chars().count() <= PREVIEW_MAX_CHARS + 2);
        assert!(hits[0].preview.starts_with('…'));
        assert!(hits[0].preview.ends_with('…'));
        assert_eq!(hits[0].column, 301);
    }

    #[test]
    fn workspace_search_skips_ignored_and_binary_and_respects_cap() {
        let dir = scratch_dir("walk");
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::create_dir_all(dir.join("node_modules")).unwrap();
        fs::write(dir.join("src").join("a.rs"), "let x = needle;\nneedle again\n").unwrap();
        fs::write(dir.join("src").join("b.txt"), "no match here\n").unwrap();
        fs::write(dir.join("node_modules").join("c.js"), "needle\n").unwrap();
        fs::write(dir.join("src").join("bin.dat"), b"needle\x00").unwrap();

        let opts = SearchOptions {
            case_sensitive: true,
            use_regex: false,
            max_results: 500,
        };
        let outcome = search_workspace(dir.to_string_lossy().as_ref(), "needle", &opts).unwrap();
        assert_eq!(outcome.hits.len(), 2);
        assert_eq!(outcome.files_scanned, 2);
        assert!(!outcome.limit_reached);
        assert!(outcome.hits.iter().all(|h| h.path.ends_with("a.rs")));

        let capped = SearchOptions {
            max_results: 1,
            ..opts
        };
        let outcome = search_workspace(dir.to_string_lossy().as_ref(), "needle", &capped).unwrap();
        assert_eq!(outcome.hits.len(), 1);
        assert!(outcome.limit_reached);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn workspace_search_errors() {
        let dir = scratch_dir("errors");
        let file = dir.join("f.txt");
        fs::write(&file, "x").unwrap();
        let opts = SearchOptions::default();
        assert!(matches!(
            search_workspace(file.to_string_lossy().as_ref(), "x", &opts),
            Err(CoreError::NotADirectory(_))
        ));
        assert!(matches!(
            search_workspace("no/existe/esta/ruta", "x", &opts),
            Err(CoreError::NotFound(_))
        ));
        let _ = fs::remove_dir_all(&dir);
    }
}
