// Channel 17 Custom Third-Party Models Builder (Dropdown Integration, Manager Modal & Streaming Drawer)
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
const { minifySingleSource, minifyMultiSources } = require('../compiler/js-string-pool.cjs');
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');

function createCustomModelsChannelBuilders({ rootDir, readConfig, bundleCache }) {
  function shouldEnableCustomModels(config = null) {
    const cfg = config && typeof config === 'object' ? reconcileConfigAliases(config) : readConfig();
    return cfg?.customModelsModule !== 'off' && cfg?.customModelsModule !== false;
  }

  let cachedModalSig = '';
  let cachedModalExpr = '';
  function buildCustomModelsModalExpression() {
    const modalPath = path.join(rootDir, 'vendor', 'custom-models', 'custom-models-modal.js');
    if (!fs.existsSync(modalPath)) return '';
    const sig = getFileSig(modalPath);
    if (cachedModalExpr && cachedModalSig === sig) return cachedModalExpr;
    const minModal = minifySingleSource(fs.readFileSync(modalPath, 'utf8'), {
      allowMemberProps: false,
      foldCssAndTemplates: true,
    });
    cachedModalSig = sig;
    cachedModalExpr = minModal ? `(() => { try { ${minModal}; return { ok: true }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } })()` : '';
    return cachedModalExpr;
  }

  function readCompiledCustomModelsAssets(opts = null) {
    const ctxBridgePath = path.join(rootDir, 'vendor', 'custom-models', 'custom-models-context-bridge.js');
    const extrasPath = path.join(rootDir, 'vendor', 'custom-models', 'custom-models-composer-extras.js');
    const uiKitPath = path.join(rootDir, 'vendor', 'custom-models', 'custom-models-ui-kit.js');
    const uxProPath = path.join(rootDir, 'vendor', 'custom-models', 'custom-models-ux-pro.js');
    const clientPath = path.join(rootDir, 'vendor', 'custom-models', 'custom-models-client.js');
    const settingsUiPath = path.join(rootDir, 'vendor', 'custom-models', 'custom-models-settings-ui.js');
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
    const curMem = bundleCache.getChannelMemCache('customModels');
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
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'customModels',
      sig,
      fileEntries,
      opts,
      compileFn: () => {
        const clientSources = [fs.readFileSync(settingsUiPath, 'utf8')];
        for (const [, fullPath] of optPaths) {
          if (fs.existsSync(fullPath)) clientSources.push(fs.readFileSync(fullPath, 'utf8'));
        }
        clientSources.push(fs.readFileSync(clientPath, 'utf8'));
        const minClient = minifyMultiSources(clientSources, { allowMemberProps: false, foldCssAndTemplates: true });
        const minSettingsUi = 'void 0';
        const codeHash = computeHash(`${minClient}\n${minSettingsUi}`);
        return { minClient, minSettingsUi, codeHash };
      },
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
      ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config)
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

    return `(() => {
  try {
${CHANNEL_MAIN_FRAME_HOST_GUARD}

    const cleanupCustomModels = () => {
      try { (window.__agPrismCustomModels || globalThis.__agPrismCustomModels)?.destroy?.(); } catch {}
      try { (window.__agPrismCustomModelsSettingsUi || globalThis.__agPrismCustomModelsSettingsUi)?.destroy?.(); } catch {}
      try { (window.__agPrismCustomModelsBridge || globalThis.__agPrismCustomModelsBridge)?.dispose?.(); } catch {}
      try { document.getElementById?.('ag-prism-custom-models-css')?.remove?.(); } catch {}
      try { document.getElementById?.('ag-prism-custom-models-ui-css')?.remove?.(); } catch {}
      try { document.querySelectorAll?.('[data-ag-prism-cm-owned="1"]')?.forEach?.((n) => n.remove()); } catch {}
      for (const k of [
        '__agPrismCustomModels',
        '__agPrismCustomModelsFactory',
        '__agPrismCustomModelsContextBridge',
        '__agPrismCustomModelsComposerExtras',
        '__agPrismCustomModelsSettingsUi',
        '__prismMountCustomModelsUi',
        '__agPrismCustomModelsBridge',
        '__agPrismCustomModelsResolve',
        '__agPrismCustomModelsOnChunk',
      ]) {
        try { delete window[k]; } catch {}
        try { delete globalThis[k]; } catch {}
      }
    };

    const targetHash = ${hashJson};
    const mountOrReuse = () => {
      if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) {
        return { ok: false, status: 'skipped-non-host' };
      }
      const liveSt = window.__agPrism?.getState?.();
      if (liveSt?.cfg && (liveSt.cfg.customModelsModule === 'off' || liveSt.cfg.customModelsModule === false)) {
        cleanupCustomModels();
        return { ok: true, status: 'off', skippedByLiveCfg: true };
      }
      const existing = window.__agPrismCustomModels || globalThis.__agPrismCustomModels;
      const existingUi = window.__agPrismCustomModelsSettingsUi || globalThis.__agPrismCustomModelsSettingsUi;
      if (
        existing &&
        !existing.getDebugState?.()?.destroyed &&
        existing.__prismCodeHash === targetHash &&
        existingUi &&
        existingUi.__prismCodeHash === targetHash
      ) {
        try { existing.sync?.(); } catch {}
        return { ok: true, reused: true, codeHash: targetHash };
      }

      cleanupCustomModels();
      ;${minSettingsUi};
      ;${minClient};

      let mounted = window.__agPrismCustomModels || globalThis.__agPrismCustomModels;
      const factory = window.__agPrismCustomModelsFactory || globalThis.__agPrismCustomModelsFactory;
      if (!mounted && typeof factory === 'function') {
        try { mounted = factory({ window, document }); } catch {}
      }
      if (mounted && typeof mounted === 'object') {
        mounted.__prismCodeHash = targetHash;
        try { window.__agPrismCustomModels = mounted; } catch {}
        try { globalThis.__agPrismCustomModels = mounted; } catch {}
      }
      const mountedUi = window.__agPrismCustomModelsSettingsUi || globalThis.__agPrismCustomModelsSettingsUi;
      if (mountedUi && typeof mountedUi === 'object') {
        mountedUi.__prismCodeHash = targetHash;
        try { window.__agPrismCustomModelsSettingsUi = mountedUi; } catch {}
        try { globalThis.__agPrismCustomModelsSettingsUi = mountedUi; } catch {}
      }
      try { mounted?.sync?.(); } catch {}
      return { ok: true, status: 'mounted', codeHash: targetHash };
    };

    if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });
      return { ok: true, status: 'deferred', codeHash: targetHash };
    }
    return mountOrReuse();
  } catch (err) {
    return { ok: false, status: 'error', channel: 'customModels', error: String(err && err.message || err).slice(0, 300), stack: String(err && err.stack || '').slice(0, 600) };
  }
  })()`;
  }

  return {
    shouldEnableCustomModels,
    buildCustomModelsExpression,
    buildCustomModelsModalExpression,
  };
}

module.exports = {
  createCustomModelsChannelBuilders,
};
