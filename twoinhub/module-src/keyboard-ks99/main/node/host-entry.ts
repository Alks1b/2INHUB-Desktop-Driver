import { runG5JsonLineHost } from '../../../kit/node/sinowealth-g5-entry'

/**
 * Redragon KS99 Node HID host (`backend/hid-host.cjs`).
 *
 * Uses the generic SinoWealth G5 (IC2481) host shared with the Lingbao
 * K98 / MK75 / K87 / K75 modules. All protocol details live in kit/node; this
 * entry only names the KS99 model file (resolved under `../data/models/ks99.json`
 * next to the compiled bundle, overridable with KS99_MODEL_PATH or --model).
 */
runG5JsonLineHost({
  logPrefix: 'ks99-node',
  modelFile: 'ks99.json',
  modelEnvVars: ['KS99_MODEL_PATH'],
})
