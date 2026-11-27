// Obsidian Prism — Channel 17 Custom Models Client Controller (Dropdown, Context Copilot, Diff Gate & Relay)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe). Relies on custom-models-context-bridge.js (.ui).
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const BINDING_NAME = '__agPrismCustomModelsCall';
  const CTX_LIMIT_STEPS = [8, 16, 4, 0];

  function createRpcBridge(win) {
    let seq = 1;
    const pending = new Map();
    const streamHandlers = new Map();

    const resolve = (id, res) => {
      const item = pending.get(id);
      if (!item) return;
      pending.delete(id);
      clearTimeout(item.timer);
      streamHandlers.delete(id);
      item.resolve(res);
    };
    const onChunk = (id, chunk) => {
      const fn = streamHandlers.get(id);
      if (typeof fn === 'function') {
        try { fn(chunk); } catch {}
      }
    };
    const call = (action, payload = {}, opts = {}) =>
      new Promise((resolvePromise) => {
        const fn = win[BINDING_NAME] || G[BINDING_NAME];
        if (typeof fn !== 'function') {
          resolvePromise({ ok: false, error: 'Custom Models daemon binding offline' });
          return;
        }
        const id = seq++;
        const timeoutMs = opts.timeoutMs || (action === 'chat-stream' ? 600000 : 30000);
        if (typeof opts.onChunk === 'function') streamHandlers.set(id, opts.onChunk);
        const timer = setTimeout(() => {
          pending.delete(id);
          streamHandlers.delete(id);
          resolvePromise({ ok: false, error: 'RPC request timed out' });
        }, timeoutMs);
        pending.set(id, { resolve: resolvePromise, timer });
        try {
          fn(JSON.stringify({ id, action, payload }));
        } catch (err) {
          clearTimeout(timer);
          pending.delete(id);
          streamHandlers.delete(id);
          resolvePromise({ ok: false, error: String(err && err.message ? err.message : err) });
        }
      });
    const dispose = () => {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.resolve({ ok: false, error: 'disposed' });
      }
      pending.clear();
      streamHandlers.clear();
    };
    win.__agPrismCustomModelsResolve = resolve;
    win.__agPrismCustomModelsOnChunk = onChunk;
    G.__agPrismCustomModelsResolve = resolve;
    G.__agPrismCustomModelsOnChunk = onChunk;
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
    let state = { activeModelId: '', models: [], presets: [], protocols: [] };
    let messages = [];
    let activeStreamId = '';
    let hostSyncLimitIdx = 0; // default 8 turns
    let enableTools = true;
    let writeMode = 'confirm'; // 'confirm' | 'auto'
    let explicitWorkspace = '';
    let resolvedWorkspace = '';
    let lastProbedCascadeId = '';
    let liveSelection = '';
    let attachedQuote = '';

    let drawerEl = null, drawerSelectEl = null, drawerBodyEl = null, drawerTaEl = null;
    let drawerSendBtn = null, drawerStatusEl = null, wsBtnEl = null, modeBtnEl = null;
    let ctxChipEl = null, toolsChipEl = null, quoteChipEl = null;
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

    async function refreshWorkspaceResolution(force = false) {
      if (!bridge.isOnline()) return;
      const snap = getHostSnapshot();
      if (!force && resolvedWorkspace && snap.cascadeId === lastProbedCascadeId && !explicitWorkspace) return;
      lastProbedCascadeId = snap.cascadeId;
      const res = await bridge.call('resolve-workspace', {
        explicitWorkspace,
        candidateWorkspace: snap.candidateWorkspace,
        cascadeId: snap.cascadeId,
      });
      if (res && res.ok && res.workspaceRoot) resolvedWorkspace = res.workspaceRoot;
      syncControlBars();
    }

    function syncControlBars() {
      if (!drawerEl) return;
      const copy = getCopy(doc);
      const limit = CTX_LIMIT_STEPS[hostSyncLimitIdx];
      const snap = limit > 0 ? getHostSnapshot() : { turns: [] };

      if (wsBtnEl) {
        const activeWs = explicitWorkspace || resolvedWorkspace;
        const shortWs = activeWs ? activeWs.replace(/\\/g, '/').split('/').filter(Boolean).pop() || activeWs : '';
        wsBtnEl.textContent = shortWs ? `${copy.wsPrefix}${shortWs}` : copy.wsUnset;
        wsBtnEl.title = activeWs || copy.wsUnset;
      }
      if (modeBtnEl) {
        modeBtnEl.textContent = writeMode === 'auto' ? copy.modeAuto : copy.modeConfirm;
        modeBtnEl.setAttribute('data-on', writeMode === 'auto' ? '1' : '0');
      }
      if (ctxChipEl) {
        ctxChipEl.textContent = limit > 0 ? fmt(copy.ctxOn, [limit, snap.turns.length]) : copy.ctxOff;
        ctxChipEl.setAttribute('data-on', limit > 0 ? '1' : '0');
      }
      if (toolsChipEl) {
        toolsChipEl.textContent = enableTools ? copy.toolsOn : copy.toolsOff;
        toolsChipEl.setAttribute('data-on', enableTools ? '1' : '0');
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
    }

    function ensureDrawer() {
      if (drawerEl && drawerEl.parentElement) return drawerEl;
      const copy = getCopy(doc);
      drawerEl = mk(doc, 'aside', 'ag-cm-drawer');
      drawerEl.id = 'ag-prism-custom-models-drawer';
      drawerEl.setAttribute('data-testid', 'prism-custom-models-drawer');
      drawerEl.hidden = true;

      const hd = mk(doc, 'div', 'ag-cm-dr-hd');
      drawerSelectEl = mk(doc, 'select', 'ag-cm-dr-sel');
      drawerSelectEl.setAttribute('aria-label', copy.drawerTitle);
      drawerSelectEl.addEventListener('change', () => {
        if (drawerSelectEl.value) {
          state.activeModelId = drawerSelectEl.value;
          syncPillUI();
          void bridge.call('select-active', { id: drawerSelectEl.value });
        }
      });

      const mgrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.manage);
      mgrBtn.type = 'button';
      mgrBtn.addEventListener('click', () => openManagerModal(state.activeModelId));

      const clrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.clearChat);
      clrBtn.type = 'button';
      clrBtn.addEventListener('click', () => { messages = []; renderDrawerMessages(); });

      const closeBtn = mk(doc, 'button', 'ag-cm-icon-btn', 'X');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', () => { drawerEl.hidden = true; });

      hd.appendChild(drawerSelectEl);
      hd.appendChild(mgrBtn);
      hd.appendChild(clrBtn);
      hd.appendChild(closeBtn);

      const subbar = mk(doc, 'div', 'ag-cm-subbar');
      wsBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.wsUnset);
      wsBtnEl.type = 'button';
      wsBtnEl.addEventListener('click', () => {
        if (typeof win.prompt !== 'function') return;
        const val = win.prompt(copy.wsPrompt, explicitWorkspace || resolvedWorkspace || '');
        if (val !== null) {
          explicitWorkspace = val.trim();
          void refreshWorkspaceResolution(true);
        }
      });

      modeBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.modeConfirm);
      modeBtnEl.type = 'button';
      modeBtnEl.addEventListener('click', () => {
        writeMode = writeMode === 'confirm' ? 'auto' : 'confirm';
        syncControlBars();
      });
      subbar.appendChild(wsBtnEl);
      subbar.appendChild(modeBtnEl);

      drawerBodyEl = mk(doc, 'div', 'ag-cm-dr-body');

      const ft = mk(doc, 'div', 'ag-cm-dr-ft');
      const ctxBar = mk(doc, 'div', 'ag-cm-ctx-bar');

      ctxChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      ctxChipEl.type = 'button';
      ctxChipEl.setAttribute('data-testid', 'prism-cm-ctx-toggle');
      ctxChipEl.addEventListener('click', () => {
        hostSyncLimitIdx = (hostSyncLimitIdx + 1) % CTX_LIMIT_STEPS.length;
        syncControlBars();
      });

      toolsChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      toolsChipEl.type = 'button';
      toolsChipEl.setAttribute('data-testid', 'prism-cm-tools-toggle');
      toolsChipEl.addEventListener('click', () => {
        enableTools = !enableTools;
        syncControlBars();
      });

      quoteChipEl = mk(doc, 'button', 'ag-cm-chip', '');
      quoteChipEl.type = 'button';
      quoteChipEl.hidden = true;
      quoteChipEl.addEventListener('click', () => {
        if (attachedQuote) attachedQuote = '';
        else if (liveSelection) attachedQuote = liveSelection;
        syncControlBars();
      });

      ctxBar.appendChild(ctxChipEl);
      ctxBar.appendChild(toolsChipEl);
      ctxBar.appendChild(quoteChipEl);

      drawerTaEl = mk(doc, 'textarea', 'ag-cm-ta');
      drawerTaEl.placeholder = copy.placeholder;
      drawerTaEl.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
          ev.preventDefault();
          void handleSendOrStop();
        }
      });

      const bar = mk(doc, 'div', 'ag-cm-ft-bar');
      drawerStatusEl = mk(doc, 'span', 'ag-cm-status', copy.ready);
      drawerSendBtn = mk(doc, 'button', 'ag-cm-send-btn', copy.send);
      drawerSendBtn.type = 'button';
      drawerSendBtn.addEventListener('click', () => { void handleSendOrStop(); });

      bar.appendChild(drawerStatusEl);
      bar.appendChild(drawerSendBtn);
      ft.appendChild(ctxBar);
      ft.appendChild(drawerTaEl);
      ft.appendChild(bar);

      drawerEl.appendChild(hd);
      drawerEl.appendChild(subbar);
      drawerEl.appendChild(drawerBodyEl);
      drawerEl.appendChild(ft);
      (doc.body || doc.documentElement).appendChild(drawerEl);

      syncDrawerHeader();
      syncControlBars();
      renderDrawerMessages();
      void refreshWorkspaceResolution(false);
      return drawerEl;
    }

    function syncDrawerHeader() {
      if (!drawerSelectEl) return;
      const copy = getCopy(doc);
      const enabled = getEnabledModels();
      drawerSelectEl.replaceChildren();
      if (enabled.length === 0) {
        const opt = mk(doc, 'option', '', copy.noModels);
        opt.value = '';
        drawerSelectEl.appendChild(opt);
        return;
      }
      const active = getActiveModel();
      for (const m of enabled) {
        const opt = mk(doc, 'option', '', `${m.displayName} (${m.provider})`);
        opt.value = m.id;
        if (active && active.id === m.id) opt.selected = true;
        drawerSelectEl.appendChild(opt);
      }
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
        const meta = mk(doc, 'div', 'ag-cm-msg-meta');
        meta.appendChild(mk(doc, 'span', '', msg.role === 'user' ? 'You' : msg.modelLabel || 'Assistant'));
        if (msg.latencyMs) meta.appendChild(mk(doc, 'span', '', `${msg.latencyMs}ms`));
        card.appendChild(meta);

        if (msg.reasoning) {
          const det = mk(doc, 'details', 'ag-cm-think');
          if (msg.streaming && !msg.content) det.open = true;
          det.appendChild(mk(doc, 'summary', '', copy.thinking));
          det.appendChild(mk(doc, 'div', 'ag-cm-think-body', msg.reasoning));
          card.appendChild(det);
        }

        if (msg.toolEvents?.length) {
          renderToolEvents(doc, card, msg.toolEvents, copy, {
            onApprove: (ev, approved) => {
              void bridge.call('approve-tool', { approvalId: ev.approvalId, approved });
            },
            onUndo: async (ev) => {
              const r = await bridge.call('undo-edit', { undoId: ev.undoId });
              if (r && r.ok) {
                ev.undone = true;
                renderDrawerMessages();
              }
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
          insBtn.setAttribute('data-testid', 'prism-cm-relay-insert');
          insBtn.addEventListener('click', () => {
            if (cb.injectIntoHostComposer(doc, win, msg.content)) drawerStatusEl.textContent = copy.relayOk;
          });
          const execBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.relayExec);
          execBtn.type = 'button';
          execBtn.setAttribute('data-testid', 'prism-cm-relay-exec');
          execBtn.addEventListener('click', () => {
            if (cb.injectIntoHostComposer(doc, win, `${copy.relayPrefix}${msg.content}`)) drawerStatusEl.textContent = copy.relayOk;
          });
          relayBar.appendChild(insBtn);
          relayBar.appendChild(execBtn);
          card.appendChild(relayBar);
        }
        drawerBodyEl.appendChild(card);
      }
      drawerBodyEl.scrollTop = drawerBodyEl.scrollHeight;
    }

    async function handleSendOrStop() {
      const copy = getCopy(doc);
      if (activeStreamId) {
        const sid = activeStreamId;
        activeStreamId = '';
        await bridge.call('cancel-chat', { streamId: sid });
        drawerSendBtn.textContent = copy.send;
        drawerSendBtn.removeAttribute('data-stop');
        drawerStatusEl.textContent = copy.ready;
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
      attachedQuote = '';
      syncControlBars();

      messages.push({ role: 'user', content: text });
      const assistantMsg = { role: 'assistant', modelLabel: active.displayName, content: '', reasoning: '', toolEvents: [], streaming: true };
      messages.push(assistantMsg);
      renderDrawerMessages();

      const streamId = `cm-${Date.now()}`;
      activeStreamId = streamId;
      drawerSendBtn.textContent = copy.stop;
      drawerSendBtn.setAttribute('data-stop', 'true');
      drawerStatusEl.textContent = copy.streaming;

      const historyPayload = messages
        .slice(0, -1)
        .filter((m) => m.content && !m.error)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await bridge.call(
        'chat-stream',
        {
          id: active.id,
          streamId,
          messages: historyPayload,
          syncHostContext: limit > 0,
          hostContextLimit: limit,
          hostContextTurns: limit > 0 ? hostSnap.turns : [],
          selectedSnippet: quoteSnap,
          cascadeId: hostSnap.cascadeId,
          workspaceRoot: explicitWorkspace || resolvedWorkspace,
          candidateWorkspace: hostSnap.candidateWorkspace,
          enableTools,
          writeMode,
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
        drawerStatusEl.textContent = `${active.displayName} · ${res.latencyMs}ms`;
      } else if (!assistantMsg.content) {
        assistantMsg.error = true;
        assistantMsg.content = `[Error] ${res?.error || 'Request failed'}`;
        drawerStatusEl.textContent = res?.error || 'Error';
      }
      drawerSendBtn.textContent = copy.send;
      drawerSendBtn.removeAttribute('data-stop');
      syncControlBars();
      renderDrawerMessages();
    }

    function openDrawerWithModel(modelId) {
      if (modelId) {
        state.activeModelId = modelId;
        void bridge.call('select-active', { id: modelId });
      }
      ensureDrawer();
      syncDrawerHeader();
      syncPillUI();
      drawerEl.hidden = false;
      void refreshWorkspaceResolution(false);
      syncControlBars();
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
      const sig = `${state.activeModelId}|${enabled.map((m) => `${m.id}:${m.displayName}:${m.brand}`).join(',')}`;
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
        row.appendChild(createBrandSvg(doc, m.brand || 'custom', 15));
        row.appendChild(mk(doc, 'span', 'ag-cm-dd-name', m.displayName));
        row.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', m.provider));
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
            void refreshWorkspaceResolution(false);
            syncControlBars();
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
          syncControlBars();
          void refreshWorkspaceResolution(false);
        }
        const sec = doc.getElementById?.('ag-cs-settings-sec') || doc.getElementById?.('ag-prism-settings-sec');
        if (sec) (win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi)?.mountInSettingsSection?.(sec, { state });
      };
      if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(run);
      else setTimeout(run, 16);
    }

    function applyState(nextState) {
      if (!nextState || typeof nextState !== 'object') return;
      if (Array.isArray(nextState.models)) state.models = nextState.models;
      if (typeof nextState.activeModelId === 'string') state.activeModelId = nextState.activeModelId;
      if (Array.isArray(nextState.presets) && nextState.presets.length > 0) state.presets = nextState.presets;
      if (Array.isArray(nextState.protocols) && nextState.protocols.length > 0) state.protocols = nextState.protocols;
      syncDrawerHeader();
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
      if (ev.key === 'Escape' && drawerEl && !drawerEl.hidden) drawerEl.hidden = true;
    };
    const onSelectionChange = () => {
      if (!drawerEl || drawerEl.hidden) return;
      const selTxt = cb.readMainSelectionText(doc, win) || '';
      if (selTxt !== liveSelection) {
        liveSelection = selTxt;
        syncControlBars();
      }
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
