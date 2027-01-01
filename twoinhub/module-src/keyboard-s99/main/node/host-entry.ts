import { S99Host } from './s99-host'
import type { S99Model } from './s99-device'
import { runJsonLineHost } from '../../../kit/node/host-entry'

/**
 * VGN S99 Node HID host (`hid-host.cjs`).
 * Transport/bootstrapping (utilityProcess postMessage / stdin JSON-lines, model
 * lookup, signal/disconnect shutdown) lives in kit/node/host-entry; this entry
 * only supplies the S99 model path and host factory.
 */
runJsonLineHost<S99Model>({
  logPrefix: 's99-node',
  modelFile: 's99.json',
  modelEnvVars: ['S99_MODEL_PATH'],
  onModelLoaded: (model) => {
    console.error(
      `[s99-node] Keyboard model loaded: ${model.displayName}, ${model.keys.length} keys, ${model.ledCount} LEDs.`,
    )
  },
  createHost: (model, emitEvent) => new S99Host({ model, emitEvent }),
})
