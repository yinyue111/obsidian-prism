// Obsidian Prism — Multi-Provider Protocol Adapters (OpenAI, Anthropic, Gemini, Ollama)

import crypto from 'node:crypto';
import { verifyOutboundUrlSafety } from '../../src/security/net-guard.mjs';
import { resolveConfiguredProxyMode } from '../../src/daemon/llm-profiles-ops.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { normalizeBaseUrl, buildAuthHeaders, computeRetryDelayMs } from './providers-catalog.mjs';
import {
  sanitizeMessages, createThinkTagStreamSplitter, deriveSessionCacheKey, buildProtocolPayload,
  extractChunkUsage, mergeStreamUsage, handleResponsesSseEvent, applyNonStreamJsonPayload,
} from './protocol-payloads.mjs';

export { sanitizeMessages, createThinkTagStreamSplitter };

const DEFAULT_FETCH_TIMEOUT_MS = 20000;
const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 120000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 90000;
const DEFAULT_MAX_TOTAL_TIMEOUT_MS = 1200000;
const RETRYABLE_HTTP_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529]);
const _learnedModelMaxTokens = new Map(), _learnedEndpointCaps = new Map();
const _noResponsesApiBaseUrls = new Set(), _confirmedResponsesApiBaseUrls = new Set();
const EFFORT_RANK = { off: 0, low: 1, medium: 2, high: 3, xhigh: 4, max: 5 };
export function clearLearnedModelMaxTokens() {
  _learnedModelMaxTokens.clear(); _learnedEndpointCaps.clear();
  _noResponsesApiBaseUrls.clear(); _confirmedResponsesApiBaseUrls.clear();
}
function saveCap(key, patch) {
  if (!key) return;
  if (_learnedEndpointCaps.size > 128) _learnedEndpointCaps.clear();
  _learnedEndpointCaps.set(key, { ...(_learnedEndpointCaps.get(key) || {}), ...patch });
}
const saveMaxTok = (key, val) => {
  if (!key) return;
  if (_learnedModelMaxTokens.size > 128) _learnedModelMaxTokens.clear();
  _learnedModelMaxTokens.set(key, val);
};
const rankEffort = (e) => EFFORT_RANK[String(e || '').trim().toLowerCase()] ?? -1;
const hasEnvProxy = () => Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY || process.env.all_proxy);
const guardUrl = async (u, opts = {}) => {
  const rawMode = await resolveConfiguredProxyMode(opts).catch(() => 'auto');
  const proxyMode = opts.proxyMode || (rawMode === 'direct' ? 'direct' : 'auto');
  return verifyOutboundUrlSafety(u, {
    dnsLookup: opts.dnsLookup, skipDnsLookup: Boolean(opts.skipDnsLookup),
    allowUnresolvedForProxy: Boolean(opts.allowUnresolvedForProxy ?? hasEnvProxy()), proxyMode,
    ...(opts.allowTunFakeIp !== undefined ? { allowTunFakeIp: opts.allowTunFakeIp } : {}),
    ...(opts.networkInterfacesFn ? { networkInterfacesFn: opts.networkInterfacesFn } : {}),
    ...(opts.platform ? { platform: opts.platform } : {}),
  });
};

export function resolveEffortStreamTimeouts(effort) {
  const eff = String(effort || '').trim().toLowerCase();
  if (eff === 'max' || eff === 'xhigh') return { firstByteMs: 360000, idleMs: 270000, maxTotalMs: 1500000 };
  if (eff === 'high') return { firstByteMs: 270000, idleMs: 210000, maxTotalMs: DEFAULT_MAX_TOTAL_TIMEOUT_MS };
  return { firstByteMs: DEFAULT_FIRST_BYTE_TIMEOUT_MS, idleMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS, maxTotalMs: DEFAULT_MAX_TOTAL_TIMEOUT_MS };
}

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
    resetFirstByte: () => { phase = 'ttft'; if (!ac.signal.aborted) armIdle(firstByteTimeoutMs, 'first-byte'); },
    isTimedOut: () => timedOut,
    getPhase: () => phase,
    cleanup: () => {
      if (idleTimer) clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      if (externalSignal) { try { externalSignal.removeEventListener('abort', onExternalAbort); } catch {} }
    },
  };
}

function sleepWithSignal(ms, signal) {
  if (!ms || ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => { clearTimeout(t); resolve(); };
    const t = setTimeout(() => {
      if (signal) { try { signal.removeEventListener('abort', onAbort); } catch {} }
      resolve();
    }, ms);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

const cleanErrTxt = (v) => sanitizeSecretText(String(v || '')).trim();
export function formatNetworkError(err) {
  const base = cleanErrTxt(err?.message || err) || 'Network error';
  const parts = [];
  const ownCode = cleanErrTxt(err?.code);
  if (ownCode && !base.includes(ownCode)) parts.push(ownCode);
  for (let cur = err?.cause, d = 0; cur && d < 3; d++) {
    const t = !cur.message && Array.isArray(cur.errors) && cur.errors[0] ? cur.errors[0] : cur;
    const code = cleanErrTxt(t?.code || cur?.code), msg = cleanErrTxt(t?.message || (typeof t === 'string' ? t : ''));
    const detail = code && msg && msg !== code ? `${code}: ${msg}` : code || msg;
    if (detail && !base.includes(detail) && !parts.includes(detail)) parts.push(detail);
    cur = t?.cause;
  }
  return parts.length ? `${base} (${parts.join(' <- ')})` : base;
}

function wrapNetworkError(err) {
  if (!(err instanceof Error)) return new Error(formatNetworkError(err));
  const formatted = formatNetworkError(err);
  return formatted === err.message ? err : new Error(formatted, { cause: err });
}

export function isTransientStreamError(errOrMsg = '') {
  const txt = !errOrMsg ? '' : typeof errOrMsg === 'string' ? errOrMsg : formatNetworkError(errOrMsg);
  return /without emitting any response|冷却期|rate.?limit|too many requests|overloaded|server_error|bad.?gateway|gateway.?time|service.?unavailable|temporarily|upstream.*(?:error|unavailable|reset|closed)|channel.*(?:unavailable|cooldown|busy)|fetch failed|UND_ERR_(?:SOCKET|CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT)|other side closed|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|terminated|繁忙|限流|负载|稍后重试/i.test(txt);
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
  } catch (e) {
    try { await reader.cancel(e); } catch {}
    throw e;
  } finally {
    try { reader.releaseLock(); } catch {}
  }
}

export async function fetchProviderModels(entry, opts = {}) {
  const protocol = entry.protocol || 'openai-completions';
  const baseUrl = normalizeBaseUrl(entry.baseUrl, protocol);
  const endpoint = protocol === 'ollama' ? `${baseUrl}/api/tags` : `${baseUrl}/models`;

  await guardUrl(endpoint, opts);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const tc = createTimeoutController(opts.timeoutMs || DEFAULT_FETCH_TIMEOUT_MS, opts.signal);
  const t0 = Date.now();
  try {
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: buildAuthHeaders(protocol, entry.apiKey, baseUrl),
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
  } catch (err) {
    throw tc.signal.aborted ? (tc.signal.reason || wrapNetworkError(err)) : wrapNetworkError(err);
  } finally {
    tc.cleanup();
  }
}

export async function streamProviderChat(entry, rawMessages, opts = {}) {
  const configuredProtocol = entry.protocol || 'openai-completions';
  const baseUrl = normalizeBaseUrl(entry.baseUrl, configuredProtocol);
  const modelId = String(entry.modelId || '').trim();
  if (!modelId) throw new Error('Model ID is required');

  const canAutoResponses =
    configuredProtocol === 'openai-completions' &&
    opts.allowAutoResponses !== false &&
    (opts.allowAutoResponses === true || !opts.fetchImpl) &&
    /^(?:gpt-[56]|codex)/i.test(modelId) &&
    !_noResponsesApiBaseUrls.has(baseUrl) &&
    !/openrouter\.ai|dashscope\.aliyuncs\.com|siliconflow\.cn|bigmodel\.cn|api\.deepseek\.com|api\.mistral\.ai|127\.0\.0\.1|localhost/i.test(baseUrl);
  let protocol = canAutoResponses ? 'openai-responses' : configuredProtocol;
  let autoUpgradedToResponses = canAutoResponses;

  const { system, messages } = sanitizeMessages(rawMessages, opts.systemPrompt ?? entry.systemPrompt ?? '');
  const rawMaxTokens = Number(opts.maxOutputTokens ?? entry.maxOutputTokens ?? 32000) || 32000;
  const useCapCache = !opts.fetchImpl || opts.enableCapCache === true;
  let capCacheKey = useCapCache ? `${protocol}|${baseUrl}|${modelId}` : '';
  const learnedCap = capCacheKey ? _learnedModelMaxTokens.get(capCacheKey) : 0;
  const learnedFlags = (capCacheKey && _learnedEndpointCaps.get(capCacheKey)) || {};
  const maxTokens = learnedCap && learnedCap < rawMaxTokens ? learnedCap : rawMaxTokens;
  const rawRequestedEffort = opts.reasoningEffort !== undefined ? opts.reasoningEffort : entry.reasoningEffort;
  let requestedEffort = rawRequestedEffort;
  if (requestedEffort && requestedEffort !== 'off' && learnedFlags.maxEffort !== undefined) {
    const reqR = Math.max(0, rankEffort(requestedEffort)), capR = EFFORT_RANK[learnedFlags.maxEffort] ?? 5;
    if (reqR > capR) requestedEffort = learnedFlags.maxEffort === 'off' ? null : learnedFlags.maxEffort;
  }

  const baseSessionKey = typeof opts.sessionCacheKey === 'string' && opts.sessionCacheKey.trim() ? opts.sessionCacheKey.trim() : '';
  const firstBuild = buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, opts.tools, requestedEffort, {
    toolChoice: opts.toolChoice, forceToolChoice: opts.forceToolChoice,
    omitToolChoice: Boolean(opts.omitToolChoice || learnedFlags.omitToolChoice),
    omitStreamOptions: Boolean(learnedFlags.omitStreamOptions), omitCacheControl: Boolean(learnedFlags.omitCacheControl),
    omitPromptCacheKey: Boolean(learnedFlags.omitPromptCacheKey), forceSystemRole: Boolean(learnedFlags.forceSystemRole),
    omitEncryptedReasoning: Boolean(learnedFlags.omitEncryptedReasoning), omitReasoningSummary: Boolean(learnedFlags.omitReasoningSummary),
    omitOffReasoning: Boolean(learnedFlags.omitOffReasoning), sessionCacheKey: baseSessionKey,
    respectExplicitMaxTokens: Boolean(learnedCap && learnedCap < rawMaxTokens),
  });
  await guardUrl(firstBuild.endpoint, opts);

  const makeReqHeaders = (proto, sessKey) => ({
    ...buildAuthHeaders(proto, entry.apiKey, baseUrl),
    'Content-Type': 'application/json',
    Accept: proto === 'ollama' ? 'application/x-ndjson' : 'text/event-stream',
    ...(sessKey && (proto === 'openai-completions' || proto === 'openai-responses') && !/api\.openai\.com/i.test(baseUrl)
      ? { session_id: sessKey, 'x-session-id': sessKey }
      : {}),
  });

  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const isMockFetch = Boolean(opts.fetchImpl) && !opts.realBackoff;
  const effTimeouts = resolveEffortStreamTimeouts(rankEffort(opts.timeoutEffort) > rankEffort(rawRequestedEffort) ? opts.timeoutEffort : rawRequestedEffort);
  const explicitTimeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 0;
  const tc = createStreamWatchdog({
    firstByteTimeoutMs: explicitTimeoutMs || Number(opts.firstByteTimeoutMs) || effTimeouts.firstByteMs,
    idleTimeoutMs: explicitTimeoutMs
      ? Math.min(explicitTimeoutMs, DEFAULT_STREAM_IDLE_TIMEOUT_MS)
      : Number(opts.idleTimeoutMs) || effTimeouts.idleMs,
    maxTotalTimeoutMs: explicitTimeoutMs || Number(opts.maxTotalTimeoutMs) || effTimeouts.maxTotalMs,
    externalSignal: opts.signal,
  });
  const t0 = Date.now();
  let fullContent = '', fullReasoning = '', sawTerminal = false, finishReason = '', streamUsage = null;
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
      if (!slot.id || (slot.id.startsWith('fc_') && nextId.startsWith('call_'))) slot.id = nextId;
    }
    if (name) slot.name += String(name);
    if (argsChunk) slot.rawArgs += String(argsChunk);
    if (argsObj && typeof argsObj === 'object') slot.argsObj = argsObj;
    if (thoughtSignature) slot.thoughtSignature = String(thoughtSignature);
  };

  const upsertRespFunctionCall = (outIdx, item, overwriteArgs = false) => {
    const key = `resp-fc-${outIdx}`;
    let slot = toolCallAccum.get(key);
    if (!slot) {
      slot = { id: '', name: '', rawArgs: '', argsObj: null, thoughtSignature: '' };
      toolCallAccum.set(key, slot);
    }
    const nextId = String(item?.call_id || item?.id || '');
    if (nextId && (!slot.id || slot.id.startsWith('fc_'))) slot.id = nextId;
    if (item?.name && !slot.name) slot.name = String(item.name);
    if (typeof item?.arguments === 'string' && item.arguments && (overwriteArgs || !slot.rawArgs)) slot.rawArgs = item.arguments;
  };

  const saveRespReasoningItem = (outIdx, item) => {
    if (!item?.encrypted_content) return;
    thinkingBlockAccum.set(`resp-th-${outIdx}`, {
      type: 'responses_reasoning',
      id: String(item.id || ''),
      summary: Array.isArray(item.summary) ? item.summary : [],
      encryptedContent: String(item.encrypted_content),
    });
  };

  const pushThinkingBlockPart = (idxKey, { type = 'thinking', thinking = '', signature = '', data = '' }) => {
    let blk = thinkingBlockAccum.get(idxKey);
    if (!blk) { blk = { type, thinking: '', signature: '', data: '' }; thinkingBlockAccum.set(idxKey, blk); }
    if (thinking) blk.thinking += String(thinking);
    if (signature) blk.signature += String(signature);
    if (data) blk.data += String(data);
  };

  const emitDelta = ({ contentDelta = '', reasoningDelta = '' }) => {
    if (!contentDelta && !reasoningDelta) return;
    if (contentDelta) fullContent += contentDelta;
    if (reasoningDelta) fullReasoning += reasoningDelta;
    if (typeof opts.onChunk === 'function') opts.onChunk({ contentDelta, reasoningDelta, content: fullContent, reasoning: fullReasoning });
  };
  let splitter = createThinkTagStreamSplitter(emitDelta);

  try {
    let curEffort = requestedEffort, curMaxTokens = maxTokens;
    let maxTokensClamped = Boolean(learnedCap && learnedCap < rawMaxTokens);
    let useMaxComp = firstBuild.bodyObj.max_completion_tokens !== undefined, swappedMaxComp = false;
    let omitToolChoice = Boolean(opts.omitToolChoice || learnedFlags.omitToolChoice);
    let omitStreamOptions = Boolean(learnedFlags.omitStreamOptions), omitCacheControl = Boolean(learnedFlags.omitCacheControl), omitPromptCacheKey = Boolean(learnedFlags.omitPromptCacheKey);
    let forceSystemRole = Boolean(learnedFlags.forceSystemRole), omitEncryptedReasoning = Boolean(learnedFlags.omitEncryptedReasoning), omitReasoningSummary = Boolean(learnedFlags.omitReasoningSummary);
    let omitOffReasoning = Boolean(learnedFlags.omitOffReasoning), stickySaltIdx = 0;
    const currentSessionKey = () =>
      !baseSessionKey ? '' : stickySaltIdx === 0 ? baseSessionKey : deriveSessionCacheKey(baseSessionKey, `r${stickySaltIdx}`);
    const markNoResp = () => { if (_noResponsesApiBaseUrls.size > 128) _noResponsesApiBaseUrls.clear(); _noResponsesApiBaseUrls.add(baseUrl); };

    const rebuildCurrent = () =>
      buildProtocolPayload(protocol, baseUrl, modelId, system, messages, curMaxTokens, opts.tools, curEffort, {
        useMaxCompletionTokens: useMaxComp, respectExplicitMaxTokens: maxTokensClamped,
        toolChoice: opts.toolChoice, forceToolChoice: opts.forceToolChoice, omitToolChoice,
        omitStreamOptions, omitCacheControl, omitPromptCacheKey, forceSystemRole,
        omitEncryptedReasoning, omitReasoningSummary, omitOffReasoning, sessionCacheKey: currentSessionKey(),
      });

    const abortOrWrap = (e) => (tc.signal.aborted ? tc.signal.reason || wrapNetworkError(e) : wrapNetworkError(e));
    let exhaustedPostErr = null;
    const postOnce = async (initialBuild) => {
      let curBuild = initialBuild;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await fetchImpl(curBuild.endpoint, {
            method: 'POST',
            headers: makeReqHeaders(protocol, currentSessionKey()),
            body: JSON.stringify(curBuild.bodyObj),
            redirect: 'error',
            signal: tc.signal,
          });
          if (!RETRYABLE_HTTP_STATUS.has(r.status) || attempt >= 3 || tc.signal.aborted) return { res: r, build: curBuild };
          let errPeek = '';
          if (r.status === 429 || r.status === 529) errPeek = await readErrorSnippet(r);
          else { try { await r.body?.cancel?.(); } catch {} }
          const hadSticky = Boolean(baseSessionKey);
          if (hadSticky) stickySaltIdx += 1;
          await sleepWithSignal(computeRetryDelayMs(r.headers, errPeek, attempt, isMockFetch, hadSticky), tc.signal);
          if (tc.signal.aborted) throw tc.signal.reason || new Error('Request aborted');
          if (hadSticky) curBuild = rebuildCurrent();
        } catch (netErr) {
          if (tc.signal.aborted) throw abortOrWrap(netErr);
          if (attempt >= 3) { exhaustedPostErr = wrapNetworkError(netErr); throw exhaustedPostErr; }
          if (baseSessionKey) stickySaltIdx += 1;
          await sleepWithSignal(computeRetryDelayMs(null, formatNetworkError(netErr), attempt, isMockFetch, Boolean(baseSessionKey)), tc.signal);
          if (tc.signal.aborted) throw abortOrWrap(netErr);
          if (baseSessionKey) curBuild = rebuildCurrent();
        }
      }
      throw new Error('Unreachable retry state');
    };

    let isJsonNonStream = false;
    for (let streamAttempt = 0; streamAttempt < 3; streamAttempt++) {
      if (streamAttempt > 0) {
        tc.resetFirstByte();
        fullContent = ''; fullReasoning = ''; sawTerminal = false; finishReason = ''; streamUsage = null;
        toolCallAccum.clear(); thinkingBlockAccum.clear();
        splitter = createThinkTagStreamSplitter(emitDelta);
      }
      try {
        let { res, build: curBuild } = await postOnce(streamAttempt === 0 ? firstBuild : rebuildCurrent());
        let activeBody = curBuild.bodyObj;
        const fallbackToChat = async (rememberNoResp = false) => {
          if (rememberNoResp) markNoResp();
          protocol = 'openai-completions'; autoUpgradedToResponses = false;
          capCacheKey = useCapCache ? `${protocol}|${baseUrl}|${modelId}` : '';
          ({ res, build: curBuild } = await postOnce(rebuildCurrent())); activeBody = curBuild.bodyObj;
        };

        if (autoUpgradedToResponses && !res.ok && (res.status === 404 || res.status === 405 || res.status === 501)) {
          await fallbackToChat(true);
        }

        for (let retry = 0; !res.ok && (res.status === 400 || res.status === 422) && retry < 7; retry++) {
          const errTxt = await readErrorSnippet(res);
          if (autoUpgradedToResponses && !_confirmedResponsesApiBaseUrls.has(baseUrl) && /not found|unsupported.*endpoint|unknown.*url|messages.*required|field required.*messages/i.test(errTxt)) {
            await fallbackToChat(true);
            continue;
          }
          let changed = false, handledSpecificParam = false;
          const setCap = (k) => { changed = handledSpecificParam = true; saveCap(capCacheKey, { [k]: true }); return true; };
          if (protocol === 'openai-completions' && !omitStreamOptions && /stream_options|include_usage/i.test(errTxt)) omitStreamOptions = setCap('omitStreamOptions');
          if (protocol === 'openai-responses' && !omitEncryptedReasoning && /encrypted_content|\binclude\b/i.test(errTxt)) omitEncryptedReasoning = setCap('omitEncryptedReasoning');
          if (protocol === 'openai-responses' && !omitReasoningSummary && /\bsummary\b/i.test(errTxt)) omitReasoningSummary = setCap('omitReasoningSummary');
          if (!omitPromptCacheKey && activeBody.prompt_cache_key && /prompt_cache_key|\buser\b.*(?:unrecognized|unsupported|extra_forbidden|unknown|invalid)|(?:unrecognized|unsupported|extra_forbidden|unknown|invalid).*\buser\b/i.test(errTxt)) omitPromptCacheKey = setCap('omitPromptCacheKey');
          if (!omitCacheControl && /cache_control|ephemeral|content.*(?:string|text)|invalid.*content/i.test(errTxt)) omitCacheControl = setCap('omitCacheControl');
          if ((protocol === 'openai-completions' || protocol === 'openai-responses') && !forceSystemRole && /\bdeveloper\b|invalid.*role|role.*(?:system|user|assistant)/i.test(errTxt)) forceSystemRole = setCap('forceSystemRole');
          const isTokenOrCtxErr =
            /max_tokens|max_completion_tokens|max_output_tokens|(?:maximum|exceed).*context.*length|context.*(?:length|window|limit).*exceed|prompt is too long|requested\s+\d+\s+tokens/i.test(errTxt);
          if (isTokenOrCtxErr && (protocol === 'openai-completions' || protocol === 'openai-responses' || protocol === 'anthropic-messages')) {
            const sentMax = Number(activeBody.max_output_tokens || activeBody.max_tokens || activeBody.max_completion_tokens || curMaxTokens) || curMaxTokens;
            const ctxMath = /maximum context length is\s*(\d{4,7})[\s\S]*?\((\d{1,7})\s+in (?:the )?(?:messages|prompt|input)/i.exec(errTxt);
            const rangeMatch = /(?:<=|less than(?:\s+or\s+equal\s+to)?|maximum(?:\s+of|\s+is|\s+value)?|range\s*\[\s*\d+\s*,\s*|at most|>\s*)\s*(\d{3,6})/i.exec(errTxt);
            const isContextWindowOverflow = /(?:context|input|prompt).*(?:length|limit|window|exceed|too long)|\binput_tokens\b|\+/i.test(errTxt);
            if (ctxMath && Number(ctxMath[1]) - Number(ctxMath[2]) - 1024 >= 1024 && Number(ctxMath[1]) - Number(ctxMath[2]) - 1024 < sentMax) {
              curMaxTokens = Number(ctxMath[1]) - Number(ctxMath[2]) - 1024;
              maxTokensClamped = changed = handledSpecificParam = true;
            } else if (!isContextWindowOverflow && rangeMatch && Number(rangeMatch[1]) >= 1024 && Number(rangeMatch[1]) < sentMax) {
              curMaxTokens = Number(rangeMatch[1]);
              maxTokensClamped = changed = handledSpecificParam = true;
              saveMaxTok(capCacheKey, curMaxTokens);
            } else if ((isContextWindowOverflow || /range|exceed|maximum|too large|less than|<=/i.test(errTxt)) && sentMax > 4096) {
              curMaxTokens = sentMax > 32000 ? 24576 : sentMax > 16384 ? 12288 : sentMax > 8192 ? 6144 : 4096;
              maxTokensClamped = changed = handledSpecificParam = true;
              if (!isContextWindowOverflow) saveMaxTok(capCacheKey, curMaxTokens);
            } else if (protocol === 'openai-completions' && !swappedMaxComp) {
              useMaxComp = !useMaxComp;
              swappedMaxComp = changed = handledSpecificParam = true;
            }
          }
          if (!omitToolChoice && (opts.toolChoice || activeBody.tool_choice || activeBody.toolConfig) && /tool_choice|toolConfig|functionCallingConfig|tools|强制工具选择|工具选择/i.test(errTxt)) omitToolChoice = setCap('omitToolChoice');
          if (protocol === 'openai-responses' && !omitOffReasoning && curEffort === 'off' && /minimal|reasoning|\beffort\b/i.test(errTxt)) omitOffReasoning = setCap('omitOffReasoning');
          if (
            (!handledSpecificParam || /reasoning_effort|thinking|budget_tokens|thinkingConfig|\beffort\b/i.test(errTxt)) &&
            !/function_declarations|additionalProperties/i.test(errTxt) &&
            /reasoning_effort|thinking|budget_tokens|thinkingConfig|\beffort\b|unrecognized|unsupported|invalid.*param|extra_forbidden/i.test(errTxt) &&
            curEffort &&
            curEffort !== 'off'
          ) {
            const paramUnsupported = /(?:does not support|not supported|unrecognized|unknown|extra_forbidden).*(?:reasoning_effort|thinking)|(?:reasoning_effort|thinking).*(?:not supported|unrecognized|unknown|extra_forbidden)/i.test(errTxt);
            curEffort = paramUnsupported ? null : curEffort === 'max' ? 'xhigh' : curEffort === 'xhigh' ? 'high' : curEffort === 'high' ? 'medium' : curEffort === 'medium' ? 'low' : null;
            changed = true;
            if (/reasoning_effort|thinking|budget_tokens|thinkingConfig|\beffort\b/i.test(errTxt)) saveCap(capCacheKey, { maxEffort: curEffort || 'off' });
          }
          if (!changed) {
            if (autoUpgradedToResponses && !_confirmedResponsesApiBaseUrls.has(baseUrl)) {
              await fallbackToChat(false);
              continue;
            }
            throw new Error(`HTTP ${res.status}: ${errTxt}`);
          }
          ({ res, build: curBuild } = await postOnce(rebuildCurrent()));
          activeBody = curBuild.bodyObj;
        }

        if (!res.ok) throw new Error(`HTTP ${res.status}: ${await readErrorSnippet(res)}`);
        if (autoUpgradedToResponses) _confirmedResponsesApiBaseUrls.add(baseUrl);

        const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
        isJsonNonStream = contentType.includes('application/json') && protocol !== 'ollama';
        let sawRespTextDelta = false, sawRespReasoningDelta = false;
        const respCtx = {
          emitDelta, splitter, pushToolCallPart, pushThinkingBlockPart, upsertRespFunctionCall, saveRespReasoningItem,
          hasReasoning: () => fullReasoning.length > 0 && !fullReasoning.endsWith('\n'),
          sawTextDelta: () => sawRespTextDelta,
          sawReasoningDelta: () => sawRespReasoningDelta,
          markTextDelta: () => { sawRespTextDelta = true; },
          markReasoningDelta: () => { sawRespReasoningDelta = true; },
          setTerminal: (fr) => { sawTerminal = true; finishReason = fr; },
        };

        if (isJsonNonStream) {
          const json = await res.json();
          tc.touchData();
          sawTerminal = true;
          streamUsage = mergeStreamUsage(streamUsage, extractChunkUsage(protocol, json));
          finishReason = applyNonStreamJsonPayload(protocol, json, respCtx);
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
            if (obj?.done) { sawTerminal = true; finishReason = String(obj.done_reason || 'stop'); }
            const msg = obj?.message || {};
            if (msg.thinking) emitDelta({ reasoningDelta: String(msg.thinking) });
            if (msg.content) splitter.push(String(msg.content));
            if (Array.isArray(msg.tool_calls)) {
              for (const tcItem of msg.tool_calls) pushToolCallPart(`ol-${olIdx++}`, { name: tcItem?.function?.name, argsObj: safeParseJsonArgs(tcItem?.function?.arguments) });
            }
            if (obj?.done) return STOP_STREAM;
          });
          splitter.end();
        } else {
          let gemCallCounter = 0;
          const activeSlotByIdx = new Map();
          await consumeLineStream(res.body, (line) => {
            const trimmed = line.trim();
            if (!trimmed || !trimmed.startsWith('data:')) return;
            const dataStr = trimmed.slice(5).trim();
            if (!dataStr) return;
            if (dataStr === '[DONE]') { tc.touchData(); sawTerminal = true; return STOP_STREAM; }
            let obj;
            try { obj = JSON.parse(dataStr); } catch { return; }
            tc.touchData();
            streamUsage = mergeStreamUsage(streamUsage, extractChunkUsage(protocol, obj));
            if (protocol === 'openai-responses') {
              try {
                if (handleResponsesSseEvent(obj, respCtx)) return STOP_STREAM;
              } catch (reErr) {
                throw new Error(sanitizeSecretText(String(reErr?.message || reErr)));
              }
              return;
            }
            if (obj?.error) {
              const msg = obj.error?.message || (typeof obj.error === 'string' ? obj.error : 'Stream error');
              throw new Error(sanitizeSecretText(String(msg)));
            }
            if (protocol === 'anthropic-messages') {
              const bIdx = obj?.index ?? 0;
              if (obj?.type === 'message_stop') { sawTerminal = true; return STOP_STREAM; }
              if (obj?.type === 'message_delta' && obj?.delta?.stop_reason) { finishReason = String(obj.delta.stop_reason); sawTerminal = true; }
              else if (obj?.type === 'content_block_start') {
                const cb = obj.content_block;
                if (cb?.type === 'tool_use') {
                  const hasInitInput = cb.input && typeof cb.input === 'object' && Object.keys(cb.input).length > 0;
                  pushToolCallPart(`ant-${bIdx}`, { id: cb.id, name: cb.name, argsObj: hasInitInput ? cb.input : null });
                } else if (cb?.type === 'thinking') pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'thinking', thinking: cb.thinking || '', signature: cb.signature || '' });
                else if (cb?.type === 'redacted_thinking') pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'redacted_thinking', data: cb.data || '' });
              } else if (obj?.type === 'content_block_delta') {
                const delta = obj.delta;
                if (delta?.type === 'thinking_delta' && delta.thinking) { emitDelta({ reasoningDelta: String(delta.thinking) }); pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'thinking', thinking: delta.thinking }); }
                else if (delta?.type === 'signature_delta' && delta.signature) pushThinkingBlockPart(`ant-th-${bIdx}`, { type: 'thinking', signature: delta.signature });
                else if (delta?.type === 'text_delta' && delta.text) emitDelta({ contentDelta: String(delta.text) });
                else if (delta?.type === 'input_json_delta' && delta.partial_json) pushToolCallPart(`ant-${bIdx}`, { argsChunk: delta.partial_json });
              }
            } else if (protocol === 'google-gemini') {
              const gfr = obj?.candidates?.[0]?.finishReason;
              if (gfr) { finishReason = String(gfr); sawTerminal = true; }
              for (const p of obj?.candidates?.[0]?.content?.parts || []) {
                if (p?.thought && p.text) emitDelta({ reasoningDelta: String(p.text) });
                else if (p?.text) emitDelta({ contentDelta: String(p.text) });
                if (p?.functionCall?.name) pushToolCallPart(`gem-${gemCallCounter++}`, { name: p.functionCall.name, argsObj: p.functionCall.args || {}, thoughtSignature: p.thoughtSignature || '' });
              }
            } else {
              const ofr = obj?.choices?.[0]?.finish_reason;
              if (ofr) { finishReason = String(ofr); sawTerminal = true; }
              const delta = obj?.choices?.[0]?.delta || obj?.choices?.[0]?.message || {};
              const rDelta = delta.reasoning_content || delta.reasoning || '';
              if (rDelta) emitDelta({ reasoningDelta: String(rDelta) });
              if (typeof delta.content === 'string' && delta.content) splitter.push(delta.content);
              if (Array.isArray(delta.tool_calls)) {
                for (const tcItem of delta.tool_calls) {
                  const rawIdx = tcItem.index ?? 0, rawId = String(tcItem.call_id || tcItem.id || ''), fnName = tcItem.function?.name || '';
                  let slotKey = rawId ? `oai-${rawIdx}` : activeSlotByIdx.get(rawIdx) || `oai-${rawIdx}`;
                  const existing = rawId ? toolCallAccum.get(slotKey) : null;
                  if (existing && existing.name && fnName && existing.id && existing.id !== rawId && !(existing.id.startsWith('fc_') && rawId.startsWith('call_')) && !(existing.id.startsWith('call_') && rawId.startsWith('fc_'))) {
                    slotKey = `oai-${rawIdx}-${rawId}`;
                  }
                  if (rawId) activeSlotByIdx.set(rawIdx, slotKey);
                  pushToolCallPart(slotKey, { id: rawId, name: fnName, argsChunk: tcItem.function?.arguments || '' });
                }
              }
            }
          });
          splitter.end();
        }

        if (!isJsonNonStream && !sawTerminal && !fullContent.trim() && toolCallAccum.size === 0) {
          throw new Error(
            fullReasoning
              ? 'Upstream stream disconnected prematurely during thinking before emitting response (incomplete SSE EOF)'
              : 'Upstream stream closed without emitting any response'
          );
        }
        break;
      } catch (streamErr) {
        const canRetryStream =
          streamAttempt < 2 &&
          streamErr !== exhaustedPostErr &&
          !tc.signal.aborted &&
          !tc.isTimedOut() &&
          !opts.signal?.aborted &&
          !fullContent.trim() &&
          toolCallAccum.size === 0 &&
          (!fullReasoning.trim() || (!/incomplete SSE EOF/i.test(String(streamErr?.message || '')) && fullReasoning.trim().length < 800)) &&
          isTransientStreamError(streamErr);
        if (!canRetryStream) throw abortOrWrap(streamErr);
        const hadSticky = Boolean(baseSessionKey);
        if (hadSticky) stickySaltIdx += 1;
        await sleepWithSignal(computeRetryDelayMs(null, formatNetworkError(streamErr), streamAttempt, isMockFetch, hadSticky && streamAttempt === 0), tc.signal);
        if (tc.signal.aborted) throw abortOrWrap(streamErr);
      }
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
        id: (protocol === 'openai-completions' || protocol === 'openai-responses') && rawCallId.startsWith('fc_') ? `call_${rawCallId.slice(3)}` : rawCallId,
        name,
        args: parsedArgs || {},
      };
      if (argsParseError) callObj.argsParseError = argsParseError;
      if (slot.thoughtSignature) callObj.thoughtSignature = slot.thoughtSignature;
      toolCalls.push(callObj);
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
      if (blk.type === 'responses_reasoning' && blk.encryptedContent) {
        thinkingBlocks.push({ type: 'responses_reasoning', id: blk.id, summary: blk.summary, encryptedContent: blk.encryptedContent });
      } else if (blk.type === 'redacted_thinking' && blk.data) {
        thinkingBlocks.push({ type: 'redacted_thinking', data: blk.data });
      } else if (blk.type === 'thinking' && blk.thinking && blk.signature) {
        thinkingBlocks.push({ type: 'thinking', thinking: blk.thinking, signature: blk.signature });
      }
    }

    return {
      ok: true, content: fullContent, reasoning: fullReasoning, toolCalls, thinkingBlocks, finishReason,
      truncated: Boolean((!isJsonNonStream && !sawTerminal) || truncatedByLength),
      ...(truncatedByLength ? { lengthExhausted: true } : {}),
      latencyMs: Math.max(1, Date.now() - t0), usage: streamUsage || undefined, modelId, protocol,
    };
  } finally {
    tc.cleanup();
  }
}
