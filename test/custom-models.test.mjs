import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

import {
  PROVIDER_PRESETS,
  maskApiKey,
  normalizeModelEntry,
} from '../vendor/custom-models/providers-catalog.mjs';
import {
  createThinkTagStreamSplitter,
  fetchProviderModels,
  streamProviderChat,
} from '../vendor/custom-models/protocol-adapters.mjs';
import { CustomModelsService } from '../vendor/custom-models/custom-models-service.mjs';
import { createMcpRequestHandler } from '../sidecars/mcp/custom-models-mcp.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));

function makeSseResponse(lines, status = 200) {
  const encoder = new TextEncoder();
  const payload = lines.join('\n') + '\n';
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
    body: stream,
    text: async () => payload,
  };
}

function makeJsonResponse(obj, status = 200, contentType = 'application/json') {
  const text = JSON.stringify(obj);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(text + '\n'));
      controller.close();
    },
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => (k.toLowerCase() === 'content-type' ? contentType : null) },
    body: stream,
    json: async () => obj,
    text: async () => text,
  };
}

test('CustomModels: credential masking, cross-origin key reuse block, and SSRF protection', async () => {
  assert.equal(maskApiKey('sk-proj-1234567890abcdef'), 'sk-••••cdef');
  assert.ok(PROVIDER_PRESETS.length >= 10);

  const existing = normalizeModelEntry({
    provider: 'deepseek',
    displayName: 'DeepSeek V3',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-secret-deepseek-9999',
    modelId: 'deepseek-chat',
  });

  // Same origin update without re-entering key keeps key
  const kept = normalizeModelEntry(
    { id: existing.id, provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', modelId: 'deepseek-reasoner' },
    existing
  );
  assert.equal(kept.apiKey, 'sk-secret-deepseek-9999');

  // Changing origin without providing a new key MUST throw to prevent credential exfiltration
  assert.throws(
    () =>
      normalizeModelEntry(
        { id: existing.id, provider: 'custom', baseUrl: 'https://evil.example.com/v1', modelId: 'deepseek-chat' },
        existing
      ),
    /Base URL origin changed/
  );

  // SSRF cloud metadata block
  await assert.rejects(
    () =>
      fetchProviderModels(
        { protocol: 'openai-completions', baseUrl: 'https://169.254.169.254/v1', apiKey: 'sk-1' },
        { fetchImpl: async () => makeJsonResponse({ data: [] }) }
      ),
    /SSRF|Blocked/i
  );

  // Localhost HTTP Ollama keyless is permitted
  const localOllama = normalizeModelEntry({
    provider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    modelId: 'qwen2.5-coder:7b',
  });
  assert.equal(localOllama.apiKey, '');
});

test('CustomModels: protocol adapters stream OpenAI, Anthropic, Gemini, Ollama & inline <think> tags', async () => {
  // 1) Think-tag stream splitter across chunk boundaries
  let contentOut = '';
  let thinkOut = '';
  const splitter = createThinkTagStreamSplitter(({ contentDelta = '', reasoningDelta = '' }) => {
    contentOut += contentDelta;
    thinkOut += reasoningDelta;
  });
  splitter.push('<thi');
  splitter.push('nk>step 1');
  splitter.push('</th');
  splitter.push('ink>Final answer');
  splitter.end();
  assert.equal(thinkOut, 'step 1');
  assert.equal(contentOut, 'Final answer');

  // 2) OpenAI SSE with reasoning_content
  const oaiRes = await streamProviderChat(
    { protocol: 'openai-completions', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-1', modelId: 'deepseek-reasoner' },
    [{ role: 'user', content: 'Hi' }],
    {
      skipDnsLookup: true,
      fetchImpl: async () =>
        makeSseResponse([
          'data: {"choices":[{"delta":{"reasoning_content":"Thinking..."}}]}',
          'data: {"choices":[{"delta":{"content":"Hello from DeepSeek"}}]}',
          'data: [DONE]',
        ]),
    }
  );
  assert.equal(oaiRes.reasoning, 'Thinking...');
  assert.equal(oaiRes.content, 'Hello from DeepSeek');

  // 3) Anthropic SSE with thinking_delta & text_delta
  const claudeRes = await streamProviderChat(
    { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant-1', modelId: 'claude-sonnet-4-20250514' },
    [{ role: 'user', content: 'Hi' }],
    {
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        assert.equal(init.headers['x-api-key'], 'sk-ant-1');
        assert.ok(init.headers['anthropic-version']);
        return makeSseResponse([
          'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Plan A"}}',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude reply"}}',
        ]);
      },
    }
  );
  assert.equal(claudeRes.reasoning, 'Plan A');
  assert.equal(claudeRes.content, 'Claude reply');

  // 4) Google Gemini SSE + /models discovery
  const gemModels = await fetchProviderModels(
    { protocol: 'google-gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', apiKey: 'AIza-test' },
    {
      skipDnsLookup: true,
      fetchImpl: async () =>
        makeJsonResponse({
          models: [
            { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          ],
        }),
    }
  );
  assert.deepEqual(gemModels.models, ['gemini-2.5-pro']);

  // 5) Ollama NDJSON
  const ollamaRes = await streamProviderChat(
    { protocol: 'ollama', baseUrl: 'http://127.0.0.1:11434', apiKey: '', modelId: 'qwen2.5:7b' },
    [{ role: 'user', content: 'Ping' }],
    {
      fetchImpl: async () =>
        makeJsonResponse({ message: { content: '<think>local thought</think>Pong!' } }, 200, 'application/x-ndjson'),
    }
  );
  assert.equal(ollamaRes.reasoning, 'local thought');
  assert.equal(ollamaRes.content, 'Pong!');
});

test('CustomModels: service CRUD, 0600 store, sanitized export/import & MCP server delegation', async () => {
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cm-test-')));
  const cfgPath = path.join(tmpDir, 'obsidian-prism-custom-models.json');

  try {
    const svc = new CustomModelsService({
      configPath: cfgPath,
      skipDnsLookup: true,
      fetchImpl: async () =>
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Reviewed: LGTM"}}]}',
          'data: [DONE]',
        ]),
    });

    const saved = svc.saveModel({
      provider: 'openai',
      displayName: 'GPT-4.1 Reviewer',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-live-secret-key-8888',
      modelId: 'gpt-4.1',
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.models.length, 1);
    assert.equal(saved.models[0].hasApiKey, true);
    assert.equal(saved.models[0].apiKey, undefined);
    assert.match(saved.models[0].maskedApiKey, /••••8888$/);

    if (process.platform !== 'win32') {
      const mode = fs.statSync(cfgPath).mode & 0o777;
      assert.equal(mode, 0o600, 'Credential file must be saved with 0600 permissions');
    }

    // Export omits API key
    const exported = svc.exportSanitizedConfig();
    assert.equal(exported.json.includes('sk-live-secret-key-8888'), false);

    // MCP JSON-RPC handler verification
    const mcpHandle = createMcpRequestHandler(svc);
    const initRes = await mcpHandle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
    assert.equal(initRes.result.serverInfo.name, 'obsidian-prism-models');

    const toolsRes = await mcpHandle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    assert.deepEqual(toolsRes.result.tools.map((t) => t.name), [
      'list_custom_models',
      'ask_custom_model',
      'compare_custom_models',
    ]);

    const callRes = await mcpHandle({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'ask_custom_model', arguments: { prompt: 'Review this function' } },
    });
    assert.equal(callRes.result.isError, undefined);
    assert.match(callRes.result.content[0].text, /Reviewed: LGTM/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CustomModels: Channel 17 registration, 9-locale hygiene, and dropdown/drawer DOM integration', () => {
  const ch = cdp.findChannel('customModels');
  assert.ok(ch, 'Channel 17 customModels must be registered in CHANNEL_REGISTRY');
  assert.equal(ch.shouldEnable(cdp.DEFAULT_CONFIG), true);

  const expr = ch.build(cdp.DEFAULT_CONFIG, { noDiskCache: true });
  assert.ok(expr.length > 1000 && Buffer.byteLength(expr, 'utf8') <= ch.budgetBytes);

  // Verify 9-locale dictionary has 0 CJK in non-CJK locales
  const uiMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'));
  const nonCjk = ['en', 'ko', 'es', 'fr', 'de', 'tr'];
  const cjkRe = /[\u3400-\u9FFF\uF900-\uFAFF]/;
  for (const loc of ['zh-CN', 'zh-TW', 'ja', ...nonCjk]) {
    assert.ok(uiMod.DICT[loc], `Missing locale ${loc} in custom-models-settings-ui`);
    if (nonCjk.includes(loc)) {
      for (const [k, v] of Object.entries(uiMod.DICT[loc])) {
        assert.equal(cjkRe.test(v), false, `CJK leaked into ${loc}.${k}: ${v}`);
      }
    }
  }

  // Verify DOM dropdown injection & click -> drawer opening in VM sandbox
  const makeEl = (tag, ownerDoc) => {
    const attrs = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      ownerDocument: ownerDoc,
      children: [],
      style: {},
      hidden: false,
      textContent: '',
      value: '',
      listeners: new Map(),
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { c.parentElement = el; el.children.push(c); return c; },
      replaceChildren(...nodes) {
        el.children.forEach((c) => { c.parentElement = null; });
        el.children = [];
        nodes.forEach((n) => el.appendChild(n));
      },
      remove() {
        if (el.parentElement) {
          const i = el.parentElement.children.indexOf(el);
          if (i >= 0) el.parentElement.children.splice(i, 1);
          el.parentElement = null;
        }
      },
      addEventListener(type, fn) {
        if (!el.listeners.has(type)) el.listeners.set(type, []);
        el.listeners.get(type).push(fn);
      },
      removeEventListener() {},
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const match = (node) => {
          const mTest = /^\[data-testid="([^"]+)"\]$/.exec(sel);
          if (mTest && node.getAttribute('data-testid') === mTest[1]) return true;
          if (sel === '[data-ag-prism-cm-owned="1"]' && node.getAttribute('data-ag-prism-cm-owned') === '1') return true;
          if (sel.startsWith('[data-custom-model-id=')) {
            const id = sel.split('"')[1];
            return node.getAttribute('data-custom-model-id') === id;
          }
          return false;
        };
        const walk = (n) => {
          for (const c of n.children) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  };

  const doc = {
    createElement: (t) => makeEl(t, doc),
    createElementNS: (_ns, t) => makeEl(t, doc),
    getElementById: (id) => doc.documentElement.querySelectorAll('*').find?.((n) => n.id === id) || null,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    querySelector: (s) => doc.documentElement.querySelector(s),
    querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.setAttribute('data-ag-cs-lang', 'zh-CN');
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const modelPanel = makeEl('div', doc);
  modelPanel.setAttribute('data-testid', 'model-selector-panel');
  const footer = makeEl('div', doc);
  footer.setAttribute('data-testid', 'composer-footer');
  doc.body.appendChild(modelPanel);
  doc.body.appendChild(footer);

  const win = {
    document: doc,
    navigator: { language: 'zh-CN' },
    requestAnimationFrame: (fn) => fn(),
    __agPrismCustomModelsDisableAutoBoot: true,
    __agPrismCustomModelsCall: (raw) => {
      const req = JSON.parse(raw);
      if (req.action === 'get-state') {
        win.__agPrismCustomModelsResolve(req.id, {
          ok: true,
          activeModelId: 'cm-ds',
          models: [
            { id: 'cm-ds', displayName: 'DeepSeek-V3', provider: 'deepseek', brand: 'deepseek', enabled: true },
          ],
          presets: PROVIDER_PRESETS,
        });
      } else {
        win.__agPrismCustomModelsResolve(req.id, { ok: true });
      }
    },
  };

  const uiCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-settings-ui.js'), 'utf8');
  const clientCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-client.js'), 'utf8');
  const sandbox = { window: win, globalThis: win, document: doc, setTimeout, clearTimeout };
  vm.runInNewContext(uiCode, sandbox);
  vm.runInNewContext(clientCode, sandbox);

  const ctl = win.__agPrismCustomModelsFactory({ window: win, document: doc });
  ctl.applyState({
    activeModelId: 'cm-ds',
    models: [{ id: 'cm-ds', displayName: 'DeepSeek-V3', provider: 'deepseek', brand: 'deepseek', enabled: true }],
  });

  const ddSec = modelPanel.querySelector('[data-testid="prism-custom-models-dropdown-sec"]');
  assert.ok(ddSec, 'Custom models section must mount inside model-selector-panel');
  const modelRow = ddSec.querySelector('[data-custom-model-id="cm-ds"]');
  assert.ok(modelRow, 'Configured custom model row must appear in dropdown');
  const pill = footer.querySelector('[data-testid="prism-custom-model-pill"]');
  assert.ok(pill, 'Quick custom model pill must mount inside composer-footer');

  // Simulate clicking the model row in dropdown -> opens streaming chat drawer
  const clickHandlers = modelRow.listeners.get('click') || [];
  assert.ok(clickHandlers.length > 0);
  clickHandlers[0]({ preventDefault() {}, stopPropagation() {} });
  const drawer = doc.body.querySelector('[data-testid="prism-custom-models-drawer"]');
  assert.ok(drawer && drawer.hidden === false, 'Clicking custom model in dropdown must open streaming chat drawer');

  ctl.destroy();
  assert.equal(doc.body.querySelectorAll('[data-ag-prism-cm-owned="1"]').length, 0, 'destroy() must remove all owned DOM nodes');
});
