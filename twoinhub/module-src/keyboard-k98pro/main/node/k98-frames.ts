import {
  BLACK,
  isBlack,
  rgbEquals,
  colorEntries,
  type Rgb,
} from '../../../kit/shared/color'

export {
  BLACK,
  WHITE,
  parseRgb,
  tryParseRgb,
  rgbToHex,
  rgbEquals,
  isBlack,
  colorEntries,
  type Rgb,
} from '../../../kit/shared/color'

export function frameChecksum(frame: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < 19 && i < frame.length; i++) sum += frame[i]
  return sum & 0xff
}

export const FRAME_LENGTH = 20
export const PAGE_SIZE = 14
export const STATIC_TABLE_LENGTH = 512
export const COLOR_FIELD_OFFSET = 21
export const SECOND_COLOR_FIELD_OFFSET = 25
export const TERMINATOR_OFFSET = 506

export function buildFrame(
  command: number,
  kind: number,
  page: number,
  pageData: Uint8Array,
  total?: number,
): Uint8Array {
  const frame = new Uint8Array(FRAME_LENGTH)
  frame[0] = 0x13
  frame[1] = command
  frame[2] = kind
  frame[3] = page
  const length = Math.min(PAGE_SIZE, pageData.length)
  frame[4] = command === 0x88 ? (total ?? 0) : length
  for (let i = 0; i < length; i++) frame[5 + i] = pageData[i]
  frame[19] = frameChecksum(frame)
  return frame
}

function writeColor(payload: Uint8Array, offset: number, color: Rgb): void {
  payload[offset] = color.r
  payload[offset + 1] = color.g
  payload[offset + 2] = color.b
}

export function buildStaticColorPayload(color: Rgb): Uint8Array {
  const payload = new Uint8Array(STATIC_TABLE_LENGTH)
  writeColor(payload, COLOR_FIELD_OFFSET, color)
  writeColor(payload, SECOND_COLOR_FIELD_OFFSET, color)
  payload[TERMINATOR_OFFSET] = 0x5a
  payload[TERMINATOR_OFFSET + 1] = 0xa5
  return payload
}

export const EFFECT_ID_OFFSET = 10
export const EFFECT_BRIGHTNESS_OFFSET = 58
export const EFFECT_RAINBOW_OFFSET = 59
export const EFFECT_SPEED_OFFSET = 61

const SINGLE_COLOR_TABLE = Buffer.from(
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABapQAAAAA=',
  'base64',
)

const RAINBOW_TABLE = Buffer.from(
  'AAAAAAAAAAAA/wD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABapQAAAAA=',
  'base64',
)

const EFFECT_COLOR_SLOTS: Record<number, number> = {
  1: 21,
  2: 42,
  4: 84,
  5: 105,
  7: 147,
  8: 168,
  10: 210,
  11: 231,
  12: 252,
  13: 273,
}

export function effectColorOffset(effectId: number): number {
  return EFFECT_COLOR_SLOTS[effectId] ?? 21
}

export function buildEffectColorPayload(
  color: Rgb,
  rainbow: boolean,
  effectId: number,
  brightness = 20,
): Uint8Array {
  const table = new Uint8Array((rainbow ? RAINBOW_TABLE : SINGLE_COLOR_TABLE).subarray())
  if (!rainbow) {
    const scale = effectId === 1 ? 1.0 : Math.max(0, Math.min(20, brightness)) / 20.0
    const offset = effectColorOffset(effectId)
    table[offset] = Math.round(color.r * scale)
    table[offset + 1] = Math.round(color.g * scale)
    table[offset + 2] = Math.round(color.b * scale)
  }
  return table
}

const EFFECT_TABLES: Record<number, Buffer> = {
  0: Buffer.from('AAMDAQAAEwQLAAAgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  1: Buffer.from('AAMDAQAAEwQLAAEgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  2: Buffer.from('AAMDAQAAEwQLAAIgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFAUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  3: Buffer.from('AAMDAQAAEwQLAAMgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  4: Buffer.from('AAMDAQAAEwQLAAQgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  5: Buffer.from('AAMDAQAAEwQLAAUgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  7: Buffer.from('AAMDAQAAEwQLAAcgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  8: Buffer.from('AAMDAQAAEwQLAAggAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  10: Buffer.from('AAMDAQAAEwQLAAogAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  11: Buffer.from('AAMDAQAAEwQLAAsgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFAUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  12: Buffer.from('AAMDAQAAEwQLAAwgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFAUUBRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  13: Buffer.from('AAMDAQAAEwQLAA0gAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFAUUBRQFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  15: Buffer.from('AAMDAQAAEwQLAA8gAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  16: Buffer.from('AAMDAQAAEwQLABAgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  17: Buffer.from('AAMDAQAAEwQLABEgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
  21: Buffer.from('AAMDAQAAEwQLARUgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=', 'base64'),
}

export function buildEffectPayload(
  effectId: number,
  brightness: number,
  speedLevel: number,
  rainbow: boolean,
): Uint8Array {
  const source = EFFECT_TABLES[effectId] ?? EFFECT_TABLES[1]
  const table = new Uint8Array(source.subarray())
  table[EFFECT_ID_OFFSET] = effectId
  const level = Math.max(0, Math.min(20, brightness))
  table[EFFECT_BRIGHTNESS_OFFSET] = level

  if (level < 20) {
    for (let offset = EFFECT_BRIGHTNESS_OFFSET; offset <= 124; offset += 2) {
      if (table[offset] > level && table[offset] <= 20) table[offset] = level
    }
  }

  if (effectId === 21) {
    table[24] = 4
  } else {
    const speed = Math.max(0, Math.min(5, speedLevel)) << 4
    for (let offset = EFFECT_RAINBOW_OFFSET; offset <= 85; offset += 2) {
      const mode = rainbow ? 7 : table[offset] & 0x0f
      table[offset] = speed | mode
    }
  }
  return table
}

export const PER_KEY_PLANE_SIZE = 126
export const PER_KEY_TABLE_LENGTH = PER_KEY_PLANE_SIZE * 3

export function buildPerKeyPayload(colors: Record<number, Rgb> | Map<number, Rgb>): Uint8Array {
  const table = new Uint8Array(PER_KEY_TABLE_LENGTH)
  const entries = colors instanceof Map ? colors.entries() : Object.entries(colors).map(([k, v]) => [Number(k), v] as [number, Rgb])
  for (const [index, color] of entries) {
    if (index < 0 || index >= PER_KEY_PLANE_SIZE) continue
    table[index] = color.r
    table[PER_KEY_PLANE_SIZE + index] = color.g
    table[PER_KEY_PLANE_SIZE * 2 + index] = color.b
  }
  return table
}

export function buildClockPayload(now: Date): Uint8Array {
  return buildClockFrame(now, 0x05, 0x60, 0x1b)
}

export function buildClockConfirmPayload(now: Date): Uint8Array {
  return buildClockFrame(now, 0xf5, 0xbf, 0x75)
}

function buildClockFrame(now: Date, tail1: number, tail2: number, tail3: number): Uint8Array {
  const data = new Uint8Array(14)
  data[0] = 0x2e
  const year = now.getFullYear()
  data[3] = year & 0xff
  data[4] = (year >> 8) & 0xff
  data[5] = now.getMonth() + 1
  data[6] = now.getDate()
  data[7] = now.getHours()
  data[8] = now.getMinutes()
  data[9] = now.getSeconds()
  data[10] = 0x01
  data[11] = tail1
  data[12] = tail2
  data[13] = tail3
  return data
}

export interface ColorGroup {
  color: Rgb
  keys: number[]
}

export const MAX_KEYS_PER_GROUP = 30

export function buildColorGroupPayload(groups: ColorGroup[], ledCount = 119): Uint8Array {
  if (groups.length === 0) return new Uint8Array(0)
  const ordered = groups
    .map((g) => ({
      color: g.color,
      keys: g.keys.filter((k) => k >= 0 && k < ledCount).sort((a, b) => a - b),
    }))
    .filter((g) => g.keys.length > 0)
    .sort((a, b) => a.keys[0] - b.keys[0])
  if (ordered.length === 0) return new Uint8Array(0)

  const payload: number[] = []
  let lastColor: Rgb | null = null
  let lastKey: number | null = null
  for (const group of ordered) {
    for (let off = 0; off < group.keys.length; off += MAX_KEYS_PER_GROUP) {
      const slice = group.keys.slice(off, off + MAX_KEYS_PER_GROUP)
      if (slice.length === 0) continue
      lastColor = group.color
      lastKey = slice[slice.length - 1]
      payload.push(group.color.r, group.color.g, group.color.b, slice.length)
      for (const k of slice) payload.push(k)
    }
  }
  if (payload.length === 0) return new Uint8Array(0)
  if (payload.length % PAGE_SIZE === 0 && lastColor && lastKey !== null) {
    payload.push(lastColor.r, lastColor.g, lastColor.b, 1, lastKey)
  }
  return Uint8Array.from(payload)
}

export function planFrame(
  colors: Record<number, Rgb> | Map<number, Rgb>,
  previous: Record<number, Rgb> | Map<number, Rgb> | null = null,
): { groups: ColorGroup[]; lit: Map<number, Rgb> } {
  const entries = colorEntries(colors)
  const lit = new Map<number, Rgb>()
  for (const [key, color] of entries) {
    if (!isBlack(color)) lit.set(key, color)
  }
  const groups: ColorGroup[] = []
  const prevEntries = previous ? colorEntries(previous) : []

  if (previous) {
    const turnedOff = prevEntries
      .filter(([key, color]) => !isBlack(color) && !lit.has(key))
      .map(([key]) => key)
    const uniqueSorted = [...new Set(turnedOff)].sort((a, b) => a - b)
    for (let i = 0; i < uniqueSorted.length; i += MAX_KEYS_PER_GROUP) {
      groups.push({ color: BLACK, keys: uniqueSorted.slice(i, i + MAX_KEYS_PER_GROUP) })
    }
  }

  const changed: Array<[number, Rgb]> = []
  const prevMap = new Map(prevEntries)
  for (const [key, color] of lit) {
    const p = prevMap.get(key)
    if (!previous || !p || !rgbEquals(p, color)) changed.push([key, color])
  }
  const byColor = new Map<string, { color: Rgb; keys: number[] }>()
  for (const [key, color] of changed) {
    const id = `${color.r},${color.g},${color.b}`
    let bucket = byColor.get(id)
    if (!bucket) {
      bucket = { color, keys: [] }
      byColor.set(id, bucket)
    }
    bucket.keys.push(key)
  }
  const sorted = [...byColor.values()].sort(
    (a, b) => a.color.r - b.color.r || a.color.g - b.color.g || a.color.b - b.color.b,
  )
  for (const bucket of sorted) {
    groups.push({ color: bucket.color, keys: bucket.keys.sort((a, b) => a - b) })
  }
  return { groups, lit }
}

export function planFullFrame(
  colors: Record<number, Rgb> | Map<number, Rgb>,
  previous: Record<number, Rgb> | Map<number, Rgb> | null = null,
): { groups: ColorGroup[]; lit: Map<number, Rgb> } {
  const entries = colorEntries(colors)
  const lit = new Map<number, Rgb>()
  const off = new Set<number>()
  for (const [key, color] of entries) {
    if (isBlack(color)) off.add(key)
    else lit.set(key, color)
  }
  if (previous) {
    for (const [key, color] of colorEntries(previous)) {
      if (!isBlack(color) && !lit.has(key)) off.add(key)
    }
  }
  const groups: ColorGroup[] = []
  const offList = [...off].sort((a, b) => a - b)
  for (let i = 0; i < offList.length; i += MAX_KEYS_PER_GROUP) {
    groups.push({ color: BLACK, keys: offList.slice(i, i + MAX_KEYS_PER_GROUP) })
  }
  const byColor = new Map<string, { color: Rgb; keys: number[] }>()
  for (const [key, color] of lit) {
    const id = `${color.r},${color.g},${color.b}`
    let bucket = byColor.get(id)
    if (!bucket) {
      bucket = { color, keys: [] }
      byColor.set(id, bucket)
    }
    bucket.keys.push(key)
  }
  const sorted = [...byColor.values()].sort(
    (a, b) => a.color.r - b.color.r || a.color.g - b.color.g || a.color.b - b.color.b,
  )
  for (const bucket of sorted) {
    groups.push({ color: bucket.color, keys: bucket.keys.sort((a, b) => a - b) })
  }
  return { groups, lit }
}
