// Obsidian Prism — Multi-Provider Request Payload Builder & Token/Cache Usage Normalizer
// Extracted from protocol-adapters.mjs for Law 2 modularity (<800 lines / <40 KB).

import crypto from 'node:crypto';
import {
  normalizeReasoningEffort,
  MAX_CHAT_MESSAGES,
  MAX_CHAT_CONTENT_LEN,
} from './providers-catalog.mjs';

export const ANTHROPIC_THINK_BUDGETS = { low: 2048, medium: 8192, high: 16384, xhigh: 31999, max: 48000 };
export const GEMINI_THINK_BUDGETS = { off: 0, low: 2048, medium: 8192, high: 16384, xhigh: 24576, max: 32768 };
const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_IMAGE_BASE64_LEN = 3600000;
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function normalizeImagesArray(rawImages) {
  if (!Array.isArray(rawImages) || rawImages.length === 0) return null;
  const out = [];
  for (const img of rawImages.slice(0, MAX_IMAGES_PER_MESSAGE)) {
    if (!img || typeof img !== 'object') continue;
    let mimeType = String(img.mimeType || 'image/png').trim().toLowerCase();
    let data = String(img.data || img.base64 || '').trim();
    const dataUrlMatch = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(data);
    if (dataUrlMatch) {
      mimeType = dataUrlMatch[1].toLowerCase();
      data = dataUrlMatch[2].trim();
    }
    if (!ALLOWED_IMAGE_MIMES.has(mimeType) || !data || data.length > MAX_IMAGE_BASE64_LEN) continue;
    out.push({ mimeType, data });
  }
  return out.length > 0 ? out : null;
}

export function sanitizeMessages(messages, systemPrompt = '') {
  const sys = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';
  const rawList = Array.isArray(messages) ? messages : [];
  let list = rawList;
  if (rawList.length > MAX_CHAT_MESSAGES) {
    const sysHead = [];
    let firstUser = null;
    for (const m of rawList) {
      if (!m || typeof m !== 'object') continue;
      const r = String(m.role || '').trim().toLowerCase();
      if (r === 'system') sysHead.push(m);
      else if (r === 'user' && !firstUser) { firstUser = m; break; }
    }
    let tailStart = Math.max(0, rawList.length - MAX_CHAT_MESSAGES + sysHead.length + (firstUser ? 1 : 0));
    while (tailStart < rawList.length) {
      const r = String(rawList[tailStart]?.role || '').trim().toLowerCase();
      if (r === 'tool' || (!firstUser && r === 'assistant')) tailStart += 1;
      else break;
    }
    const tail = rawList.slice(tailStart);
    list = [
      ...sysHead.filter((m) => !tail.includes(m)),
      ...(firstUser && !tail.includes(firstUser) ? [firstUser] : []),
      ...tail,
    ];
  }
  const normalized = [];
  const validToolIds = new Set();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const roleRaw = String(item.role || '').trim().toLowerCase();
    if (roleRaw === 'tool') {
      const tcId = String(item.toolCallId || item.tool_call_id || '');
      if (tcId && !validToolIds.has(tcId)) continue;
      normalized.push({
        role: 'tool',
        toolCallId: tcId,
        toolName: String(item.toolName || item.name || ''),
        content: String(item.content ?? '').slice(0, MAX_CHAT_CONTENT_LEN),
      });
      continue;
    }
    if (roleRaw !== 'user' && roleRaw !== 'assistant' && roleRaw !== 'system') continue;
    const content = String(item.content ?? '').slice(0, MAX_CHAT_CONTENT_LEN);
    const toolCalls = Array.isArray(item.toolCalls) ? item.toolCalls : null;
    const thinkingBlocks = Array.isArray(item.thinkingBlocks) ? item.thinkingBlocks : null;
    const images = roleRaw === 'user' ? normalizeImagesArray(item.images) : null;
    if (!content.trim() && (!toolCalls || toolCalls.length === 0) && !images) continue;
    const entry = { role: roleRaw, content };
    if (toolCalls && toolCalls.length > 0) {
      entry.toolCalls = toolCalls;
      for (const tc of toolCalls) { if (tc?.id) validToolIds.add(String(tc.id)); }
    }
    if (thinkingBlocks && thinkingBlocks.length > 0) entry.thinkingBlocks = thinkingBlocks;
    if (images) entry.images = images;
    normalized.push(entry);
  }
  const paired = [];
  for (let i = 0; i < normalized.length; i += 1) {
    const m = normalized[i];
    if (m.role === 'tool') continue;
    paired.push(m);
    if (m.role === 'assistant' && m.toolCalls?.length) {
      const answered = new Set();
      let j = i + 1;
      while (j < normalized.length && normalized[j].role === 'tool') {
        const tm = normalized[j];
        if (m.toolCalls.some((tc) => String(tc?.id || '') === tm.toolCallId) && !answered.has(tm.toolCallId)) {
          paired.push(tm);
          answered.add(tm.toolCallId);
        }
        j += 1;
      }
      for (const tc of m.toolCalls) {
        const id = String(tc?.id || '');
        if (id && !answered.has(id)) {
          paired.push({ role: 'tool', toolCallId: id, toolName: String(tc?.name || 'tool'), content: '[Tool result unavailable]' });
        }
      }
      i = j - 1;
    }
  }
  while (paired.length > 0 && paired[0].role !== 'user' && paired[0].role !== 'system') {
    if (paired[0].role === 'assistant' && paired[0].toolCalls) {
      const dropIds = new Set(paired[0].toolCalls.map((tc) => String(tc?.id || '')).filter(Boolean));
      paired.shift();
      while (paired.length > 0 && paired[0].role === 'tool' && dropIds.has(paired[0].toolCallId)) paired.shift();
      continue;
    }
    paired.shift();
  }
  if (paired.length === 0) throw new Error('At least one non-empty message is required');
  return { system: sys, messages: paired };
}

export function createThinkTagStreamSplitter(onDelta) {
  let buffer = '';
  let inThink = false;
  const flushSafePrefix = (forceAll = false) => {
    while (buffer.length > 0) {
      const tag = inThink ? '</think>' : '<think>';
      const idx = buffer.indexOf(tag);
      if (idx >= 0) {
        const before = buffer.slice(0, idx);
        if (before) onDelta(inThink ? { reasoningDelta: before } : { contentDelta: before });
        buffer = buffer.slice(idx + tag.length);
        inThink = !inThink;
        continue;
      }
      if (forceAll) {
        onDelta(inThink ? { reasoningDelta: buffer } : { contentDelta: buffer });
        buffer = '';
        break;
      }
      let keep = 0;
      for (let len = Math.min(buffer.length, tag.length - 1); len >= 1; len--) {
        if (tag.startsWith(buffer.slice(-len))) { keep = len; break; }
      }
      const emitPart = keep > 0 ? buffer.slice(0, buffer.length - keep) : buffer;
      if (emitPart) onDelta(inThink ? { reasoningDelta: emitPart } : { contentDelta: emitPart });
      buffer = keep > 0 ? buffer.slice(buffer.length - keep) : '';
      break;
    }
  };
  return {
    push(chunk) { if (chunk) { buffer += chunk; flushSafePrefix(false); } },
    end() { flushSafePrefix(true); },
  };
}

export function deriveSessionCacheKey(modelKey = '', scopeKey = '') {
  const raw = `${String(modelKey || 'model').trim()}|${String(scopeKey || 'default').trim()}`;
  const hex = crypto.createHash('sha256').update(raw).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, tools, effort, opts = {}) {
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const disableToolUse = opts.toolChoice === 'none';
  const isOfficialEndpoint =
    protocol === 'anthropic-messages'
      ? /api\.anthropic\.com/i.test(baseUrl)
      : protocol === 'google-gemini'
      ? /generativelanguage\.googleapis\.com/i.test(baseUrl)
      : /api\.openai\.com/i.test(baseUrl);
  // Third-party relays (Kiro, Sub2API, NewAPI, Codex OAuth, DeepSeek) reject forced tool_choice='none' with HTTP 400; omit proactively unless forced.
  const allowForcedToolChoiceNone = !opts.omitToolChoice && (opts.forceToolChoice === true || isOfficialEndpoint);
  const normEffort = effort ? normalizeReasoningEffort(effort, 'off') : null;

  if (protocol === 'anthropic-messages') {
    const chatMsgs = [];
    const sysParts = system ? [system] : [];
    let hasUnsignedToolTurn = false;
    let hasHistoryToolBlocks = false;
    for (const m of messages) {
      if (m.role === 'system') {
        sysParts.push(m.content);
      } else if (m.role === 'assistant' && m.toolCalls?.length) {
        hasHistoryToolBlocks = true;
        const blocks = [];
        const signedThinking = (m.thinkingBlocks || []).filter(
          (b) => (b.type === 'thinking' && b.thinking && b.signature) || (b.type === 'redacted_thinking' && b.data)
        );
        if (signedThinking.length > 0) blocks.push(...signedThinking);
        else hasUnsignedToolTurn = true;
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const tc of m.toolCalls) blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} });
        chatMsgs.push({ role: 'assistant', content: blocks });
      } else if (m.role === 'tool') {
        hasHistoryToolBlocks = true;
        const trBlock = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content || '' };
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === 'user') {
          if (!Array.isArray(prev.content)) prev.content = prev.content ? [{ type: 'text', text: String(prev.content) }] : [];
          prev.content.push(trBlock);
        } else {
          chatMsgs.push({ role: 'user', content: [trBlock] });
        }
      } else if (m.role === 'user' && m.images?.length) {
        const blocks = m.images.map((img) => ({
          type: 'image',
          source: { type: 'base64', media_type: img.mimeType, data: img.data },
        }));
        if (m.content) blocks.push({ type: 'text', text: m.content });
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === 'user') {
          if (!Array.isArray(prev.content)) prev.content = prev.content ? [{ type: 'text', text: String(prev.content) }] : [];
          prev.content.push(...blocks);
        } else {
          chatMsgs.push({ role: 'user', content: blocks });
        }
      } else if (m.role === 'assistant') {
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === 'assistant' && typeof prev.content === 'string') {
          prev.content = m.content ? (prev.content ? `${prev.content}\n\n${m.content}` : m.content) : prev.content;
        } else {
          chatMsgs.push({ role: 'assistant', content: m.content });
        }
      } else {
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === 'user') {
          if (!Array.isArray(prev.content)) prev.content = prev.content ? [{ type: 'text', text: String(prev.content) }] : [];
          if (m.content) prev.content.push({ type: 'text', text: String(m.content) });
        } else {
          chatMsgs.push({ role: 'user', content: m.content });
        }
      }
    }
    if (chatMsgs.length === 0) chatMsgs.push({ role: 'user', content: sysParts.join('\n') || 'Hello' });
    // Anthropic rejects enabling thinking on a tool continuation if an earlier assistant tool_use lacked a signed thinking block or when tool_choice is none
    const rawThinkBudget =
      !(disableToolUse && allowForcedToolChoiceNone) && !hasUnsignedToolTurn && normEffort && normEffort !== 'off'
        ? ANTHROPIC_THINK_BUDGETS[normEffort]
        : 0;
    const thinkBudget =
      opts.respectExplicitMaxTokens && rawThinkBudget > 0
        ? maxTokens >= 4096
          ? Math.min(rawThinkBudget, maxTokens - 2048)
          : 0
        : rawThinkBudget;
    const effectiveMaxTokens = opts.respectExplicitMaxTokens
      ? maxTokens
      : thinkBudget > 0
      ? Math.max(maxTokens, thinkBudget + 8000)
      : maxTokens;
    const bodyObj = { model: modelId, max_tokens: effectiveMaxTokens, messages: chatMsgs, stream: true };
    if (thinkBudget > 0) bodyObj.thinking = { type: 'enabled', budget_tokens: thinkBudget };
    const sysJoined = sysParts.join('\n\n');
    const allowAntCache = !opts.omitCacheControl;
    if (sysJoined) {
      bodyObj.system =
        allowAntCache && sysJoined.length >= 1024
          ? [{ type: 'text', text: sysJoined, cache_control: { type: 'ephemeral' } }]
          : sysJoined;
    }
    if (hasTools && (!disableToolUse || hasHistoryToolBlocks)) {
      const enableToolCache = allowAntCache && (sysJoined.length >= 1024 || tools.length >= 4);
      bodyObj.tools = tools.map((t, idx) => {
        const item = { name: t.name, description: t.description, input_schema: t.parameters };
        if (enableToolCache && idx === tools.length - 1) item.cache_control = { type: 'ephemeral' };
        return item;
      });
      if (disableToolUse && allowForcedToolChoiceNone) {
        bodyObj.tool_choice = { type: 'none' };
      }
    }
    if (allowAntCache && chatMsgs.length >= 3) {
      const histMsg = chatMsgs[chatMsgs.length - 2];
      if (histMsg && typeof histMsg.content === 'string' && histMsg.content) {
        histMsg.content = [{ type: 'text', text: histMsg.content, cache_control: { type: 'ephemeral' } }];
      } else if (histMsg && Array.isArray(histMsg.content) && histMsg.content.length > 0) {
        for (let bi = histMsg.content.length - 1; bi >= 0; bi -= 1) {
          const blk = histMsg.content[bi];
          if (blk && blk.type !== 'thinking' && blk.type !== 'redacted_thinking') {
            histMsg.content[bi] = { ...blk, cache_control: { type: 'ephemeral' } };
            break;
          }
        }
      }
    }
    return { endpoint: `${baseUrl}/messages`, bodyObj };
  }

  if (protocol === 'google-gemini') {
    const cleanModel = encodeURIComponent(modelId.replace(/^models\//, ''));
    const contents = [];
    const sysParts = system ? [system] : [];
    let hasHistoryFnParts = false;
    for (const m of messages) {
      if (m.role === 'system') sysParts.push(m.content);
      else if (m.role === 'assistant' && m.toolCalls?.length) {
        hasHistoryFnParts = true;
        const parts = [];
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls) {
          const fcPart = { functionCall: { name: tc.name, args: tc.args || {} } };
          if (tc.thoughtSignature) fcPart.thoughtSignature = tc.thoughtSignature;
          parts.push(fcPart);
        }
        contents.push({ role: 'model', parts });
      } else if (m.role === 'tool') {
        hasHistoryFnParts = true;
        const frPart = { functionResponse: { name: m.toolName || 'tool', response: { result: m.content || '' } } };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === 'user' && Array.isArray(prev.parts)) prev.parts.push(frPart);
        else contents.push({ role: 'user', parts: [frPart] });
      } else if (m.role === 'user' && m.images?.length) {
        const parts = m.images.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.data } }));
        if (m.content) parts.push({ text: m.content });
        const prev = contents[contents.length - 1];
        if (prev && prev.role === 'user' && Array.isArray(prev.parts)) prev.parts.push(...parts);
        else contents.push({ role: 'user', parts });
      } else {
        const role = m.role === 'assistant' ? 'model' : 'user';
        const prev = contents[contents.length - 1];
        if (prev && prev.role === role && Array.isArray(prev.parts) && !prev.parts.some((p) => p?.functionCall)) {
          prev.parts.push({ text: m.content });
        } else {
          contents.push({ role, parts: [{ text: m.content }] });
        }
      }
    }
    let gemBudget = normEffort && GEMINI_THINK_BUDGETS[normEffort] !== undefined ? GEMINI_THINK_BUDGETS[normEffort] : undefined;
    if (gemBudget !== undefined) {
      if (/gemini-2\.5-pro/i.test(modelId) && gemBudget === 0) gemBudget = 128;
      else if (/flash/i.test(modelId) && gemBudget > 24576) gemBudget = 24576;
    }
    const gemMaxTokens = gemBudget && gemBudget > 0 && maxTokens > 512 ? Math.max(maxTokens, gemBudget + 8192) : maxTokens;
    const generationConfig = { maxOutputTokens: gemMaxTokens };
    if (gemBudget !== undefined) {
      generationConfig.thinkingConfig = { thinkingBudget: gemBudget };
    }
    const bodyObj = { contents, generationConfig };
    if (sysParts.length > 0) bodyObj.systemInstruction = { parts: [{ text: sysParts.join('\n\n') }] };
    if (hasTools && (!disableToolUse || hasHistoryFnParts)) {
      const stripMeta = (n) => {
        if (Array.isArray(n)) return n.map(stripMeta);
        if (!n || typeof n !== 'object') return n;
        const o = {};
        for (const [k, v] of Object.entries(n)) {
          if (k === 'properties' && v && typeof v === 'object' && !Array.isArray(v)) {
            o.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, stripMeta(pv)]));
          } else if (k !== 'additionalProperties' && k !== '$schema') o[k] = stripMeta(v);
        }
        return o;
      };
      bodyObj.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: stripMeta(t.parameters) })) }];
      if (disableToolUse && allowForcedToolChoiceNone) bodyObj.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
    }
    return { endpoint: `${baseUrl}/models/${cleanModel}:streamGenerateContent?alt=sse`, bodyObj };
  }

  if (protocol === 'ollama') {
    const ollamaMsgs = [];
    if (system) ollamaMsgs.push({ role: 'system', content: system });
    for (const m of messages) {
      if (m.role === 'assistant' && m.toolCalls?.length) {
        ollamaMsgs.push({
          role: 'assistant',
          content: m.content || '',
          tool_calls: m.toolCalls.map((tc) => ({ function: { name: tc.name, arguments: tc.args || {} } })),
        });
      } else if (m.role === 'tool') {
        ollamaMsgs.push({ role: 'tool', content: m.content || '', name: m.toolName || '' });
      } else {
        const msgObj = { role: m.role, content: m.content || '' };
        if (m.images?.length) msgObj.images = m.images.map((img) => img.data);
        ollamaMsgs.push(msgObj);
      }
    }
    const bodyObj = { model: modelId, messages: ollamaMsgs, stream: true, options: { num_predict: maxTokens } };
    if (normEffort) bodyObj.think = normEffort !== 'off';
    if (hasTools && !disableToolUse) {
      bodyObj.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    }
    return { endpoint: `${baseUrl}/api/chat`, bodyObj };
  }

  const normOaiCallId = (id) => {
    const s = String(id || '');
    return s.startsWith('fc_') ? `call_${s.slice(3)}` : s;
  };

  if (protocol === 'openai-responses') {
    const respInput = [];
    let hasHistoryToolCalls = false;
    const sysRole = opts.forceSystemRole ? 'system' : 'developer';
    if (system) respInput.push({ role: sysRole, content: system });
    for (const m of messages) {
      if (m.role === 'system') {
        respInput.push({ role: sysRole, content: m.content });
      } else if (m.role === 'assistant' && m.toolCalls?.length) {
        hasHistoryToolCalls = true;
        if (!opts.omitEncryptedReasoning) {
          for (const b of m.thinkingBlocks || []) {
            if (b?.type === 'responses_reasoning' && b.encryptedContent) {
              const rItem = {
                type: 'reasoning',
                summary: Array.isArray(b.summary) ? b.summary : [],
                encrypted_content: b.encryptedContent,
              };
              if (b.id) rItem.id = b.id;
              respInput.push(rItem);
            }
          }
        }
        if (m.content) {
          respInput.push({ role: 'assistant', content: [{ type: 'output_text', text: m.content }] });
        }
        for (const tc of m.toolCalls) {
          respInput.push({
            type: 'function_call',
            call_id: normOaiCallId(tc.id),
            name: tc.name,
            arguments: JSON.stringify(tc.args || {}),
          });
        }
      } else if (m.role === 'tool') {
        hasHistoryToolCalls = true;
        respInput.push({
          type: 'function_call_output',
          call_id: normOaiCallId(m.toolCallId),
          output: String(m.content ?? ''),
        });
      } else if (m.role === 'user' && m.images?.length) {
        const parts = [];
        if (m.content) parts.push({ type: 'input_text', text: m.content });
        for (const img of m.images) {
          parts.push({ type: 'input_image', image_url: `data:${img.mimeType};base64,${img.data}` });
        }
        respInput.push({ role: 'user', content: parts });
      } else {
        respInput.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content || '' });
      }
    }
    let effRespMaxTokens = Math.max(16, maxTokens);
    if (!opts.respectExplicitMaxTokens && maxTokens > 512 && normEffort && normEffort !== 'off') {
      if (normEffort === 'max') effRespMaxTokens = Math.max(maxTokens, 32000);
      else if (normEffort === 'xhigh') effRespMaxTokens = Math.max(maxTokens, 28672);
    }
    const bodyObj = { model: modelId, input: respInput, stream: true, store: false, max_output_tokens: effRespMaxTokens };
    if (opts.sessionCacheKey && !opts.omitPromptCacheKey) bodyObj.prompt_cache_key = opts.sessionCacheKey;
    if (normEffort && normEffort !== 'off') {
      bodyObj.reasoning = opts.omitReasoningSummary ? { effort: normEffort } : { effort: normEffort, summary: 'auto' };
      if (!opts.omitEncryptedReasoning) bodyObj.include = ['reasoning.encrypted_content'];
    } else if (normEffort === 'off' && !opts.omitOffReasoning && /^(?:o[134](?:$|[-_])|gpt-[56]|codex)/i.test(modelId)) {
      bodyObj.reasoning = { effort: 'minimal' };
    }
    if (hasTools && (!disableToolUse || hasHistoryToolCalls)) {
      bodyObj.tools = tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters }));
      if (disableToolUse && allowForcedToolChoiceNone) bodyObj.tool_choice = 'none';
    }
    return { endpoint: `${baseUrl}/responses`, bodyObj };
  }

  // Default: openai-completions
  const isOaiReasoningFamily = /^(?:o[134](?:$|[-_])|gpt-[56]|codex)/i.test(modelId);
  const isClaudeFamily = /(?:claude|anthropic|sonnet|opus|haiku)/i.test(modelId);
  const enableOaiClaudeCache = isClaudeFamily && !opts.omitCacheControl;
  const oaiMsgs = [];
  let hasHistoryToolCalls = false;
  if (system) {
    if (isOaiReasoningFamily && !opts.forceSystemRole) {
      oaiMsgs.push({ role: 'developer', content: system });
    } else if (enableOaiClaudeCache && system.length >= 1024) {
      oaiMsgs.push({ role: 'system', content: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] });
    } else {
      oaiMsgs.push({ role: 'system', content: system });
    }
  }
  for (const m of messages) {
    if (m.role === 'assistant' && m.toolCalls?.length) {
      hasHistoryToolCalls = true;
      oaiMsgs.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: normOaiCallId(tc.id),
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
        })),
      });
    } else if (m.role === 'tool') {
      hasHistoryToolCalls = true;
      oaiMsgs.push({ role: 'tool', tool_call_id: normOaiCallId(m.toolCallId), content: m.content || '' });
    } else if (m.role === 'user' && m.images?.length) {
      const parts = [];
      if (m.content) parts.push({ type: 'text', text: m.content });
      for (const img of m.images) {
        parts.push({ type: 'image_url', image_url: { url: `data:${img.mimeType};base64,${img.data}` } });
      }
      oaiMsgs.push({ role: 'user', content: parts });
    } else {
      oaiMsgs.push({ role: m.role, content: m.content });
    }
  }
  if (enableOaiClaudeCache && oaiMsgs.length >= 4) {
    for (let hi = oaiMsgs.length - 2; hi >= 1; hi -= 1) {
      const hm = oaiMsgs[hi];
      if (hm?.role === 'user' && typeof hm.content === 'string' && hm.content.length >= 256) {
        hm.content = [{ type: 'text', text: hm.content, cache_control: { type: 'ephemeral' } }];
        break;
      }
    }
  }
  const isOfficialOpenAiReasoning =
    opts.useMaxCompletionTokens !== undefined
      ? opts.useMaxCompletionTokens
      : /api\.openai\.com/i.test(baseUrl) && isOaiReasoningFamily;
  let effOaiMaxTokens = maxTokens;
  if (!opts.respectExplicitMaxTokens && !isOfficialOpenAiReasoning && maxTokens > 512 && normEffort && normEffort !== 'off') {
    if (normEffort === 'max') effOaiMaxTokens = Math.max(maxTokens, 32000);
    else if (normEffort === 'xhigh') effOaiMaxTokens = Math.max(maxTokens, 28672);
    else if (normEffort === 'high' && isClaudeFamily) effOaiMaxTokens = Math.max(maxTokens, 24576);
  }
  const bodyObj = { model: modelId, messages: oaiMsgs, stream: true };
  if (isOfficialOpenAiReasoning) bodyObj.max_completion_tokens = effOaiMaxTokens;
  else bodyObj.max_tokens = effOaiMaxTokens;
  if (!opts.omitStreamOptions) {
    bodyObj.stream_options = { include_usage: true };
  }
  if (opts.sessionCacheKey && !opts.omitPromptCacheKey && isOaiReasoningFamily) {
    bodyObj.prompt_cache_key = opts.sessionCacheKey;
    if (!isOfficialOpenAiReasoning) bodyObj.user = opts.sessionCacheKey;
  }

  if (normEffort && normEffort !== 'off') bodyObj.reasoning_effort = normEffort;
  if (hasTools && (!disableToolUse || hasHistoryToolCalls)) {
    bodyObj.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    if (disableToolUse && allowForcedToolChoiceNone) bodyObj.tool_choice = 'none';
  }
  return { endpoint: `${baseUrl}/chat/completions`, bodyObj };
}

function maxPositiveInt(...vals) {
  let best = 0;
  for (const v of vals) {
    const n = Number(v);
    if (Number.isFinite(n) && n > best) best = Math.trunc(n);
  }
  return best;
}

export function extractChunkUsage(protocol, obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (protocol === 'anthropic-messages') {
    const u = obj?.message?.usage || obj?.usage || obj?.delta?.usage;
    if (!u || typeof u !== 'object') return null;
    const cached = Math.max(0, Number(u.cache_read_input_tokens) || 0);
    const created = Math.max(0, Number(u.cache_creation_input_tokens) || 0);
    const rawIn = Number(u.input_tokens);
    const rawOut = Number(u.output_tokens);
    return {
      inputTokens: Number.isFinite(rawIn) ? rawIn + cached + created : undefined,
      outputTokens: Number.isFinite(rawOut) ? rawOut : undefined,
      cachedTokens: cached > 0 ? cached : undefined,
      cacheWriteTokens: created > 0 ? created : undefined,
    };
  }
  if (protocol === 'google-gemini') {
    const u = obj?.usageMetadata;
    if (!u || typeof u !== 'object') return null;
    const inp = Number(u.promptTokenCount);
    const out = (Number(u.candidatesTokenCount) || 0) + (Number(u.thoughtsTokenCount) || 0);
    const cached = Number(u.cachedContentTokenCount);
    return {
      inputTokens: Number.isFinite(inp) && inp > 0 ? inp : undefined,
      outputTokens: out > 0 ? out : undefined,
      cachedTokens: Number.isFinite(cached) && cached > 0 ? cached : undefined,
    };
  }
  if (protocol === 'ollama') {
    const inp = Number(obj?.prompt_eval_count);
    const out = Number(obj?.eval_count);
    if (!Number.isFinite(inp) && !Number.isFinite(out)) return null;
    return {
      inputTokens: Number.isFinite(inp) && inp > 0 ? inp : undefined,
      outputTokens: Number.isFinite(out) && out > 0 ? out : undefined,
    };
  }
  const u = obj?.usage || obj?.response?.usage;
  if (!u || typeof u !== 'object') return null;
  const rawIn = Number(u.prompt_tokens ?? u.input_tokens);
  const out = Number(u.completion_tokens ?? u.output_tokens);
  const cached = maxPositiveInt(
    u.prompt_tokens_details?.cached_tokens,
    u.input_tokens_details?.cached_tokens,
    u.cache_read_input_tokens,
    u.cached_tokens,
    u.prompt_cache_hit_tokens,
    u.billing_usage?.claude_usage?.cache_read_input_tokens
  );
  const created = maxPositiveInt(
    u.cache_creation_input_tokens,
    u.input_tokens_details?.cache_write_tokens,
    u.billing_usage?.claude_usage?.cache_creation_input_tokens
  );
  const isAnthropicUnbundled =
    Number.isFinite(rawIn) &&
    (u.usage_semantic === 'anthropic' || (u.prompt_tokens === undefined && (cached > 0 || created > 0) && u.cache_read_input_tokens !== undefined));
  const inp = isAnthropicUnbundled ? rawIn + cached + created : rawIn;
  if (!Number.isFinite(inp) && !Number.isFinite(out) && cached <= 0 && created <= 0) return null;
  return {
    inputTokens: Number.isFinite(inp) ? inp : undefined,
    outputTokens: Number.isFinite(out) ? out : undefined,
    cachedTokens: cached > 0 ? cached : undefined,
    cacheWriteTokens: created > 0 ? created : undefined,
  };
}

export function mergeStreamUsage(acc, patch) {
  if (!patch) return acc;
  const next = acc || { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 };
  if (typeof patch.inputTokens === 'number' && patch.inputTokens >= next.inputTokens) next.inputTokens = patch.inputTokens;
  if (typeof patch.outputTokens === 'number' && patch.outputTokens >= next.outputTokens) next.outputTokens = patch.outputTokens;
  if (typeof patch.cachedTokens === 'number' && patch.cachedTokens >= next.cachedTokens) next.cachedTokens = patch.cachedTokens;
  if (typeof patch.cacheWriteTokens === 'number' && patch.cacheWriteTokens >= (next.cacheWriteTokens || 0)) {
    next.cacheWriteTokens = patch.cacheWriteTokens;
  }
  return next.inputTokens > 0 || next.outputTokens > 0 || next.cachedTokens > 0 || next.cacheWriteTokens > 0 ? next : acc;
}

function extractResponsesOutputItems(outputItems, ctx, { emitFallbackText = false, emitFallbackReasoning = false } = {}) {
  if (!Array.isArray(outputItems)) return;
  outputItems.forEach((item, outIdx) => {
    if (!item || typeof item !== 'object') return;
    if (item.type === 'function_call' && item.name) {
      ctx.upsertRespFunctionCall(outIdx, item);
    } else if (item.type === 'reasoning') {
      if (item.encrypted_content) ctx.saveRespReasoningItem(outIdx, item);
      if (emitFallbackReasoning && Array.isArray(item.summary)) {
        const sumTxt = item.summary.map((s) => s?.text || '').filter(Boolean).join('\n\n');
        if (sumTxt) ctx.emitDelta({ reasoningDelta: sumTxt });
      }
    } else if (emitFallbackText && item.type === 'message' && Array.isArray(item.content)) {
      for (const c of item.content) {
        if ((c?.type === 'output_text' || c?.type === 'text') && c.text) {
          ctx.splitter.push(String(c.text));
        }
      }
    }
  });
}

export function handleResponsesSseEvent(obj, ctx) {
  const t = String(obj?.type || '');
  if (t === 'error' || t === 'response.failed') {
    const errObj = obj?.error || obj?.response?.error;
    const incReason = obj?.response?.incomplete_details?.reason || obj?.incomplete_details?.reason || '';
    const detail = [errObj?.code, errObj?.type, incReason].filter(Boolean).join('/');
    const rawMsg = errObj?.message || (typeof errObj === 'string' ? errObj : '');
    const msg = rawMsg
      ? (detail && !rawMsg.includes(detail) ? `${rawMsg} (${detail})` : rawMsg)
      : (detail ? `Responses stream failed (${detail})` : 'Responses stream failed');
    throw new Error(String(msg));
  }
  if (t === 'response.reasoning_summary_part.added' && Number(obj?.summary_index) > 0 && ctx.hasReasoning()) {
    ctx.emitDelta({ reasoningDelta: '\n\n' });
    return false;
  }
  if ((t === 'response.reasoning_summary_text.delta' || t === 'response.reasoning_text.delta') && typeof obj.delta === 'string' && obj.delta) {
    ctx.markReasoningDelta();
    ctx.emitDelta({ reasoningDelta: obj.delta });
    return false;
  }
  if (t === 'response.output_text.delta' && typeof obj.delta === 'string' && obj.delta) {
    ctx.markTextDelta();
    ctx.splitter.push(obj.delta);
    return false;
  }
  if (t === 'response.output_item.added' && obj?.item?.type === 'function_call') {
    ctx.upsertRespFunctionCall(obj.output_index ?? 0, obj.item, false);
    return false;
  }
  if (t === 'response.function_call_arguments.delta' && typeof obj.delta === 'string' && obj.delta) {
    ctx.pushToolCallPart(`resp-fc-${obj.output_index ?? 0}`, { argsChunk: obj.delta });
    return false;
  }
  if (t === 'response.output_item.done' && obj?.item) {
    const outIdx = obj.output_index ?? 0;
    const item = obj.item;
    if (item.type === 'function_call') {
      ctx.upsertRespFunctionCall(outIdx, item, true);
    } else if (item.type === 'reasoning') {
      if (item.encrypted_content) ctx.saveRespReasoningItem(outIdx, item);
      if (!ctx.sawReasoningDelta() && Array.isArray(item.summary)) {
        const sumTxt = item.summary.map((s) => s?.text || '').filter(Boolean).join('\n\n');
        if (sumTxt) { ctx.markReasoningDelta(); ctx.emitDelta({ reasoningDelta: sumTxt }); }
      }
    } else if (item.type === 'message' && !ctx.sawTextDelta() && Array.isArray(item.content)) {
      for (const c of item.content) {
        if ((c?.type === 'output_text' || c?.type === 'text') && c.text) {
          ctx.markTextDelta();
          ctx.splitter.push(String(c.text));
        }
      }
    }
    return false;
  }
  if (t === 'response.completed' || t === 'response.done' || t === 'response.incomplete') {
    const resp = obj?.response || {};
    const isInc = t === 'response.incomplete' || resp.status === 'incomplete';
    ctx.setTerminal(isInc ? (resp.incomplete_details?.reason === 'max_output_tokens' ? 'length' : 'incomplete') : 'stop');
    extractResponsesOutputItems(resp.output, ctx, {
      emitFallbackText: !ctx.sawTextDelta(),
      emitFallbackReasoning: !ctx.sawReasoningDelta(),
    });
    return true;
  }
  return false;
}

export function applyNonStreamJsonPayload(protocol, json, ctx) {
  let finishReason = String(
    json?.stop_reason || json?.candidates?.[0]?.finishReason || json?.choices?.[0]?.finish_reason || ''
  );
  if (protocol === 'openai-responses' || Array.isArray(json?.output)) {
    if (json?.status === 'incomplete') {
      finishReason = json?.incomplete_details?.reason === 'max_output_tokens' ? 'length' : 'incomplete';
    } else if (!finishReason) {
      finishReason = 'stop';
    }
    extractResponsesOutputItems(json?.output, ctx, { emitFallbackText: true, emitFallbackReasoning: true });
  } else if (protocol === 'anthropic-messages' && Array.isArray(json?.content)) {
    json.content.forEach((blk, idx) => {
      if (blk?.type === 'thinking' && blk.thinking) {
        ctx.emitDelta({ reasoningDelta: String(blk.thinking) });
        ctx.pushThinkingBlockPart(`ant-th-${idx}`, { type: 'thinking', thinking: blk.thinking, signature: blk.signature || '' });
      } else if (blk?.type === 'redacted_thinking' && blk.data) {
        ctx.pushThinkingBlockPart(`ant-th-${idx}`, { type: 'redacted_thinking', data: blk.data });
      } else if (blk?.type === 'text' && blk.text) {
        ctx.emitDelta({ contentDelta: String(blk.text) });
      } else if (blk?.type === 'tool_use' && blk.name) {
        ctx.pushToolCallPart(`ant-${idx}`, { id: blk.id, name: blk.name, argsObj: blk.input || {} });
      }
    });
  } else if (protocol === 'google-gemini') {
    const parts = json?.candidates?.[0]?.content?.parts || [];
    parts.forEach((p, idx) => {
      if (p?.thought && p.text) ctx.emitDelta({ reasoningDelta: String(p.text) });
      else if (p?.text) ctx.emitDelta({ contentDelta: String(p.text) });
      if (p?.functionCall?.name) {
        ctx.pushToolCallPart(`gem-${idx}`, {
          name: p.functionCall.name,
          argsObj: p.functionCall.args || {},
          thoughtSignature: p.thoughtSignature || '',
        });
      }
    });
  } else {
    const choice = json?.choices?.[0]?.message || {};
    if (choice.reasoning_content || choice.reasoning) {
      ctx.emitDelta({ reasoningDelta: String(choice.reasoning_content || choice.reasoning) });
    }
    if (choice.content) ctx.splitter.push(String(choice.content));
    if (Array.isArray(choice.tool_calls)) {
      choice.tool_calls.forEach((tcItem, idx) => {
        ctx.pushToolCallPart(`oai-${idx}`, {
          id: tcItem?.call_id || tcItem?.id,
          name: tcItem?.function?.name,
          argsChunk: tcItem?.function?.arguments,
        });
      });
    }
  }
  ctx.splitter.end();
  return finishReason;
}

export function createSseDataParser() {
  let buf = '';
  return (line) => {
    const t = String(line || '').trim();
    if (!t) { const p = buf; buf = ''; if (!p) return null; try { return { obj: JSON.parse(p) }; } catch { return null; } }
    if (!t.startsWith('data:')) return null;
    const after = t.slice(5), piece = after.startsWith(' ') ? after.slice(1) : after;
    if (piece.trim() === '[DONE]') { buf = ''; return { done: true }; }
    if (!piece && !buf) return null;
    const cand = buf ? `${buf}\n${piece}` : piece;
    try { const obj = JSON.parse(cand); buf = ''; return { obj }; } catch {}
    if (buf || /^[{\[]/.test(piece.trimStart())) buf = cand.length <= 2097152 ? cand : '';
    return null;
  };
}
