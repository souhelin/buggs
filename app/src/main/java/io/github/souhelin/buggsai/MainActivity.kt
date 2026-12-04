package io.github.souhelin.buggsai

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import com.tensai.llamakt.ChatMessage
import com.tensai.llamakt.LlamaEngine
import com.tensai.llamakt.SamplingParams
import com.tensai.llamakt.TokenCallback
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class BuggsAndroidBridge(private val activity: MainActivity) {
    private val executor = Executors.newSingleThreadExecutor()
    private val engineLock = Any()
    @Volatile private var engine: LlamaEngine? = null
    @Volatile private var loadedModelPath: String? = null

    private fun js(code: String) {
        activity.runOnUiThread { activity.webViewRef()?.evaluateJavascript(code, null) }
    }
    private fun jsString(value: String) = JSONObject.quote(value)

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
                val output = java.io.ByteArrayOutputStream()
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

    @JavascriptInterface
    fun pickModelFile() {
        activity.runOnUiThread { activity.launchModelPicker() }
    }

    fun onModelPickerCancelled() {
        js("window.BuggsNative && window.BuggsNative.onModelPickerCancelled()")
    }

    @JavascriptInterface
    fun selectedModelName(): String = activity.getPreferences(0).getString("gguf_model_name", "") ?: ""

    @JavascriptInterface
    fun isModelLoaded(): Boolean = engine != null && loadedModelPath == activity.getPreferences(0).getString("gguf_model_path", null)

    @JavascriptInterface
    fun isSystemDarkMode(): Boolean =
        (activity.resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES

    @JavascriptInterface
    fun loadSelectedModel() {
        val path = activity.getPreferences(0).getString("gguf_model_path", null)
        val name = selectedModelName()
        if (path.isNullOrBlank() || !File(path).isFile) {
            js("window.BuggsNative && window.BuggsNative.onModelLoadError('Escolha um arquivo GGUF primeiro.')")
            return
        }
        executor.execute {
            try {
                synchronized(engineLock) { engine?.free(); engine = null; loadedModelPath = null }
                js("window.BuggsNative && window.BuggsNative.onModelProgress('Preparando o modelo…')")
                val loaded = LlamaEngine()
                loaded.load(path = path, nGpuLayers = 0, nCtx = 2048, nThreads = 0)
                synchronized(engineLock) { engine = loaded; loadedModelPath = path }
                js("window.BuggsNative && window.BuggsNative.onModelLoaded(${jsString(name)})")
            } catch (e: Throwable) {
                engine = null
                loadedModelPath = null
                js("window.BuggsNative && window.BuggsNative.onModelLoadError(${jsString(e.message ?: "Falha ao carregar o modelo")})")
            }
        }
    }

    @JavascriptInterface
    fun generate(requestId: String, prompt: String, temperature: Double, maxTokens: Int) {
        executor.execute {
            try {
                // Resolve the engine on the worker, after earlier model changes.
                val active = engine ?: throw IllegalStateException("Nenhum modelo GGUF carregado.")
                val formatted = active.formatChat(listOf(ChatMessage("user", prompt)), enableThinking = false)
                val tokens = active.tokenize(formatted).size
                val available = 2048 - tokens - 32
                if (available < 64) throw IllegalArgumentException("A conversa excede o contexto do modelo. Envie uma mensagem menor ou inicie uma nova conversa.")
                var emitted = false
                val count = active.completion(formatted, SamplingParams(
                    nPredict = maxTokens.coerceIn(32, 2048).coerceAtMost(available),
                    temperature = temperature.toFloat().coerceIn(0f, 2f)
                ), TokenCallback { token ->
                    emitted = emitted || token.isNotEmpty()
                    js("window.BuggsNative && window.BuggsNative.onToken(${jsString(requestId)},${jsString(token)})")
                })
                if (count < 0 || (!emitted && count == 0)) throw IllegalStateException("O modelo não conseguiu gerar uma resposta. Tente uma mensagem menor ou outro GGUF.")
                js("window.BuggsNative && window.BuggsNative.onGenerationComplete(${jsString(requestId)})")
            } catch (e: Throwable) {
                js("window.BuggsNative && window.BuggsNative.onGenerationError(${jsString(requestId)},${jsString(e.message ?: "Erro na inferência GGUF")})")
            }
        }
    }

    @JavascriptInterface
    fun cancelGeneration() {
        synchronized(engineLock) { engine?.interrupt() }
    }

    fun onModelCopied(name: String, path: String, size: Long) {
        activity.getPreferences(0).edit()
            .putString("gguf_model_path", path)
            .putString("gguf_model_name", name)
            .apply()
        executor.execute { synchronized(engineLock) { engine?.free(); engine = null; loadedModelPath = null } }
        js("window.BuggsNative && window.BuggsNative.onModelSelected(${jsString(name)},$size)")
    }

    fun shutdown() {
        executor.execute { synchronized(engineLock) { engine?.free(); engine = null; loadedModelPath = null } }
        executor.shutdown()
    }
}

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private lateinit var bridge: BuggsAndroidBridge

    fun webViewRef(): WebView? = if (::webView.isInitialized) webView else null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        bridge = BuggsAndroidBridge(this)
        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.loadsImagesAutomatically = true
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            addJavascriptInterface(bridge, "BuggsAndroidBridge")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                    assetLoader.shouldInterceptRequest(request.url)
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    if (uri.host == "appassets.androidplatform.net") return false
                    if (uri.scheme == "https") {
                        try { startActivity(Intent(Intent.ACTION_VIEW, uri)) } catch (_: Exception) {}
                    }
                    return true
                }
            }
            webChromeClient = WebChromeClient()
            loadUrl("https://appassets.androidplatform.net/assets/index.html")
        }
        // Android 15 enforces edge-to-edge at targetSdk 35. Keep the web UI
        // inside system bars, display cutouts and the on-screen keyboard.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = FrameLayout(this).apply {
            addView(webView, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
            ))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        setContentView(root)
        ViewCompat.requestApplyInsets(root)
    }

    fun launchModelPicker() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/octet-stream", "application/x-gguf", "*/*"))
        }
        startActivityForResult(intent, 4317)
    }

    @Deprecated("Deprecated in Android API")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 4317) return
        if (resultCode != RESULT_OK) { bridge.onModelPickerCancelled(); return }
        val uri = data?.data ?: run { bridge.onModelPickerCancelled(); return }
        Thread {
            try {
                val name = queryDisplayName(uri)
                if (!name.lowercase().endsWith(".gguf")) throw IllegalArgumentException("Selecione um arquivo com extensão .gguf.")
                val modelDir = (getExternalFilesDirs("models").filterNotNull().maxByOrNull { it.usableSpace }
                    ?: File(filesDir, "models")).apply { mkdirs() }
                val target = File(modelDir, name.replace(Regex("[^A-Za-z0-9._-]"), "_"))
                val temp = File(modelDir, target.name + ".part")
                val expectedSize = queryFileSize(uri)
                if (expectedSize > 0 && modelDir.usableSpace < expectedSize + 128L * 1024L * 1024L) {
                    throw IllegalStateException("Espaço insuficiente para importar o GGUF. Libere espaço e tente novamente.")
                }
                try {
                    contentResolver.openInputStream(uri)?.use { input ->
                        FileOutputStream(temp).use { output ->
                            val buffer = ByteArray(1024 * 1024)
                            while (true) {
                                val n = input.read(buffer)
                                if (n < 0) break
                                output.write(buffer, 0, n)
                            }
                            output.fd.sync()
                        }
                    } ?: throw IllegalStateException("Não foi possível ler o arquivo selecionado.")
                    if (!temp.renameTo(target)) {
                        temp.copyTo(target, overwrite = true)
                        temp.delete()
                    }
                } catch (e: Exception) {
                    temp.delete()
                    throw e
                }
                runOnUiThread { bridge.onModelCopied(name, target.absolutePath, target.length()) }
            } catch (e: Exception) {
                runOnUiThread {
                    webView.evaluateJavascript("window.BuggsNative && window.BuggsNative.onModelLoadError(${JSONObject.quote(e.message ?: "Falha ao importar arquivo")})", null)
                }
            }
        }.start()
    }

    private fun queryDisplayName(uri: Uri): String {
        var cursor: Cursor? = null
        return try {
            cursor = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            if (cursor != null && cursor.moveToFirst()) cursor.getString(0) ?: "modelo.gguf" else "modelo.gguf"
        } finally {
            cursor?.close()
        }
    }

    private fun queryFileSize(uri: Uri): Long {
        var cursor: Cursor? = null
        return try {
            cursor = contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)
            if (cursor != null && cursor.moveToFirst()) {
                val column = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (column >= 0) cursor.getLong(column) else -1L
            } else -1L
        } finally {
            cursor?.close()
        }
    }

    @Deprecated("Deprecated in Android API")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::bridge.isInitialized) bridge.shutdown()
        if (::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }
}
