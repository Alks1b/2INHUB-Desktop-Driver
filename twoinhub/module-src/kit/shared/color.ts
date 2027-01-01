/** Color helpers shared by every keyboard module's Node host and LED frame engines. */

export interface Rgb {
  r: number
  g: number
  b: number
}

export const BLACK: Rgb = { r: 0, g: 0, b: 0 }
export const WHITE: Rgb = { r: 255, g: 255, b: 255 }

export function parseRgb(text: string | null | undefined, fallback: Rgb = WHITE): Rgb {
  if (!text) return fallback
  const s = text.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return fallback
  return {
    r: Number.parseInt(s.slice(0, 2), 16),
    g: Number.parseInt(s.slice(2, 4), 16),
    b: Number.parseInt(s.slice(4, 6), 16),
  }
}

/** Returns null for invalid color text (matches .NET Rgb.Parse throwing). */
export function tryParseRgb(text: string | null | undefined): Rgb | null {
  if (typeof text !== 'string') return null
  const s = text.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null
  return {
    r: Number.parseInt(s.slice(0, 2), 16),
    g: Number.parseInt(s.slice(2, 4), 16),
    b: Number.parseInt(s.slice(4, 6), 16),
  }
}

export function rgbToHex(c: Rgb): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase()
}

export function rgbEquals(a: Rgb, b: Rgb): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b
}

export function isBlack(c: Rgb): boolean {
  return c.r === 0 && c.g === 0 && c.b === 0
}

export function colorEntries(
  colors: Record<number, Rgb> | Map<number, Rgb>,
): Array<[number, Rgb]> {
  if (colors instanceof Map) return [...colors.entries()]
  return Object.entries(colors).map(([key, color]) => [Number(key), color] as [number, Rgb])
}
