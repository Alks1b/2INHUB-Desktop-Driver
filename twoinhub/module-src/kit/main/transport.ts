import type { DeviceConfig, LightingConfig, SettingsConfig } from '@shared/config'
import type { ApplyResult, DeviceInfo, GifEngineConfig, GifEngineFramesPayload, GifEngineStatus, InputCapturedEvent, KeymapApplyRequest, KeymapLayerTable, LightingRequest, LightingStreamStatus, MusicEngineConfig, MusicEngineStatus, ScreenSendProgress } from '@shared/device'

export type DevicesListener = (devices: DeviceInfo[]) => void

/** Battery/zone results for modules that explicitly advertise g5Power. */
export interface BatteryReadResult {
  success: boolean
  percent: number | null
  charging: boolean
  state?: string
  message?: string
  low?: boolean
  updatedAt?: number
}

export type G5PowerFieldName = 'mode' | 'color' | 'brightness' | 'speed'
export interface G5PowerFieldRange { at: number; min: number; max: number }
export interface G5PowerZoneInfo {
  id: string
  label: string
  evidence: string
  fields: Partial<Record<G5PowerFieldName, G5PowerFieldRange>>
}
export interface G5PowerInfoResult {
  success: boolean
  message?: string
  supported: boolean
  zonesWiredOnly?: boolean
  evidence?: string
  protection?: string | null
  zones?: G5PowerZoneInfo[]
}
export interface G5ZoneValuesResult {
  success: boolean
  message?: string
  zones?: Record<string, Partial<Record<G5PowerFieldName, number>>>
  zoneSnapshot?: string
  state?: string
}
export interface G5ZoneWriteRequest { deviceId: string; patch: Record<string, Partial<Record<G5PowerFieldName, number>>>; baseSnapshot?: string; acknowledgedInferred?: boolean }
export interface G5ZoneWriteResult {
  success: boolean
  message?: string
  zones?: Record<string, Partial<Record<G5PowerFieldName, number>>>
  state?: string
}

/**
 * Boundary between the Electron main process and the native device layer.
 *
 * Implementations:
 * - MockTransport: development / UI work without hardware.
 * - Native addon (koffi / hidapi) or a local Node backend process (e.g. .NET NativeAOT)
 *   can implement this interface without touching IPC, windows, or React code.
 */
export interface DeviceTransport {
  listDevices(): Promise<DeviceInfo[]>
  refreshDevices(): Promise<DeviceInfo[]>
  setConnected?(deviceId: string, connected: boolean): Promise<DeviceInfo[]>
  readConfig(deviceId: string): Promise<DeviceConfig>
  applyConfig(deviceId: string, config: DeviceConfig): Promise<ApplyResult>
  /** Persist the config locally without dispatching to hardware. */
  persistConfig?(deviceId: string, config: DeviceConfig): Promise<ApplyResult>
  applyLighting(deviceId: string, request: LightingRequest): Promise<ApplyResult>
  /** Write Tap / keyboard sleep / debounce settings (preserves the current lighting baseline). */
  applySettings?(
    deviceId: string,
    settings: SettingsConfig,
    lighting: LightingConfig,
  ): Promise<ApplyResult>
  /** Push the current host date/time to the keyboard LCD clock. */
  syncClock?(deviceId: string): Promise<ApplyResult>
  /** Enable/disable host-side Win key blocking in the Node backend. */
  setWinLock?(deviceId: string, enabled: boolean): Promise<ApplyResult>
  /** Write the current layer keymap (+ macro table when referenced) to the keyboard. */
  applyKeymap?(deviceId: string, request: KeymapApplyRequest): Promise<ApplyResult>
  /** Restore one layer of the keymap to factory defaults. */
  restoreKeymapLayer?(deviceId: string, layer: number): Promise<ApplyResult>
  /** Restore all four keymap layers to factory defaults. */
  restoreKeymaps?(deviceId: string): Promise<ApplyResult>
  /** Read back the keyboard's current keymap layers (wired USB only). */
  readKeymap?(deviceId: string, layers?: number[]): Promise<KeymapLayerTable[]>
  /** Restore keyboard settings to factory defaults. */
  factoryReset?(deviceId: string): Promise<ApplyResult>
  /** Read battery level from the keyboard. Only models advertising g5Power expose this in the UI. */
  readBattery?(deviceId: string): Promise<BatteryReadResult>
  /** Explicit four-model light-zone capabilities from model metadata, not cached lighting defaults. */
  readG5PowerInfo?(deviceId: string): Promise<G5PowerInfoResult>
  /** Fresh guarded read of the declared zones (no generic lighting auto-write). */
  readG5Zones?(deviceId: string): Promise<G5ZoneValuesResult>
  /** Strict partial zone write; every other config byte is preserved and verified by readback. */
  applyG5Zones?(request: G5ZoneWriteRequest): Promise<G5ZoneWriteResult>
  /** Start/stop the native global input hook used by macro recording. */
  recordStart?(): Promise<ApplyResult>
  recordStop?(): Promise<ApplyResult>
  onInputCaptured?(listener: (event: InputCapturedEvent) => void): () => void
  /** Optional realtime LED frame push (music / GIF output). Fire-and-forget. */
  sendFrame?(deviceId: string, colors: Record<number, string>): void
  /** Optional stop for the realtime frame pump (leaves the last frame on device). */
  stopStream?(deviceId: string): void
  /** Optional realtime streaming diagnostics (connection, frame counters, pacing). */
  streamStatus?(deviceId: string): Promise<LightingStreamStatus>
  /** Optional backend music rhythm engine (real audio capture + rendering in the native Node backend). */
  musicStart?(deviceId: string, config: MusicEngineConfig): Promise<ApplyResult>
  musicStop?(deviceId: string): Promise<ApplyResult>
  musicStatus?(deviceId: string): Promise<MusicEngineStatus>
  /** Optional backend GIF playback engine (frame scheduling + streaming in the native Node backend). */
  gifStart?(deviceId: string, config: GifEngineConfig, data: GifEngineFramesPayload): Promise<ApplyResult>
  gifUpdate?(deviceId: string, config: GifEngineConfig, seekFrame?: number): Promise<ApplyResult>
  gifStop?(deviceId: string): Promise<ApplyResult>
  gifStatus?(deviceId: string): Promise<GifEngineStatus>
  /** Upload screen animation frames (base64 240x135 RGB565) to the keyboard LCD (USB wired only). */
  sendScreen?(deviceId: string, frames: string[], intervalMs: number): Promise<ApplyResult>
  onScreenProgress?(listener: (progress: ScreenSendProgress) => void): () => void
  onChange(listener: DevicesListener): () => void
  dispose(): Promise<void> | void
}