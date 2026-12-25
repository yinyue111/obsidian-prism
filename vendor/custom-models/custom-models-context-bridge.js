(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;
  const STYLE_ID = 'ag-prism-custom-models-css', SVG_NS = 'http://www.w3.org/2000/svg';
  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const EXCLUDED_PANE_SEL = '[data-side-panel-focus-scope="true"],[data-testid="side-question-panel"],[data-testid="subagent-tab-conversation"],[data-ag-prism-cm-owned="1"]';
  const NOISE_NODE_SEL = '[data-testid="worked-for-collapsible"],[data-testid="tool-group-collapsible"],[data-testid="changed-files-card"],[data-testid="user-message-actions"],[data-testid="step-plan"],.ag-prism-thought-overlay,.ag-prism-thought-raw-toggle,[data-ag-prism-cm-owned="1"],button,script,style,svg,[aria-hidden="true"]';
  const NO_TR_ATTRS = 'translate=no|data-no-translate=true|data-ag-localization-skip=true|data-agy-no-translate=true|data-antigravity-zh-skip=1|data-ag-no-i18n=|data-ag-owned=1'.split('|').map((s) => s.split('='));
  const CLIENT_CSS = [
    '.ag-cm-dd-mgr-btn{border:1px solid rgba(148,163,184,.24);background:rgba(148,163,184,.08);color:var(--foreground,#F2F2F5);border-radius:5px;padding:1px 7px;font-size:10.5px;font-weight:500;cursor:pointer;white-space:nowrap}html[data-ag-cs-theme="light"] .ag-cm-dd-mgr-btn{background:rgba(15,23,42,.05);color:#0F172A;border-color:rgba(15,23,42,.15)}.ag-cm-dd-glyph{width:14px;height:14px;flex:0 0 14px;display:inline-flex;align-items:center;justify-content:center;color:var(--primary,#669DF6)}.ag-cm-dd-name{min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ag-cm-dd-tag{font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(148,163,184,.14);color:var(--muted-foreground,#94A3B8);flex:0 0 auto;white-space:nowrap}',
    '.ag-cm-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;margin-left:4px;border-radius:999px;border:1px solid rgba(102,157,246,.32);background:rgba(102,157,246,.1);color:var(--foreground,#F2F2F5);font-size:11.5px;font-weight:500;cursor:pointer;max-width:200px;white-space:nowrap;transition:background-color .13s ease,border-color .13s ease,color .13s ease}.ag-cm-pill:hover{background:rgba(102,157,246,.16);border-color:rgba(102,157,246,.5)}html[data-ag-cs-theme="light"] .ag-cm-pill{color:#0F172A;background:rgba(37,99,235,.08);border-color:rgba(37,99,235,.26)}html[data-ag-cs-theme="light"] .ag-cm-pill:hover{background:rgba(37,99,235,.13);border-color:rgba(37,99,235,.42)}.ag-cm-pill-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.ag-cm-drawer{position:fixed;top:40px;right:12px;bottom:12px;width:min(480px,calc(100vw - 24px));z-index:9988;display:flex;flex-direction:column;border-radius:16px;border:1px solid rgba(148,163,184,.22);background:var(--ag-cs-tonal-2,#12141C);color:var(--foreground,#F2F2F5);box-shadow:0 24px 56px rgba(0,0,0,.5);overflow:hidden;contain:layout paint;transition:right .18s cubic-bezier(.22,1,.36,1)}.ag-cm-drawer[data-dock="1"]{top:36px;right:0;bottom:0;border-radius:12px 0 0 0;box-shadow:-8px 0 28px rgba(0,0,0,.28)}.ag-cm-drawer[data-dock="1"][data-prism-dock-yield="1"]{border-right:1px solid rgba(148,163,184,.22)}.ag-cm-resize-grip{position:absolute;left:0;top:0;bottom:0;width:6px;cursor:ew-resize;z-index:20;touch-action:none}.ag-cm-resize-grip:hover{background:rgba(102,157,246,.35)}.ag-cm-img-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.ag-cm-img-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 7px 2px 3px;border-radius:7px;border:1px solid rgba(102,157,246,.35);background:rgba(102,157,246,.1);font-size:11px;cursor:pointer}.ag-cm-img-thumb{width:20px;height:20px;border-radius:4px;object-fit:cover}',
    'html[data-ag-cs-theme="light"] .ag-cm-drawer{background:#FAF9F6;color:#111827;border-color:rgba(15,23,42,.13);box-shadow:0 18px 48px rgba(15,23,42,.15)}.ag-cm-drawer[hidden],.ag-cm-pop[hidden]{display:none!important}.ag-cm-dr-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 12px;border-bottom:1px solid rgba(148,163,184,.13)}.ag-cm-hd-left,.ag-cm-hd-right{display:flex;align-items:center;gap:5px;min-width:0}.ag-cm-icon-btn,.ag-cm-chip{height:24px;padding:0 8px;border-radius:999px;border:1px solid rgba(148,163,184,.2);background:transparent;color:inherit;font-size:11px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:4px}.ag-cm-icon-btn:hover,.ag-cm-chip:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.09)}.ag-cm-chip[data-on="1"]{border-color:rgba(102,157,246,.42);background:rgba(102,157,246,.13);color:var(--primary,#669DF6);font-weight:600}html[data-ag-cs-theme="light"] .ag-cm-chip[data-on="1"]{color:#2563EB;background:rgba(37,99,235,.09)}',
    '.ag-cm-dr-body{flex:1 1 auto;overflow-y:auto;padding:14px 14px 8px;display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:1.58}.ag-cm-empty{margin:auto;text-align:center;padding:28px 18px;color:var(--muted-foreground,#94A3B8);font-size:12px;max-width:340px;line-height:1.6}.ag-cm-msg{display:flex;flex-direction:column;gap:6px;word-break:break-word}.ag-cm-msg[data-role="user"]{align-self:flex-end;max-width:86%;padding:8px 12px;border-radius:14px 14px 4px 14px;background:rgba(102,157,246,.16);border:1px solid rgba(102,157,246,.26)}html[data-ag-cs-theme="light"] .ag-cm-msg[data-role="user"]{background:#EEF2FF;border-color:rgba(37,99,235,.2);color:#1E293B}.ag-cm-msg[data-role="assistant"]{align-self:stretch;padding:4px 2px}.ag-cm-msg-meta{font-size:10.5px;color:var(--muted-foreground,#94A3B8);display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.ag-cm-think{border-radius:8px;border:1px solid rgba(148,163,184,.16);background:rgba(148,163,184,.05);padding:5px 9px;font-size:11.5px;color:var(--muted-foreground,#94A3B8)}.ag-cm-think summary{cursor:pointer;user-select:none;font-weight:500}.ag-cm-think-body{white-space:pre-wrap;margin-top:5px;max-height:190px;overflow-y:auto;padding-top:4px;border-top:1px solid rgba(148,163,184,.12)}.ag-cm-tools{display:flex;flex-direction:column;gap:5px}.ag-cm-tool-row{font-size:11px;padding:4px 8px;border-radius:7px;border:1px solid rgba(148,163,184,.14);background:rgba(148,163,184,.05);color:var(--muted-foreground,#94A3B8);display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.ag-cm-diff-card{border:1px solid rgba(148,163,184,.24);border-radius:9px;overflow:hidden;background:rgba(0,0,0,.22)}html[data-ag-cs-theme="light"] .ag-cm-diff-card{background:#FFF;border-color:rgba(15,23,42,.14)}.ag-cm-diff-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 9px;font-size:11px;font-weight:600;border-bottom:1px solid rgba(148,163,184,.14);background:rgba(148,163,184,.06)}.ag-cm-diff-pre{max-height:180px;overflow:auto;padding:5px 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.2px;line-height:1.42}.ag-cm-dl{padding:0 9px;white-space:pre}.ag-cm-dl[data-k="add"]{background:rgba(34,197,94,.15);color:#86EFAC}.ag-cm-dl[data-k="del"]{background:rgba(239,68,68,.15);color:#FCA5A5}html[data-ag-cs-theme="light"] .ag-cm-dl[data-k="add"]{background:rgba(22,163,74,.11);color:#15803D}html[data-ag-cs-theme="light"] .ag-cm-dl[data-k="del"]{background:rgba(220,38,38,.1);color:#B91C1C}.ag-cm-dl[data-k="hunk"]{color:var(--muted-foreground,#94A3B8)}.ag-cm-diff-acts{display:flex;align-items:center;gap:6px;padding:6px 9px;border-top:1px solid rgba(148,163,184,.13)}.ag-cm-btn-ok{height:24px;padding:0 10px;border-radius:6px;border:0;background:#22C55E;color:#052E16;font-size:11px;font-weight:600;cursor:pointer}.ag-cm-btn-no{height:24px;padding:0 9px;border-radius:6px;border:1px solid rgba(239,68,68,.4);background:transparent;color:#EF4444;font-size:11px;cursor:pointer}',
    '.ag-cm-text{white-space:pre-wrap}.ag-cm-md-p{margin:3px 0;white-space:pre-wrap;line-height:1.55}.ag-cm-md-h{margin:7px 0 3px;font-weight:700;line-height:1.35}.ag-cm-md-h[data-lv="1"]{font-size:14.5px}.ag-cm-md-h[data-lv="2"]{font-size:13.5px}.ag-cm-md-list{margin:3px 0;padding-left:18px;display:flex;flex-direction:column;gap:2px}.ag-cm-md-code{padding:1px 5px;border-radius:4px;background:rgba(148,163,184,.16);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px}.ag-cm-md-quote{margin:4px 0;padding-left:9px;border-left:2px solid var(--primary,#669DF6);opacity:.88}.ag-cm-md-hr{border:0;border-top:1px solid rgba(148,163,184,.2);margin:6px 0}.ag-cm-md-a{color:var(--primary,#669DF6);text-decoration:underline;text-underline-offset:2px}.ag-cm-tbl-wrap{margin:5px 0;overflow-x:auto;border-radius:7px;border:1px solid rgba(148,163,184,.2)}.ag-cm-tbl{width:100%;border-collapse:collapse;font-size:11.8px;line-height:1.45}.ag-cm-tbl th,.ag-cm-tbl td{padding:4px 8px;border-bottom:1px solid rgba(148,163,184,.14);text-align:left}.ag-cm-tbl th{background:rgba(148,163,184,.08);font-weight:600}',
    '.ag-cm-u-acts{display:flex;justify-content:flex-end;gap:4px;opacity:.65;transition:opacity .12s}.ag-cm-msg:hover .ag-cm-u-acts{opacity:1}.ag-cm-undo-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:8px;background:rgba(102,157,246,.12);border:1px solid rgba(102,157,246,.28);font-size:11.5px}.ag-cm-code-wrap{margin:4px 0;border-radius:8px;border:1px solid rgba(148,163,184,.2);background:rgba(0,0,0,.26);overflow:hidden}html[data-ag-cs-theme="light"] .ag-cm-code-wrap{background:#F1F5F9;border-color:rgba(15,23,42,.11)}.ag-cm-code-hd{display:flex;align-items:center;justify-content:space-between;padding:3px 9px;font-size:10.5px;color:var(--muted-foreground,#94A3B8);border-bottom:1px solid rgba(148,163,184,.13)}.ag-cm-code-pre{margin:0;padding:8px 10px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.8px;line-height:1.45;white-space:pre}.ag-cm-relay-bar{display:flex;align-items:center;gap:6px;padding-top:4px;flex-wrap:wrap}',
    '.ag-cm-comp-wrap{padding:8px 12px 12px;position:relative}.ag-cm-comp-box{display:flex;flex-direction:column;gap:6px;padding:9px 10px 8px;border-radius:14px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-1,#181B26);box-shadow:0 4px 16px rgba(0,0,0,.18);transition:border-color .15s ease}html[data-ag-cs-theme="light"] .ag-cm-comp-box{background:#FFF;border-color:rgba(15,23,42,.16);box-shadow:0 4px 14px rgba(15,23,42,.06)}.ag-cm-comp-box:focus-within{border-color:var(--primary,#669DF6)}.ag-cm-ctx-bar{display:flex;align-items:center;gap:5px;flex-wrap:wrap}.ag-cm-ta{width:100%;min-height:48px;max-height:150px;resize:none;padding:2px;border:0;background:transparent;color:inherit;font-size:13px;line-height:1.5;font-family:inherit;outline:0;box-sizing:border-box}.ag-cm-comp-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:2px}.ag-cm-bar-left{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}.ag-cm-sel-pill{height:26px;padding:0 9px;border-radius:8px;border:1px solid rgba(148,163,184,.2);background:rgba(148,163,184,.07);color:inherit;font-size:11.5px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;max-width:175px;transition:background-color .12s ease,border-color .12s ease}html[data-ag-cs-theme="light"] .ag-cm-sel-pill{background:#F1F5F9;border-color:rgba(15,23,42,.12)}.ag-cm-sel-pill:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.1)}.ag-cm-send-round{width:28px;height:28px;border-radius:999px;border:0;background:var(--primary,#669DF6);color:#090D16;font-size:13px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:0 0 28px}html[data-ag-cs-theme="light"] .ag-cm-send-round{background:#111827;color:#FFF}.ag-cm-send-round[data-stop="true"]{background:#EF4444;color:#FFF}',
    '@keyframes ag-cm-pop-in{0%{opacity:0;transform:translate3d(0,4px,0) scale(.985)}to{opacity:1;transform:none}}.ag-cm-pop{position:absolute;left:12px;right:12px;bottom:calc(100% - 4px);z-index:30;max-height:300px;overflow-y:auto;padding:6px;border-radius:12px;border:1px solid rgba(148,163,184,.28);background:var(--ag-cs-tonal-2,#151822);box-shadow:0 16px 40px rgba(0,0,0,.48);display:flex;flex-direction:column;gap:2px;contain:content;transform-origin:16px 100%;animation:ag-cm-pop-in .11s cubic-bezier(.22,1,.36,1) both}html[data-ag-cs-motion="off"] .ag-cm-pop{animation:none!important}html[data-ag-cs-theme="light"] .ag-cm-pop{background:#FFF;border-color:rgba(15,23,42,.15);box-shadow:0 12px 32px rgba(15,23,42,.16)}.ag-cm-pop-grp{padding:4px 8px 2px;font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted-foreground,#94A3B8)}.ag-cm-pop-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border:0;border-radius:7px;background:transparent;color:inherit;font-size:12px;cursor:pointer;text-align:left}.ag-cm-pop-item:hover,.ag-cm-pop-item[data-kb="1"]{background:rgba(148,163,184,.14)}.ag-cm-pop-item[data-active="1"]{background:rgba(102,157,246,.15);font-weight:600;color:var(--primary,#669DF6)}html[data-ag-cs-theme="light"] .ag-cm-pop-item[data-active="1"]{color:#2563EB}',
  ].join('');

  const UI_COPY = {
    'zh-CN': {
      secTitle: '第三方模型 · Custom Models', manage: '配置', addPrompt: '+ 接入第三方服务商与模型...', modelFilterPh: '快速筛选模型...',
      newChat: '新对话', histBtn: '历史', histEmpty: '暂无已归档的历史对话', archivedToast: '已归档上一段对话', undoChat: '撤回清空',
      editBtn: '编辑重发', insertCode: '填入追问', wsBindBtn: '绑定目录', wsAutoBtn: '自动跟随',
      emptyHint: '支持 Claude / Codex 六档思考调节（⌥⌘L 快捷呼出），自动复用 Antigravity 提示词、Skills、本地文件/终端/MCP 工具链与主会话派单。',
      placeholder: '输入问题，支持粘贴/拖入截图、输入 / 调 Skill、输入 @ 引用文件 (Enter 发送)...',
      thinking: '思考过程', thinkingLive: '思考中... ({0}字)', thinkingDone: '思考过程 ({0}字)', copy: '复制', copied: '已复制',
      retryBtn: '重试', noModels: '选择或添加模型', wsUnset: '目录: 未绑定', wsPrompt: '设置允许读写的项目工作区根目录路径：',
      agyOn: 'AGY+Skills({0})', agyOff: 'AGY提示词: 关', pickSkill: '+ Skill', pickImg: '+ 图片',
      skillSearchPh: '搜索 Antigravity Skill 注入当前对话...', modeConfirm: '审批执行', modeAuto: '自动执行',
      ctxOff: '主会话同步: 关', ctxOn: '主会话: {0}轮({1})', quoteSel: '+ 引用选中({0}字)', quotedTag: '已引用({0}字) ×',
      approveBtn: '允许并执行', rejectBtn: '拒绝', undoBtn: '撤回修改', undoneLbl: '已撤回', appliedLbl: '已执行', rejectedLbl: '已拒绝',
      relayInsert: '填入主输入框', relayExec: '交给主会话执行', dispatchedTag: '派单', imgTooLarge: '图片过大，压缩后仍超限',
      effLabels: { off: '思考: 关', low: '思考: 低', medium: '思考: 中', high: '思考: 高', xhigh: '思考: 极高', max: '思考: Max' },
      effDescs: { off: '不开启推理预算，极速直出', low: '轻量推理 (~2K tokens)', medium: '均衡思考 (~8K tokens)', high: '深度推理 (~16K · 推荐)', xhigh: '高阶思考 (~32K / xhigh)', max: '满血思考 (~32K+ / max)' },
      relayPrefix: '请根据以下方案修改当前项目代码并完成验证：\n\n',
      maxSkills: '最多同时置顶 3 个 Skill', maxImgs: '单条消息最多附带 4 张图片', insertedMain: '已填入主会话输入框', rewound: '已回退该轮及后续消息', turnDeleted: '已删除该轮对话',
      taskBusy: '派单任务进行中，请稍候',
    },
    en: {
      secTitle: 'Custom Models', manage: 'Settings', addPrompt: '+ Add Provider & Models...', modelFilterPh: 'Filter models...',
      newChat: 'New Chat', histBtn: 'History', histEmpty: 'No archived sessions yet', archivedToast: 'Previous chat archived',
      undoChat: 'Undo', editBtn: 'Edit', insertCode: 'Insert', wsBindBtn: 'Bind', wsAutoBtn: 'Auto-follow',
      emptyHint: 'Claude/Codex 6-level Thinking (Opt+Cmd+L), Antigravity Prompt + Skills reuse, workspace tools, and main chat sync.',
      placeholder: 'Ask, paste/drop screenshots, type / for Skills or @ for files (Enter to send)...',
      thinking: 'Thinking', thinkingLive: 'Thinking... ({0}c)', thinkingDone: 'Thinking ({0}c)', copy: 'Copy', copied: 'Copied',
      retryBtn: 'Retry', noModels: 'Select Model', wsUnset: 'Dir: Unset', wsPrompt: 'Set workspace root path:',
      agyOn: 'AGY+Skills({0})', agyOff: 'AGY Prompt: Off', pickSkill: '+ Skill', pickImg: '+ Image', skillSearchPh: 'Filter Antigravity Skills to attach...',
      modeConfirm: 'Ask First', modeAuto: 'Auto Run', ctxOff: 'Host Sync: Off', ctxOn: 'Host: {0}({1})',
      quoteSel: '+ Quote({0}c)', quotedTag: 'Quoted({0}c) x', approveBtn: 'Approve & Run', rejectBtn: 'Reject',
      undoBtn: 'Undo Edit', undoneLbl: 'Reverted', appliedLbl: 'Done', rejectedLbl: 'Rejected',
      relayInsert: 'Insert to Composer', relayExec: 'Send to Main Agent', dispatchedTag: 'Task', imgTooLarge: 'Image exceeds size limit',
      effLabels: { off: 'Think: Off', low: 'Think: Low', medium: 'Think: Med', high: 'Think: High', xhigh: 'Think: XHigh', max: 'Think: Max' },
      effDescs: { off: 'Fast direct response', low: 'Light (~2K)', medium: 'Balanced (~8K)', high: 'Deep (~16K)', xhigh: 'Extra high (~32K)', max: 'Max effort (~32K+ / max)' },
      relayPrefix: 'Please apply and verify the following changes in the workspace:\n\n',
      maxSkills: 'Max 3 pinned skills', maxImgs: 'Max 4 images per message', insertedMain: 'Inserted into main composer', rewound: 'Rewound from edited turn', turnDeleted: 'Turn deleted',
      taskBusy: 'Dispatched task still running',
    },
  };

  const fmt = (tpl, args) => String(tpl || '').replace(/\{(\d)\}/g, (_, i) => String(args[i] ?? ''));

  function getCopy(doc) {
    try {
      const raw = String(doc?.documentElement?.getAttribute?.('data-ag-cs-lang') || doc?.documentElement?.getAttribute?.('data-ag-prism-lang') || G.navigator?.language || 'en').toLowerCase();
      if (raw.startsWith('zh')) return UI_COPY['zh-CN'];
    } catch {}
    return UI_COPY.en;
  }
  function markOwned(el) {
    if (!el?.setAttribute) return el;
    for (const [k, v] of NO_TR_ATTRS) el.setAttribute(k, v);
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
    const fn = G.__agPrismCustomModelsComposerExtras?.createBrandSvg;
    if (fn) return fn(doc, brandKey, size);
    return mk(doc, 'span', 'ag-cm-dd-glyph', '*');
  }
  function renderFormattedContent(doc, container, rawText, copyStrings, onInsertCode) {
    const rich = G.__agPrismCustomModelsComposerExtras?.renderRichMessageContent;
    if (rich) return rich(doc, container, rawText, copyStrings, mk, onInsertCode);
    container.replaceChildren(); container.appendChild(mk(doc, 'div', 'ag-cm-text', String(rawText || '')));
  }

  function renderToolEvents(doc, container, toolEvents, copy, cbs, ownerMsg) {
    const fn = G.__agPrismCustomModelsComposerExtras?.renderToolEvents;
    if (fn) return fn(doc, container, toolEvents, copy, cbs, ownerMsg);
  }

  function isVisible(el) {
    if (!el || el.hidden === true || el.isConnected === false) return false;
    const st = el.style;
    if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
    return !el.closest?.('[hidden], .hidden') && (typeof el.checkVisibility !== 'function' || el.checkVisibility());
  }

  const isExcluded = (el) => Boolean(el?.closest?.(EXCLUDED_PANE_SEL));

  function extractCleanText(node) {
    if (!node) return '';
    const walk = (n) => {
      if (!n) return '';
      if (n.nodeType === 3) return n.nodeValue || '';
      if (n.nodeType !== 1) return '';
      try { if (n.matches?.(NOISE_NODE_SEL)) return ''; } catch {}
      const tag = String(n.tagName || '').toUpperCase();
      if (tag === 'BR') return '\n';
      let acc = '';
      if (n.firstChild) { for (let c = n.firstChild; c; c = c.nextSibling) acc += walk(c); }
      else if (Array.isArray(n.children) && n.children.length) { for (const ch of n.children) acc += walk(ch); }
      else if (typeof n.textContent === 'string') acc = n.textContent;
      if (tag === 'PRE' || tag === 'CODE') return tag === 'PRE' ? `\n\`\`\`\n${acc.trim()}\n\`\`\`\n` : acc;
      return /^(?:P|DIV|LI|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE)$/.test(tag) ? `${acc}\n` : acc;
    };
    return walk(node).replace(/^(?:Agent said|You said)\s*\n+/i, '').replace(/^Worked for [^\n]+\n+/i, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  let _cachedFiberKey = '';
  let _cachedFiberWsByCascade = new Map();
  let _metaCache = { ts: 0, title: '', href: '', cid: '', value: null };

  function findActiveConversationView(doc) {
    if (!doc?.querySelectorAll) return null;
    const views = doc.querySelectorAll('[data-testid="conversation-view"]');
    for (let i = 0; i < views.length; i++) if (!isExcluded(views[i]) && isVisible(views[i])) return views[i];
    return null;
  }

  function probeViewCascadeId(activeView) {
    if (!activeView) return '';
    const h = activeView.getAttribute?.('data-cascade-id') ? activeView : activeView.closest?.('[data-cascade-id]');
    const raw = h ? String(h.getAttribute?.('data-cascade-id') || '').trim() : '';
    return UUID_RE.exec(raw)?.[0] || '';
  }

  function findActiveCascadeIdAndWorkspace(doc, win, activeView) {
    let cascadeId = probeViewCascadeId(activeView);
    if (!cascadeId) { const m = UUID_RE.exec(String(win?.location?.href || '')); if (m) cascadeId = m[0]; }
    if (!cascadeId && doc?.querySelectorAll) {
      for (const r of doc.querySelectorAll('[data-testid="conversation-row-sidebar"]')) {
        if (r.getAttribute?.('aria-selected') === 'true' || r.getAttribute?.('data-active') === 'true' || r.getAttribute?.('data-selected') === 'true') {
          const hit = UUID_RE.exec(String(r.getAttribute?.('data-cascade-id') || '').trim())?.[0] || '';
          if (hit) { cascadeId = hit; break; }
        }
      }
    }
    if (cascadeId && _cachedFiberWsByCascade.has(cascadeId)) {
      return { cascadeId, candidateWorkspace: _cachedFiberWsByCascade.get(cascadeId) || '' };
    }
    let ws = '', matchedById = false;
    const decUri = (u) => decodeURIComponent(u.replace(/^file:\/\//i, '')).replace(/^\/+([A-Za-z]:)/, '$1');
    try {
      const rootEl = doc?.getElementById?.('root');
      if (rootEl && !_cachedFiberKey) _cachedFiberKey = Object.keys(rootEl).find((k) => k.startsWith('__reactFiber$')) || '';
      for (let step = 0, cur = rootEl && _cachedFiberKey ? rootEl[_cachedFiberKey] : null; cur && step < 18 && !ws; step++, cur = cur.sibling || cur.child) {
        const val = cur.memoizedProps?.value, sums = val?.store?.getState?.()?.trajectorySummaries?.summaries;
        if (sums && cascadeId && sums[cascadeId]) {
          const ts = sums[cascadeId], wl = ts?.workspaces || ts?.workspaceUris || [];
          if (Array.isArray(wl) && wl.length) {
            const f = wl[0], u = typeof f === 'string' ? f : f?.workspaceFolderAbsoluteUri || f?.uri || '';
            if (u.startsWith('file://')) { ws = decUri(u); matchedById = true; }
          }
        }
        const ps = val?.core?.projectManagementService?.projectsStateProvider?.getState?.();
        if (!ws && !cascadeId && Array.isArray(ps) && ps.length === 1) {
          const u = ps[0]?.uri || ps[0]?.path || ps[0]?.rootUri || '';
          if (typeof u === 'string' && u.trim()) ws = decUri(u);
        }
      }
    } catch {}
    if (ws && cascadeId && matchedById) {
      if (_cachedFiberWsByCascade.size > 24) _cachedFiberWsByCascade.clear();
      _cachedFiberWsByCascade.set(cascadeId, ws);
    }
    return { cascadeId, candidateWorkspace: ws };
  }

  function probeHostConversationMeta(doc, win) {
    const windowTitle = String(doc?.title || ''), href = String(win?.location?.href || ''), now = Date.now();
    const v = findActiveConversationView(doc), domCid = probeViewCascadeId(v);
    if (_metaCache.value && now - _metaCache.ts < 1500 && _metaCache.title === windowTitle && _metaCache.href === href && _metaCache.cid === domCid) {
      return _metaCache.value;
    }
    const { cascadeId, candidateWorkspace } = findActiveCascadeIdAndWorkspace(doc, win, v);
    const nodes = v?.querySelectorAll?.('[data-testid="user-message-content"], [data-testid="agent-response"]');
    const res = { cascadeId, candidateWorkspace, windowTitle, turnCount: Math.min(20, nodes ? nodes.length : 0) };
    _metaCache = { ts: now, title: windowTitle, href, cid: domCid || cascadeId, value: res };
    return res;
  }

  function extractMainConversationSnapshot(doc, win, maxTurns = 8) {
    const windowTitle = String(doc?.title || '');
    if (!doc?.querySelectorAll) return { cascadeId: '', candidateWorkspace: '', windowTitle, turns: [] };
    const v = findActiveConversationView(doc), { cascadeId, candidateWorkspace } = findActiveCascadeIdAndWorkspace(doc, win, v);
    if (!v || maxTurns <= 0) return { cascadeId, candidateWorkspace, windowTitle, turns: [] };
    const q = '[data-testid="user-message-content"],[data-testid="user-message-bubble"],[data-testid="planner-response-text"],[data-testid="agent-response"]';
    const raw = Array.from(v.querySelectorAll(q)).slice(-Math.max(12, maxTurns * 3 + 6)).filter((el) => !isExcluded(el));
    const leaf = raw.filter((n) => !raw.some((o) => o !== n && n.contains?.(o))), turns = [];
    for (const el of leaf) {
      const role = String(el.getAttribute?.('data-testid') || '').startsWith('user-') ? 'user' : 'assistant', content = extractCleanText(el);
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
      if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
      const a = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
      if (a && isExcluded(a)) return '';
      const txt = String(sel.toString() || '').trim();
      return txt.length >= 4 ? txt.slice(0, 6000) : '';
    } catch { return ''; }
  }

  function injectIntoHostComposer(doc, win, text, autoSubmit = false) {
    if (!doc || !text) return false;
    const cands = doc.querySelectorAll?.('.surface-composer [data-lexical-editor="true"], .surface-composer [contenteditable="true"], .surface-composer-card [contenteditable="true"], [data-testid="agent-input-box"] [contenteditable="true"], [id="antigravity.agentSidePanelInputBox"] [contenteditable="true"], .surface-composer textarea') || [];
    let ed = null;
    for (let i = 0; i < cands.length; i++) if (!isExcluded(cands[i]) && isVisible(cands[i])) { ed = cands[i]; break; }
    if (!ed) return false;
    const submit = () => {
      if (!autoSubmit) return;
      setTimeout(() => {
        try {
          const btn = (ed.closest?.('.surface-composer,.surface-composer-card,[data-testid="agent-input-box"]') || doc).querySelector?.('[data-testid="input-send-button"],[data-testid="send-button"],button[type="submit"],button[aria-label*="Send" i],button[aria-label*="发送"]');
          if (btn && !btn.disabled && btn.getAttribute?.('aria-disabled') !== 'true') btn.click?.();
        } catch {}
      }, 45);
    };
    try { ed.focus?.(); } catch {}
    if (typeof ed.value === 'string' && ed.tagName === 'TEXTAREA') {
      ed.value = ed.value ? `${ed.value}\n\n${text}` : text;
      try { ed.dispatchEvent(new (win?.Event || Event)('input', { bubbles: true })); } catch {}
      submit(); return true;
    }
    try {
      const sel = win?.getSelection?.();
      if (sel && !ed.contains?.(sel.anchorNode)) { sel.selectAllChildren?.(ed); sel.collapseToEnd?.(); }
    } catch {}
    try {
      const lx = ed.__lexicalEditor;
      if (lx && typeof lx.dispatchCommand === 'function' && typeof lx._commands?.entries === 'function') {
        for (const [cmd] of lx._commands.entries()) {
          if (cmd && cmd.type === 'CONTROLLED_TEXT_INSERTION_COMMAND') { lx.dispatchCommand(cmd, text); submit(); return true; }
        }
      }
    } catch {}
    try {
      const IE = win?.InputEvent;
      if (typeof IE === 'function' && ed.hasAttribute?.('data-lexical-editor')) {
        const bi = new IE('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text });
        if (ed.dispatchEvent(bi) === false) { submit(); return true; }
      }
    } catch {}
    try { if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) { submit(); return true; } } catch {}
    if (ed.hasAttribute?.('data-lexical-editor')) return false;
    try {
      ed.textContent = ed.textContent ? `${ed.textContent}\n\n${text}` : text;
      const Ev = win?.InputEvent || win?.Event;
      if (typeof Ev === 'function') ed.dispatchEvent(new Ev('input', { bubbles: true, data: text, inputType: 'insertText' }));
      submit(); return true;
    } catch { return false; }
  }

  function upsertMessageCard(doc, existingCard, msg, copy, callbacks = {}) {
    const card = existingCard || mk(doc, 'div', 'ag-cm-msg');
    card.setAttribute('data-role', msg.role);
    const renderComp = bridgeApi.ui.renderCompactionCard || G.__agPrismCustomModelsComposerExtras?.renderCompactionCard;
    if (msg.compaction && typeof renderComp === 'function') return renderComp(doc, card, msg, copy);
    if (msg.role === 'user') {
      card.replaceChildren();
      if (typeof bridgeApi.ui.renderUserCardBody === 'function') {
        bridgeApi.ui.renderUserCardBody(doc, card, msg, copy, callbacks);
        return card;
      }
      card.appendChild(mk(doc, 'div', 'ag-cm-text', msg.content || ''));
      return card;
    }
    if (!card.__slots) {
      const meta = mk(doc, 'div', 'ag-cm-msg-meta'), thinkDet = mk(doc, 'details', 'ag-cm-think');
      const thinkSum = mk(doc, 'summary', '', copy.thinking), thinkBody = mk(doc, 'div', 'ag-cm-think-body', '');
      thinkDet.hidden = true;
      thinkDet.addEventListener('toggle', () => {
        const cur = Boolean(thinkDet.open);
        if (thinkDet.__lastSetOpen === cur) thinkDet.__lastSetOpen = null;
        else thinkDet.__userToggled = true;
        if (cur && thinkBody.__lazyRaw) {
          const raw = thinkBody.__lazyRaw;
          thinkBody.__lazyRaw = '';
          renderFormattedContent(doc, thinkBody, raw, copy);
        }
      });
      thinkDet.appendChild(thinkSum); thinkDet.appendChild(thinkBody);
      const toolsSlot = mk(doc, 'div', ''), contentBox = mk(doc, 'div', 'ag-cm-msg-content'), relaySlot = mk(doc, 'div', '');
      for (const n of [meta, thinkDet, toolsSlot, contentBox, relaySlot]) card.appendChild(n);
      card.__slots = { meta, thinkDet, thinkSum, thinkBody, toolsSlot, contentBox, relaySlot };
    }

    const s = card.__slots, isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const effTag = msg.effort ? ` · ${copy.effLabels[msg.effort] || msg.effort}` : '';
    const stopTag = msg.stopped ? ` · ${isZh ? '已停止' : 'Stopped'}` : '';
    const fmtTok = (n) => (Number.isFinite(n) ? (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)) : '?');
    const u = msg.usage;
    const uStr = u && (u.inputTokens || u.outputTokens)
      ? `${fmtTok(u.inputTokens || 0)}↑${u.cachedTokens ? `(${fmtTok(u.cachedTokens)}⚡)` : ''}/${fmtTok(u.outputTokens)}${u.partialOutputTokens ? '+?' : ''}↓`
      : '';
    const latStr = msg.latencyMs ? (bridgeApi.ui.formatLatency ? bridgeApi.ui.formatLatency(msg.latencyMs) : `${msg.latencyMs}ms`) : '';
    const rightMeta = [uStr, latStr].filter(Boolean).join(' · ');
    const liveTaskId = msg.streaming && msg.dispatchTaskId ? msg.dispatchTaskId : '';
    const metaSig = `${msg.modelLabel || ''}|${effTag}|${stopTag}|${rightMeta}|${liveTaskId}`;
    if (s.meta.__sig !== metaSig) {
      s.meta.__sig = metaSig; s.meta.replaceChildren();
      s.meta.appendChild(mk(doc, 'span', '', `${msg.modelLabel || 'Assistant'}${effTag}${stopTag}`));
      if (rightMeta || liveTaskId) {
        const rWrap = mk(doc, 'span', 'ag-cm-hd-right');
        if (rightMeta) rWrap.appendChild(mk(doc, 'span', '', rightMeta));
        if (liveTaskId && typeof callbacks.onCancelDispatch === 'function') {
          const stpBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', isZh ? '■ 停止' : '■ Stop');
          stpBtn.type = 'button';
          stpBtn.setAttribute('data-testid', 'prism-cm-cancel-dispatch-btn');
          stpBtn.addEventListener('click', () => { stpBtn.disabled = true; callbacks.onCancelDispatch(msg, stpBtn); });
          rWrap.appendChild(stpBtn);
        }
        s.meta.appendChild(rWrap);
      }
    }

    if (msg.reasoning) {
      s.thinkDet.hidden = false;
      const rLen = msg.reasoning.length, thinkLive = Boolean(msg.streaming && !msg.content);
      const wantOpen = Boolean((msg.streaming || msg.stopped) && !msg.content);
      s.thinkSum.textContent = fmt((thinkLive ? copy.thinkingLive : copy.thinkingDone) || copy.thinking, [rLen]);
      if (!s.thinkDet.__userToggled && Boolean(s.thinkDet.open) !== wantOpen) {
        s.thinkDet.__lastSetOpen = wantOpen;
        s.thinkDet.open = wantOpen;
      }
      const isOpen = Boolean(s.thinkDet.open);
      const thinkKey = `${thinkLive ? 'L' : isOpen ? 'D' : 'C'}:${msg.reasoning}`;
      if (s.thinkBody.__sig !== thinkKey) {
        if (thinkLive) {
          s.thinkBody.__lazyRaw = '';
          const prevR = s.thinkBody.__raw || '', tn = s.thinkBody.firstChild;
          if (s.thinkBody.__mode === 'L' && prevR && msg.reasoning.startsWith(prevR) && tn?.appendData) tn.appendData(msg.reasoning.slice(prevR.length));
          else if (doc.createTextNode && s.thinkBody.replaceChildren) s.thinkBody.replaceChildren(doc.createTextNode(msg.reasoning));
          else s.thinkBody.textContent = msg.reasoning;
          s.thinkBody.__mode = 'L'; s.thinkBody.__raw = msg.reasoning;
        } else if (isOpen) {
          s.thinkBody.__mode = 'D'; s.thinkBody.__raw = ''; s.thinkBody.__lazyRaw = '';
          renderFormattedContent(doc, s.thinkBody, msg.reasoning, copy);
        } else {
          s.thinkBody.__mode = 'C'; s.thinkBody.__raw = ''; s.thinkBody.__lazyRaw = msg.reasoning;
          s.thinkBody.replaceChildren();
        }
        s.thinkBody.__sig = thinkKey;
      }
    } else {
      s.thinkDet.hidden = true;
    }

    const evArr = Array.isArray(msg.toolEvents) ? msg.toolEvents : [];
    const toolsSig = `${msg.__toolsVer || 0}:${evArr.length}:${evArr.map((e) => `${e.id || e.name}:${e.status}:${e.durationMs || 0}:${e.undone ? 1 : 0}:${e.approvalId || ''}:${(e.diffText || '').length}:${(e.outputPreview || '').length}`).join(',')}`;
    if (s.toolsSlot.__sig !== toolsSig) {
      s.toolsSlot.__sig = toolsSig; s.toolsSlot.replaceChildren();
      if (evArr.length) renderToolEvents(doc, s.toolsSlot, evArr, copy, callbacks, msg);
    }

    if (!msg.content && msg.streaming) {
      if (s.contentBox.__raw !== '__WAIT__') {
        s.contentBox.__raw = '__WAIT__'; s.contentBox.replaceChildren();
        const w = mk(doc, 'div', 'ag-cm-wait');
        w.appendChild(mk(doc, 'span', 'ag-cm-wait-dot'));
        w.appendChild(mk(doc, 'span', '', isZh ? '正在等待模型响应...' : 'Waiting for model...'));
        s.contentBox.appendChild(w);
      }
    } else if (msg.stopped && !msg.content) {
      if (s.contentBox.__raw !== '__STOPPED__') {
        s.contentBox.__raw = '__STOPPED__'; s.contentBox.replaceChildren();
        s.contentBox.appendChild(mk(doc, 'div', 'ag-cm-stopped', isZh ? '⏹ 已停止生成' : '⏹ Generation stopped'));
      }
    } else if (msg.error && typeof bridgeApi.ui.renderErrorCard === 'function') {
      const errSig = `__ERR__:${msg.errorText || msg.content || ''}:${msg.effort || ''}:${msg.fromTask ? 1 : 0}`;
      if (s.contentBox.__raw !== errSig) {
        s.contentBox.__raw = errSig;
        bridgeApi.ui.renderErrorCard(doc, s.contentBox, msg, copy, callbacks);
      }
    } else if (s.contentBox.__raw !== (msg.content || '')) {
      s.contentBox.__raw = msg.content || '';
      renderFormattedContent(doc, s.contentBox, msg.content || '', copy, callbacks.onInsertCode);
    }

    const relaySig = msg.streaming ? 'S' : `${msg.error ? 'E' : 'O'}:${msg.stopped ? 1 : 0}:${msg.fromTask ? 1 : 0}:${(msg.content || '').length}`;
    if (s.relaySlot.__sig !== relaySig) {
      s.relaySlot.__sig = relaySig;
      s.relaySlot.replaceChildren();
      if (!msg.streaming && (msg.content || msg.error || msg.stopped)) {
        const relayBar = mk(doc, 'div', 'ag-cm-relay-bar');
        if (msg.error) relayBar.setAttribute('data-vis', '1');
        if (msg.error && !msg.fromTask && !bridgeApi.ui.renderErrorCard && typeof callbacks.onRetry === 'function') {
          const retryBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.retryBtn || 'Retry');
          retryBtn.type = 'button'; retryBtn.addEventListener('click', () => callbacks.onRetry(msg));
          relayBar.appendChild(retryBtn);
        } else if (!msg.error && msg.content) {
          const cpAllBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.copy);
          cpAllBtn.type = 'button';
          cpAllBtn.addEventListener('click', () => {
            try { G.navigator?.clipboard?.writeText?.(msg.content); cpAllBtn.textContent = copy.copied; setTimeout(() => { cpAllBtn.textContent = copy.copy; }, 1400); } catch {}
          });
          relayBar.appendChild(cpAllBtn);
          if (typeof callbacks.onRelay === 'function') {
            const insBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.relayInsert), execBtn = mk(doc, 'button', 'ag-cm-icon-btn', copy.relayExec);
            insBtn.type = execBtn.type = 'button';
            insBtn.addEventListener('click', () => callbacks.onRelay(msg.content, false));
            execBtn.addEventListener('click', () => callbacks.onRelay(`${copy.relayPrefix}${msg.content}`, true));
            relayBar.appendChild(insBtn); relayBar.appendChild(execBtn);
          }
        }
        if (typeof callbacks.onDeleteMsg === 'function') {
          const delBtn = mk(doc, 'button', 'ag-cm-icon-btn', '×');
          delBtn.type = 'button'; delBtn.addEventListener('click', () => callbacks.onDeleteMsg(msg));
          relayBar.appendChild(delBtn);
        }
        if (relayBar.children?.length || relayBar.firstChild) s.relaySlot.appendChild(relayBar);
      }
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
  if (typeof require === 'function') {
    try { Object.assign(bridgeApi.ui, require('./custom-models-ui-kit.js')); } catch {}
  }
  if (typeof module === 'object' && module.exports) module.exports = bridgeApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
