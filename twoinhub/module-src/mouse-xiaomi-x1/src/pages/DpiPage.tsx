import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'

import { Slider } from '@/components/ui/Slider'
import { Tooltip } from '@/components/ui/Tooltip'
import { Segmented } from '@/components/ui/Segmented'
import { SwapStage } from '@/components/ui/SwapStage'
import {
  DEFAULT_DPI_VALUES,
  DPI_MAX,
  DPI_MIN,
  DPI_STEP,
  clampDpi,
  type MouseParams,
} from '@shared/config'
import { applyPatchDebounced, applyPatchNow, flushDebouncedPatch } from '../store/sessionStore'
import { MousePair } from '../components/MousePair'
import { DpiLightingPanel } from './DpiLightingPanel'

export type DpiSubTab = 'dpi' | 'light'

/** 滑条刻度值：最小 / 常用档位 / 最大（50 与 26000 同样可点）。 */
const DPI_STOPS = [
  DPI_MIN,
  ...DEFAULT_DPI_VALUES.filter((v) => v > DPI_MIN && v < DPI_MAX),
  DPI_MAX,
].sort((a, b) => a - b)

/**
 * 滑轨刻度映射（参照雷柏 A Hub DPISlider 的分段控制点）：
 * 400→3.2%、800→6.8%、1200→10.8%、1600→15.3%、2400→23.6%、3200→32.6%、
 * 6400→50%、10050→66%，低中段给常用 DPI 留出足够间距；X1 上限 26000 线性延伸到 100%。
 */
const DPI_SCALE_POINTS: Array<[dpi: number, ratio: number]> = [
  [DPI_MIN, 0],
  [400, 3.2],
  [800, 6.8],
  [1200, 10.8],
  [1600, 15.3],
  [2400, 23.6],
  [3200, 32.6],
  [6400, 50],
  [10050, 66],
  [DPI_MAX, 100],
]

/** DPI 值 → 滑轨百分比（0..100）。 */
function dpiToRatio(value: number): number {
  const clamped = Math.min(DPI_MAX, Math.max(DPI_MIN, value))
  for (let i = 1; i < DPI_SCALE_POINTS.length; i++) {
    const [prevDpi, prevRatio] = DPI_SCALE_POINTS[i - 1]
    const [nextDpi, nextRatio] = DPI_SCALE_POINTS[i]
    if (clamped <= nextDpi) {
      const t = (clamped - prevDpi) / (nextDpi - prevDpi)
      return prevRatio + t * (nextRatio - prevRatio)
    }
  }
  return 100
}

/** 滑轨百分比（0..100）→ DPI 值（按 50 步进）。 */
function ratioToDpi(ratio: number): number {
  const clamped = Math.min(100, Math.max(0, ratio))
  for (let i = 1; i < DPI_SCALE_POINTS.length; i++) {
    const [prevDpi, prevRatio] = DPI_SCALE_POINTS[i - 1]
    const [nextDpi, nextRatio] = DPI_SCALE_POINTS[i]
    if (clamped <= nextRatio) {
      const t = (clamped - prevRatio) / (nextRatio - prevRatio)
      const raw = prevDpi + t * (nextDpi - prevDpi)
      return clampDpi(Math.round(raw / DPI_STEP) * DPI_STEP)
    }
  }
  return DPI_MAX
}

/** Slider 组件使用 0..1000 的整数位置。 */
function dpiToSlider(value: number): number {
  return Math.round(dpiToRatio(value) * 10)
}

function sliderToDpi(pos: number): number {
  return ratioToDpi(pos / 10)
}

/** 雷柏 A Hub 首栏「DPI设置」：内含「灵敏度设置」与「灯光设置」（按 DPI 档位调灯光色）两个子页签。 */
export function DpiPage({
  config,
  subTab,
  onSubTabChange,
  lightStageId,
  onLightStageChange,
  busy = false,
}: {
  config: MouseParams
  subTab: DpiSubTab
  onSubTabChange: (next: DpiSubTab) => void
  lightStageId: number
  onLightStageChange: (id: number) => void
  /** True while a device write + read-back is in flight: discrete controls grey out. */
  busy?: boolean
}) {
  const activeStage = config.stages.find((s) => s.id === config.activeStageId) ?? config.stages[0]
  const [liveColor, setLiveColor] = useState<string | null>(null)
  const handlePreviewColor = useCallback((hex: string | null) => setLiveColor(hex), [])
  const [localX, setLocalX] = useState(activeStage?.x ?? 800)
  const [localY, setLocalY] = useState(activeStage?.y ?? 800)
  const [xDraft, setXDraft] = useState(String(activeStage?.x ?? 800))
  const [yDraft, setYDraft] = useState(String(activeStage?.y ?? 800))

  useEffect(() => {
    setLocalX(activeStage?.x ?? 800)
    setXDraft(String(activeStage?.x ?? 800))
  }, [activeStage?.x, config.activeStageId])

  useEffect(() => {
    setLocalY(activeStage?.y ?? 800)
    setYDraft(String(activeStage?.y ?? 800))
  }, [activeStage?.y, config.activeStageId])

  if (!activeStage) return null

  const stagePayload = (x: number, y: number, color = activeStage.color) => ({
    stages: [{ id: activeStage.id, x, y, color }],
  })

  const changeActiveX = (value: number) => {
    const v = clampDpi(value)
    setLocalX(v)
    setXDraft(String(v))
    if (config.xyLinked) {
      setLocalY(v)
      setYDraft(String(v))
      void applyPatchDebounced(stagePayload(v, v), 420)
    } else {
      void applyPatchDebounced(stagePayload(v, activeStage.y), 420)
    }
  }

  const changeActiveY = (value: number) => {
    const v = clampDpi(value)
    setLocalY(v)
    setYDraft(String(v))
    void applyPatchDebounced(stagePayload(localX, v), 420)
  }

  const commitDraft = (axis: 'x' | 'y') => {
    const raw = Number(axis === 'x' ? xDraft : yDraft)
    const fallback = axis === 'x' ? localX : localY
    const next = Number.isFinite(raw) ? clampDpi(raw) : fallback
    if (axis === 'x') {
      setXDraft(String(next))
      if (next !== localX) changeActiveX(next)
    } else {
      setYDraft(String(next))
      if (next !== localY) changeActiveY(next)
    }
  }

  const stepDpi = (axis: 'x' | 'y', deltaSteps: number) => {
    const base = axis === 'x' ? localX : localY
    const next = clampDpi(Math.round((base + deltaSteps * DPI_STEP) / DPI_STEP) * DPI_STEP)
    if (axis === 'x') changeActiveX(next)
    else changeActiveY(next)
  }

  const selectStage = (id: number) => {
    if (id === config.activeStageId) return
    void flushDebouncedPatch().then(() => applyPatchNow({ activeStageId: id }, `已切换至 DPI ${id} 档`))
  }

  const maxStages = config.maxStageCount ?? 6
  const enabledStages = config.stages
    .filter((s) => s.id <= config.stageCount)
    .sort((a, b) => a.id - b.id)

  const addStage = () => {
    if (config.stageCount >= maxStages) return
    const nextCount = Math.min(maxStages, config.stageCount + 1)
    void flushDebouncedPatch().then(() =>
      applyPatchNow({ stageCount: nextCount }, `已添加 DPI ${nextCount} 档`),
    )
  }

  // 删除任意档位后重排编号，后续档位顺次前移；若删的是当前档则选中相邻档。
  const deleteStage = (stageId: number) => {
    if (config.stageCount <= 1) return
    const remaining = enabledStages.filter((s) => s.id !== stageId)
    const shifted = remaining.map((s, idx) => ({ id: idx + 1, x: s.x, y: s.y, color: s.color }))
    let nextActive = config.activeStageId
    if (nextActive === stageId) nextActive = Math.min(stageId, remaining.length)
    else if (nextActive > stageId) nextActive -= 1
    void flushDebouncedPatch().then(() =>
      applyPatchNow(
        { stages: shifted, stageCount: remaining.length, activeStageId: nextActive },
        `已删除 DPI ${stageId} 档`,
      ),
    )
    if (lightStageId === stageId) onLightStageChange(nextActive)
  }

  const lightStage = config.stages.find((s) => s.id === lightStageId) ?? activeStage
  const previewColor = subTab === 'light' ? (liveColor ?? lightStage.color) : activeStage.color
  const previewLed = { enabled: config.lighting.enabled, color: previewColor, brightness: config.lighting.brightness }

  const renderTicks = (axis: 'x' | 'y' | 'linked') => {
    const value = axis === 'y' ? localY : localX
    const apply = axis === 'y' ? changeActiveY : changeActiveX
    const aria = axis === 'y' ? 'Y 轴 DPI 刻度快捷值' : axis === 'x' ? 'X 轴 DPI 刻度快捷值' : 'DPI 刻度快捷值'
    const last = DPI_STOPS.length - 1
    return (
      <div className="mouse-dpi-ticks" role="group" aria-label={aria}>
        {DPI_STOPS.map((stop, i) => {
          const ratio = dpiToRatio(stop) / 100
          const align =
            i === 0
              ? 'translateX(-4px)'
              : i === last
                ? 'translateX(calc(-100% + 4px))'
                : 'translateX(-50%)'
          const active = value === stop
          const isMin = i === 0
          return (
            <span
              key={stop}
              className={`mouse-dpi-tick${active ? ' is-active' : ''}`}
              style={{ left: `${ratio * 100}%` }}
            >
              <i className="mouse-dpi-tick__mark" aria-hidden="true" />
              <button
                type="button"
                className={`mouse-dpi-tick__btn${active ? ' is-active' : ''}${isMin ? ' mouse-dpi-tick__btn--min' : ''}`}
                style={isMin ? undefined : { transform: align }}
                aria-label={isMin ? `设为最小 DPI ${stop}` : undefined}
                onClick={() => apply(stop)}
              >
                {isMin ? null : stop}
              </button>
            </span>
          )
        })}
      </div>
    )
  }

  return (
    <div className="mouse-section">
      <div className="mouse-preview-band">
        <div className="mouse-stage-view">
          <MousePair led={previewLed} />
          <div className="mouse-hero-panel">
            <div className="mouse-hero-card mouse-hero-card--compact mouse-dpi-hero-card">
              <SwapStage contentKey={subTab} variant="cross" className="mouse-hero-swap">
              {subTab === 'light' ? (
                <>
                  <div className="mouse-eyebrow">灯光设置 · 正在编辑 DPI {lightStage.id} 档</div>
                  <div className="mouse-light-preview-row" style={{ marginTop: 8 }}>
                    <span
                      className="mouse-led-swatch"
                      style={{
                        background: previewColor,
                        opacity: config.lighting.enabled ? Math.max(0.35, config.lighting.brightness / 100) : 0.22,
                        color: previewColor,
                      }}
                    />
                    <div>
                      <strong>{previewColor}</strong>
                      <div className="mouse-muted-sm">
                        亮度 {config.lighting.brightness}% · {config.lighting.enabled ? '指示灯开启' : '指示灯关闭'}
                      </div>
                    </div>
                  </div>
                  <div className="mouse-hero-chips" style={{ marginTop: 8 }}>
                    <span className="mouse-chip">灯光随 DPI 切换</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="mouse-eyebrow">DPI设置 · 当前生效第 {config.activeStageId} 档</div>
                  <div className="mouse-dpi-hero">
                    <strong>{localX}</strong>
                    <span>{!config.xyLinked ? `/ ${localY} DPI` : 'DPI'}</span>
                  </div>
                  <div className="mouse-hero-led-note">
                    <i className="mouse-color-dot" style={{ background: activeStage.color }} />
                    <span>指示灯颜色随档位切换：{activeStage.color}</span>
                  </div>
                </>
              )}
              </SwapStage>
            </div>
          </div>
        </div>
      </div>

      <div
        className="mouse-modes lighting__modes mouse-category-tabs mouse-dpi-subtabs"
        role="tablist"
        aria-label="DPI 子页签"
        style={{ '--mode-active-index': subTab === 'light' ? 1 : 0 } as CSSProperties}
      >
        <span className="mouse-modes__thumb mode-thumb" aria-hidden="true" />
        {([
          { id: 'dpi', label: '灵敏度设置' },
          { id: 'light', label: '灯光设置' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            className={`mouse-mode-tab${subTab === t.id ? ' is-active' : ''}`}
            onClick={() => {
              if (t.id !== subTab) onSubTabChange(t.id)
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <SwapStage className="mouse-dpi-subpage" contentKey={subTab} variant="lift">
      {subTab === 'light' ? (
        <DpiLightingPanel
          config={config}
          stageId={lightStage.id}
          onStageChange={onLightStageChange}
          onPreviewColorChange={handlePreviewColor}
          busy={busy}
        />
      ) : (
      <section className="mouse-editor lighting__editor mouse-editor--dpi" aria-label="DPI灵敏度设置">
        <div className="mouse-editor__grid mouse-editor__grid--2">
          {/* Column 1（窄列）— 雷柏式「DPI 档位」：3 列磁贴网格，首格 (+) 添加，标题栏删除当前档 */}
          <div className="mouse-col mouse-perf-dpi-col">
            <div className="mouse-col__title mouse-dpi-col-head">
              <h3>DPI 档位</h3>
              <Tooltip content={config.stageCount <= 1 ? '至少保留 1 个 DPI 档位' : `删除当前 DPI ${config.activeStageId} 档`}>
                <button
                  type="button"
                  className="mouse-dpi-tile-delete"
                  aria-label="删除当前 DPI 档位"
                  disabled={config.stageCount <= 1 || busy}
                  onClick={() => deleteStage(config.activeStageId)}
                >
                  <Trash2 size={14} />
                </button>
              </Tooltip>
            </div>

            <div className="mouse-dpi-tiles" role="group" aria-label="DPI 档位">
              <Tooltip content={config.stageCount >= maxStages ? `最多支持 ${maxStages} 个 DPI 档位` : '添加一个 DPI 档位'}>
                <button
                  type="button"
                  className="mouse-dpi-tile mouse-dpi-tile--add"
                  aria-label="添加 DPI 档位"
                  onClick={addStage}
                  disabled={config.stageCount >= maxStages || busy}
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              </Tooltip>
              {enabledStages.map((stage) => (
                <Tooltip
                  key={stage.id}
                  content={`切换到 DPI ${stage.id} 档（${stage.x}${config.xyLinked ? '' : ` / ${stage.y}`}）`}
                >
                  <button
                    type="button"
                    className={`mouse-dpi-tile${stage.id === config.activeStageId ? ' is-active' : ''}`}
                    aria-pressed={stage.id === config.activeStageId}
                    disabled={busy}
                    onClick={() => selectStage(stage.id)}
                  >
                    {stage.x}
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>

          {/* Column 2（宽列）— 放大 DPI 数值 + 微调 + 滑块；X/Y 联动方式放在标题右侧 */}
          <div className="mouse-col mouse-dpi-value-col">
            <div className="mouse-col__title mouse-dpi-value-head">
              <h3>DPI 设置</h3>
              <Segmented activeIndex={config.xyLinked ? 1 : 0} count={2} ariaLabel="X Y 轴联动">
                <button
                  type="button"
                  className={`segmented__btn${!config.xyLinked ? ' is-active' : ''}`}
                  disabled={busy}
                  onClick={() => {
                    if (config.xyLinked) void applyPatchNow({ xyLinked: false }, '已开启 X/Y 独立 DPI')
                  }}
                >
                  独立 X-Y
                </button>
                <button
                  type="button"
                  className={`segmented__btn${config.xyLinked ? ' is-active' : ''}`}
                  disabled={busy}
                  onClick={() => {
                    if (!config.xyLinked) void applyPatchNow({ xyLinked: true }, '已恢复 X/Y 联动')
                  }}
                >
                  联动
                </button>
              </Segmented>
            </div>
            <div className="mouse-dpi-axis-block">
              {config.xyLinked ? (
                <div className="mouse-dpi-tuning-block is-linked">
                  <div className="mouse-dpi-tuning-head">
                    <div className="mouse-dpi-readout-row">
                      <input
                        type="number"
                        className="mouse-dpi-big-input"
                        style={{ width: `${Math.max(3, xDraft.length || 1)}ch` }}
                        value={xDraft}
                        min={DPI_MIN}
                        max={DPI_MAX}
                        step={DPI_STEP}
                        aria-label="DPI 数值输入"
                        onChange={(e) => setXDraft(e.target.value)}
                        onBlur={() => commitDraft('x')}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                      />
                      <span className="mouse-dpi-readout__unit">DPI</span>
                      <div className="mouse-dpi-big-stepper" aria-label="DPI 微调">
                        <button type="button" aria-label="减少 DPI" onClick={() => stepDpi('x', -1)}>
                          <Minus size={15} />
                        </button>
                        <button type="button" aria-label="增加 DPI" onClick={() => stepDpi('x', 1)}>
                          <Plus size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                  <Slider
                    value={dpiToSlider(localX)}
                    min={0}
                    max={1000}
                    step={1}
                    ariaLabel="DPI 值"
                    onChange={(pos) => changeActiveX(sliderToDpi(pos))}
                  />
                  {renderTicks('linked')}
                </div>
              ) : (
                <>
                  <div className="mouse-dpi-tuning-block is-axis">
                    <div className="mouse-dpi-tuning-head">
                      <span className="ui-slider__label">X 轴 DPI</span>
                      <div className="mouse-dpi-readout-row">
                        <input
                          type="number"
                          className="mouse-dpi-big-input mouse-dpi-big-input--axis"
                          style={{ width: `${Math.max(3, xDraft.length || 1)}ch` }}
                          value={xDraft}
                          min={DPI_MIN}
                          max={DPI_MAX}
                          step={DPI_STEP}
                          aria-label="X 轴 DPI 数值"
                          onChange={(e) => setXDraft(e.target.value)}
                          onBlur={() => commitDraft('x')}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                        />
                        <span className="mouse-dpi-readout__unit">DPI</span>
                        <div className="mouse-dpi-big-stepper" aria-label="X 轴 DPI 微调">
                          <button type="button" aria-label="减少 X 轴 DPI" onClick={() => stepDpi('x', -1)}>
                            <Minus size={14} />
                          </button>
                          <button type="button" aria-label="增加 X 轴 DPI" onClick={() => stepDpi('x', 1)}>
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                    <Slider
                      value={dpiToSlider(localX)}
                      min={0}
                      max={1000}
                      step={1}
                      ariaLabel="X 轴 DPI"
                      onChange={(pos) => changeActiveX(sliderToDpi(pos))}
                    />
                    {renderTicks('x')}
                  </div>

                  <div className="mouse-dpi-tuning-block is-axis is-y">
                    <div className="mouse-dpi-tuning-head">
                      <span className="ui-slider__label">Y 轴 DPI</span>
                      <div className="mouse-dpi-readout-row">
                        <input
                          type="number"
                          className="mouse-dpi-big-input mouse-dpi-big-input--axis"
                          style={{ width: `${Math.max(3, yDraft.length || 1)}ch` }}
                          value={yDraft}
                          min={DPI_MIN}
                          max={DPI_MAX}
                          step={DPI_STEP}
                          aria-label="Y 轴 DPI 数值"
                          onChange={(e) => setYDraft(e.target.value)}
                          onBlur={() => commitDraft('y')}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                        />
                        <span className="mouse-dpi-readout__unit">DPI</span>
                        <div className="mouse-dpi-big-stepper" aria-label="Y 轴 DPI 微调">
                          <button type="button" aria-label="减少 Y 轴 DPI" onClick={() => stepDpi('y', -1)}>
                            <Minus size={14} />
                          </button>
                          <button type="button" aria-label="增加 Y 轴 DPI" onClick={() => stepDpi('y', 1)}>
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                    <Slider
                      value={dpiToSlider(localY)}
                      min={0}
                      max={1000}
                      step={1}
                      ariaLabel="Y 轴 DPI"
                      onChange={(pos) => changeActiveY(sliderToDpi(pos))}
                    />
                    {renderTicks('y')}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
      )}
      </SwapStage>
    </div>
  )
}
