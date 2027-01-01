import type { DeviceInfo } from '@shared/device'
import type { ButtonBinding, MouseConfigPatch, MouseParams } from '../../shared/config'
import type { DeviceMacroTable, MacroSyncResult, MouseMacro } from '../../shared/macros'

export interface MacroRemoveUsageResult {
  currentProfileId: number
  currentProfileCount: number
  allProfilesCount: number
  perProfileCounts: Record<number, number>
}

export interface MouseTransport {
  start(): Promise<void>
  /** Cached device snapshot (non-blocking; shell re-queries list() on any module notification). */
  listDevices(): Promise<DeviceInfo[]>
  refreshDevices(): Promise<DeviceInfo[]>
  readBattery(deviceId: string): Promise<{ batteryPercent: number | null; charging: boolean }>
  readParams(deviceId: string, stageColors: string[]): Promise<MouseParams>
  /** Light read: active onboard profile id + all onboard profile ids (two HID commands). */
  readProfileState(deviceId: string): Promise<{ profileId: number; profileIds: number[] }>
  /** Create/rename an onboard profile slot on the device (02:07 name block). Returns the new id list. */
  createProfileSlot(deviceId: string, profileId: number, name: string): Promise<{ profileIds: number[] }>
  /** Delete an onboard profile slot on the device (02:04). Returns the remaining id list. */
  deleteProfileSlot(deviceId: string, profileId: number): Promise<{ profileIds: number[] }>
  applyParams(deviceId: string, patch: MouseConfigPatch, stageColors: string[]): Promise<MouseParams>
  resetButtons(deviceId: string, profileId: number, stageColors: string[]): Promise<MouseParams>
  /** Device reset (02:05) on one onboard profile only; keeps its name and other slots. */
  resetProfile(deviceId: string, profileId: number, stageColors: string[]): Promise<MouseParams>
  /** Non-blocking metadata from last host round-trip (link warning & transaction latency). */
  linkMeta(): { linkWarning: string | null; latencyMs: number | null }
  /** Reads button tuples for every onboard profile via 04:81 without switching active profile. */
  readAllButtons(deviceId: string): Promise<Record<number, ButtonBinding[]>>
  /** Syncs the dynamic macro library to device macro IDs 1..24 (create/delete/resize + diff write + verify). */
  syncMacros(deviceId: string, macros: MouseMacro[]): Promise<MacroSyncResult>
  /** Reads the device's macro table (`06:81/82/83/85/86/87`): count, ids, space, per-slot size/name/data. */
  readMacros(deviceId: string): Promise<DeviceMacroTable>
  /** Resets hardware buttons bound to `macroIdNum` across all profiles back to slot defaults. */
  removeMacroBindings(deviceId: string, macroIdNum: number): Promise<MacroRemoveUsageResult>
  onDevicesChanged(listener: (devices: DeviceInfo[]) => void): () => void
  /** Subscribes to non-device host events (host.dpi-changed, host.background-error). */
  onEvent(listener: (event: string, payload: Record<string, unknown>) => void): () => void
  dispose(): Promise<void>
}
