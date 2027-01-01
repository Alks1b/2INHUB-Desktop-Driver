import { useSyncExternalStore } from 'react'

import { activeModelKeyValue, setActiveModelKey } from './catalog'
import { getSessionState, subscribeSession } from '@/store/sessionStore'

function getModelKeySnapshot(): string {
  const key = getSessionState().modelKey || activeModelKeyValue()
  setActiveModelKey(key)
  return key
}

/** Active keyboard model key for rendering (one merged module covers k75/k87/k98/mk75). */
export function useSessionModelKey(): string {
  return useSyncExternalStore(subscribeSession, getModelKeySnapshot, getModelKeySnapshot)
}

/** Imperative accessor for event handlers / imperative render loops. */
export function currentSessionModelKey(): string {
  return getModelKeySnapshot()
}
