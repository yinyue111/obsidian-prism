#!/usr/bin/env node
// Obsidian Prism — Official Stdio MCP Server for Custom Third-Party Model Delegation
// Zero external dependencies; speaks standard MCP JSON-RPC 2.0 (line-delimited & Content-Length framing).

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CustomModelsService } from '../../vendor/custom-models/custom-models-service.mjs';
import { sanitizeSecretText } from '../daemon/redact.mjs';

const SERVER_NAME = 'obsidian-prism-models';
const SERVER_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) return pkg.version.trim();
  } catch {}
  return '1.0.8-beta.4';
})();
const DEFAULT_PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOLS = Object.freeze([
  Object.freeze({
    name: 'list_custom_models',
    description:
      'List third-party custom LLM models (OpenAI, Claude, DeepSeek, Gemini, Ollama, Qwen, etc.) configured in Obsidian Prism, without exposing API keys.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'ask_custom_model',
    description:
      'Delegate a prompt, code review, or reasoning question to a configured third-party custom model in Obsidian Prism (supports 5-level Thinking Effort and optional read-only workspace inspection).',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'The prompt or question to send to the custom model.',
        },
        model: {
          type: 'string',
          description:
            'Optional custom model ID, displayName, or upstream modelId. Defaults to the currently active enabled custom model.',
        },
        reasoningEffort: {
          type: 'string',
          enum: ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
          description: 'Optional thinking effort level override (off, low, medium, high, xhigh, max).',
        },
        workspaceRoot: {
          type: 'string',
          description: 'Optional workspace directory path to grant read-only file/search/skill inspection.',
        },
        systemPrompt: {
          type: 'string',
          description: 'Optional system instruction override.',
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'compare_custom_models',
    description:
      'Send the same prompt in parallel to up to 4 enabled custom third-party models in Obsidian Prism and compare their answers.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'The prompt to evaluate across multiple custom models.',
        },
        models: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of custom model IDs or displayNames (defaults to up to 3 enabled models).',
        },
        reasoningEffort: {
          type: 'string',
          enum: ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
          description: 'Optional thinking effort override applied to all compared models.',
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  }),
]);

function resolveTargetModelEntry(state, query) {
  const enabled = (state.models || []).filter((m) => m.enabled);
  if (!query || !String(query).trim()) {
    return enabled.find((m) => m.id === state.activeModelId) || enabled[0] || null;
  }
  const q = String(query).trim().toLowerCase();
  return (
    enabled.find((m) => m.id.toLowerCase() === q) ||
    enabled.find((m) => m.displayName.toLowerCase() === q) ||
    enabled.find((m) => m.modelId.toLowerCase() === q) ||
    enabled.find((m) => m.displayName.toLowerCase().includes(q) || m.modelId.toLowerCase().includes(q)) ||
    null
  );
}

export function createMcpRequestHandler(service = new CustomModelsService()) {
  return async function handleJsonRpcMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return null;
    const hasId = msg.id !== undefined && msg.id !== null;
    const method = String(msg.method || '');
    if (!hasId) return null;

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

      if (method === 'ping') {
        return { jsonrpc: '2.0', id: msg.id, result: {} };
      }

      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id: msg.id, result: { tools: MCP_TOOLS } };
      }

      if (method === 'tools/call') {
        const toolName = String(msg.params?.name || '');
        const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
        const state = service.reloadFromDisk();

        if (toolName === 'list_custom_models') {
          const summary = (state.models || []).map((m) => ({
            id: m.id,
            displayName: m.displayName,
            providerName: m.providerName || m.provider,
            protocol: m.protocol,
            modelId: m.modelId,
            reasoningEffort: m.reasoningEffort || 'high',
            enabled: m.enabled,
            active: m.id === state.activeModelId,
            ready: Boolean(m.hasApiKey || m.keylessAllowed),
          }));
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify({ activeModelId: state.activeModelId, models: summary }, null, 2) }],
            },
          };
        }

        if (toolName === 'ask_custom_model') {
          const prompt = String(args.prompt || '').trim();
          if (!prompt) throw new Error('prompt is required');
          const target = resolveTargetModelEntry(state, args.model);
          if (!target) {
            throw new Error(
              'No matching enabled custom model found. Configure and enable a model in Obsidian Prism Custom Models Manager first.'
            );
          }
          const hasWs = Boolean(typeof args.workspaceRoot === 'string' && args.workspaceRoot.trim());
          const res = await service.streamChat({
            id: target.id,
            messages: [{ role: 'user', content: prompt }],
            reasoningEffort: args.reasoningEffort,
            workspaceRoot: hasWs ? args.workspaceRoot.trim() : '',
            enableTools: hasWs,
            readOnlyToolsOnly: true,
            useAgyPrompt: hasWs,
            systemPrompt: typeof args.systemPrompt === 'string' ? args.systemPrompt : undefined,
          });
          const header = `[${res.displayName} (${res.modelId}) · effort=${res.reasoningEffort || 'high'} · ${res.latencyMs}ms]`;
          const thinkBlock = res.reasoning ? `\n<thinking>\n${res.reasoning.trim()}\n</thinking>\n` : '';
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              content: [{ type: 'text', text: `${header}${thinkBlock}\n${res.content || ''}`.trim() }],
            },
          };
        }

        if (toolName === 'compare_custom_models') {
          const prompt = String(args.prompt || '').trim();
          if (!prompt) throw new Error('prompt is required');
          const enabled = (state.models || []).filter((m) => m.enabled && (m.hasApiKey || m.keylessAllowed));
          let targets = [];
          if (Array.isArray(args.models) && args.models.length > 0) {
            for (const q of args.models.slice(0, 4)) {
              const found = resolveTargetModelEntry(state, q);
              if (found && !targets.some((t) => t.id === found.id)) targets.push(found);
            }
          } else {
            targets = enabled.slice(0, 3);
          }
          if (targets.length === 0) throw new Error('No ready enabled custom models available for comparison.');
          const settled = await Promise.allSettled(
            targets.map((t) =>
              service.streamChat({
                id: t.id,
                messages: [{ role: 'user', content: prompt }],
                reasoningEffort: args.reasoningEffort,
                enableTools: false,
                useAgyPrompt: false,
              })
            )
          );
          const sections = settled.map((item, idx) => {
            const t = targets[idx];
            if (item.status === 'fulfilled') {
              const r = item.value;
              return `### ${t.displayName} (${t.modelId}) — ${r.latencyMs}ms\n\n${r.content || '(empty response)'}`;
            }
            return `### ${t.displayName} (${t.modelId}) — ERROR\n\n${sanitizeSecretText(item.reason?.message || item.reason)}`;
          });
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: { content: [{ type: 'text', text: sections.join('\n\n---\n\n') }] },
          };
        }

        return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Unknown tool: ${toolName}` } };
      }

      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${method}` } };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: { isError: true, content: [{ type: 'text', text: sanitizeSecretText(err?.message || String(err)) }] },
      };
    }
  };
}

export function startStdioMcpServer(service = new CustomModelsService()) {
  const handle = createMcpRequestHandler(service);
  let rawBuf = Buffer.alloc(0);
  let framingMode = null;

  const writeResponse = (obj) => {
    if (!obj) return;
    const json = JSON.stringify(obj);
    if (framingMode === 'header') {
      const len = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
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
      const headerSample = rawBuf.subarray(0, Math.min(rawBuf.length, 32)).toString('utf8');
      if (/^Content-Length:/i.test(headerSample)) {
        framingMode = 'header';
        const sepIdx = rawBuf.indexOf('\r\n\r\n');
        const lfSepIdx = sepIdx < 0 ? rawBuf.indexOf('\n\n') : -1;
        const headerEnd = sepIdx >= 0 ? sepIdx : lfSepIdx;
        const sepLen = sepIdx >= 0 ? 4 : 2;
        if (headerEnd < 0) return;
        const headerStr = rawBuf.subarray(0, headerEnd).toString('utf8');
        const m = /Content-Length:\s*(\d+)/i.exec(headerStr);
        if (!m) { rawBuf = rawBuf.subarray(headerEnd + sepLen); continue; }
        const bodyLen = Number(m[1]);
        const totalNeeded = headerEnd + sepLen + bodyLen;
        if (rawBuf.length < totalNeeded) return;
        const bodyStr = rawBuf.subarray(headerEnd + sepLen, totalNeeded).toString('utf8');
        rawBuf = rawBuf.subarray(totalNeeded);
        dispatchParsed(bodyStr);
      } else {
        if (!framingMode) framingMode = 'ndjson';
        const nlIdx = rawBuf.indexOf(0x0a);
        if (nlIdx < 0) return;
        const lineStr = rawBuf.subarray(0, nlIdx).toString('utf8').trim();
        rawBuf = rawBuf.subarray(nlIdx + 1);
        if (lineStr) dispatchParsed(lineStr);
      }
    }
  };

  process.stdin.on('data', (chunk) => {
    rawBuf = Buffer.concat([rawBuf, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    drainBuffer();
  });
  process.stdin.on('end', () => process.exit(0));
}

const isDirectEntry = (() => {
  try {
    return process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectEntry) {
  startStdioMcpServer();
}
