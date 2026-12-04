package io.github.souhelin.buggsai

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.tensai.llamakt.ChatMessage
import com.tensai.llamakt.LlamaEngine
import com.tensai.llamakt.SamplingParams
import com.tensai.llamakt.TokenCallback
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.Executors

private data class Message(val role: String, val text: String)

/** Native chat. The legacy screen remains available while its other features are migrated. */
class NativeChatActivity : ComponentActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private val engineLock = Any()
    private var engine: LlamaEngine? = null
    @Volatile private var alive = true
    private var busy by mutableStateOf(false)
    private var loaded by mutableStateOf(false)
    private var status by mutableStateOf("")
    private var modelName by mutableStateOf("")
    private val messages = mutableStateListOf<Message>()
    private val modelPrefs by lazy { getSharedPreferences("MainActivity", MODE_PRIVATE) }
    private val chatPrefs by lazy { getSharedPreferences("native_chat", MODE_PRIVATE) }

    private val picker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !busy) importModel(uri)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        modelName = modelPrefs.getString("gguf_model_name", "") ?: ""
        status = if (modelName.isEmpty()) "Escolha um modelo GGUF para começar" else "Modelo selecionado: $modelName"
        restoreChat()
        setContent { BuggsTheme { ChatScreen() } }
    }

    override fun onResume() {
        super.onResume()
        if (!loaded && !busy) {
            modelName = modelPrefs.getString("gguf_model_name", "") ?: ""
            status = if (modelName.isEmpty()) "Escolha um modelo GGUF para começar" else "Modelo selecionado: $modelName"
        }
    }

    private fun ui(action: () -> Unit) { runOnUiThread { if (alive) action() } }

    private fun importModel(uri: Uri) {
        busy = true
        status = "Importando modelo…"
        worker.execute {
            var temp: File? = null
            try {
                val name = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                } ?: "modelo.gguf"
                require(name.endsWith(".gguf", true)) { "Selecione um arquivo com extensão .gguf." }
                val directory = (getExternalFilesDirs("models").filterNotNull().maxByOrNull { it.usableSpace }
                    ?: File(filesDir, "models")).apply { mkdirs() }
                val expected = contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use {
                    if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else -1L
                } ?: -1L
                require(expected <= 0 || directory.usableSpace > expected + 128L * 1024 * 1024) { "Espaço insuficiente para importar o modelo." }
                temp = File(directory, "${UUID.randomUUID()}.part")
                val target = File(directory, temp.name.removeSuffix(".part") + ".gguf")
                contentResolver.openInputStream(uri)?.use { input ->
                    FileOutputStream(temp).use { out -> input.copyTo(out); out.fd.sync() }
                } ?: error("Não foi possível ler o arquivo selecionado.")
                check(temp.length() > 0 && temp.renameTo(target)) { "Não foi possível salvar o modelo." }
                temp = null
                synchronized(engineLock) { engine?.free(); engine = null }
                modelPrefs.edit().putString("gguf_model_path", target.absolutePath).putString("gguf_model_name", name).apply()
                ui { modelName = name; loaded = false; busy = false; status = "Arquivo selecionado: $name. Toque em Carregar." }
            } catch (e: Exception) {
                temp?.delete()
                ui { busy = false; status = e.message ?: "Falha ao importar modelo." }
            }
        }
    }

    private fun loadModel() {
        if (busy) return
        val path = modelPrefs.getString("gguf_model_path", null)
        if (path == null || !File(path).isFile) { status = "Escolha um arquivo GGUF primeiro."; return }
        busy = true; status = "Carregando modelo no aparelho…"
        worker.execute {
            try {
                synchronized(engineLock) { engine?.free(); engine = null }
                val next = LlamaEngine()
                try { next.load(path = path, nGpuLayers = 0, nCtx = 2048, nThreads = 0) }
                catch (e: Throwable) { next.free(); throw e }
                synchronized(engineLock) { engine = next }
                ui { loaded = true; busy = false; status = "Modelo pronto: $modelName" }
            } catch (e: Throwable) {
                ui { loaded = false; busy = false; status = "Falha ao carregar GGUF: ${e.message ?: "arquivo incompatível ou memória insuficiente"}" }
            }
        }
    }

    private fun send(text: String) {
        if (busy || !loaded || text.isBlank()) return
        val clean = text.trim()
        messages.add(Message("user", clean))
        messages.add(Message("assistant", ""))
        val answerIndex = messages.lastIndex
        val conversation = messages.dropLast(1).takeLast(6).map { ChatMessage(it.role, it.text) }
        busy = true; status = "Preparando resposta…"; saveChat()
        worker.execute {
            try {
                val active = synchronized(engineLock) { engine } ?: error("Carregue o modelo novamente.")
                // Drop the oldest turns first, but never silently cut the latest question.
                var turns = conversation
                var formatted = active.formatChat(turns, enableThinking = false)
                var remaining = 2048 - active.tokenize(formatted).size - 32
                while (remaining < 128 && turns.size > 1) {
                    turns = turns.drop(2).ifEmpty { conversation.takeLast(1) }
                    formatted = active.formatChat(turns, enableThinking = false)
                    remaining = 2048 - active.tokenize(formatted).size - 32
                }
                require(remaining >= 128) { "Mensagem longa demais para o contexto. Envie um texto menor." }
                val output = StringBuilder()
                val count = active.completion(formatted, SamplingParams(nPredict = minOf(512, remaining), temperature = 0.7f), TokenCallback { token ->
                    output.append(token)
                    val current = output.toString()
                    ui { if (answerIndex < messages.size) messages[answerIndex] = Message("assistant", current); status = "Escrevendo resposta…" }
                })
                if (count < 0 || (count == 0 && output.isEmpty())) error("O modelo não conseguiu gerar uma resposta. Tente outro GGUF ou uma mensagem menor.")
                ui { busy = false; status = "Modelo pronto: $modelName"; saveChat() }
            } catch (e: Throwable) {
                ui {
                    if (answerIndex < messages.size && messages[answerIndex].text.isEmpty()) messages.removeAt(answerIndex)
                    busy = false; status = e.message ?: "Erro na inferência GGUF."; saveChat()
                }
            }
        }
    }

    private fun interrupt() { synchronized(engineLock) { engine?.interrupt() } }
    private fun saveChat() {
        val array = JSONArray()
        messages.filter { it.text.isNotBlank() }.forEach { array.put(JSONObject().put("role", it.role).put("text", it.text)) }
        chatPrefs.edit().putString("messages", array.toString()).apply()
    }
    private fun restoreChat() {
        try {
            val array = JSONArray(chatPrefs.getString("messages", "[]"))
            for (i in 0 until array.length()) {
                val item = array.getJSONObject(i)
                val role = item.optString("role")
                if (role == "user" || role == "assistant") messages.add(Message(role, item.optString("text")))
            }
        } catch (_: Exception) { /* Ignore corrupt saved state. */ }
    }

    override fun onDestroy() {
        alive = false
        interrupt()
        worker.execute { synchronized(engineLock) { engine?.free(); engine = null } }
        worker.shutdown()
        super.onDestroy()
    }

    @OptIn(ExperimentalMaterial3ExpressiveApi::class)
    @Composable private fun BuggsTheme(content: @Composable () -> Unit) {
        val dark = isSystemInDarkTheme()
        val colors = if (dark) darkColorScheme(
            primary = Color(0xFFF4F4F4), onPrimary = Color(0xFF111111),
            background = Color(0xFF0A0A0A), surface = Color(0xFF0A0A0A),
            surfaceVariant = Color(0xFF1C1C1C), onSurface = Color(0xFFE8E8E8)
        ) else lightColorScheme(
            primary = Color(0xFF141414), onPrimary = Color.White,
            background = Color.White, surface = Color.White,
            surfaceVariant = Color(0xFFECECEA), onSurface = Color(0xFF141414)
        )
        MaterialExpressiveTheme(colorScheme = colors, content = content)
    }

    @Composable private fun Symbol(id: Int, description: String) {
        Icon(painterResource(id), contentDescription = description, modifier = Modifier.size(24.dp))
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable private fun ChatScreen() {
        var input by remember { mutableStateOf("") }
        var settings by remember { mutableStateOf(false) }
        var menu by remember { mutableStateOf(false) }
        var confirmNew by remember { mutableStateOf(false) }
        val listState = rememberLazyListState()
        LaunchedEffect(messages.size, messages.lastOrNull()?.text) {
            if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex)
        }
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                TopAppBar(
                    title = { Text("Nova conversa", style = MaterialTheme.typography.titleMedium) },
                    navigationIcon = {
                        Box {
                            IconButton(onClick = { menu = true }) { Symbol(R.drawable.symbol_menu, "Menu") }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                DropdownMenuItem(text = { Text("Nova conversa") }, enabled = !busy, onClick = { menu = false; confirmNew = true })
                                DropdownMenuItem(text = { Text("Configurações e modelo") }, onClick = { menu = false; settings = true })
                                DropdownMenuItem(text = { Text("Recursos da interface anterior") }, enabled = !busy, onClick = {
                                    menu = false
                                    // Do not keep two large model instances resident.
                                    worker.execute {
                                        synchronized(engineLock) { engine?.free(); engine = null }
                                        ui { loaded = false; status = "Carregue o modelo novamente ao voltar."; startActivity(Intent(this@NativeChatActivity, MainActivity::class.java)) }
                                    }
                                })
                            }
                        }
                    },
                    actions = {
                        IconButton(onClick = { confirmNew = true }, enabled = !busy) { Symbol(R.drawable.symbol_add, "Nova conversa") }
                        IconButton(onClick = { settings = true }) { Symbol(R.drawable.symbol_settings, "Configurações") }
                    }
                )
            }
        ) { padding ->
            Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
                LazyColumn(state = listState, modifier = Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
                    if (messages.isEmpty()) item {
                        Column(Modifier.fillParentMaxWidth().padding(top = 48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("Olá! Como posso ajudar?", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                            Spacer(Modifier.height(8.dp))
                            Text("Converse com seu modelo GGUF no aparelho.", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    itemsIndexed(messages) { _, message ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = if (message.role == "user") Arrangement.End else Arrangement.Start) {
                            Text(message.text.ifEmpty { "…" }, modifier = Modifier.widthIn(max = 560.dp)
                                .background(if (message.role == "user") MaterialTheme.colorScheme.surfaceVariant else Color.Transparent, RoundedCornerShape(14.dp))
                                .padding(if (message.role == "user") 12.dp else 2.dp), style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                }
                Text(status, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
                Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.Bottom) {
                    OutlinedTextField(value = input, onValueChange = { input = it }, modifier = Modifier.weight(1f), placeholder = { Text("Pergunte ao BUGGS") }, maxLines = 5, shape = RoundedCornerShape(16.dp))
                    Spacer(Modifier.width(8.dp))
                    FilledIconButton(onClick = { if (busy) interrupt() else { val text = input; input = ""; send(text) } }, enabled = if (busy) loaded else loaded && input.isNotBlank()) {
                        if (busy) Symbol(R.drawable.symbol_stop, "Parar") else Symbol(R.drawable.symbol_arrow_upward, "Enviar")
                    }
                }
            }
        }
        if (settings) AlertDialog(onDismissRequest = { settings = false }, title = { Text("Modelo GGUF") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(if (modelName.isBlank()) "Nenhum arquivo selecionado" else modelName, style = MaterialTheme.typography.bodyMedium)
                Text(status, style = MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick = { picker.launch(arrayOf("*/*")) }, enabled = !busy) { Text("Escolher arquivo .gguf") }
                Button(onClick = { loadModel() }, enabled = !busy && modelName.isNotBlank()) { Text("Carregar modelo no aparelho") }
                Text("A inferência é local. Modelos grandes exigem espaço e memória suficientes.", style = MaterialTheme.typography.bodySmall)
            }
        }, confirmButton = { TextButton(onClick = { settings = false }) { Text("Concluído") } })
        if (confirmNew) AlertDialog(onDismissRequest = { confirmNew = false }, title = { Text("Nova conversa?") }, text = { Text("A conversa nativa atual será apagada.") }, confirmButton = { TextButton(onClick = { messages.clear(); saveChat(); confirmNew = false }) { Text("Nova conversa") } }, dismissButton = { TextButton(onClick = { confirmNew = false }) { Text("Cancelar") } })
    }
}
