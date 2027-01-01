/**
 * Pure TypeScript GIF decoder + frame composer for the Electron main process.
 *
 * This replaces the legacy-side GifLoader/GifComposer pair: the renderer never
 * parses GIF bytes or handles LZW/disposal. It receives already composed,
 * aligned LED frames through IPC.
 */

export interface DecodedGif {
  width: number
  height: number
  /** Full-canvas RGBA frames (row-major). */
  frames: Uint8ClampedArray[]
  /** Per-frame duration in ms (0 = unspecified / fallback). */
  delays: number[]
}

interface RawGifFrame {
  left: number
  top: number
  width: number
  height: number
  pixels: Uint8ClampedArray // RGBA (alpha 0 = transparent)
  disposal: number
  delayMs: number
}

interface GifParseResult {
  width: number
  height: number
  rawFrames: RawGifFrame[]
}

class BufferReader {
  pos = 0
  constructor(private readonly buf: Uint8Array) {}

  get remaining(): number {
    return this.buf.length - this.pos
  }

  u8(): number {
    if (this.pos >= this.buf.length) throw new Error('GIF 数据意外结束')
    return this.buf[this.pos++]
  }

  u16(): number {
    const lo = this.u8()
    const hi = this.u8()
    return lo | (hi << 8)
  }

  bytes(count: number): Uint8Array {
    if (this.pos + count > this.buf.length) throw new Error('GIF 数据意外结束')
    const out = this.buf.subarray(this.pos, this.pos + count)
    this.pos += count
    return out
  }

  /** One size-prefixed data block; size 0 is the terminator. */
  block(): Uint8Array {
    const size = this.u8()
    return size === 0 ? new Uint8Array(0) : this.bytes(size)
  }

  skipBlocks(): void {
    while (this.pos < this.buf.length) {
      const size = this.u8()
      if (size === 0) return
      this.pos += size
      if (this.pos > this.buf.length) throw new Error('GIF 子块越界')
    }
  }

  readBlockChain(): Uint8Array {
    const parts: Uint8Array[] = []
    let total = 0
    while (this.pos < this.buf.length) {
      const size = this.u8()
      if (size === 0) break
      const part = this.bytes(size)
      parts.push(part)
      total += part.length
    }
    const out = new Uint8Array(total)
    let offset = 0
    for (const part of parts) {
      out.set(part, offset)
      offset += part.length
    }
    return out
  }
}

function readColorTable(reader: BufferReader, size: number): Uint8Array {
  return reader.bytes(size * 3)
}

function lzwDecode(minCodeSize: number, data: Uint8Array, pixelCount: number): Uint8Array {
  const clearCode = 1 << minCodeSize
  const endCode = clearCode + 1
  const out = new Uint8Array(pixelCount)
  let outPos = 0
  let codeSize = minCodeSize + 1
  let bitPos = 0
  let nextCode = endCode + 1
  let dictionary: (Uint8Array | undefined)[] = new Array(4096)
  const resetDictionary = () => {
    dictionary = new Array(4096)
    for (let i = 0; i < clearCode; i++) dictionary[i] = Uint8Array.of(i)
    codeSize = minCodeSize + 1
    nextCode = endCode + 1
  }
  resetDictionary()

  const readCode = (): number => {
    const bytePos = bitPos >> 3
    const bitOffset = bitPos & 7
    const b0 = data[bytePos] ?? 0
    const b1 = data[bytePos + 1] ?? 0
    const b2 = data[bytePos + 2] ?? 0
    const value = ((b0 | (b1 << 8) | (b2 << 16)) >> bitOffset) & ((1 << codeSize) - 1)
    bitPos += codeSize
    return value
  }

  let prev: Uint8Array | null = null
  while (bitPos < data.length * 8 && outPos < pixelCount) {
    const code = readCode()
    if (code === clearCode) {
      resetDictionary()
      prev = null
      continue
    }
    if (code === endCode) break

    let entry: Uint8Array | undefined
    if (code < nextCode && dictionary[code]) {
      entry = dictionary[code]
    } else if (code === nextCode && prev) {
      entry = new Uint8Array(prev.length + 1)
      entry.set(prev)
      entry[prev.length] = prev[0]
    } else {
      // Truncated/invalid stream: keep whatever pixels were decoded.
      break
    }

    const take = Math.min(entry.length, pixelCount - outPos)
    for (let i = 0; i < take; i++) out[outPos++] = entry[i]

    if (prev && nextCode < 4096) {
      const next = new Uint8Array(prev.length + 1)
      next.set(prev)
      next[prev.length] = entry[0]
      dictionary[nextCode++] = next
      if (nextCode === 1 << codeSize && codeSize < 12) codeSize++
    }
    prev = entry
  }

  return out
}

function deinterlace(indices: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(indices.length)
  const passes: Array<[number, number]> = [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ]
  let srcRow = 0
  for (const [start, step] of passes) {
    for (let y = start; y < height && srcRow < height; y += step) {
      const from = srcRow * width
      out.set(indices.subarray(from, from + width), y * width)
      srcRow++
    }
  }
  return out
}

function parseGif(buf: Uint8Array): GifParseResult {
  const reader = new BufferReader(buf)
  const header = String.fromCharCode(...reader.bytes(6))
  if (header !== 'GIF87a' && header !== 'GIF89a') throw new Error('不是有效的 GIF 文件')

  const width = reader.u16()
  const height = reader.u16()
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) {
    throw new Error('GIF 画布尺寸无效')
  }
  const packed = reader.u8()
  reader.u8() // background color index
  reader.u8() // pixel aspect ratio

  const gctSize = packed & 0x80 ? 1 << ((packed & 0x07) + 1) : 0
  const globalColorTable = gctSize > 0 ? readColorTable(reader, gctSize) : null

  let pendingDelay = 0
  let pendingDisposal = 0
  let pendingTransparent: number | null = null
  const rawFrames: RawGifFrame[] = []

  while (reader.remaining > 0) {
    const marker = reader.u8()
    if (marker === 0x3b) break // trailer

    if (marker === 0x21) {
      // Extension block
      const label = reader.u8()
      if (label === 0xf9) {
        // Graphic Control Extension
        const first = reader.block()
        if (first.length >= 4) {
          const gcePacked = first[0]
          pendingDisposal = (gcePacked >> 2) & 0x07
          pendingDelay = first[1] | (first[2] << 8)
          pendingTransparent = gcePacked & 0x01 ? first[3] : null
        }
        reader.skipBlocks()
      } else {
        // Application / comment / plain text extensions: skip all sub-blocks.
        reader.skipBlocks()
      }
      continue
    }

    if (marker === 0x2c) {
      // Image descriptor
      const left = reader.u16()
      const top = reader.u16()
      const frameW = reader.u16()
      const frameH = reader.u16()
      const descPacked = reader.u8()
      if (frameW <= 0 || frameH <= 0 || left + frameW > width || top + frameH > height) {
        throw new Error('GIF 帧尺寸超出画布')
      }

      const lctFlag = descPacked & 0x80
      const interlaced = (descPacked & 0x40) !== 0
      const lctSize = lctFlag ? 1 << ((descPacked & 0x07) + 1) : 0
      const localColorTable = lctFlag ? readColorTable(reader, lctSize) : null
      const palette = localColorTable ?? globalColorTable
      if (!palette) throw new Error('GIF 缺少调色板')

      const minCodeSize = reader.u8()
      if (minCodeSize < 2 || minCodeSize > 11) throw new Error('GIF LZW 参数无效')
      const lzwData = reader.readBlockChain()
      let indices = lzwDecode(minCodeSize, lzwData, frameW * frameH)
      if (interlaced) indices = deinterlace(indices, frameW, frameH)

      const pixels = new Uint8ClampedArray(frameW * frameH * 4)
      for (let i = 0; i < frameW * frameH; i++) {
        const idx = indices[i]
        if (pendingTransparent !== null && idx === pendingTransparent) continue
        const p = idx * 3
        if (p + 2 >= palette.length) continue
        const o = i * 4
        pixels[o] = palette[p]
        pixels[o + 1] = palette[p + 1]
        pixels[o + 2] = palette[p + 2]
        pixels[o + 3] = 255
      }

      rawFrames.push({
        left,
        top,
        width: frameW,
        height: frameH,
        pixels,
        disposal: pendingDisposal,
        delayMs: pendingDelay <= 1 ? 0 : pendingDelay * 10,
      })
      pendingDelay = 0
      pendingDisposal = 0
      pendingTransparent = null
      continue
    }

    // Unknown marker: stop rather than scanning arbitrary bytes.
    break
  }

  return { width, height, rawFrames }
}

function composeFrames(parsed: GifParseResult): DecodedGif {
  const { width, height, rawFrames } = parsed
  let canvas = new Uint8ClampedArray(width * height * 4)
  const frames: Uint8ClampedArray[] = []
  const delays: number[] = []

  for (const raw of rawFrames) {
    const snapshot = raw.disposal === 3 ? new Uint8ClampedArray(canvas) : null

    for (let y = 0; y < raw.height; y++) {
      const dy = raw.top + y
      if (dy < 0 || dy >= height) continue
      for (let x = 0; x < raw.width; x++) {
        const dx = raw.left + x
        if (dx < 0 || dx >= width) continue
        const si = (y * raw.width + x) * 4
        const alpha = raw.pixels[si + 3]
        if (alpha === 0) continue
        const di = (dy * width + dx) * 4
        if (alpha === 255) {
          canvas[di] = raw.pixels[si]
          canvas[di + 1] = raw.pixels[si + 1]
          canvas[di + 2] = raw.pixels[si + 2]
          canvas[di + 3] = 255
        } else {
          const a = alpha / 255
          const da = canvas[di + 3] / 255
          const outA = a + da * (1 - a)
          if (outA <= 0) continue
          for (let c = 0; c < 3; c++) {
            const sc = raw.pixels[si + c] / 255
            const dc = canvas[di + c] / 255
            canvas[di + c] = Math.round(((sc * a + dc * da * (1 - a)) / outA) * 255)
          }
          canvas[di + 3] = Math.round(outA * 255)
        }
      }
    }

    frames.push(new Uint8ClampedArray(canvas))
    delays.push(raw.delayMs)

    if (raw.disposal === 2) {
      for (let y = Math.max(0, raw.top); y < Math.min(height, raw.top + raw.height); y++) {
        const start = (y * width + Math.max(0, raw.left)) * 4
        const count = (Math.min(width, raw.left + raw.width) - Math.max(0, raw.left)) * 4
        if (count > 0) canvas.fill(0, start, start + count)
      }
    } else if (raw.disposal === 3 && snapshot) {
      canvas = snapshot
    }
  }

  return { width, height, frames, delays }
}

function downscaleFrames(decoded: DecodedGif, maxWidth: number): DecodedGif {
  if (decoded.width <= maxWidth) return decoded
  const scale = maxWidth / decoded.width
  const w = Math.max(2, Math.round(decoded.width * scale))
  const h = Math.max(2, Math.round(decoded.height * scale))
  const frames = decoded.frames.map((src) => {
    const target = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      const sy0 = Math.floor(y / scale)
      const sy1 = Math.min(decoded.height, Math.max(sy0 + 1, Math.floor((y + 1) / scale)))
      for (let x = 0; x < w; x++) {
        const sx0 = Math.floor(x / scale)
        const sx1 = Math.min(decoded.width, Math.max(sx0 + 1, Math.floor((x + 1) / scale)))
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        let n = 0
        for (let sy = sy0; sy < sy1; sy++) {
          for (let sx = sx0; sx < sx1; sx++) {
            const i = (sy * decoded.width + sx) * 4
            r += src[i]
            g += src[i + 1]
            b += src[i + 2]
            a += src[i + 3]
            n++
          }
        }
        if (n === 0) n = 1
        const o = (y * w + x) * 4
        target[o] = Math.round(r / n)
        target[o + 1] = Math.round(g / n)
        target[o + 2] = Math.round(b / n)
        target[o + 3] = Math.round(a / n)
      }
    }
    return target
  })
  return { width: w, height: h, frames, delays: decoded.delays }
}

export function decodeGif(buffer: Uint8Array, maxWidth = 960): DecodedGif {
  if (buffer.length < 13) throw new Error('GIF 文件过小')
  const parsed = parseGif(buffer)
  if (parsed.rawFrames.length === 0) throw new Error('GIF 中没有可解码的帧')
  const limit = 1200
  if (parsed.rawFrames.length > limit) {
    parsed.rawFrames.length = limit
  }
  const decoded = composeFrames(parsed)
  return maxWidth > 0 ? downscaleFrames(decoded, maxWidth) : decoded
}
