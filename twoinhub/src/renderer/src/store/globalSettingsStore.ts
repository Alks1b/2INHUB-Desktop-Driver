import { useSyncExternalStore } from 'react'

import {
  DEFAULT_GLOBAL_SETTINGS,
  normalizeGlobalSettings,
  type GlobalSettings,
} from '@shared/global-settings'

import { api } from '@/shared/bridge'

export interface GlobalSettingsState {
  ready: boolean
  saving: boolean
  settings: GlobalSettings
}

let state: GlobalSettingsState = {
  ready: false,
  saving: false,
  settings: { ...DEFAULT_GLOBAL_SETTINGS },
}

const listeners = new Set<() => void>()
let initialized = false
let saveChain: Promise<unknown> = Promise.resolve()
let saveSeq = 0
let pendingSaves = 0

function applySettingsSideEffects(settings: GlobalSettings): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.setAttribute('data-reduce-motion', settings.performanceMode ? 'true' : 'false')
  root.setAttribute('data-ui-scale', String(settings.uiScale))
}

function setState(patch: Partial<GlobalSettingsState>): void {
  state = { ...state, ...patch }
  if (patch.settings) applySettingsSideEffects(patch.settings)
  for (const listener of listeners) listener()
}

export function subscribeGlobalSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getGlobalSettingsState(): GlobalSettingsState {
  return state
}

export function useGlobalSettings(): GlobalSettingsState {
  return useSyncExternalStore(
    subscribeGlobalSettings,
    getGlobalSettingsState,
    getGlobalSettingsState,
  )
}

export function applyExternalSettings(settings: GlobalSettings): void {
  // While our own saves are still queued, an earlier save's broadcast must not
  // overwrite the newer optimistic value or clear the saving flag early.
  if (pendingSaves > 0) {
    setState({ ready: true })
    return
  }
  setState({ ready: true, saving: false, settings: normalizeGlobalSettings(settings) })
}

export function initGlobalSettings(): void {
  if (initialized) return
  initialized = true
  applySettingsSideEffects(state.settings)
  void api.settings
    .read()
    .then((settings) => {
      setState({ ready: true, settings: normalizeGlobalSettings(settings) })
    })
    .catch(() => {
      setState({ ready: true })
    })
  api.settings.onChanged((settings) => {
    applyExternalSettings(settings)
  })
}

export function saveGlobalSettings(patch: Partial<GlobalSettings>): Promise<GlobalSettings> {
  const seq = ++saveSeq
  const previous = state.settings
  const next = normalizeGlobalSettings({ ...previous, ...patch })
  pendingSaves += 1
  setState({ settings: next, saving: true })
  const run = saveChain.then(async () => {
    try {
      const saved = normalizeGlobalSettings(await api.settings.save(next))
      // Only the latest optimistic update may clear the saving flag / apply the echoed value.
      if (seq === saveSeq) setState({ settings: saved, saving: false })
      return saved
    } catch (error) {
      if (seq === saveSeq) setState({ settings: previous, saving: false })
      throw error
    } finally {
      pendingSaves = Math.max(0, pendingSaves - 1)
    }
  })
  saveChain = run.catch(() => undefined)
  return run
}

export function resetGlobalSettings(): Promise<GlobalSettings> {
  return saveGlobalSettings({ ...DEFAULT_GLOBAL_SETTINGS })
}