import { K98Host } from './k98-host'
import type { K98Model } from './k98-device'
import { runJsonLineHost } from '../../../kit/node/host-entry'

/**
 * 凌豹K98Pro Node HID host (`hid-host.cjs`).
 * All transport/bootstrapping lives in kit/node/host-entry; this entry only
 * supplies the K98 model data path and host factory.
 */
runJsonLineHost<K98Model>({
  logPrefix: 'k98pro-node',
  modelFile: 'k98pro.json',
  modelEnvVars: ['K98_MODEL_PATH'],
  onModelLoaded: (model) => {
    console.error(
      `[k98pro-node] Keyboard model loaded: ${model.displayName}, ${model.keys.length} keys, ${model.ledCount} LEDs.`,
    )
  },
  createHost: (model, emitEvent) => new K98Host({ model, emitEvent }),
})
