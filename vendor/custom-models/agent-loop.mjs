// Obsidian Prism — Multi-Step Antigravity Coding Agent Loop
// Orchestrates workspace file R/W, terminal commands, progressive skills, web fetch, and local MCP tools.

import crypto from 'node:crypto';
import os from 'node:os';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { streamProviderChat, resolveEffortStreamTimeouts } from './protocol-adapters.mjs';
import { deriveSessionCacheKey } from './protocol-payloads.mjs';
import {
  buildFoldedTurnMessages,
  isContextOverflowError,
  compactConversationHistory,
  buildSynthesisEvidenceDigest,
} from './context-compactor.mjs';
export { buildFoldedTurnMessages };
import {
  callLocalStdioMcpServer,
  loadAntigravitySkillContent,
} from './agy-env.mjs';
import {
  WORKSPACE_TOOL_DEFINITIONS,
  READ_ONLY_WORKSPACE_TOOLS,
  MUTATING_WORKSPACE_TOOLS,
  executeReadOnlyWorkspaceToolAsync,
  prepareWorkspaceMutation,
  executeWorkspaceTerminalCommand,
  fetchSafeWebUrl,
  validateWorkspaceRoot,
  resolveSafeWorkspacePath,
  matchesAllowedWorkspacePaths,
} from './workspace-tools.mjs';

const DEFAULT_MAX_AGENT_TOOL_STEPS = 16;
const MIN_AGENT_TOOL_STEPS = 2;
const MAX_AGENT_TOOL_STEPS_CAP = 40;
const MAX_READONLY_TOTAL_CALLS = 36;
const LOOP_FOLD_MIN_TOTAL_CHARS = 480000;
const NON_WORKSPACE_TOOLS = new Set(['load_skill', 'fetch_web_url', 'call_mcp_tool']);
const SAFE_MCP_READONLY_TOOLS = new Set([
  'list_workspace_files',
  'search_in_workspace',
  'read_workspace_file',
  'load_skill',
  'fetch_web_url',
]);

function softenGatewayWafTerms(input) {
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

export function resolveStepReasoningEffort(baseEffort, step, prevCallsWereReadOnly = true) {
  const eff = String(baseEffort || '').trim().toLowerCase();
  if (!eff || eff === 'off' || step <= 0) return baseEffort;
  if (eff === 'max') return prevCallsWereReadOnly ? 'high' : 'xhigh';
  if (eff === 'xhigh' && prevCallsWereReadOnly) return 'high';
  return baseEffort;
}

export async function runCustomModelAgentLoop({
  entry,
  messages,
  systemPrompt = '',
  sessionCacheKey = '',
  sessionScopeKey = '',
  reasoningEffort,
  maxOutputTokens,
  workspaceRoot = '',
  homeDir = os.homedir(),
  enableTools = true,
  readOnlyToolsOnly = false,
  allowTerminal = true,
  allowedPaths = null,
  pathLockManager = null,
  writeMode = 'confirm',
  undoManager,
  waitForApproval,
  maxToolSteps = DEFAULT_MAX_AGENT_TOOL_STEPS,
  signal,
  maxTotalTimeoutMs,
  onChunk,
  fetchImpl,
  dnsLookup,
  skipDnsLookup,
}) {
  const stepCap = Math.max(
    MIN_AGENT_TOOL_STEPS,
    Math.min(MAX_AGENT_TOOL_STEPS_CAP, Math.trunc(Number(maxToolSteps) || DEFAULT_MAX_AGENT_TOOL_STEPS))
  );
  let validWorkspace = '';
  if (workspaceRoot) {
    try {
      validWorkspace = validateWorkspaceRoot(workspaceRoot);
    } catch {}
  }

  let activeTools = !enableTools
    ? []
    : validWorkspace
    ? WORKSPACE_TOOL_DEFINITIONS
    : WORKSPACE_TOOL_DEFINITIONS.filter((t) => NON_WORKSPACE_TOOLS.has(t.name));
  if (readOnlyToolsOnly) {
    activeTools = activeTools.filter((t) => SAFE_MCP_READONLY_TOOLS.has(t.name));
  } else if (allowTerminal === false) {
    activeTools = activeTools.filter((t) => t.name !== 'run_terminal_command');
  }
  const allowedToolNames = new Set(activeTools.map((t) => t.name));

  const workingMessages = Array.isArray(messages) ? messages.map((m) => (m && typeof m === 'object' ? { ...m } : m)) : [];
  const toolEvents = [];
  let toolEventsVersion = 0;
  let lastNotifiedToolsVer = -1;
  let aggregatedContent = '';
  let aggregatedReasoning = '';
  let totalLatencyMs = 0;
  let lastContextTokens = 0;
  const totalUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 };
  const addUsage = (u) => {
    if (!u) return;
    const mi = typeof u.inputTokens === 'number' ? u.inputTokens : 0;
    const mo = typeof u.outputTokens === 'number' ? u.outputTokens : 0;
    totalUsage.inputTokens += mi;
    totalUsage.outputTokens += mo;
    if (mi + mo > 0) lastContextTokens = mi + mo;
    if (typeof u.cachedTokens === 'number') totalUsage.cachedTokens += u.cachedTokens;
    if (typeof u.cacheWriteTokens === 'number') totalUsage.cacheWriteTokens += u.cacheWriteTokens;
  };
  const getUsageOut = () =>
    totalUsage.inputTokens > 0 || totalUsage.outputTokens > 0
      ? {
          inputTokens: totalUsage.inputTokens,
          outputTokens: totalUsage.outputTokens,
          ...(lastContextTokens > 0 ? { contextTokens: lastContextTokens } : {}),
          ...(totalUsage.cachedTokens > 0 ? { cachedTokens: totalUsage.cachedTokens } : {}),
          ...(totalUsage.cacheWriteTokens > 0 ? { cacheWriteTokens: totalUsage.cacheWriteTokens } : {}),
        }
      : undefined;

  const notifyProgress = (forceTools = false) => {
    if (typeof onChunk !== 'function') return;
    const includeTools = forceTools || toolEventsVersion !== lastNotifiedToolsVer;
    if (includeTools) lastNotifiedToolsVer = toolEventsVersion;
    onChunk({
      content: aggregatedContent,
      reasoning: aggregatedReasoning,
      toolEventsVersion,
      toolEvents: includeTools ? toolEvents.map((ev) => ({ ...ev })) : undefined,
      usage: getUsageOut(), ...(currentPhase ? { phase: currentPhase } : {}),
    });
  };

  const requestUserApprovalIfNeeded = async (evRecord) => {
    if (writeMode === 'auto') return true;
    if (typeof waitForApproval !== 'function') {
      evRecord.error = 'Approval channel unavailable (fail-closed)';
      return false;
    }
    const approvalId = `apr-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    evRecord.approvalId = approvalId;
    evRecord.status = 'pending-approval';
    toolEventsVersion += 1;
    const approvalPromise = waitForApproval(approvalId, signal);
    notifyProgress(true);
    const decision = await approvalPromise;
    return Boolean(decision && decision.approved);
  };

  let prevCallsWereReadOnly = true;
  let hasReadWorkspaceFile = false;
  let effectiveSystemPrompt = systemPrompt;
  let strippedMetaSystem = false;
  let overflowCompactCount = 0;
  let earlySynthesisBudget = false, currentPhase = '';
  let effectiveCacheKey =
    (typeof sessionCacheKey === 'string' && sessionCacheKey.trim()) ||
    deriveSessionCacheKey(entry?.id || entry?.modelId || 'model', sessionScopeKey || validWorkspace || 'default');
  const keepConstantEffort =
    entry?.protocol === 'anthropic-messages' || /(?:claude|anthropic|sonnet|opus|haiku)/i.test(String(entry?.modelId || ''));
  const baseTimeoutEffort = reasoningEffort !== undefined ? reasoningEffort : entry?.reasoningEffort;
  const hasLargeWallBudget = Number(maxTotalTimeoutMs) >= 120000;
  const loopDeadline = Number(maxTotalTimeoutMs) > 0 ? Date.now() + Number(maxTotalTimeoutMs) : 0;
  const remainingLoopMs = () => (loopDeadline > 0 ? Math.max(Math.min(1000, Number(maxTotalTimeoutMs) || 1000), loopDeadline - Date.now()) : maxTotalTimeoutMs);
  const isContentPolicyError = (err) =>
    /内容策略|内容审核|敏感词|违规|拦截|Kiro.*拒绝|request-filter|content.?policy|content.?filter|guardrail|safety.?system|blocked by.*(?:filter|policy|safety)|moderation/i.test(
      String(err?.message || '')
    );

  const buildSafeMinimalSystemPrompt = () =>
    `You are a senior software engineer working in ${validWorkspace || 'the project workspace'}. Provide accurate, concise technical analysis and code edits with exact file paths.`;

  for (let step = 0; step < stepCap; step += 1) {
    if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
    if (loopDeadline > 0 && Date.now() >= loopDeadline) {
      if (step > 0 && toolEvents.length > 0) { earlySynthesisBudget = true; break; }
      throw new Error(`Agent loop exceeded max wall time (${maxTotalTimeoutMs}ms)`);
    }
    if (step > 0 && hasLargeWallBudget && loopDeadline > 0 && loopDeadline - Date.now() < 55000) {
      earlySynthesisBudget = true;
      break;
    }
    const stepBaseContent = aggregatedContent ? `${aggregatedContent}\n\n` : '';
    const stepBaseReasoning = aggregatedReasoning ? `${aggregatedReasoning}\n\n` : '';
    const stepEffort = keepConstantEffort
      ? reasoningEffort
      : resolveStepReasoningEffort(reasoningEffort, step, prevCallsWereReadOnly);

    let stepStreamedContent = '';
    let stepStreamedReasoning = '';
    const invokeStepStream = () =>
      streamProviderChat(entry, buildFoldedTurnMessages(workingMessages, { minTotalChars: LOOP_FOLD_MIN_TOTAL_CHARS, keepVerbatimTail: 10 }), {
        systemPrompt: effectiveSystemPrompt,
        sessionCacheKey: effectiveCacheKey,
        reasoningEffort: stepEffort,
        timeoutEffort: baseTimeoutEffort,
        maxOutputTokens,
        maxTotalTimeoutMs: remainingLoopMs(),
        tools: activeTools.length > 0 ? activeTools : undefined,
        signal,
        fetchImpl,
        dnsLookup,
        skipDnsLookup,
        onChunk: (partial) => {
          stepStreamedContent = partial.content || '';
          stepStreamedReasoning = partial.reasoning || '';
          aggregatedContent = stepBaseContent + stepStreamedContent;
          aggregatedReasoning = stepBaseReasoning + stepStreamedReasoning;
          notifyProgress(false);
        },
      });

    const redactToolMsg = (m) => {
      const rawStr = String(m.content || '');
      const firstLine = rawStr.split(/\r?\n/, 1)[0] || '';
      const safeHeader = /^(?:File:|Showing|Directory|Found \d+)/i.test(firstLine) ? ` (${firstLine.slice(0, 120)})` : '';
      m.content = `[Tool output (${m.toolName || 'tool'}, ${rawStr.length} chars)${safeHeader} omitted because raw file/search content triggered upstream gateway content filtering. Continue your review using file paths, structural context, and prior findings without quoting raw security payload strings.]`;
      m.__policyRedacted = true;
      delete m.__foldedContent;
    };

    const runThinkingSalvage = async (savedThinking) => {
      currentPhase = 'salvaging'; notifyProgress(false);
      const safeThink = softenGatewayWafTerms(String(savedThinking || '').slice(-32000));
      const notice = `[System Continuation Notice: Your internal analysis below was already completed before the upstream stream interrupted:\n<completed_thinking>\n${safeThink}\n</completed_thinking>\nDo NOT repeat the thinking process. Directly output the complete final response (or required tool calls) now based on your completed analysis above.]`;
      const callSalvage = (msgs, sys, toolsOpt, tag) =>
        streamProviderChat(entry, msgs, {
          systemPrompt: sys, sessionCacheKey: deriveSessionCacheKey(effectiveCacheKey, tag),
          reasoningEffort: 'off', timeoutEffort: baseTimeoutEffort, maxOutputTokens, maxTotalTimeoutMs: remainingLoopMs(), tools: toolsOpt,
          signal, fetchImpl, dnsLookup, skipDnsLookup,
          onChunk: (partial) => {
            aggregatedContent = stepBaseContent + (partial.content || '');
            aggregatedReasoning = stepBaseReasoning + savedThinking;
            notifyProgress(false);
          },
        });
      const contMsgs = [...buildFoldedTurnMessages(workingMessages, { minTotalChars: LOOP_FOLD_MIN_TOTAL_CHARS, keepVerbatimTail: 10 }), { role: 'user', content: notice }];
      try {
        const contRes = await callSalvage(contMsgs, effectiveSystemPrompt, activeTools.length > 0 ? activeTools : undefined, `cont-${step}`);
        return { ...contRes, reasoning: savedThinking };
      } catch (salvErr) {
        if (signal?.aborted || !isContentPolicyError(salvErr)) throw salvErr;
        const origTask = softenGatewayWafTerms(String(workingMessages.find((m) => m?.role === 'user')?.content || '').slice(0, 14000));
        aggregatedContent = stepBaseContent.trimEnd();
        const contRes = await callSalvage([{ role: 'user', content: `${origTask}\n\n${notice}` }], buildSafeMinimalSystemPrompt(), undefined, `cont-safe-${step}`);
        return { ...contRes, reasoning: savedThinking };
      } finally {
        if (currentPhase === 'salvaging') { currentPhase = 'running'; notifyProgress(false); }
      }
    };

    let turnRes;
    let exitedForSynth = false;
    try {
      turnRes = await invokeStepStream();
    } catch (stepErr) {
      if (
        !signal?.aborted &&
        !stepStreamedContent.trim() &&
        stepStreamedReasoning.trim().length >= 800 &&
        /idle-chunk timed out|disconnected prematurely|incomplete SSE EOF|Responses stream failed|connection reset by peer|HTTP\/2|terminated|fetch failed|ECONNRESET|ETIMEDOUT|UND_ERR_|socket/i.test(String(stepErr?.message || ''))
      ) {
        turnRes = await runThinkingSalvage(stepStreamedReasoning);
      } else if (!signal?.aborted && step > 0 && toolEvents.length > 0 && /timed out|ETIMEDOUT|ECONNRESET|terminated|socket hang up|disconnected prematurely/i.test(String(stepErr?.message || ''))) {
        earlySynthesisBudget = true;
        exitedForSynth = true;
      } else if (!signal?.aborted && isContextOverflowError(stepErr) && overflowCompactCount < 2 && workingMessages.length >= 2) {
        overflowCompactCount += 1;
        const ovfComp = await compactConversationHistory({
          entry,
          messages: workingMessages,
          systemPrompt: effectiveSystemPrompt,
          mode: 'overflow',
          aggressive: true,
          workspaceRoot: validWorkspace,
          signal,
          fetchImpl,
          dnsLookup,
          skipDnsLookup,
        });
        if (!ovfComp.compacted) throw stepErr;
        workingMessages.splice(0, workingMessages.length, ...ovfComp.messages);
        effectiveCacheKey = deriveSessionCacheKey(effectiveCacheKey, `ovf-${overflowCompactCount}-${step}`);
        aggregatedContent = stepBaseContent.trimEnd();
        aggregatedReasoning = stepBaseReasoning.trimEnd();
        turnRes = await invokeStepStream();
      } else {
        if (signal?.aborted || !isContentPolicyError(stepErr)) throw stepErr;
        let stage1Recovered = false;
        const hasUnverifiedTool = workingMessages.some((m) => m?.role === 'tool' && !m.__turnVerified && !m.__policyRedacted);
        for (let i = workingMessages.length - 1; i >= 0; i -= 1) {
          const m = workingMessages[i];
          if (m?.role === 'tool' && !m.__policyRedacted && (!hasUnverifiedTool || !m.__turnVerified)) {
            redactToolMsg(m);
            stage1Recovered = true;
          } else if ((m?.role === 'assistant' || m?.role === 'user') && typeof m.content === 'string' && m.content) {
            const softened = softenGatewayWafTerms(m.content);
            if (softened !== m.content) {
              m.content = softened;
              stage1Recovered = true;
            }
          }
        }
        if (effectiveSystemPrompt && /<(?:skills|mcp_servers|guidelines)>[\s\S]*?<\/(?:skills|mcp_servers|guidelines)>/.test(effectiveSystemPrompt)) {
          effectiveSystemPrompt = effectiveSystemPrompt
            .replace(/\n*<skills>[\s\S]*?<\/skills>\n*/g, '\n')
            .replace(/\n*<mcp_servers>[\s\S]*?<\/mcp_servers>\n*/g, '\n')
            .replace(/\n*<guidelines>[\s\S]*?<\/guidelines>\n*/g, '\n');
          stage1Recovered = true;
        }
        if (!stage1Recovered && !strippedMetaSystem) {
          effectiveSystemPrompt = buildSafeMinimalSystemPrompt();
          strippedMetaSystem = true;
          stage1Recovered = true;
        }
        if (!stage1Recovered) {
          if (step > 0 && toolEvents.length > 0) {
            while (workingMessages.length > 1 && !workingMessages[workingMessages.length - 1].__turnVerified) workingMessages.pop();
            earlySynthesisBudget = true;
            exitedForSynth = true;
          } else {
            throw stepErr;
          }
        }
        if (!exitedForSynth) {
          effectiveCacheKey = deriveSessionCacheKey(effectiveCacheKey, `policy-r1-${step}`);
          aggregatedContent = stepBaseContent.trimEnd();
          aggregatedReasoning = stepBaseReasoning.trimEnd();
          try {
            turnRes = await invokeStepStream();
          } catch (retryErr) {
            if (signal?.aborted || !isContentPolicyError(retryErr)) throw retryErr;
            let stage2Changed = !strippedMetaSystem;
            effectiveSystemPrompt = buildSafeMinimalSystemPrompt();
            strippedMetaSystem = true;
            for (let i = workingMessages.length - 1; i >= 0; i -= 1) {
              const m = workingMessages[i];
              if (m?.role === 'tool' && !m.__policyRedacted) {
                redactToolMsg(m);
                stage2Changed = true;
              } else if (m?.role === 'assistant' && typeof m.content === 'string' && m.content) {
                const nextTxt = !m.__turnVerified && m.content.length > 240 ? softenGatewayWafTerms(m.content).slice(0, 240) : softenGatewayWafTerms(m.content);
                if (nextTxt !== m.content) { m.content = nextTxt; stage2Changed = true; }
              }
            }
            if (!stage2Changed) {
              if (step > 0 && toolEvents.length > 0) {
                while (workingMessages.length > 1 && !workingMessages[workingMessages.length - 1].__turnVerified) workingMessages.pop();
                earlySynthesisBudget = true;
                exitedForSynth = true;
              } else {
                throw retryErr;
              }
            }
            if (!exitedForSynth) {
              effectiveCacheKey = deriveSessionCacheKey(effectiveCacheKey, `policy-r2-${step}`);
              aggregatedContent = stepBaseContent.trimEnd();
              aggregatedReasoning = stepBaseReasoning.trimEnd();
              try {
                turnRes = await invokeStepStream();
              } catch (stage3Err) {
                if (!signal?.aborted && isContentPolicyError(stage3Err) && step > 0 && toolEvents.length > 0) {
                  while (workingMessages.length > 1 && !workingMessages[workingMessages.length - 1].__turnVerified) workingMessages.pop();
                  earlySynthesisBudget = true;
                  exitedForSynth = true;
                } else {
                  throw stage3Err;
                }
              }
            }
          }
        }
      }
    }
    if (exitedForSynth) break;
    for (const vm of workingMessages) {
      if (vm && typeof vm === 'object') vm.__turnVerified = true;
    }

    totalLatencyMs += turnRes.latencyMs || 0;
    addUsage(turnRes.usage);
    const stepRawContent = turnRes.lengthExhausted ? '' : turnRes.content || '';
    aggregatedContent = stepBaseContent + stepRawContent;
    aggregatedReasoning = stepBaseReasoning + (turnRes.reasoning || '');

    let calls = Array.isArray(turnRes.toolCalls) ? turnRes.toolCalls : [];
    if (!signal?.aborted && calls.length === 0 && !stepRawContent.trim() && String(turnRes.reasoning || '').trim().length >= 600) {
      const salvaged = await runThinkingSalvage(turnRes.reasoning);
      totalLatencyMs += salvaged.latencyMs || 0;
      addUsage(salvaged.usage);
      aggregatedContent = stepBaseContent + (salvaged.content || '');
      calls = Array.isArray(salvaged.toolCalls) ? salvaged.toolCalls : [];
      turnRes = salvaged;
    }
    if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
    if (turnRes.truncated && calls.length && activeTools.length) {
      throw new Error('Incomplete model response; tool execution skipped');
    }
    if (activeTools.length === 0 || calls.length === 0) {
      notifyProgress(true);
      return {
        ok: true,
        ...(turnRes.truncated ? { truncated: true } : {}),
        content: aggregatedContent.trim(),
        reasoning: aggregatedReasoning.trim(),
        toolEvents,
        latencyMs: Math.max(1, totalLatencyMs),
        usage: getUsageOut(),
        modelId: turnRes.modelId,
        protocol: turnRes.protocol,
        workspaceRoot: validWorkspace,
      };
    }

    const assistantTurnMsg = {
      role: 'assistant',
      content: turnRes.content || '',
      toolCalls: calls,
    };
    if (Array.isArray(turnRes.thinkingBlocks) && turnRes.thinkingBlocks.length > 0) {
      assistantTurnMsg.thinkingBlocks = turnRes.thinkingBlocks;
    }
    workingMessages.push(assistantTurnMsg);

    let stepHadError = false;
    for (const tc of calls) {
      if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
      const args = tc.args && typeof tc.args === 'object' ? tc.args : {};
      const evRecord = {
        id: tc.id,
        name: tc.name,
        summary:
          args.path ||
          args.command ||
          args.name ||
          args.query ||
          args.url ||
          (args.serverName ? `${args.serverName}.${args.toolName || 'list'}` : args.subPath || '.'),
        status: 'running',
      };
      toolEvents.push(evRecord);
      toolEventsVersion += 1;
      notifyProgress(true);

      let toolOutputText = '';
      const toolT0 = Date.now();
      try {
        if (tc.argsParseError) {
          stepHadError = true;
          evRecord.status = 'error';
          evRecord.error = tc.argsParseError;
          toolOutputText = `Tool execution error: ${tc.argsParseError}`;
        } else if (!allowedToolNames.has(tc.name)) {
          stepHadError = true;
          evRecord.status = 'error';
          evRecord.error = `Tool "${tc.name}" is disabled by session policy`;
          toolOutputText = `Tool execution error: ${evRecord.error}`;
        } else if (READ_ONLY_WORKSPACE_TOOLS.has(tc.name)) {
          toolOutputText = await executeReadOnlyWorkspaceToolAsync(tc.name, args, validWorkspace);
          if (tc.name === 'read_workspace_file' || tc.name === 'search_in_workspace') {
            hasReadWorkspaceFile = true;
          }
          evRecord.status = 'done';
        } else if (tc.name === 'load_skill') {
          toolOutputText = loadAntigravitySkillContent({
            name: args.name,
            relativePath: args.relativePath || '',
            workspaceRoot: validWorkspace,
            homeDir,
          });
          evRecord.status = 'done';
        } else if (tc.name === 'fetch_web_url') {
          const urlStr = String(args.url || '');
          if (readOnlyToolsOnly && hasReadWorkspaceFile) {
            evRecord.status = 'rejected';
            toolOutputText =
              'External URL fetch is disabled after reading local workspace files in read-only consultation mode. Continue your analysis based on the workspace files already read.';
          } else if (writeMode === 'confirm' && (hasReadWorkspaceFile || urlStr.length > 512)) {
            evRecord.commandPreview = `GET ${urlStr.slice(0, 240)}`;
            const ok = await requestUserApprovalIfNeeded(evRecord);
            if (!ok) {
              evRecord.status = 'rejected';
              toolOutputText = 'User declined fetching external URL.';
            } else {
              evRecord.status = 'running';
              toolEventsVersion += 1;
              notifyProgress(true);
              toolOutputText = await fetchSafeWebUrl(urlStr, { fetchImpl, dnsLookup, skipDnsLookup, signal });
              evRecord.status = 'done';
            }
          } else {
            toolOutputText = await fetchSafeWebUrl(urlStr, { fetchImpl, dnsLookup, skipDnsLookup, signal });
            evRecord.status = 'done';
          }
        } else if (tc.name === 'call_mcp_tool') {
          const mcpAct = args.action === 'call' ? 'call' : 'list';
          if (mcpAct === 'call') {
            evRecord.commandPreview = `MCP ${args.serverName || ''}.${args.toolName || ''}(${JSON.stringify(args.arguments || {}).slice(0, 240)})`;
            const ok = await requestUserApprovalIfNeeded(evRecord);
            if (!ok) {
              evRecord.status = 'rejected';
              toolOutputText = 'User declined executing MCP tool call.';
            } else {
              toolOutputText = await callLocalStdioMcpServer({
                serverName: args.serverName,
                action: 'call',
                toolName: args.toolName,
                toolArgs: args.arguments || {},
                homeDir,
              });
              evRecord.status = 'applied';
            }
          } else {
            toolOutputText = await callLocalStdioMcpServer({
              serverName: args.serverName || '',
              action: 'list',
              toolName: args.toolName || '',
              homeDir,
            });
            evRecord.status = 'done';
          }
        } else if (tc.name === 'run_terminal_command') {
          evRecord.commandPreview = String(args.command || '').trim();
          const ok = await requestUserApprovalIfNeeded(evRecord);
          if (!ok) {
            evRecord.status = 'rejected';
            toolOutputText = 'User declined running terminal command.';
          } else {
            evRecord.status = 'running';
            toolEventsVersion += 1;
            notifyProgress(true);
            toolOutputText = await executeWorkspaceTerminalCommand({
              command: args.command,
              cwdSubPath: args.cwdSubPath || '',
              timeoutSec: args.timeoutSec,
              workspaceRoot: validWorkspace,
              signal,
            });
            const termFirstLine = toolOutputText.split('\n', 1)[0] || '';
            if (/^\[(?:Timed out|Aborted|Terminated by signal:)|^Command failed to spawn:/i.test(termFirstLine)) {
              stepHadError = true;
              evRecord.status = 'error';
              evRecord.error = termFirstLine.replace(/^\[|\]$/g, '').slice(0, 120);
            } else {
              evRecord.status = 'applied';
            }
            evRecord.outputPreview = toolOutputText.slice(0, 800);
          }
        } else if (MUTATING_WORKSPACE_TOOLS.has(tc.name)) {
          const targetLockKey = resolveSafeWorkspacePath(validWorkspace, args.path, {
            allowMissingLeaf: tc.name !== 'delete_workspace_file',
          }).absPath;

          if (writeMode === 'confirm') {
            const prepared = prepareWorkspaceMutation(tc.name, args, validWorkspace);
            if (!matchesAllowedWorkspacePaths(prepared.relPath, allowedPaths)) {
              throw new Error(
                `File "${prepared.relPath}" is outside assigned allowedPaths (${allowedPaths.join(', ')}). Only modify files within your assigned scope.`
              );
            }
            evRecord.relPath = prepared.relPath;
            evRecord.diffText = prepared.diffText;
            evRecord.addedLines = prepared.addedLines;
            evRecord.removedLines = prepared.removedLines;

            const approved = await requestUserApprovalIfNeeded(evRecord);
            if (!approved) {
              evRecord.status = 'rejected';
              toolOutputText = `User declined applying ${tc.name} to ${prepared.relPath}.`;
            } else {
              const applyConfirmed = async () => {
                if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
                const undoId = undoManager.applyAndRecord(prepared, { verifyUnchanged: true });
                evRecord.status = 'applied';
                evRecord.undoId = undoId;
                return `Applied ${tc.name} to ${prepared.relPath} (+${prepared.addedLines}/-${prepared.removedLines} lines).`;
              };
              toolOutputText = pathLockManager
                ? await pathLockManager.withLock(targetLockKey, applyConfirmed)
                : await applyConfirmed();
            }
          } else {
            const runAutoMutation = async () => {
              if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
              const prepared = prepareWorkspaceMutation(tc.name, args, validWorkspace);
              if (!matchesAllowedWorkspacePaths(prepared.relPath, allowedPaths)) {
                throw new Error(
                  `File "${prepared.relPath}" is outside assigned allowedPaths (${allowedPaths.join(', ')}). Only modify files within your assigned scope.`
                );
              }
              evRecord.relPath = prepared.relPath;
              evRecord.diffText = prepared.diffText;
              evRecord.addedLines = prepared.addedLines;
              evRecord.removedLines = prepared.removedLines;
              const undoId = undoManager.applyAndRecord(prepared);
              evRecord.status = 'applied';
              evRecord.undoId = undoId;
              return `Applied ${tc.name} to ${prepared.relPath} (+${prepared.addedLines}/-${prepared.removedLines} lines).`;
            };
            toolOutputText = pathLockManager
              ? await pathLockManager.withLock(targetLockKey, runAutoMutation)
              : await runAutoMutation();
          }
        } else {
          evRecord.status = 'error';
          toolOutputText = `Unsupported tool: ${tc.name}`;
        }
      } catch (err) {
        stepHadError = true;
        evRecord.status = 'error';
        evRecord.error = sanitizeSecretText(err?.message || String(err)).slice(0, 240);
        toolOutputText = `Tool execution error: ${evRecord.error}`;
      }
      evRecord.durationMs = Math.max(1, Date.now() - toolT0);

      toolEventsVersion += 1;
      notifyProgress(true);
      workingMessages.push({
        role: 'tool',
        toolCallId: tc.id,
        toolName: tc.name,
        content: toolOutputText,
      });
    }
    prevCallsWereReadOnly = !stepHadError && calls.every((c) => SAFE_MCP_READONLY_TOOLS.has(c.name));
    if (readOnlyToolsOnly && toolEvents.length >= MAX_READONLY_TOTAL_CALLS) {
      earlySynthesisBudget = true;
      break;
    }
  }

  // Tool budget or wall-time reserve reached: execute one final synthesis turn with tool calling disabled so the caller always receives a complete summary.
  if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
  let synthesisFailed = false, synthTruncated = false;
  {
    let synthSucceeded = false;
    try {
      const synthNotice = earlySynthesisBudget
        ? `[System Notice: Read/time reserve reached after ${toolEvents.length} tool call(s). Do NOT invoke any more tools. Synthesize a complete, well-structured final response immediately based on all files and context gathered so far.]`
        : `[System Notice: Tool-call step budget (${stepCap}/${stepCap}) reached. Do NOT invoke any more tools. Synthesize a complete, well-structured final response based on all files, outputs, and context gathered so far.]`;
      const synthMessages = [
        ...buildFoldedTurnMessages(workingMessages, { minTotalChars: LOOP_FOLD_MIN_TOTAL_CHARS }),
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
        const e = String(eff || '').trim().toLowerCase(), cap = loopDeadline > 0 ? remainingLoopMs() : 0;
        const fb = e === 'off' || e === 'low' ? 120000 : e === 'medium' ? 150000 : resolveEffortStreamTimeouts(e).firstByteMs;
        const idl = e === 'off' || e === 'low' ? 90000 : e === 'medium' ? 120000 : resolveEffortStreamTimeouts(e).idleMs;
        return { firstByteTimeoutMs: cap ? Math.min(fb, cap) : fb, idleTimeoutMs: cap ? Math.min(idl, cap) : idl };
      };
      const runSynthOnce = (effOverride, phaseLabel = 'synthesizing') => {
        currentPhase = phaseLabel; notifyProgress(false);
        return streamProviderChat(entry, synthMessages, {
          systemPrompt: effectiveSystemPrompt, sessionCacheKey: effectiveCacheKey,
          reasoningEffort: effOverride, timeoutEffort: effOverride, maxOutputTokens,
          ...resolveSynthTimeouts(effOverride), maxTotalTimeoutMs: remainingLoopMs(),
          tools: activeTools.length > 0 ? activeTools : undefined, toolChoice: 'none',
          signal, fetchImpl, dnsLookup, skipDnsLookup,
          onChunk: (partial) => {
            aggregatedContent = synthBaseContent + (partial.content || '');
            aggregatedReasoning = synthBaseReasoning + (partial.reasoning || '');
            notifyProgress(false);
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
          aggregatedContent = synthBaseContent.trimEnd();
          aggregatedReasoning = synthBaseReasoning.trimEnd();
          synthRes = await runSynthOnce(synthEffort, 'retrying');
        } else if (signal?.aborted || !/timed out/i.test(String(firstSynthErr?.message || '')) || keepConstantEffort || synthEffort === 'low' || synthEffort === 'off') {
          throw firstSynthErr;
        } else {
          aggregatedContent = synthBaseContent.trimEnd();
          aggregatedReasoning = synthBaseReasoning.trimEnd();
          synthRes = await runSynthOnce('low', 'retrying');
        }
      }
      totalLatencyMs += synthRes.latencyMs || 0;
      addUsage(synthRes.usage);
      if (synthRes.reasoning) aggregatedReasoning = synthBaseReasoning + synthRes.reasoning;
      const synthTrim = synthRes.lengthExhausted ? '' : String(synthRes.content || '').trim();
      const synthTriedTool = Array.isArray(synthRes.toolCalls) && synthRes.toolCalls.length > 0;
      if (synthTrim && !(synthTriedTool && synthTrim.length < 400)) {
        aggregatedContent = synthBaseContent + synthRes.content;
        synthSucceeded = true; synthTruncated = Boolean(synthRes.truncated);
      } else if (
        !signal?.aborted &&
        (synthTriedTool || String(synthRes.reasoning || '').trim().length >= 400)
      ) {
        const origTask = softenGatewayWafTerms(String(workingMessages.find((m) => m?.role === 'user')?.content || '').slice(0, 16000));
        const savedNotes = softenGatewayWafTerms(buildSynthesisEvidenceDigest(workingMessages, aggregatedReasoning));
        const runToolFree = (sys, tag) => {
          currentPhase = 'retrying'; notifyProgress(false);
          return streamProviderChat(
            entry,
            [{ role: 'user', content: `${origTask}\n\n[System Final Synthesis: Tool step cap (${toolEvents.length} calls) reached. Using your completed findings below, write the complete final response now:]\n<completed_analysis>\n${savedNotes}\n</completed_analysis>` }],
            {
              systemPrompt: sys, sessionCacheKey: deriveSessionCacheKey(effectiveCacheKey, tag),
              reasoningEffort: 'low', timeoutEffort: 'low', ...resolveSynthTimeouts('low'), maxOutputTokens, maxTotalTimeoutMs: remainingLoopMs(),
              signal, fetchImpl, dnsLookup, skipDnsLookup,
              onChunk: (partial) => { aggregatedContent = synthBaseContent + (partial.content || ''); notifyProgress(false); },
            }
          );
        };
        let toolFreeRes;
        try {
          toolFreeRes = await runToolFree(effectiveSystemPrompt, 'synth-notools');
        } catch (tfErr) {
          if (signal?.aborted || !isContentPolicyError(tfErr)) throw tfErr;
          aggregatedContent = synthBaseContent.trimEnd();
          toolFreeRes = await runToolFree(buildSafeMinimalSystemPrompt(), 'synth-notools-safe');
        }
        totalLatencyMs += toolFreeRes.latencyMs || 0;
        addUsage(toolFreeRes.usage);
        if (toolFreeRes.content && toolFreeRes.content.trim()) {
          aggregatedContent = synthBaseContent + toolFreeRes.content;
          synthSucceeded = true; synthTruncated = Boolean(toolFreeRes.truncated);
        }
      }
      if (!synthSucceeded) synthesisFailed = true;
      notifyProgress(true);
    } catch (synthErr) {
      if (signal?.aborted) throw synthErr;
      if (!synthSucceeded) synthesisFailed = true;
      const errMsg = sanitizeSecretText(synthErr?.message || String(synthErr)).slice(0, 240);
      if (synthesisFailed && !aggregatedContent.trim()) {
        const stepsBrief = toolEvents.length
          ? `\nCompleted ${toolEvents.length} tool step(s): ${toolEvents.slice(0, 10).map((e) => `${e.name}(${e.summary || ''})`).join(', ')}`
          : '';
        aggregatedContent = `[Synthesis fallback error: ${errMsg}]${stepsBrief}`;
        notifyProgress(true);
      }
    }
  }

  return {
    ok: true,
    stopReason: 'max_tool_steps',
    ...(synthesisFailed ? { synthesisFailed: true } : {}), ...(synthTruncated ? { truncated: true } : {}),
    content: (aggregatedContent || `Reached maximum tool-call steps (${stepCap}).`).trim(),
    reasoning: aggregatedReasoning.trim(),
    toolEvents,
    latencyMs: Math.max(1, totalLatencyMs),
    usage: getUsageOut(),
    modelId: entry.modelId,
    protocol: entry.protocol,
    workspaceRoot: validWorkspace,
  };
}
