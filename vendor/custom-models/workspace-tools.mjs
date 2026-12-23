// Obsidian Prism — Antigravity-Grade Tool Suite (Workspace Files, Terminal, Skills, Web Fetch & MCP)
// Confined to workspace root; zero AV redline flags; Unified Diff preview & Undo Snapshot Manager.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertNoSymlink,
  atomicWriteFileExclusiveSync,
  readResponseTextBounded,
  verifyOutboundUrlSafety,
} from '../../src/security/net-guard.mjs';
import { isSensitiveInlineDiffPath } from '../../src/daemon/inline-diff-filter.mjs';
import { resolveConfiguredProxyMode } from '../../src/daemon/llm-profiles-ops.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';

const IGNORED_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'out', 'coverage', 'target', '.nuxt', '.svelte-kit', '.turbo', '.venv', 'venv', '__pycache__', '.bundle-cache', '.cache']);

const MAX_READ_BYTES = 512 * 1024;
const MAX_READ_TOOL_OUTPUT_CHARS = 48000;
const MAX_WRITE_BYTES = 512 * 1024;
const MAX_UNDO_ENTRIES = 40;
const MAX_TERMINAL_OUTPUT_CHARS = 32000;
const DEFAULT_TERMINAL_TIMEOUT_MS = 60000;

export const WORKSPACE_TOOL_DEFINITIONS = Object.freeze([
  Object.freeze({
    name: 'list_workspace_files',
    description: 'List files and subdirectories inside the active project workspace.',
    parameters: {
      type: 'object',
      properties: {
        subPath: { type: 'string', description: 'Optional relative directory inside workspace (default ".").' },
        maxDepth: { type: 'integer', description: 'Traversal depth from 1 to 4 (default 2).' },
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
        query: { type: 'string', description: 'Substring or regex pattern to search for.' },
        subPath: { type: 'string', description: 'Optional relative folder or file path.' },
        isRegex: { type: 'boolean', description: 'Set true to treat query as regex.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'read_workspace_file',
    description: 'Read numbered UTF-8 lines from a file in the workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace.' },
        startLine: { type: 'integer', description: '1-based start line (default 1).' },
        endLine: { type: 'integer', description: '1-based end line (default startLine + 599, max 800 lines per call).' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'edit_workspace_file',
    description: 'Replace an exact target snippet in an existing workspace file with replacement text.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace.' },
        target: { type: 'string', description: 'Exact existing lines to replace.' },
        replacement: { type: 'string', description: 'New lines to insert in place of target.' },
      },
      required: ['path', 'target', 'replacement'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'write_workspace_file',
    description: 'Create a new file or replace full contents of a file in the workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace.' },
        content: { type: 'string', description: 'Full UTF-8 file contents to write.' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'delete_workspace_file',
    description: 'Delete an obsolete file inside the workspace (supports Undo rollback).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace to delete.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'run_terminal_command',
    description: 'Execute a shell command in the workspace directory (e.g. git, npm test, python, gcloud, skill scripts).',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command line to run in workspace root.' },
        cwdSubPath: { type: 'string', description: 'Optional relative subdirectory inside workspace.' },
        timeoutSec: { type: 'integer', description: 'Optional timeout in seconds (5 to 180, default 60).' },
      },
      required: ['command'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'load_skill',
    description: 'Load full SKILL.md instructions or a supporting reference/script file from an Antigravity skill.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name from <skills> list (e.g. "aiops", "gcloud", "bigquery-optimization").' },
        relativePath: { type: 'string', description: 'Optional file inside the skill folder (defaults to "SKILL.md").' },
      },
      required: ['name'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'fetch_web_url',
    description: 'Fetch and extract readable text from a public HTTP/HTTPS documentation or API URL.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'HTTP/HTTPS URL to fetch.' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  }),
  Object.freeze({
    name: 'call_mcp_tool',
    description: 'List tools/schemas or call a tool on a configured local Antigravity MCP server.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'call'], description: '"list" to inspect server tools/schema, or "call" to invoke a tool.' },
        serverName: { type: 'string', description: 'MCP server name from <mcp_servers>.' },
        toolName: { type: 'string', description: 'Tool name to inspect or invoke.' },
        arguments: { type: 'object', description: 'JSON arguments object when action is "call".' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  }),
]);

export const READ_ONLY_WORKSPACE_TOOLS = new Set(['list_workspace_files', 'search_in_workspace', 'read_workspace_file']);
export const MUTATING_WORKSPACE_TOOLS = new Set(['edit_workspace_file', 'write_workspace_file', 'delete_workspace_file']);

function normCmp(p) { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; }
function sha256Utf8(text) { return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex'); }
function countOccurrences(haystack, needle) { return needle ? haystack.split(needle).length - 1 : 0; }

function stripFileUri(rawInput) {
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

export function validateWorkspaceRoot(rawRoot) {
  if (typeof rawRoot !== 'string' || !rawRoot.trim()) {
    throw new Error('Workspace root directory is not set');
  }
  const resolved = path.resolve(stripFileUri(rawRoot));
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
    const relGem = path.relative(geminiDir, resolved).replace(/\\/g, '/');
    const isIsolatedBrainScratch =
      /^antigravity\/brain\/[a-z0-9_-]{8,64}\/scratch(?:\/[^/]+)*$/i.test(relGem) && !relGem.includes('/.');
    if (!isIsolatedBrainScratch) {
      throw new Error(
        'Protected .gemini configuration directory cannot be used as a workspace (only isolated brain/<id>/scratch directories are permitted)'
      );
    }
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
  const raw = stripFileUri(rawRelPath || '.');
  if (!raw || raw.includes('\0')) throw new Error('Invalid file path');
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
    if (candStat.isSymbolicLink()) throw new Error(`Refusing symbolic link path: ${relPosix || '.'}`);
    const isDir = candStat.isDirectory();
    if (isDir && !allowDirectory) throw new Error(`Expected a regular file path, got directory: ${relPosix || '.'}`);
    assertNoSymlink(candidate, { expectDir: isDir });
    const realCand = fs.realpathSync(candidate);
    const realCmp = normCmp(realCand);
    if (realCmp !== rootCmp && !realCmp.startsWith(rootCmp + path.sep)) {
      throw new Error(`Resolved path escapes workspace boundary: ${rawRelPath}`);
    }
  } else {
    if (!allowMissingLeaf) throw new Error(`Path not found: ${relPosix || '.'}`);
    assertNoSymlink(candidate, { expectDir: false });
  }
  return { rootReal, absPath: candidate, relPath: relPosix || '.' };
}

export function buildCompactUnifiedDiff(relPath, beforeText, afterText, maxPreviewLines = 80) {
  const oldLines = beforeText === null ? [] : String(beforeText).replace(/\r\n/g, '\n').split('\n');
  const newLines = afterText === null ? [] : String(afterText).replace(/\r\n/g, '\n').split('\n');
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
  let oldSuffix = oldLines.length - 1;
  let newSuffix = newLines.length - 1;
  while (oldSuffix >= prefix && newSuffix >= prefix && oldLines[oldSuffix] === newLines[newSuffix]) {
    oldSuffix -= 1;
    newSuffix -= 1;
  }
  const ctxBefore = Math.max(0, prefix - 2);
  const oldEnd = Math.min(oldLines.length, oldSuffix + 3);
  const newEnd = Math.min(newLines.length, newSuffix + 3);
  const removedCount = Math.max(0, oldSuffix - prefix + 1);
  const addedCount = Math.max(0, newSuffix - prefix + 1);

  const out = [
    `--- ${beforeText === null ? '/dev/null' : `a/${relPath}`}`,
    `+++ ${afterText === null ? '/dev/null' : `b/${relPath}`}`,
    `@@ -${ctxBefore + 1},${oldEnd - ctxBefore} +${ctxBefore + 1},${newEnd - ctxBefore} @@`,
  ];
  for (let i = ctxBefore; i < prefix; i++) out.push(` ${oldLines[i]}`);
  for (let i = prefix; i <= oldSuffix; i++) out.push(`-${oldLines[i]}`);
  for (let i = prefix; i <= newSuffix; i++) out.push(`+${newLines[i]}`);
  for (let i = oldSuffix + 1; i < oldEnd; i++) out.push(` ${oldLines[i]}`);

  const sliced = out.length > maxPreviewLines ? [...out.slice(0, maxPreviewLines), `... (${out.length - maxPreviewLines} more lines)`] : out;
  return { diffText: sliced.join('\n'), addedLines: addedCount, removedLines: removedCount };
}

const SKIP_SEARCH_FILE_RE = /\.(?:min\.(?:js|mjs|cjs|css)|map|lock)$/i;
const MAX_SEARCH_SCANNED_FILES = 1500;

function prepareWorkspaceSearch(args, workspaceRoot) {
  const query = String(args?.query || '').trim();
  if (!query) throw new Error('query is required');
  const { rootReal, absPath } = resolveSafeWorkspacePath(workspaceRoot, args?.subPath || '.', {
    allowMissingLeaf: false,
    allowDirectory: true,
  });
  let matcher = null;
  if (args?.isRegex) {
    if (query.length > 180 || /\)[+*{]|\\[1-9]/.test(query)) throw new Error('Unsafe regex pattern');
    try { matcher = new RegExp(query, 'i'); }
    catch (err) { throw new Error(`Invalid regex pattern: ${err.message}`); }
  }
  return { query, rootReal, absPath, matcher, needle: query.toLowerCase(), hits: [] };
}

function shouldSkipSearchRel(rel) {
  return isSensitiveInlineDiffPath(rel) || SKIP_SEARCH_FILE_RE.test(rel);
}

function collectBufferMatches(buf, rel, matcher, needle, hits) {
  if (buf.subarray(0, 512).includes(0)) return;
  const lines = buf.toString('utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length && hits.length < 60; i++) {
    if (matcher ? matcher.test(lines[i].slice(0, 1024)) : lines[i].toLowerCase().includes(needle)) {
      hits.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 180)}`);
    }
  }
}

export function executeReadOnlyWorkspaceTool(toolName, args = {}, workspaceRoot) {
  if (toolName === 'list_workspace_files') {
    const { rootReal, absPath } = resolveSafeWorkspacePath(workspaceRoot, args.subPath || '.', {
      allowMissingLeaf: false,
      allowDirectory: true,
    });
    if (!fs.statSync(absPath).isDirectory()) throw new Error(`Not a directory: ${args.subPath}`);
    const maxDepth = Math.max(1, Math.min(4, Number(args.maxDepth) || 2));
    const items = [];
    const walk = (dir, depth) => {
      if (depth > maxDepth || items.length >= 220) return;
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (items.length >= 220) break;
        if (ent.isSymbolicLink() || IGNORED_DIRS.has(ent.name)) continue;
        const full = path.join(dir, ent.name);
        const rel = path.relative(rootReal, full).replace(/\\/g, '/');
        if (isSensitiveInlineDiffPath(rel)) continue;
        if (ent.isDirectory()) { items.push(`${rel}/`); walk(full, depth + 1); }
        else if (ent.isFile()) items.push(rel);
      }
    };
    walk(absPath, 1);
    return items.length > 0 ? items.join('\n') : '(empty directory)';
  }

  if (toolName === 'search_in_workspace') {
    const { query, rootReal, absPath, matcher, needle, hits } = prepareWorkspaceSearch(args, workspaceRoot);
    let scannedFiles = 0;
    const walk = (target) => {
      if (hits.length >= 60 || scannedFiles >= MAX_SEARCH_SCANNED_FILES) return;
      let st;
      try { st = fs.lstatSync(target); } catch { return; }
      if (st.isSymbolicLink()) return;
      if (st.isFile()) {
        const rel = path.relative(rootReal, target).replace(/\\/g, '/');
        if (shouldSkipSearchRel(rel) || st.size > MAX_READ_BYTES) return;
        scannedFiles += 1;
        try { collectBufferMatches(fs.readFileSync(target), rel, matcher, needle, hits); } catch {}
        return;
      }
      if (!st.isDirectory()) return;
      let entries = [];
      try { entries = fs.readdirSync(target, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (hits.length >= 60 || scannedFiles >= MAX_SEARCH_SCANNED_FILES) break;
        if (ent.isSymbolicLink() || IGNORED_DIRS.has(ent.name)) continue;
        walk(path.join(target, ent.name));
      }
    };
    walk(absPath);
    return hits.length > 0 ? hits.join('\n') : `No matches found for "${query}" (scanned ${scannedFiles} files).`;
  }

  if (toolName === 'read_workspace_file') {
    const { absPath, relPath } = resolveSafeWorkspacePath(workspaceRoot, args.path, { allowMissingLeaf: false });
    const st = fs.statSync(absPath);
    if (!st.isFile()) throw new Error(`Not a regular file: ${relPath}`);
    if (st.size > MAX_READ_BYTES * 2) throw new Error(`File too large (${st.size} B): ${relPath}`);
    const allLines = fs.readFileSync(absPath, 'utf8').split(/\r?\n/);
    const start = Math.max(1, Math.trunc(Number(args.startLine) || 1));
    const rawEnd = Math.trunc(Number(args.endLine) || start + 599);
    if (allLines.length > 0 && start > allLines.length) return `File: ${relPath} has only ${allLines.length} lines (requested startLine=${start}).`;
    const end = Math.min(allLines.length, Math.max(start, rawEnd));
    const slice = allLines.slice(start - 1, Math.min(end, start + 799));
    const kept = [];
    let usedChars = 0, truncatedByChars = false;
    for (let idx = 0; idx < slice.length; idx += 1) {
      const formatted = `${start + idx}: ${slice[idx]}`;
      if (kept.length > 0 && usedChars + formatted.length + 1 > MAX_READ_TOOL_OUTPUT_CHARS) { truncatedByChars = true; break; }
      if (kept.length === 0 && formatted.length > MAX_READ_TOOL_OUTPUT_CHARS) { kept.push(`${formatted.slice(0, MAX_READ_TOOL_OUTPUT_CHARS)}...[line truncated]`); truncatedByChars = true; break; }
      kept.push(formatted); usedChars += formatted.length + 1;
    }
    const shownEnd = start + Math.max(0, kept.length - 1);
    const hint = truncatedByChars ? `\n...[output capped at ~${MAX_READ_TOOL_OUTPUT_CHARS} chars; pass startLine=${Math.min(allLines.length, shownEnd + 1)} and endLine to read more]...` : '';
    return `File: ${relPath} (lines ${start}-${shownEnd} of ${allLines.length})\n${kept.join('\n')}${hint}`;
  }

  throw new Error(`Unsupported read-only tool: ${toolName}`);
}

export async function executeReadOnlyWorkspaceToolAsync(toolName, args = {}, workspaceRoot) {
  if (toolName === 'search_in_workspace') {
    const { query, rootReal, absPath, matcher, needle, hits } = prepareWorkspaceSearch(args, workspaceRoot);
    let scannedFiles = 0;
    const walkAsync = async (target) => {
      if (hits.length >= 60 || scannedFiles >= MAX_SEARCH_SCANNED_FILES) return;
      let st;
      try { st = await fs.promises.lstat(target); } catch { return; }
      if (st.isSymbolicLink()) return;
      if (st.isFile()) {
        const rel = path.relative(rootReal, target).replace(/\\/g, '/');
        if (shouldSkipSearchRel(rel) || st.size > MAX_READ_BYTES) return;
        scannedFiles += 1;
        if (scannedFiles % 32 === 0) await new Promise((r) => setImmediate(r));
        try { collectBufferMatches(await fs.promises.readFile(target), rel, matcher, needle, hits); } catch {}
        return;
      }
      if (!st.isDirectory()) return;
      let entries = [];
      try { entries = await fs.promises.readdir(target, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (hits.length >= 60 || scannedFiles >= MAX_SEARCH_SCANNED_FILES) break;
        if (ent.isSymbolicLink() || IGNORED_DIRS.has(ent.name)) continue;
        await walkAsync(path.join(target, ent.name));
      }
    };
    await walkAsync(absPath);
    return hits.length > 0 ? hits.join('\n') : `No matches found for "${query}" (scanned ${scannedFiles} files).`;
  }
  return executeReadOnlyWorkspaceTool(toolName, args, workspaceRoot);
}

export function prepareWorkspaceMutation(toolName, args = {}, workspaceRoot) {
  const isDelete = toolName === 'delete_workspace_file';
  const { absPath, relPath } = resolveSafeWorkspacePath(workspaceRoot, args.path, { allowMissingLeaf: !isDelete });
  if (relPath === '.') throw new Error('Target file path is required');
  const existed = fs.existsSync(absPath);
  const stBefore = existed ? fs.statSync(absPath) : null;
  if (stBefore && stBefore.size > MAX_READ_BYTES) throw new Error(`Target file exceeds ${MAX_READ_BYTES} bytes safety cap`);
  const beforeMode = stBefore ? stBefore.mode & 0o777 : 0o644;
  const beforeContent = existed ? fs.readFileSync(absPath, 'utf8') : null;
  const beforeSha256 = existed ? sha256Utf8(beforeContent) : null;

  let afterContent = null;
  if (isDelete) {
    if (!existed) throw new Error(`File does not exist: ${relPath}`);
    afterContent = null;
  } else if (toolName === 'edit_workspace_file') {
    if (!existed || beforeContent === null) throw new Error(`Cannot edit non-existent file: ${relPath}`);
    if (typeof args.target !== 'string' || typeof args.replacement !== 'string') throw new Error('target and replacement strings are required');
    const target = args.target;
    const replacement = args.replacement;
    if (!target) throw new Error('target block must be non-empty');
    const exactCount = countOccurrences(beforeContent, target);
    if (exactCount > 1) {
      throw new Error(`Target snippet matched ${exactCount} locations in ${relPath}; include more surrounding context lines to make it unique.`);
    }
    if (exactCount === 1) {
      afterContent = beforeContent.replace(target, () => replacement);
    } else {
      const hadCrlfOnly = beforeContent.includes('\r\n') && !/(?<!\r)\n/.test(beforeContent);
      const normBefore = beforeContent.replace(/\r\n/g, '\n');
      const normTarget = target.replace(/\r\n/g, '\n');
      const normCount = countOccurrences(normBefore, normTarget);
      if (normCount === 0) {
        throw new Error(`Target snippet not found in ${relPath}. Read the file first to match exact lines.`);
      }
      if (normCount > 1) {
        throw new Error(`Target snippet matched ${normCount} locations in ${relPath}; include more surrounding context lines to make it unique.`);
      }
      const replacedLf = normBefore.replace(normTarget, () => replacement.replace(/\r\n/g, '\n'));
      afterContent = hadCrlfOnly ? replacedLf.replace(/\n/g, '\r\n') : replacedLf;
    }
  } else if (toolName === 'write_workspace_file') {
    if (typeof args.content !== 'string') throw new Error('content string is required for write_workspace_file');
    afterContent = args.content;
  } else {
    throw new Error(`Unsupported mutation tool: ${toolName}`);
  }

  if (afterContent !== null && Buffer.byteLength(afterContent, 'utf8') > MAX_WRITE_BYTES) {
    throw new Error(`Modified content exceeds ${MAX_WRITE_BYTES} bytes safety cap`);
  }

  const diffInfo = buildCompactUnifiedDiff(relPath, beforeContent, afterContent);
  return {
    toolName,
    absPath,
    relPath,
    existed,
    beforeMode,
    beforeSha256,
    beforeContent,
    afterContent,
    isDelete,
    ...diffInfo,
  };
}

export async function executeWorkspaceTerminalCommand({ command, cwdSubPath = '', timeoutSec, workspaceRoot, signal } = {}) {
  const cmdStr = String(command || '').trim();
  if (!cmdStr || cmdStr.length > 8192) throw new Error('Invalid or empty terminal command');
  if (/(?:^|[;&|]\s*)rm\s+-rf\s+\/(?:\s|$|\*)|\bmkfs\b|\bdd\s+if=.*of=\/dev\//i.test(cmdStr)) {
    throw new Error('Blocked catastrophic system-destructive command');
  }
  const { absPath: cwdDir } = resolveSafeWorkspacePath(workspaceRoot, cwdSubPath || '.', {
    allowMissingLeaf: false,
    allowDirectory: true,
  });
  if (!fs.statSync(cwdDir).isDirectory()) throw new Error(`cwdSubPath is not a directory: ${cwdSubPath}`);
  const effectiveTimeoutMs =
    timeoutSec !== undefined && Number.isFinite(Number(timeoutSec))
      ? Math.max(5000, Math.min(180000, Math.round(Number(timeoutSec) * 1000)))
      : DEFAULT_TERMINAL_TIMEOUT_MS;

  const shellBin =
    process.platform === 'win32'
      ? process.env.ComSpec || 'cmd.exe'
      : process.platform === 'darwin' && fs.existsSync('/bin/zsh')
      ? '/bin/zsh'
      : '/bin/sh';
  const shellArgs = process.platform === 'win32' ? ['/d', '/s', '/c', cmdStr] : ['-lc', cmdStr];

  if (signal?.aborted) return '[Aborted before spawn]';
  return new Promise((resolve) => {
    const isPosix = process.platform !== 'win32';
    const child = spawn(shellBin, shellArgs, {
      cwd: cwdDir,
      env: { ...process.env, PAGER: 'cat', GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: isPosix,
      windowsHide: true,
    });
    let out = '', timedOut = false, aborted = false, settled = false, killEscalateTimer = null, exitGraceTimer = null;
    const finish = (code, sigName) => {
      if (settled) return;
      settled = true;
      for (const t of [timer, killEscalateTimer, exitGraceTimer]) if (t) clearTimeout(t);
      if (signal) try { signal.removeEventListener('abort', onAbort); } catch {}
      const cleanOut = sanitizeSecretText(out.slice(0, MAX_TERMINAL_OUTPUT_CHARS)).trim();
      const statusHeader =
        aborted || signal?.aborted ? '[Aborted]' : timedOut ? `[Timed out after ${Math.round(effectiveTimeoutMs / 1000)}s]` : code === null ? `[Terminated by signal: ${sigName || 'SIGTERM'}]` : `[Exit code: ${code}]`;
      resolve(`${statusHeader}\n${cleanOut || '(no stdout/stderr output)'}`);
    };
    const armExitGrace = (code, sigName, ms) => {
      if (settled || exitGraceTimer) return;
      exitGraceTimer = setTimeout(() => { try { child.stdout?.destroy(); child.stderr?.destroy(); } catch {} finish(code, sigName); }, ms);
      if (typeof exitGraceTimer.unref === 'function') exitGraceTimer.unref();
    };
    const killProcessGroup = () => {
      try {
        if (isPosix && child.pid) process.kill(-child.pid, 'SIGTERM');
        else child.kill('SIGTERM');
      } catch {
        try { child.kill('SIGTERM'); } catch {}
      }
      if (!killEscalateTimer) {
        killEscalateTimer = setTimeout(() => {
          try { if (isPosix && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch {}
          armExitGrace(null, 'SIGKILL', 1500);
        }, 1500);
        if (typeof killEscalateTimer.unref === 'function') killEscalateTimer.unref();
      }
    };
    const append = (chunk) => {
      const rem = MAX_TERMINAL_OUTPUT_CHARS - out.length;
      if (rem > 0) out += (Buffer.isBuffer(chunk) ? chunk.subarray(0, rem * 4) : Buffer.from(String(chunk)).subarray(0, rem * 4)).toString('utf8');
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessGroup();
    }, effectiveTimeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    const onAbort = () => { aborted = true; killProcessGroup(); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      for (const t of [timer, killEscalateTimer, exitGraceTimer]) if (t) clearTimeout(t);
      if (signal) try { signal.removeEventListener('abort', onAbort); } catch {}
      resolve(`Command failed to spawn: ${sanitizeSecretText(err.message)}`);
    });
    child.on('exit', (code, sigName) => armExitGrace(code, sigName, 2000));
    child.on('close', finish);
  });
}

export async function fetchSafeWebUrl(rawUrl, { fetchImpl, dnsLookup, skipDnsLookup, signal, proxyMode, allowTunFakeIp, allowUnresolvedForProxy, networkInterfacesFn, platform } = {}) {
  if (signal?.aborted) throw signal.reason || new Error('Aborted');
  const url = String(rawUrl || '').trim();
  if (/^https?:\/\/(?:localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[?::1\]?|[^/:]*\.localhost)(?:[:/?#]|$)/i.test(url)) {
    throw new Error('Blocked SSRF target: loopback URLs are not permitted in fetch_web_url');
  }
  const rawMode = await resolveConfiguredProxyMode({ proxyMode }).catch(() => 'auto');
  await verifyOutboundUrlSafety(url, {
    dnsLookup, skipDnsLookup: Boolean(skipDnsLookup),
    allowUnresolvedForProxy: allowUnresolvedForProxy === true,
    proxyMode: proxyMode || (rawMode === 'direct' ? 'direct' : 'auto'),
    ...(allowTunFakeIp !== undefined ? { allowTunFakeIp } : {}),
    ...(networkInterfacesFn ? { networkInterfacesFn } : {}), ...(platform ? { platform } : {}),
  });
  const fn = fetchImpl || globalThis.fetch;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('Fetch timed out')), 15000);
  if (typeof timer.unref === 'function') timer.unref();
  const onAbort = () => ac.abort(signal?.reason || new Error('Aborted'));
  if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  try {
    const res = await fn(url, { method: 'GET', redirect: 'error', signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = (await readResponseTextBounded(res, 2 * 1024 * 1024)).slice(0, 128000);
    const text = raw
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return `URL: ${url}\n\n${text.slice(0, 24000)}`;
  } finally {
    clearTimeout(timer);
    if (signal) try { signal.removeEventListener('abort', onAbort); } catch {}
  }
}

const _quickFilesCache = new Map();

export function listQuickWorkspaceFileCandidates(workspaceRoot, query = '', limit = 80) {
  const rootReal = validateWorkspaceRoot(workspaceRoot);
  const q = String(query || '').trim().toLowerCase();
  const now = Date.now();
  let out = null;
  const cached = _quickFilesCache.get(rootReal);
  if (cached && now - cached.ts < 5000) {
    out = cached.files;
  } else {
    out = [];
    const walk = (dir, depth) => {
      if (depth > 4 || out.length >= 600) return;
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const ent of entries) {
        if (out.length >= 600) break;
        if (ent.isSymbolicLink() || IGNORED_DIRS.has(ent.name)) continue;
        const full = path.join(dir, ent.name);
        const rel = path.relative(rootReal, full).replace(/\\/g, '/');
        if (isSensitiveInlineDiffPath(rel)) continue;
        if (ent.isDirectory()) walk(full, depth + 1);
        else if (ent.isFile()) out.push(rel);
      }
    };
    walk(rootReal, 1);
    if (_quickFilesCache.size > 12) _quickFilesCache.clear();
    _quickFilesCache.set(rootReal, { ts: now, files: out });
  }
  const filtered = q ? out.filter((rel) => rel.toLowerCase().includes(q)) : out;
  return filtered.slice(0, Math.max(1, Math.min(120, limit)));
}

export function matchesAllowedWorkspacePaths(relPath, allowedPaths = null) {
  if (!Array.isArray(allowedPaths) || allowedPaths.length === 0) return true;
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  for (const rawPattern of allowedPaths) {
    const pat = String(rawPattern || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!pat || pat === '*' || pat === '**') return true;
    if (pat.endsWith('/**')) {
      const prefix = pat.slice(0, -3).replace(/\/+$/, '');
      if (cleanRel === prefix || cleanRel.startsWith(`${prefix}/`)) return true;
    } else if (pat.endsWith('/*')) {
      const prefix = pat.slice(0, -2).replace(/\/+$/, '');
      if (cleanRel.startsWith(`${prefix}/`) && !cleanRel.slice(prefix.length + 1).includes('/')) return true;
    } else if (pat.endsWith('/')) {
      if (cleanRel.startsWith(pat)) return true;
    } else if (pat.includes('*')) {
      const regexSrc = '^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*') + '$';
      if (new RegExp(regexSrc).test(cleanRel)) return true;
    } else if (cleanRel === pat || cleanRel.startsWith(`${pat}/`)) {
      return true;
    }
  }
  return false;
}

export class WorkspacePathLockManager {
  constructor() {
    this._queues = new Map();
  }

  async withLock(absPath, fn) {
    const key = normCmp(absPath);
    const prev = this._queues.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((r) => { release = r; });
    const chained = prev.then(() => gate);
    this._queues.set(key, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this._queues.get(key) === chained) this._queues.delete(key);
    }
  }
}

export class UndoSnapshotManager {
  constructor() {
    this._records = new Map();
  }

  applyAndRecord(prepared, { verifyUnchanged = false } = {}) {
    if (verifyUnchanged) {
      if (prepared.existed) {
        if (!fs.existsSync(prepared.absPath)) {
          throw new Error(`Conflict applying edit to ${prepared.relPath}: file was deleted while awaiting approval`);
        }
        const curSha = sha256Utf8(fs.readFileSync(prepared.absPath, 'utf8'));
        if (prepared.beforeSha256 && curSha !== prepared.beforeSha256) {
          throw new Error(`Conflict applying edit to ${prepared.relPath}: file changed on disk while awaiting approval`);
        }
      } else if (fs.existsSync(prepared.absPath)) {
        throw new Error(`Conflict creating ${prepared.relPath}: file was created on disk while awaiting approval`);
      }
    }

    const fileMode = prepared.beforeMode || 0o644;
    let afterSha256 = null;
    if (prepared.isDelete || prepared.afterContent === null) {
      assertNoSymlink(prepared.absPath);
      if (fs.existsSync(prepared.absPath)) fs.unlinkSync(prepared.absPath);
    } else {
      atomicWriteFileExclusiveSync(prepared.absPath, prepared.afterContent, fileMode);
      afterSha256 = sha256Utf8(prepared.afterContent);
    }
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
      beforeMode: fileMode,
      afterSha256,
      undone: false,
    });
    return undoId;
  }

  undo(undoId) {
    const rec = this._records.get(String(undoId || '').trim());
    if (!rec) throw new Error('Undo snapshot not found or expired');
    if (rec.undone) throw new Error('This file edit has already been undone');
    if (rec.afterSha256) {
      if (!fs.existsSync(rec.absPath)) throw new Error(`Cannot undo ${rec.relPath}: file was deleted after this edit`);
      assertNoSymlink(rec.absPath);
      const curSha = sha256Utf8(fs.readFileSync(rec.absPath, 'utf8'));
      if (curSha !== rec.afterSha256) throw new Error(`Cannot undo ${rec.relPath}: file was modified after this edit`);
    } else if (fs.existsSync(rec.absPath)) {
      throw new Error(`Cannot undo deletion of ${rec.relPath}: a new file now exists at that path`);
    }
    if (!rec.existed || rec.beforeContent === null) {
      assertNoSymlink(rec.absPath);
      if (fs.existsSync(rec.absPath)) fs.unlinkSync(rec.absPath);
    } else {
      atomicWriteFileExclusiveSync(rec.absPath, rec.beforeContent, rec.beforeMode || 0o644);
    }
    rec.undone = true;
    return { ok: true, undoId: rec.undoId, relPath: rec.relPath };
  }
}
