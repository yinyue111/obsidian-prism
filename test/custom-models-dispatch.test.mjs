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
    const winObj = {};
    const sb = { window: winObj, globalThis: winObj };
    vm.runInNewContext(extrasSrc, sb);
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

    // 8) Max tool steps auto-triggers final synthesis turn (toolChoice="none") + usage accumulation + incremental block-prefix DOM preservation
    let synthSawToolChoiceNone = false;
    const synthLoopRes = await runCustomModelAgentLoop({
      entry: { protocol: 'openai-completions', baseUrl: 'https://yinyue.cloud/v1', apiKey: 'sk-1', modelId: 'claude-opus-5.5' },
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

test('Round-4 Hardening: MCP traversal guard, tool allowlist, Anthropic/Gemini synthesis turn merge, CRLF & SHA-256 undo conflict, bridge single-execution, and Ch9/Ch17 schema & UI guards', async () => {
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

    // 6) Settings schema round-trip & Ch17 Settings UI 9-locale + collapsed fold guard + vault secret redaction
    const exported = settingsPanel.buildSanitizedConfigExport({
      telemetryQuotaMode: 'both',
      chatFont: 'harmony',
      performanceMode: 'quality',
      mascot: 'r:c1,k1,d1+m',
      language: 'auto',
    });
    assert.equal(exported.settings.telemetryQuotaMode, 'both');
    assert.equal(exported.settings.chatFont, 'harmony');
    assert.equal(exported.settings.performanceMode, 'quality');
    assert.equal(exported.settings.mascot, 'r:c1,k1,d1+m');
    const reimported = settingsPanel.validateImportedConfigJson(JSON.stringify(exported));
    assert.equal(reimported.ok, true);
    assert.equal(reimported.settings.telemetryQuotaMode, 'both');
    assert.equal(reimported.settings.chatFont, 'harmony');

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
  } finally {
    if (srv) await srv.stop();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
