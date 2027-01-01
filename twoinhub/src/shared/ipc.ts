import type { DeviceInfo } from './device'
import type { GlobalSettings } from './global-settings'
import type {
  AppNotification,
  DisplayOption,
  NotificationHistoryEntry,
  NotificationSettings,
  NoticeTone,
} from './notifications'
import type {
  ModuleDescriptor,
  ModuleEventMessage,
  ModuleImportResult,
  ModuleScanIssue,
} from './module'
import type {
  ProfileActiveApp,
  ProfileApplyProgress,
  ProfileApplyReason,
  ProfileBindingsDoc,
  ProfileExportResult,
  ProfileForegroundInfo,
  ProfileImportResult,
  ProfileModelSummary,
  ProfilePickExeResult,
  ProfileRunningApp,
  ProfileShellState,
} from './profiles'
import type { ThemeImportResult, ThemeSettings, ThemeState } from './theme'

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  dataDir: string
}

/** IPC request channels used by preload -> main. */
export const IPC = {
  appInfo: 'app:info',
  appOpenDataDir: 'app:open-data-dir',
  appCopyDiagnostics: 'app:copy-diagnostics',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  deviceList: 'device:list',
  deviceRefresh: 'device:refresh',
  deviceSetConnected: 'device:set-connected',
  deviceSetScope: 'device:set-scope',
  moduleList: 'module:list',
  moduleDiagnostics: 'module:diagnostics',
  moduleInvoke: 'module:invoke',
  moduleSetEnabled: 'module:set-enabled',
  moduleBackgroundState: 'module:background-state',
  moduleReload: 'module:reload',
  moduleImportArchive: 'module:import-archive',
  moduleUninstall: 'module:uninstall',
  moduleOpenDirectory: 'module:open-directory',
  themeRead: 'theme:read',
  themeSave: 'theme:save',
  themeImportWallpaper: 'theme:import-wallpaper',
  themeRemoveWallpaper: 'theme:remove-wallpaper',
  settingsRead: 'settings:read',
  settingsSave: 'settings:save',
  settingsTestNotification: 'settings:test-notification',
  profilesGet: 'profiles:get',
  profilesSaveBindings: 'profiles:save-bindings',
  profilesListModels: 'profiles:list-models',
  profilesApplyDefault: 'profiles:apply-default',
  profilesApplyRule: 'profiles:apply-rule',
  profilesApplyConfig: 'profiles:apply-config',
  profilesExport: 'profiles:export',
  profilesImport: 'profiles:import',
  profilesPickExe: 'profiles:pick-exe',
  profilesListProcesses: 'profiles:list-processes',
  notificationsGet: 'notifications:get',
  notificationsDismiss: 'notifications:dismiss',
  notificationsActivate: 'notifications:activate',
  notificationsPause: 'notifications:pause',
  notificationsResume: 'notifications:resume',
  notificationsSetSize: 'notifications:set-size',
  notificationsHistoryGet: 'notifications:history-get',
  notificationsHistoryClear: 'notifications:history-clear',
  notificationsTestSound: 'notifications:test-sound',
  notificationsPauseGet: 'notifications:pause-get',
  notificationsPauseSet: 'notifications:pause-set',
  appOpenLogs: 'app:open-logs',
  appExportDiagnostics: 'app:export-diagnostics',
  appExportSettingsBackup: 'app:export-settings-backup',
  appImportSettingsBackup: 'app:import-settings-backup',
  appDisplays: 'app:displays',
} as const

/** Push events used by main -> renderer. */
export const IPC_EVENTS = {
  devicesChanged: 'device:changed',
  modulesChanged: 'module:changed',
  moduleEvent: 'module:event',
  profilesChanged: 'profiles:changed',
  profilesProgress: 'profiles:progress',
  profilesActiveApp: 'profiles:active-app',
  profilesForeground: 'profiles:foreground',
  notificationsUpdate: 'notifications:update',
  notificationsConfigUpdate: 'notifications:config-update',
  notificationsPlaySound: 'notifications:play-sound',
  notificationsPauseChanged: 'notifications:pause-changed',
  settingsChanged: 'settings:changed',
  appNavigate: 'app:navigate',
} as const

export type AppNavigateTarget =
  | 'home'
  | 'profiles'
  | 'theme'
  | 'settings'
  | 'modules'
  | 'notifications'
  | 'about'
  | 'diagnostics'

export interface DiagnosticsExportResult {
  canceled: boolean
  filePath: string | null
  bytes?: number
  entries?: number
}

export interface SettingsBackupExportResult {
  canceled: boolean
  filePath: string | null
}

export interface SettingsBackupImportResult {
  canceled: boolean
  filePath: string | null
  applied: string[]
}

/** The only API exposed to the renderer through contextBridge. */
export interface TwoInHubApi {
  app: {
    info: () => Promise<AppInfo>
    openDataDir: () => Promise<boolean>
    openLogsDir: () => Promise<boolean>
    copyDiagnostics: () => Promise<boolean>
    exportDiagnostics: () => Promise<DiagnosticsExportResult>
    exportSettingsBackup: () => Promise<SettingsBackupExportResult>
    importSettingsBackup: () => Promise<SettingsBackupImportResult>
    displays: () => Promise<DisplayOption[]>
    onNavigate: (listener: (target: AppNavigateTarget) => void) => () => void
  }
  window: {
    minimize: () => void
    toggleMaximize: () => void
    close: () => void
  }
  device: {
    list: () => Promise<DeviceInfo[]>
    refresh: () => Promise<DeviceInfo[]>
    /** Unscoped list for the shell (always all providers, even while a module workspace is mounted). */
    listAll: () => Promise<DeviceInfo[]>
    refreshAll: () => Promise<DeviceInfo[]>
    setConnected: (deviceId: string, connected: boolean) => Promise<DeviceInfo[]>
    onChanged: (listener: (devices: DeviceInfo[]) => void) => () => void
    /** Unscoped device-change stream for the shell. */
    onChangedAll: (listener: (devices: DeviceInfo[]) => void) => () => void
    /** Scopes device list/events to one feature module while its workspace is mounted. */
    setScope: (moduleId: string | null) => void
  }
  module: {
    /** Lists feature modules installed in the driver's modules directory. */
    list: () => Promise<ModuleDescriptor[]>
    /** Generic command channel into a feature module backend. */
    invoke: <T = unknown>(moduleId: string, method: string, ...args: unknown[]) => Promise<T>
    /** Passive background-output state peek (never wakes a dormant module backend). */
    backgroundState: (
      moduleId: string,
      deviceId: string,
    ) => Promise<{ available: boolean; musicRunning: boolean; gifRunning: boolean }>
    /** Subscribes to push events emitted by a feature module. */
    on: (
      moduleId: string,
      event: string,
      listener: (payload: unknown) => void,
    ) => () => void
    /** Enables or disables an installed module and persists the preference. */
    setEnabled: (moduleId: string, enabled: boolean) => Promise<ModuleDescriptor[]>
    /** Rescans the modules directory and reloads module backends. */
    reload: () => Promise<ModuleDescriptor[]>
    /** Opens a .2inmod picker (or imports a supplied path) and installs or updates a module package. */
    importArchive: (zipPath?: string, replaceExisting?: boolean) => Promise<ModuleImportResult>
    /** Resolves the local path of a File dropped onto the module page. */
    pathForFile: (file: unknown) => string
    /** Lists module folders that could not be parsed during the last scan. */
    diagnostics: () => Promise<ModuleScanIssue[]>
    /** Removes a user-imported module; bundled modules cannot be uninstalled. */
    uninstall: (moduleId: string) => Promise<ModuleDescriptor[]>
    /** Opens a module's installed directory in the system file manager. */
    openDirectory: (moduleId: string) => Promise<boolean>
    /** Subscribes to module list changes (enable/disable/reload). */
    onChanged: (listener: (modules: ModuleDescriptor[]) => void) => () => void
  }
  notifications: {
    /** Snapshot of the cards currently shown in the global bottom-right overlay window. */
    get: () => Promise<AppNotification[]>
    onUpdate: (listener: (items: AppNotification[]) => void) => () => void
    /** Live overlay layout/behavior config pushed from main after settings changes. */
    onConfig: (listener: (config: NotificationSettings) => void) => () => void
    dismiss: (id: number) => void
    /** Open the main window from a clicked card (also dismisses it). */
    activate: (id: number) => void
    pause: (id: number) => void
    resume: (id: number) => void
    /** Reports the rendered stack height so main can size and position the overlay window. */
    setSize: (height: number) => void
    /** Newest-first persisted history of notifications that were actually shown. */
    history: () => Promise<NotificationHistoryEntry[]>
    clearHistory: () => void
    /** Preview the configured notification chime from the settings page. */
    testSound: (tone?: NoticeTone) => void
    onPlaySound: (listener: (tone: NoticeTone) => void) => () => void
    /** Timed manual pause state (epoch ms), null when not paused. */
    pauseState: () => Promise<number | null>
    setPausedUntil: (until: number | null) => Promise<number | null>
    onPauseState: (listener: (pausedUntil: number | null) => void) => () => void
  }
  theme: {
    read: () => Promise<ThemeState>
    save: (settings: ThemeSettings) => Promise<ThemeSettings>
    importWallpaper: () => Promise<ThemeImportResult>
    removeWallpaper: (id: string) => Promise<ThemeState>
  }
  settings: {
    read: () => Promise<GlobalSettings>
    save: (settings: GlobalSettings) => Promise<GlobalSettings>
    testNotification: () => Promise<boolean>
    /** Fires when the main process changes settings itself (e.g. tray pause toggle). */
    onChanged: (listener: (settings: GlobalSettings) => void) => () => void
  }
  profiles: {
    /** Shell state: binding table + per-model config summaries + active foreground app. */
    get: () => Promise<ProfileShellState>
    saveBindings: (doc: ProfileBindingsDoc) => Promise<ProfileBindingsDoc>
    listModels: () => Promise<ProfileModelSummary[]>
    applyDefault: (reason?: ProfileApplyReason) => Promise<ProfileApplyProgress>
    applyRule: (appId: string, reason?: ProfileApplyReason) => Promise<ProfileApplyProgress>
    /** Push one config to its device right away (card 下发 button). */
    applyConfig: (deviceKey: string, configId: string, reason?: ProfileApplyReason) => Promise<ProfileApplyProgress>
    exportBundle: () => Promise<ProfileExportResult>
    importBundle: () => Promise<ProfileImportResult>
    /** Opens the native exe picker; resolves the chosen executable's file name. */
    pickExe: () => Promise<ProfilePickExeResult>
    /** Currently running desktop apps (visible windows, deduped by exe) for the picker list. */
    listProcesses: () => Promise<ProfileRunningApp[]>
    onChanged: (listener: (doc: ProfileBindingsDoc) => void) => () => void
    onProgress: (listener: (progress: ProfileApplyProgress) => void) => () => void
    onActiveApp: (listener: (active: ProfileActiveApp) => void) => () => void
    /** Fires whenever the foreground window's executable changes (any exe, rule or not). */
    onForeground: (listener: (info: ProfileForegroundInfo) => void) => () => void
  }
}

export function isModuleEventMessage(value: unknown): value is ModuleEventMessage {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Partial<ModuleEventMessage>
  return typeof message.moduleId === 'string' && typeof message.event === 'string'
}