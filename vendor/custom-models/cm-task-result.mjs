// Obsidian Prism — Dispatched Task Snapshot, Rollback & Cancellation Result Helpers
// Extracted from task-dispatch-bridge.mjs for Law 2 modularity (<800 lines / <40 KB).

export function extractAppliedRollbacks(toolEvents = []) {
  const applied = (toolEvents || []).filter((e) => e.relPath && e.status === 'applied');
  return {
    changedFiles: applied.map((e) => ({
      path: e.relPath,
      added: e.addedLines || 0,
      removed: e.removedLines || 0,
      undoId: e.undoId,
      diff: e.diffText,
    })),
    undoIds: applied.map((e) => e.undoId).filter(Boolean),
  };
}

export function finalizeCancelledToolEvents(toolEvents = []) {
  if (!Array.isArray(toolEvents) || toolEvents.length === 0) return [];
  return toolEvents.map((ev) => {
    if (!ev || typeof ev !== 'object') return ev;
    const next = { ...ev };
    if (next.status === 'pending-approval' || next.status === 'running') {
      next.status = 'rejected';
      delete next.approvalId;
    }
    return next;
  });
}

export function resolveWaitWindow(input = {}) {
  if (input?.async === true) return { bounded: true, ms: 0 };
  if (input?.waitTimeoutMs === undefined || input?.waitTimeoutMs === null || input?.waitTimeoutMs === '') {
    return { bounded: false, ms: 0 };
  }
  const n = Number(input.waitTimeoutMs);
  if (!Number.isFinite(n)) return { bounded: false, ms: 0 };
  return { bounded: true, ms: Math.max(0, Math.min(120000, Math.trunc(n))) };
}

export function notifyTaskWaiters(rec) {
  if (!rec?.waiters) return;
  for (const resolve of [...rec.waiters]) {
    rec.waiters.delete(resolve);
    try { resolve(); } catch {}
  }
}

// Resolves when ANY live record fires its waiters (settle / approval status change) or after waitMs.
export function waitForAnyTaskWake(recs = [], waitMs = 0) {
  const live = recs.filter((r) => r && !r.done && r.waiters);
  if (!live.length || waitMs <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      for (const r of live) r.waiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, waitMs);
    for (const r of live) r.waiters.add(finish);
  });
}

export function waitForTaskSettleOrWindow(rec, waitMs) {
  return waitForAnyTaskWake([rec], waitMs);
}

export function pendingApprovalSig(rec) {
  return (rec?.toolEvents || [])
    .filter((e) => e && e.status === 'pending-approval' && e.approvalId)
    .map((e) => e.approvalId)
    .join(',');
}

// True when a pending-approval set has not yet been returned to a poller (must report immediately, never busy-wait).
export function hasUnreportedApproval(rec) {
  return Boolean(rec && !rec.done && rec.status === 'pending-approval' && pendingApprovalSig(rec) !== rec.lastReportedApprovalSig);
}

export function snapshotDispatchedTask(rec) {
  if (rec.done) return rec.result || buildTaskFailureSnapshot(rec);
  if (rec.status === 'pending-approval') rec.lastReportedApprovalSig = pendingApprovalSig(rec);
  return formatPendingTaskSnapshot(rec);
}

// Batch poll: return at once if any valid task is terminal or has an unreported approval; otherwise long-poll
// until the FIRST task settles (plus a short grace to coalesce near-simultaneous siblings) or waitMs elapses.
export async function pollDispatchedTaskBatchAnySettle(store, ids = [], waitMs = 0) {
  const recs = ids.map((tid) => store.get(tid) || null);
  const valid = recs.filter(Boolean);
  const isReportable = (r) => r.done || hasUnreportedApproval(r);
  const deadline = Date.now() + Math.max(0, waitMs);
  let waited = false;
  while (valid.length && !valid.some(isReportable) && Date.now() < deadline) {
    const live = valid.filter((r) => !r.done && r.waiters);
    if (!live.length) break;
    waited = true;
    await waitForAnyTaskWake(live, deadline - Date.now());
  }
  if (waited && valid.some((r) => r.done)) {
    const graceEnd = Math.min(deadline, Date.now() + 250);
    while (Date.now() < graceEnd && !valid.some(hasUnreportedApproval)) {
      const live = valid.filter((r) => !r.done && r.waiters && r.status !== 'pending-approval');
      if (!live.length) break;
      await waitForAnyTaskWake(live, graceEnd - Date.now());
    }
  }
  return recs.map((rec, i) =>
    rec
      ? snapshotDispatchedTask(rec)
      : { ok: false, status: 'failed', notFound: true, taskId: ids[i], error: `Dispatched task not found: ${ids[i]}`, changedFiles: [], undoIds: [] }
  );
}

export function formatPendingTaskSnapshot(rec) {
  const pendingApprovalIds = (rec.toolEvents || [])
    .filter((e) => e.status === 'pending-approval' && e.approvalId)
    .map((e) => e.approvalId);
  const rb = extractAppliedRollbacks(rec.toolEvents);
  const activePhase = rec.phase && rec.phase !== 'running' ? rec.phase : '';
  const phaseTag = activePhase ? `[phase: ${activePhase}] ` : '';
  const liveContent =
    (rec.content ? `${phaseTag}${rec.content}` : '') ||
    (rec.reasoning
      ? `${phaseTag}[Actively streaming <thinking>: ${rec.reasoning.length} chars generated so far — model is actively reasoning and NOT stalled; DO NOT call cancel_dispatched_task, call get_dispatched_task again to wait for final output]\n\n...${String(rec.reasoning).slice(-500)}`
      : activePhase
      ? `[phase: ${activePhase}]`
      : '');
  return {
    ok: true,
    asyncPending: true,
    status: rec.status,
    ...(activePhase ? { phase: activePhase } : {}),
    taskId: rec.taskId,
    title: rec.title,
    model: rec.model,
    modelId: rec.modelId,
    reasoningEffort: rec.reasoningEffort,
    latencyMs: Math.max(1, Date.now() - rec.createdAt),
    content: liveContent,
    reasoning: rec.reasoning || '',
    ...(rec.usage ? { usage: rec.usage } : {}),
    toolEvents: Array.isArray(rec.toolEvents) ? rec.toolEvents.map((e) => ({ ...e })) : [],
    pendingApprovalIds,
    changedFiles: rb.changedFiles,
    undoIds: rb.undoIds,
    fromTask: true,
  };
}

export function buildTaskFailureSnapshot(rec, { error = '', status = '', fromTask = true } = {}) {
  const toolEvents = Array.isArray(rec?.toolEvents) ? rec.toolEvents.map((e) => ({ ...e })) : [];
  const rb = extractAppliedRollbacks(toolEvents);
  const effectiveStatus = status || rec?.status || 'failed';
  const latencyMs = rec?.createdAt ? Math.max(1, Date.now() - rec.createdAt) : 1;
  return {
    ok: false,
    status: effectiveStatus,
    taskId: rec?.taskId || '',
    title: rec?.title || '',
    model: rec?.model || '',
    ...(rec?.modelId ? { modelId: rec.modelId } : {}),
    ...(rec?.reasoningEffort ? { reasoningEffort: rec.reasoningEffort } : {}),
    error: String(error || rec?.error || `Task ${effectiveStatus}`),
    latencyMs,
    content: rec?.content || '',
    reasoning: rec?.reasoning || '',
    ...(rec?.usage ? { usage: rec.usage } : {}),
    toolEvents,
    changedFiles: rb.changedFiles,
    undoIds: rb.undoIds,
    ...(fromTask ? { fromTask: true } : {}),
  };
}

export function formatLegacyAsyncHandoff(result) {
  const badge = result.status === 'pending-approval' ? 'AWAITING USER APPROVAL IN DRAWER' : 'RUNNING IN BACKGROUND';
  const handoff = [
    `### [${badge}] ${result.title || 'Consultation'} — ${result.model} (${result.modelId}) · taskId=\`${result.taskId}\` · elapsed=${result.latencyMs}ms`,
    `Completed tool steps so far: ${(result.toolEvents || []).length}${result.phase ? ` · phase=${result.phase}` : ''}${result.reasoning ? ` · active thinking streamed: ${String(result.reasoning).length} chars` : ''}`,
    ...(result.content ? [`\n**Live Partial Output:**\n${String(result.content).slice(-1600)}`] : []),
    `\n> Next step: Call \`get_dispatched_task({ "taskId": "${result.taskId}" })\` to continue waiting for completion, or \`cancel_dispatched_task({ "taskId": "${result.taskId}" })\` to abort.`,
  ].join('\n');
  return { ...result, displayName: result.model || result.modelId, content: handoff };
}

export function buildTaskErrorUiEvent(failRes, errorMsg) {
  return {
    type: 'done',
    error: errorMsg,
    latencyMs: failRes.latencyMs,
    ...(failRes.content ? { content: failRes.content } : {}),
    ...(failRes.reasoning ? { reasoning: failRes.reasoning } : {}),
    ...(failRes.toolEvents?.length ? { toolEvents: failRes.toolEvents } : {}),
    ...(failRes.usage ? { usage: failRes.usage } : {}),
    fromTask: true,
  };
}

export function summarizeParallelTaskResults(results = []) {
  const completed = results.filter((r) => r && r.ok && !r.asyncPending && !r.synthesisFailed).length;
  const pending = results.filter((r) => r && r.ok && r.asyncPending).length;
  const partial = results.filter((r) => r && r.ok && !r.asyncPending && r.synthesisFailed).length;
  const failed = results.filter((r) => !r || !r.ok).length;
  return {
    ok: results.every((r) => r && r.ok),
    summary: { total: results.length, completed, pending, partial, failed },
    results,
    allUndoIds: results.flatMap((r) => r?.undoIds || []),
  };
}
