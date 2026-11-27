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
      '第三方模型与副驾驶|同地址多模型 · 五档思考调节 · 复用 AGY 提示词、Skills 与本地工具|管理服务商与模型|打开副驾驶|已启用 {0}/{1} 模型|服务商与多模型管理|+ 新增服务商|导出|导入|关闭|服务商预设|分组名称|如 yinyue.cloud|接口协议|最大输出 Tokens|接口地址 (Base URL)|接口密钥 (API Key · 同地址共享)|已保存 {0}（留空不变）|本地免密|清除密钥|保存接口配置|测试连通|删除服务商|该接口下的模型列表 (同 Base URL 可添加多个)|输入模型 ID（逗号分隔可批量添加，如 claude-opus-5.5, gpt-6.2）|+ 添加模型|从接口拉取列表|搜索 {0} 个拉取模型（点击即加入）...|暂无模型，请在上方输入或点击「从接口拉取列表」批量添加。|思考: 关|思考: 低|思考: 中|思考: 高|思考: 极高|正在拉取模型列表...|已拉取 {0} 个模型 ({1}ms)，点击下方条目即可添加|正在测试连通性...|连通正常 · {0}ms · {1}|服务商已保存|已删除服务商|已添加 {0} 个模型|已复制脱敏 JSON|粘贴导出的 JSON：|已导入 {0} 个模型',
    'zh-TW':
      '第三方模型與副駕駛|同位址多模型 · 五檔思考調節 · 複用 AGY 提示詞、Skills 與本機工具|管理服務商與模型|開啟副駕駛|已啟用 {0}/{1} 模型|服務商與多模型管理|+ 新增服務商|匯出|匯入|關閉|服務商預設|分組名稱|如 yinyue.cloud|介面協定|最大輸出 Tokens|介面位址 (Base URL)|介面金鑰 (API Key · 同位址共用)|已儲存 {0}（留空不變）|本機免密|清除金鑰|儲存介面設定|測試連通|刪除服務商|此介面下的模型清單 (同 Base URL 可新增多個)|輸入模型 ID（逗號分隔可批次新增，如 claude-opus-5.5, gpt-6.2）|+ 新增模型|從介面擷取清單|搜尋 {0} 個擷取模型（點擊即加入）...|尚無模型，請於上方輸入或點擊「從介面擷取清單」批次加入。|思考: 關|思考: 低|思考: 中|思考: 高|思考: 極高|正在擷取模型清單...|已擷取 {0} 個模型 ({1}ms)，點擊下方即可加入|正在測試連通性...|連線正常 · {0}ms · {1}|服務商已儲存|已刪除服務商|已新增 {0} 個模型|已複製脫敏 JSON|貼上匯出的 JSON：|已匯入 {0} 個模型',
    en:
      'Custom Models & Copilot|Multi-model per Base URL, 5-level Thinking Effort, and Antigravity Skills & tools.|Manage Providers|Open Copilot|{0}/{1} enabled|Providers & Multi-Model Manager|+ New Provider|Export|Import|Close|Preset|Label|e.g. yinyue.cloud|Protocol|Max Tokens|Base URL|API Key (shared)|Saved {0} (blank keeps)|Local optional|Clear Key|Save Endpoint|Test|Delete Provider|Models under this Base URL|Model IDs (comma-separated, e.g. claude-opus-5.5, gpt-6.2)|+ Add|Fetch Models|Filter {0} models (click to add)...|No models yet. Enter IDs above or click Fetch Models.|Think: Off|Think: Low|Think: Med|Think: High|Think: Max|Fetching models...|Fetched {0} models ({1}ms) — click to add|Testing...|OK · {0}ms · {1}|Provider saved|Provider deleted|Added {0} model(s)|JSON copied|Paste JSON:|Imported {0} models',
    ja:
      'カスタムモデル & Copilot|同一 Base URL に複数モデル登録・思考強度5段階・AGY Skills 連携|プロバイダ管理|開く|{0}/{1} 有効|プロバイダ & モデル管理|+ 新規追加|出力|読込|閉じる|プリセット|表示名|例: yinyue.cloud|プロトコル|最大トークン|Base URL|API Key (共有)|保存済 {0}（空欄維持）|ローカル任意|消去|保存|テスト|削除|この URL のモデル一覧|モデル ID (カンマ区切り)|+ 追加|一覧取得|{0} 件を検索 (クリック追加)...|モデル未登録です。|思考: オフ|思考: 低|思考: 中|思考: 高|思考: 最大|取得中...|{0} 件取得 ({1}ms)|テスト中...|正常 · {0}ms · {1}|保存完了|削除完了|{0} 件追加|コピー完了|JSON 貼付:|{0} 件読込',
    ko:
      '서드파티 모델 & 코파일럿|동일 Base URL 다중 모델 · 사고 강도 5단계 · AGY Skills 및 도구 연동|공급자 관리|열기|{0}/{1} 활성|공급자 및 모델 관리|+ 새 공급자|내보내기|가져오기|닫기|프리셋|그룹 이름|예: yinyue.cloud|프로토콜|최대 토큰|Base URL|API Key (공유)|{0} 저장됨 (비우면 유지)|로컬 생략 가능|지우기|저장|테스트|삭제|이 Base URL의 모델 목록|모델 ID (쉼표 구분)|+ 추가|목록 가져오기|{0}개 검색 (클릭 추가)...|등록된 모델이 없습니다.|사고: 끔|사고: 낮음|사고: 중간|사고: 높음|사고: 최대|가져오는 중...|{0}개 로드 ({1}ms)|테스트 중...|정상 · {0}ms · {1}|저장됨|삭제됨|{0}개 추가됨|복사됨|JSON 붙여넣기:|{0}개 가져옴',
    es:
      'Modelos y Copilot|Múltiples modelos por Base URL, nivel de razonamiento y Skills de Antigravity.|Gestionar|Abrir|{0}/{1} activos|Gestor de proveedores|+ Proveedor|Exportar|Importar|Cerrar|Preajuste|Nombre|ej. yinyue.cloud|Protocolo|Tokens máx.|Base URL|API Key (compartida)|Guardada {0}|Opcional local|Borrar|Guardar|Probar|Eliminar|Modelos en esta Base URL|IDs de modelo (separados por comas)|+ Añadir|Obtener|Filtrar {0} modelos...|Sin modelos aún.|Razón: Off|Razón: Baja|Razón: Media|Razón: Alta|Razón: Máx|Obteniendo...|{0} modelos ({1}ms)|Probando...|OK · {0}ms · {1}|Guardado|Eliminado|{0} añadidos|Copiado|Pegar JSON:|{0} importados',
    fr:
      'Modèles et Copilot|Multi-modèles par Base URL, niveau de réflexion et Skills Antigravity.|Gérer|Ouvrir|{0}/{1} actifs|Gestionnaire multi-modèles|+ Fournisseur|Exporter|Importer|Fermer|Préréglage|Nom|ex. yinyue.cloud|Protocole|Tokens max.|Base URL|API Key (partagée)|Enregistrée {0}|Optionnel local|Effacer|Enregistrer|Tester|Supprimer|Modèles sous cette Base URL|IDs de modèles (virgules)|+ Ajouter|Charger|Filtrer {0} modèles...|Aucun modèle.|Réflexion: Off|Réflexion: Bas|Réflexion: Moy|Réflexion: Haut|Réflexion: Max|Chargement...|{0} modèles ({1}ms)|Test...|OK · {0}ms · {1}|Enregistré|Supprimé|{0} ajouté(s)|Copié|Coller JSON :|{0} importés',
    de:
      'Modelle & Copilot|Mehrere Modelle pro Base URL, 5 Denkstufen & Antigravity Skills.|Verwalten|Öffnen|{0}/{1} aktiv|Multi-Modell-Manager|+ Anbieter|Export|Import|Schließen|Preset|Name|z. B. yinyue.cloud|Protokoll|Max. Tokens|Base URL|API Key (geteilt)|Gespeichert {0}|Lokal optional|Löschen|Speichern|Testen|Löschen|Modelle unter dieser Base URL|Modell-IDs (kommagetrennt)|+ Hinzufügen|Abrufen|{0} Modelle filtern...|Keine Modelle.|Denken: Aus|Denken: Niedrig|Denken: Mittel|Denken: Hoch|Denken: Max|Lade...|{0} Modelle ({1}ms)|Teste...|OK · {0}ms · {1}|Gespeichert|Gelöscht|{0} hinzugefügt|Kopiert|JSON einfügen:|{0} importiert',
    tr:
      'Modeller ve Copilot|Tek Base URL altında çoklu model, 5 düşünme seviyesi ve Antigravity Skills.|Yönet|Aç|{0}/{1} etkin|Çoklu Model Yöneticisi|+ Sağlayıcı|Dışa Aktar|İçe Aktar|Kapat|Ön Ayar|Ad|örn. yinyue.cloud|Protokol|Maks. Token|Base URL|API Anahtarı (ortak)|Kaydedildi {0}|Yerelde isteğe bağlı|Sil|Kaydet|Test|Sil|Bu Base URL Altındaki Modeller|Model ID (virgülle)|+ Ekle|Getir|{0} modeli filtrele...|Henüz model yok.|Düşünme: Kapalı|Düşünme: Düşük|Düşünme: Orta|Düşünme: Yüksek|Düşünme: Maks|Alınıyor...|{0} model ({1}ms)|Test...|OK · {0}ms · {1}|Kaydedildi|Silindi|{0} eklendi|Kopyalandı|JSON yapıştır:|{0} aktarıldı',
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
    { id: 'openai', name: 'OpenAI / Compatible Relay', protocol: 'openai-completions', defaultBaseUrl: 'https://api.openai.com/v1', keylessAllowed: false },
    { id: 'anthropic', name: 'Anthropic Claude', protocol: 'anthropic-messages', defaultBaseUrl: 'https://api.anthropic.com/v1', keylessAllowed: false },
    { id: 'deepseek', name: 'DeepSeek', protocol: 'openai-completions', defaultBaseUrl: 'https://api.deepseek.com/v1', keylessAllowed: false },
    { id: 'google-gemini', name: 'Google Gemini API', protocol: 'google-gemini', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta', keylessAllowed: false },
    { id: 'openrouter', name: 'OpenRouter', protocol: 'openai-completions', defaultBaseUrl: 'https://openrouter.ai/api/v1', keylessAllowed: false },
    { id: 'ollama', name: 'Ollama (Local)', protocol: 'ollama', defaultBaseUrl: 'http://127.0.0.1:11434', keylessAllowed: true },
    { id: 'lmstudio', name: 'LM Studio / vLLM (Local)', protocol: 'openai-completions', defaultBaseUrl: 'http://127.0.0.1:1234/v1', keylessAllowed: true },
    { id: 'dashscope', name: 'Qwen (DashScope)', protocol: 'openai-completions', defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', keylessAllowed: false },
    { id: 'siliconflow', name: 'SiliconFlow', protocol: 'openai-completions', defaultBaseUrl: 'https://api.siliconflow.cn/v1', keylessAllowed: false },
    { id: 'zhipu', name: 'Zhipu GLM', protocol: 'openai-completions', defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4', keylessAllowed: false },
    { id: 'mistral', name: 'Mistral AI', protocol: 'openai-completions', defaultBaseUrl: 'https://api.mistral.ai/v1', keylessAllowed: false },
    { id: 'custom', name: 'Custom Relay / Gateway', protocol: 'openai-completions', defaultBaseUrl: 'https://api.example.com/v1', keylessAllowed: false },
  ];

  const UI_CSS = [
    '.ag-cm-set-card{margin-top:10px;padding:12px 14px;border-radius:10px;border:1px solid rgba(148,163,184,.22);background:rgba(148,163,184,.05);display:flex;flex-direction:column;gap:8px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-set-card{background:#F8FAFC;border-color:rgba(15,23,42,.12);color:#0F172A;}',
    '.ag-cm-set-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}',
    '.ag-cm-set-title{font-size:13px;font-weight:600;}',
    '.ag-cm-set-desc{font-size:11.5px;color:var(--muted-foreground,#94A3B8);line-height:1.45;}',
    '.ag-cm-set-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
    '.ag-cm-btn{height:30px;padding:0 12px;border-radius:7px;border:1px solid rgba(148,163,184,.28);background:rgba(148,163,184,.09);color:inherit;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:4px;}',
    '.ag-cm-btn:hover{border-color:var(--primary,#669DF6);}',
    '.ag-cm-btn-pri{background:var(--primary,#669DF6);color:#090D16;border-color:transparent;font-weight:600;}',
    'html[data-ag-cs-theme="light"] .ag-cm-btn-pri{background:#2563EB;color:#FFFFFF;}',
    '.ag-cm-btn-danger{color:#EF4444;border-color:rgba(239,68,68,.35);background:transparent;}',
    '.ag-cm-backdrop{position:fixed;inset:0;z-index:2147483640;background:rgba(4,6,12,.62);display:flex;align-items:center;justify-content:center;padding:16px;}',
    '.ag-cm-modal{width:min(880px,96vw);max-height:88vh;display:flex;flex-direction:column;border-radius:14px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-2,#12151E);color:var(--foreground,#F2F2F5);box-shadow:0 24px 64px rgba(0,0,0,.55);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-modal{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.14);}',
    '.ag-cm-m-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;border-bottom:1px solid rgba(148,163,184,.16);}',
    '.ag-cm-m-body{display:grid;grid-template-columns:220px 1fr;min-height:460px;max-height:calc(88vh - 56px);overflow:hidden;}',
    '.ag-cm-m-list{border-right:1px solid rgba(148,163,184,.16);padding:10px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;background:rgba(148,163,184,.03);}',
    '.ag-cm-m-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 10px;border-radius:8px;border:1px solid transparent;background:transparent;color:inherit;font-size:12.5px;cursor:pointer;text-align:left;}',
    '.ag-cm-m-item:hover{background:rgba(148,163,184,.1);}',
    '.ag-cm-m-item[data-sel="true"]{background:rgba(102,157,246,.15);border-color:rgba(102,157,246,.36);font-weight:600;}',
    '.ag-cm-m-cnt{font-size:10.5px;padding:1px 6px;border-radius:999px;background:rgba(148,163,184,.16);color:var(--muted-foreground,#94A3B8);flex:0 0 auto;}',
    '.ag-cm-m-form{padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;}',
    '.ag-cm-box{padding:12px 14px;border-radius:10px;border:1px solid rgba(148,163,184,.18);background:rgba(148,163,184,.04);display:flex;flex-direction:column;gap:10px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-box{background:#F8FAFC;border-color:rgba(15,23,42,.1);}',
    '.ag-cm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;}',
    '.ag-cm-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:500;}',
    '.ag-cm-inp,.ag-cm-sel{height:32px;padding:0 10px;border-radius:7px;border:1px solid rgba(148,163,184,.28);background:rgba(0,0,0,.22);color:inherit;font-size:12.5px;outline:0;width:100%;min-width:0;box-sizing:border-box;}',
    'html[data-ag-cs-theme="light"] .ag-cm-inp,html[data-ag-cs-theme="light"] .ag-cm-sel{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.18);}',
    '.ag-cm-inp:focus,.ag-cm-sel:focus{border-color:var(--primary,#669DF6);}',
    '.ag-cm-inline{display:flex;align-items:center;gap:8px;}',
    '.ag-cm-inline > .ag-cm-inp{flex:1 1 auto;}',
    '.ag-cm-fetch-drawer{display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:8px;border:1px dashed rgba(102,157,246,.35);background:rgba(102,157,246,.05);}',
    '.ag-cm-fetch-grid{display:flex;flex-wrap:wrap;gap:5px;max-height:135px;overflow-y:auto;}',
    '.ag-cm-pick-chip{height:25px;padding:0 8px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:transparent;color:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap;}',
    '.ag-cm-pick-chip:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.12);}',
    '.ag-cm-pick-chip[data-added="1"]{opacity:.55;border-style:dashed;}',
    '.ag-cm-mlist{display:flex;flex-direction:column;gap:6px;}',
    '.ag-cm-mrow{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.16);background:rgba(0,0,0,.14);}',
    'html[data-ag-cs-theme="light"] .ag-cm-mrow{background:#FFFFFF;border-color:rgba(15,23,42,.1);}',
    '.ag-cm-mname{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:500;}',
    '.ag-cm-msel{width:108px;height:26px;padding:0 6px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:transparent;color:inherit;font-size:11px;flex:0 0 auto;}',
    '.ag-cm-mtog{height:24px;padding:0 8px;border-radius:999px;border:1px solid rgba(148,163,184,.26);background:transparent;color:var(--muted-foreground,#94A3B8);font-size:10.5px;font-weight:600;cursor:pointer;flex:0 0 auto;}',
    '.ag-cm-mtog[data-on="1"]{border-color:rgba(34,197,94,.45);background:rgba(34,197,94,.14);color:#22C55E;}',
    'html[data-ag-cs-theme="light"] .ag-cm-mtog[data-on="1"]{color:#15803D;}',
    '.ag-cm-notice{font-size:11.5px;padding:7px 10px;border-radius:7px;background:rgba(148,163,184,.1);color:var(--foreground,#F2F2F5);}',
    'html[data-ag-cs-theme="light"] .ag-cm-notice{color:#0F172A;background:#F1F5F9;}',
    '.ag-cm-notice[data-err="1"]{color:#EF4444;background:rgba(239,68,68,.12);}',
  ].join('\n');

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
    modBox.appendChild(mk(doc, 'strong', 'ag-cm-field', t.modelsSecTitle));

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
    const filterInp = mk(doc, 'input', 'ag-cm-inp');
    filterInp.type = 'text';
    const fetchGrid = mk(doc, 'div', 'ag-cm-fetch-grid');
    fetchDrawer.appendChild(filterInp);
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
        const label = m.displayName && m.displayName !== m.modelId ? `${m.displayName} (${m.modelId})` : m.modelId;
        const nameSpan = mk(doc, 'span', 'ag-cm-mname', label);
        nameSpan.title = label;

        const effSel = mk(doc, 'select', 'ag-cm-msel');
        for (const [val, txt] of [
          ['off', t.effOff],
          ['low', t.effLow],
          ['medium', t.effMed],
          ['high', t.effHigh],
          ['xhigh', t.effXhigh],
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

        row.appendChild(nameSpan);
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
      const res = await bridge.call('test-model', { ...collectProviderDraft(), providerId: selectedProvId });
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

    impBtn.addEventListener('click', async () => {
      if (typeof G.prompt !== 'function') return;
      const raw = G.prompt(t.importPrompt, '');
      if (!raw || !raw.trim()) return;
      const res = await getBridge()?.call('import-config', { json: raw.trim() });
      if (res?.ok) {
        currentState = res;
        selectedProvId = res.providers?.[0]?.id || '';
        getClient()?.applyState?.(res);
        renderProviderSidebar();
        loadProviderIntoForm(getSelectedProvider());
        setNotice(fmt(t.importOk, [res.importedCount || 0]), false);
      } else {
        setNotice(res?.error || 'Import failed', true);
      }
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
