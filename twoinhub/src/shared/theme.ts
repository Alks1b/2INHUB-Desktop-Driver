export type ThemeMode = 'light' | 'dark' | 'system'

export type ResolvedTheme = 'light' | 'dark'

export type AccentMode = 'auto' | 'custom'

export type GlassMode = 'off' | 'soft' | 'standard' | 'heavy'

export interface ThemeSettings {
  mode: ThemeMode
  /** 毛玻璃模式：关闭 / 轻度 / 标准 / 重度（控制面板透光感与玻璃饱和预设）。 */
  glassMode: GlassMode
  /** 毛玻璃模糊强度 0-100%，线性映射到 GLASS_BLUR_MAX_PX 像素值。 */
  glassBlur: number
  /** 玻璃饱和度 80-180，映射到 backdrop-filter 的 saturate 倍率。 */
  glassSaturation: number
  /** 界面圆角 18-36px，作用于大卡片与面板。 */
  cornerRadius: number
  /** 壁纸模糊度 0-100，映射到壁纸层 blur。 */
  wallpaperBlur: number
  /** 壁纸亮度 50-150，100 为原始亮度。 */
  wallpaperBrightness: number
  /** 壁纸饱和度 0-150，100 为原始饱和度。 */
  wallpaperSaturation: number
  /** 壁纸缩放 100-140。 */
  wallpaperScale: number
  /** 选中的壁纸 id：内置壁纸 builtin:* 或自定义壁纸 custom:*。 */
  wallpaperId: string
  /** auto：浅色用石墨黑、深色用雾白；custom：使用 accentColor 实色。 */
  accentMode: AccentMode
  /** 自定义主题强调色 #RRGGBB。 */
  accentColor: string
  /** 收藏的壁纸 id 列表（内置 builtin:* 或自定义 custom:*）。 */
  favoriteWallpapers: string[]
}

export type WallpaperTone = 'light' | 'dark' | 'warm'

export interface CustomWallpaper {
  id: string
  name: string
  /** data URL，由主进程读取用户壁纸目录生成。 */
  src: string
  createdAt: number
  /** 主进程按平均亮度粗分，用于浅色主题下给深色壁纸加柔化遮罩。 */
  tone: WallpaperTone
}

export interface ThemeState {
  settings: ThemeSettings
  customWallpapers: CustomWallpaper[]
}

export interface ThemeImportResult {
  state: ThemeState
  addedId: string | null
}

export const DEFAULT_WALLPAPER_ID = 'builtin:aurora-mica'
export const MAX_CUSTOM_WALLPAPERS = 20

/** 模糊强度 100% 对应的 backdrop-filter blur 上限（当前取较克制的 24px）。 */
export const GLASS_BLUR_MAX_PX = 24

export const DEFAULT_ACCENT_COLOR = '#4f7cff'
export const AUTO_ACCENT_LIGHT = '#1b1c1d'
export const AUTO_ACCENT_DARK = '#eef0f3'

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  mode: 'light',
  glassMode: 'standard',
  glassBlur: 62,
  glassSaturation: 145,
  cornerRadius: 26,
  wallpaperBlur: 0,
  wallpaperBrightness: 100,
  wallpaperSaturation: 100,
  wallpaperScale: 100,
  wallpaperId: DEFAULT_WALLPAPER_ID,
  accentMode: 'auto',
  accentColor: DEFAULT_ACCENT_COLOR,
  favoriteWallpapers: [],
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.round(Math.min(max, Math.max(min, num)))
}

export function normalizeThemeSettings(value: unknown): ThemeSettings {
  const raw =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const mode: ThemeMode = raw.mode === 'dark' || raw.mode === 'system' ? raw.mode : 'light'
  const glassMode: GlassMode =
    raw.glassMode === 'off' ||
    raw.glassMode === 'soft' ||
    raw.glassMode === 'heavy' ||
    raw.glassMode === 'standard'
      ? raw.glassMode
      : 'standard'
  const wallpaperId =
    typeof raw.wallpaperId === 'string' && raw.wallpaperId.trim().length > 0
      ? raw.wallpaperId.trim()
      : DEFAULT_WALLPAPER_ID
  const accentMode: AccentMode = raw.accentMode === 'custom' ? 'custom' : 'auto'
  const accentColor =
    typeof raw.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accentColor)
      ? raw.accentColor.toLowerCase()
      : DEFAULT_ACCENT_COLOR
  return {
    mode,
    glassMode,
    glassBlur: clampNumber(raw.glassBlur, 0, 100, DEFAULT_THEME_SETTINGS.glassBlur),
    glassSaturation: clampNumber(
      raw.glassSaturation,
      80,
      180,
      DEFAULT_THEME_SETTINGS.glassSaturation,
    ),
    cornerRadius: clampNumber(raw.cornerRadius, 18, 36, DEFAULT_THEME_SETTINGS.cornerRadius),
    wallpaperBlur: clampNumber(raw.wallpaperBlur, 0, 100, DEFAULT_THEME_SETTINGS.wallpaperBlur),
    wallpaperBrightness: clampNumber(
      raw.wallpaperBrightness,
      50,
      150,
      DEFAULT_THEME_SETTINGS.wallpaperBrightness,
    ),
    wallpaperSaturation: clampNumber(
      raw.wallpaperSaturation,
      0,
      150,
      DEFAULT_THEME_SETTINGS.wallpaperSaturation,
    ),
    wallpaperScale: clampNumber(raw.wallpaperScale, 100, 140, DEFAULT_THEME_SETTINGS.wallpaperScale),
    wallpaperId,
    accentMode,
    accentColor,
    favoriteWallpapers: Array.isArray(raw.favoriteWallpapers)
      ? [...new Set(raw.favoriteWallpapers.filter((id): id is string => typeof id === 'string'))].slice(0, 100)
      : [],
  }
}

export function resolveThemeMode(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === 'system') return systemPrefersDark ? 'dark' : 'light'
  return mode
}