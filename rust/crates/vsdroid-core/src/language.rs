//! Detección de lenguaje por nombre de archivo o extensión.
//!
//! Devuelve identificadores estables que la UI usa para el modo del editor.

pub fn detect_language(path: &str) -> &'static str {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let lower = name.to_ascii_lowercase();

    match lower.as_str() {
        "makefile" | "gnumakefile" => return "makefile",
        "dockerfile" | "containerfile" => return "dockerfile",
        "cmakelists.txt" | "cmake" => return "cmake",
        "cargo.toml" | "pyproject.toml" => return "toml",
        ".gitignore" | ".gitattributes" | ".dockerignore" => return "ignore",
        ".bashrc" | ".zshrc" | ".profile" => return "shell",
        _ => {}
    }

    let ext = match lower.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => ext,
        _ => return "plaintext",
    };

    match ext {
        "rs" => "rust",
        "kt" | "kts" => "kotlin",
        "java" => "java",
        "js" | "mjs" | "cjs" => "javascript",
        "ts" | "mts" | "cts" => "typescript",
        "tsx" => "tsx",
        "jsx" => "jsx",
        "json" | "jsonc" => "json",
        "md" | "markdown" => "markdown",
        "py" => "python",
        "c" | "h" => "c",
        "cpp" | "cc" | "cxx" | "hpp" | "hh" | "hxx" => "cpp",
        "go" => "go",
        "html" | "htm" => "html",
        "css" => "css",
        "scss" => "scss",
        "xml" | "svg" => "xml",
        "yaml" | "yml" => "yaml",
        "toml" => "toml",
        "sh" | "bash" | "zsh" => "shell",
        "sql" => "sql",
        "swift" => "swift",
        "rb" => "ruby",
        "php" => "php",
        "lua" => "lua",
        "gradle" => "groovy",
        "properties" | "ini" | "conf" | "cfg" => "properties",
        "bat" | "cmd" => "bat",
        "txt" | "log" => "plaintext",
        _ => "plaintext",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_by_extension() {
        assert_eq!(detect_language("/w/src/main.rs"), "rust");
        assert_eq!(detect_language("C:\\proj\\Main.kt"), "kotlin");
        assert_eq!(detect_language("app/build.gradle"), "groovy");
        assert_eq!(detect_language("README.MD"), "markdown");
        assert_eq!(detect_language("config.yaml"), "yaml");
        assert_eq!(detect_language("component.tsx"), "tsx");
    }

    #[test]
    fn detects_by_special_name() {
        assert_eq!(detect_language("Makefile"), "makefile");
        assert_eq!(detect_language("/repo/Dockerfile"), "dockerfile");
        assert_eq!(detect_language("Cargo.toml"), "toml");
        assert_eq!(detect_language(".gitignore"), "ignore");
    }

    #[test]
    fn unknown_is_plaintext() {
        assert_eq!(detect_language("archive.bin"), "plaintext");
        assert_eq!(detect_language("LICENSE"), "plaintext");
        assert_eq!(detect_language(""), "plaintext");
        assert_eq!(detect_language(".env"), "plaintext");
    }
}
