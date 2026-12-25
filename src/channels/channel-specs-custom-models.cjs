'use strict';

const { defineSpec } = require('./channel-spec.cjs');

const CUSTOM_MODELS_SPECS = Object.freeze([
  defineSpec({
    id: 'customModels',
    cacheFormat: 'clientAndUi',
    channelNumber: 32,
    order: 320,
    tier: 'addon',
    topLevelPack: true,
    label: 'Custom Third-Party Models',
    configKeys: ['customModelsModule', 'language'],
    files: [
      'vendor/custom-models/custom-models-context-bridge.js',
      'vendor/custom-models/custom-models-composer-extras.js',
      'vendor/custom-models/custom-models-ui-kit.js',
      'vendor/custom-models/custom-models-ux-pro.js',
      'vendor/custom-models/custom-models-client.js',
      'vendor/custom-models/custom-models-settings-ui.js',
      'vendor/custom-models/custom-models-modal.js',
    ],
    mountGlobal: '__agPrismCustomModels',
    bindingConst: 'CUSTOM_MODELS_BINDING',
    probeExtraKeys: ['hasCustomModelsUi'],
    respectSkippedByLiveCfg: true,
    tracksSkippedNonHost: true,
    budgetBytes: 112 * 1024,
    probeLines: [
      'hasCustomModels: Boolean(window.__agPrismCustomModels && !window.__agPrismCustomModels.getDebugState?.()?.destroyed)',
      "hasCustomModelsUi: Boolean(typeof window.__prismMountCustomModelsUi === 'function')",
      "customModelsCodeHash: String((window.__agPrismCustomModels || globalThis.__agPrismCustomModels)?.__prismCodeHash || '')",
    ],
    fieldOverrides: {
      sigField: 'lastCustomModelsHash',
      scriptSigField: 'lastCustomModelsScriptHash',
      skippedField: 'customModelsSkipped',
      bindingAddedField: 'customModelsBindingAdded',
      cdpShouldFn: 'shouldEnableCustomModels',
      cdpBuildFn: 'buildCustomModelsExpression',
      cdpRemoveConst: 'CUSTOM_MODELS_REMOVE_EXPRESSION',
    },
    defaultShouldEnable: (cfg) => cfg?.customModelsModule !== false && cfg?.customModelsModule !== 'off',
    cfgSig: (cfg) => (cfg?.customModelsModule === false || cfg?.customModelsModule === 'off' ? 'off' : 'on'),
  }),
]);

module.exports = { CUSTOM_MODELS_SPECS };
