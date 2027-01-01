/**
 * One SinoWealth G5 keyboard (KS99 / Lingbao K98 · MK75 · K87 · K75).
 *
 * Shared by the generic G5 host and every G5-family module. Model parameters
 * (VID/PID, LED count, key layout, Psd identity, macro buffer) come from the
 * module's model JSON; only the IC2481 G5 protocol constants live in code.
 *
 * Occupancy notes (versus the old .NET KS99 Node backend):
 *  - idle = only a 2 s wireless battery poll; no frame timers, no polling of
 *    lights/config while nothing streams (all config I/O is command-driven);
 *  - live frames go through StreamSink's per-device slot (one in-flight frame,
 *    newer frames coalesce), and this device drops identical frames before any
 *    HID traffic (wired: 520-byte feature frame; 2.4G: quantized 0x08 groups);
 *  - wired 520-byte set-feature sends are serialized and only reset their
 *    comparison cache after a config write (configVersion), never per frame;
 *  - 2.4G frames are colour-quantized + palette/keyframe planned so a typical
 *    effect needs a handful of 14-byte pages instead of 27+ pages;
 *  - stop/dispose is idempotent; all timers/pumps/producers are torn down.
 */
import {
  BLACK,
  isBlack,
  rgbEquals,
  rgbToHex,
  type Rgb,
} from '../shared/color'
import { roundEven } from './music-tuning'

/** Brightness scaling matching KS99 KeyboardLighting.ShowFrame (round(c * k)). */
function scaleColor(color: Rgb, factor: number): Rgb {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return { r: clamp(color.r * factor), g: clamp(color.g * factor), b: clamp(color.b * factor) }
}
import {
  enumerateHidInterfaces,
  hidIdentityHash,
  type HidInterfaceInfo,
} from './hid-native'
import {
  G5Protocol,
  parsePsd,
  type BatteryReading,
  type G5Connection,
  type G5ProtocolOptions,
  type StripBaseEffect,
  type StripLightingSettings,
} from './sinowealth-g5-protocol'
import {
  createKeymapMapping,
  type G5KeyLike,
  type KeymapMapping,
} from './sinowealth-g5-keymap'
import {
  adaptivePaletteSize,
  DEFAULT_PALETTE_SIZE,
  quantize,
} from './sinowealth-g5-quantizer'
import {
  encodeWirelessGroups,
  planFrame,
  planFullFrame,
  sameColors,
  WIRELESS_KEYFRAME_INTERVAL,
} from './sinowealth-g5-frames'

export type Json = Record<string, unknown>

export interface G5Model {
  id: string
  displayName: string
  wiredVid: number
  wiredPid: number
  wirelessVid: number
  wirelessPid: number
  layoutWidth: number
  layoutHeight: number
  ledCount: number
  /** 键位配置 Psd identity bytes, as [3,0,0,0,2,12] / "3,0,0,0,2,12" / 12-hex. */
  psd?: number[] | string | null
  keys: G5KeyLike[]
  hiddenKeys?: Array<{ ledIndex?: number; hidUsage?: number; code?: string; label?: string }>
  screen?: unknown
  meta?: {
    psd?: number[] | string | null
    macroBufferSize?: number
    fn1TableHex?: string
    [key: string]: unknown
  } | null
}

export interface G5DeviceSnapshot {
  id: string
  name: string
  model: string
  kind: 'keyboard'
  connection: 'wired' | 'wireless'
  connected: boolean
  ledCount: number
  firmware: string
  batteryPercent?: number | null
  charging?: boolean
  batteryState?: string
  batteryLow?: boolean
  batteryUpdatedAt?: number
}

export interface G5Diagnostics {
  pageDelayMs: number
  paletteSize: number
  fullFrameMode: boolean
  brightnessPercent: number
  lastFramePages: number
  lastFrameGroups: number
  lastFramePayloadBytes: number
  lastFrameSendMs: number
  isWired: boolean
}

export interface G5LightingRequest {
  mode: 'off' | 'effect' | 'static' | 'perkey'
  effectId?: string
  brightness: number
  speed: number
  rainbow?: boolean
  color?: Rgb
  colors?: Map<number, Rgb>
}

export interface G5LightingResult {
  success: boolean
  message: string
}

/**
 * KS99 设备实测（2026-12-25）：配置页亮度 0..4 四档（键位配置 Light=0,1,2,3,4）；
 * K98 的 键位配置 是 Light=0..9（10 档），因此档位上限来自 model.meta.lightMax（默认 4）。
 * 用 roundEven 对齐 旧版 Math.Round。
 */
export function quantizeBrightness(percent: number, max = 4): number {
  const p = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 100))
  const cap = Math.max(0, Math.trunc(max))
  return Math.max(0, Math.min(cap, roundEven((p / 100) * cap)))
}

/** KS99 legacy speed levels 0..4 from 0..100 (5 levels, banker's rounding). */
export function quantizeSpeed(percent: number): number {
  const p = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 50))
  return Math.max(0, Math.min(4, roundEven((p / 100) * 4)))
}

/** Model JSON stores USB IDs as either numbers (Lingbao) or "0x258A" strings (KS99). */
export function normalizeG5ModelIds(model: G5Model): G5Model {
  const id = (value: unknown): number => {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim()) return Number(value.trim());
    return Number.NaN;
  }
  return { ...model, wiredVid: id(model.wiredVid), wiredPid: id(model.wiredPid), wirelessVid: id(model.wirelessVid), wirelessPid: id(model.wirelessPid) }
}

/** KeyboardLighting.EffectTable: effect IDs the firmware page accepts. */
export const G5_EFFECT_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const
const VALID_EFFECT_IDS = new Set<number>([...G5_EFFECT_IDS, 21])

export class G5Device {
  readonly protocol: G5Protocol
  readonly mapping: KeymapMapping
  readonly id: string
  readonly identity: string
  readonly interfacePath: string
  readonly wired: boolean
  readonly vendorId: number
  readonly productId: number
  readonly connection: 'wired' | 'wireless'
  readonly model: G5Model

  private disposed = false
  /** Atomically revoked before asynchronous cleanup; checked at every HID operation. */
  private claimOpen = false
  private emitChanged: (() => void) | null = null
  private batteryPercent: number | null = null
  private charging = false
  private batteryReadAt = 0
  private batteryTimer: ReturnType<typeof setTimeout> | null = null
  private batteryInFlight = false
  private batteryState = 'unknown'
  private batteryLow = false
  private batteryStale = true
  private batteryFreshAt = 0

  private brightness = 100
  private streamColors = new Map<number, Rgb>()
  private framesSinceKeyframe = 0
  private lastWirelessSentAt = 0
  private wirelessPaletteSize = DEFAULT_PALETTE_SIZE
  private wiredFramePeriodOverride: number | null = null
  private streamGen = 0
  /** Last sent wired/2.4G frame digest: identical frames are never re-sent. */
  private lastWiredDigest: string | null = null
  fullFrameMode = true

  private constructor(
    model: G5Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
    connection: G5Connection,
    wiredFeature: G5Connection | null,
    protocolOptions: Omit<G5ProtocolOptions, 'mapping' | 'psd' | 'macroBufferSize'>,
  ) {
    this.model = model
    this.identity = identity
    this.interfacePath = iface.path
    this.wired = !wireless
    this.vendorId = iface.vendorId
    this.productId = iface.productId
    this.connection = wireless ? 'wireless' : 'wired'
    this.mapping = createKeymapMapping(model)
    // Informational/palette data only. Model claims are exclusively manifest.identification;
    // no ownership decision is derived from this value.
    const psdRaw = model.psd ?? model.meta?.psd ?? null
    const psd = parsePsd(psdRaw)
    const macroBufferSize = typeof model.meta?.macroBufferSize === 'number' ? model.meta.macroBufferSize : undefined
    const lightMax = typeof model.meta?.lightMax === 'number' ? model.meta.lightMax : 4
    const power = model.meta?.g5Power ?? null
    // Never hand raw handles to the protocol: every read/write (including an
    // already-running stream pump or queued command) rechecks this device's
    // live, non-disposed claim at the point of HID use. Revocation sets the
    // flag synchronously, and close() releases both owned handles once.
    const primary = G5Device.gatedConnection(connection, () => this.claimed)
    const auxiliary = wiredFeature ? G5Device.gatedConnection(wiredFeature, () => this.claimed) : null
    this.protocol = new G5Protocol(primary, {
      ...protocolOptions,
      mapping: this.mapping,
      psd,
      macroBufferSize,
      lightMax,
      power,
    })
    if (auxiliary) this.protocol.attachWiredFeature(auxiliary)
    this.id = `kb:${hidIdentityHash(identity)}`
  }

  // ----------------------------------------------------------- enumeration

  /**
   * Channel-aware HID collection predicate. The real wired collection is FF00/01
   * (520-byte feature, vendor command reports 0x06); the 2.4G receiver is
   * FF02/02 (20-byte in/out, report 0x13). A bare VID/PID or product string is
   * deliberately insufficient; ownership still requires the identity decision.
   */
  private static matchesModel(iface: HidInterfaceInfo, model: G5Model): boolean {
    const wired = Number.isFinite(model.wiredVid) && Number.isFinite(model.wiredPid) && iface.vendorId === model.wiredVid && iface.productId === model.wiredPid && iface.featureReportLength >= 512 && iface.usagePage === 0xff00 && iface.usage === 0x01
    const wireless = Number.isFinite(model.wirelessVid) && Number.isFinite(model.wirelessPid) && iface.vendorId === model.wirelessVid && iface.productId === model.wirelessPid && iface.outputReportLength >= 20 && iface.usagePage === 0xff02 && iface.usage === 0x02
    return wired || wireless
  }

  /**
   * Stable per-unit identity:
   *  - serial wins when exposed (true per-unit identity);
   *  - otherwise one wired + one wireless interface of the same model are the
   *    same physical keyboard and merge by model;
   *  - several interfaces in the same connection class do not merge (path key).
   */
  static identityFor(
    iface: HidInterfaceInfo,
    model: G5Model | null,
    disambiguateByPath = false,
  ): string {
    // Identity must NOT contain the transport VID/PID: the USB composite device
    // (258A:010C) and the 2.4G receiver (3554:FA09) are different Windows device
    // instances, so the identity is keyed on the model id only (KS99 legacy
    // PhysicalIdentity => "model:<id>"). That merges wired + wireless into one
    // device and lets wired win when both are present.
    const modelKey = model?.id ?? 'g5'
    const serial = iface.serialNumber?.trim()
    if (serial) return `serial:${modelKey}:${serial}`
    if (disambiguateByPath) return `path:${modelKey}:${iface.path.toLowerCase()}`
    return `model:${modelKey}`
  }

  /**
   * returns enumeration candidates only, with the legacy selection ordering.
   * NO HID HANDLE IS OPENED, NO TRAFFIC IS SENT and this is NOT an ownership claim.
   * G5Host authenticates each candidate through the generic identity coordinator.
   */
  static enumerateCandidates(model: G5Model): Array<{ iface: HidInterfaceInfo; wireless: boolean; identity: string }> {
    model = normalizeG5ModelIds(model)
    const vendorIds = [...new Set([model.wiredVid, model.wirelessVid])].filter(Number.isFinite)
    const interfaces: HidInterfaceInfo[] = []
    for (const vid of vendorIds) for (const iface of enumerateHidInterfaces(vid)) if (G5Device.matchesModel(iface, model)) interfaces.push(iface)
    return G5Device.selectCandidates(model, interfaces)
  }

  /** Pure candidate ordering from an already enumerated list; no HID import or I/O. */
  static selectCandidates(
    model: G5Model,
    interfaces: readonly HidInterfaceInfo[],
  ): Array<{ iface: HidInterfaceInfo; wireless: boolean; identity: string }> {
    model = normalizeG5ModelIds(model)
    interfaces = interfaces.filter((iface) => G5Device.matchesModel(iface, model))
    const wiredCount = interfaces.filter((i) => i.featureReportLength >= 512).length
    const wirelessCount = interfaces.filter((i) => i.featureReportLength < 512).length
    const candidates = new Map<string, { iface: HidInterfaceInfo; wireless: boolean }>()
    for (const iface of interfaces) {
      const isWired = iface.featureReportLength >= 512
      const isWireless = iface.outputReportLength >= 20
      if (!isWired && !isWireless) continue
      const disambiguate = isWired ? wiredCount > 1 : wirelessCount > 1
      const identity = G5Device.identityFor(iface, model, disambiguate)
      const wireless = !isWired
      const previous = candidates.get(identity)
      if (previous) {
        if (previous.wireless && !wireless) {
          // wired replaces wireless for the same unit
        } else if (previous.wireless === wireless) {
          const prevScore = previous.iface.featureReportLength + previous.iface.outputReportLength
          const newScore = iface.featureReportLength + iface.outputReportLength
          if (newScore <= prevScore) continue
        } else {
          continue
        }
      }
      candidates.set(identity, { iface, wireless })
    }

    // Legacy ordering only: wired preferred for a merged unit, then report-size score.
    return [...candidates.entries()].map(([identity, selected]) => ({ ...selected, identity }))
  }

  /** Enumeration metadata shared with the kind-neutral identity runtime. */
  static matchesCandidate(iface: HidInterfaceInfo, model: G5Model): boolean {
    return G5Device.matchesModel(iface, model)
  }

  /**
   * Model-agnostic candidate selection for a family module (several models that
   * share the same HID interface signatures but have distinct PSD tokens).
   * One candidate per physical interface; `identity` is a pre-claim fingerprint
   * (model-agnostic) and the real per-model identity is computed after the
   * verified/fallback claim names the model.
   */
  static selectFamilyCandidates(
    models: readonly G5Model[],
    interfaces: readonly HidInterfaceInfo[],
  ): Array<{ iface: HidInterfaceInfo; wireless: boolean; fingerprint: string }> {
    const normalized = models.map((model) => normalizeG5ModelIds(model))
    const matched = interfaces.filter((iface) => normalized.some((model) => G5Device.matchesModel(iface, model)))
    // Prefer wired over wireless per serial/path group; keep distinct physical units.
    const wiredCount = matched.filter((i) => i.featureReportLength >= 512).length
    const wirelessCount = matched.filter((i) => i.featureReportLength < 512).length
    const candidates = new Map<string, { iface: HidInterfaceInfo; wireless: boolean }>()
    for (const iface of matched) {
      const isWired = iface.featureReportLength >= 512
      const isWireless = iface.outputReportLength >= 20
      if (!isWired && !isWireless) continue
      const disambiguate = isWired ? wiredCount > 1 : wirelessCount > 1
      const serial = iface.serialNumber?.trim()
      // Same-unit grouping mirrors identityFor: serial or the single wired/wireless
      // pair merge under one model-agnostic key so wired wins over wireless.
      const fingerprint = serial
        ? `serial:${serial}`
        : disambiguate
          ? `path:${iface.path.toLowerCase()}`
          : 'unit'
      const wireless = !isWired
      const previous = candidates.get(fingerprint)
      if (previous) {
        if (previous.wireless && !wireless) {
          // wired replaces wireless for the same unit
        } else if (previous.wireless === wireless) {
          const prevScore = previous.iface.featureReportLength + previous.iface.outputReportLength
          const newScore = iface.featureReportLength + iface.outputReportLength
          if (newScore <= prevScore) continue
        } else {
          continue
        }
      }
      candidates.set(fingerprint, { iface, wireless })
    }
    return [...candidates.entries()].map(([fingerprint, selected]) => ({ ...selected, fingerprint }))
  }

  /** Owner-side hook for gated lighting/stream commands. */
  private claimGate: (() => boolean) | null = null
  setClaimGate(gate: () => boolean): void { this.claimGate = gate }
  /** Access requires an explicit live claim AND a non-closed device. */
  get claimed(): boolean { return this.claimOpen && !this.disposed && (this.claimGate ? this.claimGate() : false) }
  private static gatedConnection(inner: G5Connection, allowed: () => boolean): G5Connection {
    const requireAllowed = (): void => { if (!allowed()) throw new Error('设备身份尚未确认或已撤销') }
    return {
      setFeature: (frame) => { requireAllowed(); return inner.setFeature(frame) },
      getFeature: (reportId, length) => { requireAllowed(); return inner.getFeature(reportId, length) },
      write: (report) => { requireAllowed(); return inner.write(report) },
      read: async (buffer, timeoutMs) => { requireAllowed(); return await inner.read(buffer, timeoutMs) },
      close: () => { try { inner.close() } catch { /* best effort */ } },
    }
  }
  /**
   * Owner creation after a verified/sole-module identity decision. The
   * connection was opened and observed by the identity runtime; no HID traffic
   * happens here. The auxiliary wired cable channel is deliberately NOT opened
   * from this wireless claim: it is a separate HID interface with no identity or
   * lease decision of its own yet. A future host may pass it only after that
   * interface is independently claimed; until then all owner traffic uses the
   * claimed connection and gated writes stop when the claim is revoked.
   */
  static createClaimed(
    model: G5Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
    connection: G5Connection,
    claimed: boolean,
  ): G5Device {
    if (!claimed) { try { connection.close() } catch { /* best effort */ } throw new Error('identity not claimed') }
    // A wired iface already uses its verified connection as the feature channel.
    // For a wireless claim no sibling HID interface is opened implicitly.
    const wiredFeature: G5Connection | null = iface.featureReportLength >= 512 ? connection : null
    const device = new G5Device(model, iface, wireless, identity, connection, wiredFeature, {
      ledCount: Math.max(1, Math.min(126, Math.trunc(model.ledCount || 126))),
    })
    // The device owns no authority by itself: the host installs a gate bound to
    // the runtime claim. Flipping it closed stops every low-level HID operation
    // atomically, including frames already queued in a protocol/stream pump.
    device.claimOpen = true
    const closeDevice = device.close.bind(device)
    device.close = (): void => { device.claimOpen = false; closeDevice() }
    return device
  }

  /** Explicitly begin idle/owner operations after the caller has installed the device. */
  startOwnerPolling(): void { if (this.claimed) this.startBatteryPolling() }

  /**
   * Wireless battery poll: every 2 s while idle, paused while a stream is
   * actively sending frames (readWireless holds the protocol lock, so polling
   * during live output would add latency and HID traffic). Wired reads are
   * command-driven (`battery_read`) only, so there is no idle timer at all on USB.
   */
  private startBatteryPolling(): void {
    if (this.protocol.hasWiredFrame || this.disposed) return
    if (this.protocol.powerUnlocked) {
      this.startOptInBatteryPolling()
      return
    }
    const schedule = (): void => {
      if (this.disposed) return
      this.batteryTimer = setTimeout(() => void tick(), 2000)
      this.batteryTimer.unref?.()
    }
    const tick = async (): Promise<void> => {
      this.batteryTimer = null
      if (this.disposed) return
      if (this.batteryInFlight) { schedule(); return }
      const busy = (Date.now() - this.protocol.lastFrameAtMs) < 1500
      if (busy) { schedule(); return }
      this.batteryInFlight = true
      try {
        await this.refreshBattery(false)
      } finally {
        this.batteryInFlight = false
        schedule()
      }
    }
    // First read after a short settle delay so opening the device is not spammed.
    this.batteryTimer = setTimeout(() => { this.batteryTimer = null; void tick() }, 1500)
    this.batteryTimer.unref?.()
  }

  /**
   * Opt-in G5 cadence (MK75 upstream): initial read, then 60 s while charging and
   * 5 min on battery/unknown. One read in flight; skip streams. KS99 keeps the above
   * historical timer path unchanged. No command here is ever sent to K98Pro.
   */
  private startOptInBatteryPolling(): void {
    const schedule = (delay: number): void => {
      if (this.disposed) return
      if (this.batteryTimer) clearTimeout(this.batteryTimer)
      this.batteryTimer = setTimeout(() => void tick(), delay)
      this.batteryTimer.unref?.()
    }
    const tick = async (): Promise<void> => {
      this.batteryTimer = null
      if (this.disposed) return
      if (this.batteryInFlight) { schedule(1500); return }
      if (Date.now() - this.protocol.lastFrameAtMs < 1500) { schedule(1500); return }
      this.batteryInFlight = true
      try {
        await this.refreshOptInBattery()
      } finally {
        this.batteryInFlight = false
      }
      if (!this.disposed) schedule(!this.batteryStale && this.charging ? this.protocol.batteryPollMs : this.protocol.batteryIdlePollMs)
    }
    schedule(1500)
  }

  /** Read battery (wired cmd 0x87 index 2 / wireless 0x4A). Opt-in models emit on first reading and changes. */
  async refreshBattery(forceEmit = true): Promise<BatteryReading> {
    if (this.protocol.powerUnlocked) {
      if (this.batteryInFlight) throw new Error('电量正在读取，请稍候。')
      if (forceEmit && this.protocol.lastBatteryAttemptAtMs && Date.now() - this.protocol.lastBatteryAttemptAtMs < this.protocol.batteryMinRefreshMs) {
        throw new Error('电量刚刚读取过，请至少等待 3 秒后再刷新。')
      }
      this.batteryInFlight = true
      try {
        // State changes are always pushed so the home overview and the power page stay in sync.
        return await this.refreshOptInBattery()
      } finally {
        this.batteryInFlight = false
      }
    }
    const reading = await this.protocol.readBattery()
    this.batteryReadAt = Date.now()
    if (reading.percent !== null) {
      const changed = reading.percent !== this.batteryPercent || reading.charging !== this.charging
      this.batteryPercent = reading.percent
      this.charging = reading.charging
      if (changed && forceEmit) this.emitChanged?.()
    }
    return reading
  }

  private async refreshOptInBattery(): Promise<BatteryReading> {
    this.protocol.lastBatteryAttemptAtMs = Date.now()
    const reading = await this.protocol.readBattery()
    const now = Date.now()
    this.batteryReadAt = now
    const previousState = this.batteryState
    const wasStale = this.batteryStale
    this.batteryState = reading.state
    const valid = reading.percent !== null
    const low = valid && reading.percent! <= 20 && !reading.charging
    if (valid) {
      const changed = wasStale || reading.percent !== this.batteryPercent || reading.charging !== this.charging || low !== this.batteryLow || reading.state !== previousState
      this.batteryPercent = reading.percent
      this.charging = reading.charging
      this.batteryLow = low
      this.batteryStale = false
      this.batteryFreshAt = now
      if (changed) this.emitChanged?.()
    } else {
      this.batteryStale = true
      if (!wasStale || previousState !== reading.state) this.emitChanged?.()
    }
    return reading
  }

  // ---------------------------------------------------------- stream tuning

  setWiredFramePeriod(ms: number | null): void {
    this.wiredFramePeriodOverride =
      typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null
  }

  wiredPeriodMs(): number | undefined {
    return this.wiredFramePeriodOverride ?? undefined
  }

  streamCost(): { pages: number; pageDelayMs: number; elapsedMs: number; tuning: Json } {
    return {
      pages: this.protocol.lastFramePages,
      pageDelayMs: this.protocol.pageDelayMs,
      elapsedMs: this.protocol.lastFrameSendMs,
      tuning: this.diagnostics() as unknown as Json,
    }
  }

  snapshot(): G5DeviceSnapshot {
    const snapshot: G5DeviceSnapshot = {
      id: this.id,
      name: this.model.displayName,
      model: this.model.id,
      kind: 'keyboard',
      connection: this.connection,
      connected: true,
      ledCount: this.protocol.ledCount,
      firmware: '未知',
    }
    if (this.protocol.powerUnlocked) {
      snapshot.batteryPercent = this.batteryPercent
      snapshot.charging = this.charging
      snapshot.batteryState = this.batteryStale ? (this.batteryPercent === null ? this.batteryState : 'stale') : this.batteryState
      snapshot.batteryLow = !this.batteryStale && this.batteryLow
      snapshot.batteryUpdatedAt = this.batteryFreshAt
    } else if (this.connection === 'wireless') {
      snapshot.batteryPercent = this.batteryPercent
      snapshot.charging = this.charging
    } else if (this.batteryPercent !== null) {
      snapshot.batteryPercent = this.batteryPercent
      snapshot.charging = this.charging
    }
    return snapshot
  }

  diagnostics(): G5Diagnostics {
    return {
      pageDelayMs: this.protocol.pageDelayMs,
      paletteSize: this.wirelessPaletteSize,
      fullFrameMode: this.fullFrameMode,
      brightnessPercent: this.brightness,
      lastFramePages: this.protocol.lastFramePages,
      lastFrameGroups: this.protocol.lastFrameGroups,
      lastFramePayloadBytes: this.protocol.lastFramePayloadBytes,
      lastFrameSendMs: this.protocol.lastFrameSendMs,
      isWired: this.protocol.hasWiredFrame,
    }
  }

  setStreamTuning(options: {
    pageDelayMs?: number
    paletteSize?: number
    brightnessPercent?: number
    fullFrameMode?: boolean
  }): void {
    if (typeof options.pageDelayMs === 'number' && Number.isFinite(options.pageDelayMs)) {
      this.protocol.pageDelayMs = Math.max(0, Math.min(30, Math.round(options.pageDelayMs)))
    }
    if (typeof options.paletteSize === 'number' && Number.isFinite(options.paletteSize)) {
      this.wirelessPaletteSize = Math.max(0, Math.min(32, Math.round(options.paletteSize)))
    }
    if (typeof options.brightnessPercent === 'number' && Number.isFinite(options.brightnessPercent)) {
      this.brightness = Math.max(0, Math.min(100, Math.round(options.brightnessPercent)))
    }
    if (typeof options.fullFrameMode === 'boolean') {
      this.fullFrameMode = options.fullFrameMode
      if (this.fullFrameMode) {
        this.streamColors.clear()
        this.framesSinceKeyframe = 0
      }
    }
  }

  // ------------------------------------------------------------- lighting

  /**
   * Apply off/effect/static/perkey lighting with KS99 KeyboardLighting semantics
   * (KeyboardLighting.ApplyAsync):
   *  - static with a single colour: colour scaled by brightness/100, then effect 1
   *    at level 9 / speed 2 (setStaticColor); >1 colours take the per-key table;
   *  - perkey: three RGB planes + cfg[117] = brightness level (colour NOT scaled);
   *  - off: cfg[9]=0 cfg[10]=0 only (no extra live frame, matching legacy);
   *  - effect: palette + cfg[10]=id, cfg[56+2*id] = level / speed<<4|rainbow.
   */
  /** Explicit guarded zone read for the four models; fresh I/O, never a cached/default list. */
  async readPowerZones(): Promise<{ zones: Record<string, Partial<StripLightingSettings>>; snapshot: Uint8Array }> {
    return this.protocol.inspectPowerConfig()
  }

  async writePowerZones(
    patch: unknown,
    baseBefore?: Uint8Array,
    options?: { acknowledgeInferred?: boolean },
  ): Promise<Record<string, Partial<StripLightingSettings>>> {
    const written = await this.protocol.writeLightZones(patch, baseBefore, options)
    // An accepted board save invalidates live replay, as with other config writes.
    this.lastWiredDigest = null
    this.streamColors.clear()
    this.framesSinceKeyframe = 0
    return written
  }

  async applyLighting(request: G5LightingRequest): Promise<G5LightingResult> {
    this.brightness = Math.max(0, Math.min(100, Math.round(request.brightness)))
    const brightness = this.brightness
    const lightMax = typeof this.model.meta?.lightMax === 'number' ? this.model.meta.lightMax : 4
    const level = quantizeBrightness(brightness, lightMax)
    const speedLevel = quantizeSpeed(request.speed)

    if (request.mode === 'perkey') {
      const colors = request.colors ?? new Map<number, Rgb>()
      await this.protocol.setPerKey(colors, level, speedLevel)
      const lit = [...colors.values()].filter((c) => !isBlack(c)).length
      return { success: true, message: `已写入键盘逐键颜色（${lit} 键点亮）` }
    }

    if (request.mode === 'static') {
      const colors = request.colors ?? new Map<number, Rgb>()
      if (colors.size > 1) {
        await this.protocol.setPerKey(colors, level, speedLevel)
        return {
          success: true,
          message: `已写入键盘逐键颜色（${[...colors.values()].filter((c) => !isBlack(c)).length} 键点亮）`,
        }
      }
      const base = request.color ?? [...colors.values()][0] ?? { r: 255, g: 255, b: 255 }
      // legacy KeyboardLighting.ApplyAsync: static colour is pre-scaled by brightness/100
      // and then written as effect 1 at fixed level 9 (setStaticColor).
      const scaled = scaleColor(base, brightness / 100)
      await this.protocol.setStaticColor(scaled)
      return { success: true, message: `已设置静态色 ${rgbToHex(base)}` }
    }

    if (request.mode === 'off') {
      // legacy ApplyOffAsync: effect 0 clears cfg[9]/cfg[10]; it does not push a frame.
      await this.protocol.applyEffect(0, 0, 0, false, { r: 0, g: 0, b: 0 })
      return { success: true, message: '已关闭灯效' }
    }

    const effectId = Number.parseInt(request.effectId ?? '', 10)
    if (!Number.isFinite(effectId) || !VALID_EFFECT_IDS.has(effectId)) {
      return { success: false, message: `未知灯效：${request.effectId}` }
    }
    const color = request.color ?? { r: 255, g: 255, b: 255 }
    await this.protocol.applyEffect(effectId, level, speedLevel, request.rainbow === true, color)
    return { success: true, message: `已应用灯效 ${request.effectId}` }
  }

  /**
   * Settings write (legacy ApplyDeviceSettingsCoreAsync): only cfg[3] debounce,
   * cfg[22] tap ms and cfg[24] sleep units in ONE read-modify-write. Strips are
   * only cached here (legacy SetStripState); the `strips` command persists them.
   */
  async applySettings(
    tapMs: number,
    sleepUnits30s: number,
    debounceLevel: number,
    _baseEffect: StripBaseEffect | null,
    strips: { ambient: StripLightingSettings; side: StripLightingSettings } | null,
  ): Promise<void> {
    if (strips) this.protocol.setStripSettings(strips.ambient, strips.side)
    await this.protocol.applyDeviceSettings(tapMs, sleepUnits30s, debounceLevel)
  }

  async applyStrips(
    ambient: StripLightingSettings,
    side: StripLightingSettings,
    baseEffect: StripBaseEffect | null,
  ): Promise<void> {
    await this.protocol.applyStrips(ambient, side, baseEffect)
  }

  /**
   * ShowFrame (live stream / external frame push):
   *  - applies stream brightness scaling (unless the frame is pushed with an
   *    override from tuning that already accounts for it);
   *  - wired: single 520-byte 0x06/0x08 frame, identical frames skipped, send
   *    cost measured so the pump can adapt to the real feature-report latency;
   *  - 2.4G: quantize -> identical skip -> full/delta group planning -> <=199 B
   *    0x08 layer-1 payload; falls back to bit-depth vendor grouping when over.
   */
  async showFrame(incoming: Map<number, Rgb>, brightnessPercentOverride?: number): Promise<void> {
    const brightness = brightnessPercentOverride ?? this.brightness
    let colors = incoming
    if (brightness < 100 && colors.size > 0) {
      const k = brightness / 100
      const scaled = new Map<number, Rgb>()
      for (const [index, color] of colors) scaled.set(index, scaleColor(color, k))
      colors = scaled
    }

    // Live frames follow the KS99 legacy KeyboardLighting.ShowFrame algorithm:
    //  - wired: single 520-byte 0x06/0x08 frame (SendWiredFrameAsync), identical
    //    frames skipped, brightness pre-scaled above;
    //  - 2.4G: adaptive palette quantize -> skip identical frames -> full/delta
    //    group plan -> one or more 0x08 direct pages (no per-page ACK, no 0x06).

    const generation = this.streamGen
    if (this.protocol.hasWiredFrame) {
      const normalized = new Map<number, Rgb>()
      for (let led = 0; led < this.protocol.ledCount; led++) {
        const c = colors.get(led)
        if (c && !isBlack(c)) normalized.set(led, c)
      }
      const digest = this.wiredDigest(normalized)
      // The device's live layer is invalidated by every accepted config write,
      // so a config change always forces the next frame out; otherwise identical
      // frames produce zero HID traffic.
      if (digest === this.lastWiredDigest && generation === this.streamGen) {
        this.protocol.lastFramePages = 0
        this.protocol.lastFrameGroups = 0
        this.protocol.lastFramePayloadBytes = 0
        this.protocol.lastFrameSendMs = 0
        return
      }
      const started = Date.now()
      await this.protocol.sendWiredFrame(normalized)
      this.lastWiredDigest = digest
      this.protocol.lastFrameSendMs = Math.max(this.protocol.lastFrameSendMs, Date.now() - started)
      return
    }

    let hasLit = false
    for (const color of colors.values()) {
      if (!isBlack(color)) { hasLit = true; break }
    }
    if (!hasLit) {
      if (this.streamColors.size > 0 || this.lastWirelessSentAt === 0) {
        this.streamColors.clear()
        this.framesSinceKeyframe = 0
        const started = Date.now()
        await this.protocol.sendClear()
        this.lastWirelessSentAt = Date.now()
        this.protocol.lastFramePages = 1
        this.protocol.lastFrameGroups = 0
        this.protocol.lastFramePayloadBytes = 3
        this.protocol.lastFrameSendMs = Date.now() - started
        return
      }
      // Nothing to do: an all-black wireless direct frame stays dark; avoid
      // re-sending the clear every pump tick.
      this.protocol.lastFramePages = 0
      this.protocol.lastFrameGroups = 0
      this.protocol.lastFramePayloadBytes = 0
      this.protocol.lastFrameSendMs = 0
      return
    }

    let litKeys = 0
    for (const color of colors.values()) if (!isBlack(color)) litKeys++
    const paletteLimit = adaptivePaletteSize(litKeys, this.wirelessPaletteSize)
    const quantized = quantize(colors, paletteLimit)
    if (quantized.size === 0) return

    if (sameColors(quantized, this.streamColors)) {
      this.protocol.lastFramePages = 0
      this.protocol.lastFrameGroups = 0
      this.protocol.lastFramePayloadBytes = 0
      this.protocol.lastFrameSendMs = 0
      return
    }

    const keyframe = this.fullFrameMode || this.framesSinceKeyframe >= WIRELESS_KEYFRAME_INTERVAL
    const planned = keyframe
      ? planFullFrame(quantized, this.streamColors)
      : planFrame(quantized, this.streamColors)
    const recordPayload = encodeWirelessGroups(planned.groups)
    let sent = false
    if (recordPayload.length > 0) {
      sent = await this.protocol.sendWirelessRecordPayload(recordPayload, planned.lit.size)
    }
    if (!sent) {
      // Oversized record set: fall back to the vendor's own bit-depth grouping.
      await this.protocol.sendWirelessDirect(quantized)
    }
    this.streamColors = new Map(planned.lit)
    this.lastWirelessSentAt = Date.now()
    this.framesSinceKeyframe = keyframe ? 0 : this.framesSinceKeyframe + 1
  }

  private wiredDigest(colors: Map<number, Rgb>): string {
    const parts: string[] = []
    for (let led = 0; led < this.protocol.ledCount; led++) {
      const c = colors.get(led)
      parts.push(c ? `${c.r.toString(16).padStart(2, '0')}${c.g.toString(16).padStart(2, '0')}${c.b.toString(16).padStart(2, '0')}` : '......')
    }
    return parts.join('')
  }

  /** Stream stopped: forget the wire state and force the next frame to resend. */
  resetStreamState(): void {
    this.streamGen++
    this.streamColors.clear()
    this.framesSinceKeyframe = 0
    this.lastWiredDigest = null
    this.lastWirelessSentAt = 0
  }

  /** Called by the host whenever any command changed persistent device state. */
  markConfigChanged(): void {
    this.streamGen++
    this.lastWiredDigest = null
    this.lastWirelessSentAt = 0
  }

  async applyKeymap(
    layer: number,
    slotCodes: Map<number, number>,
    baseTable?: Uint8Array | null,
  ): Promise<void> {
    await this.protocol.applySlotCodes(slotCodes, layer, baseTable)
    this.markConfigChanged()
  }

  async restoreLayer(layer: number): Promise<void> {
    await this.protocol.restoreLayer(layer)
    this.markConfigChanged()
  }

  async restoreKeymaps(): Promise<void> {
    await this.protocol.restoreKeyMaps()
    this.markConfigChanged()
  }

  close(): void {
    this.claimOpen = false
    if (this.disposed) return
    this.disposed = true
    this.streamGen++
    if (this.batteryTimer) {
      clearTimeout(this.batteryTimer)
      this.batteryTimer = null
    }
    this.protocol.close()
  }

  get isDisposed(): boolean {
    return this.disposed
  }

  get lastBatteryReadAt(): number {
    return this.batteryReadAt
  }

  get lastBatteryFreshAt(): number {
    return this.batteryFreshAt
  }
}

export { BLACK, rgbEquals, type StripBaseEffect, type StripLightingSettings }
