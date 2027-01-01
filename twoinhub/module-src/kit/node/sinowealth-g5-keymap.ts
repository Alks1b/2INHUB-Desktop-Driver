/**
 * SinoWealth G5 (IC2481) keymap / macro codec — port of the KS99 旧版 plugin
 * keymap codec behavior with model-driven default tables so the same code
 * serves Redragon KS99 and the 4 Lingbao G5 modules (K98 / MK75 / K87 / K75).
 *
 * Slots are 键位配置 LED indices (0..125). Each layer is 512 bytes = 128 u32
 * cells (slot*4 big-endian code) + trailer 5A A5 at bytes 510..511.
 */

export type Json = Record<string, unknown>

/** Device KS99 [FN1] factory layer (module-src/kit/node/data/keymap-ks99-default.json, layer 1). */
export const KS99_FN1_TABLE_HEX =
  '0700000400000000000000000700001200000000000000000200007007000005000000000000000000000000070000010200006f07000006000000000000000000000000000000000004002b07000007000000000000000000000000000000000008000b07000008000000000000000000000000000000000008000700000000000000000700000a0000000000000000020002210000000000000000000000000000000000000000020000b60000000000000000000000000000000000000000020000cd0000000000000000000000000000000000000000020000b50000000000000000000000000000000000000000020000e2000000000000004a000000460000000000000000020000ea000000000000004d000000480000000000000000020000e900000000000000470000000000000000000000000700001108070000000000000000000000000000080402000000000000000000000000000000000008030100080302000800000000000000000000000000000000000000080401000802000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000700001400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5'

/** Fixed slot count of the G5 keymap plane: 126 LEDs + 2 trailer bytes = 508 used + 4 spare. */
export const KEYMAP_LAYER_LENGTH = 512
export const KEYMAP_SLOT_COUNT = 126

export interface G5KeyLike {
  code: string
  label: string
  x: number
  y: number
  w: number
  h: number
  ledIndex?: number
  hidUsage?: number
  layer?: string
}

export interface KeymapMapping {
  /** 0..3 layer -> raw 512-byte factory table. */
  defaultTable(layer: number): Uint8Array
  getDefaultSlotCode(layer: number, slot: number): number
  findSlot(usage: number): number
  findModifierSlot(bits: number): number
}

const usageNames: Record<number, string> = {}
const usageMap: Record<string, number> = {
  Esc: 0x29, Tab: 0x2b, CapsLk: 0x39, CapsLock: 0x39, Space: 0x2c,
  Backspace: 0x2a, Back: 0x2a, Enter: 0x28, Insert: 0x49, Ins: 0x49,
  Delete: 0x4c, Del: 0x4c, Home: 0x4a, End: 0x4d, PgUp: 0x4b, PgDn: 0x4e,
  Print: 0x46, Pause: 0x48, ScrollLk: 0x47, ScrLk: 0x47, App: 0x65, FN2: 0xfb,
  Left: 0x50, Right: 0x4f, Up: 0x52, Down: 0x51,
  '`': 0x35, '-': 0x2d, '=': 0x2e, '[': 0x2f, ']': 0x30, '\\': 0x31, ';': 0x33,
  "'": 0x34, ',': 0x36, '.': 0x37, '/': 0x38,
  NumLk: 0x53, NumLock: 0x53, 'Num /': 0x54, 'Num/': 0x54, 'Num *': 0x55, 'Num*': 0x55,
  'Num -': 0x56, 'Num-': 0x56, 'Num +': 0x57, 'Num+': 0x57, 'Num .': 0x63, 'Num.': 0x63,
  'Num Enter': 0x58, F1: 0x3a, F2: 0x3b, F3: 0x3c, F4: 0x3d, F5: 0x3e, F6: 0x3f, F7: 0x40,
  F8: 0x41, F9: 0x42, F10: 0x43, F11: 0x44, F12: 0x45,
  Num0: 0x62, Num1: 0x59, Num2: 0x5a, Num3: 0x5b, Num4: 0x5c, Num5: 0x5d, Num6: 0x5e,
  Num7: 0x5f, Num8: 0x60, Num9: 0x61,
  '1': 0x1e, '2': 0x1f, '3': 0x20, '4': 0x21, '5': 0x22, '6': 0x23, '7': 0x24, '8': 0x25,
  '9': 0x26, '0': 0x27,
}
for (let i = 0; i < 26; i++) {
  usageMap[String.fromCharCode(65 + i)] = 0x04 + i
  usageNames[0x04 + i] = String.fromCharCode(65 + i)
}

const modifierBits: Record<string, number> = {
  LCtrl: 0x01, Ctrl: 0x01, 左Ctrl: 0x01,
  LShift: 0x02, Shift: 0x02, 左Shift: 0x02,
  LAlt: 0x04, Alt: 0x04, 左Alt: 0x04,
  LWin: 0x08, Win: 0x08, 左Win: 0x08,
  RCtrl: 0x10, 右Ctrl: 0x10, RShift: 0x20, 右Shift: 0x20,
  RAlt: 0x40, 右Alt: 0x40, RWin: 0x80, 右Win: 0x80,
}
const modifierNames: Record<number, string> = {
  0x01: 'LCtrl', 0x02: 'LShift', 0x04: 'LAlt', 0x08: 'LWin',
  0x10: 'RCtrl', 0x20: 'RShift', 0x40: 'RAlt', 0x80: 'RWin',
}
const modifierUsages: Record<string, number> = {
  LCtrl: 0xe0, Ctrl: 0xe0, 左Ctrl: 0xe0,
  LShift: 0xe1, Shift: 0xe1, 左Shift: 0xe1,
  LAlt: 0xe2, Alt: 0xe2, 左Alt: 0xe2,
  LWin: 0xe3, Win: 0xe3, 左Win: 0xe3,
  RCtrl: 0xe4, 右Ctrl: 0xe4, RShift: 0xe5, 右Shift: 0xe5,
  RAlt: 0xe6, 右Alt: 0xe6, RWin: 0xe7, 右Win: 0xe7,
}

// --- usage names (identical mapping to the legacy KeymapCodes static ctor) ---
usageNames[0x29] = 'Esc'; usageNames[0x2b] = 'Tab'; usageNames[0x39] = 'CapsLock'
usageNames[0x2c] = 'Space'; usageNames[0x2a] = 'Backspace'; usageNames[0x28] = 'Enter'
usageNames[0x49] = 'Insert'; usageNames[0x4c] = 'Delete'; usageNames[0x4a] = 'Home'
usageNames[0x4d] = 'End'; usageNames[0x4b] = 'PgUp'; usageNames[0x4e] = 'PgDn'
usageNames[0x46] = 'Print'; usageNames[0x48] = 'Pause'; usageNames[0x47] = 'ScrollLk'
usageNames[0x65] = 'App'; usageNames[0xfb] = 'FN2'; usageNames[0x53] = 'NumLock'
usageNames[0x50] = 'Left'; usageNames[0x4f] = 'Right'; usageNames[0x52] = 'Up'; usageNames[0x51] = 'Down'
usageNames[0x35] = '`'; usageNames[0x2d] = '-'; usageNames[0x2e] = '='; usageNames[0x2f] = '['
usageNames[0x30] = ']'; usageNames[0x31] = '\\'; usageNames[0x33] = ';'; usageNames[0x34] = "'"
usageNames[0x36] = ','; usageNames[0x37] = '.'; usageNames[0x38] = '/'
for (let i = 0; i < 26; i++) usageNames[0x04 + i] = String.fromCharCode(65 + i)
for (let i = 0; i < 9; i++) usageNames[0x1e + i] = String(i + 1)
usageNames[0x27] = '0'
for (let i = 0; i < 12; i++) usageNames[0x3a + i] = `F${i + 1}`
for (let i = 1; i <= 9; i++) usageNames[0x58 + i] = `Num${i}`
usageNames[0x62] = 'Num0'; usageNames[0x54] = 'Num /'; usageNames[0x55] = 'Num*'
usageNames[0x56] = 'Num-'; usageNames[0x57] = 'Num+'; usageNames[0x63] = 'Num .'
usageNames[0x58] = 'Num Enter'

/** HID usage -> canonical key name ("" when unknown). */
export function tryUsageName(usage: number): string | null {
  return usageNames[usage] ?? null
}

/** Assignable target names -> raw firmware slot code (KeymapCodes.AssignCodes). */
export const assignCodes: Record<string, number> = {
  播放: 0x020000cd, '播放/暂停': 0x020000cd, 上一曲: 0x020000b6, 下一曲: 0x020000b5,
  '音量+': 0x020000e9, '音量-': 0x020000ea, 静音: 0x020000e2,
  邮件: 0x0200018a, 主页: 0x02000223, 收藏夹: 0x0200022a, 返回: 0x02000224, 搜索: 0x02000221,
  停止: 0x020000b7, 计算器: 0x02000192, 我的电脑: 0x02000194, 播放器: 0x02000183,
  '屏幕亮度+': 0x0200006f, '屏幕亮度-': 0x02000070,
  'Ctrl+C': 0x00010006, 'Ctrl+V': 0x00010019, 'Ctrl+X': 0x0001001b, 'Ctrl+Z': 0x0001001d,
  'Ctrl+A': 0x00010004, 'Ctrl+S': 0x00010016, 'Ctrl+Shift+Esc': 0x00030029,
  'Shift+Tab': 0x0002002b, 'Alt+Tab': 0x0004002b, 'Alt+F4': 0x00043d00,
  'Win+D': 0x00080007, 'Win+L': 0x0008000f, 资源管理器: 0x00080008,
  鼠标左键: 0x05010000, 鼠标右键: 0x05020000, 鼠标中键: 0x05040000, 无功能: 0x00000000,
  关闭窗口: 0x00043d00, 任务管理器: 0x00030029, 锁定计算机: 0x0008000f, 显示桌面: 0x00080007,
  撤销: 0x0001001d, 保存: 0x00010016, 放大视图: 0x0001002e, 缩小视图: 0x0001002d, 运行命令: 0x00080015,
  '锁 Win 键': 0x07000001, 锁键盘: 0x07000002, 复位键盘: 0x07000004, 应用程序: 0x07000016,
  麦克风: 0x0008000b, 开关键盘小屏幕: 0x0700001c, 切换窗口: 0x07000024,
  切换旋钮功能: 0x0700001a, '旋钮按键（菜单确认/静音）': 0x0700000d, 恢复默认设置: 0x08ff0000,
  切换主灯光模式: 0x08000000, 切换侧灯模式: 0x08000002, 切换主灯光颜色: 0x08020000,
  切换侧灯颜色: 0x08020002, 切换主灯光亮度: 0x08030001, 切换侧灯亮度: 0x08030002,
  '主灯光亮度+': 0x08030100, '主灯光亮度-': 0x08030200, 切换灯条速度: 0x08040001,
  切换侧灯速度: 0x08040002, '主灯光速度+': 0x08040100, '主灯光速度-': 0x08040200,
  灯光DIY: 0x08070000, '灯光 DIY': 0x08070000,
  '蓝牙通道 1': 0x07000005, '蓝牙通道 2': 0x07000006, '蓝牙通道 3': 0x07000007,
  '2.4G 配对': 0x07000008, 游戏模式: 0x0700000a, 电量指示: 0x07000011, 显示电量: 0x0700000c,
  'Windows 系统模式': 0x07000018, 'Android 系统模式': 0x07000019, 'macOS 系统模式': 0x0700001a,
  'Linux 系统模式': 0x0700001b, '旋钮 / 模式键': 0x0700001d,
}

const legacyAssignAliases: Record<string, string> = {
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

const comboNames: Record<number, string> = {}
const mouseNamesByCode: Record<number, string> = {}
const mediaNamesByCode: Record<number, string> = {}
for (const [name, code] of Object.entries(assignCodes)) {
  const type = (code >>> 24) & 0xff
  if (type === 0x05) mouseNamesByCode[code] ??= name
  else if (type === 0x02) mediaNamesByCode[code] ??= name
  else if (type === 0x00 && ((code >>> 16) & 0xff) !== 0 && (code & 0xff) !== 0) {
    comboNames[code] ??= name
  }
}
comboNames[0x00043d00] ??= 'Alt+F4'

export interface DecodedSlot {
  slot: number
  code: number
  keyLabel: string
  category: string
  target: string
  label: string
  changed: boolean
  playMode?: number
  count?: number
}

export function tryUsage(label: string | null | undefined): number | null {
  if (!label) return null
  return usageMap[label.trim()] ?? null
}

export function tryModifierBits(label: string | null | undefined): number | null {
  if (!label) return null
  return modifierBits[label.trim()] ?? null
}

export function tryAssignCode(target: string | null | undefined): number | null {
  if (!target) return null
  if (target in assignCodes) return assignCodes[target]
  const canonical = legacyAssignAliases[target]
  return canonical && canonical in assignCodes ? assignCodes[canonical] : null
}

export function tryMacroSlot(target: string | null | undefined): number | null {
  if (!target || target.length < 2 || target[0] !== 'M') return null
  const n = Number.parseInt(target.slice(1), 10)
  return Number.isInteger(n) && n >= 1 && n <= 15 ? n : null
}

export function tryMouseUsage(key: string | null | undefined): number | null {
  switch ((key ?? '').trim()) {
    case '鼠标左键': case '左键': return 0x01
    case '鼠标右键': case '右键': return 0x02
    case '鼠标中键': case '中键': return 0x03
    case '后退': return 0x04
    case '前进': return 0x05
    default: return null
  }
}

/** Macro step key name -> HID usage (modifiers map to 0xE0..0xE7). */
export function tryMacroUsage(key: string | null | undefined): number | null {
  if (!key || !key.trim()) return null
  let k = key.trim()
  const mod = modifierUsages[k]
  if (mod !== undefined) return mod
  const direct = tryUsage(k)
  if (direct !== null) return direct
  if (/^D\d$/i.test(k)) k = k.slice(1)
  if (/^NumPad/i.test(k) && k.length > 6) {
    const tail = k.slice(6)
    k = /^[0-9]$/.test(tail)
      ? `Num${tail}`
      : ({ Add: 'Num +', Subtract: 'Num -', Multiply: 'Num *', Divide: 'Num /', Decimal: 'Num .' } as Record<string, string>)[tail] ?? k
  }
  return tryUsage(k)
}

function str(obj: Json, name: string): string | null {
  const v = obj[name]
  return typeof v === 'string' ? v : null
}
function int(obj: Json, name: string, fallback: number): number {
  const v = obj[name]
  return typeof v === 'number' && Number.isInteger(v) ? v : fallback
}
function bool(obj: Json, name: string, fallback: boolean): boolean {
  const v = obj[name]
  return typeof v === 'boolean' ? v : fallback
}

export interface MacroStep {
  usage: number
  down: boolean
  delayMs: number
  mouse: boolean
}

export interface MacroTableEntry {
  name: string
  steps: MacroStep[]
}

/** Build the fixed 16-entry macro table [IDLE, M1..M15] from JS macro slots. */
export function buildMacroTable(macros: unknown): MacroTableEntry[] {
  const table: MacroTableEntry[] = [{ name: 'IDLE', steps: [] }]
  const items = Array.isArray(macros) ? macros.slice(0, 15) : []
  for (let i = 0; i < 15; i++) {
    let id = `M${i + 1}`
    const steps: MacroStep[] = []
    const item = i < items.length ? asObject(items[i]) : null
    if (item) {
      // 设备实测（2026-12-25）：写进宏表的 name 是用户自定义宏名（如 AAD）；未设名时用槽位 id。
      const custom = str(item, 'name')
      const name = custom && custom.trim() ? custom : str(item, 'id')
      if (name && name.trim()) id = name
      const entries = Array.isArray(item.entries) ? item.entries : []
      if (entries.length > 0) {
        let ok = true
        const collected: MacroStep[] = []
        for (const rawEntry of entries) {
          const e = asObject(rawEntry)
          if (!e) continue
          const key = str(e, 'key')
          const isMouse = bool(e, 'isMouse', false)
          const isDown = bool(e, 'isDown', true)
          const delay = Math.max(0, Math.min(60000, int(e, 'delayMs', 0)))
          if (isMouse) {
            const usage = tryMouseUsage(key)
            if (usage === null) { ok = false; break }
            collected.push({ usage, down: isDown, delayMs: delay, mouse: true })
            continue
          }
          const usage = tryMacroUsage(key)
          if (usage === null) { ok = false; break }
          collected.push({ usage, down: isDown, delayMs: delay, mouse: false })
        }
        if (ok && collected.some((x) => x.down)) steps.push(...collected)
        // legacy BuildMacroTable closes a dangling key-down with an implicit key-up.
        if (steps.length > 0 && steps[steps.length - 1].down) {
          const last = steps[steps.length - 1]
          steps.push({ usage: last.usage, down: false, delayMs: 0, mouse: last.mouse })
        }
      }
    }
    table.push({ name: id, steps })
  }
  return table
}

/** M1..M15 中非空宏的 0-based 紧凑下标（设备 0x05 只写非空宏）。 */
export function compactMacroIndex(nonEmptyMacros: Set<number>, macroSlot: number): number {
  let index = 0
  for (let s = 1; s < macroSlot; s++) if (nonEmptyMacros.has(s)) index++
  return index
}

/** Bindings array -> slot -> code map (same rules as KeymapCodes.BuildSlotCodes). */
export function buildSlotCodes(
  bindings: unknown,
  mapping: KeymapMapping,
  skipped: string[],
  nonEmptyMacros?: Set<number>,
  emptyMacroSkipped?: string[],
): Map<number, number> {
  const slotMap = new Map<number, number>()
  if (!Array.isArray(bindings)) return slotMap
  for (const rawItem of bindings) {
    const item = asObject(rawItem)
    if (!item) continue
    const keyLabel = str(item, 'keyLabel')
    const target = str(item, 'target')
    if (!keyLabel || !keyLabel.trim() || !target || !target.trim()) continue
    let slot: number
    const usage = tryUsage(keyLabel)
    if (usage !== null) {
      slot = mapping.findSlot(usage)
    } else {
      const bits = tryModifierBits(keyLabel)
      if (bits === null) { skipped.push(keyLabel); continue }
      slot = mapping.findModifierSlot(bits)
    }
    if (slot < 0) { skipped.push(keyLabel); continue }

    let code: number
    if (target === 'FN') code = 0x0d000000
    else if (target === 'FN2') code = 0x0d010000
    else {
      const macroSlot = tryMacroSlot(target)
      if (macroSlot !== null) {
        if (nonEmptyMacros && !nonEmptyMacros.has(macroSlot)) {
          emptyMacroSkipped?.push(keyLabel)
          continue
        }
        let playMode = int(item, 'playMode', 1)
        if (playMode !== 1 && playMode !== 2 && playMode !== 4) playMode = 1
        const count = Math.max(1, Math.min(255, int(item, 'count', 1)))
        // 设备实测（2026-12-25）：宏表只写非空宏，键位里 b3 是紧凑列表的 0-based 下标。
        const index = nonEmptyMacros ? compactMacroIndex(nonEmptyMacros, macroSlot) : macroSlot - 1
        code = ((0x03 << 24) | ((playMode & 0xff) << 16) | (count << 8) | (index & 0xff)) >>> 0
      } else {
        const special = tryAssignCode(target)
        if (special !== null) code = special >>> 0
        else {
          const targetBits = tryModifierBits(target)
          if (targetBits !== null) code = (targetBits << 16) >>> 0
          else {
            const toUsage = tryUsage(target)
            if (toUsage !== null) code = toUsage
            else { skipped.push(`${keyLabel}→${target}`); continue }
          }
        }
      }
    }
    slotMap.set(slot, code)
  }
  return slotMap
}

export function buildResetSlots(
  resetKeys: unknown,
  layer: number,
  mapping: KeymapMapping,
): Map<number, number> {
  const slots = new Map<number, number>()
  if (!Array.isArray(resetKeys)) return slots
  for (const item of resetKeys) {
    if (typeof item !== 'string' || !item.trim()) continue
    const keyLabel = item
    let slot: number
    const usage = tryUsage(keyLabel)
    if (usage !== null) slot = mapping.findSlot(usage)
    else {
      const bits = tryModifierBits(keyLabel)
      if (bits === null) continue
      slot = mapping.findModifierSlot(bits)
    }
    if (slot < 0) continue
    slots.set(slot, mapping.getDefaultSlotCode(layer, slot))
  }
  return slots
}

function decodeCode(code: number): {
  category: string; target: string; label: string; playMode?: number; count?: number
} {
  const type = (code >>> 24) & 0xff
  const b1 = (code >>> 16) & 0xff
  const b2 = (code >>> 8) & 0xff
  const b3 = code & 0xff
  switch (type) {
    case 0x00:
      if (b1 === 0) {
        const name = usageNames[b3] ?? `Usage 0x${b3.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'keyboard', target: name, label: name }
      }
      if (code === 0x0008000b) return { category: 'media', target: '麦克风', label: '麦克风' }
      if (b2 === 0 && b3 === 0) {
        const name = modifierNames[b1] ?? `Mod 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'keyboard', target: name, label: name }
      }
      if (comboNames[code]) return { category: 'combo', target: comboNames[code], label: comboNames[code] }
      {
        const parts: string[] = []
        for (const [bit, name] of Object.entries(modifierNames)) {
          if ((b1 & Number(bit)) !== 0) parts.push(name)
        }
        parts.push(usageNames[b3] ?? `0x${b3.toString(16).toUpperCase().padStart(2, '0')}`)
        const text = parts.join('+')
        return { category: 'combo', target: text, label: text }
      }
    case 0x01: {
      const names: Record<number, string> = {
        1: '关闭窗口', 2: '锁定计算机', 3: '运行命令', 4: '显示桌面', 5: '放大视图',
        6: '缩小视图', 7: '任务管理器', 8: '撤销', 9: '保存', 11: '锁 Win 键',
        12: '锁键盘', 13: '复位键盘',
      }
      const name = names[b1] ?? `常用命令 #${b1}`
      return { category: 'command', target: name, label: name }
    }
    case 0x02:
      if (code === 0x02000223) return { category: 'media', target: '主页', label: '主页' }
      if (mediaNamesByCode[code]) {
        return { category: 'media', target: mediaNamesByCode[code], label: mediaNamesByCode[code] }
      }
      {
        const text = `多媒体 0x${b2.toString(16).toUpperCase().padStart(2, '0')}${b3.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'media', target: text, label: text }
      }
    case 0x03: {
      const index = b3 + 1
      return { category: 'macro', target: `M${index}`, label: `宏 ${index}`, playMode: b1, count: b2 }
    }
    case 0x05:
      if (mouseNamesByCode[code]) {
        return { category: 'mouse', target: mouseNamesByCode[code], label: mouseNamesByCode[code] }
      }
      if (b1 === 0x05) return { category: 'mouse', target: '鼠标扩展功能', label: '鼠标扩展功能' }
      {
        const text = `鼠标按键 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'mouse', target: text, label: text }
      }
    case 0x07: {
      const names: Record<number, string> = {
        0x07000001: '锁 Win 键', 0x07000002: '锁键盘', 0x07000004: '复位键盘',
        0x07000005: '蓝牙通道 1', 0x07000006: '蓝牙通道 2', 0x07000007: '蓝牙通道 3',
        0x07000008: '2.4G 配对', 0x0700000a: '游戏模式', 0x0700000c: '显示电量',
        0x07000011: '电量指示', 0x07000018: 'Windows 系统模式', 0x07000019: 'Android 系统模式',
        0x0700001a: 'macOS 系统模式', 0x0700001b: 'Linux 系统模式', 0x0700001d: '旋钮 / 模式键',
        0x07000016: '应用程序', 0x0700000d: '旋钮按键（菜单确认/静音）', 0x0700001c: '开关键盘小屏幕',
        0x07000024: '切换窗口',
      }
      const name = names[code]
      if (name) return { category: 'command', target: name, label: name }
      {
        const text = `内置功能 0x${b3.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'command', target: text, label: text }
      }
    }
    case 0x08: {
      const names: Record<number, string> = {
        0x08ff0000: '恢复默认设置', 0x08000000: '切换主灯光模式', 0x08000001: '切换主灯光模式',
        0x08000002: '切换侧灯模式', 0x08020000: '切换主灯光颜色', 0x08020001: '切换主灯光颜色',
        0x08020002: '切换侧灯颜色', 0x08030001: '切换主灯光亮度', 0x08030002: '切换侧灯亮度',
        0x08030100: '主灯光亮度+', 0x08030200: '主灯光亮度-', 0x08040001: '切换灯条速度',
        0x08040002: '切换侧灯速度', 0x08040100: '主灯光速度+', 0x08040200: '主灯光速度-',
        0x08070000: '灯光 DIY',
      }
      const name = names[code]
      if (name) return { category: 'command', target: name, label: name }
      {
        const text = `FN 功能 ${b1.toString(16).toUpperCase().padStart(2, '0')} ${b2.toString(16).toUpperCase().padStart(2, '0')} ${b3.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'command', target: text, label: text }
      }
    }
    case 0x0d:
      return b1 === 0x01
        ? { category: 'keyboard', target: 'FN2', label: 'FN2' }
        : { category: 'keyboard', target: 'FN', label: 'FN' }
    default: {
      const text = `未识别 0x${code.toString(16).toUpperCase().padStart(8, '0')}`
      return { category: 'keyboard', target: text, label: text }
    }
  }
}

function isSelfBinding(keyLabel: string, category: string, target: string): boolean {
  return category === 'keyboard' && keyLabel.trim() !== '' &&
    keyLabel.trim().toLowerCase() === target.trim().toLowerCase()
}

function normalizeLabel(label: string): string {
  return label.toLowerCase().replace(/\s+/g, '')
}

/**
 * Model-driven default keymap:
 *  - layer 0 (default) is generated from `keys[]` (hinUsage -> HID usage, modifiers
 *    -> 00 mm 00 00, FN -> 0x0D000000), extra keys without hidUsage default to 0.
 *  - layer 1 (FN1) uses `meta.fn1TableHex` when supplied, otherwise the device
 *    KS99 factory FN1 table (same IC2481 G5 family).
 *  - layers 2/3 are empty (zeroed) factory tables like KS99.
 * Slots are 键位配置 LED indices; the model `keys[].ledIndex` is authoritative.
 */
export function createKeymapMapping(model: {
  keys: G5KeyLike[]
  hiddenKeys?: Array<{ ledIndex?: number; hidUsage?: number; code?: string; label?: string }>
  meta?: { fn1TableHex?: string } | null
}): KeymapMapping {
  const layers: Uint8Array[] = [0, 1, 2, 3].map(() => new Uint8Array(KEYMAP_LAYER_LENGTH))
  layers[0][510] = 0x5a
  layers[0][511] = 0xa5
  layers[2][510] = 0x5a
  layers[2][511] = 0xa5
  layers[3][510] = 0x5a
  layers[3][511] = 0xa5

  const setCode = (table: Uint8Array, slot: number, code: number): void => {
    if (slot < 0 || slot >= KEYMAP_SLOT_COUNT) return
    table[slot * 4] = (code >>> 24) & 0xff
    table[slot * 4 + 1] = (code >>> 16) & 0xff
    table[slot * 4 + 2] = (code >>> 8) & 0xff
    table[slot * 4 + 3] = code & 0xff
  }
  const slotOfUsage = (table: Uint8Array, usage: number): number => {
    // Mirrors SinoWealthProtocol.SlotOfUsage: exact default cell 00 00 00 usage.
    for (let slot = 0; slot < KEYMAP_SLOT_COUNT; slot++) {
      const o = slot * 4
      if (table[o] === 0 && table[o + 1] === 0 && table[o + 2] === 0 && table[o + 3] === usage) return slot
    }
    return -1
  }
  const slotOfModifier = (table: Uint8Array, bits: number): number => {
    for (let slot = 0; slot < KEYMAP_SLOT_COUNT; slot++) {
      const o = slot * 4
      if (table[o] === 0 && table[o + 1] === bits && table[o + 2] === 0 && table[o + 3] === 0) return slot
    }
    return -1
  }

  const keys = Array.isArray(model.keys) ? model.keys : []
  for (const key of keys) {
    const slot = key.ledIndex
    if (typeof slot !== 'number' || slot < 0 || slot >= KEYMAP_SLOT_COUNT) continue
    const usage = typeof key.hidUsage === 'number' ? key.hidUsage : undefined
    let code = 0
    if (usage !== undefined) {
      if (usage >= 0xe0 && usage <= 0xe7) code = (1 << (usage - 0xe0)) << 16
      else if (usage === 0xfb) code = 0x0d000000
      else code = usage
    }
    setCode(layers[0], slot, code)
  }
  // Hidden media/knob keys (e.g. KS99's Mute at LED 108 = 0x07000014) are not part
  // of the visible default layer; the FN1 table still addresses the slot.
  const hidden = Array.isArray(model.hiddenKeys) ? model.hiddenKeys : []
  for (const key of hidden) {
    if (key && typeof key.ledIndex === 'number' && key.ledIndex >= 0 && key.ledIndex < KEYMAP_SLOT_COUNT) {
      // preserve slot for labels; default cell stays 0 (not in factory layer 0)
    }
  }

  const metaHex = typeof model.meta?.fn1TableHex === 'string' ? model.meta.fn1TableHex.trim() : ''
  const fn1Hex = /^[0-9a-fA-F]{1024}$/.test(metaHex) ? metaHex : KS99_FN1_TABLE_HEX
  for (let i = 0; i < KEYMAP_LAYER_LENGTH; i++) {
    layers[1][i] = Number.parseInt(fn1Hex.slice(i * 2, i * 2 + 2), 16)
  }
  layers[1][510] = 0x5a
  layers[1][511] = 0xa5

  // Slot -> key cap label from the model (ledIndex order); fallback to layer-0 decode.
  const labels: Record<number, string> = {}
  for (const key of keys) {
    const slot = key.ledIndex
    if (typeof slot === 'number' && slot >= 0 && slot < KEYMAP_SLOT_COUNT) {
      const label = key.label || key.code
      // KS99 model stores numpad Enter label as "Enter" at slot 112; canonicalize by usage.
      labels[slot] = key.hidUsage === 0x58 ? 'Num Enter' : label
    }
  }
  // Fallback labels for slots without a model key but present in layer 0.
  for (let slot = 0; slot < KEYMAP_SLOT_COUNT; slot++) {
    if (labels[slot]) continue
    const code = ((layers[0][slot * 4] << 24) | (layers[0][slot * 4 + 1] << 16) |
      (layers[0][slot * 4 + 2] << 8) | layers[0][slot * 4 + 3]) >>> 0
    if (code === 0) continue
    const type = (code >>> 24) & 0xff
    const b1 = (code >>> 16) & 0xff
    const b3 = code & 0xff
    if (type === 0x00 && b1 === 0 && usageNames[b3]) labels[slot] = usageNames[b3]
    else if (type === 0x00 && b3 === 0 && modifierNames[b1]) labels[slot] = modifierNames[b1]
    else if (type === 0x0d) labels[slot] = b1 === 0x01 ? 'FN2' : 'FN'
  }
  labels[108] ??= 'Mute'

  const mapping: KeymapMapping = {
    defaultTable(layer: number): Uint8Array {
      const clamped = Math.max(0, Math.min(3, Math.trunc(layer)))
      return new Uint8Array(layers[clamped])
    },
    getDefaultSlotCode(layer: number, slot: number): number {
      const clamped = Math.max(0, Math.min(3, Math.trunc(layer)))
      if (slot < 0 || slot >= KEYMAP_SLOT_COUNT) return 0
      const table = layers[clamped]
      const o = slot * 4
      return ((table[o] << 24) | (table[o + 1] << 16) | (table[o + 2] << 8) | table[o + 3]) >>> 0
    },
    findSlot(usage: number): number {
      return slotOfUsage(layers[0], usage)
    },
    findModifierSlot(bits: number): number {
      return slotOfModifier(layers[0], bits)
    },
  }
  setMappingLabels(mapping, labels)
  return mapping
}

const mappingLabels = new WeakMap<KeymapMapping, Record<number, string>>()
function setMappingLabels(mapping: KeymapMapping, labels: Record<number, string>): void {
  mappingLabels.set(mapping, labels)
}

/** Slot -> key cap name (from the model; `home_key`/`Mute` fallbacks). */
export function slotKeyLabels(mapping: KeymapMapping): Record<number, string> {
  const existing = mappingLabels.get(mapping)
  if (existing) return existing
  const labels: Record<number, string> = { 108: 'home_key' }
  for (let slot = 0; slot < KEYMAP_SLOT_COUNT; slot++) {
    const code = mapping.getDefaultSlotCode(0, slot)
    if (code === 0) continue
    const type = (code >>> 24) & 0xff
    const b1 = (code >>> 16) & 0xff
    const b3 = code & 0xff
    if (type === 0x00 && b1 === 0 && usageNames[b3]) labels[slot] = usageNames[b3]
    else if (type === 0x00 && b3 === 0 && modifierNames[b1]) labels[slot] = modifierNames[b1]
    else if (type === 0x0d) labels[slot] = b1 === 0x01 ? 'FN2' : 'FN'
  }
  return labels
}

/**
 * Decode one 512-byte layer table into non-empty slots (KeymapCodes.DecodeTable):
 * disabled keys (zeroed factory cells) are reported as 无功能; self-mappings and
 * blank factory slots are skipped.
 */
export function decodeTable(
  layer: number,
  table: Uint8Array,
  mapping: KeymapMapping,
): DecodedSlot[] {
  const labels = slotKeyLabels(mapping)
  const result: DecodedSlot[] = []
  if (table.length !== KEYMAP_LAYER_LENGTH) return result
  for (let slot = 0; slot < 127; slot++) {
    const o = slot * 4
    const code = ((table[o] << 24) | (table[o + 1] << 16) | (table[o + 2] << 8) | table[o + 3]) >>> 0
    const keyLabel = labels[slot] ?? `槽${slot}`
    if (code === 0) {
      if (mapping.getDefaultSlotCode(layer, slot) === 0) continue
      result.push({ slot, code: 0, keyLabel, category: 'command', target: '无功能', label: '无功能', changed: true })
      continue
    }
    const decoded = decodeCode(code)
    if (isSelfBinding(keyLabel, decoded.category, decoded.target)) continue
    result.push({
      slot,
      code,
      keyLabel,
      category: decoded.category,
      target: decoded.target,
      label: decoded.label,
      changed: code !== mapping.getDefaultSlotCode(layer, slot),
      ...(decoded.playMode !== undefined ? { playMode: decoded.playMode } : {}),
      ...(decoded.count !== undefined ? { count: decoded.count } : {}),
    })
  }
  return result
}

/** Label canonicalization used by the frontend readback mapping (Num Enter vs Enter). */
export function normalizeLabelForMatch(label: string): string {
  return normalizeLabel(label)
}

export function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null
}
