import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

import { dialog, nativeImage } from 'electron'

import { writeFileAtomic } from './atomic-write'

import {
  DEFAULT_THEME_SETTINGS,
  DEFAULT_WALLPAPER_ID,
  MAX_CUSTOM_WALLPAPERS,
  normalizeThemeSettings,
  type CustomWallpaper,
  type ThemeImportResult,
  type ThemeSettings,
  type ThemeState,
  type WallpaperTone,
} from '@shared/theme'

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp'])
const MAX_WALLPAPER_BYTES = 16 * 1024 * 1024
const TIMESTAMP_PREFIX = /^\d{13}-/

function mimeForExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png'
    case '.webp':
      return 'image/webp'
    case '.bmp':
      return 'image/bmp'
    default:
      return 'image/jpeg'
  }
}

function safeBaseName(input: string): string {
  const cleaned = input
    .replace(TIMESTAMP_PREFIX, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48)
  return cleaned.length > 0 ? cleaned : '壁纸'
}

function customIdForFile(file: string): string {
  return `custom:${file}`
}

function classifyWallpaperTone(fullPath: string): WallpaperTone {
  try {
    const image = nativeImage.createFromPath(fullPath)
    if (image.isEmpty()) return 'light'
    const bitmap = image.resize({ width: 1, height: 1 }).toBitmap()
    if (bitmap.length < 3) return 'light'
    const b = bitmap[0]
    const g = bitmap[1]
    const r = bitmap[2]
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    if (luminance < 0.42) return 'dark'
    if (r - b > 26) return 'warm'
    return 'light'
  } catch {
    return 'light'
  }
}

function fileNameFromCustomId(id: string): string | null {
  if (!id.startsWith('custom:')) return null
  const file = id.slice('custom:'.length)
  if (!file || file !== basename(file) || !IMAGE_EXTENSIONS.has(extname(file).toLowerCase())) {
    return null
  }
  return file
}

/**
 * App-level appearance service:
 * - `theme.json` owns display mode / glass blur / wallpaper selection.
 * - `wallpapers/` owns user-imported wallpapers, returned to the renderer as data URLs
 *   so the renderer never needs filesystem access.
 */
export class ThemeService {
  private readonly themePath: string
  private readonly wallpaperDir: string
  private readonly importsDir: string
  private settings: ThemeSettings = { ...DEFAULT_THEME_SETTINGS }
  private persistQueue: Promise<void> = Promise.resolve()
  private saveRevision = 0
  private wallpaperCache: { signature: string; items: CustomWallpaper[] } | null = null

  constructor(userDataDir: string) {
    this.themePath = join(userDataDir, 'theme.json')
    this.wallpaperDir = join(userDataDir, 'wallpapers')
    this.importsDir = join(userDataDir, 'imports')
  }

  async init(): Promise<void> {
    await mkdir(this.wallpaperDir, { recursive: true })
    await mkdir(this.importsDir, { recursive: true })
    await this.loadSettings()
  }

  private async loadSettings(): Promise<void> {
    try {
      const raw = await readFile(this.themePath, 'utf8')
      this.settings = normalizeThemeSettings(JSON.parse(raw))
    } catch {
      if (existsSync(this.themePath)) {
        await rename(this.themePath, `${this.themePath}.corrupt-${Date.now()}`).catch(
          () => undefined,
        )
      }
      this.settings = { ...DEFAULT_THEME_SETTINGS }
    }
  }

  private persistSettings(): Promise<void> {
    const payload = JSON.stringify(this.settings, null, 2)
    const write = this.persistQueue.then(() => writeFileAtomic(this.themePath, payload))
    this.persistQueue = write.catch(() => undefined)
    return write
  }

  private async listCustomWallpapers(): Promise<CustomWallpaper[]> {
    let files: string[] = []
    try {
      files = await readdir(this.wallpaperDir)
    } catch {
      return []
    }
    const candidates: Array<{ file: string; ext: string; fullPath: string; info: Awaited<ReturnType<typeof stat>> }> = []
    for (const file of files) {
      const ext = extname(file).toLowerCase()
      if (!IMAGE_EXTENSIONS.has(ext)) continue
      const fullPath = join(this.wallpaperDir, file)
      try {
        const info = await stat(fullPath)
        if (!info.isFile() || info.size <= 0 || info.size > MAX_WALLPAPER_BYTES) continue
        candidates.push({ file, ext, fullPath, info })
      } catch {
        // Skip unreadable or concurrently removed files.
      }
    }
    // Avoid re-reading and base64-encoding up to 20 × 16 MB wallpapers on every
    // theme:read; only rebuild when a file's name/size/mtime changed.
    const signature = candidates
      .map((item) => `${item.file}:${item.info.size}:${Number(item.info.mtimeMs)}`)
      .sort()
      .join('|')
    if (this.wallpaperCache?.signature === signature) {
      return this.wallpaperCache.items.map((item) => ({ ...item }))
    }
    const items: CustomWallpaper[] = []
    for (const { file, ext, fullPath, info } of candidates) {
      try {
        const buffer = await readFile(fullPath)
        items.push({
          id: customIdForFile(file),
          name: safeBaseName(file.slice(0, -ext.length)),
          src: `data:${mimeForExtension(ext)};base64,${buffer.toString('base64')}`,
          createdAt: Number(info.mtimeMs),
          tone: classifyWallpaperTone(fullPath),
        })
      } catch {
        // Skip unreadable or concurrently removed files.
      }
    }
    items.sort((a, b) => b.createdAt - a.createdAt)
    this.wallpaperCache = { signature, items }
    return items.map((item) => ({ ...item }))
  }

  async getState(): Promise<ThemeState> {
    const customWallpapers = await this.listCustomWallpapers()
    // If the selected custom wallpaper was removed externally, fall back to the default.
    if (this.settings.wallpaperId.startsWith('custom:')) {
      const available = customWallpapers.some((item) => item.id === this.settings.wallpaperId)
      if (!available) {
        this.settings = { ...this.settings, wallpaperId: DEFAULT_WALLPAPER_ID }
        await this.persistSettings()
      }
    }
    return { settings: this.settings, customWallpapers }
  }

  async saveSettings(value: unknown): Promise<ThemeSettings> {
    const previous = this.settings
    const revision = ++this.saveRevision
    this.settings = normalizeThemeSettings(value)
    try {
      await this.persistSettings()
    } catch (error) {
      if (this.saveRevision === revision) this.settings = previous
      throw error
    }
    return this.settings
  }

  async importWallpaper(): Promise<ThemeImportResult> {
    const existing = await this.listCustomWallpapers()
    if (existing.length >= MAX_CUSTOM_WALLPAPERS) {
      throw new Error(`最多保存 ${MAX_CUSTOM_WALLPAPERS} 张自定义壁纸，请先删除一张`)
    }

    const result = await dialog.showOpenDialog({
      title: '选择壁纸',
      buttonLabel: '导入壁纸',
      defaultPath: this.importsDir,
      filters: [{ name: '图片 (*.png, *.jpg, *.jpeg, *.webp, *.bmp)', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
      properties: ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { state: await this.getState(), addedId: null }
    }

    const sourcePath = result.filePaths[0]
    const sourceExt = extname(sourcePath).toLowerCase()
    if (!IMAGE_EXTENSIONS.has(sourceExt)) {
      throw new Error('仅支持 PNG / JPG / WebP / BMP 图片')
    }
    const info = await stat(sourcePath)
    if (info.size > MAX_WALLPAPER_BYTES) {
      throw new Error('图片超过 16 MB，请压缩后再导入')
    }
    if (info.size <= 0) {
      throw new Error('图片文件为空')
    }

    await mkdir(this.wallpaperDir, { recursive: true })
    const rawBase = safeBaseName(basename(sourcePath, sourceExt))
    const stamp = Date.now()
    const targetName = `${stamp}-${rawBase}${sourceExt === '.jpeg' ? '.jpg' : sourceExt}`
    const targetPath = join(this.wallpaperDir, targetName)
    await copyFile(sourcePath, targetPath)

    this.wallpaperCache = null
    const addedId = customIdForFile(targetName)
    this.settings = { ...this.settings, wallpaperId: addedId }
    await this.persistSettings()
    return { state: await this.getState(), addedId }
  }

  /** Restore theme settings (and available custom wallpapers) from a full settings backup. */
  async restoreBackupState(value: unknown): Promise<ThemeState> {
    const raw =
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
    const wallpapers = Array.isArray(raw.customWallpapers) ? raw.customWallpapers : []
    await mkdir(this.wallpaperDir, { recursive: true })
    this.wallpaperCache = null
    let count = (await this.listCustomWallpapers()).length
    for (const entry of wallpapers) {
      if (count >= MAX_CUSTOM_WALLPAPERS) break
      if (!entry || typeof entry !== 'object') continue
      const item = entry as Record<string, unknown>
      const id = typeof item.id === 'string' ? item.id : ''
      const file = fileNameFromCustomId(id)
      if (!file || existsSync(join(this.wallpaperDir, file))) continue
      const src = typeof item.src === 'string' ? item.src : ''
      const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/.exec(src)
      if (!match) continue
      const data = Buffer.from(match[1], 'base64')
      if (data.length <= 0 || data.length > MAX_WALLPAPER_BYTES) continue
      try {
        await writeFile(join(this.wallpaperDir, file), data)
        count++
      } catch {
        // Skip unwritable wallpaper entries; continue restoring settings.
      }
    }
    const next = normalizeThemeSettings(raw.settings)
    if (next.wallpaperId.startsWith('custom:')) {
      const available = await this.listCustomWallpapers()
      if (!available.some((item) => item.id === next.wallpaperId)) {
        next.wallpaperId = DEFAULT_WALLPAPER_ID
      }
    }
    this.settings = next
    await this.persistSettings()
    this.wallpaperCache = null
    return this.getState()
  }

  async removeWallpaper(id: string): Promise<ThemeState> {
    const file = fileNameFromCustomId(id)
    if (file) {
      try {
        await unlink(join(this.wallpaperDir, file))
      } catch {
        // Removing an already-missing wallpaper is idempotent.
      }
      this.wallpaperCache = null
    }
    if (this.settings.wallpaperId === id) {
      this.settings = { ...this.settings, wallpaperId: DEFAULT_WALLPAPER_ID }
      await this.persistSettings()
    }
    return this.getState()
  }
}