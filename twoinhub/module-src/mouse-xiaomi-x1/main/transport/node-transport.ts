import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { createNodeHostLink } from '../../../kit/main/node-host-link'
import type { DeviceInfo } from '@shared/device'
import { HOST_EVENT_BACKGROUND_ERROR } from '@shared/notifications'
import {
  MOUSE_CAPABILITIES,
  MOUSE_DISPLAY_NAME,
  MOUSE_MODEL,
  MOUSE_VENDOR_ID,
  MOUSE_WIRELESS_PID,
  MOUSE_WIRED_PID,
} from '../../shared/module'
import type { ButtonBinding, MouseConfigPatch, MouseParams } from '../../shared/config'
import type { DeviceMacroTable, MacroSyncResult, MouseMacro } from '../../shared/macros'
import type { MacroRemoveUsageResult, MouseTransport } from './mouse-transport'

interface HostLinkChild {
  stdin: { write(chunk: unknown): boolean; end(): void }
  stdout: NodeJS.ReadableStream
  stderr: NodeJS.ReadableStream
  on(event: string, listener: (...args: unknown[]) => void): unknown
  kill(): boolean
  killed?: boolean
}

interface HostReply {
  ok?: boolean
  message?: string
  [key: string]: unknown
}

function resolveHostPath(moduleDir: string): string {
  const hostPath = join(resolve(moduleDir), 'backend', 'hid-host.cjs')
  let ok = false
  try {
    ok = statSync(hostPath).isFile()
  } catch {
    ok = false
  }
  if (!ok) throw new Error(`小米鼠标 X1 HID 宿主不存在：${hostPath}（请先构建模块后端）`)
  return hostPath
}

function normalizeConnection(raw: unknown): DeviceInfo['connection'] {
  if (raw === 'usb' || raw === 'wired') return 'usb'
  if (raw === 'wireless') return 'wireless'
  return 'offline'
}

export function mapRawDevices(raw: unknown): DeviceInfo[] {
  if (!Array.isArray(raw)) return []
  return raw.map((item, index) => {
    const r = (item ?? {}) as Record<string, unknown>
    const productId =
      typeof r.productId === 'number'
        ? r.productId
        : r.connection === 'wireless'
          ? MOUSE_WIRELESS_PID
          : MOUSE_WIRED_PID
    return {
      id: typeof r.id === 'string' && r.id ? r.id : `xiaomi-x1:${index}`,
      name: typeof r.name === 'string' && r.name ? r.name : MOUSE_DISPLAY_NAME,
      model: typeof r.model === 'string' && r.model ? r.model : MOUSE_MODEL,
      kind: 'mouse',
      vendorId: typeof r.vendorId === 'number' ? r.vendorId : MOUSE_VENDOR_ID,
      productId,
      connected: r.connected !== false,
      capabilities: MOUSE_CAPABILITIES,
      batteryPercent: typeof r.batteryPercent === 'number' ? r.batteryPercent : null,
      charging: r.charging === true,
      firmware: typeof r.firmware === 'string' && r.firmware ? r.firmware : '未知',
      connection: normalizeConnection(r.connection),
      ledCount: 1,
      transport: 'node',
    }
  })
}

/**
 * JSON-lines bridge to `backend/hid-host.cjs` running in an Electron `utilityProcess`
 * (same pattern as keyboard NodeHostTransport, mapped for kind:'mouse' devices).
 */
export class NodeMouseTransport implements MouseTransport {
  private link: HostLinkChild | null = null
  private seq = 0
  private devices: DeviceInfo[] = []
  private readonly pending = new Map<
    number,
    { resolve: (r: HostReply) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >()
  private listeners = new Set<(devices: DeviceInfo[]) => void>()
  private eventListeners = new Set<(event: string, payload: Record<string, unknown>) => void>()
  private disposed = false
  private refreshing: Promise<DeviceInfo[]> | null = null
  private lastLinkWarning: string | null = null
  private lastLatencyMs: number | null = null

  private updateMeta(reply: HostReply): void {
    if ('linkWarning' in reply) {
      this.lastLinkWarning = typeof reply.linkWarning === 'string' && reply.linkWarning ? reply.linkWarning : null
    }
    if (typeof reply.latencyMs === 'number' && Number.isFinite(reply.latencyMs)) {
      this.lastLatencyMs = reply.latencyMs
    }
  }

  linkMeta(): { linkWarning: string | null; latencyMs: number | null } {
    return { linkWarning: this.lastLinkWarning, latencyMs: this.lastLatencyMs }
  }

  constructor(private readonly moduleDir: string) {}

  async start(): Promise<void> {
    await this.refreshDevices()
  }

  private ensureLink(): HostLinkChild {
    if (this.disposed) throw new Error('鼠标模块传输层已释放')
    if (this.link && !this.link.killed) return this.link
    const child = createNodeHostLink(resolveHostPath(this.moduleDir)) as HostLinkChild
    this.link = child

    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string | Buffer) => {
      buffer += chunk.toString()
      let idx = buffer.indexOf('\n')
      while (idx >= 0) {
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        idx = buffer.indexOf('\n')
        if (line) this.handleLine(line)
      }
    })

    child.on('exit', (...args: unknown[]) => {
      const code = typeof args[0] === 'number' ? args[0] : null
      if (this.link === child) this.link = null
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer)
        entry.reject(new Error(`小米鼠标 X1 HID 宿主进程已退出 (code=${code ?? 'unknown'})`))
        this.pending.delete(id)
      }
      if (this.devices.some((d) => d.connected)) {
        this.devices = this.devices.map((d) => ({ ...d, connected: false, connection: 'offline' }))
        this.notifyDevices()
      }
      if (!this.disposed) {
        this.notifyEvent(HOST_EVENT_BACKGROUND_ERROR, {
          title: '鼠标后台服务异常',
          message: '鼠标 HID 服务已退出，操作时会自动重新连接',
          detail: `退出码 ${code ?? '未知'}`,
        })
      }
    })
    child.on('error', (...args: unknown[]) => {
      if (this.disposed) return
      const error = args[0]
      const detail = error instanceof Error ? error.message : String(error)
      this.notifyEvent(HOST_EVENT_BACKGROUND_ERROR, {
        title: '鼠标后台服务异常',
        message: '鼠标 HID 服务发生错误',
        detail,
      })
    })
    return child
  }

  private handleLine(line: string): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== 'object') return
    const msg = parsed as { id?: number; ok?: boolean; event?: string; payload?: Record<string, unknown>; message?: string }
    if (typeof msg.id === 'number') {
      const entry = this.pending.get(msg.id)
      if (entry) {
        this.pending.delete(msg.id)
        clearTimeout(entry.timer)
        entry.resolve(msg as unknown as HostReply)
      }
      return
    }
    if (msg.event === 'devices_changed' && msg.payload) {
      const incoming = mapRawDevices(msg.payload.devices)
      if (incoming.length) {
        this.devices = incoming
        this.notifyDevices()
      }
      return
    }
    if (typeof msg.event === 'string' && msg.payload && typeof msg.payload === 'object') {
      this.notifyEvent(msg.event, msg.payload)
    }
  }

  private notifyEvent(event: string, payload: Record<string, unknown>): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event, payload)
      } catch {
        // Listener failures must never break the host link parser.
      }
    }
  }

  private notifyDevices(): void {
    const snapshot = this.snapshot()
    for (const l of this.listeners) l(snapshot)
  }

  private snapshot(): DeviceInfo[] {
    return this.devices.map((d) => ({ ...d, capabilities: [...d.capabilities] }))
  }

  private request(cmd: Record<string, unknown>, timeoutMs = 20000): Promise<HostReply> {
    const child = this.ensureLink()
    const id = ++this.seq
    const line = JSON.stringify({ ...cmd, id }) + '\n'
    return new Promise<HostReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`小米鼠标 X1 命令超时：${String(cmd.cmd)}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        child.stdin.write(line)
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  async listDevices(): Promise<DeviceInfo[]> {
    return this.snapshot()
  }

  async refreshDevices(): Promise<DeviceInfo[]> {
    if (this.refreshing) return this.refreshing
    this.refreshing = this.request({ cmd: 'refresh' }, 25000)
      .then((reply) => {
        this.updateMeta(reply)
        const mapped = mapRawDevices(reply.devices)
        if (mapped.length) this.devices = mapped
        return this.snapshot()
      })
      .finally(() => {
        this.refreshing = null
      })
    return this.refreshing
  }

  async readBattery(_deviceId: string): Promise<{ batteryPercent: number | null; charging: boolean }> {
    const reply = await this.request({ cmd: 'battery_read' })
    this.updateMeta(reply)
    if (!reply.ok) throw new Error(reply.message || '读取电量失败')
    if (Array.isArray(reply.devices)) {
      const mapped = mapRawDevices(reply.devices)
      if (mapped.length) this.devices = mapped
    }
    return {
      batteryPercent: typeof reply.batteryPercent === 'number' ? reply.batteryPercent : null,
      charging: reply.charging === true,
    }
  }

  async readParams(_deviceId: string, stageColors: string[]): Promise<MouseParams> {
    const reply = await this.request({ cmd: 'params_read', stageColors }, 30000)
    this.updateMeta(reply)
    if (!reply.ok || !reply.config) throw new Error(reply.message || '读取鼠标参数失败')
    if (Array.isArray(reply.devices)) {
      const mapped = mapRawDevices(reply.devices)
      if (mapped.length) this.devices = mapped
    }
    return reply.config as MouseParams
  }

  async readProfileState(_deviceId: string): Promise<{ profileId: number; profileIds: number[] }> {
    const reply = await this.request({ cmd: 'profile_state' }, 15000)
    this.updateMeta(reply)
    if (!reply.ok) throw new Error(reply.message || '读取板载配置档失败')
    return {
      profileId: typeof reply.profileId === 'number' ? reply.profileId : 1,
      profileIds: Array.isArray(reply.profileIds)
        ? reply.profileIds.filter((id) => typeof id === 'number' && id > 0)
        : [1],
    }
  }

  async createProfileSlot(
    _deviceId: string,
    profileId: number,
    name: string,
  ): Promise<{ profileIds: number[] }> {
    const reply = await this.request({ cmd: 'profile_slot_create', profileId, name }, 15000)
    this.updateMeta(reply)
    if (!reply.ok) throw new Error(reply.message || '新建板载配置档失败')
    return {
      profileIds: Array.isArray(reply.profileIds)
        ? reply.profileIds.filter((id) => typeof id === 'number' && id > 0)
        : [],
    }
  }

  async deleteProfileSlot(_deviceId: string, profileId: number): Promise<{ profileIds: number[] }> {
    const reply = await this.request({ cmd: 'profile_slot_delete', profileId }, 15000)
    this.updateMeta(reply)
    if (!reply.ok) throw new Error(reply.message || '删除板载配置档失败')
    return {
      profileIds: Array.isArray(reply.profileIds)
        ? reply.profileIds.filter((id) => typeof id === 'number' && id > 0)
        : [],
    }
  }

  async applyParams(_deviceId: string, patch: MouseConfigPatch, stageColors: string[]): Promise<MouseParams> {
    const reply = await this.request({ cmd: 'params_apply', patch, stageColors }, 45000)
    this.updateMeta(reply)
    if (!reply.ok || !reply.config) throw new Error(reply.message || '写入鼠标参数失败')
    if (Array.isArray(reply.devices)) {
      const mapped = mapRawDevices(reply.devices)
      if (mapped.length) {
        this.devices = mapped
        this.notifyDevices()
      }
    }
    return reply.config as MouseParams
  }

  async resetButtons(_deviceId: string, _profileId: number, stageColors: string[]): Promise<MouseParams> {
    // Factory reset: delete every onboard slot except the first, switch to it, then device reset (02:05).
    const reply = await this.request({ cmd: 'profile_factory_reset', stageColors }, 45000)
    this.updateMeta(reply)
    if (!reply.ok || !reply.config) throw new Error(reply.message || '恢复默认按键失败')
    return reply.config as MouseParams
  }

  async resetProfile(_deviceId: string, profileId: number, stageColors: string[]): Promise<MouseParams> {
    // Device profile reset (02:05): restores only that onboard slot's factory defaults, keeps its name.
    const reply = await this.request({ cmd: 'profile_reset', profileId, stageColors }, 30000)
    this.updateMeta(reply)
    if (!reply.ok || !reply.config) throw new Error(reply.message || '重置当前配置失败')
    return reply.config as MouseParams
  }

  async readMacros(_deviceId: string): Promise<DeviceMacroTable> {
    const reply = await this.request({ cmd: 'macros_read' }, 120000)
    this.updateMeta(reply)
    if (!reply.ok || !reply.table) throw new Error(reply.message || '读取鼠标宏表失败')
    return reply.table as DeviceMacroTable
  }

  async readAllButtons(_deviceId: string): Promise<Record<number, ButtonBinding[]>> {
    const reply = await this.request({ cmd: 'buttons_all_read' }, 30000)
    this.updateMeta(reply)
    if (!reply.ok || !reply.buttons || typeof reply.buttons !== 'object') {
      throw new Error(reply.message || '读取板载按键失败')
    }
    return reply.buttons as Record<number, ButtonBinding[]>
  }

  async syncMacros(_deviceId: string, macros: MouseMacro[]): Promise<MacroSyncResult> {
    const reply = await this.request({ cmd: 'macros_sync', macros }, 120000)
    this.updateMeta(reply)
    if (!reply.ok) throw new Error(reply.message || '同步设备宏表失败')
    const r = reply as unknown as MacroSyncResult & HostReply
    return {
      ok: true,
      synced: Array.isArray(r.synced) ? r.synced : [],
      unchanged: Array.isArray(r.unchanged) ? r.unchanged : [],
      skipped: Array.isArray(r.skipped) ? r.skipped : [],
      updatedButtonCount: typeof r.updatedButtonCount === 'number' ? r.updatedButtonCount : 0,
    }
  }

  async removeMacroBindings(_deviceId: string, macroIdNum: number): Promise<MacroRemoveUsageResult> {
    const reply = await this.request({ cmd: 'macros_remove', macroIdNum }, 60000)
    this.updateMeta(reply)
    if (!reply.ok || !reply.result || typeof reply.result !== 'object') {
      throw new Error(reply.message || '清理宏按键绑定失败')
    }
    return reply.result as MacroRemoveUsageResult
  }

  onDevicesChanged(listener: (devices: DeviceInfo[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  onEvent(listener: (event: string, payload: Record<string, unknown>) => void): () => void {
    this.eventListeners.add(listener)
    return () => {
      this.eventListeners.delete(listener)
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    for (const entry of this.pending.values()) clearTimeout(entry.timer)
    this.pending.clear()
    const link = this.link
    this.link = null
    if (link) {
      try {
        link.stdin.end()
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          link.kill()
        } catch {
          // ignore
        }
      }, 800).unref?.()
    }
  }
}
