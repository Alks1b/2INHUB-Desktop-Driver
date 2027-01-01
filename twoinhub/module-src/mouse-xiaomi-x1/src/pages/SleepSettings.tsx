import { useEffect, useMemo, useState } from 'react'
import { Info } from 'lucide-react'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import type { MouseParams } from '@shared/config'
import { applyPatchDebounced, applyPatchNow } from '../store/sessionStore'

const SLEEP_PRESET = [2, 5, 10, 15, 30, 45, 60, 90, 120]

function sleepOptionsFor(seconds: number): number[] {
  const current = Math.max(1, Math.round(seconds / 60))
  return Array.from(new Set([...SLEEP_PRESET, current])).sort((a, b) => a - b)
}

/** 自动休眠开关与休眠等待时间滑条（与键盘设置页休眠时间滑条一致，复用在「鼠标设置」页）。 */
export function SleepSettingsFields({ config, busy = false }: { config: MouseParams; busy?: boolean }) {
  const sleepOptions = useMemo(() => sleepOptionsFor(config.sleepTimeSeconds), [config.sleepTimeSeconds])
  const effectiveMinutes = Math.max(1, Math.round(config.sleepTimeSeconds / 60))
  const currentIndex = Math.max(0, sleepOptions.indexOf(effectiveMinutes))
  const [localIndex, setLocalIndex] = useState(currentIndex)

  useEffect(() => {
    setLocalIndex(currentIndex)
  }, [currentIndex])

  const index = Math.min(sleepOptions.length - 1, Math.max(0, localIndex))
  const minutes = sleepOptions[index] ?? effectiveMinutes

  return (
    <>
      <div className="mouse-switch-card">
        <div className="mouse-switch-card__text">
          <strong>自动休眠</strong>
          <span>长时间未操作后进入低功耗休眠</span>
        </div>
        <Switch
          checked={config.autoSleepEnabled}
          label=""
          ariaLabel="自动休眠"
          disabled={busy}
          onChange={(on) => void applyPatchNow({ autoSleepEnabled: on }, on ? '已开启自动休眠' : '已关闭自动休眠')}
        />
      </div>
      <div className="mouse-slider-wrap mouse-sleep-slider-wrap">
        <Slider
          value={index}
          min={0}
          max={Math.max(0, sleepOptions.length - 1)}
          step={1}
          label="休眠等待时间"
          display={`${minutes} 分钟`}
          minLabel={`${sleepOptions[0]} 分钟`}
          maxLabel={`${sleepOptions[sleepOptions.length - 1]} 分钟`}
          disabled={!config.autoSleepEnabled}
          ariaLabel="休眠等待时间"
          onChange={(nextIndex) => {
            const nextMinutes = sleepOptions[nextIndex]
            if (nextMinutes === undefined) return
            setLocalIndex(nextIndex)
            void applyPatchDebounced({ sleepTimeSeconds: nextMinutes * 60 }, 420)
          }}
        />
      </div>
    </>
  )
}

/** 参数页风格的休眠模块（开关 + 离散时间点滑条 + 说明），统一用于「鼠标设置」页的无线休眠时间。 */
export function SleepSettingsPanel({ config, busy = false }: { config: MouseParams; busy?: boolean }) {
  const minutes = Math.max(1, Math.round(config.sleepTimeSeconds / 60))
  return (
    <>
      <SleepSettingsFields config={config} busy={busy} />
      <div className={`mouse-sleep-note${config.autoSleepEnabled ? '' : ' is-off'}`} role="status">
        <Info size={13} aria-hidden="true" />
        <div>
          <strong>
            {config.autoSleepEnabled ? `闲置 ${minutes} 分钟后自动休眠` : '自动休眠已关闭'}
          </strong>
          <span>
            {config.autoSleepEnabled
              ? '移动或点击鼠标即可唤醒，自动恢复当前 DPI 与按键配置。'
              : '鼠标将保持当前连接，不进入低功耗休眠。'}
          </span>
        </div>
      </div>
    </>
  )
}

const LOW_BATTERY_DEFAULT = 10
const LOW_BATTERY_MIN = 5
const LOW_BATTERY_MAX = 50
const LOW_BATTERY_STEP = 5

/** 鼠标设置页「低电量显示」模块：08:02 阈值开关 + 阈值滑条，电量过低时指示灯闪红提醒。 */
export function LowBatterySettingsCard({
  config,
  batteryPercent,
  busy = false,
}: {
  config: MouseParams
  batteryPercent: number | null
  busy?: boolean
}) {
  const threshold = config.lowBatteryThreshold
  const enabled = threshold > 0
  const [localThreshold, setLocalThreshold] = useState(
    threshold >= LOW_BATTERY_MIN ? Math.min(LOW_BATTERY_MAX, threshold) : LOW_BATTERY_DEFAULT,
  )

  useEffect(() => {
    if (threshold >= LOW_BATTERY_MIN) setLocalThreshold(Math.min(LOW_BATTERY_MAX, threshold))
  }, [threshold])

  const lowNow = typeof batteryPercent === 'number' && enabled && batteryPercent <= threshold

  return (
    <>
      <div className="mouse-switch-card">
        <div className="mouse-switch-card__text">
          <strong>低电量提示</strong>
          <span>电量过低时指示灯闪烁红灯提醒</span>
        </div>
        <Switch
          checked={enabled}
          label=""
          ariaLabel="低电量提示"
          disabled={busy}
          onChange={(on) =>
            void applyPatchNow(
              { lowBatteryThreshold: on ? localThreshold : 0 },
              on ? `低电量提醒已开启（阈值 ${localThreshold}%）` : '低电量提醒已关闭',
            )
          }
        />
      </div>
      <div className="mouse-slider-wrap mouse-setting-slider">
        <Slider
          value={localThreshold}
          min={LOW_BATTERY_MIN}
          max={LOW_BATTERY_MAX}
          step={LOW_BATTERY_STEP}
          label="提醒阈值"
          display={enabled ? `${localThreshold}%` : '已关闭'}
          minLabel="5%"
          maxLabel="50%"
          disabled={!enabled}
          onChange={(value) => {
            setLocalThreshold(value)
            void applyPatchDebounced({ lowBatteryThreshold: value }, 420)
          }}
        />
      </div>
      <div
        className={`mouse-sleep-note${lowNow ? ' is-warning' : enabled ? '' : ' is-off'}`}
        role="status"
      >
        <Info size={13} aria-hidden="true" />
        <div>
          <strong>
            {!enabled
              ? '低电量提醒已关闭'
              : lowNow
                ? `当前电量 ${batteryPercent}%，已低于阈值`
                : `低于 ${threshold}% 时提醒`}
          </strong>
          <span>
            {!enabled
              ? '阈值写入 0，指示灯不再闪烁红灯提醒。'
              : lowNow
                ? `电量已低于 ${threshold}% 阈值，指示灯会闪烁红灯提醒。`
                : typeof batteryPercent === 'number'
                  ? `当前电量 ${batteryPercent}%，低于 ${threshold}% 时指示灯闪烁红灯提醒。`
                  : `电量低于 ${threshold}% 时指示灯闪烁红灯提醒。`}
          </span>
        </div>
      </div>
    </>
  )
}
