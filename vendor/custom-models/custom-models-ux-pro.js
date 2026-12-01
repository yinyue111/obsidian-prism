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
  ].join('');

  function getMk(doc) {
    return G.__agPrismCustomModelsContextBridge?.ui?.mk || ((d, t, c, tx) => {
      const e = d.createElement(t);
      if (c) e.className = c;
      if (tx !== undefined && tx !== null) e.textContent = String(tx);
      e.setAttribute?.('data-ag-prism-cm-owned', '1');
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
      st.appendChild(mk(doc, 'span', 'ag-cm-tool-spin'));
      st.appendChild(mk(doc, 'span', '', isZh ? '执行中' : 'Running'));
    } else if (ev?.status === 'error' || ev?.status === 'rejected') {
      st.setAttribute('data-k', 'err');
      st.textContent = `✕ ${ev?.error ? String(ev.error).slice(0, 22) : (isZh ? '失败' : 'Error')}`;
    } else {
      st.setAttribute('data-k', 'ok');
      st.textContent = dur ? `✓ ${dur}` : '✓';
    }
    row.appendChild(lbl);
    row.appendChild(st);
    return row;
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
      parent.appendChild(typeof doc.createTextNode === 'function' ? doc.createTextNode(s) : mk(doc, 'span', '', s));
    };
    while ((m = INLINE_MD_RE.exec(src)) !== null) {
      if (m.index > last) addTxt(src.slice(last, m.index));
      const tok = m[0];
      if (tok[0] === '`') parent.appendChild(mk(doc, 'code', 'ag-cm-md-code', tok.slice(1, -1)));
      else if (tok.startsWith('**')) parent.appendChild(mk(doc, 'strong', 'ag-cm-md-b', tok.slice(2, -2)));
      else if (tok.startsWith('~~')) parent.appendChild(mk(doc, 'del', 'ag-cm-md-del', tok.slice(2, -2)));
      else if (tok[0] === '*') parent.appendChild(mk(doc, 'em', 'ag-cm-md-em', tok.slice(1, -1)));
      else if (m[2] && m[3] && isSafeHref(m[3])) {
        const a = mk(doc, 'a', 'ag-cm-md-a', m[2]);
        a.setAttribute('href', m[3]); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer');
        parent.appendChild(a);
      } else if (/^https?:\/\//i.test(tok)) {
        const clean = tok.replace(/[.,;:!?]+$/, ''), trail = tok.slice(clean.length);
        if (isSafeHref(clean)) {
          const a = mk(doc, 'a', 'ag-cm-md-a', clean);
          a.setAttribute('href', clean); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer');
          parent.appendChild(a);
          if (trail) addTxt(trail);
        } else addTxt(tok);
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
      chk.setAttribute('data-on', checked ? '1' : '0');
      li.appendChild(chk);
      appendInlineMd(doc, li, tm[2], mk);
    } else {
      appendInlineMd(doc, li, bodyTxt, mk);
    }
  }

  function renderMarkdownSegment(doc, container, rawSegment, mk) {
    const text = String(rawSegment || '').replace(/\r\n/g, '\n');
    if (!text.trim()) {
      if (text) container.appendChild(mk(doc, 'div', 'ag-cm-text', text));
      return;
    }
    const lines = text.split('\n');
    let paraLines = [], listEl = null, listKind = '', lastTopLi = null, subListEl = null, subListKind = '';
    const flushPara = () => {
      if (!paraLines.length) return;
      const p = mk(doc, 'p', 'ag-cm-md-p');
      for (let i = 0; i < paraLines.length; i++) {
        if (i > 0) p.appendChild(mk(doc, 'br', ''));
        appendInlineMd(doc, p, paraLines[i], mk);
      }
      container.appendChild(p);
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
          appendInlineMd(doc, th, hTxt, mk); trH.appendChild(th);
        });
        thead.appendChild(trH); tbl.appendChild(thead);
        const tbody = mk(doc, 'tbody', '');
        i += 2;
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          const cells = splitPipeCells(lines[i]), trB = mk(doc, 'tr', '');
          for (let ci = 0; ci < headers.length; ci++) {
            const td = mk(doc, 'td', '');
            if (aligns[ci] && aligns[ci] !== 'left') td.style.textAlign = aligns[ci];
            appendInlineMd(doc, td, cells[ci] || '', mk); trB.appendChild(td);
          }
          tbody.appendChild(trB); i++;
        }
        i--;
        tbl.appendChild(tbody); tblWrap.appendChild(tbl); container.appendChild(tblWrap);
        continue;
      }
      const hm = line.match(/^(#{1,6})\s+(.+)$/);
      if (hm) {
        flushPara(); flushList();
        const h = mk(doc, 'div', 'ag-cm-md-h');
        h.setAttribute('data-lv', String(hm[1].length));
        appendInlineMd(doc, h, hm[2], mk);
        container.appendChild(h);
        continue;
      }
      if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
        flushPara(); flushList();
        container.appendChild(mk(doc, 'hr', 'ag-cm-md-hr'));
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
            if (want === 'ol' && startNum > 1) subListEl.setAttribute('start', String(startNum));
            lastTopLi.appendChild(subListEl);
          }
          const subLi = mk(doc, 'li', '');
          appendListItemContent(doc, subLi, lm[4], mk);
          subListEl.appendChild(subLi);
        } else {
          subListEl = null; subListKind = '';
          if (listKind !== want || !listEl) {
            listKind = want;
            listEl = mk(doc, want, 'ag-cm-md-list');
            if (want === 'ol' && startNum > 1) listEl.setAttribute('start', String(startNum));
            container.appendChild(listEl);
          }
          const li = mk(doc, 'li', '');
          appendListItemContent(doc, li, lm[4], mk);
          listEl.appendChild(li);
          lastTopLi = li;
        }
        continue;
      }
      if (listEl && lastTopLi && /^\s{2,}\S/.test(line)) {
        const contP = mk(doc, 'div', 'ag-cm-md-p');
        appendInlineMd(doc, contP, line.trim(), mk);
        lastTopLi.appendChild(contP);
        continue;
      }
      const qm = line.match(/^\s*>\s?(.*)$/);
      if (qm) {
        flushPara(); flushList();
        const bq = mk(doc, 'blockquote', 'ag-cm-md-quote');
        appendInlineMd(doc, bq, qm[1], mk);
        container.appendChild(bq);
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
      hd.appendChild(mk(doc, 'span', '', lang));
      const wrapBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', isZh ? '换行' : 'Wrap');
      wrapBtn.type = 'button';
      wrapBtn.addEventListener?.('click', () => {
        const next = preEl.getAttribute?.('data-wrap') !== '1';
        if (next) { preEl.setAttribute?.('data-wrap', '1'); wrapBtn.setAttribute?.('data-on', '1'); }
        else { preEl.removeAttribute?.('data-wrap'); wrapBtn.removeAttribute?.('data-on'); }
      });
      btnGrp.appendChild(wrapBtn);
      if (typeof onInsertCode === 'function' && codeBody.trim()) {
        const insBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copyStrings.insertCode || 'Insert');
        insBtn.type = 'button'; insBtn.addEventListener?.('click', () => onInsertCode(codeBody));
        btnGrp.appendChild(insBtn);
      }
      const cpBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copyStrings.copy || 'Copy');
      cpBtn.type = 'button';
      cpBtn.addEventListener?.('click', () => {
        try { G.navigator?.clipboard?.writeText?.(codeBody); cpBtn.textContent = copyStrings.copied || 'Copied'; setTimeout(() => { cpBtn.textContent = copyStrings.copy || 'Copy'; }, 1400); } catch {}
      });
      btnGrp.appendChild(cpBtn); hd.appendChild(btnGrp); wrap.appendChild(hd); wrap.appendChild(preEl);
      container.appendChild(wrap);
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
      return {
        kind: 'timeout',
        title: isZh ? '请求响应超时' : 'Request Timed Out',
        hint: isZh ? '模型高档思考耗时过长或网关连接中断，可尝试降一档思考重试。' : 'High reasoning effort took too long or gateway stalled. Try lowering effort.',
      };
    }
    if (/\b429\b|rate.?limit|quota|too many requests|overload|529/i.test(s)) {
      return {
        kind: 'rate',
        title: isZh ? '触发限流或配额上限' : 'Rate Limited / Overloaded',
        hint: isZh ? '当前模型并发或额度受限，建议切换其他模型或稍后重试。' : 'Provider rate limit or capacity reached. Switch model or retry shortly.',
      };
    }
    if (/\b(?:401|403)\b|api.?key|unauthorized|forbidden|authentication/i.test(s)) {
      return {
        kind: 'auth',
        title: isZh ? '接口密钥或权限校验失败' : 'Authentication Failed',
        hint: isZh ? '请检查该服务商分组下的 Base URL 与 API Key 配置。' : 'Check Base URL and API Key in Provider Settings.',
      };
    }
    return {
      kind: 'upstream',
      title: isZh ? '上游服务请求异常' : 'Upstream Service Error',
      hint: isZh ? '上游中转网关返回异常状态，可直接重试或切换备用模型。' : 'The upstream gateway returned an error. Retry or switch to another model.',
    };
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
    card.setAttribute('data-testid', 'prism-cm-error-card');
    card.setAttribute('data-err-kind', info.kind);
    card.appendChild(mk(doc, 'div', 'ag-cm-err-hd', `⚠ ${info.title}`));
    card.appendChild(mk(doc, 'div', 'ag-cm-err-hint', info.hint));

    const acts = mk(doc, 'div', 'ag-cm-err-acts');
    const addAct = (txt, fn, pri = false) => {
      if (typeof fn !== 'function') return;
      const b = mk(doc, 'button', pri ? 'ag-cm-chip' : 'ag-cm-icon-btn', txt);
      b.type = 'button';
      if (pri) b.setAttribute('data-on', '1');
      b.addEventListener('click', fn);
      acts.appendChild(b);
    };
    if (info.kind === 'timeout' && msg.effort && msg.effort !== 'off' && typeof callbacks.onRetryLowerEffort === 'function') {
      addAct(isZh ? '降一档思考重试' : 'Lower Effort & Retry', () => callbacks.onRetryLowerEffort(msg), true);
    }
    if (info.kind === 'auth' && typeof callbacks.onOpenManager === 'function') {
      addAct(isZh ? '检查密钥配置' : 'Check API Key', () => callbacks.onOpenManager(), true);
    }
    if (typeof callbacks.onRetry === 'function') {
      addAct(copy?.retryBtn || (isZh ? '重试' : 'Retry'), () => callbacks.onRetry(msg), info.kind === 'upstream');
    }
    if ((info.kind === 'rate' || info.kind === 'upstream') && typeof callbacks.onSwitchModel === 'function') {
      addAct(isZh ? '切换模型' : 'Switch Model', () => callbacks.onSwitchModel(), info.kind === 'rate');
    }
    if (acts.children?.length || acts.firstChild) card.appendChild(acts);

    if (errBody) {
      const det = mk(doc, 'details', 'ag-cm-err-raw');
      det.appendChild(mk(doc, 'summary', '', isZh ? '查看原始报错详情' : 'Technical error details'));
      det.appendChild(mk(doc, 'pre', '', errBody));
      card.appendChild(det);
    }
    container.appendChild(card);
  }

  function createToastController(doc, hostEl) {
    if (!hostEl) return { show() {} };
    const mk = getMk(doc);
    const el = mk(doc, 'div', 'ag-cm-toast');
    el.hidden = true;
    hostEl.appendChild(el);
    let timer = 0;
    return {
      show(text, isWarn = false) {
        if (!text) return;
        if (timer) clearTimeout(timer);
        el.textContent = String(text);
        if (isWarn) el.setAttribute('data-warn', '1');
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
    bar.appendChild(msgSpan);
    bar.appendChild(btn);
    let timer = 0, curFn = null;
    btn.addEventListener('click', () => {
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
    const mk = getMk(doc);
    const isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const box = mk(doc, 'div', 'ag-cm-empty-box');
    box.appendChild(mk(doc, 'div', 'ag-cm-set-desc', copy.emptyHint));
    const grid = mk(doc, 'div', 'ag-cm-starter-grid');
    const starters = isZh
      ? [
          ['评审当前改动', '请重点审查当前工作区最近修改的文件，指出潜在边界 Bug、性能与安全隐患。', false],
          ['解释选中代码', '请帮我深入解析这段核心逻辑的数据流、设计意图与潜在坑点。', true],
          ['排查报错根因', '请帮我定位当前报错的根因链路，并给出最小化无副作用修复方案。', false],
          ['补充单元测试', '请针对最近改动的核心分支与异常边界编写高覆盖率单元测试。', false],
        ]
      : [
          ['Review Changes', 'Review the recently modified files in this workspace for edge-case bugs, security, and performance.', false],
          ['Explain Selection', 'Explain the control flow, invariants, and edge cases of the selected code.', true],
          ['Diagnose Root Cause', 'Trace the root cause of the current error and propose a minimal, safe fix.', false],
          ['Write Unit Tests', 'Generate targeted unit tests covering happy paths and edge cases for recent changes.', false],
        ];
    for (const [label, promptTxt, useSel] of starters) {
      const b = mk(doc, 'button', 'ag-cm-starter-btn', label);
      b.type = 'button';
      b.addEventListener('click', () => onPickStarter?.(promptTxt, useSel));
      grid.appendChild(b);
    }
    box.appendChild(grid);
    const kbdRow = mk(doc, 'div', 'ag-cm-kbd-row');
    for (const [k, d] of isZh ? [['⌥⌘L', '呼出'], ['/', '调技能'], ['@', '引文件'], ['拖拽/⌘V', '传截图']] : [['⌥⌘L', 'Toggle'], ['/', 'Skill'], ['@', 'File'], ['Drop/⌘V', 'Image']]) {
      const sp = mk(doc, 'span', '');
      sp.appendChild(mk(doc, 'kbd', 'ag-cm-kbd', k));
      sp.appendChild(mk(doc, 'span', '', ` ${d}`));
      kbdRow.appendChild(sp);
    }
    box.appendChild(kbdRow);
    container.appendChild(box);
  }

  function mountCtxSyncPopover(doc, popoverEl, opts, mk) {
    const { steps = [0, 4, 8, 16], currentLimit = 8, availableTurns = 0, copy, onSelectLimit } = opts;
    const isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const hdr = isZh
      ? `同步主会话最近对话作为上下文（当前可用 ${availableTurns} 轮）`
      : `Sync recent main chat turns (${availableTurns} available)`;
    popoverEl.appendChild(mk(doc, 'div', 'ag-cm-pop-grp', hdr));
    const labels = isZh
      ? { 0: ['关闭不同步', '完全独立会话，0 额外 Token'], 4: ['最近 4 轮', '轻量上下文（省 Token）'], 8: ['最近 8 轮', '均衡上下文（推荐）'], 16: ['最近 16 轮', '长链路完整上下文'] }
      : { 0: ['Off', 'Isolated chat, 0 extra tokens'], 4: ['Last 4 turns', 'Lightweight'], 8: ['Last 8 turns', 'Recommended'], 16: ['Last 16 turns', 'Deep context'] };
    for (const lim of steps) {
      const it = mk(doc, 'button', 'ag-cm-pop-item');
      it.type = 'button';
      if (lim === currentLimit) it.setAttribute('data-active', '1');
      const [l, desc] = labels[lim] || [`${lim}`, ''];
      it.appendChild(mk(doc, 'span', '', `${lim === currentLimit ? '✓ ' : ''}${l}`));
      it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', desc));
      it.addEventListener('click', () => onSelectLimit?.(lim));
      popoverEl.appendChild(it);
    }
  }

  function computeSessionTokens(messages) {
    let inp = 0, out = 0, cached = 0;
    for (const m of messages || []) {
      const u = m?.usage;
      if (!u) continue;
      inp += Number(u.inputTokens) || 0;
      out += Number(u.outputTokens) || 0;
      cached += Number(u.cachedTokens) || 0;
    }
    const pct = inp > 0 && cached > 0 ? ` (${Math.min(100, Math.round((cached / inp) * 100))}%)` : '';
    return {
      total: inp + out,
      inp,
      out,
      cached,
      tooltip: `Input: ${inp}${cached > 0 ? ` · Cached: ${cached}${pct}` : ''} · Output: ${out}`,
    };
  }

  const proApi = {
    UX_PRO_CSS,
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
