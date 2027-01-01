import type { LayerId } from '@shared/config'
import { LINGBAO_G5_MODULE_ID } from '@/module-meta'
import {
  DEFAULT_MODEL_KEY,
  MODEL_DEFINITIONS,
  findModelDefinition,
  modelKeyFromDeviceModel,
  type ModelDefinition,
} from '@shared/model-data'

const MODULE_ASSET_BASE = `twoinhub-module://${encodeURIComponent(LINGBAO_G5_MODULE_ID)}/`

/** Active model key: the merged module is mounted for whichever Lingbao G5 model the device reports. */
let activeModelKey: string = DEFAULT_MODEL_KEY

export function setActiveModelKey(key: string | null | undefined): void {
  activeModelKey = findModelDefinition(key).key
}

export function activeModelKeyValue(): string {
  return activeModelKey
}

export function setActiveModelFromDeviceModel(model: string | null | undefined): string {
  activeModelKey = modelKeyFromDeviceModel(model)
  return activeModelKey
}

export function modelDefinitions(): ModelDefinition[] {
  return MODEL_DEFINITIONS
}

export function modelForDeviceModel(model: string | null | undefined): ModelDefinition {
  return findModelDefinition(modelKeyFromDeviceModel(model))
}

export type KeyLabelClass = '' | 'small' | 'tiny'

export interface KeyDef {
  id: string
  index: number
  raw: string
  label: string
  x: number
  y: number
  w: number
  h: number
  led: number
  /** normalized center */
  u: number
  v: number
  du: number
  dv: number
  dist: number
  angle: number
  hNorm: number
  labelClass: KeyLabelClass
}

function labelClassFor(raw: string): KeyLabelClass {
  if (raw.length >= 8) return 'tiny'
  if (raw.length >= 5 || raw === 'Space' || raw === 'Enter') return 'small'
  return ''
}

export interface SkinDef {
  name: string
  color: string
  img: string
  blurb: string
  /** Optional display name used while this appearance is selected (e.g. K87 vs K87Pro). */
  deviceName?: string
}

export interface ModelCatalog {
  key: string
  modelId: string
  displayName: string
  shortName: string
  layoutWidth: number
  layoutHeight: number
  ledCount: number
  keys: KeyDef[]
  keyById: Record<string, KeyDef>
  keyByLed: Record<number, KeyDef>
  skins: SkinDef[]
  defaultSkinIndex: number
}

const catalogCache = new Map<string, ModelCatalog>()

function buildCatalog(model: ModelDefinition): ModelCatalog {
  const layoutWidth = model.layoutWidth
  const layoutHeight = model.layoutHeight
  const keys: KeyDef[] = model.slots.map(([raw, x, y, w, h, led], index) => {
    const label = model.labels[raw] || raw
    const cx = x + w / 2
    const cy = y + h / 2
    const u = cx / layoutWidth
    const v = cy / layoutHeight
    const du = u * 2 - 1
    const dv = 1 - v * 2
    return {
      id: 'k' + index,
      index,
      raw,
      label,
      x,
      y,
      w,
      h,
      led,
      u,
      v,
      du,
      dv,
      dist: Math.sqrt(du * du + dv * dv) / 1.18,
      angle: (Math.atan2(dv, du) / (Math.PI * 2) + 1) % 1,
      hNorm: Math.min(1, Math.max(0, (0.9 - v) / 0.74)),
      labelClass: labelClassFor(raw),
    }
  })
  return {
    key: model.key,
    modelId: model.modelId,
    displayName: model.displayName,
    shortName: model.shortName,
    layoutWidth,
    layoutHeight,
    ledCount: model.ledCount,
    keys,
    keyById: Object.fromEntries(keys.map((k) => [k.id, k])),
    keyByLed: Object.fromEntries(keys.map((k) => [k.led, k])),
    skins: model.skins.map((skin) => ({ ...skin, img: `${MODULE_ASSET_BASE}${skin.img}` })),
    defaultSkinIndex: model.defaultSkinIndex,
  }
}

/** Per-model catalog for the requested or currently active model. */
export function catalogFor(modelKey?: string | null): ModelCatalog {
  const model = findModelDefinition(modelKey ?? activeModelKey)
  let cached = catalogCache.get(model.key)
  if (!cached) {
    cached = buildCatalog(model)
    catalogCache.set(model.key, cached)
  }
  return cached
}

export function activeCatalog(): ModelCatalog {
  return catalogFor(activeModelKey)
}

/** Convenience aliases kept for call sites that render for one model per mount. */
export function keysFor(modelKey?: string | null): KeyDef[] {
  return catalogFor(modelKey).keys
}
export function keyByIdFor(modelKey?: string | null): Record<string, KeyDef> {
  return catalogFor(modelKey).keyById
}
export function keyByLedFor(modelKey?: string | null): Record<number, KeyDef> {
  return catalogFor(modelKey).keyByLed
}
export function skinsFor(modelKey?: string | null): SkinDef[] {
  return catalogFor(modelKey).skins
}
export function layoutWidthFor(modelKey?: string | null): number {
  return catalogFor(modelKey).layoutWidth
}
export function layoutHeightFor(modelKey?: string | null): number {
  return catalogFor(modelKey).layoutHeight
}
export function ledCountFor(modelKey?: string | null): number {
  return catalogFor(modelKey).ledCount
}

// 旧版 ColorSwatch 原始预设色值（KeyboardViewModel / GifEditorViewModel.Brush）。
export const PALETTE = [
  { name: '红', hex: '#FF0000' },
  { name: '橙', hex: '#FF8000' },
  { name: '黄', hex: '#FFFF00' },
  { name: '绿', hex: '#00FF00' },
  { name: '青', hex: '#00FFFF' },
  { name: '蓝', hex: '#0000FF' },
  { name: '紫', hex: '#8000FF' },
  { name: '白', hex: '#FFFFFF' },
]

export const COLOR_SCHEMES = [
  { name: '彩虹', hue0: 0.0, hue1: 1.0, sat: 1.0 },
  { name: '海洋', hue0: 0.5, hue1: 0.63, sat: 0.85 },
  { name: '霓虹', hue0: 0.76, hue1: 0.96, sat: 1.0 },
  { name: '日落', hue0: 0.02, hue1: 0.13, sat: 0.95 },
  { name: '森林', hue0: 0.22, hue1: 0.42, sat: 0.9 },
  { name: '冰蓝', hue0: 0.46, hue1: 0.6, sat: 0.55 },
  { name: '紫罗兰', hue0: 0.7, hue1: 0.86, sat: 0.8 },
  { name: '火焰', hue0: 0.96, hue1: 1.1, sat: 1.0 },
]

export type EffectIconName =
  | 'sun'
  | 'wind'
  | 'zap'
  | 'droplet'
  | 'radar'
  | 'star'
  | 'waves'
  | 'ripple'
  | 'sparkles'
  | 'activity'
  | 'rainbow'
  | 'fan'
  | 'flower'

export const TINTABLE_EFFECTS: { id: string; name: string; desc: string; icon: EffectIconName }[] = [
  { id: '1', name: '常亮模式', desc: '单色整盘恒亮，多彩为随机彩色块', icon: 'sun' },
  { id: '2', name: '呼吸模式', desc: '整盘明暗呼吸，约 4 秒一周期', icon: 'wind' },
  { id: '4', name: '一触即发', desc: '待机熄灭，按下后沿该键所在行向左右点亮', icon: 'zap' },
  { id: '5', name: '雨中漫步', desc: '多列雨点随机下落，经过的键短暂点亮', icon: 'droplet' },
  { id: '7', name: '涟漪扩散', desc: '待机熄灭，按下后从该键向外扩散至整盘', icon: 'radar' },
  { id: '8', name: '繁星点点', desc: '暗底随机亮起星点并闪烁，多彩随机色', icon: 'star' },
  { id: '10', name: '川流不息', desc: '亮色条带逐行流动，多彩为随机彩色块', icon: 'waves' },
  { id: '11', name: '随波逐流', desc: '多彩为斜向流动色带，单色为明暗波浪', icon: 'ripple' },
  { id: '12', name: '如影随形', desc: '按下点亮该键约 0.75 秒后淡出，多彩随机色', icon: 'sparkles' },
  { id: '13', name: '正弦光波', desc: '正弦光带扫过整盘，波带外熄灭', icon: 'activity' },
]

export const FIXED_EFFECTS: { id: string; name: string; desc: string; icon: EffectIconName }[] = [
  { id: '3', name: '梦幻彩虹', desc: '整盘同色相循环，满速约 8 秒一圈（色彩固定）', icon: 'rainbow' },
  { id: '15', name: '旋转风车', desc: '6 色扇叶绕中心旋转（色彩固定）', icon: 'fan' },
  { id: '16', name: '七彩瀑布', desc: '整行同色彩带自上而下流动（色彩固定）', icon: 'waves' },
  { id: '17', name: '花开富贵', desc: '同心色环自中心向外扩散（色彩固定）', icon: 'flower' },
]

export const MUSIC_PATTERNS = [
  { id: 'm01', name: '声浪拾级', desc: '频段光柱自下而上生长' },
  { id: 'm05', name: '一石千浪', desc: '光环自中心周期扩散，低频更亮' },
  { id: 'm11', name: '双生声柱', desc: '频谱柱沿中线左右对称生长' },
  { id: 'm12', name: '声压刻度', desc: '整盘随响度自下而上点亮，顶部白边' },
  { id: 'x03', name: '声呐扫掠', desc: '扫描线绕中心旋转，扫过留余晖' },
  { id: 'x04', name: '鼓点星火', desc: '鼓点随机点亮一批键并快速衰减' },
  { id: 'x06', name: '中心迸发', desc: '光域自中心涌出，重拍更亮更大' },
  { id: 'x07', name: '左隅声涌', desc: '左下角起势的对角扩散，边缘更亮' },
  { id: 'x11', name: '流光暗涌', desc: '正弦波干涉成流动色块，声压提对比' },
  { id: 'x12', name: '双潮相击', desc: '频谱柱从两侧向中生长，拍点抬亮' },
  { id: 'x13', name: '燎原焰舞', desc: '底部火焰向上蔓延，低频与鼓点助燃' },
  { id: 'x14', name: '鼓点落格', desc: '鼓点随机位置冒出彩色方块并衰减' },
  { id: 'x15', name: '流光巡行', desc: '亮棒左右往返，扫过留余晖' },
]

export const LAYER_DEFS: { id: LayerId; name: string; short: string; color: string; desc: string }[] = [
  { id: 'default', name: '默认', short: '默认', color: '#2f3133', desc: '日常按键映射' },
  { id: 'fn1', name: 'FN1', short: 'FN1', color: '#5d6063', desc: '按住 FN 时生效' },
  { id: 'fn2', name: 'FN2', short: 'FN2', color: '#7c7f82', desc: '按住 FN2 时生效' },
  { id: 'tap', name: 'Tap', short: 'Tap', color: '#9a9c9f', desc: '短按输出 Tap 层键位，长按输出默认层键位' },
]

export const SLEEP_OPTIONS = [
  { label: '1 分钟', units: 2 },
  { label: '1 分 30 秒', units: 3 },
  { label: '2 分钟', units: 4 },
  { label: '3 分钟', units: 6 },
  { label: '4 分钟', units: 8 },
  { label: '5 分钟', units: 10 },
  { label: '10 分钟', units: 20 },
  { label: '15 分钟', units: 30 },
  { label: '20 分钟', units: 40 },
]

export const DEBOUNCE_LEVELS = [
  { level: 1, label: '1 档 · 灵敏' },
  { level: 2, label: '2 档 · 标准' },
  { level: 3, label: '3 档 · 适中' },
  { level: 4, label: '4 档 · 稳定' },
  { level: 5, label: '5 档 · 防误触' },
]


export const GIF_BUILTINS = [
  { id: 'builtin-heart', name: '爱心涟漪', pattern: 'heart', frames: 16, delayMs: 80 },
  { id: 'builtin-aurora', name: '极光脉冲', pattern: 'aurora', frames: 18, delayMs: 90 },
  { id: 'builtin-rain', name: '像素雨', pattern: 'rain', frames: 18, delayMs: 70 },
  { id: 'builtin-wave', name: '彩虹波纹', pattern: 'rainbow', frames: 16, delayMs: 80 },
] as const

export type GifPattern = (typeof GIF_BUILTINS)[number]['pattern']

export const GIF_LABEL = Object.fromEntries(GIF_BUILTINS.map((g) => [g.id, g.name])) as Record<string, string>

export const WORKSHOP_PALETTE = ['#FF3B30', '#FF8A3D', '#FFD43B', '#32D583', '#22D3EE', '#4C8DFF', '#9B6BFF', '#FF4D8D']