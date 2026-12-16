//! Núcleo nativo de vsdroid.
//!
//! Sin dependencias de Android: se compila y testea en cualquier host con Rust.
//! La capa `vsdroid-jni` expone estas funciones a la app Kotlin.

pub mod buffer;
pub mod error;
pub mod fsio;
pub mod language;
pub mod search;
pub mod workspace;

pub use error::CoreError;

/// Versión del crate, reportada por `NativeCore.nativeVersion`.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
