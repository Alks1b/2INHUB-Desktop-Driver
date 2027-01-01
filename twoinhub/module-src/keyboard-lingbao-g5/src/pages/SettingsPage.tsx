import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  DEBOUNCE_LEVEL_MAX,
  DEBOUNCE_LEVEL_MIN,
  DEFAULT_SETTINGS,
  SLEEP_OPTIONS,
  TAP_MS_MAX,
  TAP_MS_MIN,
  normalizeSettingsConfig,
  type SettingsConfig,
} from '@shared/config'
import type { DeviceInfo } from '@shared/device'

import { KeyboardBoard } from '@/components/keyboard/KeyboardBoard'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import { Tooltip } from '@/components/ui/Tooltip'
import { catalogFor } from '@/data/catalog'
import { useSessionModelKey } from '@/data/model-hooks'
import { BatteryPanel } from './power'
import { formatClock, relativeLuminance } from '@/lib/color'
import {
  DEFAULT_SKIN_INDEX,
  applyKeyboardSettings,
  getSessionState,
  setWasdSwap,
  setWinKeyLock,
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

// Keep in sync with .settings__preview--from-page .kb transition (560ms).
const PREVIEW_ZOOM_END_MS = 620
const APPLY_DEBOUNCE_MS = 420
const SLEEP_MAX_INDEX = SLEEP_OPTIONS.length - 1
export interface SettingsPageProps {
  /** 保留可选回调以兼容旧调用；凌豹K75 无屏幕动画，设置页直接使用共用预览尺寸。 */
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
  if (!device) return '凌豹 G5'
  if (device.model) {
    const short = device.model.replace(/^lingbao-/i, '').toUpperCase()
    if (short === 'K87') return 'K87系列'
    if (short) return short
  }
  return device.name || '—'
}

export function SettingsPage({ onZoomInEnd }: SettingsPageProps = {}) {
  const session = useSession()
  const modelKey = useSessionModelKey()
  const SKINS = catalogFor(modelKey).skins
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
  const [wasdSwapping, setWasdSwapping] = useState(false)
  const [winLocking, setWinLocking] = useState(false)
  const [notice, setNotice] = useState<NoticeDialog | null>(null)
  const [previewEntered, setPreviewEntered] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const [revealEntered, setRevealEntered] = useState(() => typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const previewRef = useRef<HTMLDivElement | null>(null)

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

  // Enter zoom: settle from the shared workspace preview size into the smaller settings preview.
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

  // Reveal the bottom card and right-hand battery together once the keyboard settles.
  // Reveal the bottom card and right-hand battery together, only after the keyboard zoom settles.
  useEffect(() => {
    if (!previewEntered || zoomNotifiedRef.current) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setRevealEntered(true)
      zoomNotifiedRef.current = true
      zoomEndRef.current?.()
      return
    }
    const timer = window.setTimeout(() => {
      if (zoomNotifiedRef.current) return
      setRevealEntered(true)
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

  const onTapToggle = (checked: boolean) =>
    commitDeviceSetting((s) => ({ ...s, tap: { ...s.tap, enabled: checked } }), 'immediate')

  const onTapMs = (ms: number) =>
    commitDeviceSetting((s) => ({ ...s, tap: { ...s.tap, ms } }), 'debounced')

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

  const onDebounceToggle = (checked: boolean) =>
    commitDeviceSetting(
      (s) => ({ ...s, debounce: { ...s.debounce, enabled: checked } }),
      'immediate',
    )

  const onDebounceLevel = (level: number) =>
    commitDeviceSetting(
      (s) => ({ ...s, debounce: { ...s.debounce, level } }),
      'debounced',
    )

  const onSelectSkin = (index: number) => {
    if (index === settings.productColor) return
    updateSettings((s) => ({ ...s, productColor: index }), { persist: 'now' })
  }

  // MAC 模式只切换预览显示，不写键盘。
  const onMacToggle = (checked: boolean) => {
    updateSettings((s) => ({ ...s, macMode: checked }), { persist: 'now' })
    setFeedback({
      tone: 'idle',
      message: checked ? 'MAC 模式预览已开启（仅本机显示）' : 'MAC 模式预览已关闭（仅本机显示）',
    })
    setNotice({
      title: checked ? 'MAC 模式预览已开启' : 'MAC 模式预览已关闭',
      message: checked
        ? '键盘预览中的 Win / Alt 键名已切换为 Mac 布局的 Option / Command。\n\n此开关只改变预览显示，不会改变键盘的实际按键行为。'
        : '键盘预览已恢复为 Windows 键名（Win / Alt）。\n\n此开关只改变预览显示，不会改变键盘的实际按键行为。',
    })
  }

  const onWasdToggle = async (checked: boolean) => {
    if (wasdSwapping) return
    clearApplyTimer()
    applySeqRef.current += 1
    setWasdSwapping(true)
    setFeedback({
      tone: 'saving',
      message: checked ? '正在写入 WASD 交换…' : '正在还原 WASD 键位…',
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
        ? '已锁定键盘的左右 Win 键，游戏时不会再误触开始菜单或 Win 快捷键。\n\n此锁定由 2InHub 驱动在运行期间生效；退出驱动后将自动解除。'
        : '键盘的左右 Win 键已恢复使用，开始菜单和 Win 快捷键可正常触发。',
    })
  }

  const onConfirmReset = async () => {
    setResetting(true)
    clearApplyTimer()
    updateSettings(
      (s) => ({
        ...s,
        tap: { ...DEFAULT_SETTINGS.tap },
        sleep: { ...DEFAULT_SETTINGS.sleep },
        debounce: { ...DEFAULT_SETTINGS.debounce },
      }),
      { persist: 'none' },
    )
    await runApply()
    if (!mountedRef.current) return
    setResetting(false)
    setResetOpen(false)
  }

  const skin = SKINS[settings.productColor] ?? SKINS[Math.min(DEFAULT_SKIN_INDEX, Math.max(0, SKINS.length - 1))] ?? SKINS[0]
  const deviceName = skin?.deviceName?.trim() || device?.name || catalogFor(modelKey).displayName
  const skinGroups = new Map<string, { item: (typeof SKINS)[number]; index: number }[]>()
  SKINS.forEach((item, index) => {
    const key = item.deviceName?.trim() ?? ''
    const list = skinGroups.get(key)
    if (list) list.push({ item, index })
    else skinGroups.set(key, [{ item, index }])
  })
  const skinCheckColor = relativeLuminance(skin.color) < 0.19 ? '#ffffff' : '#111213'
  const statusTone = !device ? 'idle' : offline ? 'offline' : 'online'
  const sleepIndex = sleepIndexForUnits(settings.sleep.units)
  const sleepLabel = SLEEP_OPTIONS[sleepIndex]?.label ?? '10 分钟'

  return (
    <div className={`settings${revealEntered ? ' is-revealed' : ''}`} data-enter-from="page">
      <div className="settings__top">
        <div
          ref={previewRef}
          className={`settings__preview settings__preview--from-page${previewEntered ? ' is-entered' : ''}`}
        >
          <KeyboardBoard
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
            <strong className="settings-device__name">{deviceName}</strong>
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
          {/* Column 1: Tap + keyboard sleep */}
          <div className="editor-col editor-col--settings-tap">
            <div className="editor-col__title">
              <h3>触发与休眠</h3>
            </div>

            <div className="settings-field">
              <div className="settings-switch-row">
                <Tooltip content="开启 Tap 层改键：短按输出 Tap 层键位，长按输出默认层键位">
                  <span className="settings-switch-row__label">Tap</span>
                </Tooltip>
                <Switch
                  checked={settings.tap.enabled}
                  onChange={onTapToggle}
                  disabled={!device}
                  ariaLabel="Tap"
                />
              </div>
              <Tooltip content="决定长按出键的速度，数值越低越快；数值越高越不容易误触">
                <div>
                  <Slider
                    label="Tap 灵敏度"
                    display={`${settings.tap.ms} ms`}
                    value={settings.tap.ms}
                    min={TAP_MS_MIN}
                    max={TAP_MS_MAX}
                    step={1}
                    disabled={!settings.tap.enabled}
                    onChange={onTapMs}
                    ariaLabel="Tap 灵敏度"
                  />
                </div>
              </Tooltip>
            </div>

            <div className="settings-divider" />

            <div className="settings-field">
              <div className="settings-switch-row">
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
          </div>

          {/* Column 2: Debounce */}
          <div className="editor-col editor-col--settings-debounce">
            <div className="editor-col__title">
              <h3>按键去抖</h3>
            </div>

            <div className="settings-field">
              <div className="settings-switch-row">
                <Tooltip content="消除机械触点在闭合/断开瞬间的抖动，确保一次按键只被识别为一次；档位越高过滤越严格">
                  <span className="settings-switch-row__label">按键去抖</span>
                </Tooltip>
                <Switch
                  checked={settings.debounce.enabled}
                  onChange={onDebounceToggle}
                  disabled={!device}
                  ariaLabel="按键去抖"
                />
              </div>
              <Slider
                label="去抖档位"
                display={`${settings.debounce.level} 档`}
                value={settings.debounce.level}
                min={DEBOUNCE_LEVEL_MIN}
                max={DEBOUNCE_LEVEL_MAX}
                step={1}
                disabled={!settings.debounce.enabled}
                onChange={onDebounceLevel}
                ariaLabel="按键去抖档位"
              />
            </div>

            <div className="settings-divider" />

            <div className="settings-field">
              <Tooltip content="按键去抖与 Tap 共用键盘板载参数，修改后自动写入键盘">
                <span className="settings-field__heading">板载参数</span>
              </Tooltip>
              <div className="settings-clock-meta">
                <span>Tap、休眠与去抖会保存在键盘板载配置中</span>
              </div>
            </div>
          </div>

          {/* Column 3: Behavior toggles */}
          <div className="editor-col editor-col--settings-behavior">
            <div className="editor-col__title">
              <h3>按键行为</h3>
            </div>

            <div className="settings-behavior-list">
              <div className="settings-switch-row">
                <div className="settings-switch-label">
                  <Tooltip content="仅切换预览键名（Option / Command），不会改变实际按键行为">
                    <span className="settings-switch-row__label">MAC 模式</span>
                  </Tooltip>
                  <span className="settings-mini-tag">仅预览</span>
                </div>
                <Switch
                  checked={settings.macMode}
                  onChange={onMacToggle}
                  disabled={!config}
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

          {/* Column 4: Appearance + reset */}
          <div className="editor-col editor-col--settings-appearance">
            <div className="editor-col__title">
              <h3>外观与重置</h3>
            </div>

            <div className="settings-field">
              <Tooltip content="仅更改主页展示配色，不会改变键盘灯光">
                <span className="settings-field__heading">外观配色</span>
              </Tooltip>
              <div className="settings-skins" role="radiogroup" aria-label="外观配色">
                {[...skinGroups.entries()].map(([groupName, entries]) => (
                  <Fragment key={groupName || 'default'}>
                    {skinGroups.size > 1 && groupName ? (
                      <div className="settings-skin-group" aria-hidden="true">
                        <span className="settings-skin-group__label">
                          {groupName.replace(/^凌豹/, '')}
                        </span>
                        <span className="settings-skin-group__line" />
                      </div>
                    ) : null}
                    {entries.map(({ item, index }) => {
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
                                size={13}
                                strokeWidth={2.8}
                                style={{ color: skinCheckColor }}
                              />
                            )}
                          </span>
                          <span className="settings-skin__name">{item.name}</span>
                        </button>
                      )
                    })}
                  </Fragment>
                ))}
              </div>
            </div>

            <div className="settings-divider" />

            <div className="settings-field">
              <div className="settings-switch-row">
                <span className="settings-switch-row__label">恢复本机默认</span>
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
        </div>
      </section>

      <ConfirmDialog
        open={resetOpen}
        title="恢复本机默认"
        message={
          '将把 Tap、键盘休眠与按键去抖恢复为默认值，并写入键盘。\n\n外观配色、灯光、按键指派和宏不受影响。'
        }
        confirmLabel="恢复默认"
        busy={resetting}
        onConfirm={() => void onConfirmReset()}
        onCancel={() => {
          if (!resetting) setResetOpen(false)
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