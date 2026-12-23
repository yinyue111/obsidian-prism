// Obsidian Prism — Multi-Provider Usage Extraction, Complementary Merge & Safe Token Formatting
// Extracted from protocol-payloads.mjs for Law 2 modularity (<800 lines / <40 KB).

function maxPositiveInt(...vals) {
  let best = 0;
  for (const v of vals) {
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > best) best = Math.trunc(n);
  }
  return best;
}

function toFiniteNonNeg(val) {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function pickMaxFinite(sources, keys) {
  let best = undefined;
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const k of keys) {
      const n = toFiniteNonNeg(src[k]);
      if (n !== undefined && (best === undefined || n > best)) best = n;
    }
  }
  return best;
}

export function summarizeUsageKeyPresence(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const slots = [
    ['message.usage', obj.message?.usage],
    ['usage', obj.usage],
    ['delta.usage', obj.delta?.usage],
    ['response.usage', obj.response?.usage],
    ['usageMetadata', obj.usageMetadata],
  ];
  const parts = [];
  for (const [label, src] of slots) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    const keys = Object.keys(src)
      .filter((k) => /^[A-Za-z0-9_.-]{1,64}$/.test(k))
      .slice(0, 16);
    if (keys.length > 0) parts.push(`${label}:[${keys.join(',')}]`);
  }
  return parts.join(' ');
}

export function extractChunkUsage(protocol, obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (protocol === 'anthropic-messages') {
    const sources = [obj?.message?.usage, obj?.usage, obj?.delta?.usage].filter(
      (u) => u && typeof u === 'object' && !Array.isArray(u)
    );
    if (sources.length === 0) return null;
    const cached = pickMaxFinite(sources, ['cache_read_input_tokens', 'cached_tokens']) || 0;
    const created = pickMaxFinite(sources, ['cache_creation_input_tokens', 'cache_write_tokens']) || 0;
    const rawIn = pickMaxFinite(sources, ['input_tokens', 'prompt_tokens']);
    let rawOut = pickMaxFinite(sources, ['output_tokens', 'completion_tokens']);
    // Anthropic SSE message_start frequently sends placeholder output_tokens: 0 before generation starts.
    if (obj?.type === 'message_start' && rawOut === 0) rawOut = undefined;
    if (rawIn === undefined && rawOut === undefined && cached <= 0 && created <= 0) return null;
    return {
      inputTokens: rawIn !== undefined ? rawIn + cached + created : undefined,
      outputTokens: rawOut,
      cachedTokens: cached > 0 ? cached : undefined,
      cacheWriteTokens: created > 0 ? created : undefined,
    };
  }
  if (protocol === 'google-gemini') {
    const u = obj?.usageMetadata;
    if (!u || typeof u !== 'object') return null;
    const inp = toFiniteNonNeg(u.promptTokenCount);
    const cand = toFiniteNonNeg(u.candidatesTokenCount);
    const thoughts = toFiniteNonNeg(u.thoughtsTokenCount);
    const hasOut = cand !== undefined || thoughts !== undefined;
    const out = hasOut ? (cand || 0) + (thoughts || 0) : undefined;
    const cached = toFiniteNonNeg(u.cachedContentTokenCount);
    return {
      inputTokens: inp !== undefined && inp > 0 ? inp : undefined,
      outputTokens: out !== undefined && out > 0 ? out : undefined,
      cachedTokens: cached !== undefined && cached > 0 ? cached : undefined,
    };
  }
  if (protocol === 'ollama') {
    const inp = toFiniteNonNeg(obj?.prompt_eval_count);
    const out = toFiniteNonNeg(obj?.eval_count);
    if (inp === undefined && out === undefined) return null;
    return {
      inputTokens: inp !== undefined && inp > 0 ? inp : undefined,
      outputTokens: out !== undefined && out > 0 ? out : undefined,
    };
  }
  const sources = [obj?.usage, obj?.response?.usage].filter(
    (u) => u && typeof u === 'object' && !Array.isArray(u)
  );
  if (sources.length === 0) return null;
  const primary = sources[0];
  const rawIn = pickMaxFinite(sources, ['prompt_tokens', 'input_tokens']);
  const out = pickMaxFinite(sources, ['completion_tokens', 'output_tokens']);
  const cached = maxPositiveInt(
    ...sources.flatMap((u) => [
      u.prompt_tokens_details?.cached_tokens,
      u.input_tokens_details?.cached_tokens,
      u.cache_read_input_tokens,
      u.cached_tokens,
      u.prompt_cache_hit_tokens,
      u.billing_usage?.claude_usage?.cache_read_input_tokens,
    ])
  );
  const created = maxPositiveInt(
    ...sources.flatMap((u) => [
      u.cache_creation_input_tokens,
      u.input_tokens_details?.cache_write_tokens,
      u.billing_usage?.claude_usage?.cache_creation_input_tokens,
    ])
  );
  const isAnthropicUnbundled =
    rawIn !== undefined &&
    (primary.usage_semantic === 'anthropic' ||
      sources.some(
        (u) => u.prompt_tokens === undefined && (cached > 0 || created > 0) && u.cache_read_input_tokens !== undefined
      ));
  const inp = rawIn !== undefined ? (isAnthropicUnbundled ? rawIn + cached + created : rawIn) : undefined;
  if (inp === undefined && out === undefined && cached <= 0 && created <= 0) return null;
  return {
    inputTokens: inp,
    outputTokens: out,
    cachedTokens: cached > 0 ? cached : undefined,
    cacheWriteTokens: created > 0 ? created : undefined,
  };
}

export function mergeStreamUsage(acc, patch) {
  if (!patch) return acc;
  const next = acc
    ? { ...acc }
    : { inputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 };
  if (typeof patch.inputTokens === 'number' && Number.isFinite(patch.inputTokens) && patch.inputTokens >= (next.inputTokens || 0)) {
    next.inputTokens = patch.inputTokens;
  }
  if (typeof patch.outputTokens === 'number' && Number.isFinite(patch.outputTokens)) {
    if (typeof next.outputTokens !== 'number' || patch.outputTokens >= next.outputTokens) {
      next.outputTokens = patch.outputTokens;
    }
  }
  if (typeof patch.cachedTokens === 'number' && Number.isFinite(patch.cachedTokens) && patch.cachedTokens >= (next.cachedTokens || 0)) {
    next.cachedTokens = patch.cachedTokens;
  }
  if (typeof patch.cacheWriteTokens === 'number' && Number.isFinite(patch.cacheWriteTokens) && patch.cacheWriteTokens >= (next.cacheWriteTokens || 0)) {
    next.cacheWriteTokens = patch.cacheWriteTokens;
  }
  const hasAny =
    (next.inputTokens || 0) > 0 ||
    (typeof next.outputTokens === 'number' && next.outputTokens > 0) ||
    (next.cachedTokens || 0) > 0 ||
    (next.cacheWriteTokens || 0) > 0;
  if (!hasAny) return acc;
  if (typeof next.outputTokens !== 'number') delete next.outputTokens;
  return next;
}

export function formatUsageTokenSummary(u) {
  if (!u || typeof u !== 'object') return '';
  const hasIn = typeof u.inputTokens === 'number' && Number.isFinite(u.inputTokens) && u.inputTokens > 0;
  const hasOut = typeof u.outputTokens === 'number' && Number.isFinite(u.outputTokens) && !u.unknownOutputTokens;
  if (!hasIn && !(hasOut && u.outputTokens > 0)) return '';
  const inPart = `${u.inputTokens || 0}in${u.cachedTokens ? `(${u.cachedTokens}cached)` : ''}`;
  const outPart = hasOut ? `${u.outputTokens}${u.partialOutputTokens ? '+?' : ''}out` : '?out';
  return ` · tokens=${inPart}/${outPart}`;
}
