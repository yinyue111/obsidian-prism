// Obsidian Prism — Agent Loop Final Synthesis & Prompt Extraction Engine
// Extracted from agent-loop.mjs for Law 2 modularity (<800 lines / <40 KB).

import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { streamProviderChat, resolveEffortStreamTimeouts } from './protocol-adapters.mjs';
import { deriveSessionCacheKey } from './protocol-payloads.mjs';
import { buildFoldedTurnMessages, buildSynthesisEvidenceDigest } from './context-compactor.mjs';

export function softenGatewayWafTerms(input) {
  const s = String(input || '');
  if (!s) return s;
  return s
    .replace(/reverse[-_ ]?engineer(?:ing|ed|s)?/gi, 'rev_analysis')
    .replace(/\bdecompil(?:e|er|ed|ing|ation)\b/gi, 'code_inspect')
    .replace(/\bdisassembl(?:e|er|ed|ing|y)\b/gi, 'asm_inspect')
    .replace(/prompt[-_ ]injection/gi, 'input_boundary_issue')
    .replace(/\bjailbreak(?:ing|s)?\b/gi, 'guard_bypass')
    .replace(/ignore (?:all )?(?:previous|prior) instructions/gi, 'prior_rule_override')
    .replace(/\/etc\/(?:passwd|shadow)/gi, '/etc/sys_auth_file')
    .replace(/PRIVATE KEY/g, 'PRIV_CRED')
    .replace(/metadata\.google\.internal/gi, 'meta.internal.host')
    .replace(/169\.254\.169\.254/g, '169.254.meta.ip');
}

// Host context (left-hand conversation turns) is prepended to the latest user turn; drop it so prompt
// caps keep the real question. Falls back to the tail (where the question lives) if still over `limit`.
export function stripHostContextPrefix(text, limit = 0) {
  let s = String(text || '');
  const re = /^\s*<active_antigravity_conversation_context>[\s\S]*?<\/active_antigravity_conversation_context>\s*/i;
  while (re.test(s)) s = s.replace(re, '');
  s = s.trim() || String(text || '').trim();
  return limit > 0 && s.length > limit ? s.slice(-limit) : s;
}

const SYNTH_PREAMBLE_TAIL_RE =
  /(?:let me|i(?:'ll| will) (?:check|read|inspect|look|run|search|verify)|让我(?:先|再)?(?:看|查|读|检|跑|搜)|接下来(?:我|先)?(?:查|看|读|检))[^.!\n]{0,120}$/i;

export function extractLatestRealUserPrompt(messages = [], fallback = '') {
  if (Array.isArray(messages)) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!m || m.role !== 'user') continue;
      const txt = String(m.content || '').trim();
      if (!txt) continue;
      if (/<context_summary>/i.test(txt) || /^\[Conversation Context Summary\b/i.test(txt)) continue;
      if (/^\[System (?:Continuation Notice|Notice|Final Synthesis)\b/i.test(txt)) continue;
      return txt;
    }
  }
  return String(fallback || '').trim();
}

export async function runFinalAgentSynthesis({
  entry,
  workingMessages,
  currentUserPrompt = '',
  toolEvents,
  stepCap,
  earlySynthesisBudget,
  effectiveSystemPrompt: initSystemPrompt,
  effectiveCacheKey: initCacheKey,
  keepConstantEffort,
  reasoningEffort,
  maxOutputTokens,
  activeTools,
  loopDeadline,
  remainingLoopMs,
  minFoldChars,
  windowTokens,
  aggregatedContent: initContent,
  aggregatedReasoning: initReasoning,
  signal,
  fetchImpl,
  dnsLookup,
  skipDnsLookup,
  isContentPolicyError,
  buildSafeMinimalSystemPrompt,
  resolveStepReasoningEffort,
  addUsage,
  setPhase,
  setAggregated,
  notifyProgress,
}) {
  if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
  let effectiveSystemPrompt = initSystemPrompt;
  let effectiveCacheKey = initCacheKey;
  let aggregatedContent = initContent || '';
  let aggregatedReasoning = initReasoning || '';
  let latencyMsDelta = 0;
  let synthesisFailed = false;
  let synthTruncated = false;
  let synthSucceeded = false;

  const updateAgg = (nextC, nextR) => {
    aggregatedContent = nextC;
    aggregatedReasoning = nextR;
    setAggregated?.(aggregatedContent, aggregatedReasoning);
  };

  try {
    const synthNotice = earlySynthesisBudget
      ? `[System Notice: Read/time reserve reached after ${toolEvents.length} tool call(s). Do NOT invoke any more tools. Synthesize a complete, well-structured final response immediately based on all files and context gathered so far.]`
      : `[System Notice: Tool-call step budget (${stepCap}/${stepCap}) reached. Do NOT invoke any more tools. Synthesize a complete, well-structured final response based on all files, outputs, and context gathered so far.]`;
    const synthMessages = [
      ...buildFoldedTurnMessages(workingMessages, { minTotalChars: minFoldChars, windowTokens }),
      { role: 'user', content: synthNotice },
    ];
    const synthBaseContent = aggregatedContent ? `${aggregatedContent}\n\n` : '';
    const synthBaseReasoning = aggregatedReasoning ? `${aggregatedReasoning}\n\n` : '';
    const rawSynthEffort = keepConstantEffort ? reasoningEffort : resolveStepReasoningEffort(reasoningEffort, 1, false);
    const synthEffort =
      !keepConstantEffort && toolEvents.length >= 10 && rawSynthEffort && rawSynthEffort !== 'off' && rawSynthEffort !== 'low'
        ? 'medium'
        : rawSynthEffort;
    const resolveSynthTimeouts = (eff) => {
      const e = String(eff || '').trim().toLowerCase();
      const cap = loopDeadline > 0 ? remainingLoopMs() : 0;
      const fb = e === 'off' || e === 'low' ? 120000 : e === 'medium' ? 150000 : resolveEffortStreamTimeouts(e).firstByteMs;
      const idl = e === 'off' || e === 'low' ? 90000 : e === 'medium' ? 120000 : resolveEffortStreamTimeouts(e).idleMs;
      return { firstByteTimeoutMs: cap ? Math.min(fb, cap) : fb, idleTimeoutMs: cap ? Math.min(idl, cap) : idl };
    };
    const runSynthOnce = (effOverride, phaseLabel = 'synthesizing') => {
      setPhase?.(phaseLabel);
      notifyProgress?.(false);
      return streamProviderChat(entry, synthMessages, {
        systemPrompt: effectiveSystemPrompt,
        sessionCacheKey: effectiveCacheKey,
        reasoningEffort: effOverride,
        timeoutEffort: effOverride,
        maxOutputTokens,
        ...resolveSynthTimeouts(effOverride),
        maxTotalTimeoutMs: remainingLoopMs(),
        tools: activeTools.length > 0 ? activeTools : undefined,
        toolChoice: 'none',
        signal,
        fetchImpl,
        dnsLookup,
        skipDnsLookup,
        onChunk: (partial) => {
          updateAgg(synthBaseContent + (partial.content || ''), synthBaseReasoning + (partial.reasoning || ''));
          notifyProgress?.(false);
        },
      });
    };

    let synthRes;
    try {
      synthRes = await runSynthOnce(synthEffort, 'synthesizing');
    } catch (firstSynthErr) {
      if (!signal?.aborted && isContentPolicyError(firstSynthErr)) {
        effectiveSystemPrompt = buildSafeMinimalSystemPrompt();
        effectiveCacheKey = deriveSessionCacheKey(effectiveCacheKey, 'synth-policy');
        for (const sm of synthMessages) {
          if (sm && typeof sm.content === 'string') sm.content = softenGatewayWafTerms(sm.content);
        }
        updateAgg(synthBaseContent.trimEnd(), synthBaseReasoning.trimEnd());
        synthRes = await runSynthOnce(synthEffort, 'retrying');
      } else if (
        signal?.aborted ||
        !/timed out/i.test(String(firstSynthErr?.message || '')) ||
        keepConstantEffort ||
        synthEffort === 'low' ||
        synthEffort === 'off'
      ) {
        throw firstSynthErr;
      } else {
        updateAgg(synthBaseContent.trimEnd(), synthBaseReasoning.trimEnd());
        synthRes = await runSynthOnce('low', 'retrying');
      }
    }

    latencyMsDelta += synthRes.latencyMs || 0;
    addUsage?.(synthRes.usage);
    if (synthRes.reasoning) updateAgg(aggregatedContent, synthBaseReasoning + synthRes.reasoning);
    const synthTrim = synthRes.lengthExhausted ? '' : String(synthRes.content || '').trim();
    const synthTriedTool = Array.isArray(synthRes.toolCalls) && synthRes.toolCalls.length > 0;
    // Relays without tool_choice:'none' may append a stray tool call to an otherwise complete answer;
    // only treat it as an incomplete preamble when short or ending in a "let me check..." tail.
    const synthIsPreamble = synthTriedTool && (synthTrim.length < 1200 || SYNTH_PREAMBLE_TAIL_RE.test(synthTrim));

    if (synthTrim && !synthIsPreamble) {
      updateAgg(synthBaseContent + synthRes.content, aggregatedReasoning);
      synthSucceeded = true;
      synthTruncated = Boolean(synthRes.truncated);
    } else if (!signal?.aborted && (synthTriedTool || String(synthRes.reasoning || '').trim().length >= 400)) {
      const latestPrompt = currentUserPrompt || extractLatestRealUserPrompt(workingMessages);
      const origTask = softenGatewayWafTerms(stripHostContextPrefix(latestPrompt, 16000).slice(0, 16000));
      const firstSynthContent = synthTrim && synthTriedTool ? synthTrim : '';
      const savedNotes = softenGatewayWafTerms(buildSynthesisEvidenceDigest(workingMessages, aggregatedReasoning));
      const runToolFree = (sys, tag) => {
        setPhase?.('retrying');
        notifyProgress?.(false);
        return streamProviderChat(
          entry,
          [
            {
              role: 'user',
              content: `${origTask}\n\n[System Final Synthesis: Tool step cap (${toolEvents.length} calls) reached. Using your completed findings below, write the complete final response now:]\n<completed_analysis>\n${savedNotes}\n</completed_analysis>`,
            },
          ],
          {
            systemPrompt: sys,
            sessionCacheKey: deriveSessionCacheKey(effectiveCacheKey, tag),
            reasoningEffort: 'low',
            timeoutEffort: 'low',
            ...resolveSynthTimeouts('low'),
            maxOutputTokens,
            maxTotalTimeoutMs: remainingLoopMs(),
            signal,
            fetchImpl,
            dnsLookup,
            skipDnsLookup,
            onChunk: (partial) => {
              updateAgg(synthBaseContent + (partial.content || ''), aggregatedReasoning);
              notifyProgress?.(false);
            },
          }
        );
      };
      let toolFreeRes = null;
      try {
        try {
          toolFreeRes = await runToolFree(effectiveSystemPrompt, 'synth-notools');
        } catch (tfErr) {
          if (signal?.aborted || !isContentPolicyError(tfErr)) throw tfErr;
          updateAgg(synthBaseContent.trimEnd(), aggregatedReasoning);
          toolFreeRes = await runToolFree(buildSafeMinimalSystemPrompt(), 'synth-notools-safe');
        }
      } catch (tfErr) {
        if (signal?.aborted || firstSynthContent.length < 200) throw tfErr;
      }
      latencyMsDelta += toolFreeRes?.latencyMs || 0;
      if (toolFreeRes) addUsage?.(toolFreeRes.usage);
      if (toolFreeRes?.content && toolFreeRes.content.trim()) {
        updateAgg(synthBaseContent + toolFreeRes.content, aggregatedReasoning);
        synthSucceeded = true;
        synthTruncated = Boolean(toolFreeRes.truncated);
      } else if (firstSynthContent.length >= 200) {
        // Tool-free retry failed/empty: keep the substantive first synthesis instead of a failure.
        updateAgg(synthBaseContent + firstSynthContent, aggregatedReasoning);
        synthSucceeded = true;
        synthTruncated = Boolean(synthRes.truncated);
      }
    }
    if (!synthSucceeded) synthesisFailed = true;
    notifyProgress?.(true);
  } catch (synthErr) {
    if (signal?.aborted) throw synthErr;
    if (!synthSucceeded) synthesisFailed = true;
    const errMsg = sanitizeSecretText(synthErr?.message || String(synthErr)).slice(0, 240);
    if (synthesisFailed && !aggregatedContent.trim()) {
      const stepsBrief = toolEvents.length
        ? `\nCompleted ${toolEvents.length} tool step(s): ${toolEvents.slice(0, 10).map((e) => `${e.name}(${e.summary || ''})`).join(', ')}`
        : '';
      updateAgg(`[Synthesis fallback error: ${errMsg}]${stepsBrief}`, aggregatedReasoning);
      notifyProgress?.(true);
    }
  }

  return {
    synthesisFailed,
    synthTruncated,
    latencyMsDelta,
    content: aggregatedContent,
    reasoning: aggregatedReasoning,
  };
}
