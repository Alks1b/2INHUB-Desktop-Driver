import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'

import { writeFileAtomic } from './atomic-write'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve, sep } from 'node:path'

import { app, BrowserWindow, protocol } from 'electron'

import { IPC_EVENTS } from '@shared/ipc'
import type {
  ModuleBackendContext,
  ModuleBackendDeviceProvider,
  ModuleBackendExports,
  ModuleDescriptor,
  ModuleDetailItem,
  ModuleEventMessage,
  ModuleHidFilter,
  ModuleScanIssue,
  ModuleSkin,
} from '@shared/module'

import { BACKGROUND_STATE_COMMAND } from '@shared/module'
import { extractZipToDirectory } from './module-archive'
import {
  collectProductKeys,
  moduleHasPresentHid,
  scanPresentHidInterfaces,
  type PresentHidInterface,
} from './hid-presence'
import {
  COORDINATION_DIR_NAME,
  COORDINATION_POLICY_FILE,
  normalizeHidKey,
  parseDeviceIdentification,
  parseCoordinationPolicy,
  unresolvedHidOverlap,
  type CoordinationPolicy,
  type CoordinationPolicyModule,
  type IdentityParticipant,
} from '../../../module-src/kit/shared/device-identity'

export const MODULE_SCHEME = 'twoinhub-module'

/** Legacy module ids mapped to their brand-scoped replacements. */
const LEGACY_MODULE_ID_ALIASES: Record<string, string> = {
  'twoinhub.keyboard.k98pro': 'twoinhub.keyboard.lingbao.k98pro',
  'twoinhub.keyboard.s99': 'twoinhub.keyboard.vgn.s99',
  'twoinhub.keyboard.ks99': 'twoinhub.keyboard.redragon.ks99',
}

interface RawFrontend {
  entry?: unknown
  style?: unknown
}

interface RawPresentation {
  defaultSkinIndex?: unknown
  skins?: unknown
  /** Family modules: { [device.model]: { skins, defaultSkinIndex } }. */
  skinsByModel?: unknown
}

interface RawHidFilter {
  vendorId?: unknown
  productId?: unknown
  usagePage?: unknown
  usage?: unknown
  role?: unknown
  required?: unknown
}

interface RawManifest {
  id?: unknown
  displayName?: unknown
  description?: unknown
  version?: unknown
  sdk?: unknown
  kind?: unknown
  enabled?: unknown
  capabilities?: unknown
  capabilityDetails?: unknown
  details?: unknown
  openSource?: unknown
  /** Legacy free-text manifest field; parsed as openSource for compatibility. */
  mitOpenSource?: unknown
  permissions?: unknown
  hidFilters?: unknown
  entryAssembly?: unknown
  entryType?: unknown
  frontend?: RawFrontend
  backend?: { entry?: unknown }
  presentation?: RawPresentation
  /** Optional data-only self-identification (validated by each module runtime). */
  identification?: unknown
}

interface ModuleEntry {
  dir: string
  descriptor: ModuleDescriptor
  backendFile: string | null
  manifestEnabled: boolean
  /** Raw manifest identification; only syntax is checked here, never inferred from model data. */
  identification: unknown
  /** Whether the manifest actually contains an identification property (legacy is undefined). */
  hasIdentification: boolean
}

export interface ModuleInstallOutcome {
  needsConfirm: boolean
  moduleId?: string
  displayName?: string
  existingVersion?: string
  newVersion?: string
  updated?: boolean
  module?: ModuleDescriptor
  modules: ModuleDescriptor[]
}

export interface ModuleBackendLoadOptions {
  userDataDir: string
  appPath: string
  resourcesDir: string
  modulesDir: string
  repoRoot: string
  isPackaged: boolean
  /**
   * When true, module backends are activated on demand: only modules whose manifest
   * `hidFilters` match a currently present HID interface (or that declare no HID
   * filters) start at boot; modules without matching hardware stay dormant and are
   * activated when their hardware appears. Mock transport mode stays eager.
   */
  hidGatedActivation?: boolean
  /** Fired after module backends are activated/deactivated (e.g. re-apply EcoQoS while hidden). */
  onBackendChange?: () => void
  /** Fired when a module backend fails to activate outside the startup burst. */
  onBackgroundError?: (notice: { title: string; body: string; detail?: string }) => void
}

type CommandHandler = (...args: unknown[]) => unknown

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

export function registerModuleSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MODULE_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ])
}

export function resolveModulesDir(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'modules')
  return join(resolve(app.getAppPath(), '..'), 'modules')
}

function pickLocalizedText(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>
    for (const key of ['zh', 'zh-CN', 'en']) {
      const candidate = record[key]
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
    }
  }
  return fallback
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function parseOpenSource(value: unknown): import('@shared/module').ModuleOpenSourceItem[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : []
  const items: import('@shared/module').ModuleOpenSourceItem[] = []
  for (const raw of list) {
    if (typeof raw === 'string') {
      const name = raw.trim()
      if (name) items.push({ name, license: '' })
      continue
    }
    if (typeof raw !== 'object' || raw === null) continue
    const entry = raw as Record<string, unknown>
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    if (!name) continue
    const item: import('@shared/module').ModuleOpenSourceItem = {
      name,
      license: typeof entry.license === 'string' ? entry.license.trim() : '',
    }
    if (typeof entry.copyright === 'string' && entry.copyright.trim()) {
      item.copyright = entry.copyright.trim()
    }
    if (typeof entry.note === 'string' && entry.note.trim()) item.note = entry.note.trim()
    if (typeof entry.url === 'string' && entry.url.trim()) item.url = entry.url.trim()
    items.push(item)
  }
  return items
}

function parseDetailItems(value: unknown): ModuleDetailItem[] {
  if (!Array.isArray(value)) return []
  const result: ModuleDetailItem[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const entry = item as Record<string, unknown>
    const label = typeof entry.label === 'string' ? entry.label.trim() : ''
    const detail = typeof entry.value === 'string' ? entry.value.trim() : ''
    const tags = Array.isArray(entry.tags)
      ? entry.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
      : undefined
    if (label && detail) result.push({ label, value: detail, ...(tags && tags.length ? { tags } : {}) })
  }
  return result
}

function parseHidFilters(value: unknown): ModuleHidFilter[] {
  if (!Array.isArray(value)) return []
  const filters: ModuleHidFilter[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const raw = item as RawHidFilter
    const vendorId = typeof raw.vendorId === 'string' ? raw.vendorId : ''
    const productId = typeof raw.productId === 'string' ? raw.productId : ''
    if (!vendorId || !productId) continue
    filters.push({
      vendorId,
      productId,
      usagePage: typeof raw.usagePage === 'string' ? raw.usagePage : undefined,
      usage: typeof raw.usage === 'string' ? raw.usage : undefined,
      role: typeof raw.role === 'string' ? raw.role : undefined,
      required: raw.required === true,
    })
  }
  return filters
}

function safeRelativeFile(value: unknown, moduleDir: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const relative = value.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!relative || relative.split('/').some((part) => part === '..')) return null
  const full = resolve(moduleDir, relative)
  const root = resolve(moduleDir)
  if (full !== root && !full.startsWith(root + sep)) return null
  if (!existsSync(full)) return null
  return relative
}

function encodeAssetPath(relativePath: string): string {
  return relativePath
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .map((part) => encodeURIComponent(part))
    .join('/')
}

function parseSkins(raw: unknown, moduleId: string): ModuleSkin[] {
  if (!Array.isArray(raw)) return []
  const result: ModuleSkin[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const entry = item as Record<string, unknown>
    const name = typeof entry.name === 'string' ? entry.name : ''
    const color = typeof entry.color === 'string' ? entry.color : '#5b8def'
    const blurb = typeof entry.blurb === 'string' ? entry.blurb : ''
    const img = typeof entry.img === 'string' ? entry.img : ''
    const deviceName =
      typeof entry.deviceName === 'string' && entry.deviceName.trim() ? entry.deviceName.trim() : undefined
    if (!name) continue
    const imgUrl = img ? `${MODULE_SCHEME}://${encodeURIComponent(moduleId)}/${encodeAssetPath(img)}` : ''
    result.push({ name, color, img: imgUrl, blurb, ...(deviceName ? { deviceName } : {}) })
  }
  return result
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Driver-side module host: scans `modules/*\/module.json`, exposes descriptor metadata and
 * serves module frontend assets through `twoinhub-module://<moduleId>/<relative path>`.
 * User-level enable/disable preferences are stored in `user-data/modules-config.json`
 * so packaged modules stay read-only/updatable.
 */
export class ModuleService {
  private readonly deviceChangeListeners = new Set<
    (devices: import('@shared/device').DeviceInfo[]) => void
  >()
  private readonly eventListeners = new Set<
    (moduleId: string, event: string, payload: unknown) => void
  >()
  private readonly entries = new Map<string, ModuleEntry>()
  private readonly commands = new Map<string, Map<string, CommandHandler>>()
  private readonly backends = new Map<string, ModuleBackendExports>()
  private readonly userModulesDir: string
  private readonly disabledIds = new Set<string>()
  private readonly configFile: string
  /** Generic, kind-neutral coordination state published for enabled modules. */
  private readonly coordinationDir: string
  private coordinationGeneration = 0
  private policyGate: Promise<void> = Promise.resolve()
  private scanIssues: ModuleScanIssue[] = []
  private manifestSignature = ''
  private manifestRefresh: Promise<boolean> | null = null
  private readonly deviceProviders = new Map<string, ModuleBackendDeviceProvider>()
  private loadOptions: ModuleBackendLoadOptions | null = null
  private readonly activating = new Map<string, Promise<void>>()
  private readonly pendingActivations = new Set<Promise<void>>()
  /** Bumped whenever a backend is deactivated/disposed; stale activations discard themselves. */
  private lifecycleGeneration = 0
  private readonly hidLastMatchedAt = new Map<string, number>()
  private readonly lastModuleActivity = new Map<string, number>()
  private hidWatcher: ReturnType<typeof setInterval> | null = null
  private hidPollInFlight = false
  /** Module whose workspace UI is currently mounted (kept from idle HID unload). */
  private activeWorkspaceModule: string | null = null
  /** Idle grace period before a backend whose HID disappeared is disposed. */
  private static readonly HID_IDLE_UNLOAD_MS = 60_000
  /** How often the shell re-checks HID presence for dormant modules. */
  private static readonly HID_POLL_INTERVAL_MS = 5_000
  private readonly lastActivationNoticeAt = new Map<string, number>()
  private overrideWriteQueue: Promise<void> = Promise.resolve()
  /** True while initial loadBackends activates the startup set; failures there are not toasted. */
  private startupBurst = false

  constructor(
    private readonly modulesDir: string,
    userDataDir: string,
  ) {
    this.userModulesDir = join(userDataDir, 'modules')
    this.configFile = join(userDataDir, 'modules-config.json')
    this.coordinationDir = join(userDataDir, COORDINATION_DIR_NAME)
  }

  async init(): Promise<void> {
    await mkdir(this.userModulesDir, { recursive: true }).catch(() => undefined)
    await this.loadOverrides()
    await this.scan()
    await this.publishCoordinationPolicy()
    this.registerProtocol()
  }

  private async loadOverrides(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.configFile, 'utf8')) as { disabled?: unknown }
      let migrated = false
      if (Array.isArray(raw.disabled)) {
        for (const rawId of raw.disabled) {
          if (typeof rawId !== 'string' || !rawId.trim()) continue
          const id = rawId.trim()
          const mapped = LEGACY_MODULE_ID_ALIASES[id] ?? id
          if (mapped !== id) migrated = true
          this.disabledIds.add(mapped)
        }
      }
      if (migrated) await this.persistOverrides()
    } catch {
      // Missing/corrupt config falls back to manifest defaults.
    }
  }

  private persistOverrides(): Promise<void> {
    const payload = JSON.stringify({ disabled: [...this.disabledIds].sort() }, null, 2)
    const write = this.overrideWriteQueue.then(async () => {
      await mkdir(dirname(this.configFile), { recursive: true })
      await writeFileAtomic(this.configFile, payload)
    })
    this.overrideWriteQueue = write.catch(() => undefined)
    return write
  }

  private async scan(): Promise<void> {
    this.entries.clear()
    this.scanIssues = []
    await this.scanDirectory(this.modulesDir, 'bundled')
    // User-imported modules live under user-data/modules and override bundled modules
    // sharing the same id (e.g. after importing an updated archive).
    await this.scanDirectory(this.userModulesDir, 'user')
    // Active backends survive a rescan (e.g. targeted single-module update); reflect
    // them as loaded so the descriptor list stays consistent.
    for (const [moduleId, entry] of this.entries) {
      if (this.backends.has(moduleId)) {
        entry.descriptor.backendLoaded = true
        entry.descriptor.loadError = null
      }
    }
    this.manifestSignature = await this.computeManifestSignature()
  }

  private async computeManifestSignature(): Promise<string> {
    const parts: string[] = []
    for (const [rootDir, source] of [
      [this.modulesDir, 'bundled'],
      [this.userModulesDir, 'user'],
    ] as const) {
      let names: string[]
      try {
        names = await readdir(rootDir)
      } catch {
        continue
      }
      for (const name of names.sort()) {
        if (name.startsWith('.')) continue
        try {
          const info = await stat(join(rootDir, name, 'module.json'))
          if (!info.isFile()) continue
          parts.push(`${source}:${name}:${info.mtimeMs}:${info.size}`)
        } catch {
          // ignore directories without a readable manifest
        }
      }
    }
    return parts.join('|')
  }

  /** Reload when a module manifest changed on disk since the last scan (e.g. after a dev rebuild). */
  async refreshManifestsIfChanged(): Promise<boolean> {
    if (this.manifestRefresh) return this.manifestRefresh
    const task = (async () => {
      const signature = await this.computeManifestSignature()
      if (signature === this.manifestSignature) return false
      await this.reload()
      return true
    })()
    this.manifestRefresh = task
    try {
      return await task
    } finally {
      if (this.manifestRefresh === task) this.manifestRefresh = null
    }
  }

  private async scanDirectory(
    rootDir: string,
    source: ModuleDescriptor['source'],
  ): Promise<void> {
    let dirs: string[]
    try {
      dirs = await readdir(rootDir)
    } catch {
      return
    }

    for (const name of dirs) {
      if (name.startsWith('.')) continue
      const dir = join(rootDir, name)
      try {
        const info = await stat(dir)
        if (!info.isDirectory()) continue
        const manifestPath = join(dir, 'module.json')
        if (!existsSync(manifestPath)) continue
        const raw = JSON.parse(await readFile(manifestPath, 'utf8')) as RawManifest
        const id = typeof raw.id === 'string' ? raw.id.trim() : ''
        if (!id || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) {
          throw new Error('module.json 缺少有效的 id')
        }

        const entryFile = safeRelativeFile(raw.frontend?.entry, dir)
        if (typeof raw.frontend?.entry === 'string' && raw.frontend.entry.trim() && !entryFile) {
          throw new Error('前端入口文件不存在或路径不安全')
        }
        const styleFile = safeRelativeFile(raw.frontend?.style, dir)
        if (typeof raw.frontend?.style === 'string' && raw.frontend.style.trim() && !styleFile) {
          throw new Error('前端样式文件不存在或路径不安全')
        }
        const frontend = entryFile
          ? {
              entryUrl: `${MODULE_SCHEME}://${encodeURIComponent(id)}/${encodeAssetPath(entryFile)}`,
              styleUrl: styleFile
                ? `${MODULE_SCHEME}://${encodeURIComponent(id)}/${encodeAssetPath(styleFile)}`
                : null,
            }
          : null

        const backendFile = safeRelativeFile(raw.backend?.entry, dir)
        if (typeof raw.backend?.entry === 'string' && raw.backend.entry.trim() && !backendFile) {
          throw new Error('后端入口文件不存在或路径不安全')
        }
        const existingEntry = this.entries.get(id)
        const overridesBundled =
          source === 'user' && existingEntry?.descriptor.source === 'bundled'
        const presentation = raw.presentation
        const skins = parseSkins(presentation?.skins, id)
        const rawDefault = presentation?.defaultSkinIndex
        const defaultSkinIndex =
          typeof rawDefault === 'number' && Number.isInteger(rawDefault) ? rawDefault : 1
        const skinsByModel: Record<string, ModuleSkin[]> = {}
        const defaultSkinIndexByModel: Record<string, number> = {}
        const rawByModel = presentation?.skinsByModel
        if (rawByModel && typeof rawByModel === 'object' && !Array.isArray(rawByModel)) {
          for (const [modelKey, value] of Object.entries(rawByModel as Record<string, unknown>)) {
            if (!value || typeof value !== 'object' || Array.isArray(value)) continue
            const entry = value as Record<string, unknown>
            const modelSkins = parseSkins(entry.skins, id)
            if (modelSkins.length === 0) continue
            skinsByModel[modelKey] = modelSkins
            const rawModelDefault = entry.defaultSkinIndex
            defaultSkinIndexByModel[modelKey] =
              typeof rawModelDefault === 'number' && Number.isInteger(rawModelDefault) ? rawModelDefault : 0
          }
        }
        const manifestEnabled = raw.enabled !== false
        const hasIdentification = Object.prototype.hasOwnProperty.call(raw, 'identification')
        if (hasIdentification && raw.identification !== undefined) {
          const parsed = parseDeviceIdentification(raw.identification, this.rawHidKeys(raw.hidFilters))
          if (!parsed.valid) {
            console.warn(`[modules] invalid device identification (ignored, not a claim): ${id}: ${parsed.errors.join('; ')}`)
          }
        }

        const descriptor: ModuleDescriptor = {
          id,
          displayName: pickLocalizedText(raw.displayName, id),
          description: pickLocalizedText(raw.description, ''),
          version: typeof raw.version === 'string' ? raw.version : '0.1.0',
          kind: typeof raw.kind === 'string' ? raw.kind : 'device',
          capabilities: stringList(raw.capabilities),
          enabled: manifestEnabled && !this.disabledIds.has(id),
          frontend,
          skins,
          defaultSkinIndex,
          ...(Object.keys(skinsByModel).length > 0 ? { skinsByModel, defaultSkinIndexByModel } : {}),
          source,
          sdk: typeof raw.sdk === 'string' ? raw.sdk : '1.0',
          permissions: stringList(raw.permissions),
          capabilityDetails: parseDetailItems(raw.capabilityDetails),
          details: parseDetailItems(raw.details),
          openSource: parseOpenSource(raw.openSource ?? raw.mitOpenSource),
          hidFilters: parseHidFilters(raw.hidFilters),
          entryAssembly: typeof raw.entryAssembly === 'string' ? raw.entryAssembly : null,
          entryType: typeof raw.entryType === 'string' ? raw.entryType : null,
          directory: dir,
          hasBackend: Boolean(backendFile),
          backendLoaded: false,
          loadError: null,
          overridesBundled,
          conflicts: [],
        }
        this.entries.set(id, { dir, descriptor, backendFile, manifestEnabled, identification: raw.identification, hasIdentification })
      } catch (error) {
        const message = errorMessage(error)
        this.scanIssues.push({ name, directory: dir, message })
        console.warn(`[modules] failed to load module at ${dir}:`, error)
      }
    }
  }

  private registerProtocol(): void {
    protocol.handle(MODULE_SCHEME, async (request) => {
      try {
        const url = new URL(request.url)
        // WHATWG URL lowercases standard-scheme hostnames; match module ids case-insensitively
        // so valid manifests with uppercase letters still load their assets.
        const requestedId = decodeURIComponent(url.hostname)
        let moduleId = requestedId
        if (!this.entries.has(moduleId)) {
          const lower = requestedId.toLowerCase()
          const match = [...this.entries.keys()].find((key) => key.toLowerCase() === lower)
          if (match) moduleId = match
        }
        const entry = this.entries.get(moduleId)
        if (!entry) return new Response('module not found', { status: 404 })

        const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '')
        const full = resolve(entry.dir, relative)
        const root = resolve(entry.dir)
        if (full !== root && !full.startsWith(root + sep)) {
          return new Response('forbidden', { status: 403 })
        }
        const buffer = await readFile(full)
        const contentType = CONTENT_TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream'
        return new Response(new Uint8Array(buffer), {
          status: 200,
          headers: {
            'content-type': contentType,
            'cache-control': 'no-store',
          },
        })
      } catch {
        return new Response('not found', { status: 404 })
      }
    })
  }

  list(): ModuleDescriptor[] {
    const descriptors = [...this.entries.values()].map(({ descriptor }) => ({
      ...descriptor,
      capabilities: [...descriptor.capabilities],
      permissions: [...descriptor.permissions],
      hidFilters: descriptor.hidFilters.map((filter) => ({ ...filter })),
      frontend: descriptor.frontend ? { ...descriptor.frontend } : null,
      skins: descriptor.skins.map((skin) => ({ ...skin })),
      ...(descriptor.skinsByModel
        ? {
            skinsByModel: Object.fromEntries(
              Object.entries(descriptor.skinsByModel).map(([key, list]) => [key, list.map((skin) => ({ ...skin }))]),
            ),
          }
        : {}),
      ...(descriptor.defaultSkinIndexByModel
        ? { defaultSkinIndexByModel: { ...descriptor.defaultSkinIndexByModel } }
        : {}),
      conflicts: [],
    }))
    this.attachConflicts(descriptors)
    return descriptors
  }

  /** Canonical product keys declared by raw hidFilters (same parsing as descriptors). */
  private rawHidKeys(value: unknown): string[] {
    const keys = new Set<string>()
    for (const filter of parseHidFilters(value)) {
      const key = normalizeHidKey(filter.vendorId, filter.productId)
      if (key) keys.add(key)
    }
    return [...keys].sort()
  }

  /** Snapshot of enabled modules only, in declaration order, independent of device kind. */
  private coordinationModules(): CoordinationPolicyModule[] {
    return [...this.entries.values()]
      .filter(({ descriptor }) => descriptor.enabled)
      .map(({ descriptor, identification, hasIdentification }) => ({
        id: descriptor.id,
        hidKeys: this.rawHidKeys(descriptor.hidFilters),
        ...(hasIdentification && identification !== undefined ? { identification } : {}),
      }))
  }

  /**
   * Atomically publish the enabled set. Generation increments for each attempted
   * publication (including failures). On failure, best-effort invalidate the old
   * snapshot so runtimes fail closed instead of continuing to trust a previous
   * enablement; if the filesystem refuses both operations, the limitation is
   * logged and a later successful publication restores a valid document.
   */
  private publishCoordinationPolicy(): Promise<void> {
    // Serialize snapshot publication: fast enable/disable sequences must never
    // let an older generation finish renaming after a newer one.
    const next = this.policyGate.then(() => this.writeCoordinationPolicy())
    this.policyGate = next.catch(() => undefined)
    return next
  }

  private async writeCoordinationPolicy(): Promise<void> {
    const generation = ++this.coordinationGeneration
    const policy: CoordinationPolicy = { version: 1, generation, modules: this.coordinationModules() }
    const target = join(this.coordinationDir, COORDINATION_POLICY_FILE)
    const temp = join(this.coordinationDir, `.policy-${process.pid}-${generation}.tmp`)
    try {
      await mkdir(this.coordinationDir, { recursive: true })
      await writeFile(temp, JSON.stringify(policy, null, 2), 'utf8')
      await rename(temp, target)
    } catch (error) {
      console.warn(`[modules] failed to publish device coordination policy generation ${generation}:`, error)
      await rm(temp, { force: true, recursive: true }).catch(() => undefined)
      // A later runtime read might otherwise see the previous valid policy with
      // the disabled/stale module still enabled. Empty bytes are invalid JSON;
      // unlink is a fallback when the file itself cannot be overwritten.
      try {
        await writeFile(target, '', 'utf8')
      } catch {
        try { await rm(target, { force: true }) } catch (invalidateError) {
          console.warn(`[modules] failed to invalidate the previous device coordination policy: ${errorMessage(invalidateError)}`)
        }
      }
    }
  }

  /** Read-only view for diagnostics/tests; null when unavailable or invalid. */
  async readCoordinationPolicy(): Promise<CoordinationPolicy | null> {
    try {
      return parseCoordinationPolicy(JSON.parse(await readFile(join(this.coordinationDir, COORDINATION_POLICY_FILE), 'utf8')))
    } catch { return null }
  }

  getScanIssues(): ModuleScanIssue[] {
    return this.scanIssues.map((issue) => ({ ...issue }))
  }

  private attachConflicts(descriptors: ModuleDescriptor[]): void {
    const enabled = descriptors.filter((descriptor) => descriptor.enabled)
    const participants: IdentityParticipant[] = []
    for (const descriptor of enabled) {
      const entry = this.entries.get(descriptor.id)
      const ownHidKeys = this.rawHidKeys(descriptor.hidFilters)
      if (!entry || ownHidKeys.length === 0) continue
      participants.push({
        id: descriptor.id,
        hidKeys: ownHidKeys,
        identification: parseDeviceIdentification(entry.identification, ownHidKeys),
      })
    }
    // Only a valid, same-scheme, different-token declaration on BOTH sides removes
    // a shared HID key. Invalid/equal/missing/cross-scheme claims keep the old
    // conflict; this rule is independent of device kind or module id.
    for (let i = 0; i < participants.length; i += 1) {
      const first = participants[i]
      for (let j = i + 1; j < participants.length; j += 1) {
        const second = participants[j]
        const shared = unresolvedHidOverlap(first, second)
        if (shared.length === 0) continue
        const devices = shared.slice(0, 2).join('、')
        const suffix = shared.length > 2 ? ` 等 ${shared.length} 个设备` : ''
        descriptors.find((descriptor) => descriptor.id === first.id)?.conflicts.push({
          type: 'hid',
          message: `与「${second.id}」的 HID 设备筛选重叠（${devices}${suffix}）`,
          relatedModuleIds: [second.id],
        })
        descriptors.find((descriptor) => descriptor.id === second.id)?.conflicts.push({
          type: 'hid',
          message: `与「${first.id}」的 HID 设备筛选重叠（${devices}${suffix}）`,
          relatedModuleIds: [first.id],
        })
      }
    }
  }

  getModuleDirectory(moduleId: string): string | null {
    return this.entries.get(moduleId)?.dir ?? null
  }

  private async activateEntry(
    moduleId: string,
    entry: ModuleEntry,
    options: ModuleBackendLoadOptions,
    generation: number,
  ): Promise<void> {
    entry.descriptor.backendLoaded = false
    entry.descriptor.loadError = null
    this.deviceProviders.delete(moduleId)
    if (!entry.descriptor.enabled || !entry.backendFile) return

    const backendRequire = createRequire(join(options.appPath, 'package.json'))
    const fullPath = resolve(entry.dir, entry.backendFile)
    const moduleRoot = resolve(entry.dir)
    try {
      // A user-imported update replaces files in the same path; Node's require cache
      // would otherwise keep running the previous backend until the app restarts.
      const requireWithCache = backendRequire as NodeRequire & { cache?: Record<string, unknown> }
      if (requireWithCache.cache) {
        for (const cacheKey of Object.keys(requireWithCache.cache)) {
          const resolvedKey = resolve(cacheKey)
          if (resolvedKey === moduleRoot || resolvedKey.startsWith(moduleRoot + sep)) {
            delete requireWithCache.cache[cacheKey]
          }
        }
      }
      const loaded = backendRequire(fullPath) as
        | { activate?: unknown }
        | { default?: { activate?: unknown } }
      const activate =
        typeof (loaded as { activate?: unknown }).activate === 'function'
          ? (loaded as { activate: (context: ModuleBackendContext) => unknown }).activate
          : typeof (loaded as { default?: { activate?: unknown } }).default?.activate === 'function'
            ? (loaded as { default: { activate: (context: ModuleBackendContext) => unknown } }).default.activate
            : null
      if (!activate) throw new Error('backend entry does not export activate(context)')

      const context: ModuleBackendContext = {
        moduleId,
        moduleDir: entry.dir,
        userDataDir: options.userDataDir,
        appPath: options.appPath,
        resourcesDir: options.resourcesDir,
        modulesDir: options.modulesDir,
        repoRoot: options.repoRoot,
        isPackaged: options.isPackaged,
        emit: (event, payload) => {
          if (this.lifecycleGeneration === generation) this.emit(moduleId, event, payload)
        },
        emitDeviceChanged: () => {
          if (this.lifecycleGeneration === generation) void this.notifyDevicesChanged()
        },
      }
      const exports = (await activate(context)) as ModuleBackendExports | undefined
      const stale =
        this.lifecycleGeneration !== generation ||
        this.entries.get(moduleId) !== entry ||
        !entry.descriptor.enabled
      if (stale) {
        // The module was disabled, reloaded, updated or disposed while activate()
        // was still in flight. Release its resources instead of re-registering it.
        try {
          await exports?.dispose?.()
        } catch (error) {
          console.warn(`[modules] stale backend dispose failed (${moduleId}):`, error)
        }
        console.log(`[modules] discarded stale backend activation: ${moduleId}`)
        return
      }
      if (exports?.commands) this.registerCommands(moduleId, exports.commands)
      if (exports?.device) this.deviceProviders.set(moduleId, exports.device)
      this.backends.set(moduleId, exports ?? {})
      entry.descriptor.backendLoaded = true
      console.log(`[modules] backend activated: ${moduleId}`)
      this.loadOptions?.onBackendChange?.()
    } catch (error) {
      const message = errorMessage(error)
      entry.descriptor.loadError = message
      console.warn(`[modules] backend failed to activate (${moduleId}):`, error)
      const lastNoticeAt = this.lastActivationNoticeAt.get(moduleId) ?? 0
      if (!this.startupBurst && Date.now() - lastNoticeAt > 30_000) {
        this.lastActivationNoticeAt.set(moduleId, Date.now())
        this.loadOptions?.onBackgroundError?.({
          title: '后台模块启动失败',
          body: `${entry.descriptor.displayName} 未能启动`,
          detail: message,
        })
      }
    }
  }

  private async deactivateEntry(moduleId: string): Promise<void> {
    this.lifecycleGeneration += 1
    // Drop any in-flight activation handle so a later enable can start fresh; the
    // stale activation sees the bumped generation and disposes itself on completion.
    this.activating.delete(moduleId)
    const backend = this.backends.get(moduleId)
    if (backend) {
      try {
        await backend.dispose?.()
      } catch (error) {
        console.warn(`[modules] backend dispose failed (${moduleId}):`, error)
      }
    }
    this.backends.delete(moduleId)
    this.commands.delete(moduleId)
    this.deviceProviders.delete(moduleId)
    const entry = this.entries.get(moduleId)
    if (entry) {
      entry.descriptor.backendLoaded = false
      entry.descriptor.loadError = null
    }
    this.hidLastMatchedAt.delete(moduleId)
    this.lastModuleActivity.delete(moduleId)
    this.loadOptions?.onBackendChange?.()
  }

  private async disposeBackends(): Promise<void> {
    this.lifecycleGeneration += 1
    const pending = [...this.pendingActivations]
    for (const moduleId of [...this.backends.keys()]) {
      await this.deactivateEntry(moduleId)
    }
    this.backends.clear()
    this.commands.clear()
    this.deviceProviders.clear()
    if (pending.length > 0) {
      // Give in-flight activations a chance to observe the bumped generation and
      // dispose; never hang quit/reload indefinitely on a stuck backend.
      await Promise.race([
        Promise.allSettled(pending),
        new Promise<void>((resolve) => setTimeout(resolve, 2000)),
      ])
    }
  }

  /**
   * Loads enabled modules' Electron backend entries (`backend.entry` in module.json).
   * The backend runs inside the main process (CommonJS) and returns command handlers
   * plus optional device provider consumed by the driver shell.
   *
   * With `hidGatedActivation`, the shell first enumerates present HID interfaces and
   * only activates modules that declare a matching `hidFilters` entry (or declare no
   * HID filters at all, e.g. diagnostics), avoiding one resident utilityProcess per
   * installed keyboard module when that hardware is not attached.
   */
  async loadBackends(options: ModuleBackendLoadOptions): Promise<void> {
    this.loadOptions = options
    const gated = Boolean(options.hidGatedActivation) && !this.isMockTransport()
    this.startupBurst = true
    try {
      await this.loadBackendsInner(options, gated)
    } finally {
      this.startupBurst = false
    }
  }

  private async loadBackendsInner(options: ModuleBackendLoadOptions, gated: boolean): Promise<void> {
    if (gated) {
      const presence = this.evaluateHidPresence()
      // Activate every present module concurrently: each backend boots its own HID host,
      // so running them in parallel removes the serial startup wait (keyboard → … → mouse).
      const jobs: Promise<void>[] = []
      for (const [moduleId, entry] of this.entries) {
        if (presence.available && !presence.matched.has(moduleId)) continue
        if (presence.matched.has(moduleId)) this.hidLastMatchedAt.set(moduleId, Date.now())
        jobs.push(this.activateEntryGuarded(moduleId, entry, options))
      }
      await Promise.all(jobs)
      this.startHidWatcher()
      return
    }
    this.stopHidWatcher()
    const jobs: Promise<void>[] = []
    for (const [moduleId, entry] of this.entries) {
      jobs.push(this.activateEntryGuarded(moduleId, entry, options))
    }
    await Promise.all(jobs)
  }

  private isMockTransport(): boolean {
    const raw =
      (process.env['TWOINHUB_TRANSPORT'] ?? '').trim() ||
      (process.env['BECODING_TRANSPORT'] ?? '').trim()
    return raw.toLowerCase() === 'mock'
  }

  private isHidGated(): boolean {
    return Boolean(this.loadOptions?.hidGatedActivation) && !this.isMockTransport()
  }

  private startHidWatcher(): void {
    if (this.hidWatcher) return
    this.hidWatcher = setInterval(() => {
      void this.pollHidPresence()
    }, ModuleService.HID_POLL_INTERVAL_MS)
    this.hidWatcher.unref?.()
  }

  private stopHidWatcher(): void {
    if (!this.hidWatcher) return
    clearInterval(this.hidWatcher)
    this.hidWatcher = null
  }

  /** Present HID interfaces and the set of enabled modules that match them (or declare none). */
  private evaluateHidPresence(): {
    available: boolean
    matched: Set<string>
    interfaces: PresentHidInterface[]
  } {
    const filterSets: Array<readonly ModuleHidFilter[]> = []
    for (const { descriptor } of this.entries.values()) {
      if (descriptor.enabled) filterSets.push(descriptor.hidFilters)
    }
    const wanted = collectProductKeys(filterSets)
    const interfaces = scanPresentHidInterfaces(wanted, this.loadOptions?.appPath)
    if (interfaces === null) {
      // No probe capability on this host: fail open and allow all enabled modules.
      return { available: false, matched: new Set(this.entries.keys()), interfaces: [] }
    }
    const matched = new Set<string>()
    for (const [moduleId, entry] of this.entries) {
      if (!entry.descriptor.enabled) continue
      const filters = entry.descriptor.hidFilters
      if (filters.length === 0 || moduleHasPresentHid(filters, interfaces)) {
        matched.add(moduleId)
      }
    }
    return { available: true, matched, interfaces }
  }

  /** Periodic HID check for gated activation: activate newly matched backends, release idle ones. */
  private async pollHidPresence(): Promise<void> {
    if (!this.isHidGated() || this.hidPollInFlight) return
    const options = this.loadOptions
    if (!options) return
    // Keep polling even while the window is hidden to the tray: plugging a device in
    // must still activate its backend and surface the "设备已连接" notification.
    this.hidPollInFlight = true
    try {
      const presence = this.evaluateHidPresence()
      if (!presence.available) return
      const now = Date.now()
      let changed = false
      const jobs: Promise<void>[] = []
      for (const [moduleId, entry] of this.entries) {
        if (!entry.descriptor.enabled || !entry.backendFile) continue
        if (presence.matched.has(moduleId)) {
          this.hidLastMatchedAt.set(moduleId, now)
          if (this.backends.has(moduleId) || this.activating.has(moduleId)) continue
          jobs.push(this.activateEntryGuarded(moduleId, entry, options))
          changed = true
          continue
        }
        if (!this.backends.has(moduleId)) continue
        // Never release the backend whose workspace UI is currently mounted.
        if (moduleId === this.activeWorkspaceModule) continue
        const lastMatched = this.hidLastMatchedAt.get(moduleId)
        const lastActivity = this.lastModuleActivity.get(moduleId) ?? 0
        if (
          lastMatched === undefined ||
          now - lastMatched < ModuleService.HID_IDLE_UNLOAD_MS ||
          now - lastActivity < ModuleService.HID_IDLE_UNLOAD_MS
        ) {
          continue
        }
        jobs.push(this.deactivateEntry(moduleId))
        changed = true
      }
      if (jobs.length > 0) await Promise.all(jobs)
      if (changed) {
        await this.notifyModulesChanged()
        await this.notifyDevicesChanged()
      }
    } finally {
      this.hidPollInFlight = false
    }
  }

  /** Workspace mount/unmount hook used to keep the visible module's backend alive. */
  setActiveWorkspaceModule(moduleId: string | null): void {
    this.activeWorkspaceModule = typeof moduleId === 'string' && moduleId ? moduleId : null
  }

  /** Trigger an out-of-band HID poll (e.g. window just became visible after tray hide). */
  requestHidPoll(): void {
    void this.pollHidPresence()
  }

  /**
   * Passive background-output state query for the top-bar popover: never activates a dormant
   * backend and never counts as module activity (so hovering the orb does not keep a module
   * alive or spawn its host).
   */
  async queryBackgroundState(
    moduleId: string,
    deviceId: string,
  ): Promise<{ available: boolean; musicRunning: boolean; gifRunning: boolean }> {
    const handler = this.commands.get(moduleId)?.get(BACKGROUND_STATE_COMMAND)
    if (!this.backends.has(moduleId) || !handler) {
      return { available: false, musicRunning: false, gifRunning: false }
    }
    try {
      const state = (await handler(deviceId)) as
        | { musicRunning?: unknown; gifRunning?: unknown }
        | undefined
      return {
        available: true,
        musicRunning: state?.musicRunning === true,
        gifRunning: state?.gifRunning === true,
      }
    } catch {
      return { available: false, musicRunning: false, gifRunning: false }
    }
  }

  /** Single-flight activation keyed by module id. */
  private async activateEntryGuarded(
    moduleId: string,
    entry: ModuleEntry,
    options: ModuleBackendLoadOptions,
  ): Promise<void> {
    if (this.backends.has(moduleId)) return
    const pending = this.activating.get(moduleId)
    if (pending) return pending
    const generation = this.lifecycleGeneration
    let run: Promise<void>
    run = this.activateEntry(moduleId, entry, options, generation).finally(() => {
      if (this.activating.get(moduleId) === run) this.activating.delete(moduleId)
      this.pendingActivations.delete(run)
    })
    this.activating.set(moduleId, run)
    this.pendingActivations.add(run)
    return run
  }

  /** Ensure an enabled module's backend is loaded before serving a command/list request. */
  private async ensureBackendLoaded(moduleId: string): Promise<void> {
    const entry = this.entries.get(moduleId)
    if (!entry || !entry.descriptor.enabled || !entry.backendFile) return
    if (this.backends.has(moduleId)) return
    if (!this.loadOptions) return
    if (this.isHidGated()) {
      // On-demand activation (e.g. explicit invoke) always wins over the HID gate.
      this.hidLastMatchedAt.set(moduleId, Date.now())
    }
    await this.activateEntryGuarded(moduleId, entry, this.loadOptions)
  }

  async setEnabled(moduleId: string, enabled: boolean): Promise<ModuleDescriptor[]> {
    const entry = this.entries.get(moduleId)
    if (!entry) throw new Error(`模块未找到：${moduleId}`)
    if (!entry.manifestEnabled) {
      throw new Error('模块清单已禁用该模块')
    }
    if (entry.descriptor.enabled === enabled) return this.list()

    if (!enabled) {
      await this.deactivateEntry(moduleId)
      entry.descriptor.enabled = false
      this.disabledIds.add(moduleId)
      // Publish only after the old process can no longer hold a claim.
      await this.publishCoordinationPolicy()
    } else {
      this.disabledIds.delete(moduleId)
      entry.descriptor.enabled = true
      entry.descriptor.loadError = null
      // The new backend must see a policy that already lists it as enabled.
      await this.publishCoordinationPolicy()
      if (this.loadOptions) {
        const presence = this.isHidGated() ? this.evaluateHidPresence() : null
        if (!presence || !presence.available || presence.matched.has(moduleId)) {
          await this.activateEntryGuarded(moduleId, entry, this.loadOptions)
        }
      }
    }

    await this.persistOverrides()
    await this.notifyModulesChanged()
    await this.notifyDevicesChanged()
    return this.list()
  }

  async reload(): Promise<ModuleDescriptor[]> {
    await this.disposeBackends()
    await this.scan()
    // scan() replaces entries in place; publish before any fresh backend can probe.
    await this.publishCoordinationPolicy()
    if (this.loadOptions) await this.loadBackends(this.loadOptions)
    await this.notifyModulesChanged()
    await this.notifyDevicesChanged()
    return this.list()
  }

  private async findExtractedModuleRoot(extractDir: string): Promise<string> {
    if (existsSync(join(extractDir, 'module.json'))) return extractDir
    const entries = await readdir(extractDir, { withFileTypes: true })
    const dirs = entries.filter(
      (entry) => entry.isDirectory() && entry.name !== '__MACOSX' && !entry.name.startsWith('.'),
    )
    if (dirs.length === 1) {
      const nested = join(extractDir, dirs[0].name)
      if (existsSync(join(nested, 'module.json'))) return nested
    }
    throw new Error('压缩包内未找到 module.json（请将模块文件或单个模块文件夹打包）')
  }

  private async removeDirectory(dir: string): Promise<void> {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await rm(dir, { recursive: true, force: true })
        return
      } catch (error) {
        if (attempt === 5) throw error
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 150))
      }
    }
  }

  /**
   * Rescan manifests after a single module was installed/removed without disposing every
   * other running backend, then activate the touched module and notify the UI.
   */
  private async refreshAfterModuleFsChange(moduleId: string): Promise<void> {
    await this.scan()
    await this.publishCoordinationPolicy()
    const entry = this.entries.get(moduleId)
    if (entry && entry.descriptor.enabled && this.loadOptions) {
      const presence = this.isHidGated() ? this.evaluateHidPresence() : null
      if (!presence || !presence.available || presence.matched.has(moduleId)) {
        await this.activateEntryGuarded(moduleId, entry, this.loadOptions)
      }
    }
    await this.notifyModulesChanged()
    await this.notifyDevicesChanged()
  }

  /**
   * Extracts and validates a `.2inmod` module package. With `replaceExisting=false`, an
   * existing module id returns `needsConfirm` so the caller can ask the user before updating;
   * calling again with `replaceExisting=true` installs into `user-data/modules/<id>`.
   */
  async installArchive(zipPath: string, replaceExisting = false): Promise<ModuleInstallOutcome> {
    if (!existsSync(zipPath)) throw new Error('模块包文件不存在')
    if (!zipPath.toLowerCase().endsWith('.2inmod')) {
      throw new Error('仅支持 .2inmod 模块包')
    }
    await mkdir(this.userModulesDir, { recursive: true })
    const tempDir = await mkdtemp(join(this.userModulesDir, '.installing-'))
    try {
      await extractZipToDirectory(zipPath, tempDir)
      const sourceDir = await this.findExtractedModuleRoot(tempDir)
      let raw: RawManifest
      try {
        raw = JSON.parse(await readFile(join(sourceDir, 'module.json'), 'utf8')) as RawManifest
      } catch {
        throw new Error('module.json 格式无效')
      }
      const id = typeof raw.id === 'string' ? raw.id.trim() : ''
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) {
        throw new Error('module.json 中的 id 无效')
      }
      const displayName = pickLocalizedText(raw.displayName, id)
      const version =
        typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '0.1.0'

      if (
        typeof raw.frontend?.entry === 'string' &&
        raw.frontend.entry.trim() &&
        !safeRelativeFile(raw.frontend.entry, sourceDir)
      ) {
        throw new Error('模块前端入口文件不存在或路径不安全')
      }
      if (
        typeof raw.frontend?.style === 'string' &&
        raw.frontend.style.trim() &&
        !safeRelativeFile(raw.frontend.style, sourceDir)
      ) {
        throw new Error('模块前端样式文件不存在或路径不安全')
      }
      if (
        typeof raw.backend?.entry === 'string' &&
        raw.backend.entry.trim() &&
        !safeRelativeFile(raw.backend.entry, sourceDir)
      ) {
        throw new Error('模块后端入口文件不存在或路径不安全')
      }

      const existing = this.entries.get(id)
      if (existing && !replaceExisting) {
        await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
        return {
          needsConfirm: true,
          moduleId: id,
          displayName,
          existingVersion: existing.descriptor.version,
          newVersion: version,
          modules: this.list(),
        }
      }

      const targetDir = resolve(this.userModulesDir, id)
      const userRoot = resolve(this.userModulesDir)
      if (targetDir !== userRoot && !targetDir.startsWith(userRoot + sep)) {
        throw new Error('模块安装路径无效')
      }

      if (existing) await this.deactivateEntry(id)
      // Move the old user copy aside instead of deleting it first, so a failed
      // rename/scan can restore the previous install instead of losing the module.
      const backupDir = resolve(this.userModulesDir, `.backup-${id}-${Date.now()}`)
      let movedOldToBackup = false
      if (existsSync(targetDir)) {
        await rename(targetDir, backupDir)
        movedOldToBackup = true
      }
      try {
        await rename(sourceDir, targetDir)
        await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
        await this.refreshAfterModuleFsChange(id)
      } catch (error) {
        await this.removeDirectory(targetDir).catch(() => undefined)
        if (movedOldToBackup) {
          await rename(backupDir, targetDir).catch(() => undefined)
          await this.refreshAfterModuleFsChange(id).catch(() => undefined)
        }
        throw error
      }
      if (movedOldToBackup) {
        await this.removeDirectory(backupDir).catch(() => undefined)
      }
      const installed = this.list().find((item) => item.id === id)
      return {
        needsConfirm: false,
        updated: Boolean(existing),
        module: installed,
        modules: this.list(),
      }
    } catch (error) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  }

  async uninstallModule(moduleId: string): Promise<ModuleDescriptor[]> {
    const entry = this.entries.get(moduleId)
    if (!entry) throw new Error(`模块未找到：${moduleId}`)
    if (entry.descriptor.source !== 'user') {
      throw new Error('内置模块不可卸载，可在列表中停用')
    }
    const targetDir = resolve(entry.dir)
    const userRoot = resolve(this.userModulesDir)
    if (targetDir === userRoot || !targetDir.startsWith(userRoot + sep)) {
      throw new Error('模块目录无效')
    }
    await this.deactivateEntry(moduleId)
    await this.removeDirectory(targetDir)
    await this.refreshAfterModuleFsChange(moduleId)
    return this.list()
  }

  private sendToWindows(channel: string, payload: unknown): void {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(channel, payload)
    }
  }

  private async notifyModulesChanged(): Promise<void> {
    this.sendToWindows(IPC_EVENTS.modulesChanged, this.list())
  }

  /** Subscribe to device-list updates emitted by the active device provider. */
  onDevicesChanged(
    listener: (devices: import('@shared/device').DeviceInfo[]) => void,
  ): () => void {
    this.deviceChangeListeners.add(listener)
    return () => {
      this.deviceChangeListeners.delete(listener)
    }
  }

  private emitDevicesChanged(devices: import('@shared/device').DeviceInfo[]): void {
    for (const listener of this.deviceChangeListeners) {
      try {
        listener(devices)
      } catch (error) {
        console.warn('[modules] device change listener failed:', error)
      }
    }
  }

  private async notifyDevicesChanged(): Promise<void> {
    try {
      const devices = await this.deviceList()
      this.sendToWindows(IPC_EVENTS.devicesChanged, devices)
      this.emitDevicesChanged(devices)
    } catch (error) {
      console.warn('[modules] failed to refresh devices after module change:', error)
    }
  }

  private providerIds(moduleId?: string): string[] {
    if (moduleId) return this.deviceProviders.has(moduleId) ? [moduleId] : []
    return [...this.deviceProviders.keys()]
  }

  private async collectDevices(
    mode: 'list' | 'refresh',
    moduleId?: string,
  ): Promise<import('@shared/device').DeviceInfo[]> {
    const ids = this.providerIds(moduleId)
    const lists = await Promise.all(
      ids.map(async (id) => {
        const provider = this.deviceProviders.get(id)
        if (!provider) return []
        try {
          const devices = mode === 'refresh' ? await provider.refresh() : await provider.list()
          return devices.map((device) => ({ ...device, moduleId: device.moduleId ?? id }))
        } catch (error) {
          console.warn(`[modules] device ${mode} failed (${id}):`, error)
          return []
        }
      }),
    )
    return this.filterHardwareDevices(lists.flat())
  }

  /**
   * Hide simulated devices unless the mock debug mode (no hardware dispatch) is
   * explicitly enabled via TWOINHUB_TRANSPORT/BECODING_TRANSPORT=mock.
   */
  private filterHardwareDevices(
    devices: import('@shared/device').DeviceInfo[],
  ): import('@shared/device').DeviceInfo[] {
    const requested =
      (process.env['TWOINHUB_TRANSPORT'] ?? '').trim() ||
      (process.env['BECODING_TRANSPORT'] ?? '').trim()
    if (requested.toLowerCase() === 'mock') return devices
    return devices.filter((device) => device.transport !== 'mock')
  }

  async deviceList(moduleId?: string): Promise<import('@shared/device').DeviceInfo[]> {
    return this.collectDevices('list', moduleId)
  }

  async deviceRefresh(moduleId?: string): Promise<import('@shared/device').DeviceInfo[]> {
    const devices = await this.collectDevices('refresh', moduleId)
    if (!moduleId) {
      this.sendToWindows(IPC_EVENTS.devicesChanged, devices)
      this.emitDevicesChanged(devices)
    }
    return devices
  }

  async deviceSetConnected(
    deviceId: string,
    connected: boolean,
    moduleId?: string,
  ): Promise<import('@shared/device').DeviceInfo[]> {
    let owner: ModuleBackendDeviceProvider | null = null
    for (const id of this.providerIds(moduleId)) {
      const provider = this.deviceProviders.get(id)
      if (!provider) continue
      try {
        const devices = await provider.list()
        if (devices.some((device) => device.id === deviceId)) {
          owner = provider
          break
        }
      } catch {
        // Try the next provider.
      }
    }
    if (!owner) return this.deviceList(moduleId)
    await owner.setConnected(deviceId, connected)
    await this.notifyDevicesChanged()
    return this.deviceList(moduleId)
  }

  registerCommands(moduleId: string, handlers: Record<string, CommandHandler>): void {
    this.commands.set(moduleId, new Map(Object.entries(handlers)))
  }

  async invoke(moduleId: string, method: string, args: unknown[]): Promise<unknown> {
    if (typeof moduleId !== 'string' || typeof method !== 'string') {
      throw new Error('无效的模块调用参数')
    }
    const entry = this.entries.get(moduleId)
    if (!entry) throw new Error(`模块未找到：${moduleId}`)
    if (!entry.descriptor.enabled) throw new Error(`模块已禁用：${entry.descriptor.displayName}`)
    if (!this.commands.get(moduleId)) await this.ensureBackendLoaded(moduleId)
    const handler = this.commands.get(moduleId)?.get(method)
    if (!handler) throw new Error(`模块 ${moduleId} 不支持命令：${method}`)
    this.lastModuleActivity.set(moduleId, Date.now())
    return await handler(...args)
  }

  /** Subscribe to module push events in the main process (e.g. the notification service). */
  onEvent(listener: (moduleId: string, event: string, payload: unknown) => void): () => void {
    this.eventListeners.add(listener)
    return () => {
      this.eventListeners.delete(listener)
    }
  }

  emit(moduleId: string, event: string, payload: unknown): void {
    const message: ModuleEventMessage = { moduleId, event, payload }
    this.sendToWindows(IPC_EVENTS.moduleEvent, message)
    for (const listener of this.eventListeners) {
      try {
        listener(moduleId, event, payload)
      } catch (error) {
        console.warn('[modules] module event listener failed:', error)
      }
    }
  }

  async dispose(): Promise<void> {
    this.stopHidWatcher()
    await this.disposeBackends()
  }
}
