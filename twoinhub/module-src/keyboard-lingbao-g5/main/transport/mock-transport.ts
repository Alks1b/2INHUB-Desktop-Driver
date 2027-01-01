import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { PERKEY_COLOR_LAYOUT_VERSION, REMAP_LAYOUT_VERSION, createDefaultConfig, normalizeLightingEffectIds, normalizeSettingsConfig, type DeviceConfig, type LightingConfig, type SettingsConfig } from '@shared/config'
import { MODEL_DEFINITIONS, findModelDefinition, type ModelPowerMeta } from '@shared/model-data'
import type { ApplyResult, BatteryReadResult, DeviceInfo, GifEngineConfig, GifEngineFramesPayload, GifEngineStatus, KeymapApplyRequest, KeymapLayerTable, LightingRequest, MusicEngineConfig, MusicEngineStatus, Rgb, ScreenSendProgress } from '@shared/device'

import {
  parseConfigStore,
  resolveDeviceConfig,
  serializeConfigStore,
  type ParsedConfigStore,
} from '../../../kit/main/config-store'
import { MockKeymapStore } from './keymap-mock'
import type { DeviceTransport, DevicesListener } from './transport'

const DEVICE_IDS: Record<string, string> = { k75: 'lingbao-k75', k87: 'lingbao-k87', k98: 'lingbao-k98', mk75: 'lingbao-mk75' }

function createMockDevices(): DeviceInfo[] {
  return MODEL_DEFINITIONS.map((model) => ({
    id: DEVICE_IDS[model.key] ?? model.modelId,
    name: model.displayName,
    model: model.modelId,
    kind: 'keyboard',
    vendorId: 0x258a,
    productId: 0x010c,
    connected: true,
    powerUnlocked: true,
    capabilities: ['battery', 'lightZones', 'lighting', 'perkey', 'remap', 'macro', 'settings'],
    batteryPercent: null,
    firmware: 'V2.4',
    connection: 'usb',
    ledCount: model.ledCount,
    transport: 'mock',
  }))
}

function modelKeyOfDevice(device: DeviceInfo | null | undefined): string {
  return device ? findModelDefinition(device.model || device.name).key : MODEL_DEFINITIONS[0].key
}

function powerMetaOf(device: DeviceInfo | null | undefined): ModelPowerMeta {
  return findModelDefinition(modelKeyOfDevice(device)).g5Power as ModelPowerMeta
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

  /** Explicit mock-only fixture state (per device), persisted beside (not inside) the generic config store. */
  private mockPowerStates = new Map<string, Record<string, Partial<Record<string, number>>>>()
  private mockPowerHydrating: Promise<void> | null = null
  private mockPowerQueue: Promise<void> = Promise.resolve()
  private lastBatteryMockAt = 0
  private mockBatteryBusy = false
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
    const previous = new Map(this.devices.map((device) => [device.id, device]))
    const next = createMockDevices()
    for (const device of next) {
      const prior = previous.get(device.id)
      if (prior) {
        device.connected = prior.connected
        device.connection = prior.connection
      }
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
    if (device) this.keymap.setModel(modelKeyOfDevice(device))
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
    if (device) this.keymap.setModel(modelKeyOfDevice(device))
    if (!device?.connected) throw new Error('设备未连接')
    if (device.connection !== 'usb') throw new Error('键位读取仅支持有线连接。')
    await delay(120)
    return this.keymap.read(layers)
  }

  async restoreKeymapLayer(deviceId: string, layer: number): Promise<ApplyResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (device) this.keymap.setModel(modelKeyOfDevice(device))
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
    if (device) this.keymap.setModel(modelKeyOfDevice(device))
    if (!device?.connected) return { success: false, message: '设备未连接' }
    await delay(260)
    this.keymap.resetAll()
    return { success: true, message: '已恢复全部按键的默认功能（模拟）', readAt: new Date().toISOString() }
  }

  async readBattery(deviceId: string): Promise<BatteryReadResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, percent: null, charging: false, message: '设备未连接' }
    if (this.mockBatteryBusy) return { success: false, percent: null, charging: false, message: '电量正在读取，请稍候（模拟）' }
    if (Date.now() - this.lastBatteryMockAt < 3000) return { success: false, percent: null, charging: false, message: '模拟刷新冷却：请等待 3 秒后再读取' }
    this.mockBatteryBusy = true
    try {
      // Mock fixture rotates on each accepted read; these are simulated values, never HID claims.
      if (!this.mockPowerStates.has(device.id)) await this.loadConfigStore()
      this.lastBatteryMockAt = Date.now()
      await delay(160)
      const state = (this.batteryMockStep = (this.batteryMockStep ?? 0) + 1) % 3
      const percent = state === 0 ? 86 : state === 1 ? 18 : 42
      const charging = state === 1
      const batteryState = state === 0 ? 'battery' : state === 1 ? 'charging' : 'battery'
      device.batteryPercent = percent
      device.charging = charging
      this.emit()
      return { success: true, percent, charging, state: batteryState, low: !charging && percent <= 20,
        updatedAt: this.lastBatteryMockAt, message: `模拟电量 ${percent}%${charging ? '（模拟充电中）' : ''}` }
    } finally { this.mockBatteryBusy = false }
  }

  private batteryMockStep = 0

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
    this.keymap.setModel(modelKeyOfDevice(device))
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
      for (const [key, config] of store.devices) store.devices.set(key, normalizeK75Config(config))
      if (store.legacy) store.legacy = normalizeK75Config(store.legacy)
      this.configStore = store
      return store
    })()
    return this.loadingStore
  }


  /** Offline simulation only. Deliberately lives beside, not inside, hardware code. */
  async readG5PowerInfo(deviceId: string): Promise<import('@shared/device').G5PowerInfoResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    const power = powerMetaOf(device)
    return {
      success: true, supported: true, zonesWiredOnly: power.zonesWiredOnly === true, evidence: power.evidence, protection: null,
      message: '模拟环境：灯区与电量为模拟数据，不代表真实硬件或已验证映射。',
      zones: ((power.lightZones ?? []) as unknown as import('@shared/device').G5PowerZoneInfo[]).map((z) => ({
        ...z, fields: { ...z.fields },
      })),
    }
  }

  async readG5Zones(deviceId: string): Promise<import('@shared/device').G5ZoneValuesResult> {
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device || !device.connected) return { success: false, message: '设备未连接（模拟）' }
    await delay(65)
    const zones = await this.ensureMockPowerZones(device)
    return { success: true, zones: clone(zones), zoneSnapshot: 'mock-only', message: '已读取模拟灯区（不代表硬件实时值）' }
  }

  async applyG5Zones(payload: import('@shared/device').G5ZoneWriteRequest): Promise<import('@shared/device').G5ZoneWriteResult> {
    const device = this.devices.find((item) => item.id === payload?.deviceId)
    if (!device || !device.connected) return { success: false, message: '设备未连接（模拟）' }
    if (!payload.patch || typeof payload.patch !== 'object' || Array.isArray(payload.patch)) return { success: false, message: '灯区参数无效' }
    const queue = this.mockPowerQueue.then(async () => {
      const power = powerMetaOf(device)
      let zones = await this.ensureMockPowerZones(device)
      if (payload.baseSnapshot !== undefined && payload.baseSnapshot !== 'mock-only') {
        return { success: false, message: '配置在确认后发生变化，请重新读取后再应用。' }
      }
      if (power.evidence === 'inferred' && payload.acknowledgedInferred !== true) {
        return { success: false, message: '模拟同代实验模式：请先勾选确认实验模式后再应用。' }
      }
      const patch = payload.patch as Record<string, unknown>
      for (const key of Object.keys(patch)) {
        const rawZone = patch[key]
        if (rawZone === undefined) continue
        const zone = ((power.lightZones ?? []) as unknown as Array<{ id: string; fields: Record<string, { min: number; max: number }> }>).find((item) => item.id === key)
        if (!zone) return { success: false, message: `该机型没有可写的灯区：${key}` }
        if (!rawZone || typeof rawZone !== 'object' || Array.isArray(rawZone)) return { success: false, message: `灯区 ${key} 参数无效` }
        if (Object.keys(rawZone).length === 0) continue
        for (const [field, rawValue] of Object.entries(rawZone as Record<string, unknown>)) {
          if (rawValue === undefined) continue
          const range = zone.fields[field]
          if (!range) return { success: false, message: `灯区 ${key} 未开放字段：${field}` }
          if (typeof rawValue !== 'number' || !Number.isInteger(rawValue) || rawValue < range.min || rawValue > range.max) {
            return { success: false, message: `灯区 ${key}.${field} 必须为 ${range.min}..${range.max} 的整数。` }
          }
        }
      }
      // Check every field above before applying any mock mutation.
      const next: Record<string, Partial<Record<string, number>>> = Object.fromEntries(Object.entries(await this.ensureMockPowerZones(device)).map(([id, values]) => [id, { ...values }]))
      for (const [key, rawZone] of Object.entries(patch)) {
        if (rawZone !== undefined) next[key] = { ...next[key], ...(rawZone as Record<string, number>) }
      }
      await this.saveMockPowerState(device, next)
      await delay(180)
      zones = next
      this.mockPowerStates.set(device.id, next)
      return { success: true, zones: clone(zones), zoneSnapshot: 'mock-only', message: '模拟设备已应用所选灯区；此处只演示交互流程，不代表硬件写入。' }
    })
    this.mockPowerQueue = queue.then(() => undefined, () => undefined)
    return queue
  }

  private async ensureMockPowerZones(device: DeviceInfo): Promise<Record<string, Partial<Record<string, number>>>> {
    const existing = this.mockPowerStates.get(device.id)
    if (existing) return existing
    if (this.mockPowerHydrating) { await this.mockPowerHydrating; return this.mockPowerStates.get(device.id) ?? {} }
    this.mockPowerHydrating = (async () => {
      const modelKey = modelKeyOfDevice(device)
      const power = powerMetaOf(device)
      // Presets are explicit mock fixture values, not inferred from hardware light behaviour.
      const fixture: Record<string, Partial<Record<string, number>>> = modelKey === 'mk75'
        ? { side: { mode: 1, color: 5, brightness: 3, speed: 2 } }
        : modelKey === 'k98'
          ? { side: { mode: 3, color: 2, brightness: 3 }, top: { mode: 1 } }
          : { side: { mode: 2, color: 4, brightness: 3, speed: 2 }, ambient: { mode: 1, color: 0, brightness: 3, speed: 2 } }
      let saved: Record<string, unknown> = {}
      if (this.storePath) {
        try {
          const raw = JSON.parse(await readFile(this.storePath + '.g5-zones.' + device.id + '.json', 'utf8')) as unknown
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) saved = raw as Record<string, unknown>
        } catch { /* first run or invalid mock-only file */ }
      }
      const hydrated: Record<string, Partial<Record<string, number>>> = {}
      const spec = (power.lightZones ?? []) as unknown as Array<{ id: string; fields: Record<string, { min: number; max: number }> }>
      for (const [id, rawZone] of Object.entries(saved)) {
        const zone = spec.find((item) => item.id === id)
        if (!zone || !rawZone || typeof rawZone !== 'object' || Array.isArray(rawZone)) continue
        const fields: Partial<Record<string, number>> = {}
        for (const [field, rawValue] of Object.entries(rawZone as Record<string, unknown>)) {
          const range = zone.fields[field]
          if (range && typeof rawValue === 'number' && Number.isInteger(rawValue) && rawValue >= range.min && rawValue <= range.max) fields[field] = rawValue
        }
        hydrated[id] = fields
      }
      this.mockPowerStates.set(device.id, { ...fixture, ...hydrated })
    })()
    try { await this.mockPowerHydrating } finally { this.mockPowerHydrating = null }
    return this.mockPowerStates.get(device.id) ?? {}
  }

  private async saveMockPowerState(device: DeviceInfo, zones: Record<string, unknown>): Promise<void> {
    if (!this.storePath) return
    const path = this.storePath + '.g5-zones.' + device.id + '.json'
    await mkdir(dirname(path), { recursive: true })
    const temp = path + '.' + process.pid + '.' + Date.now() + '.tmp'
    await writeFile(temp, JSON.stringify(zones), 'utf8')
    try { await rename(temp, path) } catch (error) { await import('node:fs/promises').then(fs => fs.rm(temp, { force: true }).catch(() => undefined)); throw error }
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
 * K75-specific migrations applied ON TOP of kit/main/config-store's
 * parseConfigStore (which already ran normalizeLoadedConfig for the shared
 * music/strips/settings/clock-frame upgrades; do not repeat those here).
 */
function normalizeK75Config(parsed: DeviceConfig): DeviceConfig {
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