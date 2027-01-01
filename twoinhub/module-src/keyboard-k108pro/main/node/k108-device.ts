import {
  enumerateHidInterfaces,
  HidConnection,
  hidIdentityHash,
  type HidInterfaceInfo,
} from '../../../kit/node/hid-native'
import { BLACK, type Rgb } from '../../../kit/shared/color'
import type { Json } from '../../../kit/node/stream-sink'
import {
  buildK108LightingPayload,
  buildK108SettingsBlob,
  K108Protocol,
  type K108SettingsPayloadInput,
} from './k108-protocol'
import { buildK108EmptyKeymapTable, createK108KeyMapping } from './k108-keymap'

export interface K108Model {
  id: string
  displayName: string
  wiredVid: string
  wiredPid: string
  wirelessVid: string
  wirelessPid: string
  layoutWidth?: number
  layoutHeight?: number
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

export interface K108DeviceDiagnostics {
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

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))

/** UI 0..100% -> firmware 0..6 档. */
export function brightnessLevel(percent: number): number {
  if (!Number.isFinite(percent)) return 0
  return Math.max(0, Math.min(6, Math.round((Math.max(0, Math.min(100, percent)) / 100) * 6)))
}

/** UI 0..100% -> firmware 0..6 档. */
export function speedLevel(percent: number): number {
  if (!Number.isFinite(percent)) return 0
  return Math.max(0, Math.min(6, Math.round((Math.max(0, Math.min(100, percent)) / 100) * 6)))
}

function colorIsBlack(color: Rgb): boolean {
  return color.r === 0 && color.g === 0 && color.b === 0
}

export class K108Device {
  readonly protocol: K108Protocol
  readonly id: string
  readonly identity: string
  readonly interfacePath: string
  readonly wired: boolean
  readonly vendorId: number
  readonly productId: number
  readonly connection: 'wired' | 'wireless'
  readonly model: K108Model
  private disposed = false
  private batteryPercent: number | null = null
  private brightness = 100
  fullFrameMode = true
  private wiredFramePeriodOverride: number | null = null

  private constructor(
    model: K108Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
    connection: HidConnection,
    bulk: HidConnection | null,
  ) {
    this.model = model
    this.identity = identity
    this.interfacePath = iface.path
    this.wired = !wireless
    this.vendorId = iface.vendorId
    this.productId = iface.productId
    this.connection = wireless ? 'wireless' : 'wired'
    const mapping = createK108KeyMapping(model.keys)
    this.protocol = new K108Protocol(connection, {
      wired: !wireless,
      bulk,
      keyIndices: mapping.keyIndices,
      mapping,
    })
    this.id = `kb:${hidIdentityHash(identity)}`
  }

  static identityFor(iface: HidInterfaceInfo, model: K108Model, disambiguate = false): string {
    const modelKey = `${iface.vendorId.toString(16).toUpperCase().padStart(4, '0')}:${model.id}`
    if (disambiguate) return `path:${modelKey}:${iface.path.toLowerCase()}`
    return `model:${modelKey}`
  }

  static async probe(
    model: K108Model,
    existing: K108Device[],
    onDevicesChanged: () => void,
  ): Promise<K108Device[]> {
    const all = enumerateHidInterfaces()
    const wiredControl = all.filter(
      (item) =>
        item.vendorId === 0x38a6 &&
        item.productId === 0x2713 &&
        item.usagePage === 0xff00 &&
        item.usage === 0x01 &&
        item.featureReportLength >= 65,
    )
    const wirelessControl = all.filter(
      (item) =>
        item.vendorId === 0x05ac &&
        item.productId === 0x024f &&
        item.usagePage === 0xff00 &&
        item.usage === 0x01 &&
        (item.outputReportLength >= 33 || item.featureReportLength >= 65),
    )
    const wiredBulk = all.filter(
      (item) =>
        item.vendorId === 0x38a6 &&
        item.productId === 0x2713 &&
        item.usagePage === 0xff00 &&
        item.usage === 0x02,
    )

    // Prefer wired when both connections are present (same physical unit).
    const chosenWired = wiredControl.length > 0
    const interfaces = chosenWired ? wiredControl : wirelessControl
    const candidates = new Map<string, { iface: HidInterfaceInfo; wireless: boolean }>()
    for (let i = 0; i < interfaces.length; i++) {
      const iface = interfaces[i]
      const identity = K108Device.identityFor(iface, model, interfaces.length > 1)
      candidates.set(identity, { iface, wireless: !chosenWired })
    }

    for (let i = existing.length - 1; i >= 0; i--) {
      const device = existing[i]
      if (candidates.has(device.identity)) continue
      existing.splice(i, 1)
      device.close()
      onDevicesChanged()
    }

    const found: K108Device[] = []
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
        const bulkIface = selected.wireless ? undefined : wiredBulk[0]
        const device = await K108Device.create(
          model,
          selected.iface,
          selected.wireless,
          identity,
          bulkIface,
        )
        existing.push(device)
        found.push(device)
        console.warn(
          `[k108pro-node] Keyboard detected: ${model.displayName} (${selected.wireless ? '2.4G' : 'USB'})`,
        )
      } catch (error) {
        console.warn(
          `[k108pro-node] Cannot open keyboard interface ${selected.iface.path}: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    return found
  }

  private static async create(
    model: K108Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
    bulkIface?: HidInterfaceInfo,
  ): Promise<K108Device> {
    const control = new HidConnection(iface, {
      read: wireless ? iface.inputReportLength > 0 : false,
      write: true,
    })
    let bulk: HidConnection | null = null
    try {
      if (!wireless && bulkIface) {
        try {
          bulk = new HidConnection(bulkIface, {
            read: bulkIface.inputReportLength > 0,
            write: bulkIface.outputReportLength > 0,
          })
        } catch (error) {
          console.warn(
            `[k108pro-node] Cannot open TFT bulk channel: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      }
    } catch (error) {
      control.close()
      throw error
    }

    const device = new K108Device(model, iface, wireless, identity, control, bulk)
    void (async () => {
      if (wireless) {
        const battery = await device.protocol.probeBattery()
        if (battery !== null) device.batteryPercent = battery
      }
      await sleep(600)
      if (device.disposed) return
      try {
        await device.protocol.syncClock(new Date())
      } catch (error) {
        console.warn(
          `[k108pro-node] Clock sync on open failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    })()
    return device
  }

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
        paletteSize: 0,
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
      ledCount: this.model.ledCount || 124,
      firmware: '未知',
      batteryPercent: this.batteryPercent,
      charging: false,
    }
  }

  diagnostics(): K108DeviceDiagnostics {
    return {
      pageDelayMs: this.protocol.pageDelayMs,
      paletteSize: 0,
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
    if (typeof options.brightnessPercent === 'number') {
      this.brightness = Math.max(0, Math.min(100, options.brightnessPercent))
    }
    if (typeof options.fullFrameMode === 'boolean') this.fullFrameMode = options.fullFrameMode
  }

  async applyLighting(request: {
    mode: 'off' | 'effect' | 'static' | 'perkey'
    effectId?: string
    brightness: number
    speed: number
    rainbow?: boolean
    color?: Rgb
    colors?: Map<number, Rgb>
    direction?: boolean
  }): Promise<{ success: boolean; message: string }> {
    this.brightness = Math.max(0, Math.min(100, Math.round(request.brightness)))
    const bri = brightnessLevel(this.brightness)
    const spd = speedLevel(request.speed)

    if (request.mode === 'perkey') {
      const colors = request.colors ?? new Map<number, Rgb>()
      const lit = [...colors.values()].filter((c) => !colorIsBlack(c)).length
      await this.protocol.setPerKey(colors, bri > 0 ? bri : 5)
      return { success: true, message: `已写入键盘逐键颜色（${lit} 键点亮）` }
    }

    if (request.mode === 'static') {
      const colors = request.colors ?? new Map<number, Rgb>()
      if (colors.size > 1) {
        const lit = [...colors.values()].filter((c) => !colorIsBlack(c)).length
        await this.protocol.setPerKey(colors, bri > 0 ? bri : 5)
        return { success: true, message: `已写入键盘逐键颜色（${lit} 键点亮）` }
      }
      const color = request.color ?? [...colors.values()][0] ?? { r: 255, g: 255, b: 255 }
      const payload = buildK108LightingPayload({
        mode: 1,
        color,
        rainbow: request.rainbow === true,
        brightness: bri,
        speed: spd,
        direction: request.direction === true,
      })
      await this.protocol.applyLighting(payload)
      const hex = `#${[color.r, color.g, color.b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()}`
      return { success: true, message: `已设置静态色 ${hex}` }
    }

    const modeId = request.mode === 'off' ? 0 : Number.parseInt(request.effectId ?? '', 10)
    if (request.mode !== 'off' && (!Number.isFinite(modeId) || modeId < 1 || modeId > 19)) {
      return { success: false, message: `未知灯效：${request.effectId}` }
    }
    const color = request.color ?? { r: 255, g: 255, b: 255 }
    const rainbow = request.rainbow === true || modeId === 6 || modeId === 8
    const payload = buildK108LightingPayload({
      mode: modeId,
      color,
      rainbow,
      brightness: bri,
      speed: spd,
      direction: request.direction === true,
    })
    await this.protocol.applyLighting(payload)
    return {
      success: true,
      message: request.mode === 'off' ? '已关闭灯效' : `已应用灯效 ${request.effectId}`,
    }
  }

  async applySettings(input: K108SettingsPayloadInput): Promise<void> {
    const blob = buildK108SettingsBlob(input)
    await this.protocol.applyDeviceSettings(blob)
  }

  async showFrame(incoming: Map<number, Rgb>): Promise<void> {
    if (!this.wired) throw new Error('2.4G 无线连接暂不支持实时灯效输出。')
    let colors = incoming
    if (this.brightness < 100 && colors.size > 0) {
      const k = this.brightness / 100
      const scaled = new Map<number, Rgb>()
      for (const [index, color] of colors) {
        scaled.set(index, {
          r: Math.round(color.r * k),
          g: Math.round(color.g * k),
          b: Math.round(color.b * k),
        })
      }
      colors = scaled
    }
    await this.protocol.sendWiredStreamFrame(colors)
  }

  async readKeymapLayer(layer: 0 | 1): Promise<Uint8Array> {
    return this.protocol.keymapCache.get(layer) ?? buildK108EmptyKeymapTable()
  }

  close(): void {
    if (this.disposed) return
    this.disposed = true
    this.protocol.close()
  }
}

export { BLACK }
