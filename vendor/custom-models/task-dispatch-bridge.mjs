// Obsidian Prism — Loopback Task Dispatch Bridge (MCP <-> PrismDaemon <-> Right-Hand Copilot Drawer)
// Strictly binds to 127.0.0.1 loopback with 0600 per-boot random token authentication (Law 7d compliant).

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlink, atomicWriteFileExclusiveSync } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { normalizeReasoningEffort } from './providers-catalog.mjs';
import { composeAntigravitySystemPrompt } from './agy-env.mjs';
import { resolveOwnerCascadeForTask } from './context-reader.mjs';
import { runCustomModelAgentLoop } from './agent-loop.mjs';
import {
  extractAppliedRollbacks,
  finalizeCancelledToolEvents,
  resolveWaitWindow,
  formatPendingTaskSnapshot,
  buildTaskFailureSnapshot,
  formatLegacyAsyncHandoff,
  buildTaskErrorUiEvent,
  summarizeParallelTaskResults,
  notifyTaskWaiters,
  waitForTaskSettleOrWindow,
  pendingApprovalSig,
  hasUnreportedApproval,
  snapshotDispatchedTask,
  pollDispatchedTaskBatchAnySettle,
} from './cm-task-result.mjs';

const BRIDGE_HOST = '127.0.0.1';
const MAX_BRIDGE_BODY_BYTES = 2 * 1024 * 1024;
const ALLOWED_BRIDGE_ACTIONS = new Set(['get-state', 'ask-model', 'compare-models', 'dispatch-task', 'dispatch-parallel', 'get-dispatched-task', 'cancel-dispatched-task', 'undo-edit', 'undo-batch']);

export function resolveTaskBridgeStatePath(homeDir = os.homedir()) {
  const envOverride =
    typeof process.env.PRISM_CM_BRIDGE_STATE_PATH === 'string'
      ? process.env.PRISM_CM_BRIDGE_STATE_PATH.trim()
      : '';
  if (envOverride) return path.resolve(envOverride);
  return path.join(path.resolve(homeDir), '.gemini', 'config', 'obsidian-prism-cm-bridge.json');
}

function timingSafeMatch(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class CustomModelsTaskBridgeServer {
  constructor({ getService, homeDir = os.homedir(), logger = () => {} } = {}) {
    this._getService = getService;
    this._homeDir = homeDir;
    this._statePath = resolveTaskBridgeStatePath(homeDir);
    this._logger = logger;
    this._server = null;
    this._port = 0;
    this._token = crypto.randomBytes(24).toString('hex');
    this._starting = null;
  }

  get port() { return this._port; }

  async start() {
    if (this._server && this._port > 0) return { port: this._port, host: BRIDGE_HOST };
    if (this._starting) return this._starting;

    this._starting = new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        void this._handleHttpRequest(req, res);
      });
      srv.on('error', (err) => {
        this._starting = null;
        reject(err);
      });
      srv.listen(0, BRIDGE_HOST, () => {
        const addr = srv.address();
        this._port = typeof addr === 'object' && addr ? addr.port : 0;
        this._server = srv;
        try {
          atomicWriteFileExclusiveSync(
            this._statePath,
            `${JSON.stringify({ pid: process.pid, host: BRIDGE_HOST, port: this._port, token: this._token, updatedAt: Date.now() }, null, 2)}\n`,
            0o600
          );
        } catch (err) {
          this._logger(`[cm-bridge] state write warning: ${sanitizeSecretText(err?.message || err)}`);
        }
        this._starting = null;
        resolve({ port: this._port, host: BRIDGE_HOST });
      });
      if (typeof srv.unref === 'function') srv.unref();
    });
    return this._starting;
  }

  async _handleHttpRequest(req, res) {
    const sendJson = (status, obj) => {
      const body = JSON.stringify(obj);
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(body);
    };

    if (req.method !== 'POST' || req.url !== '/v1/dispatch') {
      return sendJson(404, { ok: false, error: 'not_found' });
    }
    const hostHdr = String(req.headers.host || '').trim().toLowerCase();
    if (hostHdr && hostHdr !== `${BRIDGE_HOST}:${this._port}` && hostHdr !== BRIDGE_HOST) {
      return sendJson(403, { ok: false, error: 'forbidden_host' });
    }
    const secFetch = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
    if (req.headers.origin || (secFetch && secFetch !== 'none')) {
      return sendJson(403, { ok: false, error: 'forbidden_origin' });
    }
    const headerTok = String(req.headers['x-prism-bridge-token'] || '');
    if (!timingSafeMatch(headerTok, this._token)) {
      return sendJson(403, { ok: false, error: 'forbidden' });
    }

    const chunks = [];
    let bytes = 0;
    let parsed;
    try {
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buf.length;
        if (bytes > MAX_BRIDGE_BODY_BYTES) {
          sendJson(413, { ok: false, error: 'payload_too_large' });
          try { req.destroy(); } catch {}
          return;
        }
        chunks.push(buf);
      }
      const raw = Buffer.concat(chunks, bytes).toString('utf8');
      parsed = JSON.parse(raw || '{}');
    } catch (err) {
      return sendJson(400, { ok: false, error: sanitizeSecretText(err?.message || String(err)) });
    }

    const action = String(parsed?.action || '').trim();
    if (!ALLOWED_BRIDGE_ACTIONS.has(action)) {
      return sendJson(403, { ok: false, error: 'action_not_allowed_on_bridge' });
    }

    let svc;
    try {
      svc = await this._getService?.();
    } catch {
      svc = null;
    }
    if (!svc || typeof svc.handleAction !== 'function') {
      return sendJson(503, { ok: false, error: 'service_unavailable' });
    }

    try {
      const actionPayload = parsed.payload && typeof parsed.payload === 'object' ? { ...parsed.payload } : {};
      const isLegacySyncAsk =
        action === 'ask-model' && actionPayload.maxTotalTimeoutMs === 145000 && actionPayload.waitTimeoutMs === undefined;
      if (isLegacySyncAsk) {
        delete actionPayload.maxTotalTimeoutMs;
        actionPayload.waitTimeoutMs = 110000;
      }
      const result = await svc.handleAction(action, actionPayload);
      if (isLegacySyncAsk && result && result.asyncPending) {
        return sendJson(200, formatLegacyAsyncHandoff(result));
      }
      return sendJson(200, result);
    } catch (err) {
      return sendJson(200, {
        ...(err?.taskResult && typeof err.taskResult === 'object' ? err.taskResult : {}),
        __bridgeHandled: true,
        ok: false,
        error: sanitizeSecretText(err?.message || String(err)),
      });
    }
  }

  async stop() {
    const srv = this._server;
    this._server = null;
    this._port = 0;
    try {
      if (fs.existsSync(this._statePath)) {
        const cur = JSON.parse(fs.readFileSync(assertNoSymlink(this._statePath), 'utf8'));
        if (cur?.pid === process.pid) fs.unlinkSync(this._statePath);
      }
    } catch {}
    if (srv) {
      await new Promise((r) => {
        try { srv.close(() => r()); } catch { r(); }
      });
    }
  }
}

const FAST_BRIDGE_ACTIONS = new Set(['get-state', 'cancel-dispatched-task', 'undo-edit', 'undo-batch']);
const NO_FALLBACK_BRIDGE_ACTIONS = new Set([
  'ask-model', 'compare-models', 'dispatch-task', 'dispatch-parallel', 'undo-edit', 'undo-batch', 'get-dispatched-task', 'cancel-dispatched-task',
]);

export async function tryForwardViaDaemonBridge(action, payload = {}, { homeDir = os.homedir(), timeoutMs = 0 } = {}) {
  const statePath = resolveTaskBridgeStatePath(homeDir);
  let info;
  try {
    if (!fs.existsSync(statePath)) return null;
    info = JSON.parse(fs.readFileSync(assertNoSymlink(statePath), 'utf8'));
  } catch {
    return null;
  }
  const port = Number(info?.port);
  const token = String(info?.token || '').trim();
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !token) return null;

  const pid = Number(info?.pid);
  if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
    try {
      process.kill(pid, 0);
    } catch (err) {
      if (err && err.code === 'ESRCH') {
        try { fs.unlinkSync(statePath); } catch {}
        return null;
      }
    }
  }

  const effectiveTimeoutMs =
    Number(timeoutMs) > 0 ? Number(timeoutMs) : FAST_BRIDGE_ACTIONS.has(action) ? 4500 : 155000;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('Daemon bridge timed out')), effectiveTimeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  try {
    const res = await fetch(`http://${BRIDGE_HOST}:${port}/v1/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Prism-Bridge-Token': token,
      },
      body: JSON.stringify({ action, payload }),
      redirect: 'error',
      signal: ac.signal,
    });
    if (!res.ok) {
      if (!NO_FALLBACK_BRIDGE_ACTIONS.has(action)) return null;
      let errTxt = '';
      try { errTxt = String((await res.json())?.error || ''); } catch {}
      return { __bridgeError: sanitizeSecretText(errTxt || `Daemon bridge HTTP ${res.status} for ${action}`) };
    }
    const json = await res.json();
    if (json && json.__bridgeHandled && !json.ok) {
      return { ...json, __bridgeError: json.error || 'Daemon action failed' };
    }
    return json;
  } catch (err) {
    const code = err?.code || err?.cause?.code || '';
    if (code === 'ECONNREFUSED' || !NO_FALLBACK_BRIDGE_ACTIONS.has(action)) return null;
    return { __bridgeError: sanitizeSecretText(`Daemon bridge failed for ${action}: ${err?.message || err}`) };
  } finally {
    clearTimeout(timer);
  }
}

const MAX_TRACKED_TASKS = 48;
const MAX_CONCURRENT_DISPATCHED = 8;

function ensureTaskStore(svc) {
  if (!(svc._dispatchedTasks instanceof Map)) svc._dispatchedTasks = new Map();
  return svc._dispatchedTasks;
}

export async function executeServiceDispatchTask(svc, input = {}) {
  if (svc._disposed) throw new Error('Service disposed');
  const taskPrompt = String(input.task || input.prompt || '').trim();
  if (!taskPrompt) throw new Error('task description is required');
  const target = svc._findTargetModelFlexible(input.model || input.id || '');
  if (!target) throw new Error('No matching enabled custom model found in Obsidian Prism');
  if (!target.apiKey && !target.keylessAllowed) {
    throw new Error(`API key not set for "${target.providerName || target.displayName}". Open Provider Manager to enter your key.`);
  }
  const ws = svc.resolveWorkspace({ explicitWorkspace: input.workspaceRoot || '', windowTitle: input.windowTitle || '' });
  if (!ws.ok || !ws.workspaceRoot) {
    throw new Error(ws.error ? `Invalid workspaceRoot: ${ws.error}` : 'Valid workspaceRoot directory is required for dispatch_coding_task');
  }

  if (input.writeMode !== undefined && input.writeMode !== 'auto' && input.writeMode !== 'confirm') {
    throw new Error(`Invalid writeMode "${input.writeMode}" (expected "auto" or "confirm")`);
  }
  const mode = input.writeMode === 'confirm' ? 'confirm' : 'auto';
  const hasApprover = typeof svc.hasLiveApprover === 'function' ? svc.hasLiveApprover() : typeof svc._liveBroadcaster === 'function';
  if (mode === 'confirm' && !hasApprover) {
    throw new Error(
      'writeMode="confirm" requires an active Antigravity window connected to PrismDaemon so you can approve diffs in the Copilot drawer. Open Antigravity or use writeMode="auto" (with undoIds rollback).'
    );
  }

  const store = ensureTaskStore(svc);
  let activeCount = 0;
  for (const r of store.values()) {
    if (r && !r.done) activeCount += 1;
  }
  if (activeCount >= MAX_CONCURRENT_DISPATCHED) {
    throw new Error(
      `Too many concurrent dispatched tasks (max ${MAX_CONCURRENT_DISPATCHED}); wait for active tasks to finish or cancel one`
    );
  }
  while (store.size >= MAX_TRACKED_TASKS) {
    const finishedEntry = [...store.entries()].find(([, old]) => old?.done === true);
    if (!finishedEntry) break;
    store.delete(finishedEntry[0]);
  }

  const allowedPaths = Array.isArray(input.allowedPaths)
    ? input.allowedPaths.map((p) => String(p || '').trim()).filter(Boolean)
    : null;
  const scopeNote = allowedPaths?.length
    ? `\n\n[Assigned File Scope]\nYou may ONLY create/edit/delete files matching: ${allowedPaths.join(', ')}.`
    : '';
  const taskId = `dispatch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const title = String(input.title || '').trim() || taskPrompt.split(/\r?\n/)[0].slice(0, 72);
  const effort = normalizeReasoningEffort(input.reasoningEffort, target.reasoningEffort || 'high');
  const ownerCascadeId = resolveOwnerCascadeForTask({ explicitCascadeId: input.cascadeId || '', workspaceRoot: ws.workspaceRoot, promptSnippet: taskPrompt, homeDir: svc._homeDir });
  const emitUi = (ev) => {
    try { svc._liveBroadcaster?.({ taskId, targetCascadeId: ownerCascadeId, workspaceRoot: ws.workspaceRoot, autoOpen: input.autoOpenDrawer !== false, ...ev }); } catch {}
  };

  const taskAc = new AbortController();
  const rec = {
    taskId, title, model: target.displayName, modelId: target.modelId, reasoningEffort: effort, writeMode: mode,
    targetCascadeId: ownerCascadeId, workspaceRoot: ws.workspaceRoot,
    status: 'running', phase: '', done: false, createdAt: Date.now(), content: '', reasoning: '', toolEvents: [],
    result: null, error: null, abortController: taskAc, waiters: new Set(), donePromise: null,
  };
  store.set(taskId, rec);

  const hasCjk = /[\u3400-\u9FFF]/.test(`${title} ${taskPrompt.slice(0, 200)}`);
  const dispatchPrefix = hasCjk ? `[主会话派单 · ${target.displayName}]` : `[Dispatched · ${target.displayName}]`;
  emitUi({
    type: 'start',
    title,
    promptPreview: `${dispatchPrefix} ${title}\n\n${taskPrompt.slice(0, 1200)}`,
    modelLabel: target.displayName,
    effort,
    fromTask: true,
  });

  rec.donePromise = (async () => {
    try {
      const agySys = composeAntigravitySystemPrompt({
        baseSystemPrompt: `${target.systemPrompt || ''}${scopeNote}`.trim(),
        workspaceRoot: ws.workspaceRoot,
        homeDir: svc._homeDir,
        enableAgyPrompt: true,
      });
      const res = await runCustomModelAgentLoop({
        entry: target,
        messages: [{ role: 'user', content: taskPrompt }],
        systemPrompt: agySys,
        sessionScopeKey: String(ownerCascadeId || ws.workspaceRoot || 'global'),
        reasoningEffort: effort,
        maxOutputTokens: target.maxOutputTokens,
        workspaceRoot: ws.workspaceRoot,
        homeDir: svc._homeDir,
        enableTools: true,
        allowTerminal: input.allowTerminal === true || (input.allowTerminal !== false && !allowedPaths?.length),
        allowedPaths,
        pathLockManager: svc._pathLockManager,
        writeMode: mode,
        undoManager: svc._undoManager,
        waitForApproval: (approvalId, sig) => svc._waitForToolApproval(approvalId, sig),
        maxToolSteps: input.maxToolSteps !== undefined ? Number(input.maxToolSteps) : 24,
        maxTotalTimeoutMs: Number(input.maxTotalTimeoutMs) || (effort === 'max' || effort === 'xhigh' ? 1500000 : 1200000),
        signal: taskAc.signal,
        onChunk: (chunk) => {
          if (rec.done || taskAc.signal.aborted) return;
          rec.content = chunk.content || '';
          rec.reasoning = chunk.reasoning || '';
          if (Array.isArray(chunk.toolEvents)) rec.toolEvents = chunk.toolEvents;
          if (chunk.usage) rec.usage = chunk.usage;
          if (chunk.phase) rec.phase = chunk.phase === 'running' ? '' : String(chunk.phase);
          const awaiting = rec.toolEvents.some((e) => e.status === 'pending-approval');
          const prevStatus = rec.status;
          const prevSig = rec.approvalSig || '';
          rec.status = awaiting ? 'pending-approval' : 'running';
          rec.approvalSig = awaiting ? pendingApprovalSig(rec) : '';
          // Wake pollers on entering pending-approval, a NEW approval set, or leaving pending-approval.
          if (awaiting ? prevStatus !== 'pending-approval' || rec.approvalSig !== prevSig : prevStatus === 'pending-approval') {
            notifyTaskWaiters(rec);
          }
          emitUi({
            type: 'chunk',
            content: chunk.content,
            reasoning: chunk.reasoning,
            toolEventsVersion: chunk.toolEventsVersion,
            toolEvents: chunk.toolEvents,
            usage: chunk.usage,
          });
        },
        fetchImpl: svc._fetchImpl,
        dnsLookup: svc._dnsLookup,
        skipDnsLookup: svc._skipDnsLookup,
      });
      if (rec.done || taskAc.signal.aborted) throw taskAc.signal.reason || new Error('Cancelled by caller');

      emitUi({
        type: 'done',
        content: res.content,
        reasoning: res.reasoning,
        toolEvents: res.toolEvents,
        latencyMs: res.latencyMs,
        usage: res.usage,
        fromTask: true,
      });
      const rb = extractAppliedRollbacks(res.toolEvents);
      const finalResult = {
        ok: true, status: 'completed', stopReason: res.stopReason || 'end_turn',
        ...(res.synthesisCause ? { synthesisCause: res.synthesisCause } : {}),
        ...(typeof res.modelSteps === 'number' ? { modelSteps: res.modelSteps } : {}),
        ...(typeof res.toolCallsCount === 'number' ? { toolCallsCount: res.toolCallsCount } : {}),
        ...(res.synthesisFailed ? { synthesisFailed: true } : {}), ...(res.truncated ? { truncated: true } : {}),
        taskId, title, model: target.displayName, modelId: target.modelId, reasoningEffort: effort,
        latencyMs: res.latencyMs, usage: res.usage, content: res.content, reasoning: res.reasoning,
        changedFiles: rb.changedFiles, undoIds: rb.undoIds, toolEvents: res.toolEvents, fromTask: true,
      };
      if (rec.status !== 'cancelled') {
        rec.done = true;
        rec.status = 'completed';
        rec.result = finalResult;
      }
      notifyTaskWaiters(rec);
      return finalResult;
    } catch (err) {
      const msg = sanitizeSecretText(err?.message || String(err));
      rec.done = true;
      rec.status = taskAc.signal.aborted ? 'cancelled' : 'failed';
      rec.error = msg;
      if (rec.status === 'cancelled') rec.toolEvents = finalizeCancelledToolEvents(rec.toolEvents);
      const failRes = buildTaskFailureSnapshot(rec, { error: msg, status: rec.status });
      rec.result = failRes;
      if (err && typeof err === 'object') err.taskResult = failRes;
      if (!rec.emittedCancelUi) emitUi(buildTaskErrorUiEvent(failRes, msg));
      notifyTaskWaiters(rec);
      throw err;
    }
  })();
  // Prevent unhandled rejection when async polling returns early before donePromise settles
  rec.donePromise.catch(() => {});

  const waitWin = resolveWaitWindow(input);
  if (waitWin.bounded) {
    if (waitWin.ms > 0) await waitForTaskSettleOrWindow(rec, waitWin.ms);
    if (!rec.done) return formatPendingTaskSnapshot(rec);
  }
  return await rec.donePromise;
}

export async function getServiceDispatchedTask(svc, input = {}) {
  if (Array.isArray(input.taskIds) && input.taskIds.length > 0) {
    const ids = [...new Set(input.taskIds.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 16);
    if (ids.length === 0) throw new Error('taskId or taskIds is required');
    if (input.anySettle === true) {
      const waitAny = Math.min(125000, Math.max(0, Number(input.waitMs ?? 90000) || 0));
      const results = await pollDispatchedTaskBatchAnySettle(ensureTaskStore(svc), ids, waitAny);
      return { ok: results.every((r) => r && r.ok && !r.asyncPending && !r.synthesisFailed), results };
    }
    const results = await Promise.all(
      ids.map((tid) =>
        getServiceDispatchedTask(svc, { taskId: tid, waitMs: input.waitMs }).catch((err) => ({
          ok: false, status: 'failed', taskId: tid, error: sanitizeSecretText(err?.message || String(err)), changedFiles: [], undoIds: [],
        }))
      )
    );
    return { ok: results.every((r) => r && r.ok && !r.asyncPending && !r.synthesisFailed), results };
  }
  const taskId = String(input.taskId || '').trim();
  if (!taskId) throw new Error('taskId is required');
  const rec = ensureTaskStore(svc).get(taskId);
  if (!rec) throw new Error(`Dispatched task not found: ${taskId}`);
  const waitMs = Math.min(125000, Math.max(0, Number(input.waitMs ?? 90000)));
  // pending-approval: report a NEW approval set immediately; once reported, block until settle/status change/timeout (no busy-spin).
  if (!rec.done && waitMs > 0 && !hasUnreportedApproval(rec)) await waitForTaskSettleOrWindow(rec, waitMs);
  return snapshotDispatchedTask(rec);
}

export function cancelServiceDispatchedTask(svc, input = {}) {
  const store = ensureTaskStore(svc);
  const taskId = String(input.taskId || '').trim();
  if (!taskId) throw new Error('taskId is required');
  const rec = store.get(taskId);
  if (!rec) return { ok: false, error: `Dispatched task not found: ${taskId}` };
  const wasDone = Boolean(rec.done);
  if (!wasDone) {
    rec.emittedCancelUi = true;
    rec.status = 'cancelled';
    rec.done = true;
    rec.error = 'Cancelled by caller';
    rec.toolEvents = finalizeCancelledToolEvents(rec.toolEvents);
    rec.result = buildTaskFailureSnapshot(rec, { error: 'Cancelled by caller', status: 'cancelled' });
    try { rec.abortController.abort(new Error('Cancelled by caller')); } catch {}
    try {
      svc._liveBroadcaster?.({
        taskId, targetCascadeId: rec.targetCascadeId || '', workspaceRoot: rec.workspaceRoot || '',
        type: 'done', stopped: true, latencyMs: rec.result.latencyMs, toolEvents: rec.toolEvents,
        ...(rec.usage ? { usage: rec.usage } : {}), fromTask: true,
      });
    } catch {}
    notifyTaskWaiters(rec);
  }
  return { ok: true, taskId, status: rec.status, cancelled: !wasDone, ...(wasDone ? { alreadyDone: true } : {}) };
}

export async function executeServiceAskModel(svc, input = {}) {
  if (svc._disposed) throw new Error('Service disposed');
  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw new Error('prompt is required');
  const target = svc._findTargetModelFlexible(input.model || input.id || '');
  if (!target) throw new Error('No matching enabled custom model found in Obsidian Prism.');
  if (!target.apiKey && !target.keylessAllowed) {
    throw new Error(`API key not set for "${target.providerName || target.displayName}". Open Provider Manager to enter your key.`);
  }

  const hasWs = Boolean(typeof input.workspaceRoot === 'string' && input.workspaceRoot.trim());
  const effort = normalizeReasoningEffort(input.reasoningEffort, target.reasoningEffort || 'high');
  const maxTotalTimeoutMs = Number(input.maxTotalTimeoutMs) || (effort === 'max' || effort === 'xhigh' ? 1500000 : 1200000);
  const waitWin = resolveWaitWindow(input);

  const store = ensureTaskStore(svc);
  while (store.size >= MAX_TRACKED_TASKS) {
    const finishedEntry = [...store.entries()].find(([, old]) => old?.done === true);
    if (!finishedEntry) break;
    store.delete(finishedEntry[0]);
  }

  const taskId = `ask-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const title = String(input.title || '').trim() || prompt.split(/\r?\n/)[0].replace(/^#+\s*/, '').slice(0, 72) || 'Consultation';
  const cleanWs = hasWs ? input.workspaceRoot.trim() : '';
  const ownerCascadeId = resolveOwnerCascadeForTask({ explicitCascadeId: input.cascadeId || '', workspaceRoot: cleanWs, promptSnippet: prompt, homeDir: svc._homeDir });
  const emitUi = (ev) => {
    try { svc._liveBroadcaster?.({ taskId, targetCascadeId: ownerCascadeId, workspaceRoot: cleanWs, autoOpen: input.autoOpenDrawer !== false, ...ev }); } catch {}
  };

  const taskAc = new AbortController();
  const rec = {
    taskId, title, model: target.displayName, modelId: target.modelId, reasoningEffort: effort, writeMode: 'readonly',
    targetCascadeId: ownerCascadeId, workspaceRoot: cleanWs,
    status: 'running', phase: '', done: false, createdAt: Date.now(), content: '', reasoning: '', toolEvents: [],
    result: null, error: null, abortController: taskAc, waiters: new Set(), donePromise: null,
  };
  store.set(taskId, rec);

  const hasCjk = /[\u3400-\u9FFF]/.test(`${title} ${prompt.slice(0, 200)}`);
  const consultPrefix = hasCjk ? `[主会话评审 · ${target.displayName}]` : `[Consultation · ${target.displayName}]`;
  emitUi({
    type: 'start',
    title,
    promptPreview: `${consultPrefix} ${title}\n\n${prompt.slice(0, 1200)}`,
    modelLabel: target.displayName,
    effort,
    fromTask: true,
  });

  const onAbortCancel = () => {
    try { svc.cancelStream({ streamId: taskId }); } catch {}
  };
  taskAc.signal.addEventListener('abort', onAbortCancel, { once: true });

  rec.donePromise = (async () => {
    try {
      const res = await svc.streamChat(
        {
          id: target.id,
          streamId: taskId,
          cascadeId: ownerCascadeId,
          messages: [{ role: 'user', content: prompt }],
          reasoningEffort: effort,
          workspaceRoot: cleanWs,
          enableTools: hasWs,
          readOnlyToolsOnly: true,
          maxToolSteps: input.maxToolSteps !== undefined ? Number(input.maxToolSteps) : 8,
          useAgyPrompt: hasWs,
          systemPrompt: typeof input.systemPrompt === 'string' ? input.systemPrompt : undefined,
          maxTotalTimeoutMs,
        },
        {
          onChunk: (chunk) => {
            if (rec.done || taskAc.signal.aborted) return;
            rec.content = chunk.content || '';
            rec.reasoning = chunk.reasoning || '';
            if (Array.isArray(chunk.toolEvents)) rec.toolEvents = chunk.toolEvents;
            if (chunk.usage) rec.usage = chunk.usage;
            if (chunk.phase) rec.phase = chunk.phase === 'running' ? '' : String(chunk.phase);
            emitUi({
              type: 'chunk',
              content: chunk.content,
              reasoning: chunk.reasoning,
              toolEventsVersion: chunk.toolEventsVersion,
              toolEvents: chunk.toolEvents,
              usage: chunk.usage,
            });
          },
        }
      );
      if (rec.done || taskAc.signal.aborted) throw taskAc.signal.reason || new Error('Cancelled by caller');

      emitUi({
        type: 'done',
        content: res.content,
        reasoning: res.reasoning,
        toolEvents: res.toolEvents,
        latencyMs: res.latencyMs,
        usage: res.usage,
        fromTask: true,
      });

      const finalResult = {
        ...res,
        ok: true,
        status: 'completed',
        stopReason: res.stopReason || 'end_turn',
        taskId,
        title,
        model: target.displayName,
        displayName: res.displayName || target.displayName,
        modelId: res.modelId || target.modelId,
        reasoningEffort: res.reasoningEffort || effort,
        changedFiles: [],
        undoIds: [],
        fromTask: true,
      };
      if (rec.status !== 'cancelled') {
        rec.done = true;
        rec.status = 'completed';
        rec.result = finalResult;
      }
      notifyTaskWaiters(rec);
      return finalResult;
    } catch (err) {
      const msg = sanitizeSecretText(err?.message || String(err));
      rec.done = true;
      rec.status = taskAc.signal.aborted ? 'cancelled' : 'failed';
      rec.error = msg;
      if (rec.status === 'cancelled') rec.toolEvents = finalizeCancelledToolEvents(rec.toolEvents);
      const failRes = buildTaskFailureSnapshot(rec, { error: msg, status: rec.status });
      rec.result = failRes;
      if (err && typeof err === 'object') err.taskResult = failRes;
      if (!rec.emittedCancelUi) emitUi(buildTaskErrorUiEvent(failRes, msg));
      notifyTaskWaiters(rec);
      throw err;
    } finally {
      try { taskAc.signal.removeEventListener('abort', onAbortCancel); } catch {}
    }
  })();
  rec.donePromise.catch(() => {});

  if (waitWin.bounded) {
    if (waitWin.ms > 0) await waitForTaskSettleOrWindow(rec, waitWin.ms);
    if (!rec.done) return formatPendingTaskSnapshot(rec);
  }
  return await rec.donePromise;
}

export async function executeServiceCompareModels(svc, input = {}) {
  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw new Error('prompt is required');
  const state = svc.reloadFromDisk();
  const enabled = (state.models || []).filter((m) => m.enabled && (m.hasApiKey || m.keylessAllowed));
  let targets = [];
  const rawModels = Array.isArray(input.models) ? input.models : Array.isArray(input.modelIds) ? input.modelIds : [];
  if (rawModels.length > 0) {
    for (const q of rawModels.slice(0, 4)) {
      const found = svc._findTargetModelFlexible(q);
      if (found && !targets.some((t) => t.id === found.id)) targets.push(found);
    }
  } else {
    targets = enabled.slice(0, 3);
  }
  if (targets.length === 0) throw new Error('No ready enabled custom models available for comparison.');
  const perModelTimeoutMs = Math.min(150000, Math.max(5000, Number(input.perModelTimeoutMs) || 140000));
  const settled = await Promise.allSettled(
    targets.map(async (t, idx) => {
      if (idx > 0) await new Promise((r) => setTimeout(r, idx * 220));
      const targetDefaultEffort =
        t.reasoningEffort === 'max' || t.reasoningEffort === 'xhigh' ? 'high' : t.reasoningEffort || 'high';
      return svc.streamChat({
        id: t.id,
        messages: [{ role: 'user', content: prompt }],
        reasoningEffort: input.reasoningEffort !== undefined ? input.reasoningEffort : targetDefaultEffort,
        systemPrompt: typeof input.systemPrompt === 'string' ? input.systemPrompt : undefined,
        enableTools: false,
        useAgyPrompt: false,
        maxTotalTimeoutMs: perModelTimeoutMs,
      });
    })
  );
  const items = settled.map((item, idx) => {
    const t = targets[idx];
    if (item.status === 'fulfilled') {
      const r = item.value;
      return { ok: true, displayName: t.displayName, modelId: t.modelId, latencyMs: r.latencyMs, content: r.content || '' };
    }
    return {
      ok: false,
      displayName: t.displayName,
      modelId: t.modelId,
      error: sanitizeSecretText(item.reason?.message || String(item.reason)),
    };
  });
  return { ok: true, items };
}

export async function executeServiceParallelTasks(svc, input = {}) {
  const rawTasks = Array.isArray(input.tasks) ? input.tasks.slice(0, 4) : [];
  if (rawTasks.length === 0) throw new Error('tasks array (1 to 4 items) is required');
  const sharedWs = input.workspaceRoot || '';
  const sharedMode = input.writeMode === 'confirm' ? 'confirm' : 'auto';
  const waitWin = resolveWaitWindow(input);
  const waitPass = waitWin.bounded ? { waitTimeoutMs: waitWin.ms } : {};
  const settled = await Promise.allSettled(
    rawTasks.map(async (t, idx) => {
      if (idx > 0 && !(waitWin.bounded && waitWin.ms === 0)) await new Promise((r) => setTimeout(r, idx * 220));
      return executeServiceDispatchTask(svc, {
        workspaceRoot: t.workspaceRoot || sharedWs,
        writeMode: t.writeMode || sharedMode,
        title: t.title || `Task #${idx + 1}`,
        model: t.model || '',
        task: t.task || t.prompt || '',
        allowedPaths: t.allowedPaths || null,
        reasoningEffort: t.reasoningEffort,
        allowTerminal: t.allowTerminal,
        maxToolSteps: t.maxToolSteps,
        ...waitPass,
        autoOpenDrawer: input.autoOpenDrawer !== false,
      });
    })
  );
  const results = settled.map((item, idx) => {
    if (item.status === 'fulfilled') return item.value;
    if (item.reason?.taskResult && typeof item.reason.taskResult === 'object') return item.reason.taskResult;
    return {
      ok: false,
      status: 'failed',
      title: rawTasks[idx]?.title || `Task #${idx + 1}`,
      model: rawTasks[idx]?.model || 'auto',
      error: sanitizeSecretText(item.reason?.message || String(item.reason)),
      changedFiles: [],
      undoIds: [],
      fromTask: true,
    };
  });
  return summarizeParallelTaskResults(results);
}
