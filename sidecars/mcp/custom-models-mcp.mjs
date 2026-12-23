#!/usr/bin/env node
// Obsidian Prism — Official Stdio MCP Server for Custom Third-Party Model Consultation & Task Dispatch
// Zero external dependencies; bridges live to PrismDaemon (127.0.0.1) so right-hand Copilot Drawer streams tasks in real time.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CustomModelsService, resolveCustomModelsConfigPath } from '../../vendor/custom-models/custom-models-service.mjs';
import { tryForwardViaDaemonBridge } from '../../vendor/custom-models/task-dispatch-bridge.mjs';
import { formatUsageTokenSummary } from '../../vendor/custom-models/protocol-usage.mjs';
import { sanitizeSecretText } from '../daemon/redact.mjs';

const SERVER_NAME = 'obsidian-prism-models';
const SERVER_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) return pkg.version.trim();
  } catch {}
  return '0.0.0-unknown';
})();
const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const EFFORT_ENUM = ['off', 'low', 'medium', 'high', 'xhigh', 'max'];

export const MCP_TOOLS = Object.freeze([
  Object.freeze({
    name: 'list_custom_models',
    description:
      'List third-party custom LLM models (OpenAI, Claude, DeepSeek, Gemini, Ollama, etc.) configured in Obsidian Prism.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  }),
  Object.freeze({
    name: 'ask_custom_model',
    description:
      'Delegate a read-only question, architecture consultation, or Code Review to a configured third-party model.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Optional short card title shown in the right-hand Copilot drawer.' },
        prompt: { type: 'string', description: 'The question or review prompt.' },
        model: { type: 'string', description: 'Optional model ID or displayName (e.g. "claude-opus-5-5", "gpt-6.2-astra").' },
        reasoningEffort: { type: 'string', enum: EFFORT_ENUM, description: 'Optional thinking effort override.' },
        workspaceRoot: { type: 'string', description: 'Optional workspace directory for read-only file/search/skill lookup.' },
        systemPrompt: { type: 'string', description: 'Optional system instruction override.' },
        maxToolSteps: { type: 'number', description: 'Optional max read-only tool steps when workspaceRoot is provided (2 to 40, default 8).' },
        waitTimeoutMs: { type: 'number', description: 'Optional milliseconds to wait before returning a background taskId snapshot (0 to 120000; 0 returns taskId immediately; defaults to 3000 for workspace/high-effort calls).' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'compare_custom_models',
    description:
      'Send the same prompt in parallel to up to 4 enabled custom third-party models and compare their responses.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Prompt to evaluate across multiple models.' },
        models: { type: 'array', items: { type: 'string' }, description: 'Optional model IDs or displayNames (up to 4).' },
        reasoningEffort: { type: 'string', enum: EFFORT_ENUM, description: 'Optional thinking effort override.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'dispatch_coding_task',
    description:
      'Dispatch an actionable coding, refactoring, testing, or ops task to an external custom model with full workspace file read/edit/write, terminal, and Skill tools. Streams live in the right-hand Copilot drawer and returns changed files, Unified Diffs, and rollback undoIds.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short 3-8 word task title shown in the live Copilot drawer.' },
        task: { type: 'string', description: 'Detailed actionable task instructions, target files, and verification criteria.' },
        workspaceRoot: { type: 'string', description: 'Absolute path to the project workspace directory.' },
        model: { type: 'string', description: 'Target custom model displayName or modelId (defaults to active enabled model).' },
        reasoningEffort: { type: 'string', enum: EFFORT_ENUM, description: 'Thinking effort (off, low, medium, high, xhigh, max).' },
        writeMode: {
          type: 'string',
          enum: ['auto', 'confirm'],
          description: '"auto" (default) applies file edits & commands autonomously with Undo snapshots; "confirm" pauses for user approval in the right-hand drawer.',
        },
        allowedPaths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional relative path/glob allowlist (e.g. ["src/ui/**", "test/ui.test.mjs"]) restricting file mutations.',
        },
        allowTerminal: {
          type: 'boolean',
          description: 'Allow running verification shell commands (defaults to true, or false when allowedPaths is set; explicitly forcing true is NOT path-sandboxed).',
        },
        maxToolSteps: { type: 'number', description: 'Optional max tool-calling steps before final synthesis (2 to 40, default 24).' },
        waitTimeoutMs: { type: 'number', description: 'Optional milliseconds to wait before returning a background taskId snapshot (0 to 120000; 0 returns taskId immediately; default 3000).' },
      },
      required: ['task', 'workspaceRoot'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'dispatch_parallel_tasks',
    description:
      'Dispatch 1 to 4 independent coding subtasks in parallel across heterogeneous external models (e.g. frontend to Claude, backend/tests to GPT) with automatic per-file write locking.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceRoot: { type: 'string', description: 'Absolute path to the shared project workspace directory.' },
        writeMode: { type: 'string', enum: ['auto', 'confirm'], description: 'Default write mode ("auto" or "confirm").' },
        waitTimeoutMs: { type: 'number', description: 'Optional milliseconds to wait per task before returning background taskId snapshots (0 to 120000; 0 returns immediately; default 3000).' },
        tasks: {
          type: 'array',
          description: 'List of 1 to 4 parallel subtasks.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Short task title.' },
              model: { type: 'string', description: 'Target model displayName or modelId.' },
              task: { type: 'string', description: 'Detailed subtask instructions.' },
              allowedPaths: { type: 'array', items: { type: 'string' }, description: 'Relative path/glob scope owned by this worker.' },
              reasoningEffort: { type: 'string', enum: EFFORT_ENUM },
              allowTerminal: {
                type: 'boolean',
                description: 'Allow shell commands (defaults to false when allowedPaths is set; explicitly forcing true is NOT path-sandboxed).',
              },
            },
            required: ['task'],
            additionalProperties: false,
          },
        },
      },
      required: ['workspaceRoot', 'tasks'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'undo_dispatched_edits',
    description: 'Revert file edits made by dispatch_coding_task or dispatch_parallel_tasks using their returned undoIds.',
    inputSchema: {
      type: 'object',
      properties: {
        undoIds: { type: 'array', items: { type: 'string' }, description: 'List of undoIds to revert in reverse order.' },
      },
      required: ['undoIds'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'get_dispatched_task',
    description:
      'Long-poll or inspect one or more asynchronous/long-running dispatched coding or consultation tasks (e.g. max-effort multi-step tasks or confirm-mode tasks awaiting human approval) by taskId or taskIds.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Single taskId returned by dispatch_coding_task or ask_custom_model.' },
        taskIds: { type: 'array', items: { type: 'string' }, description: 'Optional list of taskIds (1 to 16) to batch-poll in parallel in one call.' },
        waitMs: { type: 'number', description: 'Optional max milliseconds to long-poll for completion (0 to 125000, default 90000).' },
      },
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'cancel_dispatched_task',
    description: 'Abort a running or pending-approval dispatched task immediately by taskId so no orphan background edits occur.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'The taskId to cancel.' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
  }),
]);

function formatBatchCountSummary(results = []) {
  const completed = results.filter((x) => x && x.ok && !x.asyncPending && !x.synthesisFailed).length;
  const pending = results.filter((x) => x && x.ok && x.asyncPending).length;
  const partial = results.filter((x) => x && x.ok && !x.asyncPending && x.synthesisFailed).length;
  const cancelled = results.filter((x) => x && !x.ok && x.status === 'cancelled').length;
  const unknown = results.filter((x) => x && !x.ok && x.notFound).length;
  const failed = results.filter((x) => !x || (!x.ok && x.status !== 'cancelled' && !x.notFound)).length;
  const parts = [`${completed}/${results.length} completed`];
  if (pending) parts.push(`${pending} running`);
  if (partial) parts.push(`${partial} partial`);
  if (failed) parts.push(`${failed} failed`);
  if (cancelled) parts.push(`${cancelled} cancelled`);
  if (unknown) parts.push(`${unknown} unknown`);
  return parts.join(', ');
}

const isRichTaskResult = (tr) =>
  Boolean(tr && typeof tr === 'object' && (tr.fromTask || tr.taskId || tr.changedFiles?.length || tr.undoIds?.length));
const NOT_FOUND_RE = /Dispatched task not found/i;

function clampMcpWaitTimeoutMs(val, fallbackMs) {
  if (val === undefined || val === null || val === '') return fallbackMs;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.min(120000, Math.trunc(n))) : fallbackMs;
}

function formatTaskResultMarkdown(r) {
  if (!r || !r.ok) {
    if (r?.notFound || (!r?.fromTask && NOT_FOUND_RE.test(String(r?.error || '')))) {
      return `### [UNKNOWN TASK] taskId=\`${r?.taskId || '?'}\`\nError: ${sanitizeSecretText(r?.error || 'Dispatched task not found')} (expired, never existed, or owned by another PrismDaemon/MCP process)`;
    }
    const badge = r?.status === 'cancelled' ? 'CANCELLED' : 'FAILED';
    const latStr = Number.isFinite(r?.latencyMs) ? ` · ${r.latencyMs}ms` : '';
    const uStr = formatUsageTokenSummary(r?.usage);
    const modelStr = r?.model ? ` (${r.model}${r.modelId && r.modelId !== r.model ? ` / ${r.modelId}` : ''})` : '';
    const idStr = r?.taskId && r?.title ? ` · taskId=\`${r.taskId}\`` : '';
    const lines = [
      `### [${badge}] ${r?.title || r?.taskId || 'Task'}${modelStr}${idStr}${latStr}${uStr}\nError: ${sanitizeSecretText(r?.error || (badge === 'CANCELLED' ? 'Cancelled by caller' : 'Execution failed'))}`,
    ];
    if (r?.toolEvents?.length) lines.push(`Completed tool steps before ${badge === 'CANCELLED' ? 'cancellation' : 'failure'}: ${r.toolEvents.length}`);
    if (r?.changedFiles?.length || r?.undoIds?.length) {
      lines.push('> Warning: Workspace file modifications below WERE ALREADY APPLIED before the task failed. Inspect the diffs or call `undo_dispatched_edits` with these `undoIds` to roll back.');
      lines.push(
        `\n**Changed Files (${r.changedFiles?.length || 0})** | Rollback undoIds: \`${JSON.stringify(r.undoIds || [])}\`:`,
        ...(r.changedFiles || []).map((f) => `- \`${f.path}\` (+${f.added}/-${f.removed}) [undoId: \`${f.undoId}\`]\n\`\`\`diff\n${f.diff}\n\`\`\``)
      );
    }
    if (r?.reasoning) lines.push(`\n<thinking>\n${String(r.reasoning).trim().slice(-4000)}\n</thinking>`);
    if (r?.content) lines.push(`\n**Partial Output Before Failure:**\n${String(r.content).slice(-2400)}`);
    return lines.join('\n');
  }
  if (r.asyncPending) {
    const statusBadge = r.status === 'pending-approval' ? 'AWAITING USER APPROVAL IN DRAWER' : 'RUNNING IN BACKGROUND';
    const phaseNote = r.phase ? ` · phase=${r.phase}` : '';
    const thinkNote = r.reasoning ? ` · active thinking streamed: ${String(r.reasoning).length} chars` : '';
    const lines = [
      `### [${statusBadge}] ${r.title} — ${r.model} (${r.modelId}) · taskId=\`${r.taskId}\` · elapsed=${r.latencyMs}ms`,
      `Completed tool steps so far: ${(r.toolEvents || []).length}${phaseNote}${thinkNote}`,
    ];
    if (r.pendingApprovalIds?.length) {
      lines.push(`Pending approval IDs in right-hand Copilot drawer: \`${r.pendingApprovalIds.join(', ')}\``);
    }
    if (r.content) lines.push(`\n**Live Partial Output:**\n${String(r.content).slice(-1600)}`);
    lines.push(
      `\n> Next step: Call \`get_dispatched_task({ "taskId": "${r.taskId}" })\` to continue waiting for completion, or \`cancel_dispatched_task({ "taskId": "${r.taskId}" })\` to abort.`
    );
    return lines.join('\n');
  }
  const usageStr = formatUsageTokenSummary(r.usage);
  const stepNote =
    r.stopReason === 'max_tool_steps'
      ? (r.synthesisCause ? ` · synthesized-at-step-cap(${r.synthesisCause})` : ' · synthesized-at-step-cap')
      : '';
  const truncNote = r.truncated ? ' · truncated' : '';
  const statusHead = r.synthesisFailed
    ? (r.changedFiles?.length ? 'PARTIAL — EDITS APPLIED, SUMMARY TIMED OUT' : 'PARTIAL — SYNTHESIS FAILED')
    : 'DONE';
  const lines = [
    `### [${statusHead}] ${r.title} — ${r.model} (${r.modelId}) · effort=${r.reasoningEffort} · ${r.latencyMs}ms${usageStr}${stepNote}${truncNote}`,
  ];
  if (r.synthesisFailed && r.changedFiles?.length) {
    lines.push('> Warning: Workspace file modifications below ARE ALREADY APPLIED on disk. Only the final text summary timed out — inspect the diffs or use `undoIds` before re-running write steps.');
  } else if (r.synthesisFailed) {
    lines.push('> Warning: Final synthesis failed after completing read-only tool steps. Partial findings or error details are shown below.');
  }
  if (r.changedFiles?.length) {
    lines.push(
      `\n**Changed Files (${r.changedFiles.length})** | Rollback undoIds: \`${JSON.stringify(r.undoIds)}\`:`,
      ...r.changedFiles.map((f) => `- \`${f.path}\` (+${f.added}/-${f.removed}) [undoId: \`${f.undoId}\`]\n\`\`\`diff\n${f.diff}\n\`\`\``)
    );
  } else {
    lines.push('\n*No workspace files modified.*');
  }
  if (r.reasoning) {
    lines.push(`\n<thinking>\n${String(r.reasoning).trim().slice(-16000)}\n</thinking>`);
  }
  lines.push(`\n**Worker Summary:**\n${r.content || '(no text summary)'}`);
  return lines.join('\n');
}

export function createMcpRequestHandler(service = new CustomModelsService(), opts = {}) {
  const isDefaultStore = !service?.configPath || service.configPath === resolveCustomModelsConfigPath();
  const useBridge = opts.useDaemonBridge !== false && (Boolean(opts.homeDir) || isDefaultStore);

  const callWithDaemonPriority = async (action, payload) => {
    if (
      (action === 'get-dispatched-task' || action === 'cancel-dispatched-task') &&
      service?._dispatchedTasks instanceof Map &&
      (payload?.taskId
        ? service._dispatchedTasks.has(payload.taskId)
        : Array.isArray(payload?.taskIds) && payload.taskIds.length > 0 && payload.taskIds.every((id) => service._dispatchedTasks.has(id)))
    ) {
      return service.handleAction(action, payload);
    }
    if (useBridge) {
      const viaDaemon = await tryForwardViaDaemonBridge(action, payload, { homeDir: opts.homeDir });
      if (viaDaemon?.__bridgeError) {
        const bErr = new Error(viaDaemon.__bridgeError);
        if (isRichTaskResult(viaDaemon)) bErr.taskResult = viaDaemon;
        throw bErr;
      }
      if (viaDaemon && typeof viaDaemon === 'object' && !/Unknown custom-models action/i.test(String(viaDaemon.error || ''))) {
        return viaDaemon;
      }
    }
    return service.handleAction(action, payload);
  };

  const reportTiming = (toolName, receivedAt, startedAt, ok = true) => {
    if (typeof opts.onCallTiming === 'function') {
      const repliedAt = Date.now();
      try { opts.onCallTiming({ toolName, receivedAt, startedAt, repliedAt, elapsedMs: Math.max(0, repliedAt - receivedAt), ok }); } catch {}
    }
  };

  return async function handleJsonRpcMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return null;
    if (msg.id === undefined || msg.id === null) return null;
    const method = String(msg.method || '');
    const receivedAt = Date.now();
    let activeToolName = '';
    let startedAt = receivedAt;

    try {
      if (method === 'initialize') {
        const clientVer = String(msg.params?.protocolVersion || '').trim();
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion: clientVer || DEFAULT_PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          },
        };
      }
      if (method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
      if (method === 'tools/list') return { jsonrpc: '2.0', id: msg.id, result: { tools: MCP_TOOLS } };

      if (method === 'tools/call') {
        const toolName = String(msg.params?.name || '');
        activeToolName = toolName;
        startedAt = Date.now();
        const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};

        if (toolName === 'list_custom_models') {
          const daemonState = await callWithDaemonPriority('get-state', {});
          const state = daemonState && Array.isArray(daemonState.models) ? daemonState : service.reloadFromDisk();
          const summary = (state.models || []).map((m) => ({
            id: m.id,
            displayName: m.displayName,
            providerName: m.providerName || m.provider,
            protocol: m.protocol,
            modelId: m.modelId,
            reasoningEffort: m.reasoningEffort || 'high',
            maxOutputTokens: m.maxOutputTokens || 32000,
            enabled: m.enabled,
            active: m.id === state.activeModelId,
            ready: Boolean(m.hasApiKey || m.keylessAllowed),
          }));
          reportTiming(toolName, receivedAt, startedAt, true);
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: { content: [{ type: 'text', text: JSON.stringify({ activeModelId: state.activeModelId, models: summary }, null, 2) }] },
          };
        }

        if (toolName === 'ask_custom_model') {
          const effLow = args.reasoningEffort === 'off' || args.reasoningEffort === 'low' || args.reasoningEffort === 'medium';
          const defaultWait = !args.workspaceRoot && effLow ? 15000 : 3000;
          const waitTimeoutMs = clampMcpWaitTimeoutMs(args.waitTimeoutMs, defaultWait);
          const res = await callWithDaemonPriority('ask-model', { ...args, waitTimeoutMs });
          if (!res || !res.ok) {
            if (isRichTaskResult(res)) {
              reportTiming(toolName, receivedAt, startedAt, false);
              return { jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
            }
            throw new Error(res?.error || 'Consultation failed');
          }
          reportTiming(toolName, receivedAt, startedAt, true);
          if (res.asyncPending) {
            return {
              jsonrpc: '2.0',
              id: msg.id,
              result: { content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] },
            };
          }
          const uTag = formatUsageTokenSummary(res.usage);
          const stopTag =
            res.stopReason && res.stopReason !== 'end_turn'
              ? ` · stop=${res.stopReason}${res.synthesisCause ? `(${res.synthesisCause})` : ''}`
              : '';
          const truncTag = res.truncated ? ' · truncated' : '';
          const synthTag = res.synthesisFailed ? ' · PARTIAL: synthesis failed' : '';
          const header = `[${res.displayName} (${res.modelId}) · effort=${res.reasoningEffort || 'high'} · ${res.latencyMs}ms${uTag}${stopTag}${truncTag}${synthTag}]`;
          const thinkBlock = res.reasoning ? `\n<thinking>\n${res.reasoning.trim()}\n</thinking>\n` : '';
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: { content: [{ type: 'text', text: `${header}${thinkBlock}\n${res.content || ''}`.trim() }] },
          };
        }

        if (toolName === 'compare_custom_models') {
          const res = await callWithDaemonPriority('compare-models', { perModelTimeoutMs: 140000, ...args });
          if (!res || !Array.isArray(res.items)) throw new Error(res?.error || 'Comparison failed');
          reportTiming(toolName, receivedAt, startedAt, true);
          const sections = res.items.map((item) =>
            item.ok
              ? `### ${item.displayName} (${item.modelId}) — ${item.latencyMs}ms\n\n${item.content || '(empty response)'}`
              : `### ${item.displayName} (${item.modelId}) — ERROR\n\n${sanitizeSecretText(item.error || 'Failed')}`
          );
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: sections.join('\n\n---\n\n') }] } };
        }

        if (toolName === 'dispatch_coding_task') {
          const waitTimeoutMs = clampMcpWaitTimeoutMs(args.waitTimeoutMs, 3000);
          const res = await callWithDaemonPriority('dispatch-task', { ...args, waitTimeoutMs });
          if (!res || !res.ok) {
            reportTiming(toolName, receivedAt, startedAt, false);
            if (isRichTaskResult(res)) {
              return { jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
            }
            throw new Error(res?.error || 'Task dispatch failed');
          }
          reportTiming(toolName, receivedAt, startedAt, true);
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
        }

        if (toolName === 'dispatch_parallel_tasks') {
          const waitTimeoutMs = clampMcpWaitTimeoutMs(args.waitTimeoutMs, 3000);
          const res = await callWithDaemonPriority('dispatch-parallel', { ...args, waitTimeoutMs });
          if (!res || !Array.isArray(res.results)) throw new Error(res?.error || 'Parallel dispatch failed');
          reportTiming(toolName, receivedAt, startedAt, true);
          const parUndo = (res.allUndoIds || []).filter(Boolean);
          const parSettled = res.results.every((r) => !(r && r.ok && r.asyncPending));
          const report = [
            `## Parallel Multi-Model Dispatch Report (${formatBatchCountSummary(res.results)})`,
            ...(parUndo.length || parSettled ? [`All rollback undoIds: \`${JSON.stringify(parUndo)}\``] : []),
            ...res.results.map((r) => formatTaskResultMarkdown(r)),
          ].join('\n\n---\n\n');
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: report }] } };
        }

        if (toolName === 'get_dispatched_task') {
          if (Array.isArray(args.taskIds) && args.taskIds.length > 0) {
            const allIds = [...new Set(args.taskIds.map((id) => String(id || '').trim()).filter(Boolean))];
            const ids = allIds.slice(0, 16);
            const droppedIds = allIds.slice(16);
            if (ids.length === 0) throw new Error('taskId or taskIds is required');
            const waitPart = args.waitMs !== undefined ? { waitMs: args.waitMs } : {};
            const asFailure = (tid, err) =>
              err?.taskResult && typeof err.taskResult === 'object'
                ? err.taskResult
                : { ok: false, status: 'failed', taskId: tid, error: sanitizeSecretText(err?.message || String(err)), changedFiles: [], undoIds: [] };
            const snapOne = (tid) =>
              callWithDaemonPriority('get-dispatched-task', { taskId: tid, waitMs: 0 }).catch((err) => asFailure(tid, err));
            // One any-settle call: returns at once if any task is terminal / newly awaiting approval, else on FIRST settle.
            let results = null;
            try {
              const batch = await callWithDaemonPriority('get-dispatched-task', { taskIds: ids, anySettle: true, ...waitPart });
              if (Array.isArray(batch?.results) && batch.results.length === ids.length) results = batch.results;
            } catch {}
            if (!results) results = await Promise.all(ids.map((tid) => snapOne(tid)));
            results = await Promise.all(
              results.map(async (r, i) => {
                const tid = ids[i];
                const missing = !r || (!r.ok && !r.fromTask && NOT_FOUND_RE.test(String(r.error || '')));
                if (missing && service?._dispatchedTasks instanceof Map && service._dispatchedTasks.has(tid)) return snapOne(tid);
                return missing ? { ...(r || {}), ok: false, status: 'failed', notFound: true, taskId: tid, error: r?.error || `Dispatched task not found: ${tid}` } : r;
              })
            );
            reportTiming(toolName, receivedAt, startedAt, true);
            const stillRunning = results.filter((r) => r && r.ok && r.asyncPending).map((r) => r.taskId);
            const aggUndo = [...new Set(results.flatMap((r) => r?.undoIds || []).filter(Boolean))];
            const footer = [`Still running taskIds: \`${JSON.stringify(stillRunning)}\``];
            if (stillRunning.length) footer.push(`> Next: \`get_dispatched_task({ "taskIds": ${JSON.stringify(stillRunning)} })\` to wait for the rest.`);
            if (aggUndo.length) footer.push(`Aggregated rollback undoIds: \`${JSON.stringify(aggUndo)}\``);
            if (droppedIds.length) footer.push(`Note: only the first 16 unique taskIds were polled; truncated IDs (poll separately): \`${JSON.stringify(droppedIds)}\``);
            const report = [
              `## Batch Dispatched Task Report (${formatBatchCountSummary(results)})`,
              ...results.map((r) => formatTaskResultMarkdown(r)),
              footer.join('\n'),
            ].join('\n\n---\n\n');
            return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: report }] } };
          }
          if (!String(args.taskId || '').trim()) throw new Error('taskId or taskIds is required');
          const res = await callWithDaemonPriority('get-dispatched-task', args);
          if (!res || !res.ok) {
            reportTiming(toolName, receivedAt, startedAt, false);
            if (isRichTaskResult(res)) {
              return { jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
            }
            throw new Error(res?.error || 'Task failed');
          }
          reportTiming(toolName, receivedAt, startedAt, true);
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
        }

        if (toolName === 'cancel_dispatched_task') {
          const res = await callWithDaemonPriority('cancel-dispatched-task', args);
          reportTiming(toolName, receivedAt, startedAt, true);
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] } };
        }

        if (toolName === 'undo_dispatched_edits') {
          const res = await callWithDaemonPriority('undo-batch', args);
          reportTiming(toolName, receivedAt, startedAt, true);
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] } };
        }

        return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Unknown tool: ${toolName}` } };
      }

      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${method}` } };
    } catch (err) {
      if (activeToolName) reportTiming(activeToolName, receivedAt, startedAt, false);
      const tr = err?.taskResult;
      const errText = isRichTaskResult(tr) ? formatTaskResultMarkdown(tr) : sanitizeSecretText(err?.message || String(err));
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: { isError: true, content: [{ type: 'text', text: errText }] },
      };
    }
  };
}

const MAX_STDIO_BUFFER_BYTES = 16 * 1024 * 1024;

export function startStdioMcpServer(service = new CustomModelsService()) {
  const handle = createMcpRequestHandler(service);
  let rawBuf = Buffer.alloc(0);
  let framingMode = null;

  const writeResponse = (obj) => {
    if (!obj) return;
    const json = JSON.stringify(obj);
    if (framingMode === 'header') {
      process.stdout.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  const dispatchParsed = (str) => {
    let msg;
    try { msg = JSON.parse(str); } catch { return; }
    Promise.resolve(handle(msg)).then((res) => { if (res) writeResponse(res); }).catch(() => {});
  };

  const drainBuffer = () => {
    while (rawBuf.length > 0) {
      let lead = 0;
      while (lead < rawBuf.length && (rawBuf[lead] === 0x0d || rawBuf[lead] === 0x0a || rawBuf[lead] === 0x20 || rawBuf[lead] === 0x09)) {
        lead += 1;
      }
      if (lead > 0 && framingMode !== 'header') rawBuf = rawBuf.subarray(lead);
      if (rawBuf.length === 0) return;

      const sample = rawBuf.subarray(0, Math.min(rawBuf.length, 64)).toString('utf8');
      const looksLikeHeader =
        framingMode === 'header' ||
        (framingMode === null && sample[0] !== '{' && sample[0] !== '[' && (/^[A-Za-z-]+\s*:/i.test(sample) || (rawBuf.length < 32 && /^[A-Za-z-]+$/i.test(sample))));

      if (looksLikeHeader) {
        const sepIdx = rawBuf.indexOf('\r\n\r\n');
        const lfSepIdx = sepIdx < 0 ? rawBuf.indexOf('\n\n') : -1;
        const headerEnd = sepIdx >= 0 ? sepIdx : lfSepIdx;
        const sepLen = sepIdx >= 0 ? 4 : 2;
        if (headerEnd < 0) {
          if (framingMode === null && rawBuf.indexOf(0x0a) >= 0 && !/^[A-Za-z-]+\s*:/i.test(sample)) {
            framingMode = 'ndjson';
          } else {
            return;
          }
        } else {
          framingMode = 'header';
          const m = /(?:^|\r?\n)Content-Length:\s*(\d+)/i.exec(rawBuf.subarray(0, headerEnd).toString('utf8'));
          if (!m) { rawBuf = rawBuf.subarray(headerEnd + sepLen); continue; }
          const bodyLen = Number(m[1]);
          if (bodyLen > MAX_STDIO_BUFFER_BYTES) {
            rawBuf = Buffer.alloc(0);
            writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Stdio frame exceeded 16MB buffer cap' } });
            return;
          }
          const totalNeeded = headerEnd + sepLen + bodyLen;
          if (rawBuf.length < totalNeeded) return;
          const bodyStr = rawBuf.subarray(headerEnd + sepLen, totalNeeded).toString('utf8');
          rawBuf = rawBuf.subarray(totalNeeded);
          dispatchParsed(bodyStr);
          continue;
        }
      }
      if (!framingMode) framingMode = 'ndjson';
      const nlIdx = rawBuf.indexOf(0x0a);
      if (nlIdx < 0) return;
      const lineStr = rawBuf.subarray(0, nlIdx).toString('utf8').trim();
      rawBuf = rawBuf.subarray(nlIdx + 1);
      if (lineStr) dispatchParsed(lineStr);
    }
  };

  process.stdin.on('data', (chunk) => {
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (rawBuf.length + bufChunk.length > MAX_STDIO_BUFFER_BYTES) {
      rawBuf = Buffer.alloc(0);
      writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Stdio buffer exceeded 16MB cap' } });
      return;
    }
    rawBuf = Buffer.concat([rawBuf, bufChunk]);
    drainBuffer();
  });
  process.stdin.on('end', () => process.exit(0));
}

const isDirectEntry = (() => {
  if (!process.argv[1]) return false;
  try {
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
    const argvReal = fs.realpathSync(path.resolve(process.argv[1]));
    return process.platform === 'win32' ? selfReal.toLowerCase() === argvReal.toLowerCase() : selfReal === argvReal;
  } catch {
    return false;
  }
})();

if (isDirectEntry) {
  startStdioMcpServer();
}
