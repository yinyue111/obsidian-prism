// Obsidian Prism — Multi-Step Antigravity Coding Agent Loop
// Orchestrates workspace file R/W, terminal commands, progressive skills, web fetch, and local MCP tools.

import crypto from 'node:crypto';
import os from 'node:os';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { streamProviderChat } from './protocol-adapters.mjs';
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
const NON_WORKSPACE_TOOLS = new Set(['load_skill', 'fetch_web_url', 'call_mcp_tool']);
const SAFE_MCP_READONLY_TOOLS = new Set([
  'list_workspace_files',
  'search_in_workspace',
  'read_workspace_file',
  'load_skill',
  'fetch_web_url',
]);

export function resolveStepReasoningEffort(baseEffort, step, prevCallsWereReadOnly = true) {
  const eff = String(baseEffort || '').trim().toLowerCase();
  if (!eff || eff === 'off' || step <= 0) return baseEffort;
  if (eff === 'max') return prevCallsWereReadOnly ? 'high' : 'xhigh';
  if (eff === 'xhigh' && prevCallsWereReadOnly) return 'high';
  return baseEffort;
}

export function buildFoldedTurnMessages(workingMessages) {
  const keepVerbatimTail = 6;
  let lastImgIdx = -1;
  for (let i = workingMessages.length - 1; i >= 0; i -= 1) {
    if (workingMessages[i]?.role === 'user' && Array.isArray(workingMessages[i].images) && workingMessages[i].images.length > 0) {
      lastImgIdx = i;
      break;
    }
  }
  const canFoldTools = workingMessages.length > keepVerbatimTail + 1;
  if (!canFoldTools && lastImgIdx <= 0) return workingMessages;
  const rawCut = workingMessages.length - keepVerbatimTail;
  const cutoff = canFoldTools ? (rawCut <= 2 ? rawCut : Math.max(2, Math.floor(rawCut / 4) * 4)) : 0;
  return workingMessages.map((msg, idx) => {
    if (msg?.role === 'user' && Array.isArray(msg.images) && msg.images.length > 0 && idx < lastImgIdx) {
      return { ...msg, images: undefined, content: msg.content || '[Attached image]' };
    }
    if (!canFoldTools || idx === 0 || idx >= cutoff || msg?.role !== 'tool') return msg;
    const raw = String(msg.content || '');
    if (raw.length <= 3600) return msg;
    if (!msg.__foldedContent) {
      const omitted = raw.length - 1800;
      msg.__foldedContent = `${raw.slice(0, 1200)}\n...[folded ${omitted} chars from earlier step; call read_workspace_file with startLine/endLine if exact middle lines are needed]...\n${raw.slice(-600)}`;
    }
    return { ...msg, content: msg.__foldedContent };
  });
}

export async function runCustomModelAgentLoop({
  entry,
  messages,
  systemPrompt = '',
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

  const workingMessages = Array.isArray(messages) ? [...messages] : [];
  const toolEvents = [];
  let toolEventsVersion = 0;
  let lastNotifiedToolsVer = -1;
  let aggregatedContent = '';
  let aggregatedReasoning = '';
  let totalLatencyMs = 0;
  const totalUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 };
  const addUsage = (u) => {
    if (!u) return;
    if (typeof u.inputTokens === 'number') totalUsage.inputTokens += u.inputTokens;
    if (typeof u.outputTokens === 'number') totalUsage.outputTokens += u.outputTokens;
    if (typeof u.cachedTokens === 'number') totalUsage.cachedTokens += u.cachedTokens;
    if (typeof u.cacheWriteTokens === 'number') totalUsage.cacheWriteTokens += u.cacheWriteTokens;
  };
  const getUsageOut = () =>
    totalUsage.inputTokens > 0 || totalUsage.outputTokens > 0
      ? {
          inputTokens: totalUsage.inputTokens,
          outputTokens: totalUsage.outputTokens,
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
      usage: getUsageOut(),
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
  const isAnthropicProto = entry?.protocol === 'anthropic-messages';
  const loopDeadline = Number(maxTotalTimeoutMs) > 0 ? Date.now() + Number(maxTotalTimeoutMs) : 0;
  const remainingLoopMs = () => (loopDeadline > 0 ? Math.max(1000, loopDeadline - Date.now()) : maxTotalTimeoutMs);

  for (let step = 0; step < stepCap; step += 1) {
    if (signal?.aborted) throw signal.reason || new Error('Task cancelled');
    if (loopDeadline > 0 && Date.now() >= loopDeadline) {
      throw new Error(`Agent loop exceeded max wall time (${maxTotalTimeoutMs}ms)`);
    }
    const stepBaseContent = aggregatedContent ? `${aggregatedContent}\n\n` : '';
    const stepBaseReasoning = aggregatedReasoning ? `${aggregatedReasoning}\n\n` : '';
    const stepEffort = isAnthropicProto
      ? reasoningEffort
      : resolveStepReasoningEffort(reasoningEffort, step, prevCallsWereReadOnly);
    const turnInputMessages = buildFoldedTurnMessages(workingMessages);

    const turnRes = await streamProviderChat(entry, turnInputMessages, {
      systemPrompt,
      reasoningEffort: stepEffort,
      maxOutputTokens,
      maxTotalTimeoutMs: remainingLoopMs(),
      tools: activeTools.length > 0 ? activeTools : undefined,
      signal,
      fetchImpl,
      dnsLookup,
      skipDnsLookup,
      onChunk: (partial) => {
        aggregatedContent = stepBaseContent + (partial.content || '');
        aggregatedReasoning = stepBaseReasoning + (partial.reasoning || '');
        notifyProgress(false);
      },
    });

    totalLatencyMs += turnRes.latencyMs || 0;
    addUsage(turnRes.usage);
    aggregatedContent = stepBaseContent + (turnRes.content || '');
    aggregatedReasoning = stepBaseReasoning + (turnRes.reasoning || '');

    const calls = Array.isArray(turnRes.toolCalls) ? turnRes.toolCalls : [];
    if (activeTools.length === 0 || calls.length === 0) {
      notifyProgress(true);
      return {
        ok: true,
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
          if (writeMode === 'confirm' && (hasReadWorkspaceFile || urlStr.length > 512)) {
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
              workspaceRoot: validWorkspace,
              signal,
            });
            evRecord.status = 'applied';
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
  }

  // Tool budget reached: execute one final synthesis turn with tool calling disabled so the caller always receives a complete summary.
  if (!signal?.aborted) {
    let synthSucceeded = false;
    try {
      const synthMessages = [
        ...buildFoldedTurnMessages(workingMessages),
        {
          role: 'user',
          content: `[System Notice: Tool-call step budget (${stepCap}/${stepCap}) reached. Do NOT invoke any more tools. Synthesize a complete, well-structured final response based on all files, outputs, and context gathered so far.]`,
        },
      ];
      const synthBaseContent = aggregatedContent ? `${aggregatedContent}\n\n` : '';
      const synthBaseReasoning = aggregatedReasoning ? `${aggregatedReasoning}\n\n` : '';
      const synthEffort = isAnthropicProto ? reasoningEffort : resolveStepReasoningEffort(reasoningEffort, 1, false);
      const synthRes = await streamProviderChat(entry, synthMessages, {
        systemPrompt,
        reasoningEffort: synthEffort,
        maxOutputTokens,
        maxTotalTimeoutMs: remainingLoopMs(),
        tools: activeTools.length > 0 ? activeTools : undefined,
        toolChoice: 'none',
        signal,
        fetchImpl,
        dnsLookup,
        skipDnsLookup,
        onChunk: (partial) => {
          aggregatedContent = synthBaseContent + (partial.content || '');
          aggregatedReasoning = synthBaseReasoning + (partial.reasoning || '');
          notifyProgress(false);
        },
      });
      totalLatencyMs += synthRes.latencyMs || 0;
      addUsage(synthRes.usage);
      if (synthRes.content) {
        aggregatedContent = synthBaseContent + synthRes.content;
        synthSucceeded = true;
      }
      if (synthRes.reasoning) aggregatedReasoning = synthBaseReasoning + synthRes.reasoning;
      notifyProgress(true);
    } catch (synthErr) {
      if (signal?.aborted) throw synthErr;
      const errMsg = sanitizeSecretText(synthErr?.message || String(synthErr)).slice(0, 240);
      if (!synthSucceeded && !aggregatedContent.trim()) {
        aggregatedContent = `[Synthesis fallback error: ${errMsg}]`;
        notifyProgress(true);
      }
    }
  }

  return {
    ok: true,
    stopReason: 'max_tool_steps',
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
