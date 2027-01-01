import type { DeviceInfo } from '@shared/device'
import type { AppInfo } from '@shared/ipc'
import { MOUSE_MODULE_ID } from '@shared/module-meta'
import type { MouseConfigPatch, MouseConfigSnapshot } from '@shared/config'
import type { MacroBindingMap, MacroSyncResult, MouseMacro } from '@shared/macros'

function invoke<T>(method: string, ...args: unknown[]): Promise<T> {
  return window.twoinhub.module.invoke<T>(MOUSE_MODULE_ID, method, ...args)
}

function on<T>(event: string, listener: (payload: T) => void): () => void {
  return window.twoinhub.module.on(MOUSE_MODULE_ID, event, (payload) => listener(payload as T))
}

export interface MacroBindingUsage {
  macroId: string
  currentProfileId: number
  currentProfileCount: number
  allProfilesCount: number
  perProfile: Record<number, number>
}

export interface MacroRemoveResult {
  macros: MouseMacro[]
  lastSyncedSignature?: string | null
  snapshot: MouseConfigSnapshot
  cleared: {
    currentProfileId: number
    currentProfileCount: number
    allProfilesCount: number
    perProfileCounts: Record<number, number>
  }
}

export type MacroSyncResponse = MacroSyncResult & {
  macros: MouseMacro[]
  lastSyncedSignature?: string | null
  snapshot: MouseConfigSnapshot
  message: string
}

export interface MouseApi {
  app: { info: () => Promise<AppInfo> }
  device: {
    list: () => Promise<DeviceInfo[]>
    refresh: () => Promise<DeviceInfo[]>
    setScope: (moduleId: string | null) => void
    onChanged: (listener: (devices: DeviceInfo[]) => void) => () => void
  }
  mouse: {
    readParams: (deviceId?: string) => Promise<MouseConfigSnapshot>
    applyParams: (patch: MouseConfigPatch, deviceId?: string) => Promise<MouseConfigSnapshot>
    setProfile: (profileId: number) => Promise<MouseConfigSnapshot>
    resetButtons: (deviceId?: string) => Promise<MouseConfigSnapshot>
    resetCurrentProfile: (deviceId?: string) => Promise<MouseConfigSnapshot>
    readBattery: (deviceId?: string) => Promise<{ batteryPercent: number | null; charging: boolean }>
    openMouseProperties: () => Promise<{ ok: boolean }>
    onChanged: (listener: (snapshot: MouseConfigSnapshot) => void) => () => void
  }
  macro: {
    list: () => Promise<{ macros: MouseMacro[]; lastSyncedSignature?: string | null }>
    save: (macros: MouseMacro[]) => Promise<{ macros: MouseMacro[] }>
    sync: (macros: MouseMacro[], deviceId?: string) => Promise<MacroSyncResponse>
    readDevice: (deviceId?: string) => Promise<MacroSyncResponse>
    bindingUsage: (macroId: string, activeProfileId?: number) => Promise<MacroBindingUsage>
    remove: (macroId: string, deviceId?: string) => Promise<MacroRemoveResult>
    importDialog: () => Promise<{ canceled: boolean; macros: MouseMacro[] }>
    exportDialog: (payload: { macros?: MouseMacro[]; macroId?: string; all?: boolean }) => Promise<{ canceled: boolean; filePath: string | null }>
    readBindings: () => Promise<{ bindings: MacroBindingMap }>
    saveBindings: (bindings: MacroBindingMap) => Promise<{ bindings: MacroBindingMap }>
  }
  presentation: {
    read: (deviceId: string) => Promise<{ skinIndex: number | null }>
    save: (deviceId: string, skinIndex: number) => Promise<{ ok: boolean; skinIndex: number | null }>
  }
}

export const api: MouseApi = {
  app: { info: () => window.twoinhub.app.info() },
  device: {
    list: () => window.twoinhub.device.list(),
    refresh: () => window.twoinhub.device.refresh(),
    setScope: (moduleId) => window.twoinhub.device.setScope(moduleId),
    onChanged: (listener) => window.twoinhub.device.onChanged(listener),
  },
  mouse: {
    readParams: (deviceId) => invoke<MouseConfigSnapshot>('params.read', deviceId),
    applyParams: (patch, deviceId) => invoke<MouseConfigSnapshot>('config.apply', { deviceId, patch }),
    setProfile: (profileId) => invoke<MouseConfigSnapshot>('profile.set', profileId),
    resetButtons: (deviceId) => invoke<MouseConfigSnapshot>('buttons.reset', deviceId),
    resetCurrentProfile: (deviceId) => invoke<MouseConfigSnapshot>('profile.resetCurrent', deviceId),
    readBattery: (deviceId) => invoke('battery.read', deviceId),
    openMouseProperties: () => invoke<{ ok: boolean }>('settings.openMouseProperties'),
    onChanged: (listener) => on<MouseConfigSnapshot>('mouse.changed', listener),
  },
  macro: {
    list: () => invoke<{ macros: MouseMacro[]; lastSyncedSignature?: string | null }>('macros.list'),
    save: (macros) => invoke<{ macros: MouseMacro[] }>('macros.save', { macros }),
    sync: (macros, deviceId) => invoke<MacroSyncResponse>('macros.sync', { macros, deviceId }),
    readDevice: (deviceId) => invoke<MacroSyncResponse>('macros.readDevice', { deviceId }),
    bindingUsage: (macroId, activeProfileId) => invoke<MacroBindingUsage>('macros.bindingUsage', { macroId, activeProfileId }),
    remove: (macroId, deviceId) => invoke<MacroRemoveResult>('macros.remove', { macroId, deviceId }),
    importDialog: () => invoke<{ canceled: boolean; macros: MouseMacro[] }>('macros.importDialog'),
    exportDialog: (payload) => invoke<{ canceled: boolean; filePath: string | null }>('macros.exportDialog', payload),
    readBindings: () => invoke<{ bindings: MacroBindingMap }>('macros.bindings.read'),
    saveBindings: (bindings) => invoke<{ bindings: MacroBindingMap }>('macros.bindings.save', { bindings }),
  },
  presentation: {
    read: (deviceId) => invoke<{ skinIndex: number | null }>('home.presentation', deviceId),
    save: (deviceId, skinIndex) => invoke<{ ok: boolean; skinIndex: number | null }>('presentation.saveSkin', deviceId, skinIndex),
  },
}
