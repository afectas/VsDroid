package com.vsdroid

import android.annotation.SuppressLint
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

/**
 * Host nativo: un WebView que sirve el workbench web de VS Code empaquetado en
 * `assets/vscode/` bajo el origen https://appassets.androidplatform.net y lo
 * conecta al sistema de archivos Android mediante [Bridge] y [WorkspaceFs].
 */
class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var bridge: Bridge

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val workspaceRoot = Workspace.prepare(applicationContext).absolutePath

        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#1F1F1F"))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                cacheMode = WebSettings.LOAD_DEFAULT
                textZoom = 100
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                    val url = request?.url ?: return errorResponse(400, "Bad Request")
                    if (
                        url.scheme == "https" &&
                        url.host == APP_HOST &&
                        url.path.orEmpty().startsWith(APP_PATH_PREFIX)
                    ) {
                        val response = assetLoader.shouldInterceptRequest(url)
                            ?: return errorResponse(404, "Not Found")
                        // Cross-origin isolation para SharedArrayBuffer en el
                        // worker de tsserver.web.js (@vscode/sync-api-service).
                        withCrossOriginIsolation(response)
                        return response
                    }
                    // Let the WebView resolve its internal schemes (blob:, data:, about:).
                    val scheme = url.scheme.orEmpty()
                    if (scheme != "http" && scheme != "https") {
                        return null
                    }
                    return errorResponse(403, "Forbidden")
                }

                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url ?: return true
                    val scheme = url.scheme.orEmpty()
                    if (scheme == "about" || scheme == "blob" || scheme == "data") {
                        return false
                    }
                    return !(
                        scheme == "https" &&
                        url.host == APP_HOST &&
                        url.path.orEmpty().startsWith(APP_PATH_PREFIX)
                    )
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    Log.d(
                        "vsdroid-web",
                        "${message.messageLevel()} ${message.sourceId()}:${message.lineNumber()} ${message.message()}",
                    )
                    return true
                }
            }
            this@MainActivity.bridge = Bridge(applicationContext, this, workspaceRoot)
            addJavascriptInterface(this@MainActivity.bridge, "AndroidBridge")
            loadUrl("https://$APP_HOST${APP_PATH_PREFIX}index.html")
        }
        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("(window.vsdroidBack && window.vsdroidBack()) || false") { result ->
                    if (result != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })
    }

    private fun withCrossOriginIsolation(response: WebResourceResponse) {
        val headers = HashMap(response.responseHeaders ?: emptyMap<String, String>())
        headers["Cross-Origin-Opener-Policy"] = "same-origin"
        headers["Cross-Origin-Embedder-Policy"] = "require-corp"
        headers["Cross-Origin-Resource-Policy"] = "same-origin"
        response.responseHeaders = headers
    }

    private fun errorResponse(status: Int, reason: String): WebResourceResponse =
        WebResourceResponse(
            "text/plain",
            "utf-8",
            status,
            reason,
            emptyMap<String, String>(),
            ByteArrayInputStream(ByteArray(0)),
        )

    override fun onDestroy() {
        if (::bridge.isInitialized) {
            bridge.shutdown()
        }
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("AndroidBridge")
            webView.destroy()
        }
        super.onDestroy()
    }

    private companion object {
        const val APP_HOST = "appassets.androidplatform.net"
        const val APP_PATH_PREFIX = "/assets/vscode/"
    }
}
