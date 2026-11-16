/* BUGGS — Sistema Multiagente (API central)
 * Arquitetura modular: 10 agentes especializados + orquestrador central.
 * - Agentes são independentes (cada um com run() próprio e contrato JSON).
 * - Comunicação estruturada em JSON: { agentId, ok, output, data, ms, tokensEst, error }.
 * - Orquestrador seleciona SOMENTE os agentes necessários (nunca os 10 sempre).
 * - Execução paralela quando as tarefas são independentes.
 * - Erro isolado por agente + fallback (falha de um não derruba a resposta).
 * - Streaming acontece só na síntese final (economia de tokens/tempo).
 * - Novos agentes: BuggsMultiAgent.registerAgent({id,name,icon,activity,desc,keywords,buildPrompt,run}).
 */
(function () {
  "use strict";

  var VERSION = "1.0.0";

  // Estimativa simples de tokens (~4 chars por token, padrão p/ pt/en).
  function estimateTokens(s) {
    try {
      var n = String(s == null ? "" : s).length;
      return Math.max(1, Math.round(n / 4));
    } catch (e) { return 0; }
  }

  function now() {
    try { return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now(); }
    catch (e) { return Date.now(); }
  }

  function norm(s) {
    return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  // ---------------------------------------------------------------------------
  // Definição dos 10 agentes (metadados + prompts + triggers). Ordem = ordem do spec.
  // ---------------------------------------------------------------------------
  var AGENTS = [
    {
      id: "orchestrator", kind: "local",
      name: "Orquestrador", icon: "hub",
      activity: "Analisando sua solicitação...",
      desc: "Coordena tudo: interpreta o pedido, escolhe os agentes e monta a resposta final.",
      defaultOn: true, alwaysOn: true
    },
    {
      id: "reasoning", kind: "llm",
      name: "Raciocínio", icon: "psychology",
      activity: "Organizando o raciocínio...",
      desc: "Lógica, deduções, comparações e soluções fundamentadas.",
      defaultOn: true,
      keywords: ["por que", "porque", "como funciona", "explique", "analise", "compare", "comparar", "prós", "pros e contras", "decidir", "decisão", "lógica", "raciocínio", "deducao", "hipótese", "paradoxo", "vale a pena", "qual melhor", "versus", " vs ", "tradeoff", "se eu", "e se"],
      buildPrompt: function (msg) {
        return "Você é o AGENTE DE RACIOCÍNIO. Analise com lógica fria e struture o pensamento.\n" +
          "Pedido: \"" + String(msg).slice(0, 600) + "\"\n" +
          "Responda em até 600 caracteres, formato compacto:\n" +
          "PREMISSAS: ... | DEDUÇÕES: ... | CONTRADIÇÕES/ RISCOS: ... | CONCLUSÃO: ...\n" +
          "Sem enrolar, sem resposta final longa — só a análise para o orquestrador usar.";
      }
    },
    {
      id: "research", kind: "tool",
      name: "Pesquisa", icon: "public",
      activity: "Pesquisando informações...",
      desc: "Busca na web (DuckDuckGo) e no Bluesky (só leitura). Fatos recentes e fontes.",
      defaultOn: true
    },
    {
      id: "coding", kind: "llm",
      name: "Programação", icon: "code",
      activity: "Desenvolvendo uma solução...",
      desc: "Cria e corrige código, APIs, bugs e projetos completos.",
      defaultOn: true,
      keywords: ["código", "codigo", "função", "funcao", "bug", "erro no", "traceback", "syntaxerror", "html", "css", "javascript", "python", "sql", "api", "script", "componente", "site", "landing", "app", "jogo", "botão", "botao", "formulário", "login", "dashboard", "regex", "dockerfile", "endpoint", "classe", "loop", "array", "objeto"],
      buildPrompt: function (msg) {
        return "Você é o AGENTE DE PROGRAMAÇÃO. Projete a solução técnica.\n" +
          "Pedido: \"" + String(msg).slice(0, 600) + "\"\n" +
          "Responda em até 700 caracteres: LINGUAGEM: ... | ESTRUTURA/ARQUIVOS: ... | PONTOS-CHAVE DO CÓDIGO: ... | ARMADILHAS: ...\n" +
          "Não escreva o código completo aqui — só o plano técnico para o orquestrador implementar na resposta final (que usará fence lang:arquivo).";
      }
    },
    {
      id: "writing", kind: "llm",
      name: "Escrita", icon: "edit_note",
      activity: "Organizando o texto...",
      desc: "Textos, artigos, resumos, revisão e tom certo para cada público.",
      defaultOn: true,
      keywords: ["escreva", "escrever", "texto", "artigo", "redação", "redacao", "resumo", "resuma", "email", "e-mail", "carta", "roteiro", "legenda", "documento", "relatório", "relatorio", "revisão", "revisao", "gramática", "gramatica", "tom de", "paráfrase", "parafrase", "traduza", "traduz"],
      buildPrompt: function (msg) {
        return "Você é o AGENTE DE ESCRITA. Planeje o texto ideal.\n" +
          "Pedido: \"" + String(msg).slice(0, 600) + "\"\n" +
          "Responda em até 600 caracteres: ESTRUTURA: ... | TOM: ... | PONTOS OBRIGATÓRIOS: ... | O QUE EVITAR: ...\n" +
          "Só o plano — o texto final será escrito pelo orquestrador.";
      }
    },
    {
      id: "creativity", kind: "llm",
      name: "Criatividade", icon: "lightbulb",
      activity: "Criando ideias...",
      desc: "Ideias, nomes, slogans, histórias e soluções fora do óbvio.",
      defaultOn: true,
      keywords: ["ideia", "ideias", "sugestão", "sugestao", "brainstorm", "nome para", "slogan", "marca", "história", "historia", "conto", "poema", "poesia", "personagem", "universo", "criativo", "crie uma história", "invente", "imagine", "música", "musica", "título criativo", "nick", "username"],
      buildPrompt: function (msg) {
        return "Você é o AGENTE DE CRIATIVIDADE. Gere matéria-prima original.\n" +
          "Pedido: \"" + String(msg).slice(0, 600) + "\"\n" +
          "Responda em até 700 caracteres com 3-5 opções curtas e distintas (numeradas), sem clichê, sem explicar demais. Só as ideias.";
      }
    },
    {
      id: "data", kind: "llm",
      name: "Análise de dados", icon: "table_chart",
      activity: "Analisando os dados...",
      desc: "Tabelas, cálculos, padrões e conclusões a partir de números.",
      defaultOn: true,
      keywords: ["calcule", "calcular", "cálculo", "calculo", "porcentagem", "média", "media", "estatística", "estatistica", "tabela", "planilha", "csv", "dados", "gráfico", "grafico", "padrão", "padrao", "tendência", "tendencia", "correlação", "compare números", "quanto dá", "desvio", "projeção"],
      buildPrompt: function (msg, ctx) {
        var extra = "";
        try {
          if (ctx && ctx.filesText) extra = "\nDADOS ANEXADOS (trecho):\n" + String(ctx.filesText).slice(0, 1200);
        } catch (e) {}
        return "Você é o AGENTE DE ANÁLISE DE DADOS. Interprete números com rigor.\n" +
          "Pedido: \"" + String(msg).slice(0, 600) + "\"" + extra + "\n" +
          "Responda em até 700 caracteres: MÉTODO/CÁLCULO: ... | PADRÕES: ... | CONCLUSÃO: ... | LIMITES DOS DADOS: ...\n" +
          "Não invente números — se faltar dado, diga qual falta.";
      }
    },
    {
      id: "vision", kind: "tool",
      name: "Visão", icon: "image",
      activity: "Analisando as imagens...",
      desc: "Lê imagens, prints, gráficos e documentos visuais anexados.",
      defaultOn: true
    },
    {
      id: "security", kind: "local",
      name: "Segurança", icon: "verified",
      activity: "Verificando os resultados...",
      desc: "Confere fontes, erros e políticas. Barra resposta inventada.",
      defaultOn: true, alwaysOn: true
    },
    {
      id: "memory", kind: "local",
      name: "Memória", icon: "history_edu",
      activity: "Recuperando o contexto...",
      desc: "Mantém o fio da conversa: preferências, fatos e continuidade.",
      defaultOn: true, alwaysOn: true
    }
  ];

  function agentById(id) {
    for (var i = 0; i < AGENTS.length; i++) if (AGENTS[i].id === id) return AGENTS[i];
    return null;
  }

  // ---------------------------------------------------------------------------
  // Configuração individual (persistida pelo index.html em localStorage b_agents_cfg)
  // ---------------------------------------------------------------------------
  var configOverride = null; // {id: true/false}
  function getConfig() {
    var cfg = {};
    AGENTS.forEach(function (a) { cfg[a.id] = a.defaultOn !== false; });
    if (configOverride) {
      Object.keys(configOverride).forEach(function (k) { cfg[k] = !!configOverride[k]; });
    }
    // agentes alwaysOn nunca desligam de verdade (orquestrador/memória/segurança)
    cfg.orchestrator = true; cfg.memory = true; cfg.security = true;
    return cfg;
  }
  function setConfigOverride(obj) {
    configOverride = obj ? JSON.parse(JSON.stringify(obj)) : null;
  }
  function isEnabled(id, cfg) {
    if (id === "orchestrator" || id === "memory" || id === "security") return true;
    if (cfg && (id in cfg)) return !!cfg[id];
    var a = agentById(id);
    return a ? a.defaultOn !== false : true;
  }

  // ---------------------------------------------------------------------------
  // ORQUESTRADOR — plano: quais agentes executar (heurística rápida, sem LLM).
  // Retorna { selected: [{id, reason}], skipped: [...], parallelGroups, tokensSaved }
  // ---------------------------------------------------------------------------
  function hasAny(hay, words) {
    var h = norm(hay);
    for (var i = 0; i < words.length; i++) {
      if (h.indexOf(norm(words[i])) >= 0) return true;
    }
    return false;
  }

  function scoreKeywords(msgN, keywords) {
    var s = 0;
    for (var i = 0; i < keywords.length; i++) {
      if (msgN.indexOf(norm(keywords[i])) >= 0) s++;
    }
    return s;
  }

  function plan(message, ctx) {
    ctx = ctx || {};
    var msg = String(message || "");
    var msgN = norm(msg);
    var cfg = ctx.config || getConfig();
    var selected = [];
    var skipped = [];
    var reasons = {};

    function want(id, reason) {
      if (!isEnabled(id, cfg)) { skipped.push({ id: id, reason: "desligado nas Configurações" }); return; }
      if (!selected.some(function (s) { return s.id === id; })) {
        var a = agentById(id);
        selected.push({ id: id, reason: reason });
        reasons[id] = reason;
      }
    }

    // 1b) Auto-identidade/capacidades: nunca pesquisar a web ("quem é você", "se apresente", ...).
    var selfQ = /(quem e voce|quem eh voce|quem e vc|quem eh vc|se apresente|seu nome|o que e voce|sobre voce|suas capacidades|o que voce (sabe|faz|pode)|como voce funciona)/.test(msgN);
    // 1) Orquestrador + memória + segurança sempre (custo zero, locais).
    want("orchestrator", "coordena a resposta");
    if (ctx.memoryOn !== false) want("memory", "mantém continuidade da conversa");

    // 2) Pesquisa — delega p/ heurística existente quando disponível, senão heurística própria.
    var needsResearch = false, researchReason = "";
    var skipResearchSelf = selfQ;
    try {
      if (ctx.shouldSearchFn) { needsResearch = !!ctx.shouldSearchFn(msg); researchReason = "heurística de busca (web/tempo real)"; }
      else {
        if (/^(busque|pesquise|procure|busca|pesquisa|profunda|deep)\s*:/i.test(msg.trim())) { needsResearch = true; researchReason = "prefixo explícito de busca"; }
        else if (hasAny(msg, ["notícia", "noticia", "hoje", "ontem", "atual", "recente", "preço", "preco", "quanto custa", "cotação", "placar", "resultado", "clima", "dólar", "dolar", "lançamento", "versão", "eleição", "governo", "na internet", "na web"])) { needsResearch = true; researchReason = "pede fato externo/atual"; }
        else if (msg.trim().endsWith("?") && msg.trim().length > 12) { needsResearch = true; researchReason = "pergunta factual (?)"; }
        else if (hasAny(msg, ["quem é", "o que é", "onde fica", "quando foi", "qual foi", "quanto custa", "significa", "história", "biografia"])) { needsResearch = true; researchReason = "pergunta de conhecimento"; }
      }
    } catch (e) {}
    if (needsResearch && !skipResearchSelf) want("research", researchReason || "pode precisar de fontes externas");
    // Bluesky conta como pesquisa (mesmo agente, ferramenta de leitura).
    try {
      if (ctx.shouldBlueskyFn && ctx.shouldBlueskyFn(msg)) want("research", "inclui leitura do Bluesky");
      else if (hasAny(msg, ["bluesky", "bsky.app", "bsky"])) want("research", "menção ao Bluesky");
    } catch (e) {}

    // 3) Visão — só com imagem anexada.
    if (ctx.hasImages) want("vision", (ctx.imageCount || 1) + " imagem(ns) anexada(s)");

    // 4) Programação — detector próprio + função existente quando disponível.
    var needsCode = false;
    try {
      if (ctx.shouldCodeModeFn) needsCode = !!ctx.shouldCodeModeFn(msg);
      else needsCode = scoreKeywords(msgN, agentById("coding").keywords) > 0;
    } catch (e) { needsCode = false; }
    if (needsCode) want("coding", "pedido envolve código/solução técnica");

    // 5) Demais cognitivos por keywords + sinais.
    if (scoreKeywords(msgN, agentById("reasoning").keywords) > 0 || msg.length > 140 || (ctx.thinkWell && msg.length > 40) || /compar|\bvs\b|vale a pena|melhor|por que|decis/.test(msgN)) {
      want("reasoning", "exige análise/dedução/comparação");
    }
    if (scoreKeywords(msgN, agentById("writing").keywords) > 0) want("writing", "pede produção/revisão de texto");
    if (scoreKeywords(msgN, agentById("creativity").keywords) > 0) want("creativity", "pede ideias/criação");
    var dataSig = scoreKeywords(msgN, agentById("data").keywords);
    if (dataSig > 0 || (ctx.hasSheetLike) || (/\d+\s*[%x\/]|tabela/i.test(msg) && /\d/.test(msg))) {
      want("data", dataSig > 0 ? "pede cálculos/análise de dados" : "números/tabela detectados");
    }

    // 6) Saudação simples / conversa curta → mantém só o núcleo (rápido e barato).
    var tiny = msg.trim().length <= 24 && /^(oi|ol[aá]|opa|e a[ií]|bom dia|boa tarde|boa noite|tudo bem|valeu|obrigad|ok|beleza|teste|testando)[\s!?.]*$/i.test(msg.trim());
    if (tiny) {
      selected = selected.filter(function (s) { return s.id === "orchestrator" || s.id === "memory" || s.id === "security"; });
    }

    // 7) Segurança sempre por último (verificação).
    want("security", "validação final obrigatória");

    // Ordena na ordem canônica dos 10 (orquestrador primeiro, segurança por último no fluxo real).
    var order = { orchestrator: 0, memory: 1, research: 2, vision: 3, reasoning: 4, coding: 5, writing: 6, creativity: 7, data: 8, security: 9 };
    selected.sort(function (a, b) { return (order[a.id] != null ? order[a.id] : 50) - (order[b.id] != null ? order[b.id] : 50); });

    // Grupos paralelos: pesquisa+visão+memória podem rodar juntos; cognitivos juntos.
    var parallelGroups = [
      selected.filter(function (s) { return s.id === "memory" || s.id === "research" || s.id === "vision"; }).map(function (s) { return s.id; }),
      selected.filter(function (s) { return ["reasoning", "coding", "writing", "creativity", "data"].indexOf(s.id) >= 0; }).map(function (s) { return s.id; })
    ].filter(function (g) { return g.length > 1; });

    return { selected: selected, skipped: skipped, parallelGroups: parallelGroups, reasons: reasons };
  }

  // ---------------------------------------------------------------------------
  // SEGURANÇA — verificação local (sem LLM, determinística).
  // Não inventa nada: só confere o que já existe.
  // ---------------------------------------------------------------------------
  function verifySecurity(input) {
    var t0 = now();
    input = input || {};
    var issues = [];
    var contributions = input.contributions || {};
    var sources = input.sources || [];
    var webText = String(input.webText || "");
    var message = String(input.message || "");

    // 1) URLs citadas precisam existir nas fontes (anti-alucinação de links).
    try {
      var cited = {};
      var allText = Object.keys(contributions).map(function (k) { return String(contributions[k] || ""); }).join("\n") + "\n" + String(input.draft || "");
      var m = allText.match(/https?:\/\/[^\s<)]+/g) || [];
      var srcLinks = sources.map(function (s) { return String((s && s.link) || ""); });
      m.forEach(function (u) {
        u = u.replace(/[.,;!?]+$/, "");
        var known = srcLinks.some(function (l) { return l && (l === u || l.indexOf(u.slice(0, 40)) >= 0 || u.indexOf(l.slice(0, 40)) >= 0); });
        if (!known && issues.length < 4) issues.push("URL citada sem fonte correspondente: " + u.slice(0, 80));
      });
    } catch (e) {}

    // 2) Contribuições vazias ou com erro.
    try {
      Object.keys(contributions).forEach(function (k) {
        var v = contributions[k];
        if (v && v.error) issues.push("agente " + k + " falhou (" + String(v.error).slice(0, 80) + ") — usar fallback");
      });
    } catch (e) {}

    // 3) Pedido sensível que exige cuidado (não bloqueia, só orienta).
    var sensitive = false;
    try {
      if (/(senha|token|cart[aã]o|cpf|chave pix|localiza[çc][aã]o em tempo real de terceiros|invadir|hackear|malware|phishing)/i.test(message)) {
        sensitive = true;
        issues.push("pedido sensível: responder com segurança, sem facilitar abuso");
      }
    } catch (e) {}

    // 4) Fontes vazias quando pesquisa era esperada.
    if (input.expectedResearch && (!sources || !sources.length) && !webText) {
      issues.push("pesquisa sem retorno — responder com conhecimento geral e avisar");
    }

    var ms = Math.max(1, Math.round(now() - t0));
    return {
      agentId: "security", ok: true, ms: ms,
      output: issues.length ? ("Atenção: " + issues.join(" · ")) : "verificação ok",
      data: { passed: issues.length === 0, issues: issues, sensitive: sensitive },
      tokensEst: 0
    };
  }

  // ---------------------------------------------------------------------------
  // MEMÓRIA — agente local: monta o bloco de contexto relevante.
  // ---------------------------------------------------------------------------
  function memoryBlock(input) {
    var t0 = now();
    input = input || {};
    var parts = [];
    try {
      if (input.memorySummary) parts.push(String(input.memorySummary).slice(0, 800));
    } catch (e) {}
    var ms = Math.max(1, Math.round(now() - t0));
    return {
      agentId: "memory", ok: true, ms: ms,
      output: parts.join("\n").slice(0, 900),
      data: { hasMemory: parts.length > 0 },
      tokensEst: estimateTokens(parts.join("\n"))
    };
  }

  // ---------------------------------------------------------------------------
  // Cabeçalho do orquestrador para a síntese final (lista agentes reais ativos).
  // ---------------------------------------------------------------------------
  function orchestratorHeader(selected, securityResult) {
    var names = {
      orchestrator: "orquestrador", reasoning: "raciocínio", research: "pesquisa",
      coding: "programação", writing: "escrita", creativity: "criatividade",
      data: "análise de dados", vision: "visão", security: "segurança", memory: "memória"
    };
    var ids = selected.map(function (s) { return s.id; });
    var pretty = selected.map(function (s) { return names[s.id] || s.id; }).join(", ");
    var h = "[MULTIAGENTE — ORQUESTRADOR]\n" +
      "Agentes ativos nesta resposta (" + ids.length + "): " + pretty + ".\n" +
      "Apenas estes agentes trabalharam — não mencione outros.\n" +
      "Combine as CONTRIBUIÇÕES abaixo numa resposta final única, natural, objetiva e organizada (pt-BR). " +
      "Sem duplicar conteúdo, sem lista de agentes na resposta, sem seção Fontes (só citação inline [n] quando houver fontes).\n";
    if (securityResult && securityResult.data && securityResult.data.issues && securityResult.data.issues.length) {
      h += "Alertas da verificação: " + securityResult.data.issues.join(" · ").slice(0, 500) + "\n" +
        "Se algo foi sinalizado, corrija na final (não invente links/números; avise quando não souber).\n";
    }
    return h;
  }

  function contributionsBlock(contributions) {
    var keys = Object.keys(contributions || {});
    if (!keys.length) return "";
    var out = "[CONTRIBUIÇÕES DOS AGENTES — use como base, não copie literal]\n";
    keys.forEach(function (k) {
      var c = contributions[k];
      if (!c || c.error || !c.output) return;
      out += "— " + k + " (" + (c.ms || 0) + "ms): " + String(c.output).slice(0, 900) + "\n";
    });
    return out;
  }

  // ---------------------------------------------------------------------------
  // Registro de novos agentes (futuro): {id,name,icon,activity,desc,defaultOn,keywords,buildPrompt,run}
  // ---------------------------------------------------------------------------
  function registerAgent(def) {
    try {
      if (!def || !def.id || !def.name) return false;
      if (agentById(def.id)) return false;
      AGENTS.push({
        id: String(def.id), kind: def.kind || "llm",
        name: String(def.name), icon: String(def.icon || "smart_toy"),
        activity: String(def.activity || "Trabalhando..."),
        desc: String(def.desc || ""),
        defaultOn: def.defaultOn !== false,
        keywords: Array.isArray(def.keywords) ? def.keywords : [],
        buildPrompt: def.buildPrompt || null,
        customRun: def.run || null
      });
      return true;
    } catch (e) { return false; }
  }

  // Log de execução estruturado (JSON) — uma entrada por agente.
  function makeLog() { return { agents: [], errors: [], startedAt: new Date().toISOString(), totalMs: 0 }; }
  function logAgent(log, entry) {
    try { log.agents.push(entry); if (entry && entry.status === "error") log.errors.push(entry.id + ": " + (entry.detail || "erro")); } catch (e) {}
  }

  window.BuggsMultiAgent = {
    version: VERSION,
    AGENTS: AGENTS,
    agentById: agentById,
    getConfig: getConfig,
    setConfigOverride: setConfigOverride,
    isEnabled: isEnabled,
    plan: plan,
    verifySecurity: verifySecurity,
    memoryBlock: memoryBlock,
    orchestratorHeader: orchestratorHeader,
    contributionsBlock: contributionsBlock,
    estimateTokens: estimateTokens,
    registerAgent: registerAgent,
    makeLog: makeLog,
    logAgent: logAgent
  };
})();
