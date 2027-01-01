import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  BatteryWarning,
  Check,
  Clock,
  Eraser,
  Info,
  Palette,
  RefreshCw,
  Undo2,
  Usb,
  Wifi,
} from 'lucide-react'

import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Tooltip } from '@/components/ui/Tooltip'
import { profileDisplayNo, type MouseLinkStatus, type MouseParams } from '@shared/config'
import { refreshBattery } from '../store/sessionStore'
import { api } from '../shared/bridge'
import { MOUSE_APPEARANCES } from '../data/appearance'
import { BatteryCard } from '../components/BatteryCard'
import { MousePair } from '../components/MousePair'
import { LowBatterySettingsCard, SleepSettingsPanel } from './SleepSettings'

function formatHexCode(code: number | null | undefined): string {
  if (typeof code !== 'number' || !Number.isFinite(code)) return '—'
  return `0x${code.toString(16).toUpperCase().padStart(2, '0')}`
}

/** 取与背景色对比度更高的勾选图标颜色（与键盘外观配色一致）。 */
function skinCheckColor(hex: string): string {
  const raw = hex.replace('#', '')
  if (raw.length !== 6) return '#ffffff'
  const r = parseInt(raw.slice(0, 2), 16)
  const g = parseInt(raw.slice(2, 4), 16)
  const b = parseInt(raw.slice(4, 6), 16)
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  return luminance > 0.62 ? '#1b1c1d' : '#ffffff'
}

export function DeviceInfoPage({
  deviceName,
  config,
  link,
  deviceMeta,
  skinIndex,
  onSelectSkin,
  onRefresh,
  onResetButtonsDevice,
  onResetCurrentProfile,
  zoomIn = false,
  onZoomInEnd,
  busy = false,
}: {
  deviceName: string
  config: MouseParams
  link: MouseLinkStatus | null
  deviceMeta: { model?: string; vendorId?: number; productId?: number } | null
  skinIndex: number
  onSelectSkin: (index: number) => void
  onRefresh: () => void
  onResetButtonsDevice: () => Promise<void>
  onResetCurrentProfile: () => Promise<void>
  /** 从其他配置页进入：预览先从共用尺寸缩到设置尺寸，结束后由 workspace 显示设置卡片。 */
  zoomIn?: boolean
  onZoomInEnd?: () => void
  /** True while a device write + read-back is in flight: discrete controls grey out. */
  busy?: boolean
}) {
  const [confirmResetOpen, setConfirmResetOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [confirmResetCurrentOpen, setConfirmResetCurrentOpen] = useState(false)
  const [resettingCurrent, setResettingCurrent] = useState(false)
  const [refreshingBattery, setRefreshingBattery] = useState(false)
  const [appVersion, setAppVersion] = useState<string | null>(null)
  const [zoomEntered, setZoomEntered] = useState(() => {
    if (typeof window === 'undefined' || !zoomIn) return true
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const sectionRef = useRef<HTMLDivElement | null>(null)
  const previewBandRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<HTMLElement | null>(null)
  const zoomEndRef = useRef(onZoomInEnd)
  zoomEndRef.current = onZoomInEnd
  const zoomNotifiedRef = useRef(false)

  // 计算从设置页预览缩放到共用双视图所需的位移/缩放（对应键盘 SettingsPage 的 924→760 预览缩放）。
  // 顶/底鼠标分开计算：共用页间距 144px、设置页间距 16px，单靠整体 scale 无法与共用页几何对齐。
  useLayoutEffect(() => {
    const update = () => {
      const root = sectionRef.current
      const band = previewBandRef.current
      const editor = editorRef.current
      if (!root || !band || !editor) return
      const pair = band.querySelector<HTMLElement>('.mouse-pair')
      const top = band.querySelector<HTMLElement>('.mouse-pair__top')
      const bottom = band.querySelector<HTMLElement>('.mouse-pair__bottom')
      if (!pair || !top || !bottom) return
      const mouseRoot = root.closest<HTMLElement>('.mouse-root') ?? root
      const sharedH = parseFloat(getComputedStyle(mouseRoot).getPropertyValue('--mouse-h')) || 320
      const topW = top.offsetWidth
      const bottomW = bottom.offsetWidth
      const devH = top.offsetHeight
      if (!topW || !bottomW || !devH) return
      const bandRect = band.getBoundingClientRect()
      const bandCx = bandRect.left + bandRect.width / 2
      const pairW = pair.offsetWidth
      const restTopCx = bandCx - pairW / 2 + top.offsetLeft + topW / 2
      const restBottomCx = bandCx - pairW / 2 + bottom.offsetLeft + bottomW / 2
      const restCy = bandRect.top + bandRect.height / 2
      const sharedTopW = (sharedH * 284) / 514
      const sharedBottomW = (sharedH * 322) / 606
      const sharedGap = 144
      const sharedTotalW = sharedTopW + sharedGap + sharedBottomW
      const sharedTopCx = bandCx - sharedTotalW / 2 + sharedTopW / 2
      const sharedBottomCx = bandCx - sharedTotalW / 2 + sharedTopW + sharedGap + sharedBottomW / 2
      // 与共用页布局一致：共用页编辑卡 272px + 模式栏/留白合计 46px，比设置页少占的高度都让给预览带。
      const sharedBandH = bandRect.height + editor.offsetHeight - 318
      const cyOffset = window.matchMedia('(max-height: 740px)').matches ? 10 : 0
      const sharedCy = bandRect.top + sharedBandH / 2 + cyOffset
      root.style.setProperty('--mouse-zoom-scale', (sharedH / devH).toFixed(4))
      root.style.setProperty('--mouse-zoom-top-dx', `${(sharedTopCx - restTopCx).toFixed(2)}px`)
      root.style.setProperty('--mouse-zoom-bottom-dx', `${(sharedBottomCx - restBottomCx).toFixed(2)}px`)
      root.style.setProperty('--mouse-zoom-dy', `${(sharedCy - restCy).toFixed(2)}px`)
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  // 进入设置页：下一帧撤掉起始大尺寸状态，触发 560ms 缓动缩放回设置页尺寸。
  useEffect(() => {
    if (!zoomIn || zoomEntered) return
    let raf2 = 0
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setZoomEntered(true))
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
    }
  }, [zoomIn, zoomEntered])

  // 缩放结束后再通知 workspace 显示设置卡片（与键盘设置页 620ms 时序一致）。
  useEffect(() => {
    if (!zoomIn || !zoomEntered) return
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
    }, 620)
    return () => window.clearTimeout(timer)
  }, [zoomIn, zoomEntered])

  useEffect(() => {
    let cancelled = false
    void api.app
      .info()
      .then((info) => {
        if (!cancelled) setAppVersion(info.version)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const battery = link?.batteryPercent ?? null
  const connectionLabel = link?.connection === 'usb' ? 'USB 有线' : link?.connection === 'wireless' ? '2.4G 无线' : '离线'
  const activeStage = config.stages.find((s) => s.id === config.activeStageId) ?? config.stages[0]
  const appearance = MOUSE_APPEARANCES.find((item) => item.index === skinIndex) ?? MOUSE_APPEARANCES[0]
  const modelLabel = deviceName || deviceMeta?.model || '小米鼠标 X1'
  const detailText = [
    `VID / PID 0x${(deviceMeta?.vendorId ?? 0x2717).toString(16).toUpperCase().padStart(4, '0')}:0x${(deviceMeta?.productId ?? link?.productId ?? 0).toString(16).toUpperCase().padStart(4, '0')}`,
    `通信延迟 ${typeof link?.latencyMs === 'number' ? `${link.latencyMs} ms` : '—'}`,
    `传感器代码 ${formatHexCode(config.sensorCode ?? link?.sensorCode)}`,
  ].join(' · ')

  return (
    <div
      ref={sectionRef}
      className={`mouse-section mouse-section--device${zoomEntered ? ' is-zoom-entered' : ''}`}
    >
      {/* 产品图槽位：后续替换为真实产品渲染图时保持相同比例与外框（见 components/MouseVisual.tsx）。 */}
      <div className="mouse-preview-band" ref={previewBandRef}>
        <div className="mouse-stage-view" data-product-slot="settings-preview">
          <MousePair
            led={{
              ...config.lighting,
              color: activeStage?.color ?? config.lighting.color,
            }}
          />
          <BatteryCard
            battery={battery}
            charging={Boolean(link?.charging)}
            connection={link?.connection ?? 'offline'}
            connected={Boolean(link?.connected)}
            linkWarning={link?.linkWarning}
            refreshing={refreshingBattery}
            onRefresh={() => {
              setRefreshingBattery(true)
              void refreshBattery().finally(() => setRefreshingBattery(false))
            }}
          />
        </div>
      </div>

      <section ref={editorRef} className="mouse-editor lighting__editor mouse-editor--device" aria-label="鼠标设置">
        <aside className="mouse-device-strip" aria-label="设备信息">
          <div className="mouse-device-strip__identity">
            <span className="mouse-device-strip__thumb">
              <img src={appearance.img} alt="" draggable={false} />
            </span>
            <span className="mouse-device-strip__eyebrow">设备信息</span>
            <span className="mouse-device-strip__sep" aria-hidden="true" />
            <strong className="mouse-device-strip__name">{modelLabel}</strong>
            <span
              className={`mouse-device-strip__pill is-${link?.connected ? 'online' : 'offline'}`}
              data-device-status={link?.connected ? 'online' : 'offline'}
            >
              {link?.connected ? (
                <>
                  <span className="mouse-device-strip__live-dot" aria-hidden="true" />
                  已连接
                </>
              ) : (
                '未连接'
              )}
            </span>
          </div>
          <dl className="mouse-device-strip__list">
            <div>
              <dt>型号</dt>
              <dd>{modelLabel}</dd>
            </div>
            <div>
              <dt>固件</dt>
              <dd>{link?.firmware || '未知'}</dd>
            </div>
            <div>
              <dt>软件</dt>
              <dd>{appVersion ? `v${appVersion}` : '—'}</dd>
            </div>
            <Tooltip content={detailText}>
              <div>
                <dt>连接</dt>
                <dd>
                  {link?.connection === 'wireless' && link.connected ? (
                    <Wifi size={13} strokeWidth={2} />
                  ) : (
                    <Usb size={13} strokeWidth={2} />
                  )}
                  {connectionLabel}
                </dd>
              </div>
            </Tooltip>
          </dl>
        </aside>

        <div className="mouse-editor__grid">
          <div className="mouse-col">
            <div className="mouse-col__title">
              <h3>无线休眠时间</h3>
              <Clock size={14} className="mouse-muted-icon" aria-hidden="true" />
            </div>
            <SleepSettingsPanel config={config} busy={busy} />
          </div>

          <div className="mouse-col">
            <div className="mouse-col__title">
              <h3>低电量显示</h3>
              <BatteryWarning size={15} className="mouse-muted-icon" aria-hidden="true" />
            </div>
            <LowBatterySettingsCard config={config} batteryPercent={battery} busy={busy} />
          </div>

          <div className="mouse-col mouse-device-appearance-col">
            <div className="mouse-col__title">
              <h3>外观与重置</h3>
              <Palette size={15} className="mouse-muted-icon" aria-hidden="true" />
            </div>

            <div className="mouse-skin-field">
              <Tooltip content="仅更改主页展示外观，不会改变鼠标灯光与当前配置">
                <span className="mouse-skin-field__heading">外观配色</span>
              </Tooltip>
              <div className="mouse-skin-grid" role="radiogroup" aria-label="外观配色">
                {MOUSE_APPEARANCES.map((item) => {
                  const active = item.index === skinIndex
                  return (
                    <button
                      key={item.name}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`mouse-skin${active ? ' is-active' : ''}`}
                      data-skin-index={item.index}
                      onClick={() => onSelectSkin(item.index)}
                    >
                      <span className="mouse-skin__swatch" style={{ background: item.color }}>
                        {active && (
                          <Check size={13} strokeWidth={2.8} style={{ color: skinCheckColor(item.color) }} />
                        )}
                      </span>
                      <span className="mouse-skin__name">{item.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="mouse-divider" />

            <div className="mouse-device-maint">
              <div className="mouse-field-title">
                <span>设备维护</span>
                <Info size={13} className="mouse-muted-icon" aria-hidden="true" />
              </div>
              <div className="mouse-maint-actions">
                <button type="button" className="mouse-btn" onClick={onRefresh}>
                  <RefreshCw size={13} />
                  重新读取设备
                </button>
                <Tooltip content={`只把当前「板载配置 ${profileDisplayNo(config.profileId, config.profileIds)}」重置为出厂默认：档位名称保留，其他板载档不删不改`}>
                  <button type="button" className="mouse-btn mouse-btn--danger-soft" onClick={() => setConfirmResetCurrentOpen(true)}>
                    <Undo2 size={13} />
                    重置当前档位
                  </button>
                </Tooltip>
                <Tooltip content="删除除板载 1 以外的全部板载档，切回板载 1 并恢复出厂默认（会同时删除本机绑定的配置卡，不可撤销）">
                  <button type="button" className="mouse-btn mouse-btn--danger-soft" onClick={() => setConfirmResetOpen(true)}>
                    <Eraser size={13} />
                    恢复出厂设置
                  </button>
                </Tooltip>
              </div>
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={confirmResetOpen}
        title="恢复出厂设置"
        message={`确定要恢复出厂设置吗？会先删除鼠标上除「板载配置 1」以外的全部板载档（被删档位的按键、DPI、回报率、灯色等数据会被清除，本机「我的配置」里绑定这些档位的配置卡也会一并删除），然后切回「板载配置 1」并把它恢复为出厂默认（板载 1 的档位名称保留），同时清除本机未保存的按键草稿。此操作不可撤销。`}
        confirmLabel="删除其他档并重置"
        danger
        busy={resetting}
        onConfirm={() => {
          setResetting(true)
          void onResetButtonsDevice().finally(() => {
            setResetting(false)
            setConfirmResetOpen(false)
          })
        }}
        onCancel={() => setConfirmResetOpen(false)}
      />

      <ConfirmDialog
        open={confirmResetCurrentOpen}
        title="重置当前档位"
        message={`确定要重置「板载配置 ${profileDisplayNo(config.profileId, config.profileIds)}」吗？该档的按键、DPI、回报率、灯色会恢复为出厂默认，档位名称保留；其他板载档不删不改；本机「我的配置」里保存的配置卡不会自动更新（需要时点卡片上的「覆盖」），同时清除本机未保存的按键草稿。`}
        confirmLabel="重置当前档位"
        danger
        busy={resettingCurrent}
        onConfirm={() => {
          setResettingCurrent(true)
          void onResetCurrentProfile().finally(() => {
            setResettingCurrent(false)
            setConfirmResetCurrentOpen(false)
          })
        }}
        onCancel={() => setConfirmResetCurrentOpen(false)}
      />
    </div>
  )
}
