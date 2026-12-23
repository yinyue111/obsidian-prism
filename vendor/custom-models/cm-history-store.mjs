// Obsidian Prism — Custom Models Persistent History Vault Store (0600, symlink-safe, bounded LRU <= 600KB)
// Survives Antigravity ephemeral localhost port restarts across sessions.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlink, atomicWriteFileExclusiveSync } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';

export const HISTORY_STORE_FILENAME = 'obsidian-prism-cm-history.json';
export const MAX_VAULT_THREADS = 12;
export const MAX_VAULT_MSGS_PER_THREAD = 24;
export const MAX_VAULT_ARCHIVES = 24;
export const MAX_VAULT_BYTES = 600 * 1024;
export const DEFAULT_VAULT_CONTENT_CHARS = 32768;
export const DEFAULT_VAULT_REASONING_CHARS = 16384;
export const DEFAULT_VAULT_TOOL_EVENTS = 24;
const MAX_READ_BYTES = 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const DATA_IMAGE_RE = /data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi;

export function resolveCustomModelsHistoryPath({ homeDir = os.homedir(), historyPath = '' } = {}) {
  if (typeof historyPath === 'string' && historyPath.trim()) return path.resolve(historyPath.trim());
  const envPath = typeof process.env.PRISM_CUSTOM_MODELS_HISTORY_PATH === 'string'
    ? process.env.PRISM_CUSTOM_MODELS_HISTORY_PATH.trim()
    : '';
  if (envPath) return path.resolve(envPath);
  return path.join(homeDir || os.homedir(), '.gemini', 'config', HISTORY_STORE_FILENAME);
}

function cleanText(val, maxLen) {
  if (val == null) return '';
  const stripped = String(val).replace(DATA_IMAGE_RE, '[image omitted]');
  return sanitizeSecretText(stripped.slice(0, maxLen));
}

function sanitizeToolEvents(list, maxChars = DEFAULT_VAULT_CONTENT_CHARS, maxToolEvents = DEFAULT_VAULT_TOOL_EVENTS) {
  if (!Array.isArray(list)) return [];
  const scale = Math.max(0.05, Math.min(1, maxChars / 16000));
  const maxEv = Math.max(2, Math.min(maxToolEvents, Math.round(maxToolEvents * scale)));
  const dropVerbose = maxChars <= 1024;
  return list.slice(-maxEv).map((e) => {
    if (!e || typeof e !== 'object') return null;
    const out = {
      name: String(e.name || '').slice(0, 80),
      summary: cleanText(e.summary, Math.max(60, Math.round(240 * scale))),
      status: e.status === 'pending-approval' ? 'rejected' : String(e.status || '').slice(0, 32),
    };
    if (typeof e.relPath === 'string' && e.relPath) out.relPath = cleanText(e.relPath, 260);
    if (Number.isFinite(e.durationMs)) out.durationMs = e.durationMs;
    if (Number.isFinite(e.addedLines)) out.addedLines = e.addedLines;
    if (Number.isFinite(e.removedLines)) out.removedLines = e.removedLines;
    if (typeof e.undoId === 'string' && e.undoId) out.undoId = e.undoId.slice(0, 80);
    if (!dropVerbose && e.diffText) out.diffText = cleanText(e.diffText, Math.max(200, Math.round(3200 * scale)));
    if (e.commandPreview) out.commandPreview = cleanText(e.commandPreview, Math.max(80, Math.round(320 * scale)));
    if (!dropVerbose && e.outputPreview) out.outputPreview = cleanText(e.outputPreview, Math.max(100, Math.round(500 * scale)));
    if (e.undone) out.undone = true;
    return out;
  }).filter(Boolean);
}

function sanitizeMessage(m, maxChars, maxReasoning = Math.floor(maxChars / 2), maxToolEvents = DEFAULT_VAULT_TOOL_EVENTS) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const role = String(m.role || '').trim().toLowerCase();
  if (role !== 'user' && role !== 'assistant' && role !== 'system') return null;
  const scale = Math.max(0.05, Math.min(1, maxChars / 16000));
  const out = {
    role,
    content: cleanText(m.content, maxChars),
    reasoning: cleanText(m.reasoning, maxReasoning),
    toolEvents: sanitizeToolEvents(m.toolEvents, maxChars, maxToolEvents),
  };
  if (typeof m.modelLabel === 'string' && m.modelLabel) out.modelLabel = cleanText(m.modelLabel, 120);
  if (typeof m.effort === 'string' && m.effort) out.effort = m.effort.slice(0, 24);
  if (Number.isFinite(m.latencyMs)) out.latencyMs = m.latencyMs;
  if (m.usage && typeof m.usage === 'object' && !Array.isArray(m.usage)) {
    const u = {};
    for (const k of ['inputTokens', 'outputTokens', 'contextTokens', 'cachedTokens', 'cacheWriteTokens']) {
      if (Number.isFinite(m.usage[k])) u[k] = m.usage[k];
    }
    if (m.usage.unknownOutputTokens === true) u.unknownOutputTokens = true;
    if (m.usage.partialOutputTokens === true) u.partialOutputTokens = true;
    if (Object.keys(u).length) out.usage = u;
  }
  if (m.fromTask) out.fromTask = true;
  if (m.error) out.error = true;
  if (m.stopped) out.stopped = true;
  if (m.errorText) out.errorText = cleanText(m.errorText, Math.max(200, Math.round(1200 * scale)));
  if (m.compaction && typeof m.compaction === 'object' && !Array.isArray(m.compaction)) {
    out.compaction = {
      mode: String(m.compaction.mode || '').slice(0, 24),
      compactedCount: Number(m.compaction.compactedCount) || 0,
      keptTailCount: Number(m.compaction.keptTailCount) || 0,
      beforeTokens: Number(m.compaction.beforeTokens) || 0,
      afterTokens: Number(m.compaction.afterTokens) || 0,
      summary: cleanText(m.compaction.summary, Math.max(300, Math.round(8000 * scale))),
      anchorContent: cleanText(m.compaction.anchorContent, Math.max(300, Math.round(9000 * scale))),
    };
  }
  return out;
}

function sliceMessagesWithCompaction(arr, msgCap, charCap, reasonCap, toolCap) {
  if (!Array.isArray(arr)) return [];
  const sliced = arr.slice(-msgCap);
  if (arr.length > msgCap && !sliced.some((m) => m?.compaction)) {
    const cp = [...arr.slice(0, -msgCap)].reverse().find((m) => m?.compaction);
    if (cp && sliced.length) sliced[0] = cp;
  }
  return sliced.map((m) => sanitizeMessage(m, charCap, reasonCap, toolCap)).filter(Boolean);
}

export function sanitizeVaultData(input = {}, limits = {}) {
  const maxThreads = Math.min(MAX_VAULT_THREADS, Math.max(1, Number(limits.maxThreads) || MAX_VAULT_THREADS));
  const maxMsgs = Math.min(MAX_VAULT_MSGS_PER_THREAD, Math.max(1, Number(limits.maxMsgs) || MAX_VAULT_MSGS_PER_THREAD));
  const maxArchives = Math.min(MAX_VAULT_ARCHIVES, Math.max(1, Number(limits.maxArchives) || MAX_VAULT_ARCHIVES));
  const maxChars = Math.max(500, Number(limits.maxChars) || DEFAULT_VAULT_CONTENT_CHARS);
  const maxReasoning = Math.max(250, Number(limits.maxReasoning) || Math.floor(maxChars / 2));
  const maxToolEvents = Math.max(2, Math.min(DEFAULT_VAULT_TOOL_EVENTS, Number(limits.maxToolEvents) || DEFAULT_VAULT_TOOL_EVENTS));

  const threads = Object.create(null);
  const rawThreads = input?.threads && typeof input.threads === 'object' && !Array.isArray(input.threads) ? input.threads : {};
  const keys = Object.keys(rawThreads).filter((k) => k && !FORBIDDEN_KEYS.has(k)).slice(-maxThreads);
  for (const k of keys) {
    const cleanKey = cleanText(k, 160).trim();
    if (!cleanKey || FORBIDDEN_KEYS.has(cleanKey)) continue;
    const arr = sliceMessagesWithCompaction(rawThreads[k], maxMsgs, maxChars, maxReasoning, maxToolEvents);
    if (arr.length > 0) threads[cleanKey] = arr;
  }

  const rawArch = Array.isArray(input?.archives) ? input.archives : [];
  const archives = [];
  for (const a of rawArch.slice(0, maxArchives)) {
    if (!a || typeof a !== 'object' || !a.id || !Array.isArray(a.messages)) continue;
    const msgs = sliceMessagesWithCompaction(a.messages, maxMsgs, maxChars, maxReasoning, maxToolEvents);
    if (!msgs.length) continue;
    archives.push({
      id: cleanText(a.id, 80),
      title: cleanText(a.title || 'Session', 100),
      model: cleanText(a.model || '', 100),
      updatedAt: Number.isFinite(a.updatedAt) ? a.updatedAt : Date.now(),
      messages: msgs,
    });
  }
  return { version: 1, updatedAt: Date.now(), threads: { ...threads }, archives };
}

const VAULT_READ_FAILED = Symbol('vault_read_failed');

function readExistingVaultSafe(filePath) {
  let resolved = '';
  try {
    resolved = assertNoSymlink(filePath);
    if (!fs.existsSync(resolved)) return null;
    const st = fs.lstatSync(resolved);
    if (!st.isFile() || st.size > MAX_READ_BYTES) return VAULT_READ_FAILED;
    const raw = fs.readFileSync(resolved, 'utf8').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    if (err instanceof SyntaxError && resolved) {
      try { const safe = assertNoSymlink(resolved); fs.renameSync(safe, `${safe}.corrupt-${Date.now()}`); } catch {}
      return null;
    }
    return VAULT_READ_FAILED;
  }
}

function mergeVaultWithDisk(payload = {}, disk = null) {
  const deletedThreads = new Set(
    Array.isArray(payload?.deletedThreads)
      ? payload.deletedThreads.map((k) => cleanText(k, 160).trim()).filter(Boolean)
      : []
  );
  const deletedArchives = new Set(
    Array.isArray(payload?.deletedArchives)
      ? payload.deletedArchives.map((id) => cleanText(id, 80)).filter(Boolean)
      : []
  );
  const clearArchives = payload?.clearArchives === true;
  const rawPayloadThreads =
    payload?.threads && typeof payload.threads === 'object' && !Array.isArray(payload.threads) ? payload.threads : {};
  const rawDiskThreads =
    disk?.threads && typeof disk.threads === 'object' && !Array.isArray(disk.threads) ? disk.threads : {};

  const payloadCleanKeys = new Set();
  for (const k of Object.keys(rawPayloadThreads)) {
    const ck = cleanText(k, 160).trim();
    if (ck) payloadCleanKeys.add(ck);
  }
  const mergedThreads = Object.create(null);
  for (const k of Object.keys(rawDiskThreads)) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const ck = cleanText(k, 160).trim();
    if (!ck || FORBIDDEN_KEYS.has(ck) || deletedThreads.has(ck) || payloadCleanKeys.has(ck)) continue;
    mergedThreads[ck] = rawDiskThreads[k];
  }
  for (const k of Object.keys(rawPayloadThreads)) {
    if (!k || FORBIDDEN_KEYS.has(k)) continue;
    const ck = cleanText(k, 160).trim();
    if (!ck || FORBIDDEN_KEYS.has(ck) || deletedThreads.has(ck)) continue;
    const arr = rawPayloadThreads[k];
    if (Array.isArray(arr) && arr.length > 0) mergedThreads[ck] = arr;
  }

  const seenIds = new Set();
  const mergedArchives = [];
  const rawPayloadArch = Array.isArray(payload?.archives) ? payload.archives : [];
  for (const a of rawPayloadArch) {
    if (!a || typeof a !== 'object' || !a.id) continue;
    const cid = cleanText(a.id, 80);
    if (!cid || deletedArchives.has(cid) || seenIds.has(cid)) continue;
    seenIds.add(cid);
    mergedArchives.push(a);
  }
  if (!clearArchives && Array.isArray(disk?.archives)) {
    for (const a of disk.archives) {
      if (!a || typeof a !== 'object' || !a.id) continue;
      const cid = cleanText(a.id, 80);
      if (!cid || deletedArchives.has(cid) || seenIds.has(cid)) continue;
      seenIds.add(cid);
      mergedArchives.push(a);
    }
  }
  if (mergedArchives.length > 1) {
    mergedArchives.sort((a, b) => (Number(b?.updatedAt) || 0) - (Number(a?.updatedAt) || 0));
  }
  return { threads: mergedThreads, archives: mergedArchives };
}

export function loadCustomModelsVault(opts = {}) {
  const filePath = resolveCustomModelsHistoryPath(opts);
  let resolved = '';
  try {
    resolved = assertNoSymlink(filePath);
    if (!fs.existsSync(resolved)) return { ok: true, threads: {}, archives: [] };
    const st = fs.lstatSync(resolved);
    if (!st.isFile()) return { ok: false, error: 'vault_not_regular_file', threads: {}, archives: [] };
    if (st.size > MAX_READ_BYTES) return { ok: false, error: 'vault_exceeds_read_limit', threads: {}, archives: [] };
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    const clean = sanitizeVaultData(parsed);
    return { ok: true, threads: clean.threads, archives: clean.archives };
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, threads: {}, archives: [] };
    if (err instanceof SyntaxError && resolved) {
      try {
        const safe = assertNoSymlink(resolved);
        fs.renameSync(safe, `${safe}.corrupt-${Date.now()}`);
      } catch {}
    }
    return { ok: false, error: sanitizeSecretText(err?.message || String(err)), threads: {}, archives: [] };
  }
}

export function saveCustomModelsVault(payload = {}, opts = {}) {
  const filePath = resolveCustomModelsHistoryPath(opts);
  assertNoSymlink(filePath);
  const maxBytes =
    Number.isFinite(opts?.maxBytes) && opts.maxBytes > 0
      ? Math.min(MAX_VAULT_BYTES, Math.floor(opts.maxBytes))
      : MAX_VAULT_BYTES;
  const existingDisk = readExistingVaultSafe(filePath);
  if (existingDisk === VAULT_READ_FAILED) {
    return { ok: false, error: 'vault_read_failed' };
  }
  const merged = mergeVaultWithDisk(payload, existingDisk);
  const full = { maxMsgs: MAX_VAULT_MSGS_PER_THREAD, maxChars: DEFAULT_VAULT_CONTENT_CHARS, maxReasoning: DEFAULT_VAULT_REASONING_CHARS, maxToolEvents: DEFAULT_VAULT_TOOL_EVENTS };
  // Drop oldest threads/archives at full fidelity first, so delta saves never ratchet down
  // per-message quality on untouched active threads before the LRU tail is trimmed.
  const tiers = [
    { maxThreads: MAX_VAULT_THREADS, maxArchives: MAX_VAULT_ARCHIVES, ...full },
    { maxThreads: 8, maxArchives: 12, ...full },
    { maxThreads: 4, maxArchives: 6, ...full },
    { maxThreads: MAX_VAULT_THREADS, maxMsgs: 20, maxArchives: 20, maxChars: 16384, maxReasoning: 8192, maxToolEvents: 14 },
    { maxThreads: 10, maxMsgs: 16, maxArchives: 16, maxChars: 8192, maxReasoning: 4096, maxToolEvents: 10 },
    { maxThreads: 6, maxMsgs: 12, maxArchives: 10, maxChars: 4096, maxReasoning: 2048, maxToolEvents: 6 },
    { maxThreads: 4, maxMsgs: 8, maxArchives: 6, maxChars: 2048, maxReasoning: 1024, maxToolEvents: 4 },
    { maxThreads: 2, maxMsgs: 4, maxArchives: 3, maxChars: 1024, maxReasoning: 512, maxToolEvents: 2 },
  ];
  let json = '';
  for (const tier of tiers) {
    json = JSON.stringify(sanitizeVaultData(merged, tier));
    if (Buffer.byteLength(json, 'utf8') <= maxBytes) break;
  }
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > maxBytes) {
    return { ok: false, error: 'vault_over_budget', bytes };
  }
  atomicWriteFileExclusiveSync(filePath, `${json}\n`, 0o600);
  return { ok: true, bytes };
}
