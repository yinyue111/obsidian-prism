// Obsidian Prism — Multi-Provider Protocol Adapters (OpenAI, Anthropic, Google Gemini, Ollama)
// Supports 5-level Thinking Effort, Anthropic/Gemini thinking signatures, OpenAI max_completion_tokens,
// multimodal vision attachments (images), and multi-turn tool calling with SSRF protection.

import crypto from 'node:crypto';
import { verifyOutboundUrlSafety } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  normalizeBaseUrl,
  MAX_CHAT_MESSAGES,
  MAX_CHAT_CONTENT_LEN,
} from './providers-catalog.mjs';
import {
  buildProtocolPayload,
  extractChunkUsage,
  mergeStreamUsage,
} from './protocol-payloads.mjs';

const DEFAULT_FETCH_TIMEOUT_MS = 20000;
const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 90000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 45000;
const DEFAULT_MAX_TOTAL_TIMEOUT_MS = 900000;
const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_IMAGE_BASE64_LEN = 3600000; // ~2.6 MB binary
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function createTimeoutController(timeoutMs, externalSignal = null) {
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ac.abort(new Error(`Request timed out after ${timeoutMs}ms`)); }, timeoutMs);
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
      if (externalSignal) { try { externalSignal.removeEventListener('abort', onExternalAbort); } catch {} }
    },
  };
}

export function createStreamWatchdog({
  firstByteTimeoutMs = DEFAULT_FIRST_BYTE_TIMEOUT_MS,
  idleTimeoutMs = DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  maxTotalTimeoutMs = DEFAULT_MAX_TOTAL_TIMEOUT_MS,
  externalSignal = null,
} = {}) {
  const ac = new AbortController();
  let timedOut = false, phase = 'ttft', idleTimer = null;
  const armIdle = (ms, stageLabel) => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { timedOut = true; ac.abort(new Error(`Stream ${stageLabel} timed out after ${ms}ms without data`)); }, ms);
    if (typeof idleTimer.unref === 'function') idleTimer.unref();
  };
  armIdle(firstByteTimeoutMs, 'first-byte');
  const totalTimer = setTimeout(() => { timedOut = true; ac.abort(new Error(`Stream exceeded max wall time (${maxTotalTimeoutMs}ms)`)); }, maxTotalTimeoutMs);
  if (typeof totalTimer.unref === 'function') totalTimer.unref();
  const onExternalAbort = () => ac.abort(externalSignal?.reason || new Error('Cancelled'));
  if (externalSignal) {
    if (externalSignal.aborted) onExternalAbort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  return {
    signal: ac.signal,
    touchData: () => { phase = 'streaming'; if (!ac.signal.aborted) armIdle(idleTimeoutMs, 'idle-chunk'); },
    isTimedOut: () => timedOut,
    getPhase: () => phase,
    cleanup: () => {
      if (idleTimer) clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      if (externalSignal) { try { externalSignal.removeEventListener('abort', onExternalAbort); } catch {} }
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
      const msg = parsed?.error?.message || parsed?.message || (typeof parsed?.error === 'string' ? parsed.error : '');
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
  } catch { return {}; }
}

function normalizeImagesArray(rawImages) {
  if (!Array.isArray(rawImages) || rawImages.length === 0) return null;
  const out = [];
  for (const img of rawImages.slice(0, MAX_IMAGES_PER_MESSAGE)) {
    if (!img || typeof img !== 'object') continue;
    let mimeType = String(img.mimeType || 'image/png').trim().toLowerCase();
    let data = String(img.data || img.base64 || '').trim();
    const dataUrlMatch = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(data);
    if (dataUrlMatch) {
      mimeType = dataUrlMatch[1].toLowerCase();
      data = dataUrlMatch[2].trim();
    }
    if (!ALLOWED_IMAGE_MIMES.has(mimeType) || !data || data.length > MAX_IMAGE_BASE64_LEN) continue;
    out.push({ mimeType, data });
  }
  return out.length > 0 ? out : null;
}

export function sanitizeMessages(messages, systemPrompt = '') {
  const sys = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';
  const rawList = Array.isArray(messages) ? messages : [];
  let list = rawList;
  if (rawList.length > MAX_CHAT_MESSAGES) {
    const sysHead = [];
    let firstUser = null;
    for (const m of rawList) {
      if (!m || typeof m !== 'object') continue;
      const r = String(m.role || '').trim().toLowerCase();
      if (r === 'system') sysHead.push(m);
      else if (r === 'user' && !firstUser) { firstUser = m; break; }
    }
    let tailStart = Math.max(0, rawList.length - MAX_CHAT_MESSAGES + sysHead.length + (firstUser ? 1 : 0));
    while (tailStart < rawList.length) {
      const r = String(rawList[tailStart]?.role || '').trim().toLowerCase();
      if (r === 'tool' || (!firstUser && r === 'assistant')) tailStart += 1;
      else break;
    }
    const tail = rawList.slice(tailStart);
    list = [
      ...sysHead.filter((m) => !tail.includes(m)),
      ...(firstUser && !tail.includes(firstUser) ? [firstUser] : []),
      ...tail,
    ];
  }
  const normalized = [];
  const validToolIds = new Set();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const roleRaw = String(item.role || '').trim().toLowerCase();
    if (roleRaw === 'tool') {
      const tcId = String(item.toolCallId || item.tool_call_id || '');
      if (tcId && !validToolIds.has(tcId)) continue;
      normalized.push({
        role: 'tool',
        toolCallId: tcId,
        toolName: String(item.toolName || item.name || ''),
        content: String(item.content ?? '').slice(0, MAX_CHAT_CONTENT_LEN),
      });
      continue;
    }
    if (roleRaw !== 'user' && roleRaw !== 'assistant' && roleRaw !== 'system') continue;
    const content = String(item.content ?? '').slice(0, MAX_CHAT_CONTENT_LEN);
    const toolCalls = Array.isArray(item.toolCalls) ? item.toolCalls : null;
    const thinkingBlocks = Array.isArray(item.thinkingBlocks) ? item.thinkingBlocks : null;
    const images = roleRaw === 'user' ? normalizeImagesArray(item.images) : null;
    if (!content.trim() && (!toolCalls || toolCalls.length === 0) && !images) continue;
    const entry = { role: roleRaw, content };
    if (toolCalls && toolCalls.length > 0) {
      entry.toolCalls = toolCalls;
      for (const tc of toolCalls) { if (tc?.id) validToolIds.add(String(tc.id)); }
    }
    if (thinkingBlocks && thinkingBlocks.length > 0) entry.thinkingBlocks = thinkingBlocks;
    if (images) entry.images = images;
    normalized.push(entry);
  }
  while (normalized.length > 0 && normalized[0].role !== 'user' && normalized[0].role !== 'system') {
    if (normalized[0].role === 'assistant' && normalized[0].toolCalls) {
      const dropIds = new Set(normalized[0].toolCalls.map((tc) => String(tc?.id || '')).filter(Boolean));
      normalized.shift();
      while (normalized.length > 0 && normalized[0].role === 'tool' && dropIds.has(normalized[0].toolCallId)) {
        normalized.shift();
      }
      continue;
    }
    normalized.shift();
  }
  if (normalized.length === 0) throw new Error('At least one non-empty message is required');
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
        if (tag.startsWith(buffer.slice(-len))) { keep = len; break; }
      }
      const emitPart = keep > 0 ? buffer.slice(0, buffer.length - keep) : buffer;
      if (emitPart) onDelta(inThink ? { reasoningDelta: emitPart } : { contentDelta: emitPart });
      buffer = keep > 0 ? buffer.slice(buffer.length - keep) : '';
      break;
    }
  };

  return {
    push(chunk) { if (chunk) { buffer += chunk; flushSafePrefix(false); } },
    end() { flushSafePrefix(true); },
  };
}

const STOP_STREAM = Symbol('stop_stream');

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
        if ((await onLine(line)) === STOP_STREAM) {
          try { await reader.cancel(); } catch {}
          return;
        }
        nl = rest.indexOf('\n');
      }
    }
    rest += decoder.decode();
    if (rest.trim()) await onLine(rest.replace(/\r$/, ''));
  } finally {
    try { reader.releaseLock(); } catch {}
  }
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
      for (const m of json.models) { const id = String(m?.model || m?.name || '').trim(); if (id) rawIds.push(id); }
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

  const firstBuild = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, requestedEffort, {
    toolChoice: opts.toolChoice,
  });
  await verifyOutboundUrlSafety(firstBuild.endpoint, { dnsLookup: opts.dnsLookup, skipDnsLookup: Boolean(opts.skipDnsLookup) });

  const headers = {
    ...buildAuthHeaders(protocol, entry.apiKey),
    'Content-Type': 'application/json',
    Accept: protocol === 'ollama' ? 'application/x-ndjson' : 'text/event-stream',
  };

  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const explicitTimeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 0;
  const tc = createStreamWatchdog({
    firstByteTimeoutMs: explicitTimeoutMs || Number(opts.firstByteTimeoutMs) || DEFAULT_FIRST_BYTE_TIMEOUT_MS,
    idleTimeoutMs: explicitTimeoutMs
      ? Math.min(explicitTimeoutMs, DEFAULT_STREAM_IDLE_TIMEOUT_MS)
      : Number(opts.idleTimeoutMs) || DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    maxTotalTimeoutMs: explicitTimeoutMs || Number(opts.maxTotalTimeoutMs) || DEFAULT_MAX_TOTAL_TIMEOUT_MS,
    externalSignal: opts.signal,
  });
  const t0 = Date.now();
  let fullContent = '';
  let fullReasoning = '';
  let sawTerminal = false;
  let finishReason = '';
  let streamUsage = null;
  const toolCallAccum = new Map();
  const thinkingBlockAccum = new Map();

  const pushToolCallPart = (idxKey, { id = '', name = '', argsChunk = '', argsObj = null, thoughtSignature = '' }) => {
    let slot = toolCallAccum.get(idxKey);
    if (!slot) {
      slot = { id: '', name: '', rawArgs: '', argsObj: null, thoughtSignature: '' };
      toolCallAccum.set(idxKey, slot);
    }
    if (id) {
      const nextId = String(id);
      if (!slot.id || (slot.id.startsWith('fc_') && nextId.startsWith('call_'))) {
        slot.id = nextId;
      }
    }
    if (name) slot.name += String(name);
    if (argsChunk) slot.rawArgs += String(argsChunk);
    if (argsObj && typeof argsObj === 'object') slot.argsObj = argsObj;
    if (thoughtSignature) slot.thoughtSignature = String(thoughtSignature);
  };

  const pushThinkingBlockPart = (idxKey, { type = 'thinking', thinking = '', signature = '', data = '' }) => {
    let blk = thinkingBlockAccum.get(idxKey);
    if (!blk) {
      blk = { type, thinking: '', signature: '', data: '' };
      thinkingBlockAccum.set(idxKey, blk);
    }
    if (thinking) blk.thinking += String(thinking);
    if (signature) blk.signature += String(signature);
    if (data) blk.data += String(data);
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
    let curEffort = requestedEffort;
    let useMaxComp = firstBuild.bodyObj.max_completion_tokens !== undefined;
    let omitToolChoice = false;
    let omitStreamOptions = false;
    let activeBody = firstBuild.bodyObj;
    let res = await fetchImpl(firstBuild.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(activeBody),
      redirect: 'error',
      signal: tc.signal,
    });

    // Adaptive HTTP 400 fallback: handles stream_options, max_tokens<->max_completion_tokens swap, tool_choice fallback & max->xhigh->high->off downgrade
    for (let retry = 0; !res.ok && res.status === 400 && retry < 5; retry++) {
      const errTxt = await readErrorSnippet(res);
      let changed = false;
      if (protocol === 'openai-completions' && !omitStreamOptions && /stream_options|include_usage/i.test(errTxt)) {
        omitStreamOptions = true;
        changed = true;
      }
      if (protocol === 'openai-completions' && /max_tokens|max_completion_tokens/i.test(errTxt)) {
        useMaxComp = !useMaxComp;
        changed = true;
      }
      if (!omitToolChoice && opts.toolChoice === 'none' && /tool_choice|toolConfig|functionCallingConfig|tools/i.test(errTxt)) {
        omitToolChoice = true;
        changed = true;
      }
      if (
        (!/stream_options|include_usage/i.test(errTxt) || /reasoning_effort|thinking|effort/i.test(errTxt)) &&
        /reasoning_effort|thinking|budget_tokens|thinkingConfig|effort|unrecognized|unsupported|invalid.*param|extra_forbidden/i.test(errTxt) &&
        curEffort &&
        curEffort !== 'off'
      ) {
        curEffort = curEffort === 'max' ? 'xhigh' : curEffort === 'xhigh' ? 'high' : null;
        changed = true;
      }
      if (!changed) throw new Error(`HTTP ${res.status}: ${errTxt}`);
      const rebuilt = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, curEffort, {
        useMaxCompletionTokens: useMaxComp,
        toolChoice: opts.toolChoice,
        omitToolChoice,
        omitStreamOptions,
      });
      activeBody = rebuilt.bodyObj;
      res = await fetchImpl(rebuilt.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(activeBody),
        redirect: 'error',
        signal: tc.signal,
      });
    }

    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await readErrorSnippet(res)}`);
    tc.touchData();

    const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
    const isJsonNonStream = contentType.includes('application/json') && protocol !== 'ollama';

    if (isJsonNonStream) {
      const json = await res.json();
      tc.touchData();
      sawTerminal = true;
      streamUsage = mergeStreamUsage(streamUsage, extractChunkUsage(protocol, json));
      finishReason = String(
        json?.stop_reason || json?.candidates?.[0]?.finishReason || json?.choices?.[0]?.finish_reason || ''
      );
      if (protocol === 'anthropic-messages' && Array.isArray(json?.content)) {
        json.content.forEach((blk, idx) => {
          if (blk?.type === 'thinking' && blk.thinking) {
            emitDelta({ reasoningDelta: String(blk.thinking) });
            pushThinkingBlockPart(`ant-th-${idx}`, { type: 'thinking', thinking: blk.thinking, signature: blk.signature || '' });
          } else if (blk?.type === 'redacted_thinking' && blk.data) {
            pushThinkingBlockPart(`ant-th-${idx}`, { type: 'redacted_thinking', data: blk.data });
          } else if (blk?.type === 'text' && blk.text) {
            emitDelta({ contentDelta: String(blk.text) });
          } else if (blk?.type === 'tool_use' && blk.name) {
            pushToolCallPart(`ant-${idx}`, { id: blk.id, name: blk.name, argsObj: blk.input || {} });
          }
        });
      } else if (protocol === 'google-gemini') {
        const parts = json?.candidates?.[0]?.content?.parts || [];
        parts.forEach((p, idx) => {
          if (p?.thought && p.text) emitDelta({ reasoningDelta: String(p.text) });
          else if (p?.text) emitDelta({ contentDelta: String(p.text) });
          if (p?.functionCall?.name) {
            pushToolCallPart(`gem-${idx}`, {
              name: p.functionCall.name,
              argsObj: p.functionCall.args || {},
              thoughtSignature: p.thoughtSignature || '',
            });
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
              id: tcItem?.call_id || tcItem?.id,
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
        tc.touchData();
        streamUsage = mergeStreamUsage(streamUsage, extractChunkUsage(protocol, obj));
        if (obj?.error) throw new Error(sanitizeSecretText(String(obj.error)));
        if (obj?.done) {
          sawTerminal = true;
          finishReason = String(obj.done_reason || 'stop');
        }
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
        if (obj?.done) return STOP_STREAM;
      });
      splitter.end();
    } else {
      let gemCallCounter = 0;
      await consumeLineStream(res.body, (line) => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) return;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr) return;
        if (dataStr === '[DONE]') {
          tc.touchData();
          sawTerminal = true;
          return STOP_STREAM;
        }
        let obj;
        try { obj = JSON.parse(dataStr); } catch { return; }
        tc.touchData();
        streamUsage = mergeStreamUsage(streamUsage, extractChunkUsage(protocol, obj));
        if (obj?.error) {
          const msg = obj.error?.message || (typeof obj.error === 'string' ? obj.error : 'Stream error');
          throw new Error(sanitizeSecretText(String(msg)));
        }
        if (protocol === 'anthropic-messages') {
          const bIdx = obj?.index ?? 0;
          if (obj?.type === 'message_stop') {
            sawTerminal = true;
            return STOP_STREAM;
          } else if (obj?.type === 'message_delta' && obj?.delta?.stop_reason) {
            finishReason = String(obj.delta.stop_reason);
            sawTerminal = true;
          } else if (obj?.type === 'content_block_start') {
            const cb = obj.content_block;
            if (cb?.type === 'tool_use') {
              const hasInitInput = cb.input && typeof cb.input === 'object' && Object.keys(cb.input).length > 0;
              pushToolCallPart(`ant-${bIdx}`, { id: cb.id, name: cb.name, argsObj: hasInitInput ? cb.input : null });
            } else if (cb?.type === 'thinking') {
              pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'thinking', thinking: cb.thinking || '', signature: cb.signature || '' });
            } else if (cb?.type === 'redacted_thinking') {
              pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'redacted_thinking', data: cb.data || '' });
            }
          } else if (obj?.type === 'content_block_delta') {
            const delta = obj.delta;
            if (delta?.type === 'thinking_delta' && delta.thinking) {
              emitDelta({ reasoningDelta: String(delta.thinking) });
              pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'thinking', thinking: delta.thinking });
            } else if (delta?.type === 'signature_delta' && delta.signature) {
              pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'thinking', signature: delta.signature });
            } else if (delta?.type === 'text_delta' && delta.text) {
              emitDelta({ contentDelta: String(delta.text) });
            } else if (delta?.type === 'input_json_delta' && delta.partial_json) {
              pushToolCallPart(`ant-${bIdx}`, { argsChunk: delta.partial_json });
            }
          }
        } else if (protocol === 'google-gemini') {
          const gfr = obj?.candidates?.[0]?.finishReason;
          if (gfr) {
            finishReason = String(gfr);
            sawTerminal = true;
          }
          const parts = obj?.candidates?.[0]?.content?.parts || [];
          for (const p of parts) {
            if (p?.thought && p.text) emitDelta({ reasoningDelta: String(p.text) });
            else if (p?.text) emitDelta({ contentDelta: String(p.text) });
            if (p?.functionCall?.name) {
              pushToolCallPart(`gem-${gemCallCounter++}`, {
                name: p.functionCall.name,
                argsObj: p.functionCall.args || {},
                thoughtSignature: p.thoughtSignature || '',
              });
            }
          }
        } else {
          const ofr = obj?.choices?.[0]?.finish_reason;
          if (ofr) {
            finishReason = String(ofr);
            sawTerminal = true;
          }
          const delta = obj?.choices?.[0]?.delta || obj?.choices?.[0]?.message || {};
          const rDelta = delta.reasoning_content || delta.reasoning || '';
          if (rDelta) emitDelta({ reasoningDelta: String(rDelta) });
          if (typeof delta.content === 'string' && delta.content) splitter.push(delta.content);
          if (Array.isArray(delta.tool_calls)) {
            for (const tcItem of delta.tool_calls) {
              const rawIdx = tcItem.index ?? 0;
              const rawId = String(tcItem.call_id || tcItem.id || '');
              const fnName = tcItem.function?.name || '';
              let slotKey = `oai-${rawIdx}`;
              const existing = toolCallAccum.get(slotKey);
              if (existing && existing.name && fnName && existing.id && rawId && existing.id !== rawId && !(existing.id.startsWith('fc_') && rawId.startsWith('call_')) && !(existing.id.startsWith('call_') && rawId.startsWith('fc_'))) {
                slotKey = `oai-${rawIdx}-${rawId}`;
              }
              pushToolCallPart(slotKey, {
                id: rawId,
                name: fnName,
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
      let parsedArgs = slot.argsObj;
      let argsParseError = '';
      if (!parsedArgs) {
        const rawTrim = slot.rawArgs.trim();
        if (!rawTrim) parsedArgs = {};
        else {
          try {
            const p = JSON.parse(rawTrim);
            if (p && typeof p === 'object' && !Array.isArray(p)) parsedArgs = p;
            else argsParseError = 'Tool arguments must be a JSON object';
          } catch (e) {
            argsParseError = `Malformed JSON tool arguments: ${e.message}`;
          }
        }
      }
      const rawCallId = slot.id || `call_${crypto.randomBytes(6).toString('hex')}`;
      const callObj = {
        id: protocol === 'openai-completions' && rawCallId.startsWith('fc_') ? `call_${rawCallId.slice(3)}` : rawCallId,
        name,
        args: parsedArgs || {},
      };
      if (argsParseError) callObj.argsParseError = argsParseError;
      if (slot.thoughtSignature) callObj.thoughtSignature = slot.thoughtSignature;
      toolCalls.push(callObj);
    }

    if (!isJsonNonStream && !sawTerminal && !fullContent.trim() && toolCalls.length === 0) {
      throw new Error(
        fullReasoning
          ? 'Upstream stream disconnected prematurely during thinking before emitting response (incomplete SSE EOF)'
          : 'Upstream stream closed without emitting any response'
      );
    }

    let truncatedByLength = false;
    if (/^(?:length|max_tokens)$/i.test(finishReason) && !fullContent.trim() && fullReasoning.trim() && toolCalls.length === 0) {
      truncatedByLength = true;
      emitDelta({
        contentDelta:
          '[思考预算耗尽 / Thinking Exhausted max_tokens] 本轮输出 Token 配额已被深度思考全部占用，正文在输出前触达上限（完整思考过程已保留在上方）。建议将思考强度调至 High/XHigh，或追问「请基于上述思考直接输出结论」。',
      });
    }

    const thinkingBlocks = [];
    for (const blk of thinkingBlockAccum.values()) {
      if (blk.type === 'redacted_thinking' && blk.data) {
        thinkingBlocks.push({ type: 'redacted_thinking', data: blk.data });
      } else if (blk.type === 'thinking' && blk.thinking && blk.signature) {
        thinkingBlocks.push({ type: 'thinking', thinking: blk.thinking, signature: blk.signature });
      }
    }

    return {
      ok: true,
      content: fullContent,
      reasoning: fullReasoning,
      toolCalls,
      thinkingBlocks,
      finishReason,
      truncated: Boolean((!isJsonNonStream && !sawTerminal) || truncatedByLength),
      latencyMs: Math.max(1, Date.now() - t0),
      usage: streamUsage || undefined,
      modelId,
      protocol,
    };
  } finally {
    tc.cleanup();
  }
}
