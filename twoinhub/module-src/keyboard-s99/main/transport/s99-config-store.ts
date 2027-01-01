/**
 * Per-device persisted config store for VGN S99.
 *
 * File format is identical to kit/main/config-store.ts (and K98Pro):
 *
 *   { "version": 2, "devices": { "<deviceId>": DeviceConfig }, "legacy"?: DeviceConfig }
 *
 * The kit helpers assume K98Pro-specific fields (`screen`, `strips`, 15 macros),
 * while S99's DeviceConfig has no `screen`/`strips` and always has 16 macro slots,
 * so the S99 descriptor lives here instead. The v2 shape, the legacy fallback and
 * the "unknown device gets a deep copy of legacy, else factory defaults" rule are
 * kept exactly the same as kit.
 */
import {
  createDefaultConfig,
  ensureSettingsConfig,
  type DeviceConfig,
} from '@shared/config'

/**
 * Same shape as kit/main/config-store.ts `ParsedConfigStore`; declared locally
 * because the kit module imports K98Pro-only config helpers (`ensureStripsConfig`)
 * that S99's shared/config does not define. Only the type/version constants are
 * shared by convention; the v2 JSON format is identical.
 */
export const CONFIG_STORE_VERSION = 2

export interface ParsedConfigStore {
  devices: Map<string, DeviceConfig>
  legacy: DeviceConfig | null
}

export interface S99ConfigStoreDocument {
  version: 2
  devices: Record<string, DeviceConfig>
  /** Pre-isolation single config, kept as fallback for unseen devices. */
  legacy?: DeviceConfig
}

/** S99 DeviceConfig shape check (lighting + remap + 15/16 macros; settings optional for old files). */
export function isS99DeviceConfig(value: unknown): value is DeviceConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const config = value as Partial<DeviceConfig>
  if (!config.lighting || typeof config.lighting !== 'object') return false
  if (!config.remap || typeof config.remap !== 'object') return false
  if (!Array.isArray(config.macros) || (config.macros.length !== 15 && config.macros.length !== 16)) return false
  const remap = config.remap as Partial<DeviceConfig['remap']>
  if (!Array.isArray(remap.profiles) || remap.profiles.length === 0) return false
  if (typeof remap.activeProfileId !== 'string') return false
  return true
}

/**
 * One-time migration for S99 configs written by older builds:
 *  - 15 -> 16 macro slots (append M16 empty macro)
 *  - fill missing custom music scheme; convert legacy brightness/speed slider ranges
 *  - prune legacy clock demo frames before dropping K98Pro-only fields
 *  - strip K98Pro fields (screen/strips/tap/debounce/screenTimeSyncedAt)
 *  - normalize remap layers to S99's default + fn1
 *  - normalize keyboard settings
 */
export function normalizeS99LoadedConfig(parsed: DeviceConfig): DeviceConfig {
  if (Array.isArray(parsed.macros) && parsed.macros.length === 15) {
    parsed.macros.push({ id: 'M16', playMode: 1, count: 1, entries: [] })
  }
  const defaults = createDefaultConfig()
  if (parsed.lighting && typeof parsed.lighting === 'object') {
    const music = parsed.lighting.music
    if (music && typeof music === 'object') {
      if (!music.customScheme) music.customScheme = { ...defaults.lighting.music.customScheme }
      // Legacy music brightness was a 0.4..1.6 multiplier; now 0..100%.
      if (music.brightness <= 2) {
        music.brightness = Math.round(Math.min(1, Math.max(0, music.brightness)) * 100)
      }
      if (music.speed <= 1 && music.speed > 0) {
        // Legacy default 1.0x was neutral; legacy neutral speed factor is 1.2 (100%).
        music.speed = Math.round(music.speed * 1.2 * 100) / 100
      }
      music.speed = Math.min(2.04, Math.max(0.6, music.speed))
      music.brightness = Math.min(100, Math.max(0, music.brightness))
      music.gain = Math.min(2, Math.max(0.4, music.gain))
      music.sensitivity = Math.min(2.5, Math.max(0.5, music.sensitivity))
      music.smooth = Math.min(0.3, Math.max(0.02, music.smooth))
    }
  } else {
    parsed.lighting = defaults.lighting
  }
  // Old builds (or configs copied from K98Pro) may carry clock demo frames; prune them.
  const legacyScreen = (parsed as unknown as { screen?: { frames?: Array<{ id?: string }>; selectedFrameId?: string } })
    .screen
  if (legacyScreen && Array.isArray(legacyScreen.frames)) {
    const kept = legacyScreen.frames.filter(
      (frame) => !(frame && typeof frame.id === 'string' && frame.id.startsWith('frame-clock-')),
    )
    legacyScreen.frames = kept
    if (kept.length > 0 && !kept.some((frame) => frame.id === legacyScreen.selectedFrameId)) {
      legacyScreen.selectedFrameId = kept[kept.length - 1]?.id ?? ''
    }
  }
  normalizeRemapLayers(parsed)
  ensureSettingsConfig(parsed)
  return parsed
}

/** Parse a persisted JSON document (version 2 store or legacy single config). */
export function parseS99ConfigStore(raw: unknown): ParsedConfigStore {
  const devices = new Map<string, DeviceConfig>()
  let legacy: DeviceConfig | null = null
  if (isS99DeviceConfig(raw)) {
    legacy = normalizeS99LoadedConfig(raw)
    return { devices, legacy }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const doc = raw as Partial<S99ConfigStoreDocument>
    if (doc.legacy && isS99DeviceConfig(doc.legacy)) {
      legacy = normalizeS99LoadedConfig(doc.legacy)
    }
    if (doc.devices && typeof doc.devices === 'object' && !Array.isArray(doc.devices)) {
      for (const [deviceId, value] of Object.entries(doc.devices)) {
        if (deviceId && isS99DeviceConfig(value)) {
          devices.set(deviceId, normalizeS99LoadedConfig(value))
        }
      }
    }
  }
  return { devices, legacy }
}

/**
 * Resolve the config for one device: existing section -> deep copy of legacy ->
 * factory defaults. Never returns a shared legacy object and always registers
 * the resolved section so subsequent saves and edits persist per device.
 */
export function resolveS99DeviceConfig(store: ParsedConfigStore, deviceId: string): DeviceConfig {
  const key = deviceId || '*'
  const existing = store.devices.get(key)
  if (existing) return existing
  const config = store.legacy
    ? (JSON.parse(JSON.stringify(store.legacy)) as DeviceConfig)
    : createDefaultConfig()
  store.devices.set(key, config)
  return config
}

/** Serialize the store; devices sorted for stable diffs. */
export function serializeS99ConfigStore(store: ParsedConfigStore): string {
  const devices: Record<string, DeviceConfig> = {}
  for (const key of [...store.devices.keys()].sort()) devices[key] = store.devices.get(key)!
  const doc: S99ConfigStoreDocument = { version: 2, devices }
  if (store.legacy) doc.legacy = store.legacy
  return JSON.stringify(doc, null, 2)
}

/** 清理旧配置中遗留的 K98Pro 字段，并把改键层归一化为 S99 的默认层 + FN 层。 */
export function normalizeRemapLayers(config: DeviceConfig): void {
  const legacy = config as DeviceConfig & { screen?: unknown }
  delete legacy.screen
  if (config.lighting) delete (config.lighting as { strips?: unknown }).strips
  if (config.settings) {
    const settings = config.settings as unknown as Record<string, unknown>
    delete settings.tap
    delete settings.debounce
    delete settings.screenTimeSyncedAt
  }
  const remap = config.remap
  if (!remap) return
  if (remap.activeLayer !== 'default' && remap.activeLayer !== 'fn1') remap.activeLayer = 'default'
  for (const profile of remap.profiles) {
    const layers = profile.layers as unknown as Record<string, Record<string, never>> | undefined
    if (!layers) continue
    for (const key of Object.keys(layers)) {
      if (key !== 'default' && key !== 'fn1') delete layers[key]
    }
    if (!layers.default) layers.default = {}
    if (!layers.fn1) layers.fn1 = {}
  }
}
