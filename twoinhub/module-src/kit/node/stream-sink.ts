import { BLACK, parseRgb, type Rgb } from '../shared/color'

export type Json = Record<string, unknown>

/**
 * Frame producer contract shared by music / GIF / screen-sync / external sources.
 * A producer renders frames on its own cadence and hands them to the stream
 * sink; it never sends HID traffic itself.
 */
export interface FrameProducer {
  readonly id: string
  readonly running: boolean
  stop(): Promise<void>
  buildStatus(): Record<string, unknown>
}

/** What the sink needs from one keyboard device to pace live frames. */
export interface StreamTarget {
  readonly id: string
  /** Wired devices default to the 62 ms frame cadence (09 08 streaming). */
  readonly wired: boolean
  /**
   * Optional wired cadence override in ms (music OC / wired tuning profile).
   * Undefined keeps the default 62 ms. Values below the ~47 ms feature report
   * cost are still bounded by the actual send time.
   */
  wiredPeriodMs?(): number | undefined
  showFrame(frame: Map<number, Rgb>): Promise<void>
  /** Cost of the last frame send, used to pace wireless palette frames. */
  streamCost(): { pages: number; pageDelayMs: number; elapsedMs: number; tuning: Json | null }
}

interface PumpState {
  frame: Map<number, Rgb>
  version: number
  sentVersion: number
  active: boolean
  pumping: boolean
  loop: Promise<void>
  framesSent: number
  framesReceived: number
  framesCoalesced: number
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Realtime frame output: owns one frame slot + pacing pump PER DEVICE.
 * Producers (music / GIF / external frame pushes) only call `publish(deviceId, colors)`;
 * the sink handles HID cadence, coalescing and stop semantics. Each device in a
 * module runs independently so a second keyboard can never steal another's frames.
 */
export class StreamSink<D extends StreamTarget> {
  private readonly pumps = new Map<string, PumpState>()
  private framesReceived = 0
  private framesCoalesced = 0
  private lastPumpPeriodMs = 0
  private lastPumpElapsedMs = 0
  private lastStreamError: string | null = null
  private disposed = false
  private readonly wiredFramePeriodMs = 62

  constructor(
    private readonly findDevice: (deviceId: string | null) => D | null,
    private readonly ledLimit: (deviceId: string | null) => number,
  ) {}

  get disposedFlag(): boolean {
    return this.disposed
  }

  get streamActiveFlag(): boolean {
    return this.pumps.size > 0
  }

  /** Pumps are created on demand by publish(); start() exists for host symmetry. */
  start(): void {}

  /**
   * Producer entry: publish a rendered frame for a device (or "*" for the next
   * frame command). Coalesces with any unsent frame for that device.
   */
  publish(deviceId: string, frame: Map<number, Rgb>): void {
    if (this.disposed) return
    const key = deviceId || '*'
    let pump = this.pumps.get(key)
    if (!pump) {
      pump = this.createPump(key, new Map(frame))
      this.pumps.set(key, pump)
    } else {
      if (pump.sentVersion < pump.version) pump.framesCoalesced++
      pump.frame = new Map(frame)
      pump.version++
    }
    pump.active = true
  }

  /** Raw `frame` command: LED index -> #RRGGBB. */
  handleFrameCommand(root: Json): void {
    const key = typeof root.deviceId === 'string' && root.deviceId ? root.deviceId : '*'
    const limit = Math.max(1, Math.min(256, this.ledLimit(key === '*' ? null : key)))
    const colors = new Map<number, Rgb>()
    const rawColors = root.colors
    if (rawColors && typeof rawColors === 'object' && !Array.isArray(rawColors)) {
      for (const [ledText, value] of Object.entries(rawColors as Record<string, unknown>)) {
        const led = Number.parseInt(ledText, 10)
        if (!Number.isInteger(led) || led < 0 || led >= limit) continue
        if (typeof value !== 'string' || !value.trim()) continue
        colors.set(led, parseRgb(value, BLACK))
      }
    }
    this.framesReceived++
    let pump = this.pumps.get(key)
    if (!pump) {
      pump = this.createPump(key, colors)
      this.pumps.set(key, pump)
    } else {
      if (pump.sentVersion < pump.version) this.framesCoalesced++
      pump.frame = colors
      pump.version++
    }
    pump.framesReceived++
    pump.active = true
  }

  clear(deviceId?: string): void {
    if (deviceId) {
      const pump = this.pumps.get(deviceId)
      if (pump) {
        pump.active = false
        this.pumps.delete(deviceId)
      }
      return
    }
    for (const pump of this.pumps.values()) pump.active = false
    this.pumps.clear()
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    // Snapshot loops before clearing the map; otherwise the wait below always sees [].
    const loops = [...this.pumps.values()].map((pump) => pump.loop)
    for (const pump of this.pumps.values()) pump.active = false
    this.pumps.clear()
    if (loops.length > 0) {
      await Promise.race([Promise.all(loops), sleep(800)])
    }
  }

  diagnostics(deviceId?: string): Json {
    const pump = deviceId ? this.pumps.get(deviceId) : undefined
    const device = this.findDevice(deviceId ?? null) ?? this.findDevice(null)
    let framesSent = 0
    if (pump) framesSent = pump.framesSent
    else for (const item of this.pumps.values()) framesSent += item.framesSent
    const connection = device ? (device.wired ? 'wired' : 'wireless') : 'offline'
    const result: Json = {
      streamActive: deviceId ? Boolean(pump?.active) : this.pumps.size > 0,
      framesSent,
      framesReceived: pump ? pump.framesReceived : this.framesReceived,
      framesCoalesced: pump ? pump.framesCoalesced : this.framesCoalesced,
      lastStreamError: this.lastStreamError,
      connection,
      pumpPeriodMs: this.lastPumpPeriodMs,
      pumpElapsedMs: this.lastPumpElapsedMs,
    }
    if (device) {
      const tuning = device.streamCost().tuning
      if (tuning) result.tuning = tuning
    }
    return result
  }

  private createPump(key: string, initial: Map<number, Rgb>): PumpState {
    const pump: PumpState = {
      frame: initial,
      version: 1,
      sentVersion: 0,
      active: true,
      pumping: false,
      loop: Promise.resolve(),
      framesSent: 0,
      framesReceived: 0,
      framesCoalesced: 0,
    }
    pump.loop = this.loop(key, pump)
    return pump
  }

  private async loop(key: string, pump: PumpState): Promise<void> {
    let errorBackoffMs = 120
    while (!this.disposed && pump.active) {
      const started = Date.now()
      const device = this.findDevice(key === '*' ? null : key)
      if (!device) {
        this.lastStreamError = '设备不支持流式帧'
        await sleep(120)
        continue
      }
      try {
        if (pump.pumping) {
          await sleep(5)
          continue
        }
        pump.pumping = true
        try {
          if (!pump.active) continue
          const frame = pump.frame
          const version = pump.version
          await device.showFrame(frame)
          if (version > pump.sentVersion) pump.sentVersion = version
          const cost = device.streamCost()
          if (device.wired || cost.pages > 0) pump.framesSent++
          this.lastStreamError = null
        } finally {
          pump.pumping = false
        }
      } catch (error) {
        this.lastStreamError = error instanceof Error ? error.message : String(error)
        console.warn(`[hid-host] frame error: ${this.lastStreamError}`)
        const wait = errorBackoffMs
        errorBackoffMs = Math.min(2000, Math.round(errorBackoffMs * 1.5))
        await sleep(wait)
        continue
      }
      errorBackoffMs = 120

      const elapsed = Date.now() - started
      this.lastPumpElapsedMs = elapsed
      const cost = device.streamCost()
      let period: number
      if (device.wired) {
        const override = device.wiredPeriodMs?.()
        period =
          typeof override === 'number' && Number.isFinite(override) && override > 0
            ? Math.max(20, Math.min(200, Math.round(override)))
            : this.wiredFramePeriodMs
      } else {
        const pages = cost.pages
        const pageDelay = cost.pageDelayMs
        if (pages <= 0) {
          period = 20
        } else {
          const pageCost = Math.max(48, Math.min(160, pages * Math.max(0, pageDelay) + pages * 3 + 16))
          period = Math.max(48, Math.min(180, Math.max(elapsed + 8, pageCost)))
        }
      }
      this.lastPumpPeriodMs = period
      const remaining = period - elapsed
      if (remaining > 0) await sleep(remaining)
    }
  }
}
