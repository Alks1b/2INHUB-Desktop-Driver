import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'

import { dialog } from 'electron'

import type { GifLibraryItem, GifPrepareRequest, GifPreparedFrames } from '@shared/gif'

import type { GifAlignOptions } from './gif-types'

interface StoredGifEntry {
  id: string
  name: string
  fileName: string
  addedAt: string
  frameCount?: number
  width?: number
  height?: number
  totalDurationMs?: number
}

const MAX_GIF_IMPORT_BYTES = 32 * 1024 * 1024
/** Sample files bundled by older builds; removed from existing libraries on startup. */
const DEFAULT_LEGACY_SAMPLE_FILES = ['3月8视频87.gif', '75.gif', '霹雳无敌灯效全键通用.gif']

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function makeId(fileName: string, salt: string): string {
  return `gif-${createHash('sha1').update(`${fileName}:${salt}`).digest('hex').slice(0, 12)}`
}

function safeName(fileName: string): string {
  return basename(fileName).replace(/[\\/:*?"<>|]/g, '_')
}

/** A stored GIF entry must point to a plain .gif basename inside the library directory. */
function isSafeGifFileName(fileName: string): boolean {
  return (
    typeof fileName === 'string' &&
    fileName.length > 0 &&
    fileName.length <= 255 &&
    !/[\\/]/.test(fileName) &&
    fileName !== '.' &&
    fileName !== '..' &&
    basename(fileName) === fileName &&
    extname(fileName).toLowerCase() === '.gif'
  )
}

interface GifLibraryLockState {
  chains: Map<string, Promise<void>>
}

function gifLibraryLockState(): GifLibraryLockState {
  const key = Symbol.for('twoinhub.gif-library-lock-v1')
  const host = globalThis as unknown as Record<symbol, GifLibraryLockState | undefined>
  if (!host[key]) host[key] = { chains: new Map() }
  return host[key] as GifLibraryLockState
}

/**
 * Main-process GIF library + decoder/aligner service.
 * All GIF parsing/composition/alignment stays here; the renderer only receives
 * prepared LED frames and renders/interacts with them.
 */
export class GifService {
  private entries: StoredGifEntry[] | null = null
  private readonly preparedCache = new Map<string, GifPreparedFrames>()

  private worker: Worker | null = null
  private workerSeq = 0
  private readonly workerWaiters = new Map<
    number,
    { worker: Worker; resolve: (value: { prepared?: GifPreparedFrames; meta?: { frameCount: number; width: number; height: number; totalDurationMs: number } }) => void; reject: (error: Error) => void }
  >()

  private readonly importsDir: string
  private readonly legacySampleFiles: Set<string>

  constructor(
    private readonly libraryDir: string,
    private readonly sampleDir: string,
    private readonly legacyLibraryDirs: string[] = [],
    /** Bundled sample file names that old builds copied into libraries and should be pruned. */
    legacySampleFiles: string[] = DEFAULT_LEGACY_SAMPLE_FILES,
  ) {
    this.legacySampleFiles = new Set(legacySampleFiles)
    this.importsDir = join(dirname(libraryDir), 'imports')
  }

  /**
   * Merge GIFs that older builds kept inside a model-scoped folder into the
   * shared library. Existing entries/files win; only missing ones are copied.
   */
  private async mergeLegacyLibraries(entries: StoredGifEntry[]): Promise<boolean> {
    let changed = false
    for (const legacyDir of this.legacyLibraryDirs) {
      if (!legacyDir || resolve(legacyDir) === resolve(this.libraryDir)) continue
      let legacyEntries: StoredGifEntry[] = []
      try {
        const raw = await readFile(join(legacyDir, 'index.json'), 'utf8')
        const parsed: unknown = JSON.parse(raw)
        if (!Array.isArray(parsed)) continue
        legacyEntries = parsed.filter(
          (item): item is StoredGifEntry =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as StoredGifEntry).id === 'string' &&
            typeof (item as StoredGifEntry).fileName === 'string' &&
            isSafeGifFileName((item as StoredGifEntry).fileName),
        )
      } catch {
        continue
      }
      for (const legacy of legacyEntries) {
        if (entries.some((item) => item.id === legacy.id || item.fileName === legacy.fileName)) continue
        const source = join(legacyDir, legacy.fileName)
        if (!existsSync(source)) continue
        let fileName = safeName(legacy.fileName)
        if (existsSync(join(this.libraryDir, fileName))) {
          const base = basename(fileName, extname(fileName))
          const ext = extname(fileName)
          let counter = 2
          while (existsSync(join(this.libraryDir, fileName))) {
            fileName = safeName(`${base} (${counter})${ext}`)
            counter += 1
          }
        }
        try {
          await copyFile(source, join(this.libraryDir, fileName))
        } catch {
          continue
        }
        entries.push({ ...legacy, fileName })
        changed = true
      }
    }
    return changed
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker
    const workerPath = join(__dirname, 'gif-worker.cjs')
    const worker = new Worker(workerPath)
    worker.on('message', (message: { id: number; ok: boolean; error?: string; prepared?: GifPreparedFrames; meta?: { frameCount: number; width: number; height: number; totalDurationMs: number } }) => {
      const waiter = this.workerWaiters.get(message.id)
      if (!waiter || waiter.worker !== worker) return
      this.workerWaiters.delete(message.id)
      if (message.ok) waiter.resolve({ prepared: message.prepared, meta: message.meta })
      else waiter.reject(new Error(message.error || 'GIF 解码失败'))
    })
    const failWorker = (error: Error): void => {
      if (this.worker === worker) this.worker = null
      for (const [id, waiter] of [...this.workerWaiters]) {
        if (waiter.worker !== worker) continue
        this.workerWaiters.delete(id)
        waiter.reject(error)
      }
    }
    worker.on('error', (error) => failWorker(error))
    worker.on('exit', () => failWorker(new Error('GIF 解码线程已退出')))
    this.worker = worker
    return worker
  }

  private runWorkerPrepare(
    filePath: string,
    gifId: string,
    gifName: string,
    options: GifAlignOptions,
  ): Promise<{ prepared?: GifPreparedFrames; meta?: { frameCount: number; width: number; height: number; totalDurationMs: number } }> {
    const worker = this.ensureWorker()
    const id = ++this.workerSeq
    return new Promise((resolvePromise, reject) => {
      this.workerWaiters.set(id, { worker, resolve: resolvePromise, reject })
      worker.postMessage({ id, type: 'prepare', filePath, gifId, gifName, options })
    })
  }

  private runWorkerDecode(filePath: string): Promise<{ prepared?: GifPreparedFrames; meta?: { frameCount: number; width: number; height: number; totalDurationMs: number } }> {
    const worker = this.ensureWorker()
    const id = ++this.workerSeq
    return new Promise((resolvePromise, reject) => {
      this.workerWaiters.set(id, { worker, resolve: resolvePromise, reject })
      worker.postMessage({ id, type: 'decode', filePath })
    })
  }

  /**
   * The GIF library index is shared by every keyboard module backend (each bundles its
   * own copy of this service in the same Electron main process). Serialize all index
   * read-modify-write sections through a process-wide lock keyed by library directory.
   */
  private withLibraryLock<T>(job: () => Promise<T>): Promise<T> {
    const state = gifLibraryLockState()
    const key = resolve(this.libraryDir)
    const previous = state.chains.get(key) ?? Promise.resolve()
    const run = previous.then(job, job)
    const next = run.then(
      () => undefined,
      () => undefined,
    )
    state.chains.set(key, next)
    return run
  }

  dispose(): void {
    if (this.worker) {
      void this.worker.terminate()
      this.worker = null
    }
    for (const waiter of this.workerWaiters.values()) waiter.reject(new Error('GIF 服务已关闭'))
    this.workerWaiters.clear()
  }

  private get indexPath(): string {
    return join(this.libraryDir, 'index.json')
  }

  async init(): Promise<void> {
    return this.withLibraryLock(() => this.initLocked())
  }

  private async initLocked(): Promise<void> {
    await mkdir(this.libraryDir, { recursive: true })
    await mkdir(this.importsDir, { recursive: true })
    const entries = await this.loadEntries()
    let changed = false

    // Drop bundled samples from older builds so they do not linger in existing libraries.
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i]
      if (!this.legacySampleFiles.has(entry.fileName)) continue
      entries.splice(i, 1)
      changed = true
      try {
        await unlink(join(this.libraryDir, entry.fileName))
      } catch {
        // Missing file is fine; index is authoritative.
      }
    }

    // Ensure every bundled sample exists (first run and after sample updates).
    try {
      await mkdir(this.sampleDir, { recursive: true })
      const samples = (await readdir(this.sampleDir)).filter((f) => /\.gif$/i.test(f))
      for (const file of samples) {
        const fileName = safeName(file)
        const source = join(this.sampleDir, file)
        const target = join(this.libraryDir, fileName)
        let needsCopy = !existsSync(target)
        if (!needsCopy) {
          try {
            const [bundled, existing] = await Promise.all([readFile(source), readFile(target)])
            if (!bundled.equals(existing)) needsCopy = true
          } catch {
            needsCopy = true
          }
        }
        if (needsCopy) await copyFile(source, target)
        let entry = entries.find((item) => item.fileName === fileName)
        if (!entry) {
          entry = {
            id: makeId(file, 'sample'),
            name: basename(file, extname(file)),
            fileName,
            addedAt: new Date().toISOString(),
          }
          entries.push(entry)
          changed = true
        }
      }
    } catch {
      // Samples are optional; user can import their own GIFs.
    }
    if (await this.mergeLegacyLibraries(entries)) changed = true
    if (changed) await this.saveEntries()
  }

  async list(): Promise<GifLibraryItem[]> {
    return this.withLibraryLock(async () => {
      const entries = await this.loadEntries()
      return entries.map((entry) => this.toItem(entry))
    })
  }

  async importFromDialog(): Promise<GifLibraryItem | null> {
    await mkdir(this.importsDir, { recursive: true })
    const result = await dialog.showOpenDialog({
      title: '选择 GIF 灯效文件',
      defaultPath: this.importsDir,
      filters: [{ name: 'GIF 文件', extensions: ['gif'] }],
      properties: ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return this.importPath(result.filePaths[0])
  }

  async importPath(sourcePath: string): Promise<GifLibraryItem> {
    return this.withLibraryLock(() => this.importPathLocked(sourcePath))
  }

  private async importPathLocked(sourcePath: string): Promise<GifLibraryItem> {
    if (!sourcePath || typeof sourcePath !== 'string') throw new Error('无效的 GIF 路径')
    const full = resolve(sourcePath)
    let info
    try {
      info = await stat(full)
    } catch {
      throw new Error('GIF 文件不存在或无法读取')
    }
    if (!info.isFile()) throw new Error('选择的路径不是文件')
    if (extname(full).toLowerCase() !== '.gif') throw new Error('仅支持导入 .gif 文件')
    if (info.size > MAX_GIF_IMPORT_BYTES) throw new Error('GIF 文件超过 32 MB，请压缩后再导入')

    const buffer = await readFile(full)
    // Decode on the worker thread: a 300-frame GIF takes ~2s and must not freeze
    // Electron's main process (window controls / IPC / device polling).
    const decodedMeta = (await this.runWorkerDecode(full)).meta
    if (!decodedMeta || decodedMeta.frameCount === 0) throw new Error('GIF 中没有可解码的帧')

    await mkdir(this.libraryDir, { recursive: true })
    const entries = await this.loadEntries()

    // Reuse an existing library entry when the same file (name + bytes) is already imported.
    const base = basename(full, extname(full))
    const id = makeId(basename(full), String(buffer.length) + ':' + buffer.subarray(0, 4096).toString('hex'))
    let entry = entries.find((item) => item.id === id)
    if (!entry) {
      const ext = extname(full)
      let fileName = safeName(basename(full))
      let counter = 2
      while (existsSync(join(this.libraryDir, fileName))) {
        fileName = safeName(`${base} (${counter})${ext}`)
        counter++
      }
      const target = join(this.libraryDir, fileName)
      try {
        await copyFile(full, target)
      } catch {
        throw new Error('无法将 GIF 复制到素材库')
      }
      entry = {
        id,
        name: base,
        fileName,
        addedAt: new Date().toISOString(),
      }
      entries.push(entry)
    }

    entry.frameCount = decodedMeta.frameCount
    entry.width = decodedMeta.width
    entry.height = decodedMeta.height
    entry.totalDurationMs = decodedMeta.totalDurationMs
    await this.saveEntries()
    return this.toItem(entry)
  }

  async remove(gifId: string): Promise<GifLibraryItem[]> {
    return this.withLibraryLock(() => this.removeLocked(gifId))
  }

  private async removeLocked(gifId: string): Promise<GifLibraryItem[]> {
    const entries = await this.loadEntries()
    const index = entries.findIndex((item) => item.id === gifId)
    if (index >= 0) {
      const [removed] = entries.splice(index, 1)
      if (!isSafeGifFileName(removed.fileName)) {
        throw new Error('GIF 素材文件名无效')
      }
      const target = join(this.libraryDir, removed.fileName)
      try {
        await unlink(target)
      } catch {
        // Missing file is fine; index is authoritative.
      }
      await this.saveEntries()
      for (const key of [...this.preparedCache.keys()]) {
        if (key.startsWith(`${gifId}|`)) this.preparedCache.delete(key)
      }
    }
    return entries.map((entry) => this.toItem(entry))
  }

  async rename(gifId: string, name: string): Promise<GifLibraryItem[]> {
    return this.withLibraryLock(() => this.renameLocked(gifId, name))
  }

  private async renameLocked(gifId: string, name: string): Promise<GifLibraryItem[]> {
    const trimmed = typeof name === 'string' ? name.trim() : ''
    if (!trimmed) throw new Error('名称不能为空')
    if (trimmed.length > 60) throw new Error('名称不能超过 60 个字符')
    const entries = await this.loadEntries()
    const entry = entries.find((item) => item.id === gifId)
    if (!entry) throw new Error('GIF 素材不存在')
    entry.name = trimmed
    await this.saveEntries()
    return entries.map((item) => this.toItem(item))
  }

  async prepare(request: GifPrepareRequest): Promise<GifPreparedFrames> {
    return this.withLibraryLock(() => this.prepareLocked(request))
  }

  private async prepareLocked(request: GifPrepareRequest): Promise<GifPreparedFrames> {
    if (!request || typeof request.gifId !== 'string') throw new Error('无效的 GIF 请求')
    const entries = await this.loadEntries()
    const entry = entries.find((item) => item.id === request.gifId)
    if (!entry) throw new Error('GIF 素材不存在')
    if (!isSafeGifFileName(entry.fileName)) throw new Error('GIF 素材文件名无效')

    const model = typeof (request as { model?: unknown }).model === 'string'
      ? (request as { model?: string }).model
      : undefined
    const options: GifAlignOptions = {
      alignMode:
        request.alignMode === 'fill' || request.alignMode === 'manual' ? request.alignMode : 'auto',
      numpad:
        request.numpad === 'skip' || request.numpad === 'keep' ? request.numpad : 'auto',
      offsetX: clamp(Number(request.offsetX) || 0, -1.5, 1.5),
      offsetRows: clamp(Math.round(Number(request.offsetRows) || 0), -3, 3),
      scaleX: clamp(Number(request.scaleX) || 1, 0.5, 1.5),
      ...(model ? { model } : {}),
    }
    const cacheKey = `${entry.id}|${options.alignMode}|${options.numpad}|${options.offsetX.toFixed(2)}|${options.offsetRows}|${options.scaleX.toFixed(3)}|${model ?? ''}`
    const cached = this.preparedCache.get(cacheKey)
    if (cached) return cached

    let result: { prepared?: GifPreparedFrames; meta?: { frameCount: number; width: number; height: number; totalDurationMs: number } }
    try {
      result = await this.runWorkerPrepare(join(this.libraryDir, entry.fileName), entry.id, entry.name, options)
    } catch (error) {
      throw new Error(`GIF 解码失败：${error instanceof Error ? error.message : String(error)}`)
    }
    const prepared = result.prepared
    if (!prepared || prepared.frameCount === 0) throw new Error('GIF 未能映射到任何按键')
    this.preparedCache.set(cacheKey, prepared)
    while (this.preparedCache.size > 8) {
      const oldest = this.preparedCache.keys().next().value
      if (oldest === undefined) break
      this.preparedCache.delete(oldest)
    }

    const meta = result.meta
    if (
      meta &&
      (entry.frameCount !== meta.frameCount ||
        entry.width !== meta.width ||
        entry.height !== meta.height)
    ) {
      entry.frameCount = meta.frameCount
      entry.width = meta.width
      entry.height = meta.height
      entry.totalDurationMs = meta.totalDurationMs
      await this.saveEntries()
    }
    return prepared
  }

  private async loadEntries(): Promise<StoredGifEntry[]> {
    // The library is shared by every keyboard module, so always read the index
    // from disk instead of trusting a per-module in-memory cache.
    try {
      const raw = await readFile(this.indexPath, 'utf8')
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        this.entries = parsed.filter(
          (item): item is StoredGifEntry =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as StoredGifEntry).id === 'string' &&
            typeof (item as StoredGifEntry).fileName === 'string' &&
            isSafeGifFileName((item as StoredGifEntry).fileName),
        )
        return this.entries
      }
    } catch {
      // No index yet.
    }
    this.entries = []
    return this.entries
  }

  private async saveEntries(): Promise<void> {
    if (!this.entries) return
    await mkdir(this.libraryDir, { recursive: true })
    const tmp = join(
      this.libraryDir,
      `.index-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
    )
    try {
      await writeFile(tmp, JSON.stringify(this.entries, null, 2), 'utf8')
      await rename(tmp, this.indexPath)
    } catch (error) {
      await unlink(tmp).catch(() => undefined)
      throw error
    }
  }

  private toItem(entry: StoredGifEntry): GifLibraryItem {
    return {
      id: entry.id,
      name: entry.name,
      fileName: entry.fileName,
      addedAt: entry.addedAt,
      frameCount: entry.frameCount ?? null,
      width: entry.width ?? null,
      height: entry.height ?? null,
      totalDurationMs: entry.totalDurationMs ?? null,
    }
  }
}
