/**
 * Xiaomi Mouse X1 macro model (pure TS, shared by backend persistence, device sync and UI).
 *
 * Dynamic macro slots (`M1..M24` ↔ device macro IDs 1..24; device accepts ids 1..32, we cap at 24):
 * the number of slots is driven by the shared storage space reported by `06:87` (total 49792 bytes)
 * and the per-macro allocation requested at creation via `06:03` (50-byte chunks, max 16384 bytes).
 * Real X1 V1012 measurements: create/delete work, size 750..16384 accepted, total space 49792 bytes.
 * Single macro limit: ≤125 actions (device UI wording) and ≤16384 packed bytes on device.
 *
 * Hardware wire layout (verified on real X1 + device `GetMacroDataBigSize` round-trip):
 * - Each action record is 3 bytes `[type, paramLo, paramHi]`:
 *   - keyboard down `type=4`, keyboard up `type=3`, `param u16` = USB HID usage (A=0x04).
 *   - mouse down `type=2`, mouse up `type=1`, `param u16` = `0xb0` 左 / `0xb1` 右 / `0xb2` 中 /
 *     `0xb3` 后退 / `0xb4` 前进 (`0xb0` confirmed via 设备 SDK round-trip; `0xb1..0xb4` from 设备 table).
 *   - delay `type=13 (0x0d)`, `param u16` = delay in ms (50ms=0x32, 30ms=0x1e confirmed via device SDK).
 * - For each UI action entry, emit action record first, then delay record (`type=13`) when `delayMs > 0`
 *   (matches device serializer order). Unused tail of each slot block is zero (`type=0` terminator).
 * - Macro button trigger tuple (`04:01`, `SetSingleButton` kinds 4..7, Device driver release ways):
 *   - 正常: `{ type: 4, code: slotNum, param1: 0, param2: 1 }` (playMode 1, count 1)
 *   - 播放完指定次数后停止: `{ type: 4, code: slotNum, param1: 0, param2: count (2..255) }` (playMode 1, count N)
 *   - 释放停止: `{ type: 5, code: slotNum, param1: 0, param2: 0 }` (playMode 4)
 *   - 按下停止: `{ type: 6, code: slotNum, param1: 0, param2: 0 }` (playMode 2)
 *   - 释放立即停止: `{ type: 7, code: slotNum, param1: 0, param2: 0 }` (playMode 7)
 */

import { describeMacroTuple, isMacroTupleType, keyUsageForLabel, labelForHidUsage, macroSlotNumberFromTuple } from './bindings'

export const MACRO_SLOT_LIMIT = 24
export const MACRO_NAME_MAX_LENGTH = 20
export const MACRO_ENTRIES_MAX = 125
/** Shared device macro storage budget (bytes, `06:87` total on real X1). */
export const MACRO_SPACE_TOTAL = 49792
/** Per-macro created allocation bounds: 50-byte chunks, max 16384 bytes (tested on real X1). */
export const MACRO_SIZE_MIN = 50
export const MACRO_SIZE_MAX = 16384
export const MACRO_WIRE_CHUNK_BYTES = 50
export const MACRO_WIRE_RECORD_BYTES = 3

export type MacroPlayMode = 1 | 2 | 4 | 7

export interface MacroMove {
  /** Relative X movement in pixels (-255..255); exactly one of dx/dy is non-zero. */
  dx: number
  /** Relative Y movement in pixels (-255..255); positive is downward (screen coordinates). */
  dy: number
}

export type MacroMoveDirection = 'up' | 'down' | 'left' | 'right'

export const MACRO_MOVE_DISTANCE_MIN = 1
export const MACRO_MOVE_DISTANCE_MAX = 255
/** Device device driver always serializes mouse movement steps with a fixed 100ms pause. */
export const MACRO_MOVE_WIRE_DELAY_MS = 100

export interface MacroEntry {
  id: string
  /** Keyboard key name (e.g. `A`, `Enter`, `LCtrl`, `-`) or mouse button name (`左键`, `后退`). */
  key: string
  /** true = 按下, false = 弹起. */
  isDown: boolean
  isMouse: boolean
  /** Delay in milliseconds before this entry fires. */
  delayMs: number
  /** Optional relative mouse-movement step (设备驱动「插入鼠标事件」). */
  move?: MacroMove
}

export interface MouseMacro {
  /** Stable slot id `M1`..`M24` (device macro id = slot number). */
  id: string
  /** Optional custom display name; omitted means the default 「宏 N」. */
  name: string
  playMode: MacroPlayMode
  count: number
  entries: MacroEntry[]
  updatedAt: number
}

export interface MacroFile {
  version: 1
  device: 'xiaomi-x1'
  macros: Array<{
    id?: string
    name?: string
    playMode: MacroPlayMode
    count: number
    entries: Array<{ key: string; isDown: boolean; isMouse: boolean; delayMs: number; move?: MacroMove }>
  }>
}

/** HID keyboard keys offered by the macro step editor (canonical keyboard-module names). */
export const MACRO_KEYS: string[] = [
  ...Array.from({ length: 26 }, (_, i) => String.fromCharCode('A'.charCodeAt(0) + i)),
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '0',
  'Enter', 'Esc', 'Backspace', 'Tab', 'Space',
  '-', '=', '[', ']', '\\', ';', "'", '`', ',', '.', '/',
  'CapsLock', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
  'Print', 'ScrollLk', 'Pause', 'Insert', 'Home', 'PageUp', 'Delete', 'End', 'PageDown',
  'Right', 'Left', 'Down', 'Up', 'NumLock',
  'Num /', 'Num *', 'Num -', 'Num +', 'Num Enter',
  'Num0', 'Num1', 'Num2', 'Num3', 'Num4', 'Num5', 'Num6', 'Num7', 'Num8', 'Num9', 'Num .',
  'LCtrl', 'LShift', 'LAlt', 'LWin', 'RCtrl', 'RShift', 'RAlt', 'RWin',
]

/** Mouse events supported by verified hardware macro sync (5 buttons; wheel omitted for new steps). */
export const MACRO_MOUSE_EVENTS: Array<{ key: string; label: string }> = [
  { key: '左键', label: '左键' },
  { key: '右键', label: '右键' },
  { key: '中键', label: '中键' },
  { key: '后退', label: '后退' },
  { key: '前进', label: '前进' },
]

export const MOUSE_ENTRY_KEYS = ['左键', '右键', '中键', '后退', '前进'] as const
export const EXTRA_MOUSE_KEYS = ['滚轮向上', '滚轮向下', '横滚向左', '横滚向右'] as const

/** UI key for the 设备驱动「释放方式」; `repeat` is playMode 1 with count > 1. */
export type MacroUiMode = 'normal' | 'release' | 'press' | 'releaseNow' | 'repeat'

export interface MacroPlayModeOption {
  key: MacroUiMode
  value: MacroPlayMode
  label: string
  hint: string
}

/**
 * 设备 Xiaomi driver「释放方式」wording (Skin/lan_cn.xml `key_set_macro_over_*`), same order
 * as `KeySetControl_MI.xml` (`keyset_macro_over_combo`). `repeat` uses type 4 + repeat count.
 */
export const MACRO_PLAY_MODES: MacroPlayModeOption[] = [
  { key: 'normal', value: 1, label: '正常', hint: '正常:按键触发一次，顺序执行一次宏动作。' },
  { key: 'release', value: 4, label: '释放停止', hint: '释放停止:按键持续触发，循环执行宏动作，直到按键释放停止执行。' },
  { key: 'press', value: 2, label: '按下停止', hint: '按下停止:按键触发一次，循环执行宏动作，直到下一次按键触发停止执行。' },
  { key: 'releaseNow', value: 7, label: '释放立即停止', hint: '释放立即停止:松开按键后立即停止宏动作。' },
  { key: 'repeat', value: 1, label: '播放完指定次数后停止', hint: '播放完指定次数停止:按键触发一次，顺序执行n次宏动作。' },
]

/** Which 设备「释放方式」a macro currently uses (repetition is playMode 1 + count > 1). */
export function macroUiMode(macro: Pick<MouseMacro, 'playMode' | 'count'>): MacroUiMode {
  if (macro.playMode === 1) return clampMacroCount(macro.count) > 1 ? 'repeat' : 'normal'
  if (macro.playMode === 4) return 'release'
  if (macro.playMode === 2) return 'press'
  return 'releaseNow'
}

/** 设备 trigger label for a macro (「播放完指定次数后停止」needs the count to tell from「正常」). */
export function macroTriggerLabel(macro: Pick<MouseMacro, 'playMode' | 'count'>): string {
  const ui = macroUiMode(macro)
  return ui === 'repeat' ? '播放完指定次数后停止' : macroModeLabel(macro.playMode)
}


export function clampMacroCount(value: number): number {
  return Math.max(1, Math.min(255, Math.round(Number.isFinite(value) ? value : 1)))
}

export function clampMacroDelay(value: number): number {
  return Math.max(0, Math.min(60000, Math.round(Number.isFinite(value) ? value : 0)))
}

/** Slot index (1-based) for `M<n>` ids, or null for other ids. */
export function macroSlotIndex(id: string): number | null {
  const m = /^M(\d{1,3})$/.exec(id.trim().toUpperCase())
  if (!m) return null
  const n = Number(m[1])
  return n >= 1 && n <= MACRO_SLOT_LIMIT ? n : null
}

/** Display name: custom name first, otherwise the firmware slot — `M1` → `宏 1`. */
export function macroDisplayName(macro: Pick<MouseMacro, 'id' | 'name'>): string {
  const trimmed = macro.name.trim()
  if (trimmed) return trimmed
  const index = macroSlotIndex(macro.id)
  return index === null ? macro.id : `宏 ${index}`
}

/** Compact name for badges: `宏1..宏8` when no custom name. */
export function macroShortName(macro: Pick<MouseMacro, 'id' | 'name'>): string {
  const trimmed = macro.name.trim()
  if (trimmed) return trimmed
  const index = macroSlotIndex(macro.id)
  return index === null ? macro.id : `宏${index}`
}

export function macroModeLabel(mode: MacroPlayMode): string {
  if (mode === 1) return '正常'
  return MACRO_PLAY_MODES.find((m) => m.value === mode && m.key !== 'repeat')?.label ?? '正常'
}

export function macroSummary(macro: MouseMacro): string {
  if (macro.entries.length === 0) return '未录制'
  const n = macro.entries.length
  const ui = macroUiMode(macro)
  if (ui === 'repeat') return `${n} 个动作 · 重复 ${clampMacroCount(macro.count)} 次`
  if (ui === 'release') return `${n} 个动作 · 释放停止`
  if (ui === 'press') return `${n} 个动作 · 按下停止`
  if (ui === 'releaseNow') return `${n} 个动作 · 释放立即停止`
  return `${n} 个动作 · 正常`
}

/** Rough playback duration for preview/status text. */
export function macroDurationMs(macro: MouseMacro): number {
  const onePass = macro.entries.reduce((sum, e) => sum + Math.max(0, e.delayMs), 0)
  const loops = macroUiMode(macro) === 'repeat' ? Math.max(1, macro.count) : 1
  return onePass * loops
}

export function clampMacroMoveDistance(value: number): number {
  const n = Number.isFinite(value) ? Math.round(value) : MACRO_MOVE_DISTANCE_MIN
  return Math.max(MACRO_MOVE_DISTANCE_MIN, Math.min(MACRO_MOVE_DISTANCE_MAX, n))
}

/** Validates/normalizes a movement vector: one axis only, magnitude 1..255. */
export function normalizeMacroMove(raw: unknown): MacroMove | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { dx?: unknown; dy?: unknown }
  const dxRaw = Number(r.dx ?? 0)
  const dyRaw = Number(r.dy ?? 0)
  if (!Number.isFinite(dxRaw) || !Number.isFinite(dyRaw)) return null
  const dx = Math.max(-MACRO_MOVE_DISTANCE_MAX, Math.min(MACRO_MOVE_DISTANCE_MAX, Math.round(dxRaw)))
  const dy = Math.max(-MACRO_MOVE_DISTANCE_MAX, Math.min(MACRO_MOVE_DISTANCE_MAX, Math.round(dyRaw)))
  if ((dx === 0 && dy === 0) || (dx !== 0 && dy !== 0)) return null
  return { dx, dy }
}

export function macroMoveFromDirection(direction: MacroMoveDirection, distance: number): MacroMove {
  const d = clampMacroMoveDistance(distance)
  if (direction === 'up') return { dx: 0, dy: -d }
  if (direction === 'down') return { dx: 0, dy: d }
  if (direction === 'left') return { dx: -d, dy: 0 }
  return { dx: d, dy: 0 }
}

export function macroMoveDirection(move: MacroMove): MacroMoveDirection {
  if (move.dx < 0) return 'left'
  if (move.dx > 0) return 'right'
  if (move.dy < 0) return 'up'
  return 'down'
}

export function macroMoveDistance(move: MacroMove): number {
  return Math.abs(move.dx || move.dy)
}

const MACRO_MOVE_KEY: Record<MacroMoveDirection, string> = {
  up: '鼠标上移',
  down: '鼠标下移',
  left: '鼠标左移',
  right: '鼠标右移',
}

export function macroMoveKey(direction: MacroMoveDirection): string {
  return MACRO_MOVE_KEY[direction]
}

export function isMacroMoveEntry(entry: Pick<MacroEntry, 'move'>): boolean {
  return Boolean(entry.move && normalizeMacroMove(entry.move))
}

/** Human label used in action cards / preview (`上移 10`, or button/key name). */
export function macroEntryDisplayLabel(entry: Pick<MacroEntry, 'key' | 'move'>): string {
  if (entry.move) {
    const move = normalizeMacroMove(entry.move)
    if (move) {
      const label = { up: '上移', down: '下移', left: '左移', right: '右移' }[macroMoveDirection(move)]
      return `${label} ${macroMoveDistance(move)}`
    }
  }
  return entry.key
}

function normalizeEntry(raw: unknown, index: number): MacroEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  const key = typeof e.key === 'string' ? e.key.trim().slice(0, 32) : ''
  if (!key) return null
  const move = normalizeMacroMove(e.move)
  if (move) {
    return {
      id: typeof e.id === 'string' && e.id ? e.id : `e-${index}-${key}`,
      key: macroMoveKey(macroMoveDirection(move)),
      isDown: true,
      isMouse: true,
      delayMs: MACRO_MOVE_WIRE_DELAY_MS,
      move,
    }
  }
  const rawDelay = e.delayMs
  const delayMs = clampMacroDelay(typeof rawDelay === 'number' ? rawDelay : Number(rawDelay ?? 0))
  return {
    id: typeof e.id === 'string' && e.id ? e.id : `e-${index}-${key}`,
    key,
    isDown: typeof e.isDown === 'boolean' ? e.isDown : true,
    isMouse: typeof e.isMouse === 'boolean' ? e.isMouse : false,
    delayMs,
  }
}

function normalizePlayMode(raw: unknown): MacroPlayMode {
  return raw === 2 || raw === 4 || raw === 7 ? raw : 1
}

/** Normalizes a macro coming from disk/import; returns null when nothing usable. */
export function normalizeMacro(raw: unknown, fallbackId: string): MouseMacro | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Record<string, unknown>
  const nameRaw = m.name ?? m.Name
  let name = typeof nameRaw === 'string' ? nameRaw.trim().slice(0, MACRO_NAME_MAX_LENGTH) : ''
  const idRaw = m.id ?? m.slot
  const id = typeof idRaw === 'string' && idRaw.trim() ? idRaw.trim().slice(0, 24) : fallbackId
  // Legacy keyboard exports put the slot id into Name (M1..M15); treat it as an id when no explicit id.
  if (/^M\d{1,2}$/i.test(name)) {
    if (!idRaw) return normalizeMacro({ ...m, id: name.toUpperCase(), name: '' }, fallbackId)
    name = ''
  }
  const entriesRaw = m.entries ?? m.Entries
  const entries: MacroEntry[] = []
  if (Array.isArray(entriesRaw)) {
    entriesRaw.slice(0, MACRO_ENTRIES_MAX).forEach((e, i) => {
      const entry = normalizeEntry(e, i)
      if (entry) entries.push(entry)
    })
  }
  return {
    id,
    name,
    playMode: normalizePlayMode(m.playMode ?? m.LoopMode),
    count: clampMacroCount(Number(m.count ?? m.RepeatCount ?? 1)),
    entries,
    updatedAt: typeof m.updatedAt === 'number' ? m.updatedAt : Date.now(),
  }
}

/** Empty slot for the dynamic macro library. */
export function createEmptyMacro(id: string, name = ''): MouseMacro {
  return { id, name, playMode: 1, count: 1, entries: [], updatedAt: Date.now() }
}

/** True when a slot has no custom name and no actions. */
export function isMacroSlotEmpty(macro: Pick<MouseMacro, 'entries' | 'name'>): boolean {
  return macro.entries.length === 0 && macro.name.trim().length === 0
}

/**
 * Normalizes a persisted list into the fixed 24-slot macro library (`M1..M24`, like the keyboard's
 * 15 fixed slots): every slot always exists — missing slots are empty placeholders (never written to
 * the device and not bindable). Items with a valid unique `M1..M24` id claim that exact slot (ids are
 * stable, gaps are kept so hardware button tuples that reference a slot number never shift);
 * remaining non-empty items fill the lowest empty placeholder slot.
 */
export function createMacroSlots(macros: MouseMacro[] = []): MouseMacro[] {
  const bySlot = new Map<number, MouseMacro>()
  const overflow: MouseMacro[] = []
  macros.forEach((m) => {
    const slot = macroSlotIndex(m.id)
    if (slot !== null && !bySlot.has(slot)) bySlot.set(slot, m)
    else overflow.push(m)
  })
  for (let slot = 1; slot <= MACRO_SLOT_LIMIT; slot++) {
    if (!bySlot.has(slot)) bySlot.set(slot, createEmptyMacro('M' + slot))
  }
  for (const m of overflow) {
    if (isMacroSlotEmpty(m)) continue
    for (let slot = 1; slot <= MACRO_SLOT_LIMIT; slot++) {
      const current = bySlot.get(slot)!
      if (isMacroSlotEmpty(current)) {
        bySlot.set(slot, { ...m, id: 'M' + slot })
        break
      }
    }
  }
  const out: MouseMacro[] = []
  for (let slot = 1; slot <= MACRO_SLOT_LIMIT; slot++) out.push({ ...bySlot.get(slot)!, id: 'M' + slot })
  return out
}

/**
 * Normalizes a persisted list into the dynamic slot library (see `createMacroSlots`).
 */
export function normalizeMacroList(raw: unknown): MouseMacro[] {
  const list = Array.isArray(raw) ? raw : []
  const parsed: MouseMacro[] = []
  list.forEach((item, index) => {
    const macro = normalizeMacro(item, 'M' + (index + 1))
    if (macro) parsed.push(macro)
  })
  return createMacroSlots(parsed)
}

/** First empty placeholder slot id in the 24-slot library (`M1..M24`), or null when all 24 slots have content. */
export function nextMacroId(existing: MouseMacro[]): string | null {
  const slot = createMacroSlots(existing).find((m) => isMacroSlotEmpty(m))
  return slot ? slot.id : null
}

/* --------------------------- Dynamic slot sizing & space --------------------------- */

export interface MacroSpaceUsage {
  /** Total storage budget reported by the device (`06:87` total). */
  total: number
  /** Sum of each non-empty slot's allocated size (wire size rounded up to 50 bytes); empty slots cost 0. */
  used: number
  free: number
  /** Number of occupied slots (has actions or a custom name); empty placeholders of the 24 fixed slots are not counted. */
  slots: number
  slotLimit: number
}

/** Physical macro allocation bytes (50-byte aligned) required for a macro; empty macros are not written (0). */
export function macroSlotSize(macro: Pick<MouseMacro, 'entries'>): number {
  if (macro.entries.length === 0) return 0
  const bytes = buildMacroWireRecords(macro).length
  if (bytes > MACRO_SIZE_MAX) throw new Error(`宏动作编码后 ${bytes} 字节，超过单宏 ${MACRO_SIZE_MAX} 字节上限`)
  return Math.max(MACRO_SIZE_MIN, Math.ceil(bytes / MACRO_WIRE_CHUNK_BYTES) * MACRO_WIRE_CHUNK_BYTES)
}

/** Safe slot size used for space accounting in the UI (unsendable/oversized macros count as 0). */
export function macroSlotSizeSafe(macro: Pick<MouseMacro, 'entries'>): number {
  try {
    return macroSlotSize(macro)
  } catch {
    return 0
  }
}

/** Current storage usage of the macro library (slot count and bytes). */
export function macroSpaceUsage(macros: MouseMacro[]): MacroSpaceUsage {
  const slots = createMacroSlots(macros)
  let used = 0
  let usedSlots = 0
  for (const m of slots) {
    if (!isMacroSlotEmpty(m)) usedSlots += 1
    used += macroSlotSizeSafe(m)
  }
  return {
    total: MACRO_SPACE_TOTAL,
    used,
    free: Math.max(0, MACRO_SPACE_TOTAL - used),
    slots: usedSlots,
    slotLimit: MACRO_SLOT_LIMIT,
  }
}

/** Builds an export document (only slots that have actions or a custom name). */
export function buildMacroFile(macros: MouseMacro[]): MacroFile {
  return {
    version: 1,
    device: 'xiaomi-x1',
    macros: macros
      .filter((m) => m.entries.length > 0 || m.name.trim())
      .map((m) => ({
        id: m.id,
        ...(m.name ? { name: m.name } : {}),
        playMode: m.playMode,
        count: m.count,
        entries: m.entries.map((e) => ({
          key: e.key,
          isDown: e.isDown,
          isMouse: e.isMouse,
          delayMs: e.delayMs,
          ...(e.move ? { move: e.move } : {}),
        })),
      })),
  }
}

/** Parses an imported file (our export shape, a bare array, or { macros: [...] }). */
export function parseMacroFile(parsed: unknown): MouseMacro[] {
  let list: unknown[] = []
  if (Array.isArray(parsed)) list = parsed
  else if (parsed && typeof parsed === 'object') {
    const holder = parsed as { macros?: unknown; Macros?: unknown }
    const inner = holder.macros ?? holder.Macros
    if (Array.isArray(inner)) list = inner
  }
  const out: MouseMacro[] = []
  const claimed = new Set<string>()
  list.forEach((item, index) => {
    const macro = normalizeMacro(item, `M${index + 1}`)
    if (!macro) return
    let id = macro.id.toUpperCase()
    // Only keep a valid M1..M24 id once; extra items get a non-slot temporary id so merge never overwrites by accident.
    if (macroSlotIndex(id) === null || claimed.has(id)) id = `EXT-${index + 1}`
    claimed.add(id)
    out.push({ ...macro, id, updatedAt: Date.now() })
  })
  return out
}

/**
 * Merge imported macros into the dynamic slot library without ever silently overwriting non-empty slots:
 * 1. Same custom/display name as an existing unused macro -> update that macro.
 * 2. Valid `M1..M24` id whose target slot is currently truly empty -> that slot.
 * 3. First truly empty unused slot (`entries.length === 0 && !name.trim()`) -> fill it.
 * 4. Otherwise (all 24 fixed slots occupied) -> skipped.
 */
export function mergeImportedMacros(
  current: MouseMacro[],
  incoming: MouseMacro[],
  stamp = Date.now().toString(36),
): { macros: MouseMacro[]; touched: string[]; skipped: number } {
  const next = createMacroSlots(current).map((macro) => ({
    ...macro,
    entries: macro.entries.map((entry) => ({ ...entry })),
  }))
  const used = new Set<string>()
  const touched: string[] = []
  let skipped = 0
  for (const item of incoming) {
    const itemName = item.name.trim()
    let slot: MouseMacro | undefined
    if (itemName) {
      slot = next.find((m) => !used.has(m.id) && m.name.trim() === itemName)
      if (!slot) {
        slot = next.find((m) => !used.has(m.id) && macroDisplayName(m) === itemName)
      }
    }
    if (!slot && macroSlotIndex(item.id) !== null) {
      const byId = next.find((m) => m.id.toUpperCase() === item.id.toUpperCase())
      if (byId && !used.has(byId.id) && isMacroSlotEmpty(byId)) slot = byId
    }
    if (!slot) slot = next.find((m) => !used.has(m.id) && isMacroSlotEmpty(m))
    if (!slot) {
      skipped += 1
      continue
    }
    const slotIndex = next.indexOf(slot)
    const slotId = slot.id
    next[slotIndex] = {
      id: slotId,
      name: itemName.slice(0, MACRO_NAME_MAX_LENGTH),
      playMode: item.playMode,
      count: clampMacroCount(item.count),
      entries: item.entries.slice(0, MACRO_ENTRIES_MAX).map((entry, index) => ({
        id: `${slotId.toLowerCase()}-imp-${stamp}-${index}`,
        key: entry.key,
        isDown: entry.isDown,
        isMouse: entry.isMouse,
        delayMs: clampMacroDelay(entry.delayMs),
        ...(entry.move ? { move: entry.move } : {}),
      })),
      updatedAt: Date.now(),
    }
    used.add(slotId)
    if (!touched.includes(slotId)) touched.push(slotId)
  }
  return { macros: createMacroSlots(next), touched, skipped }
}

/* ------------------------- Recording & key mapping (keyboard parity) ------------------------- */

/** DOM key code -> macro key label (exact alignment with keyboard module `data/remap.ts`). */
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

export function mouseButtonNameFromCode(button: number): string | null {
  switch (button) {
    case 0: return '左键'
    case 1: return '中键'
    case 2: return '右键'
    case 3: return '后退'
    case 4: return '前进'
    default: return null
  }
}

/** X1 macro mouse button wire code (`param` of type 2 down / type 1 up records). */
export function mouseMacroWireParam(key: string): number | null {
  switch (key.trim()) {
    case '左键': case '鼠标左键': return 0xb0
    case '右键': case '鼠标右键': return 0xb1
    case '中键': case '鼠标中键': return 0xb2
    case '后退': return 0xb3
    case '前进': return 0xb4
    default: return null
  }
}

function labelFromMouseMacroParam(param: number): string | null {
  if (param === 0xb0) return '左键'
  if (param === 0xb1) return '右键'
  if (param === 0xb2) return '中键'
  if (param === 0xb3) return '后退'
  if (param === 0xb4) return '前进'
  return null
}

const MODIFIER_HIDS = new Set([0xe0, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7])

/** Macro entry -> HID keyboard usage (for keyboard) or macro mouse param (for mouse); null if unknown/wheel. */
export function macroStepKeyUsage(entry: { key: string; isMouse: boolean; move?: MacroMove }): number | null {
  if (entry.move) return null
  if (entry.isMouse) return mouseMacroWireParam(entry.key)
  return keyUsageForLabel(entry.key)
}

/** Same semantics as keyboard `isMacroSendable`: non-empty, all steps known, at least one down action. */
export function isMacroSendable(macro: Pick<MouseMacro, 'entries'>): boolean {
  if (macro.entries.length === 0 || macro.entries.length > MACRO_ENTRIES_MAX) return false
  let hasDown = false
  for (const entry of macro.entries) {
    if (entry.move) {
      if (!normalizeMacroMove(entry.move)) return false
      hasDown = true
      continue
    }
    if (macroStepKeyUsage(entry) === null) return false
    if (entry.isDown) hasDown = true
  }
  return hasDown
}

/** Same semantics as keyboard `validateMacro`: lists unrecognizable steps and missing down action. */
export function validateMacroEntries(
  entries: Array<Pick<MacroEntry, 'key' | 'isMouse' | 'isDown' | 'move'>>,
): string[] {
  const issues: string[] = []
  entries.forEach((entry, index) => {
    if (entry.move) {
      if (!normalizeMacroMove(entry.move)) {
        issues.push(`第 ${index + 1} 步「鼠标移动」移动参数无效（需为单方向 1–255）`)
      }
      return
    }
    if (macroStepKeyUsage(entry) === null) {
      const why = entry.isMouse && entry.key.includes('滚') ? '滚轮动作不支持设备宏同步' : '无法发送（未识别的按键）'
      issues.push(`第 ${index + 1} 步「${entry.key}」${why}`)
    }
  })
  if (entries.length > 0 && !entries.some((e) => e.isDown || Boolean(e.move))) issues.push('缺少按下动作')
  return issues
}

/** Issues that prevent syncing this macro's action stream to X1 device macro slots. Empty slots are clearable. */
export function macroHardwareSyncIssues(macro: Pick<MouseMacro, 'entries'>): string[] {
  if (macro.entries.length === 0) return []
  const issues = validateMacroEntries(macro.entries)
  macro.entries.forEach((entry, index) => {
    if (entry.move) return
    if (entry.isMouse) return
    const usage = keyUsageForLabel(entry.key)
    if (usage !== null && MODIFIER_HIDS.has(usage)) {
      issues.push(`第 ${index + 1} 步「${entry.key}」为单独修饰键，设备宏编码暂未确认（请用组合键绑定替代）`)
    }
    if (entry.delayMs > 65535) issues.push(`第 ${index + 1} 步延时超过固件 65535ms 上限`)
  })
  if (macro.entries.length > MACRO_ENTRIES_MAX) issues.push(`动作数超过 ${MACRO_ENTRIES_MAX} 步上限`)
  return [...new Set(issues)]
}

/**
 * Hardware macro button tuple (`type 4..7`) for a slot number (1..8) and trigger mode/count.
 * - playMode 1 (正常 / 播放完指定次数后停止) -> type 4, param2 = count (1..255)
 * - playMode 4 (释放停止) -> type 5
 * - playMode 2 (按下停止) -> type 6
 * - playMode 7 (释放立即停止) -> type 7
 */
export function macroTupleForTrigger(
  slotNumber: number,
  playMode: MacroPlayMode,
  count: number,
): { type: number; code: number; param1: number; param2: number } {
  const code = Math.max(1, Math.min(MACRO_SLOT_LIMIT, Math.round(slotNumber))) & 0xff
  if (playMode === 4) return { type: 5, code, param1: 0, param2: 0 }
  if (playMode === 2) return { type: 6, code, param1: 0, param2: 0 }
  if (playMode === 7) return { type: 7, code, param1: 0, param2: 0 }
  return { type: 4, code, param1: 0, param2: clampMacroCount(count) }
}

export function macroTupleForMacro(
  macro: Pick<MouseMacro, 'id' | 'playMode' | 'count'>,
): { type: number; code: number; param1: number; param2: number } | null {
  const slot = macroSlotIndex(macro.id)
  if (slot === null) return null
  return macroTupleForTrigger(slot, macro.playMode, macro.count)
}

/** Derive `{ macroId, playMode, count }` from a hardware macro tuple (type 4/5/6/7). */
export function bindingFromHardwareTuple(type: number, code: number, param1 = 0, param2 = 0): MacroBinding | null {
  const slotNum = macroSlotNumberFromTuple(type, code, param1)
  if (slotNum === null || slotNum > MACRO_SLOT_LIMIT) return null
  if (type === 5) return { macroId: `M${slotNum}`, playMode: 4, count: 1 }
  if (type === 6) return { macroId: `M${slotNum}`, playMode: 2, count: 1 }
  if (type === 7) return { macroId: `M${slotNum}`, playMode: 7, count: 1 }
  return { macroId: `M${slotNum}`, playMode: 1, count: param2 >= 1 ? Math.min(255, param2) : 1 }
}

/**
 * Serializes macro entries into X1 3-byte wire records `[type, paramLo, paramHi]` (unpadded).
 * Action record first, then `type=13` delay record when `delayMs > 0` (device serializer order).
 */
export function buildMacroWireRecords(macro: Pick<MouseMacro, 'entries'>): number[] {
  const out: number[] = []
  for (const entry of macro.entries) {
    if (entry.move) {
      const move = normalizeMacroMove(entry.move)
      if (!move) throw new Error('宏动作「鼠标移动」参数无效')
      // Device device driver internal types 4/5 (X/Y) serialize to device records type 15 (X) / 16 (Y)
      // with signed int16 displacement; movement steps always carry a fixed 100ms delay.
      const horizontal = move.dx !== 0
      const delta = horizontal ? move.dx : move.dy
      out.push(horizontal ? 15 : 16, delta & 0xff, (delta >> 8) & 0xff)
      out.push(13, MACRO_MOVE_WIRE_DELAY_MS & 0xff, (MACRO_MOVE_WIRE_DELAY_MS >> 8) & 0xff)
      continue
    }
    if (entry.isMouse) {
      const param = mouseMacroWireParam(entry.key)
      if (param === null) throw new Error(`宏动作「${entry.key}」不支持下发到设备`)
      out.push(entry.isDown ? 2 : 1, param & 0xff, (param >> 8) & 0xff)
    } else {
      const usage = keyUsageForLabel(entry.key)
      if (usage === null || MODIFIER_HIDS.has(usage)) throw new Error(`宏按键「${entry.key}」不支持下发到设备宏`)
      out.push(entry.isDown ? 4 : 3, usage & 0xff, (usage >> 8) & 0xff)
    }
    const delayMs = clampMacroDelay(entry.delayMs)
    if (delayMs > 0) {
      out.push(13, delayMs & 0xff, (delayMs >> 8) & 0xff)
    }
  }
  if (out.length > MACRO_SIZE_MAX) {
    throw new Error(`宏动作编码后 ${out.length} 字节，超过设备单宏 ${MACRO_SIZE_MAX} 字节上限`)
  }
  return out
}

/** Packs macro into its dynamically sized slot block (`macroSlotSize`, zero-padded; throws on overflow). */
export function packMacroHardwareBlock(macro: Pick<MouseMacro, 'entries'>): number[] {
  const records = buildMacroWireRecords(macro)
  const block = new Array<number>(macroSlotSize(macro)).fill(0)
  for (let i = 0; i < records.length; i++) block[i] = records[i]
  return block
}

/**
 * Parses a hardware slot block (3-byte records until `type=0` terminator or end) back into macro
 * entries. Action + following delay records pair into one entry's `delayMs`.
 * Returns null if an unknown non-zero record type appears (so caller never silently drops custom data).
 */
export function unpackMacroHardwareBlock(block: ArrayLike<number>): MacroEntry[] | null {
  const records: Array<{ type: number; param: number }> = []
  const maxLen = Math.min(MACRO_SIZE_MAX, block.length)
  for (let off = 0; off + 3 <= maxLen; off += 3) {
    const type = block[off] & 0xff
    if (type === 0) break
    const param = ((block[off + 2] & 0xff) << 8) | (block[off + 1] & 0xff)
    if (type !== 1 && type !== 2 && type !== 3 && type !== 4 && type !== 13 && type !== 15 && type !== 16) return null
    records.push({ type, param })
  }
  const entries: MacroEntry[] = []
  for (let i = 0; i < records.length; i++) {
    const r = records[i]
    if (r.type === 13) {
      // Standalone leading delay -> attach to previous entry's tail if present, else keep as delayed next.
      if (entries.length > 0) entries[entries.length - 1].delayMs = clampMacroDelay(entries[entries.length - 1].delayMs + r.param)
      continue
    }
    if (r.type === 15 || r.type === 16) {
      const signed = r.param > 0x7fff ? r.param - 0x10000 : r.param
      if (signed === 0 || Math.abs(signed) > MACRO_MOVE_DISTANCE_MAX) return null
      const move: MacroMove = r.type === 15 ? { dx: signed, dy: 0 } : { dx: 0, dy: signed }
      let delayMs = 0
      while (i + 1 < records.length && records[i + 1].type === 13) {
        delayMs += records[i + 1].param
        i += 1
      }
      entries.push({
        id: `hw-${entries.length + 1}`,
        key: macroMoveKey(macroMoveDirection(move)),
        isDown: true,
        isMouse: true,
        delayMs: clampMacroDelay(delayMs || MACRO_MOVE_WIRE_DELAY_MS),
        move,
      })
      continue
    }
    const isMouse = r.type === 1 || r.type === 2
    const isDown = r.type === 2 || r.type === 4
    let key: string | null = null
    if (isMouse) key = labelFromMouseMacroParam(r.param)
    else key = labelForHidUsage(r.param)
    if (!key) return null
    let delayMs = 0
    while (i + 1 < records.length && records[i + 1].type === 13) {
      delayMs += records[i + 1].param
      i += 1
    }
    entries.push({
      id: `hw-${entries.length + 1}`,
      key,
      isDown,
      isMouse,
      delayMs: clampMacroDelay(delayMs),
    })
  }
  return entries
}

export function utf16leBytes(text: string): number[] {
  const out: number[] = []
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    out.push(code & 0xff, (code >> 8) & 0xff)
  }
  return out
}

export function stringFromUtf16le(bytes: ArrayLike<number>, byteLength?: number): string {
  const len = Math.min(bytes.length, byteLength ?? bytes.length)
  const units: number[] = []
  for (let i = 0; i + 1 < len; i += 2) {
    const u = (bytes[i] & 0xff) | ((bytes[i + 1] & 0xff) << 8)
    if (u === 0) break
    units.push(u)
  }
  let s = ''
  for (let i = 0; i < units.length; i += 1024) s += String.fromCharCode(...units.slice(i, i + 1024))
  return s
}

/* ----------------------- Device macro sync planning (pure) ----------------------- */

export interface DeviceMacroSlotSnapshot {
  macroId: number
  /** Allocation size requested when the slot was created (`06:83` readback). */
  byteSize: number
  name: string
  /** Variable-size block read from device (`GetMacroData` chunks, `byteSize` bytes). */
  data: number[]
}

/** Full device macro table snapshot read by `06:81/82/83/85/86/87` (`x1-device.readMacroTable`). */
export interface DeviceMacroTable {
  count: number
  macroIds: number[]
  space: { flag: number; totalBytes: number; usedBytes: number } | null
  slots: DeviceMacroSlotSnapshot[]
}

/**
 * Converts a device macro table into the local fixed 24-slot library with the DEVICE as source of truth:
 * - device slot id `1..24` maps to local `M{id}` (actions decoded from the wire block, name kept);
 * - slots not present on the device become empty placeholders, local macros missing on the device are
 *   dropped (device wins);
 * - device slots with id >24 or an undecodable data block are reported in `skipped` (that slot keeps
 *   the fallback local macro so unknown data is never silently discarded);
 * - `playMode`/`count` come from `triggers` (hardware button tuples) when provided, else fallback local.
 */
export function macrosFromDeviceTable(
  table: Pick<DeviceMacroTable, 'slots'>,
  options?: {
    triggers?: Record<string, { playMode: MacroPlayMode; count: number }>
    fallback?: MouseMacro[]
  },
): { macros: MouseMacro[]; imported: string[]; skipped: Array<{ id: string; reason: string }> } {
  const fallback = createMacroSlots(options?.fallback ?? [])
  const triggers = options?.triggers ?? {}
  const skipped: Array<{ id: string; reason: string }> = []
  const imported: string[] = []
  const out = new Map<number, MouseMacro>()
  for (const slot of table.slots) {
    const idNum = Math.round(slot.macroId)
    if (!Number.isFinite(idNum) || idNum < 1 || idNum > MACRO_SLOT_LIMIT) {
      skipped.push({ id: `M${idNum}`, reason: `设备宏槽 ${idNum} 超出本机 ${MACRO_SLOT_LIMIT} 槽上限，未导入` })
      continue
    }
    if (out.has(idNum)) continue
    const id = `M${idNum}`
    const entries = unpackMacroHardwareBlock(slot.data)
    if (entries === null) {
      skipped.push({ id, reason: '设备宏数据含无法识别的动作记录，已跳过（保留本机原内容）' })
      out.set(idNum, fallback[idNum - 1])
      continue
    }
    const name = slot.name.trim().slice(0, MACRO_NAME_MAX_LENGTH)
    if (entries.length === 0 && name.length === 0) {
      out.set(idNum, createEmptyMacro(id))
      continue
    }
    const prev = fallback[idNum - 1]
    const trigger = triggers[id]
    imported.push(id)
    out.set(idNum, {
      id,
      name,
      playMode: (trigger?.playMode ?? prev?.playMode ?? 1) as MacroPlayMode,
      count: trigger?.count ?? prev?.count ?? 1,
      entries,
      updatedAt: Date.now(),
    })
  }
  const macros: MouseMacro[] = []
  for (let slot = 1; slot <= MACRO_SLOT_LIMIT; slot++) macros.push(out.get(slot) ?? createEmptyMacro('M' + slot))
  return { macros: createMacroSlots(macros), imported, skipped }
}

export interface MacroSyncPlanSlot {
  macroId: number
  localId: string
  name: string
  dataBlock: number[] | null // null = keep device data unchanged
  writeName: boolean
  writeData: boolean
  displayName: string
  size: number
}

export interface MacroSyncPlan {
  /** Device macro ids to delete first (descending order): slots gone locally or resized. */
  deletes: number[]
  /** Device macro slots to create with an explicit allocation size (`Set 06:03`). */
  creates: Array<{ macroId: number; localId: string; size: number }>
  writes: MacroSyncPlanSlot[]
  unchanged: string[]
  skipped: Array<{ id: string; reason: string }>
  /** Total allocation bytes required by all writeable local slots vs. device budget. */
  space: { total: number; used: number }
}

/**
 * Computes the dynamic macro sync plan between the device macro table and the local library:
 * - Local `M<n>` maps to device macro ID `n` (1..24); slot ids are stable, gaps are kept.
 * - Device slots not present locally (or whose local slot is an empty macro) are deleted;
 *   missing slots or slots whose allocation size differs from the macro's wire size are
 *   (re)created with the exact required size (`06:03`).
 * - Custom name is synced; when local name is blank, existing device name is kept.
 * - Empty macros are never written to device memory (and cost 0 bytes of the space budget).
 * - Slots with unsupported steps are skipped with exact step reasons and never touched.
 */
export function planMacroSlotSync(
  deviceSlots: Array<Pick<DeviceMacroSlotSnapshot, 'macroId' | 'byteSize' | 'data' | 'name'>>,
  localMacros: MouseMacro[],
): MacroSyncPlan {
  const slots = createMacroSlots(localMacros)
  const byDeviceId = new Map(deviceSlots.map((s) => [s.macroId, s]))
  const plan: MacroSyncPlan = {
    deletes: [],
    creates: [],
    writes: [],
    unchanged: [],
    skipped: [],
    space: { total: MACRO_SPACE_TOTAL, used: 0 },
  }
  const desiredIds = new Set<number>()
  const entries: Array<{ macro: MouseMacro; slotNum: number; block: number[]; size: number }> = []
  for (const macro of slots) {
    const slotNum = macroSlotIndex(macro.id)
    if (slotNum === null) continue
    // Empty macros are never written to the device (no slot created, not counted as "unchanged");
    // a stale device slot with this id is removed by the delete pass below.
    if (macro.entries.length === 0) continue
    desiredIds.add(slotNum)
    const issues = macroHardwareSyncIssues(macro)
    if (macro.entries.length > 0 && !isMacroSendable(macro)) {
      const firstIssue = validateMacroEntries(macro.entries)[0] ?? '宏动作不可发送'
      plan.skipped.push({ id: macro.id, reason: issues.join('；') || firstIssue })
      continue
    }
    if (issues.length > 0) {
      plan.skipped.push({ id: macro.id, reason: issues.join('；') })
      continue
    }
    let block: number[]
    try {
      block = packMacroHardwareBlock(macro)
    } catch (error) {
      plan.skipped.push({ id: macro.id, reason: error instanceof Error ? error.message : String(error) })
      continue
    }
    plan.space.used += block.length
    entries.push({ macro, slotNum, block, size: block.length })
  }
  for (const s of deviceSlots) {
    if (!desiredIds.has(s.macroId)) plan.deletes.push(s.macroId)
  }
  for (const e of entries) {
    const device = byDeviceId.get(e.slotNum)
    const needsRecreate = !device || device.byteSize !== e.size
    const customName = e.macro.name.trim().slice(0, MACRO_NAME_MAX_LENGTH)
    const desiredName = customName || device?.name || 'YM00'
    const writeName = Boolean(customName) && (needsRecreate || device?.name !== desiredName)
    const writeData = needsRecreate || !sameByteArray(device?.data ?? [], e.block, e.size)
    if (needsRecreate) {
      if (device) plan.deletes.push(e.slotNum)
      plan.creates.push({ macroId: e.slotNum, localId: e.macro.id, size: e.size })
    }
    if (!writeName && !writeData) {
      plan.unchanged.push(e.macro.id)
      continue
    }
    plan.writes.push({
      macroId: e.slotNum,
      localId: e.macro.id,
      name: desiredName,
      dataBlock: writeData ? e.block : null,
      writeName,
      writeData,
      displayName: macroDisplayName(e.macro),
      size: e.size,
    })
  }
  plan.deletes.sort((a, b) => b - a)
  return plan
}

function sameByteArray(a: ArrayLike<number>, b: ArrayLike<number>, len: number): boolean {
  if (a.length < len || b.length < len) return false
  for (let i = 0; i < len; i++) {
    if ((a[i] & 0xff) !== (b[i] & 0xff)) return false
  }
  return true
}

/* ------------------------- Macro binding map helpers ------------------------- */

/** profileId (string key) -> buttonId (string key) -> binding (mirrors real hardware macro tuples). */
export interface MacroBinding {
  macroId: string
  playMode: MacroPlayMode
  count: number
}

export type MacroBindingMap = Record<string, Record<string, MacroBinding>>

export function normalizeMacroBindingMap(raw: unknown): MacroBindingMap {
  const out: MacroBindingMap = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [profileKey, perButton] of Object.entries(raw as Record<string, unknown>)) {
    if (!perButton || typeof perButton !== 'object') continue
    const inner: Record<string, MacroBinding> = {}
    for (const [buttonKey, value] of Object.entries(perButton as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const v = value as Record<string, unknown>
      const macroId = typeof v.macroId === 'string' ? v.macroId : ''
      if (!macroId) continue
      inner[buttonKey] = {
        macroId,
        playMode: v.playMode === 2 || v.playMode === 4 || v.playMode === 7 ? v.playMode : 1,
        count: clampMacroCount(Number(v.count ?? 1)),
      }
    }
    if (Object.keys(inner).length > 0) out[profileKey] = inner
  }
  return out
}

/** Derives macro bindings map for one profile from real hardware `config.buttons` tuples. */
export function macroBindingsFromButtons(
  profileId: number,
  buttons: Array<{ buttonId: number; type: number; code: number; param1: number; param2: number }>,
): Record<string, MacroBinding> {
  const out: Record<string, MacroBinding> = {}
  for (const b of buttons) {
    if (!isMacroTupleType(b.type)) continue
    const mb = bindingFromHardwareTuple(b.type, b.code, b.param1, b.param2)
    if (mb) out[String(b.buttonId)] = mb
  }
  void profileId
  return out
}

/** Removes a macro from every profile in a macro binding map. */
export function removeMacroFromBindingMap(map: MacroBindingMap, macroId: string): MacroBindingMap {
  const next: MacroBindingMap = {}
  for (const [pk, perButton] of Object.entries(map)) {
    const inner: Record<string, MacroBinding> = {}
    for (const [bk, binding] of Object.entries(perButton)) {
      if (binding.macroId !== macroId) inner[bk] = binding
    }
    if (Object.keys(inner).length > 0) next[pk] = inner
  }
  return next
}

/** Live label computed from the macro's current playMode/count, not a stale snapshot. */
export function macroBindingLabel(
  binding: Pick<MacroBinding, 'macroId' | 'playMode' | 'count'>,
  macros: MouseMacro[],
): string {
  const macro = macros.find((m) => m.id === binding.macroId)
  const name = macro ? macroDisplayName(macro) : binding.macroId
  const playMode = macro ? macro.playMode : binding.playMode
  const count = macro ? macro.count : binding.count
  if (playMode === 1) return count > 1 ? `${name} × ${count}` : name
  return `${name}（${macroModeLabel(playMode)}）`
}

/** Label for a hardware macro tuple using the local macro's latest name/playMode/count when available. */
export function macroTupleLabel(
  type: number,
  code: number,
  param1: number,
  param2: number,
  macros: MouseMacro[],
): string {
  const slotNum = macroSlotNumberFromTuple(type, code, param1)
  if (slotNum === null) return describeMacroTuple(type, (param1 << 8) | code, param2)
  const macro = macros.find((m) => macroSlotIndex(m.id) === slotNum)
  if (!macro) return describeMacroTuple(type, slotNum, type === 4 ? param2 : 0)
  const name = macroDisplayName(macro)
  if (type === 4) {
    const times = param2 >= 1 ? param2 : 1
    return times > 1 ? `${name} × ${times} 次` : name
  }
  if (type === 5) return `${name}（释放停止）`
  if (type === 6) return `${name}（按下停止）`
  if (type === 7) return `${name}（释放立即停止）`
  return name
}

export interface MacroSyncResult {
  ok: boolean
  synced: Array<{ id: string; macroId: number; wroteData: boolean; wroteName: boolean }>
  unchanged: string[]
  skipped: Array<{ id: string; reason: string }>
  updatedButtonCount: number
}

/** Stable content signature of the macro library (ignores updatedAt timestamps). */
export function macroContentSignature(list: MouseMacro[]): string {
  return JSON.stringify(
    normalizeMacroList(list).map((m) => [
      m.id,
      m.name.trim(),
      m.playMode,
      m.count,
      m.entries.map((e) => [e.key, e.isDown ? 1 : 0, e.isMouse ? 1 : 0, e.delayMs, e.move ? [e.move.dx, e.move.dy] : null]),
    ]),
  )
}
