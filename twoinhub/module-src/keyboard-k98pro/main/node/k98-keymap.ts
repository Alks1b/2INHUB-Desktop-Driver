/**
 * Key / macro code mappings for the 凌豹K98Pro keymap tables.
 * Mirrors the legacy reference keymap codec behavior.
 */

const UsageMap = new Map<string, number>()
const ModifierBits = new Map<string, number>()
const ModifierUsages = new Map<string, number>()
const AssignCodes = new Map<string, number>()
const LegacyAssignAliases = new Map<string, string>()
const UsageNames = new Map<number, string>()
const ModifierNames = new Map<number, string>([
  [0x01, 'LCtrl'],
  [0x02, 'LShift'],
  [0x04, 'LAlt'],
  [0x08, 'LWin'],
  [0x10, 'RCtrl'],
  [0x20, 'RShift'],
  [0x40, 'RAlt'],
  [0x80, 'RWin'],
])
const ComboNames = new Map<number, string>()
const MouseNamesByCode = new Map<number, string>()
const MediaNamesByCode = new Map<number, string>()

function initTables(): void {
  const addUsage = (name: string, usage: number) => UsageMap.set(name.toLowerCase(), usage)
  const addMod = (name: string, bits: number) => ModifierBits.set(name.toLowerCase(), bits)
  const addModUsage = (name: string, usage: number) =>
    ModifierUsages.set(name.toLowerCase(), usage)
  const addAssign = (name: string, code: number) => AssignCodes.set(name, code)

  addUsage('Esc', 0x29)
  addUsage('Tab', 0x2b)
  addUsage('CapsLk', 0x39)
  addUsage('CapsLock', 0x39)
  addUsage('Space', 0x2c)
  addUsage('Backspace', 0x2a)
  addUsage('Back', 0x2a)
  addUsage('Enter', 0x28)
  addUsage('Insert', 0x49)
  addUsage('Ins', 0x49)
  addUsage('Delete', 0x4c)
  addUsage('Del', 0x4c)
  addUsage('Home', 0x4a)
  addUsage('End', 0x4d)
  addUsage('PgUp', 0x4b)
  addUsage('PgDn', 0x4e)
  addUsage('Print', 0x46)
  addUsage('Pause', 0x48)
  addUsage('ScrollLk', 0x47)
  addUsage('ScrLk', 0x47)
  addUsage('App', 0x65)
  addUsage('FN2', 0xfb)
  addUsage('Left', 0x50)
  addUsage('Right', 0x4f)
  addUsage('Up', 0x52)
  addUsage('Down', 0x51)
  addUsage('`', 0x35)
  addUsage('-', 0x2d)
  addUsage('=', 0x2e)
  addUsage('[', 0x2f)
  addUsage(']', 0x30)
  addUsage('\\', 0x31)
  addUsage(';', 0x33)
  addUsage("'", 0x34)
  addUsage(',', 0x36)
  addUsage('.', 0x37)
  addUsage('/', 0x38)
  addUsage('NumLk', 0x53)
  addUsage('NumLock', 0x53)
  addUsage('Num /', 0x54)
  addUsage('Num/', 0x54)
  addUsage('Num *', 0x55)
  addUsage('Num*', 0x55)
  addUsage('Num -', 0x56)
  addUsage('Num-', 0x56)
  addUsage('Num +', 0x57)
  addUsage('Num+', 0x57)
  addUsage('Num .', 0x63)
  addUsage('Num.', 0x63)
  addUsage('Num Enter', 0x58)

  for (const [name, bits] of [
    ['LCtrl', 0x01],
    ['Ctrl', 0x01],
    ['左Ctrl', 0x01],
    ['LShift', 0x02],
    ['Shift', 0x02],
    ['左Shift', 0x02],
    ['LAlt', 0x04],
    ['Alt', 0x04],
    ['左Alt', 0x04],
    ['LWin', 0x08],
    ['Win', 0x08],
    ['左Win', 0x08],
    ['RCtrl', 0x10],
    ['右Ctrl', 0x10],
    ['RShift', 0x20],
    ['右Shift', 0x20],
    ['RAlt', 0x40],
    ['右Alt', 0x40],
    ['RWin', 0x80],
    ['右Win', 0x80],
  ] as Array<[string, number]>) {
    addMod(name, bits)
  }

  for (const [name, usage] of [
    ['LCtrl', 0xe0],
    ['Ctrl', 0xe0],
    ['左Ctrl', 0xe0],
    ['LShift', 0xe1],
    ['Shift', 0xe1],
    ['左Shift', 0xe1],
    ['LAlt', 0xe2],
    ['Alt', 0xe2],
    ['左Alt', 0xe2],
    ['LWin', 0xe3],
    ['Win', 0xe3],
    ['左Win', 0xe3],
    ['RCtrl', 0xe4],
    ['右Ctrl', 0xe4],
    ['RShift', 0xe5],
    ['右Shift', 0xe5],
    ['RAlt', 0xe6],
    ['右Alt', 0xe6],
    ['RWin', 0xe7],
    ['右Win', 0xe7],
  ] as Array<[string, number]>) {
    addModUsage(name, usage)
  }

  for (const [name, code] of [
    ['播放/暂停', 0x020000cd],
    ['上一曲', 0x020000b6],
    ['下一曲', 0x020000b5],
    ['音量+', 0x020000e9],
    ['音量-', 0x020000ea],
    ['静音', 0x020000e2],
    ['邮件', 0x0200018a],
    ['主页', 0x02000223],
    ['停止', 0x020000b7],
    ['计算器', 0x02000192],
    ['我的电脑', 0x02000194],
    ['播放器', 0x02000183],
    ['屏幕亮度+', 0x0200006f],
    ['屏幕亮度-', 0x02000070],
    ['Ctrl+C', 0x00010006],
    ['Ctrl+V', 0x00010019],
    ['Ctrl+X', 0x0001001b],
    ['Ctrl+Z', 0x0001001d],
    ['Ctrl+A', 0x00010004],
    ['Ctrl+S', 0x00010016],
    ['Ctrl+Shift+Esc', 0x00030029],
    ['Shift+Tab', 0x0002002b],
    ['Alt+Tab', 0x0004002b],
    ['Alt+F4', 0x00043d00],
    ['Win+D', 0x00080007],
    ['Win+L', 0x0008000f],
    ['资源管理器', 0x00080008],
    ['鼠标左键', 0x01010100],
    ['鼠标右键', 0x01020100],
    ['鼠标中键', 0x01030100],
    ['后退', 0x01040100],
    ['前进', 0x01050100],
    ['关闭窗口', 0x00043d00],
    ['任务管理器', 0x00030029],
    ['锁定计算机', 0x0008000f],
    ['显示桌面', 0x00080007],
    ['撤销', 0x0001001d],
    ['保存', 0x00010016],
    ['放大视图', 0x0001002e],
    ['缩小视图', 0x0001002d],
    ['运行命令', 0x00080015],
    ['锁 Win 键', 0x07000001],
    ['开关键盘小屏幕', 0x0700001c],
    ['切换窗口', 0x07000024],
    ['切换旋钮功能', 0x0700001a],
    ['旋钮按键（菜单确认/静音）', 0x0700000d],
    ['恢复默认设置', 0x08ff0000],
    ['切换主灯光模式', 0x08000001],
    ['切换侧灯模式', 0x08000002],
    ['切换主灯光颜色', 0x08020001],
    ['切换侧灯颜色', 0x08020002],
    ['切换主灯光亮度', 0x08030001],
    ['切换侧灯亮度', 0x08030002],
    ['主灯光亮度+', 0x08030100],
    ['主灯光亮度-', 0x08030200],
    ['切换灯条速度', 0x08040001],
    ['切换侧灯速度', 0x08040002],
  ] as Array<[string, number]>) {
    addAssign(name, code)
  }

  for (const [alias, canonical] of [
    ['滚轮按键（菜单确认/静音）', '旋钮按键（菜单确认/静音）'],
    ['切换滚轮功能', '切换旋钮功能'],
    ['切换灯光模式', '切换主灯光模式'],
    ['切换灯光颜色', '切换主灯光颜色'],
    ['切换灯光亮度', '切换主灯光亮度'],
    ['背光亮度+', '主灯光亮度+'],
    ['背光亮度-', '主灯光亮度-'],
    ['切换灯条灯效速度', '切换灯条速度'],
    ['转换窗口', '切换窗口'],
    ['亮度+', '屏幕亮度+'],
    ['亮度-', '屏幕亮度-'],
    ['放大', '放大视图'],
    ['缩小', '缩小视图'],
    ['开/关屏幕', '开关键盘小屏幕'],
    ['打开资源管理器', '资源管理器'],
  ] as Array<[string, string]>) {
    LegacyAssignAliases.set(alias, canonical)
  }

  for (let i = 0; i < 26; i++) addUsage(String.fromCharCode(65 + i), 0x04 + i)
  addUsage('1', 0x1e)
  addUsage('2', 0x1f)
  addUsage('3', 0x20)
  addUsage('4', 0x21)
  addUsage('5', 0x22)
  addUsage('6', 0x23)
  addUsage('7', 0x24)
  addUsage('8', 0x25)
  addUsage('9', 0x26)
  addUsage('0', 0x27)
  for (let i = 0; i < 12; i++) addUsage(`F${i + 1}`, 0x3a + i)
  for (let i = 1; i <= 9; i++) addUsage(`Num${i}`, 0x58 + i)
  addUsage('Num0', 0x62)

  UsageNames.set(0x29, 'Esc')
  UsageNames.set(0x2b, 'Tab')
  UsageNames.set(0x39, 'CapsLock')
  UsageNames.set(0x2c, 'Space')
  UsageNames.set(0x2a, 'Backspace')
  UsageNames.set(0x28, 'Enter')
  UsageNames.set(0x49, 'Insert')
  UsageNames.set(0x4c, 'Delete')
  UsageNames.set(0x4a, 'Home')
  UsageNames.set(0x4d, 'End')
  UsageNames.set(0x4b, 'PgUp')
  UsageNames.set(0x4e, 'PgDn')
  UsageNames.set(0x46, 'Print')
  UsageNames.set(0x48, 'Pause')
  UsageNames.set(0x47, 'ScrollLk')
  UsageNames.set(0x65, 'App')
  UsageNames.set(0xfb, 'FN2')
  UsageNames.set(0x53, 'NumLock')
  UsageNames.set(0x50, 'Left')
  UsageNames.set(0x4f, 'Right')
  UsageNames.set(0x52, 'Up')
  UsageNames.set(0x51, 'Down')
  UsageNames.set(0x35, '`')
  UsageNames.set(0x2d, '-')
  UsageNames.set(0x2e, '=')
  UsageNames.set(0x2f, '[')
  UsageNames.set(0x30, ']')
  UsageNames.set(0x31, '\\')
  UsageNames.set(0x33, ';')
  UsageNames.set(0x34, "'")
  UsageNames.set(0x36, ',')
  UsageNames.set(0x37, '.')
  UsageNames.set(0x38, '/')
  for (let i = 0; i < 26; i++) UsageNames.set(0x04 + i, String.fromCharCode(65 + i))
  for (let i = 0; i < 9; i++) UsageNames.set(0x1e + i, String(i + 1))
  UsageNames.set(0x27, '0')
  for (let i = 0; i < 12; i++) UsageNames.set(0x3a + i, `F${i + 1}`)
  for (let i = 1; i <= 9; i++) UsageNames.set(0x58 + i, `Num${i}`)
  UsageNames.set(0x62, 'Num0')
  UsageNames.set(0x54, 'Num /')
  UsageNames.set(0x55, 'Num*')
  UsageNames.set(0x56, 'Num-')
  UsageNames.set(0x57, 'Num+')
  UsageNames.set(0x63, 'Num .')
  UsageNames.set(0x58, 'Num Enter')

  for (const [name, code] of AssignCodes) {
    const type = (code >>> 24) & 0xff
    if (type === 0x01 && !MouseNamesByCode.has(code)) MouseNamesByCode.set(code, name)
    else if (type === 0x02 && !MediaNamesByCode.has(code)) MediaNamesByCode.set(code, name)
    else if (
      type === 0x00 &&
      ((code >>> 16) & 0xff) !== 0 &&
      (code & 0xff) !== 0 &&
      !ComboNames.has(code)
    ) {
      ComboNames.set(code, name)
    }
  }
  if (!ComboNames.has(0x00043d00)) ComboNames.set(0x00043d00, 'Alt+F4')
}

initTables()

export function tryUsage(label: string | null | undefined): number | null {
  if (!label) return null
  return UsageMap.get(label.trim().toLowerCase()) ?? null
}

export function tryModifierBits(label: string | null | undefined): number | null {
  if (!label) return null
  return ModifierBits.get(label.trim().toLowerCase()) ?? null
}

export function tryAssignCode(target: string | null | undefined): number | null {
  if (!target) return null
  const direct = AssignCodes.get(target)
  if (direct !== undefined) return direct
  const canonical = LegacyAssignAliases.get(target)
  return canonical ? (AssignCodes.get(canonical) ?? null) : null
}

export function tryMacroSlot(target: string | null | undefined): number | null {
  if (!target || target.length < 2 || target[0] !== 'M') return null
  const suffix = target.slice(1)
  if (!/^[0-9]+$/.test(suffix)) return null
  const n = Number.parseInt(suffix, 10)
  if (!Number.isInteger(n) || n < 1 || n > 15) return null
  return n
}

export function tryMouseUsage(key: string | null | undefined): number | null {
  switch ((key ?? '').trim()) {
    case '鼠标左键':
    case '左键':
      return 0x01
    case '鼠标右键':
    case '右键':
      return 0x02
    case '鼠标中键':
    case '中键':
      return 0x03
    case '后退':
      return 0x04
    case '前进':
      return 0x05
    default:
      return null
  }
}

export function tryMacroUsage(key: string | null | undefined): number | null {
  if (!key || !key.trim()) return null
  let k = key.trim()
  const mod = ModifierUsages.get(k.toLowerCase())
  if (mod !== undefined) return mod
  const usage = tryUsage(k)
  if (usage !== null) return usage
  if (/^D\d$/i.test(k)) k = k.slice(1)
  if (/^NumPad/i.test(k) && k.length > 6) {
    const tail = k.slice(6)
    k =
      /^[0-9]$/.test(tail)
        ? `Num${tail}`
        : tail === 'Add'
          ? 'Num +'
          : tail === 'Subtract'
            ? 'Num -'
            : tail === 'Multiply'
              ? 'Num *'
              : tail === 'Divide'
                ? 'Num /'
                : tail === 'Decimal'
                  ? 'Num .'
                  : k
  }
  return tryUsage(k)
}

export interface KeyMappingLookup {
  findSlot(usage: number): number
  findModifierSlot(bits: number): number
  getDefaultSlotCode(layer: number, slot: number): number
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

function asObj(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function strField(value: unknown, name: string): string | null {
  const obj = asObj(value)
  if (!obj) return null
  return typeof obj[name] === 'string' ? (obj[name] as string) : null
}

function intField(value: unknown, name: string, fallback: number): number {
  const obj = asObj(value)
  if (!obj) return fallback
  const n = obj[name]
  return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : fallback
}

function boolField(value: unknown, name: string, fallback: boolean): boolean {
  const obj = asObj(value)
  if (!obj) return fallback
  return typeof obj[name] === 'boolean' ? (obj[name] as boolean) : fallback
}

export function buildSlotCodes(
  bindings: unknown,
  mapping: KeyMappingLookup,
  skipped: string[],
  nonEmptyMacros?: Set<number>,
  emptyMacroSkipped?: string[],
): Map<number, number> {
  const slotMap = new Map<number, number>()
  if (!Array.isArray(bindings)) return slotMap

  for (const item of bindings) {
    const keyLabel = strField(item, 'keyLabel')
    const target = strField(item, 'target')
    if (!keyLabel || !keyLabel.trim() || !target || !target.trim()) continue

    let slot = -1
    const fromUsage = tryUsage(keyLabel)
    if (fromUsage !== null) slot = mapping.findSlot(fromUsage)
    else {
      const bits = tryModifierBits(keyLabel)
      if (bits !== null) slot = mapping.findModifierSlot(bits)
      else {
        skipped.push(keyLabel)
        continue
      }
    }
    if (slot < 0) {
      skipped.push(keyLabel)
      continue
    }

    let code: number | null = null
    if (target === 'FN') code = 0x0d000000
    else if (target === 'FN2') code = 0x0d010000
    else {
      const macroSlot = tryMacroSlot(target)
      if (macroSlot !== null) {
        if (nonEmptyMacros && !nonEmptyMacros.has(macroSlot)) {
          emptyMacroSkipped?.push(keyLabel)
          continue
        }
        let playMode = intField(item, 'playMode', 1)
        if (playMode !== 1 && playMode !== 2 && playMode !== 4) playMode = 1
        const count = Math.max(1, Math.min(255, intField(item, 'count', 1)))
        code = (0x03 << 24) | ((playMode & 0xff) << 16) | (count << 8) | (macroSlot & 0xff)
      } else {
        const special = tryAssignCode(target)
        if (special !== null) code = special
        else {
          const targetBits = tryModifierBits(target)
          if (targetBits !== null) code = targetBits << 16
          else {
            const toUsage = tryUsage(target)
            if (toUsage !== null) code = toUsage
            else {
              skipped.push(`${keyLabel}→${target}`)
              continue
            }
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
  mapping: KeyMappingLookup,
): Map<number, number> {
  const slots = new Map<number, number>()
  if (!Array.isArray(resetKeys)) return slots
  for (const item of resetKeys) {
    if (typeof item !== 'string' || !item.trim()) continue
    let slot = -1
    const usage = tryUsage(item)
    if (usage !== null) slot = mapping.findSlot(usage)
    else {
      const bits = tryModifierBits(item)
      if (bits !== null) slot = mapping.findModifierSlot(bits)
    }
    if (slot < 0) continue
    slots.set(slot, mapping.getDefaultSlotCode(layer, slot))
  }
  return slots
}

export function buildMacroTable(macros: unknown): MacroTableEntry[] {
  const table: MacroTableEntry[] = [{ name: 'IDLE', steps: [] }]
  const slots = Array.isArray(macros) ? macros.slice(0, 15) : []
  for (let i = 0; i < 15; i++) {
    let id = `M${i + 1}`
    let steps: MacroStep[] = []
    if (i < slots.length) {
      const item = slots[i]
      const name = strField(item, 'id')
      if (name && name.trim()) id = name
      const entries =
        asObj(item) && Array.isArray((item as Record<string, unknown>).entries)
          ? ((item as Record<string, unknown>).entries as unknown[])
          : []
      if (entries.length > 0) {
        let ok = true
        for (const e of entries) {
          const key = strField(e, 'key')
          const isMouse = boolField(e, 'isMouse', false)
          const isDown = boolField(e, 'isDown', true)
          const delay = Math.max(0, Math.min(60000, intField(e, 'delayMs', 0)))
          if (isMouse) {
            const mu = tryMouseUsage(key)
            if (mu === null) {
              ok = false
              break
            }
            steps.push({ usage: mu, down: isDown, delayMs: delay, mouse: true })
            continue
          }
          const usage = tryMacroUsage(key)
          if (usage === null) {
            ok = false
            break
          }
          steps.push({ usage, down: isDown, delayMs: delay, mouse: false })
        }
        if (!ok || !steps.some((x) => x.down)) steps = []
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

let slotKeyLabels: Map<number, string> | null = null

function getSlotKeyLabels(mapping: { getDefaultSlotCode(layer: number, slot: number): number }): Map<number, string> {
  if (slotKeyLabels) return slotKeyLabels
  const labels = new Map<number, string>()
  for (let slot = 0; slot < 127; slot++) {
    if (slot === 108) {
      labels.set(slot, 'home_key')
      continue
    }
    const code = mapping.getDefaultSlotCode(0, slot)
    if (code === 0) continue
    const type = (code >>> 24) & 0xff
    const b1 = (code >>> 16) & 0xff
    const b3 = code & 0xff
    if (type === 0x00 && b1 === 0 && UsageNames.has(b3)) {
      labels.set(slot, UsageNames.get(b3)!)
    } else if (type === 0x00 && b3 === 0 && ModifierNames.has(b1)) {
      labels.set(slot, ModifierNames.get(b1)!)
    } else if (type === 0x0d) {
      labels.set(slot, b1 === 0x01 ? 'FN2' : 'FN')
    }
  }
  slotKeyLabels = labels
  return labels
}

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

function decodeCode(code: number): {
  category: string
  target: string
  label: string
  playMode?: number
  count?: number
} {
  const type = (code >>> 24) & 0xff
  const b1 = (code >>> 16) & 0xff
  const b2 = (code >>> 8) & 0xff
  const b3 = code & 0xff
  switch (type) {
    case 0x00:
      if (b1 === 0) {
        const name = UsageNames.get(b3) ?? `Usage 0x${b3.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'keyboard', target: name, label: name }
      }
      if (b2 === 0 && b3 === 0) {
        const name =
          ModifierNames.get(b1) ?? `Mod 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'keyboard', target: name, label: name }
      }
      if (ComboNames.has(code)) {
        const combo = ComboNames.get(code)!
        return { category: 'combo', target: combo, label: combo }
      }
      {
        const parts: string[] = []
        for (const [bit, name] of ModifierNames) if ((b1 & bit) !== 0) parts.push(name)
        parts.push(
          UsageNames.get(b3) ??
            `0x${b3.toString(16).toUpperCase().padStart(2, '0')}`,
        )
        const text = parts.join('+')
        return { category: 'combo', target: text, label: text }
      }
    case 0x01:
      if (MouseNamesByCode.has(code)) {
        const mouse = MouseNamesByCode.get(code)!
        return { category: 'mouse', target: mouse, label: mouse }
      }
      {
        const text = `鼠标按键 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'mouse', target: text, label: text }
      }
    case 0x02:
      if (code === 0x02000223) return { category: 'media', target: '主页', label: '主页' }
      if (MediaNamesByCode.has(code)) {
        const media = MediaNamesByCode.get(code)!
        return { category: 'media', target: media, label: media }
      }
      {
        const text = `多媒体 0x${b2.toString(16).toUpperCase().padStart(2, '0')}${b3.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'media', target: text, label: text }
      }
    case 0x03:
      return {
        category: 'macro',
        target: `M${b3}`,
        label: `宏 ${b3}`,
        playMode: b1,
        count: b2,
      }
    case 0x07: {
      const map: Record<number, string> = {
        0x07000001: '锁 Win 键',
        0x0700000d: '旋钮按键（菜单确认/静音）',
        0x0700001a: '切换旋钮功能',
        0x0700001c: '开关键盘小屏幕',
        0x07000024: '切换窗口',
      }
      const name = map[code]
      if (name) return { category: 'command', target: name, label: name }
      const text = `内置功能 0x${b3.toString(16).toUpperCase().padStart(2, '0')}`
      return { category: 'command', target: text, label: text }
    }
    case 0x08: {
      const map: Record<number, string> = {
        0x08ff0000: '恢复默认设置',
        0x08000001: '切换主灯光模式',
        0x08000002: '切换侧灯模式',
        0x08020001: '切换主灯光颜色',
        0x08020002: '切换侧灯颜色',
        0x08030001: '切换主灯光亮度',
        0x08030002: '切换侧灯亮度',
        0x08030100: '主灯光亮度+',
        0x08030200: '主灯光亮度-',
        0x08040001: '切换灯条速度',
        0x08040002: '切换侧灯速度',
      }
      const name = map[code]
      if (name) return { category: 'command', target: name, label: name }
      const hex = (v: number) => v.toString(16).toUpperCase().padStart(2, '0')
      const text = `FN 功能 ${hex(b1)} ${hex(b2)} ${hex(b3)}`
      return { category: 'command', target: text, label: text }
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

export function decodeTable(
  layer: number,
  table: Uint8Array,
  mapping: KeyMappingLookup,
): DecodedSlot[] {
  const labels = getSlotKeyLabels(mapping)
  const result: DecodedSlot[] = []
  if (table.length !== 512) return result
  for (let slot = 0; slot < 127; slot++) {
    const o = slot * 4
    const code =
      ((table[o] << 24) | (table[o + 1] << 16) | (table[o + 2] << 8) | table[o + 3]) >>> 0
    if (code === 0) continue
    const decoded = decodeCode(code)
    const keyLabel = labels.get(slot) ?? `槽${slot}`
    if (
      decoded.category === 'keyboard' &&
      keyLabel.trim().toLowerCase() === decoded.target.trim().toLowerCase()
    ) {
      continue
    }
    const changed = code !== mapping.getDefaultSlotCode(layer, slot) >>> 0
    result.push({
      slot,
      code,
      keyLabel,
      category: decoded.category,
      target: decoded.target,
      label: decoded.label,
      changed,
      ...(decoded.playMode !== undefined ? { playMode: decoded.playMode } : {}),
      ...(decoded.count !== undefined ? { count: decoded.count } : {}),
    })
  }
  return result
}