// Obsidian Prism — Custom Models Host Context Bridge, Composer Relay & Copilot DOM View Helpers
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe), pure ASCII CSS, 9-locale aware.
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const STYLE_ID = 'ag-prism-custom-models-css';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  const EXCLUDED_PANE_SEL =
    '[data-side-panel-focus-scope="true"], [data-testid="side-question-panel"], [data-testid="subagent-tab-conversation"], [data-ag-prism-cm-owned="1"]';

  const NOISE_NODE_SEL =
    '[data-testid="worked-for-collapsible"], [data-testid="tool-group-collapsible"], [data-testid="changed-files-card"], [data-testid="user-message-actions"], [data-testid="step-plan"], .ag-prism-thought-overlay, .ag-prism-thought-raw-toggle, [data-ag-prism-cm-owned="1"], button, script, style, svg, [aria-hidden="true"]';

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
      'M20.56 10.19c.25-.69.31-1.38.25-2.06-.06-.69-.31-1.38-.63-2a5.1 5.1 0 0 0-5.43-2.44A5.17 5.17 0 0 0 11 2a5.17 5.17 0 0 0-4.81 3.44c-.75.19-1.38.5-2 .88a5.2 5.2 0 0 0-2 4.62c.12 1.06.5 2.06 1.25 2.88-.25.69-.31 1.38-.25 2.06.06.69-.31 1.38.63 2a5.1 5.1 0 0 0 5.43 2.44c.5.5 1.06.94 1.69 1.25.62.31 1.31.43 2.06.43a5.17 5.17 0 0 0 4.81-3.44c.75-.19 1.38-.5 1.94-.88a5.2 5.2 0 0 0 2-4.62c-.13-1.06-.5-2.06-1.19-2.87ZM12 8.5l3.2 1.85v3.7L12 15.9l-3.2-1.85v-3.7L12 8.5Z',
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
    '.ag-cm-drawer{position:fixed;top:44px;right:12px;bottom:12px;width:min(460px,calc(100vw - 24px));z-index:2147483600;display:flex;flex-direction:column;border-radius:12px;border:1px solid rgba(148,163,184,.24);background:var(--ag-cs-tonal-2,#111319);color:var(--foreground,#F2F2F5);box-shadow:0 20px 48px rgba(0,0,0,.48);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-drawer{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.15);box-shadow:0 16px 40px rgba(15,23,42,.16);}',
    '.ag-cm-drawer[hidden]{display:none!important;}',
    '.ag-cm-dr-hd{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid rgba(148,163,184,.16);background:rgba(148,163,184,.05);}',
    '.ag-cm-subbar{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 10px;border-bottom:1px solid rgba(148,163,184,.13);font-size:11px;background:rgba(148,163,184,.03);}',
    '.ag-cm-dr-sel{flex:1 1 auto;min-width:100px;height:27px;padding:0 7px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-1,#161922);color:inherit;font-size:12px;font-weight:600;outline:0;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dr-sel{background:#F8FAFC;color:#0F172A;border-color:rgba(15,23,42,.18);}',
    '.ag-cm-icon-btn,.ag-cm-chip{height:24px;padding:0 7px;border-radius:6px;border:1px solid rgba(148,163,184,.22);background:transparent;color:inherit;font-size:11px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;}',
    '.ag-cm-icon-btn:hover,.ag-cm-chip:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.1);}',
    '.ag-cm-chip[data-on="1"]{border-color:rgba(102,157,246,.42);background:rgba(102,157,246,.14);color:var(--primary,#669DF6);font-weight:600;}',
    'html[data-ag-cs-theme="light"] .ag-cm-chip[data-on="1"]{color:#2563EB;background:rgba(37,99,235,.1);}',
    '.ag-cm-dr-body{flex:1 1 auto;overflow-y:auto;padding:11px;display:flex;flex-direction:column;gap:10px;font-size:12.8px;line-height:1.56;}',
    '.ag-cm-empty{margin:auto;text-align:center;padding:24px 16px;color:var(--muted-foreground,#94A3B8);font-size:12px;max-width:320px;}',
    '.ag-cm-msg{display:flex;flex-direction:column;gap:6px;padding:9px 11px;border-radius:9px;border:1px solid rgba(148,163,184,.15);word-break:break-word;}',
    '.ag-cm-msg[data-role="user"]{align-self:flex-end;max-width:88%;background:rgba(102,157,246,.14);border-color:rgba(102,157,246,.28);}',
    '.ag-cm-msg[data-role="assistant"]{align-self:stretch;background:rgba(148,163,184,.06);}',
    'html[data-ag-cs-theme="light"] .ag-cm-msg[data-role="assistant"]{background:#F8FAFC;border-color:rgba(15,23,42,.1);}',
    '.ag-cm-msg-meta{font-size:10.5px;color:var(--muted-foreground,#94A3B8);display:flex;justify-content:space-between;gap:8px;}',
    '.ag-cm-think{border-left:2px solid rgba(148,163,184,.35);padding-left:8px;font-size:11.5px;color:var(--muted-foreground,#94A3B8);}',
    '.ag-cm-think summary{cursor:pointer;user-select:none;font-weight:500;}',
    '.ag-cm-think-body{white-space:pre-wrap;margin-top:4px;max-height:180px;overflow-y:auto;}',
    '.ag-cm-tools{display:flex;flex-direction:column;gap:5px;}',
    '.ag-cm-tool-row{font-size:11px;padding:4px 7px;border-radius:6px;background:rgba(148,163,184,.08);color:var(--muted-foreground,#94A3B8);display:flex;align-items:center;justify-content:space-between;gap:6px;}',
    '.ag-cm-diff-card{border:1px solid rgba(148,163,184,.24);border-radius:8px;overflow:hidden;background:rgba(0,0,0,.24);}',
    'html[data-ag-cs-theme="light"] .ag-cm-diff-card{background:#FFFFFF;border-color:rgba(15,23,42,.15);}',
    '.ag-cm-diff-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;font-size:11px;font-weight:600;border-bottom:1px solid rgba(148,163,184,.16);background:rgba(148,163,184,.07);}',
    '.ag-cm-diff-pre{max-height:190px;overflow:auto;padding:5px 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.2px;line-height:1.42;}',
    '.ag-cm-dl{padding:0 8px;white-space:pre;}',
    '.ag-cm-dl[data-k="add"]{background:rgba(34,197,94,.15);color:#86EFAC;}',
    '.ag-cm-dl[data-k="del"]{background:rgba(239,68,68,.15);color:#FCA5A5;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dl[data-k="add"]{background:rgba(22,163,74,.12);color:#15803D;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dl[data-k="del"]{background:rgba(220,38,38,.11);color:#B91C1C;}',
    '.ag-cm-dl[data-k="hunk"]{color:var(--muted-foreground,#94A3B8);opacity:.85;}',
    '.ag-cm-diff-acts{display:flex;align-items:center;gap:6px;padding:6px 8px;border-top:1px solid rgba(148,163,184,.14);}',
    '.ag-cm-btn-ok{height:24px;padding:0 10px;border-radius:5px;border:0;background:#22C55E;color:#052E16;font-size:11px;font-weight:600;cursor:pointer;}',
    '.ag-cm-btn-no{height:24px;padding:0 9px;border-radius:5px;border:1px solid rgba(248,113,113,.4);background:transparent;color:#F87171;font-size:11px;cursor:pointer;}',
    '.ag-cm-text{white-space:pre-wrap;}',
    '.ag-cm-code-wrap{margin:4px 0;border-radius:7px;border:1px solid rgba(148,163,184,.22);background:rgba(0,0,0,.28);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-code-wrap{background:#F1F5F9;border-color:rgba(15,23,42,.12);}',
    '.ag-cm-code-hd{display:flex;align-items:center;justify-content:space-between;padding:3px 8px;font-size:10.5px;color:var(--muted-foreground,#94A3B8);border-bottom:1px solid rgba(148,163,184,.14);}',
    '.ag-cm-code-pre{margin:0;padding:8px 10px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.8px;line-height:1.45;white-space:pre;}',
    '.ag-cm-relay-bar{display:flex;align-items:center;gap:6px;padding-top:4px;border-top:1px dashed rgba(148,163,184,.16);flex-wrap:wrap;}',
    '.ag-cm-dr-ft{padding:8px 10px;border-top:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:6px;}',
    '.ag-cm-ctx-bar{display:flex;align-items:center;gap:5px;flex-wrap:wrap;}',
    '.ag-cm-ta{width:100%;min-height:58px;max-height:140px;resize:vertical;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-1,#161922);color:inherit;font-size:12.5px;font-family:inherit;outline:0;box-sizing:border-box;}',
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
      drawerTitle: '第三方模型副驾驶',
      clearChat: '清空',
      close: '关闭',
      emptyHint: '已打通「主对话上下文同步 + 本地代码读写 + 双脑接力」。可直接提问、让右侧模型改项目代码，或将方案一键推回左下角主输入框执行。',
      placeholder: '输入任务或问题 (可同步左侧上下文并直接读写代码，Enter 发送)...',
      send: '发送',
      stop: '停止',
      thinking: '思考过程 (Reasoning)',
      copy: '复制',
      copied: '已复制',
      streaming: '正在流式推理 / 执行工具...',
      ready: '直连就绪',
      noModels: '未配置可用模型',
      wsUnset: '项目目录: 点击设置',
      wsPrefix: '项目: ',
      wsPrompt: '确认或修改右侧模型允许读写的项目根目录绝对路径：',
      modeConfirm: '改码: 预览确认',
      modeAuto: '改码: 自动写入',
      ctxOff: '主对话同步: 关',
      ctxOn: '同步主对话: {0}轮 (已读{1})',
      toolsOn: '改码工具: 开',
      toolsOff: '改码工具: 关',
      quoteSel: '+ 引用选中 ({0}字)',
      quotedTag: '已附带选中 ({0}字) ×',
      approveBtn: '应用修改',
      rejectBtn: '拒绝',
      undoBtn: '撤回修改',
      undoneLbl: '已撤回还原',
      appliedLbl: '已写入磁盘',
      rejectedLbl: '已拒绝修改',
      relayInsert: '填入主输入框',
      relayExec: '交给主会话执行',
      relayOk: '已填入左下角主输入框',
      relayPrefix: '请根据以下方案修改当前项目代码并完成验证：\n\n',
    },
    en: {
      secTitle: 'Custom Models',
      manage: 'Manage',
      addPrompt: '+ Add Custom Model (OpenAI / Claude / DeepSeek / Ollama...)',
      drawerTitle: 'Custom Model Copilot',
      clearChat: 'Clear',
      close: 'Close',
      emptyHint: 'Context sync, workspace file editing (with Diff approval & Undo), and main composer relay are active.',
      placeholder: 'Ask or instruct custom model to edit workspace files (Enter to send)...',
      send: 'Send',
      stop: 'Stop',
      thinking: 'Reasoning',
      copy: 'Copy',
      copied: 'Copied',
      streaming: 'Streaming / running tools...',
      ready: 'Ready',
      noModels: 'No enabled models',
      wsUnset: 'Workspace: Set path',
      wsPrefix: 'Dir: ',
      wsPrompt: 'Enter workspace root directory path for file tools:',
      modeConfirm: 'Write: Confirm Diff',
      modeAuto: 'Write: Auto Apply',
      ctxOff: 'Host Sync: Off',
      ctxOn: 'Host Sync: {0} ({1} read)',
      toolsOn: 'File Tools: On',
      toolsOff: 'File Tools: Off',
      quoteSel: '+ Quote Selection ({0}c)',
      quotedTag: 'Quoted ({0}c) x',
      approveBtn: 'Apply Edit',
      rejectBtn: 'Reject',
      undoBtn: 'Undo Edit',
      undoneLbl: 'Reverted',
      appliedLbl: 'Applied',
      rejectedLbl: 'Rejected',
      relayInsert: 'Insert to Composer',
      relayExec: 'Send to Main Agent',
      relayOk: 'Inserted into main composer',
      relayPrefix: 'Please apply and verify the following changes in the workspace:\n\n',
    },
  };

  const fmt = (tpl, args) => String(tpl || '').replace(/\{(\d)\}/g, (_, i) => String(args[i] ?? ''));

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
    for (let i = 0; i < NO_TR_ATTRS.length; i++) el.setAttribute(NO_TR_ATTRS[i][0], NO_TR_ATTRS[i][1]);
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
    const pathEl = doc.createElementNS(SVG_NS, 'path');
    pathEl.setAttribute('d', d);
    pathEl.setAttribute('fill-rule', 'evenodd');
    svg.appendChild(pathEl);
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
        container.appendChild(mk(doc, 'div', 'ag-cm-text', text.slice(lastIdx, match.index)));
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
      wrap.appendChild(hd);
      wrap.appendChild(mk(doc, 'pre', 'ag-cm-code-pre', codeBody));
      container.appendChild(wrap);
      lastIdx = fenceRe.lastIndex;
    }
    if (lastIdx < text.length || text.length === 0) {
      container.appendChild(mk(doc, 'div', 'ag-cm-text', text.slice(lastIdx)));
    }
  }

  function renderToolEvents(doc, container, toolEvents, copy, { onApprove, onUndo } = {}) {
    if (!Array.isArray(toolEvents) || toolEvents.length === 0) return;
    const wrap = mk(doc, 'div', 'ag-cm-tools');
    for (const ev of toolEvents) {
      if (ev.diffText) {
        const card = mk(doc, 'div', 'ag-cm-diff-card');
        card.setAttribute('data-testid', 'prism-cm-diff-card');
        const hd = mk(doc, 'div', 'ag-cm-diff-hd');
        hd.appendChild(mk(doc, 'span', '', `${ev.relPath || ev.summary} (+${ev.addedLines || 0}/-${ev.removedLines || 0})`));
        const stateTxt =
          ev.undone ? copy.undoneLbl : ev.status === 'applied' ? copy.appliedLbl : ev.status === 'rejected' ? copy.rejectedLbl : ev.name;
        hd.appendChild(mk(doc, 'span', '', stateTxt));
        card.appendChild(hd);

        const pre = mk(doc, 'div', 'ag-cm-diff-pre');
        for (const line of String(ev.diffText).split('\n')) {
          const dl = mk(doc, 'div', 'ag-cm-dl', line);
          if (line.startsWith('+') && !line.startsWith('+++')) dl.setAttribute('data-k', 'add');
          else if (line.startsWith('-') && !line.startsWith('---')) dl.setAttribute('data-k', 'del');
          else if (line.startsWith('@@')) dl.setAttribute('data-k', 'hunk');
          pre.appendChild(dl);
        }
        card.appendChild(pre);

        if (ev.status === 'pending-approval' && ev.approvalId && typeof onApprove === 'function') {
          const acts = mk(doc, 'div', 'ag-cm-diff-acts');
          const okBtn = mk(doc, 'button', 'ag-cm-btn-ok', copy.approveBtn);
          okBtn.type = 'button';
          okBtn.setAttribute('data-testid', 'prism-cm-approve-btn');
          okBtn.addEventListener('click', () => { okBtn.disabled = true; onApprove(ev, true); });
          const noBtn = mk(doc, 'button', 'ag-cm-btn-no', copy.rejectBtn);
          noBtn.type = 'button';
          noBtn.setAttribute('data-testid', 'prism-cm-reject-btn');
          noBtn.addEventListener('click', () => { noBtn.disabled = true; onApprove(ev, false); });
          acts.appendChild(okBtn);
          acts.appendChild(noBtn);
          card.appendChild(acts);
        } else if (ev.status === 'applied' && ev.undoId && !ev.undone && typeof onUndo === 'function') {
          const acts = mk(doc, 'div', 'ag-cm-diff-acts');
          const undoBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.undoBtn);
          undoBtn.type = 'button';
          undoBtn.setAttribute('data-testid', 'prism-cm-undo-btn');
          undoBtn.addEventListener('click', () => onUndo(ev));
          acts.appendChild(undoBtn);
          card.appendChild(acts);
        }
        wrap.appendChild(card);
      } else {
        const row = mk(doc, 'div', 'ag-cm-tool-row');
        row.appendChild(mk(doc, 'span', '', `${ev.name}(${ev.summary || ''})`));
        row.appendChild(mk(doc, 'span', '', ev.status === 'error' ? ev.error || 'err' : ev.status));
        wrap.appendChild(row);
      }
    }
    container.appendChild(wrap);
  }

  function isVisible(el) {
    if (!el || el.hidden === true || el.isConnected === false) return false;
    const st = el.style;
    if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
    if (typeof el.closest === 'function' && el.closest('[hidden], .hidden')) return false;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return false;
    return true;
  }

  function isExcluded(el) {
    return Boolean(el && typeof el.closest === 'function' && el.closest(EXCLUDED_PANE_SEL));
  }

  function extractCleanText(node) {
    if (!node) return '';
    const walk = (n) => {
      if (!n) return '';
      if (n.nodeType === 3) return n.nodeValue || '';
      if (n.nodeType !== 1) return '';
      if (typeof n.matches === 'function') {
        try { if (n.matches(NOISE_NODE_SEL)) return ''; } catch {}
      }
      const tag = String(n.tagName || '').toUpperCase();
      if (tag === 'BR') return '\n';
      let acc = '';
      if (n.firstChild) {
        for (let c = n.firstChild; c; c = c.nextSibling) acc += walk(c);
      } else if (Array.isArray(n.children) && n.children.length > 0) {
        for (let i = 0; i < n.children.length; i++) acc += walk(n.children[i]);
      } else if (typeof n.textContent === 'string') {
        acc = n.textContent;
      }
      if (tag === 'PRE' || tag === 'CODE') return tag === 'PRE' ? `\n\`\`\`\n${acc.trim()}\n\`\`\`\n` : acc;
      if (/^(?:P|DIV|LI|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE)$/.test(tag)) return `${acc}\n`;
      return acc;
    };
    return walk(node)
      .replace(/^(?:Agent said|You said)\s*\n+/i, '')
      .replace(/^Worked for [^\n]+\n+/i, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function findActiveCascadeIdAndWorkspace(doc, win, activeView) {
    let cascadeId = '';
    if (activeView) {
      const host = activeView.getAttribute?.('data-cascade-id') ? activeView : activeView.closest?.('[data-cascade-id]');
      if (host) cascadeId = String(host.getAttribute?.('data-cascade-id') || '').trim();
    }
    if (!cascadeId) {
      const m = UUID_RE.exec(String(win?.location?.href || ''));
      if (m) cascadeId = m[0];
    }
    if (!cascadeId && doc?.querySelectorAll) {
      const rows = doc.querySelectorAll('[data-testid="conversation-row-sidebar"]');
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.getAttribute?.('aria-selected') === 'true' || r.getAttribute?.('data-active') === 'true' || r.getAttribute?.('data-selected') === 'true') {
          cascadeId = String(r.getAttribute?.('data-cascade-id') || '').trim();
          if (cascadeId) break;
        }
      }
    }

    let candidateWorkspace = '';
    try {
      const rootEl = doc?.getElementById?.('root');
      const fiberKey = rootEl ? Object.keys(rootEl).find((k) => k.startsWith('__reactFiber$')) : null;
      let cur = fiberKey ? rootEl[fiberKey] : null;
      for (let step = 0; cur && step < 18 && !candidateWorkspace; step++) {
        const val = cur.memoizedProps?.value;
        const st = val?.store?.getState?.();
        if (st?.trajectorySummaries?.summaries) {
          const summaries = st.trajectorySummaries.summaries;
          const targetSummary = (cascadeId && summaries[cascadeId]) || Object.values(summaries)[0];
          const wsList = targetSummary?.workspaces || targetSummary?.workspaceUris || [];
          if (Array.isArray(wsList) && wsList.length > 0) {
            const first = wsList[0];
            const uri = typeof first === 'string' ? first : first?.workspaceFolderAbsoluteUri || first?.uri || '';
            if (uri && uri.startsWith('file://')) candidateWorkspace = decodeURIComponent(uri.replace(/^file:\/\//i, ''));
          }
        }
        const projState = val?.core?.projectManagementService?.projectsStateProvider?.getState?.();
        if (!candidateWorkspace && Array.isArray(projState) && projState.length > 0) {
          const p0 = projState.find((p) => p?.active) || projState[0];
          const pUri = p0?.uri || p0?.path || p0?.rootUri || '';
          if (typeof pUri === 'string' && pUri.trim()) candidateWorkspace = decodeURIComponent(pUri.replace(/^file:\/\//i, ''));
        }
        cur = cur.sibling || cur.child;
      }
    } catch {}
    return { cascadeId, candidateWorkspace };
  }

  function extractMainConversationSnapshot(doc, win, maxTurns = 8) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return { cascadeId: '', candidateWorkspace: '', turns: [] };
    const views = doc.querySelectorAll('[data-testid="conversation-view"]');
    let activeView = null;
    for (let i = 0; i < views.length; i++) {
      if (!isExcluded(views[i]) && isVisible(views[i])) { activeView = views[i]; break; }
    }
    const { cascadeId, candidateWorkspace } = findActiveCascadeIdAndWorkspace(doc, win, activeView);
    if (!activeView || maxTurns <= 0) return { cascadeId, candidateWorkspace, turns: [] };

    const rawNodes = Array.from(
      activeView.querySelectorAll(
        '[data-testid="user-message-content"], [data-testid="user-message-bubble"], [data-testid="planner-response-text"], [data-testid="agent-response"]'
      )
    ).filter((el) => !isExcluded(el));

    const leafNodes = rawNodes.filter((node) => {
      for (let i = 0; i < rawNodes.length; i++) {
        if (rawNodes[i] !== node && typeof node.contains === 'function' && node.contains(rawNodes[i])) return false;
      }
      return true;
    });

    const turns = [];
    for (const el of leafNodes) {
      const tid = String(el.getAttribute?.('data-testid') || '');
      const role = tid.startsWith('user-') ? 'user' : 'assistant';
      const content = extractCleanText(el);
      if (!content) continue;
      const prev = turns[turns.length - 1];
      if (prev && prev.role === role) prev.content = `${prev.content}\n\n${content}`.slice(-3200);
      else turns.push({ role, content: content.slice(0, 3200) });
    }
    return { cascadeId, candidateWorkspace, turns: turns.slice(-Math.max(1, Math.min(20, maxTurns))) };
  }

  function readMainSelectionText(doc, win) {
    try {
      const sel = win?.getSelection?.();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return '';
      const anchor = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
      if (anchor && isExcluded(anchor)) return '';
      const txt = String(sel.toString() || '').trim();
      return txt.length >= 4 ? txt.slice(0, 6000) : '';
    } catch {
      return '';
    }
  }

  function injectIntoHostComposer(doc, win, text) {
    if (!doc || !text) return false;
    const candidates =
      doc.querySelectorAll?.(
        '.surface-composer [data-lexical-editor="true"], .surface-composer [contenteditable="true"], [data-testid="agent-input-box"] [contenteditable="true"], .surface-composer textarea'
      ) || [];
    let editor = null;
    for (let i = 0; i < candidates.length; i++) {
      if (!isExcluded(candidates[i]) && isVisible(candidates[i])) { editor = candidates[i]; break; }
    }
    if (!editor) return false;
    try { editor.focus?.(); } catch {}

    if (typeof editor.value === 'string' && editor.tagName === 'TEXTAREA') {
      editor.value = editor.value ? `${editor.value}\n\n${text}` : text;
      try { editor.dispatchEvent(new (win?.Event || Event)('input', { bubbles: true })); } catch {}
      return true;
    }
    try {
      const lex = editor.__lexicalEditor;
      if (lex && lex._commands && typeof lex._commands.keys === 'function' && typeof lex.dispatchCommand === 'function') {
        try { lex.focus?.(); } catch {}
        for (const cmdKey of lex._commands.keys()) {
          if (cmdKey && cmdKey.type === 'CONTROLLED_TEXT_INSERTION_COMMAND') {
            lex.dispatchCommand(cmdKey, text);
            return true;
          }
        }
      }
    } catch {}
    try {
      if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) return true;
    } catch {}
    try {
      editor.textContent = text;
      const EvCtor = win?.InputEvent || win?.Event;
      if (typeof EvCtor === 'function') editor.dispatchEvent(new EvCtor('input', { bubbles: true, data: text, inputType: 'insertText' }));
      return true;
    } catch {
      return false;
    }
  }

  const bridgeApi = {
    extractMainConversationSnapshot,
    readMainSelectionText,
    injectIntoHostComposer,
    ui: { STYLE_ID, CLIENT_CSS, fmt, getCopy, mk, createBrandSvg, renderFormattedContent, renderToolEvents },
  };

  G.__agPrismCustomModelsContextBridge = bridgeApi;
  if (typeof module === 'object' && module.exports) module.exports = bridgeApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
