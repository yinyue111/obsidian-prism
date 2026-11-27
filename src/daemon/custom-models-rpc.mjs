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

export async function handleCustomModelsBinding(rpc, entry, payload, executionContextId, guards = {}) {
  const { isTrustedHostContext, resolveTrustedBroadcastContextId } = guards;
  if (typeof isTrustedHostContext !== 'function') return;
  const initialCtx = typeof executionContextId === 'number' ? entry.contextFrames?.get(executionContextId) : undefined;
  const expectedDocGen = typeof entry.sidebarDocument === 'number' ? entry.sidebarDocument : null;
  const services = rpc.channelOrchestrator.services;
  const checkCtx = () =>
    isTrustedHostContext(entry, executionContextId, expectedDocGen, {
      stopped: Boolean(services._customModelsStopped),
      expectedContext: initialCtx,
    });
  if (!checkCtx()) return;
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
  const safeId = Number(reqId) | 0;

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
    svc = await rpc.channelOrchestrator.ensureCustomModelsService();
    if (svc && typeof svc.setLiveUiBroadcaster === 'function' && !svc._hasDaemonUiBroadcaster) {
      svc._hasDaemonUiBroadcaster = true;
      let dispatchTimer = null;
      let pendingEv = null;
      const pushEv = (evObj) => {
        const evExpr = `try { window.__agPrismCustomModels?.onDispatchedTaskEvent?.(${serializeJsonForEval(evObj)}); } catch {}`;
        for (const sess of rpc.sessionRegistry.sessions.values()) {
          if (!sess || sess.customModelsSkipped) continue;
          const target = resolveTrustedBroadcastContextId(sess);
          if (target.ok) void sendEval(sess.session, evExpr, target.contextId, 2000);
        }
      };
      svc.setLiveUiBroadcaster((ev) => {
        const urgent = ev.type !== 'chunk' || (Array.isArray(ev.toolEvents) && ev.toolEvents.some((t) => t?.status === 'pending-approval'));
        if (urgent) {
          if (dispatchTimer) { clearTimeout(dispatchTimer); dispatchTimer = null; }
          pendingEv = null;
          pushEv(ev);
        } else {
          pendingEv = ev;
          if (!dispatchTimer) {
            dispatchTimer = setTimeout(() => {
              dispatchTimer = null;
              if (pendingEv) { const snap = pendingEv; pendingEv = null; pushEv(snap); }
            }, 35);
            if (typeof dispatchTimer.unref === 'function') dispatchTimer.unref();
          }
        }
      });
    }
    if (!svc || typeof svc.handleAction !== 'function') {
      result = { ok: false, error: 'custom_models_service_unavailable' };
    } else if (action === 'chat-stream') {
      let throttledTimer = null;
      let latestFrame = null;
      const flushChunk = () => {
        throttledTimer = null;
        if (!latestFrame || !checkCtx()) return;
        const frameSnap = latestFrame;
        latestFrame = null;
        const chunkExpr = `window.__agPrismCustomModelsOnChunk && window.__agPrismCustomModelsOnChunk(${safeId}, ${serializeJsonForEval(frameSnap)})`;
        void sendEval(entry.session, chunkExpr, executionContextId);
      };
      result = await svc.handleAction(action, actionPayload, {
        onChunk: (chunk) => {
          latestFrame = {
            content: chunk.content || '',
            reasoning: chunk.reasoning || '',
            toolEvents: Array.isArray(chunk.toolEvents) ? chunk.toolEvents : undefined,
          };
          const hasPendingApproval = Array.isArray(chunk.toolEvents) && chunk.toolEvents.some((ev) => ev?.status === 'pending-approval');
          if (hasPendingApproval) {
            if (throttledTimer) {
              clearTimeout(throttledTimer);
              throttledTimer = null;
            }
            flushChunk();
          } else if (!throttledTimer) {
            throttledTimer = setTimeout(flushChunk, 28);
            if (typeof throttledTimer.unref === 'function') throttledTimer.unref();
          }
        },
      });
      if (throttledTimer) {
        clearTimeout(throttledTimer);
        flushChunk();
      }
    } else {
      result = await svc.handleAction(action, actionPayload);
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
      if (!other || other === entry || other.customModelsSkipped) continue;
      const target = resolveTrustedBroadcastContextId(other);
      if (!target.ok) continue;
      void sendEval(other.session, syncExpr, target.contextId, 2000);
    }
  }

  return result;
}
