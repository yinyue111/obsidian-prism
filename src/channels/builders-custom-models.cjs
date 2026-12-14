// Channel 27 Custom Third-Party Models Builder (Dropdown Integration, Manager Modal & Streaming Drawer)
'use strict';

const fs = require('fs');
const path = require('path');
const {
  getFileSig,
  sha256Text,
  computeHash,
  serializeJsonForEval,
} = require('../utils/fs-safe.cjs');
const { reconcileConfigAliases } = require('../config/schema.cjs');
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
const { tokenizeJs } = require('../compiler/js-tokenizer.cjs');
const { mangleSafeLocals } = require('../compiler/js-mangler.cjs');
const { serializeTokens } = require('../compiler/js-serializer.cjs');
const { desugarInterpolatedTemplateTokens, foldStaticCssConstTokens } = require('../compiler/part-preprocess.cjs');
const { internAndPackModuleStrings } = require('../compiler/js-string-pool.cjs');
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');

const CUSTOM_MODELS_CLEANUP_SNIPPET = `try{(window.__agPrismCustomModels||globalThis.__agPrismCustomModels)?.destroy?.();}catch{}try{(window.__agPrismCustomModelsSettingsUi||globalThis.__agPrismCustomModelsSettingsUi)?.destroy?.();}catch{}try{(window.__agPrismCustomModelsBridge||globalThis.__agPrismCustomModelsBridge)?.dispose?.();}catch{}try{document.getElementById?.('ag-prism-custom-models-css')?.remove?.();}catch{}try{document.getElementById?.('ag-prism-custom-models-ui-css')?.remove?.();}catch{}try{document.querySelectorAll?.('[data-ag-prism-cm-owned="1"]')?.forEach?.((n)=>n.remove());}catch{}for(const k of['__agPrismCustomModels','__agPrismCustomModelsFactory','__agPrismCustomModelsContextBridge','__agPrismCustomModelsComposerExtras','__agPrismCustomModelsSettingsUi','__prismMountCustomModelsUi','__agPrismCustomModelsBridge','__agPrismCustomModelsResolve','__agPrismCustomModelsOnChunk']){try{delete window[k];}catch{}try{delete globalThis[k];}catch{}}`;

const CUSTOM_MODELS_REMOVE_EXPRESSION = `(() => {
  ${CUSTOM_MODELS_CLEANUP_SNIPPET}
  return { ok: true, status: 'off' };
})()`;

function minifySingleFolded(src, opts = null) {
  const foldCss = !opts || opts.foldCssAndTemplates !== false;
  const rawTokens = foldCss ? foldStaticCssConstTokens(tokenizeJs(src)) : tokenizeJs(src);
  const mangled = mangleSafeLocals(rawTokens);
  const tokens = foldCss ? desugarInterpolatedTemplateTokens(mangled) : mangled;
  const plainMin = serializeTokens(tokens);
  const packedMin = internAndPackModuleStrings(tokens, opts);
  if (packedMin && Buffer.byteLength(packedMin, 'utf8') + 40 < Buffer.byteLength(plainMin, 'utf8')) {
    return packedMin;
  }
  return plainMin;
}

function minifyMultiFolded(sources, opts = null) {
  const list = Array.isArray(sources) ? sources.filter((s) => typeof s === 'string' && s.trim().length > 0) : [];
  if (list.length === 0) return '';
  if (list.length === 1) return minifySingleFolded(list[0], opts);
  const foldCss = !opts || opts.foldCssAndTemplates !== false;
  const joined = [];
  for (let sIdx = 0; sIdx < list.length; sIdx++) {
    if (joined.length > 0) joined.push({ type: 'punc', val: ';' });
    const rawTokens = foldCss ? foldStaticCssConstTokens(tokenizeJs(list[sIdx])) : tokenizeJs(list[sIdx]);
    const mangled = mangleSafeLocals(rawTokens);
    const tokens = foldCss ? desugarInterpolatedTemplateTokens(mangled) : mangled;
    for (let i = 0; i < tokens.length; i++) joined.push(tokens[i]);
  }
  const poolOpts = opts && Object.prototype.hasOwnProperty.call(opts, 'allowMemberProps')
    ? opts
    : { ...(opts || {}), allowMemberProps: false };
  const plainMin = serializeTokens(joined);
  const packedMin = internAndPackModuleStrings(joined, poolOpts);
  if (packedMin && Buffer.byteLength(packedMin, 'utf8') + 40 < Buffer.byteLength(plainMin, 'utf8')) {
    return packedMin;
  }
  return plainMin;
}

const CUSTOM_MODELS_WRAPPER_TEMPLATE = (() => {
  const rawWrap = `(() => {try{${CHANNEL_MAIN_FRAME_HOST_GUARD}
const cleanupCustomModels=()=>{${CUSTOM_MODELS_CLEANUP_SNIPPET}};
const targetHash=__TH__;
const mountOrReuse=()=>{if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(String(document.title||''))))return{ok:false,status:'skipped-non-host'};const liveSt=window.__agPrism?.getState?.();if(liveSt?.cfg&&(liveSt.cfg.customModelsModule==='off'||liveSt.cfg.customModelsModule===false)){cleanupCustomModels();return{ok:true,status:'off',skippedByLiveCfg:true};}const existing=window.__agPrismCustomModels||globalThis.__agPrismCustomModels;const existingUi=window.__agPrismCustomModelsSettingsUi||globalThis.__agPrismCustomModelsSettingsUi;if(existing&&!existing.getDebugState?.()?.destroyed&&existing.__prismCodeHash===targetHash&&existingUi&&existingUi.__prismCodeHash===targetHash){try{existing.sync?.();}catch{}return{ok:true,reused:true,codeHash:targetHash};}cleanupCustomModels();__MIN_SETTINGS_UI__;__MIN_CLIENT__;let mounted=window.__agPrismCustomModels||globalThis.__agPrismCustomModels;const factory=window.__agPrismCustomModelsFactory||globalThis.__agPrismCustomModelsFactory;if(!mounted&&typeof factory==='function'){try{mounted=factory({window,document});}catch{}}if(mounted&&typeof mounted==='object'){mounted.__prismCodeHash=targetHash;try{window.__agPrismCustomModels=mounted;}catch{}try{globalThis.__agPrismCustomModels=mounted;}catch{}}const mountedUi=window.__agPrismCustomModelsSettingsUi||globalThis.__agPrismCustomModelsSettingsUi;if(mountedUi&&typeof mountedUi==='object'){mountedUi.__prismCodeHash=targetHash;try{window.__agPrismCustomModelsSettingsUi=mountedUi;}catch{}try{globalThis.__agPrismCustomModelsSettingsUi=mountedUi;}catch{}}try{mounted?.sync?.();}catch{}return{ok:true,status:'mounted',codeHash:targetHash};};
if((needDomMarkerOnReady||!document.documentElement)&&typeof document.addEventListener==='function'){document.addEventListener('DOMContentLoaded',()=>{try{mountOrReuse();}catch{}},{once:true});return{ok:true,status:'deferred',codeHash:targetHash};}return mountOrReuse();}catch(err){return __ERR_BND__(err);}})()`;
  return minifySingleFolded(rawWrap, { allowMemberProps: false, foldCssAndTemplates: false }).replace(
    /__ERR_BND__\(([^)]+)\)/,
    (_, errVar) => `{ ok: false, status: 'error', channel: 'customModels', error: String(${errVar} && ${errVar}.message || ${errVar}).slice(0, 300), stack: String(${errVar} && ${errVar}.stack || '').slice(0, 600) }`
  );
})();

function createCustomModelsChannelBuilders({ rootDir, readConfig, bundleCache } = {}) {
  const resolveRootDir = rootDir || path.resolve(__dirname, '..', '..');
  const readCfg = typeof readConfig === 'function' ? readConfig : () => ({});

  function shouldEnableCustomModels(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readCfg();
    return cfg?.customModelsModule !== 'off' && cfg?.customModelsModule !== false;
  }

  let cachedModalSig = '';
  let cachedModalExpr = '';
  function buildCustomModelsModalExpression() {
    const modalPath = path.join(resolveRootDir, 'vendor', 'custom-models', 'custom-models-modal.js');
    if (!fs.existsSync(modalPath)) return '';
    const sig = getFileSig(modalPath);
    if (cachedModalExpr && cachedModalSig === sig) return cachedModalExpr;
    const minModal = minifySingleFolded(fs.readFileSync(modalPath, 'utf8'), {
      allowMemberProps: false,
      foldCssAndTemplates: true,
    });
    cachedModalSig = sig;
    cachedModalExpr = minModal ? `(() => { try { ${minModal}; return { ok: true }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } })()` : '';
    return cachedModalExpr;
  }

  function readCompiledCustomModelsAssets(opts = null) {
    const ctxBridgePath = path.join(resolveRootDir, 'vendor', 'custom-models', 'custom-models-context-bridge.js');
    const extrasPath = path.join(resolveRootDir, 'vendor', 'custom-models', 'custom-models-composer-extras.js');
    const uiKitPath = path.join(resolveRootDir, 'vendor', 'custom-models', 'custom-models-ui-kit.js');
    const uxProPath = path.join(resolveRootDir, 'vendor', 'custom-models', 'custom-models-ux-pro.js');
    const clientPath = path.join(resolveRootDir, 'vendor', 'custom-models', 'custom-models-client.js');
    const settingsUiPath = path.join(resolveRootDir, 'vendor', 'custom-models', 'custom-models-settings-ui.js');
    if (!fs.existsSync(clientPath) || !fs.existsSync(settingsUiPath)) {
      return { sig: '', minClient: '', minSettingsUi: '', codeHash: '' };
    }
    const optPaths = [
      ['vendor/custom-models/custom-models-context-bridge.js', ctxBridgePath],
      ['vendor/custom-models/custom-models-composer-extras.js', extrasPath],
      ['vendor/custom-models/custom-models-ui-kit.js', uiKitPath],
      ['vendor/custom-models/custom-models-ux-pro.js', uxProPath],
    ];
    const sig = `${optPaths.map(([, p]) => (fs.existsSync(p) ? getFileSig(p) : '0')).join('|')}|${getFileSig(clientPath)}|${getFileSig(settingsUiPath)}`;
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache?.getChannelMemCache?.('customModels');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) {
      return curMem;
    }
    const fileEntries = [];
    for (const [rel, fullPath] of optPaths) {
      if (fs.existsSync(fullPath)) fileEntries.push({ rel, fullPath });
    }
    fileEntries.push(
      { rel: 'vendor/custom-models/custom-models-client.js', fullPath: clientPath },
      { rel: 'vendor/custom-models/custom-models-settings-ui.js', fullPath: settingsUiPath }
    );
    const compileFn = () => {
      const clientSources = [fs.readFileSync(settingsUiPath, 'utf8')];
      for (const [, fullPath] of optPaths) {
        if (fs.existsSync(fullPath)) clientSources.push(fs.readFileSync(fullPath, 'utf8'));
      }
      clientSources.push(fs.readFileSync(clientPath, 'utf8'));
      const minClient = minifyMultiFolded(clientSources, { allowMemberProps: false, foldCssAndTemplates: true });
      const minSettingsUi = 'void 0';
      const codeHash = computeHash(`${minClient}\n${minSettingsUi}`);
      return { minClient, minSettingsUi, codeHash };
    };
    if (!bundleCache?.resolveChannelAssetsWithDiskCache) {
      return { sig, ...compileFn() };
    }
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'customModels',
      sig,
      fileEntries,
      opts,
      compileFn,
      toCacheEntry: (assets, sourceHash) => ({
        sourceHash,
        codeHash: assets.codeHash,
        minClient: assets.minClient,
        minSettingsUi: assets.minSettingsUi,
        payloadSha256: sha256Text(`${assets.codeHash}\0${assets.minClient}\0${assets.minSettingsUi}`),
        updatedAt: Date.now(),
      }),
      fromCacheEntry: (entry) => ({
        minClient: entry.minClient,
        minSettingsUi: entry.minSettingsUi,
        codeHash: entry.codeHash,
      }),
    });
  }

  function buildCustomModelsExpression(config = null, opts = null) {
    let resolvedOpts = opts;
    let resolvedCfg = config;
    if (
      !resolvedOpts &&
      config &&
      typeof config === 'object' &&
      ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config || 'noCache' in config)
    ) {
      resolvedOpts = config;
      resolvedCfg = null;
    }
    if (!shouldEnableCustomModels(resolvedCfg)) {
      return '';
    }
    const { minClient, minSettingsUi, codeHash } = readCompiledCustomModelsAssets(resolvedOpts);
    if (!minClient || !minSettingsUi || !codeHash) {
      return '';
    }
    const hashJson = serializeJsonForEval(codeHash);
    const expr = CUSTOM_MODELS_WRAPPER_TEMPLATE
      .replace('__TH__', () => hashJson)
      .replace('__MIN_SETTINGS_UI__', () => minSettingsUi)
      .replace('__MIN_CLIENT__', () => minClient);
    return tagChannelExpressionHash(expr, codeHash);
  }

  return {
    shouldEnableCustomModels,
    buildCustomModelsExpression,
    buildCustomModelsModalExpression,
    CUSTOM_MODELS_REMOVE_EXPRESSION,
  };
}

module.exports = {
  createCustomModelsChannelBuilders,
  CUSTOM_MODELS_REMOVE_EXPRESSION,
};
