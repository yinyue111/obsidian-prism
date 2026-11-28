// Obsidian Prism — Multi-Provider Protocol Adapters (OpenAI, Anthropic, Google Gemini, Ollama)
// Supports 5-level Thinking Effort, Anthropic/Gemini thinking signatures, OpenAI max_completion_tokens,
// multimodal vision attachments (images), and multi-turn tool calling with SSRF protection.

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
const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 90000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 45000;
const DEFAULT_MAX_TOTAL_TIMEOUT_MS = 900000;
const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_IMAGE_BASE64_LEN = 3600000; // ~2.6 MB binary
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const ANTHROPIC_THINK_BUDGETS = { low: 2048, medium: 8192, high: 16384, xhigh: 31999, max: 56000 };
const GEMINI_THINK_BUDGETS = { off: 0, low: 2048, medium: 8192, high: 16384, xhigh: 24576, max: 32768 };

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
    const thinkingBlocks = Array.isArray(item.thinkingBlocks) ? item.thinkingBlocks : null;
    const images = roleRaw === 'user' ? normalizeImagesArray(item.images) : null;
    if (!content.trim() && (!toolCalls || toolCalls.length === 0) && !images) continue;
    const entry = { role: roleRaw, content };
    if (toolCalls && toolCalls.length > 0) entry.toolCalls = toolCalls;
    if (thinkingBlocks && thinkingBlocks.length > 0) entry.thinkingBlocks = thinkingBlocks;
    if (images) entry.images = images;
    normalized.push(entry);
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

function buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, tools, effort, opts = {}) {
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const normEffort = effort ? normalizeReasoningEffort(effort, 'off') : null;

  if (protocol === 'anthropic-messages') {
    const chatMsgs = [];
    const sysParts = system ? [system] : [];
    let hasUnsignedToolTurn = false;
    for (const m of messages) {
      if (m.role === 'system') {
        sysParts.push(m.content);
      } else if (m.role === 'assistant' && m.toolCalls?.length) {
        const blocks = [];
        const signedThinking = (m.thinkingBlocks || []).filter(
          (b) => (b.type === 'thinking' && b.thinking && b.signature) || (b.type === 'redacted_thinking' && b.data)
        );
        if (signedThinking.length > 0) blocks.push(...signedThinking);
        else hasUnsignedToolTurn = true;
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const tc of m.toolCalls) blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} });
        chatMsgs.push({ role: 'assistant', content: blocks });
      } else if (m.role === 'tool') {
        const trBlock = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content || '' };
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === 'user' && Array.isArray(prev.content)) prev.content.push(trBlock);
        else chatMsgs.push({ role: 'user', content: [trBlock] });
      } else if (m.role === 'user' && m.images?.length) {
        const blocks = m.images.map((img) => ({
          type: 'image',
          source: { type: 'base64', media_type: img.mimeType, data: img.data },
        }));
        if (m.content) blocks.push({ type: 'text', text: m.content });
        chatMsgs.push({ role: 'user', content: blocks });
      } else {
        chatMsgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
      }
    }
    if (chatMsgs.length === 0) chatMsgs.push({ role: 'user', content: sysParts.join('\n') || 'Hello' });
    // Anthropic rejects enabling thinking on a tool continuation if an earlier assistant tool_use lacked a signed thinking block
    const thinkBudget = !hasUnsignedToolTurn && normEffort && normEffort !== 'off' ? ANTHROPIC_THINK_BUDGETS[normEffort] : 0;
    const effectiveMaxTokens = thinkBudget > 0 ? Math.max(maxTokens, thinkBudget + 8000) : maxTokens;
    const bodyObj = { model: modelId, max_tokens: effectiveMaxTokens, messages: chatMsgs, stream: true };
    if (thinkBudget > 0) bodyObj.thinking = { type: 'enabled', budget_tokens: thinkBudget };
    const sysJoined = sysParts.join('\n\n');
    if (sysJoined) {
      bodyObj.system =
        sysJoined.length >= 1024
          ? [{ type: 'text', text: sysJoined, cache_control: { type: 'ephemeral' } }]
          : sysJoined;
    }
    if (hasTools) {
      const enableToolCache = sysJoined.length >= 1024 || tools.length >= 4;
      bodyObj.tools = tools.map((t, idx) => {
        const item = { name: t.name, description: t.description, input_schema: t.parameters };
        if (enableToolCache && idx === tools.length - 1) item.cache_control = { type: 'ephemeral' };
        return item;
      });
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
        for (const tc of m.toolCalls) {
          const fcPart = { functionCall: { name: tc.name, args: tc.args || {} } };
          if (tc.thoughtSignature) fcPart.thoughtSignature = tc.thoughtSignature;
          parts.push(fcPart);
        }
        contents.push({ role: 'model', parts });
      } else if (m.role === 'tool') {
        const frPart = { functionResponse: { name: m.toolName || 'tool', response: { result: m.content || '' } } };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === 'user' && Array.isArray(prev.parts) && prev.parts[0]?.functionResponse) prev.parts.push(frPart);
        else contents.push({ role: 'user', parts: [frPart] });
      } else if (m.role === 'user' && m.images?.length) {
        const parts = m.images.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.data } }));
        if (m.content) parts.push({ text: m.content });
        contents.push({ role: 'user', parts });
      } else {
        contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
      }
    }
    const gemBudget = normEffort && GEMINI_THINK_BUDGETS[normEffort] !== undefined ? GEMINI_THINK_BUDGETS[normEffort] : undefined;
    const gemMaxTokens = gemBudget && gemBudget > 0 && maxTokens > 512 ? Math.max(maxTokens, gemBudget + 8192) : maxTokens;
    const generationConfig = { maxOutputTokens: gemMaxTokens };
    if (gemBudget !== undefined) {
      generationConfig.thinkingConfig = { thinkingBudget: gemBudget };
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
        const msgObj = { role: m.role, content: m.content || '' };
        if (m.images?.length) msgObj.images = m.images.map((img) => img.data);
        ollamaMsgs.push(msgObj);
      }
    }
    const bodyObj = { model: modelId, messages: ollamaMsgs, stream: true, options: { num_predict: maxTokens } };
    if (normEffort) bodyObj.think = normEffort !== 'off';
    if (hasTools) {
      bodyObj.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    }
    return { endpoint: `${baseUrl}/api/chat`, bodyObj };
  }

  // Default: openai-completions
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
    } else if (m.role === 'user' && m.images?.length) {
      const parts = [];
      if (m.content) parts.push({ type: 'text', text: m.content });
      for (const img of m.images) {
        parts.push({ type: 'image_url', image_url: { url: `data:${img.mimeType};base64,${img.data}` } });
      }
      oaiMsgs.push({ role: 'user', content: parts });
    } else {
      oaiMsgs.push({ role: m.role, content: m.content });
    }
  }
  const isOfficialOpenAiReasoning =
    opts.useMaxCompletionTokens !== undefined
      ? opts.useMaxCompletionTokens
      : /api\.openai\.com/i.test(baseUrl) && /^(?:o[134]|gpt-[56]|codex)/i.test(modelId);
  let effOaiMaxTokens = maxTokens;
  if (!isOfficialOpenAiReasoning && maxTokens > 512 && normEffort && normEffort !== 'off') {
    if (normEffort === 'max') effOaiMaxTokens = Math.max(maxTokens, 64000);
    else if (normEffort === 'xhigh') effOaiMaxTokens = Math.max(maxTokens, 40960);
    else if (normEffort === 'high' && /claude/i.test(modelId)) effOaiMaxTokens = Math.max(maxTokens, 24576);
  }
  const bodyObj = { model: modelId, messages: oaiMsgs, stream: true };
  if (isOfficialOpenAiReasoning) bodyObj.max_completion_tokens = effOaiMaxTokens;
  else bodyObj.max_tokens = effOaiMaxTokens;

  if (normEffort && normEffort !== 'off') {
    bodyObj.reasoning_effort = normEffort;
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

  const firstBuild = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, requestedEffort);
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
  const toolCallAccum = new Map();
  const thinkingBlockAccum = new Map();

  const pushToolCallPart = (idxKey, { id = '', name = '', argsChunk = '', argsObj = null, thoughtSignature = '' }) => {
    let slot = toolCallAccum.get(idxKey);
    if (!slot) {
      slot = { id: '', name: '', rawArgs: '', argsObj: null, thoughtSignature: '' };
      toolCallAccum.set(idxKey, slot);
    }
    if (id) slot.id = String(id);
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
    let activeBody = firstBuild.bodyObj;
    let res = await fetchImpl(firstBuild.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(activeBody),
      redirect: 'error',
      signal: tc.signal,
    });

    // Adaptive HTTP 400 fallback: handles max_tokens<->max_completion_tokens swap & max->xhigh->high->off downgrade
    for (let retry = 0; !res.ok && res.status === 400 && retry < 5; retry++) {
      const errTxt = await readErrorSnippet(res);
      let changed = false;
      if (protocol === 'openai-completions' && /max_tokens|max_completion_tokens/i.test(errTxt)) {
        useMaxComp = !useMaxComp;
        changed = true;
      }
      if (/reasoning_effort|thinking|budget_tokens|thinkingConfig|effort|unrecognized|unsupported|invalid.*param|extra_forbidden/i.test(errTxt) && curEffort && curEffort !== 'off') {
        curEffort = curEffort === 'max' ? 'xhigh' : curEffort === 'xhigh' ? 'high' : null;
        changed = true;
      }
      if (!changed) throw new Error(`HTTP ${res.status}: ${errTxt}`);
      const rebuilt = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, curEffort, {
        useMaxCompletionTokens: useMaxComp,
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
        tc.touchData();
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
          return;
        }
        let obj;
        try { obj = JSON.parse(dataStr); } catch { return; }
        tc.touchData();
        if (obj?.error) {
          const msg = obj.error?.message || (typeof obj.error === 'string' ? obj.error : 'Stream error');
          throw new Error(sanitizeSecretText(String(msg)));
        }
        if (protocol === 'anthropic-messages') {
          const bIdx = obj?.index ?? 0;
          if (obj?.type === 'message_stop') {
            sawTerminal = true;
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
              pushToolCallPart(`oai-${tcItem.index ?? 0}`, {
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
      const callObj = {
        id: slot.id || `call_${crypto.randomBytes(6).toString('hex')}`,
        name,
        args: slot.argsObj || safeParseJsonArgs(slot.rawArgs),
      };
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
      modelId,
      protocol,
    };
  } finally {
    tc.cleanup();
  }
}
