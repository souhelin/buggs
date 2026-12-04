// Run with node tests/models.test.cjs. Exercise the JS/native adapter without a WebView.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let request;
const bridge = {
  selectedModelName: () => 'modelo.gguf',
  isModelLoaded: () => true,
  generate: (id, prompt, temperature, maxTokens) => { request = { id, prompt, temperature, maxTokens }; }
};
const window = { BuggsAndroidBridge: bridge, dispatchEvent() {} };
const context = { window, localStorage: { getItem: () => null, setItem() {} }, document: { getElementById: () => null }, CustomEvent: function () {} };
vm.runInNewContext(fs.readFileSync('app/src/main/assets/src/models.js', 'utf8'), context);
(async () => {
  assert.equal(window.BuggsModels.canGenerate('gguf-local'), true);
  let streamed = '';
  const result = window.BuggsModels.chat('gguf-local', { instruction: 'Olá', onChunk: d => { streamed = d.fullTextSoFar; } });
  assert.equal(request.prompt, 'Olá');
  window.BuggsNative.onToken(request.id, 'Olá');
  window.BuggsNative.onToken(request.id, '!');
  window.BuggsNative.onGenerationComplete(request.id);
  assert.equal(streamed, 'Olá!');
  assert.equal((await result).text, 'Olá!');
  const failure = window.BuggsModels.chat('gguf-local', { instruction: 'teste' });
  window.BuggsNative.onGenerationError(request.id, 'Erro de inferência');
  await assert.rejects(failure, /Erro de inferência/);
  await assert.rejects(window.BuggsModels.chat('gguf-local', { instruction: ['teste', {}] }), /entrada de imagem/);
  console.log('Adaptador GGUF: testes de streaming, erro e imagem passaram.');
})().catch(e => { console.error(e); process.exitCode = 1; });
