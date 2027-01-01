import type { MacroFileItem } from '@shared/device'
import type {
  BindingCategory,
  KeyBinding,
  LayerId,
  MacroSlot,
  MacroTrigger,
  RemapProfile,
} from '@shared/config'

import { KEYS, KEY_BY_ID } from './catalog'

/**
 * 按键指派 / 宏的共享数据层。
 * 键名、固件编码与绑定结构供界面、本机草稿和 Node backend 共用，
 * 界面文案与展示名统一在这一层转换成新驱动命名。
 */

export type RemapLibraryTab = 'keyboard' | 'mouse' | 'media' | 'system' | 'keyboard-fn' | 'macro'

/** 一级功能域（左侧功能库页签）：按“这个指派实际作用于什么对象”划分。 */
export const REMAP_TABS: { id: RemapLibraryTab; label: string }[] = [
  { id: 'keyboard', label: '键盘按键' },
  { id: 'mouse', label: '鼠标功能' },
  { id: 'media', label: '媒体应用' },
  { id: 'system', label: '系统指令' },
  { id: 'keyboard-fn', label: '键盘控制' },
  { id: 'macro', label: '宏' },
]

export const LAYER_TABS: { id: LayerId; label: string; index: number }[] = [
  { id: 'default', label: '默认', index: 0 },
  { id: 'fn1', label: 'FN1', index: 1 },
  { id: 'fn2', label: 'FN2', index: 2 },
  { id: 'tap', label: 'Tap', index: 3 },
]

export function layerIndex(id: LayerId): number {
  return LAYER_TABS.find((item) => item.id === id)?.index ?? 0
}

/** 键盘键名 → HID usage 映射（与固件键名保持一致）。 */
export const KEY_USAGE: Record<string, number> = {
  Esc: 0x29,
  Tab: 0x2b,
  CapsLk: 0x39,
  CapsLock: 0x39,
  Space: 0x2c,
  Backspace: 0x2a,
  Back: 0x2a,
  Enter: 0x28,
  Insert: 0x49,
  Ins: 0x49,
  Delete: 0x4c,
  Del: 0x4c,
  Home: 0x4a,
  End: 0x4d,
  PgUp: 0x4b,
  PgDn: 0x4e,
  Print: 0x46,
  Pause: 0x48,
  ScrollLk: 0x47,
  App: 0x65,
  FN2: 0xfb,
  Left: 0x50,
  Right: 0x4f,
  Up: 0x52,
  Down: 0x51,
  '`': 0x35,
  '-': 0x2d,
  '=': 0x2e,
  '[': 0x2f,
  ']': 0x30,
  '\\': 0x31,
  ';': 0x33,
  "'": 0x34,
  ',': 0x36,
  '.': 0x37,
  '/': 0x38,
  NumLk: 0x53,
  NumLock: 0x53,
  'Num /': 0x54,
  'Num/': 0x54,
  'Num *': 0x55,
  'Num*': 0x55,
  'Num -': 0x56,
  'Num-': 0x56,
  'Num +': 0x57,
  'Num+': 0x57,
  'Num .': 0x63,
  'Num.': 0x63,
  'Num Enter': 0x58,
  'NumEnter': 0x58,
}
for (let i = 0; i < 26; i++) KEY_USAGE[String.fromCharCode(65 + i)] = 0x04 + i
;['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].forEach((k, i) => {
  KEY_USAGE[k] = i === 9 ? 0x27 : 0x1e + i
})
for (let i = 0; i < 12; i++) KEY_USAGE[`F${i + 1}`] = 0x3a + i
for (let i = 1; i <= 9; i++) KEY_USAGE[`Num${i}`] = 0x58 + i
KEY_USAGE['Num0'] = 0x62

/** HID 键盘修饰键 usage（宏录制步骤使用 LCtrl / LShift 等内部键名）。 */
export const MODIFIER_USAGE: Record<string, number> = {
  LCtrl: 0xe0,
  LShift: 0xe1,
  LAlt: 0xe2,
  LWin: 0xe3,
  RCtrl: 0xe4,
  RShift: 0xe5,
  RAlt: 0xe6,
  RWin: 0xe7,
}

/** 修饰键名 → 固件修饰位 byte1 的位图。 */
export const MODIFIER_BITS: Record<string, number> = {
  LCtrl: 0x01,
  Ctrl: 0x01,
  左Ctrl: 0x01,
  LShift: 0x02,
  Shift: 0x02,
  左Shift: 0x02,
  LAlt: 0x04,
  Alt: 0x04,
  左Alt: 0x04,
  LWin: 0x08,
  Win: 0x08,
  左Win: 0x08,
  RCtrl: 0x10,
  右Ctrl: 0x10,
  RShift: 0x20,
  右Shift: 0x20,
  RAlt: 0x40,
  右Alt: 0x40,
  RWin: 0x80,
  右Win: 0x80,
}

export const MODIFIER_KEYS = new Set([
  'LCtrl',
  'RCtrl',
  'LShift',
  'RShift',
  'LAlt',
  'RAlt',
  'LWin',
  'RWin',
])

/** 兼容 layout 里无空格的 Num* / Num- / Num+ 写法。 */
export function normalizeKeyLabel(label: string): string {
  const trimmed = label.trim()
  const aliases: Record<string, string> = {
    'Num*': 'Num *',
    'Num-': 'Num -',
    'Num+': 'Num +',
    'Num/': 'Num /',
    'Num.': 'Num .',
    CapsLk: 'CapsLock',
    Ins: 'Insert',
    Del: 'Delete',
    Back: 'Backspace',
    ScrLk: 'ScrollLk',
    NumLk: 'NumLock',
  }
  return aliases[trimmed] ?? trimmed
}

export function keyUsageFor(label: string): number | null {
  const raw = label.trim()
  if (raw in KEY_USAGE) return KEY_USAGE[raw]
  const normalized = normalizeKeyLabel(raw)
  if (normalized in KEY_USAGE) return KEY_USAGE[normalized]
  return null
}

export function modifierBitsFor(label: string): number | null {
  const raw = label.trim()
  return raw in MODIFIER_BITS ? MODIFIER_BITS[raw] : null
}

/** 功能目标名 → 固件 32 位编码。 */
const ASSIGN_CODES: Record<string, number> = {
  // 多媒体：0x02 00 hi lo
  '播放/暂停': 0x020000cd,
  上一曲: 0x020000b6,
  下一曲: 0x020000b5,
  '音量+': 0x020000e9,
  '音量-': 0x020000ea,
  静音: 0x020000e2,
  邮件: 0x0200018a,
  // 凌豹K98Pro 设备资料 Fn+F1：主页（HID 新版 AC Home 0x0223），旧码 0x02000024 已过时。
  主页: 0x02000223,
  停止: 0x020000b7,
  计算器: 0x02000192,
  我的电脑: 0x02000194,
  播放器: 0x02000183,
  '屏幕亮度+': 0x0200006f,
  '屏幕亮度-': 0x02000070,
  // 鼠标：0x01 <按钮位> <动作> 00
  鼠标左键: 0x01010100,
  鼠标右键: 0x01020100,
  鼠标中键: 0x01030100,
  后退: 0x01040100,
  前进: 0x01050100,
  // 组合键：0x00 mod 00 usage
  'Ctrl+C': 0x00010006,
  'Ctrl+V': 0x00010019,
  'Ctrl+X': 0x0001001b,
  'Ctrl+Z': 0x0001001d,
  'Ctrl+A': 0x00010004,
  'Ctrl+S': 0x00010016,
  'Ctrl+Shift+Esc': 0x00030029,
  'Shift+Tab': 0x0002002b,
  'Alt+Tab': 0x0004002b,
  'Alt+F4': 0x00043d00,
  'Win+D': 0x00080007,
  'Win+L': 0x0008000f,
  // 设备资料 Fn+F4：资源管理器（Win+E）。
  资源管理器: 0x00080008,
  // 常用命令
  关闭窗口: 0x00043d00,
  任务管理器: 0x00030029,
  锁定计算机: 0x0008000f,
  显示桌面: 0x00080007,
  撤销: 0x0001001d,
  保存: 0x00010016,
  放大视图: 0x0001002e,
  缩小视图: 0x0001002d,
  运行命令: 0x00080015,
  // Fn 组合功能（凌豹K98Pro 设备资料 08 快捷键、F 区表及已确认的功能码）
  '旋钮按键（菜单确认/静音）': 0x0700000d,
  '锁 Win 键': 0x07000001,
  '开关键盘小屏幕': 0x0700001c,
  切换窗口: 0x07000024,
  切换旋钮功能: 0x0700001a,
  恢复默认设置: 0x08ff0000,
  切换主灯光模式: 0x08000001,
  切换侧灯模式: 0x08000002,
  切换主灯光颜色: 0x08020001,
  切换侧灯颜色: 0x08020002,
  切换主灯光亮度: 0x08030001,
  切换侧灯亮度: 0x08030002,
  '主灯光亮度+': 0x08030100,
  '主灯光亮度-': 0x08030200,
  切换灯条速度: 0x08040001,
  切换侧灯速度: 0x08040002,
}

/** 旧版配置 / 读回记录里的目标名 → 当前规范名。 */
const LEGACY_TARGET_ALIASES: Record<string, string> = {
  '滚轮按键（菜单确认/静音）': '旋钮按键（菜单确认/静音）',
  切换滚轮功能: '切换旋钮功能',
  切换灯光模式: '切换主灯光模式',
  切换灯光颜色: '切换主灯光颜色',
  切换灯光亮度: '切换主灯光亮度',
  '背光亮度+': '主灯光亮度+',
  '背光亮度-': '主灯光亮度-',
  切换灯条灯效速度: '切换灯条速度',
  转换窗口: '切换窗口',
  '亮度+': '屏幕亮度+',
  '亮度-': '屏幕亮度-',
  放大: '放大视图',
  缩小: '缩小视图',
  '开/关屏幕': '开关键盘小屏幕',
  打开资源管理器: '资源管理器',
}
for (const [legacy, canonical] of Object.entries(LEGACY_TARGET_ALIASES)) {
  if (canonical in ASSIGN_CODES) ASSIGN_CODES[legacy] = ASSIGN_CODES[canonical]
}

export function canonicalTargetName(target: string): string {
  return LEGACY_TARGET_ALIASES[target] ?? target
}

/** 旋钮相关功能不再提供指派入口，键位读回也不展示。 */
const HIDDEN_KNOB_TARGETS = new Set(['旋钮按键（菜单确认/静音）', '切换旋钮功能'])
export function isKnobFunctionTarget(target: string): boolean {
  return HIDDEN_KNOB_TARGETS.has(canonicalTargetName(target))
}

/**
 * 状态圆点使用的语义分类：和功能库一级页签一致，按“作用对象”而不是编码类型着色。
 * 例如组合键归入系统指令，键盘灯光/屏幕/恢复默认归入键盘控制。
 */
export type AssignmentDomain =
  | 'keyboard'
  | 'mouse'
  | 'media'
  | 'system'
  | 'keyboard-control'
  | 'macro'

export const ASSIGNMENT_DOMAINS: { id: AssignmentDomain; label: string; desc: string }[] = [
  { id: 'keyboard', label: '键盘', desc: '输出标准键盘按键或修饰键' },
  { id: 'mouse', label: '鼠标', desc: '模拟鼠标按键动作' },
  { id: 'media', label: '媒体应用', desc: '媒体控制、屏幕亮度与应用启动' },
  { id: 'system', label: '系统', desc: 'Windows 窗口/编辑/系统操作及组合键' },
  { id: 'keyboard-control', label: '键盘控制', desc: '键盘小屏幕、灯效与固件设置' },
  { id: 'macro', label: '宏', desc: '预录制的键鼠动作序列' },
]

const KEYBOARD_CONTROL_TARGETS = new Set([
  '开关键盘小屏幕',
  '恢复默认设置',
  '切换主灯光模式',
  '切换主灯光颜色',
  '切换主灯光亮度',
  '主灯光亮度+',
  '主灯光亮度-',
  '切换侧灯模式',
  '切换侧灯颜色',
  '切换侧灯亮度',
  '切换灯条速度',
  '切换侧灯速度',
])

export function assignmentDomainFor(binding: Pick<KeyBinding, 'category' | 'target'>): AssignmentDomain {
  if (binding.category === 'keyboard') return 'keyboard'
  if (binding.category === 'mouse') return 'mouse'
  if (binding.category === 'media') return 'media'
  if (binding.category === 'macro') return 'macro'
  if (binding.category === 'combo') return 'system'
  return KEYBOARD_CONTROL_TARGETS.has(canonicalTargetName(binding.target))
    ? 'keyboard-control'
    : 'system'
}

/** 目标对应的固件 32 位编码；返回 null 表示该目标暂无固件编码。 */
export function assignCodeFor(target: string): number | null {
  const canonical = canonicalTargetName(target)
  if (canonical in ASSIGN_CODES) return ASSIGN_CODES[canonical]
  if (target in ASSIGN_CODES) return ASSIGN_CODES[target]
  return null
}

/** 固件宏目标 M1..M15 → 宏索引 1..15。 */
export function macroSlotIndex(target: string): number | null {
  if (!/^M([1-9]|1[0-5])$/.test(target)) return null
  return Number(target.slice(1))
}

export function isMacroTarget(target: string): boolean {
  return macroSlotIndex(target) !== null
}

/** 界面展示名：优先自定义名称，否则固件目标 M1..M15 → 宏 1..宏 15。 */
export function macroDisplayName(target: string, customName?: string | null): string {
  const trimmed = customName?.trim()
  if (trimmed) return trimmed
  const index = macroSlotIndex(target)
  return index === null ? target : `宏 ${index}`
}

/** 键帽徽标等紧凑位置的宏名称：优先自定义名称，否则 宏1..宏15。 */
export function macroShortName(target: string, customName?: string | null): string {
  const trimmed = customName?.trim()
  if (trimmed) return trimmed
  const index = macroSlotIndex(target)
  return index === null ? target : `宏${index}`
}

/** 宏绑定 4 字节编码：`03 mode count index`。 */
export function macroSlotCode(trigger: MacroTrigger, index: number): number {
  return (
    (
      ((0x03 << 24) |
        ((trigger.playMode & 0xff) << 16) |
        ((Math.max(1, Math.min(255, trigger.count)) & 0xff) << 8) |
        (index & 0xff)) >>>
      0
    )
  )
}

/** 按键绑定实际写入固件的 32 位编码（本地估算/测试用；真实下发由 Node backend 计算）。 */
export function bindingSlotCode(binding: KeyBinding): number | null {
  if (binding.target === 'FN') return 0x0d000000
  if (binding.target === 'FN2') return 0x0d010000
  if (binding.category === 'macro') {
    const index = macroSlotIndex(binding.target)
    if (index === null) return null
    return macroSlotCode(binding.macroTrigger ?? { playMode: 1, count: 1 }, index)
  }
  const special = assignCodeFor(binding.target)
  if (special !== null) return special
  const usage = keyUsageFor(binding.target)
  return usage === null ? null : usage
}

/* ------------------------------ 功能库目录 ------------------------------ */

export interface RemapTarget {
  /** unique id within library */
  id: string
  category: BindingCategory
  /** 写入 binding.target 的目标名 */
  target: string
  /** 显示名（通常与 target 一致） */
  label: string
  hint?: string
}

export interface RemapGroup {
  title: string
  /** 二级分类说明：展示在分组标题的悬停提示中。 */
  desc?: string
  items: RemapTarget[]
}

export const MOUSE_GROUPS: RemapGroup[] = [
  {
    title: '鼠标按键',
    desc: '模拟鼠标左键、右键、中键以及前进/后退键',
    items: [
      { id: 'mouse-left', category: 'mouse', target: '鼠标左键', label: '鼠标左键', hint: '触发一次鼠标左键单击' },
      { id: 'mouse-right', category: 'mouse', target: '鼠标右键', label: '鼠标右键', hint: '触发一次鼠标右键单击' },
      { id: 'mouse-middle', category: 'mouse', target: '鼠标中键', label: '鼠标中键', hint: '触发鼠标中键单击（按下滚轮）' },
      { id: 'mouse-back', category: 'mouse', target: '后退', label: '后退', hint: '触发鼠标后退键（浏览上一页等）' },
      { id: 'mouse-forward', category: 'mouse', target: '前进', label: '前进', hint: '触发鼠标前进键（浏览下一页等）' },
    ],
  },
]

export const MEDIA_GROUPS: RemapGroup[] = [
  {
    title: '播放控制',
    desc: '控制媒体播放器的播放、暂停与切换曲目',
    items: [
      { id: 'media-play', category: 'media', target: '播放/暂停', label: '播放/暂停', hint: '切换媒体播放与暂停' },
      { id: 'media-stop', category: 'media', target: '停止', label: '停止', hint: '停止媒体播放' },
      { id: 'media-prev', category: 'media', target: '上一曲', label: '上一曲', hint: '切换到上一曲' },
      { id: 'media-next', category: 'media', target: '下一曲', label: '下一曲', hint: '切换到下一曲' },
    ],
  },
  {
    title: '音量',
    desc: '调整系统音量与切换静音',
    items: [
      { id: 'media-vol-up', category: 'media', target: '音量+', label: '音量+', hint: '提高系统音量' },
      { id: 'media-vol-down', category: 'media', target: '音量-', label: '音量-', hint: '降低系统音量' },
      { id: 'media-mute', category: 'media', target: '静音', label: '静音', hint: '开启或关闭系统静音' },
    ],
  },
  {
    title: '屏幕亮度',
    desc: '调整显示器屏幕亮度',
    items: [
      { id: 'media-bright-up', category: 'media', target: '屏幕亮度+', label: '屏幕亮度+', hint: '提高屏幕亮度' },
      { id: 'media-bright-down', category: 'media', target: '屏幕亮度-', label: '屏幕亮度-', hint: '降低屏幕亮度' },
    ],
  },
  {
    title: '应用启动',
    desc: '打开系统常用应用或浏览器主页',
    items: [
      { id: 'media-mail', category: 'media', target: '邮件', label: '邮件', hint: '打开系统默认邮件应用' },
      { id: 'media-pc', category: 'media', target: '我的电脑', label: '我的电脑', hint: '打开“此电脑 / 我的电脑”' },
      { id: 'media-calc', category: 'media', target: '计算器', label: '计算器', hint: '打开系统计算器' },
      { id: 'media-player', category: 'media', target: '播放器', label: '播放器', hint: '打开系统默认媒体播放器' },
      { id: 'media-home', category: 'media', target: '主页', label: '主页', hint: '打开默认浏览器主页' },
    ],
  },
]

/**
 * 键盘控制分类：只收录真正操作键盘本体（LCD、恢复默认、主灯光/侧灯/灯条）的功能。
 * 旋钮相关功能不再提供指派入口与读回展示；操作对象是操作系统窗口 / 资源的条目
 * （如切换窗口、资源管理器）归入「系统指令」。
 * 名称只采用 K98PRO 设备资料（§08 快捷键表、F 区表）与主控固件已验证的条目；
 * 设备资料未命名、固件也给不出名称的功能号（如 Fn+G、Fn+CapsLock）不放进功能库，
 * 只在键位读回时以原始编号显示，避免把猜测当成可用功能。
 */
export const KEYBOARD_FN_GROUPS: RemapGroup[] = [
  {
    title: '屏幕与重置',
    desc: '控制键盘 LCD 小屏幕与恢复出厂设置',
    items: [
      {
        id: 'kb-screen-toggle',
        category: 'command',
        target: '开关键盘小屏幕',
        label: '开关键盘小屏幕',
        hint: '打开或关闭键盘右上角的 LCD 小屏',
      },
      {
        id: 'kb-restore-default',
        category: 'command',
        target: '恢复默认设置',
        label: '恢复默认设置',
        hint: '恢复键盘出厂默认设置（相当于 Fn+Esc，不影响已配对设备）',
      },
    ],
  },
  {
    title: '主灯光',
    desc: '控制键盘主背光的模式、颜色与亮度',
    items: [
      {
        id: 'kb-light-mode',
        category: 'command',
        target: '切换主灯光模式',
        label: '切换主灯光模式',
        hint: '循环切换键盘主灯光的灯效模式',
      },
      {
        id: 'kb-light-color',
        category: 'command',
        target: '切换主灯光颜色',
        label: '切换主灯光颜色',
        hint: '循环切换键盘主灯光的颜色',
      },
      {
        id: 'kb-light-bright',
        category: 'command',
        target: '切换主灯光亮度',
        label: '切换主灯光亮度',
        hint: '循环切换键盘主灯光的亮度档位',
      },
      {
        id: 'kb-backlight-up',
        category: 'command',
        target: '主灯光亮度+',
        label: '主灯光亮度+',
        hint: '提高一档键盘主灯光亮度（说明书 Fn+F6）',
      },
      {
        id: 'kb-backlight-down',
        category: 'command',
        target: '主灯光亮度-',
        label: '主灯光亮度-',
        hint: '降低一档键盘主灯光亮度（说明书 Fn+F5）',
      },
    ],
  },
  {
    title: '侧灯与灯条',
    desc: '控制侧灯与灯条的模式、颜色、亮度与速度',
    items: [
      {
        id: 'kb-side-mode',
        category: 'command',
        target: '切换侧灯模式',
        label: '切换侧灯模式',
        hint: '循环切换侧灯灯效模式',
      },
      {
        id: 'kb-side-color',
        category: 'command',
        target: '切换侧灯颜色',
        label: '切换侧灯颜色',
        hint: '循环切换侧灯颜色',
      },
      {
        id: 'kb-side-bright',
        category: 'command',
        target: '切换侧灯亮度',
        label: '切换侧灯亮度',
        hint: '循环切换侧灯亮度档位',
      },
      {
        id: 'kb-light-speed',
        category: 'command',
        target: '切换灯条速度',
        label: '切换灯条速度',
        hint: '循环切换灯条灯效的流动速度档位',
      },
      {
        id: 'kb-side-speed',
        category: 'command',
        target: '切换侧灯速度',
        label: '切换侧灯速度',
        hint: '循环切换侧灯动态效果的速度档位',
      },
    ],
  },
]

export const SYSTEM_GROUPS: RemapGroup[] = [
  {
    title: '窗口与桌面',
    desc: '窗口切换/关闭、显示桌面、任务管理器与资源管理器',
    items: [
      {
        id: 'cmd-close',
        category: 'command',
        target: '关闭窗口',
        label: '关闭窗口',
        hint: '关闭当前活动窗口（Alt+F4）',
      },
      {
        id: 'sys-window-switch',
        category: 'command',
        target: '切换窗口',
        label: '切换窗口',
        hint: '在已打开的窗口之间切换（说明书 Fn+F3）',
      },
      {
        id: 'cmd-desktop',
        category: 'command',
        target: '显示桌面',
        label: '显示桌面',
        hint: '最小化全部窗口并显示桌面（Win+D）',
      },
      {
        id: 'cmd-taskmgr',
        category: 'command',
        target: '任务管理器',
        label: '任务管理器',
        hint: '打开任务管理器（Ctrl+Shift+Esc）',
      },
      {
        id: 'combo-explorer',
        category: 'combo',
        target: '资源管理器',
        label: '资源管理器',
        hint: '打开文件资源管理器（Win+E，说明书 Fn+F4）',
      },
    ],
  },
  {
    title: '编辑与缩放',
    desc: '撤销、保存与放大/缩小当前视图',
    items: [
      {
        id: 'cmd-undo',
        category: 'command',
        target: '撤销',
        label: '撤销',
        hint: '撤销上一步操作（Ctrl+Z）',
      },
      {
        id: 'cmd-save',
        category: 'command',
        target: '保存',
        label: '保存',
        hint: '保存当前内容（Ctrl+S）',
      },
      {
        id: 'cmd-zoom-in',
        category: 'command',
        target: '放大视图',
        label: '放大视图',
        hint: '放大当前视图或页面（Ctrl+=）',
      },
      {
        id: 'cmd-zoom-out',
        category: 'command',
        target: '缩小视图',
        label: '缩小视图',
        hint: '缩小当前视图或页面（Ctrl+-）',
      },
    ],
  },
  {
    title: '系统与安全',
    desc: '锁定会话、运行命令与锁定 Win 键',
    items: [
      {
        id: 'cmd-lock',
        category: 'command',
        target: '锁定计算机',
        label: '锁定计算机',
        hint: '锁定当前 Windows 会话（Win+L）',
      },
      {
        id: 'cmd-run',
        category: 'command',
        target: '运行命令',
        label: '运行命令',
        hint: '打开 Windows“运行”对话框（Win+R）',
      },
      {
        id: 'cmd-lockwin',
        category: 'command',
        target: '锁 Win 键',
        label: '锁 Win 键',
        hint: '锁定或解锁键盘上的 Win 键，防止游戏误触',
      },
    ],
  },
  {
    title: '快捷组合键',
    desc: '直接发送常用键盘组合键（复制、粘贴、切窗等）',
    items: [
      { id: 'combo-cc', category: 'combo', target: 'Ctrl+C', label: 'Ctrl+C', hint: '复制所选内容' },
      { id: 'combo-cv', category: 'combo', target: 'Ctrl+V', label: 'Ctrl+V', hint: '粘贴剪贴板内容' },
      { id: 'combo-cx', category: 'combo', target: 'Ctrl+X', label: 'Ctrl+X', hint: '剪切所选内容' },
      { id: 'combo-cz', category: 'combo', target: 'Ctrl+Z', label: 'Ctrl+Z', hint: '撤销上一步操作' },
      { id: 'combo-ca', category: 'combo', target: 'Ctrl+A', label: 'Ctrl+A', hint: '全选当前内容' },
      { id: 'combo-cs', category: 'combo', target: 'Ctrl+S', label: 'Ctrl+S', hint: '保存当前内容' },
      { id: 'combo-alttab', category: 'combo', target: 'Alt+Tab', label: 'Alt+Tab', hint: '在打开的窗口之间切换' },
      { id: 'combo-altf4', category: 'combo', target: 'Alt+F4', label: 'Alt+F4', hint: '关闭当前活动窗口' },
      { id: 'combo-shifttab', category: 'combo', target: 'Shift+Tab', label: 'Shift+Tab', hint: '反向切换输入焦点' },
      { id: 'combo-ctrlesc', category: 'combo', target: 'Ctrl+Shift+Esc', label: 'Ctrl+Shift+Esc', hint: '打开任务管理器' },
      { id: 'combo-wind', category: 'combo', target: 'Win+D', label: 'Win+D', hint: '显示桌面' },
      { id: 'combo-winl', category: 'combo', target: 'Win+L', label: 'Win+L', hint: '锁定当前 Windows 会话' },
    ],
  },
]

/** 108 键 ANSI 棋盘（单位 u；起点 x、行 row、宽 w、占行 span）。 */
export interface BaseBoardKey {
  /** React key */
  id: string
  /** 棋盘显示名 */
  label: string
  /** 固件目标键名 */
  target: string
  row: number
  x: number
  w: number
  span: number
}

function displayFor(name: string): string {
  switch (name) {
    case 'ScrollLk':
      return 'Scr'
    case 'Insert':
      return 'Ins'
    case 'Delete':
      return 'Del'
    case 'CapsLock':
      return 'Caps'
    case 'NumLock':
      return 'Num'
    case 'Backspace':
      return 'Back'
    case 'Print':
      return 'Prt'
    case 'Pause':
      return 'Pau'
    case 'Num /':
      return '/'
    case 'Num*':
      return '*'
    case 'Num-':
      return '-'
    case 'Num+':
      return '+'
    case 'Num .':
      return '.'
    case 'Num0':
      return '0'
    case 'Num1':
      return '1'
    case 'Num2':
      return '2'
    case 'Num3':
      return '3'
    case 'Num4':
      return '4'
    case 'Num5':
      return '5'
    case 'Num6':
      return '6'
    case 'Num7':
      return '7'
    case 'Num8':
      return '8'
    case 'Num9':
      return '9'
    case 'Up':
      return '↑'
    case 'Down':
      return '↓'
    case 'Left':
      return '←'
    case 'Right':
      return '→'
    default:
      return name
  }
}

export const BASE_KEY_BOARD: BaseBoardKey[] = (() => {
  const out: BaseBoardKey[] = []
  const k = (name: string, row: number, x: number, w = 1, span = 1) =>
    out.push({
      id: `${name}-${row}-${x}`,
      label: displayFor(name),
      target: name,
      row,
      x,
      w,
      span,
    })

  k('Esc', 0, 0)
  const fX = [2, 3, 4, 5, 6.5, 7.5, 8.5, 9.5, 11, 12, 13, 14]
  for (let i = 0; i < 12; i++) k(`F${i + 1}`, 0, fX[i])
  k('Print', 0, 15.25)
  k('ScrollLk', 0, 16.25)
  k('Pause', 0, 17.25)
  k('FN1', 0, 18.5)
  k('FN2', 0, 19.5)

  const top = ['`', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=']
  top.forEach((name, i) => k(name, 1, i))
  k('Backspace', 1, 13, 2)
  k('Insert', 1, 15.25)
  k('Home', 1, 16.25)
  k('PgUp', 1, 17.25)
  k('NumLock', 1, 18.5)
  k('Num /', 1, 19.5)
  k('Num*', 1, 20.5)
  k('Num-', 1, 21.5)

  k('Tab', 2, 0, 1.5)
  const qrow = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P']
  qrow.forEach((name, i) => k(name, 2, 1.5 + i))
  k('[', 2, 11.5)
  k(']', 2, 12.5)
  k('\\', 2, 13.5, 1.5)
  k('Delete', 2, 15.25)
  k('End', 2, 16.25)
  k('PgDn', 2, 17.25)
  k('Num7', 2, 18.5)
  k('Num8', 2, 19.5)
  k('Num9', 2, 20.5)
  k('Num+', 2, 21.5, 1, 2)

  k('CapsLock', 3, 0, 1.75)
  const arow = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L']
  arow.forEach((name, i) => k(name, 3, 1.75 + i))
  k(';', 3, 10.75)
  k("'", 3, 11.75)
  k('Enter', 3, 12.75, 2.25)
  k('Num4', 3, 18.5)
  k('Num5', 3, 19.5)
  k('Num6', 3, 20.5)

  k('LShift', 4, 0, 2.25)
  const zrow = ['Z', 'X', 'C', 'V', 'B', 'N', 'M']
  zrow.forEach((name, i) => k(name, 4, 2.25 + i))
  k(',', 4, 9.25)
  k('.', 4, 10.25)
  k('/', 4, 11.25)
  k('RShift', 4, 12.25, 2.75)
  k('Up', 4, 16.25)
  k('Num1', 4, 18.5)
  k('Num2', 4, 19.5)
  k('Num3', 4, 20.5)
  k('Enter', 4, 21.5, 1, 2)

  k('LCtrl', 5, 0, 1.25)
  k('LWin', 5, 1.25, 1.25)
  k('LAlt', 5, 2.5, 1.25)
  k('Space', 5, 3.75, 6.25)
  k('RAlt', 5, 10, 1.25)
  k('RWin', 5, 11.25, 1.25)
  k('App', 5, 12.5, 1.25)
  k('RCtrl', 5, 13.75, 1.25)
  k('Left', 5, 15.25)
  k('Down', 5, 16.25)
  k('Right', 5, 17.25)
  k('Num0', 5, 18.5, 2)
  k('Num .', 5, 20.5)

  // FN1 / FN2 显示为独立键，写入目标分别是 FN / FN2
  return out.map((item) => {
    if (item.target === 'FN1') return { ...item, target: 'FN' }
    if (item.target === 'FN2') return item
    return item
  })
})()

/** 键盘功能库的棋盘键转 RemapTarget。 */
export function baseBoardTarget(key: BaseBoardKey): RemapTarget {
  return {
    id: `base-${key.id}`,
    category: 'keyboard',
    target: key.target,
    label: key.target,
  }
}

/**
 * 每个物理键对应的规范键名（固件/HID 使用的键名）。
 * 主 Enter 与小键盘 Enter 在布局里 raw 都是 Enter，后者需要区分成 Num Enter。
 */
const CANONICAL_KEY_LABEL: Record<string, string> = Object.fromEntries(
  KEYS.map((key) => [
    key.id,
    key.raw === 'Enter' && key.x > 15 ? 'Num Enter' : key.raw,
  ]),
)

export function canonicalKeyLabel(keyId: string): string | null {
  return CANONICAL_KEY_LABEL[keyId] ?? null
}

/** 键盘读回槽位的键名 → 布局 keyId（忽略大小写与 Num 空格差异）；home_key / FN2 等返回 null。 */
const KEY_ID_BY_NORMALIZED_LABEL: Record<string, string> = Object.fromEntries(
  KEYS.map((key) => [normalizeKeyLabel(CANONICAL_KEY_LABEL[key.id] ?? key.raw).toLowerCase(), key.id]),
)

export function keyIdForKeyLabel(label: string): string | null {
  const normalized = normalizeKeyLabel(label).toLowerCase()
  return KEY_ID_BY_NORMALIZED_LABEL[normalized] ?? null
}

/**
 * 取消指派时使用的「按键自身」绑定：目标为按键的原始键值，保持自身功能映射。
 * 例如 G → { category: 'keyboard', target: 'G' }，LShift → target 'LShift'，
 * 小键盘 Enter → target 'Num Enter'。
 */
/** Fn1 层出厂默认指派（由出厂 Fn 层表解码；仅用于局部展示，不写入本机配置，旋钮项已剔除）。 */
const FACTORY_FN1_DEFAULTS: { keyLabel: string; category: BindingCategory; target: string }[] = [
  { keyLabel: 'Esc', category: 'command', target: '恢复默认设置' },
  { keyLabel: 'F1', category: 'media', target: '主页' },
  { keyLabel: 'F2', category: 'media', target: '邮件' },
  { keyLabel: 'F3', category: 'command', target: '切换窗口' },
  { keyLabel: 'F4', category: 'combo', target: '资源管理器' },
  { keyLabel: 'F5', category: 'command', target: '主灯光亮度-' },
  { keyLabel: 'F6', category: 'command', target: '主灯光亮度+' },
  { keyLabel: 'F7', category: 'media', target: '上一曲' },
  { keyLabel: 'F8', category: 'media', target: '播放/暂停' },
  { keyLabel: 'F9', category: 'media', target: '下一曲' },
  { keyLabel: 'F10', category: 'media', target: '静音' },
  { keyLabel: 'F11', category: 'media', target: '音量-' },
  { keyLabel: 'F12', category: 'media', target: '音量+' },
  { keyLabel: 'Backspace', category: 'command', target: '开关键盘小屏幕' },
  { keyLabel: 'U', category: 'keyboard', target: 'Print' },
  { keyLabel: 'I', category: 'keyboard', target: 'ScrollLk' },
  { keyLabel: 'O', category: 'keyboard', target: 'Pause' },
  { keyLabel: 'PgUp', category: 'keyboard', target: 'Home' },
  { keyLabel: 'CapsLock', category: 'command', target: '内置功能 0x1D' },
  { keyLabel: 'G', category: 'command', target: '内置功能 0x0A' },
  { keyLabel: 'PgDn', category: 'keyboard', target: 'End' },
  { keyLabel: 'LShift', category: 'command', target: '切换主灯光模式' },
  { keyLabel: 'Z', category: 'command', target: '切换主灯光颜色' },
  { keyLabel: 'X', category: 'command', target: '切换灯条速度' },
  { keyLabel: '.', category: 'command', target: '切换侧灯速度' },
  { keyLabel: '/', category: 'command', target: '切换侧灯颜色' },
  { keyLabel: 'RShift', category: 'command', target: '切换侧灯模式' },
  { keyLabel: 'LCtrl', category: 'command', target: '切换主灯光亮度' },
  { keyLabel: 'LWin', category: 'command', target: '锁 Win 键' },
  { keyLabel: 'RCtrl', category: 'command', target: '切换侧灯亮度' },
]

let factoryFn1Cache: Record<string, KeyBinding> | null = null

/** Fn1 层默认指派表（keyId → KeyBinding），用于本机视图与键盘预览的默认参考展示。 */
export function factoryFn1Bindings(): Record<string, KeyBinding> {
  if (factoryFn1Cache) return factoryFn1Cache
  const out: Record<string, KeyBinding> = {}
  for (const item of FACTORY_FN1_DEFAULTS) {
    const keyId = keyIdForKeyLabel(item.keyLabel)
    if (!keyId) continue
    out[keyId] = { category: item.category, target: item.target, label: item.target }
  }
  factoryFn1Cache = out
  return out
}

export function selfBindingForKeyId(keyId: string): KeyBinding | null {
  const key = KEY_BY_ID[keyId]
  const target = CANONICAL_KEY_LABEL[keyId]
  if (!key || !target) return null
  return { category: 'keyboard', target, label: target }
}

export function isSelfBinding(binding: KeyBinding | undefined | null, keyId: string): boolean {
  if (!binding) return false
  const target = CANONICAL_KEY_LABEL[keyId]
  return Boolean(target && binding.category === 'keyboard' && binding.target === target)
}

/** 绑定展示名：宏优先使用当前宏名称，其余使用目标名。 */
export function bindingDisplay(
  binding: KeyBinding | undefined | null,
  macros?: MacroSlot[],
): string {
  if (!binding) return '默认'
  if (binding.category === 'macro') {
    const macro = macros?.find((item) => item.id === binding.target)
    if (macro) return macroDisplayName(binding.target, macro.name)
    return binding.label || macroDisplayName(binding.target)
  }
  return canonicalTargetName(binding.label || binding.target)
}

/** 宏摘要：动作数量 + 播放方式。 */
export function macroSummary(macro: MacroSlot): string {
  if (macro.entries.length === 0) return '未录制'
  const mode =
    macro.playMode === 4
      ? '按住循环'
      : macro.playMode === 2
        ? '任意键停止'
        : `${macro.count} 次`
  return `${macro.entries.length} 个动作 · ${mode}`
}

export function macroModeLabel(playMode: MacroTrigger['playMode']): string {
  if (playMode === 4) return '按住循环'
  if (playMode === 2) return '任意键停止'
  return '按次执行'
}

/** 根据功能库目标生成绑定；宏目标会带上当前宏的播放方式（宏与按键指派打通）。 */
export function bindingFromTarget(target: RemapTarget, macros: MacroSlot[]): KeyBinding {
  if (target.category === 'macro') {
    const macro = macros.find((item) => item.id === target.target)
    return {
      category: 'macro',
      target: target.target,
      label: macroDisplayName(target.target, macro?.name),
      macroTrigger: {
        playMode: macro?.playMode ?? 1,
        count: macro?.count ?? 1,
      },
    }
  }
  return {
    category: target.category,
    target: target.target,
    label: target.label,
  }
}

/** 功能库「宏」分类：固件提供的 15 个宏。 */
export function macroTargets(macros: MacroSlot[]): RemapTarget[] {
  return macros.map((macro) => ({
    id: `macro-${macro.id}`,
    category: 'macro' as const,
    target: macro.id,
    label: macroDisplayName(macro.id, macro.name),
    hint: macroSummary(macro),
  }))
}

/** 键帽角标用的紧凑名称。 */
export function shortTarget(binding: KeyBinding, macros?: MacroSlot[]): string {
  if (binding.category === 'macro') {
    const macro = macros?.find((item) => item.id === binding.target)
    return macroShortName(binding.target, macro?.name)
  }
  const target = canonicalTargetName(binding.target)
  const map: Record<string, string> = {
    Backspace: 'Back',
    CapsLock: 'Caps',
    Insert: 'Ins',
    Delete: 'Del',
    NumLock: 'NumLk',
    ScrollLk: 'ScrLk',
    Print: 'PrtSc',
    鼠标左键: '左键',
    鼠标右键: '右键',
    鼠标中键: '中键',
    '播放/暂停': '播放',
    上一曲: '上一',
    下一曲: '下一',
    '屏幕亮度+': '屏亮+',
    '屏幕亮度-': '屏亮-',
    锁定计算机: '锁定',
    显示桌面: '桌面',
    任务管理器: '任务',
    关闭窗口: '关闭',
    '锁 Win 键': '锁Win',
    'Ctrl+Shift+Esc': 'C+S+Esc',
    '旋钮按键（菜单确认/静音）': '旋钮',
    切换旋钮功能: '旋钮模式',
    开关键盘小屏幕: '小屏',
    切换窗口: '切窗',
    恢复默认设置: '恢复默认',
    切换主灯光模式: '主灯效',
    切换侧灯模式: '侧灯',
    切换主灯光颜色: '主灯色',
    切换侧灯颜色: '侧灯色',
    切换主灯光亮度: '主灯亮',
    切换侧灯亮度: '侧灯亮',
    '主灯光亮度+': '主灯+',
    '主灯光亮度-': '主灯-',
    切换灯条速度: '灯条速',
    切换侧灯速度: '侧灯速',
    放大视图: '放大',
    缩小视图: '缩小',
  }
  return map[target] ?? target
}

/** 当前层的绑定列表（供写入键盘 IPC 使用）。 */
export function layerBindingsFor(
  profile: RemapProfile | undefined,
  layer: LayerId,
): { key: string; binding: KeyBinding }[] {
  if (!profile) return []
  const map = profile.layers[layer] ?? {}
  return Object.entries(map).map(([key, binding]) => ({ key, binding }))
}

/** 108 键 ANSI 棋盘的列数与行数。 */
export const BASE_BOARD_COLUMNS = 22.5
export const BASE_BOARD_ROWS = 6

/** 在键盘预览中反查绑定到某个宏的键。 */
export function macroBoundKeysFor(
  profile: RemapProfile | undefined,
  layer: LayerId,
  macroId: string,
): string[] {
  if (!profile) return []
  const map = profile.layers[layer] ?? {}
  return Object.entries(map)
    .filter(([, binding]) => binding.category === 'macro' && binding.target === macroId)
    .map(([key]) => key)
}

/**
 * 更新宏的播放方式或名称时，同步所有绑定到该宏的按键的 macroTrigger / label，
 * 保持宏编辑页与按键指派里的宏绑定一致。
 */
export function syncMacroTriggerInProfile(
  profile: RemapProfile,
  macroId: string,
  trigger: MacroTrigger,
  label?: string,
): RemapProfile {
  let changed = false
  const nextLayers = { ...profile.layers }
  for (const layerId of Object.keys(nextLayers) as LayerId[]) {
    const layerMap = nextLayers[layerId]
    let layerChanged = false
    const nextMap: Record<string, KeyBinding> = { ...layerMap }
    for (const [keyId, binding] of Object.entries(layerMap)) {
      if (binding.category !== 'macro' || binding.target !== macroId) continue
      if (
        binding.macroTrigger?.playMode === trigger.playMode &&
        binding.macroTrigger?.count === trigger.count &&
        (!label || binding.label === label)
      ) {
        continue
      }
      nextMap[keyId] = {
        ...binding,
        macroTrigger: { ...trigger },
        ...(label ? { label } : {}),
      }
      layerChanged = true
    }
    if (layerChanged) {
      nextLayers[layerId] = nextMap
      changed = true
    }
  }
  return changed ? { ...profile, layers: nextLayers } : profile
}

/**
 * 删除宏 / 取消宏指派时，把绑定到该宏的按键改为「按键自身」，
 * 不留下空（未指派）状态，确保每个受影响按键都有有效的原始功能映射。
 */
export function removeMacroBindingsInProfile(profile: RemapProfile, macroId: string): RemapProfile {
  let changed = false
  const nextLayers = { ...profile.layers }
  for (const layerId of Object.keys(nextLayers) as LayerId[]) {
    const layerMap = nextLayers[layerId]
    let layerChanged = false
    const nextMap: Record<string, KeyBinding> = { ...layerMap }
    for (const [keyId, binding] of Object.entries(layerMap)) {
      if (binding.category === 'macro' && binding.target === macroId) {
        const self = selfBindingForKeyId(keyId)
        if (self) nextMap[keyId] = self
        else delete nextMap[keyId]
        layerChanged = true
      }
    }
    if (layerChanged) {
      nextLayers[layerId] = nextMap
      changed = true
    }
  }
  return changed ? { ...profile, layers: nextLayers } : profile
}

/** 导入宏文件时的槽位分配：优先按 id，其次按名称，再找空槽；返回新的宏数组。 */
export function mergeImportedMacros(
  current: MacroSlot[],
  incoming: MacroFileItem[],
  stamp = Date.now().toString(36),
): { macros: MacroSlot[]; touched: string[]; skipped: number } {
  const next = current.map((macro) => {
    const copy: MacroSlot = { ...macro, entries: macro.entries.map((entry) => ({ ...entry })) }
    if (!macro.name) delete copy.name
    return copy
  })
  const used = new Set<string>()
  const touched: string[] = []
  let skipped = 0
  const clampDelayValue = (value: number) =>
    Math.max(0, Math.min(60000, Math.round(Number.isFinite(value) ? value : 0)))
  for (const item of incoming) {
    let slot = item.id ? next.find((m) => m.id === item.id && !used.has(m.id)) : undefined
    if (!slot && item.name) {
      slot = next.find(
        (m) => !used.has(m.id) && (m.name === item.name || macroDisplayName(m.id) === item.name),
      )
    }
    if (!slot) {
      slot = next.find((m) => !used.has(m.id) && m.entries.length === 0 && !m.name)
    }
    if (!slot) {
      skipped += 1
      continue
    }
    const slotIndex = next.indexOf(slot)
    const slotId = slot.id
    next[slotIndex] = {
      id: slotId,
      ...(item.name ? { name: item.name } : {}),
      playMode: item.playMode,
      count: Math.max(1, Math.min(255, Math.round(item.count || 1))),
      entries: item.entries.map((entry, index) => ({
        id: `${slotId.toLowerCase()}-imp-${stamp}-${index}`,
        key: entry.key,
        isDown: entry.isDown,
        isMouse: entry.isMouse,
        delayMs: clampDelayValue(entry.delayMs),
      })),
    }
    used.add(slotId)
    if (!touched.includes(slotId)) touched.push(slotId)
  }
  return { macros: next, touched, skipped }
}

/** 录制/按键捕获：浏览器 KeyboardEvent.code → 固件键名。 */
export function keyNameFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^F([1-9]|1[0-2])$/.test(code)) return code
  if (/^Numpad[0-9]$/.test(code)) return `Num${code.slice(6)}`
  const map: Record<string, string> = {
    Escape: 'Esc',
    Tab: 'Tab',
    Space: 'Space',
    Enter: 'Enter',
    NumpadEnter: 'Num Enter',
    Backspace: 'Backspace',
    CapsLock: 'CapsLock',
    ShiftLeft: 'LShift',
    ShiftRight: 'RShift',
    ControlLeft: 'LCtrl',
    ControlRight: 'RCtrl',
    AltLeft: 'LAlt',
    AltRight: 'RAlt',
    MetaLeft: 'LWin',
    MetaRight: 'RWin',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PgUp',
    PageDown: 'PgDn',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    NumpadAdd: 'Num +',
    NumpadSubtract: 'Num -',
    NumpadMultiply: 'Num *',
    NumpadDivide: 'Num /',
    NumpadDecimal: 'Num .',
    PrintScreen: 'Print',
    Pause: 'Pause',
    ScrollLock: 'ScrollLk',
  }
  return map[code] ?? null
}

export const MOUSE_ENTRY_KEYS = ['左键', '右键', '中键', '后退', '前进'] as const

/** 鼠标动作名（宏动作）→ 固件鼠标 usage。 */
export function mouseEntryUsage(key: string): number | null {
  const map: Record<string, number> = {
    左键: 0x01,
    右键: 0x02,
    中键: 0x03,
    后退: 0x04,
    前进: 0x05,
    鼠标左键: 0x01,
    鼠标右键: 0x02,
    鼠标中键: 0x03,
  }
  return map[key.trim()] ?? null
}

export function mouseButtonNameFromCode(button: number): string | null {
  switch (button) {
    case 0:
      return '左键'
    case 1:
      return '中键'
    case 2:
      return '右键'
    case 3:
      return '后退'
    case 4:
      return '前进'
    default:
      return null
  }
}

export function macroStepKeyUsage(entry: { key: string; isMouse: boolean }): number | null {
  if (entry.isMouse) return mouseEntryUsage(entry.key)
  const key = entry.key.trim()
  if (key in MODIFIER_USAGE) return MODIFIER_USAGE[key]
  return keyUsageFor(key)
}

export function isMacroSendable(macro: MacroSlot): boolean {
  if (macro.entries.length === 0) return false
  let hasDown = false
  for (const entry of macro.entries) {
    if (macroStepKeyUsage(entry) === null) return false
    if (entry.isDown) hasDown = true
  }
  return hasDown
}
