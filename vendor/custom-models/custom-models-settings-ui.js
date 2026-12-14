// Channel 27 Lightweight Settings Card & On-Demand Modal Loader (9-Locale, 0 innerHTML)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const STYLE_ID = 'ag-prism-custom-models-ui-css';
  const NO_TR_ATTRS = 'translate=no|data-no-translate=true|data-ag-localization-skip=true|data-agy-no-translate=true|data-antigravity-zh-skip=1|data-ag-no-i18n=|data-ag-owned=1'.split('|').map((s) => s.split('='));
  const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };

  const I18N_KEYS =
    'cardTitle|cardDesc|openMgr|openChat|countBadge|modalTitle|addProvider|exportBtn|importBtn|closeBtn|presetLbl|provNameLbl|provNamePh|protocolLbl|maxTokLbl|baseUrlLbl|apiKeyLbl|apiKeyKeepPh|apiKeyLocalPh|clearKey|saveProvBtn|testBtn|delProvBtn|modelsSecTitle|modelInputPh|addModelBtn|fetchBtn|filterPh|emptyModels|effOff|effLow|effMed|effHigh|effXhigh|effMax|fetching|fetchOk|testing|testOk|savedOk|deletedOk|addedModelsOk|exportOk|importPrompt|importOk'.split('|');

  const I18N_ROWS = {
    'zh-CN':
      '第三方模型与副驾驶|同地址多模型 · 六档思考 · AGY Skills 与派单|管理服务商|打开副驾驶|启用 {0}/{1}|服务商与多模型管理|+ 新增服务商|导出|导入|关闭|服务商预设|分组名称|如 yinyue.cloud|接口协议|最大输出 Tokens|接口地址 (Base URL)|接口密钥 (API Key · 同地址共享)|已保存 {0}（留空不变）|本地免密|清除密钥|保存接口|测试连通|删除服务商|该接口下的模型列表 (点击名称可直接改别名)|输入模型 ID（逗号分隔批量添加）|+ 添加|拉取列表|搜索 {0} 个模型（点击加入）...|暂无模型，请在上方输入或点击「拉取列表」添加。|思考: 关|思考: 低|思考: 中|思考: 高|思考: 极高|思考: Max|正在拉取...|已拉取 {0} 个 ({1}ms)|测试中...|连通 · {0}ms · {1}|已保存|已删除|已添加 {0} 个|已复制脱敏 JSON|粘贴或从剪贴板导入 JSON：|已导入 {0} 个',
    'zh-TW':
      '第三方模型與副駕駛|同位址多模型 · 六檔思考 · AGY Skills 與派單|管理服務商|開啟副駕駛|啟用 {0}/{1}|服務商與多模型管理|+ 新增服務商|匯出|匯入|關閉|服務商預設|分組名稱|如 yinyue.cloud|介面協定|最大輸出 Tokens|介面位址 (Base URL)|介面金鑰 (API Key · 共用)|已儲存 {0}（留空不變）|本機免密|清除金鑰|儲存介面|測試連通|刪除服務商|此介面下的模型清單 (點擊名稱可改別名)|輸入模型 ID（逗號分隔批次新增）|+ 新增|擷取清單|搜尋 {0} 個模型（點擊加入）...|尚無模型，請於上方輸入或擷取清單新增。|思考: 關|思考: 低|思考: 中|思考: 高|思考: 極高|思考: Max|擷取中...|已擷取 {0} 個 ({1}ms)|測試中...|連線 · {0}ms · {1}|已儲存|已刪除|已新增 {0} 個|已複製脫敏 JSON|貼上 JSON：|已匯入 {0} 個',
    en:
      'Custom Models & Copilot|Multi-model per URL, 6-level Thinking & AGY Skills.|Manage|Open|{0}/{1} on|Providers & Models|+ Provider|Export|Import|Close|Preset|Label|e.g. yinyue.cloud|Protocol|Max Tokens|Base URL|API Key (shared)|Saved {0}|Local optional|Clear|Save|Test|Delete|Models under Base URL (click name to rename)|Model IDs (comma-separated)|+ Add|Fetch|Filter {0} models...|No models yet.|Think: Off|Think: Low|Think: Med|Think: High|Think: XHigh|Think: Max|Fetching...|{0} models ({1}ms)|Testing...|OK · {0}ms · {1}|Saved|Deleted|Added {0}|Copied JSON|Paste JSON:|Imported {0}',
    ja:
      'カスタムモデル & Copilot|同一 URL 複数モデル・思考6段階・AGY Skills|管理|開く|{0}/{1} 有効|モデル管理|+ 追加|出力|読込|閉じる|プリセット|表示名|例: yinyue.cloud|プロトコル|最大トークン|Base URL|API Key (共有)|保存済 {0}|任意|消去|保存|テスト|削除|モデル一覧 (名前クリックで別名編集)|モデル ID (カンマ区切り)|+ 追加|取得|{0} 件検索...|未登録|思考: オフ|思考: 低|思考: 中|思考: 高|思考: 極高|思考: Max|取得中...|{0} 件 ({1}ms)|テスト中...|OK · {0}ms · {1}|保存済|削除済|{0} 件追加|コピー済|JSON:|{0} 件読込',
    ko:
      '서드파티 모델 & 코파일럿|동일 URL 다중 모델 · 사고 6단계 · AGY Skills|관리|열기|{0}/{1} 활성|모델 관리|+ 추가|내보내기|가져오기|닫기|프리셋|이름|예: yinyue.cloud|프로토콜|최대 토큰|Base URL|API Key (공유)|{0} 저장됨|생략 가능|지우기|저장|테스트|삭제|모델 목록 (이름 클릭하여 별칭 수정)|모델 ID (쉼표 구분)|+ 추가|가져오기|{0}개 검색...|없음|사고: 끔|사고: 낮음|사고: 중간|사고: 높음|사고: 최고|사고: 최대|로드 중...|{0}개 ({1}ms)|테스트...|OK · {0}ms · {1}|저장됨|삭제됨|{0}개 추가|복사됨|JSON:|{0}개 가져옴',
    es:
      'Modelos y Copilot|Multi-modelo por URL, 6 niveles y AGY Skills.|Gestionar|Abrir|{0}/{1} on|Gestor|+ Proveedor|Exportar|Importar|Cerrar|Preset|Nombre|ej. yinyue.cloud|Protocolo|Tokens máx.|Base URL|API Key|Guardada {0}|Opcional|Borrar|Guardar|Probar|Eliminar|Modelos (clic para renombrar)|IDs de modelo|+ Añadir|Obtener|Filtrar {0}...|Sin modelos.|Razón: Off|Razón: Baja|Razón: Media|Razón: Alta|Razón: XAlta|Razón: Máx|Cargando...|{0} ({1}ms)|Probando...|OK · {0}ms · {1}|Guardado|Eliminado|{0} añadidos|Copiado|JSON:|{0} importados',
    fr:
      'Modèles et Copilot|Multi-modèles par URL, 6 niveaux et AGY Skills.|Gérer|Ouvrir|{0}/{1} on|Gestionnaire|+ Fournisseur|Exporter|Importer|Fermer|Preset|Nom|ex. yinyue.cloud|Protocole|Tokens max.|Base URL|API Key|Gardée {0}|Optionnel|Effacer|Sauver|Tester|Supprimer|Modèles (clic pour renommer)|IDs de modèles|+ Ajouter|Charger|Filtrer {0}...|Aucun.|Réflexion: Off|Réflexion: Bas|Réflexion: Moy|Réflexion: Haut|Réflexion: XHaut|Réflexion: Max|Chargement...|{0} ({1}ms)|Test...|OK · {0}ms · {1}|Sauvé|Supprimé|{0} ajoutés|Copié|JSON :|{0} importés',
    de:
      'Modelle & Copilot|Multi-Modell pro URL, 6 Denkstufen & AGY Skills.|Verwalten|Öffnen|{0}/{1} an|Manager|+ Anbieter|Export|Import|Schließen|Preset|Name|z. B. yinyue.cloud|Protokoll|Max. Tokens|Base URL|API Key|Gespeichert {0}|Optional|Löschen|Speichern|Test|Löschen|Modelle (Name editierbar)|Modell-IDs|+ Add|Abrufen|{0} filtern...|Leer.|Denken: Aus|Denken: Niedrig|Denken: Mittel|Denken: Hoch|Denken: XHoch|Denken: Max|Lade...|{0} ({1}ms)|Teste...|OK · {0}ms · {1}|Gespeichert|Gelöscht|{0} neu|Kopiert|JSON:|{0} importiert',
    tr:
      'Modeller ve Copilot|Çoklu model, 6 düşünme seviyesi ve AGY Skills.|Yönet|Aç|{0}/{1} açık|Yönetici|+ Sağlayıcı|Dışa|İçe|Kapat|Ön Ayar|Ad|örn. yinyue.cloud|Protokol|Maks. Token|Base URL|API Key|Kayıtlı {0}|İsteğe bağlı|Sil|Kaydet|Test|Sil|Modeller (ad düzenlenebilir)|Model ID|+ Ekle|Getir|{0} filtrele...|Boş.|Düşünme: Off|Düşünme: Düşük|Düşünme: Orta|Düşünme: Yüksek|Düşünme: XYüksek|Düşünme: Maks|Alınıyor...|{0} ({1}ms)|Test...|OK · {0}ms · {1}|Kaydedildi|Silindi|{0} eklendi|Kopyalandı|JSON:|{0} aktarıldı',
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
      for (const code of ['ja', 'ko', 'es', 'fr', 'de', 'tr']) if (raw === code || raw.startsWith(`${code}-`)) return code;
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
    const upd = () => {
      if (card.isConnected === false) return false;
      const list = currentState.models || [];
      badge.textContent = fmt(t.countBadge, [list.filter((m) => m.enabled !== false).length, list.length]);
      return true;
    };
    badgeUpdaters.set(key, upd);
    upd();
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

  const uiApi = {
    DICT,
    openModal,
    closeModal,
    mountInSettingsSection,
    mountInDock,
    syncDockSlot,
    getDockSearchMeta,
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
