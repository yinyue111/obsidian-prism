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
import { runCustomModelAgentLoop } from './agent-loop.mjs';

const BRIDGE_HOST = '127.0.0.1';
const MAX_BRIDGE_BODY_BYTES = 2 * 1024 * 1024;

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

  get port() {
    return this._port;
  }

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
    const headerTok = String(req.headers['x-prism-bridge-token'] || '');
    if (!timingSafeMatch(headerTok, this._token)) {
      return sendJson(403, { ok: false, error: 'forbidden' });
    }

    let raw = '';
    let bytes = 0;
    try {
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > MAX_BRIDGE_BODY_BYTES) return sendJson(413, { ok: false, error: 'payload_too_large' });
        raw += chunk.toString('utf8');
      }
      const parsed = JSON.parse(raw || '{}');
      const svc = await this._getService?.();
      if (!svc || typeof svc.handleAction !== 'function') {
        return sendJson(503, { ok: false, error: 'service_unavailable' });
      }
      const result = await svc.handleAction(String(parsed.action || ''), parsed.payload || {});
      return sendJson(200, result);
    } catch (err) {
      return sendJson(500, { ok: false, error: sanitizeSecretText(err?.message || String(err)) });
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

export async function tryForwardViaDaemonBridge(action, payload = {}, { homeDir = os.homedir(), timeoutMs = 300000 } = {}) {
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

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('Daemon bridge timed out')), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  try {
    const res = await fetch(`http://${BRIDGE_HOST}:${port}/v1/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Prism-Bridge-Token': token,
      },
      body: JSON.stringify({ action, payload }),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function executeServiceDispatchTask(svc, input = {}) {
  const taskPrompt = String(input.task || input.prompt || '').trim();
  if (!taskPrompt) throw new Error('task description is required');
  const target = svc._findTargetModelFlexible(input.model || input.id || '');
  if (!target) throw new Error('No matching enabled custom model found in Obsidian Prism');
  const ws = svc.resolveWorkspace({ explicitWorkspace: input.workspaceRoot || '', windowTitle: input.windowTitle || '' });
  if (!ws.ok || !ws.workspaceRoot) throw new Error('Valid workspaceRoot directory is required for dispatch_coding_task');

  const allowedPaths = Array.isArray(input.allowedPaths)
    ? input.allowedPaths.map((p) => String(p || '').trim()).filter(Boolean)
    : null;
  const scopeNote = allowedPaths?.length
    ? `\n\n[Assigned File Scope]\nYou may ONLY create/edit/delete files matching: ${allowedPaths.join(', ')}.`
    : '';
  const taskId = `dispatch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const title = String(input.title || '').trim() || taskPrompt.split(/\r?\n/)[0].slice(0, 72);
  const effort = normalizeReasoningEffort(input.reasoningEffort, target.reasoningEffort || 'high');
  const mode = input.writeMode === 'confirm' ? 'confirm' : 'auto';
  const emitUi = (ev) => {
    try { svc._liveBroadcaster?.({ taskId, autoOpen: input.autoOpenDrawer !== false, ...ev }); } catch {}
  };

  emitUi({
    type: 'start',
    title,
    promptPreview: `[主会话派单 · ${target.displayName}] ${title}\n\n${taskPrompt.slice(0, 1200)}`,
    modelLabel: target.displayName,
    effort,
  });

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
      reasoningEffort: effort,
      maxOutputTokens: target.maxOutputTokens,
      workspaceRoot: ws.workspaceRoot,
      homeDir: svc._homeDir,
      enableTools: true,
      allowTerminal: input.allowTerminal !== false,
      allowedPaths,
      pathLockManager: svc._pathLockManager,
      writeMode: mode,
      undoManager: svc._undoManager,
      waitForApproval: (approvalId, sig) => svc._waitForToolApproval(approvalId, sig),
      onChunk: (chunk) => emitUi({ type: 'chunk', content: chunk.content, reasoning: chunk.reasoning, toolEvents: chunk.toolEvents }),
      fetchImpl: svc._fetchImpl,
      dnsLookup: svc._dnsLookup,
      skipDnsLookup: svc._skipDnsLookup,
    });

    emitUi({ type: 'done', content: res.content, reasoning: res.reasoning, toolEvents: res.toolEvents, latencyMs: res.latencyMs });
    const changedFiles = (res.toolEvents || []).filter((e) => e.relPath && e.status === 'applied');
    return {
      ok: true,
      taskId,
      title,
      model: target.displayName,
      modelId: target.modelId,
      reasoningEffort: effort,
      latencyMs: res.latencyMs,
      content: res.content,
      reasoning: res.reasoning,
      changedFiles: changedFiles.map((e) => ({ path: e.relPath, added: e.addedLines || 0, removed: e.removedLines || 0, undoId: e.undoId, diff: e.diffText })),
      undoIds: changedFiles.map((e) => e.undoId).filter(Boolean),
      toolEvents: res.toolEvents,
    };
  } catch (err) {
    const msg = sanitizeSecretText(err?.message || String(err));
    emitUi({ type: 'done', error: true, content: `[Error] ${msg}` });
    throw err;
  }
}

export async function executeServiceParallelTasks(svc, input = {}) {
  const rawTasks = Array.isArray(input.tasks) ? input.tasks.slice(0, 4) : [];
  if (rawTasks.length === 0) throw new Error('tasks array (1 to 4 items) is required');
  const sharedWs = input.workspaceRoot || '';
  const sharedMode = input.writeMode === 'confirm' ? 'confirm' : 'auto';
  const settled = await Promise.allSettled(
    rawTasks.map((t, idx) =>
      executeServiceDispatchTask(svc, {
        workspaceRoot: t.workspaceRoot || sharedWs,
        writeMode: t.writeMode || sharedMode,
        title: t.title || `Task #${idx + 1}`,
        model: t.model || '',
        task: t.task || t.prompt || '',
        allowedPaths: t.allowedPaths || null,
        reasoningEffort: t.reasoningEffort,
        allowTerminal: t.allowTerminal !== false,
        autoOpenDrawer: input.autoOpenDrawer !== false,
      })
    )
  );
  const results = settled.map((item, idx) => {
    if (item.status === 'fulfilled') return item.value;
    return {
      ok: false,
      title: rawTasks[idx]?.title || `Task #${idx + 1}`,
      model: rawTasks[idx]?.model || 'auto',
      error: sanitizeSecretText(item.reason?.message || String(item.reason)),
      changedFiles: [],
      undoIds: [],
    };
  });
  return {
    ok: results.every((r) => r.ok),
    results,
    allUndoIds: results.flatMap((r) => r.undoIds || []),
  };
}
