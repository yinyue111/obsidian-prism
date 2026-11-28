// Custom Models Context Bridge & Drawer View Helpers (0 innerHTML, ASCII CSS)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;
  const STYLE_ID = 'ag-prism-custom-models-css', SVG_NS = 'http://www.w3.org/2000/svg';
  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const EXCLUDED_PANE_SEL = '[data-side-panel-focus-scope="true"], [data-testid="side-question-panel"], [data-testid="subagent-tab-conversation"], [data-ag-prism-cm-owned="1"]';
  const NOISE_NODE_SEL = '[data-testid="worked-for-collapsible"], [data-testid="tool-group-collapsible"], [data-testid="changed-files-card"], [data-testid="user-message-actions"], [data-testid="step-plan"], .ag-prism-thought-overlay, .ag-prism-thought-raw-toggle, [data-ag-prism-cm-owned="1"], button, script, style, svg, [aria-hidden="true"]';
  const NO_TR_ATTRS = [['translate', 'no'], ['data-no-translate', 'true'], ['data-ag-localization-skip', 'true'], ['data-agy-no-translate', 'true'], ['data-antigravity-zh-skip', '1'], ['data-ag-no-i18n', '']];

  const BRAND_SVG_PATHS = {
    openai: 'M20.56 10.19c.25-.69.31-1.38.25-2.06-.06-.69-.31-1.38-.63-2a5.1 5.1 0 0 0-5.43-2.44A5.17 5.17 0 0 0 11 2a5.17 5.17 0 0 0-4.81 3.44c-.75.19-1.38.5-2 .88a5.2 5.2 0 0 0-2 4.62c.12 1.06.5 2.06 1.25 2.88-.25.69-.31 1.38-.25 2.06.06.69-.31 1.38.63 2a5.1 5.1 0 0 0 5.43 2.44c.5.5 1.06.94 1.69 1.25.62.31 1.31.43 2.06.43a5.17 5.17 0 0 0 4.81-3.44c.75-.19 1.38-.5 1.94-.88a5.2 5.2 0 0 0 2-4.62c-.13-1.06-.5-2.06-1.19-2.87ZM12 8.5l3.2 1.85v3.7L12 15.9l-3.2-1.85v-3.7L12 8.5Z',
    claude: 'M12 2.25l1.95 5.85 5.85-1.95-3.9 4.88L21.75 12l-5.85 1.95 1.95 5.85-4.88-3.9L12 21.75l-1.95-5.85-5.85 1.95 3.9-4.88L2.25 12l5.85-1.95-1.95-5.85 4.88 3.9L12 2.25Z',
    gemini: 'M24 12.02c-6.44.39-11.59 5.54-11.98 11.98h-.04C11.59 17.56 6.44 12.41 0 12.02v-.04C6.44 11.59 11.59 6.44 11.98 0h.04c.39 6.44 5.54 11.59 11.98 11.98v.04Z',
    deepseek: 'M4.5 11.5c0-4.14 3.58-7.5 8-7.5 3.42 0 6.34 2.01 7.48 4.85l2.52-.85-1.2 3.6c.13.45.2.92.2 1.4 0 4.14-3.58 7.5-8 7.5-4.42 0-8-3.36-8-7.5Zm5.5-1a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z',
    qwen: 'M12 2L20.66 7v10L12 22 3.34 17V7L12 2Zm0 3.2L6.1 8.6v6.8L12 18.8l5.9-3.4V8.6L12 5.2Zm0 3.3a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Z',
    ollama: 'M8 3.5a2.5 2.5 0 0 1 2.45 2h3.1a2.5 2.5 0 0 1 4.45 1.55v2.2A5.5 5.5 0 0 1 19.5 13v4.5A3.5 3.5 0 0 1 16 21H8a3.5 3.5 0 0 1-3.5-3.5V13A5.5 5.5 0 0 1 6 9.25v-2.2A2.5 2.5 0 0 1 8 3.5Zm1.5 8a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm5 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z',
    mistral: 'M3 4h4v4H3V4Zm14 0h4v4h-4V4ZM3 9h8v4H3V9Zm10 0h8v4h-8V9ZM3 14h4v6H3v-6Zm7 0h4v4h-4v-4Zm7 0h4v6h-4v-6Z',
    openrouter: 'M4 7h6l4 5-4 5H4l4-5-4-5Zm9 0h7v3h-5l-2-3Zm-2 10 2-3h5v3h-7Z',
    grok: 'M4 19.5L19.5 4h2.5L6.5 19.5H4Zm2.2-12.3a6.5 6.5 0 0 1 9.6 8.6l-1.6-1.6a4.3 4.3 0 0 0-6.4-5.4L6.2 7.2Z',
    glm: 'M12 2.5l8.5 4.9v9.2L12 21.5l-8.5-4.9V7.4L12 2.5Zm-3.5 6v2h4.2l-4.2 5h6.8v-2H11l4.3-5H8.5Z',
    custom: 'M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.86L12 17.77 5.82 21 7 14.14 2 9.27l7.1-1.01L12 2Z',
  };
  const CLIENT_CSS = [
    '.ag-cm-dd-mgr-btn{border:1px solid rgba(148,163,184,.24);background:rgba(148,163,184,.08);color:var(--foreground,#F2F2F5);border-radius:5px;padding:1px 7px;font-size:10.5px;font-weight:500;cursor:pointer;white-space:nowrap;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dd-mgr-btn{background:rgba(15,23,42,.05);color:#0F172A;border-color:rgba(15,23,42,.15);}',
    '.ag-cm-dd-glyph{width:14px;height:14px;flex:0 0 14px;display:inline-flex;align-items:center;justify-content:center;color:var(--primary,#669DF6);}',
    '.ag-cm-dd-name{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ag-cm-dd-tag{font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(148,163,184,.14);color:var(--muted-foreground,#94A3B8);flex:0 0 auto;}',
    '.ag-cm-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;margin-left:4px;border-radius:999px;border:1px solid rgba(102,157,246,.32);background:rgba(102,157,246,.1);color:var(--foreground,#F2F2F5);font-size:11.5px;font-weight:500;cursor:pointer;max-width:200px;white-space:nowrap;}',
    'html[data-ag-cs-theme="light"] .ag-cm-pill{color:#0F172A;background:rgba(37,99,235,.08);border-color:rgba(37,99,235,.26);}',
    '.ag-cm-pill-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ag-cm-drawer{position:fixed;top:40px;right:12px;bottom:12px;width:min(480px,calc(100vw - 24px));z-index:2147483600;display:flex;flex-direction:column;border-radius:16px;border:1px solid rgba(148,163,184,.22);background:var(--ag-cs-tonal-2,#12141C);color:var(--foreground,#F2F2F5);box-shadow:0 24px 56px rgba(0,0,0,.5);overflow:hidden;contain:layout paint;}',
    '.ag-cm-drawer[data-dock="1"]{top:36px;right:0;bottom:0;border-radius:12px 0 0 0;box-shadow:-8px 0 28px rgba(0,0,0,.28);}',
    '.ag-cm-resize-grip{position:absolute;left:0;top:0;bottom:0;width:6px;cursor:ew-resize;z-index:20;}',
    '.ag-cm-resize-grip:hover{background:rgba(102,157,246,.35);}',
    '.ag-cm-img-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
    '.ag-cm-img-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 7px 2px 3px;border-radius:7px;border:1px solid rgba(102,157,246,.35);background:rgba(102,157,246,.1);font-size:11px;cursor:pointer;}',
    '.ag-cm-img-thumb{width:20px;height:20px;border-radius:4px;object-fit:cover;}',
    'html[data-ag-cs-theme="light"] .ag-cm-drawer{background:#FAF9F6;color:#111827;border-color:rgba(15,23,42,.13);box-shadow:0 18px 48px rgba(15,23,42,.15);}',
    '.ag-cm-drawer[hidden]{display:none!important;}',
    '.ag-cm-dr-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 12px;border-bottom:1px solid rgba(148,163,184,.13);}',
    '.ag-cm-hd-left,.ag-cm-hd-right{display:flex;align-items:center;gap:5px;min-width:0;}',
    '.ag-cm-icon-btn,.ag-cm-chip{height:24px;padding:0 8px;border-radius:999px;border:1px solid rgba(148,163,184,.2);background:transparent;color:inherit;font-size:11px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;}',
    '.ag-cm-icon-btn:hover,.ag-cm-chip:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.09);}',
    '.ag-cm-chip[data-on="1"]{border-color:rgba(102,157,246,.42);background:rgba(102,157,246,.13);color:var(--primary,#669DF6);font-weight:600;}',
    'html[data-ag-cs-theme="light"] .ag-cm-chip[data-on="1"]{color:#2563EB;background:rgba(37,99,235,.09);}',
    '.ag-cm-dr-body{flex:1 1 auto;overflow-y:auto;padding:14px 14px 8px;display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:1.58;}',
    '.ag-cm-empty{margin:auto;text-align:center;padding:28px 18px;color:var(--muted-foreground,#94A3B8);font-size:12px;max-width:340px;line-height:1.6;}',
    '.ag-cm-msg{display:flex;flex-direction:column;gap:6px;word-break:break-word;}',
    '.ag-cm-msg[data-role="user"]{align-self:flex-end;max-width:86%;padding:8px 12px;border-radius:14px 14px 4px 14px;background:rgba(102,157,246,.16);border:1px solid rgba(102,157,246,.26);}',
    'html[data-ag-cs-theme="light"] .ag-cm-msg[data-role="user"]{background:#EEF2FF;border-color:rgba(37,99,235,.2);color:#1E293B;}',
    '.ag-cm-msg[data-role="assistant"]{align-self:stretch;padding:4px 2px;}',
    '.ag-cm-msg-meta{font-size:10.5px;color:var(--muted-foreground,#94A3B8);display:flex;align-items:center;justify-content:space-between;gap:8px;}',
    '.ag-cm-think{border-radius:8px;border:1px solid rgba(148,163,184,.16);background:rgba(148,163,184,.05);padding:5px 9px;font-size:11.5px;color:var(--muted-foreground,#94A3B8);}',
    '.ag-cm-think summary{cursor:pointer;user-select:none;font-weight:500;}',
    '.ag-cm-think-body{white-space:pre-wrap;margin-top:5px;max-height:190px;overflow-y:auto;padding-top:4px;border-top:1px solid rgba(148,163,184,.12);}',
    '.ag-cm-tools{display:flex;flex-direction:column;gap:5px;}',
    '.ag-cm-tool-row{font-size:11px;padding:4px 8px;border-radius:7px;border:1px solid rgba(148,163,184,.14);background:rgba(148,163,184,.05);color:var(--muted-foreground,#94A3B8);display:flex;align-items:center;justify-content:space-between;gap:8px;}',
    '.ag-cm-diff-card{border:1px solid rgba(148,163,184,.24);border-radius:9px;overflow:hidden;background:rgba(0,0,0,.22);}',
    'html[data-ag-cs-theme="light"] .ag-cm-diff-card{background:#FFFFFF;border-color:rgba(15,23,42,.14);}',
    '.ag-cm-diff-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 9px;font-size:11px;font-weight:600;border-bottom:1px solid rgba(148,163,184,.14);background:rgba(148,163,184,.06);}',
    '.ag-cm-diff-pre{max-height:180px;overflow:auto;padding:5px 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.2px;line-height:1.42;}',
    '.ag-cm-dl{padding:0 9px;white-space:pre;}',
    '.ag-cm-dl[data-k="add"]{background:rgba(34,197,94,.15);color:#86EFAC;}',
    '.ag-cm-dl[data-k="del"]{background:rgba(239,68,68,.15);color:#FCA5A5;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dl[data-k="add"]{background:rgba(22,163,74,.11);color:#15803D;}',
    'html[data-ag-cs-theme="light"] .ag-cm-dl[data-k="del"]{background:rgba(220,38,38,.1);color:#B91C1C;}',
    '.ag-cm-dl[data-k="hunk"]{color:var(--muted-foreground,#94A3B8);}',
    '.ag-cm-diff-acts{display:flex;align-items:center;gap:6px;padding:6px 9px;border-top:1px solid rgba(148,163,184,.13);}',
    '.ag-cm-btn-ok{height:24px;padding:0 10px;border-radius:6px;border:0;background:#22C55E;color:#052E16;font-size:11px;font-weight:600;cursor:pointer;}',
    '.ag-cm-btn-no{height:24px;padding:0 9px;border-radius:6px;border:1px solid rgba(239,68,68,.4);background:transparent;color:#EF4444;font-size:11px;cursor:pointer;}',
    '.ag-cm-text{white-space:pre-wrap;}',
    '.ag-cm-md-p{margin:3px 0;white-space:pre-wrap;line-height:1.55;}',
    '.ag-cm-md-h{margin:7px 0 3px;font-weight:700;line-height:1.35;}.ag-cm-md-h[data-lv="1"]{font-size:14.5px;}.ag-cm-md-h[data-lv="2"]{font-size:13.5px;}',
    '.ag-cm-md-list{margin:3px 0;padding-left:18px;display:flex;flex-direction:column;gap:2px;}',
    '.ag-cm-md-code{padding:1px 5px;border-radius:4px;background:rgba(148,163,184,.16);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;}',
    '.ag-cm-md-quote{margin:4px 0;padding-left:9px;border-left:2px solid var(--primary,#669DF6);opacity:.88;}',
    '.ag-cm-md-hr{border:0;border-top:1px solid rgba(148,163,184,.2);margin:6px 0;}',
    '.ag-cm-code-wrap{margin:4px 0;border-radius:8px;border:1px solid rgba(148,163,184,.2);background:rgba(0,0,0,.26);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-code-wrap{background:#F1F5F9;border-color:rgba(15,23,42,.11);}',
    '.ag-cm-code-hd{display:flex;align-items:center;justify-content:space-between;padding:3px 9px;font-size:10.5px;color:var(--muted-foreground,#94A3B8);border-bottom:1px solid rgba(148,163,184,.13);}',
    '.ag-cm-code-pre{margin:0;padding:8px 10px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.8px;line-height:1.45;white-space:pre;}',
    '.ag-cm-relay-bar{display:flex;align-items:center;gap:6px;padding-top:4px;flex-wrap:wrap;}',
    // Unified Claude / Codex Composer Box
    '.ag-cm-comp-wrap{padding:8px 12px 12px;position:relative;}',
    '.ag-cm-comp-box{display:flex;flex-direction:column;gap:6px;padding:9px 10px 8px;border-radius:14px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-1,#181B26);box-shadow:0 4px 16px rgba(0,0,0,.18);transition:border-color .15s ease;}',
    'html[data-ag-cs-theme="light"] .ag-cm-comp-box{background:#FFFFFF;border-color:rgba(15,23,42,.16);box-shadow:0 4px 14px rgba(15,23,42,.06);}',
    '.ag-cm-comp-box:focus-within{border-color:var(--primary,#669DF6);}',
    '.ag-cm-ctx-bar{display:flex;align-items:center;gap:5px;flex-wrap:wrap;}',
    '.ag-cm-ta{width:100%;min-height:48px;max-height:150px;resize:none;padding:2px 2px;border:0;background:transparent;color:inherit;font-size:13px;line-height:1.5;font-family:inherit;outline:0;box-sizing:border-box;}',
    '.ag-cm-comp-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:2px;}',
    '.ag-cm-bar-left{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;}',
    '.ag-cm-sel-pill{height:26px;padding:0 9px;border-radius:8px;border:1px solid rgba(148,163,184,.2);background:rgba(148,163,184,.07);color:inherit;font-size:11.5px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;max-width:175px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-sel-pill{background:#F1F5F9;border-color:rgba(15,23,42,.12);}',
    '.ag-cm-sel-pill:hover{border-color:var(--primary,#669DF6);}',
    '.ag-cm-send-round{width:28px;height:28px;border-radius:999px;border:0;background:var(--primary,#669DF6);color:#090D16;font-size:13px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:0 0 28px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-send-round{background:#111827;color:#FFFFFF;}',
    '.ag-cm-send-round[data-stop="true"]{background:#EF4444;color:#FFFFFF;}',
    // Upward Claude / Codex Popover Menus
    '.ag-cm-pop{position:absolute;left:12px;right:12px;bottom:calc(100% - 4px);z-index:30;max-height:300px;overflow-y:auto;padding:6px;border-radius:12px;border:1px solid rgba(148,163,184,.28);background:var(--ag-cs-tonal-2,#151822);box-shadow:0 16px 40px rgba(0,0,0,.48);display:flex;flex-direction:column;gap:2px;contain:content;}',
    'html[data-ag-cs-theme="light"] .ag-cm-pop{background:#FFFFFF;border-color:rgba(15,23,42,.15);box-shadow:0 12px 32px rgba(15,23,42,.16);}',
    '.ag-cm-pop[hidden]{display:none!important;}',
    '.ag-cm-pop-grp{padding:4px 8px 2px;font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted-foreground,#94A3B8);}',
    '.ag-cm-pop-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border:0;border-radius:7px;background:transparent;color:inherit;font-size:12px;cursor:pointer;text-align:left;}',
    '.ag-cm-pop-item:hover,.ag-cm-pop-item[data-kb="1"]{background:rgba(148,163,184,.14);}',
    '.ag-cm-pop-item[data-active="1"]{background:rgba(102,157,246,.15);font-weight:600;color:var(--primary,#669DF6);}',
    'html[data-ag-cs-theme="light"] .ag-cm-pop-item[data-active="1"]{color:#2563EB;}',
  ].join('\n');

  const UI_COPY = {
    'zh-CN': {
      secTitle: '第三方模型 · Custom Models',
      manage: '配置',
      addPrompt: '+ 接入第三方服务商与模型...',
      modelFilterPh: '快速筛选模型...',
      newChat: '新对话',
      emptyHint: '支持 Claude / Codex 风格六档思考调节，自动复用 Antigravity 系统提示词、Skills、本地文件/终端/MCP 工具链，并支持主会话任务派单与上下文同步。',
      placeholder: '输入问题，支持 Cmd+V 粘贴截图、输入 / 调 Skill、输入 @ 引用文件 (Enter 发送)...',
      thinking: '思考过程',
      thinkingLive: '思考中... ({0}字)',
      thinkingDone: '思考过程 ({0}字)',
      copy: '复制',
      copied: '已复制',
      retryBtn: '重试',
      noModels: '选择或添加模型',
      wsUnset: '目录: 未绑定',
      wsPrompt: '设置允许读写的项目工作区根目录路径：',
      agyOn: 'AGY提示词+Skills({0})',
      agyOff: 'AGY提示词: 关',
      pickSkill: '+ Skill',
      skillSearchPh: '搜索 Antigravity Skill 注入当前对话...',
      modeConfirm: '审批执行',
      modeAuto: '自动执行',
      ctxOff: '主会话同步: 关',
      ctxOn: '主会话: {0}轮({1})',
      quoteSel: '+ 引用选中({0}字)',
      quotedTag: '已引用({0}字) ×',
      approveBtn: '允许并执行',
      rejectBtn: '拒绝',
      undoBtn: '撤回修改',
      undoneLbl: '已撤回',
      appliedLbl: '已执行',
      rejectedLbl: '已拒绝',
      relayInsert: '填入主输入框',
      relayExec: '交给主会话执行',
      effLabels: { off: '思考: 关', low: '思考: 低', medium: '思考: 中', high: '思考: 高', xhigh: '思考: 极高', max: '思考: Max' },
      effDescs: {
        off: '不开启推理预算，极速直出',
        low: '轻量推理 (~2K tokens)',
        medium: '均衡思考 (~8K tokens)',
        high: '深度推理 (~16K tokens · 推荐)',
        xhigh: '高阶思考 (~32K / xhigh)',
        max: '满血无上限思考 (~64K / max)',
      },
      relayPrefix: '请根据以下方案修改当前项目代码并完成验证：\n\n',
    },
    en: {
      secTitle: 'Custom Models',
      manage: 'Settings',
      addPrompt: '+ Add Provider & Models...',
      modelFilterPh: 'Filter models...',
      newChat: 'New Chat',
      emptyHint: 'Claude/Codex 6-level Thinking Effort, Antigravity System Prompt + Skills reuse, workspace file/terminal/MCP tools, and main chat sync.',
      placeholder: 'Ask, paste screenshots (Cmd+V), type / for Skills or @ for files (Enter to send)...',
      thinking: 'Thinking',
      thinkingLive: 'Thinking... ({0}c)',
      thinkingDone: 'Thinking ({0}c)',
      copy: 'Copy',
      copied: 'Copied',
      retryBtn: 'Retry',
      noModels: 'Select Model',
      wsUnset: 'Dir: Unset',
      wsPrompt: 'Set workspace root path:',
      agyOn: 'AGY+Skills({0})',
      agyOff: 'AGY Prompt: Off',
      pickSkill: '+ Skill',
      skillSearchPh: 'Filter Antigravity Skills to attach...',
      modeConfirm: 'Ask First',
      modeAuto: 'Auto Run',
      ctxOff: 'Host Sync: Off',
      ctxOn: 'Host: {0}({1})',
      quoteSel: '+ Quote({0}c)',
      quotedTag: 'Quoted({0}c) x',
      approveBtn: 'Approve & Run',
      rejectBtn: 'Reject',
      undoBtn: 'Undo Edit',
      undoneLbl: 'Reverted',
      appliedLbl: 'Done',
      rejectedLbl: 'Rejected',
      relayInsert: 'Insert to Composer',
      relayExec: 'Send to Main Agent',
      effLabels: { off: 'Think: Off', low: 'Think: Low', medium: 'Think: Med', high: 'Think: High', xhigh: 'Think: XHigh', max: 'Think: Max' },
      effDescs: {
        off: 'Fast direct response',
        low: 'Light reasoning (~2K)',
        medium: 'Balanced reasoning (~8K)',
        high: 'Deep reasoning (~16K)',
        xhigh: 'Extra high (~32K / xhigh)',
        max: 'Max effort (~64K / max)',
      },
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
    const md = G.__agPrismCustomModelsComposerExtras?.renderMarkdownSegment;
    const emitSeg = (s) => (md ? md(doc, container, s, mk) : container.appendChild(mk(doc, 'div', 'ag-cm-text', s)));
    const fenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
    let lastIdx = 0, match;
    while ((match = fenceRe.exec(text)) !== null) {
      if (match.index > lastIdx) emitSeg(text.slice(lastIdx, match.index));
      const lang = match[1] || 'code', codeBody = match[2] || '';
      const wrap = mk(doc, 'div', 'ag-cm-code-wrap'), hd = mk(doc, 'div', 'ag-cm-code-hd');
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
    if (lastIdx < text.length || text.length === 0) emitSeg(text.slice(lastIdx));
  }

  function renderToolEvents(doc, container, toolEvents, copy, { onApprove, onUndo } = {}) {
    if (!Array.isArray(toolEvents) || toolEvents.length === 0) return;
    const wrap = mk(doc, 'div', 'ag-cm-tools');
    for (const ev of toolEvents) {
      if (ev.diffText || ev.commandPreview) {
        const card = mk(doc, 'div', 'ag-cm-diff-card');
        card.setAttribute('data-testid', 'prism-cm-diff-card');
        const hd = mk(doc, 'div', 'ag-cm-diff-hd');
        const titleTxt = ev.diffText
          ? `${ev.relPath || ev.summary} (+${ev.addedLines || 0}/-${ev.removedLines || 0})`
          : `$ ${ev.commandPreview}`;
        hd.appendChild(mk(doc, 'span', 'ag-cm-dd-name', titleTxt));
        const stateTxt = ev.undone ? copy.undoneLbl : ev.status === 'applied' ? copy.appliedLbl : ev.status === 'rejected' ? copy.rejectedLbl : ev.name;
        hd.appendChild(mk(doc, 'span', '', stateTxt));
        card.appendChild(hd);

        if (ev.diffText) {
          const pre = mk(doc, 'div', 'ag-cm-diff-pre');
          for (const line of String(ev.diffText).split('\n')) {
            const dl = mk(doc, 'div', 'ag-cm-dl', line);
            if (line.startsWith('+') && !line.startsWith('+++')) dl.setAttribute('data-k', 'add');
            else if (line.startsWith('-') && !line.startsWith('---')) dl.setAttribute('data-k', 'del');
            else if (line.startsWith('@@')) dl.setAttribute('data-k', 'hunk');
            pre.appendChild(dl);
          }
          card.appendChild(pre);
        } else if (ev.outputPreview) {
          card.appendChild(mk(doc, 'pre', 'ag-cm-code-pre', ev.outputPreview));
        }

        if (ev.status === 'pending-approval' && ev.approvalId && typeof onApprove === 'function') {
          const acts = mk(doc, 'div', 'ag-cm-diff-acts');
          const okBtn = mk(doc, 'button', 'ag-cm-btn-ok', copy.approveBtn);
          okBtn.type = 'button';
          okBtn.addEventListener('click', () => { okBtn.disabled = true; onApprove(ev, true); });
          const noBtn = mk(doc, 'button', 'ag-cm-btn-no', copy.rejectBtn);
          noBtn.type = 'button';
          noBtn.addEventListener('click', () => { noBtn.disabled = true; onApprove(ev, false); });
          acts.appendChild(okBtn);
          acts.appendChild(noBtn);
          card.appendChild(acts);
        } else if (ev.status === 'applied' && ev.undoId && !ev.undone && typeof onUndo === 'function') {
          const acts = mk(doc, 'div', 'ag-cm-diff-acts');
          const undoBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.undoBtn);
          undoBtn.type = 'button';
          undoBtn.addEventListener('click', () => onUndo(ev));
          acts.appendChild(undoBtn);
          card.appendChild(acts);
        }
        wrap.appendChild(card);
      } else {
        const row = mk(doc, 'div', 'ag-cm-tool-row');
        row.appendChild(mk(doc, 'span', 'ag-cm-dd-name', `${ev.name}(${ev.summary || ''})`));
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

  let _cachedFiberKey = '';
  let _cachedFiberWsByCascade = new Map();
  let _metaCache = { ts: 0, title: '', href: '', value: null };

  function findActiveConversationView(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const views = doc.querySelectorAll('[data-testid="conversation-view"]');
    for (let i = 0; i < views.length; i++) {
      if (!isExcluded(views[i]) && isVisible(views[i])) return views[i];
    }
    return null;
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

    const cacheKey = cascadeId || '__default__';
    if (_cachedFiberWsByCascade.has(cacheKey)) {
      return { cascadeId, candidateWorkspace: _cachedFiberWsByCascade.get(cacheKey) || '' };
    }

    let candidateWorkspace = '';
    try {
      const rootEl = doc?.getElementById?.('root');
      if (rootEl && !_cachedFiberKey) {
        _cachedFiberKey = Object.keys(rootEl).find((k) => k.startsWith('__reactFiber$')) || '';
      }
      let cur = rootEl && _cachedFiberKey ? rootEl[_cachedFiberKey] : null;
      for (let step = 0; cur && step < 18 && !candidateWorkspace; step++) {
        const val = cur.memoizedProps?.value;
        const summaries = val?.store?.getState?.()?.trajectorySummaries?.summaries;
        if (summaries) {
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
    if (candidateWorkspace) {
      if (_cachedFiberWsByCascade.size > 24) _cachedFiberWsByCascade.clear();
      _cachedFiberWsByCascade.set(cacheKey, candidateWorkspace);
    }
    return { cascadeId, candidateWorkspace };
  }

  // Ultra-fast O(1)/cached probe (<0.2ms) for UI controls — NEVER walks text content!
  function probeHostConversationMeta(doc, win) {
    const windowTitle = String(doc?.title || '');
    const href = String(win?.location?.href || '');
    const now = Date.now();
    if (_metaCache.value && now - _metaCache.ts < 1500 && _metaCache.title === windowTitle && _metaCache.href === href) {
      return _metaCache.value;
    }
    const activeView = findActiveConversationView(doc);
    const { cascadeId, candidateWorkspace } = findActiveCascadeIdAndWorkspace(doc, win, activeView);
    let turnCount = 0;
    if (activeView && typeof activeView.querySelectorAll === 'function') {
      const nodes = activeView.querySelectorAll('[data-testid="user-message-content"], [data-testid="agent-response"]');
      turnCount = Math.min(20, nodes ? nodes.length : 0);
    }
    const res = { cascadeId, candidateWorkspace, windowTitle, turnCount };
    _metaCache = { ts: now, title: windowTitle, href, value: res };
    return res;
  }

  function extractMainConversationSnapshot(doc, win, maxTurns = 8) {
    const windowTitle = String(doc?.title || '');
    if (!doc || typeof doc.querySelectorAll !== 'function') return { cascadeId: '', candidateWorkspace: '', windowTitle, turns: [] };
    const activeView = findActiveConversationView(doc);
    const { cascadeId, candidateWorkspace } = findActiveCascadeIdAndWorkspace(doc, win, activeView);
    if (!activeView || maxTurns <= 0) return { cascadeId, candidateWorkspace, windowTitle, turns: [] };

    const allNodes = Array.from(
      activeView.querySelectorAll(
        '[data-testid="user-message-content"], [data-testid="user-message-bubble"], [data-testid="planner-response-text"], [data-testid="agent-response"]'
      )
    );
    // Only inspect the tail window instead of walking 100+ historical turns!
    const rawNodes = allNodes.slice(-Math.max(12, maxTurns * 3 + 6)).filter((el) => !isExcluded(el));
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
    return { cascadeId, candidateWorkspace, windowTitle, turns: turns.slice(-Math.max(1, Math.min(20, maxTurns))) };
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

  function injectIntoHostComposer(doc, win, text, autoSubmit = false) {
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
    const maybeSubmit = () => {
      if (!autoSubmit) return;
      setTimeout(() => {
        try {
          const scope = editor.closest?.('.surface-composer') || doc;
          const sendBtn = scope.querySelector?.(
            '[data-testid="send-button"], button[type="submit"], button[aria-label*="Send" i], button[aria-label*="发送"]'
          );
          if (sendBtn && !sendBtn.disabled && sendBtn.getAttribute?.('aria-disabled') !== 'true') sendBtn.click?.();
        } catch {}
      }, 45);
    };
    try { editor.focus?.(); } catch {}
    if (typeof editor.value === 'string' && editor.tagName === 'TEXTAREA') {
      editor.value = editor.value ? `${editor.value}\n\n${text}` : text;
      try { editor.dispatchEvent(new (win?.Event || Event)('input', { bubbles: true })); } catch {}
      maybeSubmit();
      return true;
    }
    try {
      const lex = editor.__lexicalEditor;
      if (lex && lex._commands && typeof lex._commands.keys === 'function' && typeof lex.dispatchCommand === 'function') {
        try { lex.focus?.(); } catch {}
        for (const cmdKey of lex._commands.keys()) {
          if (cmdKey && cmdKey.type === 'CONTROLLED_TEXT_INSERTION_COMMAND') {
            lex.dispatchCommand(cmdKey, text);
            maybeSubmit();
            return true;
          }
        }
      }
    } catch {}
    try {
      if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) { maybeSubmit(); return true; }
    } catch {}
    try {
      editor.textContent = text;
      const EvCtor = win?.InputEvent || win?.Event;
      if (typeof EvCtor === 'function') editor.dispatchEvent(new EvCtor('input', { bubbles: true, data: text, inputType: 'insertText' }));
      maybeSubmit();
      return true;
    } catch {
      return false;
    }
  }

  function upsertMessageCard(doc, existingCard, msg, copy, callbacks = {}) {
    const card = existingCard || mk(doc, 'div', 'ag-cm-msg');
    card.setAttribute('data-role', msg.role);

    if (msg.role === 'user') {
      card.replaceChildren();
      if (Array.isArray(msg.images) && msg.images.length > 0) {
        const imgBar = mk(doc, 'div', 'ag-cm-img-bar');
        for (const im of msg.images) {
          const thumb = mk(doc, 'img', 'ag-cm-img-thumb');
          thumb.src = im.dataUrl || `data:${im.mimeType};base64,${im.data}`;
          imgBar.appendChild(thumb);
        }
        card.appendChild(imgBar);
      }
      const txt = mk(doc, 'div', 'ag-cm-text', msg.content || '');
      card.appendChild(txt);
      return card;
    }

    // Incremental in-place DOM patching for assistant messages (preserves <details> fold state!)
    if (!card.__slots) {
      const meta = mk(doc, 'div', 'ag-cm-msg-meta');
      const thinkDet = mk(doc, 'details', 'ag-cm-think');
      thinkDet.hidden = true;
      thinkDet.addEventListener('toggle', () => { thinkDet.__userToggled = true; });
      const thinkSum = mk(doc, 'summary', '', copy.thinking);
      const thinkBody = mk(doc, 'div', 'ag-cm-think-body', '');
      thinkDet.appendChild(thinkSum);
      thinkDet.appendChild(thinkBody);

      const toolsSlot = mk(doc, 'div', '');
      const contentBox = mk(doc, 'div', 'ag-cm-msg-content');
      const relaySlot = mk(doc, 'div', '');

      card.appendChild(meta);
      card.appendChild(thinkDet);
      card.appendChild(toolsSlot);
      card.appendChild(contentBox);
      card.appendChild(relaySlot);
      card.__slots = { meta, thinkDet, thinkSum, thinkBody, toolsSlot, contentBox, relaySlot };
    }

    const s = card.__slots;
    const effTag = msg.effort ? ` · ${copy.effLabels[msg.effort] || msg.effort}` : '';
    s.meta.replaceChildren();
    s.meta.appendChild(mk(doc, 'span', '', `${msg.modelLabel || 'Assistant'}${effTag}`));
    if (msg.latencyMs) s.meta.appendChild(mk(doc, 'span', '', `${msg.latencyMs}ms`));

    if (msg.reasoning) {
      s.thinkDet.hidden = false;
      const rLen = msg.reasoning.length;
      s.thinkSum.textContent = msg.streaming && !msg.content
        ? fmt(copy.thinkingLive || copy.thinking, [rLen])
        : fmt(copy.thinkingDone || copy.thinking, [rLen]);
      if (!s.thinkDet.__userToggled) s.thinkDet.open = Boolean(msg.streaming && !msg.content);
      if (s.thinkBody.textContent !== msg.reasoning) s.thinkBody.textContent = msg.reasoning;
    } else {
      s.thinkDet.hidden = true;
    }

    const toolsSig = JSON.stringify(msg.toolEvents || []);
    if (s.toolsSlot.__sig !== toolsSig) {
      s.toolsSlot.__sig = toolsSig;
      s.toolsSlot.replaceChildren();
      if (msg.toolEvents?.length) renderToolEvents(doc, s.toolsSlot, msg.toolEvents, copy, callbacks);
    }

    const dispText = msg.content || (msg.streaming ? '...' : '');
    if (s.contentBox.__raw !== dispText) {
      s.contentBox.__raw = dispText;
      renderFormattedContent(doc, s.contentBox, dispText, copy);
    }

    s.relaySlot.replaceChildren();
    if (!msg.streaming && msg.content) {
      const relayBar = mk(doc, 'div', 'ag-cm-relay-bar');
      if (msg.error && typeof callbacks.onRetry === 'function') {
        const retryBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.retryBtn || 'Retry');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => callbacks.onRetry(msg));
        relayBar.appendChild(retryBtn);
      } else if (!msg.error) {
        const cpAllBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.copy);
        cpAllBtn.type = 'button';
        cpAllBtn.addEventListener('click', () => {
          try {
            G.navigator?.clipboard?.writeText?.(msg.content);
            cpAllBtn.textContent = copy.copied;
            setTimeout(() => { cpAllBtn.textContent = copy.copy; }, 1400);
          } catch {}
        });
        relayBar.appendChild(cpAllBtn);
        if (typeof callbacks.onRelay === 'function') {
          const insBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.relayInsert);
          insBtn.type = 'button';
          insBtn.addEventListener('click', () => callbacks.onRelay(msg.content, false));
          const execBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.relayExec);
          execBtn.type = 'button';
          execBtn.addEventListener('click', () => callbacks.onRelay(`${copy.relayPrefix}${msg.content}`, true));
          relayBar.appendChild(insBtn);
          relayBar.appendChild(execBtn);
        }
      }
      if (relayBar.children?.length || relayBar.firstChild) s.relaySlot.appendChild(relayBar);
    }
    return card;
  }

  const bridgeApi = {
    probeHostConversationMeta,
    extractMainConversationSnapshot,
    readMainSelectionText,
    injectIntoHostComposer,
    ui: { STYLE_ID, CLIENT_CSS, fmt, getCopy, mk, createBrandSvg, renderFormattedContent, renderToolEvents, upsertMessageCard },
  };

  G.__agPrismCustomModelsContextBridge = bridgeApi;
  if (typeof module === 'object' && module.exports) module.exports = bridgeApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
