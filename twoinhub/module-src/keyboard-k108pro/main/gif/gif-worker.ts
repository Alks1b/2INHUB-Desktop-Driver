/**
 * Worker-thread entry for GIF decode + align.
 * Decoding a 300-frame GIF takes ~2s; running it here keeps the Electron main
 * process (window controls, IPC, device polling) responsive.
 */
import { readFile } from 'node:fs/promises'

import { parentPort } from 'node:worker_threads'

import { alignGifToKeyboard, type GifAlignOptions } from './gif-align'
import { decodeGif, type DecodedGif } from './gif-decoder'

interface PrepareMessage {
  id: number
  type: 'prepare'
  filePath: string
  gifId: string
  gifName: string
  options: GifAlignOptions
}

interface ClearMessage {
  id: number
  type: 'clear'
}

interface DecodeMessage {
  id: number
  type: 'decode'
  filePath: string
}

type WorkerMessage = PrepareMessage | ClearMessage | DecodeMessage

let cachedPath: string | null = null
let cachedDecoded: DecodedGif | null = null
const MAX_SAMPLE_WIDTH = 960

async function ensureDecoded(filePath: string): Promise<DecodedGif> {
  if (cachedPath === filePath && cachedDecoded) return cachedDecoded
  const buffer = await readFile(filePath)
  const decoded = decodeGif(new Uint8Array(buffer), MAX_SAMPLE_WIDTH)
  cachedPath = filePath
  cachedDecoded = decoded
  return decoded
}

if (parentPort) {
  parentPort.on('message', async (message: WorkerMessage) => {
    try {
      if (message.type === 'clear') {
        cachedPath = null
        cachedDecoded = null
        parentPort!.postMessage({ id: message.id, ok: true })
        return
      }
      if (message.type === 'decode') {
        const decoded = await ensureDecoded(message.filePath)
        parentPort!.postMessage({
          id: message.id,
          ok: true,
          meta: {
            frameCount: decoded.frames.length,
            width: decoded.width,
            height: decoded.height,
            totalDurationMs: decoded.delays.reduce((sum, d) => sum + Math.max(0, d), 0),
          },
        })
        return
      }
      if (message.type !== 'prepare') return
      const decoded = await ensureDecoded(message.filePath)
      const prepared = alignGifToKeyboard(decoded, message.options, message.gifId, message.gifName)
      parentPort!.postMessage({
        id: message.id,
        ok: true,
        prepared,
        meta: {
          frameCount: decoded.frames.length,
          width: decoded.width,
          height: decoded.height,
          totalDurationMs: decoded.delays.reduce((sum, d) => sum + Math.max(0, d), 0),
        },
      })
    } catch (error) {
      parentPort!.postMessage({
        id: (message as { id?: number }).id ?? 0,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  })
}
