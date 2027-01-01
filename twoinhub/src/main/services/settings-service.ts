import { app } from 'electron'
import { existsSync } from 'node:fs'
import { readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'

import {
  DEFAULT_GLOBAL_SETTINGS,
  normalizeGlobalSettings,
  type GlobalSettings,
} from '@shared/global-settings'

import { writeFileAtomic } from './atomic-write'

/** 开机自启动时传给主进程的标记参数。 */
export const AUTOSTART_FLAG = '--autostart'

/** 启动参数是否来自开机自启动。 */
export function launchedAtLogin(): boolean {
  if (process.argv.includes(AUTOSTART_FLAG)) return true
  if (process.platform === 'darwin') {
    try {
      return app.getLoginItemSettings().wasOpenedAtLogin === true
    } catch {
      return false
    }
  }
  return false
}

/** App-level global settings persisted in `settings.json` under the portable data dir. */
export class SettingsService {
  readonly dataDir: string
  private readonly settingsPath: string
  private readonly portable: boolean
  private settings: GlobalSettings = { ...DEFAULT_GLOBAL_SETTINGS }
  private persistQueue: Promise<void> = Promise.resolve()
  private saveRevision = 0

  constructor(dataDir: string, options: { portable?: boolean } = {}) {
    this.dataDir = dataDir
    this.settingsPath = join(dataDir, 'settings.json')
    this.portable = Boolean(options.portable)
  }

  async init(): Promise<void> {
    const existed = existsSync(this.settingsPath)
    let loaded = false
    try {
      const raw = await readFile(this.settingsPath, 'utf8')
      this.settings = normalizeGlobalSettings(JSON.parse(raw))
      loaded = true
    } catch {
      this.settings = { ...DEFAULT_GLOBAL_SETTINGS }
      if (existed && existsSync(this.settingsPath)) {
        // Preserve the corrupt file for recovery instead of overwriting it on next save,
        // and leave the OS login item untouched since we no longer know the user's choice.
        await rename(this.settingsPath, `${this.settingsPath}.corrupt-${Date.now()}`).catch(
          () => undefined,
        )
      }
    }
    if (loaded || !existed) this.applyAutoLaunch()
  }

  getSettings(): GlobalSettings {
    return this.settings
  }

  async saveSettings(value: unknown): Promise<GlobalSettings> {
    const previous = this.settings
    const revision = ++this.saveRevision
    const next = normalizeGlobalSettings(value)
    const autoLaunchChanged = next.autoLaunch !== previous.autoLaunch
    this.settings = next
    try {
      await this.persistSettings()
    } catch (error) {
      // Only roll back if no newer save has been accepted while this write was in flight.
      if (this.saveRevision === revision) this.settings = previous
      throw error
    }
    if (autoLaunchChanged) this.applyAutoLaunch()
    return this.settings
  }

  private persistSettings(): Promise<void> {
    const payload = JSON.stringify(this.settings, null, 2)
    const write = this.persistQueue.then(() => writeFileAtomic(this.settingsPath, payload))
    this.persistQueue = write.catch(() => undefined)
    return write
  }

  private loginItemArgs(): string[] {
    // 开发模式下 electron.exe 需要显式带上应用目录；打包后只需要启动标记。
    return app.isPackaged ? [AUTOSTART_FLAG] : [app.getAppPath(), AUTOSTART_FLAG]
  }

  private applyAutoLaunch(): void {
    // Green/portable builds must not register system startup/login items.
    if (this.portable) return
    try {
      app.setLoginItemSettings({
        openAtLogin: this.settings.autoLaunch,
        path: process.execPath,
        args: this.loginItemArgs(),
      })
    } catch (error) {
      console.warn('[settings] failed to update login item:', error)
    }
  }
}