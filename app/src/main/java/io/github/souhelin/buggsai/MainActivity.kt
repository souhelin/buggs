package io.github.souhelin.buggsai

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

class BuggsAndroidBridge {
    @JavascriptInterface
    fun fetchDuckDuckGo(rawUrl: String): String {
        if (rawUrl.length > 4096) return ""
        var current = rawUrl
        repeat(4) {
            val url = try { URL(current) } catch (_: Exception) { return "" }
            if (url.protocol != "https" || url.userInfo != null || url.host.lowercase() !in setOf(
                    "api.duckduckgo.com", "html.duckduckgo.com", "lite.duckduckgo.com", "duckduckgo.com"
                )) return ""
            val connection = try { url.openConnection() as HttpURLConnection } catch (_: Exception) { return "" }
            try {
                connection.requestMethod = "GET"
                connection.connectTimeout = 12000
                connection.readTimeout = 12000
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36")
                connection.setRequestProperty("Accept", "text/html,application/json;q=0.9,*/*;q=0.8")
                val code = connection.responseCode
                if (code in 300..399) {
                    current = connection.getHeaderField("Location") ?: return ""
                    if (current.startsWith("/")) current = URL(url, current).toString()
                    return@repeat
                }
                if (code !in 200..299) return ""
                val input = connection.inputStream
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    if (total > 1_000_000) return ""
                    output.write(buffer, 0, count)
                }
                return output.toString("UTF-8")
            } catch (_: Exception) {
                return ""
            } finally {
                connection.disconnect()
            }
        }
        return ""
    }
}

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.loadsImagesAutomatically = true
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            // The GGUF adapter may connect to a local HTTP llama-server.
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            addJavascriptInterface(BuggsAndroidBridge(), "BuggsAndroidBridge")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                    assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    if (uri.host == "appassets.androidplatform.net") return false
                    if (uri.scheme == "https" || uri.scheme == "http") {
                        try { startActivity(Intent(Intent.ACTION_VIEW, uri)) } catch (_: Exception) {}
                    }
                    return true
                }
            }
            webChromeClient = WebChromeClient()
            loadUrl("https://appassets.androidplatform.net/assets/index.html")
        }
        setContentView(webView)
    }

    @Deprecated("Deprecated in Android API")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }
}
