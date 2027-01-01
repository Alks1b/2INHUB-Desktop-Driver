import type { MacroSlot } from '@shared/config'

import { KEYS } from './catalog'
import { macroStepKeyUsage, normalizeKeyLabel } from './remap'

/**
 * 宏预览专用映射：把宏动作里的键名解析成键盘布局上的 keyId。
 * 只用于界面高亮，不参与按键指派/绑定逻辑。
 */
const KEY_ID_BY_NAME: Record<string, string> = {}

function nameKey(name: string): string {
  return normalizeKeyLabel(name).toLowerCase()
}

for (const key of KEYS) {
  // 主 Enter 与小键盘 Enter 在布局里都叫 Enter，按横坐标区分。
  if (key.raw === 'Enter' && key.x > 15) {
    KEY_ID_BY_NAME[nameKey('Num Enter')] = key.id
    KEY_ID_BY_NAME['numenter'] = key.id
    continue
  }
  KEY_ID_BY_NAME[nameKey(key.raw)] = key.id
  KEY_ID_BY_NAME[key.raw.trim().toLowerCase()] = key.id
  if (key.raw === 'Enter') {
    KEY_ID_BY_NAME['numenter'] = key.id
  }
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
for (const key of KEYS) {
  for (const alias of EXTRA_ALIASES[key.raw] ?? []) {
    const normalized = nameKey(alias)
    if (!(normalized in KEY_ID_BY_NAME)) KEY_ID_BY_NAME[normalized] = key.id
  }
}

/** 宏动作键名 → 98 键布局 keyId；鼠标动作或布局上没有的键返回 null。 */
export function macroKeyToKeyId(keyName: string): string | null {
  const raw = keyName.trim()
  if (!raw) return null
  return KEY_ID_BY_NAME[nameKey(raw)] ?? KEY_ID_BY_NAME[raw.toLowerCase()] ?? null
}

/** 宏动作涉及的键在键盘上的顺序（1 起始，只标记第一次出现）。 */
export function macroPreviewTrail(macro: Pick<MacroSlot, 'entries'>): Record<string, number> {
  const out: Record<string, number> = {}
  let order = 0
  for (const entry of macro.entries) {
    if (entry.isMouse) continue
    const keyId = macroKeyToKeyId(entry.key)
    if (!keyId || keyId in out) continue
    order += 1
    out[keyId] = order
  }
  return out
}

/** 检查宏是否可以发送：不可识别的动作键、没有按下动作。 */
export function validateMacro(macro: Pick<MacroSlot, 'entries'>): string[] {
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