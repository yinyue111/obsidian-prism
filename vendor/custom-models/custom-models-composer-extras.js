// Obsidian Prism — Custom Models Composer Extras (Per-Cascade Sessions, Drag Resize, Docked Split, Image Paste & / @ Triggers)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe).
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const SESSION_STORAGE_KEY = 'ag_prism_cm_threads_v2';
  const ARCHIVE_STORAGE_KEY = 'ag_prism_cm_history_v1';
  const WIDTH_STORAGE_KEY = 'ag_prism_cm_drawer_w';
  const DOCK_STORAGE_KEY = 'ag_prism_cm_docked';
  const MAX_SAVED_THREADS = 12;
  const MAX_HISTORY_ARCHIVES = 20;
  const MIN_DRAWER_W = 360, MAX_DRAWER_W = 780;
  const on = (e, t, f) => e?.addEventListener?.(t, f);
  const sa = (e, k, v) => e?.setAttribute?.(k, v);
  const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };

  const redactVaultTxt = (s) => String(s || '').replace(/\b(?:(?:sk|rk|pk|ak)[-_][A-Za-z0-9_\-]{8,}|AIza[0-9A-Za-z_\-]{25,})\b/g, '[REDACTED]').replace(/\bBearer\s+[A-Za-z0-9._\-]{10,}\b/gi, 'Bearer [REDACTED]');
  const te = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  const utf8Len = (s) => (te ? te.encode(s).length : s.length * 3);
  function sanitizeMsgForStore(m, maxChars) {
    const rc = (s, n) => redactVaultTxt(String(s || '').slice(0, n));
    const maxEv = Math.max(4, Math.min(24, Math.round((24 * maxChars) / 32768)));
    return {
      role: m.role, modelLabel: m.modelLabel, effort: m.effort,
      content: rc(m.content, maxChars),
      reasoning: rc(m.reasoning, Math.floor(maxChars / 2)),
      latencyMs: m.latencyMs, usage: m.usage, error: m.error, stopped: m.stopped,
      fromTask: m.fromTask ? true : undefined,
      errorText: m.errorText ? rc(m.errorText, 1200) : undefined,
      compaction: m.compaction && typeof m.compaction === 'object'
        ? {
            mode: m.compaction.mode, compactedCount: m.compaction.compactedCount, keptTailCount: m.compaction.keptTailCount,
            beforeTokens: m.compaction.beforeTokens, afterTokens: m.compaction.afterTokens,
            summary: rc(m.compaction.summary, 8000),
            anchorContent: rc(m.compaction.anchorContent, 9000),
          }
        : undefined,
      toolEvents: Array.isArray(m.toolEvents)
        ? m.toolEvents.slice(-maxEv).map((e) => ({
            name: e.name, summary: rc(e.summary, 240), relPath: e.relPath, status: e.status === 'pending-approval' ? 'rejected' : e.status,
            durationMs: e.durationMs, addedLines: e.addedLines, removedLines: e.removedLines, undoId: e.undoId,
            diffText: e.diffText ? rc(e.diffText, 3200) : undefined,
            commandPreview: e.commandPreview ? redactVaultTxt(e.commandPreview) : undefined,
            outputPreview: e.outputPreview ? rc(e.outputPreview, 500) : undefined,
            undone: e.undone,
          }))
        : [],
    };
  }

  function deriveThreadTitle(msgs) {
    const firstUser = (msgs || []).find((m) => m && m.role === 'user' && String(m.content || '').trim());
    const stripped = String(firstUser?.content || (msgs?.[0]?.content) || 'Session').replace(/^\[(?:主会话(?:派单|评审)|Dispatched|Consultation)\s*·\s*[^\]]+\]\s*/i, '');
    const raw = redactVaultTxt(stripped).replace(/\s+/g, ' ').trim() || 'Session';
    return raw.length > 44 ? `${raw.slice(0, 43)}…` : raw;
  }

  function createSessionVault(win, rpcBridge = null) {
    const memThreads = new Map(), initKeys = new Set(), clearedKeys = new Set(), localDelArch = new Set();
    const dirtyT = new Map(), dirtyA = new Map(), delThreads = new Map(), delArch = new Map();
    let archives = [], hydrated = false, hydTried = false, hydCb = null, hydrating = null, daemonSaveTimer = 0, disposed = false, clrArch = false, clrArchSeq = 0, pendSave = false, mutSeq = 0, loadedArr = null, loadedTail = null, loadedId = '';
    const canRpc = typeof rpcBridge?.call === 'function', normKey = (k) => String(k || 'global').trim() || 'global';
    const getStore = () => {
      try { if (win?.localStorage) return win.localStorage; } catch {}
      try { if (win?.sessionStorage) return win.sessionStorage; } catch {}
      return null;
    };

    try {
      const store = getStore(), legacyRaw = win?.sessionStorage?.getItem?.(SESSION_STORAGE_KEY), raw = store?.getItem?.(SESSION_STORAGE_KEY) || legacyRaw;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') for (const [k, arr] of Object.entries(parsed)) if (Array.isArray(arr) && arr.length) { memThreads.set(k, arr); initKeys.add(k); }
        if (legacyRaw && store && store !== win?.sessionStorage) try { store.setItem(SESSION_STORAGE_KEY, raw); win.sessionStorage.removeItem(SESSION_STORAGE_KEY); } catch {}
      }
      const archRaw = store?.getItem?.(ARCHIVE_STORAGE_KEY);
      if (archRaw) {
        const parsedArch = JSON.parse(archRaw);
        if (Array.isArray(parsedArch)) archives = parsedArch.filter((x) => x && x.id && Array.isArray(x.messages)).slice(0, MAX_HISTORY_ARCHIVES);
      }
    } catch {}

    const sliceArch = (arr, msgCap, charCap) => {
      const s = (arr || []).slice(-msgCap);
      if (arr?.length > msgCap && !s.some((m) => m?.compaction)) {
        const cp = [...arr.slice(0, -msgCap)].reverse().find((m) => m?.compaction);
        if (cp && s.length) s[0] = cp;
      }
      return s.map((m) => sanitizeMsgForStore(m, charCap));
    };
    const buildThreadsObj = (maxT, maxM, maxC, onlyKeys) => {
      const out = {};
      const keys = onlyKeys ? [...memThreads.keys()].filter((k) => onlyKeys.has(k)) : [...memThreads.keys()];
      for (const k of keys.slice(-maxT)) {
        const arr = memThreads.get(k);
        if (arr?.length) out[k] = sliceArch(arr, maxM, maxC);
      }
      return out;
    };
    const buildArchList = (cap, msgCap, charCap, onlyIds) =>
      (onlyIds ? archives.filter((a) => onlyIds.has(a.id)) : archives)
        .slice(0, cap)
        .map((a) => ({ id: a.id, title: a.title, model: a.model || '', updatedAt: a.updatedAt, messages: sliceArch(a.messages, msgCap, charCap) }));

    // F-P1-1: unacked entries stay dirty until their mutSeq is acked, so re-sending is idempotent; failures retry in 5s.
    const retrySave = () => { if (!disposed && !daemonSaveTimer) { daemonSaveTimer = setTimeout(flushDaemonSave, 5000); daemonSaveTimer.unref?.(); } };
    const flushDaemonSave = () => {
      if (daemonSaveTimer) { clearTimeout(daemonSaveTimer); daemonSaveTimer = 0; }
      if (disposed || !canRpc) return false;
      // F-P1-3: after a failed/in-flight load-vault, never let a fresh local thread clobber unseen daemon history.
      const hold = hydTried && !hydrated, sentD = [...dirtyT].filter(([k]) => !hold || initKeys.has(k)), sentDA = [...dirtyA], sentT = [...delThreads], sentA = [...delArch], sentClr = clrArchSeq;
      if (sentD.length < dirtyT.size) { retrySave(); void hydrateFromDaemon(hydCb); }
      if (!sentD.length && !sentDA.length && !sentT.length && !sentA.length && !sentClr) return false;
      if (typeof rpcBridge.isOnline === 'function' && !rpcBridge.isOnline()) return retrySave(), false;
      pendSave = false;
      let payload;
      try {
        for (const [mt, mm, mc, ma, am] of [[12, 24, 32768, 20, 20], [10, 16, 16000, 16, 16], [6, 12, 8000, 10, 12], [4, 8, 4000, 6, 8]]) {
          payload = { delta: true, threads: sentD.length ? buildThreadsObj(mt, mm, mc, new Map(sentD)) : {}, archives: sentDA.length ? buildArchList(ma, am, mc, dirtyA) : [] };
          if (sentT.length) payload.deletedThreads = sentT.map(([k]) => k);
          if (sentA.length) payload.deletedArchives = sentA.map(([k]) => k);
          if (sentClr) payload.clearArchives = true;
          const j = JSON.stringify(payload);
          if (j.length <= 193000 || utf8Len(j) <= 580000) break;
        }
        void Promise.resolve(rpcBridge.call('save-vault', payload)).then((res) => {
          if (res?.ok) {
            for (const [m, arr] of [[dirtyT, sentD], [dirtyA, sentDA], [delThreads, sentT], [delArch, sentA]]) {
              for (const [k, s] of arr) if (m.get(k) === s) m.delete(k);
            }
            if (sentClr && clrArchSeq === sentClr) clrArchSeq = 0;
          } else retrySave();
        }).catch(retrySave);
      } catch { retrySave(); }
      return true;
    };

    const scheduleDaemonSave = () => {
      if (disposed || !canRpc) return;
      if (hydrating) { pendSave = true; return; }
      if (daemonSaveTimer) clearTimeout(daemonSaveTimer);
      daemonSaveTimer = setTimeout(() => { daemonSaveTimer = 0; flushDaemonSave(); }, 600);
    };

    const onUnload = () => { flushDaemonSave(); }, vDoc = win?.document;
    const onVisHide = () => { if (vDoc?.visibilityState === 'hidden') flushDaemonSave(); };
    const hasUnload = canRpc && typeof win?.addEventListener === 'function';
    if (hasUnload) { win.addEventListener('pagehide', onUnload); win.addEventListener('beforeunload', onUnload); vDoc?.addEventListener?.('visibilitychange', onVisHide); }

    const persist = (skipDaemon = false) => {
      const store = getStore();
      if (store) {
        try {
          let j = JSON.stringify(buildThreadsObj(MAX_SAVED_THREADS, 26, 32768));
          if (j.length > 900000) j = JSON.stringify(buildThreadsObj(8, 16, 16000));
          if (j.length > 900000) j = JSON.stringify(buildThreadsObj(4, 10, 5000));
          store.setItem(SESSION_STORAGE_KEY, j);
        } catch { try { store.setItem(SESSION_STORAGE_KEY, JSON.stringify(buildThreadsObj(4, 10, 5000))); } catch {} }
        try {
          let aj = JSON.stringify(buildArchList(MAX_HISTORY_ARCHIVES, 22, 32768));
          if (aj.length > 500000) aj = JSON.stringify(buildArchList(10, 12, 6000));
          store.setItem(ARCHIVE_STORAGE_KEY, aj);
        } catch { try { store.removeItem(ARCHIVE_STORAGE_KEY); } catch {} } // F-P2-8: never leave a stale blob that resurrects deleted archives
      }
      if (!skipDaemon) scheduleDaemonSave();
    };

    const hydrateFromDaemon = (onHydrated) => {
      if (disposed || hydrated || !canRpc) return Promise.resolve(false);
      if (hydrating) return hydrating;
      hydTried = true; if (onHydrated) hydCb = onHydrated;
      const flushPending = () => { if (pendSave) { pendSave = false; scheduleDaemonSave(); } };
      hydrating = Promise.resolve()
        .then(() => rpcBridge.call('load-vault', {}))
        .then((res) => {
          hydrating = null;
          if (disposed || !res?.ok) { flushPending(); return false; }
          hydrated = true;
          let changed = false;
          const changedKeys = new Set();
          if (res.threads && typeof res.threads === 'object') {
            const cur = [...memThreads.entries()].filter(([, v]) => Array.isArray(v) && v.length > 0), merged = new Map();
            for (const [k, arr] of Object.entries(res.threads)) {
              if (clearedKeys.has(k) || !Array.isArray(arr) || !arr.length) continue;
              const curArr = memThreads.get(k);
              if (!curArr?.length) {
                merged.set(k, arr); changed = true; changedKeys.add(k);
              } else if (!initKeys.has(k)) {
                const pre = curArr.length < 26 ? arr.slice(curArr.length - 26) : [];
                if (pre.length) { curArr.unshift(...pre); changed = true; changedKeys.add(k); dirtyT.set(k, ++mutSeq); pendSave = true; }
                merged.set(k, curArr);
              }
            }
            for (const [k, v] of cur) { merged.delete(k); merged.set(k, v); }
            while (merged.size > MAX_SAVED_THREADS) merged.delete(merged.keys().next().value);
            if (changed) { memThreads.clear(); for (const [k, v] of merged) memThreads.set(k, v); }
          }
          if (!clrArch && Array.isArray(res.archives) && res.archives.length) {
            const seen = new Set(archives.map((a) => a.id));
            let archChanged = false;
            for (const a of res.archives) {
              if (a?.id && Array.isArray(a.messages) && !seen.has(a.id) && !localDelArch.has(a.id)) { archives.push(a); seen.add(a.id); archChanged = changed = true; }
            }
            if (archChanged) { archives.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)); archives.length = Math.min(archives.length, MAX_HISTORY_ARCHIVES); }
          }
          if (changed) { persist(true); try { onHydrated?.(changedKeys); } catch {} }
          flushPending();
          return changed;
        })
        .catch(() => { hydrating = null; flushPending(); return false; });
      return hydrating;
    };

    const pushArchiveSnapshot = (msgs) => {
      if (!Array.isArray(msgs) || !msgs.length) return '';
      const cleanMsgs = msgs.filter((m) => m && (m.content || m.reasoning || m.toolEvents?.length || m.compaction));
      if (!cleanMsgs.length) return '';
      const lastAsst = [...cleanMsgs].reverse().find((m) => m.role === 'assistant' && m.modelLabel);
      const model = lastAsst ? String(lastAsst.modelLabel).split(' · ')[0].trim() : '';
      const id = `hist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      archives.unshift({ id, title: deriveThreadTitle(cleanMsgs), model, updatedAt: Date.now(), messages: cleanMsgs.map((m) => sanitizeMsgForStore(m, 32768)) });
      dirtyA.set(id, ++mutSeq);
      if (archives.length > MAX_HISTORY_ARCHIVES) archives.length = MAX_HISTORY_ARCHIVES;
      return id;
    };

    // F-P2-9: an untouched thread just loaded from history is already archived; do not archive it again.
    // Appends/retries change the tail; every other client-side mutation ends in save(), which clears loadedArr.
    const sameAsLoaded = (m) => loadedArr && m === loadedArr && m[m.length - 1] === loadedTail && archives.some((a) => a.id === loadedId);
    const dropT = (k) => { clearedKeys.add(k); dirtyT.delete(k); delThreads.set(k, ++mutSeq); memThreads.delete(k); };
    const putT = (k, arr) => {
      clearedKeys.delete(k); delThreads.delete(k); memThreads.delete(k); memThreads.set(k, arr); dirtyT.set(k, ++mutSeq);
      while (memThreads.size > MAX_SAVED_THREADS) { const o = memThreads.keys().next().value; memThreads.delete(o); dirtyT.delete(o); }
    };

    return {
      load: (k) => memThreads.get(normKey(k)) || [],
      save(tk, msgs) {
        const key = normKey(tk), next = Array.isArray(msgs) ? msgs : [];
        if (!next.length && !memThreads.has(key)) return;
        if (next === loadedArr) loadedArr = null;
        if (!next.length) dropT(key);
        else putT(key, next);
        persist();
      },
      clear(tk) { dropT(normKey(tk)); persist(); },
      archiveAndNew(tk, cur) {
        const snap = Array.isArray(cur) ? cur.slice() : [], archivedId = sameAsLoaded(cur) ? '' : pushArchiveSnapshot(snap);
        dropT(normKey(tk)); persist();
        return { archivedId, restoredMessages: snap };
      },
      listHistory: () => archives.map((a) => ({ id: a.id, title: a.title, model: a.model || '', count: a.messages.length, updatedAt: a.updatedAt })),
      loadHistory(aid, tk, cur) {
        const found = archives.find((a) => a.id === aid);
        if (!found) return null;
        const key = normKey(tk);
        if (Array.isArray(cur) && cur.length && !sameAsLoaded(cur)) pushArchiveSnapshot(cur);
        const cloned = found.messages.map((m) => ({ ...m }));
        loadedArr = cloned; loadedTail = cloned[cloned.length - 1]; loadedId = found.id;
        initKeys.add(key); putT(key, cloned); persist();
        return cloned;
      },
      deleteHistory(id) { const aid = String(id || ''); if (aid) { dirtyA.delete(aid); localDelArch.add(aid); delArch.set(aid, ++mutSeq); } archives = archives.filter((a) => a.id !== id); persist(); return this.listHistory(); },
      clearAllHistory() { clrArch = true; clrArchSeq = ++mutSeq; dirtyA.clear(); delArch.clear(); archives = []; persist(); return []; },
      hydrateFromDaemon,
      flushDaemonSave,
      dispose(opts) {
        if (opts?.flush) flushDaemonSave();
        disposed = true;
        if (daemonSaveTimer) { clearTimeout(daemonSaveTimer); daemonSaveTimer = 0; }
        if (hasUnload) { win.removeEventListener?.('pagehide', onUnload); win.removeEventListener?.('beforeunload', onUnload); vDoc?.removeEventListener?.('visibilitychange', onVisHide); }
      },
    };
  }

  const getVw = (doc, win) => Number(win?.innerWidth) || Number(doc?.documentElement?.clientWidth) || 1280;
  const rdCssPx = (st, prop) => parseInt(String(st?.getPropertyValue?.(prop) || st?.[prop] || ''), 10);

  function measurePrismDockReserve(doc, win) {
    const host = doc?.querySelector?.('[data-testid="ag-prism-dock-host"]');
    if (!host || host.getAttribute?.('data-dock-open') !== '1') return { open: false, layout: '', reservePx: 0 };
    const layout = String(host.getAttribute?.('data-dock-layout') || 'overlay'), vw = getVw(doc, win);
    let rPx = 0;
    try {
      const rc = (host.shadowRoot?.querySelector?.('.prism-dock') || host)?.getBoundingClientRect?.();
      if (rc?.width > 0) rPx = Math.round(layout === 'overlay' && rc.left > 0 && vw > rc.left ? Math.max(rc.width, vw - rc.left) : rc.width);
    } catch {}
    if (!rPx) {
      const p = rdCssPx(doc?.documentElement?.style, '--ag-dock-user-width') || rdCssPx(host.style, layout === 'pinned' ? '--dock-pin-width' : '--dock-width');
      rPx = p >= 300 && p <= 640 ? p : (layout === 'pinned' ? 400 : 420);
    }
    return { open: true, layout, reservePx: Math.max(0, Math.min(rPx, Math.max(0, vw - 200))) };
  }

  function attachDrawerResizeAndDock(doc, win, drawerEl, mkFn) {
    let widthPx = 480, docked = false, obsHost = null, dockMo = null;
    try {
      const savedW = Number(win?.localStorage?.getItem?.(WIDTH_STORAGE_KEY));
      if (Number.isFinite(savedW) && savedW >= MIN_DRAWER_W && savedW <= MAX_DRAWER_W) widthPx = savedW;
      docked = win?.localStorage?.getItem?.(DOCK_STORAGE_KEY) === '1';
    } catch {}

    const bindDockMo = () => {
      if (typeof win?.MutationObserver !== 'function') return;
      const host = doc?.querySelector?.('[data-testid="ag-prism-dock-host"]') || null;
      if (host === obsHost) return;
      try { dockMo?.disconnect?.(); } catch {}
      dockMo = null; obsHost = host;
      if (!host) return;
      try {
        dockMo = new win.MutationObserver(() => { if (!drawerEl?.hidden) applyLayout(false); });
        dockMo.observe(host, { attributes: true, attributeFilter: ['data-dock-open', 'data-dock-layout', 'data-dock-yield', 'style'] });
      } catch {}
    };
    const applyLayout = (skipBodyMargin = false, opts = null) => {
      if (!drawerEl) return;
      bindDockMo();
      const vw = getVw(doc, win);
      let pd = measurePrismDockReserve(doc, win);
      if (opts?.opening && !drawerEl.hidden && pd.open && pd.layout === 'overlay' && vw - pd.reservePx < MIN_DRAWER_W + 160) {
        try { win?.__agPrismDock?.close?.({ restoreFocus: false }); } catch {}
        pd = measurePrismDockReserve(doc, win);
      }
      const baseW = docked ? Math.min(widthPx, Math.max(MIN_DRAWER_W, vw - 360)) : widthPx;
      const yld = !drawerEl.hidden && pd.open && pd.reservePx > 0 && (pd.layout === 'pinned' || vw - pd.reservePx >= MIN_DRAWER_W + 160);
      if (docked) sa(drawerEl, 'data-dock', '1');
      else drawerEl.removeAttribute('data-dock');
      if (yld) {
        const rx = docked ? pd.reservePx : pd.reservePx + 12;
        const effW = Math.min(baseW, Math.max(MIN_DRAWER_W, vw - rx - (docked ? 200 : 24)));
        drawerEl.style.width = `min(${effW}px, calc(100vw - ${rx + 12}px))`;
        drawerEl.style.right = `${rx}px`;
        sa(drawerEl, 'data-prism-dock-yield', '1');
        if (!skipBodyMargin && doc?.body?.style) doc.body.style.marginRight = '';
      } else {
        drawerEl.style.width = `min(${baseW}px, calc(100vw - 20px))`;
        drawerEl.style.right = '';
        drawerEl.removeAttribute('data-prism-dock-yield');
        if (!skipBodyMargin && doc?.body?.style) doc.body.style.marginRight = docked && !drawerEl.hidden ? `${baseW + 8}px` : '';
      }
    };

    const grip = mkFn(doc, 'div', 'ag-cm-resize-grip');
    sa(grip, 'title', 'Drag to resize');
    let dragging = false, startX = 0, startW = widthPx, dragRaf = 0, activePtrId = null;

    const flushDragFrame = () => { dragRaf = 0; if (dragging) applyLayout(true); };
    const onMove = (ev) => {
      if (!dragging) return;
      widthPx = Math.max(MIN_DRAWER_W, Math.min(MAX_DRAWER_W, Math.round(startW + startX - (typeof ev.clientX === 'number' ? ev.clientX : 0))));
      if (typeof win?.requestAnimationFrame === 'function') {
        if (!dragRaf) dragRaf = win.requestAnimationFrame(flushDragFrame);
      } else applyLayout(true);
    };
    const finishDrag = () => {
      if (!dragging) return;
      dragging = false;
      if (dragRaf && typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(dragRaf);
      dragRaf = 0;
      if (activePtrId !== null) { try { grip.releasePointerCapture?.(activePtrId); } catch {} activePtrId = null; }
      doc?.documentElement?.removeAttribute?.('data-ag-cs-resizing');
      for (const [e, f] of dragEvs) doc?.removeEventListener?.(e, f);
      applyLayout(false);
      try { win?.localStorage?.setItem?.(WIDTH_STORAGE_KEY, String(widthPx)); } catch {}
    };
    const dragEvs = [['pointermove', onMove], ['pointerup', finishDrag], ['pointercancel', finishDrag]];
    on(grip, 'pointerdown', (ev) => {
      if (ev.button && ev.button !== 0) return;
      ev.preventDefault?.();
      dragging = true; startX = typeof ev.clientX === 'number' ? ev.clientX : 0; startW = widthPx;
      sa(doc?.documentElement, 'data-ag-cs-resizing', '1');
      if (typeof ev.pointerId === 'number' && typeof grip.setPointerCapture === 'function') {
        activePtrId = ev.pointerId;
        try { grip.setPointerCapture(ev.pointerId); } catch {}
      }
      for (const [e, f] of dragEvs) on(doc, e, f);
    });
    on(grip, 'lostpointercapture', finishDrag);
    const onRelayout = () => { if (!drawerEl?.hidden) applyLayout(false); };
    on(win, 'resize', onRelayout);
    on(win, 'ag-prism-dock-layout', onRelayout);
    ap(drawerEl, grip);
    applyLayout(false);

    return {
      isDocked: () => docked,
      toggleDocked() {
        docked = !docked;
        try { win?.localStorage?.setItem?.(DOCK_STORAGE_KEY, docked ? '1' : '0'); } catch {}
        applyLayout(false);
        return docked;
      },
      syncVisibility: (opts) => applyLayout(false, opts),
      cleanup() {
        finishDrag();
        try { dockMo?.disconnect?.(); } catch {}
        dockMo = null; obsHost = null;
        win?.removeEventListener?.('resize', onRelayout);
        win?.removeEventListener?.('ag-prism-dock-layout', onRelayout);
        if (doc?.body?.style) doc.body.style.marginRight = '';
      },
    };
  }

  function detectComposerTrigger(taEl) {
    if (!taEl || typeof taEl.value !== 'string') return null;
    const pos = typeof taEl.selectionStart === 'number' ? taEl.selectionStart : taEl.value.length;
    const before = taEl.value.slice(0, pos);
    const sm = /(?:^|\s)\/([a-z0-9_-]{0,40})$/i.exec(before);
    if (sm) return { kind: 'skill', query: sm[1], start: pos - sm[1].length - 1, end: pos };
    const am = /(?:^|\s)@([a-z0-9_./-]{0,80})$/i.exec(before);
    if (am) return { kind: 'file', query: am[1], start: pos - am[1].length - 1, end: pos };
    return null;
  }

  function replaceComposerTrigger(taEl, trigger, replacementText) {
    if (!taEl || !trigger) return;
    const val = String(taEl.value || ''), prefix = val.slice(0, trigger.start);
    taEl.value = `${prefix}${replacementText}${val.slice(trigger.end)}`;
    const nextPos = prefix.length + replacementText.length;
    try { taEl.setSelectionRange?.(nextPos, nextPos); taEl.focus?.(); } catch {}
  }

  function autoResizeTextarea(taEl) {
    if (!taEl?.style) return;
    const v = String(taEl.value || '');
    if (!v.includes('\n') && v.length < 40 && taEl.__cm1L) return;
    taEl.style.height = 'auto';
    const nextH = Math.max(48, Math.min(150, Number(taEl.scrollHeight) || 48));
    taEl.__cm1L = nextH <= 52 && !v.includes('\n');
    taEl.style.height = `${nextH}px`;
  }

  function createPopoverKeyNav(getPopoverEl) {
    let kbIdx = -1;
    const getItems = () => {
      const pop = getPopoverEl();
      return !pop || pop.hidden || typeof pop.querySelectorAll !== 'function' ? [] : Array.from(pop.querySelectorAll('.ag-cm-pop-item'));
    };
    const paint = (items) => {
      for (let i = 0; i < items.length; i++) {
        if (i === kbIdx) { items[i].setAttribute?.('data-kb', '1'); try { items[i].scrollIntoView?.({ block: 'nearest' }); } catch {} }
        else items[i].removeAttribute?.('data-kb');
      }
    };
    return {
      reset(selectFirst = false) {
        const items = getItems();
        kbIdx = selectFirst && items.length > 0 ? 0 : items.findIndex((el) => el.getAttribute?.('data-active') === '1');
        paint(items);
      },
      handleKeyDown(ev, onClose) {
        const items = getItems();
        if (items.length === 0) return false;
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault?.();
          kbIdx = ev.key === 'ArrowDown' ? (kbIdx < items.length - 1 ? kbIdx + 1 : 0) : (kbIdx > 0 ? kbIdx - 1 : items.length - 1);
          paint(items);
          return true;
        }
        if ((ev.key === 'Enter' || ev.key === 'Tab') && !ev.shiftKey && !ev.isComposing) {
          const target = items[kbIdx >= 0 ? kbIdx : 0];
          if (target) { ev.preventDefault?.(); target.click?.(); return true; }
        }
        if (ev.key === 'Escape') { ev.preventDefault?.(); ev.stopPropagation?.(); onClose?.(); return true; }
        return false;
      },
    };
  }

  function isOwnedMutationOnly(records) {
    if (!Array.isArray(records) || records.length === 0) return false;
    for (let i = 0; i < records.length; i++) {
      const t = records[i]?.target, el = t?.nodeType === 1 ? t : t?.parentElement;
      if (!el || typeof el.closest !== 'function' || !el.closest('[data-ag-prism-cm-owned="1"]')) return false;
    }
    return true;
  }

  function mountComposerPopoverMenu(opts) {
    const { doc, popoverEl, kind, mk, createBrandSvg, copy, popKeyNav, closePopover } = opts;
    const mkB = (c, tx, fn) => { const b = mk(doc, 'button', c, tx); b.type = 'button'; if (fn) on(b, 'click', fn); return b; };
    if (kind === 'model') {
      const { enabled, active, onSelectModel, onOpenManager } = opts, listWrap = mk(doc, 'div', '');
      const renderRows = (q = '') => {
        listWrap.replaceChildren();
        const groups = new Map();
        for (const m of enabled) {
          if (q && !m.displayName.toLowerCase().includes(q) && !m.modelId.toLowerCase().includes(q)) continue;
          const gName = m.providerName || m.provider || 'Models';
          if (!groups.has(gName)) groups.set(gName, []);
          groups.get(gName).push(m);
        }
        for (const [gName, list] of groups.entries()) {
          ap(listWrap, mk(doc, 'div', 'ag-cm-pop-grp', gName));
          for (const m of list) {
            const it = mkB('ag-cm-pop-item', null, () => onSelectModel(m));
            if (active && active.id === m.id) sa(it, 'data-active', '1');
            ap(listWrap, ap(it, ap(mk(doc, 'span', 'ag-cm-hd-left'), createBrandSvg(doc, m.brand || 'custom', 14), mk(doc, 'span', 'ag-cm-dd-name', m.displayName)), mk(doc, 'span', 'ag-cm-dd-tag', m.reasoningEffort || 'high')));
          }
        }
      };
      if (enabled.length >= 7) {
        const fltInp = mk(doc, 'input', 'ag-cm-pop-inp');
        fltInp.placeholder = copy.modelFilterPh || 'Filter models...';
        on(fltInp, 'input', () => { renderRows(fltInp.value.trim().toLowerCase()); popKeyNav?.reset?.(true); });
        on(fltInp, 'keydown', (ev) => popKeyNav?.handleKeyDown?.(ev, closePopover));
        ap(popoverEl, fltInp);
        setTimeout(() => { try { fltInp.focus?.(); } catch {} }, 0);
      }
      renderRows('');
      ap(popoverEl, listWrap, mkB('ag-cm-pop-item', copy.addPrompt, onOpenManager));
    } else if (kind === 'effort') {
      const { effortKeys, currentEffort, onSelectEffort } = opts;
      for (const key of effortKeys) {
        const it = mkB('ag-cm-pop-item', null, () => onSelectEffort(key));
        if (currentEffort === key) sa(it, 'data-active', '1');
        ap(popoverEl, ap(it, mk(doc, 'span', '', copy.effLabels[key] || key), mk(doc, 'span', 'ag-cm-dd-tag', copy.effDescs[key] || '')));
      }
    } else if (kind === 'skill') {
      const { availableSkills, getPinnedSkills, onToggleSkill } = opts;
      const searchInp = mk(doc, 'input', 'ag-cm-pop-inp'), listWrap = mk(doc, 'div', '');
      searchInp.placeholder = copy.skillSearchPh;
      const renderSkills = () => {
        listWrap.replaceChildren();
        const pinned = getPinnedSkills(), q = String(searchInp.value || '').trim().toLowerCase();
        for (const s of availableSkills) {
          if (q && !s.name.toLowerCase().includes(q) && !s.description.toLowerCase().includes(q)) continue;
          const isPinned = pinned.includes(s.name), it = mkB('ag-cm-pop-item', null, () => onToggleSkill(s.name, isPinned));
          it.title = s.description;
          if (isPinned) sa(it, 'data-active', '1');
          ap(listWrap, ap(it, mk(doc, 'span', 'ag-cm-dd-name', `${isPinned ? '✓ ' : ''}${s.name}`), mk(doc, 'span', 'ag-cm-dd-tag', s.source)));
        }
        popKeyNav?.reset?.(true);
      };
      on(searchInp, 'input', renderSkills);
      on(searchInp, 'keydown', (ev) => popKeyNav?.handleKeyDown?.(ev, closePopover));
      ap(popoverEl, searchInp, listWrap);
      renderSkills();
      setTimeout(() => { try { searchInp.focus?.(); } catch {} }, 0);
    } else if (kind === 'workspace') {
      const { explicitWorkspace, resolvedWorkspace, candidateWorkspace, onBindWorkspace } = opts;
      ap(popoverEl, mk(doc, 'div', 'ag-cm-pop-grp', copy.wsPrompt || 'Workspace Root'));
      const wsInp = mk(doc, 'input', 'ag-cm-pop-inp');
      sa(wsInp, 'data-testid', 'prism-cm-ws-input'); wsInp.placeholder = '/path/to/project';
      wsInp.value = explicitWorkspace || resolvedWorkspace || candidateWorkspace || '';
      on(wsInp, 'keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault?.(); onBindWorkspace?.(wsInp.value.trim()); }
        else if (ev.key === 'Escape') { ev.preventDefault?.(); closePopover?.(); }
      });
      ap(popoverEl, wsInp);
      for (const cPath of [...new Set([candidateWorkspace, resolvedWorkspace].filter(Boolean))]) {
        const it = mkB('ag-cm-pop-item', null, () => onBindWorkspace?.(cPath));
        ap(popoverEl, ap(it, ap(mk(doc, 'span', 'ag-cm-hd-left'), extrasApi.createUiIcon?.(doc, 'folder', 13), mk(doc, 'span', 'ag-cm-dd-name', cPath))));
      }
      const actRow = ap(mk(doc, 'div', 'ag-cm-diff-acts'), mkB('ag-cm-btn-ok', copy.wsBindBtn || 'Bind', () => onBindWorkspace?.(wsInp.value.trim())));
      if (explicitWorkspace) ap(actRow, mkB('ag-cm-icon-btn', copy.wsAutoBtn || 'Auto', () => onBindWorkspace?.('')));
      ap(popoverEl, actRow);
      setTimeout(() => { try { wsInp.focus?.(); wsInp.select?.(); } catch {} }, 0);
    } else if (kind === 'ctx') {
      extrasApi.mountCtxSyncPopover?.(doc, popoverEl, opts, mk);
    } else if (kind === 'history') {
      extrasApi.mountHistoryPopover?.(doc, popoverEl, opts, mk);
    }
  }

  function createRpcBridge(win, bindingName = '__agPrismCustomModelsCall') {
    let seq = ((Date.now() & 0x1fffffff) * 4) + 1, dead = false;
    const pending = new Map(), streamHandlers = new Map(), retryTimers = new Set();
    const resolve = (id, res) => {
      const item = pending.get(id);
      if (!item) return;
      pending.delete(id); clearTimeout(item.timer); streamHandlers.delete(id); item.resolve(res);
    };
    const onChunk = (id, chunk) => { const it = pending.get(id); if (it?.arm) it.arm(); const fn = streamHandlers.get(id); if (typeof fn === 'function') { try { fn(chunk); } catch {} } };
    const rawCall = (action, payload = {}, opts = {}) =>
      new Promise((resolvePromise) => {
        const fn = win[bindingName] || G[bindingName];
        if (typeof fn !== 'function') return resolvePromise({ ok: false, offline: true, error: 'Custom Models daemon binding offline' });
        const id = seq++, timeoutMs = opts.timeoutMs || (action === 'chat-stream' ? 1500000 : 30000), item = { resolve: resolvePromise, timer: 0, arm: null };
        let raw;
        try { raw = JSON.stringify({ id, action, payload }); } catch (err) { return resolvePromise({ ok: false, error: String(err?.message || err) }); }
        if (raw.length > 1350000 && utf8Len(raw) > 4150000) {
          return resolvePromise({ ok: false, error: 'Payload exceeds 4 MB RPC limit (reduce images or run /compact)' });
        }
        item.arm = () => { if (item.timer) clearTimeout(item.timer); item.timer = setTimeout(() => { pending.delete(id); streamHandlers.delete(id); resolvePromise({ ok: false, error: 'RPC request timed out' }); }, timeoutMs); };
        if (typeof opts.onChunk === 'function') streamHandlers.set(id, opts.onChunk);
        item.arm(); pending.set(id, item);
        try { fn(raw); }
        catch (err) { clearTimeout(item.timer); pending.delete(id); streamHandlers.delete(id); resolvePromise({ ok: false, error: String(err?.message || err) }); }
      });
    const waitMs = (ms) => new Promise((r) => {
      const t = setTimeout(() => { retryTimers.delete(t); r(!dead); }, ms);
      retryTimers.add(t);
    });
    const call = async (action, payload = {}, opts = {}) => {
      let res = await rawCall(action, payload, opts);
      if ((action === 'get-state' || action === 'load-vault') && !opts.noRetry) {
        for (const ms of [120, 300]) {
          if (dead || !(res?.retryable || res?.offline)) break;
          if (!(await waitMs(ms))) return { ok: false, error: 'disposed' };
          res = await rawCall(action, payload, opts);
        }
      }
      return res;
    };
    const dispose = () => {
      dead = true;
      for (const t of retryTimers) clearTimeout(t);
      retryTimers.clear();
      for (const item of pending.values()) { clearTimeout(item.timer); item.resolve({ ok: false, error: 'disposed' }); }
      pending.clear(); streamHandlers.clear();
    };
    win.__agPrismCustomModelsResolve = G.__agPrismCustomModelsResolve = resolve;
    win.__agPrismCustomModelsOnChunk = G.__agPrismCustomModelsOnChunk = onChunk;
    return { call, resolve, onChunk, dispose, isOnline: () => typeof (win[bindingName] || G[bindingName]) === 'function' };
  }

  function applyWireChunkToMsg(msg, chunk) {
    if (!msg || !chunk || typeof chunk !== 'object') return;
    if (typeof chunk.content === 'string') msg.content = chunk.content;
    else if (typeof chunk.cDelta === 'string') msg.content = (msg.content || '').slice(0, chunk.cOff || 0) + chunk.cDelta;
    if (typeof chunk.reasoning === 'string') msg.reasoning = chunk.reasoning;
    else if (typeof chunk.rDelta === 'string') msg.reasoning = (msg.reasoning || '').slice(0, chunk.rOff || 0) + chunk.rDelta;
    if (Array.isArray(chunk.toolEvents)) { msg.toolEvents = chunk.toolEvents; msg.__toolsVer = (msg.__toolsVer || 0) + 1; }
    if (chunk.usage) msg.usage = chunk.usage;
  }

  function createDispatchedTaskTracker({ getMessages, getThread, getViewCtx, getVault, openDrawer, renderAll, patchOne, saveVault, getCopy, onStatusChange }) {
    const activeMap = new Map();
    const resolveThreadForStart = (ev) => {
      if (typeof getViewCtx !== 'function') {
        const th = typeof getThread === 'function' ? getThread() : { key: 'global', msgs: getMessages() };
        return { key: th.key, msgs: th.msgs, isCurrent: true };
      }
      const ctx = getViewCtx() || {};
      const curKey = ctx.key || 'global';
      const vault = typeof getVault === 'function' ? getVault() : null;
      const evCid = String(ev?.targetCascadeId || '').trim();
      if (evCid) {
        if (evCid === curKey) return { key: curKey, msgs: ctx.msgs || getMessages(), isCurrent: true };
        const existingLive = [...activeMap.values()].find((x) => x.key === evCid);
        return { key: evCid, msgs: existingLive ? existingLive.msgs : (vault ? vault.load(evCid).slice() : []), isCurrent: false };
      }
      const normWs = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
      const evWs = normWs(ev?.workspaceRoot);
      const curWs = normWs(ctx.ws || ctx.meta?.candidateWorkspace);
      if (evWs && curWs && curKey !== 'global' && evWs !== curWs && !evWs.startsWith(`${curWs}/`) && !curWs.startsWith(`${evWs}/`)) {
        const wsKey = `ws:${evWs}`;
        const existingLive = [...activeMap.values()].find((x) => x.key === wsKey);
        return { key: wsKey, msgs: existingLive ? existingLive.msgs : (vault ? vault.load(wsKey).slice() : []), isCurrent: false };
      }
      return { key: curKey, msgs: ctx.msgs || getMessages(), isCurrent: true };
    };
    const isEntryVisible = (entry) => (typeof getViewCtx === 'function' ? (getViewCtx()?.key || 'global') === entry.key : true);
    const fn = function onDispatchedTaskEvent(ev) {
      if (!ev || !ev.taskId) return;
      if (ev.type === 'start') {
        const th = resolveThreadForStart(ev);
        const msgs = th.msgs, tag = getCopy?.()?.dispatchedTag || 'Task';
        msgs.push({ role: 'user', content: ev.promptPreview || `[Dispatched] ${ev.title || ''}` });
        const msg = { role: 'assistant', fromTask: true, dispatchTaskId: ev.taskId, modelLabel: `${ev.modelLabel || 'Worker'} · ${tag}`, effort: ev.effort || 'high', content: '', reasoning: '', toolEvents: [], streaming: true };
        msgs.push(msg);
        const entry = { msg, key: th.key, msgs };
        activeMap.set(ev.taskId, entry);
        saveVault?.(entry.key, entry.msgs);
        if (th.isCurrent) {
          if (ev.autoOpen !== false) openDrawer();
          renderAll();
          onStatusChange?.('start', msg);
        }
        return;
      }
      const entry = activeMap.get(ev.taskId);
      if (!entry) return;
      const targetMsg = entry.msg;
      if (ev.type === 'done' && (ev.stopped || ev.content === '[Cancelled]')) {
        if (ev.content === '[Cancelled]') ev = { ...ev, content: undefined };
        applyWireChunkToMsg(targetMsg, ev);
        targetMsg.streaming = false;
        targetMsg.dispatchTaskId = '';
        targetMsg.stopped = true;
        targetMsg.error = false;
        if (ev.latencyMs) targetMsg.latencyMs = ev.latencyMs;
        activeMap.delete(ev.taskId);
        saveVault?.(entry.key, entry.msgs);
        if (isEntryVisible(entry)) { patchOne(targetMsg); onStatusChange?.('done', targetMsg); }
        return;
      }
      applyWireChunkToMsg(targetMsg, ev);
      const visible = isEntryVisible(entry);
      if (ev.type === 'done') {
        targetMsg.streaming = false;
        targetMsg.dispatchTaskId = '';
        if (ev.latencyMs) targetMsg.latencyMs = ev.latencyMs;
        if (ev.error) { targetMsg.error = true; targetMsg.errorText = typeof ev.error === 'string' ? ev.error : ''; }
        activeMap.delete(ev.taskId);
        saveVault?.(entry.key, entry.msgs);
        if (visible) { patchOne(targetMsg); onStatusChange?.('done', targetMsg); }
      } else if (visible) { patchOne(targetMsg); onStatusChange?.('chunk', targetMsg); }
    };
    fn.getLiveThreadMsgs = (k) => {
      for (const v of activeMap.values()) if (v.key === k) return v.msgs;
      return null;
    };
    return fn;
  }

  const extrasApi = {
    createRpcBridge, createSessionVault, applyWireChunkToMsg, createDispatchedTaskTracker,
    measurePrismDockReserve, attachDrawerResizeAndDock, detectComposerTrigger,
    replaceComposerTrigger, autoResizeTextarea, createPopoverKeyNav, isOwnedMutationOnly,
    mountComposerPopoverMenu,
  };

  G.__agPrismCustomModelsComposerExtras = extrasApi;
  if (typeof require === 'function') {
    for (const m of ['./custom-models-ui-kit.js', './custom-models-ux-pro.js']) try { Object.assign(extrasApi, require(m)); } catch {}
  }
  if (typeof module === 'object' && module.exports) module.exports = extrasApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
