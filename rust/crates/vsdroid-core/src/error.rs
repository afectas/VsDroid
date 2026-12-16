use std::fmt;

/// Errores del núcleo. El mensaje de `Display` se muestra tal cual en la UI.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoreError {
    Io { path: String, message: String },
    NotFound(String),
    NotADirectory(String),
    NotAFile(String),
    IsADirectory(String),
    Binary(String),
    InvalidUtf8(String),
    TooLarge { path: String, size: u64, limit: u64 },
    Invalid(String),
}

impl CoreError {
    pub fn io(path: impl Into<String>, err: std::io::Error) -> Self {
        CoreError::Io {
            path: path.into(),
            message: err.to_string(),
        }
    }
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            CoreError::Io { path, message } => write!(f, "error de E/S en {path}: {message}"),
            CoreError::NotFound(path) => write!(f, "no existe: {path}"),
            CoreError::NotADirectory(path) => write!(f, "no es un directorio: {path}"),
            CoreError::NotAFile(path) => write!(f, "no es un archivo: {path}"),
            CoreError::IsADirectory(path) => write!(f, "es un directorio: {path}"),
            CoreError::Binary(path) => write!(f, "archivo binario, no editable como texto: {path}"),
            CoreError::InvalidUtf8(path) => write!(f, "el archivo no es UTF-8 válido: {path}"),
            CoreError::TooLarge { path, size, limit } => {
                write!(f, "archivo demasiado grande ({size} bytes, límite {limit}): {path}")
            }
            CoreError::Invalid(message) => write!(f, "{message}"),
        }
    }
}

impl std::error::Error for CoreError {}
