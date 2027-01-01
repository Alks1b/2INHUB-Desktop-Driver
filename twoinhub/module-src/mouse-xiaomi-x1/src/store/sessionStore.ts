import { useSyncExternalStore } from 'react'

import type { DeviceInfo } from '@shared/device'
import { MOUSE_MODULE_ID } from '@shared/module-meta'
import { applyMouseConfigPatch, mergeMouseConfigPatch, type MouseConfigPatch, type MouseConfigSnapshot, type MouseLinkStatus, type MouseParams } from '@shared/config'
import { api } from '../shared/bridge'
import { errorMessage, toast } from './toast'

export type SyncStatus = 'idle' | 'loading' | 'saving' | 'ok' | 'error'

export interface SessionState {
  ready: boolean
  loading: boolean
  devices: DeviceInfo[]
  deviceId: string | null
  config: MouseParams | null
  link: MouseLinkStatus | null
  error: string | null
  syncStatus: SyncStatus
  syncMessage: string
}

let state: SessionState = {
  ready: false,
  loading: true,
  devices: [],
  deviceId: null,
  config: null,
  link: null,
  error: null,
  syncStatus: 'idle',
  syncMessage: '',
}

const listeners = new Set<() => void>()
let initStarted = false
let unsubscribers: Array<() => void> = []
let saveSequence = 0
/**
 * Last config confirmed by a device snapshot/readback. Debounced sliders optimistically update
 * `state.config` before the write runs, so the "nothing changed" short-circuit must compare
 * against confirmed hardware state rather than the optimistic UI copy — otherwise the flush
 * sees no difference and silently skips the IPC write entirely.
 */
let confirmedConfig: MouseParams | null = null

/**
 * Last device snapshot cached in localStorage so entering the workspace paints the real UI
 * immediately (instead of a several-second spinner while refresh + params_read run). The
 * controls stay locked (syncStatus 'loading' → 读取中…) until the fresh read-back lands.
 */
const SNAPSHOT_CACHE_KEY = 'twoinhub.x1.lastSnapshot.v1'

function readCachedSnapshot(): { deviceId: string; config: MouseParams; link: MouseLinkStatus | null } | null {
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { deviceId?: unknown; config?: unknown; link?: unknown } | null
    const config = parsed?.config as MouseParams | undefined
    if (!config || typeof config !== 'object' || !Array.isArray(config.stages)) return null
    if (typeof config.pollingRate !== 'number' || typeof config.profileId !== 'number') return null
    return {
      deviceId: typeof parsed?.deviceId === 'string' ? parsed.deviceId : 'xiaomi-x1:primary',
      config,
      link: (parsed?.link as MouseLinkStatus | null) ?? null,
    }
  } catch {
    return null
  }
}

function writeCachedSnapshot(snapshot: MouseConfigSnapshot): void {
  try {
    window.localStorage.setItem(
      SNAPSHOT_CACHE_KEY,
      JSON.stringify({ deviceId: snapshot.deviceId, config: snapshot.config, link: snapshot.link }),
    )
  } catch {
    // storage unavailable / quota — cache is best-effort only
  }
}

function emit(next: Partial<SessionState>): void {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, () => state, () => state)
}

function applySnapshot(snapshot: MouseConfigSnapshot, statusPatch?: Partial<SessionState>): void {
  confirmedConfig = snapshot.config
  writeCachedSnapshot(snapshot)
  emit({
    config: snapshot.config,
    link: snapshot.link,
    deviceId: snapshot.deviceId,
    syncStatus: 'ok',
    syncMessage: '已同步到鼠标',
    ...(statusPatch ?? {}),
  })
}

export function applyExternalSnapshot(snapshot: MouseConfigSnapshot, message = '已同步到鼠标'): void {
  // An explicit completed write owns the latest device truth and invalidates stale debounced timers.
  saveSequence += 1
  applySnapshot(snapshot, { syncStatus: 'ok', syncMessage: message, error: null })
}

async function loadSnapshotFor(deviceId?: string | null): Promise<void> {
  try {
    const snapshot = await api.mouse.readParams(deviceId ?? undefined)
    applySnapshot(snapshot, { error: null })
  } catch (error) {
    emit({
      error: errorMessage(error),
      syncStatus: 'error',
      syncMessage: errorMessage(error),
    })
  }
}

export function initSession(): void {
  if (initStarted) return
  initStarted = true

  unsubscribers.push(
    api.device.onChanged((devices) => {
      emit({ devices })
    }),
    api.mouse.onChanged((snapshot) => {
      // External/host-driven updates (e.g. profile changed elsewhere). Do not clobber an active write.
      if (!state.config || state.syncStatus !== 'saving') {
        confirmedConfig = snapshot.config
        emit({ config: snapshot.config, link: snapshot.link, deviceId: snapshot.deviceId })
      }
    }),
  )

  const onSelectedDevice = (event: Event): void => {
    const detail = (event as CustomEvent<{ deviceId?: unknown; moduleId?: unknown }>).detail
    if (detail?.moduleId && detail.moduleId !== MOUSE_MODULE_ID) return
    const targetId = typeof detail?.deviceId === 'string' ? detail.deviceId : null
    if (targetId && targetId !== state.deviceId) void loadSnapshotFor(targetId)
  }
  window.addEventListener('twoinhub:selected-device', onSelectedDevice)
  unsubscribers.push(() => window.removeEventListener('twoinhub:selected-device', onSelectedDevice))

  void (async () => {
    try {
      // Paint immediately from the last cached snapshot; the fresh read below replaces it.
      const cached = readCachedSnapshot()
      if (cached) {
        confirmedConfig = cached.config
        emit({
          config: cached.config,
          link: cached.link,
          deviceId: cached.deviceId,
          ready: true,
          loading: false,
          syncStatus: 'loading',
          syncMessage: '正在读取鼠标…',
          error: null,
        })
      } else {
        emit({ loading: true })
      }
      // The backend already refreshed the device list when it activated, so use that cheap
      // cached list first; only pay for a hardware re-probe when nothing connected is known.
      let devices: DeviceInfo[] = []
      try {
        devices = await api.device.list()
      } catch {
        devices = []
      }
      if (!devices.some((d) => d.connected)) {
        try {
          devices = await api.device.refresh()
        } catch {
          devices = devices.length ? devices : await api.device.list().catch(() => devices)
        }
      }
      emit({ devices })
      const mouseDevice = devices.find((d) => d.connected) ?? devices[0] ?? null
      await loadSnapshotFor(mouseDevice?.id ?? null)
    } catch (error) {
      emit({ error: errorMessage(error), syncStatus: 'error' })
    } finally {
      emit({ loading: false, ready: true })
    }
  })()
}

export function disposeSession(): void {
  for (const u of unsubscribers) u()
  unsubscribers = []
  initStarted = false
  // Flush a slider edit that was still in its debounce window before leaving the workspace.
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
    const merged = pendingPatch
    pendingPatch = {}
    const resolveBatch = pendingFlushResolve
    pendingFlushResolve = null
    if (Object.keys(merged).length > 0) {
      void api.mouse
        .applyParams(merged, state.deviceId ?? undefined)
        .then((snapshot) => writeCachedSnapshot(snapshot))
        .catch(() => undefined)
        .finally(() => resolveBatch?.())
    } else {
      resolveBatch?.()
    }
  }
  confirmedConfig = null
  // Drop stale state so the next mount starts clean (hydrates from cache instead of mounting
  // MouseWorkspace with the previous visit's config, which used to trigger a duplicate read).
  state = {
    ready: false,
    loading: true,
    devices: [],
    deviceId: null,
    config: null,
    link: null,
    error: null,
    syncStatus: 'idle',
    syncMessage: '',
  }
}

export async function refreshSnapshot(): Promise<void> {
  const seq = ++saveSequence
  emit({ syncStatus: 'loading', syncMessage: '正在读取鼠标…' })
  try {
    const devices = await api.device.refresh()
    emit({ devices })
    const snapshot = await api.mouse.readParams(state.deviceId ?? undefined)
    if (seq === saveSequence) applySnapshot(snapshot, { error: null })
  } catch (error) {
    const msg = errorMessage(error)
    emit({ syncStatus: 'error', syncMessage: msg })
    toast(`读取鼠标状态失败：${msg}`, 'error')
  }
}

let silentRefreshPromise: Promise<void> | null = null

/**
 * Background read-on-demand (section switch / window refocus).
 * Silent: never toggles syncStatus/loading, never overwrites an in-flight write, keeps last known state on failure.
 */
export function syncSnapshotSilently(): Promise<void> {
  if (!state.ready || state.syncStatus === 'saving' || state.syncStatus === 'loading') return Promise.resolve()
  if (silentRefreshPromise) return silentRefreshPromise
  const seq = saveSequence
  silentRefreshPromise = (async () => {
    try {
      const snapshot = await api.mouse.readParams(state.deviceId ?? undefined)
      if (seq === saveSequence && state.syncStatus !== 'saving') {
        confirmedConfig = snapshot.config
        emit({
          config: snapshot.config,
          link: snapshot.link,
          deviceId: snapshot.deviceId,
          error: null,
        })
      }
    } catch {
      // Keep the last known snapshot; explicit user actions still surface errors.
    } finally {
      silentRefreshPromise = null
    }
  })()
  return silentRefreshPromise
}

export async function refreshBattery(): Promise<void> {
  try {
    const res = await api.mouse.readBattery(state.deviceId ?? undefined)
    if (state.link) {
      emit({ link: { ...state.link, batteryPercent: res.batteryPercent, charging: res.charging } })
    }
    const list = await api.device.list()
    emit({ devices: list })
  } catch (error) {
    toast(`刷新电量失败：${errorMessage(error)}`, 'error')
  }
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null
let pendingPatch: MouseConfigPatch = {}
let pendingFlushResolve: (() => void) | null = null
let lastWritePromise: Promise<boolean> | null = null

export async function applyPatchNow(patch: MouseConfigPatch, successText = '已写入鼠标'): Promise<boolean> {
  const seq = ++saveSequence
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
  // Do not drop a pending slider edit when a discrete action arrives before the debounce fires.
  if (Object.keys(pendingPatch).length > 0) {
    if (patch.profileId === undefined) patch = mergeMouseConfigPatch(pendingPatch, patch)
    pendingPatch = {}
  }
  const priorBatchResolve = pendingFlushResolve
  pendingFlushResolve = null
  const optimistic = state.config ? applyMouseConfigPatch(state.config, patch) : null
  // Nothing would change on the device (e.g. clicking the already-active value): acknowledge
  // instantly instead of going through a ~1s write + full read-back round-trip. Compare against
  // the last confirmed snapshot, not the optimistic UI config, or debounced edits would be skipped.
  const confirmed = confirmedConfig ?? state.config
  if (
    optimistic &&
    confirmed &&
    patch.profileId === undefined &&
    JSON.stringify(applyMouseConfigPatch(confirmed, patch)) === JSON.stringify(confirmed)
  ) {
    emit({ syncStatus: 'ok', syncMessage: successText, error: null })
    priorBatchResolve?.()
    return true
  }
  // Optimistic: react to the click right away (controls grey out via syncStatus 'saving' while
  // the device write + full read-back runs). The snapshot below replaces this with hardware truth.
  emit({
    syncStatus: 'saving',
    syncMessage: '正在写入鼠标…',
    error: null,
    config: optimistic ?? state.config,
  })
  try {
    const snapshot = await api.mouse.applyParams(patch, state.deviceId ?? undefined)
    // Strict ordering: only the latest in-flight sequence may replace the whole `config` object.
    if (seq === saveSequence) applySnapshot(snapshot, { syncStatus: 'ok', syncMessage: successText, error: null })
    else emit({ link: snapshot.link })
    return true
  } catch (error) {
    const msg = errorMessage(error)
    if (seq === saveSequence) emit({ syncStatus: 'error', syncMessage: msg })
    toast(`写入失败：${msg}`, 'error', 3600)
    void loadSnapshotFor(state.deviceId)
    return false
  } finally {
    priorBatchResolve?.()
  }
}

/**
 * Debounced silent write for continuous sliders / color pickers.
 * Merges `lighting` subfields and `stages` by stage `id` (never shallow-clobbers earlier pending fields).
 * Returned promise resolves when the merged batch has been flushed & written.
 */
export function applyPatchDebounced(patch: MouseConfigPatch, delayMs = 420): Promise<void> {
  pendingPatch = mergeMouseConfigPatch(pendingPatch, patch)
  emit({
    syncStatus: 'saving',
    syncMessage: '调整中，即将写入鼠标…',
    error: null,
    config: state.config ? applyMouseConfigPatch(state.config, patch) : state.config,
  })
  const wait = new Promise<void>((resolve) => {
    const prevResolve = pendingFlushResolve
    pendingFlushResolve = () => {
      prevResolve?.()
      resolve()
    }
  })
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    const merged = pendingPatch
    pendingPatch = {}
    const resolveBatch = pendingFlushResolve
    pendingFlushResolve = null
    if (Object.keys(merged).length === 0) {
      resolveBatch?.()
      return
    }
    lastWritePromise = applyPatchNow(merged, '已同步到鼠标')
    void lastWritePromise.finally(() => resolveBatch?.())
  }, delayMs)
  return wait
}

/** Immediately flushes any pending debounced patch and resolves once the write completes. */
export function flushDebouncedPatch(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
    const merged = pendingPatch
    pendingPatch = {}
    const resolveBatch = pendingFlushResolve
    pendingFlushResolve = null
    if (Object.keys(merged).length > 0) {
      lastWritePromise = applyPatchNow(merged, '已同步到鼠标')
      return lastWritePromise.then(() => undefined).finally(() => resolveBatch?.())
    }
    resolveBatch?.()
    return Promise.resolve()
  }
  return lastWritePromise ? lastWritePromise.then(() => undefined) : Promise.resolve()
}
