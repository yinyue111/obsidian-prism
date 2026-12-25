// Obsidian Prism — Antigravity System Prompt, Progressive Skills, Rules & Local Stdio MCP Bridge
// Read-only discovery with 60s TTL memory cache; supports both NDJSON and Content-Length MCP framing.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlink } from '../../src/security/net-guard.mjs';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';

const INTERNAL_SKIP_SKILLS = new Set(['swarm_monitor', 'swarm_narrator', 'swarm_pane', 'native_swarm']);
const INTERNAL_SKIP_PLUGINS_FOR_RULES = new Set(['subagent-carbon-policy']);
const ENV_CACHE_TTL_MS = 60000;
const _envCache = new Map();

function readCached(key, forceRefresh, computeFn) {
  const now = Date.now();
  if (!forceRefresh) {
    const hit = _envCache.get(key);
    if (hit && now - hit.at < ENV_CACHE_TTL_MS) return hit.value;
  }
  const value = computeFn();
  if (_envCache.size > 24) _envCache.clear();
  _envCache.set(key, { at: now, value });
  return value;
}

function readDisabledPluginsSet(homeDir) {
  const disabled = new Set();
  try {
    const cfgPath = path.join(homeDir, '.gemini', 'config', 'config.json');
    if (!fs.existsSync(cfgPath)) return disabled;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    for (const [name, meta] of Object.entries(parsed?.plugins || {})) {
      if (meta && (meta.enabled === false || meta.disabled === true)) disabled.add(name);
    }
  } catch {}
  return disabled;
}

function parseSkillFrontmatter(rawMarkdown, fallbackName) {
  const text = String(rawMarkdown || '').replace(/^\uFEFF/, '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) {
    const firstLine = text.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) || '';
    return { name: fallbackName, description: firstLine.trim().slice(0, 260) };
  }
  const yaml = m[1];
  let name = fallbackName;
  let desc = '';
  const nameMatch = /^name:\s*['"]?([^\r\n'"]+)['"]?/m.exec(yaml);
  if (nameMatch && nameMatch[1].trim()) name = nameMatch[1].trim();

  const lines = yaml.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^description:\s*(?:>[-+]?|\|[-+]?)?\s*$/.test(l)) {
      const folded = [];
      for (let j = i + 1; j < lines.length; j++) {
        if (/^\s+/.test(lines[j])) folded.push(lines[j].trim());
        else break;
      }
      desc = folded.join(' ');
      break;
    }
    const inlineDesc = /^description:\s*(.+)$/.exec(l);
    if (inlineDesc) {
      desc = inlineDesc[1].trim().replace(/^['"]|['"]$/g, '');
      break;
    }
  }
  return { name, description: desc.slice(0, 320) };
}

function collectSkillsUnderDir(skillsParentDir, sourceTag, outList, seenNames, autoPrompt = true) {
  try {
    if (!fs.existsSync(skillsParentDir)) return;
    const entries = fs.readdirSync(skillsParentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const skillDir = path.join(skillsParentDir, ent.name);
      let dirReal;
      try {
        if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
        dirReal = fs.realpathSync(skillDir);
        if (!fs.statSync(dirReal).isDirectory()) continue;
      } catch { continue; }
      const skillMd = path.join(dirReal, 'SKILL.md');
      if (!fs.existsSync(skillMd)) continue;
      let st;
      try { st = fs.lstatSync(skillMd); } catch { continue; }
      if (st.isSymbolicLink() || !st.isFile() || st.size > 256 * 1024) continue;
      const head = fs.readFileSync(skillMd, 'utf8').slice(0, 4096);
      const { name, description } = parseSkillFrontmatter(head, ent.name);
      if (INTERNAL_SKIP_SKILLS.has(name) || seenNames.has(name)) continue;
      seenNames.add(name);
      outList.push({
        name,
        description: description || `Specialized workflow skill (${sourceTag})`,
        source: sourceTag,
        dirPath: dirReal,
        skillMdPath: fs.realpathSync(skillMd),
        autoPrompt,
      });
    }
  } catch {}
}

export function discoverAntigravitySkills({ workspaceRoot = '', homeDir = os.homedir(), forceRefresh = false } = {}) {
  return readCached(`skills|${homeDir}|${workspaceRoot}`, forceRefresh, () => {
    const skills = [];
    const seen = new Set();
    const disabledPlugins = readDisabledPluginsSet(homeDir);

    if (workspaceRoot) {
      for (const dirName of ['.agents', '.agent', '_agents', '_agent']) {
        collectSkillsUnderDir(path.join(workspaceRoot, dirName, 'skills'), 'workspace', skills, seen, true);
      }
    }
    collectSkillsUnderDir(path.join(homeDir, '.gemini', 'config', 'skills'), 'global', skills, seen, true);

    const pluginsDir = path.join(homeDir, '.gemini', 'config', 'plugins');
    try {
      if (fs.existsSync(pluginsDir)) {
        const pluginEnts = fs.readdirSync(pluginsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
        for (const ent of pluginEnts) {
          if (!ent.isDirectory() || disabledPlugins.has(ent.name)) continue;
          collectSkillsUnderDir(path.join(pluginsDir, ent.name, 'skills'), `plugin:${ent.name}`, skills, seen);
        }
      }
    } catch {}

    collectSkillsUnderDir(path.join(homeDir, '.gemini', 'antigravity', 'builtin', 'skills'), 'builtin', skills, seen);
    for (const userAgentDir of ['.agents', '.agent']) {
      collectSkillsUnderDir(path.join(homeDir, userAgentDir, 'skills'), 'user-agents', skills, seen, false);
    }
    return skills;
  });
}

export function loadAntigravitySkillContent({ name, relativePath = '', workspaceRoot = '', homeDir = os.homedir() } = {}) {
  const targetName = String(name || '').trim();
  if (!targetName) throw new Error('Skill name is required');
  const skills = discoverAntigravitySkills({ workspaceRoot, homeDir });
  const found =
    skills.find((s) => s.name === targetName) ||
    skills.find((s) => s.name.toLowerCase() === targetName.toLowerCase());
  if (!found) {
    throw new Error(`Skill "${targetName}" not found. Available skills: ${skills.slice(0, 20).map((s) => s.name).join(', ')}`);
  }

  const rootReal = found.dirPath;
  const relClean = String(relativePath || 'SKILL.md').trim().replace(/^\/+/, '') || 'SKILL.md';
  const candidate = path.resolve(rootReal, relClean);
  const rootPrefix = process.platform === 'win32' ? rootReal.toLowerCase() : rootReal;
  const candCmp = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  if (candCmp !== rootPrefix && !candCmp.startsWith(rootPrefix + path.sep)) {
    throw new Error('Path escapes skill directory');
  }
  assertNoSymlink(candidate);
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    throw new Error(`Skill file not found: ${relClean}`);
  }
  const content = fs.readFileSync(candidate, 'utf8').slice(0, 96 * 1024);

  let extrasNote = '';
  if (relClean === 'SKILL.md') {
    const subEntries = [];
    for (const sub of ['references', 'scripts', 'examples', 'resources']) {
      const subDir = path.join(rootReal, sub);
      try {
        if (fs.existsSync(subDir) && fs.statSync(subDir).isDirectory()) {
          subEntries.push(...fs.readdirSync(subDir).sort((a, b) => a.localeCompare(b)).slice(0, 16).map((f) => `${sub}/${f}`));
        }
      } catch {}
    }
    if (subEntries.length > 0) {
      extrasNote = `\n\n[Skill Directory: ${rootReal}]\nSupporting files (pass relativePath to load_skill to read): ${subEntries.join(', ')}`;
    }
  }
  return `Skill: ${found.name} (${found.source})\nFile: ${relClean}\n\n${content}${extrasNote}`;
}

export function discoverAntigravityRules({ workspaceRoot = '', homeDir = os.homedir(), forceRefresh = false } = {}) {
  return readCached(`rules|${homeDir}|${workspaceRoot}`, forceRefresh, () => {
    const rules = [];
    const seenReal = new Set();
    const disabledPlugins = readDisabledPluginsSet(homeDir);

    const tryReadRule = (filePath, label) => {
      try {
        if (!fs.existsSync(filePath)) return;
        const st = fs.lstatSync(filePath);
        if (st.isSymbolicLink() || !st.isFile() || st.size > 48 * 1024) return;
        const real = fs.realpathSync(filePath);
        if (seenReal.has(real)) return;
        const raw = fs.readFileSync(real, 'utf8').trim();
        if (!raw || /^---\r?\n[\s\S]*?trigger:\s*(?:manual|model_decision)\b[\s\S]*?\r?\n---/.test(raw)) return;
        seenReal.add(real);
        rules.push({ label, path: real, content: raw.slice(0, 12000) });
      } catch {}
    };

    if (workspaceRoot) {
      tryReadRule(path.join(workspaceRoot, 'GEMINI.md'), 'workspace:GEMINI.md');
      tryReadRule(path.join(workspaceRoot, 'AGENTS.md'), 'workspace:AGENTS.md');
      for (const d of ['.agents', '.agent']) {
        const rDir = path.join(workspaceRoot, d, 'rules');
        try {
          if (fs.existsSync(rDir)) {
            for (const f of fs.readdirSync(rDir).sort((a, b) => a.localeCompare(b))) {
              if (f.endsWith('.md')) tryReadRule(path.join(rDir, f), `workspace:${f}`);
            }
          }
        } catch {}
      }
    }

    tryReadRule(path.join(homeDir, '.gemini', 'GEMINI.md'), 'global:GEMINI.md');
    tryReadRule(path.join(homeDir, '.gemini', 'AGENTS.md'), 'global:AGENTS.md');

    const pluginsDir = path.join(homeDir, '.gemini', 'config', 'plugins');
    try {
      if (fs.existsSync(pluginsDir)) {
        const pluginEnts = fs.readdirSync(pluginsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
        for (const ent of pluginEnts) {
          if (!ent.isDirectory() || disabledPlugins.has(ent.name) || INTERNAL_SKIP_PLUGINS_FOR_RULES.has(ent.name)) continue;
          const rDir = path.join(pluginsDir, ent.name, 'rules');
          if (fs.existsSync(rDir)) {
            for (const f of fs.readdirSync(rDir).sort((a, b) => a.localeCompare(b))) {
              if (f.endsWith('.md')) tryReadRule(path.join(rDir, f), `plugin:${ent.name}/${f}`);
            }
          }
        }
      }
    } catch {}
    return rules;
  });
}

export function discoverLocalMcpServers({ homeDir = os.homedir(), forceRefresh = false } = {}) {
  return readCached(`mcp|${homeDir}`, forceRefresh, () => {
    const servers = new Map();
    const disabledPlugins = readDisabledPluginsSet(homeDir);

    const loadMcpJson = (jsonPath, baseDir, pluginName = '') => {
      try {
        if (!fs.existsSync(jsonPath)) return;
        const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        for (const [srvName, cfg] of Object.entries(parsed?.mcpServers || {}).sort(([a], [b]) => a.localeCompare(b))) {
          if (!cfg || srvName === 'obsidian-prism-models') continue;
          if (typeof cfg.command !== 'string' || !cfg.command.trim()) continue;
          const qualifiedName = pluginName ? `${pluginName}_${srvName}` : srvName;
          const cachedDir = path.join(homeDir, '.gemini', 'antigravity', 'mcp', qualifiedName);
          let toolNames = [];
          try {
            if (fs.existsSync(cachedDir)) {
              toolNames = fs.readdirSync(cachedDir).filter((f) => f.endsWith('.json')).sort((a, b) => a.localeCompare(b)).map((f) => f.slice(0, -5));
            }
          } catch {}
          servers.set(`${pluginName || 'user'}:${srvName}`, {
            name: srvName,
            qualifiedName,
            plugin: pluginName || 'user',
            cwd: baseDir,
            command: cfg.command.trim(),
            args: Array.isArray(cfg.args) ? cfg.args.map((a) => String(a).replace(/\$\{PLUGIN_ROOT\}/g, baseDir)) : [],
            env: cfg.env && typeof cfg.env === 'object' ? cfg.env : {},
            cachedTools: toolNames,
            schemaDir: cachedDir,
          });
        }
      } catch {}
    };

    loadMcpJson(path.join(homeDir, '.gemini', 'config', 'mcp_config.json'), path.join(homeDir, '.gemini', 'config'));
    const pluginsDir = path.join(homeDir, '.gemini', 'config', 'plugins');
    try {
      if (fs.existsSync(pluginsDir)) {
        const pluginEnts = fs.readdirSync(pluginsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
        for (const ent of pluginEnts) {
          if (!ent.isDirectory() || disabledPlugins.has(ent.name)) continue;
          const pRoot = path.join(pluginsDir, ent.name);
          loadMcpJson(path.join(pRoot, 'mcp_config.json'), pRoot, ent.name);
        }
      }
    } catch {}
    return [...servers.values()];
  });
}

const MAX_MCP_STDIO_BUFFER_BYTES = 16 * 1024 * 1024;

export async function callLocalStdioMcpServer({ serverName, action = 'list', toolName = '', toolArgs = {}, homeDir = os.homedir(), signal } = {}) {
  if (signal?.aborted) throw signal.reason || new Error('MCP call aborted');
  const servers = discoverLocalMcpServers({ homeDir });
  if (action === 'list' && !serverName) {
    if (servers.length === 0) return 'No local stdio MCP servers configured.';
    return sanitizeSecretText(
      servers
        .map((s) => `- ${s.qualifiedName || s.name} (${s.plugin}): ${s.cachedTools.length ? s.cachedTools.join(', ') : '(call list with serverName to inspect)'}`)
        .join('\n')
    );
  }
  const srv = servers.find(
    (s) => s.name === serverName || s.qualifiedName === serverName || `${s.plugin}_${s.name}` === serverName
  );
  if (!srv) {
    throw new Error(
      `MCP server "${sanitizeSecretText(String(serverName || ''))}" not found. Available: ${servers.map((s) => s.qualifiedName || s.name).join(', ')}`
    );
  }

  if (action === 'list' && toolName) {
    const cleanTool = String(toolName).trim();
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(cleanTool) || cleanTool.includes('..')) {
      throw new Error(`Invalid MCP tool name: ${sanitizeSecretText(cleanTool).slice(0, 64)}`);
    }
    const schemaRoot = path.resolve(srv.schemaDir);
    const schemaPath = path.resolve(schemaRoot, `${cleanTool}.json`);
    const rootCmp = process.platform === 'win32' ? schemaRoot.toLowerCase() : schemaRoot;
    const pathCmp = process.platform === 'win32' ? schemaPath.toLowerCase() : schemaPath;
    if (!pathCmp.startsWith(rootCmp + path.sep)) {
      throw new Error('Tool schema path escapes MCP schema directory');
    }
    assertNoSymlink(schemaPath);
    if (fs.existsSync(schemaPath) && fs.statSync(schemaPath).isFile()) {
      return sanitizeSecretText(fs.readFileSync(schemaPath, 'utf8')).slice(0, 16384);
    }
  }

  return new Promise((resolve, reject) => {
    const useGroup = process.platform !== 'win32';
    const child = spawn(srv.command, srv.args, {
      cwd: srv.cwd,
      env: { ...process.env, ...srv.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: useGroup,
    });
    // Server may close stdin/exit right after initialize: swallow async EPIPE instead of crashing.
    child.stdin?.on?.('error', () => {});
    // Kill the whole process group (npx/uvx grandchildren) on POSIX; fall back to the direct child.
    const killTree = (sig) => {
      if (useGroup && child.pid) { try { process.kill(-child.pid, sig); return; } catch {} }
      try { child.kill(sig); } catch {}
    };
    let finished = false;
    let rawBuf = Buffer.alloc(0);
    let useHeaderFraming = false;

    const onAbort = () => done(signal?.reason || new Error(`MCP server "${srv.name}" call aborted`));
    const done = (err, val) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (signal) { try { signal.removeEventListener('abort', onAbort); } catch {} }
      try { child.stdin?.end?.(); } catch {}
      killTree('SIGTERM');
      const kt = setTimeout(() => killTree('SIGKILL'), 1000);
      if (typeof kt.unref === 'function') kt.unref();
      if (err) reject(err);
      else resolve(sanitizeSecretText(String(val ?? '')));
    };
    const timer = setTimeout(() => done(new Error(`MCP server "${srv.name}" timed out after 25s`)), 25000);
    if (typeof timer.unref === 'function') timer.unref();
    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const sendRpc = (obj) => {
      const json = JSON.stringify(obj);
      try {
        if (useHeaderFraming) {
          child.stdin.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`);
        } else {
          child.stdin.write(`${json}\n`);
        }
      } catch {}
    };

    const handleParsedMsg = (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.id === 1) {
        if (msg.error) {
          done(new Error(sanitizeSecretText(msg.error?.message || JSON.stringify(msg.error) || 'MCP initialize failed')));
          return;
        }
        sendRpc({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
        if (action === 'list') sendRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
        else sendRpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: toolName, arguments: toolArgs || {} } });
      } else if (msg.id === 2) {
        if (msg.error) done(new Error(sanitizeSecretText(msg.error.message || JSON.stringify(msg.error))));
        else if (msg.result?.isError === true) {
          const textParts = Array.isArray(msg.result?.content)
            ? msg.result.content.map((c) => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean).join('\n')
            : '';
          const detail = sanitizeSecretText(textParts || JSON.stringify(msg.result)).slice(0, 12000);
          const mcpErr = new Error(`MCP tool returned error: ${detail.slice(0, 320)}`);
          mcpErr.toolOutput = detail;
          done(mcpErr);
        } else done(null, sanitizeSecretText(JSON.stringify(msg.result, null, 2)).slice(0, 48000));
      }
    };

    child.on('error', (err) => done(new Error(sanitizeSecretText(err?.message || String(err)))));
    child.stdout.on('data', (chunk) => {
      const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (rawBuf.length + bufChunk.length > MAX_MCP_STDIO_BUFFER_BYTES) {
        done(new Error(`MCP server "${srv.name}" output exceeded 16MB buffer cap`));
        return;
      }
      rawBuf = Buffer.concat([rawBuf, bufChunk]);
      while (rawBuf.length > 0 && !finished) {
        const headProbe = rawBuf.subarray(0, Math.min(rawBuf.length, 64)).toString('utf8');
        if (useHeaderFraming || (headProbe[0] !== '{' && (/^[A-Za-z-]+\s*:/i.test(headProbe) || (rawBuf.length < 32 && /^[A-Za-z-]+$/i.test(headProbe))))) {
          const sepIdx = rawBuf.indexOf('\r\n\r\n');
          const lfIdx = sepIdx < 0 ? rawBuf.indexOf('\n\n') : -1;
          const headerEnd = sepIdx >= 0 ? sepIdx : lfIdx;
          const sepLen = sepIdx >= 0 ? 4 : 2;
          if (headerEnd < 0) break;
          useHeaderFraming = true;
          const m = /(?:^|\r?\n)Content-Length:\s*(\d+)/i.exec(rawBuf.subarray(0, headerEnd).toString('utf8'));
          if (!m) { rawBuf = rawBuf.subarray(headerEnd + sepLen); continue; }
          const bodyLen = Number(m[1]);
          if (bodyLen > MAX_MCP_STDIO_BUFFER_BYTES) {
            done(new Error(`MCP server "${srv.name}" frame exceeded 16MB buffer cap`));
            return;
          }
          const needed = headerEnd + sepLen + bodyLen;
          if (rawBuf.length < needed) break;
          const bodyStr = rawBuf.subarray(headerEnd + sepLen, needed).toString('utf8');
          rawBuf = rawBuf.subarray(needed);
          try { handleParsedMsg(JSON.parse(bodyStr)); } catch {}
        } else {
          const nlIdx = rawBuf.indexOf(0x0a);
          if (nlIdx < 0) break;
          const line = rawBuf.subarray(0, nlIdx).toString('utf8').trim();
          rawBuf = rawBuf.subarray(nlIdx + 1);
          if (line.startsWith('{')) {
            try { handleParsedMsg(JSON.parse(line)); } catch {}
          }
        }
      }
    });
    child.on('close', (code) => {
      if (!finished) done(new Error(`MCP server "${srv.name}" exited early (code ${code})`));
    });
    sendRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'obsidian-prism-copilot', version: '1.0.8' } },
    });
  });
}

export function composeAntigravitySystemPrompt({
  baseSystemPrompt = '',
  workspaceRoot = '',
  homeDir = os.homedir(),
  enableAgyPrompt = true,
  includeToolCatalogs = true,
  includeMcpCatalog = includeToolCatalogs,
  pinnedSkillNames = [],
} = {}) {
  const parts = [];
  if (enableAgyPrompt) {
    parts.push(
      [
        '<identity>',
        'You are an expert agentic AI coding & engineering assistant integrated inside Google Antigravity via Obsidian Prism.',
        `Operating System: ${process.platform}. Active Workspace: ${workspaceRoot || '(unset)'}.`,
        '</identity>',
        '<guidelines>',
        '- Read relevant files before editing so target blocks match exact lines.',
        '- Prefer concise, high-signal markdown answers with exact file paths.',
        '- Never expose or modify sensitive credentials (.env, private keys, cloud tokens).',
        ...(includeToolCatalogs
          ? ['- If a listed skill matches the user task, call `load_skill` first to read its SKILL.md instructions before acting.']
          : []),
        '</guidelines>',
      ].join('\n')
    );

    const rules = discoverAntigravityRules({ workspaceRoot, homeDir });
    if (rules.length > 0) {
      parts.push(
        `<user_rules>\n${rules.map((r) => `<rule source="${r.label}">\n${r.content}\n</rule>`).join('\n')}\n</user_rules>`
      );
    }

    if (includeToolCatalogs) {
      const skills = discoverAntigravitySkills({ workspaceRoot, homeDir }).filter((s) => s.autoPrompt !== false);
      if (skills.length > 0) {
        const idxLines = skills.slice(0, 60).map((s) => `- ${s.name}: ${String(s.description || '').slice(0, 120)}`);
        parts.push(
          `<skills>\nAvailable Antigravity skills (call \`load_skill\` with {"name": "<skill>"} to load full SKILL.md instructions):\n${idxLines.join('\n')}\n</skills>`
        );
      }

      if (includeMcpCatalog) {
        const mcpServers = discoverLocalMcpServers({ homeDir });
        if (mcpServers.length > 0) {
          const mcpLines = mcpServers.map((s) => `- ${s.name}: ${s.cachedTools.slice(0, 12).join(', ') || 'stdio MCP'}`);
          parts.push(
            `<mcp_servers>\nAvailable local MCP servers (use \`call_mcp_tool\` to list schemas or invoke tools):\n${mcpLines.join('\n')}\n</mcp_servers>`
          );
        }
      }
    }
  }

  if (baseSystemPrompt && String(baseSystemPrompt).trim()) {
    parts.push(String(baseSystemPrompt).trim());
  }

  if (Array.isArray(pinnedSkillNames) && pinnedSkillNames.length > 0) {
    for (const sName of pinnedSkillNames.slice(0, 3)) {
      try {
        const loaded = loadAntigravitySkillContent({ name: sName, workspaceRoot, homeDir });
        parts.push(`<pinned_skill>\n${loaded}\n</pinned_skill>`);
      } catch {}
    }
  }
  return parts.join('\n\n');
}
