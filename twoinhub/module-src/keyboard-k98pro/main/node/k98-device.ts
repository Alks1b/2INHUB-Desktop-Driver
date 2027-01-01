import {
  enumerateHidInterfaces,
  HidConnection,
  hidIdentityHash,
  type HidInterfaceInfo,
} from '../../../kit/node/hid-native'
import {
  BLACK,
  buildEffectPayload,
  colorEntries,
  isBlack,
  planFrame,
  planFullFrame,
  rgbEquals,
  rgbToHex,
  type ColorGroup,
  type Rgb,
} from './k98-frames'
import {
  adaptivePaletteSize,
  DEFAULT_PALETTE_SIZE,
  quantize,
} from './k98-quantizer'
import type { Json } from '../../../kit/node/stream-sink'
import {
  K98Protocol,
  type StripBaseEffect,
  type StripLightingSettings,
} from './k98-protocol'

export interface K98Model {
  id: string
  displayName: string
  wiredVid: string
  wiredPid: string
  wirelessVid: string
  wirelessPid: string
  ledCount: number
  screen?: { width: number; height: number; maxFrames: number; wirelessSupported: boolean }
  keys: Array<{
    code: string
    label: string
    x: number
    y: number
    w: number
    h: number
    ledIndex?: number
    hidUsage?: number
    layer?: string
  }>
}

export interface DeviceSnapshot {
  id: string
  name: string
  model: string
  kind: string
  connection: 'wired' | 'wireless' | 'unknown'
  connected: boolean
  ledCount: number
  firmware: string
  batteryPercent: number | null
  charging: boolean
}

export interface K98DeviceDiagnostics {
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

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** .NET Math.Round default mode is banker's rounding (to even). */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value)
  const diff = value - floor
  if (diff > 0.5) return floor + 1
  if (diff < 0.5) return floor
  return floor % 2 === 0 ? floor : floor + 1
}

function quantizeBrightness(brightness: number): number {
  return roundHalfEven((Math.max(0, Math.min(100, Math.round(brightness))) / 100) * 5) * 4
}

function quantizeSpeed(speed: number): number {
  return roundHalfEven((Math.max(0, Math.min(100, Math.round(speed))) / 100) * 5)
}

function scaleColor(color: Rgb, k: number): Rgb {
  return {
    r: Math.round(color.r * k),
    g: Math.round(color.g * k),
    b: Math.round(color.b * k),
  }
}

function cloneColors(colors: Map<number, Rgb> | Record<number, Rgb>): Map<number, Rgb> {
  if (colors instanceof Map) return new Map(colors)
  const map = new Map<number, Rgb>()
  for (const [key, value] of Object.entries(colors)) map.set(Number(key), value)
  return map
}

export class K98Device {
  readonly protocol: K98Protocol
  readonly id: string
  readonly identity: string
  readonly interfacePath: string
  readonly wired: boolean
  readonly vendorId: number
  readonly productId: number
  readonly connection: 'wired' | 'wireless'
  readonly model: K98Model
  private disposed = false

  // Lighting state (legacy KeyboardLighting model)
  private brightness = 100
  private streamColors = new Map<number, Rgb>()
  private framesSinceKeyframe = 0
  private wirelessPaletteSize = DEFAULT_PALETTE_SIZE
  private lastKeepAliveAt = 0
  fullFrameMode = true
  private wiredFramePeriodOverride: number | null = null

  private constructor(
    model: K98Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
    connection: HidConnection,
    wiredFeature: HidConnection | null,
  ) {
    this.model = model
    this.identity = identity
    this.interfacePath = iface.path
    this.wired = !wireless
    this.vendorId = iface.vendorId
    this.productId = iface.productId
    this.connection = wireless ? 'wireless' : 'wired'
    this.protocol = new K98Protocol(connection, model.ledCount || 119)
    if (wiredFeature) this.protocol.attachWiredFeature(wiredFeature)
    this.id = `kb:${hidIdentityHash(identity)}`
  }

  /**
   * Physical identity of one keyboard.
   * - Serial number wins when firmware exposes it (true per-unit identity).
   * - Without a serial, a single wired + single wireless interface are the same unit
   *   (K98's USB composite device and 2.4G dongle use different instance paths), so
   *   they merge by model like the legacy plugin does.
   * - When several units of the same model are present in the same connection class
   *   (e.g. two wired K98s), fall back to the instance path so they stay separate
   *   and never receive each other's commands or frames.
   */
  static identityFor(
    iface: HidInterfaceInfo,
    model: K98Model | null,
    disambiguateByPath = false,
  ): string {
    const modelKey = `${iface.vendorId.toString(16).toUpperCase().padStart(4, '0')}:${model?.id ?? 'kb'}`
    const serial = iface.serialNumber?.trim()
    if (serial) return `serial:${modelKey}:${serial}`
    if (disambiguateByPath) {
      return `path:${modelKey}:${iface.path.toLowerCase()}`
    }
    return `model:${modelKey}`
  }

  static async probe(
    model: K98Model,
    existing: K98Device[],
    onDevicesChanged: () => void,
  ): Promise<K98Device[]> {
    const interfaces = enumerateHidInterfaces(0x258a).filter(
      (iface) =>
        iface.vendorId === 0x258a &&
        iface.usagePage === 0xff02 &&
        iface.usage === 0x02,
    )
    const valid = interfaces.filter(
      (iface) => iface.featureReportLength >= 512 || iface.outputReportLength >= 20,
    )
    // More than one wired (or one wireless) interface of this model means multiple
    // physical units are attached; use per-interface paths instead of merging by model.
    const wiredCount = valid.filter((iface) => iface.featureReportLength >= 512).length
    const wirelessCount = valid.filter((iface) => iface.featureReportLength < 512).length
    const candidates = new Map<string, { iface: HidInterfaceInfo; wireless: boolean }>()
    for (const iface of valid) {
      const isWired = iface.featureReportLength >= 512
      const isWireless = iface.outputReportLength >= 20
      if (!isWireless && !isWired) continue
      const disambiguate = isWired ? wiredCount > 1 : wirelessCount > 1
      const identity = K98Device.identityFor(iface, model, disambiguate)
      const wireless = !isWired
      const previous = candidates.get(identity)
      if (previous) {
        if (previous.wireless && !wireless) {
          // Wired replaces wireless.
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

    for (let i = existing.length - 1; i >= 0; i--) {
      const device = existing[i]
      if (candidates.has(device.identity)) continue
      existing.splice(i, 1)
      device.close()
      onDevicesChanged()
    }

    const found: K98Device[] = []
    for (const [identity, selected] of candidates) {
      const match = existing.find((d) => d.identity === identity)
      if (match) {
        if (match.interfacePath === selected.iface.path) {
          found.push(match)
          continue
        }
        const index = existing.indexOf(match)
        if (index >= 0) existing.splice(index, 1)
        match.close()
      }
      try {
        const device = await K98Device.create(model, selected.iface, selected.wireless, identity)
        existing.push(device)
        found.push(device)
        console.warn(
          `[k98pro-node] Keyboard detected: ${model.displayName} (${selected.wireless ? '2.4G' : 'USB'})`,
        )
      } catch (error) {
        console.warn(
          `[k98pro-node] Cannot open keyboard interface ${selected.iface.path}: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    return found
  }

  private static async create(
    model: K98Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
  ): Promise<K98Device> {
    if (iface.outputReportLength < 20 && iface.featureReportLength < 512) {
      throw new Error(
        `Unexpected interface: out=${iface.outputReportLength}, feature=${iface.featureReportLength}.`,
      )
    }
    const main = new HidConnection(iface, {
      read: iface.inputReportLength > 0,
      write: iface.outputReportLength > 0 || iface.featureReportLength >= 512,
    })
    let wiredFeature: HidConnection | null = null
    try {
      if (iface.featureReportLength >= 512) {
        wiredFeature = main
      } else if (iface.featureReportLength === 0) {
        const features = enumerateHidInterfaces(0x258a).filter(
          (item) =>
            item.vendorId === 0x258a &&
            item.productId === 0x019d &&
            item.usagePage === 0xff02 &&
            item.usage === 0x02,
        )
        const feature = features.find((item) => item.featureReportLength >= 512)
        if (feature) {
          try {
            wiredFeature = new HidConnection(feature, { read: false, write: true })
          } catch (error) {
            console.warn(
              `[k98pro-node] Cannot open wired LED channel: ${error instanceof Error ? error.message : String(error)}`,
            )
          }
        }
      }
    } catch {
      main.close()
      throw new Error('failed to open wired feature channel')
    }

    const device = new K98Device(model, iface, wireless, identity, main, wiredFeature)
    void (async () => {
      await sleep(600)
      if (device.disposed) return
      try {
        await device.protocol.syncClock(new Date())
      } catch (error) {
        console.warn(
          `[k98pro-node] Clock sync on open failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    })()
    return device
  }

  /** Music OC / wired tuning override for the StreamSink pump cadence (null = default 62 ms). */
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
      tuning: {
        pageDelayMs: this.protocol.pageDelayMs,
        paletteSize: this.wirelessPaletteSize,
        fullFrameMode: this.fullFrameMode,
        brightnessPercent: this.brightness,
        lastFramePages: this.protocol.lastFramePages,
        lastFrameGroups: this.protocol.lastFrameGroups,
        lastFramePayloadBytes: this.protocol.lastFramePayloadBytes,
        lastFrameSendMs: this.protocol.lastFrameSendMs,
        isWired: this.protocol.hasWiredFrame,
      },
    }
  }

  snapshot(): DeviceSnapshot {
    return {
      id: this.id,
      name: this.model.displayName,
      model: this.model.id,
      kind: 'keyboard',
      connection: this.connection,
      connected: true,
      ledCount: this.model.ledCount || 119,
      firmware: '未知',
      // Battery acquisition is unsupported; keep the snapshot schema stable.
      batteryPercent: null,
      charging: false,
    }
  }

  diagnostics(): K98DeviceDiagnostics {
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
    if (typeof options.pageDelayMs === 'number') {
      this.protocol.pageDelayMs = Math.max(0, Math.min(30, options.pageDelayMs))
    }
    if (typeof options.paletteSize === 'number') {
      this.wirelessPaletteSize = Math.max(0, Math.min(32, options.paletteSize))
    }
    if (typeof options.brightnessPercent === 'number') {
      this.brightness = Math.max(0, Math.min(100, options.brightnessPercent))
    }
    if (typeof options.fullFrameMode === 'boolean') {
      this.fullFrameMode = options.fullFrameMode
    }
  }

  /** Apply off/effect/static/perkey lighting with the same semantics as KeyboardLighting.ApplyAsync. */
  async applyLighting(request: {
    mode: 'off' | 'effect' | 'static' | 'perkey'
    effectId?: string
    brightness: number
    speed: number
    rainbow?: boolean
    color?: Rgb
    colors?: Map<number, Rgb>
  }): Promise<{ success: boolean; message: string }> {
    this.brightness = Math.max(0, Math.min(100, Math.round(request.brightness)))
    const brightness = this.brightness
    const level = quantizeBrightness(brightness)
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
      const color = request.color ?? [...colors.values()][0] ?? { r: 255, g: 255, b: 255 }
      const scaled = scaleColor(color, brightness / 100)
      await this.protocol.setStaticColor(scaled)
      return { success: true, message: `已设置静态色 ${rgbToHex(color)}` }
    }

    const effectId = request.mode === 'off' ? 0 : Number.parseInt(request.effectId ?? '', 10)
    const known = new Set([1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 15, 16, 17, 21])
    if (request.mode !== 'off' && (!Number.isFinite(effectId) || !known.has(effectId))) {
      return { success: false, message: `未知灯效：${request.effectId}` }
    }
    const color = request.color ?? { r: 255, g: 255, b: 255 }
    await this.protocol.applyEffect(effectId, level, speedLevel, request.rainbow === true, color)
    return {
      success: true,
      message:
        request.mode === 'off'
          ? '已关闭灯效'
          : `已应用灯效 ${request.effectId}`,
    }
  }

  async applySettings(
    tapMs: number,
    sleepUnits30s: number,
    debounceLevel: number,
    baseEffect: StripBaseEffect | null,
    strips: { ambient: StripLightingSettings; side: StripLightingSettings } | null,
  ): Promise<void> {
    if (strips) this.protocol.setStripSettings(strips.ambient, strips.side)
    await this.protocol.applyDeviceSettingsWithBaseline(tapMs, sleepUnits30s, debounceLevel, baseEffect)
  }

  async applyStrips(
    ambient: StripLightingSettings,
    side: StripLightingSettings,
    baseEffect: StripBaseEffect | null,
  ): Promise<void> {
    await this.protocol.applyStrips(ambient, side, baseEffect)
  }

  /** Legacy ShowFrameAsync behavior (wired single 520B frame / 2.4G 0x88 groups). */
  async showFrame(
    incoming: Map<number, Rgb>,
    brightnessPercentOverride?: number,
  ): Promise<void> {
    const brightness = brightnessPercentOverride ?? this.brightness
    let colors = incoming
    if (brightness < 100 && colors.size > 0) {
      const k = brightness / 100
      const scaled = new Map<number, Rgb>()
      for (const [index, color] of colors) scaled.set(index, scaleColor(color, k))
      colors = scaled
    }

    if (this.protocol.hasWiredFrame) {
      this.streamColors.clear()
      this.framesSinceKeyframe = 0
      const started = Date.now()
      await this.protocol.sendWiredFrame(colors)
      this.protocol.lastFramePages = 1
      this.protocol.lastFrameGroups = 1
      this.protocol.lastFramePayloadBytes = 0
      this.protocol.lastFrameSendMs = Date.now() - started
      return
    }

    let hasLit = false
    for (const color of colors.values()) {
      if (!isBlack(color)) {
        hasLit = true
        break
      }
    }
    if (!hasLit) {
      const now = Date.now()
      if (this.streamColors.size > 0 || this.lastKeepAliveAt === 0) {
        this.streamColors.clear()
        this.framesSinceKeyframe = 0
        const started = Date.now()
        await this.protocol.sendClear()
        this.lastKeepAliveAt = now === 0 ? 1 : now
        this.protocol.lastFramePages = 1
        this.protocol.lastFrameGroups = 0
        this.protocol.lastFramePayloadBytes = 0
        this.protocol.lastFrameSendMs = Date.now() - started
        return
      }
      if (now - this.lastKeepAliveAt >= 100) {
        const started = Date.now()
        await this.protocol.sendStreamKeepAlive()
        this.lastKeepAliveAt = now
        this.protocol.lastFramePages = 1
        this.protocol.lastFrameGroups = 0
        this.protocol.lastFramePayloadBytes = 0
        this.protocol.lastFrameSendMs = Date.now() - started
        return
      }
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

    const keyframe = this.fullFrameMode || this.framesSinceKeyframe >= 30
    const { groups, lit } = keyframe
      ? planFullFrame(quantized, this.streamColors)
      : planFrame(quantized, this.streamColors)
    if (groups.length === 0) {
      this.protocol.lastFramePages = 0
      this.protocol.lastFrameGroups = 0
      this.protocol.lastFramePayloadBytes = 0
      this.protocol.lastFrameSendMs = 0
      return
    }

    await this.protocol.sendColorGroups(groups)
    this.streamColors = new Map(lit)
    this.lastKeepAliveAt = 0
    this.framesSinceKeyframe = keyframe ? 0 : this.framesSinceKeyframe + 1
  }

  close(): void {
    if (this.disposed) return
    this.disposed = true
    this.protocol.close()
  }
}

function sameColors(a: Map<number, Rgb>, b: Map<number, Rgb>): boolean {
  if (a.size !== b.size) return false
  for (const [key, color] of a) {
    const previous = b.get(key)
    if (!previous || !rgbEquals(previous, color)) return false
  }
  return true
}

export { BLACK, buildEffectPayload, cloneColors, colorEntries, type ColorGroup }