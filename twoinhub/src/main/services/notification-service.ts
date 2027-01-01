import { BrowserWindow, app, screen, shell, type Display } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { writeFileAtomic } from './atomic-write'

import { IPC_EVENTS } from '@shared/ipc'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  MODULE_EVENT_BACKGROUND_ERROR,
  NOTIFICATION_OVERLAY_TITLE,
  MODULE_EVENT_DPI_CHANGED,
  normalizeNotificationSettings,
  type AppNotification,
  type BackgroundErrorEventPayload,
  type DpiChangedEventPayload,
  type NoticeCategory,
  type NotificationHistoryEntry,
  type NotificationInput,
  type NotificationSettings,
} from '@shared/notifications'
import type { ProfileApplyProgress, ProfileApplyRow } from '@shared/profiles'

const LEAVE_MS = 220
const DEDUPE_MS = 1800
const HISTORY_LIMIT = 100
/** Destroy the idle overlay renderer after this long with no cards to keep idle resource use ~0. */
const OVERLAY_IDLE_DESTROY_MS = 20_000

export interface NotificationServiceOptions {
  /** Called when the user clicks a card; `error` cards route to diagnostics, others to main. */
  onActivate?: (kind: 'error' | 'default') => void
  /** Called whenever a timed notification pause starts, changes or expires. */
  onPauseChange?: (pausedUntil: number | null) => void
  /** Initial persisted settings (defaults are used when omitted). */
  settings?: NotificationSettings
  /** Data directory for persisted notification history. */
  dataDir?: string
  /** Returns true when a game is active (used for muteInGame). */
  isGameActive?: () => boolean
}

/**
 * Owns the global self-drawn notification stack and its dedicated transparent overlay window.
 *
 * Everything runs in the main process so notifications keep appearing at the bottom-right of the
 * screen even when the main window is minimized or released to the tray. The overlay window is a
 * frameless, transparent, always-on-top, non-focusable window that is click-through until the
 * pointer hovers a card; it loads the normal renderer bundle with `?overlay=notifications`.
 */
export class NotificationService {
  private items: AppNotification[] = []
  private sequence = 0
  private win: BrowserWindow | null = null
  private windowLoaded = false
  private overlayHeight = 0
  private destroyTimer: NodeJS.Timeout | null = null
  private readonly timers = new Map<number, NodeJS.Timeout>()
  private readonly removeTimers = new Map<number, NodeJS.Timeout>()
  private readonly expiresAt = new Map<number, number>()
  private readonly remaining = new Map<number, number>()
  private readonly handledRuns = new Set<string>()
  private settings: NotificationSettings = { ...DEFAULT_NOTIFICATION_SETTINGS }
  private history: NotificationHistoryEntry[] = []
  private readonly historyPath: string | null
  private readonly pausePath: string | null
  private persistQueue: Promise<void> = Promise.resolve()
  private pendingSoundPreview: AppNotification['tone'] | null = null
  private pauseUntil: number | null = null
  private pauseTimer: NodeJS.Timeout | null = null

  private readonly onDisplayChange = (): void => {
    if (this.win && !this.win.isDestroyed() && this.overlayHeight > 0) {
      this.positionOverlay(this.win, this.overlayHeight)
    }
  }

  constructor(private readonly options: NotificationServiceOptions = {}) {
    if (options.settings) this.settings = normalizeNotificationSettings(options.settings)
    this.historyPath = options.dataDir ? join(options.dataDir, 'notification-history.json') : null
    this.pausePath = options.dataDir ? join(options.dataDir, 'notification-pause.json') : null
    this.loadHistory()
    this.loadPauseState()
    screen.on('display-metrics-changed', this.onDisplayChange)
    screen.on('display-added', this.onDisplayChange)
    screen.on('display-removed', this.onDisplayChange)
  }

  getItems(): AppNotification[] {
    return this.items.map((item) => ({ ...item }))
  }

  getSettings(): NotificationSettings {
    return { ...this.settings }
  }

  getHistory(): NotificationHistoryEntry[] {
    return this.history.map((item) => ({ ...item }))
  }

  clearHistory(): void {
    this.history = []
    this.persistHistory()
  }

  /** Play the notification chime once for the settings preview button. */
  testSound(tone: AppNotification['tone'] = 'success'): boolean {
    const win = this.ensureWindow()
    if (!this.windowLoaded || win.isDestroyed()) {
      this.pendingSoundPreview = tone
    } else {
      this.sendPlaySound(tone)
    }
    if (this.items.length === 0) this.scheduleDestroy()
    return true
  }

  /** Timed manual pause shared by the tray submenu and Settings → 免打扰. */
  getPausedUntil(): number | null {
    if (this.pauseUntil === null) return null
    if (this.pauseUntil > Date.now()) return this.pauseUntil
    this.setPausedUntil(null)
    return null
  }

  setPausedUntil(until: number | null): void {
    const next =
      typeof until === 'number' && Number.isFinite(until) && until > Date.now()
        ? Math.round(until)
        : null
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer)
      this.pauseTimer = null
    }
    this.pauseUntil = next
    if (next !== null) {
      for (const item of this.items.filter((entry) => !entry.leaving)) this.dismiss(item.id)
      this.armPauseTimer(next)
    }
    this.persistPauseState(next)
    this.options.onPauseChange?.(next)
  }

  private armPauseTimer(next: number): void {
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null
      this.pauseUntil = null
      this.persistPauseState(null)
      this.options.onPauseChange?.(null)
    }, Math.max(1, next - Date.now()))
    this.pauseTimer.unref?.()
  }

  private loadPauseState(): void {
    if (!this.pausePath) return
    try {
      if (!existsSync(this.pausePath)) return
      const parsed = JSON.parse(readFileSync(this.pausePath, 'utf8')) as
        | number
        | { until?: unknown }
        | null
      const until =
        typeof parsed === 'number'
          ? parsed
          : typeof parsed === 'object' && parsed !== null && typeof parsed.until === 'number'
            ? parsed.until
            : null
      if (until !== null && Number.isFinite(until) && until > Date.now()) {
        this.pauseUntil = Math.round(until)
        this.armPauseTimer(this.pauseUntil)
      }
    } catch {
      // Corrupt/missing pause state is treated as not paused.
    }
  }

  private persistPauseState(until: number | null): void {
    if (!this.pausePath) return
    this.enqueuePersist(this.pausePath, JSON.stringify({ until }, null, 2))
  }

  /** Apply saved settings live (called whenever settings are persisted). */
  applySettings(value: NotificationSettings): void {
    const previous = this.settings
    const next = normalizeNotificationSettings(value)
    this.settings = next
    for (const item of this.items) {
      if (!item.leaving && !this.isCategoryEnabled(item.category)) this.dismiss(item.id)
    }
    if (!next.enabled) {
      this.sendConfig()
      return
    }
    if (next.maxVisible < previous.maxVisible) this.trimToMaxVisible()
    if (next.errorPersistent !== previous.errorPersistent) {
      for (const item of this.items) {
        if (item.leaving || item.tone !== 'error') continue
        if (next.errorPersistent) {
          this.clearTimer(item.id)
          this.remaining.delete(item.id)
        } else if (!this.timers.has(item.id)) {
          this.scheduleDismiss(item.id, this.effectiveDuration(item))
        }
      }
    }
    this.sendConfig()
    const win = this.win
    if (win && !win.isDestroyed() && this.overlayHeight > 0) {
      this.positionOverlay(win, this.overlayHeight)
    }
    if (next.animation !== previous.animation || next.maxVisible !== previous.maxVisible) {
      this.sendUpdate()
    }
  }

  /* ---------- Queue / timers ---------- */

  isCategoryEnabled(category: NoticeCategory): boolean {
    if (!this.settings.enabled) return false
    switch (category) {
      case 'device-connect':
        return this.settings.deviceConnect
      case 'device-disconnect':
        return this.settings.deviceDisconnect
      case 'apply-success':
        return this.settings.applySuccess
      case 'apply-failure':
        return this.settings.applyFailure
      case 'switch':
        return this.settings.backgroundSwitch
      case 'dpi':
        return this.settings.dpi
      case 'error':
        return this.settings.errors
      default:
        return true
    }
  }

  push(
    input: NotificationInput,
    options: { force?: boolean; skipHistory?: boolean } = {},
  ): number {
    if (!input.title && !input.body) return -1
    if (!options.force && this.getPausedUntil() !== null) return -1
    if (!options.force && !this.isCategoryEnabled(input.category)) return -1
    if (!options.force && this.isSuppressedByScene(input)) return -1
    const key = dedupeKey(input)
    const now = Date.now()
    const duplicate = this.items.find(
      (item) => !item.leaving && now - item.createdAt < DEDUPE_MS && dedupeKey(item) === key,
    )
    if (duplicate) {
      if (!this.isPersistentError(input.tone)) {
        this.scheduleDismiss(duplicate.id, this.effectiveDuration(input))
      }
      return duplicate.id
    }

    if (this.items.length >= this.settings.maxVisible) {
      const oldest = this.items.find((item) => !item.leaving)
      if (oldest) this.removeInternal(oldest.id)
    }

    const id = ++this.sequence
    const entry: AppNotification = {
      id,
      category: input.category,
      tone: input.tone,
      title: input.title,
      ...(input.body ? { body: input.body } : {}),
      ...(input.detail ? { detail: input.detail } : {}),
      createdAt: now,
    }
    this.items = [...this.items, entry]
    if (!options.skipHistory) this.recordHistory(entry)
    if (!this.isPersistentError(input.tone)) {
      this.scheduleDismiss(id, this.effectiveDuration(input))
    }
    this.publish()
    return id
  }

  dismiss(id: number): void {
    const target = this.items.find((item) => item.id === id)
    if (!target || target.leaving) return
    this.clearTimer(id)
    const leaveMs = this.settings.animation ? LEAVE_MS : 0
    if (leaveMs <= 0) {
      const existing = this.removeTimers.get(id)
      if (existing) clearTimeout(existing)
      this.removeTimers.delete(id)
      this.removeInternal(id)
      this.publish()
      return
    }
    this.items = this.items.map((item) => (item.id === id ? { ...item, leaving: true } : item))
    this.sendUpdate()
    const existing = this.removeTimers.get(id)
    if (existing) clearTimeout(existing)
    this.removeTimers.set(
      id,
      setTimeout(() => {
        this.removeTimers.delete(id)
        this.removeInternal(id)
        this.publish()
      }, LEAVE_MS),
    )
  }

  /** Open the main window (or diagnostics for error cards) from a clicked card. */
  activate(id: number): void {
    if (!this.settings.clickToOpen) return
    const target = this.items.find((item) => item.id === id)
    if (!target) return
    this.dismiss(id)
    this.options.onActivate?.(target.tone === 'error' ? 'error' : 'default')
  }

  pause(id: number): void {
    const target = this.items.find((item) => item.id === id)
    if (!target || target.leaving) return
    const exp = this.expiresAt.get(id)
    if (exp === undefined) return
    this.remaining.set(id, Math.max(500, exp - Date.now()))
    this.clearTimer(id)
  }

  resume(id: number): void {
    const target = this.items.find((item) => item.id === id)
    if (!target || target.leaving) return
    if (this.timers.has(id)) return
    if (this.isPersistentError(target.tone)) return
    this.scheduleDismiss(id, this.remaining.get(id) ?? this.effectiveDuration(target))
  }

  /**
   * Renderer reports the card stack height after each update. The overlay window hugs the stack
   * exactly (no full-screen transparent click-catcher), so it needs no platform-specific
   * click-through forwarding and behaves the same on Windows / macOS / Linux.
   */
  setSize(height: unknown): void {
    const numeric = typeof height === 'number' && Number.isFinite(height) ? height : 0
    const next = Math.max(0, Math.round(numeric))
    this.overlayHeight = next
    const win = this.win
    if (next <= 0) {
      if (win && !win.isDestroyed() && win.isVisible()) win.hide()
      this.scheduleDestroy()
      return
    }
    this.cancelDestroy()
    const target = this.ensureWindow()
    if (!this.windowLoaded || target.isDestroyed()) return
    this.positionOverlay(target, next)
    if (!target.isVisible() && this.items.some((item) => !item.leaving)) {
      target.showInactive()
    }
  }

  /* ---------- Main-process event handlers ---------- */

  notifyDeviceConnected(device: { name: string; connection: string }): void {
    const connection =
      device.connection === 'wireless' ? '2.4G 无线' : device.connection === 'usb' ? '有线' : ''
    this.push({
      category: 'device-connect',
      tone: 'success',
      title: '设备已连接',
      body: connection ? `${device.name} · ${connection}` : device.name,
    })
  }

  notifyDeviceDisconnected(name: string): void {
    this.push({
      category: 'device-disconnect',
      tone: 'warning',
      title: '设备已断开',
      body: name,
    })
  }

  testNotification(): boolean {
    this.push(
      {
        category: 'device-connect',
        tone: 'info',
        title: '2InHub 通知测试',
        body: '自绘通知显示正常，设备状态变化时会在这里提醒。',
      },
      { force: true, skipHistory: true },
    )
    return true
  }

  handleModuleEvent(_moduleId: string, event: string, rawPayload: unknown): void {
    if (event === MODULE_EVENT_DPI_CHANGED) {
      const payload = (rawPayload ?? {}) as Partial<DpiChangedEventPayload>
      const stageId =
        typeof payload.stageId === 'number' && payload.stageId > 0 ? Math.round(payload.stageId) : 1
      const x = typeof payload.x === 'number' ? Math.round(payload.x) : 0
      const y = typeof payload.y === 'number' ? Math.round(payload.y) : 0
      const deviceName = typeof payload.deviceName === 'string' ? payload.deviceName.trim() : ''
      const dpiText = x > 0 ? (x === y || y <= 0 ? `${x} DPI` : `${x} × ${y} DPI`) : ''
      this.push({
        category: 'dpi',
        tone: 'info',
        title: 'DPI 已切换',
        body: `第 ${stageId} 档${dpiText ? ` · ${dpiText}` : ''}`,
        ...(deviceName ? { detail: deviceName } : {}),
      })
      return
    }
    if (event === MODULE_EVENT_BACKGROUND_ERROR) {
      const payload = (rawPayload ?? {}) as Partial<BackgroundErrorEventPayload>
      const text =
        typeof payload.message === 'string' && payload.message ? payload.message : '后台任务执行失败'
      this.push({
        category: 'error',
        tone: 'error',
        title: typeof payload.title === 'string' && payload.title ? payload.title : '后台错误',
        body: text,
        ...(typeof payload.detail === 'string' && payload.detail ? { detail: payload.detail } : {}),
      })
    }
  }

  handleProfileProgress(progress: ProfileApplyProgress): void {
    if (!progress || typeof progress !== 'object' || !progress.finished) return
    if (typeof progress.runId === 'string') {
      if (this.handledRuns.has(progress.runId)) return
      this.handledRuns.add(progress.runId)
      if (this.handledRuns.size > 80) {
        for (const id of this.handledRuns) {
          this.handledRuns.delete(id)
          if (this.handledRuns.size <= 40) break
        }
      }
    }

    const rows = Array.isArray(progress.rows) ? progress.rows : []
    const done = rows.filter((row) => row.status === 'done')
    const skipped = rows.filter((row) => row.status === 'skipped')
    const failed = rows.filter((row) => row.status === 'error')
    const manual = progress.reason === 'manual'
    const titleText = progress.title || '配置'
    const names = describeRows(done)
    const ms = maxDuration(done)
    const doneDetail = `${names}${ms !== null ? `${names ? ' · ' : ''}${ms}ms` : ''}`
    const firstError = failed[0]
    const errorDetail = firstError
      ? `${firstError.deviceName}：${firstError.message || '未知错误'}${
          failed.length > 1 ? `（另有 ${failed.length - 1} 台失败）` : ''
        }`
      : ''

    if (failed.length > 0) {
      if (manual) {
        if (done.length > 0) {
          this.push({
            category: 'apply-failure',
            tone: 'error',
            title: '部分设备下发失败',
            body: `${done.length} 台成功，${failed.length} 台失败`,
            detail: errorDetail,
          })
        } else {
          this.push({
            category: 'apply-failure',
            tone: 'error',
            title: '配置下发失败',
            body: `「${titleText}」下发失败`,
            detail: errorDetail,
          })
        }
      } else {
        this.push({
          category: 'error',
          tone: 'error',
          title: progress.reason === 'reconnect' ? '设备重连补写失败' : '后台切换失败',
          body: `「${titleText}」切换出错`,
          detail: errorDetail,
        })
      }
      return
    }

    if (done.length > 0) {
      const skippedSuffix = skipped.length ? ` · ${skipped.length} 台离线已跳过` : ''
      if (manual) {
        if (rows.length === 1 || done.length === 1) {
          const single = done[0]
          this.push({
            category: 'apply-success',
            tone: 'success',
            title: '配置下发成功',
            body: titleText,
            ...(single && rowDuration(single) !== null
              ? { detail: `已写入设备 · ${rowDuration(single)}ms${skippedSuffix}` }
              : { detail: single?.deviceName ?? skippedSuffix.replace(/^ · /, '') }),
          })
        } else {
          this.push({
            category: 'apply-success',
            tone: 'success',
            title: '配置下发成功',
            body: `已下发 ${done.length} 台设备`,
            detail: `${doneDetail}${skippedSuffix}`,
          })
        }
        return
      }

      if (progress.reason === 'app-launch') {
        this.push({
          category: 'switch',
          tone: 'success',
          title: '后台参数切换',
          body: `已切换到「${titleText}」配置`,
          detail: `${doneDetail}${skippedSuffix}`,
        })
        return
      }
      if (progress.reason === 'app-exit') {
        this.push({
          category: 'switch',
          tone: 'success',
          title: '后台参数切换',
          body: `已离开应用，恢复「${titleText}」`,
          detail: `${doneDetail}${skippedSuffix}`,
        })
        return
      }
      if (progress.reason === 'reconnect') {
        this.push({
          category: 'switch',
          tone: 'success',
          title: '设备重连补写',
          body: `已为 ${done.length} 台设备自动补写`,
          detail: `${doneDetail}${skippedSuffix}`,
        })
        return
      }
      this.push({
        category: 'apply-success',
        tone: 'success',
        title: '配置已应用',
        body: titleText,
        detail: `${doneDetail}${skippedSuffix}`,
      })
      return
    }

    if (skipped.length > 0) {
      if (manual) {
        this.push({
          category: 'apply-failure',
          tone: 'warning',
          title: '配置下发已跳过',
          body: `${skipped.length} 台设备离线，重新连接后会自动补写`,
          detail: describeRows(skipped),
        })
      } else {
        this.push({
          category: 'switch',
          tone: 'warning',
          title: progress.reason === 'reconnect' ? '设备重连补写已跳过' : '后台切换已跳过',
          body: '设备离线，重新连接后会自动补写',
          detail: describeRows(skipped),
        })
      }
    }
  }

  dispose(): void {
    screen.removeListener('display-metrics-changed', this.onDisplayChange)
    screen.removeListener('display-added', this.onDisplayChange)
    screen.removeListener('display-removed', this.onDisplayChange)
    this.cancelDestroy()
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer)
      this.pauseTimer = null
    }
    this.pauseUntil = null
    this.pendingSoundPreview = null
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    for (const timer of this.removeTimers.values()) clearTimeout(timer)
    this.removeTimers.clear()
    this.expiresAt.clear()
    this.remaining.clear()
    this.items = []
    this.handledRuns.clear()
    this.windowLoaded = false
    this.overlayHeight = 0
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }

  /* ---------- Overlay window ---------- */

  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    const isLinux = process.platform === 'linux'
    const win = new BrowserWindow({
      width: this.settings.width,
      height: 1,
      show: false,
      frame: false,
      // Linux transparency needs a compositing WM; fall back to a solid surface there.
      transparent: !isLinux,
      backgroundColor: isLinux ? '#f4f4f5' : '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      // Win/macOS: never activate or steal focus. Linux WMs need a focusable window to route
      // mouse clicks to it; showInactive() still avoids focusing when a card appears.
      focusable: isLinux,
      acceptFirstMouse: true,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: NOTIFICATION_OVERLAY_TITLE,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    })
    this.win = win
    this.windowLoaded = false
    this.overlayHeight = 0
    if (isLinux) win.setAlwaysOnTop(true)
    else win.setAlwaysOnTop(true, 'screen-saver')
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    }
    win.once('closed', () => {
      if (this.win === win) {
        this.win = null
        this.windowLoaded = false
        this.overlayHeight = 0
      }
    })
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.webContents.once('did-finish-load', () => {
      if (this.win !== win) return
      this.windowLoaded = true
      this.sendConfig()
      this.sendUpdate()
      if (this.pendingSoundPreview) {
        const tone = this.pendingSoundPreview
        this.pendingSoundPreview = null
        this.sendPlaySound(tone)
      }
    })

    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const entryPath = join(__dirname, '../renderer/overlay.html')
    if (!app.isPackaged && devUrl) {
      try {
        const url = new URL('/overlay.html', devUrl)
        void win.loadURL(url.toString()).catch((error) => {
          console.error('[twoinhub] failed to load notification overlay URL:', error)
        })
      } catch (error) {
        console.error('[twoinhub] invalid notification overlay URL:', error)
      }
    } else {
      void win.loadFile(entryPath).catch((error) => {
        console.error('[twoinhub] failed to load notification overlay file:', error)
      })
    }
    return win
  }

  private targetDisplay(): Display {
    if (this.settings.display === 'primary') return screen.getPrimaryDisplay()
    if (this.settings.display === 'cursor') {
      return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    }
    if (this.settings.display === 'specific' && this.settings.displayId !== null) {
      const picked = screen.getAllDisplays().find((display) => display.id === this.settings.displayId)
      if (picked) return picked
    }
    const main = BrowserWindow.getAllWindows().find(
      (candidate) => candidate !== this.win && !candidate.isDestroyed() && candidate.isVisible(),
    )
    if (main) {
      const bounds = main.getBounds()
      return screen.getDisplayNearestPoint({
        x: bounds.x + Math.round(bounds.width / 2),
        y: bounds.y + Math.round(bounds.height / 2),
      })
    }
    return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  }

  private positionOverlay(win: BrowserWindow, height: number): void {
    const workArea = this.targetDisplay().workArea
    const { width, margin, position } = this.settings
    const maxHeight = Math.max(1, workArea.height - margin * 2)
    const clampedHeight = Math.max(1, Math.min(height, maxHeight))
    const x =
      position === 'bottom-left' || position === 'top-left'
        ? workArea.x + margin
        : workArea.x + workArea.width - width - margin
    const y =
      position === 'top-left' || position === 'top-right'
        ? workArea.y + margin
        : workArea.y + workArea.height - clampedHeight - margin
    win.setBounds({ x, y, width, height: clampedHeight })
  }

  private cancelDestroy(): void {
    if (this.destroyTimer) clearTimeout(this.destroyTimer)
    this.destroyTimer = null
  }

  private scheduleDestroy(): void {
    this.cancelDestroy()
    this.destroyTimer = setTimeout(() => {
      this.destroyTimer = null
      const win = this.win
      if (!win || win.isDestroyed()) return
      if (this.items.length > 0) return
      this.windowLoaded = false
      this.overlayHeight = 0
      win.destroy()
      this.win = null
    }, OVERLAY_IDLE_DESTROY_MS)
    this.destroyTimer.unref?.()
  }

  private publish(): void {
    const hasActive = this.items.some((item) => !item.leaving)
    if (hasActive) {
      this.cancelDestroy()
      this.ensureWindow()
    }
    this.sendUpdate()
  }

  private sendUpdate(): void {
    const win = this.win
    if (!win || win.isDestroyed() || !this.windowLoaded) return
    try {
      win.webContents.send(IPC_EVENTS.notificationsUpdate, this.getItems())
    } catch {
      // Overlay is tearing down; the next push recreates it.
    }
  }

  private sendConfig(): void {
    const win = this.win
    if (!win || win.isDestroyed() || !this.windowLoaded) return
    try {
      win.webContents.send(IPC_EVENTS.notificationsConfigUpdate, this.getSettings())
    } catch {
      // Overlay is tearing down; the next ensureWindow sends the config on load.
    }
  }

  private sendPlaySound(tone: AppNotification['tone'] = 'success'): void {
    const win = this.win
    if (!win || win.isDestroyed() || !this.windowLoaded) return
    try {
      win.webContents.send(IPC_EVENTS.notificationsPlaySound, tone)
    } catch {
      // Overlay is tearing down; ignore the preview.
    }
  }

  private isSuppressedByScene(input: NotificationInput): boolean {
    const quietDnd = this.settings.dndEnabled && this.isQuietHoursNow()
    let gameDnd = false
    if (this.settings.muteInGame) {
      try {
        gameDnd = Boolean(this.options.isGameActive?.())
      } catch {
        // Treat detection failures as not in game.
      }
    }
    if (quietDnd || gameDnd) {
      if (!(input.tone === 'error' && this.settings.dndAllowErrors)) return true
    }
    return false
  }

  private isQuietHoursNow(): boolean {
    const start = parseMinutes(this.settings.dndStart)
    const end = parseMinutes(this.settings.dndEnd)
    if (start === null || end === null || start === end) return false
    const days = this.settings.dndDays
    if (days.length === 0) return false
    const now = new Date()
    const current = now.getHours() * 60 + now.getMinutes()
    const today = now.getDay()
    if (start < end) return days.includes(today) && current >= start && current < end
    // Cross-midnight: early-morning time belongs to the previous day's schedule.
    return current >= start
      ? days.includes(today)
      : current < end
        ? days.includes((today + 6) % 7)
        : false
  }

  private loadHistory(): void {
    if (!this.historyPath) return
    try {
      if (!existsSync(this.historyPath)) return
      const parsed = JSON.parse(readFileSync(this.historyPath, 'utf8'))
      if (!Array.isArray(parsed)) return
      this.history = parsed
        .filter((item): item is NotificationHistoryEntry => Boolean(item) && typeof item === 'object')
        .slice(0, HISTORY_LIMIT)
    } catch {
      this.history = []
    }
  }

  private recordHistory(entry: AppNotification): void {
    const item: NotificationHistoryEntry = {
      id: entry.id,
      category: entry.category,
      tone: entry.tone,
      title: entry.title,
      ...(entry.body ? { body: entry.body } : {}),
      ...(entry.detail ? { detail: entry.detail } : {}),
      createdAt: entry.createdAt,
    }
    this.history = [item, ...this.history].slice(0, HISTORY_LIMIT)
    this.persistHistory()
  }

  private persistHistory(): void {
    if (!this.historyPath) return
    this.enqueuePersist(this.historyPath, JSON.stringify(this.history, null, 2))
  }

  /**
   * Serialize history/pause writes so concurrent notifications or clearHistory()
   * cannot complete out of order and resurrect stale content.
   */
  private enqueuePersist(filePath: string, data: string): void {
    const write = this.persistQueue.then(() => writeFileAtomic(filePath, data))
    this.persistQueue = write.catch(() => {
      // Best-effort persistence must never block notifications.
    })
  }

  private trimToMaxVisible(): void {
    while (this.items.filter((item) => !item.leaving).length > this.settings.maxVisible) {
      const oldest = this.items.find((item) => !item.leaving)
      if (!oldest) break
      this.removeInternal(oldest.id)
    }
  }

  /* ---------- Timer helpers ---------- */

  private isPersistentError(tone: AppNotification['tone']): boolean {
    return tone === 'error' && this.settings.errorPersistent
  }

  private effectiveDuration(input: NotificationInput): number {
    const base =
      typeof input.durationMs === 'number' && input.durationMs > 0
        ? input.durationMs
        : baseDuration(input)
    return Math.round(base * this.settings.durationScale)
  }

  private clearTimer(id: number): void {
    const timer = this.timers.get(id)
    if (timer) {
      clearTimeout(timer)
      this.timers.delete(id)
    }
    this.expiresAt.delete(id)
  }

  private scheduleDismiss(id: number, durationMs: number): void {
    this.clearTimer(id)
    const ms = Math.max(500, durationMs)
    const now = Date.now()
    this.expiresAt.set(id, now + ms)
    this.remaining.set(id, ms)
    const timer = setTimeout(() => {
      this.timers.delete(id)
      this.dismiss(id)
    }, ms)
    timer.unref?.()
    this.timers.set(id, timer)
  }

  private removeInternal(id: number): void {
    this.clearTimer(id)
    const removeTimer = this.removeTimers.get(id)
    if (removeTimer) {
      clearTimeout(removeTimer)
      this.removeTimers.delete(id)
    }
    this.remaining.delete(id)
    const next = this.items.filter((item) => item.id !== id)
    if (next.length !== this.items.length) this.items = next
  }
}

type NotificationLike = Pick<AppNotification, 'category' | 'tone' | 'title' | 'body' | 'detail'>

function parseMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function baseDuration(input: NotificationInput): number {
  if (input.tone === 'error') return 7000
  if (input.tone === 'warning') return 4800
  if (input.category === 'dpi') return 3000
  if (input.category.startsWith('device')) return 4000
  return 4200
}

function dedupeKey(input: NotificationLike): string {
  return `${input.category}|${input.tone}|${input.title}|${input.body ?? ''}|${input.detail ?? ''}`
}

function rowDuration(row: ProfileApplyRow): number | null {
  const match = /^(\d+)ms$/.exec((row.message ?? '').trim())
  return match ? Number(match[1]) : null
}

function maxDuration(rows: ProfileApplyRow[]): number | null {
  let max: number | null = null
  for (const row of rows) {
    const ms = rowDuration(row)
    if (ms !== null && (max === null || ms > max)) max = ms
  }
  return max
}

function describeRows(rows: ProfileApplyRow[]): string {
  const names = [...new Set(rows.map((row) => row.deviceName).filter(Boolean))]
  if (names.length === 0) return ''
  if (names.length <= 3) return names.join('、')
  return `${names.slice(0, 3).join('、')} 等 ${names.length} 台设备`
}
