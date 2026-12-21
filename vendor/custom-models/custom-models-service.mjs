// Obsidian Prism — Custom Third-Party Models Daemon Service (V2 Multi-Model Providers + AGY Skills/Tools)
// Zero external dependencies; clean-room implementation under GPL-3.0-only.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlink, atomicWriteFileExclusiveSync } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  CUSTOM_MODELS_SCHEMA_VERSION,
  MAX_CUSTOM_PROVIDERS,
  MAX_MODELS_PER_PROVIDER,
  PROVIDER_PRESETS,
  PROTOCOLS,
  REASONING_EFFORTS,
  normalizeProviderEntry,
  normalizeProviderModelItem,
  normalizeModelEntry,
  normalizeReasoningEffort,
  migrateParsedStoreToProviders,
  flattenProvidersToRuntimeModels,
  toPublicProviderEntry,
  toPublicModelEntry,
  serializeProvidersForExport,
  mergeImportedProviders,
} from './providers-catalog.mjs';
import { fetchProviderModels, streamProviderChat, clearLearnedModelMaxTokens } from './protocol-adapters.mjs';
import {
  UndoSnapshotManager,
  WorkspacePathLockManager,
  listQuickWorkspaceFileCandidates,
} from './workspace-tools.mjs';
import { resolveEffectiveWorkspace, readTranscriptFallbackTurns } from './context-reader.mjs';
import {
  composeAntigravitySystemPrompt,
  discoverAntigravityRules,
  discoverAntigravitySkills,
  discoverLocalMcpServers,
} from './agy-env.mjs';
import { runCustomModelAgentLoop } from './agent-loop.mjs';
import { compactConversationHistory, estimateConversationTokens, resolveModelContextWindow } from './context-compactor.mjs';
import {
  executeServiceDispatchTask,
  executeServiceParallelTasks,
  getServiceDispatchedTask,
  cancelServiceDispatchedTask,
  executeServiceAskModel,
  executeServiceCompareModels,
} from './task-dispatch-bridge.mjs';
import { loadCustomModelsVault, saveCustomModelsVault } from './cm-history-store.mjs';

const MAX_CONCURRENT_STREAMS = 8;
const MAX_IMPORT_JSON_BYTES = 256 * 1024;
const APPROVAL_TIMEOUT_MS = 10 * 60 * 1000;

export function resolveCustomModelsConfigPath(customPath = null) {
  if (typeof customPath === 'string' && customPath.trim()) return path.resolve(customPath.trim());
  const envPath =
    typeof process.env.PRISM_CUSTOM_MODELS_CONFIG_PATH === 'string'
      ? process.env.PRISM_CUSTOM_MODELS_CONFIG_PATH.trim()
      : '';
  if (envPath) return path.resolve(envPath);
  return path.join(os.homedir(), '.gemini', 'config', 'obsidian-prism-custom-models.json');
}

function formatHostContextSystemBlock(hostTurns = [], selectedSnippet = '') {
  const blocks = [];
  if (Array.isArray(hostTurns) && hostTurns.length > 0) {
    const formatted = hostTurns
      .slice(-16)
      .map((t) => `[${t.role === 'user' ? 'User' : 'Main Agent'}]:\n${String(t.content || t.text || '').trim().slice(0, 3200)}`)
      .filter(Boolean)
      .join('\n\n---\n\n');
    if (formatted) {
      blocks.push(
        `<active_antigravity_conversation_context>\nRecent turns from the active left-hand Antigravity conversation:\n\n${formatted}\n</active_antigravity_conversation_context>`
      );
    }
  }
  const sel = typeof selectedSnippet === 'string' ? selectedSnippet.trim().slice(0, 8000) : '';
  if (sel) blocks.push(`<user_highlighted_selection>\n${sel}\n</user_highlighted_selection>`);
  return blocks.join('\n\n');
}

export class CustomModelsService {
  constructor(opts = {}) {
    this._configPath = resolveCustomModelsConfigPath(opts.configPath || null);
    this._fetchImpl = opts.fetchImpl || null;
    this._dnsLookup = opts.dnsLookup || null;
    this._skipDnsLookup = Boolean(opts.skipDnsLookup);
    this._homeDir = opts.homeDir || os.homedir(); this._historyPath = opts.historyPath || '';
    this._logger = typeof opts.logger === 'function' ? opts.logger : () => {};
    this._store = null;
    this._storeStatSig = '';
    this._activeStreams = new Map();
    this._pendingApprovals = new Map();
    this._undoManager = new UndoSnapshotManager();
    this._pathLockManager = new WorkspacePathLockManager();
    this._liveBroadcaster = typeof opts.onExternalTaskEvent === 'function' ? opts.onExternalTaskEvent : null;
    this._disposed = false;
  }

  setLiveUiBroadcaster(fn) {
    this._liveBroadcaster = typeof fn === 'function' ? fn : null;
  }

  get configPath() {
    return this._configPath;
  }

  _loadStoreSync() {
    if (this._store) return this._store;
    try {
      const resolved = assertNoSymlink(this._configPath);
      if (!fs.existsSync(resolved)) {
        this._storeStatSig = 'missing';
        this._store = { schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION, activeModelId: '', providers: [] };
        return this._store;
      }
      const st = fs.statSync(resolved);
      const statSig = `${st.mtimeMs}:${st.size}`;
      const raw = fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '').trim();
      if (!raw) {
        this._storeStatSig = statSig;
        this._store = { schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION, activeModelId: '', providers: [] };
        return this._store;
      }
      const parsed = JSON.parse(raw);
      const { providers, migrated } = migrateParsedStoreToProviders(parsed);
      const flat = flattenProvidersToRuntimeModels(providers);
      let activeId = typeof parsed?.activeModelId === 'string' ? parsed.activeModelId.trim() : '';
      if (!activeId || !flat.some((m) => m.id === activeId && m.enabled)) {
        activeId = flat.find((m) => m.enabled)?.id || '';
      }
      this._store = { schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION, activeModelId: activeId, providers };
      this._storeStatSig = statSig;
      if (migrated) {
        try { this._persistStoreSync(); } catch {}
      }
    } catch (err) {
      if (err instanceof SyntaxError) try { const r = assertNoSymlink(this._configPath); fs.renameSync(r, `${r}.corrupt-${Date.now()}`); } catch {}
      this._logger(`[custom-models] load fallback: ${sanitizeSecretText(err?.message || err)}`);
      this._store = { schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION, activeModelId: '', providers: [] };
    }
    return this._store;
  }

  _persistStoreSync() {
    clearLearnedModelMaxTokens();
    const store = this._loadStoreSync();
    const flat = flattenProvidersToRuntimeModels(store.providers);
    if (!store.activeModelId || !flat.some((m) => m.id === store.activeModelId && m.enabled)) {
      store.activeModelId = flat.find((m) => m.enabled)?.id || '';
    }
    const payload = JSON.stringify(
      {
        schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION,
        activeModelId: store.activeModelId || '',
        providers: store.providers,
      },
      null,
      2
    );
    try { atomicWriteFileExclusiveSync(this._configPath, `${payload}\n`, 0o600); }
    catch (e) { this._store = null; this._storeStatSig = ''; throw e; }
    try {
      const st = fs.statSync(this._configPath);
      this._storeStatSig = `${st.mtimeMs}:${st.size}`;
    } catch { this._storeStatSig = ''; }
  }

  reloadFromDisk() {
    if (this._store && this._storeStatSig) {
      try {
        if (!fs.existsSync(this._configPath)) {
          if (this._storeStatSig === 'missing') return this.getPublicState();
        } else {
          const st = fs.statSync(this._configPath);
          if (`${st.mtimeMs}:${st.size}` === this._storeStatSig) return this.getPublicState();
        }
      } catch {}
    }
    this._store = null;
    this._storeStatSig = '';
    return this.getPublicState();
  }

  getPublicState() {
    const store = this._loadStoreSync();
    const providers = store.providers.map((p) => toPublicProviderEntry(p));
    const runtimeModels = flattenProvidersToRuntimeModels(store.providers);
    const models = runtimeModels.map((m) => toPublicModelEntry(m)).filter(Boolean);
    let activeModelId = store.activeModelId || '';
    if (!activeModelId || !models.some((m) => m.id === activeModelId && m.enabled)) {
      activeModelId = models.find((m) => m.enabled)?.id || '';
    }
    return {
      ok: true,
      schemaVersion: CUSTOM_MODELS_SCHEMA_VERSION,
      activeModelId,
      providers,
      models,
      presets: PROVIDER_PRESETS,
      protocols: PROTOCOLS,
      reasoningEfforts: REASONING_EFFORTS,
    };
  }

  saveProvider(input = {}) {
    const store = this._loadStoreSync();
    const targetId = String(input.id || '').trim();
    const idx = targetId ? store.providers.findIndex((p) => p.id === targetId) : -1;
    const existing = idx >= 0 ? store.providers[idx] : null;
    if (!existing && store.providers.length >= MAX_CUSTOM_PROVIDERS) {
      throw new Error(`Maximum of ${MAX_CUSTOM_PROVIDERS} providers reached`);
    }
    const saved = normalizeProviderEntry(input, existing);
    if (idx >= 0) store.providers[idx] = saved;
    else store.providers.push(saved);
    this._persistStoreSync();
    return { ...this.getPublicState(), savedProvider: toPublicProviderEntry(saved) };
  }

  deleteProvider(input = {}) {
    const id = String(input.id || '').trim();
    if (!id) throw new Error('Provider id is required');
    const store = this._loadStoreSync();
    const before = store.providers.length;
    store.providers = store.providers.filter((p) => p.id !== id);
    if (store.providers.length === before) throw new Error('Provider not found');
    this._persistStoreSync();
    return this.getPublicState();
  }

  addProviderModels(input = {}) {
    const store = this._loadStoreSync();
    const prov = store.providers.find((p) => p.id === String(input.providerId || '').trim());
    if (!prov) throw new Error('Please save the provider configuration first');
    const rawList = Array.isArray(input.modelIds)
      ? input.modelIds
      : String(input.modelIds || input.modelId || '')
          .split(/[\r\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
    if (rawList.length === 0) throw new Error('Enter or select at least one Model ID');
    const existingLower = new Set(prov.models.map((m) => m.modelId.toLowerCase()));
    let addedCount = 0;
    for (const rawId of rawList) {
      if (prov.models.length >= MAX_MODELS_PER_PROVIDER) break;
      const mid = String(rawId || '').trim();
      if (!mid || existingLower.has(mid.toLowerCase())) continue;
      prov.models.push(
        normalizeProviderModelItem(
          { modelId: mid, displayName: mid.replace(/^models\//, ''), enabled: true, reasoningEffort: input.reasoningEffort || 'high' },
          prov.preset
        )
      );
      existingLower.add(mid.toLowerCase());
      addedCount += 1;
    }
    prov.updatedAt = Date.now();
    this._persistStoreSync();
    return { ...this.getPublicState(), addedCount, savedProvider: toPublicProviderEntry(prov) };
  }

  updateProviderModel(input = {}) {
    const store = this._loadStoreSync();
    const modelKey = String(input.id || input.modelEntryId || '').trim();
    for (const prov of store.providers) {
      const m = prov.models.find((x) => x.id === modelKey);
      if (!m) continue;
      if (input.enabled !== undefined) m.enabled = Boolean(input.enabled);
      if (input.displayName !== undefined && String(input.displayName).trim()) {
        m.displayName = String(input.displayName).trim().slice(0, 96);
      }
      if (input.reasoningEffort !== undefined) {
        m.reasoningEffort = normalizeReasoningEffort(input.reasoningEffort, m.reasoningEffort);
      }
      m.updatedAt = Date.now();
      prov.updatedAt = Date.now();
      this._persistStoreSync();
      return { ...this.getPublicState(), savedProvider: toPublicProviderEntry(prov) };
    }
    throw new Error('Model not found');
  }

  batchToggleProviderModels(input = {}) {
    const store = this._loadStoreSync();
    const prov = store.providers.find((p) => p.id === String(input.providerId || '').trim());
    if (!prov) throw new Error('Provider not found');
    const flag = Boolean(input.enabled);
    for (const m of prov.models) {
      m.enabled = flag;
      m.updatedAt = Date.now();
    }
    prov.updatedAt = Date.now();
    this._persistStoreSync();
    return { ...this.getPublicState(), savedProvider: toPublicProviderEntry(prov) };
  }

  quickWorkspaceFiles(input = {}) {
    const ws = this.resolveWorkspace(input);
    if (!ws.ok || !ws.workspaceRoot) return { ok: true, files: [], workspaceRoot: '' };
    const files = listQuickWorkspaceFileCandidates(ws.workspaceRoot, input.query || '', 60);
    return { ok: true, workspaceRoot: ws.workspaceRoot, files };
  }

  deleteProviderModel(input = {}) {
    const store = this._loadStoreSync();
    const modelKey = String(input.id || '').trim();
    for (const prov of store.providers) {
      const before = prov.models.length;
      prov.models = prov.models.filter((m) => m.id !== modelKey);
      if (prov.models.length !== before) {
        prov.updatedAt = Date.now();
        this._persistStoreSync();
        return { ...this.getPublicState(), savedProvider: toPublicProviderEntry(prov) };
      }
    }
    throw new Error('Model not found');
  }

  // Legacy single-model helpers (group into matching Base URL provider or create one)
  saveModel(input = {}) {
    const store = this._loadStoreSync();
    const flat = flattenProvidersToRuntimeModels(store.providers);
    const existingFlat = input.id ? flat.find((m) => m.id === String(input.id).trim()) || null : null;
    const norm = normalizeModelEntry(input, existingFlat);

    if (existingFlat) {
      const oldProv = store.providers.find((p) => p.id === existingFlat.providerId);
      if (oldProv) oldProv.models = oldProv.models.filter((m) => m.id !== existingFlat.id);
    }
    let targetProv = store.providers.find(
      (p) => p.protocol === norm.protocol && p.baseUrl.toLowerCase() === norm.baseUrl.toLowerCase()
    );
    if (!targetProv) {
      targetProv = normalizeProviderEntry({
        preset: norm.provider,
        name: norm.providerName,
        protocol: norm.protocol,
        baseUrl: norm.baseUrl,
        apiKey: norm.apiKey,
        maxOutputTokens: norm.maxOutputTokens,
        systemPrompt: norm.systemPrompt,
        models: [],
      });
      store.providers.push(targetProv);
    } else {
      if (norm.apiKey) targetProv.apiKey = norm.apiKey;
      if (input.clearApiKey) targetProv.apiKey = '';
      targetProv.maxOutputTokens = norm.maxOutputTokens;
      if (input.systemPrompt !== undefined) targetProv.systemPrompt = norm.systemPrompt;
    }
    targetProv.models.push({
      id: norm.id,
      modelId: norm.modelId,
      displayName: norm.displayName,
      enabled: norm.enabled,
      reasoningEffort: norm.reasoningEffort,
      brand: norm.brand,
      updatedAt: Date.now(),
    });
    store.providers = store.providers.filter((p) => p.models.length > 0 || p.id === targetProv.id);
    this._persistStoreSync();
    return { ...this.getPublicState(), savedModel: toPublicModelEntry(norm) };
  }

  deleteModel(input = {}) {
    return this.deleteProviderModel(input);
  }

  toggleModel(input = {}) {
    const flat = flattenProvidersToRuntimeModels(this._loadStoreSync().providers);
    const cur = flat.find((m) => m.id === String(input.id || '').trim());
    if (!cur) throw new Error('Model not found');
    return this.updateProviderModel({ id: cur.id, enabled: input.enabled !== undefined ? Boolean(input.enabled) : !cur.enabled });
  }

  selectActiveModel(input = {}) {
    const id = String(input.id || '').trim();
    const store = this._loadStoreSync();
    if (!id) {
      store.activeModelId = '';
      this._persistStoreSync();
      return this.getPublicState();
    }
    const flat = flattenProvidersToRuntimeModels(store.providers);
    const target = flat.find((m) => m.id === id);
    if (!target) throw new Error('Model not found');
    if (store.activeModelId === id && target.enabled && input.reasoningEffort === undefined) {
      return this.getPublicState();
    }
    if (!target.enabled) this.updateProviderModel({ id, enabled: true });
    store.activeModelId = id;
    if (input.reasoningEffort !== undefined) {
      this.updateProviderModel({ id, reasoningEffort: input.reasoningEffort });
    } else {
      this._persistStoreSync();
    }
    return this.getPublicState();
  }

  exportSanitizedConfig() {
    return serializeProvidersForExport(this._loadStoreSync().providers);
  }

  importSanitizedConfig(input = {}) {
    const rawJson = typeof input.json === 'string' ? input.json.trim() : '';
    if (!rawJson || Buffer.byteLength(rawJson, 'utf8') > MAX_IMPORT_JSON_BYTES) {
      throw new Error('Invalid or oversized import payload');
    }
    const parsed = JSON.parse(rawJson);
    const { providers: incoming } = migrateParsedStoreToProviders(Array.isArray(parsed) ? { models: parsed } : parsed);
    if (!incoming || incoming.length === 0) throw new Error('No valid providers or models found in JSON');
    const store = this._loadStoreSync();
    const importedCount = mergeImportedProviders(store.providers, incoming);
    this._persistStoreSync();
    return { ...this.getPublicState(), importedCount };
  }

  _resolveEndpointDraft(input = {}) {
    const store = this._loadStoreSync();
    const existingProv =
      (input.providerId && store.providers.find((p) => p.id === input.providerId)) ||
      (input.id && store.providers.find((p) => p.id === input.id || p.models.some((m) => m.id === input.id))) ||
      null;
    const normProv = normalizeProviderEntry(
      {
        preset: input.preset || input.provider || existingProv?.preset || 'openai',
        protocol: input.protocol || existingProv?.protocol,
        baseUrl: input.baseUrl || existingProv?.baseUrl,
        apiKey: input.apiKey,
        clearApiKey: input.clearApiKey,
        maxOutputTokens: input.maxOutputTokens || existingProv?.maxOutputTokens || 32000,
      },
      existingProv
    );
    const activeInProv =
      (input.activeModelId || store.activeModelId) &&
      existingProv?.models?.find((m) => m.id === (input.activeModelId || store.activeModelId) && m.enabled !== false);
    const enabledInProv = existingProv?.models?.find((m) => m.enabled !== false);
    const probeModelId =
      String(input.modelId || '').trim() ||
      activeInProv?.modelId ||
      enabledInProv?.modelId ||
      existingProv?.models?.[0]?.modelId ||
      '';
    return { ...normProv, modelId: probeModelId || 'gpt-4.1-mini', hasConfiguredModel: Boolean(probeModelId) };
  }

  async fetchModels(input = {}) {
    const draft = this._resolveEndpointDraft(input);
    return fetchProviderModels(draft, {
      fetchImpl: this._fetchImpl,
      dnsLookup: this._dnsLookup,
      skipDnsLookup: this._skipDnsLookup,
      timeoutMs: 18000,
    });
  }

  async testConnection(input = {}) {
    const draft = this._resolveEndpointDraft(input);
    let modelToProbe = draft.modelId;
    if (!input.modelId && !draft.hasConfiguredModel) {
      try {
        const fetched = await fetchProviderModels(draft, {
          fetchImpl: this._fetchImpl,
          dnsLookup: this._dnsLookup,
          skipDnsLookup: this._skipDnsLookup,
          timeoutMs: 8000,
        });
        if (fetched.models?.length > 0 && !fetched.models.includes(modelToProbe)) {
          modelToProbe = fetched.models[0];
        }
      } catch {}
    }
    const res = await streamProviderChat(
      { ...draft, modelId: modelToProbe },
      [{ role: 'user', content: 'Reply with "OK" only.' }],
      {
        maxOutputTokens: 64,
        reasoningEffort: 'off',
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
      modelId: modelToProbe,
      replyPreview: sanitizeSecretText(String(res.content || res.reasoning || 'OK').trim()).slice(0, 120),
    };
  }

  resolveWorkspace(input = {}) {
    return resolveEffectiveWorkspace({
      explicitWorkspace: input.explicitWorkspace || input.workspaceRoot || '',
      candidateWorkspace: input.candidateWorkspace || '',
      cascadeId: input.cascadeId || '',
      windowTitle: input.windowTitle || '',
      homeDir: this._homeDir,
    });
  }

  listAntigravityEnvironment(input = {}) {
    const ws = this.resolveWorkspace(input);
    const skills = discoverAntigravitySkills({ workspaceRoot: ws.workspaceRoot, homeDir: this._homeDir });
    const rules = discoverAntigravityRules({ workspaceRoot: ws.workspaceRoot, homeDir: this._homeDir });
    const mcpServers = discoverLocalMcpServers({ homeDir: this._homeDir });
    return {
      ok: true,
      workspaceRoot: ws.workspaceRoot,
      skills: skills.map((s) => ({ name: s.name, description: s.description, source: s.source })),
      ruleCount: rules.length,
      mcpCount: mcpServers.length,
    };
  }

  resolveApproval(input = {}) {
    const approvalId = String(input.approvalId || '').trim();
    const pending = this._pendingApprovals.get(approvalId);
    if (!pending) return { ok: false, error: 'Approval request expired or already handled' };
    this._pendingApprovals.delete(approvalId);
    clearTimeout(pending.timer);
    if (pending.cleanupAbort) pending.cleanupAbort();
    const approved = input.approved === true;
    pending.resolve({ approved });
    return { ok: true, approvalId, approved };
  }

  undoFileEdit(input = {}) {
    return this._undoManager.undo(input.undoId);
  }

  undoBatchEdits(input = {}) {
    const ids = Array.isArray(input.undoIds) ? [...input.undoIds].reverse() : [];
    const reverted = [];
    const errors = [];
    for (const id of ids) {
      try {
        const r = this._undoManager.undo(id);
        if (r?.relPath) reverted.push(r.relPath);
      } catch (err) {
        errors.push(`${id}: ${sanitizeSecretText(err?.message || err)}`);
      }
    }
    return { ok: errors.length === 0, reverted, errors };
  }

  _findTargetModelFlexible(query = '') {
    const store = this._loadStoreSync();
    const enabled = flattenProvidersToRuntimeModels(store.providers).filter((m) => m.enabled);
    const q = String(query || '').trim().toLowerCase();
    if (!q) return enabled.find((m) => m.id === store.activeModelId) || enabled[0] || null;
    return (
      enabled.find((m) => m.id.toLowerCase() === q) ||
      enabled.find((m) => m.displayName.toLowerCase() === q) ||
      enabled.find((m) => m.modelId.toLowerCase() === q) ||
      enabled.find((m) => m.displayName.toLowerCase().includes(q) || m.modelId.toLowerCase().includes(q)) ||
      null
    );
  }

  async dispatchCodingTask(input = {}) {
    return await executeServiceDispatchTask(this, input);
  }

  async dispatchParallelTasks(input = {}) {
    return await executeServiceParallelTasks(this, input);
  }

  _waitForToolApproval(approvalId, signal) {
    return new Promise((resolve) => {
      let onAbort = null;
      const cleanupAbort = () => {
        if (signal && onAbort) {
          try { signal.removeEventListener('abort', onAbort); } catch {}
          onAbort = null;
        }
      };
      const cleanup = () => {
        cleanupAbort();
        const cur = this._pendingApprovals.get(approvalId);
        if (cur) {
          clearTimeout(cur.timer);
          this._pendingApprovals.delete(approvalId);
        }
      };
      const timer = setTimeout(() => { cleanup(); resolve({ approved: false, reason: 'timeout' }); }, APPROVAL_TIMEOUT_MS);
      if (typeof timer.unref === 'function') timer.unref();
      if (signal) {
        if (signal.aborted) { clearTimeout(timer); resolve({ approved: false, reason: 'aborted' }); return; }
        onAbort = () => { cleanup(); resolve({ approved: false, reason: 'aborted' }); };
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this._pendingApprovals.set(approvalId, { resolve, timer, cleanupAbort });
    });
  }

  async streamChat(input = {}, { onChunk = null } = {}) {
    if (this._disposed) throw new Error('Service disposed');
    if (this._activeStreams.size >= MAX_CONCURRENT_STREAMS) {
      throw new Error('Too many concurrent custom model streams; please wait or cancel an active stream');
    }
    const store = this._loadStoreSync();
    const flat = flattenProvidersToRuntimeModels(store.providers);
    const modelIdKey = String(input.id || input.activeModelId || store.activeModelId || '').trim();
    const entry = modelIdKey ? flat.find((m) => m.id === modelIdKey && m.enabled) : flat.find((m) => m.enabled);
    if (!entry) throw new Error('No enabled custom model configured; please add a model first');
    if (!entry.apiKey && !toPublicModelEntry(entry)?.keylessAllowed) {
      throw new Error(`API key not set for "${entry.providerName}". Open Provider Manager to enter your key.`);
    }

    const wsResolved = this.resolveWorkspace({ explicitWorkspace: input.workspaceRoot || '', candidateWorkspace: input.candidateWorkspace || '', cascadeId: input.cascadeId || '', windowTitle: input.windowTitle || '' });

    let hostTurns = Array.isArray(input.hostContextTurns) ? input.hostContextTurns : [];
    if (input.syncHostContext && hostTurns.length === 0 && input.cascadeId) {
      hostTurns = readTranscriptFallbackTurns(input.cascadeId, Number(input.hostContextLimit) || 8, this._homeDir);
    }
    const contextBlock = formatHostContextSystemBlock(
      input.syncHostContext === false ? [] : hostTurns,
      input.selectedSnippet || ''
    );

    const agySystem = composeAntigravitySystemPrompt({
      baseSystemPrompt: input.systemPrompt !== undefined ? input.systemPrompt : entry.systemPrompt,
      workspaceRoot: wsResolved.workspaceRoot,
      homeDir: this._homeDir,
      enableAgyPrompt: input.useAgyPrompt !== false,
      includeToolCatalogs: input.enableTools !== false, includeMcpCatalog: input.enableTools !== false && !input.readOnlyToolsOnly,
      pinnedSkillNames: Array.isArray(input.pinnedSkills) ? input.pinnedSkills : [],
    });
    const loopMessages = Array.isArray(input.messages)
      ? input.messages.map((m) => (m && typeof m === 'object' ? { ...m } : m))
      : [];
    let effectiveSys = agySystem;
    if (contextBlock) {
      let lastUserIdx = -1;
      for (let i = loopMessages.length - 1; i >= 0; i -= 1) {
        if (String(loopMessages[i]?.role || '').toLowerCase() === 'user') { lastUserIdx = i; break; }
      }
      if (lastUserIdx >= 0) {
        loopMessages[lastUserIdx].content = `${contextBlock}\n\n${loopMessages[lastUserIdx].content || ''}`.trim();
      } else {
        effectiveSys = [agySystem, contextBlock].filter(Boolean).join('\n\n');
      }
    }
    const effort =
      input.reasoningEffort !== undefined
        ? normalizeReasoningEffort(input.reasoningEffort, entry.reasoningEffort)
        : entry.reasoningEffort;

    const streamKey = String(input.streamId || `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const prev = this._activeStreams.get(streamKey);
    if (prev) { try { prev.abort(); } catch {} }
    const ac = new AbortController();
    this._activeStreams.set(streamKey, ac);

    try {
      let activeMessages = loopMessages;
      let compactionMeta = null;
      let scopeKey = String(input.cascadeId || wsResolved.workspaceRoot || 'global');
      if (input.autoCompact !== false && activeMessages.length >= 4 && estimateConversationTokens(activeMessages, effectiveSys) >= resolveModelContextWindow(entry).autoCompactThreshold) {
        const comp = await compactConversationHistory({
          entry, messages: activeMessages, systemPrompt: effectiveSys, mode: 'auto', workspaceRoot: wsResolved.workspaceRoot,
          signal: ac.signal, fetchImpl: this._fetchImpl, dnsLookup: this._dnsLookup, skipDnsLookup: this._skipDnsLookup,
        });
        if (comp.compacted) {
          activeMessages = comp.messages;
          scopeKey = `${scopeKey}|c${comp.afterTokens}`;
          compactionMeta = { mode: 'auto', summary: comp.summary, anchorContent: comp.anchorContent, compactedCount: comp.compactedCount, keptTailCount: comp.keptTailCount, beforeTokens: comp.beforeTokens, afterTokens: comp.afterTokens, windowTokens: comp.windowTokens };
        }
      }
      const res = await runCustomModelAgentLoop({
        entry,
        messages: activeMessages,
        systemPrompt: effectiveSys,
        sessionScopeKey: scopeKey,
        reasoningEffort: effort,
        maxOutputTokens: input.maxOutputTokens !== undefined ? Number(input.maxOutputTokens) : entry.maxOutputTokens,
        workspaceRoot: wsResolved.workspaceRoot,
        homeDir: this._homeDir,
        enableTools: input.enableTools !== false,
        readOnlyToolsOnly: Boolean(input.readOnlyToolsOnly),
        allowTerminal: input.allowTerminal !== false,
        allowedPaths: Array.isArray(input.allowedPaths) ? input.allowedPaths : null,
        pathLockManager: this._pathLockManager,
        writeMode: input.writeMode === 'auto' ? 'auto' : 'confirm',
        undoManager: this._undoManager,
        waitForApproval: typeof onChunk === 'function' ? (approvalId, sig) => this._waitForToolApproval(approvalId, sig) : null,
        maxToolSteps: input.maxToolSteps,
        signal: ac.signal,
        maxTotalTimeoutMs: input.maxTotalTimeoutMs,
        onChunk,
        fetchImpl: this._fetchImpl,
        dnsLookup: this._dnsLookup,
        skipDnsLookup: this._skipDnsLookup,
      });
      return { ...res, ...(compactionMeta ? { compaction: compactionMeta } : {}), id: entry.id, displayName: entry.displayName, reasoningEffort: effort, streamId: streamKey };
    } finally {
      if (this._activeStreams.get(streamKey) === ac) this._activeStreams.delete(streamKey);
    }
  }

  async compactChat(input = {}) {
    if (this._disposed) throw new Error('Service disposed');
    const store = this._loadStoreSync(), flat = flattenProvidersToRuntimeModels(store.providers);
    const modelIdKey = String(input.id || store.activeModelId || '').trim();
    const entry = modelIdKey ? flat.find((m) => m.id === modelIdKey && m.enabled) : flat.find((m) => m.enabled);
    if (!entry) throw new Error('No enabled custom model configured');
    const ws = this.resolveWorkspace({ explicitWorkspace: input.workspaceRoot || '', candidateWorkspace: input.candidateWorkspace || '', cascadeId: input.cascadeId || '', windowTitle: input.windowTitle || '' });
    const { messages: _omitted, ...compMeta } = await compactConversationHistory({ entry, messages: Array.isArray(input.messages) ? input.messages : [], mode: 'manual', focusHint: input.focusHint || '', workspaceRoot: ws.workspaceRoot, fetchImpl: this._fetchImpl, dnsLookup: this._dnsLookup, skipDnsLookup: this._skipDnsLookup });
    return { ok: true, ...compMeta };
  }

  cancelStream(input = {}) {
    const streamKey = String(input?.streamId || '').trim();
    if (streamKey) {
      const ac = this._activeStreams.get(streamKey);
      if (ac) {
        try { ac.abort(new Error('Cancelled by user')); } catch {}
        this._activeStreams.delete(streamKey);
        return { ok: true, cancelled: 1 };
      }
      return { ok: true, cancelled: 0 };
    }
    if (input?.all !== true) return { ok: true, cancelled: 0 };
    return this.cancelAllStreams();
  }

  cancelAllStreams() {
    let count = 0;
    for (const ac of this._activeStreams.values()) { try { ac.abort(new Error('Cancelled by user')); } catch {} count += 1; }
    this._activeStreams.clear();
    for (const [, p] of this._pendingApprovals.entries()) { clearTimeout(p.timer); p.cleanupAbort?.(); p.resolve({ approved: false }); }
    this._pendingApprovals.clear();
    if (this._dispatchedTasks instanceof Map) {
      for (const [taskId] of this._dispatchedTasks.entries()) {
        try { cancelServiceDispatchedTask(this, { taskId }); } catch {}
      }
    }
    return { ok: true, cancelled: count };
  }

  async handleAction(action, payload = {}, hooks = {}) {
    switch (action) {
      case 'get-state': return this.getPublicState();
      case 'reload': return this.reloadFromDisk();
      case 'save-provider': return this.saveProvider(payload);
      case 'delete-provider': return this.deleteProvider(payload);
      case 'add-provider-models': return this.addProviderModels(payload);
      case 'update-provider-model': return this.updateProviderModel(payload);
      case 'batch-toggle-models': return this.batchToggleProviderModels(payload);
      case 'delete-provider-model': return this.deleteProviderModel(payload);
      case 'save-model': return this.saveModel(payload);
      case 'delete-model': return this.deleteModel(payload);
      case 'toggle-model': return this.toggleModel(payload);
      case 'select-active': return this.selectActiveModel(payload);
      case 'fetch-models': return await this.fetchModels(payload);
      case 'test-model': return await this.testConnection(payload);
      case 'resolve-workspace': return this.resolveWorkspace(payload);
      case 'list-skills': return this.listAntigravityEnvironment(payload);
      case 'quick-files': return this.quickWorkspaceFiles(payload);
      case 'approve-tool': return this.resolveApproval(payload);
      case 'undo-edit': return this.undoFileEdit(payload);
      case 'undo-batch': return this.undoBatchEdits(payload);
      case 'ask-model': return await executeServiceAskModel(this, payload);
      case 'compare-models': return await executeServiceCompareModels(this, payload);
      case 'dispatch-task': return await this.dispatchCodingTask(payload);
      case 'dispatch-parallel': return await this.dispatchParallelTasks(payload);
      case 'get-dispatched-task': return await getServiceDispatchedTask(this, payload);
      case 'cancel-dispatched-task': return cancelServiceDispatchedTask(this, payload);
      case 'chat-stream': return await this.streamChat(payload, hooks);
      case 'compact-chat': return await this.compactChat(payload);
      case 'cancel-chat': return this.cancelStream(payload);
      case 'export-config': return this.exportSanitizedConfig();
      case 'import-config': return this.importSanitizedConfig(payload);
      case 'load-vault': return loadCustomModelsVault({ homeDir: this._homeDir, historyPath: this._historyPath });
      case 'save-vault': return saveCustomModelsVault(payload, { homeDir: this._homeDir, historyPath: this._historyPath });
      default: return { ok: false, error: `Unknown custom-models action: ${action}` };
    }
  }

  async dispose() {
    this._disposed = true;
    this.cancelAllStreams();
  }
}

export function createCustomModelsService(opts = {}) {
  return new CustomModelsService(opts);
}

export default createCustomModelsService;
