// Obsidian Prism — Multi-Step Workspace Coding Agent Loop (Read/Search/Edit/Write + Approval Gate)

import crypto from 'node:crypto';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import { streamProviderChat } from './protocol-adapters.mjs';
import {
  WORKSPACE_TOOL_DEFINITIONS,
  READ_ONLY_WORKSPACE_TOOLS,
  MUTATING_WORKSPACE_TOOLS,
  executeReadOnlyWorkspaceTool,
  prepareWorkspaceMutation,
  validateWorkspaceRoot,
} from './workspace-tools.mjs';

const MAX_AGENT_TOOL_STEPS = 8;

function buildWorkspaceSystemAugmentation(workspaceRoot) {
  return [
    `Current project workspace root: ${workspaceRoot}`,
    'You have direct access to workspace tools: list_workspace_files, search_in_workspace, read_workspace_file, edit_workspace_file, and write_workspace_file.',
    'Always read_workspace_file before calling edit_workspace_file so your target snippet matches the exact file lines.',
  ].join('\n');
}

export async function runCustomModelAgentLoop({
  entry,
  messages,
  systemPrompt = '',
  temperature,
  maxOutputTokens,
  workspaceRoot = '',
  enableTools = false,
  writeMode = 'confirm',
  undoManager,
  waitForApproval,
  signal,
  onChunk,
  fetchImpl,
  dnsLookup,
  skipDnsLookup,
}) {
  let validWorkspace = '';
  if (enableTools && workspaceRoot) {
    try {
      validWorkspace = validateWorkspaceRoot(workspaceRoot);
    } catch {}
  }

  const toolsActive = Boolean(enableTools && validWorkspace);
  const augmentedSystem = toolsActive
    ? [systemPrompt, buildWorkspaceSystemAugmentation(validWorkspace)].filter(Boolean).join('\n\n')
    : systemPrompt;

  const workingMessages = Array.isArray(messages) ? [...messages] : [];
  const toolEvents = [];
  let aggregatedContent = '';
  let aggregatedReasoning = '';
  let totalLatencyMs = 0;

  const notifyProgress = () => {
    if (typeof onChunk === 'function') {
      onChunk({
        content: aggregatedContent,
        reasoning: aggregatedReasoning,
        toolEvents: toolEvents.map((ev) => ({ ...ev })),
      });
    }
  };

  for (let step = 0; step < MAX_AGENT_TOOL_STEPS; step += 1) {
    const stepBaseContent = aggregatedContent ? `${aggregatedContent}\n\n` : '';
    const stepBaseReasoning = aggregatedReasoning ? `${aggregatedReasoning}\n\n` : '';

    const turnRes = await streamProviderChat(entry, workingMessages, {
      systemPrompt: augmentedSystem,
      temperature,
      maxOutputTokens,
      tools: toolsActive ? WORKSPACE_TOOL_DEFINITIONS : undefined,
      signal,
      fetchImpl,
      dnsLookup,
      skipDnsLookup,
      onChunk: (partial) => {
        aggregatedContent = stepBaseContent + (partial.content || '');
        aggregatedReasoning = stepBaseReasoning + (partial.reasoning || '');
        notifyProgress();
      },
    });

    totalLatencyMs += turnRes.latencyMs || 0;
    aggregatedContent = stepBaseContent + (turnRes.content || '');
    aggregatedReasoning = stepBaseReasoning + (turnRes.reasoning || '');

    const calls = Array.isArray(turnRes.toolCalls) ? turnRes.toolCalls : [];
    if (!toolsActive || calls.length === 0) {
      notifyProgress();
      return {
        ok: true,
        content: aggregatedContent.trim(),
        reasoning: aggregatedReasoning.trim(),
        toolEvents,
        latencyMs: Math.max(1, totalLatencyMs),
        modelId: turnRes.modelId,
        protocol: turnRes.protocol,
        workspaceRoot: validWorkspace,
      };
    }

    workingMessages.push({
      role: 'assistant',
      content: turnRes.content || '',
      toolCalls: calls,
    });

    for (const tc of calls) {
      const evRecord = {
        id: tc.id,
        name: tc.name,
        summary: tc.args?.path || tc.args?.query || tc.args?.subPath || '.',
        status: 'running',
      };
      toolEvents.push(evRecord);
      notifyProgress();

      let toolOutputText = '';
      try {
        if (READ_ONLY_WORKSPACE_TOOLS.has(tc.name)) {
          toolOutputText = executeReadOnlyWorkspaceTool(tc.name, tc.args || {}, validWorkspace);
          evRecord.status = 'done';
        } else if (MUTATING_WORKSPACE_TOOLS.has(tc.name)) {
          const prepared = prepareWorkspaceMutation(tc.name, tc.args || {}, validWorkspace);
          evRecord.relPath = prepared.relPath;
          evRecord.diffText = prepared.diffText;
          evRecord.addedLines = prepared.addedLines;
          evRecord.removedLines = prepared.removedLines;

          let approved = writeMode === 'auto';
          if (!approved && typeof waitForApproval === 'function') {
            const approvalId = `apr-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
            evRecord.approvalId = approvalId;
            evRecord.status = 'pending-approval';
            const approvalPromise = waitForApproval(approvalId, signal);
            notifyProgress();
            const decision = await approvalPromise;
            approved = Boolean(decision && decision.approved);
          }

          if (approved) {
            const undoId = undoManager.applyAndRecord(prepared);
            evRecord.status = 'applied';
            evRecord.undoId = undoId;
            toolOutputText = `Successfully applied ${tc.name} to ${prepared.relPath} (+${prepared.addedLines}/-${prepared.removedLines} lines).`;
          } else {
            evRecord.status = 'rejected';
            toolOutputText = `User declined applying ${tc.name} to ${prepared.relPath}. Do not retry the exact same edit unless asked.`;
          }
        } else {
          evRecord.status = 'error';
          toolOutputText = `Unsupported tool: ${tc.name}`;
        }
      } catch (err) {
        evRecord.status = 'error';
        evRecord.error = sanitizeSecretText(err?.message || String(err)).slice(0, 220);
        toolOutputText = `Tool execution error: ${evRecord.error}`;
      }

      notifyProgress();
      workingMessages.push({
        role: 'tool',
        toolCallId: tc.id,
        toolName: tc.name,
        content: toolOutputText,
      });
    }
  }

  return {
    ok: true,
    content: (aggregatedContent || 'Reached maximum tool-call steps (8).').trim(),
    reasoning: aggregatedReasoning.trim(),
    toolEvents,
    latencyMs: Math.max(1, totalLatencyMs),
    modelId: entry.modelId,
    protocol: entry.protocol,
    workspaceRoot: validWorkspace,
  };
}
