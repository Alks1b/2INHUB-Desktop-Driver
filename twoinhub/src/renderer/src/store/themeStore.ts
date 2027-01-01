import { useSyncExternalStore } from 'react'

import {
  AUTO_ACCENT_DARK,
  AUTO_ACCENT_LIGHT,
  DEFAULT_ACCENT_COLOR,
  DEFAULT_THEME_SETTINGS,
  GLASS_BLUR_MAX_PX,
  normalizeThemeSettings,
  resolveThemeMode,
  type AccentMode,
  type CustomWallpaper,
  type GlassMode,
  type ResolvedTheme,
  type ThemeMode,
  type ThemeSettings,
} from '@shared/theme'

import {
  BUILTIN_WALLPAPERS,
  builtinWallpaperById,
  darkCounterpartWallpaperId,
  lightCounterpartWallpaperId,
} from '@/data/themes'
import { api } from '@/shared/bridge'

const STORAGE_KEY = 'twoinhub.theme.v1'
const SAVE_DEBOUNCE_MS = 140

export interface ThemeStoreState {
  ready: boolean
  settings: ThemeSettings
  customWallpapers: CustomWallpaper[]
  resolved: ResolvedTheme
}

function readCachedSettings(): ThemeSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_THEME_SETTINGS }
    return normalizeThemeSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_THEME_SETTINGS }
  }
}

function writeCachedSettings(settings: ThemeSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Cache is best-effort; the main-process theme.json is authoritative.
  }
}

function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

let settings = readCachedSettings()
let state: ThemeStoreState = {
  ready: false,
  settings,
  customWallpapers: [],
  resolved: resolveThemeMode(settings.mode, systemPrefersDark()),
}

const listeners = new Set<() => void>()
let initialized = false
let saveTimer: number | null = null

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ]
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, '0'))
    .join('')}`
}

function mixHex(a: string, b: string, ratio: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  return rgbToHex([
    ca[0] + (cb[0] - ca[0]) * ratio,
    ca[1] + (cb[1] - ca[1]) * ratio,
    ca[2] + (cb[2] - ca[2]) * ratio,
  ])
}

function colorLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((part) => {
    const channel = part / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function resolveAccentColor(settings: ThemeSettings, resolved: ResolvedTheme): string {
  if (settings.accentMode === 'custom') return settings.accentColor
  return resolved === 'dark' ? AUTO_ACCENT_DARK : AUTO_ACCENT_LIGHT
}

function applyThemeToDom(next: ThemeStoreState): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const { settings: cfg, resolved } = next
  root.setAttribute('data-theme', resolved)
  root.setAttribute('data-theme-mode', cfg.mode)
  root.style.colorScheme = resolved === 'dark' ? 'dark' : 'light'
  root.setAttribute('data-glass-mode', cfg.glassMode)
  // 0-100% -> 0-GLASS_BLUR_MAX_PX (24px); "关闭" mode disables blur without losing the saved value.
  const effectiveBlur = cfg.glassMode === 'off' ? 0 : (cfg.glassBlur / 100) * GLASS_BLUR_MAX_PX
  root.style.setProperty('--theme-glass-blur', `${effectiveBlur.toFixed(2)}px`)
  root.style.setProperty('--theme-glass-sat', (cfg.glassSaturation / 100).toFixed(2))
  root.style.setProperty('--radius-xl', `${cfg.cornerRadius}px`)
  // 0-100% => 0-20px wallpaper blur; zoom + slight over-scale hides blurred edges.
  root.style.setProperty('--theme-wallpaper-blur', `${(cfg.wallpaperBlur * 0.2).toFixed(2)}px`)
  root.style.setProperty(
    '--theme-wallpaper-scale',
    ((cfg.wallpaperScale / 100) * (1 + (cfg.wallpaperBlur / 100) * 0.05)).toFixed(3),
  )
  root.style.setProperty(
    '--theme-wallpaper-brightness',
    (cfg.wallpaperBrightness / 100).toFixed(2),
  )
  root.style.setProperty(
    '--theme-wallpaper-saturation',
    (cfg.wallpaperSaturation / 100).toFixed(2),
  )

  // Solid accent palette: primary actions, active states, selection rings and sliders
  // all derive from one adjustable accent color (auto follows light/dark defaults).
  const accent = resolveAccentColor(cfg, resolved)
  const [r, g, b] = hexToRgb(accent)
  const lightAccent = colorLuminance(accent) > 0.45
  const onAccent = lightAccent ? '#14161a' : '#ffffff'
  const accentStrong = lightAccent ? mixHex(accent, '#ffffff', 0.42) : mixHex(accent, '#ffffff', 0.12)
  root.style.setProperty('--accent', accent)
  root.style.setProperty('--accent-strong', accentStrong)
  root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`)
  root.style.setProperty('--accent-ink', onAccent)
  root.style.setProperty('--theme-accent', accent)
  root.style.setProperty('--theme-on-accent', onAccent)
  root.style.setProperty('--control-fill-strong', accent)
  // Default dark mode uses graphite sliders instead of near-white fills so the track
  // stays soft on dark glass. Custom accents still tint the slider with the chosen color.
  const darkAuto = resolved === 'dark' && cfg.accentMode === 'auto'
  root.style.setProperty(
    '--slider-fill-start',
    darkAuto
      ? '#3b404b'
      : mixHex(accent, resolved === 'dark' ? '#8a8f98' : '#b0b2b5', 0.4),
  )
  root.style.setProperty('--slider-fill-end', darkAuto ? '#6d7482' : accent)
  root.style.setProperty(
    '--slider-halo',
    darkAuto
      ? 'rgba(157, 165, 180, 0.22)'
      : `rgba(${r}, ${g}, ${b}, ${resolved === 'dark' ? 0.24 : 0.18})`,
  )
}

function notify(): void {
  for (const listener of listeners) listener()
}

function commit(next: ThemeStoreState): void {
  state = next
  applyThemeToDom(state)
  notify()
}

function persist(): void {
  if (saveTimer !== null) window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    saveTimer = null
    // Coalesce the synchronous localStorage cache write with the IPC save so dragging
    // a 1px-step slider does not block the main thread on every step.
    writeCachedSettings(state.settings)
    void api.theme.save(state.settings).catch(() => {
      // Persistence failure should not break live theme switching.
    })
  }, SAVE_DEBOUNCE_MS)
}

function autoCounterpartWallpaper(
  settings: ThemeSettings,
  prevResolved: ThemeStoreState['resolved'],
  nextResolved: ThemeStoreState['resolved'],
  wallpaperExplicitlyChosen: boolean,
): ThemeSettings {
  if (wallpaperExplicitlyChosen || prevResolved === nextResolved) return settings
  if (nextResolved === 'dark') {
    const counterpart = darkCounterpartWallpaperId(settings.wallpaperId)
    return counterpart ? normalizeThemeSettings({ ...settings, wallpaperId: counterpart }) : settings
  }
  const counterpart = lightCounterpartWallpaperId(settings.wallpaperId)
  return counterpart ? normalizeThemeSettings({ ...settings, wallpaperId: counterpart }) : settings
}

function updateSettings(patch: Partial<ThemeSettings>): void {
  let nextSettings = normalizeThemeSettings({ ...state.settings, ...patch })
  const nextResolved = resolveThemeMode(nextSettings.mode, systemPrefersDark())
  // Entering dark mode defaults to the matching dark wallpaper, and leaving dark
  // restores the matching light series wallpaper. A manual wallpaper choice always wins.
  nextSettings = autoCounterpartWallpaper(
    nextSettings,
    state.resolved,
    nextResolved,
    patch.wallpaperId !== undefined,
  )
  const nextState: ThemeStoreState = {
    ...state,
    settings: nextSettings,
    resolved: nextResolved,
  }
  commit(nextState)
  persist()
}

applyThemeToDom(state)

export function initTheme(): void {
  if (initialized) return
  initialized = true
  applyThemeToDom(state)

  try {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', () => {
      if (state.settings.mode !== 'system') return
      const nextResolved = systemPrefersDark() ? 'dark' : 'light'
      if (state.resolved === nextResolved) return
      const nextSettings = autoCounterpartWallpaper(
        state.settings,
        state.resolved,
        nextResolved,
        false,
      )
      commit({ ...state, settings: nextSettings, resolved: nextResolved })
      if (nextSettings !== state.settings) persist()
    })
  } catch {
    // matchMedia unavailable in tests: stay with the current resolved theme.
  }

  void api.theme
    .read()
    .then((remote) => {
      const remoteSettings = normalizeThemeSettings(remote.settings)
      const customWallpapers = Array.isArray(remote.customWallpapers)
        ? remote.customWallpapers
        : []
      const known =
        builtinWallpaperById(remoteSettings.wallpaperId) ||
        customWallpapers.some((item) => item.id === remoteSettings.wallpaperId)
      const nextSettings: ThemeSettings = known
        ? remoteSettings
        : { ...remoteSettings, wallpaperId: DEFAULT_THEME_SETTINGS.wallpaperId }
      writeCachedSettings(nextSettings)
      commit({
        ready: true,
        settings: nextSettings,
        customWallpapers,
        resolved: resolveThemeMode(nextSettings.mode, systemPrefersDark()),
      })
    })
    .catch(() => {
      commit({ ...state, ready: true })
    })
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getThemeState(): ThemeStoreState {
  return state
}

export function useTheme(): ThemeStoreState {
  return useSyncExternalStore(subscribeTheme, getThemeState, getThemeState)
}

export function setThemeMode(mode: ThemeMode): void {
  if (state.settings.mode === mode) return
  updateSettings({ mode })
}

export function setGlassMode(mode: GlassMode): void {
  if (state.settings.glassMode === mode) return
  updateSettings({ glassMode: mode })
}

export function setGlassBlur(value: number): void {
  updateSettings({ glassBlur: value })
}

export function setGlassSaturation(value: number): void {
  updateSettings({ glassSaturation: value })
}

export function setCornerRadius(value: number): void {
  updateSettings({ cornerRadius: value })
}

export function setWallpaperBlur(value: number): void {
  updateSettings({ wallpaperBlur: value })
}

export function setWallpaperBrightness(value: number): void {
  updateSettings({ wallpaperBrightness: value })
}

export function setWallpaperSaturation(value: number): void {
  updateSettings({ wallpaperSaturation: value })
}

export function setWallpaperScale(value: number): void {
  updateSettings({ wallpaperScale: value })
}

/** Apply a batch of theme fields (used by the Theme page preview-then-apply button). */
export function applyThemeSettingsPatch(patch: Partial<ThemeSettings>): void {
  updateSettings(patch)
}

export function setAccentMode(mode: AccentMode): void {
  if (state.settings.accentMode === mode) return
  updateSettings({ accentMode: mode })
}

export function setAccentColor(color: string): void {
  const normalized = /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : DEFAULT_ACCENT_COLOR
  updateSettings({ accentColor: normalized, accentMode: 'custom' })
}

export function setWallpaperId(id: string): void {
  const exists = builtinWallpaperById(id) || state.customWallpapers.some((item) => item.id === id)
  if (!exists || state.settings.wallpaperId === id) return
  updateSettings({ wallpaperId: id })
}

export function toggleWallpaperFavorite(id: string): void {
  const exists = builtinWallpaperById(id) || state.customWallpapers.some((item) => item.id === id)
  if (!exists) return
  const favorites = new Set(state.settings.favoriteWallpapers)
  if (favorites.has(id)) favorites.delete(id)
  else favorites.add(id)
  updateSettings({ favoriteWallpapers: [...favorites] })
}

export async function importThemeWallpaper(): Promise<boolean> {
  const result = await api.theme.importWallpaper()
  const latestSettings = normalizeThemeSettings({
    ...state.settings,
    wallpaperId: result.addedId ?? state.settings.wallpaperId,
  })
  writeCachedSettings(latestSettings)
  commit({
    ...state,
    settings: latestSettings,
    customWallpapers: result.state.customWallpapers,
    resolved: resolveThemeMode(latestSettings.mode, systemPrefersDark()),
  })
  return result.addedId !== null
}

export async function removeThemeWallpaper(id: string): Promise<void> {
  const remote = await api.theme.removeWallpaper(id)
  const nextSettings = normalizeThemeSettings(remote.settings)
  writeCachedSettings(nextSettings)
  commit({
    ...state,
    settings: nextSettings,
    customWallpapers: remote.customWallpapers,
    resolved: resolveThemeMode(nextSettings.mode, systemPrefersDark()),
  })
}

/** Re-read theme state from the main process (used after importing a full settings backup). */
export async function refreshTheme(): Promise<void> {
  try {
    const remote = await api.theme.read()
    const remoteSettings = normalizeThemeSettings(remote.settings)
    const customWallpapers = Array.isArray(remote.customWallpapers)
      ? remote.customWallpapers
      : []
    writeCachedSettings(remoteSettings)
    commit({
      ready: true,
      settings: remoteSettings,
      customWallpapers,
      resolved: resolveThemeMode(remoteSettings.mode, systemPrefersDark()),
    })
  } catch {
    // Keep current theme when the refresh fails.
  }
}

export function resetThemeSettings(): void {
  const nextSettings: ThemeSettings = { ...DEFAULT_THEME_SETTINGS }
  commit({
    ...state,
    settings: nextSettings,
    resolved: resolveThemeMode(nextSettings.mode, systemPrefersDark()),
  })
  persist()
}

export function getActiveWallpaper(): string {
  const id = state.settings.wallpaperId
  const builtin = BUILTIN_WALLPAPERS.find((item) => item.id === id)
  if (builtin) return builtin.src
  const custom = state.customWallpapers.find((item) => item.id === id)
  if (custom) return custom.src
  return BUILTIN_WALLPAPERS[0].src
}