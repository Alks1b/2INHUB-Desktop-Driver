import type { MacroSlot } from '@shared/config'

import { catalogFor } from './catalog'
import { macroStepKeyUsage, normalizeKeyLabel } from './remap'

/**
 * 宏预览专用映射：把宏动作里的键名解析成键盘布局上的 keyId。
 * 只用于界面高亮，不参与按键指派/绑定逻辑。
 */
const keyIdByNameCache = new Map<string, Record<string, string>>()

function nameKey(name: string): string {
  return normalizeKeyLabel(name).toLowerCase()
}

function keyIdByNameFor(modelKey?: string | null): Record<string, string> {
  const key = catalogFor(modelKey ?? undefined).key
  const cached = keyIdByNameCache.get(key)
  if (cached) return cached
  const map: Record<string, string> = {}
  for (const item of catalogFor(key).keys) {
    // 主 Enter 与小键盘 Enter 在布局里都叫 Enter，按横坐标区分。
    if (item.raw === 'Enter' && item.x > 15) {
      map[nameKey('Num Enter')] = item.id
      map['numenter'] = item.id
      continue
    }
    map[nameKey(item.raw)] = item.id
    map[item.raw.trim().toLowerCase()] = item.id
    if (item.raw === 'Enter') {
      map['numenter'] = item.id
    }
  }
  keyIdByNameCache.set(key, map)
  return map
}

// 宏内部键名（keyNameFromCode / 固件）与布局 raw 的少量差异。
const EXTRA_ALIASES: Record<string, string[]> = {
  LCtrl: ['Ctrl', '左Ctrl'],
  RCtrl: ['右Ctrl'],
  LShift: ['Shift', '左Shift'],
  RShift: ['右Shift'],
  LAlt: ['Alt', '左Alt'],
  RAlt: ['右Alt'],
  LWin: ['Win', '左Win'],
  RWin: ['右Win'],
  CapsLock: ['CapsLk'],
  Backspace: ['Back'],
  Insert: ['Ins'],
  Delete: ['Del'],
  PgUp: ['PageUp'],
  PgDn: ['PageDown'],
  NumEnter: ['Num Enter'],
  'Num Enter': ['NumEnter'],
  ScrollLk: ['ScrLk', 'ScrollLock'],
  Print: ['PrintScreen'],
}
function ensureExtraAliases(modelKey?: string | null): Record<string, string> {
  const map = keyIdByNameFor(modelKey)
  const holder = map as Record<string, string> & { __aliases?: boolean }
  if (holder.__aliases) return map
  for (const item of catalogFor(modelKey).keys) {
    for (const alias of EXTRA_ALIASES[item.raw] ?? []) {
      const normalized = nameKey(alias)
      if (!(normalized in map)) map[normalized] = item.id
    }
  }
  holder.__aliases = true
  return map
}

/** 宏动作键名 → 当前布局 keyId；鼠标动作或布局上没有的键返回 null。 */
export function macroKeyToKeyId(keyName: string, modelKey?: string | null): string | null {
  const raw = keyName.trim()
  if (!raw) return null
  const map = ensureExtraAliases(modelKey)
  return map[nameKey(raw)] ?? map[raw.toLowerCase()] ?? null
}

/** 宏动作涉及的键在键盘上的顺序（1 起始，只标记第一次出现）。 */
export function macroPreviewTrail(macro: Pick<MacroSlot, 'entries'>, modelKey?: string | null): Record<string, number> {
  const out: Record<string, number> = {}
  let order = 0
  for (const entry of macro.entries) {
    if (entry.isMouse) continue
    const keyId = macroKeyToKeyId(entry.key, modelKey)
    if (!keyId || keyId in out) continue
    order += 1
    out[keyId] = order
  }
  return out
}

/** 检查宏是否可以发送：不可识别的动作键、没有按下动作。 */
export function validateMacro(macro: Pick<MacroSlot, 'entries'>, _modelKey?: string | null): string[] {
  const issues: string[] = []
  let hasDown = false
  macro.entries.forEach((entry, index) => {
    if (macroStepKeyUsage(entry) === null) {
      issues.push(`第 ${index + 1} 步「${entry.key}」无法发送`)
    }
    if (entry.isDown) hasDown = true
  })
  if (macro.entries.length > 0 && !hasDown) issues.push('缺少按下动作')
  return issues
}