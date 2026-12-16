//! E/S de archivos de texto: lectura segura y escritura atómica.

use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::language;

pub const MAX_EDITOR_FILE_BYTES: u64 = 8 * 1024 * 1024;
const BINARY_PROBE_BYTES: usize = 8192;

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReadFileResult {
    pub path: String,
    pub text: String,
    pub language: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WriteFileResult {
    pub path: String,
    pub bytes: u64,
}

fn looks_binary(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(BINARY_PROBE_BYTES)].contains(&0)
}

/// Lee un archivo de texto UTF-8. Rechaza binarios, UTF-8 inválido y archivos
/// mayores que `MAX_EDITOR_FILE_BYTES`.
pub fn read_text_file(path: &str) -> Result<ReadFileResult, CoreError> {
    let meta = fs::metadata(path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => CoreError::NotFound(path.to_string()),
        _ => CoreError::io(path, e),
    })?;
    if !meta.is_file() {
        return Err(CoreError::NotAFile(path.to_string()));
    }
    if meta.len() > MAX_EDITOR_FILE_BYTES {
        return Err(CoreError::TooLarge {
            path: path.to_string(),
            size: meta.len(),
            limit: MAX_EDITOR_FILE_BYTES,
        });
    }
    let bytes = fs::read(path).map_err(|e| CoreError::io(path, e))?;
    if looks_binary(&bytes) {
        return Err(CoreError::Binary(path.to_string()));
    }
    let size = bytes.len() as u64;
    let text = String::from_utf8(bytes).map_err(|_| CoreError::InvalidUtf8(path.to_string()))?;
    Ok(ReadFileResult {
        path: path.to_string(),
        text,
        language: language::detect_language(path).to_string(),
        size,
    })
}

/// Escribe `content` de forma atómica: archivo temporal en el mismo directorio,
/// `fsync`, permisos del archivo original si existía, y `rename` sobre el destino.
pub fn write_text_file(path: &str, content: &str) -> Result<WriteFileResult, CoreError> {
    let target = Path::new(path);
    if target.is_dir() {
        return Err(CoreError::IsADirectory(path.to_string()));
    }
    let parent = match target.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let parent_meta = fs::metadata(parent).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => CoreError::NotFound(parent.to_string_lossy().into_owned()),
        _ => CoreError::io(parent.to_string_lossy().into_owned(), e),
    })?;
    if !parent_meta.is_dir() {
        return Err(CoreError::NotADirectory(
            parent.to_string_lossy().into_owned(),
        ));
    }
    let file_name = target
        .file_name()
        .ok_or_else(|| CoreError::Invalid(format!("ruta sin nombre de archivo: {path}")))?;
    let existing_perms = fs::metadata(target).ok().map(|m| m.permissions());
    let tmp_name = format!(
        ".{}.vsdroid-{}-{}.tmp",
        file_name.to_string_lossy(),
        std::process::id(),
        TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let tmp_path = parent.join(tmp_name);

    let attempt = (|| -> std::io::Result<()> {
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp_path)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        drop(file);
        if let Some(perms) = existing_perms {
            fs::set_permissions(&tmp_path, perms)?;
        }
        fs::rename(&tmp_path, target)?;
        Ok(())
    })();

    if let Err(err) = attempt {
        let _ = fs::remove_file(&tmp_path);
        return Err(CoreError::io(path, err));
    }

    Ok(WriteFileResult {
        path: path.to_string(),
        bytes: content.len() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn scratch_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "vsdroid-core-{tag}-{}-{}",
            std::process::id(),
            TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn roundtrip_write_read() {
        let dir = scratch_dir("roundtrip");
        let path = dir.join("main.rs");
        let path_str = path.to_string_lossy().into_owned();

        let written = write_text_file(&path_str, "fn main() {}\n").unwrap();
        assert_eq!(written.bytes, 13);

        let read = read_text_file(&path_str).unwrap();
        assert_eq!(read.text, "fn main() {}\n");
        assert_eq!(read.language, "rust");
        assert_eq!(read.size, 13);
        assert_eq!(read.path, path_str);

        // Sobrescribe y verifica que no queden temporales.
        write_text_file(&path_str, "fn main() {\n    println!(\"ok\");\n}\n").unwrap();
        let again = read_text_file(&path_str).unwrap();
        assert!(again.text.contains("println!"));
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".vsdroid-"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_binary_nul_byte() {
        let dir = scratch_dir("binary");
        let path = dir.join("data.bin");
        fs::write(&path, [0x41, 0x00, 0x42]).unwrap();
        let err = read_text_file(&path.to_string_lossy()).unwrap_err();
        assert!(matches!(err, CoreError::Binary(_)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_invalid_utf8() {
        let dir = scratch_dir("utf8");
        let path = dir.join("latin1.txt");
        fs::write(&path, [0x63, 0x61, 0x66, 0xE9]).unwrap();
        let err = read_text_file(&path.to_string_lossy()).unwrap_err();
        assert!(matches!(err, CoreError::InvalidUtf8(_)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_directory_and_missing() {
        let dir = scratch_dir("dirs");
        let err = read_text_file(&dir.to_string_lossy()).unwrap_err();
        assert!(matches!(err, CoreError::NotAFile(_)));
        let missing = dir.join("nope.txt");
        let err = read_text_file(&missing.to_string_lossy()).unwrap_err();
        assert!(matches!(err, CoreError::NotFound(_)));
        let err = write_text_file(&dir.to_string_lossy(), "x").unwrap_err();
        assert!(matches!(err, CoreError::IsADirectory(_)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_to_missing_parent_fails_cleanly() {
        let dir = scratch_dir("missing-parent");
        let path = dir.join("no").join("such.txt");
        let err = write_text_file(&path.to_string_lossy(), "x").unwrap_err();
        assert!(matches!(err, CoreError::NotFound(_)));
        let _ = fs::remove_dir_all(&dir);
    }
}
