/**
 * G5 2.4G live-frame group planning for 0x08 direct packets.
 *
 * Ported from the legacy KS99 StreamFramePlanner (SinoWealthFrames): the
 * 0x13 direct protocol only repaints LEDs that appear in a group record, so a
 * key that was lit last frame but is dark now must be sent once as a black
 * group. `previous` is the last frame actually sent on the wire; `null` means
 * keyframe (resend everything). Full-frame mode is the default (matches the
 * legacy KeyboardLighting.FullFrameMode=true), so the first frame after a config
 * write always matches the hardware state again.
 */
import { isBlack, rgbEquals, type Rgb } from '../shared/color'

// The reference StreamFramePlanner.MaxKeysPerGroup = 30 (legacy SinoWealthFrames behavior) and the
// 0x08 direct frame payload must stay <= 199 bytes.
export const WIRELESS_GROUP_MAX_KEYS = 30
export const WIRELESS_MAX_PAYLOAD = 199
export const WIRELESS_KEYFRAME_INTERVAL = 30

export interface G5ColorGroup {
  color: Rgb
  keys: number[]
}

export interface G5PlannedFrame {
  groups: G5ColorGroup[]
  lit: Map<number, Rgb>
}

function litColors(colors: Map<number, Rgb>): Map<number, Rgb> {
  const lit = new Map<number, Rgb>()
  for (const [key, color] of colors) {
    if (!isBlack(color)) lit.set(key, color)
  }
  return lit
}

/**
 * Full frame: send every lit key, plus black groups for explicitly black or
 * previously-lit keys that turned off.
 */
export function planFullFrame(colors: Map<number, Rgb>, previous: Map<number, Rgb> | null): G5PlannedFrame {
  const lit = new Map<number, Rgb>()
  const off = new Set<number>()
  for (const [key, color] of colors) {
    if (isBlack(color)) off.add(key)
    else lit.set(key, color)
  }
  if (previous) {
    for (const [key, color] of previous) {
      if (!isBlack(color) && !lit.has(key)) off.add(key)
    }
  }
  const groups: G5ColorGroup[] = []
  const offList = [...off].sort((a, b) => a - b)
  for (let i = 0; i < offList.length; i += WIRELESS_GROUP_MAX_KEYS) {
    groups.push({ color: { r: 0, g: 0, b: 0 }, keys: offList.slice(i, i + WIRELESS_GROUP_MAX_KEYS) })
  }
  for (const g of groupByColor(lit)) groups.push(g)
  return { groups, lit }
}

/**
 * Delta frame: only colours that changed since `previous`; keys that went dark
 * get an explicit black group; previous === null behaves like a keyframe.
 */
export function planFrame(colors: Map<number, Rgb>, previous: Map<number, Rgb> | null): G5PlannedFrame {
  const lit = litColors(colors)
  const groups: G5ColorGroup[] = []
  const turnedOff = previous
    ? [...previous.entries()]
        .filter(([key, color]) => !isBlack(color) && !lit.has(key))
        .map(([key]) => key)
        .sort((a, b) => a - b)
    : []
  for (let i = 0; i < turnedOff.length; i += WIRELESS_GROUP_MAX_KEYS) {
    groups.push({ color: { r: 0, g: 0, b: 0 }, keys: turnedOff.slice(i, i + WIRELESS_GROUP_MAX_KEYS) })
  }
  const changed = new Map<number, Rgb>()
  for (const [key, color] of lit) {
    const prev = previous?.get(key)
    if (!prev || !rgbEquals(prev, color)) changed.set(key, color)
  }
  for (const g of groupByColor(changed)) groups.push(g)
  return { groups, lit }
}

function groupByColor(colors: Map<number, Rgb>): G5ColorGroup[] {
  const byColor = new Map<string, G5ColorGroup>()
  for (const [key, color] of colors) {
    const id = `${color.r},${color.g},${color.b}`
    let group = byColor.get(id)
    if (!group) {
      group = { color, keys: [] }
      byColor.set(id, group)
    }
    group.keys.push(key)
  }
  for (const group of byColor.values()) group.keys.sort((a, b) => a - b)
  return [...byColor.values()].sort(
    (a, b) =>
      a.color.r - b.color.r ||
      a.color.g - b.color.g ||
      a.color.b - b.color.b ||
      (a.keys[0] ?? 0) - (b.keys[0] ?? 0),
  )
}

/**
 * Encode planned groups as the 0x08 layer-1 payload `[R,G,B,count,led...]`,
 * mirroring SinoWealthFrames.BuildColorGroupPayload:
 *  - groups ordered by minimum key, keys ascending, split at 30 keys per group;
 *  - if the byte count is an exact multiple of the 14-byte page size, append a
 *    same-colour single-key group so the last page is never full (firmware
 *    requires a trailing short page).
 * Returns an empty payload when nothing needs sending (caller skips the HID write).
 */
export function encodeWirelessGroups(groups: G5ColorGroup[]): Uint8Array {
  const ordered = groups
    .map((group) => ({
      color: group.color,
      keys: group.keys.filter((k) => k >= 0 && k < 126).sort((a, b) => a - b),
    }))
    .filter((group) => group.keys.length > 0)
    .sort((a, b) => a.keys[0] - b.keys[0])
  const records: number[] = []
  let lastColor: Rgb | null = null
  let lastKey: number | null = null
  for (const group of ordered) {
    for (let off = 0; off < group.keys.length; off += WIRELESS_GROUP_MAX_KEYS) {
      const slice = group.keys.slice(off, off + WIRELESS_GROUP_MAX_KEYS)
      if (slice.length === 0) continue
      lastColor = group.color
      lastKey = slice[slice.length - 1]
      records.push(
        group.color.r & 0xff,
        group.color.g & 0xff,
        group.color.b & 0xff,
        slice.length & 0xff,
      )
      for (const key of slice) records.push(key & 0xff)
    }
  }
  if (records.length === 0) return Uint8Array.from(records)
  if (records.length % 14 === 0 && lastColor && lastKey !== null && records.length + 5 <= WIRELESS_MAX_PAYLOAD) {
    records.push(
      lastColor.r & 0xff,
      lastColor.g & 0xff,
      lastColor.b & 0xff,
      1,
      lastKey & 0xff,
    )
  }
  return Uint8Array.from(records)
}

/** Same-colour comparator for live gates (lit sets only, order independent). */
export function sameColors(a: Map<number, Rgb>, b: Map<number, Rgb>): boolean {
  if (a.size !== b.size) return false
  for (const [key, color] of a) {
    const previous = b.get(key)
    if (!previous || !rgbEquals(previous, color)) return false
  }
  return true
}
