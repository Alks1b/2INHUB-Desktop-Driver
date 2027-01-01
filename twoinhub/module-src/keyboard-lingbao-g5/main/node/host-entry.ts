import { runG5JsonLineHost } from '../../../kit/node/sinowealth-g5-entry'

/**
 * 凌豹 G5 系列合并模块 Node HID host (`backend/hid-host.cjs`).
 *
 * Loads all four Lingbao G5 model JSONs; the runtime PSD token (module.json
 * identification) selects the matching model per device.
 */
runG5JsonLineHost({
  logPrefix: 'lingbao-g5-node',
  modelFiles: ['k75.json', 'k87.json', 'k98.json', 'mk75.json'],
  modelEnvVars: ['LINGBAO_G5_MODEL_PATH'],
})
