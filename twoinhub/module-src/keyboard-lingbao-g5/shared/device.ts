import type { BindingCategory, DeviceConfig, LightingConfig, MacroSlot, SettingsConfig } from './config'

export type DeviceKind = 'keyboard' | 'mouse' | 'unknown'

export type DeviceConnection = 'usb' | 'wireless' | 'offline'

export interface Rgb {
  r: number
  g: number
  b: number
}

export interface DeviceInfo {
  id: string
  name: string
  model: string
  kind: DeviceKind
  vendorId: number
  productId: number
  connected: boolean
  capabilities: string[]
  batteryPercent: number | null
  charging?: boolean
  batteryState?: string
  batteryLow?: boolean
  batteryUpdatedAt?: number
  powerUnlocked?: boolean
  firmware: string
  connection: DeviceConnection
  ledCount: number
  /** Which transport produced this device (mock simulation vs native Node HID host). */
  transport?: 'node' | 'mock'
}

export interface LightingRequest {
  mode: 'static' | 'perkey' | 'off'
  colors?: Record<number, Rgb>
  brightness?: number
  speed?: number
}

export interface LightingApplyRequest {
  deviceId: string
  request: LightingRequest
}

export interface LightingFrameRequest {
  deviceId: string
  /** LED index -> #RRGGBB for the current frame. */
  colors: Record<number, string>
}

/** Music rhythm engine configuration sent to the native Node backend (mirrors MusicLightingConfig). */
export interface MusicEngineConfig {
  patternId: string
  brightness: number
  speed: number
  smooth: number
  gain: number
  sensitivity: number
  chromatic: boolean
  ocMode: boolean
  schemeId: number
  customScheme: { hue0: number; hue1: number; sat: number }
  color: string
}

export interface MusicEngineStartRequest {
  deviceId: string
  config: MusicEngineConfig
}

/** Latest backend music engine state + rendered frame (also used to drive the preview). */
export interface MusicEngineStatus {
  deviceId: string
  /** 'backend' = native Node backend renderer; 'mock' = mock transport (renderer falls back to preview simulation). */
  engine: 'backend' | 'mock'
  running: boolean
  patternId: string
  framesRendered: number
  frameVersion: number
  /** LED index -> #RRGGBB of the most recent rendered frame. */
  frame: Record<number, string>
  silent: boolean
  audioActive: boolean
  /** 0..100 max band level from the live system audio capture. */
  audioLevel: number
  audioPeak: number
  audioBass: number
  audioMid: number
  audioError?: string | null
  lastError: string | null
  renderMs?: number
  tickMs?: number
}

/** GIF lighting backend playback configuration (mirrors GifLightingConfig timing fields). */
export interface GifEngineConfig {
  gifId: string
  brightness: number
  speed: number
  loop: boolean
  nativeTiming: boolean
  frameMs: number
  startFrame?: number
}

/** Compact LED frame table produced by the main-process GIF decoder/aligner. */
export interface GifEngineFramesPayload {
  leds: number[]
  frames: (string | null)[][]
  delays: number[]
}

export interface GifEngineStartRequest {
  deviceId: string
  config: GifEngineConfig
  data: GifEngineFramesPayload
}

export interface GifEngineUpdateRequest {
  deviceId: string
  config: GifEngineConfig
  seekFrame?: number
}

/** Latest backend GIF player state + current frame (used to drive the preview). */
export interface GifEngineStatus {
  deviceId: string
  /** 'backend' = native Node backend player; 'mock' = mock transport (renderer falls back to local preview). */
  engine: 'backend' | 'mock'
  running: boolean
  gifId: string
  frameIndex: number
  frameCount: number
  framesRendered: number
  frameVersion: number
  /** LED index -> #RRGGBB of the current frame. */
  frame: Record<number, string>
  lastError: string | null
  tickMs?: number
}

/** Screen animation upload request. Frames are base64-encoded 240x135 RGB565 (2 bytes/pixel). */
export interface ScreenSendRequest {
  deviceId: string
  intervalMs: number
  frames: string[]
}

/** Progress events pushed from the Node backend while uploading screen frames page-by-page. */
export interface ScreenSendProgress {
  deviceId: string
  /** 0..1 across all pages of all uploaded frames */
  progress: number
  /** 1-based frame currently being written */
  frameIndex: number
  frameCount: number
}

/** One composed GIF frame returned by the screen image picker (raw RGBA, converted to PNG data URLs in the renderer). */
export interface ScreenPickFrame {
  width: number
  height: number
  rgbaBase64: string
}

/** Result of picking/decoding a screen image or GIF (shared by timeline import and layer import). */
export interface ScreenGifRangeRequest {
  /** 0-based inclusive start frame */
  start: number
  /** Number of contiguous frames to take (clamped to 1..40) */
  count: number
}

export interface ScreenPickResult {
  fileName: string
  baseName: string
  isGif: boolean
  /** Original file path (used to decode a selected GIF range without reopening the picker). */
  filePath?: string
  /** Static image (or GIF first frame) as a data URL. */
  dataUrl?: string
  /** Natural canvas size for GIFs (static image size is read from the decoded <img>). */
  width?: number
  height?: number
  /** Total decoded GIF frame count before any range selection. */
  totalFrames?: number
  /** True when GIF has more than 40 frames and the renderer must ask the user to pick a range. */
  rangeRequired?: boolean
  /** Small PNG previews for every GIF frame (only sent when rangeRequired is true). */
  previewFrames?: string[]
  /** Composed GIF frames (at most 40). */
  frames?: ScreenPickFrame[]
  /** Per-frame delays in ms for GIFs (all frames for rangeRequired, otherwise selected frames). */
  delaysMs?: number[]
}

/** Realtime streaming diagnostics returned by the native backend (used by future UI and probes). */
export interface LightingStreamStatus {
  deviceId: string
  connection: 'usb' | 'wireless' | 'offline'
  streamActive: boolean
  framesSent: number
  framesReceived?: number
  framesCoalesced?: number
  lastStreamError: string | null
  pumpPeriodMs?: number
  pumpElapsedMs?: number
  tuning?: {
    pageDelayMs: number
    paletteSize: number
    fullFrameMode: boolean
    brightnessPercent: number
    lastFramePages: number
    lastFrameGroups: number
    lastFrameSendMs: number
    isWired: boolean
  }
}

export interface ConfigApplyRequest {
  deviceId: string
  config: DeviceConfig
}

/**
 * Keyboard settings write (Tap / 休眠 / 去抖) via the K75 0x04 settings table.
 * Lighting is carried as the baseline so writing settings never resets the current
 * lighting effect / strips back to a default payload.
 */
export interface SettingsApplyRequest {
  deviceId: string
  settings: SettingsConfig
  lighting: LightingConfig
}

export interface ApplyResult {
  success: boolean
  message: string
  /** ISO time of the readback performed after a successful write. */
  readAt?: string
  durationMs?: number
}
/** One key binding sent to the Node backend for a keymap write. */
export interface KeymapBindingInput {
  /** keyId in the canonical layout (k0..k95) */
  key: string
  /** Raw key label (e.g. Q / LShift / Num /) used to resolve the firmware slot */
  keyLabel: string
  category: BindingCategory
  target: string
  label: string
  playMode?: number
  count?: number
}

export interface KeymapApplyRequest {
  deviceId: string
  /** 0 = 默认, 1 = FN1, 2 = FN2, 3 = Tap */
  layer: number
  bindings: KeymapBindingInput[]
  macros: MacroSlot[]
  /** Key labels whose slots should be written back to their factory slot code. */
  resetKeys?: string[]
  /** Re-send the macro table even if no binding in this layer references a macro. */
  forceMacros?: boolean
}

/** One non-empty slot decoded from a keyboard keymap layer (read back over wired HID). */
export interface KeymapSlotRecord {
  slot: number
  /** Raw 4-byte slot code as 0x-prefixed hex. */
  code: string
  /** Canonical key label (layout raw / cap name), e.g. Q / Num* / Num Enter. */
  keyLabel: string
  category: BindingCategory | string
  target: string
  label: string
  /** True when the slot differs from the factory default table. */
  changed?: boolean
  playMode?: number
  count?: number
}

export interface KeymapLayerTable {
  /** 0 = 默认, 1 = FN1, 2 = FN2, 3 = Tap */
  layer: number
  /** Raw 512-byte table as lowercase hex. */
  table: string
  slots: KeymapSlotRecord[]
}

/** Input event captured by the native global hook (macro recording). */
export interface InputCapturedEvent {
  name: string
  down: boolean
}

/** Macro JSON import/export item (UI-facing normalized shape). */
export interface MacroFileEntry {
  key: string
  isDown: boolean
  isMouse: boolean
  delayMs: number
}

export interface MacroFileItem {
  /** Firmware slot id M1..M15 when the file provides one. */
  id?: string
  /** Optional custom name. */
  name?: string
  playMode: 1 | 2 | 4
  count: number
  entries: MacroFileEntry[]
}

export interface BatteryReadResult {
  success: boolean
  percent: number | null
  charging: boolean
  state?: string
  message?: string
  low?: boolean
  updatedAt?: number
}

/** Explicit g5Power-only results. A missing/unavailable reading is never a percentage. */
export interface G5PowerFieldRange { at: number; min: number; max: number }
export type G5PowerFieldName = 'mode' | 'color' | 'brightness' | 'speed'
export interface G5PowerZoneInfo {
  id: string
  label: string
  evidence: string
  fields: Partial<Record<G5PowerFieldName, G5PowerFieldRange>>
}
export interface G5PowerInfoResult {
  success: boolean
  message?: string
  supported: boolean
  zonesWiredOnly?: boolean
  evidence?: string
  protection?: string | null
  zones?: G5PowerZoneInfo[]
}
export interface G5ZoneValuesResult {
  success: boolean
  message?: string
  zones?: Record<string, Partial<Record<G5PowerFieldName, number>>>
  /** Full signed config block as hex, for change-conflict checking only. Never log or display it. */
  zoneSnapshot?: string
  state?: string
}
export interface G5ZoneWriteRequest {
  deviceId: string
  patch: Record<string, Partial<Record<G5PowerFieldName, number>>>
  baseSnapshot?: string
  /** Required for inferred K87/K75 mappings; has no effect on reference/upstream profiles. */
  acknowledgedInferred?: boolean
}
export interface G5ZoneWriteResult {
  success: boolean
  message?: string
  zones?: Record<string, Partial<Record<G5PowerFieldName, number>>>
  state?: string
  /** New accepted config block for the next conflict-check; never display raw hardware config. */
  zoneSnapshot?: string
}
