import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

import { createCustomModelsService } from '../vendor/custom-models/custom-models-service.mjs';
import { runCustomModelAgentLoop } from '../vendor/custom-models/agent-loop.mjs';

const require = createRequire(import.meta.url);
import {
  CustomModelsTaskBridgeServer,
  tryForwardViaDaemonBridge,
} from '../vendor/custom-models/task-dispatch-bridge.mjs';
import { resolveWorkspaceFromWindowTitle } from '../vendor/custom-models/context-reader.mjs';
import {
  matchesAllowedWorkspacePaths,
  WorkspacePathLockManager,
  executeReadOnlyWorkspaceTool,
} from '../vendor/custom-models/workspace-tools.mjs';
import { inferBrandFromModel } from '../vendor/custom-models/providers-catalog.mjs';
import { composeAntigravitySystemPrompt } from '../vendor/custom-models/agy-env.mjs';
import { createMcpRequestHandler } from '../sidecars/mcp/custom-models-mcp.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeSseResponse(lines, status = 200) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(`${line}\n`));
      controller.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } });
}

test('Task Dispatch Engine: deterministic windowTitle workspace binding, allowedPaths guard, parallel dispatch, loopback daemon bridge & rollback', async () => {
  const wsDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-dispatch-ws-')));
  const homeTmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-dispatch-home-')));
  const cfgPath = path.join(homeTmp, 'cm-dispatch-store.json');
  const prevBridgeEnv = process.env.PRISM_CM_BRIDGE_STATE_PATH;
  process.env.PRISM_CM_BRIDGE_STATE_PATH = path.join(homeTmp, '.gemini', 'config', 'obsidian-prism-cm-bridge.json');

  let bridgeSrv = null;
  try {
    // 1) Deterministic workspace binding from Antigravity windowTitle + ~/.gemini/config/projects/*.json
    const projMetaDir = path.join(homeTmp, '.gemini', 'config', 'projects');
    fs.mkdirSync(projMetaDir, { recursive: true });
    const encodedUri = `file://${wsDir.split(path.sep).map(encodeURIComponent).join('/')}`;
    fs.writeFileSync(
      path.join(projMetaDir, 'proj-1.json'),
      JSON.stringify({ name: '反重力工作', folderUri: encodedUri }),
      'utf8'
    );
    const bound = resolveWorkspaceFromWindowTitle('实现派单引擎 - 反重力工作 - Antigravity', homeTmp);
    assert.equal(bound, wsDir, 'Must deterministically resolve workspace path from Antigravity window title');

    // 2) allowedPaths glob & prefix matching + per-file mutex serialization
    assert.equal(matchesAllowedWorkspacePaths('src/ui/button.js', ['src/ui/**', 'test/*.mjs']), true);
    assert.equal(matchesAllowedWorkspacePaths('src/backend/db.js', ['src/ui/**', 'test/*.mjs']), false);
    assert.equal(inferBrandFromModel('openai', 'grok-4.7', 'grok-4.7'), 'grok');
    assert.equal(inferBrandFromModel('openai', 'glm-4-plus', 'GLM'), 'glm');
    assert.throws(
      () => executeReadOnlyWorkspaceTool('search_in_workspace', { query: '[unclosed', isRegex: true }, wsDir),
      /Invalid regex pattern/
    );
    const slimSys = composeAntigravitySystemPrompt({ workspaceRoot: wsDir, homeDir: homeTmp, enableAgyPrompt: true, includeToolCatalogs: false });
    assert.equal(slimSys.includes('<skills>'), false, 'Read-only non-tool prompt must omit bulky <skills> catalog');

    const lockMgr = new WorkspacePathLockManager();
    const order = [];
    await Promise.all([
      lockMgr.withLock(path.join(wsDir, 'shared.js'), async () => {
        order.push('A-start');
        await new Promise((r) => setTimeout(r, 25));
        order.push('A-end');
      }),
      lockMgr.withLock(path.join(wsDir, 'shared.js'), async () => {
        order.push('B-start');
        order.push('B-end');
      }),
    ]);
    assert.deepEqual(order, ['A-start', 'A-end', 'B-start', 'B-end'], 'Mutex must serialize concurrent writes to same file');

    // 3) Configure two heterogeneous custom models (claude-opus-5-5 + gpt-6.2-astra)
    fs.mkdirSync(path.join(wsDir, 'src', 'ui'), { recursive: true });
    fs.mkdirSync(path.join(wsDir, 'src', 'api'), { recursive: true });
    fs.writeFileSync(path.join(wsDir, 'src', 'secret-core.js'), 'export const CORE = 1;\n', 'utf8');

    const liveUiEvents = [];
    let callSeq = 0;
    const svc = createCustomModelsService({
      configPath: cfgPath,
      homeDir: homeTmp,
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init.body);
        const step = ++callSeq;
        if (body.model === 'claude-opus-5.5') {
          const hasToolRes = body.messages.some((m) => m.role === 'tool');
          if (!hasToolRes) {
            // First try writing out-of-scope secret-core.js AND in-scope src/ui/card.js
            return makeSseResponse([
              'data: {"choices":[{"delta":{"reasoning_content":"Planning UI card component..."}}]}',
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_blocked","function":{"name":"write_workspace_file","arguments":"{\\"path\\":\\"src/secret-core.js\\",\\"content\\":\\"HACKED\\"}"}},{"index":1,"id":"call_ui_ok","function":{"name":"write_workspace_file","arguments":"{\\"path\\":\\"src/ui/card.js\\",\\"content\\":\\"export const Card = () => true;\\\\n\\"}"}}]}}]}',
              'data: [DONE]',
            ]);
          }
          const blockedMsg = body.messages.find((m) => m.role === 'tool' && m.tool_call_id === 'call_blocked');
          assert.match(blockedMsg.content, /outside assigned allowedPaths/);
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"UI Card implemented within scope."}}]}',
            'data: [DONE]',
          ]);
        }

        // gpt-6.2-astra writes src/api/route.js
        const hasApiRes = body.messages.some((m) => m.role === 'tool');
        if (!hasApiRes) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_api_${step}","function":{"name":"write_workspace_file","arguments":"{\\"path\\":\\"src/api/route.js\\",\\"content\\":\\"export const route = 200;\\\\n\\"}"}}]}}]}`,
            'data: [DONE]',
          ]);
        }
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"API route implemented."}}]}',
          'data: [DONE]',
        ]);
      },
    });
    svc.setLiveUiBroadcaster((ev) => liveUiEvents.push(ev));

    await svc.handleAction('save-provider', {
      name: 'yinyue.cloud',
      preset: 'openai',
      protocol: 'openai-completions',
      baseUrl: 'https://yinyue.cloud/v1',
      apiKey: 'sk-dispatch-secret-999',
      models: [
        { id: 'cm-opus', modelId: 'claude-opus-5.5', displayName: 'claude-opus-5-5', reasoningEffort: 'max', enabled: true },
        { id: 'cm-gpt', modelId: 'gpt-6.2-astra', displayName: 'gpt-6.2-astra', reasoningEffort: 'xhigh', enabled: true },
      ],
    });

    // 4) Start 127.0.0.1 authenticated loopback bridge & dispatch parallel tasks through MCP JSON-RPC!
    bridgeSrv = new CustomModelsTaskBridgeServer({ getService: async () => svc, homeDir: homeTmp });
    const started = await bridgeSrv.start();
    assert.ok(started.port > 0);
    assert.equal(started.host, '127.0.0.1');

    // Verify MCP tools/list exposes all 8 tools
    const mcpHandle = createMcpRequestHandler(svc, { homeDir: homeTmp });
    const listTools = await mcpHandle({ jsonrpc: '2.0', id: 10, method: 'tools/list' });
    assert.equal(listTools.result.tools.length, 8);

    // Call dispatch_parallel_tasks via MCP (routing through tryForwardViaDaemonBridge -> CustomModelsTaskBridgeServer -> svc)
    const mcpParallel = await mcpHandle({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'dispatch_parallel_tasks',
        arguments: {
          workspaceRoot: wsDir,
          tasks: [
            {
              title: 'Implement UI Card',
              model: 'claude-opus-5-5',
              task: 'Create src/ui/card.js',
              allowedPaths: ['src/ui/**'],
              reasoningEffort: 'high',
            },
            {
              title: 'Implement API Route',
              model: 'gpt-6.2-astra',
              task: 'Create src/api/route.js',
              allowedPaths: ['src/api/**'],
              reasoningEffort: 'high',
            },
          ],
        },
      },
    });

    assert.equal(mcpParallel.result.isError, undefined);
    const outText = mcpParallel.result.content[0].text;
    assert.match(outText, /UI Card implemented within scope/);
    assert.match(outText, /API route implemented/);
    assert.equal(fs.readFileSync(path.join(wsDir, 'src', 'secret-core.js'), 'utf8'), 'export const CORE = 1;\n', 'Out-of-scope file must remain untouched');
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'ui', 'card.js')), true);
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'api', 'route.js')), true);

    // Verify live UI broadcaster received start + chunk + done events for both tasks
    assert.ok(liveUiEvents.some((e) => e.type === 'start' && e.modelLabel === 'claude-opus-5-5'));
    assert.ok(liveUiEvents.some((e) => e.type === 'done' && e.content.includes('API route implemented')));

    // Verify createDispatchedTaskTracker renders live dispatched cards in browser sandbox
    const extrasSrc = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-composer-extras.js'), 'utf8');
    const uxProSrc = fs.readFileSync(path.join(ROOT, 'vendor/custom-models/custom-models-ux-pro.js'), 'utf8');
    const winObj = {};
    const sb = { window: winObj, globalThis: winObj };
    vm.runInNewContext(extrasSrc, sb);
    vm.runInNewContext(uxProSrc, sb);
    const trackedMsgs = [];
    let openedCount = 0;
    const tracker = winObj.__agPrismCustomModelsComposerExtras.createDispatchedTaskTracker({
      getMessages: () => trackedMsgs,
      openDrawer: () => { openedCount += 1; },
      renderAll: () => {},
      patchOne: () => {},
      saveVault: () => {},
    });
    for (const ev of liveUiEvents) tracker(ev);
    assert.ok(openedCount >= 1, 'Dispatched task start event must auto-open right-hand Copilot drawer');
    assert.equal(trackedMsgs.length, 4, 'Two parallel dispatched tasks must produce 2 user cards + 2 assistant cards');

    // Verify self-mutation filter & keyboard navigation helpers
    const ownedNode = { nodeType: 1, closest: (sel) => (sel === '[data-ag-prism-cm-owned="1"]' ? {} : null) };
    const hostNode = { nodeType: 1, closest: () => null };
    assert.equal(winObj.__agPrismCustomModelsComposerExtras.isOwnedMutationOnly([{ target: ownedNode }]), true);
    assert.equal(winObj.__agPrismCustomModelsComposerExtras.isOwnedMutationOnly([{ target: ownedNode }, { target: hostNode }]), false);

    let clickedIdx = -1;
    const mockItems = [0, 1].map((idx) => {
      const attrs = new Map();
      return {
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
        getAttribute: (k) => attrs.get(k) || null,
        click: () => { clickedIdx = idx; },
      };
    });
    const keyNav = winObj.__agPrismCustomModelsComposerExtras.createPopoverKeyNav(() => ({
      hidden: false,
      querySelectorAll: () => mockItems,
    }));
    keyNav.reset(true);
    keyNav.handleKeyDown({ key: 'ArrowDown', preventDefault() {} });
    keyNav.handleKeyDown({ key: 'Enter', preventDefault() {} });
    assert.equal(clickedIdx, 1, 'ArrowDown + Enter must activate second popover item without submitting form');

    // 5) Extract undoIds and roll back both parallel edits via undo_dispatched_edits MCP tool
    const directBridgeRes = await tryForwardViaDaemonBridge(
      'dispatch-task',
      {
        workspaceRoot: wsDir,
        title: 'Temp extra file',
        model: 'gpt-6.2-astra',
        task: 'Create route again',
        allowedPaths: ['src/api/**'],
      },
      { homeDir: homeTmp }
    );
    assert.equal(directBridgeRes.ok, true);

    const undoMatches = [...outText.matchAll(/`(undo-[a-z0-9-]+)`/g)].map((m) => m[1]);
    const allUndoIds = [...undoMatches, ...(directBridgeRes.undoIds || [])];
    assert.ok(allUndoIds.length >= 2);

    const undoMcp = await mcpHandle({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'undo_dispatched_edits', arguments: { undoIds: allUndoIds } },
    });
    assert.equal(undoMcp.result.isError, undefined);
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'ui', 'card.js')), false, 'Undo must remove dispatched UI file');
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'api', 'route.js')), false, 'Undo must remove dispatched API file');

    // 6) Security: writeMode="confirm" MUST Fail-Closed when UI broadcaster is offline or waitForApproval is omitted
    const { runCustomModelAgentLoop } = await import('../vendor/custom-models/agent-loop.mjs');
    const headlessLoopRes = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'gpt-6.2-astra' },
      messages: [{ role: 'user', content: 'Write file' }],
      workspaceRoot: wsDir,
      homeDir: homeTmp,
      enableTools: true,
      writeMode: 'confirm',
      waitForApproval: undefined,
      skipDnsLookup: true,
      fetchImpl: svc._fetchImpl,
    });
    assert.equal(
      headlessLoopRes.toolEvents.some((e) => e.status === 'rejected'),
      true,
      'Agent loop must Fail-Closed (reject write) when writeMode="confirm" lacks waitForApproval'
    );
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'api', 'route.js')), false, 'Rejected confirm write must not touch disk');

    svc.setLiveUiBroadcaster(null);
    await assert.rejects(
      () => svc.dispatchCodingTask({ workspaceRoot: wsDir, writeMode: 'confirm', model: 'gpt-6.2-astra', task: 'Try confirm headless' }),
      /requires an active Antigravity window/i
    );
    svc.setLiveUiBroadcaster((ev) => liveUiEvents.push(ev));

    // 7) Async hybrid dispatch (waitTimeoutMs -> get_dispatched_task -> cancel_dispatched_task)
    let releaseSlow = null;
    const slowSvc = createCustomModelsService({
      configPath: cfgPath,
      homeDir: homeTmp,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        await new Promise((resolve, reject) => {
          releaseSlow = resolve;
          init.signal.addEventListener('abort', () => reject(init.signal.reason || new Error('Aborted')), { once: true });
        });
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Async task finished!"}}]}', 'data: [DONE]']);
      },
    });
    const asyncStart = await slowSvc.handleAction('dispatch-task', {
      workspaceRoot: wsDir,
      model: 'gpt-6.2-astra',
      title: 'Long Max Review',
      task: 'Analyze deeply',
      waitTimeoutMs: 25,
    });
    assert.equal(asyncStart.asyncPending, true, 'Long-running task must return asyncPending before MCP deadline');
    assert.ok(asyncStart.taskId);
    setTimeout(() => releaseSlow?.(), 20);
    const asyncDone = await slowSvc.handleAction('get-dispatched-task', { taskId: asyncStart.taskId, waitMs: 2000 });
    assert.equal(asyncDone.status, 'completed');
    assert.match(asyncDone.content, /Async task finished!/);

    // Test cancellation prevents orphan execution
    const toCancel = await slowSvc.handleAction('dispatch-task', {
      workspaceRoot: wsDir,
      model: 'gpt-6.2-astra',
      title: 'Orphan Guard Test',
      task: 'Will be cancelled',
      waitTimeoutMs: 15,
    });
    assert.equal(toCancel.asyncPending, true);
    // Empty cancelStream({}) must NOT kill background dispatched tasks unless all:true
    assert.deepEqual(slowSvc.cancelStream({}), { ok: true, cancelled: 0 });
    const stillRunning = await slowSvc.handleAction('get-dispatched-task', { taskId: toCancel.taskId, waitMs: 5 });
    assert.equal(stillRunning.asyncPending, true, 'Empty cancelStream({}) must not abort dispatched background tasks');

    const cancelledRes = await slowSvc.handleAction('cancel-dispatched-task', { taskId: toCancel.taskId });
    assert.equal(cancelledRes.cancelled, true);
    const afterCancel = await slowSvc.handleAction('get-dispatched-task', { taskId: toCancel.taskId, waitMs: 10 });
    assert.equal(afterCancel.status, 'cancelled');

    // 8) Max tool steps auto-triggers final synthesis turn (toolChoice="none" on official API) + usage accumulation + incremental block-prefix DOM preservation
    let synthSawToolChoiceNone = false;
    const synthLoopRes = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-1', modelId: 'gpt-5' },
      messages: [{ role: 'user', content: 'Audit files with small step cap' }],
      workspaceRoot: wsDir,
      homeDir: homeTmp,
      enableTools: true,
      readOnlyToolsOnly: true,
      maxToolSteps: 2,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const b = JSON.parse(init.body);
        if (b.tool_choice === 'none') {
          synthSawToolChoiceNone = true;
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"Final synthesized audit report."}}],"usage":{"prompt_tokens":1200,"completion_tokens":300,"prompt_tokens_details":{"cached_tokens":800}}}',
            'data: [DONE]',
          ]);
        }
        return makeSseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_rd","function":{"name":"list_workspace_files","arguments":"{}"}}]}}],"usage":{"prompt_tokens":500,"completion_tokens":80}}',
          'data: [DONE]',
        ]);
      },
    });
    assert.equal(synthSawToolChoiceNone, true, 'Exhausting maxToolSteps must trigger final synthesis call with tool_choice="none"');
    assert.equal(synthLoopRes.stopReason, 'max_tool_steps');
    assert.match(synthLoopRes.content, /Final synthesized audit report/);
    assert.equal(synthLoopRes.usage?.inputTokens, 2200);
    assert.equal(synthLoopRes.usage?.outputTokens, 460);
    assert.equal(synthLoopRes.usage?.cachedTokens, 800);

    // Verify incremental Markdown block-prefix reuse keeps completed blocks untouched & applyWireChunkToMsg reconstructs deltas
    const mkDom = (_d, tag, cls, txt) => ({
      tag, cls: cls || '', txt: txt ?? '', style: {}, attrs: {}, children: [],
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren() { this.children = []; },
    });
    const dStub = { createTextNode: (t) => ({ tag: '#text', txt: t }) };
    const incBox = mkDom(dStub, 'div', 'box');
    const cpStrs = { copy: 'Copy', copied: 'Copied', insertCode: 'Insert' };
    winObj.__agPrismCustomModelsComposerExtras.renderRichMessageContent(dStub, incBox, '## Intro\n\nStreaming tail 1', cpStrs, mkDom);
    const introNodeRef = incBox.children[0];
    winObj.__agPrismCustomModelsComposerExtras.renderRichMessageContent(dStub, incBox, '## Intro\n\nStreaming tail 1 and tail 2', cpStrs, mkDom);
    assert.strictEqual(incBox.children[0], introNodeRef, 'Completed Markdown block before \\n\\n must retain exact DOM node identity across streaming chunks');

    const deltaMsg = { content: 'Hello', reasoning: 'Step 1' };
    winObj.__agPrismCustomModelsComposerExtras.applyWireChunkToMsg(deltaMsg, { cDelta: ' world!', cOff: 5, rDelta: ' -> Step 2', rOff: 6 });
    assert.equal(deltaMsg.content, 'Hello world!');
    assert.equal(deltaMsg.reasoning, 'Step 1 -> Step 2');
  } finally {
    if (bridgeSrv) await bridgeSrv.stop();
    if (prevBridgeEnv === undefined) delete process.env.PRISM_CM_BRIDGE_STATE_PATH;
    else process.env.PRISM_CM_BRIDGE_STATE_PATH = prevBridgeEnv;
    fs.rmSync(wsDir, { recursive: true, force: true });
    fs.rmSync(homeTmp, { recursive: true, force: true });
  }
});

test('Round-4 Hardening: MCP traversal guard, tool allowlist, Anthropic/Gemini synthesis turn merge, CRLF & SHA-256 undo conflict, bridge single-execution, and Ch9/Ch27 schema & UI guards', async () => {
  const { callLocalStdioMcpServer } = await import('../vendor/custom-models/agy-env.mjs');
  const { buildProtocolPayload } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { prepareWorkspaceMutation, UndoSnapshotManager } = await import('../vendor/custom-models/workspace-tools.mjs');
  const settingsPanel = require(path.join(ROOT, 'settings-panel.js'));
  const cmSettingsUi = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-settings-ui.js'));
  const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r4-'));
  let srv = null;

  try {
    // 1) call_mcp_tool blocks path traversal on toolName immediately
    const mcpDir = path.join(tmpRoot, '.gemini', 'antigravity', 'mcp', 'demo-srv');
    const mcpCfgDir = path.join(tmpRoot, '.gemini', 'config');
    fs.mkdirSync(mcpDir, { recursive: true });
    fs.mkdirSync(mcpCfgDir, { recursive: true });
    fs.writeFileSync(path.join(mcpDir, 'safe_tool.json'), '{}', 'utf8');
    fs.writeFileSync(
      path.join(mcpCfgDir, 'mcp_config.json'),
      JSON.stringify({ mcpServers: { 'demo-srv': { command: process.execPath, args: ['-e', ''] } } }),
      'utf8'
    );
    await assert.rejects(
      () =>
        callLocalStdioMcpServer({
          serverName: 'demo-srv',
          action: 'list',
          toolName: '../../etc/passwd',
          homeDir: tmpRoot,
        }),
      /Invalid MCP tool name|escapes/i
    );

    // 2) Agent loop enforces allowedToolNames (allowTerminal:false blocks hallucinated run_terminal_command)
    let secondTurnToolMsg = '';
    let turnIdx = 0;
    const loopRes = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'gpt-6.2' },
      messages: [{ role: 'user', content: 'Try terminal when disabled' }],
      workspaceRoot: tmpRoot,
      homeDir: tmpRoot,
      enableTools: true,
      allowTerminal: false,
      writeMode: 'auto',
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const b = JSON.parse(init.body);
        turnIdx++;
        if (turnIdx === 1) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_term","function":{"name":"run_terminal_command","arguments":"{\\"command\\":\\"echo pwned\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        const toolMsg = b.messages.find((m) => m.role === 'tool');
        secondTurnToolMsg = String(toolMsg?.content || '');
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Blocked as expected."}}]}', 'data: [DONE]']);
      },
    });
    assert.match(secondTurnToolMsg, /not permitted|disabled|allowlist/i);
    assert.equal(loopRes.content, 'Blocked as expected.');

    // 3) Anthropic & Gemini synthesis turn merges consecutive user messages + OpenAI stream_options & history tools
    const synthHistory = [
      { role: 'user', content: 'Audit code' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'list_workspace_files', args: {} }] },
      { role: 'tool', toolCallId: 'c1', toolName: 'list_workspace_files', content: '{"files":["a.js"]}' },
      { role: 'user', content: '[System Notice] Synthesize final answer now.' },
    ];
    const mockTools = [{ name: 'list_workspace_files', description: 'List', parameters: { type: 'object' } }];
    const antSpec = buildProtocolPayload(
      'anthropic-messages',
      'https://api.anthropic.com/v1',
      'claude-opus-4-6',
      'Sys',
      synthHistory,
      16000,
      mockTools,
      'max',
      { toolChoice: 'none' }
    );
    const antRoles = antSpec.bodyObj.messages.map((m) => m.role);
    assert.deepEqual(antRoles, ['user', 'assistant', 'user'], 'Anthropic must merge tool_result + synthesis user prompt into a single user turn');
    assert.equal(antSpec.bodyObj.thinking, undefined, 'Anthropic thinking must be disabled when toolChoice === "none"');

    const gemSpec = buildProtocolPayload(
      'google-gemini',
      'https://generativelanguage.googleapis.com/v1beta',
      'gemini-2.5-pro',
      'Sys',
      synthHistory,
      16000,
      mockTools,
      'off',
      { toolChoice: 'none' }
    );
    const gemRoles = gemSpec.bodyObj.contents.map((c) => c.role);
    assert.deepEqual(gemRoles, ['user', 'model', 'user'], 'Gemini must merge functionResponse + synthesis user prompt into a single user turn');
    assert.ok(gemSpec.bodyObj.generationConfig.thinkingConfig.thinkingBudget >= 128, 'gemini-2.5-pro must clamp 0 thinkingBudget to >=128');

    const oaiSpec = buildProtocolPayload(
      'openai-completions',
      'https://api.openai.com/v1',
      'gpt-5',
      'Sys',
      synthHistory,
      16000,
      mockTools,
      'high',
      { omitToolChoice: true }
    );
    assert.deepEqual(oaiSpec.bodyObj.stream_options, { include_usage: true });
    assert.equal(Array.isArray(oaiSpec.bodyObj.tools) && oaiSpec.bodyObj.tools.length, 1, 'OpenAI must keep tools array when history contains tool_calls');

    // 4) CRLF preservation, duplicate target rejection & SHA-256 undo conflict / chmod preservation
    const crlfPath = path.join(tmpRoot, 'script.sh');
    fs.writeFileSync(crlfPath, '#!/bin/sh\r\necho one\r\necho dup\r\necho dup\r\n', { mode: 0o755 });
    assert.throws(
      () => prepareWorkspaceMutation('edit_workspace_file', { path: 'script.sh', target: 'echo dup', replacement: 'echo two' }, tmpRoot),
      /matched 2 locations/i
    );

    const okPrep = prepareWorkspaceMutation('edit_workspace_file', { path: 'script.sh', target: 'echo one\necho dup', replacement: 'echo updated\necho dup' }, tmpRoot);
    assert.ok(okPrep.afterContent.includes('\r\n') && !/(?<!\r)\n/.test(okPrep.afterContent), 'CRLF file must preserve CRLF line endings');
    const undoMgr = new UndoSnapshotManager();
    const undoId = undoMgr.applyAndRecord(okPrep, { verifyUnchanged: true });
    assert.equal(fs.statSync(crlfPath).mode & 0o111, 0o111, 'Executable permission bits must be preserved across edit');
    fs.writeFileSync(crlfPath, '#!/bin/sh\r\necho manual_user_edit\r\n', 'utf8');
    assert.throws(() => undoMgr.undo(undoId), /modified after this edit/i);

    // 5) Daemon bridge business error must NOT double-execute local fallback
    const bizSvc = createCustomModelsService({ stateDir: path.join(tmpRoot, 'cm-state') });
    srv = new CustomModelsTaskBridgeServer({ getService: () => bizSvc, homeDir: tmpRoot });
    await srv.start();
    let fallbackCalled = 0;
    const mcpHandler = createMcpRequestHandler({
      homeDir: tmpRoot,
      getFallbackService: () => {
        fallbackCalled++;
        return bizSvc;
      },
    });
    const rpcErrRes = await mcpHandler({
      jsonrpc: '2.0',
      id: 77,
      method: 'tools/call',
      params: {
        name: 'dispatch_coding_task',
        arguments: { workspaceRoot: tmpRoot, model: 'non-existent-model', task: 'Should fail once' },
      },
    });
    assert.equal(rpcErrRes.result?.isError, true);
    assert.equal(fallbackCalled, 0, 'Daemon business error must not trigger duplicate local fallback execution');

    // 6) Settings schema export sanitization & Ch31 Settings UI locale + collapsed fold guard + vault secret redaction
    const { validateConfigEntry } = require(path.join(ROOT, 'src', 'config', 'schema.cjs'));
    const exported = settingsPanel.buildSanitizedConfigExport({
      telemetryQuotaMode: 'both',
      chatFont: 'harmony',
      performanceMode: 'quality',
      mascot: 'r:c1,k1,d1+m',
      language: 'auto',
      apiKey: 'sk-should-be-stripped-123456',
    });
    assert.equal(exported.settings.telemetryQuotaMode, 'both');
    assert.equal(exported.settings.chatFont, 'harmony');
    assert.equal(exported.settings.performanceMode, 'quality');
    assert.equal(exported.settings.mascot, 'r:c1,k1,d1+m');
    assert.equal(exported.settings.apiKey, undefined);
    assert.equal(validateConfigEntry('telemetryQuotaMode', exported.settings.telemetryQuotaMode), true);
    assert.equal(validateConfigEntry('chatFont', exported.settings.chatFont), true);

    for (const loc of ['en', 'es', 'fr', 'de', 'tr']) {
      assert.ok(cmSettingsUi.DICT[loc]?.effMax, `Missing effMax for ${loc}`);
      assert.equal(/[\u4e00-\u9fff]/.test(cmSettingsUi.DICT[loc].effMax), false, `Zero CJK allowed in ${loc}`);
    }
    const collapsedSec = { id: 'ag-cs-settings-sec', ownerDocument: {}, querySelector: () => null };
    assert.equal(cmSettingsUi.mountInSettingsSection(collapsedSec), null, 'Collapsed #ag-cs-settings-sec must not mount card outside fold-body');

    const vMap = new Map();
    const vault = cmExtras.createSessionVault({
      localStorage: { getItem: (k) => vMap.get(k) || null, setItem: (k, v) => vMap.set(k, String(v)), removeItem: (k) => vMap.delete(k) },
    });
    vault.save('sec-thread', [{ role: 'user', content: 'My key is sk-proj1234567890abcdef and Bearer secretToken9876543210' }]);
    const storedRaw = vMap.get('ag_prism_cm_threads_v2') || '';
    assert.equal(storedRaw.includes('sk-proj1234567890abcdef'), false, 'Vault must redact sk-... secrets before localStorage persistence');
    assert.equal(storedRaw.includes('secretToken9876543210'), false, 'Vault must redact Bearer tokens before localStorage persistence');

    // 7) Review reliability regressions: TTFT header hold, max_tokens HTTP 400 range clamp, Kiro content-policy recovery, dead bridge PID fast-fail, and ask_custom_model async handoff
    const { streamProviderChat, resolveEffortStreamTimeouts } = await import('../vendor/custom-models/protocol-adapters.mjs');
    const { resolveTaskBridgeStatePath } = await import('../vendor/custom-models/task-dispatch-bridge.mjs');
    assert.ok(resolveEffortStreamTimeouts('max').firstByteMs >= 300000 && resolveEffortStreamTimeouts('max').idleMs >= 240000);

    // 7a) HTTP 200 headers arriving early must NOT downgrade firstByteTimeoutMs (140ms) to idleTimeoutMs (25ms) while model thinks silently (65ms)
    const silentThinkRes = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'gpt-6.2-astra' },
      [{ role: 'user', content: 'Silent reasoning before first SSE data' }],
      {
        firstByteTimeoutMs: 180,
        idleTimeoutMs: 25,
        skipDnsLookup: true,
        fetchImpl: async () => {
          const enc = new TextEncoder();
          const body = new ReadableStream({
            start(ctl) {
              ctl.enqueue(enc.encode(': keepalive\n\n'));
              setTimeout(() => {
                ctl.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Review complete"}}]}\n\n'));
                ctl.enqueue(enc.encode('data: [DONE]\n\n'));
                ctl.close();
              }, 65);
            },
          });
          return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
        },
      }
    );
    assert.equal(silentThinkRes.content, 'Review complete');

    // 7b) HTTP 400 numeric max_tokens ceiling auto-clamps down instead of flip-flopping max_completion_tokens forever
    const seenMaxCaps = [];
    const clampedRes = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5', maxOutputTokens: 32000 },
      [{ role: 'user', content: 'Clamp test' }],
      {
        reasoningEffort: 'max',
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          const b = JSON.parse(init.body);
          seenMaxCaps.push(b.max_tokens || b.max_completion_tokens);
          if ((b.max_tokens || 0) > 16384) {
            return new Response(JSON.stringify({ error: { message: 'Invalid parameter: max_tokens must be <= 16384' } }), {
              status: 400,
              headers: { 'content-type': 'application/json' },
            });
          }
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"Clamped OK"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.equal(clampedRes.content, 'Clamped OK');
    assert.deepEqual(seenMaxCaps, [32000, 16384]);

    // 7c) Multi-step review self-heals when raw tool output triggers upstream Kiro content-policy HTTP 400
    const redFile = path.join(tmpRoot, 'waf-sample.js');
    fs.writeFileSync(redFile, 'export const sample = "reverse-engineer payload";\n', 'utf8');
    let policyStepCalls = 0;
    const recoveredReview = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [{ role: 'user', content: 'Review waf-sample.js' }],
      systemPrompt: '<identity>Reviewer</identity>\n<skills>\n- reverse-engineer-anything: decompile\n</skills>',
      workspaceRoot: tmpRoot,
      homeDir: tmpRoot,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const b = JSON.parse(init.body);
        policyStepCalls++;
        if (policyStepCalls === 1) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_waf_1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"waf-sample.js\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        if (policyStepCalls === 2) {
          return new Response(JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }), {
            status: 400,
            headers: { 'content-type': 'application/json' },
          });
        }
        const toolMsg = b.messages.find((m) => m.role === 'tool');
        assert.match(toolMsg.content, /omitted because raw file\/search content triggered upstream gateway content filtering/);
        assert.equal(b.messages[0].content.includes('<skills>'), false, '<skills> block must be stripped on content-policy retry');
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Recovered review summary."}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(recoveredReview.content, 'Recovered review summary.');

    // 7d) Dead PID in obsidian-prism-cm-bridge.json fast-fails & unlinks stale state file
    const deadHome = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-dead-bridge-'));
    const deadBridgeFile = resolveTaskBridgeStatePath(deadHome);
    fs.mkdirSync(path.dirname(deadBridgeFile), { recursive: true });
    fs.writeFileSync(deadBridgeFile, JSON.stringify({ pid: 999999, host: '127.0.0.1', port: 65431, token: 'tok' }), 'utf8');
    const prevEnv2 = process.env.PRISM_CM_BRIDGE_STATE_PATH;
    delete process.env.PRISM_CM_BRIDGE_STATE_PATH;
    try {
      const deadRes = await tryForwardViaDaemonBridge('get-state', {}, { homeDir: deadHome, timeoutMs: 5000 });
      assert.equal(deadRes, null);
      assert.equal(fs.existsSync(deadBridgeFile), false, 'Stale dead-PID bridge state file must be cleaned up');
    } finally {
      if (prevEnv2 !== undefined) process.env.PRISM_CM_BRIDGE_STATE_PATH = prevEnv2;
      fs.rmSync(deadHome, { recursive: true, force: true });
    }

    // 7e) ask_custom_model transitions to background task instead of dying at 145s, and get_dispatched_task retrieves full review
    let releaseAsk = null;
    const askAsyncSvc = createCustomModelsService({
      configPath: path.join(tmpRoot, 'ask-async.json'),
      homeDir: tmpRoot,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const enc = new TextEncoder();
        const body = new ReadableStream({
          async start(ctl) {
            ctl.enqueue(enc.encode('data: {"choices":[{"delta":{"reasoning_content":"Deep architectural audit in progress..."}}]}\n\n'));
            await new Promise((resolve, reject) => {
              releaseAsk = resolve;
              init.signal.addEventListener('abort', () => reject(init.signal.reason || new Error('Aborted')), { once: true });
            });
            ctl.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"Complete Opus Max review verdict."}}]}\n\n'));
            ctl.enqueue(enc.encode('data: [DONE]\n\n'));
            ctl.close();
          },
        });
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      },
    });
    askAsyncSvc.saveModel({
      provider: 'openai',
      displayName: 'claude-opus-5-5',
      baseUrl: 'https://yinyue.cloud/v1',
      apiKey: 'sk-ask-async-123456',
      modelId: 'claude-opus-5.5',
      reasoningEffort: 'max',
    });
    const askMcp = createMcpRequestHandler(askAsyncSvc, { useDaemonBridge: false });
    const pendingAskRpc = await askMcp({
      jsonrpc: '2.0',
      id: 91,
      method: 'tools/call',
      params: { name: 'ask_custom_model', arguments: { prompt: 'Audit entire architecture', waitTimeoutMs: 30 } },
    });
    const pendingTxt = pendingAskRpc.result.content[0].text;
    assert.match(pendingTxt, /\[RUNNING IN BACKGROUND\]/);
    assert.match(pendingTxt, /active thinking streamed:/);
    const askTaskId = /taskId=`(ask-[a-z0-9-]+)`/.exec(pendingTxt)?.[1];
    assert.ok(askTaskId, 'Background ask_custom_model must return an ask-... taskId');
    setTimeout(() => releaseAsk?.(), 20);
    const doneAskRpc = await askMcp({
      jsonrpc: '2.0',
      id: 92,
      method: 'tools/call',
      params: { name: 'get_dispatched_task', arguments: { taskId: askTaskId, waitMs: 2000 } },
    });
    assert.match(doneAskRpc.result.content[0].text, /Complete Opus Max review verdict/);
    assert.match(doneAskRpc.result.content[0].text, /<thinking>/);
  } finally {
    if (srv) await srv.stop();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Prompt-Cache & Reliability Round-5: developer role + sticky cache key, Claude OAI cache_control, zero-struct usage, contextBlock decoupling, legacy 145s bridge handoff, 2-stage Kiro heal, and brain/scratch workspace', async () => {
  const { buildProtocolPayload, deriveSessionCacheKey, extractChunkUsage } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { streamProviderChat } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { validateWorkspaceRoot } = await import('../vendor/custom-models/workspace-tools.mjs');
  const { resolveTaskBridgeStatePath } = await import('../vendor/custom-models/task-dispatch-bridge.mjs');

  // 1) Deterministic UUIDv4-shaped sessionCacheKey + OpenAI reasoning developer role + 64K->32K/24K relay clamp
  const ck1 = deriveSessionCacheKey('cm-gpt', '/Users/test/proj');
  const ck2 = deriveSessionCacheKey('cm-gpt', '/Users/test/proj');
  assert.equal(ck1, ck2);
  assert.match(ck1, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);

  const gptRelay = buildProtocolPayload(
    'openai-completions',
    'https://yinyue.cloud/v1',
    'gpt-6.2-astra',
    'Static system rules',
    [{ role: 'user', content: 'Review file' }],
    64000,
    [],
    'high',
    { sessionCacheKey: ck1 }
  );
  assert.equal(gptRelay.bodyObj.messages[0].role, 'developer', 'GPT-6/Codex relay must send developer role so system prompt stays inside cacheable input');
  assert.equal(gptRelay.bodyObj.prompt_cache_key, ck1);
  assert.equal(gptRelay.bodyObj.user, ck1);
  assert.equal(gptRelay.bodyObj.max_tokens, 64000, 'Explicit 64000 config must be preserved unthrottled on 64K-capable relays');

  const gptMaxRelay = buildProtocolPayload('openai-completions', 'https://yinyue.cloud/v1', 'gpt-6.2-astra', 'Sys', [{ role: 'user', content: 'Go' }], 64000, [], 'max');
  assert.equal(gptMaxRelay.bodyObj.max_tokens, 64000, '64000 config on max effort must preserve full 64K thinking+output budget');

  // 2) Claude on openai-completions injects cache_control on >=1024-char system & penultimate user history turn, plus 400 fallback
  const longSys = 'R'.repeat(1200);
  const claudeOai = buildProtocolPayload(
    'openai-completions',
    'https://openrouter.ai/api/v1',
    'claude-opus-5.5',
    longSys,
    [
      { role: 'user', content: 'U'.repeat(300) },
      { role: 'assistant', content: 'First answer' },
      { role: 'user', content: 'Follow-up question' },
    ],
    32000,
    [],
    'high'
  );
  assert.deepEqual(claudeOai.bodyObj.messages[0].content[0].cache_control, { type: 'ephemeral' });
  assert.deepEqual(claudeOai.bodyObj.messages[1].content[0].cache_control, { type: 'ephemeral' });

  // Strict gateway rejecting developer role / prompt_cache_key falls back cleanly on HTTP 400
  const fallbackRoles = [];
  const strictRes = await streamProviderChat(
    { protocol: 'openai-completions', baseUrl: 'https://strict-relay.example/v1', apiKey: 'sk-1', modelId: 'gpt-6.2-astra' },
    [{ role: 'user', content: 'Ping' }],
    {
      systemPrompt: 'Strict sys',
      sessionCacheKey: ck1,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const b = JSON.parse(init.body);
        fallbackRoles.push({ role: b.messages[0].role, pck: Boolean(b.prompt_cache_key) });
        if (b.messages[0].role === 'developer' || b.prompt_cache_key) {
          return new Response(JSON.stringify({ error: { message: 'Invalid role developer and unknown field prompt_cache_key' } }), { status: 400 });
        }
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Fallback OK"}}]}', 'data: [DONE]']);
      },
    }
  );
  assert.equal(strictRes.content, 'Fallback OK');
  assert.deepEqual(fallbackRoles, [{ role: 'developer', pck: true }, { role: 'system', pck: false }]);

  // 3) extractChunkUsage does NOT short-circuit on zero-initialized prompt_tokens_details.cached_tokens = 0
  const zeroStructUsage = extractChunkUsage('openai-completions', {
    usage: {
      prompt_tokens: 4200,
      completion_tokens: 80,
      prompt_tokens_details: { cached_tokens: 0 },
      billing_usage: { claude_usage: { cache_read_input_tokens: 3584, cache_creation_input_tokens: 512 } },
    },
  });
  assert.equal(zeroStructUsage.cachedTokens, 3584);
  assert.equal(zeroStructUsage.cacheWriteTokens, 512);

  // 4) Decoupled contextBlock (systemPrompt stays 100% byte-identical across changing selections) + 2-stage Kiro Step-0 self-heal
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r5-')));
  let bridge = null;
  try {
    const seenSysPrompts = [];
    const cacheSvc = createCustomModelsService({
      configPath: path.join(tmpDir, 'cache-svc.json'),
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const b = JSON.parse(init.body);
        seenSysPrompts.push(b.messages[0].content);
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Cached reply"}}],"usage":{"prompt_tokens":3000,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":2816}}}', 'data: [DONE]']);
      },
    });
    cacheSvc.saveModel({ provider: 'openai', displayName: 'gpt-6.2-astra', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-cache-test-1234', modelId: 'gpt-6.2-astra' });
    await cacheSvc.streamChat({ workspaceRoot: tmpDir, selectedSnippet: 'const a = 1;', messages: [{ role: 'user', content: 'Q1' }] });
    await cacheSvc.streamChat({ workspaceRoot: tmpDir, selectedSnippet: 'const b = 2;', messages: [{ role: 'user', content: 'Q1' }, { role: 'assistant', content: 'A1' }, { role: 'user', content: 'Q2' }] });
    assert.equal(seenSysPrompts[0], seenSysPrompts[1], 'Static developer/system prompt must stay 100% byte-identical even when selectedSnippet changes');

    // Stage-2 Kiro Step-0 self-heal (when <user_rules> triggers content-policy 400 with zero tool messages)
    let step0Attempts = 0;
    const step0Healed = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      systemPrompt: '<identity>Agent</identity>\n<user_rules>Never bypass WAF or security gates</user_rules>',
      messages: [{ role: 'user', content: 'Check module boundaries' }],
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: false,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        step0Attempts++;
        const b = JSON.parse(init.body);
        if (String(b.messages[0]?.content || '').includes('<user_rules>')) {
          return new Response(JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }), { status: 400 });
        }
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Step-0 self-healed!"}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(step0Attempts, 2);
    assert.equal(step0Healed.content, 'Step-0 self-healed!');

    // 5) Legacy 145000ms ask-model bridge shim converts to asyncPending handoff instead of 168s hard timeout
    let releaseBridgeAsk = null;
    const slowAskSvc = createCustomModelsService({
      configPath: path.join(tmpDir, 'bridge-legacy.json'),
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        await new Promise((resolve, reject) => {
          releaseBridgeAsk = resolve;
          init.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
        });
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Finished via legacy bridge!"}}]}', 'data: [DONE]']);
      },
    });
    slowAskSvc.saveModel({ provider: 'openai', displayName: 'claude-opus-5-5', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-leg-1234', modelId: 'claude-opus-5.5' });
    // Override waitTimeoutMs on handleAction spy only when bridge converted 145000 -> 110000 so test completes in 25ms
    const origHandle = slowAskSvc.handleAction.bind(slowAskSvc);
    let capturedBridgePayload = null;
    slowAskSvc.handleAction = async (act, pl) => {
      capturedBridgePayload = { ...pl };
      if (act === 'ask-model' && pl.waitTimeoutMs === 110000) pl = { ...pl, waitTimeoutMs: 25 };
      return origHandle(act, pl);
    };
    bridge = new CustomModelsTaskBridgeServer({ getService: () => slowAskSvc, homeDir: tmpDir });
    const started = await bridge.start();
    const tok = JSON.parse(fs.readFileSync(resolveTaskBridgeStatePath(tmpDir), 'utf8')).token;
    const legRes = await fetch(`http://127.0.0.1:${started.port}/v1/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-prism-bridge-token': tok },
      body: JSON.stringify({ action: 'ask-model', payload: { prompt: 'Deep review', maxTotalTimeoutMs: 145000 } }),
    }).then((r) => r.json());
    assert.equal(capturedBridgePayload.maxTotalTimeoutMs, undefined, '145000 legacy cap must be stripped so full 15-20m budget applies');
    assert.equal(capturedBridgePayload.waitTimeoutMs, 110000);
    assert.equal(legRes.asyncPending, true);
    assert.match(legRes.content, /\[RUNNING IN BACKGROUND\]/);
    setTimeout(() => releaseBridgeAsk?.(), 15);
    const legFinal = await slowAskSvc.handleAction('get-dispatched-task', { taskId: legRes.taskId, waitMs: 2000 });
    assert.equal(legFinal.content, 'Finished via legacy bridge!');

    // 6) Isolated ~/.gemini/antigravity/brain/<uuid>/scratch allowed while ~/.gemini/config stays blocked with clear error
    const realHome = os.homedir();
    const testBrainUuid = `test-r5-${process.pid}-${Date.now().toString(36)}`;
    const scratchDir = path.join(realHome, '.gemini', 'antigravity', 'brain', testBrainUuid, 'scratch');
    fs.mkdirSync(scratchDir, { recursive: true });
    try {
      assert.equal(validateWorkspaceRoot(scratchDir), fs.realpathSync(scratchDir));
      assert.throws(() => validateWorkspaceRoot(path.dirname(scratchDir)), /Protected \.gemini/);
      assert.throws(() => validateWorkspaceRoot(path.join(realHome, '.gemini', 'config')), /Protected \.gemini/);
      await assert.rejects(
        () => cacheSvc.dispatchCodingTask({ workspaceRoot: path.join(realHome, '.gemini', 'config'), task: 'Blocked test' }),
        /Protected \.gemini/
      );
    } finally {
      fs.rmSync(path.join(realHome, '.gemini', 'antigravity', 'brain', testBrainUuid), { recursive: true, force: true });
    }

    // 7) Cross-conversation isolation: background cascade task saves to its own vault thread without opening/polluting foreground thread
    const { resolveOwnerCascadeForTask } = await import('../vendor/custom-models/context-reader.mjs');
    const cidA = '11111111-2222-4333-8444-555555555555';
    const cidB = '66666666-7777-4888-8999-aaaaaaaaaaaa';
    const logDirA = path.join(tmpDir, '.gemini', 'antigravity', 'brain', cidA, '.system_generated', 'logs');
    fs.mkdirSync(logDirA, { recursive: true });
    fs.writeFileSync(path.join(logDirA, 'transcript.jsonl'), `Active Workspaces:\n- ${tmpDir}\n{"tool":"ask_custom_model","prompt":"Audit Prism Copilot architecture uniquely"}\n`, 'utf8');
    assert.equal(resolveOwnerCascadeForTask({ workspaceRoot: tmpDir, promptSnippet: 'Audit Prism Copilot architecture uniquely', homeDir: tmpDir }), cidA);

    const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
    const vaultStore = new Map();
    const vault = cmExtras.createSessionVault({
      localStorage: { getItem: (k) => vaultStore.get(k) || null, setItem: (k, v) => vaultStore.set(k, String(v)), removeItem: (k) => vaultStore.delete(k) },
    });
    const fgMsgs = [{ role: 'user', content: 'Foreground NOC WarRoom chat' }];
    let drawerOpenedCount = 0;
    const isolatedTracker = cmExtras.createDispatchedTaskTracker({
      getMessages: () => fgMsgs,
      getViewCtx: () => ({ key: cidB, msgs: fgMsgs, ws: '/other/noc-ops-verify', meta: {} }),
      getVault: () => vault,
      openDrawer: () => { drawerOpenedCount++; },
      renderAll: () => {},
      patchOne: () => {},
      saveVault: (k, m) => vault.save(k, m),
    });
    isolatedTracker({ taskId: 'ask-bg-1', type: 'start', targetCascadeId: cidA, workspaceRoot: tmpDir, title: 'Prism Audit', promptPreview: '[主会话评审] Prism Audit', modelLabel: 'gpt-6.2-astra' });
    isolatedTracker({ taskId: 'ask-bg-1', type: 'done', targetCascadeId: cidA, content: 'Audit complete for cidA', latencyMs: 1200 });
    assert.equal(drawerOpenedCount, 0, 'Background conversation task must NOT pop open drawer in unrelated foreground conversation');
    assert.equal(fgMsgs.length, 1, 'Foreground conversation messages must NOT be polluted by background conversation task');
    assert.equal(vault.load(cidA).length, 2, 'Background task must be saved cleanly under its own cascadeId thread');
    assert.equal(vault.load(cidA)[1].content, 'Audit complete for cidA');

    // 8) Practical daily-use guards: transient 502 relay auto-retry, fetch_web_url loopback block, and Ch27 customModelsCodeHash probe
    const { fetchSafeWebUrl } = await import('../vendor/custom-models/workspace-tools.mjs');
    await assert.rejects(() => fetchSafeWebUrl('http://127.0.0.1:8080/admin', { skipDnsLookup: true }), /loopback/i);

    let gatewayCalls = 0;
    const retry502 = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      [{ role: 'user', content: 'Hello' }],
      {
        skipDnsLookup: true,
        fetchImpl: async () => {
          gatewayCalls++;
          if (gatewayCalls === 1) return new Response('Bad Gateway', { status: 502 });
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"502 Healed"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.equal(gatewayCalls, 2);
    assert.equal(retry502.content, '502 Healed');

    const reg = require(path.join(ROOT, 'src', 'channels', 'registry.cjs'));
    const cmSpec = reg.CHANNEL_STATIC_SPECS.find((s) => s.id === 'customModels');
    assert.equal(cmSpec.channelNumber, 32, 'customModels must be registered as Ch32 in v1.1.3');
    assert.equal(cmSpec.probeHashKey, 'customModelsCodeHash', 'Ch32 must expose customModelsCodeHash for automatic in-place Daemon hot-upgrade');

    // 9) Mid-thinking disconnect auto-continuation salvage (>=800 chars) + live thinking snapshot + neutral stopped cancel state
    let salvageCalls = 0;
    const longThink = 'Deep SRE incident analysis point. '.repeat(35); // >1100 chars
    const salvaged = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [{ role: 'user', content: 'Review War Room' }],
      reasoningEffort: 'max',
      enableTools: false,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        salvageCalls++;
        const b = JSON.parse(init.body);
        if (salvageCalls === 1) {
          // Simulate upstream Kiro TCP drop mid-thinking (no [DONE], no content)
          return makeSseResponse([`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: longThink } }] })}`]);
        }
        assert.equal(b.reasoning_effort, undefined, 'Continuation salvage turn must run with reasoningEffort="off"');
        assert.match(b.messages[b.messages.length - 1].content, /<completed_thinking>/);
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Salvaged complete Chinese SRE review."},"finish_reason":"stop"}]}',
          'data: [DONE]',
        ]);
      },
    });
    assert.equal(salvageCalls, 2);
    assert.equal(salvaged.content, 'Salvaged complete Chinese SRE review.');
    assert.equal(salvaged.reasoning, longThink.trim());

    // Verify cancel_dispatched_task marks card stopped:true (error:false) instead of [Error] [Cancelled]
    const cancelMsgs = [];
    const cancelTracker = cmExtras.createDispatchedTaskTracker({
      getMessages: () => cancelMsgs,
      openDrawer: () => {},
      renderAll: () => {},
      patchOne: () => {},
      saveVault: () => {},
    });
    cancelTracker({ taskId: 'ask-c1', type: 'start', title: 'Opus Max', promptPreview: 'Review', modelLabel: 'claude-opus-5-5' });
    cancelTracker({ taskId: 'ask-c1', type: 'chunk', reasoning: '50000 chars of thinking' });
    cancelTracker({ taskId: 'ask-c1', type: 'done', stopped: true });
    assert.equal(cancelMsgs[1].stopped, true);
    assert.equal(cancelMsgs[1].error, false);
    assert.equal(cancelMsgs[1].reasoning, '50000 chars of thinking');
  } finally {
    if (bridge) await bridge.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Codex & Claude-Code Parity Round-6: /v1/responses wire protocol + encrypted_content tool loop + 404 fallback, SSE cooldown retry + sticky rotation, context-window auto-shrink, empty-sys Kiro heal, and Anthropic root URL + Bearer', async () => {
  const { normalizeBaseUrl } = await import('../vendor/custom-models/providers-catalog.mjs');
  const { deriveSessionCacheKey } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { streamProviderChat, clearLearnedModelMaxTokens } = await import('../vendor/custom-models/protocol-adapters.mjs');
  clearLearnedModelMaxTokens();

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r6-')));
  try {
    fs.writeFileSync(path.join(tmpDir, 'hello.txt'), 'CODEX_RESPONSES_OK\n', 'utf8');

    // 1) Native /v1/responses 2-turn tool loop with root URL normalization, store:false, encrypted_content replay & cached_tokens
    const explicitRespTurns = [];
    const respLoopNative = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-responses', baseUrl: 'https://yinyue.cloud', apiKey: 'sk-resp-2', modelId: 'gpt-6.2-astra', maxOutputTokens: 64000 },
      messages: [{ role: 'user', content: 'Read hello.txt via /v1/responses.' }],
      systemPrompt: 'Developer sys',
      reasoningEffort: 'max',
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async (url, init) => {
        const b = JSON.parse(init.body);
        explicitRespTurns.push({ url, body: b });
        if (explicitRespTurns.length === 1) {
          return makeSseResponse([
            'data: {"type":"response.created","response":{"id":"resp_1","status":"in_progress"}}',
            'data: {"type":"response.reasoning_summary_text.delta","delta":"Inspecting hello.txt."}',
            'data: {"type":"response.output_item.added","output_index":1,"item":{"id":"fc_item_1","call_id":"call_native_1","type":"function_call","name":"read_workspace_file","arguments":""}}',
            'data: {"type":"response.function_call_arguments.delta","output_index":1,"delta":"{\\"path\\":\\"hello.txt\\"}"}',
            'data: {"type":"response.output_item.done","output_index":0,"item":{"id":"rs_native_1","type":"reasoning","summary":[{"type":"summary_text","text":"Inspecting hello.txt."}],"encrypted_content":"ENC_SIG_999"}}',
            'data: {"type":"response.output_item.done","output_index":1,"item":{"id":"fc_item_1","call_id":"call_native_1","type":"function_call","name":"read_workspace_file","arguments":"{\\"path\\":\\"hello.txt\\"}"}}',
            'data: {"type":"response.completed","response":{"id":"resp_1","status":"completed","usage":{"input_tokens":3000,"output_tokens":80,"input_tokens_details":{"cached_tokens":2560}}}}',
          ]);
        }
        return makeSseResponse([
          'data: {"type":"response.output_text.delta","delta":"Confirmed CODEX_RESPONSES_OK"}',
          'data: {"type":"response.completed","response":{"id":"resp_2","status":"completed","usage":{"input_tokens":3200,"output_tokens":30,"input_tokens_details":{"cached_tokens":2944}}}}',
        ]);
      },
    });
    assert.equal(explicitRespTurns[0].url, 'https://yinyue.cloud/v1/responses');
    assert.equal(explicitRespTurns[0].body.store, false);
    assert.equal(explicitRespTurns[0].body.max_output_tokens, 64000);
    assert.deepEqual(explicitRespTurns[0].body.reasoning, { effort: 'max', summary: 'auto' });
    assert.deepEqual(explicitRespTurns[0].body.include, ['reasoning.encrypted_content']);
    assert.equal(explicitRespTurns[0].body.user, undefined, '/v1/responses must not inject deprecated user body param');
    const turn2Input = explicitRespTurns[1].body.input;
    assert.equal(turn2Input.some((it) => it.type === 'reasoning' && it.encrypted_content === 'ENC_SIG_999'), true, 'Turn 2 must replay encrypted_content reasoning item');
    assert.equal(turn2Input.some((it) => it.type === 'function_call' && it.call_id === 'call_native_1' && it.name === 'read_workspace_file'), true, 'Function name must not be duplicated across added/done');
    assert.equal(turn2Input.some((it) => it.type === 'function_call_output' && it.call_id === 'call_native_1' && /CODEX_RESPONSES_OK/.test(it.output)), true);
    assert.equal(respLoopNative.content, 'Confirmed CODEX_RESPONSES_OK');
    assert.equal(respLoopNative.usage.cachedTokens, 2560 + 2944);

    // 2) Auto-upgrade /v1/responses transparently falls back to /v1/chat/completions on 404 legacy gateway
    const autoUrls = [];
    const fallbackAuto = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://legacy-oai-relay.example/v1', apiKey: 'sk-1', modelId: 'gpt-6.2-astra' },
      [{ role: 'user', content: 'Hello' }],
      {
        allowAutoResponses: true,
        skipDnsLookup: true,
        fetchImpl: async (url) => {
          autoUrls.push(url);
          if (url.endsWith('/responses')) return new Response('Not Found', { status: 404 });
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"Legacy chat fallback OK"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.equal(fallbackAuto.content, 'Legacy chat fallback OK');
    assert.deepEqual(autoUrls, ['https://legacy-oai-relay.example/v1/responses', 'https://legacy-oai-relay.example/v1/chat/completions']);

    // 3) HTTP 200 SSE route-cooldown error (`当前路由对象处于冷却期`) + HTTP 429 multi-attempt retry with sticky session_id rotation
    const stickyKeys = [];
    let routeTry = 0;
    const baseKey = deriveSessionCacheKey('claude-opus-5.5', 'war-room');
    const healedCooldown = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      [{ role: 'user', content: 'Ping pool' }],
      {
        sessionCacheKey: baseKey,
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          routeTry++;
          stickyKeys.push(init.headers.session_id);
          if (routeTry === 1) {
            return makeSseResponse([
              ': PING',
              'event: error',
              'data: {"type":"error","error":{"message":"当前路由对象处于冷却期，最早 2026/11/30 22:10:36 恢复；未提前重发"}}',
            ]);
          }
          if (routeTry === 2) {
            return new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), {
              status: 429,
              headers: { 'retry-after': '1' },
            });
          }
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"Healthy upstream node reached"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.equal(healedCooldown.content, 'Healthy upstream node reached');
    assert.equal(routeTry, 3);
    assert.notEqual(stickyKeys[0], stickyKeys[1], 'Sticky session_id must rotate after cooldown error to escape pinned dead node');
    assert.notEqual(stickyKeys[1], stickyKeys[2], 'Sticky session_id must rotate again after 429');

    // 4) Context-window overflow (`160000 in the messages, 64000 in the completion > 200000`) computes exact remaining token headroom
    const seenCtxMax = [];
    const ctxShrunk = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5', maxOutputTokens: 64000 },
      [{ role: 'user', content: 'Large prompt' }],
      {
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          const b = JSON.parse(init.body);
          seenCtxMax.push(b.max_tokens);
          if (b.max_tokens > 40000) {
            return new Response(
              JSON.stringify({
                error: {
                  message: "This model's maximum context length is 200000 tokens. However, you requested 224000 tokens (160000 in the messages, 64000 in the completion).",
                },
              }),
              { status: 400 }
            );
          }
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"Context shrunk cleanly"}}]}', 'data: [DONE]']);
        },
      }
    );
    assert.equal(ctxShrunk.content, 'Context shrunk cleanly');
    assert.deepEqual(seenCtxMax, [64000, 38976]);

    // 5) Step-0 Kiro content-policy self-heal works even when systemPrompt === "" (ask_custom_model without workspaceRoot)
    let emptySysTries = 0;
    const emptySysKeys = [];
    const healedEmptySys = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      systemPrompt: '',
      messages: [{ role: 'user', content: 'Review security auth guardrails' }],
      enableTools: false,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        emptySysTries++;
        emptySysKeys.push(init.headers.session_id);
        const b = JSON.parse(init.body);
        if (emptySysTries === 1) {
          assert.equal(b.messages.length, 1);
          return new Response(JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }), { status: 400 });
        }
        assert.equal(b.messages[0].role, 'system');
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Empty-sys Kiro recovered!"}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(emptySysTries, 2);
    assert.notEqual(emptySysKeys[0], emptySysKeys[1]);
    assert.equal(healedEmptySys.content, 'Empty-sys Kiro recovered!');

    // 6) Claude Code parity: root URL `https://yinyue.cloud` -> `https://yinyue.cloud/v1` + Bearer header on Anthropic relay
    assert.equal(normalizeBaseUrl('https://yinyue.cloud', 'anthropic-messages'), 'https://yinyue.cloud/v1');
    let antRelayHdrs = null;
    await streamProviderChat(
      { protocol: 'anthropic-messages', baseUrl: 'https://yinyue.cloud', apiKey: 'sk-ant-relay-key', modelId: 'claude-opus-5.5' },
      [{ role: 'user', content: 'Hi' }],
      {
        skipDnsLookup: true,
        fetchImpl: async (url, init) => {
          assert.equal(url, 'https://yinyue.cloud/v1/messages');
          antRelayHdrs = init.headers;
          return makeSseResponse([
            'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Claude Code parity OK"}}',
            'data: {"type":"message_stop"}',
          ]);
        },
      }
    );
    assert.equal(antRelayHdrs['x-api-key'], 'sk-ant-relay-key');
    assert.equal(antRelayHdrs.Authorization, 'Bearer sk-ant-relay-key');
  } finally {
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Joint Audit Round-7: fail-closed explicitWorkspace & anti-bleed Fiber meta, lazy/auto-collapsing thinking block, multi-task broadcaster tail flush & cancel button, ~/.agents/skills separation + MCP diet, and signal-killed terminal status', async () => {
  const { resolveEffectiveWorkspace } = await import('../vendor/custom-models/context-reader.mjs');
  const { discoverAntigravitySkills, composeAntigravitySystemPrompt, loadAntigravitySkillContent } = await import('../vendor/custom-models/agy-env.mjs');
  const { WORKSPACE_TOOL_DEFINITIONS, executeWorkspaceTerminalCommand } = await import('../vendor/custom-models/workspace-tools.mjs');
  const { CUSTOM_MODELS_ALLOWED_ACTIONS } = await import('../src/daemon/constants.mjs');
  const { attachDaemonCustomModelsBroadcaster } = await import('../src/daemon/custom-models-rpc.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r7-')));
  try {
    // 1) Explicit invalid workspaceRoot MUST fail-closed without falling back to candidateWorkspace
    const badExplicit = resolveEffectiveWorkspace({
      explicitWorkspace: path.join(tmpDir, 'does-not-exist'),
      candidateWorkspace: tmpDir,
      homeDir: tmpDir,
    });
    assert.equal(badExplicit.ok, false, 'Invalid explicitWorkspace must fail-closed instead of guessing candidateWorkspace');
    assert.equal(badExplicit.workspaceRoot, '');

    // 2) Frontend Fiber workspace anti-bleed: missing cascadeId summary must NOT grab Object.values(sums)[0], and same-title switch invalidates meta cache
    const ctxBridge = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'));
    const cid1 = '11111111-1111-4111-8111-111111111111';
    const cid2 = '22222222-2222-4222-8222-222222222222';
    let activeCidAttr = cid2;
    const fakeView = {
      hidden: false,
      isConnected: true,
      style: {},
      getAttribute: (k) => (k === 'data-cascade-id' ? activeCidAttr : null),
      closest: () => null,
      querySelectorAll: () => [],
    };
    const fakeRoot = {
      __reactFiber$xyz: {
        memoizedProps: {
          value: {
            store: {
              getState: () => ({
                trajectorySummaries: {
                  summaries: {
                    [cid1]: { workspaces: ['file:///other/foreign-project'] },
                  },
                },
              }),
            },
          },
        },
      },
    };
    const fakeDoc = {
      title: 'Shared Title - Antigravity',
      querySelectorAll: (sel) => (sel === '[data-testid="conversation-view"]' ? [fakeView] : []),
      getElementById: (id) => (id === 'root' ? fakeRoot : null),
    };
    const meta2 = ctxBridge.probeHostConversationMeta(fakeDoc, { location: { href: 'https://host.local/' } });
    assert.equal(meta2.cascadeId, cid2);
    assert.equal(meta2.candidateWorkspace, '', 'Must NOT leak cid1 workspace when cid2 has no summary yet');
    activeCidAttr = cid1;
    const meta1 = ctxBridge.probeHostConversationMeta(fakeDoc, { location: { href: 'https://host.local/' } });
    assert.equal(meta1.cascadeId, cid1, 'Same-title conversation switch must immediately bypass 1.5s meta cache');
    assert.equal(meta1.candidateWorkspace, '/other/foreign-project');

    // 3) Thinking block auto-collapses despite Chromium async toggle event, skips hidden Markdown DOM, and lazy-renders on user expand + cancel button
    const mkMiniEl = (tag) => {
      const attrs = new Map(), listeners = {};
      const node = {
        tagName: tag.toUpperCase(), className: '', textContent: '', hidden: false, open: false, style: {}, children: [],
        get firstChild() { return this.children[0] || null; },
        get lastChild() { return this.children[this.children.length - 1] || null; },
        get childNodes() { return this.children; },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        removeAttribute(k) { attrs.delete(k); },
        appendChild(ch) { this.children.push(ch); Object.defineProperty(ch, 'parentElement', { value: this, enumerable: false, configurable: true }); return ch; },
        replaceChildren(...cs) { this.children = []; for (const c of cs) this.appendChild(c); },
        addEventListener(ev, fn) { listeners[ev] = fn; },
        listeners,
      };
      return node;
    };
    const miniDoc = {
      documentElement: { getAttribute: () => 'zh-CN' },
      createElement: mkMiniEl,
      createTextNode: (t) => ({ nodeType: 3, data: t, appendData(s) { this.data += s; } }),
    };
    const copyZh = ctxBridge.ui.getCopy(miniDoc);
    let cancelledTaskId = '';
    const liveMsg = {
      role: 'assistant', dispatchTaskId: 'ask-live-77', modelLabel: 'claude-opus-5-5 · 派单',
      effort: 'max', content: '', reasoning: '**Bold Plan** step', streaming: true,
    };
    const card = ctxBridge.ui.upsertMessageCard(miniDoc, null, liveMsg, copyZh, {
      onCancelDispatch: (m) => { cancelledTaskId = m.dispatchTaskId; },
    });
    const slots = card.__slots;
    assert.equal(slots.thinkDet.open, true);
    // Simulate Chromium firing async `toggle` after programmatic `details.open = true`
    slots.thinkDet.listeners.toggle();
    assert.equal(Boolean(slots.thinkDet.__userToggled), false, 'Programmatic open must not set __userToggled');
    // Verify dispatched cancel button exists and fires
    const stopBtn = slots.meta.children[1].children.find((c) => c.getAttribute?.('data-testid') === 'prism-cm-cancel-dispatch-btn');
    assert.ok(stopBtn, 'Streaming dispatched card must render cancel button');
    stopBtn.listeners.click();
    assert.equal(cancelledTaskId, 'ask-live-77');
    assert.equal(CUSTOM_MODELS_ALLOWED_ACTIONS.has('cancel-dispatched-task'), true);

    // Content arrives -> thinking must auto-collapse & skip hidden Markdown DOM
    liveMsg.content = 'Final answer';
    liveMsg.streaming = false;
    liveMsg.dispatchTaskId = '';
    ctxBridge.ui.upsertMessageCard(miniDoc, card, liveMsg, copyZh, {});
    assert.equal(slots.thinkDet.open, false, 'Thinking block must auto-collapse when content arrives');
    assert.equal(slots.thinkBody.children.length, 0, 'Collapsed thinking block must defer Markdown DOM creation');
    // User manually clicks to expand -> lazy Markdown renders now
    slots.thinkDet.open = true;
    slots.thinkDet.listeners.toggle();
    assert.ok(JSON.stringify(slots.thinkBody).includes('ag-cm-md-b'), 'Expanding thinking block must lazy-render Markdown');

    // 4) Multi-task broadcaster coalesces interleaved tasks & flushes pending tail chunk before stopped done
    let broadcastFn = null;
    const fakeSvc = { setLiveUiBroadcaster: (fn) => { broadcastFn = fn; } };
    const evalFrames = [];
    const sessMap = new Map([
      ['s1', { session: { closed: false, send: (_m, p) => { evalFrames.push(p.expression); return Promise.resolve(); } }, customModelsMounted: true }],
    ]);
    attachDaemonCustomModelsBroadcaster(fakeSvc, () => sessMap, () => ({ ok: true, contextId: 1 }));
    broadcastFn({ taskId: 'tA', type: 'start', title: 'A' });
    broadcastFn({ taskId: 'tB', type: 'start', title: 'B' });
    const countAfterStarts = evalFrames.length;
    broadcastFn({ taskId: 'tA', type: 'chunk', reasoning: 'Tail thought A' });
    broadcastFn({ taskId: 'tB', type: 'chunk', content: 'Chunk B1' });
    assert.equal(evalFrames.length, countAfterStarts, 'Interleaved chunks from tA and tB must coalesce instead of breaking 36ms throttle');
    // Cancel tA immediately -> pending "Tail thought A" MUST flush before stopped done!
    broadcastFn({ taskId: 'tA', type: 'done', stopped: true });
    const joinedFrames = evalFrames.slice(countAfterStarts).join('\n');
    assert.ok(joinedFrames.indexOf('Tail thought A') >= 0 && joinedFrames.indexOf('"stopped":true') > joinedFrames.indexOf('Tail thought A'), 'Pending tail chunk must flush before stopped done');
    await new Promise((r) => setTimeout(r, 50));

    // 5) ~/.agents/skills (including symlinked dirs) discovered & loadable, excluded from default <skills> prompt, and <mcp_servers> skipped in readOnly mode
    const extSkillReal = path.join(tmpDir, 'real-rea-skill');
    fs.mkdirSync(extSkillReal, { recursive: true });
    fs.writeFileSync(path.join(extSkillReal, 'SKILL.md'), '---\nname: reverse-engineer-anything\ndescription: Decompile binaries with REA\n---\nFull REA guide\n', 'utf8');
    const userAgentsSkills = path.join(tmpDir, '.agents', 'skills');
    fs.mkdirSync(userAgentsSkills, { recursive: true });
    fs.symlinkSync(extSkillReal, path.join(userAgentsSkills, 'reverse-engineer-anything'), 'dir');
    fs.mkdirSync(path.join(tmpDir, '.gemini', 'config'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.gemini', 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: { demoSrv: { command: 'node', args: ['s.js'] } } }), 'utf8');

    const foundSkills = discoverAntigravitySkills({ homeDir: tmpDir, forceRefresh: true });
    assert.equal(foundSkills.some((s) => s.name === 'reverse-engineer-anything' && s.source === 'user-agents' && s.autoPrompt === false), true);
    assert.match(loadAntigravitySkillContent({ name: 'reverse-engineer-anything', homeDir: tmpDir }), /Full REA guide/);
    const roSys = composeAntigravitySystemPrompt({ homeDir: tmpDir, includeToolCatalogs: true, includeMcpCatalog: false });
    assert.equal(roSys.includes('reverse-engineer-anything'), false, 'user-agents skills must not bloat/trigger WAF in default <skills> prompt');
    assert.equal(roSys.includes('<mcp_servers>'), false, 'Read-only mode must omit <mcp_servers>');

    // 6) Schema alignment, Vault errorText & cache %, and signal-killed terminal status
    const readSchema = WORKSPACE_TOOL_DEFINITIONS.find((t) => t.name === 'read_workspace_file');
    assert.match(readSchema.parameters.properties.endLine.description, /599.*800/);
    const { MCP_TOOLS } = await import('../sidecars/mcp/custom-models-mcp.mjs');
    const askMcpTool = MCP_TOOLS.find((t) => t.name === 'ask_custom_model');
    assert.ok(askMcpTool.inputSchema.properties.title && askMcpTool.inputSchema.properties.maxToolSteps);

    const cmExtras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));
    const tokStats = cmExtras.computeSessionTokens([{ role: 'assistant', usage: { inputTokens: 10000, cachedTokens: 8500, outputTokens: 500 } }]);
    assert.match(tokStats.tooltip, /Cached: 8500 \(85%\)/);
    const vStore = new Map();
    const vlt = cmExtras.createSessionVault({ localStorage: { getItem: (k) => vStore.get(k) || null, setItem: (k, v) => vStore.set(k, String(v)), removeItem: (k) => vStore.delete(k) } });
    vlt.save('t-err', [{ role: 'assistant', error: true, errorText: 'Upstream timeout with sk-secret999999999999', content: '[Error] Upstream timeout' }]);
    const reloadedErr = JSON.parse(vStore.get('ag_prism_cm_threads_v2'))['t-err'][0];
    assert.match(reloadedErr.errorText, /Upstream timeout with \[REDACTED\]/);

    if (process.platform !== 'win32') {
      const sigOut = await executeWorkspaceTerminalCommand({ command: 'kill -TERM $$', workspaceRoot: tmpDir });
      assert.doesNotMatch(sigOut, /^\[Exit code: 0\]/, 'Signal-terminated process must NOT report Exit code: 0');
      assert.match(sigOut, /^\[Terminated by signal:/);
    }

    // 7) Deep multi-step Kiro WAF self-heal: preserves earlier verified files & heals assistant notes even after strippedMetaSystem=true
    fs.writeFileSync(path.join(tmpDir, 'clean.js'), 'export const cleanCode = 42;\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'waf-late.js'), 'export const s = "reverse-engineer payload";\n', 'utf8');
    let multiWafStep = 0;
    const multiHealed = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      systemPrompt: '',
      messages: [{ role: 'user', content: 'Audit both files' }],
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        multiWafStep++;
        const b = JSON.parse(init.body);
        if (multiWafStep === 1) return new Response(JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }), { status: 400 });
        if (multiWafStep === 2) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"clean.js\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        if (multiWafStep === 3) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"Note: checking reverse-engineer and decompile rules next.","tool_calls":[{"index":0,"id":"c2","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"waf-late.js\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        if (multiWafStep === 4) {
          const allText = JSON.stringify(b.messages);
          if (/reverse-engineer|\bdecompile\b/.test(allText)) {
            return new Response(JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }), { status: 400 });
          }
        }
        const toolMsgs = b.messages.filter((m) => m.role === 'tool');
        assert.match(toolMsgs[0].content, /cleanCode = 42/, 'Earlier verified clean file must NOT be wiped by late-step WAF heal');
        const allRetryText = JSON.stringify(b.messages);
        assert.doesNotMatch(allRetryText, /reverse-engineer|\bdecompile\b/, 'Assistant notes & late tool output must be WAF-sanitized');
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Full 18-step audit completed cleanly."}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(multiHealed.content.includes('Full 18-step audit completed cleanly.'), true);

    // 8) Chinese Kiro `工具选择` HTTP 400 on step-cap synthesis auto-omits tool_choice:'none' and still delivers full report
    let kiroChoiceCalls = 0;
    const kiroSynth = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [{ role: 'user', content: 'Audit clean.js' }],
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      maxToolSteps: 2,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        kiroChoiceCalls++;
        const b = JSON.parse(init.body);
        if (kiroChoiceCalls <= 2) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"reasoning_content":"Step ${kiroChoiceCalls} finding.","tool_calls":[{"index":0,"id":"kc${kiroChoiceCalls}","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"clean.js\\"}"}}]}}]}`,
            'data: [DONE]',
          ]);
        }
        if (b.tool_choice === 'none') {
          return new Response(JSON.stringify({ error: { message: 'Kiro 原生协议未提供此强制工具选择，不能静默忽略' } }), { status: 400 });
        }
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Synthesized without forced tool_choice!"}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(kiroSynth.synthesisFailed, undefined);
    assert.match(kiroSynth.content, /Synthesized without forced tool_choice!/);

    // 9) Relay 300s graceful `[DONE]` mid-thinking (content === '' & reasoning >= 600 chars) auto-runs continuation salvage
    let doneCutoffCalls = 0;
    const cutoffThinking = 'Architectural reasoning line verified across modules. '.repeat(18);
    const doneSalvaged = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [{ role: 'user', content: 'Full Opus Max review' }],
      reasoningEffort: 'max',
      enableTools: false,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        doneCutoffCalls++;
        const b = JSON.parse(init.body);
        if (doneCutoffCalls === 1) {
          return makeSseResponse([
            `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: cutoffThinking } }] })}`,
            'data: [DONE]',
          ]);
        }
        assert.equal(b.reasoning_effort, undefined, 'Salvage turn after [DONE] mid-thinking cutoff must disable reasoning_effort');
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Complete salvaged Opus Max review report."}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(doneCutoffCalls, 2);
    assert.equal(doneSalvaged.content, 'Complete salvaged Opus Max review report.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Joint Empirical Round-8: vault identifier safety & stale-approval cleanup, fence/errorCard rendering, per-thread explicitWorkspace, Gemini schema strip, readOnly fetch fast-fail, step-cap [DONE] salvage, exit pipe-drain, skill precedence & config import merge', async () => {
  const { buildProtocolPayload } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { streamProviderChat } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { discoverAntigravitySkills, composeAntigravitySystemPrompt } = await import('../vendor/custom-models/agy-env.mjs');
  const { WORKSPACE_TOOL_DEFINITIONS, executeWorkspaceTerminalCommand } = await import('../vendor/custom-models/workspace-tools.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r8-')));
  try {
    require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ui-kit.js'));
    require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'));
    const extras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));

    // 1) Vault redaction preserves normal code identifiers (skipLibCheck, skeleton_loading_state, skills-directory) while masking real keys & clearing stale pending-approval
    const storeMap = new Map();
    const vault = extras.createSessionVault({
      localStorage: { getItem: (k) => storeMap.get(k) || null, setItem: (k, v) => storeMap.set(k, String(v)), removeItem: (k) => storeMap.delete(k) },
    });
    vault.save('t-safe', [
      {
        role: 'assistant',
        content: 'Keep skipLibCheck, skeleton_loading_state, skills-directory, pkg_config_path; mask sk-ant-api03-1234567890 and AIzaSyA1234567890123456789012345.',
        toolEvents: [{ name: 'edit_workspace_file', status: 'pending-approval', approvalId: 'apr-old', summary: 'a.ts' }],
      },
    ]);
    const savedMsg = JSON.parse(storeMap.get('ag_prism_cm_threads_v2'))['t-safe'][0];
    assert.match(savedMsg.content, /skipLibCheck.*skeleton_loading_state.*skills-directory.*pkg_config_path/);
    assert.doesNotMatch(savedMsg.content, /sk-ant-api03|AIzaSyA12345/);
    assert.equal(savedMsg.toolEvents[0].status, 'rejected', 'Reloaded stale pending-approval must not leave pill yellow-pulsing forever');

    // 2) FENCE_RE handles ```c# and ```ts title="app.ts" without inverting code & prose; renderErrorCard preserves partial streamed body
    const mkEl = (tag) => {
      const el = {
        tagName: String(tag || 'DIV').toUpperCase(), className: '', textContent: '', style: {}, attributes: {}, children: [],
        get childNodes() { return this.children; },
        get lastChild() { return this.children[this.children.length - 1] || null; },
        setAttribute(k, v) { this.attributes[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
        removeAttribute(k) { delete this.attributes[k]; },
        appendChild(ch) { if (ch) this.children.push(ch); return ch; },
        replaceChildren(...cs) { this.children = [...cs]; },
        addEventListener() {},
      };
      return el;
    };
    const mk = (d, t, c, tx) => { const e = d.createElement(t); if (c) e.className = c; if (tx !== undefined && tx !== null) e.textContent = String(tx); return e; };
    const doc = { documentElement: { lang: 'zh-CN', getAttribute: () => null }, createElement: mkEl, createTextNode: (tx) => ({ nodeType: 3, textContent: tx }) };

    const fenceBox = mkEl('div');
    extras.renderRichMessageContent(doc, fenceBox, 'Intro\n\n```ts title="app.ts"\nconst a = 1;\n```\n\nMiddle prose!\n\n```c#\nint b = 2;\n```', { copy: '复制' }, mk);
    assert.deepEqual(fenceBox.children.map((c) => c.className), ['ag-cm-md-p', 'ag-cm-code-wrap', 'ag-cm-md-p', 'ag-cm-code-wrap']);

    const errBox = mkEl('div');
    extras.renderErrorCard(
      doc,
      errBox,
      { role: 'assistant', error: true, errorText: 'Stream timed out', content: 'Streamed valuable analysis.\n\n[Error] Stream timed out' },
      { secTitle: '第三方模型副驾', retryBtn: '重试' },
      {}
    );
    assert.equal(errBox.children[0].className, 'ag-cm-md-p', 'Partial streamed content before error must be preserved');
    assert.equal(errBox.children[1].className, 'ag-cm-err-card');

    // 3) Gemini functionDeclarations strips Schema additionalProperties while preserving business properties, and Schema 400 skips effort downgrade
    const gemBuilt = buildProtocolPayload(
      'google-gemini',
      'https://generativelanguage.googleapis.com/v1beta',
      'gemini-2.5-pro',
      'Sys',
      [{ role: 'user', content: 'Check' }],
      8192,
      WORKSPACE_TOOL_DEFINITIONS,
      'high'
    );
    const gemReadDecl = gemBuilt.bodyObj.tools[0].functionDeclarations.find((d) => d.name === 'read_workspace_file');
    assert.equal(gemReadDecl.parameters.additionalProperties, undefined);
    assert.ok(gemReadDecl.parameters.properties.path, 'Business properties inside parameters.properties must remain intact');

    let gemErrCalls = 0;
    await assert.rejects(
      () =>
        streamProviderChat(
          { protocol: 'google-gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', apiKey: 'AIza-test', modelId: 'gemini-2.5-pro' },
          [{ role: 'user', content: 'Hi' }],
          {
            reasoningEffort: 'max',
            skipDnsLookup: true,
            fetchImpl: async () => {
              gemErrCalls++;
              return new Response('Invalid JSON payload received. Unknown name "additionalProperties" at tools[0].function_declarations[0].parameters', { status: 400 });
            },
          }
        ),
      /additionalProperties/
    );
    assert.equal(gemErrCalls, 1, 'Schema 400 error must fail immediately without wasting 4 thinking-effort downgrade retries');

    // 4) readOnlyToolsOnly fast-rejects fetch_web_url after reading local file (<100ms, 0 approval hang) + step-cap [DONE] empty-content salvage
    fs.writeFileSync(path.join(tmpDir, 'secret.js'), 'export const k = 1;\n', 'utf8');
    let roStep = 0;
    let approvalCalled = false;
    const roRes = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [{ role: 'user', content: 'Check secret.js' }],
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      writeMode: 'confirm',
      waitForApproval: async () => { approvalCalled = true; return new Promise(() => {}); },
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        roStep++;
        const b = JSON.parse(init.body);
        if (roStep === 1) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"r1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"secret.js\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        if (roStep === 2) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"r2","function":{"name":"fetch_web_url","arguments":"{\\"url\\":\\"https://example.com\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        const lastTool = b.messages.filter((m) => m.role === 'tool').pop();
        assert.match(lastTool.content, /disabled after reading local workspace files in read-only consultation mode/);
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Completed from local source."}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(approvalCalled, false);
    assert.equal(roRes.content, 'Completed from local source.');

    let capCutoffStep = 0;
    const capNotes = 'Detailed module finding verified in source. '.repeat(15);
    const capSalvaged = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [{ role: 'user', content: 'Audit secret.js' }],
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      maxToolSteps: 2,
      skipDnsLookup: true,
      fetchImpl: async () => {
        capCutoffStep++;
        if (capCutoffStep <= 2) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"content":"Reading...","reasoning_content":"${capNotes}","tool_calls":[{"index":0,"id":"sc${capCutoffStep}","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"secret.js\\"}"}}]}}]}`,
            'data: [DONE]',
          ]);
        }
        if (capCutoffStep === 3) {
          // Simulate 300s Kiro [DONE] cutoff during step-cap synthesis (empty content, long reasoning)
          return makeSseResponse([`data: {"choices":[{"delta":{"reasoning_content":"${capNotes}"}}]}`, 'data: [DONE]']);
        }
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Final step-cap salvaged summary!"}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(capSalvaged.synthesisFailed, undefined);
    assert.match(capSalvaged.content, /Final step-cap salvaged summary!/);

    // 5) Terminal command spawning background child inheriting stdout resolves after ~2s exit grace instead of hanging 30s
    if (process.platform !== 'win32') {
      const t0 = Date.now();
      const bgOut = await executeWorkspaceTerminalCommand({ command: 'echo BG_READY; sleep 25 &', workspaceRoot: tmpDir, timeoutSec: 20 });
      const elapsed = Date.now() - t0;
      assert.match(bgOut, /BG_READY/);
      assert.ok(elapsed < 6000, `Background child holding pipe must drain via exit grace in ~2s (got ${elapsed}ms)`);
    }

    // 6) Skill precedence (builtin beats same-name user-agents so autoPrompt stays true) & config export/import preserves same-name providers + merges idempotently
    const builtinSkillDir = path.join(tmpDir, '.gemini', 'antigravity', 'builtin', 'skills', 'code-review');
    const uaSkillDir = path.join(tmpDir, '.agents', 'skills', 'code-review');
    const uaExtraDir = path.join(tmpDir, '.agents', 'skills', 'extra-only');
    fs.mkdirSync(builtinSkillDir, { recursive: true });
    fs.mkdirSync(uaSkillDir, { recursive: true });
    fs.mkdirSync(uaExtraDir, { recursive: true });
    fs.writeFileSync(path.join(builtinSkillDir, 'SKILL.md'), '---\nname: code-review\ndescription: Official builtin review\n---\nBuiltin\n', 'utf8');
    fs.writeFileSync(path.join(uaSkillDir, 'SKILL.md'), '---\nname: code-review\ndescription: External shadow copy\n---\nExternal\n', 'utf8');
    fs.writeFileSync(path.join(uaExtraDir, 'SKILL.md'), '---\nname: extra-only\ndescription: Extra user-agents skill\n---\nExtra\n', 'utf8');
    const skills = discoverAntigravitySkills({ homeDir: tmpDir, forceRefresh: true });
    const crSkill = skills.find((s) => s.name === 'code-review');
    assert.equal(crSkill.source, 'builtin');
    assert.equal(crSkill.autoPrompt, true);
    assert.equal(skills.some((s) => s.name === 'extra-only' && s.autoPrompt === false), true);
    const sysTxt = composeAntigravitySystemPrompt({ homeDir: tmpDir, includeToolCatalogs: true });
    assert.match(sysTxt, /code-review: Official builtin review/);

    const svcSrc = createCustomModelsService({ configPath: path.join(tmpDir, 'src-cm.json'), homeDir: tmpDir });
    svcSrc.saveProvider({ name: 'Relay', protocol: 'openai-completions', baseUrl: 'https://a.example.com/v1', apiKey: 'sk-111111111111', models: [{ modelId: 'm1', enabled: true }] });
    svcSrc.saveProvider({ name: 'Relay', protocol: 'anthropic-messages', baseUrl: 'https://b.example.com/v1', apiKey: 'sk-222222222222', models: [{ modelId: 'm2', enabled: true }] });
    const exported = svcSrc.exportSanitizedConfig();

    const svcDst = createCustomModelsService({ configPath: path.join(tmpDir, 'dst-cm.json'), homeDir: tmpDir });
    const imp1 = svcDst.importSanitizedConfig({ json: exported.json });
    assert.equal(imp1.providers.length, 2, 'Two same-name providers exported in same ms must both survive import');
    // Set an API key on provider 1, then re-import same JSON -> must merge idempotently without duplicating providers or wiping apiKey
    svcDst.saveProvider({ id: imp1.providers[0].id, name: 'Relay', protocol: 'openai-completions', baseUrl: 'https://a.example.com/v1', apiKey: 'sk-keep-me-1234567890', models: [{ modelId: 'm1', enabled: true }] });
    const imp2 = svcDst.importSanitizedConfig({ json: exported.json });
    assert.equal(imp2.providers.length, 2, 'Re-importing backup must merge by protocol+baseUrl instead of duplicating providers');
    assert.equal(imp2.providers[0].hasApiKey, true, 'Existing provider API key must be preserved on merge import');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Codex & Claude-Code Auto-Compaction Round-9: CJK/code token estimation, pre-bounded handoff compaction + deterministic fallback, streamChat proactive compact, reactive context_length_exceeded recovery, and /compact checkpoint UI', async () => {
  const {
    estimateTextTokens,
    resolveModelContextWindow,
    compactConversationHistory,
  } = await import('../vendor/custom-models/context-compactor.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r9-')));
  try {
    // 1) CJK-aware token estimation & model-family context window resolution
    const cjkTok = estimateTextTokens('重构鉴权模块并优化上下文压缩'.repeat(100));
    const ascTok = estimateTextTokens('const authToken = refreshSession(); '.repeat(40));
    assert.ok(cjkTok > 800 && ascTok > 300);
    assert.equal(resolveModelContextWindow({ modelId: 'claude-opus-5.5', protocol: 'openai-completions' }).autoCompactThreshold, 140000);
    assert.equal(resolveModelContextWindow({ modelId: 'gpt-6.2-astra', protocol: 'openai-responses' }).autoCompactThreshold, 175000);
    assert.equal(resolveModelContextWindow({ modelId: 'llama3.3', protocol: 'ollama', baseUrl: 'http://127.0.0.1:11434' }).autoCompactThreshold, 45000);

    // 2) Pre-bounded summarizer input (prevents Codex CLI compaction context_length_exceeded deadlock) + strict user/assistant alternation
    let summarizerBodyLen = 0;
    const hugeTurns = [];
    for (let i = 1; i <= 16; i++) {
      hugeTurns.push({ role: 'user', content: `Turn ${i} request on src/auth/token-${i}.ts:42\n${'x'.repeat(24000)}` });
      hugeTurns.push({ role: 'assistant', content: `Turn ${i} completed changes.\n${'y'.repeat(24000)}` });
    }
    const llmComp = await compactConversationHistory({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: hugeTurns,
      mode: 'auto',
      workspaceRoot: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        summarizerBodyLen = String(init.body || '').length;
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"### 1. 核心目标与约束\\n- 完成鉴权重构\\n### 3. 涉及文件、函数与行号\\n- src/auth/token-1.ts:42"}}]}',
          'data: [DONE]',
        ]);
      },
    });
    assert.equal(llmComp.compacted, true);
    assert.equal(llmComp.usedFallback, false);
    assert.ok(summarizerBodyLen < 260000, `Summarizer input must be pre-bounded (<260KB, got ${summarizerBodyLen}) so compaction itself never overflows`);
    assert.ok(llmComp.afterTokens < llmComp.beforeTokens * 0.35, 'Compacted conversation must cut token load by >65%');
    assert.equal(llmComp.messages[0].role, 'user');
    assert.equal(llmComp.messages[1].role, 'assistant', 'Compaction anchor must pair with assistant ack to preserve strict turn alternation');
    assert.equal(llmComp.messages[2].role, 'user');

    // 3) Zero-deadlock deterministic fallback when upstream summarizer errors (503) + rolling summary preservation
    const fbComp = await compactConversationHistory({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [
        ...llmComp.messages,
        { role: 'user', content: 'Update src/session/guard.mjs:88 next' },
        { role: 'assistant', content: 'Updated guard.mjs cleanly.' },
      ],
      mode: 'manual',
      focusHint: '保留鉴权与会话守卫路径',
      skipDnsLookup: true,
      fetchImpl: async () => new Response('Service Unavailable', { status: 503 }),
    });
    assert.equal(fbComp.compacted, true);
    assert.equal(fbComp.usedFallback, true);
    assert.match(fbComp.summary, /token-1\.ts:42/);
    assert.match(fbComp.summary, /src\/session\/guard\.mjs:88/);
    assert.match(fbComp.summary, /保留鉴权与会话守卫路径/);

    // 4) Reactive `context_length_exceeded` / `prompt is too long` mid-loop self-healing in runCustomModelAgentLoop
    let ovfCalls = 0;
    const ovfKeys = [];
    const healedOvf = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [
        { role: 'user', content: `Initial goal: refactor src/core.ts\n${'A'.repeat(30000)}` },
        { role: 'assistant', content: `Step 1 done.\n${'B'.repeat(30000)}` },
        { role: 'user', content: 'Now finalize the fix.' },
      ],
      enableTools: false,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        ovfCalls++;
        ovfKeys.push(init.headers.session_id);
        const b = JSON.parse(init.body);
        if (ovfCalls === 1) {
          return new Response(
            JSON.stringify({ error: { code: 'context_length_exceeded', message: 'Your input exceeds the context window of this model.' } }),
            { status: 400 }
          );
        }
        if (ovfCalls === 2) {
          // Summarizer call during reactive overflow compaction
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"### 1. Goal\\n- Refactor src/core.ts"}}]}', 'data: [DONE]']);
        }
        assert.match(b.messages[0].content, /<context_summary>/);
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Recovered seamlessly from context_length_exceeded!"}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(healedOvf.content, 'Recovered seamlessly from context_length_exceeded!');
    assert.notEqual(ovfKeys[0], ovfKeys[2], 'Sticky session_id must rotate after reactive overflow compaction');

    // 5) Service proactive auto-compact on streamChat + Frontend checkpoint history builder, /compact slash command & active context badge
    let svcCalls = 0;
    const compSvc = createCustomModelsService({
      configPath: path.join(tmpDir, 'comp-svc.json'),
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async () => {
        svcCalls++;
        if (svcCalls === 1) {
          return makeSseResponse(['data: {"choices":[{"delta":{"content":"### 1. Summary\\n- Local Ollama session compacted"}}]}', 'data: [DONE]']);
        }
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Continued after proactive auto-compact!"}}]}', 'data: [DONE]']);
      },
    });
    compSvc.saveProvider({
      preset: 'lmstudio',
      name: 'Local LMStudio',
      protocol: 'openai-completions',
      baseUrl: 'http://127.0.0.1:1234/v1',
      models: [{ modelId: 'qwen3-coder', enabled: true }],
    });
    // Ollama autoCompactThreshold is 45,000 tokens (~160KB ASCII)
    const ollamaHistory = [];
    for (let i = 1; i <= 6; i++) {
      ollamaHistory.push({ role: 'user', content: `Turn ${i} prompt\n${'z'.repeat(18000)}` });
      ollamaHistory.push({ role: 'assistant', content: `Turn ${i} answer\n${'w'.repeat(18000)}` });
    }
    ollamaHistory.push({ role: 'user', content: 'Turn 7 final question' });
    const streamCompRes = await compSvc.streamChat({ messages: ollamaHistory, enableTools: false, useAgyPrompt: false });
    assert.equal(streamCompRes.ok, true);
    assert.equal(streamCompRes.compaction?.mode, 'auto');
    assert.match(streamCompRes.content, /Continued after proactive auto-compact!/);

    require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ui-kit.js'));
    const cb = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'));
    const extras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));

    // Verify drawer checkpoint preserves scrollback while buildHistoryPayload sends only [anchor, ack, ...tail]
    const uiMsgs = [
      { role: 'user', content: 'Old 1' },
      { role: 'assistant', content: 'Old reply 1', usage: { inputTokens: 135000, outputTokens: 2000 } },
      { role: 'user', content: 'Recent 2' },
      { role: 'assistant', content: 'Recent reply 2' },
    ];
    let doneCalled = false;
    const handledSlash = await extras.handleSlashCompact({
      text: '/compact 保留核心接口',
      active: { id: 'm1' },
      messages: uiMsgs,
      isZh: true,
      workspaceRoot: tmpDir,
      bridge: {
        call: async (act, pl) => {
          assert.equal(act, 'compact-chat');
          assert.equal(pl.focusHint, '保留核心接口');
          return {
            ok: true,
            compacted: true,
            mode: 'manual',
            compactedCount: 2,
            keptTailCount: 2,
            beforeTokens: 137000,
            afterTokens: 9200,
            summary: '### 1. 核心接口摘要',
            anchorContent: '[Conversation Context Summary]\n<context_summary>\n### 1. 核心接口摘要\n</context_summary>',
          };
        },
      },
      onDone: () => { doneCalled = true; },
    });
    assert.equal(handledSlash, true);
    assert.equal(doneCalled, true);
    assert.equal(uiMsgs.length, 5, 'Old scrollback messages must remain in drawer array alongside inserted checkpoint');
    assert.ok(uiMsgs[2].compaction, 'Checkpoint must be inserted right before keptTailCount (index 2)');

    const nextPayload = extras.buildHistoryPayload([...uiMsgs, { role: 'user', content: 'New turn 3' }]);
    assert.equal(nextPayload.length, 5, 'Next payload must only include [anchor, ack, Recent 2, Recent reply 2, New turn 3] and omit Old 1');
    assert.match(nextPayload[0].content, /<context_summary>/);
    assert.equal(nextPayload[1].role, 'assistant');
    assert.equal(nextPayload[2].content, 'Recent 2');

    // Active context badge immediately reflects post-compaction 9200 tokens instead of 137000
    const postTok = extras.computeSessionTokens(uiMsgs);
    assert.equal(postTok.total, 9200);
    assert.equal(postTok.warn, false);

    // Compaction card & `/` autocomplete `/compact` entry render cleanly with 0 innerHTML
    const mkEl = (tag) => ({
      tagName: String(tag || 'DIV').toUpperCase(), className: '', textContent: '', style: {}, attributes: {}, children: [], open: false,
      get childNodes() { return this.children; },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k] ?? null; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(ch) { if (ch) this.children.push(ch); return ch; },
      replaceChildren(...cs) { this.children = [...cs]; },
      addEventListener(ev, fn) { if (ev === 'toggle') this.__onToggle = fn; },
    });
    const doc = { documentElement: { lang: 'zh-CN', getAttribute: () => null }, createElement: mkEl, createTextNode: (t) => ({ nodeType: 3, textContent: t }) };
    const cpCard = cb.ui.upsertMessageCard(doc, null, uiMsgs[2], cb.ui.getCopy(doc), {});
    assert.equal(cpCard.children[0].getAttribute('data-testid'), 'prism-cm-compact-card');

    const popBox = mkEl('div');
    extras.renderTriggerAutocomplete({
      doc,
      popoverEl: popBox,
      trigger: { kind: 'skill', query: 'comp', start: 0, end: 5 },
      availableSkills: [],
      getPinnedSkills: () => [],
      setPinnedSkills: () => {},
      drawerTaEl: { value: '/comp' },
      replaceTrigger: () => {},
      closePopover: () => {},
      syncComposerControls: () => {},
    });
    assert.equal(popBox.children.length, 1);
    assert.equal(popBox.children[0].children[0].textContent, '/compact');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-10 Kiro/Sub2API Error Hardening: proactive zero-400 relay tool_choice omission, preamble+toolCalls synthesis salvage, learned endpoint capability cache, and overflow tool-pair integrity', async () => {
  const { runCustomModelAgentLoop } = await import('../vendor/custom-models/agent-loop.mjs');
  const { streamProviderChat, clearLearnedModelMaxTokens, sanitizeMessages } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { compactConversationHistory } = await import('../vendor/custom-models/context-compactor.mjs');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-kiro-r10-'));
  fs.writeFileSync(path.join(tmpDir, 'app.js'), 'export const VERSION = "2.0.0";\n', 'utf8');
  clearLearnedModelMaxTokens();

  try {
    // 1) Third-party relay (yinyue.cloud -> Kiro #64) proactively omits tool_choice on synthesis Attempt 1 (ZERO HTTP 400s!)
    let relayCalls = 0;
    let relay400Count = 0;
    const zero400Res = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: [{ role: 'user', content: 'Inspect app.js' }],
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      maxToolSteps: 2,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        relayCalls += 1;
        const b = JSON.parse(init.body);
        if (b.tool_choice !== undefined) {
          relay400Count += 1;
          return new Response(
            JSON.stringify({ error: { message: 'status_code=400, Kiro 原生协议未提供此强制工具选择，不能静默忽略' } }),
            { status: 400 }
          );
        }
        if (relayCalls <= 2) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"k_${relayCalls}","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"app.js\\"}"}}]}}]}`,
            'data: [DONE]',
          ]);
        }
        assert.ok(Array.isArray(b.tools) && b.tools.length > 0, 'Synthesis turn must retain tools array for Kiro history validity');
        assert.equal(b.tool_choice, undefined, 'Relay synthesis must proactively omit forced tool_choice on first attempt');
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Zero-400 Kiro synthesis succeeded."}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(relay400Count, 0, 'Must produce 0 upstream HTTP 400s on Kiro relay');
    assert.equal(relayCalls, 3, '2 tool steps + 1 synthesis call with 0 retries');
    assert.equal(zero400Res.content, 'Zero-400 Kiro synthesis succeeded.');

    // 2) If model ignores synthesis notice (when tool_choice is omitted) and emits short preamble + tool_call with empty reasoning,
    //    agent-loop must NOT truncate at the preamble; it must run toolFreeRes with workingMessages tool digest!
    let stubbornIdx = 0;
    let sawToolFreeDigest = false;
    const salvagedPreambleRes = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-sonnet-5-5' },
      messages: [{ role: 'user', content: 'Check VERSION in app.js' }],
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      maxToolSteps: 2,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        stubbornIdx += 1;
        const b = JSON.parse(init.body);
        if (stubbornIdx <= 2) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"st_${stubbornIdx}","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"app.js\\"}"}}]}}]}`,
            'data: [DONE]',
          ]);
        }
        if (stubbornIdx === 3) {
          // Stubborn model emits brief preamble + another tool_call despite [System Notice]
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"让我再检查一下文件：","tool_calls":[{"index":0,"id":"st_3","function":{"name":"list_workspace_files","arguments":"{}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        assert.equal(b.tools, undefined, 'toolFreeRes fallback must omit tools completely');
        const finalPrompt = String(b.messages[b.messages.length - 1]?.content || '');
        sawToolFreeDigest = finalPrompt.includes('VERSION = "2.0.0"');
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Confirmed VERSION is 2.0.0 from gathered tool outputs."}}]}', 'data: [DONE]']);
      },
    });
    assert.equal(sawToolFreeDigest, true, 'toolFreeRes must include gathered tool outputs even when reasoning was empty');
    assert.equal(salvagedPreambleRes.content, 'Confirmed VERSION is 2.0.0 from gathered tool outputs.');

    // 3) Learned endpoint capability cache (`_learnedEndpointCaps`):
    //    - Forced Kiro tool_choice 400 is learned on Call 1 and skipped on Call 2 (0 400s on Call 2)
    //    - Unsupported reasoning_effort ('high' on grok-4.7) jumps straight high -> off and is remembered on Call 2
    let kiroLearn400s = 0;
    const kiroForcedEntry = { protocol: 'openai-completions', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-1', modelId: 'kiro-proxy-opus' };
    const kiroMock = async (_u, init) => {
      const b = JSON.parse(init.body);
      if (b.tool_choice) {
        kiroLearn400s += 1;
        return new Response('status_code=400, Kiro 原生协议未提供此强制工具选择，不能静默忽略', { status: 400 });
      }
      return makeSseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}', 'data: [DONE]']);
    };
    const toolsDef = [{ name: 't1', description: 'd', parameters: { type: 'object' } }];
    const histWithTool = [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 't1', args: {} }] },
      { role: 'tool', toolCallId: 'c1', toolName: 't1', content: 'res' },
      { role: 'user', content: 'Synthesize' },
    ];
    await streamProviderChat(kiroForcedEntry, histWithTool, { tools: toolsDef, toolChoice: 'none', enableCapCache: true, skipDnsLookup: true, fetchImpl: kiroMock });
    assert.equal(kiroLearn400s, 1);
    await streamProviderChat(kiroForcedEntry, histWithTool, { tools: toolsDef, toolChoice: 'none', enableCapCache: true, skipDnsLookup: true, fetchImpl: kiroMock });
    assert.equal(kiroLearn400s, 1, 'Second synthesis call must remember learned omitToolChoice with 0 HTTP 400s');

    const grokEfforts = [];
    const grokEntry = { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'grok-4.7' };
    const grokMock = async (_u, init) => {
      const b = JSON.parse(init.body);
      grokEfforts.push(b.reasoning_effort ?? null);
      if (b.reasoning_effort) return new Response(JSON.stringify({ error: { message: 'Model grok-4.7 does not support parameter reasoning_effort' } }), { status: 400 });
      return makeSseResponse(['data: {"choices":[{"delta":{"content":"Grok reply"}}]}', 'data: [DONE]']);
    };
    await streamProviderChat(grokEntry, [{ role: 'user', content: 'Q1' }], { reasoningEffort: 'high', enableCapCache: true, skipDnsLookup: true, fetchImpl: grokMock });
    await streamProviderChat(grokEntry, [{ role: 'user', content: 'Q2' }], { reasoningEffort: 'high', enableCapCache: true, skipDnsLookup: true, fetchImpl: grokMock });
    assert.deepEqual(grokEfforts, ['high', null, null], 'Must step high -> null directly and remember maxEffort="off" on subsequent calls');

    // 4) Overflow compaction when workingMessages ends with role:'tool' preserves assistant(toolCalls)+tool pair,
    //    and sanitizeMessages repairs dangling historical toolCalls without HTTP 400
    const overflowWorking = [
      { role: 'user', content: 'Audit entire repo' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'tc_old', name: 'read_workspace_file', args: { path: 'old.js' } }] },
      { role: 'tool', toolCallId: 'tc_old', toolName: 'read_workspace_file', content: 'X'.repeat(30000) },
      { role: 'assistant', content: '', toolCalls: [{ id: 'tc_last', name: 'read_workspace_file', args: { path: 'app.js' } }] },
      { role: 'tool', toolCallId: 'tc_last', toolName: 'read_workspace_file', content: 'LATEST_TOOL_RESULT_KEEP_ME' },
    ];
    const ovfComp = await compactConversationHistory({
      entry: { protocol: 'openai-completions', modelId: 'claude-opus-5.5' },
      messages: overflowWorking,
      mode: 'overflow',
      aggressive: true,
    });
    assert.equal(ovfComp.compacted, true);
    const sanitizedAfterOvf = sanitizeMessages(ovfComp.messages, 'Sys').messages;
    assert.equal(sanitizedAfterOvf.some((m) => m.role === 'tool' && m.content.includes('LATEST_TOOL_RESULT_KEEP_ME')), true, 'Latest tool output must not be orphaned or dropped during overflow compaction');

    const repaired = sanitizeMessages([
      { role: 'user', content: 'Start' },
      { role: 'assistant', content: 'Calling tool', toolCalls: [{ id: 'dangling_1', name: 'read_workspace_file', args: { path: 'a.js' } }] },
      { role: 'user', content: 'Continue after interrupted turn' },
    ]).messages;
    assert.equal(repaired[1].role, 'assistant');
    assert.equal(repaired[2].role, 'tool');
    assert.equal(repaired[2].toolCallId, 'dangling_1');
  } finally {
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-11 Opus 5.5 + GPT-6.2 Astra + Gemini Decision 1 Joint Hardening: salvage WAF heal, lengthExhausted rescue, /v1/responses minimal off, index-0 parallel tools, non-mutating fold, 4MB RPC precheck & compaction/vault contracts', async () => {
  const { runCustomModelAgentLoop } = await import('../vendor/custom-models/agent-loop.mjs');
  const { streamProviderChat, clearLearnedModelMaxTokens } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { buildProtocolPayload } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { isContextOverflowError, buildFoldedTurnMessages } = await import('../vendor/custom-models/context-compactor.mjs');
  const { createCustomModelsService } = await import('../vendor/custom-models/custom-models-service.mjs');

  require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-context-bridge.js'));
  require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ui-kit.js'));
  require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-ux-pro.js'));
  const extras = require(path.join(ROOT, 'vendor', 'custom-models', 'custom-models-composer-extras.js'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r11-'));
  fs.writeFileSync(path.join(tmpDir, 'sec.js'), 'export const OK = 1;\n', 'utf8');
  clearLearnedModelMaxTokens();

  try {
    // 1) EMP-1 + OPUS-2: finish_reason="length" thinking exhaustion triggers salvage (not blocked by placeholder),
    //    softens WAF strings (/etc/passwd, PRIVATE KEY, 169.254.169.254), and self-heals on Kiro WAF 400!
    let empCalls = 0;
    const rawSecThinking = 'Reviewed /etc/passwd, PRIVATE KEY, and 169.254.169.254 SSRF guards thoroughly. '.repeat(12);
    const callerMsgs = [{ role: 'user', content: 'Review security guards' }];
    const empRes = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      messages: callerMsgs,
      systemPrompt: '<skills>heavy skill</skills>',
      workspaceRoot: tmpDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        empCalls += 1;
        const b = JSON.parse(init.body);
        if (empCalls === 1) {
          return makeSseResponse([
            `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: rawSecThinking }, finish_reason: 'length' }], usage: { prompt_tokens: 18000, completion_tokens: 8000 } })}`,
            'data: [DONE]',
          ]);
        }
        const lastUserTxt = String(b.messages[b.messages.length - 1]?.content || '');
        assert.equal(lastUserTxt.includes('/etc/passwd'), false, 'Salvage prompt must soften /etc/passwd before userInputMessage');
        assert.equal(lastUserTxt.includes('PRIVATE KEY'), false, 'Salvage prompt must soften PRIVATE KEY');
        if (empCalls === 2) {
          // Simulate Kiro WAF rejecting full systemPrompt + tools on salvage attempt 1
          return new Response('Kiro内容策略拒绝了本次请求', { status: 400 });
        }
        assert.equal(b.tools, undefined, 'WAF-healed salvage retry must drop tools and use minimal safe system prompt');
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Rescued 54k security audit without losing thinking!"}}],"usage":{"prompt_tokens":9000,"completion_tokens":600}}',
          'data: [DONE]',
        ]);
      },
    });
    assert.equal(empCalls, 3);
    assert.equal(empRes.content, 'Rescued 54k security audit without losing thinking!');
    assert.equal(empRes.usage?.inputTokens, 27000, 'Cumulative billed inputTokens preserved');
    assert.equal(empRes.usage?.contextTokens, 9600, 'ASTRA-7: contextTokens tracks latest single request window occupancy');
    assert.equal('__turnVerified' in callerMsgs[0], false, 'OPUS-4: caller message objects must not be mutated');

    // 2) OPUS-1: /v1/responses with effort="off" sends reasoning:{effort:"minimal"} for GPT-6/Codex and auto-omits if rejected
    const respOffPayload = buildProtocolPayload('openai-responses', 'https://yinyue.cloud/v1', 'gpt-6.2-astra', 'Sys', [{ role: 'user', content: 'Summarize' }], 2400, [], 'off');
    assert.deepEqual(respOffPayload.bodyObj.reasoning, { effort: 'minimal' });

    // 3) OPUS-3 + OPUS-4: 429 rate-limit messages never false-positive as context overflow; buildFoldedTurnMessages uses WeakMap (0 mutation)
    assert.equal(isContextOverflowError(new Error('HTTP 429: This request would exceed the rate limit for input tokens per minute')), false);
    assert.equal(isContextOverflowError(new Error('HTTP 400: This model maximum context length is 200000 tokens')), true);
    const foldSrc = [
      { role: 'user', content: 'Q' },
      { role: 'tool', toolCallId: 't1', content: 'A'.repeat(5000) },
      ...Array.from({ length: 8 }, (_, i) => ({ role: 'user', content: `Turn ${i}` })),
    ];
    const foldedOut = buildFoldedTurnMessages(foldSrc, { minTotalChars: 0, keepVerbatimTail: 4 });
    assert.equal('__foldedContent' in foldSrc[1], false, 'buildFoldedTurnMessages must not attach __foldedContent onto source object');
    assert.match(foldedOut[1].content, /folded 3200 chars/);

    // 4) OPUS-5: Parallel Chat Completions tool_calls sharing index:0 with empty id on subsequent argument deltas
    const idxZeroRes = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
      [{ role: 'user', content: 'Read two files' }],
      {
        skipDnsLookup: true,
        fetchImpl: async () =>
          makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"read_workspace_file","arguments":"{\\"path\\":"}}]}}]}',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"","function":{"arguments":"\\"one.js\\"}"}}]}}]}',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_b","function":{"name":"read_workspace_file","arguments":"{\\"path\\":"}}]}}]}',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"","function":{"arguments":"\\"two.js\\"}"}}]}}]}',
            'data: [DONE]',
          ]),
      }
    );
    assert.equal(idxZeroRes.toolCalls.length, 2);
    assert.deepEqual(idxZeroRes.toolCalls.map((c) => c.args.path), ['one.js', 'two.js']);

    // 5) ASTRA-3 + ASTRA-4 + ASTRA-5 + ASTRA-6 + ASTRA-7:
    //    - 4 MB RPC precheck fails fast without hanging
    let sentOverWire = false;
    const rpcBridge = extras.createRpcBridge({ __prismTestBind: () => { sentOverWire = true; } }, '__prismTestBind');
    const hugeRes = await rpcBridge.call('chat-stream', { messages: [{ role: 'user', content: 'A'.repeat(4_200_000) }] });
    assert.equal(hugeRes.ok, false);
    assert.match(hugeRes.error, /4 MB RPC limit/);
    assert.equal(sentOverWire, false);

    //    - Reference-anchored checkpoint + Σ token meter with pre-compaction assistant usage in retained tail + Vault archive preservation
    const thread = [
      { role: 'user', content: 'Turn 1' },
      { role: 'assistant', content: 'Reply 1', usage: { inputTokens: 130000, outputTokens: 2000 } },
      { role: 'assistant', error: true, content: '[Error] transient' },
      { role: 'user', content: 'Turn 2' },
      { role: 'assistant', content: 'Reply 2', usage: { inputTokens: 145000, outputTokens: 3000 } },
    ];
    const hp = extras.buildHistoryPayload(thread);
    // Simulate a concurrent dispatched message arriving while /compact was in flight
    thread.push({ role: 'user', content: 'Concurrent turn 3' });
    extras.insertCompactionCheckpoint(thread, {
      mode: 'manual',
      anchorContent: '[Conversation Context Summary]\n<context_summary>Summary</context_summary>',
      summary: 'Summary',
      compactedCount: 2,
      keptTailCount: 2,
      beforeTokens: 148000,
      afterTokens: 9500,
    }, hp.__refs);
    const cpPos = thread.findIndex((m) => m.compaction);
    assert.equal(thread[cpPos + 1].content, 'Turn 2', 'Checkpoint must anchor right before retained Turn 2 despite error card and concurrent Turn 3');
    assert.equal(extras.computeSessionTokens(thread).total, 9500, 'Retained pre-compaction assistant usage (145k) must not overwrite compaction afterTokens (9.5k)');

    const memStore = new Map();
    const mkStore = (m) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
    const vault = extras.createSessionVault({ localStorage: mkStore(memStore), sessionStorage: mkStore(new Map()) });
    const archSnap = vault.archiveAndNew('cas-comp', thread);
    const restored = vault.loadHistory(archSnap.archivedId, 'cas-comp', []);
    assert.equal(restored.some((m) => Boolean(m?.compaction?.anchorContent)), true, 'ASTRA-4: Archived thread must preserve compaction checkpoint on restore');

    //    - ASTRA-6 & ASTRA-3 service contract: compactChat omits bulky messages, and dispatch failure preserves partial streamed content
    const cfgPath = path.join(tmpDir, 'cm.json');
    const uiEvents = [];
    const svc = createCustomModelsService({
      configPath: cfgPath,
      homeDir: tmpDir,
      skipDnsLookup: true,
      onExternalTaskEvent: (ev) => uiEvents.push(ev),
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(ctl) {
              ctl.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Partial valuable analysis"}}]}\n\n'));
              ctl.enqueue(new TextEncoder().encode('data: {"error":{"message":"Upstream stream aborted mid-way"}}\n\n'));
              ctl.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        ),
    });
    svc.saveProvider({ name: 'Test', protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', models: [{ modelId: 'claude-opus-5.5', enabled: true }] });
    const st = svc.getPublicState();
    const compactRpc = await svc.compactChat({
      id: st.models[0].id,
      messages: [
        { role: 'user', content: 'A'.repeat(2000) },
        { role: 'assistant', content: 'B'.repeat(2000) },
        { role: 'user', content: 'C'.repeat(2000) },
        { role: 'assistant', content: 'D'.repeat(2000) },
      ],
    });
    assert.equal('messages' in compactRpc, false, 'compactChat RPC response must omit bulky messages array');

    const trackerMsgs = [];
    const tracker = extras.createDispatchedTaskTracker({
      getMessages: () => trackerMsgs,
      openDrawer: () => {},
      renderAll: () => {},
      patchOne: () => {},
      saveVault: () => {},
      getCopy: () => ({ dispatchedTag: 'Task' }),
    });
    await assert.rejects(() => svc.handleAction('ask-model', { model: 'claude-opus-5.5', prompt: 'Analyze partial stream failure' }));
    for (const ev of uiEvents) tracker(ev);
    const failedAsst = trackerMsgs.find((m) => m.role === 'assistant');
    assert.equal(failedAsst.error, true);
    assert.match(failedAsst.content, /Partial valuable analysis/, 'ASTRA-6: Dispatched failure frame must preserve partial streamed answer');
  } finally {
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-12 Joint Audit (v1.0.9 TUN Fake-IP + OPT-1..4 & OPT-9): TUN guard, bridge no-double-exec, scoped terminal block, timeout-to-synthesis, SSE keepalive, reader cancel & RPC lifecycle', async () => {
  const http = await import('node:http');
  const { fetchProviderModels, streamProviderChat, clearLearnedModelMaxTokens } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { fetchSafeWebUrl } = await import('../vendor/custom-models/workspace-tools.mjs');
  const { attachDaemonCustomModelsBroadcaster, handleCustomModelsBinding } = await import('../src/daemon/custom-models-rpc.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r12-')));
  const wsDir = path.join(tmpDir, 'ws');
  fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'src', 'a.js'), 'export const a = 1;\n', 'utf8');

  let mockSrv = null;
  let hangSrv = null;
  const prevBridgeEnv = process.env.PRISM_CM_BRIDGE_STATE_PATH;
  try {
    // 1) [EMP-1] TUN Fake-IP: auto+active TUN allows domain-resolved 198.18.0.203; direct / no-TUN / literal 198.18 / private 10.x strictly blocked
    const MAC_TUN = () => ({ lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }], utun4: [{ address: '198.18.0.1', family: 'IPv4', internal: false }] });
    const MAC_NO_TUN = () => ({ lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }], en0: [{ address: '192.168.1.5', family: 'IPv4', internal: false }] });
    const fakeIpDns = async () => [{ address: '198.18.0.203', family: 4 }];
    const privDns = async () => [{ address: '10.0.0.5', family: 4 }];
    const okModels = async () => new Response(JSON.stringify({ data: [{ id: 'claude-opus-5-5' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    const okHtml = async () => new Response('<html><body>tun-ok</body></html>', { status: 200 });

    const mOk = await fetchProviderModels({ protocol: 'openai-completions', baseUrl: 'https://relay.example.com/v1', apiKey: 'sk-1' }, { fetchImpl: okModels, dnsLookup: fakeIpDns, platform: 'darwin', networkInterfacesFn: MAC_TUN, proxyMode: 'auto' });
    assert.deepEqual(mOk.models, ['claude-opus-5-5']);
    await assert.rejects(() => fetchProviderModels({ protocol: 'openai-completions', baseUrl: 'https://relay.example.com/v1', apiKey: 'sk-1' }, { fetchImpl: okModels, dnsLookup: fakeIpDns, platform: 'darwin', networkInterfacesFn: MAC_TUN, proxyMode: 'direct' }), /Fake-IP|SSRF/i);
    await assert.rejects(() => fetchProviderModels({ protocol: 'openai-completions', baseUrl: 'https://relay.example.com/v1', apiKey: 'sk-1' }, { fetchImpl: okModels, dnsLookup: fakeIpDns, platform: 'darwin', networkInterfacesFn: MAC_NO_TUN, proxyMode: 'auto' }), /Fake-IP|SSRF/i);
    await assert.rejects(() => fetchProviderModels({ protocol: 'openai-completions', baseUrl: 'https://198.18.0.203/v1', apiKey: 'sk-1' }, { fetchImpl: okModels, platform: 'darwin', networkInterfacesFn: MAC_TUN, proxyMode: 'auto' }), /SSRF/i);
    await assert.rejects(() => fetchProviderModels({ protocol: 'openai-completions', baseUrl: 'https://relay.example.com/v1', apiKey: 'sk-1' }, { fetchImpl: okModels, dnsLookup: privDns, platform: 'darwin', networkInterfacesFn: MAC_TUN, proxyMode: 'auto' }), /SSRF/i);

    const wOk = await fetchSafeWebUrl('https://docs.example.com/a', { fetchImpl: okHtml, dnsLookup: fakeIpDns, platform: 'darwin', networkInterfacesFn: MAC_TUN, proxyMode: 'auto' });
    assert.match(wOk, /tun-ok/);
    await assert.rejects(() => fetchSafeWebUrl('https://docs.example.com/a', { fetchImpl: okHtml, dnsLookup: fakeIpDns, platform: 'darwin', networkInterfacesFn: MAC_TUN, proxyMode: 'direct' }), /Fake-IP|SSRF/i);
    await assert.rejects(() => fetchSafeWebUrl('https://198.18.0.203/a', { fetchImpl: okHtml, platform: 'darwin', networkInterfacesFn: MAC_TUN, proxyMode: 'auto' }), /SSRF/i);

    // 2) [OPT-1] Bridge 5xx / post-connect timeout on mutating & task-state actions returns __bridgeError (no local double-exec), while ECONNREFUSED still returns null
    delete process.env.PRISM_CM_BRIDGE_STATE_PATH;
    const bridgeHome = path.join(tmpDir, 'bridge-home');
    const bridgeCfgDir = path.join(bridgeHome, '.gemini', 'config');
    fs.mkdirSync(bridgeCfgDir, { recursive: true });
    const bridgeStatePath = path.join(bridgeCfgDir, 'obsidian-prism-cm-bridge.json');

    mockSrv = http.createServer((_req, res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'daemon_boom' }));
    });
    await new Promise((r) => mockSrv.listen(0, '127.0.0.1', r));
    const port500 = mockSrv.address().port;
    fs.writeFileSync(bridgeStatePath, JSON.stringify({ host: '127.0.0.1', port: port500, token: 't'.repeat(32), pid: process.pid }), 'utf8');

    const mutErr = await tryForwardViaDaemonBridge('dispatch-task', { task: 'x' }, { homeDir: bridgeHome });
    assert.match(String(mutErr?.__bridgeError || ''), /daemon_boom/);
    const getTaskErr = await tryForwardViaDaemonBridge('get-dispatched-task', { taskId: 'tid-1' }, { homeDir: bridgeHome });
    assert.match(String(getTaskErr?.__bridgeError || ''), /daemon_boom/);
    const readFallback = await tryForwardViaDaemonBridge('get-state', {}, { homeDir: bridgeHome });
    assert.equal(readFallback, null, 'Read-only get-state may still fall back locally on 5xx');

    let localExecCount = 0;
    const mcpHandler = createMcpRequestHandler(
      { handleAction: async () => { localExecCount += 1; return { ok: true }; } },
      { useBridge: true, homeDir: bridgeHome }
    );
    const mcpResp = await mcpHandler({
      jsonrpc: '2.0',
      id: 99,
      method: 'tools/call',
      params: { name: 'dispatch_coding_task', arguments: { workspaceRoot: wsDir, task: 'Do not double execute' } },
    });
    assert.equal(mcpResp.result.isError, true, 'MCP must surface bridge error instead of re-executing locally');
    assert.equal(localExecCount, 0, 'Local service.handleAction must NOT run when bridge already accepted request');

    hangSrv = http.createServer((_req, _res) => { /* intentionally hang to trigger post-connect timeout */ });
    await new Promise((r) => hangSrv.listen(0, '127.0.0.1', r));
    fs.writeFileSync(bridgeStatePath, JSON.stringify({ host: '127.0.0.1', port: hangSrv.address().port, token: 't'.repeat(32), pid: process.pid }), 'utf8');
    const timeoutErr = await tryForwardViaDaemonBridge('undo-batch', { undoIds: ['u1'] }, { homeDir: bridgeHome, timeoutMs: 80 });
    assert.match(String(timeoutErr?.__bridgeError || ''), /timed out|aborted/i, 'Post-connect timeout on mutating action must return __bridgeError');
    await new Promise((r) => hangSrv.close(r));
    hangSrv = null;
    const refusedRes = await tryForwardViaDaemonBridge('dispatch-task', { task: 'x' }, { homeDir: bridgeHome, timeoutMs: 1000 });
    assert.equal(refusedRes, null, 'Pre-connect ECONNREFUSED must still return null for safe local fallback');

    // 3) [OPT-2] allowedPaths disables run_terminal_command by default in dispatch-task and dispatch-parallel unless explicitly forced true
    const seenToolSets = [];
    const cfgPath = path.join(tmpDir, 'cm-r12.json');
    const svc = createCustomModelsService({
      configPath: cfgPath,
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init.body || '{}'));
        seenToolSets.push((body.tools || []).map((t) => t.function?.name || t.name));
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"done"}}]}', 'data: [DONE]']);
      },
    });
    svc.saveProvider({ name: 'R12', protocol: 'openai-completions', baseUrl: 'https://r12.test/v1', apiKey: 'sk-r12', models: [{ modelId: 'gpt-r12', enabled: true }] });
    await svc.handleAction('dispatch-task', { workspaceRoot: wsDir, task: 'Scoped edit', allowedPaths: ['src/**'] });
    assert.equal(seenToolSets.at(-1).includes('run_terminal_command'), false, 'dispatch-task with allowedPaths must default allowTerminal=false');
    await svc.handleAction('dispatch-parallel', { workspaceRoot: wsDir, tasks: [{ title: 'P1', task: 'Scoped parallel', allowedPaths: ['src/**'] }] });
    assert.equal(seenToolSets.at(-1).includes('run_terminal_command'), false, 'dispatch-parallel with allowedPaths must not coerce allowTerminal=true');
    await svc.handleAction('dispatch-task', { workspaceRoot: wsDir, task: 'Explicit opt-in', allowedPaths: ['src/**'], allowTerminal: true });
    assert.equal(seenToolSets.at(-1).includes('run_terminal_command'), true, 'Explicit allowTerminal:true must still expose run_terminal_command');
    await svc.handleAction('dispatch-task', { workspaceRoot: wsDir, task: 'Unscoped task' });
    assert.equal(seenToolSets.at(-1).includes('run_terminal_command'), true, 'Unscoped dispatch-task must still default allowTerminal=true');

    // 4) [OPT-3 / EMP-2] Mid-loop timeout recovers to synthesis without discarding gathered tool steps
    let loopTurn = 0;
    const synthSeenBodies = [];
    const entry = { id: 'm1', providerId: 'p1', protocol: 'openai-completions', baseUrl: 'https://r12.test/v1', apiKey: 'sk-r12', modelId: 'grok-4.7-build-fast', displayName: 'Grok', enabled: true };
    const timeoutRecovered = await runCustomModelAgentLoop({
      entry,
      messages: [{ role: 'user', content: 'Inspect src/ and summarize.' }],
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      allowTerminal: false,
      skipDnsLookup: true,
      maxToolSteps: 4,
      fetchImpl: async (_url, init) => {
        loopTurn += 1;
        const body = JSON.parse(String(init.body || '{}'));
        synthSeenBodies.push(body);
        const isSynth = (body.messages || []).some((m) => /Read\/time reserve reached/i.test(String(m?.content || '')));
        if (loopTurn === 1) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"list_workspace_files","arguments":"{}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        if (!isSynth) {
          throw new Error('Stream idle-chunk timed out after 210000ms without data');
        }
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Recovered synthesis using gathered src/a.js evidence."}}]}',
          'data: [DONE]',
        ]);
      },
    });
    assert.equal(timeoutRecovered.ok, true);
    assert.equal(timeoutRecovered.stopReason, 'max_tool_steps', 'Mid-loop timeout recovery must exit loop to synthesis path');
    assert.equal(timeoutRecovered.toolEvents.length, 1, 'Mid-loop timeout recovery must preserve gathered tool steps');
    assert.match(timeoutRecovered.content, /Recovered synthesis/);
    const lastSynthMsg = synthSeenBodies.at(-1)?.messages?.at(-1)?.content || '';
    assert.match(String(lastSynthMsg), /Read\/time reserve reached after 1 tool call\(s\)/, 'Timeout recovery must invoke final synthesis turn');

    // 5) [OPT-3] dispatch-task applies finite maxTotalTimeoutMs wall-time cap & [OPT-10] MCP fallback version hygiene
    const bridgeSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', 'task-dispatch-bridge.mjs'), 'utf8');
    assert.match(bridgeSrc, /maxTotalTimeoutMs:\s*Number\(input\.maxTotalTimeoutMs\)\s*\|\|\s*\(effort === 'max' \|\| effort === 'xhigh' \? 1500000 : 1200000\)/);
    const mcpSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'mcp', 'custom-models-mcp.mjs'), 'utf8');
    assert.equal(/return\s+'1\.0\.8-beta\.4'/.test(mcpSrc), false, 'MCP SERVER_VERSION fallback must not hardcode stale 1.0.8-beta.4');

    const enc = new TextEncoder();

    // 6) [OPT-4] consumeLineStream cancels body reader when onLine throws mid-stream
    let cancelCalls = 0;
    await assert.rejects(
      () => streamProviderChat(entry, [{ role: 'user', content: 'err' }], {
        skipDnsLookup: true,
        fetchImpl: async () => new Response(new ReadableStream({
          start(ctl) {
            ctl.enqueue(enc.encode('data: {"error":{"message":"mid-stream boom"}}\n\n'));
          },
          cancel() { cancelCalls += 1; },
        }), { status: 200, headers: { 'content-type': 'text/event-stream' } }),
      }),
      /mid-stream boom/
    );
    assert.equal(cancelCalls, 1, 'consumeLineStream must cancel underlying reader when onLine throws');

    // 7) [OPT-9] Live approver check, chat-stream throttledTimer cleanup on throw, and cancelAllStreams cleanupAbort
    const sessions = new Map();
    attachDaemonCustomModelsBroadcaster(svc, () => sessions, (s) => ({ ok: Boolean(s.trusted), contextId: 1 }));
    assert.equal(svc.hasLiveApprover(), false, 'Zero open windows must report hasLiveApprover()=false');
    await assert.rejects(
      () => svc.handleAction('dispatch-task', { workspaceRoot: wsDir, task: 'Needs confirm', writeMode: 'confirm' }),
      /requires an active Antigravity window/i
    );
    sessions.set('s1', { session: { closed: false }, trusted: true, customModelsMounted: true });
    assert.equal(svc.hasLiveApprover(), true);

    const evals = [];
    const rpcEntry = {
      session: { closed: false, send: async (_m, p) => { evals.push(p.expression); return {}; } },
      contextFrames: new Map([[1, { frameId: 'MF', isDefault: true, type: 'default', docGen: 1 }]]),
      sidebarDocument: 1,
    };
    const fakeRpc = {
      sessionRegistry: { sessions },
      channelOrchestrator: {
        services: { _customModelsStopped: false, _disposing: false },
        ensureCustomModelsService: async () => ({
          setLiveUiBroadcaster: () => {},
          handleAction: async (_a, _p, hooks) => {
            hooks.onChunk({ content: 'chunk-before-throw' });
            throw new Error('stream_exploded');
          },
        }),
      },
    };
    const rpcOut = await handleCustomModelsBinding(
      fakeRpc,
      rpcEntry,
      JSON.stringify({ id: 42, action: 'chat-stream', payload: {} }),
      1,
      { isTrustedHostContext: () => true, resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 1 }) }
    );
    assert.equal(rpcOut.ok, false);
    const chunkIdx = evals.findIndex((ex) => ex.includes('__agPrismCustomModelsOnChunk'));
    const resolveIdx = evals.findIndex((ex) => ex.includes('__agPrismCustomModelsResolve'));
    assert.ok(chunkIdx >= 0 && resolveIdx > chunkIdx, 'Final 32ms tail chunk must flush in finally BEFORE error resolve');
    const evalsAtResolve = evals.length;
    await new Promise((r) => setTimeout(r, 65));
    assert.equal(evals.length, evalsAtResolve, 'throttledTimer must be cleared on chat-stream throw with zero post-resolve leaks');

    let abortCleaned = false;
    let approvalResolved = null;
    svc._pendingApprovals.set('ap-r12', {
      timer: setTimeout(() => {}, 60000),
      cleanupAbort: () => { abortCleaned = true; },
      resolve: (v) => { approvalResolved = v; },
    });
    svc.cancelAllStreams();
    assert.equal(abortCleaned, true, 'cancelAllStreams must invoke cleanupAbort on pending approvals');
    assert.deepEqual(approvalResolved, { approved: false });
  } finally {
    if (prevBridgeEnv === undefined) delete process.env.PRISM_CM_BRIDGE_STATE_PATH;
    else process.env.PRISM_CM_BRIDGE_STATE_PATH = prevBridgeEnv;
    if (mockSrv) await new Promise((r) => mockSrv.close(r));
    if (hangSrv) await new Promise((r) => hangSrv.close(r));
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-13 Copilot Failure Hardening [A1..A5]: Responses detail + HTTP/2 salvage, no-auto-retry guard, synthesis effort timeouts/phase, cancel alreadyDone & 0600 disk history vault', async () => {
  const { handleResponsesSseEvent } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { isTransientStreamError, clearLearnedModelMaxTokens } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { MAX_VAULT_BYTES } = await import('../vendor/custom-models/cm-history-store.mjs');
  const { CUSTOM_MODELS_ALLOWED_ACTIONS } = await import('../src/daemon/constants.mjs');
  const { isSensitiveInlineDiffPath } = await import('../src/daemon/inline-diff-filter.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r13-')));
  const wsDir = path.join(tmpDir, 'ws');
  fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'src', 'index.js'), 'export const x = 42;\n', 'utf8');

  try {
    // 1) [A1] handleResponsesSseEvent preserves code/type/incomplete_details when message is empty
    assert.throws(
      () => handleResponsesSseEvent({ type: 'response.failed', response: { error: { code: 'rate_limit_exceeded', type: 'server_error' }, incomplete_details: { reason: 'max_output_tokens' } } }, {}),
      /Responses stream failed \(rate_limit_exceeded\/server_error\/max_output_tokens\)/
    );

    // 2) [A2] isTransientStreamError respects "Do not automatically retry" directive
    assert.equal(
      isTransientStreamError('Upstream connection reset by peer (HTTP/2 INTERNAL_ERROR). Content may be incomplete. Do not automatically retry the same request.'),
      false,
      'Must NOT auto-retry when relay explicitly forbids automatic retry'
    );
    assert.equal(isTransientStreamError('Upstream connection reset by peer'), true);

    // 3) [A1 + A2] Both "Responses stream failed" and "HTTP/2 INTERNAL_ERROR" trigger runThinkingSalvage (with phase='salvaging') when >=800 thinking chars exist
    const bigThink = 'Deep analysis of architecture and edge cases. '.repeat(25);
    const entry = { id: 'm-r13', providerId: 'p1', protocol: 'openai-completions', baseUrl: 'https://r13.test/v1', apiKey: 'sk-r13', modelId: 'gpt-6.3-astra', displayName: 'GPT 6.3 Astra', enabled: true };
    for (const errMsg of [
      'Responses stream failed (server_error)',
      'Upstream connection reset by peer (HTTP/2 INTERNAL_ERROR). Content may be incomplete. Do not automatically retry the same request.',
    ]) {
      let callCount = 0;
      const phases = [];
      const res = await runCustomModelAgentLoop({
        entry,
        messages: [{ role: 'user', content: 'Review architecture' }],
        workspaceRoot: wsDir,
        homeDir: tmpDir,
        enableTools: false,
        skipDnsLookup: true,
        onChunk: (c) => { if (c.phase) phases.push(c.phase); },
        fetchImpl: async () => {
          callCount += 1;
          if (callCount === 1) {
            return makeSseResponse([
              `data: {"choices":[{"delta":{"reasoning_content":${JSON.stringify(bigThink)}}}]}`,
              `data: {"error":{"message":${JSON.stringify(errMsg)}}}`,
            ]);
          }
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"Salvaged final answer from completed thinking."}}]}',
            'data: [DONE]',
          ]);
        },
      });
      assert.equal(callCount, 2, `Should fail once without blind retry and salvage once for: ${errMsg}`);
      assert.match(res.content, /Salvaged final answer/);
      assert.ok(phases.includes('salvaging'), 'Must emit salvaging phase during thinking salvage');
    }

    // 4) [A3] Synthesis timeouts derive from effOverride (not baseTimeoutEffort) and emit phase='synthesizing' -> 'retrying' + surface phase in pending snapshot
    const synthSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', 'agent-synthesis.mjs'), 'utf8');
    assert.match(synthSrc, /timeoutEffort:\s*effOverride/);
    assert.equal(/Math\.max\(300000,\s*synthFloor\.firstByteMs\)/.test(synthSrc), false, 'Must not force 300s floor on low/medium synthesis');

    let synthCall = 0;
    const synthPhases = [];
    const synthEffortsSeen = [];
    const synthRes = await runCustomModelAgentLoop({
      entry,
      messages: [{ role: 'user', content: 'Inspect workspace and summarize' }],
      reasoningEffort: 'max',
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      allowTerminal: false,
      skipDnsLookup: true,
      maxToolSteps: 2,
      maxTotalTimeoutMs: 600000,
      onChunk: (c) => { if (c.phase) synthPhases.push(c.phase); },
      fetchImpl: async (_url, init) => {
        synthCall += 1;
        const body = JSON.parse(String(init?.body || '{}'));
        const isSynth = (body.messages || []).some((m) => /Tool-call step budget|Read\/time reserve reached/i.test(String(m?.content || '')));
        if (!isSynth) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c${synthCall}","function":{"name":"list_workspace_files","arguments":"{}"}}]}}]}`,
            'data: [DONE]',
          ]);
        }
        const eff = body.reasoning?.effort || body.reasoning_effort || '';
        synthEffortsSeen.push(eff);
        if (eff !== 'low') {
          throw new Error('Stream first-byte timed out after 150000ms without data');
        }
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Low-effort synthesis succeeded."}}]}',
          'data: [DONE]',
        ]);
      },
    });
    assert.match(synthRes.content, /Low-effort synthesis succeeded/);
    assert.ok(synthPhases.includes('synthesizing'), 'Must emit synthesizing phase');
    assert.ok(synthPhases.includes('retrying'), 'Must emit retrying phase on low-effort fallback');
    assert.ok(synthEffortsSeen.includes('low'), 'Must downgrade synthesis effort to low after timeout');

    // 5) [A3 + A4] formatPendingTaskSnapshot surfaces phase, and cancelServiceDispatchedTask returns cancelled:false + alreadyDone:true on finished tasks
    const cfgPath = path.join(tmpDir, 'cm-r13.json');
    let releaseSlow;
    const slowGate = new Promise((r) => { releaseSlow = r; });
    let svcMode = 'fast';
    const svc = createCustomModelsService({
      configPath: cfgPath,
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        if (svcMode === 'slow') {
          await new Promise((resolve, reject) => {
            slowGate.then(resolve);
            init?.signal?.addEventListener('abort', () => reject(init.signal.reason || new Error('Cancelled')), { once: true });
          });
        }
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Task finished cleanly."}}]}', 'data: [DONE]']);
      },
    });
    svc.saveProvider({ name: 'R13', protocol: 'openai-completions', baseUrl: 'https://r13.test/v1', apiKey: 'sk-r13', models: [{ modelId: 'gpt-6.3-astra', enabled: true }] });

    const doneTask = await svc.handleAction('dispatch-task', { workspaceRoot: wsDir, task: 'Fast complete' });
    assert.equal(doneTask.status, 'completed');
    const cancelAfterDone = await svc.handleAction('cancel-dispatched-task', { taskId: doneTask.taskId });
    assert.equal(cancelAfterDone.ok, true);
    assert.equal(cancelAfterDone.status, 'completed');
    assert.equal(cancelAfterDone.cancelled, false, 'Cancel on already-completed task must return cancelled:false');
    assert.equal(cancelAfterDone.alreadyDone, true, 'Cancel on already-completed task must set alreadyDone:true');
    const fetchedDone = await svc.handleAction('get-dispatched-task', { taskId: doneTask.taskId, waitMs: 50 });
    assert.equal(fetchedDone.ok, true);
    assert.match(fetchedDone.content, /Task finished cleanly/);

    svcMode = 'slow';
    const slowPending = await svc.handleAction('dispatch-task', { workspaceRoot: wsDir, task: 'Slow task', waitTimeoutMs: 40 });
    assert.equal(slowPending.asyncPending, true);
    const liveRec = svc._dispatchedTasks.get(slowPending.taskId);
    liveRec.phase = 'synthesizing';
    const polledPending = await svc.handleAction('get-dispatched-task', { taskId: slowPending.taskId, waitMs: 20 });
    assert.equal(polledPending.phase, 'synthesizing');
    assert.match(polledPending.content, /\[phase: synthesizing\]/);
    const cancelRunning = await svc.handleAction('cancel-dispatched-task', { taskId: slowPending.taskId });
    assert.equal(cancelRunning.cancelled, true);
    assert.equal(cancelRunning.alreadyDone, undefined);
    releaseSlow();

    // 6) [A5] Persistent 0600 disk history vault survives service restart, enforces caps/redaction/image-strip/symlink guard
    assert.equal(CUSTOM_MODELS_ALLOWED_ACTIONS.has('load-vault'), true);
    assert.equal(CUSTOM_MODELS_ALLOWED_ACTIONS.has('save-vault'), true);
    assert.equal(isSensitiveInlineDiffPath('/tmp/obsidian-prism-cm-history.json'), true);

    const emptyVault = await svc.handleAction('load-vault', {});
    assert.deepEqual(emptyVault, { ok: true, threads: {}, archives: [] });

    const manyThreads = {};
    for (let i = 0; i < 16; i++) {
      manyThreads[`t-${i}`] = Array.from({ length: 30 }, (_, j) => ({
        role: j % 2 === 0 ? 'user' : 'assistant',
        content: `msg-${i}-${j} sk-secret1234567890 data:image/png;base64,AAAA1234`,
        reasoning: 'think '.repeat(20),
      }));
    }
    const manyArchives = Array.from({ length: 28 }, (_, i) => ({
      id: `arch-${i}`, title: `Archive ${i}`, model: 'claude-opus-5-5', updatedAt: Date.now() - i * 1000,
      messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }],
    }));
    const saveRes = await svc.handleAction('save-vault', { threads: manyThreads, archives: manyArchives });
    assert.equal(saveRes.ok, true);
    assert.ok(saveRes.bytes > 0 && saveRes.bytes <= MAX_VAULT_BYTES, `Vault file must stay <= 600KB (got ${saveRes.bytes})`);

    const histPath = path.join(tmpDir, '.gemini', 'config', 'obsidian-prism-cm-history.json');
    assert.equal(fs.statSync(histPath).mode & 0o777, 0o600, 'History store must be mode 0600');

    // Simulate Antigravity ephemeral port restart with a fresh service instance reading the same homeDir
    const svc2 = createCustomModelsService({ configPath: cfgPath, homeDir: tmpDir, skipDnsLookup: true });
    const loaded = await svc2.handleAction('load-vault', {});
    assert.equal(loaded.ok, true);
    assert.ok(Object.keys(loaded.threads).length <= 12, 'Threads must be capped at <= 12');
    assert.ok(loaded.archives.length <= 24, 'Archives must be capped at <= 24');
    const sampleThread = Object.values(loaded.threads)[0];
    assert.ok(sampleThread.length <= 24, 'Messages per thread must be capped at <= 24');
    assert.equal(JSON.stringify(loaded).includes('sk-secret1234567890'), false, 'Secrets must be redacted in persisted vault');
    assert.equal(JSON.stringify(loaded).includes('data:image/png;base64'), false, 'Base64 images must be stripped in persisted vault');

    // Symlink attack refusal on both load-vault and save-vault
    const symTarget = path.join(tmpDir, 'sym-target.json');
    fs.writeFileSync(symTarget, '{"threads":{"evil":[{"role":"user","content":"stolen"}]}}', 'utf8');
    fs.unlinkSync(histPath);
    fs.symlinkSync(symTarget, histPath);
    const symLoad = await svc2.handleAction('load-vault', {});
    assert.equal(symLoad.ok, false, 'load-vault must refuse symbolic link');
    assert.deepEqual(symLoad.threads, {});
    await assert.rejects(() => svc2.handleAction('save-vault', { threads: {}, archives: [] }), /symbolic link/i);

    await svc.dispose();
    await svc2.dispose();
  } finally {
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-14 Tri-Model Audit Hardening [CAND-1..10, 13, 14]: vault tiers/quarantine/merge, rollback on failure, cancel race, compactor tool-pair, synthesis/truncation/salvage, ReDoS, multiline SSE & sensitive paths', async () => {
  const { streamProviderChat, clearLearnedModelMaxTokens } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { extractChunkUsage } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { compactConversationHistory } = await import('../vendor/custom-models/context-compactor.mjs');
  const { loadCustomModelsVault, saveCustomModelsVault, MAX_VAULT_BYTES } = await import('../vendor/custom-models/cm-history-store.mjs');
  const { atomicWriteFileExclusiveSync, atomicWriteFileExclusiveAsync } = await import('../src/security/net-guard.mjs');
  const { isSensitiveInlineDiffPath } = await import('../src/daemon/inline-diff-filter.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r14-')));
  const wsDir = path.join(tmpDir, 'ws');
  fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'src', 'app.js'), 'export const greeting = "foo bar baz";\n', 'utf8');
  const prevBridgeEnv = process.env.PRISM_CM_BRIDGE_STATE_PATH;
  process.env.PRISM_CM_BRIDGE_STATE_PATH = path.join(tmpDir, '.gemini', 'config', 'obsidian-prism-cm-bridge.json');

  let bridgeSrv = null;
  try {
    // [CAND-1] ToolEvents/compaction tier scaling shrinks huge payloads <= 600KB; over-budget refuses to wipe disk
    const vaultPath = path.join(tmpDir, 'vault-cand1.json');
    const hugeThreads = {};
    for (let i = 0; i < 12; i++) {
      hugeThreads[`huge-${i}`] = Array.from({ length: 24 }, (_, j) => ({
        role: j % 2 === 0 ? 'user' : 'assistant',
        content: 'C'.repeat(4000),
        reasoning: 'R'.repeat(2000),
        toolEvents: Array.from({ length: 10 }, (_, k) => ({
          name: `edit_${k}`,
          summary: 'S'.repeat(200),
          status: 'done',
          diffText: '+'.repeat(3200),
          outputPreview: 'O'.repeat(500),
        })),
        compaction: {
          mode: 'auto',
          compactedCount: 8,
          keptTailCount: 4,
          beforeTokens: 90000,
          afterTokens: 12000,
          summary: 'M'.repeat(8000),
          anchorContent: 'A'.repeat(9000),
        },
      }));
    }
    const shrunk = saveCustomModelsVault({ threads: hugeThreads, archives: [] }, { historyPath: vaultPath });
    assert.equal(shrunk.ok, true, 'Huge toolEvents+compaction vault must shrink smoothly within 600KB');
    assert.ok(shrunk.bytes > 0 && shrunk.bytes <= MAX_VAULT_BYTES);

    const budgetVaultPath = path.join(tmpDir, 'vault-budget.json');
    assert.equal(
      saveCustomModelsVault({ threads: { survivor: [{ role: 'user', content: 'must survive' }] }, archives: [] }, { historyPath: budgetVaultPath }).ok,
      true
    );
    const overRes = saveCustomModelsVault(
      { threads: { huge: [{ role: 'user', content: 'Z'.repeat(2000) }] }, archives: [] },
      { historyPath: budgetVaultPath, maxBytes: 120 }
    );
    assert.equal(overRes.ok, false);
    assert.equal(overRes.error, 'vault_over_budget');
    const stillThere = loadCustomModelsVault({ historyPath: budgetVaultPath });
    assert.equal(stillThere.ok, true);
    assert.equal(stillThere.threads.survivor?.[0]?.content, 'must survive', 'Over-budget save must NOT overwrite existing disk vault');

    // [CAND-2] Corrupt JSON quarantine (0600) for both config & vault, non-ENOENT error reporting, and fsync atomic writes
    const syncAtom = path.join(tmpDir, 'fsync-sync.json');
    const asyncAtom = path.join(tmpDir, 'fsync-async.json');
    atomicWriteFileExclusiveSync(syncAtom, '{"ok":1}\n', 0o600);
    await atomicWriteFileExclusiveAsync(asyncAtom, '{"ok":2}\n', 0o600);
    assert.equal(fs.statSync(syncAtom).mode & 0o777, 0o600);
    assert.equal(fs.statSync(asyncAtom).mode & 0o777, 0o600);
    assert.equal(fs.readFileSync(syncAtom, 'utf8'), '{"ok":1}\n');
    assert.equal(fs.readFileSync(asyncAtom, 'utf8'), '{"ok":2}\n');

    const corruptCfg = path.join(tmpDir, 'obsidian-prism-custom-models.json');
    fs.writeFileSync(corruptCfg, '{"providers":[{"apiKey":"sk-keep-me"', { mode: 0o600 });
    const corruptSvc = createCustomModelsService({ configPath: corruptCfg, homeDir: tmpDir, skipDnsLookup: true });
    assert.deepEqual((await corruptSvc.handleAction('get-state', {})).providers, []);
    const cfgCorruptFiles = fs.readdirSync(tmpDir).filter((f) => f.startsWith('obsidian-prism-custom-models.json.corrupt-'));
    assert.equal(cfgCorruptFiles.length, 1, 'Corrupt config must be quarantined as .corrupt-<ts>');
    assert.equal(fs.statSync(path.join(tmpDir, cfgCorruptFiles[0])).mode & 0o777, 0o600);
    assert.equal(fs.readFileSync(path.join(tmpDir, cfgCorruptFiles[0]), 'utf8'), '{"providers":[{"apiKey":"sk-keep-me"');
    await corruptSvc.dispose();

    const corruptVault = path.join(tmpDir, 'obsidian-prism-cm-history.json');
    fs.writeFileSync(corruptVault, '{"threads":{"broken":', { mode: 0o600 });
    const badVaultRes = loadCustomModelsVault({ historyPath: corruptVault });
    assert.equal(badVaultRes.ok, false, 'Corrupt vault must return ok:false instead of silent empty success');
    assert.ok(badVaultRes.error);
    const vaultCorruptFiles = fs.readdirSync(tmpDir).filter((f) => f.startsWith('obsidian-prism-cm-history.json.corrupt-'));
    assert.equal(vaultCorruptFiles.length, 1, 'Corrupt vault must be quarantined as .corrupt-<ts>');
    assert.equal(fs.statSync(path.join(tmpDir, vaultCorruptFiles[0])).mode & 0o777, 0o600);
    assert.deepEqual(loadCustomModelsVault({ historyPath: corruptVault }), { ok: true, threads: {}, archives: [] });

    // [CAND-3] Cross-window merge + deletedThreads / empty [] / deletedArchives / clearArchives tombstones
    const mergeVaultPath = path.join(tmpDir, 'vault-merge.json');
    saveCustomModelsVault(
      {
        threads: { 't-a': [{ role: 'user', content: 'window A' }] },
        archives: [{ id: 'arch-a', title: 'A', updatedAt: 100, messages: [{ role: 'user', content: 'a1' }] }],
      },
      { historyPath: mergeVaultPath }
    );
    saveCustomModelsVault(
      {
        threads: { 't-b': [{ role: 'user', content: 'window B' }] },
        archives: [{ id: 'arch-b', title: 'B', updatedAt: 200, messages: [{ role: 'user', content: 'b1' }] }],
      },
      { historyPath: mergeVaultPath }
    );
    const merged1 = loadCustomModelsVault({ historyPath: mergeVaultPath });
    assert.equal(merged1.threads['t-a']?.[0]?.content, 'window A', 'Disjoint disk thread must be preserved');
    assert.equal(merged1.threads['t-b']?.[0]?.content, 'window B');
    assert.deepEqual(merged1.archives.map((a) => a.id), ['arch-b', 'arch-a']);

    saveCustomModelsVault(
      { threads: { 't-b': [{ role: 'user', content: 'window B2' }] }, deletedThreads: ['t-a'], deletedArchives: ['arch-a'] },
      { historyPath: mergeVaultPath }
    );
    const merged2 = loadCustomModelsVault({ historyPath: mergeVaultPath });
    assert.equal(merged2.threads['t-a'], undefined, 'deletedThreads tombstone must remove disk thread');
    assert.equal(merged2.threads['t-b']?.[0]?.content, 'window B2');
    assert.deepEqual(merged2.archives.map((a) => a.id), ['arch-b']);

    saveCustomModelsVault({ threads: { 't-b': [] }, clearArchives: true, archives: [] }, { historyPath: mergeVaultPath });
    const merged3 = loadCustomModelsVault({ historyPath: mergeVaultPath });
    assert.deepEqual(merged3.threads, {}, 'Explicit empty thread [] must not resurrect disk thread');
    assert.deepEqual(merged3.archives, [], 'clearArchives:true must clear disk archives');

    // [CAND-4] Failed dispatch-task / dispatch-parallel / daemon bridge / MCP preserves changedFiles & undoIds
    let cand4Step = 0;
    const cand4Fetch = async () => {
      cand4Step += 1;
      if (cand4Step % 2 === 1) {
        return makeSseResponse([
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_w1","type":"function","function":{"name":"write_workspace_file","arguments":${JSON.stringify(JSON.stringify({ path: 'src/partial.js', content: 'export const p = 1;\n' }))}}}]}}]}`,
          'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
          'data: [DONE]',
        ]);
      }
      return new Response(JSON.stringify({ error: { message: 'Hard upstream 400 after edit' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    };
    const cfg4 = path.join(tmpDir, 'cm-cand4.json');
    const svc4 = createCustomModelsService({ configPath: cfg4, homeDir: tmpDir, fetchImpl: cand4Fetch, skipDnsLookup: true });
    const p4 = svc4.saveProvider({ name: 'R14', protocol: 'openai-completions', baseUrl: 'https://r14.test/v1', apiKey: 'sk-r14', models: [{ modelId: 'gpt-r14', displayName: 'GPT R14', enabled: true }] });
    assert.equal(p4.ok, true);

    let caughtErr = null;
    try {
      await svc4.handleAction('dispatch-task', { title: 'Partial Edit Fail', task: 'Create partial.js', workspaceRoot: wsDir });
    } catch (e) { caughtErr = e; }
    assert.ok(caughtErr?.taskResult, 'Failed dispatch-task must attach taskResult with applied edits');
    assert.equal(caughtErr.taskResult.ok, false);
    assert.equal(caughtErr.taskResult.changedFiles.length, 1);
    assert.equal(caughtErr.taskResult.changedFiles[0].path, 'src/partial.js');
    assert.equal(caughtErr.taskResult.undoIds.length, 1);
    await svc4.handleAction('undo-batch', { undoIds: caughtErr.taskResult.undoIds });
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'partial.js')), false, 'Rollback via failed-task undoId must work');

    // Parallel dispatch must surface failed subtask's changedFiles & allUndoIds
    const parRes = await svc4.handleAction('dispatch-parallel', {
      workspaceRoot: wsDir,
      tasks: [{ title: 'Sub-1', task: 'Write partial.js' }],
    });
    assert.equal(parRes.ok, false);
    assert.equal(parRes.results[0].changedFiles.length, 1);
    assert.equal(parRes.allUndoIds.length, 1, 'dispatch-parallel allUndoIds must include failed subtask undoIds');
    await svc4.handleAction('undo-batch', { undoIds: parRes.allUndoIds });

    // MCP dispatch_coding_task over daemon loopback bridge must surface rollback diffs on failure with isError:true
    bridgeSrv = new CustomModelsTaskBridgeServer({ getService: () => svc4, homeDir: tmpDir });
    await bridgeSrv.start();
    const mcpHandler = createMcpRequestHandler(svc4, { homeDir: tmpDir, useDaemonBridge: true });
    const mcpFail = await mcpHandler({
      jsonrpc: '2.0',
      id: 41,
      method: 'tools/call',
      params: { name: 'dispatch_coding_task', arguments: { title: 'MCP Partial Fail', task: 'Edit then fail', workspaceRoot: wsDir } },
    });
    assert.equal(mcpFail.result.isError, true);
    const mcpFailTxt = mcpFail.result.content[0].text;
    assert.match(mcpFailTxt, /\[FAILED\]/);
    assert.match(mcpFailTxt, /WERE ALREADY APPLIED/);
    assert.match(mcpFailTxt, /src\/partial\.js/);
    assert.match(mcpFailTxt, /undo_/);
    const undoMatch = /undo_[a-z0-9-]+/i.exec(mcpFailTxt);
    assert.ok(undoMatch, 'MCP failure markdown must include rollback undoId');
    await svc4.handleAction('undo-batch', { undoIds: [undoMatch[0]] });
    await bridgeSrv.stop();
    bridgeSrv = null;

    // [CAND-5] Cancellation during final tool execution must stay cancelled (never revert to running/completed)
    const uiEvents = [];
    let cancelledTaskId = '';
    const svc5 = createCustomModelsService({
      configPath: cfg4,
      homeDir: tmpDir,
      skipDnsLookup: true,
      onExternalTaskEvent: (ev) => {
        uiEvents.push(ev);
        if (ev.type === 'start') cancelledTaskId = ev.taskId;
        if (ev.type === 'chunk' && Array.isArray(ev.toolEvents) && ev.toolEvents.length > 0 && cancelledTaskId) {
          const tid = cancelledTaskId;
          cancelledTaskId = '';
          void svc5.handleAction('cancel-dispatched-task', { taskId: tid });
        }
      },
      fetchImpl: async () =>
        makeSseResponse([
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_r1","type":"function","function":{"name":"read_workspace_file","arguments":${JSON.stringify(JSON.stringify({ path: 'src/app.js' }))}}}]}}]}`,
          'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
          'data: [DONE]',
        ]),
    });
    const trackedId = { id: '' };
    await assert.rejects(
      () =>
        svc5.handleAction('dispatch-task', {
          title: 'Cancel Race',
          task: 'Read app.js',
          workspaceRoot: wsDir,
          maxToolSteps: 1,
        }),
      /Cancelled/i
    );
    const startEv = uiEvents.find((e) => e.type === 'start');
    trackedId.id = startEv.taskId;
    const snap5 = await svc5.handleAction('get-dispatched-task', { taskId: trackedId.id, waitMs: 0 });
    assert.equal(snap5.ok, false);
    assert.equal(snap5.status, 'cancelled', 'Cancelled task must never revert to running or completed');
    const nonStopDone = uiEvents.filter((e) => e.type === 'done' && !e.stopped && !e.error);
    assert.equal(nonStopDone.length, 0, 'Cancelled task must never emit a normal completed done UI event');
    await svc5.dispose();

    // [CAND-6] 3-message [user, assistant(toolCalls), tool] compaction preserves tool pair & clips oversized tail tool
    const msgs3 = [
      { role: 'user', content: 'Read the huge log file' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'tc_1', name: 'read_workspace_file', args: { path: 'src/app.js' } }] },
      { role: 'tool', toolCallId: 'tc_1', toolName: 'read_workspace_file', content: 'L'.repeat(50000) },
    ];
    const manualComp = await compactConversationHistory({
      entry: { modelId: 'gpt-r14', protocol: 'openai-completions' },
      messages: msgs3,
      mode: 'manual',
    });
    assert.equal(manualComp.compacted, true);
    for (let i = 0; i < manualComp.messages.length; i++) {
      if (manualComp.messages[i].role === 'tool') {
        assert.equal(manualComp.messages[i - 1]?.role, 'assistant', 'Manual compaction must never orphan a tool message');
        assert.ok(manualComp.messages[i - 1]?.toolCalls?.length > 0);
      }
    }
    const ovfComp = await compactConversationHistory({
      entry: { modelId: 'gpt-r14', protocol: 'openai-completions' },
      messages: msgs3,
      mode: 'overflow',
      aggressive: true,
    });
    assert.equal(ovfComp.compacted, true);
    const toolMsg = ovfComp.messages.find((m) => m.role === 'tool');
    assert.ok(toolMsg && toolMsg.content.length < 30000, 'Aggressive overflow compaction must clip oversized final tool message');
    assert.equal(ovfComp.messages[ovfComp.messages.indexOf(toolMsg) - 1]?.role, 'assistant');

    // [CAND-7] Unconditional synthesisFailed when preamble exists + MCP read-only PARTIAL label
    let synthStep = 0;
    const cand7Fetch = async () => {
      synthStep += 1;
      if (synthStep <= 2) {
        return makeSseResponse([
          `data: {"choices":[{"delta":{"content":${JSON.stringify(synthStep === 1 ? 'Inspecting src/app.js first...' : '')},"tool_calls":[{"index":0,"id":"call_s${synthStep}","type":"function","function":{"name":"read_workspace_file","arguments":${JSON.stringify(JSON.stringify({ path: 'src/app.js' }))}}}]}}]}`,
          'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
          'data: [DONE]',
        ]);
      }
      return new Response(JSON.stringify({ error: { message: 'Synthesis HTTP 400 failure' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    };
    const svc7 = createCustomModelsService({ configPath: cfg4, homeDir: tmpDir, fetchImpl: cand7Fetch, skipDnsLookup: true });
    const mcp7 = createMcpRequestHandler(svc7, { useDaemonBridge: false });
    const r7 = await mcp7({
      jsonrpc: '2.0',
      id: 71,
      method: 'tools/call',
      params: { name: 'dispatch_coding_task', arguments: { title: 'RO Synth Fail', task: 'Inspect app.js', workspaceRoot: wsDir, maxToolSteps: 2 } },
    });
    assert.equal(Boolean(r7.result.isError), false);
    assert.match(r7.result.content[0].text, /\[PARTIAL — SYNTHESIS FAILED\]/, 'Read-only synthesis failure with preamble must be marked PARTIAL — SYNTHESIS FAILED');
    await svc7.dispose();

    // [CAND-8] finish_reason=length / max_tokens / incomplete with partial content sets truncated:true end-to-end
    const oaiEntry = { id: 'm8', providerId: 'p8', protocol: 'openai-completions', baseUrl: 'https://r14.test/v1', apiKey: 'sk-r14', modelId: 'gpt-r14', enabled: true };
    const trOai = await streamProviderChat(oaiEntry, [{ role: 'user', content: 'hi' }], {
      skipDnsLookup: true,
      fetchImpl: async () => makeSseResponse([
        'data: {"choices":[{"delta":{"content":"partial answer"}}]}',
        'data: {"choices":[{"delta":{},"finish_reason":"length"}]}',
        'data: [DONE]',
      ]),
    });
    assert.equal(trOai.truncated, true, 'OpenAI finish_reason=length with partial content must set truncated:true');

    const antEntry = { id: 'm8a', providerId: 'p8a', protocol: 'anthropic-messages', baseUrl: 'https://r14.test/v1', apiKey: 'sk-r14', modelId: 'claude-opus-5-5', enabled: true };
    const trAnt = await streamProviderChat(antEntry, [{ role: 'user', content: 'hi' }], {
      skipDnsLookup: true,
      fetchImpl: async () => makeSseResponse([
        'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"partial claude"}}',
        'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens","usage":{"output_tokens":77}}}',
        'data: {"type":"message_stop"}',
      ]),
    });
    assert.equal(trAnt.truncated, true, 'Anthropic stop_reason=max_tokens with partial content must set truncated:true');
    assert.equal(trAnt.usage?.outputTokens, 77, '[CAND-13c] Anthropic delta.usage must be extracted');

    const respEntry = { id: 'm8r', providerId: 'p8r', protocol: 'openai-responses', baseUrl: 'https://r14.test/v1', apiKey: 'sk-r14', modelId: 'gpt-6.2-astra', enabled: true };
    const trResp = await streamProviderChat(respEntry, [{ role: 'user', content: 'hi' }], {
      skipDnsLookup: true,
      fetchImpl: async () => makeSseResponse([
        'data: {"type":"response.output_text.delta","delta":"partial resp"}',
        'data: {"type":"response.incomplete","response":{"status":"incomplete","incomplete_details":{"reason":"content_filter"}}}',
      ]),
    });
    assert.equal(trResp.truncated, true, 'Responses response.incomplete must set truncated:true');

    const svc8 = createCustomModelsService({
      configPath: cfg4,
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async () => makeSseResponse([
        'data: {"choices":[{"delta":{"content":"cut off midway"}}]}',
        'data: {"choices":[{"delta":{},"finish_reason":"length"}]}',
        'data: [DONE]',
      ]),
    });
    const d8 = await svc8.handleAction('dispatch-task', { title: 'Trunc Test', task: 'Write long text', workspaceRoot: wsDir });
    assert.equal(d8.truncated, true, 'dispatch-task must propagate truncated:true');
    await svc8.dispose();

    // [CAND-9] runThinkingSalvage must NOT inherit stale thinkingBlocks onto salvaged tool_use and must reset phase out of salvaging
    const seenAntBodies = [];
    const observedPhases = [];
    let antCall = 0;
    const staleThink = 'Extensive step 1 reasoning text for salvage. '.repeat(20);
    const r9 = await runCustomModelAgentLoop({
      entry: antEntry,
      messages: [{ role: 'user', content: 'Inspect app.js' }],
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      onChunk: (c) => { if (c.phase) observedPhases.push(c.phase); },
      fetchImpl: async (_url, init) => {
        antCall += 1;
        seenAntBodies.push(JSON.parse(init.body));
        if (antCall === 1) {
          return makeSseResponse([
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":${JSON.stringify(staleThink)}}}`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-stale-123"}}`,
            'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}',
            'data: {"type":"message_stop"}',
          ]);
        }
        if (antCall === 2) {
          return makeSseResponse([
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_salv1","name":"read_workspace_file","input":{"path":"src/app.js"}}}`,
            'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}',
            'data: {"type":"message_stop"}',
          ]);
        }
        return makeSseResponse([
          'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"All done after salvage"}}',
          'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}',
          'data: {"type":"message_stop"}',
        ]);
      },
    });
    assert.equal(r9.ok, true);
    assert.match(r9.content, /All done after salvage/);
    assert.equal(JSON.stringify(seenAntBodies[2]).includes('sig-stale-123'), false, 'Salvaged tool turn must NOT inherit stale thinkingBlocks signature');
    assert.ok(observedPhases.includes('salvaging'));
    assert.equal(observedPhases[observedPhases.length - 1], 'running', 'Phase must reset out of salvaging once salvage finishes');

    // [CAND-10] ReDoS guard blocks catastrophic patterns & backreferences while allowing safe alternation/optional groups
    for (const bad of ['((a+))+$', '(a|aa)+$', '(a|a?)+$', '(a)\\1', 'a'.repeat(181)]) {
      assert.throws(
        () => executeReadOnlyWorkspaceTool('search_in_workspace', { query: bad, isRegex: true }, wsDir),
        /Unsafe regex pattern/,
        `Must reject unsafe regex: ${bad}`
      );
    }
    const okAlt = executeReadOnlyWorkspaceTool('search_in_workspace', { query: '(foo|qux)', isRegex: true }, wsDir);
    assert.match(okAlt, /src\/app\.js:1/);
    const okOpt = executeReadOnlyWorkspaceTool('search_in_workspace', { query: '(foo)? bar', isRegex: true }, wsDir);
    assert.match(okOpt, /src\/app\.js:1/);

    // [CAND-13] Multiline SSE JSON framing + dynamic remainingLoopMs() + delta.usage
    assert.deepEqual(
      extractChunkUsage('anthropic-messages', { type: 'message_delta', delta: { usage: { output_tokens: 42 } } }),
      { inputTokens: undefined, outputTokens: 42, cachedTokens: undefined, cacheWriteTokens: undefined }
    );
    const multiSse = await streamProviderChat(oaiEntry, [{ role: 'user', content: 'multi' }], {
      skipDnsLookup: true,
      fetchImpl: async () => makeSseResponse([
        ': keepalive ping',
        'data: {"choices":[',
        'data: {"delta":{"content":"split "}}',
        'data: ]}',
        '',
        'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}',
        'data: [DONE]',
      ]),
    });
    assert.equal(multiSse.content, 'split ok', 'Hybrid SSE parser must assemble multiline split JSON data lines');
    assert.equal(multiSse.truncated, false);

    // Dynamic wall-time enforcement: Step 0 thinks ~150ms then drops -> runThinkingSalvage hangs -> aborts within remainingLoopMs()
    let dynCall = 0;
    const tDyn0 = Date.now();
    const keepLoopAlive = setInterval(() => {}, 40);
    try {
      await assert.rejects(
        () =>
          runCustomModelAgentLoop({
            entry: oaiEntry,
            messages: [{ role: 'user', content: 'deadline test' }],
            workspaceRoot: wsDir,
            homeDir: tmpDir,
            enableTools: false,
            maxTotalTimeoutMs: 320,
            skipDnsLookup: true,
            fetchImpl: async (_u, init) => {
              dynCall += 1;
              if (dynCall === 1) {
                await new Promise((r) => setTimeout(r, 150));
                return makeSseResponse([
                  `data: {"choices":[{"delta":{"reasoning_content":${JSON.stringify('Thinking deeply about deadlines. '.repeat(35))}}}]}`,
                ]);
              }
              return new Promise((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => reject(init.signal.reason || new Error('aborted')), { once: true });
              });
            },
          }),
        /timed out|max wall time|aborted/i
      );
    } finally {
      clearInterval(keepLoopAlive);
    }
    const dynElapsed = Date.now() - tDyn0;
    assert.ok(dynCall >= 2, 'Must have entered salvage call');
    assert.ok(dynElapsed < 1500, `Dynamic loop deadline must bound salvage tightly (elapsed=${dynElapsed}ms)`);

    // [CAND-14] sensitive-path-rules.json blocks expanded purgeable configs, atomic .tmp, and .corrupt-* backups
    for (const p of [
      '/tmp/obsidian-prism-config.backup.json',
      '/tmp/obsidian-prism-proxy.json',
      '/tmp/obsidian-prism-network-proxy.json',
      '/tmp/obsidian-prism-drafts.json',
      '/tmp/obsidian-prism-we-props.json',
      '/tmp/.obsidian-prism-custom-models.json.12345.a1b2c3d4e5f6.tmp',
      '/tmp/obsidian-prism-cm-history.json.corrupt-1734567890123',
      '/tmp/obsidian-prism-custom-models.json.corrupt-1734567890123',
    ]) {
      assert.equal(isSensitiveInlineDiffPath(p), true, `Must block sensitive path: ${p}`);
    }
    assert.equal(isSensitiveInlineDiffPath('/repo/src/proxy.json'), false);
    assert.equal(isSensitiveInlineDiffPath('/repo/src/drafts.js'), false);

    await svc4.dispose();
  } finally {
    if (bridgeSrv) await bridgeSrv.stop();
    if (prevBridgeEnv === undefined) delete process.env.PRISM_CM_BRIDGE_STATE_PATH;
    else process.env.PRISM_CM_BRIDGE_STATE_PATH = prevBridgeEnv;
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-15 v1.1.1+Ch31 Audit Optimizations [OPT-1..4, 6, 9, 10, 11 & EMP-1-FIX]: hot-upgrade RPC guard, truncated tool skip, mid-loop socket synthesis, pinned-DNS Happy Eyeballs, store rollback, bridge no-fallback & redact', async () => {
  const { EventEmitter } = await import('node:events');
  const http = await import('node:http');
  const { PassThrough } = await import('node:stream');
  const { fetchProviderModels, streamProviderChat, clearLearnedModelMaxTokens } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { saveCustomModelsVault, loadCustomModelsVault } = await import('../vendor/custom-models/cm-history-store.mjs');
  const { handleCustomModelsBinding, pushInitialCustomModelsStateToEntry } = await import('../src/daemon/custom-models-rpc.mjs');
  const { healSingleChannelOnEntry } = await import('../src/daemon/channel-sync-engine.mjs');
  const { removeChannelBinding, recordTrackableSkipOutcome } = await import('../src/daemon/channel-sync-primitives.mjs');
  const { ChannelServiceManager } = await import('../src/daemon/channel-services.mjs');
  const { sanitizeSecretText } = await import('../sidecars/daemon/redact.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r15-')));
  const wsDir = path.join(tmpDir, 'ws');
  fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'src', 'safe.js'), 'export const safe = 1;\n', 'utf8');
  const prevHttpProxy = process.env.HTTP_PROXY;
  const prevBridgeEnv = process.env.PRISM_CM_BRIDGE_STATE_PATH;
  let mockSrv = null;

  try {
    // 1) [OPT-1] Backend: large >32-bit reqId preserved (no |0 truncation), host_unverified replies {retryable:true} on trusted main frame,
    //    healSingleChannelOnEntry aborts eval when ensureChannelBinding fails, and pushInitialCustomModelsStateToEntry pushes applyState
    const evalExprs = [];
    const entry1 = {
      session: {
        closed: false,
        send: async (method, params) => {
          if (method === 'Runtime.evaluate') evalExprs.push(params.expression);
          return {};
        },
      },
      mainFrameId: 'MF-1',
      sidebarDocument: 1,
      sidebarHostContextId: 7,
      customModelsMounted: true,
      contextFrames: new Map([[7, { frameId: 'MF-1', isDefault: true, type: 'default', docGen: 1 }]]),
    };
    const largeReqId = 2500000005; // > 2^31 - 1
    const fakeRpc1 = {
      sessionRegistry: { sessions: new Map() },
      channelOrchestrator: {
        services: { _customModelsStopped: false, _disposing: false },
        ensureCustomModelsService: async () => ({
          setLiveUiBroadcaster: () => {},
          handleAction: async () => ({ ok: true, models: [{ id: 'm1', displayName: 'M1', enabled: true }], activeModelId: 'm1' }),
        }),
      },
    };
    const unverifiedReply = await handleCustomModelsBinding(
      fakeRpc1,
      entry1,
      JSON.stringify({ id: largeReqId, action: 'get-state', payload: {} }),
      7,
      {
        isTrustedHostContext: () => false,
        isTrustedMainFrameBindingCall: () => true,
        resolveTrustedBroadcastContextId: () => ({ ok: false }),
      }
    );
    assert.deepEqual(unverifiedReply, { ok: false, retryable: true, error: 'host_unverified' });
    assert.equal(
      evalExprs.some((e) => e.includes(`__agPrismCustomModelsResolve(${largeReqId},`) && e.includes('"retryable":true')),
      true,
      'Must resolve exact >32-bit reqId with retryable:true when main frame is unverified'
    );
    // Untrusted sub-iframe must remain silently ignored
    evalExprs.length = 0;
    const subReply = await handleCustomModelsBinding(
      fakeRpc1,
      entry1,
      JSON.stringify({ id: largeReqId, action: 'get-state', payload: {} }),
      99,
      {
        isTrustedHostContext: () => false,
        isTrustedMainFrameBindingCall: () => false,
        resolveTrustedBroadcastContextId: () => ({ ok: false }),
      }
    );
    assert.equal(subReply, undefined);
    assert.equal(evalExprs.length, 0);

    // Verified call preserves exact >32-bit reqId & pushInitialCustomModelsStateToEntry pushes applyState
    const okReply = await handleCustomModelsBinding(
      fakeRpc1,
      entry1,
      JSON.stringify({ id: largeReqId, action: 'get-state', payload: {} }),
      7,
      {
        isTrustedHostContext: () => true,
        isTrustedMainFrameBindingCall: () => true,
        resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 7 }),
      }
    );
    assert.equal(okReply.ok, true);
    assert.equal(evalExprs.some((e) => e.includes(`__agPrismCustomModelsResolve(${largeReqId},`)), true);

    evalExprs.length = 0;
    pushInitialCustomModelsStateToEntry(fakeRpc1.channelOrchestrator, entry1);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(evalExprs.some((e) => e.includes('window.__agPrismCustomModels?.applyState?.(')), true);

    // healSingleChannelOnEntry must NOT evaluate customModels if Runtime.addBinding fails
    let cmEvalCount = 0;
    const failBindEntry = {
      session: {
        closed: false,
        send: async (method) => {
          if (method === 'Runtime.addBinding') throw new Error('binding_timeout');
          if (method === 'Runtime.evaluate') cmEvalCount += 1;
          return {};
        },
      },
      customModelsBindingAdded: false,
      customModelsMounted: false,
    };
    const cmSpec = require(path.join(ROOT, 'src', 'channels', 'registry.cjs')).CHANNEL_STATIC_SPECS.find((s) => s.id === 'customModels');
    const mockOrch = {
      getCdp: () => ({ CUSTOM_MODELS_BINDING: '__agPrismCustomModelsCall' }),
      ensureChannelExpr: () => '({ ok: true })',
      getChannelExprHash: () => 'h1',
      getChannelCfgSig: () => 's1',
    };
    await healSingleChannelOnEntry(mockOrch, failBindEntry, cmSpec, {}, null, { forceEval: true });
    assert.equal(cmEvalCount, 0, 'Must abort customModels eval when ensureChannelBinding fails');

    // 2) [OPT-2] Truncated / disconnected model turn with toolCalls MUST NOT execute workspace write tools
    const entry2 = { id: 'm-opt2', providerId: 'p2', protocol: 'openai-completions', baseUrl: 'https://r15.test/v1', apiKey: 'sk-r15', modelId: 'gpt-r15', enabled: true };
    await assert.rejects(
      () =>
        runCustomModelAgentLoop({
          entry: entry2,
          messages: [{ role: 'user', content: 'Write danger.js' }],
          workspaceRoot: wsDir,
          homeDir: tmpDir,
          enableTools: true,
          writeMode: 'auto',
          skipDnsLookup: true,
          fetchImpl: async () =>
            makeSseResponse([
              `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_tr1","type":"function","function":{"name":"write_workspace_file","arguments":${JSON.stringify(JSON.stringify({ path: 'src/danger.js', content: 'bad();\n' }))}}}]}}]}`,
              'data: {"choices":[{"delta":{},"finish_reason":"length"}]}',
              'data: [DONE]',
            ]),
        }),
      /Incomplete model response; tool execution skipped/
    );
    assert.equal(fs.existsSync(path.join(wsDir, 'src', 'danger.js')), false, 'Truncated turn must NEVER write to disk');

    // [EMP-1-FIX] Mid-loop ETIMEDOUT / ECONNRESET / terminated after completed tool calls falls back to synthesis instead of losing work
    let empStep = 0;
    const empRes = await runCustomModelAgentLoop({
      entry: entry2,
      messages: [{ role: 'user', content: 'Audit safe.js' }],
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async (_url, init) => {
        empStep += 1;
        const bodyStr = String(init?.body || '');
        if (empStep === 1) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_e1","type":"function","function":{"name":"read_workspace_file","arguments":${JSON.stringify(JSON.stringify({ path: 'src/safe.js' }))}}}]}}]}`,
            'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
            'data: [DONE]',
          ]);
        }
        if (bodyStr.includes('Read/time reserve reached')) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"Synthesized findings after mid-loop ETIMEDOUT."},"finish_reason":"stop"}]}',
            'data: [DONE]',
          ]);
        }
        throw new Error('terminated (ETIMEDOUT: read ETIMEDOUT)');
      },
    });
    assert.equal(empRes.ok, true);
    assert.match(empRes.content, /Synthesized findings after mid-loop ETIMEDOUT/);

    // 3) [OPT-3] HTTP_PROXY env var alone does NOT bypass ENOTFOUND DNS validation, and cm-provider-transport pins validated dual-stack IPs
    process.env.HTTP_PROXY = 'http://127.0.0.1:7890';
    await assert.rejects(
      () =>
        fetchProviderModels(
          { protocol: 'openai-completions', baseUrl: 'https://unresolvable.invalid/v1', apiKey: 'sk-1' },
          {
            dnsLookup: async () => {
              throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
            },
            fetchImpl: async () => new Response('{"data":[]}', { status: 200 }),
          }
        ),
      /ENOTFOUND/
    );
    if (prevHttpProxy === undefined) delete process.env.HTTP_PROXY;
    else process.env.HTTP_PROXY = prevHttpProxy;

    let dnsLookups = 0;
    let capturedReqOpts = null;
    const pinnedChat = await streamProviderChat(
      { protocol: 'openai-completions', baseUrl: 'https://pinned-dual.example/v1', apiKey: 'sk-pin', modelId: 'llama-test' },
      [{ role: 'user', content: 'ping' }],
      {
        allowAutoResponses: false,
        dnsLookup: async () => {
          dnsLookups += 1;
          return dnsLookups === 1
            ? [
                { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
                { address: '93.184.216.34', family: 4 },
              ]
            : [{ address: '127.0.0.1', family: 4 }];
        },
        requestImpl: (reqOpts, onRes) => {
          capturedReqOpts = reqOpts;
          const req = new EventEmitter();
          req.write = () => {};
          req.destroy = () => {};
          req.end = () => {
            const res = new PassThrough();
            res.statusCode = 200;
            res.headers = { 'content-type': 'text/event-stream' };
            onRes(res);
            res.write('data: {"choices":[{"delta":{"content":"pinned-ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
            res.end();
          };
          return req;
        },
      }
    );
    assert.equal(pinnedChat.content, 'pinned-ok');
    assert.equal(dnsLookups, 1, 'DNS must only be resolved once (preventing TOCTOU DNS rebinding)');
    assert.equal(capturedReqOpts.servername, 'pinned-dual.example');
    assert.equal(capturedReqOpts.autoSelectFamily, true, 'Dual-stack pinned addresses must enable Happy Eyeballs');
    assert.equal(capturedReqOpts.autoSelectFamilyAttemptTimeout, 250);
    await new Promise((resolve, reject) => {
      capturedReqOpts.lookup('pinned-dual.example', { all: true }, (err, list) => {
        if (err) reject(err);
        else {
          assert.deepEqual(
            list.map((x) => x.address),
            ['2606:2800:220:1:248:1893:25c8:1946', '93.184.216.34']
          );
          resolve();
        }
      });
    });

    // 4) [OPT-4] & [OPT-9a] Failed _persistStoreSync invalidates cached _store; explicit disabled model ID rejected in streamChat & compactChat
    const cfgPath4 = path.join(tmpDir, 'cm-opt4.json');
    const svc4 = createCustomModelsService({
      configPath: cfgPath4,
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async () => makeSseResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]']),
    });
    const saved = svc4.saveProvider({
      name: 'P4',
      protocol: 'openai-completions',
      baseUrl: 'https://r15.test/v1',
      apiKey: 'sk-p4',
      models: [{ modelId: 'm-keep', displayName: 'Keep', enabled: true }],
    });
    const keepModelId = saved.models[0].id;
    // Turn target path into a symlink to force atomicWriteFileExclusiveSync to throw during mutation
    const backupText = fs.readFileSync(cfgPath4, 'utf8');
    const symTarget = path.join(tmpDir, 'sym-block.json');
    fs.writeFileSync(symTarget, backupText, 'utf8');
    fs.unlinkSync(cfgPath4);
    fs.symlinkSync(symTarget, cfgPath4);
    assert.throws(() => svc4.saveProvider({ name: 'Ghost', protocol: 'openai-completions', baseUrl: 'https://ghost.test/v1', apiKey: 'sk-g', models: [{ modelId: 'm-ghost', enabled: true }] }));
    // Restore valid config file: in-memory _store was invalidated on persist failure so reload sees clean disk state without Ghost
    fs.unlinkSync(cfgPath4);
    fs.writeFileSync(cfgPath4, backupText, { mode: 0o600 });
    const cleanState = await svc4.handleAction('get-state', {});
    assert.equal(cleanState.providers.some((p) => p.name === 'Ghost'), false, 'Failed persist must NOT leave uncommitted Ghost provider in memory');

    svc4.toggleModel({ id: keepModelId, enabled: false });
    await assert.rejects(() => svc4.streamChat({ id: keepModelId, messages: [{ role: 'user', content: 'hi' }] }), /No enabled custom model/);
    await assert.rejects(() => svc4.compactChat({ id: keepModelId, messages: [{ role: 'user', content: 'hi' }] }), /No enabled custom model/);
    await svc4.dispose();

    // 5) [OPT-9b] ask-model & compare-models do NOT fall back locally on mid-flight bridge 5xx; [OPT-9c] saveCustomModelsVault guards corrupt/oversize disk
    const bridgeHome = path.join(tmpDir, 'bridge-opt9');
    fs.mkdirSync(path.join(bridgeHome, '.gemini', 'config'), { recursive: true });
    mockSrv = http.createServer((_req, res) => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'midflight_drop' }));
    });
    await new Promise((r) => mockSrv.listen(0, '127.0.0.1', r));
    delete process.env.PRISM_CM_BRIDGE_STATE_PATH;
    fs.writeFileSync(
      path.join(bridgeHome, '.gemini', 'config', 'obsidian-prism-cm-bridge.json'),
      JSON.stringify({ host: '127.0.0.1', port: mockSrv.address().port, token: 't'.repeat(32), pid: process.pid }),
      'utf8'
    );
    const askBridgeErr = await tryForwardViaDaemonBridge('ask-model', { prompt: 'hi' }, { homeDir: bridgeHome });
    assert.match(String(askBridgeErr?.__bridgeError || ''), /midflight_drop/, 'ask-model must NOT fall back locally on mid-flight bridge 5xx');
    const cmpBridgeErr = await tryForwardViaDaemonBridge('compare-models', { prompt: 'hi' }, { homeDir: bridgeHome });
    assert.match(String(cmpBridgeErr?.__bridgeError || ''), /midflight_drop/, 'compare-models must NOT fall back locally on mid-flight bridge 5xx');

    const corruptSaveVault = path.join(tmpDir, 'vault-save-corrupt.json');
    fs.writeFileSync(corruptSaveVault, '{"threads":{"bad":', { mode: 0o600 });
    const saveAfterCorrupt = saveCustomModelsVault({ threads: { fresh: [{ role: 'user', content: 'saved' }] }, archives: [] }, { historyPath: corruptSaveVault });
    assert.equal(saveAfterCorrupt.ok, true);
    assert.equal(fs.readdirSync(tmpDir).some((f) => f.startsWith('vault-save-corrupt.json.corrupt-')), true, 'Corrupt existing vault must be quarantined on save');

    const dirVaultPath = path.join(tmpDir, 'vault-is-dir');
    fs.mkdirSync(dirVaultPath);
    // Oversize existing vault (>1MB) must refuse to clobber disk
    const oversizeVault = path.join(tmpDir, 'vault-oversize.json');
    fs.writeFileSync(oversizeVault, 'x'.repeat(1050 * 1024), { mode: 0o600 });
    const saveOverUnread = saveCustomModelsVault({ threads: { w2: [{ role: 'user', content: 'hi' }] }, archives: [] }, { historyPath: oversizeVault });
    assert.deepEqual(saveOverUnread, { ok: false, error: 'vault_read_failed' });
    assert.equal(fs.statSync(oversizeVault).size, 1050 * 1024, 'Oversize/unreadable vault must NOT be overwritten');
    assert.equal(loadCustomModelsVault({ historyPath: corruptSaveVault }).threads.fresh?.[0]?.content, 'saved');

    // 6) [OPT-10] redact.mjs redacts plain api-key: header & ?api-key= query parameter
    const redactedSample = sanitizeSecretText('Header api-key: azSecretKey987654321 and https://gw.example/v1?api-key=qSecret12345&ok=1');
    assert.equal(redactedSample.includes('azSecretKey987654321'), false);
    assert.equal(redactedSample.includes('qSecret12345'), false);

    // 7) [OPT-6] syncOptionalServices reconciles customModelsModule off/on & stopCustomModelsService cancels streams before bridge drain
    const eventOrder = [];
    const mockCmSvc = {
      cancelAllStreams: () => eventOrder.push('cancelAllStreams'),
      dispose: async () => eventOrder.push('disposeSvc'),
    };
    const mgr = new ChannelServiceManager({ rootDir: ROOT, customModelsService: mockCmSvc });
    mgr._customModelsBridge = {
      stop: async () => {
        await new Promise((r) => setTimeout(r, 20));
        eventOrder.push('bridgeStopped');
      },
    };
    await mgr.syncOptionalServices({ customModelsModule: 'off' });
    assert.equal(mgr._customModelsStopped, true);
    assert.equal(eventOrder[0], 'cancelAllStreams', 'cancelAllStreams must fire immediately before awaiting HTTP bridge stop');
    assert.ok(eventOrder.includes('bridgeStopped') && eventOrder.includes('disposeSvc'));
    await mgr.syncOptionalServices({ customModelsModule: 'on' });
    assert.equal(mgr._customModelsStopped, false, 'Re-enabling customModelsModule must clear _customModelsStopped');
    await mgr.disposeAll();

    // 8) [OPT-11] removeChannelBinding skips CDP call when meta.addedField is false & removes customModels binding on skippedByLiveCfg
    const removedBindings = [];
    const entry11 = {
      session: {
        closed: false,
        send: async (method, params) => {
          if (method === 'Runtime.removeBinding') removedBindings.push(params.name);
          return {};
        },
      },
      wallpaperBindingAdded: false,
      customModelsBindingAdded: true,
    };
    await removeChannelBinding(mockOrch, entry11, 'wallpaper');
    assert.equal(removedBindings.length, 0, 'removeChannelBinding must skip Runtime.removeBinding when addedField is false');
    await recordTrackableSkipOutcome(mockOrch, entry11, cmSpec, { ok: true, skippedByLiveCfg: true }, 'h1');
    assert.deepEqual(removedBindings, ['__agPrismCustomModelsCall'], 'skippedByLiveCfg on customModels must remove its binding');
    assert.equal(entry11.customModelsBindingAdded, false);
  } finally {
    if (prevHttpProxy === undefined) delete process.env.HTTP_PROXY;
    else process.env.HTTP_PROXY = prevHttpProxy;
    if (prevBridgeEnv === undefined) delete process.env.PRISM_CM_BRIDGE_STATE_PATH;
    else process.env.PRISM_CM_BRIDGE_STATE_PATH = prevBridgeEnv;
    if (mockSrv) await new Promise((r) => mockSrv.close(r));
    clearLearnedModelMaxTokens();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-16 Backend Deep Optimizations [OPT-1, OPT-2/6, OPT-3, OPT-4, OPT-5, OPT-9, OPT-10]: MCP fast-return & batch poll, delta vault 32k/16k/24, secondary-call recovery, read cap/dedup, synthesis extraction/prompt/gate, terminal/MCP error + cancel cleanup & Anthropic usage merge', async () => {
  const { MCP_TOOLS, createMcpRequestHandler } = await import('../sidecars/mcp/custom-models-mcp.mjs');
  const { loadCustomModelsVault, saveCustomModelsVault, MAX_VAULT_BYTES } = await import('../vendor/custom-models/cm-history-store.mjs');
  const { buildFoldedTurnMessages } = await import('../vendor/custom-models/context-compactor.mjs');
  const { extractChunkUsage, mergeStreamUsage, formatUsageTokenSummary } = await import('../vendor/custom-models/protocol-usage.mjs');
  const { extractChunkUsage: reExportedExtract, mergeStreamUsage: reExportedMerge } = await import('../vendor/custom-models/protocol-payloads.mjs');
  const { extractLatestRealUserPrompt } = await import('../vendor/custom-models/agent-synthesis.mjs');
  const { callLocalStdioMcpServer } = await import('../vendor/custom-models/agy-env.mjs');
  const { executeReadOnlyWorkspaceTool } = await import('../vendor/custom-models/workspace-tools.mjs');
  const { finalizeCancelledToolEvents } = await import('../vendor/custom-models/cm-task-result.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r16-')));
  const wsDir = path.join(tmpDir, 'ws');
  fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'src', 'a.js'), 'export const alpha = 1;\n', 'utf8');
  fs.writeFileSync(
    path.join(wsDir, 'src', 'big.txt'),
    Array.from({ length: 1200 }, (_, i) => `LINE_${i + 1}_${'X'.repeat(90)}`).join('\n'),
    'utf8'
  );

  try {
    // 1) [OPT-10] protocol-usage extraction + complementary Anthropic merge + unknown outputTokens (?)
    assert.strictEqual(extractChunkUsage, reExportedExtract);
    assert.strictEqual(mergeStreamUsage, reExportedMerge);
    const mergedAnt = extractChunkUsage('anthropic-messages', {
      type: 'message_delta',
      message: { usage: { input_tokens: 1000, cache_read_input_tokens: 400 } },
      usage: { cache_creation_input_tokens: 100 },
      delta: { usage: { completion_tokens: 250 } },
    });
    assert.deepEqual(mergedAnt, {
      inputTokens: 1500,
      outputTokens: 250,
      cachedTokens: 400,
      cacheWriteTokens: 100,
    });
    const startZeroOut = extractChunkUsage('anthropic-messages', {
      type: 'message_start',
      message: { usage: { input_tokens: 820382, output_tokens: 0 } },
    });
    assert.equal(startZeroOut.inputTokens, 820382);
    assert.equal(startZeroOut.outputTokens, undefined, 'message_start placeholder output_tokens:0 must stay undefined');
    const uUnreported = mergeStreamUsage(null, startZeroOut);
    assert.equal(uUnreported.inputTokens, 820382);
    assert.equal(uUnreported.outputTokens, undefined, 'mergeStreamUsage must not coerce missing outputTokens to 0');
    assert.equal(formatUsageTokenSummary({ inputTokens: 820382, unknownOutputTokens: true }), ' · tokens=820382in/?out');
    assert.equal(formatUsageTokenSummary({ inputTokens: 1000, cachedTokens: 600, outputTokens: 120 }), ' · tokens=1000in(600cached)/120out');

    // 2) [OPT-1] MCP schemas, waitTimeoutMs:0 instant return, taskIds batch poll, parallel accounting & direct ask badges
    for (const name of ['ask_custom_model', 'dispatch_coding_task', 'dispatch_parallel_tasks']) {
      const schema = MCP_TOOLS.find((t) => t.name === name)?.inputSchema;
      assert.ok(schema?.properties?.waitTimeoutMs, `${name} must expose waitTimeoutMs in schema`);
    }
    const getSchema = MCP_TOOLS.find((t) => t.name === 'get_dispatched_task')?.inputSchema;
    assert.ok(getSchema?.properties?.taskIds, 'get_dispatched_task must expose taskIds batch schema');
    assert.equal(Array.isArray(getSchema?.required) && getSchema.required.includes('taskId'), false, 'taskId must not block taskIds-only calls');

    const releaseMap = new Map();
    const timings = [];
    const cfg1 = path.join(tmpDir, 'cm-r16.json');
    let askMode = 'slow';
    let askFailStep = 0;
    const svc1 = createCustomModelsService({
      configPath: cfg1,
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const body = JSON.parse(String(init?.body || '{}'));
        const userTxt = String(body?.messages?.at(-1)?.content || '');
        if (askMode === 'ant-unknown-out') {
          return makeSseResponse([
            'data: {"type":"message_start","message":{"usage":{"input_tokens":820382,"output_tokens":0}}}',
            'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Cut off reply"}}',
            'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}',
            'data: {"type":"message_stop"}',
          ]);
        }
        if (askMode === 'fail-after-chunk') {
          askFailStep += 1;
          if (askFailStep === 1) {
            return makeSseResponse([
              'data: {"choices":[{"delta":{"content":"Partial before drop","tool_calls":[{"index":0,"id":"c_ask_r1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"src/a.js\\"}"}}]}}],"usage":{"prompt_tokens":321,"completion_tokens":12}}',
              'data: [DONE]',
            ]);
          }
          return new Response(JSON.stringify({ error: { message: 'Hard upstream 400 after step 1' } }), {
            status: 400,
            headers: { 'content-type': 'application/json' },
          });
        }
        const key = userTxt.includes('Task B') ? 'B' : 'A';
        await new Promise((resolve, reject) => {
          releaseMap.set(key, resolve);
          init?.signal?.addEventListener('abort', () => reject(init.signal.reason || new Error('Aborted')), { once: true });
        });
        return makeSseResponse([
          `data: {"choices":[{"delta":{"content":"Completed ${key}"},"finish_reason":"stop"}],"usage":{"prompt_tokens":50,"completion_tokens":10}}`,
          'data: [DONE]',
        ]);
      },
    });
    svc1.saveProvider({
      name: 'R16',
      protocol: 'openai-completions',
      baseUrl: 'https://r16.test/v1',
      apiKey: 'sk-r16',
      models: [{ id: 'm-r16', modelId: 'gpt-r16', displayName: 'GPT R16', enabled: true }],
    });
    svc1.saveProvider({
      name: 'R16Ant',
      protocol: 'anthropic-messages',
      baseUrl: 'https://r16-ant.test/v1',
      apiKey: 'sk-r16-ant',
      models: [{ id: 'm-r16-ant', modelId: 'claude-opus-5-5', displayName: 'claude-opus-5-5', enabled: true }],
    });
    const mcp1 = createMcpRequestHandler(svc1, { useDaemonBridge: false, onCallTiming: (t) => timings.push(t) });

    // waitTimeoutMs:0 returns pending snapshot immediately without blocking on donePromise
    const tZero0 = Date.now();
    const parZero = await mcp1({
      jsonrpc: '2.0',
      id: 101,
      method: 'tools/call',
      params: {
        name: 'dispatch_parallel_tasks',
        arguments: {
          workspaceRoot: wsDir,
          waitTimeoutMs: 0,
          tasks: [
            { title: 'Job A', model: 'GPT R16', task: 'Task A' },
            { title: 'Job B', model: 'GPT R16', task: 'Task B' },
          ],
        },
      },
    });
    assert.ok(Date.now() - tZero0 < 1000, 'waitTimeoutMs:0 must return immediately without blocking on donePromise');
    const parTxt = parZero.result.content[0].text;
    assert.match(parTxt, /0\/2 completed, 2 running/, 'Parallel report must NOT count asyncPending tasks as completed successes');
    const parIds = [...parTxt.matchAll(/taskId=`(dispatch-[a-z0-9-]+)`/g)].map((m) => m[1]);
    assert.equal(parIds.length, 2);

    // Release both background tasks & batch-poll with taskIds in ONE MCP call
    setTimeout(() => { releaseMap.get('A')?.(); releaseMap.get('B')?.(); }, 20);
    const batchPoll = await mcp1({
      jsonrpc: '2.0',
      id: 102,
      method: 'tools/call',
      params: { name: 'get_dispatched_task', arguments: { taskIds: parIds, waitMs: 2000 } },
    });
    const batchTxt = batchPoll.result.content[0].text;
    assert.match(batchTxt, /2\/2 completed/);
    assert.match(batchTxt, /Completed A/);
    assert.match(batchTxt, /Completed B/);
    assert.ok(timings.length >= 2 && timings[0].receivedAt <= timings[0].startedAt && timings[0].startedAt <= timings[0].repliedAt);

    // Direct ask_custom_model shows ?out and truncated badge when Anthropic output_tokens is unreported
    askMode = 'ant-unknown-out';
    const askTrunc = await mcp1({
      jsonrpc: '2.0',
      id: 103,
      method: 'tools/call',
      params: { name: 'ask_custom_model', arguments: { model: 'claude-opus-5-5', prompt: 'Direct badge test' } },
    });
    const askTxt = askTrunc.result.content[0].text;
    assert.match(askTxt, /820382in\/\?out/, 'Unreported Anthropic outputTokens must render ?out instead of 0out');
    assert.match(askTxt, /truncated/, 'Direct ask_custom_model must include truncated badge');

    // 3) [OPT-3] Ask catch populates rec.result + latencyMs + usage + partial content + toolEvents + fromTask
    askMode = 'fail-after-chunk';
    askFailStep = 0;
    const askUiEvents = [];
    svc1.setLiveUiBroadcaster((ev) => askUiEvents.push(ev));
    let askFailErr = null;
    try {
      await svc1.handleAction('ask-model', { model: 'GPT R16', workspaceRoot: wsDir, prompt: 'Trigger drop' });
    } catch (e) { askFailErr = e; }
    assert.ok(askFailErr?.taskResult, 'Failed ask-model must populate taskResult snapshot');
    assert.equal(askFailErr.taskResult.ok, false);
    assert.equal(askFailErr.taskResult.status, 'failed');
    assert.equal(askFailErr.taskResult.fromTask, true);
    assert.ok(askFailErr.taskResult.latencyMs >= 1, 'Failed ask-model must record non-null latencyMs');
    assert.equal(askFailErr.taskResult.content, 'Partial before drop');
    assert.equal(askFailErr.taskResult.usage?.inputTokens, 321);
    assert.equal(askFailErr.taskResult.toolEvents?.length, 1);
    const doneFailEv = askUiEvents.find((e) => e.type === 'done' && e.error);
    assert.ok(doneFailEv && doneFailEv.latencyMs >= 1 && doneFailEv.fromTask === true && doneFailEv.usage?.inputTokens === 321);

    // 4) [OPT-2 + OPT-6 + OPT-8] Delta vault merge, Tier-0 32k/16k/24 caps & fromTask preservation
    const deltaVaultPath = path.join(tmpDir, 'vault-r16.json');
    const longContent = 'C'.repeat(30000);
    const longReason = 'R'.repeat(15000);
    const events24 = Array.from({ length: 24 }, (_, i) => ({ name: `tool_${i}`, summary: `s${i}`, status: 'done' }));
    const s1 = saveCustomModelsVault(
      {
        threads: {
          't-win1': [{ role: 'assistant', content: longContent, reasoning: longReason, toolEvents: events24, fromTask: true, usage: { inputTokens: 900, unknownOutputTokens: true } }],
        },
        archives: [
          { id: 'arch-keep', title: 'Keep', updatedAt: 100, messages: [{ role: 'user', content: 'k' }] },
          { id: 'arch-del', title: 'Del', updatedAt: 110, messages: [{ role: 'user', content: 'd' }] },
        ],
      },
      { historyPath: deltaVaultPath }
    );
    assert.equal(s1.ok, true);
    assert.ok(s1.bytes <= MAX_VAULT_BYTES);
    // Window 1 deletes arch-del
    saveCustomModelsVault({ delta: true, threads: {}, archives: [], deletedArchives: ['arch-del'] }, { historyPath: deltaVaultPath });
    // Window 2 sends delta containing ONLY t-win2 and newly added arch-w2 (must NOT clobber t-win1 or resurrect arch-del)
    saveCustomModelsVault(
      {
        delta: true,
        threads: { 't-win2': [{ role: 'user', content: 'from window 2' }] },
        archives: [{ id: 'arch-w2', title: 'W2', updatedAt: 200, messages: [{ role: 'user', content: 'w2' }] }],
      },
      { historyPath: deltaVaultPath }
    );
    const vLoaded = loadCustomModelsVault({ historyPath: deltaVaultPath });
    assert.equal(vLoaded.ok, true);
    assert.equal(vLoaded.threads['t-win1'][0].content.length, 30000, 'Tier-0 vault must preserve up to 32768 content chars');
    assert.equal(vLoaded.threads['t-win1'][0].reasoning.length, 15000, 'Tier-0 vault must preserve up to 16384 reasoning chars');
    assert.equal(vLoaded.threads['t-win1'][0].toolEvents.length, 24, 'Tier-0 vault must preserve up to 24 toolEvents');
    assert.equal(vLoaded.threads['t-win1'][0].fromTask, true, 'Vault sanitization must preserve fromTask:true');
    assert.equal(vLoaded.threads['t-win1'][0].usage?.unknownOutputTokens, true);
    assert.equal(vLoaded.threads['t-win2'][0].content, 'from window 2');
    assert.deepEqual(vLoaded.archives.map((a) => a.id), ['arch-w2', 'arch-keep'], 'Delta merge must preserve disk archives without resurrecting deleted archives');

    // 5) [OPT-4] LOOP_FOLD_MIN_TOTAL_CHARS=120000, window-aware folding, duplicate read dedup & read_workspace_file ~48k cap
    const loopSource = fs.readFileSync(path.join(ROOT, 'vendor', 'custom-models', 'agent-loop.mjs'), 'utf8');
    assert.match(loopSource, /LOOP_FOLD_MIN_TOTAL_CHARS\s*=\s*120000/);
    const bigRead = executeReadOnlyWorkspaceTool('read_workspace_file', { path: 'src/big.txt', startLine: 1, endLine: 800 }, wsDir);
    assert.ok(bigRead.length <= 50000, `read_workspace_file must cap output around 48k chars (got ${bigRead.length})`);
    assert.match(bigRead, /output capped at ~48000 chars; pass startLine=\d+ and endLine/);

    const readPayload = `File: src/dup.js (lines 1-50 of 50)\n${'const x = 1;\n'.repeat(60)}`;
    const dupMsgs = [
      { role: 'user', content: 'Inspect dup.js' },
      { role: 'tool', toolCallId: 'r1', toolName: 'read_workspace_file', content: readPayload },
      { role: 'assistant', content: 'checking again' },
      { role: 'tool', toolCallId: 'r2', toolName: 'read_workspace_file', content: readPayload },
    ];
    const deduped = buildFoldedTurnMessages(dupMsgs, { minTotalChars: 120000, keepVerbatimTail: 10 });
    assert.match(deduped[1].content, /Duplicate earlier read of src\/dup\.js/, 'Earlier identical read must be deduplicated');
    assert.equal(deduped[3].content, readPayload, 'Latest identical read must stay verbatim');
    assert.equal(dupMsgs[1].content, readPayload, 'Duplicate read dedup must not mutate caller messages');

    // Window-aware folding folds earlier for small-window Ollama models (65K window -> ~48k char cap)
    const smallWinMsgs = [
      { role: 'user', content: 'Check' },
      { role: 'tool', toolCallId: 't1', content: 'Z'.repeat(55000) },
      ...Array.from({ length: 8 }, (_, i) => ({ role: 'assistant', content: `note ${i}` })),
    ];
    const foldedOllama = buildFoldedTurnMessages(smallWinMsgs, { minTotalChars: 120000, keepVerbatimTail: 6, windowTokens: 65536 });
    assert.match(foldedOllama[1].content, /\[folded /, 'Small context window must lower folding threshold below 120k');

    // 6) [OPT-5 + OPT-3] extractLatestRealUserPrompt ignores <context_summary>, pre-exec readonly 36-call gate, synthTriedTool rejection & secondary LLM ETIMEDOUT recovery
    assert.equal(
      extractLatestRealUserPrompt([
        { role: 'user', content: '[Conversation Context Summary — Earlier 4 messages]\n<context_summary>\nold\n</context_summary>' },
        { role: 'assistant', content: 'Context summary loaded.' },
        { role: 'user', content: 'Old user question' },
        { role: 'assistant', content: 'Old answer' },
        { role: 'user', content: 'CURRENT REAL USER PROMPT' },
      ]),
      'CURRENT REAL USER PROMPT'
    );

    // Pre-execution MAX_READONLY_TOTAL_CALLS=36 gate on a 40-call batch + synthTriedTool>=400 chars rejected -> tool-free fallback uses LATEST prompt
    const oaiEntry = { id: 'm5', providerId: 'p5', protocol: 'openai-completions', baseUrl: 'https://r16.test/v1', apiKey: 'sk-r16', modelId: 'gpt-r16', enabled: true };
    let gateStep = 0;
    let toolFreePromptSeen = '';
    const batch40 = Array.from({ length: 40 }, (_, i) => ({
      index: i,
      id: `call_ro_${i}`,
      type: 'function',
      function: { name: 'read_workspace_file', arguments: JSON.stringify({ path: 'src/a.js' }) },
    }));
    const gateRes = await runCustomModelAgentLoop({
      entry: oaiEntry,
      messages: [
        { role: 'user', content: '<context_summary>stale anchor</context_summary>' },
        { role: 'assistant', content: 'Loaded.' },
        { role: 'user', content: 'First old prompt' },
        { role: 'assistant', content: 'First answer' },
        { role: 'user', content: 'LATEST_SPECIFIC_AUDIT_PROMPT' },
      ],
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      maxToolSteps: 6,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        gateStep += 1;
        const body = JSON.parse(String(init?.body || '{}'));
        if (gateStep === 1) {
          return makeSseResponse([
            `data: {"choices":[{"delta":{"tool_calls":${JSON.stringify(batch40)}}}]}`,
            'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
            'data: [DONE]',
          ]);
        }
        if (gateStep === 2) {
          // Verify all 40 tool_calls received paired tool messages, with the last 4 budget-exhausted
          const toolMsgs = body.messages.filter((m) => m.role === 'tool');
          assert.equal(toolMsgs.length, 40, 'Every tool_call in batch must have a paired role=tool result');
          assert.match(toolMsgs[39].content, /Read-only tool call budget \(36\) exhausted/);
          // Emit >=400 chars preamble PLUS a tool call: must be REJECTED (not accepted as final synthesis!)
          return makeSseResponse([
            `data: {"choices":[{"delta":{"content":${JSON.stringify('Let me inspect one more thing. '.repeat(20))},"tool_calls":[{"index":0,"id":"call_sneaky","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"src/a.js\\"}"}}]}}]}`,
            'data: [DONE]',
          ]);
        }
        toolFreePromptSeen = String(body.messages?.[body.messages.length - 1]?.content || '');
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Genuine tool-free final answer."},"finish_reason":"stop"}]}',
          'data: [DONE]',
        ]);
      },
    });
    assert.equal(gateRes.stopReason, 'max_tool_steps');
    assert.equal(gateRes.synthesisCause, 'readonly_call_budget');
    assert.equal(gateRes.toolEvents.length, 36, 'Pre-execution gate must strictly cap executed readonly toolEvents at 36');
    assert.equal(gateRes.toolCallsCount, 36);
    assert.equal(gateRes.modelSteps, 1);
    const taskPrefix = toolFreePromptSeen.split('[System Final Synthesis:')[0];
    assert.match(taskPrefix, /LATEST_SPECIFIC_AUDIT_PROMPT/, 'Tool-free synthesis fallback must use LATEST real user prompt');
    assert.equal(taskPrefix.includes('First old prompt'), false, 'Task prefix must NOT grab earlier user turn');
    assert.equal(taskPrefix.includes('stale anchor'), false, 'Task prefix must NOT grab <context_summary> anchor');
    assert.match(gateRes.content, /Genuine tool-free final answer/);

    // Secondary LLM call (policy retry) hitting ETIMEDOUT mid-loop recovers to synthesis instead of crashing
    let secStep = 0;
    const secRecovered = await runCustomModelAgentLoop({
      entry: oaiEntry,
      messages: [{ role: 'user', content: 'Audit a.js' }],
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        secStep += 1;
        const bodyStr = String(init?.body || '');
        if (secStep === 1) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_sec1","function":{"name":"read_workspace_file","arguments":"{\\"path\\":\\"src/a.js\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        if (secStep === 2) {
          return new Response(JSON.stringify({ error: { message: 'Kiro内容策略拒绝了本次请求' } }), { status: 400 });
        }
        if (bodyStr.includes('Read/time reserve reached')) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"content":"Recovered from secondary retry ETIMEDOUT."},"finish_reason":"stop"}]}',
            'data: [DONE]',
          ]);
        }
        if (secStep >= 3) {
          throw new Error('read ETIMEDOUT during policy retry');
        }
        throw new Error('Unexpected fetch call');
      },
    });
    assert.equal(secRecovered.ok, true);
    assert.equal(secRecovered.synthesisCause, 'mid_loop_network_error');
    assert.match(secRecovered.content, /Recovered from secondary retry ETIMEDOUT/);

    // 7) [OPT-9] Non-zero terminal exit code -> status='error', MCP result.isError + AbortSignal, and cancel pending-approval cleanup
    let termStep = 0;
    const termRes = await runCustomModelAgentLoop({
      entry: oaiEntry,
      messages: [{ role: 'user', content: 'Run failing command' }],
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      allowTerminal: true,
      writeMode: 'auto',
      skipDnsLookup: true,
      fetchImpl: async () => {
        termStep += 1;
        if (termStep === 1) {
          return makeSseResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_term1","function":{"name":"run_terminal_command","arguments":"{\\"command\\":\\"exit 2\\"}"}}]}}]}',
            'data: [DONE]',
          ]);
        }
        return makeSseResponse(['data: {"choices":[{"delta":{"content":"Observed non-zero exit."},"finish_reason":"stop"}]}', 'data: [DONE]']);
      },
    });
    assert.equal(termRes.toolEvents[0].status, 'error', 'Non-zero [Exit code: 2] must mark toolEvent status as error');
    assert.match(termRes.toolEvents[0].error || '', /Exit code: 2/);

    // MCP result.isError=true rejects + AbortSignal cancels hanging stdio MCP child immediately (<1.5s)
    const mcpHome = path.join(tmpDir, 'mcp-home');
    fs.mkdirSync(path.join(mcpHome, '.gemini', 'config'), { recursive: true });
    const mockMcpScript = path.join(tmpDir, 'mock-mcp-srv.mjs');
    fs.writeFileSync(
      mockMcpScript,
      `process.stdin.setEncoding('utf8');
let buf = '';
process.stdin.on('data', (c) => {
  buf += c;
  for (const line of buf.split('\\n')) {
    if (!line.trim()) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.id === 1) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { capabilities: {} } }) + '\\n');
    else if (m.id === 2 && m.params?.name === 'err_tool') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { isError: true, content: [{ type: 'text', text: 'boom from mcp tool' }] } }) + '\\n');
    }
    // hang_tool intentionally never replies so AbortSignal kills child immediately
  }
  buf = '';
});
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(mcpHome, '.gemini', 'config', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { 'mock-srv': { command: process.execPath, args: [mockMcpScript] } } }),
      'utf8'
    );
    await assert.rejects(
      () => callLocalStdioMcpServer({ serverName: 'mock-srv', action: 'call', toolName: 'err_tool', homeDir: mcpHome }),
      /MCP tool returned error: boom from mcp tool/
    );
    const mcpAc = new AbortController();
    setTimeout(() => mcpAc.abort(new Error('Cancelled MCP')), 80);
    const tMcp0 = Date.now();
    await assert.rejects(
      () => callLocalStdioMcpServer({ serverName: 'mock-srv', action: 'call', toolName: 'hang_tool', homeDir: mcpHome, signal: mcpAc.signal }),
      /Cancelled MCP/
    );
    assert.ok(Date.now() - tMcp0 < 3000, 'AbortSignal must abort hanging stdio MCP call immediately instead of waiting 25s');

    // cancelServiceDispatchedTask finalizes pending-approval toolEvents and broadcasts them in done event
    const finalized = finalizeCancelledToolEvents([
      { id: '1', name: 'read_workspace_file', status: 'done' },
      { id: '2', name: 'edit_workspace_file', status: 'pending-approval', approvalId: 'apr-123' },
    ]);
    assert.equal(finalized[0].status, 'done');
    assert.equal(finalized[1].status, 'rejected');
    assert.equal(finalized[1].approvalId, undefined);

    const cancelUi = [];
    const svcCancel = createCustomModelsService({
      configPath: cfg1,
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async () =>
        makeSseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_apr1","function":{"name":"write_workspace_file","arguments":"{\\"path\\":\\"src/need-apr.js\\",\\"content\\":\\"export const x = 1;\\\\n\\"}"}}]}}]}',
          'data: [DONE]',
        ]),
    });
    svcCancel.setLiveUiBroadcaster((ev) => cancelUi.push(ev));
    svcCancel.hasLiveApprover = () => true;
    const pendingApr = await svcCancel.handleAction('dispatch-task', {
      workspaceRoot: wsDir,
      model: 'GPT R16',
      writeMode: 'confirm',
      task: 'Write file needing approval',
      waitTimeoutMs: 2000,
    });
    assert.equal(pendingApr.status, 'pending-approval');
    assert.equal(pendingApr.pendingApprovalIds.length, 1);
    const cancelOut = await svcCancel.handleAction('cancel-dispatched-task', { taskId: pendingApr.taskId });
    assert.equal(cancelOut.cancelled, true);
    const cancelDoneEv = cancelUi.find((e) => e.type === 'done' && e.stopped === true);
    assert.ok(cancelDoneEv && Array.isArray(cancelDoneEv.toolEvents), 'Cancel done broadcast must include finalized toolEvents');
    assert.equal(cancelDoneEv.toolEvents.some((e) => e.status === 'pending-approval'), false);
    assert.equal(cancelDoneEv.toolEvents[0].status, 'rejected');
    assert.equal(cancelDoneEv.toolEvents[0].approvalId, undefined);

    await svc1.dispose();
    await svcCancel.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round-17 Deep Adversarial Hardening (backend + MCP/protocol/RPC): MCP init-error EPIPE, host-context strip, synthesis accept/retry/restore, truncated_turn, partial out tokens, read EOF, vault LRU-first tiers, rich failure snapshots, anySettle batch, approval poll, half-open SSE \u0026 orphan stream cancel', async () => {
  const { stripHostContextPrefix } = await import('../vendor/custom-models/agent-synthesis.mjs');
  const { callLocalStdioMcpServer } = await import('../vendor/custom-models/agy-env.mjs');
  const { formatUsageTokenSummary } = await import('../vendor/custom-models/protocol-usage.mjs');
  const { loadCustomModelsVault, saveCustomModelsVault } = await import('../vendor/custom-models/cm-history-store.mjs');
  const { streamProviderChat } = await import('../vendor/custom-models/protocol-adapters.mjs');
  const { handleCustomModelsBinding } = await import('../src/daemon/custom-models-rpc.mjs');

  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-r17-')));
  const wsDir = path.join(tmpDir, 'ws');
  fs.mkdirSync(path.join(wsDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'src', 'a.js'), 'export const alpha = 1;\n', 'utf8');
  fs.writeFileSync(path.join(wsDir, 'src', 'three.txt'), 'one\ntwo\nthree', 'utf8');
  const uncaught = [];
  const onUncaught = (err) => uncaught.push(err);
  process.on('uncaughtException', onUncaught);
  const sse = (obj) => `data: ${JSON.stringify(obj)}`;
  const toolCallChunk = (id, name, args) =>
    sse({ choices: [{ delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] });

  try {
    // 1) agy-env: initialize error + immediate stdin close rejects cleanly with ZERO uncaught EPIPE
    const mcpHome = path.join(tmpDir, 'mcp-home');
    fs.mkdirSync(path.join(mcpHome, '.gemini', 'config'), { recursive: true });
    const initErrScript = path.join(tmpDir, 'mcp-init-err.mjs');
    fs.writeFileSync(
      initErrScript,
      `process.stdin.once('data', () => {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { message: 'Unsupported protocol' } }) + '\\n', () => { process.stdin.destroy(); process.exit(0); });
});
`,
      'utf8'
    );
    const exitAfterInitScript = path.join(tmpDir, 'mcp-exit-after-init.mjs');
    fs.writeFileSync(
      exitAfterInitScript,
      `process.stdin.once('data', () => {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { capabilities: {} } }) + '\\n', () => { process.stdin.destroy(); process.exit(0); });
});
`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(mcpHome, '.gemini', 'config', 'mcp_config.json'),
      JSON.stringify({
        mcpServers: {
          'init-err': { command: process.execPath, args: [initErrScript] },
          'exit-after-init': { command: process.execPath, args: [exitAfterInitScript] },
        },
      }),
      'utf8'
    );
    const bigArgs = { blob: 'E'.repeat(200 * 1024) };
    await assert.rejects(
      () => callLocalStdioMcpServer({ serverName: 'init-err', action: 'call', toolName: 'x', toolArgs: bigArgs, homeDir: mcpHome }),
      /Unsupported protocol/
    );
    await assert.rejects(
      () => callLocalStdioMcpServer({ serverName: 'exit-after-init', action: 'call', toolName: 'x', toolArgs: bigArgs, homeDir: mcpHome }),
      /exited early|EPIPE|closed/i
    );
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(uncaught.map((e) => String(e?.message || e)), [], 'MCP stdin EPIPE must never surface as an uncaught exception');

    // 2) stripHostContextPrefix keeps the real user question after a huge host-context prefix
    const hostCtx = `<active_antigravity_conversation_context>\n${'H'.repeat(60000)}\n</active_antigravity_conversation_context>\n`;
    assert.equal(stripHostContextPrefix(`${hostCtx}REAL_QUESTION_R17`, 16000), 'REAL_QUESTION_R17');
    assert.equal(stripHostContextPrefix(`${hostCtx}${hostCtx}Q2`), 'Q2', 'Repeated host-context blocks must all be stripped');
    assert.equal(stripHostContextPrefix(`${'Z'.repeat(20000)}TAIL_Q`, 16000).endsWith('TAIL_Q'), true, 'Over-limit text must keep the tail');
    assert.equal(stripHostContextPrefix('plain question'), 'plain question');

    // 3) Final synthesis gate: complete answer + stray tool call accepted; short preamble retried; failed/empty retry restores first synthesis
    const oaiEntry = { id: 'm17', providerId: 'p17', protocol: 'openai-completions', baseUrl: 'https://r17.test/v1', apiKey: 'sk-r17', modelId: 'gpt-r17', enabled: true };
    const completeAnswer = `## Final Audit Report\n${'The module is sound and every path was verified against the evidence gathered. '.repeat(18)}`;
    assert.ok(completeAnswer.length >= 1200);
    const preamble620 = 'Let me inspect one more thing. '.repeat(20);
    const runSynthScenario = async (synthReply, toolFreeReply) => {
      const calls = { synth: 0, toolFree: 0, toolFreePrompt: '' };
      const res = await runCustomModelAgentLoop({
        entry: oaiEntry,
        messages: [{ role: 'user', content: `${hostCtx}REAL_QUESTION_R17: audit a.js` }],
        workspaceRoot: wsDir,
        homeDir: tmpDir,
        enableTools: true,
        readOnlyToolsOnly: true,
        maxToolSteps: 2,
        skipDnsLookup: true,
        fetchImpl: async (_u, init) => {
          const body = JSON.parse(String(init?.body || '{}'));
          const lastUser = String([...(body.messages || [])].reverse().find((m) => m.role === 'user')?.content || '');
          if (lastUser.includes('[System Final Synthesis:')) {
            calls.toolFree += 1;
            calls.toolFreePrompt = lastUser;
            return toolFreeReply();
          }
          if (/step budget|reserve reached/i.test(lastUser)) {
            calls.synth += 1;
            return makeSseResponse([
              sse({ choices: [{ delta: { content: synthReply } }] }),
              toolCallChunk('c_stray', 'read_workspace_file', { path: 'src/a.js' }),
              'data: [DONE]',
            ]);
          }
          return makeSseResponse([toolCallChunk(`c_rd_${Math.random().toString(36).slice(2, 8)}`, 'read_workspace_file', { path: 'src/a.js' }), 'data: [DONE]']);
        },
      });
      return { res, calls };
    };
    const okSse = (text) => () => makeSseResponse([sse({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }), 'data: [DONE]']);

    const acc = await runSynthScenario(completeAnswer, okSse('SHOULD_NOT_RUN'));
    assert.equal(acc.calls.synth, 1);
    assert.equal(acc.calls.toolFree, 0, 'Complete (>=1200 chars, non-preamble) synthesis with a stray tool call must NOT be re-run tool-free');
    assert.ok(acc.res.content.includes('## Final Audit Report'));
    assert.equal(acc.res.content.includes('SHOULD_NOT_RUN'), false);
    assert.ok(!acc.res.synthesisFailed);

    const retried = await runSynthScenario(preamble620, okSse('Genuine R17 tool-free answer.'));
    assert.equal(retried.calls.toolFree, 1, 'Short preamble + tool call must still trigger the tool-free retry');
    assert.match(retried.res.content, /Genuine R17 tool-free answer\./);
    const tfTask = retried.calls.toolFreePrompt.split('[System Final Synthesis:')[0];
    assert.match(tfTask, /REAL_QUESTION_R17/, 'Tool-free prompt must keep the real question after stripping host context');
    assert.equal(tfTask.includes('<active_antigravity_conversation_context>'), false);
    assert.ok(tfTask.length < 2000, 'Host-context prefix must not consume the tool-free prompt budget');

    const emptyRetry = await runSynthScenario(preamble620, () =>
      makeSseResponse([sse({ choices: [{ delta: {}, finish_reason: 'stop' }] }), 'data: [DONE]'])
    );
    assert.equal(emptyRetry.calls.toolFree, 1);
    assert.ok(emptyRetry.res.content.includes(preamble620.trim()), 'Empty tool-free retry must restore firstSynthContent');
    assert.ok(!emptyRetry.res.synthesisFailed, 'Restored first synthesis must not be flagged synthesisFailed');

    const failedRetry = await runSynthScenario(preamble620, () =>
      new Response(JSON.stringify({ error: { message: 'Bad request: upstream R17 rejected' } }), { status: 400, headers: { 'content-type': 'application/json' } })
    );
    assert.ok(failedRetry.calls.toolFree >= 1);
    assert.ok(failedRetry.res.content.includes(preamble620.trim()), 'Failed tool-free retry must restore firstSynthContent');
    assert.ok(!failedRetry.res.synthesisFailed);

    // 4) agent-loop: truncated stream at step>0 with toolEvents -> early synthesis; mixed known/unknown outputTokens -> partialOutputTokens
    let trStep = 0;
    const trRes = await runCustomModelAgentLoop({
      entry: oaiEntry,
      messages: [{ role: 'user', content: 'Audit a.js then more' }],
      workspaceRoot: wsDir,
      homeDir: tmpDir,
      enableTools: true,
      readOnlyToolsOnly: true,
      skipDnsLookup: true,
      fetchImpl: async () => {
        trStep += 1;
        if (trStep === 1) {
          return makeSseResponse([
            toolCallChunk('c_tr1', 'read_workspace_file', { path: 'src/a.js' }),
            sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100, completion_tokens: 500 } }),
            'data: [DONE]',
          ]);
        }
        if (trStep === 2) {
          return makeSseResponse([
            toolCallChunk('c_tr2', 'read_workspace_file', { path: 'src/three.txt' }),
            sse({ choices: [{ delta: {}, finish_reason: 'length' }], usage: { prompt_tokens: 120 } }),
            'data: [DONE]',
          ]);
        }
        return makeSseResponse([sse({ choices: [{ delta: { content: 'Synthesized after truncated turn.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 130 } }), 'data: [DONE]']);
      },
    });
    assert.equal(trRes.ok, true, 'Truncated later turn must not throw away completed tool evidence');
    assert.equal(trRes.synthesisCause, 'truncated_turn');
    assert.equal(trRes.toolEvents.length, 1, 'Truncated turn tool calls must never execute');
    assert.match(trRes.content, /Synthesized after truncated turn\./);
    assert.equal(trRes.usage?.outputTokens, 500);
    assert.equal(trRes.usage?.partialOutputTokens, true, 'Mixed known + unknown outputTokens must flag partialOutputTokens');
    assert.match(formatUsageTokenSummary(trRes.usage), /\/500\+\?out$/);
    assert.equal(formatUsageTokenSummary({ inputTokens: 10, outputTokens: 500, partialOutputTokens: true }), ' · tokens=10in/500+?out');

    // 5) workspace-tools: startLine past EOF and fractional startLine
    assert.match(
      executeReadOnlyWorkspaceTool('read_workspace_file', { path: 'src/three.txt', startLine: 5000 }, wsDir),
      /^File: src\/three\.txt has only 3 lines \(requested startLine=5000\)\.$/
    );
    const fracRead = executeReadOnlyWorkspaceTool('read_workspace_file', { path: 'src/three.txt', startLine: 2.7, endLine: 3.9 }, wsDir);
    assert.match(fracRead, /^File: src\/three\.txt \(lines 2-3 of 3\)\n2: two\n3: three$/);
    assert.equal(fracRead.includes('2.7'), false);

    // 6) cm-history-store: over-budget delta save drops oldest threads/archives before lowering per-message caps
    const vaultPath = path.join(tmpDir, 'vault-r17.json');
    const fatMsg = (tag, extra = {}) => ({ role: 'assistant', content: `${tag}:${'C'.repeat(32000)}`, reasoning: 'R'.repeat(16000), ...extra });
    const diskThreads = {};
    for (let i = 0; i < 6; i += 1) diskThreads[`t-old-${i}`] = [fatMsg(`old${i}`, i === 5 ? { usage: { inputTokens: 10, outputTokens: 500, partialOutputTokens: true } } : {})];
    assert.equal(saveCustomModelsVault({ threads: diskThreads, archives: [] }, { historyPath: vaultPath }).ok, true);
    const fatArchives = Array.from({ length: 8 }, (_, i) => ({ id: `arch-${i}`, title: `A${i}`, updatedAt: 1000 + i, messages: [fatMsg(`arch${i}`)] }));
    const overSave = saveCustomModelsVault({ delta: true, threads: { 't-new': [{ role: 'user', content: 'small new thread' }] }, archives: fatArchives }, { historyPath: vaultPath });
    assert.equal(overSave.ok, true);
    const vOver = loadCustomModelsVault({ historyPath: vaultPath });
    const keptKeys = Object.keys(vOver.threads);
    assert.ok(keptKeys.includes('t-new') && keptKeys.includes('t-old-5'), 'Newest threads must survive');
    assert.equal(keptKeys.includes('t-old-0'), false, 'Oldest disk thread must be dropped first');
    assert.equal(vOver.threads['t-old-5'][0].content.length, 'old5:'.length + 32000, 'Surviving untouched threads must keep full 32k fidelity (no maxChars ratchet)');
    assert.equal(vOver.threads['t-old-5'][0].reasoning.length, 16000);
    assert.equal(vOver.threads['t-old-5'][0].usage?.partialOutputTokens, true, 'Vault must persist partialOutputTokens');
    assert.deepEqual(vOver.archives.map((a) => a.id).slice(0, 2), ['arch-7', 'arch-6'], 'Newest archives must survive');
    assert.equal(vOver.archives.some((a) => a.id === 'arch-0'), false, 'Oldest archive must be dropped first');
    assert.equal(vOver.archives[0].messages[0].content.length, 'arch7:'.length + 32000);

    // 7) MCP: rich failure snapshots, anySettle batch poll, [CANCELLED]/[UNKNOWN TASK] labels & footer
    const releaseMap = new Map();
    let failMode = '';
    let failStep = 0;
    const svc = createCustomModelsService({
      configPath: path.join(tmpDir, 'cm-r17.json'),
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async (_u, init) => {
        const body = JSON.parse(String(init?.body || '{}'));
        const msgs = body.messages || [];
        const firstUser = String(msgs.find((m) => m.role === 'user')?.content || '');
        const hasToolResult = msgs.some((m) => m.role === 'tool');
        if (failMode && !/Task (?:A|B)\b/.test(firstUser)) {
          failStep += 1;
          if (failStep === 1) {
            return makeSseResponse([
              sse({ choices: [{ delta: { content: 'Partial R17 before drop' } }] }),
              toolCallChunk('c_fail1', 'read_workspace_file', { path: 'src/a.js' }),
              sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 77, completion_tokens: 7 } }),
              'data: [DONE]',
            ]);
          }
          return new Response(JSON.stringify({ error: { message: `Hard upstream 400 (${failMode})` } }), { status: 400, headers: { 'content-type': 'application/json' } });
        }
        const key = firstUser.includes('Task B') ? 'B' : 'A';
        if (hasToolResult) return makeSseResponse([sse({ choices: [{ delta: { content: `Completed ${key}` }, finish_reason: 'stop' }] }), 'data: [DONE]']);
        await new Promise((resolve, reject) => {
          releaseMap.set(key, resolve);
          init?.signal?.addEventListener('abort', () => reject(init.signal.reason || new Error('Aborted')), { once: true });
        });
        return makeSseResponse([
          toolCallChunk(`c_w_${key}`, 'write_workspace_file', { path: `src/out-${key}.js`, content: `export const ${key} = 1;\n` }),
          'data: [DONE]',
        ]);
      },
    });
    svc.saveProvider({
      name: 'R17',
      protocol: 'openai-completions',
      baseUrl: 'https://r17.test/v1',
      apiKey: 'sk-r17',
      models: [{ id: 'm-r17', modelId: 'gpt-r17', displayName: 'GPT R17', enabled: true }],
    });
    const mcp = createMcpRequestHandler(svc, { useDaemonBridge: false });
    const callTool = (id, name, args) => mcp({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
    const replyText = (r) => r?.result?.content?.[0]?.text || r?.error?.message || '';

    failMode = 'ask';
    failStep = 0;
    const askFail = await callTool(201, 'ask_custom_model', { model: 'GPT R17', workspaceRoot: wsDir, prompt: 'Trigger ask drop' });
    const askFailTxt = replyText(askFail);
    assert.match(askFailTxt, /### \[FAILED\]/, 'Failed ask_custom_model must render the rich failure snapshot');
    assert.match(askFailTxt, /Hard upstream 400 \(ask\)/);
    assert.match(askFailTxt, / · \d+ms/, 'Failure snapshot must include latencyMs');
    assert.match(askFailTxt, /Completed tool steps before failure: 1/);
    assert.match(askFailTxt, /Partial Output Before Failure:\*\*\nPartial R17 before drop/);

    failMode = 'dispatch';
    failStep = 0;
    const dispFail = await callTool(202, 'dispatch_coding_task', { model: 'GPT R17', workspaceRoot: wsDir, task: 'Trigger dispatch drop', writeMode: 'auto' });
    const dispFailTxt = replyText(dispFail);
    assert.match(dispFailTxt, /### \[FAILED\]/, 'Failed dispatch_coding_task with empty changedFiles/undoIds must keep the rich snapshot');
    assert.match(dispFailTxt, /Hard upstream 400 \(dispatch\)/);
    assert.match(dispFailTxt, /Completed tool steps before failure: 1/);
    assert.match(dispFailTxt, /Partial R17 before drop/);
    assert.equal(/Warning: Workspace file modifications/.test(dispFailTxt), false, 'No rollback warning when nothing was changed');
    failMode = '';

    const par = await callTool(203, 'dispatch_parallel_tasks', {
      workspaceRoot: wsDir,
      writeMode: 'auto',
      waitTimeoutMs: 0,
      tasks: [
        { title: 'Job A', model: 'GPT R17', task: 'Task A' },
        { title: 'Job B', model: 'GPT R17', task: 'Task B' },
      ],
    });
    const [idA, idB] = [...replyText(par).matchAll(/taskId=`(dispatch-[a-z0-9-]+)`/g)].map((m) => m[1]);
    assert.ok(idA && idB);
    for (let i = 0; i < 50 && releaseMap.size < 2; i += 1) await new Promise((r) => setTimeout(r, 10));
    setTimeout(() => releaseMap.get('A')?.(), 60);
    const tAny0 = Date.now();
    const any1 = replyText(await callTool(204, 'get_dispatched_task', { taskIds: [idA, idB, 'dispatch-r17-ghost'], waitMs: 8000 }));
    const anyMs = Date.now() - tAny0;
    assert.ok(anyMs < 4000, `anySettle batch poll must return promptly once the first task settles (took ${anyMs}ms)`);
    assert.match(any1, /## Batch Dispatched Task Report \(1\/3 completed, 1 running, 1 unknown\)/);
    assert.match(any1, /Completed A/);
    assert.match(any1, /### \[UNKNOWN TASK\] taskId=`dispatch-r17-ghost`/);
    const ghostBlock = any1.split('---').find((b) => b.includes('dispatch-r17-ghost') && b.includes('UNKNOWN')) || '';
    assert.equal(/\((?:undefined|null|model)?\)/.test(ghostBlock), false, 'Unknown task label must not render a (model) suffix');
    assert.ok(any1.includes(`Still running taskIds: \`${JSON.stringify([idB])}\``));
    assert.match(any1, /Aggregated rollback undoIds: `\["[^"]+"\]`/, 'Batch footer must aggregate rollback undoIds');

    const cancelOut = replyText(await callTool(205, 'cancel_dispatched_task', { taskId: idB }));
    assert.match(cancelOut, /"cancelled": true/);
    const any2 = replyText(await callTool(206, 'get_dispatched_task', { taskIds: [idA, idB], waitMs: 3000 }));
    assert.match(any2, /### \[CANCELLED\] Job B/, 'Cancelled tasks must be labelled [CANCELLED], not [FAILED]');
    assert.match(any2, /1 cancelled/);
    assert.ok(any2.includes('Still running taskIds: `[]`'));

    // 8) task-dispatch-bridge: pending-approval poll returns at once on first observation, then waits on repeat poll
    const aprSvc = createCustomModelsService({
      configPath: path.join(tmpDir, 'cm-r17.json'),
      homeDir: tmpDir,
      skipDnsLookup: true,
      fetchImpl: async () =>
        makeSseResponse([toolCallChunk('c_apr17', 'write_workspace_file', { path: 'src/need-apr17.js', content: 'export const y = 1;\n' }), 'data: [DONE]']),
    });
    aprSvc.setLiveUiBroadcaster(() => {});
    aprSvc.hasLiveApprover = () => true;
    const aprTask = await aprSvc.handleAction('dispatch-task', { workspaceRoot: wsDir, model: 'GPT R17', writeMode: 'confirm', task: 'Write needing approval', waitTimeoutMs: 2000 });
    assert.equal(aprTask.status, 'pending-approval');
    const tFirst = Date.now();
    const firstPoll = await aprSvc.handleAction('get-dispatched-task', { taskId: aprTask.taskId, waitMs: 5000 });
    assert.ok(Date.now() - tFirst < 1000, 'First observation of an approvalId must return immediately');
    assert.equal(firstPoll.status, 'pending-approval');
    assert.equal(firstPoll.pendingApprovalIds.length, 1);
    const tRepeat = Date.now();
    const repeatPoll = await aprSvc.handleAction('get-dispatched-task', { taskId: aprTask.taskId, waitMs: 300 });
    assert.ok(Date.now() - tRepeat >= 250, 'Repeat poll of an already-reported approval must block until waitMs (no busy-spin)');
    assert.equal(repeatPoll.status, 'pending-approval');
    setTimeout(() => aprSvc.handleAction('cancel-dispatched-task', { taskId: aprTask.taskId }), 80);
    const tChange = Date.now();
    const changedPoll = await aprSvc.handleAction('get-dispatched-task', { taskId: aprTask.taskId, waitMs: 5000 });
    assert.ok(Date.now() - tChange < 2000, 'Repeat poll must wake as soon as the status changes');
    assert.equal(changedPoll.status, 'cancelled');

    // 9) protocol-adapters: half-open stream (finish_reason stop + content, then stall) resolves with received content
    // (stream watchdog timers are unref'd; keep the test event loop alive like a real daemon would)
    const loopKeepAlive = setInterval(() => {}, 20);
    let halfOpenGuard = null;
    const halfOpen = await Promise.race([
      new Promise((_r, reject) => { halfOpenGuard = setTimeout(() => reject(new Error('Half-open stream hung instead of resolving after terminal finish_reason')), 6000); }),
      streamProviderChat(
        { protocol: 'openai-completions', baseUrl: 'https://r17.test/v1', apiKey: 'sk-r17', modelId: 'gpt-r17' },
        [{ role: 'user', content: 'Half-open' }],
        {
          idleTimeoutMs: 40,
          firstByteTimeoutMs: 400,
          skipDnsLookup: true,
          fetchImpl: async (_u, init) => {
            const enc = new TextEncoder();
            const body = new ReadableStream({
              start(ctl) {
                ctl.enqueue(enc.encode(`${sse({ choices: [{ delta: { content: 'Half-open complete answer' }, finish_reason: 'stop' }] })}\n\n`));
                init.signal.addEventListener('abort', () => { try { ctl.error(init.signal.reason); } catch {} }, { once: true });
              },
            });
            return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
          },
        }
      ),
    ]).finally(() => { clearTimeout(halfOpenGuard); clearInterval(loopKeepAlive); });
    assert.equal(halfOpen.content, 'Half-open complete answer');
    assert.equal(halfOpen.truncated, false);

    // 10) custom-models-rpc: chat-stream cancels the orphaned stream once entry.session.closed flips during onChunk
    const cancelCalls = [];
    const rpcEntry = {
      session: { closed: false, send: async () => ({}) },
      contextFrames: new Map([[1, { frameId: 'MF', isDefault: true, type: 'default', docGen: 1 }]]),
      sidebarDocument: 1,
    };
    const fakeRpc = {
      sessionRegistry: { sessions: new Map() },
      channelOrchestrator: {
        services: { _customModelsStopped: false, _disposing: false },
        ensureCustomModelsService: async () => ({
          setLiveUiBroadcaster: () => {},
          cancelStream: (p) => { cancelCalls.push(p); return { ok: true, cancelled: 1 }; },
          handleAction: async (_a, _p, hooks) => {
            hooks.onChunk({ content: 'a' });
            rpcEntry.session.closed = true;
            hooks.onChunk({ content: 'ab' });
            hooks.onChunk({ content: 'abc' });
            return { ok: true, content: 'abc' };
          },
        }),
      },
    };
    await handleCustomModelsBinding(
      fakeRpc,
      rpcEntry,
      JSON.stringify({ id: 77, action: 'chat-stream', payload: { streamId: 'st-r17' } }),
      1,
      { isTrustedHostContext: () => true, resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 1 }) }
    );
    assert.deepEqual(cancelCalls, [{ streamId: 'st-r17' }], 'Closed renderer session must cancel the orphaned stream exactly once');

    await svc.dispose();
    await aprSvc.dispose();
  } finally {
    process.removeListener('uncaughtException', onUncaught);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
