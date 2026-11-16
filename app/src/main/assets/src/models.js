/* BUGGS — GGUF only model adapter.
 * Uses llama.cpp's OpenAI-compatible HTTP API. No cloud LLM/provider fallback.
 * Configure a local llama-server at http://127.0.0.1:8080/v1 by default.
 */
(function () {
  "use strict";
  var STORAGE_KEY = "b_gguf_config_v1";
  // Chave opcional mantida somente em memória; não é gravada no localStorage.
  var runtimeApiKey = "";
  var DEFAULTS = {
    baseUrl: "http://127.0.0.1:8080/v1",
    model: "local-model",
    apiKey: "",
    temperature: 0.7,
    maxTokens: 4096,
    contextWindow: 8192
  };

  function readConfig() {
    var c = {};
    try { c = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); } catch (_e) {}
    c = c && typeof c === "object" ? c : {};
    var baseUrl = DEFAULTS.baseUrl;
    try { baseUrl = normalizeBase(c.baseUrl || DEFAULTS.baseUrl); } catch (_e) { baseUrl = DEFAULTS.baseUrl; }
    return {
      baseUrl: baseUrl,
      model: String(c.model || DEFAULTS.model).trim().slice(0, 160),
      apiKey: runtimeApiKey,
      temperature: clamp(c.temperature, 0, 2, DEFAULTS.temperature),
      maxTokens: Math.round(clamp(c.maxTokens, 64, 32768, DEFAULTS.maxTokens)),
      contextWindow: Math.round(clamp(c.contextWindow, 512, 131072, DEFAULTS.contextWindow))
    };
  }
  function clamp(v, min, max, fallback) {
    var n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }
  function normalizeBase(value) {
    var s = String(value || DEFAULTS.baseUrl).trim().replace(/\/+$/, "");
    s = s.replace(/\/chat\/completions$/i, "").replace(/\/models$/i, "");
    if (!/^https?:\/\//i.test(s)) throw new Error("O endereço do servidor GGUF precisa começar com http:// ou https://.");
    if (!/\/v1$/i.test(s)) s += "/v1";
    return s;
  }
  function configure(next) {
    var old = readConfig();
    var c = Object.assign({}, old, next || {});
    c.baseUrl = normalizeBase(c.baseUrl);
    c.model = String(c.model || DEFAULTS.model).trim().slice(0, 160);
    runtimeApiKey = String(c.apiKey || "").trim().slice(0, 500);
    c.apiKey = "";
    c.temperature = clamp(c.temperature, 0, 2, DEFAULTS.temperature);
    c.maxTokens = Math.round(clamp(c.maxTokens, 64, 32768, DEFAULTS.maxTokens));
    c.contextWindow = Math.round(clamp(c.contextWindow, 512, 131072, DEFAULTS.contextWindow));
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(c)); } catch (_e) {}
    return getConfig();
  }
  function getConfig() { return readConfig(); }
  function list() {
    var c = readConfig();
    return [{ id: "gguf-local", name: c.model || "Modelo GGUF local", available: true }];
  }
  function get(id) {
    var c = readConfig();
    if (id && id !== "gguf-local") return { id: "gguf-local", name: c.model, available: true };
    return { id: "gguf-local", name: c.model || "Modelo GGUF local", available: true };
  }
  function isSelectable(id) { return !id || id === "gguf-local"; }
  function canGenerate(id) { return isSelectable(id) && !!readConfig().baseUrl && !!readConfig().model; }
  function statusFor(id) {
    var c = readConfig();
    var ok = canGenerate(id);
    return {
      state: ok ? "active" : "unavailable",
      headline: "GGUF local" + (ok ? " — configurado" : " — configuração inválida"),
      detail: "Servidor: " + c.baseUrl + " · Modelo: " + (c.model || "não definido") + " · conexão ainda não verificada",
      anonymized: false, noStorage: false, noTraining: false
    };
  }
  function minimize(text) {
    return String(text == null ? "" : text)
      .replace(/sk-[A-Za-z0-9_-]{10,}/g, "[REMOVIDO]")
      .replace(/api[_-]?key\s*[:=]\s*\S+/gi, "api-key=[REMOVIDO]")
      .slice(0, 30000);
  }
  function headers(c) {
    var h = { "Content-Type": "application/json", "Accept": "application/json" };
    if (c.apiKey) h.Authorization = "Bearer " + c.apiKey;
    return h;
  }
  async function blobToDataUrl(blob) {
    if (!blob) return "";
    if (typeof blob === "string" && /^data:image\//i.test(blob)) return blob;
    if (blob instanceof Blob) {
      return await new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || "")); };
        reader.onerror = function () { reject(new Error("Não foi possível ler a imagem anexada.")); };
        reader.readAsDataURL(blob);
      });
    }
    return "";
  }
  function extractText(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) return content.map(function (p) { return p && (p.text || p.content) || ""; }).join("");
    return "";
  }
  async function checkConnection() {
    var c = readConfig();
    var response;
    try {
      response = await fetch(c.baseUrl + "/models", { method: "GET", headers: headers(c), cache: "no-store" });
    } catch (e) {
      throw new Error("Não foi possível acessar o servidor GGUF. Verifique se o llama-server está ativo e se CORS/rede local permitem a conexão. " + String(e && e.message || e));
    }
    if (!response.ok) throw new Error("Servidor GGUF respondeu HTTP " + response.status + ". Confira o endereço e a chave API.");
    var data = await response.json();
    var first = data && data.data && data.data[0];
    return { ok: true, models: data.data || [], model: first && first.id || c.model };
  }
  async function chat(modelId, genOpts) {
    if (!canGenerate(modelId)) throw new Error("Selecione o modelo GGUF e configure o servidor local.");
    var c = readConfig();
    var opts = genOpts || {};
    var instruction = opts.instruction;
    var prompt = "";
    var imageBlob = null;
    if (Array.isArray(instruction)) {
      prompt = typeof instruction[0] === "string" ? instruction[0] : "";
      imageBlob = instruction[1] || null;
    } else prompt = String(instruction == null ? "" : instruction);
    prompt = minimize(prompt);
    var content = prompt;
    if (imageBlob) {
      var imageData = await blobToDataUrl(imageBlob);
      if (!imageData) throw new Error("O anexo visual não pôde ser convertido para imagem.");
      content = [
        { type: "text", text: prompt + "\n\nAnalise também a imagem anexada." },
        { type: "image_url", image_url: { url: imageData } }
      ];
    }
    var payload = {
      model: c.model,
      messages: [{ role: "user", content: content }],
      temperature: c.temperature,
      max_tokens: c.maxTokens,
      stream: typeof opts.onChunk === "function"
    };
    var response;
    try {
      response = await fetch(c.baseUrl + "/chat/completions", {
        method: "POST", headers: headers(c), body: JSON.stringify(payload), cache: "no-store"
      });
    } catch (e) {
      throw new Error("Falha ao conectar ao servidor GGUF em " + c.baseUrl + ". Confirme que o llama-server está rodando e que o navegador permite a conexão local. " + String(e && e.message || e));
    }
    if (!response.ok) {
      var errorText = "";
      try { errorText = await response.text(); } catch (_e) {}
      throw new Error("Erro do servidor GGUF (HTTP " + response.status + "): " + errorText.slice(0, 700));
    }
    var fullText = "";
    if (!payload.stream) {
      var json = await response.json();
      fullText = extractText(json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content);
      return { text: fullText, raw: json };
    }
    if (!response.body || !response.body.getReader) throw new Error("O navegador não oferece suporte ao streaming da resposta GGUF.");
    var reader = response.body.getReader();
    var decoder = new TextDecoder("utf-8");
    var buffer = "";
    var done = false;
    while (!done) {
      var part = await reader.read();
      done = part.done;
      buffer += decoder.decode(part.value || new Uint8Array(), { stream: !done });
      var rows = buffer.split(/\r?\n/);
      buffer = rows.pop() || "";
      for (var i = 0; i < rows.length; i++) {
        var line = rows[i].trim();
        if (!line || line.indexOf("data:") !== 0) continue;
        var raw = line.slice(5).trim();
        if (raw === "[DONE]") { done = true; break; }
        try {
          var event = JSON.parse(raw);
          var delta = event && event.choices && event.choices[0] && event.choices[0].delta;
          var piece = extractText(delta && delta.content);
          if (piece) {
            fullText += piece;
            try { opts.onChunk({ text: piece, fullTextSoFar: fullText }); } catch (_e) {}
          }
        } catch (_e) { /* ignora frame SSE incompleto/auxiliar */ }
      }
    }
    if (buffer.trim().indexOf("data:") === 0) {
      var tail = buffer.trim().slice(5).trim();
      if (tail && tail !== "[DONE]") {
        try {
          var last = JSON.parse(tail);
          var lastDelta = last && last.choices && last.choices[0] && last.choices[0].delta;
          var lastPiece = extractText(lastDelta && lastDelta.content);
          if (lastPiece) { fullText += lastPiece; try { opts.onChunk({ text: lastPiece, fullTextSoFar: fullText }); } catch (_e) {} }
        } catch (_e) {}
      }
    }
    if (!fullText.trim()) throw new Error("O modelo GGUF encerrou a resposta sem retornar texto. Confira o template de chat e o arquivo GGUF.");
    return { text: fullText };
  }
  async function selfTest(_root, opts) {
    opts = opts || {};
    var out = [];
    function rec(name, ok, detail) { out.push({ name: name, ok: !!ok, detail: String(detail || "") }); }
    rec("Somente GGUF está listado", list().length === 1 && list()[0].id === "gguf-local", JSON.stringify(list()));
    rec("Configuração de endpoint disponível", !!readConfig().baseUrl, readConfig().baseUrl);
    rec("Sem fallback para provedor de nuvem", typeof window.BuggsModels.chat === "function", "despacho exclusivo para llama.cpp");
    if (opts.allowNet) {
      try { var r = await checkConnection(); rec("Servidor GGUF acessível", true, "modelo detectado: " + r.model); }
      catch (e) { rec("Servidor GGUF acessível", false, e.message); }
    }
    return out;
  }
  window.BuggsModels = {
    VERSION: "2.0.0-gguf-only", list: list, get: get, isSelectable: isSelectable,
    canGenerate: canGenerate, statusFor: statusFor, minimize: minimize,
    chat: chat, selfTest: selfTest, configure: configure, getConfig: getConfig,
    checkConnection: checkConnection
  };
})();