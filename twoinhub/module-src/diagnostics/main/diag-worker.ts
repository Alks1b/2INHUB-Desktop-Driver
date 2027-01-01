/**
 * Read-only diagnostics worker (`diag-worker.cjs`, Electron utilityProcess).
 *
 * Request/response (newline-delimited JSON on stdin/stdout or utilityProcess
 * postMessage — same framing the backend's NodeHostLink uses):
 *   request  {"id":N,"cmd":"inspect","vendorIds":[9610,...],"claims":[...],"coordinationDir":"..."}
 *   response {"id":N,"ok":true,"hid":{...},"probes":[...]}
 *   request  {"id":N,"cmd":"listen_start"} / {"id":N,"cmd":"listen_stop"}
 *   event    {"event":"diag.key","payload":{name,down,at}}
 *
 * Safety boundary:
 *  - Only enumerates the vendor IDs supplied by the backend (derived from
 *    installed module hidFilters) and never opens unrelated HID devices.
 *  - G5 wired identity uses the existing 0x82 / 0x06 read-only request.
 *  - G5 wireless identity is only the read-only 0x07 ping + 0x05 GET. It uses
 *    the verified real-dongle layout ({ offset: 5, length: 6 }) so a valid 0x05
 *    reply can be matched against module claims; rawHex/trace stay bounded.
 *  - `query` (manual, user-triggered) only sends GET commands for 258A-family
 *    devices (G5 0x82/0x84/0x83/0x87 wired, 0x07+0x05/0x44/0x4A wireless;
 *    K98Pro 0x82/0x83/0x84/0x87 wired, 0x07+0x05/0x44/0x4A wireless) and reads
 *    replies leniently (real dongle trailers are not always byte-sum checksums;
 *    one HID read can concatenate several 20-byte reports). Never sends wireless
 *    0x06 or wired 0x11 and never writes config/macros/keymaps.
 *  - S99 only uses `readVersion()` (cmd 3), a read command.
 *  - An interface leased in `<coordination>/leases/*.json` by a live module
 *    process is skipped (`lease-held`) so a running keyboard host is not disturbed.
 *  - `TWOINHUB_DIAGNOSTICS_HID=off`, non-win32, or `TWOINHUB_TRANSPORT=mock`
 *    yields skipped HID/probes with a reason.
 */
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import type {
  DiagHidInterface,
  DiagProbeOwner,
  DiagProbeResult,
  DiagQueryBattery,
  DiagQueryConfig,
  DiagQueryIdentity,
  DiagQueryKeymap,
  DiagQueryLayer,
  DiagQueryResponse,
  DiagQueryResult,
  DiagQuerySlot,
} from '../shared/types'
import type { G5Connection } from '../../kit/node/sinowealth-g5-protocol'
import { buildWirelessFrame } from '../../kit/node/sinowealth-g5-protocol'
import { normalizeHidKey } from '../../kit/shared/device-identity'
import {
  HidConnection,
  enumerateHidInterfaces,
  type HidInterfaceInfo,
} from '../../kit/node/hid-native'
import {
  readG5WiredIdentity,
  readG5WirelessIdentity,
} from '../../kit/node/sinowealth-g5-identity'
import { createKeymapMapping, decodeTable as decodeG5Table, type G5KeyLike } from '../../kit/node/sinowealth-g5-keymap'
import { decodeG5Battery } from '../../kit/node/sinowealth-g5-protocol'
import { K98Protocol } from '../../keyboard-k98pro/main/node/k98-protocol'
import { decodeTable as decodeK98Table } from '../../keyboard-k98pro/main/node/k98-keymap'
import { InputHooks } from '../../kit/node/input-hooks'
import { S99Protocol } from '../../keyboard-s99/main/node/s99-protocol'

const G5_WIRED_FRAME_LENGTH = 520
/** SinoWealth G5 family HID keys only (KS99 + Lingbao K98/MK75/K87/K75). */
const G5_HID_KEYS = new Set(['258A:010C', '3554:FA09'])

interface WorkerClaim {
  moduleId: string
  scheme: string
  token: string
}

interface WorkerRequest {
  id?: number
  cmd?: string
  vendorIds?: unknown
  coordinationDir?: unknown
  claims?: unknown
  g5Models?: unknown
}

interface WorkerReply {
  id?: number
  ok: boolean
  message?: string
  hid?: {
    skipped: boolean
    skippedReason: string | null
    vendorIds: number[]
    interfaces: DiagHidInterface[]
    error: string | null
  }
  probes?: DiagProbeResult[]
  query?: DiagQueryResponse
}

interface ParentPortLike {
  on(event: 'message', listener: (event: { data: unknown }) => void): void
  postMessage(message: unknown): void
}

const out = (message: WorkerReply | { event: string; payload: unknown }): void => {
  const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort
  if (parentPort && typeof parentPort.postMessage === 'function') {
    parentPort.postMessage({ type: 'out', line: JSON.stringify(message) })
    return
  }
  process.stdout.write(JSON.stringify(message) + '\n')
}

/** Stage/progress log forwarded to the backend's mainLogs ring buffer. */
function emitLog(level: 'info' | 'warn' | 'error', text: string): void {
  out({ event: 'diag.log', payload: { at: Date.now(), level, text } })
}

function envValue(name: string): string {
  // Resolve lazily from globalThis: Vite folds `process.env` to `{}` in CJS output.
  const runtimeProcess = Reflect.get(globalThis, 'process') as
    | { env?: Record<string, string | undefined> }
    | undefined
  return (runtimeProcess?.env?.[name] ?? '').trim()
}

function hidDisabledReason(): string | null {
  if (process.platform !== 'win32') return 'non-windows'
  if (envValue('TWOINHUB_DIAGNOSTICS_HID').toLowerCase() === 'off') return 'disabled-by-env'
  const transport = (envValue('TWOINHUB_TRANSPORT') || envValue('BECODING_TRANSPORT')).toLowerCase()
  if (transport === 'mock') return 'mock-transport'
  return null
}

function interfaceHash(path: string): string {
  return createHash('sha256').update(path.toLowerCase()).digest('hex')
}

async function readCoordinationLeases(directory: string | null): Promise<Map<string, DiagProbeOwner[]>> {
  const byHash = new Map<string, DiagProbeOwner[]>()
  if (!directory) return byHash
  let files: string[]
  try {
    files = await readdir(join(directory, 'leases'))
  } catch {
    return byHash
  }
  const now = Date.now()
  for (const file of files) {
    if (!file.endsWith('.json')) continue
    try {
      const raw = JSON.parse(await readFile(join(directory, 'leases', file), 'utf8')) as Record<string, unknown>
      const expiresAt = typeof raw.expiresAt === 'number' ? raw.expiresAt : null
      if (expiresAt === null || expiresAt <= now) continue
      const base = file.slice(0, -'.json'.length).toLowerCase()
      const owner: DiagProbeOwner = {
        ...(typeof raw.pid === 'number' ? { pid: raw.pid } : {}),
        ...(typeof raw.moduleId === 'string' ? { moduleId: raw.moduleId } : {}),
        expiresAt,
      }
      const list = byHash.get(base) ?? []
      list.push(owner)
      byHash.set(base, list)
    } catch {
      // Ignore malformed lease files.
    }
  }
  return byHash
}

function toPublicInterface(iface: HidInterfaceInfo): DiagHidInterface {
  return {
    path: iface.path,
    vendorId: iface.vendorId,
    productId: iface.productId,
    usagePage: iface.usagePage,
    usage: iface.usage,
    inputReportLength: iface.inputReportLength,
    outputReportLength: iface.outputReportLength,
    featureReportLength: iface.featureReportLength,
    productString: iface.productString,
    manufacturer: iface.manufacturer,
    serialNumber: iface.serialNumber,
  }
}

function isG5ModelInterface(iface: HidInterfaceInfo): boolean {
  const hidKey = normalizeHidKey(iface.vendorId, iface.productId)
  // Restrict probes strictly to the shared G5 HID keys (KS99 + Lingbao G5 four
  // models). Other SinoWealth keyboards such as K98Pro (258A:0150 / 258A:019D)
  // are already validated and must never receive G5 identity traffic here.
  if (hidKey === '258A:010C') {
    return (
      iface.featureReportLength >= G5_WIRED_FRAME_LENGTH &&
      iface.usagePage === 0xff00 &&
      iface.usage === 0x01
    )
  }
  if (hidKey === '3554:FA09') {
    return (
      iface.outputReportLength >= 20 &&
      iface.usagePage === 0xff02 &&
      iface.usage === 0x02
    )
  }
  return false
}

function isS99Interface(iface: HidInterfaceInfo): boolean {
  return (
    iface.vendorId === 0x320f &&
    (iface.productId === 0x5055 || iface.productId === 0x5088) &&
    iface.usagePage === 0xff1c &&
    iface.usage === 0x92 &&
    (iface.outputReportLength > 0 || iface.featureReportLength > 0)
  )
}

/** K98Pro (258A:019D wired / 258A:0150 wireless): FF02/02 command collection. */
function isK98ProInterface(iface: HidInterfaceInfo): boolean {
  if (iface.vendorId !== 0x258a || iface.usagePage !== 0xff02 || iface.usage !== 0x02) return false
  if (iface.productId === 0x019d) return iface.featureReportLength >= 512
  if (iface.productId === 0x0150) return iface.outputReportLength >= 20
  return false
}

function isK98ProHidKey(hidKey: string): boolean {
  return hidKey === '258A:019D' || hidKey === '258A:0150'
}

type ProbeChannel = 'wired' | 'wireless'

async function probeG5(
  iface: HidInterfaceInfo,
  channel: ProbeChannel,
  claims: WorkerClaim[],
): Promise<DiagProbeResult> {
  const hidKey = normalizeHidKey(iface.vendorId, iface.productId) ?? ''
  const expected = [...new Set(claims.map((claim) => claim.token))]
  const trace: string[] = []
  const base: DiagProbeResult = {
    hidKey,
    vendorId: iface.vendorId,
    productId: iface.productId,
    channel,
    path: iface.path,
    probe: 'g5-psd',
    status: 'unknown',
    expected,
    claims: claims.map((claim) => ({ ...claim })),
  }
  let connection: HidConnection | null = null
  try {
    connection = new HidConnection(
      iface,
      channel === 'wired' ? { read: false, write: true } : { read: true, write: true },
    )
    const active = connection
    const connectionLike = {
      setFeature: (frame: Uint8Array) => active.setFeature(frame),
      getFeature: (reportId: number, length: number) => active.getFeature(reportId, length),
      write: (report: Uint8Array) => active.write(report),
      read: (buffer: Uint8Array, timeoutMs: number) => active.read(buffer, timeoutMs),
      close: () => active.close(),
    }
    const recordTrace = (line: string) => {
      if (trace.length < 32) trace.push(line)
    }
    const result = channel === 'wired'
      ? await readG5WiredIdentity(connectionLike, { trace: recordTrace })
      : await readG5WirelessIdentity(connectionLike, { trace: recordTrace })
    if (result.status === 'identity') {
      const observed = result.bytes.map((b) => b.toString(16).padStart(2, '0')).join('')
      return {
        ...base,
        status: 'identity',
        observed,
        rawHex: result.rawHex,
        trace,
        matchedModules: claims.filter((claim) => claim.token === observed).map((claim) => claim.moduleId),
      }
    }
    return {
      ...base,
      status: 'unknown',
      reason: result.reason,
      ...(result.rawHex ? { rawHex: result.rawHex } : {}),
      trace,
    }
  } catch (error) {
    return {
      ...base,
      status: 'error',
      reason: error instanceof Error ? error.message : String(error),
      trace,
    }
  } finally {
    try {
      connection?.close()
    } catch {
      // best effort
    }
  }
}

async function probeS99(iface: HidInterfaceInfo): Promise<DiagProbeResult> {
  const hidKey = normalizeHidKey(iface.vendorId, iface.productId) ?? ''
  const base: DiagProbeResult = {
    hidKey,
    vendorId: iface.vendorId,
    productId: iface.productId,
    channel: iface.productId === 0x5088 ? 'wireless' : 'wired',
    path: iface.path,
    probe: 's99-version',
    status: 'unknown',
    claims: [],
  }
  let connection: HidConnection | null = null
  try {
    connection = new HidConnection(iface, { read: true, write: true })
    const protocol = new S99Protocol(connection, base.channel === 'wireless')
    const version = await protocol.readVersion()
    if (version && version !== '未知') {
      return { ...base, status: 'ok', reason: 'version-response', version }
    }
    return { ...base, status: 'unknown', reason: 'no-version-response' }
  } catch (error) {
    return {
      ...base,
      status: 'error',
      reason: error instanceof Error ? error.message : String(error),
    }
  } finally {
    try {
      connection?.close()
    } catch {
      // best effort
    }
  }
}

async function inspect(options: {
  vendorIds: number[]
  coordinationDir: string | null
  claims: WorkerClaim[]
}): Promise<WorkerReply> {
  const skippedReason = hidDisabledReason()
  if (skippedReason) {
    emitLog('info', `HID inspection skipped: ${skippedReason}`)
    return {
      ok: true,
      hid: {
        skipped: true,
        skippedReason,
        vendorIds: options.vendorIds,
        interfaces: [],
        error: null,
      },
      probes: [],
    }
  }

  const interfaces: DiagHidInterface[] = []
  let hidError: string | null = null
  const enumerationStartedAt = Date.now()
  for (const vendorId of options.vendorIds) {
    const startedAt = Date.now()
    const vendorTag = `0x${vendorId.toString(16).padStart(4, '0')}`
    emitLog('info', `enumerate vendor ${vendorTag} start`)
    try {
      let found = 0
      for (const iface of enumerateHidInterfaces(vendorId)) {
        found += 1
        if (!interfaces.some((item) => item.path === iface.path)) {
          interfaces.push(toPublicInterface(iface))
        }
      }
      emitLog('info', `enumerate vendor ${vendorTag} done: ${found} interface(s), ${Date.now() - startedAt}ms`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      emitLog('warn', `enumerate vendor ${vendorTag} failed: ${message}`)
      hidError = `${hidError ? `${hidError}; ` : ''}vid ${vendorTag}: ${message}`
    }
  }
  emitLog(
    'info',
    `enumeration done: ${interfaces.length} interface(s) across ${options.vendorIds.length} vendor(s), ${Date.now() - enumerationStartedAt}ms${hidError ? `, error=${hidError}` : ''}`,
  )

  const leases = await readCoordinationLeases(options.coordinationDir)
  emitLog('info', `coordination leases loaded: ${leases.size} live path(s)`)
  const probes: DiagProbeResult[] = []
  for (const iface of interfaces) {
    const isG5 = isG5ModelInterface(iface)
    const isS99 = isS99Interface(iface)
    const channel: ProbeChannel = isG5
      ? iface.featureReportLength >= G5_WIRED_FRAME_LENGTH
        ? 'wired'
        : 'wireless'
      : iface.productId === 0x5088
        ? 'wireless'
        : 'wired'
    const base = {
      hidKey: normalizeHidKey(iface.vendorId, iface.productId) ?? '',
      vendorId: iface.vendorId,
      productId: iface.productId,
      channel,
      path: iface.path,
    } as const
    if (!isG5 && !isS99) {
      probes.push({ ...base, probe: 'none', status: 'skipped', reason: 'unsupported-interface', claims: [] })
      continue
    }
    const probeKind = isG5 ? 'g5-psd' : 's99-version'
    const pathTag = iface.path.length > 96 ? `...${iface.path.slice(-96)}` : iface.path
    const heldLease = leases.get(interfaceHash(iface.path))?.[0]
    if (heldLease) {
      emitLog('info', `probe skip (lease-held) ${base.hidKey} ${probeKind} ${pathTag}`)
      probes.push({
        ...base,
        probe: isG5 ? 'g5-psd' : 's99-version',
        status: 'skipped',
        reason: 'lease-held',
        owner: heldLease,
        claims: [],
      })
      continue
    }
    // Only reuse G5 claims for the shared G5 HID keys; another family that
    // happens to reuse a VID:PID must not receive G5 identity probing.
    const claimsForInterface = G5_HID_KEYS.has(base.hidKey)
      ? options.claims.filter((claim) => claim.scheme === 'sinowealth-g5-psd.v1')
      : []
    const probeStartedAt = Date.now()
    emitLog('info', `probe start ${base.hidKey} ${probeKind} channel=${channel} ${pathTag}`)
    const probe = isG5
      ? await probeG5(iface, channel, claimsForInterface)
      : await probeS99(iface)
    emitLog(
      'info',
      `probe done ${base.hidKey} ${probeKind} status=${probe.status}${probe.reason ? ` reason=${probe.reason}` : ''} ${Date.now() - probeStartedAt}ms`,
    )
    const owner = leases.get(interfaceHash(iface.path))?.[0]
    probes.push(owner ? { ...probe, owner } : probe)
  }

  return {
    ok: true,
    hid: {
      skipped: false,
      skippedReason: null,
      vendorIds: options.vendorIds,
      interfaces,
      error: hidError,
    },
    probes,
  }
}

// ---------------------------------------------------------------- safe device queries (258A family, GET-only)

export interface QueryModelSpec {
  id: string
  displayName: string
  psd: number[] | null
  keys: G5KeyLike[]
  hiddenKeys?: Array<{ ledIndex?: number; hidUsage?: number; code?: string; label?: string }>
  fn1TableHex?: string | null
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^0x[0-9a-f]+$/i.test(trimmed)) return Number.parseInt(trimmed, 16)
    if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10)
  }
  return null
}

function parsePsdValue(value: unknown): number[] | null {
  if (Array.isArray(value) && value.length === 6) {
    const bytes = value.map((v) => Number(v))
    return bytes.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ? bytes : null
  }
  if (typeof value === 'string') {
    const parts = value.split(',').map((p) => Number(p.trim()))
    if (parts.length === 6 && parts.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return parts
  }
  return null
}

function hexOf(bytes: ArrayLike<number>): string {
  return Array.from({ length: bytes.length }, (_, i) => Number(bytes[i]).toString(16).padStart(2, '0')).join('')
}

function parseG5Models(raw: unknown[]): QueryModelSpec[] {
  const models: QueryModelSpec[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id : ''
    if (!id) continue
    const meta = record.meta && typeof record.meta === 'object' ? (record.meta as Record<string, unknown>) : null
    models.push({
      id,
      displayName: typeof record.displayName === 'string' ? record.displayName : id,
      psd: parsePsdValue(record.psd) ?? parsePsdValue(meta?.psd),
      keys: Array.isArray(record.keys) ? (record.keys as G5KeyLike[]) : [],
      hiddenKeys: Array.isArray(record.hiddenKeys)
        ? (record.hiddenKeys as QueryModelSpec['hiddenKeys'])
        : undefined,
      fn1TableHex: typeof meta?.fn1TableHex === 'string' ? meta.fn1TableHex : null,
    })
  }
  return models
}

async function drainWirelessInput(connection: G5Connection, maxReads = 4): Promise<number> {
  let drained = 0
  for (let i = 0; i < maxReads; i++) {
    const buffer = new Uint8Array(64)
    let read = 0
    try {
      read = await connection.read(buffer, 10)
    } catch {
      break
    }
    if (read <= 0) break
    drained++
  }
  return drained
}

interface WirelessReadOptions {
  timeoutMs?: number
  expectedPages?: number
  label?: string
}

/**
 * Lenient 2.4G GET: accept real-dongle replies whose trailer is either the
 * byte sum or 0 (real 258A:0150 leaves many trailers non-summed), and handle
 * a single HID read that concatenates several 20-byte reports.
 */
async function readWirelessLenient(
  connection: G5Connection,
  command: number,
  length: number,
  options: WirelessReadOptions = {},
): Promise<{ pages: Uint8Array[]; rawHex: string[] }> {
  const timeoutMs = options.timeoutMs ?? 2500
  await drainWirelessInput(connection)
  const request = buildWirelessFrame(command, 1, 0, 0, 0, new Uint8Array(0))
  const pages: Uint8Array[] = []
  const rawHex: string[] = []
  const seen = new Set<number>()
  await connection.write(request)
  await new Promise((resolve) => setTimeout(resolve, 80))
  const deadline = Date.now() + Math.max(400, timeoutMs)
  while (Date.now() < deadline) {
    const buffer = new Uint8Array(64)
    let read = 0
    try {
      read = await connection.read(buffer, 350)
    } catch {
      continue
    }
    if (read < 20) continue
    for (let offset = 0; offset + 20 <= read; offset += 20) {
      const frame = buffer.subarray(offset, offset + 20)
      if (frame[0] !== 0x13) continue
      if ((frame[1] & 0x7f) !== (command & 0x7f)) continue
      rawHex.push(hexOf(frame))
      if ((frame[2] & 0x80) !== 0) continue
      const total = frame[2] & 0x7f
      const index = frame[3]
      const payloadLen = Math.min(14, frame[4] & 0x0f)
      const page = new Uint8Array(14)
      page.set(frame.subarray(5, 5 + payloadLen), 0)
      if (!seen.has(index)) {
        seen.add(index)
        pages[index] = page
      }
      if (total > 0 && pages.filter(Boolean).length >= total) break
      if (options.expectedPages && pages.filter(Boolean).length >= options.expectedPages) break
      if (!options.expectedPages && offset + 20 >= read && pages.length > 0) {
        // Single page replies (identity/battery) end here; multi-page config reads
        // keep listening until total/expectedPages is satisfied or timeout.
        if (total <= 1) break
      }
    }
    if (pages.filter(Boolean).length > 0) {
      const want = options.expectedPages ?? Math.max(1, pages.length)
      if (want > 0 && pages.filter(Boolean).length >= want) break
    }
  }
  return { pages, rawHex }
}

function joinWirelessPages(pages: Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length)
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]
    if (!page) continue
    const offset = i * 14
    if (offset >= length) break
    const take = Math.min(14, length - offset)
    out.set(page.subarray(0, take), offset)
  }
  return out
}

function slotsToQuery(list: Array<{
  slot: number
  code: number
  keyLabel: string
  category: string
  target: string
  label: string
  changed: boolean
}>): DiagQuerySlot[] {
  return list.map((slot) => ({
    slot: slot.slot,
    code: `0x${(slot.code >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
    keyLabel: slot.keyLabel,
    category: slot.category,
    target: slot.target,
    label: slot.label,
    changed: slot.changed,
  }))
}

async function queryG5(
  iface: HidInterfaceInfo,
  channel: 'wired' | 'wireless',
  models: QueryModelSpec[],
  claims: WorkerClaim[],
): Promise<{ result: DiagQueryResult; identityPsd: number[] | null }> {
  const hidKey = normalizeHidKey(iface.vendorId, iface.productId) ?? ''
  const trace: string[] = []
  const recordTrace = (line: string): void => {
    if (trace.length < 64) trace.push(line)
  }
  const base: DiagQueryResult = {
    hidKey,
    vendorId: iface.vendorId,
    productId: iface.productId,
    channel,
    family: 'g5',
    path: iface.path,
    modelId: null,
    modelName: null,
    status: 'ok',
    trace,
  }
  let connection: HidConnection | null = null
  try {
    connection = new HidConnection(
      iface,
      channel === 'wired' ? { read: false, write: true } : { read: true, write: true },
    )
    const active = connection
    const connectionLike: G5Connection = {
      setFeature: (frame: Uint8Array) => active.setFeature(frame),
      getFeature: (reportId: number, length: number) => active.getFeature(reportId, length),
      write: (report: Uint8Array) => active.write(report),
      read: (buffer: Uint8Array, timeoutMs: number) => active.read(buffer, timeoutMs),
      close: () => active.close(),
    }

    // 1. Identity (read-only 0x82 wired / 0x07+0x05 wireless).
    let identity: DiagQueryIdentity = { ok: false, reason: 'no-reply' }
    const identityRaw = channel === 'wired'
      ? await readG5WiredIdentity(connectionLike, { trace: recordTrace })
      : await readG5WirelessIdentity(connectionLike, { trace: recordTrace })
    const identityPsd = identityRaw.status === 'identity' ? identityRaw.bytes : null
    if (identityRaw.status === 'identity') {
      identity = {
        ok: true,
        psd: identityRaw.bytes.map((b) => b.toString(16).padStart(2, '0')).join(''),
        rawHex: identityRaw.rawHex,
      }
      recordTrace(`identity psd ${identity.psd}`)
    } else {
      identity = {
        ok: false,
        reason: identityRaw.reason,
        ...(identityRaw.rawHex ? { rawHex: identityRaw.rawHex } : {}),
      }
      recordTrace(`identity failed: ${identityRaw.reason}`)
    }
    base.identity = identity

    // Model resolution: PSD match first, then claimed module hint is not needed at
    // worker level (backend resolves owner); build a generic mapping if no model.
    const token = identity.psd ?? null
    const model = token ? models.find((m) => m.psd && m.psd.map((b) => b.toString(16).padStart(2, '0')).join('') === token) ?? null : null
    base.modelId = model?.id ?? null
    base.modelName = model?.displayName ?? null

    // 2. Config (read-only 0x84 wired / 0x44 wireless, lenient).
    let config: DiagQueryConfig
    if (channel === 'wired') {
      try {
        const result = await readWiredOnce(connectionLike, 0x84, 0, 128)
        const tailValid = result.length >= 128 && result[126] === 0x5a && result[127] === 0xa5
        config = { ok: true, length: result.length, hex: hexOf(result), tailValid }
      } catch (error) {
        config = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    } else {
      try {
        const { pages, rawHex } = await readWirelessLenient(connectionLike, 0x44, 128, { timeoutMs: 2500, expectedPages: 10 })
        const joined = joinWirelessPages(pages, 128)
        const received = pages.filter(Boolean).length
        const fullTail = pages[9] !== undefined || received >= 10
        const tailValid = fullTail ? joined[126] === 0x5a && joined[127] === 0xa5 : undefined
        config = {
          ok: received > 0,
          length: Math.min(128, received * 14),
          hex: hexOf(joined),
          ...(tailValid !== undefined ? { tailValid } : {}),
          ...(received > 0 ? {} : { reason: 'no-reply' }),
        }
        if (rawHex.length > 0) recordTrace(`config raw frames: ${rawHex.join(' ')}`)
      } catch (error) {
        config = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
    base.config = config

    // 3. Battery (read-only 0x87 idx2 wired / 0x4A wireless).
    let battery: DiagQueryBattery
    if (channel === 'wired') {
      try {
        const reply = await readWiredOnce(connectionLike, 0x87, 2, 2)
        const reading = decodeG5Battery(reply[0], reply[1])
        battery = {
          ok: true,
          percent: reading.percent,
          charging: reading.charging,
          state: reading.state,
          flags: reading.flags,
          rawHex: hexOf(reply),
        }
      } catch (error) {
        battery = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    } else {
      try {
        const { pages, rawHex } = await readWirelessLenient(connectionLike, 0x4a, 2, { timeoutMs: 1500 })
        if (pages.length > 0 && pages[0]) {
          const reading = decodeG5Battery(pages[0][0], pages[0][1])
          battery = {
            ok: true,
            percent: reading.percent,
            charging: reading.charging,
            state: reading.state,
            flags: reading.flags,
            rawHex: hexOf(pages[0].subarray(0, 2)),
          }
          if (rawHex.length > 0) recordTrace(`battery raw frames: ${rawHex.join(' ')}`)
        } else {
          battery = { ok: false, reason: 'no-reply' }
        }
      } catch (error) {
        battery = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
    base.battery = battery

    // 4. Keymap table (wired only, 0x83, 512B).
    if (channel === 'wired') {
      const keymap = await readG5Keymap(connectionLike, model, recordTrace)
      base.keymap = keymap
    } else {
      base.keymap = { ok: false, layers: [], reason: 'wired-only' }
    }

    const anyOk = Boolean(identity.ok || config.ok || battery.ok || base.keymap?.ok)
    const allOk = Boolean(identity.ok && config.ok && battery.ok && (base.keymap?.ok ?? false))
    base.status = anyOk ? (allOk ? 'ok' : 'partial') : 'error'
    if (!anyOk) base.reason = identity.reason ?? 'no-reply'
    return { result: base, identityPsd }
  } catch (error) {
    return {
      result: {
        ...base,
        status: 'error',
        reason: error instanceof Error ? error.message : String(error),
      },
      identityPsd: null,
    }
  } finally {
    try {
      connection?.close()
    } catch {
      // best effort
    }
  }
}

/** One lenient wired GET through feature report 0x06 (same header shape as readWiredBlock). */
async function readWiredOnce(
  connection: G5Connection,
  command: number,
  index: number,
  length: number,
): Promise<Uint8Array> {
  const header = new Uint8Array(G5_WIRED_FRAME_LENGTH)
  header[0] = 0x06
  header[1] = (command | 0x80) & 0xff
  header[2] = index & 0xff
  header[3] = 0
  header[4] = 1
  header[5] = 0
  header[6] = length & 0xff
  header[7] = (length >> 8) & 0xff
  await new Promise((resolve) => setTimeout(resolve, 15))
  await connection.setFeature(header)
  await new Promise((resolve) => setTimeout(resolve, 30))
  const reply = await connection.getFeature(0x06, G5_WIRED_FRAME_LENGTH)
  if (reply.length < 8 + length || reply[0] !== 0x06 || (reply[1] & 0x7f) !== (command & 0x7f)) {
    throw new Error(`读取有线数据失败（cmd 0x${command.toString(16).toUpperCase()}）`)
  }
  return Uint8Array.from(reply.subarray(8, 8 + length))
}

async function readG5Keymap(
  connection: G5Connection,
  model: QueryModelSpec | null,
  trace: (line: string) => void,
): Promise<DiagQueryKeymap> {
  const layers: DiagQueryLayer[] = []
  const mapping = model ? createKeymapMapping({ keys: model.keys, hiddenKeys: model.hiddenKeys, meta: { fn1TableHex: model.fn1TableHex ?? undefined } }) : null
  for (let layer = 0; layer <= 3; layer++) {
    try {
      let table: Uint8Array | null = null
      let lastError = ''
      for (let attempt = 1; attempt <= 2 && table === null; attempt++) {
        const result = await readWiredOnce(connection, 0x83, layer, 512)
        if (result.every((b) => b === 0)) {
          lastError = 'empty-table'
          continue
        }
        table = result
      }
      if (!table) {
        layers.push({ layer, ok: false, reason: lastError || 'no-reply' })
        continue
      }
      trace(`keymap layer ${layer}: ${hexOf(table.subarray(0, 16))}… tail=${hexOf(table.subarray(508, 512))}`)
      const entry: DiagQueryLayer = {
        layer,
        ok: true,
        tableHex: hexOf(table),
      }
      if (mapping) {
        const decoded = decodeG5Table(layer, table, mapping)
        entry.slotCount = decoded.length
        entry.slots = slotsToQuery(decoded)
      }
      layers.push(entry)
    } catch (error) {
      layers.push({ layer, ok: false, reason: error instanceof Error ? error.message : String(error) })
    }
  }
  const okLayers = layers.filter((layer) => layer.ok).length
  return {
    ok: okLayers > 0,
    layers,
    ...(okLayers === 4 ? {} : { reason: okLayers === 0 ? 'all-layers-failed' : `${okLayers}/4 layers` }),
  }
}

async function queryK98Pro(
  iface: HidInterfaceInfo,
  channel: 'wired' | 'wireless',
): Promise<DiagQueryResult> {
  const hidKey = normalizeHidKey(iface.vendorId, iface.productId) ?? ''
  const trace: string[] = []
  const recordTrace = (line: string): void => {
    if (trace.length < 64) trace.push(line)
  }
  const base: DiagQueryResult = {
    hidKey,
    vendorId: iface.vendorId,
    productId: iface.productId,
    channel,
    family: 'k98pro',
    path: iface.path,
    modelId: 'lingbao-k98pro',
    modelName: '凌豹K98Pro',
    status: 'ok',
    trace,
  }
  let connection: HidConnection | null = null
  let protocol: K98Protocol | null = null
  try {
    connection = new HidConnection(
      iface,
      channel === 'wired' ? { read: false, write: true } : { read: true, write: true },
    )
    const active = connection
    protocol = new K98Protocol(active, 119)
    if (channel === 'wired') protocol.attachWiredFeature(active)

    // 1. Identity: wired 0x82 (verify-only read), wireless 0x07+0x05 (lenient).
    let identity: DiagQueryIdentity
    if (channel === 'wired') {
      try {
        const reply = await readK98WiredRead(active, 0x82, 1, 8)
        identity = {
          ok: true,
          psd: hexOf(reply.subarray(0, 6)),
          rawHex: hexOf(reply),
        }
      } catch (error) {
        identity = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    } else {
      try {
        await drainWirelessInput(active)
        await active.write(buildWirelessFrame(0x07, 1, 0, 0, 0, new Uint8Array(0)))
        await new Promise((resolve) => setTimeout(resolve, 60))
        const pingReply = await readWirelessFirstFrame(active, 0x07, 600, false, recordTrace)
        recordTrace(`ping reply: ${pingReply ? hexOf(pingReply) : 'none'}`)
        if (!pingReply) {
          identity = { ok: false, reason: 'ping-unconfirmed' }
        } else {
          await new Promise((resolve) => setTimeout(resolve, 120))
          await drainWirelessInput(active)
          await active.write(buildWirelessFrame(0x05, 1, 0, 0, 0, new Uint8Array(0)))
          await new Promise((resolve) => setTimeout(resolve, 100))
          const psdReply = await readWirelessFirstFrame(active, 0x05, 1500, false, recordTrace)
          if (!psdReply) {
            identity = { ok: false, reason: 'no-reply' }
          } else {
            const payloadLength = psdReply[4] & 0x0f
            const psdBytes = Array.from(psdReply.subarray(5, 5 + Math.max(0, Math.min(payloadLength, 14))))
            identity = {
              ok: psdBytes.length >= 6,
              psd: psdBytes.slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join(''),
              rawHex: hexOf(psdReply),
              ...(psdBytes.length >= 6 ? {} : { reason: 'bad-frame' }),
            }
          }
        }
      } catch (error) {
        identity = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
    base.identity = identity

    // 2. Wired keymap: 0x83 3-block read (existing verified implementation).
    if (channel === 'wired') {
      const layers: DiagQueryLayer[] = []
      for (let layer = 0; layer <= 3; layer++) {
        try {
          const table = await protocol.readLayer(layer)
          recordTrace(`keymap layer ${layer}: ${hexOf(table.subarray(0, 16))}… tail=${hexOf(table.subarray(508, 512))}`)
          const decoded = decodeK98Table(layer, table, protocol)
          layers.push({
            layer,
            ok: true,
            tableHex: hexOf(table),
            slotCount: decoded.length,
            slots: slotsToQuery(decoded),
          })
        } catch (error) {
          layers.push({ layer, ok: false, reason: error instanceof Error ? error.message : String(error) })
        }
      }
      const okLayers = layers.filter((entry) => entry.ok).length
      base.keymap = {
        ok: okLayers > 0,
        layers,
        ...(okLayers === 4 ? {} : { reason: okLayers === 0 ? 'all-layers-failed' : `${okLayers}/4 layers` }),
      }
    } else {
      base.keymap = { ok: false, layers: [], reason: 'wired-only' }
    }

    // 3. Wired config 0x84.
    if (channel === 'wired') {
      try {
        const reply = await readK98WiredRead(active, 0x84, 0, 128)
        base.config = {
          ok: true,
          length: reply.length,
          hex: hexOf(reply),
          tailValid: reply[126] === 0x5a && reply[127] === 0xa5,
        }
      } catch (error) {
        base.config = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    } else {
      // 2.4G config read uses the same lenient wireless GET as G5 (0x44); keep it
      // optional and never let a failed probe affect the wired path.
      try {
        await new Promise((resolve) => setTimeout(resolve, 120))
        await drainWirelessInput(active)
        const frame = buildWirelessFrame(0x44, 1, 0, 0, 0, new Uint8Array(0))
        await active.write(frame)
        await new Promise((resolve) => setTimeout(resolve, 100))
        const pages = await collectWirelessPages(active, 0x44, 10, 2500)
        const joined = joinWirelessPages(pages, 128)
        const received = pages.filter(Boolean).length
        const fullTail = pages[9] !== undefined || received >= 10
        const tailValid = fullTail ? joined[126] === 0x5a && joined[127] === 0xa5 : undefined
        base.config = {
          ok: received > 0,
          length: Math.min(128, received * 14),
          hex: hexOf(joined),
          ...(tailValid !== undefined ? { tailValid } : {}),
          ...(received > 0 ? {} : { reason: 'no-reply' }),
        }
      } catch (error) {
        base.config = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }

    // 4. Battery: wired 0x87 idx2 returns 00 00 on this firmware (documented);
    // still record the raw bytes. 2.4G never uses 0x06 (factory reset).
    if (channel === 'wired') {
      try {
        const reply = await readK98WiredRead(active, 0x87, 2, 2)
        base.battery = { ok: true, percent: null, rawHex: hexOf(reply), state: 'unimplemented-or-unknown' }
      } catch (error) {
        base.battery = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    } else {
      try {
        await new Promise((resolve) => setTimeout(resolve, 120))
        await drainWirelessInput(active)
        const frame = buildWirelessFrame(0x4a, 1, 0, 0, 0, new Uint8Array(0))
        await active.write(frame)
        await new Promise((resolve) => setTimeout(resolve, 100))
        const reply = await readWirelessFirstFrame(active, 0x4a, 1500, false, recordTrace)
        base.battery = reply
          ? { ok: true, percent: null, rawHex: hexOf(reply.subarray(0, 2)), state: 'raw' }
          : { ok: false, reason: 'no-reply' }
      } catch (error) {
        base.battery = { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }

    const anyOk = Boolean(identity.ok || base.keymap?.ok || base.config?.ok)
    const allOk = Boolean(identity.ok && base.keymap?.ok && base.config?.ok)
    base.status = anyOk ? (allOk ? 'ok' : 'partial') : 'error'
    if (!anyOk) base.reason = identity.reason ?? 'no-reply'
    return base
  } catch (error) {
    return {
      ...base,
      status: 'error',
      reason: error instanceof Error ? error.message : String(error),
    }
  } finally {
    try {
      protocol?.close()
    } catch {
      // best effort
    }
    try {
      connection?.close()
    } catch {
      // best effort
    }
  }
}

/** Wired K98Pro GET: report 0x09, 520B feature, data from offset 8. */
async function readK98WiredRead(
  connection: HidConnection,
  command: number,
  index: number,
  length: number,
): Promise<Uint8Array> {
  const frame = new Uint8Array(Math.max(connection.info.featureReportLength, 520))
  frame[0] = 0x09
  frame[1] = (command | 0x80) & 0xff
  frame[2] = index & 0xff
  frame[3] = 0
  frame[4] = 1
  frame[5] = 0
  frame[6] = length & 0xff
  frame[7] = (length >> 8) & 0xff
  await connection.setFeature(frame)
  await new Promise((resolve) => setTimeout(resolve, 40))
  const reply = await connection.getFeature(0x09, frame.length)
  if (reply.length < 8 + length || reply[0] !== 0x09 || (reply[1] & 0x7f) !== (command & 0x7f)) {
    throw new Error(`读取有线数据失败（cmd 0x${command.toString(16).toUpperCase()}）`)
  }
  return Uint8Array.from(reply.subarray(8, 8 + length))
}

async function collectWirelessPages(
  connection: G5Connection,
  command: number,
  expectedPages: number,
  timeoutMs: number,
): Promise<Uint8Array[]> {
  const pages: Uint8Array[] = []
  const seen = new Set<number>()
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const buffer = new Uint8Array(64)
    let read = 0
    try {
      read = await connection.read(buffer, 300)
    } catch {
      continue
    }
    if (read < 20) continue
    for (let offset = 0; offset + 20 <= read; offset += 20) {
      const frame = buffer.subarray(offset, offset + 20)
      if (frame[0] !== 0x13) continue
      if ((frame[1] & 0x7f) !== (command & 0x7f)) continue
      if ((frame[2] & 0x80) !== 0) continue
      const index = frame[3]
      const payloadLen = Math.min(14, frame[4] & 0x0f)
      const page = new Uint8Array(14)
      page.set(frame.subarray(5, 5 + payloadLen), 0)
      if (!seen.has(index)) {
        seen.add(index)
        pages[index] = page
      }
    }
    if (pages.filter(Boolean).length >= expectedPages) break
  }
  return pages
}

async function readWirelessFirstFrame(
  connection: G5Connection,
  command: number,
  timeoutMs: number,
  sendRequest = false,
  trace?: (line: string) => void,
): Promise<Uint8Array | null> {
  if (sendRequest) {
    const request = buildWirelessFrame(command, 1, 0, 0, 0, new Uint8Array(0))
    trace?.(`wireless ${command.toString(16)} request: ${hexOf(request)}`)
    await connection.write(request)
  }
  const deadline = Date.now() + Math.max(300, timeoutMs)
  while (Date.now() < deadline) {
    const buffer = new Uint8Array(64)
    let read = 0
    try {
      read = await connection.read(buffer, 300)
    } catch {
      continue
    }
    if (read < 20) {
      if (read > 0) trace?.(`wireless ${command.toString(16)} short read: ${hexOf(buffer.subarray(0, read))}`)
      else trace?.(`wireless ${command.toString(16)} read empty`)
      continue
    }
    trace?.(`wireless ${command.toString(16)} read(${read}): ${hexOf(buffer.subarray(0, read))}`)
    for (let offset = 0; offset + 20 <= read; offset += 20) {
      const frame = buffer.subarray(offset, offset + 20)
      if (frame[0] !== 0x13) continue
      if ((frame[1] & 0x7f) !== (command & 0x7f)) continue
      return Uint8Array.from(frame)
    }
  }
  return null
}

async function queryDevices(options: {
  vendorIds: number[]
  coordinationDir: string | null
  claims: WorkerClaim[]
  g5Models: QueryModelSpec[]
}): Promise<DiagQueryResponse> {
  const generatedAt = new Date().toISOString()
  const skippedReason = hidDisabledReason()
  if (skippedReason) {
    return { ok: true, generatedAt, results: [], skipped: true, skippedReason }
  }
  const interfaces: HidInterfaceInfo[] = []
  for (const vendorId of options.vendorIds) {
    try {
      for (const iface of enumerateHidInterfaces(vendorId)) {
        if (!interfaces.some((item) => item.path === iface.path)) interfaces.push(iface)
      }
    } catch {
      // per-vendor enumeration errors are reported by inspect; query still tries others
    }
  }
  const leases = await readCoordinationLeases(options.coordinationDir)
  const results: DiagQueryResult[] = []
  for (const iface of interfaces) {
    const hidKey = normalizeHidKey(iface.vendorId, iface.productId) ?? ''
    const isK98 = isK98ProInterface(iface)
    const isG5 = !isK98 && G5_HID_KEYS.has(hidKey) && (
      (hidKey === '258A:010C' && iface.featureReportLength >= G5_WIRED_FRAME_LENGTH && iface.usagePage === 0xff00 && iface.usage === 0x01) ||
      (hidKey === '3554:FA09' && iface.outputReportLength >= 20 && iface.usagePage === 0xff02 && iface.usage === 0x02)
    )
    if (!isG5 && !isK98) continue
    const channel: 'wired' | 'wireless' = isK98
      ? iface.featureReportLength >= 512
        ? 'wired'
        : 'wireless'
      : iface.featureReportLength >= G5_WIRED_FRAME_LENGTH
        ? 'wired'
        : 'wireless'
    const heldLease = leases.get(interfaceHash(iface.path))?.[0]
    if (heldLease) {
      emitLog('info', `query skip (lease-held) ${hidKey} ${iface.path.slice(-64)}`)
      results.push({
        hidKey,
        vendorId: iface.vendorId,
        productId: iface.productId,
        channel,
        family: isK98 ? 'k98pro' : 'g5',
        path: iface.path,
        modelId: null,
        modelName: null,
        status: 'skipped',
        reason: 'lease-held',
        owner: heldLease,
      })
      continue
    }
    emitLog('info', `query start ${hidKey} channel=${channel} family=${isK98 ? 'k98pro' : 'g5'}`)
    const startedAt = Date.now()
    const result = isK98
      ? await queryK98Pro(iface, channel)
      : (await queryG5(iface, channel, options.g5Models, G5_HID_KEYS.has(hidKey)
          ? options.claims.filter((claim) => claim.scheme === 'sinowealth-g5-psd.v1')
          : [])).result
    emitLog(
      'info',
      `query done ${hidKey} status=${result.status}${result.reason ? ` reason=${result.reason}` : ''} ${Date.now() - startedAt}ms`,
    )
    results.push(result)
  }
  return { ok: true, generatedAt, results }
}

async function main(): Promise<void> {
  let inputHooks: InputHooks | null = null
  let listening = false

  const ensureHooks = async (): Promise<boolean> => {
    if (inputHooks) return true
    try {
      inputHooks = new InputHooks()
      inputHooks.onCaptured((name, down) => {
        out({ event: 'diag.key', payload: { name, down, at: Date.now() } })
      })
      return true
    } catch (error) {
      console.warn(`[diag-worker] cannot load input hooks: ${error instanceof Error ? error.message : String(error)}`)
      inputHooks = null
      return false
    }
  }

  const handle = async (request: WorkerRequest): Promise<WorkerReply | null> => {
    const id = typeof request.id === 'number' ? request.id : undefined
    const reply = (payload: WorkerReply): WorkerReply => ({ id, ...payload })
    switch (request.cmd) {
      case 'inspect': {
        const vendorIds = Array.isArray(request.vendorIds)
          ? request.vendorIds.filter(
              (item): item is number =>
                typeof item === 'number' &&
                Number.isInteger(item) &&
                item > 0 &&
                item <= 0xffff,
            )
          : []
        const coordinationDir =
          typeof request.coordinationDir === 'string' && request.coordinationDir.trim()
            ? request.coordinationDir.trim()
            : null
        const claims: WorkerClaim[] = []
        if (Array.isArray(request.claims)) {
          for (const item of request.claims) {
            if (!item || typeof item !== 'object') continue
            const entry = item as Record<string, unknown>
            if (
              typeof entry.moduleId === 'string' &&
              typeof entry.token === 'string' &&
              typeof entry.scheme === 'string'
            ) {
              claims.push({ moduleId: entry.moduleId, scheme: entry.scheme, token: entry.token })
            }
          }
        }
        return reply(
          await inspect({ vendorIds: [...new Set(vendorIds)], coordinationDir, claims }),
        )
      }
      case 'query': {
        const vendorIds = Array.isArray(request.vendorIds)
          ? request.vendorIds.filter(
              (item): item is number =>
                typeof item === 'number' && Number.isInteger(item) && item > 0 && item <= 0xffff,
            )
          : []
        const coordinationDir =
          typeof request.coordinationDir === 'string' && request.coordinationDir.trim()
            ? request.coordinationDir.trim()
            : null
        const claims: WorkerClaim[] = []
        if (Array.isArray(request.claims)) {
          for (const item of request.claims) {
            if (!item || typeof item !== 'object') continue
            const entry = item as Record<string, unknown>
            if (
              typeof entry.moduleId === 'string' &&
              typeof entry.token === 'string' &&
              typeof entry.scheme === 'string'
            ) {
              claims.push({ moduleId: entry.moduleId, scheme: entry.scheme, token: entry.token })
            }
          }
        }
        const g5Models = parseG5Models(Array.isArray(request.g5Models) ? request.g5Models : [])
        const query = await queryDevices({
          vendorIds: [...new Set(vendorIds)],
          coordinationDir,
          claims,
          g5Models,
        })
        return reply({ ok: true, query })
      }
      case 'listen_start': {
        if (process.platform !== 'win32') {
          return reply({ ok: false, message: '仅 Windows 支持按键听测' })
        }
        if (!(await ensureHooks())) return reply({ ok: false, message: '无法加载输入钩子模块' })
        if (!inputHooks?.startInputHook(0)) {
          return reply({ ok: false, message: '无法安装全局键盘/鼠标钩子' })
        }
        listening = true
        return reply({ ok: true, message: '按键听测已开始' })
      }
      case 'listen_stop': {
        inputHooks?.stopInputHook()
        listening = false
        return reply({ ok: true, message: '按键听测已停止' })
      }
      case 'ping':
        return reply({ ok: true, message: 'pong' })
      default:
        return reply({ ok: false, message: `unknown command: ${String(request.cmd)}` })
    }
  }

  const shutdown = (): void => {
    try {
      inputHooks?.stopInputHook()
      inputHooks?.dispose()
    } catch {
      // best effort
    }
    listening = false
    process.exit(0)
  }

  const onMessage = (line: string): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
    const request = parsed as WorkerRequest
    if (request.cmd === 'shutdown') {
      shutdown()
      return
    }
    void handle(request)
      .then((reply) => {
        if (reply) out(reply)
      })
      .catch((error) => {
        out({
          id: typeof request.id === 'number' ? request.id : undefined,
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        })
      })
  }

  let buffer = ''
  const onChunk = (chunk: string): void => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line) onMessage(line)
      index = buffer.indexOf('\n')
    }
  }

  const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort
  if (parentPort && typeof parentPort.on === 'function') {
    parentPort.on('message', (event) => {
      const data = event?.data
      if (typeof data === 'string') onChunk(data + '\n')
      else if (data && typeof data === 'object') {
        const record = data as { type?: string; line?: string; cmd?: string }
        if (record.type === 'line' && typeof record.line === 'string') onChunk(record.line + '\n')
        else if (record.type === 'shutdown') shutdown()
        else if (typeof record.cmd === 'string') onMessage(JSON.stringify(record))
      }
    })
  } else {
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk: string) => onChunk(chunk))
    process.stdin.on('end', shutdown)
  }

  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
  process.on('disconnect', shutdown)

  out({ event: 'diag.ready', payload: { listening, platform: process.platform } })
}

void main()
