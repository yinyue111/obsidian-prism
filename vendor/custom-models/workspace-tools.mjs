// Obsidian Prism — Workspace File Sandbox Tools, Unified Diff Builder & Undo Snapshot Manager
// Strictly confined to the active workspace root; blocks symlinks, path traversal, and sensitive credentials.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlink, atomicWriteFileExclusiveSync } from '../../src/security/net-guard.mjs';
import { isSensitiveInlineDiffPath } from '../../src/daemon/inline-diff-filter.mjs';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'dist',
  'build',
  'out',
  '.venv',
  'venv',
  '__pycache__',
  '.bundle-cache',
  '.cache',
]);

const MAX_READ_BYTES = 512 * 1024;
const MAX_WRITE_BYTES = 512 * 1024;
const MAX_UNDO_ENTRIES = 32;

export const WORKSPACE_TOOL_DEFINITIONS = Object.freeze([
  Object.freeze({
    name: 'list_workspace_files',
    description: 'List files and directories inside the current project workspace.',
    parameters: {
      type: 'object',
      properties: {
        subPath: {
          type: 'string',
          description: 'Optional relative subdirectory inside workspace (default ".").',
        },
        maxDepth: {
          type: 'integer',
          description: 'Maximum directory traversal depth (1 to 4, default 2).',
        },
      },
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'search_in_workspace',
    description: 'Search for a text or regex pattern across source files in the workspace.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Text substring or regular expression pattern to search for.',
        },
        subPath: {
          type: 'string',
          description: 'Optional relative subdirectory or file path to narrow the search.',
        },
        isRegex: {
          type: 'boolean',
          description: 'Set true to treat query as a regular expression.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'read_workspace_file',
    description: 'Read UTF-8 text lines from a file inside the current workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative file path inside the workspace.',
        },
        startLine: {
          type: 'integer',
          description: '1-based start line number (default 1).',
        },
        endLine: {
          type: 'integer',
          description: '1-based inclusive end line number (default startLine + 249).',
        },
      },
      required: ['path'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'edit_workspace_file',
    description:
      'Replace an exact target block of text in an existing workspace file with replacement text.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative file path inside the workspace.',
        },
        target: {
          type: 'string',
          description: 'Exact existing text block to find and replace (include surrounding context lines).',
        },
        replacement: {
          type: 'string',
          description: 'Replacement text block.',
        },
      },
      required: ['path', 'target', 'replacement'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'write_workspace_file',
    description: 'Create a new file or replace the full contents of a file inside the workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative file path inside the workspace.',
        },
        content: {
          type: 'string',
          description: 'Full UTF-8 file contents to write.',
        },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
  }),
]);

export const READ_ONLY_WORKSPACE_TOOLS = new Set([
  'list_workspace_files',
  'search_in_workspace',
  'read_workspace_file',
]);

export const MUTATING_WORKSPACE_TOOLS = new Set([
  'edit_workspace_file',
  'write_workspace_file',
]);

function normCmp(p) {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

export function validateWorkspaceRoot(rawRoot) {
  if (typeof rawRoot !== 'string' || !rawRoot.trim()) {
    throw new Error('Workspace root directory is not set');
  }
  const resolved = path.resolve(rawRoot.trim());
  const parsed = path.parse(resolved);
  if (normCmp(resolved) === normCmp(parsed.root)) {
    throw new Error('Filesystem root cannot be used as a workspace');
  }
  const home = path.resolve(os.homedir());
  if (normCmp(resolved) === normCmp(home)) {
    throw new Error('User home directory itself cannot be used directly as a workspace');
  }
  const geminiDir = path.join(home, '.gemini');
  const geminiCmp = normCmp(geminiDir);
  const resCmp = normCmp(resolved);
  if (resCmp === geminiCmp || resCmp.startsWith(geminiCmp + path.sep)) {
    throw new Error('Protected .gemini configuration directory cannot be used as a workspace');
  }
  const st = fs.lstatSync(resolved);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`Invalid workspace directory: ${resolved}`);
  }
  return fs.realpathSync(resolved);
}

export function resolveSafeWorkspacePath(
  workspaceRoot,
  rawRelPath,
  { allowMissingLeaf = false, allowDirectory = false } = {}
) {
  const rootReal = validateWorkspaceRoot(workspaceRoot);
  const raw = String(rawRelPath || '.').trim().replace(/^file:\/\//i, '');
  if (!raw || raw.includes('\0')) {
    throw new Error('Invalid file path');
  }
  const candidate = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(rootReal, raw);
  const rootCmp = normCmp(rootReal);
  const candCmp = normCmp(candidate);
  if (candCmp !== rootCmp && !candCmp.startsWith(rootCmp + path.sep)) {
    throw new Error(`Path escapes workspace boundary: ${rawRelPath}`);
  }
  const relPosix = path.relative(rootReal, candidate).replace(/\\/g, '/');
  if (relPosix && isSensitiveInlineDiffPath(relPosix)) {
    throw new Error(`Access to sensitive or credential file blocked: ${relPosix}`);
  }
  let candStat = null;
  try {
    candStat = fs.lstatSync(candidate);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  if (candStat) {
    if (candStat.isSymbolicLink()) {
      throw new Error(`Refusing symbolic link path: ${relPosix || '.'}`);
    }
    const isDir = candStat.isDirectory();
    if (isDir && !allowDirectory) {
      throw new Error(`Expected a regular file path, got directory: ${relPosix || '.'}`);
    }
    assertNoSymlink(candidate, { expectDir: isDir });
    const realCand = fs.realpathSync(candidate);
    const realCmp = normCmp(realCand);
    if (realCmp !== rootCmp && !realCmp.startsWith(rootCmp + path.sep)) {
      throw new Error(`Resolved path escapes workspace boundary: ${rawRelPath}`);
    }
  } else {
    if (!allowMissingLeaf) {
      throw new Error(`Path not found: ${relPosix || '.'}`);
    }
    assertNoSymlink(candidate, { expectDir: false });
  }
  return { rootReal, absPath: candidate, relPath: relPosix || '.' };
}

export function buildCompactUnifiedDiff(relPath, beforeText, afterText, maxPreviewLines = 80) {
  const oldLines = beforeText === null ? [] : String(beforeText).replace(/\r\n/g, '\n').split('\n');
  const newLines = String(afterText).replace(/\r\n/g, '\n').split('\n');
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }
  let oldSuffix = oldLines.length - 1;
  let newSuffix = newLines.length - 1;
  while (
    oldSuffix >= prefix &&
    newSuffix >= prefix &&
    oldLines[oldSuffix] === newLines[newSuffix]
  ) {
    oldSuffix -= 1;
    newSuffix -= 1;
  }

  const ctxBefore = Math.max(0, prefix - 2);
  const oldEnd = Math.min(oldLines.length, oldSuffix + 3);
  const newEnd = Math.min(newLines.length, newSuffix + 3);
  const removedCount = Math.max(0, oldSuffix - prefix + 1);
  const addedCount = Math.max(0, newSuffix - prefix + 1);

  const out = [
    `--- a/${relPath}`,
    `+++ b/${relPath}`,
    `@@ -${ctxBefore + 1},${oldEnd - ctxBefore} +${ctxBefore + 1},${newEnd - ctxBefore} @@`,
  ];
  for (let i = ctxBefore; i < prefix; i++) out.push(` ${oldLines[i]}`);
  for (let i = prefix; i <= oldSuffix; i++) out.push(`-${oldLines[i]}`);
  for (let i = prefix; i <= newSuffix; i++) out.push(`+${newLines[i]}`);
  for (let i = oldSuffix + 1; i < oldEnd; i++) out.push(` ${oldLines[i]}`);

  const truncated = out.length > maxPreviewLines;
  const sliced = truncated ? [...out.slice(0, maxPreviewLines), `... (${out.length - maxPreviewLines} more diff lines)`] : out;
  return {
    diffText: sliced.join('\n'),
    addedLines: addedCount,
    removedLines: removedCount,
  };
}

export function executeReadOnlyWorkspaceTool(toolName, args = {}, workspaceRoot) {
  if (toolName === 'list_workspace_files') {
    const { rootReal, absPath } = resolveSafeWorkspacePath(workspaceRoot, args.subPath || '.', {
      allowMissingLeaf: false,
      allowDirectory: true,
    });
    if (!fs.statSync(absPath).isDirectory()) {
      throw new Error(`Not a directory: ${args.subPath}`);
    }
    const maxDepth = Math.max(1, Math.min(4, Number(args.maxDepth) || 2));
    const items = [];
    const walk = (dir, depth) => {
      if (depth > maxDepth || items.length >= 200) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (items.length >= 200) break;
        if (ent.isSymbolicLink() || IGNORED_DIRS.has(ent.name)) continue;
        const full = path.join(dir, ent.name);
        const rel = path.relative(rootReal, full).replace(/\\/g, '/');
        if (isSensitiveInlineDiffPath(rel)) continue;
        if (ent.isDirectory()) {
          items.push(`${rel}/`);
          walk(full, depth + 1);
        } else if (ent.isFile()) {
          items.push(rel);
        }
      }
    };
    walk(absPath, 1);
    return items.length > 0 ? items.join('\n') : '(empty directory)';
  }

  if (toolName === 'search_in_workspace') {
    const query = String(args.query || '').trim();
    if (!query) throw new Error('query is required');
    const { rootReal, absPath } = resolveSafeWorkspacePath(workspaceRoot, args.subPath || '.', {
      allowMissingLeaf: false,
      allowDirectory: true,
    });
    const matcher = args.isRegex
      ? new RegExp(query.slice(0, 180), 'i')
      : null;
    const needle = query.toLowerCase();
    const hits = [];

    const searchFile = (filePath) => {
      if (hits.length >= 60) return;
      const rel = path.relative(rootReal, filePath).replace(/\\/g, '/');
      if (isSensitiveInlineDiffPath(rel)) return;
      let st;
      try { st = fs.statSync(filePath); } catch { return; }
      if (!st.isFile() || st.size > MAX_READ_BYTES) return;
      let buf;
      try { buf = fs.readFileSync(filePath); } catch { return; }
      if (buf.subarray(0, 512).includes(0)) return; // skip binary
      const lines = buf.toString('utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length && hits.length < 60; i++) {
        const line = lines[i];
        const matched = matcher ? matcher.test(line) : line.toLowerCase().includes(needle);
        if (matched) {
          hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 180)}`);
        }
      }
    };

    const walk = (target) => {
      if (hits.length >= 60) return;
      let st;
      try { st = fs.lstatSync(target); } catch { return; }
      if (st.isSymbolicLink()) return;
      if (st.isFile()) {
        searchFile(target);
        return;
      }
      if (!st.isDirectory()) return;
      let entries = [];
      try { entries = fs.readdirSync(target, { withFileTypes: true }); } catch { return; }
      for (const ent of entries) {
        if (hits.length >= 60) break;
        if (ent.isSymbolicLink() || IGNORED_DIRS.has(ent.name)) continue;
        walk(path.join(target, ent.name));
      }
    };
    walk(absPath);
    return hits.length > 0 ? hits.join('\n') : `No matches found for "${query}".`;
  }

  if (toolName === 'read_workspace_file') {
    const { absPath, relPath } = resolveSafeWorkspacePath(workspaceRoot, args.path, { allowMissingLeaf: false });
    if (!fs.existsSync(absPath)) throw new Error(`File not found: ${relPath}`);
    const st = fs.statSync(absPath);
    if (!st.isFile()) throw new Error(`Not a regular file: ${relPath}`);
    if (st.size > MAX_READ_BYTES * 2) throw new Error(`File too large to read (${st.size} bytes): ${relPath}`);
    const raw = fs.readFileSync(absPath, 'utf8');
    const allLines = raw.split(/\r?\n/);
    const start = Math.max(1, Number(args.startLine) || 1);
    const end = Math.min(allLines.length, Math.max(start, Number(args.endLine) || start + 249));
    const slice = allLines.slice(start - 1, Math.min(end, start + 399));
    const numbered = slice.map((l, idx) => `${start + idx}: ${l}`).join('\n');
    return `File: ${relPath} (lines ${start}-${start + slice.length - 1} of ${allLines.length})\n${numbered}`;
  }

  throw new Error(`Unsupported read-only tool: ${toolName}`);
}

export function prepareWorkspaceMutation(toolName, args = {}, workspaceRoot) {
  const { absPath, relPath } = resolveSafeWorkspacePath(workspaceRoot, args.path, { allowMissingLeaf: true });
  if (relPath === '.') throw new Error('Target file path is required');
  const existed = fs.existsSync(absPath);
  const beforeContent = existed ? fs.readFileSync(absPath, 'utf8') : null;

  let afterContent = '';
  if (toolName === 'edit_workspace_file') {
    if (!existed || beforeContent === null) {
      throw new Error(`Cannot edit non-existent file: ${relPath}`);
    }
    const target = String(args.target ?? '');
    const replacement = String(args.replacement ?? '');
    if (!target) throw new Error('target block must be non-empty');
    if (!beforeContent.includes(target)) {
      const normBefore = beforeContent.replace(/\r\n/g, '\n');
      const normTarget = target.replace(/\r\n/g, '\n');
      if (!normBefore.includes(normTarget)) {
        throw new Error(`Target snippet not found in ${relPath}. Read the file first to get exact lines.`);
      }
      afterContent = normBefore.replace(normTarget, () => replacement.replace(/\r\n/g, '\n'));
    } else {
      afterContent = beforeContent.replace(target, () => replacement);
    }
  } else if (toolName === 'write_workspace_file') {
    afterContent = String(args.content ?? '');
  } else {
    throw new Error(`Unsupported mutation tool: ${toolName}`);
  }

  if (Buffer.byteLength(afterContent, 'utf8') > MAX_WRITE_BYTES) {
    throw new Error(`Modified content exceeds ${MAX_WRITE_BYTES} bytes safety cap`);
  }

  const diffInfo = buildCompactUnifiedDiff(relPath, beforeContent, afterContent);
  return {
    toolName,
    absPath,
    relPath,
    existed,
    beforeContent,
    afterContent,
    ...diffInfo,
  };
}

export class UndoSnapshotManager {
  constructor() {
    this._records = new Map();
  }

  applyAndRecord(prepared) {
    atomicWriteFileExclusiveSync(prepared.absPath, prepared.afterContent, 0o644);
    const undoId = `undo-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    if (this._records.size >= MAX_UNDO_ENTRIES) {
      const oldest = this._records.keys().next().value;
      if (oldest) this._records.delete(oldest);
    }
    this._records.set(undoId, {
      undoId,
      absPath: prepared.absPath,
      relPath: prepared.relPath,
      existed: prepared.existed,
      beforeContent: prepared.beforeContent,
      undone: false,
      createdAt: Date.now(),
    });
    return undoId;
  }

  undo(undoId) {
    const rec = this._records.get(String(undoId || '').trim());
    if (!rec) throw new Error('Undo snapshot not found or expired');
    if (rec.undone) throw new Error('This file edit has already been undone');
    assertNoSymlink(rec.absPath);
    if (!rec.existed || rec.beforeContent === null) {
      if (fs.existsSync(rec.absPath)) fs.unlinkSync(rec.absPath);
    } else {
      atomicWriteFileExclusiveSync(rec.absPath, rec.beforeContent, 0o644);
    }
    rec.undone = true;
    return { ok: true, undoId: rec.undoId, relPath: rec.relPath };
  }
}
