package com.vsdroid

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

/**
 * Expone el núcleo nativo al frontend TypeScript vía WebView.
 *
 * `invoke(op, argsJson)` devuelve un id de petición; el resultado llega
 * después a `window.__vsdroidResolve(id, payloadJson)`. Las operaciones
 * corren en un hilo dedicado para no bloquear el hilo de UI.
 */
class Bridge(
    context: Context,
    private val webView: WebView,
    private val defaultWorkspacePath: String,
) {
    private val prefs = context.applicationContext.getSharedPreferences("vsdroid", Context.MODE_PRIVATE)
    private val workspaceFs = WorkspaceFs(defaultWorkspacePath)
    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val nextId = AtomicLong(1)

    @JavascriptInterface
    fun invoke(op: String, argsJson: String): String {
        val id = nextId.getAndIncrement()
        executor.execute {
            val payload = if (op.startsWith("fs")) {
                workspaceFs.dispatch(op, argsJson)
            } else {
                CoreBridge.dispatch(op, argsJson)
            }
            mainHandler.post {
                val script =
                    "window.__vsdroidResolve && window.__vsdroidResolve($id, ${JSONObject.quote(payload)})"
                webView.evaluateJavascript(script, null)
            }
        }
        return id.toString()
    }

    @JavascriptInterface
    fun defaultWorkspace(): String = defaultWorkspacePath

    @JavascriptInterface
    fun getPref(key: String): String? = prefs.getString(key, null)

    @JavascriptInterface
    fun setPref(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    fun shutdown() {
        executor.shutdownNow()
    }
}
