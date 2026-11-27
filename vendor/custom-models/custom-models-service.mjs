// Obsidian Prism — Custom Third-Party Models Daemon Service & Secure 0600 Credential Store
// Zero external dependencies; clean-room implementation under GPL-3.0-only.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlink, atomicWriteFileExclusiveSync } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  CUSTOM_MODELS_SCHEMA_VERSION,
  MAX_CUSTOM_MODELS,
  PROVIDER_PRESETS,
  PROTOCOLS,
  normalizeModelEntry,
  toPublicModelEntry,
} from './providers-catalog.mjs';
import { fetchProviderModels, streamProviderChat } from './protocol-adapters.mjs';

const MAX_CONCURRENT_STREAMS = 6;
const MAX_IMPORT_JSON_BYTES = 256 * 1024;

export function resolveCustomModelsConfigPath(customPath = null) {
  if (typeof customPath === 'string' && customPath.trim()) {
    return path.resolve(customPath.trim());
  }
  const envPath =
    typeof process.env.PRISM_CUSTOM_MODELS_CONFIG_PATH === 'string'
      ? process.env.PRISM_CUSTOM_MODELS_CONFIG_PATH.trim()
      : '';
  if (envPath) {
    return path.resolve(envPath);
  }
  return path.join(os.homedir(), '.gemini', 'config', 'obsidian-prism-custom-models.json');
}

function createEmptyStore() {
  return {
    schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION,
    activeModelId: '',
    models: [],
  };
}

export class CustomModelsService {
  constructor(opts = {}) {
    this._configPath = resolveCustomModelsConfigPath(opts.configPath || null);
    this._fetchImpl = opts.fetchImpl || null;
    this._dnsLookup = opts.dnsLookup || null;
    this._skipDnsLookup = Boolean(opts.skipDnsLookup);
    this._logger = typeof opts.logger === 'function' ? opts.logger : () => {};
    this._store = null;
    this._activeStreams = new Map();
    this._disposed = false;
  }

  get configPath() {
    return this._configPath;
  }

  _loadStoreSync() {
    if (this._store) return this._store;
    try {
      const resolved = assertNoSymlink(this._configPath);
      if (!fs.existsSync(resolved)) {
        this._store = createEmptyStore();
        return this._store;
      }
      const raw = fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '').trim();
      if (!raw) {
        this._store = createEmptyStore();
        return this._store;
      }
      const parsed = JSON.parse(raw);
      const rawList = Array.isArray(parsed?.models) ? parsed.models : [];
      const validModels = [];
      const seenIds = new Set();
      for (const item of rawList) {
        if (validModels.length >= MAX_CUSTOM_MODELS) break;
        try {
          const norm = normalizeModelEntry({ ...item, allowEmptyKeyForDraft: true });
          if (!seenIds.has(norm.id)) {
            seenIds.add(norm.id);
            validModels.push(norm);
          }
        } catch {}
      }
      let activeId = typeof parsed?.activeModelId === 'string' ? parsed.activeModelId.trim() : '';
      if (activeId && !validModels.some((m) => m.id === activeId && m.enabled !== false)) {
        activeId = validModels.find((m) => m.enabled !== false)?.id || '';
      }
      this._store = {
        schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION,
        activeModelId: activeId,
        models: validModels,
      };
    } catch (err) {
      this._logger(`[custom-models] load fallback: ${sanitizeSecretText(err?.message || err)}`);
      this._store = createEmptyStore();
    }
    return this._store;
  }

  _persistStoreSync() {
    const store = this._loadStoreSync();
    const payload = JSON.stringify(
      {
        schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION,
        activeModelId: store.activeModelId || '',
        models: store.models,
      },
      null,
      2
    );
    atomicWriteFileExclusiveSync(this._configPath, `${payload}\n`, 0o600);
  }

  reloadFromDisk() {
    this._store = null;
    return this.getPublicState();
  }

  getPublicState() {
    const store = this._loadStoreSync();
    const models = store.models.map((m) => toPublicModelEntry(m)).filter(Boolean);
    let activeModelId = store.activeModelId || '';
    if (!activeModelId || !models.some((m) => m.id === activeModelId && m.enabled)) {
      activeModelId = models.find((m) => m.enabled)?.id || '';
    }
    return {
      ok: true,
      schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION,
      activeModelId,
      models,
      presets: PROVIDER_PRESETS,
      protocols: PROTOCOLS,
    };
  }

  _resolveRuntimeModelForDraftOrSaved(input = {}) {
    const store = this._loadStoreSync();
    const existing = input.id ? store.models.find((m) => m.id === String(input.id).trim()) || null : null;
    if (!input.baseUrl && !input.provider && existing) {
      return existing;
    }
    const merged = normalizeModelEntry(
      {
        ...input,
        modelId: input.modelId || existing?.modelId || 'probe-model',
      },
      existing
    );
    return merged;
  }

  saveModel(input = {}) {
    const store = this._loadStoreSync();
    const targetId = typeof input.id === 'string' ? input.id.trim() : '';
    const existingIdx = targetId ? store.models.findIndex((m) => m.id === targetId) : -1;
    const existing = existingIdx >= 0 ? store.models[existingIdx] : null;

    if (!existing && store.models.length >= MAX_CUSTOM_MODELS) {
      throw new Error(`Maximum of ${MAX_CUSTOM_MODELS} custom models reached`);
    }

    const saved = normalizeModelEntry(input, existing);
    // Prevent displayName collisions cleanly
    if (existingIdx >= 0) {
      store.models[existingIdx] = saved;
    } else {
      store.models.push(saved);
    }

    if (saved.enabled && (!store.activeModelId || !store.models.some((m) => m.id === store.activeModelId && m.enabled))) {
      store.activeModelId = saved.id;
    } else if (!saved.enabled && store.activeModelId === saved.id) {
      store.activeModelId = store.models.find((m) => m.enabled)?.id || '';
    }

    this._persistStoreSync();
    return {
      ...this.getPublicState(),
      savedModel: toPublicModelEntry(saved),
    };
  }

  deleteModel(input = {}) {
    const id = String(input.id || '').trim();
    if (!id) throw new Error('Model id is required');
    const store = this._loadStoreSync();
    const before = store.models.length;
    store.models = store.models.filter((m) => m.id !== id);
    if (store.models.length === before) {
      throw new Error('Model not found');
    }
    if (store.activeModelId === id) {
      store.activeModelId = store.models.find((m) => m.enabled)?.id || '';
    }
    this._persistStoreSync();
    return this.getPublicState();
  }

  toggleModel(input = {}) {
    const id = String(input.id || '').trim();
    const store = this._loadStoreSync();
    const item = store.models.find((m) => m.id === id);
    if (!item) throw new Error('Model not found');
    item.enabled = input.enabled !== undefined ? Boolean(input.enabled) : !item.enabled;
    item.updatedAt = Date.now();
    if (!item.enabled && store.activeModelId === id) {
      store.activeModelId = store.models.find((m) => m.enabled)?.id || '';
    } else if (item.enabled && !store.activeModelId) {
      store.activeModelId = item.id;
    }
    this._persistStoreSync();
    return this.getPublicState();
  }

  selectActiveModel(input = {}) {
    const id = String(input.id || '').trim();
    const store = this._loadStoreSync();
    if (!id) {
      store.activeModelId = '';
      this._persistStoreSync();
      return this.getPublicState();
    }
    const target = store.models.find((m) => m.id === id);
    if (!target) throw new Error('Model not found');
    if (!target.enabled) {
      target.enabled = true;
      target.updatedAt = Date.now();
    }
    store.activeModelId = target.id;
    this._persistStoreSync();
    return this.getPublicState();
  }

  exportSanitizedConfig() {
    const store = this._loadStoreSync();
    const exportedModels = store.models.map((m) => ({
      provider: m.provider,
      protocol: m.protocol,
      displayName: m.displayName,
      modelId: m.modelId,
      baseUrl: m.baseUrl,
      enabled: m.enabled,
      contextWindow: m.contextWindow,
      maxOutputTokens: m.maxOutputTokens,
      temperature: m.temperature,
      systemPrompt: m.systemPrompt,
    }));
    return {
      ok: true,
      json: JSON.stringify(
        {
          schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          models: exportedModels,
        },
        null,
        2
      ),
      count: exportedModels.length,
    };
  }

  importSanitizedConfig(input = {}) {
    const rawJson = typeof input.json === 'string' ? input.json.trim() : '';
    if (!rawJson || Buffer.byteLength(rawJson, 'utf8') > MAX_IMPORT_JSON_BYTES) {
      throw new Error('Invalid or oversized import payload');
    }
    const parsed = JSON.parse(rawJson);
    const incoming = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.models) ? parsed.models : null;
    if (!incoming) throw new Error('Import JSON must contain a models array');

    const store = this._loadStoreSync();
    let importedCount = 0;
    for (const raw of incoming) {
      if (store.models.length >= MAX_CUSTOM_MODELS) break;
      const draft = normalizeModelEntry({
        ...raw,
        id: '',
        apiKey: '',
        allowEmptyKeyForDraft: true,
      });
      store.models.push(draft);
      importedCount += 1;
    }
    if (!store.activeModelId) {
      store.activeModelId = store.models.find((m) => m.enabled)?.id || '';
    }
    this._persistStoreSync();
    return {
      ...this.getPublicState(),
      importedCount,
    };
  }

  async fetchModels(input = {}) {
    const entry = this._resolveRuntimeModelForDraftOrSaved(input);
    return fetchProviderModels(entry, {
      fetchImpl: this._fetchImpl,
      dnsLookup: this._dnsLookup,
      skipDnsLookup: this._skipDnsLookup,
      timeoutMs: 18000,
    });
  }

  async testConnection(input = {}) {
    const entry = this._resolveRuntimeModelForDraftOrSaved(input);
    const res = await streamProviderChat(
      entry,
      [{ role: 'user', content: 'Reply with a brief "OK" only.' }],
      {
        maxOutputTokens: 64,
        temperature: 0,
        systemPrompt: '',
        fetchImpl: this._fetchImpl,
        dnsLookup: this._dnsLookup,
        skipDnsLookup: this._skipDnsLookup,
        timeoutMs: 25000,
      }
    );
    return {
      ok: true,
      latencyMs: res.latencyMs,
      modelId: res.modelId,
      replyPreview: sanitizeSecretText(String(res.content || res.reasoning || 'OK').trim()).slice(0, 120),
    };
  }

  async streamChat(input = {}, { onChunk = null } = {}) {
    if (this._disposed) throw new Error('Service disposed');
    if (this._activeStreams.size >= MAX_CONCURRENT_STREAMS) {
      throw new Error('Too many concurrent custom model streams; please wait or cancel an active stream');
    }
    const store = this._loadStoreSync();
    const modelIdKey = String(input.id || input.activeModelId || store.activeModelId || '').trim();
    const entry = modelIdKey
      ? store.models.find((m) => m.id === modelIdKey)
      : store.models.find((m) => m.enabled);
    if (!entry) {
      throw new Error('No enabled custom model configured; please add a model first');
    }
    if (!entry.apiKey && !toPublicModelEntry(entry)?.keylessAllowed) {
      throw new Error(`API key not set for "${entry.displayName}". Open Custom Models Manager to enter your key.`);
    }

    const streamKey = String(input.streamId || `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const prev = this._activeStreams.get(streamKey);
    if (prev) {
      try { prev.abort(); } catch {}
    }
    const ac = new AbortController();
    this._activeStreams.set(streamKey, ac);

    try {
      const res = await streamProviderChat(entry, input.messages, {
        systemPrompt: input.systemPrompt !== undefined ? input.systemPrompt : entry.systemPrompt,
        temperature: input.temperature !== undefined ? Number(input.temperature) : entry.temperature,
        maxOutputTokens: input.maxOutputTokens !== undefined ? Number(input.maxOutputTokens) : entry.maxOutputTokens,
        signal: ac.signal,
        onChunk,
        fetchImpl: this._fetchImpl,
        dnsLookup: this._dnsLookup,
        skipDnsLookup: this._skipDnsLookup,
      });
      return {
        ...res,
        id: entry.id,
        displayName: entry.displayName,
        streamId: streamKey,
      };
    } finally {
      if (this._activeStreams.get(streamKey) === ac) {
        this._activeStreams.delete(streamKey);
      }
    }
  }

  cancelStream(input = {}) {
    const streamKey = String(input.streamId || '').trim();
    if (streamKey) {
      const ac = this._activeStreams.get(streamKey);
      if (ac) {
        try { ac.abort(new Error('Cancelled by user')); } catch {}
        this._activeStreams.delete(streamKey);
        return { ok: true, cancelled: 1 };
      }
      return { ok: true, cancelled: 0 };
    }
    let count = 0;
    for (const ac of this._activeStreams.values()) {
      try { ac.abort(new Error('Cancelled by user')); } catch {}
      count += 1;
    }
    this._activeStreams.clear();
    return { ok: true, cancelled: count };
  }

  async handleAction(action, payload = {}, hooks = {}) {
    switch (action) {
      case 'get-state':
        return this.getPublicState();
      case 'reload':
        return this.reloadFromDisk();
      case 'save-model':
        return this.saveModel(payload);
      case 'delete-model':
        return this.deleteModel(payload);
      case 'toggle-model':
        return this.toggleModel(payload);
      case 'select-active':
        return this.selectActiveModel(payload);
      case 'fetch-models':
        return await this.fetchModels(payload);
      case 'test-model':
        return await this.testConnection(payload);
      case 'chat-stream':
        return await this.streamChat(payload, hooks);
      case 'cancel-chat':
        return this.cancelStream(payload);
      case 'export-config':
        return this.exportSanitizedConfig();
      case 'import-config':
        return this.importSanitizedConfig(payload);
      default:
        return { ok: false, error: `Unknown custom-models action: ${action}` };
    }
  }

  async dispose() {
    this._disposed = true;
    this.cancelStream();
  }
}

export function createCustomModelsService(opts = {}) {
  return new CustomModelsService(opts);
}

export default createCustomModelsService;
