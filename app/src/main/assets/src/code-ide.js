/* BUGGS Code IDE — suporte avançado estilo Claude Code / Codex
 * - Melhora blocos ``` em bolhas: header (lang + arquivo + linhas), highlight leve,
 *   botões Copiar / Baixar / Preview / Rodar / Expandir / Explicar / Corrigir.
 * - Barra de projeto multi-arquivo: Abrir IDE / Baixar ZIP / Copiar tudo.
 * - Viewer fullscreen tipo IDE: abas de arquivos, editor editável, preview HTML
 *   (desktop/mobile), console JS, download individual + ZIP, "pedir ajuste" via chat.
 * Segurança: nunca executa código da IA no contexto da página — preview sempre em
 * <iframe sandbox="allow-scripts"> com blob URL; highlight só com escape + spans.
 */
(function () {
  "use strict";

  var LANG_EXT = {
    html: "index.html", htm: "index.html", xml: "index.xml", svg: "imagem.svg",
    js: "script.js", javascript: "script.js", jsx: "app.jsx", ts: "app.ts", tsx: "app.tsx",
    css: "style.css", scss: "style.scss", json: "dados.json",
    python: "main.py", py: "main.py", java: "Main.java", c: "main.c", cpp: "main.cpp",
    cs: "Program.cs", csharp: "Program.cs", go: "main.go", rust: "main.rs", rs: "main.rs",
    php: "index.php", rb: "main.rb", ruby: "main.rb", swift: "main.swift", kt: "Main.kt",
    kotlin: "Main.kt", sql: "query.sql", sh: "run.sh", bash: "run.sh", shell: "run.sh",
    yaml: "config.yaml", yml: "config.yaml", toml: "config.toml", md: "README.md",
    markdown: "README.md", txt: "notas.txt", text: "notas.txt", diff: "mudancas.diff",
    vue: "App.vue", svelte: "App.svelte"
  };
  var EXT_LANG = {
    html: "html", htm: "html", xml: "xml", svg: "svg", js: "js", jsx: "jsx",
    ts: "ts", tsx: "tsx", css: "css", scss: "scss", json: "json", py: "python",
    java: "java", c: "c", h: "c", cpp: "cpp", cs: "csharp", go: "go", rs: "rust",
    php: "php", rb: "ruby", swift: "swift", kt: "kotlin", sql: "sql", sh: "bash",
    yml: "yaml", yaml: "yaml", toml: "toml", md: "markdown", txt: "text", diff: "diff",
    vue: "vue", svelte: "svelte"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escAttr(s) { return esc(s).replace(/"/g, "&quot;"); }
  function normLang(l) {
    l = String(l || "").toLowerCase().trim();
    if (!l) return "text";
    if (l === "js") return "javascript";
    if (l === "py") return "python";
    if (l === "sh" || l === "shell" || l === "zsh") return "bash";
    if (l === "yml") return "yaml";
    if (l === "htm") return "html";
    if (l === "c++") return "cpp";
    if (l === "c#") return "csharp";
    return l;
  }
  function extFor(lang, idx) {
    var l = normLang(lang);
    if (LANG_EXT[l]) return LANG_EXT[l].replace(/^index\.html$/, idx > 0 ? ("page" + (idx + 1) + ".html") : "index.html");
    if (l && l !== "text") return "arquivo" + (idx > 0 ? (idx + 1) : "") + "." + l.replace(/[^a-z0-9]+/g, "");
    return "arquivo" + (idx > 0 ? (idx + 1) : "") + ".txt";
  }
  function langForFile(name) {
    var m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    if (m && EXT_LANG[m[1]]) return EXT_LANG[m[1]];
    return "text";
  }
  // "html:index.html" | "html index.html" | "index.html" | "html" -> {lang,file}
  function parseInfo(info, code, idx) {
    info = String(info || "").trim();
    var lang = "", file = "";
    if (info) {
      var parts = info.split(/[:|]/);
      if (parts.length >= 2) {
        lang = parts[0].trim(); file = parts.slice(1).join(":").trim();
      } else {
        var sp = info.split(/\s+/);
        if (sp.length >= 2 && /[.][a-z0-9]+$/i.test(sp[sp.length - 1])) {
          file = sp.pop(); lang = sp.join(" ");
        } else if (/^[a-z0-9+#-]+\.[a-z0-9]+$/i.test(info) && info.indexOf(" ") < 0) {
          file = info;
        } else { lang = info; }
      }
      lang = normLang(lang.replace(/[^a-z0-9+#-]/gi, ""));
      file = file.replace(/["'<>\s]+/g, "").slice(0, 80);
      if (file && file.indexOf(".") < 0) file = "";
    }
    if (!file) {
      // tenta 1ª linha: // file: x | <!-- file: x --> | # file: x | /* file: x */
      try {
        var first = String(code || "").split("\n")[0] || "";
        var fm = first.match(/file\s*[:=]\s*([A-Za-z0-9_.\-+/\\]+\.[A-Za-z0-9]+)/i) ||
                 first.match(/([A-Za-z0-9_.\-+/\\]+\.[A-Za-z0-9]{1,5})\s*(?:-->|\*\/)?\s*$/);
        if (fm && fm[1] && fm[1].length < 60 && first.length < 120 &&
            (/file/i.test(first) || /^(\s*(\/\/|#|<!--|\/\*))/.test(first))) {
          var cand = fm[1].split("/").pop().split("\\").pop();
          if (/^[A-Za-z0-9_.\-]+\.[A-Za-z0-9]{1,5}$/.test(cand)) file = cand;
        }
      } catch (e) {}
    }
    if (!lang || lang === "text") {
      if (file) lang = langForFile(file);
      else lang = "text";
    }
    if (!file) file = extFor(lang, idx || 0);
    return { lang: lang || "text", file: file };
  }
  function isPreviewable(lang, file) {
    lang = normLang(lang);
    if (lang === "html" || lang === "svg" || lang === "xml") return true;
    return /\.(html?|svg)$/i.test(String(file || ""));
  }
  function isRunnable(lang, file) {
    lang = normLang(lang);
    if (lang === "javascript" || lang === "js") return true;
    return /\.m?js$/i.test(String(file || ""));
  }

  // ---------- highlight leve (sempre sobre texto escapado) ----------
  var KW = "const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|from|export|default|try|catch|finally|throw|typeof|in|of|await|async|yield|this|super|static|get|set|true|false|null|undefined|void|delete|def|elif|print|lambda|pass|raise|with|as|assert|and|or|not|is|none|self|intr|include|using|namespace|public|private|protected|struct|enum|template|package|func|go|select|interface|fn|mut|impl|match|echo|fi|then|end|begin|rescue|puts|require|module|elsif|unless|when|do|until|while|until|string|number|boolean|select|insert|update|delete|create|table|where|values|into|from|join|group|order|by|having|limit|primary|key|void|char|float|double|long|short|signed|unsigned|typedef|sizeof|switch|foreach|elif|endif|route|controller|model|view|component|props|state";
  var KWRE = new RegExp("^(" + KW.split("|").join("|") + ")\\b", "i");
  function hlCommon(e) {
    var out = "", i = 0, n = e.length;
    var isWs = function (c) { return c === " " || c === "\t" || c === "\n" || c === "\r"; };
    while (i < n) {
      var c = e[i];
      // comentários // e #
      if (c === "/" && e[i + 1] === "/") {
        var j = i; while (j < n && e[j] !== "\n") j++;
        out += '<span class="tk-c">' + e.slice(i, j) + "</span>"; i = j; continue;
      }
      if (c === "#") {
        var j2 = i; while (j2 < n && e[j2] !== "\n") j2++;
        // evita colorir #id de CSS como comentário? aqui é genérico: só se parece comentário python/bash
        out += '<span class="tk-c">' + e.slice(i, j2) + "</span>"; i = j2; continue;
      }
      // comentários /* */
      if (c === "/" && e[i + 1] === "*") {
        var j3 = e.indexOf("*", i + 2); // fecha em */
        var end = e.indexOf("*/", i + 2);
        if (end >= 0) { out += '<span class="tk-c">' + e.slice(i, end + 2) + "</span>"; i = end + 2; continue; }
        out += esc("/"); i++; continue;
      }
      // strings
      if (c === '"' || c === "'" || c === "`") {
        var q = c, k = i + 1;
        while (k < n) {
          if (e[k] === "\\") { k += 2; continue; }
          if (e[k] === q) { k++; break; }
          // template ${} não quebra: mantém dentro da string
          k++;
        }
        out += '<span class="tk-s">' + e.slice(i, Math.min(k, n)) + "</span>"; i = k; continue;
      }
      // números
      if (/[0-9]/.test(c) && (i === 0 || /[^A-Za-z0-9_.$]/.test(e[i - 1]))) {
        var m = e.slice(i).match(/^[0-9][0-9a-fA-FxXoObB._]*/);
        if (m) { out += '<span class="tk-n">' + m[0] + "</span>"; i += m[0].length; continue; }
      }
      // keywords
      if (/[A-Za-z_$]/.test(c) && (i === 0 || /[^A-Za-z0-9_$]/.test(e[i - 1]))) {
        var w = e.slice(i).match(/^[A-Za-z_$][A-Za-z0-9_$]*/)[0];
        if (KWRE.test(w)) { out += '<span class="tk-k">' + w + "</span>"; }
        else if (/^[A-Z][A-Za-z0-9_]*$/.test(w)) { out += '<span class="tk-t">' + w + "</span>"; }
        else out += w;
        i += w.length; continue;
      }
      // anotações @decorator
      if (c === "@" && /[A-Za-z_]/.test(e[i + 1] || "")) {
        var w2 = e.slice(i + 1).match(/^[A-Za-z_][A-Za-z0-9_]*/)[0];
        out += '<span class="tk-k">@' + w2 + "</span>"; i += 1 + w2.length; continue;
      }
      out += c === "\n" ? "\n" : c; i++;
    }
    return out;
  }
  function hlHTML(e) {
    var out = "", i = 0, n = e.length;
    while (i < n) {
      // comentário <!-- -->
      if (e.substr(i, 7) === "&lt;!--") {
        var end = e.indexOf("--&gt;", i + 7);
        if (end >= 0) { out += '<span class="tk-c">' + e.slice(i, end + 6) + "</span>"; i = end + 6; continue; }
      }
      if (e.substr(i, 4) === "&lt;") {
        var j = e.indexOf("&gt;", i + 4);
        if (j < 0) { out += e[i]; i++; continue; }
        var raw = e.slice(i + 4, j); // dentro da tag, já escapado
        // nome da tag: [/]nome ...
        var tm = raw.match(/^(\/?)([A-Za-z][A-Za-z0-9-]*)?([\s\S]*)$/);
        var built = "&lt;";
        if (tm) {
          if (tm[1]) built += tm[1];
          if (tm[2]) built += '<span class="tk-k">' + tm[2] + "</span>";
          var rest = tm[3] || "";
          // atributos nome="valor" — só no resto original (sem spans inseridos)
          rest = rest.replace(/([A-Za-z-:]+)(=)("(?:[^"]*)"|'(?:[^']*)'|&quot;.*?&quot;|&#39;.*?&#39;|&apos;.*?&apos;|[^\s"'`>]+)/g, function (m0, nm, eq, vv) {
            var v = vv;
            if (/^(&quot;|&#39;|&apos;|"|')/.test(vv)) v = '<span class="tk-s">' + vv + "</span>";
            return '<span class="tk-t">' + nm + "</span>" + eq + v;
          });
          built += rest;
        } else { built += raw; }
        built += "&gt;";
        out += '<span class="tk-tag">' + built + "</span>";
        i = j + 4; continue;
      }
      // entidades &amp; etc fora de tag
      if (e[i] === "&") {
        var m = e.slice(i).match(/^&[A-Za-z0-9#]+;/);
        if (m) { out += '<span class="tk-n">' + m[0] + "</span>"; i += m[0].length; continue; }
      }
      out += e[i] === "\n" ? "\n" : e[i]; i++;
    }
    // highlight de CSS/JS inline simples: não — mantém legível
    return out;
  }
  function hlCSS(e) {
    var out = hlCommon(e);
    // seletores no início da linha antes de {
    out = out.replace(/(^|\n)([.#]?[A-Za-z][A-Za-z0-9_.#: \[\]()>+~="-]*?)(?=\s*\{)/g, function (m, br, sel) {
      if (sel.indexOf("tk-") >= 0) return m;
      return br + '<span class="tk-t">' + sel + "</span>";
    });
    return out;
  }
  function hlDiff(e) {
    return esc(e).split("\n").map(function (ln) {
      if (/^\+[^+]/.test(ln)) return '<span class="tk-add">' + ln + "</span>";
      if (/^-[^-]/.test(ln)) return '<span class="tk-del">' + ln + "</span>";
      if (/^@@/.test(ln)) return '<span class="tk-k">' + ln + "</span>";
      if (/^#/.test(ln)) return '<span class="tk-c">' + ln + "</span>";
      return ln;
    }).join("\n");
  }
  function highlight(code, lang) {
    code = String(code == null ? "" : code);
    if (code.length > 60000) return esc(code.slice(0, 60000));
    var l = normLang(lang);
    var e = esc(code);
    try {
      if (l === "diff") return hlDiff(code);
      if (l === "html" || l === "xml" || l === "svg" || l === "vue" || l === "svelte") return hlHTML(e);
      if (l === "css" || l === "scss" || l === "less") return hlCSS(e);
      return hlCommon(e);
    } catch (err) { return e; }
  }

  // ---------- downloads ----------
  function download(name, text, mime) {
    try {
      var blob = new Blob([String(text == null ? "" : text)], { type: mime || "text/plain;charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = String(name || "codigo.txt");
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 4000);
      return true;
    } catch (e) { return false; }
  }
  function crc32(bytes) {
    var t = crc32._t;
    if (!t) {
      t = new Uint32Array(256); crc32._t = t;
      for (var i = 0; i < 256; i++) {
        var c = i;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[i] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var j = 0; j < bytes.length; j++) crc = t[(crc ^ bytes[j]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function enc(s) {
    try { return new TextEncoder().encode(String(s)); }
    catch (e) {
      var u = unescape(encodeURIComponent(String(s))), arr = new Uint8Array(u.length);
      for (var i = 0; i < u.length; i++) arr[i] = u.charCodeAt(i);
      return arr;
    }
  }
  function downloadZip(zipName, files) {
    try {
      var encs = files.map(function (f) { return { name: String(f.name), data: enc(f.code || "") }; });
      var central = [], out = [], offset = 0;
      var now = new Date(), dosT = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
      var dosD = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
      function u16(v) { return [v & 255, (v >> 8) & 255]; }
      function u32(v) { return [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255]; }
      encs.forEach(function (f) {
        var nameB = enc(f.name), crc = crc32(f.data);
        var lh = [].concat([0x50, 0x4b, 0x03, 0x04], u16(20), u16(0x0800), u16(0), u16(dosT), u16(dosD), u32(crc), u32(f.data.length), u32(f.data.length), u16(nameB.length), u16(0));
        var head = new Uint8Array(lh);
        var rec = new Uint8Array(head.length + nameB.length + f.data.length);
        rec.set(head, 0); rec.set(nameB, head.length); rec.set(f.data, head.length + nameB.length);
        central.push({ h: lh, nameB: nameB, crc: crc, len: f.data.length, off: offset });
        out.push(rec); offset += rec.length;
      });
      var cSize = 0; central.forEach(function (c) { cSize += 46 + c.nameB.length; });
      var centralBuf = new Uint8Array(cSize), p = 0;
      central.forEach(function (c) {
        var ch = [].concat([0x50, 0x4b, 0x01, 0x02], u16(20), u16(20), u16(0x0800), u16(0), u16(dosT), u16(dosD), u32(c.crc), u32(c.len), u32(c.len), u16(c.nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.off));
        var hb = new Uint8Array(ch);
        centralBuf.set(hb, p); p += hb.length;
        centralBuf.set(c.nameB, p); p += c.nameB.length;
      });
      var end = new Uint8Array([].concat([0x50, 0x4b, 0x05, 0x06], u16(0), u16(0), u16(central.length), u16(central.length), u32(centralBuf.length), u32(offset), u16(0)));
      var total = offset + centralBuf.length + end.length;
      var zip = new Uint8Array(total), o = 0;
      out.forEach(function (r) { zip.set(r, o); o += r.length; });
      zip.set(centralBuf, o); o += centralBuf.length; zip.set(end, o);
      var blob = new Blob([zip], { type: "application/zip" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = zipName || "projeto-buggs.zip";
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 5000);
      return true;
    } catch (e) { return false; }
  }

  // ---------- coleta de blocos ----------
  function collectFromBubble(bubble) {
    var pres = bubble.querySelectorAll("pre[data-bcode]");
    var files = [];
    pres.forEach(function (pre, i) {
      var codeEl = pre.querySelector("code");
      var code = codeEl ? codeEl.textContent : pre.textContent;
      files.push({
        name: pre.getAttribute("data-file") || extFor(pre.getAttribute("data-lang") || "text", i),
        lang: pre.getAttribute("data-lang") || "text",
        code: code || ""
      });
    });
    return files;
  }

  // ---------- viewer IDE ----------
  var viewerEl = null, viewerState = null;
  function ensureViewer() {
    if (viewerEl && viewerEl.isConnected) {
      try {
        if (!viewerEl._bcodeCloseWired) {
          viewerEl._bcodeCloseWired = true;
          const _cb0 = viewerEl.querySelector("[data-vclose]");
          if (_cb0) _cb0.onclick = (e) => { try { if (e) e.stopPropagation(); } catch(_e) {} closeViewer(); };
          viewerEl.addEventListener("click", (e) => { if (e.target === viewerEl) closeViewer(); });
        }
      } catch(e) {}
      return viewerEl;
    }
    viewerEl = document.createElement("div");
    viewerEl.id = "bcodeViewer";
    viewerEl.className = "bcode-viewer";
    viewerEl.style.display = "none";
    viewerEl.innerHTML =
      '<div class="bcode-vhead">' +
        '<button class="icon-btn" data-vclose title="Fechar">✕</button>' +
        '<b data-vtitle>Projeto</b>' +
        '<span class="bcode-vcount" data-vcount></span>' +
        '<span style="flex:1"></span>' +
        '<div class="bcode-vtoggle" data-vviewport>' +
          '<button data-vp="desktop" class="on" title="Preview desktop">Desktop</button>' +
          '<button data-vp="mobile" title="Preview mobile">Mobile</button>' +
        "</div>" +
        '<button class="bcode-vbtn" data-vmode title="Alternar código/preview">Preview</button>' +
        '<button class="bcode-vbtn" data-vcopy>Copiar</button>' +
        '<button class="bcode-vbtn" data-vdl>Baixar</button>' +
        '<button class="bcode-vbtn primary" data-vzip>ZIP</button>' +
        '<button class="bcode-vbtn" data-vtab>Abrir em aba</button>' +
      "</div>" +
      '<div class="bcode-vtabs" data-vtabs></div>' +
      '<div class="bcode-vbody">' +
        '<div class="bcode-vside" data-vside></div>' +
        '<div class="bcode-vmain">' +
          '<textarea data-vedit spellcheck="false" placeholder="Edite o código aqui…"></textarea>' +
          '<div class="bcode-vprev" data-vprevwrap hidden>' +
            '<div class="bcode-vprevbar"><span data-vprevlabel>Preview</span><span data-vprevsize></span></div>' +
            '<iframe data-vprev sandbox="allow-scripts allow-modals" title="preview"></iframe>' +
            '<pre data-vconsole hidden></pre>' +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="bcode-vfoot">' +
        '<input data-vask type="text" placeholder="Descreva o ajuste e aperte Enter — ex: deixa o botão verde e centraliza" />' +
        '<button data-vsend>Pedir ajuste</button>' +
      "</div>";
    document.body.appendChild(viewerEl);
    try {
      // Fixa Voltar/Fechar: fecha direto, sem depender do enhance() ter rodado.
      if (!viewerEl._bcodeCloseWired) {
        viewerEl._bcodeCloseWired = true;
        const _cb = viewerEl.querySelector("[data-vclose]");
        if (_cb) _cb.onclick = (e) => { try { if (e) e.stopPropagation(); } catch(_e) {} closeViewer(); };
        viewerEl.addEventListener("click", (e) => { if (e.target === viewerEl) closeViewer(); });
      }
    } catch(e) {}
    return viewerEl;
  }
  function mimeFor(name) {
    if (/\.html?$/i.test(name)) return "text/html;charset=utf-8";
    if (/\.svg$/i.test(name)) return "image/svg+xml;charset=utf-8";
    if (/\.css$/i.test(name)) return "text/css;charset=utf-8";
    if (/\.js$/i.test(name)) return "text/javascript;charset=utf-8";
    if (/\.json$/i.test(name)) return "application/json;charset=utf-8";
    return "text/plain;charset=utf-8";
  }
  function renderViewer(opts) {
    opts = opts || {};
    var v = ensureViewer();
    try { wireViewerOnce(); } catch(e) {}
    viewerState = {
      files: (opts.files || []).slice(0, 24).map(function (f, i) {
        return { name: String(f.name || ("arquivo" + (i + 1))).slice(0, 80), lang: normLang(f.lang || langForFile(f.name)), code: String(f.code || "") };
      }),
      active: opts.active || 0,
      mode: opts.mode || "split", // code | split | preview
      vp: "desktop",
      onSend: typeof opts.onSend === "function" ? opts.onSend : null,
      onToast: typeof opts.onToast === "function" ? opts.onToast : null
    };
    if (!viewerState.files.length) return;
    viewerState.active = Math.max(0, Math.min(viewerState.active, viewerState.files.length - 1));
    paintViewer();
    v.style.display = "flex";
    try { document.body.style.overflow = "hidden"; } catch (e) {}
  }
  function paintViewer() {
    var v = ensureViewer();
    if (!viewerState) return;
    var st = viewerState;
    var title = v.querySelector("[data-vtitle]");
    var count = v.querySelector("[data-vcount]");
    var tabs = v.querySelector("[data-vtabs]");
    var side = v.querySelector("[data-vside]");
    var edit = v.querySelector("[data-vedit]");
    var prevWrap = v.querySelector("[data-vprevwrap]");
    var prev = v.querySelector("[data-vprev]");
    var cons = v.querySelector("[data-vconsole]");
    var modeBtn = v.querySelector("[data-vmode]");
    var cur = st.files[st.active];
    if (title) title.textContent = st.files.length > 1 ? ("Projeto · " + st.files.length + " arquivos") : cur.name;
    if (count) count.textContent = cur.lang + " · " + String(cur.code).split("\n").length + " linhas";
    // abas
    tabs.innerHTML = "";
    st.files.forEach(function (f, i) {
      var b = document.createElement("button");
      b.className = "bcode-vtab" + (i === st.active ? " on" : "");
      b.textContent = f.name;
      b.title = f.name + " (" + f.lang + ")";
      b.onclick = function () { saveEditToState(); st.active = i; paintViewer(); };
      tabs.appendChild(b);
    });
    // sidebar
    side.innerHTML = "";
    st.files.forEach(function (f, i) {
      var b = document.createElement("button");
      b.className = "bcode-vfile" + (i === st.active ? " on" : "");
      var dot = document.createElement("span"); dot.className = "bcode-vdot " + normLang(f.lang);
      var nm = document.createElement("span"); nm.textContent = f.name; nm.className = "bcode-vname";
      var lg = document.createElement("span"); lg.textContent = f.lang; lg.className = "bcode-vlang";
      b.appendChild(dot); b.appendChild(nm); b.appendChild(lg);
      b.onclick = function () { saveEditToState(); st.active = i; paintViewer(); };
      side.appendChild(b);
    });
    // editor
    if (document.activeElement !== edit) edit.value = cur.code;
    else if (edit.value !== cur.code && !edit._dirty) edit.value = cur.code;
    edit._dirty = false;
    edit.oninput = function () { edit._dirty = true; };
    // preview
    var showPrev = st.mode !== "code";
    var showCode = st.mode !== "preview";
    edit.style.display = showCode ? "" : "none";
    prevWrap.hidden = !showPrev;
    if (modeBtn) modeBtn.textContent = st.mode === "code" ? "Preview" : st.mode === "preview" ? "Código" : "Split";
    cons.hidden = true; cons.textContent = "";
    try {
      if (showPrev) {
        var label = v.querySelector("[data-vprevlabel]");
        var size = v.querySelector("[data-vprevsize]");
        saveEditToState(true);
        var curNow = st.files[st.active];
        if (isPreviewable(curNow.lang, curNow.name)) {
          if (label) label.textContent = "Preview · " + curNow.name;
          var html = curNow.code;
          // se for SVG puro, embrulha
          if (normLang(curNow.lang) === "svg" && !/<!DOCTYPE|<html/i.test(html)) {
            html = "<!DOCTYPE html><html><body style='margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff'>" + html + "</body></html>";
          }
          var blob = new Blob([html], { type: "text/html;charset=utf-8" });
          var url = URL.createObjectURL(blob);
          try { if (prev._url) URL.revokeObjectURL(prev._url); } catch (e) {}
          prev._url = url;
          prev.src = url;
          prev.style.width = st.vp === "mobile" ? "390px" : "100%";
          prev.style.maxWidth = "100%";
          prev.style.margin = st.vp === "mobile" ? "0 auto" : "0";
          if (size) size.textContent = st.vp === "mobile" ? "390px · mobile" : "responsivo · desktop";
        } else if (isRunnable(curNow.lang, curNow.name)) {
          if (label) label.textContent = "Console · " + curNow.name;
          if (size) size.textContent = "rode o JS isolado";
          var runner = "<!DOCTYPE html><html><body><pre id=o style='font:12px monospace;white-space:pre-wrap'></pre><script>" +
            "var o=document.getElementById('o');" +
            "function lg(){try{o.textContent+=Array.prototype.map.call(arguments,function(a){try{return typeof a==='object'?JSON.stringify(a):String(a)}catch(e){return String(a)}}).join(' ')+'\\n'}catch(e){}}" +
            "['log','info','warn','error'].forEach(function(k){var o2=console[k].bind(console);console[k]=function(){try{lg.apply(null,arguments)}catch(e){}return o2.apply(null,arguments)}});" +
            "window.onerror=function(m){lg('ERRO: '+m)};" +
            "try{\n" + curNow.code.replace(/<\/script/gi, "<\\/script") + "\n}catch(e){lg('ERRO: '+(e&&e.stack||e))}" +
            "</scr" + "ipt></body></html>";
          var b2 = new Blob([runner], { type: "text/html;charset=utf-8" });
          var u2 = URL.createObjectURL(b2);
          try { if (prev._url) URL.revokeObjectURL(prev._url); } catch (e2) {}
          prev._url = u2; prev.src = u2;
          prev.style.width = "100%";
          if (size) size.textContent = "";
        } else {
          // preview genérico: mostra HTML com código formatado
          if (label) label.textContent = "Preview indisponível p/ " + curNow.lang;
          if (size) size.textContent = "";
          prev.removeAttribute("src");
          try { if (prev._url) URL.revokeObjectURL(prev._url); } catch (e3) {}
          prev._url = "";
          cons.hidden = false;
          cons.textContent = "Esse tipo (" + curNow.lang + ") não tem preview visual.\nUse o editor ao lado + Copiar/Baixar.";
        }
      } else {
        try { prev.removeAttribute("src"); } catch (e) {}
      }
    } catch (e) {}
    // viewport toggle
    v.querySelectorAll("[data-vviewport] button").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-vp") === st.vp);
      b.onclick = function () { st.vp = b.getAttribute("data-vp"); paintViewer(); };
    });
  }
  function saveEditToState(silent) {
    try {
      var v = ensureViewer();
      var edit = v.querySelector("[data-vedit]");
      if (!viewerState || !edit) return;
      if (edit._dirty || silent) {
        // se o usuário editou, salva no arquivo ativo
        if (edit._dirty) viewerState.files[viewerState.active].code = edit.value;
        edit._dirty = false;
      }
    } catch (e) {}
  }
  function closeViewer() {
    saveEditToState();
    if (viewerEl) viewerEl.style.display = "none";
    try { document.body.style.overflow = ""; } catch (e) {}
  }
  function wireViewerOnce() {
    var v = ensureViewer();
    if (v._wired) return;
    v._wired = true;
    v.querySelector("[data-vclose]").onclick = closeViewer;
    v.addEventListener("click", function (e) {
      if (e.target === v) closeViewer();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && viewerEl && viewerEl.style.display !== "none") closeViewer();
    });
    v.querySelector("[data-vmode]").onclick = function () {
      if (!viewerState) return;
      saveEditToState();
      viewerState.mode = viewerState.mode === "code" ? "split" : viewerState.mode === "split" ? "preview" : "code";
      paintViewer();
    };
    v.querySelector("[data-vcopy]").onclick = function () {
      if (!viewerState) return;
      saveEditToState();
      var cur = viewerState.files[viewerState.active];
      copyText(cur.code, viewerState.onToast);
    };
    v.querySelector("[data-vdl]").onclick = function () {
      if (!viewerState) return;
      saveEditToState();
      var cur = viewerState.files[viewerState.active];
      download(cur.name, cur.code, mimeFor(cur.name));
      if (viewerState.onToast) viewerState.onToast("Baixado " + cur.name);
    };
    v.querySelector("[data-vzip]").onclick = function () {
      if (!viewerState) return;
      saveEditToState();
      var ok = downloadZip("projeto-buggs.zip", viewerState.files);
      if (viewerState.onToast) viewerState.onToast(ok ? "ZIP baixado" : "Não deu p/ gerar o ZIP");
    };
    v.querySelector("[data-vtab]").onclick = function () {
      if (!viewerState) return;
      saveEditToState();
      var cur = viewerState.files[viewerState.active];
      var blob = new Blob([cur.code], { type: mimeFor(cur.name) });
      var url = URL.createObjectURL(blob);
      try { window.open(url, "_blank", "noopener"); } catch (e) {}
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e2) {} }, 60000);
    };
    var ask = v.querySelector("[data-vask]");
    var sendAsk = function () {
      if (!viewerState) return;
      var t = String(ask.value || "").trim();
      if (!t) { if (viewerState.onToast) viewerState.onToast("Descreva o ajuste primeiro"); return; }
      saveEditToState();
      var cur = viewerState.files[viewerState.active];
      var msg = "Ajuste no arquivo " + cur.name + " (" + cur.lang + "): " + t + "\n\nCódigo atual:\n```" + cur.lang + ":" + cur.name + "\n" + cur.code.slice(0, 6000) + "\n```";
      ask.value = "";
      closeViewer();
      if (viewerState.onSend) viewerState.onSend(msg);
    };
    v.querySelector("[data-vsend]").onclick = sendAsk;
    ask.addEventListener("keydown", function (e) { if (e.key === "Enter") sendAsk(); });
  }

  function copyText(t, onToast) {
    var s = String(t || "");
    var done = function () { if (onToast) onToast("Copiado"); };
    var fb = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = s; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        document.execCommand("copy"); ta.remove(); done();
      } catch (e) { if (onToast) onToast("Não copiou"); }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(done, fb);
      else fb();
    } catch (e) { fb(); }
  }

  // ---------- enhance ----------
  function enhance(rootEl, opts) {
    if (!rootEl || rootEl.nodeType !== 1) return 0;
    opts = opts || {};
    var onSend = typeof opts.onSend === "function" ? opts.onSend : null;
    var onToast = typeof opts.onToast === "function" ? opts.onToast : null;
    var onCopy = typeof opts.onCopy === "function" ? opts.onCopy : function (t) { copyText(t, onToast); };
    wireViewerOnce();
    var pres = rootEl.querySelectorAll("pre");
    var n = 0;
    pres.forEach(function (pre) {
      try {
        if (pre.hasAttribute("data-bcode")) return;
        if (pre.closest && pre.closest(".bcode-viewer")) return;
        var codeEl = pre.querySelector("code");
        var code = codeEl ? codeEl.textContent : pre.textContent;
        if (!code || !String(code).trim()) return;
        // ignora blocos minúsculos inline disfarçados (menos de 2 chars sem quebra)? mantém blocos reais
        var info = pre.getAttribute("data-info") || pre.getAttribute("data-lang") || (codeEl && codeEl.getAttribute("data-lang")) || "";
        if (!info && codeEl) {
          var cls = codeEl.className || "";
          var m = cls.match(/lang(?:uage)?-([A-Za-z0-9+#-]+)/i);
          if (m) info = m[1];
        }
        var idx = rootEl.querySelectorAll("pre[data-bcode]").length;
        var pf = parseInfo(info, code, idx);
        var lang = pf.lang, file = pf.file;
        var lines = String(code).split("\n").length;

        pre.setAttribute("data-bcode", "1");
        pre.setAttribute("data-lang", lang);
        pre.setAttribute("data-file", file);
        // highlight
        var html = highlight(code, lang);
        if (codeEl) codeEl.innerHTML = html;
        else pre.innerHTML = "<code>" + html + "</code>";

        // wrap
        var wrap = document.createElement("div");
        wrap.className = "bcode";
        pre.parentNode.insertBefore(wrap, pre);
        wrap.appendChild(pre);

        var head = document.createElement("div");
        head.className = "bcode-head";
        var left = document.createElement("div");
        left.className = "bcode-left";
        var dot = document.createElement("span");
        dot.className = "bcode-dot " + normLang(lang);
        var lb = document.createElement("span");
        lb.className = "bcode-lang"; lb.textContent = lang;
        var fn = document.createElement("span");
        fn.className = "bcode-file"; fn.textContent = file;
        fn.title = file + " · " + lines + " linhas";
        var ln = document.createElement("span");
        ln.className = "bcode-lines"; ln.textContent = lines + (lines === 1 ? " linha" : " linhas");
        left.appendChild(dot); left.appendChild(lb); left.appendChild(fn); left.appendChild(ln);

        var acts = document.createElement("div");
        acts.className = "bcode-acts";
        function mkBtn(label, title, fn2, primary) {
          var b = document.createElement("button");
          b.className = "bcode-btn" + (primary ? " primary" : "");
          b.textContent = label; b.title = title || label;
          b.onclick = fn2;
          acts.appendChild(b);
          return b;
        }
        mkBtn("Copiar", "Copiar código", function (e) { e.stopPropagation(); onCopy(code); });
        mkBtn("Baixar", "Baixar " + file, function (e) {
          e.stopPropagation();
          download(file, code, mimeFor(file));
          if (onToast) onToast("Baixado " + file);
        });
        if (isPreviewable(lang, file)) {
          mkBtn("Preview", "Abrir preview ao vivo", function (e) {
            e.stopPropagation();
            var files = collectFromBubble(wrap.closest(".markdown-content") || rootEl);
            if (!files.length) files = [{ name: file, lang: lang, code: code }];
            renderViewer({ files: files, active: Math.max(0, files.findIndex(function (f) { return f.name === file; })), mode: "split", onSend: onSend, onToast: onToast });
          }, true);
        } else if (isRunnable(lang, file)) {
          mkBtn("Rodar", "Rodar JS isolado", function (e) {
            e.stopPropagation();
            renderViewer({ files: [{ name: file, lang: lang, code: code }], active: 0, mode: "split", onSend: onSend, onToast: onToast });
          }, true);
        }
        mkBtn("Expandir", "Abrir no IDE", function (e) {
          e.stopPropagation();
          var files = collectFromBubble(wrap.closest(".markdown-content") || rootEl);
          if (!files.length) files = [{ name: file, lang: lang, code: code }];
          renderViewer({ files: files, active: Math.max(0, files.findIndex(function (f) { return f.name === file; })), mode: "code", onSend: onSend, onToast: onToast });
        });
        head.appendChild(left); head.appendChild(acts);
        wrap.insertBefore(head, pre);

        // quick actions (estilo Codex: explicar / corrigir / melhorar / testes)
        var qa = document.createElement("div");
        qa.className = "bcode-qa";
        function qaBtn(label, prompt) {
          var b = document.createElement("button");
          b.textContent = label;
          b.onclick = function (e) {
            e.stopPropagation();
            if (!onSend) { if (onToast) onToast("Envio indisponível aqui"); return; }
            onSend(prompt + "\n\n```" + lang + ":" + file + "\n" + String(code).slice(0, 6000) + "\n```");
          };
          qa.appendChild(b);
        }
        qaBtn("Explicar", "Explique esse código linha por linha, de forma direta:");
        qaBtn("Corrigir bug", "Encontre e corrija o bug nesse código, mostrando o código corrigido completo:");
        qaBtn("Melhorar", "Melhore esse código (performance + legibilidade), mostrando o resultado completo:");
        qaBtn("Testes", "Gere testes básicos para esse código:");
        wrap.appendChild(qa);
        n++;
      } catch (e) {}
    });

    // barra de projeto (2+ blocos na mesma bolha)
    try {
      var bubbles = rootEl.classList && rootEl.classList.contains("markdown-content") ? [rootEl] : Array.prototype.slice.call(rootEl.querySelectorAll(".markdown-content"));
      bubbles.forEach(function (b) {
        if (b.querySelector(".bcode-proj") || b.closest(".bcode-viewer")) return;
        var blocks = b.querySelectorAll("pre[data-bcode]");
        if (blocks.length < 2) return;
        var files = collectFromBubble(b);
        var bar = document.createElement("div");
        bar.className = "bcode-proj";
        var t = document.createElement("span");
        t.innerHTML = "Projeto com <b>" + files.length + " arquivos</b> detectado";
        bar.appendChild(t);
        function pBtn(label, fn3, primary) {
          var btn = document.createElement("button");
          btn.className = "bcode-btn" + (primary ? " primary" : "");
          btn.textContent = label; btn.onclick = fn3;
          bar.appendChild(btn);
        }
        pBtn("Abrir IDE", function () { renderViewer({ files: files, active: 0, mode: "split", onSend: onSend, onToast: onToast }); }, true);
        pBtn("Baixar ZIP", function () {
          var ok = downloadZip("projeto-buggs.zip", files);
          if (onToast) onToast(ok ? "ZIP baixado" : "Não deu p/ gerar o ZIP");
        });
        pBtn("Copiar tudo", function () {
          onCopy(files.map(function (f) { return "// " + f.name + "\n" + f.code; }).join("\n\n"));
        });
        b.appendChild(bar);
      });
    } catch (e) {}

    return n;
  }

  window.BuggsCode = {
    enhance: enhance,
    openViewer: renderViewer,
    closeViewer: closeViewer,
    download: download,
    downloadZip: downloadZip,
    highlight: highlight,
    parseInfo: parseInfo,
    version: "1.0.0"
  };
})();
