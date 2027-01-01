/**
 * Global notification contract (self-drawn bottom-right overlay window).
 *
 * All notifications are produced in the main process (`NotificationService`) and rendered by a
 * dedicated transparent frameless overlay window (`?overlay=notifications`) at the bottom-right
 * of the screen. No Windows native notification window is used; the overlay also works while the
 * main window is minimized or hidden in the tray.
 */

export type NoticeTone = 'info' | 'success' | 'warning' | 'error'

export type NoticeCategory =
  | 'device-connect'
  | 'device-disconnect'
  | 'apply-success'
  | 'apply-failure'
  | 'switch'
  | 'dpi'
  | 'error'

/** One card currently shown by the overlay window. */
export interface AppNotification {
  id: number
  category: NoticeCategory
  tone: NoticeTone
  title: string
  body?: string
  detail?: string
  createdAt: number
  /** Marked while the exit animation plays; the service removes it shortly afterwards. */
  leaving?: boolean
}

/** Input accepted by `NotificationService.push()`. */
export interface NotificationInput {
  category: NoticeCategory
  tone: NoticeTone
  title: string
  body?: string
  detail?: string
  /** Override auto-dismiss duration in milliseconds. */
  durationMs?: number
}

/** Module event names surfaced by the shell notification layer. */
export const MODULE_EVENT_DPI_CHANGED = 'mouse.dpi-changed'
export const MODULE_EVENT_BACKGROUND_ERROR = 'background.error'

/** Payload of `MODULE_EVENT_DPI_CHANGED`: the mouse switched its active DPI stage on-device. */
export interface DpiChangedEventPayload {
  deviceId?: string
  deviceName?: string
  stageId: number
  stageCount?: number
  x: number
  y: number
}

/** Payload of `MODULE_EVENT_BACKGROUND_ERROR`: a module's background task failed. */
export interface BackgroundErrorEventPayload {
  title?: string
  message: string
  detail?: string
}

/** Host utility-process -> module backend event names (transport bridge). */
export const HOST_EVENT_DPI_CHANGED = 'host.dpi-changed'
export const HOST_EVENT_BACKGROUND_ERROR = 'host.background-error'

/* ---------- User-configurable notification settings (persisted in GlobalSettings) ---------- */

export type NotificationCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
export type NotificationDensity = 'comfortable' | 'compact'
export type NotificationDisplayTarget = 'follow-main' | 'cursor' | 'primary' | 'specific'
export type NotificationSoundStyle = 'classic' | 'bell' | 'wood' | 'pulse' | 'drop'

export const NOTIFICATION_SOUND_STYLES: ReadonlyArray<{
  value: NotificationSoundStyle
  label: string
  desc: string
}> = [
  { value: 'classic', label: '经典', desc: '清脆双音，当前默认' },
  { value: 'bell', label: '风铃', desc: '玻璃风铃，明亮通透' },
  { value: 'wood', label: '木音', desc: '木质马林巴，温暖柔和' },
  { value: 'pulse', label: '脉冲', desc: '轻电子音，现代干净' },
  { value: 'drop', label: '水滴', desc: '水滴轻响，圆润上扬' },
]

/** One persisted entry in the notification history list. */
export interface NotificationHistoryEntry {
  id: number
  category: NoticeCategory
  tone: NoticeTone
  title: string
  body?: string
  detail?: string
  createdAt: number
}

/** Display descriptor exposed to settings for the multi-monitor picker. */
export interface DisplayOption {
  id: number
  label: string
  primary: boolean
  width: number
  height: number
}

export interface NotificationSettings {
  /** Master switch; explicit test notifications still show when off. */
  enabled: boolean
  /** Category switches: device connect/disconnect, apply success/failure, background switches, DPI, errors. */
  deviceConnect: boolean
  deviceDisconnect: boolean
  applySuccess: boolean
  applyFailure: boolean
  backgroundSwitch: boolean
  dpi: boolean
  errors: boolean
  /** Screen corner / offset / card geometry. */
  position: NotificationCorner
  width: number
  margin: number
  gap: number
  radius: number
  /** Background opacity percentage (60..98). */
  opacity: number
  maxVisible: number
  /** Multiplier applied to default auto-dismiss durations (0.5..2). */
  durationScale: number
  density: NotificationDensity
  hoverPause: boolean
  clickToOpen: boolean
  animation: boolean
  /** Play a soft chime when a new card appears. */
  sound: boolean
  /** Chime volume percentage (0..100). */
  soundVolume: number
  /** Chime timbre/note-pattern preset. */
  soundStyle: NotificationSoundStyle
  /** Keep error cards on screen until manually dismissed (no auto-dismiss timer). */
  errorPersistent: boolean
  /** Suppress notifications while a game is active (fullscreen game or game-rule app). */
  muteInGame: boolean
  /** Do-not-disturb schedule in local time (HH:MM, may wrap over midnight). */
  dndEnabled: boolean
  dndStart: string
  dndEnd: string
  /** Weekday indexes (0 = Sunday .. 6 = Saturday) the DND schedule applies to. */
  dndDays: number[]
  /** Keep error notifications during quiet hours. */
  dndAllowErrors: boolean
  /** Which display the overlay attaches to. */
  display: NotificationDisplayTarget
  displayId: number | null
}

export const NOTIFICATION_OVERLAY_TITLE = '2InHub Notifications'

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: true,
  deviceConnect: true,
  deviceDisconnect: true,
  applySuccess: true,
  applyFailure: true,
  backgroundSwitch: true,
  dpi: true,
  errors: true,
  position: 'bottom-right',
  width: 352,
  margin: 24,
  gap: 10,
  radius: 18,
  opacity: 90,
  maxVisible: 4,
  durationScale: 1,
  density: 'comfortable',
  hoverPause: true,
  clickToOpen: true,
  animation: true,
  sound: false,
  soundVolume: 70,
  soundStyle: 'classic',
  errorPersistent: false,
  muteInGame: false,
  dndEnabled: false,
  dndStart: '22:00',
  dndEnd: '08:00',
  dndDays: [0, 1, 2, 3, 4, 5, 6],
  dndAllowErrors: true,
  display: 'follow-main',
  displayId: null,
}

const NOTIFICATION_CORNERS: readonly NotificationCorner[] = [
  'bottom-right',
  'bottom-left',
  'top-right',
  'top-left',
]

const NOTIFICATION_DISPLAY_TARGETS: readonly NotificationDisplayTarget[] = [
  'follow-main',
  'cursor',
  'primary',
  'specific',
]

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

function normalizeTime(value: unknown, fallback: string): string {
  return typeof value === 'string' && TIME_PATTERN.test(value) ? value : fallback
}

function normalizeDays(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value)) return [...fallback]
  const days = new Set<number>()
  for (const item of value) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 6) {
      days.add(item)
    }
  }
  return [...days].sort((a, b) => a - b)
}

/** Next local 08:00 (today if still ahead, otherwise tomorrow), used by tray/UI snooze. */
export function nextMorningTimestamp(now = Date.now(), hour = 8): number {
  const target = new Date(now)
  target.setHours(hour, 0, 0, 0)
  if (target.getTime() <= now) target.setDate(target.getDate() + 1)
  return target.getTime()
}

/** Human-readable remaining snooze duration, e.g. `28 分钟` / `1 小时 5 分钟`. */
export function formatPauseRemaining(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`
}

function numberInRange(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

export function normalizeNotificationSettings(value: unknown): NotificationSettings {
  const raw =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const d = DEFAULT_NOTIFICATION_SETTINGS
  const position = NOTIFICATION_CORNERS.includes(raw.position as NotificationCorner)
    ? (raw.position as NotificationCorner)
    : d.position
  // Older builds stored one `device` / `apply` switch; migrate both halves from it.
  const legacyDevice = typeof raw.device === 'boolean' ? raw.device : undefined
  const legacyApply = typeof raw.apply === 'boolean' ? raw.apply : undefined
  return {
    enabled: boolOr(raw.enabled, d.enabled),
    deviceConnect: boolOr(raw.deviceConnect, legacyDevice ?? d.deviceConnect),
    deviceDisconnect: boolOr(raw.deviceDisconnect, legacyDevice ?? d.deviceDisconnect),
    applySuccess: boolOr(raw.applySuccess, legacyApply ?? d.applySuccess),
    applyFailure: boolOr(raw.applyFailure, legacyApply ?? d.applyFailure),
    backgroundSwitch: boolOr(raw.backgroundSwitch, d.backgroundSwitch),
    dpi: boolOr(raw.dpi, d.dpi),
    errors: boolOr(raw.errors, d.errors),
    position,
    width: Math.round(numberInRange(raw.width, d.width, 300, 460)),
    margin: Math.round(numberInRange(raw.margin, d.margin, 8, 64)),
    gap: Math.round(numberInRange(raw.gap, d.gap, 4, 18)),
    radius: Math.round(numberInRange(raw.radius, d.radius, 8, 24)),
    opacity: Math.round(numberInRange(raw.opacity, d.opacity, 60, 98)),
    maxVisible: Math.round(numberInRange(raw.maxVisible, d.maxVisible, 1, 6)),
    durationScale: Math.round(numberInRange(raw.durationScale, d.durationScale, 0.5, 2) * 100) / 100,
    density: raw.density === 'compact' ? 'compact' : 'comfortable',
    hoverPause: boolOr(raw.hoverPause, d.hoverPause),
    clickToOpen: boolOr(raw.clickToOpen, d.clickToOpen),
    animation: boolOr(raw.animation, d.animation),
    sound: boolOr(raw.sound, d.sound),
    soundVolume: Math.round(numberInRange(raw.soundVolume, d.soundVolume, 0, 100)),
    soundStyle: NOTIFICATION_SOUND_STYLES.some((item) => item.value === raw.soundStyle)
      ? (raw.soundStyle as NotificationSoundStyle)
      : d.soundStyle,
    errorPersistent: boolOr(raw.errorPersistent, d.errorPersistent),
    muteInGame: boolOr(raw.muteInGame, d.muteInGame),
    dndEnabled: boolOr(raw.dndEnabled, d.dndEnabled),
    dndStart: normalizeTime(raw.dndStart, d.dndStart),
    dndEnd: normalizeTime(raw.dndEnd, d.dndEnd),
    dndDays: normalizeDays(raw.dndDays, d.dndDays),
    dndAllowErrors: boolOr(raw.dndAllowErrors, d.dndAllowErrors),
    display: NOTIFICATION_DISPLAY_TARGETS.includes(raw.display as NotificationDisplayTarget)
      ? (raw.display as NotificationDisplayTarget)
      : d.display,
    displayId:
      typeof raw.displayId === 'number' && Number.isFinite(raw.displayId)
        ? Math.round(raw.displayId)
        : null,
  }
}
