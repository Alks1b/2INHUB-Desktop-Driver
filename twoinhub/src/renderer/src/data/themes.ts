import type { ThemeMode, WallpaperTone } from '@shared/theme'

export interface BuiltinWallpaper {
  id: string
  name: string
  src: string
  tone: WallpaperTone
  tag: string
}

export const BUILTIN_WALLPAPERS: BuiltinWallpaper[] = [
  {
    id: 'builtin:aurora-mica',
    name: '云母微光',
    src: './assets/wallpaper/aurora-mica.jpg',
    tone: 'light',
    tag: '静态',
  },
  {
    id: 'builtin:code-paper',
    name: '纸墨代码',
    src: './assets/wallpaper/code-paper.jpg',
    tone: 'light',
    tag: '静态',
  },
  {
    id: 'builtin:brand-sky',
    name: '晴空像素',
    src: './assets/wallpaper/brand-sky.jpg',
    tone: 'light',
    tag: '静态',
  },
  {
    id: 'builtin:flow-silver',
    name: '银白流光',
    src: './assets/wallpaper/flow-silver.jpg',
    tone: 'light',
    tag: '静态',
  },
  {
    id: 'builtin:aurora-dark',
    name: '深蓝夜境',
    src: './assets/wallpaper/aurora-dark.jpg',
    tone: 'dark',
    tag: '静态',
  },
  {
    id: 'builtin:code-terminal',
    name: '暗夜终端',
    src: './assets/wallpaper/code-terminal.jpg',
    tone: 'dark',
    tag: '静态',
  },
  {
    id: 'builtin:brand-night',
    name: '夜航像素',
    src: './assets/wallpaper/brand-night.jpg',
    tone: 'dark',
    tag: '静态',
  },
  {
    id: 'builtin:code-dusk',
    name: '暮色代码',
    src: './assets/wallpaper/code-dusk.jpg',
    tone: 'dark',
    tag: '静态',
  },
  {
    id: 'builtin:flow-graphite',
    name: '曜石流光',
    src: './assets/wallpaper/flow-graphite.jpg',
    tone: 'dark',
    tag: '静态',
  },
  {
    id: 'builtin:aurora-peach',
    name: '落日蜜桃',
    src: './assets/wallpaper/aurora-peach.jpg',
    tone: 'warm',
    tag: '静态',
  },
  {
    id: 'builtin:brand-rose',
    name: '玫瑰像素',
    src: './assets/wallpaper/brand-rose.jpg',
    tone: 'warm',
    tag: '静态',
  },
  {
    id: 'builtin:flow-pearl',
    name: '珠光缎带',
    src: './assets/wallpaper/flow-pearl.jpg',
    tone: 'warm',
    tag: '静态',
  },
]

const DARK_COUNTERPARTS: Record<string, string> = {
  'builtin:aurora-mica': 'builtin:aurora-dark',
  'builtin:aurora-peach': 'builtin:aurora-dark',
  'builtin:code-paper': 'builtin:code-terminal',
  'builtin:brand-sky': 'builtin:brand-night',
  'builtin:brand-rose': 'builtin:brand-night',
  'builtin:flow-silver': 'builtin:flow-graphite',
  'builtin:flow-pearl': 'builtin:flow-graphite',
}

const LIGHT_COUNTERPARTS: Record<string, string> = {
  'builtin:aurora-dark': 'builtin:aurora-mica',
  'builtin:code-terminal': 'builtin:code-paper',
  'builtin:brand-night': 'builtin:brand-sky',
  'builtin:flow-graphite': 'builtin:flow-silver',
}

/** 切入深色模式时默认自动切换到同系列的深色壁纸；之后仍可手动选择任意壁纸。 */
export function darkCounterpartWallpaperId(id: string): string | null {
  return DARK_COUNTERPARTS[id] ?? null
}

/** 切回浅色模式时自动切回同系列的浅色壁纸。 */
export function lightCounterpartWallpaperId(id: string): string | null {
  return LIGHT_COUNTERPARTS[id] ?? null
}

export interface ThemeModeOption {
  id: ThemeMode
  label: string
  hint: string
}

export const THEME_MODE_OPTIONS: ThemeModeOption[] = [
  { id: 'light', label: '浅色', hint: '浅色界面与柔和玻璃' },
  { id: 'dark', label: '深色', hint: '深色界面与烟熏玻璃' },
  { id: 'system', label: '跟随系统', hint: '随系统深浅色自动切换' },
]

export type WallpaperCategoryId = 'custom' | 'light' | 'dark' | 'warm'

export interface WallpaperCategory {
  id: WallpaperCategoryId
  label: string
}

export const WALLPAPER_CATEGORIES: WallpaperCategory[] = [
  { id: 'custom', label: '我的壁纸' },
  { id: 'light', label: '浅色壁纸' },
  { id: 'dark', label: '深色壁纸' },
  { id: 'warm', label: '暖色壁纸' },
]

export function builtinWallpaperById(id: string): BuiltinWallpaper | undefined {
  return BUILTIN_WALLPAPERS.find((item) => item.id === id)
}

export interface AccentPreset {
  id: string
  label: string
  color: string
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'indigo', label: '靛蓝', color: '#4f7cff' },
  { id: 'teal', label: '松石', color: '#12a594' },
  { id: 'violet', label: '紫罗兰', color: '#8b5cf6' },
  { id: 'amber', label: '琥珀', color: '#f59e0b' },
  { id: 'rose', label: '玫瑰', color: '#f43f5e' },
  { id: 'moss', label: '苔绿', color: '#5f9e3d' },
]


export interface GlassModeOption {
  id: import('@shared/theme').GlassMode
  label: string
  hint: string
}

export const GLASS_MODE_OPTIONS: GlassModeOption[] = [
  { id: 'off', label: '关闭', hint: '无模糊、面板不透明' },
  { id: 'soft', label: '轻度', hint: '更厚实的雾面玻璃' },
  { id: 'standard', label: '标准', hint: '均衡的透光与模糊' },
  { id: 'heavy', label: '重度', hint: '更通透、更深的玻璃层次' },
]

