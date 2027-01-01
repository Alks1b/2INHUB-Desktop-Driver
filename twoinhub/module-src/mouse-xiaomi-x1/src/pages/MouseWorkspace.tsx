import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  Crosshair,
  Gauge,
  Layers,
  Loader2,
  Mouse,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from 'lucide-react'

import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { defaultActionForSlot, isMacroTupleType, type MouseActionOption } from '@shared/bindings'
import type { MouseConfigPatch } from '@shared/config'
import {
  isMacroSendable,
  macroBindingsFromButtons,
  macroContentSignature,
  macroHardwareSyncIssues,
  macroTupleForMacro,
  macroTupleLabel,
  mergeImportedMacros,
  normalizeMacroBindingMap,
  normalizeMacroList,
  type MacroBindingMap,
  type MouseMacro,
} from '@shared/macros'
import { api } from '../shared/bridge'
import { MOUSE_APPEARANCES } from '../data/appearance'
import { applyExternalSnapshot, flushDebouncedPatch, refreshSnapshot, syncSnapshotSilently, useSession } from '../store/sessionStore'
import { errorMessage, toast } from '../store/toast'
import { ButtonsPage, type DraftOverride } from './ButtonsPage'
import { DpiPage, type DpiSubTab } from './DpiPage'
import { ParamsPage } from './ParamsPage'
import { DeviceInfoPage } from './DeviceInfoPage'
import { MacroPage } from './MacroPage'

type SectionId = 'dpi' | 'remap' | 'macro' | 'params' | 'device'

// 顶部五项主导航：DPI设置 → 按键指派 → 宏编辑 → 参数 → 鼠标设置。
// 原「性能」页的回报率 / LOD / 传感器开关已并入统一「参数」页，避免只有一项控制的拥挤页签。
// 图标口径与键盘底栏对齐：宏编辑 = Layers、设置 = Settings；
// 键盘的按键指派用 Keyboard（键盘本体图形），鼠标这边换成 Mouse 更贴切。
const SECTIONS: Array<{ id: SectionId; label: string; icon: typeof Gauge }> = [
  { id: 'dpi', label: 'DPI设置', icon: Crosshair },
  { id: 'remap', label: '按键指派', icon: Mouse },
  { id: 'macro', label: '宏编辑', icon: Layers },
  { id: 'params', label: '参数', icon: SlidersHorizontal },
  { id: 'device', label: '鼠标设置', icon: Settings },
]

// Section switch follows keyboard workspace language: preview stays static, the bottom
// editor card + mode bar animate (out 90ms -> lift in 400ms), side panels fade (90/210ms).
// Reduced motion switches instantly.
const PAGE_LEAVE_MS = 90
const PAGE_ENTER_MS = 420
// 鼠标设置页：预览先缩放再显示卡片；离开时卡片先切出，预览放大回共用尺寸后再挂载目标页。
// Keep SETTINGS_OUT_MS in sync with the 360ms preview zoom-out transition in mouse.css.
const SETTINGS_OUT_MS = 380
const ZOOM_FALLBACK_MS = 3200

type PagePhase = 'idle' | 'leaving' | 'entering' | 'zooming' | 'settings-out'

/** Stable signature of macro content (ignores `updatedAt` timestamps refreshed by persistence). */
function macroSignature(list: MouseMacro[]): string {
  return macroContentSignature(list)
}

export function MouseWorkspace() {
  const session = useSession()
  const [section, setSection] = useState<SectionId>('dpi')
  const [displaySection, setDisplaySection] = useState<SectionId>('dpi')
  const [pagePhase, setPagePhase] = useState<PagePhase>('idle')
  const [dpiSubTab, setDpiSubTab] = useState<DpiSubTab>('dpi')
  const [lightStageId, setLightStageId] = useState<number | null>(null)
  const [selectedButtonId, setSelectedButtonId] = useState<number>(1)
  const [overrides, setOverrides] = useState<Record<number, DraftOverride>>({})
  const [savingDraft, setSavingDraft] = useState(false)
  const [pendingProfile, setPendingProfile] = useState<number | null>(null)
  const [macros, setMacros] = useState<MouseMacro[]>([])
  const [savedMacros, setSavedMacros] = useState<MouseMacro[]>([])
  const [macrosLoaded, setMacrosLoaded] = useState(false)
  const [lastSyncedSignature, setLastSyncedSignature] = useState<string | null>(null)
  const [serverMacroBindings, setServerMacroBindings] = useState<MacroBindingMap>({})
  const [macroFocusId, setMacroFocusId] = useState<string | null>(null)
  const [writeChipDismissed, setWriteChipDismissed] = useState(false)
  const [skinIndex, setSkinIndex] = useState(0)
  const timersRef = useRef<number[]>([])
  const pendingSectionRef = useRef<SectionId>('dpi')
  const phaseRef = useRef<PagePhase>('idle')
  const displayRef = useRef<SectionId>('dpi')

  const config = session.config
  const busy = session.syncStatus === 'saving'
  const reading = session.syncStatus === 'loading'
  const dirtyCount = Object.keys(overrides).length
  const activeIndex = Math.max(0, SECTIONS.findIndex((item) => item.id === section))

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) window.clearTimeout(t)
    timersRef.current = []
  }, [])

  const later = useCallback((ms: number, run: () => void) => {
    const timer = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== timer)
      run()
    }, ms)
    timersRef.current.push(timer)
  }, [])

  function setPhase(phase: PagePhase) {
    phaseRef.current = phase
    setPagePhase(phase)
  }

  function showSection(next: SectionId) {
    displayRef.current = next
    setDisplaySection(next)
  }

  function finishEnter() {
    if (phaseRef.current !== 'entering') return
    if (pendingSectionRef.current !== displayRef.current) {
      clearTimers()
      beginLeave()
      return
    }
    setPhase('idle')
  }

  function startEnter() {
    setPhase('entering')
    later(PAGE_ENTER_MS, finishEnter)
  }

  function beginLeave() {
    setPhase('leaving')
    later(PAGE_LEAVE_MS, afterLeave)
  }

  function afterLeave() {
    if (phaseRef.current !== 'leaving') return
    const next = pendingSectionRef.current
    if (next === displayRef.current) {
      // 用户在切出动画期间又点回当前页：让卡片与边栏重新淡入。
      clearTimers()
      startEnter()
      return
    }
    clearTimers()
    const displayed = displayRef.current
    if (displayed === 'device') {
      // 设置页 → 其他页：卡片先切出，预览放大回共用尺寸后再挂载目标页。
      startSettingsZoomOut()
      return
    }
    showSection(next)
    if (next === 'device') {
      // 其他页 → 设置页：先挂载设置页预览从共用尺寸缩到设置尺寸，缩完再显示卡片。
      startZoomIn()
    } else {
      startEnter()
    }
  }

  function startZoomIn() {
    setPhase('zooming')
    later(ZOOM_FALLBACK_MS, handleZoomInEnd)
  }

  function handleZoomInEnd() {
    if (phaseRef.current !== 'zooming') return
    clearTimers()
    if (pendingSectionRef.current !== displayRef.current) {
      // 缩放途中又切走：设置页直接切到目标页（与键盘设置页逻辑一致）。
      const next = pendingSectionRef.current
      showSection(next)
      startEnter()
      return
    }
    startEnter()
  }

  function startSettingsZoomOut() {
    setPhase('settings-out')
    later(SETTINGS_OUT_MS, afterSettingsZoomOut)
  }

  function afterSettingsZoomOut() {
    if (phaseRef.current !== 'settings-out') return
    clearTimers()
    const next = pendingSectionRef.current
    const displayed = displayRef.current
    if (next === displayed) {
      // 放大途中又点回设置页：恢复卡片显示，预览回到设置尺寸。
      startEnter()
      return
    }
    showSection(next)
    startEnter()
  }

  useEffect(() => {
    pendingSectionRef.current = section
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      clearTimers()
      displayRef.current = section
      setDisplaySection(section)
      setPhase('idle')
      return
    }
    const phase = phaseRef.current
    if (phase === 'idle') {
      if (section === displayRef.current) return
      clearTimers()
      beginLeave()
      return
    }
    if (phase === 'leaving' || phase === 'settings-out') return
    if (phase === 'zooming') {
      if (section === displayRef.current) return
      clearTimers()
      const next = pendingSectionRef.current
      showSection(next)
      startEnter()
      return
    }
    if (phase === 'entering') {
      if (section === displayRef.current) return
      clearTimers()
      beginLeave()
    }
  }, [section])

  useEffect(() => () => clearTimers(), [clearTimers])

  // No manual refresh button: silently re-read hardware parameters when switching sections
  // (after flushing any debounced edit) and whenever the window regains focus/visibility.
  useEffect(() => {
    if (!session.ready || !session.config) return
    void flushDebouncedPatch().then(() => syncSnapshotSilently())
  }, [section, session.ready])

  useEffect(() => {
    const refreshOnDemand = () => {
      if (document.visibilityState === 'hidden' || phaseRef.current !== 'idle') return
      void syncSnapshotSilently()
    }
    window.addEventListener('focus', refreshOnDemand)
    document.addEventListener('visibilitychange', refreshOnDemand)
    return () => {
      window.removeEventListener('focus', refreshOnDemand)
      document.removeEventListener('visibilitychange', refreshOnDemand)
    }
  }, [])

  // Home appearance choice (device-scoped, persisted in the module config store + shell cache).
  useEffect(() => {
    const deviceId = session.deviceId
    if (!deviceId) return
    let cancelled = false
    try {
      const raw = localStorage.getItem(`twoinhub.home.skin.${deviceId}`)
      if (raw !== null) {
        const cached = Number(raw)
        if (Number.isInteger(cached) && cached >= 0 && cached < MOUSE_APPEARANCES.length) setSkinIndex(cached)
      }
    } catch {
      // ignore storage failures
    }
    void api.presentation
      .read(deviceId)
      .then((res) => {
        if (cancelled) return
        const idx = res?.skinIndex
        if (typeof idx === 'number' && idx >= 0 && idx < MOUSE_APPEARANCES.length) setSkinIndex(idx)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [session.deviceId])

  const handleSelectSkin = (index: number) => {
    const deviceId = session.deviceId
    if (!deviceId || index === skinIndex) return
    const item = MOUSE_APPEARANCES[index]
    if (!item) return
    setSkinIndex(index)
    try {
      localStorage.setItem(`twoinhub.home.skin.${deviceId}`, String(index))
    } catch {
      // ignore storage failures
    }
    window.dispatchEvent(
      new CustomEvent('twoinhub:home-skin', { detail: { deviceId, skinIndex: index } }),
    )
    void api.presentation.save(deviceId, index).catch(() => undefined)
    toast(`外观配色已切换为「${item.name}」，主页已同步`, 'success')
  }

  // Load the persisted macro library once on mount.
  useEffect(() => {
    let alive = true
    void api.macro
      .list()
      .then((res) => {
        if (!alive) return
        const list = normalizeMacroList(res.macros)
        setMacros(list)
        setSavedMacros(list)
        setLastSyncedSignature(res.lastSyncedSignature ?? null)
      })
      .catch(() => {
        if (alive) {
          setMacros(normalizeMacroList([]))
          setSavedMacros(normalizeMacroList([]))
        }
      })
      .finally(() => {
        if (alive) setMacrosLoaded(true)
      })
    void api.macro
      .readBindings()
      .then((res) => { if (alive) setServerMacroBindings(normalizeMacroBindingMap(res.bindings)) })
      .catch(() => undefined)
    return () => { alive = false }
  }, [])

  // Drop overrides that now match hardware truth after a successful write/read.
  useEffect(() => {
    if (!config) return
    setOverrides((prev) => {
      let changed = false
      const next = { ...prev }
      for (const [key, val] of Object.entries(prev)) {
        const hw = config.buttons.find((b) => b.buttonId === Number(key))
        if (hw && hw.type === val.type && hw.code === val.code && hw.param1 === val.param1 && hw.param2 === val.param2) {
          delete next[Number(key)]
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [config])

  // Macro dirty lives in Workspace so it survives section switches (component unmount/remount).
  const macroDirty = useMemo(() => macroSignature(macros) !== macroSignature(savedMacros), [macros, savedMacros])
  const macroSyncStatus: 'synced' | 'unsynced' | 'draft' = macroDirty
    ? 'draft'
    : lastSyncedSignature !== null && lastSyncedSignature === macroSignature(savedMacros)
      ? 'synced'
      : 'unsynced'


  const handleSyncMacros = async (): Promise<{ message?: string; skipped?: Array<{ id: string; reason: string }> }> => {
    await flushDebouncedPatch()
    // 以鼠标为准：读取设备宏表覆盖/同步到本机宏库（不再向鼠标写入）。
    const res = await api.macro.readDevice(session.deviceId ?? undefined)
    const saved = normalizeMacroList(res.macros)
    setMacros(saved)
    setSavedMacros(saved)
    applyExternalSnapshot(res.snapshot, '已从鼠标读取宏表并同步到本机')
    setLastSyncedSignature(res.lastSyncedSignature ?? null)
    void api.macro.readBindings().then((r) => setServerMacroBindings(normalizeMacroBindingMap(r.bindings))).catch(() => undefined)
    return { message: res.message, skipped: res.skipped }
  }

  // 本机宏库 → 鼠标：差分写入设备宏表（建槽/写名称与数据并读回校验）并更新已绑定按键触发方式。
  const handlePushMacros = async (): Promise<{ message?: string; skipped?: Array<{ id: string; reason: string }> }> => {
    await flushDebouncedPatch()
    const res = await api.macro.sync(macros, session.deviceId ?? undefined)
    const saved = normalizeMacroList(res.macros)
    setMacros(saved)
    setSavedMacros(saved)
    applyExternalSnapshot(res.snapshot, '宏表已同步到鼠标')
    setLastSyncedSignature(res.lastSyncedSignature ?? (res.skipped.length === 0 ? macroContentSignature(saved) : null))
    void api.macro.readBindings().then((r) => setServerMacroBindings(normalizeMacroBindingMap(r.bindings))).catch(() => undefined)
    return { message: res.message, skipped: res.skipped }
  }

  const handleDiscardMacros = () => {
    setMacros(savedMacros)
  }

  const handleDeleteMacro = async (macroId: string) => {
    const res = await api.macro.remove(macroId, session.deviceId ?? undefined)
    const saved = normalizeMacroList(res.macros)
    setMacros(saved)
    setSavedMacros(saved)
    setLastSyncedSignature(res.lastSyncedSignature ?? null)
    applyExternalSnapshot(res.snapshot, '宏已删除并清理硬件绑定')
    void api.macro.readBindings().then((r) => setServerMacroBindings(normalizeMacroBindingMap(r.bindings))).catch(() => undefined)
    return {
      allProfilesCount: res.cleared.allProfilesCount,
      currentProfileCount: res.cleared.currentProfileCount,
    }
  }

  const handleExportMacros = async (payload: { macros?: MouseMacro[]; macroId?: string }) => {
    const res = await api.macro.exportDialog(payload)
    if (res.canceled) return
    toast(res.filePath ? `已导出到 ${res.filePath}` : '宏已导出', 'success')
  }

  const handleImportMacros = async () => {
    const res = await api.macro.importDialog()
    if (res.canceled || res.macros.length === 0) return
    // Import into draft ONLY — never overwrite non-empty slots; mark dirty via macros != savedMacros.
    const { macros: next, touched, skipped } = mergeImportedMacros(macros, res.macros)
    if (touched.length === 0) {
      toast('没有可导入的空槽位（非空槽位不会被覆盖）', 'info', 3600)
      return
    }
    setMacros(next)
    if (touched.length > 0) setMacroFocusId(touched[0])
    if (next.some((m) => touched.includes(m.id) && m.entries.length > 0)) setSection('macro')
    const msg =
      skipped > 0
        ? `已导入 ${touched.length} 个宏到本机草稿（${skipped} 个因槽位已满跳过，仅本机，未写入鼠标）`
        : '已导入到本机草稿（仅本机，未写入鼠标）'
    toast(msg, 'info', 4200)
  }

  // Unified button draft staging (both regular actions and hardware macro tuples live in `overrides`).
  const handleStageAction = (buttonId: number, option: MouseActionOption) => {
    if (!config) return
    const hw = config.buttons.find((b) => b.buttonId === buttonId)
    setOverrides((prev) => {
      const next = { ...prev }
      if (hw && hw.type === option.type && hw.code === option.code && hw.param1 === option.param1 && hw.param2 === option.param2) {
        delete next[buttonId]
      } else {
        next[buttonId] = { type: option.type, code: option.code, param1: option.param1, param2: option.param2, label: option.label }
      }
      return next
    })
  }

  const handleStageMacro = (buttonId: number, macro: MouseMacro) => {
    if (!config) return
    if (macro.entries.length === 0 || !isMacroSendable(macro) || macroHardwareSyncIssues(macro).length > 0) {
      toast('该宏不可绑定到鼠标：请先完善动作（空宏/不可发送动作不能写入设备）', 'info', 3600)
      return
    }
    const tuple = macroTupleForMacro(macro)
    if (!tuple) return
    const label = macroTupleLabel(tuple.type, tuple.code, tuple.param1, tuple.param2, macros)
    const hw = config.buttons.find((b) => b.buttonId === buttonId)
    setOverrides((prev) => {
      const next = { ...prev }
      if (hw && hw.type === tuple.type && hw.code === tuple.code && hw.param1 === tuple.param1 && hw.param2 === tuple.param2) {
        delete next[buttonId]
      } else {
        next[buttonId] = { ...tuple, label }
      }
      return next
    })
    toast(`已将「${label}」加入按键草稿，点击「保存」后写入鼠标`, 'info', 2600)
  }

  const handleStageDefaults = () => {
    if (!config) return
    const next: Record<number, DraftOverride> = {}
    for (const slot of [1, 2, 3, 4, 5, 11]) {
      const def = defaultActionForSlot(slot)
      const hw = config.buttons.find((b) => b.buttonId === slot)
      if (!hw || hw.type !== def.type || hw.code !== def.code || hw.param1 !== def.param1 || hw.param2 !== def.param2) {
        next[slot] = { type: def.type, code: def.code, param1: def.param1, param2: def.param2, label: def.label }
      }
    }
    setOverrides(next)
    toast('已载入默认按键草稿（含清除本地草稿宏绑定），点击「保存」写入鼠标', 'info', 3400)
  }

  const handleSaveDraft = async () => {
    if (!config || dirtyCount === 0) return
    setSavingDraft(true)
    try {
      await flushDebouncedPatch()
      const submitted = { ...overrides }
      const buttons = Object.entries(submitted).map(([key, o]) => ({
        buttonId: Number(key),
        type: o.type,
        code: o.code,
        param1: o.param1,
        param2: o.param2,
      }))
      if (buttons.length === 0) {
        setOverrides({})
        return
      }
      const patch: MouseConfigPatch = { buttons }
      const snapshot = await api.mouse.applyParams(patch, session.deviceId ?? undefined)
      applyExternalSnapshot(snapshot, '按键设置已保存到鼠标')
      setOverrides((prev) => {
        const next = { ...prev }
        for (const k of Object.keys(submitted)) delete next[Number(k)]
        return next
      })
      void api.macro.readBindings().then((r) => setServerMacroBindings(normalizeMacroBindingMap(r.bindings))).catch(() => undefined)
      toast('按键与宏指派已写入鼠标', 'success')
    } catch (error) {
      toast(`保存按键失败：${errorMessage(error)}`, 'error', 4800)
      // Re-read hardware truth so saved entries drop cleanly while unsaved drafts remain editable.
      void refreshSnapshot()
    } finally {
      setSavingDraft(false)
    }
  }

  // Existing onboard profile switch flow (unchanged logic + awaited debounce flush).
  const performProfileSwitch = async (pid: number) => {
    await flushDebouncedPatch()
    setSavingDraft(true)
    try {
      const snapshot = await api.mouse.setProfile(pid)
      applyExternalSnapshot(snapshot, `已切换到配置文件 ${pid}`)
      setOverrides({})
      void api.macro.readBindings().then((r) => setServerMacroBindings(normalizeMacroBindingMap(r.bindings))).catch(() => undefined)
      toast(`已切换到板载配置文件 ${pid}`, 'success')
    } catch (error) {
      toast(`切换配置档失败：${error instanceof Error ? error.message : String(error)}`, 'error', 3600)
    } finally {
      setSavingDraft(false)
    }
  }

  const handleRequestProfile = (pid: number) => {
    if (!config || pid === config.profileId) return
    if (dirtyCount > 0) {
      setPendingProfile(pid)
      return
    }
    void performProfileSwitch(pid)
  }

  const handleResetButtonsDevice = async () => {
    try {
      const snapshot = await api.mouse.resetButtons(session.deviceId ?? undefined)
      applyExternalSnapshot(snapshot, '已删除其他板载档并重置板载 1')
      setOverrides({})
      toast('已删除其他板载档，并把板载 1 重置为出厂默认', 'success')
    } catch (error) {
      toast(`恢复出厂设置失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    }
  }

  const handleResetCurrentProfile = async () => {
    try {
      const snapshot = await api.mouse.resetCurrentProfile(session.deviceId ?? undefined)
      applyExternalSnapshot(snapshot, '当前档位已恢复出厂默认')
      setOverrides({})
      toast('当前档位已恢复出厂默认（档位名称保留）', 'success')
    } catch (error) {
      toast(`重置当前档位失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    }
  }

  const deviceMeta = useMemo(() => {
    const dev = session.devices.find((d) => d.id === session.deviceId) ?? session.devices[0]
    return dev ? { model: dev.model, vendorId: dev.vendorId, productId: dev.productId } : null
  }, [session.devices, session.deviceId])

  // Live current-profile macro bindings (draft-aware) merged with server hardware map for other profiles.
  const liveMacroBindings = useMemo(() => {
    if (!config) return serverMacroBindings
    const effectiveButtons = config.buttons.map((b) => {
      const o = overrides[b.buttonId]
      return o ? { ...b, type: o.type, code: o.code, param1: o.param1, param2: o.param2 } : b
    })
    return {
      ...serverMacroBindings,
      [String(config.profileId)]: macroBindingsFromButtons(config.profileId, effectiveButtons),
    }
  }, [config, overrides, serverMacroBindings])

  // Live draft labels reflect macro renames/trigger edits immediately.
  const displayOverrides = useMemo(() => {
    const out: Record<number, DraftOverride> = {}
    for (const [k, o] of Object.entries(overrides)) {
      if (isMacroTupleType(o.type)) {
        out[Number(k)] = { ...o, label: macroTupleLabel(o.type, o.code, o.param1, o.param2, macros) }
      } else {
        out[Number(k)] = o
      }
    }
    return out
  }, [overrides, macros])

  if (!config) {
    return (
      <div className="mouse-root workspace">
        <div className="home-state">
          <div className="home-state__card">
            <div className="home-state__title">无法读取小米鼠标 X1 参数</div>
            <div className="home-state__desc">{session.error || session.syncMessage || '请检查连接后重试'}</div>
            <button type="button" className="mouse-btn mouse-btn--primary" onClick={() => void refreshSnapshot()}>
              <RefreshCw size={14} /> 重新读取
            </button>
          </div>
        </div>
      </div>
    )
  }

  const showWriteChip =
    !writeChipDismissed &&
    (session.syncStatus === 'saving' || session.syncStatus === 'loading' || session.syncStatus === 'error')
  const writeChipText =
    session.syncStatus === 'saving' ? '写入中…' : session.syncStatus === 'loading' ? '读取中…' : '同步失败'

  return (
    <div
      className={`mouse-root workspace${reading ? ' is-reading' : ''}`}
      data-testid="mouse-x1-workspace"
      data-transport={session.devices[0]?.transport ?? ''}
    >
      <div className="mouse-preview-overlay">
        {showWriteChip && (
          <div className="mouse-overlay-left">
            <div
              className={`mouse-write-chip is-${session.syncStatus}`}
              data-testid="mouse-write-chip"
              role={session.syncStatus === 'error' ? 'alert' : 'status'}
              title={session.syncMessage || writeChipText}
            >
              {session.syncStatus === 'error' ? (
                <TriangleAlert size={12} aria-hidden="true" />
              ) : (
                <Loader2 size={12} className="mouse-status-spin" aria-hidden="true" />
              )}
              <span>{writeChipText}</span>
              {session.syncStatus === 'error' && (
                <button type="button" className="mouse-write-chip__close" aria-label="关闭错误提示" onClick={() => setWriteChipDismissed(true)}>
                  <X size={11} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div key={displaySection} className={`mouse-page mouse-page--${pagePhase}`}>
        {displaySection === 'dpi' && (
          <DpiPage
            config={config}
            subTab={dpiSubTab}
            onSubTabChange={setDpiSubTab}
            lightStageId={lightStageId ?? config.activeStageId}
            onLightStageChange={setLightStageId}
            busy={busy}
          />
        )}
        {displaySection === 'remap' && (
          <ButtonsPage
            config={config}
            overrides={displayOverrides}
            selectedButtonId={selectedButtonId}
            onSelectButton={setSelectedButtonId}
            onStageAction={handleStageAction}
            onStageMacro={handleStageMacro}
            onStageDefaults={handleStageDefaults}
            macros={macros}
            macroBindings={liveMacroBindings}
            onOpenMacroTab={(macroId) => {
              if (macroId) setMacroFocusId(macroId)
              setSection('macro')
            }}
            onClearDraft={() => setOverrides({})}
            onSaveDraft={handleSaveDraft}
            onRequestProfile={handleRequestProfile}
            savingDraft={savingDraft}
          />
        )}
        {displaySection === 'macro' && (
          <MacroPage
            config={config}
            macros={macros}
            macrosLoaded={macrosLoaded}
            macroBindings={liveMacroBindings}
            macroDirty={macroDirty}
            macroSyncStatus={macroSyncStatus}
            focusMacroId={macroFocusId}
            onFocusMacroHandled={() => setMacroFocusId(null)}
            onMacrosChange={setMacros}
            onDiscardMacros={handleDiscardMacros}
            onSyncMacros={handleSyncMacros}
            onPushMacros={handlePushMacros}
            onDeleteMacro={handleDeleteMacro}
            onExport={handleExportMacros}
            onImport={handleImportMacros}
          />
        )}
        {displaySection === 'params' && (
          <ParamsPage
            config={config}
            syncStatus={session.syncStatus}
          />
        )}
        {displaySection === 'device' && (
          <DeviceInfoPage
            deviceName="小米鼠标 X1"
            config={config}
            link={session.link}
            deviceMeta={deviceMeta}
            skinIndex={skinIndex}
            onSelectSkin={handleSelectSkin}
            onRefresh={() => void refreshSnapshot()}
            onResetButtonsDevice={handleResetButtonsDevice}
            onResetCurrentProfile={handleResetCurrentProfile}
            zoomIn={pagePhase === 'zooming'}
            onZoomInEnd={handleZoomInEnd}
            busy={busy}
          />
        )}
      </div>

      <footer className="mouse-bottom ws-bottom">
        <nav
          className="mouse-nav ws-bottom__nav"
          aria-label="鼠标配置分区"
          style={{ '--mouse-nav-index': activeIndex } as CSSProperties}
        >
          <span className="mouse-nav__thumb ws-bottom__thumb" aria-hidden="true" />
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`mouse-tab${section === id ? ' is-active' : ''}`}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => {
                if (session.syncStatus === 'error') setWriteChipDismissed(false)
                setSection(id)
              }}
            >
              <Icon size={15} strokeWidth={2} />
              {label}
            </button>
          ))}
        </nav>
      </footer>

      <ConfirmDialog
        open={pendingProfile !== null}
        title="放弃未保存的按键修改？"
        message="当前有尚未写入鼠标的按键草稿，切换板载配置档将丢弃这些本地修改。"
        confirmLabel="放弃并切换"
        onConfirm={() => {
          const pid = pendingProfile
          setPendingProfile(null)
          if (pid !== null) void performProfileSwitch(pid)
        }}
        onCancel={() => setPendingProfile(null)}
      />
    </div>
  )
}
