// Obsidian Prism — Multi-Provider Request Payload Builder & Token/Cache Usage Normalizer
// Extracted from protocol-adapters.mjs for Law 2 modularity (<800 lines / <40 KB).

import { normalizeReasoningEffort } from './providers-catalog.mjs';

export const ANTHROPIC_THINK_BUDGETS = { low: 2048, medium: 8192, high: 16384, xhigh: 31999, max: 56000 };
export const GEMINI_THINK_BUDGETS = { off: 0, low: 2048, medium: 8192, high: 16384, xhigh: 24576, max: 32768 };

export function buildProtocolPayload(protocol, baseUrl, modelId, system, messages, maxTokens, tools, effort, opts = {}) {
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const disableToolUse = opts.toolChoice === 'none';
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
    const thinkBudget =
      !disableToolUse && !hasUnsignedToolTurn && normEffort && normEffort !== 'off'
        ? ANTHROPIC_THINK_BUDGETS[normEffort]
        : 0;
    const effectiveMaxTokens = thinkBudget > 0 ? Math.max(maxTokens, thinkBudget + 8000) : maxTokens;
    const bodyObj = { model: modelId, max_tokens: effectiveMaxTokens, messages: chatMsgs, stream: true };
    if (thinkBudget > 0) bodyObj.thinking = { type: 'enabled', budget_tokens: thinkBudget };
    const sysJoined = sysParts.join('\n\n');
    if (sysJoined) {
      bodyObj.system =
        sysJoined.length >= 1024
          ? [{ type: 'text', text: sysJoined, cache_control: { type: 'ephemeral' } }]
          : sysJoined;
    }
    if (hasTools && (!disableToolUse || hasHistoryToolBlocks)) {
      const enableToolCache = sysJoined.length >= 1024 || tools.length >= 4;
      bodyObj.tools = tools.map((t, idx) => {
        const item = { name: t.name, description: t.description, input_schema: t.parameters };
        if (enableToolCache && idx === tools.length - 1) item.cache_control = { type: 'ephemeral' };
        return item;
      });
      if (disableToolUse && !opts.omitToolChoice) {
        bodyObj.tool_choice = { type: 'none' };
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
      bodyObj.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }];
      if (disableToolUse && !opts.omitToolChoice) {
        bodyObj.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
      }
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

  // Default: openai-completions
  const normOaiCallId = (id) => {
    const s = String(id || '');
    return s.startsWith('fc_') ? `call_${s.slice(3)}` : s;
  };
  const oaiMsgs = [];
  let hasHistoryToolCalls = false;
  if (system) oaiMsgs.push({ role: 'system', content: system });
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
  const isOfficialOpenAiReasoning =
    opts.useMaxCompletionTokens !== undefined
      ? opts.useMaxCompletionTokens
      : /api\.openai\.com/i.test(baseUrl) && /^(?:o[134]|gpt-[56]|codex)/i.test(modelId);
  let effOaiMaxTokens = maxTokens;
  if (!isOfficialOpenAiReasoning && maxTokens > 512 && normEffort && normEffort !== 'off') {
    if (normEffort === 'max') effOaiMaxTokens = Math.max(maxTokens, 64000);
    else if (normEffort === 'xhigh') effOaiMaxTokens = Math.max(maxTokens, 40960);
    else if (normEffort === 'high' && /claude/i.test(modelId)) effOaiMaxTokens = Math.max(maxTokens, 24576);
  }
  const bodyObj = { model: modelId, messages: oaiMsgs, stream: true };
  if (isOfficialOpenAiReasoning) bodyObj.max_completion_tokens = effOaiMaxTokens;
  else bodyObj.max_tokens = effOaiMaxTokens;
  if (!opts.omitStreamOptions) {
    bodyObj.stream_options = { include_usage: true };
  }

  if (normEffort && normEffort !== 'off') {
    bodyObj.reasoning_effort = normEffort;
  }
  if (hasTools && (!disableToolUse || hasHistoryToolCalls)) {
    bodyObj.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    if (disableToolUse && !opts.omitToolChoice) {
      bodyObj.tool_choice = 'none';
    }
  }
  return { endpoint: `${baseUrl}/chat/completions`, bodyObj };
}

export function extractChunkUsage(protocol, obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (protocol === 'anthropic-messages') {
    const u = obj?.message?.usage || obj?.usage;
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
  const u = obj?.usage;
  if (!u || typeof u !== 'object') return null;
  const inp = Number(u.prompt_tokens ?? u.input_tokens);
  const out = Number(u.completion_tokens ?? u.output_tokens);
  const cached = Number(
    u.prompt_tokens_details?.cached_tokens ??
      u.input_tokens_details?.cached_tokens ??
      u.cache_read_input_tokens ??
      0
  );
  if (!Number.isFinite(inp) && !Number.isFinite(out)) return null;
  return {
    inputTokens: Number.isFinite(inp) ? inp : undefined,
    outputTokens: Number.isFinite(out) ? out : undefined,
    cachedTokens: Number.isFinite(cached) && cached > 0 ? cached : undefined,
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
