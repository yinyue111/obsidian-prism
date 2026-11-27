// Obsidian Prism — Multi-Provider Protocol Adapters (OpenAI, Anthropic, Google Gemini, Ollama)
// Supports Thinking Effort levels (off/low/medium/high/xhigh), streaming, and multi-turn tool calling.

import crypto from 'node:crypto';
import { verifyOutboundUrlSafety } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  normalizeBaseUrl,
  normalizeReasoningEffort,
  MAX_CHAT_MESSAGES,
  MAX_CHAT_CONTENT_LEN,
} from './providers-catalog.mjs';

const DEFAULT_FETCH_TIMEOUT_MS = 20000;
const DEFAULT_CHAT_TIMEOUT_MS = 180000;

const ANTHROPIC_THINK_BUDGETS = { low: 2048, medium: 8192, high: 16384, xhigh: 31999 };
const GEMINI_THINK_BUDGETS = { off: 0, low: 2048, medium: 8192, high: 16384, xhigh: 24576 };

function createTimeoutController(timeoutMs, externalSignal = null) {
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  const onExternalAbort = () => ac.abort(externalSignal?.reason || new Error('Cancelled'));
  if (externalSignal) {
    if (externalSignal.aborted) onExternalAbort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  return {
    signal: ac.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        try { externalSignal.removeEventListener('abort', onExternalAbort); } catch {}
      }
    },
  };
}

function buildAuthHeaders(protocol, apiKey) {
  const headers = { Accept: 'application/json' };
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (protocol === 'anthropic-messages') {
    headers['anthropic-version'] = '2023-06-01';
    if (key) headers['x-api-key'] = key;
  } else if (protocol === 'google-gemini') {
    if (key) headers['x-goog-api-key'] = key;
  } else if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

async function readErrorSnippet(res) {
  try {
    const raw = await res.text();
    const clean = sanitizeSecretText(String(raw || '').trim());
    try {
      const parsed = JSON.parse(clean);
      const msg =
        parsed?.error?.message ||
        parsed?.message ||
        (typeof parsed?.error === 'string' ? parsed.error : '');
      if (msg) return sanitizeSecretText(String(msg)).slice(0, 320);
    } catch {}
    return clean.slice(0, 320) || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

function safeParseJsonArgs(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  const s = String(raw || '').trim();
  if (!s) return {};
  try {
    const parsed = JSON.parse(s);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function sanitizeMessages(messages, systemPrompt = '') {
  const sys = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';
  const list = Array.isArray(messages) ? messages.slice(-MAX_CHAT_MESSAGES) : [];
  const normalized = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const roleRaw = String(item.role || '').trim().toLowerCase();
    if (roleRaw === 'tool') {
      normalized.push({
        role: 'tool',
        toolCallId: String(item.toolCallId || item.tool_call_id || ''),
        toolName: String(item.toolName || item.name || ''),
        content: String(item.content ?? '').slice(0, MAX_CHAT_CONTENT_LEN),
      });
      continue;
    }
    if (roleRaw !== 'user' && roleRaw !== 'assistant' && roleRaw !== 'system') continue;
    const content = String(item.content ?? '').slice(0, MAX_CHAT_CONTENT_LEN);
    const toolCalls = Array.isArray(item.toolCalls) ? item.toolCalls : null;
    if (!content.trim() && (!toolCalls || toolCalls.length === 0)) continue;
    const entry = { role: roleRaw, content };
    if (toolCalls && toolCalls.length > 0) entry.toolCalls = toolCalls;
    normalized.push(entry);
  }
  if (normalized.length === 0) {
    throw new Error('At least one non-empty message is required');
  }
  return { system: sys, messages: normalized };
}

export function createThinkTagStreamSplitter(onDelta) {
  let buffer = '';
  let inThink = false;

  const flushSafePrefix = (forceAll = false) => {
    while (buffer.length > 0) {
      const tag = inThink ? '</think>' : '<think>';
      const idx = buffer.indexOf(tag);
      if (idx >= 0) {
        const before = buffer.slice(0, idx);
        if (before) onDelta(inThink ? { reasoningDelta: before } : { contentDelta: before });
        buffer = buffer.slice(idx + tag.length);
        inThink = !inThink;
        continue;
      }
      if (forceAll) {
        onDelta(inThink ? { reasoningDelta: buffer } : { contentDelta: buffer });
        buffer = '';
        break;
      }
      let keep = 0;
      for (let len = Math.min(buffer.length, tag.length - 1); len >= 1; len--) {
        if (tag.startsWith(buffer.slice(-len))) {
          keep = len;
          break;
        }
      }
      const emitPart = keep > 0 ? buffer.slice(0, buffer.length - keep) : buffer;
      if (emitPart) onDelta(inThink ? { reasoningDelta: emitPart } : { contentDelta: emitPart });
      buffer = keep > 0 ? buffer.slice(buffer.length - keep) : '';
      break;
    }
  };

  return {
    push(chunk) {
      if (!chunk) return;
      buffer += chunk;
      flushSafePrefix(false);
    },
    end() {
      flushSafePrefix(true);
    },
  };
}

async function consumeLineStream(body, onLine) {
  if (!body || typeof body.getReader !== 'function') return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      rest += decoder.decode(value, { stream: true });
      let nl = rest.indexOf('\n');
      while (nl >= 0) {
        const line = rest.slice(0, nl).replace(/\r$/, '');
        rest = rest.slice(nl + 1);
        await onLine(line);
        nl = rest.indexOf('\n');
      }
    }
    rest += decoder.decode();
    if (rest.trim()) await onLine(rest.replace(/\r$/, ''));
  } finally {
    try { reader.releaseLock(); } catch {}
  }
}

function buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, tools, effort) {
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const normEffort = effort ? normalizeReasoningEffort(effort, 'off') : null;

  if (protocol === 'anthropic-messages') {
    const chatMsgs = [];
    const sysParts = system ? [system] : [];
    for (const m of messages) {
      if (m.role === 'system') {
        sysParts.push(m.content);
      } else if (m.role === 'assistant' && m.toolCalls?.length) {
        const blocks = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const tc of m.toolCalls) {
          blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} });
        }
        chatMsgs.push({ role: 'assistant', content: blocks });
      } else if (m.role === 'tool') {
        const trBlock = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content || '' };
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === 'user' && Array.isArray(prev.content)) prev.content.push(trBlock);
        else chatMsgs.push({ role: 'user', content: [trBlock] });
      } else {
        chatMsgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
      }
    }
    if (chatMsgs.length === 0) chatMsgs.push({ role: 'user', content: sysParts.join('\n') || 'Hello' });
    const thinkBudget = normEffort && normEffort !== 'off' ? ANTHROPIC_THINK_BUDGETS[normEffort] : 0;
    const effectiveMaxTokens = thinkBudget > 0 ? Math.max(maxTokens, thinkBudget + 4096) : maxTokens;
    const bodyObj = { model: modelId, max_tokens: effectiveMaxTokens, messages: chatMsgs, stream: true };
    if (thinkBudget > 0) bodyObj.thinking = { type: 'enabled', budget_tokens: thinkBudget };
    if (sysParts.length > 0) bodyObj.system = sysParts.join('\n\n');
    if (hasTools) {
      bodyObj.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
    }
    return { endpoint: `${baseUrl}/messages`, bodyObj };
  }

  if (protocol === 'google-gemini') {
    const cleanModel = encodeURIComponent(modelId.replace(/^models\//, ''));
    const contents = [];
    const sysParts = system ? [system] : [];
    for (const m of messages) {
      if (m.role === 'system') sysParts.push(m.content);
      else if (m.role === 'assistant' && m.toolCalls?.length) {
        const parts = [];
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls) parts.push({ functionCall: { name: tc.name, args: tc.args || {} } });
        contents.push({ role: 'model', parts });
      } else if (m.role === 'tool') {
        const frPart = { functionResponse: { name: m.toolName || 'tool', response: { result: m.content || '' } } };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === 'user' && Array.isArray(prev.parts) && prev.parts[0]?.functionResponse) {
          prev.parts.push(frPart);
        } else {
          contents.push({ role: 'user', parts: [frPart] });
        }
      } else {
        contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
      }
    }
    const generationConfig = { maxOutputTokens: maxTokens };
    if (normEffort && GEMINI_THINK_BUDGETS[normEffort] !== undefined) {
      generationConfig.thinkingConfig = { thinkingBudget: GEMINI_THINK_BUDGETS[normEffort] };
    }
    const bodyObj = { contents, generationConfig };
    if (sysParts.length > 0) bodyObj.systemInstruction = { parts: [{ text: sysParts.join('\n\n') }] };
    if (hasTools) {
      bodyObj.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }];
    }
    return { endpoint: `${baseUrl}/models/${cleanModel}:streamGenerateContent?alt=sse`, bodyObj };
  }

  if (protocol === 'ollama') {
    const ollamaMsgs = [];
    if (system) ollamaMsgs.push({ role: 'system', content: system });
    for (const m of messages) {
      if (m.role === 'assistant' && m.toolCalls?.length) {
        ollamaMsgs.push({
          role: 'assistant',
          content: m.content || '',
          tool_calls: m.toolCalls.map((tc) => ({ function: { name: tc.name, arguments: tc.args || {} } })),
        });
      } else if (m.role === 'tool') {
        ollamaMsgs.push({ role: 'tool', content: m.content || '', name: m.toolName || '' });
      } else {
        ollamaMsgs.push({ role: m.role, content: m.content });
      }
    }
    const bodyObj = { model: modelId, messages: ollamaMsgs, stream: true, options: { num_predict: maxTokens } };
    if (normEffort) bodyObj.think = normEffort !== 'off';
    if (hasTools) {
      bodyObj.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    }
    return { endpoint: `${baseUrl}/api/chat`, bodyObj };
  }

  // Default: openai-completions (OpenAI, Codex, DeepSeek, NewAPI/OneAPI Claude/Gemini relays)
  const oaiMsgs = [];
  if (system) oaiMsgs.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'assistant' && m.toolCalls?.length) {
      oaiMsgs.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
        })),
      });
    } else if (m.role === 'tool') {
      oaiMsgs.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content || '' });
    } else {
      oaiMsgs.push({ role: m.role, content: m.content });
    }
  }
  const bodyObj = { model: modelId, messages: oaiMsgs, max_tokens: maxTokens, stream: true };
  if (normEffort && normEffort !== 'off') {
    const supportsXhigh = /\b(gpt-[56]|codex|o[34])\b/i.test(modelId);
    bodyObj.reasoning_effort = normEffort === 'xhigh' && !supportsXhigh ? 'high' : normEffort;
  }
  if (hasTools) {
    bodyObj.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
  }
  return { endpoint: `${baseUrl}/chat/completions`, bodyObj };
}

export async function fetchProviderModels(entry, opts = {}) {
  const protocol = entry.protocol || 'openai-completions';
  const baseUrl = normalizeBaseUrl(entry.baseUrl, protocol);
  const endpoint = protocol === 'ollama' ? `${baseUrl}/api/tags` : `${baseUrl}/models`;

  await verifyOutboundUrlSafety(endpoint, { dnsLookup: opts.dnsLookup, skipDnsLookup: Boolean(opts.skipDnsLookup) });
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const tc = createTimeoutController(opts.timeoutMs || DEFAULT_FETCH_TIMEOUT_MS, opts.signal);
  const t0 = Date.now();
  try {
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: buildAuthHeaders(protocol, entry.apiKey),
      redirect: 'error',
      signal: tc.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await readErrorSnippet(res)}`);
    const json = await res.json();
    const rawIds = [];
    if (protocol === 'ollama' && Array.isArray(json?.models)) {
      for (const m of json.models) {
        const id = String(m?.model || m?.name || '').trim();
        if (id) rawIds.push(id);
      }
    } else if (protocol === 'google-gemini' && Array.isArray(json?.models)) {
      for (const m of json.models) {
        const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : null;
        if (methods && !methods.includes('generateContent')) continue;
        const id = String(m?.name || '').trim().replace(/^models\//, '');
        if (id) rawIds.push(id);
      }
    } else {
      const arr = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : Array.isArray(json) ? json : [];
      for (const m of arr) {
        const id = typeof m === 'string' ? m.trim() : String(m?.id || m?.name || '').trim();
        if (id) rawIds.push(id);
      }
    }
    const models = [...new Set(rawIds)].sort((a, b) => a.localeCompare(b));
    return { ok: true, models, count: models.length, latencyMs: Math.max(1, Date.now() - t0) };
  } finally {
    tc.cleanup();
  }
}

export async function streamProviderChat(entry, rawMessages, opts = {}) {
  const protocol = entry.protocol || 'openai-completions';
  const baseUrl = normalizeBaseUrl(entry.baseUrl, protocol);
  const modelId = String(entry.modelId || '').trim();
  if (!modelId) throw new Error('Model ID is required');

  const { system, messages } = sanitizeMessages(rawMessages, opts.systemPrompt ?? entry.systemPrompt ?? '');
  const maxTokens = Number(opts.maxOutputTokens ?? entry.maxOutputTokens ?? 32000) || 32000;
  const requestedEffort = opts.reasoningEffort !== undefined ? opts.reasoningEffort : entry.reasoningEffort;

  const firstBuild = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, requestedEffort);
  await verifyOutboundUrlSafety(firstBuild.endpoint, { dnsLookup: opts.dnsLookup, skipDnsLookup: Boolean(opts.skipDnsLookup) });

  const headers = {
    ...buildAuthHeaders(protocol, entry.apiKey),
    'Content-Type': 'application/json',
    Accept: protocol === 'ollama' ? 'application/x-ndjson' : 'text/event-stream',
  };

  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const tc = createTimeoutController(opts.timeoutMs || DEFAULT_CHAT_TIMEOUT_MS, opts.signal);
  const t0 = Date.now();
  let fullContent = '';
  let fullReasoning = '';
  const toolCallAccum = new Map();

  const pushToolCallPart = (idxKey, { id = '', name = '', argsChunk = '', argsObj = null }) => {
    let slot = toolCallAccum.get(idxKey);
    if (!slot) {
      slot = { id: '', name: '', rawArgs: '', argsObj: null };
      toolCallAccum.set(idxKey, slot);
    }
    if (id) slot.id = String(id);
    if (name) slot.name += String(name);
    if (argsChunk) slot.rawArgs += String(argsChunk);
    if (argsObj && typeof argsObj === 'object') slot.argsObj = argsObj;
  };

  const emitDelta = ({ contentDelta = '', reasoningDelta = '' }) => {
    if (!contentDelta && !reasoningDelta) return;
    if (contentDelta) fullContent += contentDelta;
    if (reasoningDelta) fullReasoning += reasoningDelta;
    if (typeof opts.onChunk === 'function') {
      opts.onChunk({ contentDelta, reasoningDelta, content: fullContent, reasoning: fullReasoning });
    }
  };
  const splitter = createThinkTagStreamSplitter(emitDelta);

  try {
    let activeBody = firstBuild.bodyObj;
    let res = await fetchImpl(firstBuild.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(activeBody),
      redirect: 'error',
      signal: tc.signal,
    });

    // Transparent downgrade fallback if upstream model/gateway rejects thinking/reasoning_effort parameter
    if (!res.ok && res.status === 400 && requestedEffort && requestedEffort !== 'off') {
      const errTxt = await readErrorSnippet(res);
      if (/reasoning_effort|thinking|budget_tokens|thinkingConfig|unrecognized|unsupported|invalid.*param|extra_forbidden/i.test(errTxt)) {
        const retryEffort = activeBody.reasoning_effort === 'xhigh' ? 'high' : null;
        const retryBuild = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, retryEffort);
        res = await fetchImpl(retryBuild.endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(retryBuild.bodyObj),
          redirect: 'error',
          signal: tc.signal,
        });
        if (!res.ok && retryEffort === 'high' && res.status === 400) {
          const fallbackPlain = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, null);
          res = await fetchImpl(fallbackPlain.endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify(fallbackPlain.bodyObj),
            redirect: 'error',
            signal: tc.signal,
          });
        }
      } else {
        throw new Error(`HTTP ${res.status}: ${errTxt}`);
      }
    }

    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await readErrorSnippet(res)}`);

    const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
    const isJsonNonStream = contentType.includes('application/json') && protocol !== 'ollama';

    if (isJsonNonStream) {
      const json = await res.json();
      if (protocol === 'anthropic-messages' && Array.isArray(json?.content)) {
        json.content.forEach((blk, idx) => {
          if (blk?.type === 'thinking' && blk.thinking) emitDelta({ reasoningDelta: String(blk.thinking) });
          else if (blk?.type === 'text' && blk.text) emitDelta({ contentDelta: String(blk.text) });
          else if (blk?.type === 'tool_use' && blk.name) {
            pushToolCallPart(`ant-${idx}`, { id: blk.id, name: blk.name, argsObj: blk.input || {} });
          }
        });
      } else if (protocol === 'google-gemini') {
        const parts = json?.candidates?.[0]?.content?.parts || [];
        parts.forEach((p, idx) => {
          if (p?.thought && p.text) emitDelta({ reasoningDelta: String(p.text) });
          else if (p?.text) emitDelta({ contentDelta: String(p.text) });
          if (p?.functionCall?.name) {
            pushToolCallPart(`gem-${idx}`, { name: p.functionCall.name, argsObj: p.functionCall.args || {} });
          }
        });
      } else {
        const choice = json?.choices?.[0]?.message || {};
        if (choice.reasoning_content || choice.reasoning) {
          emitDelta({ reasoningDelta: String(choice.reasoning_content || choice.reasoning) });
        }
        if (choice.content) splitter.push(String(choice.content));
        if (Array.isArray(choice.tool_calls)) {
          choice.tool_calls.forEach((tcItem, idx) => {
            pushToolCallPart(`oai-${idx}`, {
              id: tcItem?.id,
              name: tcItem?.function?.name,
              argsChunk: tcItem?.function?.arguments,
            });
          });
        }
      }
      splitter.end();
    } else if (protocol === 'ollama') {
      let olIdx = 0;
      await consumeLineStream(res.body, (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let obj;
        try { obj = JSON.parse(trimmed); } catch { return; }
        if (obj?.error) throw new Error(sanitizeSecretText(String(obj.error)));
        const msg = obj?.message || {};
        if (msg.thinking) emitDelta({ reasoningDelta: String(msg.thinking) });
        if (msg.content) splitter.push(String(msg.content));
        if (Array.isArray(msg.tool_calls)) {
          for (const tcItem of msg.tool_calls) {
            pushToolCallPart(`ol-${olIdx++}`, {
              name: tcItem?.function?.name,
              argsObj: safeParseJsonArgs(tcItem?.function?.arguments),
            });
          }
        }
      });
      splitter.end();
    } else {
      let gemCallCounter = 0;
      await consumeLineStream(res.body, (line) => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) return;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') return;
        let obj;
        try { obj = JSON.parse(dataStr); } catch { return; }
        if (obj?.error) {
          const msg = obj.error?.message || (typeof obj.error === 'string' ? obj.error : 'Stream error');
          throw new Error(sanitizeSecretText(String(msg)));
        }
        if (protocol === 'anthropic-messages') {
          if (obj?.type === 'content_block_start' && obj.content_block?.type === 'tool_use') {
            const cb = obj.content_block;
            const hasInitInput = cb.input && typeof cb.input === 'object' && Object.keys(cb.input).length > 0;
            pushToolCallPart(`ant-${obj.index ?? 0}`, {
              id: cb.id,
              name: cb.name,
              argsObj: hasInitInput ? cb.input : null,
            });
          } else if (obj?.type === 'content_block_delta') {
            const delta = obj.delta;
            if (delta?.type === 'thinking_delta' && delta.thinking) {
              emitDelta({ reasoningDelta: String(delta.thinking) });
            } else if (delta?.type === 'text_delta' && delta.text) {
              emitDelta({ contentDelta: String(delta.text) });
            } else if (delta?.type === 'input_json_delta' && delta.partial_json) {
              pushToolCallPart(`ant-${obj.index ?? 0}`, { argsChunk: delta.partial_json });
            }
          }
        } else if (protocol === 'google-gemini') {
          const parts = obj?.candidates?.[0]?.content?.parts || [];
          for (const p of parts) {
            if (p?.thought && p.text) emitDelta({ reasoningDelta: String(p.text) });
            else if (p?.text) emitDelta({ contentDelta: String(p.text) });
            if (p?.functionCall?.name) {
              pushToolCallPart(`gem-${gemCallCounter++}`, {
                name: p.functionCall.name,
                argsObj: p.functionCall.args || {},
              });
            }
          }
        } else {
          const delta = obj?.choices?.[0]?.delta || obj?.choices?.[0]?.message || {};
          const rDelta = delta.reasoning_content || delta.reasoning || '';
          if (rDelta) emitDelta({ reasoningDelta: String(rDelta) });
          if (typeof delta.content === 'string' && delta.content) splitter.push(delta.content);
          if (Array.isArray(delta.tool_calls)) {
            for (const tcItem of delta.tool_calls) {
              const key = `oai-${tcItem.index ?? 0}`;
              pushToolCallPart(key, {
                id: tcItem.id || '',
                name: tcItem.function?.name || '',
                argsChunk: tcItem.function?.arguments || '',
              });
            }
          }
        }
      });
      splitter.end();
    }

    const toolCalls = [];
    for (const slot of toolCallAccum.values()) {
      const name = slot.name.trim();
      if (!name) continue;
      toolCalls.push({
        id: slot.id || `call_${crypto.randomBytes(6).toString('hex')}`,
        name,
        args: slot.argsObj || safeParseJsonArgs(slot.rawArgs),
      });
    }

    return {
      ok: true,
      content: fullContent,
      reasoning: fullReasoning,
      toolCalls,
      latencyMs: Math.max(1, Date.now() - t0),
      modelId,
      protocol,
    };
  } finally {
    tc.cleanup();
  }
}
