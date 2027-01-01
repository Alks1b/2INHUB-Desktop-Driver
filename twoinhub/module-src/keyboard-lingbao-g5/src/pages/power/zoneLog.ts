import type { G5PowerFieldName } from '@shared/device'
import type { PowerModel, ZoneDraft } from './powerModel'

export type ZoneLogOperation = 'read' | 'write'
export type ZoneLogStatus = 'success' | 'failed'

export interface ZoneLogEntry {
  id: string
  at: string
  model: PowerModel
  deviceId: string
  transport: string
  operation: ZoneLogOperation
  status: ZoneLogStatus
  requested?: ZoneDraft
  before?: ZoneDraft
  after?: ZoneDraft
  snapshotBefore?: string
  snapshotAfter?: string
  message: string
  readbackVerified?: boolean
  inferred?: boolean
  changedFields?: string[]
}

const STORAGE_KEY = 'twoinhub.g5.zoneTrialLog.v1'
export const ZONE_LOG_LIMIT = 120

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

export function loadZoneLog(): ZoneLogEntry[] {
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is ZoneLogEntry =>
      !!entry && typeof entry === 'object' &&
      typeof entry.id === 'string' && typeof entry.at === 'string' &&
      typeof entry.model === 'string' && typeof entry.deviceId === 'string' &&
      (entry.operation === 'read' || entry.operation === 'write') &&
      (entry.status === 'success' || entry.status === 'failed') && typeof entry.message === 'string',
    ).slice(0, ZONE_LOG_LIMIT)
  } catch { return [] }
}

export function saveZoneLog(entries: ZoneLogEntry[]): ZoneLogEntry[] {
  const kept = entries.slice(0, ZONE_LOG_LIMIT)
  try { storage()?.setItem(STORAGE_KEY, JSON.stringify(kept)) } catch { /* The in-memory session log remains usable if storage is full or blocked. */ }
  return kept
}

export function appendZoneLog(entries: ZoneLogEntry[], input: Omit<ZoneLogEntry, 'id'>): ZoneLogEntry[] {
  let nonce = 0
  const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}-${nonce++}`
  return saveZoneLog([{ ...input, id }, ...entries])
}

export function clearZoneLog(): void {
  try { storage()?.removeItem(STORAGE_KEY) } catch { /* ignore blocked storage */ }
}

export function zoneLogJson(entries: ZoneLogEntry[]): string {
  return JSON.stringify({ schema: 'twoinhub.g5.zone-trial-log', version: 1, exportedAt: new Date().toISOString(), entries }, null, 2)
}

export function summarizeZones(values: ZoneDraft | undefined): string {
  if (!values) return '无'
  const parts: string[] = []
  for (const [zone, fields] of Object.entries(values)) {
    for (const [field, value] of Object.entries(fields ?? {})) {
      if (value !== undefined) parts.push(`${zone}.${field}=${value}`)
    }
  }
  return parts.length ? parts.join(' · ') : '无字段'
}

export function summarizeRequested(patch: ZoneDraft | undefined): string {
  if (!patch) return '无'
  const parts: string[] = []
  for (const [zone, fields] of Object.entries(patch)) for (const [field, value] of Object.entries(fields ?? {})) parts.push(`${zone}.${field}: ${value}`)
  return parts.join(' · ')
}

export function requestedFieldChecks(patch: ZoneDraft, after: ZoneDraft | undefined): { total: number; matched: number; mismatched: string[] } {
  const mismatched: string[] = []
  let total = 0
  let matched = 0
  if (!after) return { total, matched, mismatched }
  for (const [zone, fields] of Object.entries(patch)) {
    for (const [field, value] of Object.entries(fields ?? {})) {
      if (value === undefined) continue
      total++
      if (after[zone]?.[field as G5PowerFieldName] === value) matched++
      else mismatched.push(`${zone}.${field}`)
    }
  }
  return { total, matched, mismatched }
}
