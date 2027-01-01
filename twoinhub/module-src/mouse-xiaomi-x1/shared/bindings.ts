/**
 * Mouse button binding catalog for Xiaomi Mouse X1 (`group 0x04` packet bytes).
 *
 * Wire 6-byte block `b[7..12]` = `[profileId, buttonId, type, code, param1, param2]`
 * (cross-checked on real X1 V1012 via write + `04:81` readback + device
 * `XIAOMIMOUSE_GetSingleButton` struct fields, with post-test restore diff = 0):
 * - `type = 1` mouse button: code `1` 左, `2` 右, `3` 中, `4` 后退, `5` 前进, `6` 双击.
 * - `type = 2` keyboard key / combo: `code` = USB HID keyboard usage (A=0x04),
 *   `param1` = modifier bit mask (`0x01` Ctrl, `0x02` Shift, `0x04` Alt, `0x08` Win; right-modifier
 *   display labels `0x10..0x80` per HID modifier bits). SDK `nButtonValue` = code, modifier byte = param1.
 * - `type = 4/5/6/7` stored macro trigger (verified with `XIAOMIMOUSE_SetSingleButton` kinds 4..7):
 *   `code` = macroId low byte (1..8), `param1` = macroId high byte (0), `param2` = repeat times for type 4.
 *   - type 4 + repeat 1: 正常（按一次执行一次）; type 4 + repeat N (2..255): 播放完指定次数后停止
 *   - type 5: 释放停止（按住循环，松开即停）; type 6: 按下停止（再次按下停止）; type 7: 释放立即停止
 * - `type = 9` DPI function: code `1` DPI+, `2` DPI-, `3` DPI 循环 (verified on real hardware).
 * - `type = 12` system power: code `0x81` 电源, `0x82` 休眠, `0x83` 唤醒 (SDK kind 12, w28=code).
 * - `type = 13` multimedia consumer key: consumer usage u16LE at `code` (low) + `param1` (high),
 *   `param2 = 0` (SDK kind 13, w26=usage — all 18 table entries verified on real hardware).
 *
 * Not exposed in catalog (Gate not passed / ambiguous semantics): type 0 (disable vs default unproven),
 * fire/gun keys, unverified macroId ranges > 64, DPI codes 4/5.
 *
 * Pure TypeScript with no Node/DOM dependencies — shared by backend protocol tests and UI.
 */

export type BindingGroup = 'mouse' | 'dpi' | 'keyboard' | 'media' | 'combo' | 'macro'

export interface MouseActionOption {
  id: string
  group: BindingGroup
  label: string
  type: number
  code: number
  param1: number
  param2: number
  /** Optional keywords (Chinese/English) for action search. */
  keywords?: string
  /** Short human description shown in the function library tooltip. */
  hint?: string
}

const mouseActions: MouseActionOption[] = [
  { id: 'mouse-left', group: 'mouse', label: '鼠标左键', type: 1, code: 1, param1: 0, param2: 0, keywords: 'left click', hint: '触发一次鼠标左键单击' },
  { id: 'mouse-right', group: 'mouse', label: '鼠标右键', type: 1, code: 2, param1: 0, param2: 0, keywords: 'right click', hint: '触发一次鼠标右键单击' },
  { id: 'mouse-middle', group: 'mouse', label: '鼠标中键', type: 1, code: 3, param1: 0, param2: 0, keywords: 'middle click wheel', hint: '触发鼠标中键单击（按下滚轮）' },
  { id: 'mouse-back', group: 'mouse', label: '后退', type: 1, code: 4, param1: 0, param2: 0, keywords: 'back backspace', hint: '触发鼠标后退键（浏览上一页等）' },
  { id: 'mouse-forward', group: 'mouse', label: '前进', type: 1, code: 5, param1: 0, param2: 0, keywords: 'forward', hint: '触发鼠标前进键（浏览下一页等）' },
  { id: 'mouse-doubleclick', group: 'mouse', label: '鼠标双击', type: 1, code: 6, param1: 0, param2: 0, keywords: 'double click', hint: '触发一次鼠标左键双击' },
]

const dpiActions: MouseActionOption[] = [
  { id: 'dpi-add', group: 'dpi', label: 'DPI+', type: 9, code: 1, param1: 0, param2: 0, keywords: 'dpi add up increase 加', hint: '提高一档 DPI' },
  { id: 'dpi-sub', group: 'dpi', label: 'DPI-', type: 9, code: 2, param1: 0, param2: 0, keywords: 'dpi sub down decrease 减', hint: '降低一档 DPI' },
  { id: 'dpi-loop', group: 'dpi', label: 'DPI 循环', type: 9, code: 3, param1: 0, param2: 0, keywords: 'dpi loop cycle 循环', hint: '在当前 DPI 档位间循环切换' },
]

interface VerifiedMediaSpec {
  label: string
  usage: number
  icon: string
  keywords?: string
  hint: string
}

/** 17 verified consumer usages (the 18th table entry 0x183 label not confirmed in XML order — omitted). */
export const VERIFIED_MEDIA_SPECS: readonly VerifiedMediaSpec[] = [
  { label: '播放/暂停', usage: 0x00cd, icon: 'play', keywords: 'play pause media 播放 暂停', hint: '切换媒体播放与暂停' },
  { label: '停止', usage: 0x00b7, icon: 'stop', keywords: 'stop media 停止', hint: '停止媒体播放' },
  { label: '上一曲', usage: 0x00b6, icon: 'prev', keywords: 'previous prev track 上一首 上一曲', hint: '切换到上一曲' },
  { label: '下一曲', usage: 0x00b5, icon: 'next', keywords: 'next track 下一首 下一曲', hint: '切换到下一曲' },
  { label: '音量-', usage: 0x00ea, icon: 'vol-down', keywords: 'volume down vol 音量 减 小声', hint: '降低系统音量' },
  { label: '音量+', usage: 0x00e9, icon: 'vol-up', keywords: 'volume up vol 音量 加 大声', hint: '提高系统音量' },
  { label: '静音', usage: 0x00e2, icon: 'mute', keywords: 'mute silent 静音 声音', hint: '开启或关闭系统静音' },
  { label: '主页', usage: 0x0223, icon: 'home', keywords: 'www home browser 主页 首页 浏览器', hint: '打开默认浏览器主页' },
  { label: '刷新网页', usage: 0x0227, icon: 'refresh', keywords: 'refresh reload 刷新 网页', hint: '刷新当前网页' },
  { label: '停止加载', usage: 0x0226, icon: 'stop', keywords: 'stop load 停止加载', hint: '停止加载当前网页' },
  { label: '网页后退', usage: 0x0224, icon: 'back', keywords: 'back browser 返回 后退 浏览器', hint: '返回上一页' },
  { label: '网页前进', usage: 0x0225, icon: 'forward', keywords: 'forward browser 前进 向前 浏览器', hint: '前进到下一页' },
  { label: '网页收藏', usage: 0x022a, icon: 'star', keywords: 'bookmarks favorite star 收藏 喜爱 书签', hint: '收藏当前网页' },
  { label: '网页搜索', usage: 0x0221, icon: 'search', keywords: 'search web 搜索 查找', hint: '打开浏览器搜索' },
  { label: '我的电脑', usage: 0x0194, icon: 'pc', keywords: 'my computer explorer this pc 我的电脑 计算机 资源管理器', hint: '打开“此电脑 / 我的电脑”' },
  { label: '计算器', usage: 0x0192, icon: 'calc', keywords: 'calculator calc 计算器', hint: '打开系统计算器' },
  { label: '邮件', usage: 0x018a, icon: 'mail', keywords: 'mail email outlook 邮件 邮箱', hint: '打开系统默认邮件应用' },
]

const VERIFIED_MEDIA_USAGE_SET = new Set(VERIFIED_MEDIA_SPECS.map((m) => m.usage))

const mediaActions: MouseActionOption[] = VERIFIED_MEDIA_SPECS.map((m) => ({
  id: `media-${m.usage.toString(16)}`,
  group: 'media',
  label: m.label,
  type: 13,
  code: m.usage & 0xff,
  param1: (m.usage >> 8) & 0xff,
  param2: 0,
  keywords: m.keywords,
  hint: m.hint,
}))

/** Verified system power tuples (type 12, code 0x81/0x82/0x83) — shown alongside media in the 6-tab layout. */
const systemActions: MouseActionOption[] = [
  { id: 'system-power', group: 'media', label: '电源', type: 12, code: 0x81, param1: 0, param2: 0, keywords: 'power shutdown system 电源 关机 系统', hint: '触发系统电源操作' },
  { id: 'system-sleep', group: 'media', label: '休眠', type: 12, code: 0x82, param1: 0, param2: 0, keywords: 'sleep system 休眠 睡眠 系统', hint: '让电脑进入休眠' },
  { id: 'system-wake', group: 'media', label: '唤醒', type: 12, code: 0x83, param1: 0, param2: 0, keywords: 'wake up sleep system 唤醒 系统', hint: '唤醒电脑' },
]

/** Standard USB HID keyboard usages -> labels (page 0x07). */
const HID_KEYS: Array<[number, string]> = [
  ...Array.from({ length: 26 }, (_, i) => [0x04 + i, String.fromCharCode('A'.charCodeAt(0) + i)] as [number, string]),
  ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((ch, i) => [0x1e + i, ch] as [number, string]),
  [0x28, 'Enter'], [0x29, 'Esc'], [0x2a, 'Backspace'], [0x2b, 'Tab'], [0x2c, 'Space'],
  [0x2d, '-'], [0x2e, '='], [0x2f, '['], [0x30, ']'], [0x31, '\\'],
  [0x33, ';'], [0x34, "'"], [0x35, '`'], [0x36, ','], [0x37, '.'], [0x38, '/'],
  [0x39, 'CapsLock'],
  ...Array.from({ length: 12 }, (_, i) => [0x3a + i, `F${i + 1}`] as [number, string]),
  [0x46, 'Print'], [0x47, 'ScrollLk'], [0x48, 'Pause'], [0x49, 'Insert'], [0x4a, 'Home'],
  [0x4b, 'PgUp'], [0x4c, 'Delete'], [0x4d, 'End'], [0x4e, 'PgDn'],
  [0x4f, 'Right'], [0x50, 'Left'], [0x51, 'Down'], [0x52, 'Up'],
  [0x53, 'NumLock'], [0x54, 'Num /'], [0x55, 'Num *'], [0x56, 'Num -'], [0x57, 'Num +'],
  [0x58, 'Num Enter'], [0x59, 'Num1'], [0x5a, 'Num2'], [0x5b, 'Num3'], [0x5c, 'Num4'],
  [0x5d, 'Num5'], [0x5e, 'Num6'], [0x5f, 'Num7'], [0x60, 'Num8'], [0x61, 'Num9'],
  [0x62, 'Num0'], [0x63, 'Num .'],
  [0xe0, 'LCtrl'], [0xe1, 'LShift'], [0xe2, 'LAlt'], [0xe3, 'LWin'],
  [0xe4, 'RCtrl'], [0xe5, 'RShift'], [0xe6, 'RAlt'], [0xe7, 'RWin'],
]

/** Chinese/legacy aliases -> HID usage so old drafts/imports still resolve cleanly. */
const HID_ALIAS_LABELS: Record<string, number> = {
  左ctrl: 0xe0, 左shift: 0xe1, 左alt: 0xe2, 左win: 0xe3,
  右ctrl: 0xe4, 右shift: 0xe5, 右alt: 0xe6, 右win: 0xe7,
  '左 Ctrl': 0xe0, '左 Shift': 0xe1, '左 Alt': 0xe2, '左 Win': 0xe3,
  '右 Ctrl': 0xe4, '右 Shift': 0xe5, '右 Alt': 0xe6, '右 Win': 0xe7,
  Ctrl: 0xe0, Shift: 0xe1, Alt: 0xe2, Win: 0xe3,
  控制键: 0xe0,
  Esc: 0x29, Escape: 0x29, 空格: 0x2c, 回车: 0x28, 退格: 0x2a,
  PrintScreen: 0x46, ScrollLock: 0x47,
  PageUp: 0x4b, PageDown: 0x4e, CapsLk: 0x39, Back: 0x2a, Ins: 0x49, Del: 0x4c, ScrLk: 0x47, NumLk: 0x53,
  '小键盘 /': 0x54, '小键盘 *': 0x55, '小键盘 -': 0x56, '小键盘 +': 0x57, '小键盘 Enter': 0x58,
  '小键盘 1': 0x59, '小键盘 2': 0x5a, '小键盘 3': 0x5b, '小键盘 4': 0x5c, '小键盘 5': 0x5d,
  '小键盘 6': 0x5e, '小键盘 7': 0x5f, '小键盘 8': 0x60, '小键盘 9': 0x61, '小键盘 0': 0x62, '小键盘 .': 0x63,
  // Legacy X1 labels that carried shifted symbols.
  '- _': 0x2d, '-': 0x2d, Minus: 0x2d,
  '= +': 0x2e, '=': 0x2e, Equal: 0x2e,
  '[ {': 0x2f, '[': 0x2f,
  '] }': 0x30, ']': 0x30,
  '\\ |': 0x31, '\\': 0x31,
  '; :': 0x33, ';': 0x33,
  "' \"": 0x34, "'": 0x34,
  '` ~': 0x35, '`': 0x35, '~': 0x35,
  ', <': 0x36, ',': 0x36,
  '. >': 0x37, '.': 0x37,
  '/ ?': 0x38, '/': 0x38,
}

export const KEY_USAGE_BY_LABEL: Record<string, number> = (() => {
  const out: Record<string, number> = {}
  for (const [usage, label] of HID_KEYS) {
    out[label] = usage
    out[label.toLowerCase()] = usage
  }
  for (const [label, usage] of Object.entries(HID_ALIAS_LABELS)) {
    out[label] = usage
    out[label.toLowerCase()] = usage
  }
  for (let i = 1; i <= 9; i++) {
    out[`num${i}`] = 0x58 + i
    out[`numpad${i}`] = 0x58 + i
  }
  out['num0'] = 0x62
  out['numpad0'] = 0x62
  return out
})()

export function keyUsageForLabel(label: string): number | null {
  const raw = label.trim()
  if (!raw) return null
  if (/^0x[0-9a-f]{2}$/i.test(raw)) {
    const v = parseInt(raw.slice(2), 16)
    return HID_KEYS.some(([u]) => u === v) ? v : null
  }
  const direct = KEY_USAGE_BY_LABEL[raw] ?? KEY_USAGE_BY_LABEL[raw.toLowerCase()]
  if (direct !== undefined) return direct
  if (/^[a-z]$/i.test(raw)) return 0x04 + raw.toUpperCase().charCodeAt(0) - 65
  if (/^[0-9]$/.test(raw)) return raw === '0' ? 0x27 : 0x1e + Number(raw)
  return null
}

export function labelForHidUsage(usage: number): string | null {
  return HID_KEYS.find(([u]) => u === usage)?.[1] ?? null
}

/** Human-readable keyboard label with Chinese hint for action tiles (e.g. Ctrl, 左 Shift). */
function keyActionLabel(usage: number, shortLabel: string): string {
  const nice: Record<number, string> = {
    0x2d: '-', 0x2e: '=', 0x2f: '[', 0x30: ']', 0x31: '\\', 0x33: ';', 0x34: "'", 0x35: '`',
    0x36: ',', 0x37: '.', 0x38: '/', 0x46: 'Print', 0x47: 'ScrollLk', 0x4b: 'PgUp', 0x4e: 'PgDn',
    0xe0: '左 Ctrl', 0xe1: '左 Shift', 0xe2: '左 Alt', 0xe3: '左 Win',
    0xe4: '右 Ctrl', 0xe5: '右 Shift', 0xe6: '右 Alt', 0xe7: '右 Win',
  }
  if (nice[usage] !== undefined) return nice[usage]
  if (shortLabel.startsWith('Num')) {
    const n = shortLabel.slice(3)
    const zh: Record<string, string> = { '/': '小键盘 /', '*': '小键盘 *', '-': '小键盘 -', '+': '小键盘 +', 'Enter': '小键盘 Enter', '.': '小键盘 .' }
    if (zh[n]) return zh[n]
    return `小键盘 ${n}`
  }
  return shortLabel
}

const keyboardActions: MouseActionOption[] = HID_KEYS.map(([usage, label]) => ({
  id: `kb-${usage.toString(16)}`,
  group: 'keyboard',
  label: keyActionLabel(usage, label),
  type: 2,
  code: usage,
  param1: 0,
  param2: 0,
  keywords:
    usage === 0xe0 ? 'ctrl control' :
    usage === 0xe1 ? 'shift' :
    usage === 0xe2 ? 'alt' :
    usage === 0xe3 ? 'win windows meta 徽标' :
    undefined,
}))

function combo(label: string, usage: number, modMask: number, keywords?: string): MouseActionOption {
  const hex = usage.toString(16).padStart(2, '0')
  return { id: `combo-${modMask.toString(16)}-${hex}`, group: 'combo', label, type: 2, code: usage, param1: modMask, param2: 0, keywords }
}

const comboActions: MouseActionOption[] = [
  combo('Ctrl + C（复制）', 0x06, 0x01, 'copy ctrl c 复制'),
  combo('Ctrl + V（粘贴）', 0x19, 0x01, 'paste ctrl v 粘贴'),
  combo('Ctrl + X（剪切）', 0x1b, 0x01, 'cut ctrl x 剪切'),
  combo('Ctrl + A（全选）', 0x04, 0x01, 'select all ctrl a 全选'),
  combo('Ctrl + Z（撤销）', 0x1d, 0x01, 'undo ctrl z 撤销'),
  combo('Ctrl + S（保存）', 0x16, 0x01, 'save ctrl s 保存'),
  combo('Ctrl + Shift + Esc（任务管理器）', 0x29, 0x03, 'task manager ctrl shift esc 任务管理器'),
  combo('Alt + F4（关闭窗口）', 0x3d, 0x04, 'close alt f4 关闭'),
  combo('Alt + Tab（切换窗口）', 0x2b, 0x04, 'switch window alt tab 切换窗口'),
  combo('Win + D（显示桌面）', 0x07, 0x08, 'desktop win d 显示桌面'),
  combo('Win + E（资源管理器）', 0x08, 0x08, 'explorer win e 资源管理器 文件夹'),
  combo('Win + L（锁定电脑）', 0x0f, 0x08, 'lock win l 锁屏 锁定'),
]

export const MOUSE_ACTION_CATALOG: MouseActionOption[] = [
  ...mouseActions,
  ...dpiActions,
  ...keyboardActions,
  ...comboActions,
  ...mediaActions,
  ...systemActions,
]

export const BINDING_GROUP_LABELS: Record<BindingGroup, string> = {
  mouse: '鼠标基本功能',
  dpi: 'DPI 功能',
  keyboard: '键盘按键',
  combo: '快捷组合',
  media: '多媒体与系统',
  macro: '宏',
}

/** Modifier bit labels for `type=2` param1 masks. */
export const MODIFIER_BIT_LABELS: Array<{ bit: number; label: string }> = [
  { bit: 0x01, label: 'Ctrl' },
  { bit: 0x02, label: 'Shift' },
  { bit: 0x04, label: 'Alt' },
  { bit: 0x08, label: 'Win' },
  { bit: 0x10, label: 'RCtrl' },
  { bit: 0x20, label: 'RShift' },
  { bit: 0x40, label: 'RAlt' },
  { bit: 0x80, label: 'RWin' },
]

/** Build a custom keyboard combo tuple option from a HID usage + modifier bitmask (`param1`). */
export function buildKeyboardComboOption(usage: number, modMask: number): MouseActionOption | null {
  const base = keyboardActions.find((a) => a.code === usage)
  if (!base) return null
  const mask = Math.max(0, Math.min(0xff, Math.round(modMask)))
  if (mask === 0) return base
  const mods = MODIFIER_BIT_LABELS.filter((m) => (mask & m.bit) !== 0).map((m) => m.label)
  if (mods.length === 0) return base
  return {
    id: `combo-custom-${mask.toString(16)}-${usage.toString(16)}`,
    group: 'combo',
    label: `${mods.join(' + ')} + ${base.label}`,
    type: 2,
    code: usage,
    param1: mask,
    param2: 0,
  }
}

export function actionKey(type: number, code: number, param1 = 0, param2 = 0): string {
  return `${type}:${code}:${param1}:${param2}`
}

export function isMacroTupleType(type: number): boolean {
  return type === 4 || type === 5 || type === 6 || type === 7
}

/** Extract 1-based macro slot number (1..8) from a hardware macro tuple, or null. */
export function macroSlotNumberFromTuple(type: number, code: number, param1 = 0): number | null {
  if (!isMacroTupleType(type)) return null
  const macroId = ((param1 & 0xff) << 8) | (code & 0xff)
  return macroId >= 1 && macroId <= 8 ? macroId : null
}

/** Human description for a verified macro hardware tuple (`type 4..7`). */
export function describeMacroTuple(type: number, macroIdNum: number, repeatTimes = 0): string {
  const name = macroIdNum >= 1 && macroIdNum <= 8 ? `宏 ${macroIdNum}` : `宏 ${macroIdNum}`
  if (type === 5) return `${name}（释放停止）`
  if (type === 6) return `${name}（按下停止）`
  if (type === 7) return `${name}（释放立即停止）`
  if (type === 4) return repeatTimes > 1 ? `${name} × ${repeatTimes} 次` : `${name}`
  return name
}

export function describeBinding(type: number, code: number, param1 = 0, param2 = 0): string {
  const exact = MOUSE_ACTION_CATALOG.find(
    (a) => a.type === type && a.code === code && a.param1 === param1 && a.param2 === param2,
  )
  if (exact) return exact.label
  if (isMacroTupleType(type)) {
    const macroId = ((param1 & 0xff) << 8) | (code & 0xff)
    if (macroId >= 1 && macroId <= 8) return describeMacroTuple(type, macroId, type === 4 ? param2 : 0)
  }
  // Keyboard key with modifier bits set (custom combo or hardware readback).
  if (type === 2) {
    const base = labelForHidUsage(code)
    if (param1 !== 0 && base) {
      const mods = MODIFIER_BIT_LABELS.filter((m) => (param1 & m.bit) !== 0).map((m) => m.label)
      if (mods.length) return `${mods.join(' + ')} + ${keyActionLabel(code, base)}`
    }
    if (base) return keyActionLabel(code, base)
  }
  if (type === 13) {
    const usage = (code & 0xff) | ((param1 & 0xff) << 8)
    const media = VERIFIED_MEDIA_SPECS.find((m) => m.usage === usage)
    if (media) return media.label
    return `媒体键 (0x${usage.toString(16).padStart(4, '0')})`
  }
  if (type === 12) {
    if (code === 0x81) return '电源'
    if (code === 0x82) return '休眠'
    if (code === 0x83) return '唤醒'
    return `系统功能 (0x${code.toString(16)})`
  }
  if (type === 1) return `鼠标功能 (${code})`
  if (type === 9) return `DPI 功能 (${code})`
  return `自定义 (${type}, ${code}${param1 ? `, ${param1}` : ''})`
}

/** Map DOM KeyboardEvent.code directly to USB HID keyboard usage (page 0x07). */
export function hidUsageFromDomCode(domCode: string): number | null {
  if (/^Key[A-Z]$/.test(domCode)) return 0x04 + domCode.charCodeAt(3) - 'A'.charCodeAt(0)
  if (/^Digit[0-9]$/.test(domCode)) {
    const d = Number(domCode.slice(5))
    return d === 0 ? 0x27 : 0x1d + d
  }
  if (/^F([1-9]|1[0-2])$/.test(domCode)) return 0x3a + Number(domCode.slice(1)) - 1
  if (/^Numpad[0-9]$/.test(domCode)) {
    const n = Number(domCode.slice(6))
    return n === 0 ? 0x62 : 0x58 + n
  }
  const map: Record<string, number> = {
    Escape: 0x29, Tab: 0x2b, Space: 0x2c, Enter: 0x28, NumpadEnter: 0x58,
    Backspace: 0x2a, CapsLock: 0x39, Minus: 0x2d, Equal: 0x2e,
    BracketLeft: 0x2f, BracketRight: 0x30, Backslash: 0x31, Semicolon: 0x33,
    Quote: 0x34, Backquote: 0x35, Comma: 0x36, Period: 0x37, Slash: 0x38,
    PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48, Insert: 0x49,
    Home: 0x4a, PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e,
    ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
    NumLock: 0x53, NumpadDivide: 0x54, NumpadMultiply: 0x55, NumpadSubtract: 0x56,
    NumpadAdd: 0x57, NumpadDecimal: 0x63,
    ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3,
    ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7,
  }
  return map[domCode] ?? null
}

export function isDomModifierCode(domCode: string): boolean {
  return domCode === 'ControlLeft' || domCode === 'ControlRight' ||
    domCode === 'ShiftLeft' || domCode === 'ShiftRight' ||
    domCode === 'AltLeft' || domCode === 'AltRight' ||
    domCode === 'MetaLeft' || domCode === 'MetaRight'
}

export function defaultActionForSlot(buttonId: number): MouseActionOption {
  const found =
    buttonId === 11
      ? dpiActions[2]
      : mouseActions.find((a) => a.code === buttonId) ?? mouseActions[0]
  return found
}

/** Search filter supporting Chinese/English keywords and partial label matches. */
export function mouseActionMatchesQuery(option: MouseActionOption, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return option.label.toLowerCase().includes(q) || Boolean(option.keywords && option.keywords.toLowerCase().includes(q))
}

/** Verify a button tuple before writing group 0x04 (rejects unverified kinds 0, 3, 8, 10, 11 etc.). */
export function validateHardwareButtonTuple(input: {
  buttonId: number
  type: number
  code: number
  param1?: number
  param2?: number
}): string | null {
  const { buttonId, type, code } = input
  const param1 = input.param1 ?? 0
  const param2 = input.param2 ?? 0
  if (!buttonId || buttonId < 1 || buttonId > 32) return `不支持的按键槽位 ${buttonId}`
  if (type === 1) {
    if (code >= 1 && code <= 6) return null
    return `未验证的鼠标按键编码 code=${code}`
  }
  if (type === 2) {
    if (labelForHidUsage(code) === null) return `未识别的 HID 键盘键码 0x${code.toString(16)}`
    if (param1 < 0 || param1 > 0xff) return '修饰键掩码超出范围'
    return null
  }
  if (type === 9) {
    if (code === 1 || code === 2 || code === 3) return null
    return `未验证的 DPI 功能编码 ${code}`
  }
  if (type === 13) {
    const usage = (code & 0xff) | ((param1 & 0xff) << 8)
    if (!VERIFIED_MEDIA_USAGE_SET.has(usage)) return `未验证的媒体 consumer 编码 0x${usage.toString(16)}`
    return null
  }
  if (type === 12) {
    if (code === 0x81 || code === 0x82 || code === 0x83) return null
    return `未验证的系统键编码 0x${code.toString(16)}`
  }
  if (isMacroTupleType(type)) {
    const macroId = ((param1 & 0xff) << 8) | (code & 0xff)
    if (macroId < 1 || macroId > 8) return `宏槽位编号需在 1..8 之间：${macroId}`
    if (type === 4 && (param2 < 1 || param2 > 255)) return '按次播放次数需在 1..255 之间'
    return null
  }
  return `不支持写入鼠标的按键类型 type=${type}（未通过协议验证）`
}
