package com.vsdroid

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback

/**
 * Host nativo: un WebView que carga el frontend TypeScript empaquetado en
 * `assets/web/` y lo conecta al núcleo Rust mediante [Bridge].
 */
class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var bridge: Bridge

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val workspaceRoot = Workspace.prepare(applicationContext).absolutePath

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0E1116"))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                // Solo se cargan assets propios (file:///android_asset); sin acceso a archivos del dispositivo.
                allowFileAccess = false
                allowContentAccess = false
                databaseEnabled = false
                cacheMode = WebSettings.LOAD_NO_CACHE
                textZoom = 100
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val url = request?.url?.toString() ?: return true
                    return !url.startsWith("file:///android_asset/")
                }
            }
            this@MainActivity.bridge = Bridge(applicationContext, this, workspaceRoot)
            addJavascriptInterface(this@MainActivity.bridge, "AndroidBridge")
            loadUrl("file:///android_asset/web/index.html")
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
}
