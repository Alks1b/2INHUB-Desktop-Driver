/**
 * VGN S99 keymap (3 bytes/slot, 128 slots) + cmd 21 macro-table codec.
 * Ported 1:1 from the legacy reference S99 keymap.
 *
 * Slot number == LED slot in the model. Factory defaults come from
 * DefaultTable(model) / DefaultFnTable(); every factory table is 384 bytes.
 */
import { S99_REMAP_ALIASES, S99_REMAP_OPTIONS, type S99RemapEntry } from './s99-remap-options'
import type { Json } from './s99-protocol'
import type { S99Model } from './s99-device'

export const S99_KEYMAP_SLOT_COUNT = 128
export const S99_KEYMAP_TABLE_LENGTH = S99_KEYMAP_SLOT_COUNT * 3
export const S99_MACRO_SLOT_COUNT = 16

export type KeymapCategory = 'keyboard' | 'mouse' | 'media' | 'macro' | 'command' | 'combo'

export interface DecodedKeymapSlot {
  slot: number
  code: string
  keyLabel: string
  category: string
  target: string
  label: string
  changed: boolean
  playMode?: number
  count?: number
}

function upperKeys(map: Record<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const [k, v] of Object.entries(map)) out.set(k.toUpperCase(), v)
  return out
}

const MODIFIER_BITS = upperKeys({
  LCtrl: 0x01, Ctrl: 0x01, 左Ctrl: 0x01,
  LShift: 0x02, Shift: 0x02, 左Shift: 0x02,
  LAlt: 0x04, Alt: 0x04, 左Alt: 0x04,
  LWin: 0x08, Win: 0x08, 左Win: 0x08,
  RCtrl: 0x10, 右Ctrl: 0x10,
  RShift: 0x20, 右Shift: 0x20,
  RAlt: 0x40, 右Alt: 0x40,
  RWin: 0x80, 右Win: 0x80,
})

const CONSUMER_BY_NAME = upperKeys({
  '播放/暂停': 0x00cd, '暂停/播放': 0x00cd,
  '上一曲': 0x00b6, '下一曲': 0x00b5, '停止': 0x00b7,
  '音量+': 0x00e9, '音量-': 0x00ea, '静音': 0x00e2,
  '邮件': 0x018a, '邮箱': 0x018a,
  '主页': 0x0223, '计算器': 0x0192, '我的电脑': 0x0194,
  '播放器': 0x0183,
  '屏幕亮度+': 0x006f, '屏幕亮度-': 0x0070,
})

const NAMED_COMBOS = new Map<string, { mods: number; usage: number }>([
  ['资源管理器', { mods: 0x08, usage: 0x08 }],
  ['运行命令', { mods: 0x08, usage: 0x15 }],
  ['锁定计算机', { mods: 0x08, usage: 0x0f }],
  ['显示桌面', { mods: 0x08, usage: 0x07 }],
  ['撤销', { mods: 0x01, usage: 0x1d }],
  ['保存', { mods: 0x01, usage: 0x16 }],
  ['关闭窗口', { mods: 0x04, usage: 0x3d }],
  ['任务管理器', { mods: 0x03, usage: 0x29 }],
  ['放大视图', { mods: 0x01, usage: 0x2e }],
  ['缩小视图', { mods: 0x01, usage: 0x2d }],
])

const MOUSE_BY_NAME = new Map<string, number>([
  ['鼠标左键', 0x01], ['左键', 0x01],
  ['鼠标右键', 0x02], ['右键', 0x02],
  ['鼠标中键', 0x04], ['中键', 0x04],
  ['后退', 0x08], ['前进', 0x10],
])

function buildUsageMap(): Map<string, number> {
  const raw: Record<string, number> = {
    Esc: 0x29, Tab: 0x2b, CapsLock: 0x39, CapsLk: 0x39,
    Space: 0x2c, Backspace: 0x2a, Back: 0x2a, Enter: 0x28,
    Insert: 0x49, Ins: 0x49, Delete: 0x4c, Del: 0x4c,
    Home: 0x4a, End: 0x4d, PgUp: 0x4b, PgDn: 0x4e,
    Print: 0x46, Pause: 0x48, ScrollLk: 0x47, App: 0x65,
    Left: 0x50, Right: 0x4f, Up: 0x52, Down: 0x51,
    '`': 0x35, '-': 0x2d, '=': 0x2e, '[': 0x2f, ']': 0x30,
    '\\': 0x31, ';': 0x33, "'": 0x34, ',': 0x36, '.': 0x37, '/': 0x38,
    NumLock: 0x53, 'Num /': 0x54, 'Num*': 0x55, 'Num *': 0x55, 'Num -': 0x56,
    'Num +': 0x57, 'Num .': 0x63, 'Num Enter': 0x58, NumEnter: 0x58,
  }
  const map = upperKeys(raw)
  for (let i = 0; i < 26; i++) map.set(String.fromCharCode(65 + i), 0x04 + i)
  for (let i = 1; i <= 9; i++) map.set(String(i), 0x1d + i)
  map.set('0', 0x27)
  for (let i = 0; i < 12; i++) map.set(`F${i + 1}`, 0x3a + i)
  for (let i = 1; i <= 9; i++) map.set(`Num${i}`, 0x58 + i)
  map.set('Num0', 0x62)
  return map
}

const USAGE_BY_NAME = buildUsageMap()

/** first name registered for each usage (insertion order; matches legacy GroupBy first). */
const NAME_BY_USAGE = (() => {
  const map = new Map<number, string>()
  for (const [name, usage] of USAGE_BY_NAME) {
    if (!map.has(usage)) map.set(usage, name)
  }
  return map
})()

function normalizeName(name: string): string {
  const trimmed = name.trim()
  switch (trimmed.toUpperCase()) {
    case 'NUM*':
      return 'Num *'
    case 'NUM-':
      return 'Num -'
    case 'NUM+':
      return 'Num +'
    case 'NUM/':
      return 'Num /'
    case 'NUM.':
      return 'Num .'
    case 'CAPSLK':
      return 'CapsLock'
    case 'INS':
      return 'Insert'
    case 'DEL':
      return 'Delete'
    case 'BACK':
      return 'Backspace'
    case 'SCRLK':
      return 'ScrollLk'
    case 'NUMLK':
      return 'NumLock'
    default:
      return trimmed
  }
}

function tryUsage(name: string): number | null {
  const normalized = normalizeName(name)
  const direct = USAGE_BY_NAME.get(normalized.toUpperCase())
  if (direct !== undefined) return direct
  // Allow keycap labels like "1!" / "~": fall back to the first character.
  const upper = normalized.toUpperCase()
  if (upper.length > 1) {
    const first = USAGE_BY_NAME.get(upper.slice(0, 1))
    if (first !== undefined) return first
  }
  // Non-ASCII single characters would be multi-code-unit; legacy normalized[..1] is one UTF-16 unit.
  return null
}

// One-time resolution of the device S99 remap options table.
const REMAP_BY_TARGET = (() => {
  const map = new Map<string, [number, number, number]>()
  for (const entry of S99_REMAP_OPTIONS) map.set(entry.target.toUpperCase(), [...entry.code] as [number, number, number])
  for (const [alias, target] of Object.entries(S99_REMAP_ALIASES)) {
    const code = map.get(target.toUpperCase())
    if (code) map.set(alias.toUpperCase(), code)
  }
  return map
})()

const REMAP_BY_CODE = (() => {
  const map = new Map<number, S99RemapEntry>()
  for (const entry of S99_REMAP_OPTIONS) {
    map.set((entry.code[0] << 16) | (entry.code[1] << 8) | entry.code[2], entry)
  }
  return map
})()

export function remapTryGetByTarget(name: string | null | undefined): [number, number, number] | null {
  if (!name || !name.trim()) return null
  const found = REMAP_BY_TARGET.get(name.trim().toUpperCase())
  return found ? ([...found] as [number, number, number]) : null
}

export function remapTryGetByCode(b0: number, b1: number, b2: number): S99RemapEntry | null {
  return REMAP_BY_CODE.get((b0 << 16) | (b1 << 8) | b2) ?? null
}

/** Factory default table: 128 slots, empty slots = 0x20 0x00 0x00. */
export function defaultTable(model: S99Model): Uint8Array {
  const table = new Uint8Array(S99_KEYMAP_TABLE_LENGTH)
  for (let i = 0; i < S99_KEYMAP_SLOT_COUNT; i++) {
    table[i * 3] = 0x20
    table[i * 3 + 1] = 0
    table[i * 3 + 2] = 0
  }
  for (const key of model.keys) {
    const slot = key.ledIndex
    if (typeof slot !== 'number' || slot < 0 || slot >= S99_KEYMAP_SLOT_COUNT) continue
    const code = defaultCode(key)
    table[slot * 3] = code[0]
    table[slot * 3 + 1] = code[1]
    table[slot * 3 + 2] = code[2]
  }
  return table
}

/** Factory Fn layer: only slots 1-12 carry media keys; the rest are empty (0x00). */
export function defaultFnTable(): Uint8Array {
  const table = new Uint8Array(S99_KEYMAP_TABLE_LENGTH)
  const media = [
    0x0194, 0x0223, 0x0192, 0x0183, 0x00b6, 0x00b5,
    0x00cd, 0x00b7, 0x00e2, 0x00ea, 0x00e9, 0x018a,
  ]
  for (let i = 0; i < media.length; i++) {
    const slot = i + 1
    table[slot * 3] = 0x30
    table[slot * 3 + 1] = media[i] & 0xff
    table[slot * 3 + 2] = (media[i] >> 8) & 0xff
  }
  return table
}

function defaultCode(key: S99Model['keys'][number]): [number, number, number] {
  const code = key.code.trim()
  if (code === 'FN' || code === 'Fn') return [0xa0, 1, 0]
  const bits = MODIFIER_BITS.get(code.toUpperCase())
  if (bits !== undefined) return [0x20, bits, 0]
  if (typeof key.hidUsage === 'number' && key.hidUsage > 0 && key.hidUsage <= 255) {
    return [0x20, 0, key.hidUsage]
  }
  return [0x20, 0, 0]
}

/**
 * Resolve keyId (`k<index>`) or keyLabel to the model's LED slot.
 * `Num Enter` maps to the last Enter key in the model (numpad Enter, slot 111).
 */
export function slotForKey(model: S99Model, keyId: string | null | undefined, keyLabel: string | null | undefined): number | null {
  if (keyId && keyId.length > 1 && keyId[0] === 'k') {
    const indexText = keyId.slice(1)
    if (/^\d+$/.test(indexText)) {
      const index = Number.parseInt(indexText, 10)
      if (index >= 0 && index < model.keys.length) {
        return model.keys[index].ledIndex ?? null
      }
    }
  }
  if (!keyLabel || !keyLabel.trim()) return null
  const normalized = normalizeName(keyLabel)
  if (normalized.toUpperCase() === 'NUM ENTER') {
    let numEnter: S99Model['keys'][number] | null = null
    for (const key of model.keys) {
      if (key.code.toUpperCase() === 'ENTER') numEnter = key
    }
    if (numEnter && typeof numEnter.ledIndex === 'number') return numEnter.ledIndex
  }
  for (const key of model.keys) {
    if (key.code.toUpperCase() === normalized.toUpperCase() || key.label.toUpperCase() === normalized.toUpperCase()) {
      return key.ledIndex ?? null
    }
  }
  return null
}

function isSupportedKeyType(type: number): boolean {
  return (
    type === 0x14 || type === 0x20 || type === 0x30 || type === 0x40 ||
    type === 0x10 || type === 0xa0 || type === 0x70 || type === 0x71
  )
}

function jsonStr(item: Json, name: string): string | null {
  const value = item[name]
  return typeof value === 'string' ? value : null
}

function jsonInt(item: Json, name: string, fallback: number): number {
  const value = item[name]
  return typeof value === 'number' && Number.isInteger(value) ? value : fallback
}

/** Encode one binding payload item into the firmware's 3-byte slot code. */
export function tryEncodeBinding(item: Json): { ok: true; code: [number, number, number] } | { ok: false; error: string } {
  const category = jsonStr(item, 'category') ?? 'keyboard'
  const target = (jsonStr(item, 'target') ?? jsonStr(item, 'label') ?? '').trim()
  const label = jsonStr(item, 'label') ?? target

  // Macro trigger: category "macro" or target like M1..M16.
  if (category === 'macro' || (target.length > 1 && target[0] === 'M' && /[0-9]/.test(target[1]))) {
    const macroIndex = parseMacroIndex(target)
    if (macroIndex === null) return { ok: false, error: `无法识别的宏目标：${target}` }
    const playMode = jsonInt(item, 'playMode', 1)
    const count = Math.max(1, Math.min(255, jsonInt(item, 'count', 1)))
    if (playMode === 1 || playMode === 0) return { ok: true, code: [0x71, macroIndex, count] }
    if (playMode === 4 || playMode === 3) return { ok: true, code: [0x70, macroIndex, 3] }
    return { ok: true, code: [0x70, macroIndex, 1] }
  }

  // Frontend/readback may carry device raw 3-byte key values; validate type byte then pass through.
  const value = item.value
  if (Array.isArray(value) && value.length === 3) {
    const raw: [number, number, number] = [0, 0, 0]
    let valid = true
    for (let i = 0; i < 3; i++) {
      const part = value[i]
      if (typeof part !== 'number' || !Number.isInteger(part) || part < 0 || part > 255) {
        valid = false
        break
      }
      raw[i] = part
    }
    if (valid && isSupportedKeyType(raw[0])) {
      // Device S99 normalizes fire-key "continuous" (count 0) to 0xFF on write; decode maps 0/0xFF -> 0.
      if (raw[0] === 0x14 && raw[2] === 0) raw[2] = 0xff
      return { ok: true, code: raw }
    }
    return { ok: false, error: `S99 无法识别的键值：${target}` }
  }

  const byTarget = remapTryGetByTarget(target)
  if (byTarget) return { ok: true, code: byTarget }
  if (label.toUpperCase() !== target.toUpperCase()) {
    const byLabel = remapTryGetByTarget(label)
    if (byLabel) return { ok: true, code: byLabel }
  }

  const mouseMask = MOUSE_BY_NAME.get(target)
  if (category === 'mouse' || target.includes('鼠标') || (category !== 'media' && mouseMask !== undefined)) {
    if (mouseMask !== undefined) return { ok: true, code: [0x10, mouseMask, 0] }
  }

  const consumer = CONSUMER_BY_NAME.get(target.toUpperCase())
  if (consumer !== undefined) return { ok: true, code: [0x30, consumer & 0xff, (consumer >> 8) & 0xff] }

  const named = NAMED_COMBOS.get(target)
  if (named) return { ok: true, code: [0x20, named.mods, named.usage] }

  if (target.includes('+')) {
    const parts = target.split('+').map((part) => part.trim()).filter(Boolean)
    if (parts.length >= 2) {
      let mods = 0
      let ok = true
      for (let i = 0; i < parts.length - 1; i++) {
        const bit = MODIFIER_BITS.get(parts[i].toUpperCase())
        if (bit === undefined) {
          ok = false
          break
        }
        mods |= bit
      }
      const usage = ok ? tryUsage(parts[parts.length - 1]) : null
      if (ok && usage !== null) return { ok: true, code: [0x20, mods, usage] }
    }
  }

  const modifier = MODIFIER_BITS.get(target.toUpperCase())
  if (modifier !== undefined) return { ok: true, code: [0x20, modifier, 0] }

  const usage = tryUsage(target) ?? tryUsage(label)
  if (usage !== null) return { ok: true, code: [0x20, 0, usage] }

  return { ok: false, error: `S99 暂不支持改键目标：${target}` }
}

export function parseMacroIndex(target: string): number | null {
  if (target.length >= 2 && (target[0] === 'M' || target[0] === 'm') && /^\d+$/.test(target.slice(1))) {
    const index = Number.parseInt(target.slice(1), 10)
    if (index >= 1 && index <= 16) return index - 1
  }
  return null
}

/**
 * Decode changed slots (diff vs factory defaults) for the frontend.
 * Matches S99Keymap.DecodeSlots: unchanged slots are omitted.
 */
export function decodeSlots(model: S99Model, table: Uint8Array, defaults: Uint8Array): DecodedKeymapSlot[] {
  const result: DecodedKeymapSlot[] = []
  for (const key of model.keys) {
    const slot = key.ledIndex
    if (typeof slot !== 'number' || slot < 0 || slot >= S99_KEYMAP_SLOT_COUNT) continue
    const actual: [number, number, number] = [table[slot * 3] ?? 0, table[slot * 3 + 1] ?? 0, table[slot * 3 + 2] ?? 0]
    const initial: [number, number, number] = [defaults[slot * 3] ?? 0, defaults[slot * 3 + 1] ?? 0, defaults[slot * 3 + 2] ?? 0]
    if (actual[0] === initial[0] && actual[1] === initial[1] && actual[2] === initial[2]) continue
    const decoded = decodeCode(actual)
    const entry: DecodedKeymapSlot = {
      slot,
      code: `0x${actual[0].toString(16).toUpperCase().padStart(2, '0')}${actual[1].toString(16).toUpperCase().padStart(2, '0')}${actual[2].toString(16).toUpperCase().padStart(2, '0')}`,
      keyLabel: key.code.toUpperCase() === 'ENTER' && slot > 100 ? 'Num Enter' : key.code,
      category: decoded.category,
      target: decoded.target,
      label: decoded.label,
      changed: true,
    }
    if (decoded.playMode !== null) entry.playMode = decoded.playMode
    if (decoded.count !== null) entry.count = decoded.count
    result.push(entry)
  }
  return result
}

function decodeCode(code: [number, number, number]): {
  category: string
  target: string
  label: string
  playMode: number | null
  count: number | null
} {
  const [type, b1, b2] = code
  const official = remapTryGetByCode(type, b1, b2)
  if (official) return { category: official.category, target: official.target, label: official.label, playMode: null, count: null }

  // Device S99 advanced keys are also written directly into the 3-byte keymap table:
  //   fire key 0x14 + interval(ms) + count(0 = hold to repeat)
  //   combo     0x20 + modifier bitmask + HID usage
  if (type === 0x14) {
    const continuous = b2 === 0 || b2 === 0xff
    const count = continuous ? 0 : b2
    const label = continuous ? `火力键 · 间隔 ${b1}ms · 持续` : `火力键 · 间隔 ${b1}ms × ${b2}`
    return { category: 'combo', target: `fire-${b1}-${count}`, label, playMode: null, count: null }
  }
  if (type === 0xa0) return { category: 'keyboard', target: 'FN', label: 'Fn', playMode: null, count: null }
  if (type === 0x30) {
    const usage = b1 | (b2 << 8)
    for (const [name, value] of CONSUMER_BY_NAME) {
      if (value === usage) return { category: 'media', target: name, label: name, playMode: null, count: null }
    }
    const label = `Media 0x${usage.toString(16).toUpperCase().padStart(4, '0')}`
    return { category: 'media', target: label, label, playMode: null, count: null }
  }
  if (type === 0x10) {
    const name =
      b1 === 0x01 ? '鼠标左键'
        : b1 === 0x02 ? '鼠标右键'
          : b1 === 0x04 ? '鼠标中键'
            : b1 === 0x08 ? '后退'
              : b1 === 0x10 ? '前进'
                : `鼠标 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
    return { category: 'mouse', target: name, label: name, playMode: null, count: null }
  }
  if (type === 0x70 || type === 0x71) {
    const index = Math.max(0, Math.min(15, b1))
    const target = `M${index + 1}`
    if (type === 0x71) {
      return { category: 'macro', target, label: `宏 ${index + 1}`, playMode: 1, count: Math.max(1, b2) }
    }
    const mode = b2 === 3 ? 4 : 2
    return { category: 'macro', target, label: `宏 ${index + 1}`, playMode: mode, count: 1 }
  }
  if (type === 0x20) {
    if (b1 !== 0 && b2 === 0) {
      const name =
        b1 === 0x01 ? 'LCtrl'
          : b1 === 0x02 ? 'LShift'
            : b1 === 0x04 ? 'LAlt'
              : b1 === 0x08 ? 'LWin'
                : b1 === 0x10 ? 'RCtrl'
                  : b1 === 0x20 ? 'RShift'
                    : b1 === 0x40 ? 'RAlt'
                      : b1 === 0x80 ? 'RWin'
                        : `Modifier 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
      return { category: 'keyboard', target: name, label: name, playMode: null, count: null }
    }
    if (b2 === 0) {
      const label = `HID 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
      return { category: 'keyboard', target: label, label, playMode: null, count: null }
    }
    const keyName = NAME_BY_USAGE.get(b2) ?? `HID 0x${b2.toString(16).toUpperCase().padStart(2, '0')}`
    if (b1 === 0) return { category: 'keyboard', target: keyName, label: keyName, playMode: null, count: null }
    const modName =
      b1 === 0x01 ? 'Ctrl'
        : b1 === 0x02 ? 'Shift'
          : b1 === 0x03 ? 'Ctrl+Shift'
            : b1 === 0x04 ? 'Alt'
              : b1 === 0x08 ? 'Win'
                : `0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
    const combo = `${modName}+${keyName}`
    return { category: 'combo', target: combo, label: combo, playMode: null, count: null }
  }
  const hex = `0x${type.toString(16).toUpperCase().padStart(2, '0')}${b1.toString(16).toUpperCase().padStart(2, '0')}${b2.toString(16).toUpperCase().padStart(2, '0')}`
  return { category: 'command', target: hex, label: `功能 ${hex}`, playMode: null, count: null }
}

// ---------------------------------------------------------------------------
// Macro table (cmd 21) encoding: 16 slots, device MacroActionHeader layout
// ---------------------------------------------------------------------------
interface MacroEventStep {
  delay: number
  flags: number
  keyCode: number
}

function encodeMacroStep(key: string, isMouse: boolean, isDown: boolean): { flags: number; keyCode: number } | null {
  if (isMouse || MOUSE_BY_NAME.has(key)) {
    const mask = MOUSE_BY_NAME.get(key)
    if (mask === undefined) return null
    return { flags: 0x01 | (isDown ? 0x80 : 0), keyCode: mask }
  }
  const modifier = MODIFIER_BITS.get(key.toUpperCase())
  if (modifier !== undefined) return { flags: 0x09 | (isDown ? 0x80 : 0), keyCode: modifier }
  const usage = tryUsage(key)
  if (usage !== null) return { flags: 0x0a | (isDown ? 0x80 : 0), keyCode: usage }
  return null
}

/**
 * Pack all 16 macro slots exactly like S99Keymap.EncodeMacros.
 * Each `macros` element: { entries: [{ key, isDown, isMouse, delayMs }] }.
 * Empty macros carry only an address (no ActionHeader).
 */
export function encodeMacros(macrosElement: unknown): Uint8Array {
  const macros: MacroEventStep[][] = []
  if (Array.isArray(macrosElement)) {
    for (const macroEl of macrosElement) {
      const events: MacroEventStep[] = []
      if (macroEl && typeof macroEl === 'object' && !Array.isArray(macroEl)) {
        const entries = (macroEl as Json).entries
        if (Array.isArray(entries)) {
          for (const entry of entries) {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
            const item = entry as Json
            const key = typeof item.key === 'string' ? item.key : ''
            if (!key.trim()) continue
            const isDown = typeof item.isDown === 'boolean' ? item.isDown : true
            const isMouse = typeof item.isMouse === 'boolean' ? item.isMouse : false
            const step = encodeMacroStep(key, isMouse, isDown)
            if (!step) continue
            const rawDelay = typeof item.delayMs === 'number' && Number.isInteger(item.delayMs) ? item.delayMs : 0
            const delay = Math.max(0, Math.min(0xffff, rawDelay))
            events.push({ delay, flags: step.flags, keyCode: step.keyCode })
          }
        }
      }
      macros.push(events)
    }
  }
  while (macros.length < S99_MACRO_SLOT_COUNT) macros.push([])
  if (macros.length > S99_MACRO_SLOT_COUNT) macros.length = S99_MACRO_SLOT_COUNT

  const macroCount = macros.length
  const totalEvents = macros.reduce((sum, m) => sum + m.length, 0)
  // Device useLen counts ActionHeaders for all macros (empty included); body skips empty macros.
  const useLen = 16 + 2 * macroCount + 4 * macroCount + 4 * totalEvents
  const buffer: number[] = []
  const u16 = (v: number): void => {
    buffer.push(v & 0xff, (v >> 8) & 0xff)
  }
  u16(0x55aa)
  u16(useLen)
  u16(macroCount)
  for (let i = 0; i < 10; i++) buffer.push(0)

  const addressPos = buffer.length
  for (let i = 0; i < macroCount; i++) buffer.push(0, 0)
  let actionIndex = 16 + 2 * macroCount
  for (let i = 0; i < macroCount; i++) {
    const events = macros[i]
    buffer[addressPos + i * 2] = actionIndex & 0xff
    buffer[addressPos + i * 2 + 1] = (actionIndex >> 8) & 0xff
    if (events.length === 0) continue
    // MacroActionHeader = 4 bytes: Action_Num_l = size & 0xffff, Action_Num_h = (size >> 8) & 0xffff.
    // The device firmware writes the shifted count into both u16 fields (bytes 2-3 are 0 for <256 events).
    const size = events.length
    buffer.push(size & 0xff, (size >> 8) & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff)
    for (const event of events) {
      u16(event.delay)
      buffer.push(event.flags, event.keyCode)
    }
    actionIndex += 4 + events.length * 4
  }
  return Uint8Array.from(buffer)
}
