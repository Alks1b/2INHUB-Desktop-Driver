import { contextBridge, ipcRenderer, webUtils } from 'electron'

import type { DeviceInfo } from '@shared/device'
import type { ModuleDescriptor } from '@shared/module'
import type { AppNotification, NotificationSettings, NoticeTone } from '@shared/notifications'
import type {
  ProfileActiveApp,
  ProfileApplyProgress,
  ProfileBindingsDoc,
  ProfileForegroundInfo,
} from '@shared/profiles'
import { IPC, IPC_EVENTS, isModuleEventMessage, type TwoInHubApi } from '@shared/ipc'

let deviceScope: string | null = null

const api: TwoInHubApi = {
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo),
    openDataDir: () => ipcRenderer.invoke(IPC.appOpenDataDir),
    openLogsDir: () => ipcRenderer.invoke(IPC.appOpenLogs),
    copyDiagnostics: () => ipcRenderer.invoke(IPC.appCopyDiagnostics),
    exportDiagnostics: () => ipcRenderer.invoke(IPC.appExportDiagnostics),
    exportSettingsBackup: () => ipcRenderer.invoke(IPC.appExportSettingsBackup),
    importSettingsBackup: () => ipcRenderer.invoke(IPC.appImportSettingsBackup),
    displays: () => ipcRenderer.invoke(IPC.appDisplays),
    onNavigate: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, target: string) => {
        listener(target as Parameters<typeof listener>[0])
      }
      ipcRenderer.on(IPC_EVENTS.appNavigate, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.appNavigate, handler)
      }
    },
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.windowMinimize),
    toggleMaximize: () => ipcRenderer.send(IPC.windowToggleMaximize),
    close: () => ipcRenderer.send(IPC.windowClose),
  },
  device: {
    list: () => ipcRenderer.invoke(IPC.deviceList, deviceScope),
    refresh: () => ipcRenderer.invoke(IPC.deviceRefresh, deviceScope),
    listAll: () => ipcRenderer.invoke(IPC.deviceList),
    refreshAll: () => ipcRenderer.invoke(IPC.deviceRefresh),
    setConnected: (deviceId, connected) =>
      ipcRenderer.invoke(IPC.deviceSetConnected, deviceId, connected, deviceScope),
    onChanged: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, devices: DeviceInfo[]) => {
        listener(
          deviceScope
            ? devices.filter(
                (device) => (device as { moduleId?: string }).moduleId === deviceScope,
              )
            : devices,
        )
      }
      ipcRenderer.on(IPC_EVENTS.devicesChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.devicesChanged, handler)
      }
    },
    onChangedAll: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, devices: DeviceInfo[]) => {
        listener(devices)
      }
      ipcRenderer.on(IPC_EVENTS.devicesChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.devicesChanged, handler)
      }
    },
    setScope: (moduleId) => {
      deviceScope = moduleId || null
      ipcRenderer.send(IPC.deviceSetScope, deviceScope)
    },
  },
  module: {
    list: () => ipcRenderer.invoke(IPC.moduleList),
    invoke: (moduleId, method, ...args) =>
      ipcRenderer.invoke(IPC.moduleInvoke, moduleId, method, args),
    backgroundState: (moduleId, deviceId) =>
      ipcRenderer.invoke(IPC.moduleBackgroundState, moduleId, deviceId),
    on: (moduleId, event, listener) => {
      const handler = (_event: Electron.IpcRendererEvent, message: unknown) => {
        if (!isModuleEventMessage(message)) return
        if (message.moduleId !== moduleId || message.event !== event) return
        listener(message.payload)
      }
      ipcRenderer.on(IPC_EVENTS.moduleEvent, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.moduleEvent, handler)
      }
    },
    setEnabled: (moduleId, enabled) =>
      ipcRenderer.invoke(IPC.moduleSetEnabled, moduleId, enabled),
    reload: () => ipcRenderer.invoke(IPC.moduleReload),
    importArchive: (zipPath, replaceExisting) =>
      ipcRenderer.invoke(IPC.moduleImportArchive, zipPath, replaceExisting),
    pathForFile: (file) =>
      webUtils.getPathForFile(file as Parameters<typeof webUtils.getPathForFile>[0]),
    diagnostics: () => ipcRenderer.invoke(IPC.moduleDiagnostics),
    uninstall: (moduleId) => ipcRenderer.invoke(IPC.moduleUninstall, moduleId),
    openDirectory: (moduleId) => ipcRenderer.invoke(IPC.moduleOpenDirectory, moduleId),
    onChanged: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, modules: ModuleDescriptor[]) => {
        listener(modules)
      }
      ipcRenderer.on(IPC_EVENTS.modulesChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.modulesChanged, handler)
      }
    },
  },
  notifications: {
    get: () => ipcRenderer.invoke(IPC.notificationsGet),
    onUpdate: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, items: AppNotification[]) => {
        listener(items)
      }
      ipcRenderer.on(IPC_EVENTS.notificationsUpdate, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.notificationsUpdate, handler)
      }
    },
    onConfig: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, config: NotificationSettings) => {
        listener(config)
      }
      ipcRenderer.on(IPC_EVENTS.notificationsConfigUpdate, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.notificationsConfigUpdate, handler)
      }
    },
    dismiss: (id) => ipcRenderer.send(IPC.notificationsDismiss, id),
    activate: (id) => ipcRenderer.send(IPC.notificationsActivate, id),
    pause: (id) => ipcRenderer.send(IPC.notificationsPause, id),
    resume: (id) => ipcRenderer.send(IPC.notificationsResume, id),
    setSize: (height) => ipcRenderer.send(IPC.notificationsSetSize, height),
    history: () => ipcRenderer.invoke(IPC.notificationsHistoryGet),
    clearHistory: () => ipcRenderer.send(IPC.notificationsHistoryClear),
    testSound: (tone) => ipcRenderer.send(IPC.notificationsTestSound, tone),
    onPlaySound: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, tone: NoticeTone) => listener(tone)
      ipcRenderer.on(IPC_EVENTS.notificationsPlaySound, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.notificationsPlaySound, handler)
      }
    },
    pauseState: () => ipcRenderer.invoke(IPC.notificationsPauseGet),
    setPausedUntil: (until) => ipcRenderer.invoke(IPC.notificationsPauseSet, until),
    onPauseState: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, pausedUntil: number | null) =>
        listener(pausedUntil)
      ipcRenderer.on(IPC_EVENTS.notificationsPauseChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.notificationsPauseChanged, handler)
      }
    },
  },
  theme: {
    read: () => ipcRenderer.invoke(IPC.themeRead),
    save: (settings) => ipcRenderer.invoke(IPC.themeSave, settings),
    importWallpaper: () => ipcRenderer.invoke(IPC.themeImportWallpaper),
    removeWallpaper: (id) => ipcRenderer.invoke(IPC.themeRemoveWallpaper, id),
  },
  settings: {
    read: () => ipcRenderer.invoke(IPC.settingsRead),
    save: (settings) => ipcRenderer.invoke(IPC.settingsSave, settings),
    testNotification: () => ipcRenderer.invoke(IPC.settingsTestNotification),
    onChanged: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, settings: Parameters<typeof listener>[0]) => {
        listener(settings)
      }
      ipcRenderer.on(IPC_EVENTS.settingsChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.settingsChanged, handler)
      }
    },
  },
  profiles: {
    get: () => ipcRenderer.invoke(IPC.profilesGet),
    saveBindings: (doc) => ipcRenderer.invoke(IPC.profilesSaveBindings, doc),
    listModels: () => ipcRenderer.invoke(IPC.profilesListModels),
    applyDefault: (reason) => ipcRenderer.invoke(IPC.profilesApplyDefault, reason),
    applyRule: (appId, reason) => ipcRenderer.invoke(IPC.profilesApplyRule, appId, reason),
    applyConfig: (deviceKey, configId, reason) =>
      ipcRenderer.invoke(IPC.profilesApplyConfig, deviceKey, configId, reason),
    exportBundle: () => ipcRenderer.invoke(IPC.profilesExport),
    importBundle: () => ipcRenderer.invoke(IPC.profilesImport),
    pickExe: () => ipcRenderer.invoke(IPC.profilesPickExe),
    listProcesses: () => ipcRenderer.invoke(IPC.profilesListProcesses),
    onChanged: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, doc: ProfileBindingsDoc) => {
        listener(doc)
      }
      ipcRenderer.on(IPC_EVENTS.profilesChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.profilesChanged, handler)
      }
    },
    onProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: ProfileApplyProgress) => {
        listener(progress)
      }
      ipcRenderer.on(IPC_EVENTS.profilesProgress, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.profilesProgress, handler)
      }
    },
    onActiveApp: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, active: ProfileActiveApp) => {
        listener(active)
      }
      ipcRenderer.on(IPC_EVENTS.profilesActiveApp, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.profilesActiveApp, handler)
      }
    },
    onForeground: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, info: ProfileForegroundInfo) => {
        listener(info)
      }
      ipcRenderer.on(IPC_EVENTS.profilesForeground, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.profilesForeground, handler)
      }
    },
  },
}

contextBridge.exposeInMainWorld('twoinhub', api)