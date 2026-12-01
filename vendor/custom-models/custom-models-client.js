(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;
  const BINDING_NAME = '__agPrismCustomModelsCall', CTX_LIMIT_STEPS = [8, 16, 4, 0], EFFORT_KEYS = ['off', 'low', 'medium', 'high', 'xhigh', 'max'];
  const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };

  function createCustomModelsController(ctx = {}) {
    const win = ctx.window || G;
    const doc = ctx.document || win.document;
    const cb = win.__agPrismCustomModelsContextBridge || G.__agPrismCustomModelsContextBridge;
    const ex = win.__agPrismCustomModelsComposerExtras || G.__agPrismCustomModelsComposerExtras || null;
    if (!doc || !cb || !cb.ui || !ex?.createRpcBridge) return null;
    const { STYLE_ID, fmt, getCopy, mk, createBrandSvg, upsertMessageCard } = cb.ui;

    const bridge = ex.createRpcBridge(win, BINDING_NAME);
    win.__agPrismCustomModelsBridge = G.__agPrismCustomModelsBridge = bridge;
    const sessionVault = ex?.createSessionVault ? ex.createSessionVault(win) : null;
    const draftStore = ex?.createDraftStore ? ex.createDraftStore(win) : null;

    let destroyed = false, activeThreadKey = 'global', activeStreamId = '', hostSyncLimitIdx = 0, threadEpoch = 0, deferredCascadeId = null;
    let state = { activeModelId: '', providers: [], models: [], presets: [], protocols: [] };
    let messages = sessionVault ? sessionVault.load('global') : [];
    let useAgyPrompt = true, writeMode = 'confirm', currentEffort = 'high', resolvedWorkspace = '', lastProbeKey = '';
    const explicitWsMap = new Map();
    const getExplicitWs = () => explicitWsMap.get(activeThreadKey) || '';
    const setExplicitWs = (v) => { const s = String(v || '').trim(); s ? explicitWsMap.set(activeThreadKey, s) : explicitWsMap.delete(activeThreadKey); };
    let availableSkills = [], pinnedSkills = [], pendingImages = [], liveSelection = '', attachedQuote = '', openPopoverKind = '', activeTrigger = null;
    let hasUnreadBg = false, undoBanner = null, toastCtl = null, tokBadgeEl = null, onDispatchedTaskEvent = null;
    const cancelledStreams = new Set();

    let drawerEl = null, dockCtl = null, scrollFab = null, dockBtnEl = null, histBtnEl = null, drawerBodyEl = null, drawerTaEl = null, drawerSendBtn = null;
    let wsBtnEl = null, agyChipEl = null, ctxChipEl = null, skillBtnEl = null, quoteChipEl = null, imgBarEl = null;
    let pinnedSkillsWrap = null, modelPillBtn = null, effortPillBtn = null, modePillBtn = null, popoverEl = null;
    let observer = null, syncScheduled = false, lastDomSyncAt = 0;
    const popKeyNav = ex.createPopoverKeyNav ? ex.createPopoverKeyNav(() => popoverEl) : null;
    const isZhDoc = () => Boolean(getCopy(doc)?.secTitle?.includes('第三方'));
    const setSendBtnStop = (stop) => {
      if (!drawerSendBtn) return;
      stop ? drawerSendBtn.setAttribute('data-stop', 'true') : drawerSendBtn.removeAttribute('data-stop');
      drawerSendBtn.replaceChildren();
      if (ex?.createUiIcon) drawerSendBtn.appendChild(ex.createUiIcon(doc, stop ? 'stopSq' : 'sendUp', 14));
      else drawerSendBtn.textContent = stop ? '■' : '↑';
    };
    const showUndoSnap = (lbl, snapMsgs) => {
      if (!snapMsgs?.length || !undoBanner) return;
      undoBanner.show(lbl, getCopy(doc).undoChat || 'Undo', () => {
        messages = snapMsgs; sessionVault?.save(activeThreadKey, messages);
        renderAllMessages({ preserveScroll: true }); syncComposerControls();
      });
    };

    function ensureStyle() {
      if (!doc.head) return;
      let st = doc.getElementById ? doc.getElementById(STYLE_ID) : null;
      if (!st) { st = doc.createElement('style'); st.id = STYLE_ID; st.textContent = cb.ui.CLIENT_CSS; doc.head.appendChild(st); }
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
      if (!sessionVault) return;
      if (activeStreamId) { deferredCascadeId = cascadeId || 'global'; return; }
      deferredCascadeId = null;
      const nextKey = cascadeId || 'global';
      if (nextKey === activeThreadKey) return;
      if (drawerTaEl) draftStore?.set(activeThreadKey, drawerTaEl.value);
      sessionVault.save(activeThreadKey, messages);
      activeThreadKey = nextKey;
      resolvedWorkspace = '';
      messages = onDispatchedTaskEvent?.getLiveThreadMsgs?.(activeThreadKey) || sessionVault.load(activeThreadKey);
      if (drawerTaEl) { drawerTaEl.value = draftStore?.get(activeThreadKey) || ''; ex?.autoResizeTextarea?.(drawerTaEl); }
      renderAllMessages();
      syncComposerControls();
    }

    async function refreshEnvAndWorkspace(force = false) {
      const meta = getHostMetaFast();
      syncThreadForCascade(meta.cascadeId);
      if (!bridge.isOnline()) return;
      const reqThread = activeThreadKey, reqExWs = getExplicitWs(), probeKey = `${reqThread}|${reqExWs}`;
      if (!force && (reqExWs || resolvedWorkspace) && probeKey === lastProbeKey && availableSkills.length > 0) return;
      const res = await bridge.call('list-skills', { explicitWorkspace: reqExWs, candidateWorkspace: meta.candidateWorkspace, cascadeId: meta.cascadeId, windowTitle: meta.windowTitle });
      if (reqThread !== activeThreadKey || reqExWs !== getExplicitWs()) return;
      lastProbeKey = probeKey;
      if (res && res.ok) {
        resolvedWorkspace = res.workspaceRoot || '';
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

    function syncActiveModelPillsOnly() {
      const copy = getCopy(doc), active = getActiveModel();
      if (modelPillBtn) {
        const sig = `${active?.id || ''}:${active?.displayName || ''}:${active?.brand || ''}`;
        if (modelPillBtn.getAttribute('data-cm-sig') !== sig) {
          modelPillBtn.setAttribute('data-cm-sig', sig); modelPillBtn.replaceChildren();
          ap(modelPillBtn, createBrandSvg(doc, active?.brand || 'custom', 13), mk(doc, 'span', 'ag-cm-pill-txt', active ? active.displayName : copy.noModels), mk(doc, 'span', '', '▾'));
        }
      }
      if (effortPillBtn) effortPillBtn.textContent = `${copy.effLabels[currentEffort] || currentEffort} ▾`;
      syncPillUI();
    }

    async function openTriggerAutocomplete(trigger) {
      if (!popoverEl || !trigger || !ex?.renderTriggerAutocomplete) return;
      activeTrigger = trigger; openPopoverKind = `trigger-${trigger.kind}`; popoverEl.replaceChildren();
      if (fileTrigTimer) { clearTimeout(fileTrigTimer); fileTrigTimer = 0; }
      const lookupQuickFiles = async () => {
        const meta = getHostMetaFast();
        const res = await bridge.call('quick-files', { explicitWorkspace: getExplicitWs() || resolvedWorkspace, candidateWorkspace: meta.candidateWorkspace, cascadeId: meta.cascadeId, windowTitle: meta.windowTitle, query: trigger.query });
        return res?.files || [];
      };
      const run = () => ex.renderTriggerAutocomplete({
        doc, popoverEl, trigger, availableSkills, getPinnedSkills: () => pinnedSkills, setPinnedSkills: (v) => { pinnedSkills = v; },
        drawerTaEl, replaceTrigger: ex.replaceComposerTrigger, closePopover, syncComposerControls, popKeyNav, lookupQuickFiles,
        isActiveTrigger: (t) => activeTrigger === t,
      });
      if (trigger.kind === 'file' && trigger.query) fileTrigTimer = setTimeout(() => { fileTrigTimer = 0; void run(); }, 90);
      else await run();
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
        steps: [0, 4, 8, 16], currentLimit: CTX_LIMIT_STEPS[hostSyncLimitIdx], availableTurns: kind === 'ctx' ? getHostMetaFast().turnCount : 0,
        availableSkills, getPinnedSkills: () => pinnedSkills,
        explicitWorkspace: getExplicitWs(), resolvedWorkspace,
        candidateWorkspace: kind === 'workspace' ? getHostMetaFast().candidateWorkspace : '',
        historyList: kind === 'history' ? (sessionVault?.listHistory?.() || []) : [],
        onSelectLimit: (lim) => {
          const idx = CTX_LIMIT_STEPS.indexOf(lim);
          if (idx >= 0) hostSyncLimitIdx = idx;
          closePopover(); syncComposerControls();
        },
        onBindWorkspace: (nextPath) => {
          setExplicitWs(nextPath);
          if (!getExplicitWs()) resolvedWorkspace = '';
          closePopover(); void refreshEnvAndWorkspace(true);
        },
        onLoadHistory: (archiveId) => {
          if (activeStreamId) return;
          const loaded = sessionVault?.loadHistory?.(archiveId, activeThreadKey, messages);
          if (loaded) { threadEpoch++; undoBanner?.hide?.(); messages = loaded; renderAllMessages(); syncComposerControls(); }
          closePopover();
        },
        onDeleteHistory: (archiveId) => sessionVault?.deleteHistory?.(archiveId) || [],
        onClearHistory: () => sessionVault?.clearAllHistory?.() || [],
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
          else toastCtl?.show(isZhDoc() ? '最多同时置顶 3 个 Skill' : 'Max 3 pinned skills', true);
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
        const activeWs = getExplicitWs() || resolvedWorkspace;
        const shortWs = activeWs ? activeWs.replace(/\\/g, '/').split('/').filter(Boolean).pop() || activeWs : '';
        ex?.setChipIconAndText ? ex.setChipIconAndText(doc, wsBtnEl, 'folder', shortWs || copy.wsUnset) : (wsBtnEl.textContent = shortWs || copy.wsUnset);
        wsBtnEl.title = activeWs || copy.wsUnset;
      }
      if (agyChipEl) { agyChipEl.textContent = useAgyPrompt ? fmt(copy.agyOn, [availableSkills.length]) : copy.agyOff; agyChipEl.setAttribute('data-on', useAgyPrompt ? '1' : '0'); }
      if (dockBtnEl && dockCtl) dockBtnEl.setAttribute('data-on', dockCtl.isDocked() ? '1' : '0');
      if (ctxChipEl) { ctxChipEl.textContent = limit > 0 ? fmt(copy.ctxOn, [limit, Math.min(limit, meta.turnCount)]) : copy.ctxOff; ctxChipEl.setAttribute('data-on', limit > 0 ? '1' : '0'); }
      if (quoteChipEl) {
        if (attachedQuote) { quoteChipEl.hidden = false; quoteChipEl.setAttribute('data-on', '1'); quoteChipEl.textContent = fmt(copy.quotedTag, [attachedQuote.length]); }
        else if (liveSelection) { quoteChipEl.hidden = false; quoteChipEl.setAttribute('data-on', '0'); quoteChipEl.textContent = fmt(copy.quoteSel, [liveSelection.length]); }
        else quoteChipEl.hidden = true;
      }
      if (pinnedSkillsWrap && ex?.renderPinnedSkillChips) {
        ex.renderPinnedSkillChips(doc, pinnedSkillsWrap, pinnedSkills, mk, (sName) => { pinnedSkills = pinnedSkills.filter((x) => x !== sName); syncComposerControls(); });
      }
      if (imgBarEl) {
        const iSig = pendingImages.map((x, i) => `${i}:${x.name || ''}:${(x.data || x.dataUrl || '').length}`).join('|');
        if (imgBarEl.__sig !== iSig) {
          imgBarEl.__sig = iSig;
          if (ex?.renderPendingImageChips) ex.renderPendingImageChips(doc, imgBarEl, pendingImages, (idx) => { pendingImages.splice(idx, 1); syncComposerControls(); });
          else { imgBarEl.replaceChildren(); imgBarEl.hidden = !pendingImages.length; }
        }
      }
      if (tokBadgeEl && ex?.computeSessionTokens) {
        const ts = ex.computeSessionTokens(messages);
        tokBadgeEl.hidden = !(ts.total > 0);
        if (ts.total > 0) {
          tokBadgeEl.textContent = `Σ ${ts.total >= 1000 ? `${(ts.total / 1000).toFixed(1)}k` : ts.total}`;
          tokBadgeEl.title = ts.tooltip || '';
          ts.warn ? tokBadgeEl.setAttribute('data-warn', '1') : tokBadgeEl.removeAttribute('data-warn');
        }
      }
      syncActiveModelPillsOnly();
      if (modePillBtn) {
        ex?.setChipIconAndText ? ex.setChipIconAndText(doc, modePillBtn, writeMode === 'auto' ? 'bolt' : 'shield', writeMode === 'auto' ? copy.modeAuto : copy.modeConfirm) : (modePillBtn.textContent = writeMode === 'auto' ? copy.modeAuto : copy.modeConfirm);
        modePillBtn.setAttribute('data-on', writeMode === 'auto' ? '1' : '0');
      }
    }

    const cachedCardCallbacks = {
      onApprove: async (ev, approved, ownerMsg) => {
        const r = await bridge.call('approve-tool', { approvalId: ev.approvalId, approved });
        if (!r?.ok) { ev.status = 'rejected'; ownerMsg ? (ownerMsg.__toolsVer = (ownerMsg.__toolsVer || 0) + 1, patchMessageInPlace(ownerMsg)) : renderAllMessages({ preserveScroll: true }); }
        syncPillUI();
      },
      onUndo: async (ev, ownerMsg) => {
        const r = await bridge.call('undo-edit', { undoId: ev.undoId });
        if (r?.ok) { ev.undone = true; ownerMsg ? (ownerMsg.__toolsVer = (ownerMsg.__toolsVer || 0) + 1, patchMessageInPlace(ownerMsg)) : renderAllMessages({ preserveScroll: true }); sessionVault?.save(activeThreadKey, messages); }
      },
      onRelay: (txt, autoSubmit) => {
        if (cb.injectIntoHostComposer(doc, win, txt, Boolean(autoSubmit)) && !autoSubmit) toastCtl?.show(isZhDoc() ? '已填入主会话输入框' : 'Inserted into main composer', false);
      },
      onEditUser: (uMsg) => {
        if (activeStreamId || (uMsg.content === '(Attached image)' && !uMsg.images?.length)) return;
        const idx = messages.indexOf(uMsg);
        if (idx < 0) return;
        const snap = messages.slice();
        messages.splice(idx);
        showUndoSnap(isZhDoc() ? '已回退该轮及后续消息' : 'Rewound from edited turn', snap);
        if (drawerTaEl) { drawerTaEl.value = uMsg.content === '(Attached image)' ? '' : uMsg.content || ''; ex?.autoResizeTextarea?.(drawerTaEl); }
        if (Array.isArray(uMsg.images)) pendingImages.push(...uMsg.images.slice(0, Math.max(0, 4 - pendingImages.length)));
        sessionVault?.save(activeThreadKey, messages); renderAllMessages({ preserveScroll: true }); syncComposerControls();
        try { drawerTaEl?.focus?.(); } catch {}
      },
      onInsertCode: (codeTxt) => {
        if (!drawerTaEl) return;
        drawerTaEl.value = `${drawerTaEl.value ? `${drawerTaEl.value}\n\n` : ''}\`\`\`\n${String(codeTxt || '').trim()}\n\`\`\``;
        ex?.autoResizeTextarea?.(drawerTaEl); try { drawerTaEl?.focus?.(); } catch {}
      },
      onRetry: (failedMsg) => {
        if (activeStreamId) return;
        const idx = messages.indexOf(failedMsg), prevUser = idx > 0 ? messages[idx - 1] : null;
        if (!prevUser || prevUser.role !== 'user' || (prevUser.content === '(Attached image)' && !prevUser.images?.length)) return;
        messages.splice(idx - 1, 2);
        if (drawerTaEl) drawerTaEl.value = prevUser.content === '(Attached image)' ? '' : prevUser.content || '';
        if (Array.isArray(prevUser.images)) pendingImages.push(...prevUser.images.slice(0, Math.max(0, 4 - pendingImages.length)));
        renderAllMessages({ preserveScroll: true }); void submitPrompt();
      },
      onRetryLowerEffort: (failedMsg) => {
        const curIdx = EFFORT_KEYS.indexOf(failedMsg?.effort || currentEffort);
        if (curIdx > 0) { currentEffort = EFFORT_KEYS[curIdx - 1]; syncActiveModelPillsOnly(); }
        cachedCardCallbacks.onRetry(failedMsg);
      },
      onSwitchModel: () => openPopover('model'),
      onOpenManager: () => openManagerModal(state.activeModelId),
      onCancelDispatch: async (m) => {
        if (!m?.dispatchTaskId) return;
        let r = null;
        try { r = await bridge.call('cancel-dispatched-task', { taskId: m.dispatchTaskId }); } catch {}
        if (!r?.ok && m.streaming) {
          m.streaming = false; m.dispatchTaskId = ''; m.stopped = true;
          patchMessageInPlace(m); sessionVault?.save(activeThreadKey, messages); syncPillUI(); syncComposerControls();
        }
      },
      onDeleteMsg: (targetMsg) => {
        if (activeStreamId && targetMsg?.streaming) return;
        const idx = messages.indexOf(targetMsg);
        if (idx < 0) return;
        const snap = messages.slice();
        const cnt = targetMsg.role === 'user' && messages[idx + 1]?.role === 'assistant' && !messages[idx + 1].streaming ? 2 : 1;
        messages.splice(idx, cnt);
        showUndoSnap(isZhDoc() ? '已删除该轮对话' : 'Turn deleted', snap);
        sessionVault?.save(activeThreadKey, messages); renderAllMessages({ preserveScroll: true }); syncComposerControls();
      },
    };

    function renderAllMessages(opts = {}) {
      if (!drawerBodyEl) return;
      const keepScroll = Boolean(opts?.preserveScroll), prevTop = drawerBodyEl.scrollTop || 0, nearBottom = isScrolledNearBottom();
      const copy = getCopy(doc);
      drawerBodyEl.replaceChildren();
      if (!messages.length) {
        if (ex?.renderEmptyState) {
          ex.renderEmptyState(doc, drawerBodyEl, copy, (promptTxt, useSel) => {
            if (useSel && liveSelection) attachedQuote = liveSelection.slice(0, 8000);
            if (drawerTaEl) { drawerTaEl.value = promptTxt; draftStore?.set(activeThreadKey, promptTxt); ex?.autoResizeTextarea?.(drawerTaEl); try { drawerTaEl.focus?.(); } catch {} }
            syncComposerControls();
          });
        } else drawerBodyEl.appendChild(mk(doc, 'div', 'ag-cm-empty', copy.emptyHint));
        return;
      }
      for (const msg of messages) {
        const card = upsertMessageCard(doc, null, msg, copy, cachedCardCallbacks);
        msg.__domCard = card; drawerBodyEl.appendChild(card);
      }
      drawerBodyEl.scrollTop = keepScroll && !nearBottom ? prevTop : drawerBodyEl.scrollHeight;
      scrollFab?.sync?.();
    }

    const pendingPatchMsgs = new Set();
    let patchRaf = 0;
    function flushPatchNow(msg) {
      if (!drawerBodyEl || !msg) return;
      const stickBottom = isScrolledNearBottom();
      const copy = getCopy(doc);
      if (msg.__domCard && msg.__domCard.parentElement === drawerBodyEl) upsertMessageCard(doc, msg.__domCard, msg, copy, cachedCardCallbacks);
      else return renderAllMessages();
      if (stickBottom) drawerBodyEl.scrollTop = drawerBodyEl.scrollHeight;
      scrollFab?.sync?.();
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
      const refs = ex.mountDrawerShell({
        doc, win, copy, mk, ex, initialDraft: draftStore?.get(activeThreadKey) || '',
        onOpenPopover: (k) => (k ? openPopover(k) : closePopover()),
        onToggleAgy: () => { useAgyPrompt = !useAgyPrompt; syncComposerControls(); },
        onToggleDock: () => { dockCtl?.toggleDocked?.(); syncComposerControls(); },
        onNewChat: () => {
          closePopover(); threadEpoch++;
          if (activeStreamId) {
            const sid = activeStreamId; activeStreamId = ''; cancelledStreams.add(sid); void bridge.call('cancel-chat', { streamId: sid });
            setSendBtnStop(false);
          }
          const snap = sessionVault?.archiveAndNew ? sessionVault.archiveAndNew(activeThreadKey, messages) : (sessionVault?.clear(activeThreadKey), null);
          if (snap?.restoredMessages?.length) showUndoSnap(copy.archivedToast || 'Archived', snap.restoredMessages);
          messages = []; renderAllMessages(); syncComposerControls(); syncPillUI();
        },
        onOpenManager: () => openManagerModal(state.activeModelId),
        onHideDrawer: hideDrawer,
        onAddImg: (im) => {
          if (pendingImages.length < 4) { pendingImages.push(im); syncComposerControls(); }
          else toastCtl?.show(isZhDoc() ? '单条消息最多附带 4 张图片' : 'Max 4 images per message', true);
        },
        onErrImg: (reason) => toastCtl?.show(reason || getCopy(doc).imgTooLarge || 'Image too large', true),
        onToggleQuote: () => { attachedQuote = attachedQuote ? '' : liveSelection; syncComposerControls(); },
        onInputTa: () => {
          draftStore?.set(activeThreadKey, drawerTaEl.value);
          ex?.autoResizeTextarea?.(drawerTaEl);
          const trig = ex?.detectComposerTrigger?.(drawerTaEl);
          if (trig) void openTriggerAutocomplete(trig);
          else if (openPopoverKind.startsWith('trigger-')) closePopover();
        },
        onKeyDownTa: (ev) => {
          if (openPopoverKind && popoverEl && !popoverEl.hidden && popKeyNav?.handleKeyDown?.(ev, closePopover)) return;
          if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (!activeStreamId) void submitPrompt(); }
        },
        onToggleMode: () => { writeMode = writeMode === 'confirm' ? 'auto' : 'confirm'; syncComposerControls(); },
        onSendOrStop: () => { void handleSendOrStop(); },
      });
      ({ drawerEl, dockCtl, scrollFab, undoBanner, toastCtl, wsBtnEl, agyChipEl, dockBtnEl, histBtnEl, drawerBodyEl, popoverEl, ctxChipEl, skillBtnEl, pinnedSkillsWrap, quoteChipEl, tokBadgeEl, imgBarEl, drawerTaEl, modelPillBtn, effortPillBtn, modePillBtn, drawerSendBtn } = refs);
      syncComposerControls(); ex?.autoResizeTextarea?.(drawerTaEl); renderAllMessages(); void refreshEnvAndWorkspace(false);
      return drawerEl;
    }

    async function handleSendOrStop() {
      if (activeStreamId) {
        const sid = activeStreamId; activeStreamId = ''; cancelledStreams.add(sid);
        setSendBtnStop(false); syncPillUI();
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
      drawerTaEl.value = ''; draftStore?.set(activeThreadKey, ''); drawerTaEl.placeholder = getCopy(doc).placeholder;
      ex?.autoResizeTextarea?.(drawerTaEl);
      if (!pendingImages.length && await ex?.handleSlashCompact?.({ text, active, messages, bridge, toastCtl, isZh: isZhDoc(), workspaceRoot: getExplicitWs() || resolvedWorkspace, onDone: () => { sessionVault?.save(activeThreadKey, messages); renderAllMessages(); syncComposerControls(); } })) return;

      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx], hostSnap = getHostSnapshotForSend();
      const quoteSnap = attachedQuote, skillsSnap = [...pinnedSkills], imgsSnap = pendingImages.splice(0, pendingImages.length);
      attachedQuote = '';
      syncComposerControls();

      const threadMsgs = messages, threadKey = activeThreadKey, epochSnap = threadEpoch;
      threadMsgs.push({ role: 'user', content: text || '(Attached image)', images: imgsSnap });
      const assistantMsg = { role: 'assistant', modelLabel: active.displayName, effort: currentEffort, content: '', reasoning: '', toolEvents: [], streaming: true };
      threadMsgs.push(assistantMsg);
      renderAllMessages();

      const streamId = `cm-${Date.now()}`;
      activeStreamId = streamId;
      setSendBtnStop(true); syncPillUI();

      const historyPayload = ex.buildHistoryPayload ? ex.buildHistoryPayload(threadMsgs.slice(0, -1)) : threadMsgs.slice(0, -1);

      const res = await bridge.call(
        'chat-stream',
        {
          id: active.id, streamId, messages: historyPayload, reasoningEffort: currentEffort, useAgyPrompt, pinnedSkills: skillsSnap,
          syncHostContext: limit > 0, hostContextLimit: limit, hostContextTurns: limit > 0 ? hostSnap.turns : [],
          selectedSnippet: quoteSnap, cascadeId: hostSnap.cascadeId, windowTitle: hostSnap.windowTitle, workspaceRoot: getExplicitWs() || resolvedWorkspace,
          candidateWorkspace: hostSnap.candidateWorkspace, enableTools: true, writeMode,
        },
        {
          onChunk: (chunk) => {
            if (!chunk || typeof chunk !== 'object') return;
            const prevVer = assistantMsg.__toolsVer;
            ex.applyWireChunkToMsg(assistantMsg, chunk);
            if (messages === threadMsgs) patchMessageInPlace(assistantMsg);
            if (assistantMsg.__toolsVer !== prevVer) syncPillUI();
          },
        }
      );

      if (activeStreamId === streamId) activeStreamId = '';
      const wasStopped = cancelledStreams.delete(streamId) || /cancelled by user|aborted|stopped by user/i.test(String(res?.error || ''));
      assistantMsg.streaming = false;
      if (res && res.ok) {
        assistantMsg.content = res.content || assistantMsg.content;
        assistantMsg.reasoning = res.reasoning || assistantMsg.reasoning;
        if (Array.isArray(res.toolEvents)) { assistantMsg.toolEvents = res.toolEvents; assistantMsg.__toolsVer = (assistantMsg.__toolsVer || 0) + 1; }
        assistantMsg.latencyMs = res.latencyMs;
        if (res.usage) assistantMsg.usage = res.usage;
        if (res.compaction) ex.insertCompactionCheckpoint?.(threadMsgs, res.compaction, 1);
        if (res.workspaceRoot && threadKey === activeThreadKey && !getExplicitWs()) resolvedWorkspace = res.workspaceRoot;
        if (!drawerEl || drawerEl.hidden) hasUnreadBg = true;
      } else if (wasStopped) {
        assistantMsg.stopped = true;
      } else {
        const errTxt = res?.error || 'Request failed';
        assistantMsg.error = true; assistantMsg.errorText = errTxt;
        assistantMsg.content = assistantMsg.content ? `${assistantMsg.content}\n\n[Error] ${errTxt}` : `[Error] ${errTxt}`;
        if (!drawerEl || drawerEl.hidden) hasUnreadBg = true;
      }
      if (!activeStreamId) setSendBtnStop(false);
      if (messages === threadMsgs) res?.compaction ? renderAllMessages() : patchMessageInPlace(assistantMsg);
      if (epochSnap === threadEpoch || threadKey !== activeThreadKey) sessionVault?.save(threadKey, threadMsgs);
      if (deferredCascadeId !== null && !activeStreamId) syncThreadForCascade(deferredCascadeId);
      syncComposerControls();
    }

    const hideDrawer = () => { closePopover(); if (drawerEl) { drawerEl.hidden = true; dockCtl?.syncVisibility?.(); syncPillUI(); } };
    function openDrawerWithModel(modelId) {
      if (modelId) {
        state.activeModelId = modelId;
        const found = (state.models || []).find((m) => m.id === modelId);
        if (found?.reasoningEffort) currentEffort = found.reasoningEffort;
        void bridge.call('select-active', { id: modelId });
      }
      hasUnreadBg = false; ensureDrawer(); drawerEl.hidden = false; dockCtl?.syncVisibility?.(); syncPillUI();
      void refreshEnvAndWorkspace(false); syncComposerControls();
      try { drawerTaEl?.focus?.(); } catch {}
    }

    function cleanupLegacyDropdownSection() {
      try { doc.querySelectorAll?.('[data-testid="prism-custom-models-dropdown-sec"]')?.forEach?.((n) => n.remove()); } catch {}
    }

    const getPillLiveStatus = () => {
      if (messages.some((m) => m?.toolEvents?.some((e) => e.status === 'pending-approval'))) return 'approval';
      if (activeStreamId || messages.some((m) => m?.streaming)) return 'streaming';
      if (hasUnreadBg && (!drawerEl || drawerEl.hidden)) return messages[messages.length - 1]?.error ? 'error' : 'unread';
      return '';
    };

    let cachedPillEl = null;
    function syncPillUI() {
      if (destroyed) return;
      const enabled = getEnabledModels();
      const hasConfigured = enabled.length > 0 || (state.providers || []).length > 0 || (state.models || []).length > 0;
      const existingPill = (cachedPillEl && cachedPillEl.isConnected !== false && cachedPillEl.parentElement)
        ? cachedPillEl
        : doc.querySelector?.('[data-testid="prism-custom-model-pill"]');
      if (!hasConfigured) { existingPill?.remove?.(); cachedPillEl = null; return; }
      const active = getActiveModel(), copy = getCopy(doc), labelTxt = active?.displayName || copy.noModels, liveSt = getPillLiveStatus();
      const sig = `${active?.id || ''}:${labelTxt}:${active?.brand || ''}:${liveSt}`;
      if (existingPill && existingPill.parentElement && existingPill.getAttribute('data-cm-sig') === sig) { cachedPillEl = existingPill; return; }
      const footer = existingPill?.parentElement || ex.findHostComposerFooter?.(doc);
      if (!footer) return;
      let pill = existingPill;
      if (!pill) {
        pill = mk(doc, 'button', 'ag-cm-pill'); pill.type = 'button'; pill.setAttribute('data-testid', 'prism-custom-model-pill');
        pill.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (!getActiveModel()) return openManagerModal('');
          const wasBuilt = Boolean(drawerEl?.parentElement);
          ensureDrawer();
          if (!drawerEl.hidden) return hideDrawer();
          hasUnreadBg = false; drawerEl.hidden = false; dockCtl?.syncVisibility?.(); syncPillUI();
          if (wasBuilt) { void refreshEnvAndWorkspace(false); syncComposerControls(); }
          try { drawerTaEl?.focus?.(); } catch {}
        });
        pill.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); openManagerModal(state.activeModelId); });
        footer.appendChild(pill);
      }
      cachedPillEl = pill;
      if (pill.getAttribute('data-cm-sig') !== sig) {
        pill.setAttribute('data-cm-sig', sig); pill.replaceChildren();
        const dot = liveSt ? mk(doc, 'span', 'ag-cm-pill-dot') : null;
        if (dot) dot.setAttribute('data-st', liveSt);
        ap(pill, createBrandSvg(doc, active?.brand || 'custom', 13), mk(doc, 'span', 'ag-cm-pill-txt', labelTxt), dot);
      }
    }

    function scheduleDomSync(immediate = false) {
      if (destroyed || syncScheduled) return;
      if (!immediate && cachedPillEl && cachedPillEl.isConnected !== false && cachedPillEl.parentElement && (!drawerEl || drawerEl.hidden) && !doc.getElementById?.('ag-cs-settings-sec')) return;
      syncScheduled = true;
      const minGap = drawerEl && !drawerEl.hidden ? 900 : 180;
      const delay = immediate ? 0 : Math.max(0, minGap - (Date.now() - lastDomSyncAt));
      const run = () => {
        syncScheduled = false;
        lastDomSyncAt = Date.now();
        if (destroyed) return;
        syncPillUI();
        if (drawerEl && !drawerEl.hidden) void refreshEnvAndWorkspace(false);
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
        if (drawerEl && !drawerEl.hidden && doc.activeElement === drawerTaEl && !sel) return hideDrawer();
        openWithContext({ quote: sel || '' }); return;
      }
      if (ev.key === 'Escape') {
        if (doc.querySelector?.('[data-testid="prism-custom-models-modal"]')) return (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.closeModal?.();
        if (openPopoverKind) closePopover();
        else if (drawerEl && !drawerEl.hidden) {
          if (dockCtl?.isDocked?.() && doc.activeElement === drawerTaEl) { try { drawerTaEl.blur?.(); } catch {} }
          else hideDrawer();
        }
      }
    };
    const onGlobalPointerDown = (ev) => {
      if (!openPopoverKind || !popoverEl || popoverEl.hidden) return;
      const t = ev?.target;
      if (!t || typeof t.closest !== 'function') return;
      if ([popoverEl, modelPillBtn, effortPillBtn, skillBtnEl, wsBtnEl, histBtnEl, ctxChipEl].some((b) => b?.contains?.(t))) return;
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

    onDispatchedTaskEvent = ex.createDispatchedTaskTracker?.({
      getMessages: () => messages, getThread: () => ({ key: activeThreadKey, msgs: messages }),
      getViewCtx: () => {
        const meta = getHostMetaFast();
        if (meta.cascadeId && meta.cascadeId !== activeThreadKey && !activeStreamId) syncThreadForCascade(meta.cascadeId);
        return { key: activeThreadKey, msgs: messages, ws: getExplicitWs() || resolvedWorkspace, meta };
      },
      getVault: () => sessionVault,
      openDrawer: () => openDrawerWithModel(''), renderAll: renderAllMessages, patchOne: patchMessageInPlace,
      saveVault: (k, m) => { const tk = k || activeThreadKey; if (tk === activeThreadKey && m && m !== messages) return; sessionVault?.save(tk, m || messages); }, getCopy: () => getCopy(doc),
      onStatusChange: (kind) => {
        if (kind === 'done' && (!drawerEl || drawerEl.hidden)) hasUnreadBg = true;
        syncPillUI();
        if (kind === 'done') syncComposerControls();
      },
    }) || (() => {});

    return {
      sync: () => { ensureStyle(); void refreshFromDaemon(); scheduleDomSync(true); },
      applyState, getState: () => state, openDrawer: openDrawerWithModel, closeDrawer: hideDrawer, openWithContext, openManager: openManagerModal, onDispatchedTaskEvent,
      getDebugState: () => ({ destroyed, drawerOpen: Boolean(drawerEl && !drawerEl.hidden), count: (state.models || []).length, activeModelId: state.activeModelId }),
      destroy: () => {
        destroyed = true; undoBanner?.hide?.();
        for (const t of [selTimer, fileTrigTimer]) if (t) clearTimeout(t);
        selTimer = fileTrigTimer = 0;
        if (patchRaf) { win.cancelAnimationFrame?.(patchRaf); patchRaf = 0; }
        pendingPatchMsgs.clear(); observer?.disconnect?.(); observer = null; dockCtl?.cleanup?.();
        for (const [e, fn] of [['keydown', onGlobalKeyDown], ['pointerdown', onGlobalPointerDown], ['selectionchange', onSelectionChange]]) doc.removeEventListener?.(e, fn);
        if (activeStreamId) { const s = activeStreamId; activeStreamId = ''; void bridge.call('cancel-chat', { streamId: s }); }
        bridge.dispose(); doc.getElementById?.(STYLE_ID)?.remove?.();
        doc.querySelectorAll?.('[data-ag-prism-cm-owned="1"]')?.forEach?.((n) => n.remove());
      },
    };
  }

  G.__agPrismCustomModelsFactory = createCustomModelsController;
  if (!G.__agPrismCustomModelsDisableAutoBoot && typeof document !== 'undefined' && document) {
    try { G.__agPrismCustomModels?.destroy?.(); } catch {}
    G.__agPrismCustomModels = createCustomModelsController({ window: G, document });
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
