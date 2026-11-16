/* BUGGS GenUI v2 — motor de Generative UI (estilo ChatGPT, mais avançado)
 * Uso:
 *   <script src="src/genui.js"></script>
 *   BuggsGenUI.renderInto(html) / BuggsGenUI.renderJSON(jsonStr) -> html string
 *   BuggsGenUI.wire(container, { onSend, onToast, onCopy }) — delegação de eventos
 *   BuggsGenUI.openDoc({title, bodyHTML}) / closeDoc()
 *
 * Contrato com a IA: ela emite blocos ```genui com JSON (objeto ou array).
 * Aqui NUNCA executamos script da IA: tudo é escapado, URLs validadas,
 * iframes só de hosts permitidos (OSM / YouTube).
 */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escAttr(s) {
    return esc(s).replace(/"/g, "&quot;");
  }
  function clamp(n, a, b) {
    n = Number(n);
    if (!isFinite(n)) n = a;
    return Math.max(a, Math.min(b, n));
  }
  function isHttpUrl(u) {
    try {
      const x = new URL(String(u || ""), "https://x.invalid");
      return x.protocol === "http:" || x.protocol === "https:";
    } catch (e) { return false; }
  }
  function cleanUrl(u) {
    const s = String(u || "").trim();
    if (!s) return "";
    if (/^\s*javascript:/i.test(s) || /^\s*data:/i.test(s) || /^\s*vbscript:/i.test(s)) return "";
    if (!isHttpUrl(s)) return "";
    return s;
  }
  function hostOf(u) {
    try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ""; }
  }
  function shortText(s, n) {
    s = String(s == null ? "" : s);
    return s.length > n ? s.slice(0, n) : s;
  }

  // ---------- tiny markdown (só o essencial, seguro: escapa primeiro) ----------
  function miniMd(t) {
    let h = esc(t || "");
    h = h.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    h = h.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    h = h.replace(/\[(.+?)\]\((https?:.+?)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    h = h.replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    h = h.replace(/\n/g, "<br/>");
    return h;
  }

  function stars(r, max) {
    max = max || 5;
    r = Number(r) || 0;
    let out = '<span class="gu-stars" aria-label="' + escAttr(String(r)) + ' de ' + max + '">';
    for (let i = 1; i <= max; i++) {
      out += '<span class="gu-star' + (i <= Math.round(r) ? " on" : "") + '">★</span>';
    }
    return out + "</span>";
  }

  function btnHTML(a) {
    if (!a || typeof a !== "object") return "";
    const label = shortText(a.label || a.text || "Abrir", 60);
    if (!label) return "";
    const action = String(a.action || (a.url ? "link" : "send")).toLowerCase();
    if (action === "link" || a.url) {
      const url = cleanUrl(a.url || a.value || "");
      if (!url) return "";
      return '<a class="gu-btn" href="' + escAttr(url) + '" target="_blank" rel="noopener">' + esc(label) + "</a>";
    }
    if (action === "copy") {
      return '<button class="gu-btn" data-gu-copy="' + escAttr(shortText(a.value != null ? a.value : label, 2000)) + '">' + esc(label) + "</button>";
    }
    // default: send
    return '<button class="gu-btn" data-gu-send="' + escAttr(shortText(a.value != null ? a.value : label, 1000)) + '">' + esc(label) + "</button>";
  }

  function headHTML(c) {
    let h = "";
    if (c.badge) h += '<span class="gu-badge">' + esc(shortText(c.badge, 40)) + "</span>";
    if (c.title) h += '<h4 class="gu-h">' + esc(shortText(c.title, 140)) + "</h4>";
    if (c.sub || c.subtitle) h += '<div class="gu-sub">' + esc(shortText(c.sub || c.subtitle, 200)) + "</div>";
    if (c.text || c.desc) h += '<p class="gu-p">' + esc(shortText(c.text || c.desc, 900)) + "</p>";
    return h;
  }

  // ---------- componentes ----------
  function cCard(c) {
    let h = '<div class="gu-card">';
    if (c.image && cleanUrl(c.image)) h += '<img class="gu-img" loading="lazy" src="' + escAttr(cleanUrl(c.image)) + '" alt="' + escAttr(shortText(c.title || "imagem", 80)) + '" />';
    h += headHTML(c);
    if (c.price) h += '<div class="gu-price">' + esc(shortText(c.price, 40)) + (c.oldPrice ? ' <s class="gu-old">' + esc(shortText(c.oldPrice, 40)) + "</s>" : "") + "</div>";
    if (c.rating != null) h += '<div class="gu-rate-row">' + stars(c.rating) + '<span class="gu-muted">' + esc(shortText(c.rating, 10)) + "</span></div>";
    if (Array.isArray(c.rows)) {
      for (const r of c.rows.slice(0, 14)) {
        if (!r) continue;
        const k = esc(shortText(r.k != null ? r.k : (r[0] != null ? r[0] : ""), 60));
        const v = esc(shortText(r.v != null ? r.v : (r[1] != null ? r[1] : ""), 200));
        if (k || v) h += '<div class="gu-kv"><span>' + k + "</span><span>" + v + "</span></div>";
      }
    }
    if (Array.isArray(c.actions) && c.actions.length) {
      h += '<div class="gu-btnrow">' + c.actions.slice(0, 4).map(btnHTML).join("") + "</div>";
    }
    return h + "</div>";
  }

  function cOptions(c) {
    const opts = Array.isArray(c.options) ? c.options : [];
    const multi = !!c.multi;
    let h = '<div class="gu-card gu-opts-card">';
    h += headHTML(c);
    h += '<div class="gu-opts' + (multi ? " multi" : "") + '">';
    for (const o of opts.slice(0, 10)) {
      const label = esc(shortText(typeof o === "string" ? o : (o.label || o.value || ""), 80));
      const val = typeof o === "string" ? o : (o.value || o.label || "");
      const desc = typeof o === "object" && o.desc ? '<small>' + esc(shortText(o.desc, 100)) + "</small>" : "";
      if (!label) continue;
      if (multi) h += '<button class="gu-opt" data-gu-toggle="" data-gu-val="' + escAttr(shortText(val, 500)) + '">' + label + desc + "</button>";
      else h += '<button class="gu-opt" data-gu-send="' + escAttr(shortText(val, 500)) + '">' + label + desc + "</button>";
    }
    h += "</div>";
    if (multi) h += '<div class="gu-btnrow"><button class="gu-btn primary" data-gu-multisend="">Enviar seleção</button></div>';
    return h + "</div>";
  }

  function cTable(c) {
    let h = '<div class="gu-card gu-table-card">' + headHTML(c) + '<div class="gu-tablewrap"><table class="gu-table">';
    if (Array.isArray(c.head)) h += "<tr>" + c.head.slice(0, 7).map((x) => "<th>" + esc(shortText(x, 60)) + "</th>").join("") + "</tr>";
    if (Array.isArray(c.rows)) for (const r of c.rows.slice(0, 20)) {
      if (Array.isArray(r)) h += "<tr>" + r.slice(0, 7).map((x) => "<td>" + esc(shortText(x, 140)) + "</td>").join("") + "</tr>";
    }
    return h + "</table></div></div>";
  }

  function cSteps(c) {
    const steps = Array.isArray(c.steps) ? c.steps : [];
    const checkable = c.checkable !== false;
    let h = '<div class="gu-card">' + headHTML(c) + '<div class="gu-steps">';
    steps.slice(0, 14).forEach((s, i) => {
      const tt = esc(shortText(typeof s === "string" ? s : (s.t || s.title || ""), 180));
      const dd = (typeof s === "object" && (s.d || s.desc)) ? esc(shortText(s.d || s.desc, 320)) : "";
      if (!tt) return;
      h += '<button class="gu-step' + (checkable ? " checkable" : "") + '" data-gu-step="">' +
        '<span class="n">' + (i + 1) + '</span><span>' + tt + (dd ? "<br/><span class='gu-muted'>" + dd + "</span>" : "") + "</span>" +
        (checkable ? '<span class="gu-check">✓</span>' : "") + "</button>";
    });
    return h + "</div></div>";
  }

  function cChecklist(c) {
    const items = Array.isArray(c.items || c.steps) ? (c.items || c.steps) : [];
    let h = '<div class="gu-card">' + headHTML(c) + '<div class="gu-checks">';
    items.slice(0, 16).forEach((s) => {
      const t = esc(shortText(typeof s === "string" ? s : (s.t || s.title || s.text || ""), 180));
      if (!t) return;
      const done = typeof s === "object" && (s.done || s.checked) ? " done" : "";
      h += '<button class="gu-checkrow' + done + '" data-gu-check="">' +
        '<span class="box">' + (done ? "✓" : "") + '</span><span>' + t + "</span></button>";
    });
    return h + '<div class="gu-muted gu-small" data-gu-count=""></div></div>';
  }

  function cAlert(c) {
    const tone = /success|warn|danger|info/.test(String(c.tone || "")) ? c.tone : "info";
    return '<div class="gu-alert ' + tone + '">' +
      (c.title ? "<b>" + esc(shortText(c.title, 120)) + "</b><br/>" : "") +
      esc(shortText(c.text || c.message || "", 800)) + "</div>";
  }

  function cStats(c) {
    const items = Array.isArray(c.items || c.stats) ? (c.items || c.stats) : [];
    let h = '<div class="gu-stats">';
    for (const s of items.slice(0, 6)) {
      if (!s || typeof s !== "object") continue;
      const up = /up|\+|alta|subiu|good/i.test(String(s.trend || s.delta || ""));
      const down = /down|-|queda|caiu|bad/i.test(String(s.trend || s.delta || ""));
      h += '<div class="gu-stat"><div class="gu-stat-l">' + esc(shortText(s.label || "", 50)) + "</div>" +
        '<div class="gu-stat-v">' + esc(shortText(s.value != null ? s.value : "", 50)) + "</div>" +
        (s.delta ? '<div class="gu-delta ' + (up ? "up" : down ? "down" : "") + '">' + esc(shortText(s.delta, 30)) + "</div>" : "") + "</div>";
    }
    return h + "</div>";
  }

  function cProgress(c) {
    const items = Array.isArray(c.items || c.bars) ? (c.items || c.bars) : [];
    let h = '<div class="gu-card">' + headHTML(c);
    for (const b of items.slice(0, 10)) {
      if (!b || typeof b !== "object") continue;
      const v = clamp(b.value != null ? b.value : b.pct, 0, 100);
      h += '<div class="gu-bar-row"><div class="gu-bar-top"><span>' + esc(shortText(b.label || "", 60)) + '</span><span class="gu-muted">' + v + "%" + (b.hint ? " · " + esc(shortText(b.hint, 60)) : "") + "</span></div>" +
        '<div class="gu-bar"><i style="width:' + v + '%"></i></div></div>';
    }
    return h + "</div>";
  }

  function cTimeline(c) {
    const items = Array.isArray(c.items || c.events) ? (c.items || c.events) : [];
    let h = '<div class="gu-card">' + headHTML(c) + '<div class="gu-tl">';
    for (const e of items.slice(0, 14)) {
      if (!e || typeof e !== "object") continue;
      h += '<div class="gu-tl-item"><div class="gu-tl-dot"></div><div>' +
        (e.date ? '<div class="gu-tl-date">' + esc(shortText(e.date, 40)) + "</div>" : "") +
        (e.title ? '<div class="gu-tl-t">' + esc(shortText(e.title, 140)) + "</div>" : "") +
        (e.text ? '<div class="gu-muted">' + esc(shortText(e.text, 300)) + "</div>" : "") + "</div></div>";
    }
    return h + "</div></div>";
  }

  function cAccordion(c) {
    const items = Array.isArray(c.items || c.faq) ? (c.items || c.faq) : [];
    let h = '<div class="gu-acc">' + (c.title ? '<h4 class="gu-h">' + esc(shortText(c.title, 140)) + "</h4>" : "");
    for (const it of items.slice(0, 12)) {
      if (!it || typeof it !== "object") continue;
      h += '<div class="gu-acc-item"><button class="gu-acc-head" data-gu-acc="">' + esc(shortText(it.title || it.q || "", 160)) +
        '<span class="gu-acc-ic">›</span></button><div class="gu-acc-body">' + miniMd(shortText(it.text || it.a || "", 1200)) + "</div></div>";
    }
    return h + "</div>";
  }

  function cTabs(c) {
    const tabs = Array.isArray(c.tabs) ? c.tabs : [];
    if (!tabs.length) return "";
    let h = '<div class="gu-tabs" data-gu-tabs="">' + (c.title ? '<h4 class="gu-h">' + esc(shortText(c.title, 140)) + "</h4>" : "") + '<div class="gu-tabheads">';
    tabs.slice(0, 8).forEach((t, i) => {
      h += '<button class="gu-tabhead' + (i === 0 ? " on" : "") + '" data-gu-tab="' + i + '">' + esc(shortText(t.title || ("Aba " + (i + 1)), 40)) + "</button>";
    });
    h += '</div><div class="gu-tabpanes">';
    tabs.slice(0, 8).forEach((t, i) => {
      const body = t.text || t.content || t.desc || "";
      let inner = '<div class="gu-tab-md">' + miniMd(shortText(body, 2000)) + "</div>";
      if (t.body && typeof t.body === "object") inner += component(t.body);
      if (Array.isArray(t.actions)) inner += '<div class="gu-btnrow">' + t.actions.slice(0, 3).map(btnHTML).join("") + "</div>";
      h += '<div class="gu-tabpane' + (i === 0 ? " on" : "") + '" data-gu-pane="' + i + '">' + inner + "</div>";
    });
    return h + "</div></div>";
  }

  function cGallery(c) {
    const items = Array.isArray(c.items || c.cards) ? (c.items || c.cards) : [];
    let h = '<div class="gu-galwrap">' + headHTML(c) + '<div class="gu-gal">';
    for (const g of items.slice(0, 12)) {
      if (!g || typeof g !== "object") continue;
      h += '<div class="gu-gal-card">';
      if (g.image && cleanUrl(g.image)) h += '<img loading="lazy" src="' + escAttr(cleanUrl(g.image)) + '" alt="' + escAttr(shortText(g.title || "", 60)) + '" />';
      if (g.title) h += '<b>' + esc(shortText(g.title, 80)) + "</b>";
      if (g.sub) h += '<div class="gu-muted gu-small">' + esc(shortText(g.sub, 120)) + "</div>";
      if (g.price) h += '<div class="gu-price sm">' + esc(shortText(g.price, 30)) + "</div>";
      if (g.value || g.action) h += '<button class="gu-btn sm" data-gu-send="' + escAttr(shortText(g.value || g.title || "", 300)) + '">' + esc(shortText(g.cta || "Escolher", 30)) + "</button>";
      else if (g.url && cleanUrl(g.url)) h += '<a class="gu-btn sm" href="' + escAttr(cleanUrl(g.url)) + '" target="_blank" rel="noopener">Abrir</a>';
      h += "</div>";
    }
    return h + "</div></div>";
  }

  function cPlans(c) {
    const plans = Array.isArray(c.plans) ? c.plans : [];
    let h = '<div class="gu-plans">' + headHTML(c);
    for (const p of plans.slice(0, 4)) {
      if (!p || typeof p !== "object") continue;
      h += '<div class="gu-plan' + (p.highlight ? " hi" : "") + '">' +
        (p.highlight ? '<span class="gu-badge">Recomendado</span>' : "") +
        '<b>' + esc(shortText(p.name || "", 60)) + "</b>" +
        (p.price ? '<div class="gu-plan-price">' + esc(shortText(p.price, 40)) + "</div>" : "") +
        (Array.isArray(p.features) ? '<ul>' + p.features.slice(0, 10).map((f) => "<li>" + esc(shortText(f, 120)) + "</li>").join("") + "</ul>" : "") +
        (p.cta ? '<button class="gu-btn' + (p.highlight ? " primary" : "") + '" data-gu-send="' + escAttr(shortText(p.ctaValue || p.cta || p.name || "", 200)) + '">' + esc(shortText(p.cta, 40)) + "</button>" : "") +
        "</div>";
    }
    return h + "</div>";
  }

  function cQuiz(c) {
    const opts = Array.isArray(c.options) ? c.options : [];
    const hasKey = c.answer != null && c.answer !== "";
    let h = '<div class="gu-card gu-quiz" data-gu-quiz="' + escAttr(String(hasKey ? c.answer : "")) + '">';
    h += '<b>' + esc(shortText(c.question || c.title || "Quiz", 220)) + "</b>";
    h += '<div class="gu-opts">';
    opts.slice(0, 6).forEach((o, i) => {
      h += '<button class="gu-opt" data-gu-quizopt="' + i + '">' + esc(shortText(typeof o === "string" ? o : (o.label || o), 120)) + "</button>";
    });
    h += '</div><div class="gu-muted gu-small" data-gu-quizmsg="">' + (hasKey ? "Toque numa alternativa." : "") + "</div>";
    if (c.explain && hasKey) h += '<div class="gu-quiz-exp" hidden>' + esc(shortText(c.explain, 500)) + "</div>";
    return h + "</div>";
  }

  function cPoll(c) {
    const opts = Array.isArray(c.options) ? c.options : [];
    let h = '<div class="gu-card" data-gu-poll="">' + headHTML({ title: c.question || c.title, sub: "Toque para votar (só nesta tela)" });
    h += '<div class="gu-pollopts">';
    opts.slice(0, 6).forEach((o) => {
      h += '<button class="gu-pollopt" data-gu-vote="">' + esc(shortText(typeof o === "string" ? o : (o.label || ""), 100)) +
        '<span class="gu-pollbar"><i></i></span><span class="gu-pollpct gu-muted">0%</span></button>';
    });
    return h + "</div></div>";
  }

  function cForm(c) {
    const fields = Array.isArray(c.fields) ? c.fields : [];
    let h = '<form class="gu-card gu-form" data-gu-form="">' + headHTML(c);
    fields.slice(0, 10).forEach((f, i) => {
      if (!f || typeof f !== "object") return;
      const name = shortText(f.name || f.label || ("campo" + (i + 1)), 40);
      const label = esc(shortText(f.label || name, 60));
      const type = String(f.type || "text").toLowerCase();
      const nm = escAttr(name);
      if (type === "select" && Array.isArray(f.options)) {
        h += '<label class="gu-f"><span>' + label + "</span><select name=\"" + nm + "\">" +
          f.options.slice(0, 20).map((o) => "<option>" + esc(shortText(typeof o === "string" ? o : (o.label || o.value || ""), 60)) + "</option>").join("") + "</select></label>";
      } else if (type === "textarea") {
        h += '<label class="gu-f"><span>' + label + '</span><textarea name="' + nm + '" placeholder="' + escAttr(shortText(f.placeholder || "", 80)) + '">' + esc(shortText(f.value || "", 300)) + "</textarea></label>";
      } else if (type === "range" || type === "number") {
        h += '<label class="gu-f"><span>' + label + ' <b data-gu-rangeval="">' + esc(shortText(f.value != null ? f.value : "", 20)) + '</b></span>' +
          '<input type="range" name="' + nm + '" min="' + escAttr(String(f.min != null ? f.min : 0)) + '" max="' + escAttr(String(f.max != null ? f.max : 100)) + '" value="' + escAttr(String(f.value != null ? f.value : 50)) + '" /></label>';
      } else if (type === "toggle" || type === "checkbox") {
        h += '<label class="gu-f inline"><input type="checkbox" name="' + nm + '"' + (f.value ? " checked" : "") + " /><span>" + label + "</span></label>";
      } else if (type === "date") {
        h += '<label class="gu-f"><span>' + label + '</span><input type="date" name="' + nm + '" value="' + escAttr(shortText(f.value || "", 20)) + '" /></label>';
      } else {
        h += '<label class="gu-f"><span>' + label + '</span><input type="text" name="' + nm + '" placeholder="' + escAttr(shortText(f.placeholder || "", 80)) + '" value="' + escAttr(shortText(f.value || "", 200)) + '" /></label>';
      }
    });
    h += '<button class="gu-btn primary" type="submit">' + esc(shortText(c.submit || c.cta || "Enviar", 40)) + "</button></form>";
    return h;
  }

  function cChart(c) {
    const kind = String(c.kind || c.chart || "bar").toLowerCase();
    const labels = Array.isArray(c.labels) ? c.labels.slice(0, 12) : [];
    let values = [];
    if (Array.isArray(c.values)) values = c.values.slice(0, 12).map(Number);
    else if (c.series && Array.isArray(c.series.values)) values = c.series.values.slice(0, 12).map(Number);
    else if (Array.isArray(c.series) && c.series[0] && Array.isArray(c.series[0].values)) values = c.series[0].values.slice(0, 12).map(Number);
    else if (Array.isArray(c.data)) values = c.data.slice(0, 12).map(Number);
    values = values.map((v) => (isFinite(v) ? v : 0));
    const max = Math.max.apply(null, [1].concat(values));
    let h = '<div class="gu-card">' + headHTML(c);
    if (kind === "donut") {
      const total = values.reduce((a, b) => a + b, 0) || 1;
      let acc = 0;
      const R = 40, CIRC = 2 * Math.PI * R;
      let segs = values.map((v, i) => {
        const frac = v / total;
        const dash = (frac * CIRC).toFixed(1) + " " + (CIRC - frac * CIRC).toFixed(1);
        const off = (-acc * CIRC).toFixed(1);
        acc += frac;
        return '<circle r="' + R + '" cx="55" cy="55" fill="none" stroke-width="16" class="gu-donut-s' + (i % 6) + '" stroke-dasharray="' + dash + '" stroke-dashoffset="' + off + '" transform="rotate(-90 55 55)"/>';
      }).join("");
      h += '<div class="gu-donutwrap"><svg viewBox="0 0 110 110" class="gu-donut">' + segs + '<text x="55" y="60" text-anchor="middle" class="gu-donut-t">' + esc(shortText(c.center || (total % 1 ? total.toFixed(1) : String(total)), 12)) + "</text></svg>";
      h += '<div class="gu-legend">' + labels.map((l, i) => '<span><i class="gu-dot d' + (i % 6) + '"></i>' + esc(shortText(l, 40)) + " · " + (values[i] != null ? values[i] : "") + "</span>").join("") + "</div></div>";
    } else if (kind === "line") {
      const W = 320, H = 110, P = 8;
      const pts = values.map((v, i) => {
        const x = values.length < 2 ? W / 2 : P + (i * (W - P * 2)) / (values.length - 1);
        const y = H - P - (v / max) * (H - P * 2);
        return x.toFixed(1) + "," + y.toFixed(1);
      }).join(" ");
      h += '<svg viewBox="0 0 ' + W + " " + H + '" class="gu-line" preserveAspectRatio="none"><polyline points="' + escAttr(pts) + '" fill="none" stroke-width="2.5"/>' +
        values.map((v, i) => {
          const x = values.length < 2 ? W / 2 : P + (i * (W - P * 2)) / (values.length - 1);
          const y = H - P - (v / max) * (H - P * 2);
          return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.5"/>';
        }).join("") + "</svg>" +
        '<div class="gu-xlabels">' + labels.map((l) => "<span>" + esc(shortText(l, 16)) + "</span>").join("") + "</div>";
    } else {
      h += '<div class="gu-bars">';
      values.forEach((v, i) => {
        const pct = Math.max(2, Math.round((v / max) * 100));
        h += '<div class="gu-barrow"><span class="gu-blabel">' + esc(shortText(labels[i] != null ? labels[i] : ("Item " + (i + 1)), 28)) + '</span>' +
          '<span class="gu-bartrack"><i style="width:' + pct + '%"></i></span>' +
          '<span class="gu-bval">' + esc(String(values[i])) + "</span></div>";
      });
      h += "</div>";
    }
    return h + "</div>";
  }

  function cButtons(c) {
    const arr = Array.isArray(c.buttons) ? c.buttons : (Array.isArray(c.actions) ? c.actions : []);
    return '<div class="gu-btnrow wrap">' + arr.slice(0, 6).map(btnHTML).join("") + "</div>";
  }

  function cCode(c) {
    const code = shortText(c.code || c.text || "", 4000);
    return '<div class="gu-codecard"><div class="gu-codehead"><span>' + esc(shortText(c.lang || c.title || "código", 30)) + '</span>' +
      '<button class="gu-mini" data-gu-copy="' + escAttr(code) + '">Copiar</button></div>' +
      "<pre><code>" + esc(code) + "</code></pre></div>";
  }

  function cImage(c) {
    const src = cleanUrl(c.src || c.image || c.url || "");
    if (!src) return "";
    return '<figure class="gu-fig"><img loading="lazy" src="' + escAttr(src) + '" alt="' + escAttr(shortText(c.alt || c.title || "", 80)) + '" />' +
      ((c.caption || c.title) ? "<figcaption>" + esc(shortText(c.caption || c.title, 160)) + "</figcaption>" : "") + "</figure>";
  }

  function cVideo(c) {
    const src = String(c.src || c.url || "").trim();
    if (!src) return "";
    const yt = src.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (yt) {
      return '<div class="gu-vid"><iframe src="https://www.youtube-nocookie.com/embed/' + escAttr(yt[1]) + '" title="video" frameborder="0" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>' +
        (c.caption ? '<div class="gu-muted gu-small">' + esc(shortText(c.caption, 160)) + "</div>" : "") + "</div>";
    }
    const clean = cleanUrl(src);
    if (!clean) return "";
    return '<div class="gu-vid"><video controls preload="metadata" src="' + escAttr(clean) + '"></video>' +
      (c.caption ? '<div class="gu-muted gu-small">' + esc(shortText(c.caption, 160)) + "</div>" : "") + "</div>";
  }

  function cMap(c) {
    let lat = Number(c.lat), lon = Number(c.lon != null ? c.lon : c.lng);
    const q = shortText(c.q || c.query || c.place || "", 120);
    if ((!isFinite(lat) || !isFinite(lon)) && !q) return "";
    let inner = "";
    if (isFinite(lat) && isFinite(lon)) {
      const d = 0.06 / (Number(c.zoom || 13) / 10);
      const bbox = (lon - d) + "%2C" + (lat - d * 0.6) + "%2C" + (lon + d) + "%2C" + (lat + d * 0.6);
      inner = '<iframe loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=' + bbox + "&layer=mapnik&marker=" + lat.toFixed(5) + "%2C" + lon.toFixed(5) + '"></iframe>';
    } else {
      inner = '<iframe loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=-46.7%2C-23.6%2C-46.5%2C-23.5&layer=mapnik"></iframe>';
    }
    return '<div class="gu-card gu-map">' + headHTML({ title: c.title || q || "Mapa", sub: c.sub || (isFinite(lat) ? lat.toFixed(4) + ", " + lon.toFixed(4) : "") }) +
      '<div class="gu-mapframe">' + inner + "</div>" +
      (q ? '<a class="gu-btn sm" target="_blank" rel="noopener" href="https://www.openstreetmap.org/search?query=' + escAttr(encodeURIComponent(q)) + '">Abrir mapa</a>' : "") + "</div>";
  }

  function cItinerary(c) {
    const days = Array.isArray(c.days || c.items) ? (c.days || c.items) : [];
    let h = '<div class="gu-card">' + headHTML(c);
    days.slice(0, 10).forEach((d, i) => {
      if (!d || typeof d !== "object") return;
      h += '<div class="gu-day"><span class="gu-dayn">D' + (i + 1) + "</span><div>" +
        (d.title || d.day ? "<b>" + esc(shortText(d.title || d.day, 120)) + "</b>" : "") +
        (d.text ? '<div class="gu-muted">' + esc(shortText(d.text, 400)) + "</div>" : "") +
        (Array.isArray(d.items) ? "<ul>" + d.items.slice(0, 8).map((x) => "<li>" + esc(shortText(x, 140)) + "</li>").join("") + "</ul>" : "") + "</div></div>";
    });
    return h + "</div>";
  }

  function cKanban(c) {
    const cols = Array.isArray(c.columns) ? c.columns : [];
    let h = '<div class="gu-kanban">' + (c.title ? '<h4 class="gu-h">' + esc(shortText(c.title, 120)) + "</h4>" : "");
    h += '<div class="gu-kanrow">';
    for (const col of cols.slice(0, 5)) {
      if (!col || typeof col !== "object") continue;
      h += '<div class="gu-kcol"><b>' + esc(shortText(col.title || "", 40)) + "</b>";
      for (const card of (Array.isArray(col.cards) ? col.cards : []).slice(0, 8)) {
        h += '<div class="gu-kcard">' + esc(shortText(typeof card === "string" ? card : (card.title || card.text || ""), 160)) + "</div>";
      }
      h += "</div>";
    }
    return h + "</div></div>";
  }

  function cCompare(c) {
    const items = Array.isArray(c.items || c.options) ? (c.items || c.options) : [];
    let h = '<div class="gu-compare">' + headHTML(c);
    for (const it of items.slice(0, 4)) {
      if (!it || typeof it !== "object") continue;
      h += '<div class="gu-card"><b>' + esc(shortText(it.title || it.name || "", 100)) + "</b>" +
        (it.price ? '<div class="gu-price sm">' + esc(shortText(it.price, 30)) + "</div>" : "");
      if (Array.isArray(it.pros)) h += '<div class="gu-pros">' + it.pros.slice(0, 6).map((x) => '<div class="gu-pro">+ ' + esc(shortText(x, 120)) + "</div>").join("") + "</div>";
      if (Array.isArray(it.cons)) h += '<div class="gu-cons">' + it.cons.slice(0, 6).map((x) => '<div class="gu-con">− ' + esc(shortText(x, 120)) + "</div>").join("") + "</div>";
      if (it.cta) h += '<div class="gu-btnrow"><button class="gu-btn" data-gu-send="' + escAttr(shortText(it.ctaValue || it.cta, 200)) + '">' + esc(shortText(it.cta, 40)) + "</button></div>";
      h += "</div>";
    }
    return h + "</div>";
  }

  function cDoc(c) {
    const body = shortText(c.body || c.text || "", 3000);
    return '<div class="gu-card gu-doc"><div class="gu-doc-head"><div><h4 class="gu-h">' + esc(shortText(c.title || "Documento", 120)) + "</h4>" +
      (c.sub ? '<div class="gu-sub">' + esc(shortText(c.sub, 160)) + "</div>" : "") + "</div>" +
      '<button class="gu-btn sm" data-gu-expand="">Expandir</button></div>' +
      '<div class="gu-doc-prev" data-gu-docbody="">' + miniMd(body.slice(0, 600)) + (body.length > 600 ? "..." : "") + "</div>" +
      '<div class="gu-doc-full" hidden>' + esc(body) + "</div></div>";
  }

  function cRate(c) {
    const max = clamp(c.max || 5, 1, 10);
    let h = '<div class="gu-card gu-rate" data-gu-rate="">' + headHTML({ title: c.title || "Avalie", sub: c.sub || "Toque nas estrelas" }) + '<div class="gu-bigstars">';
    for (let i = 1; i <= max; i++) h += '<button class="gu-bstar" data-gu-star="' + i + '">★</button>';
    return h + '</div><div class="gu-muted gu-small" data-gu-ratemsg=""></div></div>';
  }

  function cProduct(c) {
    let h = '<div class="gu-card gu-product">';
    if (c.image && cleanUrl(c.image)) h += '<img class="gu-img" loading="lazy" src="' + escAttr(cleanUrl(c.image)) + '" alt="" />';
    h += headHTML(c);
    if (c.price) h += '<div class="gu-price">' + esc(shortText(c.price, 40)) + (c.oldPrice ? ' <s class="gu-old">' + esc(shortText(c.oldPrice, 40)) + "</s>" : "") + "</div>";
    if (c.rating != null) h += stars(c.rating);
    if (Array.isArray(c.actions)) h += '<div class="gu-btnrow">' + c.actions.slice(0, 3).map(btnHTML).join("") + "</div>";
    else if (c.cta) h += '<div class="gu-btnrow"><button class="gu-btn primary" data-gu-send="' + escAttr(shortText(c.ctaValue || c.cta, 300)) + '">' + esc(shortText(c.cta, 40)) + "</button></div>";
    return h + "</div>";
  }

  function component(c) {
    if (!c || typeof c !== "object") return "";
    const t = String(c.type || "").toLowerCase();
    try {
      switch (t) {
        case "card": return cCard(c);
        case "options": case "choices": case "chips": return cOptions(c);
        case "table": return cTable(c);
        case "steps": case "howto": return cSteps(c);
        case "checklist": case "todo": return cChecklist(c);
        case "alert": case "callout": return cAlert(c);
        case "stats": case "kpis": case "metrics": return cStats(c);
        case "progress": case "bars": case "skills": return cProgress(c);
        case "timeline": return cTimeline(c);
        case "accordion": case "faq": return cAccordion(c);
        case "tabs": return cTabs(c);
        case "gallery": case "carousel": return cGallery(c);
        case "product": return cProduct(c);
        case "plans": case "pricing": return cPlans(c);
        case "quiz": return cQuiz(c);
        case "poll": case "vote": return cPoll(c);
        case "form": return cForm(c);
        case "chart": case "graph": return cChart(c);
        case "buttons": case "actions": return cButtons(c);
        case "code": return cCode(c);
        case "image": case "img": case "photo": return cImage(c);
        case "video": return cVideo(c);
        case "map": return cMap(c);
        case "itinerary": case "roteiro": case "plan": return cItinerary(c);
        case "kanban": case "board": return cKanban(c);
        case "compare": case "versus": return cCompare(c);
        case "doc": case "document": case "article": return cDoc(c);
        case "rate": case "rating": return cRate(c);
        default:
          // fallback generoso: tenta adivinhar
          if (Array.isArray(c.options)) return cOptions(c);
          if (Array.isArray(c.rows) && c.rows.length && Array.isArray(c.rows[0])) return cTable(c);
          return cCard(c);
      }
    } catch (e) { return ""; }
  }

  // ---------- parse tolerante ----------
  function tryParse(jsonStr) {
    const raw = String(jsonStr || "").trim();
    if (!raw) return null;
    const attempts = [raw];
    // remove trailing commas
    attempts.push(raw.replace(/,\s*([}\]])/g, "$1"));
    // envolve NDJSON em array
    for (const a of attempts) {
      try {
        const d = JSON.parse(a);
        return d;
      } catch (e) {}
    }
    // tenta extrair objetos {...} individuais
    try {
      const objs = [];
      let depth = 0, start = -1, inStr = false, q = "", esc2 = false;
      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (inStr) {
          if (esc2) esc2 = false;
          else if (ch === "\\") esc2 = true;
          else if (ch === q) inStr = false;
        } else {
          if (ch === '"' || ch === "'") { inStr = true; q = ch; }
          else if (ch === "{") { if (depth === 0) start = i; depth++; }
          else if (ch === "}") { depth--; if (depth === 0 && start >= 0) { objs.push(raw.slice(start, i + 1)); start = -1; } }
        }
      }
      const parsed = objs.map((o) => { try { return JSON.parse(o.replace(/,\s*([}\]])/g, "$1")); } catch (e) { return null; } }).filter(Boolean);
      if (parsed.length) return parsed;
    } catch (e) {}
    return null;
  }

  function renderJSON(jsonStr) {
    let data = tryParse(jsonStr);
    if (!data) return "";
    const comps = Array.isArray(data) ? data : [data];
    let out = "";
    for (const c of comps.slice(0, 6)) {
      if (!c || typeof c !== "object") continue;
      out += component(c);
    }
    if (!out) return "";
    return '<div class="genui gu-root">' + out + "</div>";
  }

  // ---------- viewer fullscreen (estilo Canvas) ----------
  let _guViewerWired = false;
  function _wireGuViewerClose(v) {
    try {
      if (!v || v._guCloseWired) return;
      v._guCloseWired = true;
      const btn = v.querySelector("[data-gu-closeviewer]");
      if (btn) btn.onclick = (e) => { try { if (e) e.stopPropagation(); } catch(_e) {} closeDoc(); };
      v.addEventListener("click", (e) => { if (e.target === v) closeDoc(); });
      document.addEventListener("keydown", (e) => {
        try {
          if (e.key === "Escape") {
            const vv = document.getElementById("genuiViewer");
            if (vv && vv.style.display !== "none") closeDoc();
          }
        } catch(_e) {}
      });
    } catch(e) {}
  }
  function ensureViewer() {
    let v = document.getElementById("genuiViewer");
    if (v) { _wireGuViewerClose(v); return v; }
    v = document.createElement("div");
    v.id = "genuiViewer";
    v.className = "gu-viewer";
    v.style.display = "none";
    v.innerHTML = '<div class="gu-viewer-head"><button class="icon-btn" data-gu-closeviewer="" title="Fechar">✕</button><b data-gu-viewertitle="">Documento</b></div>' +
      '<div class="gu-viewer-body" data-gu-viewerbody=""></div>';
    document.body.appendChild(v);
    _wireGuViewerClose(v);
    return v;
  }
  function openDoc(title, bodyText) {
    const v = ensureViewer();
    const t = v.querySelector("[data-gu-viewertitle]");
    const b = v.querySelector("[data-gu-viewerbody]");
    if (t) t.textContent = String(title || "Documento").slice(0, 140);
    if (b) b.innerHTML = miniMd(String(bodyText || "").slice(0, 8000));
    v.style.display = "flex";
    try { document.body.style.overflow = "hidden"; } catch (e) {}
  }
  function closeDoc() {
    const v = document.getElementById("genuiViewer");
    if (v) v.style.display = "none";
    try { document.body.style.overflow = ""; } catch (e) {}
  }

  // ---------- wiring (delegação) ----------
  let wiredRoots = new WeakSet();
  function wire(container, opts) {
    if (!container || container.nodeType !== 1) return;
    opts = opts || {};
    const onSend = typeof opts.onSend === "function" ? opts.onSend : null;
    const onToast = typeof opts.onToast === "function" ? opts.onToast : null;
    const doCopy = (text) => {
      const s = String(text || "");
      const done = () => { if (onToast) onToast("Copiado"); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(done, () => fallbackCopy(s, done));
        else fallbackCopy(s, done);
      } catch (e) { fallbackCopy(s, done); }
    };
    const fallbackCopy = (s, done) => {
      try {
        const ta = document.createElement("textarea");
        ta.value = s; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        document.execCommand("copy"); ta.remove(); done();
      } catch (e) { if (onToast) onToast("Não copiou"); }
    };
    if (!wiredRoots.has(container)) {
      wiredRoots.add(container);
      container.addEventListener("click", (e) => {
        const q = (sel) => (e.target.closest ? e.target.closest(sel) : null);
        // fechar viewer
        if (q("[data-gu-closeviewer]")) { closeDoc(); return; }
        // enviar
        let sendEl = q("[data-gu-send]");
        if (sendEl) {
          e.stopPropagation();
          const v = sendEl.getAttribute("data-gu-send") || sendEl.textContent;
          if (onSend) onSend(String(v || "").slice(0, 1000));
          return;
        }
        // copiar
        let copyEl = q("[data-gu-copy]");
        if (copyEl) { e.stopPropagation(); doCopy(copyEl.getAttribute("data-gu-copy") || ""); return; }
        // toggle multi options
        let tog = q("[data-gu-toggle]");
        if (tog) { e.stopPropagation(); tog.classList.toggle("on"); return; }
        // multi send
        let ms = q("[data-gu-multisend]");
        if (ms) {
          e.stopPropagation();
          const card = ms.closest ? ms.closest(".gu-opts-card") : null;
          const vals = card ? [...card.querySelectorAll(".gu-opt.on")].map((b) => b.getAttribute("data-gu-val") || b.textContent) : [];
          if (!vals.length) { if (onToast) onToast("Escolha pelo menos 1"); return; }
          if (onSend) onSend(vals.join(", ").slice(0, 1000));
          return;
        }
        // steps / checklist
        let st = q("[data-gu-step]");
        if (st) { st.classList.toggle("done"); return; }
        let ck = q("[data-gu-check]");
        if (ck) {
          ck.classList.toggle("done");
          const box = ck.querySelector(".box");
          if (box) box.textContent = ck.classList.contains("done") ? "✓" : "";
          const wrap = ck.closest ? ck.closest(".gu-checks") : null;
          if (wrap) {
            const all = [...wrap.querySelectorAll(".gu-checkrow")];
            const doneN = all.filter((x) => x.classList.contains("done")).length;
            const cnt = wrap.querySelector("[data-gu-count]");
            if (cnt) cnt.textContent = doneN + " de " + all.length + " concluídos";
          }
          return;
        }
        // accordion
        let acc = q("[data-gu-acc]");
        if (acc) {
          const item = acc.closest ? acc.closest(".gu-acc-item") : null;
          if (item) item.classList.toggle("open");
          return;
        }
        // tabs
        let th = q("[data-gu-tab]");
        if (th) {
          const root = th.closest ? th.closest("[data-gu-tabs]") : null;
          if (root) {
            const idx = th.getAttribute("data-gu-tab");
            root.querySelectorAll(".gu-tabhead").forEach((b) => b.classList.toggle("on", b === th));
            root.querySelectorAll(".gu-tabpane").forEach((p) => p.classList.toggle("on", p.getAttribute("data-gu-pane") === idx));
          }
          return;
        }
        // quiz
        let qo = q("[data-gu-quizopt]");
        if (qo) {
          const card = qo.closest ? qo.closest("[data-gu-quiz]") : null;
          if (!card) return;
          const key = card.getAttribute("data-gu-quiz");
          const msg = card.querySelector("[data-gu-quizmsg]");
          const exp = card.querySelector(".gu-quiz-exp");
          if (key === "" || key == null) {
            if (onSend) onSend(qo.textContent.trim().slice(0, 300));
            return;
          }
          const idx = Number(qo.getAttribute("data-gu-quizopt"));
          const ok = idx === Number(key);
          card.querySelectorAll("[data-gu-quizopt]").forEach((b) => {
            b.classList.remove("right", "wrong");
            if (Number(b.getAttribute("data-gu-quizopt")) === Number(key)) b.classList.add("right");
          });
          if (!ok) qo.classList.add("wrong");
          if (msg) msg.textContent = ok ? "Acertou. Boa." : "Errou — a certa está marcada.";
          if (exp) exp.hidden = false;
          return;
        }
        // poll
        let pv = q("[data-gu-vote]");
        if (pv) {
          const root = pv.closest ? pv.closest("[data-gu-poll]") : null;
          if (root) {
            const btns = [...root.querySelectorAll("[data-gu-vote]")];
            btns.forEach((b) => { b._votes = b._votes || 0; });
            pv._votes = (pv._votes || 0) + 1;
            const total = btns.reduce((a, b) => a + (b._votes || 0), 0) || 1;
            btns.forEach((b) => {
              const pct = Math.round(((b._votes || 0) / total) * 100);
              const bar = b.querySelector(".gu-pollbar i");
              const lab = b.querySelector(".gu-pollpct");
              if (bar) bar.style.width = pct + "%";
              if (lab) lab.textContent = pct + "%";
            });
          }
          return;
        }
        // stars
        let star = q("[data-gu-star]");
        if (star) {
          const root = star.closest ? star.closest("[data-gu-rate]") : null;
          if (root) {
            const v = Number(star.getAttribute("data-gu-star")) || 0;
            root.querySelectorAll("[data-gu-star]").forEach((b) => b.classList.toggle("on", Number(b.getAttribute("data-gu-star")) <= v));
            const m = root.querySelector("[data-gu-ratemsg]");
            if (m) m.textContent = "Você deu " + v + " de " + root.querySelectorAll("[data-gu-star]").length;
            if (onSend) onSend("Minha avaliação: " + v + " estrelas");
          }
          return;
        }
        // expand doc
        let ex = q("[data-gu-expand]");
        if (ex) {
          const card = ex.closest ? ex.closest(".gu-doc") : null;
          const full = card ? card.querySelector(".gu-doc-full") : null;
          const head = card ? card.querySelector(".gu-h") : null;
          openDoc(head ? head.textContent : "Documento", full ? full.textContent : "");
          return;
        }
      });
      container.addEventListener("submit", (e) => {
        const f = e.target.closest ? e.target.closest("[data-gu-form]") : null;
        if (!f) return;
        e.preventDefault();
        e.stopPropagation();
        const data = {};
        f.querySelectorAll("input, select, textarea").forEach((el) => {
          if (!el.name) return;
          if (el.type === "checkbox") data[el.name] = el.checked ? "sim" : "não";
          else data[el.name] = String(el.value || "").slice(0, 500);
        });
        const line = Object.entries(data).map(([k, v]) => k + ": " + v).join("; ").slice(0, 1000);
        if (onSend) onSend(("Respostas: " + line) || "Formulário enviado");
      });
      container.addEventListener("input", (e) => {
        const r = e.target.matches ? (e.target.matches('input[type="range"]') ? e.target : null) : null;
        if (r) {
          const lab = r.closest ? r.closest(".gu-f") : null;
          const out = lab ? lab.querySelector("[data-gu-rangeval]") : null;
          if (out) out.textContent = r.value;
        }
      }, true);
    }
    // pinta contadores de checklist recém-renderizados
    try {
      container.querySelectorAll(".gu-checks").forEach((wrap) => {
        if (wrap._guCounted) return;
        wrap._guCounted = true;
        const all = [...wrap.querySelectorAll(".gu-checkrow")];
        const doneN = all.filter((x) => x.classList.contains("done")).length;
        const cnt = wrap.querySelector("[data-gu-count]");
        if (cnt && all.length) cnt.textContent = doneN + " de " + all.length + " concluídos";
      });
    } catch (e) {}
  }

  window.BuggsGenUI = {
    renderJSON: renderJSON,
    component: component,
    tryParse: tryParse,
    wire: wire,
    openDoc: openDoc,
    closeDoc: closeDoc
  };
})();
