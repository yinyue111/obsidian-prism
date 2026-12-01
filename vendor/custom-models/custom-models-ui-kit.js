// Obsidian Prism — Custom Models UI Kit (Monochrome SVG Icons, Dispatched Card Fold, Tool Fold, Lightbox, Drafts & Scroll-Bottom)
// Strict 0 innerHTML / 0 outerHTML (Trusted Types safe).
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const DRAFT_STORAGE_KEY = 'ag_prism_cm_drafts_v1';
  const DISPATCH_PREFIX_RE = /^\[(主会话(?:派单|评审)\s*·\s*[^\]]+|(?:Dispatched|Consultation)\s*·\s*[^\]]+)\]\s*(.*)$/;

  const EXTRA_CLIENT_CSS = [
    '.ag-cm-ta,.ag-cm-ta:focus,.ag-cm-ta:focus-visible{border:0!important;outline:none!important;box-shadow:none!important;background:transparent!important}',
    '.ag-cm-pop-inp,.ag-cm-pop-inp:focus,.ag-cm-pop-inp:focus-visible{width:100%;height:28px;padding:0 9px;border-radius:7px;border:1px solid rgba(148,163,184,.28)!important;background:rgba(148,163,184,.08)!important;color:inherit;font-size:12px;font-family:inherit;outline:none!important;box-shadow:none!important;box-sizing:border-box}html[data-ag-cs-theme="light"] .ag-cm-pop-inp{background:#F8FAFC!important;border-color:rgba(15,23,42,.15)!important}.ag-cm-pop-inp:focus{border-color:var(--primary,#669DF6)!important}',
    '.ag-cm-ui-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;line-height:1}.ag-cm-sq-btn{width:24px;height:24px;padding:0;border-radius:7px;border:1px solid rgba(148,163,184,.2);background:transparent;color:inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:0 0 24px}.ag-cm-sq-btn:hover,.ag-cm-sq-btn[data-on="1"]{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.12);color:var(--primary,#669DF6)}',
    '.ag-cm-hd-left{flex:1 1 auto;overflow:hidden}.ag-cm-hd-left>.ag-cm-chip{max-width:142px;overflow:hidden;text-overflow:ellipsis}.ag-cm-hd-right{flex:0 0 auto}.ag-cm-chip-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.ag-cm-resize-grip::after{content:"";position:absolute;left:2px;top:50%;width:2px;height:32px;margin-top:-16px;border-radius:2px;background:rgba(148,163,184,.28);transition:background-color .15s}.ag-cm-resize-grip:hover::after{background:var(--primary,#669DF6)}',
    '.ag-cm-drawer :is(.ag-cm-dr-body,.ag-cm-think-body,.ag-cm-pop,.ag-cm-code-pre,.ag-cm-diff-pre)::-webkit-scrollbar{width:5px;height:5px}.ag-cm-drawer :is(.ag-cm-dr-body,.ag-cm-think-body,.ag-cm-pop,.ag-cm-code-pre,.ag-cm-diff-pre)::-webkit-scrollbar-track{background:transparent}.ag-cm-drawer :is(.ag-cm-dr-body,.ag-cm-think-body,.ag-cm-pop,.ag-cm-code-pre,.ag-cm-diff-pre)::-webkit-scrollbar-thumb{background:rgba(148,163,184,.26);border-radius:999px}.ag-cm-drawer :is(.ag-cm-dr-body,.ag-cm-think-body,.ag-cm-pop,.ag-cm-code-pre,.ag-cm-diff-pre)::-webkit-scrollbar-thumb:hover{background:rgba(148,163,184,.46)}',
    '.ag-cm-code-pre{max-height:320px;overflow:auto}.ag-cm-md-em{font-style:italic}.ag-cm-md-h[data-lv="3"]{font-size:12.8px}.ag-cm-md-h[data-lv="4"],.ag-cm-md-h[data-lv="5"],.ag-cm-md-h[data-lv="6"]{font-size:12.2px;opacity:.92}',
    '.ag-cm-msg[data-dispatched="1"]{align-self:stretch;max-width:100%;border-radius:11px;padding:8px 11px;background:rgba(102,157,246,.09);border:1px solid rgba(102,157,246,.24)}html[data-ag-cs-theme="light"] .ag-cm-msg[data-dispatched="1"]{background:#F0F5FF;border-color:rgba(37,99,235,.2)}.ag-cm-disp-hd{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;font-weight:600}.ag-cm-disp-badge{font-size:10.5px;padding:1px 6px;border-radius:5px;background:rgba(102,157,246,.18);color:var(--primary,#669DF6)}html[data-ag-cs-theme="light"] .ag-cm-disp-badge{color:#2563EB;background:rgba(37,99,235,.12)}.ag-cm-disp-det{margin-top:4px;font-size:11.5px;color:var(--muted-foreground,#94A3B8)}.ag-cm-disp-det summary{cursor:pointer;user-select:none;font-size:11px}',
    '.ag-cm-tools-fold{border-radius:8px;border:1px solid rgba(148,163,184,.16);background:rgba(148,163,184,.04);padding:4px 8px;font-size:11px;color:var(--muted-foreground,#94A3B8)}.ag-cm-tools-fold summary{cursor:pointer;user-select:none;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ag-cm-tools-fold-list{display:flex;flex-direction:column;gap:4px;margin-top:5px}',
    '@keyframes ag-cm-pulse{0%,100%{opacity:.35;transform:scale(.88)}50%{opacity:1;transform:scale(1.08)}}.ag-cm-wait{display:inline-flex;align-items:center;gap:7px;font-size:12px;color:var(--muted-foreground,#94A3B8);padding:2px 0}.ag-cm-wait-dot{width:7px;height:7px;border-radius:999px;background:var(--primary,#669DF6);animation:ag-cm-pulse 1.2s ease-in-out infinite}html[data-ag-cs-motion="off"] .ag-cm-wait-dot{animation:none}',
    '.ag-cm-comp-box[data-drop="1"]{border-color:var(--primary,#669DF6)!important;border-style:dashed!important;background:rgba(102,157,246,.08)!important}.ag-cm-bar-left{flex-wrap:nowrap!important;overflow-x:auto;scrollbar-width:none}.ag-cm-bar-left::-webkit-scrollbar{display:none}.ag-cm-sel-pill{min-width:0;flex:0 1 auto}.ag-cm-sel-pill:first-child{max-width:152px}.ag-cm-img-rm{border:0;background:transparent;color:inherit;padding:0 2px;cursor:pointer;font-size:12px;line-height:1;opacity:.75}.ag-cm-img-rm:hover{opacity:1;color:#EF4444}',
    '.ag-cm-scroll-fab{position:absolute;right:18px;bottom:118px;z-index:25;height:26px;padding:0 10px;border-radius:999px;border:1px solid rgba(102,157,246,.36);background:var(--ag-cs-tonal-2,#161924);color:var(--foreground,#F2F2F5);box-shadow:0 6px 18px rgba(0,0,0,.35);font-size:11px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:4px}html[data-ag-cs-theme="light"] .ag-cm-scroll-fab{background:#FFF;color:#0F172A;box-shadow:0 6px 18px rgba(15,23,42,.14)}.ag-cm-scroll-fab[hidden]{display:none!important}',
    '.ag-cm-lightbox{position:fixed;inset:0;z-index:2147483645;background:rgba(4,6,12,.78);display:flex;align-items:center;justify-content:center;padding:24px}.ag-cm-lightbox-img{max-width:min(92vw,1200px);max-height:88vh;border-radius:10px;box-shadow:0 20px 60px rgba(0,0,0,.6);object-fit:contain}.ag-cm-lightbox-cls{position:absolute;top:18px;right:18px;width:32px;height:32px;background:rgba(15,23,42,.7);color:#FFF;border-color:rgba(255,255,255,.24)}',
  ].join('');

  const UI_ICON_PATHS = {
    folder: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h4.17c.4 0 .78.16 1.06.44l1.33 1.31c.28.29.66.45 1.06.45h7.38A1.5 1.5 0 0 1 21 8.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z',
    shield: 'M12 2.75 4.75 5.9v5.35c0 4.82 3.09 9.27 7.25 10.75 4.16-1.48 7.25-5.93 7.25-10.75V5.9L12 2.75Zm0 2.18 5.25 2.28v4.04c0 3.74-2.29 7.24-5.25 8.56-2.96-1.32-5.25-4.82-5.25-8.56V7.21L12 4.93Z',
    bolt: 'M13.2 2.5 5.5 13.2h5.3l-.9 8.3 7.6-10.7h-5.3l1-8.3Z',
    dock: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13Zm1.75.25v12.5h7.5V5.75h-7.5Zm9.25 0v12.5h3.25V5.75H15Z',
    close: 'M6.4 5.3 12 10.9l5.6-5.6 1.1 1.1-5.6 5.6 5.6 5.6-1.1 1.1-5.6-5.6-5.6 5.6-1.1-1.1 5.6-5.6-5.6-5.6 1.1-1.1Z',
    eye: 'M12 5c4.8 0 8.86 2.94 10.5 7-1.64 4.06-5.7 7-10.5 7S3.14 16.06 1.5 12C3.14 7.94 7.2 5 12 5Zm0 2c-3.79 0-7.08 2.18-8.6 5 1.52 2.82 4.81 5 8.6 5s7.08-2.18 8.6-5c-1.52-2.82-4.81-5-8.6-5Zm0 2.25a2.75 2.75 0 1 1 0 5.5 2.75 2.75 0 0 1 0-5.5Z',
    eyeOff: 'M3.28 2.22 21.78 20.72l-1.06 1.06-3.1-3.1A11.5 11.5 0 0 1 12 20c-4.8 0-8.86-2.94-10.5-7 .86-2.12 2.38-3.95 4.3-5.22L2.22 3.28l1.06-1.06Zm6.6 6.6a2.75 2.75 0 0 0 3.3 3.3l-3.3-3.3ZM12 5c4.8 0 8.86 2.94 10.5 7-.62 1.54-1.6 2.92-2.84 4.02l-1.43-1.43A8.95 8.95 0 0 0 20.6 12c-1.52-2.82-4.81-5-8.6-5-1.18 0-2.31.22-3.35.63L7.1 6.08A11.45 11.45 0 0 1 12 5Z',
    arrowDown: 'M12 4.5v12.2l4.6-4.6 1.1 1.1-6.2 6.2c-.3.3-.7.3-1 0l-6.2-6.2 1.1-1.1 4.6 4.6V4.5h2Z',
    sendUp: 'M12 4.2 5.6 10.6l1.4 1.4 4-4V19.5h2V8l4 4 1.4-1.4L12 4.2Z',
    stopSq: 'M7 7h10v10H7V7Z',
    history: 'M12 4a8 8 0 1 1-7.45 10.9l1.86-.74A6 6 0 1 0 6.5 9H9v2H3.5V5.5h2v1.9A7.98 7.98 0 0 1 12 4Zm-.75 4h1.5v4.2l3 1.75-.75 1.3-3.75-2.2V8Z',
    plusChat: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z',
    sliders: 'M4 6h9v2H4V6Zm13 0h3v2h-3V6Zm-2-2h2v6h-2V4ZM4 16h3v2H4v-2Zm7 0h9v2h-9v-2Zm-2-2h2v6H9v-6Z',
  };

  function getMk(doc) {
    return G.__agPrismCustomModelsContextBridge?.ui?.mk || ((d, t, c, tx) => {
      const e = d.createElement(t);
      if (c) e.className = c;
      if (tx !== undefined && tx !== null) e.textContent = String(tx);
      e.setAttribute?.('data-ag-prism-cm-owned', '1');
      return e;
    });
  }

  function createUiIcon(doc, name, size = 13) {
    const d = UI_ICON_PATHS[name];
    const mk = getMk(doc);
    const span = mk(doc, 'span', 'ag-cm-ui-ico');
    if (!d || typeof doc?.createElementNS !== 'function') {
      span.textContent = name === 'close' ? '×' : name === 'arrowDown' ? '↓' : '•';
      return span;
    }
    const svg = doc.createElementNS(SVG_NS, 'svg');
    const path = doc.createElementNS(SVG_NS, 'path');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', d);
    path.setAttribute('fill-rule', 'evenodd');
    svg.appendChild(path);
    span.appendChild(svg);
    return span;
  }

  function setChipIconAndText(doc, btnEl, iconName, text) {
    if (!btnEl) return;
    const mk = getMk(doc);
    btnEl.replaceChildren();
    btnEl.appendChild(createUiIcon(doc, iconName, 12));
    btnEl.appendChild(mk(doc, 'span', 'ag-cm-chip-txt', text));
  }

  function formatRelativeAge(ts, isZh) {
    const n = Number(ts) || 0;
    if (n <= 0) return '';
    const sec = Math.max(1, Math.floor((Date.now() - n) / 1000));
    if (sec < 60) return isZh ? '刚刚' : 'now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h`;
    return `${Math.floor(hr / 24)}d`;
  }

  function parseDispatchedUserText(rawText) {
    const text = String(rawText || '');
    const firstNl = text.indexOf('\n');
    const firstLine = (firstNl >= 0 ? text.slice(0, firstNl) : text).trim();
    const m = DISPATCH_PREFIX_RE.exec(firstLine);
    if (!m) return null;
    const body = firstNl >= 0 ? text.slice(firstNl + 1).trim() : '';
    return {
      badge: m[1].trim(),
      title: (m[2] || '').trim() || (body.split(/\r?\n/, 1)[0] || '').slice(0, 68),
      body,
    };
  }

  function openImageLightbox(doc, srcUrl, altText) {
    if (!doc?.body || !srcUrl) return;
    const mk = getMk(doc);
    const overlay = mk(doc, 'div', 'ag-cm-lightbox');
    overlay.setAttribute('data-testid', 'prism-cm-lightbox');
    const img = mk(doc, 'img', 'ag-cm-lightbox-img');
    img.src = srcUrl;
    if (altText) img.alt = altText;
    const closeBtn = mk(doc, 'button', 'ag-cm-sq-btn ag-cm-lightbox-cls');
    closeBtn.type = 'button';
    closeBtn.appendChild(createUiIcon(doc, 'close', 14));
    const dismiss = () => {
      try { doc.removeEventListener?.('keydown', onKey, true); } catch {}
      try { overlay.remove?.(); } catch {}
    };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault?.(); ev.stopPropagation?.(); dismiss(); } };
    doc.addEventListener?.('keydown', onKey, true);
    closeBtn.addEventListener('click', (ev) => { ev.stopPropagation?.(); dismiss(); });
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) dismiss(); });
    overlay.appendChild(img);
    overlay.appendChild(closeBtn);
    doc.body.appendChild(overlay);
  }

  function renderUserCardBody(doc, card, msg, copy, callbacks) {
    const mk = getMk(doc);
    const parsed = parseDispatchedUserText(msg.content);
    const isZh = Boolean(copy?.secTitle?.includes('第三方'));
    if (Array.isArray(msg.images) && msg.images.length) {
      const bar = mk(doc, 'div', 'ag-cm-img-bar');
      for (const im of msg.images) {
        const src = im.dataUrl || `data:${im.mimeType};base64,${im.data}`;
        const th = mk(doc, 'img', 'ag-cm-img-thumb');
        th.src = src;
        th.style.cursor = 'zoom-in';
        th.addEventListener('click', () => openImageLightbox(doc, src, im.name || 'image'));
        bar.appendChild(th);
      }
      card.appendChild(bar);
    }
    if (parsed) {
      card.setAttribute('data-dispatched', '1');
      const hd = mk(doc, 'div', 'ag-cm-disp-hd');
      hd.appendChild(mk(doc, 'span', 'ag-cm-disp-badge', parsed.badge));
      if (parsed.title) hd.appendChild(mk(doc, 'span', 'ag-cm-dd-name', parsed.title));
      card.appendChild(hd);
      if (parsed.body) {
        if (parsed.body.length > 160 || parsed.body.split('\n').length > 3) {
          const det = mk(doc, 'details', 'ag-cm-disp-det');
          if (msg.__dispOpen) det.open = true;
          det.addEventListener('toggle', () => { msg.__dispOpen = Boolean(det.open); });
          det.appendChild(mk(doc, 'summary', '', isZh ? '展开任务详情' : 'Show task details'));
          det.appendChild(mk(doc, 'div', 'ag-cm-text', parsed.body));
          card.appendChild(det);
        } else {
          card.appendChild(mk(doc, 'div', 'ag-cm-text', parsed.body));
        }
      }
    } else {
      card.removeAttribute?.('data-dispatched');
      card.appendChild(mk(doc, 'div', 'ag-cm-text', msg.content || ''));
    }

    const uActs = mk(doc, 'div', 'ag-cm-u-acts');
    if (!parsed && msg.content && typeof callbacks.onEditUser === 'function') {
      const edBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copy.editBtn || 'Edit');
      edBtn.type = 'button';
      edBtn.addEventListener('click', () => callbacks.onEditUser(msg));
      uActs.appendChild(edBtn);
    }
    if (msg.content && G.navigator?.clipboard) {
      const cpBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', copy.copy);
      cpBtn.type = 'button';
      cpBtn.addEventListener('click', () => {
        try {
          G.navigator?.clipboard?.writeText?.(msg.content);
          cpBtn.textContent = copy.copied;
          setTimeout(() => { cpBtn.textContent = copy.copy; }, 1200);
        } catch {}
      });
      uActs.appendChild(cpBtn);
    }
    if (typeof callbacks.onDeleteMsg === 'function') {
      const delBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', '×');
      delBtn.type = 'button';
      delBtn.title = isZh ? '删除此轮对话' : 'Delete turn';
      delBtn.addEventListener('click', () => callbacks.onDeleteMsg(msg));
      uActs.appendChild(delBtn);
    }
    if (uActs.children?.length || uActs.firstChild) card.appendChild(uActs);
  }

  function renderFoldableRoutineTools(doc, wrap, routineEvents, copy, ownerMsg) {
    const mk = getMk(doc);
    const isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const proRow = G.__agPrismCustomModelsComposerExtras?.createToolRowEl;
    const proLbl = G.__agPrismCustomModelsComposerExtras?.formatToolStepLabel;
    const mkRow = (ev) => {
      if (typeof proRow === 'function') return proRow(doc, ev, isZh);
      const row = mk(doc, 'div', 'ag-cm-tool-row');
      row.appendChild(mk(doc, 'span', 'ag-cm-dd-name', `${ev.name}(${ev.summary || ''})`));
      row.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', ev.status === 'error' ? ev.error || 'err' : ev.status));
      return row;
    };
    if (routineEvents.length < 4) {
      for (const ev of routineEvents) wrap.appendChild(mkRow(ev));
      return;
    }
    const det = mk(doc, 'details', 'ag-cm-tools-fold');
    if (ownerMsg?.__toolsFoldOpen) det.open = true;
    det.addEventListener('toggle', () => { if (ownerMsg) ownerMsg.__toolsFoldOpen = Boolean(det.open); });
    const last = routineEvents[routineEvents.length - 1];
    const running = routineEvents.some((e) => e.status === 'running');
    const lastNice = typeof proLbl === 'function' ? proLbl(last, isZh) : `${last.name}(${last.summary || ''})`;
    const sumTxt = running
      ? (isZh ? `正在检索 (${routineEvents.length}) · ${lastNice}` : `Running (${routineEvents.length}) · ${lastNice}`)
      : (isZh ? `已完成 ${routineEvents.length} 步只读检索` : `Completed ${routineEvents.length} read steps`);
    det.appendChild(mk(doc, 'summary', '', sumTxt));
    const list = mk(doc, 'div', 'ag-cm-tools-fold-list');
    for (const ev of routineEvents) list.appendChild(mkRow(ev));
    det.appendChild(list);
    wrap.appendChild(det);
  }

  function renderToolEvents(doc, container, toolEvents, copy, { onApprove, onUndo } = {}, ownerMsg = null) {
    if (!Array.isArray(toolEvents) || !toolEvents.length) return;
    const mk = getMk(doc), isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const wrap = mk(doc, 'div', 'ag-cm-tools'), proRow = G.__agPrismCustomModelsComposerExtras?.createToolRowEl, routine = [];
    const mkRow = (ev, tag) => {
      if (typeof proRow === 'function') return proRow(doc, ev, isZh);
      const r = mk(doc, 'div', 'ag-cm-tool-row'); r.appendChild(mk(doc, 'span', 'ag-cm-dd-name', `${ev.name}(${ev.summary || ''})`)); r.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', tag)); return r;
    };
    const flushRoutine = () => { if (routine.length) renderFoldableRoutineTools(doc, wrap, routine.splice(0, routine.length), copy, ownerMsg); };
    for (const ev of toolEvents) {
      if (ev.diffText || ev.commandPreview || ev.status === 'pending-approval' || ev.status === 'error') {
        flushRoutine();
        if (!ev.diffText && !ev.commandPreview) { wrap.appendChild(mkRow(ev, ev.error || ev.status)); continue; }
        const card = mk(doc, 'div', 'ag-cm-diff-card'), hd = mk(doc, 'div', 'ag-cm-diff-hd');
        card.setAttribute('data-testid', 'prism-cm-diff-card');
        hd.appendChild(mk(doc, 'span', 'ag-cm-dd-name', ev.diffText ? `${ev.relPath || ev.summary} (+${ev.addedLines || 0}/-${ev.removedLines || 0})` : `$ ${ev.commandPreview}`));
        hd.appendChild(mk(doc, 'span', '', ev.undone ? copy.undoneLbl : ev.status === 'applied' ? copy.appliedLbl : ev.status === 'rejected' ? copy.rejectedLbl : ev.name));
        card.appendChild(hd);
        if (ev.diffText) {
          const pre = mk(doc, 'div', 'ag-cm-diff-pre');
          for (const ln of String(ev.diffText).split('\n')) {
            const dl = mk(doc, 'div', 'ag-cm-dl', ln);
            if (ln.startsWith('+') && !ln.startsWith('+++')) dl.setAttribute('data-k', 'add');
            else if (ln.startsWith('-') && !ln.startsWith('---')) dl.setAttribute('data-k', 'del');
            else if (ln.startsWith('@@')) dl.setAttribute('data-k', 'hunk');
            pre.appendChild(dl);
          }
          card.appendChild(pre);
        } else if (ev.outputPreview) card.appendChild(mk(doc, 'pre', 'ag-cm-code-pre', ev.outputPreview));
        if (ev.status === 'pending-approval' && ev.approvalId && typeof onApprove === 'function') {
          const acts = mk(doc, 'div', 'ag-cm-diff-acts'), okB = mk(doc, 'button', 'ag-cm-btn-ok', copy.approveBtn), noB = mk(doc, 'button', 'ag-cm-btn-no', copy.rejectBtn);
          okB.type = noB.type = 'button';
          okB.addEventListener('click', () => { okB.disabled = noB.disabled = true; onApprove(ev, true, ownerMsg); });
          noB.addEventListener('click', () => { okB.disabled = noB.disabled = true; onApprove(ev, false, ownerMsg); });
          acts.appendChild(okB); acts.appendChild(noB); card.appendChild(acts);
        } else if (ev.status === 'applied' && ev.undoId && !ev.undone && typeof onUndo === 'function') {
          const acts = mk(doc, 'div', 'ag-cm-diff-acts'), ub = mk(doc, 'button', 'ag-cm-icon-btn', copy.undoBtn);
          ub.type = 'button'; ub.addEventListener('click', () => onUndo(ev, ownerMsg));
          acts.appendChild(ub); card.appendChild(acts);
        }
        wrap.appendChild(card);
      } else routine.push(ev);
    }
    flushRoutine();
    container.appendChild(wrap);
  }

  function createDraftStore(win) {
    const mem = new Map();
    try {
      const raw = win?.sessionStorage?.getItem?.(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' && v) mem.set(k, v.slice(0, 12000));
          }
        }
      }
    } catch {}
    const flush = () => {
      try {
        const obj = {};
        for (const [k, v] of [...mem.entries()].slice(-12)) if (v) obj[k] = v.slice(0, 12000);
        win?.sessionStorage?.setItem?.(DRAFT_STORAGE_KEY, JSON.stringify(obj));
      } catch {}
    };
    return {
      get: (key) => mem.get(String(key || 'global')) || '',
      set(key, val) {
        const k = String(key || 'global'), txt = String(val || '');
        if (txt) mem.set(k, txt.slice(0, 12000));
        else mem.delete(k);
        flush();
      },
    };
  }

  function attachComposerDragDrop(boxEl, extractImagesFn, onReady, onError) {
    if (!boxEl?.addEventListener || typeof extractImagesFn !== 'function') return;
    let depth = 0;
    boxEl.addEventListener('dragenter', (ev) => {
      if (!ev?.dataTransfer?.types || !Array.from(ev.dataTransfer.types).includes('Files')) return;
      ev.preventDefault?.(); depth += 1; boxEl.setAttribute?.('data-drop', '1');
    });
    boxEl.addEventListener('dragover', (ev) => {
      if (ev?.dataTransfer?.types && Array.from(ev.dataTransfer.types).includes('Files')) ev.preventDefault?.();
    });
    boxEl.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) boxEl.removeAttribute?.('data-drop');
    });
    boxEl.addEventListener('drop', (ev) => {
      depth = 0; boxEl.removeAttribute?.('data-drop');
      const files = ev?.dataTransfer?.files;
      if (files && files.length > 0 && extractImagesFn(files, onReady, onError)) {
        ev.preventDefault?.(); ev.stopPropagation?.();
      }
    });
  }

  function attachScrollBottomFab(doc, drawerEl, bodyEl, copy) {
    if (!drawerEl || !bodyEl) return null;
    const mk = getMk(doc);
    const isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const fab = mk(doc, 'button', 'ag-cm-scroll-fab');
    fab.type = 'button';
    fab.hidden = true;
    fab.appendChild(createUiIcon(doc, 'arrowDown', 12));
    fab.appendChild(mk(doc, 'span', '', isZh ? '回到底部' : 'Bottom'));
    const syncFab = () => {
      const dist = (bodyEl.scrollHeight || 0) - (bodyEl.scrollTop || 0) - (bodyEl.clientHeight || 400);
      fab.hidden = !(dist > 120);
    };
    bodyEl.addEventListener?.('scroll', syncFab);
    fab.addEventListener('click', () => {
      bodyEl.scrollTop = bodyEl.scrollHeight;
      fab.hidden = true;
    });
    drawerEl.appendChild(fab);
    return { sync: syncFab };
  }

  function renderPendingImageChips(doc, imgBarEl, pendingImages, onRemoveAt) {
    if (!imgBarEl) return;
    const mk = getMk(doc);
    imgBarEl.replaceChildren();
    imgBarEl.hidden = pendingImages.length === 0;
    pendingImages.forEach((im, idx) => {
      const chip = mk(doc, 'span', 'ag-cm-img-chip');
      const thumb = mk(doc, 'img', 'ag-cm-img-thumb');
      thumb.src = im.dataUrl;
      thumb.style.cursor = 'zoom-in';
      thumb.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        openImageLightbox(doc, im.dataUrl, im.name || 'image');
      });
      const rmBtn = mk(doc, 'button', 'ag-cm-img-rm', '×');
      rmBtn.type = 'button';
      rmBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        onRemoveAt(idx);
      });
      chip.appendChild(thumb);
      chip.appendChild(rmBtn);
      imgBarEl.appendChild(chip);
    });
  }

  function mountHistoryPopover(doc, popoverEl, opts, mk) {
    const { historyList = [], copy, onLoadHistory, onDeleteHistory, onClearHistory } = opts;
    const isZh = Boolean(copy?.secTitle?.includes('第三方'));
    const hdRow = mk(doc, 'div', 'ag-cm-msg-meta');
    hdRow.style.padding = '3px 8px';
    hdRow.appendChild(mk(doc, 'span', 'ag-cm-pop-grp', copy?.histBtn || 'History'));
    const listWrap = mk(doc, 'div', '');
    let clrAllBtn = null, allItems = historyList, qStr = '';
    const renderHist = (items) => {
      allItems = items;
      listWrap.replaceChildren();
      if (clrAllBtn) clrAllBtn.hidden = !items.length;
      const filtered = qStr ? items.filter((h) => `${h.title} ${h.model || ''}`.toLowerCase().includes(qStr)) : items;
      if (!filtered.length) {
        listWrap.appendChild(mk(doc, 'div', 'ag-cm-empty', copy?.histEmpty || 'No archived chats yet'));
        return;
      }
      for (const h of filtered) {
        const row = mk(doc, 'div', 'ag-cm-pop-item');
        const loadBtn = mk(doc, 'span', 'ag-cm-dd-name', h.title);
        const right = mk(doc, 'span', 'ag-cm-hd-right');
        loadBtn.style.cursor = 'pointer';
        row.addEventListener('click', () => onLoadHistory?.(h.id));
        const age = formatRelativeAge(h.updatedAt, isZh);
        const tagParts = [h.model, age, h.count].filter(Boolean).join(' · ');
        right.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', tagParts));
        const delBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', '×');
        delBtn.type = 'button';
        delBtn.addEventListener('click', (ev) => { ev.stopPropagation?.(); renderHist(onDeleteHistory?.(h.id) || []); });
        right.appendChild(delBtn);
        row.appendChild(loadBtn);
        row.appendChild(right);
        listWrap.appendChild(row);
      }
    };
    if (typeof onClearHistory === 'function') {
      clrAllBtn = mk(doc, 'button', 'ag-cm-dd-mgr-btn', isZh ? '清空' : 'Clear');
      clrAllBtn.type = 'button';
      clrAllBtn.addEventListener('click', (ev) => { ev.stopPropagation?.(); renderHist(onClearHistory() || []); });
      hdRow.appendChild(clrAllBtn);
    }
    popoverEl.appendChild(hdRow);
    if (historyList.length >= 4) {
      const sInp = mk(doc, 'input', 'ag-cm-pop-inp');
      sInp.placeholder = isZh ? '搜索历史标题或模型...' : 'Search history...';
      sInp.addEventListener('input', () => { qStr = sInp.value.trim().toLowerCase(); renderHist(allItems); });
      popoverEl.appendChild(sInp);
    }
    renderHist(historyList);
    popoverEl.appendChild(listWrap);
  }

  function renderTriggerAutocomplete(opts) {
    const { doc, popoverEl, trigger, availableSkills, getPinnedSkills, setPinnedSkills, drawerTaEl, replaceTrigger, closePopover, syncComposerControls, popKeyNav, lookupQuickFiles, isActiveTrigger } = opts;
    if (trigger.kind === 'skill') {
      const mk = getMk(doc), q = trigger.query.toLowerCase();
      const matches = availableSkills.filter((s) => !q || s.name.toLowerCase().includes(q)).slice(0, 12);
      if (!matches.length) return closePopover();
      for (const s of matches) {
        const it = mk(doc, 'button', 'ag-cm-pop-item'); it.type = 'button';
        it.appendChild(mk(doc, 'span', 'ag-cm-dd-name', `/${s.name}`));
        it.appendChild(mk(doc, 'span', 'ag-cm-dd-tag', s.source));
        it.addEventListener('click', () => {
          const cur = getPinnedSkills();
          if (!cur.includes(s.name) && cur.length < 3) setPinnedSkills([...cur, s.name]);
          replaceTrigger?.(drawerTaEl, trigger, ''); closePopover(); syncComposerControls();
        });
        popoverEl.appendChild(it);
      }
      popoverEl.hidden = false; popKeyNav?.reset?.(true);
    } else if (trigger.kind === 'file') {
      const mk = getMk(doc);
      return lookupQuickFiles().then((files) => {
        if (!files?.length || !isActiveTrigger(trigger)) return closePopover();
        popoverEl.replaceChildren();
        for (const rel of files.slice(0, 14)) {
          const it = mk(doc, 'button', 'ag-cm-pop-item', `@${rel}`); it.type = 'button';
          it.addEventListener('click', () => { replaceTrigger?.(drawerTaEl, trigger, `\`${rel}\` `); closePopover(); });
          popoverEl.appendChild(it);
        }
        popoverEl.hidden = false; popKeyNav?.reset?.(true);
      });
    }
  }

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

  function createBrandSvg(doc, brandKey, size = 14) {
    const mk = getMk(doc), d = BRAND_SVG_PATHS[brandKey] || BRAND_SVG_PATHS.custom;
    if (typeof doc?.createElementNS !== 'function') return mk(doc, 'span', 'ag-cm-dd-glyph', '*');
    const w = mk(doc, 'span', 'ag-cm-dd-glyph'), svg = doc.createElementNS(SVG_NS, 'svg'), p = doc.createElementNS(SVG_NS, 'path');
    for (const [k, v] of [['width', String(size)], ['height', String(size)], ['viewBox', '0 0 24 24'], ['fill', 'currentColor'], ['aria-hidden', 'true']]) svg.setAttribute(k, v);
    p.setAttribute('d', d); p.setAttribute('fill-rule', 'evenodd'); svg.appendChild(p); w.appendChild(svg);
    return w;
  }

  function mountDrawerShell(opts) {
    const { doc, win, copy, mk, ex, initialDraft, onOpenPopover, onToggleAgy, onToggleDock, onNewChat, onOpenManager, onHideDrawer, onAddImg, onErrImg, onToggleQuote, onInputTa, onKeyDownTa, onToggleMode, onSendOrStop } = opts;
    const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };
    const drawerEl = mk(doc, 'aside', 'ag-cm-drawer');
    drawerEl.id = 'ag-prism-custom-models-drawer';
    drawerEl.setAttribute('data-testid', 'prism-custom-models-drawer');
    drawerEl.hidden = true;
    const dockCtl = ex?.attachDrawerResizeAndDock ? ex.attachDrawerResizeAndDock(doc, win, drawerEl, mk) : null;

    const hd = mk(doc, 'div', 'ag-cm-dr-hd'), hdLeft = mk(doc, 'div', 'ag-cm-hd-left'), hdRight = mk(doc, 'div', 'ag-cm-hd-right');
    const wsBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.wsUnset); wsBtnEl.type = 'button';
    wsBtnEl.setAttribute('data-testid', 'prism-cm-ws-btn'); wsBtnEl.addEventListener('click', () => onOpenPopover('workspace'));
    const agyChipEl = mk(doc, 'button', 'ag-cm-chip', ''); agyChipEl.type = 'button'; agyChipEl.addEventListener('click', onToggleAgy);
    ap(hdLeft, wsBtnEl, agyChipEl);

    const dockBtnEl = mk(doc, 'button', 'ag-cm-sq-btn'); dockBtnEl.type = 'button';
    dockBtnEl.appendChild(createUiIcon(doc, 'dock', 13));
    dockBtnEl.title = copy.secTitle?.includes('第三方') ? '切换分屏 / 悬浮模式' : 'Toggle Split / Floating Mode';
    dockBtnEl.addEventListener('click', onToggleDock);
    const histBtnEl = mk(doc, 'button', 'ag-cm-icon-btn'); histBtnEl.type = 'button';
    setChipIconAndText(doc, histBtnEl, 'history', copy.histBtn || 'History');
    histBtnEl.setAttribute('data-testid', 'prism-cm-history-btn'); histBtnEl.addEventListener('click', () => onOpenPopover('history'));
    const clrBtn = mk(doc, 'button', 'ag-cm-icon-btn'); clrBtn.type = 'button';
    setChipIconAndText(doc, clrBtn, 'plusChat', copy.newChat);
    clrBtn.setAttribute('data-testid', 'prism-cm-new-chat-btn'); clrBtn.addEventListener('click', onNewChat);
    const mgrBtn = mk(doc, 'button', 'ag-cm-icon-btn'); mgrBtn.type = 'button';
    setChipIconAndText(doc, mgrBtn, 'sliders', copy.manage); mgrBtn.addEventListener('click', onOpenManager);
    const closeBtn = mk(doc, 'button', 'ag-cm-sq-btn'); closeBtn.type = 'button';
    closeBtn.appendChild(createUiIcon(doc, 'close', 13)); closeBtn.addEventListener('click', onHideDrawer);
    ap(hdRight, dockBtnEl, histBtnEl, clrBtn, mgrBtn, closeBtn); ap(hd, hdLeft, hdRight);

    const undoBanner = ex?.createUndoBanner?.(doc) || null;
    const drawerBodyEl = mk(doc, 'div', 'ag-cm-dr-body'); drawerBodyEl.addEventListener('click', () => onOpenPopover(''));
    const compWrap = mk(doc, 'div', 'ag-cm-comp-wrap'), compBox = mk(doc, 'div', 'ag-cm-comp-box'), ctxBar = mk(doc, 'div', 'ag-cm-ctx-bar');
    const toastCtl = ex?.createToastController?.(doc, compWrap) || null;
    const popoverEl = mk(doc, 'div', 'ag-cm-pop'); popoverEl.hidden = true;
    const ctxChipEl = mk(doc, 'button', 'ag-cm-chip', ''); ctxChipEl.type = 'button';
    ctxChipEl.setAttribute('data-testid', 'prism-cm-ctx-btn'); ctxChipEl.addEventListener('click', () => onOpenPopover('ctx'));
    const skillBtnEl = mk(doc, 'button', 'ag-cm-chip', copy.pickSkill); skillBtnEl.type = 'button';
    skillBtnEl.addEventListener('click', () => onOpenPopover('skill'));

    const fileInp = mk(doc, 'input'); fileInp.type = 'file'; fileInp.accept = 'image/png,image/jpeg,image/webp,image/gif'; fileInp.multiple = fileInp.hidden = true;
    fileInp.addEventListener('change', () => { ex?.extractImagesFromFiles?.(fileInp.files, onAddImg, onErrImg); fileInp.value = ''; });
    const imgPickBtn = mk(doc, 'button', 'ag-cm-chip', copy.pickImg || '+Img'); imgPickBtn.type = 'button'; imgPickBtn.addEventListener('click', () => fileInp.click());
    attachComposerDragDrop(compBox, ex?.extractImagesFromFiles, onAddImg, onErrImg);
    const pinnedSkillsWrap = mk(doc, 'span', 'ag-cm-hd-left');
    const quoteChipEl = mk(doc, 'button', 'ag-cm-chip', ''); quoteChipEl.type = 'button'; quoteChipEl.hidden = true;
    quoteChipEl.addEventListener('click', onToggleQuote);
    const tokBadgeEl = mk(doc, 'span', 'ag-cm-tok-badge', ''); tokBadgeEl.hidden = true;
    ap(ctxBar, ctxChipEl, skillBtnEl, imgPickBtn, fileInp, pinnedSkillsWrap, quoteChipEl, tokBadgeEl);
    const imgBarEl = mk(doc, 'div', 'ag-cm-img-bar'); imgBarEl.hidden = true;

    const drawerTaEl = mk(doc, 'textarea', 'ag-cm-ta'); drawerTaEl.placeholder = copy.placeholder; drawerTaEl.value = initialDraft || '';
    drawerTaEl.addEventListener('paste', (ev) => { if (ex?.handlePasteImages?.(ev, onAddImg, onErrImg)) ev.preventDefault?.(); });
    drawerTaEl.addEventListener('input', onInputTa);
    drawerTaEl.addEventListener('keydown', onKeyDownTa);

    const compBar = mk(doc, 'div', 'ag-cm-comp-bar'), barLeft = mk(doc, 'div', 'ag-cm-bar-left');
    const modelPillBtn = mk(doc, 'button', 'ag-cm-sel-pill'); modelPillBtn.type = 'button';
    modelPillBtn.setAttribute('data-testid', 'prism-cm-composer-model-btn'); modelPillBtn.addEventListener('click', () => onOpenPopover('model'));
    const effortPillBtn = mk(doc, 'button', 'ag-cm-sel-pill'); effortPillBtn.type = 'button';
    effortPillBtn.setAttribute('data-testid', 'prism-cm-composer-effort-btn'); effortPillBtn.addEventListener('click', () => onOpenPopover('effort'));
    const modePillBtn = mk(doc, 'button', 'ag-cm-chip'); modePillBtn.type = 'button'; modePillBtn.addEventListener('click', onToggleMode);
    ap(barLeft, modelPillBtn, effortPillBtn, modePillBtn);
    const drawerSendBtn = mk(doc, 'button', 'ag-cm-send-round'); drawerSendBtn.type = 'button';
    drawerSendBtn.appendChild(createUiIcon(doc, 'sendUp', 14));
    drawerSendBtn.addEventListener('click', onSendOrStop);
    ap(compBar, barLeft, drawerSendBtn);
    ap(compBox, ctxBar, imgBarEl, drawerTaEl, compBar);
    ap(compWrap, popoverEl, compBox);
    ap(drawerEl, hd, undoBanner?.el, drawerBodyEl, compWrap);
    const scrollFab = attachScrollBottomFab(doc, drawerEl, drawerBodyEl, copy);
    (doc.body || doc.documentElement).appendChild(drawerEl);
    return { drawerEl, dockCtl, scrollFab, undoBanner, toastCtl, wsBtnEl, agyChipEl, dockBtnEl, histBtnEl, drawerBodyEl, popoverEl, ctxChipEl, skillBtnEl, pinnedSkillsWrap, quoteChipEl, tokBadgeEl, imgBarEl, drawerTaEl, modelPillBtn, effortPillBtn, modePillBtn, drawerSendBtn };
  }

  const kit = {
    EXTRA_CLIENT_CSS,
    createBrandSvg,
    createUiIcon,
    setChipIconAndText,
    formatRelativeAge,
    parseDispatchedUserText,
    openImageLightbox,
    renderUserCardBody,
    renderFoldableRoutineTools,
    renderToolEvents,
    createDraftStore,
    attachComposerDragDrop,
    attachScrollBottomFab,
    renderPendingImageChips,
    mountHistoryPopover,
    renderTriggerAutocomplete,
    mountDrawerShell,
  };

  if (G.__agPrismCustomModelsComposerExtras && typeof G.__agPrismCustomModelsComposerExtras === 'object') {
    Object.assign(G.__agPrismCustomModelsComposerExtras, kit);
  }
  if (G.__agPrismCustomModelsContextBridge?.ui) {
    const uiObj = G.__agPrismCustomModelsContextBridge.ui;
    if (typeof uiObj.CLIENT_CSS === 'string' && !uiObj.CLIENT_CSS.includes('.ag-cm-pop-inp')) {
      uiObj.CLIENT_CSS += EXTRA_CLIENT_CSS;
    }
    Object.assign(uiObj, kit);
  }
  if (typeof module === 'object' && module.exports) module.exports = kit;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
