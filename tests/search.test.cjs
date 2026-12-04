const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const calls = [];
const html = '<html>' + ' '.repeat(2100) + [
  ['Preço do arroz sobe hoje no Brasil', 'Preço do arroz hoje em alta há 2 dias no Brasil.', 'https://noticias.example/arroz-novo'],
  ['Preço do arroz no Brasil em 2022', 'Preço do arroz há 900 dias em levantamento sobre o arroz no Brasil.', 'https://noticias.example/arroz-antigo'],
  ['Mercado de peixe hoje', 'Preço do peixe fresco cai hoje no mercado nacional.', 'https://gov.br/peixe']
].map(([title, desc, link]) => `<a class="result__a" href="${link}">${title}</a><a class="result__snippet">${desc}</a>`).join('') + '</html>';
const bridge = { fetchDuckDuckGo(url) { calls.push(url); return url.includes('api.duckduckgo.com') ? JSON.stringify({ RelatedTopics: [] }) : html; } };
const context = { window: { BuggsAndroidBridge: bridge }, URL, setTimeout, clearTimeout, Date, console,
  fetch: async () => ({ ok: false, text: async () => '' }) };
vm.runInNewContext(fs.readFileSync('app/src/main/assets/src/perchance-standalone.js', 'utf8'), context);
(async () => {
  const root = context.window.root;
  const hits = root.buggsRelevanceFilter([
    { title: 'Preço arroz hoje', desc: 'Preço do arroz há 900 dias', link: 'https://old.example/a' },
    { title: 'Preço arroz hoje', desc: 'Preço do arroz há 2 dias', link: 'https://new.example/a' },
    { title: 'Preço peixe hoje', desc: 'Preço do peixe há 1 dia', link: 'https://gov.br/peixe' }
  ], 'preço arroz hoje', 'preço arroz hoje');
  assert.equal(hits.length, 2);
  assert.equal(hits[0].link, 'https://new.example/a');
  assert.equal(root.buggsDdgDateRange('notícias de hoje'), 'd');
  assert.equal(root.buggsDdgDateRange('notícias de 2020'), '');
  assert.equal(root.buggsDateLabel('Brasil em 2022', 'informação', 'https://site.example/2026'), '');
  const result = await context.window.buggsSearchDetailed('preço arroz hoje', 8);
  assert.equal(result.sources.length, 2);
  assert.equal(result.sources[0].link, 'https://noticias.example/arroz-novo');
  assert.ok(!result.text.includes('Mercado de peixe'));
  assert.ok(calls.some(url => url.includes('html.duckduckgo.com') && url.includes('&df=d')));
  const deep = await context.window.buggsDeepSearchDetailed('preço arroz hoje', 8);
  assert.equal(deep.sources.length, 2);
  assert.ok(deep.text.indexOf('Fontes DuckDuckGo') >= 0);
  assert.ok(!deep.text.includes('Subconsultas dos 10 agentes'));
  console.log('Pesquisa: relevância, recência, fontes e consultas passaram.');
})().catch(e => { console.error(e); process.exitCode = 1; });
