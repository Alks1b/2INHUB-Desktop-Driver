import { K108Host } from './k108-host'
import type { K108Model } from './k108-device'
import { runJsonLineHost } from '../../../kit/node/host-entry'

/**
 * 凌豹K108Pro Node HID host (`hid-host.cjs`).
 * All transport/bootstrapping lives in kit/node/host-entry; this entry only
 * supplies the K108 PRO model data path and host factory.
 */
runJsonLineHost<K108Model>({
  logPrefix: 'k108pro-node',
  modelFile: 'k108pro.json',
  modelEnvVars: ['K108_MODEL_PATH'],
  onModelLoaded: (model) => {
    console.error(
      `[k108pro-node] Keyboard model loaded: ${model.displayName}, ${model.keys.length} keys, ${model.ledCount} LEDs.`,
    )
  },
  createHost: (model, emitEvent) => new K108Host({ model, emitEvent }),
})
