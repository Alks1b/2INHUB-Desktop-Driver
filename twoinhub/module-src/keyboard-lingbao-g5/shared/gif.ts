/** DTOs shared between the main-process GIF decoder/aligner and the renderer. */

export type GifAlignMode = 'auto' | 'fill' | 'manual'
export type GifNumpadMode = 'auto' | 'skip' | 'keep'

export interface GifLibraryItem {
  id: string
  name: string
  fileName: string
  addedAt: string
  frameCount: number | null
  width: number | null
  height: number | null
  totalDurationMs: number | null
}

export interface GifPrepareRequest {
  gifId: string
  alignMode: GifAlignMode
  numpad: GifNumpadMode
  offsetX: number
  offsetRows: number
  scaleX: number
  /** Optional model id (family modules need it to pick the layout). */
  model?: string
}

/**
 * Compact LED frame set produced entirely by the main process.
 * `frames[frameIndex][slotIndex]` is a #RRGGBB color or null (off),
 * and `leds[slotIndex]` is the LED index it maps to.
 */
export interface GifPreparedFrames {
  id: string
  name: string
  width: number
  height: number
  frameCount: number
  delays: number[]
  leds: number[]
  frames: (string | null)[][]
  report: string
  gridSummary: string
  strategy: 'grid' | 'stretch'
  totalDurationMs: number
}
