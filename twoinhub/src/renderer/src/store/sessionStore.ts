import { useSyncExternalStore } from 'react'

import type { DeviceInfo } from '@shared/device'
import type { AppInfo } from '@shared/ipc'

import { api } from '@/shared/bridge'

import { getWorkspaceModule } from './moduleStore'
import { toast } from './toast'

export type HomeViewMode = 'large' | 'compact'

export type AppPage = 'home' | 'workspace' | 'theme' | 'modules' | 'settings' | 'diagnostics'

export type SettingsCategory = 'general' | 'notifications' | 'about'

export interface SessionState {
  ready: boolean
  loading: boolean
  refreshing: boolean
  appInfo: AppInfo | null
  devices: DeviceInfo[]
  device: DeviceInfo | null
  error: string | null
  viewMode: HomeViewMode
  selectedDeviceId: string | null
  page: AppPage
  settingsCategory: SettingsCategory
}

const VIEW_MODE_KEY = 'twoinhub.home.viewMode'

function readViewMode(): HomeViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === 'compact' ? 'compact' : 'large'
  } catch {
    return 'large'
  }
}

function writeViewMode(mode: HomeViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode)
  } catch {
    // ignore storage failures
  }
}

let state: SessionState = {
  ready: false,
  loading: false,
  refreshing: false,
  appInfo: null,
  devices: [],
  device: null,
  error: null,
  viewMode: 'large',
  selectedDeviceId: null,
  page: 'home',
  settingsCategory: 'general',
}

const listeners = new Set<() => void>()
let initialized = false
type NavigationGuard = {
  isDirty: () => boolean
  /** Called instead of navigating; the page shows a save/discard dialog and later runs proceed(). */
  onBlocked: (proceed: () => void) => void
}
let navigationGuard: NavigationGuard | null = null

/** Register a page-level unsaved-changes guard. Returns an unregister function. */
export function setNavigationGuard(guard: NavigationGuard): () => void {
  navigationGuard = guard
  return () => {
    if (navigationGuard === guard) navigationGuard = null
  }
}

function guardNavigation(proceed: () => void): void {
  const guard = navigationGuard
  if (guard && guard.isDirty()) {
    guard.onBlocked(proceed)
    return
  }
  proceed()
}
/** Incremented by device pushes / newer loads so stale async responses are ignored. */
let deviceEpoch = 0
let unsubscribeDevices: (() => void) | null = null
type SubPage = 'theme' | 'modules' | 'settings' | 'diagnostics'
/** Page that opened each sub-page, so Back returns to the exact previous place
 *  (workspace, the settings-center tab you came from, or home) instead of always home. */
const subPageReturn: Record<SubPage, AppPage> = {
  theme: 'home',
  modules: 'home',
  settings: 'home',
  diagnostics: 'home',
}

function enterSubPage(page: SubPage): void {
  if (state.page === page) return
  // The settings-center tabs (theme / modules / settings) are siblings, so switching
  // between them keeps the original return target instead of building a tab history.
  const isCenterPage = (value: AppPage): value is SubPage =>
    value === 'theme' || value === 'modules' || value === 'settings'
  if (isCenterPage(state.page) && isCenterPage(page)) {
    subPageReturn[page] = subPageReturn[state.page]
  } else {
    subPageReturn[page] = state.page
  }
}

function leaveSubPage(page: SubPage): void {
  if (state.page !== page) return
  const target = subPageReturn[page] === 'workspace' && !getWorkspaceModule() ? 'home' : subPageReturn[page]
  guardNavigation(() => {
    subPageReturn[page] = 'home'
    setState({ page: target })
  })
}

function setState(patch: Partial<SessionState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getSessionState(): SessionState {
  return state
}

export function useSession(): SessionState {
  return useSyncExternalStore(subscribeSession, getSessionState, getSessionState)
}

function pickDevice(devices: DeviceInfo[], preferredId?: string | null): DeviceInfo | null {
  if (preferredId) {
    const preferred = devices.find((item) => item.id === preferredId)
    if (preferred) return preferred
  }
  return (
    devices.find((item) => item.kind === 'keyboard' && item.connected) ||
    devices.find((item) => item.kind === 'keyboard') ||
    devices[0] ||
    null
  )
}

async function loadSession(userInitiated: boolean): Promise<void> {
  const epoch = ++deviceEpoch
  setState(userInitiated ? { refreshing: true, error: null } : { loading: true, error: null })
  try {
    const [appInfo, devices] = await Promise.all([api.app.info(), api.device.listAll()])
    if (epoch !== deviceEpoch) {
      // A newer device push or refresh happened while this request was in flight;
      // keep the newer device list and only mark loading as finished.
      setState({ ready: true, loading: false, refreshing: false, appInfo })
      return
    }
    const device = pickDevice(devices, state.selectedDeviceId)

    setState({
      ready: true,
      loading: false,
      refreshing: false,
      appInfo,
      devices,
      device,
      selectedDeviceId: device?.id ?? null,
    })

    if (userInitiated) {
      toast(device ? `设备已刷新 · ${device.name}` : '已刷新 · 没有找到目前支持的设备', 'success')
    }
  } catch (error) {
    if (epoch !== deviceEpoch) return
    const message = error instanceof Error ? error.message : String(error)
    setState({
      ready: true,
      loading: false,
      refreshing: false,
      error: message,
    })
    if (userInitiated) toast(`刷新失败：${message}`, 'error')
  }
}

export function initSession(): void {
  if (initialized) return
  initialized = true
  state = { ...state, viewMode: readViewMode() }

  unsubscribeDevices = api.device.onChangedAll((devices) => {
    deviceEpoch += 1
    const device = pickDevice(devices, state.selectedDeviceId)
    setState({
      devices,
      device,
      selectedDeviceId: device?.id ?? null,
    })
  })

  void loadSession(false)
}

export function refreshSession(): void {
  if (state.refreshing) return
  void loadSession(true)
}

/** Re-reads the aggregate device list without showing a page-level loading state. */
export async function syncSessionDevices(): Promise<void> {
  const epoch = deviceEpoch
  try {
    const devices = await api.device.listAll()
    if (epoch !== deviceEpoch) return
    deviceEpoch += 1
    const device = pickDevice(devices, state.selectedDeviceId)
    setState({
      devices,
      device,
      selectedDeviceId: device?.id ?? null,
      error: null,
    })
  } catch (error) {
    if (epoch !== deviceEpoch) return
    const message = error instanceof Error ? error.message : String(error)
    setState({ error: message })
  }
}

export function setViewMode(mode: HomeViewMode): void {
  if (state.viewMode === mode) return
  writeViewMode(mode)
  setState({ viewMode: mode })
}

export function selectDevice(deviceId: string): void {
  const device = state.devices.find((item) => item.id === deviceId) ?? null
  if (!device) return
  setState({ device, selectedDeviceId: device.id })
}

export function openWorkspace(): void {
  if (!state.device || !state.device.connected) {
    toast('设备未连接，无法进入配置', 'error')
    return
  }
  guardNavigation(() => setState({ page: 'workspace' }))
}

export function goHome(): void {
  if (state.page === 'home') return
  guardNavigation(() => setState({ page: 'home' }))
}

/** Back button default: sub-pages opened from a workspace return there; otherwise home. */
export function goBack(): void {
  if (state.page === 'theme' || state.page === 'modules' || state.page === 'settings' || state.page === 'diagnostics') {
    leaveSubPage(state.page)
    return
  }
  goHome()
}

/** App-level appearance settings: returns to the workspace when opened from there, else home. */
export function openThemePage(): void {
  if (state.page === 'theme') return
  enterSubPage('theme')
  guardNavigation(() => setState({ page: 'theme' }))
}

export function closeThemePage(): void {
  leaveSubPage('theme')
}

/** Module configuration page. */
export function openModulesPage(): void {
  if (state.page === 'modules') return
  enterSubPage('modules')
  guardNavigation(() => setState({ page: 'modules' }))
}

export function closeModulesPage(): void {
  leaveSubPage('modules')
}

/** Global settings page. */
export function openSettingsPage(): void {
  if (state.page === 'settings') return
  enterSubPage('settings')
  guardNavigation(() => setState({ page: 'settings', settingsCategory: 'general' }))
}

export function openSettingsCategory(category: SettingsCategory): void {
  if (state.page === 'settings') {
    if (state.settingsCategory !== category) setState({ settingsCategory: category })
    return
  }
  enterSubPage('settings')
  guardNavigation(() => setState({ page: 'settings', settingsCategory: category }))
}

export function setSettingsCategory(category: SettingsCategory): void {
  if (state.settingsCategory === category) return
  setState({ settingsCategory: category })
}

export function closeSettingsPage(): void {
  leaveSubPage('settings')
}

/** Device diagnostics page. */
export function openDiagnosticsPage(): void {
  if (state.page === 'diagnostics') return
  enterSubPage('diagnostics')
  guardNavigation(() => setState({ page: 'diagnostics' }))
}

export function closeDiagnosticsPage(): void {
  leaveSubPage('diagnostics')
}

export function disposeSession(): void {
  unsubscribeDevices?.()
  unsubscribeDevices = null
}