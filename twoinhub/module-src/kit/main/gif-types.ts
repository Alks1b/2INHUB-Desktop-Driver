import type { GifAlignMode, GifNumpadMode } from '@shared/gif'

/** Options accepted by a module's alignGifToKeyboard implementation. */
export interface GifAlignOptions {
  alignMode: GifAlignMode
  numpad: GifNumpadMode
  offsetX: number
  offsetRows: number
  scaleX: number
  /** Optional keyboard model id for family modules that ship multiple layouts. */
  model?: string
}
