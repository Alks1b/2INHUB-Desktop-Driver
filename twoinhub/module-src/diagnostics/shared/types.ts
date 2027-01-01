/**
 * Shared report shapes for the read-only diagnostics module (backend, worker, UI).
 * Nothing here is allowed to mutate a device, module or config file.
 */

export const DIAGNOSTICS_MODULE_ID = 'twoinhub.diagnostics'
export const DIAGNOSTICS_SCHEMA = 'twoinhub.diagnostics.v1'

export interface DiagLogEntry {
  at: string
  level: 'log' | 'info' | 'warn' | 'error' | 'worker'
  text: string
}

export interface DiagLogFile {
  kind: 'global' | 'module'
  /** 'global' for the app main log, or the module data folder name (e.g. vgn-s99). */
  source: string
  path: string
  size: number
  modifiedAt: string
  truncated: boolean
  /** Tail lines (already clipped; never the whole 8 MB file). */
  lines: string[]
  /** Full log text; populated only in exported diagnostic JSON. */
  content?: string
  /** True when content hit the 32 MB export safety cap and is incomplete. */
  contentTruncated?: boolean
}

export interface DiagHidInterface {
  path: string
  vendorId: number
  productId: number
  usagePage: number
  usage: number
  inputReportLength: number
  outputReportLength: number
  featureReportLength: number
  productString: string | null
  manufacturer: string | null
  serialNumber: string | null
}

export interface DiagClaimEntry {
  moduleId: string
  scheme: string | null
  token: string
}

export interface DiagProbeOwner {
  pid?: number
  moduleId?: string
  expiresAt?: number
}

export interface DiagProbeResult {
  hidKey: string
  vendorId: number
  productId: number
  channel: 'wired' | 'wireless' | 'unknown'
  path: string
  probe: 'g5-psd' | 's99-version' | 'none'
  status: 'identity' | 'ok' | 'unknown' | 'skipped' | 'error'
  reason?: string
  expected?: string[]
  claims?: DiagClaimEntry[]
  observed?: string | null
  rawHex?: string | null
  trace?: string[]
  matchedModules?: string[]
  version?: string
  owner?: DiagProbeOwner
}

/** Safe read-only (GET-only) device query results for 258A-family devices. */
export interface DiagQuerySlot {
  slot: number
  code: string
  keyLabel: string
  category: string
  target: string
  label: string
  changed: boolean
}

export interface DiagQueryLayer {
  layer: number
  ok: boolean
  tableHex?: string
  slotCount?: number
  slots?: DiagQuerySlot[]
  reason?: string
}

export interface DiagQueryIdentity {
  ok: boolean
  psd?: string
  rawHex?: string
  reason?: string
}

export interface DiagQueryConfig {
  ok: boolean
  length?: number
  hex?: string
  tailValid?: boolean
  reason?: string
}

export interface DiagQueryBattery {
  ok: boolean
  percent?: number | null
  charging?: boolean
  state?: string
  flags?: number
  rawHex?: string
  reason?: string
}

export interface DiagQueryKeymap {
  ok: boolean
  layers: DiagQueryLayer[]
  reason?: string
}

export interface DiagQueryResult {
  hidKey: string
  vendorId: number
  productId: number
  channel: 'wired' | 'wireless' | 'unknown'
  family: 'g5' | 'k98pro' | 'unknown'
  path: string
  modelId: string | null
  modelName: string | null
  status: 'ok' | 'partial' | 'skipped' | 'error'
  reason?: string
  owner?: DiagProbeOwner
  identity?: DiagQueryIdentity
  config?: DiagQueryConfig
  battery?: DiagQueryBattery
  keymap?: DiagQueryKeymap
  trace?: string[]
}

export interface DiagQueryResponse {
  ok: boolean
  generatedAt: string
  results: DiagQueryResult[]
  skipped?: boolean
  skippedReason?: string
  message?: string
}

export interface DiagKeyEvent {
  name: string
  down: boolean
  at: number
}

export interface DiagLeaseRecord {
  file: string
  pid: number | null
  moduleId: string | null
  expiresAt: number | null
  held: boolean
  hasToken: boolean
}

export interface DiagPolicySummary {
  present: boolean
  valid: boolean
  generation: number | null
  modules: Array<{
    id: string
    hidKeys: string[]
    hasIdentification: boolean
    claimKeys: string[]
  }>
  error: string | null
}

export interface DiagCoordination {
  policy: DiagPolicySummary
  leases: DiagLeaseRecord[]
  leasesError: string | null
}

export interface DiagModuleDiskEntry {
  id: string
  directory: string
  source: 'bundled' | 'user'
  manifestPath: string
  version: string
  kind: string
  enabled: boolean
  manifestEnabled: boolean
  effectiveEnabled: boolean
  hidKeys: string[]
  hidFilters: Array<Record<string, unknown>>
  identification: {
    declared: boolean
    valid: boolean
    scheme: string | null
    claims: Record<string, string[]>
    errors: string[]
  }
  frontendEntry: string | null
  frontendExists: boolean
  backendEntry: string | null
  backendExists: boolean
  error: string | null
}

export interface DiagReport {
  schema: typeof DIAGNOSTICS_SCHEMA
  generatedAt: string
  app: {
    version: string
    electron: string
    chrome: string
    node: string
    platform: string
    arch: string
    osRelease: string
    isPackaged: boolean
    appPath: string
    resourcesDir: string
    modulesDir: string
    repoRoot: string
    userDataDir: string
    env: Record<string, string | null>
  }
  modules: {
    shell: Array<{
      id: string
      displayName: string
      version: string
      kind: string
      enabled: boolean
      source: string
      backendLoaded: boolean
      loadError: string | null
      conflicts: Array<{ type: string; message: string; relatedModuleIds: string[] }>
      hidKeys: string[]
    }>
    disk: DiagModuleDiskEntry[]
    disabled: string[]
    issues: Array<{ name: string; directory: string; message: string }>
  }
  coordination: DiagCoordination
  devices: Array<{
    id: string
    name: string
    model: string
    kind: string
    vendorId: number
    productId: number
    connected: boolean
    connection: string
    firmware: string
    transport: string | null
    moduleId: string | null
  }>
  hid: {
    skipped: boolean
    skippedReason: string | null
    vendorIds: number[]
    interfaces: DiagHidInterface[]
    error: string | null
  }
  identityProbes: DiagProbeResult[]
  inputTest: {
    listening: boolean
    events: DiagKeyEvent[]
  }
  mainLogs: DiagLogEntry[]
  logs: {
    globalDir: string
    files: DiagLogFile[]
  }
  savedPath: string | null
  saveError: string | null
}

export interface DiagnosticsSnapshotInput {
  appInfo?: unknown
  modules?: unknown[]
  devices?: unknown[]
  scanIssues?: unknown[]
}

export interface DiagExportResult {
  ok: boolean
  canceled?: boolean
  path?: string
  message?: string
}

export interface DiagListenResult {
  ok: boolean
  message: string
}
