import { app, Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { AppNavigateTarget } from '@shared/ipc'
import { formatPauseRemaining, nextMorningTimestamp } from '@shared/notifications'

export interface TrayController {
  destroy: () => void
  /** Rebuild the context menu/tooltip (e.g. after the notifications pause state changed). */
  refresh: () => void
}

export interface TrayOptions {
  onShow: () => void
  onQuit: () => void
  /** Left click on the tray icon (behavior configured in Settings → 基础设置). */
  onClick: () => void
  onNavigate: (target: AppNavigateTarget) => void
  getNotificationsPausedUntil: () => number | null
  onSetNotificationsPausedUntil: (until: number | null) => void
}

export function createTray(options: TrayOptions): TrayController | null {
  const iconPath = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '../../resources/icon.png')

  if (!existsSync(iconPath)) return null

  const tray = new Tray(nativeImage.createFromPath(iconPath))
  tray.setToolTip('2InHub')
  let refreshTimer: NodeJS.Timeout | null = null

  const buildMenu = (remaining: number): Menu => {
    const pauseSubmenu: MenuItemConstructorOptions[] = [
      {
        label: '暂停 30 分钟',
        click: () => options.onSetNotificationsPausedUntil(Date.now() + 30 * 60_000),
      },
      {
        label: '暂停 1 小时',
        click: () => options.onSetNotificationsPausedUntil(Date.now() + 60 * 60_000),
      },
      {
        label: '暂停到明早 08:00',
        click: () => options.onSetNotificationsPausedUntil(nextMorningTimestamp()),
      },
      { type: 'separator' },
      {
        label: '恢复通知',
        enabled: remaining > 0,
        click: () => options.onSetNotificationsPausedUntil(null),
      },
    ]
    return Menu.buildFromTemplate([
      { label: '显示主窗口', click: options.onShow },
      { type: 'separator' },
      { label: '我的配置', click: () => options.onNavigate('profiles') },
      { label: '主题与外观', click: () => options.onNavigate('theme') },
      { label: '全局设置', click: () => options.onNavigate('settings') },
      { label: '消息通知', click: () => options.onNavigate('notifications') },
      { type: 'separator' },
      {
        label: remaining > 0 ? `暂停通知（剩余 ${formatPauseRemaining(remaining)}）` : '暂停通知',
        submenu: pauseSubmenu,
      },
      { type: 'separator' },
      { label: '退出 2InHub', click: options.onQuit },
    ])
  }

  const refresh = (): void => {
    if (tray.isDestroyed()) return
    if (refreshTimer) {
      clearTimeout(refreshTimer)
      refreshTimer = null
    }
    const pausedUntil = options.getNotificationsPausedUntil()
    const remaining = pausedUntil ? Math.max(0, pausedUntil - Date.now()) : 0
    tray.setToolTip(
      remaining > 0 ? `2InHub · 通知已暂停（剩余 ${formatPauseRemaining(remaining)}）` : '2InHub',
    )
    tray.setContextMenu(buildMenu(remaining))
    if (remaining > 0) {
      // Keep the remaining-minutes label reasonably fresh while the tray menu stays open.
      refreshTimer = setTimeout(refresh, Math.min(30_000, Math.max(1000, remaining + 50)))
      refreshTimer.unref?.()
    }
  }

  refresh()
  tray.on('click', options.onClick)
  tray.on('double-click', options.onShow)

  return {
    destroy: () => {
      if (refreshTimer) {
        clearTimeout(refreshTimer)
        refreshTimer = null
      }
      tray.destroy()
    },
    refresh,
  }
}
