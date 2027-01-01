import { S99_ALL_OPTIONS } from '../src/data/s99RemapOptions'
import { MACRO_NAME_MAX_LENGTH, type MacroSlot } from './config'
import type { MacroFileEntry, MacroFileItem } from './device'

const OFFICIAL_MODIFIER_BY_BIT: Record<number, string> = {
  1: 'LCtrl',
  2: 'LShift',
  4: 'LAlt',
  8: 'LWin',
  16: 'RCtrl',
  32: 'RShift',
  64: 'RAlt',
  128: 'RWin',
}

const OFFICIAL_MOUSE_BY_MASK: Record<number, string> = {
  1: '左键',
  2: '右键',
  4: '中键',
  8: '后退',
  16: '前进',
}

function officialKeyName(type: number, value: number, deviceType: number): { key: string; isMouse: boolean } | null {
  if (deviceType === 2 || type === 1) {
    const key = OFFICIAL_MOUSE_BY_MASK[value & 0xff]
    return key ? { key, isMouse: true } : null
  }
  if (type === 9) {
    const key = OFFICIAL_MODIFIER_BY_BIT[value & 0xff]
    return key ? { key, isMouse: false } : null
  }
  const option = S99_ALL_OPTIONS.find(
    (item) => item.value[0] === 0x20 && item.value[1] === 0 && item.value[2] === (value & 0xff),
  )
  return option ? { key: option.target, isMouse: false } : null
}

function officialMacroEntries(raw: Record<string, unknown>): MacroFileEntry[] {
  const content = raw.content
  if (!Array.isArray(content)) return []
  const entries: MacroFileEntry[] = []
  for (const rawEntry of content) {
    if (typeof rawEntry !== 'object' || rawEntry === null) continue
    const event = rawEntry as Record<string, unknown>
    const type = typeof event.type === 'number' ? event.type : 10
    const value = typeof event.value === 'number' ? event.value : 0
    const deviceType = typeof event.deviceType === 'number' ? event.deviceType : 1
    const mapped = officialKeyName(type, value, deviceType)
    if (!mapped) continue
    const delayRaw = typeof event.delay === 'number' && Number.isFinite(event.delay) ? event.delay : 0
    entries.push({
      key: mapped.key,
      delayMs: Math.max(0, Math.min(65530, Math.round(delayRaw))),
      isDown: event.keyStatus !== 0,
      isMouse: mapped.isMouse,
    })
  }
  return entries
}

function officialMacroPlayMode(raw: unknown): 1 | 2 | 4 {
  const mode = Number(raw)
  if (mode === 1) return 2
  if (mode === 3) return 4
  return 1
}

export interface MacroFile {
  version: 1
  macros: MacroFileItem[]
}

/**
 * Normalize macro files from the current export shape or legacy exports:
 * - current: { version: 1, macros: [{ id?, name?, playMode, count, entries: [{ key, isDown, isMouse, delayMs }] }] }
 * - array of macro objects with lower-case or legacy PascalCase fields
 */
export function normalizeMacroFile(value: unknown): MacroFileItem[] {
  let list: unknown[] = []
  if (Array.isArray(value)) list = value
  else if (typeof value === 'object' && value !== null) {
    const holder = value as { macros?: unknown; content?: unknown; mode?: unknown }
    if (Array.isArray(holder.macros)) list = holder.macros
    else if (Array.isArray(holder.content) || 'mode' in holder) list = [value]
  }
  const result: MacroFileItem[] = []
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null) continue
    const item = raw as Record<string, unknown>
    const idRaw = item.id ?? item.slot
    let id: string | undefined
    if (typeof idRaw === 'string') {
      const upper = idRaw.trim().toUpperCase()
      if (/^M([1-9]|1[0-6])$/.test(upper)) id = upper
    }
    const nameRaw = item.name ?? item.Name
    let name = typeof nameRaw === 'string' ? nameRaw.trim().slice(0, MACRO_NAME_MAX_LENGTH) : ''
    // Legacy exports stored the slot id in Name (M1..M15); treat it as a slot, not a custom name.
    if (!id && name && /^M([1-9]|1[0-6])$/i.test(name)) {
      id = name.toUpperCase()
      name = ''
    }
    const playRaw = item.playMode ?? item.LoopMode
    const playMode: 1 | 2 | 4 =
      playRaw === 2 || playRaw === 4
        ? playRaw
        : playRaw === 1
          ? 1
          : Array.isArray(item.content)
            ? officialMacroPlayMode(item.mode)
            : 1
    const countRaw = item.count ?? item.RepeatCount ?? (Array.isArray(item.content) ? item.num : undefined)
    const count = Math.max(
      1,
      Math.min(
        255,
        Math.round(typeof countRaw === 'number' && Number.isFinite(countRaw) ? countRaw : 1),
      ),
    )
    const entriesRaw = item.entries ?? item.Entries
    const entries: MacroFileEntry[] = []
    if (Array.isArray(entriesRaw)) {
      for (const entryRaw of entriesRaw) {
        if (typeof entryRaw !== 'object' || entryRaw === null) continue
        const entry = entryRaw as Record<string, unknown>
        const keyRaw = entry.key ?? entry.Key
        const key = typeof keyRaw === 'string' ? keyRaw.trim() : ''
        if (!key) continue
        const delayRaw = entry.delayMs ?? entry.DelayMs
        const delayMs = Math.max(
          0,
          Math.min(
            60000,
            Math.round(typeof delayRaw === 'number' && Number.isFinite(delayRaw) ? delayRaw : 0),
          ),
        )
        const downRaw = entry.isDown ?? entry.IsDown
        const mouseRaw = entry.isMouse ?? entry.IsMouse
        entries.push({
          key,
          delayMs,
          isDown: typeof downRaw === 'boolean' ? downRaw : true,
          isMouse: typeof mouseRaw === 'boolean' ? mouseRaw : false,
        })
      }
    } else if (Array.isArray(item.content)) {
      // Device S99 export: { name, mode, num, delay, content: [{ delay, deviceType, keyStatus, type, value }] }
      entries.push(...officialMacroEntries(item))
    }
    const normalized: MacroFileItem = { playMode, count, entries }
    if (id) normalized.id = id
    if (name) normalized.name = name
    result.push(normalized)
  }
  return result
}

/** Build the on-disk export document from the current 16 macro slots. */
export function buildMacroFile(macros: MacroSlot[]): MacroFile {
  return { version: 1, macros: normalizeMacroFile(macros) }
}
