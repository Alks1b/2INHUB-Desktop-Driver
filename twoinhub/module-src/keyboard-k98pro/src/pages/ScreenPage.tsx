import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react'
import {
  Eraser,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  GripVertical,
  ImagePlus,
  Palette,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Save,
  Trash2,
  Undo2,
} from 'lucide-react'

import {
  SCREEN_HEIGHT,
  SCREEN_MAX_FRAMES,
  SCREEN_WIDTH,
  type ScreenAnimation,
  type ScreenConfig,
  type ScreenFrame,
  type ScreenLayer,
} from '@shared/config'

import { KeyboardBoard } from '@/components/keyboard/KeyboardBoard'
import { GifRangeDialog, type GifRangeSelection } from '@/components/screen/GifRangeDialog'
import { ScreenArt } from '@/components/screen/ScreenArt'
import {
  SendScreenModal,
  type ScreenSendParams,
  type ScreenSendPhase,
} from '@/components/screen/SendScreenModal'
import { Segmented } from '@/components/ui/Segmented'
import { SelectMenu } from '@/components/ui/SelectMenu'
import { Slider } from '@/components/ui/Slider'
import { Tooltip } from '@/components/ui/Tooltip'
import {
  SCREEN_PLAYBACK_OPTIONS,
  blankScreenPixels,
  collectFrameSourceUrls,
  composeFrameToDataUrl,
  composeFrameToDataUrlSync,
  createScreenTestBarBase64,
  estimateScreenSendMs,
  fitLayerPlacement,
  getScreenSendPlan,
  hasUnresolvedScreenLayers,
  migrateScreenModelIfNeeded,
  newScreenAnimationId,
  newScreenFrameId,
  newScreenLayerId,
  prepareScreenImport,
  preloadScreenImages,
  renderScreenFramesToRgb565,
  rotateLayerImages,
  type PreparedScreenImport,
} from '@/data/screen'
import { BUILTIN_SCREEN_ANIMATION_ID, getBuiltinScreenAnimations } from '@/data/builtinScreen'
import { api } from '@/shared/bridge'
import {
  cancelConfigDraftSave,
  getSessionState,
  saveConfigDraft,
  saveConfigDraftDebounced,
  updateConfig,
  useSession,
} from '@/store/sessionStore'
import { toast } from '@/store/toast'

export interface ScreenPageProps {
  /** True while the workspace is zooming the keyboard back out when leaving this section. */
  leaving?: boolean
  /** True when the workspace already zoomed the previous settings preview into the focused view. */
  startFocused?: boolean
  /** Fired after the focus zoom-in transition ends (workspace reveals the editor card afterwards). */
  onZoomInEnd?: () => void
  /** Fired after the zoom-out transition ends (workspace swaps to the next section afterwards). */
  onZoomOutEnd?: () => void
}

// Keep in sync with .screen-stage__kb .kb transition durations in screen.css.
const SCREEN_ZOOM_IN_END_MS = 580
const SCREEN_ZOOM_OUT_END_MS = 260

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** Source images of a layer in playback order (multi-frame GIF frames, else the single data URL). */
function layerSourceUrls(layer: ScreenLayer): string[] {
  if (layer.frames && layer.frames.length > 0) return layer.frames
  return layer.dataUrl ? [layer.dataUrl] : []
}

/** True when a layer already holds exactly these imported source frames (duplicate import guard). */
function layerMatchesUrls(layer: ScreenLayer, urls: string[]): boolean {
  const existing = layerSourceUrls(layer)
  if (existing.length === 0 || existing.length !== urls.length) return false
  for (let i = 0; i < existing.length; i += 1) {
    if (existing[i] !== urls[i]) return false
  }
  return true
}

/** Next free auto layer name: "图层 1" on an empty stack, else the smallest free "图层 N" (N >= 2). */
function nextLayerName(existingLayers: ScreenLayer[]): string {
  if (existingLayers.length === 0) return '图层 1'
  const used = new Set(existingLayers.map((layer) => layer.name))
  let index = 2
  while (used.has('图层 ' + index)) index += 1
  return '图层 ' + index
}

type RecomputeScope = 'all' | 'none' | ReadonlySet<string>

interface LayerDropTarget {
  layerId: string
  edge: 'before' | 'after'
}

interface LayerDragState {
  pointerId: number
  layerId: string
  frameId: string
  lastX: number
  lastY: number
  /** Design pixels (240×135) per client pixel, cached at pointerdown. */
  unitX: number
  unitY: number
  snapshotTaken: boolean
}

/* ------------------------------------------------------------------------------------------
 * Deferred shared-frame recomposition
 *
 * A layer shared by many frames (e.g. a 40-frame GIF expanded into 40 timeline frames) needs
 * every frame's 240×135 output re-encoded after a transform, which costs ~4-6ms per frame.
 * Doing all 40 synchronously on pointerup / flush blocked the UI for 200ms+. Instead the frame
 * on screen is drawn live from its layers (ScreenArt live mode), and the remaining frames are
 * recomposed time-sliced (a few ms per task) after the gesture. finalizeDeferredRecompose()
 * completes everything synchronously before playback / send / save / undo.
 * ---------------------------------------------------------------------------------------- */

const deferredFrameIds = new Set<string>()
const deferredState = {
  timer: null as number | null,
  paused: false,
  save: false,
}
const dirtyTransformLayers = new Set<string>()
let dirtyTransformTimer: number | null = null

function applyFramePixelUpdates(updates: Map<string, string>): void {
  if (updates.size === 0) return
  updateConfig((cfg) => {
    let changed = false
    const frames = cfg.screen.frames.map((frame) => {
      const pixels = updates.get(frame.id)
      if (pixels === undefined || pixels === frame.pixels) return frame
      changed = true
      return { ...frame, pixels }
    })
    return changed ? { ...cfg, screen: { ...cfg.screen, frames } } : cfg
  })
}

function composeFrameInStore(frameId: string): string | null {
  const cfg = getSessionState().config
  if (!cfg) return null
  const frame = cfg.screen.frames.find((item) => item.id === frameId)
  if (!frame || frame.layers.length === 0) return null
  return composeFrameToDataUrlSync(frame, cfg.screen.playback)
}

function flushDeferredSave(): void {
  if (deferredState.timer !== null) {
    window.clearTimeout(deferredState.timer)
    deferredState.timer = null
  }
  if (deferredState.save) {
    deferredState.save = false
    saveConfigDraftDebounced()
  }
}

function scheduleDeferredPump(): void {
  if (deferredState.paused || deferredState.timer !== null || deferredFrameIds.size === 0) return
  deferredState.timer = window.setTimeout(pumpDeferredRecompose, 0)
}

function pumpDeferredRecompose(): void {
  deferredState.timer = null
  if (deferredState.paused) return
  if (deferredFrameIds.size === 0) {
    flushDeferredSave()
    return
  }
  const started = performance.now()
  const budgetMs = 6
  const updates = new Map<string, string>()
  while (deferredFrameIds.size > 0) {
    const frameId = deferredFrameIds.values().next().value as string
    deferredFrameIds.delete(frameId)
    const pixels = composeFrameInStore(frameId)
    if (pixels === null) continue
    const cfg = getSessionState().config
    const frame = cfg?.screen.frames.find((item) => item.id === frameId)
    if (frame && pixels !== frame.pixels) updates.set(frameId, pixels)
    if (performance.now() - started >= budgetMs) break
  }
  applyFramePixelUpdates(updates)
  if (updates.size > 0 || deferredFrameIds.size === 0) notifyDeferredChange()
  if (deferredFrameIds.size > 0) scheduleDeferredPump()
  else flushDeferredSave()
}

function queueDeferredRecompose(
  layerIds: Iterable<string>,
  options: { save?: boolean; prioritize?: Iterable<string> } = {},
): void {
  const cfg = getSessionState().config
  if (!cfg) return
  const layerSet = new Set(layerIds)
  if (layerSet.size === 0) return
  const affected: string[] = []
  for (const frame of cfg.screen.frames) {
    if (frame.layers.length === 0) continue
    if (frame.layers.some((layer) => layerSet.has(layer.id))) affected.push(frame.id)
  }
  if (affected.length === 0) return
  const merged = new Set<string>()
  if (options.prioritize) {
    for (const id of options.prioritize) if (affected.includes(id)) merged.add(id)
  }
  for (const id of affected) merged.add(id)
  for (const id of deferredFrameIds) merged.add(id)
  deferredFrameIds.clear()
  for (const id of merged) deferredFrameIds.add(id)
  if (options.save !== false) deferredState.save = true
  notifyDeferredChange()
  scheduleDeferredPump()
}

function pauseDeferredRecompose(): void {
  deferredState.paused = true
  if (deferredState.timer !== null) {
    window.clearTimeout(deferredState.timer)
    deferredState.timer = null
  }
}

function resumeDeferredRecompose(): void {
  if (!deferredState.paused) return
  deferredState.paused = false
  scheduleDeferredPump()
}

function forgetDeferredFrames(scope: RecomputeScope): void {
  if (scope === 'none') return
  if (scope === 'all') {
    deferredFrameIds.clear()
    // Every frame is being recomposed right now (e.g. playback mode change), so any
    // armed trailing transform flush is obsolete.
    dirtyTransformLayers.clear()
    if (dirtyTransformTimer !== null) {
      window.clearTimeout(dirtyTransformTimer)
      dirtyTransformTimer = null
    }
    return
  }
  for (const id of scope) deferredFrameIds.delete(id)
}

let deferredVersion = 0
const deferredListeners = new Set<() => void>()

function notifyDeferredChange(): void {
  deferredVersion += 1
  for (const listener of deferredListeners) listener()
}

function subscribeDeferredRecompose(listener: () => void): () => void {
  deferredListeners.add(listener)
  return () => {
    deferredListeners.delete(listener)
  }
}

function getDeferredVersion(): number {
  return deferredVersion
}

/** True while frameId still needs its stored pixels recomposed (preview draws layers live). */
function isFramePendingRecompose(frameId: string | null | undefined): boolean {
  return Boolean(frameId) && deferredFrameIds.has(frameId as string)
}

function cancelDeferredRecompose(): void {
  deferredFrameIds.clear()
  deferredState.save = false
  deferredState.paused = false
  if (deferredState.timer !== null) {
    window.clearTimeout(deferredState.timer)
    deferredState.timer = null
  }
  dirtyTransformLayers.clear()
  if (dirtyTransformTimer !== null) {
    window.clearTimeout(dirtyTransformTimer)
    dirtyTransformTimer = null
  }
  notifyDeferredChange()
}

/** Synchronously recompose every queued / trailing-transform frame (does not schedule a save). */
function completePendingRecomposeSync(): void {
  if (dirtyTransformTimer !== null) {
    window.clearTimeout(dirtyTransformTimer)
    dirtyTransformTimer = null
  }
  if (dirtyTransformLayers.size > 0) {
    const layerIds = new Set(dirtyTransformLayers)
    dirtyTransformLayers.clear()
    const cfg = getSessionState().config
    if (cfg) {
      for (const frame of cfg.screen.frames) {
        if (frame.layers.length > 0 && frame.layers.some((layer) => layerIds.has(layer.id))) {
          deferredFrameIds.add(frame.id)
        }
      }
    }
    deferredState.save = true
  }
  if (deferredState.timer !== null) {
    window.clearTimeout(deferredState.timer)
    deferredState.timer = null
  }
  deferredState.paused = false
  if (deferredFrameIds.size === 0) return
  const ids = [...deferredFrameIds]
  deferredFrameIds.clear()
  const cfg = getSessionState().config
  const updates = new Map<string, string>()
  if (cfg) {
    for (const frameId of ids) {
      const frame = cfg.screen.frames.find((item) => item.id === frameId)
      if (!frame || frame.layers.length === 0) continue
      const pixels = composeFrameToDataUrlSync(frame, cfg.screen.playback)
      if (pixels && pixels !== frame.pixels) updates.set(frameId, pixels)
    }
  }
  applyFramePixelUpdates(updates)
  notifyDeferredChange()
}

/** Complete every queued shared-frame recomposition synchronously (playback / send / save / undo). */
function finalizeDeferredRecompose(options: { save?: boolean } = {}): void {
  completePendingRecomposeSync()
  const shouldSave = deferredState.save
  deferredState.save = false
  if (options.save !== false && shouldSave) saveConfigDraftDebounced()
}

/** Recompose one frame immediately if a pending transform left its pixels stale. */
function ensureFrameFresh(frameId: string): void {
  const cfg = getSessionState().config
  if (!cfg) return
  const frame = cfg.screen.frames.find((item) => item.id === frameId)
  if (!frame || frame.layers.length === 0) return
  let stale = deferredFrameIds.delete(frameId)
  if (
    dirtyTransformLayers.size > 0 &&
    frame.layers.some((layer) => dirtyTransformLayers.has(layer.id))
  ) {
    stale = true
  }
  if (!stale) return
  const pixels = composeFrameToDataUrlSync(frame, cfg.screen.playback)
  if (pixels && pixels !== frame.pixels) applyFramePixelUpdates(new Map([[frameId, pixels]]))
  if (deferredFrameIds.size === 0 && dirtyTransformLayers.size === 0) notifyDeferredChange()
}

/** Copy the dragged layer's final x/y to every other frame sharing the layer id (pixels follow via queue). */
function syncDraggedLayerToSharedFrames(drag: { layerId: string; frameId: string }): void {
  const cfg = getSessionState().config
  if (!cfg) return
  const dragFrame = cfg.screen.frames.find((frame) => frame.id === drag.frameId)
  const dragLayer = dragFrame?.layers.find((layer) => layer.id === drag.layerId)
  if (!dragFrame || !dragLayer) return
  const { x, y } = dragLayer
  let changed = false
  const frames = cfg.screen.frames.map((frame) => {
    if (frame.id === drag.frameId) return frame
    const index = frame.layers.findIndex((layer) => layer.id === drag.layerId)
    if (index < 0) return frame
    const layer = frame.layers[index]
    if (layer.x === x && layer.y === y) return frame
    changed = true
    const layers = frame.layers.slice()
    layers[index] = { ...layer, x, y }
    return { ...frame, layers }
  })
  if (changed) updateConfig((current) => ({ ...current, screen: { ...current.screen, frames } }))
}

function flushDirtyTransforms(options: { save?: boolean } = {}): void {
  if (dirtyTransformTimer !== null) {
    window.clearTimeout(dirtyTransformTimer)
    dirtyTransformTimer = null
  }
  if (dirtyTransformLayers.size === 0) return
  const layerIds = [...dirtyTransformLayers]
  dirtyTransformLayers.clear()
  queueDeferredRecompose(layerIds, { save: options.save !== false })
}

function armDirtyTransforms(layerId: string, delayMs: number): void {
  // A queued draft save would clone the ~72MB config on the renderer thread mid-gesture;
  // drop it and let the trailing flush schedule a fresh save after the gesture settles.
  cancelConfigDraftSave()
  dirtyTransformLayers.add(layerId)
  if (dirtyTransformTimer !== null) window.clearTimeout(dirtyTransformTimer)
  dirtyTransformTimer = window.setTimeout(() => {
    dirtyTransformTimer = null
    flushDirtyTransforms({ save: true })
  }, delayMs)
}

/**
 * 屏幕动画页 — 按 旧版 KeyboardViewModel / ScreenCompositor / ScreenLayer 算法实现。
 *
 * 核心模型（与 旧版 一致）：
 * - ScreenFrame.pixels 是按 240×135 合成后的输出位图（旧版 ScreenFrameItem.Pixels/Thumbnail），
 *   预览、时间轴缩略图、动画库、下发都以它为准，绝不在高分辨率源图上直接渲染。
 * - ScreenLayer 保存源位图（dataUrl/frames，保留屏幕外的完整像素）、左上角设计像素坐标 X/Y、
 *   Scale、Visible；拖动/缩放/旋转只改图层参数并重新合成 240×135 输出，不做破坏性裁切。
 * - 同一动画展开出的帧共享同一 layer id，对图层的编辑会重新合成所有包含它的帧。
 */
export function ScreenPage({
  leaving = false,
  startFocused = false,
  onZoomInEnd,
  onZoomOutEnd,
}: ScreenPageProps) {
  const session = useSession()
  const screen = session.config?.screen ?? null
  const device = session.device
  const frames = screen?.frames ?? []
  const library = screen?.library ?? []
  const builtinAnimations = useMemo(() => getBuiltinScreenAnimations(), [])
  const allLibrary = useMemo(() => [...builtinAnimations, ...library], [builtinAnimations, library])

  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [playIndex, setPlayIndex] = useState(0)
  const [focused, setFocused] = useState(startFocused)
  const [zoomInElapsed, setZoomInElapsed] = useState(startFocused)
  const [sending, setSending] = useState(false)
  const [sendProgress, setSendProgress] = useState<{
    progress: number
    frameIndex: number
    frameCount: number
  } | null>(null)
  const [leftView, setLeftView] = useState<'timeline' | 'library'>('timeline')
  const [librarySelectedId, setLibrarySelectedId] = useState<string | null>(null)
  const [undoCount, setUndoCount] = useState(0)
  const [draggingLayer, setDraggingLayer] = useState(false)
  const [layerDragId, setLayerDragId] = useState<string | null>(null)
  const [layerDropTarget, setLayerDropTarget] = useState<LayerDropTarget | null>(null)
  // Live layer drawing is only used while the visible frame's stored pixels are stale
  // (mid-drag or waiting for its deferred recomposition); otherwise the pixel-accurate
  // path draws the composed frame, keeping idle visuals unchanged.
  const deferredVersion = useSyncExternalStore(subscribeDeferredRecompose, getDeferredVersion, getDeferredVersion)
  const [intervalText, setIntervalText] = useState(() => String(screen?.intervalMs ?? 100))
  const [modelReady, setModelReady] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const [rangeDialog, setRangeDialog] = useState<{
    baseName: string
    totalFrames: number
    previewFrames: string[]
    resolve: (selection: GifRangeSelection | null) => void
  } | null>(null)
  const [sendModal, setSendModal] = useState<{
    params: ScreenSendParams
    phase: ScreenSendPhase
    success?: boolean
    message?: string
    startedAt: number | null
    durationMs?: number
  } | null>(null)

  const undoStackRef = useRef<Array<{ frames: ScreenFrame[]; baseLayerIndex: number }>>([])
  const dragRef = useRef<LayerDragState | null>(null)
  const layerListRef = useRef<HTMLDivElement | null>(null)
  const layerDragRef = useRef<{
    pointerId: number
    layerId: string
    startX: number
    startY: number
    active: boolean
  } | null>(null)
  const suppressLayerClickRef = useRef(false)
  const layerDropRef = useRef<LayerDropTarget | null>(null)
  const layerDragPointerYRef = useRef(0)
  const layerDragRafRef = useRef<number | null>(null)
  const layerDragCleanupRef = useRef<(() => void) | null>(null)
  const lastScaleUndoRef = useRef(0)
  const importBusyRef = useRef(false)
  const migrationStartedRef = useRef(false)
  const mountedRef = useRef(true)
  const prevWorkingFrameIdRef = useRef<string | null>(null)
  const sendingDeviceRef = useRef<string | null>(null)
  const pageRef = useRef<HTMLDivElement | null>(null)
  const framesPaneRef = useRef<HTMLDivElement | null>(null)
  const pendingSendRef = useRef<{
    kind: 'animation' | 'testBars'
    frames: ScreenFrame[]
    intervalMs: number
    playback: ScreenConfig['playback']
  } | null>(null)

  const selectedFrameIndex = screen
    ? Math.max(0, frames.findIndex((frame) => frame.id === screen.selectedFrameId))
    : 0
  const selectedFrame = frames[selectedFrameIndex] ?? frames[0] ?? null
  const boundedPlayIndex = frames.length > 0 ? Math.min(playIndex, frames.length - 1) : 0
  const workingFrameIndex = playing ? boundedPlayIndex : selectedFrameIndex
  const workingFrame = frames[workingFrameIndex] ?? selectedFrame
  // The layers panel mirrors a video editor: topmost layer first (data order is bottom -> top).
  const displayLayers = workingFrame ? [...workingFrame.layers].reverse() : []
  const selectedLayer =
    workingFrame?.layers.find((layer) => layer.id === selectedLayerId) ??
    workingFrame?.layers[workingFrame.layers.length - 1] ??
    null
  const librarySelected = allLibrary.find((item) => item.id === librarySelectedId) ?? null
  const sendSourceScreen =
    screen && workingFrame ? { ...screen, selectedFrameId: workingFrame.id } : screen
  const outgoingCount = sendSourceScreen ? getScreenSendPlan(sendSourceScreen).frames.length : 0
  const baseLayerValue = (() => {
    const raw = screen?.baseLayerIndex ?? 0
    const count = workingFrame?.layers.length ?? 0
    return raw > 0 && raw <= count ? raw : 0
  })()
  const scalePercent = selectedLayer
    ? clamp(Math.round((selectedLayer.scale || 1) * 100), 5, 400)
    : 100
  const livePreview =
    draggingLayer || (deferredVersion >= 0 && isFramePendingRecompose(workingFrame?.id))

  // Entry motion: start the focus zoom as soon as the page mounts (the loading state
  // already renders the normal-sized keyboard), deferring the focused class two frames
  // so the keyboard visibly zooms from its normal size into the top-right screen module.
  useEffect(() => {
    if (startFocused) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      setFocused(true)
      setZoomInElapsed(true)
      return
    }
    let raf2 = 0
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setFocused(true))
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
    }
  }, [startFocused])

  const zoomCallbackRef = useRef({ onZoomInEnd, onZoomOutEnd })
  zoomCallbackRef.current = { onZoomInEnd, onZoomOutEnd }
  const zoomInNotifiedRef = useRef(false)

  // Track the zoom-in transition end independently from data loading: heavy timelines
  // may still be decoding/composing when the zoom finishes.
  useEffect(() => {
    if (!focused || leaving) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      setZoomInElapsed(true)
      return
    }
    const timer = window.setTimeout(() => setZoomInElapsed(true), SCREEN_ZOOM_IN_END_MS)
    return () => window.clearTimeout(timer)
  }, [focused, leaving])

  // The workspace reveals the bottom editor card + right sidebar only after zoom-in ends
  // AND the screen layers are ready to show.
  useEffect(() => {
    if (!focused || leaving || !zoomInElapsed || !modelReady) return
    if (zoomInNotifiedRef.current) return
    zoomInNotifiedRef.current = true
    zoomCallbackRef.current.onZoomInEnd?.()
  }, [focused, leaving, zoomInElapsed, modelReady])

  // Leaving: the card/sidebar have already faded out; notify the workspace after zoom-out ends.
  useEffect(() => {
    if (!leaving) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      zoomCallbackRef.current.onZoomOutEnd?.()
      return
    }
    const timer = window.setTimeout(
      () => zoomCallbackRef.current.onZoomOutEnd?.(),
      SCREEN_ZOOM_OUT_END_MS,
    )
    return () => window.clearTimeout(timer)
  }, [leaving])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      // Leaving the page mid-drag: commit the dragged layer position and let the
      // module-level queue finish recomposing shared frames in the background.
      const drag = dragRef.current
      if (drag) {
        dragRef.current = null
        if (drag.snapshotTaken) {
          syncDraggedLayerToSharedFrames(drag)
          queueDeferredRecompose([drag.layerId], { save: true, prioritize: [drag.frameId] })
        }
        resumeDeferredRecompose()
      }
    }
  }, [])

  // Real-device upload progress emitted by the Node backend (page-by-page across all frames).
  useEffect(() => {
    return api.screen.onProgress((update) => {
      if (sendingDeviceRef.current && update.deviceId && update.deviceId !== sendingDeviceRef.current) {
        return
      }
      setSendProgress({
        progress: Math.max(0, Math.min(1, update.progress)),
        frameIndex: update.frameIndex,
        frameCount: update.frameCount,
      })
    })
  }, [])

  // Lock the whole editor while a GIF-range or send modal is open (modals are portaled to body).
  const modalOpen = Boolean(rangeDialog || sendModal)
  useEffect(() => {
    const el = pageRef.current
    if (!el) return
    if (modalOpen) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
    return () => {
      el.removeAttribute('inert')
    }
  }, [modalOpen])

  // While preview playback is running, the bottom-left frame/library pane is a static view:
  // it keeps the editing selection and does not respond to pointer/keyboard input.
  useEffect(() => {
    const el = framesPaneRef.current
    if (!el) return
    if (playing) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
    return () => {
      el.removeAttribute('inert')
    }
  }, [playing])

  // Drop any active layer-drag window listeners / animation frame on unmount.
  useEffect(() => {
    return () => {
      layerDragCleanupRef.current?.()
      layerDragCleanupRef.current = null
      if (layerDragRafRef.current !== null) {
        cancelAnimationFrame(layerDragRafRef.current)
        layerDragRafRef.current = null
      }
    }
  }, [])

  // Load/migrate screen data into the legacy layer model (version 2) and preload
  // source bitmaps so drag/scale/rotate/play-mode changes can recompose synchronously.
  // Note: migration itself updates config.screen, which must not cancel this task.
  useEffect(() => {
    if (!screen || migrationStartedRef.current) return
    migrationStartedRef.current = true
    const run = async () => {
      try {
        const result = await migrateScreenModelIfNeeded(screen)
        if (!mountedRef.current) return
        if (result.changed) {
          updateConfig((cfg) => ({ ...cfg, screen: result.screen }))
          saveConfigDraftDebounced()
        }
        const urls = result.screen.frames.flatMap((frame) => collectFrameSourceUrls(frame))
        await preloadScreenImages(urls)
        if (mountedRef.current) setModelReady(true)
      } catch {
        if (mountedRef.current) setModelReady(true)
      }
    }
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen])

  // Keep selectedFrameId valid when frames become empty / shrunk.
  useEffect(() => {
    if (!screen) return
    if (screen.frames.length === 0) {
      if (screen.selectedFrameId !== '') {
        updateConfig((cfg) => ({ ...cfg, screen: { ...cfg.screen, selectedFrameId: '' } }))
      }
      return
    }
    if (!screen.frames.some((frame) => frame.id === screen.selectedFrameId)) {
      updateConfig((cfg) => ({
        ...cfg,
        screen: { ...cfg.screen, selectedFrameId: screen.frames[screen.frames.length - 1].id },
      }))
    }
  }, [screen])

  // Keep the selected layer valid; legacy RefreshScreenLayers (called from the
  // SelectedFrame setter) always selects the last layer when the frame changes.
  // Layers are ordered bottom -> top.
  useEffect(() => {
    const layers = workingFrame?.layers ?? []
    const frameChanged = prevWorkingFrameIdRef.current !== (workingFrame?.id ?? null)
    prevWorkingFrameIdRef.current = workingFrame?.id ?? null
    if (layers.length === 0) {
      if (selectedLayerId !== null) setSelectedLayerId(null)
      return
    }
    if (!frameChanged && selectedLayerId && layers.some((layer) => layer.id === selectedLayerId)) {
      return
    }
    setSelectedLayerId(layers[layers.length - 1].id)
  }, [workingFrame?.id, workingFrame?.layers, selectedLayerId])

  // Selection follows playback when stopped.
  useEffect(() => {
    if (!playing) setPlayIndex(selectedFrameIndex)
  }, [playing, selectedFrameIndex])

  // Keep the play cursor valid when frames are removed.
  useEffect(() => {
    if (playIndex > Math.max(0, frames.length - 1)) {
      setPlayIndex(Math.max(0, frames.length - 1))
    }
    if (playing && frames.length === 0) setPlaying(false)
  }, [frames.length, playIndex, playing])

  // Animation-library selection stays valid.
  useEffect(() => {
    if (allLibrary.length === 0) {
      if (librarySelectedId !== null) setLibrarySelectedId(null)
      return
    }
    if (librarySelectedId && allLibrary.some((item) => item.id === librarySelectedId)) return
    setLibrarySelectedId(allLibrary[0].id)
  }, [allLibrary, librarySelectedId])

  useEffect(() => {
    setIntervalText(String(screen?.intervalMs ?? 100))
  }, [screen?.intervalMs])

  // legacy PlayPauseScreenCommand: timer advances SelectedFrame modulo frame count
  // regardless of playback mode; play mode only affects layer sampling and upload.
  useEffect(() => {
    if (!playing || !screen || frames.length === 0) return
    const delay = clamp(Math.round(screen.intervalMs || 100), 20, 2000)
    const timer = window.setTimeout(() => {
      setPlayIndex((prev) => (frames.length > 0 ? (prev + 1) % frames.length : 0))
    }, delay)
    return () => window.clearTimeout(timer)
  }, [playing, playIndex, frames.length, screen?.intervalMs])

  if (!screen || !modelReady) {
    // Keep the normal-sized keyboard on screen while layers are being prepared so the
    // section swap stays seamless and the focus zoom can start as soon as data is ready.
    return (
      <div className="lighting screen-page">
        <div
          className={`lighting__preview screen-preview${
            focused && !leaving ? ' screen-preview--focused' : ''
          }${leaving ? ' screen-preview--leaving' : ''}`}
        >
          <div className="screen-stage">
            <div className="screen-stage__kb">
              <KeyboardBoard connection={device?.connection === 'wireless' ? 'wireless' : 'usb'} />
            </div>
          </div>
        </div>
        <section className="lighting__editor screen-editor" aria-label="屏幕动画编辑">
          <div className="screen-loading-state">
            <span>{screen ? '正在准备屏幕图层…' : '正在读取屏幕配置…'}</span>
          </div>
        </section>
      </div>
    )
  }

  /* ------------------------------------------------------------ state helpers */

  const pushUndoSnapshot = () => {
    // Never snapshot stale stored pixels: if a previous gesture's deferred recomposition
    // is still pending, finish it first so the snapshot is a coherent restore point.
    if (deferredFrameIds.size > 0 || dirtyTransformLayers.size > 0) completePendingRecomposeSync()
    const stack = undoStackRef.current
    // All screen edits are immutable (map / spread), so snapshots can share frame objects
    // instead of deep-cloning ~72MB of layer source data URLs on the first pointermove.
    const latestScreen = getSessionState().config?.screen ?? screen
    stack.push({
      frames: latestScreen.frames.slice(),
      baseLayerIndex: latestScreen.baseLayerIndex ?? 0,
    })
    if (stack.length > 30) stack.shift()
    setUndoCount(stack.length)
  }

  /** legacy ComposeScreenFrame: only frames with layers are recomputed from layers. */
  const recomposeFrames = (next: ScreenConfig, scope: RecomputeScope = 'all'): ScreenConfig => {
    forgetDeferredFrames(scope)
    if (scope !== 'none') {
      // Drop armed trailing transforms for these frames: the synchronous recompose below
      // supersedes them (and a recompute right after an edit must use fresh geometry).
      for (const frame of next.frames) {
        if (scope !== 'all' && !scope.has(frame.id)) continue
        for (const layer of frame.layers) dirtyTransformLayers.delete(layer.id)
      }
      if (dirtyTransformLayers.size === 0 && dirtyTransformTimer !== null) {
        window.clearTimeout(dirtyTransformTimer)
        dirtyTransformTimer = null
      }
    }
    if (scope === 'none' || next.frames.length === 0) return next
    const nextFrames = next.frames.map((frame) => {
      if (scope !== 'all' && !scope.has(frame.id)) return frame
      if (frame.layers.length === 0) return frame
      const pixels = composeFrameToDataUrlSync(frame, next.playback)
      return pixels ? { ...frame, pixels } : frame
    })
    return { ...next, frames: nextFrames }
  }

  const mutateScreen = (
    updater: (current: ScreenConfig) => ScreenConfig,
    options: { snapshot?: boolean; save?: boolean; recompose?: RecomputeScope } = {},
  ) => {
    if (options.snapshot !== false) pushUndoSnapshot()
    updateConfig((cfg) => ({
      ...cfg,
      screen: recomposeFrames(updater(cfg.screen), options.recompose ?? 'all'),
    }))
    if (options.save !== false) saveConfigDraftDebounced()
  }

  /**
   * legacy edits operate on SelectedFrame. When playback is running SelectedFrame
   * changes every tick, so pause and commit the frame currently shown first.
   */
  const beginEdit = (): ScreenFrame | null => {
    const target = workingFrame
    if (!target) return null
    if (playing) {
      setPlaying(false)
      setPlayIndex(workingFrameIndex)
      if (target.id !== screen.selectedFrameId) {
        updateConfig((cfg) => ({
          ...cfg,
          screen: { ...cfg.screen, selectedFrameId: target.id },
        }))
      }
    }
    return target
  }

  const pausePlayback = () => {
    const target = workingFrame
    setPlaying(false)
    if (target && target.id !== screen.selectedFrameId) {
      updateConfig((cfg) => ({
        ...cfg,
        screen: { ...cfg.screen, selectedFrameId: target.id },
      }))
      saveConfigDraftDebounced()
    }
  }

  const selectFrame = (frameId: string) => {
    // Playback preview is read-only: the bottom-left pane stays frozen on the editing selection.
    if (playing) return
    const index = frames.findIndex((frame) => frame.id === frameId)
    if (index < 0) return
    ensureFrameFresh(frameId)
    setPlayIndex(index)
    if (screen.selectedFrameId !== frameId) {
      mutateScreen((current) => ({ ...current, selectedFrameId: frameId }), {
        snapshot: false,
        recompose: 'none',
      })
    }
  }

  const framesContainingLayer = (layerId: string): Set<string> => {
    const ids = new Set<string>()
    for (const frame of frames) {
      if (frame.layers.some((layer) => layer.id === layerId)) ids.add(frame.id)
    }
    return ids
  }

  /** legacy shared ScreenLayer instance semantics, mirrored by shared layer id. */
  const updateLayer = (
    layerId: string,
    updater: (layer: ScreenLayer) => ScreenLayer,
    options?: { snapshot?: boolean; save?: boolean; recompose?: RecomputeScope },
  ) => {
    const affected = options?.recompose ?? framesContainingLayer(layerId)
    mutateScreen(
      (current) => ({
        ...current,
        frames: current.frames.map((frame) => {
          if (!frame.layers.some((layer) => layer.id === layerId)) return frame
          return {
            ...frame,
            layers: frame.layers.map((layer) =>
              layer.id === layerId ? updater(layer) : layer,
            ),
          }
        }),
      }),
      { ...options, recompose: affected },
    )
  }

  /**
   * Live transform throttling: while dragging / scrolling / sliding, only the frame
   * currently shown is recomposed synchronously (40 shared GIF frames would otherwise
   * encode 40 PNGs on every pointermove / slider step). The other frames sharing the
   * layer are recomposed asynchronously in small time slices after the gesture stops.
   */
  const scheduleDirtyFlush = (layerId: string, delayMs = 250) => {
    armDirtyTransforms(layerId, delayMs)
  }

  /* ----------------------------------------------------------- playback / params */

  const togglePlayback = () => {
    if (playing) {
      pausePlayback()
      return
    }
    if (frames.length === 0) return
    finalizeDeferredRecompose()
    setPlayIndex(selectedFrameIndex)
    setPlaying(true)
  }

  const changePlayback = (playback: ScreenConfig['playback']) => {
    if (screen.playback === playback) return
    // legacy ComposeSelectedScreenFrame re-samples GIF layers with the new holdLast rules.
    mutateScreen((current) => ({ ...current, playback }), {
      snapshot: false,
      recompose: 'all',
    })
  }

  const commitInterval = (raw: string, normalize: boolean) => {
    setIntervalText(raw)
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= 20 && parsed <= 2000) {
      const next = Math.round(parsed)
      if (next !== screen.intervalMs) {
        mutateScreen((current) => ({ ...current, intervalMs: next }), {
          snapshot: false,
          recompose: 'none',
        })
      }
      return
    }
    if (normalize) {
      const next = clamp(
        Math.round(Number.isFinite(parsed) ? parsed : screen.intervalMs || 100),
        20,
        2000,
      )
      setIntervalText(String(next))
      if (next !== screen.intervalMs) {
        mutateScreen((current) => ({ ...current, intervalMs: next }), {
          snapshot: false,
          recompose: 'none',
        })
      }
    }
  }

  const changeBaseLayer = (value: number) => {
    mutateScreen((current) => ({ ...current, baseLayerIndex: value }), {
      snapshot: false,
      recompose: 'none',
    })
  }

  /* ------------------------------------------------------------------ frames */

  const deleteFrame = () => {
    const target = workingFrame
    if (!target) return
    setPlaying(false)
    mutateScreen(
      (current) => {
        const list = current.frames.filter((frame) => frame.id !== target.id)
        // legacy DeleteScreenFrameCommand selects ScreenFrames.LastOrDefault().
        return {
          ...current,
          frames: list,
          selectedFrameId: list[list.length - 1]?.id ?? '',
        }
      },
      { recompose: 'none' },
    )
    setSelectedLayerId(null)
    toast('已删除当前帧', 'info')
  }

  const clearFrames = () => {
    if (frames.length === 0) {
      toast('时间轴已经是空的', 'info')
      return
    }
    const count = frames.length
    setPlaying(false)
    cancelDeferredRecompose()
    // legacy ClearScreenFramesCommand clears the undo buffer too.
    undoStackRef.current = []
    setUndoCount(0)
    updateConfig((cfg) => ({
      ...cfg,
      screen: { ...cfg.screen, frames: [], selectedFrameId: '' },
    }))
    saveConfigDraftDebounced()
    setSelectedLayerId(null)
    toast(`已清空 ${count} 帧`, 'info')
  }

  const undo = () => {
    cancelDeferredRecompose()
    const stack = undoStackRef.current
    const previous = stack.pop()
    setUndoCount(stack.length)
    if (!previous) return
    setPlaying(false)
    updateConfig((cfg) => {
      let selected = cfg.screen.selectedFrameId
      if (!previous.frames.some((frame) => frame.id === selected)) {
        selected = previous.frames[previous.frames.length - 1]?.id ?? ''
      }
      return {
        ...cfg,
        screen: {
          ...cfg.screen,
          frames: previous.frames,
          baseLayerIndex: previous.baseLayerIndex,
          selectedFrameId: selected,
        },
      }
    })
    saveConfigDraftDebounced()
    setSelectedLayerId(null)
    toast('已撤销上一步修改', 'info')
  }

  /* ------------------------------------------------------------------ layers */

  const toggleLayerVisible = (layerId: string) => {
    const frame = beginEdit()
    if (!frame) return
    const layer = frame.layers.find((item) => item.id === layerId)
    if (!layer) return
    updateLayer(layerId, (current) => ({ ...current, visible: !current.visible }))
  }

  const deleteLayer = (layerId?: string) => {
    const frame = beginEdit()
    if (!frame) return
    const target = layerId
      ? frame.layers.find((item) => item.id === layerId)
      : selectedLayer
    if (!target) return
    const latestScreen = getSessionState().config?.screen ?? screen
    // Layers are shared by id across every frame they were added to; deleting is the
    // matching sync action (removes the layer from all frames in one undo step).
    const affectedFrames = latestScreen.frames.filter((item) =>
      item.layers.some((layer) => layer.id === target.id),
    )
    if (affectedFrames.length === 0) return
    // Always keep at least one layer on every frame that carries this layer.
    if (affectedFrames.some((item) => item.layers.length <= 1)) {
      toast('至少保留一个图层', 'info')
      return
    }
    const affectedIds = new Set(affectedFrames.map((item) => item.id))
    const deletedIndex = frame.layers.findIndex((layer) => layer.id === target.id)
    mutateScreen(
      (current) => {
        let baseLayerIndex = current.baseLayerIndex ?? 0
        if (baseLayerIndex > 0) {
          if (baseLayerIndex === deletedIndex + 1) baseLayerIndex = 0
          else if (baseLayerIndex > deletedIndex + 1) baseLayerIndex -= 1
        }
        return {
          ...current,
          baseLayerIndex,
          frames: current.frames.map((item) =>
            affectedIds.has(item.id)
              ? { ...item, layers: item.layers.filter((layer) => layer.id !== target.id) }
              : item,
          ),
        }
      },
      { recompose: affectedIds },
    )
    if (selectedLayer?.id === target.id) {
      const remaining = frame.layers.filter((layer) => layer.id !== target.id)
      setSelectedLayerId(remaining[remaining.length - 1]?.id ?? null)
    }
    toast(
      affectedFrames.length > 1 ? '已删除图层（同步 ' + affectedFrames.length + ' 帧）' : '已删除图层',
      'info',
    )
  }

  /** Drag-reorder layers in the panel; frames sharing the same layer stack follow in sync. */
  const commitLayerReorder = (layerId: string, drop: LayerDropTarget) => {
    const frame = beginEdit()
    if (!frame || drop.layerId === layerId) return
    const currentIds = frame.layers.map((layer) => layer.id)
    if (currentIds.length < 2) return

    const topFirst = [...frame.layers].reverse()
    const from = topFirst.findIndex((layer) => layer.id === layerId)
    if (from < 0) return
    const [moved] = topFirst.splice(from, 1)
    const target = topFirst.findIndex((layer) => layer.id === drop.layerId)
    if (target < 0) return
    topFirst.splice(drop.edge === 'before' ? target : target + 1, 0, moved)
    const nextIds = [...topFirst].reverse().map((layer) => layer.id)
    if (nextIds.every((id, index) => id === currentIds[index])) return

    const latestScreen = getSessionState().config?.screen ?? screen
    const currentSet = new Set(currentIds)
    const affectedFrames = latestScreen.frames.filter(
      (item) =>
        item.layers.length === currentIds.length &&
        item.layers.every((layer) => currentSet.has(layer.id)),
    )
    const affectedIds = new Set(affectedFrames.map((item) => item.id))
    let baseLayerIndex = latestScreen.baseLayerIndex ?? 0
    if (baseLayerIndex > 0 && baseLayerIndex <= currentIds.length) {
      const baseId = currentIds[baseLayerIndex - 1]
      const nextIndex = nextIds.indexOf(baseId)
      if (nextIndex >= 0) baseLayerIndex = nextIndex + 1
    }

    mutateScreen(
      (current) => ({
        ...current,
        baseLayerIndex,
        frames: current.frames.map((item) => {
          if (!affectedIds.has(item.id)) return item
          const byId = new Map(item.layers.map((layer) => [layer.id, layer]))
          return {
            ...item,
            layers: nextIds
              .map((id) => byId.get(id))
              .filter((layer): layer is ScreenLayer => Boolean(layer)),
          }
        }),
      }),
      { recompose: affectedIds },
    )
  }

  const resolveLayerDropAt = (clientY: number, draggedId: string) => {
    const list = layerListRef.current
    if (!list) {
      setLayerDropTarget(null)
      layerDropRef.current = null
      return
    }
    const rows = Array.from(list.querySelectorAll<HTMLElement>('.screen-layer-row'))
    const ownRect = rows
      .find((row) => row.dataset.layerId === draggedId)
      ?.getBoundingClientRect()
    let next: LayerDropTarget | null = null
    // Pointer over the dragged row itself: no insertion target.
    const overOwn = ownRect && clientY >= ownRect.top && clientY <= ownRect.bottom
    if (!overOwn) {
      let bestDist = Number.POSITIVE_INFINITY
      for (const row of rows) {
        const id = row.dataset.layerId
        if (!id || id === draggedId) continue
        const rect = row.getBoundingClientRect()
        const middle = rect.top + rect.height / 2
        const distance = Math.abs(clientY - middle)
        if (distance < bestDist) {
          bestDist = distance
          next = { layerId: id, edge: clientY < middle ? 'before' : 'after' }
        }
      }
    }
    if (layerDropRef.current?.layerId === next?.layerId && layerDropRef.current?.edge === next?.edge) {
      return
    }
    layerDropRef.current = next
    setLayerDropTarget(next)
  }

  const stopLayerDragScroll = () => {
    if (layerDragRafRef.current !== null) {
      cancelAnimationFrame(layerDragRafRef.current)
      layerDragRafRef.current = null
    }
  }

  const startLayerDragScroll = () => {
    stopLayerDragScroll()
    const tick = () => {
      const drag = layerDragRef.current
      const list = layerListRef.current
      if (!drag || !list) {
        layerDragRafRef.current = null
        return
      }
      const rect = list.getBoundingClientRect()
      const y = layerDragPointerYRef.current
      const zone = 24
      let delta = 0
      if (y < rect.top + zone) delta = -Math.min(10, Math.ceil((rect.top + zone - y) / 2))
      else if (y > rect.bottom - zone) delta = Math.min(10, Math.ceil((y - (rect.bottom - zone)) / 2))
      if (delta !== 0 && list.scrollHeight > list.clientHeight) {
        const before = list.scrollTop
        list.scrollTop = Math.max(
          0,
          Math.min(list.scrollHeight - list.clientHeight, before + delta),
        )
        if (list.scrollTop !== before) resolveLayerDropAt(y, drag.layerId)
      }
      layerDragRafRef.current = requestAnimationFrame(tick)
    }
    layerDragRafRef.current = requestAnimationFrame(tick)
  }

  const clearLayerDrag = () => {
    layerDragCleanupRef.current?.()
    layerDragCleanupRef.current = null
    stopLayerDragScroll()
    layerDragRef.current = null
    layerDropRef.current = null
    setLayerDragId(null)
    setLayerDropTarget(null)
  }

  const beginLayerDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    layerId: string,
  ) => {
    if (event.button !== 0 || (workingFrame?.layers.length ?? 0) < 2) return
    const target = event.target as HTMLElement
    // Row action buttons keep their own click behavior; the grip or card body starts a drag.
    if (target.closest('button') && !target.closest('.screen-layer-row__grip')) return
    if (layerDragRef.current) clearLayerDrag()
    const pointerId = event.pointerId
    layerDragRef.current = {
      pointerId,
      layerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    }
    layerDragPointerYRef.current = event.clientY
    layerDropRef.current = null

    // Window-level listeners keep the drag alive even when pointer capture is unavailable
    // (and when the cursor leaves the row / scrolls past the visible rows).
    const onMove = (raw: PointerEvent) => {
      if (raw.pointerId !== pointerId) return
      const drag = layerDragRef.current
      if (!drag) return
      if (!drag.active) {
        if (Math.hypot(raw.clientX - drag.startX, raw.clientY - drag.startY) < 4) return
        drag.active = true
        raw.preventDefault()
        setLayerDragId(drag.layerId)
        setLayerDropTarget(null)
        startLayerDragScroll()
      }
      raw.preventDefault()
      layerDragPointerYRef.current = raw.clientY
      resolveLayerDropAt(raw.clientY, drag.layerId)
    }
    const onFinish = (raw: PointerEvent) => {
      if (raw.pointerId !== pointerId) return
      const drag = layerDragRef.current
      if (!drag) return
      const drop = layerDropRef.current
      const wasDrag = drag.active
      if (wasDrag) {
        // Suppress the click that follows a drag gesture on the same row.
        suppressLayerClickRef.current = true
        window.setTimeout(() => {
          suppressLayerClickRef.current = false
        }, 0)
      }
      clearLayerDrag()
      if (raw.type !== 'pointercancel' && wasDrag && drop) {
        commitLayerReorder(drag.layerId, drop)
      }
    }
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onFinish)
    window.addEventListener('pointercancel', onFinish)
    layerDragCleanupRef.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onFinish)
      window.removeEventListener('pointercancel', onFinish)
    }
    try {
      event.currentTarget.setPointerCapture(pointerId)
    } catch {
      // ignore capture failures; window listeners still receive pointer events
    }
  }

  /* ---------------------------------------------------------- preview gestures */

  const onPreviewPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const frame = beginEdit()
    if (!frame) return
    const layer =
      frame.layers.find((item) => item.id === selectedLayerId) ??
      frame.layers[frame.layers.length - 1]
    if (!layer) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    dragRef.current = {
      pointerId: event.pointerId,
      layerId: layer.id,
      frameId: frame.id,
      lastX: event.clientX,
      lastY: event.clientY,
      // Cache the preview geometry at press time: pointermove never reads layout.
      unitX: SCREEN_WIDTH / rect.width,
      unitY: SCREEN_HEIGHT / rect.height,
      snapshotTaken: false,
    }
    pauseDeferredRecompose()
    setDraggingLayer(true)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic pointers (tests) may not support capture.
    }
    event.preventDefault()
  }

  const onPreviewPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    // legacy OnScreenPreviewMove: incremental movement in 240×135 design pixels.
    const dx = (event.clientX - drag.lastX) * drag.unitX
    const dy = (event.clientY - drag.lastY) * drag.unitY
    if (Math.abs(dx) + Math.abs(dy) < 0.001) return
    drag.lastX = event.clientX
    drag.lastY = event.clientY
    if (!drag.snapshotTaken) {
      // First actual movement: drop any queued draft save (it would clone the ~72MB config
      // mid-gesture); the trailing save after this gesture covers everything.
      cancelConfigDraftSave()
      pushUndoSnapshot()
      drag.snapshotTaken = true
    }
    // Only the visible frame is updated while dragging; the preview draws its layers
    // live (no PNG encode). Shared frames get the same x/y and are recomposed in
    // time-sliced chunks when the gesture ends.
    updateConfig((cfg) => {
      const current = cfg.screen
      let changed = false
      const frames = current.frames.map((frame) => {
        if (frame.id !== drag.frameId) return frame
        const layers = frame.layers.map((layer) => {
          if (layer.id !== drag.layerId) return layer
          changed = true
          return { ...layer, x: layer.x + dx, y: layer.y + dy }
        })
        return changed ? { ...frame, layers } : frame
      })
      return changed ? { ...cfg, screen: { ...current, frames } } : cfg
    })
  }

  const finishPreviewDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDraggingLayer(false)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // ignore
    }
    if (drag.snapshotTaken) {
      syncDraggedLayerToSharedFrames(drag)
      queueDeferredRecompose([drag.layerId], { save: true, prioritize: [drag.frameId] })
    }
    resumeDeferredRecompose()
  }

  const onPreviewWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    const frame = beginEdit()
    if (!frame) return
    const layer =
      frame.layers.find((item) => item.id === selectedLayerId) ??
      frame.layers[frame.layers.length - 1]
    if (!layer) return
    const currentPct = clamp(Math.round((layer.scale || 1) * 100), 5, 400)
    // legacy OnScreenPreviewWheel / ZoomSelectedScreenLayer: ±5 percentage points.
    const nextPct = clamp(currentPct + (event.deltaY < 0 ? 5 : -5), 5, 400)
    if (nextPct === currentPct) return
    updateLayer(
      layer.id,
      (current) => ({ ...current, scale: nextPct / 100 }),
      { recompose: new Set([frame.id]), save: false },
    )
    scheduleDirtyFlush(layer.id, 220)
  }

  /** Shared pill slider for layer scale: merge rapid changes into one undo step and
   *  only recompose the visible frame synchronously, flushing the rest on a trailing timer. */
  const handleScaleChange = (value: number) => {
    const layer = selectedLayer
    if (!layer || !workingFrame) return
    const next = clamp(Math.round(value), 5, 400)
    const now = performance.now()
    if (now - lastScaleUndoRef.current > 600) {
      pushUndoSnapshot()
      lastScaleUndoRef.current = now
    }
    updateLayer(
      layer.id,
      (current) => ({ ...current, scale: next / 100 }),
      { snapshot: false, save: false, recompose: new Set([workingFrame.id]) },
    )
    scheduleDirtyFlush(layer.id, 200)
  }

  const rotateSelectedLayer = (degrees: 90 | -90) => {
    const frame = beginEdit()
    if (!frame) return
    const layer =
      frame.layers.find((item) => item.id === selectedLayerId) ??
      frame.layers[frame.layers.length - 1]
    if (!layer) return
    const urls =
      layer.frames && layer.frames.length > 0
        ? layer.frames
        : layer.dataUrl
          ? [layer.dataUrl]
          : []
    if (urls.length === 0) return
    const isMulti = Boolean(layer.frames && layer.frames.length > 1)
    void rotateLayerImages(urls, degrees)
      .then((rotated) => {
        // legacy ScreenLayer.Rotate: source bitmaps rotate 90° (width/height swap),
        // X/Y and Scale stay unchanged.
        updateLayer(layer.id, (current) => ({
          ...current,
          dataUrl: rotated.dataUrls[0],
          frames: isMulti ? rotated.dataUrls : undefined,
          width: rotated.width,
          height: rotated.height,
        }))
      })
      .catch((error) => {
        toast(`旋转失败：${error instanceof Error ? error.message : String(error)}`, 'error')
      })
  }

  /* ------------------------------------------------------------------ imports */

  const closeRangeDialog = (selection: GifRangeSelection | null) => {
    const dialog = rangeDialog
    if (!dialog) return
    setRangeDialog(null)
    dialog.resolve(selection)
  }

  const pickPreparedImage = async (): Promise<PreparedScreenImport | null> => {
    // Ref flips synchronously so a double click cannot open two pickers / import twice.
    if (importBusyRef.current) return null
    importBusyRef.current = true
    setImportBusy(true)
    try {
      const picked = await api.screen.pickImage()
      if (!picked) return null
      let resolved = picked
      if (picked.isGif && picked.rangeRequired) {
        const totalFrames = picked.totalFrames ?? picked.previewFrames?.length ?? 0
        if (!picked.filePath || totalFrames <= SCREEN_MAX_FRAMES) {
          throw new Error('GIF 帧范围信息不完整')
        }
        const selection = await new Promise<GifRangeSelection | null>((resolve) => {
          setRangeDialog({
            baseName: picked.baseName,
            totalFrames,
            previewFrames: picked.previewFrames ?? [],
            resolve,
          })
        })
        if (!selection) return null
        // Re-decode only the chosen range on the main process (avoids shipping 40+ raw RGBA frames).
        const ranged = await api.screen.pickImage(picked.filePath, {
          start: selection.start,
          count: selection.count,
        })
        if (!ranged) return null
        resolved = ranged
      }
      return await prepareScreenImport(resolved)
    } catch (error) {
      toast(`导入失败：${error instanceof Error ? error.message : String(error)}`, 'error')
      return null
    } finally {
      importBusyRef.current = false
      setImportBusy(false)
    }
  }

  /**
   * Unified import / add entry (timeline toolbar, empty state):
   * - Empty timeline: build one frame per imported source frame (static → 1, GIF → its own N
   *   frames, already limited to 40 by the range dialog) with one shared layer.
   * - Non-empty timeline: add the image / GIF as a new layer to the frames sharing the current
   *   layer stack. A GIF longer than the timeline extends it to its own frame count (never adds a
   *   second copy of the frames); shorter GIFs are layered on the existing frames.
   * - Re-importing the exact same content is a no-op: no frame growth, no duplicate layer.
   */
  const importImageFromFile = async () => {
    // Pause playback / commit the shown frame before the picker opens (no-op on an empty timeline).
    beginEdit()
    const prepared = await pickPreparedImage()
    if (!prepared) return
    // The picker awaited user input: finish any pending deferred recomposition so the import
    // starts from settled pixels and geometry.
    completePendingRecomposeSync()
    // Re-read the live config after the async picker so we never build on a stale snapshot.
    const latestScreen = getSessionState().config?.screen ?? screen
    const sourceUrls = prepared.dataUrls.slice(0, SCREEN_MAX_FRAMES)
    if (sourceUrls.length === 0) return
    const isMulti = sourceUrls.length > 1
    const gifFrameCount = sourceUrls.length
    const nextInterval =
      prepared.intervalMs !== undefined
        ? clamp(Math.round(prepared.intervalMs), 20, 2000)
        : latestScreen.intervalMs

    // 1) Empty timeline: frames follow the imported content 1:1.
    if (latestScreen.frames.length === 0) {
      const layerId = newScreenLayerId()
      const placement = fitLayerPlacement(prepared.width, prepared.height, 'cover')
      const baseLayer: ScreenLayer = {
        id: layerId,
        name: '图层 1',
        type: 'image',
        visible: true,
        x: placement.x,
        y: placement.y,
        scale: placement.scale,
        dataUrl: sourceUrls[0],
        frames: isMulti ? sourceUrls : undefined,
        width: prepared.width,
        height: prepared.height,
      }
      const newFrames: ScreenFrame[] = sourceUrls.map((_, index) => ({
        id: newScreenFrameId(),
        durationMs: 100,
        background: '#000000',
        layerFrameIndex: index,
        layers: [
          {
            ...baseLayer,
            frames: baseLayer.frames ? [...baseLayer.frames] : undefined,
          },
        ],
      }))
      const newIds = new Set(newFrames.map((frame) => frame.id))
      const nextScreen = recomposeFrames(
        {
          ...latestScreen,
          frames: newFrames,
          intervalMs: nextInterval,
          selectedFrameId: newFrames[newFrames.length - 1]?.id ?? '',
          baseLayerIndex: 0,
        },
        newIds,
      )
      mutateScreen(
        (current) => ({
          ...current,
          frames: nextScreen.frames,
          intervalMs: nextScreen.intervalMs,
          selectedFrameId: nextScreen.selectedFrameId,
          baseLayerIndex: 0,
        }),
        { recompose: 'none' },
      )
      setSelectedLayerId(layerId)
      toast(
        isMulti
          ? '已载入 GIF：' + newFrames.length + ' 帧' +
              (prepared.intervalMs !== undefined ? '，间隔约 ' + nextInterval + ' ms' : '')
          : '已载入 ' + prepared.baseName,
        'success',
      )
      return
    }

    // 2) Non-empty timeline: add as a layer on the frames that share the current layer stack.
    const current =
      latestScreen.frames.find((frame) => frame.id === latestScreen.selectedFrameId) ??
      latestScreen.frames[latestScreen.frames.length - 1]
    if (!current) return
    const stackIds = current.layers.map((layer) => layer.id)
    let targets = latestScreen.frames.filter(
      (frame) =>
        frame.id === current.id ||
        stackIds.length === 0 ||
        stackIds.every((id) => frame.layers.some((layer) => layer.id === id)),
    )
    if (targets.length === 0) targets = [current]

    // Duplicate guard: identical content already present → don't grow frames or add a layer.
    const duplicate = targets
      .map((frame) => frame.layers.find((layer) => layerMatchesUrls(layer, sourceUrls)))
      .find(Boolean)
    if (duplicate) {
      setSelectedLayerId(duplicate.id)
      toast(isMulti ? '这个 GIF 已经添加过了' : '这张图片已经添加过了', 'info')
      return
    }

    const layerId = newScreenLayerId()
    const placement = fitLayerPlacement(prepared.width, prepared.height, 'contain')
    const newLayer: ScreenLayer = {
      id: layerId,
      name: nextLayerName(current.layers),
      type: 'image',
      visible: true,
      x: placement.x,
      y: placement.y,
      scale: placement.scale,
      dataUrl: sourceUrls[0],
      frames: isMulti ? sourceUrls : undefined,
      width: prepared.width,
      height: prepared.height,
    }

    let workFrames = latestScreen.frames
    let selectedFrameId = current.id
    let extendedTimeline = false
    const cloneFrameLayers = (frame: ScreenFrame): ScreenLayer[] =>
      frame.layers.map((layer) => ({
        ...layer,
        frames: layer.frames ? [...layer.frames] : undefined,
      }))

    // A multi-frame GIF longer than the timeline extends the timeline to its own frame count
    // (shared layers stay shared; each frame samples layerFrameIndex = i).
    if (isMulti && gifFrameCount > workFrames.length) {
      if (targets.length === workFrames.length) {
        // Normal case: every frame shares the stack — append cloned frames, keeping order.
        const template = workFrames[workFrames.length - 1]
        const extended: ScreenFrame[] = [...workFrames]
        let index = extended.length
        while (extended.length < gifFrameCount) {
          extended.push({
            ...template,
            id: newScreenFrameId(),
            layers: cloneFrameLayers(template),
            layerFrameIndex: index,
            pixels: undefined,
          })
          index += 1
        }
        workFrames = extended.map((frame, position) =>
          frame.layerFrameIndex === position ? frame : { ...frame, layerFrameIndex: position },
        )
        targets = workFrames
        extendedTimeline = true
      } else if (workFrames.length - 1 + gifFrameCount <= SCREEN_MAX_FRAMES) {
        // Distinct stacks: expand the selected target frame in place.
        const targetIndex = workFrames.findIndex((frame) => frame.id === current.id)
        const expanded: ScreenFrame[] = []
        for (let index = 0; index < gifFrameCount; index += 1) {
          expanded.push({
            ...current,
            id: newScreenFrameId(),
            layers: cloneFrameLayers(current),
            layerFrameIndex: index,
            pixels: undefined,
          })
        }
        workFrames = [
          ...workFrames.slice(0, targetIndex),
          ...expanded,
          ...workFrames.slice(targetIndex + 1),
        ]
        targets = expanded
        selectedFrameId = expanded[0]?.id ?? selectedFrameId
        extendedTimeline = true
      }
    }

    const targetIds = new Set(targets.map((frame) => frame.id))
    const nextFrames = workFrames.map((frame) => {
      if (!targetIds.has(frame.id)) return frame
      if (frame.layers.some((layer) => layer.id === layerId)) return frame
      return {
        ...frame,
        layers: [
          ...frame.layers,
          {
            ...newLayer,
            frames: newLayer.frames ? [...newLayer.frames] : undefined,
          },
        ],
      }
    })
    const nextScreen = recomposeFrames(
      {
        ...latestScreen,
        frames: nextFrames,
        intervalMs: nextInterval,
        selectedFrameId,
      },
      targetIds,
    )
    mutateScreen(
      (currentScreen) => ({
        ...currentScreen,
        frames: nextScreen.frames,
        intervalMs: nextScreen.intervalMs,
        selectedFrameId: nextScreen.selectedFrameId,
      }),
      { recompose: 'none' },
    )
    setSelectedLayerId(layerId)
    if (isMulti && gifFrameCount > latestScreen.frames.length && !extendedTimeline) {
      toast('时间轴最多 ' + SCREEN_MAX_FRAMES + ' 帧，已把 GIF 作为图层加入', 'info')
    } else if (extendedTimeline) {
      toast('已把 GIF 作为新图层加入并扩展到 ' + workFrames.length + ' 帧', 'success')
    } else {
      toast(
        isMulti
          ? '已把 GIF 作为新图层加到 ' + targets.length + ' 帧（' + gifFrameCount + ' 帧）'
          : targets.length > 1
            ? '已把「' + prepared.baseName + '」作为新图层加到 ' + targets.length + ' 帧'
            : '已把「' + prepared.baseName + '」作为新图层加入',
        'success',
      )
    }
  }

  /* ----------------------------------------------------------------- library */

  const saveLibrary = () => {
    if (frames.length === 0) {
      toast('没有可保存的帧', 'info')
      return
    }
    finalizeDeferredRecompose({ save: false })
    // legacy SaveScreenAnimationCommand stores composed pixels + interval only;
    // loading a library animation yields flat 240×135 frames without layers.
    const snapshot: ScreenFrame[] = screen.frames.map((frame) => ({
      id: newScreenFrameId(),
      durationMs: 100,
      background: '#000000',
      layers: [],
      pixels: frame.pixels ?? blankScreenPixels(),
      layerFrameIndex: -1,
    }))
    // 取最小未占用的「动画 N」编号，避免删除后再保存时重名（也兼容自定义名称）。
    const usedNames = new Set(allLibrary.map((item) => item.name))
    let nextIndex = 1
    while (usedNames.has(`动画 ${nextIndex}`)) nextIndex += 1
    const animation: ScreenAnimation = {
      id: newScreenAnimationId(),
      name: `动画 ${nextIndex}`,
      frames: snapshot,
      intervalMs: screen.intervalMs,
      savedAt: new Date().toISOString(),
    }
    mutateScreen(
      (current) => ({ ...current, library: [...current.library, animation] }),
      { snapshot: false, recompose: 'none' },
    )
    setLibrarySelectedId(animation.id)
    setLeftView('library')
    toast(`已保存「${animation.name}」`, 'success')
  }

  const loadLibrary = (animationId: string) => {
    const animation = allLibrary.find((item) => item.id === animationId)
    if (!animation || animation.frames.length === 0) return
    cancelDeferredRecompose()
    setPlaying(false)
    const loaded: ScreenFrame[] = animation.frames.map((frame) => ({
      id: newScreenFrameId(),
      durationMs: 100,
      background: '#000000',
      layers: [],
      pixels: frame.pixels ?? blankScreenPixels(),
      layerFrameIndex: -1,
    }))
    mutateScreen(
      (current) => ({
        ...current,
        frames: loaded,
        intervalMs: clamp(Math.round(animation.intervalMs || current.intervalMs || 100), 20, 2000),
        selectedFrameId: loaded[0]?.id ?? '',
      }),
      { recompose: 'none' },
    )
    setSelectedLayerId(null)
    setLeftView('timeline')
    toast(`已载入「${animation.name}」`, 'success')
  }

  const deleteLibrary = (animationId: string) => {
    if (animationId === BUILTIN_SCREEN_ANIMATION_ID) {
      toast('内置示例不可删除', 'info')
      return
    }
    const animation = screen.library.find((item) => item.id === animationId)
    if (!animation) return
    const remaining = screen.library.filter((item) => item.id !== animationId)
    mutateScreen((current) => ({ ...current, library: remaining }), {
      snapshot: false,
      recompose: 'none',
    })
    setLibrarySelectedId(remaining[remaining.length - 1]?.id ?? null)
    toast(`已删除「${animation.name}」`, 'info')
  }

  /* ------------------------------------------------------------------ output */

  const handleSaveLocal = async () => {
    finalizeDeferredRecompose({ save: false })
    await saveConfigDraft({ successMessage: '已保存到本机' })
  }

  const openSendConfirm = () => {
    if (sending || sendModal) return
    if (importBusy || rangeDialog) {
      toast('正在导入或选择 GIF 帧，请完成后再下发', 'info')
      return
    }
    if (!device || !screen) return
    if (!device.connected) {
      toast('设备未连接，无法下发到屏幕', 'error')
      return
    }
    if (device.connection !== 'usb') {
      toast('下发到屏幕仅支持 USB 有线连接', 'info')
      return
    }
    if (
      Array.isArray(device.capabilities) &&
      device.capabilities.length > 0 &&
      !device.capabilities.includes('screen')
    ) {
      toast('当前设备不支持屏幕下发', 'error')
      return
    }
    // Complete any queued shared-frame recomposition first so the send plan uses final pixels.
    finalizeDeferredRecompose()
    const freshScreen = getSessionState().config?.screen ?? screen
    const freshWorking =
      freshScreen.frames.find((frame) => frame.id === workingFrame?.id) ??
      freshScreen.frames.find((frame) => frame.id === freshScreen.selectedFrameId) ??
      freshScreen.frames[freshScreen.frames.length - 1]
    const baseScreen: ScreenConfig = freshWorking
      ? { ...freshScreen, selectedFrameId: freshWorking.id }
      : freshScreen
    const plan = getScreenSendPlan(baseScreen)
    if (plan.frames.length === 0) {
      toast('没有可下发的帧', 'info')
      return
    }
    const unresolvedIndex = plan.frames.findIndex((frame) =>
      hasUnresolvedScreenLayers(frame, baseScreen.playback),
    )
    if (unresolvedIndex >= 0) {
      toast(`第 ${unresolvedIndex + 1} 帧的图层图片尚未加载完成或已损坏，无法下发`, 'error')
      return
    }
    const intervalMs = clamp(Math.round(baseScreen.intervalMs || 100), 20, 2000)
    const warnings: string[] = []
    if (plan.cappedAt40) {
      warnings.push(`时间轴共 ${baseScreen.frames.length} 帧，超过 40 帧上限，只下发前 40 帧。`)
    }
    if (plan.limitedByBase) {
      warnings.push(
        `按基准图层限制为 ${plan.baseFrameCount} 帧，只下发前 ${plan.baseFrameCount} 帧。`,
      )
    }
    if (baseScreen.playback === 'holdLast') {
      warnings.push('播放方式为「停在末帧」，只下发最后一帧。')
    } else if (baseScreen.playback === 'once' && plan.modeAdjusted) {
      warnings.push(`播放方式为「播放一次」，会在末尾追加最后一帧，共 ${plan.frames.length} 帧。`)
    }
    if (plan.collapsedIdentical) {
      warnings.push('检测到所有下发帧画面相同，已自动合并为 1 帧（显示效果不变，可显著缩短耗时）。')
    }
    warnings.push('下发期间请勿拔线、切换 2.4G/有线或关闭键盘。')
    const playbackLabel =
      SCREEN_PLAYBACK_OPTIONS.find((option) => option.value === baseScreen.playback)?.label ??
      baseScreen.playback
    pendingSendRef.current = {
      kind: 'animation',
      frames: plan.frames,
      intervalMs,
      playback: baseScreen.playback,
    }
    pausePlayback()
    setSendProgress(null)
    setSendModal({
      params: {
        kind: 'animation',
        deviceName: device.name || '键盘',
        framesCount: plan.frames.length,
        timelineCount: baseScreen.frames.length,
        intervalMs,
        playbackLabel,
        estimatedMs: estimateScreenSendMs(plan.frames.length, intervalMs),
        warnings,
      },
      phase: 'confirm',
      startedAt: null,
    })
  }

  const openTestBarsConfirm = () => {
    if (sending || sendModal) return
    if (importBusy || rangeDialog) {
      toast('正在导入或选择 GIF 帧，请完成后再测试', 'info')
      return
    }
    if (!device) return
    if (!device.connected) {
      toast('设备未连接，无法下发色条测试', 'error')
      return
    }
    if (device.connection !== 'usb') {
      toast('下发到屏幕仅支持 USB 有线连接', 'info')
      return
    }
    if (
      Array.isArray(device.capabilities) &&
      device.capabilities.length > 0 &&
      !device.capabilities.includes('screen')
    ) {
      toast('当前设备不支持屏幕下发', 'error')
      return
    }
    pausePlayback()
    pendingSendRef.current = {
      kind: 'testBars',
      frames: [],
      intervalMs: 100,
      playback: screen?.playback ?? 'loop',
    }
    setSendProgress(null)
    setSendModal({
      params: {
        kind: 'testBars',
        deviceName: device.name || '键盘',
        framesCount: 1,
        timelineCount: frames.length,
        intervalMs: 100,
        playbackLabel: '单帧测试',
        estimatedMs: estimateScreenSendMs(1, 0),
        warnings: ['下发期间请勿拔线、切换 2.4G/有线或关闭键盘。'],
      },
      phase: 'confirm',
      startedAt: null,
    })
  }

  const cancelSendModal = () => {
    if (sendModal?.phase !== 'confirm') return
    pendingSendRef.current = null
    setSendModal(null)
  }

  const closeSendModal = () => {
    if (sendModal?.phase !== 'done') return
    pendingSendRef.current = null
    setSendModal(null)
  }

  const confirmSend = async () => {
    const modal = sendModal
    const pending = pendingSendRef.current
    if (!modal || !pending || modal.phase !== 'confirm' || !device) return
    const startedAt = Date.now()
    sendingDeviceRef.current = device.id
    setSendProgress(null)
    setSending(true)
    setSendModal({ ...modal, phase: 'sending', startedAt, success: undefined, message: undefined })
    const isTestBars = pending.kind === 'testBars'
    const failPrefix = isTestBars ? '色条测试失败' : '下发到屏幕失败'
    try {
      let encoded: string[]
      let frameCount = 1
      if (isTestBars) {
        encoded = [createScreenTestBarBase64()]
      } else {
        const resolvedFrames: ScreenFrame[] = []
        for (const frame of pending.frames) {
          if (frame.pixels) {
            resolvedFrames.push(frame)
          } else {
            const pixels =
              frame.layers.length > 0
                ? await composeFrameToDataUrl(frame, pending.playback)
                : blankScreenPixels()
            resolvedFrames.push({ ...frame, pixels })
          }
        }
        encoded = await renderScreenFramesToRgb565(resolvedFrames, pending.playback)
        frameCount = resolvedFrames.length
      }
      const result = await api.screen.send({
        deviceId: device.id,
        intervalMs: pending.intervalMs,
        frames: encoded,
      })
      const durationMs = Date.now() - startedAt
      if (result.success) {
        const message = isTestBars
          ? '色条测试已下发：左红 / 中绿 / 右蓝'
          : result.message || `已下发到屏幕：${frameCount} 帧`
        toast(message, 'success')
        setSendModal((prev) =>
          prev ? { ...prev, phase: 'done', success: true, message, durationMs } : null,
        )
      } else {
        const message = result.message || failPrefix
        toast(message, 'error')
        setSendModal((prev) =>
          prev ? { ...prev, phase: 'done', success: false, message, durationMs } : null,
        )
      }
    } catch (error) {
      const message = `${failPrefix}：${error instanceof Error ? error.message : String(error)}`
      toast(message, 'error')
      setSendModal((prev) =>
        prev
          ? { ...prev, phase: 'done', success: false, message, durationMs: Date.now() - startedAt }
          : null,
      )
    } finally {
      pendingSendRef.current = null
      sendingDeviceRef.current = null
      setSendProgress(null)
      setSending(false)
    }
  }

  const connected = Boolean(device?.connected)
  const wired = connected && device?.connection === 'usb'
  const sendDisabled = sending || Boolean(sendModal) || !connected || !wired || frames.length === 0
  const sendPercent = sendProgress ? Math.round(sendProgress.progress * 100) : null
  const sendFrameText = sendProgress && sendProgress.frameCount > 0
    ? `第 ${Math.max(1, Math.min(sendProgress.frameCount, sendProgress.frameIndex))} / ${sendProgress.frameCount} 帧`
    : ''
  const sendTip = sending
    ? sendProgress
      ? `正在下发到屏幕 ${sendPercent ?? 0}%${sendFrameText ? ` · ${sendFrameText}` : ''}`
      : '正在下发到屏幕'
    : !connected
      ? '设备未连接'
      : !wired
        ? '下发到屏幕仅支持 USB 有线连接'
        : frames.length === 0
          ? '还没有可下发的帧'
          : `下发 ${outgoingCount} 帧到屏幕`
  const positionText = frames.length === 0 ? '还没有帧' : `第 ${workingFrameIndex + 1} / ${frames.length} 帧`

  return (
    <>
      <div className="lighting screen-page" ref={pageRef}>
      <div
        className={`lighting__preview screen-preview${
          focused && !leaving ? ' screen-preview--focused' : ''
        }${leaving ? ' screen-preview--leaving' : ''}`}
      >
        <div className="screen-stage">
          <div className="screen-stage__kb">
            <KeyboardBoard
              screenContent={
                <div
                  className={`screen-interactive${draggingLayer ? ' is-dragging' : ''}${
                    playing ? ' is-playing' : ''
                  }`}
                  data-screen-preview
                  onPointerDown={onPreviewPointerDown}
                  onPointerMove={onPreviewPointerMove}
                  onPointerUp={finishPreviewDrag}
                  onPointerCancel={finishPreviewDrag}
                  onWheel={onPreviewWheel}
                >
                  <ScreenArt frame={workingFrame} live={livePreview} playback={screen.playback} />
                </div>
              }
              connection={device?.connection === 'wireless' ? 'wireless' : 'usb'}
            />
          </div>
        </div>

        <aside
          className="lighting-action-panel screen-action-panel"
          aria-label="屏幕动画输出"
        >
          <div className="lighting-action-panel__head">
            <span className="lighting-action-panel__title">屏幕动画</span>
            <span
              className={`lighting-action-panel__dot${playing || sending ? ' is-live' : ''}`}
              aria-hidden="true"
            />
          </div>
          <span className="lighting-action-panel__meta">
            {sending
              ? sendProgress
                ? `下发中 ${sendPercent ?? 0}%${sendFrameText ? ` · ${sendFrameText}` : ''}`
                : '准备下发…'
              : playing
                ? `播放中 · 第 ${workingFrameIndex + 1} / ${frames.length} 帧`
                : frames.length === 0
                  ? '暂无帧'
                  : `第 ${workingFrameIndex + 1} / ${frames.length} 帧 · ${screen.intervalMs} ms`}
          </span>
          <Tooltip content={sendTip}>
            <button
              type="button"
              className={`lighting-action-panel__btn${sending ? ' is-busy' : ''}`}
              data-action="screen-send"
              disabled={sendDisabled}
              onClick={openSendConfirm}
            >
              {sending ? (sendProgress ? `下发 ${sendPercent ?? 0}%` : '下发中…') : '下发到屏幕'}
            </button>
          </Tooltip>
        </aside>
      </div>

      <section className="lighting__editor screen-editor" aria-label="屏幕动画编辑">
        <div className="editor-grid screen-editor-grid">
          {/* ---------- Column 1: timeline / animation library ---------- */}
          <div
            ref={framesPaneRef}
            className={`editor-col editor-col--effects screen-col-frames${
              playing ? ' is-previewing' : ''
            }`}
          >
            <div className="editor-col__title">
              <h3>{leftView === 'timeline' ? '时间轴' : '动画库'}</h3>
              <Segmented
                className="screen-view-tabs"
                ariaLabel="时间轴或动画库"
                activeIndex={leftView === 'timeline' ? 0 : 1}
                count={2}
              >
                <button
                  type="button"
                  className={`segmented__btn${leftView === 'timeline' ? ' is-active' : ''}`}
                  data-left-view="timeline"
                  aria-pressed={leftView === 'timeline'}
                  onClick={() => setLeftView('timeline')}
                >
                  时间轴
                </button>
                <button
                  type="button"
                  className={`segmented__btn${leftView === 'library' ? ' is-active' : ''}`}
                  data-left-view="library"
                  aria-pressed={leftView === 'library'}
                  onClick={() => setLeftView('library')}
                >
                  动画库
                </button>
              </Segmented>
            </div>

            {leftView === 'timeline' ? (
              <>
                {frames.length === 0 ? (
                  <div className="gif-empty screen-empty">
                    <span className="screen-empty__icon" aria-hidden="true">
                      <Film size={18} strokeWidth={1.8} />
                    </span>
                    <span className="gif-empty__title">时间轴是空的</span>
                    <span className="gif-empty__desc">导入图片 / GIF，或载入内置示例开始</span>
                    <div className="screen-empty__actions">
                      <button
                        type="button"
                        className="mini-btn"
                        disabled={importBusy}
                        onClick={() => void importImageFromFile()}
                      >
                        导入图片 / GIF
                      </button>
                      <button
                        type="button"
                        className="mini-btn"
                        disabled={builtinAnimations.length === 0}
                        onClick={() => loadLibrary(BUILTIN_SCREEN_ANIMATION_ID)}
                      >
                        载入示例
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="screen-frame-grid" role="listbox" aria-label="帧时间轴">
                    {frames.map((frame, index) => {
                      const active = index === selectedFrameIndex
                      return (
                        <button
                          key={frame.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          aria-label={`第 ${index + 1} 帧`}
                          data-frame-index={index}
                          className={`screen-frame-tile${active ? ' is-active' : ''}`}
                          onClick={() => selectFrame(frame.id)}
                        >
                          <span className="screen-frame-tile__art">
                            <ScreenArt frame={frame} />
                          </span>
                          <span className="screen-frame-tile__num">{index + 1}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
                <div className="screen-toolbar">
                  <Tooltip content="导入图片 / GIF（生成时间轴或添加为新图层）">
                    <button
                      type="button"
                      className="mini-btn screen-toolbar__primary"
                      aria-label="导入图片或GIF到时间轴"
                      data-action="screen-import-timeline"
                      disabled={importBusy}
                      onClick={() => void importImageFromFile()}
                    >
                      <ImagePlus size={13} strokeWidth={2} />
                      导入
                    </button>
                  </Tooltip>
                  <span className="mini-pill screen-count-pill">{frames.length} 帧</span>
                  <span className="screen-toolbar__spacer" />
                  <Tooltip content="把当前时间轴保存到动画库">
                    <button
                      type="button"
                      className="icon-action-btn icon-action-btn--sm"
                      aria-label="把当前时间轴保存到动画库"
                      data-action="screen-library-save-inline"
                      disabled={frames.length === 0}
                      onClick={saveLibrary}
                    >
                      <Save size={13} strokeWidth={2} />
                    </button>
                  </Tooltip>
                  <Tooltip content="撤销修改">
                    <button
                      type="button"
                      className="icon-action-btn icon-action-btn--sm"
                      aria-label="撤销修改"
                      data-action="screen-undo"
                      disabled={undoCount === 0}
                      onClick={undo}
                    >
                      <Undo2 size={13} strokeWidth={2} />
                    </button>
                  </Tooltip>
                  <Tooltip content="删除当前帧">
                    <button
                      type="button"
                      className="icon-action-btn icon-action-btn--sm"
                      aria-label="删除当前帧"
                      disabled={!workingFrame}
                      onClick={deleteFrame}
                    >
                      <Trash2 size={13} strokeWidth={2} />
                    </button>
                  </Tooltip>
                  <Tooltip content="清空全部帧">
                    <button
                      type="button"
                      className="icon-action-btn icon-action-btn--sm"
                      aria-label="清空全部帧"
                      disabled={frames.length === 0}
                      onClick={clearFrames}
                    >
                      <Eraser size={13} strokeWidth={2} />
                    </button>
                  </Tooltip>
                </div>
              </>
            ) : (
              <>
                {allLibrary.length === 0 ? (
                  <div className="gif-empty screen-empty">
                    <span className="screen-empty__icon" aria-hidden="true">
                      <Save size={18} strokeWidth={1.8} />
                    </span>
                    <span className="gif-empty__title">还没有保存的动画</span>
                    <span className="gif-empty__desc">把当前时间轴存为动画后可随时载入</span>
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={frames.length === 0}
                      onClick={saveLibrary}
                    >
                      保存当前时间轴
                    </button>
                  </div>
                ) : (
                  <div className="screen-lib-grid" role="listbox" aria-label="动画库">
                    {allLibrary.map((animation) => {
                      const active = animation.id === librarySelectedId
                      const builtin = animation.id === BUILTIN_SCREEN_ANIMATION_ID
                      return (
                        <button
                          key={animation.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          data-animation-id={animation.id}
                          data-builtin={builtin ? 'true' : undefined}
                          className={`screen-lib-tile${active ? ' is-active' : ''}`}
                          onClick={() => setLibrarySelectedId(animation.id)}
                          onDoubleClick={() => loadLibrary(animation.id)}
                        >
                          <span className="screen-lib-tile__art">
                            <ScreenArt frame={animation.frames[0]} />
                            {builtin && <span className="screen-lib-tile__badge">内置</span>}
                          </span>
                          <span className="screen-lib-tile__body">
                            <strong>{animation.name}</strong>
                            <em>
                              {animation.frames.length} 帧 · {animation.intervalMs} ms
                            </em>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
                <div className="screen-toolbar screen-toolbar--library">
                  <Tooltip content="保存当前时间轴到动画库">
                    <button
                      type="button"
                      className="mini-btn"
                      aria-label="保存当前时间轴到动画库"
                      data-action="screen-library-save"
                      disabled={frames.length === 0}
                      onClick={saveLibrary}
                    >
                      <Save size={12} strokeWidth={2} />
                      保存当前
                    </button>
                  </Tooltip>
                  <Tooltip content="载入选中动画">
                    <button
                      type="button"
                      className="mini-btn"
                      aria-label="载入选中动画"
                      data-action="screen-library-load"
                      disabled={!librarySelected}
                      onClick={() => librarySelected && loadLibrary(librarySelected.id)}
                    >
                      <FolderOpen size={12} strokeWidth={2} />
                      载入
                    </button>
                  </Tooltip>
                  <Tooltip
                    content={
                      librarySelected?.id === BUILTIN_SCREEN_ANIMATION_ID
                        ? '内置示例不可删除'
                        : '删除选中动画'
                    }
                  >
                    <button
                      type="button"
                      className="mini-btn"
                      aria-label="删除选中动画"
                      data-action="screen-library-delete"
                      disabled={
                        !librarySelected || librarySelected.id === BUILTIN_SCREEN_ANIMATION_ID
                      }
                      onClick={() => librarySelected && deleteLibrary(librarySelected.id)}
                    >
                      <Trash2 size={12} strokeWidth={2} />
                      删除
                    </button>
                  </Tooltip>
                </div>
              </>
            )}
          </div>

          {/* ---------- Column 2: playback, interval & output ---------- */}
          <div className="editor-col editor-col--tuning screen-col-stage">
            <div className="editor-col__title">
              <h3>播放与输出</h3>
              <span className="mini-pill">
                {playing ? '播放中' : frames.length === 0 ? '暂无帧' : positionText}
              </span>
            </div>

            <div className="screen-tuning-stack">
              <div className="screen-transport">
                <button
                  type="button"
                  className={`screen-play-btn${playing ? ' is-playing' : ''}`}
                  aria-pressed={playing}
                  data-action="screen-play"
                  disabled={frames.length === 0}
                  onClick={togglePlayback}
                >
                  {playing ? (
                    <Pause size={12} strokeWidth={2.4} />
                  ) : (
                    <Play size={12} strokeWidth={2.4} />
                  )}
                  {playing ? '暂停' : '播放'}
                </button>
                <div className="screen-mode-row">
                  <span className="screen-mode-label">播放方式</span>
                  <Segmented
                    className="screen-playback-tabs"
                    ariaLabel="播放方式"
                    activeIndex={Math.max(
                      0,
                      SCREEN_PLAYBACK_OPTIONS.findIndex((option) => option.value === screen.playback),
                    )}
                    count={SCREEN_PLAYBACK_OPTIONS.length}
                  >
                    {SCREEN_PLAYBACK_OPTIONS.map((option) => {
                      const active = screen.playback === option.value
                      return (
                        <Tooltip key={option.value} content={option.hint}>
                          <button
                            type="button"
                            className={`segmented__btn${active ? ' is-active' : ''}`}
                            data-playback={option.value}
                            aria-pressed={active}
                            onClick={() => changePlayback(option.value)}
                          >
                            {option.label}
                          </button>
                        </Tooltip>
                      )
                    })}
                  </Segmented>
                </div>
              </div>

              <div className="screen-fields-row">
                <label className="screen-field-card">
                  <span className="screen-field-card__label">帧间隔</span>
                  <span className="screen-field-card__control">
                    <input
                      type="number"
                      className="screen-num-input"
                      min={20}
                      max={2000}
                      step={10}
                      value={intervalText}
                      aria-label="帧间隔"
                      onChange={(event) => commitInterval(event.target.value, false)}
                      onBlur={(event) => commitInterval(event.target.value, true)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur()
                      }}
                    />
                    <span className="screen-unit">ms</span>
                  </span>
                </label>
                <div className="screen-field-card screen-field-card--select">
                  <span className="screen-field-card__label">基准图层</span>
                  <span className="screen-field-card__control">
                    <SelectMenu
                      ariaLabel="基准图层"
                      value={baseLayerValue}
                      disabled={!workingFrame || workingFrame.layers.length === 0}
                      options={[
                        { value: 0, label: '自动（取最长）' },
                        ...(workingFrame?.layers ?? []).map((layer, index) => ({
                          value: index + 1,
                          label: `${layer.name || '图层'} · ${layer.frames?.length ?? 1} 帧`,
                        })),
                      ]}
                      onChange={(value) => changeBaseLayer(Number(value))}
                    />
                  </span>
                </div>
              </div>

              <div className="screen-output-panel">
                <div className="screen-output-panel__head">
                  <span className="screen-output-panel__title">输出</span>
                  <span className="screen-output-hint">
                    待下发 <strong>{outgoingCount}</strong> 帧
                  </span>
                </div>
                <div className="screen-output-panel__row">
                  <Tooltip content="发送左红 / 中绿 / 右蓝三条竖条，用于确认屏幕颜色通道（需 USB 有线）">
                    <button
                      type="button"
                      className="mini-btn"
                      data-action="screen-test-bars"
                      disabled={sending || Boolean(sendModal) || !wired}
                      onClick={openTestBarsConfirm}
                    >
                      <Palette size={12} strokeWidth={2} />
                      色条测试
                    </button>
                  </Tooltip>
                  <button
                    type="button"
                    className="mini-btn"
                    data-action="screen-save-local"
                    onClick={() => void handleSaveLocal()}
                  >
                    <Save size={12} strokeWidth={2} />
                    保存到本机
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* ---------- Column 3: layers + transform ---------- */}
          <div className="editor-col editor-col--tuning screen-col-layers">
            <div className="editor-col__title">
              <h3>图层</h3>
              <div className="screen-head-actions">
                <span className="mini-pill">{workingFrame?.layers.length ?? 0} 个</span>
              </div>
            </div>

            <div
              ref={layerListRef}
              className={`screen-layer-list${layerDragId ? ' is-sorting' : ''}`}
              role="listbox"
              aria-label="图层列表"
            >
              {displayLayers.map((layer) => {
                const active = layer.id === selectedLayer?.id
                const layerName = layer.name || '图层'
                const layerFrames = layer.frames?.length ?? 1
                const dragging = layerDragId === layer.id
                const dropEdge =
                  layerDropTarget?.layerId === layer.id ? layerDropTarget.edge : null
                return (
                  <div
                    key={layer.id}
                    role="option"
                    aria-selected={active}
                    tabIndex={0}
                    data-layer-id={layer.id}
                    className={`screen-layer-row${active ? ' is-active' : ''}${
                      layer.visible ? '' : ' is-hidden'
                    }${dragging ? ' is-dragging' : ''}${
                      dropEdge ? ` is-drop-${dropEdge}` : ''
                    }`}
                    onClick={() => {
                      if (suppressLayerClickRef.current) return
                      setSelectedLayerId(layer.id)
                    }}
                    onPointerDown={(event) => beginLayerDrag(event, layer.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        setSelectedLayerId(layer.id)
                      }
                    }}
                  >
                    <button
                      type="button"
                      className="screen-layer-row__grip"
                      aria-label={`拖动调整 ${layerName} 的顺序`}
                      disabled={displayLayers.length < 2}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <GripVertical size={13} strokeWidth={2} />
                    </button>
                    <span className="screen-layer-row__thumb" aria-hidden="true">
                      {layer.dataUrl ? (
                        <img src={layer.dataUrl} alt="" draggable={false} />
                      ) : (
                        <ImagePlus size={13} strokeWidth={2} />
                      )}
                    </span>
                    <span className="screen-layer-row__body">
                      <span className="screen-layer-row__name">{layerName}</span>
                      <span className="screen-layer-row__meta">
                        {layer.width && layer.height ? `${layer.width}×${layer.height}` : '—'}
                        {layerFrames > 1 ? ` · ${layerFrames} 帧` : ' · 静态'}
                        {layer.visible ? '' : ' · 已隐藏'}
                      </span>
                    </span>
                    <div className="screen-layer-row__actions">
                      <Tooltip content={layer.visible ? '隐藏图层' : '显示图层'}>
                        <button
                          type="button"
                          className={`screen-layer-vis${layer.visible ? ' is-on' : ''}`}
                          aria-label={layer.visible ? `隐藏图层 ${layerName}` : `显示图层 ${layerName}`}
                          aria-pressed={layer.visible}
                          onClick={(event) => {
                            event.stopPropagation()
                            toggleLayerVisible(layer.id)
                          }}
                        >
                          {layer.visible ? (
                            <Eye size={13} strokeWidth={2} />
                          ) : (
                            <EyeOff size={13} strokeWidth={2} />
                          )}
                        </button>
                      </Tooltip>
                      <Tooltip content="删除图层">
                        <button
                          type="button"
                          className="screen-layer-delete"
                          aria-label={`删除 ${layerName}`}
                          onClick={(event) => {
                            event.stopPropagation()
                            deleteLayer(layer.id)
                          }}
                        >
                          <Trash2 size={13} strokeWidth={2} />
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                )
              })}
              {displayLayers.length === 0 && (
                <div className="screen-layer-empty">该帧还没有图层</div>
              )}
            </div>

            <div className="screen-layer-transform">
              <div className="screen-layer-tools">
                <Tooltip content="左旋 90°">
                  <button
                    type="button"
                    className="icon-action-btn icon-action-btn--sm"
                    aria-label="左旋90度"
                    disabled={!selectedLayer}
                    onClick={() => rotateSelectedLayer(-90)}
                  >
                    <RotateCcw size={13} strokeWidth={2} />
                  </button>
                </Tooltip>
                <Tooltip content="右旋 90°">
                  <button
                    type="button"
                    className="icon-action-btn icon-action-btn--sm"
                    aria-label="右旋90度"
                    disabled={!selectedLayer}
                    onClick={() => rotateSelectedLayer(90)}
                  >
                    <RotateCw size={13} strokeWidth={2} />
                  </button>
                </Tooltip>
                <span className="screen-scale-label">缩放</span>
                <span className="screen-scale-value">
                  {selectedLayer ? `${scalePercent}%` : '—'}
                </span>
              </div>
              <Slider
                ariaLabel="图层大小"
                value={scalePercent}
                min={5}
                max={400}
                step={1}
                disabled={!selectedLayer}
                onChange={handleScaleChange}
              />
              {selectedLayer ? (
                <div className="screen-layer-note">
                  拖拽移动 · 滚轮缩放 · 旋转 ±90° · 同步同图层所有帧
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>
      </div>

      {rangeDialog && (
        <GifRangeDialog
          open
          baseName={rangeDialog.baseName}
          totalFrames={rangeDialog.totalFrames}
          maxFrames={SCREEN_MAX_FRAMES}
          previewFrames={rangeDialog.previewFrames}
          onCancel={() => closeRangeDialog(null)}
          onApply={(selection) => closeRangeDialog(selection)}
        />
      )}

      {sendModal && (
        <SendScreenModal
          open
          params={sendModal.params}
          phase={sendModal.phase}
          success={sendModal.success}
          message={sendModal.message}
          progress={sendProgress}
          startedAt={sendModal.startedAt}
          durationMs={sendModal.durationMs}
          onCancel={cancelSendModal}
          onConfirm={() => void confirmSend()}
          onClose={closeSendModal}
        />
      )}
    </>
  )
}