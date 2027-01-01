import {
  createDefaultConfig,
  ensureSettingsConfig,
  ensureStripsConfig,
  type DeviceConfig,
} from '@shared/config'

/**
 * Per-device persisted config store.
 *
 * `device-config.json` used to hold one module-wide `DeviceConfig`. Several
 * keyboards of the same model can be connected at once (own deviceId each), so
 * the file is now a versioned map:
 *
 *   { "version": 2, "devices": { "<deviceId>": DeviceConfig }, "legacy"?: DeviceConfig }
 *
 * A legacy single-document file (or a legacy module-root file) is treated as
 * the fallback config and handed to the first device that asks for one, so
 * existing user installs keep their settings after the upgrade.
 */

export const CONFIG_STORE_VERSION = 2

export interface ConfigStoreDocument {
  version: 2
  devices: Record<string, DeviceConfig>
  /** Pre-isolation single config, kept as the fallback for unseen devices. */
  legacy?: DeviceConfig
}

export function isDeviceConfig(value: unknown): value is DeviceConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const config = value as Partial<DeviceConfig>
  if (!config.lighting || typeof config.lighting !== 'object') return false
  if (!config.remap || typeof config.remap !== 'object') return false
  if (!config.screen || typeof config.screen !== 'object') return false
  if (!Array.isArray(config.macros)) return false
  return true
}

/**
 * One-time migration for configs written by older builds (same rules as the
 * original NodeHostTransport.loadConfig): fill new fields, convert legacy music
 * slider ranges to the legacy-aligned ones, prune clock demo frames.
 */
export function normalizeLoadedConfig(parsed: DeviceConfig): DeviceConfig {
  const defaults = createDefaultConfig()
  if (!parsed.lighting || typeof parsed.lighting !== 'object' || !parsed.lighting.music) {
    parsed.lighting = defaults.lighting
  }
  if (!parsed.lighting.music.customScheme) {
    parsed.lighting.music.customScheme = defaults.lighting.music.customScheme
  }
  // brightness used to be a 0.4..1.6 multiplier; now it is 0..100%.
  if (parsed.lighting.music.brightness <= 2) {
    parsed.lighting.music.brightness = Math.round(
      Math.min(1, Math.max(0, parsed.lighting.music.brightness)) * 100,
    )
  }
  if (parsed.lighting.music.speed <= 1 && parsed.lighting.music.speed > 0) {
    parsed.lighting.music.speed = Math.round(parsed.lighting.music.speed * 1.2 * 100) / 100
  }
  parsed.lighting.music.speed = Math.min(2.04, Math.max(0.6, parsed.lighting.music.speed))
  parsed.lighting.music.brightness = Math.min(100, Math.max(0, parsed.lighting.music.brightness))
  parsed.lighting.music.gain = Math.min(2, Math.max(0.4, parsed.lighting.music.gain))
  parsed.lighting.music.sensitivity = Math.min(2.5, Math.max(0.5, parsed.lighting.music.sensitivity))
  parsed.lighting.music.smooth = Math.min(0.3, Math.max(0.02, parsed.lighting.music.smooth))
  ensureStripsConfig(parsed.lighting)
  ensureSettingsConfig(parsed)
  // 旧版默认预置的时钟演示帧不再提供：加载时清掉遗留的 frame-clock-* 帧。
  if (Array.isArray(parsed.screen.frames)) {
    const kept = parsed.screen.frames.filter(
      (frame) => !(frame && typeof frame.id === 'string' && frame.id.startsWith('frame-clock-')),
    )
    if (kept.length !== parsed.screen.frames.length) {
      parsed.screen.frames = kept
      if (!kept.some((frame) => frame.id === parsed.screen.selectedFrameId)) {
        parsed.screen.selectedFrameId = kept[kept.length - 1]?.id ?? ''
      }
    }
  }
  return parsed
}

export interface ParsedConfigStore {
  devices: Map<string, DeviceConfig>
  legacy: DeviceConfig | null
}

/** Parse a persisted JSON document (version 2 store or legacy single config). */
export function parseConfigStore(raw: unknown): ParsedConfigStore {
  const devices = new Map<string, DeviceConfig>()
  let legacy: DeviceConfig | null = null
  if (isDeviceConfig(raw)) {
    legacy = normalizeLoadedConfig(raw)
    return { devices, legacy }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const doc = raw as Partial<ConfigStoreDocument>
    if (doc.legacy && isDeviceConfig(doc.legacy)) {
      legacy = normalizeLoadedConfig(doc.legacy)
    }
    if (doc.devices && typeof doc.devices === 'object' && !Array.isArray(doc.devices)) {
      for (const [deviceId, value] of Object.entries(doc.devices)) {
        if (deviceId && isDeviceConfig(value)) {
          devices.set(deviceId, normalizeLoadedConfig(value))
        }
      }
    }
  }
  return { devices, legacy }
}

/**
 * Resolve the config for one device:
 *  - existing per-device section
 *  - else the legacy fallback (consumed as a copy, never shared by reference)
 *  - else factory defaults
 */
export function resolveDeviceConfig(store: ParsedConfigStore, deviceId: string): DeviceConfig {
  const key = deviceId || '*'
  const existing = store.devices.get(key)
  if (existing) return existing
  const config = store.legacy ? (JSON.parse(JSON.stringify(store.legacy)) as DeviceConfig) : createDefaultConfig()
  store.devices.set(key, config)
  return config
}

/** Serialize the store; devices sorted for stable diffs/tests. */
export function serializeConfigStore(store: ParsedConfigStore): string {
  const devices: Record<string, DeviceConfig> = {}
  for (const key of [...store.devices.keys()].sort()) {
    devices[key] = store.devices.get(key)!
  }
  const doc: ConfigStoreDocument = { version: CONFIG_STORE_VERSION, devices }
  if (store.legacy) doc.legacy = store.legacy
  return JSON.stringify(doc, null, 2)
}
