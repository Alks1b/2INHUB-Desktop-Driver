import type { KeymapLayerTable, KeymapSlotRecord, KeymapApplyRequest } from '@shared/device'
import type { BindingCategory, MacroSlot } from '@shared/config'

import defaultKeymap from '../../../kit/node/data/keymap-ks99-default.json'

/**
 * Pure-TS mirror of the keymap codec for MockTransport:
 * decodes 512-byte layer tables into slot records and applies write requests so the
 * keymap-read UI can be exercised without hardware.
 *
 * Slot record layout: 4 bytes `[type, b1, b2, b3]` big-endian integer.
 */

const USAGE_NAMES: Record<number, string> = {
  0x29: 'Esc', 0x2b: 'Tab', 0x39: 'CapsLock', 0x2c: 'Space', 0x2a: 'Backspace', 0x28: 'Enter',
  0x49: 'Insert', 0x4c: 'Delete', 0x4a: 'Home', 0x4d: 'End', 0x4b: 'PgUp', 0x4e: 'PgDn',
  0x46: 'Print', 0x48: 'Pause', 0x47: 'ScrollLk', 0x65: 'App', 0xfb: 'FN2',
  0x50: 'Left', 0x4f: 'Right', 0x52: 'Up', 0x51: 'Down',
  0x35: '`', 0x2d: '-', 0x2e: '=', 0x2f: '[', 0x30: ']', 0x31: '\\',
  0x33: ';', 0x34: "'", 0x36: ',', 0x37: '.', 0x38: '/',
  0x27: '0', 0x53: 'NumLock',
  0x62: 'Num0', 0x54: 'Num /', 0x55: 'Num*', 0x56: 'Num-', 0x57: 'Num+', 0x63: 'Num .', 0x58: 'Num Enter',
}
for (let i = 0; i < 26; i++) USAGE_NAMES[0x04 + i] = String.fromCharCode(65 + i)
for (let i = 0; i < 9; i++) USAGE_NAMES[0x1e + i] = String(i + 1)
for (let i = 0; i < 12; i++) USAGE_NAMES[0x3a + i] = `F${i + 1}`
for (let i = 1; i <= 9; i++) USAGE_NAMES[0x58 + i] = `Num${i}`

const MODIFIER_NAMES: Record<number, string> = {
  0x01: 'LCtrl', 0x02: 'LShift', 0x04: 'LAlt', 0x08: 'LWin',
  0x10: 'RCtrl', 0x20: 'RShift', 0x40: 'RAlt', 0x80: 'RWin',
}

const MODIFIER_BITS: Record<string, number> = {
  LCtrl: 0x01, Ctrl: 0x01, 左Ctrl: 0x01,
  LShift: 0x02, Shift: 0x02, 左Shift: 0x02,
  LAlt: 0x04, Alt: 0x04, 左Alt: 0x04,
  LWin: 0x08, Win: 0x08, 左Win: 0x08,
  RCtrl: 0x10, 右Ctrl: 0x10, RShift: 0x20, 右Shift: 0x20,
  RAlt: 0x40, 右Alt: 0x40, RWin: 0x80, 右Win: 0x80,
}

const USAGE_MAP: Record<string, number> = { ...Object.fromEntries(Object.entries(USAGE_NAMES).map(([k, v]) => [v, Number(k)])) }
USAGE_MAP['CapsLk'] = 0x39
USAGE_MAP['Back'] = 0x2a
USAGE_MAP['Ins'] = 0x49
USAGE_MAP['Del'] = 0x4c
USAGE_MAP['ScrLk'] = 0x47
USAGE_MAP['NumLk'] = 0x53
USAGE_MAP['Num/'] = 0x54
USAGE_MAP['Num *'] = 0x55
USAGE_MAP['Num -'] = 0x56
USAGE_MAP['Num +'] = 0x57
USAGE_MAP['Num.'] = 0x63
for (let i = 1; i <= 9; i++) USAGE_MAP[`Num${i}`] = 0x58 + i
USAGE_MAP['Num0'] = 0x62

/** Mirrors the keymap codec AssignCodes behavior. */
const ASSIGN_CODES: Record<string, number> = {
  '播放/暂停': 0x020000cd, 上一曲: 0x020000b6, 下一曲: 0x020000b5,
  '音量+': 0x020000e9, '音量-': 0x020000ea, 静音: 0x020000e2,
  邮件: 0x0200018a, 主页: 0x02000223, 收藏夹: 0x0200022a,
  返回: 0x02000224, 搜索: 0x02000221, 停止: 0x020000b7,
  计算器: 0x02000192, 我的电脑: 0x02000194, 播放器: 0x02000183,
  '屏幕亮度+': 0x0200006f, '屏幕亮度-': 0x02000070,
  'Ctrl+C': 0x00010006, 'Ctrl+V': 0x00010019, 'Ctrl+X': 0x0001001b,
  'Ctrl+Z': 0x0001001d, 'Ctrl+A': 0x00010004, 'Ctrl+S': 0x00010016,
  'Ctrl+Shift+Esc': 0x00030029, 'Shift+Tab': 0x0002002b, 'Alt+Tab': 0x0004002b,
  'Alt+F4': 0x00043d00, 'Win+D': 0x00080007, 'Win+L': 0x0008000f,
  资源管理器: 0x00080008,
  鼠标左键: 0x05010000, 鼠标右键: 0x05020000, 鼠标中键: 0x05040000,
  关闭窗口: 0x00043d00, 任务管理器: 0x00030029, 锁定计算机: 0x0008000f,
  显示桌面: 0x00080007, 撤销: 0x0001001d, 保存: 0x00010016,
  无功能: 0x00000000,
  放大视图: 0x0001002e, 缩小视图: 0x0001002d, 运行命令: 0x00080015,
  // Fn 组合功能（K98Pro 设备资料 08 快捷键、F 区表及已确认的功能码）
  '旋钮按键（菜单确认/静音）': 0x0700000d,
  '锁 Win 键': 0x07000001, 锁键盘: 0x07000002, 复位键盘: 0x07000004,
  应用程序: 0x07000016, 麦克风: 0x0008000b,
  开关键盘小屏幕: 0x0700001c, 切换窗口: 0x07000024,
  切换旋钮功能: 0x0700001a,
  恢复默认设置: 0x08ff0000,
  切换主灯光模式: 0x08000000, 切换侧灯模式: 0x08000002,
  切换主灯光颜色: 0x08020000, 切换侧灯颜色: 0x08020002,
  切换主灯光亮度: 0x08030001, 切换侧灯亮度: 0x08030002,
  '主灯光亮度+': 0x08030100, '主灯光亮度-': 0x08030200,
  切换灯条速度: 0x08040001, 切换侧灯速度: 0x08040002,
  '主灯光速度+': 0x08040100, '主灯光速度-': 0x08040200, '灯光 DIY': 0x08070000,
  '蓝牙通道 1': 0x07000005, '蓝牙通道 2': 0x07000006, '蓝牙通道 3': 0x07000007,
  '2.4G 配对': 0x07000008, 游戏模式: 0x0700000a, 电量指示: 0x07000011, 显示电量: 0x0700000c,
  'Windows 系统模式': 0x07000018, 'Android 系统模式': 0x07000019, 'macOS 系统模式': 0x0700001a,
  'Linux 系统模式': 0x0700001b, '旋钮 / 模式键': 0x0700001d,
}

/** 旧版配置 / 模板目标名 → 当前规范目标名（只做编码兼容；解码始终返回规范名）。 */
const LEGACY_ASSIGN_ALIASES: Record<string, string> = {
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

const COMBO_NAMES: Record<number, string> = {}
const MOUSE_NAMES: Record<number, string> = {}
const MEDIA_NAMES: Record<number, string> = {}
const FN_COMMAND_NAMES: Record<number, string> = {}
for (const [name, code] of Object.entries(ASSIGN_CODES)) {
  const type = (code >>> 24) & 0xff
  const b1 = (code >>> 16) & 0xff
  const b3 = code & 0xff
  if (type === 0x05) MOUSE_NAMES[code] ??= name
  else if (type === 0x02) MEDIA_NAMES[code] ??= name
  else if (type === 0x07 || type === 0x08) FN_COMMAND_NAMES[code] ??= name
  else if (type === 0x00 && b1 !== 0 && b3 !== 0) COMBO_NAMES[code] ??= name
}
// Alt+F4 / 关闭窗口的设备编码是 00 04 3D 00（主键 usage 在 byte2），单独登记解码名。
COMBO_NAMES[0x00043d00] ??= 'Alt+F4'
// 旧版/其它同族固件读回的 01 后缀仍按 KS99 规范名解码。
FN_COMMAND_NAMES[0x08000001] ??= '切换主灯光模式'
FN_COMMAND_NAMES[0x08020001] ??= '切换主灯光颜色'

interface DefaultLayer {
  layer: number
  id: string
  tableHex: string
}
const DEFAULT_LAYERS = (defaultKeymap as { layers: DefaultLayer[] }).layers

function hexToBytes(hex: string): number[] {
  const out = new Array<number>(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) & 0xff
  return out
}

function bytesToHex(bytes: number[]): string {
  return bytes.map((b) => (b & 0xff).toString(16).padStart(2, '0')).join('')
}

function codeAt(table: number[], slot: number): number {
  const o = slot * 4
  return (((table[o] << 24) | (table[o + 1] << 16) | (table[o + 2] << 8) | table[o + 3]) >>> 0) & 0xffffffff
}

function writeCode(table: number[], slot: number, code: number): void {
  if (slot < 0 || slot > 126) return
  const o = slot * 4
  table[o] = (code >>> 24) & 0xff
  table[o + 1] = (code >>> 16) & 0xff
  table[o + 2] = (code >>> 8) & 0xff
  table[o + 3] = code & 0xff
}

const DEFAULT_TABLES: number[][] = DEFAULT_LAYERS.map((item) => hexToBytes(item.tableHex))

function defaultCode(layer: number, slot: number): number {
  const table = DEFAULT_TABLES[layer] ?? DEFAULT_TABLES[0]
  return codeAt(table, slot)
}

let cachedSlotLabels: Record<number, string> | null = null
function slotKeyLabels(): Record<number, string> {
  if (cachedSlotLabels) return cachedSlotLabels
  const labels: Record<number, string> = {}
  const base = DEFAULT_TABLES[0]
  for (let slot = 0; slot < 127; slot++) {
    if (slot === 108) {
      labels[slot] = 'home_key'
      continue
    }
    const code = codeAt(base, slot)
    if (code === 0) continue
    const type = (code >>> 24) & 0xff
    const b1 = (code >>> 16) & 0xff
    const b3 = code & 0xff
    if (type === 0x00 && b1 === 0 && b3 in USAGE_NAMES) labels[slot] = USAGE_NAMES[b3]
    else if (type === 0x00 && b3 === 0 && b1 in MODIFIER_NAMES) labels[slot] = MODIFIER_NAMES[b1]
    else if (type === 0x0d) labels[slot] = b1 === 0x01 ? 'FN2' : 'FN'
  }
  cachedSlotLabels = labels
  return labels
}

function decodeCode(code: number): {
  category: BindingCategory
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
    case 0x00: {
      if (b1 === 0) {
        const name = USAGE_NAMES[b3] ?? `Usage 0x${b3.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'keyboard', target: name, label: name }
      }
      if (code === 0x0008000b) return { category: 'media', target: '麦克风', label: '麦克风' }
      // 修饰键编码是 00 mm 00 00（b2 必须为 0）；00 04 3D 00 这类是组合键。
      if (b2 === 0 && b3 === 0) {
        const name = MODIFIER_NAMES[b1] ?? `Mod 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
        return { category: 'keyboard', target: name, label: name }
      }
      if (COMBO_NAMES[code]) {
        const name = COMBO_NAMES[code]
        return { category: 'combo', target: name, label: name }
      }
      const parts: string[] = []
      for (const [bit, name] of Object.entries(MODIFIER_NAMES)) {
        if ((b1 & Number(bit)) !== 0) parts.push(name)
      }
      parts.push(USAGE_NAMES[b3] ?? `0x${b3.toString(16).toUpperCase().padStart(2, '0')}`)
      const text = parts.join('+')
      return { category: 'combo', target: text, label: text }
    }
    case 0x01: {
      const name = ({ 1: '关闭窗口', 2: '锁定计算机', 3: '运行命令', 4: '显示桌面', 5: '放大视图', 6: '缩小视图', 7: '任务管理器', 8: '撤销', 9: '保存', 11: '锁 Win 键', 12: '锁键盘', 13: '复位键盘' } as Record<number, string>)[b1] ?? `常用命令 #${b1}`
      return { category: 'command', target: name, label: name }
    }
    case 0x02: {
      const fallback = `多媒体 0x${b2.toString(16).toUpperCase().padStart(2, '0')}${b3.toString(16).toUpperCase().padStart(2, '0')}`
      // K98Pro 设备资料：Fn+F1 = 主页（HID 新版 AC Home usage 0x0223）。
      if (code === 0x02000223) return { category: 'media', target: '主页', label: '主页' }
      const name = MEDIA_NAMES[code] ?? fallback
      return { category: 'media', target: name, label: name }
    }
    case 0x03: {
      const index = b3 + 1
      return { category: 'macro', target: `M${index}`, label: `宏 ${index}`, playMode: b1, count: b2 }
    }
    case 0x05: {
      const name = MOUSE_NAMES[code] ?? (b1 === 0x05 ? '鼠标扩展功能' : `鼠标按键 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`)
      return { category: 'mouse', target: name, label: name }
    }
    case 0x07: {
      // 仅登记设备资料/已确认的功能名；未列出的保持原始功能号，不做猜测性命名。
      const name =
        code === 0x0700000d
          ? '旋钮按键（菜单确认/静音）'
          : (FN_COMMAND_NAMES[code] ?? `内置功能 0x${b3.toString(16).toUpperCase().padStart(2, '0')}`)
      return { category: 'command', target: name, label: name }
    }
    case 0x08: {
      const fallback = `FN 功能 ${[b1, b2, b3].map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`
      const name = FN_COMMAND_NAMES[code] ?? fallback
      return { category: 'command', target: name, label: name }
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

/** Mirrors keymap codec IsSelfBinding: a key bound to itself (A → A) is excluded from readback. */
function isSelfBinding(keyLabel: string, category: string, target: string): boolean {
  return (
    category === 'keyboard' &&
    keyLabel.trim().length > 0 &&
    keyLabel.trim().toLowerCase() === target.trim().toLowerCase()
  )
}

export function decodeLayerTable(layer: number, table: number[]): KeymapLayerTable {
  const labels = slotKeyLabels()
  const slots: KeymapSlotRecord[] = []
  for (let slot = 0; slot < 127; slot++) {
    const code = codeAt(table, slot)
    if (code === 0) {
      // 出厂非空键被写成全 0：固件「无功能」（禁用按键）。
      if (defaultCode(layer, slot) === 0) continue
      const keyLabel = labels[slot] ?? `槽${slot}`
      slots.push({
        slot,
        code: '0x00000000',
        keyLabel,
        category: 'command',
        target: '无功能',
        label: '无功能',
        changed: true,
      })
      continue
    }
    const decoded = decodeCode(code)
    const keyLabel = labels[slot] ?? `槽${slot}`
    if (isSelfBinding(keyLabel, decoded.category, decoded.target)) continue
    const record: KeymapSlotRecord = {
      slot,
      code: `0x${code.toString(16).toUpperCase().padStart(8, '0')}`,
      keyLabel,
      category: decoded.category,
      target: decoded.target,
      label: decoded.label,
      changed: code !== defaultCode(layer, slot),
    }
    if (decoded.playMode !== undefined) record.playMode = decoded.playMode
    if (decoded.count !== undefined) record.count = decoded.count
    slots.push(record)
  }
  return { layer, table: bytesToHex(table), slots }
}

function slotOfLabel(label: string): { slot: number } | null {
  const trimmed = label.trim()
  const labels = slotKeyLabels()
  for (const [slotStr, name] of Object.entries(labels)) {
    if (name.toLowerCase() === trimmed.toLowerCase()) {
      // Modifier labels only match a slot that is a modifier record (or FN etc.).
      return { slot: Number(slotStr) }
    }
  }
  return null
}

function encodeTarget(target: string): number | null {
  if (target === 'FN') return 0x0d000000
  if (target === 'FN2') return 0x0d010000
  const macro = /^M(1[0-5]|[1-9])$/.exec(target)
  if (macro) return -Number(macro[1]) // handled by caller (needs playMode/count)
  if (target in ASSIGN_CODES) return ASSIGN_CODES[target]
  const canonical = LEGACY_ASSIGN_ALIASES[target]
  if (canonical && canonical in ASSIGN_CODES) return ASSIGN_CODES[canonical]
  if (target in MODIFIER_BITS) return MODIFIER_BITS[target] << 16
  if (target in USAGE_MAP) return USAGE_MAP[target]
  return null
}

function isMacroSendable(macro: MacroSlot | undefined): boolean {
  if (!macro || macro.entries.length === 0) return false
  let hasDown = false
  for (const entry of macro.entries) {
    if (!entry.isDown) continue
    hasDown = true
  }
  return hasDown
}

/** Per-device mock keymap state: four mutable 512-byte tables initialized from factory defaults. */
export class MockKeymapStore {
  private tables: number[][] = []

  constructor() {
    this.resetAll()
  }

  resetAll(): void {
    this.tables = DEFAULT_TABLES.map((table) => [...table])
  }

  resetLayer(layer: number): void {
    if (layer < 0 || layer > 3) return
    this.tables[layer] = [...DEFAULT_TABLES[layer]]
  }

  read(layers?: number[]): KeymapLayerTable[] {
    const wanted = layers && layers.length > 0 ? layers : [0, 1, 2, 3]
    return wanted.filter((n) => n >= 0 && n <= 3).map((layer) => decodeLayerTable(layer, this.tables[layer]))
  }

  /** Apply a keymap request; returns { success, message } mirroring Node backend behavior. */
  apply(request: KeymapApplyRequest, macros: MacroSlot[]): { success: boolean; message: string } {
    const layer = Math.max(0, Math.min(3, Math.round(request.layer || 0)))
    const table = this.tables[layer]
    const skipped: string[] = []
    const emptyMacroSkipped: string[] = []
    let applied = 0

    for (const keyLabel of request.resetKeys ?? []) {
      const found = slotOfLabel(keyLabel)
      if (!found) {
        skipped.push(keyLabel)
        continue
      }
      writeCode(table, found.slot, defaultCode(layer, found.slot))
      applied++
    }

    for (const binding of request.bindings ?? []) {
      const keyLabel = binding.keyLabel?.trim()
      const target = binding.target?.trim()
      if (!keyLabel || !target) continue
      const found = slotOfLabel(keyLabel)
      if (!found) {
        skipped.push(keyLabel)
        continue
      }
      let code: number | null
      if (target === 'FN') code = 0x0d000000
      else if (target === 'FN2') code = 0x0d010000
      else if (/^M(1[0-5]|[1-9])$/.test(target)) {
        const index = Number(target.slice(1))
        const macro = macros.find((item) => item.id === target)
        if (!isMacroSendable(macro)) {
          emptyMacroSkipped.push(keyLabel)
          continue
        }
        const playMode = [1, 2, 4].includes(Number(binding.playMode ?? 1)) ? Number(binding.playMode ?? 1) : 1
        const count = Math.max(1, Math.min(255, Math.round(Number(binding.count ?? 1) || 1)))
        code = ((0x03 << 24) | ((playMode & 0xff) << 16) | ((count & 0xff) << 8) | (index & 0xff)) >>> 0
      } else {
        code = encodeTarget(target)
        if (code === null || code < 0) {
          skipped.push(`${keyLabel}→${target}`)
          continue
        }
      }
      writeCode(table, found.slot, code)
      applied++
    }

    const forceMacros = Boolean(request.forceMacros)
    const usesMacro =
      forceMacros ||
      (request.bindings ?? []).some((b) => b.category === 'macro' || /^M(1[0-5]|[1-9])$/.test(b.target ?? ''))

    if (applied === 0 && !forceMacros) {
      if (emptyMacroSkipped.length > 0) {
        return {
          success: false,
          message: `没有可写入的键位：所选宏还没有录制内容，已跳过（${emptyMacroSkipped.slice(0, 4).join('、')}）`,
        }
      }
      return {
        success: false,
        message:
          skipped.length > 0
            ? `没有可写入的键位（跳过：${skipped.slice(0, 4).join('、')}）`
            : '当前没有可写入的键位改动',
      }
    }

    const nonEmpty = (request.macros ?? []).filter((macro) => macro.entries.length > 0).length
    if (applied === 0 && forceMacros) {
      return nonEmpty > 0
        ? { success: true, message: `已同步 ${nonEmpty} 条宏到键盘（模拟）` }
        : { success: false, message: '还没有可同步的宏' }
    }

    const layerNames = ['默认', 'FN1', 'FN2', 'Tap']
    let message = usesMacro
      ? nonEmpty > 0
        ? `已写入键盘：${applied} 个键位 + ${nonEmpty} 条宏（${layerNames[layer]}）（模拟）`
        : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）`
      : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）`
    if (emptyMacroSkipped.length > 0) {
      message += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join('、')}）`
    } else if (skipped.length > 0) {
      message += `；跳过 ${skipped.length} 项`
    }
    return { success: true, message }
  }
}
