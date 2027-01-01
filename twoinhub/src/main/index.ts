import { app, BrowserWindow, Menu, dialog, screen } from 'electron'
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { computeFrameRatePolicy } from './frame-rate'
import { registerIpc } from './ipc'
import {
  ModuleService,
  registerModuleSchemePrivileges,
  resolveModulesDir,
} from './services/module-service'
import { flushGlobalLog, installGlobalLogger } from './services/global-logger'
import { ProfileService } from './services/profile-service'
import { SettingsService, launchedAtLogin } from './services/settings-service'
import { ThemeService } from './services/theme-service'
import { refreshAppEfficiencyMode, setAppEfficiencyMode } from './services/efficiency-mode'
import { isForegroundGameActive } from './services/foreground-monitor'
import { createTray, type TrayController } from './services/tray'
import { isPortableMode } from './services/portable-mode'
import { NotificationService } from './services/notification-service'
import { createMainWindow } from './window'
import { IPC_EVENTS, type AppNavigateTarget } from '@shared/ipc'

registerModuleSchemePrivileges()
if (process.platform === 'win32') app.setAppUserModelId('com.twoinhub.desktop')
const portableMode = isPortableMode()

// Test hook: automated probes can run against an isolated profile/config directory.
const overrideUserData = !app.isPackaged
  ? process.env['TWOINHUB_USER_DATA'] ?? process.env['BECODING_USER_DATA']
  : undefined
if (overrideUserData) app.setPath('userData', resolve(overrideUserData))

function resolvePortableDataDir(): string {
  if (overrideUserData) return resolve(overrideUserData)
  return app.isPackaged
    ? join(dirname(app.getPath('exe')), 'user-data')
    : resolve(app.getAppPath(), '..', 'user-data')
}

async function copyMissingTree(source: string, target: string): Promise<void> {
  if (!existsSync(source)) return
  const info = await stat(source)
  if (info.isDirectory()) {
    await mkdir(target, { recursive: true })
    for (const entry of await readdir(source)) {
      await copyMissingTree(join(source, entry), join(target, entry))
    }
    return
  }
  if (!existsSync(target)) {
    await mkdir(dirname(target), { recursive: true })
    await copyFile(source, target)
  }
}

/**
 * 把旧版 %APPDATA% 里的用户数据迁移到软件根目录 user-data/。
 * 只补缺失文件，不覆盖新目录里的现有数据；旧目录保留作备份。
 */
async function migrateLegacyUserData(dataDir: string): Promise<void> {
  // Explicit test/custom profiles must stay isolated from the machine's old %APPDATA% data.
  if (overrideUserData) return
  const dataDirKey = resolve(dataDir).toLowerCase()
  const candidates = [app.getPath('userData'), join(app.getPath('appData'), 'becoding')]
  const seen = new Set<string>()

  // Keyboard state is stored per model; older builds kept 凌豹K98Pro + S99 data in
  // the profile root, so place migrated files into their model-scoped folders.
  const k98Dir = join(dataDir, 'lingbao-k98pro')
  for (const legacyDir of candidates) {
    const legacyKey = resolve(legacyDir).toLowerCase()
    if (legacyKey === dataDirKey || seen.has(legacyKey)) continue
    seen.add(legacyKey)

    await copyMissingTree(join(legacyDir, 'device-config.json'), join(k98Dir, 'device-config.json'))
    await copyMissingTree(join(legacyDir, 'theme.json'), join(dataDir, 'theme.json'))
    await copyMissingTree(join(legacyDir, 'settings.json'), join(dataDir, 'settings.json'))
    await copyMissingTree(
      join(legacyDir, 'perkey-presets.json'),
      join(k98Dir, 'presets', 'perkey-presets.json'),
    )
    await copyMissingTree(join(legacyDir, 'vgn-s99'), join(dataDir, 'vgn-s99'))
    for (const dir of ['gif-library', 'wallpapers']) {
      const source = join(legacyDir, dir)
      const target = join(dataDir, dir)
      if (existsSync(source) && !existsSync(target)) {
        await copyMissingTree(source, target)
      }
    }
  }
}

async function prepareDataDir(): Promise<string> {
  const preferred = resolvePortableDataDir()
  try {
    await mkdir(preferred, { recursive: true })
    await migrateLegacyUserData(preferred)
    for (const sub of ['gif-library', 'wallpapers', 'modules']) {
      await mkdir(join(preferred, sub), { recursive: true })
    }
    return preferred
  } catch (error) {
    console.warn(`[twoinhub] cannot use data dir ${preferred}; falling back to userData:`, error)
    const fallback = app.getPath('userData')
    for (const sub of ['gif-library', 'wallpapers', 'modules']) {
      await mkdir(join(fallback, sub), { recursive: true })
    }
    return fallback
  }
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  // Install before any module backend/utility host starts so startup and HID logs
  // are persisted to <dataDir>/logs/2inhub-YYYY-MM-DD.log.
  installGlobalLogger(resolvePortableDataDir())

  let mainWindow: BrowserWindow | null = null
  let trayController: TrayController | null = null
  let moduleService: ModuleService | null = null
  let settingsService: SettingsService | null = null
  let profileService: ProfileService | null = null
  let notificationService: NotificationService | null = null
  let unsubscribeDeviceListener: (() => void) | null = null
  let deviceSnapshot: Map<
    string,
    { name: string; connected: boolean; connection: string }
  > | null = null
  let isQuitting = false
  const queuedModulePackages: string[] = []
  let runQueuedModuleImports: (() => void) | null = null
  const enqueueModulePackage = (candidate: string): void => {
    if (!candidate) return
    const normalized = candidate.trim().replace(/^"+|"+$/g, '')
    if (!normalized.toLowerCase().endsWith('.2inmod')) return
    const fullPath = resolve(normalized)
    if (!queuedModulePackages.includes(fullPath)) queuedModulePackages.push(fullPath)
    runQueuedModuleImports?.()
  }
  for (const arg of process.argv.slice(1)) enqueueModulePackage(arg)
  app.on('open-file', (event, filePath) => {
    event.preventDefault()
    enqueueModulePackage(filePath)
  })

  let trayReleaseTimer: ReturnType<typeof setTimeout> | null = null
  const cancelTrayRelease = (): void => {
    if (!trayReleaseTimer) return
    clearTimeout(trayReleaseTimer)
    trayReleaseTimer = null
  }
  /** Release the BrowserWindow after the renderer had a moment to flush pending writes. */
  const scheduleWindowRelease = (window: BrowserWindow): void => {
    cancelTrayRelease()
    trayReleaseTimer = setTimeout(() => {
      trayReleaseTimer = null
      if (isQuitting || window.isDestroyed() || window.isVisible()) return
      window.destroy()
    }, 1600)
    trayReleaseTimer.unref?.()
  }

  const showMainWindow = (): void => {
    cancelTrayRelease()
    if (!mainWindow || mainWindow.isDestroyed()) {
      // Window was released while hidden in the tray: recreate it and the renderer.
      const window = openMainWindow(true)
      window.once('ready-to-show', () => {
        if (!window.isDestroyed()) window.focus()
      })
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    if (!mainWindow.isVisible()) mainWindow.show()
    else mainWindow.focus()
  }

  const navigateMain = (target: AppNavigateTarget): void => {
    const deliver = (win: BrowserWindow): void => {
      const send = (): void => {
        if (win.isDestroyed()) return
        try {
          win.webContents.send(IPC_EVENTS.appNavigate, target)
        } catch {
          // renderer may be reloading; navigation is best-effort
        }
      }
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', () => {
          const timer = setTimeout(send, 140)
          timer.unref?.()
        })
      } else {
        const timer = setTimeout(send, 140)
        timer.unref?.()
      }
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      const win = openMainWindow(true)
      win.once('ready-to-show', () => {
        if (!win.isDestroyed()) win.focus()
      })
      deliver(win)
      return
    }
    showMainWindow()
    deliver(mainWindow)
  }

  const openMainWindow = (showOnReady = true): BrowserWindow => {
    const window = createMainWindow({ showOnReady })
    mainWindow = window
    window.webContents.once('did-finish-load', () => {
      if (window.isDestroyed()) return
      try {
        window.webContents.setZoomFactor(
          Math.min(1.3, Math.max(0.8, (settingsService?.getSettings().uiScale ?? 100) / 100)),
        )
      } catch {
        // zoom is cosmetic; ignore failures during teardown
      }
    })

    window.on('close', (event) => {
      if (isQuitting) return
      const closeBehavior = settingsService?.getSettings().closeBehavior ?? 'tray'
      if (closeBehavior === 'exit') {
        isQuitting = true
        app.quit()
        return
      }
      // Driver apps normally live in the tray. Only hide when a tray icon exists.
      if (trayController) {
        event.preventDefault()
        window.hide()
        // Background light output runs in module utilityProcesses; once hidden the
        // renderer/GPU window is not needed. Release the BrowserWindow shortly after
        // hide so tray mode keeps only main + tray + the active device host, and
        // recreate it on demand via tray / notification / second instance.
        setAppEfficiencyMode(true)
        scheduleWindowRelease(window)
        const currentSettings = settingsService?.getSettings()
        if (currentSettings && currentSettings.trayCloseHint && !currentSettings.trayHintShown) {
          notificationService?.push({
            category: 'device-connect',
            tone: 'info',
            title: '2InHub 已最小化到托盘',
            body: '设备服务仍在后台运行，点击卡片或托盘图标可重新打开',
            detail: '可在 设置 → 基础设置 中关闭此提示',
          })
          void settingsService
            ?.saveSettings({ ...currentSettings, trayHintShown: true })
            .catch(() => undefined)
        }
      }
    })
    window.on('show', () => {
      cancelTrayRelease()
      setAppEfficiencyMode(false)
      moduleService?.requestHidPoll()
    })
    window.on('minimize', () => setAppEfficiencyMode(true))
    window.on('restore', () => setAppEfficiencyMode(false))

    window.on('closed', () => {
      if (mainWindow === window) mainWindow = null
    })

    return window
  }

  app.on('second-instance', (_event, commandLine) => {
    showMainWindow()
    for (const arg of commandLine.slice(1)) enqueueModulePackage(arg)
  })

  // Startup enumeration (backends activating, mock fixtures connecting) settles before connection
  // notices are armed, so launching the app does not pop a toast for every already-present device.
  let deviceNoticesArmed = false
  let deviceArmTimer: NodeJS.Timeout | null = null
  let deviceNoticesRegisteredAt = Date.now()
  let deviceNoticeLastChangeAt = Date.now()
  const armDeviceNoticesAfterQuiet = (): void => {
    if (deviceNoticesArmed) return
    if (deviceArmTimer) clearTimeout(deviceArmTimer)
    // Keep startup enumeration silent for a short minimum window even when a slow backend
    // activates a few seconds after launch, then require 1.5s of quiet before arming.
    const target = Math.max(
      deviceNoticeLastChangeAt + 1500,
      deviceNoticesRegisteredAt + 4000,
    )
    const delay = Math.max(0, target - Date.now())
    deviceArmTimer = setTimeout(() => {
      deviceArmTimer = null
      deviceNoticesArmed = true
      deviceNoticesRegisteredAt = Date.now()
    }, delay)
    deviceArmTimer.unref?.()
  }
  const applyDeviceChange = (devices: Awaited<ReturnType<ModuleService['deviceList']>>): void => {
    const previous =
      deviceSnapshot ?? new Map<string, { name: string; connected: boolean; connection: string }>()
    const next = new Map<string, { name: string; connected: boolean; connection: string }>()
    for (const device of devices) {
      const wasConnected = previous.get(device.id)?.connected ?? false
      next.set(device.id, {
        name: device.name,
        connected: device.connected,
        connection: device.connection,
      })
      if (device.connected && !wasConnected) {
        if (deviceNoticesArmed) notificationService?.notifyDeviceConnected(device)
      } else if (!device.connected && wasConnected) {
        notificationService?.notifyDeviceDisconnected(device.name)
      }
    }
    // Devices removed from the list entirely also count as disconnected.
    for (const [id, prev] of previous) {
      if (next.has(id) || !prev.connected) continue
      notificationService?.notifyDeviceDisconnected(prev.name)
    }
    deviceSnapshot = next
    if (!deviceNoticesArmed) {
      deviceNoticeLastChangeAt = Date.now()
      armDeviceNoticesAfterQuiet()
    }
    // A device that just came back online catches up on the current profile context.
    profileService?.handleDevicesChanged()
  }

  app.whenReady().then(async () => {
    // 自绘无边框顶栏，不需要原生菜单；移除 Electron 默认菜单，
    // 否则 Ctrl+C / Ctrl+V / Ctrl+A 等会被菜单加速键吞掉，宏录制接收不到按键。
    Menu.setApplicationMenu(null)

    // Cap the compositor at <=90fps while keeping vsync sync by dividing the
    // display refresh rate (180Hz -> 90, 144Hz -> 72, 120Hz -> 60).
    // Refreshing-rate info is only available after app ready, so when a fake
    // vsync rate is needed, relaunch once with the Chromium switch applied.
    const frameRatePolicy = computeFrameRatePolicy(screen.getPrimaryDisplay().displayFrequency)
    const desiredVsyncArg =
      frameRatePolicy.fakeVsyncRate !== null ? String(frameRatePolicy.fakeVsyncRate) : ''
    const currentVsyncArg = app.commandLine.getSwitchValue('fake-vsync-rate')
    if (desiredVsyncArg && currentVsyncArg !== desiredVsyncArg) {
      const args = process.argv
        .slice(1)
        .filter((arg) => !arg.startsWith('--fake-vsync-rate='))
      args.push(`--fake-vsync-rate=${desiredVsyncArg}`)
      console.log(
        `[twoinhub] display ${frameRatePolicy.refreshRate}Hz -> ${frameRatePolicy.targetFps}fps; relaunching with fake-vsync-rate=${desiredVsyncArg}`,
      )
      app.relaunch({ args })
      app.exit(0)
      return
    }
    console.log(
      `[twoinhub] display ${frameRatePolicy.refreshRate}Hz -> ${frameRatePolicy.targetFps}fps` +
        (frameRatePolicy.fakeVsyncRate !== null
          ? ` (fake-vsync-rate=${frameRatePolicy.fakeVsyncRate})`
          : ' (native vsync)'),
    )

    const dataDir = await prepareDataDir()
    // If the portable dir was not writable, prepareDataDir fell back to userData;
    // ensure the global log follows the actual data directory used by modules.
    installGlobalLogger(dataDir)

    const themeService = new ThemeService(dataDir)
    await themeService.init()

    const settingsServiceInstance = new SettingsService(dataDir, { portable: portableMode })
    settingsService = settingsServiceInstance
    await settingsServiceInstance.init()
    if (portableMode) console.log('[twoinhub] portable build: tray and login item disabled')

    const notifications = new NotificationService({
      onActivate: (kind) => {
        if (kind === 'error') navigateMain('diagnostics')
        else showMainWindow()
      },
      onPauseChange: (pausedUntil) => {
        trayController?.refresh()
        if (mainWindow && !mainWindow.isDestroyed()) {
          try {
            mainWindow.webContents.send(IPC_EVENTS.notificationsPauseChanged, pausedUntil)
          } catch {
            // Main window may be reloading; Settings polls pauseState on mount as fallback.
          }
        }
      },
      settings: settingsServiceInstance.getSettings().notifications,
      dataDir,
      isGameActive: () =>
        isForegroundGameActive(
          profileService
            ?.getBindings()
            .rules.filter((rule) => rule.kind === 'game')
            .map((rule) => rule.exe) ?? [],
        ),
    })
    notificationService = notifications

    const appPath = app.getAppPath()
    const modulesDir = resolveModulesDir()
    const moduleServiceInstance = new ModuleService(modulesDir, dataDir)
    moduleService = moduleServiceInstance
    await moduleServiceInstance.init()
    await moduleServiceInstance.loadBackends({
      userDataDir: dataDir,
      appPath,
      resourcesDir: app.isPackaged ? process.resourcesPath : join(appPath, 'resources'),
      modulesDir,
      repoRoot: app.isPackaged ? process.resourcesPath : resolve(appPath, '..'),
      isPackaged: app.isPackaged,
      // Shell detects HID presence and only starts backends whose declared hidFilters
      // match attached hardware (or that declare no filters); dormant modules wake up
      // on hotplug and idle backends are released.
      hidGatedActivation: true,
      // A backend activated while the window is hidden (HID hotplug) must also enter EcoQoS.
      onBackendChange: () => refreshAppEfficiencyMode(),
      onBackgroundError: (notice) => {
        notificationService?.push({
          category: 'error',
          tone: 'error',
          title: notice.title,
          body: notice.body,
          ...(notice.detail ? { detail: notice.detail } : {}),
        })
      },
    })
    moduleServiceInstance.onEvent((moduleId, event, payload) => {
      notificationService?.handleModuleEvent(moduleId, event, payload)
    })
    const profileServiceInstance = new ProfileService(dataDir, moduleServiceInstance, {
      onProgress: (progress) => notificationService?.handleProfileProgress(progress),
      onBackgroundError: (notice) => {
        notificationService?.push({
          category: 'error',
          tone: 'error',
          title: notice.title,
          body: notice.body,
          ...(notice.detail ? { detail: notice.detail } : {}),
        })
      },
    })
    await profileServiceInstance.init()
    profileService = profileServiceInstance
    // Foreground exe monitoring drives app-bound profile switching; harmless in mock mode.
    profileServiceInstance.startMonitor()

    registerIpc(
      moduleServiceInstance,
      themeService,
      settingsServiceInstance,
      profileServiceInstance,
      notifications,
    )

    // Double-clicking / dropping a `.2inmod` file (system file association) starts or
    // forwards the path to this instance. Import it here with a native confirm prompt
    // when an existing module would be overwritten.
    let importingModulePackages = false
    const drainQueuedModulePackages = async (): Promise<void> => {
      if (importingModulePackages) return
      importingModulePackages = true
      try {
        while (queuedModulePackages.length > 0) {
          const filePath = queuedModulePackages.shift()!
          if (!existsSync(filePath)) {
            dialog.showErrorBox('2InHub 模块导入失败', `找不到模块包：${filePath}`)
            continue
          }
          try {
            let outcome = await moduleServiceInstance.installArchive(filePath, false)
            if (outcome.needsConfirm) {
              const label = outcome.displayName ?? outcome.moduleId ?? '模块'
              const options = {
                type: 'question' as const,
                buttons: ['取消', '更新模块'],
                defaultId: 1,
                cancelId: 0,
                noLink: true,
                title: '更新模块',
                message: `模块「${label}」已安装`,
                detail: `当前版本 v${outcome.existingVersion ?? '未知'}，模块包版本 v${outcome.newVersion ?? '未知'}。是否覆盖更新？`,
              }
              const answer =
                mainWindow && !mainWindow.isDestroyed()
                  ? await dialog.showMessageBox(mainWindow, options)
                  : await dialog.showMessageBox(options)
              if (answer.response !== 1) continue
              outcome = await moduleServiceInstance.installArchive(filePath, true)
            }
            const installed = outcome.module
            notifications.push({
              category: 'apply-success',
              tone: 'success',
              title: outcome.updated ? '模块已更新' : '模块已导入',
              body: installed
                ? `「${installed.displayName}」v${installed.version}`
                : outcome.displayName ?? '模块包已处理',
            })
            showMainWindow()
            navigateMain('modules')
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            if (mainWindow && !mainWindow.isDestroyed()) {
              await dialog.showMessageBox(mainWindow, {
                type: 'error',
                title: '模块导入失败',
                message: '无法导入所选 .2inmod 模块包',
                detail: message,
              })
            } else {
              dialog.showErrorBox('模块导入失败', message)
            }
          }
        }
      } finally {
        importingModulePackages = false
      }
      if (queuedModulePackages.length > 0) void drainQueuedModulePackages()
    }
    runQueuedModuleImports = () => {
      void drainQueuedModulePackages()
    }
    if (queuedModulePackages.length > 0) void drainQueuedModulePackages()

    try {
      const initialDevices = await moduleServiceInstance.deviceList()
      for (const device of initialDevices) {
        deviceSnapshot ??= new Map()
        deviceSnapshot.set(device.id, {
          name: device.name,
          connected: device.connected,
          connection: device.connection,
        })
      }
    } catch {
      // No device provider yet; the first emitted list becomes the baseline.
    }
    deviceNoticesRegisteredAt = Date.now()
    deviceNoticeLastChangeAt = Date.now()
    armDeviceNoticesAfterQuiet()
    unsubscribeDeviceListener = moduleServiceInstance.onDevicesChanged(applyDeviceChange)

    if (!portableMode) {
      trayController = createTray({
        onShow: showMainWindow,
        onQuit: () => {
          isQuitting = true
          app.quit()
        },
        onClick: () => {
          const action = settingsServiceInstance.getSettings().trayClickAction
          if (action === 'none') return
          if (action === 'toggle') {
            if (
              mainWindow &&
              !mainWindow.isDestroyed() &&
              mainWindow.isVisible() &&
              !mainWindow.isMinimized()
            ) {
              mainWindow.hide()
              setAppEfficiencyMode(true)
              scheduleWindowRelease(mainWindow)
            } else {
              showMainWindow()
            }
            return
          }
          showMainWindow()
        },
        onNavigate: navigateMain,
        getNotificationsPausedUntil: () => notificationService?.getPausedUntil() ?? null,
        onSetNotificationsPausedUntil: (until) => {
          notificationService?.setPausedUntil(until)
        },
      })
    }

    const startHidden =
      !portableMode &&
      launchedAtLogin() &&
      settingsServiceInstance.getSettings().launchMinimizeToTray
    openMainWindow(!startHidden)
  }).catch((error) => {
    const message = error instanceof Error ? error.stack || error.message : String(error)
    console.error('[twoinhub] startup failed:', error)
    try {
      dialog.showErrorBox('2InHub 启动失败', message)
    } catch {
      // ignore dialog failures during early startup
    }
    // Never leave a headless process holding the single-instance lock after a failed start.
    app.exit(1)
  })

  app.on('activate', () => {
    showMainWindow()
  })

  let quitDisposeStarted = false
  app.on('before-quit', (event) => {
    isQuitting = true
    cancelTrayRelease()
    trayController?.destroy()
    trayController = null
    unsubscribeDeviceListener?.()
    unsubscribeDeviceListener = null
    profileService?.dispose()
    profileService = null
    notificationService?.dispose()
    notificationService = null
    const service = moduleService
    moduleService = null
    if (service && !quitDisposeStarted) {
      quitDisposeStarted = true
      event.preventDefault()
      void Promise.race([
        service.dispose(),
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ])
        .catch((error) => console.warn('[twoinhub] module dispose failed:', error))
        .finally(() => {
          flushGlobalLog()
          app.quit()
        })
    }
  })

  app.on('will-quit', () => {
    flushGlobalLog()
  })

  // Keep running in the tray on Windows/Linux after the window is hidden.
  app.on('window-all-closed', () => {
    if ((!trayController || isQuitting) && process.platform !== 'darwin') app.quit()
  })
}