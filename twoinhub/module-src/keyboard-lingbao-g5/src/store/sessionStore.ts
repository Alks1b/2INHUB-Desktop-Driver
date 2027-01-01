import { useSyncExternalStore } from 'react'

import { normalizeSettingsConfig, type DeviceConfig, type KeyBinding, type LightingConfig, type RemapProfile, type SettingsConfig } from '@shared/config'
import type { ApplyResult, DeviceInfo } from '@shared/device'
import type { AppInfo } from '@shared/ipc'

import { serializeLayerBindings } from '@/data/keymapPayload'
import { setActiveModelFromDeviceModel, setActiveModelKey, activeModelKeyValue } from '@/data/catalog'
import { keyIdForKeyLabel, selfBindingForKeyId } from '@/data/remap'
import { api } from '@/shared/bridge'

import { toast } from './toast'

export type HomeViewMode = 'large' | 'compact'

export type AppPage = 'home' | 'workspace' | 'theme'

export type WorkspaceSection = 'lighting' | 'remap' | 'macro' | 'settings'

export interface SessionState {
  ready: boolean
  loading: boolean
  refreshing: boolean
  appInfo: AppInfo | null
  devices: DeviceInfo[]
  device: DeviceInfo | null
  config: DeviceConfig | null
  error: string | null
  viewMode: HomeViewMode
  selectedDeviceId: string | null
  syncedAt: string | null
  page: AppPage
  workspaceSection: WorkspaceSection
  /** Set by 按键指派「宏」when jumping to edit a macro. */
  macroFocusId: string | null
  writing: boolean
  /** Active keyboard model key (merged family module: k75/k87/k98/mk75). */
  modelKey: string
}

const VIEW_MODE_KEY = 'twoinhub.home.viewMode'
export const DEFAULT_SKIN_INDEX = 0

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
  config: null,
  error: null,
  viewMode: 'large',
  selectedDeviceId: null,
  syncedAt: null,
  page: 'home',
  workspaceSection: 'lighting',
  macroFocusId: null,
  writing: false,
  modelKey: activeModelKeyValue(),
}

const listeners = new Set<() => void>()
let initialized = false
let unsubscribeDevices: (() => void) | null = null
let onShellSelect: ((event: Event) => void) | null = null
let themeReturnPage: AppPage = 'home'

function setState(patch: Partial<SessionState>): void {
  const nextDevice = patch.device !== undefined ? patch.device : state.device
  const modelKey = nextDevice ? setActiveModelFromDeviceModel(nextDevice.model) : undefined
  if (modelKey) setActiveModelKey(modelKey)
  state = { ...state, ...patch, ...(modelKey ? { modelKey } : {}) }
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

function shellSelectedDeviceId(): string | null {
  try {
    const root = document.querySelector<HTMLElement>('.workspace-root')
    const id = root?.dataset.selectedDeviceId ?? ''
    return id || null
  } catch {
    return null
  }
}

function pickDevice(devices: DeviceInfo[], preferredId?: string | null): DeviceInfo | null {
  if (preferredId) {
    const preferred = devices.find((item) => item.id === preferredId)
    if (preferred) return preferred
  }
  const shellSelected = shellSelectedDeviceId()
  if (shellSelected) {
    const preferred = devices.find((item) => item.id === shellSelected)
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
  configReadSeq++
  setState(userInitiated ? { refreshing: true, error: null } : { loading: true, error: null })
  try {
    const [appInfo, devices] = await Promise.all([api.app.info(), api.device.list()])
    const device = pickDevice(devices, state.selectedDeviceId)

    let config = state.config
    let syncedAt = state.syncedAt
    if (device && device.connected) {
      try {
        config = await api.config.read(device.id)
        syncedAt = new Date().toISOString()
      } catch (error) {
        if (userInitiated) {
          toast(`读取配置失败：${error instanceof Error ? error.message : String(error)}`, 'error')
        }
      }
    }

    setState({
      ready: true,
      loading: false,
      refreshing: false,
      appInfo,
      devices,
      device,
      selectedDeviceId: device?.id ?? null,
      config,
      syncedAt,
    })

    if (userInitiated) {
      toast(device ? `设备已刷新 · ${device.name}` : '已刷新 · 未检测到设备', 'success')
    }
  } catch (error) {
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

let configReadSeq = 0

async function refreshSelectedConfig(device: DeviceInfo | null): Promise<void> {
  const seq = ++configReadSeq
  if (!device || !device.connected) {
    setState({ config: null, syncedAt: null })
    return
  }
  try {
    const config = await api.config.read(device.id)
    if (seq !== configReadSeq || state.device?.id !== device.id) return
    setState({ config, syncedAt: new Date().toISOString() })
  } catch (error) {
    if (seq !== configReadSeq || state.device?.id !== device.id) return
    toast(`读取配置失败：${error instanceof Error ? error.message : String(error)}`, 'error')
  }
}

export function initSession(): void {
  if (initialized) return
  initialized = true
  state = { ...state, viewMode: readViewMode() }

  unsubscribeDevices = api.device.onChanged((devices) => {
    const device = pickDevice(devices, state.selectedDeviceId)
    const changed = device?.id !== state.device?.id
    setState({
      devices,
      device,
      selectedDeviceId: device?.id ?? null,
      ...(changed ? { config: null, syncedAt: null } : {}),
    })
    if (changed) void refreshSelectedConfig(device)
  })

  // Shell-selected device changes (home/top-bar orb switch) for a family module that
  // stays mounted across model switches: follow the shell selection explicitly.
  onShellSelect = (event: Event) => {
    const detail = (event as CustomEvent<{ deviceId?: string | null }>).detail
    const nextId = detail?.deviceId ?? null
    if (!nextId) return
    const device = state.devices.find((item) => item.id === nextId) ?? null
    if (device) selectDevice(device.id)
  }
  window.addEventListener('twoinhub:selected-device', onShellSelect as EventListener)

  void loadSession(false)
}

export function refreshSession(): void {
  if (state.refreshing) return
  void loadSession(true)
}

export function setViewMode(mode: HomeViewMode): void {
  if (state.viewMode === mode) return
  writeViewMode(mode)
  setState({ viewMode: mode })
}

export function selectDevice(deviceId: string): void {
  const device = state.devices.find((item) => item.id === deviceId) ?? null
  if (!device) return
  const changed = state.device?.id !== device.id
  setState({ device, selectedDeviceId: device.id, ...(changed ? { config: null, syncedAt: null } : {}) })
  if (changed || (!state.config && device.connected)) void refreshSelectedConfig(device)
}

export function openWorkspace(section: WorkspaceSection = 'lighting'): void {
  if (!state.device || !state.device.connected) {
    toast('设备未连接，无法进入配置', 'error')
    return
  }
  setState({ page: 'workspace', workspaceSection: section })
}

export function goHome(): void {
  if (state.page === 'home') return
  setState({ page: 'home' })
}

/** App-level appearance settings: remembers whether the user came from home or workspace. */
export function openThemePage(): void {
  if (state.page === 'theme') return
  themeReturnPage = state.page
  setState({ page: 'theme' })
}

export function closeThemePage(): void {
  if (state.page !== 'theme') return
  setState({ page: themeReturnPage === 'workspace' ? 'workspace' : 'home' })
}

export function setWorkspaceSection(section: WorkspaceSection): void {
  if (state.workspaceSection === section) return
  setState({ workspaceSection: section })
}

/** 局部更新整个配置草稿。 */
export function updateConfig(updater: (config: DeviceConfig) => DeviceConfig): void {
  if (!state.config) return
  setState({ config: updater(state.config) })
}

/** 局部更新灯光配置草稿（后续接入 draft/applied 两态时在这里记录 dirty）。 */
export function updateLighting(updater: (lighting: LightingConfig) => LightingConfig): void {
  if (!state.config) return
  setState({ config: { ...state.config, lighting: updater(state.config.lighting) } })
}

/** Jump to 宏编辑 with a specific macro selected (used by 按键指派 → 宏). */
export function openMacroEditor(macroId: string): void {
  setState({ workspaceSection: 'macro', macroFocusId: macroId })
}

export function clearMacroFocus(): void {
  if (state.macroFocusId === null) return
  setState({ macroFocusId: null })
}

export interface SaveDraftOptions {
  successMessage?: string
  silent?: boolean
}

/** Persist the current config draft locally without dispatching lighting to hardware. */
export async function saveConfigDraft(options: SaveDraftOptions = {}): Promise<boolean> {
  if (!state.device || !state.config) return false
  const deviceId = state.device.id
  const snapshot = state.config
  try {
    const result = await api.config.save({ deviceId, config: snapshot })
    if (!result.success) {
      if (!options.silent) toast(result.message || '保存失败', 'error')
      return false
    }
    if (!options.silent) toast(options.successMessage ?? '已保存到本机', 'success')
    return true
  } catch (error) {
    if (!options.silent) {
      toast(`保存失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    }
    return false
  }
}

let draftSaveTimer: number | null = null

/** Debounced local-only persistence: used while editing draft pages (remap / macro / screen). */
export function saveConfigDraftDebounced(delayMs = 450): void {
  if (typeof window === 'undefined') return
  if (draftSaveTimer !== null) window.clearTimeout(draftSaveTimer)
  draftSaveTimer = window.setTimeout(() => {
    draftSaveTimer = null
    void saveConfigDraft({ silent: true })
  }, delayMs)
}

/** Drop a queued debounced draft save (e.g. the user started another transform gesture before it fired). */
export function cancelConfigDraftSave(): void {
  if (typeof window === 'undefined') return
  if (draftSaveTimer !== null) {
    window.clearTimeout(draftSaveTimer)
    draftSaveTimer = null
  }
}

export interface UpdateSettingsOptions {
  /** 'now' = persist immediately, 'debounced' = debounce local save, 'none' = memory only. */
  persist?: 'now' | 'debounced' | 'none'
}

/** Update the keyboard settings draft locally (does not write the device). */
export function updateSettings(
  updater: (settings: SettingsConfig) => SettingsConfig,
  options: UpdateSettingsOptions = {},
): SettingsConfig | null {
  if (!state.config) return null
  const current = normalizeSettingsConfig(state.config.settings)
  const next = normalizeSettingsConfig(updater(current))
  setState({ config: { ...state.config, settings: next } })
  if (next.productColor !== current.productColor && state.device) {
    // Keep the shell's home card appearance in sync immediately; config persistence is async,
    // so without this the home page could briefly paint the default blue skin on return.
    try {
      localStorage.setItem(`twoinhub.home.skin.${state.device.id}`, String(next.productColor))
    } catch {
      // ignore storage failures
    }
    window.dispatchEvent(
      new CustomEvent('twoinhub:home-skin', {
        detail: { deviceId: state.device.id, skinIndex: next.productColor },
      }),
    )
  }
  const persist = options.persist ?? 'debounced'
  if (persist === 'now') void saveConfigDraft({ silent: true })
  else if (persist === 'debounced') saveConfigDraftDebounced(450)
  return next
}

/**
 * Persist the settings snapshot locally and write Tap / sleep / debounce to the keyboard
 * through the dedicated settings channel (never re-sends the lighting configuration).
 */
export async function applyKeyboardSettings(settingsSnapshot: SettingsConfig): Promise<ApplyResult> {
  const device = state.device
  const config = state.config
  if (!device || !config) return { success: false, message: '设备未连接' }
  const normalized = normalizeSettingsConfig(settingsSnapshot)
  // Local cache keeps the latest choice even when the device write fails or is offline.
  await saveConfigDraft({ silent: true })
  if (!device.connected) {
    return { success: false, message: '设备未连接，设置已保存在本机，连接后重新写入' }
  }
  try {
    return await api.settings.apply({
      deviceId: device.id,
      settings: normalized,
      lighting: config.lighting,
    })
  } catch (error) {
    return {
      success: false,
      message: `设置写入失败：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

const WASD_SWAP_PAIRS = [
  ['W', 'Up'],
  ['A', 'Left'],
  ['S', 'Down'],
  ['D', 'Right'],
] as const

function cloneBinding(binding: KeyBinding): KeyBinding {
  return {
    ...binding,
    ...(binding.macroTrigger ? { macroTrigger: { ...binding.macroTrigger } } : {}),
  }
}

/**
 * Toggle WASD <-> arrow key swap on the active profile's default layer.
 * Writes the full default-layer bindings to the keyboard, and only commits the local
 * remap/backup state after the device write succeeds.
 */
export async function setWasdSwap(enabled: boolean): Promise<ApplyResult> {
  const device = state.device
  const config = state.config
  if (!device || !config) return { success: false, message: '设备未连接' }
  const settings = normalizeSettingsConfig(config.settings)
  if (settings.wasdSwap === enabled) {
    return { success: true, message: enabled ? 'WASD 交换已开启' : 'WASD 交换已关闭' }
  }
  if (!device.connected) {
    return { success: false, message: '设备未连接，无法写入 WASD 交换' }
  }

  const remap = config.remap
  const profileIndex = Math.max(
    0,
    remap.profiles.findIndex((item) => item.id === remap.activeProfileId),
  )
  const profile = remap.profiles[profileIndex]
  if (!profile) return { success: false, message: '当前没有可用的按键配置' }

  const pairs: { a: string; b: string }[] = []
  for (const [aLabel, bLabel] of WASD_SWAP_PAIRS) {
    const modelKey = activeModelKeyValue()
    const a = keyIdForKeyLabel(aLabel, modelKey)
    const b = keyIdForKeyLabel(bLabel, modelKey)
    if (!a || !b) return { success: false, message: '当前布局缺少 WASD 或方向键' }
    pairs.push({ a, b })
  }

  const currentLayer = profile.layers.default ?? {}
  const effective = (keyId: string): KeyBinding | null =>
    currentLayer[keyId] ?? selfBindingForKeyId(keyId, activeModelKeyValue())
  const nextLayer: Record<string, KeyBinding> = { ...currentLayer }
  let backup: Record<string, KeyBinding> | null = null

  if (enabled) {
    backup = {}
    for (const { a, b } of pairs) {
      const bindingA = effective(a)
      const bindingB = effective(b)
      if (!bindingA || !bindingB) {
        return { success: false, message: '无法读取 WASD 或方向键的当前指派' }
      }
      backup[a] = cloneBinding(bindingA)
      backup[b] = cloneBinding(bindingB)
      nextLayer[a] = cloneBinding(bindingB)
      nextLayer[b] = cloneBinding(bindingA)
    }
  } else {
    const stored = settings.wasdSwapBackup
    for (const { a, b } of pairs) {
      // Prefer the pre-swap snapshot; if it is missing, swap the current bindings back.
      const restoredA = stored?.[a] ?? effective(b)
      const restoredB = stored?.[b] ?? effective(a)
      if (!restoredA || !restoredB) {
        return { success: false, message: '无法读取 WASD 交换前的键位备份' }
      }
      nextLayer[a] = cloneBinding(restoredA)
      nextLayer[b] = cloneBinding(restoredB)
    }
  }

  const nextProfile: RemapProfile = {
    ...profile,
    layers: { ...profile.layers, default: nextLayer },
  }
  const bindings = serializeLayerBindings(nextProfile, 'default', activeModelKeyValue())
  try {
    const result = await api.keymap.apply({
      deviceId: device.id,
      layer: 0,
      bindings,
      macros: config.macros,
      forceMacros: false,
    })
    if (!result.success) return result

    const latest = state.config
    if (state.device?.id !== device.id || !latest) {
      return { success: true, message: result.message || '已写入键盘' }
    }
    const latestRemap =
      latest.remap === remap
        ? {
            ...latest.remap,
            profiles: latest.remap.profiles.map((item, index) =>
              index === profileIndex ? nextProfile : item,
            ),
          }
        : latest.remap
    const latestSettings = normalizeSettingsConfig(latest.settings)
    setState({
      config: {
        ...latest,
        remap: latestRemap,
        settings: {
          ...latestSettings,
          wasdSwap: enabled,
          wasdSwapBackup: enabled ? backup : null,
        },
      },
    })
    await saveConfigDraft({ silent: true })
    return {
      success: true,
      message: enabled ? 'WASD 交换已开启并写入键盘' : 'WASD 交换已关闭并还原键位',
    }
  } catch (error) {
    return {
      success: false,
      message: `WASD 交换写入失败：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

/** Enable/disable host-side Win key blocking; only persists locally after the Node backend confirms. */
export async function setWinKeyLock(enabled: boolean): Promise<ApplyResult> {
  const device = state.device
  if (!device) return { success: false, message: '设备未连接' }
  try {
    const result = await api.settings.setWinLock(device.id, enabled)
    if (!result.success) return result
    if (state.device?.id === device.id && state.config) {
      const current = normalizeSettingsConfig(state.config.settings)
      setState({ config: { ...state.config, settings: { ...current, winLock: enabled } } })
      await saveConfigDraft({ silent: true })
    }
    return {
      success: true,
      message: enabled ? 'Win 键锁定已开启' : 'Win 键锁定已关闭',
    }
  } catch (error) {
    return {
      success: false,
      message: `Win 键锁定设置失败：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

/** Push host time to the keyboard LCD clock and remember the last successful sync time. */
export async function syncKeyboardClock(): Promise<ApplyResult> {
  const device = state.device
  if (!device) return { success: false, message: '设备未连接' }
  if (!device.connected) return { success: false, message: '设备未连接，无法同步屏幕时间' }
  try {
    const result = await api.settings.syncClock(device.id)
    if (result.success && state.config) {
      const syncedAt = new Date().toISOString()
      const current = normalizeSettingsConfig(state.config.settings)
      setState({
        config: { ...state.config, settings: { ...current, screenTimeSyncedAt: syncedAt } },
      })
      await saveConfigDraft({ silent: true })
    }
    return result
  } catch (error) {
    return {
      success: false,
      message: `同步时间失败：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

export interface WriteConfigOptions {
  successMessage?: string
  silent?: boolean
}

interface WriteTask {
  options: WriteConfigOptions
  /** Draft captured when this task was enqueued; a queued write must not pick up later edits. */
  snapshot: DeviceConfig | null
  deviceId: string | null
  waiters: Array<(ok: boolean) => void>
}

let writeInFlight = false
let pendingWrite: WriteTask | null = null

async function executeWrite(task: WriteTask): Promise<boolean> {
  const deviceId = task.deviceId ?? state.device?.id ?? null
  const snapshot = task.snapshot ?? state.config
  if (!deviceId || !snapshot) return false
  const options = task.options
  try {
    const result = await api.config.apply({ deviceId, config: snapshot })
    if (!result.success) {
      if (!options.silent) toast(result.message || '写入失败', 'error')
      return false
    }
    const fresh = await api.config.read(deviceId)
    const syncedAt = result.readAt ?? new Date().toISOString()
    // Only adopt the readback when the user has not edited the draft since this write started;
    // otherwise the newer draft must win and the queued follow-up write will send it.
    const draftUnchanged = state.config === snapshot && state.device?.id === deviceId
    if (draftUnchanged) {
      setState({ config: fresh, syncedAt })
    } else {
      setState({ syncedAt })
    }
    if (!options.silent) {
      toast(options.successMessage ?? result.message ?? '配置已写入键盘', 'success')
    }
    return true
  } catch (error) {
    if (!options.silent) {
      toast(`写入失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    }
    return false
  }
}

async function drainWrites(initialTask: WriteTask): Promise<boolean> {
  writeInFlight = true
  setState({ writing: true })
  let task: WriteTask = initialTask
  let result = false
  try {
    while (true) {
      result = await executeWrite(task)
      for (const resolve of task.waiters) resolve(result)
      if (!pendingWrite) break
      task = pendingWrite
      pendingWrite = null
    }
  } finally {
    writeInFlight = false
    setState({ writing: false })
  }
  return result
}

export function writeConfigToDevice(options: WriteConfigOptions = {}): Promise<boolean> {
  if (!state.device || !state.config) return Promise.resolve(false)
  // Capture the draft synchronously so a queued flush writes the state at call time even if
  // the draft is updated (e.g. a tab switch changing `lighting.mode`) before the write runs.
  const snapshot = state.config
  const deviceId = state.device.id
  if (writeInFlight) {
    // Coalesce frequent changes while a write is running: keep only the latest draft/options.
    if (!pendingWrite) {
      pendingWrite = { options: { ...options }, snapshot, deviceId, waiters: [] }
    } else {
      pendingWrite.options = {
        silent: pendingWrite.options.silent && options.silent,
        successMessage: options.successMessage ?? pendingWrite.options.successMessage,
      }
      pendingWrite.snapshot = snapshot
      pendingWrite.deviceId = deviceId
    }
    return new Promise((resolve) => {
      pendingWrite!.waiters.push(resolve)
    })
  }
  return drainWrites({ options: { ...options }, snapshot, deviceId, waiters: [] })
}

export function disposeSession(): void {
  if (draftSaveTimer !== null) {
    window.clearTimeout(draftSaveTimer)
    draftSaveTimer = null
  }
  unsubscribeDevices?.()
  unsubscribeDevices = null
  if (onShellSelect) {
    window.removeEventListener('twoinhub:selected-device', onShellSelect as EventListener)
    onShellSelect = null
  }
  initialized = false
}