import type { CSSProperties } from 'react'
import {
  Activity,
  AudioWaveform,
  ExternalLink,
  Info,
  Radio,
  Ruler,
} from 'lucide-react'

import { Segmented } from '@/components/ui/Segmented'
import { Switch } from '@/components/ui/Switch'
import { Tooltip } from '@/components/ui/Tooltip'
import { POLLING_RATES, type MouseParams } from '@shared/config'
import { api } from '../shared/bridge'
import {
  applyPatchNow,
  flushDebouncedPatch,
  type SyncStatus,
} from '../store/sessionStore'
import { toast } from '../store/toast'
import { MousePair } from '../components/MousePair'

function FieldTitle({ label, tip }: { label: string; tip?: string }) {
  return (
    <div className="mouse-field-title">
      <span>{label}</span>
      {tip && (
        <Tooltip content={tip}>
          <span className="mouse-info-trigger" aria-label={`${label}说明`}>
            <Info size={12} />
          </span>
        </Tooltip>
      )}
    </div>
  )
}

// Rapoo A Hub style polling staircase: column heights rise with report rate (percent of the row).
const POLL_BAR_HEIGHT: Record<number, number> = {
  125: 46,
  250: 55,
  500: 64,
  1000: 78,
  2000: 85,
  4000: 93,
  8000: 100,
}

function intervalText(hz: number): string {
  if (!hz) return '—'
  const ms = 1000 / hz
  return Number.isInteger(ms) ? `${ms} ms` : `${ms.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')} ms`
}

/**
 * 统一「参数」页：回报率（左侧宽栏）+ 传感器（右侧窄栏，含静默高度与传感器开关）。
 * 灯光设置统一收拢到「DPI设置 → 灯光设置」，休眠设置统一收拢到「鼠标设置 → 无线休眠时间」。
 */
export function ParamsPage({
  config,
  syncStatus,
}: {
  config: MouseParams
  syncStatus: SyncStatus
}) {
  const activeStage = config.stages.find((s) => s.id === config.activeStageId) ?? config.stages[0]
  const stageColor = activeStage?.color ?? config.lighting.color
  const previewLed = { enabled: config.lighting.enabled, color: stageColor, brightness: config.lighting.brightness }
  // While a write + read-back is in flight the discrete controls grey out (the optimistic
  // value is already shown); they unlock again as soon as the device snapshot returns.
  const busy = syncStatus === 'saving'

  return (
    <div className="mouse-section">
      <div className="mouse-preview-band">
        <div className="mouse-stage-view">
          <MousePair led={previewLed} />
          <div className="mouse-hero-panel mouse-hero-panel--params">
            <div className="mouse-hero-card mouse-hero-card--compact">
              <div className="mouse-eyebrow">参数 · 回报率与传感器</div>
              <div className="mouse-dpi-hero">
                <strong>{config.pollingRate}</strong>
                <span>Hz</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <section className="mouse-editor lighting__editor mouse-editor--params" aria-label="参数">
        <div className="mouse-editor__grid">
          {/* Column 1 — polling rate card (Rapoo A Hub staircase) */}
          <div className="mouse-col mouse-params-poll-col">
            <div className="mouse-polling-panel" role="group" aria-label="USB 报告率">
              <div className="mouse-polling-panel__head">
                <h3>回报率</h3>
                <Radio size={14} className="mouse-muted-icon" aria-hidden="true" />
              </div>
              <div className="mouse-polling-bars">
                {POLLING_RATES.map((hz) => {
                  const active = config.pollingRate === hz
                  return (
                    <Tooltip key={hz} content={`设置回报率为 ${hz} Hz（理论间隔 ${intervalText(hz)}）`}>
                      <button
                        type="button"
                        className={`mouse-poll-bar${active ? ' is-active' : ''}`}
                        style={{ '--poll-h': `${POLL_BAR_HEIGHT[hz]}%` } as CSSProperties}
                        aria-pressed={active}
                        disabled={busy}
                        onClick={() => {
                          if (config.pollingRate === hz) return
                          void flushDebouncedPatch().then(() => applyPatchNow({ pollingRate: hz }, `回报率已设为 ${hz} Hz`))
                        }}
                      >
                        <span className="mouse-poll-bar__label">{hz}Hz</span>
                      </button>
                    </Tooltip>
                  )
                })}
              </div>
              {syncStatus === 'error' && <span className="mouse-muted-sm">上次写入失败，可重试切换。</span>}
            </div>
          </div>

          {/* Column 2 (narrow, far right) — sensor switches + LOD */}
          <div className="mouse-col mouse-params-sensor-col">
            <div className="mouse-col__title">
              <h3>传感器</h3>
              <Tooltip content="调用系统鼠标属性面板（双击速度、指针选项等）">
                <button
                  type="button"
                  className="mouse-btn mouse-btn--ghost mouse-title-action"
                  onClick={() => {
                    void api.mouse.openMouseProperties().then((r) => {
                      if (r.ok) toast('已打开 Windows 鼠标属性', 'info')
                      else toast('当前系统不支持打开鼠标属性面板', 'error')
                    })
                  }}
                >
                  <ExternalLink size={12} aria-hidden="true" />
                  系统鼠标设置
                </button>
              </Tooltip>
            </div>
            <div className="mouse-switch-list">
              <div className="mouse-switch-card mouse-switch-card--sensor">
                <span className="mouse-switch-card__icon" aria-hidden="true"><Activity size={16} strokeWidth={1.8} /></span>
                <div className="mouse-switch-card__text">
                  <strong>移动同步</strong>
                  <span>算法修正移动轨迹，提升追踪稳定性</span>
                </div>
                <Switch
                  checked={config.motionSync}
                  label=""
                  ariaLabel="移动同步"
                  disabled={busy}
                  onChange={(checked) => void applyPatchNow({ motionSync: checked }, checked ? '已开启移动同步' : '已关闭移动同步')}
                />
              </div>
              <div className="mouse-switch-card mouse-switch-card--sensor">
                <span className="mouse-switch-card__icon" aria-hidden="true"><Ruler size={16} strokeWidth={1.8} /></span>
                <div className="mouse-switch-card__text">
                  <strong>直线修正</strong>
                  <span>修正直线移动偏差，消除偏移抖动</span>
                </div>
                <Switch
                  checked={config.angleSnap}
                  label=""
                  ariaLabel="直线修正"
                  disabled={busy}
                  onChange={(checked) => void applyPatchNow({ angleSnap: checked }, checked ? '已开启直线修正' : '已关闭直线修正')}
                />
              </div>
              <div className="mouse-switch-card mouse-switch-card--sensor">
                <span className="mouse-switch-card__icon" aria-hidden="true"><AudioWaveform size={16} strokeWidth={1.8} /></span>
                <div className="mouse-switch-card__text">
                  <strong>波浪修正</strong>
                  <span>高DPI下抑制波浪抖动，移动更平滑</span>
                </div>
                <Switch
                  checked={config.rippleControl}
                  label=""
                  ariaLabel="波浪修正"
                  disabled={busy}
                  onChange={(checked) => void applyPatchNow({ rippleControl: checked }, checked ? '已开启波浪修正' : '已关闭波浪修正')}
                />
              </div>
            </div>

            <div className="mouse-divider" />

            <div className="mouse-perf-lod-block">
              <FieldTitle label="静默高度（LOD）" tip="传感器离开鼠标垫后停止跟踪的高度；「低」适合小幅抬鼠微调。" />
              <Segmented activeIndex={config.lod ? 1 : 0} count={2} ariaLabel="静默高度" className="mouse-full-seg">
                {[
                  { label: '低', val: 0 },
                  { label: '高', val: 1 },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className={`segmented__btn${config.lod === item.val ? ' is-active' : ''}`}
                    disabled={busy}
                    onClick={() => {
                      if (config.lod !== item.val) void applyPatchNow({ lod: item.val }, `静默高度已设为${item.label}`)
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </Segmented>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
