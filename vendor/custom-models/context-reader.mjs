// Obsidian Prism — Active Conversation Workspace & Transcript Tail Reader
// Strictly read-only; resolves workspace via explicit path, DOM fiber, transcript, or Gemini project registry.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWorkspaceRoot } from './workspace-tools.mjs';

function stripFileUriToPath(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!/^file:\/\//i.test(trimmed)) return trimmed.replace(/^\/+([A-Za-z]:[\\/])/, '$1');
  try {
    return fileURLToPath(trimmed);
  } catch {
    const normalized = /^file:\/\/\/?[A-Za-z](?:%3A|:)\//i.test(trimmed)
      ? `file:///${trimmed.replace(/^file:\/\/\/?/i, '').replace(/^([A-Za-z])%3A/i, '$1:')}`
      : trimmed;
    try {
      return fileURLToPath(normalized);
    } catch {
      const fallback = decodeURIComponent(trimmed.replace(/^file:\/\//i, ''));
      return /^\/[A-Za-z]:[\\/]/.test(fallback) ? fallback.slice(1) : fallback;
    }
  }
}

const CASCADE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TRANSCRIPT_SCAN_BYTES = 96 * 1024;

export function resolveTranscriptPathForCascade(cascadeId, homeDir = os.homedir()) {
  const id = String(cascadeId || '').trim();
  if (!CASCADE_UUID_RE.test(id)) return null;
  const candidate = path.join(
    path.resolve(homeDir),
    '.gemini',
    'antigravity',
    'brain',
    id,
    '.system_generated',
    'logs',
    'transcript.jsonl'
  );
  try {
    const st = fs.lstatSync(candidate);
    if (st.isSymbolicLink() || !st.isFile()) return null;
    return candidate;
  } catch {
    return null;
  }
}

export function extractWorkspaceFromTranscriptHead(cascadeId, homeDir = os.homedir()) {
  const transcriptPath = resolveTranscriptPathForCascade(cascadeId, homeDir);
  if (!transcriptPath) return '';
  let fd = -1;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(Math.min(32768, fs.fstatSync(fd).size));
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    const headText = buf.subarray(0, bytesRead).toString('utf8');
    const wsMatch =
      /Active Workspaces:\\n-\s*([^\n\\"]+)/.exec(headText) ||
      /Active Workspaces:\r?\n-\s*([^\r\n"]+)/.exec(headText) ||
      /Command Working Directory:\s*([^\r\n\\"]+)/.exec(headText);
    if (wsMatch && wsMatch[1]) {
      try {
        return validateWorkspaceRoot(wsMatch[1].trim());
      } catch {}
    }
  } catch {} finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch {}
    }
  }
  return '';
}

export function resolveWorkspaceFromWindowTitle(windowTitle = '', homeDir = os.homedir()) {
  const title = String(windowTitle || '').trim();
  if (!title) return '';
  // Antigravity window titles follow "<Conv Title> - <Project Name> - Antigravity" or "<Project Name> - Antigravity"
  const parts = title.split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return '';
  const agyIdx = parts.findLastIndex((p) => /^antigravity$/i.test(p));
  const candNames = [];
  if (agyIdx >= 1) candNames.push(parts[agyIdx - 1]);
  if (parts.length >= 2) candNames.push(parts[parts.length - 2]);
  const uniqueNames = [...new Set(candNames.filter(Boolean))];
  if (uniqueNames.length === 0) return '';

  // 1) Match against ~/.gemini/config/projects/*.json
  const projDir = path.join(path.resolve(homeDir), '.gemini', 'config', 'projects');
  try {
    if (fs.existsSync(projDir)) {
      for (const f of fs.readdirSync(projDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(projDir, f), 'utf8'));
          const pName = String(parsed?.name || '').trim();
          if (!pName || !uniqueNames.some((n) => n.toLowerCase() === pName.toLowerCase())) continue;
          const resources = [
            ...(Array.isArray(parsed?.projectResources?.resources) ? parsed.projectResources.resources : []),
            parsed,
          ];
          for (const r of resources) {
            const rawUri = r?.folderUri || r?.gitFolder?.folderUri || '';
            if (rawUri && /^file:\/\//i.test(rawUri)) {
              return validateWorkspaceRoot(stripFileUriToPath(rawUri));
            }
          }
        } catch {}
      }
    }
  } catch {}

  // 2) Match against ~/.gemini/projects.json or common Desktop/Documents folders
  try {
    const pjPath = path.join(path.resolve(homeDir), '.gemini', 'projects.json');
    if (fs.existsSync(pjPath)) {
      const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
      for (const folderPath of Object.keys(pj?.projects || {})) {
        const base = path.basename(folderPath);
        if (uniqueNames.some((n) => n.toLowerCase() === base.toLowerCase())) {
          try { return validateWorkspaceRoot(folderPath); } catch {}
        }
      }
    }
  } catch {}

  for (const name of uniqueNames) {
    for (const parent of ['Desktop', 'Documents', 'Projects', 'code', 'workspace']) {
      const guess = path.join(path.resolve(homeDir), parent, name);
      try {
        if (fs.existsSync(guess)) return validateWorkspaceRoot(guess);
      } catch {}
    }
  }
  return '';
}

export function resolveEffectiveWorkspace({
  explicitWorkspace = '',
  candidateWorkspace = '',
  cascadeId = '',
  windowTitle = '',
  homeDir = os.homedir(),
} = {}) {
  if (typeof explicitWorkspace === 'string' && explicitWorkspace.trim()) {
    try {
      return {
        ok: true,
        workspaceRoot: validateWorkspaceRoot(stripFileUriToPath(explicitWorkspace)),
        source: 'explicit',
      };
    } catch (err) {
      return { ok: false, workspaceRoot: '', source: 'none', error: err?.message || String(err) };
    }
  }
  if (typeof candidateWorkspace === 'string' && candidateWorkspace.trim()) {
    try {
      return {
        ok: true,
        workspaceRoot: validateWorkspaceRoot(stripFileUriToPath(candidateWorkspace)),
        source: 'dom',
      };
    } catch {}
  }
  const fromTranscript = extractWorkspaceFromTranscriptHead(cascadeId, homeDir);
  if (fromTranscript) return { ok: true, workspaceRoot: fromTranscript, source: 'transcript' };
  const fromTitle = resolveWorkspaceFromWindowTitle(windowTitle, homeDir);
  if (fromTitle) return { ok: true, workspaceRoot: fromTitle, source: 'window-title' };
  return { ok: false, workspaceRoot: '', source: 'none' };
}

export function resolveOwnerCascadeForTask({
  explicitCascadeId = '',
  workspaceRoot = '',
  promptSnippet = '',
  homeDir = os.homedir(),
} = {}) {
  const cleanExplicit = String(explicitCascadeId || '').trim();
  if (CASCADE_UUID_RE.test(cleanExplicit)) return cleanExplicit;
  const brainDir = path.join(path.resolve(homeDir), '.gemini', 'antigravity', 'brain');
  let entries = [];
  try {
    if (!fs.existsSync(brainDir)) return '';
    const now = Date.now();
    for (const ent of fs.readdirSync(brainDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || !CASCADE_UUID_RE.test(ent.name)) continue;
      const logPath = path.join(brainDir, ent.name, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        const st = fs.lstatSync(logPath);
        if (!st.isSymbolicLink() && st.isFile() && now - st.mtimeMs < 12 * 3600 * 1000) {
          entries.push({ id: ent.name, logPath, size: st.size, mtimeMs: st.mtimeMs });
        }
      } catch {}
    }
  } catch {
    return '';
  }
  if (entries.length === 0) return '';
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const top = entries.slice(0, 12);
  const rawNeedle = String(promptSnippet || '').trim().slice(0, 32);
  const jsonNeedle = rawNeedle.length >= 6 ? JSON.stringify(rawNeedle).slice(1, -1) : '';
  if (jsonNeedle) {
    const recentCutoff = Date.now() - 180000;
    for (const item of top.slice(0, 6)) {
      if (item.mtimeMs < recentCutoff || item.size <= 0) continue;
      let fd = -1;
      try {
        const readLen = Math.min(item.size, 40960);
        fd = fs.openSync(item.logPath, 'r');
        const buf = Buffer.alloc(readLen);
        const n = fs.readSync(fd, buf, 0, readLen, Math.max(0, item.size - readLen));
        const tailStr = buf.subarray(0, n).toString('utf8');
        if (tailStr.includes(jsonNeedle) || tailStr.includes(rawNeedle)) return item.id;
      } catch {} finally {
        if (fd >= 0) { try { fs.closeSync(fd); } catch {} }
      }
    }
  }
  const normTargetWs = workspaceRoot ? path.resolve(stripFileUriToPath(workspaceRoot)) : '';
  if (normTargetWs) {
    const cmpTarget = process.platform === 'win32' ? normTargetWs.toLowerCase() : normTargetWs;
    for (const item of top) {
      const ws = extractWorkspaceFromTranscriptHead(item.id, homeDir);
      if (!ws) continue;
      const cmpWs = process.platform === 'win32' ? ws.toLowerCase() : ws;
      if (cmpTarget === cmpWs || cmpTarget.startsWith(cmpWs + path.sep) || cmpWs.startsWith(cmpTarget + path.sep)) {
        return item.id;
      }
    }
  }
  return '';
}

export function readTranscriptFallbackTurns(cascadeId, maxTurns = 6, homeDir = os.homedir()) {
  const transcriptPath = resolveTranscriptPathForCascade(cascadeId, homeDir);
  if (!transcriptPath) return [];
  let fd = -1;
  try {
    const size = fs.statSync(transcriptPath).size;
    if (size <= 0) return [];
    const readLen = Math.min(size, MAX_TRANSCRIPT_SCAN_BYTES);
    const offset = Math.max(0, size - readLen);
    fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(readLen);
    const n = fs.readSync(fd, buf, 0, readLen, offset);
    const text = buf.subarray(0, n).toString('utf8');
    const lines = text.split(/\r?\n/).filter(Boolean);
    const turns = [];
    for (let i = offset > 0 ? 1 : 0; i < lines.length; i++) {
      let row;
      try { row = JSON.parse(lines[i]); } catch { continue; }
      const roleRaw = String(row?.role || row?.type || '').toLowerCase();
      if (roleRaw !== 'user' && roleRaw !== 'model' && roleRaw !== 'assistant') continue;
      let body = '';
      if (typeof row.content === 'string') body = row.content;
      else if (Array.isArray(row.parts)) {
        body = row.parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).filter(Boolean).join('\n');
      }
      if (!body) continue;
      const reqMatch = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(body);
      if (reqMatch) body = reqMatch[1];
      body = body.trim();
      if (!body || body.startsWith('The following is a <SYSTEM_MESSAGE>')) continue;
      turns.push({ role: roleRaw === 'user' ? 'user' : 'assistant', content: body.slice(0, 3000) });
    }
    return turns.slice(-Math.max(1, Math.min(16, maxTurns)));
  } catch {
    return [];
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}
