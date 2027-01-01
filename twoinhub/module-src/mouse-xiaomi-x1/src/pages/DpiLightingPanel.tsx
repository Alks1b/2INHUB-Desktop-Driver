import { useEffect, useState } from 'react'
import { Droplets, Lightbulb, Palette, Plus } from 'lucide-react'

import { ColorPicker } from '@/components/ui/ColorPicker'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import { Tooltip } from '@/components/ui/Tooltip'
import type { MouseParams } from '@shared/config'
import { applyPatchDebounced, applyPatchNow } from '../store/sessionStore'
import { toast } from '../store/toast'

/** 参考设备驱动「颜色预览」基础颜色 24 色（按色相由暖到冷排成 8×3 方阵）。 */
const BASIC_COLORS: Array<{ name: string; hex: string }> = [
  { name: '正红', hex: '#FF2A2A' },
  { name: '橙红', hex: '#FF5722' },
  { name: '橙色', hex: '#FF8A00' },
  { name: '琥珀', hex: '#FFB300' },
  { name: '明黄', hex: '#FFE600' },
  { name: '黄绿', hex: '#A8FF00' },
  { name: '翠绿', hex: '#2EFF2E' },
  { name: '薄荷', hex: '#52FFB8' },
  { name: '青绿', hex: '#00FFD5' },
  { name: '天青', hex: '#00E5FF' },
  { name: '湖蓝', hex: '#00A8FF' },
  { name: '宝蓝', hex: '#1E50FF' },
  { name: '纯蓝', hex: '#1A00FF' },
  { name: '靛紫', hex: '#5A00FF' },
  { name: '紫罗兰', hex: '#9400FF' },
  { name: '洋红', hex: '#FF00D4' },
  { name: '粉红', hex: '#FF3B9D' },
  { name: '玫红', hex: '#FF1E56' },
  { name: '珊瑚', hex: '#FF6E6E' },
  { name: '天蓝', hex: '#38B6FF' },
  { name: '薰衣草', hex: '#C48CFF' },
  { name: '象牙白', hex: '#FFF3D6' },
  { name: '纯白', hex: '#FFFFFF' },
  { name: '曜石灰', hex: '#8C939E' },
]

const FAV_STORAGE_KEY = 'twoinhub.x1.dpiLightFavorites.v1'
const FAV_SLOTS = 16

function loadFavorites(): Array<string | null> {
  try {
    const raw = localStorage.getItem(FAV_STORAGE_KEY)
    if (!raw) return Array.from({ length: FAV_SLOTS }, () => null)
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return Array.from({ length: FAV_SLOTS }, () => null)
    return Array.from({ length: FAV_SLOTS }, (_, i) => {
      const v = parsed[i]
      return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null
    })
  } catch {
    return Array.from({ length: FAV_SLOTS }, () => null)
  }
}

function saveFavorites(slots: Array<string | null>) {
  try {
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(slots))
  } catch {
    // Ignore storage quota errors; UI state still works for this session.
  }
}

export function DpiLightingPanel({
  config,
  stageId,
  onStageChange,
  onPreviewColorChange,
  busy = false,
}: {
  config: MouseParams
  stageId: number
  onStageChange: (id: number) => void
  onPreviewColorChange: (hex: string | null) => void
  busy?: boolean
}) {
  const enabledStages = config.stages.filter((s) => s.id <= config.stageCount)
  const targetStage = config.stages.find((s) => s.id === stageId) ?? enabledStages[0] ?? config.stages[0]
  const [draftColor, setDraftColor] = useState(targetStage?.color ?? '#FF0000')
  const [favorites, setFavorites] = useState<Array<string | null>>(loadFavorites)
  const [localBrightness, setLocalBrightness] = useState(config.lighting.brightness)

  useEffect(() => {
    setLocalBrightness(config.lighting.brightness)
  }, [config.lighting.brightness])

  useEffect(() => {
    if (targetStage) {
      setDraftColor(targetStage.color)
      onPreviewColorChange(targetStage.color)
    }
  }, [stageId, targetStage?.color])

  // Restore preview LED to hardware stage color when leaving lighting sub-tab.
  useEffect(() => () => onPreviewColorChange(null), [onPreviewColorChange])

  if (!targetStage) return null

  const applyStageColor = (hex: string) => {
    setDraftColor(hex)
    onPreviewColorChange(hex)
    void applyPatchDebounced({ stages: [{ id: targetStage.id, x: targetStage.x, y: targetStage.y, color: hex }] }, 320)
  }

  const updateFav = (next: Array<string | null>) => {
    setFavorites(next)
    saveFavorites(next)
  }

  const addFavoriteToFirstFree = () => {
    const idx = favorites.findIndex((c) => !c)
    if (idx === -1) {
      toast('收藏颜色已满（16 个），双击已有收藏色可移除', 'info')
      return
    }
    const next = [...favorites]
    next[idx] = draftColor
    updateFav(next)
    toast(`已将 ${draftColor} 加入收藏颜色`, 'success')
  }

  return (
    <section className="mouse-editor lighting__editor mouse-editor--dpi-light" aria-label="灯光设置">
      <div className="mouse-editor__grid">
        {/* Column 1 — choose which DPI stage light to edit */}
        <div className="mouse-col">
          <div className="mouse-col__title">
            <h3>DPI 档位灯光</h3>
            <Lightbulb size={14} className="mouse-muted-icon" aria-hidden="true" />
          </div>
          <div className="mouse-dpi-light-stages" role="radiogroup" aria-label="选择灯光档位">
            {enabledStages.map((stage) => {
              const selected = stage.id === targetStage.id
              return (
                <button
                  key={stage.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`mouse-dpi-light-stage${selected ? ' is-selected' : ''}`}
                  onClick={() => onStageChange(stage.id)}
                >
                  <span className="mouse-dpi-light-stage__sq" style={{ background: stage.color }} aria-hidden="true" />
                  <span className="mouse-dpi-light-stage__txt">
                    <strong>DPI {stage.id}</strong>
                    <small>{stage.id === config.activeStageId ? '生效中' : `${stage.x}`}</small>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Column 2 — custom color canvas */}
        <div className="mouse-col">
          <div className="mouse-col__title">
            <h3>自定义颜色</h3>
            <span className="mouse-mono-tag">{draftColor}</span>
          </div>
          <div className="mouse-dpi-colorpicker-wrap">
            <ColorPicker value={draftColor} onChange={applyStageColor} />
          </div>
          <div className="mouse-dpi-color-hint">
            <Droplets size={12} aria-hidden="true" />
            <span>灯光随 DPI 档位走，调整自动写入 DPI {targetStage.id} 档位色</span>
          </div>
        </div>

        {/* Column 3 — device-style basic color matrix + favorite slots */}
        <div className="mouse-col">
          <div className="mouse-col__title">
            <h3>颜色预设</h3>
            <Palette size={14} className="mouse-muted-icon" aria-hidden="true" />
          </div>
          <div className="mouse-preset-block-label">基础颜色</div>
          <div className="mouse-official-swatches" role="group" aria-label="基础颜色">
            {BASIC_COLORS.map((item) => (
              <Tooltip key={item.hex} content={`${item.name} ${item.hex}`}>
                <button
                  type="button"
                  className={`mouse-official-sq${draftColor.toUpperCase() === item.hex ? ' is-active' : ''}`}
                  style={{ background: item.hex }}
                  aria-label={`基础颜色 ${item.name}`}
                  data-color={item.hex}
                  onClick={() => applyStageColor(item.hex)}
                />
              </Tooltip>
            ))}
          </div>
          <div className="mouse-preset-block-label mouse-fav-label">
            <span>收藏颜色</span>
            <button type="button" className="mouse-fav-add" onClick={addFavoriteToFirstFree} title="收藏当前颜色">
              <Plus size={11} aria-hidden="true" /> 收藏当前色
            </button>
          </div>
          <div className="mouse-official-swatches is-fav" role="group" aria-label="收藏颜色">
            {favorites.map((hex, i) => (
              <button
                key={i}
                type="button"
                className={`mouse-official-sq${hex ? '' : ' is-empty'}${hex && draftColor.toUpperCase() === hex ? ' is-active' : ''}`}
                style={{ background: hex ?? '#ffffff' }}
                aria-label={hex ? `使用收藏色 ${hex}` : `收藏当前色到第 ${i + 1} 格`}
                title={hex ? `${hex}：点击使用，双击移除` : '白色空位：点击收藏当前颜色'}
                onClick={() => {
                  if (hex) applyStageColor(hex)
                  else {
                    const next = [...favorites]
                    next[i] = draftColor
                    updateFav(next)
                    toast(`已收藏到第 ${i + 1} 格`, 'success')
                  }
                }}
                onDoubleClick={() => {
                  if (!hex) return
                  const next = [...favorites]
                  next[i] = null
                  updateFav(next)
                }}
              />
            ))}
          </div>
        </div>

        {/* Column 4 — global indicator light: switch + keyboard-style brightness slider */}
        <div className="mouse-col">
          <div className="mouse-col__title">
            <h3>灯光</h3>
            <Lightbulb size={14} className="mouse-muted-icon" aria-hidden="true" />
          </div>
          <div className="mouse-switch-card">
            <div className="mouse-switch-card__text">
              <strong>RGB 指示灯</strong>
              <span>关闭后保留亮度设置</span>
            </div>
            <Switch
              checked={config.lighting.enabled}
              label=""
              ariaLabel="RGB 指示灯开关"
              disabled={busy}
              onChange={(on) => void applyPatchNow({ lighting: { enabled: on } }, on ? 'RGB 指示灯已开启' : 'RGB 指示灯已关闭')}
            />
          </div>
          <div className="mouse-slider-wrap mouse-light-brightness-wrap">
            <Slider
              value={localBrightness}
              min={0}
              max={100}
              step={1}
              label="灯光亮度"
              display={`${localBrightness}%`}
              minLabel="0%"
              maxLabel="100%"
              disabled={!config.lighting.enabled}
              onChange={(value) => {
                setLocalBrightness(value)
                void applyPatchDebounced({ lighting: { brightness: value } }, 380)
              }}
            />
          </div>
        </div>
      </div>
    </section>
  )
}
