//! Árbol de archivos del workspace para el explorador de la app.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::CoreError;

/// Nombres ignorados al recorrer el workspace.
pub const DEFAULT_IGNORED: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "target",
    "build",
    ".gradle",
    ".idea",
    ".cache",
    "dist",
    "__pycache__",
    ".dart_tool",
    "venv",
    ".venv",
];

pub const MAX_CHILDREN_PER_DIR: usize = 500;
pub const MAX_TREE_DEPTH: usize = 8;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<FileNode>>,
}

pub fn is_ignored(name: &str) -> bool {
    DEFAULT_IGNORED.iter().any(|ignored| *ignored == name)
}

/// Lista el árbol de `root` hasta `max_depth` niveles (limitado a `MAX_TREE_DEPTH`).
/// En el nivel más profundo los directorios quedan sin `children` (`None`).
pub fn list_tree(root: &str, max_depth: usize) -> Result<FileNode, CoreError> {
    let root_path = Path::new(root);
    let meta = fs::metadata(root_path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => CoreError::NotFound(root.to_string()),
        _ => CoreError::io(root, e),
    })?;
    if !meta.is_dir() {
        return Err(CoreError::NotADirectory(root.to_string()));
    }
    let depth = max_depth.min(MAX_TREE_DEPTH);
    let name = root_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| root_path.to_string_lossy().into_owned());
    let children = if depth == 0 {
        None
    } else {
        Some(read_children(root_path, depth))
    };
    Ok(FileNode {
        name,
        path: root_path.to_string_lossy().into_owned(),
        is_dir: true,
        children,
    })
}

fn read_children(dir: &Path, depth_left: usize) -> Vec<FileNode> {
    if depth_left == 0 {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut collected: Vec<(bool, String, FileNode)> = Vec::new();
    for entry in entries.flatten() {
        if collected.len() >= MAX_CHILDREN_PER_DIR {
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
        let is_dir = meta.is_dir();
        let children = if is_dir && depth_left > 1 {
            Some(read_children(&path, depth_left - 1))
        } else {
            None
        };
        let node = FileNode {
            name: name.clone(),
            path: path.to_string_lossy().into_owned(),
            is_dir,
            children,
        };
        collected.push((is_dir, name, node));
    }
    collected.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| a.1.to_lowercase().cmp(&b.1.to_lowercase()))
            .then_with(|| a.1.cmp(&b.1))
    });
    collected.into_iter().map(|(_, _, node)| node).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static COUNTER: AtomicU64 = AtomicU64::new(0);

    fn scratch_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "vsdroid-ws-{tag}-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn tree_sorted_dirs_first_and_ignores() {
        let dir = scratch_dir("sort");
        fs::create_dir_all(dir.join("src").join("nested")).unwrap();
        fs::create_dir_all(dir.join("node_modules").join("pkg")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        fs::write(dir.join("zeta.txt"), "z").unwrap();
        fs::write(dir.join("Alpha.txt"), "a").unwrap();
        fs::write(dir.join("src").join("main.rs"), "fn main() {}").unwrap();
        fs::write(dir.join("src").join("nested").join("deep.txt"), "d").unwrap();

        let root = list_tree(dir.to_string_lossy().as_ref(), 4).unwrap();
        let top = root.children.as_ref().unwrap();
        let names: Vec<&str> = top.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["src", "Alpha.txt", "zeta.txt"]);

        let src = &top[0];
        assert!(src.children.as_ref().unwrap().iter().any(|n| n.name == "main.rs"));
        assert!(src.children.as_ref().unwrap().iter().any(|n| n.name == "nested"));
        assert!(!names.contains(&"node_modules"));
        assert!(!names.contains(&".git"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn depth_limits_children() {
        let dir = scratch_dir("depth");
        fs::create_dir_all(dir.join("a").join("b").join("c")).unwrap();
        let root = list_tree(dir.to_string_lossy().as_ref(), 1).unwrap();
        let a = root.children.as_ref().unwrap().iter().find(|n| n.name == "a").unwrap();
        assert!(a.children.is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn errors_on_missing_and_file() {
        let dir = scratch_dir("errors");
        let file = dir.join("file.txt");
        fs::write(&file, "x").unwrap();
        assert!(matches!(
            list_tree(file.to_string_lossy().as_ref(), 2),
            Err(CoreError::NotADirectory(_))
        ));
        let missing = dir.join("missing");
        assert!(matches!(
            list_tree(missing.to_string_lossy().as_ref(), 2),
            Err(CoreError::NotFound(_))
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn skips_symlinks() {
        let dir = scratch_dir("symlink");
        fs::create_dir_all(dir.join("real")).unwrap();
        fs::write(dir.join("real").join("a.txt"), "a").unwrap();
        std::os::unix::fs::symlink(dir.join("real"), dir.join("link")).unwrap();
        let root = list_tree(dir.to_string_lossy().as_ref(), 2).unwrap();
        let names: Vec<&str> = root
            .children
            .as_ref()
            .unwrap()
            .iter()
            .map(|n| n.name.as_str())
            .collect();
        assert_eq!(names, vec!["real"]);
        let _ = fs::remove_dir_all(&dir);
    }
}
