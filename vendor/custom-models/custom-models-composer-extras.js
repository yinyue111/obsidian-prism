// Obsidian Prism — Custom Models Composer Extras (Per-Cascade Sessions, Drag Resize, Docked Split, Image Paste & / @ Triggers)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe).
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const SESSION_STORAGE_KEY = 'ag_prism_cm_threads_v2';
  const WIDTH_STORAGE_KEY = 'ag_prism_cm_drawer_w';
  const DOCK_STORAGE_KEY = 'ag_prism_cm_docked';
  const MAX_SAVED_THREADS = 12;
  const MIN_DRAWER_W = 360;
  const MAX_DRAWER_W = 780;

  function createSessionVault(win) {
    const memThreads = new Map();

    try {
      const raw = win?.sessionStorage?.getItem?.(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const [k, arr] of Object.entries(parsed)) {
            if (Array.isArray(arr)) memThreads.set(k, arr);
          }
        }
      }
    } catch {}

    const persist = () => {
      try {
        if (!win?.sessionStorage) return;
        const serializable = {};
        const keys = [...memThreads.keys()].slice(-MAX_SAVED_THREADS);
        for (const k of keys) {
          const msgs = memThreads.get(k) || [];
          serializable[k] = msgs.slice(-30).map((m) => ({
            role: m.role,
            modelLabel: m.modelLabel,
            effort: m.effort,
            content: String(m.content || '').slice(0, 24000),
            reasoning: String(m.reasoning || '').slice(0, 12000),
            latencyMs: m.latencyMs,
            error: m.error,
            toolEvents: Array.isArray(m.toolEvents)
              ? m.toolEvents.slice(-12).map((e) => ({
                  name: e.name,
                  summary: e.summary,
                  relPath: e.relPath,
                  status: e.status,
                  addedLines: e.addedLines,
                  removedLines: e.removedLines,
                  diffText: e.diffText ? String(e.diffText).slice(0, 4000) : undefined,
                  commandPreview: e.commandPreview,
                  outputPreview: e.outputPreview ? String(e.outputPreview).slice(0, 600) : undefined,
                  undone: e.undone,
                }))
              : [],
          }));
        }
        win.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(serializable));
      } catch {}
    };

    return {
      load(threadKey) {
        const key = String(threadKey || 'global').trim() || 'global';
        return memThreads.get(key) || [];
      },
      save(threadKey, messages) {
        const key = String(threadKey || 'global').trim() || 'global';
        if (memThreads.has(key)) memThreads.delete(key);
        memThreads.set(key, Array.isArray(messages) ? messages : []);
        while (memThreads.size > MAX_SAVED_THREADS) {
          const oldest = memThreads.keys().next().value;
          if (oldest) memThreads.delete(oldest);
        }
        persist();
      },
      clear(threadKey) {
        const key = String(threadKey || 'global').trim() || 'global';
        memThreads.set(key, []);
        persist();
      },
    };
  }

  function attachDrawerResizeAndDock(doc, win, drawerEl, mkFn) {
    let widthPx = 480;
    let docked = false;
    try {
      const savedW = Number(win?.localStorage?.getItem?.(WIDTH_STORAGE_KEY));
      if (Number.isFinite(savedW) && savedW >= MIN_DRAWER_W && savedW <= MAX_DRAWER_W) widthPx = savedW;
      docked = win?.localStorage?.getItem?.(DOCK_STORAGE_KEY) === '1';
    } catch {}

    const applyLayout = () => {
      if (!drawerEl) return;
      drawerEl.style.width = `min(${widthPx}px, calc(100vw - 20px))`;
      if (docked) drawerEl.setAttribute('data-dock', '1');
      else drawerEl.removeAttribute('data-dock');
      if (doc?.body?.style) {
        doc.body.style.marginRight = docked && !drawerEl.hidden ? `${widthPx + 8}px` : '';
      }
    };

    const grip = mkFn(doc, 'div', 'ag-cm-resize-grip');
    grip.setAttribute('title', 'Drag to resize');
    let dragging = false;
    let startX = 0;
    let startW = widthPx;

    const onMove = (ev) => {
      if (!dragging) return;
      const clientX = typeof ev.clientX === 'number' ? ev.clientX : 0;
      const delta = startX - clientX;
      widthPx = Math.max(MIN_DRAWER_W, Math.min(MAX_DRAWER_W, Math.round(startW + delta)));
      applyLayout();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      doc.removeEventListener?.('mousemove', onMove);
      doc.removeEventListener?.('mouseup', onUp);
      try { win?.localStorage?.setItem?.(WIDTH_STORAGE_KEY, String(widthPx)); } catch {}
    };
    grip.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      dragging = true;
      startX = typeof ev.clientX === 'number' ? ev.clientX : 0;
      startW = widthPx;
      doc.addEventListener?.('mousemove', onMove);
      doc.addEventListener?.('mouseup', onUp);
    });
    drawerEl.appendChild(grip);
    applyLayout();

    return {
      isDocked: () => docked,
      toggleDocked() {
        docked = !docked;
        try { win?.localStorage?.setItem?.(DOCK_STORAGE_KEY, docked ? '1' : '0'); } catch {}
        applyLayout();
        return docked;
      },
      syncVisibility: applyLayout,
      cleanup() {
        onUp();
        if (doc?.body?.style) doc.body.style.marginRight = '';
      },
    };
  }

  function extractImagesFromFiles(filesList, onReady) {
    if (!filesList || typeof FileReader !== 'function') return false;
    let handled = false;
    for (let i = 0; i < filesList.length; i++) {
      const file = filesList[i];
      if (!file || !/^image\/(?:png|jpeg|webp|gif)$/i.test(file.type || '')) continue;
      if (file.size > 2600000) continue;
      handled = true;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const m = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(dataUrl);
        if (m) {
          onReady({
            name: file.name || 'image.png',
            mimeType: m[1].toLowerCase(),
            dataUrl,
            data: m[2],
          });
        }
      };
      reader.readAsDataURL(file);
    }
    return handled;
  }

  function handlePasteImages(ev, onReady) {
    const items = ev?.clipboardData?.items;
    if (!items) return false;
    const files = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === 'file' && /^image\//i.test(items[i].type || '')) {
        const f = items[i].getAsFile?.();
        if (f) files.push(f);
      }
    }
    if (files.length === 0) return false;
    return extractImagesFromFiles(files, onReady);
  }

  function detectComposerTrigger(taEl) {
    if (!taEl || typeof taEl.value !== 'string') return null;
    const pos = typeof taEl.selectionStart === 'number' ? taEl.selectionStart : taEl.value.length;
    const before = taEl.value.slice(0, pos);
    const slashMatch = /(?:^|\s)\/([a-z0-9_-]{0,40})$/i.exec(before);
    if (slashMatch) {
      const tokenLen = slashMatch[1].length + 1;
      return { kind: 'skill', query: slashMatch[1], start: pos - tokenLen, end: pos };
    }
    const atMatch = /(?:^|\s)@([a-z0-9_./-]{0,80})$/i.exec(before);
    if (atMatch) {
      const tokenLen = atMatch[1].length + 1;
      return { kind: 'file', query: atMatch[1], start: pos - tokenLen, end: pos };
    }
    return null;
  }

  function replaceComposerTrigger(taEl, trigger, replacementText) {
    if (!taEl || !trigger) return;
    const val = String(taEl.value || '');
    const prefix = val.slice(0, trigger.start);
    const suffix = val.slice(trigger.end);
    taEl.value = `${prefix}${replacementText}${suffix}`;
    const nextPos = prefix.length + replacementText.length;
    try { taEl.setSelectionRange?.(nextPos, nextPos); taEl.focus?.(); } catch {}
  }

  function createRpcBridge(win, bindingName = '__agPrismCustomModelsCall') {
    let seq = 1;
    const pending = new Map();
    const streamHandlers = new Map();

    const resolve = (id, res) => {
      const item = pending.get(id);
      if (!item) return;
      pending.delete(id); clearTimeout(item.timer); streamHandlers.delete(id);
      item.resolve(res);
    };
    const onChunk = (id, chunk) => {
      const fn = streamHandlers.get(id);
      if (typeof fn === 'function') { try { fn(chunk); } catch {} }
    };
    const call = (action, payload = {}, opts = {}) =>
      new Promise((resolvePromise) => {
        const fn = win[bindingName] || G[bindingName];
        if (typeof fn !== 'function') return resolvePromise({ ok: false, error: 'Custom Models daemon binding offline' });
        const id = seq++;
        const timeoutMs = opts.timeoutMs || (action === 'chat-stream' ? 600000 : 30000);
        if (typeof opts.onChunk === 'function') streamHandlers.set(id, opts.onChunk);
        const timer = setTimeout(() => {
          pending.delete(id); streamHandlers.delete(id);
          resolvePromise({ ok: false, error: 'RPC request timed out' });
        }, timeoutMs);
        pending.set(id, { resolve: resolvePromise, timer });
        try { fn(JSON.stringify({ id, action, payload })); }
        catch (err) {
          clearTimeout(timer); pending.delete(id); streamHandlers.delete(id);
          resolvePromise({ ok: false, error: String(err && err.message ? err.message : err) });
        }
      });
    const dispose = () => {
      for (const item of pending.values()) { clearTimeout(item.timer); item.resolve({ ok: false, error: 'disposed' }); }
      pending.clear(); streamHandlers.clear();
    };
    win.__agPrismCustomModelsResolve = G.__agPrismCustomModelsResolve = resolve;
    win.__agPrismCustomModelsOnChunk = G.__agPrismCustomModelsOnChunk = onChunk;
    return { call, resolve, onChunk, dispose, isOnline: () => typeof (win[bindingName] || G[bindingName]) === 'function' };
  }

  function createDispatchedTaskTracker({ getMessages, openDrawer, renderAll, patchOne, saveVault }) {
    const activeMap = new Map();
    return function onDispatchedTaskEvent(ev) {
      if (!ev || !ev.taskId) return;
      const msgs = getMessages();
      if (ev.type === 'start') {
        if (ev.autoOpen !== false) openDrawer();
        msgs.push({ role: 'user', content: ev.promptPreview || `[Dispatched] ${ev.title || ''}` });
        const assistantMsg = {
          role: 'assistant',
          modelLabel: `${ev.modelLabel || 'Worker'} · 派单`,
          effort: ev.effort || 'high',
          content: '',
          reasoning: '',
          toolEvents: [],
          streaming: true,
        };
        msgs.push(assistantMsg);
        activeMap.set(ev.taskId, assistantMsg);
        renderAll();
        return;
      }
      const targetMsg = activeMap.get(ev.taskId);
      if (!targetMsg) return;
      if (typeof ev.content === 'string') targetMsg.content = ev.content;
      if (typeof ev.reasoning === 'string') targetMsg.reasoning = ev.reasoning;
      if (Array.isArray(ev.toolEvents)) targetMsg.toolEvents = ev.toolEvents;
      if (ev.type === 'done') {
        targetMsg.streaming = false;
        if (ev.latencyMs) targetMsg.latencyMs = ev.latencyMs;
        if (ev.error) targetMsg.error = true;
        activeMap.delete(ev.taskId);
        patchOne(targetMsg);
        saveVault();
      } else {
        patchOne(targetMsg);
      }
    };
  }

  const extrasApi = {
    createRpcBridge,
    createSessionVault,
    createDispatchedTaskTracker,
    attachDrawerResizeAndDock,
    extractImagesFromFiles,
    handlePasteImages,
    detectComposerTrigger,
    replaceComposerTrigger,
  };

  G.__agPrismCustomModelsComposerExtras = extrasApi;
  if (typeof module === 'object' && module.exports) module.exports = extrasApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
