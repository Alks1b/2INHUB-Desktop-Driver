import type { DeviceInfo } from '@shared/device'
import {
  describeBinding,
  isMacroTupleType,
  defaultActionForSlot,
  macroSlotNumberFromTuple,
} from '../../shared/bindings'
import {
  DEFAULT_DPI_VALUES,
  DEFAULT_STAGE_COLORS,
  MOUSE_BUTTON_SLOTS,
  POLLING_RATE_TO_CODE,
  clampDpi,
  hexToRgb,
  rgbToHex,
  type ButtonBinding,
  type DpiStage,
  type MouseConfigPatch,
  type MouseParams,
} from '../../shared/config'
import {
  MACRO_SPACE_TOTAL,
  planMacroSlotSync,
  type DeviceMacroSlotSnapshot,
  type DeviceMacroTable,
  type MacroSyncResult,
  type MouseMacro,
} from '../../shared/macros'
import {
  MOUSE_CAPABILITIES,
  MOUSE_DISPLAY_NAME,
  MOUSE_MODEL,
  MOUSE_VENDOR_ID,
  MOUSE_WIRELESS_PID,
} from '../../shared/module'
import type { MacroRemoveUsageResult, MouseTransport } from './mouse-transport'

function cloneStages(stages: DpiStage[]): DpiStage[] {
  return stages.map((s) => ({ ...s }))
}

function cloneButtons(buttons: ButtonBinding[]): ButtonBinding[] {
  return buttons.map((b) => ({ ...b }))
}

interface MockProfileState {
  stages: DpiStage[]
  activeStageId: number
  xyLinked: boolean
  pollingRate: number
  buttons: ButtonBinding[]
}

function makeDefaultButtons(profileId: number): ButtonBinding[] {
  return MOUSE_BUTTON_SLOTS.map(({ id }) => {
    const def = defaultActionForSlot(id)
    return {
      profileId,
      buttonId: id,
      type: def.type,
      code: def.code,
      param1: 0,
      param2: 0,
      label: describeBinding(def.type, def.code, def.param1, def.param2),
    }
  })
}

/**
 * Offline simulation transport (selected explicitly via `TWOINHUB_TRANSPORT=mock`).
 * Never touches real HID; models onboard profiles, per-profile stages & bindings, shared
 * sensor/lighting/sleep settings and a dynamic device macro table (same diff semantics as real X1).
 */
export class MockMouseTransport implements MouseTransport {
  private connected = true
  private battery = 78
  private readonly device: DeviceInfo = {
    id: 'xiaomi-x1:mock',
    name: MOUSE_DISPLAY_NAME,
    model: MOUSE_MODEL,
    kind: 'mouse',
    vendorId: MOUSE_VENDOR_ID,
    productId: MOUSE_WIRELESS_PID,
    connected: true,
    capabilities: [...MOUSE_CAPABILITIES],
    batteryPercent: 78,
    charging: false,
    firmware: 'V1012',
    connection: 'wireless',
    ledCount: 1,
    transport: 'mock',
  }

  private activeProfileId = 1
  private readonly profileIds: number[] = [1, 2, 3]
  private lod = 0
  private motionSync = true
  private rippleControl = false
  private angleSnap = false
  private autoSleepEnabled = true
  private sleepTimeSeconds = 300
  private lowBatteryThreshold = 10
  private lighting = { enabled: true, brightness: 100, color: '#FF7A1A' }
  private sensorCode = 0x51
  private readonly profiles = new Map<number, MockProfileState>()
  private macroSlots: DeviceMacroSlotSnapshot[] = []
  private listeners = new Set<(devices: DeviceInfo[]) => void>()

  constructor() {
    for (const pid of [1, 2, 3]) {
      this.profiles.set(pid, {
        stages: DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
          id: i + 1,
          x: dpi,
          y: dpi,
          color: DEFAULT_STAGE_COLORS[i % DEFAULT_STAGE_COLORS.length],
        })),
        activeStageId: 2,
        xyLinked: true,
        pollingRate: 1000,
        buttons: makeDefaultButtons(pid),
      })
    }
  }

  async start(): Promise<void> {
    this.emitChange()
  }

  private currentProfile(): MockProfileState {
    const p = this.profiles.get(this.activeProfileId)
    if (!p) throw new Error(`未知配置档 ${this.activeProfileId}`)
    return p
  }

  private buildParams(): MouseParams {
    const p = this.currentProfile()
    return {
      profileId: this.activeProfileId,
      profileIds: [...this.profileIds],
      activeStageId: p.activeStageId,
      stageCount: p.stages.length,
      maxStageCount: 6,
      xyLinked: p.xyLinked,
      stages: cloneStages(p.stages),
      pollingRate: p.pollingRate,
      lod: this.lod,
      motionSync: this.motionSync,
      rippleControl: this.rippleControl,
      angleSnap: this.angleSnap,
      autoSleepEnabled: this.autoSleepEnabled,
      sleepTimeSeconds: this.sleepTimeSeconds,
      lowBatteryThreshold: this.lowBatteryThreshold,
      lighting: { ...this.lighting },
      buttons: cloneButtons(p.buttons),
      sensorCode: this.sensorCode,
    }
  }

  private assertConnected(): void {
    if (!this.connected) throw new Error('模拟鼠标当前处于未连接状态')
  }

  linkMeta(): { linkWarning: string | null; latencyMs: number | null } {
    return { linkWarning: this.connected ? null : '模拟鼠标未连接', latencyMs: this.connected ? 9 : null }
  }

  async listDevices(): Promise<DeviceInfo[]> {
    return [{ ...this.device, connected: this.connected, connection: this.connected ? 'wireless' : 'offline', batteryPercent: this.battery }]
  }

  async refreshDevices(): Promise<DeviceInfo[]> {
    return this.listDevices()
  }

  async setConnected(connected: boolean): Promise<DeviceInfo[]> {
    this.connected = connected
    this.device.connected = connected
    this.emitChange()
    return this.listDevices()
  }

  async readBattery(_deviceId: string): Promise<{ batteryPercent: number | null; charging: boolean }> {
    this.assertConnected()
    return { batteryPercent: this.battery, charging: false }
  }

  async readParams(_deviceId: string, _stageColors: string[]): Promise<MouseParams> {
    this.assertConnected()
    return this.buildParams()
  }

  async readProfileState(_deviceId: string): Promise<{ profileId: number; profileIds: number[] }> {
    this.assertConnected()
    return { profileId: this.activeProfileId, profileIds: [...this.profileIds] }
  }

  async createProfileSlot(
    _deviceId: string,
    profileId: number,
    _name: string,
  ): Promise<{ profileIds: number[] }> {
    this.assertConnected()
    const id = Math.round(profileId)
    if (!Number.isFinite(id) || id < 1 || id > 16) throw new Error('无效的板载配置档编号')
    if (!this.profileIds.includes(id)) {
      this.profileIds.push(id)
      this.profileIds.sort((a, b) => a - b)
      this.profiles.set(id, {
        stages: DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
          id: i + 1,
          x: dpi,
          y: dpi,
          color: DEFAULT_STAGE_COLORS[i % DEFAULT_STAGE_COLORS.length],
        })),
        activeStageId: 2,
        xyLinked: true,
        pollingRate: 1000,
        buttons: makeDefaultButtons(id),
      })
      this.emitChange()
    }
    return { profileIds: [...this.profileIds] }
  }

  async deleteProfileSlot(_deviceId: string, profileId: number): Promise<{ profileIds: number[] }> {
    this.assertConnected()
    const id = Math.round(profileId)
    if (!this.profileIds.includes(id)) return { profileIds: [...this.profileIds] }
    if (this.profileIds.length <= 1) throw new Error('至少保留一个板载配置档')
    const idx = this.profileIds.indexOf(id)
    this.profileIds.splice(idx, 1)
    this.profiles.delete(id)
    if (this.activeProfileId === id) this.activeProfileId = this.profileIds[0]
    this.emitChange()
    return { profileIds: [...this.profileIds] }
  }

  async readAllButtons(_deviceId: string): Promise<Record<number, ButtonBinding[]>> {
    this.assertConnected()
    const out: Record<number, ButtonBinding[]> = {}
    for (const [pid, p] of this.profiles) out[pid] = cloneButtons(p.buttons)
    return out
  }

  async syncMacros(_deviceId: string, macros: MouseMacro[]): Promise<MacroSyncResult> {
    this.assertConnected()
    const plan = planMacroSlotSync(this.macroSlots, macros)
    for (const id of plan.deletes) {
      this.macroSlots = this.macroSlots.filter((s) => s.macroId !== id)
    }
    for (const c of plan.creates) {
      this.macroSlots.push({ macroId: c.macroId, byteSize: c.size, name: 'YM00', data: new Array<number>(c.size).fill(0) })
    }
    const synced: MacroSyncResult['synced'] = []
    for (const w of plan.writes) {
      const slot = this.macroSlots.find((s) => s.macroId === w.macroId)
      if (!slot) continue
      if (w.writeName) slot.name = w.name
      if (w.dataBlock) slot.data = [...w.dataBlock]
      synced.push({ id: w.localId, macroId: w.macroId, wroteData: w.writeData, wroteName: w.writeName })
    }
    this.macroSlots.sort((a, b) => a.macroId - b.macroId)
    return { ok: true, synced, unchanged: plan.unchanged, skipped: plan.skipped, updatedButtonCount: 0 }
  }

  async readMacros(_deviceId: string): Promise<DeviceMacroTable> {
    this.assertConnected()
    const slots = [...this.macroSlots]
      .sort((a, b) => a.macroId - b.macroId)
      .map((s) => ({ macroId: s.macroId, byteSize: s.byteSize, name: s.name, data: [...s.data] }))
    const usedBytes = slots.reduce((sum, s) => sum + s.byteSize, 0)
    return {
      count: slots.length,
      macroIds: slots.map((s) => s.macroId),
      space: { flag: 32, totalBytes: MACRO_SPACE_TOTAL, usedBytes },
      slots,
    }
  }

  async removeMacroBindings(_deviceId: string, macroIdNum: number): Promise<MacroRemoveUsageResult> {
    this.assertConnected()
    const perProfileCounts: Record<number, number> = {}
    let allProfilesCount = 0
    for (const [pid, p] of this.profiles) {
      const hits = p.buttons.filter(
        (b) => isMacroTupleType(b.type) && macroSlotNumberFromTuple(b.type, b.code, b.param1) === macroIdNum,
      )
      perProfileCounts[pid] = hits.length
      allProfilesCount += hits.length
      if (hits.length > 0) {
        p.buttons = p.buttons.map((b) => {
          if (!hits.some((h) => h.buttonId === b.buttonId)) return b
          const def = defaultActionForSlot(b.buttonId)
          return { profileId: pid, buttonId: b.buttonId, type: def.type, code: def.code, param1: def.param1, param2: def.param2, label: def.label }
        })
      }
    }
    return {
      currentProfileId: this.activeProfileId,
      currentProfileCount: perProfileCounts[this.activeProfileId] ?? 0,
      allProfilesCount,
      perProfileCounts,
    }
  }

  async applyParams(_deviceId: string, patch: MouseConfigPatch, stageColors: string[]): Promise<MouseParams> {
    this.assertConnected()
    if (patch.profileId !== undefined && patch.profileId !== this.activeProfileId) {
      if (!this.profiles.has(patch.profileId)) throw new Error(`不支持的配置档：${patch.profileId}`)
      this.activeProfileId = patch.profileId
    }
    const p = this.currentProfile()

    if (patch.stages || patch.stageCount !== undefined || patch.activeStageId !== undefined || patch.xyLinked !== undefined) {
      const targetCount = patch.stageCount !== undefined ? Math.max(1, Math.min(6, Math.round(patch.stageCount))) : p.stages.length
      const nextStages: DpiStage[] = Array.from({ length: targetCount }, (_, i) => {
        const id = i + 1
        const base = p.stages.find((s) => s.id === id)
        const incoming = patch.stages?.find((s) => s.id === id)
        const x = clampDpi(incoming?.x ?? base?.x ?? DEFAULT_DPI_VALUES[i] ?? 1600)
        const y = patch.xyLinked === false
          ? clampDpi(incoming?.y ?? base?.y ?? x)
          : x
        return {
          id,
          x,
          y,
          color: incoming?.color ?? base?.color ?? stageColors[i] ?? DEFAULT_STAGE_COLORS[i % DEFAULT_STAGE_COLORS.length],
        }
      })
      p.stages = nextStages
      const nextActive = patch.activeStageId ?? p.activeStageId
      p.activeStageId = nextStages.some((s) => s.id === nextActive) ? nextActive : nextStages[0].id
      if (patch.xyLinked !== undefined) p.xyLinked = patch.xyLinked
    }

    if (patch.pollingRate !== undefined) {
      if (!POLLING_RATE_TO_CODE[patch.pollingRate]) throw new Error(`不支持的回报率：${patch.pollingRate}Hz`)
      p.pollingRate = patch.pollingRate
    }
    if (patch.lod !== undefined) this.lod = patch.lod ? 1 : 0
    if (patch.motionSync !== undefined) this.motionSync = Boolean(patch.motionSync)
    if (patch.rippleControl !== undefined) this.rippleControl = Boolean(patch.rippleControl)
    if (patch.angleSnap !== undefined) this.angleSnap = Boolean(patch.angleSnap)
    if (patch.autoSleepEnabled !== undefined) this.autoSleepEnabled = Boolean(patch.autoSleepEnabled)
    if (patch.sleepTimeSeconds !== undefined) this.sleepTimeSeconds = Math.max(10, Math.round(patch.sleepTimeSeconds))
    if (patch.lowBatteryThreshold !== undefined) {
      this.lowBatteryThreshold = Math.max(0, Math.min(100, Math.round(patch.lowBatteryThreshold)))
    }

    if (patch.lighting) {
      if (patch.lighting.enabled !== undefined) this.lighting.enabled = Boolean(patch.lighting.enabled)
      if (patch.lighting.brightness !== undefined) {
        this.lighting.brightness = Math.max(0, Math.min(100, Math.round(patch.lighting.brightness)))
      }
      if (patch.lighting.color !== undefined) {
        const rgb = hexToRgb(patch.lighting.color)
        if (!rgb) throw new Error(`无效颜色：${patch.lighting.color}`)
        this.lighting.color = rgbToHex(rgb.r, rgb.g, rgb.b)
      }
    }

    if (patch.buttons && patch.buttons.length > 0) {
      const nextButtons = cloneButtons(p.buttons)
      for (const b of patch.buttons) {
        const idx = nextButtons.findIndex((old) => old.buttonId === b.buttonId)
        const entry: ButtonBinding = {
          profileId: this.activeProfileId,
          buttonId: b.buttonId,
          type: b.type,
          code: b.code,
          param1: b.param1 ?? 0,
          param2: b.param2 ?? 0,
          label: describeBinding(b.type, b.code, b.param1 ?? 0, b.param2 ?? 0),
        }
        if (idx >= 0) nextButtons[idx] = entry
        else nextButtons.push(entry)
      }
      p.buttons = nextButtons
    }

    return this.buildParams()
  }

  async resetButtons(_deviceId: string, _profileId: number, _stageColors: string[]): Promise<MouseParams> {
    this.assertConnected()
    // Factory reset: keep only the first onboard slot, switch to it and restore its defaults.
    const keepId = [...this.profileIds].sort((a, b) => a - b)[0] ?? 1
    for (const pid of [...this.profileIds]) {
      if (pid !== keepId) {
        this.profileIds.splice(this.profileIds.indexOf(pid), 1)
        this.profiles.delete(pid)
      }
    }
    this.activeProfileId = keepId
    this.profiles.set(keepId, {
      stages: DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
        id: i + 1,
        x: dpi,
        y: dpi,
        color: DEFAULT_STAGE_COLORS[i % DEFAULT_STAGE_COLORS.length],
      })),
      activeStageId: 2,
      xyLinked: true,
      pollingRate: 1000,
      buttons: makeDefaultButtons(keepId),
    })
    this.emitChange()
    return this.buildParams()
  }

  async resetProfile(_deviceId: string, profileId: number, _stageColors: string[]): Promise<MouseParams> {
    this.assertConnected()
    const id = Math.round(profileId)
    if (!this.profileIds.includes(id)) throw new Error(`不支持的配置档：${profileId}`)
    // Device reset (02:05): restore only that slot's defaults; other slots and active slot stay.
    this.profiles.set(id, {
      stages: DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
        id: i + 1,
        x: dpi,
        y: dpi,
        color: DEFAULT_STAGE_COLORS[i % DEFAULT_STAGE_COLORS.length],
      })),
      activeStageId: 2,
      xyLinked: true,
      pollingRate: 1000,
      buttons: makeDefaultButtons(id),
    })
    this.emitChange()
    return this.buildParams()
  }

  onDevicesChanged(listener: (devices: DeviceInfo[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  onEvent(_listener: (event: string, payload: Record<string, unknown>) => void): () => void {
    // Offline mock has no hardware events (DPI button presses are simulated via the test command).
    return () => undefined
  }

  private emitChange(): void {
    const list: DeviceInfo[] = [
      { ...this.device, connected: this.connected, connection: this.connected ? 'wireless' : 'offline', batteryPercent: this.battery },
    ]
    for (const l of this.listeners) l(list)
  }

  async dispose(): Promise<void> {
    this.listeners.clear()
  }
}
