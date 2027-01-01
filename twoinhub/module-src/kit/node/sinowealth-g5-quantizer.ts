/**
 * G5 2.4G live-stream colour quantizer.
 *
 * Ported from keyboard-k98pro/main/node/k98-quantizer.ts (which itself mirrors the
 * legacy StreamColorQuantizer HSV farthest-point sampling + k-medoids).
 * For the 0x13 direct protocol the payload is `[R,G,B,count,led...]` groups:
 * fewer colour groups => fewer 14-byte pages => lower wireless traffic / CPU.
 * Wired 520-byte single frames carry all 126 RGB values and never quantize.
 */
import { colorEntries, isBlack, type Rgb } from '../shared/color'

export const DEFAULT_PALETTE_SIZE = 16
export const MIN_PALETTE_SIZE = 4
export const TARGET_PAYLOAD_BYTES = 132

interface Swatch {
  key: number
  color: Rgb
  h: number
  s: number
  v: number
}

/** Budget colours from lit key count: payload ~= litKeys + 4 * colours. */
export function adaptivePaletteSize(litKeys: number, configuredMax: number): number {
  if (configuredMax <= 0) return 0
  const max = Math.max(1, Math.min(32, configuredMax))
  const budget = Math.floor((TARGET_PAYLOAD_BYTES - Math.max(0, litKeys)) / 4)
  return Math.max(Math.min(MIN_PALETTE_SIZE, max), Math.min(budget, max))
}

function toSwatch(key: number, color: Rgb): Swatch {
  const r = color.r / 255
  const g = color.g / 255
  const b = color.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let h = 0
  if (delta > 0.0001) {
    if (max === r) h = ((g - b) / delta + (g < b ? 6 : 0)) / 6
    else if (max === g) h = ((b - r) / delta + 2) / 6
    else h = ((r - g) / delta + 4) / 6
  }
  const s = max <= 0.0001 ? 0 : delta / max
  return { key, color, h, s, v: max }
}

function distance(a: Swatch, b: Swatch): number {
  let dh = Math.abs(a.h - b.h)
  if (dh > 0.5) dh = 1 - dh
  const chroma = Math.min(a.s, b.s)
  const hueCost = dh * (1.55 * chroma)
  const satCost = Math.abs(a.s - b.s) * 0.55
  const valCost = Math.abs(a.v - b.v) * 1.25
  return hueCost + satCost + valCost
}

function pickSeed(pixels: Swatch[]): Swatch {
  let best = pixels[0]
  let bestScore = -1
  for (const p of pixels) {
    const score = p.v * (0.35 + 0.65 * p.s)
    if (score > bestScore) {
      bestScore = score
      best = p
    }
  }
  return best
}

/** Quantize lit colours to at most `maxColors` real pixel colours (0 = disabled). */
export function quantize(colors: Map<number, Rgb>, maxColors: number): Map<number, Rgb> {
  const pixels: Swatch[] = []
  for (const [key, color] of colorEntries(colors)) {
    if (isBlack(color)) continue
    pixels.push(toSwatch(key, color))
  }
  const result = new Map<number, Rgb>()
  if (pixels.length === 0) return result

  const distinct = new Set<string>()
  for (const p of pixels) distinct.add(`${p.color.r},${p.color.g},${p.color.b}`)
  if (maxColors <= 0 || distinct.size <= maxColors) {
    for (const p of pixels) result.set(p.key, p.color)
    return result
  }

  const limit = Math.min(maxColors, pixels.length)
  const centers: Swatch[] = [pickSeed(pixels)]
  while (centers.length < limit) {
    let best: Swatch | null = null
    let bestDistance = -1
    for (const p of pixels) {
      let min = Number.MAX_VALUE
      for (const c of centers) {
        const d = distance(p, c)
        if (d < min) min = d
      }
      if (min > bestDistance) {
        bestDistance = min
        best = p
      }
    }
    if (!best || bestDistance < 0.06) break
    centers.push(best)
  }

  const assignment = new Int32Array(pixels.length).fill(-1)
  for (let iteration = 0; iteration < 2; iteration++) {
    let changed = false
    for (let i = 0; i < pixels.length; i++) {
      let nearest = 0
      let best = Number.MAX_VALUE
      for (let c = 0; c < centers.length; c++) {
        const d = distance(pixels[i], centers[c])
        if (d < best) {
          best = d
          nearest = c
        }
      }
      if (assignment[i] !== nearest) {
        assignment[i] = nearest
        changed = true
      }
    }
    if (!changed && iteration > 0) break

    for (let c = 0; c < centers.length; c++) {
      const members: number[] = []
      for (let i = 0; i < pixels.length; i++) if (assignment[i] === c) members.push(i)
      if (members.length === 0) continue
      if (members.length === 1) {
        centers[c] = pixels[members[0]]
        continue
      }
      let bestMedoid = centers[c]
      let bestCost = Number.MAX_VALUE
      for (const candidateIndex of members) {
        let cost = 0
        for (const otherIndex of members) cost += distance(pixels[candidateIndex], pixels[otherIndex])
        if (cost < bestCost) {
          bestCost = cost
          bestMedoid = pixels[candidateIndex]
        }
      }
      centers[c] = bestMedoid
    }
  }

  for (const p of pixels) {
    let bestColor = centers[0].color
    let best = Number.MAX_VALUE
    for (const c of centers) {
      const d = distance(p, c)
      if (d < best) {
        best = d
        bestColor = c.color
      }
    }
    result.set(p.key, bestColor)
  }
  return result
}
