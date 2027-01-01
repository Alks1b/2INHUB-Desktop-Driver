import { BrowserWindow } from 'electron'
import { existsSync } from 'node:fs'
import { readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'

import { IPC_EVENTS } from '@shared/ipc'
import {
  EMPTY_PROFILE_BINDINGS,
  PROFILE_COMMANDS,
  normalizeProfileBindings,
  parseProfileDeviceKey,
  profileDeviceKey,
  tierForRule,
  type ProfileActiveApp,
  type ProfileAppRule,
  type ProfileApplyProgress,
  type ProfileApplyReason,
  type ProfileApplyResult,
  type ProfileApplyRow,
  type ProfileBindingsDoc,
  type ProfileBundle,
  type ProfileForegroundInfo,
  type ProfileImportResult,
  type ProfileModelSummary,
  type ProfileShellState,
  type ProfileTier,
} from '@shared/profiles'

import { writeFileAtomic } from './atomic-write'
import { ForegroundMonitor, type ForegroundInfo } from './foreground-monitor'
import type { ModuleService } from './module-service'

interface ProfileServiceHooks {
  onProgress?: (progress: ProfileApplyProgress) => void
  onBackgroundError?: (notice: { title: string; body: string; detail?: string }) => void
}

interface ApplyEntry {
  deviceKey: string
  configId: string
  tier: ProfileTier
}

/**
 * Shell-side half of 我的配置.
 *
 * Owns the app rule table, default selections, foreground-process monitoring and
 * apply scheduling. Config snapshots and hardware writes stay inside each module
 * (`profiles.list/capture/apply/...`); this service never inspects snapshot payloads.
 */
export class ProfileService {
  private doc: ProfileBindingsDoc = { ...EMPTY_PROFILE_BINDINGS, defaults: {}, rules: [] }
  private readonly file: string
  private monitor: ForegroundMonitor | null = null
  private activeApp: ProfileActiveApp = { appId: null, name: null, exe: null }
  private foreground: ProfileForegroundInfo = { exe: null, pid: null }
  private currentAppId: string | null = null
  private lastAppliedRule: string | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private runSeq = 0
  private persistQueue: Promise<void> = Promise.resolve()
  /** Last applied context, so a device that reconnects can catch up by itself. */
  private desired:
    | { kind: 'default' }
    | { kind: 'rule'; appId: string }
    | { kind: 'config'; deviceKey: string; configId: string }
    | null = null
  private lastConnected: Map<string, boolean> | null = null
  private reconnectTimer: NodeJS.Timeout | null = null

  constructor(
    dataDir: string,
    private readonly modules: ModuleService,
    private readonly hooks: ProfileServiceHooks = {},
  ) {
    this.file = join(dataDir, 'profiles', 'bindings.json')
  }

  async init(): Promise<void> {
    try {
      const raw = await readFile(this.file, 'utf8')
      this.doc = normalizeProfileBindings(JSON.parse(raw))
    } catch {
      if (existsSync(this.file)) {
        await rename(this.file, `${this.file}.corrupt-${Date.now()}`).catch(() => undefined)
      }
      this.doc = { ...EMPTY_PROFILE_BINDINGS, defaults: {}, rules: [] }
    }
  }

  getBindings(): ProfileBindingsDoc {
    return this.doc
  }

  async saveBindings(value: unknown): Promise<ProfileBindingsDoc> {
    const previous = this.doc
    const next = normalizeProfileBindings(value)
    this.doc = next
    try {
      await this.persist()
    } catch (error) {
      if (this.doc === next) this.doc = previous
      throw error
    }
    this.broadcast(IPC_EVENTS.profilesChanged, this.doc)
    return this.doc
  }

  /** Gathers the binding table + every module's opaque config library for backup export. */
  async exportBundle(): Promise<ProfileBundle> {
    // Load every library (and generate starter 配置1 where missing) before snapshotting.
    await this.listModels().catch(() => undefined)
    let descriptors: Awaited<ReturnType<ModuleService['list']>> = []
    try {
      descriptors = this.modules.list()
    } catch {
      descriptors = []
    }
    const modules: Record<string, unknown> = {}
    await Promise.all(
      descriptors
        .filter((descriptor) => descriptor.enabled)
        .map(async (descriptor) => {
          try {
            const doc = await this.modules.invoke(
              descriptor.id,
              PROFILE_COMMANDS.exportLibrary,
              [],
            )
            if (doc && typeof doc === 'object') modules[descriptor.id] = doc
          } catch {
            // Module has no profile support: nothing to export for it.
          }
        }),
    )
    return {
      app: '2InHub',
      kind: 'profiles-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      bindings: this.doc,
      modules,
    }
  }

  /** Restores a backup: each module replaces its library, then the binding table is saved. */
  async importBundle(value: unknown): Promise<Omit<ProfileImportResult, 'canceled' | 'filePath'>> {
    if (
      typeof value !== 'object' ||
      value === null ||
      (value as Partial<ProfileBundle>).kind !== 'profiles-export' ||
      (value as Partial<ProfileBundle>).version !== 1
    ) {
      throw new Error('不是有效的 2InHub 我的配置导出文件')
    }
    const bundle = value as Partial<ProfileBundle>
    const importedModules: string[] = []
    const skippedModules: string[] = []
    const failedModules: Array<{ moduleId: string; message: string }> = []
    let descriptors: Awaited<ReturnType<ModuleService['list']>> = []
    try {
      descriptors = this.modules.list()
    } catch {
      descriptors = []
    }
    const enabled = new Set(
      descriptors.filter((descriptor) => descriptor.enabled).map((descriptor) => descriptor.id),
    )
    const source =
      typeof bundle.modules === 'object' && bundle.modules !== null ? bundle.modules : {}
    for (const [moduleId, doc] of Object.entries(source)) {
      if (!enabled.has(moduleId)) {
        skippedModules.push(moduleId)
        continue
      }
      try {
        await this.modules.invoke(moduleId, PROFILE_COMMANDS.importLibrary, [{ doc }])
        importedModules.push(moduleId)
      } catch (error) {
        failedModules.push({
          moduleId,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }
    let bindingsImported = false
    if (bundle.bindings && typeof bundle.bindings === 'object') {
      await this.saveBindings(bundle.bindings)
      bindingsImported = true
    }
    return { importedModules, skippedModules, failedModules, bindingsImported }
  }

  async listModels(): Promise<ProfileModelSummary[]> {
    let descriptors: Awaited<ReturnType<ModuleService['list']>> = []
    try {
      descriptors = this.modules.list()
    } catch {
      return []
    }
    const modules = descriptors.filter((descriptor) => descriptor.enabled)
    const groups = await Promise.all(
      modules.map(async (descriptor) => {
        const out: ProfileModelSummary[] = []
        try {
          const result = await this.modules.invoke(descriptor.id, PROFILE_COMMANDS.list, [])
          if (!Array.isArray(result)) return out
          for (const item of result as ProfileModelSummary[]) {
            if (!item || typeof item !== 'object') continue
            if (typeof item.modelKey !== 'string' || !item.modelKey) continue
            out.push({
              moduleId: descriptor.id,
              modelKey: item.modelKey,
              modelName:
                typeof item.modelName === 'string' ? item.modelName : descriptor.displayName,
              kind: item.kind === 'mouse' ? 'mouse' : 'keyboard',
              connected: item.connected === true,
              configs: Array.isArray(item.configs)
                ? item.configs.filter(
                    (config) => config && typeof config.id === 'string' && config.id,
                  )
                : [],
              // Onboard slot info (mouse only): active slot + available slot ids.
              ...(typeof item.slotId === 'number' && item.slotId > 0
                ? { slotId: item.slotId }
                : {}),
              ...(Array.isArray(item.slotIds)
                ? { slotIds: item.slotIds.filter((id) => typeof id === 'number' && id > 0) }
                : {}),
            })
          }
        } catch {
          // Module has no profile support (or backend failed to activate): skip it.
        }
        return out
      }),
    )
    return groups.flat()
  }

  async getState(): Promise<ProfileShellState> {
    const models = await this.listModels()
    const modelByKey = new Map(
      models.map((model) => [profileDeviceKey(model.moduleId, model.modelKey), model]),
    )
    const defaults: Record<string, string | null> = { ...this.doc.defaults }
    let changed = false

    // Drop stale references to configs that no longer exist. Only keys of models the modules
    // reported right now are checked; a model whose module is temporarily missing stays as-is
    // so its user choices are not wiped by a transient module failure.
    for (const [key, configId] of Object.entries(defaults)) {
      if (!configId) continue
      const model = modelByKey.get(key)
      if (model && !model.configs.some((config) => config.id === configId)) {
        delete defaults[key]
        changed = true
      }
    }
    const rules: ProfileAppRule[] = this.doc.rules.map((rule) => {
      const bindings: Record<string, string> = { ...rule.bindings }
      let touched = false
      for (const [key, configId] of Object.entries(bindings)) {
        const model = parseProfileDeviceKey(key) ? modelByKey.get(key) : undefined
        const stale =
          !parseProfileDeviceKey(key) ||
          (model !== undefined && !model.configs.some((config) => config.id === configId))
        if (stale) {
          delete bindings[key]
          touched = true
        }
      }
      if (!touched) return rule
      changed = true
      return { ...rule, bindings }
    })

    // First sight of a model that already has configs: use its first config as the default.
    for (const model of models) {
      if (model.configs.length === 0) continue
      const key = profileDeviceKey(model.moduleId, model.modelKey)
      if (!(key in defaults)) {
        defaults[key] = model.configs[0].id
        changed = true
      }
    }
    if (changed) {
      this.doc = { ...this.doc, defaults, rules }
      await this.persist()
      this.broadcast(IPC_EVENTS.profilesChanged, this.doc)
    }
    return { bindings: this.doc, models, activeApp: this.activeApp, foreground: this.foreground }
  }

  applyDefault(reason: ProfileApplyReason = 'manual'): Promise<ProfileApplyProgress> {
    return this.enqueue(async () => {
      const progress = await this.runApply({
        reason,
        title: '默认配置',
        // Read at execution time so a binding edit queued right before is honoured.
        entries: this.defaultEntries(),
      })
      this.desired = { kind: 'default' }
      return progress
    })
  }

  applyRule(appId: string, reason: ProfileApplyReason = 'manual'): Promise<ProfileApplyProgress> {
    return this.enqueue(async () => {
      const rule = this.doc.rules.find((item) => item.appId === appId)
      if (!rule) throw new Error(`应用规则不存在：${appId}`)
      const tier = tierForRule(rule)
      const entries: ApplyEntry[] = Object.entries(rule.bindings).map(([deviceKey, configId]) => ({
        deviceKey,
        configId,
        tier,
      }))
      const progress = await this.runApply({ reason, title: rule.name, entries })
      this.desired = { kind: 'rule', appId }
      return progress
    })
  }

  /** Push a single config to its device right away (per-card 下发 button in 我的配置). */
  applyConfig(
    deviceKey: string,
    configId: string,
    reason: ProfileApplyReason = 'manual',
  ): Promise<ProfileApplyProgress> {
    return this.enqueue(async () => {
      const parsed = parseProfileDeviceKey(deviceKey)
      if (!parsed) throw new Error('无效的设备标识')
      const models = await this.listModels().catch(() => [] as ProfileModelSummary[])
      const model = models.find(
        (item) => profileDeviceKey(item.moduleId, item.modelKey) === deviceKey,
      )
      if (!model) throw new Error('模块未提供该型号')
      const config = model.configs.find((item) => item.id === configId)
      if (!config) throw new Error('配置不存在，可能已被删除')
      const progress = await this.runApply({
        reason,
        title: `${model.modelName} · ${config.name}`,
        entries: [{ deviceKey, configId, tier: 'full' }],
      })
      this.desired = { kind: 'config', deviceKey, configId }
      return progress
    })
  }

  /** Shell calls this on every module device-list change; models coming back online catch up. */
  handleDevicesChanged(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      void this.checkReconnects().catch(() => undefined)
    }, 400)
    this.reconnectTimer.unref?.()
  }

  startMonitor(intervalMs = 900): void {
    if (this.monitor) return
    this.monitor = new ForegroundMonitor(intervalMs)
    this.monitor.onChange((info) => {
      this.foreground = { exe: info.exe, pid: info.pid }
      this.broadcast(IPC_EVENTS.profilesForeground, this.foreground)
      void this.handleForeground(info)
    })
    this.monitor.start()
  }

  stopMonitor(): void {
    this.monitor?.stop()
    this.monitor = null
  }

  dispose(): void {
    this.stopMonitor()
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  /** Re-apply the current context (rule binding or default) to freshly reconnected models. */
  private async checkReconnects(): Promise<void> {
    const desired = this.desired
    if (!desired) return
    let models: ProfileModelSummary[] = []
    try {
      models = await this.listModels()
    } catch {
      return
    }
    const now = new Map(
      models.map((model) => [profileDeviceKey(model.moduleId, model.modelKey), model.connected]),
    )
    const previous = this.lastConnected
    this.lastConnected = now
    if (!previous) return
    const rule =
      desired.kind === 'rule' ? this.doc.rules.find((item) => item.appId === desired.appId) : undefined
    const entries: ApplyEntry[] = []
    for (const [key, connected] of now) {
      if (!connected || previous.get(key) !== false) continue
      if (desired.kind === 'config') {
        // A manually pushed config only catches up the device it was pushed to.
        if (key === desired.deviceKey) {
          entries.push({ deviceKey: key, configId: desired.configId, tier: 'full' })
        }
        continue
      }
      const ruleConfigId = rule?.bindings[key]
      if (rule && ruleConfigId) {
        entries.push({ deviceKey: key, configId: ruleConfigId, tier: tierForRule(rule) })
        continue
      }
      const defaultConfigId = this.doc.defaults[key]
      if (defaultConfigId) entries.push({ deviceKey: key, configId: defaultConfigId, tier: 'full' })
    }
    if (entries.length === 0) return
    await this.enqueue(() =>
      this.runApply({ reason: 'reconnect', title: '设备重连补写', entries }),
    )
  }

  private defaultEntries(): ApplyEntry[] {
    const entries: ApplyEntry[] = []
    for (const [deviceKey, configId] of Object.entries(this.doc.defaults)) {
      if (!configId) continue
      entries.push({ deviceKey, configId, tier: 'full' })
    }
    return entries
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async runApply(opts: {
    reason: ProfileApplyReason
    title: string
    entries: ApplyEntry[]
  }): Promise<ProfileApplyProgress> {
    const runId = `run-${++this.runSeq}`
    const models = await this.listModels().catch(() => [] as ProfileModelSummary[])
    const byKey = new Map(models.map((model) => [profileDeviceKey(model.moduleId, model.modelKey), model]))
    const rows: ProfileApplyRow[] = opts.entries.map((entry) => {
      const model = byKey.get(entry.deviceKey)
      const config = model?.configs.find((item) => item.id === entry.configId)
      return {
        deviceKey: entry.deviceKey,
        deviceName: model?.modelName ?? entry.deviceKey,
        configName: config?.name ?? null,
        status: 'pending',
      }
    })
    const progress: ProfileApplyProgress = {
      runId,
      reason: opts.reason,
      title: opts.title,
      rows,
      finished: false,
    }
    this.broadcastProgress(progress)

    // Modules own their own HID channel: entries that belong to different modules can be
    // applied in parallel, while entries inside one module (e.g. several models of the same
    // family) share one device service / transport and must stay serial.
    const groups = new Map<string, number[]>()
    opts.entries.forEach((entry, index) => {
      const moduleId = parseProfileDeviceKey(entry.deviceKey)?.moduleId ?? ''
      const group = groups.get(moduleId)
      if (group) group.push(index)
      else groups.set(moduleId, [index])
    })

    const applyOne = async (index: number): Promise<void> => {
      const entry = opts.entries[index]
      const row = rows[index]
      const parsed = parseProfileDeviceKey(entry.deviceKey)
      const model = byKey.get(entry.deviceKey)
      if (!parsed || !model) {
        row.status = 'error'
        row.message = '模块未提供该型号'
        this.broadcastProgress(progress)
        return
      }
      if (!model.connected) {
        row.status = 'skipped'
        row.message = '未连接，已跳过'
        this.broadcastProgress(progress)
        return
      }
      row.status = 'applying'
      this.broadcastProgress(progress)
      const startedAt = Date.now()
      try {
        const result = (await this.modules.invoke(parsed.moduleId, PROFILE_COMMANDS.apply, [
          { configId: entry.configId, tier: entry.tier, modelKey: parsed.modelKey },
        ])) as ProfileApplyResult | undefined
        if (result && result.skipped) {
          row.status = 'skipped'
          row.message = result.reason || '已跳过'
        } else {
          row.status = 'done'
          row.message = `${Date.now() - startedAt}ms`
        }
      } catch (error) {
        row.status = 'error'
        row.message = error instanceof Error ? error.message : String(error)
      }
      this.broadcastProgress(progress)
    }

    await Promise.all(
      [...groups.values()].map(async (indices) => {
        for (const index of indices) await applyOne(index)
      }),
    )

    // Fresh connected baseline so only genuine offline -> online transitions trigger catch-up.
    this.lastConnected = new Map(
      [...byKey.entries()].map(([key, model]) => [key, model.connected]),
    )

    progress.finished = true
    this.broadcastProgress(progress)
    return progress
  }

  private async handleForeground(info: ForegroundInfo): Promise<void> {
    const exe = info.exe
    const rule = exe ? this.doc.rules.find((item) => item.exe.toLowerCase() === exe) : undefined
    if (rule) {
      if (this.currentAppId === rule.appId) return
      this.currentAppId = rule.appId
      this.activeApp = { appId: rule.appId, name: rule.name, exe: rule.exe }
      this.broadcast(IPC_EVENTS.profilesActiveApp, this.activeApp)
      if (Object.keys(rule.bindings).length > 0) {
        this.lastAppliedRule = rule.appId
        await this.applyRule(rule.appId, 'app-launch').catch((error) => {
          this.hooks.onBackgroundError?.({
            title: '后台切换失败',
            body: `切换到「${rule.name}」配置时出错`,
            detail: error instanceof Error ? error.message : String(error),
          })
        })
      }
      return
    }
    if (this.currentAppId === null) return
    this.currentAppId = null
    this.activeApp = { appId: null, name: null, exe: null }
    this.broadcast(IPC_EVENTS.profilesActiveApp, this.activeApp)
    if (this.lastAppliedRule) {
      this.lastAppliedRule = null
      if (this.defaultEntries().length > 0) {
        await this.applyDefault('app-exit').catch((error) => {
          this.hooks.onBackgroundError?.({
            title: '后台切换失败',
            body: '恢复默认配置时出错',
            detail: error instanceof Error ? error.message : String(error),
          })
        })
      }
    }
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.doc, null, 2)
    const write = this.persistQueue.then(() => writeFileAtomic(this.file, snapshot))
    this.persistQueue = write.catch(() => undefined)
    return write
  }

  private broadcastProgress(progress: ProfileApplyProgress): void {
    const snapshot: ProfileApplyProgress = {
      ...progress,
      rows: progress.rows.map((row) => ({ ...row })),
    }
    this.broadcast(IPC_EVENTS.profilesProgress, snapshot)
    // The shell notification service consumes finished runs (apply success / background switches).
    this.hooks.onProgress?.({
      ...snapshot,
      rows: snapshot.rows.map((row) => ({ ...row })),
    })
  }

  private broadcast(channel: string, payload: unknown): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, payload)
    }
  }
}
