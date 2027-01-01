import { useSyncExternalStore } from 'react'

import type {
  GifAlignMode,
  GifLibraryItem,
  GifNumpadMode,
  GifPreparedFrames,
} from '@shared/gif'

import { api } from '@/shared/bridge'

export interface GifPrepareOptions {
  alignMode: GifAlignMode
  numpad: GifNumpadMode
  offsetX: number
  offsetRows: number
  scaleX: number
  /** Keyboard model id for family modules (picks the layout used by GIF alignment). */
  model?: string
}

export interface GifStoreState {
  library: GifLibraryItem[]
  libraryLoaded: boolean
  activeId: string | null
  prepared: GifPreparedFrames | null
  /** Working LED frames (editable in 创意工坊); index -> Record<led, hex>. */
  frames: Record<number, string>[]
  delays: number[]
  report: string
  gridSummary: string
  strategy: 'grid' | 'stretch' | ''
  loading: boolean
  preparing: boolean
  error: string | null
}

const initialState: GifStoreState = {
  library: [],
  libraryLoaded: false,
  activeId: null,
  prepared: null,
  frames: [],
  delays: [],
  report: '',
  gridSummary: '',
  strategy: '',
  loading: false,
  preparing: false,
  error: null,
}

let state: GifStoreState = { ...initialState }
const listeners = new Set<() => void>()
let initialized = false
let prepareSeq = 0
let prepareKey = ''

function setState(patch: Partial<GifStoreState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

export function subscribeGif(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getGifState(): GifStoreState {
  return state
}

export function useGifStore(): GifStoreState {
  return useSyncExternalStore(subscribeGif, getGifState, getGifState)
}

function materialize(prepared: GifPreparedFrames): Record<number, string>[] {
  return prepared.frames.map((frame) => {
    const record: Record<number, string> = {}
    for (let i = 0; i < frame.length; i++) {
      const color = frame[i]
      if (color) record[prepared.leds[i]] = color
    }
    return record
  })
}

function optionsKey(gifId: string, options: GifPrepareOptions): string {
  return [
    gifId,
    options.alignMode,
    options.numpad,
    Number(options.offsetX || 0).toFixed(2),
    Math.round(Number(options.offsetRows) || 0),
    Number(options.scaleX || 1).toFixed(3),
    options.model ?? '',
  ].join('|')
}

export async function refreshGifLibrary(): Promise<GifLibraryItem[]> {
  if (state.loading) return state.library
  setState({ loading: true, error: null })
  try {
    const library = await api.gif.list()
    setState({ library, libraryLoaded: true, loading: false })
    return library
  } catch (error) {
    setState({
      libraryLoaded: true,
      loading: false,
      error: error instanceof Error ? error.message : String(error),
    })
    return state.library
  }
}

export function initGifStore(): void {
  if (initialized) return
  initialized = true
  void refreshGifLibrary()
}

export async function prepareGif(
  gifId: string,
  options: GifPrepareOptions,
  force = false,
): Promise<void> {
  if (!gifId) return
  const key = optionsKey(gifId, options)
  if (!force && key === prepareKey && state.prepared && state.activeId === gifId) return
  prepareKey = key
  const seq = ++prepareSeq
  const switching = state.activeId !== gifId
  setState({
    preparing: true,
    error: null,
    activeId: gifId,
    ...(switching ? { prepared: null, frames: [], delays: [] } : {}),
  })
  try {
    const prepared = await api.gif.prepare({
      gifId,
      alignMode: options.alignMode,
      numpad: options.numpad,
      offsetX: options.offsetX,
      offsetRows: options.offsetRows,
      scaleX: options.scaleX,
      ...(options.model ? { model: options.model } : {}),
    })
    if (seq !== prepareSeq) return
    setState({
      prepared,
      frames: materialize(prepared),
      delays: [...prepared.delays],
      report: prepared.report,
      gridSummary: prepared.gridSummary,
      strategy: prepared.strategy,
      preparing: false,
      libraryLoaded: true,
    })
    // Refresh library metadata (frame count/dimensions get filled after the first decode).
    void refreshLibraryQuietly()
  } catch (error) {
    if (seq !== prepareSeq) return
    setState({
      preparing: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

async function refreshLibraryQuietly(): Promise<void> {
  try {
    const library = await api.gif.list()
    setState({ library, libraryLoaded: true })
  } catch {
    // Keep the previous list.
  }
}

export async function importGifDialog(): Promise<GifLibraryItem | null> {
  try {
    const item = await api.gif.import()
    if (!item) return null
    const library = await api.gif.list()
    setState({ library, libraryLoaded: true, error: null })
    return item
  } catch (error) {
    setState({ error: error instanceof Error ? error.message : String(error) })
    throw error
  }
}

export async function importGifPath(path: string): Promise<GifLibraryItem> {
  const item = await api.gif.importPath(path)
  const library = await api.gif.list()
  setState({ library, libraryLoaded: true, error: null })
  return item
}

export async function removeGif(gifId: string): Promise<void> {
  const library = await api.gif.remove(gifId)
  setState({ library })
  if (state.activeId === gifId) {
    prepareKey = ''
    prepareSeq++
    setState({
      activeId: null,
      prepared: null,
      frames: [],
      delays: [],
      report: '',
      gridSummary: '',
      strategy: '',
      preparing: false,
    })
  }
}

export async function renameGif(gifId: string, name: string): Promise<void> {
  const library = await api.gif.rename(gifId, name)
  setState({ library })
}
