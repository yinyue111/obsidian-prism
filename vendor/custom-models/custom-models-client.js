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

    let destroyed = false;
    let state = { activeModelId: '', providers: [], models: [], presets: [], protocols: [] };
    let activeThreadKey = 'global';
    let messages = sessionVault ? sessionVault.load('global') : [];
    let activeStreamId = '';
    let hostSyncLimitIdx = 0;
    let useAgyPrompt = true;
    let writeMode = 'confirm';
    let currentEffort = 'high';
    let explicitWorkspace = '';
    let resolvedWorkspace = '';
    let lastProbedCascadeId = '';
    let availableSkills = [];
    let pinnedSkills = [];
    let pendingImages = [];
    let liveSelection = '';
    let attachedQuote = '';
    let openPopoverKind = '';
    let activeTrigger = null;

    let drawerEl = null, dockCtl = null, dockBtnEl = null, drawerBodyEl = null, drawerTaEl = null, drawerSendBtn = null;
    let wsBtnEl = null, agyChipEl = null, ctxChipEl = null, skillBtnEl = null, quoteChipEl = null, imgBarEl = null;
    let pinnedSkillsWrap = null, modelPillBtn = null, effortPillBtn = null, modePillBtn = null, popoverEl = null;
    let observer = null, syncScheduled = false;

    function ensureStyle() {
      if (!doc.head) return;
      let st = doc.getElementById ? doc.getElementById(STYLE_ID) : null;
      if (!st) {
        st = doc.createElement('style');
        st.id = STYLE_ID;
        st.textContent = CLIENT_CSS;
        doc.head.appendChild(st);
      }
    }

    const getEnabledModels = () => (state.models || []).filter((m) => m && m.enabled !== false);
    const getActiveModel = () => {
      const enabled = getEnabledModels();
      return enabled.find((m) => m.id === state.activeModelId) || enabled[0] || null;
    };

    const isScrolledNearBottom = () =>
      !drawerBodyEl || drawerBodyEl.scrollHeight - drawerBodyEl.scrollTop - (drawerBodyEl.clientHeight || 400) < 68;

    function openManagerModal(editId) {
      closePopover();
      (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.openModal?.({ state, editId: editId || '' });
    }

    function closeHostModelDropdown() {
      try {
        if (doc.querySelector('[data-testid="model-selector-panel"]') && typeof win.KeyboardEvent === 'function') {
          doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
    }

    function getHostSnapshot() {
      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx] || 0;
      return cb.extractMainConversationSnapshot(doc, win, Math.max(limit, 1));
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
      const snap = getHostSnapshot();
      syncThreadForCascade(snap.cascadeId);
      if (!bridge.isOnline()) return;
      if (!force && resolvedWorkspace && snap.cascadeId === lastProbedCascadeId && availableSkills.length > 0 && !explicitWorkspace) return;
      lastProbedCascadeId = snap.cascadeId;
      const res = await bridge.call('list-skills', {
        explicitWorkspace,
        candidateWorkspace: snap.candidateWorkspace,
        cascadeId: snap.cascadeId,
        windowTitle: snap.windowTitle,
      });
      if (res && res.ok) {
        if (res.workspaceRoot) resolvedWorkspace = res.workspaceRoot;
        if (Array.isArray(res.skills)) availableSkills = res.skills;
      }
      syncComposerControls();
    }

    function closePopover() {
      openPopoverKind = '';
      activeTrigger = null;
      if (popoverEl) popoverEl.hidden = true;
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
      } else if (trigger.kind === 'file') {
        const snap = getHostSnapshot();
        const res = await bridge.call('quick-files', {
          explicitWorkspace: explicitWorkspace || resolvedWorkspace,
          candidateWorkspace: snap.candidateWorkspace,
          cascadeId: snap.cascadeId,
          windowTitle: snap.windowTitle,
          query: trigger.query,
        });
        const files = res?.files || [];
        if (files.length === 0 || activeTrigger !== trigger) return closePopover();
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
      }
    }

    function openPopover(kind) {
      if (!popoverEl) return;
      if (openPopoverKind === kind && !popoverEl.hidden) return closePopover();
      openPopoverKind = kind;
      activeTrigger = null;
      popoverEl.replaceChildren();
      const copy = getCopy(doc);

      if (kind === 'model') {
        const active = getActiveModel();
        const groups = new Map();
        for (const m of getEnabledModels()) {
          const gName = m.providerName || m.provider || 'Models';
          if (!groups.has(gName)) groups.set(gName, []);
          groups.get(gName).push(m);
        }
        for (const [gName, list] of groups.entries()) {
          popoverEl.appendChild(mk(doc, 'div', 'ag-cm-pop-grp', gName));
          for (const m of list) {
            const it = mk(doc, 'button', 'ag-cm-pop-item');
            it.type = 'button';
            if (active && active.id === m.id) it.setAttribute('data-active', '1');
            const left = mk(doc, 'span', 'ag-cm-hd-left');
            left.appendChild(createBrandSvg(doc, m.brand || 'custom', 14));
            left.appendChild(mk(doc, 'span', 'ag-cm-dd-name', m.displayName));
            it.appendChild(left);
            it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', m.reasoningEffort || 'high'));
            it.addEventListener('click', () => {
              state.activeModelId = m.id;
              currentEffort = m.reasoningEffort || 'high';
              closePopover();
              syncComposerControls();
              syncPillUI();
              void bridge.call('select-active', { id: m.id });
            });
            popoverEl.appendChild(it);
          }
        }
        const mgrRow = mk(doc, 'button', 'ag-cm-pop-item', copy.addPrompt);
        mgrRow.type = 'button';
        mgrRow.addEventListener('click', () => openManagerModal(state.activeModelId));
        popoverEl.appendChild(mgrRow);
      } else if (kind === 'effort') {
        for (const key of EFFORT_KEYS) {
          const it = mk(doc, 'button', 'ag-cm-pop-item');
          it.type = 'button';
          if (currentEffort === key) it.setAttribute('data-active', '1');
          it.appendChild(mk(doc, 'span', '', copy.effLabels[key] || key));
          it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', copy.effDescs[key] || ''));
          it.addEventListener('click', () => {
            currentEffort = key;
            const active = getActiveModel();
            if (active) {
              active.reasoningEffort = key;
              void bridge.call('update-provider-model', { id: active.id, reasoningEffort: key });
            }
            closePopover();
            syncComposerControls();
          });
          popoverEl.appendChild(it);
        }
      } else if (kind === 'skill') {
        const searchInp = mk(doc, 'input', 'ag-cm-ta');
        searchInp.placeholder = copy.skillSearchPh;
        searchInp.style.minHeight = '28px';
        searchInp.style.padding = '4px 8px';
        const listWrap = mk(doc, 'div', '');
        const renderSkills = () => {
          listWrap.replaceChildren();
          const q = String(searchInp.value || '').trim().toLowerCase();
          for (const s of availableSkills) {
            if (q && !s.name.toLowerCase().includes(q) && !s.description.toLowerCase().includes(q)) continue;
            const it = mk(doc, 'button', 'ag-cm-pop-item');
            it.type = 'button';
            const isPinned = pinnedSkills.includes(s.name);
            if (isPinned) it.setAttribute('data-active', '1');
            it.appendChild(mk(doc, 'span', 'ag-cm-dd-name', `${isPinned ? '✓ ' : ''}${s.name}`));
            it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', s.source));
            it.title = s.description;
            it.addEventListener('click', () => {
              if (isPinned) pinnedSkills = pinnedSkills.filter((x) => x !== s.name);
              else if (pinnedSkills.length < 3) pinnedSkills = [...pinnedSkills, s.name];
              closePopover();
              syncComposerControls();
            });
            listWrap.appendChild(it);
          }
        };
        searchInp.addEventListener('input', renderSkills);
        popoverEl.appendChild(searchInp);
        popoverEl.appendChild(listWrap);
        renderSkills();
      }
      popoverEl.hidden = false;
    }

    function syncComposerControls() {
      if (!drawerEl) return;
      const copy = getCopy(doc);
      const active = getActiveModel();
      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx];
      const snap = limit > 0 ? getHostSnapshot() : { turns: [] };

      if (wsBtnEl) {
        const activeWs = explicitWorkspace || resolvedWorkspace;
        const shortWs = activeWs ? activeWs.replace(/\\/g, '/').split('/').filter(Boolean).pop() || activeWs : '';
        wsBtnEl.textContent = shortWs ? `📁 ${shortWs}` : copy.wsUnset;
        wsBtnEl.title = activeWs || copy.wsUnset;
      }
      if (agyChipEl) {
        agyChipEl.textContent = useAgyPrompt ? fmt(copy.agyOn, [availableSkills.length]) : copy.agyOff;
        agyChipEl.setAttribute('data-on', useAgyPrompt ? '1' : '0');
      }
      if (dockBtnEl && dockCtl) {
        dockBtnEl.setAttribute('data-on', dockCtl.isDocked() ? '1' : '0');
      }
      if (ctxChipEl) {
        ctxChipEl.textContent = limit > 0 ? fmt(copy.ctxOn, [limit, snap.turns.length]) : copy.ctxOff;
        ctxChipEl.setAttribute('data-on', limit > 0 ? '1' : '0');
      }
      if (quoteChipEl) {
        if (attachedQuote) {
          quoteChipEl.hidden = false; quoteChipEl.setAttribute('data-on', '1');
          quoteChipEl.textContent = fmt(copy.quotedTag, [attachedQuote.length]);
        } else if (liveSelection) {
          quoteChipEl.hidden = false; quoteChipEl.setAttribute('data-on', '0');
          quoteChipEl.textContent = fmt(copy.quoteSel, [liveSelection.length]);
        } else {
          quoteChipEl.hidden = true;
        }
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
        imgBarEl.replaceChildren();
        imgBarEl.hidden = pendingImages.length === 0;
        pendingImages.forEach((im, idx) => {
          const chip = mk(doc, 'span', 'ag-cm-img-chip');
          const thumb = mk(doc, 'img', 'ag-cm-img-thumb');
          thumb.src = im.dataUrl;
          chip.appendChild(thumb);
          chip.appendChild(mk(doc, 'span', '', '×'));
          chip.addEventListener('click', () => { pendingImages.splice(idx, 1); syncComposerControls(); });
          imgBarEl.appendChild(chip);
        });
      }
      if (modelPillBtn) {
        modelPillBtn.replaceChildren();
        modelPillBtn.appendChild(createBrandSvg(doc, active?.brand || 'custom', 13));
        modelPillBtn.appendChild(mk(doc, 'span', 'ag-cm-pill-txt', active ? active.displayName : copy.noModels));
        modelPillBtn.appendChild(mk(doc, 'span', '', '▾'));
      }
      if (effortPillBtn) effortPillBtn.textContent = `${copy.effLabels[currentEffort] || currentEffort} ▾`;
      if (modePillBtn) {
        modePillBtn.textContent = writeMode === 'auto' ? `⚡ ${copy.modeAuto}` : `🛡 ${copy.modeConfirm}`;
        modePillBtn.setAttribute('data-on', writeMode === 'auto' ? '1' : '0');
      }
    }

    const cardCallbacks = () => ({
      onApprove: (ev, approved) => { void bridge.call('approve-tool', { approvalId: ev.approvalId, approved }); },
      onUndo: async (ev) => {
        const r = await bridge.call('undo-edit', { undoId: ev.undoId });
        if (r && r.ok) { ev.undone = true; renderAllMessages(); sessionVault?.save(activeThreadKey, messages); }
      },
      onRelay: (txt) => { cb.injectIntoHostComposer(doc, win, txt); },
    });

    function renderAllMessages() {
      if (!drawerBodyEl) return;
      const copy = getCopy(doc);
      drawerBodyEl.replaceChildren();
      if (messages.length === 0) {
        drawerBodyEl.appendChild(mk(doc, 'div', 'ag-cm-empty', copy.emptyHint));
        return;
      }
      const cbs = cardCallbacks();
      for (const msg of messages) {
        const card = upsertMessageCard(doc, null, msg, copy, cbs);
        msg.__domCard = card;
        drawerBodyEl.appendChild(card);
      }
      drawerBodyEl.scrollTop = drawerBodyEl.scrollHeight;
    }

    function patchMessageInPlace(msg) {
      if (!drawerBodyEl) return;
      const stickBottom = isScrolledNearBottom();
      const copy = getCopy(doc);
      if (msg.__domCard && msg.__domCard.parentElement === drawerBodyEl) {
        upsertMessageCard(doc, msg.__domCard, msg, copy, cardCallbacks());
      } else {
        renderAllMessages();
        return;
      }
      if (stickBottom) drawerBodyEl.scrollTop = drawerBodyEl.scrollHeight;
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

      const clrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.newChat);
      clrBtn.type = 'button';
      clrBtn.addEventListener('click', () => {
        messages = [];
        sessionVault?.clear(activeThreadKey);
        renderAllMessages();
      });
      const mgrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.manage);
      mgrBtn.type = 'button';
      mgrBtn.addEventListener('click', () => openManagerModal(state.activeModelId));
      const closeBtn = mk(doc, 'button', 'ag-cm-icon-btn', '✕');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => { closePopover(); drawerEl.hidden = true; dockCtl?.syncVisibility?.(); });
      hdRight.appendChild(dockBtnEl);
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
        ex?.extractImagesFromFiles?.(fileInp.files, (im) => {
          if (pendingImages.length < 4) { pendingImages.push(im); syncComposerControls(); }
        });
        fileInp.value = '';
      });
      const imgPickBtn = mk(doc, 'button', 'ag-cm-chip', '+Img');
      imgPickBtn.type = 'button';
      imgPickBtn.addEventListener('click', () => fileInp.click());

      pinnedSkillsWrap = mk(doc, 'span', 'ag-cm-hd-left');
      quoteChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      quoteChipEl.type = 'button';
      quoteChipEl.hidden = true;
      quoteChipEl.addEventListener('click', () => {
        if (attachedQuote) attachedQuote = '';
        else if (liveSelection) attachedQuote = liveSelection;
        syncComposerControls();
      });

      ctxBar.appendChild(ctxChipEl);
      ctxBar.appendChild(skillBtnEl);
      ctxBar.appendChild(imgPickBtn);
      ctxBar.appendChild(fileInp);
      ctxBar.appendChild(pinnedSkillsWrap);
      ctxBar.appendChild(quoteChipEl);

      imgBarEl = mk(doc, 'div', 'ag-cm-img-bar');
      imgBarEl.hidden = true;

      drawerTaEl = mk(doc, 'textarea', 'ag-cm-ta');
      drawerTaEl.placeholder = copy.placeholder;
      drawerTaEl.addEventListener('paste', (ev) => {
        if (ex?.handlePasteImages?.(ev, (im) => { if (pendingImages.length < 4) { pendingImages.push(im); syncComposerControls(); } })) {
          ev.preventDefault?.();
        }
      });
      drawerTaEl.addEventListener('input', () => {
        const trig = ex?.detectComposerTrigger?.(drawerTaEl);
        if (trig) void openTriggerAutocomplete(trig);
        else if (openPopoverKind.startsWith('trigger-')) closePopover();
      });
      drawerTaEl.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
          ev.preventDefault();
          void handleSendOrStop();
        }
      });

      const compBar = mk(doc, 'div', 'ag-cm-comp-bar');
      const barLeft = mk(doc, 'div', 'ag-cm-bar-left');

      modelPillBtn = mk(doc, 'button', 'ag-cm-sel-pill');
      modelPillBtn.type = 'button';
      modelPillBtn.setAttribute('data-testid', 'prism-cm-composer-model-btn');
      modelPillBtn.addEventListener('click', () => openPopover('model'));

      effortPillBtn = mk(doc, 'button', 'ag-cm-sel-pill');
      effortPillBtn.type = 'button';
      effortPillBtn.setAttribute('data-testid', 'prism-cm-composer-effort-btn');
      effortPillBtn.addEventListener('click', () => openPopover('effort'));

      modePillBtn = mk(doc, 'button', 'ag-cm-chip');
      modePillBtn.type = 'button';
      modePillBtn.addEventListener('click', () => { writeMode = writeMode === 'confirm' ? 'auto' : 'confirm'; syncComposerControls(); });

      barLeft.appendChild(modelPillBtn);
      barLeft.appendChild(effortPillBtn);
      barLeft.appendChild(modePillBtn);

      drawerSendBtn = mk(doc, 'button', 'ag-cm-send-round', '↑');
      drawerSendBtn.type = 'button';
      drawerSendBtn.addEventListener('click', () => { void handleSendOrStop(); });

      compBar.appendChild(barLeft);
      compBar.appendChild(drawerSendBtn);

      compBox.appendChild(ctxBar);
      compBox.appendChild(imgBarEl);
      compBox.appendChild(drawerTaEl);
      compBox.appendChild(compBar);
      compWrap.appendChild(popoverEl);
      compWrap.appendChild(compBox);

      drawerEl.appendChild(hd);
      drawerEl.appendChild(drawerBodyEl);
      drawerEl.appendChild(compWrap);
      (doc.body || doc.documentElement).appendChild(drawerEl);

      syncComposerControls();
      renderAllMessages();
      void refreshEnvAndWorkspace(false);
      return drawerEl;
    }

    async function handleSendOrStop() {
      closePopover();
      if (activeStreamId) {
        const sid = activeStreamId;
        activeStreamId = '';
        await bridge.call('cancel-chat', { streamId: sid });
        drawerSendBtn.textContent = '↑';
        drawerSendBtn.removeAttribute('data-stop');
        return;
      }
      const active = getActiveModel();
      if (!active) return openManagerModal('');
      const text = String(drawerTaEl?.value || '').trim();
      if (!text && pendingImages.length === 0) return;
      drawerTaEl.value = '';

      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx];
      const hostSnap = getHostSnapshot();
      const quoteSnap = attachedQuote;
      const skillsSnap = [...pinnedSkills];
      const imgsSnap = pendingImages.splice(0, pendingImages.length);
      attachedQuote = '';
      syncComposerControls();

      messages.push({ role: 'user', content: text || '(Attached image)', images: imgsSnap });
      const assistantMsg = { role: 'assistant', modelLabel: active.displayName, effort: currentEffort, content: '', reasoning: '', toolEvents: [], streaming: true };
      messages.push(assistantMsg);
      renderAllMessages();

      const streamId = `cm-${Date.now()}`;
      activeStreamId = streamId;
      drawerSendBtn.textContent = '■';
      drawerSendBtn.setAttribute('data-stop', 'true');

      const historyPayload = messages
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
            if (typeof chunk.content === 'string') assistantMsg.content = chunk.content;
            if (typeof chunk.reasoning === 'string') assistantMsg.reasoning = chunk.reasoning;
            if (Array.isArray(chunk.toolEvents)) assistantMsg.toolEvents = chunk.toolEvents;
            patchMessageInPlace(assistantMsg);
          },
        }
      );

      activeStreamId = '';
      assistantMsg.streaming = false;
      if (res && res.ok) {
        assistantMsg.content = res.content || assistantMsg.content;
        assistantMsg.reasoning = res.reasoning || assistantMsg.reasoning;
        if (Array.isArray(res.toolEvents)) assistantMsg.toolEvents = res.toolEvents;
        assistantMsg.latencyMs = res.latencyMs;
        if (res.workspaceRoot && !explicitWorkspace) resolvedWorkspace = res.workspaceRoot;
      } else if (!assistantMsg.content) {
        assistantMsg.error = true; assistantMsg.content = `[Error] ${res?.error || 'Request failed'}`;
      }
      drawerSendBtn.textContent = '↑'; drawerSendBtn.removeAttribute('data-stop');
      patchMessageInPlace(assistantMsg); sessionVault?.save(activeThreadKey, messages); syncComposerControls();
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

    function syncDropdownPanel() {
      if (destroyed) return;
      const panel = doc.querySelector?.('[data-testid="model-selector-panel"]') || doc.querySelector?.('[role="listbox"][aria-label*="model" i], .agy-fastpick');
      if (!panel) return;
      const copy = getCopy(doc);
      let sec = panel.querySelector?.('[data-testid="prism-custom-models-dropdown-sec"]');
      if (!sec) {
        sec = mk(doc, 'div', 'ag-cm-dd-sec');
        sec.setAttribute('data-testid', 'prism-custom-models-dropdown-sec');
        panel.appendChild(sec);
      }
      const enabled = getEnabledModels();
      const sig = `${state.activeModelId}|${enabled.map((m) => `${m.id}:${m.displayName}:${m.providerName}`).join(',')}`;
      if (sec.getAttribute('data-cm-sig') === sig) return;
      sec.setAttribute('data-cm-sig', sig);
      sec.replaceChildren();

      const head = mk(doc, 'div', 'ag-cm-dd-head');
      head.appendChild(mk(doc, 'span', '', copy.secTitle));
      const mgrBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copy.manage);
      mgrBtn.type = 'button';
      mgrBtn.setAttribute('data-testid', 'prism-custom-models-manage-btn');
      mgrBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); closeHostModelDropdown(); openManagerModal(state.activeModelId); });
      head.appendChild(mgrBtn);
      sec.appendChild(head);

      if (enabled.length === 0) {
        const emptyBtn = mk(doc, 'button', 'ag-cm-dd-row');
        emptyBtn.type = 'button';
        emptyBtn.setAttribute('data-testid', 'prism-custom-models-add-row');
        emptyBtn.appendChild(createBrandSvg(doc, 'custom', 14));
        emptyBtn.appendChild(mk(doc, 'span', 'ag-cm-dd-name', copy.addPrompt));
        emptyBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); closeHostModelDropdown(); openManagerModal(''); });
        sec.appendChild(emptyBtn);
        return;
      }

      const active = getActiveModel();
      for (const m of enabled) {
        const row = mk(doc, 'button', 'ag-cm-dd-row');
        row.type = 'button'; row.setAttribute('role', 'menuitem'); row.setAttribute('data-custom-model-id', m.id);
        if (active && active.id === m.id) row.setAttribute('data-active', 'true');
        row.appendChild(createBrandSvg(doc, m.brand || 'custom', 14));
        row.appendChild(mk(doc, 'span', 'ag-cm-dd-name', m.displayName));
        row.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', m.providerName || m.provider));
        row.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); closeHostModelDropdown(); openDrawerWithModel(m.id); });
        sec.appendChild(row);
      }
    }

    function syncPillUI() {
      if (destroyed) return;
      const enabled = getEnabledModels();
      const existingPill = doc.querySelector?.('[data-testid="prism-custom-model-pill"]');
      if (enabled.length === 0) { existingPill?.remove?.(); return; }
      const footer = doc.querySelector?.('[data-testid="composer-footer"]') || doc.querySelector?.('[data-testid="agent-input-footer"]') || doc.querySelector?.('.agy-composer-footer');
      if (!footer) return;
      const active = getActiveModel();
      let pill = existingPill;
      if (!pill) {
        pill = mk(doc, 'button', 'ag-cm-pill');
        pill.type = 'button'; pill.setAttribute('data-testid', 'prism-custom-model-pill');
        pill.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          ensureDrawer(); drawerEl.hidden = !drawerEl.hidden; dockCtl?.syncVisibility?.();
          if (!drawerEl.hidden) { void refreshEnvAndWorkspace(false); syncComposerControls(); try { drawerTaEl?.focus?.(); } catch {} }
        });
        pill.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); openManagerModal(state.activeModelId); });
        footer.appendChild(pill);
      }
      const sig = `${active?.id || ''}:${active?.displayName || ''}:${active?.brand || ''}`;
      if (pill.getAttribute('data-cm-sig') !== sig) {
        pill.setAttribute('data-cm-sig', sig);
        pill.replaceChildren();
        pill.appendChild(createBrandSvg(doc, active?.brand || 'custom', 13));
        pill.appendChild(mk(doc, 'span', 'ag-cm-pill-txt', active?.displayName || 'Custom Model'));
      }
    }

    function scheduleDomSync() {
      if (destroyed || syncScheduled) return;
      syncScheduled = true;
      const run = () => {
        syncScheduled = false;
        if (destroyed) return;
        syncDropdownPanel(); syncPillUI();
        if (drawerEl && !drawerEl.hidden) { syncComposerControls(); void refreshEnvAndWorkspace(false); }
        const sec = doc.getElementById?.('ag-cs-settings-sec') || doc.getElementById?.('ag-prism-settings-sec');
        if (sec) (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.mountInSettingsSection?.(sec, { state });
      };
      if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(run);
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
      syncComposerControls(); scheduleDomSync();
      (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.onStateUpdated?.(state);
    }

    async function refreshFromDaemon() {
      if (!bridge.isOnline()) return state;
      const res = await bridge.call('get-state', {});
      if (res && res.ok) applyState(res);
      return state;
    }

    const onGlobalKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        if (openPopoverKind) closePopover();
        else if (drawerEl && !drawerEl.hidden) { drawerEl.hidden = true; dockCtl?.syncVisibility?.(); }
      }
    };
    const onSelectionChange = () => {
      if (!drawerEl || drawerEl.hidden) return;
      const selTxt = cb.readMainSelectionText(doc, win) || '';
      if (selTxt !== liveSelection) { liveSelection = selTxt; syncComposerControls(); }
    };

    ensureStyle();
    if (typeof win.MutationObserver === 'function' && (doc.body || doc.documentElement)) {
      observer = new win.MutationObserver(() => scheduleDomSync());
      observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }
    doc.addEventListener?.('keydown', onGlobalKeyDown);
    doc.addEventListener?.('selectionchange', onSelectionChange);
    void refreshFromDaemon();
    scheduleDomSync();

    const onDispatchedTaskEvent = ex.createDispatchedTaskTracker
      ? ex.createDispatchedTaskTracker({ getMessages: () => messages, openDrawer: () => openDrawerWithModel(''), renderAll: renderAllMessages, patchOne: patchMessageInPlace, saveVault: () => sessionVault?.save(activeThreadKey, messages) })
      : () => {};

    return {
      sync: () => { ensureStyle(); void refreshFromDaemon(); scheduleDomSync(); },
      applyState, getState: () => state, openDrawer: openDrawerWithModel, openManager: openManagerModal, onDispatchedTaskEvent,
      getDebugState: () => ({ destroyed, count: (state.models || []).length, activeModelId: state.activeModelId }),
      destroy: () => {
        destroyed = true;
        try { observer?.disconnect?.(); } catch {}
        observer = null; dockCtl?.cleanup?.();
        doc.removeEventListener?.('keydown', onGlobalKeyDown);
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
