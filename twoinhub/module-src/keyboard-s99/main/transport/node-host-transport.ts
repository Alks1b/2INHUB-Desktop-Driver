import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'

import {
  normalizeSettingsConfig,
  SLEEP_UNITS,
  toDeviceSettingsPayload,
  type BindingCategory,
  type DeviceConfig,
  type KeyBinding,
  type LightingConfig,
  type SettingsConfig,
} from '@shared/config'
import { KEYBOARD_KEY_SLOTS } from '@shared/keyboard-layout'
import type { ApplyResult, DeviceInfo, GifEngineConfig, GifEngineFramesPayload, GifEngineStatus, InputCapturedEvent, KeymapApplyRequest, KeymapLayerTable, KeymapSlotRecord, LightingRequest, LightingStreamStatus, MusicEngineConfig, MusicEngineStatus } from '@shared/device'

import { createNodeHostLink } from '../../../kit/main/node-host-link'
import type { DeviceTransport, DevicesListener } from './transport'
import {
  isS99DeviceConfig,
  parseS99ConfigStore,
  resolveS99DeviceConfig,
  serializeS99ConfigStore,
  type ParsedConfigStore,
} from './s99-config-store'

interface HostReply {
  id: number
  ok: boolean
  message: string
  devices?: RawHostDevice[]
  [key: string]: unknown
}

interface RawS99StateLayer {
  layer: number
  table: string
  slots: Array<Record<string, unknown>>
}

interface RawS99State {
  info: string
  customTable: string
  version?: string
  connection?: string
  layers?: RawS99StateLayer[]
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
}

export interface NodeHostTransportOptions {
  nodeHostPath: string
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
  private readonly inputListeners = new Set<(event: InputCapturedEvent) => void>()
  private refreshingDevices = false
  private devices: DeviceInfo[] = []
  private configStore: ParsedConfigStore | null = null
  private loadingStore: Promise<ParsedConfigStore> | null = null
  private readStateCache = new Map<string, { at: number; state: RawS99State | null }>()
  private starting: Promise<void> | null = null
  private winLockEnabled = false
  private readonly transportLabel = 'node'
  private logFilePath: string | null = null
  private logDay = ''
  private logPathAnnounced = false
  private logPending: string[] = []
  private logFlushTimer: ReturnType<typeof setTimeout> | null = null
  private static readonly LOG_MAX_BYTES = 8 * 1024 * 1024

  constructor(
    private readonly storePath: string | undefined,
    private readonly options: NodeHostTransportOptions,
  ) {
  }

  /** Module-side HID log: <module data dir>/logs/s99-hid-YYYY-MM-DD.log */
  private ensureLogPath(): string | null {
    if (!this.storePath) return null
    const day = new Date().toISOString().slice(0, 10)
    if (this.logFilePath && this.logDay === day) return this.logFilePath
    try {
      const dir = join(dirname(this.storePath), 'logs')
      mkdirSync(dir, { recursive: true })
      this.logDay = day
      this.logFilePath = join(dir, `s99-hid-${day}.log`)
      if (!this.logPathAnnounced) {
        this.logPathAnnounced = true
        console.warn(`[s99] HID log file: ${this.logFilePath}`)
      }
      return this.logFilePath
    } catch {
      return null
    }
  }

  /**
   * HID streaming emits ~3 log lines per 0x12 page; batch file writes so a stream
   * never turns into hundreds of synchronous appendFileSync calls per second.
   */
  private appendLog(channel: string, message: string): void {
    const text = message.length > 4000 ? `${message.slice(0, 4000)}…` : message
    this.logPending.push(`${new Date().toISOString()} [${channel}] ${text}\n`)
    if (this.logPending.length >= 40) {
      this.flushLog()
      return
    }
    if (!this.logFlushTimer) {
      this.logFlushTimer = setTimeout(() => {
        this.logFlushTimer = null
        this.flushLog()
      }, 120)
      this.logFlushTimer.unref?.()
    }
  }

  private flushLog(): void {
    if (this.logFlushTimer) {
      clearTimeout(this.logFlushTimer)
      this.logFlushTimer = null
    }
    if (this.logPending.length === 0) return
    const lines = this.logPending
    this.logPending = []
    try {
      const file = this.ensureLogPath()
      if (!file) return
      if (existsSync(file) && statSync(file).size >= NodeHostTransport.LOG_MAX_BYTES) return
      appendFileSync(file, lines.join(''), 'utf8')
    } catch {
      // logging must never break device control
    }
  }

  private async ensureStarted(): Promise<void> {
    if (this.proc && !this.proc.killed) return
    if (this.starting) return this.starting
    const nodeHostPath = this.options.nodeHostPath
    if (!nodeHostPath) throw new Error('未配置键盘 Node HID 主机')
    this.starting = (async () => {
      const proc = createNodeHostLink(nodeHostPath) as ChildProcessWithoutNullStreams
      this.proc = proc
      this.appendLog('host', `started ${nodeHostPath}`)
      proc.on('error', (error) => {
        const message = error instanceof Error ? error.message : String(error)
        this.appendLog('host', `error: ${message}`)
        for (const p of this.pending.values()) {
          clearTimeout(p.timer)
          p.reject(error instanceof Error ? error : new Error(String(error)))
        }
        this.pending.clear()
        this.proc = null
      })
      proc.on('exit', () => {
        this.appendLog('host', 'exited')
        for (const p of this.pending.values()) {
          clearTimeout(p.timer)
          p.reject(new Error('2InHub HID host 已退出'))
        }
        this.pending.clear()
        this.proc = null
      })
      // The HID host writes human-readable diagnostics to stderr; surface them in the main log and file log.
      createInterface({ input: proc.stderr }).on('line', (line) => {
        const trimmed = line.trim()
        if (!trimmed) return
        console.warn(`[hid-host] ${trimmed}`)
        this.appendLog('host', trimmed)
      })
      const rl = createInterface({ input: proc.stdout })
      rl.on('line', (line) => {
        if (!line.trim()) return
        try {
          const message = JSON.parse(line) as HostReply & {
            event?: string
            payload?: Record<string, unknown>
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
          this.appendLog(
            'ipc',
            `<- id=${message.id} ok=${message.ok} ${typeof message.message === 'string' ? message.message : ''}`,
          )
        } catch {
          // Ignore malformed output lines.
        }
      })
      // HID 主机重启后重放当前 Win 键锁定状态（由 main 的配置/设置状态维护）。
      if (this.winLockEnabled) this.sendLine({ cmd: 's99_win_lock_set', enabled: true })
    })()
    try {
      await this.starting
    } finally {
      this.starting = null
    }
  }

  private async request(
    payload: Record<string, unknown>,
    timeoutMs = 25000,
  ): Promise<HostReply> {
    const cmd = typeof payload.cmd === 'string' ? payload.cmd : ''
    if (cmd.startsWith('s99_') && cmd !== 's99_read_state') {
      const deviceId = typeof payload.deviceId === 'string' ? payload.deviceId : undefined
      if (deviceId) this.readStateCache.delete(deviceId)
      else this.readStateCache.clear()
    }
    await this.ensureStarted()
    const proc = this.proc
    if (!proc) throw new Error('2InHub HID host 未启动')
    const id = ++this.seq
    this.appendLog('ipc', `-> id=${id} cmd=${cmd} timeout=${timeoutMs}ms`)
    return new Promise<HostReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.appendLog('ipc', `timeout id=${id} cmd=${cmd} after ${timeoutMs}ms`)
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
    if (refresh) this.readStateCache.clear()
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
      vendorId: 0x320f,
      productId: item.connection === 'wired' ? 0x5055 : 0x5088,
      connected: Boolean(item.connected),
      capabilities: ['lighting', 'perkey', 'remap', 'macro', 'settings'],
      batteryPercent: typeof item.batteryPercent === 'number' ? item.batteryPercent : null,
      charging: item.charging === true,
      firmware: item.firmware || '未知',
      connection: item.connection === 'wireless' ? 'wireless' : item.connection === 'wired' ? 'usb' : 'offline',
      ledCount: item.ledCount || 128,
      transport: this.transportLabel,
    }))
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
    // The host pushes devices_changed on hotplug and wired/wireless switches;
    // stale mode/LED state must not be merged into config for the new channel.
    this.readStateCache.clear()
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
    // 主机侧 Win 锁定独立于键盘连接：启动时先从本机配置恢复，host/Node backend 起来后自动重放。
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

  async readBattery(deviceId: string): Promise<import('@shared/device').BatteryReadResult> {
    try {
      const reply = await this.request({ cmd: 's99_read_battery', deviceId }, 8000)
      const rawPercent = reply.batteryPercent
      const percent =
        typeof rawPercent === 'number' && Number.isInteger(rawPercent) && rawPercent >= 0 && rawPercent <= 100
          ? rawPercent
          : null
      const responded = reply.responded !== false
      const success = reply.ok === true && responded && percent !== null
      const charging = success && reply.charging === true
      const rawMessage = typeof reply.message === 'string' ? reply.message.trim() : ''
      const message = success
        ? rawMessage && rawMessage !== 'ok'
          ? rawMessage
          : `当前电量 ${percent}%${charging ? '，充电中' : ''}`
        : rawMessage || (reply.ok === true && responded ? '设备已响应，但未返回有效电量' : '本次未读到有效电量')
      return {
        success,
        percent: success ? percent : null,
        charging,
        message,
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

  async readConfig(deviceId: string): Promise<DeviceConfig> {
    await delay(80)
    const store = await this.loadConfigStore()
    const existing = store.devices.get(deviceId) ?? null
    const local = clone(existing ?? (await this.configFor(deviceId)))
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return local
    const state = await this.readKeyboardState(deviceId)
    if (!state) return local
    const merged = clone(local)
    let changed = false
    try {
      changed = mergeKeyboardStateIntoConfig(merged, state)
    } catch (error) {
      this.appendLog('config', `merge read_state failed: ${error instanceof Error ? error.message : String(error)}`)
      return local
    }
    if (changed) {
      store.devices.set(deviceId, merged)
      await this.saveConfigStore()
      this.syncWinLockFromStore()
    }
    return merged
  }

  /** 连接初始化全量读回（功能信息 + 自定义灯色表 + 主层/Fn 键位），带短缓存。 */
  private async readKeyboardState(deviceId: string): Promise<RawS99State | null> {
    const cached = this.readStateCache.get(deviceId)
    if (cached && Date.now() - cached.at < 15000) return cached.state
    try {
      const reply = await this.request(
        {
          cmd: 's99_read_state',
          deviceId,
          // 设备网页/桌面驱动在 2.4G 上同样会读 cmd 8/38 两层键位；放开后首次读取会慢一点，
          // 但改键/高级键页能显示键盘真实状态而不是仅本地草稿。
          keymaps: true,
        },
        60000,
      )
      const state =
        reply.ok && typeof reply.info === 'string' && typeof reply.customTable === 'string'
          ? (reply as unknown as RawS99State)
          : null
      // Never cache a failed read: the next call should retry once the device is ready.
      if (state) this.readStateCache.set(deviceId, { at: Date.now(), state })
      else this.readStateCache.delete(deviceId)
      return state
    } catch {
      this.readStateCache.delete(deviceId)
      return null
    }
  }

  async applyConfig(deviceId: string, config: DeviceConfig): Promise<ApplyResult> {
    const started = Date.now()
    if (!isS99DeviceConfig(config)) {
      return { success: false, message: '配置内容无效，已取消写入' }
    }
    // IPC payloads are already structured clones owned by this process.
    try {
      const store = await this.loadConfigStore()
      store.devices.set(deviceId || '*', config)
      await this.saveConfigStore()
      this.syncWinLockFromStore()
    } catch (error) {
      this.appendLog('config', `save before apply failed: ${error instanceof Error ? error.message : String(error)}`)
      return { success: false, message: '本机配置保存失败，已取消写入键盘' }
    }

    // Dispatch the lighting section to the real keyboard through the node host / Node backend.
    const result = await this.dispatchLighting(
      deviceId,
      config.lighting,
      config.lighting.mode !== 'off',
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
    if (!isS99DeviceConfig(config)) return { success: false, message: '配置内容无效，已取消保存' }
    try {
      // IPC payloads are already structured clones owned by this process.
      const store = await this.loadConfigStore()
      store.devices.set(deviceId || '*', config)
      await this.saveConfigStore()
      this.syncWinLockFromStore()
      return { success: true, message: '已保存到本机', readAt: new Date().toISOString() }
    } catch (error) {
      return {
        success: false,
        message: `本机配置保存失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async applySettings(
    deviceId: string,
    settings: SettingsConfig,
    _lighting: LightingConfig,
  ): Promise<ApplyResult> {
    const started = Date.now()
    const device = this.devices.find((item) => item.id === deviceId)
    if (!device?.connected) return { success: false, message: '设备未连接，设置未写入键盘' }
    const normalized = normalizeSettingsConfig(settings)
    const payload = toDeviceSettingsPayload(normalized)
    try {
      const reply = await this.request(
        {
          cmd: 's99_settings_apply',
          deviceId,
          ...payload,
          wasdSwap: normalized.wasdSwap,
        },
        35000,
      )
      if (reply.ok) {
        // Mirror the confirmed keyboard settings into this device's config section.
        try {
          const store = await this.loadConfigStore()
          const current = resolveS99DeviceConfig(store, deviceId)
          current.settings = normalized
          await this.saveConfigStore()
          this.syncWinLockFromStore()
        } catch {
          // best effort
        }
      }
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

  async setWinLock(deviceId: string, enabled: boolean): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const reply = await this.request({ cmd: 's99_win_lock_set', deviceId, enabled }, 15000)
      if (reply.ok) {
        this.winLockEnabled = enabled
        // Persist per-device winLock flag only after the keyboard confirms the write.
        try {
          const store = await this.loadConfigStore()
          const current = resolveS99DeviceConfig(store, deviceId)
          if (current.settings && current.settings.winLock !== enabled) {
            current.settings.winLock = enabled
            await this.saveConfigStore()
          }
        } catch {
          // best effort
        }
      }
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

  async factoryReset(deviceId: string): Promise<ApplyResult> {
    try {
      const reply = await this.request({ cmd: 's99_factory_reset', deviceId }, 15000)
      return {
        success: reply.ok,
        message: reply.message || (reply.ok ? '已恢复出厂设置' : '恢复出厂设置失败'),
        readAt: new Date().toISOString(),
      }
    } catch (error) {
      return {
        success: false,
        message: `恢复出厂设置失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  async applyKeymap(deviceId: string, request: KeymapApplyRequest): Promise<ApplyResult> {
    const started = Date.now()
    try {
      const reply = await this.request(
        {
          cmd: 's99_keymap_apply',
          deviceId,
          layer: request.layer,
          bindings: request.bindings,
          macros: request.macros,
          resetKeys: request.resetKeys ?? [],
          forceMacros: request.forceMacros ?? false,
        },
        90000,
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
        cmd: 's99_keymap_read',
        deviceId,
        ...(layers && layers.length > 0 ? { layers } : {}),
      },
      60000,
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
      const reply = await this.request({ cmd: 's99_record_start', parentPid: process.pid }, 6000)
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
      const reply = await this.request({ cmd: 's99_record_stop' }, 4000)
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
      const reply = await this.request({ cmd: 's99_restore_layer', deviceId, layer }, 60000)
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
      const reply = await this.request({ cmd: 's99_restore_keymaps', deviceId }, 120000)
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
  ): Promise<ApplyResult> {
    const started = Date.now()
    try {
      let reply: HostReply
      if (!powerOn || lighting.mode === 'off') {
        reply = await this.request({ cmd: 's99_off', deviceId })
      } else if (lighting.mode === 'basic') {
        reply = await this.request({
          cmd: 's99_effect',
          deviceId,
          effectId: lighting.basic.effectId,
          brightness: lighting.basic.brightness,
          speed: lighting.basic.speed,
          rainbow: lighting.basic.rainbow,
          direction: !!lighting.basic.direction,
          color: lighting.basic.color,
        })
      } else if (lighting.mode === 'firmware') {
        reply = await this.request({
          cmd: 's99_effect',
          deviceId,
          effectId: lighting.firmware.effectId,
          brightness: lighting.firmware.brightness,
          speed: lighting.firmware.speed,
          rainbow: false,
          direction: !!lighting.firmware.direction,
          color: '#FFFFFF',
        })
      } else if (lighting.mode === 'perkey') {
        reply = await this.request({
          cmd: 's99_perkey',
          deviceId,
          colors: lighting.perKey.colors,
          brightness: 100,
          speed: 50,
        })
      } else {
        // music / gif are driven by realtime frame streaming, not a static apply.
        return {
          success: true,
          message: '已保存（实时灯效由右侧实时输出开关控制）',
          readAt: new Date().toISOString(),
          durationMs: Date.now() - started,
        }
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
      let reply: HostReply
      // The shared LightingRequest type is static/perkey/off only; tolerate extended callers
      // carrying mode 'effect' (+ effectId/rainbow/direction/speed) without changing existing semantics.
      const extended = request as unknown as Record<string, unknown>
      const mode = typeof extended.mode === 'string' ? extended.mode : ''
      if (mode === 'off') {
        reply = await this.request({ cmd: 's99_off', deviceId })
      } else if (mode === 'effect') {
        const first = request.colors ? Object.values(request.colors)[0] : undefined
        reply = await this.request({
          cmd: 's99_effect',
          deviceId,
          effectId: typeof extended.effectId === 'string' ? extended.effectId : '6',
          brightness: request.brightness ?? 100,
          speed: request.speed ?? 50,
          rainbow: extended.rainbow === true,
          direction: extended.direction === true,
          color: first ? rgbToHex(first) : '#FFFFFF',
        })
      } else if (mode === 'perkey' && request.colors) {
        reply = await this.request({
          cmd: 's99_perkey',
          deviceId,
          colors: hexMapFromRgb(request.colors),
          ...(request.brightness !== undefined ? { brightness: request.brightness } : {}),
        })
      } else if (mode === 'static' && request.colors) {
        const first = Object.values(request.colors)[0]
        reply = await this.request({
          cmd: 's99_static',
          deviceId,
          color: first ? rgbToHex(first) : '#FFFFFF',
          brightness: request.brightness ?? 100,
        })
      } else {
        reply = await this.request({ cmd: 's99_off', deviceId })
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
    this.sendLine({ cmd: 's99_stream_stop', deviceId })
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
      const reply = await this.request({ cmd: 's99_music_start', deviceId, ...config }, 10000)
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
      const reply = await this.request({ cmd: 's99_music_stop', deviceId }, 8000)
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
      const reply = await this.request({ cmd: 's99_music_status', deviceId }, 4000)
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
          cmd: 's99_gif_start',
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
          cmd: 's99_gif_update',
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
      const reply = await this.request({ cmd: 's99_gif_stop', deviceId }, 8000)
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
      const reply = await this.request({ cmd: 's99_gif_status', deviceId }, 4000)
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

  onChange(listener: DevicesListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async dispose(): Promise<void> {
    this.listeners.clear()
    this.inputListeners.clear()
    this.readStateCache.clear()
    this.flushLog()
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
    this.flushLog()
  }

  private snapshot(): DeviceInfo[] {
    return this.devices.map((device) => ({
      ...device,
      capabilities: [...device.capabilities],
    }))
  }

  /** Loads the versioned S99 store (or migrates a legacy single config) once. */
  private loadConfigStore(): Promise<ParsedConfigStore> {
    if (this.configStore) return Promise.resolve(this.configStore)
    if (this.loadingStore) return this.loadingStore
    this.loadingStore = (async () => {
      let store: ParsedConfigStore = { devices: new Map(), legacy: null }
      if (this.storePath) {
        try {
          const raw = await readFile(this.storePath, 'utf8')
          store = parseS99ConfigStore(JSON.parse(raw) as unknown)
        } catch {
          // First run or unreadable file: fall back to factory defaults.
        }
      }
      this.configStore = store
      this.syncWinLockFromStore()
      return store
    })()
    return this.loadingStore
  }

  /** Resolves one device's config (per-device section -> legacy copy -> defaults). */
  private async configFor(deviceId: string): Promise<DeviceConfig> {
    const store = await this.loadConfigStore()
    return resolveS99DeviceConfig(store, deviceId)
  }

  /**
   * Host-side Win lock is process-wide (it intercepts Win keys while the driver runs).
   * Replay when any device section says enabled, or the legacy fallback says so.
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
    if (enabled) this.sendLine({ cmd: 's99_win_lock_set', enabled: true })
  }

  private saveQueue: Promise<void> = Promise.resolve()
  private savePending = false

  /** Coalesced persist of the whole per-device map (atomic temp-file swap). */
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
            const payload = serializeS99ConfigStore(store)
            // Temp-file swap so a slow/partial save never leaves a half-written device-config.json.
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

const S99_BASIC_RAW_MODES = new Set([1, 2, 3, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16])
const S99_FIRMWARE_RAW_MODES = new Set([4, 11, 12, 17, 18])
const S99_BINDING_CATEGORIES: BindingCategory[] = [
  'keyboard',
  'mouse',
  'media',
  'macro',
  'command',
  'combo',
]

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) return new Uint8Array(0)
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function byteHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0').toUpperCase()
}

const KEY_ID_BY_LED = new Map<number, string>(
  KEYBOARD_KEY_SLOTS.map((slot, index) => [slot[5], `k${index}`]),
)

function parseSlotRawValue(code: unknown): [number, number, number] | undefined {
  if (typeof code !== 'string') return undefined
  const match = /^0x([0-9a-fA-F]{6})$/.exec(code.trim())
  if (!match) return undefined
  const value = Number.parseInt(match[1], 16)
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]
}

/**
 * 把键盘读回状态合并进本地配置：
 * - 灯光（功能信息 5 + 自定义灯色表 10）与键盘设置每次都以键盘实际值为准；
 * - 键位（主层 8 / Fn 层 38）仅在本地对应层没有任何草稿覆盖时回填，避免丢失尚未写入键盘的本地编辑。
 */
function mergeKeyboardStateIntoConfig(config: DeviceConfig, state: RawS99State): boolean {
  let changed = false
  const info = hexToBytes(state.info)
  if (info.length < 48) return false
  const table = hexToBytes(state.customTable)
  const rawMode = info[1]
  const lightSwitchOff = info[28] !== 0
  const brightness = Math.max(0, Math.min(100, Math.round(Math.min(4, info[2])) * 25))
  const speed = Math.max(0, Math.min(100, (4 - Math.max(0, Math.min(4, info[3]))) * 25))
  const rainbow = info[5] !== 0
  const direction = info[4] !== 0
  const color = `#${byteHex(info[6])}${byteHex(info[7])}${byteHex(info[8])}`

  if (lightSwitchOff || rawMode === 20 || rawMode === 0) {
    if (config.lighting.mode !== 'off') {
      config.lighting.mode = 'off'
      changed = true
    }
  } else if (rawMode === 19) {
    const colors: Record<number, string> = {}
    for (let led = 0; led < 128 && led * 3 + 2 < table.length; led++) {
      const r = table[led * 3]
      const g = table[led * 3 + 1]
      const b = table[led * 3 + 2]
      if (r !== 0 || g !== 0 || b !== 0) colors[led] = `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`
    }
    if (
      config.lighting.mode !== 'perkey' ||
      JSON.stringify(config.lighting.perKey.colors) !== JSON.stringify(colors)
    ) {
      config.lighting.mode = 'perkey'
      config.lighting.perKey.colors = colors
      changed = true
    }
    if (!config.lighting.perKey.brush) {
      config.lighting.perKey.brush = color
      changed = true
    }
  } else if (S99_BASIC_RAW_MODES.has(rawMode)) {
    const next = {
      ...config.lighting.basic,
      effectId: String(rawMode),
      brightness,
      speed,
      direction,
      ...(rawMode === 6 ? { color, rainbow } : {}),
    }
    if (JSON.stringify(next) !== JSON.stringify(config.lighting.basic)) {
      config.lighting.basic = next
      changed = true
    }
    if (config.lighting.mode !== 'basic') {
      config.lighting.mode = 'basic'
      changed = true
    }
  } else if (S99_FIRMWARE_RAW_MODES.has(rawMode)) {
    const next = {
      ...config.lighting.firmware,
      effectId: String(rawMode),
      brightness,
      speed,
      direction,
    }
    if (JSON.stringify(next) !== JSON.stringify(config.lighting.firmware)) {
      config.lighting.firmware = next
      changed = true
    }
    if (config.lighting.mode !== 'firmware') {
      config.lighting.mode = 'firmware'
      changed = true
    }
  }

  const sleepRaw = info[13] | (info[14] << 8)
  const sleepNever = info[13] === 0xff && info[14] === 0xff
  const sleepEnabled = !sleepNever && sleepRaw > 0
  let sleepUnits = config.settings.sleep.units
  if (sleepEnabled) {
    const units = Math.max(1, Math.round(sleepRaw / 30))
    sleepUnits = SLEEP_UNITS.reduce(
      (best, candidate) => (Math.abs(candidate - units) < Math.abs(best - units) ? candidate : best),
      SLEEP_UNITS[0],
    )
  }
  const settings = normalizeSettingsConfig({
    ...config.settings,
    sleep: { enabled: sleepEnabled, units: sleepUnits },
    sixKeyRollover: info[20] === 0,
    smartSpeed: info[33] !== 0,
    pollingRate: Math.max(0, Math.min(3, info[22])),
    macMode: info[27] !== 0,
    wasdSwap: info[19] !== 0,
    winLock: info[21] !== 0,
  })
  if (JSON.stringify(settings) !== JSON.stringify(config.settings)) {
    config.settings = settings
    changed = true
  }

  // 键位：只回填本地为空的层，避免覆盖本地草稿。
  if (Array.isArray(state.layers) && state.layers.length > 0) {
    const profile =
      config.remap.profiles.find((item) => item.id === config.remap.activeProfileId) ??
      config.remap.profiles[0]
    if (profile) {
      for (const layerRead of state.layers) {
        const layerId = layerRead.layer === 0 ? 'default' : layerRead.layer === 1 ? 'fn1' : null
        if (!layerId) continue
        const existing = profile.layers[layerId] ?? {}
        if (Object.keys(existing).length > 0) continue
        const nextLayer: Record<string, KeyBinding> = {}
        for (const slot of layerRead.slots) {
          if (!slot || typeof slot !== 'object') continue
          const slotNumber = typeof slot.slot === 'number' ? slot.slot : -1
          const keyId = KEY_ID_BY_LED.get(slotNumber)
          if (!keyId) continue
          const categoryRaw = typeof slot.category === 'string' ? slot.category : 'keyboard'
          const category = S99_BINDING_CATEGORIES.includes(categoryRaw as BindingCategory)
            ? (categoryRaw as BindingCategory)
            : 'keyboard'
          const targetRaw = typeof slot.target === 'string' ? slot.target : ''
          const labelRaw = typeof slot.label === 'string' ? slot.label : targetRaw
          const target = targetRaw || labelRaw
          if (!target) continue
          if (
            category === 'keyboard' &&
            typeof slot.keyLabel === 'string' &&
            slot.keyLabel.trim().toLowerCase() === target.trim().toLowerCase()
          ) {
            continue
          }
          const binding: KeyBinding = { category, target, label: labelRaw || target }
          const value = parseSlotRawValue(slot.code)
          if (value) binding.value = value
          if (category === 'macro') {
            const playMode =
              slot.playMode === 2 || slot.playMode === 4 ? slot.playMode : 1
            const count = Math.max(1, Math.min(255, Math.round(Number(slot.count ?? 1) || 1)))
            binding.macroTrigger = { playMode, count }
          }
          nextLayer[keyId] = binding
        }
        profile.layers[layerId] = nextLayer
        changed = true
      }
    }
  }
  return changed
}
