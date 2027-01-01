import type { G5PowerFieldName, G5PowerZoneInfo, G5ZoneValuesResult, G5ZoneWriteResult, BatteryReadResult } from '@shared/device'
import { api } from '@/shared/bridge'

export type PowerModel = 'K98' | 'MK75' | 'K87' | 'K75'
export type ZoneDraft = Record<string, Partial<Record<G5PowerFieldName, number>>>

export const POWER_FIELDS: readonly G5PowerFieldName[] = ['mode', 'color', 'brightness', 'speed']

const MODE_LABELS = ['关闭', '流光', '霓虹', '常亮', '呼吸']
const COLOR_NAMES = ['红', '绿', '蓝', '黄', '紫', '青', '白']
const COLOR_HEX = ['#df4f52', '#3eaa6b', '#397fd2', '#d7ad3e', '#8561c5', '#31adae', '#e4e9ee']

export function modeOptions(range: { min: number; max: number }): Array<{ value: number; label: string }> {
  return MODE_LABELS.slice(range.min, range.max + 1).map((label, i) => ({ value: range.min + i, label }))
}

export function colorOptions(range: { min: number; max: number }): Array<{ value: number; label: string }> {
  return COLOR_NAMES.slice(range.min, range.max + 1).map((label, i) => ({ value: range.min + i, label }))
}

export function colorSwatch(color: number): string | null {
  return COLOR_HEX[color] ?? null
}

export function levelOptions(range: { min: number; max: number }): Array<{ value: number; label: string }> {
  return Array.from({ length: range.max - range.min + 1 }, (_, i) => {
    const value = range.min + i
    return { value, label: range.min === 1 ? `${value} 档` : `${value + 1} 档` }
  })
}

export function initialDraft(zones: G5PowerZoneInfo[], values: G5ZoneValuesResult['zones']): ZoneDraft {
  const draft: ZoneDraft = {}
  for (const zone of zones) {
    draft[zone.id] = {}
    for (const field of POWER_FIELDS) {
      if (!zone.fields[field]) continue
      const value = values?.[zone.id]?.[field]
      // Keep a missing/unknown field blank: never substitute a plausible default.
      draft[zone.id][field] = typeof value === 'number' ? value : undefined
    }
  }
  return draft
}

export interface SelectedPatchResult {
  patch: ZoneDraft
  errors: string[]
}

/** Build only explicitly changed fields. Blank/out-of-range/non-integer drafts are rejected, not clamped. */
export function buildPatch(zones: G5PowerZoneInfo[], before: ZoneDraft, draft: ZoneDraft): SelectedPatchResult {
  const patch: ZoneDraft = {}
  const errors: string[] = []
  for (const zone of zones) {
    const fields: Partial<Record<G5PowerFieldName, number>> = {}
    for (const field of POWER_FIELDS) {
      const range = zone.fields[field]
      if (!range) continue
      const next = draft[zone.id]?.[field]
      if (next === before[zone.id]?.[field]) continue
      if (typeof next !== 'number' || !Number.isInteger(next) || next < range.min || next > range.max) {
        errors.push(`${zone.label} · ${fieldLabel(field)}：请选择 ${range.min}–${range.max} 的整数档位`)
      } else {
        fields[field] = next
      }
    }
    if (Object.keys(fields).length) patch[zone.id] = fields
  }
  return { patch, errors }
}

export function fieldLabel(field: G5PowerFieldName): string {
  return ({ mode: '灯光模式', color: '颜色', brightness: '亮度', speed: '速度' })[field]
}

export async function readPowerMeta(deviceId: string) {
  const info = await api.device.readG5PowerInfo(deviceId)
  if (!info.success || !info.supported || !Array.isArray(info.zones)) {
    return { info, error: info.message || '当前设备不支持读取该机型的灯区定义' }
  }
  return { info, error: null }
}

export async function readPowerBattery(deviceId: string): Promise<BatteryReadResult> {
  try {
    const reply = await api.device.readBattery(deviceId)
    const validPercent = typeof reply.percent === 'number' && Number.isInteger(reply.percent) && reply.percent >= 0 && reply.percent <= 100
    // A failed or out-of-range reply must never be clamped into a plausible battery value.
    const accepted = reply.success === true && validPercent
    return { ...reply, success: accepted, percent: accepted ? reply.percent : null, charging: accepted && reply.charging === true }
  } catch (error) {
    return { success: false, percent: null, charging: false, message: `读取电量失败：${error instanceof Error ? error.message : String(error)}` }
  }
}

export async function readPowerZones(deviceId: string): Promise<G5ZoneValuesResult> {
  try {
    const reply = await api.device.readG5Zones(deviceId)
    if (reply?.success === true && reply.zones === undefined) return { success: false, message: '设备未返回完整的灯区读数，请重新读取确认。' }
    return reply
  } catch (error) {
    return { success: false, message: `读取灯区失败：${error instanceof Error ? error.message : String(error)}` }
  }
}

export async function applyPowerZones(
  deviceId: string,
  patch: ZoneDraft,
  baseSnapshot: string | undefined,
  acknowledgedInferred: boolean,
): Promise<G5ZoneWriteResult> {
  try {
    const reply = await api.device.applyG5Zones({ deviceId, patch, baseSnapshot, acknowledgedInferred })
    if (reply.success && !reply.zones) return { success: false, message: '设备未返回完整的校验结果，请重新读取确认。' }
    return reply
  } catch (error) {
    return { success: false, message: `灯区操作失败：${error instanceof Error ? error.message : String(error)}` }
  }
}

export function isPowerDevice(device: { model?: string; powerUnlocked?: boolean; transport?: string } | null | undefined): boolean {
  // Only the four model IDs; never use this surface for K98Pro (same brand, different protocol).
  // Isolated mock fixtures carry the same model IDs and only touch their scratch files, never a HID backend.
  return !!device && ['lingbao-k98', 'lingbao-mk75', 'lingbao-k87', 'lingbao-k75'].includes(device.model || '') && (device.powerUnlocked === true || device.transport === 'mock')
}

export function evidenceNote(evidence: string | undefined): string {
  if (evidence === 'reference') return 'K98 依据公开的 K98Native 有线灯区实现；我们尚未在真机回读核对，2.4G 不开放灯区操作。'
  if (evidence === 'upstream') return 'MK75 依据你指定的 web-driver-mk75 上游源码；模式/颜色有硬件观察记录，亮度/速度写入仍须实机确认。只有一组侧灯，两翼共用预设。'
  if (evidence === 'inferred') return '实验模式：K87/K75 已确认有两组实体灯，但未找到可核对的寄存器表。以下侧灯与氛围灯条映射均为同代推测，可能无效或落到其他设置；请先备份板载配置，勿将回读一致当作灯光已验证。'
  return '该机型未开放通用 G5 灯区。'
}

export function zoneEvidence(evidence: string): string {
  if (evidence === 'upstream') return '上游实现'
  if (evidence === 'reference_wired') return '公开实现 · 有线'
  return '实验推定 · 待核对'
}

export function fieldNote(zone: G5PowerZoneInfo, field: G5PowerFieldName): string {
  if (zone.evidence === 'upstream' && field === 'brightness') return '上游仍待实机确认（0 最低）'
  if (zone.evidence === 'upstream' && field === 'speed') return '上游仍待实机确认（0 最低）'
  if (zone.evidence === 'reference_wired') {
    if (field === 'speed') return '未开放写入；原值保留'
    if (field === 'brightness') return '仅 1–4，低/中/高/最高'
    if (field === 'color') return '常亮或呼吸时使用（0 红）'
    if (zone.id === 'side' && field === 'mode') return '0 关 · 1 流光 · 2 霓虹 · 3 常亮 · 4 呼吸'
    return '仅开放模式，其他参数保留原值'
  }
  return `${field === 'color' ? '0 红起' : field === 'brightness' || field === 'speed' ? '0 最低' : '0 关起'} · 同代推定`
}
