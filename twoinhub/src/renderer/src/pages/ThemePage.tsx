import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  Check,
  ImagePlus,
  Monitor,
  Moon,
  Pipette,
  Plus,
  RotateCcw,
  Star,
  Sun,
  Trash2,
} from 'lucide-react'

import { GLASS_BLUR_MAX_PX, type CustomWallpaper, type ThemeSettings } from '@shared/theme'

import { CrossfadeWallpaper } from '@/components/CrossfadeWallpaper'
import { PageBackButton } from '@/components/PageBackButton'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { UnsavedChangesDialog } from '@/components/ui/UnsavedChangesDialog'
import { Tooltip } from '@/components/ui/Tooltip'
import { Segmented } from '@/components/ui/Segmented'
import { Slider } from '@/components/ui/Slider'
import {
  ACCENT_PRESETS,
  BUILTIN_WALLPAPERS,
  GLASS_MODE_OPTIONS,
  THEME_MODE_OPTIONS,
  WALLPAPER_CATEGORIES,
  builtinWallpaperById,
  type BuiltinWallpaper,
  type WallpaperCategoryId,
} from '@/data/themes'
import {
  getActiveWallpaper,
  importThemeWallpaper,
  applyThemeSettingsPatch,
  removeThemeWallpaper,
  resetThemeSettings,
  resolveAccentColor,
  setAccentColor,
  setAccentMode,
  setThemeMode,
  setWallpaperId,
  toggleWallpaperFavorite,
  useTheme,
} from '@/store/themeStore'
import { setNavigationGuard } from '@/store/sessionStore'
import { toast } from '@/store/toast'

const MODE_ICONS = {
  light: Sun,
  dark: Moon,
  system: Monitor,
} as const

const PLACEHOLDER_KEY_ROWS: { w: number; dark?: boolean }[][] = [
  [
    { w: 1, dark: true },
    ...Array.from({ length: 13 }, () => ({ w: 1 })),
  ],
  [...Array.from({ length: 13 }, () => ({ w: 1 })), { w: 2 }],
  [
    { w: 1.5 },
    ...Array.from({ length: 12 }, () => ({ w: 1 })),
    { w: 1.5 },
  ],
  [
    { w: 1.8 },
    ...Array.from({ length: 12 }, () => ({ w: 1 })),
    { w: 2.2, dark: true },
  ],
  [
    { w: 2.2 },
    ...Array.from({ length: 10 }, () => ({ w: 1 })),
    { w: 2.2 },
  ],
  [
    { w: 1.25 },
    { w: 1.25 },
    { w: 1.25 },
    { w: 5.5, dark: true },
    { w: 1.25 },
    { w: 1.25 },
    { w: 1.25 },
    { w: 1.25 },
    { w: 1.25 },
  ],
]

const PLACEHOLDER_KEYS = (() => {
  const boardX = 16
  const boardY = 16
  const innerX = boardX + 8
  const innerY = boardY + 6
  const innerW = 148
  const innerH = 48
  const gap = 1.25
  const rowCount = PLACEHOLDER_KEY_ROWS.length
  const keyH = (innerH - gap * (rowCount + 1)) / rowCount
  const keys: { x: number; y: number; w: number; h: number; dark?: boolean; key: string }[] = []

  PLACEHOLDER_KEY_ROWS.forEach((row, rowIndex) => {
    const totalUnits = row.reduce((sum, item) => sum + item.w, 0)
    const unit = (innerW - gap * (row.length + 1)) / totalUnits
    let x = innerX + gap
    const y = innerY + gap + rowIndex * (keyH + gap)
    row.forEach((item, keyIndex) => {
      const keyW = item.w * unit
      keys.push({
        x: x + 0.2,
        y,
        w: keyW - 0.4,
        h: keyH,
        dark: item.dark,
        key: `${rowIndex}-${keyIndex}`,
      })
      x += keyW + gap
    })
  })
  return keys
})()

function PlaceholderKeyboard() {
  return (
    <svg
      className="theme-preview__device theme-preview__device--placeholder"
      viewBox="0 0 224 96"
      role="img"
      aria-label="老式 AT 键盘示意图"
    >
      <defs>
        <linearGradient id="ph-case" x1="20" y1="14" x2="178" y2="78" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F3ECDF" />
          <stop offset="0.55" stopColor="#DDD3BF" />
          <stop offset="1" stopColor="#C2B59B" />
        </linearGradient>
        <linearGradient id="ph-key" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#F8F3E9" />
          <stop offset="1" stopColor="#D7CCB6" />
        </linearGradient>
        <linearGradient id="ph-key-dark" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#938875" />
          <stop offset="1" stopColor="#6C6252" />
        </linearGradient>
        <linearGradient id="ph-plug" x1="199" y1="67" x2="211" y2="82" gradientUnits="userSpaceOnUse">
          <stop stopColor="#D5CBB6" />
          <stop offset="1" stopColor="#978A73" />
        </linearGradient>
      </defs>

      <ellipse cx="108" cy="83" rx="70" ry="5" fill="#3A3124" opacity="0.14" />

      <path
        d="M180 49 C193 49 196 66 201 72"
        stroke="#A99B83"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="205" cy="76" r="7.2" fill="url(#ph-plug)" stroke="#8A7D67" strokeWidth="1.1" />
      <circle cx="203.2" cy="73.6" r="0.9" fill="#584E3F" />
      <circle cx="206.9" cy="73.4" r="0.9" fill="#584E3F" />
      <circle cx="208.6" cy="76.4" r="0.9" fill="#584E3F" />
      <circle cx="206.3" cy="79.1" r="0.9" fill="#584E3F" />
      <circle cx="202.6" cy="78.8" r="0.9" fill="#584E3F" />

      <rect
        x="16"
        y="16"
        width="164"
        height="60"
        rx="7"
        fill="url(#ph-case)"
        stroke="#A69981"
        strokeWidth="1.4"
      />
      <rect
        x="21"
        y="21"
        width="154"
        height="50"
        rx="4"
        fill="#B4A78F"
        opacity="0.32"
      />
      <rect x="22" y="18.4" width="22" height="2.7" rx="1.35" fill="#B9AC92" opacity="0.8" />
      <circle cx="20.5" cy="19.6" r="1.1" fill="#998B73" />
      <circle cx="175.5" cy="19.6" r="1.1" fill="#998B73" />
      <circle cx="20.5" cy="72.4" r="1.1" fill="#998B73" />
      <circle cx="175.5" cy="72.4" r="1.1" fill="#998B73" />

      {PLACEHOLDER_KEYS.map((key) => (
        <rect
          key={key.key}
          x={key.x}
          y={key.y}
          width={key.w}
          height={key.h}
          rx="1.5"
          fill={key.dark ? 'url(#ph-key-dark)' : 'url(#ph-key)'}
          stroke={key.dark ? '#5A5143' : '#AFA289'}
          strokeWidth="0.7"
        />
      ))}
      </svg>
  )
}

function initialCategory(wallpaperId: string): WallpaperCategoryId {
  if (wallpaperId.startsWith('custom:')) return 'custom'
  return builtinWallpaperById(wallpaperId)?.tone ?? 'light'
}

function modeLabelFromId(mode: string): string {
  return THEME_MODE_OPTIONS.find((item) => item.id === mode)?.label ?? '浅色'
}

type ThemeTuning = Pick<
  ThemeSettings,
  | 'glassMode'
  | 'glassBlur'
  | 'glassSaturation'
  | 'cornerRadius'
  | 'wallpaperBlur'
  | 'wallpaperBrightness'
  | 'wallpaperSaturation'
  | 'wallpaperScale'
>

function tuningFromSettings(settings: ThemeSettings): ThemeTuning {
  return {
    glassMode: settings.glassMode,
    glassBlur: settings.glassBlur,
    glassSaturation: settings.glassSaturation,
    cornerRadius: settings.cornerRadius,
    wallpaperBlur: settings.wallpaperBlur,
    wallpaperBrightness: settings.wallpaperBrightness,
    wallpaperSaturation: settings.wallpaperSaturation,
    wallpaperScale: settings.wallpaperScale,
  }
}

function tuningSignature(tuning: ThemeTuning): string {
  return [
    tuning.glassMode,
    tuning.glassBlur,
    tuning.glassSaturation,
    tuning.cornerRadius,
    tuning.wallpaperBlur,
    tuning.wallpaperBrightness,
    tuning.wallpaperSaturation,
    tuning.wallpaperScale,
  ].join('|')
}

function WallpaperTile({
  id,
  name,
  src,
  tag,
  active,
  custom,
  favorite,
  onSelect,
  onRemove,
  onToggleFavorite,
}: {
  id: string
  name: string
  src: string
  tag: string
  active: boolean
  custom?: boolean
  favorite?: boolean
  onSelect: () => void
  onRemove?: () => void
  onToggleFavorite?: () => void
}) {
  return (
    <div
      className={`theme-wallpaper-tile${active ? ' is-active' : ''}${favorite ? ' is-favorite' : ''}`}
      data-wallpaper-id={id}
      data-active={active ? 'true' : undefined}
      data-favorite={favorite ? 'true' : undefined}
    >
      <button
        type="button"
        className="theme-wallpaper-tile__pick"
        aria-pressed={active}
        aria-label={`使用壁纸：${name}`}
        onClick={onSelect}
      >
        <span className="theme-wallpaper-tile__preview">
          <img src={src} alt="" draggable={false} />
          {active && (
            <span className="theme-wallpaper-tile__badge">
              <Check size={11} strokeWidth={2.6} />
              使用中
            </span>
          )}
        </span>
        <span className="theme-wallpaper-tile__foot">
          <strong>{name}</strong>
          <span className="theme-wallpaper-tile__tag">{tag}</span>
        </span>
      </button>
      {onToggleFavorite && (
        <Tooltip content={favorite ? '取消收藏' : '收藏壁纸'} side="top">
          <button
            type="button"
            className={`theme-wallpaper-tile__fav${favorite ? ' is-active' : ''}`}
            aria-label={favorite ? `取消收藏壁纸：${name}` : `收藏壁纸：${name}`}
            aria-pressed={favorite}
            data-wallpaper-favorite={id}
            onClick={onToggleFavorite}
          >
            <Star size={13} strokeWidth={2} fill={favorite ? 'currentColor' : 'none'} />
          </button>
        </Tooltip>
      )}
      {custom && onRemove && (
        <Tooltip content="删除壁纸" side="top">
          <button
            type="button"
            className="theme-wallpaper-tile__remove"
            aria-label={`删除壁纸：${name}`}
            onClick={onRemove}
          >
            <Trash2 size={13} strokeWidth={2} />
          </button>
        </Tooltip>
      )}
    </div>
  )
}

export function ThemePage() {
  const theme = useTheme()
  const { settings, customWallpapers, resolved } = theme
  const [category, setCategory] = useState<WallpaperCategoryId>(() =>
    initialCategory(settings.wallpaperId),
  )
  const [importing, setImporting] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [pendingRemove, setPendingRemove] = useState<CustomWallpaper | null>(null)
  const [pendingReset, setPendingReset] = useState(false)
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null)
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const savedTuning = useMemo(() => tuningFromSettings(settings), [settings])
  const savedTuningKey = tuningSignature(savedTuning)
  const [tuning, setTuning] = useState<ThemeTuning>(() => tuningFromSettings(settings))
  // Slider edits live in this draft and only drive the preview until「应用」is pressed.
  // When the saved theme changes from the outside (reset, backup import, apply), resync.
  useEffect(() => {
    setTuning(tuningFromSettings(settings))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedTuningKey])
  const dirty = tuningSignature(tuning) !== savedTuningKey
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  useEffect(
    () =>
      setNavigationGuard({
        isDirty: () => dirtyRef.current,
        onBlocked: (proceed) => setPendingLeave(() => proceed),
      }),
    [],
  )

  const activeWallpaperId = settings.wallpaperId
  const activeBuiltin: BuiltinWallpaper | undefined = builtinWallpaperById(activeWallpaperId)
  const activeCustom: CustomWallpaper | undefined = customWallpapers.find(
    (item) => item.id === activeWallpaperId,
  )
  const activeName = activeBuiltin?.name ?? activeCustom?.name ?? '极光晨雾'
  const activeSrc = getActiveWallpaper()
  const activeMode =
    THEME_MODE_OPTIONS.find((item) => item.id === settings.mode) ?? THEME_MODE_OPTIONS[0]
  const glassModeIndex = Math.max(
    0,
    GLASS_MODE_OPTIONS.findIndex((item) => item.id === tuning.glassMode),
  )
  const glassModeOption = GLASS_MODE_OPTIONS[glassModeIndex] ?? GLASS_MODE_OPTIONS[2]
  const previewEffectiveBlur =
    tuning.glassMode === 'off' ? 0 : (tuning.glassBlur / 100) * GLASS_BLUR_MAX_PX
  const previewStyle = {
    '--theme-wallpaper-blur': `${(tuning.wallpaperBlur * 0.2).toFixed(2)}px`,
    '--theme-wallpaper-brightness': (tuning.wallpaperBrightness / 100).toFixed(2),
    '--theme-wallpaper-saturation': (tuning.wallpaperSaturation / 100).toFixed(2),
    '--theme-wallpaper-scale': (
      (tuning.wallpaperScale / 100) * (1 + (tuning.wallpaperBlur / 100) * 0.05)
    ).toFixed(3),
    '--theme-glass-blur': `${previewEffectiveBlur.toFixed(2)}px`,
    '--theme-glass-sat': (tuning.glassSaturation / 100).toFixed(2),
    '--gp-panel-blur': `${previewEffectiveBlur.toFixed(2)}px`,
    '--radius-xl': `${tuning.cornerRadius}px`,
  } as CSSProperties
  const prevResolved = useRef(resolved)
  useEffect(() => {
    if (prevResolved.current === resolved) return
    prevResolved.current = resolved
    if (category === 'custom') return
    const tone = builtinWallpaperById(activeWallpaperId)?.tone
    if (tone && tone !== category) setCategory(tone)
  }, [resolved, category, activeWallpaperId])

  const activeAccent = resolveAccentColor(settings, resolved)
  const customAccentActive =
    settings.accentMode === 'custom' &&
    !ACCENT_PRESETS.some((item) => item.color.toLowerCase() === settings.accentColor.toLowerCase())

  const categoryIndex = Math.max(
    0,
    WALLPAPER_CATEGORIES.findIndex((item) => item.id === category),
  )

  const favoriteIds = useMemo(
    () => new Set(settings.favoriteWallpapers),
    [settings.favoriteWallpapers],
  )
  const builtinForCategory = useMemo(() => {
    if (category === 'custom') return []
    return BUILTIN_WALLPAPERS.filter(
      (item) => item.tone === category && (!favoritesOnly || favoriteIds.has(item.id)),
    )
  }, [category, favoritesOnly, favoriteIds])
  const customForCategory = useMemo(
    () => customWallpapers.filter((item) => !favoritesOnly || favoriteIds.has(item.id)),
    [customWallpapers, favoritesOnly, favoriteIds],
  )

  async function handleImport() {
    if (importing) return
    setImporting(true)
    try {
      const added = await importThemeWallpaper()
      if (added) {
        setCategory('custom')
        toast('壁纸已导入并应用', 'success')
      }
    } catch (error) {
      toast(`导入壁纸失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setImporting(false)
    }
  }

  async function handleRemove(wallpaper: CustomWallpaper) {
    if (removingId) return
    setRemovingId(wallpaper.id)
    try {
      const wasActive = settings.wallpaperId === wallpaper.id
      await removeThemeWallpaper(wallpaper.id)
      toast(wasActive ? '壁纸已删除，已切回默认壁纸' : '壁纸已删除', 'success')
    } catch (error) {
      toast(`删除壁纸失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setRemovingId(null)
    }
  }

  function handleReset() {
    resetThemeSettings()
    setCategory(initialCategory('builtin:aurora-mica'))
    toast('已恢复默认主题', 'success')
  }

  function handleApplyTuning() {
    if (!dirty) return
    applyThemeSettingsPatch({ ...tuning })
    toast('已应用主题外观', 'success')
  }

  function handleLeaveSave() {
    const proceed = pendingLeave
    setPendingLeave(null)
    if (dirty) applyThemeSettingsPatch({ ...tuning })
    toast('已应用主题外观', 'success')
    proceed?.()
  }

  function handleLeaveDiscard() {
    const proceed = pendingLeave
    setPendingLeave(null)
    setTuning(tuningFromSettings(settings))
    proceed?.()
  }

  return (
    <div
      className="theme-page settings-center-page"
      data-theme-page="true"
      data-theme-resolved={resolved}
      data-theme-wallpaper={settings.wallpaperId}
    >
      <header className="theme-header">
        <PageBackButton />
        <div className="theme-heading">
          <h1>主题与外观</h1>
          <p>调整明暗、壁纸和玻璃质感；滑条先预览，点击「应用」后生效</p>
        </div>
        <div className="theme-header__actions">
          <button
            type="button"
            className="theme-apply"
            data-theme-apply="true"
            disabled={!dirty}
            onClick={handleApplyTuning}
          >
            应用设置
          </button>
          <button type="button" className="theme-reset" onClick={() => setPendingReset(true)}>
            <RotateCcw size={13} strokeWidth={2} />
            恢复默认
          </button>
        </div>
      </header>

      <div className="theme-layout settings-center-card">
        <section className="theme-panel" aria-label="主题设置">
          <div className="theme-section">
            <div className="theme-section__head">
              <div>
                <h2>外观模式</h2>
                <p>{activeMode.hint}</p>
              </div>
              <span className="theme-resolved-chip">
                <span className="theme-resolved-chip__dot" aria-hidden="true" />
                {settings.mode === 'system'
                  ? `跟随系统 · 当前${resolved === 'dark' ? '深色' : '浅色'}`
                  : `${modeLabelFromId(settings.mode)} · 已应用`}
              </span>
            </div>
            <Segmented
              activeIndex={Math.max(
                0,
                THEME_MODE_OPTIONS.findIndex((item) => item.id === settings.mode),
              )}
              count={THEME_MODE_OPTIONS.length}
              ariaLabel="外观模式"
              className="theme-mode-tabs"
            >
              {THEME_MODE_OPTIONS.map((item) => {
                const Icon = MODE_ICONS[item.id]
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`segmented__btn theme-mode-tabs__btn${
                      settings.mode === item.id ? ' is-active' : ''
                    }`}
                    aria-pressed={settings.mode === item.id}
                    data-theme-mode-option={item.id}
                    onClick={() => setThemeMode(item.id)}
                  >
                    <Icon size={15} strokeWidth={2} />
                    {item.label}
                  </button>
                )
              })}
            </Segmented>
          </div>

          <div className="theme-sliders">
            <Slider
              label="毛玻璃模式"
              ariaLabel="毛玻璃模式"
              value={glassModeIndex}
              min={0}
              max={GLASS_MODE_OPTIONS.length - 1}
              step={1}
              display={glassModeOption.label}
              minLabel="关闭"
              maxLabel="重度"
              onChange={(value) => {
                const option = GLASS_MODE_OPTIONS[value]
                if (option) setTuning((prev) => ({ ...prev, glassMode: option.id }))
              }}
            />
            <Slider
              label="毛玻璃模糊度"
              ariaLabel="毛玻璃模糊度"
              value={tuning.glassBlur}
              min={0}
              max={100}
              step={1}
              display={tuning.glassMode === 'off' ? '关闭' : `${tuning.glassBlur}%`}
              minLabel="清晰"
              maxLabel="朦胧"
              disabled={tuning.glassMode === 'off'}
              onChange={(value) => setTuning((prev) => ({ ...prev, glassBlur: value }))}
            />
            <Slider
              label="玻璃饱和度"
              ariaLabel="玻璃饱和度"
              value={tuning.glassSaturation}
              min={80}
              max={180}
              step={5}
              display={`${tuning.glassSaturation}%`}
              minLabel="80%"
              maxLabel="180%"
              onChange={(value) => setTuning((prev) => ({ ...prev, glassSaturation: value }))}
            />
            <Slider
              label="界面圆角"
              ariaLabel="界面圆角"
              value={tuning.cornerRadius}
              min={18}
              max={36}
              step={1}
              display={`${tuning.cornerRadius}px`}
              minLabel="18px"
              maxLabel="36px"
              onChange={(value) => setTuning((prev) => ({ ...prev, cornerRadius: value }))}
            />
            <Slider
              label="壁纸模糊度"
              ariaLabel="壁纸模糊度"
              value={tuning.wallpaperBlur}
              min={0}
              max={100}
              step={1}
              display={`${tuning.wallpaperBlur}%`}
              minLabel="0%"
              maxLabel="100%"
              onChange={(value) => setTuning((prev) => ({ ...prev, wallpaperBlur: value }))}
            />
            <Slider
              label="壁纸亮度"
              ariaLabel="壁纸亮度"
              value={tuning.wallpaperBrightness}
              min={50}
              max={150}
              step={5}
              display={`${tuning.wallpaperBrightness}%`}
              minLabel="50%"
              maxLabel="150%"
              onChange={(value) => setTuning((prev) => ({ ...prev, wallpaperBrightness: value }))}
            />
            <Slider
              label="壁纸饱和度"
              ariaLabel="壁纸饱和度"
              value={tuning.wallpaperSaturation}
              min={0}
              max={150}
              step={5}
              display={`${tuning.wallpaperSaturation}%`}
              minLabel="0%"
              maxLabel="150%"
              onChange={(value) => setTuning((prev) => ({ ...prev, wallpaperSaturation: value }))}
            />
            <Slider
              label="壁纸缩放"
              ariaLabel="壁纸缩放"
              value={tuning.wallpaperScale}
              min={100}
              max={140}
              step={1}
              display={`${tuning.wallpaperScale}%`}
              minLabel="100%"
              maxLabel="140%"
              onChange={(value) => setTuning((prev) => ({ ...prev, wallpaperScale: value }))}
            />
          </div>

          <div className="theme-accent-row">
            <div className="theme-accent-row__label">
              <div className="theme-accent-row__title">
                <h3>主题配色</h3>
                <span className="theme-accent-hex" data-theme-accent-value={activeAccent}>
                  {activeAccent.toUpperCase()}
                </span>
              </div>
              <p>按钮、选中态和滑条都会跟着这个颜色变化</p>
            </div>
            <div className="theme-accent-swatches" role="group" aria-label="主题配色">
              <button
                type="button"
                className={`theme-accent-swatch${settings.accentMode === 'auto' ? ' is-active' : ''}`}
                data-accent-option="auto"
                aria-pressed={settings.accentMode === 'auto'}
                onClick={() => setAccentMode('auto')}
              >
                <span className="theme-accent-swatch__dot theme-accent-swatch__dot--auto" aria-hidden="true" />
                <span>默认</span>
              </button>
              {ACCENT_PRESETS.map((item) => {
                const active =
                  settings.accentMode === 'custom' &&
                  settings.accentColor.toLowerCase() === item.color.toLowerCase()
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`theme-accent-swatch${active ? ' is-active' : ''}`}
                    data-accent-option={item.id}
                    aria-pressed={active}
                    aria-label={`主题配色：${item.label}`}
                    onClick={() => setAccentColor(item.color)}
                  >
                    <span
                      className="theme-accent-swatch__dot"
                      style={{ background: item.color }}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </button>
                )
              })}
              <label
                className={`theme-accent-swatch theme-accent-swatch--custom${
                  customAccentActive ? ' is-active' : ''
                }`}
                data-accent-option="custom"
              >
                <input
                  type="color"
                  className="theme-accent-custom-input"
                  data-accent-custom="true"
                  aria-label="自定义主题配色"
                  value={settings.accentColor}
                  onChange={(event) => setAccentColor(event.target.value)}
                />
                <span
                  className="theme-accent-swatch__dot"
                  style={{ background: settings.accentColor }}
                  aria-hidden="true"
                >
                  <Pipette size={11} strokeWidth={2.2} />
                </span>
                <span>自定义</span>
              </label>
            </div>
          </div>

          <div className="theme-divider" />

          <div className="theme-wallpapers">
            <div className="theme-wallpapers__head">
              <div className="theme-wallpapers__title">
                <h2>壁纸</h2>
                <span className="theme-active-wallpaper">
                  当前 · {activeName}
                </span>
              </div>
              <div className="theme-wallpapers__tools">
                <button
                  type="button"
                  className={`theme-favorite-filter${favoritesOnly ? ' is-active' : ''}`}
                  aria-pressed={favoritesOnly}
                  data-wallpaper-favorites-filter="true"
                  onClick={() => setFavoritesOnly((value) => !value)}
                >
                  <Star size={12} strokeWidth={2} fill={favoritesOnly ? 'currentColor' : 'none'} />
                  只看收藏{favoriteIds.size > 0 ? ` ${favoriteIds.size}` : ''}
                </button>
              <Segmented
                activeIndex={categoryIndex}
                count={WALLPAPER_CATEGORIES.length}
                ariaLabel="壁纸分类"
                className="theme-cat-tabs"
              >
                {WALLPAPER_CATEGORIES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`segmented__btn${category === item.id ? ' is-active' : ''}`}
                    aria-pressed={category === item.id}
                    data-wallpaper-category-tab={item.id}
                    onClick={() => setCategory(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </Segmented>
              </div>
            </div>

            <div
              className="theme-wallpaper-scroll"
              data-wallpaper-category={category}
              role="tabpanel"
            >
              {category === 'custom' ? (
                <>
                  <div className="theme-wallpapers__subhead">
                    <h3>我的壁纸{favoritesOnly ? ' · 收藏' : ''}</h3>
                    <span className="theme-count-pill">
                      {customForCategory.length}/{customWallpapers.length}
                    </span>
                  </div>
                  <div className="theme-wallpaper-grid">
                    {!favoritesOnly && (
                      <button
                        type="button"
                        className="theme-wallpaper-upload"
                        disabled={importing || customWallpapers.length >= 20}
                        onClick={() => void handleImport()}
                      >
                        <span className="theme-wallpaper-upload__icon">
                          <Plus size={20} strokeWidth={2} />
                        </span>
                        <strong>{importing ? '正在导入…' : '上传壁纸'}</strong>
                        <span>支持 JPG、PNG、WebP，最多 20 张</span>
                      </button>
                    )}
                    {customForCategory.map((item) => (
                      <WallpaperTile
                        key={item.id}
                        id={item.id}
                        name={item.name}
                        src={item.src}
                        tag="自定义"
                        active={activeWallpaperId === item.id}
                        custom
                        favorite={favoriteIds.has(item.id)}
                        onSelect={() => setWallpaperId(item.id)}
                        onRemove={() => setPendingRemove(item)}
                        onToggleFavorite={() => toggleWallpaperFavorite(item.id)}
                      />
                    ))}
                  </div>
                  {customForCategory.length === 0 && (
                    <div className="theme-wallpaper-empty">
                      <ImagePlus size={18} strokeWidth={1.8} />
                      <span>
                        {favoritesOnly
                          ? '「我的壁纸」中还没有收藏的壁纸'
                          : '还没有自定义壁纸，上传一张图片作为背景'}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="theme-wallpapers__subhead">
                    <h3>
                      {WALLPAPER_CATEGORIES.find((item) => item.id === category)?.label}
                      {favoritesOnly ? ' · 收藏' : ''}
                    </h3>
                    <span className="theme-count-pill">{builtinForCategory.length} 张</span>
                  </div>
                  <div className="theme-wallpaper-grid">
                    {builtinForCategory.map((item) => (
                      <WallpaperTile
                        key={item.id}
                        id={item.id}
                        name={item.name}
                        src={item.src}
                        tag={item.tag}
                        active={activeWallpaperId === item.id}
                        favorite={favoriteIds.has(item.id)}
                        onSelect={() => setWallpaperId(item.id)}
                        onToggleFavorite={() => toggleWallpaperFavorite(item.id)}
                      />
                    ))}
                  </div>
                  {favoritesOnly && builtinForCategory.length === 0 && (
                    <div className="theme-wallpaper-empty">
                      <Star size={18} strokeWidth={1.8} />
                      <span>这个分类里还没有收藏的壁纸</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        <aside
          className="theme-preview"
          aria-label="主题实时预览"
          data-theme-preview="true"
          data-theme-dirty={dirty ? 'true' : 'false'}
          style={previewStyle}
        >
          <div className="theme-preview__head">
            <div>
              <h2>实时预览</h2>
              <p>{dirty ? '滑条已按新参数预览，点击「应用」后生效' : '当前设置会即时反映在这里'}</p>
            </div>
            <span className={`theme-live-pill${dirty ? ' is-dirty' : ''}`}>
              <span className="theme-live-pill__dot" aria-hidden="true" />
              {dirty ? '预览中 · 待应用' : '已生效'}
            </span>
          </div>

          <div className="theme-preview__stage">
            <CrossfadeWallpaper className="theme-preview__wallpaper" src={activeSrc} />
            <div
              className="theme-preview__card"
              style={{ borderRadius: `${tuning.cornerRadius}px` }}
            >
              <div className="theme-preview__card-head">
                <span className="theme-preview__kind">老式键盘</span>
                <strong>远山 AT-84</strong>
              </div>
              <PlaceholderKeyboard />
            </div>
          </div>

          <dl className="theme-preview__meta">
            <div>
              <dt>外观模式</dt>
              <dd>
                {modeLabelFromId(settings.mode)}
                {settings.mode === 'system'
                  ? ` · ${resolved === 'dark' ? '深色' : '浅色'}`
                  : ''}
              </dd>
            </div>
            <div>
              <dt>当前壁纸</dt>
              <dd>{activeName}</dd>
            </div>
            <div>
              <dt>毛玻璃</dt>
              <dd>
                {glassModeOption.label} · {tuning.glassMode === 'off' ? '0' : tuning.glassBlur}% · 饱和{' '}
                {tuning.glassSaturation}%
              </dd>
            </div>
            <div>
              <dt>界面圆角</dt>
              <dd>{tuning.cornerRadius}px</dd>
            </div>
            <div>
              <dt>壁纸参数</dt>
              <dd>
                模糊 {tuning.wallpaperBlur}% · 亮度 {tuning.wallpaperBrightness}%
              </dd>
            </div>
            <div>
              <dt>壁纸色彩</dt>
              <dd>
                饱和 {tuning.wallpaperSaturation}% · 缩放 {tuning.wallpaperScale}%
              </dd>
            </div>
          </dl>

          <p className="theme-preview__note">
            {dirty
              ? '当前只更新了右侧预览，点击顶部「应用」后才会应用到整个界面。'
              : '主题设置会自动保存，重启后仍然生效。'}
          </p>
        </aside>
      </div>
      <ConfirmDialog
        open={pendingReset}
        title="恢复默认主题"
        message="将重置外观模式、壁纸和玻璃质感设置为默认值；已上传的自定义壁纸不会删除。"
        confirmLabel="恢复默认"
        onConfirm={() => {
          setPendingReset(false)
          handleReset()
        }}
        onCancel={() => setPendingReset(false)}
      />
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        message="当前主题外观的预览修改还没有应用到界面，是否保存后再离开？"
        onCancel={() => setPendingLeave(null)}
        onDiscard={handleLeaveDiscard}
        onSave={handleLeaveSave}
      />
      <ConfirmDialog
        open={pendingRemove !== null}
        title="删除壁纸"
        message={`确定删除自定义壁纸「${pendingRemove?.name ?? ''}」？删除后无法恢复。`}
        confirmLabel="删除"
        danger
        busy={removingId !== null}
        onConfirm={() => {
          const target = pendingRemove
          setPendingRemove(null)
          if (target) void handleRemove(target)
        }}
        onCancel={() => setPendingRemove(null)}
      />
    </div>
  )
}