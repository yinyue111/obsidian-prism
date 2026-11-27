// Obsidian Prism — Multi-Provider Protocol Adapters (OpenAI, Anthropic, Google Gemini, Ollama)
// Zero external dependencies; enforces SSRF / DNS Rebinding & redirect: 'error' guards.

import { verifyOutboundUrlSafety } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { normalizeBaseUrl, MAX_CHAT_MESSAGES, MAX_CHAT_CONTENT_LEN } from './providers-catalog.mjs';

const DEFAULT_FETCH_TIMEOUT_MS = 20000;
const DEFAULT_CHAT_TIMEOUT_MS = 120000;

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
        try {
          externalSignal.removeEventListener('abort', onExternalAbort);
        } catch {}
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
      if (msg) return sanitizeSecretText(String(msg)).slice(0, 280);
    } catch {}
    return clean.slice(0, 280) || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export function sanitizeMessages(messages, systemPrompt = '') {
  const sys = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';
  const list = Array.isArray(messages) ? messages.slice(-MAX_CHAT_MESSAGES) : [];
  const normalized = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const roleRaw = String(item.role || '').trim().toLowerCase();
    if (roleRaw !== 'user' && roleRaw !== 'assistant' && roleRaw !== 'system') continue;
    const content = String(item.content ?? '').slice(0, MAX_CHAT_CONTENT_LEN);
    if (!content.trim()) continue;
    normalized.push({ role: roleRaw, content });
  }
  if (normalized.length === 0) {
    throw new Error('At least one non-empty message is required');
  }
  return { system: sys, messages: normalized };
}

/**
 * Splits inline `<think>...</think>` reasoning tags for providers that embed thinking in content.
 */
export function createThinkTagStreamSplitter(onDelta) {
  let buffer = '';
  let inThink = false;

  const flushSafePrefix = (forceAll = false) => {
    while (buffer.length > 0) {
      const tag = inThink ? '</think>' : '<think>';
      const idx = buffer.indexOf(tag);
      if (idx >= 0) {
        const before = buffer.slice(0, idx);
        if (before) {
          onDelta(inThink ? { reasoningDelta: before } : { contentDelta: before });
        }
        buffer = buffer.slice(idx + tag.length);
        inThink = !inThink;
        continue;
      }
      if (forceAll) {
        onDelta(inThink ? { reasoningDelta: buffer } : { contentDelta: buffer });
        buffer = '';
        break;
      }
      // Keep potential partial tag suffix (<, <t, </think, etc.)
      let keep = 0;
      const maxTagLen = tag.length - 1;
      for (let len = Math.min(buffer.length, maxTagLen); len >= 1; len--) {
        if (tag.startsWith(buffer.slice(-len))) {
          keep = len;
          break;
        }
      }
      const emitPart = keep > 0 ? buffer.slice(0, buffer.length - keep) : buffer;
      if (emitPart) {
        onDelta(inThink ? { reasoningDelta: emitPart } : { contentDelta: emitPart });
      }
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
    if (rest.trim()) {
      await onLine(rest.replace(/\r$/, ''));
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}

export async function fetchProviderModels(entry, opts = {}) {
  const protocol = entry.protocol || 'openai-completions';
  const baseUrl = normalizeBaseUrl(entry.baseUrl, protocol);
  const endpoint =
    protocol === 'ollama' ? `${baseUrl}/api/tags` : `${baseUrl}/models`;

  await verifyOutboundUrlSafety(endpoint, {
    dnsLookup: opts.dnsLookup,
    skipDnsLookup: Boolean(opts.skipDnsLookup),
  });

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
    if (!res.ok) {
      const detail = await readErrorSnippet(res);
      throw new Error(`HTTP ${res.status}: ${detail}`);
    }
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
    return {
      ok: true,
      models,
      count: models.length,
      latencyMs: Math.max(1, Date.now() - t0),
    };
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
  const temperature = typeof (opts.temperature ?? entry.temperature) === 'number' ? (opts.temperature ?? entry.temperature) : 0.7;
  const maxTokens = Number(opts.maxOutputTokens ?? entry.maxOutputTokens ?? 8192) || 8192;

  let endpoint = '';
  let bodyObj = null;

  if (protocol === 'anthropic-messages') {
    endpoint = `${baseUrl}/messages`;
    const chatMsgs = [];
    const sysParts = system ? [system] : [];
    for (const m of messages) {
      if (m.role === 'system') sysParts.push(m.content);
      else chatMsgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
    }
    if (chatMsgs.length === 0) chatMsgs.push({ role: 'user', content: sysParts.join('\n') || 'Hello' });
    bodyObj = {
      model: modelId,
      max_tokens: maxTokens,
      temperature: Math.min(1, Math.max(0, temperature)),
      messages: chatMsgs,
      stream: true,
    };
    if (sysParts.length > 0 && chatMsgs.length > 0) {
      bodyObj.system = sysParts.join('\n\n');
    }
  } else if (protocol === 'google-gemini') {
    const cleanModel = encodeURIComponent(modelId.replace(/^models\//, ''));
    endpoint = `${baseUrl}/models/${cleanModel}:streamGenerateContent?alt=sse`;
    const contents = [];
    const sysParts = system ? [system] : [];
    for (const m of messages) {
      if (m.role === 'system') sysParts.push(m.content);
      else contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
    }
    bodyObj = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens,
      },
    };
    if (sysParts.length > 0) {
      bodyObj.systemInstruction = { parts: [{ text: sysParts.join('\n\n') }] };
    }
  } else if (protocol === 'ollama') {
    endpoint = `${baseUrl}/api/chat`;
    const ollamaMsgs = system ? [{ role: 'system', content: system }, ...messages] : messages;
    bodyObj = {
      model: modelId,
      messages: ollamaMsgs,
      stream: true,
      options: { temperature, num_predict: maxTokens },
    };
  } else {
    endpoint = `${baseUrl}/chat/completions`;
    const oaiMsgs = system ? [{ role: 'system', content: system }, ...messages] : messages;
    bodyObj = {
      model: modelId,
      messages: oaiMsgs,
      temperature,
      max_tokens: maxTokens,
      stream: true,
    };
  }

  await verifyOutboundUrlSafety(endpoint, {
    dnsLookup: opts.dnsLookup,
    skipDnsLookup: Boolean(opts.skipDnsLookup),
  });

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

  const emitDelta = ({ contentDelta = '', reasoningDelta = '' }) => {
    if (!contentDelta && !reasoningDelta) return;
    if (contentDelta) fullContent += contentDelta;
    if (reasoningDelta) fullReasoning += reasoningDelta;
    if (typeof opts.onChunk === 'function') {
      opts.onChunk({
        contentDelta,
        reasoningDelta,
        content: fullContent,
        reasoning: fullReasoning,
      });
    }
  };

  const splitter = createThinkTagStreamSplitter(emitDelta);

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      redirect: 'error',
      signal: tc.signal,
    });
    if (!res.ok) {
      const detail = await readErrorSnippet(res);
      throw new Error(`HTTP ${res.status}: ${detail}`);
    }

    const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
    const isJsonNonStream = contentType.includes('application/json') && protocol !== 'ollama';

    if (isJsonNonStream) {
      const json = await res.json();
      if (protocol === 'anthropic-messages' && Array.isArray(json?.content)) {
        for (const blk of json.content) {
          if (blk?.type === 'thinking' && blk.thinking) emitDelta({ reasoningDelta: String(blk.thinking) });
          else if (blk?.type === 'text' && blk.text) emitDelta({ contentDelta: String(blk.text) });
        }
      } else if (protocol === 'google-gemini') {
        const parts = json?.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (p?.thought && p.text) emitDelta({ reasoningDelta: String(p.text) });
          else if (p?.text) emitDelta({ contentDelta: String(p.text) });
        }
      } else {
        const choice = json?.choices?.[0]?.message || {};
        if (choice.reasoning_content || choice.reasoning) {
          emitDelta({ reasoningDelta: String(choice.reasoning_content || choice.reasoning) });
        }
        if (choice.content) splitter.push(String(choice.content));
      }
      splitter.end();
    } else if (protocol === 'ollama') {
      await consumeLineStream(res.body, (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let obj;
        try {
          obj = JSON.parse(trimmed);
        } catch {
          return;
        }
        if (obj?.error) throw new Error(sanitizeSecretText(String(obj.error)));
        const msg = obj?.message || {};
        if (msg.thinking) emitDelta({ reasoningDelta: String(msg.thinking) });
        if (msg.content) splitter.push(String(msg.content));
      });
      splitter.end();
    } else {
      await consumeLineStream(res.body, (line) => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) return;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') return;
        let obj;
        try {
          obj = JSON.parse(dataStr);
        } catch {
          return;
        }
        if (obj?.error) {
          const msg = obj.error?.message || (typeof obj.error === 'string' ? obj.error : 'Stream error');
          throw new Error(sanitizeSecretText(String(msg)));
        }
        if (protocol === 'anthropic-messages') {
          const delta = obj?.delta;
          if (delta?.type === 'thinking_delta' && delta.thinking) {
            emitDelta({ reasoningDelta: String(delta.thinking) });
          } else if (delta?.type === 'text_delta' && delta.text) {
            emitDelta({ contentDelta: String(delta.text) });
          }
        } else if (protocol === 'google-gemini') {
          const parts = obj?.candidates?.[0]?.content?.parts || [];
          for (const p of parts) {
            if (p?.thought && p.text) emitDelta({ reasoningDelta: String(p.text) });
            else if (p?.text) emitDelta({ contentDelta: String(p.text) });
          }
        } else {
          const delta = obj?.choices?.[0]?.delta || obj?.choices?.[0]?.message || {};
          const rDelta = delta.reasoning_content || delta.reasoning || '';
          if (rDelta) emitDelta({ reasoningDelta: String(rDelta) });
          if (typeof delta.content === 'string' && delta.content) {
            splitter.push(delta.content);
          }
        }
      });
      splitter.end();
    }

    return {
      ok: true,
      content: fullContent,
      reasoning: fullReasoning,
      latencyMs: Math.max(1, Date.now() - t0),
      modelId,
      protocol,
    };
  } finally {
    tc.cleanup();
  }
}
