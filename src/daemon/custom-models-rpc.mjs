// Obsidian Prism — Custom Models Channel RPC Handler & Multi-Window State Broadcaster
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  CUSTOM_MODELS_MAX_PAYLOAD_BYTES,
  CUSTOM_MODELS_ALLOWED_ACTIONS,
} from './constants.mjs';
import { serializeJsonForEval } from './fs-atomic.mjs';

const STATE_BROADCAST_ACTIONS = new Set([
  'save-provider',
  'delete-provider',
  'add-provider-models',
  'update-provider-model',
  'batch-toggle-models',
  'delete-provider-model',
  'save-model',
  'delete-model',
  'toggle-model',
  'select-active',
  'import-config',
]);

function sendEval(session, expr, executionContextId = null, timeoutMs = 0) {
  if (!session || session.closed || !expr) return Promise.resolve();
  const trimmed = String(expr).trim().replace(/;+\s*$/, '');
  const params = {
    expression: `${trimmed};void 0`,
    returnByValue: false,
    awaitPromise: false,
  };
  if (typeof executionContextId === 'number' && executionContextId > 0) {
    params.contextId = executionContextId;
  }
  const p = timeoutMs > 0 ? session.send('Runtime.evaluate', params, timeoutMs) : session.send('Runtime.evaluate', params);
  return p.catch(() => {});
}

export function attachDaemonCustomModelsBroadcaster(svc, getSessions, resolveTrustedBroadcastContextId) {
  if (!svc || typeof svc.setLiveUiBroadcaster !== 'function' || svc._hasDaemonUiBroadcaster) return;
  svc._hasDaemonUiBroadcaster = true;
  let dispatchTimer = null;
  const pendingByTask = new Map();
  const perSessState = new WeakMap();

  const buildSessionFrame = (sess, evObj) => {
    const tid = evObj?.taskId || '';
    if (!tid) return evObj;
    let map = perSessState.get(sess);
    if (!map) { map = new Map(); perSessState.set(sess, map); }
    if (evObj.type === 'start') {
      if (map.size > 48) map.clear();
      map.set(tid, { c: '', r: '', tv: -1 });
      return evObj;
    }
    if (evObj.type === 'done') {
      map.delete(tid);
      return evObj;
    }
    if (evObj.type !== 'chunk') return evObj;
    let st = map.get(tid);
    if (!st) { st = { c: '', r: '', tv: -1 }; map.set(tid, st); }
    const fullC = typeof evObj.content === 'string' ? evObj.content : st.c;
    const fullR = typeof evObj.reasoning === 'string' ? evObj.reasoning : st.r;
    const frame = { taskId: tid, type: 'chunk' };
    if (st.c.length > 0 && fullC.startsWith(st.c)) {
      if (fullC.length > st.c.length) { frame.cDelta = fullC.slice(st.c.length); frame.cOff = st.c.length; }
    } else if (fullC !== st.c) frame.content = fullC;
    if (st.r.length > 0 && fullR.startsWith(st.r)) {
      if (fullR.length > st.r.length) { frame.rDelta = fullR.slice(st.r.length); frame.rOff = st.r.length; }
    } else if (fullR !== st.r) frame.reasoning = fullR;
    st.c = fullC;
    st.r = fullR;
    const nextTv = typeof evObj.toolEventsVersion === 'number' ? evObj.toolEventsVersion : -1;
    if (Array.isArray(evObj.toolEvents) && (nextTv < 0 || nextTv !== st.tv)) {
      frame.toolEvents = evObj.toolEvents;
      st.tv = nextTv;
    }
    if (evObj.usage) frame.usage = evObj.usage;
    if (frame.cDelta === undefined && frame.content === undefined && frame.rDelta === undefined && frame.reasoning === undefined && !frame.toolEvents && !frame.usage) {
      return null;
    }
    return frame;
  };

  const pushEv = (evObj) => {
    if (!evObj) return;
    const sessions = typeof getSessions === 'function' ? getSessions() : null;
    if (!sessions) return;
    for (const sess of sessions.values()) {
      if (!sess || sess.customModelsSkipped || sess.customModelsMounted === false) continue;
      const target = resolveTrustedBroadcastContextId(sess);
      if (!target.ok) continue;
      const wireEv = buildSessionFrame(sess, evObj);
      if (!wireEv) continue;
      const evExpr = `try { window.__agPrismCustomModels?.onDispatchedTaskEvent?.(${serializeJsonForEval(wireEv)}); } catch {}`;
      void sendEval(sess.session, evExpr, target.contextId, 2000);
    }
  };

  svc.hasLiveApprover = () => {
    const sessions = typeof getSessions === 'function' ? getSessions() : null;
    if (!sessions) return false;
    for (const sess of sessions.values()) {
      if (!sess || sess.session?.closed || sess.customModelsSkipped || sess.customModelsMounted === false) continue;
      if (resolveTrustedBroadcastContextId(sess).ok) return true;
    }
    return false;
  };

  svc.setLiveUiBroadcaster((ev) => {
    const tid = ev?.taskId || '__default__';
    const urgent = ev.type !== 'chunk' || Array.isArray(ev.toolEvents);
    if (urgent) {
      const queued = pendingByTask.get(tid);
      if (queued) {
        pendingByTask.delete(tid);
        if (ev.type === 'done' && (ev.stopped || ev.content === undefined)) pushEv(queued);
      }
      if (pendingByTask.size === 0 && dispatchTimer) { clearTimeout(dispatchTimer); dispatchTimer = null; }
      pushEv(ev);
    } else {
      pendingByTask.set(tid, ev);
      if (!dispatchTimer) {
        dispatchTimer = setTimeout(() => {
          dispatchTimer = null;
          const batch = [...pendingByTask.values()];
          pendingByTask.clear();
          for (const snap of batch) pushEv(snap);
        }, 36);
        if (typeof dispatchTimer.unref === 'function') dispatchTimer.unref();
      }
    }
  });
}

export function pushInitialCustomModelsStateToEntry(orch, entry) {
  if (!orch || !entry || entry.session?.closed || !entry.customModelsMounted || entry.customModelsSkipped) return;
  void orch.ensureCustomModelsService?.().then(async (svc) => {
    if (!svc || typeof svc.handleAction !== 'function' || entry.session?.closed || !entry.customModelsMounted) return;
    const st = await svc.handleAction('get-state', {});
    if (!st?.ok || entry.session?.closed || !entry.customModelsMounted) return;
    const ctxId = typeof entry.sidebarHostContextId === 'number' && entry.sidebarHostContextId > 0 ? entry.sidebarHostContextId : null;
    await sendEval(entry.session, `try { window.__agPrismCustomModels?.applyState?.(${serializeJsonForEval(st)}); } catch {}`, ctxId, 2000);
  }).catch(() => {});
}

export async function handleCustomModelsBinding(rpc, entry, payload, executionContextId, guards = {}) {
  const { isTrustedHostContext, isTrustedMainFrameBindingCall, resolveTrustedBroadcastContextId } = guards;
  if (typeof isTrustedHostContext !== 'function') return;
  if (typeof payload !== 'string' || payload.length > CUSTOM_MODELS_MAX_PAYLOAD_BYTES) return;
  if (Buffer.byteLength(payload, 'utf8') > CUSTOM_MODELS_MAX_PAYLOAD_BYTES) return;

  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const reqId = Number.isSafeInteger(parsed.id) && parsed.id >= 0 ? parsed.id : null;
  if (reqId === null) return;
  const action = typeof parsed.action === 'string' ? parsed.action.trim() : '';
  const safeId = reqId;

  const initialCtx = typeof executionContextId === 'number' ? entry.contextFrames?.get(executionContextId) : undefined;
  const expectedDocGen = typeof entry.sidebarDocument === 'number' ? entry.sidebarDocument : null;
  const services = rpc.channelOrchestrator.services;
  const stopped = Boolean(services._customModelsStopped || services._disposing);
  const checkCtx = () =>
    isTrustedHostContext(entry, executionContextId, expectedDocGen, {
      stopped,
      expectedContext: initialCtx,
    });
  if (!checkCtx()) {
    if (!stopped && !entry?.session?.closed && typeof isTrustedMainFrameBindingCall === 'function' && isTrustedMainFrameBindingCall(entry, executionContextId)) {
      const retryRes = { ok: false, retryable: true, error: 'host_unverified' };
      const expr = `window.__agPrismCustomModelsResolve && window.__agPrismCustomModelsResolve(${safeId}, ${serializeJsonForEval(retryRes)})`;
      await sendEval(entry.session, expr, executionContextId);
      return retryRes;
    }
    return;
  }

  if (!CUSTOM_MODELS_ALLOWED_ACTIONS.has(action)) {
    const errRes = { ok: false, error: `Unknown custom-models action: ${action || 'empty'}` };
    if (checkCtx()) {
      const expr = `window.__agPrismCustomModelsResolve && window.__agPrismCustomModelsResolve(${safeId}, ${serializeJsonForEval(errRes)})`;
      await sendEval(entry.session, expr, executionContextId);
    }
    return errRes;
  }

  const actionPayload =
    parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload)
      ? parsed.payload
      : parsed.input && typeof parsed.input === 'object' && !Array.isArray(parsed.input)
      ? parsed.input
      : {};

  let result;
  let svc = null;
  try {
    if (action === 'ensure-modal-ui') {
      const modalExpr = rpc.getCdp?.()?.buildCustomModelsModalExpression?.() || '';
      if (modalExpr && checkCtx()) {
        await sendEval(entry.session, modalExpr, executionContextId, 4000);
      }
      result = { ok: Boolean(modalExpr) };
    } else {
      svc = await rpc.channelOrchestrator.ensureCustomModelsService();
      attachDaemonCustomModelsBroadcaster(svc, () => rpc.sessionRegistry.sessions, resolveTrustedBroadcastContextId);
      if (!svc || typeof svc.handleAction !== 'function') {
        result = { ok: false, error: 'custom_models_service_unavailable' };
      } else if (action === 'chat-stream') {
      let throttledTimer = null;
      let latestChunk = null;
      let sentContent = '';
      let sentReasoning = '';
      let sentToolsVer = -1;
      let orphanCancelled = false;
      const flushChunk = () => {
        throttledTimer = null;
        if (!latestChunk || !checkCtx()) return;
        const snap = latestChunk;
        latestChunk = null;
        const fullC = snap.content || '';
        const fullR = snap.reasoning || '';
        const wire = {};
        if (sentContent.length > 0 && fullC.startsWith(sentContent)) {
          if (fullC.length > sentContent.length) { wire.cDelta = fullC.slice(sentContent.length); wire.cOff = sentContent.length; }
        } else if (fullC !== sentContent) {
          wire.content = fullC;
        }
        if (sentReasoning.length > 0 && fullR.startsWith(sentReasoning)) {
          if (fullR.length > sentReasoning.length) { wire.rDelta = fullR.slice(sentReasoning.length); wire.rOff = sentReasoning.length; }
        } else if (fullR !== sentReasoning) {
          wire.reasoning = fullR;
        }
        sentContent = fullC;
        sentReasoning = fullR;
        const nextTv = typeof snap.toolEventsVersion === 'number' ? snap.toolEventsVersion : -1;
        if (Array.isArray(snap.toolEvents) && (nextTv < 0 || nextTv !== sentToolsVer)) {
          wire.toolEvents = snap.toolEvents;
          sentToolsVer = nextTv;
        }
        if (snap.usage) wire.usage = snap.usage;
        if (wire.cDelta === undefined && wire.content === undefined && wire.rDelta === undefined && wire.reasoning === undefined && !wire.toolEvents && !wire.usage) {
          return;
        }
        const chunkExpr = `window.__agPrismCustomModelsOnChunk && window.__agPrismCustomModelsOnChunk(${safeId}, ${serializeJsonForEval(wire)})`;
        void sendEval(entry.session, chunkExpr, executionContextId);
      };
      try {
        result = await svc.handleAction(action, actionPayload, {
          onChunk: (chunk) => {
            if (orphanCancelled) return;
            if (entry.session?.closed || !checkCtx()) {
              // Renderer reloaded/crashed: cancel the orphaned stream so it stops editing files and frees its slot.
              orphanCancelled = true;
              latestChunk = null;
              try { svc.cancelStream({ streamId: actionPayload?.streamId }); } catch {}
              return;
            }
            latestChunk = chunk;
            const nextTv = typeof chunk?.toolEventsVersion === 'number' ? chunk.toolEventsVersion : -1;
            const urgent =
              (Array.isArray(chunk?.toolEvents) && chunk.toolEvents.some((ev) => ev?.status === 'pending-approval')) ||
              (nextTv >= 0 && nextTv !== sentToolsVer && Array.isArray(chunk?.toolEvents));
            if (urgent) {
              if (throttledTimer) {
                clearTimeout(throttledTimer);
                throttledTimer = null;
              }
              flushChunk();
            } else if (!throttledTimer) {
              throttledTimer = setTimeout(flushChunk, 32);
              if (typeof throttledTimer.unref === 'function') throttledTimer.unref();
            }
          },
        });
      } finally {
        if (throttledTimer) {
          clearTimeout(throttledTimer);
          throttledTimer = null;
        }
        if (latestChunk) flushChunk();
      }
      } else {
        result = await svc.handleAction(action, actionPayload);
      }
    }
  } catch (err) {
    result = { ok: false, error: sanitizeSecretText(err?.message || err) };
  }

  if (checkCtx()) {
    const safeJson = serializeJsonForEval(result);
    const payloadExpr = safeJson.length > 4096 ? `JSON.parse(${serializeJsonForEval(safeJson)})` : safeJson;
    const resolveExpr = `window.__agPrismCustomModelsResolve && window.__agPrismCustomModelsResolve(${safeId}, ${payloadExpr})`;
    await sendEval(entry.session, resolveExpr, executionContextId);
  }

  if (result && result.ok && STATE_BROADCAST_ACTIONS.has(action)) {
    const syncExpr = `try { window.__agPrismCustomModels?.applyState?.(${serializeJsonForEval(result)}); } catch {}`;
    for (const other of rpc.sessionRegistry.sessions.values()) {
      if (!other || other === entry || other.customModelsSkipped || other.customModelsMounted === false) continue;
      const target = resolveTrustedBroadcastContextId(other);
      if (!target.ok) continue;
      void sendEval(other.session, syncExpr, target.contextId, 2000);
    }
  }

  return result;
}
