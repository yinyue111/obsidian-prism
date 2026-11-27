// Obsidian Prism — Channel 17 Custom Models Client (Claude/Codex Unified Composer, Thinking Effort & AGY Skills)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe).
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const BINDING_NAME = '__agPrismCustomModelsCall';
  const CTX_LIMIT_STEPS = [8, 16, 4, 0];
  const EFFORT_KEYS = ['off', 'low', 'medium', 'high', 'xhigh'];

  function createRpcBridge(win) {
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
        const fn = win[BINDING_NAME] || G[BINDING_NAME];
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
    return { call, resolve, onChunk, dispose, isOnline: () => typeof (win[BINDING_NAME] || G[BINDING_NAME]) === 'function' };
  }

  function createCustomModelsController(ctx = {}) {
    const win = ctx.window || G;
    const doc = ctx.document || win.document;
    const cb = win.__agPrismCustomModelsContextBridge || G.__agPrismCustomModelsContextBridge;
    if (!doc || !cb || !cb.ui) return null;
    const { STYLE_ID, CLIENT_CSS, fmt, getCopy, mk, createBrandSvg, renderFormattedContent, renderToolEvents } = cb.ui;

    const bridge = createRpcBridge(win);
    win.__agPrismCustomModelsBridge = bridge;
    G.__agPrismCustomModelsBridge = bridge;

    let destroyed = false;
    let state = { activeModelId: '', providers: [], models: [], presets: [], protocols: [] };
    let messages = [];
    let activeStreamId = '';
    let hostSyncLimitIdx = 0;
    let useAgyPrompt = true;
    let writeMode = 'confirm'; // 'confirm' | 'auto'
    let currentEffort = 'high';
    let explicitWorkspace = '';
    let resolvedWorkspace = '';
    let lastProbedCascadeId = '';
    let availableSkills = [];
    let pinnedSkills = [];
    let liveSelection = '';
    let attachedQuote = '';
    let openPopoverKind = ''; // '' | 'model' | 'effort' | 'skill'

    let drawerEl = null, drawerBodyEl = null, drawerTaEl = null, drawerSendBtn = null;
    let wsBtnEl = null, agyChipEl = null, ctxChipEl = null, skillBtnEl = null, quoteChipEl = null;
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

    function openManagerModal(editId) {
      closePopover();
      const ui = win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi;
      ui?.openModal?.({ state, editId: editId || '' });
    }

    function closeHostModelDropdown() {
      try {
        const panel = doc.querySelector('[data-testid="model-selector-panel"]');
        if (panel && typeof win.KeyboardEvent === 'function') {
          doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
    }

    function getHostSnapshot() {
      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx] || 0;
      return cb.extractMainConversationSnapshot(doc, win, Math.max(limit, 1));
    }

    async function refreshEnvAndWorkspace(force = false) {
      if (!bridge.isOnline()) return;
      const snap = getHostSnapshot();
      if (!force && resolvedWorkspace && snap.cascadeId === lastProbedCascadeId && availableSkills.length > 0 && !explicitWorkspace) {
        return;
      }
      lastProbedCascadeId = snap.cascadeId;
      const res = await bridge.call('list-skills', {
        explicitWorkspace,
        candidateWorkspace: snap.candidateWorkspace,
        cascadeId: snap.cascadeId,
      });
      if (res && res.ok) {
        if (res.workspaceRoot) resolvedWorkspace = res.workspaceRoot;
        if (Array.isArray(res.skills)) availableSkills = res.skills;
      }
      syncComposerControls();
    }

    function closePopover() {
      openPopoverKind = '';
      if (popoverEl) popoverEl.hidden = true;
    }

    function openPopover(kind) {
      if (!popoverEl) return;
      if (openPopoverKind === kind && !popoverEl.hidden) {
        closePopover();
        return;
      }
      openPopoverKind = kind;
      popoverEl.replaceChildren();
      const copy = getCopy(doc);

      if (kind === 'model') {
        const active = getActiveModel();
        const enabled = getEnabledModels();
        const groups = new Map();
        for (const m of enabled) {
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
        searchInp.style.borderBottom = '1px solid rgba(148,163,184,.18)';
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
      if (ctxChipEl) {
        ctxChipEl.textContent = limit > 0 ? fmt(copy.ctxOn, [limit, snap.turns.length]) : copy.ctxOff;
        ctxChipEl.setAttribute('data-on', limit > 0 ? '1' : '0');
      }
      if (quoteChipEl) {
        if (attachedQuote) {
          quoteChipEl.hidden = false;
          quoteChipEl.setAttribute('data-on', '1');
          quoteChipEl.textContent = fmt(copy.quotedTag, [attachedQuote.length]);
        } else if (liveSelection) {
          quoteChipEl.hidden = false;
          quoteChipEl.setAttribute('data-on', '0');
          quoteChipEl.textContent = fmt(copy.quoteSel, [liveSelection.length]);
        } else {
          quoteChipEl.hidden = true;
        }
      }
      if (pinnedSkillsWrap) {
        pinnedSkillsWrap.replaceChildren();
        for (const sName of pinnedSkills) {
          const c = mk(doc, 'button', 'ag-cm-chip', `/${sName} ×`);
          c.type = 'button';
          c.setAttribute('data-on', '1');
          c.addEventListener('click', () => {
            pinnedSkills = pinnedSkills.filter((x) => x !== sName);
            syncComposerControls();
          });
          pinnedSkillsWrap.appendChild(c);
        }
      }
      if (modelPillBtn) {
        modelPillBtn.replaceChildren();
        modelPillBtn.appendChild(createBrandSvg(doc, active?.brand || 'custom', 13));
        modelPillBtn.appendChild(mk(doc, 'span', 'ag-cm-pill-txt', active ? active.displayName : copy.noModels));
        modelPillBtn.appendChild(mk(doc, 'span', '', '▾'));
      }
      if (effortPillBtn) {
        effortPillBtn.textContent = `${copy.effLabels[currentEffort] || currentEffort} ▾`;
      }
      if (modePillBtn) {
        modePillBtn.textContent = writeMode === 'auto' ? `⚡ ${copy.modeAuto}` : `🛡 ${copy.modeConfirm}`;
        modePillBtn.setAttribute('data-on', writeMode === 'auto' ? '1' : '0');
      }
    }

    function ensureDrawer() {
      if (drawerEl && drawerEl.parentElement) return drawerEl;
      const copy = getCopy(doc);
      drawerEl = mk(doc, 'aside', 'ag-cm-drawer');
      drawerEl.id = 'ag-prism-custom-models-drawer';
      drawerEl.setAttribute('data-testid', 'prism-custom-models-drawer');
      drawerEl.hidden = true;

      // Minimalist Claude/Codex Header
      const hd = mk(doc, 'div', 'ag-cm-dr-hd');
      const hdLeft = mk(doc, 'div', 'ag-cm-hd-left');
      wsBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.wsUnset);
      wsBtnEl.type = 'button';
      wsBtnEl.addEventListener('click', () => {
        if (typeof win.prompt !== 'function') return;
        const val = win.prompt(copy.wsPrompt, explicitWorkspace || resolvedWorkspace || '');
        if (val !== null) {
          explicitWorkspace = val.trim();
          void refreshEnvAndWorkspace(true);
        }
      });
      agyChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      agyChipEl.type = 'button';
      agyChipEl.addEventListener('click', () => { useAgyPrompt = !useAgyPrompt; syncComposerControls(); });
      hdLeft.appendChild(wsBtnEl);
      hdLeft.appendChild(agyChipEl);

      const hdRight = mk(doc, 'div', 'ag-cm-hd-right');
      const clrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.newChat);
      clrBtn.type = 'button';
      clrBtn.addEventListener('click', () => { messages = []; renderDrawerMessages(); });
      const mgrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.manage);
      mgrBtn.type = 'button';
      mgrBtn.addEventListener('click', () => openManagerModal(state.activeModelId));
      const closeBtn = mk(doc, 'button', 'ag-cm-icon-btn', '✕');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => { closePopover(); drawerEl.hidden = true; });
      hdRight.appendChild(clrBtn);
      hdRight.appendChild(mgrBtn);
      hdRight.appendChild(closeBtn);
      hd.appendChild(hdLeft);
      hd.appendChild(hdRight);

      drawerBodyEl = mk(doc, 'div', 'ag-cm-dr-body');
      drawerBodyEl.addEventListener('click', () => closePopover());

      // Unified Claude / Codex Bottom Composer Card
      const compWrap = mk(doc, 'div', 'ag-cm-comp-wrap');
      popoverEl = mk(doc, 'div', 'ag-cm-pop');
      popoverEl.hidden = true;

      const compBox = mk(doc, 'div', 'ag-cm-comp-box');
      const ctxBar = mk(doc, 'div', 'ag-cm-ctx-bar');

      ctxChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      ctxChipEl.type = 'button';
      ctxChipEl.addEventListener('click', () => {
        hostSyncLimitIdx = (hostSyncLimitIdx + 1) % CTX_LIMIT_STEPS.length;
        syncComposerControls();
      });

      skillBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.pickSkill);
      skillBtnEl.type = 'button';
      skillBtnEl.addEventListener('click', () => openPopover('skill'));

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
      ctxBar.appendChild(pinnedSkillsWrap);
      ctxBar.appendChild(quoteChipEl);

      drawerTaEl = mk(doc, 'textarea', 'ag-cm-ta');
      drawerTaEl.placeholder = copy.placeholder;
      drawerTaEl.addEventListener('focus', () => closePopover());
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
      modePillBtn.addEventListener('click', () => {
        writeMode = writeMode === 'confirm' ? 'auto' : 'confirm';
        syncComposerControls();
      });

      barLeft.appendChild(modelPillBtn);
      barLeft.appendChild(effortPillBtn);
      barLeft.appendChild(modePillBtn);

      drawerSendBtn = mk(doc, 'button', 'ag-cm-send-round', '↑');
      drawerSendBtn.type = 'button';
      drawerSendBtn.addEventListener('click', () => { void handleSendOrStop(); });

      compBar.appendChild(barLeft);
      compBar.appendChild(drawerSendBtn);

      compBox.appendChild(ctxBar);
      compBox.appendChild(drawerTaEl);
      compBox.appendChild(compBar);
      compWrap.appendChild(popoverEl);
      compWrap.appendChild(compBox);

      drawerEl.appendChild(hd);
      drawerEl.appendChild(drawerBodyEl);
      drawerEl.appendChild(compWrap);
      (doc.body || doc.documentElement).appendChild(drawerEl);

      syncComposerControls();
      renderDrawerMessages();
      void refreshEnvAndWorkspace(false);
      return drawerEl;
    }

    function renderDrawerMessages() {
      if (!drawerBodyEl) return;
      const copy = getCopy(doc);
      drawerBodyEl.replaceChildren();
      if (messages.length === 0) {
        drawerBodyEl.appendChild(mk(doc, 'div', 'ag-cm-empty', copy.emptyHint));
        return;
      }
      for (const msg of messages) {
        const card = mk(doc, 'div', 'ag-cm-msg');
        card.setAttribute('data-role', msg.role);
        if (msg.role === 'assistant') {
          const meta = mk(doc, 'div', 'ag-cm-msg-meta');
          const effTag = msg.effort ? ` · ${copy.effLabels[msg.effort] || msg.effort}` : '';
          meta.appendChild(mk(doc, 'span', '', `${msg.modelLabel || 'Assistant'}${effTag}`));
          if (msg.latencyMs) meta.appendChild(mk(doc, 'span', '', `${msg.latencyMs}ms`));
          card.appendChild(meta);
        }

        if (msg.reasoning) {
          const det = mk(doc, 'details', 'ag-cm-think');
          if (msg.streaming && !msg.content) det.open = true;
          det.appendChild(mk(doc, 'summary', '', copy.thinking));
          det.appendChild(mk(doc, 'div', 'ag-cm-think-body', msg.reasoning));
          card.appendChild(det);
        }

        if (msg.toolEvents?.length) {
          renderToolEvents(doc, card, msg.toolEvents, copy, {
            onApprove: (ev, approved) => { void bridge.call('approve-tool', { approvalId: ev.approvalId, approved }); },
            onUndo: async (ev) => {
              const r = await bridge.call('undo-edit', { undoId: ev.undoId });
              if (r && r.ok) { ev.undone = true; renderDrawerMessages(); }
            },
          });
        }

        const contentBox = mk(doc, 'div', 'ag-cm-msg-content');
        renderFormattedContent(doc, contentBox, msg.content || (msg.streaming ? '...' : ''), copy);
        card.appendChild(contentBox);

        if (msg.role === 'assistant' && !msg.streaming && msg.content && !msg.error) {
          const relayBar = mk(doc, 'div', 'ag-cm-relay-bar');
          const insBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.relayInsert);
          insBtn.type = 'button';
          insBtn.addEventListener('click', () => { cb.injectIntoHostComposer(doc, win, msg.content); });
          const execBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.relayExec);
          execBtn.type = 'button';
          execBtn.addEventListener('click', () => { cb.injectIntoHostComposer(doc, win, `${copy.relayPrefix}${msg.content}`); });
          relayBar.appendChild(insBtn);
          relayBar.appendChild(execBtn);
          card.appendChild(relayBar);
        }
        drawerBodyEl.appendChild(card);
      }
      drawerBodyEl.scrollTop = drawerBodyEl.scrollHeight;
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
      if (!active) { openManagerModal(''); return; }
      const text = String(drawerTaEl?.value || '').trim();
      if (!text) return;
      drawerTaEl.value = '';

      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx];
      const hostSnap = getHostSnapshot();
      const quoteSnap = attachedQuote;
      const skillsSnap = [...pinnedSkills];
      attachedQuote = '';
      syncComposerControls();

      messages.push({ role: 'user', content: text });
      const assistantMsg = { role: 'assistant', modelLabel: active.displayName, effort: currentEffort, content: '', reasoning: '', toolEvents: [], streaming: true };
      messages.push(assistantMsg);
      renderDrawerMessages();

      const streamId = `cm-${Date.now()}`;
      activeStreamId = streamId;
      drawerSendBtn.textContent = '■';
      drawerSendBtn.setAttribute('data-stop', 'true');

      const historyPayload = messages.slice(0, -1).filter((m) => m.content && !m.error).map((m) => ({ role: m.role, content: m.content }));
      const res = await bridge.call(
        'chat-stream',
        {
          id: active.id, streamId, messages: historyPayload, reasoningEffort: currentEffort, useAgyPrompt, pinnedSkills: skillsSnap,
          syncHostContext: limit > 0, hostContextLimit: limit, hostContextTurns: limit > 0 ? hostSnap.turns : [],
          selectedSnippet: quoteSnap, cascadeId: hostSnap.cascadeId, workspaceRoot: explicitWorkspace || resolvedWorkspace,
          candidateWorkspace: hostSnap.candidateWorkspace, enableTools: true, writeMode,
        },
        {
          onChunk: (chunk) => {
            if (!chunk || typeof chunk !== 'object') return;
            if (typeof chunk.content === 'string') assistantMsg.content = chunk.content;
            if (typeof chunk.reasoning === 'string') assistantMsg.reasoning = chunk.reasoning;
            if (Array.isArray(chunk.toolEvents)) assistantMsg.toolEvents = chunk.toolEvents;
            renderDrawerMessages();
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
        assistantMsg.error = true;
        assistantMsg.content = `[Error] ${res?.error || 'Request failed'}`;
      }
      drawerSendBtn.textContent = '↑';
      drawerSendBtn.removeAttribute('data-stop');
      syncComposerControls();
      renderDrawerMessages();
    }

    function openDrawerWithModel(modelId) {
      if (modelId) {
        state.activeModelId = modelId;
        const found = (state.models || []).find((m) => m.id === modelId);
        if (found?.reasoningEffort) currentEffort = found.reasoningEffort;
        void bridge.call('select-active', { id: modelId });
      }
      ensureDrawer();
      syncPillUI();
      drawerEl.hidden = false;
      void refreshEnvAndWorkspace(false);
      syncComposerControls();
      try { drawerTaEl?.focus?.(); } catch {}
    }

    function syncDropdownPanel() {
      if (destroyed) return;
      const panel =
        doc.querySelector?.('[data-testid="model-selector-panel"]') ||
        doc.querySelector?.('[role="listbox"][aria-label*="model" i], .agy-fastpick');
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
      mgrBtn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        closeHostModelDropdown(); openManagerModal(state.activeModelId);
      });
      head.appendChild(mgrBtn);
      sec.appendChild(head);

      if (enabled.length === 0) {
        const emptyBtn = mk(doc, 'button', 'ag-cm-dd-row');
        emptyBtn.type = 'button';
        emptyBtn.setAttribute('data-testid', 'prism-custom-models-add-row');
        emptyBtn.appendChild(createBrandSvg(doc, 'custom', 14));
        emptyBtn.appendChild(mk(doc, 'span', 'ag-cm-dd-name', copy.addPrompt));
        emptyBtn.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          closeHostModelDropdown(); openManagerModal('');
        });
        sec.appendChild(emptyBtn);
        return;
      }

      const active = getActiveModel();
      for (const m of enabled) {
        const row = mk(doc, 'button', 'ag-cm-dd-row');
        row.type = 'button';
        row.setAttribute('role', 'menuitem');
        row.setAttribute('data-custom-model-id', m.id);
        if (active && active.id === m.id) row.setAttribute('data-active', 'true');
        row.appendChild(createBrandSvg(doc, m.brand || 'custom', 14));
        row.appendChild(mk(doc, 'span', 'ag-cm-dd-name', m.displayName));
        row.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', m.providerName || m.provider));
        row.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          closeHostModelDropdown(); openDrawerWithModel(m.id);
        });
        sec.appendChild(row);
      }
    }

    function syncPillUI() {
      if (destroyed) return;
      const enabled = getEnabledModels();
      const existingPill = doc.querySelector?.('[data-testid="prism-custom-model-pill"]');
      if (enabled.length === 0) { existingPill?.remove?.(); return; }
      const footer =
        doc.querySelector?.('[data-testid="composer-footer"]') ||
        doc.querySelector?.('[data-testid="agent-input-footer"]') ||
        doc.querySelector?.('.agy-composer-footer');
      if (!footer) return;
      const active = getActiveModel();
      let pill = existingPill;
      if (!pill) {
        pill = mk(doc, 'button', 'ag-cm-pill');
        pill.type = 'button';
        pill.setAttribute('data-testid', 'prism-custom-model-pill');
        pill.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          ensureDrawer();
          drawerEl.hidden = !drawerEl.hidden;
          if (!drawerEl.hidden) {
            void refreshEnvAndWorkspace(false);
            syncComposerControls();
            try { drawerTaEl?.focus?.(); } catch {}
          }
        });
        pill.addEventListener('contextmenu', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          openManagerModal(state.activeModelId);
        });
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
        syncDropdownPanel();
        syncPillUI();
        if (drawerEl && !drawerEl.hidden) {
          syncComposerControls();
          void refreshEnvAndWorkspace(false);
        }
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
      syncComposerControls();
      scheduleDomSync();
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
        else if (drawerEl && !drawerEl.hidden) drawerEl.hidden = true;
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

    return {
      sync: () => { ensureStyle(); void refreshFromDaemon(); scheduleDomSync(); },
      applyState,
      getState: () => state,
      openDrawer: openDrawerWithModel,
      openManager: openManagerModal,
      getDebugState: () => ({ destroyed, count: (state.models || []).length, activeModelId: state.activeModelId }),
      destroy: () => {
        destroyed = true;
        try { observer?.disconnect?.(); } catch {}
        observer = null;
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
