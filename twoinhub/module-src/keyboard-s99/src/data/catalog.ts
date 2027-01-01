import {
  KEYBOARD_KEY_SLOTS,
  KEYBOARD_LAYOUT_HEIGHT,
  KEYBOARD_LAYOUT_WIDTH,
  KEYBOARD_LED_COUNT,
} from '@shared/keyboard-layout'
import type { LayerId } from '@shared/config'
import { KEYBOARD_MODULE_ID } from '@shared/module'

const MODULE_ASSET_BASE = `twoinhub-module://${encodeURIComponent(KEYBOARD_MODULE_ID)}/`

/** Canonical VGN S99 layout: [raw, x, y, w, h, led] in key units. */
export const LAYOUT_WIDTH = KEYBOARD_LAYOUT_WIDTH
export const LAYOUT_HEIGHT = KEYBOARD_LAYOUT_HEIGHT
export const LED_COUNT = KEYBOARD_LED_COUNT


const LABEL_MAP: Record<string, string> = {
  Backspace: 'Back',
  CapsLock: 'Caps',
  Insert: 'Ins',
  Delete: 'Del',
  PgUp: 'PgUp',
  PgDn: 'PgDn',
  NumLock: 'Num',
  'Num /': '/',
  'Num*': '*',
  'Num-': '−',
  'Num+': '+',
  'Num .': '.',
  Num0: '0',
  Num1: '1',
  Num2: '2',
  Num3: '3',
  Num4: '4',
  Num5: '5',
  Num6: '6',
  Num7: '7',
  Num8: '8',
  Num9: '9',
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  LShift: 'Shift',
  RShift: 'Shift',
  LCtrl: 'Ctrl',
  RCtrl: 'Ctrl',
  LWin: 'Win',
  LAlt: 'Alt',
  RAlt: 'Alt',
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

export const KEYS: KeyDef[] = KEYBOARD_KEY_SLOTS.map(([raw, x, y, w, h, led], index) => {
  const label = LABEL_MAP[raw] || raw
  const cx = x + w / 2
  const cy = y + h / 2
  const u = cx / LAYOUT_WIDTH
  const v = cy / LAYOUT_HEIGHT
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

export const KEY_BY_ID: Record<string, KeyDef> = Object.fromEntries(KEYS.map((k) => [k.id, k]))
export const KEY_BY_LED: Record<number, KeyDef> = Object.fromEntries(KEYS.map((k) => [k.led, k]))

export interface SkinDef {
  name: string
  color: string
  img: string
  blurb: string
}

export const SKINS: SkinDef[] = [
  { name: '鎏金黑', color: '#4B5160', img: `${MODULE_ASSET_BASE}assets/skins/0.webp`, blurb: '墨黑鎏金 · 沉稳配色' },
  { name: '斑斓绿', color: '#719872', img: `${MODULE_ASSET_BASE}assets/skins/1.webp`, blurb: '斑斓青绿 · 清新通透' },
  { name: '远山蓝', color: '#CEE4EF', img: `${MODULE_ASSET_BASE}assets/skins/2.webp`, blurb: '远山浅蓝 · 默认配色' },
  { name: '菈妮', color: '#4A5FA1', img: `${MODULE_ASSET_BASE}assets/skins/3.webp`, blurb: '蓝调暗纹 · 魔女主题' },
  { name: '破晓', color: '#FFD66F', img: `${MODULE_ASSET_BASE}assets/skins/4.webp`, blurb: '暖金破晓 · 晨曦配色' },
  { name: '月夜', color: '#919190', img: `${MODULE_ASSET_BASE}assets/skins/5.webp`, blurb: '银灰月夜 · 冷调极简' },
  { name: '褪色者', color: '#171718', img: `${MODULE_ASSET_BASE}assets/skins/6.webp`, blurb: '暗黑金纹 · 褪色者' },
  { name: '水泥灰', color: '#A1A4A7', img: `${MODULE_ASSET_BASE}assets/skins/7.webp`, blurb: '水泥灰调 · 冷感极简' },
  { name: '矿泥白', color: '#F1F1F1', img: `${MODULE_ASSET_BASE}assets/skins/8.webp`, blurb: '矿泥白调 · 黑白碰撞' },
]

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

export interface S99EffectDef {
  id: string
  name: string
  desc: string
  icon: EffectIconName
  /** 设备 DynamicLightData 能力位：不支持时对应控件隐藏/禁用。 */
  supportsSpeed: boolean
  supportsColor: boolean
  supportsChroma: boolean
  supportsDirection: boolean
}

/** lighting data 中可调色/可多彩的 13 个灯效（value 即 S99 固件模式号）。 */
export const TINTABLE_EFFECTS: S99EffectDef[] = [
  {
    id: '6',
    name: '常亮',
    desc: '全键盘灯光常亮显示',
    icon: 'sun',
    supportsSpeed: false,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '1',
    name: '随波逐流',
    desc: '波浪状灯光，向左或向右水平流动',
    icon: 'ripple',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: true,
  },
  {
    id: '2',
    name: '彩云纷飞',
    desc: '灯光呈现流云状水平流动',
    icon: 'wind',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: true,
  },
  {
    id: '3',
    name: '峰回路转',
    desc: '灯光围绕键盘中心环绕流动',
    icon: 'activity',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: true,
  },
  {
    id: '5',
    name: '呼吸',
    desc: '全键盘灯光亮度依照呼吸曲线明暗变化',
    icon: 'wind',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '7',
    name: '踏雪无痕',
    desc: '触发按键后，灯光亮起逐渐熄灭',
    icon: 'sparkles',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '8',
    name: '泛起涟漪',
    desc: '触发按键后，围绕触发点扩散显示',
    icon: 'radar',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '9',
    name: '奔逸绝尘',
    desc: '触发按键后，以触发点为中心向两侧扩散',
    icon: 'zap',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '10',
    name: '暗流涌动',
    desc: '灯光随机组合，涌动变化',
    icon: 'waves',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '13',
    name: '大鹏展翅',
    desc: '灯光模拟大鹏展翅，上下挥动',
    icon: 'fan',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '14',
    name: '川流不息',
    desc: '灯光逐行从左向右穿插涌动显示',
    icon: 'waves',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '15',
    name: '落雨纷纷',
    desc: '灯光模拟下雨，由上至下落下',
    icon: 'droplet',
    supportsSpeed: true,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
  {
    id: '16',
    name: '左右逢源',
    desc: '灯光左右摆动显示，速度随按键速度加快',
    icon: 'star',
    supportsSpeed: false,
    supportsColor: true,
    supportsChroma: true,
    supportsDirection: false,
  },
]

/** lighting data 中色彩固定的 5 个灯效（value 即 S99 固件模式号）。 */
export const FIXED_EFFECTS: S99EffectDef[] = [
  {
    id: '4',
    name: '光之审判',
    desc: '全键盘灯光纯色显示，并缓慢变化颜色',
    icon: 'fan',
    supportsSpeed: true,
    supportsColor: false,
    supportsChroma: false,
    supportsDirection: false,
  },
  {
    id: '11',
    name: '百花争艳',
    desc: '按键呈现多彩或单种颜色闪烁显示',
    icon: 'flower',
    supportsSpeed: true,
    supportsColor: false,
    supportsChroma: false,
    supportsDirection: false,
  },
  {
    id: '12',
    name: '流星赶月',
    desc: '灯光随行多彩渐变显示，相互追赶',
    icon: 'rainbow',
    supportsSpeed: true,
    supportsColor: false,
    supportsChroma: false,
    supportsDirection: false,
  },
  {
    id: '17',
    name: '众志成城',
    desc: '灯光颜色随按键速度加快而加深',
    icon: 'sparkles',
    supportsSpeed: false,
    supportsColor: false,
    supportsChroma: false,
    supportsDirection: false,
  },
  {
    id: '18',
    name: '速度激情',
    desc: '灯光以键盘中心扩散收拢，速度随按键速度加快',
    icon: 'waves',
    supportsSpeed: false,
    supportsColor: false,
    supportsChroma: false,
    supportsDirection: false,
  },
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