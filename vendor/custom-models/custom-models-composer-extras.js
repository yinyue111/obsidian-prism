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
    const getStore = () => {
      try { if (win?.localStorage) return win.localStorage; } catch {}
      try { if (win?.sessionStorage) return win.sessionStorage; } catch {}
      return null;
    };

    try {
      const store = getStore();
      const legacyRaw = win?.sessionStorage?.getItem?.(SESSION_STORAGE_KEY);
      const raw = store?.getItem?.(SESSION_STORAGE_KEY) || legacyRaw;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const [k, arr] of Object.entries(parsed)) {
            if (Array.isArray(arr)) memThreads.set(k, arr);
          }
        }
        if (legacyRaw && store && store !== win?.sessionStorage) {
          try { store.setItem(SESSION_STORAGE_KEY, raw); win.sessionStorage.removeItem(SESSION_STORAGE_KEY); } catch {}
        }
      }
    } catch {}

    const serializeVault = (maxThreads, maxMsgs, maxChars) => {
      const serializable = {};
      const keys = [...memThreads.keys()].slice(-maxThreads);
      for (const k of keys) {
        const msgs = memThreads.get(k) || [];
        serializable[k] = msgs.slice(-maxMsgs).map((m) => ({
          role: m.role,
          modelLabel: m.modelLabel,
          effort: m.effort,
          content: String(m.content || '').slice(0, maxChars),
          reasoning: String(m.reasoning || '').slice(0, Math.floor(maxChars / 2)),
          latencyMs: m.latencyMs,
          error: m.error,
          toolEvents: Array.isArray(m.toolEvents)
            ? m.toolEvents.slice(-10).map((e) => ({
                name: e.name,
                summary: e.summary,
                relPath: e.relPath,
                status: e.status,
                addedLines: e.addedLines,
                removedLines: e.removedLines,
                diffText: e.diffText ? String(e.diffText).slice(0, 3200) : undefined,
                commandPreview: e.commandPreview,
                outputPreview: e.outputPreview ? String(e.outputPreview).slice(0, 500) : undefined,
                undone: e.undone,
              }))
            : [],
        }));
      }
      return JSON.stringify(serializable);
    };

    const persist = () => {
      const store = getStore();
      if (!store) return;
      try {
        store.setItem(SESSION_STORAGE_KEY, serializeVault(MAX_SAVED_THREADS, 28, 22000));
      } catch {
        try { store.setItem(SESSION_STORAGE_KEY, serializeVault(6, 12, 8000)); } catch {}
      }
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

  function autoResizeTextarea(taEl) {
    if (!taEl || !taEl.style) return;
    taEl.style.height = 'auto';
    const sh = Number(taEl.scrollHeight) || 48;
    taEl.style.height = `${Math.max(48, Math.min(150, sh))}px`;
  }

  function createPopoverKeyNav(getPopoverEl) {
    let kbIdx = -1;
    const getItems = () => {
      const pop = getPopoverEl();
      if (!pop || pop.hidden || typeof pop.querySelectorAll !== 'function') return [];
      return Array.from(pop.querySelectorAll('.ag-cm-pop-item'));
    };
    const paint = (items) => {
      for (let i = 0; i < items.length; i++) {
        if (i === kbIdx) {
          items[i].setAttribute?.('data-kb', '1');
          try { items[i].scrollIntoView?.({ block: 'nearest' }); } catch {}
        } else {
          items[i].removeAttribute?.('data-kb');
        }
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
        if (ev.key === 'ArrowDown') {
          ev.preventDefault?.();
          kbIdx = kbIdx < items.length - 1 ? kbIdx + 1 : 0;
          paint(items);
          return true;
        }
        if (ev.key === 'ArrowUp') {
          ev.preventDefault?.();
          kbIdx = kbIdx > 0 ? kbIdx - 1 : items.length - 1;
          paint(items);
          return true;
        }
        if ((ev.key === 'Enter' || ev.key === 'Tab') && !ev.shiftKey && !ev.isComposing) {
          const target = items[kbIdx >= 0 ? kbIdx : 0];
          if (target) {
            ev.preventDefault?.();
            target.click?.();
            return true;
          }
        }
        if (ev.key === 'Escape') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          onClose?.();
          return true;
        }
        return false;
      },
    };
  }

  function isOwnedMutationOnly(records) {
    if (!Array.isArray(records) || records.length === 0) return false;
    for (let i = 0; i < records.length; i++) {
      const t = records[i]?.target;
      const el = t?.nodeType === 1 ? t : t?.parentElement;
      if (!el || typeof el.closest !== 'function' || !el.closest('[data-ag-prism-cm-owned="1"]')) {
        return false;
      }
    }
    return true;
  }

  function mountComposerPopoverMenu(opts) {
    const { doc, popoverEl, kind, mk, createBrandSvg, copy, popKeyNav, closePopover } = opts;
    if (kind === 'model') {
      const { enabled, active, onSelectModel, onOpenManager } = opts;
      const listWrap = mk(doc, 'div', '');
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
          listWrap.appendChild(mk(doc, 'div', 'ag-cm-pop-grp', gName));
          for (const m of list) {
            const it = mk(doc, 'button', 'ag-cm-pop-item');
            it.type = 'button';
            if (active && active.id === m.id) it.setAttribute('data-active', '1');
            const left = mk(doc, 'span', 'ag-cm-hd-left');
            left.appendChild(createBrandSvg(doc, m.brand || 'custom', 14));
            left.appendChild(mk(doc, 'span', 'ag-cm-dd-name', m.displayName));
            it.appendChild(left);
            it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', m.reasoningEffort || 'high'));
            it.addEventListener('click', () => onSelectModel(m));
            listWrap.appendChild(it);
          }
        }
      };
      if (enabled.length >= 7) {
        const fltInp = mk(doc, 'input', 'ag-cm-ta');
        fltInp.placeholder = copy.modelFilterPh || 'Filter models...';
        fltInp.style.minHeight = '26px'; fltInp.style.padding = '3px 8px';
        fltInp.addEventListener('input', () => { renderRows(fltInp.value.trim().toLowerCase()); popKeyNav?.reset?.(true); });
        fltInp.addEventListener('keydown', (ev) => popKeyNav?.handleKeyDown?.(ev, closePopover));
        popoverEl.appendChild(fltInp);
        setTimeout(() => { try { fltInp.focus?.(); } catch {} }, 0);
      }
      renderRows('');
      popoverEl.appendChild(listWrap);
      const mgrRow = mk(doc, 'button', 'ag-cm-pop-item', copy.addPrompt);
      mgrRow.type = 'button';
      mgrRow.addEventListener('click', onOpenManager);
      popoverEl.appendChild(mgrRow);
    } else if (kind === 'effort') {
      const { effortKeys, currentEffort, onSelectEffort } = opts;
      for (const key of effortKeys) {
        const it = mk(doc, 'button', 'ag-cm-pop-item');
        it.type = 'button';
        if (currentEffort === key) it.setAttribute('data-active', '1');
        it.appendChild(mk(doc, 'span', '', copy.effLabels[key] || key));
        it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', copy.effDescs[key] || ''));
        it.addEventListener('click', () => onSelectEffort(key));
        popoverEl.appendChild(it);
      }
    } else if (kind === 'skill') {
      const { availableSkills, getPinnedSkills, onToggleSkill } = opts;
      const searchInp = mk(doc, 'input', 'ag-cm-ta');
      searchInp.placeholder = copy.skillSearchPh;
      searchInp.style.minHeight = '28px'; searchInp.style.padding = '4px 8px';
      const listWrap = mk(doc, 'div', '');
      const renderSkills = () => {
        listWrap.replaceChildren();
        const pinned = getPinnedSkills();
        const q = String(searchInp.value || '').trim().toLowerCase();
        for (const s of availableSkills) {
          if (q && !s.name.toLowerCase().includes(q) && !s.description.toLowerCase().includes(q)) continue;
          const it = mk(doc, 'button', 'ag-cm-pop-item');
          it.type = 'button';
          const isPinned = pinned.includes(s.name);
          if (isPinned) it.setAttribute('data-active', '1');
          it.appendChild(mk(doc, 'span', 'ag-cm-dd-name', `${isPinned ? '✓ ' : ''}${s.name}`));
          it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', s.source));
          it.title = s.description;
          it.addEventListener('click', () => onToggleSkill(s.name, isPinned));
          listWrap.appendChild(it);
        }
        popKeyNav?.reset?.(true);
      };
      searchInp.addEventListener('input', renderSkills);
      searchInp.addEventListener('keydown', (ev) => popKeyNav?.handleKeyDown?.(ev, closePopover));
      popoverEl.appendChild(searchInp);
      popoverEl.appendChild(listWrap);
      renderSkills();
      setTimeout(() => { try { searchInp.focus?.(); } catch {} }, 0);
    }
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

  function appendInlineMd(doc, parent, lineText, mk) {
    const src = String(lineText || '');
    const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    let last = 0;
    let m;
    const addTxt = (s) => {
      if (!s) return;
      parent.appendChild(typeof doc.createTextNode === 'function' ? doc.createTextNode(s) : mk(doc, 'span', '', s));
    };
    while ((m = re.exec(src)) !== null) {
      if (m.index > last) addTxt(src.slice(last, m.index));
      const tok = m[0];
      if (tok[0] === '`') parent.appendChild(mk(doc, 'code', 'ag-cm-md-code', tok.slice(1, -1)));
      else parent.appendChild(mk(doc, 'strong', 'ag-cm-md-b', tok.slice(2, -2)));
      last = re.lastIndex;
    }
    if (last < src.length) addTxt(src.slice(last));
  }

  function renderMarkdownSegment(doc, container, rawSegment, mk) {
    const text = String(rawSegment || '').replace(/\r\n/g, '\n');
    if (!text.trim()) {
      if (text) container.appendChild(mk(doc, 'div', 'ag-cm-text', text));
      return;
    }
    const lines = text.split('\n');
    let paraLines = [];
    let listEl = null;
    let listKind = '';
    const flushPara = () => {
      if (!paraLines.length) return;
      const p = mk(doc, 'p', 'ag-cm-md-p');
      for (let i = 0; i < paraLines.length; i++) {
        if (i > 0) p.appendChild(mk(doc, 'br', ''));
        appendInlineMd(doc, p, paraLines[i], mk);
      }
      container.appendChild(p);
      paraLines = [];
    };
    const flushList = () => { listEl = null; listKind = ''; };

    for (const line of lines) {
      if (!line.trim()) { flushPara(); flushList(); continue; }
      const hm = line.match(/^(#{1,4})\s+(.+)$/);
      if (hm) {
        flushPara(); flushList();
        const h = mk(doc, 'div', 'ag-cm-md-h');
        h.setAttribute('data-lv', String(hm[1].length));
        appendInlineMd(doc, h, hm[2], mk);
        container.appendChild(h);
        continue;
      }
      if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
        flushPara(); flushList();
        container.appendChild(mk(doc, 'hr', 'ag-cm-md-hr'));
        continue;
      }
      const ulm = line.match(/^\s*[-*+]\s+(.+)$/);
      const olm = !ulm && line.match(/^\s*\d+\.\s+(.+)$/);
      if (ulm || olm) {
        flushPara();
        const want = ulm ? 'ul' : 'ol';
        if (listKind !== want || !listEl) {
          listKind = want;
          listEl = mk(doc, want, 'ag-cm-md-list');
          container.appendChild(listEl);
        }
        const li = mk(doc, 'li', '');
        appendInlineMd(doc, li, (ulm || olm)[1], mk);
        listEl.appendChild(li);
        continue;
      }
      const qm = line.match(/^\s*>\s?(.*)$/);
      if (qm) {
        flushPara(); flushList();
        const bq = mk(doc, 'blockquote', 'ag-cm-md-quote');
        appendInlineMd(doc, bq, qm[1], mk);
        container.appendChild(bq);
        continue;
      }
      flushList();
      paraLines.push(line);
    }
    flushPara();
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
    autoResizeTextarea,
    createPopoverKeyNav,
    isOwnedMutationOnly,
    mountComposerPopoverMenu,
    renderMarkdownSegment,
  };

  G.__agPrismCustomModelsComposerExtras = extrasApi;
  if (typeof module === 'object' && module.exports) module.exports = extrasApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
