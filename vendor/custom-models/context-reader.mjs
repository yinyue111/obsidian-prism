// Obsidian Prism — Active Conversation Workspace & Transcript Tail Reader
// Strictly read-only; validates UUID cascadeId to prevent path traversal.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateWorkspaceRoot } from './workspace-tools.mjs';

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
    // Match "Active Workspaces:\n- /path/to/workspace" or "Command Working Directory: /path/to/workspace"
    const wsMatch =
      /Active Workspaces:\\n-\s*([^\n\\"]+)/.exec(headText) ||
      /Active Workspaces:\r?\n-\s*([^\r\n"]+)/.exec(headText) ||
      /Command Working Directory:\s*([^\r\n\\"]+)/.exec(headText);
    if (wsMatch && wsMatch[1]) {
      const candidate = wsMatch[1].trim();
      try {
        return validateWorkspaceRoot(candidate);
      } catch {}
    }
  } catch {} finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch {}
    }
  }
  return '';
}

export function resolveEffectiveWorkspace({ explicitWorkspace = '', candidateWorkspace = '', cascadeId = '', homeDir = os.homedir() } = {}) {
  for (const cand of [explicitWorkspace, candidateWorkspace]) {
    if (typeof cand === 'string' && cand.trim()) {
      try {
        const clean = cand.trim().replace(/^file:\/\//i, '');
        const decoded = decodeURIComponent(clean);
        return { ok: true, workspaceRoot: validateWorkspaceRoot(decoded), source: cand === explicitWorkspace ? 'explicit' : 'dom' };
      } catch {}
    }
  }
  const fromTranscript = extractWorkspaceFromTranscriptHead(cascadeId, homeDir);
  if (fromTranscript) {
    return { ok: true, workspaceRoot: fromTranscript, source: 'transcript' };
  }
  return { ok: false, workspaceRoot: '', source: 'none' };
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
      turns.push({
        role: roleRaw === 'user' ? 'user' : 'assistant',
        content: body.slice(0, 3000),
      });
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
