import { useSyncExternalStore } from 'react'

import type { ModuleDescriptor, ModuleScanIssue } from '@shared/module'

import { api } from '@/shared/bridge'

export const HOME_SKIN_EVENT = 'twoinhub:home-skin'
const SKIN_STORAGE_PREFIX = 'twoinhub.home.skin.'

export function readCachedSkinIndex(deviceId: string | null): number | null {
  if (!deviceId) return null
  try {
    const raw = localStorage.getItem(`${SKIN_STORAGE_PREFIX}${deviceId}`)
    if (raw === null) return null
    const value = Number(raw)
    return Number.isInteger(value) && value >= 0 ? value : null
  } catch {
    return null
  }
}

export function writeCachedSkinIndex(deviceId: string, index: number): void {
  try {
    localStorage.setItem(`${SKIN_STORAGE_PREFIX}${deviceId}`, String(index))
  } catch {
    // ignore storage failures
  }
}

/** Device display name overridden by the currently selected appearance skin (e.g. K87 vs K87Pro). */
export function displayNameForDevice(
  device: import('@shared/device').DeviceInfo,
  skin: import('@shared/module').ModuleSkin | null | undefined,
): string {
  const name = skin?.deviceName?.trim()
  return name || device.name
}

export interface ModulesState {
  loaded: boolean
  loading: boolean
  modules: ModuleDescriptor[]
  issues: ModuleScanIssue[]
  error: string | null
}

let state: ModulesState = {
  loaded: false,
  loading: false,
  modules: [],
  issues: [],
  error: null,
}
const listeners = new Set<() => void>()
let initPromise: Promise<void> | null = null
let unsubscribeModuleChanges: (() => void) | null = null

function setState(patch: Partial<ModulesState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function subscribeModules(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getModulesState(): ModulesState {
  return state
}

export function useModules(): ModulesState {
  return useSyncExternalStore(subscribeModules, getModulesState, getModulesState)
}

export function initModules(): void {
  if (initPromise) return
  if (!unsubscribeModuleChanges) {
    unsubscribeModuleChanges = api.module.onChanged((modules) => {
      setState({ loaded: true, loading: false, modules, error: null })
    })
  }
  setState({ loading: true, error: null })
  initPromise = Promise.all([
    api.module.list(),
    api.module.diagnostics().catch(() => [] as ModuleScanIssue[]),
  ])
    .then(([modules, issues]) => {
      setState({ loaded: true, loading: false, modules, issues, error: null })
    })
    .catch((error: unknown) => {
      setState({
        loaded: true,
        loading: false,
        error: errorMessage(error),
      })
    })
}

export async function setModuleEnabled(
  moduleId: string,
  enabled: boolean,
): Promise<ModuleDescriptor[]> {
  const modules = await api.module.setEnabled(moduleId, enabled)
  setState({ loaded: true, loading: false, modules, error: null })
  return modules
}

export function applyModules(modules: ModuleDescriptor[]): void {
  setState({ loaded: true, loading: false, modules, error: null })
}

export async function uninstallModule(moduleId: string): Promise<ModuleDescriptor[]> {
  const modules = await api.module.uninstall(moduleId)
  const issues = await api.module.diagnostics().catch(() => state.issues)
  setState({ loaded: true, loading: false, modules, issues, error: null })
  return modules
}

export async function refreshModuleDiagnostics(): Promise<ModuleScanIssue[]> {
  const issues = await api.module.diagnostics()
  setState({ issues })
  return issues
}

export async function reloadModules(): Promise<ModuleDescriptor[]> {
  setState({ loading: true, error: null })
  try {
    const modules = await api.module.reload()
    const issues = await api.module.diagnostics().catch(() => state.issues)
    setState({ loaded: true, loading: false, modules, issues, error: null })
    return modules
  } catch (error) {
    const message = errorMessage(error)
    setState({ loading: false, error: message })
    throw error
  }
}

/** Whether a module kind provides a device configuration workspace (keyboards or mice). */
function supportsWorkspace(kind: string): boolean {
  return kind === 'keyboard' || kind === 'mouse'
}

/** The active workspace provider: an enabled keyboard or mouse module with a frontend bundle. */
export function pickWorkspaceModule(modules: ModuleDescriptor[]): ModuleDescriptor | null {
  return modules.find((item) => item.enabled && supportsWorkspace(item.kind) && item.frontend) ?? null
}

/** The diagnostics module: an enabled diagnostic module with a frontend bundle. */
export function pickDiagnosticModule(modules: ModuleDescriptor[]): ModuleDescriptor | null {
  return modules.find((item) => item.enabled && item.kind === 'diagnostic' && item.frontend) ?? null
}

/** Pick the model-appropriate skins list for a device (family modules declare per-model skins). */
export function skinsForDevice(
  owner: ModuleDescriptor | null | undefined,
  device: import('@shared/device').DeviceInfo | null | undefined,
): { skins: import('@shared/module').ModuleSkin[]; defaultSkinIndex: number } {
  if (!owner) return { skins: [], defaultSkinIndex: 0 }
  const model = device?.model ?? ''
  const byModel = owner.skinsByModel ?? {}
  const exact = byModel[model]
  if (exact && exact.length > 0) {
    return {
      skins: exact,
      defaultSkinIndex: owner.defaultSkinIndexByModel?.[model] ?? 0,
    }
  }
  // Prefix/suffix match: e.g. device.model 'lingbao-k98' vs key 'k98'
  const lower = model.toLowerCase()
  for (const [key, list] of Object.entries(byModel)) {
    if (list.length === 0) continue
    if (lower === key || lower.endsWith(`-${key}`) || lower.endsWith(`_${key}`)) {
      return { skins: list, defaultSkinIndex: owner.defaultSkinIndexByModel?.[key] ?? 0 }
    }
  }
  return { skins: owner.skins, defaultSkinIndex: owner.defaultSkinIndex ?? 0 }
}

/** Prefer the module that owns the selected device, falling back to the first workspace module. */
export function pickWorkspaceModuleForDevice(
  modules: ModuleDescriptor[],
  device: import('@shared/device').DeviceInfo | null,
): ModuleDescriptor | null {
  if (device?.moduleId) {
    const owner = modules.find(
      (item) =>
        item.id === device.moduleId &&
        item.enabled &&
        supportsWorkspace(item.kind) &&
        item.frontend,
    )
    if (owner) return owner
  }
  return pickWorkspaceModule(modules)
}

export function getWorkspaceModule(): ModuleDescriptor | null {
  return pickWorkspaceModule(state.modules)
}
