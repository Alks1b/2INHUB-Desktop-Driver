import type { DeviceConfig, LightingConfig, SettingsConfig } from '@shared/config'
import type { ApplyResult, BatteryReadResult, DeviceInfo, GifEngineConfig, GifEngineFramesPayload, GifEngineStatus, InputCapturedEvent, KeymapApplyRequest, KeymapLayerTable, LightingRequest, LightingStreamStatus, MusicEngineConfig, MusicEngineStatus, ScreenSendProgress } from '@shared/device'

export type DevicesListener = (devices: DeviceInfo[]) => void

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
  /** Read wireless battery level from the keyboard (2.4G 0x4A). */
  readBattery?(deviceId: string): Promise<BatteryReadResult>
  /** Write the current layer keymap (+ macro table when referenced) to the keyboard. */
  applyKeymap?(deviceId: string, request: KeymapApplyRequest): Promise<ApplyResult>
  /** Restore one layer of the keymap to factory defaults. */
  restoreKeymapLayer?(deviceId: string, layer: number): Promise<ApplyResult>
  /** Restore all four keymap layers to factory defaults. */
  restoreKeymaps?(deviceId: string): Promise<ApplyResult>
  /** Read back the keyboard's current keymap layers (wired USB only). */
  readKeymap?(deviceId: string, layers?: number[]): Promise<KeymapLayerTable[]>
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