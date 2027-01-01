/**
 * Shared device configuration schema.
 * Mirrors the 旧版 keyboard module (凌豹K98Pro) semantics; all values are plain JSON
 * so they can cross IPC, be persisted by the main process, and be diffed for
 * draft / applied state tracking.
 */

export type LayerId = 'default' | 'fn1' | 'fn2' | 'tap'

export type BindingCategory = 'keyboard' | 'mouse' | 'media' | 'macro' | 'command' | 'combo'

export interface MacroTrigger {
  playMode: 1 | 2 | 4
  count: number
}

export interface KeyBinding {
  category: BindingCategory
  target: string
  label: string
  macroTrigger?: MacroTrigger
}

export interface RemapProfile {
  id: string
  name: string
  /** keyId (k0..k96) -> binding; absent key means it keeps its default key function. */
  layers: Record<LayerId, Record<string, KeyBinding>>
}

export interface RemapConfig {
  profiles: RemapProfile[]
  activeProfileId: string
  activeLayer: LayerId
}

export type LightingMode = 'basic' | 'firmware' | 'custom' | 'perkey' | 'music' | 'gif' | 'off'

export interface BasicLightingConfig {
  effectId: string
  color: string
  rainbow: boolean
  /** 0..100, firmware quantizes to 6 levels (0..6) */
  brightness: number
  /** 0..100, firmware quantizes to 6 levels (0..6) */
  speed: number
  /** 灯光方向（仅支持方向的 K108 灯效生效） */
  direction: boolean
}

export interface FirmwareLightingConfig {
  effectId: string
  brightness: number
  speed: number
  /** 灯光方向（仅支持方向的 K108 灯效生效） */
  direction: boolean
}

/** 旧版「自定义模式」(固定彩色灯效 id 21)：可改主色并逐键绘制，无速度/七彩选项。 */
export interface CustomLightingConfig {
  effectId: '21'
  color: string
  /** LED index -> #RRGGBB */
  colors: Record<number, string>
}

export interface PerKeyLightingConfig {
  /** LED index -> #RRGGBB */
  colors: Record<number, string>
  /** 逐键定色画笔颜色 */
  brush: string
}

/** 逐键配色预设（与 旧版 PerKeyPreset 导入导出 JSON 兼容）。 */
export interface PerKeyPreset {
  name: string
  colors: Record<number, string>
}

export interface MusicSchemeConfig {
  /** hue range start 0..1 (full color wheel) */
  hue0: number
  /** hue range end 0..1, may wrap past 1 */
  hue1: number
  /** saturation 0.2..1 */
  sat: number
}

export interface MusicLightingConfig {
  patternId: string
  /** 0..100 brightness percentage */
  brightness: number
  /** legacy speed factor 0.6..2.04 (1.2 = 100%) */
  speed: number
  /** smoothing window in seconds, 0.02 .. 0.30 */
  smooth: number
  /** 0.4x .. 2.0x */
  gain: number
  /** 0.5x .. 2.5x */
  sensitivity: number
  chromatic: boolean
  /** OC 加速模式：仅 USB 有线连接可用 */
  ocMode: boolean
  /** 0..COLOR_SCHEMES.length-1 preset, or COLOR_SCHEMES.length for customScheme */
  schemeId: number
  customScheme: MusicSchemeConfig
  color: string
}

export interface GifLightingConfig {
  gifId: string
  playing: boolean
  loop: boolean
  /** 0.25x .. 4x */
  speed: number
  /** 0..100 */
  brightness: number
  alignMode: 'auto' | 'fill' | 'manual'
  numpad: 'auto' | 'skip' | 'keep'
  offsetX: number
  offsetRows: number
  scaleX: number
  /** true = 按 GIF 原速；false = 固定帧间隔 frameMs */
  nativeTiming: boolean
  frameMs: number
  favoriteIds: string[]
}

/**
 * 凌豹K98Pro 氛围灯条 / 侧灯（128 字节灯效参数表内字段）。
 * mode: 0=关闭, 1=左右平滑彩虹渐变, 2=整体彩虹渐变, 3=纯色, 4=纯色呼吸；
 * color: 0=红 1=绿 2=蓝 3=黄 4=品红 5=青 6=白（仅 mode 3/4 有效）；
 * brightness / speed: 0..4 档。
 */
export interface StripLightingConfig {
  mode: number
  color: number
  brightness: number
  speed: number
}

export interface StripsLightingConfig {
  ambient: StripLightingConfig
  side: StripLightingConfig
}

export interface LightingConfig {
  mode: LightingMode
  basic: BasicLightingConfig
  firmware: FirmwareLightingConfig
  custom: CustomLightingConfig
  perKey: PerKeyLightingConfig
  music: MusicLightingConfig
  gif: GifLightingConfig
  strips: StripsLightingConfig
}

export const DEFAULT_STRIP_LIGHTING: StripLightingConfig = {
  mode: 0,
  color: 0,
  brightness: 4,
  speed: 4,
}

/** 补齐旧版配置缺失的 strips / 方向字段并把数值钳制到固件档位范围。 */
export function ensureStripsConfig(lighting: LightingConfig): void {
  const raw = (lighting as LightingConfig & {
    strips?: Partial<StripsLightingConfig>
  }).strips
  const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
    return Math.min(max, Math.max(min, Math.round(value)))
  }
  const normalize = (value: unknown): StripLightingConfig => {
    const item = (value ?? {}) as Partial<StripLightingConfig>
    return {
      mode: clampInt(item.mode, 0, 4, DEFAULT_STRIP_LIGHTING.mode),
      color: clampInt(item.color, 0, 6, DEFAULT_STRIP_LIGHTING.color),
      brightness: clampInt(item.brightness, 0, 4, DEFAULT_STRIP_LIGHTING.brightness),
      speed: clampInt(item.speed, 0, 4, DEFAULT_STRIP_LIGHTING.speed),
    }
  }
  lighting.strips = {
    ambient: normalize(raw?.ambient),
    side: normalize(raw?.side),
  }
  if (lighting.basic && typeof lighting.basic === 'object') {
    if (typeof lighting.basic.direction !== 'boolean') lighting.basic.direction = false
    if (!Number.isFinite(lighting.basic.brightness)) lighting.basic.brightness = 80
    if (!Number.isFinite(lighting.basic.speed)) lighting.basic.speed = 67
  }
  if (lighting.firmware && typeof lighting.firmware === 'object') {
    if (typeof lighting.firmware.direction !== 'boolean') lighting.firmware.direction = false
    if (!Number.isFinite(lighting.firmware.brightness)) lighting.firmware.brightness = 80
    if (!Number.isFinite(lighting.firmware.speed)) lighting.firmware.speed = 67
  }
}

export const SCREEN_WIDTH = 240
export const SCREEN_HEIGHT = 135
export const SCREEN_MAX_FRAMES = 40
export const SCREEN_INTERVAL_MIN = 20
export const SCREEN_INTERVAL_MAX = 2000

export interface MacroEntry {
  id: string
  key: string
  isDown: boolean
  isMouse: boolean
  delayMs: number
}

export const MACRO_NAME_MAX_LENGTH = 4

export interface MacroSlot {
  /** M1..M15 */
  id: string
  /** Optional custom display name; omitted means the default 「宏 N」. */
  name?: string
  entries: MacroEntry[]
  /** 1 = 执行次数, 2 = 循环直到任意按键按下, 4 = 循环直到按键松开 */
  playMode: 1 | 2 | 4
  count: number
}

/**
 * 屏幕图层（对齐 旧版图层模型）。
 * x/y 为 240×135 设计画布中的左上角像素坐标（旧版 X/Y），scale 为源位图像素倍率，
 * 源位图保存在 dataUrl/frames 中（保留屏幕外的完整像素，拖动/缩放/旋转不会破坏性裁切）。
 * type/rotation/opacity/text/color/fontSize 为旧版本字段，仅用于迁移。
 */
export interface ScreenLayer {
  id: string
  name: string
  type: 'text' | 'image'
  visible: boolean
  /** legacy ScreenLayer.X/Y: top-left in 240x135 design pixels */
  x: number
  y: number
  /** legacy ScreenLayer.Scale: multiplier of natural source pixel size */
  scale: number
  /** Legacy normalized-center model fields (migrated on load). */
  rotation?: number
  opacity?: number
  text?: string
  color?: string
  fontSize?: number
  /** Current/first frame source (data URL) for image / GIF layers. */
  dataUrl?: string
  /** All frames of a multi-frame GIF layer (data URLs); dataUrl mirrors frame 0. */
  frames?: string[]
  /** Natural source pixel size (legacy ScreenLayer.Width/Height / Scale base). */
  width?: number
  height?: number
}

export interface ScreenFrame {
  id: string
  durationMs: number
  background: string
  layers: ScreenLayer[]
  /**
   * 旧版 ScreenFrameItem.Pixels / Thumbnail：按 240×135 合成后的屏幕输出位图（PNG data URL）。
   * 预览、时间轴缩略图、动画库、下发都以它为准；修改图层后由合成器重新生成。
   */
  pixels?: string
  /**
   * legacy ScreenFrameItem.LayerFrameIndex: which frame of multi-frame layers this
   * timeline frame samples. Undefined/-1 = derive from playback mode (0 / last).
   */
  layerFrameIndex?: number
}

export interface ScreenAnimation {
  id: string
  name: string
  frames: ScreenFrame[]
  intervalMs: number
  savedAt: string
}

export interface ScreenConfig {
  frames: ScreenFrame[]
  intervalMs: number
  playback: 'loop' | 'once' | 'holdLast'
  selectedFrameId: string
  library: ScreenAnimation[]
  /**
   * legacy ScreenBaseLayerIndex: 0 = auto (longest layer frame count),
   * 1..N = use that layer's frame count as the timeline/send length limit.
   */
  baseLayerIndex?: number
  /**
   * 2 = 旧版 图层模型（x/y 左上角像素坐标 + pixels 合成位图）；
   * 缺省/1 = 旧版归一化中心 + 逐帧 DOM 渲染模型，加载时自动迁移。
   */
  version?: number
}

export interface SettingsConfig {
  productColor: number
  /** Legacy K98 fields kept for profile compatibility; K108 UI uses response/sleep below. */
  tap: { enabled: boolean; ms: number }
  sleep: { enabled: boolean; units: number }
  debounce: { enabled: boolean; level: number }
  /** K108 按键响应时间：1..3 档。 */
  response: number
  /** K108 硬件禁用 Win / Alt+F4 / Alt+Tab。 */
  winDisable: boolean
  altF4Disable: boolean
  altTabDisable: boolean
  /** 仅切换键盘预览的 Mac 键名显示，不改变实际按键行为。 */
  macMode: boolean
  /** 默认层 W/A/S/D 与方向键互换（实际写入键盘）。 */
  wasdSwap: boolean
  /** 开启 WASD 交换前保存的 8 个键位原始绑定，关闭时用于还原。 */
  wasdSwapBackup: Record<string, KeyBinding> | null
  /** Win 键锁定（由驱动运行期间拦截左右 Win 键）。 */
  winLock: boolean
  screenTimeSyncedAt: string | null
}

/** Legacy K98 Tap slider bounds (kept so older configs can be parsed). */
export const TAP_MS_MIN = 1
export const TAP_MS_MAX = 127
/** Legacy K98 debounce bounds (kept for config/profile schema compatibility). */
export const DEBOUNCE_LEVEL_MIN = 1
export const DEBOUNCE_LEVEL_MAX = 5
export const RESPONSE_LEVEL_MIN = 1
export const RESPONSE_LEVEL_MAX = 3
/** K108 键盘休眠时间设定：0=不休眠, 1=1分钟, 2=5分钟, 3=30分钟。 */
export const SLEEP_OPTIONS = [
  { units: 0, label: '不休眠' },
  { units: 1, label: '1 分钟' },
  { units: 2, label: '5 分钟' },
  { units: 3, label: '30 分钟' },
] as const
export const SLEEP_UNITS: readonly number[] = SLEEP_OPTIONS.map((option) => option.units)
/** 主页外观配色数量（与 renderer/data/catalog.ts 的 SKINS 对齐）。 */
export const PRODUCT_COLOR_COUNT = 1
export const DEFAULT_PRODUCT_COLOR = 0

export const DEFAULT_SETTINGS: SettingsConfig = {
  productColor: DEFAULT_PRODUCT_COLOR,
  tap: { enabled: false, ms: 127 },
  sleep: { enabled: true, units: 2 },
  debounce: { enabled: false, level: 2 },
  response: 2,
  winDisable: false,
  altF4Disable: false,
  altTabDisable: false,
  macMode: false,
  wasdSwap: false,
  wasdSwapBackup: null,
  winLock: false,
  screenTimeSyncedAt: null,
}

function clampSettingsInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

const BINDING_CATEGORIES: readonly BindingCategory[] = [
  'keyboard',
  'mouse',
  'media',
  'macro',
  'command',
  'combo',
]

function normalizeWasdBackup(raw: unknown): Record<string, KeyBinding> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: Record<string, KeyBinding> = {}
  for (const [keyId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const item = value as Partial<KeyBinding>
    if (
      typeof item.category !== 'string' ||
      !BINDING_CATEGORIES.includes(item.category as BindingCategory) ||
      typeof item.target !== 'string' ||
      item.target.length === 0 ||
      typeof item.label !== 'string'
    ) {
      continue
    }
    const binding: KeyBinding = {
      category: item.category as BindingCategory,
      target: item.target,
      label: item.label,
    }
    const trigger = item.macroTrigger
    if (
      trigger &&
      typeof trigger === 'object' &&
      (trigger.playMode === 1 || trigger.playMode === 2 || trigger.playMode === 4) &&
      typeof trigger.count === 'number' &&
      Number.isFinite(trigger.count)
    ) {
      binding.macroTrigger = {
        playMode: trigger.playMode,
        count: Math.max(1, Math.round(trigger.count)),
      }
    }
    out[keyId] = binding
  }
  return Object.keys(out).length > 0 ? out : null
}

/** 归一化并补齐旧版配置缺失的键盘设置字段。 */
export function normalizeSettingsConfig(raw: unknown): SettingsConfig {
  const source = (raw && typeof raw === 'object' ? raw : {}) as {
    productColor?: unknown
    tap?: { enabled?: unknown; ms?: unknown }
    sleep?: { enabled?: unknown; units?: unknown }
    debounce?: { enabled?: unknown; level?: unknown }
    response?: unknown
    winDisable?: unknown
    altF4Disable?: unknown
    altTabDisable?: unknown
    macMode?: unknown
    wasdSwap?: unknown
    wasdSwapBackup?: unknown
    winLock?: unknown
    screenTimeSyncedAt?: unknown
  }
  const productColor = clampSettingsInt(
    source.productColor,
    0,
    PRODUCT_COLOR_COUNT - 1,
    DEFAULT_SETTINGS.productColor,
  )
  const tapMs = clampSettingsInt(
    source.tap?.ms,
    TAP_MS_MIN,
    TAP_MS_MAX,
    DEFAULT_SETTINGS.tap.ms,
  )
  const rawSleepUnits = clampSettingsInt(
    source.sleep?.units,
    SLEEP_UNITS[0],
    SLEEP_UNITS[SLEEP_UNITS.length - 1],
    DEFAULT_SETTINGS.sleep.units,
  )
  // Snap legacy / out-of-range sleep units to the closest supported menu option.
  const sleepUnits = SLEEP_UNITS.reduce(
    (best, units) => (Math.abs(units - rawSleepUnits) < Math.abs(best - rawSleepUnits) ? units : best),
    SLEEP_UNITS[0],
  )
  const debounceLevel = clampSettingsInt(
    source.debounce?.level,
    DEBOUNCE_LEVEL_MIN,
    DEBOUNCE_LEVEL_MAX,
    DEFAULT_SETTINGS.debounce.level,
  )
  const response = clampSettingsInt(
    source.response,
    RESPONSE_LEVEL_MIN,
    RESPONSE_LEVEL_MAX,
    DEFAULT_SETTINGS.response,
  )
  const syncedAt =
    typeof source.screenTimeSyncedAt === 'string' && source.screenTimeSyncedAt.length > 0
      ? source.screenTimeSyncedAt
      : null
  return {
    productColor,
    tap: {
      enabled: typeof source.tap?.enabled === 'boolean' ? source.tap.enabled : DEFAULT_SETTINGS.tap.enabled,
      ms: tapMs,
    },
    sleep: {
      enabled:
        typeof source.sleep?.enabled === 'boolean' ? source.sleep.enabled : DEFAULT_SETTINGS.sleep.enabled,
      units: sleepUnits,
    },
    debounce: {
      enabled:
        typeof source.debounce?.enabled === 'boolean'
          ? source.debounce.enabled
          : DEFAULT_SETTINGS.debounce.enabled,
      level: debounceLevel,
    },
    response,
    winDisable:
      typeof source.winDisable === 'boolean' ? source.winDisable : DEFAULT_SETTINGS.winDisable,
    altF4Disable:
      typeof source.altF4Disable === 'boolean' ? source.altF4Disable : DEFAULT_SETTINGS.altF4Disable,
    altTabDisable:
      typeof source.altTabDisable === 'boolean' ? source.altTabDisable : DEFAULT_SETTINGS.altTabDisable,
    macMode: typeof source.macMode === 'boolean' ? source.macMode : DEFAULT_SETTINGS.macMode,
    wasdSwap: typeof source.wasdSwap === 'boolean' ? source.wasdSwap : DEFAULT_SETTINGS.wasdSwap,
    wasdSwapBackup: normalizeWasdBackup(source.wasdSwapBackup),
    winLock: typeof source.winLock === 'boolean' ? source.winLock : DEFAULT_SETTINGS.winLock,
    screenTimeSyncedAt: syncedAt,
  }
}

/** 就地归一化整个配置里的 settings 字段（供旧配置加载迁移使用）。 */
export function ensureSettingsConfig(config: DeviceConfig): void {
  config.settings = normalizeSettingsConfig(config.settings)
}

/**
 * 将界面设置映射为 凌豹K108Pro 设置字段（有线 64 字节 / 2.4G 16 字节同源）。
 * 休眠关闭等价于「不休眠」（下发 0）。
 */
export function toDeviceSettingsPayload(settings: SettingsConfig): {
  sleep: number
  response: number
  winDisable: boolean
  altF4Disable: boolean
  altTabDisable: boolean
} {
  const normalized = normalizeSettingsConfig(settings)
  return {
    sleep: normalized.sleep.enabled ? normalized.sleep.units : 0,
    response: normalized.response,
    winDisable: normalized.winDisable,
    altF4Disable: normalized.altF4Disable,
    altTabDisable: normalized.altTabDisable,
  }
}

export interface DeviceConfig {
  lighting: LightingConfig
  remap: RemapConfig
  macros: MacroSlot[]
  screen: ScreenConfig
  settings: SettingsConfig
}

export const LAYER_IDS: LayerId[] = ['default', 'fn1', 'fn2', 'tap']

export const DEFAULT_PROFILE_ID = 'profile-factory'

export function createDefaultConfig(): DeviceConfig {
  const emptyLayers = (): Record<LayerId, Record<string, KeyBinding>> => ({
    default: {},
    fn1: {},
    fn2: {},
    tap: {},
  })

  // 默认配置不预置演示键位，所有按键保持默认功能，由用户主动指派。
  const factoryLayers = emptyLayers()

  const macros: MacroSlot[] = Array.from({ length: 15 }, (_, index) => {
    const id = `M${index + 1}`
    return { id, playMode: 1, count: 1, entries: [] }
  })

  return {
    lighting: {
      mode: 'basic',
      basic: {
        effectId: '1',
        color: '#e5e5e5',
        rainbow: false,
        brightness: 80,
        speed: 67,
        direction: false,
      },
      firmware: {
        effectId: '8',
        brightness: 80,
        speed: 67,
        direction: false,
      },
      custom: {
        effectId: '21',
        color: '#e5e5e5',
        colors: {},
      },
      perKey: { colors: {}, brush: '#e5e5e5' },
      music: {
        patternId: 'm01',
        brightness: 100,
        speed: 1.2,
        smooth: 0.1,
        gain: 1,
        sensitivity: 1,
        chromatic: true,
        ocMode: false,
        schemeId: 0,
        customScheme: { hue0: 0, hue1: 1, sat: 1 },
        color: '#e5e5e5',
      },
      gif: {
        gifId: 'builtin-wave',
        playing: true,
        loop: true,
        speed: 1,
        brightness: 100,
        alignMode: 'auto',
        numpad: 'auto',
        offsetX: 0,
        offsetRows: 0,
        scaleX: 1,
        nativeTiming: true,
        frameMs: 80,
        favoriteIds: ['builtin-wave', 'builtin-heart'],
      },
      strips: {
        ambient: { mode: 0, color: 0, brightness: 4, speed: 4 },
        side: { mode: 0, color: 0, brightness: 4, speed: 4 },
      },
    },
    remap: {
      profiles: [
        {
          id: DEFAULT_PROFILE_ID,
          name: '出厂配置',
          layers: factoryLayers,
        },
      ],
      activeProfileId: DEFAULT_PROFILE_ID,
      activeLayer: 'default',
    },
    macros,
    screen: {
      // 不预置演示帧：屏幕动画时间轴默认从空白开始，由用户导入图片 / GIF。
      frames: [],
      intervalMs: 100,
      playback: 'loop',
      selectedFrameId: '',
      library: [],
      version: 2,
    },
    settings: {
      ...DEFAULT_SETTINGS,
      tap: { ...DEFAULT_SETTINGS.tap },
      sleep: { ...DEFAULT_SETTINGS.sleep },
      debounce: { ...DEFAULT_SETTINGS.debounce },
    },
  }
}