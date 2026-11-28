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
  const MIN_DRAWER_W = 360;
  const MAX_DRAWER_W = 780;

  function sanitizeMsgForStore(m, maxChars) {
    return {
      role: m.role,
      modelLabel: m.modelLabel,
      effort: m.effort,
      content: String(m.content || '').slice(0, maxChars),
      reasoning: String(m.reasoning || '').slice(0, Math.floor(maxChars / 2)),
      latencyMs: m.latencyMs,
      error: m.error,
      toolEvents: Array.isArray(m.toolEvents)
        ? m.toolEvents.slice(-10).map((e) => ({
            name: e.name, summary: e.summary, relPath: e.relPath, status: e.status,
            addedLines: e.addedLines, removedLines: e.removedLines,
            diffText: e.diffText ? String(e.diffText).slice(0, 3200) : undefined,
            commandPreview: e.commandPreview,
            outputPreview: e.outputPreview ? String(e.outputPreview).slice(0, 500) : undefined,
            undone: e.undone,
          }))
        : [],
    };
  }

  function deriveThreadTitle(msgs) {
    const firstUser = (msgs || []).find((m) => m && m.role === 'user' && String(m.content || '').trim());
    const raw = String(firstUser?.content || (msgs?.[0]?.content) || 'Session').replace(/\s+/g, ' ').trim();
    return raw.length > 44 ? `${raw.slice(0, 43)}…` : raw;
  }

  function createSessionVault(win) {
    const memThreads = new Map();
    let archives = [];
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
      const archRaw = store?.getItem?.(ARCHIVE_STORAGE_KEY);
      if (archRaw) {
        const parsedArch = JSON.parse(archRaw);
        if (Array.isArray(parsedArch)) archives = parsedArch.filter((x) => x && x.id && Array.isArray(x.messages)).slice(0, MAX_HISTORY_ARCHIVES);
      }
    } catch {}

    const serializeVault = (maxThreads, maxMsgs, maxChars) => {
      const serializable = {};
      for (const k of [...memThreads.keys()].slice(-maxThreads)) {
        serializable[k] = (memThreads.get(k) || []).slice(-maxMsgs).map((m) => sanitizeMsgForStore(m, maxChars));
      }
      return JSON.stringify(serializable);
    };

    const persist = () => {
      const store = getStore();
      if (!store) return;
      try { store.setItem(SESSION_STORAGE_KEY, serializeVault(MAX_SAVED_THREADS, 28, 22000)); }
      catch { try { store.setItem(SESSION_STORAGE_KEY, serializeVault(6, 12, 8000)); } catch {} }
      try {
        const slimArch = archives.slice(0, MAX_HISTORY_ARCHIVES).map((a) => ({
          id: a.id, title: a.title, updatedAt: a.updatedAt,
          messages: (a.messages || []).slice(-24).map((m) => sanitizeMsgForStore(m, 16000)),
        }));
        store.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(slimArch));
      } catch {}
    };

    const pushArchiveSnapshot = (msgs) => {
      if (!Array.isArray(msgs) || msgs.length === 0) return '';
      const cleanMsgs = msgs.filter((m) => m && (m.content || m.reasoning || m.toolEvents?.length));
      if (cleanMsgs.length === 0) return '';
      const title = deriveThreadTitle(cleanMsgs);
      const top = archives[0];
      if (top && top.title === title && top.messages.length === cleanMsgs.length) {
        top.messages = cleanMsgs.map((m) => sanitizeMsgForStore(m, 16000));
        top.updatedAt = Date.now();
        return top.id;
      }
      const id = `hist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      archives.unshift({ id, title, updatedAt: Date.now(), messages: cleanMsgs.map((m) => sanitizeMsgForStore(m, 16000)) });
      if (archives.length > MAX_HISTORY_ARCHIVES) archives.length = MAX_HISTORY_ARCHIVES;
      return id;
    };

    return {
      load(threadKey) {
        return memThreads.get(String(threadKey || 'global').trim() || 'global') || [];
      },
      save(threadKey, messages) {
        const key = String(threadKey || 'global').trim() || 'global';
        if (memThreads.has(key)) memThreads.delete(key);
        memThreads.set(key, Array.isArray(messages) ? messages : []);
        while (memThreads.size > MAX_SAVED_THREADS) { const oldest = memThreads.keys().next().value; if (oldest) memThreads.delete(oldest); }
        persist();
      },
      clear(threadKey) {
        memThreads.set(String(threadKey || 'global').trim() || 'global', []);
        persist();
      },
      archiveAndNew(threadKey, currentMessages) {
        const snap = Array.isArray(currentMessages) ? currentMessages.slice() : [];
        const archivedId = pushArchiveSnapshot(snap);
        memThreads.set(String(threadKey || 'global').trim() || 'global', []);
        persist();
        return { archivedId, restoredMessages: snap };
      },
      listHistory() {
        return archives.map((a) => ({ id: a.id, title: a.title, count: a.messages.length, updatedAt: a.updatedAt }));
      },
      loadHistory(archiveId, threadKey, currentMessages) {
        const found = archives.find((a) => a.id === archiveId);
        if (!found) return null;
        if (Array.isArray(currentMessages) && currentMessages.length > 0) pushArchiveSnapshot(currentMessages);
        const cloned = found.messages.map((m) => ({ ...m }));
        memThreads.set(String(threadKey || 'global').trim() || 'global', cloned);
        persist();
        return cloned;
      },
      deleteHistory(archiveId) {
        archives = archives.filter((a) => a.id !== archiveId);
        persist();
        return this.listHistory();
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
    taEl.style.height = 'auto';
    taEl.style.height = `${Math.max(48, Math.min(150, Number(taEl.scrollHeight) || 48))}px`;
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
    } else if (kind === 'workspace') {
      const { explicitWorkspace, resolvedWorkspace, candidateWorkspace, onBindWorkspace } = opts;
      popoverEl.appendChild(mk(doc, 'div', 'ag-cm-pop-grp', copy.wsPrompt || 'Workspace Root'));
      const wsInp = mk(doc, 'input', 'ag-cm-ta');
      wsInp.setAttribute('data-testid', 'prism-cm-ws-input');
      wsInp.placeholder = '/path/to/project';
      wsInp.value = explicitWorkspace || resolvedWorkspace || candidateWorkspace || '';
      wsInp.style.minHeight = '28px'; wsInp.style.padding = '4px 8px';
      wsInp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault?.(); onBindWorkspace?.(wsInp.value.trim()); }
        else if (ev.key === 'Escape') { ev.preventDefault?.(); closePopover?.(); }
      });
      popoverEl.appendChild(wsInp);
      const cands = [...new Set([candidateWorkspace, resolvedWorkspace].filter(Boolean))];
      for (const cPath of cands) {
        const it = mk(doc, 'button', 'ag-cm-pop-item', `📁 ${cPath}`);
        it.type = 'button';
        it.addEventListener('click', () => onBindWorkspace?.(cPath));
        popoverEl.appendChild(it);
      }
      const actRow = mk(doc, 'div', 'ag-cm-diff-acts');
      const saveBtn = mk(doc, 'button', 'ag-cm-btn-ok', copy.wsBindBtn || 'Bind');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', () => onBindWorkspace?.(wsInp.value.trim()));
      actRow.appendChild(saveBtn);
      if (explicitWorkspace) {
        const autoBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.wsAutoBtn || 'Auto');
        autoBtn.type = 'button';
        autoBtn.addEventListener('click', () => onBindWorkspace?.(''));
        actRow.appendChild(autoBtn);
      }
      popoverEl.appendChild(actRow);
      setTimeout(() => { try { wsInp.focus?.(); wsInp.select?.(); } catch {} }, 0);
    } else if (kind === 'history') {
      const { historyList = [], onLoadHistory, onDeleteHistory } = opts;
      popoverEl.appendChild(mk(doc, 'div', 'ag-cm-pop-grp', copy.histBtn || 'History'));
      const listWrap = mk(doc, 'div', '');
      const renderHist = (items) => {
        listWrap.replaceChildren();
        if (!items.length) {
          listWrap.appendChild(mk(doc, 'div', 'ag-cm-empty', copy.histEmpty || 'No archived chats yet'));
          return;
        }
        for (const h of items) {
          const row = mk(doc, 'div', 'ag-cm-pop-item');
          const loadBtn = mk(doc, 'span', 'ag-cm-dd-name', h.title);
          loadBtn.style.cursor = 'pointer';
          row.addEventListener('click', () => onLoadHistory?.(h.id));
          const right = mk(doc, 'span', 'ag-cm-hd-right');
          right.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', `${h.count}`));
          const delBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', '×');
          delBtn.type = 'button';
          delBtn.addEventListener('click', (ev) => {
            ev.stopPropagation?.();
            const next = onDeleteHistory?.(h.id) || [];
            renderHist(next);
          });
          right.appendChild(delBtn);
          row.appendChild(loadBtn);
          row.appendChild(right);
          listWrap.appendChild(row);
        }
      };
      renderHist(historyList);
      popoverEl.appendChild(listWrap);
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

  function isSafeHref(raw) {
    const s = String(raw || '').trim();
    if (!/^(?:https?:\/\/|mailto:)/i.test(s)) return false;
    try {
      const u = new URL(s);
      return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
    } catch { return false; }
  }

  function appendInlineMd(doc, parent, lineText, mk) {
    const src = String(lineText || '');
    const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|(?<!!)\[([^\]\n]{1,160})\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\))/g;
    let last = 0, m;
    const addTxt = (s) => {
      if (!s) return;
      parent.appendChild(typeof doc.createTextNode === 'function' ? doc.createTextNode(s) : mk(doc, 'span', '', s));
    };
    while ((m = re.exec(src)) !== null) {
      if (m.index > last) addTxt(src.slice(last, m.index));
      const tok = m[0];
      if (tok[0] === '`') parent.appendChild(mk(doc, 'code', 'ag-cm-md-code', tok.slice(1, -1)));
      else if (tok[0] === '*') parent.appendChild(mk(doc, 'strong', 'ag-cm-md-b', tok.slice(2, -2)));
      else if (m[2] && m[3] && isSafeHref(m[3])) {
        const a = mk(doc, 'a', 'ag-cm-md-a', m[2]);
        a.setAttribute('href', m[3]); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer');
        parent.appendChild(a);
      } else addTxt(tok);
      last = re.lastIndex;
    }
    if (last < src.length) addTxt(src.slice(last));
  }

  function splitPipeCells(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map((c) => c.trim());
  }

  const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/;

  function renderMarkdownSegment(doc, container, rawSegment, mk) {
    const text = String(rawSegment || '').replace(/\r\n/g, '\n');
    if (!text.trim()) {
      if (text) container.appendChild(mk(doc, 'div', 'ag-cm-text', text));
      return;
    }
    const lines = text.split('\n');
    let paraLines = [], listEl = null, listKind = '';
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

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) { flushPara(); flushList(); continue; }
      if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
        flushPara(); flushList();
        const headers = splitPipeCells(line);
        const aligns = splitPipeCells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'));
        const tblWrap = mk(doc, 'div', 'ag-cm-tbl-wrap'), tbl = mk(doc, 'table', 'ag-cm-tbl');
        const thead = mk(doc, 'thead', ''), trH = mk(doc, 'tr', '');
        headers.forEach((hTxt, ci) => {
          const th = mk(doc, 'th', '');
          if (aligns[ci] && aligns[ci] !== 'left') th.style.textAlign = aligns[ci];
          appendInlineMd(doc, th, hTxt, mk);
          trH.appendChild(th);
        });
        thead.appendChild(trH); tbl.appendChild(thead);
        const tbody = mk(doc, 'tbody', '');
        i += 2;
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          const cells = splitPipeCells(lines[i]), trB = mk(doc, 'tr', '');
          for (let ci = 0; ci < headers.length; ci++) {
            const td = mk(doc, 'td', '');
            if (aligns[ci] && aligns[ci] !== 'left') td.style.textAlign = aligns[ci];
            appendInlineMd(doc, td, cells[ci] || '', mk);
            trB.appendChild(td);
          }
          tbody.appendChild(trB);
          i++;
        }
        i--;
        tbl.appendChild(tbody); tblWrap.appendChild(tbl); container.appendChild(tblWrap);
        continue;
      }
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
          listKind = want; listEl = mk(doc, want, 'ag-cm-md-list'); container.appendChild(listEl);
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

  function renderRichMessageContent(doc, container, rawText, copyStrings, mk, onInsertCode) {
    container.replaceChildren();
    const text = String(rawText || '');
    const fenceRe = /```([a-zA-Z0-9_+.-]*)(?:[ \t]*\r?\n([\s\S]*?)(?:```|$)|[ \t]*$)/g;
    let lastIdx = 0, match;
    while ((match = fenceRe.exec(text)) !== null) {
      if (match.index > lastIdx) renderMarkdownSegment(doc, container, text.slice(lastIdx, match.index), mk);
      const lang = match[1] || 'code', codeBody = match[2] || '';
      const wrap = mk(doc, 'div', 'ag-cm-code-wrap'), hd = mk(doc, 'div', 'ag-cm-code-hd');
      hd.appendChild(mk(doc, 'span', '', lang));
      const btnGrp = mk(doc, 'span', 'ag-cm-hd-right');
      if (typeof onInsertCode === 'function' && codeBody.trim()) {
        const insBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copyStrings.insertCode || 'Insert');
        insBtn.type = 'button';
        insBtn.addEventListener?.('click', () => onInsertCode(codeBody));
        btnGrp.appendChild(insBtn);
      }
      const cpBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copyStrings.copy);
      cpBtn.type = 'button';
      cpBtn.addEventListener?.('click', () => {
        try {
          G.navigator?.clipboard?.writeText?.(codeBody);
          cpBtn.textContent = copyStrings.copied;
          setTimeout(() => { cpBtn.textContent = copyStrings.copy; }, 1400);
        } catch {}
      });
      btnGrp.appendChild(cpBtn);
      hd.appendChild(btnGrp);
      wrap.appendChild(hd);
      wrap.appendChild(mk(doc, 'pre', 'ag-cm-code-pre', codeBody));
      container.appendChild(wrap);
      lastIdx = fenceRe.lastIndex;
      if (match[0].length === 0) break;
    }
    if (lastIdx < text.length || text.length === 0) renderMarkdownSegment(doc, container, text.slice(lastIdx), mk);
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
    renderRichMessageContent,
  };

  G.__agPrismCustomModelsComposerExtras = extrasApi;
  if (typeof module === 'object' && module.exports) module.exports = extrasApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
