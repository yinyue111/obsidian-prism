// Obsidian Prism — Channel 17 Custom Models Client (Incremental Streaming, Resizable/Docked Split, Multimodal & / @ Mentions)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe).
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const BINDING_NAME = '__agPrismCustomModelsCall';
  const CTX_LIMIT_STEPS = [8, 16, 4, 0];
  const EFFORT_KEYS = ['off', 'low', 'medium', 'high', 'xhigh', 'max'];

  function createCustomModelsController(ctx = {}) {
    const win = ctx.window || G;
    const doc = ctx.document || win.document;
    const cb = win.__agPrismCustomModelsContextBridge || G.__agPrismCustomModelsContextBridge;
    const ex = win.__agPrismCustomModelsComposerExtras || G.__agPrismCustomModelsComposerExtras || null;
    if (!doc || !cb || !cb.ui || !ex?.createRpcBridge) return null;
    const { STYLE_ID, CLIENT_CSS, fmt, getCopy, mk, createBrandSvg, upsertMessageCard } = cb.ui;

    const bridge = ex.createRpcBridge(win, BINDING_NAME);
    win.__agPrismCustomModelsBridge = G.__agPrismCustomModelsBridge = bridge;
    const sessionVault = ex?.createSessionVault ? ex.createSessionVault(win) : null;

    let destroyed = false, activeThreadKey = 'global', activeStreamId = '', hostSyncLimitIdx = 0;
    let state = { activeModelId: '', providers: [], models: [], presets: [], protocols: [] };
    let messages = sessionVault ? sessionVault.load('global') : [];
    let useAgyPrompt = true, writeMode = 'confirm', currentEffort = 'high', explicitWorkspace = '', resolvedWorkspace = '', lastProbedCascadeId = '';
    let availableSkills = [], pinnedSkills = [], pendingImages = [], liveSelection = '', attachedQuote = '', openPopoverKind = '', activeTrigger = null;

    let drawerEl = null, dockCtl = null, dockBtnEl = null, histBtnEl = null, drawerBodyEl = null, drawerTaEl = null, drawerSendBtn = null;
    let wsBtnEl = null, agyChipEl = null, ctxChipEl = null, skillBtnEl = null, quoteChipEl = null, imgBarEl = null;
    let pinnedSkillsWrap = null, modelPillBtn = null, effortPillBtn = null, modePillBtn = null, popoverEl = null;
    let observer = null, syncScheduled = false, lastDomSyncAt = 0, undoArchiveSnap = null, undoArchiveTimer = 0;
    const popKeyNav = ex.createPopoverKeyNav ? ex.createPopoverKeyNav(() => popoverEl) : null;

    function ensureStyle() {
      if (!doc.head) return;
      let st = doc.getElementById ? doc.getElementById(STYLE_ID) : null;
      if (!st) { st = doc.createElement('style'); st.id = STYLE_ID; st.textContent = CLIENT_CSS; doc.head.appendChild(st); }
    }

    const getEnabledModels = () => (state.models || []).filter((m) => m && m.enabled !== false);
    const getActiveModel = () => { const en = getEnabledModels(); return en.find((m) => m.id === state.activeModelId) || en[0] || null; };
    const isScrolledNearBottom = () => !drawerBodyEl || drawerBodyEl.scrollHeight - drawerBodyEl.scrollTop - (drawerBodyEl.clientHeight || 400) < 68;
    const openManagerModal = (editId) => { closePopover(); (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.openModal?.({ state, editId: editId || '' }); };
    const getHostMetaFast = () => cb.probeHostConversationMeta ? cb.probeHostConversationMeta(doc, win) : { cascadeId: '', candidateWorkspace: '', windowTitle: String(doc?.title || ''), turnCount: 0 };

    function getHostSnapshotForSend() {
      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx] || 0;
      if (limit <= 0) { const m = getHostMetaFast(); return { cascadeId: m.cascadeId, candidateWorkspace: m.candidateWorkspace, windowTitle: m.windowTitle, turns: [] }; }
      return cb.extractMainConversationSnapshot(doc, win, limit);
    }

    function syncThreadForCascade(cascadeId) {
      if (!sessionVault || activeStreamId) return;
      const nextKey = cascadeId || 'global';
      if (nextKey === activeThreadKey) return;
      sessionVault.save(activeThreadKey, messages);
      activeThreadKey = nextKey;
      messages = sessionVault.load(activeThreadKey);
      renderAllMessages();
    }

    async function refreshEnvAndWorkspace(force = false) {
      const meta = getHostMetaFast();
      syncThreadForCascade(meta.cascadeId);
      if (!bridge.isOnline()) return;
      if (!force && resolvedWorkspace && meta.cascadeId === lastProbedCascadeId && availableSkills.length > 0 && !explicitWorkspace) return;
      lastProbedCascadeId = meta.cascadeId;
      const res = await bridge.call('list-skills', { explicitWorkspace, candidateWorkspace: meta.candidateWorkspace, cascadeId: meta.cascadeId, windowTitle: meta.windowTitle });
      if (res && res.ok) {
        if (res.workspaceRoot) resolvedWorkspace = res.workspaceRoot;
        if (Array.isArray(res.skills)) availableSkills = res.skills;
      }
      syncComposerControls();
    }

    let fileTrigTimer = 0;
    function closePopover() {
      if (fileTrigTimer) { clearTimeout(fileTrigTimer); fileTrigTimer = 0; }
      openPopoverKind = '';
      activeTrigger = null;
      if (popoverEl) popoverEl.hidden = true;
    }

    // Ultra-fast O(1) pill update (<0.2ms) for instant model/effort switching!
    function syncActiveModelPillsOnly() {
      const copy = getCopy(doc);
      const active = getActiveModel();
      if (modelPillBtn) {
        const sig = `${active?.id || ''}:${active?.displayName || ''}:${active?.brand || ''}`;
        if (modelPillBtn.getAttribute('data-cm-sig') !== sig) {
          modelPillBtn.setAttribute('data-cm-sig', sig);
          modelPillBtn.replaceChildren();
          modelPillBtn.appendChild(createBrandSvg(doc, active?.brand || 'custom', 13));
          modelPillBtn.appendChild(mk(doc, 'span', 'ag-cm-pill-txt', active ? active.displayName : copy.noModels));
          modelPillBtn.appendChild(mk(doc, 'span', '', '▾'));
        }
      }
      if (effortPillBtn) effortPillBtn.textContent = `${copy.effLabels[currentEffort] || currentEffort} ▾`;
      syncPillUI();
    }

    async function openTriggerAutocomplete(trigger) {
      if (!popoverEl || !trigger) return;
      activeTrigger = trigger;
      openPopoverKind = `trigger-${trigger.kind}`;
      popoverEl.replaceChildren();

      if (trigger.kind === 'skill') {
        const q = trigger.query.toLowerCase();
        const matches = availableSkills.filter((s) => !q || s.name.toLowerCase().includes(q)).slice(0, 12);
        if (matches.length === 0) return closePopover();
        for (const s of matches) {
          const it = mk(doc, 'button', 'ag-cm-pop-item');
          it.type = 'button';
          it.appendChild(mk(doc, 'span', 'ag-cm-dd-name', `/${s.name}`));
          it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', s.source));
          it.addEventListener('click', () => {
            if (!pinnedSkills.includes(s.name) && pinnedSkills.length < 3) pinnedSkills = [...pinnedSkills, s.name];
            ex?.replaceComposerTrigger?.(drawerTaEl, trigger, '');
            closePopover();
            syncComposerControls();
          });
          popoverEl.appendChild(it);
        }
        popoverEl.hidden = false;
        popKeyNav?.reset?.(true);
      } else if (trigger.kind === 'file') {
        if (fileTrigTimer) clearTimeout(fileTrigTimer);
        const runFileLookup = async () => {
          fileTrigTimer = 0;
          if (activeTrigger !== trigger) return;
          const meta = getHostMetaFast();
          const res = await bridge.call('quick-files', {
            explicitWorkspace: explicitWorkspace || resolvedWorkspace,
            candidateWorkspace: meta.candidateWorkspace,
            cascadeId: meta.cascadeId,
            windowTitle: meta.windowTitle,
            query: trigger.query,
          });
          const files = res?.files || [];
          if (files.length === 0 || activeTrigger !== trigger) return closePopover();
          popoverEl.replaceChildren();
          for (const rel of files.slice(0, 14)) {
            const it = mk(doc, 'button', 'ag-cm-pop-item', `@${rel}`);
            it.type = 'button';
            it.addEventListener('click', () => {
              ex?.replaceComposerTrigger?.(drawerTaEl, trigger, `\`${rel}\` `);
              closePopover();
            });
            popoverEl.appendChild(it);
          }
          popoverEl.hidden = false;
          popKeyNav?.reset?.(true);
        };
        if (trigger.query) fileTrigTimer = setTimeout(() => { void runFileLookup(); }, 90);
        else await runFileLookup();
      }
    }

    function openPopover(kind) {
      if (!popoverEl) return;
      if (openPopoverKind === kind && !popoverEl.hidden) return closePopover();
      openPopoverKind = kind;
      activeTrigger = null;
      popoverEl.replaceChildren();
      ex.mountComposerPopoverMenu?.({
        doc, popoverEl, kind, mk, createBrandSvg, copy: getCopy(doc), popKeyNav, closePopover,
        enabled: getEnabledModels(), active: getActiveModel(),
        effortKeys: EFFORT_KEYS, currentEffort,
        availableSkills, getPinnedSkills: () => pinnedSkills,
        explicitWorkspace, resolvedWorkspace,
        candidateWorkspace: kind === 'workspace' ? getHostMetaFast().candidateWorkspace : '',
        historyList: kind === 'history' ? (sessionVault?.listHistory?.() || []) : [],
        onBindWorkspace: (nextPath) => {
          explicitWorkspace = String(nextPath || '').trim();
          if (!explicitWorkspace) resolvedWorkspace = '';
          closePopover(); void refreshEnvAndWorkspace(true);
        },
        onLoadHistory: (archiveId) => {
          if (activeStreamId) return;
          const loaded = sessionVault?.loadHistory?.(archiveId, activeThreadKey, messages);
          if (loaded) { undoArchiveSnap = null; messages = loaded; renderAllMessages(); }
          closePopover();
        },
        onDeleteHistory: (archiveId) => sessionVault?.deleteHistory?.(archiveId) || [],
        onSelectModel: (m) => {
          state.activeModelId = m.id; currentEffort = m.reasoningEffort || 'high';
          closePopover(); syncActiveModelPillsOnly();
          void bridge.call('select-active', { id: m.id });
          try { drawerTaEl?.focus?.(); } catch {}
        },
        onOpenManager: () => { closePopover(); openManagerModal(state.activeModelId); },
        onSelectEffort: (key) => {
          currentEffort = key;
          const active = getActiveModel();
          if (active && active.reasoningEffort !== key) { active.reasoningEffort = key; void bridge.call('update-provider-model', { id: active.id, reasoningEffort: key }); }
          closePopover(); syncActiveModelPillsOnly();
          try { drawerTaEl?.focus?.(); } catch {}
        },
        onToggleSkill: (name, isPinned) => {
          if (isPinned) pinnedSkills = pinnedSkills.filter((x) => x !== name);
          else if (pinnedSkills.length < 3) pinnedSkills = [...pinnedSkills, name];
          closePopover(); syncComposerControls();
        },
      });
      popoverEl.hidden = false;
      popKeyNav?.reset?.(false);
    }

    function syncComposerControls() {
      if (!drawerEl) return;
      const copy = getCopy(doc), limit = CTX_LIMIT_STEPS[hostSyncLimitIdx], meta = limit > 0 ? getHostMetaFast() : { turnCount: 0 };
      if (wsBtnEl) {
        const activeWs = explicitWorkspace || resolvedWorkspace;
        const shortWs = activeWs ? activeWs.replace(/\\/g, '/').split('/').filter(Boolean).pop() || activeWs : '';
        wsBtnEl.textContent = shortWs ? `📁 ${shortWs}` : copy.wsUnset; wsBtnEl.title = activeWs || copy.wsUnset;
      }
      if (agyChipEl) { agyChipEl.textContent = useAgyPrompt ? fmt(copy.agyOn, [availableSkills.length]) : copy.agyOff; agyChipEl.setAttribute('data-on', useAgyPrompt ? '1' : '0'); }
      if (dockBtnEl && dockCtl) dockBtnEl.setAttribute('data-on', dockCtl.isDocked() ? '1' : '0');
      if (ctxChipEl) { ctxChipEl.textContent = limit > 0 ? fmt(copy.ctxOn, [limit, Math.min(limit, meta.turnCount)]) : copy.ctxOff; ctxChipEl.setAttribute('data-on', limit > 0 ? '1' : '0'); }
      if (quoteChipEl) {
        if (attachedQuote) { quoteChipEl.hidden = false; quoteChipEl.setAttribute('data-on', '1'); quoteChipEl.textContent = fmt(copy.quotedTag, [attachedQuote.length]); }
        else if (liveSelection) { quoteChipEl.hidden = false; quoteChipEl.setAttribute('data-on', '0'); quoteChipEl.textContent = fmt(copy.quoteSel, [liveSelection.length]); }
        else quoteChipEl.hidden = true;
      }
      if (pinnedSkillsWrap) {
        pinnedSkillsWrap.replaceChildren();
        for (const sName of pinnedSkills) {
          const c = mk(doc, 'button', 'ag-cm-chip', `/${sName} ×`);
          c.type = 'button'; c.setAttribute('data-on', '1');
          c.addEventListener('click', () => { pinnedSkills = pinnedSkills.filter((x) => x !== sName); syncComposerControls(); });
          pinnedSkillsWrap.appendChild(c);
        }
      }
      if (imgBarEl) {
        imgBarEl.replaceChildren(); imgBarEl.hidden = pendingImages.length === 0;
        pendingImages.forEach((im, idx) => {
          const chip = mk(doc, 'span', 'ag-cm-img-chip'), thumb = mk(doc, 'img', 'ag-cm-img-thumb');
          thumb.src = im.dataUrl; chip.appendChild(thumb); chip.appendChild(mk(doc, 'span', '', '×'));
          chip.addEventListener('click', () => { pendingImages.splice(idx, 1); syncComposerControls(); });
          imgBarEl.appendChild(chip);
        });
      }
      syncActiveModelPillsOnly();
      if (modePillBtn) { modePillBtn.textContent = writeMode === 'auto' ? `⚡ ${copy.modeAuto}` : `🛡 ${copy.modeConfirm}`; modePillBtn.setAttribute('data-on', writeMode === 'auto' ? '1' : '0'); }
    }

    const cachedCardCallbacks = {
      onApprove: (ev, approved) => { void bridge.call('approve-tool', { approvalId: ev.approvalId, approved }); },
      onUndo: async (ev, ownerMsg) => {
        const r = await bridge.call('undo-edit', { undoId: ev.undoId });
        if (r && r.ok) {
          ev.undone = true;
          if (ownerMsg) { ownerMsg.__toolsVer = (ownerMsg.__toolsVer || 0) + 1; patchMessageInPlace(ownerMsg); }
          else renderAllMessages();
          sessionVault?.save(activeThreadKey, messages);
        }
      },
      onRelay: (txt, autoSubmit) => { cb.injectIntoHostComposer(doc, win, txt, Boolean(autoSubmit)); },
      onEditUser: (uMsg) => {
        if (activeStreamId) return;
        const idx = messages.indexOf(uMsg);
        if (idx < 0) return;
        messages.splice(idx);
        if (drawerTaEl) { drawerTaEl.value = uMsg.content === '(Attached image)' ? '' : uMsg.content || ''; ex?.autoResizeTextarea?.(drawerTaEl); }
        if (Array.isArray(uMsg.images)) pendingImages.push(...uMsg.images.slice(0, Math.max(0, 4 - pendingImages.length)));
        sessionVault?.save(activeThreadKey, messages);
        renderAllMessages(); syncComposerControls();
        try { drawerTaEl?.focus?.(); } catch {}
      },
      onInsertCode: (codeTxt) => {
        if (!drawerTaEl) return;
        drawerTaEl.value = `${drawerTaEl.value ? `${drawerTaEl.value}\n\n` : ''}\`\`\`\n${String(codeTxt || '').trim()}\n\`\`\``;
        ex?.autoResizeTextarea?.(drawerTaEl);
        try { drawerTaEl.focus?.(); } catch {}
      },
      onRetry: (failedMsg) => {
        if (activeStreamId) return;
        const idx = messages.indexOf(failedMsg);
        if (idx <= 0) return;
        const prevUser = messages[idx - 1];
        if (!prevUser || prevUser.role !== 'user') return;
        messages.splice(idx - 1, 2);
        if (drawerTaEl) drawerTaEl.value = prevUser.content === '(Attached image)' ? '' : prevUser.content || '';
        if (Array.isArray(prevUser.images)) pendingImages.push(...prevUser.images.slice(0, Math.max(0, 4 - pendingImages.length)));
        renderAllMessages();
        void submitPrompt();
      },
    };

    function renderAllMessages() {
      if (!drawerBodyEl) return;
      const copy = getCopy(doc);
      drawerBodyEl.replaceChildren();
      if (messages.length === 0) {
        if (undoArchiveSnap?.length) {
          const uBar = mk(doc, 'div', 'ag-cm-undo-bar');
          uBar.appendChild(mk(doc, 'span', '', copy.archivedToast || 'Archived'));
          const uBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copy.undoChat || 'Undo');
          uBtn.type = 'button';
          uBtn.addEventListener('click', () => {
            if (!undoArchiveSnap) return;
            messages = undoArchiveSnap; undoArchiveSnap = null;
            if (undoArchiveTimer) { clearTimeout(undoArchiveTimer); undoArchiveTimer = 0; }
            sessionVault?.save(activeThreadKey, messages);
            renderAllMessages();
          });
          uBar.appendChild(uBtn);
          drawerBodyEl.appendChild(uBar);
        }
        drawerBodyEl.appendChild(mk(doc, 'div', 'ag-cm-empty', copy.emptyHint));
        return;
      }
      for (const msg of messages) {
        const card = upsertMessageCard(doc, null, msg, copy, cachedCardCallbacks);
        msg.__domCard = card;
        drawerBodyEl.appendChild(card);
      }
      drawerBodyEl.scrollTop = drawerBodyEl.scrollHeight;
    }

    const pendingPatchMsgs = new Set();
    let patchRaf = 0;
    function flushPatchNow(msg) {
      if (!drawerBodyEl || !msg) return;
      const stickBottom = isScrolledNearBottom();
      const copy = getCopy(doc);
      if (msg.__domCard && msg.__domCard.parentElement === drawerBodyEl) {
        upsertMessageCard(doc, msg.__domCard, msg, copy, cachedCardCallbacks);
      } else {
        renderAllMessages();
        return;
      }
      if (stickBottom) drawerBodyEl.scrollTop = drawerBodyEl.scrollHeight;
    }
    function patchMessageInPlace(msg) {
      if (!drawerBodyEl || !msg) return;
      if (!msg.streaming || typeof win.requestAnimationFrame !== 'function') {
        pendingPatchMsgs.delete(msg);
        flushPatchNow(msg);
        return;
      }
      pendingPatchMsgs.add(msg);
      if (patchRaf) return;
      patchRaf = win.requestAnimationFrame(() => {
        patchRaf = 0;
        if (destroyed) { pendingPatchMsgs.clear(); return; }
        for (const m of [...pendingPatchMsgs]) { pendingPatchMsgs.delete(m); flushPatchNow(m); }
      });
    }

    function ensureDrawer() {
      if (drawerEl && drawerEl.parentElement) return drawerEl;
      const copy = getCopy(doc);
      drawerEl = mk(doc, 'aside', 'ag-cm-drawer');
      drawerEl.id = 'ag-prism-custom-models-drawer';
      drawerEl.setAttribute('data-testid', 'prism-custom-models-drawer');
      drawerEl.hidden = true;

      if (ex?.attachDrawerResizeAndDock) dockCtl = ex.attachDrawerResizeAndDock(doc, win, drawerEl, mk);

      const hd = mk(doc, 'div', 'ag-cm-dr-hd');
      const hdLeft = mk(doc, 'div', 'ag-cm-hd-left');
      wsBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.wsUnset);
      wsBtnEl.type = 'button';
      wsBtnEl.setAttribute('data-testid', 'prism-cm-ws-btn');
      wsBtnEl.addEventListener('click', () => openPopover('workspace'));
      agyChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      agyChipEl.type = 'button';
      agyChipEl.addEventListener('click', () => { useAgyPrompt = !useAgyPrompt; syncComposerControls(); });
      hdLeft.appendChild(wsBtnEl);
      hdLeft.appendChild(agyChipEl);

      const hdRight = mk(doc, 'div', 'ag-cm-hd-right');
      dockBtnEl = mk(doc, 'button', 'ag-cm-chip', '◫');
      dockBtnEl.type = 'button';
      dockBtnEl.title = 'Toggle Split / Floating Mode';
      dockBtnEl.addEventListener('click', () => { dockCtl?.toggleDocked?.(); syncComposerControls(); });

      histBtnEl = mk(doc, 'button', 'ag-cm-icon-btn', copy.histBtn || 'History');
      histBtnEl.type = 'button';
      histBtnEl.setAttribute('data-testid', 'prism-cm-history-btn');
      histBtnEl.addEventListener('click', () => openPopover('history'));

      const clrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.newChat);
      clrBtn.type = 'button';
      clrBtn.setAttribute('data-testid', 'prism-cm-new-chat-btn');
      clrBtn.addEventListener('click', () => {
        closePopover();
        if (activeStreamId) {
          const sid = activeStreamId; activeStreamId = '';
          void bridge.call('cancel-chat', { streamId: sid });
          if (drawerSendBtn) { drawerSendBtn.textContent = '↑'; drawerSendBtn.removeAttribute('data-stop'); }
        }
        const snap = sessionVault?.archiveAndNew ? sessionVault.archiveAndNew(activeThreadKey, messages) : (sessionVault?.clear(activeThreadKey), null);
        undoArchiveSnap = snap?.restoredMessages?.length ? snap.restoredMessages : null;
        if (undoArchiveTimer) clearTimeout(undoArchiveTimer);
        if (undoArchiveSnap) undoArchiveTimer = setTimeout(() => { undoArchiveSnap = null; if (messages.length === 0) renderAllMessages(); }, 8000);
        messages = [];
        renderAllMessages();
      });
      const mgrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.manage);
      mgrBtn.type = 'button';
      mgrBtn.addEventListener('click', () => openManagerModal(state.activeModelId));
      const closeBtn = mk(doc, 'button', 'ag-cm-icon-btn', '✕');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => { closePopover(); drawerEl.hidden = true; dockCtl?.syncVisibility?.(); });
      hdRight.appendChild(dockBtnEl);
      hdRight.appendChild(histBtnEl);
      hdRight.appendChild(clrBtn);
      hdRight.appendChild(mgrBtn);
      hdRight.appendChild(closeBtn);
      hd.appendChild(hdLeft);
      hd.appendChild(hdRight);

      drawerBodyEl = mk(doc, 'div', 'ag-cm-dr-body');
      drawerBodyEl.addEventListener('click', () => closePopover());

      const compWrap = mk(doc, 'div', 'ag-cm-comp-wrap');
      popoverEl = mk(doc, 'div', 'ag-cm-pop');
      popoverEl.hidden = true;

      const compBox = mk(doc, 'div', 'ag-cm-comp-box');
      const ctxBar = mk(doc, 'div', 'ag-cm-ctx-bar');

      ctxChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      ctxChipEl.type = 'button';
      ctxChipEl.addEventListener('click', () => { hostSyncLimitIdx = (hostSyncLimitIdx + 1) % CTX_LIMIT_STEPS.length; syncComposerControls(); });

      skillBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.pickSkill);
      skillBtnEl.type = 'button';
      skillBtnEl.addEventListener('click', () => openPopover('skill'));

      const fileInp = mk(doc, 'input');
      fileInp.type = 'file';
      fileInp.accept = 'image/png,image/jpeg,image/webp,image/gif';
      fileInp.multiple = true;
      fileInp.hidden = true;
      fileInp.addEventListener('change', () => {
        ex?.extractImagesFromFiles?.(
          fileInp.files,
          (im) => { if (pendingImages.length < 4) { pendingImages.push(im); syncComposerControls(); } },
          () => { if (drawerTaEl) drawerTaEl.placeholder = getCopy(doc).imgTooLarge || 'Image too large'; }
        );
        fileInp.value = '';
      });
      const imgPickBtn = mk(doc, 'button', 'ag-cm-chip', '+Img');
      imgPickBtn.type = 'button'; imgPickBtn.addEventListener('click', () => fileInp.click());
      pinnedSkillsWrap = mk(doc, 'span', 'ag-cm-hd-left');
      quoteChipEl = mk(doc, 'button', 'ag-cm-chip', ''); quoteChipEl.type = 'button'; quoteChipEl.hidden = true;
      quoteChipEl.addEventListener('click', () => { attachedQuote = attachedQuote ? '' : liveSelection; syncComposerControls(); });
      for (const n of [ctxChipEl, skillBtnEl, imgPickBtn, fileInp, pinnedSkillsWrap, quoteChipEl]) ctxBar.appendChild(n);
      imgBarEl = mk(doc, 'div', 'ag-cm-img-bar'); imgBarEl.hidden = true;

      drawerTaEl = mk(doc, 'textarea', 'ag-cm-ta'); drawerTaEl.placeholder = copy.placeholder;
      drawerTaEl.addEventListener('paste', (ev) => {
        if (ex?.handlePasteImages?.(
          ev,
          (im) => { if (pendingImages.length < 4) { pendingImages.push(im); syncComposerControls(); } },
          () => { if (drawerTaEl) drawerTaEl.placeholder = getCopy(doc).imgTooLarge || 'Image too large'; }
        )) ev.preventDefault?.();
      });
      drawerTaEl.addEventListener('input', () => {
        ex?.autoResizeTextarea?.(drawerTaEl);
        const trig = ex?.detectComposerTrigger?.(drawerTaEl);
        if (trig) void openTriggerAutocomplete(trig);
        else if (openPopoverKind.startsWith('trigger-')) closePopover();
      });
      drawerTaEl.addEventListener('keydown', (ev) => {
        if (openPopoverKind && popoverEl && !popoverEl.hidden && popKeyNav?.handleKeyDown?.(ev, closePopover)) return;
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (!activeStreamId) void submitPrompt(); }
      });

      const compBar = mk(doc, 'div', 'ag-cm-comp-bar'), barLeft = mk(doc, 'div', 'ag-cm-bar-left');
      modelPillBtn = mk(doc, 'button', 'ag-cm-sel-pill'); modelPillBtn.type = 'button';
      modelPillBtn.setAttribute('data-testid', 'prism-cm-composer-model-btn'); modelPillBtn.addEventListener('click', () => openPopover('model'));
      effortPillBtn = mk(doc, 'button', 'ag-cm-sel-pill'); effortPillBtn.type = 'button';
      effortPillBtn.setAttribute('data-testid', 'prism-cm-composer-effort-btn'); effortPillBtn.addEventListener('click', () => openPopover('effort'));
      modePillBtn = mk(doc, 'button', 'ag-cm-chip'); modePillBtn.type = 'button';
      modePillBtn.addEventListener('click', () => { writeMode = writeMode === 'confirm' ? 'auto' : 'confirm'; syncComposerControls(); });
      for (const n of [modelPillBtn, effortPillBtn, modePillBtn]) barLeft.appendChild(n);
      drawerSendBtn = mk(doc, 'button', 'ag-cm-send-round', '↑'); drawerSendBtn.type = 'button';
      drawerSendBtn.addEventListener('click', () => { void handleSendOrStop(); });
      compBar.appendChild(barLeft); compBar.appendChild(drawerSendBtn);
      for (const n of [ctxBar, imgBarEl, drawerTaEl, compBar]) compBox.appendChild(n);
      compWrap.appendChild(popoverEl); compWrap.appendChild(compBox);
      for (const n of [hd, drawerBodyEl, compWrap]) drawerEl.appendChild(n);
      (doc.body || doc.documentElement).appendChild(drawerEl);

      syncComposerControls();
      renderAllMessages();
      void refreshEnvAndWorkspace(false);
      return drawerEl;
    }

    async function handleSendOrStop() {
      if (activeStreamId) {
        const sid = activeStreamId;
        activeStreamId = '';
        if (drawerSendBtn) { drawerSendBtn.textContent = '↑'; drawerSendBtn.removeAttribute('data-stop'); }
        await bridge.call('cancel-chat', { streamId: sid });
        return;
      }
      await submitPrompt();
    }

    async function submitPrompt() {
      closePopover();
      if (activeStreamId) return;
      const active = getActiveModel();
      if (!active) return openManagerModal('');
      const text = String(drawerTaEl?.value || '').trim();
      if (!text && pendingImages.length === 0) return;
      drawerTaEl.value = ''; drawerTaEl.placeholder = getCopy(doc).placeholder;
      ex?.autoResizeTextarea?.(drawerTaEl);

      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx], hostSnap = getHostSnapshotForSend();
      const quoteSnap = attachedQuote, skillsSnap = [...pinnedSkills], imgsSnap = pendingImages.splice(0, pendingImages.length);
      attachedQuote = '';
      syncComposerControls();

      const threadMsgs = messages, threadKey = activeThreadKey;
      threadMsgs.push({ role: 'user', content: text || '(Attached image)', images: imgsSnap });
      const assistantMsg = { role: 'assistant', modelLabel: active.displayName, effort: currentEffort, content: '', reasoning: '', toolEvents: [], streaming: true };
      threadMsgs.push(assistantMsg);
      renderAllMessages();

      const streamId = `cm-${Date.now()}`;
      activeStreamId = streamId;
      drawerSendBtn.textContent = '■'; drawerSendBtn.setAttribute('data-stop', 'true');

      const historyPayload = threadMsgs
        .slice(0, -1)
        .filter((m) => (m.content || m.images?.length) && !m.error)
        .map((m) => ({ role: m.role, content: m.content, images: m.images?.map((im) => ({ mimeType: im.mimeType, data: im.data })) }));

      const res = await bridge.call(
        'chat-stream',
        {
          id: active.id, streamId, messages: historyPayload, reasoningEffort: currentEffort, useAgyPrompt, pinnedSkills: skillsSnap,
          syncHostContext: limit > 0, hostContextLimit: limit, hostContextTurns: limit > 0 ? hostSnap.turns : [],
          selectedSnippet: quoteSnap, cascadeId: hostSnap.cascadeId, windowTitle: hostSnap.windowTitle, workspaceRoot: explicitWorkspace || resolvedWorkspace,
          candidateWorkspace: hostSnap.candidateWorkspace, enableTools: true, writeMode,
        },
        {
          onChunk: (chunk) => {
            if (!chunk || typeof chunk !== 'object') return;
            if (ex?.applyWireChunkToMsg) ex.applyWireChunkToMsg(assistantMsg, chunk);
            else {
              if (typeof chunk.content === 'string') assistantMsg.content = chunk.content;
              if (typeof chunk.reasoning === 'string') assistantMsg.reasoning = chunk.reasoning;
              if (Array.isArray(chunk.toolEvents)) assistantMsg.toolEvents = chunk.toolEvents;
            }
            if (messages === threadMsgs) patchMessageInPlace(assistantMsg);
          },
        }
      );

      if (activeStreamId === streamId) activeStreamId = '';
      assistantMsg.streaming = false;
      if (res && res.ok) {
        assistantMsg.content = res.content || assistantMsg.content;
        assistantMsg.reasoning = res.reasoning || assistantMsg.reasoning;
        if (Array.isArray(res.toolEvents)) { assistantMsg.toolEvents = res.toolEvents; assistantMsg.__toolsVer = (assistantMsg.__toolsVer || 0) + 1; }
        assistantMsg.latencyMs = res.latencyMs;
        if (res.usage) assistantMsg.usage = res.usage;
        if (res.workspaceRoot && !explicitWorkspace) resolvedWorkspace = res.workspaceRoot;
      } else if (!assistantMsg.content) {
        assistantMsg.error = true; assistantMsg.content = `[Error] ${res?.error || 'Request failed'}`;
      }
      drawerSendBtn.textContent = '↑'; drawerSendBtn.removeAttribute('data-stop');
      if (messages === threadMsgs) patchMessageInPlace(assistantMsg);
      sessionVault?.save(threadKey, threadMsgs);
      syncComposerControls();
    }

    function openDrawerWithModel(modelId) {
      if (modelId) {
        state.activeModelId = modelId;
        const found = (state.models || []).find((m) => m.id === modelId);
        if (found?.reasoningEffort) currentEffort = found.reasoningEffort;
        void bridge.call('select-active', { id: modelId });
      }
      ensureDrawer(); syncPillUI(); drawerEl.hidden = false; dockCtl?.syncVisibility?.();
      void refreshEnvAndWorkspace(false); syncComposerControls();
      try { drawerTaEl?.focus?.(); } catch {}
    }

    function cleanupLegacyDropdownSection() {
      try { doc.querySelectorAll?.('[data-testid="prism-custom-models-dropdown-sec"]')?.forEach?.((n) => n.remove()); } catch {}
    }

    let cachedPillEl = null;
    function syncPillUI() {
      if (destroyed) return;
      const enabled = getEnabledModels();
      const hasConfigured = enabled.length > 0 || (state.providers || []).length > 0 || (state.models || []).length > 0;
      const existingPill = (cachedPillEl && cachedPillEl.isConnected !== false && cachedPillEl.parentElement)
        ? cachedPillEl
        : doc.querySelector?.('[data-testid="prism-custom-model-pill"]');
      if (!hasConfigured) { existingPill?.remove?.(); cachedPillEl = null; return; }
      const active = getActiveModel();
      const copy = getCopy(doc);
      const labelTxt = active?.displayName || copy.noModels;
      const sig = `${active?.id || ''}:${labelTxt}:${active?.brand || ''}`;
      if (existingPill && existingPill.parentElement && existingPill.getAttribute('data-cm-sig') === sig) {
        cachedPillEl = existingPill;
        return;
      }
      const footer = existingPill?.parentElement || doc.querySelector?.('[data-testid="composer-footer"]') || doc.querySelector?.('[data-testid="agent-input-footer"]') || doc.querySelector?.('.agy-composer-footer');
      if (!footer) return;
      let pill = existingPill;
      if (!pill) {
        pill = mk(doc, 'button', 'ag-cm-pill');
        pill.type = 'button'; pill.setAttribute('data-testid', 'prism-custom-model-pill');
        pill.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (!getActiveModel()) return openManagerModal('');
          const wasBuilt = !!(drawerEl && drawerEl.parentElement);
          ensureDrawer(); drawerEl.hidden = !drawerEl.hidden; dockCtl?.syncVisibility?.();
          if (!drawerEl.hidden) {
            if (wasBuilt) { void refreshEnvAndWorkspace(false); syncComposerControls(); }
            try { drawerTaEl?.focus?.(); } catch {}
          }
        });
        pill.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); openManagerModal(state.activeModelId); });
        footer.appendChild(pill);
      }
      cachedPillEl = pill;
      if (pill.getAttribute('data-cm-sig') !== sig) {
        pill.setAttribute('data-cm-sig', sig);
        pill.replaceChildren();
        pill.appendChild(createBrandSvg(doc, active?.brand || 'custom', 13));
        pill.appendChild(mk(doc, 'span', 'ag-cm-pill-txt', labelTxt));
      }
    }

    function scheduleDomSync(immediate = false) {
      if (destroyed || syncScheduled) return;
      if (!immediate && cachedPillEl && cachedPillEl.isConnected !== false && cachedPillEl.parentElement && (!drawerEl || drawerEl.hidden) && !doc.getElementById?.('ag-cs-settings-sec')) return;
      syncScheduled = true;
      const delay = immediate ? 0 : Math.max(0, 180 - (Date.now() - lastDomSyncAt));
      const run = () => {
        syncScheduled = false;
        lastDomSyncAt = Date.now();
        if (destroyed) return;
        syncPillUI();
        if (drawerEl && !drawerEl.hidden) { syncComposerControls(); void refreshEnvAndWorkspace(false); }
        const sec = doc.getElementById?.('ag-cs-settings-sec') || doc.getElementById?.('ag-prism-settings-sec');
        if (sec) (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.mountInSettingsSection?.(sec, { state });
      };
      if (delay > 0) setTimeout(run, delay);
      else if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(run);
      else setTimeout(run, 16);
    }

    function applyState(nextState) {
      if (!nextState || typeof nextState !== 'object') return;
      if (Array.isArray(nextState.providers)) state.providers = nextState.providers;
      if (Array.isArray(nextState.models)) state.models = nextState.models;
      if (typeof nextState.activeModelId === 'string') state.activeModelId = nextState.activeModelId;
      if (Array.isArray(nextState.presets) && nextState.presets.length > 0) state.presets = nextState.presets;
      if (Array.isArray(nextState.protocols) && nextState.protocols.length > 0) state.protocols = nextState.protocols;
      const active = getActiveModel();
      if (active?.reasoningEffort) currentEffort = active.reasoningEffort;
      syncActiveModelPillsOnly();
      scheduleDomSync(true);
      (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.onStateUpdated?.(state);
    }

    async function refreshFromDaemon() {
      if (!bridge.isOnline()) return state;
      const res = await bridge.call('get-state', {});
      if (res && res.ok) applyState(res);
      return state;
    }

    function openWithContext(opts = {}) {
      const { quote = '', prompt = '', modelId = '', autoSend = false } = opts || {};
      openDrawerWithModel(modelId || '');
      if (quote) attachedQuote = String(quote).slice(0, 8000);
      if (prompt && drawerTaEl) { drawerTaEl.value = String(prompt); ex?.autoResizeTextarea?.(drawerTaEl); }
      syncComposerControls();
      try { drawerTaEl?.focus?.(); } catch {}
      if (autoSend && !activeStreamId && (prompt || quote)) {
        if (!drawerTaEl.value && quote) drawerTaEl.value = 'Please analyze the attached snippet.';
        void submitPrompt();
      }
      return true;
    }

    const onGlobalKeyDown = (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.altKey && (ev.key === 'l' || ev.key === 'L' || ev.code === 'KeyL')) {
        ev.preventDefault?.(); ev.stopPropagation?.();
        const sel = cb.readMainSelectionText(doc, win);
        if (drawerEl && !drawerEl.hidden && doc.activeElement === drawerTaEl && !sel) {
          closePopover(); drawerEl.hidden = true; dockCtl?.syncVisibility?.();
          return;
        }
        openWithContext({ quote: sel || '' });
        return;
      }
      if (ev.key === 'Escape') {
        if (doc.querySelector?.('[data-testid="prism-custom-models-modal"]')) {
          (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.closeModal?.();
          return;
        }
        if (openPopoverKind) closePopover();
        else if (drawerEl && !drawerEl.hidden) {
          if (dockCtl?.isDocked?.() && doc.activeElement === drawerTaEl) { try { drawerTaEl.blur?.(); } catch {} }
          else { drawerEl.hidden = true; dockCtl?.syncVisibility?.(); }
        }
      }
    };
    const onGlobalPointerDown = (ev) => {
      if (!openPopoverKind || !popoverEl || popoverEl.hidden) return;
      const t = ev?.target;
      if (!t || typeof t.closest !== 'function') return;
      if (popoverEl.contains?.(t) || modelPillBtn?.contains?.(t) || effortPillBtn?.contains?.(t) || skillBtnEl?.contains?.(t) || wsBtnEl?.contains?.(t) || histBtnEl?.contains?.(t)) return;
      closePopover();
    };
    let selTimer = 0;
    const onSelectionChange = () => {
      if (!drawerEl || drawerEl.hidden || selTimer) return;
      selTimer = setTimeout(() => {
        selTimer = 0;
        if (destroyed || !drawerEl || drawerEl.hidden) return;
        const selTxt = cb.readMainSelectionText(doc, win) || '';
        if (selTxt !== liveSelection) { liveSelection = selTxt; syncComposerControls(); }
      }, 60);
    };

    ensureStyle();
    cleanupLegacyDropdownSection();
    const domBus = win.__agDomBus || win.__agPrismDomBus || null;
    const onDomRecords = (records) => { if (!ex.isOwnedMutationOnly?.(records)) scheduleDomSync(false); };
    if (domBus && typeof domBus.subscribe === 'function') {
      observer = { disconnect: domBus.subscribe('custom-models-dom', onDomRecords, { doc, win, priority: 'low', observeOptions: { childList: true, subtree: true } }) };
    } else if (typeof win.MutationObserver === 'function' && (doc.body || doc.documentElement)) {
      observer = new win.MutationObserver(onDomRecords);
      observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }
    doc.addEventListener?.('keydown', onGlobalKeyDown);
    doc.addEventListener?.('pointerdown', onGlobalPointerDown);
    doc.addEventListener?.('selectionchange', onSelectionChange);
    void refreshFromDaemon();
    scheduleDomSync(true);

    const onDispatchedTaskEvent = ex.createDispatchedTaskTracker
      ? ex.createDispatchedTaskTracker({ getMessages: () => messages, openDrawer: () => openDrawerWithModel(''), renderAll: renderAllMessages, patchOne: patchMessageInPlace, saveVault: () => sessionVault?.save(activeThreadKey, messages), getCopy: () => getCopy(doc) })
      : () => {};

    return {
      sync: () => { ensureStyle(); void refreshFromDaemon(); scheduleDomSync(true); },
      applyState, getState: () => state, openDrawer: openDrawerWithModel, openWithContext, openManager: openManagerModal, onDispatchedTaskEvent,
      getDebugState: () => ({ destroyed, count: (state.models || []).length, activeModelId: state.activeModelId }),
      destroy: () => {
        destroyed = true;
        if (undoArchiveTimer) { clearTimeout(undoArchiveTimer); undoArchiveTimer = 0; }
        if (selTimer) { clearTimeout(selTimer); selTimer = 0; }
        if (patchRaf && typeof win.cancelAnimationFrame === 'function') { win.cancelAnimationFrame(patchRaf); patchRaf = 0; }
        pendingPatchMsgs.clear();
        try { observer?.disconnect?.(); } catch {}
        observer = null; dockCtl?.cleanup?.();
        doc.removeEventListener?.('keydown', onGlobalKeyDown);
        doc.removeEventListener?.('pointerdown', onGlobalPointerDown);
        doc.removeEventListener?.('selectionchange', onSelectionChange);
        bridge.dispose();
        try { doc.getElementById?.(STYLE_ID)?.remove?.(); } catch {}
        try { doc.querySelectorAll?.('[data-ag-prism-cm-owned="1"]')?.forEach?.((n) => n.remove()); } catch {}
      },
    };
  }

  G.__agPrismCustomModelsFactory = createCustomModelsController;
  if (!G.__agPrismCustomModelsDisableAutoBoot && typeof document !== 'undefined' && document) {
    G.__agPrismCustomModels = createCustomModelsController({ window: G, document });
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
