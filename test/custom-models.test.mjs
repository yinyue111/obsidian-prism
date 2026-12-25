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
import {
  UndoSnapshotManager,
  executeReadOnlyWorkspaceTool,
  prepareWorkspaceMutation,
  resolveSafeWorkspacePath,
} from '../vendor/custom-models/workspace-tools.mjs';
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
      'dispatch_coding_task',
      'dispatch_parallel_tasks',
      'undo_dispatched_edits',
      'get_dispatched_task',
      'cancel_dispatched_task',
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

test('CustomModels: Channel 32 registration, 11-locale hygiene, and dropdown/drawer DOM integration', () => {
  const ch = cdp.findChannel('customModels');
  assert.ok(ch, 'Channel 32 customModels must be registered in CHANNEL_REGISTRY');
  assert.equal(ch.channelNumber, 32, 'customModels must be registered as Channel 32 in v1.1.3');
  assert.equal(ch.shouldEnable(cdp.DEFAULT_CONFIG), true);

  const expr = ch.build(cdp.DEFAULT_CONFIG, { noDiskCache: true });
  assert.ok(expr.length > 1000 && Buffer.byteLength(expr, 'utf8') <= ch.budgetBytes);

  // Verify 11-locale dictionary has 0 CJK in non-CJK locales
  const uiMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'));
  const nonCjk = ['en', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR'];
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
      nodeType: 1,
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

  const ctxBridgeCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-context-bridge.js'), 'utf8');
  const extrasCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-composer-extras.js'), 'utf8');
  const uiKitCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-ui-kit.js'), 'utf8');
  const uxProCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-ux-pro.js'), 'utf8');
  const uiCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-settings-ui.js'), 'utf8');
  const clientCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-client.js'), 'utf8');
  const sandbox = { window: win, globalThis: win, document: doc, setTimeout, clearTimeout };
  vm.runInNewContext(uiCode, sandbox);
  vm.runInNewContext(ctxBridgeCode, sandbox);
  vm.runInNewContext(extrasCode, sandbox);
  vm.runInNewContext(uiKitCode, sandbox);
  vm.runInNewContext(uxProCode, sandbox);
  vm.runInNewContext(clientCode, sandbox);

  const ctl = win.__agPrismCustomModelsFactory({ window: win, document: doc });
  ctl.applyState({
    activeModelId: 'cm-ds',
    models: [{ id: 'cm-ds', displayName: 'DeepSeek-V3', provider: 'deepseek', brand: 'deepseek', enabled: true }],
  });

  const ddSec = modelPanel.querySelector('[data-testid="prism-custom-models-dropdown-sec"]');
  assert.equal(ddSec, null, 'Custom models must NOT clutter host native model-selector-panel');
  const pill = footer.querySelector('[data-testid="prism-custom-model-pill"]');
  assert.ok(pill, 'Quick custom model pill must mount inside composer-footer');

  // Simulate clicking the footer pill -> opens streaming chat drawer
  const clickHandlers = pill.listeners.get('click') || [];
  assert.ok(clickHandlers.length > 0);
  clickHandlers[0]({ preventDefault() {}, stopPropagation() {} });
  const drawer = doc.body.querySelector('[data-testid="prism-custom-models-drawer"]');
  assert.ok(drawer && drawer.hidden === false, 'Clicking custom model pill must open streaming chat drawer');
  assert.ok(drawer.querySelector('[data-testid="prism-cm-composer-model-btn"]'), 'Claude/Codex composer must include model selector pill');
  assert.ok(drawer.querySelector('[data-testid="prism-cm-composer-effort-btn"]'), 'Claude/Codex composer must include Thinking Effort selector pill');

  // Verify host context extraction & Lexical composer relay
  const convView = makeEl('div', doc);
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', '23b15a25-fa75-4409-9d4f-8341c5041f42');
  const userTurn = makeEl('div', doc);
  userTurn.setAttribute('data-testid', 'user-message-content');
  userTurn.textContent = 'Refactor login handler';
  const agentTurn = makeEl('div', doc);
  agentTurn.setAttribute('data-testid', 'agent-response');
  agentTurn.textContent = 'Here is the initial plan';
  convView.appendChild(userTurn);
  convView.appendChild(agentTurn);
  doc.body.appendChild(convView);

  let lexicalInjected = '';
  const composerWrap = makeEl('div', doc);
  composerWrap.className = 'surface-composer';
  const lexNode = makeEl('div', doc);
  lexNode.setAttribute('data-lexical-editor', 'true');
  lexNode.__lexicalEditor = {
    _commands: new Map([[{ type: 'CONTROLLED_TEXT_INSERTION_COMMAND' }, true]]),
    dispatchCommand(_cmd, payload) { lexicalInjected = payload; },
  };
  composerWrap.appendChild(lexNode);
  doc.body.appendChild(composerWrap);

  // Add selector support in mock querySelectorAll for Lexical editor & turn lookup
  const origQsa = doc.documentElement.querySelectorAll;
  doc.documentElement.querySelectorAll = (sel) => {
    if (sel.includes('[data-lexical-editor="true"]')) return [lexNode];
    if (sel.includes('user-message-content')) return [userTurn, agentTurn];
    return origQsa.call(doc.documentElement, sel);
  };
  convView.querySelectorAll = (sel) => (sel.includes('user-message-content') ? [userTurn, agentTurn] : []);

  const snapFull = win.__agPrismCustomModelsContextBridge.extractMainConversationSnapshot(doc, win, 8);
  assert.equal(snapFull.cascadeId, '23b15a25-fa75-4409-9d4f-8341c5041f42');
  assert.equal(snapFull.turns.length, 2);
  assert.equal(snapFull.turns[0].role, 'user');
  assert.equal(snapFull.turns[0].content, 'Refactor login handler');
  assert.equal(win.__agPrismCustomModelsContextBridge.injectIntoHostComposer(doc, win, 'Apply patch X'), true);
  assert.equal(lexicalInjected, 'Apply patch X');

  ctl.destroy();
  assert.equal(doc.body.querySelectorAll('[data-ag-prism-cm-owned="1"]').length, 0, 'destroy() must remove all owned DOM nodes');
});

test('CustomModels Phase 2: workspace sandbox confinement, sensitive file block, Diff approval gate & Undo rollback', async () => {
  const wsDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cm-ws-')));
  const homeTmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cm-home-')));
  const cfgPath = path.join(homeTmp, 'cm-store.json');

  try {
    fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(wsDir, 'src', 'math.js'), 'export function add(a, b) {\n  return a - b;\n}\n', 'utf8');
    fs.writeFileSync(path.join(wsDir, '.env'), 'SECRET_TOKEN=topsecret\n', 'utf8');

    // 1) Security confinement checks
    assert.throws(() => resolveSafeWorkspacePath(wsDir, '../outside.js'), /escapes workspace boundary/);
    assert.throws(() => resolveSafeWorkspacePath(wsDir, '.env'), /sensitive or credential file blocked/);
    assert.throws(() => resolveSafeWorkspacePath(wsDir, '.ssh/id_rsa', { allowMissingLeaf: true }), /sensitive or credential file blocked/);

    // 2) Read-only tools (list subdirectory, search excluding .env, read numbered lines)
    const listed = executeReadOnlyWorkspaceTool('list_workspace_files', { subPath: 'src' }, wsDir);
    assert.match(listed, /src\/math\.js/);
    const searchEnv = executeReadOnlyWorkspaceTool('search_in_workspace', { query: 'topsecret' }, wsDir);
    assert.match(searchEnv, /No matches found/);
    const searchBug = executeReadOnlyWorkspaceTool('search_in_workspace', { query: 'a - b', subPath: 'src' }, wsDir);
    assert.match(searchBug, /src\/math\.js:2:/);
    const readOut = executeReadOnlyWorkspaceTool('read_workspace_file', { path: 'src/math.js', startLine: 1, endLine: 5 }, wsDir);
    assert.match(readOut, /2:   return a - b;/);

    // 3) Direct mutation + Undo for newly written file
    const undoMgr = new UndoSnapshotManager();
    const prepNew = prepareWorkspaceMutation('write_workspace_file', { path: 'src/new.js', content: 'export const x = 1;\n' }, wsDir);
    const undoNewId = undoMgr.applyAndRecord(prepNew);
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'new.js')), true);
    undoMgr.undo(undoNewId);
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'new.js')), false, 'Undoing a newly created file must remove it');

    // 4) Multi-step Agent Loop with Host Context Sync + Confirm Diff Gate + Approve + Undo
    const cascadeId = '11111111-2222-3333-4444-555555555555';
    const transcriptDir = path.join(homeTmp, '.gemini', 'antigravity', 'brain', cascadeId, '.system_generated', 'logs');
    fs.mkdirSync(transcriptDir, { recursive: true });
    fs.writeFileSync(
      path.join(transcriptDir, 'transcript.jsonl'),
      [
        JSON.stringify({ role: 'system', content: `Active Workspaces:\n- ${wsDir}` }),
        JSON.stringify({ role: 'user', content: '<USER_REQUEST>Why is add(2,3) returning -1?</USER_REQUEST>' }),
      ].join('\n') + '\n',
      'utf8'
    );

    let stepIdx = 0;
    const capturedBodies = [];
    const svc = new CustomModelsService({
      configPath: cfgPath,
      homeDir: homeTmp,
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        capturedBodies.push(JSON.parse(init.body));
        stepIdx += 1;
        if (stepIdx === 1) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_r1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"src/math.js\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        if (stepIdx === 2) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_e1","function":{"name":"edit_workspace_file","arguments":"{\\"path\\":\\"src/math.js\\",\\"target\\":\\"return a - b;\\",\\"replacement\\":\\"return a + b;\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Fixed the subtraction bug in src/math.js."}}]}',
          'data: [DONE]',
        ]);
      },
    });

    const saved = svc.saveModel({
      provider: 'openai',
      displayName: 'Claude-Opus-Proxy',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test-agent-loop-9999',
      modelId: 'claude-opus-4-6',
    });
    const modelId = saved.savedModel.id;

    let approvedOnce = false;
    const chatPromise = svc.handleAction(
      'chat-stream',
      {
        id: modelId,
        cascadeId,
        syncHostContext: true,
        selectedSnippet: 'return a - b;',
        enableTools: true,
        writeMode: 'confirm',
        messages: [{ role: 'user', content: 'Fix the bug in src/math.js' }],
      },
      {
        onChunk: (chunk) => {
          const pendingEv = (chunk.toolEvents || []).find((e) => e.status === 'pending-approval' && e.approvalId);
          if (pendingEv && !approvedOnce) {
            approvedOnce = true;
            assert.match(pendingEv.diffText, /-  return a - b;/);
            assert.match(pendingEv.diffText, /\+  return a \+ b;/);
            svc.handleAction('approve-tool', { approvalId: pendingEv.approvalId, approved: true });
          }
        },
      }
    );

    const finalRes = await chatPromise;
    assert.equal(finalRes.ok, true);
    assert.equal(approvedOnce, true, 'Confirm mode must pause for user Diff approval before writing');
    assert.match(finalRes.content, /Fixed the subtraction bug/);
    assert.equal(fs.readFileSync(path.join(wsDir, 'src', 'math.js'), 'utf8'), 'export function add(a, b) {\n  return a + b;\n}\n');

    // Verify static system prefix stays clean for KV cache while transcript context + highlighted selection attach to user turn + 10 AGY tools
    const firstSys = typeof capturedBodies[0].messages[0].content === 'string' ? capturedBodies[0].messages[0].content : JSON.stringify(capturedBodies[0].messages[0].content);
    const firstUser = capturedBodies[0].messages[1].content;
    assert.equal(firstSys.includes('<active_antigravity_conversation_context>'), false, 'Dynamic host context must not pollute static system prefix');
    assert.match(firstUser, /<active_antigravity_conversation_context>/);
    assert.match(firstUser, /Why is add\(2,3\) returning -1\?/);
    assert.match(firstUser, /<user_highlighted_selection>[\s\S]*return a - b;/);
    assert.equal(capturedBodies[0].tools.length, 10);
    assert.equal(capturedBodies[0].temperature, undefined, 'Temperature must not be hardcoded on requests');

    // Verify 1-click Undo restores original file
    const appliedEv = finalRes.toolEvents.find((e) => e.status === 'applied' && e.undoId);
    assert.ok(appliedEv, 'Applied mutation event must include undoId');
    const undoRes = await svc.handleAction('undo-edit', { undoId: appliedEv.undoId });
    assert.equal(undoRes.ok, true);
    assert.equal(fs.readFileSync(path.join(wsDir, 'src', 'math.js'), 'utf8'), 'export function add(a, b) {\n  return a - b;\n}\n');
  } finally {
    fs.rmSync(wsDir, { recursive: true, force: true });
    fs.rmSync(homeTmp, { recursive: true, force: true });
  }
});

test('CustomModels Phase 3: V1->V2 multi-model Base URL grouping, Thinking Effort fallback, AGY Skills/Rules & Terminal tool', async () => {
  const wsDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cm-p3-ws-')));
  const homeTmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cm-p3-home-')));
  const cfgPath = path.join(homeTmp, 'cm-v1.json');

  try {
    // 1) Create workspace GEMINI.md rule + custom SKILL.md
    fs.writeFileSync(path.join(wsDir, 'GEMINI.md'), 'Always prefer strict TypeScript types.', 'utf8');
    const skillDir = path.join(wsDir, '.agents', 'skills', 'ops-runbook');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: ops-runbook\ndescription: Check cluster health before rollout.\n---\nRun healthcheck step 42.\n',
      'utf8'
    );

    // 2) Seed V1 config with duplicate Base URL (including double slash //v1)
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        schemaVersion: 1,
        activeModelId: 'cm-1',
        models: [
          { id: 'cm-1', provider: 'openai', protocol: 'openai-completions', displayName: 'claude-opus-5-5', modelId: 'claude-opus-5.5', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-shared-9999', maxOutputTokens: 64000, enabled: true },
          { id: 'cm-2', provider: 'openai', protocol: 'openai-completions', displayName: 'gpt-6.2-astra', modelId: 'gpt-6.2-astra', baseUrl: 'https://yinyue.cloud//v1', apiKey: 'sk-shared-9999', maxOutputTokens: 64000, enabled: true },
        ],
      }),
      { mode: 0o600 }
    );

    let callIdx = 0;
    const reqBodies = [];
    const svc = new CustomModelsService({
      configPath: cfgPath,
      homeDir: homeTmp,
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        const b = JSON.parse(init.body);
        reqBodies.push(b);
        callIdx += 1;
        // Simulate xhigh -> 400 unsupported -> auto fallback to high + load_skill + terminal command
        if (callIdx === 1 && b.reasoning_effort === 'xhigh') {
          return makeJsonResponse({ error: { message: 'Unsupported value: xhigh for reasoning_effort' } }, 400);
        }
        if (callIdx === 2) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_sk","function":{"name":"load_skill","arguments":"{\\"name\\":\\"ops-runbook\\"}"}},{"index":1,"id":"c_sh","function":{"name":"run_terminal_command","arguments":"{\\"command\\":\\"echo OK_FROM_TERM\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Executed skill & terminal command."}}]}',
          'data: [DONE]',
        ]);
      },
    });

    const st = svc.getPublicState();
    assert.equal(st.providers.length, 1, 'Same Base URL models must merge into 1 Provider');
    assert.equal(st.providers[0].name, 'yinyue.cloud');
    assert.equal(st.providers[0].models.length, 2);

    // Batch-add 2 more models under the same Base URL without re-entering API key
    const added = svc.addProviderModels({ providerId: st.providers[0].id, modelIds: 'deepseek-r1, qwen3-coder' });
    assert.equal(added.addedCount, 2);
    assert.equal(added.providers[0].models.length, 4);

    // Verify Anthropic Extended Thinking payload shape
    let antBody = null;
    await streamProviderChat(
      { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant', modelId: 'claude-opus-4-6', maxOutputTokens: 8000 },
      [{ role: 'user', content: 'Hi' }],
      {
        reasoningEffort: 'high',
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          antBody = JSON.parse(init.body);
          return makeSseResponse(['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}']);
        },
      }
    );
    assert.deepEqual(antBody.thinking, { type: 'enabled', budget_tokens: 16384 });
    assert.equal(antBody.temperature, undefined);
    assert.ok(antBody.max_tokens >= 20480);

    // Run full Agent loop with gpt-6.2-astra + xhigh fallback + AGY Skills/Rules + auto terminal execution
    const chatRes = await svc.handleAction('chat-stream', {
      id: 'cm-2',
      workspaceRoot: wsDir,
      reasoningEffort: 'xhigh',
      useAgyPrompt: true,
      writeMode: 'auto',
      messages: [{ role: 'user', content: 'Check ops-runbook and run echo' }],
    });
    assert.equal(chatRes.ok, true);
    assert.equal(reqBodies[0].reasoning_effort, 'xhigh');
    assert.equal(reqBodies[1].reasoning_effort, 'high', 'Must transparently fallback from xhigh to high on HTTP 400');
    assert.match(reqBodies[1].messages[0].content, /Always prefer strict TypeScript types/);
    assert.match(reqBodies[1].messages[0].content, /ops-runbook: Check cluster health/);
    const termEv = chatRes.toolEvents.find((e) => e.name === 'run_terminal_command');
    assert.ok(termEv && termEv.outputPreview.includes('OK_FROM_TERM'));

    // Verify P0/P1/P2 extras: Anthropic signature_delta replay, OpenAI max_completion_tokens + vision image_url, & quick-files
    let capturedAnt2 = null;
    const antTurn1 = await streamProviderChat(
      { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant', modelId: 'claude-opus-4-6' },
      [{ role: 'user', content: 'Inspect', images: [{ mimeType: 'image/png', data: 'iVBORw0KGgo=' }] }],
      {
        reasoningEffort: 'medium',
        skipDnsLookup: true,
        fetchImpl: async () =>
          makeSseResponse([
            'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}',
            'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"deep thought"}}',
            'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig_xyz_123"}}',
            'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tu_1","name":"list_workspace_files","input":{}}}',
          ]),
      }
    );
    assert.equal(antTurn1.thinkingBlocks.length, 1);
    assert.equal(antTurn1.thinkingBlocks[0].signature, 'sig_xyz_123');
    await streamProviderChat(
      { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant', modelId: 'claude-opus-4-6' },
      [
        { role: 'user', content: 'Inspect' },
        { role: 'assistant', content: '', toolCalls: antTurn1.toolCalls, thinkingBlocks: antTurn1.thinkingBlocks },
        { role: 'tool', toolCallId: 'tu_1', content: 'GEMINI.md' },
      ],
      {
        reasoningEffort: 'medium',
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          capturedAnt2 = JSON.parse(init.body);
          return makeSseResponse(['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Done"}}']);
        },
      }
    );
    assert.equal(capturedAnt2.messages[1].content[0].type, 'thinking');
    assert.equal(capturedAnt2.messages[1].content[0].signature, 'sig_xyz_123');

    let oaiVisionBody = null;
    await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-oai', modelId: 'o3-mini', maxOutputTokens: 4096 },
      [{ role: 'user', content: 'Describe UI', images: [{ mimeType: 'image/png', data: 'iVBORw0KGgo=' }] }],
      {
        reasoningEffort: 'high',
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          oaiVisionBody = JSON.parse(init.body);
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"UI ok"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.equal(oaiVisionBody.max_completion_tokens, 4096);
    assert.equal(oaiVisionBody.max_tokens, undefined);
    assert.equal(oaiVisionBody.messages[0].content[1].type, 'image_url');

    const qf = await svc.handleAction('quick-files', { explicitWorkspace: wsDir, query: 'gemini' });
    assert.deepEqual(qf.files, ['GEMINI.md']);

    const bt = await svc.handleAction('batch-toggle-models', { providerId: st.providers[0].id, enabled: false });
    assert.equal(bt.providers[0].models.every((m) => m.enabled === false), true);

    // Verify 'max' thinking effort sends reasoning_effort: 'max' and cascades max -> xhigh -> high on HTTP 400
    const maxAttempts = [];
    await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5', maxOutputTokens: 64000 },
      [{ role: 'user', content: 'Solve hard problem' }],
      {
        reasoningEffort: 'max',
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          const parsedBody = JSON.parse(init.body);
          maxAttempts.push(parsedBody.reasoning_effort);
          if (parsedBody.reasoning_effort === 'max') {
            return makeJsonResponse({ error: { message: 'Unsupported reasoning_effort: max' } }, 400);
          }
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"Solved"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.deepEqual(maxAttempts, ['max', 'xhigh']);
  } finally {
    fs.rmSync(wsDir, { recursive: true, force: true });
    fs.rmSync(homeTmp, { recursive: true, force: true });
  }
});

test('CustomModels Round-2: localStorage session vault persistence, legacy migration, and pure-DOM Markdown blocks', () => {
  const extras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
  const lsData = new Map();
  const ssData = new Map([
    ['ag_prism_cm_threads_v2', JSON.stringify({ 'cas-1': [{ role: 'user', content: 'Migrated hello' }] })],
  ]);
  const makeStorage = (map) => ({
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  });
  const win1 = { localStorage: makeStorage(lsData), sessionStorage: makeStorage(ssData) };
  const vault1 = extras.createSessionVault(win1);
  assert.equal(vault1.load('cas-1')[0]?.content, 'Migrated hello', 'legacy sessionStorage thread must migrate cleanly');
  assert.equal(ssData.has('ag_prism_cm_threads_v2'), false);
  assert.equal(lsData.has('ag_prism_cm_threads_v2'), true);

  vault1.save('cas-2', [{ role: 'assistant', modelLabel: 'claude-opus-5-5', content: 'Saved across restart' }]);
  // Simulate full client restart (fresh sessionStorage, persisted localStorage)
  const win2 = { localStorage: makeStorage(lsData), sessionStorage: makeStorage(new Map()) };
  const vault2 = extras.createSessionVault(win2);
  assert.equal(vault2.load('cas-2')[0]?.content, 'Saved across restart');

  // Verify pure-DOM Markdown block & inline rendering (0 innerHTML)
  const mkNode = (tag, cls, txt) => {
    const n = { tag, cls: cls || '', txt: txt ?? '', attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; } };
    return n;
  };
  const docStub = { createTextNode: (t) => ({ tag: '#text', txt: t }) };
  const root = mkNode('div', 'root');
  extras.renderMarkdownSegment(
    docStub,
    root,
    '## Summary\n- Checked `daemon-loop.mjs` with **zero** leaks\n- Passed gates\n\n> Clean',
    (_d, t, c, tx) => mkNode(t, c, tx)
  );
  assert.equal(root.children[0].cls, 'ag-cm-md-h');
  assert.equal(root.children[0].attrs['data-lv'], '2');
  assert.equal(root.children[1].tag, 'ul');
  assert.equal(root.children[1].children.length, 2);
  assert.equal(root.children[2].tag, 'blockquote');

  // Verify usage-core 9th-locale Turkish (tr) parity
  const usageCore = require(path.join(ROOT, 'usage-core.js'));
  const sampleDate = new Date(Date.UTC(2026, 0, 15));
  assert.equal(usageCore.homeShortDateFormat('tr').format(sampleDate), usageCore.homeShortDateFormat('tr-TR').format(sampleDate));
  assert.equal(usageCore.shortEta(0, 'tr'), 'Yenileniyor');
  assert.equal(usageCore.quotaGroupLabel({}, 'tr'), 'Kota Havuzu');
  const paceOk = usageCore.groupQuotaPace({ windows: { '5h': { remaining: 0.9, resetAt: Date.now() + 3600_000 } } }, 'tr');
  assert.ok(typeof paceOk.label === 'string' && paceOk.label.length > 0 && !/[\u3400-\u9FFF]/.test(paceOk.label), 'Turkish quota pace label must be localized with 0 CJK');
  const paceIdle = usageCore.groupQuotaPace({ windows: { '5h': { remaining: 1.0, resetAt: Date.now() + 3600_000 } } }, 'tr');
  assert.equal(paceIdle.label, 'Beklemede');
});

test('CustomModels Round-3: max-effort token scaling, SSE EOF/idle watchdog, Anthropic cache_control, tiered loop, multi-session vault, GFM & cross-channel Copilot', async () => {
  const { resolveStepReasoningEffort, buildFoldedTurnMessages } = await import('../vendor/custom-models/agent-loop.mjs');
  const extras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
  const ctxMenuMod = require(path.join(ROOT, 'context-menu-btw.js'));

  // 1) Tiered effort schedule & older tool output folding
  assert.equal(resolveStepReasoningEffort('max', 0, true), 'max');
  assert.equal(resolveStepReasoningEffort('max', 1, true), 'high');
  assert.equal(resolveStepReasoningEffort('max', 2, false), 'xhigh');
  const hugeTool = 'X'.repeat(5000);
  const rawMsgs = [
    { role: 'user', content: 'Audit' },
    { role: 'tool', toolCallId: 't1', content: hugeTool },
    ...Array.from({ length: 6 }, (_, i) => ({ role: 'assistant', content: `step ${i}` })),
  ];
  const folded1 = buildFoldedTurnMessages(rawMsgs);
  const folded2 = buildFoldedTurnMessages(rawMsgs);
  assert.ok(folded1[1].content.length < 2200 && folded1[1].content.includes('[folded'));
  assert.equal(folded1[1].content, folded2[1].content, 'Folded digest must remain byte-stable for KV cache');

  // 2) OpenAI-compatible max effort auto-scales max_tokens to safe 32000 ceiling (without overflowing 32K relay caps), preserves explicit >=64000, & surfaces length-exhaustion notice
  let sentBody = null;
  const maxExhausted = await streamProviderChat(
    { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5', maxOutputTokens: 16000 },
    [{ role: 'user', content: 'Deep review' }],
    {
      reasoningEffort: 'max',
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        sentBody = JSON.parse(init.body);
        return makeSseResponse([
          'data: {"choices":[{"delta":{"reasoning_content":"Exhaustive thinking..."}}]}',
          'data: {"choices":[{"delta":{},"finish_reason":"length"}]}',
          'data: [DONE]',
        ]);
      },
    }
  );
  assert.equal(sentBody.max_tokens, 32000, 'max effort on relay must scale max_tokens up to safe 32000 ceiling');
  assert.equal(maxExhausted.truncated, true);
  assert.match(maxExhausted.content, /Thinking Exhausted max_tokens/);

  // 3) Premature SSE EOF mid-thinking rejects instead of returning silent empty content
  await assert.rejects(
    () =>
      streamProviderChat(
        { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
        [{ role: 'user', content: 'Hello' }],
        {
          skipDnsLookup: true,
          fetchImpl: async () =>
            makeSseResponse(['data: {"choices":[{"delta":{"reasoning_content":"Half thought..."}}]}']),
        }
      ),
    /disconnected prematurely/i
  );

  // 4) SSE keepalive comments (: ping) must NOT reset idle chunk watchdog
  await assert.rejects(
    () =>
      streamProviderChat(
        { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
        [{ role: 'user', content: 'Stall test' }],
        {
          idleTimeoutMs: 45,
          firstByteTimeoutMs: 200,
          skipDnsLookup: true,
          fetchImpl: async (_u, init) => {
            const enc = new TextEncoder();
            const body = new ReadableStream({
              start(ctl) {
                ctl.enqueue(enc.encode(': keepalive\n\n'));
                const t = setInterval(() => {
                  try { ctl.enqueue(enc.encode(': ping\n\n')); } catch {}
                }, 15);
                init.signal.addEventListener('abort', () => { clearInterval(t); try { ctl.error(init.signal.reason); } catch {} }, { once: true });
              },
            });
            return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body };
          },
        }
      ),
    /timed out/i
  );

  // 5) Anthropic native cache_control breakpoints on >=1024-char system prompt & last tool
  let antCachedBody = null;
  await streamProviderChat(
    { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant', modelId: 'claude-opus-4-6' },
    [{ role: 'user', content: 'Hi' }],
    {
      systemPrompt: 'S'.repeat(1200),
      tools: [{ name: 't1', description: 'd', parameters: { type: 'object' } }],
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        antCachedBody = JSON.parse(init.body);
        return makeSseResponse(['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Cached"}}', 'data: {"type":"message_stop"}']);
      },
    }
  );
  assert.deepEqual(antCachedBody.system[0].cache_control, { type: 'ephemeral' });
  assert.deepEqual(antCachedBody.tools[0].cache_control, { type: 'ephemeral' });

  // 6) Multi-session history archive/restore + unclosed streaming code fence + GFM table + safe/blocked links
  const storeMap = new Map();
  const vault = extras.createSessionVault({
    localStorage: { getItem: (k) => storeMap.get(k) || null, setItem: (k, v) => storeMap.set(k, String(v)), removeItem: (k) => storeMap.delete(k) },
  });
  const arch = vault.archiveAndNew('cas-a', [{ role: 'user', content: 'Design database schema' }, { role: 'assistant', content: 'Here is DDL' }]);
  assert.ok(arch.archivedId);
  assert.equal(vault.load('cas-a').length, 0);
  assert.equal(vault.listHistory().length, 1);
  assert.equal(vault.listHistory()[0].title, 'Design database schema');
  const restored = vault.loadHistory(arch.archivedId, 'cas-a', []);
  assert.equal(restored.length, 2);
  assert.equal(vault.deleteHistory(arch.archivedId).length, 0);

  const mkEl = (_d, tag, cls, txt) => ({
    tag, cls: cls || '', txt: txt ?? '', style: {}, attrs: {}, children: [],
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren() { this.children = []; },
  });
  const docStub = { createTextNode: (t) => ({ tag: '#text', txt: t }) };
  const box = mkEl(docStub, 'div', 'box');
  extras.renderRichMessageContent(
    docStub,
    box,
    '| Col A | Col B |\n| :--- | ---: |\n| [Safe](https://example.com) | [Bad](javascript:alert(1)) |\n\n```js\nconst streaming = true;',
    { copy: 'Copy', copied: 'Copied', insertCode: 'Insert' },
    mkEl,
    () => {}
  );
  assert.equal(box.children[0].cls, 'ag-cm-tbl-wrap', 'GFM pipe table must render as pure-DOM table');
  assert.equal(box.children[1].cls, 'ag-cm-code-wrap', 'Unclosed streaming ```js fence must immediately render inside .ag-cm-code-wrap without waiting for closing fence');
  const tblJson = JSON.stringify(box.children[0]);
  assert.equal(tblJson.includes('"href":"https://example.com"'), true, 'https:// link must render as safe anchor');
  assert.equal(tblJson.includes('"href":"javascript:'), false, 'javascript: URI scheme must never render as anchor href');

  // 7) Ch16 Context Menu dynamically exposes 'copilot' item when Ch31 openWithContext is mounted (both fbSpec & 4-zone conversation menu)
  let copilotPayload = null;
  const cmDoc = {
    body: {
      nodeType: 1, tagName: 'BODY', children: [], appendChild(c) { this.children.push(c); return c; },
    },
    documentElement: { clientWidth: 1280, clientHeight: 800, getAttribute: () => 'zh-CN' },
    createElement: (t) => ({
      nodeType: 1, tagName: t.toUpperCase(), style: {}, attrs: {}, children: [],
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] || null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { this.children.push(c); return c; },
      addEventListener(ev, fn) { this['_on_' + ev] = fn; },
      remove() {},
    }),
    createElementNS: (_ns, t) => ({ setAttribute() {}, appendChild() {}, tagName: t }),
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: () => [],
  };
  const cmWin = {
    innerWidth: 1280, innerHeight: 800,
    addEventListener() {}, removeEventListener() {},
    getSelection: () => ({ isCollapsed: false, toString: () => 'selected code' }),
    __agPrismCustomModels: { openWithContext: (p) => { copilotPayload = p; return true; } },
  };
  const menuCtl = ctxMenuMod.createContextMenuController({ doc: cmDoc, win: cmWin });
  const menuEl = menuCtl.openAt(100, 100, { selectedText: 'const bug = 1;' });
  assert.ok(menuCtl.getState().actions.includes('copilot'), 'Context menu must include copilot action when Ch31 is active');
  const copilotBtn = menuEl.children.find((c) => c.attrs?.['data-ctx-action'] === 'copilot');
  copilotBtn._on_click({});
  assert.deepEqual(copilotPayload, { quote: 'const bug = 1;' });
  menuCtl.destroy();

  // Also verify v1.1.1 4-Zone context-menu-zones.js yields on [data-ag-prism-cm-owned="1"] & context-menu-btw augments 4-zone conversation menus with 11-locale copilot via Ch31 augCtxSpec
  const ctxZonesMod = require(path.join(ROOT, 'vendor', 'context-menu', 'context-menu-zones.js'));
  const cmOwnedNode = { nodeType: 1, tagName: 'DIV', matches: (s) => String(s).includes('data-ag-prism-cm-owned'), closest: (s) => (String(s).includes('data-ag-prism-cm-owned') ? cmOwnedNode : null), getAttribute: (k) => (k === 'data-ag-prism-cm-owned' ? '1' : null) };
  assert.equal(ctxZonesMod.isBrowserHoleTarget(cmOwnedNode, cmDoc, {}), true, 'Ch16 4-zone detector must yield on Ch31 [data-ag-prism-cm-owned="1"] nodes');
  const cmUiMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'));
  const augSpec = cmUiMod.augCtxSpec(
    { zone: 'conversation', kind: 'message-bubble', items: [{ id: 'quote', label: 'Quote' }, { id: 'askBtw', label: 'Ask /btw' }] },
    'snippet',
    'pt-BR',
    { messageText: 'check me' },
    cmWin.__agPrismCustomModels
  );
  const zoneCopilot = augSpec.items.find((it) => it.id === 'copilot');
  assert.equal(zoneCopilot?.label, 'Perguntar ao Copilot', 'Ch31 augCtxSpec must localize copilot action in 11 locales (pt-BR)');
  copilotPayload = null;
  zoneCopilot.run();
  assert.deepEqual(copilotPayload, { quote: 'snippet' });
});

test('UI anti-jank & anti-shift guards: v1.1.3 scroll-bottom/model-overlay CSS, SLIDER_CSS effort-group scoping, and Ch32 z-index hierarchy', () => {
  const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.match(styleCss, /button:not\([^)]*\.agy-scroll-bottom[^)]*\)/, 'v1.1.3 subtle motion tier must exempt .agy-scroll-bottom from transform:none');
  assert.ok(styleCss.includes('.agy-overlay[data-ag-cs-model-overlay="1"]{z-index:60!important;contain:layout style}'), 'v1.1.3 model overlay must retain z-index:60 + layout/style containment');

  const upstreamSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'), 'utf8');
  assert.equal(upstreamSrc.includes("html[data-ces-slider-ready='1'] [role='menuitem']:has([data-testid='model-selector-effort-group'])>span"), false, 'SLIDER_CSS must scope effort-group span rule under .ces-ag-panel-enhanced');

  const ctxBridgeSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'), 'utf8');
  const modalSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-modal.js'), 'utf8');
  const uiKitSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ui-kit.js'), 'utf8');
  assert.ok(ctxBridgeSrc.includes('.ag-cm-drawer{') && ctxBridgeSrc.includes('z-index:9988;'), 'Ch31 drawer z-index must sit cleanly below Ch20 Prism Dock (9992) to avoid z-index traps');
  assert.ok(modalSrc.includes('.ag-cm-backdrop{') && modalSrc.includes('z-index:10020;'), 'Ch31 provider modal backdrop must layer cleanly above Ch20 Prism Dock (9992)');
  assert.ok(uiKitSrc.includes('.ag-cm-lightbox{') && uiKitSrc.includes('z-index:10030;'), 'Ch31 image lightbox must layer cleanly above provider modal (10020)');
});

test('CustomModels Round-4 (GPT-6.2-Astra + Carbon audit): turn-safe sanitizeMessages, call_id protection, half-open SSE [DONE] cancel, and Bridge security/UTF-8 guards', async () => {
  const { sanitizeMessages } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { CustomModelsTaskBridgeServer } = await import('../vendor/custom-models/task-dispatch-bridge.mjs');
  const http = await import('node:http');

  // 1) Turn-safe sanitizeMessages (>200 messages): preserves system + initial user prompt, never splits assistant(toolCalls)+tool, drops orphan tool
  const longHistory = [
    { role: 'system', content: 'Core rule' },
    { role: 'user', content: 'Initial mission goal' },
    { role: 'tool', toolCallId: 'orphan_0', content: 'should drop' },
  ];
  for (let i = 0; i < 105; i++) {
    longHistory.push({
      role: 'assistant',
      content: '',
      toolCalls: [{ id: `call_${i}`, name: 'read_workspace_file', arguments: { path: `f${i}.js` } }],
    });
    longHistory.push({ role: 'tool', toolCallId: `call_${i}`, content: `body_${i}` });
  }
  const { messages: sanitized } = sanitizeMessages(longHistory);
  assert.ok(sanitized.length <= 200);
  assert.equal(sanitized[0].role, 'system');
  assert.equal(sanitized[1].role, 'user');
  assert.equal(sanitized[1].content, 'Initial mission goal');
  assert.equal(sanitized.some((m) => m.toolCallId === 'orphan_0'), false, 'orphan tool message must be stripped');
  const keptCallIds = new Set(sanitized.flatMap((m) => (m.toolCalls || []).map((tc) => tc.id)));
  for (const m of sanitized) {
    if (m.role === 'tool') assert.equal(keptCallIds.has(m.toolCallId), true, `tool result ${m.toolCallId} must have matching kept assistant toolCall`);
  }

  // 2) call_... ID preserved over trailing fc_... ID + half-open SSE stream cancelled immediately on [DONE]
  let streamCancelled = false;
  const enc = new TextEncoder();
  const halfOpenRes = await streamProviderChat(
    { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'gpt-6.2-astra' },
    [{ role: 'user', content: 'Run tool' }],
    {
      idleTimeoutMs: 5000,
      skipDnsLookup: true,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body: new ReadableStream({
          start(ctl) {
            ctl.enqueue(enc.encode('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_real_123","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"a.js\\"}"}}]}}]}\n\n'));
            ctl.enqueue(enc.encode('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"fc_item_999","function":{"arguments":""}}]}}]}\n\n'));
            ctl.enqueue(enc.encode('data: [DONE]\n\n'));
            // Intentionally do NOT close controller — simulates keep-alive gateway
          },
          cancel() { streamCancelled = true; },
        }),
      }),
    }
  );
  assert.equal(streamCancelled, true, 'consumeLineStream must cancel half-open stream immediately upon [DONE]');
  assert.equal(halfOpenRes.toolCalls[0].id, 'call_real_123', 'fc_... item id must never overwrite call_... id');
  assert.equal(Boolean(halfOpenRes.toolCalls[0].argsParseError), false);

  // 2b) fc_-only Responses proxy IDs canonicalize to call_... & hardcoded index:0 parallel calls never collide
  const { buildProtocolPayload } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const fcOnlyRes = await streamProviderChat(
    { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'gpt-6.2-astra' },
    [{ role: 'user', content: 'Parallel tools' }],
    {
      skipDnsLookup: true,
      fetchImpl: async () =>
        makeSseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"fc_a48945e1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"a.js\\"}"}}]}}]}',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"fc_b99999e2","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"b.js\\"}"}}]}}]}',
          'data: [DONE]',
        ]),
    }
  );
  assert.deepEqual(
    fcOnlyRes.toolCalls.map((tc) => tc.id),
    ['call_a48945e1', 'call_b99999e2'],
    'fc_-only IDs must canonicalize to call_... and distinct parallel calls at index:0 must not overwrite each other'
  );
  const oaiBuilt = buildProtocolPayload(
    'openai-completions',
    'https://yinyue.cloud/v1',
    'gpt-6.2-astra',
    '',
    [
      { role: 'user', content: 'go' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'fc_legacy_1', name: 'read_workspace_file', args: { path: 'x.js' } }] },
      { role: 'tool', toolCallId: 'fc_legacy_1', content: 'ok' },
    ],
    4096,
    [],
    'low'
  );
  assert.equal(oaiBuilt.bodyObj.messages[1].tool_calls[0].id, 'call_legacy_1');
  assert.equal(oaiBuilt.bodyObj.messages[2].tool_call_id, 'call_legacy_1');

  // 3) TaskBridge security: Origin header blocked, privileged actions blocked, and split multi-byte UTF-8 CJK preserved
  const { resolveTaskBridgeStatePath } = await import('../vendor/custom-models/task-dispatch-bridge.mjs');
  const tmpCfg = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-bridge-sec-'));
  let receivedEcho = null;
  const fakeService = {
    async handleAction(action, payload) {
      if (action === 'get-state') { receivedEcho = payload?.note || ''; return { ok: true, models: [] }; }
      return { ok: true };
    },
  };
  const bridge = new CustomModelsTaskBridgeServer({ homeDir: tmpCfg, getService: async () => fakeService });
  try {
    const started = await bridge.start();
    const stateJson = JSON.parse(fs.readFileSync(resolveTaskBridgeStatePath(tmpCfg), 'utf8'));
    const rawPost = (headers, chunks) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: started.port, path: '/v1/dispatch', method: 'POST', headers },
          (res) => {
            const bufs = [];
            res.on('data', (c) => bufs.push(c));
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(bufs).toString('utf8')) }));
          }
        );
        req.on('error', reject);
        for (const ch of chunks) req.write(ch);
        req.end();
      });

    // Browser Origin header -> 403
    const originRes = await rawPost(
      { 'Content-Type': 'application/json', 'x-prism-bridge-token': stateJson.token, Origin: 'https://evil.example' },
      [Buffer.from(JSON.stringify({ action: 'get-state', payload: {} }))]
    );
    assert.equal(originRes.status, 403);

    // Privileged approve-tool over HTTP bridge -> 403
    const privRes = await rawPost(
      { 'Content-Type': 'application/json', 'x-prism-bridge-token': stateJson.token },
      [Buffer.from(JSON.stringify({ action: 'approve-tool', payload: { approvalId: 'x', approved: true } }))]
    );
    assert.equal(privRes.status, 403);

    // Split multi-byte UTF-8 CJK ("反重力测试" = 15 UTF-8 bytes, split mid-character at byte index 1)
    const fullBuf = Buffer.from(JSON.stringify({ action: 'get-state', payload: { note: '反重力测试' } }), 'utf8');
    const cjkIdx = fullBuf.indexOf(Buffer.from('反', 'utf8'));
    const splitRes = await rawPost(
      { 'Content-Type': 'application/json', 'x-prism-bridge-token': stateJson.token, 'Content-Length': String(fullBuf.length) },
      [fullBuf.subarray(0, cjkIdx + 1), fullBuf.subarray(cjkIdx + 1)]
    );
    assert.equal(splitRes.status, 200);
    assert.equal(receivedEcho, '反重力测试', 'split multi-byte UTF-8 chunks must decode cleanly without U+FFFD corruption');
  } finally {
    await bridge.stop();
    fs.rmSync(tmpCfg, { recursive: true, force: true });
  }
});

test('Copilot UI Kit & Review Refinements: focus-border lock, dispatched card fold, >=4 tool fold, *italic*/h4-h6 markdown, drafts, clearAllHistory, and header-preserving policy redaction', async () => {
  const ctxBridge = require('../vendor/custom-models/custom-models-context-bridge.js');
  const extras = require('../vendor/custom-models/custom-models-composer-extras.js');
  const uiKit = require('../vendor/custom-models/custom-models-ui-kit.js');
  const { runCustomModelAgentLoop } = await import('../vendor/custom-models/agent-loop.mjs');

  // 1) CSS locks .ag-cm-ta against host textarea focus border & provides .ag-cm-pop-inp / .ag-cm-scroll-fab / .ag-cm-tools-fold
  assert.ok(uiKit.EXTRA_CLIENT_CSS.includes('.ag-cm-ta,.ag-cm-ta:focus,.ag-cm-ta:focus-visible{border:0!important;outline:none!important;box-shadow:none!important'));
  assert.ok(uiKit.EXTRA_CLIENT_CSS.includes('.ag-cm-pop-inp'));
  assert.ok(uiKit.EXTRA_CLIENT_CSS.includes('.ag-cm-scroll-fab'));
  assert.ok(uiKit.EXTRA_CLIENT_CSS.includes('.ag-cm-tools-fold'));

  // 2) Dispatched / Consultation prompt parsing & compact card rendering (omits misleading Edit button, keeps Copy + Delete)
  const parsed = uiKit.parseDispatchedUserText('[主会话评审 · claude-opus-5-5] Review reliability fixes\n\nLine 1\nLine 2\nLine 3\nLine 4');
  assert.ok(parsed);
  assert.equal(parsed.badge, '主会话评审 · claude-opus-5-5');
  assert.equal(parsed.title, 'Review reliability fixes');

  const mkNode = (t) => ({
    tagName: t.toUpperCase(), className: '', textContent: '', style: {}, attrs: {}, children: [], listeners: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] || null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...cs) { this.children = [...cs]; },
    addEventListener(e, fn) { this.listeners[e] = fn; },
  });
  const docStub = {
    createElement: (t) => mkNode(t),
    createElementNS: (_ns, t) => mkNode(t),
    createTextNode: (txt) => ({ nodeType: 3, textContent: txt }),
  };

  let deletedMsg = null;
  const dispCard = mkNode('div');
  uiKit.renderUserCardBody(
    docStub,
    dispCard,
    { role: 'user', content: '[主会话派单 · gpt-6.2-astra] Smoke task\n\n' + 'detail line\n'.repeat(6) },
    ctxBridge.ui.UI_COPY ? ctxBridge.ui.UI_COPY['zh-CN'] : { copy: '复制', copied: '已复制', editBtn: '编辑重发' },
    { onEditUser: () => {}, onDeleteMsg: (m) => { deletedMsg = m; } }
  );
  assert.equal(dispCard.attrs['data-dispatched'], '1', 'Dispatched user card must set data-dispatched=1');
  const dispTree = JSON.stringify(dispCard);
  assert.ok(dispTree.includes('ag-cm-disp-det'), 'Long dispatched prompt must render collapsible <details>');
  assert.equal(dispTree.includes('编辑重发'), false, 'Dispatched prompt card must omit misleading Edit-Resend button');
  const actBar = dispCard.children.find((c) => c.className === 'ag-cm-u-acts');
  const delBtn = actBar.children.find((c) => c.textContent === '×');
  assert.ok(delBtn, 'Single-turn delete button must render');
  delBtn.listeners.click();
  assert.ok(deletedMsg, 'Clicking × must invoke onDeleteMsg');

  // 3) Routine read-only tool steps fold when >= 4, stay flat when < 4
  const wrap3 = mkNode('div');
  uiKit.renderFoldableRoutineTools(docStub, wrap3, [
    { name: 'read_workspace_file', summary: 'a.js', status: 'done' },
    { name: 'read_workspace_file', summary: 'b.js', status: 'done' },
  ], { secTitle: '第三方模型' }, {});
  assert.equal(wrap3.children.length, 2);

  const wrap5 = mkNode('div');
  uiKit.renderFoldableRoutineTools(docStub, wrap5, [
    { name: 'read_workspace_file', summary: '1.js', status: 'done' },
    { name: 'read_workspace_file', summary: '2.js', status: 'done' },
    { name: 'search_in_workspace', summary: 'foo', status: 'done' },
    { name: 'list_workspace_files', summary: 'src', status: 'done' },
  ], { secTitle: '第三方模型' }, { streaming: false });
  assert.equal(wrap5.children.length, 1);
  assert.equal(wrap5.children[0].className, 'ag-cm-tools-fold', '>=4 routine tools must collapse into .ag-cm-tools-fold');

  // 4) Markdown *italic* and h4-h6 support
  const mdBox = mkNode('div');
  const mkSimple = (_d, tag, cls, txt) => { const n = mkNode(tag); n.className = cls || ''; if (txt !== undefined) n.textContent = String(txt); return n; };
  extras.renderRichMessageContent(docStub, mdBox, '##### Subheading 5\n\nCheck *italic* and **bold**.', { copy: 'Copy', copied: 'Copied', insertCode: 'Insert' }, mkSimple, () => {});
  const mdStr = JSON.stringify(mdBox);
  assert.ok(mdStr.includes('"data-lv":"5"'), 'h5 heading must render with data-lv=5');
  assert.ok(mdStr.includes('ag-cm-md-em'), '*italic* must render <em class="ag-cm-md-em">');

  // 5) Per-thread draft store & clearAllHistory & relative age
  const memSess = new Map();
  const drafts = uiKit.createDraftStore({
    sessionStorage: { getItem: (k) => memSess.get(k) || null, setItem: (k, v) => memSess.set(k, String(v)) },
  });
  drafts.set('thread-1', 'unfinished thought');
  assert.equal(drafts.get('thread-1'), 'unfinished thought');
  drafts.set('thread-1', '');
  assert.equal(drafts.get('thread-1'), '');
  assert.equal(uiKit.formatRelativeAge(Date.now() - 5 * 60 * 1000, true), '5m');

  const locMap = new Map();
  const vault = extras.createSessionVault({
    localStorage: { getItem: (k) => locMap.get(k) || null, setItem: (k, v) => locMap.set(k, String(v)), removeItem: (k) => locMap.delete(k) },
  });
  vault.archiveAndNew('t1', [{ role: 'user', content: 'A' }, { role: 'assistant', content: 'B' }]);
  vault.archiveAndNew('t2', [{ role: 'user', content: 'C' }, { role: 'assistant', content: 'D' }]);
  assert.equal(vault.listHistory().length, 2);
  assert.equal(vault.clearAllHistory().length, 0);
  assert.equal(vault.listHistory().length, 0);

  // 6) Agent loop content-policy redaction preserves File: / Showing header lines on retry
  let seenToolMsgOnRetry = '';
  let seenSysOnRetry = '';
  let callIdx = 0;
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-pol-'));
  fs.writeFileSync(path.join(tmpWs, 'sample.txt'), 'secret-trigger-payload\nline2\n', 'utf8');
  const mkSseResp = (events) => {
    const enc = new TextEncoder();
    const body = new ReadableStream({
      start(ctl) {
        for (const ev of events) ctl.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`));
        ctl.enqueue(enc.encode('data: [DONE]\n\n'));
        ctl.close();
      },
    });
    return { ok: true, status: 200, body };
  };
  try {
    const out = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://api.example.com/v1', modelId: 'claude-opus-5-5', apiKey: 'sk-test', maxOutputTokens: 4096 },
      systemPrompt: 'Base prompt\n<skills>\nskill-list\n</skills>',
      messages: [{ role: 'user', content: 'Inspect sample.txt' }],
      workspaceRoot: tmpWs,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        callIdx++;
        if (callIdx === 1) {
          return mkSseResp([
            { choices: [{ delta: { tool_calls: [{ index: 0, id: 'tc_1', type: 'function', function: { name: 'read_workspace_file', arguments: '{"path":"sample.txt"}' } }] }, finish_reason: 'tool_calls' }] },
          ]);
        }
        if (callIdx === 2) {
          return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }) };
        }
        const parsedReq = JSON.parse(init.body);
        seenSysOnRetry = parsedReq.messages.find((m) => m.role === 'system')?.content || '';
        seenToolMsgOnRetry = parsedReq.messages.find((m) => m.role === 'tool')?.content || '';
        return mkSseResp([{ choices: [{ delta: { content: 'Recovered cleanly' }, finish_reason: 'stop' }] }]);
      },
    });
    assert.equal(out.content, 'Recovered cleanly');
    assert.ok(out.toolEvents[0]?.durationMs >= 1, 'Agent loop must record per-step durationMs');
    assert.equal(seenSysOnRetry.includes('<skills>'), false, 'Retry must strip <skills> block from systemPrompt');
    assert.ok(seenToolMsgOnRetry.includes('File: sample.txt'), 'Redacted tool result must preserve File: header');
    assert.equal(seenToolMsgOnRetry.includes('secret-trigger-payload'), false, 'Redacted tool result must strip raw file body');
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('Copilot UX Pro (P0 + P1 + P2 #17/#18 + Lazy Modal): loose/nested lists, stopped state, undo/toast, pill status dot, classified errors, tool humanizer, ctx popover, code wrap, and lazy modal', () => {
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const ctxBridge = require('../vendor/custom-models/custom-models-context-bridge.js');
  const extras = require('../vendor/custom-models/custom-models-composer-extras.js');
  const uiKit = require('../vendor/custom-models/custom-models-ui-kit.js');
  const uxPro = require('../vendor/custom-models/custom-models-ux-pro.js');
  Object.assign(ctxBridge.ui, uiKit, uxPro);

  const mkNode = (t) => ({
    tagName: String(t).toUpperCase(), className: '', textContent: '', style: {}, attrs: {}, children: [], listeners: {}, hidden: false,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { if (c) this.children.push(c); return c; },
    replaceChildren(...cs) { this.children = cs.filter(Boolean); },
    addEventListener(e, fn) { this.listeners[e] = fn; },
  });
  const docStub = {
    documentElement: { getAttribute: (k) => (k === 'data-ag-cs-lang' ? 'zh-CN' : null) },
    createElement: (t) => mkNode(t),
    createElementNS: (_ns, t) => mkNode(t),
    createTextNode: (txt) => ({ nodeType: 3, textContent: txt }),
  };
  const mkSimple = (_d, tag, cls, txt) => { const n = mkNode(tag); n.className = cls || ''; if (txt !== undefined) n.textContent = String(txt); return n; };

  // 1) P0 #1 + P2 #18: Loose ordered list across blank lines stays ONE <ol>, nested sublist, task checkboxes, ~~strike~~, bare URL autolink & code wrap toggle
  const mdBox = mkNode('div');
  uxPro.renderRichMessageContent(
    docStub,
    mdBox,
    [
      '1. First finding',
      '',
      '   Detailed paragraph under item 1.',
      '',
      '2. Second finding with ~~old~~ and https://example.com/docs.',
      '   - [x] Sub-task done',
      '   - [ ] Sub-task pending',
      '',
      '3. Third finding',
      '',
      '```ts',
      'const longLine = "very long line";',
      '```',
    ].join('\n'),
    { copy: '复制', copied: '已复制', insertCode: '填入追问' },
    mkSimple,
    () => {}
  );
  const olNodes = mdBox.children.filter((c) => c.tagName === 'OL');
  assert.equal(olNodes.length, 1, 'Loose ordered list separated by blank lines must stay inside a SINGLE <ol>');
  assert.equal(olNodes[0].children.length, 3, 'All 3 numbered items must stay inside the single <ol>');
  const mdJson = JSON.stringify(mdBox);
  assert.ok(mdJson.includes('ag-cm-md-sublist'), 'Indented sub-items must render nested sublist');
  assert.ok(mdJson.includes('ag-cm-md-chk'), 'Task list items must render checkbox badge');
  assert.ok(mdJson.includes('ag-cm-md-del'), '~~strikethrough~~ must render <del class="ag-cm-md-del">');
  assert.ok(mdJson.includes('"href":"https://example.com/docs"'), 'Bare URL must autolink cleanly without trailing period');

  const codeWrap = mdBox.children.find((c) => c.className === 'ag-cm-code-wrap');
  const codeHdBtns = codeWrap.children[0].children[1].children;
  const wrapBtn = codeHdBtns.find((b) => b.textContent === '换行');
  const preEl = codeWrap.children[1];
  assert.ok(wrapBtn, 'Code block header must include line-wrap toggle button');
  wrapBtn.listeners.click();
  assert.equal(preEl.getAttribute('data-wrap'), '1', 'Clicking wrap button must enable data-wrap=1 on <pre>');
  wrapBtn.listeners.click();
  assert.equal(preEl.getAttribute('data-wrap'), null, 'Clicking wrap button again must disable data-wrap');

  // 2) P0 #2 + P0 #6 + P2 #18: Stopped turn renders neutral .ag-cm-stopped (no [Error]), settled reasoning renders Markdown, and English effDescs.max is ~32K+
  const enDoc = { documentElement: { getAttribute: () => 'en' } };
  assert.equal(ctxBridge.ui.getCopy(enDoc).effDescs.max, 'Max effort (~32K+ / max)');

  const copyZh = ctxBridge.ui.getCopy(docStub);
  const stoppedCard = ctxBridge.ui.upsertMessageCard(docStub, null, {
    role: 'assistant', modelLabel: 'gpt-6.2-astra', effort: 'high', content: '', reasoning: '**Step 1** checked', stopped: true, streaming: false,
  }, copyZh, {});
  const stoppedStr = JSON.stringify(stoppedCard);
  assert.ok(stoppedStr.includes('ag-cm-stopped'), 'Stopped turn with empty body must render neutral .ag-cm-stopped');
  assert.equal(stoppedStr.includes('ag-cm-err-card'), false, 'Stopped turn must NEVER render error card');
  assert.ok(stoppedStr.includes('ag-cm-md-b'), 'Settled thinking block must render Markdown (**Step 1**)');

  // 3) P1 #8: Classified error card with 1-click Lower Effort & Retry
  let retriedLower = false;
  const errBox = mkNode('div');
  uxPro.renderErrorCard(docStub, errBox, {
    role: 'assistant', effort: 'max', error: true, errorText: 'Stream idle-chunk timed out after 240000ms', content: '[Error] Stream idle-chunk timed out after 240000ms',
  }, copyZh, { onRetryLowerEffort: () => { retriedLower = true; }, onRetry: () => {} });
  const errCard = errBox.children[0];
  assert.equal(errCard.getAttribute('data-err-kind'), 'timeout');
  const lowerBtn = errCard.children[2].children.find((b) => b.textContent.includes('降一档'));
  assert.ok(lowerBtn, 'Timeout error card must offer Lower Effort & Retry button');
  lowerBtn.listeners.click();
  assert.equal(retriedLower, true);
  assert.equal(uxPro.classifyErrorText('HTTP 429 Too Many Requests', false).kind, 'rate');
  assert.equal(uxPro.classifyErrorText('HTTP 401 Invalid API key', false).kind, 'auth');

  // 4) P1 #9 + P1 #11: Humanized tool step labels, latency formatting & session token counter
  assert.equal(uxPro.formatLatency(8509), '8.5s');
  assert.equal(uxPro.formatLatency(420), '420ms');
  assert.equal(uxPro.formatToolStepLabel({ name: 'read_workspace_file', summary: 'a/b/src/registry.cjs' }, true), '读取 · src/registry.cjs');
  const toolRow = uxPro.createToolRowEl(docStub, { name: 'read_workspace_file', summary: 'src/registry.cjs', status: 'done', durationMs: 1240 }, true);
  assert.ok(JSON.stringify(toolRow).includes('✓ 1.2s'), 'Completed tool row must display checkmark + humanized duration');
  const tokSum = uxPro.computeSessionTokens([{ usage: { inputTokens: 12000, cachedTokens: 8000, outputTokens: 2500 } }]);
  assert.equal(tokSum.total, 14500);

  // 5) P0 #5 + P1 #10 + P1 #12 + P1 #13 + P1 #14: Undo banner, Toast, Ctx popover, Stripped history title + model tag, and Empty state starters
  let undone = false;
  const undoBanner = uxPro.createUndoBanner(docStub);
  undoBanner.show('已删除该轮对话', '撤回', () => { undone = true; });
  assert.equal(undoBanner.el.hidden, false);
  undoBanner.el.children[1].listeners.click();
  assert.equal(undone, true);
  assert.equal(undoBanner.el.hidden, true);

  const toastHost = mkNode('div');
  const toast = uxPro.createToastController(docStub, toastHost);
  toast.show('单条消息最多附带 4 张图片', true);
  assert.equal(toastHost.children[0].hidden, false);
  assert.equal(toastHost.children[0].getAttribute('data-warn'), '1');

  let chosenLim = -1;
  const ctxPop = mkNode('div');
  uxPro.mountCtxSyncPopover(docStub, ctxPop, { steps: [0, 4, 8, 16], currentLimit: 8, availableTurns: 6, copy: copyZh, onSelectLimit: (n) => { chosenLim = n; } }, mkSimple);
  assert.equal(ctxPop.children.length, 5);
  ctxPop.children[1].listeners.click();
  assert.equal(chosenLim, 0);

  let pickedStarter = '';
  const emptyWrap = mkNode('div');
  uxPro.renderEmptyState(docStub, emptyWrap, copyZh, (p) => { pickedStarter = p; });
  const emptyJson = JSON.stringify(emptyWrap);
  assert.ok(emptyJson.includes('ag-cm-starter-btn') && emptyJson.includes('ag-cm-kbd'));
  emptyWrap.children[0].children[1].children[0].listeners.click();
  assert.ok(pickedStarter.length > 10);

  const vStore = new Map();
  const vault = extras.createSessionVault({
    localStorage: { getItem: (k) => vStore.get(k) || null, setItem: (k, v) => vStore.set(k, String(v)), removeItem: (k) => vStore.delete(k) },
  });
  vault.archiveAndNew('th-disp', [
    { role: 'user', content: '[主会话评审 · claude-opus-5-5] Audit Copilot UX\n\nDetails' },
    { role: 'assistant', modelLabel: 'claude-opus-5-5 · 派单', content: 'Looks good' },
  ]);
  const hist = vault.listHistory();
  assert.equal(hist[0].title.startsWith('[主会话'), false, 'Archived history title must strip [主会话评审 · ...] prefix');
  assert.equal(hist[0].model, 'claude-opus-5-5', 'Archived history entry must preserve clean model name');

  // 6) On-demand Modal expression compiles cleanly via cdp.buildCustomModelsModalExpression()
  const modalExpr = cdp.buildCustomModelsModalExpression();
  assert.ok(modalExpr.length > 2000 && modalExpr.includes('_registerModalImpl'), 'Lazy modal expression must compile non-empty and register onto settings-ui');
});

test('Kiro native /v1/messages hardening: max budget <= 50000 and fast-fail without duplicate content-policy 400 retry', async () => {
  const { ANTHROPIC_THINK_BUDGETS, buildProtocolPayload } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { streamProviderChat, clearLearnedModelMaxTokens } = await import('../vendor/custom-models/protocol-adapters.mjs');
  clearLearnedModelMaxTokens();

  assert.ok(ANTHROPIC_THINK_BUDGETS.max >= 32000 && ANTHROPIC_THINK_BUDGETS.max <= 50000, 'Anthropic max thinking budget must fit Kiro 50000 ceiling');
  const built = buildProtocolPayload(
    'anthropic-messages',
    'https://yinyue.cloud/v1',
    'claude-opus-5.5',
    '',
    [{ role: 'user', content: 'ping' }],
    64000,
    undefined,
    'max'
  );
  assert.equal(built.endpoint, 'https://yinyue.cloud/v1/messages');
  assert.equal(built.bodyObj.thinking?.budget_tokens, 48000);
  assert.equal(built.bodyObj.max_tokens, 64000);

  let postCount = 0;
  await assert.rejects(
    () =>
      streamProviderChat(
        {
          protocol: 'anthropic-messages',
          baseUrl: 'https://yinyue.cloud/v1',
          apiKey: 'sk-test-unit',
          modelId: 'claude-opus-5.5',
          reasoningEffort: 'high',
          maxOutputTokens: 64000,
        },
        [{ role: 'user', content: 'trigger policy check' }],
        {
          sessionCacheKey: 'sess-kiro-fast-fail',
          realBackoff: true,
          skipDnsLookup: true,
          fetchImpl: async () => {
            postCount += 1;
            return { ok: false, status: 400, headers: new Headers(), text: async () => JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }) };
          },
        }
      ),
    /Kiro内容策略拒绝了本次请求/
  );
  assert.equal(postCount, 1, 'Content-policy HTTP 400 must fail fast without firing a duplicate identical payload');
});

test('Stream watchdog effort preservation & undici fetch failed cause unwrapping / transient retry', async () => {
  const {
    resolveEffortStreamTimeouts,
    formatNetworkError,
    isTransientStreamError,
    streamProviderChat,
    clearLearnedModelMaxTokens,
  } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { runCustomModelAgentLoop } = await import('../vendor/custom-models/agent-loop.mjs');
  clearLearnedModelMaxTokens();

  // 1) Updated effort watchdog ceilings
  assert.deepEqual(resolveEffortStreamTimeouts('max'), { firstByteMs: 360000, idleMs: 270000, maxTotalMs: 1500000 });
  assert.deepEqual(resolveEffortStreamTimeouts('xhigh'), { firstByteMs: 360000, idleMs: 270000, maxTotalMs: 1500000 });
  assert.deepEqual(resolveEffortStreamTimeouts('high'), { firstByteMs: 270000, idleMs: 210000, maxTotalMs: 1200000 });
  assert.deepEqual(resolveEffortStreamTimeouts('medium'), { firstByteMs: 120000, idleMs: 90000, maxTotalMs: 1200000 });

  // 2) formatNetworkError unwraps cause cleanly and redacts secrets; isTransientStreamError matches cause codes/messages
  const undiciSocketErr = new TypeError('fetch failed', {
    cause: { code: 'UND_ERR_SOCKET', message: 'other side closed' },
  });
  assert.equal(formatNetworkError(undiciSocketErr), 'fetch failed (UND_ERR_SOCKET: other side closed)');
  assert.equal(
    formatNetworkError(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })),
    'fetch failed (ECONNRESET)'
  );
  const redactedErrTxt = formatNetworkError(
    new TypeError('fetch failed', { cause: new Error('proxy auth Bearer sk-live-secret-999999 failed') })
  );
  assert.equal(redactedErrTxt.includes('sk-live-secret-999999'), false, 'formatNetworkError must sanitize secrets in cause');
  for (const sample of [
    undiciSocketErr,
    new Error('opaque drop', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }),
    new Error('opaque drop', { cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }),
    new Error('opaque drop', { cause: { code: 'UND_ERR_BODY_TIMEOUT' } }),
    new Error('opaque drop', { cause: { message: 'other side closed' } }),
    new Error('opaque drop', { cause: { code: 'ECONNRESET' } }),
    new Error('opaque drop', { cause: { code: 'ETIMEDOUT' } }),
    new Error('opaque drop', { cause: { code: 'EPIPE' } }),
    new Error('opaque drop', { cause: { message: 'socket hang up' } }),
  ]) {
    assert.equal(isTransientStreamError(sample), true, `Expected transient match for: ${formatNetworkError(sample)}`);
  }
  assert.equal(isTransientStreamError(new Error('HTTP 401: Unauthorized')), false);

  // 3) agent-loop read-only step downgrade (max/xhigh -> high) preserves full 360s/270s/1500s watchdog timeouts
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-watchdog-'));
  fs.writeFileSync(path.join(tmpWs, 'demo.js'), 'export const ok = true;\n', 'utf8');
  const origSetTimeout = globalThis.setTimeout;
  try {
    for (const [modelId, effort] of [
      ['gpt-6.2-astra', 'max'],
      ['grok-4.7-build-fast', 'xhigh'],
    ]) {
      let activeStep = 0;
      let fetchCalls = 0;
      const sentEfforts = [];
      const delaysByStep = [[], []];
      globalThis.setTimeout = (fn, ms, ...args) => {
        if (typeof ms === 'number' && ms >= 60000) {
          delaysByStep[activeStep].push(ms);
        }
        return origSetTimeout(fn, ms, ...args);
      };
      const res = await runCustomModelAgentLoop({
        entry: {
          protocol: 'openai-completions',
          baseUrl: 'https://new.aiwuq.cn/v1',
          apiKey: 'sk-test-watchdog',
          modelId,
          reasoningEffort: effort,
        },
        messages: [{ role: 'user', content: 'Read demo.js and reply' }],
        workspaceRoot: tmpWs,
        homeDir: tmpWs,
        reasoningEffort: effort,
        enableTools: true,
        readOnlyToolsOnly: true,
        skipDnsLookup: true,
        onChunk: (chunk) => {
          if ((chunk.toolEvents || []).some((e) => e.status === 'done')) activeStep = 1;
        },
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(init.body);
          sentEfforts.push(body.reasoning_effort);
          const curCall = fetchCalls++;
          if (curCall === 0) {
            return makeSseResponse([
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_ro_1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"demo.js\\"}"}}]}}]}',
              'data: [DONE]',
            ]);
          }
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"Read demo.js ok"}}]}',
            'data: [DONE]',
          ]);
        },
      });
      globalThis.setTimeout = origSetTimeout;
      assert.equal(res.content, 'Read demo.js ok');
      assert.deepEqual(sentEfforts, [effort, 'high'], `${modelId} (${effort}) step 1 must still downgrade effort to high`);
      assert.equal(delaysByStep[1][0], 360000, `${modelId} (${effort}) step 1 must keep 360s first-byte watchdog`);
      assert.equal(delaysByStep[1][1], 1500000, `${modelId} (${effort}) step 1 must keep 1500s max-total watchdog`);
      assert.equal(delaysByStep[1][2], 270000, `${modelId} (${effort}) step 1 must keep 270s idle-chunk watchdog`);
      assert.equal(delaysByStep[1].includes(210000), false, `${modelId} (${effort}) step 1 must not shrink idle watchdog to 210s`);
    }

    // 4) streamProviderChat recovers from mid-stream undici fetch failed (UND_ERR_SOCKET) before content output
    let midStreamTries = 0;
    const recovered = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://new.aiwuq.cn/v1', apiKey: 'sk-test-retry', modelId: 'grok-4.7-build-fast' },
      [{ role: 'user', content: 'Say OK' }],
      {
        reasoningEffort: 'xhigh',
        skipDnsLookup: true,
        fetchImpl: async () => {
          midStreamTries += 1;
          if (midStreamTries === 1) {
            const body = new ReadableStream({
              pull(ctl) {
                ctl.error(new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET', message: 'other side closed' } }));
              },
            });
            return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body };
          }
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"Recovered OK"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.equal(midStreamTries, 2, 'Mid-stream undici fetch failed before content must retry and recover');
    assert.equal(recovered.content, 'Recovered OK');

    // 5) Exhausted mid-stream retries surface sanitized unwrapped cause instead of bare "fetch failed"
    let exhaustedStreamTries = 0;
    await assert.rejects(
      () =>
        streamProviderChat(
          { protocol: 'openai-completions', baseUrl: 'https://new.aiwuq.cn/v1', apiKey: 'sk-test-retry', modelId: 'grok-4.7-build-fast' },
          [{ role: 'user', content: 'Say OK' }],
          {
            skipDnsLookup: true,
            fetchImpl: async () => {
              exhaustedStreamTries += 1;
              const body = new ReadableStream({
                pull(ctl) {
                  ctl.error(new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET', message: 'other side closed' } }));
                },
              });
              return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body };
            },
          }
        ),
      /fetch failed \(UND_ERR_SOCKET: other side closed\)/
    );
    assert.equal(exhaustedStreamTries, 3, 'Mid-stream fetch failed must exhaust exactly 3 stream attempts');

    // 6) Exhausted POST network errors surface unwrapped cause without 4x3 retry amplification
    let exhaustedPostTries = 0;
    await assert.rejects(
      () =>
        streamProviderChat(
          { protocol: 'openai-completions', baseUrl: 'https://new.aiwuq.cn/v1', apiKey: 'sk-test-retry', modelId: 'gpt-6.2-astra' },
          [{ role: 'user', content: 'Say OK' }],
          {
            skipDnsLookup: true,
            fetchImpl: async () => {
              exhaustedPostTries += 1;
              throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
            },
          }
        ),
      /fetch failed \(ECONNRESET\)/
    );
    assert.equal(exhaustedPostTries, 4, 'POST fetch failed must exhaust exactly 4 postOnce attempts without outer stream multiplication');
  } finally {
    globalThis.setTimeout = origSetTimeout;
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('Ch27 Custom Models + Ch20 Prism Dock coexistence: right-edge yield, AI tab card & search, zero click/Escape trap, and v2.39 composer footer pill', () => {
  const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
  const cmSettingsUi = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'));
  const dockShellMod = require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-shell.js'));
  const dockAiMod = require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-tab-ai.js'));

  const makeEl = (tag, docRef) => {
    const attrs = new Map();
    const listeners = new Map();
    const cls = new Set();
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      ownerDocument: docRef,
      parentElement: null,
      parentNode: null,
      children: [],
      hidden: false,
      textContent: '',
      style: {
        setProperty(k, v) { el.style[k] = String(v); },
        removeProperty(k) { delete el.style[k]; },
        getPropertyValue(k) { return el.style[k] || ''; },
      },
      classList: {
        add(...cs) { cs.forEach((c) => cls.add(c)); },
        remove(...cs) { cs.forEach((c) => cls.delete(c)); },
        toggle(c, on) { const v = on === undefined ? !cls.has(c) : Boolean(on); if (v) cls.add(c); else cls.delete(c); return v; },
        contains(c) { return cls.has(c); },
      },
      get className() { return [...cls].join(' '); },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      hasAttribute(k) { return attrs.has(k); },
      appendChild(c) {
        if (c.parentNode) c.remove?.();
        c.parentElement = el;
        c.parentNode = el;
        el.children.push(c);
        return c;
      },
      remove() {
        if (el.parentNode) {
          el.parentNode.children = el.parentNode.children.filter((x) => x !== el);
          el.parentNode = null;
          el.parentElement = null;
        }
      },
      contains(target) {
        for (let cur = target; cur; cur = cur.parentNode) if (cur === el) return true;
        return false;
      },
      matches(sel) {
        for (const part of String(sel || '').split(',').map((s) => s.trim()).filter(Boolean)) {
          const mAttr = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(part);
          if (mAttr) {
            if (mAttr[2] === undefined ? el.hasAttribute(mAttr[1]) : el.getAttribute(mAttr[1]) === mAttr[2]) return true;
          } else if (part.startsWith('.') && cls.has(part.slice(1))) {
            return true;
          }
        }
        return false;
      },
      closest(sel) {
        for (let cur = el; cur; cur = cur.parentNode) if (cur.matches?.(sel)) return cur;
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.matches?.(sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      dispatch(type, ev = {}) {
        for (const fn of [...(listeners.get(type) || [])]) fn({ target: el, ...ev });
      },
      attachShadow() {
        const sr = makeEl('shadow-root', docRef);
        sr.host = el;
        el.shadowRoot = sr;
        return sr;
      },
    };
    return el;
  };

  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    createElement: (t) => makeEl(t, doc),
    createElementNS: (_ns, t) => makeEl(t, doc),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || '') }),
    getElementById: () => null,
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (docListeners.has(type)) docListeners.set(type, docListeners.get(type).filter((f) => f !== fn)); },
    querySelector: (s) => doc.documentElement.querySelector(s),
    querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.setAttribute('data-ag-cs-lang', 'en');
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let dockCloseCalls = 0;
  const win = {
    document: doc,
    innerWidth: 1440,
    CustomEvent: class MockCustomEvent { constructor(type, o = {}) { this.type = type; this.detail = o.detail; } },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (winListeners.has(type)) winListeners.set(type, winListeners.get(type).filter((f) => f !== fn)); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
    __agPrismDock: { close: () => { dockCloseCalls += 1; dockHost.setAttribute('data-dock-open', '0'); } },
  };

  // 1) Pinned & Overlay Prism Dock right-edge yield without body margin double-shift
  const dockHost = doc.createElement('div');
  dockHost.setAttribute('data-testid', 'ag-prism-dock-host');
  dockHost.setAttribute('data-dock-open', '1');
  dockHost.setAttribute('data-dock-layout', 'pinned');
  dockHost.getBoundingClientRect = () => ({ left: 1020, right: 1440, width: 420, height: 800 });
  doc.body.appendChild(dockHost);

  const drawer = doc.createElement('aside');
  drawer.hidden = false;
  doc.body.appendChild(drawer);
  const mk = (d, t, c) => { const n = d.createElement(t); if (c) n.className = c; return n; };
  const ctl = cmExtras.attachDrawerResizeAndDock(doc, win, drawer, mk);

  assert.equal(drawer.style.right, '432px', 'Floating Copilot drawer must yield 12px left of pinned 420px Prism Dock');
  assert.equal(drawer.getAttribute('data-prism-dock-yield'), '1');
  assert.equal(doc.body.style.marginRight || '', '', 'Must not add body marginRight when Prism Dock is pinned');

  // Docked Copilot drawer alongside pinned Prism Dock sits flush at 420px without shifting pinned Prism Dock
  ctl.toggleDocked();
  assert.equal(drawer.style.right, '420px', 'Docked Copilot drawer must sit flush left of pinned 420px Prism Dock');
  assert.equal(doc.body.style.marginRight || '', '', 'Docked Copilot drawer must not push pinned Prism Dock via body.marginRight');

  // Narrow viewport + overlay Prism Dock: opening Copilot drawer cleanly closes overlay Prism Dock
  win.innerWidth = 820;
  dockHost.setAttribute('data-dock-layout', 'overlay');
  ctl.syncVisibility({ opening: true });
  assert.equal(dockCloseCalls, 1, 'Opening Copilot drawer on narrow viewport must cleanly dismiss overlay Prism Dock');
  assert.equal(drawer.style.right, '', 'After Prism Dock closes, Copilot drawer must return to right edge');
  assert.equal(drawer.getAttribute('data-prism-dock-yield'), null);
  ctl.cleanup();

  // 2) Prism Dock AI tab mounts Custom Models card (with live badge) & search metadata
  cmSettingsUi.onStateUpdated({
    activeModelId: 'm1',
    providers: [{ id: 'p1', name: 'Relay' }],
    models: [{ id: 'm1', displayName: 'Claude Opus', enabled: true }, { id: 'm2', displayName: 'GPT', enabled: false }],
  });
  const dockSlot = doc.createElement('div');
  dockSlot.setAttribute('data-testid', 'prism-dock-cm-slot');
  const mountedCard = cmSettingsUi.mountInDock(dockSlot, { doc, lang: 'en' });
  assert.ok(mountedCard, 'mountInDock must mount native dock-card into Prism Dock AI tab slot');
  assert.equal(mountedCard.getAttribute('data-ag-owned'), '1', 'Mounted card must carry data-ag-owned=1 fast-path attr');
  assert.equal(mountedCard.querySelector('[data-testid="prism-dock-cm-badge"]')?.textContent, '1/2 on');
  const searchItems = dockAiMod.getSearchItems({ state: { lang: 'en', config: {} }, t: (k) => k });
  assert.ok(searchItems.some((it) => it.id === 'ai-custom-models' && it.fieldId === 'customModels'), 'Prism Dock AI search must index Custom Models card');

  // 3) Zero capture-click & Escape trap in Prism Dock overlay mode when interacting with Custom Models modal/drawer
  const dockShell = dockShellMod.createDockShell({ window: win, document: doc });
  dockShell.open();
  assert.equal(dockShell.getState().open, true);
  const cmModal = doc.createElement('div');
  cmModal.setAttribute('data-testid', 'prism-custom-models-modal');
  cmModal.setAttribute('data-ag-prism-cm-owned', '1');
  const cmBtn = doc.createElement('button');
  cmBtn.setAttribute('data-ag-prism-cm-owned', '1');
  cmModal.appendChild(cmBtn);
  doc.body.appendChild(cmModal);

  let prevented = false, stopped = false;
  const clickEv = {
    target: cmBtn,
    composedPath: () => [cmBtn, cmModal, doc.body],
    preventDefault: () => { prevented = true; },
    stopPropagation: () => { stopped = true; },
    stopImmediatePropagation: () => { stopped = true; },
  };
  for (const fn of [...(docListeners.get('pointerdown') || [])]) fn(clickEv);
  for (const fn of [...(docListeners.get('click') || [])]) fn(clickEv);
  assert.equal(prevented, false, 'Prism Dock overlay must NEVER preventDefault on Custom Models modal/drawer clicks');
  assert.equal(stopped, false, 'Prism Dock overlay must NEVER swallow Custom Models clicks via stopImmediatePropagation');
  assert.equal(dockShell.getState().open, true, 'Interacting with Custom Models modal must keep Prism Dock open');

  let escPrevented = false;
  for (const fn of [...(winListeners.get('keydown') || [])]) fn({ key: 'Escape', code: 'Escape', preventDefault: () => { escPrevented = true; } });
  assert.equal(escPrevented, false, 'Prism Dock must yield Escape key while Custom Models modal is open');
  assert.equal(dockShell.getState().open, true, 'Escape with Custom Models modal open must not close Prism Dock underneath');
  dockShell.destroy();
  cmSettingsUi.destroy();

  // 4) Antigravity v2.38/v2.39 composer footer discovery prefers visible .agy-composer-footer & skips subagent/side panels
  const subagentWrap = doc.createElement('div');
  subagentWrap.setAttribute('data-testid', 'subagent-tab-conversation');
  const subFooter = doc.createElement('div');
  subFooter.className = 'agy-composer-footer';
  subagentWrap.appendChild(subFooter);
  const hiddenMainFooter = doc.createElement('div');
  hiddenMainFooter.className = 'agy-composer-footer';
  hiddenMainFooter.hidden = true;
  const liveMainFooter = doc.createElement('div');
  liveMainFooter.className = 'agy-composer-footer';
  const legacyFooter = doc.createElement('div');
  legacyFooter.setAttribute('data-testid', 'composer-footer');
  doc.body.appendChild(subagentWrap);
  doc.body.appendChild(hiddenMainFooter);
  doc.body.appendChild(legacyFooter);
  doc.body.appendChild(liveMainFooter);

  assert.equal(cmExtras.findHostComposerFooter(doc), liveMainFooter, 'Must pick visible main .agy-composer-footer on Antigravity v2.38/v2.39 and skip hidden/subagent footers');
});

test('Frontend audit regressions [OPT-6, OPT-7, OPT-8, OPT-10]: Escape isolation, immediate scheduleDomSync preempt & destroy cleanup, v2.39 injectIntoHostComposer, and openModal catch guard', async () => {
  const vm = await import('node:vm');
  const ctxBridge = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'));
  const dockShellMod = require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-shell.js'));

  const makeEl = (tag, docRef) => {
    const attrs = new Map();
    const listeners = new Map();
    const cls = new Set();
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      ownerDocument: docRef,
      parentElement: null,
      parentNode: null,
      children: [],
      hidden: false,
      textContent: '',
      value: '',
      style: {
        setProperty(k, v) { el.style[k] = String(v); },
        removeProperty(k) { delete el.style[k]; },
        getPropertyValue(k) { return el.style[k] || ''; },
      },
      classList: {
        add(...cs) { cs.forEach((c) => cls.add(c)); },
        remove(...cs) { cs.forEach((c) => cls.delete(c)); },
        toggle(c, on) { const v = on === undefined ? !cls.has(c) : Boolean(on); if (v) cls.add(c); else cls.delete(c); return v; },
        contains(c) { return cls.has(c); },
      },
      get className() { return [...cls].join(' '); },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      hasAttribute(k) { return attrs.has(k); },
      appendChild(c) {
        if (c.parentNode) c.remove?.();
        c.parentElement = el;
        c.parentNode = el;
        el.children.push(c);
        return c;
      },
      replaceChildren(...nodes) {
        el.children.forEach((c) => { c.parentElement = null; c.parentNode = null; });
        el.children = [];
        for (const n of nodes) if (n) el.appendChild(n);
      },
      remove() {
        if (el.parentNode) {
          el.parentNode.children = el.parentNode.children.filter((x) => x !== el);
          el.parentNode = null;
          el.parentElement = null;
        }
      },
      contains(target) {
        for (let cur = target; cur; cur = cur.parentNode) if (cur === el) return true;
        return false;
      },
      matches(sel) {
        for (const part of String(sel || '').split(',').map((s) => s.trim()).filter(Boolean)) {
          const segs = part.split(/\s+/);
          if (segs.length > 1) {
            const tail = segs[segs.length - 1];
            const anc = segs.slice(0, -1).join(' ');
            if (el.matches(tail) && el.parentNode?.closest?.(anc)) return true;
            continue;
          }
          const mAttr = /^([a-z0-9_-]*)\[([^=\]]+)(?:="([^"]*)")?\]$/i.exec(part);
          if (mAttr) {
            const tagOk = !mAttr[1] || el.tagName === mAttr[1].toUpperCase();
            const attrOk = mAttr[3] === undefined ? el.hasAttribute(mAttr[2]) : el.getAttribute(mAttr[2]) === mAttr[3];
            if (tagOk && attrOk) return true;
          } else if (part.startsWith('.') && cls.has(part.slice(1))) {
            return true;
          } else if (/^[a-z]+$/i.test(part) && el.tagName === part.toUpperCase()) {
            return true;
          }
        }
        return false;
      },
      closest(sel) {
        for (let cur = el; cur; cur = cur.parentNode) if (cur.matches?.(sel)) return cur;
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.matches?.(sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      click() { el.clicked = (el.clicked || 0) + 1; for (const fn of [...(listeners.get('click') || [])]) fn({ target: el, preventDefault() {}, stopPropagation() {} }); },
      focus() { docRef.activeElement = el; },
      blur() { if (docRef.activeElement === el) docRef.activeElement = null; },
      dispatchEvent() { return true; },
      attachShadow() {
        const sr = makeEl('shadow-root', docRef);
        sr.host = el;
        el.shadowRoot = sr;
        return sr;
      },
    };
    return el;
  };

  // [OPT-6 & OPT-7] Load full client bundle in VM sandbox with deterministic timers, rAF & MutationObserver
  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    activeElement: null,
    createElement: (t) => makeEl(t, doc),
    createElementNS: (_ns, t) => makeEl(t, doc),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || '') }),
    getElementById: (id) => {
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.id === id) return c;
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (docListeners.has(type)) docListeners.set(type, docListeners.get(type).filter((f) => f !== fn)); },
    querySelector: (s) => doc.documentElement.querySelector(s),
    querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
  };
  doc.documentElement = makeEl('html', doc);
  doc.documentElement.setAttribute('data-ag-cs-lang', 'en');
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  let nextTimerId = 1, nextRafId = 1;
  const activeTimers = new Map(), activeRafs = new Map();
  const clearedTimers = [], cancelledRafs = [];
  let moCallback = null;

  const sandbox = {
    document: doc,
    navigator: { language: 'en' },
    console,
    Date,
    setTimeout(fn, ms) { const id = nextTimerId++; activeTimers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { if (activeTimers.delete(id)) clearedTimers.push(id); },
    requestAnimationFrame(fn) { const id = nextRafId++; activeRafs.set(id, fn); return id; },
    cancelAnimationFrame(id) { if (activeRafs.delete(id)) cancelledRafs.push(id); },
    MutationObserver: class MockMO {
      constructor(cb) { moCallback = cb; }
      observe() {}
      disconnect() {}
    },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (winListeners.has(type)) winListeners.set(type, winListeners.get(type).filter((f) => f !== fn)); },
    __agPrismCustomModelsDisableAutoBoot: true,
    __agPrismCustomModelsCall: (raw) => {
      const req = JSON.parse(raw);
      if (req.action === 'get-state') {
        sandbox.__agPrismCustomModelsResolve?.(req.id, {
          ok: true,
          activeModelId: 'cm-1',
          providers: [{ id: 'p1', name: 'Relay' }],
          models: [{ id: 'cm-1', displayName: 'Claude Opus', brand: 'claude', enabled: true }],
        });
      } else {
        sandbox.__agPrismCustomModelsResolve?.(req.id, { ok: true, skills: [], workspaceRoot: '' });
      }
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const vmCtx = vm.createContext(sandbox);
  for (const rel of [
    'vendor/custom-models/custom-models-context-bridge.js',
    'vendor/custom-models/custom-models-composer-extras.js',
    'vendor/custom-models/custom-models-ui-kit.js',
    'vendor/custom-models/custom-models-ux-pro.js',
    'vendor/custom-models/custom-models-settings-ui.js',
    'vendor/custom-models/custom-models-client.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), vmCtx, { filename: rel });
  }

  const ctl = sandbox.__agPrismCustomModelsFactory({ window: sandbox, document: doc });
  // Flush initial boot rAF so lastDomSyncAt is recent (forces MO sync to arm a delayed timer)
  for (const [id, fn] of [...activeRafs.entries()]) { activeRafs.delete(id); fn(); }

  // [OPT-7] Trigger low-priority MutationObserver -> arms delayed timer (>0ms)
  moCallback?.([{ type: 'childList', target: doc.body, addedNodes: [doc.createElement('div')], removedNodes: [] }]);
  assert.ok(activeTimers.size >= 1, '[OPT-7] Low-priority MO must arm a delayed DOM sync timer');
  const pendingDelayTimerId = [...activeTimers.keys()][activeTimers.size - 1];

  // Now call applyState -> scheduleDomSync(true) must cancel the delayed timer and schedule rAF immediately
  ctl.applyState({
    activeModelId: 'cm-1',
    providers: [{ id: 'p1', name: 'Relay' }],
    models: [{ id: 'cm-1', displayName: 'Claude Opus', brand: 'claude', enabled: true }],
  });
  assert.ok(clearedTimers.includes(pendingDelayTimerId), '[OPT-7] scheduleDomSync(true) must cancel pending delayed MO timer instead of being dropped');
  assert.ok(activeRafs.size >= 1, '[OPT-7] scheduleDomSync(true) must immediately arm rAF sync');
  for (const [id, fn] of [...activeRafs.entries()]) { activeRafs.delete(id); fn(); }

  // [OPT-6] Open BOTH Prism Dock and Copilot Drawer, then bubble Escape from document -> window
  const dockShell = dockShellMod.createDockShell({ window: sandbox, document: doc });
  dockShell.open();
  ctl.openDrawer('cm-1');
  assert.equal(dockShell.getState().open, true);
  assert.equal(ctl.getDebugState().drawerOpen, true);

  const dispatchEsc = () => {
    let stopped = false, prevented = false;
    const ev = { key: 'Escape', code: 'Escape', stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } };
    for (const fn of [...(docListeners.get('keydown') || [])]) fn(ev);
    if (!stopped) for (const fn of [...(winListeners.get('keydown') || [])]) fn(ev);
    return { stopped, prevented };
  };

  const esc1 = dispatchEsc();
  assert.equal(esc1.stopped, true, '[OPT-6] Copilot Drawer Escape must stopPropagation so Prism Dock does not close simultaneously');
  assert.equal(esc1.prevented, true);
  assert.equal(ctl.getDebugState().drawerOpen, false, 'First Escape must hide Copilot Drawer');
  assert.equal(dockShell.getState().open, true, '[OPT-6] Prism Dock must remain open when Escape closes Copilot Drawer');

  const esc2 = dispatchEsc();
  assert.equal(esc2.stopped, false, 'When Copilot Drawer is closed, Escape must bubble cleanly to Prism Dock');
  assert.equal(dockShell.getState().open, false, 'Second Escape must close Prism Dock');
  dockShell.destroy();

  // [OPT-7] destroy() must cancel pending domSyncRaf so no stale rAF leaks
  ctl.sync();
  const pendingRafIds = [...activeRafs.keys()];
  assert.ok(pendingRafIds.length >= 1, 'sync() should schedule a rAF');
  ctl.destroy();
  assert.ok(pendingRafIds.some((id) => cancelledRafs.includes(id)), '[OPT-7] destroy() must cancel pending domSyncRaf');

  // [OPT-8] injectIntoHostComposer finds Antigravity v2.38/v2.39 input-send-button in agent-input-box and appends non-Lexical contenteditable
  const box = doc.createElement('div');
  box.setAttribute('data-testid', 'agent-input-box');
  const ed = doc.createElement('div');
  ed.setAttribute('contenteditable', 'true');
  ed.textContent = 'Existing draft';
  const sendBtn = doc.createElement('button');
  sendBtn.setAttribute('data-testid', 'input-send-button');
  box.appendChild(ed);
  box.appendChild(sendBtn);
  doc.body.appendChild(box);

  const injected = ctxBridge.injectIntoHostComposer(doc, { Event: class MockEv { constructor(t) { this.type = t; } } }, 'Follow-up patch', true);
  assert.equal(injected, true);
  assert.equal(ed.textContent, 'Existing draft\n\nFollow-up patch', '[OPT-8] Non-Lexical contenteditable fallback must append rather than overwrite existing text');
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(sendBtn.clicked, 1, '[OPT-8] autoSubmit must locate and click Antigravity v2.38/v2.39 [data-testid="input-send-button"] inside [data-testid="agent-input-box"]');

  // [OPT-10] openModal catches ensure-modal-ui bridge rejections without emitting unhandledRejection
  let unhandledCount = 0;
  const onUnhandled = () => { unhandledCount += 1; };
  process.on('unhandledRejection', onUnhandled);
  try {
    const uiSandbox = {
      document: doc,
      navigator: { language: 'en' },
      __agPrismCustomModelsBridge: { call: () => Promise.reject(new Error('bridge_offline')) },
    };
    uiSandbox.window = uiSandbox;
    uiSandbox.globalThis = uiSandbox;
    vm.runInContext(
      fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'), 'utf8'),
      vm.createContext(uiSandbox),
      { filename: 'custom-models-settings-ui.js' }
    );
    uiSandbox.__agPrismCustomModelsSettingsUi.openModal({ document: doc });
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(unhandledCount, 0, '[OPT-10] Failed ensure-modal-ui bridge call must not cause unhandled promise rejection');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('Frontend [A5] persistent vault hydration across Antigravity ephemeral port restarts: debounced save-vault, non-clobbering merge, empty-save guard, and dispose cleanup', async () => {
  const vm = await import('node:vm');
  const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));

  const makeStorage = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
      removeItem: (k) => { map.delete(k); },
      _map: map,
    };
  };

  // 1) Port A session: saves a thread + archive (with base64 image + secret) -> debounced save-vault persists sanitized payload to daemon
  let diskSnapshot = { threads: {}, archives: [] };
  let saveCalls = 0, loadCalls = 0;
  const mockBridge = {
    isOnline: () => true,
    call: async (action, payload) => {
      if (action === 'save-vault') {
        saveCalls += 1;
        diskSnapshot = JSON.parse(JSON.stringify(payload));
        return { ok: true };
      }
      if (action === 'load-vault') {
        loadCalls += 1;
        return { ok: true, threads: JSON.parse(JSON.stringify(diskSnapshot.threads)), archives: JSON.parse(JSON.stringify(diskSnapshot.archives)) };
      }
      return { ok: true };
    },
  };

  const portAStorage = makeStorage();
  const vaultA = cmExtras.createSessionVault({ localStorage: portAStorage }, mockBridge);
  vaultA.save('cas-old', [
    { role: 'user', content: 'Check key sk-secret1234567890abcdef', images: [{ name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' }] },
    { role: 'assistant', modelLabel: 'Claude Opus', content: 'Audit done', error: true, errorText: 'HTTP 503' },
  ]);
  vaultA.archiveAndNew('cas-arch', [
    { role: 'user', content: 'Earlier archived review' },
    { role: 'assistant', modelLabel: 'Grok', content: 'Archived summary' },
  ]);
  vaultA.save('global', [
    { role: 'user', content: 'Global note' },
    { role: 'assistant', content: 'Global reply' },
  ]);
  // Debounce coalesces all 3 mutations into a single save-vault call after ~600ms
  assert.equal(saveCalls, 0, 'save-vault must be debounced rather than firing synchronously on every mutation');
  await new Promise((r) => setTimeout(r, 680));
  assert.equal(saveCalls, 1, 'Multiple rapid vault writes must coalesce into 1 debounced save-vault RPC');
  assert.equal(diskSnapshot.threads['cas-old'].length, 2);
  assert.equal(diskSnapshot.threads['cas-old'][0].images, undefined, 'save-vault must strip base64 images');
  assert.equal(diskSnapshot.threads['cas-old'][0].content.includes('sk-secret1234567890abcdef'), false, 'save-vault must redact API keys');
  assert.equal(diskSnapshot.archives.length, 1);
  vaultA.dispose();

  // 2) Simulated Antigravity 2.39/2.40 restart on brand-new ephemeral localhost port (completely empty localStorage!)
  const portBStorage = makeStorage();
  const vaultB = cmExtras.createSessionVault({ localStorage: portBStorage }, mockBridge);
  assert.deepEqual(vaultB.load('cas-old'), [], 'Fresh port origin starts with empty localStorage');

  // Create a brand-new in-memory thread on Port B BEFORE hydration completes; also simulate empty no-op save on 'global'
  vaultB.save('cas-live', [{ role: 'user', content: 'Brand new prompt on Port B' }]);
  vaultB.save('global', []); // no-op empty save must NOT block hydrating 'global' from daemon!

  let hydratedCbCount = 0;
  const changed = await vaultB.hydrateFromDaemon(() => { hydratedCbCount += 1; });
  assert.equal(changed, true, 'hydrateFromDaemon must merge restored threads and archives');
  assert.equal(hydratedCbCount, 1, 'onHydrated callback must fire when daemon restores history');
  assert.equal(loadCalls, 1);
  assert.equal(vaultB.load('cas-old').length, 2, 'Old thread from Port A must be restored on Port B');
  assert.equal(vaultB.load('global').length, 2, 'No-op empty save must not block hydrating global thread');
  assert.equal(vaultB.load('cas-live')[0].content, 'Brand new prompt on Port B', 'Non-empty in-memory thread must NEVER be clobbered by hydration');
  assert.equal(vaultB.listHistory().length, 1, 'Archives from Port A must be restored on Port B');
  assert.ok(portBStorage.getItem('ag_prism_cm_threads_v2')?.includes('Audit done'), 'Hydrated threads must sync back into Port B localStorage');

  // Calling hydrateFromDaemon a second time is a no-op (only fetches load-vault once)
  const second = await vaultB.hydrateFromDaemon(() => { hydratedCbCount += 1; });
  assert.equal(second, false);
  assert.equal(loadCalls, 1, 'hydrateFromDaemon must not re-fetch load-vault once hydrated');

  // 3) dispose() cancels pending debounced save-vault timer cleanly
  const savesBeforeDispose = saveCalls;
  vaultB.save('cas-live', [{ role: 'user', content: 'Unsaved before teardown' }]);
  vaultB.dispose();
  await new Promise((r) => setTimeout(r, 680));
  assert.equal(saveCalls, savesBeforeDispose, 'dispose() must cancel pending debounced save-vault timer');

  // 4) Full custom-models-client.js startup hydration restores messages on fresh port origin & disposes vault on destroy()
  const makeEl = (tag, docRef) => {
    const attrs = new Map();
    const el = {
      nodeType: 1, tagName: String(tag).toUpperCase(), ownerDocument: docRef, parentElement: null, parentNode: null, children: [], hidden: false, textContent: '', value: '', style: {},
      setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; }, removeAttribute(k) { attrs.delete(k); }, hasAttribute(k) { return attrs.has(k); },
      appendChild(c) { c.parentElement = el; c.parentNode = el; el.children.push(c); return c; },
      replaceChildren(...ns) { el.children = []; for (const n of ns) if (n) el.appendChild(n); },
      remove() {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    };
    return el;
  };
  const doc = { createElement: (t) => makeEl(t, doc), createElementNS: (_n, t) => makeEl(t, doc), getElementById: () => null, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  doc.documentElement = makeEl('html', doc); doc.head = makeEl('head', doc); doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body);

  const clientPortStorage = makeStorage();
  let clientLoadVaultCalled = 0;
  const sandbox = {
    document: doc, navigator: { language: 'en' }, console, localStorage: clientPortStorage,
    setTimeout, clearTimeout, requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    addEventListener() {}, removeEventListener() {},
    __agPrismCustomModelsDisableAutoBoot: true,
    __agPrismCustomModelsCall: (raw) => {
      const req = JSON.parse(raw);
      if (req.action === 'load-vault') {
        clientLoadVaultCalled += 1;
        sandbox.__agPrismCustomModelsResolve?.(req.id, { ok: true, threads: { global: [{ role: 'user', content: 'Restored after restart' }] }, archives: [] });
      } else if (req.action === 'get-state') {
        sandbox.__agPrismCustomModelsResolve?.(req.id, { ok: true, activeModelId: 'm1', providers: [], models: [{ id: 'm1', displayName: 'Claude', enabled: true }] });
      } else {
        sandbox.__agPrismCustomModelsResolve?.(req.id, { ok: true });
      }
    },
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  const vmCtx = vm.createContext(sandbox);
  for (const rel of [
    'vendor/custom-models/custom-models-context-bridge.js',
    'vendor/custom-models/custom-models-composer-extras.js',
    'vendor/custom-models/custom-models-ui-kit.js',
    'vendor/custom-models/custom-models-ux-pro.js',
    'vendor/custom-models/custom-models-settings-ui.js',
    'vendor/custom-models/custom-models-client.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), vmCtx, { filename: rel });
  }
  const ctl = sandbox.__agPrismCustomModelsFactory({ window: sandbox, document: doc });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(clientLoadVaultCalled, 1, 'Client boot must call load-vault via daemon bridge');
  assert.ok(clientPortStorage.getItem('ag_prism_cm_threads_v2')?.includes('Restored after restart'), 'Client boot hydration must restore persisted thread into new port localStorage');
  ctl.destroy();
});

test('Frontend Round-14 [CAND-15, CAND-11, CAND-3, CAND-12, CAND-14]: modal I18N split, Dock AI badge connect order, vault tombstones/merge/unload-flush, detached drawer cleanup & composer fallback', async () => {
  const uiMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'));
  const modalMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-modal.js'));
  const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
  const dockTabAi = require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-tab-ai.js'));

  // 1) [CAND-15] + [OPT-13]: settings-ui keeps exact 8 card/ctx/test keys; lazy modal holds all 42 modal-only keys across 11 locales with 0 CJK in non-CJK locales
  const locales = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR'];
  const nonCjk = new Set(['en', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR']);
  const cjkRe = /[\u3400-\u9FFF\uF900-\uFAFF]/;
  const expectedUiKeys = ['cardDesc', 'cardTitle', 'countBadge', 'ctxOpen', 'ctxSel', 'effMax', 'openChat', 'openMgr'];
  assert.deepEqual(Object.keys(uiMod.DICT.en).sort(), expectedUiKeys, 'settings-ui DICT must keep only the 8 card/ctx/test keys');
  assert.equal(Object.keys(modalMod.MODAL_DICT.en).length, 42, 'lazy modal MODAL_DICT must hold all 42 modal-only keys');
  for (const loc of locales) {
    assert.deepEqual(Object.keys(uiMod.DICT[loc] || {}).sort(), expectedUiKeys, `Locale ${loc} settings-ui keys mismatch`);
    assert.equal(Object.keys(modalMod.MODAL_DICT[loc] || {}).length, 42, `Locale ${loc} modal keys mismatch`);
    for (const [k, v] of [...Object.entries(uiMod.DICT[loc]), ...Object.entries(modalMod.MODAL_DICT[loc])]) {
      assert.ok(String(v).trim().length > 0, `Empty I18N value for ${loc}.${k}`);
      if (nonCjk.has(loc)) assert.equal(cjkRe.test(v), false, `CJK leaked into ${loc}.${k}: ${v}`);
    }
  }
  const ch31 = cdp.findChannel('customModels');
  const ch31Bundle = ch31.build(cdp.DEFAULT_CONFIG, { noDiskCache: true });
  assert.ok(Buffer.byteLength(ch31Bundle, 'utf8') <= 114200, `Ch31 startup bundle should reflect [CAND-15] reclaim (got ${Buffer.byteLength(ch31Bundle, 'utf8')} B)`);

  // Helper MiniDOM with live isConnected getter and selector queries
  const makeMiniDom = (lang = 'en') => {
    const makeEl = (tag, docRef) => {
      const attrs = new Map(), listeners = new Map();
      const cls = new Set();
      const el = {
        nodeType: 1, tagName: String(tag).toUpperCase(), ownerDocument: docRef, parentElement: null, parentNode: null,
        children: [], hidden: false, textContent: '', value: '', style: {},
        get isConnected() { let cur = el; while (cur) { if (cur === docRef.documentElement) return true; cur = cur.parentElement; } return false; },
        get className() { return [...cls].join(' '); },
        set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
        classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, f) => (f === undefined ? (cls.has(c) ? (cls.delete(c), false) : (cls.add(c), true)) : (f ? (cls.add(c), true) : (cls.delete(c), false))) },
        setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'class') el.className = v; if (k === 'id') el.id = String(v); },
        getAttribute(k) { return k === 'class' ? el.className : (attrs.has(k) ? attrs.get(k) : null); },
        removeAttribute(k) { attrs.delete(k); },
        hasAttribute(k) { return attrs.has(k); },
        appendChild(c) { if (!c) return c; if (c.parentElement) c.parentElement.children = c.parentElement.children.filter((x) => x !== c); c.parentElement = el; c.parentNode = el; el.children.push(c); return c; },
        replaceChildren(...ns) { el.children.forEach((c) => { c.parentElement = c.parentNode = null; }); el.children = []; for (const n of ns) if (n) el.appendChild(n); },
        remove() { if (el.parentElement) { el.parentElement.children = el.parentElement.children.filter((x) => x !== el); el.parentElement = el.parentNode = null; } },
        addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
        removeEventListener(t, fn) { if (listeners.has(t)) listeners.set(t, listeners.get(t).filter((f) => f !== fn)); },
        matches(sel) {
          return String(sel || '').split(',').some((part) => {
            const s = part.trim();
            if (!s) return false;
            const mA = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(s);
            if (mA) return mA[2] === undefined ? attrs.has(mA[1]) : attrs.get(mA[1]) === mA[2];
            if (s.startsWith('.')) return cls.has(s.slice(1));
            if (s.startsWith('#')) return el.id === s.slice(1);
            return el.tagName.toLowerCase() === s.toLowerCase();
          });
        },
        closest(sel) { let cur = el; while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentElement; } return null; },
        querySelectorAll(sel) {
          const out = [];
          const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } };
          walk(el);
          return out;
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        contains(target) { let cur = target; while (cur) { if (cur === el) return true; cur = cur.parentElement; } return false; },
      };
      return el;
    };
    const doc = {
      createElement: (t) => makeEl(t, doc), createElementNS: (_n, t) => makeEl(t, doc),
      getElementById: (id) => doc.documentElement.querySelector(`#${id}`),
      addEventListener() {}, removeEventListener() {},
      querySelector: (s) => doc.documentElement.querySelector(s),
      querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
    };
    doc.documentElement = makeEl('html', doc); doc.documentElement.setAttribute('data-ag-cs-lang', lang);
    doc.head = makeEl('head', doc); doc.body = makeEl('body', doc);
    doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body);
    return doc;
  };

  // Verify openModal merges DICT (effMax) + MODAL_DICT (modalTitle, effXhigh, etc.) cleanly
  const modalDoc = makeMiniDom('en');
  uiMod._registerModalImpl(modalMod);
  uiMod.openModal({
    document: modalDoc,
    state: {
      activeModelId: 'm1',
      providers: [{ id: 'p1', name: 'Relay', protocol: 'openai-completions', baseUrl: 'https://api.example.com/v1', models: [{ id: 'm1', modelId: 'gpt-5', displayName: 'GPT-5', reasoningEffort: 'max', enabled: true }] }],
      models: [{ id: 'm1', providerId: 'p1', modelId: 'gpt-5', displayName: 'GPT-5', reasoningEffort: 'max', enabled: true }],
    },
  });
  const modalEl = modalDoc.querySelector('[data-testid="prism-custom-models-modal"]');
  assert.ok(modalEl, 'Lazy modal must open with split MODAL_DICT');
  const collectText = (n) => [n?.textContent || '', ...(n?.children || []).map(collectText)].join(' ');
  const modalText = collectText(modalEl);
  assert.ok(modalText.includes('Providers & Models'), 'Modal title must resolve from MODAL_DICT');
  assert.ok(modalText.includes('Think: Max') && modalText.includes('Think: XHigh'), 'Modal effort options must merge DICT.effMax + MODAL_DICT.effXhigh');
  uiMod.closeModal();

  // 2) [CAND-11]: dock-tab-ai mounts cmSlot AFTER ct.appendChild so badge renders immediately & stays live; detached mount also writes initial badge
  const prevGlobalCmUi = globalThis.__agPrismCustomModelsSettingsUi;
  try {
    globalThis.__agPrismCustomModelsSettingsUi = uiMod;
    uiMod.onStateUpdated({
      activeModelId: 'm1',
      providers: [{ id: 'p1', name: 'Relay' }],
      models: [{ id: 'm1', displayName: 'Claude', enabled: true }, { id: 'm2', displayName: 'GPT', enabled: false }],
    });
    const dockDoc = makeMiniDom('en');
    const ct = dockDoc.createElement('div');
    dockDoc.body.appendChild(ct);
    const fakeUiKit = {
      clr: (n) => n.replaceChildren(),
      mk: (d, tg, props = {}, kids = []) => {
        const el = d.createElement(tg);
        for (const [k, v] of Object.entries(props || {})) {
          if (k === 'class') el.className = v;
          else if (k === 'text') el.textContent = String(v);
          else if (!k.startsWith('on')) el.setAttribute(k, v);
        }
        for (const c of kids || []) if (c) el.appendChild(c);
        return el;
      },
      segmentRow: (ux) => ux.doc.createElement('div'),
      toggleRow: (ux) => ux.doc.createElement('div'),
    };
    dockTabAi.render(ct, {
      doc: dockDoc,
      win: globalThis,
      uiKit: fakeUiKit,
      bridges: { tx: (_x, k) => k, gCfg: () => ({ language: 'en' }), callD: async () => ({ ok: false }) },
      state: { lang: 'en', config: { language: 'en' } },
    });
    const badgeEl = ct.querySelector('[data-testid="prism-dock-cm-badge"]');
    assert.equal(badgeEl?.textContent, '1/2 on', 'Dock AI tab render must populate prism-dock-cm-badge immediately (post-attach)');
    uiMod.onStateUpdated({
      activeModelId: 'm1',
      providers: [{ id: 'p1', name: 'Relay' }],
      models: [{ id: 'm1', displayName: 'Claude', enabled: true }, { id: 'm2', displayName: 'GPT', enabled: true }],
    });
    assert.equal(badgeEl?.textContent, '2/2 on', 'Live badge updater must stay attached (not pruned during initial render)');

    const detachedSlot = dockDoc.createElement('div');
    assert.equal(detachedSlot.isConnected, false);
    const detachedCard = uiMod.mountInDock(detachedSlot, { doc: dockDoc, lang: 'en' });
    assert.equal(detachedCard.querySelector('[data-testid="prism-dock-cm-badge"]')?.textContent, '2/2 on', 'Defensive initial mount on detached slot must still write badge text');
  } finally {
    globalThis.__agPrismCustomModelsSettingsUi = prevGlobalCmUi;
  }

  // 3) [CAND-3] & [CAND-12]: vault tombstones, retry on failure, fresh-port pre-hydrate merge, same-port no-dup, pagehide/beforeunload flush & dispose({flush:true})
  const makeStorage = () => {
    const map = new Map();
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };
  const makeMockWin = (storage) => {
    const ls = new Map();
    return {
      localStorage: storage,
      _listeners: ls,
      addEventListener(t, fn) { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
      removeEventListener(t, fn) { if (ls.has(t)) ls.set(t, ls.get(t).filter((f) => f !== fn)); },
      dispatchEvent(ev) { for (const fn of [...(ls.get(ev.type) || [])]) fn(ev); },
    };
  };

  const savedPayloads = [];
  let nextSaveOk = true;
  let daemonVault = { threads: {}, archives: [] };
  const tombBridge = {
    isOnline: () => true,
    call: async (action, payload) => {
      if (action === 'save-vault') {
        savedPayloads.push(JSON.parse(JSON.stringify(payload)));
        return { ok: nextSaveOk };
      }
      if (action === 'load-vault') return { ok: true, threads: JSON.parse(JSON.stringify(daemonVault.threads)), archives: JSON.parse(JSON.stringify(daemonVault.archives)) };
      return { ok: true };
    },
  };

  const win1 = makeMockWin(makeStorage());
  const v1 = cmExtras.createSessionVault(win1, tombBridge);
  assert.equal((win1._listeners.get('pagehide') || []).length, 1, 'Vault must register pagehide flush listener');
  assert.equal((win1._listeners.get('beforeunload') || []).length, 1, 'Vault must register beforeunload flush listener');

  v1.save('t1', [{ role: 'user', content: 'Drop me' }]);
  const { archivedId } = v1.archiveAndNew('t2', [{ role: 'user', content: 'Archive me' }]);
  v1.clear('t1');
  v1.deleteHistory(archivedId);
  // Simulate transient save failure -> tombstones must be retained and retried
  nextSaveOk = false;
  win1.dispatchEvent({ type: 'pagehide' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(savedPayloads.length, 1, 'pagehide must synchronously flush pending save-vault');
  assert.deepEqual(savedPayloads[0].deletedThreads.sort(), ['t1', 't2']);
  assert.deepEqual(savedPayloads[0].deletedArchives, [archivedId]);

  // Retry succeeds via beforeunload -> tombstones cleared on subsequent saves
  nextSaveOk = true;
  win1.dispatchEvent({ type: 'beforeunload' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(savedPayloads.length, 2, 'Failed save must stay dirty and retry on beforeunload');
  assert.deepEqual(savedPayloads[1].deletedThreads.sort(), ['t1', 't2']);
  assert.deepEqual(savedPayloads[1].deletedArchives, [archivedId]);

  v1.save('t3', [{ role: 'user', content: 'Fresh thread after tombstone ack' }]);
  v1.flushDaemonSave();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(savedPayloads.length, 3);
  assert.equal(savedPayloads[2].deletedThreads, undefined, 'Acknowledged deletedThreads must not resend');
  assert.equal(savedPayloads[2].deletedArchives, undefined, 'Acknowledged deletedArchives must not resend');

  v1.clearAllHistory();
  v1.dispose({ flush: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(savedPayloads.length, 4, 'dispose({ flush: true }) must flush pending save-vault');
  assert.equal(savedPayloads[3].clearArchives, true, 'clearAllHistory must send clearArchives tombstone');
  assert.equal((win1._listeners.get('pagehide') || []).length, 0, 'dispose must remove pagehide listener');
  assert.equal((win1._listeners.get('beforeunload') || []).length, 0, 'dispose must remove beforeunload listener');

  // Pre-hydrate merge on fresh port vs cleared thread vs same-port reload
  daemonVault = {
    threads: {
      'cas-merge': [{ role: 'user', content: 'Old Q' }, { role: 'assistant', content: 'Old A' }],
      'cas-cleared': [{ role: 'user', content: 'Should stay deleted' }],
      'cas-same': [{ role: 'user', content: 'Local Q' }, { role: 'assistant', content: 'Local A' }],
    },
    archives: [],
  };
  const winFresh = makeMockWin(makeStorage());
  const vFresh = cmExtras.createSessionVault(winFresh, tombBridge);
  vFresh.save('cas-merge', [{ role: 'user', content: 'New follow-up before hydrate' }]);
  vFresh.clear('cas-cleared');
  const changedFresh = await vFresh.hydrateFromDaemon();
  assert.equal(changedFresh, true);
  assert.deepEqual(
    vFresh.load('cas-merge').map((m) => m.content),
    ['Old Q', 'Old A', 'New follow-up before hydrate'],
    'Fresh-port pre-hydrate messages must merge AFTER daemon history instead of clobbering it'
  );
  assert.deepEqual(vFresh.load('cas-cleared'), [], 'Explicitly cleared thread before hydration must NOT resurrect daemon history');
  const beforeMergeFlush = savedPayloads.length;
  vFresh.dispose({ flush: true });
  assert.equal(savedPayloads.length, beforeMergeFlush + 1, 'Pre-hydrate merge must schedule flush of merged transcript');
  assert.equal(savedPayloads[savedPayloads.length - 1].threads['cas-merge'].length, 3);

  // Same-port reload where localStorage already had cas-same at boot -> must NOT duplicate messages
  const sameStore = makeStorage();
  sameStore.setItem('ag_prism_cm_threads_v2', JSON.stringify({ 'cas-same': [{ role: 'user', content: 'Local Q' }, { role: 'assistant', content: 'Local A' }] }));
  const vSame = cmExtras.createSessionVault(makeMockWin(sameStore), tombBridge);
  await vSame.hydrateFromDaemon();
  assert.equal(vSame.load('cas-same').length, 2, 'Same-port reload must not duplicate threads already loaded from localStorage');
  vSame.dispose();

  // 4) [CAND-14] findHostComposerFooter .surface-composer-card fallback & side-panel exclusion
  const cardDoc = makeMiniDom('en');
  const dockWrap = cardDoc.createElement('div'); dockWrap.setAttribute('data-testid', 'ag-prism-dock-host');
  const dockCard = cardDoc.createElement('div'); dockCard.className = 'surface-composer-card';
  dockWrap.appendChild(dockCard); cardDoc.body.appendChild(dockWrap);
  assert.equal(cmExtras.findHostComposerFooter(cardDoc), null, '.surface-composer-card inside Prism Dock must be ignored');
  const mainCard = cardDoc.createElement('div'); mainCard.className = 'surface-composer-card';
  cardDoc.body.appendChild(mainCard);
  assert.equal(cmExtras.findHostComposerFooter(cardDoc), mainCard, 'findHostComposerFooter must fall back to main .surface-composer-card');

  // 5) Full client integration: [CAND-3] pre-hydrate merge with live dispatched task, [CAND-14] detached drawer cleanup, [CAND-12] destroy() flushes save-vault before bridge.dispose()
  const cDoc = makeMiniDom('en');
  const dockHostEl = cDoc.createElement('div'); dockHostEl.setAttribute('data-testid', 'ag-prism-dock-host'); dockHostEl.setAttribute('data-dock-open', '0');
  cDoc.body.appendChild(dockHostEl);
  const cWinListeners = new Map();
  let moActive = 0;
  class TrackedMO {
    constructor(cb) { this.cb = cb; this.connected = false; }
    observe() { if (!this.connected) { this.connected = true; moActive += 1; } }
    disconnect() { if (this.connected) { this.connected = false; moActive -= 1; } }
  }
  const cStorage = makeStorage();
  let resolveLoadVault = null;
  const cRpcCalls = [];
  const sandbox = {
    document: cDoc, navigator: { language: 'en' }, console, localStorage: cStorage, innerWidth: 1440,
    MutationObserver: TrackedMO,
    setTimeout, clearTimeout, requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    addEventListener(t, fn) { if (!cWinListeners.has(t)) cWinListeners.set(t, []); cWinListeners.get(t).push(fn); },
    removeEventListener(t, fn) { if (cWinListeners.has(t)) cWinListeners.set(t, cWinListeners.get(t).filter((f) => f !== fn)); },
    __agPrismCustomModelsDisableAutoBoot: true,
    __agPrismCustomModelsCall: (raw) => {
      const req = JSON.parse(raw);
      cRpcCalls.push(req);
      if (req.action === 'load-vault') {
        resolveLoadVault = () => sandbox.__agPrismCustomModelsResolve?.(req.id, {
          ok: true,
          threads: { global: [{ role: 'user', content: 'Prior restart turn' }, { role: 'assistant', content: 'Prior restart reply' }] },
          archives: [],
        });
      } else if (req.action === 'get-state') {
        sandbox.__agPrismCustomModelsResolve?.(req.id, { ok: true, activeModelId: 'm1', providers: [{ id: 'p1', name: 'Relay' }], models: [{ id: 'm1', displayName: 'Claude', enabled: true }] });
      } else {
        sandbox.__agPrismCustomModelsResolve?.(req.id, { ok: true });
      }
    },
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  const vmCtx = vm.createContext(sandbox);
  for (const rel of [
    'vendor/custom-models/custom-models-context-bridge.js',
    'vendor/custom-models/custom-models-composer-extras.js',
    'vendor/custom-models/custom-models-ui-kit.js',
    'vendor/custom-models/custom-models-ux-pro.js',
    'vendor/custom-models/custom-models-settings-ui.js',
    'vendor/custom-models/custom-models-client.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), vmCtx, { filename: rel });
  }
  const ctl = sandbox.__agPrismCustomModelsFactory({ window: sandbox, document: cDoc });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(resolveLoadVault, 'Client must issue load-vault on boot');

  // Start dispatched task BEFORE load-vault resolves -> then resolve load-vault -> must preserve prior restart turn
  ctl.onDispatchedTaskEvent({ type: 'start', taskId: 't-pre', promptPreview: 'Pre-hydrate task', modelLabel: 'Claude', autoOpen: false });
  resolveLoadVault();
  await new Promise((r) => setTimeout(r, 20));
  const storedAfterMerge = JSON.parse(cStorage.getItem('ag_prism_cm_threads_v2') || '{}');
  assert.equal(storedAfterMerge.global?.length, 4, 'Client pre-hydrate merge must keep both prior restart turns AND live dispatched task');
  assert.equal(storedAfterMerge.global[0].content, 'Prior restart turn');

  // [CAND-14] Detached drawer remount must clean up previous dockCtl (no listener / MO leak)
  ctl.openDrawer('m1');
  const firstDrawer = cDoc.querySelector('[data-testid="prism-custom-models-drawer"]');
  assert.ok(firstDrawer);
  assert.equal((cWinListeners.get('resize') || []).length, 1);
  assert.equal((cWinListeners.get('ag-prism-dock-layout') || []).length, 1);
  const moBeforeDetach = moActive;
  firstDrawer.remove(); // simulate host DOM re-render detaching drawer
  ctl.openDrawer('m1');
  assert.equal((cWinListeners.get('resize') || []).length, 1, 'Detached drawer remount must clean up previous resize listener');
  assert.equal((cWinListeners.get('ag-prism-dock-layout') || []).length, 1, 'Detached drawer remount must clean up previous ag-prism-dock-layout listener');
  assert.equal(moActive, moBeforeDetach, 'Detached drawer remount must disconnect previous dock MutationObserver');

  // [CAND-12] destroy() must flush pending debounced save-vault BEFORE bridge.dispose()
  ctl.onDispatchedTaskEvent({ type: 'done', taskId: 't-pre', content: 'Finished right before teardown' });
  const savesBeforeDestroy = cRpcCalls.filter((r) => r.action === 'save-vault').length;
  ctl.destroy();
  const savesAfterDestroy = cRpcCalls.filter((r) => r.action === 'save-vault');
  assert.equal(savesAfterDestroy.length, savesBeforeDestroy + 1, 'client.destroy() must flush pending save-vault before bridge.dispose()');
  assert.ok(JSON.stringify(savesAfterDestroy[savesAfterDestroy.length - 1].payload).includes('Finished right before teardown'));
  assert.equal((cWinListeners.get('resize') || []).length, 0);
  assert.equal((cWinListeners.get('pagehide') || []).length, 0);
});

test('Frontend Round-15 [OPT-1, OPT-5, OPT-7, OPT-12, OPT-13]: seeded RPC seq + retryable get-state/load-vault, >=26 slice(-0) guard, #ag-prism-settings-sec + Dock "/" guard, contextMenu headroom & Lexical trim, 11-locale modal polish & lightbox Escape cleanup', async () => {
  const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
  const modalMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-modal.js'));
  const uiMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'));
  const uiKitMod = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ui-kit.js'));
  const ctxZonesMod = require(path.join(ROOT, 'vendor', 'context-menu', 'context-menu-zones.js'));
  require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-i18n-cjk.js'));
  require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-i18n-latin.js'));
  require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-bridges.js'));
  require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-store.js'));
  require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-ui-kit.js'));
  require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-host-trigger.js'));
  const dockShellMod = require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-shell.js'));

  // 1) [OPT-1]: Seeded RPC seq (> 1, no id=1 remount collision) + bounded retry on offline & retryable:true for get-state / load-vault
  const seenIds = [];
  let stateAttempts = 0;
  const rpcWin = {};
  const br = cmExtras.createRpcBridge(rpcWin);
  // Start with binding offline, then attach binding after 60ms that returns retryable:true once before succeeding
  setTimeout(() => {
    rpcWin.__agPrismCustomModelsCall = (raw) => {
      const req = JSON.parse(raw);
      seenIds.push(req.id);
      if (req.action === 'get-state') {
        stateAttempts += 1;
        if (stateAttempts === 1) rpcWin.__agPrismCustomModelsResolve(req.id, { ok: false, retryable: true, error: 'host_unverified' });
        else rpcWin.__agPrismCustomModelsResolve(req.id, { ok: true, activeModelId: 'm1', providers: [], models: [{ id: 'm1', displayName: 'Claude', enabled: true }] });
      }
    };
  }, 60);
  const stateRes = await br.call('get-state', {});
  assert.equal(stateRes.ok, true, 'createRpcBridge must recover from transient offline + retryable:true get-state during hot-upgrade');
  assert.equal(stateAttempts, 2);
  assert.ok(seenIds[0] > 1000 && Number.isSafeInteger(seenIds[0]), `RPC seq must be seeded > 1 (got ${seenIds[0]})`);
  // Stale reply for id=1 from a destroyed prior controller must be ignored
  rpcWin.__agPrismCustomModelsResolve(1, { ok: true, models: [] });
  br.dispose();

  // 2) [OPT-5]: >=26 pre-hydrate messages must NOT trigger JS slice(-0) whole-thread duplication in vault or client
  const makeStorage = () => {
    const map = new Map();
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };
  const twentySixMsgs = Array.from({ length: 26 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Live-${i}` }));
  const vault26 = cmExtras.createSessionVault(
    { localStorage: makeStorage() },
    {
      isOnline: () => true,
      call: async (action) => (action === 'load-vault'
        ? { ok: true, threads: { 'cas-26': [{ role: 'user', content: 'Old-0' }, { role: 'assistant', content: 'Old-1' }] }, archives: [] }
        : { ok: true }),
    }
  );
  vault26.save('cas-26', twentySixMsgs.slice());
  await vault26.hydrateFromDaemon();
  assert.equal(vault26.load('cas-26').length, 26, 'Thread already at 26 messages must NOT prepend entire daemon history via slice(-0)');
  assert.equal(vault26.load('cas-26')[0].content, 'Live-0');
  vault26.dispose();

  // 3) [OPT-12]: contextMenu budget headroom >= 60 B & empty Lexical "\n" trims to hasText: false
  const ctxMenuCh = cdp.findChannel('contextMenu');
  const ctxMenuBytes = Buffer.byteLength(ctxMenuCh.build(cdp.DEFAULT_CONFIG, { noDiskCache: true }), 'utf8');
  assert.ok(ctxMenuCh.budgetBytes - ctxMenuBytes >= 60, `contextMenu should have >=60 B headroom after [OPT-12] (got ${ctxMenuCh.budgetBytes - ctxMenuBytes} B)`);

  const makeDom = () => {
    const makeEl = (tag, docRef) => {
      const attrs = new Map(), listeners = new Map(), cls = new Set();
      const el = {
        nodeType: 1, tagName: String(tag).toUpperCase(), ownerDocument: docRef, parentElement: null, parentNode: null,
        children: [], hidden: false, textContent: '', value: '', style: { setProperty() {}, removeProperty() {} },
        get isConnected() { let cur = el; while (cur) { if (cur === docRef.documentElement) return true; cur = cur.parentElement; } return false; },
        get className() { return [...cls].join(' '); },
        set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
        classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, f) => (f ? (cls.add(c), true) : (cls.delete(c), false)) },
        setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'class') el.className = v; if (k === 'id') el.id = String(v); },
        getAttribute(k) { return k === 'class' ? el.className : (attrs.has(k) ? attrs.get(k) : null); },
        removeAttribute(k) { attrs.delete(k); },
        hasAttribute(k) { return attrs.has(k); },
        appendChild(c) { if (!c) return c; if (c.parentElement) c.parentElement.children = c.parentElement.children.filter((x) => x !== c); c.parentElement = el; c.parentNode = el; el.children.push(c); return c; },
        replaceChildren(...ns) { el.children.forEach((c) => { c.parentElement = c.parentNode = null; }); el.children = []; for (const n of ns) if (n) el.appendChild(n); },
        remove() { if (el.parentElement) { el.parentElement.children = el.parentElement.children.filter((x) => x !== el); el.parentElement = el.parentNode = null; } },
        attachShadow() { const sr = makeEl('shadow-root', docRef); el.shadowRoot = sr; return sr; },
        addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
        removeEventListener(t, fn) { if (listeners.has(t)) listeners.set(t, listeners.get(t).filter((f) => f !== fn)); },
        matches(sel) {
          return String(sel || '').split(',').some((part) => {
            const s = part.trim();
            if (!s) return false;
            if (s.includes(' ')) {
              const segs = s.split(/\s+/);
              if (!el.matches(segs[segs.length - 1])) return false;
              let cur = el.parentElement;
              for (let i = segs.length - 2; i >= 0; i--) {
                while (cur && !cur.matches(segs[i])) cur = cur.parentElement;
                if (!cur) return false;
                cur = cur.parentElement;
              }
              return true;
            }
            const mA = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(s);
            if (mA) return mA[2] === undefined ? attrs.has(mA[1]) : attrs.get(mA[1]) === mA[2];
            if (s.startsWith('.')) return cls.has(s.slice(1));
            if (s.startsWith('#')) return el.id === s.slice(1);
            return el.tagName.toLowerCase() === s.toLowerCase();
          });
        },
        closest(sel) { let cur = el; while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentElement; } return null; },
        querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(el); return out; },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        contains(target) { let cur = target; while (cur) { if (cur === el) return true; cur = cur.parentElement; } return false; },
      };
      return el;
    };
    const docListeners = new Map();
    const doc = {
      _listeners: docListeners,
      createElement: (t) => makeEl(t, doc), createElementNS: (_n, t) => makeEl(t, doc), createTextNode: (t) => ({ nodeType: 3, textContent: String(t || '') }),
      getElementById: (id) => doc.documentElement.querySelector(`#${id}`),
      addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
      removeEventListener(t, fn) { if (docListeners.has(t)) docListeners.set(t, docListeners.get(t).filter((f) => f !== fn)); },
      querySelector: (s) => doc.documentElement.querySelector(s),
      querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
    };
    doc.documentElement = makeEl('html', doc); doc.documentElement.setAttribute('data-ag-cs-lang', 'de');
    doc.head = makeEl('head', doc); doc.body = makeEl('body', doc);
    doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body);
    return doc;
  };

  const lexDoc = makeDom();
  const compBox = lexDoc.createElement('div'); compBox.setAttribute('data-testid', 'agent-input-box');
  const lexCe = lexDoc.createElement('div'); lexCe.setAttribute('contenteditable', 'true');
  compBox.appendChild(lexCe); lexDoc.body.appendChild(compBox);
  const zComp = ctxZonesMod.detectContextZone(lexCe, '', { doc: lexDoc, draftDom: { readEditorPlainText: () => '\n  \n' } });
  assert.equal(zComp?.zone, 'composer');
  assert.equal(zComp?.hasText, false, 'Empty Lexical "\\n" paragraph must trim to hasText: false');

  // 4) [OPT-7]: Prism Dock '/' search shortcut yields when Ch31 modal/lightbox is open; #ag-prism-settings-sec is NOT skipped by scheduleDomSync(false)
  const dockDoc = makeDom();
  const winListeners = new Map();
  const dockWin = {
    document: dockDoc, innerWidth: 1440,
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    removeEventListener(t, fn) { if (winListeners.has(t)) winListeners.set(t, winListeners.get(t).filter((f) => f !== fn)); },
  };
  const dockShell = dockShellMod.createDockShell({ window: dockWin, document: dockDoc });
  dockShell.open();
  const cmModal = dockDoc.createElement('div'); cmModal.setAttribute('data-testid', 'prism-custom-models-modal');
  dockDoc.body.appendChild(cmModal);
  let slashPrevented = false;
  for (const fn of [...(winListeners.get('keydown') || [])]) fn({ key: '/', code: 'Slash', preventDefault: () => { slashPrevented = true; } });
  assert.equal(slashPrevented, false, 'Prism Dock "/" shortcut must yield when prism-custom-models-modal is open');
  dockShell.destroy();

  // Verify scheduleDomSync(false) mounts card into #ag-prism-settings-sec even when composer pill is already mounted and drawer is closed
  const syncDoc = makeDom();
  const footer = syncDoc.createElement('div'); footer.className = 'agy-composer-footer';
  syncDoc.body.appendChild(footer);
  let mutCb = null;
  class FakeMO { constructor(cb) { mutCb = cb; } observe() {} disconnect() {} }
  const syncSb = {
    document: syncDoc, navigator: { language: 'en' }, console, localStorage: makeStorage(), MutationObserver: FakeMO,
    setTimeout, clearTimeout, requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    addEventListener() {}, removeEventListener() {},
    __agPrismCustomModelsDisableAutoBoot: true,
    __agPrismCustomModelsCall: (raw) => {
      const req = JSON.parse(raw);
      syncSb.__agPrismCustomModelsResolve?.(req.id, req.action === 'get-state'
        ? { ok: true, activeModelId: 'm1', providers: [{ id: 'p1', name: 'Relay' }], models: [{ id: 'm1', displayName: 'Claude', enabled: true }] }
        : { ok: true, threads: {}, archives: [] });
    },
  };
  syncSb.window = syncSb; syncSb.globalThis = syncSb;
  const syncVm = vm.createContext(syncSb);
  for (const rel of [
    'vendor/custom-models/custom-models-context-bridge.js',
    'vendor/custom-models/custom-models-composer-extras.js',
    'vendor/custom-models/custom-models-ui-kit.js',
    'vendor/custom-models/custom-models-ux-pro.js',
    'vendor/custom-models/custom-models-settings-ui.js',
    'vendor/custom-models/custom-models-client.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), syncVm, { filename: rel });
  }
  const syncCtl = syncSb.__agPrismCustomModelsFactory({ window: syncSb, document: syncDoc });
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(syncDoc.querySelector('[data-testid="prism-custom-model-pill"]'), 'Composer pill must be mounted');
  const prismSec = syncDoc.createElement('section'); prismSec.id = 'ag-prism-settings-sec';
  syncDoc.body.appendChild(prismSec);
  mutCb?.([{ target: prismSec }]);
  await new Promise((r) => setTimeout(r, 220));
  assert.ok(prismSec.querySelector('[data-testid="prism-custom-models-settings-card"]'), 'scheduleDomSync(false) must mount card into #ag-prism-settings-sec');
  syncCtl.destroy();

  // 5) [OPT-13]: 11-locale distinct clearKey != delProvBtn in de/tr/vi, localized batch buttons, light-theme contrast CSS, & disconnected lightbox Escape self-cleanup
  for (const loc of ['de', 'tr', 'vi']) {
    assert.notEqual(modalMod.MODAL_DICT[loc].clearKey, modalMod.MODAL_DICT[loc].delProvBtn, `${loc} clearKey must differ from delProvBtn`);
  }
  assert.equal(modalMod.MODAL_DICT.de.addModelBtn, '+ Hinzufügen');
  assert.equal(modalMod.MODAL_DICT.de.onAll, 'Alle an');
  assert.ok(modalMod.MODAL_CSS.includes('html[data-ag-cs-theme="light"] .ag-cm-m-cnt'));
  assert.ok(uiKitMod.EXTRA_CLIENT_CSS.includes('html[data-ag-cs-theme="light"] .ag-cm-wait{color:#475569}'));

  const lbDoc = makeDom();
  uiMod._registerModalImpl(modalMod);
  uiKitMod.openImageLightbox(lbDoc, 'data:image/png;base64,AAAA', 'preview');
  const lbEl = lbDoc.querySelector('[data-testid="prism-cm-lightbox"]');
  assert.ok(lbEl);
  assert.equal((lbDoc._listeners.get('keydown') || []).length, 1);
  // Simulate external DOM removal (e.g. client.destroy() removing [data-ag-prism-cm-owned="1"]) without calling dismiss()
  lbEl.remove();
  for (const fn of [...(lbDoc._listeners.get('keydown') || [])]) fn({ key: 'a' });
  assert.equal((lbDoc._listeners.get('keydown') || []).length, 0, 'Disconnected lightbox must self-unregister capture keydown listener');
});

test('Frontend Round-16 [OPT-2, OPT-3, OPT-4, OPT-6, OPT-8, OPT-10]: delta vault & splice fix, unmodified switch skip, 32k/16k/24 caps & UTF-8 fallback, error latencyMs, 45s /compact timeout, fromTask retry block & ? unknown output tokens', async () => {
  const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
  const ctxBridge = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'));
  const uxPro = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ux-pro.js'));
  const { loadCustomModelsVault, saveCustomModelsVault } = await import('../vendor/custom-models/cm-history-store.mjs');

  const makeStorage = () => {
    const map = new Map();
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };

  // 1) [OPT-2] Multi-window delta vault merge: Window 2 saving Thread B must NEVER clobber Window 1's Thread A or resurrect Window 1's deleted archive
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cm-r16-')));
  const vaultPath = path.join(tmpDir, 'history.json');
  try {
    saveCustomModelsVault({
      threads: {
        'th-A': [{ role: 'user', content: 'A v1' }],
        'th-B': [{ role: 'user', content: 'B v1' }],
      },
      archives: [
        { id: 'arch-1', title: 'Old Archive 1', updatedAt: 1000, messages: [{ role: 'user', content: 'A1' }] },
        { id: 'arch-2', title: 'Old Archive 2', updatedAt: 2000, messages: [{ role: 'user', content: 'A2' }] },
      ],
    }, { historyPath: vaultPath });

    const w1Payloads = [], w2Payloads = [];
    const mkDiskBridge = (logArr) => ({
      isOnline: () => true,
      call: async (action, payload) => {
        if (action === 'load-vault') return loadCustomModelsVault({ historyPath: vaultPath });
        if (action === 'save-vault') {
          logArr.push(JSON.parse(JSON.stringify(payload)));
          return saveCustomModelsVault(payload, { historyPath: vaultPath });
        }
        return { ok: true };
      },
    });

    const vWin1 = cmExtras.createSessionVault({ localStorage: makeStorage() }, mkDiskBridge(w1Payloads));
    const vWin2 = cmExtras.createSessionVault({ localStorage: makeStorage() }, mkDiskBridge(w2Payloads));
    await vWin1.hydrateFromDaemon();
    await vWin2.hydrateFromDaemon();

    // Window 1 edits th-A and deletes arch-1
    vWin1.save('th-A', [{ role: 'user', content: 'A v1' }, { role: 'assistant', content: 'A v2 from Win1' }]);
    vWin1.deleteHistory('arch-1');
    vWin1.flushDaemonSave();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(w1Payloads.length, 1);
    assert.equal(w1Payloads[0].delta, true);
    assert.deepEqual(Object.keys(w1Payloads[0].threads), ['th-A'], 'Win1 delta must include ONLY dirty thread th-A');
    assert.deepEqual(w1Payloads[0].archives, [], 'Win1 delta must not resend unchanged archives');
    assert.deepEqual(w1Payloads[0].deletedArchives, ['arch-1']);

    // Window 2 edits ONLY th-B, creates a brand-new archive, and flushes
    vWin2.save('th-B', [{ role: 'user', content: 'B v1' }, { role: 'assistant', content: 'B v2 from Win2' }]);
    const { archivedId: w2ArchId } = vWin2.archiveAndNew('th-tmp-w2', [{ role: 'user', content: 'Win2 archive' }]);
    vWin2.flushDaemonSave();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(w2Payloads.length, 1);
    assert.equal(w2Payloads[0].delta, true);
    assert.deepEqual(Object.keys(w2Payloads[0].threads), ['th-B'], 'Win2 delta must include ONLY dirty thread th-B (never stale th-A)');
    assert.deepEqual(w2Payloads[0].archives.map((a) => a.id), [w2ArchId], 'Win2 delta must send ONLY newly created archive (never stale arch-1)');

    const onDisk = loadCustomModelsVault({ historyPath: vaultPath });
    assert.equal(onDisk.threads['th-A']?.[1]?.content, 'A v2 from Win1', 'Win2 save must NEVER clobber Win1 newer Thread A');
    assert.equal(onDisk.threads['th-B']?.[1]?.content, 'B v2 from Win2', 'Win2 Thread B update must persist');
    assert.deepEqual(onDisk.archives.map((a) => a.id).sort(), ['arch-2', w2ArchId].sort(), 'Win2 save must preserve Win2 new archive & arch-2 while NEVER resurrecting Win1 deleted arch-1');

    // 2) [OPT-2] In-place splice() deletion bug fix: mutating live load() array to length 0 MUST record deletedThreads & remove from localStorage + disk
    const spliceStorage = makeStorage();
    const splicePayloads = [];
    const vSplice = cmExtras.createSessionVault({ localStorage: spliceStorage }, {
      isOnline: () => true,
      call: async (action, payload) => {
        if (action === 'save-vault') { splicePayloads.push(JSON.parse(JSON.stringify(payload))); return { ok: true }; }
        return { ok: true, threads: {}, archives: [] };
      },
    });
    vSplice.save('cas-splice', [{ role: 'user', content: 'Solo turn' }, { role: 'assistant', content: 'Solo reply' }]);
    vSplice.flushDaemonSave();
    await new Promise((r) => setTimeout(r, 10));
    const liveArr = vSplice.load('cas-splice');
    liveArr.splice(0, liveArr.length); // mimics client onEditUser / onDeleteMsg in-place splice!
    assert.equal(liveArr.length, 0);
    vSplice.save('cas-splice', liveArr);
    vSplice.flushDaemonSave();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(vSplice.load('cas-splice').length, 0);
    assert.equal(JSON.parse(spliceStorage.getItem('ag_prism_cm_threads_v2') || '{}')['cas-splice'], undefined, 'In-place splice deletion must remove key from localStorage');
    assert.deepEqual(splicePayloads[1]?.deletedThreads, ['cas-splice'], 'In-place splice deletion must record deletedThreads tombstone');
    // Saving [] on a key that never existed must remain a no-op (no bogus tombstone)
    vSplice.save('never-existed', []);
    assert.equal(vSplice.flushDaemonSave(), false, 'Empty save on absent thread must remain a no-op');
    vSplice.dispose();

    // 3) [OPT-2] In-flight mutSeq safety & failure retry: edits while save-vault is in-flight stay dirty
    const inflightPayloads = [];
    let resolveRpc1 = null;
    let failNext = false;
    const vSeq = cmExtras.createSessionVault({ localStorage: makeStorage() }, {
      isOnline: () => true,
      call: (action, payload) => {
        if (action === 'save-vault') {
          inflightPayloads.push(JSON.parse(JSON.stringify(payload)));
          if (inflightPayloads.length === 1) return new Promise((r) => { resolveRpc1 = r; });
          if (failNext) { failNext = false; return Promise.resolve({ ok: false, error: 'io_busy' }); }
          return Promise.resolve({ ok: true });
        }
        return Promise.resolve({ ok: true });
      },
    });
    vSeq.save('th-seq', [{ role: 'user', content: 'v1' }]);
    assert.equal(vSeq.flushDaemonSave(), true);
    assert.equal(inflightPayloads.length, 1);
    // Edit same thread while RPC #1 is still in-flight!
    vSeq.save('th-seq', [{ role: 'user', content: 'v1' }, { role: 'assistant', content: 'v2-during-inflight' }]);
    resolveRpc1({ ok: true }); // ack for v1 MUST NOT clear v2!
    await new Promise((r) => setTimeout(r, 15));
    // Next flush must fail once (keeping dirty) and then succeed on retry with v2
    failNext = true;
    assert.equal(vSeq.flushDaemonSave(), true);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(inflightPayloads.length, 2);
    assert.equal(vSeq.flushDaemonSave(), true, 'Failed save-vault must retain dirty state for retry');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(inflightPayloads.length, 3);
    assert.equal(inflightPayloads[2].threads['th-seq']?.[1]?.content, 'v2-during-inflight');
    assert.equal(vSeq.flushDaemonSave(), false, 'Confirmed ack with matching mutSeq must clear dirty state');
    vSeq.dispose();

    // 4) [OPT-6] Tier-0 caps (32768 content / 16384 reasoning / 24 toolEvents), fromTask preservation, compaction anchor in buildThreadsObj & UTF-8 progressive fallback
    const capPayloads = [];
    const vCap = cmExtras.createSessionVault({ localStorage: makeStorage() }, {
      isOnline: () => true,
      call: async (action, payload) => {
        if (action === 'save-vault') capPayloads.push(JSON.parse(JSON.stringify(payload)));
        return { ok: true };
      },
    });
    const thirtyTools = Array.from({ length: 30 }, (_, i) => ({ name: 'read_workspace_file', summary: `f${i}.js`, status: 'done' }));
    vCap.save('th-caps', [{
      role: 'assistant',
      fromTask: true,
      content: 'A'.repeat(36000),
      reasoning: 'R'.repeat(20000),
      toolEvents: thirtyTools,
    }]);
    vCap.flushDaemonSave();
    await new Promise((r) => setTimeout(r, 10));
    const savedMsg = capPayloads[0].threads['th-caps'][0];
    assert.equal(savedMsg.content.length, 32768, '[OPT-6] Tier-0 content cap must be 32768 chars');
    assert.equal(savedMsg.reasoning.length, 16384, '[OPT-6] Tier-0 reasoning cap must be 16384 chars');
    assert.equal(savedMsg.toolEvents.length, 24, '[OPT-6] Tier-0 toolEvents cap must be 24');
    assert.equal(savedMsg.fromTask, true, '[OPT-8] sanitizeMsgForStore must preserve fromTask: true');

    // Compaction anchor preserved when thread exceeds 24 messages
    const longThread = [
      { role: 'user', content: 'Old 0' },
      { role: 'system', compaction: { mode: 'manual', compactedCount: 1, keptTailCount: 2, beforeTokens: 9000, afterTokens: 1200, summary: 'Keep anchor', anchorContent: '<context_summary>Keep anchor</context_summary>' } },
      ...Array.from({ length: 28 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Turn ${i}` })),
    ];
    vCap.save('th-anchor', longThread);
    vCap.flushDaemonSave();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(capPayloads[1].threads['th-anchor'].length, 24);
    assert.ok(capPayloads[1].threads['th-anchor'][0].compaction?.anchorContent?.includes('Keep anchor'), '[OPT-6] buildThreadsObj must reuse sliceArch to preserve thread compaction anchors');

    // UTF-8 progressive fallback on heavy CJK payload (3 bytes/char)
    const cjkThread = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: '中'.repeat(20000) }));
    vCap.save('th-cjk', cjkThread);
    vCap.flushDaemonSave();
    await new Promise((r) => setTimeout(r, 10));
    const cjkBytes = Buffer.byteLength(JSON.stringify(capPayloads[2]), 'utf8');
    assert.ok(cjkBytes <= 580000, `[OPT-6] UTF-8 progressive fallback must keep CJK delta <= 580 KB (got ${cjkBytes} B)`);
    vCap.dispose();
    vWin1.dispose();
    vWin2.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 5) [OPT-4] /compact passes { timeoutMs: 45000 } to bridge.call('compact-chat', ...)
  let capturedCompactCall = null;
  const compactMsgs = [
    { role: 'user', content: 'Q1' },
    { role: 'assistant', content: 'A1' },
    { role: 'user', content: 'Q2' },
    { role: 'assistant', content: 'A2' },
  ];
  const handledCompact = await uxPro.handleSlashCompact({
    text: '/compact keep architecture',
    active: { id: 'm1' },
    messages: compactMsgs,
    workspaceRoot: '/ws',
    isZh: false,
    toastCtl: { show() {} },
    onDone() {},
    bridge: {
      call: async (action, payload, opts) => {
        capturedCompactCall = { action, payload, opts };
        return { ok: true, compacted: true, compactedCount: 2, keptTailCount: 2, beforeTokens: 5000, afterTokens: 800, summary: 'Sum', anchorContent: '<context_summary>Sum</context_summary>' };
      },
    },
  });
  assert.equal(handledCompact, true);
  assert.equal(capturedCompactCall?.action, 'compact-chat');
  assert.equal(capturedCompactCall?.opts?.timeoutMs, 45000, '[OPT-4] /compact must pass { timeoutMs: 45000 }');

  // 6) [OPT-8] Dispatched task tracker marks fromTask: true & renderErrorCard hides Retry / Lower-Effort-Retry buttons while preserving partial output + details
  const mkSimpleEl = (tag) => {
    const attrs = new Map();
    const el = {
      nodeType: 1, tagName: String(tag).toUpperCase(), className: '', textContent: '', hidden: false, style: {}, children: [], listeners: {},
      setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); }, hasAttribute(k) { return attrs.has(k); },
      appendChild(c) { if (c) { c.parentElement = el; el.children.push(c); } return c; },
      replaceChildren(...ns) { el.children = []; for (const n of ns) if (n) el.appendChild(n); },
      addEventListener(t, f) { el.listeners[t] = f; },
    };
    return el;
  };
  const docStub = {
    documentElement: { getAttribute: () => 'en' },
    createElement: mkSimpleEl,
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t || '') }),
  };
  const tracked = [];
  const tracker = cmExtras.createDispatchedTaskTracker({
    getMessages: () => tracked,
    openDrawer: () => {},
    renderAll: () => {},
    patchOne: () => {},
    saveVault: () => {},
  });
  tracker({ type: 'start', taskId: 'tsk-fail-1', title: 'Audit', promptPreview: '[Dispatched · claude] Audit truncated...', modelLabel: 'claude', effort: 'max', autoOpen: false });
  tracker({ type: 'done', taskId: 'tsk-fail-1', content: 'Partial finding\n\n[Error] Stream idle-chunk timed out', error: 'Stream idle-chunk timed out', latencyMs: 12400 });
  assert.equal(tracked[1].fromTask, true, '[OPT-8] Dispatched assistant card must set fromTask: true');

  const copyEn = ctxBridge.ui.getCopy(docStub);
  const dispErrBox = mkSimpleEl('div');
  uxPro.renderErrorCard(docStub, dispErrBox, tracked[1], copyEn, {
    onRetry: () => { throw new Error('must not render retry'); },
    onRetryLowerEffort: () => { throw new Error('must not render lower-effort retry'); },
    onSwitchModel: () => {},
  });
  const collectTxt = (n) => [n?.textContent || '', ...(n?.children || []).map(collectTxt)].join(' ');
  const flattenBtns = (n) => [n, ...(n.children || []).flatMap(flattenBtns)].filter((x) => x.tagName === 'BUTTON');
  const dispBtnTexts = flattenBtns(dispErrBox).map((b) => b.textContent);
  assert.equal(dispBtnTexts.some((t) => /retry/i.test(t)), false, '[OPT-8] Dispatched error card must suppress Retry & Lower-Effort-Retry buttons');
  const dispText = collectTxt(dispErrBox);
  assert.ok(dispText.includes('Partial finding'), '[OPT-8] Dispatched error card must keep partial output');
  assert.ok(dispText.includes('Technical error details'), '[OPT-8] Dispatched error card must keep technical error details');

  // Normal non-dispatched error card still shows Retry & Lower-Effort-Retry
  const normErrBox = mkSimpleEl('div');
  uxPro.renderErrorCard(docStub, normErrBox, { role: 'assistant', effort: 'max', error: true, errorText: 'Stream timed out', content: '[Error] Stream timed out' }, copyEn, {
    onRetry: () => {},
    onRetryLowerEffort: () => {},
  });
  const normBtnTexts = flattenBtns(normErrBox).map((b) => b.textContent);
  assert.ok(normBtnTexts.some((t) => t.includes('Lower Effort & Retry')) && normBtnTexts.some((t) => t === 'Retry'), 'Normal chat error card must retain Retry & Lower Effort buttons');

  // 7) [OPT-10] Unknown outputTokens renders '?' instead of misleading '0'
  const cardUnknownOut = ctxBridge.ui.upsertMessageCard(docStub, null, {
    role: 'assistant', modelLabel: 'claude-opus', content: 'Done', streaming: false,
    usage: { inputTokens: 12400, cachedTokens: 8000, outputTokens: undefined },
  }, copyEn, {});
  const unknownStr = collectTxt(cardUnknownOut);
  assert.ok(unknownStr.includes('12.4k↑(8.0k⚡)/?↓'), `[OPT-10] Unreported outputTokens must display '?' (got ${unknownStr})`);
  const cardZeroOut = ctxBridge.ui.upsertMessageCard(docStub, null, {
    role: 'assistant', modelLabel: 'claude-opus', content: 'Done', streaming: false,
    usage: { inputTokens: 12400, outputTokens: 0 },
  }, copyEn, {});
  assert.ok(collectTxt(cardZeroOut).includes('12.4k↑/0↓'), '[OPT-10] Explicit outputTokens: 0 must still display 0');
  assert.match(uxPro.computeSessionTokens([{ usage: { inputTokens: 12400 } }]).tooltip, /Output: \?$/);
  assert.match(uxPro.computeSessionTokens([{ usage: { inputTokens: 12400, outputTokens: 0 } }]).tooltip, /Output: 0$/);

  // 8) Full custom-models-client.js integration: [OPT-2] unmodified switch skip + [OPT-3] error wall-clock latencyMs + [OPT-8] blocked retry on dispatched card
  const makeMiniEl = (tag, docRef) => {
    const attrs = new Map(), listeners = new Map(), cls = new Set();
    const el = {
      nodeType: 1, tagName: String(tag).toUpperCase(), ownerDocument: docRef, parentElement: null, parentNode: null,
      children: [], hidden: false, textContent: '', value: '', style: {},
      get isConnected() { let cur = el; while (cur) { if (cur === docRef.documentElement) return true; cur = cur.parentElement; } return false; },
      get className() { return [...cls].join(' '); },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'class') el.className = v; if (k === 'id') el.id = String(v); },
      getAttribute(k) { return k === 'class' ? el.className : (attrs.has(k) ? attrs.get(k) : null); },
      removeAttribute(k) { attrs.delete(k); }, hasAttribute(k) { return attrs.has(k); },
      appendChild(c) { if (!c) return c; if (c.parentElement) c.parentElement.children = c.parentElement.children.filter((x) => x !== c); c.parentElement = el; c.parentNode = el; el.children.push(c); return c; },
      replaceChildren(...ns) { el.children.forEach((c) => { c.parentElement = c.parentNode = null; }); el.children = []; for (const n of ns) if (n) el.appendChild(n); },
      remove() { if (el.parentElement) { el.parentElement.children = el.parentElement.children.filter((x) => x !== el); el.parentElement = el.parentNode = null; } },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { if (listeners.has(t)) listeners.set(t, listeners.get(t).filter((f) => f !== fn)); },
      _listeners: listeners,
      matches(sel) {
        return String(sel || '').split(',').some((part) => {
          const s = part.trim();
          const mA = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(s);
          if (mA) return mA[2] === undefined ? attrs.has(mA[1]) : attrs.get(mA[1]) === mA[2];
          if (s.startsWith('.')) return cls.has(s.slice(1));
          if (s.startsWith('#')) return el.id === s.slice(1);
          return el.tagName.toLowerCase() === s.toLowerCase();
        });
      },
      closest(sel) { let cur = el; while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentElement; } return null; },
      querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(el); return out; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      contains(target) { let cur = target; while (cur) { if (cur === el) return true; cur = cur.parentElement; } return false; },
    };
    return el;
  };
  const cDoc = {
    title: 'Workspace',
    createElement: (t) => makeMiniEl(t, cDoc), createElementNS: (_n, t) => makeMiniEl(t, cDoc),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t || '') }),
    getElementById: (id) => cDoc.documentElement.querySelector(`#${id}`),
    addEventListener() {}, removeEventListener() {},
    querySelector: (s) => cDoc.documentElement.querySelector(s),
    querySelectorAll: (s) => cDoc.documentElement.querySelectorAll(s),
  };
  cDoc.documentElement = makeMiniEl('html', cDoc); cDoc.documentElement.setAttribute('data-ag-cs-lang', 'en');
  cDoc.head = makeMiniEl('head', cDoc); cDoc.body = makeMiniEl('body', cDoc);
  cDoc.documentElement.appendChild(cDoc.head); cDoc.documentElement.appendChild(cDoc.body);

  const convView = cDoc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const CID_A = 'aaaaaaaa-1111-2222-3333-444444444444';
  const CID_B = 'bbbbbbbb-1111-2222-3333-444444444444';
  convView.setAttribute('data-cascade-id', CID_A);
  cDoc.body.appendChild(convView);

  const cStorage = makeStorage();
  const cRpc = [];
  const cSb = {
    document: cDoc, navigator: { language: 'en' }, console, localStorage: cStorage, innerWidth: 1440,
    setTimeout, clearTimeout, requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    addEventListener() {}, removeEventListener() {},
    __agPrismCustomModelsDisableAutoBoot: true,
    __agPrismCustomModelsCall: (raw) => {
      const req = JSON.parse(raw);
      cRpc.push(req);
      if (req.action === 'load-vault') {
        cSb.__agPrismCustomModelsResolve?.(req.id, {
          ok: true,
          threads: {
            [CID_A]: [{ role: 'user', content: 'Thread A msg' }],
            [CID_B]: [{ role: 'user', content: 'Thread B msg' }],
          },
          archives: [],
        });
      } else if (req.action === 'get-state') {
        cSb.__agPrismCustomModelsResolve?.(req.id, { ok: true, activeModelId: 'm1', providers: [], models: [{ id: 'm1', displayName: 'Claude', enabled: true, reasoningEffort: 'high' }] });
      } else if (req.action === 'chat-stream') {
        setTimeout(() => cSb.__agPrismCustomModelsResolve?.(req.id, { ok: false, error: 'ETIMEDOUT' }), 25);
      } else {
        cSb.__agPrismCustomModelsResolve?.(req.id, { ok: true, skills: [], workspaceRoot: '/ws' });
      }
    },
  };
  cSb.window = cSb; cSb.globalThis = cSb;
  const cVm = vm.createContext(cSb);
  for (const rel of [
    'vendor/custom-models/custom-models-context-bridge.js',
    'vendor/custom-models/custom-models-composer-extras.js',
    'vendor/custom-models/custom-models-ui-kit.js',
    'vendor/custom-models/custom-models-ux-pro.js',
    'vendor/custom-models/custom-models-settings-ui.js',
    'vendor/custom-models/custom-models-client.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), cVm, { filename: rel });
  }
  const ctl = cSb.__agPrismCustomModelsFactory({ window: cSb, document: cDoc });
  await new Promise((r) => setTimeout(r, 30));
  ctl.openDrawer('m1');
  await new Promise((r) => setTimeout(r, 20));
  // Switch unmodified threads A -> B -> A
  convView.setAttribute('data-cascade-id', CID_B);
  ctl.sync();
  await new Promise((r) => setTimeout(r, 20));
  convView.setAttribute('data-cascade-id', CID_A);
  ctl.sync();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(cRpc.filter((r) => r.action === 'save-vault').length, 0, '[OPT-2] Switching unmodified threads must NOT trigger save-vault');

  // [OPT-3] Send direct chat prompt that fails with ETIMEDOUT -> must record real wall-clock latencyMs
  const ta = cDoc.querySelector('.ag-cm-ta');
  const sendBtn = cDoc.querySelector('.ag-cm-send-round');
  assert.ok(ta && sendBtn);
  ta.value = 'Trigger direct timeout';
  for (const fn of sendBtn._listeners.get('click') || []) fn();
  await new Promise((r) => setTimeout(r, 60));
  const storedErrThreads = JSON.parse(cStorage.getItem('ag_prism_cm_threads_v2') || '{}');
  const errAsst = storedErrThreads[CID_A]?.[storedErrThreads[CID_A].length - 1];
  assert.equal(errAsst?.error, true);
  assert.ok(Number.isFinite(errAsst?.latencyMs) && errAsst.latencyMs >= 15, `[OPT-3] Direct chat error path must record wall-clock latencyMs (got ${errAsst?.latencyMs})`);

  // [OPT-8] Dispatched failed card renders with 0 Retry buttons in live drawer DOM
  ctl.onDispatchedTaskEvent({ type: 'start', taskId: 'tsk-live-err', targetCascadeId: CID_A, promptPreview: '[Dispatched · claude] Truncated 1200c...', modelLabel: 'claude', effort: 'max', autoOpen: false });
  ctl.onDispatchedTaskEvent({ type: 'done', taskId: 'tsk-live-err', error: 'Stream idle-chunk timed out', content: 'Partial work\n\n[Error] Stream idle-chunk timed out', latencyMs: 8500 });
  const errCards = cDoc.querySelectorAll('[data-testid="prism-cm-error-card"]');
  const lastErrCard = errCards[errCards.length - 1];
  assert.ok(lastErrCard);
  const liveDispBtns = lastErrCard.querySelectorAll('button').map((b) => b.textContent);
  assert.equal(liveDispBtns.some((t) => /retry/i.test(t)), false, '[OPT-8] Live failed dispatched card must have 0 Retry buttons');
  ctl.destroy();
});

test('Frontend Round-17 [F-P1-1, F-P1-3, F-P1-4, F-P2-8, F-P2-9]: unacked vault re-flush on dispose/visibility-hidden, 5s failed-save retry, unhydrated new-key hold-back, loaded-thread archive skip, archive quota removeItem, /compact lock + captured thread, legacy task-label retry block & N+? partial output', async (t) => {
  const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
  const ctxBridge = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'));
  const uxPro = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ux-pro.js'));
  const makeStorage = () => {
    const map = new Map();
    return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };
  const settle = async (n = 3) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
  const mkVault = (impl, win = {}) => {
    const saves = [];
    const v = cmExtras.createSessionVault({ localStorage: makeStorage(), ...win }, {
      isOnline: () => true,
      call: (action, payload) => {
        if (action === 'save-vault') { saves.push(JSON.parse(JSON.stringify(payload))); return impl ? impl(saves.length) : Promise.resolve({ ok: true }); }
        return Promise.resolve({ ok: true, threads: {}, archives: [] });
      },
    });
    return { v, saves };
  };

  // ---- 1) createSessionVault (fake setTimeout, real setImmediate for microtask settling) ----
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    // 1a) [F-P1-1] Unacked in-flight save stays dirty -> dispose({ flush: true }) re-sends it
    const a = mkVault(() => new Promise(() => {}));
    a.v.save('th-a', [{ role: 'user', content: 'unacked' }]);
    assert.equal(a.v.flushDaemonSave(), true);
    assert.equal(a.saves.length, 1);
    a.v.dispose({ flush: true });
    assert.equal(a.saves.length, 2, '[F-P1-1] dispose({flush:true}) must re-flush an unacked in-flight save');
    assert.equal(a.saves[1].threads['th-a']?.[0]?.content, 'unacked');
    t.mock.timers.tick(60000);
    assert.equal(a.saves.length, 2, 'disposed vault must never retry');

    // 1b) [F-P1-1] visibilitychange -> hidden flushes (and re-flushes while unacked); visible does not; dispose unbinds
    const visL = new Map();
    const vDoc = { visibilityState: 'visible', addEventListener: (ty, fn) => visL.set(ty, fn), removeEventListener: (ty, fn) => { if (visL.get(ty) === fn) visL.delete(ty); } };
    const b = mkVault(() => new Promise(() => {}), { document: vDoc, addEventListener() {}, removeEventListener() {} });
    assert.equal(typeof visL.get('visibilitychange'), 'function', 'vault must bind document visibilitychange');
    b.v.save('th-b', [{ role: 'user', content: 'tab hide' }]);
    visL.get('visibilitychange')();
    assert.equal(b.saves.length, 0, 'visible-state visibilitychange must not flush');
    vDoc.visibilityState = 'hidden';
    visL.get('visibilitychange')();
    assert.equal(b.saves.length, 1, '[F-P1-1] visibilitychange->hidden must flush pending save');
    visL.get('visibilitychange')();
    assert.equal(b.saves.length, 2, '[F-P1-1] unacked thread must be re-sent on the next hidden flush');
    assert.deepEqual(Object.keys(b.saves[1].threads), ['th-b']);
    b.v.dispose();
    assert.equal(visL.has('visibilitychange'), false, 'dispose must remove visibilitychange listener');

    // 1c) [F-P1-1] Failed save-vault (rejected, then ok:false) retries via 5s timer until acked
    const c = mkVault((n) => (n === 1 ? Promise.reject(new Error('EPIPE')) : n === 2 ? Promise.resolve({ ok: false, error: 'io_busy' }) : Promise.resolve({ ok: true })));
    c.v.save('th-c', [{ role: 'user', content: 'retry me' }]);
    c.v.flushDaemonSave();
    await settle();
    t.mock.timers.tick(4999);
    assert.equal(c.saves.length, 1, 'retry must wait the full 5s');
    t.mock.timers.tick(1);
    assert.equal(c.saves.length, 2, '[F-P1-1] rejected save-vault must auto-retry after 5s');
    await settle();
    t.mock.timers.tick(5000);
    assert.equal(c.saves.length, 3, '[F-P1-1] ok:false save-vault must auto-retry after 5s');
    assert.equal(c.saves[2].threads['th-c']?.[0]?.content, 'retry me');
    await settle();
    t.mock.timers.tick(60000);
    assert.equal(c.saves.length, 3, 'acked save must stop the retry loop');
    assert.equal(c.v.flushDaemonSave(), false, 'acked save must clear dirty state');
    c.v.dispose();

    // 1d) [F-P1-3] Failed load-vault: new local thread keys are held back (no clobber) until a re-hydrate succeeds and merges daemon history
    let loadCalls = 0;
    const dSaves = [];
    const d = cmExtras.createSessionVault({ localStorage: makeStorage() }, {
      isOnline: () => true,
      call: (action, payload) => {
        if (action === 'load-vault') {
          loadCalls++;
          return Promise.resolve(loadCalls === 1 ? { ok: false, error: 'daemon booting' } : { ok: true, threads: { 'th-x': [{ role: 'user', content: 'old1' }, { role: 'assistant', content: 'old2' }] }, archives: [] });
        }
        if (action === 'save-vault') dSaves.push(JSON.parse(JSON.stringify(payload)));
        return Promise.resolve({ ok: true });
      },
    });
    assert.equal(await d.hydrateFromDaemon(), false);
    d.save('th-x', [{ role: 'user', content: 'new1' }]);
    assert.equal(d.flushDaemonSave(), false, '[F-P1-3] unhydrated vault must hold back new thread keys');
    assert.equal(dSaves.length, 0, '[F-P1-3] no save-vault may clobber unseen daemon history');
    await settle();
    assert.equal(loadCalls, 2, '[F-P1-3] held-back flush must re-trigger load-vault');
    assert.deepEqual(d.load('th-x').map((m) => m.content), ['old1', 'old2', 'new1'], 'successful re-hydrate must prepend daemon history');
    assert.equal(d.flushDaemonSave(), true, 'hydrated vault must release held keys');
    assert.deepEqual(dSaves[0].threads['th-x'].map((m) => m.content), ['old1', 'old2', 'new1']);
    d.dispose();
  } finally {
    t.mock.timers.reset();
  }

  // 1e) [F-P2-9] loadHistory / archiveAndNew skip re-archiving an unmodified loaded thread; a modified one is archived
  const hv = cmExtras.createSessionVault({ localStorage: makeStorage() });
  const { archivedId } = hv.archiveAndNew('k', [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'a', modelLabel: 'M' }]);
  assert.ok(archivedId);
  const loaded1 = hv.loadHistory(archivedId, 'k', []);
  const loaded2 = hv.loadHistory(archivedId, 'k', loaded1);
  assert.equal(hv.listHistory().length, 1, '[F-P2-9] reloading an untouched loaded thread must not create a duplicate archive');
  assert.equal(hv.archiveAndNew('k', loaded2).archivedId, '', '[F-P2-9] New Chat on an untouched loaded thread must not re-archive');
  assert.equal(hv.listHistory().length, 1);
  const loaded3 = hv.loadHistory(archivedId, 'k', []);
  loaded3.push({ role: 'user', content: 'follow-up' });
  hv.loadHistory(archivedId, 'k', loaded3);
  assert.equal(hv.listHistory().length, 2, 'a modified loaded thread must still be archived');
  hv.dispose();

  // 1f) [F-P2-8] Archive localStorage quota throw -> removeItem so a stale blob cannot resurrect deleted archives on reload
  const qStore = makeStorage();
  qStore.setItem('ag_prism_cm_history_v1', JSON.stringify([
    { id: 'arch-del', title: 'Doomed', updatedAt: 2, messages: [{ role: 'user', content: 'x' }] },
    { id: 'arch-keep', title: 'Keep', updatedAt: 1, messages: [{ role: 'user', content: 'y' }] },
  ]));
  const removed = [];
  const qWin = { localStorage: { getItem: qStore.getItem, removeItem: (k) => { removed.push(k); qStore.removeItem(k); }, setItem: (k, v) => { if (k === 'ag_prism_cm_history_v1') { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } qStore.setItem(k, v); } } };
  const qv = cmExtras.createSessionVault(qWin);
  assert.equal(qv.listHistory().length, 2);
  qv.deleteHistory('arch-del');
  assert.ok(removed.includes('ag_prism_cm_history_v1'), '[F-P2-8] archive quota throw must call removeItem(ARCHIVE_STORAGE_KEY)');
  assert.equal(qStore.getItem('ag_prism_cm_history_v1'), null);
  assert.equal(cmExtras.createSessionVault({ localStorage: qStore }).listHistory().some((h) => h.id === 'arch-del'), false, '[F-P2-8] deleted archive must not resurrect after reload');
  qv.dispose();

  // ---- 2a) [F-P1-4] /compact re-entrancy lock (unit): duplicate trigger during the RPC is blocked, lock released on settle & on reject ----
  const compactRes = { ok: true, compacted: true, compactedCount: 2, keptTailCount: 2, beforeTokens: 5000, afterTokens: 800, summary: 'Sum', anchorContent: '<context_summary>Sum</context_summary>' };
  const mkMsgs = () => [{ role: 'user', content: 'Q1' }, { role: 'assistant', content: 'A1' }, { role: 'user', content: 'Q2' }, { role: 'assistant', content: 'A2' }];
  const lockCalls = [], toasts = [];
  let releaseCompact = null, lockMode = 'hold';
  const lockBridge = { call: (action) => { lockCalls.push(action); return lockMode === 'reject' ? Promise.reject(new Error('boom')) : new Promise((r) => { releaseCompact = r; }); } };
  let done1 = 0, done2 = 0;
  const m1 = mkMsgs();
  const first = uxPro.handleSlashCompact({ text: '/compact', active: { id: 'm1' }, messages: m1, bridge: lockBridge, isZh: false, toastCtl: { show: (msg, err) => toasts.push([msg, err]) }, onDone: () => { done1++; } });
  const dupP = uxPro.handleSlashCompact({ text: '/compact again', active: { id: 'm1' }, messages: mkMsgs(), bridge: lockBridge, isZh: false, toastCtl: { show: (msg, err) => toasts.push([msg, err]) }, onDone: () => { done2++; } });
  await new Promise((r) => setImmediate(r));
  assert.equal(lockCalls.length, 1, '[F-P1-4] concurrent duplicate /compact must NOT issue a second compact-chat RPC');
  assert.equal(await dupP, true, 'duplicate /compact must be consumed (not sent as chat)');
  assert.deepEqual(toasts[toasts.length - 1], ['Compacting context…', true]);
  releaseCompact(compactRes);
  assert.equal(await first, true);
  assert.equal(done1, 1);
  assert.equal(done2, 0, 'blocked duplicate must never run onDone');
  assert.equal(m1.filter((m) => m.compaction).length, 1, 'exactly one checkpoint inserted');
  lockMode = 'reject';
  await assert.rejects(uxPro.handleSlashCompact({ text: '/compact', active: { id: 'm1' }, messages: mkMsgs(), bridge: lockBridge, isZh: false, toastCtl: { show() {} } }));
  lockMode = 'hold';
  const afterReject = uxPro.handleSlashCompact({ text: '/compact', active: { id: 'm1' }, messages: mkMsgs(), bridge: lockBridge, isZh: false, toastCtl: { show() {} } });
  assert.equal(lockCalls.length, 3, 'lock must be released in finally after a rejected RPC');
  releaseCompact(compactRes);
  await afterReject;

  // ---- 2b) [F-P2] Retry / Lower-Effort hidden on legacy persisted task labels (no fromTask flag) ----
  const mkSimpleEl = (tag) => {
    const attrs = new Map();
    const el = {
      nodeType: 1, tagName: String(tag).toUpperCase(), className: '', textContent: '', hidden: false, style: {}, children: [], listeners: {},
      setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); }, hasAttribute(k) { return attrs.has(k); },
      appendChild(c) { if (c) { c.parentElement = el; el.children.push(c); } return c; },
      replaceChildren(...ns) { el.children = []; for (const n of ns) if (n) el.appendChild(n); },
      addEventListener(ty, f) { el.listeners[ty] = f; },
    };
    return el;
  };
  const docStub = { documentElement: { getAttribute: () => 'en' }, createElement: mkSimpleEl, createTextNode: (s) => ({ nodeType: 3, textContent: String(s || '') }) };
  const copyEn = ctxBridge.ui.getCopy(docStub);
  const collectTxt = (n) => [n?.textContent || '', ...(n?.children || []).map(collectTxt)].join(' ');
  const allNodes = (n) => [n, ...(n.children || []).flatMap(allNodes)];
  const flatBtns = (n) => allNodes(n).filter((x) => x.tagName === 'BUTTON').map((x) => x.textContent);
  const errCardBtns = (modelLabel) => {
    const box = mkSimpleEl('div');
    uxPro.renderErrorCard(docStub, box, { role: 'assistant', modelLabel, effort: 'max', error: true, errorText: 'Stream timed out', content: '[Error] Stream timed out' }, copyEn, { onRetry() {}, onRetryLowerEffort() {} });
    return flatBtns(box);
  };
  for (const legacy of ['claude · 派单', 'gpt-5 · Task']) {
    assert.equal(errCardBtns(legacy).some((s) => /retry/i.test(s)), false, `legacy task label "${legacy}" must hide Retry & Lower-Effort`);
  }
  for (const normal of ['claude', 'claude · Taskforce']) {
    const bts = errCardBtns(normal);
    assert.ok(bts.includes('Retry') && bts.some((s) => s.includes('Lower Effort')), `normal label "${normal}" must keep Retry & Lower-Effort (got ${bts})`);
  }

  // ---- 2c) partialOutputTokens renders 'N+?↓' on cards and 'Output: N+?' in Σ tooltip ----
  const partCard = ctxBridge.ui.upsertMessageCard(docStub, null, { role: 'assistant', modelLabel: 'claude', content: 'Done', streaming: false, usage: { inputTokens: 12400, outputTokens: 340, partialOutputTokens: true } }, copyEn, {});
  assert.ok(collectTxt(partCard).includes('12.4k↑/340+?↓'), `partial output must render 'N+?↓' (got ${collectTxt(partCard)})`);
  const fullCard = ctxBridge.ui.upsertMessageCard(docStub, null, { role: 'assistant', modelLabel: 'claude', content: 'Done', streaming: false, usage: { inputTokens: 12400, outputTokens: 340 } }, copyEn, {});
  assert.ok(collectTxt(fullCard).includes('12.4k↑/340↓') && !collectTxt(fullCard).includes('+?'));
  assert.match(uxPro.computeSessionTokens([{ usage: { inputTokens: 100, outputTokens: 340, partialOutputTokens: true } }]).tooltip, /Output: 340\+\?$/);
  assert.match(uxPro.computeSessionTokens([{ usage: { inputTokens: 100, outputTokens: 50 } }, { usage: { inputTokens: 100 } }]).tooltip, /Output: 50\+\?$/, 'known + unknown turns must render N+?');
  assert.match(uxPro.computeSessionTokens([{ usage: { inputTokens: 100, outputTokens: 50 } }]).tooltip, /Output: 50$/);
  const badge = mkSimpleEl('span');
  uxPro.syncTokenBadge(badge, [{ usage: { inputTokens: 1500, outputTokens: 20, partialOutputTokens: true } }]);
  assert.equal(badge.hidden, false);
  assert.match(badge.title, /Output: 20\+\?$/);

  // ---- 2d) custom-models-client.js integration: /compact onDone persists the CAPTURED (threadKey, messages) after a mid-RPC thread switch ----
  const makeMiniEl = (tag, docRef) => {
    const attrs = new Map(), listeners = new Map(), cls = new Set();
    const el = {
      nodeType: 1, tagName: String(tag).toUpperCase(), ownerDocument: docRef, parentElement: null, parentNode: null,
      children: [], hidden: false, textContent: '', value: '', style: {},
      get isConnected() { let cur = el; while (cur) { if (cur === docRef.documentElement) return true; cur = cur.parentElement; } return false; },
      get className() { return [...cls].join(' '); },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((x) => cls.add(x)); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'class') el.className = v; if (k === 'id') el.id = String(v); },
      getAttribute(k) { return k === 'class' ? el.className : (attrs.has(k) ? attrs.get(k) : null); },
      removeAttribute(k) { attrs.delete(k); }, hasAttribute(k) { return attrs.has(k); },
      appendChild(ch) { if (!ch) return ch; if (ch.parentElement) ch.parentElement.children = ch.parentElement.children.filter((x) => x !== ch); ch.parentElement = el; ch.parentNode = el; el.children.push(ch); return ch; },
      replaceChildren(...ns) { el.children.forEach((ch) => { ch.parentElement = ch.parentNode = null; }); el.children = []; for (const n of ns) if (n) el.appendChild(n); },
      remove() { if (el.parentElement) { el.parentElement.children = el.parentElement.children.filter((x) => x !== el); el.parentElement = el.parentNode = null; } },
      addEventListener(ty, fn) { if (!listeners.has(ty)) listeners.set(ty, []); listeners.get(ty).push(fn); },
      removeEventListener(ty, fn) { if (listeners.has(ty)) listeners.set(ty, listeners.get(ty).filter((f) => f !== fn)); },
      _listeners: listeners,
      matches(sel) {
        return String(sel || '').split(',').some((part) => {
          const s = part.trim();
          const mA = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(s);
          if (mA) return mA[2] === undefined ? attrs.has(mA[1]) : attrs.get(mA[1]) === mA[2];
          if (s.startsWith('.')) return cls.has(s.slice(1));
          if (s.startsWith('#')) return el.id === s.slice(1);
          return el.tagName.toLowerCase() === s.toLowerCase();
        });
      },
      closest(sel) { let cur = el; while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentElement; } return null; },
      querySelectorAll(sel) { const out = []; const walk = (n) => { for (const ch of n.children || []) { if (ch.matches?.(sel)) out.push(ch); walk(ch); } }; walk(el); return out; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      contains(target) { let cur = target; while (cur) { if (cur === el) return true; cur = cur.parentElement; } return false; },
    };
    return el;
  };
  const cDoc = {
    title: 'Workspace',
    createElement: (tg) => makeMiniEl(tg, cDoc), createElementNS: (_n, tg) => makeMiniEl(tg, cDoc),
    createTextNode: (s) => ({ nodeType: 3, textContent: String(s || '') }),
    getElementById: (id) => cDoc.documentElement.querySelector(`#${id}`),
    addEventListener() {}, removeEventListener() {},
    querySelector: (s) => cDoc.documentElement.querySelector(s),
    querySelectorAll: (s) => cDoc.documentElement.querySelectorAll(s),
  };
  cDoc.documentElement = makeMiniEl('html', cDoc); cDoc.documentElement.setAttribute('data-ag-cs-lang', 'en');
  cDoc.head = makeMiniEl('head', cDoc); cDoc.body = makeMiniEl('body', cDoc);
  cDoc.documentElement.appendChild(cDoc.head); cDoc.documentElement.appendChild(cDoc.body);
  const convView = cDoc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const CID_A = 'aaaaaaaa-1717-2222-3333-444444444444', CID_B = 'bbbbbbbb-1717-2222-3333-444444444444';
  convView.setAttribute('data-cascade-id', CID_A);
  cDoc.body.appendChild(convView);
  const cRpc = [];
  let compactReqId = null;
  const cSb = {
    document: cDoc, navigator: { language: 'en' }, console, localStorage: makeStorage(), innerWidth: 1440,
    setTimeout, clearTimeout, requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    addEventListener() {}, removeEventListener() {},
    __agPrismCustomModelsDisableAutoBoot: true,
    __agPrismCustomModelsCall: (raw) => {
      const req = JSON.parse(raw);
      cRpc.push(req);
      if (req.action === 'load-vault') cSb.__agPrismCustomModelsResolve?.(req.id, { ok: true, threads: { [CID_A]: mkMsgs(), [CID_B]: [{ role: 'user', content: 'Thread B msg' }] }, archives: [] });
      else if (req.action === 'get-state') cSb.__agPrismCustomModelsResolve?.(req.id, { ok: true, activeModelId: 'm1', providers: [], models: [{ id: 'm1', displayName: 'Claude', enabled: true, reasoningEffort: 'high' }] });
      else if (req.action === 'compact-chat') compactReqId = req.id;
      else if (req.action !== 'save-vault') cSb.__agPrismCustomModelsResolve?.(req.id, { ok: true, skills: [], workspaceRoot: '/ws' });
    },
  };
  cSb.window = cSb; cSb.globalThis = cSb;
  const cVm = vm.createContext(cSb);
  for (const rel of ['custom-models-context-bridge.js', 'custom-models-composer-extras.js', 'custom-models-ui-kit.js', 'custom-models-ux-pro.js', 'custom-models-settings-ui.js', 'custom-models-client.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', rel), 'utf8'), cVm, { filename: rel });
  }
  const ctl = cSb.__agPrismCustomModelsFactory({ window: cSb, document: cDoc });
  await new Promise((r) => setTimeout(r, 30));
  ctl.openDrawer('m1');
  await new Promise((r) => setTimeout(r, 20));
  const ta = cDoc.querySelector('.ag-cm-ta'), sendBtn = cDoc.querySelector('.ag-cm-send-round');
  assert.ok(ta && sendBtn);
  const clickSend = () => { for (const fn of sendBtn._listeners.get('click') || []) fn(); };
  ta.value = '/compact';
  clickSend();
  await new Promise((r) => setTimeout(r, 10));
  ta.value = '/compact';
  clickSend(); // duplicate trigger while the first compact-chat RPC is in flight
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(cRpc.filter((r) => r.action === 'compact-chat').length, 1, '[F-P1-4] client duplicate /compact must not issue a 2nd compact-chat');
  assert.equal(cRpc.filter((r) => r.action === 'chat-stream').length, 0, 'blocked /compact must not fall through to chat');
  convView.setAttribute('data-cascade-id', CID_B); // user switches thread mid-RPC
  ctl.sync();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(compactReqId !== null);
  cSb.__agPrismCustomModelsResolve(compactReqId, compactRes);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(cDoc.querySelectorAll('[data-testid="prism-cm-compact-card"]').length, 0, 'thread B view must not render thread A checkpoint');
  const storedA = JSON.parse(cSb.localStorage.getItem('ag_prism_cm_threads_v2') || '{}')[CID_A] || [];
  assert.equal(storedA.filter((m) => m.compaction).length, 1, 'thread A must carry exactly one checkpoint');
  ctl.destroy(); // dispose({ flush: true }) sends pending delta immediately
  const lastSave = cRpc.filter((r) => r.action === 'save-vault').pop();
  assert.ok(lastSave, 'destroy must flush pending vault delta');
  assert.ok(lastSave.payload.threads[CID_A]?.some((m) => m.compaction), '[F-P1-4] onDone must save the captured thread A (key + messages)');
  assert.equal(Object.prototype.hasOwnProperty.call(lastSave.payload.threads, CID_B), false, '[F-P1-4] onDone must not save the now-active thread B');
});
