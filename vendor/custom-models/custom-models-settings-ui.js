// Obsidian Prism — Channel 17 Provider-Centric Multi-Model Manager Modal & Settings Card (9-Locale, 0 innerHTML)
// One Base URL + One API Key -> Multiple Models with per-model Thinking Effort & batch upstream picker.
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const STYLE_ID = 'ag-prism-custom-models-ui-css';
  const NO_TR_ATTRS = [
    ['translate', 'no'],
    ['data-no-translate', 'true'],
    ['data-ag-localization-skip', 'true'],
    ['data-agy-no-translate', 'true'],
    ['data-antigravity-zh-skip', '1'],
    ['data-ag-no-i18n', ''],
  ];

  const I18N_KEYS =
    'cardTitle|cardDesc|openMgr|openChat|countBadge|modalTitle|addProvider|exportBtn|importBtn|closeBtn|presetLbl|provNameLbl|provNamePh|protocolLbl|maxTokLbl|baseUrlLbl|apiKeyLbl|apiKeyKeepPh|apiKeyLocalPh|clearKey|saveProvBtn|testBtn|delProvBtn|modelsSecTitle|modelInputPh|addModelBtn|fetchBtn|filterPh|emptyModels|effOff|effLow|effMed|effHigh|effXhigh|fetching|fetchOk|testing|testOk|savedOk|deletedOk|addedModelsOk|exportOk|importPrompt|importOk'.split('|');

  const I18N_ROWS = {
    'zh-CN':
      '第三方模型与副驾驶|同地址多模型 · 六档思考 · AGY Skills 与派单|管理服务商|打开副驾驶|启用 {0}/{1}|服务商与多模型管理|+ 新增服务商|导出|导入|关闭|服务商预设|分组名称|如 yinyue.cloud|接口协议|最大输出 Tokens|接口地址 (Base URL)|接口密钥 (API Key · 同地址共享)|已保存 {0}（留空不变）|本地免密|清除密钥|保存接口|测试连通|删除服务商|该接口下的模型列表 (点击名称可直接改别名)|输入模型 ID（逗号分隔批量添加）|+ 添加|拉取列表|搜索 {0} 个模型（点击加入）...|暂无模型，请在上方输入或点击「拉取列表」添加。|思考: 关|思考: 低|思考: 中|思考: 高|思考: 极高|正在拉取...|已拉取 {0} 个 ({1}ms)|测试中...|连通 · {0}ms · {1}|已保存|已删除|已添加 {0} 个|已复制脱敏 JSON|粘贴或从剪贴板导入 JSON：|已导入 {0} 个',
    'zh-TW':
      '第三方模型與副駕駛|同位址多模型 · 六檔思考 · AGY Skills 與派單|管理服務商|開啟副駕駛|啟用 {0}/{1}|服務商與多模型管理|+ 新增服務商|匯出|匯入|關閉|服務商預設|分組名稱|如 yinyue.cloud|介面協定|最大輸出 Tokens|介面位址 (Base URL)|介面金鑰 (API Key · 共用)|已儲存 {0}（留空不變）|本機免密|清除金鑰|儲存介面|測試連通|刪除服務商|此介面下的模型清單 (點擊名稱可改別名)|輸入模型 ID（逗號分隔批次新增）|+ 新增|擷取清單|搜尋 {0} 個模型（點擊加入）...|尚無模型，請於上方輸入或擷取清單新增。|思考: 關|思考: 低|思考: 中|思考: 高|思考: 極高|擷取中...|已擷取 {0} 個 ({1}ms)|測試中...|連線 · {0}ms · {1}|已儲存|已刪除|已新增 {0} 個|已複製脫敏 JSON|貼上 JSON：|已匯入 {0} 個',
    en:
      'Custom Models & Copilot|Multi-model per URL, 6-level Thinking & AGY Skills.|Manage|Open|{0}/{1} on|Providers & Models|+ Provider|Export|Import|Close|Preset|Label|e.g. yinyue.cloud|Protocol|Max Tokens|Base URL|API Key (shared)|Saved {0}|Local optional|Clear|Save|Test|Delete|Models under Base URL (click name to rename)|Model IDs (comma-separated)|+ Add|Fetch|Filter {0} models...|No models yet.|Think: Off|Think: Low|Think: Med|Think: High|Think: XHigh|Fetching...|{0} models ({1}ms)|Testing...|OK · {0}ms · {1}|Saved|Deleted|Added {0}|Copied JSON|Paste JSON:|Imported {0}',
    ja:
      'カスタムモデル & Copilot|同一 URL 複数モデル・思考6段階・AGY Skills|管理|開く|{0}/{1} 有効|モデル管理|+ 追加|出力|読込|閉じる|プリセット|表示名|例: yinyue.cloud|プロトコル|最大トークン|Base URL|API Key (共有)|保存済 {0}|任意|消去|保存|テスト|削除|モデル一覧 (名前クリックで別名編集)|モデル ID (カンマ区切り)|+ 追加|取得|{0} 件検索...|未登録|思考: オフ|思考: 低|思考: 中|思考: 高|思考: 極高|取得中...|{0} 件 ({1}ms)|テスト中...|OK · {0}ms · {1}|保存済|削除済|{0} 件追加|コピー済|JSON:|{0} 件読込',
    ko:
      '서드파티 모델 & 코파일럿|동일 URL 다중 모델 · 사고 6단계 · AGY Skills|관리|열기|{0}/{1} 활성|모델 관리|+ 추가|내보내기|가져오기|닫기|프리셋|이름|예: yinyue.cloud|프로토콜|최대 토큰|Base URL|API Key (공유)|{0} 저장됨|생략 가능|지우기|저장|테스트|삭제|모델 목록 (이름 클릭하여 별칭 수정)|모델 ID (쉼표 구분)|+ 추가|가져오기|{0}개 검색...|없음|사고: 끔|사고: 낮음|사고: 중간|사고: 높음|사고: 최고|로드 중...|{0}개 ({1}ms)|테스트...|OK · {0}ms · {1}|저장됨|삭제됨|{0}개 추가|복사됨|JSON:|{0}개 가져옴',
    es:
      'Modelos y Copilot|Multi-modelo por URL, 6 niveles y AGY Skills.|Gestionar|Abrir|{0}/{1} on|Gestor|+ Proveedor|Exportar|Importar|Cerrar|Preset|Nombre|ej. yinyue.cloud|Protocolo|Tokens máx.|Base URL|API Key|Guardada {0}|Opcional|Borrar|Guardar|Probar|Eliminar|Modelos (clic para renombrar)|IDs de modelo|+ Añadir|Obtener|Filtrar {0}...|Sin modelos.|Razón: Off|Razón: Baja|Razón: Media|Razón: Alta|Razón: XAlta|Cargando...|{0} ({1}ms)|Probando...|OK · {0}ms · {1}|Guardado|Eliminado|{0} añadidos|Copiado|JSON:|{0} importados',
    fr:
      'Modèles et Copilot|Multi-modèles par URL, 6 niveaux et AGY Skills.|Gérer|Ouvrir|{0}/{1} on|Gestionnaire|+ Fournisseur|Exporter|Importer|Fermer|Preset|Nom|ex. yinyue.cloud|Protocole|Tokens max.|Base URL|API Key|Gardée {0}|Optionnel|Effacer|Sauver|Tester|Supprimer|Modèles (clic pour renommer)|IDs de modèles|+ Ajouter|Charger|Filtrer {0}...|Aucun.|Réflexion: Off|Réflexion: Bas|Réflexion: Moy|Réflexion: Haut|Réflexion: XHaut|Chargement...|{0} ({1}ms)|Test...|OK · {0}ms · {1}|Sauvé|Supprimé|{0} ajoutés|Copié|JSON :|{0} importés',
    de:
      'Modelle & Copilot|Multi-Modell pro URL, 6 Denkstufen & AGY Skills.|Verwalten|Öffnen|{0}/{1} an|Manager|+ Anbieter|Export|Import|Schließen|Preset|Name|z. B. yinyue.cloud|Protokoll|Max. Tokens|Base URL|API Key|Gespeichert {0}|Optional|Löschen|Speichern|Test|Löschen|Modelle (Name editierbar)|Modell-IDs|+ Add|Abrufen|{0} filtern...|Leer.|Denken: Aus|Denken: Niedrig|Denken: Mittel|Denken: Hoch|Denken: XHoch|Lade...|{0} ({1}ms)|Teste...|OK · {0}ms · {1}|Gespeichert|Gelöscht|{0} neu|Kopiert|JSON:|{0} importiert',
    tr:
      'Modeller ve Copilot|Çoklu model, 6 düşünme seviyesi ve AGY Skills.|Yönet|Aç|{0}/{1} açık|Yönetici|+ Sağlayıcı|Dışa|İçe|Kapat|Ön Ayar|Ad|örn. yinyue.cloud|Protokol|Maks. Token|Base URL|API Key|Kayıtlı {0}|İsteğe bağlı|Sil|Kaydet|Test|Sil|Modeller (ad düzenlenebilir)|Model ID|+ Ekle|Getir|{0} filtrele...|Boş.|Düşünme: Off|Düşünme: Düşük|Düşünme: Orta|Düşünme: Yüksek|Düşünme: XYüksek|Alınıyor...|{0} ({1}ms)|Test...|OK · {0}ms · {1}|Kaydedildi|Silindi|{0} eklendi|Kopyalandı|JSON:|{0} aktarıldı',
  };

  const DICT = Object.fromEntries(
    Object.entries(I18N_ROWS).map(([lang, line]) => {
      const parts = line.split('|');
      const m = {};
      for (let i = 0; i < I18N_KEYS.length; i++) m[I18N_KEYS[i]] = parts[i] || '';
      return [lang, m];
    })
  );

  const FALLBACK_PRESETS = [
    ['openai', 'OpenAI / Relay', 'openai-completions', 'https://api.openai.com/v1', 0],
    ['anthropic', 'Anthropic Claude', 'anthropic-messages', 'https://api.anthropic.com/v1', 0],
    ['deepseek', 'DeepSeek', 'openai-completions', 'https://api.deepseek.com/v1', 0],
    ['google-gemini', 'Google Gemini', 'google-gemini', 'https://generativelanguage.googleapis.com/v1beta', 0],
    ['openrouter', 'OpenRouter', 'openai-completions', 'https://openrouter.ai/api/v1', 0],
    ['ollama', 'Ollama (Local)', 'ollama', 'http://127.0.0.1:11434', 1],
    ['lmstudio', 'LM Studio (Local)', 'openai-completions', 'http://127.0.0.1:1234/v1', 1],
    ['dashscope', 'Qwen DashScope', 'openai-completions', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 0],
    ['siliconflow', 'SiliconFlow', 'openai-completions', 'https://api.siliconflow.cn/v1', 0],
    ['zhipu', 'Zhipu GLM', 'openai-completions', 'https://open.bigmodel.cn/api/paas/v4', 0],
    ['mistral', 'Mistral AI', 'openai-completions', 'https://api.mistral.ai/v1', 0],
    ['custom', 'Custom Gateway', 'openai-completions', 'https://api.example.com/v1', 0],
  ].map(([id, name, protocol, defaultBaseUrl, k]) => ({ id, name, protocol, defaultBaseUrl, keylessAllowed: Boolean(k) }));

  const UI_CSS = [
    '.ag-cm-set-card{margin-top:10px;padding:12px 14px;border-radius:10px;border:1px solid rgba(148,163,184,.22);background:rgba(148,163,184,.05);display:flex;flex-direction:column;gap:8px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-set-card{background:#F8FAFC;border-color:rgba(15,23,42,.12);color:#0F172A;}',
    '.ag-cm-set-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}',
    '.ag-cm-set-title{font-size:13px;font-weight:600;}.ag-cm-set-desc{font-size:11.5px;color:var(--muted-foreground,#94A3B8);line-height:1.45;}.ag-cm-set-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
    '.ag-cm-btn{height:30px;padding:0 12px;border-radius:7px;border:1px solid rgba(148,163,184,.28);background:rgba(148,163,184,.09);color:inherit;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:4px;}',
    '.ag-cm-btn:hover{border-color:var(--primary,#669DF6);}.ag-cm-btn-pri{background:var(--primary,#669DF6);color:#090D16;border-color:transparent;font-weight:600;}',
    'html[data-ag-cs-theme="light"] .ag-cm-btn-pri{background:#2563EB;color:#FFFFFF;}.ag-cm-btn-danger{color:#EF4444;border-color:rgba(239,68,68,.35);background:transparent;}',
    '.ag-cm-backdrop{position:fixed;inset:0;z-index:2147483640;background:rgba(4,6,12,.62);display:flex;align-items:center;justify-content:center;padding:16px;}',
    '.ag-cm-modal{width:min(880px,96vw);max-height:88vh;display:flex;flex-direction:column;border-radius:14px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-2,#12151E);color:var(--foreground,#F2F2F5);box-shadow:0 24px 64px rgba(0,0,0,.55);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-modal{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.14);}',
    '.ag-cm-m-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;border-bottom:1px solid rgba(148,163,184,.16);}',
    '.ag-cm-m-body{display:grid;grid-template-columns:220px 1fr;min-height:460px;max-height:calc(88vh - 56px);overflow:hidden;}',
    '.ag-cm-m-list{border-right:1px solid rgba(148,163,184,.16);padding:10px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;background:rgba(148,163,184,.03);}',
    '.ag-cm-m-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 10px;border-radius:8px;border:1px solid transparent;background:transparent;color:inherit;font-size:12.5px;cursor:pointer;text-align:left;}',
    '.ag-cm-m-item:hover{background:rgba(148,163,184,.1);}.ag-cm-m-item[data-sel="true"]{background:rgba(102,157,246,.15);border-color:rgba(102,157,246,.36);font-weight:600;}',
    '.ag-cm-m-cnt{font-size:10.5px;padding:1px 6px;border-radius:999px;background:rgba(148,163,184,.16);color:var(--muted-foreground,#94A3B8);flex:0 0 auto;}',
    '.ag-cm-m-form{padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;}.ag-cm-box{padding:12px 14px;border-radius:10px;border:1px solid rgba(148,163,184,.18);background:rgba(148,163,184,.04);display:flex;flex-direction:column;gap:10px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-box{background:#F8FAFC;border-color:rgba(15,23,42,.1);}.ag-cm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;}.ag-cm-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:500;}',
    '.ag-cm-inp,.ag-cm-sel{height:32px;padding:0 10px;border-radius:7px;border:1px solid rgba(148,163,184,.28);background:rgba(0,0,0,.22);color:inherit;font-size:12.5px;outline:0;width:100%;min-width:0;box-sizing:border-box;}',
    'html[data-ag-cs-theme="light"] .ag-cm-inp,html[data-ag-cs-theme="light"] .ag-cm-sel{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.18);}.ag-cm-inp:focus,.ag-cm-sel:focus{border-color:var(--primary,#669DF6);}',
    '.ag-cm-inline{display:flex;align-items:center;gap:8px;}.ag-cm-inline > .ag-cm-inp{flex:1 1 auto;}.ag-cm-fetch-drawer{display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:8px;border:1px dashed rgba(102,157,246,.35);background:rgba(102,157,246,.05);}',
    '.ag-cm-fetch-grid{display:flex;flex-wrap:wrap;gap:5px;max-height:135px;overflow-y:auto;}.ag-cm-pick-chip{height:25px;padding:0 8px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:transparent;color:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap;}',
    '.ag-cm-pick-chip:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.12);}.ag-cm-pick-chip[data-added="1"]{opacity:.55;border-style:dashed;}.ag-cm-mlist{display:flex;flex-direction:column;gap:6px;}',
    '.ag-cm-mrow{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.16);background:rgba(0,0,0,.14);}html[data-ag-cs-theme="light"] .ag-cm-mrow{background:#FFFFFF;border-color:rgba(15,23,42,.1);}',
    '.ag-cm-mname{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:500;}.ag-cm-msel{width:108px;height:26px;padding:0 6px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:transparent;color:inherit;font-size:11px;flex:0 0 auto;}',
    '.ag-cm-mtog{height:24px;padding:0 8px;border-radius:999px;border:1px solid rgba(148,163,184,.26);background:transparent;color:var(--muted-foreground,#94A3B8);font-size:10.5px;font-weight:600;cursor:pointer;flex:0 0 auto;}',
    '.ag-cm-mtog[data-on="1"]{border-color:rgba(34,197,94,.45);background:rgba(34,197,94,.14);color:#22C55E;}html[data-ag-cs-theme="light"] .ag-cm-mtog[data-on="1"]{color:#15803D;}',
    '.ag-cm-notice{font-size:11.5px;padding:7px 10px;border-radius:7px;background:rgba(148,163,184,.1);color:var(--foreground,#F2F2F5);}html[data-ag-cs-theme="light"] .ag-cm-notice{color:#0F172A;background:#F1F5F9;}.ag-cm-notice[data-err="1"]{color:#EF4444;background:rgba(239,68,68,.12);}',
  ].join('');

  const fmt = (tpl, args) => String(tpl || '').replace(/\{(\d)\}/g, (_, i) => String(args[i] ?? ''));

  function resolveLang(doc) {
    try {
      const raw = String(
        doc?.documentElement?.getAttribute?.('data-ag-cs-lang') ||
          doc?.documentElement?.getAttribute?.('data-ag-prism-lang') ||
          G.navigator?.language ||
          'en'
      )
        .trim()
        .toLowerCase()
        .replace(/_/g, '-');
      if (raw.startsWith('yue') || raw === 'zh-yue') return 'zh-CN';
      if (/^zh-(tw|hk|mo|hant)/.test(raw)) return 'zh-TW';
      if (raw.startsWith('zh')) return 'zh-CN';
      for (const code of ['ja', 'ko', 'es', 'fr', 'de', 'tr']) {
        if (raw === code || raw.startsWith(`${code}-`)) return code;
      }
    } catch {}
    return 'en';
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

  function ensureStyle(doc) {
    if (!doc?.head) return;
    let st = doc.getElementById ? doc.getElementById(STYLE_ID) : null;
    if (!st) {
      st = doc.createElement('style');
      st.id = STYLE_ID;
      st.textContent = UI_CSS;
      doc.head.appendChild(st);
    }
  }

  let activeBackdrop = null;
  let currentState = { activeModelId: '', providers: [], models: [], presets: FALLBACK_PRESETS };
  let activeModalSync = null;
  let activeCardBadgeUpdater = null;

  const getBridge = () => G.__agPrismCustomModelsBridge || (typeof window !== 'undefined' ? window.__agPrismCustomModelsBridge : null);
  const getClient = () => G.__agPrismCustomModels || (typeof window !== 'undefined' ? window.__agPrismCustomModels : null);

  function closeModal() {
    if (activeBackdrop) {
      activeBackdrop.remove();
      activeBackdrop = null;
      activeModalSync = null;
    }
  }

  function openModal(opts = {}) {
    const doc = opts.document || G.document;
    if (!doc || !doc.body) return;
    ensureStyle(doc);
    if (opts.state && typeof opts.state === 'object') currentState = opts.state;
    closeModal();

    const t = DICT[resolveLang(doc)] || DICT.en;
    const presets = Array.isArray(currentState.presets) && currentState.presets.length > 0 ? currentState.presets : FALLBACK_PRESETS;
    const providers = () => Array.isArray(currentState.providers) ? currentState.providers : [];

    let selectedProvId = '';
    if (opts.editId) {
      const hit = providers().find((p) => p.id === opts.editId || (p.models || []).some((m) => m.id === opts.editId));
      if (hit) selectedProvId = hit.id;
    }
    if (!selectedProvId && providers().length > 0) selectedProvId = providers()[0].id;

    let clearApiKeyFlag = false;
    let fetchedModelIds = [];

    const backdrop = mk(doc, 'div', 'ag-cm-backdrop');
    backdrop.setAttribute('data-testid', 'prism-custom-models-modal');
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) closeModal(); });

    const modal = mk(doc, 'div', 'ag-cm-modal');
    const hd = mk(doc, 'div', 'ag-cm-m-hd');
    hd.appendChild(mk(doc, 'strong', '', t.modalTitle));

    const hdActs = mk(doc, 'div', 'ag-cm-inline');
    const addProvBtn = mk(doc, 'button', 'ag-cm-btn', t.addProvider);
    addProvBtn.type = 'button';
    const expBtn = mk(doc, 'button', 'ag-cm-btn', t.exportBtn);
    expBtn.type = 'button';
    const impBtn = mk(doc, 'button', 'ag-cm-btn', t.importBtn);
    impBtn.type = 'button';
    const clsBtn = mk(doc, 'button', 'ag-cm-btn', t.closeBtn);
    clsBtn.type = 'button';
    clsBtn.addEventListener('click', closeModal);
    hdActs.appendChild(addProvBtn);
    hdActs.appendChild(expBtn);
    hdActs.appendChild(impBtn);
    hdActs.appendChild(clsBtn);
    hd.appendChild(hdActs);

    const body = mk(doc, 'div', 'ag-cm-m-body');
    const listCol = mk(doc, 'div', 'ag-cm-m-list');
    const formCol = mk(doc, 'div', 'ag-cm-m-form');

    const makeField = (lbl, el) => {
      const f = mk(doc, 'label', 'ag-cm-field');
      f.appendChild(mk(doc, 'span', '', lbl));
      f.appendChild(el);
      return f;
    };

    // Card 1: Endpoint & Credentials
    const epBox = mk(doc, 'div', 'ag-cm-box');
    const presetSel = mk(doc, 'select', 'ag-cm-sel');
    for (const p of presets) {
      const o = mk(doc, 'option', '', p.name);
      o.value = p.id;
      presetSel.appendChild(o);
    }
    const provNameInp = mk(doc, 'input', 'ag-cm-inp');
    provNameInp.type = 'text';
    provNameInp.placeholder = t.provNamePh;

    const protoSel = mk(doc, 'select', 'ag-cm-sel');
    for (const [val, label] of [
      ['openai-completions', 'OpenAI Chat Completions (/v1/chat/completions)'],
      ['anthropic-messages', 'Anthropic Messages (/v1/messages)'],
      ['google-gemini', 'Google Gemini API (/v1beta/models)'],
      ['ollama', 'Ollama Native (/api/chat)'],
    ]) {
      const o = mk(doc, 'option', '', label);
      o.value = val;
      protoSel.appendChild(o);
    }

    const maxTokInp = mk(doc, 'input', 'ag-cm-inp');
    maxTokInp.type = 'number';
    maxTokInp.step = '1024';
    maxTokInp.min = '256';

    const urlRow = mk(doc, 'div', 'ag-cm-inline');
    const urlInp = mk(doc, 'input', 'ag-cm-inp');
    urlInp.type = 'url';
    const testBtn = mk(doc, 'button', 'ag-cm-btn', t.testBtn);
    testBtn.type = 'button';
    urlRow.appendChild(urlInp);
    urlRow.appendChild(testBtn);

    const keyRow = mk(doc, 'div', 'ag-cm-inline');
    const keyInp = mk(doc, 'input', 'ag-cm-inp');
    keyInp.type = 'password';
    keyInp.autocomplete = 'off';
    const clrKeyBtn = mk(doc, 'button', 'ag-cm-btn', t.clearKey);
    clrKeyBtn.type = 'button';
    keyRow.appendChild(keyInp);
    keyRow.appendChild(clrKeyBtn);

    const epActRow = mk(doc, 'div', 'ag-cm-inline');
    const saveProvBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-pri', t.saveProvBtn);
    saveProvBtn.type = 'button';
    saveProvBtn.setAttribute('data-testid', 'prism-cm-save-btn');
    const delProvBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-danger', t.delProvBtn);
    delProvBtn.type = 'button';
    epActRow.appendChild(saveProvBtn);
    epActRow.appendChild(delProvBtn);

    const g1 = mk(doc, 'div', 'ag-cm-grid2');
    g1.appendChild(makeField(t.presetLbl, presetSel));
    g1.appendChild(makeField(t.provNameLbl, provNameInp));
    const g2 = mk(doc, 'div', 'ag-cm-grid2');
    g2.appendChild(makeField(t.protocolLbl, protoSel));
    g2.appendChild(makeField(t.maxTokLbl, maxTokInp));

    epBox.appendChild(g1);
    epBox.appendChild(g2);
    epBox.appendChild(makeField(t.baseUrlLbl, urlRow));
    epBox.appendChild(makeField(t.apiKeyLbl, keyRow));
    epBox.appendChild(epActRow);

    // Card 2: Multi-Model Manager under this Base URL
    const modBox = mk(doc, 'div', 'ag-cm-box');
    const modSecHd = mk(doc, 'div', 'ag-cm-set-top');
    modSecHd.appendChild(mk(doc, 'strong', 'ag-cm-field', t.modelsSecTitle));
    const batchBar = mk(doc, 'div', 'ag-cm-inline');
    const enAllBtn = mk(doc, 'button', 'ag-cm-pick-chip', 'ON All');
    enAllBtn.type = 'button';
    enAllBtn.addEventListener('click', async () => {
      if (!selectedProvId) return;
      const r = await getBridge()?.call('batch-toggle-models', { providerId: selectedProvId, enabled: true });
      if (r?.ok) { currentState = r; getClient()?.applyState?.(r); renderProviderSidebar(); renderConfiguredModels(); }
    });
    const offAllBtn = mk(doc, 'button', 'ag-cm-pick-chip', 'OFF All');
    offAllBtn.type = 'button';
    offAllBtn.addEventListener('click', async () => {
      if (!selectedProvId) return;
      const r = await getBridge()?.call('batch-toggle-models', { providerId: selectedProvId, enabled: false });
      if (r?.ok) { currentState = r; getClient()?.applyState?.(r); renderProviderSidebar(); renderConfiguredModels(); }
    });
    batchBar.appendChild(enAllBtn);
    batchBar.appendChild(offAllBtn);
    modSecHd.appendChild(batchBar);
    modBox.appendChild(modSecHd);

    const addModRow = mk(doc, 'div', 'ag-cm-inline');
    const modInput = mk(doc, 'input', 'ag-cm-inp');
    modInput.type = 'text';
    modInput.placeholder = t.modelInputPh;
    const addModBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-pri', t.addModelBtn);
    addModBtn.type = 'button';
    const fetchBtn = mk(doc, 'button', 'ag-cm-btn', t.fetchBtn);
    fetchBtn.type = 'button';
    addModRow.appendChild(modInput);
    addModRow.appendChild(addModBtn);
    addModRow.appendChild(fetchBtn);

    const fetchDrawer = mk(doc, 'div', 'ag-cm-fetch-drawer');
    fetchDrawer.hidden = true;
    const filterBar = mk(doc, 'div', 'ag-cm-inline');
    const filterInp = mk(doc, 'input', 'ag-cm-inp');
    filterInp.type = 'text';
    const addAllFiltBtn = mk(doc, 'button', 'ag-cm-btn', '+ All');
    addAllFiltBtn.type = 'button';
    addAllFiltBtn.addEventListener('click', () => {
      const q = filterInp.value.trim().toLowerCase();
      const addedSet = new Set((getSelectedProvider()?.models || []).map((m) => m.modelId.toLowerCase()));
      const cands = fetchedModelIds.filter((id) => (!q || id.toLowerCase().includes(q)) && !addedSet.has(id.toLowerCase()));
      if (cands.length > 0) void addModelIdsToCurrentProvider(cands.slice(0, 32));
    });
    filterBar.appendChild(filterInp);
    filterBar.appendChild(addAllFiltBtn);
    const fetchGrid = mk(doc, 'div', 'ag-cm-fetch-grid');
    fetchDrawer.appendChild(filterBar);
    fetchDrawer.appendChild(fetchGrid);

    const configuredList = mk(doc, 'div', 'ag-cm-mlist');

    modBox.appendChild(addModRow);
    modBox.appendChild(fetchDrawer);
    modBox.appendChild(configuredList);

    const noticeEl = mk(doc, 'div', 'ag-cm-notice');
    noticeEl.hidden = true;
    const setNotice = (msg, isErr = false) => {
      noticeEl.textContent = String(msg || '');
      noticeEl.hidden = !msg;
      if (isErr) noticeEl.setAttribute('data-err', '1');
      else noticeEl.removeAttribute('data-err');
    };

    formCol.appendChild(epBox);
    formCol.appendChild(modBox);
    formCol.appendChild(noticeEl);

    const getSelectedProvider = () => providers().find((p) => p.id === selectedProvId) || null;

    function collectProviderDraft() {
      const cur = getSelectedProvider();
      return {
        id: selectedProvId || '',
        preset: presetSel.value,
        name: provNameInp.value.trim(),
        protocol: protoSel.value,
        baseUrl: urlInp.value.trim(),
        apiKey: keyInp.value.trim(),
        clearApiKey: clearApiKeyFlag && !keyInp.value.trim(),
        maxOutputTokens: Number(maxTokInp.value || 32000),
        models: cur ? cur.models : [],
      };
    }

    async function ensureProviderSaved() {
      if (selectedProvId && getSelectedProvider()) return selectedProvId;
      const bridge = getBridge();
      if (!bridge) return '';
      const res = await bridge.call('save-provider', collectProviderDraft());
      if (res && res.ok && res.savedProvider?.id) {
        currentState = res;
        selectedProvId = res.savedProvider.id;
        getClient()?.applyState?.(res);
        renderProviderSidebar();
        return selectedProvId;
      }
      setNotice(res?.error || 'Failed to save provider', true);
      return '';
    }

    async function addModelIdsToCurrentProvider(ids) {
      const bridge = getBridge();
      if (!bridge) return;
      const pid = await ensureProviderSaved();
      if (!pid) return;
      const res = await bridge.call('add-provider-models', { providerId: pid, modelIds: ids });
      if (res && res.ok) {
        currentState = res;
        getClient()?.applyState?.(res);
        renderProviderSidebar();
        renderConfiguredModels();
        renderFetchedGrid();
        setNotice(fmt(t.addedModelsOk, [res.addedCount ?? ids.length]), false);
      } else {
        setNotice(res?.error || 'Add failed', true);
      }
    }

    function renderFetchedGrid() {
      fetchGrid.replaceChildren();
      if (fetchedModelIds.length === 0) {
        fetchDrawer.hidden = true;
        return;
      }
      fetchDrawer.hidden = false;
      filterInp.placeholder = fmt(t.filterPh, [fetchedModelIds.length]);
      const q = filterInp.value.trim().toLowerCase();
      const cur = getSelectedProvider();
      const addedSet = new Set((cur?.models || []).map((m) => m.modelId.toLowerCase()));
      for (const mid of fetchedModelIds) {
        if (q && !mid.toLowerCase().includes(q)) continue;
        const isAdded = addedSet.has(mid.toLowerCase());
        const chip = mk(doc, 'button', 'ag-cm-pick-chip', isAdded ? `✓ ${mid}` : `+ ${mid}`);
        chip.type = 'button';
        if (isAdded) chip.setAttribute('data-added', '1');
        chip.addEventListener('click', () => {
          if (!isAdded) void addModelIdsToCurrentProvider([mid]);
        });
        fetchGrid.appendChild(chip);
      }
    }

    function renderConfiguredModels() {
      configuredList.replaceChildren();
      const cur = getSelectedProvider();
      const models = cur?.models || [];
      if (models.length === 0) {
        configuredList.appendChild(mk(doc, 'div', 'ag-cm-set-desc', t.emptyModels));
        return;
      }
      for (const m of models) {
        const row = mk(doc, 'div', 'ag-cm-mrow');
        const aliasInp = mk(doc, 'input', 'ag-cm-inp');
        aliasInp.type = 'text';
        aliasInp.value = m.displayName || m.modelId;
        aliasInp.title = `Model ID: ${m.modelId}`;
        aliasInp.style.height = '26px';
        aliasInp.style.fontSize = '12px';
        const saveAlias = async () => {
          const nextName = aliasInp.value.trim();
          if (!nextName || nextName === m.displayName) return;
          const r = await getBridge()?.call('update-provider-model', { id: m.id, displayName: nextName });
          if (r?.ok) { currentState = r; getClient()?.applyState?.(r); }
        };
        aliasInp.addEventListener('blur', () => { void saveAlias(); });
        aliasInp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); aliasInp.blur(); } });

        const effSel = mk(doc, 'select', 'ag-cm-msel');
        for (const [val, txt] of [
          ['off', t.effOff],
          ['low', t.effLow],
          ['medium', t.effMed],
          ['high', t.effHigh],
          ['xhigh', t.effXhigh],
          ['max', 'Max'],
        ]) {
          const opt = mk(doc, 'option', '', txt);
          opt.value = val;
          if ((m.reasoningEffort || 'high') === val) opt.selected = true;
          effSel.appendChild(opt);
        }
        effSel.addEventListener('change', async () => {
          const r = await getBridge()?.call('update-provider-model', { id: m.id, reasoningEffort: effSel.value });
          if (r?.ok) { currentState = r; getClient()?.applyState?.(r); }
        });

        const togBtn = mk(doc, 'button', 'ag-cm-mtog', m.enabled !== false ? 'ON' : 'OFF');
        togBtn.type = 'button';
        togBtn.setAttribute('data-on', m.enabled !== false ? '1' : '0');
        togBtn.addEventListener('click', async () => {
          const r = await getBridge()?.call('update-provider-model', { id: m.id, enabled: m.enabled === false });
          if (r?.ok) {
            currentState = r;
            getClient()?.applyState?.(r);
            renderProviderSidebar();
            renderConfiguredModels();
          }
        });

        const rmBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-danger', '×');
        rmBtn.type = 'button';
        rmBtn.style.height = '24px';
        rmBtn.style.padding = '0 7px';
        rmBtn.addEventListener('click', async () => {
          const r = await getBridge()?.call('delete-provider-model', { id: m.id });
          if (r?.ok) {
            currentState = r;
            getClient()?.applyState?.(r);
            renderProviderSidebar();
            renderConfiguredModels();
            renderFetchedGrid();
          }
        });

        row.appendChild(aliasInp);
        row.appendChild(effSel);
        row.appendChild(togBtn);
        row.appendChild(rmBtn);
        configuredList.appendChild(row);
      }
    }

    function loadProviderIntoForm(prov) {
      clearApiKeyFlag = false;
      fetchedModelIds = [];
      fetchDrawer.hidden = true;
      setNotice('');
      if (!prov) {
        const def = presets[0];
        presetSel.value = def.id;
        provNameInp.value = '';
        protoSel.value = def.protocol;
        urlInp.value = def.defaultBaseUrl;
        keyInp.value = '';
        keyInp.placeholder = def.keylessAllowed ? t.apiKeyLocalPh : 'sk-...';
        maxTokInp.value = '32000';
        delProvBtn.hidden = true;
        renderConfiguredModels();
        return;
      }
      presetSel.value = prov.preset || 'custom';
      provNameInp.value = prov.name || '';
      protoSel.value = prov.protocol || 'openai-completions';
      urlInp.value = prov.baseUrl || '';
      keyInp.value = '';
      keyInp.placeholder = prov.hasApiKey
        ? fmt(t.apiKeyKeepPh, [prov.maskedApiKey || '••••'])
        : prov.keylessAllowed
        ? t.apiKeyLocalPh
        : 'sk-...';
      maxTokInp.value = String(prov.maxOutputTokens || 32000);
      delProvBtn.hidden = false;
      renderConfiguredModels();
    }

    function renderProviderSidebar() {
      listCol.replaceChildren();
      for (const p of providers()) {
        const item = mk(doc, 'button', 'ag-cm-m-item');
        item.type = 'button';
        if (p.id === selectedProvId) item.setAttribute('data-sel', 'true');
        const enCnt = (p.models || []).filter((m) => m.enabled !== false).length;
        item.appendChild(mk(doc, 'span', 'ag-cm-mname', p.name || p.preset));
        item.appendChild(mk(doc, 'span', 'ag-cm-m-cnt', `${enCnt}/${(p.models || []).length}`));
        item.addEventListener('click', () => {
          selectedProvId = p.id;
          renderProviderSidebar();
          loadProviderIntoForm(p);
        });
        listCol.appendChild(item);
      }
    }

    presetSel.addEventListener('change', () => {
      const p = presets.find((x) => x.id === presetSel.value);
      if (!p) return;
      protoSel.value = p.protocol;
      if (!selectedProvId) urlInp.value = p.defaultBaseUrl;
      keyInp.placeholder = p.keylessAllowed ? t.apiKeyLocalPh : 'sk-...';
    });

    clrKeyBtn.addEventListener('click', () => { clearApiKeyFlag = true; keyInp.value = ''; keyInp.placeholder = 'sk-...'; });
    addProvBtn.addEventListener('click', () => { selectedProvId = ''; renderProviderSidebar(); loadProviderIntoForm(null); });
    filterInp.addEventListener('input', renderFetchedGrid);

    addModBtn.addEventListener('click', () => {
      const raw = modInput.value.trim();
      if (!raw) return;
      modInput.value = '';
      const ids = raw.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
      if (ids.length > 0) void addModelIdsToCurrentProvider(ids);
    });
    modInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); addModBtn.click(); }
    });

    fetchBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      setNotice(t.fetching, false);
      const res = await bridge.call('fetch-models', { ...collectProviderDraft(), providerId: selectedProvId });
      if (res && res.ok && Array.isArray(res.models)) {
        fetchedModelIds = res.models;
        filterInp.value = '';
        renderFetchedGrid();
        setNotice(fmt(t.fetchOk, [res.models.length, res.latencyMs]), false);
      } else {
        setNotice(res?.error || 'Failed to fetch models', true);
      }
    });

    saveProvBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      const draft = collectProviderDraft();
      const pendingTyped = modInput.value.trim();
      if (pendingTyped) {
        const extra = pendingTyped.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
        draft.models = [...(draft.models || []), ...extra.map((id) => ({ modelId: id, enabled: true }))];
        modInput.value = '';
      }
      const res = await bridge.call('save-provider', draft);
      if (res && res.ok) {
        currentState = res;
        if (res.savedProvider?.id) selectedProvId = res.savedProvider.id;
        getClient()?.applyState?.(res);
        renderProviderSidebar();
        loadProviderIntoForm(getSelectedProvider());
        setNotice(t.savedOk, false);
      } else {
        setNotice(res?.error || 'Save failed', true);
      }
    });

    testBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      setNotice(t.testing, false);
      const res = await bridge.call('test-model', { ...collectProviderDraft(), providerId: selectedProvId, activeModelId: currentState.activeModelId });
      if (res && res.ok) setNotice(fmt(t.testOk, [res.latencyMs, `${res.modelId}: ${res.replyPreview}`]), false);
      else setNotice(res?.error || 'Connection failed', true);
    });

    delProvBtn.addEventListener('click', async () => {
      if (!selectedProvId) return;
      const res = await getBridge()?.call('delete-provider', { id: selectedProvId });
      if (res && res.ok) {
        currentState = res;
        selectedProvId = res.providers?.[0]?.id || '';
        getClient()?.applyState?.(res);
        renderProviderSidebar();
        loadProviderIntoForm(getSelectedProvider());
        setNotice(t.deletedOk, false);
      }
    });

    expBtn.addEventListener('click', async () => {
      const res = await getBridge()?.call('export-config', {});
      if (res?.ok && res.json) {
        try { await G.navigator?.clipboard?.writeText?.(res.json); } catch {}
        setNotice(t.exportOk, false);
      }
    });

    const applyImportJson = async (raw) => {
      if (!raw || !raw.trim()) return;
      const res = await getBridge()?.call('import-config', { json: raw.trim() });
      if (res?.ok) {
        currentState = res; selectedProvId = res.providers?.[0]?.id || '';
        getClient()?.applyState?.(res); renderProviderSidebar(); loadProviderIntoForm(getSelectedProvider());
        setNotice(fmt(t.importOk, [res.importedCount || 0]), false);
      } else setNotice(res?.error || 'Import failed', true);
    };
    impBtn.addEventListener('click', async () => {
      let raw = '';
      try { raw = (await G.navigator?.clipboard?.readText?.()) || ''; } catch {}
      if (raw.trim().startsWith('{') || raw.trim().startsWith('[')) return applyImportJson(raw);
      const fp = mk(doc, 'input', ''); fp.type = 'file'; fp.accept = '.json,application/json';
      fp.addEventListener('change', async () => { try { const f = fp.files?.[0]; if (f) await applyImportJson(await f.text()); } catch {} });
      fp.click?.();
    });

    body.appendChild(listCol);
    body.appendChild(formCol);
    modal.appendChild(hd);
    modal.appendChild(body);
    backdrop.appendChild(modal);
    doc.body.appendChild(backdrop);

    activeBackdrop = backdrop;
    activeModalSync = (next) => {
      currentState = next;
      if (!selectedProvId && next.providers?.[0]?.id) selectedProvId = next.providers[0].id;
      renderProviderSidebar();
      renderConfiguredModels();
    };

    renderProviderSidebar();
    loadProviderIntoForm(getSelectedProvider());
  }

  function mountInSettingsSection(secEl, opts = {}) {
    if (!secEl || !secEl.ownerDocument) return null;
    const doc = secEl.ownerDocument;
    ensureStyle(doc);
    if (opts.state && typeof opts.state === 'object') currentState = opts.state;
    let card = secEl.querySelector?.('[data-testid="prism-custom-models-settings-card"]');
    if (card) { activeCardBadgeUpdater?.(); return card; }

    const t = DICT[resolveLang(doc)] || DICT.en;
    card = mk(doc, 'div', 'ag-cm-set-card');
    card.setAttribute('data-testid', 'prism-custom-models-settings-card');

    const top = mk(doc, 'div', 'ag-cm-set-top');
    top.appendChild(mk(doc, 'div', 'ag-cm-set-title', t.cardTitle));
    const badge = mk(doc, 'span', 'ag-cm-set-desc', '');
    top.appendChild(badge);

    const desc = mk(doc, 'div', 'ag-cm-set-desc', t.cardDesc);
    const acts = mk(doc, 'div', 'ag-cm-set-actions');

    const mgrBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-pri', t.openMgr);
    mgrBtn.type = 'button';
    mgrBtn.addEventListener('click', () => openModal({ document: doc, state: currentState }));
    const chatBtn = mk(doc, 'button', 'ag-cm-btn', t.openChat);
    chatBtn.type = 'button';
    chatBtn.addEventListener('click', () => getClient()?.openDrawer?.(currentState.activeModelId));

    acts.appendChild(mgrBtn);
    acts.appendChild(chatBtn);
    card.appendChild(top);
    card.appendChild(desc);
    card.appendChild(acts);
    secEl.appendChild(card);

    activeCardBadgeUpdater = () => {
      const list = currentState.models || [];
      badge.textContent = fmt(t.countBadge, [list.filter((m) => m.enabled !== false).length, list.length]);
    };
    activeCardBadgeUpdater();
    return card;
  }

  const uiApi = {
    DICT,
    openModal,
    closeModal,
    mountInSettingsSection,
    onStateUpdated: (nextState) => {
      if (nextState && typeof nextState === 'object') {
        currentState = nextState;
        activeModalSync?.(nextState);
        activeCardBadgeUpdater?.();
      }
    },
    destroy: () => {
      closeModal();
      activeCardBadgeUpdater = null;
      try { G.document?.getElementById?.(STYLE_ID)?.remove?.(); } catch {}
      try { G.document?.querySelectorAll?.('[data-testid="prism-custom-models-settings-card"]')?.forEach?.((n) => n.remove()); } catch {}
    },
  };

  G.__agPrismCustomModelsSettingsUi = uiApi;
  G.__prismMountCustomModelsUi = mountInSettingsSection;
  if (typeof module === 'object' && module.exports) module.exports = uiApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
