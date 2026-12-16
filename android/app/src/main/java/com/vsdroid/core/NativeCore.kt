package com.vsdroid.core

import org.json.JSONObject

/**
 * Puente con `libvsdroid_core.so` (crate vsdroid-jni).
 *
 * Todas las funciones devuelven un string JSON con forma
 * `{"ok":true,"data":...}` o `{"ok":false,"error":"..."}`. Si la librería
 * nativa no está empaquetada, se responde un error en vez de tumbar la app.
 */
object NativeCore {
    private val loadError: String? = try {
        System.loadLibrary("vsdroid_core")
        null
    } catch (t: Throwable) {
        t.message ?: "no se pudo cargar libvsdroid_core.so"
    }

    val isLoaded: Boolean
        get() = loadError == null

    fun version(): String = guarded { nativeVersion() }

    fun listTree(root: String, maxDepth: Int): String = guarded { nativeListTree(root, maxDepth) }

    fun readFile(path: String): String = guarded { nativeReadFile(path) }

    fun writeFile(path: String, content: String): String = guarded { nativeWriteFile(path, content) }

    fun search(
        root: String,
        query: String,
        caseSensitive: Boolean,
        useRegex: Boolean,
        maxResults: Int,
    ): String = guarded { nativeSearch(root, query, caseSensitive, useRegex, maxResults) }

    fun language(path: String): String = guarded { nativeLanguage(path) }

    private inline fun guarded(call: () -> String): String {
        val error = loadError
        if (error != null) return errorEnvelope(error)
        return try {
            call()
        } catch (t: Throwable) {
            errorEnvelope(t.message ?: t.javaClass.simpleName)
        }
    }

    private fun errorEnvelope(message: String): String =
        JSONObject().put("ok", false).put("error", message).toString()

    // Métodos de instancia del object (el segundo argumento JNI es jobject).
    private external fun nativeVersion(): String

    private external fun nativeListTree(root: String, maxDepth: Int): String

    private external fun nativeReadFile(path: String): String

    private external fun nativeWriteFile(path: String, content: String): String

    private external fun nativeSearch(
        root: String,
        query: String,
        caseSensitive: Boolean,
        useRegex: Boolean,
        maxResults: Int,
    ): String

    private external fun nativeLanguage(path: String): String
}
