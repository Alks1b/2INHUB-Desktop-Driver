import {
  SCREEN_HEIGHT,
  SCREEN_MAX_FRAMES,
  SCREEN_WIDTH,
  type ScreenAnimation,
  type ScreenConfig,
  type ScreenFrame,
  type ScreenLayer,
} from '@shared/config'
import type { ScreenPickResult } from '@shared/device'

export const SCREEN_PLAYBACK_OPTIONS: { value: ScreenConfig['playback']; label: string; hint: string }[] = [
  { value: 'loop', label: '循环播放', hint: '帧序列循环播放（一直循环）' },
  { value: 'once', label: '播放一次', hint: '播放一轮后停在末帧' },
  { value: 'holdLast', label: '停在末帧', hint: '只显示最后一帧并保持' },
]

let screenIdSeq = 0
function screenId(prefix: string): string {
  screenIdSeq += 1
  return `${prefix}-${Date.now().toString(36)}-${screenIdSeq}`
}

export function newScreenFrameId(): string {
  return screenId('frame')
}

export function newScreenLayerId(): string {
  return screenId('layer')
}

export function newScreenAnimationId(): string {
  return screenId('anim')
}

export type ScreenFitMode = 'cover' | 'contain'

/**
 * 旧版 ScreenLayer.FitCover/FitContain + Center 的结果（x/y 为左上角设计像素坐标）。
 */
export function fitLayerPlacement(
  width: number,
  height: number,
  mode: ScreenFitMode,
): { scale: number; x: number; y: number } {
  const sw = Math.max(1, width)
  const sh = Math.max(1, height)
  const scale =
    mode === 'cover'
      ? Math.max(SCREEN_WIDTH / sw, SCREEN_HEIGHT / sh)
      : Math.min(SCREEN_WIDTH / sw, SCREEN_HEIGHT / sh)
  return {
    scale,
    x: (SCREEN_WIDTH - sw * scale) / 2,
    y: (SCREEN_HEIGHT - sh * scale) / 2,
  }
}

/**
 * legacy ScreenCompositor frame-index selection:
 * frame.LayerFrameIndex (>=0) wins; otherwise holdLast mode (2) uses the longest
 * layer sequence's last frame, every other mode uses index 0.
 */
export function screenFrameLayerIndex(
  frame: ScreenFrame,
  playback: ScreenConfig['playback'],
): number {
  if (typeof frame.layerFrameIndex === 'number' && frame.layerFrameIndex >= 0) {
    return frame.layerFrameIndex
  }
  if (playback === 'holdLast') {
    let max = 1
    for (const layer of frame.layers) {
      max = Math.max(max, layer.frames?.length ?? 1)
    }
    return Math.max(0, max - 1)
  }
  return 0
}

/**
 * legacy ScreenLayer.SourceAt(index, holdLast): multi-frame layers clamp to the last
 * frame when holdLast (playback once / holdLast), otherwise wrap modulo.
 */
export function screenLayerImageAt(
  layer: ScreenLayer,
  frame: ScreenFrame,
  playback: ScreenConfig['playback'],
): string | undefined {
  const list = layer.frames && layer.frames.length > 0 ? layer.frames : null
  if (!list) return layer.dataUrl
  if (layer.type === 'text') return layer.dataUrl
  const index = screenFrameLayerIndex(frame, playback)
  const holdLast = playback !== 'loop'
  const resolved = holdLast
    ? Math.max(0, Math.min(list.length - 1, index))
    : ((index % list.length) + list.length) % list.length
  return list[resolved] ?? layer.dataUrl
}

/** legacy BaseFrameCount: selected base layer's frame count, else the longest layer. */
export function screenBaseFrameCount(screen: ScreenConfig): number {
  const selected =
    screen.frames.find((frame) => frame.id === screen.selectedFrameId) ??
    screen.frames[screen.frames.length - 1]
  if (!selected || selected.layers.length === 0) return 1
  const baseIndex = screen.baseLayerIndex ?? 0
  if (baseIndex > 0 && baseIndex <= selected.layers.length) {
    return Math.max(1, selected.layers[baseIndex - 1].frames?.length ?? 1)
  }
  let max = 1
  for (const layer of selected.layers) {
    max = Math.max(max, layer.frames?.length ?? 1)
  }
  return Math.max(1, max)
}

/** Firmware pacing constants (see SendScreenFramesAsync: 127 pages per frame, ~70ms per page). */
export const SCREEN_SEND_PAGES_PER_FRAME = 127
export const SCREEN_SEND_PAGE_DELAY_MS = 70
/**
 * Effective per-page wall time on hardware: 70 ms inter-page delay + ~47 ms
 * 520-byte feature write + Windows timer granularity. Observed ~133 ms/page.
 */
export const SCREEN_SEND_PAGE_EFFECTIVE_MS = 130

export interface ScreenSendPlan {
  frames: ScreenFrame[]
  baseFrameCount: number
  cappedAt40: boolean
  limitedByBase: boolean
  modeAdjusted: boolean
  collapsedIdentical: boolean
}

/**
 * Frames actually uploaded — mirrors 旧版 SendScreenAsync plus safe optimizations:
 * 1) cap at 40, 2) limit by BaseFrameCount (基准图层), 3) holdLast sends only the
 * last frame, 4) once appends the last frame so the firmware holds it,
 * 5) collapse multiple visually identical frames into one frame (same result, much faster).
 */
export function getScreenSendPlan(screen: ScreenConfig): ScreenSendPlan {
  const all = screen.frames.filter(Boolean)
  const cappedAt40 = all.length > SCREEN_MAX_FRAMES
  let frames = all.slice(0, SCREEN_MAX_FRAMES)
  if (frames.length === 0) {
    return {
      frames: [],
      baseFrameCount: 0,
      cappedAt40,
      limitedByBase: false,
      modeAdjusted: false,
      collapsedIdentical: false,
    }
  }
  const baseFrameCount = Math.min(SCREEN_MAX_FRAMES, screenBaseFrameCount(screen))
  let limitedByBase = false
  if (baseFrameCount > 0 && frames.length > baseFrameCount) {
    frames = frames.slice(0, baseFrameCount)
    limitedByBase = true
  }
  let modeAdjusted = false
  if (screen.playback === 'holdLast') {
    frames = [frames[frames.length - 1]]
    modeAdjusted = true
  } else if (screen.playback === 'once' && frames.length < SCREEN_MAX_FRAMES) {
    // 末尾重复一帧，固件播完后会停在最后一帧。
    frames = [...frames, frames[frames.length - 1]]
    modeAdjusted = true
  }
  const firstPixels = frames[0]?.pixels
  const collapsedIdentical =
    frames.length > 1 && Boolean(firstPixels) && frames.every((frame) => frame.pixels === firstPixels)
  if (collapsedIdentical) {
    frames = [frames[0]]
  }
  return {
    frames,
    baseFrameCount,
    cappedAt40,
    limitedByBase,
    modeAdjusted,
    collapsedIdentical,
  }
}

export function prepareScreenSendFrames(screen: ScreenConfig): ScreenFrame[] {
  return getScreenSendPlan(screen).frames
}

/** Conservative estimate of the firmware upload time for the confirmation modal. */
export function estimateScreenSendMs(frameCount: number, intervalMs: number): number {
  if (frameCount <= 0) return 0
  // 126 inter-page gaps + between-frame interval + small HID/control overhead.
  // Use the observed effective page cost (delay + feature write) so the estimate
  // doesn't under-report by ~2x against real hardware.
  return (
    frameCount * (SCREEN_SEND_PAGES_PER_FRAME - 1) * SCREEN_SEND_PAGE_EFFECTIVE_MS +
    Math.max(0, frameCount - 1) * Math.max(0, intervalMs) +
    frameCount * 180 +
    200
  )
}

/** True when a layer frame still lacks composed pixels and at least one source image is not loaded. */
export function hasUnresolvedScreenLayers(
  frame: ScreenFrame,
  playback: ScreenConfig['playback'],
): boolean {
  if (!frame.layers || frame.layers.length === 0) return false
  if (frame.pixels) return false
  return frame.layers.some((layer) => {
    if (!layer.visible || layer.type === 'text') return false
    const src = screenLayerImageAt(layer, frame, playback)
    return !src || !resolvedScreenImages.has(src)
  })
}

/* ------------------------------------------------------------------ */
/*  Source images: cached decode + 240x135 legacy-style compositor        */
/* ------------------------------------------------------------------ */

const imageCache = new Map<string, Promise<HTMLImageElement>>()
const resolvedScreenImages = new Map<string, HTMLImageElement>()

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(dataUrl)
  if (cached) return cached
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      resolvedScreenImages.set(dataUrl, img)
      resolve(img)
    }
    img.onerror = () => reject(new Error('图片图层加载失败'))
    img.src = dataUrl
  })
  imageCache.set(dataUrl, promise)
  return promise
}

export async function preloadScreenImages(urls: Iterable<string>): Promise<void> {
  const unique = new Set<string>()
  for (const url of urls) if (url) unique.add(url)
  await Promise.all([...unique].map((url) => loadImage(url).catch(() => undefined)))
}

export function collectFrameSourceUrls(frame: ScreenFrame): string[] {
  const urls: string[] = []
  for (const layer of frame.layers) {
    if (layer.frames && layer.frames.length > 0) urls.push(...layer.frames)
    else if (layer.dataUrl) urls.push(layer.dataUrl)
  }
  return urls
}

let blankPixelsCache: string | null = null

/** 240×135 全黑合成帧（旧版 ScreenCompositor 的空画面结果）。 */
export function blankScreenPixels(): string {
  if (blankPixelsCache) return blankPixelsCache
  const canvas = document.createElement('canvas')
  canvas.width = SCREEN_WIDTH
  canvas.height = SCREEN_HEIGHT
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
  }
  blankPixelsCache = canvas.toDataURL('image/png')
  return blankPixelsCache
}

/**
 * 旧版 ScreenCompositor.RenderBgra 的前端等价实现（同步，要求源图已 preload）：
 * 黑底/背景 → 依次绘制可见图层（左上角坐标 X/Y × 自然像素尺寸 × Scale）→ 240×135 PNG。
 * 返回 null 表示有源图尚未加载，需要先 preloadScreenImages。
 */
/**
 * Draw one composed 240×135 frame into an existing 2D context (legacy ScreenCompositor.RenderBgra):
 * black/background base → visible layers bottom-to-top. Returns false without touching the
 * context when a visible layer source bitmap has not been decoded yet.
 */
function renderScreenFrame(
  ctx: CanvasRenderingContext2D,
  frame: ScreenFrame,
  playback: ScreenConfig['playback'],
): boolean {
  if (!frame.layers || frame.layers.length === 0) return false
  const drawList: Array<{ layer: ScreenLayer; img: HTMLImageElement }> = []
  for (const layer of frame.layers) {
    if (!layer.visible) continue
    if (layer.type === 'text') continue
    const src = screenLayerImageAt(layer, frame, playback)
    if (!src) continue
    const img = resolvedScreenImages.get(src)
    if (!img) return false
    drawList.push({ layer, img })
  }
  ctx.save()
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
  if (frame.background && frame.background !== '#000000' && frame.background !== '#000') {
    try {
      drawBackground(ctx, frame.background)
    } catch {
      // Keep black base if legacy background CSS cannot be parsed.
    }
  }
  for (const { layer, img } of drawList) {
    const sw = layer.width ?? img.naturalWidth ?? 1
    const sh = layer.height ?? img.naturalHeight ?? 1
    ctx.save()
    ctx.translate(layer.x, layer.y)
    ctx.scale(layer.scale || 1, layer.scale || 1)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, sw, sh)
    ctx.restore()
  }
  ctx.restore()
  return true
}

/**
 * Live preview path: draw the frame's layers straight into a 240×135 canvas, skipping the
 * PNG data-URL round trip (used by the screen preview while dragging a layer).
 */
export function drawScreenFrameToCanvas(
  canvas: HTMLCanvasElement,
  frame: ScreenFrame,
  playback: ScreenConfig['playback'],
): boolean {
  if (!frame.layers || frame.layers.length === 0) return false
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  return renderScreenFrame(ctx, frame, playback)
}

export function composeFrameToDataUrlSync(
  frame: ScreenFrame,
  playback: ScreenConfig['playback'],
): string | null {
  if (!frame.layers || frame.layers.length === 0) return frame.pixels ?? null
  const canvas = document.createElement('canvas')
  canvas.width = SCREEN_WIDTH
  canvas.height = SCREEN_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  if (!renderScreenFrame(ctx, frame, playback)) return null
  return canvas.toDataURL('image/png')
}

export async function composeFrameToDataUrl(
  frame: ScreenFrame,
  playback: ScreenConfig['playback'],
): Promise<string> {
  if (!frame.layers || frame.layers.length === 0) return frame.pixels ?? blankScreenPixels()
  await preloadScreenImages(collectFrameSourceUrls(frame))
  return composeFrameToDataUrlSync(frame, playback) ?? frame.pixels ?? blankScreenPixels()
}

/* ------------------------------------------------------------------ */
/*  Image / GIF import (source-resolution layers, legacy model)           */
/* ------------------------------------------------------------------ */

export interface PreparedScreenImport {
  baseName: string
  isGif: boolean
  /** 源分辨率帧（GIF 每帧 PNG / 静态图 dataURL），保持屏幕外像素完整 */
  dataUrls: string[]
  /** 源位图自然像素尺寸 */
  width: number
  height: number
  intervalMs?: number
}

function decodeRgbaBase64(rgbaBase64: string): Uint8ClampedArray<ArrayBuffer> {
  const binary = atob(rgbaBase64)
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8ClampedArray(buffer)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Convert the main-process picker result into source-resolution PNG data URLs. */
export async function prepareScreenImport(picked: ScreenPickResult): Promise<PreparedScreenImport> {
  if (picked.isGif && picked.frames && picked.frames.length > 0) {
    const frames = picked.frames.slice(0, SCREEN_MAX_FRAMES)
    const dataUrls: string[] = []
    for (const frame of frames) {
      const bytes = decodeRgbaBase64(frame.rgbaBase64)
      const source = document.createElement('canvas')
      source.width = frame.width
      source.height = frame.height
      const sourceCtx = source.getContext('2d')
      if (!sourceCtx) throw new Error('无法创建 GIF 帧画布')
      sourceCtx.putImageData(new ImageData(bytes, frame.width, frame.height), 0, 0)
      dataUrls.push(source.toDataURL('image/png'))
    }
    const delays = (picked.delaysMs ?? [])
      .slice(0, frames.length)
      .filter((value) => typeof value === 'number' && value > 0)
    const intervalMs =
      delays.length > 0
        ? Math.max(20, Math.min(2000, Math.round(delays.reduce((a, b) => a + b, 0) / delays.length)))
        : undefined
    await preloadScreenImages(dataUrls)
    return {
      baseName: picked.baseName,
      isGif: true,
      dataUrls,
      width: frames[0].width || picked.width || SCREEN_WIDTH,
      height: frames[0].height || picked.height || SCREEN_HEIGHT,
      intervalMs,
    }
  }
  if (!picked.dataUrl) throw new Error('没有可用图片')
  const img = await loadImage(picked.dataUrl)
  return {
    baseName: picked.baseName,
    isGif: false,
    dataUrls: [picked.dataUrl],
    width: img.naturalWidth || 1,
    height: img.naturalHeight || 1,
  }
}

/* ------------------------------------------------------------------ */
/*  legacy ScreenLayer.Rotate (90° bitmap rotation) + legacy migration    */
/* ------------------------------------------------------------------ */

export async function rotateLayerImages(
  urls: string[],
  degrees: number,
): Promise<{ dataUrls: string[]; width: number; height: number }> {
  const deg = ((Math.round(degrees / 90) * 90) % 360 + 360) % 360
  const out: string[] = []
  let width = 0
  let height = 0
  for (const url of urls) {
    const img = await loadImage(url)
    const sw = img.naturalWidth || 1
    const sh = img.naturalHeight || 1
    const odd = deg === 90 || deg === 270
    const cw = odd ? sh : sw
    const ch = odd ? sw : sh
    const canvas = document.createElement('canvas')
    canvas.width = cw
    canvas.height = ch
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法旋转图层')
    if (deg === 90) {
      ctx.translate(cw, 0)
      ctx.rotate(Math.PI / 2)
    } else if (deg === 180) {
      ctx.translate(cw, ch)
      ctx.rotate(Math.PI)
    } else if (deg === 270) {
      ctx.translate(0, ch)
      ctx.rotate(-Math.PI / 2)
    }
    ctx.drawImage(img, 0, 0, sw, sh)
    out.push(canvas.toDataURL('image/png'))
    width = cw
    height = ch
  }
  await preloadScreenImages(out)
  return { dataUrls: out, width, height }
}

async function applyAlphaToUrls(urls: string[], opacity: number): Promise<string[]> {
  if (opacity >= 0.999) return urls
  const out: string[] = []
  for (const url of urls) {
    const img = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth || 1
    canvas.height = img.naturalHeight || 1
    const ctx = canvas.getContext('2d')
    if (!ctx) return urls
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity))
    ctx.drawImage(img, 0, 0)
    out.push(canvas.toDataURL('image/png'))
  }
  await preloadScreenImages(out)
  return out
}

function legacyRotationDegrees(rotation: number | undefined): 0 | 90 | 180 | 270 {
  const r = ((Math.round((rotation ?? 0) / 90) * 90) % 360 + 360) % 360
  return (r === 90 || r === 180 || r === 270 ? r : 0) as 0 | 90 | 180 | 270
}

async function migrateLegacyTextLayer(layer: ScreenLayer): Promise<ScreenLayer | null> {
  const text = layer.text ?? ''
  if (!text) return null
  const fontSize = Math.max(4, layer.fontSize ?? 16)
  const font = `${fontSize >= 20 ? 600 : 500} ${fontSize}px MiSans, "Microsoft YaHei", "PingFang SC", sans-serif`
  const measureCanvas = document.createElement('canvas')
  const measureCtx = measureCanvas.getContext('2d')
  if (!measureCtx) return null
  measureCtx.font = font
  const textWidth = Math.max(1, Math.ceil(measureCtx.measureText(text).width) + 2)
  const textHeight = Math.max(1, Math.ceil(fontSize * 1.25))
  const canvas = document.createElement('canvas')
  canvas.width = textWidth
  canvas.height = textHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = layer.color || '#f2f2f2'
  ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity ?? 1))
  ctx.fillText(text, textWidth / 2, textHeight / 2)
  const dataUrl = canvas.toDataURL('image/png')
  await preloadScreenImages([dataUrl])
  const scale = layer.scale || 1
  const cx = layer.x * SCREEN_WIDTH
  const cy = layer.y * SCREEN_HEIGHT
  return {
    id: layer.id,
    name: layer.name || '文字',
    type: 'image',
    visible: layer.visible !== false,
    x: cx - (textWidth * scale) / 2,
    y: cy - (textHeight * scale) / 2,
    scale,
    dataUrl,
    width: textWidth,
    height: textHeight,
  }
}

async function migrateLegacyLayer(layer: ScreenLayer): Promise<ScreenLayer | null> {
  if (layer.type === 'text') return migrateLegacyTextLayer(layer)
  const srcUrls =
    layer.frames && layer.frames.length > 0
      ? layer.frames
      : layer.dataUrl
        ? [layer.dataUrl]
        : []
  if (srcUrls.length === 0) return null
  const first = await loadImage(srcUrls[0])
  let width = layer.width ?? first.naturalWidth ?? SCREEN_WIDTH
  let height = layer.height ?? first.naturalHeight ?? SCREEN_HEIGHT
  let urls = srcUrls
  const rotation = legacyRotationDegrees(layer.rotation)
  if (rotation !== 0) {
    const rotated = await rotateLayerImages(srcUrls, rotation)
    urls = rotated.dataUrls
    width = rotated.width
    height = rotated.height
  } else {
    await preloadScreenImages(urls)
  }
  const opacity = layer.opacity ?? 1
  if (opacity < 0.999) urls = await applyAlphaToUrls(urls, opacity)
  const scale = layer.scale || 1
  const cx = layer.x * SCREEN_WIDTH
  const cy = layer.y * SCREEN_HEIGHT
  const isMulti = Boolean(layer.frames && layer.frames.length > 1)
  return {
    id: layer.id,
    name: layer.name || '图层',
    type: 'image',
    visible: layer.visible !== false,
    x: cx - (width * scale) / 2,
    y: cy - (height * scale) / 2,
    scale,
    dataUrl: urls[0],
    frames: isMulti ? urls : undefined,
    width,
    height,
  }
}

async function migrateLegacyFrames(
  frames: ScreenFrame[],
): Promise<{ frames: ScreenFrame[]; changed: boolean }> {
  const sourceLayers = new Map<string, ScreenLayer>()
  for (const frame of frames) {
    for (const layer of frame.layers) {
      if (!sourceLayers.has(layer.id)) sourceLayers.set(layer.id, layer)
    }
  }
  const migrated = new Map<string, ScreenLayer>()
  for (const [id, layer] of sourceLayers) {
    try {
      const result = await migrateLegacyLayer(layer)
      if (result) migrated.set(id, result)
    } catch {
      // Keep broken layer untouched; it will be ignored by compositor.
    }
  }
  return {
    frames: frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) => migrated.get(layer.id) ?? layer),
    })),
    changed: migrated.size > 0,
  }
}

/**
 * 旧版配置迁移（version < 2）：
 * - 归一化中心 + 旋转/透明度 → 旧版 左上角坐标 + 源位图（90° 旋转像素化、透明度烘焙）；
 * - 旧文字图层栅格化为透明 PNG 图层；
 * - 动画库保存的帧转为只含合成像素的 240×135 帧；
 * - 保证每帧都有 pixels（由 旧版 图层合成器生成 240×135 输出）。
 */
export async function migrateScreenModelIfNeeded(
  screen: ScreenConfig,
): Promise<{ screen: ScreenConfig; changed: boolean }> {
  let changed = false
  let frames = screen.frames
  let library = screen.library ?? []

  if (screen.version !== 2) {
    changed = true
    const migrated = await migrateLegacyFrames(frames)
    frames = migrated.frames
    if (library.length > 0) {
      const nextLibrary: ScreenAnimation[] = []
      for (const animation of library) {
        const mig = await migrateLegacyFrames(animation.frames)
        const pixelFrames: ScreenFrame[] = []
        for (const frame of mig.frames) {
          const pixels =
            frame.layers.length > 0
              ? await composeFrameToDataUrl(frame, screen.playback)
              : frame.pixels ?? blankScreenPixels()
          pixelFrames.push({
            ...frame,
            layers: [],
            pixels,
            layerFrameIndex: -1,
          })
        }
        nextLibrary.push({ ...animation, frames: pixelFrames })
      }
      library = nextLibrary
    }
  }

  const preloadedFrames: ScreenFrame[] = []
  let pixelsChanged = false
  for (const frame of frames) {
    if (frame.layers.length > 0) {
      // 源位图缓存只在渲染进程内存里：每次打开页面 / 重载配置后都要重新解码，
      // 即使 v2 帧已有 pixels（否则拖拽/缩放/旋转合成时拿不到源图，静默不更新）。
      await preloadScreenImages(collectFrameSourceUrls(frame))
      if (!frame.pixels || screen.version !== 2) {
        const pixels = composeFrameToDataUrlSync(frame, screen.playback) ?? blankScreenPixels()
        preloadedFrames.push({ ...frame, pixels })
        pixelsChanged = true
      } else {
        preloadedFrames.push(frame)
      }
    } else if (!frame.pixels) {
      preloadedFrames.push({ ...frame, pixels: blankScreenPixels() })
      pixelsChanged = true
    } else {
      preloadedFrames.push(frame)
    }
  }

  const normalized = await normalizeSharedStaticLayers(
    preloadedFrames,
    screen.selectedFrameId,
    screen.playback,
  )
  if (normalized.changed) {
    pixelsChanged = true
  }

  return {
    screen: { ...screen, version: 2, frames: normalized.frames, library },
    changed: changed || pixelsChanged,
  }
}

const staticFingerprintCache = new Map<string, Promise<string | null>>()

/**
 * Rotation-invariant source fingerprint for a static image: 16×16 samples of the raw
 * pixels at all four 90° orientations, keeping the smallest hash. Two copies of the
 * same picture (including one that was rotated by the old per-frame editing bug)
 * produce the same fingerprint.
 */
function imageRotationFingerprint(img: HTMLImageElement): string | null {
  const w = img.naturalWidth || 0
  const h = img.naturalHeight || 0
  if (w <= 0 || h <= 0) return null
  let data: Uint8ClampedArray
  try {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, w, h)
    data = ctx.getImageData(0, 0, w, h).data
  } catch {
    return null
  }
  const GRID = 16
  let best: string | null = null
  for (let rot = 0; rot < 4; rot += 1) {
    const rotW = rot % 2 === 0 ? w : h
    const rotH = rot % 2 === 0 ? h : w
    let hash = 2166136261 >>> 0
    for (let gy = 0; gy < GRID; gy += 1) {
      for (let gx = 0; gx < GRID; gx += 1) {
        const rx = Math.min(rotW - 1, Math.floor(((gx + 0.5) * rotW) / GRID))
        const ry = Math.min(rotH - 1, Math.floor(((gy + 0.5) * rotH) / GRID))
        let sx = rx
        let sy = ry
        if (rot === 1) {
          sx = ry
          sy = h - 1 - rx
        } else if (rot === 2) {
          sx = w - 1 - rx
          sy = h - 1 - ry
        } else if (rot === 3) {
          sx = w - 1 - ry
          sy = rx
        }
        const i = (sy * w + sx) * 4
        hash = Math.imul(hash ^ data[i], 16777619) >>> 0
        hash = Math.imul(hash ^ data[i + 1], 16777619) >>> 0
        hash = Math.imul(hash ^ data[i + 2], 16777619) >>> 0
        hash = Math.imul(hash ^ data[i + 3], 16777619) >>> 0
      }
    }
    const text = hash.toString(16).padStart(8, '0')
    if (best === null || text < best) best = text
  }
  return `${Math.min(w, h)}x${Math.max(w, h)}:${best}`
}

function staticLayerFingerprint(layer: ScreenLayer): Promise<string | null> {
  if (layer.type !== 'image') return Promise.resolve(null)
  if (layer.frames && layer.frames.length > 1) return Promise.resolve(null)
  if (!layer.dataUrl) return Promise.resolve(null)
  const cacheKey = `${layer.dataUrl}|${layer.width ?? ''}x${layer.height ?? ''}`
  const cached = staticFingerprintCache.get(cacheKey)
  if (cached) return cached
  const promise = loadImage(layer.dataUrl)
    .then((img) => imageRotationFingerprint(img))
    .catch(() => null)
  staticFingerprintCache.set(cacheKey, promise)
  return promise
}

function sameLayerState(a: ScreenLayer, b: ScreenLayer): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.x === b.x &&
    a.y === b.y &&
    a.scale === b.scale &&
    a.visible === b.visible &&
    a.width === b.width &&
    a.height === b.height &&
    a.dataUrl === b.dataUrl
  )
}

/**
 * 旧版本展开时间轴时会给原有静态图层逐帧复制出新 id，导致在当前帧移动/旋转/缩放静态图片
 * 只改到当前帧。旧版 同一次导入的静态图层在所有帧共享同一实例，这里按源图（允许 90°
 * 旋转差异）把静态图层归并到同一个 id，并以当前选中帧的参数为准同步到其它帧。
 */
async function normalizeSharedStaticLayers(
  frames: ScreenFrame[],
  selectedFrameId: string,
  playback: ScreenConfig['playback'],
): Promise<{ frames: ScreenFrame[]; changed: boolean }> {
  if (frames.length <= 1) return { frames, changed: false }
  const keysByFrame: Array<Array<string | null>> = []
  for (const frame of frames) {
    keysByFrame.push(await Promise.all(frame.layers.map((layer) => staticLayerFingerprint(layer))))
  }
  // A frame carrying the same picture twice is ambiguous (two independent static layers):
  // leave those keys untouched instead of collapsing both layers onto one id.
  const ambiguousKeys = new Set<string>()
  for (const keys of keysByFrame) {
    const seen = new Set<string>()
    for (const key of keys) {
      if (!key) continue
      if (seen.has(key)) ambiguousKeys.add(key)
      seen.add(key)
    }
  }
  const canonicalByKey = new Map<string, ScreenLayer>()
  const frameOrder = frames
    .map((_, index) => index)
    .sort((a, b) => {
      const sa = frames[a].id === selectedFrameId ? 0 : 1
      const sb = frames[b].id === selectedFrameId ? 0 : 1
      return sa - sb || a - b
    })
  for (const frameIndex of frameOrder) {
    const frame = frames[frameIndex]
    const keys = keysByFrame[frameIndex]
    for (let layerIndex = 0; layerIndex < frame.layers.length; layerIndex += 1) {
      const key = keys[layerIndex]
      if (!key || ambiguousKeys.has(key)) continue
      if (!canonicalByKey.has(key)) canonicalByKey.set(key, frame.layers[layerIndex])
    }
  }
  let changed = false
  const nextFrames = frames.map((frame, frameIndex) => {
    const keys = keysByFrame[frameIndex]
    let frameChanged = false
    const nonNormalizedIds = new Set<string>()
    for (let layerIndex = 0; layerIndex < frame.layers.length; layerIndex += 1) {
      const key = keys[layerIndex]
      if (!key || ambiguousKeys.has(key)) nonNormalizedIds.add(frame.layers[layerIndex].id)
    }
    const layers = frame.layers.map((layer, layerIndex) => {
      const key = keys[layerIndex]
      if (!key || ambiguousKeys.has(key)) return layer
      const canonical = canonicalByKey.get(key)
      if (!canonical) return layer
      // Never steal an id already owned by an unrelated layer in this frame.
      if (canonical.id !== layer.id && nonNormalizedIds.has(canonical.id)) return layer
      if (sameLayerState(layer, canonical)) return layer
      frameChanged = true
      return {
        ...layer,
        id: canonical.id,
        name: canonical.name,
        x: canonical.x,
        y: canonical.y,
        scale: canonical.scale,
        visible: canonical.visible,
        width: canonical.width,
        height: canonical.height,
        dataUrl: canonical.dataUrl,
        frames: undefined,
      }
    })
    if (!frameChanged) return frame
    changed = true
    const pixels =
      layers.length > 0 ? composeFrameToDataUrlSync({ ...frame, layers }, playback) : frame.pixels
    return { ...frame, layers, pixels: pixels ?? frame.pixels }
  })
  return { frames: nextFrames, changed }
}

/** legacy SendScreenTestAsync: left red / middle green / right blue vertical bars. */
export function createScreenTestBarBase64(): string {
  const out = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT * 2)
  for (let y = 0; y < SCREEN_HEIGHT; y += 1) {
    for (let x = 0; x < SCREEN_WIDTH; x += 1) {
      let r = 0
      let g = 0
      let b = 0
      if (x < 80) r = 255
      else if (x < 160) g = 255
      else b = 255
      const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
      const i = (y * SCREEN_WIDTH + x) * 2
      out[i] = (v >> 8) & 0xff
      out[i + 1] = v & 0xff
    }
  }
  return bytesToBase64(out)
}

/* ------------------------------------------------------------------ */
/*  CSS gradient parser (legacy backgrounds) + RGB565 upload encoder   */
/* ------------------------------------------------------------------ */

type RGBA = [number, number, number, number]

interface ColorStop {
  color: RGBA
  pct: number
}

type ParsedGradient =
  | { kind: 'linear'; angle: number; stops: ColorStop[] }
  | { kind: 'radial'; cx: number; cy: number; rx: number; ry: number; stops: ColorStop[] }
  | { kind: 'solid'; color: RGBA }

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function splitTopLevel(input: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (ch === '(') depth += 1
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      parts.push(input.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(input.slice(start).trim())
  return parts.filter((part) => part.length > 0)
}

function parseColor(token: string): RGBA | null {
  const text = token.trim()
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    return [
      parseInt(text[1] + text[1], 16),
      parseInt(text[2] + text[2], 16),
      parseInt(text[3] + text[3], 16),
      1,
    ]
  }
  if (/^#[0-9a-f]{6}$/i.test(text)) {
    return [
      parseInt(text.slice(1, 3), 16),
      parseInt(text.slice(3, 5), 16),
      parseInt(text.slice(5, 7), 16),
      1,
    ]
  }
  if (/^#[0-9a-f]{8}$/i.test(text)) {
    return [
      parseInt(text.slice(1, 3), 16),
      parseInt(text.slice(3, 5), 16),
      parseInt(text.slice(5, 7), 16),
      parseInt(text.slice(7, 9), 16) / 255,
    ]
  }
  const rgb = text.match(/^rgba?\(([^)]+)\)$/i)
  if (rgb) {
    const nums = rgb[1]
      .split(/[\s,/]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map(Number)
    if (nums.length >= 3 && nums.slice(0, 3).every((n) => Number.isFinite(n))) {
      return [
        Math.max(0, Math.min(255, nums[0])),
        Math.max(0, Math.min(255, nums[1])),
        Math.max(0, Math.min(255, nums[2])),
        nums.length >= 4 && Number.isFinite(nums[3]) ? clamp01(nums[3]) : 1,
      ]
    }
  }
  return null
}

function rgbaCss([r, g, b, a]: RGBA): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`
}

function parseStops(parts: string[]): ColorStop[] {
  const stops: { color: RGBA; pct: number | null }[] = []
  for (const part of parts) {
    const colorMatch = part.match(/(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i)
    if (!colorMatch) continue
    const color = parseColor(colorMatch[1])
    if (!color) continue
    const rest = part.replace(colorMatch[0], ' ')
    const pctMatch = rest.match(/(-?\d+(?:\.\d+)?)%/)
    const pct = pctMatch ? clamp01(Number(pctMatch[1]) / 100) : null
    stops.push({ color, pct })
  }
  if (stops.length === 0) return []
  if (stops[0].pct === null) stops[0].pct = 0
  if (stops[stops.length - 1].pct === null) stops[stops.length - 1].pct = 1
  for (let i = 1; i < stops.length - 1; i += 1) {
    if (stops[i].pct !== null) continue
    let prev = i - 1
    while (prev >= 0 && stops[prev].pct === null) prev -= 1
    let next = i + 1
    while (next < stops.length && stops[next].pct === null) next += 1
    const p0 = prev >= 0 ? (stops[prev].pct as number) : 0
    const p1 = next < stops.length ? (stops[next].pct as number) : 1
    const t = (i - prev) / Math.max(1, next - prev)
    stops[i].pct = p0 + (p1 - p0) * t
  }
  let last = 0
  return stops.map((stop) => {
    const pct = Math.max(last, clamp01(stop.pct ?? 0))
    last = pct
    return { color: stop.color, pct }
  })
}

function parsePosition(token: string | undefined, fallback: number): number {
  if (!token) return fallback
  const text = token.trim().toLowerCase()
  if (text === 'left' || text === 'top') return 0
  if (text === 'center') return 0.5
  if (text === 'right' || text === 'bottom') return 1
  if (text.endsWith('%')) {
    const n = Number.parseFloat(text)
    return Number.isFinite(n) ? n / 100 : fallback
  }
  return fallback
}

function parseLength(token: string | undefined, fallback: number): number {
  if (!token) return fallback
  const text = token.trim().toLowerCase()
  if (text.endsWith('%')) {
    const n = Number.parseFloat(text)
    return Number.isFinite(n) ? n / 100 : fallback
  }
  if (text.endsWith('px')) {
    const n = Number.parseFloat(text)
    return Number.isFinite(n) ? n / SCREEN_WIDTH : fallback
  }
  return fallback
}

function parseAngle(head: string): number | null {
  const text = head.trim().toLowerCase()
  if (!text) return null
  const numeric = text.match(/^(-?\d+(?:\.\d+)?)(deg|rad|turn)$/)
  if (numeric) {
    const value = Number(numeric[1])
    if (numeric[2] === 'turn') return value * 360
    if (numeric[2] === 'rad') return (value * 180) / Math.PI
    return value
  }
  if (text.startsWith('to ')) {
    const sides = text.slice(3).trim().split(/\s+/)
    const hasTop = sides.includes('top')
    const hasBottom = sides.includes('bottom')
    const hasLeft = sides.includes('left')
    const hasRight = sides.includes('right')
    if (hasTop && hasRight) return 45
    if (hasBottom && hasRight) return 135
    if (hasBottom && hasLeft) return 225
    if (hasTop && hasLeft) return 315
    if (hasTop) return 0
    if (hasRight) return 90
    if (hasBottom) return 180
    if (hasLeft) return 270
  }
  return null
}

function parseBackground(css: string | undefined): ParsedGradient {
  const text = (css ?? '').trim()
  const solid = parseColor(text)
  if (solid) return { kind: 'solid', color: solid }

  const open = text.indexOf('(')
  if (open > 0) {
    const fn = text.slice(0, open).trim().toLowerCase()
    const close = text.lastIndexOf(')')
    if (close > open && (fn === 'linear-gradient' || fn === 'radial-gradient')) {
      const args = splitTopLevel(text.slice(open + 1, close))
      if (fn === 'linear-gradient') {
        const angle = parseAngle(args[0] ?? '')
        const stops = parseStops(angle === null ? args : args.slice(1))
        if (stops.length > 0) return { kind: 'linear', angle: angle ?? 180, stops }
      } else {
        const head = args[0] ?? ''
        const looksLikeShape =
          /\bat\b/i.test(head) ||
          /^(circle|ellipse)\b/i.test(head) ||
          (/%|px/.test(head) && !/#|rgba?\(/i.test(head))
        const descriptor = looksLikeShape ? head : ''
        const stops = parseStops(looksLikeShape ? args.slice(1) : args)
        if (stops.length > 0) {
          let cx = 0.5
          let cy = 0.5
          let rx = 1.2
          let ry = 1.2
          if (descriptor) {
            const atParts = descriptor.split(/\bat\b/i)
            const shape = atParts[0]?.trim() ?? ''
            const pos = (atParts[1] ?? '').trim().split(/\s+/).filter(Boolean)
            if (pos.length > 0) {
              cx = parsePosition(pos[0], 0.5)
              cy = parsePosition(pos[1] ?? 'center', 0.5)
            }
            const sizes = shape.split(/\s+/).filter(Boolean)
            const lengths = sizes.filter((s) => !/^(circle|ellipse)$/i.test(s))
            if (lengths.length > 0) {
              rx = parseLength(lengths[0], 1.2)
              ry = lengths[1] ? parseLength(lengths[1], rx) : rx
            }
          }
          return { kind: 'radial', cx, cy, rx: Math.max(0.01, rx), ry: Math.max(0.01, ry), stops }
        }
      }
    }
  }
  return { kind: 'solid', color: [6, 7, 9, 1] }
}

function drawBackground(ctx: CanvasRenderingContext2D, background: string | undefined): void {
  const parsed = parseBackground(background)
  if (parsed.kind === 'solid') {
    ctx.fillStyle = rgbaCss(parsed.color)
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
    return
  }
  if (parsed.kind === 'linear') {
    const rad = (parsed.angle * Math.PI) / 180
    const dx = Math.sin(rad)
    const dy = -Math.cos(rad)
    const len = Math.abs(SCREEN_WIDTH * dx) + Math.abs(SCREEN_HEIGHT * dy)
    const grad = ctx.createLinearGradient(
      SCREEN_WIDTH / 2 - (dx * len) / 2,
      SCREEN_HEIGHT / 2 - (dy * len) / 2,
      SCREEN_WIDTH / 2 + (dx * len) / 2,
      SCREEN_HEIGHT / 2 + (dy * len) / 2,
    )
    for (const stop of parsed.stops) grad.addColorStop(stop.pct, rgbaCss(stop.color))
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
    return
  }
  ctx.save()
  ctx.translate(parsed.cx * SCREEN_WIDTH, parsed.cy * SCREEN_HEIGHT)
  ctx.scale(parsed.rx * SCREEN_WIDTH, parsed.ry * SCREEN_HEIGHT)
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  for (const stop of parsed.stops) grad.addColorStop(stop.pct, rgbaCss(stop.color))
  ctx.fillStyle = grad
  ctx.fillRect(-2, -2, 4, 4)
  ctx.restore()
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function renderFrameToImageData(
  frame: ScreenFrame,
  ctx: CanvasRenderingContext2D,
  playback: ScreenConfig['playback'],
): Promise<void> {
  ctx.save()
  ctx.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
  let src = frame.pixels
  if (!src) {
    src =
      frame.layers.length > 0
        ? await composeFrameToDataUrl(frame, playback)
        : blankScreenPixels()
  }
  if (src) {
    try {
      await preloadScreenImages([src])
      const img = resolvedScreenImages.get(src)
      if (img) {
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(img, 0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
      }
    } catch {
      // Keep black frame if the composed bitmap cannot be decoded.
    }
  }
  ctx.restore()
}

/**
 * Composite screen frames onto a 240x135 canvas and encode as base64 RGB565
 * (high byte first, matching legacy ScreenFrameItem.ToRgb565). The frame's
 * composed `pixels` (legacy Pixels/Thumbnail) is authoritative; missing pixels are
 * composed from layers as a fallback.
 */
export async function renderScreenFramesToRgb565(
  frames: ScreenFrame[],
  playback: ScreenConfig['playback'] = 'loop',
): Promise<string[]> {
  try {
    await document.fonts?.ready
  } catch {
    // Font readiness is best-effort; canvas falls back to system sans.
  }
  const canvas = document.createElement('canvas')
  canvas.width = SCREEN_WIDTH
  canvas.height = SCREEN_HEIGHT
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建屏幕画布')
  const result: string[] = []
  for (const frame of frames) {
    await renderFrameToImageData(frame, ctx, playback)
    const pixels = ctx.getImageData(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT).data
    const out = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT * 2)
    for (let p = 0, i = 0; p < pixels.length; p += 4, i += 2) {
      const r = pixels[p]
      const g = pixels[p + 1]
      const b = pixels[p + 2]
      const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
      out[i] = (v >> 8) & 0xff
      out[i + 1] = v & 0xff
    }
    result.push(bytesToBase64(out))
  }
  return result
}
