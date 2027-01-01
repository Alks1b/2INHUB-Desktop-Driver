import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock3,
  Loader2,
  Monitor,
  RotateCcw,
  Usb,
  Wifi,
} from 'lucide-react'

import {
  DEFAULT_SETTINGS,
  RESPONSE_LEVEL_MAX,
  RESPONSE_LEVEL_MIN,
  SLEEP_OPTIONS,
  normalizeSettingsConfig,
  type SettingsConfig,
} from '@shared/config'
import type { DeviceInfo } from '@shared/device'

import { KeyboardBoard } from '@/components/keyboard/KeyboardBoard'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import { Tooltip } from '@/components/ui/Tooltip'
import { RESPONSE_LEVELS, SKINS } from '@/data/catalog'
import { formatClock, relativeLuminance } from '@/lib/color'
import {
  DEFAULT_SKIN_INDEX,
  applyKeyboardSettings,
  getSessionState,
  setWasdSwap,
  setWinKeyLock,
  syncKeyboardClock,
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
// Keep in sync with .settings__preview--from-page / --from-screen transition durations in settings.css.
const PREVIEW_ZOOM_END_MS = { page: 620, screen: 660 } as const

export interface SettingsPageProps {
  /** 进入来源：screen = 从屏幕动画聚焦视角直接切入；page = 从其他配置页切入。 */
  enterFrom?: 'screen' | 'page'
  /** 预览缩放动画结束后通知 workspace 显示底部设置卡片（与屏幕动画页同一套时序）。 */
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
  if (!device) return '凌豹K108Pro'
  const model = device.model ?? ''
  if (/k108\s*pro/i.test(model) || /k108pro/i.test(device.name)) return '凌豹K108Pro'
  return model || '—'
}

function formatSyncedAt(value: string | null): string {
  if (!value) return '尚未同步'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '尚未同步'
  return formatClock(date)
}

export function SettingsPage({ enterFrom = 'page', onZoomInEnd }: SettingsPageProps = {}) {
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
  const [clockSyncing, setClockSyncing] = useState(false)
  const [clockError, setClockError] = useState('')
  const [wasdSwapping, setWasdSwapping] = useState(false)
  const [winLocking, setWinLocking] = useState(false)
  const [notice, setNotice] = useState<NoticeDialog | null>(null)
  const [previewEntered, setPreviewEntered] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const previewRef = useRef<HTMLDivElement | null>(null)
  const [screenMaskDone, setScreenMaskDone] = useState(
    () =>
      enterFrom !== 'screen' ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches),
  )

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

  // 从屏幕动画切入时，用与屏幕聚焦视角完全等价的初始 transform 起步（单段连续缩放），
  // 而不是先缩回 924px 再二次缩到 760px。这里按实际可用宽度计算缩放比以适配窗口尺寸。
  useLayoutEffect(() => {
    const update = () => {
      const preview = previewRef.current
      const kb = preview?.querySelector<HTMLElement>('.kb')
      if (!preview || !kb) return
      const layoutWidth = kb.offsetWidth
      if (!layoutWidth) return
      const heightLimitShared = (window.innerHeight - 524) * 3.2494
      const sharedWidth = Math.max(1, Math.min(924, preview.clientWidth, heightLimitShared))
      const scale = (5 * sharedWidth) / layoutWidth
      preview.style.setProperty('--settings-screen-scale', scale.toFixed(4))
      preview.style.setProperty('--settings-screen-tx', `${(-36.37 * scale).toFixed(2)}%`)
      preview.style.setProperty(
        '--settings-screen-ty',
        `calc(${(34.595 * scale).toFixed(2)}% + 9px)`,
      )
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [enterFrom])

  // Enter zoom: start from the source-matched preview state, then settle into the
  // smaller settings preview. The easing/duration is chosen by enterFrom (see settings.css).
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

  // Reveal the bottom card only after the preview zoom settles (mirrors ScreenPage timing).
  useEffect(() => {
    if (!previewEntered) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setScreenMaskDone(true)
      if (!zoomNotifiedRef.current) {
        zoomNotifiedRef.current = true
        zoomEndRef.current?.()
      }
      return
    }
    const timer = window.setTimeout(() => {
      setScreenMaskDone(true)
      if (zoomNotifiedRef.current) return
      zoomNotifiedRef.current = true
      zoomEndRef.current?.()
    }, PREVIEW_ZOOM_END_MS[enterFrom])
    return () => window.clearTimeout(timer)
  }, [previewEntered, enterFrom])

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

  const onResponseLevel = (level: number) =>
    commitDeviceSetting(
      (s) => ({
        ...s,
        response: Math.max(RESPONSE_LEVEL_MIN, Math.min(RESPONSE_LEVEL_MAX, Math.round(level))),
      }),
      'debounced',
    )

  const onWinDisableToggle = (checked: boolean) =>
    commitDeviceSetting((s) => ({ ...s, winDisable: checked }), 'immediate')

  const onAltF4DisableToggle = (checked: boolean) =>
    commitDeviceSetting((s) => ({ ...s, altF4Disable: checked }), 'immediate')

  const onAltTabDisableToggle = (checked: boolean) =>
    commitDeviceSetting((s) => ({ ...s, altTabDisable: checked }), 'immediate')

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

  // MAC 模式只切换预览显示，不写键盘；实际 MAC 模式必须在键盘小屏幕上切换。
  const onMacToggle = (checked: boolean) => {
    updateSettings((s) => ({ ...s, macMode: checked }), { persist: 'now' })
    setFeedback({
      tone: 'idle',
      message: checked ? 'MAC 模式预览已开启（仅本机显示）' : 'MAC 模式预览已关闭（仅本机显示）',
    })
    setNotice({
      title: checked ? 'MAC 模式预览已开启' : 'MAC 模式预览已关闭',
      message: checked
        ? '键盘预览中的 Win / Alt 键名已切换为 Mac 布局的 Option / Command。\n\n此开关只改变预览显示，不会改变键盘的实际按键行为。实际的 MAC 模式请在键盘小屏幕上切换。'
        : '键盘预览已恢复为 Windows 键名（Win / Alt）。\n\n此开关只改变预览显示，不会改变键盘的实际按键行为。实际的 MAC 模式请在键盘小屏幕上切换。',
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
        sleep: { ...DEFAULT_SETTINGS.sleep },
        response: DEFAULT_SETTINGS.response,
        winDisable: DEFAULT_SETTINGS.winDisable,
        altF4Disable: DEFAULT_SETTINGS.altF4Disable,
        altTabDisable: DEFAULT_SETTINGS.altTabDisable,
      }),
      { persist: 'none' },
    )
    await runApply()
    if (!mountedRef.current) return
    setResetting(false)
    setResetOpen(false)
  }

  const onSyncClock = async () => {
    if (clockSyncing) return
    setClockSyncing(true)
    setClockError('')
    const result = await syncKeyboardClock()
    if (!mountedRef.current) return
    setClockSyncing(false)
    if (!result.success) {
      setClockError(result.message || '同步时间失败')
    }
  }

  const skin = SKINS[settings.productColor] ?? SKINS[DEFAULT_SKIN_INDEX]
  const skinCheckColor = relativeLuminance(skin.color) < 0.19 ? '#ffffff' : '#111213'
  const statusTone = !device ? 'idle' : offline ? 'offline' : 'online'
  const sleepIndex = sleepIndexForUnits(settings.sleep.units)
  const sleepLabel = SLEEP_OPTIONS[sleepIndex]?.label ?? '5 分钟'

  return (
    <div className="settings" data-enter-from={enterFrom}>
      <div
        className={`settings__top${
          enterFrom === 'screen' && !screenMaskDone
            ? ` settings__top--screen-mask${previewEntered ? ' is-zooming' : ''}`
            : ''
        }`}
      >
        <div
          ref={previewRef}
          className={`settings__preview settings__preview--from-${enterFrom}${previewEntered ? ' is-entered' : ''}`}
        >
          <KeyboardBoard
            connection={device?.connection === 'wireless' ? 'wireless' : 'usb'}
            macMode={settings.macMode}
          />
        </div>
      </div>

      <section className="settings__editor" aria-label="键盘设置">
        <aside className="settings-device" aria-label="设备信息">
          <div className="settings-device__identity-block">
            <span className="settings-device__thumb">
              <img src={skin.img} alt="" draggable={false} />
            </span>
            <span className="settings-device__eyebrow">设备信息</span>
            <span className="settings-device__sep" aria-hidden="true" />
            <strong className="settings-device__name">{device?.name ?? '凌豹K108Pro'}</strong>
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
          {/* Column 1: response time + keyboard sleep */}
          <div className="editor-col editor-col--settings-tap">
            <div className="editor-col__title">
              <h3>触发与休眠</h3>
            </div>

            <div className="settings-field">
              <Tooltip content="按键响应时间：档位越低触发越快，档位越高越不容易误触">
                <div>
                  <Slider
                    label="按键响应时间"
                    display={RESPONSE_LEVELS.find((item) => item.level === settings.response)?.label ?? `${settings.response} 档`}
                    value={settings.response}
                    min={RESPONSE_LEVEL_MIN}
                    max={RESPONSE_LEVEL_MAX}
                    step={1}
                    disabled={!device}
                    onChange={onResponseLevel}
                    ariaLabel="按键响应时间"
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

          {/* Column 2: system key disables + screen time */}
          <div className="editor-col editor-col--settings-debounce">
            <div className="editor-col__title">
              <h3>按键与屏幕</h3>
            </div>

            <div className="settings-field">
              <div className="settings-behavior-list">
                <div className="settings-switch-row">
                  <Tooltip content="禁用键盘左右 Win 键，防止游戏时误触开始菜单">
                    <span className="settings-switch-row__label">禁用 Win 键</span>
                  </Tooltip>
                  <Switch
                    checked={settings.winDisable}
                    onChange={onWinDisableToggle}
                    disabled={!device}
                    ariaLabel="禁用 Win 键"
                  />
                </div>
                <div className="settings-switch-row">
                  <Tooltip content="禁用 Alt+F4 组合键，游戏时不会误关闭程序">
                    <span className="settings-switch-row__label">禁用 Alt+F4</span>
                  </Tooltip>
                  <Switch
                    checked={settings.altF4Disable}
                    onChange={onAltF4DisableToggle}
                    disabled={!device}
                    ariaLabel="禁用 Alt+F4"
                  />
                </div>
                <div className="settings-switch-row">
                  <Tooltip content="禁用 Alt+Tab 组合键，游戏时不会误切换窗口">
                    <span className="settings-switch-row__label">禁用 Alt+Tab</span>
                  </Tooltip>
                  <Switch
                    checked={settings.altTabDisable}
                    onChange={onAltTabDisableToggle}
                    disabled={!device}
                    ariaLabel="禁用 Alt+Tab"
                  />
                </div>
              </div>
            </div>

            <div className="settings-divider" />

            <div className="settings-field">
              <div className="settings-inline-row">
                <Tooltip content="连接键盘后自动同步，也可手动校准">
                  <div className="settings-section-head">
                    <Monitor size={14} strokeWidth={2} />
                    <span className="settings-field__heading">屏幕时间</span>
                  </div>
                </Tooltip>
                <button
                  type="button"
                  className="mini-btn settings-clock-btn"
                  data-action="settings-sync-clock"
                  disabled={offline || clockSyncing}
                  onClick={() => void onSyncClock()}
                >
                  {clockSyncing ? (
                    <Loader2 size={13} className="spin" />
                  ) : (
                    <Clock3 size={13} strokeWidth={2} />
                  )}
                  {clockSyncing ? '正在同步…' : '同步当前时间到键盘'}
                </button>
              </div>
              <div className="settings-clock-meta">
                <span data-clock-last>上次同步：{formatSyncedAt(settings.screenTimeSyncedAt)}</span>
                {clockError && (
                  <span
                    className="settings-clock-feedback is-error"
                    data-clock-feedback
                    title={clockError}
                  >
                    {clockError}
                  </span>
                )}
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
                  <Tooltip content="仅切换预览键名（Option / Command），不会改变实际按键行为；实际 MAC 模式请在键盘小屏幕切换">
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
          '将把按键响应时间、键盘休眠与禁用按键恢复为默认值，并写入键盘。\n\n外观配色、灯光、按键指派和屏幕动画不受影响。'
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