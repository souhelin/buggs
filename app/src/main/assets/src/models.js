/* BUGGS — GGUF inference nativa no Android, sem servidor HTTP. */
(function () {
  "use strict";
  var KEY = "b_gguf_native_config_v1";
  var DEFAULTS = { temperature: 0.7, maxTokens: 512 };
  var config = Object.assign({}, DEFAULTS);
  var selectedName = "";
  var loaded = false;
  var nextId = 1;
  var pending = Object.create(null);
  var pickResolve = null;
  var loadResolve = null;
  try { config = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_e) {}

  function clamp(v, min, max, fallback) {
    var n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify({ temperature: config.temperature, maxTokens: config.maxTokens })); } catch (_e) {}
  }
  function bridge() {
    if (!window.BuggsAndroidBridge) throw new Error("Motor GGUF nativo não está disponível. Instale a versão Android do BUGGS.");
    return window.BuggsAndroidBridge;
  }
  function getSelectedName() {
    try { return bridge().selectedModelName() || selectedName; } catch (_e) { return selectedName; }
  }
  function isLoaded() {
    try { loaded = !!bridge().isModelLoaded(); } catch (_e) {}
    return loaded;
  }
  function configure(next) {
    next = next || {};
    config.temperature = clamp(next.temperature, 0, 2, config.temperature);
    config.maxTokens = Math.round(clamp(next.maxTokens, 32, 2048, config.maxTokens));
    persist();
    return getConfig();
  }
  function getConfig() {
    return {
      mode: "on-device",
      model: getSelectedName(),
      temperature: config.temperature,
      maxTokens: config.maxTokens,
      apiKey: "",
      baseUrl: ""
    };
  }
  function list() {
    return [{ id: "gguf-local", name: getSelectedName() || "Escolha um arquivo GGUF", available: true }];
  }
  function get(id) {
    return { id: "gguf-local", name: getSelectedName() || "GGUF no dispositivo", available: true };
  }
  function isSelectable(id) { return !id || id === "gguf-local"; }
  function canGenerate(id) { return isSelectable(id) && isLoaded(); }
  function statusFor(id) {
    var name = getSelectedName();
    var ok = canGenerate(id);
    return {
      state: ok ? "active" : "unavailable",
      headline: ok ? "GGUF carregado neste aparelho" : (name ? "GGUF selecionado — carregue o modelo" : "Nenhum GGUF selecionado"),
      detail: name ? name + " · inferência local no Android" : "Escolha um arquivo .gguf no armazenamento do aparelho.",
      anonymized: false, noStorage: false, noTraining: false
    };
  }
  function selectModel() {
    return new Promise(function (resolve, reject) {
      try {
        if (pickResolve) pickResolve(null);
        pickResolve = resolve;
        bridge().pickModelFile();
      } catch (e) { reject(e); }
    });
  }
  function loadModel() {
    return new Promise(function (resolve, reject) {
      try {
        if (!getSelectedName()) throw new Error("Escolha um arquivo GGUF primeiro.");
        if (loadResolve) { loadResolve.reject(new Error("Carregamento substituído por uma nova solicitação.")); loadResolve = null; }
        loadResolve = { resolve: resolve, reject: reject };
        bridge().loadSelectedModel();
      } catch (e) { reject(e); }
    });
  }
  function checkConnection() {
    if (!isLoaded()) return Promise.reject(new Error("Nenhum modelo GGUF está carregado no aparelho."));
    return Promise.resolve({ ok: true, model: getSelectedName(), mode: "on-device" });
  }
  function minimize(text) {
    return String(text == null ? "" : text)
      .replace(/sk-[A-Za-z0-9_-]{10,}/g, "[REMOVIDO]")
      .slice(0, 30000);
  }
  function chat(modelId, genOpts) {
    if (!canGenerate(modelId)) return Promise.reject(new Error("Escolha e carregue um arquivo GGUF antes de conversar."));
    var opts = genOpts || {};
    var instruction = opts.instruction;
    var prompt = "";
    var image = null;
    if (Array.isArray(instruction)) {
      prompt = typeof instruction[0] === "string" ? instruction[0] : "";
      image = instruction[1] || null;
    } else prompt = String(instruction == null ? "" : instruction);
    if (image) return Promise.reject(new Error("Este motor Android ainda não oferece entrada de imagem. Envie texto ou código."));
    prompt = minimize(prompt);
    var id = "g" + (nextId++);
    return new Promise(function (resolve, reject) {
      pending[id] = { resolve: resolve, reject: reject, onChunk: opts.onChunk, full: "" };
      try {
        bridge().generate(id, prompt, config.temperature, config.maxTokens);
      } catch (e) {
        delete pending[id];
        reject(e);
      }
    });
  }
  window.BuggsNative = {
    onModelPickerCancelled: function () {
      if (pickResolve) { pickResolve(null); pickResolve = null; }
    },
    onModelSelected: function (name) {
      selectedName = String(name || "");
      loaded = false;
      if (pickResolve) { pickResolve({ name: selectedName }); pickResolve = null; }
      var el = document.getElementById("ggufConnectionStatus");
      if (el) el.textContent = "Arquivo selecionado: " + selectedName + ". Toque em Carregar modelo.";
      try { window.dispatchEvent(new CustomEvent("buggs-gguf-change")); } catch (_e) {}
    },
    onModelProgress: function (message) {
      var el = document.getElementById("ggufConnectionStatus");
      if (el) el.textContent = String(message || "Carregando modelo…");
    },
    onModelLoaded: function (name) {
      selectedName = String(name || selectedName);
      loaded = true;
      if (loadResolve) { loadResolve.resolve({ ok: true, model: selectedName }); loadResolve = null; }
      var el = document.getElementById("ggufConnectionStatus");
      if (el) el.textContent = "Modelo carregado e pronto: " + selectedName;
      try { window.dispatchEvent(new CustomEvent("buggs-gguf-change")); } catch (_e) {}
    },
    onModelLoadError: function (message) {
      loaded = false;
      if (loadResolve) { loadResolve.reject(new Error(String(message || "Falha ao carregar o GGUF."))); loadResolve = null; }
      if (pickResolve) { pickResolve(null); pickResolve = null; }
      var el = document.getElementById("ggufConnectionStatus");
      if (el) el.textContent = "Erro: " + String(message || "Falha ao carregar o GGUF.");
    },
    onToken: function (id, token) {
      var p = pending[id];
      if (!p) return;
      p.full += String(token || "");
      if (typeof p.onChunk === "function") {
        try { p.onChunk({ text: String(token || ""), fullTextSoFar: p.full }); } catch (_e) {}
      }
    },
    onGenerationComplete: function (id) {
      var p = pending[id];
      if (!p) return;
      delete pending[id];
      p.resolve({ text: p.full });
    },
    onGenerationError: function (id, message) {
      var p = pending[id];
      if (!p) return;
      delete pending[id];
      p.reject(new Error(String(message || "Falha na inferência GGUF.")));
    }
  };
  async function selfTest() {
    return [
      { name: "Motor GGUF nativo", ok: !!window.BuggsAndroidBridge, detail: "llama.cpp executado no próprio Android" },
      { name: "Arquivo selecionado", ok: !!getSelectedName(), detail: getSelectedName() || "Nenhum arquivo escolhido" },
      { name: "Modelo carregado", ok: isLoaded(), detail: isLoaded() ? getSelectedName() : "Carregue um arquivo GGUF" }
    ];
  }
  window.BuggsModels = {
    VERSION: "3.0.0-on-device", list: list, get: get, isSelectable: isSelectable,
    canGenerate: canGenerate, statusFor: statusFor, minimize: minimize,
    chat: chat, selfTest: selfTest, configure: configure, getConfig: getConfig,
    checkConnection: checkConnection, selectModel: selectModel, loadModel: loadModel
  };
})();
