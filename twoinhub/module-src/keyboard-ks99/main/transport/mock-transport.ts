import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { PERKEY_COLOR_LAYOUT_VERSION, REMAP_LAYOUT_VERSION, createDefaultConfig, normalizeLightingEffectIds, normalizeSettingsConfig, type DeviceConfig, type LightingConfig, type SettingsConfig } from '@shared/config'
import type { ApplyResult, BatteryReadResult, DeviceInfo, GifEngineConfig, GifEngineFramesPayload, GifEngineStatus, KeymapApplyRequest, KeymapLayerTable, LightingRequest, MusicEngineConfig, MusicEngineStatus, Rgb, ScreenSendProgress } from '@shared/device'

import {
  parseConfigStore,
  resolveDeviceConfig,
  serializeConfigStore,
  type ParsedConfigStore,
} from '../../../kit/main/config-store'
import { MockKeymapStore } from './keymap-mock'
import type { DeviceTransport, DevicesListener } from './transport'

const DEVICE_ID = 'redragon-ks99'

function createMockDevices(): DeviceInfo[] {
  return [
    {
      id: DEVICE_ID,
      name: '红龙 KS99',
      model: 'redragon-ks99',
      kind: 'keyboard',
      vendorId: 0x258a,
      productId: 0x010c,
      connected: true,
      capabilities: ['lighting', 'perkey', 'remap', 'macro', 'settings'],
      batteryPercent: null,
      firmware: 'V2.4',
      connection: 'usb',
      ledCount: 126,
      transport: 'mock',
    },
  ]
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * In-memory (optionally file-backed) transport for developing the full driver
 * flow before real HID backends are wired. The applied configuration is stored
 * on disk so readback survives app restarts, mirroring on-board profile storage.
 */
export class MockTransport implements DeviceTransport {
  private devices: DeviceInfo[] = createMockDevices()
  private readonly listeners = new Set<DevicesListener>()
  private readonly screenProgressListeners = new Set<(progress: ScreenSendProgress) => void>()
  private configStore: ParsedConfigStore | null = null
  private loadingStore: Promise<ParsedConfigStore> | null = null
  private colors = new Map<number, Rgb>()
  private musicRunning = false
  private musicConfig: MusicEngineConfig | null = null
  private gifRunning = false
  private gifConfig: GifEngineConfig | null = null
  private readonly keymap = new MockKeymapStore()

  constructor(private readonly storePath?: string) {}

  async listDevices(): Promise<DeviceInfo[]> {
    return this.snapshot()
  }

  async refreshDevices(): Promise<DeviceInfo[]> {
    const current = this.devices.find((device) => device.id === DEVICE_ID)
    const next = createMockDevices()
    if (current) {
      next[0].connected = current.connected
      next[0].connection = current.connection
    }
    this.devices = next
    this.emit()
    return this.snapshot()
  }

  async setConnected(deviceId: string, connected: boolean): Promise<DeviceInfo[]> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device) return this.snapshot()
    device.connected = connected
    device.connection = connected ? 'usb' : 'offline'
    await delay(220)
    this.emit()
    return this.snapshot()
  }

  async readConfig(deviceId: string): Promise<DeviceConfig> {
    const device = this.requireDevice(deviceId)
    if (!device.connected) {
      throw new Error('设备未连接，无法读取配置')
    }
    await delay(140)
    return clone(await this.configFor(deviceId))
  }

  async applyConfig(deviceId: string, config: DeviceConfig): Promise<ApplyResult> {
    const started = Date.now()
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device) return { success: false, message: `设备不存在：${deviceId}` }
    if (!device.connected) {
      return { success: false, message: '设备未连接，请重新连接后再写入' }
    }
    if (!isDeviceConfig(config)) {
      return { success: false, message: '配置内容无效，已取消写入' }
    }

    await delay(360)
    // IPC payloads are already structured clones owned by this process.
    const store = await this.loadConfigStore()
    store.devices.set(deviceId, config)
    await this.saveConfigStore()
    this.colors.clear()

    return {
      success: true,
      message: '配置已写入键盘，并完成回读校验',
      readAt: new Date().toISOString(),
      durationMs: Date.now() - started,
    }
  }

  async persistConfig(deviceId: string, config: DeviceConfig): Promise<ApplyResult> {
    if (!isDeviceConfig(config)) return { success: false, message: '配置内容无效，已取消保存' }
    // IPC payloads are already structured clones owned by this process.
    const store = await this.loadConfigStore()
    store.devices.set(deviceId, config)
    await this.saveConfigStore()
    return { success: true, message: '已保存到本机（模拟）', readAt: new Date().toISOString() }
  }

  async applyKeymap(deviceId: string, request: KeymapApplyRequest): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接' }
    await delay(160)
    const result = this.keymap.apply(request, request.macros ?? [])
    return {
      success: result.success,
      message: result.message,
      readAt: new Date().toISOString(),
    }
  }

  async readKeymap(deviceId: string, layers?: number[]): Promise<KeymapLayerTable[]> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) throw new Error('设备未连接')
    if (device.connection !== 'usb') throw new Error('键位读取仅支持有线连接。')
    await delay(120)
    return this.keymap.read(layers)
  }

  async restoreKeymapLayer(deviceId: string, layer: number): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接' }
    await delay(180)
    this.keymap.resetLayer(layer)
    const names = ['默认', 'FN1', 'FN2', 'Tap']
    return {
      success: true,
      message: `已恢复「${names[layer] ?? layer}」的默认按键（模拟）`,
      readAt: new Date().toISOString(),
    }
  }

  async restoreKeymaps(deviceId: string): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接' }
    await delay(260)
    this.keymap.resetAll()
    return { success: true, message: '已恢复全部按键的默认功能（模拟）', readAt: new Date().toISOString() }
  }

  async readBattery(deviceId: string): Promise<BatteryReadResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, percent: null, charging: false, message: '设备未连接' }
    return {
      success: false,
      percent: null,
      charging: false,
      state: device.connection === 'usb' ? 'unsupported' : 'unavailable',
      message: '模拟模式不读取电量',
    }
  }

  async applyLighting(deviceId: string, request: LightingRequest): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device) return { success: false, message: `设备不存在: ${deviceId}` }
    if (!device.connected) return { success: false, message: `设备未连接: ${device.name}` }
    if (!device.capabilities.includes('lighting')) {
      return { success: false, message: `设备不支持灯效: ${device.name}` }
    }

    await delay(30)

    if (request.mode === 'off') {
      this.colors.clear()
      return { success: true, message: `已关闭 ${device.name} 灯效（模拟）` }
    }

    if (request.mode === 'perkey' && request.colors) {
      for (const [led, rgb] of Object.entries(request.colors)) {
        this.colors.set(Number(led), rgb)
      }
    }

    const config = await this.configFor(deviceId)
    config.lighting.mode = request.mode === 'perkey' ? 'perkey' : 'basic'
    if (request.colors) {
      const colors: Record<number, string> = {}
      for (const [led, rgb] of Object.entries(request.colors)) {
        colors[Number(led)] = rgbToHex(rgb)
      }
      if (request.mode === 'perkey') config.lighting.perKey.colors = colors
      else {
        const first = Object.values(request.colors)[0]
        if (first) config.lighting.basic.color = rgbToHex(first).toLowerCase()
      }
    }
    if (typeof request.brightness === 'number') {
      config.lighting.basic.brightness = Math.max(0, Math.min(100, Math.round(request.brightness)))
    }
    await this.saveConfigStore()
    return {
      success: true,
      message: `已下发 ${device.name} 灯效（模拟）`,
      readAt: new Date().toISOString(),
    }
  }

  async applySettings(
    deviceId: string,
    settings: SettingsConfig,
    _lighting: LightingConfig,
  ): Promise<ApplyResult> {
    const started = Date.now()
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device) return { success: false, message: `设备不存在：${deviceId}` }
    if (!device.connected) return { success: false, message: '设备未连接，设置未写入键盘' }
    if (!device.capabilities.includes('settings')) {
      return { success: false, message: `设备不支持键盘设置：${device.name}` }
    }
    await delay(120)
    const config = await this.configFor(deviceId)
    config.settings = normalizeSettingsConfig(settings)
    await this.saveConfigStore()
    return {
      success: true,
      message: '键盘设置已写入（模拟）',
      readAt: new Date().toISOString(),
      durationMs: Date.now() - started,
    }
  }

  async setWinLock(deviceId: string, enabled: boolean): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device) return { success: false, message: `设备不存在：${deviceId}` }
    await delay(60)
    return {
      success: true,
      message: enabled ? 'Win 键锁定已开启（模拟）' : 'Win 键锁定已关闭（模拟）',
      readAt: new Date().toISOString(),
    }
  }

  async syncClock(deviceId: string): Promise<ApplyResult> {
    const started = Date.now()
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device) return { success: false, message: `设备不存在：${deviceId}` }
    if (!device.connected) return { success: false, message: '设备未连接，无法同步屏幕时间' }
    await delay(80)
    return {
      success: true,
      message: '已同步当前时间到键盘（模拟）',
      readAt: new Date().toISOString(),
      durationMs: Date.now() - started,
    }
  }

  onScreenProgress(listener: (progress: ScreenSendProgress) => void): () => void {
    this.screenProgressListeners.add(listener)
    return () => {
      this.screenProgressListeners.delete(listener)
    }
  }

  onChange(listener: DevicesListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async musicStart(deviceId: string, config: MusicEngineConfig): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接，无法开启音乐律动' }
    this.musicConfig = clone(config)
    this.musicRunning = true
    return {
      success: true,
      message: '音乐律动已开始（模拟）',
      readAt: new Date().toISOString(),
      durationMs: 0,
    }
  }

  async musicStop(_deviceId: string): Promise<ApplyResult> {
    this.musicRunning = false
    return { success: true, message: '音乐律动已停止（模拟）', readAt: new Date().toISOString() }
  }

  async musicStatus(deviceId: string): Promise<MusicEngineStatus> {
    const device = this.devices.find((item) => item.id === deviceId)
    return {
      deviceId,
      engine: 'mock',
      running: this.musicRunning && Boolean(device?.connected),
      patternId: this.musicConfig?.patternId ?? '',
      framesRendered: 0,
      frameVersion: 0,
      frame: {},
      silent: false,
      audioActive: false,
      audioLevel: 0,
      audioPeak: 0,
      audioBass: 0,
      audioMid: 0,
      lastError: null,
    }
  }

  async gifStart(
    deviceId: string,
    config: GifEngineConfig,
    _data: GifEngineFramesPayload,
  ): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接，无法开启 GIF 灯效' }
    this.gifConfig = clone(config)
    this.gifRunning = true
    return {
      success: true,
      message: 'GIF 灯效已开始（模拟）',
      readAt: new Date().toISOString(),
      durationMs: 0,
    }
  }

  async gifUpdate(
    _deviceId: string,
    config: GifEngineConfig,
    _seekFrame?: number,
  ): Promise<ApplyResult> {
    if (this.gifConfig) this.gifConfig = clone(config)
    return { success: true, message: '已更新 GIF 灯效参数（模拟）', readAt: new Date().toISOString() }
  }

  async gifStop(_deviceId: string): Promise<ApplyResult> {
    this.gifRunning = false
    return { success: true, message: 'GIF 灯效已停止（模拟）', readAt: new Date().toISOString() }
  }

  async gifStatus(deviceId: string): Promise<GifEngineStatus> {
    const device = this.devices.find((item) => item.id === deviceId)
    return {
      deviceId,
      engine: 'mock',
      running: this.gifRunning && Boolean(device?.connected),
      gifId: this.gifConfig?.gifId ?? '',
      frameIndex: 0,
      frameCount: 0,
      framesRendered: 0,
      frameVersion: 0,
      frame: {},
      lastError: null,
    }
  }

  async sendScreen(deviceId: string, frames: string[], intervalMs: number): Promise<ApplyResult> {
    const started = Date.now()
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接，无法下发到屏幕' }
    if (device.connection !== 'usb') return { success: false, message: '屏幕图像只支持 USB 有线连接' }
    if (!frames.length) return { success: false, message: '没有可下发的屏幕帧' }
    const expectedBytes = 240 * 135 * 2
    const invalid = frames.find((frame) => {
      if (typeof frame !== 'string') return true
      try {
        return Buffer.from(frame, 'base64').length !== expectedBytes
      } catch {
        return true
      }
    })
    if (invalid !== undefined) return { success: false, message: '屏幕帧数据格式无效' }
    // Simulate the backend's page-by-page progress events so the UI progress state can be probed.
    const totalMs = Math.min(1600, 420 + frames.length * 80 + Math.max(0, intervalMs) * 0.5)
    const steps = 10
    for (let step = 1; step <= steps; step += 1) {
      await delay(totalMs / steps)
      const progress = step / steps
      const update: ScreenSendProgress = {
        deviceId,
        progress,
        frameCount: frames.length,
        frameIndex: Math.min(frames.length, Math.max(1, Math.ceil(progress * frames.length))),
      }
      for (const listener of this.screenProgressListeners) listener(update)
    }
    return {
      success: true,
      message: `已下发到屏幕：${frames.length} 帧（模拟）`,
      readAt: new Date().toISOString(),
      durationMs: Date.now() - started,
    }
  }

  async dispose(): Promise<void> {
    this.listeners.clear()
  }

  private requireDevice(deviceId: string): DeviceInfo {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device) throw new Error(`设备不存在：${deviceId}`)
    return device
  }

  private async loadConfigStore(): Promise<ParsedConfigStore> {
    if (this.configStore) return this.configStore
    if (this.loadingStore) return this.loadingStore
    this.loadingStore = (async () => {
      let store: ParsedConfigStore = { devices: new Map(), legacy: null }
      if (this.storePath) {
        try {
          const raw = await readFile(this.storePath, 'utf8')
          store = parseConfigStore(JSON.parse(raw) as unknown)
        } catch {
          // First run or unreadable file: fall back to factory defaults.
        }
      }
      for (const [key, config] of store.devices) store.devices.set(key, normalizeKs99Config(config))
      if (store.legacy) store.legacy = normalizeKs99Config(store.legacy)
      this.configStore = store
      return store
    })()
    return this.loadingStore
  }

  /** Resolves one device's config (per-device section -> legacy fallback -> defaults). */
  private async configFor(deviceId: string): Promise<DeviceConfig> {
    const store = await this.loadConfigStore()
    return resolveDeviceConfig(store, deviceId)
  }

  private saveQueue: Promise<void> = Promise.resolve()
  private savePending = false

  /** Coalesced atomic persist of the whole device map (v2 store). */
  private saveConfigStore(): Promise<void> {
    if (!this.storePath) return Promise.resolve()
    this.savePending = true
    this.saveQueue = this.saveQueue
      .catch(() => undefined)
      .then(async () => {
        const path = this.storePath
        const store = this.configStore
        if (!path || !store) return
        while (this.savePending) {
          this.savePending = false
          try {
            const payload = serializeConfigStore(store)
            // Swap via a temp file so a slow/partial save can never leave a
            // half-written device-config.json that fails to parse.
            await mkdir(dirname(path), { recursive: true })
            const tmp = `${path}.tmp`
            await writeFile(tmp, payload, 'utf8')
            await rename(tmp, path)
          } catch {
            // Best-effort persistence.
          }
        }
      })
    return this.saveQueue
  }

  private snapshot(): DeviceInfo[] {
    return this.devices.map((device) => ({
      ...device,
      capabilities: [...device.capabilities],
    }))
  }

  private emit(): void {
    const devices = this.snapshot()
    for (const listener of this.listeners) listener(devices)
  }
}

function isDeviceConfig(value: unknown): value is DeviceConfig {
  if (typeof value !== 'object' || value === null) return false
  const config = value as Partial<DeviceConfig>
  if (typeof config.lighting !== 'object' || config.lighting === null) return false
  if (typeof config.remap !== 'object' || config.remap === null) return false
  if (!Array.isArray(config.macros) || config.macros.length !== 15) return false
  if (typeof config.screen !== 'object' || config.screen === null) return false
  // settings may be missing in older configs; callers normalize it after loading.
  const remap = config.remap as Partial<DeviceConfig['remap']>
  if (!Array.isArray(remap.profiles) || remap.profiles.length === 0) return false
  if (typeof remap.activeProfileId !== 'string') return false
  return true
}

/**
 * KS99-specific migrations applied ON TOP of kit/main/config-store's
 * parseConfigStore (which already ran normalizeLoadedConfig for the shared
 * music/strips/settings/clock-frame upgrades; do not repeat those here).
 */
function normalizeKs99Config(parsed: DeviceConfig): DeviceConfig {
  if (!parsed.lighting || typeof parsed.lighting !== 'object') return parsed
  if (!parsed.settings || typeof parsed.settings !== 'object') parsed.settings = createDefaultConfig().settings
  if (parsed.lighting.perKey && parsed.lighting.perKey.version !== PERKEY_COLOR_LAYOUT_VERSION) {
    parsed.lighting.perKey.colors = {}
    parsed.lighting.perKey.version = PERKEY_COLOR_LAYOUT_VERSION
    if (parsed.lighting.custom) parsed.lighting.custom.colors = {}
  }
  if (parsed.remap && Array.isArray(parsed.remap.profiles) && parsed.remap.layoutVersion !== REMAP_LAYOUT_VERSION) {
    for (const profile of parsed.remap.profiles) {
      profile.layers = { default: {}, fn1: {}, fn2: {}, tap: {} }
    }
    parsed.remap.layoutVersion = REMAP_LAYOUT_VERSION
    parsed.settings.wasdSwap = false
    parsed.settings.wasdSwapBackup = null
  }
  normalizeLightingEffectIds(parsed.lighting)
  return parsed
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function rgbToHex({ r, g, b }: Rgb): string {
  const toHex = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase()
}