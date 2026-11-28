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
  const uiCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-settings-ui.js'), 'utf8');
  const clientCode = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-client.js'), 'utf8');
  const sandbox = { window: win, globalThis: win, document: doc, setTimeout, clearTimeout };
  vm.runInNewContext(ctxBridgeCode, sandbox);
  vm.runInNewContext(extrasCode, sandbox);
  vm.runInNewContext(uiCode, sandbox);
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

    // Verify transcript fallback context + highlighted selection + 10 AGY tools were sent to provider
    const firstSys = capturedBodies[0].messages[0].content;
    assert.match(firstSys, /<active_antigravity_conversation_context>/);
    assert.match(firstSys, /Why is add\(2,3\) returning -1\?/);
    assert.match(firstSys, /<user_highlighted_selection>[\s\S]*return a - b;/);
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

  // Verify usage-core 9th-locale Turkish (tr) parity & cached DateTimeFormat
  const usageCore = require(path.join(ROOT, 'usage-core.js'));
  assert.equal(usageCore.homeShortDateFormat('tr'), usageCore.homeShortDateFormat('tr-TR'));
  assert.equal(usageCore.shortEta(0, 'tr'), 'Yenileniyor');
  assert.equal(usageCore.quotaGroupLabel({}, 'tr'), 'Kota Havuzu');
  const paceOk = usageCore.groupQuotaPace({ windows: { '5h': { remaining: 0.9, resetAt: Date.now() + 3600_000 } } }, 'tr');
  assert.equal(paceOk.label, 'Dengeli');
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

  // 2) OpenAI-compatible max effort auto-scales max_tokens to >=64000 & surfaces length-exhaustion notice instead of blank ""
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
  assert.equal(sentBody.max_tokens, 64000, 'max effort on relay must scale max_tokens up to 64000');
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

  // 7) Ch16 Context Menu dynamically exposes 'copilot' item when Ch17 openWithContext is mounted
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
  assert.ok(menuCtl.getState().actions.includes('copilot'), 'Context menu must include copilot action when Ch17 is active');
  const copilotBtn = menuEl.children.find((c) => c.attrs?.['data-ctx-action'] === 'copilot');
  copilotBtn._on_click({});
  assert.deepEqual(copilotPayload, { quote: 'const bug = 1;' });
  menuCtl.destroy();
});

test('UI anti-jank & anti-shift guards: scroll-bottom preserves centering transform, SLIDER_CSS avoids root svg/span invalidation, and Ch17 model popover skips host DOM scans', () => {
  const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.equal(styleCss.includes('translate:0 -1.5px!important'), false, '.agy-scroll-bottom:hover must never clobber CSS translate centering');
  assert.ok(styleCss.includes(':not(.agy-scroll-bottom):not(.agy-selection-pill):not([class*="translate-"]):is(:hover,:active){transform:none !important;}'), 'subtle motion tier must never strip centering transform on .agy-scroll-bottom');
  assert.ok(styleCss.includes('html[data-ag-cs-style] .agy-overlay[data-ag-cs-model-overlay="1"]:not(#_){z-index:60!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;contain:layout paint}'), 'model overlay must bypass live GPU blur stall with higher specificity than core .agy-overlay glass rule');

  const upstreamSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'), 'utf8');
  assert.equal(upstreamSrc.includes("html[data-ces-slider-ready='1'] [data-ces-orch-row='1']>svg"), false, 'SLIDER_CSS must not attach svg subject to html[data-ces-slider-ready] root invalidation set');
  assert.equal(upstreamSrc.includes("html[data-ces-slider-ready='1'] [role='menuitem']:has([data-testid='model-selector-effort-group'])>span"), false, 'SLIDER_CSS must scope effort-group span rule under .ces-ag-panel-enhanced');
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
