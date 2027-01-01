/**
 * Shared contract for 我的配置 (profiles).
 *
 * Split of responsibilities:
 * - Each feature module owns its own config library inside its module data folder
 *   (`userDataDir/<slug>/profiles.json`) and implements the `profiles.*` commands:
 *   it knows what a snapshot contains and how to write it to the hardware.
 * - The shell (main process `ProfileService`) only keeps app rules, default
 *   selections, foreground-process monitoring and apply scheduling.
 *
 * A model is identified in the shell's binding table by `deviceKey = moduleId:modelKey`.
 */

/** Which parts of a keyboard config an apply run writes. */
export type ProfileTier = 'basic' | 'full'

export type ProfileKind = 'mouse' | 'keyboard'

/** Config metadata listed by a module. The snapshot payload stays inside the module. */
export interface ProfileConfigMeta {
  id: string
  name: string
  /** Unix ms of the capture / last overwrite. */
  capturedAt: number
  /** Onboard slot (板载档) this config was captured on; applying it switches to this slot. Mouse only. */
  slotId?: number
}

/** One model's config library summary, returned by a module's `profiles.list`. */
export interface ProfileModelSummary {
  moduleId: string
  /** Stable per-model key inside the module (e.g. `k98pro`, `xiaomi-x1`). */
  modelKey: string
  modelName: string
  kind: ProfileKind
  connected: boolean
  configs: ProfileConfigMeta[]
  /** Currently active onboard slot. Mouse only; absent when the device has no slots. */
  slotId?: number
  /** All onboard slot ids present on the device (e.g. `[1, 3]`). Mouse only. */
  slotIds?: number[]
}

/** Module command names (invoked through `module:invoke`). */
export const PROFILE_COMMANDS = {
  list: 'profiles.list',
  capture: 'profiles.capture',
  apply: 'profiles.apply',
  rename: 'profiles.rename',
  remove: 'profiles.remove',
  overwrite: 'profiles.overwrite',
  /** Switch the device's active onboard slot (板载档). Mouse only. */
  slot: 'profiles.slot',
  /** Returns this module's whole config library (opaque snapshots included) for backup. */
  exportLibrary: 'profiles.export',
  /** Replaces this module's config library with a previously exported one. */
  importLibrary: 'profiles.import',
} as const

/** Module event emitted after its config library changed (rename / remove / overwrite). */
export const PROFILE_CHANGED_EVENT = 'profiles.changed'

export interface ProfileChangedEvent {
  modelKey: string
  configs: ProfileConfigMeta[]
}

export interface ProfileApplyArgs {
  configId: string
  tier: ProfileTier
  deviceId?: string | null
}

export interface ProfileApplyResult {
  ok: boolean
  /** Device offline: nothing was written. */
  skipped?: boolean
  reason?: string
  durationMs?: number
}

/** Args / result of `profiles.slot` (switch the active onboard slot). */
export interface ProfileSlotResult {
  slotId: number
  slotIds: number[]
}

/** Key used in the shell's binding table: `${moduleId}:${modelKey}`. */
export function profileDeviceKey(moduleId: string, modelKey: string): string {
  return `${moduleId}:${modelKey}`
}

export function parseProfileDeviceKey(key: string): { moduleId: string; modelKey: string } | null {
  const index = key.indexOf(':')
  if (index <= 0 || index === key.length - 1) return null
  return { moduleId: key.slice(0, index), modelKey: key.slice(index + 1) }
}

export type ProfileAppKind = 'game' | 'app'

export interface ProfileAppRule {
  appId: string
  name: string
  /** Executable file name only (e.g. `League of Legends.exe`), matched case-insensitively. */
  exe: string
  kind: ProfileAppKind
  /** Games only: force the full tier instead of the default basic tier. */
  forcedFull?: boolean
  /** deviceKey -> configId */
  bindings: Record<string, string>
}

/** Shell-side document persisted at `userDataDir/profiles/bindings.json`. */
export interface ProfileBindingsDoc {
  version: 1
  /** deviceKey -> configId, or null when the model takes no part in the default profile. */
  defaults: Record<string, string | null>
  rules: ProfileAppRule[]
}

export const EMPTY_PROFILE_BINDINGS: ProfileBindingsDoc = { version: 1, defaults: {}, rules: [] }

export function normalizeProfileBindings(value: unknown): ProfileBindingsDoc {
  const empty: ProfileBindingsDoc = { version: 1, defaults: {}, rules: [] }
  if (typeof value !== 'object' || value === null) return empty
  const raw = value as Partial<ProfileBindingsDoc>
  const defaults: Record<string, string | null> = {}
  if (typeof raw.defaults === 'object' && raw.defaults !== null) {
    for (const [key, configId] of Object.entries(raw.defaults)) {
      if (!key) continue
      defaults[key] = typeof configId === 'string' && configId ? configId : null
    }
  }
  const rules: ProfileAppRule[] = []
  if (Array.isArray(raw.rules)) {
    for (const item of raw.rules) {
      if (typeof item !== 'object' || item === null) continue
      const rule = item as Partial<ProfileAppRule>
      const exe = typeof rule.exe === 'string' ? rule.exe.trim() : ''
      if (!exe) continue
      const appId =
        typeof rule.appId === 'string' && rule.appId ? rule.appId : exe.toLowerCase()
      const bindings: Record<string, string> = {}
      if (typeof rule.bindings === 'object' && rule.bindings !== null) {
        for (const [key, configId] of Object.entries(rule.bindings)) {
          if (key && typeof configId === 'string' && configId) bindings[key] = configId
        }
      }
      rules.push({
        appId,
        name: typeof rule.name === 'string' && rule.name ? rule.name : exe,
        exe,
        kind: rule.kind === 'game' ? 'game' : 'app',
        forcedFull: rule.forcedFull === true,
        bindings,
      })
    }
  }
  return { version: 1, defaults, rules }
}

/** Tier used when an app rule runs: games default to basic, everything else is full. */
export function tierForRule(rule: Pick<ProfileAppRule, 'kind' | 'forcedFull'>): ProfileTier {
  return rule.kind === 'game' && !rule.forcedFull ? 'basic' : 'full'
}

/** Per-device outcome of one apply run (pushed to the renderer for the progress tray). */
export interface ProfileApplyRow {
  deviceKey: string
  deviceName: string
  configName: string | null
  status: 'pending' | 'applying' | 'done' | 'skipped' | 'error'
  message?: string
}

export type ProfileApplyReason = 'manual' | 'app-launch' | 'app-exit' | 'reconnect'

export interface ProfileApplyProgress {
  runId: string
  reason: ProfileApplyReason
  title: string
  rows: ProfileApplyRow[]
  finished: boolean
}

/** Foreground process state pushed to the renderer. */
export interface ProfileActiveApp {
  appId: string | null
  name: string | null
  exe: string | null
}

/** Foreground window process (exe basename only); updated by the foreground monitor. */
export interface ProfileForegroundInfo {
  exe: string | null
  pid: number | null
}

/** Renderer-facing state snapshot. */
export interface ProfileShellState {
  bindings: ProfileBindingsDoc
  models: ProfileModelSummary[]
  activeApp: ProfileActiveApp
  foreground: ProfileForegroundInfo
}

/** Result of the 「选择 exe 文件」 dialog. */
export interface ProfilePickExeResult {
  canceled: boolean
  exe: string | null
  /** Display name guessed from the file name (without `.exe`). */
  name: string | null
}

/** One running desktop application window (exe basename + window title). */
export interface ProfileRunningApp {
  exe: string
  title: string
  pid: number
}

/** Backup file written by 导出：shell bindings + each module's opaque config library. */
export interface ProfileBundle {
  app: '2InHub'
  kind: 'profiles-export'
  version: 1
  exportedAt: string
  bindings: ProfileBindingsDoc
  /** moduleId -> that module's `profiles.export` result. */
  modules: Record<string, unknown>
}

export interface ProfileExportResult {
  canceled: boolean
  filePath: string | null
  moduleCount: number
  configCount: number
}

export interface ProfileImportResult {
  canceled: boolean
  filePath: string | null
  importedModules: string[]
  skippedModules: string[]
  failedModules: Array<{ moduleId: string; message: string }>
  /** True when the file also carried a binding table that was applied. */
  bindingsImported: boolean
}
