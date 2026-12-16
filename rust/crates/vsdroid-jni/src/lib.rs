//! Puente JNI: expone `com.vsdroid.core.NativeCore` a la app Android.
//!
//! Todas las funciones devuelven un string JSON con forma
//! `{"ok":true,"data":...}` o `{"ok":false,"error":"..."}`.

use std::panic::{catch_unwind, AssertUnwindSafe};

use jni::objects::{JObject, JString};
use jni::sys::{jboolean, jint, jstring};
use jni::JNIEnv;
use serde::Serialize;
use vsdroid_core::error::CoreError;
use vsdroid_core::search::{self, SearchOptions};
use vsdroid_core::{fsio, language, workspace, VERSION};

const FALLBACK_ERROR: &str = r#"{"ok":false,"error":"fallo interno serializando la respuesta"}"#;

#[derive(Serialize)]
struct OkEnvelope<T: Serialize> {
    ok: bool,
    data: T,
}

#[derive(Serialize)]
struct ErrEnvelope<'a> {
    ok: bool,
    error: &'a str,
}

fn respond(env: JNIEnv<'_>, outcome: Result<String, String>) -> jstring {
    let json = match outcome {
        Ok(json) => json,
        Err(error) => serde_json::to_string(&ErrEnvelope { ok: false, error: &error })
            .unwrap_or_else(|_| FALLBACK_ERROR.to_string()),
    };
    match env.new_string(&json) {
        Ok(s) => s.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

/// Ejecuta `f` capturando pánicos; siempre devuelve JSON válido.
fn guarded<T: Serialize>(
    env: JNIEnv<'_>,
    f: impl FnOnce() -> Result<T, CoreError>,
) -> jstring {
    let outcome = match catch_unwind(AssertUnwindSafe(f)) {
        Ok(Ok(data)) => serde_json::to_string(&OkEnvelope { ok: true, data })
            .map_err(|e| format!("no se pudo serializar la respuesta: {e}")),
        Ok(Err(err)) => Err(err.to_string()),
        Err(_) => Err("panic interno en vsdroid-core".to_string()),
    };
    respond(env, outcome)
}

fn jstring_arg(env: &mut JNIEnv<'_>, value: &JString<'_>) -> Result<String, CoreError> {
    env.get_string(value)
        .map(|s| s.into())
        .map_err(|e| CoreError::Invalid(format!("argumento JNI inválido: {e}")))
}

#[no_mangle]
pub extern "system" fn Java_com_vsdroid_core_NativeCore_nativeVersion(
    env: JNIEnv<'_>,
    _this: JObject<'_>,
) -> jstring {
    guarded(env, || Ok(VERSION))
}

#[no_mangle]
pub extern "system" fn Java_com_vsdroid_core_NativeCore_nativeListTree(
    mut env: JNIEnv<'_>,
    _this: JObject<'_>,
    root: JString<'_>,
    max_depth: jint,
) -> jstring {
    let root = match jstring_arg(&mut env, &root) {
        Ok(s) => s,
        Err(e) => return respond(env, Err(e.to_string())),
    };
    let depth = max_depth.max(0) as usize;
    guarded(env, || workspace::list_tree(&root, depth))
}

#[no_mangle]
pub extern "system" fn Java_com_vsdroid_core_NativeCore_nativeReadFile(
    mut env: JNIEnv<'_>,
    _this: JObject<'_>,
    path: JString<'_>,
) -> jstring {
    let path = match jstring_arg(&mut env, &path) {
        Ok(s) => s,
        Err(e) => return respond(env, Err(e.to_string())),
    };
    guarded(env, || fsio::read_text_file(&path))
}

#[no_mangle]
pub extern "system" fn Java_com_vsdroid_core_NativeCore_nativeWriteFile(
    mut env: JNIEnv<'_>,
    _this: JObject<'_>,
    path: JString<'_>,
    content: JString<'_>,
) -> jstring {
    let path = match jstring_arg(&mut env, &path) {
        Ok(s) => s,
        Err(e) => return respond(env, Err(e.to_string())),
    };
    let content = match jstring_arg(&mut env, &content) {
        Ok(s) => s,
        Err(e) => return respond(env, Err(e.to_string())),
    };
    guarded(env, || fsio::write_text_file(&path, &content))
}

#[no_mangle]
pub extern "system" fn Java_com_vsdroid_core_NativeCore_nativeSearch(
    mut env: JNIEnv<'_>,
    _this: JObject<'_>,
    root: JString<'_>,
    query: JString<'_>,
    case_sensitive: jboolean,
    use_regex: jboolean,
    max_results: jint,
) -> jstring {
    let root = match jstring_arg(&mut env, &root) {
        Ok(s) => s,
        Err(e) => return respond(env, Err(e.to_string())),
    };
    let query = match jstring_arg(&mut env, &query) {
        Ok(s) => s,
        Err(e) => return respond(env, Err(e.to_string())),
    };
    let options = SearchOptions {
        case_sensitive: case_sensitive != 0,
        use_regex: use_regex != 0,
        max_results: if max_results <= 0 {
            search::DEFAULT_MAX_RESULTS
        } else {
            max_results as usize
        },
    };
    guarded(env, || search::search_workspace(&root, &query, &options))
}

#[no_mangle]
pub extern "system" fn Java_com_vsdroid_core_NativeCore_nativeLanguage(
    mut env: JNIEnv<'_>,
    _this: JObject<'_>,
    path: JString<'_>,
) -> jstring {
    let path = match jstring_arg(&mut env, &path) {
        Ok(s) => s,
        Err(e) => return respond(env, Err(e.to_string())),
    };
    guarded(env, || Ok(language::detect_language(&path)))
}
