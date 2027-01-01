import type { CSSProperties } from 'react'
import {
  BatteryMedium,
  Check,
  CircleAlert,
  Info,
  RefreshCw,
  TriangleAlert,
  Usb,
  Wifi,
  Zap,
} from 'lucide-react'

export type BatteryCardTone = 'unknown' | 'normal' | 'charging' | 'low' | 'offline'

/**
 * 设备信息页电池卡片：放在鼠标预览右侧，视觉与交互对齐键盘模块的「设备电量」卡片
 * （大字读数 + 状态胶囊 + 电池图标 + 提示条 + 全宽刷新按钮）。
 */
export function BatteryCard({
  battery,
  charging,
  connection,
  connected,
  linkWarning,
  refreshing,
  onRefresh,
}: {
  battery: number | null
  charging: boolean
  connection: 'usb' | 'wireless' | 'offline' | string
  connected: boolean
  linkWarning?: string | null
  refreshing: boolean
  onRefresh: () => void
}) {
  const known = typeof battery === 'number' && Number.isFinite(battery)
  const percent = known ? Math.max(0, Math.min(100, Math.round(battery))) : null
  const low = known && !charging && percent !== null && percent <= 20
  const tone: BatteryCardTone = !connected
    ? 'offline'
    : charging
      ? 'charging'
      : low
        ? 'low'
        : known
          ? 'normal'
          : 'unknown'
  const label = !connected
    ? '设备未连接'
    : charging
      ? '正在充电'
      : low
        ? '电量偏低'
        : known
          ? '当前读数'
          : '尚未读取'
  const connectionLabel = !connected
    ? '离线'
    : connection === 'usb'
      ? 'USB 直连'
      : connection === 'wireless'
        ? '2.4G 无线'
        : '已连接'
  const warning = typeof linkWarning === 'string' && linkWarning.trim().length > 0 ? linkWarning.trim() : null
  const note = warning
    ? warning
    : !connected
      ? '设备未连接，暂时无法读取。'
      : charging
        ? '正在充电中。'
        : '只显示设备回报，不估算电量。'
  const messageTone = warning ? 'error' : !connected ? 'muted' : 'info'
  const gaugeStyle = { '--battery-level': `${percent ?? 0}%` } as CSSProperties

  return (
    <aside
      className="mouse-battery-card"
      data-state={tone}
      data-testid="mouse-battery-card"
      aria-label="设备电量"
      aria-busy={refreshing}
    >
      <div className="mouse-battery-card__head">
        <span className="mouse-battery-card__identity">
          <BatteryMedium size={17} strokeWidth={2} aria-hidden="true" />
          <span className="mouse-battery-card__label">设备电量</span>
        </span>
        <span className="mouse-battery-card__link">
          {connected ? (
            connection === 'wireless' ? (
              <Wifi size={12} aria-hidden="true" />
            ) : (
              <Usb size={12} aria-hidden="true" />
            )
          ) : (
            <CircleAlert size={12} aria-hidden="true" />
          )}
          {connectionLabel}
        </span>
      </div>

      <div className="mouse-battery-card__hero">
        <div className="mouse-battery-card__summary">
          <strong
            className={`mouse-battery-card__reading${known ? '' : ' is-empty'}`}
            aria-label={known ? `电量 ${percent}%` : label}
          >
            {known ? (
              <>
                {percent}
                <span className="mouse-battery-card__unit">%</span>
              </>
            ) : (
              <span aria-hidden="true">—</span>
            )}
          </strong>
          <span className={`mouse-battery-card__state is-${tone}`}>
            {tone === 'charging' ? (
              <Zap size={12} fill="currentColor" aria-hidden="true" />
            ) : tone === 'low' ? (
              <TriangleAlert size={12} aria-hidden="true" />
            ) : tone === 'normal' ? (
              <Check size={12} aria-hidden="true" />
            ) : tone === 'offline' ? (
              <CircleAlert size={12} aria-hidden="true" />
            ) : null}
            {label}
          </span>
        </div>
        <div className={`mouse-battery-card__gauge is-${tone}`} style={gaugeStyle} aria-hidden="true">
          <span className="mouse-battery-card__shell">
            <span className="mouse-battery-card__fill" />
          </span>
          <span className="mouse-battery-card__cap" />
        </div>
      </div>

      <div className={`mouse-battery-card__message is-${messageTone}`} role={warning ? 'alert' : 'status'}>
        {warning ? (
          <TriangleAlert size={13} aria-hidden="true" />
        ) : !connected ? (
          <CircleAlert size={13} aria-hidden="true" />
        ) : (
          <Info size={13} aria-hidden="true" />
        )}
        <span>{note}</span>
      </div>

      <button
        type="button"
        className="mouse-battery-card__refresh"
        disabled={refreshing}
        aria-busy={refreshing}
        onClick={onRefresh}
      >
        <RefreshCw size={14} className={refreshing ? 'mouse-status-spin' : undefined} aria-hidden="true" />
        {refreshing ? '读取中…' : '刷新电量'}
      </button>
    </aside>
  )
}
