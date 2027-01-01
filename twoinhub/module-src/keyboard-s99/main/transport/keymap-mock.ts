import type { KeymapLayerTable, KeymapSlotRecord, KeymapApplyRequest } from '@shared/device'
import type { BindingCategory, MacroSlot } from '@shared/config'
import { KEYBOARD_KEY_SLOTS } from '@shared/keyboard-layout'

import {
  S99_ALL_OPTIONS,
  S99_REMAP_VALUE_BY_TARGET,
  type S99RemapValue,
} from '../../src/data/s99RemapOptions'

/**
 * Pure-TS mirror of the S99 Node backend keymap codec for MockTransport：
 * 2 层（默认 / FN）、128 槽 × 3 字节（384B）、设备 3 字节键值表。
 * 让无硬件预览也能完整走通设备功能库的写入与读回。
 */

const SLOT_COUNT = 128
const TABLE_LENGTH = SLOT_COUNT * 3
const LAYER_COUNT = 2

interface LayoutKey {
  index: number
  keyId: string
  raw: string
  label: string
  led: number
}

function keyLabelFor(raw: string, led: number): string {
  if (raw === 'Enter' && led > 100) return 'Num Enter'
  return raw
}

const LAYOUT_KEYS: LayoutKey[] = KEYBOARD_KEY_SLOTS.map(([raw, , , , , led], index) => ({
  index,
  keyId: `k${index}`,
  raw,
  label: keyLabelFor(raw, led),
  led,
}))

const NORMALIZE_TARGET: Record<string, string> = {
  'Num*': 'Num *',
  'Num-': 'Num -',
  'Num+': 'Num +',
  'Num/': 'Num /',
  'Num.': 'Num .',
}

function canonicalBasicTarget(key: LayoutKey): string {
  if (key.raw === 'FN' || key.raw === 'Fn') return 'FN'
  if (key.raw === 'Enter' && key.led > 100) return 'Num Enter'
  return NORMALIZE_TARGET[key.raw] ?? key.raw
}

function valueFromTarget(target: string): S99RemapValue | undefined {
  return S99_REMAP_VALUE_BY_TARGET[target.trim()]
}

function writeValue(table: number[], slot: number, value: S99RemapValue): void {
  if (slot < 0 || slot >= SLOT_COUNT) return
  table[slot * 3] = value[0] & 0xff
  table[slot * 3 + 1] = value[1] & 0xff
  table[slot * 3 + 2] = value[2] & 0xff
}

function readValue(table: number[], slot: number): S99RemapValue {
  const o = slot * 3
  return [table[o] & 0xff, table[o + 1] & 0xff, table[o + 2] & 0xff]
}

function buildDefaultMainTable(): number[] {
  const table = new Array<number>(TABLE_LENGTH).fill(0)
  for (let slot = 0; slot < SLOT_COUNT; slot++) table[slot * 3] = 0x20
  for (const key of LAYOUT_KEYS) {
    const value = valueFromTarget(canonicalBasicTarget(key)) ?? [0x20, 0, 0]
    writeValue(table, key.led, value)
  }
  return table
}

const FN_DEFAULT_TARGETS = [
  '我的电脑',
  '主页',
  '计算器',
  '播放器',
  '上一曲',
  '下一曲',
  '播放/暂停',
  '停止播放',
  '静音',
  '音量-',
  '音量+',
  '邮件',
]

function buildDefaultFnTable(): number[] {
  const table = new Array<number>(TABLE_LENGTH).fill(0)
  FN_DEFAULT_TARGETS.forEach((target, index) => {
    const value = valueFromTarget(target)
    if (value) writeValue(table, index + 1, value)
  })
  return table
}

const DEFAULT_TABLES: number[][] = [buildDefaultMainTable(), buildDefaultFnTable()]

const OPTION_BY_CODE = new Map<number, { category: BindingCategory; target: string; label: string }>()
for (const option of S99_ALL_OPTIONS) {
  const [b0, b1, b2] = option.value
  OPTION_BY_CODE.set((b0 << 16) | (b1 << 8) | b2, {
    category: option.category,
    target: option.target,
    label: option.label,
  })
}

const SLOT_BY_KEY_ID = new Map<string, number>(LAYOUT_KEYS.map((key) => [key.keyId, key.led]))

function normalizeLabel(label: string): string {
  return label.replace(/\s+/g, '').toLowerCase()
}

const SLOT_BY_LABEL = new Map<string, number>()
for (const key of LAYOUT_KEYS) {
  SLOT_BY_LABEL.set(normalizeLabel(key.raw), key.led)
  SLOT_BY_LABEL.set(normalizeLabel(key.label), key.led)
}

function decodeBytes(bytes: S99RemapValue): {
  category: BindingCategory
  target: string
  label: string
  playMode?: number
  count?: number
} {
  const [b0, b1, b2] = bytes
  const official = OPTION_BY_CODE.get((b0 << 16) | (b1 << 8) | b2)
  if (official) return { ...official }
  const codeHex = `${b0.toString(16).padStart(2, '0')}${b1.toString(16).padStart(2, '0')}${b2.toString(16).padStart(2, '0')}`
  if (b0 === 0x71) {
    const index = Math.max(0, Math.min(15, b1))
    return {
      category: 'macro',
      target: `M${index + 1}`,
      label: `宏 ${index + 1}`,
      playMode: 1,
      count: Math.max(1, b2),
    }
  }
  if (b0 === 0x70) {
    const index = Math.max(0, Math.min(15, b1))
    return {
      category: 'macro',
      target: `M${index + 1}`,
      label: `宏 ${index + 1}`,
      playMode: b2 === 3 ? 4 : 2,
      count: 1,
    }
  }
  if (b0 === 0x14) {
    return {
      category: 'combo',
      target: `fire-${b1}-${b2}`,
      label: b2 === 0 ? `火力键 · 间隔 ${b1}ms · 持续` : `火力键 · 间隔 ${b1}ms × ${b2}`,
    }
  }
  if (b0 === 0x20 && b1 !== 0 && b2 !== 0) {
    const modName = b1 === 0x01 ? 'Ctrl' : b1 === 0x02 ? 'Shift' : b1 === 0x04 ? 'Alt' : b1 === 0x08 ? 'Win' : `0x${b1.toString(16).padStart(2, '0')}`
    const keyOption = S99_ALL_OPTIONS.find((option) => option.value[0] === 0x20 && option.value[1] === 0 && option.value[2] === b2)
    const keyName = keyOption?.label ?? `HID 0x${b2.toString(16).padStart(2, '0').toUpperCase()}`
    return {
      category: 'combo',
      target: `combo-${b1}-${b2}`,
      label: `${modName} + ${keyName}`,
    }
  }
  return {
    category: 'command',
    target: `0x${codeHex.toUpperCase()}`,
    label: `功能 0x${codeHex.toUpperCase()}`,
  }
}

function bytesToHex(bytes: number[]): string {
  return bytes.map((b) => (b & 0xff).toString(16).padStart(2, '0')).join('')
}

function isSelfBinding(keyLabel: string, category: string, target: string): boolean {
  return (
    category === 'keyboard' &&
    keyLabel.trim().length > 0 &&
    keyLabel.trim().toLowerCase() === target.trim().toLowerCase()
  )
}

export function decodeLayerTable(layer: number, table: number[]): KeymapLayerTable {
  const defaults = DEFAULT_TABLES[layer] ?? DEFAULT_TABLES[0]
  const slots: KeymapSlotRecord[] = []
  for (const key of LAYOUT_KEYS) {
    const actual = readValue(table, key.led)
    const initial = readValue(defaults, key.led)
    if (actual[0] === initial[0] && actual[1] === initial[1] && actual[2] === initial[2]) continue
    const decoded = decodeBytes(actual)
    if (isSelfBinding(key.label, decoded.category, decoded.target)) continue
    const record: KeymapSlotRecord = {
      slot: key.led,
      code: `0x${actual.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`,
      keyLabel: key.label,
      category: decoded.category,
      target: decoded.target,
      label: decoded.label,
      changed: true,
    }
    if (decoded.playMode !== undefined) record.playMode = decoded.playMode
    if (decoded.count !== undefined) record.count = decoded.count
    slots.push(record)
  }
  return { layer, table: bytesToHex(table), slots }
}

function slotForKey(keyId: string | undefined, keyLabel: string | undefined): number | null {
  if (keyId) {
    const byId = SLOT_BY_KEY_ID.get(keyId.trim())
    if (byId !== undefined) return byId
  }
  if (!keyLabel) return null
  const byLabel = SLOT_BY_LABEL.get(normalizeLabel(keyLabel))
  return byLabel ?? null
}

function encodeBinding(
  binding: KeymapApplyRequest['bindings'][number],
  macros: MacroSlot[],
): { value?: S99RemapValue; skipReason?: 'empty-macro' | 'unsupported' } {
  const target = (binding.target ?? '').trim()
  const label = (binding.label ?? '').trim()
  const isMacro = binding.category === 'macro' || /^M([1-9]|1[0-6])$/.test(target)
  if (isMacro) {
    const match = /^M([1-9]|1[0-6])$/.exec(target)
    if (!match) return { skipReason: 'unsupported' }
    const index = Number(match[1]) - 1
    const macro = macros.find((item) => item.id === target)
    if (!macro || macro.entries.length === 0) return { skipReason: 'empty-macro' }
    const playMode = [1, 2, 4].includes(Number(binding.playMode ?? 1))
      ? Number(binding.playMode ?? 1)
      : 1
    const count = Math.max(1, Math.min(255, Math.round(Number(binding.count ?? 1) || 1)))
    if (playMode === 1 || playMode === 0) return { value: [0x71, index, count] }
    if (playMode === 4 || playMode === 3) return { value: [0x70, index, 3] }
    return { value: [0x70, index, 1] }
  }
  if (
    Array.isArray(binding.value) &&
    binding.value.length === 3 &&
    binding.value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  ) {
    return { value: [binding.value[0], binding.value[1], binding.value[2]] }
  }
  const value = valueFromTarget(target) ?? valueFromTarget(label)
  if (value) return { value }
  return { skipReason: 'unsupported' }
}

/** Per-device mock keymap state: two 384-byte S99 tables (default / FN). */
export class MockKeymapStore {
  private tables: number[][] = []

  constructor() {
    this.resetAll()
  }

  resetAll(): void {
    this.tables = DEFAULT_TABLES.map((table) => [...table])
  }

  resetLayer(layer: number): void {
    if (layer < 0 || layer >= LAYER_COUNT) return
    this.tables[layer] = [...DEFAULT_TABLES[layer]]
  }

  read(layers?: number[]): KeymapLayerTable[] {
    const wanted = layers && layers.length > 0 ? layers : [0, 1]
    return [...new Set(wanted)]
      .filter((n) => n >= 0 && n < LAYER_COUNT)
      .sort((a, b) => a - b)
      .map((layer) => decodeLayerTable(layer, this.tables[layer]))
  }

  /** Apply a keymap request; returns { success, message } mirroring Node backend behavior. */
  apply(request: KeymapApplyRequest, macros: MacroSlot[]): { success: boolean; message: string } {
    const layer = Math.max(0, Math.min(1, Math.round(request.layer || 0)))
    const table = this.tables[layer]
    const defaults = DEFAULT_TABLES[layer]
    const skipped: string[] = []
    const emptyMacroSkipped: string[] = []
    let applied = 0

    for (const keyLabel of request.resetKeys ?? []) {
      const slot = slotForKey(undefined, keyLabel)
      if (slot === null) {
        skipped.push(keyLabel)
        continue
      }
      writeValue(table, slot, readValue(defaults, slot))
      applied++
    }

    for (const binding of request.bindings ?? []) {
      const target = (binding.target ?? '').trim()
      if (!target) continue
      const slot = slotForKey(binding.key, binding.keyLabel)
      if (slot === null) {
        skipped.push(binding.keyLabel || binding.key)
        continue
      }
      const encoded = encodeBinding(binding, macros)
      if (!encoded.value) {
        if (encoded.skipReason === 'empty-macro') emptyMacroSkipped.push(binding.keyLabel || target)
        else skipped.push(`${binding.keyLabel || binding.key}→${target}`)
        continue
      }
      writeValue(table, slot, encoded.value)
      applied++
    }

    const forceMacros = Boolean(request.forceMacros)
    const usesMacro =
      forceMacros ||
      (request.bindings ?? []).some(
        (b) => b.category === 'macro' || /^M([1-9]|1[0-6])$/.test((b.target ?? '').trim()),
      )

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

    const layerNames = ['默认', 'FN']
    let message = usesMacro
      ? nonEmpty > 0
        ? `已写入键盘：${applied} 个键位 + ${nonEmpty} 条宏（${layerNames[layer]}）（模拟）`
        : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）`
      : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）`
    if (skipped.length > 0) {
      message += `，跳过 ${skipped.length} 项`
    }
    return { success: true, message }
  }
}