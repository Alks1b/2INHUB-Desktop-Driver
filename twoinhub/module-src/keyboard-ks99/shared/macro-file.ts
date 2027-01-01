import { MACRO_NAME_MAX_LENGTH, type MacroSlot } from './config'
import type { MacroFileEntry, MacroFileItem } from './device'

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
    const holder = value as { macros?: unknown }
    if (Array.isArray(holder.macros)) list = holder.macros
  }
  const result: MacroFileItem[] = []
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null) continue
    const item = raw as Record<string, unknown>
    const idRaw = item.id ?? item.slot
    let id: string | undefined
    if (typeof idRaw === 'string') {
      const upper = idRaw.trim().toUpperCase()
      if (/^M([1-9]|1[0-5])$/.test(upper)) id = upper
    }
    const nameRaw = item.name ?? item.Name
    let name = typeof nameRaw === 'string' ? nameRaw.trim().slice(0, MACRO_NAME_MAX_LENGTH) : ''
    // Legacy exports stored the slot id in Name (M1..M15); treat it as a slot, not a custom name.
    if (!id && name && /^M([1-9]|1[0-5])$/i.test(name)) {
      id = name.toUpperCase()
      name = ''
    }
    const playRaw = item.playMode ?? item.LoopMode
    const playMode: 1 | 2 | 4 = playRaw === 2 || playRaw === 4 ? playRaw : 1
    const countRaw = item.count ?? item.RepeatCount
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
    }
    const normalized: MacroFileItem = { playMode, count, entries }
    if (id) normalized.id = id
    if (name) normalized.name = name
    result.push(normalized)
  }
  return result
}

/** Build the on-disk export document from the current 15 macro slots. */
export function buildMacroFile(macros: MacroSlot[]): MacroFile {
  return { version: 1, macros: normalizeMacroFile(macros) }
}
