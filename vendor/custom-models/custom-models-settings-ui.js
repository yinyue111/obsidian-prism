// Channel 31 Lightweight Settings Card & On-Demand Modal Loader (11-Locale, 0 innerHTML)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const STYLE_ID = 'ag-prism-custom-models-ui-css';
  const NO_TR_ATTRS = 'translate=no|data-no-translate=true|data-ag-localization-skip=true|data-agy-no-translate=true|data-antigravity-zh-skip=1|data-ag-no-i18n=|data-ag-owned=1'.split('|').map((s) => s.split('='));
  const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };

  const I18N_KEYS = 'cardTitle|cardDesc|openMgr|openChat|countBadge|effMax|ctxOpen|ctxSel'.split('|');

  const I18N_ROWS = {
    'zh-CN': '第三方模型与副驾驶|同地址多模型 · 六档思考 · AGY Skills 与派单|管理服务商|打开副驾驶|启用 {0}/{1}|思考: Max|打开第三方副驾驶|发送选区给副驾驶',
    'zh-TW': '第三方模型與副駕駛|同位址多模型 · 六檔思考 · AGY Skills 與派單|管理服務商|開啟副駕駛|啟用 {0}/{1}|思考: Max|開啟第三方副駕駛|傳送選區給副駕駛',
    en: 'Custom Models & Copilot|Multi-model per URL, 6-level Thinking & AGY Skills.|Manage|Open|{0}/{1} on|Think: Max|Open AI Copilot|Ask AI Copilot',
    ja: 'カスタムモデル & Copilot|同一 URL 複数モデル・思考6段階・AGY Skills|管理|開く|{0}/{1} 有効|思考: Max|AI Copilot を開く|Copilot に質問',
    ko: '서드파티 모델 & 코파일럿|동일 URL 다중 모델 · 사고 6단계 · AGY Skills|관리|열기|{0}/{1} 활성|사고: 최대|AI 코파일럿 열기|코파일럿에 질문',
    es: 'Modelos y Copilot|Multi-modelo por URL, 6 niveles y AGY Skills.|Gestionar|Abrir|{0}/{1} on|Razón: Máx|Abrir AI Copilot|Preguntar a Copilot',
    fr: 'Modèles et Copilot|Multi-modèles par URL, 6 niveaux et AGY Skills.|Gérer|Ouvrir|{0}/{1} on|Réflexion: Max|Ouvrir AI Copilot|Demander à Copilot',
    de: 'Modelle & Copilot|Multi-Modell pro URL, 6 Denkstufen & AGY Skills.|Verwalten|Öffnen|{0}/{1} an|Denken: Max|AI Copilot öffnen|AI Copilot fragen',
    tr: 'Modeller ve Copilot|Çoklu model, 6 düşünme seviyesi ve AGY Skills.|Yönet|Aç|{0}/{1} açık|Düşünme: Maks|AI Copilot aç|Copilot ile sor',
    vi: 'Mô hình & Copilot|Đa mô hình theo URL, 6 mức suy luận & AGY Skills.|Quản lý|Mở|{0}/{1} bật|Suy luận: Tối đa|Mở AI Copilot|Hỏi AI Copilot',
    'pt-BR': 'Modelos e Copilot|Multi-modelo por URL, 6 níveis e AGY Skills.|Gerenciar|Abrir|{0}/{1} ativo|Raciocínio: Máx|Abrir AI Copilot|Perguntar ao Copilot',
  };

  const DICT = Object.fromEntries(
    Object.entries(I18N_ROWS).map(([lang, line]) => {
      const parts = line.split('|'), m = {};
      for (let i = 0; i < I18N_KEYS.length; i++) m[I18N_KEYS[i]] = parts[i] || '';
      return [lang, m];
    })
  );

  const CARD_CSS = [
    '.ag-cm-set-card{margin-top:10px;padding:12px 14px;border-radius:10px;border:1px solid rgba(148,163,184,.22);background:rgba(148,163,184,.05);display:flex;flex-direction:column;gap:8px}html[data-ag-cs-theme="light"] .ag-cm-set-card{background:#F8FAFC;border-color:rgba(15,23,42,.12);color:#0F172A}.ag-cm-set-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.ag-cm-set-title{font-size:13px;font-weight:600}.ag-cm-set-desc{font-size:11.5px;color:var(--muted-foreground,#94A3B8);line-height:1.45}.ag-cm-set-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.ag-cm-btn{height:30px;padding:0 12px;border-radius:7px;border:1px solid rgba(148,163,184,.28);background:rgba(148,163,184,.09);color:inherit;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:4px}.ag-cm-btn:hover{border-color:var(--primary,#669DF6)}.ag-cm-btn-pri{background:var(--primary,#669DF6);color:#090D16;border-color:transparent;font-weight:600}html[data-ag-cs-theme="light"] .ag-cm-btn-pri{background:#2563EB;color:#FFF}.ag-cm-btn-danger{color:#EF4444;border-color:rgba(239,68,68,.35);background:transparent}',
  ].join('');

  const fmt = (tpl, args) => String(tpl || '').replace(/\{(\d)\}/g, (_, i) => String(args[i] ?? ''));

  function resolveLang(doc, hintLang) {
    try {
      const hint = String(hintLang || '').trim();
      const raw = String((hint && hint.toLowerCase() !== 'auto' ? hint : '') || doc?.documentElement?.getAttribute?.('data-ag-cs-lang') || doc?.documentElement?.getAttribute?.('data-ag-prism-lang') || G.navigator?.language || 'en').trim().toLowerCase().replace(/_/g, '-');
      if (raw.startsWith('yue') || raw === 'zh-yue') return 'zh-CN';
      if (/^zh-(tw|hk|mo|hant)/.test(raw)) return 'zh-TW';
      if (raw.startsWith('zh')) return 'zh-CN';
      if (raw === 'pt' || raw.startsWith('pt-')) return 'pt-BR';
      for (const code of ['ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi']) if (raw === code || raw.startsWith(`${code}-`)) return code;
    } catch {}
    return 'en';
  }

  function markOwned(el) {
    if (!el?.setAttribute) return el;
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

  function ensureStyle(doc, extraCss = '') {
    if (!doc?.head) return;
    let st = doc.getElementById ? doc.getElementById(STYLE_ID) : null;
    if (!st) {
      st = doc.createElement('style'); st.id = STYLE_ID; st.textContent = CARD_CSS;
      doc.head.appendChild(st);
    }
    if (extraCss && !String(st.textContent || '').includes('.ag-cm-backdrop')) {
      st.textContent = `${st.textContent || CARD_CSS}${extraCss}`;
    }
  }

  const getBridge = () => G.__agPrismCustomModelsBridge || (typeof window !== 'undefined' ? window.__agPrismCustomModelsBridge : null);
  const getClient = () => G.__agPrismCustomModels || (typeof window !== 'undefined' ? window.__agPrismCustomModels : null);

  let currentState = { activeModelId: '', providers: [], models: [], presets: [] };
  const badgeUpdaters = new Map();
  let modalImpl = null, loadingModal = null;

  const refreshAllBadges = () => {
    for (const [key, fn] of badgeUpdaters.entries()) {
      try { if (fn() === false) badgeUpdaters.delete(key); } catch {}
    }
  };

  const modalEnv = {
    DICT, resolveLang, fmt, mk, ap, ensureStyle, getBridge, getClient,
    getState: () => currentState,
    setState: (next) => { if (next && typeof next === 'object') { currentState = next; refreshAllBadges(); } },
  };

  function openModal(opts = {}) {
    if (opts?.state && typeof opts.state === 'object') currentState = opts.state;
    if (!modalImpl && typeof require === 'function') {
      try { modalImpl = require('./custom-models-modal.js'); } catch {}
    }
    if (modalImpl?.openModal) return modalImpl.openModal(opts, modalEnv);
    const bridge = getBridge();
    if (!bridge) return;
    if (!loadingModal) {
      loadingModal = bridge.call('ensure-modal-ui', {}).finally(() => { loadingModal = null; });
    }
    void loadingModal.then(() => { modalImpl?.openModal?.(opts, modalEnv); }).catch(() => {});
  }

  function closeModal() { modalImpl?.closeModal?.(); }

  function mountCard(host, isDock, opts = {}) {
    const doc = opts.doc || host?.ownerDocument || G.document;
    if (!host || !doc) return null;
    if (!isDock) ensureStyle(doc);
    if (opts.state && typeof opts.state === 'object') currentState = opts.state;
    const lang = resolveLang(doc, opts.lang);
    const tid = isDock ? 'prism-dock-custom-models-card' : 'prism-custom-models-settings-card';
    let card = host.querySelector?.(`[data-testid="${tid}"]`) || opts.secEl?.querySelector?.(`[data-testid="${tid}"]`);
    if (card && card.parentElement === host && card.getAttribute?.('data-cm-lang') === lang) { refreshAllBadges(); return card; }
    card?.remove?.();

    const t = DICT[lang] || DICT.en;
    card = mk(doc, isDock ? 'section' : 'div', isDock ? 'dock-card' : 'ag-cm-set-card');
    card.setAttribute('data-testid', tid);
    card.setAttribute('data-cm-lang', lang);
    if (isDock) {
      card.setAttribute('data-dock-group', 'ai-custom-models');
      card.setAttribute('data-dock-section', 'ai-custom-models');
      card.setAttribute('data-field-id', 'customModels');
    }

    const top = mk(doc, 'div', isDock ? 'dock-row' : 'ag-cm-set-top');
    const title = mk(doc, isDock ? 'h3' : 'div', isDock ? 'dock-card-title' : 'ag-cm-set-title', t.cardTitle);
    const badge = mk(doc, 'span', isDock ? 'dock-badge-subtle' : 'ag-cm-set-desc', '');
    if (isDock) badge.setAttribute('data-testid', 'prism-dock-cm-badge');
    ap(top, title, badge);

    const acts = mk(doc, 'div', isDock ? 'dock-btn-row' : 'ag-cm-set-actions');
    const mgrBtn = mk(doc, 'button', isDock ? 'dock-btn dock-btn-sm dock-btn-primary' : 'ag-cm-btn ag-cm-btn-pri', t.openMgr);
    const chatBtn = mk(doc, 'button', isDock ? 'dock-btn dock-btn-sm' : 'ag-cm-btn', t.openChat);
    mgrBtn.type = chatBtn.type = 'button';
    if (isDock) { mgrBtn.setAttribute('data-testid', 'prism-dock-cm-manage-btn'); chatBtn.setAttribute('data-testid', 'prism-dock-cm-open-btn'); }
    mgrBtn.addEventListener('click', () => openModal({ document: doc, state: currentState }));
    chatBtn.addEventListener('click', () => getClient()?.openDrawer?.(currentState.activeModelId));
    ap(acts, mgrBtn, chatBtn);

    const desc = mk(doc, isDock ? 'p' : 'div', isDock ? 'dock-muted' : 'ag-cm-set-desc', t.cardDesc);
    if (isDock) ap(card, top, ap(mk(doc, 'div', 'dock-card-body'), desc, acts));
    else ap(card, top, desc, acts);
    host.appendChild(card);

    const key = isDock ? 'dock' : 'legacy';
    const setTxt = () => {
      const list = currentState.models || [];
      badge.textContent = fmt(t.countBadge, [list.filter((m) => m.enabled !== false).length, list.length]);
    };
    setTxt();
    badgeUpdaters.set(key, () => {
      if (card.isConnected === false) return false;
      setTxt();
      return true;
    });
    return card;
  }

  function mountInSettingsSection(secEl, opts = {}) {
    if (!secEl || !secEl.ownerDocument) return null;
    const host = secEl.id === 'ag-cs-settings-sec'
      ? secEl.querySelector?.('[data-testid="prism-cm-settings-slot"]') || secEl.querySelector?.('[data-ag-cs-group="modules"]') || secEl.querySelector?.('.ag-cs-settings-fold-body')
      : secEl;
    return host ? mountCard(host, false, { ...opts, doc: secEl.ownerDocument, secEl }) : null;
  }

  const mountInDock = (slotEl, opts = {}) => mountCard(slotEl, true, opts);

  function syncDockSlot(doc) {
    const d = doc || G.document;
    const slot = d?.querySelector?.('[data-testid="ag-prism-dock-host"]')?.shadowRoot?.querySelector?.('[data-testid="prism-dock-cm-slot"]');
    return slot ? mountInDock(slot, { doc: d, lang: G.__agPrismDock?.getState?.()?.lang || '', state: currentState }) : null;
  }

  function getDockSearchMeta(langHint) {
    const t = DICT[resolveLang(G.document, langHint)] || DICT.en;
    return { title: t.cardTitle, desc: t.cardDesc, keywords: `custom models copilot api openai anthropic gemini deepseek ${t.cardTitle}` };
  }
  const getCtxItem = (sel, langHint, cmApi) => {
    const cm = cmApi || getClient();
    if (typeof cm?.openWithContext !== 'function') return null;
    const t = DICT[resolveLang(G.document, langHint)] || DICT.en;
    return { id: 'copilot', icon: 'sparkle', label: sel ? t.ctxSel : t.ctxOpen, run: () => cm.openWithContext({ quote: sel || '' }) };
  };
  const augCtxSpec = (spec, sel, langHint, ctxObj, cmApi) => {
    if (!spec || spec.zone !== 'conversation' || !Array.isArray(spec.items) || spec.items.some((r) => r?.id === 'copilot')) return spec;
    const it = getCtxItem(sel || ctxObj?.messageText || '', langHint, cmApi);
    return it ? { ...spec, items: [...spec.items, it] } : spec;
  };

  const uiApi = {
    DICT,
    openModal,
    closeModal,
    mountInSettingsSection,
    mountInDock,
    syncDockSlot,
    getDockSearchMeta,
    getCtxItem,
    augCtxSpec,
    _registerModalImpl: (impl) => { modalImpl = impl; },
    onStateUpdated: (nextState) => {
      if (nextState && typeof nextState === 'object') {
        currentState = nextState;
        modalImpl?.syncState?.(nextState);
        refreshAllBadges();
      }
    },
    destroy: () => {
      closeModal();
      badgeUpdaters.clear();
      try { G.document?.getElementById?.(STYLE_ID)?.remove?.(); } catch {}
      try { G.document?.querySelectorAll?.('[data-testid="prism-custom-models-settings-card"]')?.forEach?.((n) => n.remove()); } catch {}
      try { G.document?.querySelector?.('[data-testid="ag-prism-dock-host"]')?.shadowRoot?.querySelector?.('[data-testid="prism-dock-custom-models-card"]')?.remove?.(); } catch {}
    },
  };

  G.__agPrismCustomModelsSettingsUi = uiApi;
  G.__prismMountCustomModelsUi = mountInSettingsSection;
  if (typeof module === 'object' && module.exports) module.exports = uiApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
