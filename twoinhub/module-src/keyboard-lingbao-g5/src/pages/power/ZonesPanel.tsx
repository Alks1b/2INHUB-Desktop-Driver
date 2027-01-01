import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check, CircleAlert, Copy, Download, Loader2, Power, Rainbow, RefreshCw, ScrollText, Sparkles,
  Sun, Trash2, Waves, X,
} from 'lucide-react'

import type { G5PowerFieldName, G5PowerZoneInfo, G5ZoneValuesResult } from '@shared/device'
import { Segmented } from '@/components/ui/Segmented'
import { Slider } from '@/components/ui/Slider'
import { useSession } from '@/store/sessionStore'
import { toast } from '@/store/toast'

import {
  appendZoneLog, clearZoneLog, loadZoneLog, requestedFieldChecks, summarizeRequested,
  summarizeZones, zoneLogJson, ZONE_LOG_LIMIT, type ZoneLogEntry,
} from './zoneLog'
import {
  applyPowerZones, buildPatch, initialDraft, isPowerDevice, POWER_FIELDS, readPowerMeta,
  readPowerZones, type PowerModel, type ZoneDraft,
} from './powerModel'

interface Feedback { tone: 'idle' | 'loading' | 'ok' | 'error'; text: string }
const EMPTY_FEEDBACK: Feedback = { tone: 'idle', text: '' }

function conciseError(message: string | undefined, transport: string): string {
  if (!message) return '本次操作未完成，请重新读取后再试。'
  // Diagnostics from a development fixture are not product copy. Production error replies pass through unchanged.
  // Keep instructions actionable; retain genuine device/transport failure descriptions.
  if (transport === 'mock') return /请先勾选确认实验模式|实验模式.*确认|acknowledge/i.test(message) ? '此灯区为实验性映射，请再次点击“下发并回读”确认试用。' : '本次操作未完成，请重新读取后再试。'
  return message
}

interface G5ModeCard { id: number; label: string; desc: string; Icon: typeof Power }
const G5_MODES: G5ModeCard[] = [
  { id: 0, label: '关闭', desc: '关闭当前灯区', Icon: Power },
  { id: 1, label: '流光', desc: '沿灯带方向流动的渐变效果（预览为示意）', Icon: Waves },
  { id: 2, label: '霓虹', desc: '整条灯带同步循环变色（预览为示意）', Icon: Rainbow },
  { id: 3, label: '常亮', desc: '整条灯带以单一颜色常亮', Icon: Sun },
  { id: 4, label: '呼吸', desc: '整条灯带以所选颜色明暗起伏', Icon: Sparkles },
]
const G5_COLORS = [
  { id: 0, name: '红色', hex: '#FF0000' }, { id: 1, name: '绿色', hex: '#00FF00' },
  { id: 2, name: '蓝色', hex: '#0000FF' }, { id: 3, name: '黄色', hex: '#FFFF00' },
  { id: 4, name: '品红色', hex: '#FF00FF' }, { id: 5, name: '青色', hex: '#00FFFF' },
  { id: 6, name: '白色', hex: '#FFFFFF' },
]
const EMPTY_RANGE = { min: 0, max: 0 }

function targetShortName(zone: G5PowerZoneInfo): string {
  if (zone.id === 'side') return '侧灯'
  if (zone.id === 'ambient') return '灯条'
  if (zone.id === 'top') return '氛围灯'
  return zone.label
}

function targetModeTitle(zone: G5PowerZoneInfo): string {
  if (zone.id === 'ambient') return '灯条模式'
  if (zone.id === 'top') return '氛围灯模式'
  return '侧灯模式'
}

function evidenceTitle(model: PowerModel, evidence: string | undefined): string {
  if (evidence === 'inferred') return '实验推定映射'
  if (evidence === 'reference') return model === 'K98' ? 'K98 公开有线参考' : '公开参考'
  if (evidence === 'upstream') return 'MK75 上游参考'
  return 'G5 灯区'
}

function evidenceDescription(model: PowerModel, evidence: string | undefined): string {
  if (evidence === 'inferred') return `${model} 的灯区映射是实验性同代推定，未真机核对；可直接点“下发并回读”试用，异常时可用记录中的快照对照排查。`
  if (evidence === 'reference') return `${model} 灯区按公开有线参考实现，仅开放 USB 直连；回读核对的是配置，实际灯效以键盘表现为准。`
  if (evidence === 'upstream') return `${model} 灯区按上游参考实现；亮度、速度的实际效果待实机核对，回读核对的是配置。`
  return '仅通用 G5 模块可访问灯区。'
}

export interface PreviewGroup { mode: number; color: number; brightness: number; speed: number }

/** Drives the schematic overlay during the user's edit, before any hardware write. */
function toPreviewGroups(zones: G5PowerZoneInfo[], draft: ZoneDraft, model: PowerModel | ''): { side?: PreviewGroup; ambient?: PreviewGroup; top?: PreviewGroup } | null {
  if (zones.length === 0 || !model) return null
  const result: { side?: PreviewGroup; ambient?: PreviewGroup; top?: PreviewGroup } = {}
  for (const zone of zones) {
    const values = draft[zone.id]
    if (!values || values.mode === undefined) continue
    const group: PreviewGroup = {
      mode: values.mode,
      color: values.color ?? 6, // A missing colour is drawn in neutral white rather than guessed.
      brightness: values.brightness ?? 2, // Missing brightness/speed only pace the drawing, never imply a device level.
      speed: values.speed ?? 2,
    }
    if (zone.id === 'side' || zone.id === 'ambient' || zone.id === 'top') result[zone.id] = group
  }
  return Object.keys(result).length ? result : null
}

function isCompleteRead(zones: G5PowerZoneInfo[], next: ZoneDraft): boolean {
  return zones.every(zone => POWER_FIELDS.every(field => {
    const range = zone.fields[field]
    if (!range) return true
    const value = next[zone.id]?.[field]
    return typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max
  }))
}

function validSnapshot(snapshot: unknown, transport: string): snapshot is string {
  return typeof snapshot === 'string' && (/^[0-9a-f]{256}$/i.test(snapshot) || (transport === 'mock' && snapshot === 'mock-only'))
}

export interface ZoneTrialController {
  active: boolean
  supported: boolean
  model: PowerModel | ''
  zones: G5PowerZoneInfo[]
  evidence?: string
  wiredOnly: boolean
  metaReady: boolean
  metaError: string
  ready: boolean
  zonesBusy: boolean
  writing: boolean
  draft: ZoneDraft
  observed: ZoneDraft
  readAt: string | null
  snapshot?: string
  patch: ZoneDraft
  errors: string[]
  changeCount: number
  inferred: boolean
  wirelessBlocked: boolean
  feedback: Feedback
  logEntries: ZoneLogEntry[]
  preview: { side?: PreviewGroup; ambient?: PreviewGroup; top?: PreviewGroup } | null
  previewOut: { side?: PreviewGroup; ambient?: PreviewGroup; top?: PreviewGroup } | null
  readZones: () => Promise<void>
  setField: (zoneId: string, field: G5PowerFieldName, value: number) => void
  resetDraft: () => void
  applyZones: () => Promise<void>
  clearLog: () => void
  dismissFeedback: () => void
}

export function useZoneTrial(active: boolean): ZoneTrialController {
  const session = useSession()
  const device = session.device
  const supported = isPowerDevice(device)
  const deviceId = device?.id ?? ''
  const modelNumber = (device?.model || '').split('-')[1]?.toUpperCase() || ''
  const model = (['K98', 'MK75', 'K87', 'K75'].includes(modelNumber) ? modelNumber : '') as PowerModel | ''
  const transport = device?.transport ?? 'unknown'
  const connection = device?.connection ?? 'unknown'
  const connected = device?.connected === true

  const [zones, setZones] = useState<G5PowerZoneInfo[]>([])
  const [metaReady, setMetaReady] = useState(false)
  const [metaError, setMetaError] = useState('')
  const [evidence, setEvidence] = useState<string | undefined>()
  const [zonesWiredOnly, setZonesWiredOnly] = useState(false)
  const [draft, setDraft] = useState<ZoneDraft>({})
  const [observed, setObserved] = useState<ZoneDraft>({})
  const [snapshot, setSnapshot] = useState<string | undefined>()
  const [readAt, setReadAt] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback>(EMPTY_FEEDBACK)
  const [zonesBusy, setZonesBusy] = useState(false)
  const [writing, setWriting] = useState(false)
  const [logEntries, setLogEntries] = useState<ZoneLogEntry[]>(() => loadZoneLog())
  // Keep the last painted strip state only while its exit fade is on screen.
  // Retain the last painted strip state only while its exit fade is on screen.
  const [, setPreviewCleanup] = useState(0)

  const live = useRef({ zones, evidence, observed, snapshot, zonesBusy, writing, supported, deviceId, model, transport, connection, zonesWiredOnly, readAt, connected })
  live.current = { zones, evidence, observed, snapshot, zonesBusy, writing, supported, deviceId, model, transport, connection, zonesWiredOnly, readAt, connected }
  const opSeq = useRef(0)
  const busyRef = useRef(false)
  const writingRef = useRef(false)
  const autoReadFor = useRef('')
  const readRef = useRef<() => Promise<void>>(async () => {})

  const blockReason = useCallback((): string | null => {
    const cur = live.current
    if (!cur.supported || !cur.deviceId || !cur.model) return '当前设备未提供通用 G5 灯区控制'
    if (!cur.connected) return '设备当前未连接，无法读取或下发灯区。'
    if (cur.zonesWiredOnly && cur.connection !== 'usb') return `${cur.model} 的灯区操作只开放 USB 直连；请插数据线后重试。`
    return null
  }, [])

  const record = useCallback((input: Omit<ZoneLogEntry, 'id'>) => {
    setLogEntries(current => appendZoneLog(current, input))
  }, [])

  const readZones = useCallback(async (): Promise<void> => {
    const cur = live.current
    const blocked = blockReason()
    const at = new Date().toISOString()
    if (blocked) {
      setFeedback({ tone: 'error', text: blocked })
      if (cur.supported && cur.model && cur.deviceId) record({ at, model: cur.model, deviceId: cur.deviceId, transport: cur.transport, operation: 'read', status: 'failed', message: `本地拦截：${blocked}` })
      return
    }
    if (!cur.model || busyRef.current || writingRef.current || cur.zones.length === 0) return
    const model = cur.model
    busyRef.current = true
    const seq = opSeq.current
    setZonesBusy(true)
    setFeedback({ tone: 'loading', text: '正在读取灯区配置…' })
    const reply: G5ZoneValuesResult = await readPowerZones(cur.deviceId)
    if (seq !== opSeq.current) return
    busyRef.current = false
    setZonesBusy(false)
    const base = { at: new Date().toISOString(), model, deviceId: cur.deviceId, transport: cur.transport, operation: 'read' as const }
    const freshSnapshot = validSnapshot(reply.zoneSnapshot, cur.transport)
    const next = reply.success && reply.zones && typeof reply.zones === 'object' ? initialDraft(cur.zones, reply.zones) : {}
    if (!reply.success || !reply.zones || !freshSnapshot || !isCompleteRead(cur.zones, next)) {
      const message = `${conciseError(reply.message, cur.transport)}${reply.success ? ' 回读数据不完整，请重新读取。' : ''}`
      setDraft({})
      setObserved({})
      setSnapshot(undefined)
      setReadAt(null)
      setFeedback({ tone: 'error', text: message })
      record({ ...base, at: new Date().toISOString(), status: 'failed', before: cur.observed, snapshotBefore: cur.snapshot, message })
      return
    }
    const nextDraft = next
    const message = '已读取当前灯区与配置。' 
    setDraft(nextDraft)
    setObserved(nextDraft)
    setSnapshot(reply.zoneSnapshot)
    setReadAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
    setFeedback({ tone: 'ok', text: message })
    record({ ...base, at: new Date().toISOString(), status: 'success', before: cur.observed, after: nextDraft, snapshotBefore: cur.snapshot, snapshotAfter: reply.zoneSnapshot, message })
  }, [blockReason, record])
  readRef.current = readZones

  useEffect(() => {
    opSeq.current += 1
    busyRef.current = false
    writingRef.current = false
    autoReadFor.current = ''
    setZones([])
    setMetaReady(false)
    setMetaError('')
    setEvidence(undefined)
    setZonesWiredOnly(false)
    setDraft({})
    setObserved({})
    setSnapshot(undefined)
    setReadAt(null)
    setFeedback(EMPTY_FEEDBACK)
    setZonesBusy(false)
    setWriting(false)
    if (!active || !supported || !deviceId) return
    let mounted = true
    const requestSeq = opSeq.current
    void readPowerMeta(deviceId).then(({ info, error }) => {
      if (!mounted || opSeq.current !== requestSeq) return
      if (error || !Array.isArray(info.zones) || info.zones.length === 0) {
        const message = error || '当前型号没有可读写的灯区'
        setMetaError(info.supported ? `${message} 主灯光设置不受影响；请确认对应型号模块后端已更新。` : message)
        return
      }
      setZones(info.zones)
      setEvidence(info.evidence)
      setZonesWiredOnly(info.zonesWiredOnly === true)
      setMetaError('')
      setMetaReady(true)
    }).catch((error: unknown) => { if (mounted) setMetaError(`灯区定义加载失败：${error instanceof Error ? error.message : String(error)}`) })
    return () => { mounted = false }
  }, [active, supported, deviceId])

  useEffect(() => {
    if (!active || !metaReady || !deviceId || autoReadFor.current === deviceId) return
    autoReadFor.current = deviceId
    void readRef.current()
  }, [active, metaReady, deviceId])

  const { patch, errors } = useMemo(() => buildPatch(zones, observed, draft), [zones, observed, draft])
  const changeCount = Object.values(patch).reduce((sum, fields) => sum + Object.keys(fields).length, 0)
  const ready = active && supported && zones.length > 0 && readAt !== null
  const inferred = evidence === 'inferred'
  const wirelessBlocked = zonesWiredOnly && connection !== 'usb'

  const setField = useCallback((zoneId: string, field: G5PowerFieldName, value: number) => {
    const cur = live.current
    const zone = cur.zones.find(item => item.id === zoneId)
    const range = zone?.fields[field]
    if (!range || !Number.isFinite(value) || value < range.min || value > range.max) return
    setDraft(current => ({ ...current, [zoneId]: { ...current[zoneId], [field]: value } }))
    setFeedback(EMPTY_FEEDBACK)
  }, [])

  const resetDraft = useCallback(() => {
    setDraft(live.current.observed)
    setFeedback(EMPTY_FEEDBACK)
  }, [])

  const applyZones = useCallback(async (): Promise<void> => {
    const cur = live.current
    const blocked = blockReason()
    if (blocked) {
      setFeedback({ tone: 'error', text: blocked })
      return
    }
    if (!cur.model || writingRef.current || busyRef.current || cur.readAt === null || errors.length > 0 || changeCount === 0) return
    const model = cur.model
    const currentPatch = buildPatch(cur.zones, cur.observed, draft).patch
    const baseBefore = structuredClone(cur.observed)
    const requested = structuredClone(currentPatch)
    writingRef.current = true
    const seq = opSeq.current
    setWriting(true)
    setFeedback({ tone: 'loading', text: '正在下发灯区字段并回读整块配置…' })
    const ack = cur.evidence === 'inferred' // Set only by this explicit user click; the backend still enforces it.
    const reply = await applyPowerZones(cur.deviceId, requested, cur.snapshot, ack)
    if (seq !== opSeq.current) return
    writingRef.current = false
    setWriting(false)
    const base = { at: new Date().toISOString(), model, deviceId: cur.deviceId, transport: cur.transport, operation: 'write' as const, requested, before: baseBefore, snapshotBefore: cur.snapshot, inferred: ack, changedFields: Object.entries(requested).flatMap(([zone, fields]) => Object.entries(fields ?? {}).map(([field, value]) => `${zone}.${field}: ${value}`)) }
    const freshSnapshot = validSnapshot(reply.zoneSnapshot, cur.transport)
    const next = reply.success && reply.zones && typeof reply.zones === 'object' ? initialDraft(cur.zones, reply.zones) : {}
    const complete = !!reply.zones && isCompleteRead(cur.zones, next)
    if (!reply.success || !reply.zones || !freshSnapshot || !complete) {
      const message = `${conciseError(reply.message, cur.transport)} 本次草稿仍保留，可重新读取后再试。`
      setSnapshot(undefined)
      setReadAt(null)
      setFeedback({ tone: 'error', text: message })
      record({ ...base, status: 'failed', after: reply.zones, snapshotAfter: reply.zoneSnapshot, readbackVerified: false, message })
      return
    }
    const check = requestedFieldChecks(requested, next)
    const verified = check.total > 0 && check.mismatched.length === 0
    const message = verified
      ? `已下发，目标字段 ${check.matched}/${check.total} 与回读一致。请以键盘实际灯效为准。`
      : `${reply.message || '设备已返回回读。'} 但目标字段仅 ${check.matched}/${check.total} 一致（${check.mismatched.join('、')}），请按记录核对。`
    setDraft(next)
    setObserved(next)
    setSnapshot(reply.zoneSnapshot)
    setReadAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
    setFeedback({ tone: verified ? 'ok' : 'error', text: message })
    record({ ...base, at: new Date().toISOString(), status: verified ? 'success' : 'failed', after: next, snapshotAfter: reply.zoneSnapshot, readbackVerified: verified, message })
    if (verified) toast('下发完成，已回读目标字段', 'success')
  }, [blockReason, changeCount, draft, errors, record])

  const clearLog = useCallback(() => { clearZoneLog(); setLogEntries([]) }, [])
  const dismissFeedback = useCallback(() => setFeedback(EMPTY_FEEDBACK), [])
  const preview = useMemo(() => toPreviewGroups(zones, draft, model), [zones, draft, model])
  // Captured during render so a tab click immediately holds the outgoing strips for their CSS fade.
  const previewLast = useRef<{ device: string; groups: NonNullable<ReturnType<typeof toPreviewGroups>> } | null>(null)
  if (previewLast.current && previewLast.current.device !== deviceId) previewLast.current = null
  if (active && preview && deviceId) previewLast.current = { device: deviceId, groups: preview }
  const previewOut = active ? preview ?? null : previewLast.current?.groups ?? null
  useEffect(() => {
    if (active || !previewOut) return
    const timer = window.setTimeout(() => {
      previewLast.current = null
      setPreviewCleanup((tick) => tick + 1)
    }, 220)
    return () => window.clearTimeout(timer)
  }, [active, previewOut])

  return {
    active, supported, model, zones, evidence, wiredOnly: zonesWiredOnly, metaReady, metaError, ready, zonesBusy, writing,
    draft, observed, readAt, snapshot, patch, errors, changeCount, inferred, wirelessBlocked, feedback: active ? feedback : EMPTY_FEEDBACK,
    logEntries, preview, previewOut, readZones, setField, resetDraft, applyZones, clearLog, dismissFeedback,
  }
}

function Stem({ label, field, range, value, onChange, disabled }: {
  label: string; field: G5PowerFieldName; range: { min: number; max: number } | undefined; value: number | undefined
  onChange: (value: number) => void; disabled?: boolean
}) {
  const available = !!range && !disabled
  const min = range?.min ?? 0
  const max = range?.max ?? 4
  const safeValue = available && typeof value === 'number' && value >= min && value <= max ? value : min
  const display = !range ? '此灯区未开放' : typeof value !== 'number' || !Number.isFinite(value) ? '未知' : field === 'brightness' ? `${value} / ${max} 档` : `${value} 档`
  return (
    <Slider
      label={label}
      display={display}
      minLabel={range ? `${min} 档` : ''}
      maxLabel={range ? `${max} 档` : ''}
      min={min}
      max={max}
      step={1}
      value={safeValue}
      disabled={!available}
      ariaLabel={`${label}${range ? '' : '（未开放）'}`}
      onChange={(next) => { if (available && range) onChange(Math.round(next)) }}
    />
  )
}

function ZoneLogDialog({ entries, model, onClose, onClear }: { entries: ZoneLogEntry[]; model: PowerModel | ''; onClose: () => void; onClear: () => void }) {
  const [confirmClear, setConfirmClear] = useState(false)
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'error'>('idle')
  const textRef = useRef<HTMLTextAreaElement>(null)
  const json = useMemo(() => zoneLogJson(entries), [entries])
  const close = useCallback(() => onClose(), [onClose])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  const copyLog = async () => {
    try {
      await navigator.clipboard.writeText(json)
      setCopyState('ok')
      window.setTimeout(() => setCopyState('idle'), 1800)
    } catch {
      const textarea = textRef.current
      if (textarea) { textarea.focus(); textarea.select(); try { if (document.execCommand('copy')) { setCopyState('ok'); window.setTimeout(() => setCopyState('idle'), 1800); return } } catch { /* fallback below */ } }
      setCopyState('error')
    }
  }
  const exportLog = () => {
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `twoinhub-g5-zones-${model || 'unknown'}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const clearAll = () => {
    if (!confirmClear) { setConfirmClear(true); return }
    onClear()
    setConfirmClear(false)
  }
  return createPortal(
    <div className="g5-log-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
      <section className="g5-log" role="dialog" aria-modal="true" aria-labelledby="g5-log-title">
        <header className="g5-log__head">
          <div>
            <h2 id="g5-log-title">灯区操作记录</h2>
            <p>本机保存最近 {ZONE_LOG_LIMIT} 条 · 当前型号 {model || '未识别'}</p>
          </div>
          <div className="g5-log__tools">
            <button type="button" className="g5-btn" onClick={() => void copyLog()} disabled={entries.length === 0} aria-label="复制记录 JSON" title="复制完整 JSON"><Copy size={14} aria-hidden="true" />{copyState === 'ok' ? '已复制' : '复制'}</button>
            <button type="button" className="g5-btn" onClick={exportLog} disabled={entries.length === 0} aria-label="导出记录 JSON" title="下载完整 JSON 文件"><Download size={14} aria-hidden="true" />导出 JSON</button>
            <button type="button" className={`g5-btn g5-btn--danger${confirmClear ? ' is-confirm' : ''}`} onClick={clearAll} disabled={entries.length === 0} aria-label="清空记录" title="清空本机保存的全部灯区记录"><Trash2 size={14} aria-hidden="true" />{confirmClear ? '再点一次清空' : '清空'}</button>
            <button type="button" className="g5-btn g5-btn--icon" onClick={close} aria-label="关闭记录" title="关闭"><X size={16} aria-hidden="true" /></button>
          </div>
        </header>
        <div className="g5-log__scope"><span>记录本页灯区读取、下发字段、回读值与时间；可复制或导出 JSON 用于核对灯效或反馈问题。</span>{copyState === 'error' && <strong role="status">剪贴板不可用，请复制下方原文或导出 JSON。</strong>}</div>
        <div className="g5-log__list" aria-label="读取与下发事件">
          {entries.length === 0 ? <div className="g5-log__empty">还没有记录。进入灯条与侧灯读取或下发后，会在这里留下前后值与时间。</div> : entries.map(entry => {
            const isWrite = entry.operation === 'write'
            const when = new Date(entry.at)
            const time = Number.isNaN(when.getTime()) ? entry.at : `${when.toLocaleDateString('zh-CN')} ${when.toLocaleTimeString('zh-CN', { hour12: false })}`
            const hex = entry.snapshotAfter && /^[0-9a-f]{256}$/i.test(entry.snapshotAfter)
            return (
              <article className={`g5-log__row is-${entry.status}`} key={entry.id} data-status={entry.status} data-operation={entry.operation}>
                <header>
                  <span className={`g5-log__op is-${entry.operation}`}>{isWrite ? '下发' : '读取'}</span>
                  <strong>{entry.model}</strong>
                  <time>{time}</time>
                  <span className={`g5-log__result is-${entry.status}`}>{entry.status === 'success' ? '成功' : '失败'}</span>
                </header>
                {isWrite && <dl>
                  <div><dt>下发字段</dt><dd>{summarizeRequested(entry.requested)}</dd></div>
                  <div><dt>下发前</dt><dd>{summarizeZones(entry.before)}</dd></div>
                  <div><dt>回读值</dt><dd>{summarizeZones(entry.after)}</dd></div>
                  <div><dt>核对</dt><dd>{entry.readbackVerified ? '目标字段与回读一致' : '目标字段未确认一致'}</dd></div>
                </dl>}
                {!isWrite && <dl>
                  <div><dt>读取结果</dt><dd>{summarizeZones(entry.after)}</dd></div>
                </dl>}
                <p className="g5-log__message">{entry.message}</p>
                {hex ? <details className="g5-log__snapshot"><summary>回读配置块（128 字节十六进制）</summary><code>{entry.snapshotAfter}</code></details> : entry.status === 'success' ? <span className="g5-log__mock">本次回读未附带配置块快照。</span> : null}
              </article>
            )
          })}
        </div>
        <details className="g5-log__raw"><summary>记录原文（JSON，可复制用于排查）</summary><textarea ref={textRef} readOnly value={json} aria-label="记录 JSON 原文" /></details>
      </section>
    </div>, document.body,
  )
}

export function ZonesPanel({ trial }: { trial: ZoneTrialController }) {
  const {
    active, supported, model, zones, evidence, metaReady, metaError, ready, zonesBusy, writing, draft, readAt, errors,
    changeCount, inferred, wirelessBlocked, feedback, readZones, setField, resetDraft, applyZones, logEntries, clearLog,
  } = trial
  const [targetId, setTargetId] = useState('')
  const [logOpen, setLogOpen] = useState(false)
  const device = useSession().device

  useEffect(() => { setTargetId('') }, [model, device?.id, active])
  useEffect(() => {
    if (zones.length === 0) return
    if (zones.some(zone => zone.id === targetId)) return
    setTargetId(zones.find(zone => zone.id === 'ambient')?.id ?? zones[0].id)
  }, [zones, targetId])

  if (!supported || !model) {
    return (
      <div className="power power--zones" data-model={model || undefined}>
        <div className="g5-console g5-console--unavailable" role="status">
          <div className="g5-console__unavailable-card">
            <span className="g5-console__alert-icon"><CircleAlert size={21} aria-hidden="true" /></span>
            <div>
              <strong>当前模块未提供 G5 灯条与侧灯控制</strong>
              <p>灯条试用仅用于凌豹 K98、MK75、K87、K75。K98Pro 和其他型号不在此处读写。</p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const activeZone = zones.find(zone => zone.id === targetId) ?? zones[0]
  const ordered = activeZone ? [...zones].sort((a, b) => (a.id === 'ambient' ? -1 : b.id === 'ambient' ? 1 : 0)) : []
  const targetIndex = Math.max(0, ordered.findIndex(zone => zone.id === activeZone?.id))
  const activeRange = (field: G5PowerFieldName) => activeZone?.fields[field]
  const values = activeZone ? draft[activeZone.id] : undefined
  const modeValue = values?.mode
  const modeRange = activeRange('mode') ?? EMPTY_RANGE
  const colorRange = activeRange('color')
  const colorValue = values?.color
  const modeAllowsColor = typeof modeValue === 'number' && modeValue >= 3
  const colorEnabled = !!colorRange && modeAllowsColor
  const busy = zonesBusy || writing
  const blockedTitle = wirelessBlocked ? '仅 USB 直连开放灯区读写' : undefined

  return (
    <div className="power power--zones" data-model={model} data-evidence={evidence || 'pending'} aria-label="灯条与侧灯设置">
      <div className="g5-console">
        <header className="g5-console__bar">
          <div className="g5-console__meta">
            <span className={`g5-chip${inferred ? ' is-inferred' : evidence === 'upstream' ? ' is-upstream' : ''}`}>{evidenceTitle(model, evidence)}</span>
            {ready && <span className="g5-readstamp">已读 {readAt}</span>}
            {ready && <span className={`g5-dirty${changeCount > 0 ? ' is-dirty' : ''}`}>{errors.length > 0 ? '有无效输入' : changeCount > 0 ? `已改 ${changeCount} 项 · 未下发` : '尚无改动'}</span>}
          </div>
          <div className="g5-console__tools">
            <button type="button" className="g5-btn g5-btn--read" onClick={() => void readZones()} disabled={busy || !device?.connected || wirelessBlocked || !metaReady} aria-busy={zonesBusy} title={blockedTitle || '从设备重新读取灯区及配置块快照'} aria-label={ready ? '重新读取灯区' : '读取当前灯区'}>
              <RefreshCw size={14} className={zonesBusy ? 'power__spin' : undefined} aria-hidden="true" />{zonesBusy ? '读取中…' : ready ? '重新读取' : '读取灯区'}
            </button>
            <button type="button" className="g5-btn g5-btn--log" onClick={() => setLogOpen(true)} aria-label="打开灯区下发记录" title="查看、复制或导出读取与下发记录">
              <ScrollText size={14} aria-hidden="true" />记录 <span className="g5-logcount">{logEntries.length}</span>
            </button>
          </div>
        </header>

        {metaError ? <div className="g5-console__message is-error" role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{metaError}</span></div> : !ready ? (
          <div className="g5-console__loading" role="status">{zonesBusy ? <><Loader2 size={20} className="power__spin" aria-hidden="true" /><span>正在读取当前灯区，不会先写入设备…</span></> : <><span className="g5-console__ok-icon"><Check size={18} aria-hidden="true" /></span><span>进入灯区后面板会自动读取一次；也可以点击右上角“读取灯区”。尚未读取时不会下发。</span></>}</div>
        ) : (
          <>
            <div className="g5-console__grid">
              <div className="editor-col g5-col g5-col--modes">
                <div className="editor-col__title g5-col__title">
                  <h3>{activeZone ? targetModeTitle(activeZone) : '灯区模式'}</h3>
                  {ordered.length > 1 ? (
                    <Segmented className="perkey-view-tabs strip-target-tabs" role="tablist" ariaLabel="灯条与侧灯" activeIndex={targetIndex} count={ordered.length}>
                      {ordered.map(zone => {
                        const activeTarget = zone.id === activeZone?.id
                        const label = targetShortName(zone)
                        return <button key={zone.id} type="button" role="tab" aria-selected={activeTarget} className={`segmented__btn${activeTarget ? ' is-active' : ''}`} onClick={() => setTargetId(zone.id)}>{label}</button>
                      })}
                    </Segmented>
                  ) : <span className="mini-pill g5-single-target">单组侧灯</span>}
                </div>
                <div className="effect-grid g5-mode-grid" role="group" aria-label={`${activeZone ? activeZone.label : ''} 灯光模式`}>
                  {G5_MODES.map(mode => {
                    const available = !!activeRange('mode') && mode.id >= modeRange.min && mode.id <= modeRange.max
                    const selected = available && modeValue === mode.id
                    const Icon = mode.Icon
                    return (
                      <button key={mode.id} type="button" className={`effect-btn g5-mode-card${selected ? ' is-active' : ''}`} disabled={!available || busy} aria-pressed={selected} title={available ? `${mode.desc} · 原始模式 ${mode.id}` : `${mode.label}：此灯区未开放`} onClick={() => { if (activeZone) setField(activeZone.id, 'mode', mode.id) }}>
                        <Icon size={15} strokeWidth={2} aria-hidden="true" /><span className="effect-btn__text">{mode.label}</span>
                      </button>
                    )
                  })}
                </div>
                {activeZone && <p className="g5-col__note">{activeZone.label} · {inferred ? '原始模式值 0–4，未核对实际灯效' : '原始模式值 0–4'}</p>}
              </div>

              <div className="editor-col g5-col g5-col--tune">
                <div className="editor-col__title g5-col__title"><h3>灯效参数</h3><span className="mini-pill g5-rawpill">{inferred ? '同代推定' : evidence === 'upstream' ? '上游档位' : '公开范围'}</span></div>
                <div className="tuning-stack g5-tuning">
                  <Stem label="亮度" field="brightness" range={activeRange('brightness')} value={values?.brightness} disabled={busy} onChange={value => { if (activeZone) setField(activeZone.id, 'brightness', value) }} />
                  <Stem label="速度" field="speed" range={activeRange('speed')} value={values?.speed} disabled={busy} onChange={value => { if (activeZone) setField(activeZone.id, 'speed', value) }} />
                </div>
              </div>

              <div className="editor-col g5-col g5-col--color">
                <div className="editor-col__title g5-col__title"><h3>颜色</h3>{!colorRange && <span className="mini-pill g5-rawpill">此灯区未开放</span>}</div>
                <div className={`strip-colors g5-colors${!colorEnabled || busy ? ' is-muted' : ''}`}>
                  <div className="strip-color-tray g5-color-tray" role="group" aria-label={`${activeZone?.label ?? ''} 颜色`}>
                    {G5_COLORS.map(color => {
                      const present = !!colorRange && color.id >= colorRange.min && color.id <= colorRange.max
                      const selected = present && colorValue === color.id
                      const unavailable = !colorEnabled || !present
                      const darkCheck = color.id === 3 || color.id === 5 || color.id === 6
                      return (
                        <button key={color.id} type="button" className={`strip-color-item g5-color-item${selected ? ' is-active' : ''}`} aria-label={color.name} aria-pressed={selected} disabled={unavailable || busy} title={!present ? `${color.name}：此灯区未开放` : !modeAllowsColor ? '流光/霓虹/关闭时不可调色；请先选常亮或呼吸' : `${color.name} · 原始颜色 ${color.id}`} onClick={() => { if (activeZone) setField(activeZone.id, 'color', color.id) }}>
                          <span className="strip-color-disc g5-color-disc" style={{ background: color.hex }} aria-hidden="true">{selected && <Check className="strip-color-check g5-color-check" size={13} strokeWidth={2.8} color={darkCheck ? '#18191a' : '#ffffff'} />}</span>
                          <span className="strip-color-name g5-color-name">{color.name}</span>
                        </button>
                      )
                    })}
                  </div>
                  <p className="g5-colors__hint">{!colorRange ? '此灯区只开放模式，颜色保持原值。' : !modeAllowsColor ? '选择“常亮”或“呼吸”后可点选颜色；当前颜色索引仍显示。' : '颜色为固件索引；预览仅作示意，实际灯珠颜色以设备为准。'}</p>
                </div>
              </div>
            </div>

            <footer className="g5-console__footer">
              <div className={`g5-console__message${feedback.tone === 'idle' ? ' is-note' : ` is-${feedback.tone}`}`} role={feedback.tone === 'error' ? 'alert' : 'status'}>
                {feedback.tone === 'loading' ? <Loader2 size={14} className="power__spin" aria-hidden="true" /> : feedback.tone === 'error' ? <CircleAlert size={14} aria-hidden="true" /> : feedback.tone === 'ok' ? <Check size={14} aria-hidden="true" /> : <span className="g5-console__hint-icon" aria-hidden="true">i</span>}
                <span>{feedback.tone === 'idle' ? (inferred ? evidenceDescription(model, evidence) : '调整仅更新预览，点“下发并回读”后写入所选字段并核对返回值。') : feedback.text}</span>
              </div>
              <div className="g5-console__actions">
                <button type="button" className="g5-btn g5-btn--reset" onClick={resetDraft} disabled={changeCount === 0 || busy} title="放弃未下发的草稿，恢复到最近一次读取/回读值">还原草稿</button>
                <button type="button" className="g5-btn g5-btn--apply" onClick={() => void applyZones()} disabled={!ready || busy || changeCount === 0 || errors.length > 0 || wirelessBlocked} aria-label="下发并回读" title={blockedTitle || inferred ? '直接试用此实验性映射并回读；记录会保留快照' : '写入所选灯区字段并回读核对'}>
                  {writing ? <Loader2 size={15} className="power__spin" aria-hidden="true" /> : null}{writing ? '下发回读中…' : changeCount > 0 ? `下发并回读 · ${changeCount} 项` : '下发并回读'}
                </button>
              </div>
            </footer>
          </>
        )}
      </div>
      {wirelessBlocked && <div className="g5-console__blocked" role="status"><CircleAlert size={13} aria-hidden="true" /><span>{model} 只开放 USB 直连灯区访问，当前连接不会读取或写入灯区。</span></div>}
      {logOpen && <ZoneLogDialog entries={logEntries} model={model} onClose={() => setLogOpen(false)} onClear={clearLog} />}
    </div>
  )
}
