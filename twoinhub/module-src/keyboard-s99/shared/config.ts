/**
 * Shared device configuration schema.
 * Follows the VGN S99 firmware semantics (3-byte keymap values + 16-macro table);
 * all values are plain JSON so they can cross IPC, be persisted by the main
 * process, and be diffed for draft / applied state tracking.
 */

export type LayerId = 'default' | 'fn1'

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
  /** S99 改键选项的 3 字节固件键值（原样下发）。 */
  value?: [number, number, number]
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
  /** lighting data 模式号：6=常亮, 1=随波逐流, 2=彩云纷飞, 3=峰回路转, 5=呼吸, 7=踏雪无痕, 8=泛起涟漪, 9=奔逸绝尘, 10=暗流涌动, 13=大鹏展翅, 14=川流不息, 15=落雨纷纷, 16=左右逢源 */
  effectId: string
  color: string
  rainbow: boolean
  /** 0..100, firmware quantizes to 6 levels (0/20/40/60/80/100) */
  brightness: number
  /** 0..100, firmware quantizes to 5 levels */
  speed: number
  /** 设备方向参数：true = 反向（右→左 / 自上而下），false = 正向 */
  direction?: boolean
}

export interface FirmwareLightingConfig {
  /** lighting data 固定彩色模式号：4=光之审判, 11=百花争艳, 12=流星赶月, 17=众志成城, 18=速度激情 */
  effectId: string
  brightness: number
  speed: number
  /** 固定彩色模式设备均禁用方向，保留字段方便后续扩展 */
  direction?: boolean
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

export interface LightingConfig {
  mode: LightingMode
  basic: BasicLightingConfig
  firmware: FirmwareLightingConfig
  custom: CustomLightingConfig
  perKey: PerKeyLightingConfig
  music: MusicLightingConfig
  gif: GifLightingConfig
}

export interface MacroEntry {
  id: string
  key: string
  isDown: boolean
  isMouse: boolean
  delayMs: number
}

export const MACRO_NAME_MAX_LENGTH = 16

export interface MacroSlot {
  /** M1..M16 */
  id: string
  /** Optional custom display name; omitted means the default 「宏 N」. */
  name?: string
  entries: MacroEntry[]
  /** 1 = 按次执行(重复 count 次), 2 = 按住循环(弹起后完成本次再停), 4 = 按住循环(弹起立刻停) */
  playMode: 1 | 2 | 4
  count: number
}

export interface SettingsConfig {
  productColor: number
  sleep: { enabled: boolean; units: number }
  /** S99: 6 键无冲模式（true = 6 键无冲，false = 全键无冲 NKRO）。 */
  sixKeyRollover: boolean
  /** S99: Smart Speed X 超低延迟扫描。 */
  smartSpeed: boolean
  /** S99 轮询率：0=1000Hz, 1=500Hz, 2=250Hz, 3=125Hz。 */
  pollingRate: number
  /** 切换键盘 MAC / Windows 模式（S99 功能信息 [27]）。 */
  macMode: boolean
  /** 默认层 W/A/S/D 与方向键互换（实际写入键盘）。 */
  wasdSwap: boolean
  /** 开启 WASD 交换前保存的 8 个键位原始绑定，关闭时用于还原。 */
  wasdSwapBackup: Record<string, KeyBinding> | null
  /** Win 键锁定（由驱动运行期间拦截左右 Win 键）。 */
  winLock: boolean
}

/** S99 sleep data 休眠档位：1 / 3 / 5 / 10 / 30 分钟（units 为固件 30 秒单位）。 */
export const SLEEP_OPTIONS = [
  { units: 2, label: '1 分钟' },
  { units: 6, label: '3 分钟' },
  { units: 10, label: '5 分钟' },
  { units: 20, label: '10 分钟' },
  { units: 60, label: '30 分钟' },
] as const
export const SLEEP_UNITS: readonly number[] = SLEEP_OPTIONS.map((option) => option.units)
/** 主页外观配色数量（与 renderer/data/catalog.ts 的 SKINS 对齐）。 */
export const PRODUCT_COLOR_COUNT = 9
export const DEFAULT_PRODUCT_COLOR = 2

export const DEFAULT_SETTINGS: SettingsConfig = {
  productColor: DEFAULT_PRODUCT_COLOR,
  sleep: { enabled: true, units: 20 },
  sixKeyRollover: true,
  smartSpeed: false,
  pollingRate: 0,
  macMode: false,
  wasdSwap: false,
  wasdSwapBackup: null,
  winLock: false,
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
    sleep?: { enabled?: unknown; units?: unknown }
    sixKeyRollover?: unknown
    smartSpeed?: unknown
    pollingRate?: unknown
    macMode?: unknown
    wasdSwap?: unknown
    wasdSwapBackup?: unknown
    winLock?: unknown
  }
  const productColor = clampSettingsInt(
    source.productColor,
    0,
    PRODUCT_COLOR_COUNT - 1,
    DEFAULT_SETTINGS.productColor,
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
  const pollingRate = clampSettingsInt(source.pollingRate, 0, 3, DEFAULT_SETTINGS.pollingRate)
  return {
    productColor,
    sleep: {
      enabled:
        typeof source.sleep?.enabled === 'boolean' ? source.sleep.enabled : DEFAULT_SETTINGS.sleep.enabled,
      units: sleepUnits,
    },
    sixKeyRollover:
      typeof source.sixKeyRollover === 'boolean'
        ? source.sixKeyRollover
        : DEFAULT_SETTINGS.sixKeyRollover,
    smartSpeed:
      typeof source.smartSpeed === 'boolean' ? source.smartSpeed : DEFAULT_SETTINGS.smartSpeed,
    pollingRate,
    macMode: typeof source.macMode === 'boolean' ? source.macMode : DEFAULT_SETTINGS.macMode,
    wasdSwap: typeof source.wasdSwap === 'boolean' ? source.wasdSwap : DEFAULT_SETTINGS.wasdSwap,
    wasdSwapBackup: normalizeWasdBackup(source.wasdSwapBackup),
    winLock: typeof source.winLock === 'boolean' ? source.winLock : DEFAULT_SETTINGS.winLock,
  }
}

/** 就地归一化整个配置里的 settings 字段（供旧配置加载迁移使用）。 */
export function ensureSettingsConfig(config: DeviceConfig): void {
  config.settings = normalizeSettingsConfig(config.settings)
}

/** 将界面设置映射为 Node backend 的键盘设置字段（休眠关闭时下发 0 表示永不）。 */
export function toDeviceSettingsPayload(settings: SettingsConfig): {
  sleepUnits30s: number
  sixKeyRollover: boolean
  smartSpeed: boolean
  pollingRate: number
  macMode: boolean
} {
  const normalized = normalizeSettingsConfig(settings)
  return {
    sleepUnits30s: normalized.sleep.enabled ? normalized.sleep.units : 0,
    sixKeyRollover: normalized.sixKeyRollover,
    smartSpeed: normalized.smartSpeed,
    pollingRate: normalized.pollingRate,
    macMode: normalized.macMode,
  }
}

export interface DeviceConfig {
  lighting: LightingConfig
  remap: RemapConfig
  macros: MacroSlot[]
  settings: SettingsConfig
}

export const LAYER_IDS: LayerId[] = ['default', 'fn1']

export const DEFAULT_PROFILE_ID = 'profile-factory'

export function createDefaultConfig(): DeviceConfig {
  const emptyLayers = (): Record<LayerId, Record<string, KeyBinding>> => ({
    default: {},
    fn1: {},
  })

  // 默认配置不预置演示键位，所有按键保持默认功能，由用户主动指派。
  const factoryLayers = emptyLayers()

  const macros: MacroSlot[] = Array.from({ length: 16 }, (_, index) => {
    const id = `M${index + 1}`
    if (index === 0) {
      return {
        id,
        playMode: 1,
        count: 1,
        entries: [
          { id: 'm1-1', key: 'LCtrl', isDown: true, isMouse: false, delayMs: 40 },
          { id: 'm1-2', key: 'C', isDown: true, isMouse: false, delayMs: 40 },
          { id: 'm1-3', key: 'C', isDown: false, isMouse: false, delayMs: 60 },
          { id: 'm1-4', key: 'LCtrl', isDown: false, isMouse: false, delayMs: 120 },
          { id: 'm1-5', key: 'LCtrl', isDown: true, isMouse: false, delayMs: 40 },
          { id: 'm1-6', key: 'V', isDown: true, isMouse: false, delayMs: 40 },
          { id: 'm1-7', key: 'V', isDown: false, isMouse: false, delayMs: 60 },
          { id: 'm1-8', key: 'LCtrl', isDown: false, isMouse: false, delayMs: 0 },
        ],
      }
    }
    if (index === 1) {
      return {
        id,
        playMode: 4,
        count: 1,
        entries: [
          { id: 'm2-1', key: 'F5', isDown: true, isMouse: false, delayMs: 60 },
          { id: 'm2-2', key: 'F5', isDown: false, isMouse: false, delayMs: 0 },
        ],
      }
    }
    return { id, playMode: 1, count: 1, entries: [] }
  })

  return {
    lighting: {
      mode: 'basic',
      basic: {
        effectId: '6',
        color: '#e5e5e5',
        rainbow: false,
        brightness: 80,
        speed: 40,
        direction: false,
      },
      firmware: {
        effectId: '4',
        brightness: 80,
        speed: 40,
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
    settings: {
      ...DEFAULT_SETTINGS,
      sleep: { ...DEFAULT_SETTINGS.sleep },
    },
  }
}