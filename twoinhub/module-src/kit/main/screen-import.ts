import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { deflateSync } from 'node:zlib'

import { app, BrowserWindow, dialog, nativeImage } from 'electron'

import type { ScreenGifRangeRequest, ScreenPickResult, ScreenPickFrame } from '@shared/device'

import { decodeGif } from './gif/gif-decoder'

/** 屏幕源位图在导入阶段预缩到 480px 内（2× 目标尺寸）；图层仍保留屏幕外像素，由合成器实时输出 240×135。 */
const MAX_IMPORT_EDGE = 480
const MAX_SCREEN_IMPORT_BYTES = 32 * 1024 * 1024
/** GIF 超过该帧数时必须让用户通过范围窗格截取连续片段。 */
const SCREEN_MAX_GIF_FRAMES = 40
/** Range picker previews are encoded as small PNG data URLs (max edge 240px). */
const GIF_PREVIEW_MAX_EDGE = 240

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function pngCrc32(buffer: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuffer = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(pngCrc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}

/** Minimal RGBA PNG encoder for the GIF range picker previews (Node zlib only). */
function encodeRgbaPng(rgba: Uint8ClampedArray, width: number, height: number): Buffer {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (stride + 1)
    raw[rowOffset] = 0
    const start = y * stride
    raw.set(rgba.subarray(start, start + stride), rowOffset + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** Resize an RGBA frame with nearest-neighbour sampling and encode a small PNG data URL. */
function makeGifPreviewDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const scale = Math.min(1, GIF_PREVIEW_MAX_EDGE / Math.max(width, height))
  let out = rgba
  let outW = width
  let outH = height
  if (scale < 1) {
    outW = Math.max(1, Math.round(width * scale))
    outH = Math.max(1, Math.round(height * scale))
    const resized = new Uint8ClampedArray(outW * outH * 4)
    for (let y = 0; y < outH; y += 1) {
      const sy = Math.min(height - 1, Math.floor(y / scale))
      for (let x = 0; x < outW; x += 1) {
        const sx = Math.min(width - 1, Math.floor(x / scale))
        const si = (sy * width + sx) * 4
        const di = (y * outW + x) * 4
        resized[di] = rgba[si]
        resized[di + 1] = rgba[si + 1]
        resized[di + 2] = rgba[si + 2]
        resized[di + 3] = rgba[si + 3]
      }
    }
    out = resized
  }
  return `data:image/png;base64,${encodeRgbaPng(out, outW, outH).toString('base64')}`
}

/**
 * Pick a screen image / GIF (native dialog, or an explicit path for tests) and
 * decode it into renderer-friendly data. GIFs are composed into full-canvas
 * RGBA frames by the shared main-process decoder (same disposal handling as GIF lighting).
 *
 * Test hook: TWOINHUB_SCREEN_PICK_FILE (legacy BECODING_SCREEN_PICK_FILE is also accepted) can hold a ';'-separated queue of paths so
 * automated probes can exercise the native "导入图片/GIF" buttons without a dialog.
 */
export async function pickScreenImage(
  forcedPath?: string,
  gifRange?: ScreenGifRangeRequest,
  importsDir?: string,
): Promise<ScreenPickResult | null> {
  let filePath = forcedPath
  if (!filePath && !app.isPackaged) {
    const pickEnvKey = process.env['TWOINHUB_SCREEN_PICK_FILE'] !== undefined
      ? 'TWOINHUB_SCREEN_PICK_FILE'
      : 'BECODING_SCREEN_PICK_FILE'
    const queued = process.env[pickEnvKey]
    if (queued) {
      const parts = queued.split(';').filter(Boolean)
      filePath = parts.shift()
      if (parts.length > 0) process.env[pickEnvKey] = parts.join(';')
      else delete process.env[pickEnvKey]
    }
  }

  if (!filePath) {
    const owner = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const result = await dialog.showOpenDialog(owner, {
      title: '选择屏幕图片或 GIF',
      ...(importsDir ? { defaultPath: importsDir } : {}),
      properties: ['openFile'],
      filters: [{ name: '图片或 GIF', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'] }],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    filePath = result.filePaths[0]
  }

  const ext = extname(filePath).toLowerCase()
  if (!MIME_BY_EXT[ext]) {
    throw new Error('仅支持导入 PNG / JPG / WebP / BMP / GIF 图片')
  }
  const info = await stat(filePath)
  if (!info.isFile()) throw new Error('选择的路径不是文件')
  if (info.size > MAX_SCREEN_IMPORT_BYTES) {
    throw new Error('图片或 GIF 超过 32 MB，请压缩后再导入')
  }
  const bytes = await readFile(filePath)
  const fileName = basename(filePath)
  const baseName = basename(filePath, extname(filePath))

  if (ext === '.gif') {
    // 解码阶段就把超大 GIF 限制到 480px 内，避免高分辨率 IPC/解码；渲染进程按源图层保存。
    const decoded = decodeGif(new Uint8Array(bytes), MAX_IMPORT_EDGE)
    const totalFrames = decoded.frames.length
    if (totalFrames === 0) throw new Error('这个 GIF 没有可用的帧')

    if (totalFrames <= SCREEN_MAX_GIF_FRAMES || gifRange) {
      let start = 0
      let count = Math.min(totalFrames, SCREEN_MAX_GIF_FRAMES)
      if (gifRange) {
        start = Math.max(0, Math.min(totalFrames - 1, Math.floor(Number(gifRange.start) || 0)))
        count = Math.max(
          1,
          Math.min(totalFrames - start, Math.min(SCREEN_MAX_GIF_FRAMES, Math.floor(Number(gifRange.count) || 1))),
        )
      }
      const selected: Uint8ClampedArray[] = decoded.frames.slice(start, start + count)
      const frames: ScreenPickFrame[] = selected.map((rgba) => ({
        width: decoded.width,
        height: decoded.height,
        rgbaBase64: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength).toString('base64'),
      }))
      return {
        fileName,
        baseName,
        filePath,
        isGif: true,
        width: decoded.width,
        height: decoded.height,
        totalFrames,
        frames,
        delaysMs: decoded.delays.slice(start, start + count),
      }
    }

    // 超过 40 帧：不一次性把全部原始 RGBA 经 IPC 传给渲染进程，
    // 只回轻量预览帧，用户在范围窗格确认后再按文件路径解出所选片段。
    const previewFrames = decoded.frames.map((frame) =>
      makeGifPreviewDataUrl(frame, decoded.width, decoded.height),
    )
    return {
      fileName,
      baseName,
      filePath,
      isGif: true,
      width: decoded.width,
      height: decoded.height,
      totalFrames,
      rangeRequired: true,
      previewFrames,
      delaysMs: decoded.delays.slice(),
    }
  }

  // 静态图片用 Electron nativeImage 预缩到 MAX_IMPORT_EDGE 内，避免把数 MB 原图
  // 经 IPC 传给渲染进程；不支持的格式回退为原始 data URL。
  const native = nativeImage.createFromPath(filePath)
  if (!native.isEmpty()) {
    const size = native.getSize()
    const resized =
      size.width > MAX_IMPORT_EDGE || size.height > MAX_IMPORT_EDGE
        ? size.width >= size.height
          ? native.resize({ width: MAX_IMPORT_EDGE, quality: 'best' })
          : native.resize({ height: MAX_IMPORT_EDGE, quality: 'best' })
        : native
    const png = resized.toPNG()
    return {
      fileName,
      baseName,
      isGif: false,
      dataUrl: `data:image/png;base64,${png.toString('base64')}`,
    }
  }

  const mime = MIME_BY_EXT[ext] ?? 'image/png'
  return {
    fileName,
    baseName,
    isGif: false,
    dataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
  }
}