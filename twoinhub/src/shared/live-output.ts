/**
 * Live-output background preference (per device, per shell profile).
 *
 * "后台输出" (background output) controls whether an active music-rhythm / GIF
 * live stream keeps running in the module backend after the lighting page is
 * left (tab switch / leaving the keyboard workspace). It is a pure renderer
 * preference and is never written to the keyboard or device config.
 */

const STORAGE_PREFIX = 'twoinhub.lighting.backgroundOutput.'

export function backgroundOutputKey(deviceId: string): string {
  return `${STORAGE_PREFIX}${deviceId}`
}

export function readBackgroundOutput(deviceId: string): boolean {
  if (!deviceId) return false
  try {
    return globalThis.localStorage?.getItem(backgroundOutputKey(deviceId)) === '1'
  } catch {
    return false
  }
}

export function writeBackgroundOutput(deviceId: string, enabled: boolean): void {
  if (!deviceId) return
  try {
    if (enabled) globalThis.localStorage?.setItem(backgroundOutputKey(deviceId), '1')
    else globalThis.localStorage?.removeItem(backgroundOutputKey(deviceId))
  } catch {
    // Preference is best-effort; default remains "stop on leave".
  }
  try {
    const target = globalThis as unknown as {
      dispatchEvent?: (event: Event) => boolean
      CustomEvent?: typeof CustomEvent
    }
    const EventCtor = target.CustomEvent
    if (target.dispatchEvent && EventCtor) {
      target.dispatchEvent(new EventCtor('twoinhub:background-output', { detail: { deviceId, enabled } }))
    }
  } catch {
    // CustomEvent unavailable in tests: listeners are optional.
  }
}

export type LiveOutputKind = 'music' | 'gif'

/**
 * Modules that support background light streaming declare the `backgroundOutput` capability
 * in their module.json; the shell never hard-codes module ids.
 */
export const BACKGROUND_OUTPUT_CAPABILITY = 'backgroundOutput'

export function supportsBackgroundOutput(
  module: { capabilities?: readonly string[] } | null | undefined,
): boolean {
  return Boolean(module?.capabilities?.includes(BACKGROUND_OUTPUT_CAPABILITY))
}

// Runtime-only map: deviceId -> live stream kind currently shown in the foreground
// LightingPage (page mounted and on the matching tab). A stream is "background" when the
// backend reports it running but this map has no foreground entry.
const foregroundLive = new Map<string, LiveOutputKind>()

export function setForegroundLiveOutput(deviceId: string, kind: LiveOutputKind | null): void {
  if (!deviceId) return
  if (kind) foregroundLive.set(deviceId, kind)
  else foregroundLive.delete(deviceId)
}

export function getForegroundLiveOutput(deviceId: string): LiveOutputKind | null {
  return foregroundLive.get(deviceId) ?? null
}
