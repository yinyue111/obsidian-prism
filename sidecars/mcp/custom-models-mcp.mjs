#!/usr/bin/env node
// Obsidian Prism — Official Stdio MCP Server for Custom Third-Party Model Consultation & Task Dispatch
// Zero external dependencies; bridges live to PrismDaemon (127.0.0.1) so right-hand Copilot Drawer streams tasks in real time.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CustomModelsService, resolveCustomModelsConfigPath } from '../../vendor/custom-models/custom-models-service.mjs';
import { tryForwardViaDaemonBridge } from '../../vendor/custom-models/task-dispatch-bridge.mjs';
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
      'Long-poll or inspect an asynchronous/long-running dispatched coding task (e.g. max-effort multi-step tasks or confirm-mode tasks awaiting human approval) by taskId.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'The taskId returned by dispatch_coding_task.' },
        waitMs: { type: 'number', description: 'Optional max milliseconds to long-poll for completion (0 to 125000, default 90000).' },
      },
      required: ['taskId'],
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

function formatTaskResultMarkdown(r) {
  if (!r || !r.ok) {
    const lines = [
      `### [FAILED] ${r?.title || 'Task'} (${r?.model || 'model'})\nError: ${sanitizeSecretText(r?.error || 'Execution failed')}`,
    ];
    if (r?.changedFiles?.length || r?.undoIds?.length) {
      lines.push('> Warning: Workspace file modifications below WERE ALREADY APPLIED before the task failed. Inspect the diffs or call `undo_dispatched_edits` with these `undoIds` to roll back.');
      lines.push(
        `\n**Changed Files (${r.changedFiles?.length || 0})** | Rollback undoIds: \`${JSON.stringify(r.undoIds || [])}\`:`,
        ...(r.changedFiles || []).map((f) => `- \`${f.path}\` (+${f.added}/-${f.removed}) [undoId: \`${f.undoId}\`]\n\`\`\`diff\n${f.diff}\n\`\`\``)
      );
    }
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
  const usageStr = r.usage && (r.usage.inputTokens || r.usage.outputTokens)
    ? ` · tokens=${r.usage.inputTokens || 0}in${r.usage.cachedTokens ? `(${r.usage.cachedTokens}cached)` : ''}/${r.usage.outputTokens || 0}out`
    : '';
  const stepNote = r.stopReason === 'max_tool_steps' ? ' · synthesized-at-step-cap' : '';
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
      payload?.taskId &&
      service?._dispatchedTasks instanceof Map &&
      service._dispatchedTasks.has(payload.taskId)
    ) {
      return service.handleAction(action, payload);
    }
    if (useBridge) {
      const viaDaemon = await tryForwardViaDaemonBridge(action, payload, { homeDir: opts.homeDir });
      if (viaDaemon?.__bridgeError) {
        const bErr = new Error(viaDaemon.__bridgeError);
        if (viaDaemon.changedFiles?.length || viaDaemon.undoIds?.length) bErr.taskResult = viaDaemon;
        throw bErr;
      }
      if (viaDaemon && typeof viaDaemon === 'object' && !/Unknown custom-models action/i.test(String(viaDaemon.error || ''))) {
        return viaDaemon;
      }
    }
    return service.handleAction(action, payload);
  };

  return async function handleJsonRpcMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return null;
    if (msg.id === undefined || msg.id === null) return null;
    const method = String(msg.method || '');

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
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: { content: [{ type: 'text', text: JSON.stringify({ activeModelId: state.activeModelId, models: summary }, null, 2) }] },
          };
        }

        if (toolName === 'ask_custom_model') {
          const res = await callWithDaemonPriority('ask-model', { waitTimeoutMs: 115000, ...args });
          if (!res || !res.ok) throw new Error(res?.error || 'Consultation failed');
          if (res.asyncPending) {
            return {
              jsonrpc: '2.0',
              id: msg.id,
              result: { content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] },
            };
          }
          const uTag = res.usage && (res.usage.inputTokens || res.usage.outputTokens)
            ? ` · tokens=${res.usage.inputTokens || 0}in${res.usage.cachedTokens ? `(${res.usage.cachedTokens}cached)` : ''}/${res.usage.outputTokens || 0}out`
            : '';
          const header = `[${res.displayName} (${res.modelId}) · effort=${res.reasoningEffort || 'high'} · ${res.latencyMs}ms${uTag}]`;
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
          const sections = res.items.map((item) =>
            item.ok
              ? `### ${item.displayName} (${item.modelId}) — ${item.latencyMs}ms\n\n${item.content || '(empty response)'}`
              : `### ${item.displayName} (${item.modelId}) — ERROR\n\n${sanitizeSecretText(item.error || 'Failed')}`
          );
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: sections.join('\n\n---\n\n') }] } };
        }

        if (toolName === 'dispatch_coding_task') {
          const res = await callWithDaemonPriority('dispatch-task', { waitTimeoutMs: 110000, ...args });
          if (!res || !res.ok) {
            if (res?.changedFiles?.length || res?.undoIds?.length) {
              return { jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
            }
            throw new Error(res?.error || 'Task dispatch failed');
          }
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
        }

        if (toolName === 'dispatch_parallel_tasks') {
          const res = await callWithDaemonPriority('dispatch-parallel', { waitTimeoutMs: 115000, ...args });
          if (!res || !Array.isArray(res.results)) throw new Error(res?.error || 'Parallel dispatch failed');
          const report = [
            `## Parallel Multi-Model Dispatch Report (${res.results.filter((x) => x.ok).length}/${res.results.length} succeeded)`,
            `All rollback undoIds: \`${JSON.stringify(res.allUndoIds || [])}\``,
            ...res.results.map((r) => formatTaskResultMarkdown(r)),
          ].join('\n\n---\n\n');
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: report }] } };
        }

        if (toolName === 'get_dispatched_task') {
          const res = await callWithDaemonPriority('get-dispatched-task', args);
          if (!res || !res.ok) {
            if (res?.changedFiles?.length || res?.undoIds?.length) {
              return { jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
            }
            throw new Error(res?.error || 'Task failed');
          }
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: formatTaskResultMarkdown(res) }] } };
        }

        if (toolName === 'cancel_dispatched_task') {
          const res = await callWithDaemonPriority('cancel-dispatched-task', args);
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] } };
        }

        if (toolName === 'undo_dispatched_edits') {
          const res = await callWithDaemonPriority('undo-batch', args);
          return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] } };
        }

        return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Unknown tool: ${toolName}` } };
      }

      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${method}` } };
    } catch (err) {
      const tr = err?.taskResult;
      const errText =
        tr && (tr.changedFiles?.length || tr.undoIds?.length)
          ? formatTaskResultMarkdown(tr)
          : sanitizeSecretText(err?.message || String(err));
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
