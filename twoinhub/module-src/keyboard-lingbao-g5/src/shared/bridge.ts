import type { MacroSlot, PerKeyPreset } from '@shared/config'
import type {
  ApplyResult,
  ConfigApplyRequest,
  DeviceInfo,
  GifEngineStartRequest,
  GifEngineStatus,
  GifEngineUpdateRequest,
  InputCapturedEvent,
  KeymapApplyRequest,
  KeymapLayerTable,
  LightingApplyRequest,
  LightingFrameRequest,
  LightingStreamStatus,
  MacroFileItem,
  MusicEngineStartRequest,
  MusicEngineStatus,
  ScreenGifRangeRequest,
  ScreenPickResult,
  ScreenSendProgress,
  ScreenSendRequest,
  SettingsApplyRequest,
} from '@shared/device'
import type { GifLibraryItem, GifPrepareRequest, GifPreparedFrames } from '@shared/gif'
import type { AppInfo } from '@shared/ipc'
import { LINGBAO_G5_MODULE_ID } from '@/module-meta'

/** Keyboard-facing API contract used by the module pages (same shape as the old shell bridge). */
export interface KeyboardApi {
  app: {
    info: () => Promise<AppInfo>
  }
  device: {
    list: () => Promise<DeviceInfo[]>
    refresh: () => Promise<DeviceInfo[]>
    setConnected: (deviceId: string, connected: boolean) => Promise<DeviceInfo[]>
    readBattery: (deviceId: string) => Promise<import('@shared/device').BatteryReadResult>
    onChanged: (listener: (devices: DeviceInfo[]) => void) => () => void
    readG5PowerInfo: (deviceId: string) => Promise<import('@shared/device').G5PowerInfoResult>
    readG5Zones: (deviceId: string) => Promise<import('@shared/device').G5ZoneValuesResult>
    applyG5Zones: (payload: import('@shared/device').G5ZoneWriteRequest) => Promise<import('@shared/device').G5ZoneWriteResult>
  }
  lighting: {
    apply: (payload: LightingApplyRequest) => Promise<ApplyResult>
    sendFrame: (payload: LightingFrameRequest) => void
    stopStream: (deviceId: string) => void
    streamStatus: (deviceId: string) => Promise<LightingStreamStatus>
    musicStart: (payload: MusicEngineStartRequest) => Promise<ApplyResult>
    musicStop: (deviceId: string) => Promise<ApplyResult>
    musicStatus: (deviceId: string) => Promise<MusicEngineStatus>
    gifStart: (payload: GifEngineStartRequest) => Promise<ApplyResult>
    gifUpdate: (payload: GifEngineUpdateRequest) => Promise<ApplyResult>
    gifStop: (deviceId: string) => Promise<ApplyResult>
    gifStatus: (deviceId: string) => Promise<GifEngineStatus>
  }
  screen: {
    send: (payload: ScreenSendRequest) => Promise<ApplyResult>
    pickImage: (
      filePath?: string,
      gifRange?: ScreenGifRangeRequest,
    ) => Promise<ScreenPickResult | null>
    onProgress: (listener: (progress: ScreenSendProgress) => void) => () => void
  }
  config: {
    read: (deviceId: string) => Promise<import('@shared/config').DeviceConfig>
    apply: (payload: ConfigApplyRequest) => Promise<ApplyResult>
    save: (payload: ConfigApplyRequest) => Promise<ApplyResult>
  }
  settings: {
    apply: (payload: SettingsApplyRequest) => Promise<ApplyResult>
    syncClock: (deviceId: string) => Promise<ApplyResult>
    setWinLock: (deviceId: string, enabled: boolean) => Promise<ApplyResult>
  }
  keymap: {
    apply: (payload: KeymapApplyRequest) => Promise<ApplyResult>
    read: (deviceId: string, layers?: number[]) => Promise<KeymapLayerTable[]>
    restoreLayer: (deviceId: string, layer: number) => Promise<ApplyResult>
    restoreAll: (deviceId: string) => Promise<ApplyResult>
  }
  input: {
    recordStart: () => Promise<ApplyResult>
    recordStop: () => Promise<ApplyResult>
    onCaptured: (listener: (event: InputCapturedEvent) => void) => () => void
  }
  gif: {
    list: () => Promise<GifLibraryItem[]>
    import: () => Promise<GifLibraryItem | null>
    importPath: (filePath: string) => Promise<GifLibraryItem>
    prepare: (request: GifPrepareRequest) => Promise<GifPreparedFrames>
    remove: (gifId: string) => Promise<GifLibraryItem[]>
    rename: (gifId: string, name: string) => Promise<GifLibraryItem[]>
  }
  perkey: {
    listPresets: () => Promise<PerKeyPreset[]>
    savePresets: (presets: PerKeyPreset[]) => Promise<void>
    importDialog: () => Promise<PerKeyPreset[] | null>
    exportDialog: (presets: PerKeyPreset[]) => Promise<string | null>
  }
  macro: {
    exportDialog: (macro: MacroSlot) => Promise<string | null>
    importDialog: () => Promise<MacroFileItem[] | null>
  }
}

const core = window.twoinhub

function invoke<T>(method: string, ...args: unknown[]): Promise<T> {
  return core.module.invoke<T>(LINGBAO_G5_MODULE_ID, method, ...args)
}

function on<T>(event: string, listener: (payload: T) => void): () => void {
  return core.module.on(LINGBAO_G5_MODULE_ID, event, (payload) => listener(payload as T))
}

/**
 * Keyboard module bridge: core shell APIs (app/device events) are used directly,
 * keyboard-specific commands go through `module.invoke` so the shell has no keyboard protocol IPC.
 */
export const api: KeyboardApi = {
  app: core.app,
  device: {
    ...core.device,
    readBattery: (deviceId) => invoke('device.readBattery', deviceId),
    readG5PowerInfo: (deviceId) => invoke('device.g5PowerInfo', deviceId),
    readG5Zones: (deviceId) => invoke('lighting.g5ZonesRead', deviceId),
    applyG5Zones: (payload) => invoke('lighting.g5ZonesApply', payload),
  },
  lighting: {
    apply: (payload) => invoke('lighting.apply', payload),
    sendFrame: (payload) => {
      void invoke('lighting.frame', payload)
    },
    stopStream: (deviceId) => {
      void invoke('lighting.streamStop', deviceId)
    },
    streamStatus: (deviceId) => invoke('lighting.streamStatus', deviceId),
    musicStart: (payload) => invoke('lighting.musicStart', payload),
    musicStop: (deviceId) => invoke('lighting.musicStop', deviceId),
    musicStatus: (deviceId) => invoke('lighting.musicStatus', deviceId),
    gifStart: (payload) => invoke('lighting.gifStart', payload),
    gifUpdate: (payload) => invoke('lighting.gifUpdate', payload),
    gifStop: (deviceId) => invoke('lighting.gifStop', deviceId),
    gifStatus: (deviceId) => invoke('lighting.gifStatus', deviceId),
  },
  screen: {
    send: (payload) => invoke('screen.send', payload),
    pickImage: (filePath, gifRange) => invoke('screen.pickImage', filePath, gifRange),
    onProgress: (listener) => on('screen.progress', listener),
  },
  config: {
    read: (deviceId) => invoke('config.read', deviceId),
    apply: (payload) => invoke('config.apply', payload),
    save: (payload) => invoke('config.save', payload),
  },
  settings: {
    apply: (payload) => invoke('settings.apply', payload),
    syncClock: (deviceId) => invoke('settings.syncClock', deviceId),
    setWinLock: (deviceId, enabled) => invoke('settings.setWinLock', deviceId, enabled),
  },
  keymap: {
    apply: (payload) => invoke('keymap.apply', payload),
    read: (deviceId, layers) => invoke('keymap.read', deviceId, layers),
    restoreLayer: (deviceId, layer) => invoke('keymap.restoreLayer', deviceId, layer),
    restoreAll: (deviceId) => invoke('keymap.restoreAll', deviceId),
  },
  input: {
    recordStart: () => invoke('input.recordStart'),
    recordStop: () => invoke('input.recordStop'),
    onCaptured: (listener) => on('input.captured', listener),
  },
  gif: {
    list: () => invoke('gif.list'),
    import: () => invoke('gif.import'),
    importPath: (filePath) => invoke('gif.importPath', filePath),
    prepare: (request) => invoke('gif.prepare', request),
    remove: (gifId) => invoke('gif.remove', gifId),
    rename: (gifId, name) => invoke('gif.rename', gifId, name),
  },
  perkey: {
    listPresets: () => invoke('perkey.listPresets'),
    savePresets: (presets) => invoke('perkey.savePresets', presets),
    importDialog: () => invoke('perkey.importDialog'),
    exportDialog: (presets) => invoke('perkey.exportDialog', presets),
  },
  macro: {
    exportDialog: (macro) => invoke('macro.exportDialog', macro),
    importDialog: () => invoke('macro.importDialog'),
  },
}