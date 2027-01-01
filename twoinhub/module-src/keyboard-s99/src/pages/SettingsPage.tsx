import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Usb,
  Wifi,
} from 'lucide-react'

import {
  DEFAULT_SETTINGS,
  SLEEP_OPTIONS,
  createDefaultConfig,
  normalizeSettingsConfig,
  type SettingsConfig,
} from '@shared/config'
import type { DeviceInfo } from '@shared/device'

import { KeyboardBoard } from '@/components/keyboard/KeyboardBoard'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import { Tooltip } from '@/components/ui/Tooltip'
import { SKINS } from '@/data/catalog'
import { formatClock, relativeLuminance } from '@/lib/color'
import { api } from '@/shared/bridge'
import { BatteryPanel } from './power/BatteryPanel'
import {
  DEFAULT_SKIN_INDEX,
  applyKeyboardSettings,
  getSessionState,
  saveConfigDraft,
  setWasdSwap,
  setWinKeyLock,
  updateConfig,
  updateSettings,
  useSession,
} from '@/store/sessionStore'

type ApplyTone = 'idle' | 'saving' | 'ok' | 'error'

interface ApplyFeedback {
  tone: ApplyTone
  message: string
}

interface NoticeDialog {
  title: string
  message: string
}

const APPLY_DEBOUNCE_MS = 420
const SLEEP_MAX_INDEX = SLEEP_OPTIONS.length - 1
// Keep in sync with .settings__preview--from-page transition duration in settings.css.
const PREVIEW_ZOOM_END_MS = 620

export interface SettingsPageProps {
  /** 预览缩放动画结束后通知 workspace 显示底部设置卡片。 */
  onZoomInEnd?: () => void
}

function sleepIndexForUnits(units: number): number {
  const index = SLEEP_OPTIONS.findIndex((option) => option.units === units)
  if (index >= 0) return index
  // Fallback: nearest option (normalizeSettingsConfig already snaps persisted values).
  return SLEEP_OPTIONS.reduce(
    (best, option, i) =>
      Math.abs(option.units - units) < Math.abs(SLEEP_OPTIONS[best].units - units) ? i : best,
    0,
  )
}

function connectionLabel(device: DeviceInfo | null): string {
  if (!device || !device.connected) return '未连接'
  return device.connection === 'wireless' ? '2.4G 无线' : 'USB 有线'
}

function modelLabel(device: DeviceInfo | null): string {
  if (!device) return 'S99'
  const model = device.model ?? ''
  if (/s99/i.test(model) || /s99/i.test(device.name)) return 'S99'
  return model || '—'
}

export function SettingsPage({ onZoomInEnd }: SettingsPageProps = {}) {
  const session = useSession()
  const device = session.device
  const offline = !device?.connected
  const config = session.config
  const settings = useMemo(
    () => normalizeSettingsConfig(config?.settings),
    [config?.settings],
  )

  const [feedback, setFeedback] = useState<ApplyFeedback>({
    tone: 'idle',
    message: '更改后自动写入键盘',
  })
  const [resetOpen, setResetOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [factoryOpen, setFactoryOpen] = useState(false)
  const [factoryResetting, setFactoryResetting] = useState(false)
  const [wasdSwapping, setWasdSwapping] = useState(false)
  const [winLocking, setWinLocking] = useState(false)
  const [notice, setNotice] = useState<NoticeDialog | null>(null)
  const [previewEntered, setPreviewEntered] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })

  const applyTimerRef = useRef<number | null>(null)
  const applySeqRef = useRef(0)
  const mountedRef = useRef(true)
  const zoomEndRef = useRef(onZoomInEnd)
  zoomEndRef.current = onZoomInEnd
  const zoomNotifiedRef = useRef(false)

  const clearApplyTimer = useCallback(() => {
    if (applyTimerRef.current !== null) {
      window.clearTimeout(applyTimerRef.current)
      applyTimerRef.current = null
    }
  }, [])

  const runApply = useCallback(async () => {
    const latest = getSessionState().config?.settings
    if (!latest) return
    const seq = ++applySeqRef.current
    if (mountedRef.current) setFeedback({ tone: 'saving', message: '正在写入键盘…' })
    const result = await applyKeyboardSettings(normalizeSettingsConfig(latest))
    if (!mountedRef.current || seq !== applySeqRef.current) return
    if (result.success) {
      const time = formatClock(new Date()).slice(11)
      setFeedback({ tone: 'ok', message: `已写入键盘 · ${time}` })
    } else {
      setFeedback({ tone: 'error', message: result.message || '设置写入失败' })
    }
  }, [])

  const scheduleApply = useCallback(() => {
    clearApplyTimer()
    setFeedback({ tone: 'saving', message: '等待写入键盘…' })
    applyTimerRef.current = window.setTimeout(() => {
      applyTimerRef.current = null
      void runApply()
    }, APPLY_DEBOUNCE_MS)
  }, [clearApplyTimer, runApply])

  // Flush a pending debounced slider write if the user leaves the page before it fires.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (applyTimerRef.current !== null) {
        window.clearTimeout(applyTimerRef.current)
        applyTimerRef.current = null
        const latest = getSessionState().config?.settings
        if (latest) void applyKeyboardSettings(normalizeSettingsConfig(latest))
      }
    }
  }, [])

  // Enter zoom: start from the shared preview size, then settle into the smaller settings preview.
  useEffect(() => {
    if (previewEntered) return
    let raf2 = 0
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setPreviewEntered(true))
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
    }
  }, [previewEntered])

  // Reveal the bottom card only after the preview zoom settles.
  useEffect(() => {
    if (!previewEntered) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (!zoomNotifiedRef.current) {
        zoomNotifiedRef.current = true
        zoomEndRef.current?.()
      }
      return
    }
    const timer = window.setTimeout(() => {
      if (zoomNotifiedRef.current) return
      zoomNotifiedRef.current = true
      zoomEndRef.current?.()
    }, PREVIEW_ZOOM_END_MS)
    return () => window.clearTimeout(timer)
  }, [previewEntered])

  const commitDeviceSetting = (
    updater: (current: SettingsConfig) => SettingsConfig,
    timing: 'immediate' | 'debounced',
  ) => {
    const next = updateSettings(updater, { persist: 'none' })
    if (!next) return
    if (timing === 'immediate') {
      clearApplyTimer()
      void runApply()
    } else {
      scheduleApply()
    }
  }

  const onPollingRate = (value: number) =>
    commitDeviceSetting(
      (s) => ({ ...s, pollingRate: Math.max(0, Math.min(3, Math.round(value))) }),
      'debounced',
    )

  const onSixKeyToggle = (checked: boolean) =>
    commitDeviceSetting((s) => ({ ...s, sixKeyRollover: checked }), 'immediate')

  const onSmartSpeedToggle = (checked: boolean) =>
    commitDeviceSetting((s) => ({ ...s, smartSpeed: checked }), 'immediate')

  const onSleepToggle = (checked: boolean) =>
    commitDeviceSetting(
      (s) => ({ ...s, sleep: { ...s.sleep, enabled: checked } }),
      'immediate',
    )

  const onSleepIndex = (index: number) => {
    const option = SLEEP_OPTIONS[Math.max(0, Math.min(SLEEP_MAX_INDEX, Math.round(index)))]
    if (!option) return
    commitDeviceSetting((s) => ({ ...s, sleep: { ...s.sleep, units: option.units } }), 'debounced')
  }

  const onSelectSkin = (index: number) => {
    if (index === settings.productColor) return
    updateSettings((s) => ({ ...s, productColor: index }), { persist: 'now' })
  }

  // S99: MAC 模式写入键盘功能信息 [27]，同时切换预览键名。
  const onMacToggle = (checked: boolean) => {
    commitDeviceSetting((s) => ({ ...s, macMode: checked }), 'immediate')
    setFeedback({
      tone: 'idle',
      message: checked ? '正在切换为 MAC 模式…' : '正在切换为 Windows 模式…',
    })
  }

  const onWasdToggle = async (checked: boolean) => {
    if (wasdSwapping) return
    clearApplyTimer()
    applySeqRef.current += 1
    setWasdSwapping(true)
    setFeedback({
      tone: 'saving',
      message: checked ? '正在写入 WASD 交换…' : '正在关闭 WASD 交换…',
    })
    const result = await setWasdSwap(checked)
    if (!mountedRef.current) return
    setWasdSwapping(false)
    if (result.success) {
      const time = formatClock(new Date()).slice(11)
      setFeedback({ tone: 'ok', message: `${result.message} · ${time}` })
    } else {
      setFeedback({ tone: 'error', message: result.message || 'WASD 交换写入失败' })
    }
  }

  const onWinLockToggle = async (checked: boolean) => {
    if (winLocking) return
    setWinLocking(true)
    const result = await setWinKeyLock(checked)
    if (!mountedRef.current) return
    setWinLocking(false)
    if (!result.success) {
      setFeedback({ tone: 'error', message: result.message || 'Win 键锁定设置失败' })
      return
    }
    const time = formatClock(new Date()).slice(11)
    setFeedback({
      tone: 'ok',
      message: `${checked ? 'Win 键锁定已开启' : 'Win 键锁定已关闭'} · ${time}`,
    })
    setNotice({
      title: checked ? 'Win 键锁定已开启' : 'Win 键锁定已关闭',
      message: checked
        ? '已锁定键盘的左右 Win 键，游戏时不会再误触开始菜单或 Win 快捷键。\n\n锁定状态已写入键盘并掉电保存，同时驱动运行期间保持主机拦截。'
        : '键盘的左右 Win 键已恢复使用，开始菜单和 Win 快捷键可正常触发。',
    })
  }

  const onConfirmFactoryReset = async () => {
    if (!device) return
    clearApplyTimer()
    applySeqRef.current += 1
    setFactoryResetting(true)
    try {
      const result = await api.settings.factoryReset(device.id)
      if (result.success) {
        updateConfig(() => createDefaultConfig())
        await saveConfigDraft({ silent: true })
        setFeedback({ tone: 'ok', message: result.message || '已恢复出厂设置' })
        setNotice({
          title: '已恢复出厂设置',
          message:
            '键盘的全部设置、灯效、按键指派与宏已恢复为出厂状态。\n\n本机驱动配置也已重置为默认值。',
        })
      } else {
        setFeedback({ tone: 'error', message: result.message || '恢复出厂设置失败' })
      }
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: `恢复出厂设置失败：${error instanceof Error ? error.message : String(error)}`,
      })
    } finally {
      setFactoryResetting(false)
      setFactoryOpen(false)
    }
  }

  const onConfirmReset = async () => {
    setResetting(true)
    clearApplyTimer()
    updateSettings(
      (s) => ({
        ...s,
        sleep: { ...DEFAULT_SETTINGS.sleep },
        sixKeyRollover: DEFAULT_SETTINGS.sixKeyRollover,
        smartSpeed: DEFAULT_SETTINGS.smartSpeed,
        pollingRate: DEFAULT_SETTINGS.pollingRate,
        macMode: DEFAULT_SETTINGS.macMode,
      }),
      { persist: 'none' },
    )
    await runApply()
    if (!mountedRef.current) return
    setResetting(false)
    setResetOpen(false)
  }

  const skin = SKINS[settings.productColor] ?? SKINS[DEFAULT_SKIN_INDEX]
  const skinCheckColor = relativeLuminance(skin.color) < 0.19 ? '#ffffff' : '#111213'
  const statusTone = !device ? 'idle' : offline ? 'offline' : 'online'
  const sleepIndex = sleepIndexForUnits(settings.sleep.units)
  const sleepLabel = settings.sleep.enabled ? (SLEEP_OPTIONS[sleepIndex]?.label ?? '10 分钟') : '永不'
  const pollingLabel = ['1000 Hz', '500 Hz', '250 Hz', '125 Hz'][settings.pollingRate] ?? '1000 Hz'

  return (
    <div className="settings">
      <div className="settings__top">
        <div
          className={`settings__preview settings__preview--from-page${previewEntered ? ' is-entered' : ''}`}
        >
          <KeyboardBoard
            connection={device?.connection === 'wireless' ? 'wireless' : 'usb'}
            macMode={settings.macMode}
          />
        </div>
        <BatteryPanel />
      </div>

      <section className="settings__editor" aria-label="键盘设置">
        <aside className="settings-device" aria-label="设备信息">
          <div className="settings-device__identity-block">
            <span className="settings-device__thumb">
              <img src={skin.img} alt="" draggable={false} />
            </span>
            <span className="settings-device__eyebrow">设备信息</span>
            <span className="settings-device__sep" aria-hidden="true" />
            <strong className="settings-device__name">{device?.name ?? 'VGN S99'}</strong>
            <span
              className={`settings-device__pill is-${statusTone}`}
              data-device-status={statusTone}
            >
              {offline ? (
                '未连接'
              ) : (
                <>
                  <span className="settings-device__live-dot" aria-hidden="true" />
                  已连接
                </>
              )}
            </span>
          </div>

          <dl className="settings-device__list">
            <div>
              <dt>型号</dt>
              <dd>{modelLabel(device)}</dd>
            </div>
            <div>
              <dt>固件</dt>
              <dd>{device?.firmware || '未知'}</dd>
            </div>
            <div>
              <dt>软件</dt>
              <dd>{session.appInfo ? `v${session.appInfo.version}` : '—'}</dd>
            </div>
            <div>
              <dt>连接</dt>
              <dd>
                {device?.connection === 'wireless' && device.connected ? (
                  <Wifi size={13} strokeWidth={2} />
                ) : (
                  <Usb size={13} strokeWidth={2} />
                )}
                {connectionLabel(device)}
              </dd>
            </div>
          </dl>
        </aside>

        <div className="settings__grid">
          {/* Column 1: keyboard sleep + polling rate */}
          <div className="editor-col editor-col--settings-tap">
            <div className="editor-col__title">
              <h3>休眠与轮询</h3>
            </div>

            <div className="settings-tap-body">
              <div className="settings-switch-row settings-tap__switch">
                <Tooltip content="到达设定时间后键盘整体休眠，按任意键唤醒">
                  <span className="settings-switch-row__label">键盘休眠</span>
                </Tooltip>
                <Switch
                  checked={settings.sleep.enabled}
                  onChange={onSleepToggle}
                  disabled={!device}
                  ariaLabel="键盘休眠"
                />
              </div>

              <div className="settings-tap__slider settings-tap__slider--sleep">
                <Slider
                  label="休眠时间"
                  display={sleepLabel}
                  value={sleepIndex}
                  min={0}
                  max={SLEEP_MAX_INDEX}
                  step={1}
                  disabled={!settings.sleep.enabled}
                  onChange={onSleepIndex}
                  ariaLabel="键盘休眠时间"
                />
              </div>

              <div className="settings-tap__slider settings-tap__slider--polling">
                <Slider
                  label="轮询率"
                  display={pollingLabel}
                  // 滑块向右代表更高回报率：左 125Hz → 右 1000Hz；
                  // 写入固件时再换算回设备档位字节（0=1000 / 1=500 / 2=250 / 3=125）。
                  value={3 - settings.pollingRate}
                  min={0}
                  max={3}
                  step={1}
                  disabled={!device}
                  onChange={(sliderValue) => onPollingRate(3 - sliderValue)}
                  ariaLabel="轮询率"
                />
              </div>

              <div className="settings-divider" aria-hidden="true" />
            </div>
          </div>

          {/* Column 2: 5 behavior/performance switches in one balanced list */}
          <div className="editor-col editor-col--settings-behavior">
            <div className="editor-col__title">
              <h3>按键行为</h3>
            </div>

            <div className="settings-behavior-list">
              <div className="settings-switch-row">
                <Tooltip content="开启后为 6 键无冲模式；关闭后切换为全键无冲（NKRO）">
                  <span className="settings-switch-row__label">六键无冲</span>
                </Tooltip>
                <Switch
                  checked={settings.sixKeyRollover}
                  onChange={onSixKeyToggle}
                  disabled={!device}
                  ariaLabel="六键无冲"
                />
              </div>

              <div className="settings-switch-row">
                <Tooltip content="Smart Speed X 超低延迟扫描，降低按键响应延迟">
                  <span className="settings-switch-row__label">Smart Speed X</span>
                </Tooltip>
                <Switch
                  checked={settings.smartSpeed}
                  onChange={onSmartSpeedToggle}
                  disabled={!device}
                  ariaLabel="Smart Speed X"
                />
              </div>

              <div className="settings-switch-row">
                <div className="settings-switch-label">
                  <Tooltip content="切换键盘 MAC / Windows 模式，并同步预览键名（Option / Command）">
                    <span className="settings-switch-row__label">MAC 模式</span>
                  </Tooltip>
                </div>
                <Switch
                  checked={settings.macMode}
                  onChange={onMacToggle}
                  disabled={!device}
                  ariaLabel="MAC 模式"
                />
              </div>

              <div className="settings-switch-row">
                <Tooltip content="将 W/A/S/D 与方向键互换并写入键盘默认层；关闭时还原交换前的键位">
                  <span className="settings-switch-row__label">WASD 交换</span>
                </Tooltip>
                <Switch
                  checked={settings.wasdSwap}
                  onChange={(checked) => void onWasdToggle(checked)}
                  disabled={offline || wasdSwapping}
                  ariaLabel="WASD 交换"
                />
              </div>

              <div className="settings-switch-row">
                <Tooltip content="开启后拦截左右 Win 键，防止游戏误触；由 2InHub 驱动在运行期间生效">
                  <span className="settings-switch-row__label">Win 键锁定</span>
                </Tooltip>
                <Switch
                  checked={settings.winLock}
                  onChange={(checked) => void onWinLockToggle(checked)}
                  disabled={!device || winLocking}
                  ariaLabel="Win 键锁定"
                />
              </div>
            </div>
          </div>

          {/* Column 3: Appearance + reset */}
          <div className="editor-col editor-col--settings-appearance">
            <div className="editor-col__title">
              <h3>外观与重置</h3>
              <button
                type="button"
                className="mini-btn settings-reset-btn"
                data-action="settings-reset"
                disabled={resetting || !device}
                onClick={() => setResetOpen(true)}
              >
                <RotateCcw size={13} strokeWidth={2} />
                恢复默认
              </button>
            </div>

            <div className="settings-appearance-body">
              <div className="settings-appearance__heading">
                <Tooltip content="仅更改主页展示配色，不会改变键盘灯光">
                  <span className="settings-field__heading">外观配色</span>
                </Tooltip>
              </div>
              <div className="settings-skins" role="radiogroup" aria-label="外观配色">
                {SKINS.map((item, index) => {
                  const active = index === settings.productColor
                  return (
                    <button
                      key={item.name}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`settings-skin${active ? ' is-active' : ''}`}
                      data-skin-index={index}
                      onClick={() => onSelectSkin(index)}
                    >
                      <span
                        className="settings-skin__swatch"
                        style={{ background: item.color }}
                      >
                        {active && (
                          <Check
                            size={14}
                            strokeWidth={2.8}
                            style={{ color: skinCheckColor }}
                          />
                        )}
                      </span>
                      <span className="settings-skin__name">{item.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>

        <div
          className={`settings__status is-${feedback.tone}`}
          role="status"
          aria-live="polite"
          data-settings-status={feedback.tone}
        >
          {feedback.tone === 'saving' ? (
            <Loader2 size={13} className="spin" />
          ) : feedback.tone === 'ok' ? (
            <CheckCircle2 size={13} />
          ) : feedback.tone === 'error' ? (
            <AlertCircle size={13} />
          ) : (
            <span className="settings__status-dot" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
          <Tooltip content="恢复键盘全部参数到出厂状态（会清除灯效、按键指派、宏与键盘设置）">
            <button
              type="button"
              className="mini-btn settings-factory-btn"
              data-action="factory-reset"
              disabled={factoryResetting || resetting || !device}
              onClick={() => setFactoryOpen(true)}
            >
              <RotateCcw size={13} strokeWidth={2} />
              恢复出厂设置
            </button>
          </Tooltip>
        </div>
      </section>

      <ConfirmDialog
        open={resetOpen}
        title="恢复本机默认"
        message={
          '将把键盘休眠、轮询率、六键无冲、Smart Speed X 与 MAC 模式恢复为默认值，并写入键盘。\n\n外观配色、灯光、按键指派与键位交换不受影响。'
        }
        confirmLabel="恢复默认"
        busy={resetting}
        onConfirm={() => void onConfirmReset()}
        onCancel={() => {
          if (!resetting) setResetOpen(false)
        }}
      />

      <ConfirmDialog
        open={factoryOpen}
        title="恢复出厂设置"
        message={
          '将向键盘发送官方恢复出厂命令（cmd 13），清除键盘上的全部灯效、按键指派、宏与键盘设置，并等待键盘重新初始化。\n\n本机驱动配置也会重置为默认值，此操作不可撤销。'
        }
        confirmLabel="恢复出厂设置"
        busy={factoryResetting}
        onConfirm={() => void onConfirmFactoryReset()}
        onCancel={() => {
          if (!factoryResetting) setFactoryOpen(false)
        }}
      />

      <ConfirmDialog
        open={notice !== null}
        title={notice?.title ?? ''}
        message={notice?.message ?? ''}
        confirmLabel="知道了"
        showCancel={false}
        onConfirm={() => setNotice(null)}
        onCancel={() => setNotice(null)}
      />
    </div>
  )
}