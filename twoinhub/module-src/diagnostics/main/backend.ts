/**
 * Diagnostics module backend (Electron main process, CJS).
 *
 * Read-only: collects environment, module manifests, coordination policy/leases,
 * devices, main-process logs, persistent global/module log tails and an optional
 * HID worker report; writes only its own report files under `<userData>/diagnostics/`.
 * It never talks to a keyboard except through the worker's read-only identity probes.
 */
import { existsSync } from 'node:fs'
import { appendFile, mkdir, open, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { app, dialog, shell } from 'electron'

import type { ModuleBackendContext, ModuleBackendExports } from '@shared/module'

import {
  COORDINATION_POLICY_FILE,
  normalizeHidKey,
  parseCoordinationPolicy,
  parseDeviceIdentification,
} from '../../kit/shared/device-identity'
import { createNodeHostLink } from '../../kit/main/node-host-link'
import {
  DIAGNOSTICS_MODULE_ID,
  DIAGNOSTICS_SCHEMA,
  type DiagClaimEntry,
  type DiagCoordination,
  type DiagExportResult,
  type DiagHidInterface,
  type DiagKeyEvent,
  type DiagLeaseRecord,
  type DiagListenResult,
  type DiagLogEntry,
  type DiagLogFile,
  type DiagModuleDiskEntry,
  type DiagPolicySummary,
  type DiagProbeOwner,
  type DiagProbeResult,
  type DiagQueryResponse,
  type DiagQueryResult,
  type DiagReport,
  type DiagnosticsSnapshotInput,
} from '../shared/types'

const MAX_LOG_ENTRIES = 300
const MAX_LOG_FILES = 8
const LOG_TAIL_BYTES = 48 * 1024
const LOG_TAIL_LINES = 200
const LOG_LINE_CHARS = 1200
const LOG_EXPORT_MAX_BYTES = 32 * 1024 * 1024
const WORKER_TIMEOUT_MS = 20_000
const QUERY_TIMEOUT_MS = 60_000
const FALLBACK_VENDOR_IDS = [0x258a, 0x3554, 0x320f]

interface DiskManifestScan {
  disk: DiagModuleDiskEntry[]
  disabled: string[]
  hidKeys: string[]
  vendorIds: number[]
  claims: DiagClaimEntry[]
  errors: string[]
}

interface WorkerLike {
  stdin: { write(chunk: unknown): boolean; end(): void }
  stdout: { on(event: string, listener: (chunk: unknown) => void): void }
  stderr?: { on(event: string, listener: (chunk: unknown) => void): void }
  on(event: string, listener: (...args: unknown[]) => void): void
  kill(): boolean
  killed?: boolean
}

interface PendingWorkerRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

let logBuffer: DiagLogEntry[] = []
let originalConsole: {
  log: typeof console.log
  info: typeof console.info
  warn: typeof console.warn
  error: typeof console.error
} | null = null
let consolePatched = false

/** Keep the diagnostic query log bounded so repeated runs cannot grow it forever. */
const MAX_QUERY_LOG_BYTES = 4 * 1024 * 1024
const QUERY_LOG_KEEP_BYTES = 2 * 1024 * 1024

async function appendQueryLog(file: string, line: string): Promise<void> {
  try {
    const info = await stat(file)
    if (info.size + Buffer.byteLength(line, 'utf8') > MAX_QUERY_LOG_BYTES) {
      const raw = await readFile(file)
      const tail = raw.subarray(Math.max(0, raw.length - QUERY_LOG_KEEP_BYTES))
      const firstNewline = tail.indexOf(0x0a)
      const kept = firstNewline >= 0 ? tail.subarray(firstNewline + 1) : tail
      await writeFile(file, kept, { encoding: 'utf8', mode: 0o644 })
    }
  } catch {
    // Missing file: appendFile below creates it.
  }
  await appendFile(file, line, 'utf8')
}

function pushLog(level: DiagLogEntry['level'], args: unknown[]): void {
  const text = args
    .map((arg) => {
      if (typeof arg === 'string') return arg
      if (arg instanceof Error) return `${arg.message}`
      try {
        return JSON.stringify(arg)
      } catch {
        return String(arg)
      }
    })
    .join(' ')
    .slice(0, 1200)
  if (!text.trim()) return
  logBuffer.push({ at: new Date().toISOString(), level, text })
  if (logBuffer.length > MAX_LOG_ENTRIES) logBuffer = logBuffer.slice(logBuffer.length - MAX_LOG_ENTRIES)
}

function patchConsole(): void {
  if (consolePatched) return
  consolePatched = true
  originalConsole = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  }
  const make = <K extends 'log' | 'info' | 'warn' | 'error'>(key: K): void => {
    console[key] = ((...args: unknown[]) => {
      try {
        pushLog(key, args)
      } catch {
        // diagnostics must never break the host
      }
      originalConsole?.[key](...args)
    }) as (typeof console)[K]
  }
  make('log')
  make('info')
  make('warn')
  make('error')
}

function restoreConsole(): void {
  if (!consolePatched || !originalConsole) return
  console.log = originalConsole.log
  console.info = originalConsole.info
  console.warn = originalConsole.warn
  console.error = originalConsole.error
  originalConsole = null
  consolePatched = false
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Runtime env lookup. Reading `process.env` directly gets folded to `{}` by the
 * Vite CJS build, so resolve it lazily from globalThis like other modules do.
 */
function runtimeEnv(): Record<string, string | undefined> {
  const runtimeProcess = Reflect.get(globalThis, 'process') as
    | { env?: Record<string, string | undefined> }
    | undefined
  return runtimeProcess?.env ?? {}
}

function nowStamp(date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function parseVendorIds(hidFilters: unknown): number[] {
  if (!Array.isArray(hidFilters)) return []
  const result: number[] = []
  for (const item of hidFilters) {
    if (!item || typeof item !== 'object') continue
    const filter = item as Record<string, unknown>
    const value = filter.vendorId
    let vendor: number | null = null
    if (typeof value === 'number' && Number.isInteger(value)) vendor = value
    else if (typeof value === 'string' && /^0x[0-9a-f]+$/i.test(value.trim())) {
      vendor = Number.parseInt(value.trim(), 16)
    } else if (typeof value === 'string' && /^[0-9a-f]+$/i.test(value.trim())) {
      vendor = Number.parseInt(value.trim(), 16)
    }
    if (vendor !== null && vendor > 0 && vendor <= 0xffff) result.push(vendor)
  }
  return result
}

async function scanManifests(context: ModuleBackendContext, disabled: string[]): Promise<DiskManifestScan> {
  const roots: Array<{ dir: string; source: 'bundled' | 'user' }> = [
    { dir: context.modulesDir, source: 'bundled' },
    { dir: join(context.userDataDir, 'modules'), source: 'user' },
  ]
  const byId = new Map<string, DiagModuleDiskEntry>()
  const hidKeys = new Set<string>()
  const vendorIds = new Set<number>()
  const claims: DiagClaimEntry[] = []
  const errors: string[] = []

  for (const root of roots) {
    let names: string[]
    try {
      names = await readdir(root.dir)
    } catch {
      continue
    }
    for (const name of names.sort()) {
      if (name.startsWith('.')) continue
      const dir = join(root.dir, name)
      const manifestPath = join(dir, 'module.json')
      if (!existsSync(manifestPath)) continue
      try {
        const raw = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>
        const id = typeof raw.id === 'string' ? raw.id.trim() : ''
        if (!id) {
          errors.push(`${manifestPath}: missing id`)
          continue
        }
        const rawHidKeys = new Set<string>()
        if (Array.isArray(raw.hidFilters)) {
          for (const filter of raw.hidFilters) {
            if (!filter || typeof filter !== 'object') continue
            const entry = filter as Record<string, unknown>
            const key = normalizeHidKey(entry.vendorId, entry.productId)
            if (key) rawHidKeys.add(key)
          }
        }
        const identification = parseDeviceIdentification(raw.identification, rawHidKeys)
        const frontend =
          raw.frontend && typeof raw.frontend === 'object'
            ? ((raw.frontend as Record<string, unknown>).entry as string | undefined) ?? null
            : null
        const backend =
          raw.backend && typeof raw.backend === 'object'
            ? ((raw.backend as Record<string, unknown>).entry as string | undefined) ?? null
            : null
        const manifestEnabled = raw.enabled !== false
        const effectiveEnabled = manifestEnabled && !disabled.includes(id)
        const item: DiagModuleDiskEntry = {
          id,
          directory: dir,
          source: root.source,
          manifestPath,
          version: typeof raw.version === 'string' ? raw.version : '',
          kind: typeof raw.kind === 'string' ? raw.kind : '',
          enabled: effectiveEnabled,
          manifestEnabled,
          effectiveEnabled,
          hidKeys: [...rawHidKeys].sort(),
          hidFilters: Array.isArray(raw.hidFilters)
            ? (raw.hidFilters.filter((filter) => typeof filter === 'object' && filter !== null) as Array<
                Record<string, unknown>
              >)
            : [],
          identification: {
            declared: identification.declared,
            valid: identification.valid,
            scheme: identification.scheme,
            claims: Object.fromEntries(
              Object.entries(identification.claims).map(([key, tokens]) => [key, [...tokens]]),
            ),
            errors: [...identification.errors],
          },
          frontendEntry: frontend,
          frontendExists: typeof frontend === 'string' && existsSync(join(dir, frontend)),
          backendEntry: backend,
          backendExists: typeof backend === 'string' && existsSync(join(dir, backend)),
          error: null,
        }
        // User-installed module overrides a bundled module with the same id.
        byId.set(id, item)
      } catch (error) {
        errors.push(`${manifestPath}: ${errorMessage(error)}`)
      }
    }
  }

  for (const entry of byId.values()) {
    for (const key of entry.hidKeys) hidKeys.add(key)
    for (const vendor of parseVendorIds(entry.hidFilters)) vendorIds.add(vendor)
    if (entry.identification.valid && entry.identification.scheme) {
      for (const tokens of Object.values(entry.identification.claims)) {
        for (const token of tokens) {
          claims.push({ moduleId: entry.id, scheme: entry.identification.scheme, token })
        }
      }
    }
  }

  return {
    disk: [...byId.values()],
    disabled,
    hidKeys: [...hidKeys].sort(),
    vendorIds: [...vendorIds].sort((a, b) => a - b),
    claims,
    errors,
  }
}

/** Load G5-family model JSONs (keys/psd/fn1 table) so keymap slots can be labelled. */
async function loadG5Models(disk: DiagModuleDiskEntry[]): Promise<unknown[]> {
  const models: unknown[] = []
  const seenIds = new Set<string>()
  for (const entry of disk) {
    if (entry.kind !== 'keyboard') continue
    if (!entry.identification.valid || entry.identification.scheme !== 'sinowealth-g5-psd.v1') continue
    const dataDir = join(entry.directory, 'data', 'models')
    let names: string[]
    try {
      names = await readdir(dataDir)
    } catch {
      continue
    }
    for (const name of names.sort()) {
      if (!name.toLowerCase().endsWith('.json')) continue
      try {
        const raw = JSON.parse(await readFile(join(dataDir, name), 'utf8')) as Record<string, unknown>
        const id = typeof raw.id === 'string' ? raw.id : ''
        if (!id || seenIds.has(id)) continue
        seenIds.add(id)
        models.push(raw)
      } catch {
        // Skip malformed model files.
      }
    }
  }
  return models
}

function normalizeQueryResponse(raw: unknown): DiagQueryResponse {
  const fallback: DiagQueryResponse = {
    ok: false,
    generatedAt: new Date().toISOString(),
    results: [],
    message: 'query failed',
  }
  if (!raw || typeof raw !== 'object') return fallback
  const record = raw as Record<string, unknown>
  const results: DiagQueryResult[] = []
  if (Array.isArray(record.results)) {
    for (const item of record.results) {
      if (!item || typeof item !== 'object') continue
      const entry = item as Record<string, unknown>
      if (typeof entry.hidKey !== 'string' || typeof entry.path !== 'string') continue
      const status = entry.status
      if (status !== 'ok' && status !== 'partial' && status !== 'skipped' && status !== 'error') continue
      const channel = entry.channel === 'wired' || entry.channel === 'wireless' ? entry.channel : 'unknown'
      const family = entry.family === 'g5' || entry.family === 'k98pro' ? entry.family : 'unknown'
      results.push({
        hidKey: entry.hidKey,
        vendorId: typeof entry.vendorId === 'number' ? entry.vendorId : 0,
        productId: typeof entry.productId === 'number' ? entry.productId : 0,
        channel,
        family,
        path: entry.path,
        modelId: typeof entry.modelId === 'string' ? entry.modelId : null,
        modelName: typeof entry.modelName === 'string' ? entry.modelName : null,
        status,
        ...(typeof entry.reason === 'string' ? { reason: entry.reason } : {}),
        ...(entry.owner && typeof entry.owner === 'object' ? { owner: entry.owner as DiagProbeOwner } : {}),
        ...(entry.identity && typeof entry.identity === 'object'
          ? { identity: entry.identity as DiagQueryResult['identity'] }
          : {}),
        ...(entry.config && typeof entry.config === 'object'
          ? { config: entry.config as DiagQueryResult['config'] }
          : {}),
        ...(entry.battery && typeof entry.battery === 'object'
          ? { battery: entry.battery as DiagQueryResult['battery'] }
          : {}),
        ...(entry.keymap && typeof entry.keymap === 'object'
          ? { keymap: entry.keymap as DiagQueryResult['keymap'] }
          : {}),
        ...(Array.isArray(entry.trace)
          ? { trace: entry.trace.filter((line): line is string => typeof line === 'string') }
          : {}),
      })
    }
  }
  return {
    ok: record.ok === true,
    generatedAt:
      typeof record.generatedAt === 'string' ? record.generatedAt : new Date().toISOString(),
    results,
    ...(record.skipped === true ? { skipped: true } : {}),
    ...(typeof record.skippedReason === 'string' ? { skippedReason: record.skippedReason } : {}),
    ...(typeof record.message === 'string' ? { message: record.message } : {}),
  }
}

async function readDisabledList(userDataDir: string): Promise<string[]> {
  try {
    const raw = JSON.parse(await readFile(join(userDataDir, 'modules-config.json'), 'utf8')) as {
      disabled?: unknown
    }
    if (!Array.isArray(raw.disabled)) return []
    return raw.disabled.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  } catch {
    return []
  }
}

async function readCoordination(userDataDir: string): Promise<DiagCoordination> {
  const coordinationDir = join(userDataDir, 'device-coordination')
  let policySummary: DiagPolicySummary = {
    present: false,
    valid: false,
    generation: null,
    modules: [],
    error: null,
  }
  try {
    const raw = JSON.parse(await readFile(join(coordinationDir, COORDINATION_POLICY_FILE), 'utf8'))
    const parsed = parseCoordinationPolicy(raw)
    if (!parsed) {
      policySummary = {
        present: true,
        valid: false,
        generation: null,
        modules: [],
        error: 'policy snapshot is invalid',
      }
    } else {
      policySummary = {
        present: true,
        valid: true,
        generation: parsed.generation,
        modules: parsed.modules.map((item) => {
          const ident =
            item.identification && typeof item.identification === 'object'
              ? (item.identification as Record<string, unknown>)
              : null
          const claimKeys =
            ident && ident.claims && typeof ident.claims === 'object'
              ? Object.keys(ident.claims as Record<string, unknown>).sort()
              : []
          return {
            id: item.id,
            hidKeys: [...item.hidKeys],
            hasIdentification: item.identification !== undefined,
            claimKeys,
          }
        }),
        error: null,
      }
    }
  } catch {
    // Missing file is normal before any publish; leave present=false.
  }

  const leases: DiagLeaseRecord[] = []
  let leasesError: string | null = null
  try {
    const leasesDir = join(coordinationDir, 'leases')
    const files = await readdir(leasesDir)
    const now = Date.now()
    for (const file of files.filter((name) => name.endsWith('.json')).sort()) {
      try {
        const raw = JSON.parse(await readFile(join(leasesDir, file), 'utf8')) as Record<string, unknown>
        const expiresAt = typeof raw.expiresAt === 'number' ? raw.expiresAt : null
        leases.push({
          file,
          pid: typeof raw.pid === 'number' ? raw.pid : null,
          moduleId: typeof raw.moduleId === 'string' ? raw.moduleId : null,
          expiresAt,
          held: expiresAt !== null && expiresAt > now,
          hasToken: typeof raw.token === 'string' && raw.token.length > 0,
        })
      } catch (error) {
        leases.push({
          file,
          pid: null,
          moduleId: null,
          expiresAt: null,
          held: false,
          hasToken: false,
        })
        leasesError = `${leasesError ? `${leasesError}; ` : ''}${file}: ${errorMessage(error)}`
      }
    }
  } catch {
    // No leases directory yet.
  }

  return { policy: policySummary, leases, leasesError }
}

class WorkerClient {
  private proc: WorkerLike | null = null
  private readonly pending = new Map<number, PendingWorkerRequest>()
  private seq = 0
  private stdoutBuffer = ''
  private starting: Promise<void> | null = null
  private readonly onKey: (event: DiagKeyEvent) => void

  constructor(
    private readonly entryPath: string,
    private readonly env: Record<string, string | undefined>,
    onKey: (event: DiagKeyEvent) => void,
  ) {
    this.onKey = onKey
  }

  private async ensureStarted(): Promise<void> {
    if (this.proc && !this.proc.killed) return
    if (this.starting) return this.starting
    this.starting = (async () => {
      const link = createNodeHostLink(this.entryPath, { env: this.env }) as WorkerLike
      this.proc = link
      link.stdout.on('data', (chunk: unknown) => {
        this.stdoutBuffer += typeof chunk === 'string' ? chunk : String(chunk)
        let index = this.stdoutBuffer.indexOf('\n')
        while (index >= 0) {
          const line = this.stdoutBuffer.slice(0, index).trim()
          this.stdoutBuffer = this.stdoutBuffer.slice(index + 1)
          if (line) this.handleLine(line)
          index = this.stdoutBuffer.indexOf('\n')
        }
      })
      link.stderr?.on('data', (chunk: unknown) => {
        const text = (typeof chunk === 'string' ? chunk : String(chunk)).trim()
        if (text) pushLog('worker', [text])
      })
      link.on('error', (error: unknown) => {
        const message = errorMessage(error)
        const detail = `worker error: ${message}`
        pushLog('worker', [detail])
        for (const request of this.pending.values()) {
          clearTimeout(request.timer)
          request.reject(new Error(detail))
        }
        this.pending.clear()
        this.proc = null
      })
      link.on('exit', (code: unknown, signal?: unknown) => {
        const detail = `worker exited (code=${String(code)}${signal ? `, signal=${String(signal)}` : ''})`
        pushLog('worker', [detail])
        for (const request of this.pending.values()) {
          clearTimeout(request.timer)
          request.reject(new Error(detail))
        }
        this.pending.clear()
        this.proc = null
      })
    })()
    try {
      await this.starting
    } finally {
      this.starting = null
    }
  }

  private handleLine(line: string): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== 'object') return
    const message = parsed as Record<string, unknown>
    if (message.event === 'diag.log' && message.payload && typeof message.payload === 'object') {
      const payload = message.payload as Record<string, unknown>
      const level = payload.level
      if (typeof payload.text === 'string' && payload.text.trim()) {
        pushLog(
          level === 'warn' || level === 'error' ? level : 'info',
          [`[worker] ${payload.text.trim()}`],
        )
      }
      return
    }
    if (message.event === 'diag.key' && message.payload && typeof message.payload === 'object') {
      const payload = message.payload as Record<string, unknown>
      if (typeof payload.name === 'string' && typeof payload.down === 'boolean') {
        this.onKey({
          name: payload.name,
          down: payload.down,
          at: typeof payload.at === 'number' ? payload.at : Date.now(),
        })
      }
      return
    }
    if (typeof message.id === 'number') {
      const waiter = this.pending.get(message.id)
      if (!waiter) return
      this.pending.delete(message.id)
      clearTimeout(waiter.timer)
      waiter.resolve(message)
    }
  }

  async request(payload: Record<string, unknown>, timeoutMs = WORKER_TIMEOUT_MS): Promise<Record<string, unknown>> {
    await this.ensureStarted()
    const proc = this.proc
    if (!proc) throw new Error('诊断 worker 未启动')
    const id = ++this.seq
    return await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        const detail = `诊断 worker 请求超时（${Math.round(timeoutMs / 1000)}s，cmd=${String(payload.cmd ?? 'unknown')}）`
        pushLog('worker', [detail])
        reject(new Error(detail))
      }, timeoutMs)
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer })
      proc.stdin.write(JSON.stringify({ id, ...payload }) + '\n')
    })
  }

  dispose(): void {
    const proc = this.proc
    this.proc = null
    if (!proc) return
    try {
      proc.stdin.write(JSON.stringify({ cmd: 'shutdown' }) + '\n')
    } catch {
      // ignore
    }
    try {
      proc.stdin.end()
    } catch {
      // ignore
    }
    try {
      setTimeout(() => {
        try {
          proc.kill()
        } catch {
          // ignore
        }
      }, 400)
    } catch {
      // ignore
    }
  }
}

function normalizeProbeList(raw: unknown): DiagProbeResult[] {
  if (!Array.isArray(raw)) return []
  const result: DiagProbeResult[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    if (typeof record.hidKey !== 'string' || typeof record.path !== 'string') continue
    const status = record.status
    if (
      status !== 'identity' &&
      status !== 'ok' &&
      status !== 'unknown' &&
      status !== 'skipped' &&
      status !== 'error'
    ) {
      continue
    }
    const channel = record.channel === 'wired' || record.channel === 'wireless' ? record.channel : 'unknown'
    const probe = record.probe === 'g5-psd' || record.probe === 's99-version' ? record.probe : 'none'
    result.push({
      hidKey: record.hidKey,
      vendorId: typeof record.vendorId === 'number' ? record.vendorId : 0,
      productId: typeof record.productId === 'number' ? record.productId : 0,
      channel,
      path: record.path,
      probe,
      status,
      ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
      ...(Array.isArray(record.expected)
        ? { expected: record.expected.filter((value): value is string => typeof value === 'string') }
        : {}),
      ...(Array.isArray(record.claims)
        ? {
            claims: record.claims
              .filter((claim): claim is Record<string, unknown> => Boolean(claim) && typeof claim === 'object')
              .map((claim) => ({
                moduleId: typeof claim.moduleId === 'string' ? claim.moduleId : '',
                scheme: typeof claim.scheme === 'string' ? claim.scheme : '',
                token: typeof claim.token === 'string' ? claim.token : '',
              }))
              .filter((claim) => claim.moduleId && claim.token),
          }
        : {}),
      ...(typeof record.observed === 'string' ? { observed: record.observed } : {}),
      ...(typeof record.rawHex === 'string' ? { rawHex: record.rawHex } : {}),
      ...(Array.isArray(record.trace)
        ? { trace: record.trace.filter((line): line is string => typeof line === 'string') }
        : {}),
      ...(Array.isArray(record.matchedModules)
        ? {
            matchedModules: record.matchedModules.filter(
              (value): value is string => typeof value === 'string',
            ),
          }
        : {}),
      ...(typeof record.version === 'string' ? { version: record.version } : {}),
      ...(record.owner && typeof record.owner === 'object'
        ? { owner: record.owner as DiagProbeOwner }
        : {}),
    })
  }
  return result
}

function normalizeShellModules(shell: unknown): DiagReport['modules']['shell'] {
  if (!Array.isArray(shell)) return []
  return shell
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => {
      const hidFilters = Array.isArray(item.hidFilters) ? item.hidFilters : []
      const hidKeys = new Set<string>()
      for (const filter of hidFilters) {
        if (!filter || typeof filter !== 'object') continue
        const entry = filter as Record<string, unknown>
        const key = normalizeHidKey(entry.vendorId, entry.productId)
        if (key) hidKeys.add(key)
      }
      return {
        id: typeof item.id === 'string' ? item.id : '',
        displayName: typeof item.displayName === 'string' ? item.displayName : '',
        version: typeof item.version === 'string' ? item.version : '',
        kind: typeof item.kind === 'string' ? item.kind : '',
        enabled: item.enabled === true,
        source: typeof item.source === 'string' ? item.source : '',
        backendLoaded: item.backendLoaded === true,
        loadError: typeof item.loadError === 'string' ? item.loadError : null,
        conflicts: Array.isArray(item.conflicts)
          ? item.conflicts
              .filter((conflict): conflict is Record<string, unknown> => Boolean(conflict) && typeof conflict === 'object')
              .map((conflict) => ({
                type: typeof conflict.type === 'string' ? conflict.type : '',
                message: typeof conflict.message === 'string' ? conflict.message : '',
                relatedModuleIds: Array.isArray(conflict.relatedModuleIds)
                  ? conflict.relatedModuleIds.filter((value): value is string => typeof value === 'string')
                  : [],
              }))
          : [],
        hidKeys: [...hidKeys].sort(),
      }
    })
    .filter((item) => item.id)
}

function normalizeDevices(devices: unknown): DiagReport['devices'] {
  if (!Array.isArray(devices)) return []
  return devices
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      id: typeof item.id === 'string' ? item.id : '',
      name: typeof item.name === 'string' ? item.name : '',
      model: typeof item.model === 'string' ? item.model : '',
      kind: typeof item.kind === 'string' ? item.kind : '',
      vendorId: typeof item.vendorId === 'number' ? item.vendorId : 0,
      productId: typeof item.productId === 'number' ? item.productId : 0,
      connected: item.connected === true,
      connection: typeof item.connection === 'string' ? item.connection : '',
      firmware: typeof item.firmware === 'string' ? item.firmware : '',
      transport: typeof item.transport === 'string' ? item.transport : null,
      moduleId: typeof item.moduleId === 'string' ? item.moduleId : null,
    }))
    .filter((item) => item.id)
}

function normalizeIssues(issues: unknown): DiagReport['modules']['issues'] {
  if (!Array.isArray(issues)) return []
  return issues
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name : '',
      directory: typeof item.directory === 'string' ? item.directory : '',
      message: typeof item.message === 'string' ? item.message : '',
    }))
}

/** Read only the tail of a log file so a big HID/stream log never bloats the JSON report. */
async function readLogTail(
  filePath: string,
  maxBytes: number,
): Promise<{ lines: string[]; truncated: boolean }> {
  const info = await stat(filePath)
  const start = Math.max(0, info.size - maxBytes)
  const length = info.size - start
  if (length <= 0) return { lines: [], truncated: false }
  const handle = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, start)
    let text = buffer.subarray(0, bytesRead).toString('utf8')
    if (start > 0) {
      // Drop the first partial line when the file was cut mid-line.
      const firstNewline = text.indexOf('\n')
      if (firstNewline >= 0) text = text.slice(firstNewline + 1)
    }
    const lines = text
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)
      .slice(-LOG_TAIL_LINES)
      .map((line) => (line.length > LOG_LINE_CHARS ? `${line.slice(0, LOG_LINE_CHARS)}…` : line))
    return { lines, truncated: start > 0 }
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/** Read a whole log file for export; own loggers cap each file at 8 MB, 32 MB is a safety stop. */
async function readLogFull(
  filePath: string,
  maxBytes: number,
): Promise<{ content: string; contentTruncated: boolean }> {
  const info = await stat(filePath)
  const length = Math.min(info.size, maxBytes)
  if (length <= 0) return { content: '', contentTruncated: false }
  const handle = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, 0)
    return {
      content: buffer.subarray(0, bytesRead).toString('utf8'),
      contentTruncated: info.size > maxBytes,
    }
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/**
 * Persistent logs written outside the diagnostics module:
 *  - <userData>/logs/2inhub-YYYY-MM-DD.log (shell global main-process log)
 *  - <userData>/<module-data-dir>/logs/*.log (e.g. vgn-s99/logs/s99-hid-*.log)
 */
async function collectLogFiles(userDataDir: string, includeContent = false): Promise<DiagLogFile[]> {
  const roots: Array<{ kind: 'global' | 'module'; source: string; dir: string }> = [
    { kind: 'global', source: 'global', dir: join(userDataDir, 'logs') },
  ]
  try {
    for (const entry of await readdir(userDataDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'logs' || entry.name.startsWith('.')) continue
      const dir = join(userDataDir, entry.name, 'logs')
      if (existsSync(dir)) roots.push({ kind: 'module', source: entry.name, dir })
    }
  } catch {
    // No module folders yet; the global log root may still exist.
  }

  const candidates: Array<{
    root: { kind: 'global' | 'module'; source: string; dir: string }
    path: string
    size: number
    mtimeMs: number
  }> = []
  for (const root of roots) {
    let names: string[]
    try {
      names = await readdir(root.dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (!/\.log$/i.test(name)) continue
      const filePath = join(root.dir, name)
      try {
        const info = await stat(filePath)
        if (!info.isFile() || info.size <= 0) continue
        candidates.push({ root, path: filePath, size: info.size, mtimeMs: info.mtimeMs })
      } catch {
        // File rotated/removed between readdir and stat.
      }
    }
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)

  const files: DiagLogFile[] = []
  for (const candidate of candidates.slice(0, MAX_LOG_FILES)) {
    try {
      const tail = await readLogTail(candidate.path, LOG_TAIL_BYTES)
      const entry: DiagLogFile = {
        kind: candidate.root.kind,
        source: candidate.root.source,
        path: candidate.path,
        size: candidate.size,
        modifiedAt: new Date(candidate.mtimeMs).toISOString(),
        truncated: tail.truncated,
        lines: tail.lines,
      }
      if (includeContent) {
        const full = await readLogFull(candidate.path, LOG_EXPORT_MAX_BYTES)
        entry.content = full.content
        entry.contentTruncated = full.contentTruncated
      }
      files.push(entry)
    } catch {
      // Skip unreadable log files.
    }
  }
  return files
}

export async function activate(context: ModuleBackendContext): Promise<ModuleBackendExports> {
  if (context.moduleId !== DIAGNOSTICS_MODULE_ID) {
    console.warn(`[diagnostics] unexpected module id ${context.moduleId}`)
  }
  patchConsole()

  const diagnosticsDir = join(context.userDataDir, 'diagnostics')
  const latestPath = join(diagnosticsDir, 'latest.json')
  const workerPath = join(context.moduleDir, 'backend', 'diag-worker.cjs')
  const coordinationDir = join(context.userDataDir, 'device-coordination')
  const keyEvents: DiagKeyEvent[] = []
  let listening = false
  let lastReport: DiagReport | null = null

  const workerEnv: Record<string, string | undefined> = {
    // Empty env keeps host-provided values (mock transport etc.).
  }
  const worker = new WorkerClient(workerPath, workerEnv, (event) => {
    keyEvents.push(event)
    if (keyEvents.length > 120) keyEvents.splice(0, keyEvents.length - 120)
    context.emit('diagnostic.key', event)
  })

  const runWorkerInspect = async (
    vendorIds: number[],
    claims: DiagClaimEntry[],
  ): Promise<{ hid: DiagReport['hid']; probes: DiagProbeResult[] }> => {
    const reply = await worker.request({
      cmd: 'inspect',
      vendorIds,
      claims,
      coordinationDir,
    })
    if (reply.ok !== true) {
      return {
        hid: {
          skipped: true,
          skippedReason: 'worker-error',
          vendorIds,
          interfaces: [],
          error: typeof reply.message === 'string' ? reply.message : 'worker inspect failed',
        },
        probes: [],
      }
    }
    const hidRaw = (reply.hid && typeof reply.hid === 'object'
      ? reply.hid
      : {}) as Record<string, unknown>
    const interfaces: DiagHidInterface[] = []
    if (Array.isArray(hidRaw.interfaces)) {
      for (const item of hidRaw.interfaces) {
        if (!item || typeof item !== 'object') continue
        const entry = item as Record<string, unknown>
        if (typeof entry.path !== 'string') continue
        interfaces.push({
          path: entry.path,
          vendorId: typeof entry.vendorId === 'number' ? entry.vendorId : 0,
          productId: typeof entry.productId === 'number' ? entry.productId : 0,
          usagePage: typeof entry.usagePage === 'number' ? entry.usagePage : 0,
          usage: typeof entry.usage === 'number' ? entry.usage : 0,
          inputReportLength: typeof entry.inputReportLength === 'number' ? entry.inputReportLength : 0,
          outputReportLength: typeof entry.outputReportLength === 'number' ? entry.outputReportLength : 0,
          featureReportLength: typeof entry.featureReportLength === 'number' ? entry.featureReportLength : 0,
          productString: typeof entry.productString === 'string' ? entry.productString : null,
          manufacturer: typeof entry.manufacturer === 'string' ? entry.manufacturer : null,
          serialNumber: typeof entry.serialNumber === 'string' ? entry.serialNumber : null,
        })
      }
    }
    return {
      hid: {
        skipped: hidRaw.skipped === true,
        skippedReason: typeof hidRaw.skippedReason === 'string' ? hidRaw.skippedReason : null,
        vendorIds,
        interfaces,
        error: typeof hidRaw.error === 'string' ? hidRaw.error : null,
      },
      probes: normalizeProbeList(reply.probes),
    }
  }

  const commands = {
    async 'diagnostics.collect'(input?: unknown): Promise<DiagReport> {
      const snapshot = (input && typeof input === 'object' ? input : {}) as DiagnosticsSnapshotInput
      const disabled = await readDisabledList(context.userDataDir)
      const diskScan = await scanManifests(context, disabled)
      const coordination = await readCoordination(context.userDataDir)
      const shellModules = normalizeShellModules(snapshot.modules)
      const devices = normalizeDevices(snapshot.devices)
      const issues = normalizeIssues(snapshot.scanIssues)
      const vendorIds =
        diskScan.vendorIds.length > 0
          ? diskScan.vendorIds
          : FALLBACK_VENDOR_IDS
      let hid: DiagReport['hid'] = {
        skipped: true,
        skippedReason: 'not-run',
        vendorIds,
        interfaces: [],
        error: null,
      }
      let probes: DiagProbeResult[] = []
      try {
        const inspect = await runWorkerInspect(vendorIds, diskScan.claims)
        hid = inspect.hid
        probes = inspect.probes
      } catch (error) {
        hid = {
          skipped: true,
          skippedReason: 'worker-error',
          vendorIds,
          interfaces: [],
          error: errorMessage(error),
        }
      }

      const appInfoRaw =
        snapshot.appInfo && typeof snapshot.appInfo === 'object'
          ? (snapshot.appInfo as Record<string, unknown>)
          : {}
      const logFiles = await collectLogFiles(context.userDataDir)
      const report: DiagReport = {
        schema: DIAGNOSTICS_SCHEMA,
        generatedAt: new Date().toISOString(),
        app: {
          version: typeof appInfoRaw.version === 'string' ? appInfoRaw.version : app.getVersion(),
          electron:
            typeof appInfoRaw.electron === 'string' ? appInfoRaw.electron : process.versions.electron ?? '',
          chrome:
            typeof appInfoRaw.chrome === 'string' ? appInfoRaw.chrome : process.versions.chrome ?? '',
          node: typeof appInfoRaw.node === 'string' ? appInfoRaw.node : process.versions.node ?? '',
          platform:
            typeof appInfoRaw.platform === 'string' ? appInfoRaw.platform : process.platform,
          arch: process.arch,
          osRelease: process.getSystemVersion?.() ?? '',
          isPackaged: context.isPackaged,
          appPath: context.appPath,
          resourcesDir: context.resourcesDir,
          modulesDir: context.modulesDir,
          repoRoot: context.repoRoot,
          userDataDir: context.userDataDir,
          env: {
            TWOINHUB_TRANSPORT: runtimeEnv()['TWOINHUB_TRANSPORT'] ?? null,
            BECODING_TRANSPORT: runtimeEnv()['BECODING_TRANSPORT'] ?? null,
            TWOINHUB_DIAGNOSTICS_HID: runtimeEnv()['TWOINHUB_DIAGNOSTICS_HID'] ?? null,
            TWOINHUB_USER_DATA: runtimeEnv()['TWOINHUB_USER_DATA'] ?? null,
            TWOINHUB_MODULE_ID: runtimeEnv()['TWOINHUB_MODULE_ID'] ?? null,
            TWOINHUB_DEVICE_COORDINATION_DIR:
              runtimeEnv()['TWOINHUB_DEVICE_COORDINATION_DIR'] ?? null,
            TWOINHUB_G5_TRACE: runtimeEnv()['TWOINHUB_G5_TRACE'] ?? null,
          },
        },
        modules: {
          shell: shellModules,
          disk: diskScan.disk,
          disabled,
          issues: [...issues, ...diskScan.errors.map((message) => ({ name: 'scan', directory: '', message }))],
        },
        coordination,
        devices,
        hid,
        identityProbes: probes,
        inputTest: {
          listening,
          events: [...keyEvents],
        },
        mainLogs: [...logBuffer],
        logs: {
          globalDir: join(context.userDataDir, 'logs'),
          files: logFiles,
        },
        savedPath: null,
        saveError: null,
      }

      try {
        await mkdir(diagnosticsDir, { recursive: true })
        await writeFile(latestPath, JSON.stringify(report, null, 2), 'utf8')
        report.savedPath = latestPath
      } catch (error) {
        report.saveError = errorMessage(error)
      }
      lastReport = report
      return report
    },

    async 'diagnostics.export'(): Promise<DiagExportResult> {
      if (!lastReport) {
        return { ok: false, message: '请先运行一次诊断' }
      }
      try {
        await mkdir(diagnosticsDir, { recursive: true })
        const defaultPath = join(diagnosticsDir, `2inhub-diagnostics-${nowStamp()}.json`)
        const result = await dialog.showSaveDialog({
          title: '导出诊断文件',
          defaultPath,
          filters: [{ name: '2InHub 诊断 JSON (*.json)', extensions: ['json'] }],
        })
        if (result.canceled || !result.filePath) return { ok: false, canceled: true }
        // Re-read logs at export time so nothing written after the UI collection is missed,
        // and attach each file's complete content (own loggers cap files at 8 MB).
        let exportLogFiles = lastReport.logs.files
        try {
          exportLogFiles = await collectLogFiles(context.userDataDir, true)
        } catch {
          // Fall back to the tail-only files captured during diagnostics.collect.
        }
        const exported: DiagReport = {
          ...lastReport,
          generatedAt: new Date().toISOString(),
          logs: { ...lastReport.logs, files: exportLogFiles },
        }
        await writeFile(result.filePath, JSON.stringify(exported, null, 2), 'utf8')
        return { ok: true, path: result.filePath }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },

    async 'diagnostics.query'(): Promise<DiagQueryResponse> {
      try {
        const disabled = await readDisabledList(context.userDataDir)
        const diskScan = await scanManifests(context, disabled)
        const vendorIds = diskScan.vendorIds.length > 0 ? diskScan.vendorIds : FALLBACK_VENDOR_IDS
        const g5Models = await loadG5Models(diskScan.disk)
        const reply = await worker.request(
          {
            cmd: 'query',
            vendorIds,
            claims: diskScan.claims,
            coordinationDir,
            g5Models,
          },
          QUERY_TIMEOUT_MS,
        )
        if (reply.ok !== true) {
          return {
            ok: false,
            generatedAt: new Date().toISOString(),
            results: [],
            message: typeof reply.message === 'string' ? reply.message : 'worker query failed',
          }
        }
        const query = normalizeQueryResponse(reply.query)
        // Append every safe query result (including raw config hex, keymap tables
        // and decoded slots) to <userData>/diagnostics/queries.jsonl for later
        // analysis; the compact console summary also lands in the global daily log.
        try {
          await mkdir(diagnosticsDir, { recursive: true })
          const logFile = join(diagnosticsDir, 'queries.jsonl')
          const line = JSON.stringify({ generatedAt: query.generatedAt, results: query.results }) + '\n'
          await appendQueryLog(logFile, line)
        } catch (error) {
          console.warn(`[diagnostics] query log write failed: ${errorMessage(error)}`)
        }
        console.info(
          `[diagnostics] query results=${query.results.length}` +
            query.results
              .map(
                (result) =>
                  ` ${result.hidKey}/${result.channel}:${result.status}` +
                  (result.identity?.psd ? ` psd=${result.identity.psd}` : '') +
                  (result.keymap ? ` keymap=${result.keymap.layers.filter((layer) => layer.ok).length}/4` : ''),
              )
              .join(''),
        )
        return query
      } catch (error) {
        return {
          ok: false,
          generatedAt: new Date().toISOString(),
          results: [],
          message: errorMessage(error),
        }
      }
    },

    async 'diagnostics.openDirectory'(): Promise<boolean> {
      await mkdir(diagnosticsDir, { recursive: true })
      const failure = await shell.openPath(diagnosticsDir)
      if (failure) throw new Error(failure)
      return true
    },

    async 'diagnostics.openLogDirectory'(): Promise<boolean> {
      const globalDir = join(context.userDataDir, 'logs')
      await mkdir(globalDir, { recursive: true })
      const failure = await shell.openPath(globalDir)
      if (failure) throw new Error(failure)
      return true
    },

    async 'diagnostics.listenStart'(): Promise<DiagListenResult> {
      try {
        const reply = await worker.request({ cmd: 'listen_start' }, 6000)
        const ok = reply.ok === true
        listening = ok
        return { ok, message: typeof reply.message === 'string' ? reply.message : ok ? '按键听测已开始' : '无法开始按键听测' }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },

    async 'diagnostics.listenStop'(): Promise<DiagListenResult> {
      try {
        const reply = await worker.request({ cmd: 'listen_stop' }, 4000)
        listening = false
        return { ok: reply.ok === true, message: typeof reply.message === 'string' ? reply.message : '按键听测已停止' }
      } catch (error) {
        listening = false
        return { ok: false, message: errorMessage(error) }
      }
    },

    async 'diagnostics.keyEvents'(): Promise<DiagKeyEvent[]> {
      return [...keyEvents]
    },

    async 'diagnostics.clearKeys'(): Promise<true> {
      keyEvents.length = 0
      return true
    },
  }

  return {
    commands,
    dispose: async () => {
      listening = false
      worker.dispose()
      restoreConsole()
    },
  }
}
