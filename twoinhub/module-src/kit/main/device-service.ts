import { normalizeSettingsConfig, type DeviceConfig } from '@shared/config'
import type {
  ApplyResult,
  ConfigApplyRequest,
  DeviceInfo,
  GifEngineConfig,
  GifEngineFramesPayload,
  GifEngineStatus,
  InputCapturedEvent,
  KeymapApplyRequest,
  KeymapLayerTable,
  LightingApplyRequest,
  LightingStreamStatus,
  MusicEngineConfig,
  MusicEngineStatus,
  ScreenSendProgress,
  SettingsApplyRequest,
} from '@shared/device'

import type { BatteryReadResult, DeviceTransport, DevicesListener, G5PowerInfoResult, G5ZoneValuesResult, G5ZoneWriteRequest, G5ZoneWriteResult } from './transport'

/**
 * Main-process device service:
 * owns the device cache, serializes requests, and publishes device change events.
 */
export class DeviceService {
  private devices: DeviceInfo[] = []
  private readonly listeners = new Set<DevicesListener>()
  private readonly screenProgressListeners = new Set<(progress: ScreenSendProgress) => void>()
  private readonly inputCapturedListeners = new Set<(event: InputCapturedEvent) => void>()
  private unsubscribeTransport: (() => void) | undefined
  private unsubscribeScreenProgress: (() => void) | undefined
  private unsubscribeInputCaptured: (() => void) | undefined

  constructor(private readonly transport: DeviceTransport) {}

  async start(): Promise<void> {
    this.unsubscribeTransport = this.transport.onChange((devices) => this.publish(devices))
    this.unsubscribeScreenProgress = this.transport.onScreenProgress?.((progress) => {
      for (const listener of this.screenProgressListeners) listener(progress)
    })
    this.unsubscribeInputCaptured = this.transport.onInputCaptured?.((event) => {
      for (const listener of this.inputCapturedListeners) listener(event)
    })
    this.devices = await this.transport.listDevices()
  }

  async list(): Promise<DeviceInfo[]> {
    return this.snapshot()
  }

  async refresh(): Promise<DeviceInfo[]> {
    const devices = await this.transport.refreshDevices()
    this.publish(devices)
    return this.snapshot()
  }

  async setConnected(deviceId: string, connected: boolean): Promise<DeviceInfo[]> {
    if (!this.transport.setConnected) return this.snapshot()
    const devices = await this.transport.setConnected(deviceId, connected)
    this.publish(devices)
    return this.snapshot()
  }

  async readConfig(deviceId: string): Promise<DeviceConfig> {
    if (typeof deviceId !== 'string' || deviceId.length === 0) {
      throw new Error('无效的设备 ID')
    }
    return this.transport.readConfig(deviceId)
  }

  async applyConfig(payload: ConfigApplyRequest): Promise<ApplyResult> {
    if (!isConfigApplyRequest(payload)) {
      return { success: false, message: '无效的配置写入请求' }
    }
    return this.transport.applyConfig(payload.deviceId, payload.config)
  }

  async persistConfig(payload: ConfigApplyRequest): Promise<ApplyResult> {
    if (!isConfigApplyRequest(payload)) return { success: false, message: '无效的配置保存请求' }
    if (!this.transport.persistConfig) return { success: false, message: '当前传输不支持本地保存' }
    return this.transport.persistConfig(payload.deviceId, payload.config)
  }

  async applyKeymap(payload: KeymapApplyRequest): Promise<ApplyResult> {
    if (!isKeymapApplyRequest(payload)) return { success: false, message: '无效的键位写入请求' }
    if (!this.transport.applyKeymap) return { success: false, message: '当前传输不支持键位下发' }
    return this.transport.applyKeymap(payload.deviceId, payload)
  }

  async restoreKeymapLayer(deviceId: string, layer: number): Promise<ApplyResult> {
    if (typeof deviceId !== 'string' || !deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.restoreKeymapLayer) return { success: false, message: '当前传输不支持键位重置' }
    return this.transport.restoreKeymapLayer(
      deviceId,
      Math.max(0, Math.min(3, Math.round(Number(layer) || 0))),
    )
  }

  async readKeymap(deviceId: string, layers?: number[]): Promise<KeymapLayerTable[]> {
    if (typeof deviceId !== 'string' || !deviceId) throw new Error('无效的设备 ID')
    if (!this.transport.readKeymap) throw new Error('当前传输不支持读取键盘键位')
    let requested: number[] | undefined
    if (Array.isArray(layers) && layers.length > 0) {
      const unique = new Set<number>()
      for (const item of layers) {
        const n = Math.round(Number(item))
        if (Number.isFinite(n) && n >= 0 && n <= 3) unique.add(n)
      }
      if (unique.size > 0) requested = [...unique].sort((a, b) => a - b)
    }
    return this.transport.readKeymap(deviceId, requested)
  }

  async factoryReset(deviceId: string): Promise<ApplyResult> {
    if (typeof deviceId !== 'string' || !deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.factoryReset) return { success: false, message: '当前传输不支持恢复出厂设置' }
    return this.transport.factoryReset(deviceId)
  }

  async readBattery(deviceId: string): Promise<BatteryReadResult> {
    if (typeof deviceId !== 'string' || !deviceId) {
      return { success: false, percent: null, charging: false, message: '无效的设备 ID' }
    }
    if (!this.transport.readBattery) {
      return { success: false, percent: null, charging: false, message: '当前传输不支持读取电量' }
    }
    return this.transport.readBattery(deviceId)
  }

  async readG5PowerInfo(deviceId: string): Promise<G5PowerInfoResult> {
    if (!deviceId) return { success: false, supported: false, message: '无效的设备 ID' }
    if (!this.transport.readG5PowerInfo) return { success: false, supported: false, message: '当前传输不支持读取型号灯区定义' }
    return this.transport.readG5PowerInfo(deviceId)
  }

  async readG5Zones(deviceId: string): Promise<G5ZoneValuesResult> {
    if (typeof deviceId !== 'string' || !deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.readG5Zones) return { success: false, message: '当前传输不支持读取独立灯区' }
    return this.transport.readG5Zones(deviceId)
  }

  async applyG5Zones(request: G5ZoneWriteRequest): Promise<G5ZoneWriteResult> {
    if (typeof request?.deviceId !== 'string' || !request.deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.applyG5Zones) return { success: false, message: '当前传输不支持写入独立灯区' }
    return this.transport.applyG5Zones(request)
  }

  async recordStart(): Promise<ApplyResult> {
    if (!this.transport.recordStart) {
      return { success: false, message: '当前传输不支持全局输入录制' }
    }
    return this.transport.recordStart()
  }

  async recordStop(): Promise<ApplyResult> {
    if (!this.transport.recordStop) {
      return { success: false, message: '当前传输不支持全局输入录制' }
    }
    return this.transport.recordStop()
  }

  async restoreKeymaps(deviceId: string): Promise<ApplyResult> {
    if (typeof deviceId !== 'string' || !deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.restoreKeymaps) return { success: false, message: '当前传输不支持键位恢复' }
    return this.transport.restoreKeymaps(deviceId)
  }

  async applyLighting(payload: LightingApplyRequest): Promise<ApplyResult> {
    if (!isLightingApplyRequest(payload)) {
      return { success: false, message: '无效的灯效请求' }
    }
    return this.transport.applyLighting(payload.deviceId, payload.request)
  }

  async applySettings(payload: SettingsApplyRequest): Promise<ApplyResult> {
    if (!isSettingsApplyRequest(payload)) {
      return { success: false, message: '无效的键盘设置请求' }
    }
    if (!this.transport.applySettings) {
      return { success: false, message: '当前传输不支持写入键盘设置' }
    }
    return this.transport.applySettings(
      payload.deviceId,
      normalizeSettingsConfig(payload.settings),
      payload.lighting,
    )
  }

  async syncClock(deviceId: string): Promise<ApplyResult> {
    if (typeof deviceId !== 'string' || !deviceId) {
      return { success: false, message: '无效的设备 ID' }
    }
    if (!this.transport.syncClock) {
      return { success: false, message: '当前传输不支持同步屏幕时间' }
    }
    return this.transport.syncClock(deviceId)
  }

  async setWinLock(deviceId: string, enabled: boolean): Promise<ApplyResult> {
    if (typeof deviceId !== 'string' || !deviceId) {
      return { success: false, message: '无效的设备 ID' }
    }
    if (!this.transport.setWinLock) {
      return { success: false, message: '当前传输不支持 Win 键锁定' }
    }
    return this.transport.setWinLock(deviceId, Boolean(enabled))
  }

  sendFrame(deviceId: string, colors: Record<number, string>): void {
    if (!deviceId) return
    this.transport.sendFrame?.(deviceId, colors)
  }

  stopStream(deviceId: string): void {
    if (!deviceId) return
    this.transport.stopStream?.(deviceId)
  }

  async streamStatus(deviceId: string): Promise<LightingStreamStatus> {
    if (this.transport.streamStatus) return this.transport.streamStatus(deviceId)
    const connection = this.devices.find((item) => item.id === deviceId)?.connection ?? 'offline'
    return {
      deviceId,
      connection: connection === 'usb' ? 'usb' : connection === 'wireless' ? 'wireless' : 'offline',
      streamActive: false,
      framesSent: 0,
      lastStreamError: null,
    }
  }

  async musicStart(deviceId: string, config: MusicEngineConfig): Promise<ApplyResult> {
    if (!deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.musicStart) return { success: false, message: '当前传输不支持音乐律动' }
    return this.transport.musicStart(deviceId, config)
  }

  async musicStop(deviceId: string): Promise<ApplyResult> {
    if (!deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.musicStop) return { success: true, message: '已停止音乐律动' }
    return this.transport.musicStop(deviceId)
  }

  async musicStatus(deviceId: string): Promise<MusicEngineStatus> {
    if (this.transport.musicStatus) return this.transport.musicStatus(deviceId)
    return {
      deviceId,
      engine: 'mock',
      running: false,
      patternId: '',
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
    data: GifEngineFramesPayload,
  ): Promise<ApplyResult> {
    if (!deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.gifStart) return { success: false, message: '当前传输不支持 GIF 灯效' }
    return this.transport.gifStart(deviceId, config, data)
  }

  async gifUpdate(
    deviceId: string,
    config: GifEngineConfig,
    seekFrame?: number,
  ): Promise<ApplyResult> {
    if (!deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.gifUpdate) return { success: true, message: '已更新 GIF 灯效参数' }
    return this.transport.gifUpdate(deviceId, config, seekFrame)
  }

  async gifStop(deviceId: string): Promise<ApplyResult> {
    if (!deviceId) return { success: false, message: '无效的设备 ID' }
    if (!this.transport.gifStop) return { success: true, message: '已停止 GIF 灯效' }
    return this.transport.gifStop(deviceId)
  }

  async gifStatus(deviceId: string): Promise<GifEngineStatus> {
    if (this.transport.gifStatus) return this.transport.gifStatus(deviceId)
    return {
      deviceId,
      engine: 'mock',
      running: false,
      gifId: '',
      frameIndex: 0,
      frameCount: 0,
      framesRendered: 0,
      frameVersion: 0,
      frame: {},
      lastError: null,
    }
  }

  async sendScreen(deviceId: string, frames: string[], intervalMs: number): Promise<ApplyResult> {
    if (!deviceId) return { success: false, message: '无效的设备 ID' }
    if (!Array.isArray(frames) || frames.length === 0) return { success: false, message: '没有可下发的屏幕帧' }
    if (!this.transport.sendScreen) return { success: false, message: '当前传输不支持屏幕下发' }
    const safeInterval = Math.max(20, Math.min(2000, Math.round(Number(intervalMs) || 100)))
    return this.transport.sendScreen(deviceId, frames.slice(0, 40), safeInterval)
  }

  subscribe(listener: DevicesListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  onScreenProgress(listener: (progress: ScreenSendProgress) => void): () => void {
    this.screenProgressListeners.add(listener)
    return () => {
      this.screenProgressListeners.delete(listener)
    }
  }

  onInputCaptured(listener: (event: InputCapturedEvent) => void): () => void {
    this.inputCapturedListeners.add(listener)
    return () => {
      this.inputCapturedListeners.delete(listener)
    }
  }

  async dispose(): Promise<void> {
    this.unsubscribeTransport?.()
    this.unsubscribeScreenProgress?.()
    this.unsubscribeInputCaptured?.()
    this.listeners.clear()
    this.screenProgressListeners.clear()
    this.inputCapturedListeners.clear()
    await this.transport.dispose()
  }

  private publish(devices: DeviceInfo[]): void {
    this.devices = devices
    const snapshot = this.snapshot()
    for (const listener of this.listeners) listener(snapshot)
  }

  private snapshot(): DeviceInfo[] {
    return this.devices.map((device) => ({
      ...device,
      capabilities: [...device.capabilities],
    }))
  }
}

function isConfigApplyRequest(value: unknown): value is ConfigApplyRequest {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Partial<ConfigApplyRequest>
  if (typeof payload.deviceId !== 'string' || payload.deviceId.length === 0) return false
  if (typeof payload.config !== 'object' || payload.config === null) return false
  return true
}

function isSettingsApplyRequest(value: unknown): value is SettingsApplyRequest {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Partial<SettingsApplyRequest>
  if (typeof payload.deviceId !== 'string' || payload.deviceId.length === 0) return false
  if (typeof payload.settings !== 'object' || payload.settings === null) return false
  if (typeof payload.lighting !== 'object' || payload.lighting === null) return false
  return true
}

function isLightingApplyRequest(value: unknown): value is LightingApplyRequest {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Partial<LightingApplyRequest>
  if (typeof payload.deviceId !== 'string' || payload.deviceId.length === 0) return false
  if (typeof payload.request !== 'object' || payload.request === null) return false
  return ['static', 'perkey', 'off'].includes(payload.request.mode)
}
function isKeymapApplyRequest(value: unknown): value is KeymapApplyRequest {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Partial<KeymapApplyRequest>
  if (typeof payload.deviceId !== 'string' || payload.deviceId.length === 0) return false
  if (typeof payload.layer !== 'number' || payload.layer < 0 || payload.layer > 3) return false
  if (!Array.isArray(payload.bindings)) return false
  if (!Array.isArray(payload.macros)) return false
  return true
}
