/**
 * K108 PRO key / macro code mapping.
 * Protocol reverse-engineered from the Bansun K108 PRO DeviceDriver:
 * keymap slots are 4 bytes at key_index*4 inside a 576-byte table:
 *   keyboard/combo : [0x02, modifierMask, hidUsage, 0x00]
 *   mouse          : [0x01, wordLo, wordHi, 0x00] (0x0101 left, 0x0201 right, 0x0401 middle ...)
 *   media/quick    : [0x03, consumerCode, 0x00, 0x00]
 *   macro          : [0x06, macroIndex0, playbackMode, repeatCount]
 *   disabled       : [0x05, 0x03, 0x00, 0x00]
 */

export interface K108ModelKey {
  code: string
  label: string
  ledIndex?: number
  hidUsage?: number
}

const DEBUG_KEY_LABELS: Record<string, string> = {
  PRINT: 'Print',
  SCROOL: 'ScrollLk',
  pause: 'Pause',
  Num: 'NumLock',
  '//': 'Num /',
  '*': 'Num*',
  '-': 'Num-',
  '+': 'Num+',
  '~`': '`',
  '!1': '1',
  '@2': '2',
  '#3': '3',
  '$4': '4',
  '%5': '5',
  '^6': '6',
  '&7': '7',
  '*8': '8',
  '(9': '9',
  ')0': '0',
  '_-': '-',
  '+=': '=',
  '{[': '[',
  '}}': ']',
  '|\\': '\\',
  ':;': ';',
  '"\'': "'",
  ',<': ',',
  '.>': '.',
  '/?': '/',
  insert: 'Insert',
  home: 'Home',
  'page up': 'PgUp',
  del: 'Delete',
  end: 'End',
  'page down': 'PgDn',
  CapsLock: 'CapsLock',
  Shift_L: 'LShift',
  Shift_R: 'RShift',
  Ctrl_L: 'LCtrl',
  Ctrl_R: 'RCtrl',
  Win_L: 'LWin',
  Alt_L: 'LAlt',
  Alt_R: 'RAlt',
  Fn: 'FN',
  APP: 'App',
  '↑': 'Up',
  '↓': 'Down',
  '←': 'Left',
  '→': 'Right',
  Space: 'Space',
  Esc: 'Esc',
  Tab: 'Tab',
  Enter: 'Enter',
}

export const K108_KEY_USAGE: Record<string, number> = {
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
  ScrLk: 0x47,
  App: 0x65,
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
  NumLock: 0x53,
  NumLk: 0x53,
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
for (let i = 0; i < 26; i++) K108_KEY_USAGE[String.fromCharCode(65 + i)] = 0x04 + i
;['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].forEach((k, i) => {
  K108_KEY_USAGE[k] = i === 9 ? 0x27 : 0x1e + i
})
for (let i = 0; i < 12; i++) K108_KEY_USAGE[`F${i + 1}`] = 0x3a + i
for (let i = 1; i <= 9; i++) K108_KEY_USAGE[`Num${i}`] = 0x58 + i
K108_KEY_USAGE['Num0'] = 0x62

export const K108_MODIFIER_BITS: Record<string, number> = {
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

const K108_MODIFIER_USAGE: Record<string, number> = {
  LCtrl: 0xe0,
  Ctrl: 0xe0,
  左Ctrl: 0xe0,
  LShift: 0xe1,
  Shift: 0xe1,
  左Shift: 0xe1,
  LAlt: 0xe2,
  Alt: 0xe2,
  左Alt: 0xe2,
  LWin: 0xe3,
  Win: 0xe3,
  左Win: 0xe3,
  RCtrl: 0xe4,
  右Ctrl: 0xe4,
  RShift: 0xe5,
  右Shift: 0xe5,
  RAlt: 0xe6,
  右Alt: 0xe6,
  RWin: 0xe7,
  右Win: 0xe7,
}

const MODIFIER_BIT_BY_USAGE: Record<number, number> = {
  0xe0: 0x01,
  0xe1: 0x02,
  0xe2: 0x04,
  0xe3: 0x08,
  0xe4: 0x10,
  0xe5: 0x20,
  0xe6: 0x40,
  0xe7: 0x80,
}

const MODIFIER_NAME_BY_BIT: Record<number, string> = {
  0x01: 'LCtrl',
  0x02: 'LShift',
  0x04: 'LAlt',
  0x08: 'LWin',
  0x10: 'RCtrl',
  0x20: 'RShift',
  0x40: 'RAlt',
  0x80: 'RWin',
}

const USAGE_NAMES: Record<number, string> = {}
for (const [name, usage] of Object.entries(K108_KEY_USAGE)) {
  if (!(usage in USAGE_NAMES)) USAGE_NAMES[usage] = name
}

const MOUSE_SLOTS: Record<string, number[]> = {
  鼠标左键: [0x01, 0x01, 0x01, 0x00],
  左键: [0x01, 0x01, 0x01, 0x00],
  鼠标右键: [0x01, 0x01, 0x02, 0x00],
  右键: [0x01, 0x01, 0x02, 0x00],
  鼠标中键: [0x01, 0x01, 0x04, 0x00],
  中键: [0x01, 0x01, 0x04, 0x00],
  后退: [0x01, 0x01, 0x10, 0x00],
  前进: [0x01, 0x01, 0x08, 0x00],
  双击: [0x01, 0x01, 0x03, 0x00],
}

const MOUSE_NAMES_BY_HEX: Record<string, string> = {
  '01010100': '鼠标左键',
  '01010200': '鼠标右键',
  '01010400': '鼠标中键',
  '01010300': '双击',
  '01030100': '向上滚动',
  '0103ff00': '向下滚动',
  '01010800': '前进',
  '01011000': '后退',
}

const MEDIA_CODES: Record<string, number> = {
  '播放/暂停': 0xcd,
  播放: 0xcd,
  停止: 0xb7,
  上一曲: 0xb6,
  下一曲: 0xb5,
  '音量+': 0xe9,
  '音量-': 0xea,
  静音: 0xe2,
  邮件: 0x8a,
  邮箱: 0x8a,
  主页: 0x23,
  我的电脑: 0x94,
  计算器: 0x92,
  播放器: 0x83,
  '屏幕亮度+': 0x6f,
  '屏幕亮度-': 0x70,
}

const MEDIA_NAMES_BY_CODE: Record<number, string> = {
  0xcd: '播放/暂停',
  0xb7: '停止',
  0xb6: '上一曲',
  0xb5: '下一曲',
  0xe9: '音量+',
  0xea: '音量-',
  0xe2: '静音',
  0x8a: '邮件',
  0x23: '主页',
  0x94: '我的电脑',
  0x92: '计算器',
  0x83: '播放器',
  0x6f: '屏幕亮度+',
  0x70: '屏幕亮度-',
}

/** Target name -> [modifierMask, hidUsage] for K108 type-2 slot encoding. */
const COMBO_SLOTS: Record<string, [number, number]> = {
  'Ctrl+C': [0x01, 0x06],
  'Ctrl+V': [0x01, 0x19],
  'Ctrl+X': [0x01, 0x1b],
  'Ctrl+Z': [0x01, 0x1d],
  'Ctrl+A': [0x01, 0x04],
  'Ctrl+S': [0x01, 0x16],
  'Ctrl+Shift+Esc': [0x03, 0x29],
  'Shift+Tab': [0x02, 0x2b],
  'Alt+Tab': [0x04, 0x2b],
  'Alt+F4': [0x04, 0x3d],
  'Win+D': [0x08, 0x07],
  'Win+L': [0x08, 0x0f],
  'Win+E': [0x08, 0x08],
  'Win+R': [0x08, 0x15],
  关闭窗口: [0x01, 0x1a],
  切换窗口: [0x04, 0x2b],
  显示桌面: [0x08, 0x07],
  任务管理器: [0x03, 0x29],
  资源管理器: [0x08, 0x08],
  撤销: [0x01, 0x1d],
  保存: [0x01, 0x16],
  放大视图: [0x01, 0x2e],
  缩小视图: [0x01, 0x2d],
  运行命令: [0x08, 0x15],
  锁定计算机: [0x08, 0x0f],
  全选: [0x01, 0x04],
  复制: [0x01, 0x06],
  粘贴: [0x01, 0x19],
  剪切: [0x01, 0x1b],
}

export interface K108KeyMapping {
  keyIndices: number[]
  labelByIndex: Map<number, string>
  indexByLabel: Map<string, number>
  findKey(label: string): number
  labelForIndex(index: number): string
}

function normalizeLabel(label: string): string {
  const trimmed = label.trim()
  const aliases: Record<string, string> = {
    'Num*': 'Num*',
    'Num -': 'Num-',
    'Num +': 'Num+',
    'Num /': 'Num /',
    'Num .': 'Num .',
    CapsLk: 'CapsLock',
    Ins: 'Insert',
    Del: 'Delete',
    Back: 'Backspace',
    ScrLk: 'ScrollLk',
    NumLk: 'NumLock',
    Enter: 'Enter',
    SCROOL: 'ScrollLk',
    pause: 'Pause',
    insert: 'Insert',
    home: 'Home',
    'page up': 'PgUp',
    del: 'Delete',
    end: 'End',
    'page down': 'PgDn',
    Num: 'NumLock',
    '//': 'Num /',
    '*': 'Num*',
    Shift_L: 'LShift',
    Shift_R: 'RShift',
    Ctrl_L: 'LCtrl',
    Ctrl_R: 'RCtrl',
    Win_L: 'LWin',
    Alt_L: 'LAlt',
    Alt_R: 'RAlt',
    Fn: 'FN',
    APP: 'App',
    '↑': 'Up',
    '↓': 'Down',
    '←': 'Left',
    '→': 'Right',
  }
  return aliases[trimmed] ?? trimmed
}

export function canonicalK108Label(label: string): string {
  if (label === 'Enter') return 'Enter'
  return DEBUG_KEY_LABELS[label] ?? normalizeLabel(label)
}

export function createK108KeyMapping(keys: K108ModelKey[]): K108KeyMapping {
  const keyIndices: number[] = []
  const labelByIndex = new Map<number, string>()
  const indexByLabel = new Map<string, number>()
  for (const key of keys) {
    if (typeof key.ledIndex !== 'number') continue
    const index = key.ledIndex
    if (keyIndices.includes(index)) continue
    const label = canonicalK108Label(key.label || key.code)
    keyIndices.push(index)
    labelByIndex.set(index, label)
    const variants = [
      label,
      normalizeLabel(label),
      label.replace(/\s+/g, '').toLowerCase(),
      normalizeLabel(label).replace(/\s+/g, '').toLowerCase(),
    ]
    for (const variant of variants) {
      if (!indexByLabel.has(variant)) indexByLabel.set(variant, index)
    }
  }
  if (keyIndices.length === 0) {
    for (let i = 1; i <= 123; i++) keyIndices.push(i)
  }
  keyIndices.sort((a, b) => a - b)
  const findKey = (label: string): number => {
    const trimmed = label.trim()
    const direct = indexByLabel.get(trimmed) ?? indexByLabel.get(normalizeLabel(trimmed))
    if (direct !== undefined) return direct
    const compact = normalizeLabel(trimmed).replace(/\s+/g, '').toLowerCase()
    for (const [key, index] of indexByLabel) {
      if (key.replace(/\s+/g, '').toLowerCase() === compact) return index
    }
    return -1
  }
  return {
    keyIndices,
    labelByIndex,
    indexByLabel,
    findKey,
    labelForIndex(index: number): string {
      return labelByIndex.get(index) ?? `Key${index}`
    },
  }
}

export function tryK108Usage(label: string | null | undefined): number | null {
  if (!label) return null
  const direct = K108_KEY_USAGE[label.trim()]
  if (direct !== undefined) return direct
  const normalized = normalizeLabel(label)
  if (normalized in K108_KEY_USAGE) return K108_KEY_USAGE[normalized]
  const compact = normalized.replace(/\s+/g, '').toLowerCase()
  for (const [key, usage] of Object.entries(K108_KEY_USAGE)) {
    if (key.replace(/\s+/g, '').toLowerCase() === compact) return usage
  }
  return null
}

function modifierSlot(bits: number, usage = 0): Uint8Array {
  return Uint8Array.from([0x02, bits & 0xff, usage & 0xff, 0x00])
}

export function encodeK108SlotForTarget(
  target: string,
  opts: {
    category?: string
    playMode?: number
    count?: number
    macroIndex?: number
    nonEmptyMacros?: Set<number>
  } = {},
): Uint8Array | null {
  const trimmed = target.trim()
  if (!trimmed) return null

  if (opts.category === 'macro' || /^M\d+$/.test(trimmed)) {
    let index = opts.macroIndex
    if (index === undefined && /^M\d+$/.test(trimmed)) {
      index = Number.parseInt(trimmed.slice(1), 10) - 1
    }
    if (index === undefined || index < 0 || index > 99) return null
    if (opts.nonEmptyMacros && !opts.nonEmptyMacros.has(index)) return null
    const frontMode = opts.playMode ?? 1
    const frontCount = Math.max(1, Math.min(255, opts.count ?? 1))
    let mode = 0
    let repeat = 0
    if (frontMode === 2) {
      mode = 2
    } else if (frontMode === 4) {
      mode = 3
    } else if (frontCount > 1) {
      mode = 1
      repeat = frontCount
    }
    return Uint8Array.from([0x06, index & 0xff, mode, repeat])
  }

  if (opts.category === 'mouse' || trimmed in MOUSE_SLOTS) {
    const map = MOUSE_SLOTS[trimmed]
    if (!map) return null
    return Uint8Array.from(map)
  }

  if (opts.category === 'media' || trimmed in MEDIA_CODES) {
    const code = MEDIA_CODES[trimmed]
    if (code === undefined) return null
    return Uint8Array.from([0x03, code, 0x00, 0x00])
  }

  if (trimmed === '禁用按键' || trimmed === '禁用') {
    return Uint8Array.from([0x05, 0x03, 0x00, 0x00])
  }
  if (trimmed === 'FN' || trimmed === 'FN1' || trimmed === 'FN2') {
    return null
  }

  const combo = COMBO_SLOTS[trimmed]
  if (combo) return modifierSlot(combo[0], combo[1])

  // Arbitrary modifier+key combos (e.g. Ctrl+Shift+A) use the K108 type-2 slot:
  // [0x02, modifierMask, hidUsage, 0x00]. Preset named commands were handled above.
  if (trimmed.includes('+')) {
    const parts = trimmed.split('+').map((part) => part.trim()).filter(Boolean)
    let bits = 0
    const keyParts: string[] = []
    for (const part of parts) {
      const bit = K108_MODIFIER_BITS[part]
      if (bit !== undefined) bits |= bit
      else keyParts.push(part)
    }
    if (bits !== 0 && keyParts.length === 1) {
      const usage = tryK108Usage(keyParts[0])
      if (usage !== null) return modifierSlot(bits, usage)
    }
  }

  const modBits = K108_MODIFIER_BITS[trimmed]
  if (modBits !== undefined) {
    // A single modifier action is encoded as modifier mask with usage 0.
    return modifierSlot(modBits, 0)
  }

  const usage = tryK108Usage(trimmed)
  if (usage !== null) {
    if (usage >= 0xe0 && usage <= 0xe7) return modifierSlot(MODIFIER_BIT_BY_USAGE[usage], 0)
    return modifierSlot(0, usage)
  }

  return null
}

export function buildK108SlotMap(
  bindings: unknown,
  mapping: K108KeyMapping,
  skipped: string[],
  nonEmptyMacros?: Set<number>,
  emptyMacroSkipped?: string[],
): Map<number, Uint8Array> {
  const result = new Map<number, Uint8Array>()
  if (!Array.isArray(bindings)) return result
  for (const item of bindings) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    const keyLabel = typeof obj.keyLabel === 'string' ? obj.keyLabel : ''
    const target = typeof obj.target === 'string' ? obj.target : ''
    const category = typeof obj.category === 'string' ? obj.category : ''
    if (!keyLabel || !target) continue
    const keyIndex = mapping.findKey(keyLabel)
    if (keyIndex < 0) {
      skipped.push(keyLabel)
      continue
    }
    const isMacro = category === 'macro' || /^M\d+$/.test(target)
    const slot = encodeK108SlotForTarget(target, {
      category,
      playMode: typeof obj.playMode === 'number' ? obj.playMode : undefined,
      count: typeof obj.count === 'number' ? obj.count : undefined,
      nonEmptyMacros,
    })
    if (!slot) {
      if (isMacro && nonEmptyMacros && !nonEmptyMacros.has(Number.parseInt(target.slice(1), 10) - 1)) {
        emptyMacroSkipped?.push(keyLabel)
      } else {
        skipped.push(`${keyLabel}→${target}`)
      }
      continue
    }
    result.set(keyIndex, slot)
  }
  return result
}

export function buildK108ResetSlots(resetKeys: unknown, mapping: K108KeyMapping): Map<number, Uint8Array> {
  const result = new Map<number, Uint8Array>()
  if (!Array.isArray(resetKeys)) return result
  for (const item of resetKeys) {
    if (typeof item !== 'string' || !item.trim()) continue
    const keyIndex = mapping.findKey(item)
    if (keyIndex < 0) continue
    result.set(keyIndex, Uint8Array.from([0, 0, 0, 0]))
  }
  return result
}

export function buildK108KeymapTable(
  mapping: K108KeyMapping,
  slotMap: Map<number, Uint8Array>,
): Uint8Array {
  void mapping
  const table = new Uint8Array(576)
  for (const [keyIndex, slot] of slotMap) {
    const offset = keyIndex * 4
    if (offset < 0 || offset + 3 >= 574) continue
    table[offset] = slot[0] ?? 0
    table[offset + 1] = slot[1] ?? 0
    table[offset + 2] = slot[2] ?? 0
    table[offset + 3] = slot[3] ?? 0
  }
  table[574] = 0xaa
  table[575] = 0x55
  return table
}

export function buildK108EmptyKeymapTable(): Uint8Array {
  const table = new Uint8Array(576)
  table[574] = 0xaa
  table[575] = 0x55
  return table
}

/* ------------------------------------------------------------ macros */

export interface MacroTableEntry {
  name?: string
  entries?: unknown[]
}

export interface MacroTableBuild {
  table: Uint8Array
  validLen: number
  macroIndices: number[]
}

const MACRO_BLOCK_BASE = 0x190

function macroMouseDescriptor(key: string | null): { value: number } | null {
  const name = (key ?? '').trim()
  if (name === '鼠标左键' || name === '左键') return { value: 1 }
  if (name === '鼠标中键' || name === '中键') return { value: 4 }
  if (name === '鼠标右键' || name === '右键') return { value: 2 }
  return null
}

function macroUsageFor(key: string | null): number | null {
  if (!key || !key.trim()) return null
  const name = key.trim()
  if (name in K108_MODIFIER_USAGE) return K108_MODIFIER_USAGE[name]
  const usage = tryK108Usage(name)
  if (usage !== null) return usage
  const cleaned = name.replace(/^NumPad/i, 'Num')
  return tryK108Usage(cleaned)
}

/**
 * Builds the 2.4G / wired macro directory + blocks.
 * Directory at offset 0 (100 entries x 4 bytes, uint16 block offset at +0),
 * blocks start at 0x190; each block is uint16 recordCount + 6 zero bytes then
 * 4-byte records. validLen is the end of the last block (without AA55 padding).
 */
export function buildK108MacroTable(macros: unknown): MacroTableBuild {
  const slots = Array.isArray(macros) ? macros.slice(0, 15) : []
  const recordsByMacro = new Map<number, number[]>()
  for (let index = 0; index < slots.length; index++) {
    const item = slots[index]
    if (!item || typeof item !== 'object') continue
    const entries = Array.isArray((item as MacroTableEntry).entries)
      ? ((item as MacroTableEntry).entries as unknown[])
      : []
    if (entries.length === 0) continue
    const records: number[] = []
    const pushEvent = (record: number[], delayMs: number) => {
      records.push(...record)
      const delay = Math.max(10, Math.min(0xffff, Math.round(delayMs)))
      records.push(delay & 0xff, (delay >> 8) & 0xff, 0x00, 0x50)
    }
    let lastDown: { usage?: number; mouse?: { value: number } } | null = null
    let valid = true
    for (const raw of entries) {
      if (!raw || typeof raw !== 'object') continue
      const e = raw as Record<string, unknown>
      const key = typeof e.key === 'string' ? e.key : ''
      const isMouse = e.isMouse === true
      const isDown = e.isDown !== false
      const delayMs = typeof e.delayMs === 'number' && Number.isFinite(e.delayMs) ? e.delayMs : 0
      if (isMouse) {
        const desc = macroMouseDescriptor(key)
        if (!desc) {
          valid = false
          break
        }
        pushEvent([desc.value & 0xff, 0x00, 0x00, isDown ? 0x90 : 0x10], delayMs)
        lastDown = isDown ? { mouse: desc } : null
      } else {
        const usage = macroUsageFor(key)
        if (usage === null) {
          valid = false
          break
        }
        pushEvent([0x00, 0x00, usage & 0xff, isDown ? 0xb0 : 0x30], delayMs)
        lastDown = isDown ? { usage } : null
      }
    }
    if (!valid || records.length === 0) continue
    if (lastDown?.mouse) {
      pushEvent([lastDown.mouse.value & 0xff, 0x00, 0x00, 0x10], 10)
    } else if (typeof lastDown?.usage === 'number') {
      pushEvent([0x00, 0x00, lastDown.usage & 0xff, 0x30], 10)
    }
    recordsByMacro.set(index, records)
  }

  const table = new Uint8Array(400 + 8 + Math.max(0, [...recordsByMacro.values()].reduce((n, r) => n + r.length, 0)))
  let offset = MACRO_BLOCK_BASE
  for (const [index, records] of recordsByMacro) {
    const dirOffset = index * 4
    if (dirOffset + 1 < table.length) {
      table[dirOffset] = offset & 0xff
      table[dirOffset + 1] = (offset >> 8) & 0xff
    }
    const recordCount = records.length / 4
    table[offset] = recordCount & 0xff
    table[offset + 1] = (recordCount >> 8) & 0xff
    offset += 8
    for (const byte of records) table[offset++] = byte & 0xff
  }
  const validLen = offset
  return {
    table: table.subarray(0, validLen),
    validLen,
    macroIndices: [...recordsByMacro.keys()].sort((a, b) => a - b),
  }
}

/* ------------------------------------------------------------ decode */

export interface DecodedSlot {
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

function decodeSlot(bytes: Uint8Array): {
  category: string
  target: string
  label: string
  playMode?: number
  count?: number
} {
  const [b0, b1, b2, b3] = bytes
  if (b0 === 0x05 && b1 === 0x03) {
    return { category: 'command', target: '禁用按键', label: '禁用按键' }
  }
  if (b0 === 0x06) {
    const mode = b2
    let playMode = 1
    if (mode === 2) playMode = 2
    else if (mode === 3) playMode = 4
    else if (mode === 1) playMode = 1
    const count = mode === 1 ? Math.max(1, b3) : 1
    return {
      category: 'macro',
      target: `M${b1 + 1}`,
      label: `宏 ${b1 + 1}`,
      playMode,
      count,
    }
  }
  if (b0 === 0x01) {
    const hex = [b0, b1, b2, b3].map((v) => v.toString(16).padStart(2, '0')).join('')
    const name = MOUSE_NAMES_BY_HEX[hex] ?? `鼠标按键 0x${b1.toString(16)}${b2.toString(16)}`
    return { category: 'mouse', target: name, label: name }
  }
  if (b0 === 0x03) {
    const name = MEDIA_NAMES_BY_CODE[b1] ?? `多媒体 0x${b1.toString(16).toUpperCase().padStart(2, '0')}`
    return { category: 'media', target: name, label: name }
  }
  if (b0 === 0x02) {
    if (b2 === 0) {
      const name = MODIFIER_NAME_BY_BIT[b1]
      if (name) return { category: 'keyboard', target: name, label: name }
    }
    if (b1 === 0) {
      const name = USAGE_NAMES[b2] ?? `Usage 0x${b2.toString(16).toUpperCase().padStart(2, '0')}`
      return { category: 'keyboard', target: name, label: name }
    }
    const parts: string[] = []
    for (const [bit, name] of Object.entries(MODIFIER_NAME_BY_BIT)) {
      if ((b1 & Number(bit)) !== 0) parts.push(name)
    }
    parts.push(USAGE_NAMES[b2] ?? `0x${b2.toString(16).toUpperCase().padStart(2, '0')}`)
    const text = parts.join('+')
    return { category: 'combo', target: text, label: text }
  }
  const hex = [b0, b1, b2, b3].map((v) => v.toString(16).padStart(2, '0')).join('')
  return { category: 'keyboard', target: `未识别 0x${hex}`, label: `未识别 0x${hex}` }
}

export function decodeK108Table(table: Uint8Array, mapping: K108KeyMapping): DecodedSlot[] {
  const result: DecodedSlot[] = []
  if (table.length !== 576) return result
  for (const keyIndex of mapping.keyIndices) {
    const offset = keyIndex * 4
    if (offset + 3 >= 574) continue
    const bytes = table.subarray(offset, offset + 4)
    if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0) continue
    const decoded = decodeSlot(bytes)
    const keyLabel = mapping.labelForIndex(keyIndex)
    result.push({
      slot: keyIndex,
      code: `0x${Array.from(bytes).reverse().map((v) => v.toString(16).padStart(2, '0')).join('')}`,
      keyLabel,
      ...decoded,
      changed: true,
    })
  }
  return result
}
