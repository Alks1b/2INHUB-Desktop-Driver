import { app, BrowserWindow, clipboard, dialog, ipcMain, screen, shell } from 'electron'
import type { OpenDialogOptions } from 'electron'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { IPC, IPC_EVENTS } from '@shared/ipc'
import { NOTIFICATION_OVERLAY_TITLE } from '@shared/notifications'
import type {
  ProfileExportResult,
  ProfileImportResult,
  ProfilePickExeResult,
  ProfileRunningApp,
} from '@shared/profiles'

import type { ModuleService } from '../services/module-service'
import { writeDiagnosticsArchive } from '../services/diagnostics-export'
import { listRunningWindowApps } from '../services/foreground-monitor'
import type { NotificationService } from '../services/notification-service'
import type { ProfileService } from '../services/profile-service'
import type { SettingsService } from '../services/settings-service'
import type { ThemeService } from '../services/theme-service'
import { writeFileAtomic } from '../services/atomic-write'

/** Test hook: queue `.2inmod` paths in TWOINHUB_MODULE_IMPORT_FILE (';'-separated). */
function consumeImportTestPath(): string | null {
  if (app.isPackaged) return null
  const key = 'TWOINHUB_MODULE_IMPORT_FILE'
  const queued = process.env[key]
  if (!queued) return null
  const parts = queued.split(';').filter(Boolean)
  const next = parts.shift() ?? null
  if (parts.length > 0) process.env[key] = parts.join(';')
  else delete process.env[key]
  return next
}

/** Test hook: profiles export/import use fixed file paths instead of the native dialog (dev only). */
function consumeProfilesTestPath(key: string): string | null {
  if (app.isPackaged) return null
  const queued = process.env[key]
  if (!queued) return null
  const parts = queued.split(';').filter(Boolean)
  const next = parts.shift() ?? null
  if (parts.length > 0) process.env[key] = parts.join(';')
  else delete process.env[key]
  return next
}

/** Apply the configured UI zoom to every non-overlay window. */
export function applyUiScaleToWindows(scale: number): void {
  const factor = Math.min(1.3, Math.max(0.8, (Number.isFinite(scale) ? scale : 100) / 100))
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.getTitle() === NOTIFICATION_OVERLAY_TITLE) continue
    try {
      win.webContents.setZoomFactor(factor)
    } catch {
      // Window may still be loading; createMainWindow applies the factor on load too.
    }
  }
}

function broadcastSettingsChanged(settings: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.getTitle() === NOTIFICATION_OVERLAY_TITLE) continue
    try {
      win.webContents.send(IPC_EVENTS.settingsChanged, settings)
    } catch {
      // ignore tearing-down windows
    }
  }
}

function stampForFile(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '')
}

/**
 * Register driver-core IPC handlers only.
 * Feature (keyboard) commands go through `module:invoke` and the module backend.
 */
export function registerIpc(
  moduleService: ModuleService,
  themeService: ThemeService,
  settingsService: SettingsService,
  profileService: ProfileService,
  notificationService: NotificationService,
): void {
  // Only the notification overlay is allowed to call notification IPC; every other
  // channel rejects calls from the overlay renderer (it shares the main preload).
  const isOverlaySender = (event: {
    senderFrame?: { url?: string } | null
    sender?: { getURL?: () => string }
  }): boolean => {
    let url = ''
    try {
      url = event.senderFrame?.url || event.sender?.getURL?.() || ''
    } catch {
      url = ''
    }
    return /(?:^|[\\/])overlay\.html(?:[?#]|$)/i.test(url)
  }
  const isNotificationChannel = (channel: string): boolean => channel.startsWith('notifications:')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handle = (channel: string, listener: (...args: any[]) => any): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isNotificationChannel(channel) && isOverlaySender(event)) {
        throw new Error('该操作仅允许主窗口调用')
      }
      return listener(event, ...args)
    })
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const on = (channel: string, listener: (...args: any[]) => any): void => {
    ipcMain.on(channel, (event, ...args) => {
      if (!isNotificationChannel(channel) && isOverlaySender(event)) return
      listener(event, ...args)
    })
  }
  let pendingImportConfirm: { filePath: string; moduleId: string; expiresAt: number } | null = null

  handle(IPC.appInfo, () => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    dataDir: settingsService.dataDir,
  }))

  handle(IPC.appOpenDataDir, async () => {
    const failure = await shell.openPath(settingsService.dataDir)
    if (failure) throw new Error(failure)
    return true
  })

  handle(IPC.appCopyDiagnostics, () => {
    const lines = [
      `应用：${app.getName()} v${app.getVersion()}`,
      `Electron：${process.versions.electron}`,
      `Chromium：${process.versions.chrome}`,
      `Node.js：${process.versions.node}`,
      `平台：${process.platform} ${process.arch}`,
      `数据目录：${settingsService.dataDir}`,
    ]
    clipboard.writeText(lines.join('\n'))
    return true
  })

  handle(IPC.appOpenLogs, async () => {
    const dir = join(settingsService.dataDir, 'logs')
    try {
      mkdirSync(dir, { recursive: true })
    } catch {
      // openPath will report a readable failure below.
    }
    const failure = await shell.openPath(dir)
    if (failure) throw new Error(failure)
    return true
  })

  handle(IPC.appDisplays, () => {
    const primary = screen.getPrimaryDisplay()
    const primaryPoint = {
      x: primary.bounds.x + primary.bounds.width / 2,
      y: primary.bounds.y + primary.bounds.height / 2,
    }
    return screen.getAllDisplays().map((display, index) => {
      const center = {
        x: display.bounds.x + display.bounds.width / 2,
        y: display.bounds.y + display.bounds.height / 2,
      }
      const isPrimary =
        display.id === primary.id ||
        (Math.abs(center.x - primaryPoint.x) < 2 && Math.abs(center.y - primaryPoint.y) < 2)
      return {
        id: display.id,
        label: `显示器 ${index + 1} · ${display.size.width}×${display.size.height}${isPrimary ? '（主）' : ''}`,
        primary: isPrimary,
        width: display.size.width,
        height: display.size.height,
      }
    })
  })

  handle(IPC.appExportDiagnostics, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const testPath = consumeProfilesTestPath('TWOINHUB_DIAGNOSTICS_EXPORT_FILE')
    let filePath = testPath
    if (!filePath) {
      const options = {
        title: '导出诊断信息',
        defaultPath: `2InHub-诊断信息-${stampForFile()}.zip`,
        filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
      }
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { canceled: true, filePath: null }
      filePath = result.filePath
    }
    const theme = await themeService.getState()
    let devices: unknown[] = []
    try {
      devices = await moduleService.deviceList()
    } catch {
      devices = []
    }
    let modules: unknown[] = []
    try {
      modules = moduleService.list()
    } catch {
      modules = []
    }
    const snapshot = {
      exportedAt: new Date().toISOString(),
      app: {
        name: app.getName(),
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        platform: process.platform,
        arch: process.arch,
        dataDir: settingsService.dataDir,
      },
      settings: settingsService.getSettings(),
      theme: theme.settings,
      modules,
      devices,
    }
    const written = await writeDiagnosticsArchive({
      filePath,
      dataDir: settingsService.dataDir,
      snapshot,
    })
    return { canceled: false, filePath, ...written }
  })

  handle(IPC.appExportSettingsBackup, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const testPath = consumeProfilesTestPath('TWOINHUB_SETTINGS_BACKUP_EXPORT_FILE')
    let filePath = testPath
    if (!filePath) {
      const options = {
        title: '导出设置备份',
        defaultPath: `2InHub-设置备份-${stampForFile()}.json`,
        filters: [{ name: '2InHub 设置备份', extensions: ['json'] }],
      }
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { canceled: true, filePath: null }
      filePath = result.filePath
    }
    const bundle = {
      app: '2InHub',
      kind: 'settings-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      globalSettings: settingsService.getSettings(),
      theme: await themeService.getState(),
      profiles: await profileService.exportBundle(),
    }
    await writeFileAtomic(filePath, JSON.stringify(bundle, null, 2))
    return { canceled: false, filePath }
  })

  handle(IPC.appImportSettingsBackup, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const testPath = consumeProfilesTestPath('TWOINHUB_SETTINGS_BACKUP_IMPORT_FILE')
    let filePath = testPath
    if (!filePath) {
      const options: OpenDialogOptions = {
        title: '导入设置备份',
        properties: ['openFile'],
        filters: [{ name: '2InHub 设置备份', extensions: ['json'] }],
      }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths[0]) return { canceled: true, filePath: null, applied: [] }
      filePath = result.filePaths[0]
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(filePath, 'utf8'))
    } catch {
      throw new Error('无法读取设置备份（不是有效的 JSON）')
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as Record<string, unknown>).kind !== 'settings-backup' ||
      (parsed as Record<string, unknown>).version !== 1
    ) {
      throw new Error('不是有效的 2InHub 设置备份文件')
    }
    const bundle = parsed as Record<string, unknown>
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null && !Array.isArray(value)
    if (bundle.globalSettings !== undefined && !isRecord(bundle.globalSettings)) {
      throw new Error('设置备份中的全局设置格式无效')
    }
    if (bundle.theme !== undefined && !isRecord(bundle.theme)) {
      throw new Error('设置备份中的主题数据格式无效')
    }
    if (bundle.profiles !== undefined) {
      const profiles = bundle.profiles
      if (
        !isRecord(profiles) ||
        profiles.kind !== 'profiles-export' ||
        profiles.version !== 1
      ) {
        throw new Error('设置备份中的我的配置格式无效')
      }
    }
    if (
      bundle.globalSettings === undefined &&
      bundle.theme === undefined &&
      bundle.profiles === undefined
    ) {
      throw new Error('设置备份中没有可恢复的内容')
    }
    // Snapshot first so a late failure can restore what was already applied.
    const previousSettings = settingsService.getSettings()
    const previousTheme = await themeService.getState()
    const previousProfiles =
      bundle.profiles !== undefined ? await profileService.exportBundle() : null
    const applied: string[] = []
    try {
      if (bundle.globalSettings !== undefined) {
        const saved = await settingsService.saveSettings(bundle.globalSettings)
        notificationService.applySettings(saved.notifications)
        applyUiScaleToWindows(saved.uiScale)
        broadcastSettingsChanged(saved)
        applied.push('全局与通知设置')
      }
      if (bundle.theme !== undefined) {
        await themeService.restoreBackupState(bundle.theme)
        applied.push('主题与壁纸')
      }
      if (bundle.profiles !== undefined) {
        await profileService.importBundle(bundle.profiles)
        applied.push('我的配置')
      }
    } catch (error) {
      // Best-effort rollback of everything already applied in this request.
      if (previousProfiles && applied.includes('我的配置')) {
        await profileService.importBundle(previousProfiles).catch(() => undefined)
      }
      if (applied.includes('主题与壁纸')) {
        await themeService.restoreBackupState(previousTheme).catch(() => undefined)
      }
      if (applied.includes('全局与通知设置')) {
        try {
          const restored = await settingsService.saveSettings(previousSettings)
          notificationService.applySettings(restored.notifications)
          applyUiScaleToWindows(restored.uiScale)
          broadcastSettingsChanged(restored)
        } catch {
          // Keep the original error; rollback failure is logged by the caller toast.
        }
      }
      throw error
    }
    return { canceled: false, filePath, applied }
  })

  on(IPC.windowMinimize, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  on(IPC.windowToggleMaximize, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })

  on(IPC.windowClose, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  handle(IPC.deviceList, (_event, moduleId?: unknown) =>
    moduleService.deviceList(typeof moduleId === 'string' && moduleId ? moduleId : undefined),
  )
  handle(IPC.deviceRefresh, (_event, moduleId?: unknown) =>
    moduleService.deviceRefresh(typeof moduleId === 'string' && moduleId ? moduleId : undefined),
  )
  handle(
    IPC.deviceSetConnected,
    (_event, deviceId: string, connected: boolean, moduleId?: unknown) =>
      moduleService.deviceSetConnected(
        deviceId,
        Boolean(connected),
        typeof moduleId === 'string' && moduleId ? moduleId : undefined,
      ),
  )
  on(IPC.deviceSetScope, (_event, moduleId: unknown) => {
    moduleService.setActiveWorkspaceModule(typeof moduleId === 'string' && moduleId ? moduleId : null)
  })

  handle(IPC.moduleList, async () => {
    await moduleService.refreshManifestsIfChanged()
    return moduleService.list()
  })
  handle(IPC.moduleDiagnostics, () => moduleService.getScanIssues())
  handle(IPC.moduleInvoke, (_event, moduleId: string, method: string, args: unknown[]) =>
    moduleService.invoke(moduleId, method, Array.isArray(args) ? args : []),
  )
  handle(IPC.moduleSetEnabled, (_event, moduleId: string, enabled: boolean) =>
    moduleService.setEnabled(String(moduleId ?? ''), Boolean(enabled)),
  )
  handle(
    IPC.moduleBackgroundState,
    (_event, moduleId: unknown, deviceId: unknown) =>
      moduleService.queryBackgroundState(
        typeof moduleId === 'string' ? moduleId : '',
        typeof deviceId === 'string' ? deviceId : '',
      ),
  )
  handle(IPC.moduleReload, () => moduleService.reload())
  handle(
    IPC.moduleImportArchive,
    async (event, zipPath?: unknown, replaceExisting?: unknown) => {
      let filePath = typeof zipPath === 'string' && zipPath.trim() ? zipPath.trim() : null
      if (!filePath) filePath = consumeImportTestPath()
      if (!filePath) {
        const owner = BrowserWindow.fromWebContents(event.sender)
        const options: OpenDialogOptions = {
          title: '导入 2InHub 模块包',
          buttonLabel: '导入',
          properties: ['openFile'],
          filters: [{ name: '2InHub 模块 (*.2inmod)', extensions: ['2inmod'] }],
        }
        const result = owner
          ? await dialog.showOpenDialog(owner, options)
          : await dialog.showOpenDialog(options)
        const selected = result.filePaths[0]
        if (result.canceled || !selected) {
          return { canceled: true, modules: moduleService.list() }
        }
        filePath = selected
      }

      const wantsReplace = replaceExisting === true
      const confirmed =
        wantsReplace &&
        pendingImportConfirm !== null &&
        pendingImportConfirm.filePath === filePath &&
        pendingImportConfirm.expiresAt > Date.now()
      let outcome = await moduleService.installArchive(filePath, confirmed)
      if (outcome.needsConfirm) {
        if (!app.isPackaged && process.env['TWOINHUB_MODULE_IMPORT_OVERWRITE'] === '1') {
          outcome = await moduleService.installArchive(filePath, true)
        } else {
          // Remember the exact file/module we asked the user to confirm; a renderer
          // can no longer bypass the overwrite confirmation by just passing true.
          pendingImportConfirm = {
            filePath,
            moduleId: outcome.moduleId ?? '',
            expiresAt: Date.now() + 2 * 60_000,
          }
          return {
            canceled: false,
            needsConfirm: true,
            filePath,
            moduleId: outcome.moduleId,
            displayName: outcome.displayName,
            existingVersion: outcome.existingVersion,
            newVersion: outcome.newVersion,
            modules: outcome.modules,
          }
        }
      }
      pendingImportConfirm = null
      return {
        canceled: false,
        needsConfirm: false,
        filePath,
        updated: outcome.updated,
        module: outcome.module,
        modules: outcome.modules,
      }
    },
  )
  handle(IPC.moduleUninstall, (_event, moduleId: string) =>
    moduleService.uninstallModule(String(moduleId ?? '')),
  )
  handle(IPC.moduleOpenDirectory, async (_event, moduleId: string) => {
    const dir = moduleService.getModuleDirectory(String(moduleId ?? ''))
    if (!dir) throw new Error('模块目录不存在')
    const failure = await shell.openPath(dir)
    if (failure) throw new Error(failure)
    return true
  })

  handle(IPC.themeRead, () => themeService.getState())
  handle(IPC.themeSave, (_event, settings: unknown) => themeService.saveSettings(settings))
  handle(IPC.themeImportWallpaper, () => themeService.importWallpaper())
  handle(IPC.themeRemoveWallpaper, (_event, id: string) =>
    themeService.removeWallpaper(typeof id === 'string' ? id : ''),
  )

  handle(IPC.settingsRead, () => settingsService.getSettings())
  handle(IPC.settingsSave, async (_event, settings: unknown) => {
    const pending = settingsService.saveSettings(settings)
    // SettingsService applies the normalized value synchronously; make notification behavior
    // match immediately instead of waiting for the disk write to finish.
    const immediate = settingsService.getSettings()
    notificationService.applySettings(immediate.notifications)
    applyUiScaleToWindows(immediate.uiScale)
    try {
      const saved = await pending
      notificationService.applySettings(saved.notifications)
      applyUiScaleToWindows(saved.uiScale)
      broadcastSettingsChanged(saved)
      return saved
    } catch (error) {
      const reverted = settingsService.getSettings()
      notificationService.applySettings(reverted.notifications)
      applyUiScaleToWindows(reverted.uiScale)
      throw error
    }
  })
  handle(IPC.settingsTestNotification, () => notificationService.testNotification())

  handle(IPC.notificationsGet, () => notificationService.getItems())
  on(IPC.notificationsDismiss, (_event, id: unknown) => {
    if (typeof id === 'number' && Number.isFinite(id)) notificationService.dismiss(id)
  })
  on(IPC.notificationsActivate, (_event, id: unknown) => {
    if (typeof id === 'number' && Number.isFinite(id)) notificationService.activate(id)
  })
  on(IPC.notificationsPause, (_event, id: unknown) => {
    if (typeof id === 'number' && Number.isFinite(id)) notificationService.pause(id)
  })
  on(IPC.notificationsResume, (_event, id: unknown) => {
    if (typeof id === 'number' && Number.isFinite(id)) notificationService.resume(id)
  })
  on(IPC.notificationsSetSize, (_event, height: unknown) => {
    if (typeof height === 'number' && Number.isFinite(height)) notificationService.setSize(height)
  })
  handle(IPC.notificationsHistoryGet, () => notificationService.getHistory())
  on(IPC.notificationsHistoryClear, () => notificationService.clearHistory())
  on(IPC.notificationsTestSound, (_event, tone: unknown) => {
    notificationService.testSound(
      tone === 'info' || tone === 'success' || tone === 'warning' || tone === 'error'
        ? tone
        : 'success',
    )
  })
  handle(IPC.notificationsPauseGet, () => notificationService.getPausedUntil())
  handle(IPC.notificationsPauseSet, (_event, until: unknown) => {
    notificationService.setPausedUntil(
      typeof until === 'number' && Number.isFinite(until) ? until : null,
    )
    return notificationService.getPausedUntil()
  })

  handle(IPC.profilesGet, () => profileService.getState())
  handle(IPC.profilesSaveBindings, (_event, doc: unknown) =>
    profileService.saveBindings(doc),
  )
  handle(IPC.profilesListModels, () => profileService.listModels())
  handle(IPC.profilesApplyDefault, (_event, reason: unknown) =>
    profileService.applyDefault(
      typeof reason === 'string' ? (reason as Parameters<ProfileService['applyDefault']>[0]) : 'manual',
    ),
  )
  handle(IPC.profilesApplyRule, (_event, appId: unknown, reason: unknown) =>
    profileService.applyRule(
      typeof appId === 'string' ? appId : '',
      typeof reason === 'string' ? (reason as Parameters<ProfileService['applyRule']>[1]) : 'manual',
    ),
  )
  handle(
    IPC.profilesApplyConfig,
    (_event, deviceKey: unknown, configId: unknown, reason: unknown) =>
      profileService.applyConfig(
        typeof deviceKey === 'string' ? deviceKey : '',
        typeof configId === 'string' ? configId : '',
        typeof reason === 'string'
          ? (reason as Parameters<ProfileService['applyConfig']>[2])
          : 'manual',
      ),
  )

  handle(IPC.profilesExport, async (event): Promise<ProfileExportResult> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    const testPath = consumeProfilesTestPath('TWOINHUB_PROFILES_EXPORT_FILE')
    let filePath = testPath
    if (!filePath) {
      const options = {
        title: '导出我的配置',
        defaultPath: `2InHub-我的配置-${stamp}.json`,
        filters: [{ name: '2InHub 配置备份', extensions: ['json'] }],
      }
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) {
        return { canceled: true, filePath: null, moduleCount: 0, configCount: 0 }
      }
      filePath = result.filePath
    }
    const bundle = await profileService.exportBundle()
    await writeFileAtomic(filePath, JSON.stringify(bundle, null, 2))
    const models = await profileService.listModels().catch(() => [])
    return {
      canceled: false,
      filePath,
      moduleCount: Object.keys(bundle.modules).length,
      configCount: models.reduce((sum, model) => sum + model.configs.length, 0),
    }
  })

  handle(IPC.profilesImport, async (event): Promise<ProfileImportResult> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const testPath = consumeProfilesTestPath('TWOINHUB_PROFILES_IMPORT_FILE')
    let filePath: string | undefined = testPath ?? undefined
    if (!filePath) {
      const options: OpenDialogOptions = {
        title: '导入我的配置',
        properties: ['openFile'],
        filters: [{ name: '2InHub 配置备份', extensions: ['json'] }],
      }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      filePath = result.filePaths[0]
      if (result.canceled || !filePath) {
        return {
          canceled: true,
          filePath: null,
          importedModules: [],
          skippedModules: [],
          failedModules: [],
          bindingsImported: false,
        }
      }
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(filePath, 'utf8'))
    } catch {
      throw new Error('无法读取导出文件（不是有效的 JSON）')
    }
    const imported = await profileService.importBundle(parsed)
    return { canceled: false, filePath, ...imported }
  })

  handle(IPC.profilesPickExe, async (event): Promise<ProfilePickExeResult> => {
    const testPath = consumeProfilesTestPath('TWOINHUB_PROFILES_PICK_EXE_FILE')
    let filePath: string | undefined = testPath ?? undefined
    if (!filePath) {
      const window = BrowserWindow.fromWebContents(event.sender)
      const options: OpenDialogOptions = {
        title: '选择应用程序',
        properties: ['openFile'],
        filters: [{ name: '可执行文件', extensions: ['exe'] }],
      }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths[0]) {
        return { canceled: true, exe: null, name: null }
      }
      filePath = result.filePaths[0]
    }
    const base = basename(filePath)
    const exe = /\.exe$/i.test(base) ? base : `${base}.exe`
    return { canceled: false, exe, name: exe.replace(/\.exe$/i, '') }
  })

  handle(IPC.profilesListProcesses, (): ProfileRunningApp[] => listRunningWindowApps())
}