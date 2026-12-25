// Obsidian Prism — Custom Third-Party Model Providers Catalog, Multi-Model Store & V1->V2 Migrator
// Clean-room zero-dependency implementation under GPL-3.0-only.

export const CUSTOM_MODELS_SCHEMA_VERSION = 2;
export const MAX_CUSTOM_PROVIDERS = 32;
export const MAX_MODELS_PER_PROVIDER = 64;
export const MAX_CUSTOM_MODELS = 128;
export const MAX_MODEL_NAME_LEN = 96;
export const MAX_MODEL_ID_LEN = 160;
export const MAX_BASE_URL_LEN = 512;
export const MAX_API_KEY_LEN = 512;
export const MAX_SYSTEM_PROMPT_LEN = 16384;
export const MAX_CHAT_MESSAGES = 200;
export const MAX_CHAT_CONTENT_LEN = 1048576;

export const PROTOCOLS = Object.freeze([
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
  'google-gemini',
  'ollama',
]);
const PROTOCOL_SET = new Set(PROTOCOLS);

export const REASONING_EFFORTS = Object.freeze(['off', 'low', 'medium', 'high', 'xhigh', 'max']);
const EFFORT_SET = new Set(REASONING_EFFORTS);

export function normalizeReasoningEffort(raw, fallback = 'high') {
  const v = String(raw || '').trim().toLowerCase();
  if (EFFORT_SET.has(v)) return v;
  return EFFORT_SET.has(fallback) ? fallback : 'high';
}

export const PROVIDER_PRESETS = Object.freeze([
  Object.freeze({
    id: 'openai',
    name: 'OpenAI / Compatible Relay',
    brand: 'openai',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModelId: 'gpt-4.1',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'anthropic',
    name: 'Anthropic Claude',
    brand: 'claude',
    protocol: 'anthropic-messages',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModelId: 'claude-sonnet-4-20250514',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'deepseek',
    name: 'DeepSeek',
    brand: 'deepseek',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModelId: 'deepseek-reasoner',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'google-gemini',
    name: 'Google Gemini API',
    brand: 'gemini',
    protocol: 'google-gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModelId: 'gemini-2.5-pro',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'openrouter',
    name: 'OpenRouter',
    brand: 'openrouter',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModelId: 'anthropic/claude-sonnet-4',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'ollama',
    name: 'Ollama (Local)',
    brand: 'ollama',
    protocol: 'ollama',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModelId: 'qwen2.5-coder:7b',
    keylessAllowed: true,
  }),
  Object.freeze({
    id: 'lmstudio',
    name: 'LM Studio / vLLM (Local)',
    brand: 'ollama',
    protocol: 'openai-completions',
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    defaultModelId: 'local-model',
    keylessAllowed: true,
  }),
  Object.freeze({
    id: 'dashscope',
    name: 'Qwen (DashScope)',
    brand: 'qwen',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModelId: 'qwen-max',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'siliconflow',
    name: 'SiliconFlow',
    brand: 'custom',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModelId: 'deepseek-ai/DeepSeek-V3',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'zhipu',
    name: 'Zhipu GLM',
    brand: 'custom',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModelId: 'glm-4-plus',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'mistral',
    name: 'Mistral AI',
    brand: 'mistral',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModelId: 'codestral-latest',
    keylessAllowed: false,
  }),
  Object.freeze({
    id: 'custom',
    name: 'Custom Relay / Gateway',
    brand: 'custom',
    protocol: 'openai-completions',
    defaultBaseUrl: 'https://api.example.com/v1',
    defaultModelId: '',
    keylessAllowed: false,
  }),
]);

const PRESET_BY_ID = new Map(PROVIDER_PRESETS.map((p) => [p.id, p]));

export function getProviderPreset(providerId) {
  const key = String(providerId || '').trim().toLowerCase();
  return PRESET_BY_ID.get(key) || PRESET_BY_ID.get('custom');
}

export function inferBrandFromModel(providerId, modelId = '', displayName = '') {
  const preset = PRESET_BY_ID.get(String(providerId || '').trim().toLowerCase());
  const text = `${modelId} ${displayName}`.toLowerCase();
  if (/(?:^|[\s/._-])(claude|anthropic|sonnet|opus|haiku)(?:$|[\s/._-\d])/.test(text)) return 'claude';
  if (/deepseek/.test(text)) return 'deepseek';
  if (/grok|xai/.test(text)) return 'grok';
  if (/qwen|qwq|tongyi/.test(text)) return 'qwen';
  if (/gemini/.test(text)) return 'gemini';
  if (/glm|zhipu|chatglm|kimi|moonshot|minimax/.test(text)) return 'glm';
  if (/(?:^|[\s/._-])(gpt|o1|o3|o4|codex|openai)(?:$|[\s/._-\d])/.test(text)) return 'openai';
  if (/mistral|codestral/.test(text)) return 'mistral';
  if (/ollama|llama/.test(text)) return 'ollama';
  if (preset && preset.brand) return preset.brand;
  return 'custom';
}

export function maskApiKey(rawKey) {
  const k = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!k) return '';
  if (k.length <= 8) return `${k.slice(0, 2)}••••`;
  const prefix = k.slice(0, Math.min(4, k.indexOf('-') > 0 ? k.indexOf('-') + 1 : 4));
  const suffix = k.slice(-4);
  return `${prefix}••••${suffix}`;
}

export function isLoopbackUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}

export function isSameOriginUrl(urlA, urlB) {
  try {
    const a = new URL(String(urlA || '').trim());
    const b = new URL(String(urlB || '').trim());
    return a.origin === b.origin;
  } catch {
    return false;
  }
}

export function normalizeBaseUrl(rawUrl, protocol = 'openai-completions') {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.length > MAX_BASE_URL_LEN) {
    throw new Error('Base URL is required and must be <= 512 characters');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid Base URL format');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Base URL must use https:// or http://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in Base URL are not permitted');
  }
  if (parsed.protocol === 'http:' && !isLoopbackUrl(trimmed)) {
    throw new Error('Plain HTTP is restricted to localhost / 127.0.0.1 loopback endpoints');
  }
  const cleanPath = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  let clean = `${parsed.origin}${cleanPath}`;
  if (protocol === 'openai-completions' || protocol === 'openai-responses') {
    clean = clean.replace(/\/(?:chat\/completions|responses)$/i, '');
    if (clean === parsed.origin) clean = `${clean}/v1`;
  } else if (protocol === 'anthropic-messages') {
    clean = clean.replace(/\/messages$/i, '');
    if (clean === parsed.origin) clean = `${clean}/v1`;
  } else if (protocol === 'ollama') {
    clean = clean.replace(/\/api\/(?:chat|tags|generate)$/i, '');
  }
  return clean;
}

export function inferProviderDisplayName(presetId, baseUrl, explicitName = '') {
  const trimmed = String(explicitName || '').trim().slice(0, MAX_MODEL_NAME_LEN);
  if (trimmed) return trimmed;
  const preset = getProviderPreset(presetId);
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    const defHost = new URL(preset.defaultBaseUrl).hostname.toLowerCase();
    if (host && host !== defHost && host !== 'api.example.com') {
      return host.replace(/^api\./, '');
    }
  } catch {}
  return preset.name.split(' / ')[0];
}

export function sanitizeModelIdSlug(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'model';
}

export function normalizeProviderModelItem(input = {}, presetId = 'custom', existingItem = null) {
  const modelId = String(input.modelId !== undefined ? input.modelId : existingItem?.modelId || '')
    .trim()
    .slice(0, MAX_MODEL_ID_LEN);
  if (!modelId) throw new Error('Model ID is required');
  const displayName = String(
    input.displayName !== undefined ? input.displayName : existingItem?.displayName || modelId.replace(/^models\//, '')
  )
    .trim()
    .slice(0, MAX_MODEL_NAME_LEN) || modelId;
  const enabled =
    input.enabled !== undefined ? Boolean(input.enabled) : existingItem ? existingItem.enabled !== false : true;
  const reasoningEffort = normalizeReasoningEffort(
    input.reasoningEffort !== undefined ? input.reasoningEffort : existingItem?.reasoningEffort,
    'high'
  );
  const idRaw = String(input.id || existingItem?.id || '').trim();
  const id =
    idRaw && /^[a-z0-9][a-z0-9._-]{1,79}$/i.test(idRaw)
      ? idRaw
      : `cm-${sanitizeModelIdSlug(presetId)}-${sanitizeModelIdSlug(modelId)}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    modelId,
    displayName,
    enabled,
    reasoningEffort,
    brand: inferBrandFromModel(presetId, modelId, displayName),
    updatedAt: Date.now(),
  };
}

export function normalizeProviderEntry(input = {}, existingProvider = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid provider configuration');
  }
  const preset = getProviderPreset(input.preset || input.provider || existingProvider?.preset || 'openai');
  const protocolRaw = String(input.protocol || existingProvider?.protocol || preset.protocol).trim();
  const protocol = PROTOCOL_SET.has(protocolRaw) ? protocolRaw : preset.protocol;
  const baseUrl = normalizeBaseUrl(
    input.baseUrl !== undefined ? input.baseUrl : existingProvider?.baseUrl || preset.defaultBaseUrl,
    protocol
  );
  const name = inferProviderDisplayName(
    preset.id,
    baseUrl,
    input.name !== undefined ? input.name : existingProvider?.name || ''
  );

  let apiKey = '';
  if (input.clearApiKey === true) {
    apiKey = '';
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    const candidate = input.apiKey.trim();
    if (candidate.length > MAX_API_KEY_LEN) throw new Error('API key exceeds maximum allowed length');
    if (!candidate.includes('••••')) {
      apiKey = candidate;
    } else if (existingProvider && isSameOriginUrl(baseUrl, existingProvider.baseUrl)) {
      apiKey = existingProvider.apiKey || '';
    }
  } else if (existingProvider && existingProvider.apiKey) {
    if (!isSameOriginUrl(baseUrl, existingProvider.baseUrl)) {
      throw new Error('Base URL origin changed; please re-enter the API key for the new endpoint');
    }
    apiKey = existingProvider.apiKey;
  }

  const keylessOk = preset.keylessAllowed || isLoopbackUrl(baseUrl);
  if (!apiKey && !keylessOk && input.allowEmptyKeyForDraft !== true) {
    throw new Error('API key is required for remote endpoints');
  }

  const maxTokensNum = Number(input.maxOutputTokens ?? existingProvider?.maxOutputTokens ?? 32000);
  const maxOutputTokens = Number.isFinite(maxTokensNum)
    ? Math.max(256, Math.min(262144, Math.trunc(maxTokensNum)))
    : 32000;

  const systemPrompt = String(
    input.systemPrompt !== undefined ? input.systemPrompt : existingProvider?.systemPrompt || ''
  ).slice(0, MAX_SYSTEM_PROMPT_LEN);

  const rawModels = Array.isArray(input.models)
    ? input.models
    : Array.isArray(existingProvider?.models)
    ? existingProvider.models
    : [];
  const existingById = new Map((existingProvider?.models || []).map((m) => [m.id, m]));
  const existingByModelId = new Map((existingProvider?.models || []).map((m) => [m.modelId, m]));
  const models = [];
  const seenModelIds = new Set();
  for (const rm of rawModels) {
    if (models.length >= MAX_MODELS_PER_PROVIDER) break;
    const mObj = typeof rm === 'string' ? { modelId: rm } : rm;
    if (!mObj || typeof mObj !== 'object') continue;
    const prev = (mObj.id && existingById.get(mObj.id)) || (mObj.modelId && existingByModelId.get(String(mObj.modelId).trim())) || null;
    try {
      const normM = normalizeProviderModelItem(mObj, preset.id, prev);
      const dedupeKey = normM.modelId.toLowerCase();
      if (!seenModelIds.has(dedupeKey)) {
        seenModelIds.add(dedupeKey);
        models.push(normM);
      }
    } catch {}
  }

  const idRaw = String(input.id || existingProvider?.id || '').trim();
  const id =
    idRaw && /^[a-z0-9][a-z0-9._-]{1,79}$/i.test(idRaw)
      ? idRaw
      : `prov-${sanitizeModelIdSlug(name)}-${Date.now().toString(36).slice(-5)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id,
    preset: preset.id,
    name,
    protocol,
    baseUrl,
    apiKey,
    maxOutputTokens,
    systemPrompt,
    models,
    updatedAt: Date.now(),
  };
}

// Backward-compatible single-model normalizer (used by direct callers & unit tests)
export function normalizeModelEntry(input, existingEntry = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid model configuration object');
  }
  const prov = normalizeProviderEntry(
    {
      preset: input.provider || existingEntry?.provider || 'openai',
      name: input.providerName || existingEntry?.providerName || '',
      protocol: input.protocol || existingEntry?.protocol,
      baseUrl: input.baseUrl !== undefined ? input.baseUrl : existingEntry?.baseUrl,
      apiKey: input.apiKey,
      clearApiKey: input.clearApiKey,
      allowEmptyKeyForDraft: input.allowEmptyKeyForDraft,
      maxOutputTokens: input.maxOutputTokens ?? existingEntry?.maxOutputTokens ?? 32000,
      systemPrompt: input.systemPrompt !== undefined ? input.systemPrompt : existingEntry?.systemPrompt || '',
      models: [
        {
          id: input.id || existingEntry?.id,
          modelId: input.modelId !== undefined ? input.modelId : existingEntry?.modelId,
          displayName: input.displayName !== undefined ? input.displayName : existingEntry?.displayName,
          enabled: input.enabled !== undefined ? input.enabled : existingEntry?.enabled,
          reasoningEffort: input.reasoningEffort ?? existingEntry?.reasoningEffort ?? 'high',
        },
      ],
    },
    existingEntry
      ? {
          preset: existingEntry.provider,
          protocol: existingEntry.protocol,
          baseUrl: existingEntry.baseUrl,
          apiKey: existingEntry.apiKey,
          maxOutputTokens: existingEntry.maxOutputTokens,
          systemPrompt: existingEntry.systemPrompt,
          models: [existingEntry],
        }
      : null
  );
  if (prov.models.length === 0) throw new Error('Model ID is required');
  const m = prov.models[0];
  return {
    id: m.id,
    providerId: prov.id,
    provider: prov.preset,
    providerName: prov.name,
    protocol: prov.protocol,
    displayName: m.displayName,
    modelId: m.modelId,
    baseUrl: prov.baseUrl,
    apiKey: prov.apiKey,
    enabled: m.enabled,
    reasoningEffort: m.reasoningEffort,
    maxOutputTokens: prov.maxOutputTokens,
    systemPrompt: prov.systemPrompt,
    brand: m.brand,
    updatedAt: prov.updatedAt,
  };
}

export function migrateParsedStoreToProviders(parsed) {
  if (Array.isArray(parsed?.providers)) {
    const out = [];
    const seen = new Set();
    for (const rawP of parsed.providers) {
      if (out.length >= MAX_CUSTOM_PROVIDERS) break;
      try {
        const p = normalizeProviderEntry({ ...rawP, allowEmptyKeyForDraft: true });
        if (!seen.has(p.id)) {
          seen.add(p.id);
          out.push(p);
        }
      } catch {}
    }
    return { providers: out, migrated: false };
  }

  // Migrate schemaVersion 1 flat models[] -> grouped providers[] by protocol + normalized Base URL
  const rawModels = Array.isArray(parsed?.models) ? parsed.models : [];
  const groupMap = new Map();
  for (const item of rawModels) {
    try {
      const norm = normalizeModelEntry({ ...item, allowEmptyKeyForDraft: true });
      const groupKey = `${norm.protocol}|${norm.baseUrl.toLowerCase()}`;
      let grp = groupMap.get(groupKey);
      if (!grp) {
        grp = {
          preset: norm.provider,
          name: inferProviderDisplayName(norm.provider, norm.baseUrl, ''),
          protocol: norm.protocol,
          baseUrl: norm.baseUrl,
          apiKey: norm.apiKey || '',
          maxOutputTokens: norm.maxOutputTokens || 32000,
          systemPrompt: norm.systemPrompt || '',
          models: [],
        };
        groupMap.set(groupKey, grp);
      } else {
        if (!grp.apiKey && norm.apiKey) grp.apiKey = norm.apiKey;
        if ((norm.maxOutputTokens || 0) > grp.maxOutputTokens) grp.maxOutputTokens = norm.maxOutputTokens;
        if (!grp.systemPrompt && norm.systemPrompt) grp.systemPrompt = norm.systemPrompt;
      }
      grp.models.push({
        id: norm.id,
        modelId: norm.modelId,
        displayName: norm.displayName,
        enabled: norm.enabled,
        reasoningEffort: norm.reasoningEffort || 'high',
      });
    } catch {}
  }

  const providers = [];
  for (const grp of groupMap.values()) {
    if (providers.length >= MAX_CUSTOM_PROVIDERS) break;
    try {
      providers.push(normalizeProviderEntry({ ...grp, allowEmptyKeyForDraft: true }));
    } catch {}
  }
  return { providers, migrated: rawModels.length > 0 };
}

export function flattenProvidersToRuntimeModels(providers = []) {
  const flat = [];
  for (const p of providers) {
    for (const m of p.models || []) {
      if (flat.length >= MAX_CUSTOM_MODELS) break;
      flat.push({
        id: m.id,
        providerId: p.id,
        provider: p.preset,
        providerName: p.name,
        protocol: p.protocol,
        displayName: m.displayName,
        modelId: m.modelId,
        baseUrl: p.baseUrl,
        apiKey: p.apiKey,
        enabled: m.enabled !== false,
        reasoningEffort: normalizeReasoningEffort(m.reasoningEffort, 'high'),
        maxOutputTokens: p.maxOutputTokens || 32000,
        systemPrompt: p.systemPrompt || '',
        brand: m.brand || inferBrandFromModel(p.preset, m.modelId, m.displayName),
        updatedAt: m.updatedAt || p.updatedAt || 0,
      });
    }
  }
  return flat;
}

export function toPublicProviderEntry(p) {
  const hasApiKey = Boolean(p.apiKey && String(p.apiKey).trim());
  return {
    id: p.id,
    preset: p.preset || 'custom',
    name: p.name || p.preset,
    protocol: p.protocol || 'openai-completions',
    baseUrl: p.baseUrl,
    hasApiKey,
    maskedApiKey: hasApiKey ? maskApiKey(p.apiKey) : '',
    keylessAllowed: isLoopbackUrl(p.baseUrl) || getProviderPreset(p.preset).keylessAllowed,
    maxOutputTokens: p.maxOutputTokens || 32000,
    systemPrompt: p.systemPrompt || '',
    models: (p.models || []).map((m) => ({
      id: m.id,
      modelId: m.modelId,
      displayName: m.displayName || m.modelId,
      enabled: m.enabled !== false,
      reasoningEffort: normalizeReasoningEffort(m.reasoningEffort, 'high'),
      brand: m.brand || inferBrandFromModel(p.preset, m.modelId, m.displayName),
    })),
  };
}

export function toPublicModelEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const hasApiKey = Boolean(entry.apiKey && String(entry.apiKey).trim());
  return {
    id: entry.id,
    providerId: entry.providerId || '',
    provider: entry.provider || 'custom',
    providerName: entry.providerName || entry.provider || 'Custom',
    protocol: entry.protocol || 'openai-completions',
    displayName: entry.displayName || entry.modelId,
    modelId: entry.modelId,
    baseUrl: entry.baseUrl,
    hasApiKey,
    maskedApiKey: hasApiKey ? maskApiKey(entry.apiKey) : '',
    keylessAllowed: isLoopbackUrl(entry.baseUrl) || getProviderPreset(entry.provider).keylessAllowed,
    enabled: entry.enabled !== false,
    reasoningEffort: normalizeReasoningEffort(entry.reasoningEffort, 'high'),
    maxOutputTokens: entry.maxOutputTokens || 32000,
    systemPrompt: entry.systemPrompt || '',
    brand: entry.brand || inferBrandFromModel(entry.provider, entry.modelId, entry.displayName),
    updatedAt: entry.updatedAt || 0,
  };
}

export function serializeProvidersForExport(providers = []) {
  const exportedProviders = providers.map((p) => ({
    preset: p.preset,
    name: p.name,
    protocol: p.protocol,
    baseUrl: p.baseUrl,
    maxOutputTokens: p.maxOutputTokens,
    systemPrompt: p.systemPrompt,
    models: (p.models || []).map((m) => ({
      modelId: m.modelId,
      displayName: m.displayName,
      enabled: m.enabled,
      reasoningEffort: m.reasoningEffort,
    })),
  }));
  return {
    ok: true,
    json: JSON.stringify({ schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION, exportedAt: new Date().toISOString(), providers: exportedProviders }, null, 2),
    count: exportedProviders.reduce((n, p) => n + p.models.length, 0),
  };
}

export function mergeImportedProviders(targetProviders, incomingProviders) {
  let importedCount = 0;
  for (const p of incomingProviders) {
    const existing = targetProviders.find((ep) => ep.protocol === p.protocol && ep.baseUrl.toLowerCase() === p.baseUrl.toLowerCase());
    if (existing) {
      const seenM = new Set((existing.models || []).map((m) => m.modelId.toLowerCase()));
      for (const m of p.models || []) {
        if (!seenM.has(m.modelId.toLowerCase())) {
          seenM.add(m.modelId.toLowerCase());
          existing.models.push(m);
          importedCount += 1;
        }
      }
      continue;
    }
    if (targetProviders.length >= MAX_CUSTOM_PROVIDERS) break;
    if (targetProviders.some((ep) => ep.id === p.id)) p.id = `${p.id}-${Math.random().toString(36).slice(2, 6)}`;
    p.apiKey = '';
    targetProviders.push(p);
    importedCount += p.models.length;
  }
  return importedCount;
}

export function buildAuthHeaders(protocol, apiKey, baseUrl = '') {
  const headers = { Accept: 'application/json' };
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (protocol === 'anthropic-messages') {
    headers['anthropic-version'] = '2023-06-01';
    if (key) {
      headers['x-api-key'] = key;
      if (baseUrl && !/api\.anthropic\.com/i.test(baseUrl)) headers.Authorization = `Bearer ${key}`;
    }
  } else if (protocol === 'google-gemini') {
    if (key) headers['x-goog-api-key'] = key;
  } else if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export function computeRetryDelayMs(resHeaders, errMsg, attemptIdx, isMockFetch, preferQuickStickySwitch = false) {
  if (isMockFetch) return 40 * (attemptIdx + 1);
  if (preferQuickStickySwitch && attemptIdx === 0) return 1200 + Math.floor(Math.random() * 250);
  let headerMs = 0;
  const raMs = resHeaders?.get?.('retry-after-ms');
  const ra = resHeaders?.get?.('retry-after');
  if (raMs && Number.isFinite(Number(raMs)) && Number(raMs) > 0) {
    headerMs = Math.min(30000, Math.ceil(Number(raMs)));
  } else if (ra) {
    const sec = Number(ra);
    if (Number.isFinite(sec) && sec > 0) headerMs = Math.min(30000, Math.ceil(sec * 1000));
    else {
      const parsedTs = Date.parse(ra);
      if (Number.isFinite(parsedTs) && parsedTs > Date.now()) headerMs = Math.min(30000, parsedTs - Date.now() + 250);
    }
  }
  let cooldownMs = 0;
  const txt = String(errMsg || '');
  const tsMatch = /最早\s*(\d{4}[/-]\d{1,2}[/-]\d{1,2}\s+\d{1,2}:\d{2}:\d{2})\s*恢复/.exec(txt);
  if (tsMatch) {
    const targetMs = new Date(tsMatch[1].replace(/-/g, '/')).getTime();
    if (Number.isFinite(targetMs) && targetMs > Date.now() && targetMs - Date.now() <= 35000) cooldownMs = targetMs - Date.now() + 450;
  } else {
    const secMatch = /retry (?:after|in)\s+(\d+(?:\.\d+)?)\s*s/i.exec(txt);
    if (secMatch && Number(secMatch[1]) > 0) cooldownMs = Math.min(30000, Math.ceil(Number(secMatch[1]) * 1000) + 250);
  }
  const base = [1500, 3500, 7500][Math.min(attemptIdx, 2)] + Math.floor(Math.random() * 350);
  return Math.max(800, cooldownMs || headerMs || base);
}
