// Obsidian Prism — Multi-Tier Context Auto-Compaction Engine (Codex CLI & Claude Code Parity)
// Tier 1: Cache-aligned tool-output & image micro-compaction (0 LLM calls).
// Tier 2: Pre-bounded structured operational handoff summary (<context_summary>) + verbatim recent tail.
// Tier 3: Zero-deadlock deterministic structural fallback & reactive context_length_exceeded recovery.

import { streamProviderChat } from './protocol-adapters.mjs';

const CJK_RE = /[\u3000-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/g;
const FILE_REF_RE = /\b(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8}(?::\d+(?:-\d+)?)?\b/g;
const MAX_SUMMARIZER_INPUT_CHARS = 220000;
const COMPACT_SUMMARY_TAG = '<context_summary>';

export function estimateTextTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  const sample = s.length > 24000 ? s.slice(0, 12000) + s.slice(-12000) : s;
  const cjkHits = (sample.match(CJK_RE) || []).length;
  const cjkRatio = cjkHits / sample.length;
  const cjkTotal = Math.round(s.length * cjkRatio);
  const otherTotal = s.length - cjkTotal;
  return Math.ceil(cjkTotal * 0.68 + otherTotal * 0.29);
}

export function estimateMessageTokens(msg) {
  if (!msg || typeof msg !== 'object') return 0;
  let tok = 8 + estimateTextTokens(msg.content);
  if (Array.isArray(msg.toolCalls)) {
    for (const tc of msg.toolCalls) {
      tok += 12 + estimateTextTokens(tc?.name) + estimateTextTokens(typeof tc?.args === 'string' ? tc.args : JSON.stringify(tc?.args || {}));
    }
  }
  if (Array.isArray(msg.images) && msg.images.length > 0) {
    tok += msg.images.length * 850;
  }
  return tok;
}

export function estimateConversationTokens(messages = [], systemPrompt = '') {
  let total = estimateTextTokens(systemPrompt);
  for (const m of messages) total += estimateMessageTokens(m);
  return total;
}

export function resolveModelContextWindow(entry = {}) {
  const protocol = String(entry?.protocol || '').toLowerCase();
  const id = `${entry?.modelId || ''} ${entry?.displayName || ''}`.toLowerCase();
  const baseUrl = String(entry?.baseUrl || '').toLowerCase();
  if (protocol === 'ollama' || /127\.0\.0\.1|localhost/.test(baseUrl)) {
    return { windowTokens: 65536, autoCompactThreshold: 45000, targetAfterTokens: 16000 };
  }
  if (/gemini/.test(id) || protocol === 'google-gemini') {
    return { windowTokens: 512000, autoCompactThreshold: 320000, targetAfterTokens: 64000 };
  }
  if (/(?:gpt-[56]|codex|^o[134]\b)/.test(id) || protocol === 'openai-responses') {
    return { windowTokens: 256000, autoCompactThreshold: 175000, targetAfterTokens: 40000 };
  }
  if (/(?:claude|anthropic|opus|sonnet|haiku)/.test(id) || protocol === 'anthropic-messages') {
    return { windowTokens: 200000, autoCompactThreshold: 140000, targetAfterTokens: 32000 };
  }
  return { windowTokens: 128000, autoCompactThreshold: 90000, targetAfterTokens: 24000 };
}

export function isContextOverflowError(err) {
  const msg = String(err?.message || err || '');
  if (/rate.?limit|per\s+(?:minute|second|hour|day)|\b[TR]PM\b|quota|\b429\b|too many requests/i.test(msg)) return false;
  return /context_length_exceeded|prompt is too long|(?:input|prompt|messages?|request|context).*(?:exceed|too long|over.*limit|maximum.*length)|maximum context length|上下文.*(?:超限|过长)|内容过长/i.test(
    msg
  );
}

const _foldCache = new WeakMap();
const READ_FILE_HEADER_RE = /^File:\s+([^\n]+?)\s+\((lines\s+\d+-\d+\s+of\s+\d+)\)\n/;

// Tier 1: Cache-aligned folding of older bulky tool outputs, duplicate read dedup & historical images (0 mutation of caller objects)
export function buildFoldedTurnMessages(workingMessages, opts = {}) {
  const keepVerbatimTail = Number(opts?.keepVerbatimTail) || 6;
  let lastImgIdx = -1;
  let totalChars = 0;
  const seenReadsByKey = new Map();
  const dupReadInfo = new Map();
  for (let i = workingMessages.length - 1; i >= 0; i -= 1) {
    const m = workingMessages[i];
    const raw = String(m?.content || '');
    totalChars += raw.length;
    if (lastImgIdx < 0 && m?.role === 'user' && Array.isArray(m.images) && m.images.length > 0) {
      lastImgIdx = i;
    }
    if (m?.role === 'tool' && raw.length > 400) {
      const hdr = READ_FILE_HEADER_RE.exec(raw);
      if (hdr) {
        const key = `${hdr[1]}|${hdr[2]}`;
        let seen = seenReadsByKey.get(key);
        if (!seen) { seen = new Set(); seenReadsByKey.set(key, seen); }
        if (seen.has(raw)) {
          dupReadInfo.set(i, { relPath: hdr[1], range: hdr[2], rawLen: raw.length });
        } else {
          seen.add(raw);
        }
      }
    }
  }
  const hasExplicitMin = opts?.minTotalChars !== undefined && opts?.minTotalChars !== null;
  let minChars = hasExplicitMin ? Number(opts.minTotalChars) || 0 : 0;
  const winTok = Number(opts?.windowTokens) || (opts?.entry ? resolveModelContextWindow(opts.entry).windowTokens : 0);
  if (winTok > 0 && (!hasExplicitMin || minChars > 0)) {
    const winCap = Math.max(48000, Math.round(winTok * 0.6));
    minChars = minChars > 0 ? Math.min(minChars, winCap) : winCap;
  }
  const canFoldTools = workingMessages.length > keepVerbatimTail + 1 && (minChars <= 0 || totalChars >= minChars);
  // Live loop turns (cacheStablePrefix) only dedup inside the folded region so a later identical read
  // never rewrites an already-cached verbatim prefix; one-shot callers dedup everywhere.
  const cacheStable = opts?.cacheStablePrefix === true;
  if (!canFoldTools && lastImgIdx <= 0 && (dupReadInfo.size === 0 || cacheStable)) return workingMessages;
  const rawCut = workingMessages.length - keepVerbatimTail;
  const cutoff = canFoldTools ? (rawCut <= 2 ? rawCut : Math.max(2, Math.floor(rawCut / 4) * 4)) : 0;
  return workingMessages.map((msg, idx) => {
    if (msg?.role === 'user' && Array.isArray(msg.images) && msg.images.length > 0 && idx < lastImgIdx) {
      return { ...msg, images: undefined, content: msg.content || '[Attached image]' };
    }
    const dup = dupReadInfo.get(idx);
    if (dup && (!cacheStable || (canFoldTools && idx < cutoff))) {
      return {
        ...msg,
        content: `[Duplicate earlier read of ${dup.relPath} (${dup.range}, ${dup.rawLen} chars) omitted — identical content appears verbatim in a later step]`,
      };
    }
    if (!canFoldTools || idx === 0 || idx >= cutoff || msg?.role !== 'tool') return msg;
    const raw = String(msg.content || '');
    if (raw.length <= 3600) return msg;
    let foldedTxt = _foldCache.get(msg);
    if (!foldedTxt || foldedTxt.rawLen !== raw.length) {
      const omitted = raw.length - 1800;
      foldedTxt = {
        rawLen: raw.length,
        text: `${raw.slice(0, 1200)}\n...[folded ${omitted} chars from earlier step; call read_workspace_file with startLine/endLine if exact middle lines are needed]...\n${raw.slice(-600)}`,
      };
      _foldCache.set(msg, foldedTxt);
    }
    return { ...msg, content: foldedTxt.text };
  });
}

function adjustSplitForToolBoundary(messages, rawSplitIdx) {
  let splitIdx = Math.max(0, Math.min(messages.length - 1, rawSplitIdx));
  // Never orphan tool outputs from their parent assistant(toolCalls) turn; skip plain assistant turn if user follows
  if (String(messages[splitIdx]?.role || '').toLowerCase() === 'tool') {
    while (splitIdx > 0 && String(messages[splitIdx]?.role || '').toLowerCase() === 'tool') splitIdx -= 1;
  } else {
    while (splitIdx < messages.length - 1) {
      const m = messages[splitIdx];
      const r = String(m?.role || '').toLowerCase();
      if (r === 'assistant' && !m?.toolCalls?.length) splitIdx += 1;
      else break;
    }
  }
  return splitIdx;
}

function findSafeTailSplitIndex(messages, targetTailTokens, minHeadMessages = 2) {
  if (messages.length <= minHeadMessages + 1) {
    return adjustSplitForToolBoundary(messages, Math.min(messages.length - 1, minHeadMessages));
  }
  let accTokens = 0;
  let splitIdx = messages.length - 1;
  for (let i = messages.length - 1; i >= minHeadMessages; i -= 1) {
    const mTok = estimateMessageTokens(messages[i]);
    if (i < messages.length - 1 && accTokens + mTok > targetTailTokens) break;
    accTokens += mTok;
    splitIdx = i;
    if (messages.length - splitIdx >= 8) break;
  }
  if (splitIdx < minHeadMessages) splitIdx = minHeadMessages;
  return adjustSplitForToolBoundary(messages, splitIdx);
}

function clipForSummarizer(text, maxChars = 6000) {
  const s = String(text || '').trim();
  if (s.length <= maxChars) return s;
  const head = Math.floor(maxChars * 0.65);
  const tail = maxChars - head;
  return `${s.slice(0, head)}\n...[truncated ${s.length - maxChars} chars]...\n${s.slice(-tail)}`;
}

function serializeHeadForSummarizer(headMessages) {
  const chunks = [];
  let totalChars = 0;
  for (let i = 0; i < headMessages.length; i += 1) {
    const m = headMessages[i];
    if (!m) continue;
    const role = String(m.role || 'user').toUpperCase();
    const perCap = i === 0 ? 10000 : m.role === 'tool' ? 2200 : 5500;
    let body = clipForSummarizer(m.content || '', perCap);
    if (Array.isArray(m.toolCalls) && m.toolCalls.length > 0) {
      const tcBrief = m.toolCalls.map((tc) => `${tc.name}(${clipForSummarizer(JSON.stringify(tc.args || {}), 180)})`).join(', ');
      body = body ? `${body}\n[ToolCalls: ${tcBrief}]` : `[ToolCalls: ${tcBrief}]`;
    }
    if (!body) continue;
    const block = `[#${i + 1} ${role}]\n${body}`;
    chunks.push(block);
    totalChars += block.length + 2;
  }
  const joined = chunks.join('\n\n');
  if (joined.length <= MAX_SUMMARIZER_INPUT_CHARS) return joined;
  // Pre-bound input so compaction itself can NEVER fail with context_length_exceeded (solving Codex CLI's compaction deadlock)
  const keepHead = Math.floor(MAX_SUMMARIZER_INPUT_CHARS * 0.35);
  const keepTail = MAX_SUMMARIZER_INPUT_CHARS - keepHead;
  return `${joined.slice(0, keepHead)}\n\n...[middle turns omitted to fit compaction window]...\n\n${joined.slice(-keepTail)}`;
}

export function buildDeterministicHandoffSummary(headMessages, focusHint = '') {
  const hasCjk = headMessages.some((m) => /[\u3400-\u9FFF]/.test(String(m?.content || '')));
  const userPrompts = [];
  const assistantNotes = [];
  const filesSet = new Set();
  let priorSummary = '';

  for (const m of headMessages) {
    const txt = String(m?.content || '').trim();
    if (!txt) continue;
    const sumMatch = /<context_summary>([\s\S]*?)<\/context_summary>/i.exec(txt);
    if (sumMatch) priorSummary = sumMatch[1].trim().slice(0, 3200);
    for (const f of txt.match(FILE_REF_RE) || []) {
      if (filesSet.size < 36) filesSet.add(f);
    }
    if (m.role === 'user' && !sumMatch) {
      userPrompts.push(txt.replace(/\s+/g, ' ').slice(0, 320));
    } else if (m.role === 'assistant' && txt.length > 20) {
      assistantNotes.push(txt.replace(/\s+/g, ' ').slice(0, 360));
    }
    if (Array.isArray(m.toolCalls)) {
      for (const tc of m.toolCalls) {
        const p = tc?.args?.path || tc?.args?.subPath;
        if (p && filesSet.size < 36) filesSet.add(String(p));
      }
    }
  }

  const lines = [];
  if (priorSummary) {
    lines.push(hasCjk ? '### 前序滚动摘要' : '### Prior Rolling Summary', priorSummary, '');
  }
  lines.push(hasCjk ? '### 1. 核心目标与用户诉求' : '### 1. Primary Goal & User Requests');
  const pickedUsers = userPrompts.length <= 6 ? userPrompts : [...userPrompts.slice(0, 2), ...userPrompts.slice(-4)];
  for (const u of pickedUsers) lines.push(`- ${u}`);
  if (focusHint) lines.push(`- [Focus]: ${String(focusHint).trim().slice(0, 300)}`);

  if (filesSet.size > 0) {
    lines.push('', hasCjk ? '### 2. 涉及文件与路径' : '### 2. Referenced Files & Paths', `- ${[...filesSet].join(', ')}`);
  }
  if (assistantNotes.length > 0) {
    lines.push('', hasCjk ? '### 3. 已完成分析与阶段结论' : '### 3. Completed Findings & State');
    for (const a of assistantNotes.slice(-5)) lines.push(`- ${a}`);
  }
  return lines.join('\n').trim();
}

function buildSummarizerPrompt(serializedHead, focusHint = '') {
  const hasCjk = /[\u3400-\u9FFF]/.test(`${serializedHead.slice(0, 1500)} ${focusHint}`);
  const focusLine = focusHint ? `\nSpecial retention focus requested by user: "${String(focusHint).trim().slice(0, 400)}"` : '';
  return hasCjk
    ? `请将下方较早的多轮工程对话压缩为一份高信息密度的交接摘要（供后续轮次无缝接续工作，不要寒暄，不要复述大段原始源码）。${focusLine}

请严格按以下 5 个小节输出（总字数控制在 600~1400 字）：
### 1. 核心目标与约束
### 2. 已完成修改与关键结论
### 3. 涉及文件、函数与行号
### 4. 已排雷问题与避坑记录
### 5. 当前进度与待办下一步

待压缩历史对话：
${serializedHead}`
    : `Compress the earlier engineering conversation below into a high-signal operational handoff summary so subsequent turns can continue seamlessly without losing technical state.${focusLine}

Output strictly using these 5 concise sections (600-1400 words max, no preamble):
### 1. Primary Goal & Constraints
### 2. Completed Work & Key Decisions
### 3. Files, Symbols & Line Ranges
### 4. Resolved Issues & Pitfalls Avoided
### 5. Current State & Pending Next Steps

Conversation history to compact:
${serializedHead}`;
}

export function formatCompactionAnchorContent({ summary, compactedCount, beforeTokens, afterTokens, workspaceRoot = '' }) {
  const fmtK = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  const wsLine = workspaceRoot ? `\nActive Workspace: ${workspaceRoot}` : '';
  return `[Conversation Context Summary — Earlier ${compactedCount} messages compacted (~${fmtK(beforeTokens)} → ~${fmtK(afterTokens)} tokens)]${wsLine}\n${COMPACT_SUMMARY_TAG}\n${String(summary || '').trim()}\n</context_summary>\n[Recent turns follow verbatim below. Do not repeat completed work unless asked.]`;
}

export function buildSynthesisEvidenceDigest(workingMessages = [], aggregatedReasoning = '') {
  const parts = [];
  const toolDigest = serializeHeadForSummarizer(workingMessages.slice(1)).slice(-28000).trim();
  if (toolDigest) parts.push(toolDigest);
  const notes = String(aggregatedReasoning || '').trim().slice(-32000);
  if (notes) parts.push(`[Completed Internal Reasoning]\n${notes}`);
  return parts.join('\n\n') || 'Synthesize based on the task prompt above.';
}

export async function compactConversationHistory({
  entry,
  messages = [],
  systemPrompt = '',
  mode = 'auto',
  focusHint = '',
  workspaceRoot = '',
  aggressive = false,
  signal,
  fetchImpl,
  dnsLookup,
  skipDnsLookup,
} = {}) {
  const winSpec = resolveModelContextWindow(entry);
  const folded = buildFoldedTurnMessages(messages, {
    minTotalChars: aggressive ? 0 : 120000,
    keepVerbatimTail: aggressive ? 4 : 8,
    windowTokens: winSpec.windowTokens,
  });
  const sysTokens = estimateTextTokens(systemPrompt);
  const beforeTokens = sysTokens + folded.reduce((n, m) => n + estimateMessageTokens(m), 0);

  if (mode === 'auto' && !aggressive && beforeTokens < winSpec.autoCompactThreshold) {
    return {
      compacted: false,
      messages: folded,
      beforeTokens,
      afterTokens: beforeTokens,
      windowTokens: winSpec.windowTokens,
      thresholdTokens: winSpec.autoCompactThreshold,
    };
  }

  if (folded.length < 3) {
    // Single huge message edge case: clip oversized body safely if aggressive overflow recovery
    if (!aggressive) {
      return { compacted: false, messages: folded, beforeTokens, afterTokens: beforeTokens, windowTokens: winSpec.windowTokens };
    }
    const trimmedSingle = folded.map((m, idx) =>
      (idx < folded.length - 1 || String(m?.role || '').toLowerCase() === 'tool') && String(m?.content || '').length > 24000
        ? { ...m, content: clipForSummarizer(m.content, 24000) }
        : m
    );
    const afterSingle = sysTokens + trimmedSingle.reduce((n, m) => n + estimateMessageTokens(m), 0);
    return { compacted: afterSingle < beforeTokens, mode, messages: trimmedSingle, compactedCount: 1, keptTailCount: trimmedSingle.length, summary: 'Trimmed oversized historical turn.', beforeTokens, afterTokens: afterSingle, windowTokens: winSpec.windowTokens };
  }

  const tailBudget = aggressive
    ? Math.min(14000, Math.floor(winSpec.targetAfterTokens * 0.45))
    : Math.min(28000, Math.floor(winSpec.targetAfterTokens * 0.75));
  const minHead = mode === 'manual' ? Math.max(1, folded.length - 2) : 2;
  const splitIdx = mode === 'manual' && folded.length <= 6
    ? adjustSplitForToolBoundary(folded, Math.max(1, folded.length - 1))
    : findSafeTailSplitIndex(folded, tailBudget, Math.min(minHead, folded.length - 1));

  if (splitIdx <= 0) {
    if (!aggressive) {
      return { compacted: false, messages: folded, beforeTokens, afterTokens: beforeTokens, windowTokens: winSpec.windowTokens };
    }
    const trimmedAll = folded.map((m, idx) =>
      (idx < folded.length - 1 || String(m?.role || '').toLowerCase() === 'tool') && String(m?.content || '').length > 24000
        ? { ...m, content: clipForSummarizer(m.content, 24000) }
        : m
    );
    const afterAll = sysTokens + trimmedAll.reduce((n, m) => n + estimateMessageTokens(m), 0);
    return { compacted: afterAll < beforeTokens, mode, messages: trimmedAll, compactedCount: 0, keptTailCount: trimmedAll.length, summary: 'Trimmed oversized tool output.', beforeTokens, afterTokens: afterAll, windowTokens: winSpec.windowTokens };
  }

  const headMessages = folded.slice(0, splitIdx);
  const tailMessages = folded.slice(splitIdx).map((m, idx, arr) =>
    aggressive && (idx < arr.length - 1 || String(m?.role || '').toLowerCase() === 'tool') && String(m?.content || '').length > 24000
      ? { ...m, content: clipForSummarizer(m.content, 24000) }
      : m
  );

  let summaryText = '';
  let usedFallback = false;
  if (entry && (entry.apiKey || entry.protocol === 'ollama' || /127\.0\.0\.1|localhost/.test(String(entry.baseUrl || '')))) {
    try {
      const serialized = serializeHeadForSummarizer(headMessages);
      const sumRes = await streamProviderChat(
        entry,
        [{ role: 'user', content: buildSummarizerPrompt(serialized, focusHint) }],
        {
          systemPrompt: 'You are a precise technical context compaction engine. Produce a faithful, structured handoff summary.',
          reasoningEffort: 'off',
          maxOutputTokens: 2400,
          timeoutMs: 35000,
          signal,
          fetchImpl,
          dnsLookup,
          skipDnsLookup,
        }
      );
      summaryText = sumRes?.lengthExhausted
        ? ''
        : String(sumRes?.content || '').replace(/<\/?context_summary>/gi, '').trim();
      if (summaryText.startsWith('[思考预算耗尽')) summaryText = '';
    } catch {
      usedFallback = true;
    }
  }
  if (!summaryText) {
    usedFallback = true;
    summaryText = buildDeterministicHandoffSummary(headMessages, focusHint);
  }

  const rawBeforeTotal = estimateConversationTokens(messages, systemPrompt);
  const prelimAnchor = { role: 'user', content: summaryText };
  const prelimAfter = sysTokens + estimateMessageTokens(prelimAnchor) + tailMessages.reduce((n, m) => n + estimateMessageTokens(m), 0) + 48;
  const anchorContent = formatCompactionAnchorContent({
    summary: summaryText,
    compactedCount: headMessages.length,
    beforeTokens: rawBeforeTotal,
    afterTokens: prelimAfter,
    workspaceRoot,
  });
  const anchorMsg = { role: 'user', content: anchorContent };
  const ackText = /[\u3400-\u9FFF]/.test(summaryText)
    ? '已载入前序上下文摘要，继续基于当前进度处理。'
    : 'Context summary loaded. Continuing from the current state.';
  const compactedMessages =
    tailMessages[0]?.role === 'user'
      ? [anchorMsg, { role: 'assistant', content: ackText }, ...tailMessages]
      : [anchorMsg, ...tailMessages];
  const afterTokens = estimateConversationTokens(compactedMessages, systemPrompt);

  return {
    compacted: true,
    mode,
    usedFallback,
    summary: summaryText,
    anchorContent,
    compactedCount: headMessages.length,
    keptTailCount: tailMessages.length,
    beforeTokens: rawBeforeTotal,
    afterTokens,
    windowTokens: winSpec.windowTokens,
    messages: compactedMessages,
  };
}
