// Obsidian Prism — Custom Third-Party Model Providers Catalog & Schema Validator
// Inspired by multi-provider catalog design; clean-room zero-dependency implementation under GPL-3.0-only.

export const CUSTOM_MODELS_SCHEMA_VERSION = 1;
export const MAX_CUSTOM_MODELS = 64;
export const MAX_MODEL_NAME_LEN = 96;
export const MAX_MODEL_ID_LEN = 160;
export const MAX_BASE_URL_LEN = 512;
export const MAX_API_KEY_LEN = 512;
export const MAX_SYSTEM_PROMPT_LEN = 16384;
export const MAX_CHAT_MESSAGES = 64;
export const MAX_CHAT_CONTENT_LEN = 131072;

export const PROTOCOLS = Object.freeze([
  'openai-completions',
  'anthropic-messages',
  'google-gemini',
  'ollama',
]);

const PROTOCOL_SET = new Set(PROTOCOLS);

export const PROVIDER_PRESETS = Object.freeze([
  Object.freeze({
    id: 'openai',
    name: 'OpenAI',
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
    defaultModelId: 'deepseek-chat',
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
    name: 'Custom OpenAI-Compatible',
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
  if (/\b(claude|anthropic|sonnet|opus|haiku)\b/.test(text)) return 'claude';
  if (/\bdeepseek\b/.test(text)) return 'deepseek';
  if (/\b(qwen|qwq|tongyi)\b/.test(text)) return 'qwen';
  if (/\bgemini\b/.test(text)) return 'gemini';
  if (/\b(gpt|o1|o3|o4|codex|openai)\b/.test(text)) return 'openai';
  if (/\bmistral|codestral\b/.test(text)) return 'mistral';
  if (/\bollama|llama\b/.test(text)) return 'ollama';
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
  // Enforce HTTPS for non-loopback endpoints unless explicitly local
  if (parsed.protocol === 'http:' && !isLoopbackUrl(trimmed)) {
    throw new Error('Plain HTTP is restricted to localhost / 127.0.0.1 loopback endpoints');
  }
  let clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  if (protocol === 'openai-completions') {
    clean = clean.replace(/\/chat\/completions$/i, '');
  } else if (protocol === 'anthropic-messages') {
    clean = clean.replace(/\/messages$/i, '');
  } else if (protocol === 'ollama') {
    clean = clean.replace(/\/api\/(?:chat|tags|generate)$/i, '');
  }
  return clean;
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

export function normalizeModelEntry(input, existingEntry = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid model configuration object');
  }
  const preset = getProviderPreset(input.provider || existingEntry?.provider || 'openai');
  const protocolRaw = String(input.protocol || existingEntry?.protocol || preset.protocol).trim();
  const protocol = PROTOCOL_SET.has(protocolRaw) ? protocolRaw : preset.protocol;

  const baseUrl = normalizeBaseUrl(
    input.baseUrl !== undefined ? input.baseUrl : existingEntry?.baseUrl || preset.defaultBaseUrl,
    protocol
  );

  const modelId = String(
    input.modelId !== undefined ? input.modelId : existingEntry?.modelId || ''
  )
    .trim()
    .slice(0, MAX_MODEL_ID_LEN);
  if (!modelId) {
    throw new Error('Model ID is required');
  }

  const displayNameRaw = String(
    input.displayName !== undefined ? input.displayName : existingEntry?.displayName || ''
  )
    .trim()
    .slice(0, MAX_MODEL_NAME_LEN);
  const displayName = displayNameRaw || `${preset.name.split(' ')[0]} · ${modelId.replace(/^models\//, '')}`.slice(0, MAX_MODEL_NAME_LEN);

  // Secret key resolution with strict cross-origin protection:
  // Reusing an existing stored key is ONLY allowed when baseUrl keeps the exact same origin.
  let apiKey = '';
  if (input.clearApiKey === true) {
    apiKey = '';
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    const candidate = input.apiKey.trim();
    if (candidate.length > MAX_API_KEY_LEN) {
      throw new Error('API key exceeds maximum allowed length');
    }
    if (!candidate.includes('••••')) {
      apiKey = candidate;
    } else if (existingEntry && isSameOriginUrl(baseUrl, existingEntry.baseUrl)) {
      apiKey = existingEntry.apiKey || '';
    }
  } else if (existingEntry && existingEntry.apiKey) {
    if (!isSameOriginUrl(baseUrl, existingEntry.baseUrl)) {
      throw new Error('Base URL origin changed; please re-enter the API key for the new endpoint');
    }
    apiKey = existingEntry.apiKey;
  }

  const keylessOk = preset.keylessAllowed || isLoopbackUrl(baseUrl);
  if (!apiKey && !keylessOk && input.allowEmptyKeyForDraft !== true) {
    throw new Error('API key is required for remote endpoints');
  }

  const maxTokensNum = Number(input.maxOutputTokens ?? existingEntry?.maxOutputTokens ?? 8192);
  const maxOutputTokens = Number.isFinite(maxTokensNum)
    ? Math.max(128, Math.min(131072, Math.trunc(maxTokensNum)))
    : 8192;

  const contextNum = Number(input.contextWindow ?? existingEntry?.contextWindow ?? 128000);
  const contextWindow = Number.isFinite(contextNum)
    ? Math.max(4096, Math.min(2097152, Math.trunc(contextNum)))
    : 128000;

  const tempNum = Number(input.temperature ?? existingEntry?.temperature ?? 0.7);
  const temperature = Number.isFinite(tempNum)
    ? Math.max(0, Math.min(2, Math.round(tempNum * 100) / 100))
    : 0.7;

  const systemPrompt = String(
    input.systemPrompt !== undefined ? input.systemPrompt : existingEntry?.systemPrompt || ''
  ).slice(0, MAX_SYSTEM_PROMPT_LEN);

  const enabled =
    input.enabled !== undefined
      ? Boolean(input.enabled)
      : existingEntry
      ? Boolean(existingEntry.enabled)
      : true;

  const idRaw = String(input.id || existingEntry?.id || '').trim();
  const id =
    idRaw && /^[a-z0-9][a-z0-9._-]{1,79}$/i.test(idRaw)
      ? idRaw
      : `cm-${sanitizeModelIdSlug(preset.id)}-${sanitizeModelIdSlug(modelId)}-${Date.now().toString(36).slice(-5)}`;

  return {
    id,
    provider: preset.id,
    protocol,
    displayName,
    modelId,
    baseUrl,
    apiKey,
    enabled,
    contextWindow,
    maxOutputTokens,
    temperature,
    systemPrompt,
    brand: inferBrandFromModel(preset.id, modelId, displayName),
    updatedAt: Date.now(),
  };
}

export function toPublicModelEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const hasApiKey = Boolean(entry.apiKey && String(entry.apiKey).trim());
  return {
    id: entry.id,
    provider: entry.provider || 'custom',
    protocol: entry.protocol || 'openai-completions',
    displayName: entry.displayName || entry.modelId,
    modelId: entry.modelId,
    baseUrl: entry.baseUrl,
    hasApiKey,
    maskedApiKey: hasApiKey ? maskApiKey(entry.apiKey) : '',
    keylessAllowed: isLoopbackUrl(entry.baseUrl) || getProviderPreset(entry.provider).keylessAllowed,
    enabled: entry.enabled !== false,
    contextWindow: entry.contextWindow || 128000,
    maxOutputTokens: entry.maxOutputTokens || 8192,
    temperature: typeof entry.temperature === 'number' ? entry.temperature : 0.7,
    systemPrompt: entry.systemPrompt || '',
    brand: entry.brand || inferBrandFromModel(entry.provider, entry.modelId, entry.displayName),
    updatedAt: entry.updatedAt || 0,
  };
}
