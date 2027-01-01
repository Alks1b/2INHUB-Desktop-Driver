import {
  DEFAULT_NOTIFICATION_SETTINGS,
  normalizeNotificationSettings,
  type NotificationSettings,
} from './notifications'

export type CloseBehavior = 'tray' | 'exit'
export type TrayClickAction = 'show' | 'toggle' | 'none'

export interface GlobalSettings {
  /** 登录系统后自动启动 2InHub。 */
  autoLaunch: boolean
  /** 开机自启动后不显示主窗口，直接驻留系统托盘。 */
  launchMinimizeToTray: boolean
  /** 点击主窗口关闭按钮时的行为：隐藏到托盘或退出程序。 */
  closeBehavior: CloseBehavior
  /** 屏幕全局通知卡片（右下角弹窗）的类型、布局、时长与交互设置。 */
  notifications: NotificationSettings
  /** 主窗口界面缩放百分比（80–130）。 */
  uiScale: number
  /** 性能模式：减少页面动效与玻璃模糊，降低 GPU/合成开销。 */
  performanceMode: boolean
  /** 单击托盘图标时的行为。 */
  trayClickAction: TrayClickAction
  /** 关闭到托盘时弹出一次提示。 */
  trayCloseHint: boolean
  /** 内部标记：本次安装是否已展示过关闭到托盘提示。 */
  trayHintShown: boolean
}

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  autoLaunch: false,
  launchMinimizeToTray: false,
  closeBehavior: 'tray',
  notifications: DEFAULT_NOTIFICATION_SETTINGS,
  uiScale: 100,
  performanceMode: false,
  trayClickAction: 'show',
  trayCloseHint: true,
  trayHintShown: false,
}

export function normalizeGlobalSettings(value: unknown): GlobalSettings {
  const raw =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  // Migrate the older flat `deviceNotifications` boolean into the nested settings object.
  const legacyDevice =
    typeof raw.deviceNotifications === 'boolean' ? raw.deviceNotifications : undefined
  const notificationSource =
    typeof raw.notifications === 'object' && raw.notifications !== null
      ? raw.notifications
      : legacyDevice !== undefined
        ? { device: legacyDevice }
        : undefined
  return {
    autoLaunch: typeof raw.autoLaunch === 'boolean' ? raw.autoLaunch : DEFAULT_GLOBAL_SETTINGS.autoLaunch,
    launchMinimizeToTray:
      typeof raw.launchMinimizeToTray === 'boolean'
        ? raw.launchMinimizeToTray
        : DEFAULT_GLOBAL_SETTINGS.launchMinimizeToTray,
    closeBehavior: raw.closeBehavior === 'exit' ? 'exit' : 'tray',
    notifications: normalizeNotificationSettings(notificationSource),
    uiScale:
      typeof raw.uiScale === 'number' && Number.isFinite(raw.uiScale)
        ? Math.min(130, Math.max(80, Math.round(raw.uiScale)))
        : DEFAULT_GLOBAL_SETTINGS.uiScale,
    performanceMode:
      typeof raw.performanceMode === 'boolean'
        ? raw.performanceMode
        : DEFAULT_GLOBAL_SETTINGS.performanceMode,
    trayClickAction:
      raw.trayClickAction === 'toggle' || raw.trayClickAction === 'none'
        ? raw.trayClickAction
        : DEFAULT_GLOBAL_SETTINGS.trayClickAction,
    trayCloseHint:
      typeof raw.trayCloseHint === 'boolean'
        ? raw.trayCloseHint
        : DEFAULT_GLOBAL_SETTINGS.trayCloseHint,
    trayHintShown:
      typeof raw.trayHintShown === 'boolean'
        ? raw.trayHintShown
        : DEFAULT_GLOBAL_SETTINGS.trayHintShown,
  }
}
