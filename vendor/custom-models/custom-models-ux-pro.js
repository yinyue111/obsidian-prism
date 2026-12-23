// Obsidian Prism — Custom Models UX Pro (Loose/Nested Markdown, Classified Error Cards, Tool Humanizer, Pill Status Dot, Toast, Undo & Starter Empty State)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe).
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const UX_PRO_CSS = [
    '.ag-cm-pill-dot{width:7px;height:7px;border-radius:999px;flex:0 0 7px;background:#60A5FA}.ag-cm-pill-dot[data-st="streaming"]{background:var(--primary,#669DF6);animation:ag-cm-pulse 1.15s ease-in-out infinite}.ag-cm-pill-dot[data-st="approval"]{background:#F59E0B;animation:ag-cm-pulse .95s ease-in-out infinite}.ag-cm-pill-dot[data-st="error"]{background:#EF4444}html[data-ag-cs-motion="off"] .ag-cm-pill-dot{animation:none!important}',
    '.ag-cm-stopped{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:7px;background:rgba(148,163,184,.1);border:1px solid rgba(148,163,184,.2);color:var(--muted-foreground,#94A3B8);font-size:11.5px;width:fit-content}',
    '.ag-cm-err-card{display:flex;flex-direction:column;gap:6px;padding:9px 11px;border-radius:10px;border:1px solid rgba(239,68,68,.34);background:rgba(239,68,68,.08)}html[data-ag-cs-theme="light"] .ag-cm-err-card{background:#FEF2F2;border-color:rgba(220,38,38,.26)}.ag-cm-err-hd{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#FCA5A5}html[data-ag-cs-theme="light"] .ag-cm-err-hd{color:#B91C1C}.ag-cm-err-hint{font-size:11.5px;color:var(--muted-foreground,#94A3B8);line-height:1.45}.ag-cm-err-acts{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.ag-cm-err-raw{font-size:11px;color:var(--muted-foreground,#94A3B8)}.ag-cm-err-raw summary{cursor:pointer;user-select:none}.ag-cm-err-raw pre{margin:4px 0 0;padding:6px 8px;border-radius:6px;background:rgba(0,0,0,.22);white-space:pre-wrap;word-break:break-word;font-size:10.8px;max-height:130px;overflow-y:auto}html[data-ag-cs-theme="light"] .ag-cm-err-raw pre{background:rgba(15,23,42,.05)}',
    '.ag-cm-tool-st{flex:0 0 auto;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;font-size:10.5px;padding:1px 6px;border-radius:5px;background:rgba(148,163,184,.12);color:var(--muted-foreground,#94A3B8)}.ag-cm-tool-st[data-k="ok"]{color:#4ADE80;background:rgba(34,197,94,.12)}html[data-ag-cs-theme="light"] .ag-cm-tool-st[data-k="ok"]{color:#15803D}.ag-cm-tool-st[data-k="err"]{color:#F87171;background:rgba(239,68,68,.13)}html[data-ag-cs-theme="light"] .ag-cm-tool-st[data-k="err"]{color:#B91C1C}.ag-cm-tool-spin{width:6px;height:6px;border-radius:999px;background:var(--primary,#669DF6);animation:ag-cm-pulse 1s ease-in-out infinite}',
    '.ag-cm-toast{position:absolute;left:50%;bottom:calc(100% + 6px);transform:translateX(-50%);z-index:35;padding:5px 11px;border-radius:999px;border:1px solid rgba(102,157,246,.36);background:var(--ag-cs-tonal-2,#161924);color:var(--foreground,#F2F2F5);font-size:11.5px;font-weight:500;box-shadow:0 8px 22px rgba(0,0,0,.38);pointer-events:none;white-space:nowrap;max-width:90%;overflow:hidden;text-overflow:ellipsis}html[data-ag-cs-theme="light"] .ag-cm-toast{background:#FFF;color:#0F172A;box-shadow:0 6px 18px rgba(15,23,42,.15)}.ag-cm-toast[data-warn="1"]{border-color:rgba(245,158,11,.45);color:#FCD34D}html[data-ag-cs-theme="light"] .ag-cm-toast[data-warn="1"]{color:#B45309}.ag-cm-toast[hidden]{display:none!important}',
    '.ag-cm-undo-top{margin:6px 12px 0;flex:0 0 auto}.ag-cm-undo-top[hidden]{display:none!important}.ag-cm-tok-badge{font-size:10.5px;padding:0 6px;height:22px;border-radius:999px;background:rgba(148,163,184,.1);color:var(--muted-foreground,#94A3B8);display:inline-flex;align-items:center;margin-left:auto;white-space:nowrap}',
    '.ag-cm-empty-box{margin:auto;padding:22px 14px;max-width:380px;display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center}.ag-cm-starter-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;width:100%}.ag-cm-starter-btn{padding:8px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.2);background:rgba(148,163,184,.05);color:inherit;font-size:11.8px;font-weight:500;cursor:pointer;text-align:left;transition:border-color .13s,background-color .13s}html[data-ag-cs-theme="light"] .ag-cm-starter-btn{background:#FFF;border-color:rgba(15,23,42,.11)}.ag-cm-starter-btn:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.1)}.ag-cm-kbd-row{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;font-size:10.5px;color:var(--muted-foreground,#94A3B8)}.ag-cm-kbd{padding:1px 5px;border-radius:4px;border:1px solid rgba(148,163,184,.24);background:rgba(148,163,184,.08);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px}',
    '.ag-cm-code-pre[data-wrap="1"]{white-space:pre-wrap;word-break:break-word;overflow-x:hidden}.ag-cm-dd-mgr-btn[data-on="1"]{border-color:var(--primary,#669DF6);color:var(--primary,#669DF6);background:rgba(102,157,246,.12)}.ag-cm-md-del{text-decoration:line-through;opacity:.76}.ag-cm-md-chk{display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;margin-right:5px;border-radius:3px;border:1px solid rgba(148,163,184,.38);font-size:9.5px;vertical-align:-1px}.ag-cm-md-chk[data-on="1"]{background:rgba(34,197,94,.18);border-color:rgba(34,197,94,.5);color:#4ADE80}html[data-ag-cs-theme="light"] .ag-cm-md-chk[data-on="1"]{color:#15803D}.ag-cm-md-sublist{margin:2px 0;padding-left:16px}',
    '.ag-cm-relay-bar{opacity:.54;transition:opacity .14s ease}.ag-cm-msg:hover .ag-cm-relay-bar,.ag-cm-msg:focus-within .ag-cm-relay-bar,.ag-cm-relay-bar[data-vis="1"]{opacity:1}',
    '.ag-cm-compact-card{padding:7px 11px;border-radius:9px;border:1px dashed rgba(102,157,246,.4);background:rgba(102,157,246,.07);font-size:11.5px;color:var(--muted-foreground,#94A3B8)}.ag-cm-compact-card>summary{cursor:pointer;font-weight:600;color:var(--primary,#669DF6);user-select:none}.ag-cm-compact-body{margin-top:7px;padding-top:7px;border-top:1px solid rgba(148,163,184,.16);color:var(--foreground,#F2F2F5)}html[data-ag-cs-theme="light"] .ag-cm-compact-body{color:#0F172A}.ag-cm-tok-badge[data-warn="1"]{color:#F59E0B;background:rgba(245,158,11,.14)}',
  ].join('');

  const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };
  const sa = (e, k, v) => e?.setAttribute?.(k, v);
  const on = (e, t, f) => e?.addEventListener?.(t, f);

  function getMk(doc) {
    return G.__agPrismCustomModelsContextBridge?.ui?.mk || ((d, t, c, tx) => {
      const e = d.createElement(t);
      if (c) e.className = c;
      if (tx !== undefined && tx !== null) e.textContent = String(tx);
      sa(e, 'data-ag-prism-cm-owned', '1');
      return e;
    });
  }

  function formatLatency(ms) {
    const n = Math.round(Number(ms) || 0);
    if (n <= 0) return '';
    if (n < 1000) return `${n}ms`;
    if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
    const m = Math.floor(n / 60000), s = Math.round((n % 60000) / 1000);
    return s > 0 ? `${m}m${s}s` : `${m}m`;
  }

  const TOOL_VERBS = {
    read_workspace_file: ['读取', 'Read'],
    search_in_workspace: ['搜索', 'Search'],
    list_workspace_files: ['目录', 'List'],
    edit_workspace_file: ['修改', 'Edit'],
    write_workspace_file: ['写入', 'Write'],
    delete_workspace_file: ['删除', 'Delete'],
    run_terminal_command: ['终端', 'Run'],
    load_skill: ['技能', 'Skill'],
    fetch_web_url: ['网页', 'Fetch'],
    call_mcp_tool: ['MCP', 'MCP'],
  };

  function shortenToolTarget(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (s.includes('/') && !s.includes(' ')) {
      const segs = s.replace(/\\/g, '/').split('/').filter(Boolean);
      return segs.length > 2 ? `${segs[segs.length - 2]}/${segs[segs.length - 1]}` : segs.join('/');
    }
    return s.length > 42 ? `${s.slice(0, 41)}…` : s;
  }

  function formatToolStepLabel(ev, isZh) {
    const pair = TOOL_VERBS[ev?.name];
    const verb = pair ? (isZh ? pair[0] : pair[1]) : String(ev?.name || 'tool');
    const target = shortenToolTarget(ev?.relPath || ev?.summary || '');
    return target ? `${verb} · ${target}` : verb;
  }

  function createToolRowEl(doc, ev, isZh) {
    const mk = getMk(doc);
    const row = mk(doc, 'div', 'ag-cm-tool-row');
    const lbl = mk(doc, 'span', 'ag-cm-dd-name', formatToolStepLabel(ev, isZh));
    if (ev?.summary) lbl.title = `${ev.name}(${ev.summary})`;
    const st = mk(doc, 'span', 'ag-cm-tool-st');
    const dur = formatLatency(ev?.durationMs);
    if (ev?.status === 'running') {
      ap(st, mk(doc, 'span', 'ag-cm-tool-spin'), mk(doc, 'span', '', isZh ? '执行中' : 'Running'));
    } else if (ev?.status === 'error' || ev?.status === 'rejected') {
      sa(st, 'data-k', 'err');
      st.textContent = `✕ ${ev?.error ? String(ev.error).slice(0, 22) : (isZh ? '失败' : 'Error')}`;
    } else {
      sa(st, 'data-k', 'ok');
      st.textContent = dur ? `✓ ${dur}` : '✓';
    }
    return ap(row, lbl, st);
  }

  function isSafeHref(raw) {
    const s = String(raw || '').trim();
    if (!/^(?:https?:\/\/|mailto:)/i.test(s)) return false;
    try { const p = new URL(s).protocol; return p === 'https:' || p === 'http:' || p === 'mailto:'; } catch { return false; }
  }

  const INLINE_MD_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|(?<!\*)\*[^*\s][^*\n]*?\*(?!\*)|(?<!!)\[([^\]\n]{1,160})\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)|(?<![("'`])\bhttps?:\/\/[^\s<>()]+)/g;

  function appendInlineMd(doc, parent, lineText, mk) {
    const src = String(lineText || '');
    INLINE_MD_RE.lastIndex = 0;
    let last = 0, m;
    const addTxt = (s) => {
      if (!s) return;
      ap(parent, typeof doc.createTextNode === 'function' ? doc.createTextNode(s) : mk(doc, 'span', '', s));
    };
    const mkA = (href, txt) => {
      const a = mk(doc, 'a', 'ag-cm-md-a', txt);
      sa(a, 'href', href); sa(a, 'target', '_blank'); sa(a, 'rel', 'noopener noreferrer');
      return a;
    };
    while ((m = INLINE_MD_RE.exec(src)) !== null) {
      if (m.index > last) addTxt(src.slice(last, m.index));
      const tok = m[0];
      if (tok[0] === '`') ap(parent, mk(doc, 'code', 'ag-cm-md-code', tok.slice(1, -1)));
      else if (tok.startsWith('**')) ap(parent, mk(doc, 'strong', 'ag-cm-md-b', tok.slice(2, -2)));
      else if (tok.startsWith('~~')) ap(parent, mk(doc, 'del', 'ag-cm-md-del', tok.slice(2, -2)));
      else if (tok[0] === '*') ap(parent, mk(doc, 'em', 'ag-cm-md-em', tok.slice(1, -1)));
      else if (m[2] && m[3] && isSafeHref(m[3])) ap(parent, mkA(m[3], m[2]));
      else if (/^https?:\/\//i.test(tok)) {
        const clean = tok.replace(/[.,;:!?]+$/, ''), trail = tok.slice(clean.length);
        if (isSafeHref(clean)) { ap(parent, mkA(clean, clean)); if (trail) addTxt(trail); }
        else addTxt(tok);
      } else addTxt(tok);
      last = INLINE_MD_RE.lastIndex;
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
  const LIST_MARKER_RE = /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/;

  function peekNextNonBlank(lines, fromIdx) {
    for (let j = fromIdx; j < lines.length; j++) if (lines[j].trim()) return lines[j];
    return '';
  }

  function appendListItemContent(doc, li, bodyTxt, mk) {
    const tm = /^\[([ xX])\]\s+([\s\S]*)$/.exec(bodyTxt);
    if (tm) {
      const checked = tm[1].toLowerCase() === 'x';
      const chk = mk(doc, 'span', 'ag-cm-md-chk', checked ? '✓' : '');
      sa(chk, 'data-on', checked ? '1' : '0');
      ap(li, chk);
      appendInlineMd(doc, li, tm[2], mk);
    } else {
      appendInlineMd(doc, li, bodyTxt, mk);
    }
  }

  function renderMarkdownSegment(doc, container, rawSegment, mk) {
    const text = String(rawSegment || '').replace(/\r\n/g, '\n');
    if (!text.trim()) {
      if (text) ap(container, mk(doc, 'div', 'ag-cm-text', text));
      return;
    }
    const lines = text.split('\n');
    let paraLines = [], listEl = null, listKind = '', lastTopLi = null, subListEl = null, subListKind = '';
    const flushPara = () => {
      if (!paraLines.length) return;
      const p = mk(doc, 'p', 'ag-cm-md-p');
      for (let i = 0; i < paraLines.length; i++) {
        if (i > 0) ap(p, mk(doc, 'br', ''));
        appendInlineMd(doc, p, paraLines[i], mk);
      }
      ap(container, p);
      paraLines = [];
    };
    const flushList = () => { listEl = null; listKind = ''; lastTopLi = null; subListEl = null; subListKind = ''; };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) {
        flushPara();
        if (listEl) {
          const nxt = peekNextNonBlank(lines, i + 1);
          if (!LIST_MARKER_RE.test(nxt) && !/^\s{2,}\S/.test(nxt)) flushList();
        }
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
        flushPara(); flushList();
        const headers = splitPipeCells(line);
        const aligns = splitPipeCells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'));
        const tblWrap = mk(doc, 'div', 'ag-cm-tbl-wrap'), tbl = mk(doc, 'table', 'ag-cm-tbl');
        const thead = mk(doc, 'thead', ''), trH = mk(doc, 'tr', '');
        headers.forEach((hTxt, ci) => {
          const th = mk(doc, 'th', '');
          if (aligns[ci] && aligns[ci] !== 'left') th.style.textAlign = aligns[ci];
          appendInlineMd(doc, th, hTxt, mk); ap(trH, th);
        });
        ap(tbl, ap(thead, trH));
        const tbody = mk(doc, 'tbody', '');
        i += 2;
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          const cells = splitPipeCells(lines[i]), trB = mk(doc, 'tr', '');
          for (let ci = 0; ci < headers.length; ci++) {
            const td = mk(doc, 'td', '');
            if (aligns[ci] && aligns[ci] !== 'left') td.style.textAlign = aligns[ci];
            appendInlineMd(doc, td, cells[ci] || '', mk); ap(trB, td);
          }
          ap(tbody, trB); i++;
        }
        i--;
        ap(container, ap(tblWrap, ap(tbl, tbody)));
        continue;
      }
      const hm = line.match(/^(#{1,6})\s+(.+)$/);
      if (hm) {
        flushPara(); flushList();
        const h = mk(doc, 'div', 'ag-cm-md-h');
        sa(h, 'data-lv', String(hm[1].length));
        appendInlineMd(doc, h, hm[2], mk);
        ap(container, h);
        continue;
      }
      if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
        flushPara(); flushList();
        ap(container, mk(doc, 'hr', 'ag-cm-md-hr'));
        continue;
      }
      const lm = LIST_MARKER_RE.exec(line);
      if (lm) {
        flushPara();
        const indent = lm[1].replace(/\t/g, '  ').length;
        const want = lm[2] ? 'ul' : 'ol';
        const startNum = lm[3] ? Number(lm[3]) : 1;
        if (indent >= 2 && lastTopLi) {
          if (!subListEl || subListKind !== want) {
            subListKind = want;
            subListEl = mk(doc, want, 'ag-cm-md-list ag-cm-md-sublist');
            if (want === 'ol' && startNum > 1) sa(subListEl, 'start', String(startNum));
            ap(lastTopLi, subListEl);
          }
          const subLi = mk(doc, 'li', '');
          appendListItemContent(doc, subLi, lm[4], mk);
          ap(subListEl, subLi);
        } else {
          subListEl = null; subListKind = '';
          if (listKind !== want || !listEl) {
            listKind = want;
            listEl = mk(doc, want, 'ag-cm-md-list');
            if (want === 'ol' && startNum > 1) sa(listEl, 'start', String(startNum));
            ap(container, listEl);
          }
          const li = mk(doc, 'li', '');
          appendListItemContent(doc, li, lm[4], mk);
          ap(listEl, li);
          lastTopLi = li;
        }
        continue;
      }
      if (listEl && lastTopLi && /^\s{2,}\S/.test(line)) {
        const contP = mk(doc, 'div', 'ag-cm-md-p');
        appendInlineMd(doc, contP, line.trim(), mk);
        ap(lastTopLi, contP);
        continue;
      }
      const qm = line.match(/^\s*>\s?(.*)$/);
      if (qm) {
        flushPara(); flushList();
        const bq = mk(doc, 'blockquote', 'ag-cm-md-quote');
        appendInlineMd(doc, bq, qm[1], mk);
        ap(container, bq);
        continue;
      }
      flushList();
      paraLines.push(line);
    }
    flushPara();
  }

  const FENCE_RE = /```([^\s`]*)[^\r\n`]*(?:\r?\n([\s\S]*?)(```|$)|[ \t]*$)/g;

  function findStableMarkdownCutoff(text) {
    FENCE_RE.lastIndex = 0;
    let lastIdx = 0, safeCut = 0, m;
    while ((m = FENCE_RE.exec(text)) !== null) {
      const gap = text.slice(lastIdx, m.index), nn = gap.lastIndexOf('\n\n');
      if (nn >= 0) safeCut = lastIdx + nn + 2;
      if (m[3] !== '```') return safeCut;
      lastIdx = FENCE_RE.lastIndex;
      if (m[0].length === 0) break;
    }
    const tailGap = text.slice(lastIdx), tailNn = tailGap.lastIndexOf('\n\n');
    if (tailNn >= 0) safeCut = lastIdx + tailNn + 2;
    return safeCut;
  }

  function appendRichSlice(doc, container, sliceText, copyStrings, mk, onInsertCode, allowEmpty) {
    if (!sliceText && !allowEmpty) return;
    const isZh = Boolean(copyStrings?.secTitle?.includes('第三方') || copyStrings?.copy === '复制');
    const localRe = new RegExp(FENCE_RE.source, 'g');
    let lastIdx = 0, match;
    while ((match = localRe.exec(sliceText)) !== null) {
      if (match.index > lastIdx) renderMarkdownSegment(doc, container, sliceText.slice(lastIdx, match.index), mk);
      const lang = match[1] || 'code', codeBody = match[2] || '';
      const wrap = mk(doc, 'div', 'ag-cm-code-wrap'), hd = mk(doc, 'div', 'ag-cm-code-hd'), btnGrp = mk(doc, 'span', 'ag-cm-hd-right');
      const preEl = mk(doc, 'pre', 'ag-cm-code-pre', codeBody);
      ap(hd, mk(doc, 'span', '', lang));
      const wrapBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', isZh ? '换行' : 'Wrap');
      wrapBtn.type = 'button';
      on(wrapBtn, 'click', () => {
        const next = preEl.getAttribute?.('data-wrap') !== '1';
        if (next) { sa(preEl, 'data-wrap', '1'); sa(wrapBtn, 'data-on', '1'); }
        else { preEl.removeAttribute?.('data-wrap'); wrapBtn.removeAttribute?.('data-on'); }
      });
      ap(btnGrp, wrapBtn);
      if (typeof onInsertCode === 'function' && codeBody.trim()) {
        const insBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copyStrings.insertCode || 'Insert');
        insBtn.type = 'button'; on(insBtn, 'click', () => onInsertCode(codeBody));
        ap(btnGrp, insBtn);
      }
      const cpBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copyStrings.copy || 'Copy');
      cpBtn.type = 'button';
      on(cpBtn, 'click', () => {
        try { G.navigator?.clipboard?.writeText?.(codeBody); cpBtn.textContent = copyStrings.copied || 'Copied'; setTimeout(() => { cpBtn.textContent = copyStrings.copy || 'Copy'; }, 1400); } catch {}
      });
      ap(container, ap(wrap, ap(hd, ap(btnGrp, cpBtn)), preEl));
      lastIdx = localRe.lastIndex;
      if (match[0].length === 0) break;
    }
    if (lastIdx < sliceText.length || (sliceText.length === 0 && allowEmpty)) renderMarkdownSegment(doc, container, sliceText.slice(lastIdx), mk);
  }

  function childLen(el) { return el?.childNodes ? el.childNodes.length : el?.children ? el.children.length : 0; }
  function trimChildrenTo(el, keep) {
    while (childLen(el) > keep) {
      const last = el.lastChild || (el.children ? el.children[el.children.length - 1] : null);
      if (!last) break;
      if (typeof last.remove === 'function') last.remove();
      else if (typeof el.removeChild === 'function') el.removeChild(last);
      else if (el.children) el.children.pop();
      else break;
    }
  }

  function renderRichMessageContent(doc, container, rawText, copyStrings, mk, onInsertCode) {
    const text = String(rawText || '');
    const prevStable = typeof container.__stableSrc === 'string' ? container.__stableSrc : '';
    if (!prevStable || !text.startsWith(prevStable)) {
      container.replaceChildren(); container.__stableSrc = ''; container.__stableNodes = 0;
    } else {
      trimChildrenTo(container, container.__stableNodes || 0);
    }
    const curStableLen = container.__stableSrc.length, nextStableLen = findStableMarkdownCutoff(text);
    if (nextStableLen > curStableLen) {
      appendRichSlice(doc, container, text.slice(curStableLen, nextStableLen), copyStrings, mk, onInsertCode, false);
      container.__stableSrc = text.slice(0, nextStableLen);
      container.__stableNodes = childLen(container);
    }
    const tail = text.slice(container.__stableSrc.length);
    if (tail || text.length === 0) appendRichSlice(doc, container, tail, copyStrings, mk, onInsertCode, text.length === 0);
  }

  function classifyErrorText(rawErr, isZh) {
    const s = String(rawErr || '').trim();
    if (/timed?\s*out|exceeded max wall|deadline|etimedout/i.test(s)) {
      return { kind: 'timeout', title: isZh ? '请求响应超时' : 'Request Timed Out', hint: isZh ? '高档思考耗时过长或连接中断，可降一档思考重试。' : 'High reasoning effort took too long. Try lowering effort.' };
    }
    if (/\b429\b|rate.?limit|quota|too many requests|overload|529/i.test(s)) {
      return { kind: 'rate', title: isZh ? '触发限流或配额上限' : 'Rate Limited / Overloaded', hint: isZh ? '当前模型并发或额度受限，建议切换模型或稍后重试。' : 'Rate limit or capacity reached. Switch model or retry shortly.' };
    }
    if (/\b(?:401|403)\b|api.?key|unauthorized|forbidden|authentication/i.test(s)) {
      return { kind: 'auth', title: isZh ? '接口密钥校验失败' : 'Authentication Failed', hint: isZh ? '请检查该分组下的 Base URL 与 API Key。' : 'Check Base URL and API Key in Provider Settings.' };
    }
    return { kind: 'upstream', title: isZh ? '上游服务请求异常' : 'Upstream Service Error', hint: isZh ? '中转网关返回异常，可直接重试或切换模型。' : 'Gateway returned an error. Retry or switch model.' };
  }

  function renderErrorCard(doc, container, msg, copy, callbacks = {}) {
    const mk = getMk(doc);
    const isZh = Boolean(copy?.secTitle?.includes('第三方'));
    container.replaceChildren();
    container.__stableSrc = '';
    container.__stableNodes = 0;
    const cRaw = String(msg.content || ''), splitIdx = cRaw.lastIndexOf('\n\n[Error] ');
    const partial = (splitIdx >= 0 ? cRaw.slice(0, splitIdx) : cRaw.startsWith('[Error] ') ? '' : cRaw).trim();
    let errBody = String(msg.errorText || (splitIdx >= 0 ? cRaw.slice(splitIdx + 10) : cRaw)).trim();
    if (errBody.startsWith('[Error] ')) errBody = errBody.slice(8).trim();
    if (partial) renderRichMessageContent(doc, container, partial, copy, mk, callbacks.onInsertCode);

    const info = classifyErrorText(errBody, isZh);
    const card = mk(doc, 'div', 'ag-cm-err-card');
    sa(card, 'data-testid', 'prism-cm-error-card');
    sa(card, 'data-err-kind', info.kind);
    ap(card, mk(doc, 'div', 'ag-cm-err-hd', `⚠ ${info.title}`), mk(doc, 'div', 'ag-cm-err-hint', info.hint));

    const acts = mk(doc, 'div', 'ag-cm-err-acts');
    const addAct = (txt, fn, pri = false) => {
      if (typeof fn !== 'function') return;
      const b = mk(doc, 'button', pri ? 'ag-cm-chip' : 'ag-cm-icon-btn', txt);
      b.type = 'button';
      if (pri) sa(b, 'data-on', '1');
      on(b, 'click', fn);
      ap(acts, b);
    };
    const canRetry = !msg.fromTask && !/ · (?:派单|Task)$/.test(msg.modelLabel || '');
    if (canRetry && info.kind === 'timeout' && msg.effort && msg.effort !== 'off' && typeof callbacks.onRetryLowerEffort === 'function') {
      addAct(isZh ? '降一档思考重试' : 'Lower Effort & Retry', () => callbacks.onRetryLowerEffort(msg), true);
    }
    if (info.kind === 'auth' && typeof callbacks.onOpenManager === 'function') {
      addAct(isZh ? '检查密钥配置' : 'Check API Key', () => callbacks.onOpenManager(), true);
    }
    if (canRetry && typeof callbacks.onRetry === 'function') {
      addAct(copy?.retryBtn || (isZh ? '重试' : 'Retry'), () => callbacks.onRetry(msg), info.kind === 'upstream');
    }
    if ((info.kind === 'rate' || info.kind === 'upstream') && typeof callbacks.onSwitchModel === 'function') {
      addAct(isZh ? '切换模型' : 'Switch Model', () => callbacks.onSwitchModel(), info.kind === 'rate');
    }
    if (acts.children?.length || acts.firstChild) ap(card, acts);

    if (errBody) {
      ap(card, ap(mk(doc, 'details', 'ag-cm-err-raw'), mk(doc, 'summary', '', isZh ? '查看原始报错详情' : 'Technical error details'), mk(doc, 'pre', '', errBody)));
    }
    ap(container, card);
  }

  function createToastController(doc, hostEl) {
    if (!hostEl) return { show() {} };
    const mk = getMk(doc);
    const el = mk(doc, 'div', 'ag-cm-toast');
    el.hidden = true;
    ap(hostEl, el);
    let timer = 0;
    return {
      show(text, isWarn = false) {
        if (!text) return;
        if (timer) clearTimeout(timer);
        el.textContent = String(text);
        if (isWarn) sa(el, 'data-warn', '1');
        else el.removeAttribute('data-warn');
        el.hidden = false;
        timer = setTimeout(() => { timer = 0; el.hidden = true; }, 2400);
      },
    };
  }

  function createUndoBanner(doc) {
    const mk = getMk(doc);
    const bar = mk(doc, 'div', 'ag-cm-undo-bar ag-cm-undo-top');
    bar.hidden = true;
    const msgSpan = mk(doc, 'span', '', '');
    const btn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', '');
    btn.type = 'button';
    ap(bar, msgSpan, btn);
    let timer = 0, curFn = null;
    on(btn, 'click', () => {
      if (timer) { clearTimeout(timer); timer = 0; }
      bar.hidden = true;
      const fn = curFn; curFn = null; fn?.();
    });
    return {
      el: bar,
      show(labelTxt, btnTxt, onUndo, ttlMs = 6000) {
        if (timer) clearTimeout(timer);
        curFn = onUndo;
        msgSpan.textContent = labelTxt;
        btn.textContent = btnTxt;
        bar.hidden = false;
        timer = setTimeout(() => { timer = 0; curFn = null; bar.hidden = true; }, ttlMs);
      },
      hide() {
        if (timer) { clearTimeout(timer); timer = 0; }
        curFn = null; bar.hidden = true;
      },
    };
  }

  function renderEmptyState(doc, container, copy, onPickStarter) {
    const mk = getMk(doc), isZh = Boolean(copy?.secTitle?.includes('第三方')), box = mk(doc, 'div', 'ag-cm-empty-box');
    ap(box, mk(doc, 'div', 'ag-cm-set-desc', copy.emptyHint));
    const grid = mk(doc, 'div', 'ag-cm-starter-grid');
    const starters = isZh
      ? [['评审当前改动', '请审查当前工作区最近修改的文件，指出边界 Bug 与安全隐患。', 0], ['解释选中代码', '请深入解析这段核心逻辑的数据流与潜在坑点。', 1], ['排查报错根因', '请定位当前报错的根因链路并给出最小化修复方案。', 0], ['补充单元测试', '请针对最近改动的核心分支与异常边界编写单元测试。', 0]]
      : [['Review Changes', 'Review modified workspace files for edge-case bugs and security.', 0], ['Explain Selection', 'Explain control flow, invariants, and edge cases of selected code.', 1], ['Diagnose Error', 'Trace the root cause of the error and propose a minimal fix.', 0], ['Write Tests', 'Generate unit tests covering happy paths and edge cases.', 0]];
    for (const [label, promptTxt, useSel] of starters) {
      const b = mk(doc, 'button', 'ag-cm-starter-btn', label); b.type = 'button';
      on(b, 'click', () => onPickStarter?.(promptTxt, Boolean(useSel)));
      ap(grid, b);
    }
    const kbdRow = mk(doc, 'div', 'ag-cm-kbd-row');
    for (const [k, d] of isZh ? [['⌥⌘L', '呼出'], ['/compact', '压缩'], ['@', '引文件'], ['⌘V', '贴图']] : [['⌥⌘L', 'Toggle'], ['/compact', 'Compact'], ['@', 'File'], ['⌘V', 'Paste']]) {
      ap(kbdRow, ap(mk(doc, 'span', ''), mk(doc, 'kbd', 'ag-cm-kbd', k), mk(doc, 'span', '', ` ${d}`)));
    }
    ap(container, ap(box, grid, kbdRow));
  }

  function mountCtxSyncPopover(doc, popoverEl, opts, mk) {
    const { steps = [0, 4, 8, 16], currentLimit = 8, availableTurns = 0, copy, onSelectLimit } = opts, isZh = Boolean(copy?.secTitle?.includes('第三方'));
    ap(popoverEl, mk(doc, 'div', 'ag-cm-pop-grp', isZh ? `同步主会话上下文（可用 ${availableTurns} 轮）` : `Sync main chat turns (${availableTurns} avail)`));
    const labels = isZh
      ? { 0: ['不同步', '独立会话'], 4: ['最近 4 轮', '省 Token'], 8: ['最近 8 轮', '推荐'], 16: ['最近 16 轮', '完整'] }
      : { 0: ['Off', 'Isolated'], 4: ['Last 4', 'Light'], 8: ['Last 8', 'Default'], 16: ['Last 16', 'Deep'] };
    for (const lim of steps) {
      const it = mk(doc, 'button', 'ag-cm-pop-item'), [l, desc] = labels[lim] || [`${lim}`, ''];
      it.type = 'button'; if (lim === currentLimit) sa(it, 'data-active', '1');
      on(it, 'click', () => onSelectLimit?.(lim));
      ap(popoverEl, ap(it, mk(doc, 'span', '', `${lim === currentLimit ? '✓ ' : ''}${l}`), mk(doc, 'span', 'ag-cm-dd-tag', desc)));
    }
  }

  function computeSessionTokens(messages) {
    let inp = 0, out = 0, cached = 0, activeCtx = 0, hasOut = 0, unk = 0;
    for (const m of messages || []) {
      if (m?.compaction?.afterTokens) activeCtx = Number(m.compaction.afterTokens) || activeCtx;
      const u = m?.usage;
      if (!u) continue;
      const mi = Number(u.inputTokens) || 0, fin = Number.isFinite(u.outputTokens), mo = fin ? u.outputTokens : 0, ctx = Number(u.contextTokens) || mi + mo;
      if (fin) hasOut = 1;
      if (!fin || u.partialOutputTokens) unk = 1;
      inp += mi; out += mo; cached += Number(u.cachedTokens) || 0;
      if (!m.__preCompact && ctx > 0) activeCtx = ctx;
    }
    const pct = inp > 0 && cached > 0 ? ` (${Math.min(100, Math.round((cached / inp) * 100))}%)` : '', shown = activeCtx || inp + out;
    return {
      total: shown, warn: shown >= 120000, inp, out, cached,
      tooltip: `Context: ${shown} · Input: ${inp}${cached > 0 ? ` · Cached: ${cached}${pct}` : ''} · Output: ${hasOut ? `${out}${unk ? '+?' : ''}` : '?'}`,
    };
  }

  function syncTokenBadge(el, messages) {
    const ts = computeSessionTokens(messages);
    el.hidden = !(ts.total > 0);
    if (ts.total > 0) {
      el.textContent = `Σ ${ts.total >= 1000 ? `${(ts.total / 1000).toFixed(1)}k` : ts.total}`;
      el.title = ts.tooltip || '';
      if (ts.warn) el.setAttribute('data-warn', '1');
      else el.removeAttribute('data-warn');
    }
  }

  function buildHistoryPayload(rawMsgs) {
    const list = Array.isArray(rawMsgs) ? rawMsgs : [], out = [], refs = [];
    let cpIdx = -1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i]?.compaction?.anchorContent) { cpIdx = i; break; }
    }
    if (cpIdx >= 0) {
      const anch = list[cpIdx].compaction.anchorContent;
      out.push({ role: 'user', content: anch });
      const restFirst = list.slice(cpIdx + 1).find((m) => (m?.content || m?.images?.length) && !m.error && !m.compaction);
      if (!restFirst || restFirst.role === 'user') {
        out.push({ role: 'assistant', content: /[\u3400-\u9FFF]/.test(anch) ? '已载入前序上下文摘要，继续处理。' : 'Context summary loaded.' });
      }
    }
    for (let i = cpIdx >= 0 ? cpIdx + 1 : 0; i < list.length; i++) {
      const m = list[i];
      if (!m || m.error || m.compaction || (!m.content && !m.images?.length)) continue;
      refs.push(m);
      out.push({ role: m.role, content: m.content, images: m.images?.map((im) => ({ mimeType: im.mimeType, data: im.data })) });
    }
    Object.defineProperty(out, '__refs', { value: refs });
    return out;
  }

  function insertCompactionCheckpoint(threadMsgs, compMeta, sentRefs = 0) {
    if (!compMeta?.anchorContent || !Array.isArray(threadMsgs)) return null;
    const cpMsg = { role: 'system', compaction: compMeta }, keep = Math.max(0, Number(compMeta.keptTailCount) || 0);
    let idx = -1;
    if (Array.isArray(sentRefs) && sentRefs.length) {
      if (keep > 0 && keep <= sentRefs.length) {
        idx = threadMsgs.indexOf(sentRefs[sentRefs.length - keep]);
        for (let k = sentRefs.length - keep; k < sentRefs.length; k++) if (sentRefs[k]) sentRefs[k].__preCompact = 1;
      } else if (!keep) {
        const li = threadMsgs.indexOf(sentRefs[sentRefs.length - 1]);
        if (li >= 0) idx = li + 1;
      }
    }
    if (idx < 0) idx = Math.max(0, threadMsgs.length - keep - (typeof sentRefs === 'number' ? sentRefs : 0));
    threadMsgs.splice(idx, 0, cpMsg);
    return cpMsg;
  }

  function renderCompactionCard(doc, card, msg, copy) {
    const mk = getMk(doc), c = msg.compaction || {}, isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const fk = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));
    card.replaceChildren();
    const det = mk(doc, 'details', 'ag-cm-compact-card');
    sa(det, 'data-testid', 'prism-cm-compact-card');
    const modeLbl = c.mode === 'manual' ? (isZh ? '手动压缩' : 'Compacted') : (isZh ? '自动压缩' : 'Auto-compacted');
    const sumTxt = isZh
      ? `✦ 已${modeLbl}前 ${c.compactedCount || 0} 条上下文 (~${fk(c.beforeTokens)} → ~${fk(c.afterTokens)} tokens)`
      : `✦ ${modeLbl} ${c.compactedCount || 0} earlier messages (~${fk(c.beforeTokens)} → ~${fk(c.afterTokens)} tokens)`;
    const sumEl = mk(doc, 'summary', '', sumTxt), body = mk(doc, 'div', 'ag-cm-compact-body');
    let rendered = false;
    on(det, 'toggle', () => {
      if (det.open && !rendered) { rendered = true; renderRichMessageContent(doc, body, c.summary || '', copy, mk); }
    });
    return ap(card, ap(det, sumEl, body));
  }

  let compacting = false;
  async function handleSlashCompact(opts) {
    const cm = /^\/compact(?:\s+([\s\S]*))?$/i.exec(String(opts?.text || '').trim());
    if (!cm) return false;
    const { active, messages, bridge, toastCtl, isZh, workspaceRoot, onDone } = opts;
    // F-P1-4: a second /compact during the 45s RPC must not insert a duplicate checkpoint card.
    if (compacting) { toastCtl?.show(isZh ? '正在压缩上下文摘要…' : 'Compacting context…', true); return true; }
    const payloadMsgs = buildHistoryPayload(messages);
    if (payloadMsgs.length < 3) {
      toastCtl?.show(isZh ? '当前对话较短，无需压缩' : 'Conversation too short to compact', true);
      return true;
    }
    toastCtl?.show(isZh ? '正在压缩上下文摘要…' : 'Compacting context…', false);
    compacting = true;
    let r;
    try { r = await bridge.call('compact-chat', { id: active.id, messages: payloadMsgs, focusHint: (cm[1] || '').trim(), workspaceRoot }, { timeoutMs: 45000 }); } finally { compacting = false; }
    if (r?.ok && r.compacted) {
      insertCompactionCheckpoint(messages, r, payloadMsgs.__refs);
      onDone?.();
      toastCtl?.show(isZh ? `已压缩前 ${r.compactedCount} 条上下文` : `Compacted ${r.compactedCount} messages`, false);
    } else toastCtl?.show(r?.error || (isZh ? '压缩未生效' : 'Compaction skipped'), true);
    return true;
  }

  function downscaleDataUrlIfNeeded(dataUrl, fileName, onReady, onError) {
    const m = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(dataUrl);
    if (!m) return;
    const mime = m[1].toLowerCase(), rawB64 = m[2];
    if (rawB64.length <= 2600000 || mime === 'image/gif' || typeof Image !== 'function' || typeof document === 'undefined') {
      if (rawB64.length > 3600000) { onError?.('Image exceeds 2.6MB limit'); return; }
      onReady({ name: fileName, mimeType: mime, dataUrl, data: rawB64 });
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 2048;
        let w = img.naturalWidth || img.width || 1024, h = img.naturalHeight || img.height || 1024;
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale));
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx2d = cv.getContext?.('2d');
        if (!ctx2d) { onError?.('Canvas unavailable'); return; }
        ctx2d.drawImage(img, 0, 0, w, h);
        let outUrl = cv.toDataURL('image/jpeg', 0.84);
        if (outUrl.length > 3500000) outUrl = cv.toDataURL('image/jpeg', 0.68);
        const mm = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(outUrl);
        if (mm && mm[2].length <= 3600000) onReady({ name: fileName.replace(/\.[a-z0-9]+$/i, '.jpg'), mimeType: mm[1].toLowerCase(), dataUrl: outUrl, data: mm[2] });
        else onError?.('Image still exceeds size limit after compression');
      } catch { onError?.('Failed to compress large image'); }
    };
    img.onerror = () => onError?.('Failed to decode image');
    img.src = dataUrl;
  }

  function extractImagesFromFiles(filesList, onReady, onError) {
    if (!filesList || typeof FileReader !== 'function') return false;
    let handled = false;
    for (let i = 0; i < filesList.length; i++) {
      const file = filesList[i];
      if (!file || !/^image\/(?:png|jpeg|webp|gif)$/i.test(file.type || '')) continue;
      if (file.size > 16 * 1024 * 1024) { onError?.('Image exceeds 16MB maximum'); continue; }
      handled = true;
      const reader = new FileReader();
      reader.onload = () => downscaleDataUrlIfNeeded(String(reader.result || ''), file.name || 'image.png', onReady, onError);
      reader.readAsDataURL(file);
    }
    return handled;
  }

  function handlePasteImages(ev, onReady, onError) {
    const items = ev?.clipboardData?.items;
    if (!items) return false;
    const files = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === 'file' && /^image\//i.test(items[i].type || '')) { const f = items[i].getAsFile?.(); if (f) files.push(f); }
    }
    return files.length ? extractImagesFromFiles(files, onReady, onError) : false;
  }

  const proApi = {
    UX_PRO_CSS,
    extractImagesFromFiles,
    handlePasteImages,
    formatLatency,
    formatToolStepLabel,
    createToolRowEl,
    appendInlineMd,
    renderMarkdownSegment,
    renderRichMessageContent,
    classifyErrorText,
    renderErrorCard,
    createToastController,
    createUndoBanner,
    renderEmptyState,
    mountCtxSyncPopover,
    computeSessionTokens,
    syncTokenBadge,
    buildHistoryPayload,
    insertCompactionCheckpoint,
    renderCompactionCard,
    handleSlashCompact,
  };

  if (G.__agPrismCustomModelsComposerExtras && typeof G.__agPrismCustomModelsComposerExtras === 'object') {
    Object.assign(G.__agPrismCustomModelsComposerExtras, proApi);
  }
  if (G.__agPrismCustomModelsContextBridge?.ui) {
    const uiObj = G.__agPrismCustomModelsContextBridge.ui;
    if (typeof uiObj.CLIENT_CSS === 'string' && !uiObj.CLIENT_CSS.includes('.ag-cm-err-card')) {
      uiObj.CLIENT_CSS += UX_PRO_CSS;
    }
    Object.assign(uiObj, proApi);
  }
  if (typeof module === 'object' && module.exports) module.exports = proApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
