import type { TwoInHubApi } from '@shared/ipc'

/**
 * Renderer-side bridge.
 * UI code imports `api` from here instead of touching Electron/Tauri APIs directly,
 * so a future shell swap only replaces the preload implementation.
 */
export const api: TwoInHubApi = window.twoinhub