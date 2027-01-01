import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type { DeviceInfo } from '@shared/device'
import { BACKGROUND_STOP_COMMAND, type ModuleSkin } from '@shared/module'
import {
  getForegroundLiveOutput,
  readBackgroundOutput,
  writeBackgroundOutput,
  type LiveOutputKind,
} from '@shared/live-output'
import { Switch } from '@/components/ui/Switch'
import { displayNameForDevice } from '@/store/moduleStore'

/**
 * Floating device-detail card anchored under the hovered/clicked top-bar orb.
 * Mirrors the approved prototype: name/model, skin thumbnail, battery bar,
 * 2×2 connection/type/firmware/VID-PID grid, footer hint.
 */
export function DevicePopover({
  device,
  skin,
  anchor,
  pinned,
  backgroundOutputSupported = false,
  onPointerEnter,
  onPointerLeave,
  onFocusEnter,
  onFocusLeave,
}: {
  device: DeviceInfo
  skin: ModuleSkin | null
  anchor: HTMLElement | null
  pinned: boolean
  /** Owning module declares the `backgroundOutput` capability. */
  backgroundOutputSupported?: boolean
  onPointerEnter: () => void
  onPointerLeave: () => void
  onFocusEnter?: () => void
  onFocusLeave?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const canBackgroundOutput = device.kind === 'keyboard' && backgroundOutputSupported
  const [backgroundPreferred, setBackgroundPreferred] = useState<boolean>(() =>
    readBackgroundOutput(device.id),
  )
  const [backendLive, setBackendLive] = useState<{ musicRunning: boolean; gifRunning: boolean }>({
    musicRunning: false,
    gifRunning: false,
  })

  // Re-read the per-device 「后台输出」 preference and watch for toggles made inside the
  // lighting page action panel.
  useEffect(() => {
    setBackgroundPreferred(readBackgroundOutput(device.id))
    const onPref = (event: Event) => {
      const detail = (event as CustomEvent<{ deviceId?: string; enabled?: boolean }>).detail
      if (detail && detail.deviceId === device.id) setBackgroundPreferred(Boolean(detail.enabled))
    }
    window.addEventListener('twoinhub:background-output', onPref)
    return () => window.removeEventListener('twoinhub:background-output', onPref)
  }, [device.id])

  // While the popover is open, poll the owning module backend so the caption reflects a
  // stream that is actually running in the background.
  useEffect(() => {
    if (!canBackgroundOutput || !device.moduleId) return
    let cancelled = false
    const poll = async () => {
      try {
        const state = await window.twoinhub.module.backgroundState(device.moduleId!, device.id)
        if (!cancelled && state?.available) {
          setBackendLive({ musicRunning: state.musicRunning, gifRunning: state.gifRunning })
        }
      } catch {
        // Module backend may be unavailable (disabled/loading); keep the last known state.
      }
      if (!cancelled) timer = window.setTimeout(poll, 900)
    }
    let timer = window.setTimeout(poll, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [canBackgroundOutput, device.id, device.moduleId])

  const foregroundLive: LiveOutputKind | null = getForegroundLiveOutput(device.id)
  const backgroundKind: LiveOutputKind | null = backendLive.musicRunning
    ? foregroundLive === 'music'
      ? null
      : 'music'
    : backendLive.gifRunning
      ? foregroundLive === 'gif'
        ? null
        : 'gif'
      : null
  const toggleBackgroundPreferred = (enabled: boolean) => {
    writeBackgroundOutput(device.id, enabled)
    setBackgroundPreferred(enabled)
    // Turning the policy off while a background stream is live stops it immediately,
    // otherwise the keyboard keeps streaming with no foreground page to stop it.
    if (!enabled && backgroundKind && device.moduleId) {
      void window.twoinhub.module
        .invoke(device.moduleId, BACKGROUND_STOP_COMMAND, device.id)
        .then(() => {
          setBackendLive((prev) => ({
            musicRunning: backgroundKind === 'music' ? false : prev.musicRunning,
            gifRunning: backgroundKind === 'gif' ? false : prev.gifRunning,
          }))
        })
        .catch(() => {})
    }
  }

  // If the popover was opened by keyboard focus on a device orb, move focus into
  // the popover so Tab can reach the background-output switch and it stays open.
  useEffect(() => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active.matches('.device-orb:focus-visible')) {
      ref.current?.focus()
    }
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const width = el.offsetWidth || 292
      const height = el.offsetHeight || 300
      let left = rect.left - 10
      if (left + width > window.innerWidth - 20) left = window.innerWidth - width - 20
      left = Math.max(20, left)
      let top = rect.bottom + 10
      if (top + height > window.innerHeight - 20) top = rect.top - height - 10
      top = Math.max(16, top)
      el.style.left = `${Math.round(left)}px`
      el.style.top = `${Math.round(top)}px`
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchor, device.id])

  const battery = device.batteryPercent
  const level = battery === null ? 0 : Math.max(0, Math.min(100, battery))
  const low = device.connected && battery !== null && battery <= 20
  const batteryValue = battery === null ? '—' : `${battery}%`
  const batterySub =
    battery === null
      ? '未上报电量（有线或电量接口不可用）'
      : !device.connected
        ? '设备未连接，显示最后已知电量'
        : device.charging
          ? '正在充电 · 电量每 15 秒刷新'
          : '未在充电 · 电量每 15 秒刷新'
  const connection = !device.connected
    ? '未连接'
    : device.connection === 'usb'
      ? 'USB 有线'
      : '2.4G 无线'
  const kindLabel = device.kind === 'mouse' ? '鼠标（Mouse）' : device.kind === 'keyboard' ? '键盘（Keyboard）' : '设备'
  const typeShort = device.kind === 'mouse' ? '鼠标' : device.kind === 'keyboard' ? '键盘' : '设备'
  const displayName = displayNameForDevice(device, skin)

  return createPortal(
    <div
      ref={ref}
      id="devicePopover"
      className="device-popover"
      role="dialog"
      aria-modal="false"
      aria-label="设备详情"
      data-pinned={pinned ? 'true' : 'false'}
      tabIndex={-1}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={() => onFocusEnter?.()}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null
        if (!next || !event.currentTarget.contains(next)) onFocusLeave?.()
      }}
    >
      <div className="device-popover__head">
        <div className="device-popover__title">
          <div className="device-popover__model">{displayName}</div>
          <div className="device-popover__sub">
            型号 {device.model} · {typeShort}
          </div>
        </div>
        {skin ? (
          <img className="device-popover__thumb" src={skin.img} alt="" draggable={false} />
        ) : null}
      </div>
      <div className="device-popover__battery">
        <div className="device-popover__battery-top">
          <span>{device.connected ? '电量' : '最后已知电量'}</span>
          <span className="device-popover__percent">{batteryValue}</span>
        </div>
        <div className="device-popover__bar">
          <div
            className={`device-popover__bar-fill${low ? ' is-low' : ''}`}
            style={{ width: `${level}%` }}
          />
        </div>
        <div className="device-popover__sub" style={{ marginTop: 7 }}>
          {batterySub}
        </div>
      </div>
      <dl className="device-popover__rows">
        <div className="device-popover__row">
          <dt>连接状态</dt>
          <dd>{connection}</dd>
        </div>
        <div className="device-popover__row">
          <dt>设备类型</dt>
          <dd>{kindLabel}</dd>
        </div>
        <div className="device-popover__row">
          <dt>固件版本</dt>
          <dd>{device.firmware}</dd>
        </div>
        <div className="device-popover__row">
          <dt>VID / PID</dt>
          <dd>
            {`0x${device.vendorId.toString(16).toUpperCase().padStart(4, '0')} / 0x${device.productId
              .toString(16)
              .toUpperCase()
              .padStart(4, '0')}`}
          </dd>
        </div>
      </dl>
      {canBackgroundOutput ? (
        <div className="device-popover__bg" data-live={backgroundKind ?? 'none'}>
          <span className="device-popover__bg-label">后台灯效输出</span>
          <Switch
            checked={backgroundPreferred}
            onChange={toggleBackgroundPreferred}
            ariaLabel="后台灯效输出"
          />
        </div>
      ) : null}
      <div className="device-popover__foot">
        {skin ? `${skin.name} · ` : ''}点击其他圆盘切换设备，点击当前圆盘固定/收起
      </div>
    </div>,
    document.body,
  )
}
