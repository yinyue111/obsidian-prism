// Channel 17 On-Demand Provider-Centric Multi-Model Manager Modal (0 innerHTML, Lazy-Loaded via CDP)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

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

  const MODAL_CSS = [
    '.ag-cm-backdrop{position:fixed;inset:0;z-index:2147483640;background:rgba(4,6,12,.62);display:flex;align-items:center;justify-content:center;padding:16px}.ag-cm-modal{width:min(880px,96vw);max-height:88vh;display:flex;flex-direction:column;border-radius:14px;border:1px solid rgba(148,163,184,.26);background:var(--ag-cs-tonal-2,#12151E);color:var(--foreground,#F2F2F5);box-shadow:0 24px 64px rgba(0,0,0,.55);overflow:hidden}html[data-ag-cs-theme="light"] .ag-cm-modal{background:#FFF;color:#0F172A;border-color:rgba(15,23,42,.14)}.ag-cm-m-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;border-bottom:1px solid rgba(148,163,184,.16)}',
    '.ag-cm-m-body{display:grid;grid-template-columns:220px 1fr;min-height:460px;max-height:calc(88vh - 56px);overflow:hidden}@media(max-width:680px){.ag-cm-m-body{grid-template-columns:1fr}.ag-cm-m-list{max-height:120px;border-right:0!important;border-bottom:1px solid rgba(148,163,184,.16);flex-direction:row!important;flex-wrap:wrap}.ag-cm-grid2{grid-template-columns:1fr!important}}.ag-cm-m-list{border-right:1px solid rgba(148,163,184,.16);padding:10px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;background:rgba(148,163,184,.03)}.ag-cm-m-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 10px;border-radius:8px;border:1px solid transparent;background:transparent;color:inherit;font-size:12.5px;cursor:pointer;text-align:left}.ag-cm-m-item:hover{background:rgba(148,163,184,.1)}.ag-cm-m-item[data-sel="true"]{background:rgba(102,157,246,.15);border-color:rgba(102,157,246,.36);font-weight:600}.ag-cm-m-cnt{font-size:10.5px;padding:1px 6px;border-radius:999px;background:rgba(148,163,184,.16);color:var(--muted-foreground,#94A3B8);flex:0 0 auto}',
    '.ag-cm-m-form{padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px}.ag-cm-box{padding:12px 14px;border-radius:10px;border:1px solid rgba(148,163,184,.18);background:rgba(148,163,184,.04);display:flex;flex-direction:column;gap:10px}html[data-ag-cs-theme="light"] .ag-cm-box{background:#F8FAFC;border-color:rgba(15,23,42,.1)}.ag-cm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ag-cm-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:500}.ag-cm-inp,.ag-cm-sel{height:32px;padding:0 10px;border-radius:7px;border:1px solid rgba(148,163,184,.28);background:rgba(0,0,0,.22);color:inherit;font-size:12.5px;outline:0;width:100%;min-width:0;box-sizing:border-box}html[data-ag-cs-theme="light"] .ag-cm-inp,html[data-ag-cs-theme="light"] .ag-cm-sel{background:#FFF;color:#0F172A;border-color:rgba(15,23,42,.18)}.ag-cm-inp:focus,.ag-cm-sel:focus{border-color:var(--primary,#669DF6)}',
    '.ag-cm-inline{display:flex;align-items:center;gap:8px}.ag-cm-inline>.ag-cm-inp{flex:1 1 auto}.ag-cm-fetch-drawer{display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:8px;border:1px dashed rgba(102,157,246,.35);background:rgba(102,157,246,.05)}.ag-cm-fetch-grid{display:flex;flex-wrap:wrap;gap:5px;max-height:135px;overflow-y:auto}.ag-cm-pick-chip{height:25px;padding:0 8px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:transparent;color:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap}.ag-cm-pick-chip:hover{border-color:var(--primary,#669DF6);background:rgba(102,157,246,.12)}.ag-cm-pick-chip[data-added="1"]{opacity:.55;border-style:dashed}.ag-cm-mlist{display:flex;flex-direction:column;gap:6px}',
    '.ag-cm-mrow{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.16);background:rgba(0,0,0,.14)}html[data-ag-cs-theme="light"] .ag-cm-mrow{background:#FFF;border-color:rgba(15,23,42,.1)}.ag-cm-mname{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:500}.ag-cm-msel{width:108px;height:26px;padding:0 6px;border-radius:6px;border:1px solid rgba(148,163,184,.26);background:transparent;color:inherit;font-size:11px;flex:0 0 auto}.ag-cm-mtog{height:24px;padding:0 8px;border-radius:999px;border:1px solid rgba(148,163,184,.26);background:transparent;color:var(--muted-foreground,#94A3B8);font-size:10.5px;font-weight:600;cursor:pointer;flex:0 0 auto}.ag-cm-mtog[data-on="1"]{border-color:rgba(34,197,94,.45);background:rgba(34,197,94,.14);color:#22C55E}html[data-ag-cs-theme="light"] .ag-cm-mtog[data-on="1"]{color:#15803D}.ag-cm-notice{font-size:11.5px;padding:7px 10px;border-radius:7px;background:rgba(148,163,184,.1);color:var(--foreground,#F2F2F5)}html[data-ag-cs-theme="light"] .ag-cm-notice{color:#0F172A;background:#F1F5F9}.ag-cm-notice[data-err="1"]{color:#EF4444;background:rgba(239,68,68,.12)}',
  ].join('');

  let activeBackdrop = null, activeEscOff = null, activeModalSync = null;

  function closeModal() {
    try { activeEscOff?.(); } catch {}
    activeEscOff = null;
    if (activeBackdrop) {
      activeBackdrop.remove();
      activeBackdrop = null;
      activeModalSync = null;
    }
  }

  function openModalImpl(opts = {}, env = {}) {
    const { DICT, resolveLang, fmt, mk, ap, ensureStyle, getBridge, getClient, getState, setState } = env;
    const doc = opts.document || G.document;
    if (!doc || !doc.body) return;
    ensureStyle(doc, MODAL_CSS);
    if (opts.state && typeof opts.state === 'object') setState(opts.state);
    closeModal();
    const onEsc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault?.(); ev.stopPropagation?.(); closeModal(); } };
    doc.addEventListener?.('keydown', onEsc, true);
    activeEscOff = () => doc.removeEventListener?.('keydown', onEsc, true);

    const t = DICT[resolveLang(doc)] || DICT.en;
    const stNow = () => getState() || {};
    const presets = Array.isArray(stNow().presets) && stNow().presets.length > 0 ? stNow().presets : FALLBACK_PRESETS;
    const providers = () => Array.isArray(stNow().providers) ? stNow().providers : [];

    let selectedProvId = '';
    if (opts.editId) {
      const hit = providers().find((p) => p.id === opts.editId || (p.models || []).some((m) => m.id === opts.editId));
      if (hit) selectedProvId = hit.id;
    }
    if (!selectedProvId && providers().length > 0) selectedProvId = providers()[0].id;

    let clearApiKeyFlag = false, isNewDraft = !selectedProvId, fetchedModelIds = [];

    const backdrop = mk(doc, 'div', 'ag-cm-backdrop');
    backdrop.setAttribute('data-testid', 'prism-custom-models-modal');
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) closeModal(); });

    const modal = mk(doc, 'div', 'ag-cm-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    const hd = mk(doc, 'div', 'ag-cm-m-hd');
    hd.appendChild(mk(doc, 'strong', '', t.modalTitle));

    const hdActs = mk(doc, 'div', 'ag-cm-inline');
    const addProvBtn = mk(doc, 'button', 'ag-cm-btn', t.addProvider), expBtn = mk(doc, 'button', 'ag-cm-btn', t.exportBtn), impBtn = mk(doc, 'button', 'ag-cm-btn', t.importBtn), clsBtn = mk(doc, 'button', 'ag-cm-btn', t.closeBtn);
    addProvBtn.type = expBtn.type = impBtn.type = clsBtn.type = 'button';
    clsBtn.addEventListener('click', closeModal);
    ap(hd, ap(hdActs, addProvBtn, expBtn, impBtn, clsBtn));

    const body = mk(doc, 'div', 'ag-cm-m-body'), listCol = mk(doc, 'div', 'ag-cm-m-list'), formCol = mk(doc, 'div', 'ag-cm-m-form');
    const makeField = (lbl, el) => ap(mk(doc, 'label', 'ag-cm-field'), mk(doc, 'span', '', lbl), el);

    const epBox = mk(doc, 'div', 'ag-cm-box'), presetSel = mk(doc, 'select', 'ag-cm-sel');
    for (const p of presets) { const o = mk(doc, 'option', '', p.name); o.value = p.id; presetSel.appendChild(o); }
    const provNameInp = mk(doc, 'input', 'ag-cm-inp'); provNameInp.type = 'text'; provNameInp.placeholder = t.provNamePh;

    const protoSel = mk(doc, 'select', 'ag-cm-sel');
    for (const [val, label] of [
      ['openai-completions', 'OpenAI Chat Completions (/v1/chat/completions)'],
      ['openai-responses', 'OpenAI Responses API (/v1/responses · Codex)'],
      ['anthropic-messages', 'Anthropic Messages (/v1/messages)'],
      ['google-gemini', 'Google Gemini API (/v1beta/models)'],
      ['ollama', 'Ollama Native (/api/chat)'],
    ]) { const o = mk(doc, 'option', '', label); o.value = val; protoSel.appendChild(o); }

    const maxTokInp = mk(doc, 'input', 'ag-cm-inp'); maxTokInp.type = 'number'; maxTokInp.step = '1024'; maxTokInp.min = '256';
    const urlRow = mk(doc, 'div', 'ag-cm-inline'), urlInp = mk(doc, 'input', 'ag-cm-inp'), testBtn = mk(doc, 'button', 'ag-cm-btn', t.testBtn);
    urlInp.type = 'url'; testBtn.type = 'button'; ap(urlRow, urlInp, testBtn);
    const keyRow = mk(doc, 'div', 'ag-cm-inline'), keyInp = mk(doc, 'input', 'ag-cm-inp'), eyeBtn = mk(doc, 'button', 'ag-cm-btn'), clrKeyBtn = mk(doc, 'button', 'ag-cm-btn', t.clearKey);
    keyInp.type = 'password'; keyInp.autocomplete = 'off'; eyeBtn.type = clrKeyBtn.type = 'button'; eyeBtn.style.padding = '0 9px';
    const syncEye = () => {
      const vis = keyInp.type === 'text', ico = G.__agPrismCustomModelsComposerExtras?.createUiIcon;
      eyeBtn.replaceChildren();
      if (ico) eyeBtn.appendChild(ico(doc, vis ? 'eyeOff' : 'eye', 14));
      else eyeBtn.textContent = vis ? 'Hide' : 'Show';
    };
    syncEye(); eyeBtn.addEventListener('click', () => { keyInp.type = keyInp.type === 'password' ? 'text' : 'password'; syncEye(); });
    ap(keyRow, keyInp, eyeBtn, clrKeyBtn);
    const epActRow = mk(doc, 'div', 'ag-cm-inline'), saveProvBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-pri', t.saveProvBtn), delProvBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-danger', t.delProvBtn);
    saveProvBtn.type = delProvBtn.type = 'button'; saveProvBtn.setAttribute('data-testid', 'prism-cm-save-btn');
    ap(epActRow, saveProvBtn, delProvBtn);
    ap(epBox, ap(mk(doc, 'div', 'ag-cm-grid2'), makeField(t.presetLbl, presetSel), makeField(t.provNameLbl, provNameInp)), ap(mk(doc, 'div', 'ag-cm-grid2'), makeField(t.protocolLbl, protoSel), makeField(t.maxTokLbl, maxTokInp)), makeField(t.baseUrlLbl, urlRow), makeField(t.apiKeyLbl, keyRow), epActRow);

    const modBox = mk(doc, 'div', 'ag-cm-box'), modSecHd = mk(doc, 'div', 'ag-cm-set-top'), batchBar = mk(doc, 'div', 'ag-cm-inline');
    const syncRes = (r, refreshGrid = false) => {
      setState(r); getClient()?.applyState?.(r); renderProviderSidebar(); renderConfiguredModels();
      if (refreshGrid) renderFetchedGrid();
    };
    for (const [lbl, flag] of [['ON All', true], ['OFF All', false]]) {
      const b = mk(doc, 'button', 'ag-cm-pick-chip', lbl); b.type = 'button';
      b.addEventListener('click', async () => {
        if (!selectedProvId) return;
        const r = await getBridge()?.call('batch-toggle-models', { providerId: selectedProvId, enabled: flag });
        if (r?.ok) syncRes(r);
      });
      batchBar.appendChild(b);
    }
    ap(modBox, ap(modSecHd, mk(doc, 'strong', 'ag-cm-field', t.modelsSecTitle), batchBar));

    const addModRow = ap(mk(doc, 'div', 'ag-cm-inline'),
      Object.assign(mk(doc, 'input', 'ag-cm-inp'), { type: 'text', placeholder: t.modelInputPh }),
      Object.assign(mk(doc, 'button', 'ag-cm-btn ag-cm-btn-pri', t.addModelBtn), { type: 'button' }),
      Object.assign(mk(doc, 'button', 'ag-cm-btn', t.fetchBtn), { type: 'button' }));
    const [modInput, addModBtn, fetchBtn] = addModRow.children;

    const fetchDrawer = mk(doc, 'div', 'ag-cm-fetch-drawer'); fetchDrawer.hidden = true;
    const filterBar = mk(doc, 'div', 'ag-cm-inline'), filterInp = mk(doc, 'input', 'ag-cm-inp'), addAllFiltBtn = mk(doc, 'button', 'ag-cm-btn', '+ All');
    filterInp.type = 'text'; addAllFiltBtn.type = 'button';
    addAllFiltBtn.addEventListener('click', () => {
      const q = filterInp.value.trim().toLowerCase();
      const addedSet = new Set((getSelectedProvider()?.models || []).map((m) => m.modelId.toLowerCase()));
      const cands = fetchedModelIds.filter((id) => (!q || id.toLowerCase().includes(q)) && !addedSet.has(id.toLowerCase()));
      if (cands.length > 0) void addModelIdsToCurrentProvider(cands.slice(0, 32));
    });
    const fetchGrid = mk(doc, 'div', 'ag-cm-fetch-grid'), configuredList = mk(doc, 'div', 'ag-cm-mlist');
    ap(fetchDrawer, ap(filterBar, filterInp, addAllFiltBtn), fetchGrid);
    ap(modBox, addModRow, fetchDrawer, configuredList);

    const noticeEl = mk(doc, 'div', 'ag-cm-notice'); noticeEl.hidden = true;
    const setNotice = (msg, isErr = false) => {
      noticeEl.textContent = String(msg || ''); noticeEl.hidden = !msg;
      isErr ? noticeEl.setAttribute('data-err', '1') : noticeEl.removeAttribute('data-err');
    };
    ap(formCol, epBox, modBox, noticeEl);

    const getSelectedProvider = () => providers().find((p) => p.id === selectedProvId) || null;
    const collectProviderDraft = () => ({
      id: selectedProvId || '', preset: presetSel.value, name: provNameInp.value.trim(), protocol: protoSel.value,
      baseUrl: urlInp.value.trim(), apiKey: keyInp.value.trim(), clearApiKey: clearApiKeyFlag && !keyInp.value.trim(),
      maxOutputTokens: Number(maxTokInp.value || 32000), models: getSelectedProvider()?.models || [],
    });

    async function ensureProviderSaved() {
      if (selectedProvId && getSelectedProvider()) return selectedProvId;
      const res = await getBridge()?.call('save-provider', collectProviderDraft());
      if (res?.ok && res.savedProvider?.id) {
        setState(res); selectedProvId = res.savedProvider.id; isNewDraft = false; getClient()?.applyState?.(res); renderProviderSidebar();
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
      if (res?.ok) { syncRes(res, true); setNotice(fmt(t.addedModelsOk, [res.addedCount ?? ids.length]), false); }
      else setNotice(res?.error || 'Add failed', true);
    }

    function renderFetchedGrid() {
      fetchGrid.replaceChildren();
      if (!fetchedModelIds.length) { fetchDrawer.hidden = true; return; }
      fetchDrawer.hidden = false;
      filterInp.placeholder = fmt(t.filterPh, [fetchedModelIds.length]);
      const q = filterInp.value.trim().toLowerCase();
      const addedSet = new Set((getSelectedProvider()?.models || []).map((m) => m.modelId.toLowerCase()));
      for (const mid of fetchedModelIds) {
        if (q && !mid.toLowerCase().includes(q)) continue;
        const isAdded = addedSet.has(mid.toLowerCase());
        const chip = mk(doc, 'button', 'ag-cm-pick-chip', isAdded ? `✓ ${mid}` : `+ ${mid}`);
        chip.type = 'button';
        if (isAdded) chip.setAttribute('data-added', '1');
        chip.addEventListener('click', () => { if (!isAdded) void addModelIdsToCurrentProvider([mid]); });
        fetchGrid.appendChild(chip);
      }
    }

    function renderConfiguredModels() {
      configuredList.replaceChildren();
      const models = getSelectedProvider()?.models || [];
      if (!models.length) { configuredList.appendChild(mk(doc, 'div', 'ag-cm-set-desc', t.emptyModels)); return; }
      for (const m of models) {
        const row = mk(doc, 'div', 'ag-cm-mrow'), aliasInp = mk(doc, 'input', 'ag-cm-inp');
        aliasInp.type = 'text'; aliasInp.value = m.displayName || m.modelId; aliasInp.title = `Model ID: ${m.modelId}`;
        aliasInp.style.height = '26px'; aliasInp.style.fontSize = '12px';
        const saveAlias = async () => {
          const nextName = aliasInp.value.trim();
          if (!nextName || nextName === m.displayName) return;
          const r = await getBridge()?.call('update-provider-model', { id: m.id, displayName: nextName });
          if (r?.ok) { setState(r); getClient()?.applyState?.(r); }
        };
        aliasInp.addEventListener('blur', () => { void saveAlias(); });
        aliasInp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); aliasInp.blur(); } });

        const effSel = mk(doc, 'select', 'ag-cm-msel');
        for (const [val, txt] of [['off', t.effOff], ['low', t.effLow], ['medium', t.effMed], ['high', t.effHigh], ['xhigh', t.effXhigh], ['max', t.effMax || 'Max']]) {
          const opt = mk(doc, 'option', '', txt); opt.value = val;
          if ((m.reasoningEffort || 'high') === val) opt.selected = true;
          effSel.appendChild(opt);
        }
        effSel.addEventListener('change', async () => {
          const r = await getBridge()?.call('update-provider-model', { id: m.id, reasoningEffort: effSel.value });
          if (r?.ok) { setState(r); getClient()?.applyState?.(r); }
        });

        const togBtn = mk(doc, 'button', 'ag-cm-mtog', m.enabled !== false ? 'ON' : 'OFF');
        togBtn.type = 'button'; togBtn.setAttribute('data-on', m.enabled !== false ? '1' : '0');
        togBtn.addEventListener('click', async () => {
          const r = await getBridge()?.call('update-provider-model', { id: m.id, enabled: m.enabled === false });
          if (r?.ok) syncRes(r);
        });

        const pingBtn = mk(doc, 'button', 'ag-cm-btn', t.testBtn);
        pingBtn.type = 'button'; pingBtn.style.height = '24px'; pingBtn.style.padding = '0 7px'; pingBtn.style.fontSize = '11px';
        pingBtn.addEventListener('click', async () => {
          const bridge = getBridge();
          if (!bridge || pingBtn.disabled) return;
          pingBtn.disabled = true; setNotice(t.testing, false);
          try {
            const r = await bridge.call('test-model', { ...collectProviderDraft(), providerId: selectedProvId, modelId: m.modelId });
            if (r?.ok) setNotice(fmt(t.testOk, [r.latencyMs, `${r.modelId}: ${r.replyPreview}`]), false);
            else setNotice(r?.error || 'Connection failed', true);
          } finally { pingBtn.disabled = false; }
        });

        const rmBtn = mk(doc, 'button', 'ag-cm-btn ag-cm-btn-danger', '×');
        rmBtn.type = 'button'; rmBtn.style.height = '24px'; rmBtn.style.padding = '0 7px';
        rmBtn.addEventListener('click', async () => {
          const r = await getBridge()?.call('delete-provider-model', { id: m.id });
          if (r?.ok) syncRes(r, true);
        });
        ap(row, aliasInp, effSel, togBtn, pingBtn, rmBtn);
        configuredList.appendChild(row);
      }
    }

    let formGen = 0;
    const splitIds = (s) => s.split(/[\r\n,]+/).map((x) => x.trim()).filter(Boolean);
    function loadProviderIntoForm(prov) {
      formGen++; clearApiKeyFlag = false; fetchedModelIds = []; fetchDrawer.hidden = true; setNotice('');
      if (!prov) {
        const def = presets[0];
        presetSel.value = def.id; provNameInp.value = ''; protoSel.value = def.protocol; urlInp.value = def.defaultBaseUrl;
        keyInp.value = ''; keyInp.placeholder = def.keylessAllowed ? t.apiKeyLocalPh : 'sk-...';
        maxTokInp.value = '32000'; delProvBtn.hidden = true; renderConfiguredModels();
        return;
      }
      presetSel.value = prov.preset || 'custom'; provNameInp.value = prov.name || '';
      protoSel.value = prov.protocol || 'openai-completions'; urlInp.value = prov.baseUrl || '';
      keyInp.value = '';
      keyInp.placeholder = prov.hasApiKey ? fmt(t.apiKeyKeepPh, [prov.maskedApiKey || '••••']) : prov.keylessAllowed ? t.apiKeyLocalPh : 'sk-...';
      maxTokInp.value = String(prov.maxOutputTokens || 32000); delProvBtn.hidden = false;
      renderConfiguredModels();
    }

    function renderProviderSidebar() {
      listCol.replaceChildren();
      for (const p of providers()) {
        const item = mk(doc, 'button', 'ag-cm-m-item'); item.type = 'button';
        if (p.id === selectedProvId) item.setAttribute('data-sel', 'true');
        const enCnt = (p.models || []).filter((m) => m.enabled !== false).length;
        ap(item, mk(doc, 'span', 'ag-cm-mname', p.name || p.preset), mk(doc, 'span', 'ag-cm-m-cnt', `${enCnt}/${(p.models || []).length}`));
        item.addEventListener('click', () => { selectedProvId = p.id; isNewDraft = false; renderProviderSidebar(); loadProviderIntoForm(p); });
        listCol.appendChild(item);
      }
    }

    presetSel.addEventListener('change', () => {
      const p = presets.find((x) => x.id === presetSel.value);
      if (!p) return;
      protoSel.value = p.protocol;
      if (!selectedProvId) { urlInp.value = p.defaultBaseUrl; keyInp.value = ''; }
      keyInp.placeholder = p.keylessAllowed ? t.apiKeyLocalPh : 'sk-...';
    });

    clrKeyBtn.addEventListener('click', () => { clearApiKeyFlag = true; keyInp.value = ''; keyInp.placeholder = 'sk-...'; });
    addProvBtn.addEventListener('click', () => { selectedProvId = ''; isNewDraft = true; renderProviderSidebar(); loadProviderIntoForm(null); });
    filterInp.addEventListener('input', renderFetchedGrid);

    addModBtn.addEventListener('click', () => {
      const raw = modInput.value.trim();
      if (!raw) return;
      modInput.value = '';
      const ids = splitIds(raw);
      if (ids.length > 0) void addModelIdsToCurrentProvider(ids);
    });
    modInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addModBtn.click(); } });

    fetchBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge || fetchBtn.disabled) return;
      const reqGen = formGen;
      fetchBtn.disabled = true; setNotice(t.fetching, false);
      try {
        const res = await bridge.call('fetch-models', { ...collectProviderDraft(), providerId: selectedProvId });
        if (reqGen !== formGen) return;
        if (res?.ok && Array.isArray(res.models)) {
          fetchedModelIds = res.models; filterInp.value = ''; renderFetchedGrid();
          setNotice(fmt(t.fetchOk, [res.models.length, res.latencyMs]), false);
        } else setNotice(res?.error || 'Failed to fetch models', true);
      } finally { fetchBtn.disabled = false; }
    });

    saveProvBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge) return;
      const draft = collectProviderDraft(), pendingTyped = modInput.value.trim();
      if (pendingTyped) {
        draft.models = [...(draft.models || []), ...splitIds(pendingTyped).map((id) => ({ modelId: id, enabled: true }))];
        modInput.value = '';
      }
      const res = await bridge.call('save-provider', draft);
      if (res?.ok) {
        setState(res);
        if (res.savedProvider?.id) { selectedProvId = res.savedProvider.id; isNewDraft = false; }
        getClient()?.applyState?.(res); renderProviderSidebar(); loadProviderIntoForm(getSelectedProvider());
        setNotice(t.savedOk, false);
      } else setNotice(res?.error || 'Save failed', true);
    });

    testBtn.addEventListener('click', async () => {
      const bridge = getBridge();
      if (!bridge || testBtn.disabled) return;
      testBtn.disabled = true; setNotice(t.testing, false);
      try {
        const res = await bridge.call('test-model', { ...collectProviderDraft(), providerId: selectedProvId, activeModelId: stNow().activeModelId });
        if (res?.ok) setNotice(fmt(t.testOk, [res.latencyMs, `${res.modelId}: ${res.replyPreview}`]), false);
        else setNotice(res?.error || 'Connection failed', true);
      } finally { testBtn.disabled = false; }
    });

    delProvBtn.addEventListener('click', async () => {
      if (!selectedProvId) return;
      const res = await getBridge()?.call('delete-provider', { id: selectedProvId });
      if (res?.ok) {
        setState(res); selectedProvId = res.providers?.[0]?.id || '';
        getClient()?.applyState?.(res); renderProviderSidebar(); loadProviderIntoForm(getSelectedProvider());
        setNotice(t.deletedOk, false);
      }
    });

    expBtn.addEventListener('click', async () => {
      const res = await getBridge()?.call('export-config', {});
      if (res?.ok && res.json) { try { await G.navigator?.clipboard?.writeText?.(res.json); } catch {} setNotice(t.exportOk, false); }
    });

    const applyImportJson = async (raw) => {
      if (!raw || !raw.trim()) return;
      const res = await getBridge()?.call('import-config', { json: raw.trim() });
      if (res?.ok) {
        setState(res); selectedProvId = res.providers?.[0]?.id || '';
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

    ap(modal, hd, ap(body, listCol, formCol));
    doc.body.appendChild(ap(backdrop, modal));
    activeBackdrop = backdrop;
    activeModalSync = (next) => {
      if (!selectedProvId && !isNewDraft && next.providers?.[0]?.id) selectedProvId = next.providers[0].id;
      renderProviderSidebar();
      if (!isNewDraft) renderConfiguredModels();
    };
    renderProviderSidebar();
    loadProviderIntoForm(getSelectedProvider());
  }

  const impl = {
    MODAL_CSS,
    openModal: openModalImpl,
    closeModal,
    syncState: (next) => activeModalSync?.(next),
  };

  G.__agPrismCustomModelsSettingsUi?._registerModalImpl?.(impl);
  if (typeof module === 'object' && module.exports) module.exports = impl;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
