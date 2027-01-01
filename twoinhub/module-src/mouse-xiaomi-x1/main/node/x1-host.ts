import { enumerateHidInterfaces, type HidInterfaceInfo } from '../../../kit/node/hid-native'
import { loadKoffi } from '../../../kit/node/node-module'
import { HOST_EVENT_BACKGROUND_ERROR, HOST_EVENT_DPI_CHANGED } from '@shared/notifications'
import {
  MOUSE_CAPABILITIES,
  MOUSE_DISPLAY_NAME,
  MOUSE_MODEL,
  MOUSE_VENDOR_ID,
  MOUSE_WIRELESS_PID,
  MOUSE_WIRED_PID,
} from '../../shared/module'
import { DEFAULT_STAGE_COLORS } from '../../shared/config'
import type { ButtonBinding, MouseConfigPatch, MouseParams } from '../../shared/config'
import type { MouseMacro } from '../../shared/macros'
import { X1Device, type X1DeviceStatus, type X1FeatureLink } from './x1-device'
import { X1DpiChangeWatcher } from './dpi-change-watcher'

const GENERIC_READ = 0x80000000
const GENERIC_WRITE = 0x40000000
const FILE_SHARE_READ = 0x00000001
const FILE_SHARE_WRITE = 0x00000002
const OPEN_EXISTING = 3
const X1_LOGICAL_DEVICE_ID = 'xiaomi-x1:primary'

interface KoffiPointerModule {
  func(signature: string): (...args: unknown[]) => unknown
}

interface KoffiAsyncFunc {
  async: (...args: unknown[]) => void
}

function callKoffiAsync(fn: KoffiAsyncFunc, ...args: unknown[]): Promise<unknown> {
  return new Promise((resolve, reject) => {
    fn.async(...args, (error: unknown, result: unknown) => {
      if (error) reject(error instanceof Error ? error : new Error(String(error)))
      else resolve(result)
    })
  })
}

/**
 * Single-handle feature transport (matches device DLL single-handle open).
 * Feature calls run on koffi worker threads so a stalled firmware call cannot
 * block the utilityProcess event loop or the 5s / 1.5s polling timers.
 */
class Win32FeatureLink implements X1FeatureLink {
  private handle: unknown = null
  private closed = false
  private releaseRequested = false
  private pendingOps = 0
  private readonly setFeatureFn: KoffiAsyncFunc
  private readonly getFeatureFn: KoffiAsyncFunc

  constructor(path: string, private readonly label: string) {
    const koffi = loadKoffi()
    const kernel = koffi.load('kernel32.dll') as unknown as KoffiPointerModule
    const hid = koffi.load('hid.dll') as unknown as KoffiPointerModule
    const createFileW = kernel.func(
      'void * __stdcall CreateFileW(str16 lpFileName, uint32 dwDesiredAccess, uint32 dwShareMode, void *lpSecurityAttributes, uint32 dwCreationDisposition, uint32 dwFlagsAndAttributes, void *hTemplateFile)',
    )
    this.setFeatureFn = hid.func('bool __stdcall HidD_SetFeature(void *hDevice, const uint8 *lpReportBuffer, uint32 dwBufferLength)') as unknown as KoffiAsyncFunc
    this.getFeatureFn = hid.func('bool __stdcall HidD_GetFeature(void *hDevice, uint8 *lpReportBuffer, uint32 dwBufferLength)') as unknown as KoffiAsyncFunc
    const fullPath = path.startsWith('\\\\?\\') ? path : `\\\\?\\${path.replace(/^\\+\?\?/, '')}`
    this.handle = createFileW(
      fullPath,
      GENERIC_READ | GENERIC_WRITE,
      FILE_SHARE_READ | FILE_SHARE_WRITE,
      null,
      OPEN_EXISTING,
      0,
      null,
    )
    const koffiMod = koffi as unknown as { address(ptr: unknown): bigint | number }
    const addr = BigInt(koffiMod.address(this.handle))
    if (addr === 0n || addr === 0xffffffffffffffffn) {
      this.handle = null
      throw new Error(`无法打开小米鼠标 X1 控制接口：${label}`)
    }
    // Keep CloseHandle reference on instance via closure for clean release.
    this.closeHandleFn = kernel.func('bool __stdcall CloseHandle(void *hObject)')
  }

  private readonly closeHandleFn: (...args: unknown[]) => unknown

  async setFeature(report: Uint8Array): Promise<void> {
    if (this.closed || !this.handle) throw new Error('HID 控制句柄已关闭')
    const buffer = Buffer.from(report)
    this.pendingOps += 1
    try {
      const ok = await callKoffiAsync(this.setFeatureFn, this.handle, buffer, buffer.length)
      if (!ok) throw new Error(`HID SetFeature 写入失败：${this.label}`)
    } finally {
      this.pendingOps -= 1
      this.releaseIfIdle()
    }
  }

  async getFeature(reportId: number, length: number): Promise<Uint8Array> {
    if (this.closed || !this.handle) throw new Error('HID 控制句柄已关闭')
    const buffer = Buffer.alloc(Math.max(length, 65))
    buffer[0] = reportId
    this.pendingOps += 1
    try {
      const ok = await callKoffiAsync(this.getFeatureFn, this.handle, buffer, buffer.length)
      if (!ok) throw new Error(`HID GetFeature 读取失败：${this.label}`)
      return new Uint8Array(buffer)
    } finally {
      this.pendingOps -= 1
      this.releaseIfIdle()
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.releaseRequested = true
    this.releaseIfIdle()
  }

  private releaseIfIdle(): void {
    if (!this.releaseRequested || this.pendingOps > 0) return
    this.releaseRequested = false
    if (this.handle) {
      try {
        this.closeHandleFn(this.handle)
      } catch {
        // best-effort close
      }
      this.handle = null
    }
  }
}

function isControlInterface(info: HidInterfaceInfo): boolean {
  if (info.vendorId !== MOUSE_VENDOR_ID) return false
  if (info.productId !== MOUSE_WIRED_PID && info.productId !== MOUSE_WIRELESS_PID) return false
  if (info.featureReportLength !== 65) return false
  return info.path.toLowerCase().includes('mi_02')
}

function pickPreferredControl(infos: HidInterfaceInfo[]): HidInterfaceInfo | null {
  const controls = infos.filter(isControlInterface)
  return controls.find((i) => i.productId === MOUSE_WIRED_PID) ?? controls[0] ?? null
}

interface RawHostDevice {
  id: string
  name: string
  model: string
  kind: 'mouse'
  vendorId: number
  productId: number
  connected: boolean
  capabilities: string[]
  batteryPercent: number | null
  charging: boolean
  firmware: string
  connection: 'usb' | 'wireless' | 'offline'
  ledCount: number
  linkState: string
}

/**
 * Runs inside `hid-host.cjs` utilityProcess. Owns the active X1 link, hot-plug fallback
 * (wired USB 0x50A6 <-> 2.4G dongle 0x50A5) and slow status polling.
 */
export class X1Host {
  private device: X1Device | null = null
  private activeInfo: HidInterfaceInfo | null = null
  private status: X1DeviceStatus | null = null
  private lastParams: MouseParams | null = null
  private lastStageColors: string[] = [...DEFAULT_STAGE_COLORS]
  private poller: ReturnType<typeof setInterval> | null = null
  private tickRunning = false
  private linkWarning: string | null = null
  private dpiPollTimer: ReturnType<typeof setInterval> | null = null
  private dpiPollRunning = false
  private activeCommands = 0
  private lastBackgroundError = ''
  private lastBackgroundErrorAt = 0
  private readonly dpiWatcher = new X1DpiChangeWatcher(
    {
      readActiveDpiStageId: () => {
        const device = this.device
        if (!device || device.closed) return Promise.reject(new Error('鼠标未连接'))
        return device.readActiveDpiStageId()
      },
      readActiveDpiSnapshot: () => {
        const device = this.device
        if (!device || device.closed) return Promise.reject(new Error('鼠标未连接'))
        return device.readActiveDpiSnapshot()
      },
    },
    (snapshot) => {
      this.emitEvent(HOST_EVENT_DPI_CHANGED, {
        deviceId: X1_LOGICAL_DEVICE_ID,
        deviceName: MOUSE_DISPLAY_NAME,
        ...snapshot,
      })
    },
  )

  constructor(
    private readonly emitEvent: (event: string, payload: Record<string, unknown>) => void,
    private readonly log: (msg: string) => void = (m) => console.log(`[x1-host] ${m}`),
  ) {}

  async start(): Promise<void> {
    await this.reconcileLinks()
    this.poller = setInterval(() => {
      if (this.tickRunning) return
      this.tickRunning = true
      void this.tick()
        .catch((error) => {
          const message = error instanceof Error ? error.message : String(error)
          this.log(`tick error: ${message}`)
          this.reportBackgroundError('鼠标后台状态轮询失败', message)
        })
        .finally(() => {
          this.tickRunning = false
        })
    }, 5000)
    this.poller.unref?.()
    // The control interface has no input reports (feature-only, inputReportLength 0), so the
    // hardware DPI button can only be observed by polling the active stage. 1.5s keeps feedback
    // timely; the watcher backs off to 3s while the 2.4G link sleeps (status 0x05).
    this.dpiPollTimer = setInterval(() => {
      void this.pollDpi()
    }, 1500)
    this.dpiPollTimer.unref?.()
  }

  async dispose(): Promise<void> {
    if (this.poller) clearInterval(this.poller)
    this.poller = null
    if (this.dpiPollTimer) clearInterval(this.dpiPollTimer)
    this.dpiPollTimer = null
    this.closeActive()
  }

  private reportBackgroundError(message: string, detail?: string): void {
    const now = Date.now()
    const signature = `${message}|${detail ?? ''}`
    if (signature === this.lastBackgroundError && now - this.lastBackgroundErrorAt < 60_000) return
    this.lastBackgroundError = signature
    this.lastBackgroundErrorAt = now
    this.emitEvent(HOST_EVENT_BACKGROUND_ERROR, {
      title: '鼠标后台错误',
      message,
      ...(detail ? { detail } : {}),
    })
  }

  private async pollDpi(): Promise<void> {
    if (this.dpiPollRunning || this.activeCommands > 0) return
    if (!this.device || this.device.closed || !this.activeInfo) return
    this.dpiPollRunning = true
    try {
      await this.dpiWatcher.poll()
    } finally {
      this.dpiPollRunning = false
    }
  }

  private closeActive(): void {
    this.dpiWatcher.reset()
    if (this.device) {
      this.device.close()
      this.device = null
    }
    this.activeInfo = null
  }

  private async reconcileLinks(forceReopen = false): Promise<X1Device | null> {
    const infos = enumerateHidInterfaces(MOUSE_VENDOR_ID).filter(isControlInterface)
    const preferred = pickPreferredControl(infos)
    if (!preferred) {
      if (this.device || this.activeInfo) {
        this.closeActive()
        this.status = null
        this.emitDevicesChanged()
      }
      return null
    }

    const needsOpen =
      forceReopen ||
      !this.device ||
      this.device.closed ||
      !this.activeInfo ||
      this.activeInfo.path.toLowerCase() !== preferred.path.toLowerCase()

    if (needsOpen) {
      this.closeActive()
      const link = new Win32FeatureLink(preferred.path, `PID 0x${preferred.productId.toString(16).toUpperCase()} MI_02`)
      const isWired = preferred.productId === MOUSE_WIRED_PID
      this.device = new X1Device({
        modeByte: isWired ? 0 : 2,
        link,
        log: (m) => this.log(m),
      })
      this.activeInfo = preferred
      this.linkWarning = null
      try {
        this.status = await this.device.readStatus()
      } catch (error) {
        this.linkWarning = error instanceof Error ? error.message : String(error)
        this.log(`initial status read failed: ${this.linkWarning}`)
      }
      this.emitDevicesChanged()
    }
    return this.device
  }

  private async requireDevice(): Promise<X1Device> {
    const device = await this.reconcileLinks()
    if (!device) throw new Error('未检测到小米鼠标 X1（请确认 USB 线或 2.4G 接收器已连接）')
    return device
  }

  private async tick(): Promise<void> {
    const beforePath = this.activeInfo?.path.toLowerCase() ?? null
    const beforePid = this.activeInfo?.productId ?? null
    await this.reconcileLinks()
    const afterPath = this.activeInfo?.path.toLowerCase() ?? null
    const afterPid = this.activeInfo?.productId ?? null
    if (beforePath !== afterPath || beforePid !== afterPid) return // reconcileLinks already emitted

    if (this.device && this.status) {
      // Keep 2.4G wireless quiet while mouse is known offline to avoid NACK spam.
      const nextStatus = await this.device.readStatus().catch(() => null)
      if (nextStatus) {
        const changed =
          nextStatus.batteryPercent !== this.status.batteryPercent ||
          nextStatus.charging !== this.status.charging
        this.status = nextStatus
        if (changed) this.emitDevicesChanged()
      }
    }
  }

  private buildDevice(): RawHostDevice {
    const info = this.activeInfo
    const isWired = info ? info.productId === MOUSE_WIRED_PID : true
    const productId = info?.productId ?? MOUSE_WIRED_PID
    const connection: 'usb' | 'wireless' | 'offline' = info ? (isWired ? 'usb' : 'wireless') : 'offline'
    return {
      id: X1_LOGICAL_DEVICE_ID,
      name: MOUSE_DISPLAY_NAME,
      model: MOUSE_MODEL,
      kind: 'mouse',
      vendorId: MOUSE_VENDOR_ID,
      productId,
      connected: Boolean(info),
      capabilities: [...MOUSE_CAPABILITIES],
      batteryPercent: this.status?.batteryPercent ?? null,
      charging: this.status?.charging ?? false,
      firmware: this.status?.firmware ?? '读取中',
      connection,
      ledCount: 1,
      linkState: info ? (this.linkWarning ? 'warning' : 'online') : 'offline',
    }
  }

  private emitDevicesChanged(): void {
    this.emitEvent('devices_changed', { devices: [this.buildDevice()] })
  }

  private stageColorsFrom(root: Record<string, unknown>): string[] {
    const raw = root.stageColors
    if (Array.isArray(raw) && raw.length > 0) {
      this.lastStageColors = raw.map((c) => (typeof c === 'string' ? c : '#ffffff'))
    }
    return this.lastStageColors
  }

  async executeCommand(root: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    this.activeCommands++
    try {
      return await this.executeCommandInner(root)
    } finally {
      this.activeCommands--
    }
  }

  private async executeCommandInner(root: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const cmd = typeof root.cmd === 'string' ? root.cmd : ''
    switch (cmd) {
      case 'devices': {
        await this.reconcileLinks()
        return { ok: true, message: 'ok', devices: [this.buildDevice()], linkWarning: this.linkWarning }
      }
      case 'refresh': {
        await this.reconcileLinks(true)
        if (this.device) {
          try {
            this.status = await this.device.readStatus()
            this.linkWarning = null
          } catch (error) {
            this.linkWarning = error instanceof Error ? error.message : String(error)
          }
        }
        return {
          ok: true,
          message: 'ok',
          devices: [this.buildDevice()],
          linkWarning: this.linkWarning,
          latencyMs: this.status?.latencyMs ?? this.device?.lastLatency ?? null,
        }
      }
      case 'battery_read': {
        const device = await this.requireDevice()
        this.status = await device.readStatus()
        this.emitDevicesChanged()
        return {
          ok: true,
          batteryPercent: this.status.batteryPercent,
          charging: this.status.charging,
          devices: [this.buildDevice()],
          linkWarning: this.linkWarning,
          latencyMs: this.status.latencyMs,
        }
      }
      case 'profile_state': {
        const device = await this.requireDevice()
        const profileId = await device.readActiveProfileId()
        const profileIds = await device.readProfileIds()
        return { ok: true, profileId, profileIds }
      }
      case 'profile_slot_delete': {
        const device = await this.requireDevice()
        const profileId = Math.round(Number(root.profileId))
        if (!Number.isFinite(profileId) || profileId < 1 || profileId > 16) {
          throw new Error('无效的板载配置档编号')
        }
        const profileIds = await device.deleteProfileSlot(profileId)
        // Deleting the active slot switches profile (and may switch its active DPI stage).
        this.dpiWatcher.reset()
        return { ok: true, profileIds }
      }
      case 'profile_slot_create': {
        const device = await this.requireDevice()
        const profileId = Math.round(Number(root.profileId))
        if (!Number.isFinite(profileId) || profileId < 1 || profileId > 16) {
          throw new Error('无效的板载配置档编号')
        }
        const name = typeof root.name === 'string' ? root.name : ''
        await device.writeProfileName(profileId, name)
        const profileIds = await device.readProfileIds()
        return { ok: true, profileIds }
      }
      case 'params_read': {
        const device = await this.requireDevice()
        const colors = this.stageColorsFrom(root)
        const params = await device.readParams(colors)
        this.lastParams = params
        this.dpiWatcher.observeActiveStage(params.activeStageId)
        this.linkWarning = null
        return {
          ok: true,
          config: params,
          linkWarning: null,
          latencyMs: device.lastLatency,
          devices: [this.buildDevice()],
        }
      }
      case 'params_apply': {
        const device = await this.requireDevice()
        const colors = this.stageColorsFrom(root)
        const patch = (root.patch ?? {}) as MouseConfigPatch
        const base = this.lastParams ?? (await device.readParams(colors))
        const next = await device.applyPatch(patch, base, colors)
        this.lastParams = next
        this.dpiWatcher.observeActiveStage(next.activeStageId)
        this.status = await device.readStatus().catch(() => this.status)
        this.linkWarning = null
        this.emitDevicesChanged()
        return {
          ok: true,
          config: next,
          devices: [this.buildDevice()],
          linkWarning: this.linkWarning,
          latencyMs: device.lastLatency,
        }
      }
      // 「恢复默认按键」= 删除除第一档以外的所有板载档 → 切回第一档 → 第一档走设备重置 02:05。
      case 'profile_factory_reset': {
        const device = await this.requireDevice()
        const colors = this.stageColorsFrom(root)
        const ids = [...(await device.readProfileIds())].sort((a, b) => a - b)
        const keepId = ids[0] ?? 1
        for (let i = ids.length - 1; i >= 0; i--) {
          if (ids[i] !== keepId) await device.deleteProfileSlot(ids[i])
        }
        const activeNow = await device.readActiveProfileId().catch(() => keepId)
        if (activeNow !== keepId) await device.setActiveProfileId(keepId)
        await device.resetProfileSlot(keepId)
        const next = await device.readParams(colors)
        this.lastParams = next
        this.dpiWatcher.observeActiveStage(next.activeStageId)
        this.linkWarning = null
        this.status = await device.readStatus().catch(() => this.status)
        this.emitDevicesChanged()
        return { ok: true, config: next, linkWarning: null, latencyMs: device.lastLatency, profileIds: await device.readProfileIds() }
      }
      // 「重置当前配置」= 对当前活动板载档调用设备重置 02:05（不影响其他板载档；档位名称保留）。
      case 'profile_reset': {
        const device = await this.requireDevice()
        const colors = this.stageColorsFrom(root)
        const activeId = await device.readActiveProfileId().catch(() => 1)
        await device.resetProfileSlot(activeId)
        const next = await device.readParams(colors)
        this.lastParams = next
        this.dpiWatcher.observeActiveStage(next.activeStageId)
        this.linkWarning = null
        this.status = await device.readStatus().catch(() => this.status)
        this.emitDevicesChanged()
        return {
          ok: true,
          config: next,
          linkWarning: null,
          latencyMs: device.lastLatency,
          profileIds: await device.readProfileIds(),
        }
      }
      case 'buttons_all_read': {
        const device = await this.requireDevice()
        const profileIds = await device.readProfileIds()
        const out: Record<number, ButtonBinding[]> = {}
        for (const pid of profileIds) out[pid] = await device.readButtons(pid)
        return { ok: true, buttons: out, linkWarning: this.linkWarning, latencyMs: device.lastLatency }
      }
      case 'macros_read': {
        const device = await this.requireDevice()
        const table = await device.readMacroTable({ strict: true })
        this.linkWarning = null
        return { ok: true, table, linkWarning: this.linkWarning, latencyMs: device.lastLatency }
      }
      case 'macros_sync': {
        const device = await this.requireDevice()
        const list = Array.isArray(root.macros) ? (root.macros as MouseMacro[]) : []
        const result = await device.syncMacros(list)
        this.linkWarning = null
        return { ...result, linkWarning: this.linkWarning, latencyMs: device.lastLatency }
      }
      case 'macros_remove': {
        const device = await this.requireDevice()
        const macroIdNum = typeof root.macroIdNum === 'number' ? Math.round(root.macroIdNum) : 0
        if (macroIdNum < 1 || macroIdNum > 64) return { ok: false, message: '无效的宏槽位编号' }
        const result = await device.clearMacroButtonBindings(macroIdNum)
        this.lastParams = await device.readParams(this.lastStageColors).catch(() => this.lastParams)
        if (this.lastParams) this.dpiWatcher.observeActiveStage(this.lastParams.activeStageId)
        this.linkWarning = null
        return { ok: true, result, linkWarning: this.linkWarning, latencyMs: device.lastLatency }
      }
      default:
        return { ok: false, message: `未知的小米鼠标 X1 宿主命令：${cmd}` }
    }
  }
}
