/**
 * Backend port of legacy's 旧版 GIF 管线 pipeline:
 *   GifGridDetector (grid), GifAligner (row/column DP + numpad), GifLighting (stretch).
 *
 * Runs only in the Electron main process. The renderer gets final LED frames.
 */
import type { GifAlignMode, GifNumpadMode, GifPreparedFrames } from '@shared/gif'
import {
  KEYBOARD_KEY_SLOTS,
  KEYBOARD_LAYOUT_HEIGHT,
  KEYBOARD_LAYOUT_WIDTH,
} from '@shared/keyboard-layout'

import type { DecodedGif } from './gif-decoder'

type RGB = [number, number, number]

interface LayoutKey {
  raw: string
  led: number
  x: number
  y: number
  w: number
  h: number
}

const KEYS: LayoutKey[] = KEYBOARD_KEY_SLOTS.map(([raw, x, y, w, h, led]) => ({
  raw,
  led,
  x,
  y,
  w,
  h,
}))
const ALL_LEDS = KEYS.map((k) => k.led)

export interface GifAlignOptions {
  alignMode: GifAlignMode
  numpad: GifNumpadMode
  offsetX: number
  offsetRows: number
  scaleX: number
}

interface GifCell {
  row: number
  col: number
  x0: number
  y0: number
  x1: number
  y1: number
}

interface GifGrid {
  canvasWidth: number
  canvasHeight: number
  background: RGB
  outline: boolean
  inverted: boolean
  pitch: number
  rows: GifCell[][]
}

interface CellPoint {
  cell: GifCell
  start: number
  end: number
  center: number
  width: number
}

interface KeyPoint {
  key: LayoutKey
  start: number
  end: number
  center: number
  width: number
}

const GAP_PENALTY = 0.45
const NO_OVERLAP_COST = 1.6
const SAMPLE_FRAMES = 18

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function sampleFrames(frames: Uint8ClampedArray[]): Uint8ClampedArray[] {
  const result: Uint8ClampedArray[] = []
  const step = Math.max(1, Math.floor(frames.length / SAMPLE_FRAMES))
  for (let i = 0; i < frames.length; i += step) {
    result.push(frames[i])
    if (result.length >= SAMPLE_FRAMES) break
  }
  return result
}

function findBackground(samples: Uint8ClampedArray[], width: number, height: number): RGB {
  const ring = new Map<number, { r: number; g: number; b: number; count: number }>()
  const whole = new Map<number, { r: number; g: number; b: number; count: number }>()
  const add = (
    table: Map<number, { r: number; g: number; b: number; count: number }>,
    key: number,
    r: number,
    g: number,
    b: number,
  ) => {
    const entry = table.get(key)
    if (entry) {
      entry.r += r
      entry.g += g
      entry.b += b
      entry.count++
    } else {
      table.set(key, { r, g, b, count: 1 })
    }
  }
  for (const frame of samples) {
    for (let y = 0; y < height; y += 2) {
      const edgeRow = y <= 2 || y >= height - 3
      const rowOffset = y * width * 4
      for (let x = 0; x < width; x += 2) {
        const i = rowOffset + x * 4
        const r = frame[i]
        const g = frame[i + 1]
        const b = frame[i + 2]
        const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5)
        add(whole, key, r, g, b)
        if (edgeRow || x <= 2 || x >= width - 3) add(ring, key, r, g, b)
      }
    }
  }
  const ringCount = [...ring.values()].reduce((sum, v) => sum + v.count, 0)
  const dominant = (table: Map<number, { r: number; g: number; b: number; count: number }>) => {
    let best: { r: number; g: number; b: number; count: number } | null = null
    for (const entry of table.values()) if (!best || entry.count > best.count) best = entry
    return best
  }
  let picked = ringCount > 0 ? dominant(ring) : null
  if (picked && picked.count * 2 < Math.max(1, ringCount)) picked = dominant(whole)
  if (!picked) picked = dominant(whole) ?? { r: 255, g: 255, b: 255, count: 1 }
  return [
    Math.round(picked.r / picked.count),
    Math.round(picked.g / picked.count),
    Math.round(picked.b / picked.count),
  ]
}

function buildUnionMask(
  samples: Uint8ClampedArray[],
  width: number,
  height: number,
  background: RGB,
): Uint8Array {
  const mask = new Uint8Array(width * height)
  for (const frame of samples) {
    for (let y = 0; y < height; y++) {
      const rowOffset = y * width
      const pixelRow = rowOffset * 4
      for (let x = 0; x < width; x++) {
        const index = rowOffset + x
        if (mask[index]) continue
        const i = pixelRow + x * 4
        const diff =
          Math.abs(frame[i] - background[0]) +
          Math.abs(frame[i + 1] - background[1]) +
          Math.abs(frame[i + 2] - background[2])
        if (diff > 72) mask[index] = 1
      }
    }
  }
  return mask
}

function horizontalRuns(mask: Uint8Array, width: number, y0: number, y1: number): Array<[number, number]> {
  const runs: Array<[number, number]> = []
  let start = -1
  let lastSet = -1
  for (let x = 0; x < width; x++) {
    let set = false
    for (let y = y0; y <= y1; y++) {
      if (mask[y * width + x]) {
        set = true
        break
      }
    }
    if (set) {
      if (start < 0) start = x
      lastSet = x
    } else if (start >= 0 && x - lastSet > 1) {
      runs.push([start, lastSet])
      start = -1
    }
  }
  if (start >= 0) runs.push([start, lastSet])
  return runs.filter(([s, e]) => s > 1 && e < width - 2)
}

function findRowBands(
  mask: Uint8Array,
  width: number,
  height: number,
  minRun: number,
): { bands: Array<[number, number]>; raw: Array<[number, number]> } {
  const maxRun = minRun <= 8 ? 140 : 70
  const separator = new Uint8Array(height)
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width
    let blocks = 0
    let runStart = -1
    for (let x = 0; x < width; x++) {
      if (mask[rowOffset + x]) {
        if (runStart < 0) runStart = x
        continue
      }
      if (runStart >= 0) {
        const len = x - runStart
        if (len >= minRun && len <= maxRun) blocks++
        runStart = -1
      }
    }
    if (runStart >= 0) {
      const len = width - runStart
      if (len >= minRun && len <= maxRun) blocks++
    }
    separator[y] = blocks < 2 ? 1 : 0
  }
  const raw: Array<[number, number]> = []
  let start = -1
  for (let y = 0; y < height; y++) {
    if (!separator[y]) {
      if (start < 0) start = y
      continue
    }
    if (start >= 0) {
      raw.push([start, y - 1])
      start = -1
    }
  }
  if (start >= 0) raw.push([start, height - 1])
  const candidates = raw.filter(([a, b]) => b - a + 1 >= 10 && b - a + 1 <= 70)
  if (candidates.length === 0) return { bands: candidates, raw }
  const med = median(candidates.map(([a, b]) => b - a + 1))
  return { bands: candidates.filter(([a, b]) => b - a + 1 >= med * 0.62), raw }
}

function extractSolidRows(
  mask: Uint8Array,
  width: number,
  bands: Array<[number, number]>,
  minKeyRun: number,
): GifCell[][] {
  const rows: GifCell[][] = []
  if (bands.length === 0) return rows
  const medHeight = median(bands.map(([a, b]) => b - a + 1))
  for (const [start, end] of bands) {
    const y1 = Math.min(end, start + medHeight)
    const segments = horizontalRuns(mask, width, start, y1).filter(
      ([s, e]) => e - s + 1 >= minKeyRun,
    )
    const covered = segments.reduce((sum, [s, e]) => sum + (e - s + 1), 0)
    if (segments.length < 2 || covered < width * 0.06) continue
    rows.push(
      segments.map(([s, e], col) => ({
        row: rows.length,
        col,
        x0: s,
        y0: start,
        x1: e,
        y1,
      })),
    )
  }
  return rows
}

function findBorderColumns(
  samples: Uint8ClampedArray[],
  mask: Uint8Array,
  width: number,
  y0: number,
  y1: number,
): Array<[number, number]> {
  const bandHeight = y1 - y0 + 1
  const bright = new Uint8Array(width)
  for (let x = 1; x < width - 1; x++) {
    let votes = 0
    for (const frame of samples) {
      let hits = 0
      for (let y = y0; y <= y1; y++) {
        if (!mask[y * width + x]) continue
        const i = (y * width + x) * 4
        if (luma(frame[i], frame[i + 1], frame[i + 2]) >= 168) hits++
      }
      if (hits >= bandHeight * 0.8) votes++
    }
    if (votes * 2 >= samples.length) bright[x] = 1
  }
  const runs: Array<[number, number]> = []
  let start = -1
  for (let x = 0; x < width; x++) {
    if (bright[x]) {
      if (start < 0) start = x
    } else if (start >= 0) {
      runs.push([start, x - 1])
      start = -1
    }
  }
  if (start >= 0) runs.push([start, width - 1])
  return runs.filter(([s, e]) => e - s + 1 <= 10 && s > 1 && e < width - 2)
}

function extractOutlineRows(
  samples: Uint8ClampedArray[],
  mask: Uint8Array,
  width: number,
  bands: Array<[number, number]>,
): GifCell[][] {
  const rows: GifCell[][] = []
  for (const [start, end] of bands) {
    const borders = findBorderColumns(samples, mask, width, start, end)
    if (borders.length < 6) continue
    const cells: GifCell[] = []
    for (let i = 1; i < borders.length; i++) {
      const x0 = borders[i - 1][1] + 1
      const x1 = borders[i][0] - 1
      if (x1 - x0 + 1 < 6) continue
      cells.push({ row: rows.length, col: cells.length, x0, x1, y0: start, y1: end })
    }
    if (cells.length >= 4) rows.push(cells)
  }
  return rows
}

function detectGrid(frames: Uint8ClampedArray[], width: number, height: number): GifGrid | null {
  if (frames.length === 0 || width < 32 || height < 32) return null
  const samples = sampleFrames(frames)
  const background = findBackground(samples, width, height)
  let mask = buildUnionMask(samples, width, height, background)
  const fineRun = Math.min(12, Math.max(5, Math.floor(width / 120)))

  let attempt = findRowBands(mask, width, height, 12)
  if (attempt.bands.length < 3) attempt = findRowBands(mask, width, height, fineRun)
  let bands = attempt.bands
  let inverted = false
  if (bands.length < 3) {
    const flipped = new Uint8Array(mask.length)
    for (let i = 0; i < mask.length; i++) flipped[i] = mask[i] ? 0 : 1
    let alt = findRowBands(flipped, width, height, 12)
    if (alt.bands.length < 3) alt = findRowBands(flipped, width, height, fineRun)
    if (alt.bands.length > bands.length) {
      mask = flipped
      bands = alt.bands
      inverted = true
    }
  }
  if (bands.length < 3) return null

  const solidRows = extractSolidRows(mask, width, bands, fineRun)
  const outlineRows = extractOutlineRows(samples, mask, width, bands)
  const score = (rows: GifCell[][]) => {
    const cells = rows.reduce((sum, r) => sum + r.length, 0)
    return rows.length < 4 ? cells / 4 : rows.length * 1000 + cells
  }
  let rows = solidRows
  let outline = false
  if (score(outlineRows) > score(solidRows)) {
    rows = outlineRows
    outline = true
  }
  if (rows.length === 0) return null
  const widths = rows.flat().map((c) => c.x1 - c.x0 + 1)
  // Prefer the real column pitch (distance between cell left edges) over
  // cell width * 1.06: wider cell gaps made the old estimate drift across
  // 15+ columns, pushing nav keys into the numpad region and shifting Num0.
  const diffs: number[] = []
  for (const row of rows) {
    const xs = row.map((c) => c.x0).sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) {
      const d = xs[i] - xs[i - 1]
      if (d >= 6) diffs.push(d)
    }
  }
  let pitch = widths.length > 0 ? median(widths) * 1.06 : 34
  if (diffs.length >= 4) {
    const rough = median(diffs)
    const unit = diffs.filter((d) => d >= rough * 0.6 && d <= rough * 1.35)
    if (unit.length >= 4) pitch = median(unit)
  }
  return {
    canvasWidth: width,
    canvasHeight: height,
    background,
    outline,
    inverted,
    pitch: pitch > 1 ? pitch : 34,
    rows,
  }
}

/* ----------------------------------------------------------- alignment */

function toPoint(cell: GifCell, gifLeft: number, gifPitch: number, options: GifAlignOptions): CellPoint {
  const start = ((cell.x0 - gifLeft) / gifPitch) * options.scaleX + options.offsetX
  const end = ((cell.x1 - gifLeft) / gifPitch) * options.scaleX + options.offsetX
  return { cell, start, end, center: (start + end) / 2, width: end - start }
}

function buildKeyRows(keys: LayoutKey[]): LayoutKey[][] {
  const heights = keys.map((k) => k.h).sort((a, b) => a - b)
  const medHeight = heights[heights.length >> 1]
  const tolerance = Math.max(0.5, medHeight * 0.6)
  const rows: LayoutKey[][] = []
  for (const key of [...keys].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows[rows.length - 1]
    if (row && Math.abs(row[0].y - key.y) <= tolerance) {
      row.push(key)
      continue
    }
    rows.push([key])
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x)
  return rows
}

function numpadLeftX(keys: LayoutKey[]): number {
  const tolerance = 0.6
  const groups = new Map<number, { x: number; count: number }>()
  for (const key of keys) {
    const bucket = Math.round(key.x / tolerance)
    const entry = groups.get(bucket)
    if (entry) {
      entry.x = Math.min(entry.x, key.x)
      entry.count++
    } else {
      groups.set(bucket, { x: key.x, count: 1 })
    }
  }
  const columns = [...groups.values()].sort((a, b) => b.x - a.x)
  if (columns.length >= 4) {
    const leftmost = Math.min(...columns.slice(0, 4).map((c) => c.x))
    if (keys.filter((k) => k.x >= leftmost).length >= 12) return leftmost
  }
  return Math.max(...keys.map((k) => k.x + k.w)) - 4.2
}

function pairCost(cell: CellPoint, key: KeyPoint): number {
  const overlap = Math.min(cell.end, key.end) - Math.max(cell.start, key.start)
  const centerDistance = Math.abs(cell.center - key.center)
  if (overlap > cell.width * 0.2 || overlap > 0.25) {
    return centerDistance * 0.08 + Math.max(0, cell.width - key.width) * 0.05
  }
  if (overlap > -0.25) return 0.25 + centerDistance * 0.1
  return NO_OVERLAP_COST + centerDistance * 0.2
}

function rowCost(cells: CellPoint[], keys: KeyPoint[]): number {
  const n = cells.length
  const m = keys.length
  if (n === 0 || m === 0) return 1
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = 0; i <= n; i++) table[i][0] = i * GAP_PENALTY
  for (let j = 0; j <= m; j++) table[0][j] = j * GAP_PENALTY
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const pair = table[i - 1][j - 1] + pairCost(cells[i - 1], keys[j - 1])
      table[i][j] = Math.min(pair, table[i - 1][j] + GAP_PENALTY, table[i][j - 1] + GAP_PENALTY)
    }
  }
  return table[n][m] / Math.max(n, m)
}

function alignRow(cells: CellPoint[], keys: KeyPoint[]): Array<[GifCell, LayoutKey]> {
  const n = cells.length
  const m = keys.length
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  const step: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = 0; i <= n; i++) cost[i][0] = i * GAP_PENALTY
  for (let j = 0; j <= m; j++) cost[0][j] = j * GAP_PENALTY
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const pair = cost[i - 1][j - 1] + pairCost(cells[i - 1], keys[j - 1])
      const skipCell = cost[i - 1][j] + GAP_PENALTY
      const skipKey = cost[i][j - 1] + GAP_PENALTY
      let best = pair
      let dir = 0
      if (skipCell < best) {
        best = skipCell
        dir = 1
      }
      if (skipKey < best) {
        best = skipKey
        dir = 2
      }
      cost[i][j] = best
      step[i][j] = dir
    }
  }
  const result: Array<[GifCell, LayoutKey]> = []
  let x = n
  let y = m
  while (x > 0 && y > 0) {
    if (step[x][y] === 0) {
      result.push([cells[x - 1].cell, keys[y - 1].key])
      x--
      y--
    } else if (step[x][y] === 1) x--
    else y--
  }
  return result.sort((a, b) => a[0].col - b[0].col)
}

function matchRows(
  grid: GifGrid,
  keyRows: LayoutKey[][],
  gifLeft: number,
  gifPitch: number,
  options: GifAlignOptions,
): number[] {
  const n = grid.rows.length
  const m = keyRows.length
  const cost: number[][] = Array.from({ length: n }, () => new Array<number>(m).fill(0))
  const keyTop = Math.min(...keyRows.flat().map((k) => k.y))
  const keyBottom = Math.max(...keyRows.flat().map((k) => k.y + k.h))
  const rowCenters = keyRows.map((r) => r.reduce((s, k) => s + k.y + k.h / 2, 0) / r.length)
  const rowPitch =
    rowCenters.length > 1 ? (rowCenters[rowCenters.length - 1] - rowCenters[0]) / (rowCenters.length - 1) : 1
  for (let i = 0; i < n; i++) {
    const cells = grid.rows[i].map((c) => toPoint(c, gifLeft, gifPitch, options))
    const gifCenterY = grid.rows[i].reduce((s, c) => s + (c.y0 + c.y1) / 2, 0) / grid.rows[i].length
    const guessedY = keyTop + (gifCenterY / Math.max(1, grid.canvasHeight)) * (keyBottom - keyTop)
    for (let j = 0; j < m; j++) {
      const keys = keyRows[j].map<KeyPoint>((key) => {
        const start = key.x
        const end = key.x + key.w
        return { key, start, end, center: (start + end) / 2, width: end - start }
      })
      const vertical = Math.abs(guessedY - rowCenters[j]) / Math.max(0.15, rowPitch)
      cost[i][j] = rowCost(cells, keys) + vertical * 0.22
    }
  }
  const ROW_GAP = 0.4
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  const step: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = 0; i <= n; i++) table[i][0] = i * ROW_GAP
  for (let j = 0; j <= m; j++) table[0][j] = j * ROW_GAP
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const pair = table[i - 1][j - 1] + cost[i - 1][j - 1]
      const skipGif = table[i - 1][j] + ROW_GAP
      const skipKey = table[i][j - 1] + ROW_GAP
      let best = pair
      let dir = 0
      if (skipGif < best) {
        best = skipGif
        dir = 1
      }
      if (skipKey < best) {
        best = skipKey
        dir = 2
      }
      table[i][j] = best
      step[i][j] = dir
    }
  }
  const assignment = new Array<number>(n).fill(-1)
  let x = n
  let y = m
  while (x > 0 && y > 0) {
    if (step[x][y] === 0) {
      assignment[x - 1] = y - 1
      x--
      y--
    } else if (step[x][y] === 1) x--
    else y--
  }
  return assignment
}

function isFunctionRow(row: LayoutKey[]): boolean {
  let count = 0
  for (const key of row) {
    if (/^F([1-9]|1[0-2])$/i.test(key.raw)) count++
  }
  return count >= 8
}

function sampleCell(frame: Uint8ClampedArray, width: number, height: number, cell: GifCell): RGB {
  const cellW = cell.x1 - cell.x0 + 1
  const cellH = cell.y1 - cell.y0 + 1
  const dx = Math.max(2, Math.floor(cellW * 0.18))
  const dy = Math.max(2, Math.floor(cellH * 0.22))
  const x0 = Math.min(width - 1, Math.max(0, cell.x0 + dx))
  const x1 = Math.max(x0, Math.min(width - 1, cell.x1 - dx))
  const y0 = Math.min(height - 1, Math.max(0, cell.y0 + dy))
  const y1 = Math.max(y0, Math.min(height - 1, cell.y1 - dy))
  let maxLuma = 0
  for (let y = y0; y <= y1; y++) {
    const row = y * width
    for (let x = x0; x <= x1; x++) {
      const i = (row + x) * 4
      const l = luma(frame[i], frame[i + 1], frame[i + 2])
      if (l > maxLuma) maxLuma = l
    }
  }
  if (maxLuma < 18) return [0, 0, 0]
  const threshold = maxLuma * 0.72
  let r = 0
  let g = 0
  let b = 0
  let count = 0
  for (let y = y0; y <= y1; y++) {
    const row = y * width
    for (let x = x0; x <= x1; x++) {
      const i = (row + x) * 4
      const l = luma(frame[i], frame[i + 1], frame[i + 2])
      if (l < threshold) continue
      r += frame[i]
      g += frame[i + 1]
      b += frame[i + 2]
      count++
    }
  }
  if (count === 0) return [0, 0, 0]
  const ar = r / count
  const ag = g / count
  const ab = b / count
  const avg = luma(ar, ag, ab)
  if (avg <= 18) return [0, 0, 0]
  const gain = (avg - 18) / avg
  return [
    Math.min(255, Math.round(ar * gain)),
    Math.min(255, Math.round(ag * gain)),
    Math.min(255, Math.round(ab * gain)),
  ]
}

function sampleCellDominant(
  frame: Uint8ClampedArray,
  width: number,
  height: number,
  cell: GifCell,
): RGB {
  const cellW = cell.x1 - cell.x0 + 1
  const cellH = cell.y1 - cell.y0 + 1
  const dx = Math.max(1, Math.floor(cellW * 0.1))
  const dy = Math.max(1, Math.floor(cellH * 0.18))
  const x0 = Math.min(width - 1, Math.max(0, cell.x0 + dx))
  const x1 = Math.max(x0, Math.min(width - 1, cell.x1 - dx))
  const y0 = Math.min(height - 1, Math.max(0, cell.y0 + dy))
  const y1 = Math.max(y0, Math.min(height - 1, cell.y1 - dy))
  const buckets = new Map<number, { r: number; g: number; b: number; count: number }>()
  let total = 0
  let nearWhite = 0
  for (let y = y0; y <= y1; y++) {
    const row = y * width
    for (let x = x0; x <= x1; x++) {
      const i = (row + x) * 4
      const r = frame[i]
      const g = frame[i + 1]
      const b = frame[i + 2]
      total++
      const l = luma(r, g, b)
      if (l < 20) continue
      if (r > 220 && g > 220 && b > 220) {
        nearWhite++
        continue
      }
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
      const entry = buckets.get(key)
      if (entry) {
        entry.r += r
        entry.g += g
        entry.b += b
        entry.count++
      } else {
        buckets.set(key, { r, g, b, count: 1 })
      }
    }
  }
  // 整格亮白（比如打字爱心小键盘的白色打字光标）应保留为白色；
  // 只有当白色占据样本区大部分面积时才判为亮白，避免把细白边/分隔线当成白色。
  if (total > 0 && nearWhite / total >= 0.45) return [255, 255, 255]
  if (buckets.size === 0) return [0, 0, 0]
  let best: { r: number; g: number; b: number; count: number } | null = null
  for (const entry of buckets.values()) if (!best || entry.count > best.count) best = entry
  if (!best) return [0, 0, 0]
  const ar = best.r / best.count
  const ag = best.g / best.count
  const ab = best.b / best.count
  const avg = luma(ar, ag, ab)
  if (avg <= 18) return [0, 0, 0]
  const gain = (avg - 18) / avg
  return [
    Math.min(255, Math.round(ar * gain)),
    Math.min(255, Math.round(ag * gain)),
    Math.min(255, Math.round(ab * gain)),
  ]
}

function toHex(rgb: RGB): string | null {
  if (rgb[0] + rgb[1] + rgb[2] === 0) return null
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`.toUpperCase()
}

function buildGridFrames(
  decoded: DecodedGif,
  grid: GifGrid,
  options: GifAlignOptions,
): { frames: (string | null)[][]; report: string; mappedKeys: number } {
  const { width, height, frames } = decoded
  let keys = KEYS.filter((k) => k.led >= 0)
  if (keys.length === 0) return { frames: [], report: '没有可用的配列', mappedKeys: 0 }
  const gifLeft = Math.min(...grid.rows.flat().map((c) => c.x0))
  const gifPitch = grid.pitch > 1 ? grid.pitch : 34
  const physicalLeft = Math.min(...keys.map((k) => k.x))
  const physicalPitch = 1
  const numLeft = numpadLeftX(keys)
  const numLeftU = (numLeft - physicalLeft) / physicalPitch

  let numpadMode: 'none' | 'skip' | 'map' = 'none'
  let mainKeys = keys
  const looksLikeNumpad =
    keys.filter((k) => k.x >= numLeft).length >= 12 &&
    new Set(keys.filter((k) => k.x >= numLeft).map((k) => Math.round(k.x / physicalPitch))).size >= 3
  if (looksLikeNumpad) {
    mainKeys = keys.filter((k) => k.x < numLeft)
    if (options.numpad === 'skip') numpadMode = 'skip'
    else {
      const gifRightU =
        Math.max(...grid.rows.flat().map((c) => toPoint(c, gifLeft, gifPitch, options).end))
      const covers = gifRightU >= numLeftU + 3.5
      numpadMode = covers || options.numpad === 'keep' ? 'map' : 'skip'
    }
  }
  keys = mainKeys
  let keyRows = buildKeyRows(keys)
  if (keyRows.length === 0) return { frames: [], report: '没有可用的配列', mappedKeys: 0 }

  const pairing = new Map<number, GifCell>()
  const report: string[] = [
    `GIF ${grid.rows.length} 行 / ${grid.rows.flat().length} 格 / 单元 ${grid.pitch.toFixed(1)}px / ${grid.outline ? '描边格' : '实心格'}`,
  ]
  if (numpadMode === 'skip') report.push('GIF 没画小键盘，已跳过小键盘')

  const rowAssignment = matchRows(grid, keyRows, gifLeft, gifPitch, options)
  for (let r = 0; r < grid.rows.length; r++) {
    const row = grid.rows[r]
    if (row.length === 0) continue
    const assigned = rowAssignment[r]
    if (assigned < 0) continue
    const targetIndex = assigned + options.offsetRows
    if (targetIndex < 0 || targetIndex >= keyRows.length) continue
    const target = keyRows[targetIndex]
    if (target.length === 0) continue
    const cells = row
      .filter((c) => numpadMode !== 'map' || toPoint(c, gifLeft, gifPitch, options).center < numLeftU)
      .map((c) => toPoint(c, gifLeft, gifPitch, options))
    if (cells.length === 0) continue
    const targets: KeyPoint[] = target.map((key) => {
      const start = (key.x - physicalLeft) / physicalPitch
      const end = (key.x + key.w - physicalLeft) / physicalPitch
      return { key, start, end, center: (start + end) / 2, width: end - start }
    })
    const pairs: Array<[GifCell, LayoutKey]> =
      isFunctionRow(target) && row.length >= 13
        ? cells.slice(0, Math.min(cells.length, targets.length)).map((point, i) => [point.cell, targets[i].key])
        : alignRow(cells, targets)
    let mapped = 0
    for (const [cell, key] of pairs) {
      if (pairing.has(key.led)) continue
      pairing.set(key.led, cell)
      mapped++
    }
    report.push(`行${r}→键盘行${targetIndex}: GIF ${row.length} 格 → ${target.length} 键，配上 ${mapped}`)
  }

  if (numpadMode === 'map') {
    // 98/99 全键模板会把整张键盘画在等比画布上：主键区有格子，右侧
    // 导航列+小键盘、顶部 F 区则是没有分格的背景块。主键按格子配完后，
    // 其余键用同一套网格坐标延伸过去采样——这样导航列、F 区和小键盘
    // （包括 2u 的 Num0）都落在正确位置，而不是漏掉或整体挤压。
    const extended = extendKeysByGrid(
      KEYS.filter((k) => k.led >= 0),
      grid,
      rowAssignment,
      keyRows,
      gifLeft,
      gifPitch,
      numLeft,
      options,
      pairing,
      width,
      height,
    )
    if (extended.numpad > 0) report.push(`小键盘按块对齐 ${extended.numpad} 键`)
    if (extended.other > 0) report.push(`补齐导航/功能键 ${extended.other} 键`)
  }
  if (pairing.size === 0) return { frames: [], report: '未能对齐任何键位', mappedKeys: 0 }

  const extras: Array<{ led: number; cell: GifCell }> = []
  const pairedCells = new Set(pairing.values())
  const allCells = grid.rows.flat()
  // Grid cells inside the numpad area are represented by the proportional
  // block samples above; don't also fold them into main keys as "extras".
  const numpadCells = new Set(
    numpadMode === 'map'
      ? allCells.filter((c) => toPoint(c, gifLeft, gifPitch, options).center >= numLeftU)
      : [],
  )
  if (pairedCells.size < allCells.length) {
    const kTop = Math.min(...keyRows.flat().map((k) => k.y))
    const kBottom = Math.max(...keyRows.flat().map((k) => k.y + k.h))
    const allKeys = keyRows.flat()
    for (const cell of allCells) {
      if (pairedCells.has(cell) || numpadCells.has(cell)) continue
      const pt = toPoint(cell, gifLeft, gifPitch, options)
      const cu = (pt.start + pt.end) / 2
      const cv = kTop + (((cell.y0 + cell.y1) / 2) / Math.max(1, grid.canvasHeight)) * (kBottom - kTop)
      let best: LayoutKey | null = null
      let bestCost = Number.MAX_VALUE
      for (const key of allKeys) {
        const ku = key.x + key.w / 2
        const kv = key.y + key.h / 2
        const cost = Math.abs(ku - cu) + Math.abs(kv - cv) * 0.8
        if (cost < bestCost) {
          bestCost = cost
          best = key
        }
      }
      if (best) extras.push({ led: best.led, cell })
    }
    if (extras.length > 0) report.push(`就近并入 ${extras.length} 格`)
  }
  const pairedMainCells = [...pairedCells].filter((c) => c.row >= 0).length
  const leftover = allCells.length - pairedMainCells - numpadCells.size
  if (leftover > 0 && extras.length === 0 && pairing.size < KEYS.length) {
    report.push(`另有 ${leftover} 格没对上键位（可在对齐里微调偏移/缩放）`)
  }
  report.push(`合计 ${pairing.size} 键参与灯效`)

  const outFrames: (string | null)[][] = []
  for (const frame of frames) {
    const colors = new Map<number, RGB>()
    for (const [led, cell] of pairing) {
      colors.set(led, cell.row < 0 ? sampleCellDominant(frame, width, height, cell) : sampleCell(frame, width, height, cell))
    }
    for (const { led, cell } of extras) {
      const c = sampleCell(frame, width, height, cell)
      const prev = colors.get(led)
      colors.set(
        led,
        prev
          ? [Math.max(prev[0], c[0]), Math.max(prev[1], c[1]), Math.max(prev[2], c[2])]
          : c,
      )
    }
    outFrames.push(ALL_LEDS.map((led) => (colors.has(led) ? toHex(colors.get(led)!) : null)))
  }
  return { frames: outFrames, report: report.join('；'), mappedKeys: pairing.size }
}

function extendKeysByGrid(
  keys: LayoutKey[],
  grid: GifGrid,
  rowAssignment: number[],
  keyRows: LayoutKey[][],
  gifLeft: number,
  gifPitch: number,
  numLeft: number,
  options: GifAlignOptions,
  pairing: Map<number, GifCell>,
  canvasWidth: number,
  canvasHeight: number,
): { numpad: number; other: number } {
  // Fit vertical grid-row centres to keyboard row centres, so rows without
  // detected cells (the merged F row / bottom rows) still extrapolate onto
  // the corresponding background band of the template.
  const samples: Array<[number, number]> = []
  for (let r = 0; r < grid.rows.length; r++) {
    const row = grid.rows[r]
    if (row.length === 0) continue
    const assigned = rowAssignment[r]
    if (assigned < 0) continue
    const targetIndex = assigned + options.offsetRows
    if (targetIndex < 0 || targetIndex >= keyRows.length) continue
    const target = keyRows[targetIndex]
    if (target.length === 0) continue
    const gifY = row.reduce((sum, c) => sum + (c.y0 + c.y1) / 2, 0) / row.length
    const keyY = target.reduce((sum, k) => sum + k.y + k.h / 2, 0) / target.length
    samples.push([keyY, gifY])
  }
  let ySlope = gifPitch
  let yIntercept = 0
  if (samples.length >= 2) {
    const n = samples.length
    const meanKey = samples.reduce((sum, p) => sum + p[0], 0) / n
    const meanGif = samples.reduce((sum, p) => sum + p[1], 0) / n
    let num = 0
    let den = 0
    for (const [keyY, gifY] of samples) {
      num += (keyY - meanKey) * (gifY - meanGif)
      den += (keyY - meanKey) * (keyY - meanKey)
    }
    if (den > 0.01) {
      ySlope = num / den
      yIntercept = meanGif - ySlope * meanKey
    }
  } else if (samples.length === 1) {
    yIntercept = samples[0][1] - ySlope * samples[0][0]
  } else {
    return { numpad: 0, other: 0 }
  }
  if (!(ySlope > 2)) ySlope = gifPitch

  const scaleX = Math.max(0.01, options.scaleX)
  const xPixel = (u: number) => gifLeft + ((u - options.offsetX) / scaleX) * gifPitch
  const yPixel = (v: number) => yIntercept + ySlope * v
  const halfH = Math.max(4, Math.abs(ySlope) * 0.4)
  const gridLeft = gifLeft + 1
  const gridRight = Math.max(...grid.rows.flat().map((c) => c.x1)) - 2

  let numpad = 0
  let other = 0
  for (const key of keys) {
    if (pairing.has(key.led)) continue
    const cx = xPixel(key.x + key.w / 2)
    const cy = yPixel(key.y + key.h / 2)
    if (cx < 0 || cx > canvasWidth || cy < 0 || cy > canvasHeight) continue
    const left = xPixel(key.x)
    const right = xPixel(key.x + key.w)
    const halfW = Math.max(1, Math.abs(right - left) / 2)
    const inset = Math.max(1, Math.round(halfW * 0.12))
    const x0 = Math.max(gridLeft, Math.round(cx - halfW + inset))
    const x1 = Math.min(gridRight, Math.round(cx + halfW - inset))
    if (x1 - x0 < 2) continue
    pairing.set(key.led, {
      row: -1,
      col: -1,
      x0,
      y0: Math.round(cy - halfH),
      x1,
      y1: Math.round(cy + halfH),
    })
    if (key.x >= numLeft) numpad++
    else other++
  }
  return { numpad, other }
}

function buildStretchFrames(
  decoded: DecodedGif,
  grid: GifGrid | null,
): { frames: (string | null)[][]; report: string } {
  const { width, height, frames } = decoded
  const out: (string | null)[][] = []
  for (const frame of frames) {
    out.push(
      KEYS.map((key) => {
        const u = (key.x + key.w / 2) / KEYBOARD_LAYOUT_WIDTH
        const v = (key.y + key.h / 2) / KEYBOARD_LAYOUT_HEIGHT
        const x = Math.max(0, Math.min(width - 1, Math.round(u * (width - 1))))
        const y = Math.max(0, Math.min(height - 1, Math.round(v * (height - 1))))
        const i = (y * width + x) * 4
        if (frame[i + 3] < 16) return null
        const rgb: RGB = [frame[i], frame[i + 1], frame[i + 2]]
        return toHex(rgb)
      }),
    )
  }
  const report = grid
    ? `整图铺满：${frames.length} 帧铺到 ${KEYS.length} 键上`
    : `未识别键位格，按整图铺满处理：${frames.length} 帧铺到 ${KEYS.length} 键上`
  return { frames: out, report }
}

/** Entry point: decode result -> prepared LED frames for the renderer. */
export function alignGifToKeyboard(
  decoded: DecodedGif,
  options: GifAlignOptions,
  gifId: string,
  gifName: string,
): GifPreparedFrames {
  const { width, height, frames, delays } = decoded
  const totalDurationMs = delays.reduce((sum, d) => sum + (d > 0 ? d : 0), 0)
  let grid: GifGrid | null = null
  try {
    grid = detectGrid(frames, width, height)
  } catch {
    grid = null
  }
  const gridSummary = grid
    ? `${grid.rows.length} 行 / ${grid.rows.flat().length} 格 / 单元 ${grid.pitch.toFixed(1)}px / ${grid.outline ? '描边格' : '实心格'}${grid.inverted ? ' / 黑键白底' : ''}`
    : '未识别键位格'

  let strategy: 'grid' | 'stretch' = 'stretch'
  let preparedFrames: (string | null)[][] = []
  let report = ''
  if (options.alignMode === 'fill') {
    const result = buildStretchFrames(decoded, grid)
    preparedFrames = result.frames
    report = result.report
  } else if (grid) {
    try {
      const result = buildGridFrames(decoded, grid, options)
      if (result.frames.length > 0) {
        preparedFrames = result.frames
        report = result.report
        strategy = 'grid'
      }
    } catch {
      preparedFrames = []
    }
    if (preparedFrames.length === 0) {
      const result = buildStretchFrames(decoded, grid)
      preparedFrames = result.frames
      report = `没认出键位格，已按整图铺满处理；${result.report}`
      strategy = 'stretch'
    }
  } else {
    const result = buildStretchFrames(decoded, null)
    preparedFrames = result.frames
    report = result.report
    strategy = 'stretch'
  }

  return {
    id: gifId,
    name: gifName,
    width,
    height,
    frameCount: preparedFrames.length,
    delays,
    leds: ALL_LEDS,
    frames: preparedFrames,
    report,
    gridSummary,
    strategy,
    totalDurationMs,
  }
}
