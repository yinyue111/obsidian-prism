// Obsidian Prism — Channel 17 Custom Models Client (Dropdown Integration, Composer Pill & Streaming Drawer)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe), pure ASCII CSS, 9-locale aware.
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const BINDING_NAME = '__agPrismCustomModelsCall';
  const STYLE_ID = 'ag-prism-custom-models-css';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const NO_TR_ATTRS = [
    ['translate', 'no'],
    ['data-no-translate', 'true'],
    ['data-ag-localization-skip', 'true'],
    ['data-agy-no-translate', 'true'],
    ['data-antigravity-zh-skip', '1'],
    ['data-ag-no-i18n', ''],
  ];

  const BRAND_SVG_PATHS = {
    openai:
      'M20.56 10.19c.25-.69.31-1.38.25-2.06-.06-.69-.31-1.38-.63-2a5.1 5.1 0 0 0-5.43-2.44A5.17 5.17 0 0 0 11 2a5.17 5.17 0 0 0-4.81 3.44c-.75.19-1.38.5-2 .88a5.2 5.2 0 0 0-2 4.62c.12 1.06.5 2.06 1.25 2.88-.25.69-.31 1.38-.25 2.06.06.69.31 1.38.63 2a5.1 5.1 0 0 0 5.43 2.44c.5.5 1.06.94 1.69 1.25.62.31 1.31.43 2.06.43a5.17 5.17 0 0 0 4.81-3.44c.75-.19 1.38-.5 1.94-.88a5.2 5.2 0 0 0 2-4.62c-.13-1.06-.5-2.06-1.19-2.87ZM12 8.5l3.2 1.85v3.7L12 15.9l-3.2-1.85v-3.7L12 8.5Z',
    claude:
      'M12 2.25l1.95 5.85 5.85-1.95-3.9 4.88L21.75 12l-5.85 1.95 1.95 5.85-4.88-3.9L12 21.75l-1.95-5.85-5.85 1.95 3.9-4.88L2.25 12l5.85-1.95-1.95-5.85 4.88 3.9L12 2.25Z',
    gemini:
      'M24 12.02c-6.44.39-11.59 5.54-11.98 11.98h-.04C11.59 17.56 6.44 12.41 0 12.02v-.04C6.44 11.59 11.59 6.44 11.98 0h.04c.39 6.44 5.54 11.59 11.98 11.98v.04Z',
    deepseek:
      'M4.5 11.5c0-4.14 3.58-7.5 8-7.5 3.42 0 6.34 2.01 7.48 4.85l2.52-.85-1.2 3.6c.13.45.2.92.2 1.4 0 4.14-3.58 7.5-8 7.5-4.42 0-8-3.36-8-7.5Zm5.5-1a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z',
    qwen:
      'M12 2L20.66 7v10L12 22 3.34 17V7L12 2Zm0 3.2L6.1 8.6v6.8L12 18.8l5.9-3.4V8.6L12 5.2Zm0 3.3a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Z',
    ollama:
      'M8 3.5a2.5 2.5 0 0 1 2.45 2h3.1a2.5 2.5 0 0 1 4.45 1.55v2.2A5.5 5.5 0 0 1 19.5 13v4.5A3.5 3.5 0 0 1 16 21H8a3.5 3.5 0 0 1-3.5-3.5V13A5.5 5.5 0 0 1 6 9.25v-2.2A2.5 2.5 0 0 1 8 3.5Zm1.5 8a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm5 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z',
    mistral:
      'M3 4h4v4H3V4Zm14 0h4v4h-4V4ZM3 9h8v4H3V9Zm10 0h8v4h-8V9ZM3 14h4v6H3v-6Zm7 0h4v4h-4v-4Zm7 0h4v6h-4v-6Z',
    openrouter:
      'M4 7h6l4 5-4 5H4l4-5-4-5Zm9 0h7v3h-5l-2-3Zm-2 10 2-3h5v3h-7Z',
    custom:
      'M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.86L12 17.77 5.82 21 7 14.14 2 9.27l7.1-1.01L12 2Z',
  };

  const CLIENT_CSS = [
    '.ag-cm-dd-sec{margin-top:6px;padding-top:6px;border-top:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:2px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dd-sec{border-top-color:rgba(15,23,42,.12);}',
    '.ag-cm-dd-head{display:flex;align-items:center;justify-content:space-between;padding:3px 8px 4px;font-size:11px;font-weight:600;letter-spacing:.02em;color:var(--muted-foreground,#94A3B8);}',
    '.ag-cm-dd-mgr-btn{border:1px solid rgba(148,163,184,.24);background:rgba(148,163,184,.08);color:var(--foreground,#F2F2F5);border-radius:5px;padding:1px 7px;font-size:10.5px;font-weight:500;cursor:pointer;line-height:1.5;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dd-mgr-btn{background:rgba(15,23,42,.05);color:#0F172A;border-color:rgba(15,23,42,.15);}',
    '.ag-cm-dd-mgr-btn:hover{border-color:var(--primary,#669DF6);color:var(--primary,#669DF6);}',
    '.ag-cm-dd-row{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:0;border-radius:6px;background:transparent;color:var(--foreground,#F2F2F5);font-size:12.5px;text-align:left;cursor:pointer;transition:background-color .14s ease;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dd-row{color:#0F172A;}',
    '.ag-cm-dd-row:hover{background:rgba(148,163,184,.13);}',
    'html[data-ag-cs-theme="light"] .ag-cm-dd-row:hover{background:rgba(15,23,42,.06);}',
    '.ag-cm-dd-row[data-active="true"]{background:rgba(102,157,246,.14);font-weight:600;}',
    '.ag-cm-dd-glyph{width:15px;height:15px;flex:0 0 15px;display:inline-flex;align-items:center;justify-content:center;color:var(--primary,#669DF6);}',
    '.ag-cm-dd-name{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ag-cm-dd-tag{font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(148,163,184,.14);color:var(--muted-foreground,#94A3B8);flex:0 0 auto;}',
    '.ag-cm-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;margin-left:4px;border-radius:999px;border:1px solid rgba(102,157,246,.32);background:rgba(102,157,246,.1);color:var(--foreground,#F2F2F5);font-size:11.5px;font-weight:500;cursor:pointer;max-width:190px;white-space:nowrap;}',
    'html[data-ag-cs-theme="light"] .ag-cm-pill{color:#0F172A;background:rgba(59,130,246,.09);border-color:rgba(59,130,246,.28);}',
    '.ag-cm-pill:hover{background:rgba(102,157,246,.18);border-color:var(--primary,#669DF6);}',
    '.ag-cm-pill-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ag-cm-drawer{position:fixed;top:44px;right:12px;bottom:12px;width:min(440px,calc(100vw - 24px));z-index:2147483600;display:flex;flex-direction:column;border-radius:12px;border:1px solid rgba(148,163,184,.24);background:var(--ag-cs-tonal-2,#111319);color:var(--foreground,#F2F2F5);box-shadow:0 20px 48px rgba(0,0,0,.48);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-drawer{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.15);box-shadow:0 16px 40px rgba(15,23,42,.16);}',
    '.ag-cm-drawer[hidden]{display:none!important;}',
    '.ag-cm-dr-hd{display:flex;align-items:center;gap:6px;padding:9px 11px;border-bottom:1px solid rgba(148,163,184,.18);background:rgba(148,163,184,.05);}',
    '.ag-cm-dr-sel{flex:1 1 auto;min-width:110px;height:28px;padding:0 8px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-1,#161922);color:inherit;font-size:12px;font-weight:600;outline:0;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dr-sel{background:#F8FAFC;color:#0F172A;border-color:rgba(15,23,42,.18);}',
    '.ag-cm-icon-btn{height:27px;padding:0 8px;border-radius:6px;border:1px solid rgba(148,163,184,.22);background:transparent;color:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap;}',
    '.ag-cm-icon-btn:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.1);}',
    '.ag-cm-dr-body{flex:1 1 auto;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;font-size:13px;line-height:1.58;}',
    '.ag-cm-empty{margin:auto;text-align:center;padding:24px 16px;color:var(--muted-foreground,#94A3B8);font-size:12.5px;max-width:300px;}',
    '.ag-cm-msg{display:flex;flex-direction:column;gap:5px;padding:9px 11px;border-radius:9px;border:1px solid rgba(148,163,184,.15);word-break:break-word;}',
    '.ag-cm-msg[data-role="user"]{align-self:flex-end;max-width:88%;background:rgba(102,157,246,.14);border-color:rgba(102,157,246,.28);}',
    '.ag-cm-msg[data-role="assistant"]{align-self:stretch;background:rgba(148,163,184,.06);}',
    'html[data-ag-cs-theme="light"] .ag-cm-msg[data-role="assistant"]{background:#F8FAFC;border-color:rgba(15,23,42,.1);}',
    '.ag-cm-msg-meta{font-size:10.5px;color:var(--muted-foreground,#94A3B8);display:flex;justify-content:space-between;gap:8px;}',
    '.ag-cm-think{border-left:2px solid rgba(148,163,184,.35);padding-left:8px;margin-bottom:4px;font-size:11.5px;color:var(--muted-foreground,#94A3B8);}',
    '.ag-cm-think summary{cursor:pointer;user-select:none;font-weight:500;}',
    '.ag-cm-think-body{white-space:pre-wrap;margin-top:4px;max-height:200px;overflow-y:auto;}',
    '.ag-cm-text{white-space:pre-wrap;}',
    '.ag-cm-code-wrap{margin:4px 0;border-radius:7px;border:1px solid rgba(148,163,184,.22);background:rgba(0,0,0,.28);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-code-wrap{background:#F1F5F9;border-color:rgba(15,23,42,.12);}',
    '.ag-cm-code-hd{display:flex;align-items:center;justify-content:space-between;padding:3px 8px;font-size:10.5px;color:var(--muted-foreground,#94A3B8);border-bottom:1px solid rgba(148,163,184,.14);}',
    '.ag-cm-code-pre{margin:0;padding:8px 10px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.45;white-space:pre;}',
    '.ag-cm-dr-ft{padding:9px 11px;border-top:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:6px;}',
    '.ag-cm-ta{width:100%;min-height:60px;max-height:150px;resize:vertical;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-1,#161922);color:inherit;font-size:12.5px;font-family:inherit;outline:0;box-sizing:border-box;}',
    'html[data-ag-cs-theme="light"] .ag-cm-ta{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.18);}',
    '.ag-cm-ta:focus{border-color:var(--primary,#669DF6);}',
    '.ag-cm-ft-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;}',
    '.ag-cm-status{font-size:11px;color:var(--muted-foreground,#94A3B8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ag-cm-send-btn{height:28px;padding:0 12px;border-radius:6px;border:0;background:var(--primary,#669DF6);color:#090D16;font-size:12px;font-weight:600;cursor:pointer;}',
    '.ag-cm-send-btn[data-stop="true"]{background:#EF4444;color:#FFFFFF;}',
  ].join('\n');

  const UI_COPY = {
    'zh-CN': {
      secTitle: '第三方模型 · Custom Models',
      manage: '管理',
      addPrompt: '+ 接入第三方模型 (OpenAI / Claude / DeepSeek / Ollama...)',
      drawerTitle: '第三方模型直连舱',
      clearChat: '清空',
      close: '关闭',
      emptyHint: '从顶部选择或点击「管理」添加第三方模型，即可在此进行多协议流式对话（主会话 Agent 亦可通过 MCP 调用）。',
      placeholder: '输入消息与当前第三方模型对话 (Enter 发送, Shift+Enter 换行)...',
      send: '发送',
      stop: '停止',
      thinking: '思考过程 (Reasoning)',
      copy: '复制',
      copied: '已复制',
      streaming: '正在流式生成...',
      ready: '直连就绪',
      noModels: '未配置可用模型',
    },
    en: {
      secTitle: 'Custom Models',
      manage: 'Manage',
      addPrompt: '+ Add Custom Model (OpenAI / Claude / DeepSeek / Ollama...)',
      drawerTitle: 'Custom Model Chat',
      clearChat: 'Clear',
      close: 'Close',
      emptyHint: 'Select an enabled third-party model above or click Manage to configure providers. Main Agent can also call them via MCP.',
      placeholder: 'Message custom model (Enter to send, Shift+Enter for newline)...',
      send: 'Send',
      stop: 'Stop',
      thinking: 'Reasoning',
      copy: 'Copy',
      copied: 'Copied',
      streaming: 'Streaming response...',
      ready: 'Ready',
      noModels: 'No enabled models',
    },
  };

  function getCopy(doc) {
    try {
      const raw = String(
        doc?.documentElement?.getAttribute?.('data-ag-cs-lang') ||
          doc?.documentElement?.getAttribute?.('data-ag-prism-lang') ||
          G.navigator?.language ||
          'en'
      ).toLowerCase();
      if (raw.startsWith('zh')) return UI_COPY['zh-CN'];
    } catch {}
    return UI_COPY.en;
  }

  function markOwned(el) {
    if (!el || typeof el.setAttribute !== 'function') return el;
    for (let i = 0; i < NO_TR_ATTRS.length; i++) {
      el.setAttribute(NO_TR_ATTRS[i][0], NO_TR_ATTRS[i][1]);
    }
    el.setAttribute('data-ag-prism-cm-owned', '1');
    return el;
  }

  function mk(doc, tag, cls, txt) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (txt !== undefined && txt !== null) el.textContent = String(txt);
    return markOwned(el);
  }

  function createBrandSvg(doc, brandKey, size = 14) {
    const d = BRAND_SVG_PATHS[brandKey] || BRAND_SVG_PATHS.custom;
    if (typeof doc.createElementNS !== 'function') return mk(doc, 'span', 'ag-cm-dd-glyph', '*');
    const wrap = mk(doc, 'span', 'ag-cm-dd-glyph');
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill-rule', 'evenodd');
    svg.appendChild(path);
    wrap.appendChild(svg);
    return wrap;
  }

  function renderFormattedContent(doc, container, rawText, copyStrings) {
    container.replaceChildren();
    const text = String(rawText || '');
    const fenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
    let lastIdx = 0;
    let match;
    while ((match = fenceRe.exec(text)) !== null) {
      if (match.index > lastIdx) {
        const plain = mk(doc, 'div', 'ag-cm-text', text.slice(lastIdx, match.index));
        container.appendChild(plain);
      }
      const lang = match[1] || 'code';
      const codeBody = match[2] || '';
      const wrap = mk(doc, 'div', 'ag-cm-code-wrap');
      const hd = mk(doc, 'div', 'ag-cm-code-hd');
      hd.appendChild(mk(doc, 'span', '', lang));
      const cpBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copyStrings.copy);
      cpBtn.type = 'button';
      cpBtn.addEventListener('click', () => {
        try {
          G.navigator?.clipboard?.writeText?.(codeBody);
          cpBtn.textContent = copyStrings.copied;
          setTimeout(() => { cpBtn.textContent = copyStrings.copy; }, 1400);
        } catch {}
      });
      hd.appendChild(cpBtn);
      const pre = mk(doc, 'pre', 'ag-cm-code-pre', codeBody);
      wrap.appendChild(hd);
      wrap.appendChild(pre);
      container.appendChild(wrap);
      lastIdx = fenceRe.lastIndex;
    }
    if (lastIdx < text.length || text.length === 0) {
      container.appendChild(mk(doc, 'div', 'ag-cm-text', text.slice(lastIdx)));
    }
  }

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
        const timeoutMs = opts.timeoutMs || (action === 'chat-stream' ? 130000 : 30000);
        if (typeof opts.onChunk === 'function') {
          streamHandlers.set(id, opts.onChunk);
        }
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
    if (!doc) return null;

    const bridge = createRpcBridge(win);
    win.__agPrismCustomModelsBridge = bridge;
    G.__agPrismCustomModelsBridge = bridge;

    let destroyed = false;
    let state = { activeModelId: '', models: [], presets: [], protocols: [] };
    let messages = [];
    let activeStreamId = '';
    let drawerEl = null;
    let drawerSelectEl = null;
    let drawerBodyEl = null;
    let drawerTaEl = null;
    let drawerSendBtn = null;
    let drawerStatusEl = null;
    let observer = null;
    let syncScheduled = false;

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

    function getEnabledModels() {
      return (state.models || []).filter((m) => m && m.enabled !== false);
    }

    function getActiveModel() {
      const enabled = getEnabledModels();
      return enabled.find((m) => m.id === state.activeModelId) || enabled[0] || null;
    }

    function openManagerModal(editId) {
      const ui = win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi;
      if (ui && typeof ui.openModal === 'function') {
        ui.openModal({ state, editId: editId || '' });
      }
    }

    function closeHostModelDropdown() {
      try {
        const panel = doc.querySelector('[data-testid="model-selector-panel"]');
        if (panel && typeof win.KeyboardEvent === 'function') {
          doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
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
        const nextId = drawerSelectEl.value;
        if (nextId) {
          state.activeModelId = nextId;
          syncPillUI();
          void bridge.call('select-active', { id: nextId });
        }
      });

      const mgrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.manage);
      mgrBtn.type = 'button';
      mgrBtn.addEventListener('click', () => openManagerModal(state.activeModelId));

      const clrBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.clearChat);
      clrBtn.type = 'button';
      clrBtn.addEventListener('click', () => {
        messages = [];
        renderDrawerMessages();
      });

      const closeBtn = mk(doc, 'button', 'ag-cm-icon-btn', 'X');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', copy.close);
      closeBtn.addEventListener('click', () => { drawerEl.hidden = true; });

      hd.appendChild(drawerSelectEl);
      hd.appendChild(mgrBtn);
      hd.appendChild(clrBtn);
      hd.appendChild(closeBtn);

      drawerBodyEl = mk(doc, 'div', 'ag-cm-dr-body');

      const ft = mk(doc, 'div', 'ag-cm-dr-ft');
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
      ft.appendChild(drawerTaEl);
      ft.appendChild(bar);

      drawerEl.appendChild(hd);
      drawerEl.appendChild(drawerBodyEl);
      drawerEl.appendChild(ft);
      (doc.body || doc.documentElement).appendChild(drawerEl);

      syncDrawerHeader();
      renderDrawerMessages();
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
          const sum = mk(doc, 'summary', '', copy.thinking);
          const tb = mk(doc, 'div', 'ag-cm-think-body', msg.reasoning);
          det.appendChild(sum);
          det.appendChild(tb);
          card.appendChild(det);
        }

        const contentBox = mk(doc, 'div', 'ag-cm-msg-content');
        renderFormattedContent(doc, contentBox, msg.content || (msg.streaming ? '...' : ''), copy);
        card.appendChild(contentBox);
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
      if (!active) {
        openManagerModal('');
        return;
      }
      const text = String(drawerTaEl?.value || '').trim();
      if (!text) return;
      drawerTaEl.value = '';

      messages.push({ role: 'user', content: text });
      const assistantMsg = {
        role: 'assistant',
        modelLabel: active.displayName,
        content: '',
        reasoning: '',
        streaming: true,
      };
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
        { id: active.id, streamId, messages: historyPayload },
        {
          onChunk: (chunk) => {
            if (!chunk || typeof chunk !== 'object') return;
            if (typeof chunk.content === 'string') assistantMsg.content = chunk.content;
            else if (chunk.contentDelta) assistantMsg.content += chunk.contentDelta;
            if (typeof chunk.reasoning === 'string') assistantMsg.reasoning = chunk.reasoning;
            else if (chunk.reasoningDelta) assistantMsg.reasoning += chunk.reasoningDelta;
            renderDrawerMessages();
          },
        }
      );

      activeStreamId = '';
      assistantMsg.streaming = false;
      if (res && res.ok) {
        assistantMsg.content = res.content || assistantMsg.content;
        assistantMsg.reasoning = res.reasoning || assistantMsg.reasoning;
        assistantMsg.latencyMs = res.latencyMs;
        drawerStatusEl.textContent = `${active.displayName} · ${res.latencyMs}ms`;
      } else if (!assistantMsg.content) {
        assistantMsg.error = true;
        assistantMsg.content = `[Error] ${res?.error || 'Request failed'}`;
        drawerStatusEl.textContent = res?.error || 'Error';
      }
      drawerSendBtn.textContent = copy.send;
      drawerSendBtn.removeAttribute('data-stop');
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
        ev.preventDefault();
        ev.stopPropagation();
        closeHostModelDropdown();
        openManagerModal(state.activeModelId);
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
          ev.preventDefault();
          ev.stopPropagation();
          closeHostModelDropdown();
          openManagerModal('');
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
          ev.preventDefault();
          ev.stopPropagation();
          closeHostModelDropdown();
          openDrawerWithModel(m.id);
        });
        sec.appendChild(row);
      }
    }

    function syncPillUI() {
      if (destroyed) return;
      const enabled = getEnabledModels();
      const existingPill = doc.querySelector?.('[data-testid="prism-custom-model-pill"]');
      if (enabled.length === 0) {
        existingPill?.remove?.();
        return;
      }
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
          ev.preventDefault();
          ev.stopPropagation();
          ensureDrawer();
          drawerEl.hidden = !drawerEl.hidden;
          if (!drawerEl.hidden) {
            try { drawerTaEl?.focus?.(); } catch {}
          }
        });
        pill.addEventListener('contextmenu', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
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
        const sec = doc.getElementById?.('ag-cs-settings-sec') || doc.getElementById?.('ag-prism-settings-sec');
        if (sec) {
          const ui = win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi;
          ui?.mountInSettingsSection?.(sec, { state });
        }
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
      const ui = win.__agPrismCustomModelsSettingsUi || G.__agPrismCustomModelsSettingsUi;
      ui?.onStateUpdated?.(state);
    }

    async function refreshFromDaemon() {
      if (!bridge.isOnline()) return state;
      const res = await bridge.call('get-state', {});
      if (res && res.ok) applyState(res);
      return state;
    }

    function onGlobalKeyDown(ev) {
      if (ev.key === 'Escape' && drawerEl && !drawerEl.hidden) {
        drawerEl.hidden = true;
      }
    }

    ensureStyle();
    if (typeof win.MutationObserver === 'function' && (doc.body || doc.documentElement)) {
      observer = new win.MutationObserver(() => scheduleDomSync());
      observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }
    doc.addEventListener?.('keydown', onGlobalKeyDown);
    void refreshFromDaemon();
    scheduleDomSync();

    return {
      sync: () => {
        ensureStyle();
        void refreshFromDaemon();
        scheduleDomSync();
      },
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
