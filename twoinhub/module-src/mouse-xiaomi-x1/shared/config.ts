export const DPI_MIN = 50
export const DPI_MAX = 26000
export const DPI_STEP = 50

export const POLLING_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const
/** Firmware rate code is a bit mask: 125Hz=0x01 ... 8000Hz=0x40 (verified on X1 firmware V1012). */
export const POLLING_RATE_TO_CODE: Record<number, number> = {
  125: 0x01,
  250: 0x02,
  500: 0x04,
  1000: 0x08,
  2000: 0x10,
  4000: 0x20,
  8000: 0x40,
}

export const DEFAULT_POLLING_CODE_TO_RATE: Record<number, number> = Object.fromEntries(
  Object.entries(POLLING_RATE_TO_CODE).map(([hz, code]) => [code, Number(hz)]),
)

/** Device button slot IDs on group 0x04. Verified from native GetSingleButton reads. */
export const X1_BUTTON_IDS = [1, 2, 3, 4, 5, 11] as const
export type X1ButtonId = (typeof X1_BUTTON_IDS)[number]

export const X1_BUTTON_LABELS: Record<number, string> = {
  1: '左键',
  2: '右键',
  3: '中键',
  4: '后退',
  5: '前进',
  11: 'DPI 键',
}

/** Default hardware bindings (`type`, `code`) read from X1 defaults. */
export const DEFAULT_BUTTON_TUPLES: Record<number, { type: number; code: number }> = {
  1: { type: 1, code: 1 },
  2: { type: 1, code: 2 },
  3: { type: 1, code: 3 },
  4: { type: 1, code: 4 },
  5: { type: 1, code: 5 },
  11: { type: 9, code: 3 },
}

/** Default DPI indicator colors (matching device X1 stage colors). */
export const DEFAULT_STAGE_COLORS = ['#ff3b30', '#b119e5', '#2f6bff', '#24d14c', '#ff9f1c', '#00c8d7']
export const DEFAULT_DPI_VALUES = [400, 800, 1600, 3200, 6400, 12800]

export interface DpiStage {
  /** 1-based firmware stage ID. */
  id: number
  x: number
  y: number
  /** DPI stage indicator color hex (group 0x05 sub 0x05/0x85, stored per stage on device). */
  color: string
}

export interface MouseLightingState {
  enabled: boolean
  /** 0..100 UI percent (converted to 0..255 byte on wire). */
  brightness: number
  /** `#rrggbb` logo RGB color. */
  color: string
}

export interface ButtonBinding {
  profileId: number
  buttonId: number
  type: number
  code: number
  param1: number
  param2: number
  label: string
}

export interface MouseParams {
  profileId: number
  profileIds: number[]
  activeStageId: number
  stageCount: number
  /** Maximum stages accepted by the X1 DPI-all block (firmware payload 0x38 fits 8; DLL validates 1..6). */
  maxStageCount: number
  /** true = X/Y linked (同步), false = 启用 X-Y 独立调节. */
  xyLinked: boolean
  stages: DpiStage[]
  pollingRate: number
  /** 0 = 低, 1 = 高 (静默高度). */
  lod: number
  motionSync: boolean
  rippleControl: boolean
  angleSnap: boolean
  autoSleepEnabled: boolean
  sleepTimeSeconds: number
  /** Low-battery LED warning threshold (0–100%, 0 = disabled). Verified X1 command: Get 08:82 data[0], Set 08:02 [value]. */
  lowBatteryThreshold: number
  lighting: MouseLightingState
  /** Bindings for the active profileId only. */
  buttons: ButtonBinding[]
  sensorCode: number | null
}

/** Partial patch sent by `config.apply`. Only present keys are written to the mouse. */
export interface MouseConfigPatch {
  profileId?: number
  activeStageId?: number
  xyLinked?: boolean
  stages?: DpiStage[]
  stageCount?: number
  pollingRate?: number
  lod?: number
  motionSync?: boolean
  rippleControl?: boolean
  angleSnap?: boolean
  autoSleepEnabled?: boolean
  sleepTimeSeconds?: number
  lowBatteryThreshold?: number
  lighting?: Partial<MouseLightingState>
  buttons?: Array<{ buttonId: number; type: number; code: number; param1?: number; param2?: number }>
}

export interface MouseLinkStatus {
  batteryPercent: number | null
  charging: boolean
  firmware: string
  connection: 'usb' | 'wireless' | 'offline'
  connected: boolean
  productId: number
  linkWarning?: string | null
  /** Last completed feature transaction round-trip latency in milliseconds. */
  latencyMs?: number | null
  /** Sensor model code (group 0x07 sub 0x01 data[1], e.g. 0x51 for PAW3395-class X1 sensor). */
  sensorCode?: number | null
}

/**
 * Deep-merges two `config.apply` patches so debounced slider/color bursts never drop
 * sibling fields (`lighting` subfields, per-stage `x/y/color` by stage `id`).
 */
export function mergeMouseConfigPatch(base: MouseConfigPatch, next: MouseConfigPatch): MouseConfigPatch {
  const out: MouseConfigPatch = { ...base, ...next }

  if (base.lighting || next.lighting) {
    out.lighting = { ...(base.lighting ?? {}), ...(next.lighting ?? {}) }
  }

  if (base.stages || next.stages) {
    const merged: DpiStage[] = []
    const byId = new Map<number, DpiStage>()
    for (const s of base.stages ?? []) {
      const copy = { ...s }
      byId.set(s.id, copy)
      merged.push(copy)
    }
    for (const s of next.stages ?? []) {
      const existing = byId.get(s.id)
      if (existing) {
        Object.assign(existing, s)
      } else {
        const copy = { ...s }
        byId.set(s.id, copy)
        merged.push(copy)
      }
    }
    out.stages = merged
  }

  return out
}

/**
 * Applies a `config.apply` patch onto a snapshot optimistically (no device round-trip).
 * Mirrors the merge rules in `X1Device.applyPatch` so a click is reflected immediately in the
 * UI; the next device read-back snapshot replaces this optimistic copy with hardware truth.
 * Profile switches reload the whole profile from the device, so they are left untouched.
 */
export function applyMouseConfigPatch(current: MouseParams, patch: MouseConfigPatch): MouseParams {
  if (patch.profileId !== undefined && patch.profileId !== current.profileId) return current
  const next: MouseParams = {
    ...current,
    stages: current.stages.map((stage) => ({ ...stage })),
    lighting: { ...current.lighting },
    buttons: current.buttons.map((button) => ({ ...button })),
  }
  let stages = next.stages
  if (patch.stages) {
    for (const incoming of patch.stages) {
      const existing = stages.find((stage) => stage.id === incoming.id)
      if (existing) {
        existing.x = clampDpi(incoming.x)
        existing.y = clampDpi(incoming.y)
        if (typeof incoming.color === 'string' && incoming.color) existing.color = incoming.color
      } else {
        stages.push({
          id: incoming.id,
          x: clampDpi(incoming.x),
          y: clampDpi(incoming.y),
          color: incoming.color || DEFAULT_STAGE_COLORS[(incoming.id - 1) % DEFAULT_STAGE_COLORS.length],
        })
      }
    }
  }
  const xyLinked = patch.xyLinked ?? current.xyLinked
  if (patch.xyLinked !== undefined) next.xyLinked = patch.xyLinked
  if (xyLinked) for (const stage of stages) stage.y = stage.x

  if (patch.stageCount !== undefined) {
    const target = Math.max(1, Math.min(6, Math.round(patch.stageCount)))
    while (stages.length < target) {
      const id = stages.length + 1
      const value = clampDpi(DEFAULT_DPI_VALUES[id - 1] ?? 1600)
      stages.push({
        id,
        x: value,
        y: value,
        color: DEFAULT_STAGE_COLORS[(id - 1) % DEFAULT_STAGE_COLORS.length],
      })
    }
    stages = stages.slice(0, target)
    next.stages = stages
    next.stageCount = target
  }
  if (patch.activeStageId !== undefined && stages.some((stage) => stage.id === patch.activeStageId)) {
    next.activeStageId = patch.activeStageId
  } else if (!stages.some((stage) => stage.id === next.activeStageId)) {
    next.activeStageId = stages[0]?.id ?? 1
  }
  if (patch.pollingRate !== undefined) next.pollingRate = patch.pollingRate
  if (patch.lod !== undefined) next.lod = patch.lod
  if (patch.motionSync !== undefined) next.motionSync = patch.motionSync
  if (patch.rippleControl !== undefined) next.rippleControl = patch.rippleControl
  if (patch.angleSnap !== undefined) next.angleSnap = patch.angleSnap
  if (patch.autoSleepEnabled !== undefined) next.autoSleepEnabled = patch.autoSleepEnabled
  if (patch.sleepTimeSeconds !== undefined) next.sleepTimeSeconds = patch.sleepTimeSeconds
  if (patch.lowBatteryThreshold !== undefined) {
    next.lowBatteryThreshold = Math.max(0, Math.min(100, Math.round(patch.lowBatteryThreshold)))
  }
  if (patch.lighting) next.lighting = { ...next.lighting, ...patch.lighting }
  if (patch.buttons) {
    for (const binding of patch.buttons) {
      const existing = next.buttons.find((button) => button.buttonId === binding.buttonId)
      if (existing) {
        existing.type = binding.type
        existing.code = binding.code
        existing.param1 = binding.param1 ?? 0
        existing.param2 = binding.param2 ?? 0
      }
    }
  }
  next.stages = stages
  return next
}

export interface MouseConfigSnapshot {
  deviceId: string
  config: MouseParams
  link: MouseLinkStatus
}

/**
 * 顺序档号：固件 profileId 可能跳号（如当前固件解出 [1, 3]），UI 一律按
 * profileIds 中的位置显示为 板载1/板载2/板载3…；切档、写按键仍用真实 profileId。
 */
export function profileDisplayNo(profileId: number, profileIds?: number[]): number {
  if (Array.isArray(profileIds)) {
    const index = profileIds.indexOf(profileId)
    if (index >= 0) return index + 1
  }
  return profileId
}

export interface MouseButtonSlotInfo {
  id: number
  label: string
}

export const MOUSE_BUTTON_SLOTS: MouseButtonSlotInfo[] = X1_BUTTON_IDS.map((id) => ({
  id,
  label: X1_BUTTON_LABELS[id] ?? `按键 ${id}`,
}))

export function clampDpi(value: number): number {
  if (!Number.isFinite(value)) return DPI_MIN
  const clamped = Math.min(DPI_MAX, Math.max(DPI_MIN, Math.round(value)))
  // Firmware accepts 50-step values from 50..26000 (verified slider scale in device driver).
  return Math.min(DPI_MAX, Math.max(DPI_MIN, Math.round(clamped / DPI_STEP) * DPI_STEP))
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff }
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase()
}
