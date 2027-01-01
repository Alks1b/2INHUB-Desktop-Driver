import type { KeyBinding } from '@shared/config'

import { S99_ALL_OPTIONS } from '@/data/s99RemapOptions'

/**
 * S99「高级键」。
 *
 * S99 驱动 对胜威 (static control) 机型没有单独的高级键命令，而是把高级键直接写成
 * 标准的 3 字节键位表值（与改键共用 cmd 9/39）：
 *   - 火力键：0x14 + 点击间隔(ms) + 点击次数(0 = 按住持续连发)
 *   - 组合键：0x20 + 修饰键位掩码 + HID usage（S99 仅提供 Ctrl / Shift / Alt 三选一）
 */

export const ADVANCED_MODIFIERS: { bit: number; label: string }[] = [
  { bit: 0x01, label: 'Ctrl' },
  { bit: 0x02, label: 'Shift' },
  { bit: 0x04, label: 'Alt' },
]

export interface AdvancedFire {
  kind: 'fire'
  delay: number
  count: number
}

export interface AdvancedCombo {
  kind: 'combo'
  mod: number
  usage: number
  keyLabel: string
}

export type AdvancedKey = AdvancedFire | AdvancedCombo

export interface ComboKeyOption {
  target: string
  label: string
  usage: number
}

/** 组合键可选的目标键：设备基础键里所有普通 HID 键 [0x20, 0, usage]。 */
export const COMBO_KEY_OPTIONS: ComboKeyOption[] = (() => {
  const seen = new Set<number>()
  const out: ComboKeyOption[] = []
  for (const option of S99_ALL_OPTIONS) {
    if (option.category !== 'keyboard') continue
    const [type, mods, usage] = option.value
    if (type !== 0x20 || mods !== 0 || usage === 0) continue
    if (seen.has(usage)) continue
    seen.add(usage)
    out.push({ target: option.target, label: option.label, usage })
  }
  return out
})()

export function clampFireDelay(value: number): number {
  return Math.max(3, Math.min(255, Math.round(Number.isFinite(value) ? value : 100)))
}

export function clampFireCount(value: number): number {
  // S99 火力键次数输入框范围为 0–3（0 = 按住持续连发）。
  return Math.max(0, Math.min(3, Math.round(Number.isFinite(value) ? value : 0)))
}

export function fireBinding(delay: number, count: number): KeyBinding {
  const d = clampFireDelay(delay)
  const c = clampFireCount(count)
  return {
    category: 'combo',
    target: `fire-${d}-${c}`,
    label: c === 0 ? `火力键 · 间隔 ${d}ms · 持续` : `火力键 · 间隔 ${d}ms × ${c}`,
    value: [0x14, d, c],
  }
}

const MODIFIER_LABEL: Record<number, string> = {
  0x01: 'Ctrl',
  0x02: 'Shift',
  0x04: 'Alt',
  0x08: 'Win',
  0x10: 'Ctrl',
  0x20: 'Shift',
  0x40: 'Alt',
  0x80: 'Win',
}

export function comboModifierLabel(mask: number): string {
  if (MODIFIER_LABEL[mask]) return MODIFIER_LABEL[mask]
  const parts: string[] = []
  if (mask & 0x01) parts.push('Ctrl')
  if (mask & 0x02) parts.push('Shift')
  if (mask & 0x04) parts.push('Alt')
  if (mask & 0x08) parts.push('Win')
  return parts.length > 0 ? parts.join(' + ') : `0x${mask.toString(16).padStart(2, '0')}`
}

const normalizedComboName = (name: string) => name.replace(/\s+/g, '').toLowerCase()

const COMBO_OPTION_BY_NAME = new Map(
  COMBO_KEY_OPTIONS.map((option) => [normalizedComboName(option.target), option]),
)

/** 键盘按键规范键名 → 设备组合键目标选项（兼容 Num* / Num * 等空格差异）。 */
export function comboOptionForTargetName(name: string): ComboKeyOption | null {
  return COMBO_OPTION_BY_NAME.get(normalizedComboName(name)) ?? null
}

export function comboBinding(mod: number, option: ComboKeyOption): KeyBinding {
  return {
    category: 'combo',
    target: `combo-${mod}-${option.usage}`,
    label: `${comboModifierLabel(mod)} + ${option.label}`,
    value: [0x20, mod & 0xff, option.usage & 0xff],
  }
}

export function isFireBinding(binding: KeyBinding | undefined | null): boolean {
  return binding?.value?.[0] === 0x14
}

const OFFICIAL_CODE_KEYS = new Set(
  S99_ALL_OPTIONS.map((option) => option.value.join(',')),
)

export function isComboBinding(binding: KeyBinding | undefined | null): boolean {
  const value = binding?.value
  if (!value || value.length !== 3) return false
  // 设备改键里的办公键/修饰键也使用 0x20 开头（办公键为 [32,16,usage]、修饰键为 [32,bits,0]）；
  // 只有不属于设备选项表的 [0x20, modMask, usage] 才是高级键里的组合键。
  if (value[0] !== 0x20 || value[1] === 0 || value[2] === 0) return false
  if (value.join(',') && OFFICIAL_CODE_KEYS.has(value.join(','))) return false
  if (
    binding?.category === 'command' ||
    binding?.category === 'media' ||
    binding?.category === 'mouse' ||
    binding?.category === 'macro'
  ) {
    return false
  }
  return true
}

export function isAdvancedBinding(binding: KeyBinding | undefined | null): boolean {
  return isFireBinding(binding) || isComboBinding(binding)
}

export function parseAdvancedBinding(binding: KeyBinding | undefined | null): AdvancedKey | null {
  const value = binding?.value
  if (!value || value.length !== 3) return null
  if (value[0] === 0x14) {
    // 设备键盘把火力键「持续」存成 0xFF，这里统一还原为 UI 的 0；其余值保留原始字节，
    // 编辑/保存时再按设备范围钳制。
    return { kind: 'fire', delay: value[1], count: value[2] === 0xff ? 0 : value[2] }
  }
  if (value[0] === 0x20 && value[1] !== 0) {
    if (!isComboBinding(binding)) return null
    const option = COMBO_KEY_OPTIONS.find((item) => item.usage === value[2])
    return {
      kind: 'combo',
      mod: value[1],
      usage: value[2],
      keyLabel: option?.label ?? `HID 0x${value[2].toString(16).padStart(2, '0').toUpperCase()}`,
    }
  }
  return null
}

export function advancedLabel(binding: KeyBinding): string {
  const parsed = parseAdvancedBinding(binding)
  if (!parsed) return binding.label || binding.target
  if (parsed.kind === 'fire') {
    return parsed.count === 0
      ? `火力键 · 间隔 ${parsed.delay}ms · 持续`
      : `火力键 · 间隔 ${parsed.delay}ms × ${parsed.count}`
  }
  return `${comboModifierLabel(parsed.mod)} + ${parsed.keyLabel}`
}