import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  BellRing,
  ChevronDown,
  Clock,
  Copy,
  Database,
  Download,
  FileDown,
  FileUp,
  FolderOpen,
  Gamepad2,
  History,
  LayoutGrid,
  Lock,
  Monitor,
  MonitorCog,
  MousePointer2,
  Power,
  RefreshCw,
  Rocket,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Timer,
  Trash2,
  Unplug,
  Volume2,
} from 'lucide-react'

import {
  DEFAULT_GLOBAL_SETTINGS,
  normalizeGlobalSettings,
  type GlobalSettings,
  type TrayClickAction,
} from '@shared/global-settings'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_SOUND_STYLES,
  formatPauseRemaining,
  nextMorningTimestamp,
  type DisplayOption,
  type NotificationCorner,
  type NotificationDisplayTarget,
  type NotificationHistoryEntry,
  type NotificationSettings,
} from '@shared/notifications'

import { FRAMEWORK_LICENSES } from '@/data/frameworkLicenses'
import { api } from '@/shared/bridge'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { UnsavedChangesDialog } from '@/components/ui/UnsavedChangesDialog'
import { PageBackButton } from '@/components/PageBackButton'
import { Segmented } from '@/components/ui/Segmented'
import { SelectMenu } from '@/components/ui/SelectMenu'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import {
  getGlobalSettingsState,
  resetGlobalSettings,
  saveGlobalSettings,
  useGlobalSettings,
} from '@/store/globalSettingsStore'
import { openDiagnosticsPage, setNavigationGuard, useSession, type SettingsCategory } from '@/store/sessionStore'
import { refreshTheme } from '@/store/themeStore'
import { toast } from '@/store/toast'

const CATEGORY_SUBTITLES: Record<SettingsCategory, string> = {
  general: '启动、窗口、界面缩放、性能模式、托盘与维护；修改后点击右上角「应用设置」生效',
  notifications: '自定义屏幕通知的类型、布局、停留时长、静默场景与交互；修改后点击「应用设置」生效',
  about: '查看版本、运行环境和本地数据位置',
}

const NOTIFICATION_POSITIONS: ReadonlyArray<{ value: NotificationCorner; label: string }> = [
  { value: 'top-left', label: '左上角' },
  { value: 'top-right', label: '右上角' },
  { value: 'bottom-left', label: '左下角' },
  { value: 'bottom-right', label: '右下角' },
]

const POSITION_LABELS: Record<NotificationCorner, string> = {
  'top-left': '左上角',
  'top-right': '右上角',
  'bottom-left': '左下角',
  'bottom-right': '右下角',
}

const DISPLAY_TARGET_OPTIONS: ReadonlyArray<{
  value: NotificationDisplayTarget
  label: string
}> = [
  { value: 'follow-main', label: '跟随主窗口所在屏幕' },
  { value: 'cursor', label: '鼠标所在屏幕' },
  { value: 'primary', label: '系统主显示器' },
  { value: 'specific', label: '指定显示器' },
]

const TRAY_CLICK_OPTIONS: ReadonlyArray<{ value: TrayClickAction; label: string }> = [
  { value: 'show', label: '显示主窗口' },
  { value: 'toggle', label: '显示/隐藏切换' },
  { value: 'none', label: '不响应' },
]

const DND_DAY_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: '一' },
  { value: 2, label: '二' },
  { value: 3, label: '三' },
  { value: 4, label: '四' },
  { value: 5, label: '五' },
  { value: 6, label: '六' },
  { value: 0, label: '日' },
]

function formatClock(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    return ''
  }
}

/**
 * Time input with a local draft: clearing a time segment must not immediately persist
 * an empty value that normalization would snap back to 22:00 / 08:00 mid-edit.
 */
function NotifyTimeInput({
  value,
  disabled,
  ariaLabel,
  testAttr,
  onChange,
}: {
  value: string
  disabled: boolean
  ariaLabel: string
  testAttr: 'start' | 'end'
  onChange: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    setDraft(value)
  }, [value])
  return (
    <input
      type="time"
      className="settings-time-input"
      aria-label={ariaLabel}
      data-notify-dnd-start={testAttr === 'start' ? 'true' : undefined}
      data-notify-dnd-end={testAttr === 'end' ? 'true' : undefined}
      value={draft}
      disabled={disabled}
      onChange={(event) => {
        const next = event.target.value
        setDraft(next)
        if (/^\d{2}:\d{2}$/.test(next)) onChange(next)
      }}
      onBlur={() => {
        if (!/^\d{2}:\d{2}$/.test(draft)) setDraft(value)
      }}
    />
  )
}

function formatHistoryTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

function platformLabel(platform: string | undefined): string {
  if (!platform) return '—'
  if (platform === 'win32') return 'Windows'
  if (platform === 'darwin') return 'macOS'
  if (platform === 'linux') return 'Linux'
  return platform
}

export function SettingsPage() {
  const settingsState = useGlobalSettings()
  const session = useSession()
  const savedSettings = settingsState.settings
  const [draft, setDraft] = useState<GlobalSettings>(() => normalizeGlobalSettings(savedSettings))
  const settings = draft
  const notifications = settings.notifications
  const activeSoundStyle =
    NOTIFICATION_SOUND_STYLES.find((item) => item.value === notifications.soundStyle) ??
    NOTIFICATION_SOUND_STYLES[0]
  const dndActive = notifications.dndEnabled || notifications.muteInGame
  const enabledNotificationCount = [
    notifications.deviceConnect,
    notifications.deviceDisconnect,
    notifications.applySuccess,
    notifications.applyFailure,
    notifications.backgroundSwitch,
    notifications.dpi,
    notifications.errors,
  ].filter(Boolean).length
  const appInfo = session.appInfo
  const category = session.settingsCategory
  const [resetOpen, setResetOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [applying, setApplying] = useState(false)
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null)
  const [testing, setTesting] = useState(false)
  const [openLicense, setOpenLicense] = useState<string | null>(null)
  const [notifyAdvancedOpen, setNotifyAdvancedOpen] = useState(false)
  const [uiScaleDraft, setUiScaleDraft] = useState(settings.uiScale)
  const [displays, setDisplays] = useState<DisplayOption[]>([])
  const [history, setHistory] = useState<NotificationHistoryEntry[]>([])
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [pausedUntil, setPausedUntil] = useState<number | null>(null)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const pauseRemaining = pausedUntil !== null ? Math.max(0, pausedUntil - nowTick) : 0
  const pauseActive = pauseRemaining > 0

  const savedKey = JSON.stringify(normalizeGlobalSettings(savedSettings))
  const draftKey = JSON.stringify(normalizeGlobalSettings(draft))
  const dirty = draftKey !== savedKey
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const draftRef = useRef(draft)
  draftRef.current = draft
  const lastSavedKeyRef = useRef(savedKey)

  // Sync draft when it was clean before the saved settings changed (initial load, external
  // update, reset/import). Comparing against the previous saved key avoids treating the
  // external change itself as a local edit and skipping the sync.
  useEffect(() => {
    const previousSavedKey = lastSavedKeyRef.current
    if (previousSavedKey === savedKey) return
    lastSavedKeyRef.current = savedKey
    const draftWasClean =
      JSON.stringify(normalizeGlobalSettings(draftRef.current)) === previousSavedKey
    if (draftWasClean) setDraft(normalizeGlobalSettings(savedSettings))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey])

  useEffect(
    () =>
      setNavigationGuard({
        isDirty: () => dirtyRef.current,
        onBlocked: (proceed) => setPendingLeave(() => proceed),
      }),
    [],
  )

  const loadHistory = () => {
    void api.notifications
      .history()
      .then((items) => setHistory(Array.isArray(items) ? items : []))
      .catch(() => undefined)
  }

  useEffect(() => {
    setUiScaleDraft(settings.uiScale)
  }, [settings.uiScale])

  useEffect(() => {
    if (category !== 'notifications') return
    void api.app
      .displays()
      .then((items) => setDisplays(Array.isArray(items) ? items : []))
      .catch(() => undefined)
    loadHistory()
  }, [category, notifyAdvancedOpen])

  useEffect(() => {
    if (category !== 'notifications') return
    const applyPause = (value: unknown) => {
      setPausedUntil(typeof value === 'number' && Number.isFinite(value) ? value : null)
      setNowTick(Date.now())
    }
    void api.notifications.pauseState().then(applyPause).catch(() => undefined)
    const off = api.notifications.onPauseState(applyPause)
    return () => off()
  }, [category])

  useEffect(() => {
    if (pausedUntil === null) return
    setNowTick(Date.now())
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [pausedUntil])

  const locked = !settingsState.ready || settingsState.saving || applying
  const closeIndex = settings.closeBehavior === 'exit' ? 1 : 0
  const appVersion = appInfo?.version
    ? `v${appInfo.version.replace(/-([A-Za-z])(.*)$/, (_, first: string, rest: string) => ` ${first.toUpperCase()}${rest}`)}`
    : '—'
  const dataDir = appInfo?.dataDir ?? '—'

  // Edits stay in the page draft until the user clicks「应用设置」.
  async function update(patch: Partial<GlobalSettings>, _message?: string): Promise<void> {
    setDraft((prev) => normalizeGlobalSettings({ ...prev, ...patch }))
  }

  async function updateNotifications(
    patch: Partial<NotificationSettings>,
    _message?: string,
  ): Promise<void> {
    setDraft((prev) =>
      normalizeGlobalSettings({
        ...prev,
        notifications: { ...prev.notifications, ...patch },
      }),
    )
  }

  async function handleApply(): Promise<boolean> {
    if (applying) return false
    if (!dirty) return true
    setApplying(true)
    try {
      const saved = await saveGlobalSettings(draft)
      setDraft(normalizeGlobalSettings(saved))
      toast('设置已应用', 'success')
      return true
    } catch (error) {
      toast(`应用失败：${friendlyError(error)}`, 'error')
      return false
    } finally {
      setApplying(false)
    }
  }

  function handleLeaveSave() {
    const proceed = pendingLeave
    if (!proceed) return
    void handleApply().then((ok) => {
      if (!ok) return
      setPendingLeave(null)
      proceed()
    })
  }

  function handleLeaveDiscard() {
    const proceed = pendingLeave
    setPendingLeave(null)
    setDraft(normalizeGlobalSettings(savedSettings))
    proceed?.()
  }

  async function handleReset() {
    if (resetting) return
    setResetting(true)
    try {
      if (category === 'notifications') {
        const saved = await saveGlobalSettings({
          notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
        })
        setDraft((prev) =>
          normalizeGlobalSettings({ ...prev, notifications: saved.notifications }),
        )
        toast('已恢复默认通知设置', 'success')
      } else if (category === 'general') {
        const saved = await saveGlobalSettings({
          autoLaunch: DEFAULT_GLOBAL_SETTINGS.autoLaunch,
          launchMinimizeToTray: DEFAULT_GLOBAL_SETTINGS.launchMinimizeToTray,
          closeBehavior: DEFAULT_GLOBAL_SETTINGS.closeBehavior,
          uiScale: DEFAULT_GLOBAL_SETTINGS.uiScale,
          performanceMode: DEFAULT_GLOBAL_SETTINGS.performanceMode,
          trayClickAction: DEFAULT_GLOBAL_SETTINGS.trayClickAction,
          trayCloseHint: DEFAULT_GLOBAL_SETTINGS.trayCloseHint,
          trayHintShown: false,
        })
        setDraft((prev) =>
          normalizeGlobalSettings({
            ...saved,
            notifications: prev.notifications,
          }),
        )
        toast('已恢复默认基础设置', 'success')
      } else {
        const saved = await resetGlobalSettings()
        setDraft(normalizeGlobalSettings(saved))
        toast('已恢复默认设置', 'success')
      }
      setResetOpen(false)
    } catch (error) {
      toast(`恢复失败：${friendlyError(error)}`, 'error')
    } finally {
      setResetting(false)
    }
  }

  async function handleOpenLogs() {
    try {
      await api.app.openLogsDir()
    } catch (error) {
      toast(`打开日志目录失败：${friendlyError(error)}`, 'error')
    }
  }

  async function handleExportDiagnostics() {
    if (busyAction) return
    setBusyAction('diagnostics')
    try {
      const result = await api.app.exportDiagnostics()
      if (result.canceled) return
      const name = result.filePath?.split(/[\\/]/).pop() ?? '诊断包'
      toast(`已导出诊断包：${name}（${result.entries ?? 0} 项）`, 'success')
    } catch (error) {
      toast(`导出诊断包失败：${friendlyError(error)}`, 'error')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleExportBackup() {
    if (busyAction) return
    setBusyAction('export-backup')
    try {
      const result = await api.app.exportSettingsBackup()
      if (result.canceled) return
      const name = result.filePath?.split(/[\\/]/).pop() ?? '设置备份'
      toast(`已导出设置备份：${name}`, 'success')
    } catch (error) {
      toast(`导出设置备份失败：${friendlyError(error)}`, 'error')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleImportBackup() {
    if (busyAction) return
    setBusyAction('import-backup')
    try {
      const result = await api.app.importSettingsBackup()
      if (result.canceled) return
      if (result.applied.some((item) => item.includes('主题'))) await refreshTheme()
      const latest = await api.settings.read().catch(() => getGlobalSettingsState().settings)
      setDraft(normalizeGlobalSettings(latest))
      loadHistory()
      toast(`已导入设置备份：${result.applied.join('、')}`, 'success')
    } catch (error) {
      await refreshTheme().catch(() => undefined)
      toast(`导入设置备份失败：${friendlyError(error)}`, 'error')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleSnooze(target: number | 'morning' | null) {
    try {
      let until: number | null = null
      let message = '通知已恢复'
      if (target === 'morning') {
        until = nextMorningTimestamp()
        message = '已暂停通知到明早 08:00'
      } else if (typeof target === 'number') {
        until = Date.now() + target * 60_000
        message = `已暂停通知 ${target} 分钟`
      }
      const state = await api.notifications.setPausedUntil(until)
      setPausedUntil(typeof state === 'number' ? state : null)
      setNowTick(Date.now())
      toast(message, 'success')
    } catch (error) {
      toast(`暂停通知失败：${friendlyError(error)}`, 'error')
    }
  }

  async function handleClearHistory() {
    try {
      api.notifications.clearHistory()
      setHistory([])
      toast('已清空通知历史', 'success')
    } catch (error) {
      toast(`清空失败：${friendlyError(error)}`, 'error')
    }
  }

  async function handleTestNotification() {
    if (testing) return
    setTesting(true)
    try {
      const supported = await api.settings.testNotification()
      if (supported) toast('已发送测试通知', 'success')
      else toast('当前系统不支持通知', 'error')
    } catch (error) {
      toast(`发送失败：${friendlyError(error)}`, 'error')
    } finally {
      setTesting(false)
    }
  }

  async function handleOpenDataDir() {
    try {
      await api.app.openDataDir()
    } catch (error) {
      toast(`打开目录失败：${friendlyError(error)}`, 'error')
    }
  }

  async function handleCopyDiagnostics() {
    try {
      await api.app.copyDiagnostics()
      toast('诊断信息已复制到剪贴板', 'success')
    } catch (error) {
      toast(`复制失败：${friendlyError(error)}`, 'error')
    }
  }

  return (
    <div
      className="theme-page settings-page settings-center-page"
      data-settings-page="true"
      data-settings-category={category}
    >
      <header className="theme-header">
        <PageBackButton />
        <div className="theme-heading">
          <h1>全局设置</h1>
          <p>{CATEGORY_SUBTITLES[category]}</p>
        </div>
        {category !== 'about' || dirty ? (
          <div className="theme-header__actions">
            <button
              type="button"
              className="theme-apply"
              data-settings-apply="true"
              disabled={!dirty || settingsState.saving || applying}
              onClick={() => void handleApply()}
            >
              {applying ? '应用中…' : '应用设置'}
            </button>
            {category !== 'about' ? (
              <button type="button" className="theme-reset" onClick={() => setResetOpen(true)}>
                <RotateCcw size={13} strokeWidth={2} />
                恢复默认
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      <div
        className="theme-panel settings-panel settings-panel--center settings-center-card"
        aria-label="全局设置内容"
      >
        <div className="settings-grid">
          <div className="settings-main">
            {category === 'general' && (
              <div className="settings-section settings-tab-panel" data-settings-panel="general">
                <div className="settings-block">
                  <div className="settings-block__title">启动</div>
                  <div className="settings-group">
                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Rocket size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>开机自启动</strong>
                        <span>登录系统后自动启动 2InHub</span>
                      </div>
                      <Switch
                        checked={settings.autoLaunch}
                        disabled={locked}
                        ariaLabel="开机自启动"
                        onChange={(checked) =>
                          void update(
                            { autoLaunch: checked },
                            checked ? '已开启开机自启动' : '已关闭开机自启动',
                          )
                        }
                      />
                    </div>

                    <div className={`settings-row${settings.autoLaunch ? '' : ' is-muted'}`}>
                      <span className="settings-row__icon">
                        <Monitor size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>启动时最小化到托盘</strong>
                        <span>开机启动后不弹主窗口，直接待在系统托盘</span>
                      </div>
                      <Switch
                        checked={settings.launchMinimizeToTray}
                        disabled={locked || !settings.autoLaunch}
                        ariaLabel="启动时最小化到托盘"
                        onChange={(checked) =>
                          void update(
                            { launchMinimizeToTray: checked },
                            checked ? '开机启动后将最小化到托盘' : '开机启动后将显示主窗口',
                          )
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="settings-block">
                  <div className="settings-block__title">窗口行为</div>
                  <div className="settings-group">
                    <div className="settings-row settings-row--seg">
                      <div className="settings-row__main">
                        <span className="settings-row__icon">
                          <Power size={17} strokeWidth={1.8} />
                        </span>
                        <div className="settings-row__copy">
                          <strong>关闭主窗口时</strong>
                          <span>
                            {settings.closeBehavior === 'exit'
                              ? '退出程序并停止后台服务'
                              : '隐藏到托盘，设备服务继续在后台运行'}
                          </span>
                        </div>
                      </div>
                      <Segmented
                        activeIndex={closeIndex}
                        count={2}
                        ariaLabel="关闭主窗口时"
                        className="settings-close-seg"
                      >
                        <button
                          type="button"
                          className={`segmented__btn${closeIndex === 0 ? ' is-active' : ''}`}
                          aria-pressed={closeIndex === 0}
                          data-close-behavior="tray"
                          disabled={locked}
                          onClick={() =>
                            settings.closeBehavior !== 'tray' &&
                            void update({ closeBehavior: 'tray' }, '关闭主窗口时将最小化到托盘')
                          }
                        >
                          最小化到托盘
                        </button>
                        <button
                          type="button"
                          className={`segmented__btn${closeIndex === 1 ? ' is-active' : ''}`}
                          aria-pressed={closeIndex === 1}
                          data-close-behavior="exit"
                          disabled={locked}
                          onClick={() =>
                            settings.closeBehavior !== 'exit' &&
                            void update({ closeBehavior: 'exit' }, '关闭主窗口时将退出程序')
                          }
                        >
                          退出程序
                        </button>
                      </Segmented>
                    </div>
                  </div>
                </div>

                <div className="settings-block">
                  <div className="settings-block__title">界面与动效</div>
                  <div className="settings-group">
                    <div className="settings-row settings-row--slider">
                      <span className="settings-row__icon">
                        <MonitorCog size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>界面缩放</strong>
                        <span>拖动后点击右侧确认生效（80%–130%）；当前 {settings.uiScale}%</span>
                      </div>
                      <div className="settings-row__slider-group">
                        <span className="ui-slider__value settings-scale-value" data-ui-scale-value="true">
                          {uiScaleDraft}%
                        </span>
                        <div className="settings-row__slider">
                          <Slider
                            value={uiScaleDraft}
                            min={80}
                            max={130}
                            step={5}
                            disabled={!settingsState.ready}
                            ariaLabel="界面缩放"
                            onChange={(value) => {
                              setUiScaleDraft(value)
                              setDraft((prev) =>
                                normalizeGlobalSettings({ ...prev, uiScale: value }),
                              )
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          className="settings-action-btn settings-action-btn--primary settings-scale-apply"
                          data-ui-scale-apply="true"
                          disabled={!settingsState.ready || uiScaleDraft === savedSettings.uiScale}
                          onClick={() => {
                            if (uiScaleDraft === savedSettings.uiScale) return
                            void saveGlobalSettings({ uiScale: uiScaleDraft })
                              .then((saved) => {
                                setDraft((prev) =>
                                  normalizeGlobalSettings({ ...prev, uiScale: saved.uiScale }),
                                )
                                toast(`界面缩放已调整为 ${saved.uiScale}%`, 'success')
                              })
                              .catch((error) =>
                                toast(`保存失败：${friendlyError(error)}`, 'error'),
                              )
                          }}
                        >
                          确认
                        </button>
                      </div>
                    </div>

                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Sparkles size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>性能模式（减少动态效果）</strong>
                        <span>关闭界面过渡动画并降低毛玻璃模糊，适合低配设备或远程桌面</span>
                      </div>
                      <Switch
                        checked={settings.performanceMode}
                        disabled={locked}
                        ariaLabel="性能模式（减少动态效果）"
                        onChange={(checked) =>
                          void update(
                            { performanceMode: checked },
                            checked ? '已开启性能模式' : '已关闭性能模式',
                          )
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="settings-block">
                  <div className="settings-block__title">托盘交互</div>
                  <div className="settings-group">
                    <div className="settings-row settings-row--seg">
                      <div className="settings-row__main">
                        <span className="settings-row__icon">
                          <MousePointer2 size={17} strokeWidth={1.8} />
                        </span>
                        <div className="settings-row__copy">
                          <strong>单击托盘图标</strong>
                          <span>双击托盘图标始终显示主窗口；右键菜单可快速跳转和暂停通知</span>
                        </div>
                      </div>
                      <Segmented
                        activeIndex={Math.max(
                          0,
                          TRAY_CLICK_OPTIONS.findIndex(
                            (item) => item.value === settings.trayClickAction,
                          ),
                        )}
                        count={TRAY_CLICK_OPTIONS.length}
                        ariaLabel="单击托盘图标"
                        className="settings-tray-seg"
                      >
                        {TRAY_CLICK_OPTIONS.map((item) => {
                          const active = settings.trayClickAction === item.value
                          return (
                            <button
                              key={item.value}
                              type="button"
                              className={`segmented__btn${active ? ' is-active' : ''}`}
                              aria-pressed={active}
                              data-tray-click-action={item.value}
                              disabled={locked}
                              onClick={() =>
                                !active &&
                                void update(
                                  { trayClickAction: item.value },
                                  `单击托盘图标：${item.label}`,
                                )
                              }
                            >
                              {item.label}
                            </button>
                          )
                        })}
                      </Segmented>
                    </div>

                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Bell size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>首次关闭到托盘提示</strong>
                        <span>关闭主窗口到托盘时弹出一次通知卡片，说明后台仍在运行</span>
                      </div>
                      <Switch
                        checked={settings.trayCloseHint}
                        disabled={locked}
                        ariaLabel="首次关闭到托盘提示"
                        onChange={(checked) =>
                          void update(
                            {
                              trayCloseHint: checked,
                              ...(checked ? { trayHintShown: false } : {}),
                            },
                            checked ? '已开启关闭到托盘提示' : '已关闭关闭到托盘提示',
                          )
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="settings-block">
                  <div className="settings-block__title">工具与诊断</div>
                  <div className="settings-group">
                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Stethoscope size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>键鼠测试工具</strong>
                        <span>打开诊断中心，实时检测按键响应、设备和模块通信状态</span>
                      </div>
                      <button
                        type="button"
                        className="settings-action-btn"
                        data-open-diagnostics="true"
                        onClick={() => openDiagnosticsPage()}
                      >
                        <Stethoscope size={13} strokeWidth={2} />
                        去测试
                      </button>
                    </div>

                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <FileDown size={16} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>导出诊断包</strong>
                        <span>打包版本信息、当前设置、设备/模块状态与最近日志为 ZIP</span>
                      </div>
                      <button
                        type="button"
                        className="settings-action-btn"
                        disabled={busyAction === 'diagnostics'}
                        onClick={() => void handleExportDiagnostics()}
                      >
                        <FileDown size={13} strokeWidth={2} />
                        {busyAction === 'diagnostics' ? '导出中…' : '导出 ZIP'}
                      </button>
                    </div>

                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <FolderOpen size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>日志目录</strong>
                        <span>查看主进程、模块与设备日志文件</span>
                      </div>
                      <button
                        type="button"
                        className="settings-action-btn"
                        onClick={() => void handleOpenLogs()}
                      >
                        <FolderOpen size={13} strokeWidth={2} />
                        打开目录
                      </button>
                    </div>
                  </div>
                </div>

                <div className="settings-block">
                  <div className="settings-block__title">备份与恢复</div>
                  <div className="settings-group">
                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Database size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>导出设置备份</strong>
                        <span>包含全局设置、通知、主题壁纸与我的配置，保存为一个 JSON 文件</span>
                      </div>
                      <button
                        type="button"
                        className="settings-action-btn"
                        disabled={busyAction !== null}
                        onClick={() => void handleExportBackup()}
                      >
                        <FileDown size={13} strokeWidth={2} />
                        {busyAction === 'export-backup' ? '导出中…' : '导出备份'}
                      </button>
                    </div>

                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <FileUp size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>导入设置备份</strong>
                        <span>从备份文件恢复全局设置、主题壁纸和我的配置</span>
                      </div>
                      <button
                        type="button"
                        className="settings-action-btn"
                        disabled={busyAction !== null}
                        onClick={() => void handleImportBackup()}
                      >
                        <FileUp size={13} strokeWidth={2} />
                        {busyAction === 'import-backup' ? '导入中…' : '导入备份'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {category === 'notifications' && (
              <div
                className="settings-section settings-tab-panel settings-notify-panel"
                data-settings-panel="notifications"
              >
                <div className="settings-block">
                  <div className="settings-block__title">通知总览</div>
                  <div className="settings-group">
                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Bell size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>启用屏幕通知</strong>
                        <span>在屏幕角落弹出设备与后台事件卡片；关闭后不再提醒，仍可发送测试通知</span>
                      </div>
                      <Switch
                        checked={notifications.enabled}
                        disabled={locked}
                        ariaLabel="启用屏幕通知"
                        onChange={(checked) =>
                          void updateNotifications(
                            { enabled: checked },
                            checked ? '已开启屏幕通知' : '已关闭屏幕通知',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-row${notifications.enabled ? '' : ' is-muted'}`}
                    >
                      <span className="settings-row__icon">
                        <BellRing size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>设备连接提醒</strong>
                        <span>设备连接时提示设备名，并附带有线或 2.4G 连接方式</span>
                      </div>
                      <Switch
                        checked={notifications.deviceConnect}
                        disabled={locked || !notifications.enabled}
                        ariaLabel="设备连接提醒"
                        onChange={(checked) =>
                          void updateNotifications(
                            { deviceConnect: checked },
                            checked ? '已开启设备连接提醒' : '已关闭设备连接提醒',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-row${notifications.enabled ? '' : ' is-muted'}`}
                    >
                      <span className="settings-row__icon">
                        <Unplug size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>设备断开提醒</strong>
                        <span>设备断开连接时提示设备名</span>
                      </div>
                      <Switch
                        checked={notifications.deviceDisconnect}
                        disabled={locked || !notifications.enabled}
                        ariaLabel="设备断开提醒"
                        onChange={(checked) =>
                          void updateNotifications(
                            { deviceDisconnect: checked },
                            checked ? '已开启设备断开提醒' : '已关闭设备断开提醒',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-row${notifications.enabled ? '' : ' is-muted'}`}
                    >
                      <span className="settings-row__icon">
                        <Download size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>配置下发成功</strong>
                        <span>手动应用配置成功后提示；不想看到成功提示可单独关闭</span>
                      </div>
                      <Switch
                        checked={notifications.applySuccess}
                        disabled={locked || !notifications.enabled}
                        ariaLabel="配置下发成功"
                        onChange={(checked) =>
                          void updateNotifications(
                            { applySuccess: checked },
                            checked ? '已开启配置下发成功提醒' : '已关闭配置下发成功提醒',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-row${notifications.enabled ? '' : ' is-muted'}`}
                    >
                      <span className="settings-row__icon">
                        <AlertTriangle size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>配置下发失败与跳过</strong>
                        <span>配置下发部分失败、全部失败或设备离线跳过时提示</span>
                      </div>
                      <Switch
                        checked={notifications.applyFailure}
                        disabled={locked || !notifications.enabled}
                        ariaLabel="配置下发失败与跳过"
                        onChange={(checked) =>
                          void updateNotifications(
                            { applyFailure: checked },
                            checked ? '已开启配置下发失败提醒' : '已关闭配置下发失败提醒',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-row${notifications.enabled ? '' : ' is-muted'}`}
                    >
                      <span className="settings-row__icon">
                        <RefreshCw size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>后台参数切换</strong>
                        <span>前台应用启动/退出自动切换配置、设备重连补写的提示</span>
                      </div>
                      <Switch
                        checked={notifications.backgroundSwitch}
                        disabled={locked || !notifications.enabled}
                        ariaLabel="后台参数切换"
                        onChange={(checked) =>
                          void updateNotifications(
                            { backgroundSwitch: checked },
                            checked ? '已开启后台参数切换提醒' : '已关闭后台参数切换提醒',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-row${notifications.enabled ? '' : ' is-muted'}`}
                    >
                      <span className="settings-row__icon">
                        <MousePointer2 size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>鼠标 DPI 切换</strong>
                        <span>在鼠标上切换 DPI 档位时，提示当前档位与 DPI 数值</span>
                      </div>
                      <Switch
                        checked={notifications.dpi}
                        disabled={locked || !notifications.enabled}
                        ariaLabel="鼠标 DPI 切换"
                        onChange={(checked) =>
                          void updateNotifications(
                            { dpi: checked },
                            checked ? '已开启 DPI 切换提醒' : '已关闭 DPI 切换提醒',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-row${notifications.enabled ? '' : ' is-muted'}`}
                    >
                      <span className="settings-row__icon">
                        <AlertTriangle size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>后台错误</strong>
                        <span>模块后台任务、通信或配置同步出错时提示原因</span>
                      </div>
                      <Switch
                        checked={notifications.errors}
                        disabled={locked || !notifications.enabled}
                        ariaLabel="后台错误"
                        onChange={(checked) =>
                          void updateNotifications(
                            { errors: checked },
                            checked ? '已开启后台错误提醒' : '已关闭后台错误提醒',
                          )
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="settings-block">
                  <div className="settings-block__title">常用设置</div>
                  <div className="settings-group settings-notify-group">
                    <div className="settings-notify-position">
                      <div className="settings-notify-position__copy">
                        <strong>弹出位置</strong>
                        <span>卡片贴合屏幕的哪个角落；随所选显示器自动调整</span>
                      </div>
                      <div className="notify-corner-grid" role="group" aria-label="弹出位置">
                        {NOTIFICATION_POSITIONS.map(({ value, label }) => {
                          const active = notifications.position === value
                          return (
                            <button
                              key={value}
                              type="button"
                              className={`notify-corner-option${active ? ' is-active' : ''}`}
                              aria-pressed={active}
                              data-notify-position={value}
                              disabled={locked}
                              onClick={() =>
                                notifications.position !== value &&
                                void updateNotifications(
                                  { position: value },
                                  `通知弹出位置已改为${label}`,
                                )
                              }
                            >
                              <span className="notify-corner-mini" aria-hidden="true">
                                <span className="notify-corner-mini__card" />
                              </span>
                              <span>{label}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="settings-row settings-row--seg">
                      <div className="settings-row__main">
                        <span className="settings-row__icon">
                          <LayoutGrid size={17} strokeWidth={1.8} />
                        </span>
                        <div className="settings-row__copy">
                          <strong>卡片密度</strong>
                          <span>舒适保留宽松内边距；紧凑会缩小字号与间距，同屏容纳更多通知</span>
                        </div>
                      </div>
                      <Segmented
                        activeIndex={notifications.density === 'compact' ? 1 : 0}
                        count={2}
                        ariaLabel="卡片密度"
                        className="settings-notify-density-seg"
                      >
                        <button
                          type="button"
                          className={`segmented__btn${notifications.density === 'comfortable' ? ' is-active' : ''}`}
                          aria-pressed={notifications.density === 'comfortable'}
                          data-notify-density="comfortable"
                          disabled={locked}
                          onClick={() =>
                            notifications.density !== 'comfortable' &&
                            void updateNotifications(
                              { density: 'comfortable' },
                              '通知卡片已改为舒适密度',
                            )
                          }
                        >
                          舒适
                        </button>
                        <button
                          type="button"
                          className={`segmented__btn${notifications.density === 'compact' ? ' is-active' : ''}`}
                          aria-pressed={notifications.density === 'compact'}
                          data-notify-density="compact"
                          disabled={locked}
                          onClick={() =>
                            notifications.density !== 'compact' &&
                            void updateNotifications(
                              { density: 'compact' },
                              '通知卡片已改为紧凑密度',
                            )
                          }
                        >
                          紧凑
                        </button>
                      </Segmented>
                    </div>

                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Volume2 size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>通知声音</strong>
                        <span>新通知出现时播放柔和提示音，可按成功、警告和错误分别试听</span>
                      </div>
                      <Switch
                        checked={notifications.sound}
                        disabled={locked}
                        ariaLabel="通知声音"
                        onChange={(checked) =>
                          void updateNotifications(
                            { sound: checked },
                            checked ? '已开启通知声音' : '已关闭通知声音',
                          )
                        }
                      />
                    </div>
                    <div className="settings-notify-volume-row">
                      <Slider
                        label="提示音音量"
                        value={notifications.soundVolume}
                        min={0}
                        max={100}
                        step={5}
                        display={`${notifications.soundVolume}%`}
                        minLabel="静音 0%"
                        maxLabel="100%"
                        disabled={!settingsState.ready}
                        ariaLabel="提示音音量"
                        onChange={(value) =>
                          void updateNotifications({ soundVolume: value })
                        }
                      />
                    </div>
                    <div className="settings-notify-sound-styles" data-notify-sound-styles="true">
                      <div className="settings-notify-sound-styles__head">
                        <strong>提示音风格</strong>
                        <span>滑动或点击切换，自动试听当前风格</span>
                      </div>
                      <Segmented
                        activeIndex={Math.max(
                          0,
                          NOTIFICATION_SOUND_STYLES.findIndex(
                            (item) => item.value === notifications.soundStyle,
                          ),
                        )}
                        count={NOTIFICATION_SOUND_STYLES.length}
                        ariaLabel="提示音风格"
                        className="notify-sound-style-seg"
                      >
                        {NOTIFICATION_SOUND_STYLES.map((style) => {
                          const active = notifications.soundStyle === style.value
                          return (
                            <button
                              key={style.value}
                              type="button"
                              className={`segmented__btn${active ? ' is-active' : ''}`}
                              aria-pressed={active}
                              data-notify-sound-style={style.value}
                              disabled={locked}
                              onClick={() => {
                                if (active) {
                                  api.notifications.testSound('success')
                                  return
                                }
                                void updateNotifications(
                                  { soundStyle: style.value },
                                  `提示音风格已改为${style.label}`,
                                ).then(() => api.notifications.testSound('success'))
                              }}
                            >
                              <span className="notify-sound-style__name">{style.label}</span>
                            </button>
                          )
                        })}
                      </Segmented>
                      <div
                        className="notify-sound-showcase"
                        data-notify-sound-active={activeSoundStyle.value}
                      >
                        <span className="notify-sound-showcase__wave" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                          <i />
                          <i />
                        </span>
                        <div className="notify-sound-showcase__copy">
                          <strong>{activeSoundStyle.label}</strong>
                          <span>{activeSoundStyle.desc}</span>
                        </div>
                        <div
                          className="notify-sound-showcase__actions"
                          role="group"
                          aria-label="试听提示音"
                        >
                          <button
                            type="button"
                            className="settings-action-btn settings-action-btn--mini notify-sound-showcase__play notify-sound-showcase__play--success"
                            data-notify-test-sound="true"
                            onClick={() => api.notifications.testSound('success')}
                          >
                            成功
                          </button>
                          <button
                            type="button"
                            className="settings-action-btn settings-action-btn--mini notify-sound-showcase__play notify-sound-showcase__play--warning"
                            data-notify-test-sound="warning"
                            onClick={() => api.notifications.testSound('warning')}
                          >
                            警告
                          </button>
                          <button
                            type="button"
                            className="settings-action-btn settings-action-btn--mini notify-sound-showcase__play notify-sound-showcase__play--error"
                            data-notify-test-sound="error"
                            onClick={() => api.notifications.testSound('error')}
                          >
                            错误
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="settings-block">
                  <div className="settings-block__title">免打扰</div>
                  <div className="settings-group">
                    <div className="settings-row" data-notify-snooze-row="true">
                      <span className="settings-row__icon">
                        <Clock size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>临时暂停通知</strong>
                        <span>
                          {pauseActive
                            ? `已暂停至 ${formatClock(pausedUntil ?? 0)}，期间全部通知（含错误）不会弹出`
                            : '临时暂停全部通知（含错误），到期自动恢复；托盘右键菜单也可操作'}
                        </span>
                      </div>
                      <div className="settings-row__actions settings-notify-snooze-actions">
                        {pauseActive ? (
                          <>
                            <span
                              className="settings-notify-pause-pill"
                              data-notify-pause-remaining="true"
                            >
                              剩余 {formatPauseRemaining(pauseRemaining)}
                            </span>
                            <button
                              type="button"
                              className="settings-action-btn settings-action-btn--mini"
                              data-notify-snooze-resume="true"
                              onClick={() => void handleSnooze(null)}
                            >
                              恢复通知
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="settings-action-btn settings-action-btn--mini"
                              data-notify-snooze="30"
                              onClick={() => void handleSnooze(30)}
                            >
                              30 分钟
                            </button>
                            <button
                              type="button"
                              className="settings-action-btn settings-action-btn--mini"
                              data-notify-snooze="60"
                              onClick={() => void handleSnooze(60)}
                            >
                              1 小时
                            </button>
                            <button
                              type="button"
                              className="settings-action-btn settings-action-btn--mini"
                              data-notify-snooze="morning"
                              onClick={() => void handleSnooze('morning')}
                            >
                              到明早
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="settings-row">
                      <span className="settings-row__icon">
                        <Timer size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>免打扰时段</strong>
                        <span>在设定时间范围内暂停普通通知，支持跨午夜；错误可单独保留</span>
                      </div>
                      <Switch
                        checked={notifications.dndEnabled}
                        disabled={locked}
                        ariaLabel="免打扰时段"
                        onChange={(checked) =>
                          void updateNotifications(
                            { dndEnabled: checked },
                            checked ? '已开启免打扰时段' : '已关闭免打扰时段',
                          )
                        }
                      />
                    </div>

                    <div
                      className={`settings-notify-dnd${notifications.dndEnabled ? '' : ' is-muted'}`}
                      data-notify-dnd="true"
                    >
                      <label className="settings-notify-dnd__field">
                        <span>开始时间</span>
                        <NotifyTimeInput
                          value={notifications.dndStart}
                          disabled={locked || !notifications.dndEnabled}
                          ariaLabel="免打扰开始时间"
                          testAttr="start"
                          onChange={(value) => void updateNotifications({ dndStart: value })}
                        />
                      </label>
                      <span className="settings-notify-dnd__sep">至</span>
                      <label className="settings-notify-dnd__field">
                        <span>结束时间</span>
                        <NotifyTimeInput
                          value={notifications.dndEnd}
                          disabled={locked || !notifications.dndEnabled}
                          ariaLabel="免打扰结束时间"
                          testAttr="end"
                          onChange={(value) => void updateNotifications({ dndEnd: value })}
                        />
                      </label>
                    </div>

                    <div
                      className={`settings-notify-dnd settings-notify-dnd--days${notifications.dndEnabled ? '' : ' is-muted'}`}
                      data-notify-dnd-days="true"
                    >
                      <span className="settings-notify-dnd__field">
                        <span>重复</span>
                      </span>
                      <div
                        className="settings-notify-dnd-days"
                        role="group"
                        aria-label="免打扰重复日期"
                      >
                        {DND_DAY_OPTIONS.map(({ value, label }) => {
                          const active = notifications.dndDays.includes(value)
                          return (
                            <button
                              key={value}
                              type="button"
                              className={`notify-day-chip${active ? ' is-active' : ''}`}
                              aria-pressed={active}
                              aria-label={`周${label}`}
                              data-notify-dnd-day={value}
                              disabled={locked || !notifications.dndEnabled}
                              onClick={() => {
                                const selected = new Set(notifications.dndDays)
                                if (selected.has(value)) {
                                  if (selected.size <= 1) return
                                  selected.delete(value)
                                } else {
                                  selected.add(value)
                                }
                                void updateNotifications({
                                  dndDays: [...selected].sort((a, b) => a - b),
                                })
                              }}
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="settings-row" data-notify-game-dnd="true">
                      <span className="settings-row__icon">
                        <Gamepad2 size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>游戏中免打扰</strong>
                        <span>
                          自动识别全屏游戏与「我的配置」中标记为游戏的应用，期间暂停普通通知（仅 Windows）
                        </span>
                      </div>
                      <Switch
                        checked={notifications.muteInGame}
                        disabled={locked}
                        ariaLabel="游戏中免打扰"
                        onChange={(checked) =>
                          void updateNotifications(
                            { muteInGame: checked },
                            checked ? '已开启游戏中免打扰' : '已关闭游戏中免打扰',
                          )
                        }
                      />
                    </div>

                    <div className={`settings-row${dndActive ? '' : ' is-muted'}`}>
                      <span className="settings-row__icon">
                        <AlertTriangle size={17} strokeWidth={1.8} />
                      </span>
                      <div className="settings-row__copy">
                        <strong>免打扰时仍显示错误</strong>
                        <span>关闭后免打扰时段与游戏中连错误通知也会一起静默</span>
                      </div>
                      <Switch
                        checked={notifications.dndAllowErrors}
                        disabled={locked || !dndActive}
                        ariaLabel="免打扰时仍显示错误"
                        onChange={(checked) =>
                          void updateNotifications({ dndAllowErrors: checked })
                        }
                      />
                    </div>
                  </div>
                </div>

                <div
                  className={`settings-notify-advanced${notifyAdvancedOpen ? ' is-open' : ''}`}
                  data-notify-advanced="true"
                >
                  <button
                    type="button"
                    className="settings-notify-advanced__toggle"
                    aria-expanded={notifyAdvancedOpen}
                    data-notify-advanced-toggle="true"
                    onClick={() => setNotifyAdvancedOpen((value) => !value)}
                  >
                    <span className="settings-notify-advanced__icon">
                      <SlidersHorizontal size={17} strokeWidth={1.8} />
                    </span>
                    <span className="settings-notify-advanced__copy">
                      <strong>高级设置</strong>
                      <em>布局微调、卡片宽度与停留时长、多显示器、交互与动效、通知历史</em>
                    </span>
                    <span className="settings-notify-advanced__badge">
                      {notifyAdvancedOpen ? '收起' : '展开'}
                    </span>
                    <ChevronDown
                      size={16}
                      strokeWidth={2}
                      className="settings-notify-advanced__chevron"
                    />
                  </button>

                  {notifyAdvancedOpen && (
                    <div className="settings-notify-advanced__body" data-notify-advanced-body="true">
                      <div className="settings-block">
                        <div className="settings-block__title">布局微调</div>
                        <div className="settings-group settings-notify-group">
                          <div className="settings-notify-slider-grid">
                            <Slider
                              label="卡片宽度"
                              value={notifications.width}
                              min={300}
                              max={460}
                              step={8}
                              display={`${notifications.width} px`}
                              minLabel="300 px"
                              maxLabel="460 px"
                              disabled={!settingsState.ready}
                              ariaLabel="卡片宽度"
                              onChange={(value) => void updateNotifications({ width: value })}
                            />
                            <Slider
                              label="停留时长"
                              value={notifications.durationScale}
                              min={0.5}
                              max={2}
                              step={0.1}
                              display={`× ${notifications.durationScale.toFixed(1)}`}
                              minLabel="更短 0.5×"
                              maxLabel="更久 2×"
                              disabled={!settingsState.ready}
                              ariaLabel="停留时长"
                              onChange={(value) =>
                                void updateNotifications({ durationScale: value })
                              }
                            />
                            <Slider
                              label="距屏幕边缘"
                              value={notifications.margin}
                              min={8}
                              max={64}
                              step={4}
                              display={`${notifications.margin} px`}
                              minLabel="8 px"
                              maxLabel="64 px"
                              disabled={!settingsState.ready}
                              ariaLabel="距屏幕边缘"
                              onChange={(value) => void updateNotifications({ margin: value })}
                            />
                            <Slider
                              label="卡片间距"
                              value={notifications.gap}
                              min={4}
                              max={18}
                              step={2}
                              display={`${notifications.gap} px`}
                              minLabel="4 px"
                              maxLabel="18 px"
                              disabled={!settingsState.ready}
                              ariaLabel="卡片间距"
                              onChange={(value) => void updateNotifications({ gap: value })}
                            />
                            <Slider
                              label="卡片圆角"
                              value={notifications.radius}
                              min={8}
                              max={24}
                              step={2}
                              display={`${notifications.radius} px`}
                              minLabel="8 px"
                              maxLabel="24 px"
                              disabled={!settingsState.ready}
                              ariaLabel="卡片圆角"
                              onChange={(value) => void updateNotifications({ radius: value })}
                            />
                            <Slider
                              label="背景不透明度"
                              value={notifications.opacity}
                              min={60}
                              max={98}
                              step={2}
                              display={`${notifications.opacity}%`}
                              minLabel="60%"
                              maxLabel="98%"
                              disabled={!settingsState.ready}
                              ariaLabel="背景不透明度"
                              onChange={(value) => void updateNotifications({ opacity: value })}
                            />
                            <Slider
                              label="最多同时显示"
                              value={notifications.maxVisible}
                              min={1}
                              max={6}
                              step={1}
                              display={`${notifications.maxVisible} 条`}
                              minLabel="1 条"
                              maxLabel="6 条"
                              disabled={!settingsState.ready}
                              ariaLabel="最多同时显示"
                              onChange={(value) => void updateNotifications({ maxVisible: value })}
                            />
                          </div>
                          <p className="settings-notify-note settings-notify-note--grid">
                            基准：DPI 3 秒 · 设备 4 秒 · 下发/切换 4.2 秒 · 警告 4.8 秒 · 错误 7 秒；
                            悬停卡片会暂停倒计时。
                          </p>
                        </div>
                      </div>

                      <div className="settings-block">
                        <div className="settings-block__title">交互与动效</div>
                        <div className="settings-group">
                          <div className="settings-row">
                            <span className="settings-row__icon">
                              <Timer size={17} strokeWidth={1.8} />
                            </span>
                            <div className="settings-row__copy">
                              <strong>悬停暂停倒计时</strong>
                              <span>鼠标移入卡片时暂停自动消失，移出后按剩余时间继续</span>
                            </div>
                            <Switch
                              checked={notifications.hoverPause}
                              disabled={locked}
                              ariaLabel="悬停暂停倒计时"
                              onChange={(checked) =>
                                void updateNotifications(
                                  { hoverPause: checked },
                                  checked ? '已开启悬停暂停' : '已关闭悬停暂停',
                                )
                              }
                            />
                          </div>

                          <div className="settings-row">
                            <span className="settings-row__icon">
                              <MousePointer2 size={17} strokeWidth={1.8} />
                            </span>
                            <div className="settings-row__copy">
                              <strong>点击卡片唤起主窗口</strong>
                              <span>普通卡片点击打开主窗口，错误卡片点击直达诊断中心；关闭后只能通过右上角 × 关闭</span>
                            </div>
                            <Switch
                              checked={notifications.clickToOpen}
                              disabled={locked}
                              ariaLabel="点击卡片唤起主窗口"
                              onChange={(checked) =>
                                void updateNotifications(
                                  { clickToOpen: checked },
                                  checked ? '已开启点击卡片唤起主窗口' : '已关闭点击卡片唤起主窗口',
                                )
                              }
                            />
                          </div>

                          <div className="settings-row">
                            <span className="settings-row__icon">
                              <Sparkles size={17} strokeWidth={1.8} />
                            </span>
                            <div className="settings-row__copy">
                              <strong>入退场动效</strong>
                              <span>卡片出现与消失时播放轻微缩放淡入淡出；关闭后即时显示与移除</span>
                            </div>
                            <Switch
                              checked={notifications.animation}
                              disabled={locked}
                              ariaLabel="入退场动效"
                              onChange={(checked) =>
                                void updateNotifications(
                                  { animation: checked },
                                  checked ? '已开启通知动效' : '已关闭通知动效',
                                )
                              }
                            />
                          </div>

                          <div className="settings-row">
                            <span className="settings-row__icon">
                              <AlertTriangle size={17} strokeWidth={1.8} />
                            </span>
                            <div className="settings-row__copy">
                              <strong>错误通知不自动消失</strong>
                              <span>错误卡片会一直保留到手动关闭或点击；关闭后按基准约 7 秒自动消失</span>
                            </div>
                            <Switch
                              checked={notifications.errorPersistent}
                              disabled={locked}
                              ariaLabel="错误通知不自动消失"
                              onChange={(checked) =>
                                void updateNotifications(
                                  { errorPersistent: checked },
                                  checked ? '已开启错误通知常驻' : '已关闭错误通知常驻',
                                )
                              }
                            />
                          </div>
                        </div>
                      </div>

                      <div className="settings-block">
                        <div className="settings-block__title">显示与多显示器</div>
                        <div className="settings-group">
                          <div className="settings-row settings-row--seg">
                            <div className="settings-row__main">
                              <span className="settings-row__icon">
                                <MonitorCog size={17} strokeWidth={1.8} />
                              </span>
                              <div className="settings-row__copy">
                                <strong>通知显示器</strong>
                                <span>选择通知卡片出现在哪块屏幕；多屏时优先跟随主窗口</span>
                              </div>
                            </div>
                            <div className="settings-row__select">
                              <SelectMenu
                                ariaLabel="通知显示器"
                                value={notifications.display}
                                options={DISPLAY_TARGET_OPTIONS.map((item) => ({
                                  value: item.value,
                                  label: item.label,
                                }))}
                                disabled={locked}
                                onChange={(value) =>
                                  void updateNotifications(
                                    {
                                      display: value,
                                      ...(value === 'specific' &&
                                      notifications.displayId === null &&
                                      displays[0]
                                        ? { displayId: displays[0].id }
                                        : {}),
                                    },
                                    '已更新通知显示器',
                                  )
                                }
                              />
                            </div>
                          </div>

                          {notifications.display === 'specific' && (
                            <div className="settings-row settings-row--seg">
                              <div className="settings-row__main">
                                <span className="settings-row__icon">
                                  <Monitor size={17} strokeWidth={1.8} />
                                </span>
                                <div className="settings-row__copy">
                                  <strong>指定显示器</strong>
                                  <span>
                                    {displays.length > 0
                                      ? `已检测到 ${displays.length} 块显示器`
                                      : '未检测到可用显示器列表'}
                                  </span>
                                </div>
                              </div>
                              <div className="settings-row__select">
                                {displays.length > 0 ? (
                                  <SelectMenu
                                    ariaLabel="指定显示器"
                                    value={
                                      displays.some((d) => d.id === notifications.displayId)
                                        ? (notifications.displayId as number)
                                        : displays[0].id
                                    }
                                    options={displays.map((display) => ({
                                      value: display.id,
                                      label: display.label,
                                    }))}
                                    disabled={locked}
                                    onChange={(value) =>
                                      void updateNotifications(
                                        { displayId: value },
                                        '已更新指定显示器',
                                      )
                                    }
                                  />
                                ) : (
                                  <span className="settings-row__hint">无显示器信息</span>
                                )}
                              </div>
                            </div>
                          )}

                        </div>
                      </div>

                      <div className="settings-block">
                        <div className="settings-block__title settings-block__title--row">
                          <span>通知历史</span>
                          <span className="settings-block__title-actions">
                            <button
                              type="button"
                              className="settings-action-btn settings-action-btn--mini"
                              onClick={loadHistory}
                            >
                              <RefreshCw size={12} strokeWidth={2} />
                              刷新
                            </button>
                            <button
                              type="button"
                              className="settings-action-btn settings-action-btn--mini"
                              data-notify-history-clear="true"
                              disabled={history.length === 0}
                              onClick={() => void handleClearHistory()}
                            >
                              <Trash2 size={12} strokeWidth={2} />
                              清空
                            </button>
                          </span>
                        </div>
                        <div className="settings-notify-history">
                          {history.length === 0 ? (
                            <div className="settings-notify-history__empty">
                              <History size={16} strokeWidth={1.8} />
                              <span>还没有通知记录；实际弹出的通知会保存在这里</span>
                            </div>
                          ) : (
                            <div className="settings-notify-history__list">
                              {history.slice(0, 30).map((item) => (
                                <div
                                  className="settings-notify-history__item"
                                  key={`${item.id}-${item.createdAt}`}
                                  data-notify-history-item="true"
                                >
                                  <span
                                    className={`settings-notify-history__dot settings-notify-history__dot--${item.tone}`}
                                    aria-hidden="true"
                                  />
                                  <div className="settings-notify-history__copy">
                                    <strong>{item.title}</strong>
                                    <span>{item.body ?? item.detail ?? ''}</span>
                                  </div>
                                  <time>{formatHistoryTime(item.createdAt)}</time>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="settings-hint-card settings-hint-card--row">
                  <span className="settings-hint-card__icon">
                    <BellRing size={18} strokeWidth={1.8} />
                  </span>
                  <div className="settings-hint-card__text">
                    <strong>通知测试</strong>
                    <p>发送一条测试卡片，检查当前位置、宽度、透明度、密度与停留时长。</p>
                  </div>
                  <button
                    type="button"
                    className="settings-action-btn settings-action-btn--primary"
                    disabled={testing}
                    onClick={() => void handleTestNotification()}
                  >
                    <BellRing size={13} strokeWidth={2} />
                    {testing ? '发送中…' : '发送测试通知'}
                  </button>
                </div>
              </div>
            )}

            {category === 'about' && (
              <div className="settings-section settings-tab-panel" data-settings-panel="about">
                <div className="settings-about-hero">
                  <span className="settings-about-hero__mark">
                    <img
                      src="./assets/brand/brand-2inhub-pill.png"
                      alt="2IN HUB"
                      draggable={false}
                    />
                  </span>
                  <div className="settings-about-hero__copy">
                    <div className="settings-about-hero__title">
                      <h3>2In Hub</h3>
                      <span className="settings-version-pill">{appVersion}</span>
                    </div>
                    <p>多品牌外设的本地驱动工作台</p>
                  </div>
                  <span className="settings-about-hero__badge">
                    <span className="settings-about-hero__dot" aria-hidden="true" />
                    本地运行
                  </span>
                </div>

                <div className="settings-meta-grid">
                  <div className="settings-meta-card">
                    <span>应用版本</span>
                    <strong>{appVersion}</strong>
                  </div>
                  <div className="settings-meta-card">
                    <span>Electron</span>
                    <strong>{appInfo?.electron ?? '—'}</strong>
                  </div>
                  <div className="settings-meta-card">
                    <span>Chromium</span>
                    <strong>{appInfo?.chrome ?? '—'}</strong>
                  </div>
                  <div className="settings-meta-card">
                    <span>运行平台</span>
                    <strong>{platformLabel(appInfo?.platform)}</strong>
                  </div>
                </div>

                <div className="settings-about-licenses">
                  <div className="settings-about-licenses__head">
                    <div className="settings-about-licenses__heading">
                      <h4>开源许可</h4>
                      <p>驱动框架与界面使用的开源项目</p>
                    </div>
                    <span className="settings-about-licenses__count">
                      {FRAMEWORK_LICENSES.length} 项
                    </span>
                  </div>
                  <div className="settings-about-licenses__list">
                    {FRAMEWORK_LICENSES.map(({ name, license, detail, Icon, text }) => {
                      const open = openLicense === name
                      return (
                        <div
                          className={`settings-license-row${open ? ' is-open' : ''}`}
                          key={name}
                        >
                          <button
                            type="button"
                            className="settings-license-row__summary"
                            aria-expanded={open}
                            onClick={() => setOpenLicense(open ? null : name)}
                          >
                            <span className="settings-license-row__icon">
                              <Icon size={14} strokeWidth={1.9} />
                            </span>
                            <span className="settings-license-row__copy">
                              <strong>{name}</strong>
                              <span>{detail}</span>
                            </span>
                            <span className="settings-license-row__badge">{license}</span>
                            <ChevronDown
                              size={14}
                              strokeWidth={2}
                              className="settings-license-row__chevron"
                            />
                          </button>
                          {open && (
                            <pre className="settings-license-row__license">{text}</pre>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="settings-path-card">
                  <span className="settings-path-card__icon">
                    <FolderOpen size={17} strokeWidth={1.8} />
                  </span>
                  <div className="settings-path-card__copy">
                    <span>用户数据目录</span>
                    <code title={dataDir}>{dataDir}</code>
                  </div>
                  <button
                    type="button"
                    className="settings-action-btn"
                    onClick={() => void handleOpenDataDir()}
                  >
                    <FolderOpen size={13} strokeWidth={2} />
                    打开目录
                  </button>
                </div>

                <div className="settings-about-actions">
                  <button
                    type="button"
                    className="settings-action-btn"
                    onClick={() => void handleCopyDiagnostics()}
                  >
                    <Copy size={13} strokeWidth={2} />
                    复制诊断信息
                  </button>
                  <span>会复制版本、运行环境和数据目录，方便排查问题。</span>
                </div>
              </div>
            )}
          </div>

          <aside className="settings-summary" aria-label="当前设置概览">
            <div className="settings-summary__head">
              <strong>当前概览</strong>
              <span
                className={`settings-summary__status${settingsState.saving ? ' is-saving' : ''}`}
              >
                <span className="settings-summary__status-dot" aria-hidden="true" />
                {settingsState.saving || applying ? '正在保存…' : dirty ? '有未应用的更改' : '已保存'}
              </span>
            </div>
            <div className="settings-summary__list">
              <div className="settings-summary__item">
                <span>开机自启动</span>
                <strong>{settings.autoLaunch ? '已开启' : '已关闭'}</strong>
              </div>
              <div className="settings-summary__item">
                <span>启动后托盘</span>
                <strong>
                  {settings.autoLaunch
                    ? settings.launchMinimizeToTray
                      ? '开启'
                      : '关闭'
                    : '跟随系统'}
                </strong>
              </div>
              <div className="settings-summary__item">
                <span>关闭窗口</span>
                <strong>{settings.closeBehavior === 'exit' ? '退出程序' : '最小化到托盘'}</strong>
              </div>
              <div className="settings-summary__item">
                <span>屏幕通知</span>
                <strong>
                  {!notifications.enabled
                    ? '已关闭'
                    : pauseActive
                      ? '临时暂停中'
                      : '已开启'}
                </strong>
              </div>
              <div className="settings-summary__item">
                <span>临时暂停</span>
                <strong>
                  {pauseActive ? `剩余 ${formatPauseRemaining(pauseRemaining)}` : '未暂停'}
                </strong>
              </div>
              <div className="settings-summary__item">
                <span>提醒类型</span>
                <strong>{enabledNotificationCount} / 7 类</strong>
              </div>
              <div className="settings-summary__item">
                <span>弹出位置</span>
                <strong>{POSITION_LABELS[notifications.position]}</strong>
              </div>
              <div className="settings-summary__item">
                <span>卡片样式</span>
                <strong>
                  {notifications.width}px · {notifications.density === 'compact' ? '紧凑' : '舒适'}
                </strong>
              </div>
              <div className="settings-summary__item">
                <span>界面缩放</span>
                <strong>
                  {settings.uiScale}%
                  {uiScaleDraft !== settings.uiScale ? ` → ${uiScaleDraft}%（待确认）` : ''}
                </strong>
              </div>
              <div className="settings-summary__item">
                <span>性能模式</span>
                <strong>{settings.performanceMode ? '已开启' : '已关闭'}</strong>
              </div>
              <div className="settings-summary__item">
                <span>单击托盘</span>
                <strong>
                  {settings.trayClickAction === 'toggle'
                    ? '显示/隐藏'
                    : settings.trayClickAction === 'none'
                      ? '不响应'
                      : '显示主窗口'}
                </strong>
              </div>
            </div>
            <div className="settings-summary__divider" />
            <p className="settings-summary__note">
              <Lock size={12} strokeWidth={2} />
              设置只保存在本机，重启后自动恢复。
            </p>
          </aside>
        </div>
      </div>

      <UnsavedChangesDialog
        open={pendingLeave !== null}
        busy={applying}
        message="当前设置修改还没有应用，是否保存后再离开？"
        onCancel={() => {
          if (!applying) setPendingLeave(null)
        }}
        onDiscard={handleLeaveDiscard}
        onSave={handleLeaveSave}
      />
      <ConfirmDialog
        open={resetOpen}
        title="恢复默认设置"
        message={
          category === 'notifications'
            ? '将重置消息通知的全部设置（提醒类型、布局、交互、声音、免打扰与历史选项），不影响基础设置与主题外观。'
            : category === 'general'
              ? '将重置启动、窗口、界面缩放、性能模式与托盘设置，不影响通知设置与主题外观。'
              : '将重置全局设置（基础设置与消息通知），主题外观、模块与设备配置不会受影响。'
        }
        confirmLabel="恢复默认"
        busy={resetting}
        onCancel={() => {
          if (!resetting) setResetOpen(false)
        }}
        onConfirm={() => void handleReset()}
      />
    </div>
  )
}