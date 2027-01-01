import { Keyboard, Mouse } from 'lucide-react'

import type { DeviceInfo } from '@shared/device'

/**
 * Circular water-level battery orb used in the top bar device tray.
 * Visual language mirrors the approved prototype (方案B v4): circular glass shell,
 * liquid gradient clipped to a circle, two sine waves at the surface, device glyph,
 * and a status dot (green connected / gray offline / accent bolt charging).
 * Low battery (<= 20%) switches the water to amber and adds an amber ring.
 */
export function DeviceOrb({
  device,
  displayName: displayNameProp,
  selected,
  island,
  expanded,
  onSelect,
  onHover,
  onHoverEnd,
}: {
  device: DeviceInfo
  /** Appearance-aware display name (e.g. K87 / K87Pro); falls back to the device model name. */
  displayName?: string
  selected: boolean
  island?: boolean
  expanded: boolean
  onSelect: () => void
  onHover?: () => void
  onHoverEnd?: () => void
}) {
  const battery = device.batteryPercent
  const level = battery === null ? 0 : Math.max(0, Math.min(100, battery))
  const low = device.connected && battery !== null && battery <= 20
  const empty = battery === null
  const charging = Boolean(device.charging) && device.connected
  // Status is expressed as a rim tint on the orb itself (no corner dot):
  // ok = connected & healthy (green), low = battery <= 20% (red),
  // unknown = battery not reported (neutral gray, not an error), error = disconnected (amber).
  const status = !device.connected
    ? 'error'
    : battery === null
      ? 'unknown'
      : battery <= 20
        ? 'low'
        : 'ok'
  const kindLabel = device.kind === 'mouse' ? '鼠标' : device.kind === 'keyboard' ? '键盘' : '设备'
  const batteryLabel = battery === null ? '电量不可用' : `电量 ${battery}%`
  const connectionLabel = !device.connected
    ? '未连接'
    : device.connection === 'usb'
      ? 'USB 有线'
      : '2.4G 无线'
  const displayName = displayNameProp?.trim() || device.name
  const aria = `${kindLabel} ${displayName}，${batteryLabel}，${connectionLabel}。点击切换当前设备，悬浮查看详情，再次点击当前设备可固定详情`

  return (
    <span
      className={`orb-slot${selected ? ' is-selected' : ''}${island ? ' is-island' : ''}`}
      data-orb-cell={device.id}
    >
      <button
        type="button"
        className={`device-orb${low ? ' device-orb--low' : ''}`}
        data-orb-id={device.id}
        data-empty={empty ? 'true' : 'false'}
        data-status={status}
        style={{ ['--level' as string]: String(level) }}
        aria-label={aria}
        aria-pressed={selected}
        aria-expanded={expanded}
        aria-controls="devicePopover"
        onClick={onSelect}
        onPointerEnter={onHover}
        onPointerLeave={onHoverEnd}
        onFocus={onHover}
        onBlur={onHoverEnd}
      >
        <span className="device-orb__clip" aria-hidden="true">
          <span className="device-orb__liquid">
            <svg
              className="device-orb__waterline"
              viewBox="0 0 60 12"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                className="wave-drift"
                d="M-30 6 Q-22.5 1 -15 6 T0 6 T15 6 T30 6 T45 6 T60 6 T75 6 T90 6 V12 H-30Z"
              />
            </svg>
            <svg
              className="device-orb__wave-shine"
              viewBox="0 0 60 10"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                className="wave-drift-rev"
                d="M-30 5 Q-22.5 1.2 -15 5 T0 5 T15 5 T30 5 T45 5 T60 5 T75 5 T90 5"
              />
            </svg>
          </span>
        </span>
        <span className="device-orb__glyph" aria-hidden="true">
          {device.kind === 'mouse' ? (
            <Mouse size={15} strokeWidth={1.9} />
          ) : (
            <Keyboard size={15} strokeWidth={1.9} />
          )}
        </span>
        {charging ? (
          <span className="device-orb__charging" aria-hidden="true">
            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor">
              <path d="M13.5 2 5 13h6l-.5 9L19 11h-6z" />
            </svg>
          </span>
        ) : null}
      </button>
      <span className="orb-slot__name" aria-hidden="true">
        <span className="orb-slot__name-inner">
          <span className="orb-slot__name-text">{displayName}</span>
        </span>
      </span>
    </span>
  )
}
