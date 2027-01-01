import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { BatteryMedium, Check, CircleAlert, Info, Loader2, RefreshCw, TriangleAlert, Usb, Wifi, Zap } from 'lucide-react'

import { useSession } from '@/store/sessionStore'

import { isBatteryDevice, readPowerBattery } from './powerModel'

type Phase = 'idle' | 'loading' | 'ok' | 'error'
type BatteryTone = 'unknown' | 'reading' | 'normal' | 'charging' | 'low' | 'offline' | 'error'

interface Feedback { tone: Phase; text: string }
const EMPTY_FEEDBACK: Feedback = { tone: 'idle', text: '' }
const KNOWN_TONES: BatteryTone[] = ['normal', 'charging', 'low']

export function BatteryPanel() {
  const session = useSession()
  const device = session.device
  const supported = isBatteryDevice(device)
  const deviceId = device?.id ?? ''
  const [feedback, setFeedback] = useState<Feedback>(EMPTY_FEEDBACK)
  const [busy, setBusy] = useState(false)
  const requestSeq = useRef(0)

  useEffect(() => {
    requestSeq.current += 1
    setFeedback(EMPTY_FEEDBACK)
    setBusy(false)
  }, [deviceId, supported])

  const refreshBattery = async () => {
    if (!device || !supported || !deviceId || !device.connected || busy) return
    const transport = device.transport
    const seq = ++requestSeq.current
    setBusy(true)
    setFeedback({ tone: 'loading', text: '正在读取电量…' })
    const reading = await readPowerBattery(deviceId)
    if (seq !== requestSeq.current) return
    setBusy(false)
    const raw = reading.message?.trim() ?? ''
    const isMock = transport === 'mock'
    if (!reading.success || reading.percent === null) {
      const fallback = '本次未读到有效电量，暂不显示读数。'
      const message = !isMock && raw
        ? raw
        : !raw
          ? fallback
          : /正在读取/.test(raw)
            ? '正在读取，请稍候。'
            : /未连接/.test(raw)
              ? '设备未连接。'
              : raw.replace(/（模拟充电中）|模拟|mock/gi, '').replace(/^电量\s*/, '').trim() || fallback
      setFeedback({ tone: 'error', text: message })
      return
    }
    const percent = reading.percent
    const result = raw && !isMock && !/模拟|演示|mock/i.test(raw) ? raw : `设备回复 ${percent}%`
    setFeedback({ tone: 'ok', text: result })
  }

  if (!device || !supported) {
    return (
      <aside className="power power--battery is-unavailable" role="status" aria-label="设备电量">
        <div className="power__battery-head">
          <span className="power__battery-identity"><BatteryMedium size={17} aria-hidden="true" /><span className="power__battery-label">设备电量</span></span>
        </div>
        <p className="power__battery-empty">未检测到可读取电量的设备</p>
      </aside>
    )
  }

  const rawPercent = device.batteryPercent
  const known = typeof rawPercent === 'number' && Number.isInteger(rawPercent) && rawPercent >= 0 && rawPercent <= 100
  const percent = known ? rawPercent : null
  const charging = device.charging === true
  const low = known && !charging && percent! <= 20
  let tone: BatteryTone
  let label: string
  if (!device.connected) {
    tone = 'offline'
    label = known ? '离线 · 上次读数' : '设备未连接'
  } else if (known) {
    if (charging) {
      tone = 'charging'
      label = '正在充电'
    } else if (low) {
      tone = 'low'
      label = '电量偏低'
    } else {
      tone = 'normal'
      label = '当前读数'
    }
  } else if (busy || feedback.tone === 'loading') {
    tone = 'reading'
    label = '正在读取'
  } else if (feedback.tone === 'error') {
    tone = 'error'
    label = '读取失败'
  } else {
    tone = 'unknown'
    label = '尚未读取'
  }

  const connection = !device.connected ? '离线' : device.connection === 'wireless' ? '2.4G 无线' : device.connection === 'usb' ? 'USB 直连' : '已连接'
  const replyStillValid = feedback.tone === 'ok' && KNOWN_TONES.includes(tone)
  const showFeedback = feedback.tone === 'loading' || feedback.tone === 'error' || replyStillValid
  const messageTone: Phase = showFeedback ? (feedback.tone === 'error' ? 'error' : feedback.tone === 'ok' ? 'ok' : 'loading') : 'idle'
  const defaultNote = tone === 'offline'
    ? known ? '已离线，保留上次读数。' : '设备未连接，暂时无法读取。'
    : tone === 'reading'
      ? '正在读取电量…'
      : tone === 'error'
        ? feedback.text
        : '只显示设备回复，不估算电量。'
  const message = showFeedback ? feedback.text : defaultNote
  const failed = messageTone === 'error'
  const canRead = Boolean(device.connected && supported)
  const gaugeLevel = known && device.connected ? percent : 0
  const gaugeStyle = { '--battery-level': `${gaugeLevel}%` } as CSSProperties

  return (
    <aside className="power power--battery" data-model="S99" data-state={tone} data-refresh={messageTone} aria-label="设备电量" aria-busy={busy}>
      <div className="power__battery-head">
        <span className="power__battery-identity">
          <BatteryMedium size={17} strokeWidth={2} aria-hidden="true" />
          <span className="power__battery-label">设备电量</span>
        </span>
        <span className="power__battery-link">
          {device.connected ? device.connection === 'wireless' ? <Wifi size={12} aria-hidden="true" /> : <Usb size={12} aria-hidden="true" /> : <CircleAlert size={12} aria-hidden="true" />}
          {connection}
        </span>
      </div>

      <div className="power__battery-hero">
        <div className="power__battery-summary">
          <strong className={`power__battery-reading${known ? '' : ' is-empty'}`} aria-label={known ? `电量 ${percent}%` : label}>
            {known ? <>{percent}<span className="power__battery-unit">%</span></> : <span aria-hidden="true">—</span>}
          </strong>
          <span className={`power__battery-state is-${tone}`}>
            {tone === 'charging' ? <Zap size={12} fill="currentColor" aria-hidden="true" /> : tone === 'low' ? <TriangleAlert size={12} aria-hidden="true" /> : tone === 'normal' ? <Check size={12} aria-hidden="true" /> : tone === 'reading' ? <Loader2 size={12} className="power__spin" aria-hidden="true" /> : tone === 'offline' || tone === 'error' ? <CircleAlert size={12} aria-hidden="true" /> : null}
            {label}
          </span>
        </div>
        <div className={`power__battery-gauge is-${tone}`} style={gaugeStyle} aria-hidden="true">
          <span className="power__battery-shell"><span className="power__battery-fill" /></span>
          <span className="power__battery-cap" />
        </div>
      </div>

      <div className={`power__battery-message is-${messageTone}`} role={failed ? 'alert' : 'status'} aria-live={failed ? 'assertive' : 'polite'}>
        {messageTone === 'loading' ? <Loader2 size={13} className="power__spin" aria-hidden="true" /> : messageTone === 'ok' ? <Check size={13} aria-hidden="true" /> : messageTone === 'error' ? <CircleAlert size={13} aria-hidden="true" /> : <Info size={13} aria-hidden="true" />}
        <span>{message}</span>
      </div>

      <button type="button" className="power__button power__button--refresh" onClick={() => void refreshBattery()} disabled={busy || !canRead} aria-busy={busy}>
        <RefreshCw size={14} className={busy ? 'power__spin' : undefined} aria-hidden="true" />
        {busy ? '读取中…' : '刷新电量'}
      </button>
    </aside>
  )
}
