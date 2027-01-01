/**
 * SinoWealth IC2481 "G5" protocol — shared by Redragon KS99 and the four
 * Lingbao G5 modules (K98 / MK75 / K87 / K75).
 *
 * Behavior blueprint: the legacy reference SinoWealth protocol
 * (verified KS99 wired/wireless frame shapes). The open-source MK75 G5 notes
 * (IC2481: 520-byte feature report 0x06, layout B blocks) agree on the wired
 * report structure; where they differ the KS99 旧版 behaviour is authoritative.
 *
 * Wired (258A:010C): report ID 0x06, 520-byte feature frames
 *   [0]=0x06 [1]=cmd [2]=index/layer [3]=0 [4]=totalBlocks [5]=block
 *   [6..7]=lenLE [8..]=payload (<=512). GET = cmd|0x80.
 *   write: 20 ms before each chunk, 3 tries, 70 ms apart.
 *   read: 15 ms -> SetFeature(header) -> 30 ms -> GetFeature(0x06, 520).
 *
 * 2.4G (3554:FA09): report ID 0x13, 20-byte output/input packets
 *   [0]=0x13 [1]=cmd [2]=totalPackets [3]=index [4]=(operation<<4)|len
 *   [5..18]=payload (<=14) [19]=sum(bytes 0..18)&0xFF.
 *   KS99 旧版 uses operation 1 for writes, 0 for reads / per-key payload writes;
 *   keymap layer and macro block live in the byte4 high nibble when writing.
 *
 * Safety red lines (never relaxed):
 *  - never send wireless 0x06 (factory reset on 0x13 receivers);
 *  - never send wired 0x11 reset;
 *  - never write macro blocks >= 8 (firmware area) and never more than the
 *    model's macro buffer allows (键位配置 MacroBufferSize, default 1024 = 2 blocks);
 *  - config writes are always read-modify-write after validating the 5A A5
 *    marker at bytes 126..127, and are read back and compared byte-for-byte.
 */
import type { Rgb } from '../shared/color'
import type { KeymapMapping } from './sinowealth-g5-keymap'

export const G5_WIRED_REPORT_ID = 0x06
export const G5_WIRELESS_REPORT_ID = 0x13
export const G5_WIRED_FRAME_LENGTH = 520
export const G5_WIRELESS_FRAME_LENGTH = 20
export const G5_LED_COUNT = 126
export const G5_CONFIG_LENGTH = 128
export const G5_PALETTE_LENGTH = 512
export const G5_LAYER_LENGTH = 512
export const G5_MACRO_BLOCK_SIZE = 512
/** Hard firmware limit: blocks >= 8 are executable flash, never writable. */
export const G5_MACRO_MAX_BLOCKS = 8

export interface StripLightingSettings {
  mode: number
  color: number
  brightness: number
  speed: number
}

export interface StripBaseEffect {
  effectId: number
  brightness: number
  speed: number
  rainbow: boolean
}

/** One config-block byte. Ranges are model-specific; never invent missing fields. */
export interface G5ZoneFieldSpec {
  at: number
  min: number
  max: number
}

export type G5ZoneFieldName = keyof StripLightingSettings
export type G5ZoneFields = Partial<Record<G5ZoneFieldName, G5ZoneFieldSpec>>

/** A physical lighting zone exposed by one model's generated metadata. */
export interface G5LightZoneSpec {
  id: string
  label?: string
  evidence?: 'upstream' | 'reference_wired' | 'inferred'
  fields: G5ZoneFields
}

export type G5LightZoneValues = Record<string, Partial<StripLightingSettings>>
export type G5LightZonePatch = Record<string, Partial<StripLightingSettings>>

/**
 * Opt-in G5 power profile (`meta.g5Power` on the four Lingbao models only).
 * KS99 has no such metadata and keeps its historical path unchanged.
 * - counter-check: MK75 upstream requires config[56..57] == FF FF and the 5A A5 tail.
 * - nonzero-check: K98 reference requires a non-blank signed block, read stably before writing.
 */
export interface G5PowerOptions {
  batteryPolling?: boolean
  protection?: 'counter-check' | 'nonzero-check'
  lightZones?: Array<{
    id: string
    label?: string
    evidence?: 'upstream' | 'reference_wired' | 'inferred'
    fields: G5ZoneFields
  }>
  /** Model capability evidence, displayed in the UI; inferred is never labelled verified. */
  evidence?: 'upstream' | 'reference' | 'inferred'
  /** Zone I/O only on a directly attached cable (K98 evidence is wired-only). */
  zonesWiredOnly?: boolean
}

/** Validated metadata returned to the UI; values are ranges, never guessed current light values. */
export interface G5PowerProfileInfo {
  evidence: 'upstream' | 'reference' | 'reference_wired' | 'inferred' | 'unknown'
  zonesWiredOnly: boolean
  batteryPolling: boolean
  protection: 'counter-check' | 'nonzero-check' | null
  lightZones: Array<{
    id: string
    label: string
    evidence: 'upstream' | 'reference' | 'reference_wired' | 'inferred' | 'unknown'
    fields: G5ZoneFields
  }>
}

const ZONE_FIELD_NAMES: readonly G5ZoneFieldName[] = ['mode', 'color', 'brightness', 'speed']

function validatePowerOptions(input: G5PowerOptions | null | undefined): G5PowerOptions | null {
  if (!input) return null
  const zones = input.lightZones ?? []
  const usedNames = new Set<string>()
  const usedAddresses = new Set<number>()
  const cleanZones: G5LightZoneSpec[] = []
  const evidenceValues = ['upstream', 'reference', 'inferred', 'reference_wired']
  if (input.evidence !== undefined && !evidenceValues.includes(input.evidence)) throw new Error('无效的 G5 电量/灯区依据标记。')
  if (input.protection !== undefined && input.protection !== 'counter-check' && input.protection !== 'nonzero-check') {
    throw new Error('无效的 G5 配置防护模式。')
  }
  for (const zone of zones) {
    if (!zone || typeof zone.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(zone.id) || usedNames.has(zone.id)) {
      throw new Error('无效的 G5 灯区 ID。')
    }
    if (zone.evidence !== undefined && !evidenceValues.includes(zone.evidence)) throw new Error(`无效的 G5 灯区依据标记：${zone.id}`)
    usedNames.add(zone.id)
    const fields: G5ZoneFields = {}
    for (const name of ZONE_FIELD_NAMES) {
      const spec = zone.fields?.[name]
      if (!spec) continue
      if (
        !Number.isInteger(spec.at) || spec.at < 0 || spec.at > 125 ||
        !Number.isInteger(spec.min) || !Number.isInteger(spec.max) ||
        spec.min < 0 || spec.max > 255 || spec.min > spec.max || usedAddresses.has(spec.at)
      ) {
        throw new Error(`无效的 G5 灯区字段描述：${zone.id}.${name}`)
      }
      usedAddresses.add(spec.at)
      fields[name] = { at: spec.at, min: spec.min, max: spec.max }
    }
    cleanZones.push({
      id: zone.id,
      ...(typeof zone.label === 'string' ? { label: zone.label.slice(0, 60) } : {}),
      ...(zone.evidence ? { evidence: zone.evidence } : {}),
      fields,
    })
  }
  return {
    batteryPolling: input.batteryPolling === true,
    protection: input.protection,
    evidence: input.evidence,
    lightZones: cleanZones,
    zonesWiredOnly: input.zonesWiredOnly === true,
  }
}



export function decodeG5LightZones(specs: readonly G5LightZoneSpec[], cfg: Uint8Array): G5LightZoneValues {
  const values: G5LightZoneValues = {}
  for (const zone of specs) {
    const fields: Partial<StripLightingSettings> = {}
    for (const name of ZONE_FIELD_NAMES) {
      const spec = zone.fields[name]
      if (spec) fields[name] = cfg[spec.at]
    }
    values[zone.id] = fields
  }
  return values
}

/** Validate a complete zone patch before any read/write. Unknown zones/fields and bad ranges fail. */
export function validateG5LightZonePatch(
  specs: readonly G5LightZoneSpec[],
  patch: unknown,
): G5LightZonePatch {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw new TypeError('灯区参数必须是对象。')
  }
  const raw = patch as Record<string, unknown>
  const clean: G5LightZonePatch = {}
  for (const key of Object.keys(raw)) {
    const value = raw[key]
    if (value === undefined) continue
    const zone = specs.find((item) => item.id === key)
    if (!zone) throw new RangeError(`该机型没有可写的灯区：${key}`)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new TypeError(`灯区 ${key} 的参数必须是对象。`)
    }
    const fields = value as Record<string, unknown>
    const cleanFields: Partial<StripLightingSettings> = {}
    for (const field of Object.keys(fields)) {
      const rawValue = fields[field]
      if (rawValue === undefined) continue
      if (!(ZONE_FIELD_NAMES as readonly string[]).includes(field)) {
        throw new RangeError(`灯区 ${key} 不支持字段：${field}`)
      }
      const spec = zone.fields[field as G5ZoneFieldName]
      if (!spec) throw new RangeError(`灯区 ${key} 未开放字段：${field}`)
      if (
        typeof rawValue !== 'number' || !Number.isInteger(rawValue) ||
        rawValue < spec.min || rawValue > spec.max
      ) {
        throw new RangeError(`灯区 ${key}.${field} 必须为 ${spec.min}..${spec.max} 的整数。`)
      }
      cleanFields[field as G5ZoneFieldName] = rawValue
    }
    if (Object.keys(cleanFields).length > 0) clean[key] = cleanFields
  }
  return clean
}

export const DEFAULT_STRIP_SETTINGS: StripLightingSettings = {
  mode: 0,
  color: 0,
  brightness: 4,
  speed: 4,
}

/** Minimal HID connection surface the protocol needs (HidConnection satisfies it). */
export interface G5Connection {
  setFeature(frame: Uint8Array): Promise<void>
  getFeature(reportId: number, length: number): Promise<Uint8Array | Buffer>
  write(report: Uint8Array): Promise<void>
  read(buffer: Uint8Array, timeoutMs: number): Promise<number>
  close(): void
}

export interface G5ProtocolOptions {
  /** LED plane size: min(model.ledCount, 126); G5 family is fixed at 126. */
  ledCount: number
  mapping: KeymapMapping
  /** Model's 键位配置 Psd bytes (6) for 0x82 / palette identity verification. */
  psd?: number[] | null
  /** 键位配置 MacroBufferSize (bytes). Clamped to 1..8 blocks of 512 B. */
  macroBufferSize?: number
  /** 键位配置 Light=0..N max level (KS99 = 4, K98 = 9). Default 4. */
  lightMax?: number
  /** Opt-in (four Lingbao models only): guarded light zones and battery cadence. */
  power?: G5PowerOptions | null
}

export interface BatteryReading {
  percent: number | null
  charging: boolean
  state: string
  flags: number
}

/** Decode G5 power reply [percent, flags]. Byte 0 must be a whole percentage 0..100. */
export function decodeG5Battery(percentByte: number, flags: number): BatteryReading {
  if (!Number.isInteger(percentByte) || percentByte < 0 || percentByte > 100) {
    return { percent: null, charging: false, state: 'unknown', flags }
  }
  const hi = flags & 0xf0
  const lo = flags & 0x0f
  const state = hi === 0 && lo === 1 ? 'battery'
    : hi !== 0 && lo === 0 ? 'charging'
      : hi !== 0 && lo === 1 ? 'charged'
        : 'unknown'
  return { percent: percentByte, charging: state === 'charging', state, flags }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** 1-byte checksum over bytes 0..18 (wireless packets). */
export function wirelessChecksum(frame: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < 19 && i < frame.length; i++) sum += frame[i]
  return sum & 0xff
}

export function buildWirelessFrame(
  command: number,
  total: number,
  index: number,
  operation: number,
  length: number,
  data: Uint8Array,
  offset = 0,
): Uint8Array {
  const frame = new Uint8Array(G5_WIRELESS_FRAME_LENGTH)
  frame[0] = G5_WIRELESS_REPORT_ID
  frame[1] = command & 0xff
  frame[2] = total & 0xff
  frame[3] = index & 0xff
  frame[4] = (((operation & 0x0f) << 4) | (length & 0x0f)) & 0xff
  if (length > 0 && offset + length <= data.length) {
    const take = Math.min(14, length)
    for (let i = 0; i < take; i++) frame[5 + i] = data[offset + i]
  }
  frame[19] = wirelessChecksum(frame)
  return frame
}

/**
 * Serialize a 6-byte Psd model identity. Accepts [3,0,0,0,2,12], "3,0,0,0,2,12"
 * or a 12-hex string. Returns null when absent/unparseable (caller skips check).
 */
export function parsePsd(value: unknown): number[] | null {
  if (Array.isArray(value) && value.length === 6) {
    const bytes = value.map((v) => Number(v))
    if (bytes.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return bytes
    return null
  }
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return null
    if (text.includes(',')) {
      const parts = text.split(',').map((p) => Number(p.trim()))
      if (parts.length === 6 && parts.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return parts
      return null
    }
    const hex = text.replace(/^0x/i, '').replace(/[\s_]/g, '')
    if (/^[0-9a-fA-F]{12}$/.test(hex)) {
      const bytes: number[] = []
      for (let i = 0; i < 6; i++) bytes.push(Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16))
      return bytes
    }
  }
  return null
}

/**
 * Wireless direct-frame palette payload (port of SinoWealthProtocol
 * SendWirelessDirectAsync). Groups lit LEDs by bit-depth-quantized color
 * (8/5/4/3/2/1 bits per channel): first depth that fits <=64 groups and <=199
 * bytes wins. Each group record is [avgR, avgG, avgB, count, ledIndex...].
 */
export function buildWirelessDirectPayload(colors: Map<number, Rgb>, ledCount: number): {
  payload: Uint8Array
  usedBits: number
  lit: number
} {
  const lit: Array<{ led: number; color: Rgb }> = []
  for (let led = 0; led < ledCount; led++) {
    const c = colors.get(led)
    if (c && !(c.r === 0 && c.g === 0 && c.b === 0)) lit.push({ led, color: c })
  }
  if (lit.length === 0) return { payload: new Uint8Array(0), usedBits: 0, lit: 0 }
  for (const bits of [8, 5, 4, 3, 2, 1]) {
    const shift = 8 - bits
    const groups = new Map<number, Array<{ led: number; color: Rgb }>>()
    for (const item of lit) {
      const r = (item.color.r >> shift) << shift
      const g = (item.color.g >> shift) << shift
      const b = (item.color.b >> shift) << shift
      const key = (r << 16) | (g << 8) | b
      let group = groups.get(key)
      if (!group) {
        group = []
        groups.set(key, group)
      }
      group.push(item)
    }
    let size = 0
    for (const g of groups.values()) size += 4 + g.length
    if (groups.size > 64 || size > 199) continue
    const payload = new Uint8Array(size)
    let p = 0
    for (const group of groups.values()) {
      let sr = 0
      let sg = 0
      let sb = 0
      for (const item of group) { sr += item.color.r; sg += item.color.g; sb += item.color.b }
      payload[p++] = Math.round(sr / group.length) & 0xff
      payload[p++] = Math.round(sg / group.length) & 0xff
      payload[p++] = Math.round(sb / group.length) & 0xff
      payload[p++] = group.length & 0xff
      for (const item of group) payload[p++] = item.led & 0xff
    }
    return { payload, usedBits: bits, lit: lit.length }
  }
  return { payload: new Uint8Array(0), usedBits: 0, lit: lit.length }
}

// KS99 设备实测（2026-12-25）：槽 1..13 标准 7 色、槽 14..20 全 0；尾区仅 506/507 = 5A A5，
// 483..488 不写 PSD（MK75 的 identity copy 不适用于 KS99）。
const STOCK_COLORS = Uint8Array.from([
  0xff, 0x00, 0x00, 0x00, 0xff, 0x00, 0x00, 0x00, 0xff,
  0xff, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff,
])

const PALETTE_TAIL_OFFSET = 506
const PALETTE_TAIL = Uint8Array.from([0x5a, 0xa5])

// 设备实测：0x18 抓到 01=30s、06=3min、28=40=20min；与 旧版 版 SleepUnits 一致。
const VALID_SLEEP_LEVELS = [1, 2, 4, 6, 10, 16, 20, 30, 40]

function normalizeSleepLevel(level: number): number {
  if (level <= 0) return 0
  let best = VALID_SLEEP_LEVELS[0]
  let bestDelta = Math.abs(best - level)
  for (const candidate of VALID_SLEEP_LEVELS) {
    const delta = Math.abs(candidate - level)
    if (delta < bestDelta) { best = candidate; bestDelta = delta }
  }
  return best
}

function normalizeStrip(value: StripLightingSettings | null | undefined): StripLightingSettings {
  const v = value ?? DEFAULT_STRIP_SETTINGS
  return {
    mode: Math.max(0, Math.min(4, Math.trunc(v.mode))),
    color: Math.max(0, Math.min(7, Math.trunc(v.color))),
    brightness: Math.max(0, Math.min(4, Math.trunc(v.brightness))),
    speed: Math.max(0, Math.min(4, Math.trunc(v.speed))),
  }
}

/** Serialize slots -> 512-byte table, preserving the 5A A5 trailer. */
export function writeSlotCodes(
  base: Uint8Array,
  slotCodes: Map<number, number>,
): Uint8Array {
  const table = new Uint8Array(base)
  for (const [slot, rawCode] of slotCodes) {
    if (slot < 0 || slot > 125) continue
    const code = rawCode >>> 0
    const o = slot * 4
    table[o] = (code >>> 24) & 0xff
    table[o + 1] = (code >>> 16) & 0xff
    table[o + 2] = (code >>> 8) & 0xff
    table[o + 3] = code & 0xff
  }
  table[510] = 0x5a
  table[511] = 0xa5
  return table
}

export class G5Protocol {
  readonly ledCount: number
  readonly mapping: KeymapMapping
  readonly psd: number[] | null
  readonly maxMacroBlocks: number
  readonly lightMax: number
  private readonly connection: G5Connection
  private wiredFeature: G5Connection | null = null
  private writeLock: Promise<void> = Promise.resolve()
  /** Separate queue for complete config transactions (nested HID transfers use writeLock). */
  private configLock: Promise<void> = Promise.resolve()
  /** Whole-frame queue: during a guarded config transaction, streaming may wait but never interleave. */
  private frameLock: Promise<void> = Promise.resolve()
  private disposed = false

  /** Incremented after every accepted config write; stream gates compare it. */
  configVersion = 0

  /** Wireless direct stream page delay (ms); 6 ms default, like the legacy plugin. */
  pageDelayMs = 6
  lastFramePages = 1
  lastFrameGroups = 0
  lastFramePayloadBytes = 0
  lastFrameSendMs = 0
  /** Environment monotonic ms of the last stream frame send (battery poll yields). */
  lastFrameAtMs = 0
  /** Non-null only for models that explicitly opted into verified G5 power/strip behavior. */
  readonly power: G5PowerOptions | null
  readonly lightZones: readonly G5LightZoneSpec[]
  private zoneValues: G5LightZoneValues = {}
  private zoneRaw: Uint8Array | null = null
  readonly batteryPollMs = 60_000
  readonly batteryIdlePollMs = 5 * 60_000
  readonly batteryMinRefreshMs = 3000
  lastBatteryAttemptAtMs = 0

  private stripSettings: { ambient: StripLightingSettings; side: StripLightingSettings } = {
    ambient: { ...DEFAULT_STRIP_SETTINGS },
    side: { ...DEFAULT_STRIP_SETTINGS },
  }

  constructor(connection: G5Connection, options: G5ProtocolOptions) {
    this.connection = connection
    this.ledCount = Math.max(1, Math.min(G5_LED_COUNT, Math.trunc(options.ledCount || G5_LED_COUNT)))
    this.mapping = options.mapping
    this.psd = options.psd && options.psd.length === 6 ? options.psd : null
    const buffer = Math.max(512, Math.trunc(options.macroBufferSize ?? 1024))
    this.maxMacroBlocks = Math.max(1, Math.min(G5_MACRO_MAX_BLOCKS, Math.floor(buffer / G5_MACRO_BLOCK_SIZE)))
    this.lightMax = Math.max(1, Math.min(20, Math.trunc(options.lightMax ?? 4)))
    this.power = validatePowerOptions(options.power)
    this.lightZones = this.power?.lightZones ?? []
  }

  /** Only the four opt-in Lingbao models allow nearby physical lights to be independently set. */
  get hasPowerProfile(): boolean {
    return this.power !== null
  }

  get powerUnlocked(): boolean {
    return Boolean(this.power)
  }

  powerInfo(): G5PowerProfileInfo | null {
    if (!this.power) return null
    return {
      evidence: this.power.evidence ?? 'unknown',
      zonesWiredOnly: this.power.zonesWiredOnly === true,
      batteryPolling: this.power.batteryPolling === true,
      protection: this.power.protection ?? null,
      lightZones: (this.power.lightZones ?? []).map((zone) => ({
        id: zone.id,
        label: zone.label ?? zone.id,
        evidence: zone.evidence ?? this.power?.evidence ?? 'inferred',
        fields: { ...zone.fields },
      })),
    }
  }

  /** Current verified/estimated zone settings from the last read or accepted write. */
  getLightZones(): G5LightZoneValues {
    const result: G5LightZoneValues = {}
    for (const [id, fields] of Object.entries(this.zoneValues)) result[id] = { ...fields }
    return result
  }

  get hasWiredFrame(): boolean {
    return this.wiredFeature !== null
  }

  attachWiredFeature(connection: G5Connection): void {
    this.wiredFeature = connection
  }

  setStripSettings(ambient: StripLightingSettings, side: StripLightingSettings): void {
    // Cached normalized strip state; KS99 only persists the ambient bar (see applyStrips).
    this.stripSettings = { ambient: normalizeStrip(ambient), side: normalizeStrip(side) }
  }

  /** Current cached strip state (ambient + side), as last set by the host/apply. */
  getStripSettings(): { ambient: StripLightingSettings; side: StripLightingSettings } {
    return {
      ambient: { ...this.stripSettings.ambient },
      side: { ...this.stripSettings.side },
    }
  }

  /** Run one exclusive protocol transaction (mirrors legacy SemaphoreSlim _writeLock). */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeLock.then(task, task)
    this.writeLock = run.then(() => undefined, () => undefined)
    return run
  }

  // ------------------------------------------------------------ wired channel

  /** Block-oriented USB feature transfer (report 0x06), payloads split at 512 B. */
  async sendWiredData(command: number, index: number, data: Uint8Array): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) throw new Error('有线通道未就绪。')
    const blocks = Math.max(1, Math.ceil(data.length / 512))
    for (let block = 0; block < blocks; block++) {
      const offset = block * 512
      const length = Math.min(512, data.length - offset)
      const frame = new Uint8Array(G5_WIRED_FRAME_LENGTH)
      frame[0] = G5_WIRED_REPORT_ID
      frame[1] = command & 0xff
      frame[2] = index & 0xff
      frame[3] = 0
      frame[4] = blocks & 0xff
      frame[5] = block & 0xff
      frame[6] = length & 0xff
      frame[7] = (length >> 8) & 0xff
      if (length > 0) frame.set(data.subarray(offset, offset + length), 8)
      await this.exclusive(async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await sleep(20)
            await wired.setFeature(frame)
            return
          } catch (error) {
            if (attempt >= 2) throw error
            await sleep(70)
          }
        }
      })
    }
    this.lastFramePages = 1
  }

  /** Read one block (<=512 B) through feature report 0x06 (GET = cmd|0x80). */
  async readWiredBlock(command: number, index: number, length: number): Promise<Uint8Array> {
    const wired = this.wiredFeature
    if (!wired) throw new Error('有线通道未就绪。')
    const header = new Uint8Array(G5_WIRED_FRAME_LENGTH)
    header[0] = G5_WIRED_REPORT_ID
    header[1] = (command | 0x80) & 0xff
    header[2] = index & 0xff
    header[3] = 0
    header[4] = 1
    header[5] = 0
    header[6] = length & 0xff
    header[7] = (length >> 8) & 0xff

    return this.exclusive(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          // AULA F99 Pro measurement: 15 ms before the read request, 30 ms after
          // SetFeature before GetFeature.
          await sleep(15)
          await wired.setFeature(header)
          await sleep(30)
          const reply = await wired.getFeature(G5_WIRED_REPORT_ID, G5_WIRED_FRAME_LENGTH)
          if (
            reply.length >= 8 + length &&
            reply[0] === G5_WIRED_REPORT_ID &&
            (reply[1] & 0x7f) === (command & 0x7f)
          ) {
            return Uint8Array.from(reply.subarray(8, 8 + length))
          }
        } catch (error) {
          if (attempt >= 2) break
          await sleep(70)
        }
        await sleep(70)
      }
      throw new Error(`读取有线数据失败（cmd 0x${command.toString(16).toUpperCase().padStart(2, '0')}，index ${index}）。`)
    })
  }

  // --------------------------------------------------------- wireless channel

  private async waitWirelessAck(command: number, packageIndex: number): Promise<void> {
    const buffer = new Uint8Array(64)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const read = await this.connection.read(buffer, 140)
        if (
          read >= 4 &&
          buffer[0] === G5_WIRELESS_REPORT_ID &&
          (buffer[1] & 0x7f) === (command & 0x7f) &&
          (buffer[2] & 0x80) === 0 &&
          buffer[3] === packageIndex
        ) {
          return
        }
      } catch {
        // timeout / unrelated input report
      }
    }
  }

  /** 2.4G 14-byte-per-packet transfer with per-packet retry and optional ACK wait. */
  private async sendWirelessData(
    command: number,
    data: Uint8Array,
    pageDelayMs: number,
    waitAck = false,
    operation = 1,
  ): Promise<void> {
    const pages = Math.max(1, Math.ceil(data.length / 14))
    for (let page = 0; page < pages; page++) {
      const offset = page * 14
      const length = Math.min(14, data.length - offset)
      const frame = buildWirelessFrame(command, pages, page, operation, length, data, offset)
      await this.exclusive(async () => {
        let sent = false
        for (let attempt = 0; attempt < 3 && !sent; attempt++) {
          try {
            await this.connection.write(frame)
            sent = true
            // legacy: never ack-wait on direct 0x08 or GET (>=0x80) commands.
            if (waitAck && command !== 0x08 && command < 0x80) {
              await this.waitWirelessAck(command, page)
            }
          } catch (error) {
            if (attempt >= 2) throw error
            await sleep(25)
          }
        }
        await sleep(pageDelayMs)
      })
    }
    // The vendor write path waits ~50 ms after the last packet before reading back.
    await sleep(50)
  }

  /** Request a logical block over 2.4G and collect all reply packets. */
  async readWireless(
    getCommand: number,
    _sub: number,
    length: number,
    timeoutMs = 4000,
  ): Promise<Uint8Array> {
    const out = new Uint8Array(length)
    const received = new Array<boolean>(Math.ceil(length / 14)).fill(false)
    const cmd = `0x${getCommand.toString(16).toUpperCase().padStart(2, '0')}`
    const request = buildWirelessFrame(getCommand, 1, 0, 0, 0, new Uint8Array(0))
    return this.exclusive(async () => {
      await this.connection.write(request)
      const deadline = Date.now() + Math.max(500, timeoutMs)
      const buffer = new Uint8Array(3 * G5_WIRELESS_FRAME_LENGTH)
      let badChecksum = 0
      let malformed = 0
      let other = 0
      while (Date.now() < deadline) {
        const read = await this.connection.read(buffer, Math.max(1, Math.min(350, deadline - Date.now())))
        if (read <= 0) continue
        // A single read can contain several 20-byte reports. Never pad a truncated frame.
        if (read % G5_WIRELESS_FRAME_LENGTH !== 0) malformed++
        for (let pos = 0; pos + G5_WIRELESS_FRAME_LENGTH <= read; pos += G5_WIRELESS_FRAME_LENGTH) {
          const frame = buffer.subarray(pos, pos + G5_WIRELESS_FRAME_LENGTH)
          if (frame[0] !== G5_WIRELESS_REPORT_ID || (frame[1] & 0x7f) !== (getCommand & 0x7f)) {
            other++
            continue
          }
          if (frame[19] !== wirelessChecksum(frame)) {
            badChecksum++
            continue
          }
          if ((frame[2] & 0x80) !== 0) throw new Error(`设备返回错误（cmd ${cmd}）。`)
          const index = frame[3]
          const offset = index * 14
          const payloadLen = frame[4] & 0x0f
          const expectedLen = Math.min(14, length - offset)
          // A valid last page alone cannot prove the preceding config pages arrived.
          if (index >= received.length || payloadLen > 14 || payloadLen < expectedLen ||
              (getCommand === 0x44 && this.hasPowerProfile && payloadLen !== expectedLen)) {
            malformed++
            continue
          }
          out.set(frame.subarray(5, 5 + expectedLen), offset)
          received[index] = true
          if (received.every(Boolean)) return out
        }
      }
      const pages = received.filter(Boolean).length
      if (!pages && !badChecksum && !malformed && !other) {
        throw new Error(`设备未响应读取（cmd ${cmd}）。`)
      }
      throw new Error(
        `2.4G 读取不完整（cmd ${cmd}，有效分包 ${pages}/${received.length}，校验失败 ${badChecksum}，格式异常 ${malformed}，其他帧 ${other}）。`,
      )
    })
  }

  // ------------------------------------------------------------ config / palette

  private static validateConfig(cfg: Uint8Array): void {
    // KS99 keeps the historical tail-only check: its firmware uses 56..57 as counters.
    // Opt-in models additionally require a non-sleeping/non-blank reply (see validatePowerConfig).
    if (cfg.length !== G5_CONFIG_LENGTH || cfg[126] !== 0x5a || cfg[127] !== 0xa5) {
      throw new Error('配置块缺失有效标记（5A A5），已取消写入；请按键唤醒键盘后重试。')
    }
  }

  /** Never accept a sleeping or zero-filled block for a write to an opt-in model. */
  private validatePowerConfig(cfg: Uint8Array): void {
    G5Protocol.validateConfig(cfg)
    if (!this.hasPowerProfile) return
    if (this.power?.protection === 'counter-check' && (cfg[56] !== 0xff || cfg[57] !== 0xff)) {
      // A sleeping IC2481 G5 board keeps 5A A5 but zeroes bytes 56..57. Writing it back wipes config.
      throw new Error('键盘可能处于休眠或返回了空白配置（未通过 FF FF 校验）；请按键唤醒键盘后重试。')
    }
    if (this.power?.protection === 'nonzero-check' && cfg.subarray(4, 126).every((b) => b === 0)) {
      throw new Error('键盘返回了空白或未就绪的配置，已取消写入；请按键唤醒键盘后重试。')
    }
  }

  private async readRawConfig(): Promise<Uint8Array> {
    return this.hasWiredFrame
      ? await this.readWiredBlock(0x84, 0, G5_CONFIG_LENGTH)
      : await this.readWireless(0x44, 0, G5_CONFIG_LENGTH)
  }

  async readConfig(): Promise<Uint8Array> {
    const cfg = await this.readRawConfig()
    G5Protocol.validateConfig(cfg)
    if (this.hasPowerProfile) this.validatePowerConfig(cfg)
    return cfg
  }

  /**
   * Guarded config read for four opt-in models.
   * - MK75: retry only signed sleeping replies (FF FF absent) up to 5 reads at 100 ms.
   * - K98 family reference: require two identical signed replies before returning.
   */
  private async readStablePowerConfig(): Promise<Uint8Array> {
    if (this.power?.protection === 'counter-check') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const cfg = await this.readRawConfig()
        if (cfg.length !== G5_CONFIG_LENGTH || cfg[126] !== 0x5a || cfg[127] !== 0xa5) {
          throw new Error('配置块缺少有效的 5A A5 标记，已取消操作；请确认键盘已连接。')
        }
        if (cfg[56] === 0xff && cfg[57] === 0xff) return cfg
        if (attempt < 4) await sleep(100)
      }
      throw new Error('键盘处于休眠或尚未就绪（配置块未通过 FF FF 校验）；请按任意键唤醒后重试。')
    }
    let previous: Uint8Array | null = null
    let lastError: unknown = null
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const raw = await this.readRawConfig()
        G5Protocol.validateConfig(raw)
        if (this.power?.protection === 'nonzero-check') this.validatePowerConfig(raw)
        if (!this.power?.protection && previous) return raw
        if (previous && previous.every((v, i) => v === raw[i])) return raw
        previous = raw
        // Stable-read evidence is for the K98 config transaction; counter-check returns above.
        if (!this.power?.protection) return raw
      } catch (error) {
        previous = null
        lastError = error
      }
      if (attempt < 3) await sleep(120)
    }
    if (lastError) throw lastError
    throw new Error('配置块连续读取不一致，已取消写入；请稍后重试。')
  }

  /** Record a verified config read or accepted write, for UI display (not used to write stale data). */
  private rememberZones(cfg: Uint8Array): void {
    if (this.lightZones.length > 0) {
      this.zoneValues = decodeG5LightZones(this.lightZones, cfg)
      this.zoneRaw = Uint8Array.from(cfg)
    }
  }

  /** Last validated/successfully read-back config block of this session (conflict-check base only). */
  getLightZoneSnapshot(): Uint8Array | null {
    return this.zoneRaw ? Uint8Array.from(this.zoneRaw) : null
  }

  /**
   * Read-modify-write the 128-byte config block with read-back verification.
   * Config writes reset the live-frame comparison cache on the device side via
   * `configVersion`, so the first stream frame after a restore is always sent.
   */
  private async writeConfig(cfg: Uint8Array, settleMs = 50): Promise<void> {
    if (cfg.length !== G5_CONFIG_LENGTH) throw new Error('配置块长度必须为 128 字节。')
    const next = new Uint8Array(cfg)
    next[126] = 0x5a
    next[127] = 0xa5
    this.validatePowerConfig(next)
    if (this.hasWiredFrame) {
      if (next[14] !== 0) {
        throw new Error('键盘当前不在 USB 有线模式（config[14]≠0），请切换到 USB 模式或改用 2.4G 连接。')
      }
      await this.sendWiredData(0x04, 0, next)
    } else if (this.hasPowerProfile) {
      // Opt-in boards use upstream MK75 layout B: setLed sub=0 (not KS99's operation-1 legacy path), ACK each packet.
      await this.sendWirelessData(0x04, next, 20, true, 0)
    } else {
      await this.sendWirelessData(0x04, next, 20)
    }
    await sleep(settleMs)
    const back = await this.readConfig()
    if (back.length !== next.length || back.some((v, i) => v !== next[i])) {
      throw new Error('配置写入未被设备接受（回读不一致）。')
    }
    this.rememberZones(back)
    this.configVersion++
  }

  /** Serialize whole config read-modify-write transactions, not just individual HID transfers. */
  private configExclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.configLock.then(task, task)
    this.configLock = run.then(() => undefined, () => undefined)
    return run
  }

  /** Guarded four-model config I/O also waits for/prevents live frames, so an RGB page cannot land inside an RMW. */
  private powerConfigExclusive<T>(task: () => Promise<T>): Promise<T> {
    if (!this.hasPowerProfile) return this.configExclusive(task)
    const run = this.frameLock.then(() => this.configExclusive(task))
    this.frameLock = run.then(() => undefined, () => undefined)
    return run
  }

  private frameExclusive<T>(task: () => Promise<T>): Promise<T> {
    if (!this.hasPowerProfile) return task()
    const run = this.frameLock.then(task, task)
    this.frameLock = run.then(() => undefined, () => undefined)
    return run
  }

  private requireZoneIo(): void {
    if (!this.hasPowerProfile || this.lightZones.length === 0) {
      throw new Error('该机型未配置经确认的 G5 灯区读写。')
    }
    if (this.power?.zonesWiredOnly && !this.hasWiredFrame) {
      throw new Error('该机型的灯区读写仅支持直连 USB，请使用数据线连接后重试。')
    }
  }

  /**
   * Read the model's declared light zones from a fresh, stable config block.
   * Never reads stale cached values and never uses K98Pro's effect-table offsets.
   */
  async readLightZones(): Promise<G5LightZoneValues> {
    this.requireZoneIo()
    return this.powerConfigExclusive(async () => {
      const cfg = await this.readStablePowerConfig()
      this.rememberZones(cfg)
      return this.getLightZones()
    })
  }

  /** Complete guarded snapshot used by UI confirmation/apply; never exposes partial packets. */
  async inspectPowerConfig(): Promise<{ zones: G5LightZoneValues; snapshot: Uint8Array }> {
    this.requireZoneIo()
    return this.powerConfigExclusive(async () => {
      const cfg = await this.readStablePowerConfig()
      this.rememberZones(cfg)
      return { zones: this.getLightZones(), snapshot: Uint8Array.from(cfg) }
    })
  }

  /**
   * Partial config-block update of the named zones/fields only. Validation happens
   * before any read/write. All other bytes are preserved; writes are serialized,
   * verified by full-block readback, and an empty patch performs no I/O.
   */
  async writeLightZones(patch: unknown, baseBefore?: Uint8Array, options?: { acknowledgeInferred?: boolean }): Promise<G5LightZoneValues> {
    const clean = validateG5LightZonePatch(this.lightZones, patch)
    // An empty patch must perform no I/O, even when disconnected.
    if (Object.keys(clean).length === 0) return this.getLightZones()
    this.requireZoneIo()
    if (this.power?.evidence === 'inferred' && options?.acknowledgeInferred !== true) {
      throw new Error('该机型灯区映射仍是同代实验推定，尚未真机核对。请先勾选确认实验模式后再写入。')
    }
    return this.powerConfigExclusive(async () => {
      const cfg = await this.readStablePowerConfig()
      const planned = Uint8Array.from(cfg)
      if (baseBefore && (baseBefore.length !== G5_CONFIG_LENGTH || cfg.some((b, i) => b !== baseBefore[i]))) {
        throw new Error('配置在确认后被其他设置改变，本次灯区写入已取消；请重新读取后再应用。')
      }
      for (const [id, fields] of Object.entries(clean)) {
        const zone = this.lightZones.find((item) => item.id === id)
        if (!zone) throw new RangeError(`该机型没有可写的灯区：${id}`)
        for (const [field, value] of Object.entries(fields)) {
          const spec = zone.fields[field as G5ZoneFieldName]
          if (!spec || value === undefined) throw new RangeError(`灯区 ${id}.${field} 未开放`)
          planned[spec.at] = value
        }
      }
      const settleMs = this.power?.protection === 'nonzero-check' ? 350 : 130
      await this.writeConfig(planned, settleMs)
      return this.getLightZones()
    })
  }

  /** Build the 512-byte effect palette (legacy BuildPalette): all 21 colour slots + tail. */
  buildPalette(effectId: number, color: Rgb, rainbow: boolean): Uint8Array {
    const palette = new Uint8Array(G5_PALETTE_LENGTH)
    // 设备实测：槽 0 全 0；槽 1..13 标准 7 色；槽 14..20 全 0。
    for (let e = 1; e <= 13; e++) palette.set(STOCK_COLORS, e * 21)
    if (effectId >= 1 && effectId <= 13 && !rainbow) {
      const start = effectId * 21
      if (start + 3 <= palette.length) {
        palette[start] = color.r & 0xff
        palette[start + 1] = color.g & 0xff
        palette[start + 2] = color.b & 0xff
      }
    }
    palette.set(PALETTE_TAIL, PALETTE_TAIL_OFFSET)
    return palette
  }

  private async writePalette(palette: Uint8Array): Promise<void> {
    if (this.hasWiredFrame) await this.sendWiredData(0x0a, 0, palette)
    else if (this.hasPowerProfile) await this.sendWirelessData(0x09, palette, 20, true, 0)
    else await this.sendWirelessData(0x09, palette, 20)
  }

  // ------------------------------------------------------------ lighting commands

  /** Wired live frame: report 0x06 cmd 0x08, 378 B = 126 x RGB (KS99 legacy). */
  async sendWiredFrame(colors: Map<number, Rgb>): Promise<void> {
    return this.frameExclusive(() => this.sendWiredFrameUnlocked(colors))
  }

  private async sendWiredFrameUnlocked(colors: Map<number, Rgb>): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) return
    const frame = new Uint8Array(G5_WIRED_FRAME_LENGTH)
    frame[0] = G5_WIRED_REPORT_ID
    frame[1] = 0x08
    frame[2] = 0x00
    frame[3] = 0x00
    frame[4] = 0x01
    frame[5] = 0x00
    frame[6] = 0x7a // 378 bytes = 126 * RGB
    frame[7] = 0x01
    let lit = 0
    for (let led = 0; led < this.ledCount; led++) {
      const c = colors.get(led)
      if (!c) continue
      frame[8 + led * 3] = c.r & 0xff
      frame[8 + led * 3 + 1] = c.g & 0xff
      frame[8 + led * 3 + 2] = c.b & 0xff
      if (c.r || c.g || c.b) lit++
    }
    const started = Date.now()
    await this.exclusive(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await wired.setFeature(frame)
          return
        } catch (error) {
          if (attempt >= 2) throw error
          await sleep(7)
        }
      }
    })
    const now = Date.now()
    this.lastFrameAtMs = now
    this.lastFramePages = 1
    this.lastFrameGroups = lit
    this.lastFramePayloadBytes = 126 * 3
    this.lastFrameSendMs = now - started
  }

  /**
   * 2.4G live frame (0x08 direct, KS99 legacy SendWirelessDirectAsync).
   * The payload is bit-depth grouped; protocol-level retries are not used and no
   * ACK is awaited (0x08 is fire-and-forget on 0x13 receivers).
   */
  async sendWirelessDirect(colors: Map<number, Rgb>): Promise<void> {
    return this.frameExclusive(() => this.sendWirelessDirectUnlocked(colors))
  }

  private async sendWirelessDirectUnlocked(colors: Map<number, Rgb>): Promise<void> {
    const { payload, lit } = buildWirelessDirectPayload(colors, this.ledCount)
    if (payload.length === 0) {
      await this.sendWirelessLayer2Unlocked({ r: 0, g: 0, b: 0 })
      this.lastFramePages = 1
      this.lastFrameGroups = 0
      this.lastFramePayloadBytes = 3
      this.lastFrameSendMs = 0
      return
    }
    const pages = Math.max(1, Math.ceil(payload.length / 14))
    const started = Date.now()
    for (let page = 0; page < pages; page++) {
      const off = page * 14
      const take = Math.min(14, payload.length - off)
      const frame = new Uint8Array(G5_WIRELESS_FRAME_LENGTH)
      frame[0] = G5_WIRELESS_REPORT_ID
      frame[1] = 0x08
      frame[2] = pages & 0xff
      frame[3] = page & 0xff
      frame[4] = ((1 << 4) | (take & 0x0f)) & 0xff
      frame.set(payload.subarray(off, off + take), 5)
      frame[19] = wirelessChecksum(frame)
      await this.exclusive(async () => {
        await this.connection.write(frame)
      })
      if (page < pages - 1) await sleep(2)
    }
    const now = Date.now()
    this.lastFrameAtMs = now
    this.lastFramePages = pages
    // legacy reports the lit LED count here (not the group count).
    this.lastFrameGroups = lit
    this.lastFramePayloadBytes = payload.length
    this.lastFrameSendMs = now - started
  }

  /**
   * Send a pre-encoded 0x08 layer-1 group payload (already `[R,G,B,count,led…]`
   * records, <= 199 bytes when produced by the quantizer/planner). No ACK wait.
   * Returns false without sending when the payload exceeds the 199-byte record
   * budget (caller falls back to the vendor bit-depth grouping).
   */
  async sendWirelessRecordPayload(payload: Uint8Array, litCount: number): Promise<boolean> {
    if (!this.hasPowerProfile) return this.sendWirelessRecordPayloadUnlocked(payload, litCount)
    return this.frameExclusive(() => this.sendWirelessRecordPayloadUnlocked(payload, litCount))
  }

  private async sendWirelessRecordPayloadUnlocked(payload: Uint8Array, litCount: number): Promise<boolean> {
    if (payload.length === 0) return false
    if (payload.length > 199) return false
    const pages = Math.max(1, Math.ceil(payload.length / 14))
    const started = Date.now()
    for (let page = 0; page < pages; page++) {
      const off = page * 14
      const take = Math.min(14, payload.length - off)
      const frame = new Uint8Array(G5_WIRELESS_FRAME_LENGTH)
      frame[0] = G5_WIRELESS_REPORT_ID
      frame[1] = 0x08
      frame[2] = pages & 0xff
      frame[3] = page & 0xff
      frame[4] = ((1 << 4) | (take & 0x0f)) & 0xff
      frame.set(payload.subarray(off, off + take), 5)
      frame[19] = wirelessChecksum(frame)
      await this.exclusive(async () => {
        await this.connection.write(frame)
      })
      if (page < pages - 1) await sleep(2)
    }
    const now = Date.now()
    this.lastFrameAtMs = now
    this.lastFramePages = pages
    this.lastFrameGroups = litCount
    this.lastFramePayloadBytes = payload.length
    this.lastFrameSendMs = now - started
    return true
  }

  /** Layer-2 direct colour packet (all-black clear / audio-level fallback). */
  async sendWirelessLayer2(color: Rgb): Promise<void> {
    return this.frameExclusive(() => this.sendWirelessLayer2Unlocked(color))
  }

  private async sendWirelessLayer2Unlocked(color: Rgb): Promise<void> {
    const frame = new Uint8Array(G5_WIRELESS_FRAME_LENGTH)
    frame[0] = G5_WIRELESS_REPORT_ID
    frame[1] = 0x08
    frame[2] = 1
    frame[3] = 0
    frame[4] = ((2 << 4) | 3) & 0xff
    frame[5] = color.r & 0xff
    frame[6] = color.g & 0xff
    frame[7] = color.b & 0xff
    frame[19] = wirelessChecksum(frame)
    await this.exclusive(async () => {
      await this.connection.write(frame)
      this.lastFrameAtMs = Date.now()
    })
  }

  /** ShowFrameAsync: wired single 520 B frame, or 2.4G 0x08 direct groups. */
  async showFrame(colors: Map<number, Rgb>): Promise<void> {
    if (this.hasWiredFrame) await this.sendWiredFrame(colors)
    else await this.sendWirelessDirect(colors)
  }

  async sendAudioLevel(level: number): Promise<void> {
    const c = Math.max(0, Math.min(255, Math.trunc(level)))
    await this.sendAudioColor({ r: c, g: c, b: c })
  }

  async sendAudioColor(color: Rgb): Promise<void> {
    if (this.hasWiredFrame) {
      const map = new Map<number, Rgb>()
      for (let i = 0; i < this.ledCount; i++) map.set(i, color)
      await this.sendWiredFrame(map)
      return
    }
    await this.sendWirelessLayer2(color)
  }

  async sendClear(): Promise<void> {
    if (this.hasWiredFrame) {
      await this.sendWiredFrame(new Map())
      return
    }
    await this.sendWirelessLayer2({ r: 0, g: 0, b: 0 })
  }

  /**
   * Legacy ApplyEffectAsync behavior:
   *  effectId 0 = off (per-key flag cleared); 1..18 tintable palette effect;
   *  21 = custom per-key mode. Brightness is already the 0..9 baked level,
   *  speedLevel the 0..4 level; rainbow sets the low nibble 7.
   */
  async applyEffect(
    effectId: number,
    brightness: number,
    speedLevel: number,
    rainbow: boolean,
    color: Rgb,
  ): Promise<void> {
    return this.mainEffect(() => this.applyEffectUnlocked(effectId, brightness, speedLevel, rainbow, color))
  }

  private async applyEffectUnlocked(
    effectId: number,
    brightness: number,
    speedLevel: number,
    rainbow: boolean,
    color: Rgb,
  ): Promise<void> {
    const cfg = await this.readConfig()
    if (effectId === 0) {
      cfg[9] = 0
      cfg[10] = 0
      await this.writeConfig(cfg)
      return
    }
    if (effectId !== 21) {
      const palette = this.buildPalette(effectId, color, rainbow)
      await this.writePalette(palette)
    }
    cfg[9] = effectId === 21 ? 1 : 0
    cfg[10] = effectId & 0xff
    cfg[11] = 0x20
    if (effectId >= 1 && effectId <= 18) {
      // 设备实测（KS99）：效果参数对 0x3A..0x5D，pair = 56 + 2*id；亮度 0..4、速度 0..4。
      const pair = 56 + 2 * effectId
      cfg[pair] = Math.max(0, Math.min(this.lightMax, Math.trunc(brightness)))
      cfg[pair + 1] = (((Math.max(0, Math.min(4, Math.trunc(speedLevel))) & 0x0f) << 4) | (rainbow ? 7 : 0)) & 0xff
    } else if (effectId === 21) {
      cfg[117] = Math.max(0, Math.min(this.lightMax, Math.trunc(brightness)))
    }
    await this.writeConfig(cfg)
  }

  /** Static colour = effect 1 at max brightness, speed 2 (Single colour, not rainbow). */
  async setStaticColor(color: Rgb): Promise<void> {
    await this.applyEffect(1, this.lightMax, 2, false, color)
  }

  /** Main-light effect updates opt-in models while keeping strip/zone bytes untouched. */
  private mainEffect<T>(task: () => Promise<T>): Promise<T> {
    return this.hasPowerProfile ? this.powerConfigExclusive(task) : this.configExclusive(task)
  }

  /**
   * Persistent per-key colours: three 126-byte R/G/B planes.
   * Wired: cmd 0x06 index 0. Wireless: cmd 0x02, KS99 legacy passes operation 0.
   * Then config[9]=1, [10]=21, [11]=0x20, [117]=brightness, verified write.
   */
  async setPerKey(colors: Map<number, Rgb>, brightness: number, _speedLevel: number): Promise<void> {
    return this.mainEffect(() => this.setPerKeyUnlocked(colors, brightness))
  }

  private async setPerKeyUnlocked(colors: Map<number, Rgb>, brightness: number): Promise<void> {
    const cfg = await this.readConfig()
    const payload = new Uint8Array(G5_LED_COUNT * 3)
    for (const [index, color] of colors) {
      if (index < 0 || index >= G5_LED_COUNT) continue
      payload[index] = color.r & 0xff
      payload[G5_LED_COUNT + index] = color.g & 0xff
      payload[G5_LED_COUNT * 2 + index] = color.b & 0xff
    }
    if (this.hasWiredFrame) {
      await this.sendWiredData(0x06, 0, payload)
    } else {
      // Kept as a best-effort attempt exactly like the legacy plugin; the receiver may
      // ignore it (wired write or read-back is the only verified path).
      await this.sendWirelessData(0x02, payload, 6, false, 0)
    }
    cfg[9] = 1
    cfg[10] = 21
    cfg[11] = 0x20
    cfg[117] = Math.max(0, Math.min(this.lightMax, Math.trunc(brightness)))
    await this.writeConfig(cfg)
  }

  // ------------------------------------------------------------------ settings

  /** Tap threshold / sleep / debounce in the shared 0x04 config block. */
  async applyDeviceSettings(tapMs: number, sleepUnits30s: number, debounceLevel: number): Promise<void> {
    return this.mainEffect(async () => {
    const cfg = await this.readConfig()
    // OEM stores debounce 0..4 (UI shows value + 1); disabled or 0 maps to 0.
    cfg[3] = debounceLevel <= 0 ? 0 : Math.max(0, Math.min(4, Math.trunc(debounceLevel) - 1))
    cfg[22] = Math.max(0, Math.min(127, Math.trunc(tapMs)))
    // Hardware accepts only 9 sleep steps (2,3,4,6,8,10,20,30,40 units of 30 s).
    cfg[24] = normalizeSleepLevel(sleepUnits30s) & 0xff
    await this.writeConfig(cfg)
    })
  }

  /**
   * Ambient strip fields at config[18..21]. KS99 has only the ambient light bar;
   * the `side` strip is accepted for API parity and ignored (as in legacy).
   */
  async applyStrips(
    ambient: StripLightingSettings,
    side: StripLightingSettings,
    _baseEffect: StripBaseEffect | null = null,
  ): Promise<void> {
    if (this.hasPowerProfile) {
      // Four Lingbao models have different strip layouts. The generic KS99 ambient
      // callback cannot map ambient vs side safely; only the explicit zone API may write.
      throw new Error('该机型的侧灯/灯条已分开管理，请到“电量与灯区”操作；通用灯条写入不会改动灯区。')
    }
    return this.configExclusive(async () => {
      this.setStripSettings(ambient, side)
      const cfg = await this.readConfig()
      const a = normalizeStrip(ambient)
      cfg[18] = a.mode
      cfg[19] = Math.max(0, Math.min(7, a.color))
      cfg[20] = a.brightness
      cfg[21] = a.speed
      await this.writeConfig(cfg)
    })
  }

  // -------------------------------------------------------------- keymap / macros

  private async sendLayer(layer: number, table: Uint8Array): Promise<void> {
    if (this.hasWiredFrame) {
      await this.sendWiredData(0x03, layer, table)
      await sleep(50)
      return
    }
    // 2.4G best-effort attempt (KS99 legacy): 0x01 writes, layer in byte4 high nibble.
    await this.sendWirelessData(0x01, table, 15, false, layer & 0x0f)
    await sleep(50)
  }

  async readLayer(layer: number): Promise<Uint8Array> {
    if (!this.hasWiredFrame) throw new Error('键位读取仅支持有线连接。')
    layer = Math.max(0, Math.min(3, Math.trunc(layer)))
    let lastError: Error | null = null
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const table = await this.readWiredBlock(0x83, layer, G5_LAYER_LENGTH)
        if (table.every((b) => b === 0)) throw new Error('读回的键位表为空。')
        return table
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error))
        if (attempt < 3) await sleep(120 * attempt)
      }
    }
    throw lastError ?? new Error(`读取键位表失败（层 ${layer}）。`)
  }

  async applySlotCodes(
    slotCodes: Map<number, number>,
    layer: number,
    baseTable?: Uint8Array | null,
  ): Promise<void> {
    layer = Math.max(0, Math.min(3, Math.trunc(layer)))
    const base = baseTable && baseTable.length === G5_LAYER_LENGTH
      ? new Uint8Array(baseTable)
      : this.mapping.defaultTable(layer)
    await this.sendLayer(layer, writeSlotCodes(base, slotCodes))
  }

  async restoreLayer(layer: number): Promise<void> {
    layer = Math.max(0, Math.min(3, Math.trunc(layer)))
    await this.sendLayer(layer, this.mapping.defaultTable(layer))
  }

  async restoreKeyMaps(): Promise<void> {
    for (let i = 0; i < 4; i++) await this.sendLayer(i, this.mapping.defaultTable(i))
  }

  /**
   * Macro table: [N x (offset u16le, length u16le)] then bodies
   * [nameChars*2][name UTF-16LE][events: flag, delay hi/mid/lo, code].
   * Total size is bounded by the model's macro buffer (键位配置 MacroBufferSize),
   * and blocks are hard-capped at 8 (block >= 8 is firmware flash).
   */
  async applyMacroTable(table: Array<{ name: string; steps: Array<{ usage: number; down: boolean; delayMs: number; mouse: boolean }> }>): Promise<void> {
    const bodies: Uint8Array[] = []
    for (const entry of table) {
      // 设备实测（2026-12-25）：0x05 只包含非空宏（紧凑列表）；空宏/占位槽不写入。
      if (entry.steps.length === 0) continue
      const safeName = !entry.name ? 'M' : entry.name
      const nameChars = Math.min(safeName.length, 16)
      const steps = entry.steps.slice()
      if (steps.length > 0 && steps[steps.length - 1].down) {
        const last = steps[steps.length - 1]
        steps.push({ usage: last.usage, down: false, delayMs: 0, mouse: last.mouse })
      }
      const body: number[] = [nameChars * 2]
      for (let i = 0; i < nameChars; i++) {
        const code = safeName.charCodeAt(i)
        body.push(code & 0xff)
        body.push((code >> 8) & 0xff)
      }
      for (const step of steps) {
        const delay = Math.min(0xfffff, Math.max(3, Math.abs(Math.trunc(step.delayMs))))
        let type: number
        let code: number
        if (step.mouse || step.usage >= 0xf0) {
          type = 2
          code = step.usage === 0x01 || step.usage === 0xf0 ? 1
            : step.usage === 0x03 || step.usage === 0xf1 ? 4
              : step.usage === 0x02 || step.usage === 0xf2 ? 2
                : 1
        } else if (step.usage >= 0xe0 && step.usage <= 0xe7) {
          type = 1
          code = step.usage
        } else {
          type = 0
          code = step.usage
        }
        body.push(((step.down ? 0x80 : 0) | (type << 4) | ((delay >> 16) & 0x0f)) & 0xff)
        body.push((delay >> 8) & 0xff)
        body.push(delay & 0xff)
        body.push(code & 0xff)
      }
      bodies.push(Uint8Array.from(body))
    }
    if (bodies.length === 0) return
    const headerSize = 4 * bodies.length
    let total = headerSize
    for (const b of bodies) total += b.length
    const maxBytes = G5_MACRO_BLOCK_SIZE * this.maxMacroBlocks
    if (total > maxBytes) {
      throw new Error(`宏内容超过 ${maxBytes} 字节上限（KB.ini MacroBufferSize=${maxBytes}），请精简宏步骤。`)
    }
    const store = new Uint8Array(total)
    let offset = headerSize
    for (let i = 0; i < bodies.length; i++) {
      store[i * 4] = offset & 0xff
      store[i * 4 + 1] = (offset >> 8) & 0xff
      store[i * 4 + 2] = bodies[i].length & 0xff
      store[i * 4 + 3] = (bodies[i].length >> 8) & 0xff
      store.set(bodies[i], offset)
      offset += bodies[i].length
    }
    let blockCount = Math.max(1, Math.ceil(total / G5_MACRO_BLOCK_SIZE))
    if (blockCount > this.maxMacroBlocks || blockCount > G5_MACRO_MAX_BLOCKS) {
      throw new Error(`宏存储不能超过 ${this.maxMacroBlocks} 个 512 字节区块（KB.ini MacroBufferSize=${maxBytes}）。`)
    }
    if (blockCount > G5_MACRO_MAX_BLOCKS) blockCount = G5_MACRO_MAX_BLOCKS
    if (this.hasWiredFrame) {
      const padded = new Uint8Array(blockCount * G5_MACRO_BLOCK_SIZE)
      padded.set(store, 0)
      await this.sendWiredData(0x05, 0, padded)
      await sleep(50)
    } else {
      for (let block = 0; block < blockCount; block++) {
        const data = new Uint8Array(G5_MACRO_BLOCK_SIZE)
        const copy = Math.max(0, Math.min(G5_MACRO_BLOCK_SIZE, total - block * G5_MACRO_BLOCK_SIZE))
        if (copy > 0) data.set(store.subarray(block * G5_MACRO_BLOCK_SIZE, block * G5_MACRO_BLOCK_SIZE + copy), 0)
        await this.sendWirelessData(0x03, data, 15, false, block & 0x0f)
      }
      await sleep(50)
    }
  }

  /** Single-macro write helper mirroring legacy ApplyMacroAsync (M1..M15 slots). */
  async applyMacro(
    macroIndex: number,
    name: string,
    steps: Array<{ usage: number; down: boolean; delayMs: number }>,
    layer: number,
    slots: number[],
    loopMode: number,
    repeatCount: number,
  ): Promise<void> {
    const table: Array<{ name: string; steps: Array<{ usage: number; down: boolean; delayMs: number; mouse: boolean }> }> = [
      { name: 'IDLE', steps: [] },
      ...Array.from({ length: 15 }, (_, i) => ({ name: `M${i + 1}`, steps: [] as Array<{ usage: number; down: boolean; delayMs: number; mouse: boolean }> })),
    ]
    const slotIndex = Math.max(1, Math.min(15, Math.trunc(macroIndex)))
    table[slotIndex] = {
      name: !name ? `M${slotIndex}` : name,
      steps: steps.map((s) => ({ usage: s.usage, down: s.down, delayMs: s.delayMs, mouse: s.usage >= 0xf0 && s.usage <= 0xf2 })),
    }
    await this.applyMacroTable(table)
    const unique = [...new Set(slots.filter((s) => s >= 0 && s <= 125))]
    if (unique.length > 0) {
      // 只写了一条非空宏时，它在紧凑宏表里的下标是 0。
      const compact = table.filter((t) => t.steps.length > 0).length === 1 ? 0 : slotIndex - 1
      const codes = new Map<number, number>()
      for (const slot of unique) {
        codes.set(slot, ((0x03 << 24) | ((loopMode & 0xff) << 16) | ((repeatCount & 0xff) << 8) | (compact & 0xff)) >>> 0)
      }
      await this.applySlotCodes(codes, layer)
    }
  }

  // ------------------------------------------------------------ battery / identity

  /**
   * Read battery: wired cmd 0x87 index 2, wireless cmd 0x4A. Reply payload is
   * [percent, flags]; flags 0x01 battery, 0x10 charging, 0x11 charged.
   * NEVER uses 0x06 on the 2.4G channel (factory reset on 0x13 receivers).
   */
  async readBattery(): Promise<BatteryReading> {
    this.lastBatteryAttemptAtMs = Date.now()
    try {
      const reply = this.hasWiredFrame
        ? await this.readWiredBlock(0x87, 2, 2)
        : await this.readWireless(0x4a, 0, 2, 2500)
      return decodeG5Battery(reply[0], reply[1])
    } catch {
      return { percent: null, charging: false, state: 'unavailable', flags: 0 }
    }
  }

  /** No-op on KS99 (no screen clock); kept so clock_sync can answer consistently. */
  syncClock(_now: Date): void {
    // KS99 legacy SyncClockAsync => Task.CompletedTask
  }

  close(): void {
    if (this.disposed) return
    this.disposed = true
    try { this.connection.close() } catch { /* ignore */ }
    if (this.wiredFeature && this.wiredFeature !== this.connection) {
      try { this.wiredFeature.close() } catch { /* ignore */ }
    }
    this.wiredFeature = null
  }
}
