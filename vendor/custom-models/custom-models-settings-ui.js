// Obsidian Prism — Channel 17 Custom Models Manager Modal & Settings Card UI (9-Locale, 0 innerHTML)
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
    'cardTitle|cardDesc|openMgr|openChat|countBadge|modalTitle|addNew|exportBtn|importBtn|closeBtn|providerLbl|protocolLbl|nameLbl|namePh|baseUrlLbl|apiKeyLbl|apiKeyKeepPh|apiKeyLocalPh|clearKey|modelIdLbl|fetchBtn|quickPick|tempLbl|maxTokLbl|sysPromptLbl|enabledLbl|saveBtn|testBtn|deleteBtn|fetching|fetchOk|testing|testOk|savedOk|deletedOk|exportOk|importPrompt|importOk'.split('|');

  const I18N_ROWS = {
    'zh-CN':
      '第三方模型接入 (Custom Models)|接入 OpenAI、Claude、DeepSeek、Gemini、Ollama 等第三方模型，在模型下拉框中展示并支持流式对话与主会话 MCP 协同调用。|管理第三方模型|打开直连对话舱|已启用 {0} / 共 {1} 个|第三方模型管理中心|+ 新增模型|导出配置|导入配置|关闭|服务商预设|接口协议|显示名称 (下拉框展示)|例如：DeepSeek-V3 / 本地 Qwen|接口地址 (Base URL)|接口密钥 (API Key)|已保存 {0}（留空保持不变）|本地端点可留空免密|清除密钥|模型 ID (Model ID)|拉取模型列表|从已拉取的 {0} 个模型中快选...|温度 (Temperature)|最大输出 Tokens|默认系统提示词 (可选)|在模型下拉框中启用展示|保存模型|测试连接|删除模型|正在拉取上游模型列表...|已拉取 {0} 个模型 ({1}ms)|正在发送连通性测试...|连通正常 · {0}ms · 回复: {1}|模型已保存并同步至下拉框|已删除模型|已复制脱敏 JSON 到剪贴板|粘贴导出的第三方模型 JSON 配置：|成功导入 {0} 个模型（请补充远程 API Key）',
    'zh-TW':
      '第三方模型接入 (Custom Models)|接入 OpenAI、Claude、DeepSeek、Gemini、Ollama 等第三方模型，於模型下拉選單展示並支援串流對話與主對話 MCP 協同呼叫。|管理第三方模型|開啟直連對話艙|已啟用 {0} / 共 {1} 個|第三方模型管理中心|+ 新增模型|匯出設定|匯入設定|關閉|服務商預設|介面協定|顯示名稱 (選單展示)|例如：DeepSeek-V3 / 本機 Qwen|介面位址 (Base URL)|介面金鑰 (API Key)|已儲存 {0}（留空維持不變）|本機端點可留空免密|清除金鑰|模型 ID (Model ID)|擷取模型清單|從已擷取的 {0} 個模型中快選...|溫度 (Temperature)|最大輸出 Tokens|預設系統提示詞 (選填)|在模型下拉選單中啟用展示|儲存模型|測試連線|刪除模型|正在擷取上游模型清單...|已擷取 {0} 個模型 ({1}ms)|正在傳送連通性測試...|連線正常 · {0}ms · 回覆: {1}|模型已儲存並同步至選單|已刪除模型|已複製脫敏 JSON 至剪貼簿|貼上匯出的第三方模型 JSON 設定：|成功匯入 {0} 個模型（請補充遠端 API Key）',
    en:
      'Custom Third-Party Models|Connect OpenAI, Claude, DeepSeek, Gemini, Ollama, and custom providers. Displayed in the model dropdown with streaming chat and MCP delegation.|Manage Models|Open Chat Drawer|{0} enabled / {1} total|Custom Models Manager|+ New Model|Export JSON|Import JSON|Close|Provider Preset|API Protocol|Display Name (in dropdown)|e.g. DeepSeek-V3 / Local Qwen|Base URL|API Key|Saved {0} (leave blank to keep)|Optional for localhost|Clear Key|Model ID|Fetch Models|Quick-select from {0} models...|Temperature|Max Output Tokens|System Prompt (optional)|Show in model dropdown|Save Model|Test Connection|Delete|Fetching upstream models...|Loaded {0} models ({1}ms)|Testing endpoint...|Connected · {0}ms · Reply: {1}|Model saved and synced to dropdown|Model deleted|Sanitized JSON copied to clipboard|Paste exported Custom Models JSON:|Imported {0} models (re-enter remote API keys)',
    ja:
      'サードパーティモデル接続 (Custom Models)|OpenAI、Claude、DeepSeek、Gemini、Ollama 等を接続し、モデルドロップダウンに表示してストリーミング対話と MCP 連携を行います。|モデル管理|チャットを開く|{0} 有効 / 計 {1}|カスタムモデル管理|+ 新規追加|エクスポート|インポート|閉じる|プロバイダプリセット|API プロトコル|表示名 (メニュー表示)|例: DeepSeek-V3 / ローカル Qwen|Base URL|API Key|保存済み {0}（空欄で維持）|ローカルは空欄可|キー消去|Model ID|モデル一覧取得|{0} 件のモデルから選択...|Temperature|最大出力トークン|システムプロンプト (任意)|ドロップダウンに表示する|モデルを保存|接続テスト|削除|モデル一覧を取得中...|{0} 件取得 ({1}ms)|接続テスト中...|接続正常 · {0}ms · 応答: {1}|保存してドロップダウンに反映しました|削除しました|サニタイズ済み JSON をコピーしました|エクスポートした JSON を貼り付け:|{0} 件インポートしました',
    ko:
      '서드파티 모델 연결 (Custom Models)|OpenAI, Claude, DeepSeek, Gemini, Ollama 등을 연결하여 모델 드롭다운에 표시하고 스트리밍 대화 및 MCP 위임을 지원합니다.|모델 관리|대화창 열기|{0} 활성 / 총 {1}|사용자 지정 모델 관리|+ 새 모델|JSON 내보내기|JSON 가져오기|닫기|공급자 프리셋|API 프로토콜|표시 이름 (드롭다운)|예: DeepSeek-V3 / 로컬 Qwen|Base URL|API Key|{0} 저장됨 (비우면 유지)|로컬 엔드포인트 생략 가능|키 지우기|Model ID|모델 목록 가져오기|{0}개 모델에서 빠른 선택...|Temperature|최대 출력 토큰|시스템 프롬프트 (선택)|모델 드롭다운에 표시|모델 저장|연결 테스트|삭제|모델 목록 가져오는 중...|{0}개 로드됨 ({1}ms)|연결 테스트 중...|연결 정상 · {0}ms · 응답: {1}|모델이 저장되어 드롭다운에 반영됨|모델 삭제됨|마스킹된 JSON 복사됨|내보낸 JSON 붙여넣기:|{0}개 모델 가져옴',
    es:
      'Modelos de terceros (Custom Models)|Conecta OpenAI, Claude, DeepSeek, Gemini, Ollama y más en el menú de modelos con chat en streaming y delegación MCP.|Gestionar modelos|Abrir chat|{0} activos / {1} total|Gestor de modelos personalizados|+ Nuevo modelo|Exportar|Importar|Cerrar|Proveedor|Protocolo API|Nombre visible|ej. DeepSeek-V3 / Local Qwen|Base URL|API Key|Guardada {0} (vacío mantiene)|Opcional en localhost|Borrar clave|Model ID|Obtener modelos|Seleccionar de {0} modelos...|Temperatura|Tokens máx.|Prompt de sistema (opcional)|Mostrar en el menú de modelos|Guardar modelo|Probar conexión|Eliminar|Obteniendo modelos...|{0} modelos ({1}ms)|Probando conexión...|Conectado · {0}ms · Respuesta: {1}|Modelo guardado y sincronizado|Modelo eliminado|JSON copiado al portapapeles|Pega el JSON exportado:|{0} modelos importados',
    fr:
      'Modèles tiers (Custom Models)|Connectez OpenAI, Claude, DeepSeek, Gemini, Ollama dans le menu des modèles avec chat streaming et délégation MCP.|Gérer les modèles|Ouvrir le chat|{0} actifs / {1} total|Gestionnaire de modèles tiers|+ Nouveau modèle|Exporter|Importer|Fermer|Fournisseur|Protocole API|Nom affiché|ex. DeepSeek-V3 / Qwen local|Base URL|API Key|Enregistrée {0} (vide garde)|Facultatif en local|Effacer clé|Model ID|Charger les modèles|Choisir parmi {0} modèles...|Température|Tokens max.|Prompt système (optionnel)|Afficher dans le menu des modèles|Enregistrer|Tester|Supprimer|Chargement des modèles...|{0} modèles ({1}ms)|Test en cours...|Connecté · {0}ms · Réponse : {1}|Modèle enregistré|Modèle supprimé|JSON copié dans le presse-papiers|Collez le JSON exporté :|{0} modèles importés',
    de:
      'Drittanbieter-Modelle (Custom Models)|Verbinde OpenAI, Claude, DeepSeek, Gemini, Ollama im Modell-Dropdown inklusive Streaming-Chat und MCP-Delegation.|Modelle verwalten|Chat öffnen|{0} aktiv / {1} gesamt|Custom-Modelle verwalten|+ Neues Modell|Exportieren|Importieren|Schließen|Anbieter-Preset|API-Protokoll|Anzeigename|z. B. DeepSeek-V3 / Lokal Qwen|Base URL|API Key|Gespeichert {0} (leer behält)|Lokal optional|Löschen|Model ID|Modelle abrufen|Aus {0} Modellen wählen...|Temperatur|Max. Tokens|System-Prompt (optional)|Im Modell-Dropdown anzeigen|Speichern|Verbindung testen|Löschen|Rufe Modelle ab...|{0} Modelle ({1}ms)|Teste Verbindung...|Verbunden · {0}ms · Antwort: {1}|Modell gespeichert|Modell gelöscht|JSON in Zwischenablage kopiert|Exportiertes JSON einfügen:|{0} Modelle importiert',
    tr:
      'Üçüncü Taraf Modeller (Custom Models)|OpenAI, Claude, DeepSeek, Gemini, Ollama sağlayıcılarını model menüsüne ekleyin; akışlı sohbet ve MCP yönlendirmesini kullanın.|Modelleri Yönet|Sohbeti Aç|{0} etkin / {1} toplam|Özel Model Yöneticisi|+ Yeni Model|Dışa Aktar|İçe Aktar|Kapat|Sağlayıcı Ön Ayarı|API Protokolü|Görünen Ad|örn. DeepSeek-V3 / Yerel Qwen|Base URL|API Anahtarı|Kaydedildi {0} (korumak için boş)|Yerel için isteğe bağlı|Anahtarı Sil|Model ID|Modelleri Getir|{0} modelden hızlı seç...|Sıcaklık|Maks. Token|Sistem İstemi (isteğe bağlı)|Model menüsünde göster|Kaydet|Bağlantıyı Test Et|Sil|Modeller alınıyor...|{0} model yüklendi ({1}ms)|Test ediliyor...|Bağlandı · {0}ms · Yanıt: {1}|Model kaydedildi|Model silindi|JSON panoya kopyalandı|Dışa aktarılan JSON verisini yapıştırın:|{0} model içe aktarıldı',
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
    { id: 'openai', name: 'OpenAI', protocol: 'openai-completions', defaultBaseUrl: 'https://api.openai.com/v1', defaultModelId: 'gpt-4.1', keylessAllowed: false },
    { id: 'anthropic', name: 'Anthropic Claude', protocol: 'anthropic-messages', defaultBaseUrl: 'https://api.anthropic.com/v1', defaultModelId: 'claude-sonnet-4-20250514', keylessAllowed: false },
    { id: 'deepseek', name: 'DeepSeek', protocol: 'openai-completions', defaultBaseUrl: 'https://api.deepseek.com/v1', defaultModelId: 'deepseek-chat', keylessAllowed: false },
    { id: 'google-gemini', name: 'Google Gemini API', protocol: 'google-gemini', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModelId: 'gemini-2.5-pro', keylessAllowed: false },
    { id: 'openrouter', name: 'OpenRouter', protocol: 'openai-completions', defaultBaseUrl: 'https://openrouter.ai/api/v1', defaultModelId: 'anthropic/claude-sonnet-4', keylessAllowed: false },
    { id: 'ollama', name: 'Ollama (Local)', protocol: 'ollama', defaultBaseUrl: 'http://127.0.0.1:11434', defaultModelId: 'qwen2.5-coder:7b', keylessAllowed: true },
    { id: 'lmstudio', name: 'LM Studio / vLLM (Local)', protocol: 'openai-completions', defaultBaseUrl: 'http://127.0.0.1:1234/v1', defaultModelId: 'local-model', keylessAllowed: true },
    { id: 'dashscope', name: 'Qwen (DashScope)', protocol: 'openai-completions', defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', defaultModelId: 'qwen-max', keylessAllowed: false },
    { id: 'siliconflow', name: 'SiliconFlow', protocol: 'openai-completions', defaultBaseUrl: 'https://api.siliconflow.cn/v1', defaultModelId: 'deepseek-ai/DeepSeek-V3', keylessAllowed: false },
    { id: 'zhipu', name: 'Zhipu GLM', protocol: 'openai-completions', defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4', defaultModelId: 'glm-4-plus', keylessAllowed: false },
    { id: 'mistral', name: 'Mistral AI', protocol: 'openai-completions', defaultBaseUrl: 'https://api.mistral.ai/v1', defaultModelId: 'codestral-latest', keylessAllowed: false },
    { id: 'custom', name: 'Custom OpenAI-Compatible', protocol: 'openai-completions', defaultBaseUrl: 'https://api.example.com/v1', defaultModelId: '', keylessAllowed: false },
  ];

  const UI_CSS = [
    '.ag-cm-set-card{margin-top:10px;padding:12px 14px;border-radius:10px;border:1px solid rgba(148,163,184,.22);background:rgba(148,163,184,.05);display:flex;flex-direction:column;gap:8px;}',
    'html[data-ag-cs-theme="light"] .ag-cm-set-card{background:#F8FAFC;border-color:rgba(15,23,42,.12);color:#0F172A;}',
    '.ag-cm-set-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}',
    '.ag-cm-set-title{font-size:13px;font-weight:600;}',
    '.ag-cm-set-desc{font-size:11.5px;color:var(--muted-foreground,#94A3B8);line-height:1.45;}',
    '.ag-cm-set-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
    '.ag-cm-btn{height:28px;padding:0 11px;border-radius:6px;border:1px solid rgba(148,163,184,.28);background:rgba(148,163,184,.1);color:inherit;font-size:12px;font-weight:500;cursor:pointer;}',
    '.ag-cm-btn:hover{border-color:var(--primary,#669DF6);}',
    '.ag-cm-btn-pri{background:var(--primary,#669DF6);color:#090D16;border-color:transparent;font-weight:600;}',
    '.ag-cm-btn-danger{color:#F87171;border-color:rgba(248,113,113,.35);}',
    '.ag-cm-backdrop{position:fixed;inset:0;z-index:2147483640;background:rgba(4,6,12,.62);display:flex;align-items:center;justify-content:center;padding:16px;}',
    '.ag-cm-modal{width:min(820px,96vw);max-height:88vh;display:flex;flex-direction:column;border-radius:12px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-2,#12151E);color:var(--foreground,#F2F2F5);box-shadow:0 24px 64px rgba(0,0,0,.55);overflow:hidden;}',
    'html[data-ag-cs-theme="light"] .ag-cm-modal{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.16);}',
    '.ag-cm-m-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:11px 15px;border-bottom:1px solid rgba(148,163,184,.18);}',
    '.ag-cm-m-body{display:grid;grid-template-columns:230px 1fr;min-height:420px;max-height:calc(88vh - 54px);overflow:hidden;}',
    '.ag-cm-m-list{border-right:1px solid rgba(148,163,184,.16);padding:10px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;}',
    '.ag-cm-m-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;border-radius:7px;border:1px solid transparent;background:transparent;color:inherit;font-size:12px;cursor:pointer;text-align:left;}',
    '.ag-cm-m-item:hover{background:rgba(148,163,184,.1);}',
    '.ag-cm-m-item[data-sel="true"]{background:rgba(102,157,246,.15);border-color:rgba(102,157,246,.35);font-weight:600;}',
    '.ag-cm-m-form{padding:14px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;}',
    '.ag-cm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;}',
    '.ag-cm-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;}',
    '.ag-cm-inp,.ag-cm-sel{height:30px;padding:0 9px;border-radius:6px;border:1px solid rgba(148,163,184,.28);background:rgba(0,0,0,.22);color:inherit;font-size:12px;outline:0;width:100%;box-sizing:border-box;}',
    'html[data-ag-cs-theme="light"] .ag-cm-inp,html[data-ag-cs-theme="light"] .ag-cm-sel{background:#FFFFFF;color:#0F172A;border-color:rgba(15,23,42,.18);}',
    '.ag-cm-inp:focus,.ag-cm-sel:focus{border-color:var(--primary,#669DF6);}',
    '.ag-cm-inline{display:flex;align-items:center;gap:6px;}',
    '.ag-cm-notice{font-size:11.5px;padding:6px 9px;border-radius:6px;background:rgba(148,163,184,.1);color:var(--foreground,#F2F2F5);}',
    'html[data-ag-cs-theme="light"] .ag-cm-notice{color:#0F172A;background:#F1F5F9;}',
    '.ag-cm-notice[data-err="1"]{color:#F87171;background:rgba(248,113,113,.12);}',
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
  let currentState = { activeModelId: '', models: [], presets: FALLBACK_PRESETS };
  let activeModalSync = null;
  let activeCardBadgeUpdater = null;

  function getBridge() {
    return G.__agPrismCustomModelsBridge || (typeof window !== 'undefined' ? window.__agPrismCustomModelsBridge : null);
  }

  function getClient() {
    return G.__agPrismCustomModels || (typeof window !== 'undefined' ? window.__agPrismCustomModels : null);
  }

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

    let selectedId = opts.editId || currentState.activeModelId || currentState.models?.[0]?.id || '';
    let clearApiKeyFlag = false;

    const backdrop = mk(doc, 'div', 'ag-cm-backdrop');
    backdrop.setAttribute('data-testid', 'prism-custom-models-modal');
    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) closeModal();
    });

    const modal = mk(doc, 'div', 'ag-cm-modal');
    const hd = mk(doc, 'div', 'ag-cm-m-hd');
    hd.appendChild(mk(doc, 'strong', '', t.modalTitle));

    const hdActs = mk(doc, 'div', 'ag-cm-inline');
    const addBtn = mk(doc, 'button', 'ag-cm-btn', t.addNew);
    addBtn.type = 'button';
    const expBtn = mk(doc, 'button', 'ag-cm-btn', t.exportBtn);
    expBtn.type = 'button';
    const impBtn = mk(doc, 'button', 'ag-cm-btn', t.importBtn);
    impBtn.type = 'button';
    const clsBtn = mk(doc, 'button', 'ag-cm-btn', t.closeBtn);
    clsBtn.type = 'button';
    clsBtn.addEventListener('click', closeModal);
    hdActs.appendChild(addBtn);
    hdActs.appendChild(expBtn);
    hdActs.appendChild(impBtn);
    hdActs.appendChild(clsBtn);
    hd.appendChild(hdActs);

    const body = mk(doc, 'div', 'ag-cm-m-body');
    const listCol = mk(doc, 'div', 'ag-cm-m-list');
    const formCol = mk(doc, 'div', 'ag-cm-m-form');

    const makeField = (labelTxt, controlEl) => {
      const f = mk(doc, 'label', 'ag-cm-field');
      f.appendChild(mk(doc, 'span', '', labelTxt));
      f.appendChild(controlEl);
      return f;
    };

    const provSel = mk(doc, 'select', 'ag-cm-sel');
    for (const p of presets) {
      const o = mk(doc, 'option', '', p.name);
      o.value = p.id;
      provSel.appendChild(o);
    }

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

    const nameInp = mk(doc, 'input', 'ag-cm-inp');
    nameInp.type = 'text';
    nameInp.placeholder = t.namePh;

    const urlInp = mk(doc, 'input', 'ag-cm-inp');
    urlInp.type = 'url';

    const keyRow = mk(doc, 'div', 'ag-cm-inline');
    const keyInp = mk(doc, 'input', 'ag-cm-inp');
    keyInp.type = 'password';
    keyInp.autocomplete = 'off';
    const clrKeyBtn = mk(doc, 'button', 'ag-cm-btn', t.clearKey);
    clrKeyBtn.type = 'button';
    keyRow.appendChild(keyInp);
    keyRow.appendChild(clrKeyBtn);

    const modelRow = mk(doc, 'div', 'ag-cm-inline');
    const modelInp = mk(doc, 'input', 'ag-cm-inp');
    modelInp.type = 'text';
    const fetchBtn = mk(doc, 'button', 'ag-cm-btn', t.fetchBtn);
    fetchBtn.type = 'button';
    modelRow.appendChild(modelInp);
    modelRow.appendChild(fetchBtn);

    const quickPickSel = mk(doc, 'select', 'ag-cm-sel');
    quickPickSel.hidden = true;
    quickPickSel.addEventListener('change', () => {
      if (quickPickSel.value) {
        modelInp.value = quickPickSel.value;
        if (!nameInp.value.trim()) nameInp.value = quickPickSel.value;
      }
    });

    const tempInp = mk(doc, 'input', 'ag-cm-inp');
    tempInp.type = 'number';
    tempInp.step = '0.1';
    tempInp.min = '0';
    tempInp.max = '2';

    const maxTokInp = mk(doc, 'input', 'ag-cm-inp');
    maxTokInp.type = 'number';
    maxTokInp.step = '256';
    maxTokInp.min = '128';

    const sysInp = mk(doc, 'input', 'ag-cm-inp');
    sysInp.type = 'text';

    const enWrap = mk(doc, 'label', 'ag-cm-inline');
    const enChk = mk(doc, 'input');
    enChk.type = 'checkbox';
    enWrap.appendChild(enChk);
    enWrap.appendChild(mk(doc, 'span', '', t.enabledLbl));

    const noticeEl = mk(doc, 'div', 'ag-cm-notice');
    noticeEl.hidden = true;

    const setNotice = (msg, isErr = false) => {
      noticeEl.textContent = String(msg || '');
      noticeEl.hidden = !msg;
      if (isErr) noticeEl.setAttribute('data-err', '1');
      else noticeEl.removeAttribute('data-err');
    };

    const actRow = mk(doc, 'div', 'ag-cm-inline');
    const saveBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-pri', t.saveBtn);
    saveBtn.type = 'button';
    saveBtn.setAttribute('data-testid', 'prism-cm-save-btn');
    const testBtn = mk(doc, 'button', 'ag-cm-btn', t.testBtn);
    testBtn.type = 'button';
    const delBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-danger', t.deleteBtn);
    delBtn.type = 'button';
    actRow.appendChild(saveBtn);
    actRow.appendChild(testBtn);
    actRow.appendChild(delBtn);

    const row1 = mk(doc, 'div', 'ag-cm-grid2');
    row1.appendChild(makeField(t.providerLbl, provSel));
    row1.appendChild(makeField(t.protocolLbl, protoSel));

    const row2 = mk(doc, 'div', 'ag-cm-grid2');
    row2.appendChild(makeField(t.nameLbl, nameInp));
    row2.appendChild(makeField(t.baseUrlLbl, urlInp));

    const modelFieldWrap = mk(doc, 'div', 'ag-cm-field');
    modelFieldWrap.appendChild(mk(doc, 'span', '', t.modelIdLbl));
    modelFieldWrap.appendChild(modelRow);
    modelFieldWrap.appendChild(quickPickSel);

    const row3 = mk(doc, 'div', 'ag-cm-grid2');
    row3.appendChild(makeField(t.tempLbl, tempInp));
    row3.appendChild(makeField(t.maxTokLbl, maxTokInp));

    formCol.appendChild(row1);
    formCol.appendChild(row2);
    formCol.appendChild(makeField(t.apiKeyLbl, keyRow));
    formCol.appendChild(modelFieldWrap);
    formCol.appendChild(row3);
    formCol.appendChild(makeField(t.sysPromptLbl, sysInp));
    formCol.appendChild(enWrap);
    formCol.appendChild(actRow);
    formCol.appendChild(noticeEl);

    function loadEntryIntoForm(entry) {
      clearApiKeyFlag = false;
      quickPickSel.hidden = true;
      setNotice('');
      if (!entry) {
        const def = presets[0];
        provSel.value = def.id;
        protoSel.value = def.protocol;
        nameInp.value = '';
        urlInp.value = def.defaultBaseUrl;
        keyInp.value = '';
        keyInp.placeholder = def.keylessAllowed ? t.apiKeyLocalPh : 'sk-...';
        modelInp.value = def.defaultModelId || '';
        tempInp.value = '0.7';
        maxTokInp.value = '8192';
        sysInp.value = '';
        enChk.checked = true;
        delBtn.hidden = true;
        return;
      }
      provSel.value = entry.provider || 'custom';
      protoSel.value = entry.protocol || 'openai-completions';
      nameInp.value = entry.displayName || '';
      urlInp.value = entry.baseUrl || '';
      keyInp.value = '';
      keyInp.placeholder = entry.hasApiKey
        ? fmt(t.apiKeyKeepPh, [entry.maskedApiKey || '••••'])
        : entry.keylessAllowed
        ? t.apiKeyLocalPh
        : 'sk-...';
      modelInp.value = entry.modelId || '';
      tempInp.value = String(entry.temperature ?? 0.7);
      maxTokInp.value = String(entry.maxOutputTokens ?? 8192);
      sysInp.value = entry.systemPrompt || '';
      enChk.checked = entry.enabled !== false;
      delBtn.hidden = false;
    }

    function renderModelList() {
      listCol.replaceChildren();
      const list = currentState.models || [];
      for (const m of list) {
        const item = mk(doc, 'button', 'ag-cm-m-item');
        item.type = 'button';
        if (m.id === selectedId) item.setAttribute('data-sel', 'true');
        item.appendChild(mk(doc, 'span', '', m.displayName));
        item.appendChild(mk(doc, 'span', '', m.enabled ? 'ON' : 'OFF'));
        item.addEventListener('click', () => {
          selectedId = m.id;
          renderModelList();
          loadEntryIntoForm(m);
        });
        listCol.appendChild(item);
      }
    }

    provSel.addEventListener('change', () => {
      const p = presets.find((x) => x.id === provSel.value);
      if (!p) return;
      protoSel.value = p.protocol;
      urlInp.value = p.defaultBaseUrl;
      if (!selectedId) modelInp.value = p.defaultModelId || '';
      keyInp.placeholder = p.keylessAllowed ? t.apiKeyLocalPh : 'sk-...';
    });

    clrKeyBtn.addEventListener('click', () => {
      clearApiKeyFlag = true;
      keyInp.value = '';
      keyInp.placeholder = 'sk-...';
    });

    addBtn.addEventListener('click', () => {
      selectedId = '';
      renderModelList();
      loadEntryIntoForm(null);
    });

    function collectFormPayload() {
      return {
        id: selectedId || '',
        provider: provSel.value,
        protocol: protoSel.value,
        displayName: nameInp.value.trim(),
        baseUrl: urlInp.value.trim(),
        apiKey: keyInp.value.trim(),
        clearApiKey: clearApiKeyFlag && !keyInp.value.trim(),
        modelId: modelInp.value.trim(),
        temperature: Number(tempInp.value || 0.7),
        maxOutputTokens: Number(maxTokInp.value || 8192),
        systemPrompt: sysInp.value,
        enabled: enChk.checked,
      };
    }

    fetchBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      setNotice(t.fetching, false);
      const res = await bridge.call('fetch-models', collectFormPayload());
      if (res && res.ok && Array.isArray(res.models)) {
        quickPickSel.replaceChildren();
        const ph = mk(doc, 'option', '', fmt(t.quickPick, [res.models.length]));
        ph.value = '';
        quickPickSel.appendChild(ph);
        for (const id of res.models) {
          const o = mk(doc, 'option', '', id);
          o.value = id;
          quickPickSel.appendChild(o);
        }
        quickPickSel.hidden = res.models.length === 0;
        setNotice(fmt(t.fetchOk, [res.models.length, res.latencyMs]), false);
      } else {
        setNotice(res?.error || 'Failed to fetch models', true);
      }
    });

    saveBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      const res = await bridge.call('save-model', collectFormPayload());
      if (res && res.ok) {
        currentState = res;
        if (res.savedModel?.id) selectedId = res.savedModel.id;
        getClient()?.applyState?.(res);
        renderModelList();
        const saved = (res.models || []).find((m) => m.id === selectedId);
        if (saved) loadEntryIntoForm(saved);
        setNotice(t.savedOk, false);
      } else {
        setNotice(res?.error || 'Save failed', true);
      }
    });

    testBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      setNotice(t.testing, false);
      const res = await bridge.call('test-model', collectFormPayload());
      if (res && res.ok) {
        setNotice(fmt(t.testOk, [res.latencyMs, res.replyPreview || 'OK']), false);
      } else {
        setNotice(res?.error || 'Connection test failed', true);
      }
    });

    delBtn.addEventListener('click', async () => {
      if (!selectedId) return;
      const bridge = getBridge();
      if (!bridge) return;
      const res = await bridge.call('delete-model', { id: selectedId });
      if (res && res.ok) {
        currentState = res;
        selectedId = res.models?.[0]?.id || '';
        getClient()?.applyState?.(res);
        renderModelList();
        loadEntryIntoForm((res.models || []).find((m) => m.id === selectedId) || null);
        setNotice(t.deletedOk, false);
      } else {
        setNotice(res?.error || 'Delete failed', true);
      }
    });

    expBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      const res = await bridge.call('export-config', {});
      if (res && res.ok && res.json) {
        try { await G.navigator?.clipboard?.writeText?.(res.json); } catch {}
        setNotice(t.exportOk, false);
      }
    });

    impBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge || typeof G.prompt !== 'function') return;
      const raw = G.prompt(t.importPrompt, '');
      if (!raw || !raw.trim()) return;
      const res = await bridge.call('import-config', { json: raw.trim() });
      if (res && res.ok) {
        currentState = res;
        selectedId = res.models?.[0]?.id || '';
        getClient()?.applyState?.(res);
        renderModelList();
        loadEntryIntoForm((res.models || []).find((m) => m.id === selectedId) || null);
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
      renderModelList();
    };

    renderModelList();
    const initialEntry = (currentState.models || []).find((m) => m.id === selectedId) || null;
    loadEntryIntoForm(initialEntry);
  }

  function mountInSettingsSection(secEl, opts = {}) {
    if (!secEl || !secEl.ownerDocument) return null;
    const doc = secEl.ownerDocument;
    ensureStyle(doc);
    if (opts.state && typeof opts.state === 'object') currentState = opts.state;

    let card = secEl.querySelector?.('[data-testid="prism-custom-models-settings-card"]');
    if (card) {
      activeCardBadgeUpdater?.();
      return card;
    }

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
      const enCount = list.filter((m) => m.enabled !== false).length;
      badge.textContent = fmt(t.countBadge, [enCount, list.length]);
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
