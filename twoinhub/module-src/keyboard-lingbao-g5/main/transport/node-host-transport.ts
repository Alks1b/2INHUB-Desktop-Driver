import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createInterface } from 'node:readline'

import {
  createDefaultConfig,
  DEFAULT_STRIP_LIGHTING,
  PERKEY_COLOR_LAYOUT_VERSION,
  REMAP_LAYOUT_VERSION,
  normalizeLightingEffectIds,
  normalizeSettingsConfig,
  toDeviceSettingsPayload,
  type DeviceConfig,
  type LightingConfig,
  type SettingsConfig,
} from '@shared/config'
import type { ApplyResult, DeviceInfo, GifEngineConfig, GifEngineFramesPayload, GifEngineStatus, InputCapturedEvent, KeymapApplyRequest, KeymapLayerTable, KeymapSlotRecord, LightingRequest, LightingStreamStatus, MusicEngineConfig, MusicEngineStatus, ScreenSendProgress } from '@shared/device'

import { createNodeHostLink } from '../../../kit/main/node-host-link'
import {
  parseConfigStore,
  resolveDeviceConfig,
  serializeConfigStore,
  type ParsedConfigStore,
} from '../../../kit/main/config-store'
import type { DeviceTransport, DevicesListener } from './transport'

interface HostReply {
  id: number
  ok: boolean
  message: string
  devices?: RawHostDevice[]
  [key: string]: unknown
}

interface RawHostDevice {
  id: string
  name: string
  model: string
  kind: string
  connection: 'wired' | 'wireless' | 'unknown'
  connected: boolean
  ledCount: number
  firmware: string
  batteryPercent?: number | null
  charging?: boolean
  batteryState?: string
  batteryLow?: boolean
  batteryUpdatedAt?: number
  powerUnlocked?: boolean
}

export interface NodeHostTransportOptions {
  nodeHostPath: string
  nodeHostEnv?: Record<string, string | undefined>
}

interface Pending {
  resolve: (value: HostReply) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Historical name: JSON-lines transport adapter. It launches only this module's Node
 * utilityProcess HID host (hid-host.cjs), never a .NET process or another module's host.
 * Framing is newline-delimited JSON over postMessage/stdout. Device listing, lighting,
 * keymap/macros and streaming commands are the existing host protocol and stay unchanged.
 * Config persistence stays local so readback/draft/applied flow stays the same.
 */
export class NodeHostTransport implements DeviceTransport {
  private proc: ChildProcessWithoutNullStreams | null = null
  private seq = 0
  private readonly pending = new Map<number, Pending>()
  private readonly listeners = new Set<DevicesListener>()
  private readonly screenProgressListeners = new Set<(progress: ScreenSendProgress) => void>()
  private readonly inputListeners = new Set<(event: InputCapturedEvent) => void>()
  private refreshingDevices = false
  private devices: DeviceInfo[] = []
  private configStore: ParsedConfigStore | null = null
  private starting: Promise<void> | null = null
  private winLockEnabled = false
  private readonly transportLabel = 'node'

  constructor(
    private readonly storePath: string | undefined,
    private readonly options: NodeHostTransportOptions,
  ) {
  }

  private async ensureStarted(): Promise<void> {
    if (this.proc && !this.proc.killed) return
    if (this.starting) return this.starting
    const nodeHostPath = this.options.nodeHostPath
    if (!nodeHostPath) throw new Error('未配置键盘 Node HID 主机')
    this.starting = (async () => {
      const proc = createNodeHostLink(nodeHostPath, { env: this.options.nodeHostEnv }) as ChildProcessWithoutNullStreams
      this.proc = proc
      proc.on('error', (error) => {
        for (const p of this.pending.values()) {
          clearTimeout(p.timer)
          p.reject(error instanceof Error ? error : new Error(String(error)))
        }
        this.pending.clear()
        this.proc = null
      })
      proc.on('exit', () => {
        for (const p of this.pending.values()) {
          clearTimeout(p.timer)
          p.reject(new Error('2InHub HID host 已退出'))
        }
        this.pending.clear()
        this.proc = null
      })
      // The HID host writes human-readable diagnostics to stderr; surface them in the main log.
      createInterface({ input: proc.stderr }).on('line', (line) => {
        if (line.trim()) console.warn(`[hid-host] ${line.trim()}`)
      })
      const rl = createInterface({ input: proc.stdout })
      rl.on('line', (line) => {
        if (!line.trim()) return
        try {
          const message = JSON.parse(line) as HostReply & {
            event?: string
            payload?: Record<string, unknown>
          }
          if (message.event === 'screen_progress') {
            const payload = message.payload ?? {}
            const progress = typeof payload.progress === 'number' ? payload.progress : NaN
            if (!Number.isFinite(progress)) return
            const update: ScreenSendProgress = {
              deviceId: typeof payload.deviceId === 'string' ? payload.deviceId : '',
              progress: Math.max(0, Math.min(1, progress)),
              frameIndex: typeof payload.frameIndex === 'number' ? payload.frameIndex : 0,
              frameCount: typeof payload.frameCount === 'number' ? payload.frameCount : 0,
            }
            for (const listener of this.screenProgressListeners) listener(update)
            return
          }
          if (message.event === 'input_event') {
            const payload = message.payload ?? {}
            const name = typeof payload.name === 'string' ? payload.name : ''
            if (!name) return
            const event: InputCapturedEvent = { name, down: payload.down === true }
            for (const listener of this.inputListeners) listener(event)
            return
          }
          if (message.event === 'devices_changed') {
            // Hotplug / wired<->wireless switch inside the HID host: re-read the device list
            // and push it to Electron listeners without waiting for a manual refresh.
            this.refreshFromPush(message.payload as { devices?: RawHostDevice[] } | undefined)
            return
          }
          if (typeof message.id !== 'number') return
          const waiter = this.pending.get(message.id)
          if (!waiter) return
          this.pending.delete(message.id)
          clearTimeout(waiter.timer)
          waiter.resolve(message)
        } catch {
          // Ignore malformed output lines.
        }
      })
      // HID 主机重启后重放当前 Win 键锁定状态（由 main 的配置/设置状态维护）。
      if (this.winLockEnabled) this.sendLine({ cmd: 'win_lock_set', enabled: true })
    })()
    try {
      await this.starting
    } finally {
      this.starting = null
    }
  }

  private async request(
    payload: Record<string, unknown>,
    timeoutMs = 12000,
  ): Promise<HostReply> {
    await this.ensureStarted()
    const proc = this.proc
    if (!proc) throw new Error('2InHub HID host 未启动')
    const id = ++this.seq
    return new Promise<HostReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('HID host 命令超时'))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        proc.stdin.write(JSON.stringify({ id, ...payload }) + '\n')
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private sendLine(payload: Record<string, unknown>): void {
    const proc = this.proc
    if (!proc || proc.killed) return
    try {
      proc.stdin.write(JSON.stringify(payload) + '\n')
    } catch {
      // Stream frames are best-effort; the pump retries on next tick.
    }
  }

  private async fetchDevices(refresh: boolean): Promise<DeviceInfo[]> {
    const reply = await this.request(refresh ? { cmd: 'refresh' } : { cmd: 'devices' }, refresh ? 20000 : 12000)
    if (!reply.ok) throw new Error(reply.message || '设备枚举失败')
    const raw = Array.isArray(reply.devices) ? reply.devices : []
    this.devices = this.mapDevices(raw)
    for (const listener of this.listeners) listener(this.snapshot())
    return this.snapshot()
  }

  private mapDevices(raw: RawHostDevice[]): DeviceInfo[] {
    return raw.map((item) => ({
      id: item.id,
      name: item.name,
      model: item.model,
      kind: 'keyboard',
      vendorId: item.connection === 'wireless' ? 0x3554 : 0x258a,
      productId: item.connection === 'wireless' ? 0xfa09 : 0x010c,
      connected: Boolean(item.connected),
      capabilities: ['lighting', 'perkey', 'remap', 'macro', 'settings'],
      batteryPercent:
        typeof item.batteryPercent === 'number' && Number.isFinite(item.batteryPercent)
          ? Math.max(0, Math.min(100, Math.round(item.batteryPercent)))
          : null,
      charging: item.charging === true,
      batteryState: typeof item.batteryState === 'string' ? item.batteryState : undefined,
      batteryLow: item.batteryLow === true,
      batteryUpdatedAt: typeof item.batteryUpdatedAt === 'number' && Number.isFinite(item.batteryUpdatedAt) ? item.batteryUpdatedAt : undefined,
      powerUnlocked: item.powerUnlocked === true,
      firmware: item.firmware || '未知',
      connection: item.connection === 'wireless' ? 'wireless' : item.connection === 'wired' ? 'usb' : 'offline',
      ledCount: item.ledCount || 126,
      transport: this.transportLabel,
    }))
  }

  async readG5PowerInfo(deviceId: string): Promise<import('@shared/device').G5PowerInfoResult> {
    try {
      const reply = await this.request({ cmd: 'g5_power_info', deviceId }, 8000)
      return {
        success: reply.ok === true && reply.supported === true,
        supported: reply.supported === true,
        message: typeof reply.message === 'string' ? reply.message : undefined,
        zonesWiredOnly: reply.zonesWiredOnly === true || undefined,
        evidence: typeof reply.evidence === 'string' ? reply.evidence : undefined,
        protection: typeof reply.protection === 'string' ? reply.protection : null,
        zones: Array.isArray(reply.zones) ? reply.zones as import('@shared/device').G5PowerZoneInfo[] : undefined,
      }
    } catch (error) {
      return { success: false, supported: false, message: `读取灯区定义失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  async readG5Zones(deviceId: string): Promise<import('@shared/device').G5ZoneValuesResult> {
    try {
      const reply = await this.request({ cmd: 'g5_zones_read', deviceId }, 40000)
      return {
        success: reply.ok === true && reply.zones !== undefined && reply.zones !== null,
        message: typeof reply.message === 'string' ? reply.message : undefined,
        zones: reply.zones as import('@shared/device').G5ZoneValuesResult['zones'],
        zoneSnapshot: typeof reply.zoneSnapshot === 'string' ? reply.zoneSnapshot : undefined,
        state: typeof reply.batteryState === 'string' ? reply.batteryState : undefined,
      }
    } catch (error) {
      return { success: false, message: `读取灯区失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  async applyG5Zones(payload: import('@shared/device').G5ZoneWriteRequest): Promise<import('@shared/device').G5ZoneWriteResult> {
    try {
      if (!payload || typeof payload.deviceId !== 'string' || !payload.patch || typeof payload.patch !== 'object' || Array.isArray(payload.patch)) {
        return { success: false, message: '灯区参数无效' }
      }
      const reply = await this.request({
        cmd: 'g5_zones_write', deviceId: payload.deviceId, patch: payload.patch, baseSnapshot: payload.baseSnapshot, acknowledgedInferred: payload.acknowledgedInferred === true,
      }, 40000)
      return {
        success: reply.ok === true && reply.zones !== undefined && reply.zones !== null,
        message: typeof reply.message === 'string' ? reply.message : undefined,
        zones: reply.zones as import('@shared/device').G5ZoneWriteResult['zones'],
        zoneSnapshot: typeof reply.zoneSnapshot === 'string' ? reply.zoneSnapshot : undefined,
      }
    } catch (error) {
      return { success: false, message: `灯区操作失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  private pendingPushDevices: RawHostDevice[] | null = null
  private pushQueued = false

  private refreshFromPush(payload?: { devices?: RawHostDevice[] }): void {
    if (Array.isArray(payload?.devices)) this.pendingPushDevices = payload.devices
    // A push arriving while a refresh is in flight is queued once so we never drop the latest topology.
    if (this.refreshingDevices) {
      this.pushQueued = true
      return
    }
    void this.runPushRefresh()
  }

  private async runPushRefresh(): Promise<void> {
    this.refreshingDevices = true
    try {
      do {
        this.pushQueued = false
        const raw = this.pendingPushDevices
        this.pendingPushDevices = null
        if (raw) {
          this.devices = this.mapDevices(raw)
          for (const listener of this.listeners) listener(this.snapshot())
        } else {
          await this.fetchDevices(false)
        }
      } while (this.pushQueued)
    } catch {
      // Keep the previous device list; a later refresh or event retries.
    } finally {
      this.refreshingDevices = false
    }
  }

  async listDevices(): Promise<DeviceInfo[]> {
    // 主机侧 Win 锁定独立于键盘连接：启动时先从本机配置恢复，host 起来后自动重放。
    await this.loadConfigStore().catch(() => undefined)
    try {
      return await this.fetchDevices(false)
    } catch {
      return this.snapshot()
    }
  }

  async refreshDevices(): Promise<DeviceInfo[]> {
    try {
      return await this.fetchDevices(true)
    } catch {
      return this.snapshot()
    }
  }

  async setConnected(_deviceId: string, _connected: boolean): Promise<DeviceInfo[]> {
    // Real device connection state comes from HID enumeration; manual toggle is a no-op.
    return this.snapshot()
  }

  async readConfig(deviceId: string): Promise<DeviceConfig> {
    await delay(80)
    return clone(await this.configFor(deviceId))
  }

  async applyConfig(deviceId: string, config: DeviceConfig): Promise<ApplyResult> {
    const started = Date.now()
    if (!isDeviceConfig(config)) {
      return { success: false, message: '配置内容无效，已取消写入' }
    }
    const store = await this.loadConfigStore()
    const previous = store.devices.get(deviceId) ?? store.legacy ?? null
    // IPC payloads are already structured clones owned by this process.
    store.devices.set(deviceId, config)
    await this.saveConfigStore()
    this.syncWinLockFromStore()

    const stripsOnly =
      previous !== null &&
      configCoreKey(previous) === configCoreKey(config) &&
      JSON.stringify(previous.lighting.strips) !== JSON.stringify(config.lighting.strips)

    // Dispatch the lighting section to the real keyboard through the Node backend/host.
    const result = await this.dispatchLighting(
      deviceId,
      config.lighting,
      config.lighting.mode !== 'off',
      stripsOnly,
    )
    if (!result.success) return result
    return {
      success: true,
      message: result.message || '配置已写入键盘',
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
    this.syncWinLockFromStore()
    return { success: true, message: '已保存到本机', readAt: new Date().toISOString() }
  }

  async applySettings(
    deviceId: string,
    settings: SettingsConfig,
    lighting: LightingConfig,
  ): Promise<ApplyResult> {
    const started = Date.now()
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接，设置未写入键盘' }
    const normalized = normalizeSettingsConfig(settings)
    const payload = toDeviceSettingsPayload(normalized)
    try {
      const reply = await this.request(
        {
          cmd: 'settings_apply',
          deviceId,
          ...payload,
          // Preserve the shared 0x04 table's lighting + strips baseline when the plugin has
          // no cached table yet (e.g. Node backend just restarted and lighting was not re-sent).
          baseEffect: stripBaseEffect(lighting, lighting.mode !== 'off'),
          strips: stripsPayload(lighting),
        },
        20000,
      )
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '键盘设置已写入' : '设置写入失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        success: false,
        message: `设置写入失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async readBattery(deviceId: string): Promise<import('@shared/device').BatteryReadResult> {
    try {
      const reply = await this.request({ cmd: 'battery_read', deviceId }, 8000)
      const rawPercent = reply.batteryPercent
      const percent =
        typeof rawPercent === 'number' && Number.isInteger(rawPercent) && rawPercent >= 0 && rawPercent <= 100
          ? rawPercent
          : null
      return {
        success: reply.ok && percent !== null,
        percent,
        charging: reply.charging === true,
        state: typeof reply.batteryState === 'string' ? reply.batteryState : undefined,
        message: reply.message,
      }
    } catch (error) {
      return {
        success: false,
        percent: null,
        charging: false,
        message: `读取电量失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async syncClock(deviceId: string): Promise<ApplyResult> {
    const started = Date.now()
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接，无法同步屏幕时间' }
    try {
      const reply = await this.request({ cmd: 'clock_sync', deviceId }, 10000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已同步当前时间到键盘' : '同步时间失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        success: false,
        message: `同步时间失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async setWinLock(_deviceId: string, enabled: boolean): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const reply = await this.request({ cmd: 'win_lock_set', enabled }, 5000)
      if (reply.ok) this.winLockEnabled = enabled
      return {
        success: reply.ok,
        message:
          reply.message ||
          (reply.ok ? (enabled ? 'Win 键锁定已开启' : 'Win 键锁定已关闭') : 'Win 键锁定设置失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        success: false,
        message: `Win 键锁定设置失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async applyKeymap(deviceId: string, request: KeymapApplyRequest): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const reply = await this.request(
        {
          cmd: 'keymap_apply',
          deviceId,
          layer: request.layer,
          bindings: request.bindings,
          macros: request.macros,
          resetKeys: request.resetKeys ?? [],
          forceMacros: request.forceMacros ?? false,
        },
        30000,
      )
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已写入键盘' : '写入失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return { success: false, message: `写入失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  async readKeymap(deviceId: string, layers?: number[]): Promise<KeymapLayerTable[]> {
    const reply = await this.request(
      {
        cmd: 'keymap_read',
        deviceId,
        ...(layers && layers.length > 0 ? { layers } : {}),
      },
      20000,
    )
    if (!reply.ok) throw new Error(reply.message || '读取键盘键位失败')
    const rawLayers = Array.isArray(reply.layers) ? (reply.layers as unknown[]) : []
    const result: KeymapLayerTable[] = []
    for (const item of rawLayers) {
      if (!item || typeof item !== 'object') continue
      const layer = item as Record<string, unknown>
      const layerIndex = typeof layer.layer === 'number' ? layer.layer : 0
      const table = typeof layer.table === 'string' ? layer.table : ''
      const rawSlots = Array.isArray(layer.slots) ? layer.slots : []
      const slots: KeymapSlotRecord[] = []
      for (const rawSlot of rawSlots) {
        if (!rawSlot || typeof rawSlot !== 'object') continue
        const s = rawSlot as Record<string, unknown>
        if (typeof s.slot !== 'number') continue
        const record: KeymapSlotRecord = {
          slot: s.slot,
          code: typeof s.code === 'string' ? s.code : '',
          keyLabel: typeof s.keyLabel === 'string' ? s.keyLabel : '',
          category: typeof s.category === 'string' ? s.category : 'keyboard',
          target: typeof s.target === 'string' ? s.target : '',
          label: typeof s.label === 'string' ? s.label : '',
        }
        if (typeof s.changed === 'boolean') record.changed = s.changed
        if (typeof s.playMode === 'number') record.playMode = s.playMode
        if (typeof s.count === 'number') record.count = s.count
        slots.push(record)
      }
      result.push({ layer: layerIndex, table, slots })
    }
    return result
  }

  async recordStart(): Promise<ApplyResult> {
    try {
      const reply = await this.request({ cmd: 'record_start', parentPid: process.pid }, 6000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '录制已开始' : '无法开始全局录制'),
      }
    } catch (error) {
      return {
        success: false,
        message: `无法开始全局录制：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async recordStop(): Promise<ApplyResult> {
    try {
      const reply = await this.request({ cmd: 'record_stop' }, 4000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '录制已停止' : '停止录制失败'),
      }
    } catch (error) {
      return {
        success: false,
        message: `停止录制失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  onInputCaptured(listener: (event: InputCapturedEvent) => void): () => void {
    this.inputListeners.add(listener)
    return () => {
      this.inputListeners.delete(listener)
    }
  }

  async restoreKeymapLayer(deviceId: string, layer: number): Promise<ApplyResult> {
    try {
      const reply = await this.request({ cmd: 'restore_layer', deviceId, layer }, 30000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已重置本层' : '重置失败'),
        readAt: new Date().toISOString(),
      }
    } catch (error) {
      return { success: false, message: `重置失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  async restoreKeymaps(deviceId: string): Promise<ApplyResult> {
    try {
      const reply = await this.request({ cmd: 'restore_keymaps', deviceId }, 60000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已恢复全部键位' : '恢复失败'),
        readAt: new Date().toISOString(),
      }
    } catch (error) {
      return { success: false, message: `恢复失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  private async dispatchLighting(
    deviceId: string,
    lighting: LightingConfig,
    powerOn: boolean,
    stripsOnly = false,
  ): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const strips = stripsPayload(lighting)
      const baseEffect = stripBaseEffect(lighting, powerOn)
      let reply: HostReply
      if (stripsOnly) {
        reply = await this.request({ cmd: 'strips', deviceId, strips, baseEffect }, 30000)
      } else if (!powerOn || lighting.mode === 'off') {
        reply = await this.request({ cmd: 'off', deviceId, strips })
      } else if (lighting.mode === 'basic') {
        reply = await this.request({
          cmd: 'effect',
          deviceId,
          effectId: lighting.basic.effectId,
          brightness: lighting.basic.brightness,
          speed: lighting.basic.speed,
          rainbow: lighting.basic.rainbow,
          color: lighting.basic.color,
          strips,
        })
      } else if (lighting.mode === 'firmware') {
        reply = await this.request({
          cmd: 'effect',
          deviceId,
          effectId: lighting.firmware.effectId,
          brightness: lighting.firmware.brightness,
          speed: lighting.firmware.speed,
          rainbow: false,
          color: '#FFFFFF',
          strips,
        })
      } else if (lighting.mode === 'perkey') {
        reply = await this.request({
          cmd: 'perkey',
          deviceId,
          colors: lighting.perKey.colors,
          brightness: 100,
          speed: 50,
          strips,
        })
      } else {
        // music / gif are driven by realtime frame streaming, not a static apply;
        // still persist the independent ambient/side strip settings to the device.
        reply = await this.request({ cmd: 'strips', deviceId, strips, baseEffect }, 30000)
      }
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已写入键盘' : '写入失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        success: false,
        message: `写入失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async applyLighting(deviceId: string, request: LightingRequest): Promise<ApplyResult> {
    try {
      const current = await this.configFor(deviceId).catch(() => null)
      const strips = current ? stripsPayload(current.lighting) : undefined
      let reply: HostReply
      if (request.mode === 'off') {
        reply = await this.request({ cmd: 'off', deviceId, ...(strips ? { strips } : {}) })
      } else if (request.mode === 'perkey' && request.colors) {
        reply = await this.request({
          cmd: 'perkey',
          deviceId,
          colors: hexMapFromRgb(request.colors),
          ...(strips ? { strips } : {}),
        })
      } else if (request.mode === 'static' && request.colors) {
        const first = Object.values(request.colors)[0]
        reply = await this.request({
          cmd: 'static',
          deviceId,
          color: first ? rgbToHex(first) : '#FFFFFF',
          brightness: request.brightness ?? 100,
          ...(strips ? { strips } : {}),
        })
      } else {
        reply = await this.request({ cmd: 'off', deviceId, ...(strips ? { strips } : {}) })
      }
      return { success: reply.ok, message: reply.message || (reply.ok ? '已下发灯效' : '下发失败'), readAt: new Date().toISOString() }
    } catch (error) {
      return { success: false, message: `下发失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  /** Fire-and-forget LED frame send for music/GIF realtime output. */
  sendFrame(deviceId: string, colors: Record<number, string>): void {
    if (!this.proc) return
    this.sendLine({ cmd: 'frame', deviceId, colors })
  }

  stopStream(deviceId: string): void {
    if (!this.proc) return
    this.sendLine({ cmd: 'stream_stop', deviceId })
  }

  async streamStatus(deviceId: string): Promise<LightingStreamStatus> {
    const device = this.devices.find((item) => item.id === deviceId)
    const connection =
      device?.connection === 'usb' ? 'usb' : device?.connection === 'wireless' ? 'wireless' : 'offline'
    try {
      const reply = await this.request({ cmd: 'status', deviceId }, 5000)
      const num = (key: string) =>
        typeof reply[key] === 'number' ? (reply[key] as number) : undefined
      const rawTuning = reply.tuning as Record<string, unknown> | undefined
      const tuning =
        rawTuning && typeof rawTuning === 'object'
          ? {
              pageDelayMs: Number(rawTuning.pageDelayMs) || 0,
              paletteSize: Number(rawTuning.paletteSize) || 0,
              fullFrameMode: Boolean(rawTuning.fullFrameMode),
              brightnessPercent: Number(rawTuning.brightnessPercent) || 0,
              lastFramePages: Number(rawTuning.lastFramePages) || 0,
              lastFrameGroups: Number(rawTuning.lastFrameGroups) || 0,
              lastFrameSendMs: Number(rawTuning.lastFrameSendMs) || 0,
              isWired: Boolean(rawTuning.isWired),
            }
          : undefined
      return {
        deviceId,
        connection,
        streamActive: Boolean(reply.streamActive),
        framesSent: Number(reply.framesSent) || 0,
        framesReceived: num('framesReceived'),
        framesCoalesced: num('framesCoalesced'),
        lastStreamError: typeof reply.lastStreamError === 'string' ? reply.lastStreamError : null,
        pumpPeriodMs: num('pumpPeriodMs'),
        pumpElapsedMs: num('pumpElapsedMs'),
        tuning,
      }
    } catch {
      return {
        deviceId,
        connection,
        streamActive: false,
        framesSent: 0,
        lastStreamError: '无法读取后端流状态',
      }
    }
  }

  async musicStart(deviceId: string, config: MusicEngineConfig): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const reply = await this.request({ cmd: 'music_start', deviceId, ...config }, 10000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '音乐律动已开始' : '音乐律动启动失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        success: false,
        message: `音乐律动启动失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async musicStop(deviceId: string): Promise<ApplyResult> {
    try {
      const reply = await this.request({ cmd: 'music_stop', deviceId }, 8000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '音乐律动已停止' : '停止音乐律动失败'),
        readAt: new Date().toISOString(),
      }
    } catch (error) {
      return {
        success: false,
        message: `停止音乐律动失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async musicStatus(deviceId: string): Promise<MusicEngineStatus> {
    try {
      const reply = await this.request({ cmd: 'music_status', deviceId }, 4000)
      const rawFrame = reply.frame as Record<string, unknown> | undefined
      const frame: Record<number, string> = {}
      if (rawFrame && typeof rawFrame === 'object') {
        for (const [led, hex] of Object.entries(rawFrame)) {
          if (typeof hex === 'string') frame[Number(led)] = hex
        }
      }
      const num = (key: string) => (typeof reply[key] === 'number' ? (reply[key] as number) : 0)
      return {
        deviceId,
        engine: 'backend',
        running: Boolean(reply.running),
        patternId: typeof reply.patternId === 'string' ? reply.patternId : '',
        framesRendered: num('framesRendered'),
        frameVersion: num('frameVersion'),
        frame,
        silent: Boolean(reply.silent),
        audioActive: Boolean(reply.audioActive),
        audioLevel: num('audioLevel'),
        audioPeak: num('audioPeak'),
        audioBass: num('audioBass'),
        audioMid: num('audioMid'),
        audioError: typeof reply.audioError === 'string' ? reply.audioError : null,
        lastError: typeof reply.lastError === 'string' ? reply.lastError : null,
        renderMs: num('renderMs'),
        tickMs: num('tickMs'),
      }
    } catch (error) {
      return {
        deviceId,
        engine: 'backend',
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
        lastError: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async gifStart(
    deviceId: string,
    config: GifEngineConfig,
    data: GifEngineFramesPayload,
  ): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const reply = await this.request(
        {
          cmd: 'gif_start',
          deviceId,
          ...config,
          leds: data.leds,
          frames: data.frames,
          delays: data.delays,
        },
        20000,
      )
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? 'GIF 灯效已开始' : 'GIF 灯效启动失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        success: false,
        message: `GIF 灯效启动失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async gifUpdate(
    deviceId: string,
    config: GifEngineConfig,
    seekFrame?: number,
  ): Promise<ApplyResult> {
    try {
      const reply = await this.request(
        {
          cmd: 'gif_update',
          deviceId,
          ...config,
          ...(typeof seekFrame === 'number' ? { seekFrame } : {}),
        },
        6000,
      )
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已更新 GIF 灯效参数' : '更新 GIF 灯效参数失败'),
        readAt: new Date().toISOString(),
      }
    } catch (error) {
      return {
        success: false,
        message: `更新 GIF 灯效参数失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async gifStop(deviceId: string): Promise<ApplyResult> {
    try {
      const reply = await this.request({ cmd: 'gif_stop', deviceId }, 8000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? 'GIF 灯效已停止' : '停止 GIF 灯效失败'),
        readAt: new Date().toISOString(),
      }
    } catch (error) {
      return {
        success: false,
        message: `停止 GIF 灯效失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async gifStatus(deviceId: string): Promise<GifEngineStatus> {
    try {
      const reply = await this.request({ cmd: 'gif_status', deviceId }, 4000)
      const rawFrame = reply.frame as Record<string, unknown> | undefined
      const frame: Record<number, string> = {}
      if (rawFrame && typeof rawFrame === 'object') {
        for (const [led, hex] of Object.entries(rawFrame)) {
          if (typeof hex === 'string') frame[Number(led)] = hex
        }
      }
      const num = (key: string) => (typeof reply[key] === 'number' ? (reply[key] as number) : 0)
      return {
        deviceId,
        engine: 'backend',
        running: Boolean(reply.running),
        gifId: typeof reply.gifId === 'string' ? reply.gifId : '',
        frameIndex: num('frameIndex'),
        frameCount: num('frameCount'),
        framesRendered: num('framesRendered'),
        frameVersion: num('frameVersion'),
        frame,
        lastError: typeof reply.lastError === 'string' ? reply.lastError : null,
        tickMs: num('tickMs'),
      }
    } catch (error) {
      return {
        deviceId,
        engine: 'backend',
        running: false,
        gifId: '',
        frameIndex: 0,
        frameCount: 0,
        framesRendered: 0,
        frameVersion: 0,
        frame: {},
        lastError: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async sendScreen(deviceId: string, frames: string[], intervalMs: number): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const timeout = Math.max(30000, frames.length * 15000 + intervalMs * frames.length + 15000)
      const reply = await this.request(
        { cmd: 'screen_send', deviceId, intervalMs, frames },
        timeout,
      )
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已下发到屏幕' : '下发到屏幕失败'),
        readAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        success: false,
        message: `下发到屏幕失败：${error instanceof Error ? error.message : String(error)}`,
      }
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

  async dispose(): Promise<void> {
    this.listeners.clear()
    this.inputListeners.clear()
    this.screenProgressListeners.clear()
    const proc = this.proc
    this.proc = null
    if (proc) {
      await new Promise<void>((resolve) => {
        let settled = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const finish = (): void => {
          if (settled) return
          settled = true
          if (timer) clearTimeout(timer)
          proc.removeListener('exit', finish)
          resolve()
        }
        timer = setTimeout(finish, 2500)
        proc.once('exit', finish)
        try {
          proc.stdin.end()
        } catch {
          finish()
        }
      })
      try {
        proc.kill()
      } catch {
        // ignore
      }
    }
  }

  private snapshot(): DeviceInfo[] {
    return this.devices.map((device) => ({
      ...device,
      capabilities: [...device.capabilities],
    }))
  }

  private loadingStore: Promise<ParsedConfigStore> | null = null

  /** Loads the versioned per-device store (v2) or migrates a legacy single config once. */
  private loadConfigStore(): Promise<ParsedConfigStore> {
    if (this.configStore) return Promise.resolve(this.configStore)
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
      this.syncWinLockFromStore()
      return store
    })()
    return this.loadingStore
  }

  /** Resolves one device's config (per-device section -> legacy fallback -> defaults). */
  private async configFor(deviceId: string): Promise<DeviceConfig> {
    const store = await this.loadConfigStore()
    return resolveDeviceConfig(store, deviceId)
  }

  /**
   * Host-side Win lock is process-wide. Replay it when ANY device section says
   * enabled (or the legacy fallback does before per-device sections exist).
   */
  private syncWinLockFromStore(): void {
    const store = this.configStore
    if (!store) return
    let enabled = false
    for (const config of store.devices.values()) {
      if (config.settings?.winLock) enabled = true
    }
    if (!enabled && store.legacy?.settings?.winLock) enabled = true
    if (enabled === this.winLockEnabled) return
    this.winLockEnabled = enabled
    if (enabled) this.sendLine({ cmd: 'win_lock_set', enabled: true })
  }

  private saveQueue: Promise<void> = Promise.resolve()
  private savePending = false

  /** Coalesced atomic persist of the whole device map. */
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
}

/**
 * K75-specific migrations applied ON TOP of kit/main/config-store's
 * parseConfigStore (which already ran normalizeLoadedConfig for the shared
 * music/strips/settings/clock-frame upgrades — do not repeat those here, or
 * legacy speed values would be converted twice):
 *  - old 100-key layout -> 97-key layout: stale local assignments are cleared;
 *  - LED map corrected: old per-key colors / custom colors are cleared;
 *  - retired lighting effect IDs normalized to the current catalog.
 */
function normalizeK75Config(parsed: DeviceConfig): DeviceConfig {
  if (!parsed.lighting || typeof parsed.lighting !== 'object') return parsed
  if (!parsed.settings || typeof parsed.settings !== 'object') parsed.settings = createDefaultConfig().settings
  if (parsed.lighting.perKey && parsed.lighting.perKey.version !== PERKEY_COLOR_LAYOUT_VERSION) {
    // 灯位映射按设备 K75 修正后，旧 LED 索引的逐键颜色/自定义颜色会串位：一次性清空。
    parsed.lighting.perKey.colors = {}
    parsed.lighting.perKey.version = PERKEY_COLOR_LAYOUT_VERSION
    if (parsed.lighting.custom) parsed.lighting.custom.colors = {}
  }
  if (parsed.remap && Array.isArray(parsed.remap.profiles) && parsed.remap.layoutVersion !== REMAP_LAYOUT_VERSION) {
    // K75 布局从旧 100 键顺序迁移到 97 键顺序后，旧 keyId 已失效：清掉旧版本本机指派。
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

function stripsPayload(lighting: LightingConfig) {
  return {
    ambient: { ...DEFAULT_STRIP_LIGHTING, ...(lighting.strips?.ambient ?? {}) },
    side: { ...DEFAULT_STRIP_LIGHTING, ...(lighting.strips?.side ?? {}) },
  }
}

function stripBaseEffect(lighting: LightingConfig, powerOn: boolean) {
  const parseEffectId = (value: string, fallback: number): number => {
    const parsed = Number.parseInt(value, 10)
    return Number.isFinite(parsed) ? Math.max(0, Math.min(255, parsed)) : fallback
  }
  const quantizeBrightness = (value: number): number =>
    Math.round(Math.min(100, Math.max(0, value)) / 100 * 5) * 4
  const quantizeSpeed = (value: number): number =>
    Math.round(Math.min(100, Math.max(0, value)) / 100 * 5)
  if (!powerOn || lighting.mode === 'off') {
    return { effectId: 0, brightness: 16, speed: 2, rainbow: false }
  }
  if (lighting.mode === 'firmware') {
    return {
      effectId: parseEffectId(lighting.firmware.effectId, 1),
      brightness: quantizeBrightness(lighting.firmware.brightness),
      speed: quantizeSpeed(lighting.firmware.speed),
      rainbow: false,
    }
  }
  if (lighting.mode === 'perkey') {
    return { effectId: 21, brightness: 20, speed: 2, rainbow: false }
  }
  return {
    effectId: parseEffectId(lighting.basic.effectId, 1),
    brightness: quantizeBrightness(lighting.basic.brightness),
    speed: quantizeSpeed(lighting.basic.speed),
    rainbow: lighting.basic.rainbow,
  }
}

function configCoreKey(config: DeviceConfig): string {
  return JSON.stringify({ ...config, lighting: { ...config.lighting, strips: undefined } })
}

function hexMapFromRgb(colors: Record<number, { r: number; g: number; b: number }>): Record<number, string> {
  const out: Record<number, string> = {}
  for (const [led, rgb] of Object.entries(colors)) out[Number(led)] = rgbToHex(rgb)
  return out
}

function rgbToHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const toHex = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase()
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
