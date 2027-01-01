/** Module descriptors shared between the driver shell and loaded feature modules. */

export interface ModuleSkin {
  name: string
  color: string
  img: string
  blurb: string
  /** Optional display name used while this appearance is selected (e.g. K87 vs K87Pro). */
  deviceName?: string
}

export interface ModuleFrontend {
  /** URL served through the `2inhub-module://` protocol. */
  entryUrl: string
  styleUrl: string | null
}

export interface ModuleHidFilter {
  vendorId: string
  productId: string
  usagePage?: string
  usage?: string
  role?: string
  required: boolean
}

export type ModuleSource = 'bundled' | 'user'

export interface ModuleImportResult {
  canceled: boolean
  needsConfirm?: boolean
  filePath?: string
  moduleId?: string
  displayName?: string
  existingVersion?: string
  newVersion?: string
  updated?: boolean
  module?: ModuleDescriptor
  modules: ModuleDescriptor[]
}

export interface ModuleConflict {
  type: 'hid' | 'workspace'
  message: string
  relatedModuleIds: string[]
}

export interface ModuleScanIssue {
  name: string
  directory: string
  message: string
}

export interface ModuleDetailItem {
  label: string
  value: string
  tags?: string[]
}

export interface ModuleOpenSourceItem {
  /** Project or library name. */
  name: string
  /** SPDX-style license identifier (e.g. MIT, ISC, BSD-3-Clause). */
  license: string
  /** Copyright notice required by the license. */
  copyright?: string
  /** Optional attribution note (e.g. derived icons or bundled notices). */
  note?: string
  /** Optional project or license URL. */
  url?: string
}

export interface ModuleDescriptor {
  id: string
  displayName: string
  description: string
  version: string
  kind: string
  capabilities: string[]
  enabled: boolean
  frontend: ModuleFrontend | null
  skins: ModuleSkin[]
  defaultSkinIndex: number
  /** Family modules: per-model skins (keyed by device.model) for home cards / orb popover. */
  skinsByModel?: Record<string, ModuleSkin[]>
  defaultSkinIndexByModel?: Record<string, number>
  /** Bundled with the driver, or installed from a user-imported archive. */
  source: ModuleSource
  /** Manifest/runtime details shown in the shell's module configuration page. */
  sdk: string
  permissions: string[]
  capabilityDetails: ModuleDetailItem[]
  details: ModuleDetailItem[]
  /** Open-source components referenced by this module (manifest: openSource). */
  openSource: ModuleOpenSourceItem[]
  hidFilters: ModuleHidFilter[]
  entryAssembly: string | null
  entryType: string | null
  directory: string
  hasBackend: boolean
  backendLoaded: boolean
  loadError: string | null
  /** A user-imported copy of this id is overriding a bundled module. */
  overridesBundled: boolean
  /** Runtime conflicts with other enabled modules (HID overlap / duplicate workspace). */
  conflicts: ModuleConflict[]
}

export interface ModuleBackendContext {
  moduleId: string
  moduleDir: string
  userDataDir: string
  appPath: string
  resourcesDir: string
  modulesDir: string
  repoRoot: string
  isPackaged: boolean
  emit: (event: string, payload: unknown) => void
  emitDeviceChanged: (devices: import('./device').DeviceInfo[]) => void
}

export interface ModuleBackendDeviceProvider {
  list: () => Promise<import('./device').DeviceInfo[]>
  refresh: () => Promise<import('./device').DeviceInfo[]>
  setConnected: (deviceId: string, connected: boolean) => Promise<import('./device').DeviceInfo[]>
}

export type ModuleCommandHandler = (...args: unknown[]) => unknown

/** Generic module command names shared by the shell and every keyboard module backend. */
export const BACKGROUND_STATE_COMMAND = 'lighting.backgroundState'
export const BACKGROUND_STOP_COMMAND = 'lighting.backgroundStop'

/** Shape returned by a feature module's backend entry (`activate(context)`). */
export interface ModuleBackendExports {
  commands?: Record<string, ModuleCommandHandler>
  /** Optional device list provider consumed by the driver home page. */
  device?: ModuleBackendDeviceProvider
  dispose?: () => Promise<void> | void
}

export interface ModuleEventMessage {
  moduleId: string
  event: string
  payload: unknown
}

