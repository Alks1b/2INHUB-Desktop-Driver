import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent as ReactDragEvent } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  Eraser,
  GripVertical,
  Keyboard,
  ListPlus,
  Move,
  MousePointer2,
  Play,
  Plus,
  Repeat,
  Pencil,
  Route,
  Square,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react'

import { FadeModal } from '@/components/ui/FadeModal'
import { SelectMenu } from '@/components/ui/SelectMenu'
import { Tooltip } from '@/components/ui/Tooltip'
import {
  MACRO_ENTRIES_MAX,
  MACRO_MOVE_WIRE_DELAY_MS,
  MACRO_NAME_MAX_LENGTH,
  MACRO_PLAY_MODES,
  MACRO_SLOT_LIMIT,
  MOUSE_ENTRY_KEYS,
  clampMacroCount,
  clampMacroDelay,
  clampMacroMoveDistance,
  createMacroSlots,
  isMacroMoveEntry,
  keyNameFromCode,
  macroDisplayName,
  macroEntryDisplayLabel,
  macroHardwareSyncIssues,
  macroMoveDirection,
  macroMoveFromDirection,
  macroMoveKey,
  macroSlotIndex,
  macroSpaceUsage,
  macroStepKeyUsage,
  macroSummary,
  macroTriggerLabel,
  macroUiMode,
  mouseButtonNameFromCode,
  validateMacroEntries,
  type MacroBindingMap,
  type MacroEntry,
  type MacroMove,
  type MacroMoveDirection,
  type MacroPlayMode,
  type MouseMacro,
} from '@shared/macros'
import { profileDisplayNo, type MouseParams } from '@shared/config'
import { api, type MacroBindingUsage } from '../shared/bridge'
import { errorMessage, toast } from '../store/toast'
import { MousePair } from '../components/MousePair'
import { MacroSpaceBar } from '../components/MacroSpaceBar'

/**
 * 宏管理页（Xiaomi X1）—— 结构与交互直接对齐键盘模块的宏编辑页：
 * 上方鼠标预览 + 右侧浮窗预览控制（试放 / 循环 / 轨迹 / 状态 / 进度）；
 * 下方 272px 编辑卡：左 268px 宏列表（固定 24 槽 M1..M24 → 宏 1..宏 24，空槽显示为占位，
 * 不写设备、不占空间、不可绑定，点选后可录制/编辑），
 * 右侧宏编辑（开始录制 / 清空 → 播放方式分段 + 次数 + 绑定状态 → 横向动作卡片 →
 * 底部 +按键 / +鼠标 / 状态 / 从鼠标同步 / 同步到鼠标）。
 * 宏库持久化在模块 state.json；「从鼠标同步」读取设备宏表以鼠标为准覆盖本机，「同步到鼠标」把本机宏库差分写入设备并读回校验。
 */

/** Mouse macro action → X1 preview slot for highlight (left=1, right=2, middle=3, back=4, forward=5). */
function mouseKeyToSlot(key: string): number | null {
  switch (key) {
    case '左键':
      return 1
    case '右键':
      return 2
    case '中键':
      return 3
    case '后退':
      return 4
    case '前进':
      return 5
    default:
      return null
  }
}

let entrySeq = 0
function nextEntryId(prefix: string): string {
  entrySeq += 1
  return `${prefix}-${Date.now().toString(36)}-${entrySeq}`
}

type PreviewLive = {
  kind: 'key' | 'mouse' | 'move'
  label: string
  isDown: boolean
  tick?: number
}

const MOVE_DIRECTIONS: Array<{ id: MacroMoveDirection; label: string; icon: typeof ArrowUp }> = [
  { id: 'up', label: '上移', icon: ArrowUp },
  { id: 'down', label: '下移', icon: ArrowDown },
  { id: 'left', label: '左移', icon: ArrowLeft },
  { id: 'right', label: '右移', icon: ArrowRight },
]

export interface MacroPageProps {
  config: MouseParams
  macros: MouseMacro[]
  macrosLoaded: boolean
  macroBindings?: MacroBindingMap
  macroDirty?: boolean
  macroSyncStatus?: 'synced' | 'unsynced' | 'draft'
  focusMacroId?: string | null
  onFocusMacroHandled?: () => void
  onMacrosChange: (next: MouseMacro[]) => void
  onDiscardMacros: () => void
  onSyncMacros: () => Promise<{ message?: string; skipped?: Array<{ id: string; reason: string }> }>
  /** 本机宏库 → 鼠标：差分写入设备宏表并读回校验。 */
  onPushMacros: () => Promise<{ message?: string; skipped?: Array<{ id: string; reason: string }> }>
  onDeleteMacro: (macroId: string) => Promise<{ allProfilesCount: number; currentProfileCount: number }>
  onExport: (payload: { macros?: MouseMacro[]; macroId?: string }) => Promise<void>

  onImport: () => Promise<void>
}

export function MacroPage({
  config,
  macros,
  macrosLoaded,
  macroBindings = {},
  macroDirty = false,
  macroSyncStatus = 'unsynced',
  focusMacroId = null,
  onFocusMacroHandled,
  onMacrosChange,
  onDiscardMacros,
  onSyncMacros,
  onPushMacros,
  onDeleteMacro,
  onExport,
  onImport,
}: MacroPageProps) {
  const slots = useMemo(() => createMacroSlots(macros), [macros])
  /** Occupied slots of the fixed 24-slot library (empty placeholders are shown but not counted). */
  const usedSlots = useMemo(() => macroSpaceUsage(slots).slots, [slots])
  const [activeId, setActiveId] = useState<string>(() => {
    if (focusMacroId && slots.some((m) => m.id === focusMacroId)) return focusMacroId
    return slots[0]?.id ?? 'M1'
  })
  const [recording, setRecording] = useState(false)
  const [capturingEntryId, setCapturingEntryId] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [dragEntryId, setDragEntryId] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<{ id: string; after: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const dirty = macroDirty
  const [macroDialog, setMacroDialog] = useState<null | {
    mode: 'rename' | 'delete'
    macroId: string
    value: string
  }>(null)
  const [deleteUsage, setDeleteUsage] = useState<MacroBindingUsage | null>(null)
  const [moveValues, setMoveValues] = useState<Record<MacroMoveDirection, string>>({
    up: '1',
    down: '1',
    left: '1',
    right: '1',
  })

  // 宏预览（纯本地演示，不影响设备）
  const [playing, setPlaying] = useState(false)
  const [playStep, setPlayStep] = useState(-1)
  const [playTotal, setPlayTotal] = useState(0)
  const [playCurrent, setPlayCurrent] = useState<PreviewLive | null>(null)
  const [playDownIds, setPlayDownIds] = useState<number[]>([])
  const [, setPlayFlashIds] = useState<number[]>([])
  const [loopPlayback, setLoopPlayback] = useState(false)
  const [showTrail, setShowTrail] = useState(true)
  const [recordDownIds, setRecordDownIds] = useState<number[]>([])
  const [recordLive, setRecordLive] = useState<PreviewLive | null>(null)

  const activeMacro = slots.find((item) => item.id === activeId) ?? slots[0]
  const activeMacroRef = useRef<string>(activeMacro?.id ?? 'M1')
  activeMacroRef.current = activeMacro?.id ?? 'M1'
  const macrosRef = useRef<MouseMacro[]>(slots)
  macrosRef.current = slots
  const recordingRef = useRef(recording)
  recordingRef.current = recording
  const playingRef = useRef(playing)
  playingRef.current = playing
  const locked = recording || playing
  const loopRef = useRef(loopPlayback)
  loopRef.current = loopPlayback
  const captureRef = useRef<string | null>(null)
  captureRef.current = capturingEntryId
  const entriesListRef = useRef<HTMLDivElement | null>(null)
  const revealEntriesEndRef = useRef(false)
  const dragEntryRef = useRef<string | null>(null)
  const dragOverRef = useRef<{ id: string; after: boolean } | null>(null)
  const recordDownRef = useRef<Set<number>>(new Set())
  const recordClockRef = useRef(0)
  const recordTickRef = useRef(0)
  const playTokenRef = useRef(0)
  const playTimersRef = useRef<Set<number>>(new Set())
  const nameRef = useRef<HTMLSpanElement | null>(null)

  const boundCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const perButton of Object.values(macroBindings)) {
      for (const binding of Object.values(perButton)) {
        counts[binding.macroId] = (counts[binding.macroId] ?? 0) + 1
      }
    }
    return counts
  }, [macroBindings])

  const currentBoundCounts = useMemo(() => {
    const out: Record<string, number> = {}
    const per = macroBindings[String(config.profileId)] ?? {}
    for (const binding of Object.values(per)) {
      out[binding.macroId] = (out[binding.macroId] ?? 0) + 1
    }
    return out
  }, [macroBindings, config.profileId])

  // Focus a macro opened from the remap page's "edit" tile.
  useEffect(() => {
    if (!focusMacroId) return
    if (slots.some((m) => m.id === focusMacroId)) setActiveId(focusMacroId)
    onFocusMacroHandled?.()
  }, [focusMacroId, slots, onFocusMacroHandled])

  const clearDragState = useCallback(() => {
    dragEntryRef.current = null
    dragOverRef.current = null
    setDragEntryId(null)
    setDragOver(null)
  }, [])

  const stopPlayback = useCallback(() => {
    playTokenRef.current += 1
    for (const id of playTimersRef.current) window.clearTimeout(id)
    playTimersRef.current.clear()
    playingRef.current = false
    setPlaying(false)
    setPlayStep(-1)
    setPlayCurrent(null)
    setPlayDownIds([])
    setPlayFlashIds([])
  }, [])

  const stopRecording = useCallback(() => {
    if (!recordingRef.current && !captureRef.current) return
    recordingRef.current = false
    captureRef.current = null
    recordDownRef.current.clear()
    setRecording(false)
    setCapturingEntryId(null)
    setRecordDownIds([])
    setRecordLive(null)
  }, [])

  useEffect(() => {
    return () => {
      recordingRef.current = false
      captureRef.current = null
      playTokenRef.current += 1
      for (const id of playTimersRef.current) window.clearTimeout(id)
      playTimersRef.current.clear()
    }
  }, [])

  const updateMacro = useCallback(
    (macroId: string, updater: (macro: MouseMacro) => MouseMacro) => {
      const base = macrosRef.current
      const next = base.map((m) => (m.id === macroId ? { ...updater(m), updatedAt: Date.now() } : m))
      macrosRef.current = next
      onMacrosChange(next)
    },
    [onMacrosChange],
  )

  const updateActiveMacro = useCallback(
    (updater: (macro: MouseMacro) => MouseMacro) => {
      const id = activeMacroRef.current
      updateMacro(id, updater)
    },
    [updateMacro],
  )

  const patchMacroTrigger = (trigger: { playMode: MacroPlayMode; count: number }) => {
    updateActiveMacro((macro) => ({ ...macro, playMode: trigger.playMode, count: trigger.count }))
  }

  /** 设备驱动 release ways: 正常 keeps count 1; 播放完指定次数后停止 uses type 4 + repeat count (min 2, 1 would read back as 正常). */
  const applyPlayMode = (option: (typeof MACRO_PLAY_MODES)[number]) => {
    if (option.key === 'normal') {
      patchMacroTrigger({ playMode: 1, count: 1 })
      return
    }
    if (option.key === 'repeat') {
      const ui = macroUiMode(activeMacro)
      patchMacroTrigger({ playMode: 1, count: ui === 'repeat' ? clampMacroCount(activeMacro.count) : 2 })
      return
    }
    patchMacroTrigger({ playMode: option.value, count: 1 })
  }

  // Keep horizontal scroll at left when switching macros; reveal end when appending.
  useEffect(() => {
    const el = entriesListRef.current
    if (el) el.scrollLeft = 0
  }, [activeId])

  useEffect(() => {
    if (!revealEntriesEndRef.current) return
    revealEntriesEndRef.current = false
    const el = entriesListRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [activeMacro?.entries.length])

  const inspectLiveKey = `${recording ? 'rec' : playing ? 'play' : 'idle'}`

  const appendRecorded = useCallback(
    (key: string, isDown: boolean, isMouse: boolean) => {
      const now = performance.now()
      const delay = Math.max(0, Math.min(60000, Math.round(now - recordClockRef.current)))
      recordClockRef.current = now
      const entry: MacroEntry = {
        id: nextEntryId(activeMacroRef.current.toLowerCase()),
        key,
        isDown,
        isMouse,
        delayMs: delay,
      }
      revealEntriesEndRef.current = true
      const base = macrosRef.current
      const macroId = activeMacroRef.current
      const cur = base.find((m) => m.id === macroId)
      if (cur && cur.entries.length >= MACRO_ENTRIES_MAX) {
        stopRecording()
        setStatus(`已达到单宏 ${MACRO_ENTRIES_MAX} 动作上限，已自动停止录制`)
        toast(`已达到单宏 ${MACRO_ENTRIES_MAX} 个动作上限，已自动停止录制`, 'info', 3600)
        return
      }
      const next = base.map((m) => {
        if (m.id !== macroId) return m
        return { ...m, entries: [...m.entries, entry], updatedAt: Date.now() }
      })
      macrosRef.current = next
      onMacrosChange(next)
      if (cur && cur.entries.length + 1 >= MACRO_ENTRIES_MAX) {
        stopRecording()
        setStatus(`已达到单宏 ${MACRO_ENTRIES_MAX} 动作上限，已自动停止录制`)
        toast(`录制已满 ${MACRO_ENTRIES_MAX} 个动作，已自动停止录制`, 'info', 3600)
      }
    },
    [onMacrosChange, stopRecording],
  )

  const pushRecordLive = useCallback((next: Omit<PreviewLive, 'tick'>) => {
    recordTickRef.current += 1
    setRecordLive({ ...next, tick: recordTickRef.current })
  }, [])

  const applyCapturedKey = useCallback(
    (name: string, isMouse: boolean) => {
      const entryId = captureRef.current
      if (!entryId) return
      captureRef.current = null
      setCapturingEntryId(null)
      if (playingRef.current) stopPlayback()
      updateActiveMacro((macro) => ({
        ...macro,
        entries: macro.entries.map((entry) =>
          entry.id === entryId ? { ...entry, key: name, isMouse } : entry,
        ),
      }))
      setStatus(`已设置按键：${name}`)
    },
    [stopPlayback, updateActiveMacro],
  )

  const recordCapturedEntry = useCallback(
    (key: string, isDown: boolean, isMouse: boolean) => {
      if (isMouse) {
        pushRecordLive({ kind: 'mouse', label: key, isDown })
        const slot = mouseKeyToSlot(key)
        if (slot !== null) {
          if (isDown) recordDownRef.current.add(slot)
          else recordDownRef.current.delete(slot)
          setRecordDownIds([...recordDownRef.current])
        }
        appendRecorded(key, isDown, true)
        return
      }
      pushRecordLive({ kind: 'key', label: key, isDown })
      appendRecorded(key, isDown, false)
    },
    [appendRecorded, pushRecordLive],
  )

  const toggleRecord = () => {
    if (recording) {
      stopRecording()
      setStatus('录制已停止')
      return
    }
    if (playingRef.current) return
    stopPlayback()
    clearDragState()
    captureRef.current = null
    setCapturingEntryId(null)
    recordDownRef.current.clear()
    setRecordDownIds([])
    setRecordLive(null)
    recordTickRef.current = 0
    recordClockRef.current = performance.now()
    recordingRef.current = true
    setRecording(true)
    setStatus('正在录制，按键盘或鼠标按键记录动作（Esc 停止）')
  }

  // Window capture for recording / single-step key capture. While recording, the whole
  // window is a capture surface: mouse buttons/wheel are recorded and UI interaction is
  // suppressed, except the stop-record button (and Esc) which ends recording.
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null
      return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))
    }
    const isRecordStopControl = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null
      return Boolean(el?.closest?.('[data-macro-record]'))
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return
      if (event.key === 'Escape') {
        if (captureRef.current) {
          captureRef.current = null
          setCapturingEntryId(null)
          event.preventDefault()
          return
        }
        if (recordingRef.current) {
          stopRecording()
          setStatus('录制已停止')
          event.preventDefault()
          return
        }
        return
      }
      const keyName = keyNameFromCode(event.code)
      if (!keyName) return
      if (captureRef.current) {
        event.preventDefault()
        applyCapturedKey(keyName, false)
        return
      }
      if (!recordingRef.current || event.repeat) return
      event.preventDefault()
      recordCapturedEntry(keyName, true, false)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      const keyName = keyNameFromCode(event.code)
      if (!keyName) return
      if (captureRef.current) return
      if (!recordingRef.current || isTypingTarget(event.target)) return
      recordCapturedEntry(keyName, false, false)
    }
    const onMouseDown = (event: MouseEvent) => {
      if (captureRef.current || !recordingRef.current || isRecordStopControl(event.target)) return
      const name = mouseButtonNameFromCode(event.button)
      if (!name) return
      event.preventDefault()
      event.stopPropagation()
      recordCapturedEntry(name, true, true)
    }
    const onMouseUp = (event: MouseEvent) => {
      if (captureRef.current || !recordingRef.current || isRecordStopControl(event.target)) return
      const name = mouseButtonNameFromCode(event.button)
      if (!name) return
      event.preventDefault()
      event.stopPropagation()
      recordCapturedEntry(name, false, true)
    }
    const onWheel = (event: WheelEvent) => {
      if (captureRef.current || !recordingRef.current || isRecordStopControl(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      recordCapturedEntry(event.deltaY < 0 ? '滚轮向上' : '滚轮向下', true, true)
    }
    const onClickBlocked = (event: MouseEvent) => {
      if (!recordingRef.current || isRecordStopControl(event.target)) return
      event.preventDefault()
      event.stopPropagation()
    }
    const onContextMenu = (event: MouseEvent) => {
      if (!recordingRef.current) return
      event.preventDefault()
      event.stopPropagation()
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('mouseup', onMouseUp, true)
    window.addEventListener('click', onClickBlocked, true)
    window.addEventListener('auxclick', onClickBlocked, true)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('mouseup', onMouseUp, true)
      window.removeEventListener('click', onClickBlocked, true)
      window.removeEventListener('auxclick', onClickBlocked, true)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('wheel', onWheel, true)
    }
  }, [applyCapturedKey, recordCapturedEntry, stopRecording])

  const selectMacro = (macroId: string) => {
    if (macroId === activeMacroRef.current) return
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)
    setActiveId(macroId)
    setStatus('')
  }

  const addEntry = (
    key: string,
    isMouse: boolean,
    isDown = true,
    delayMs = 100,
    move?: MacroMove,
  ): MacroEntry | null => {
    const macroId = activeMacroRef.current
    const macro = macrosRef.current.find((m) => m.id === macroId)
    if (!macro) return null
    if (macro.entries.length >= MACRO_ENTRIES_MAX) {
      const msg = `单个宏最多 ${MACRO_ENTRIES_MAX} 个动作`
      setStatus(msg)
      toast(msg, 'info')
      return null
    }
    if (playingRef.current) stopPlayback()
    const entry: MacroEntry = {
      id: nextEntryId(macroId.toLowerCase()),
      key,
      isDown,
      isMouse,
      delayMs: clampMacroDelay(delayMs),
      ...(move ? { move } : {}),
    }
    revealEntriesEndRef.current = true
    updateMacro(macroId, (m) => ({ ...m, entries: [...m.entries, entry] }))
    return entry
  }

  const updateEntry = (entryId: string, patch: Partial<MacroEntry>) => {
    if (playingRef.current) stopPlayback()
    updateActiveMacro((macro) => ({
      ...macro,
      entries: macro.entries.map((entry) => (entry.id === entryId ? { ...entry, ...patch } : entry)),
    }))
  }

  const deleteEntry = (entryId: string) => {
    if (playingRef.current) stopPlayback()
    updateActiveMacro((macro) => ({
      ...macro,
      entries: macro.entries.filter((entry) => entry.id !== entryId),
    }))
  }

  const clearEntries = () => {
    if (locked) return
    captureRef.current = null
    setCapturingEntryId(null)
    updateActiveMacro((macro) => ({ ...macro, entries: [] }))
    setStatus(`已清空「${macroDisplayName(activeMacro)}」`)
  }

  const addKeyboardAction = () => {
    if (locked) return
    const entry = addEntry('A', false, false, 40)
    if (!entry) return
    captureRef.current = entry.id
    setCapturingEntryId(entry.id)
    setStatus('按下键盘上要使用的键')
  }

  const addMouseAction = () => {
    if (locked) return
    addEntry('左键', true, true, 40)
    setStatus('已添加鼠标动作')
  }

  const setMoveValue = (direction: MacroMoveDirection, raw: string) => {
    setMoveValues((prev) => ({ ...prev, [direction]: raw }))
  }

  const insertMove = (direction: MacroMoveDirection) => {
    if (locked) return
    const raw = Number(moveValues[direction])
    const distance = clampMacroMoveDistance(Number.isFinite(raw) && raw > 0 ? raw : 1)
    const move = macroMoveFromDirection(direction, distance)
    const entry = addEntry(macroMoveKey(direction), true, true, MACRO_MOVE_WIRE_DELAY_MS, move)
    if (!entry) return
    setMoveValues((prev) => ({ ...prev, [direction]: String(distance) }))
    const label = macroEntryDisplayLabel(entry)
    setStatus(`已插入 ${label}`)
  }

  const reorderEntry = (draggedId: string, targetId: string, after: boolean) => {
    if (playingRef.current) stopPlayback()
    if (draggedId === targetId) return
    updateActiveMacro((macro) => {
      const from = macro.entries.findIndex((entry) => entry.id === draggedId)
      if (from < 0) return macro
      const entries = [...macro.entries]
      const [moved] = entries.splice(from, 1)
      const targetIndex = entries.findIndex((entry) => entry.id === targetId)
      if (targetIndex < 0) return macro
      entries.splice(after ? targetIndex + 1 : targetIndex, 0, moved)
      return { ...macro, entries }
    })
  }

  const handleEntryDragStart = (event: ReactDragEvent<HTMLDivElement>, entryId: string) => {
    if (locked) {
      event.preventDefault()
      return
    }
    captureRef.current = null
    setCapturingEntryId(null)
    dragEntryRef.current = entryId
    dragOverRef.current = null
    setDragEntryId(entryId)
    setDragOver(null)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', entryId)
  }

  const handleEntryDragOver = (event: ReactDragEvent<HTMLDivElement>, entryId: string) => {
    const dragged = dragEntryRef.current
    if (!dragged || dragged === entryId || locked) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    const after = event.clientX > rect.left + rect.width / 2
    const prev = dragOverRef.current
    if (!prev || prev.id !== entryId || prev.after !== after) {
      const next = { id: entryId, after }
      dragOverRef.current = next
      setDragOver(next)
    }
  }

  const handleEntryDragLeave = (event: ReactDragEvent<HTMLDivElement>, entryId: string) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    if (dragOverRef.current?.id === entryId) {
      dragOverRef.current = null
      setDragOver(null)
    }
  }

  const handleEntryDrop = (event: ReactDragEvent<HTMLDivElement>, entryId: string) => {
    event.preventDefault()
    const dragged = dragEntryRef.current
    if (!dragged || dragged === entryId || locked) {
      clearDragState()
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const after = event.clientX > rect.left + rect.width / 2
    reorderEntry(dragged, entryId, after)
    clearDragState()
    setStatus(`已调整「${macroDisplayName(activeMacro)}」的动作顺序`)
  }

  const startPlayback = useCallback(() => {
    const macro = macrosRef.current.find((m) => m.id === activeMacroRef.current)
    if (!macro || macro.entries.length === 0) {
      toast('当前宏还没有动作，先录制或添加动作', 'info')
      return
    }
    stopRecording()
    clearDragState()
    stopPlayback()

    const token = playTokenRef.current + 1
    playTokenRef.current = token
    playingRef.current = true
    const entries = macro.entries.map((entry) => ({ ...entry }))
    const total = entries.length
    const down = new Set<number>()
    const flashTimers = new Map<number, number>()

    setPlaying(true)
    setPlayStep(-1)
    setPlayTotal(total)
    setPlayCurrent(null)
    setPlayDownIds([])
    setPlayFlashIds([])

    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        playTimersRef.current.delete(id)
        if (playTokenRef.current === token) fn()
      }, ms)
      playTimersRef.current.add(id)
    }

    const flashSlot = (slot: number) => {
      setPlayFlashIds((prev) => (prev.includes(slot) ? prev : [...prev, slot]))
      const prev = flashTimers.get(slot)
      if (prev != null) {
        window.clearTimeout(prev)
        playTimersRef.current.delete(prev)
      }
      const timeoutId = window.setTimeout(() => {
        playTimersRef.current.delete(timeoutId)
        flashTimers.delete(slot)
        if (playTokenRef.current === token) {
          setPlayFlashIds((list) => list.filter((id) => id !== slot))
        }
      }, 380)
      playTimersRef.current.add(timeoutId)
      flashTimers.set(slot, timeoutId)
    }

    const runStep = (index: number) => {
      if (playTokenRef.current !== token) return
      const entry = entries[index]
      const wait = Math.max(50, Math.min(60000, entry.delayMs || 0))
      schedule(() => {
        setPlayStep(index)
        setPlayCurrent({
          kind: entry.move ? 'move' : entry.isMouse ? 'mouse' : 'key',
          label: macroEntryDisplayLabel(entry),
          isDown: entry.isDown,
        })
        if (entry.isMouse && !entry.move) {
          const slot = mouseKeyToSlot(entry.key)
          if (slot !== null) {
            flashSlot(slot)
            if (entry.isDown) down.add(slot)
            else down.delete(slot)
            setPlayDownIds([...down])
          }
        }
        if (index + 1 < total) {
          runStep(index + 1)
        } else {
          schedule(() => {
            down.clear()
            setPlayDownIds([])
            setPlayStep(-1)
            setPlayCurrent(null)
            if (loopRef.current) {
              runStep(0)
            } else {
              stopPlayback()
            }
          }, 420)
        }
      }, wait)
    }
    runStep(0)
  }, [stopRecording, clearDragState, stopPlayback])

  const togglePlayback = () => {
    if (playingRef.current) {
      stopPlayback()
      return
    }
    startPlayback()
  }

  const openRenameDialog = (macro: MouseMacro) => {
    stopRecording()
    stopPlayback()
    clearDragState()
    setMacroDialog({ mode: 'rename', macroId: macro.id, value: macroDisplayName(macro).slice(0, MACRO_NAME_MAX_LENGTH) })
  }

  const openDeleteDialog = (macro: MouseMacro) => {
    stopRecording()
    stopPlayback()
    clearDragState()
    setDeleteUsage(null)
    setMacroDialog({ mode: 'delete', macroId: macro.id, value: macroDisplayName(macro) })
  }

  const confirmRenameMacro = (macroId: string, rawValue: string): boolean => {
    const value = rawValue.trim().slice(0, MACRO_NAME_MAX_LENGTH)
    if (!value) {
      toast('请输入宏名称', 'info')
      return false
    }
    const current = macrosRef.current.find((m) => m.id === macroId)
    if (!current) return false
    const customName = value === macroDisplayName({ ...current, name: '' }) ? '' : value
    stopRecording()
    stopPlayback()
    clearDragState()
    updateMacro(macroId, (m) => ({ ...m, name: customName }))
    const display = macroDisplayName({ id: macroId, name: customName })
    setStatus(`已重命名为「${display}」（本机草稿，未写入鼠标）`)
    return true
  }

  const confirmDeleteMacro = async (macroId: string): Promise<boolean> => {
    if (busy) return false
    const current = macrosRef.current.find((m) => m.id === macroId)
    const oldName = current ? macroDisplayName(current) : macroId
    setBusy(true)
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)
    try {
      const cleared = await onDeleteMacro(macroId)
      const msg = cleared.allProfilesCount > 0
        ? `已删除「${oldName}」并恢复 ${cleared.allProfilesCount} 个绑定按键为默认功能（当前档 ${cleared.currentProfileCount} 个）`
        : `已删除「${oldName}」（无绑定按键受影响）`
      setStatus(msg)
      toast(msg, 'success', 4200)
      return true
    } catch (error) {
      toast(`删除宏失败：${errorMessage(error)}`, 'error', 4200)
      return false
    } finally {
      setBusy(false)
    }
  }

  const exportSelectedMacro = async () => {
    if (!activeMacro || activeMacro.entries.length === 0) {
      const msg = activeMacro ? '当前宏还没有动作，无法导出' : '请先选择一个宏再导出'
      setStatus(msg)
      toast(msg, 'info')
      return
    }
    if (busy) return
    setBusy(true)
    try {
      await onExport({ macros: [activeMacro] })
      const msg = `已导出「${macroDisplayName(activeMacro)}」`
      setStatus(msg)
      toast(msg, 'success')
    } catch (error) {
      toast(`导出失败：${errorMessage(error)}`, 'error', 3600)
    } finally {
      setBusy(false)
    }
  }

  const importMacros = async () => {
    if (busy) return
    setBusy(true)
    try {
      stopRecording()
      stopPlayback()
      clearDragState()
      setCapturingEntryId(null)
      await onImport()
    } catch (error) {
      toast(`导入失败：${errorMessage(error)}`, 'error', 3600)
    } finally {
      setBusy(false)
    }
  }

  const cancelChanges = () => {
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)
    onDiscardMacros()
    setStatus('已还原到最近保存的宏版本')
    toast('已取消未保存的宏修改', 'info')
  }

  const pushToDevice = async () => {
    if (busy) return
    setBusy(true)
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)
    try {
      // 本机宏库 → 鼠标：差分写入设备宏表并读回校验。
      const res = await onPushMacros()
      const skipped = res.skipped ?? []
      const msg = res.message || '本机宏库已同步到鼠标'
      setStatus(skipped.length > 0 ? `已同步到鼠标，${skipped.length} 个宏未下发` : '本机宏库已同步到鼠标并校验')
      toast(msg, skipped.length > 0 ? 'info' : 'success', skipped.length > 0 ? 5600 : 3400)
    } catch (error) {
      setStatus('同步到鼠标失败')
      toast(`同步到鼠标失败：${errorMessage(error)}`, 'error', 4800)
    } finally {
      setBusy(false)
    }
  }

  const syncToDevice = async () => {
    if (busy) return
    setBusy(true)
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)
    try {
      // 读取鼠标内宏表 → 以鼠标为准覆盖本机宏库（单向：鼠标 → 本机）。
      const res = await onSyncMacros()
      const skipped = res.skipped ?? []
      const msg = res.message || '已从鼠标读取宏表并同步到本机'
      setStatus(skipped.length > 0 ? `已读取鼠标宏表，${skipped.length} 个槽未导入` : '已从鼠标读取宏表并同步到本机')
      toast(msg, skipped.length > 0 ? 'info' : 'success', skipped.length > 0 ? 5600 : 3400)
    } catch (error) {
      setStatus('读取鼠标宏表失败')
      toast(`读取鼠标宏表失败：${errorMessage(error)}`, 'error', 4800)
    } finally {
      setBusy(false)
    }
  }

  // Keep reference alive for optional local-only callers.

  const trailMap = useMemo(() => {
    const out: Record<number, number> = {}
    let order = 0
    for (const entry of activeMacro?.entries ?? []) {
      if (!entry.isMouse) continue
      const slot = mouseKeyToSlot(entry.key)
      if (slot === null || slot in out) continue
      order += 1
      out[slot] = order
    }
    return out
  }, [activeMacro?.entries])
  const trailCount = Object.keys(trailMap).length

  const macroIssues = useMemo(
    () => validateMacroEntries(activeMacro?.entries ?? []),
    [activeMacro?.entries],
  )
  const hwIssues = useMemo(
    () => (activeMacro ? macroHardwareSyncIssues(activeMacro) : []),
    [activeMacro],
  )

  useEffect(() => {
    if (macroDialog?.mode !== 'delete') {
      setDeleteUsage(null)
      return
    }
    let alive = true
    api.macro
      .bindingUsage(macroDialog.macroId, config.profileId)
      .then((res) => { if (alive) setDeleteUsage(res) })
      .catch(() => {
        if (alive) {
          const perProfile: Record<number, number> = {}
          let total = 0
          for (const [pk, per] of Object.entries(macroBindings)) {
            const c = Object.values(per).filter((b) => b.macroId === macroDialog.macroId).length
            perProfile[Number(pk)] = c
            total += c
          }
          setDeleteUsage({
            macroId: macroDialog.macroId,
            currentProfileId: config.profileId,
            currentProfileCount: perProfile[config.profileId] ?? 0,
            allProfilesCount: total,
            perProfile,
          })
        }
      })
    return () => { alive = false }
  }, [macroDialog?.mode, macroDialog?.macroId, config.profileId, macroBindings])

  if (!macrosLoaded) {
    return (
      <div className="mouse-section mouse-macro-section">
        <div className="mouse-macro-loading">正在读取宏库…</div>
      </div>
    )
  }

  const activeName = macroDisplayName(activeMacro)
  const boundForMacro = currentBoundCounts[activeMacro.id] ?? 0
  const boundAllForMacro = boundCounts[activeMacro.id] ?? 0
  const statusFallback = `${activeName} · ${macroTriggerLabel(activeMacro)}`
  const activeUiMode = macroUiMode(activeMacro)
  const activeModeOption = MACRO_PLAY_MODES.find((mode) => mode.key === activeUiMode) ?? MACRO_PLAY_MODES[0]
  const previewProgress = playing && playTotal > 0 ? Math.max(0, Math.min(1, (playStep + 1) / playTotal)) : 0
  const liveInfo: PreviewLive | null = recording ? recordLive : playing ? playCurrent : null
  const liveKey = liveInfo
    ? `${liveInfo.kind}-${liveInfo.label}-${liveInfo.isDown ? 'down' : 'up'}-${liveInfo.tick ?? playStep}`
    : inspectLiveKey
  const previewTitle = recording
    ? '录制中'
    : playing
      ? playStep >= 0
        ? '试放中'
        : '准备试放…'
      : activeMacro.entries.length === 0
        ? '暂无动作'
        : '待试放'
  const previewCount = recording
    ? 'REC'
    : playing
      ? `${Math.max(0, playStep + 1)}/${playTotal}`
      : `${activeMacro.entries.length} 步`
  const playDisabled = recording || activeMacro.entries.length === 0
  const playTooltip = recording
    ? '录制中，先停止录制'
    : activeMacro.entries.length === 0
      ? '当前宏没有动作'
      : playing
        ? '停止试放并清除高亮'
        : '在当前宏上试放（仅本机预览，不影响鼠标）'
  const previewDownIds = recording ? recordDownIds : playing ? playDownIds : []

  return (
    <div className="mouse-section mouse-macro-section">
      <div className="mouse-preview-band">
        <div className="mouse-stage-view mouse-macro-stage">
          <MousePair
            led={{ ...config.lighting, color: config.stages.find((s) => s.id === config.activeStageId)?.color ?? config.lighting.color }}
            pressedButtonIds={previewDownIds}
            trailBadges={showTrail && !recording ? trailMap : undefined}
            interactive={false}
          />
          <aside className="mouse-move-panel" aria-label="插入鼠标事件">
            <div className="mouse-move-panel__title">
              <h3>插入鼠标事件</h3>
            </div>
            <div className="mouse-move-pad">
              <div className="mouse-move-pad__control mouse-move-pad__control--up">
                <button
                  type="button"
                  className="mouse-move-pad__arrow"
                  aria-label="插入鼠标上移"
                  disabled={locked}
                  onClick={() => insertMove('up')}
                >
                  <ArrowUp size={13} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={255}
                  className="mouse-move-pad__input"
                  aria-label="上移距离"
                  value={moveValues.up}
                  disabled={locked}
                  onChange={(event) => setMoveValue('up', event.target.value)}
                />
              </div>
              <div className="mouse-move-pad__control mouse-move-pad__control--left">
                <button
                  type="button"
                  className="mouse-move-pad__arrow"
                  aria-label="插入鼠标左移"
                  disabled={locked}
                  onClick={() => insertMove('left')}
                >
                  <ArrowLeft size={13} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={255}
                  className="mouse-move-pad__input"
                  aria-label="左移距离"
                  value={moveValues.left}
                  disabled={locked}
                  onChange={(event) => setMoveValue('left', event.target.value)}
                />
              </div>
              <span className="mouse-move-pad__mouse" aria-hidden="true">
                <MousePointer2 size={22} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
              </span>
              <div className="mouse-move-pad__control mouse-move-pad__control--right">
                <button
                  type="button"
                  className="mouse-move-pad__arrow"
                  aria-label="插入鼠标右移"
                  disabled={locked}
                  onClick={() => insertMove('right')}
                >
                  <ArrowRight size={13} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={255}
                  className="mouse-move-pad__input"
                  aria-label="右移距离"
                  value={moveValues.right}
                  disabled={locked}
                  onChange={(event) => setMoveValue('right', event.target.value)}
                />
              </div>
              <div className="mouse-move-pad__control mouse-move-pad__control--down">
                <button
                  type="button"
                  className="mouse-move-pad__arrow"
                  aria-label="插入鼠标下移"
                  disabled={locked}
                  onClick={() => insertMove('down')}
                >
                  <ArrowDown size={13} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={255}
                  className="mouse-move-pad__input"
                  aria-label="下移距离"
                  value={moveValues.down}
                  disabled={locked}
                  onChange={(event) => setMoveValue('down', event.target.value)}
                />
              </div>
            </div>
            <p className="mouse-move-panel__hint">改数值后点箭头插入当前宏</p>
          </aside>
          <aside className="mouse-macro-preview-panel" aria-label="宏预览控制">
            <div className="mouse-macro-preview-panel__main">
              <Tooltip content={playTooltip}>
                <button
                  type="button"
                  className={`mouse-macro-preview-play${playing ? ' is-playing' : ''}`}
                  aria-label={playing ? '停止试放' : '试放'}
                  aria-pressed={playing}
                  disabled={playDisabled}
                  onClick={togglePlayback}
                >
                  {playing ? (
                    <Square size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  ) : (
                    <Play size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  )}
                  {playing ? '停止' : '试放'}
                </button>
              </Tooltip>
              <div className="mouse-macro-preview-toggles">
                <Tooltip content="循环播放当前宏">
                  <button
                    type="button"
                    className={`mouse-macro-preview-toggle${loopPlayback ? ' is-active' : ''}`}
                    aria-pressed={loopPlayback}
                    onClick={() => setLoopPlayback((prev) => !prev)}
                  >
                    <Repeat size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    循环
                  </button>
                </Tooltip>
                <Tooltip content="在鼠标上标记当前宏用到的按键">
                  <button
                    type="button"
                    className={`mouse-macro-preview-toggle${showTrail ? ' is-active' : ''}`}
                    aria-pressed={showTrail}
                    onClick={() => setShowTrail((prev) => !prev)}
                  >
                    <Route size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    轨迹
                  </button>
                </Tooltip>
              </div>
            </div>
            <div
              className="mouse-macro-preview-status"
              data-macro-preview-status
              data-state={recording ? 'recording' : playing ? 'playing' : 'idle'}
              aria-live="polite"
            >
              <div className="mouse-macro-preview-status__top">
                <span className="mouse-macro-preview-status__title" data-preview-title>
                  <span className="mouse-macro-preview-status__dot" aria-hidden="true" />
                  {previewTitle}
                </span>
                <span className="mouse-macro-preview-status__count">{previewCount}</span>
              </div>
              <div className="mouse-macro-preview-progress" aria-hidden="true">
                <span style={{ transform: `scaleX(${previewProgress})` }} />
              </div>
              {liveInfo ? (
                <div
                  key={liveKey}
                  className={`mouse-macro-preview-live${liveInfo.kind === 'mouse' || liveInfo.kind === 'move' ? ' is-mouse' : ''}${
                    liveInfo.isDown && liveInfo.kind !== 'move' ? ' is-down' : ''
                  }`}
                  data-preview-live={liveInfo.kind}
                >
                  {liveInfo.kind === 'mouse' || liveInfo.kind === 'move' ? (
                    <MousePointer2 size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  ) : (
                    <Keyboard size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  )}
                  <span>{liveInfo.label}</span>
                  <em>{liveInfo.kind === 'move' ? '移动' : liveInfo.isDown ? '按下' : '松开'}</em>
                </div>
              ) : (
                <div className="mouse-macro-preview-meta">
                  {recording
                    ? '等待键盘或鼠标输入'
                    : activeMacro.entries.length === 0
                      ? '先录制或添加动作'
                      : showTrail
                        ? `轨迹 ${trailCount} 键`
                        : '轨迹已隐藏'}
                </div>
              )}
              {macroIssues.length > 0 && (
                <Tooltip content={macroIssues.join('；')}>
                  <span className="mouse-macro-preview-warn" role="status">
                    <TriangleAlert size={11} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    {macroIssues.length} 项需处理
                  </span>
                </Tooltip>
              )}
            </div>
          </aside>
        </div>
      </div>

      <section className="mouse-editor lighting__editor mouse-editor--macro" aria-label="宏管理">
        <div className="mouse-editor__grid mouse-macro-layout">
          {/* 左栏：宏列表（固定 24 槽位，空槽占位） */}
          <div className="mouse-box-col mouse-box-col--macro-list">
            <div className="mouse-col__title">
              <h3>宏</h3>
              <div className="mouse-macro-head-actions">
                <span className="mouse-macro-mini-pill" title={`已用槽位 ${usedSlots} / ${MACRO_SLOT_LIMIT}（空槽位不占设备空间、不可绑定）`}>{usedSlots} / {MACRO_SLOT_LIMIT}</span>
                <Tooltip content="从 JSON 导入宏配置">
                  <button
                    type="button"
                    className="mouse-macro-icon-btn mouse-macro-icon-btn--sm"
                    aria-label="导入宏"
                    disabled={busy}
                    onClick={() => void importMacros()}
                  >
                    <Download size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </button>
                </Tooltip>
                <Tooltip content={activeMacro.entries.length > 0 ? '导出当前选中的宏' : '请先选择一个有动作的宏再导出'}>
                  <button
                    type="button"
                    className="mouse-macro-icon-btn mouse-macro-icon-btn--sm"
                    aria-label="导出当前宏"
                    disabled={busy || activeMacro.entries.length === 0}
                    onClick={() => void exportSelectedMacro()}
                  >
                    <Upload size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </button>
                </Tooltip>
              </div>
            </div>
            <div className="mouse-macro-list" role="list" aria-label="宏列表">
              <div className="mouse-macro-list__scroll">
                {slots.map((macro, index) => {
                  const selected = macro.id === activeId
                  const bound = boundCounts[macro.id] ?? 0
                  const displayName = macroDisplayName(macro)
                  const isEmpty = macro.entries.length === 0 && !macro.name.trim()
                  const currentBound = currentBoundCounts[macro.id] ?? 0
                  return (
                    <div
                      key={macro.id}
                      role="listitem"
                      className={`mouse-macro-item${selected ? ' is-active' : ''}${isEmpty ? ' is-empty' : ''}`}
                      data-macro-id={macro.id}
                    >
                      <button
                        type="button"
                        className="mouse-macro-item__main"
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => selectMacro(macro.id)}
                      >
                        <span className="mouse-macro-item__num" aria-hidden="true">
                          {String(macroSlotIndex(macro.id) ?? index + 1).padStart(2, '0')}
                        </span>
                        <span className="mouse-macro-item__body">
                          <span className="mouse-macro-item__top">
                            <span className="mouse-macro-item__name">{displayName}</span>
                            {currentBound > 0 && (
                              <span className="mouse-macro-item__bound" title={`当前配置档绑定 ${currentBound} 个按键，全部配置档共 ${bound} 个`}>
                                已绑 {currentBound}
                              </span>
                            )}
                          </span>
                          <span className="mouse-macro-item__meta">{isEmpty ? '空槽位 · 可录制动作，不可绑定' : macroSummary(macro)}</span>
                        </span>
                      </button>
                      <div className="mouse-macro-item__actions">
                        <Tooltip content={isEmpty ? '空槽位无需重命名' : '重命名宏'}>
                          <button
                            type="button"
                            className="mouse-macro-item__action"
                            aria-label={`重命名 ${displayName}`}
                            disabled={isEmpty}
                            onClick={() => openRenameDialog(macro)}
                          >
                            <Pencil size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                          </button>
                        </Tooltip>
                        <Tooltip content={isEmpty ? '空槽位无需删除' : '删除宏'}>
                          <button
                            type="button"
                            className="mouse-macro-item__action mouse-macro-item__action--danger"
                            aria-label={`删除 ${displayName}`}
                            disabled={isEmpty}
                            onClick={() => openDeleteDialog(macro)}
                          >
                            <Trash2 size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* 右栏：宏编辑器 */}
          <div className="mouse-box-col mouse-box-col--macro-editor">
            <div className="mouse-col__title">
              <div className="mouse-macro-title-left">
                <h3>宏编辑</h3>
                <span className="mouse-macro-mini-pill" data-macro-active>
                  <span ref={nameRef}>{activeName}</span>
                </span>
                <span className={`mouse-macro-sync-pill is-${macroDirty ? 'draft' : macroSyncStatus}`} data-testid="macro-sync-pill">
                  {macroDirty ? '本机草稿' : macroSyncStatus === 'synced' ? '已同步' : '未从鼠标同步'}
                </span>
              </div>
              <div className="mouse-macro-toolbar">
                <Tooltip content={playing ? '试放中，先停止试放' : recording ? '停止录制' : '录制键盘与鼠标动作'}>
                  <button
                    type="button"
                    className={`mouse-macro-record-btn${recording ? ' is-recording' : ''}`}
                    data-macro-record
                    aria-pressed={recording}
                    disabled={playing}
                    onClick={toggleRecord}
                  >
                    {recording ? (
                      <Square size={13} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    ) : (
                      <Play size={13} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    )}
                    {recording ? '停止录制' : '开始录制'}
                  </button>
                </Tooltip>
                <Tooltip content={activeMacro.entries.length === 0 ? '当前宏没有动作' : playing ? '试放中，先停止试放' : '清空当前宏的全部动作'}>
                  <button
                    type="button"
                    className="mouse-macro-icon-btn mouse-macro-icon-btn--sm"
                    aria-label="清空动作"
                    disabled={activeMacro.entries.length === 0 || locked}
                    onClick={clearEntries}
                  >
                    <Eraser size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </button>
                </Tooltip>
                <MacroSpaceBar macros={macros} />
              </div>
            </div>

            <div className="mouse-macro-modebar">
              <div className="mouse-macro-release">
                <Tooltip content={activeModeOption.hint}>
                  <span className="mouse-macro-release__label">释放方式</span>
                </Tooltip>
                <div className="mouse-macro-release__select" data-macro-mode={activeUiMode}>
                  <SelectMenu
                    ariaLabel="释放方式"
                    value={activeUiMode}
                    options={MACRO_PLAY_MODES.map((mode) => ({ value: mode.key, label: mode.label }))}
                    disabled={locked}
                    onChange={(key) => {
                      const option = MACRO_PLAY_MODES.find((mode) => mode.key === key)
                      if (option) applyPlayMode(option)
                    }}
                  />
                </div>
              </div>
              {activeUiMode === 'repeat' && (
                <label className="mouse-macro-count-field" data-macro-count>
                  <span>重复这个宏</span>
                  <input
                    type="number"
                    min={2}
                    max={255}
                    value={activeMacro.count}
                    className="mouse-macro-count-input"
                    aria-label="重复这个宏次数"
                    disabled={locked}
                    onChange={(event) =>
                      patchMacroTrigger({
                        playMode: 1,
                        count: Math.max(2, clampMacroCount(Number(event.target.value))),
                      })
                    }
                  />
                  <span>次</span>
                </label>
              )}
              <span
                className="mouse-macro-modebar__meta"
                title={`当前配置档绑定 ${boundForMacro} 个按键；全部板载配置档共绑定 ${boundAllForMacro} 个`}
              >
                {boundForMacro > 0 ? `当前档已绑 ${boundForMacro} 键` : '当前档未绑定'}
              </span>
            </div>

            <div className={`mouse-macro-actions-panel${recording ? ' is-recording' : ''}${playing ? ' is-playing' : ''}`}>
              {activeMacro.entries.length === 0 ? (
                <div className="mouse-macro-actions-empty">
                  <span className="mouse-macro-actions-empty-icon" aria-hidden="true">
                    <ListPlus size={19} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </span>
                  <strong>还没有动作</strong>
                  <span>
                    {recording
                      ? '现在按下键盘或鼠标按键，动作会依次记录在这里'
                      : '点击「开始录制」，或用下方按钮手动添加动作'}
                  </span>
                </div>
              ) : (
                <div className="mouse-macro-actions-list" role="list" ref={entriesListRef}>
                  {activeMacro.entries.map((entry, index) => {
                    const entryMove = isMacroMoveEntry(entry) ? entry.move ?? null : null
                    const stepUsage = macroStepKeyUsage(entry)
                    const unsupportedReason = entryMove
                      ? ''
                      : stepUsage === null
                        ? (entry.isMouse ? '滚轮/非按键鼠标动作不支持下发设备宏' : '未识别的按键，无法下发设备宏')
                        : (!entry.isMouse && stepUsage >= 0xe0 && stepUsage <= 0xe7)
                          ? '单独修饰键暂不支持下发设备宏，建议改用组合键绑定'
                          : ''
                    const MoveIcon = entryMove
                      ? MOVE_DIRECTIONS.find((d) => d.id === macroMoveDirection(entryMove))?.icon ?? Move
                      : Move
                    return (
                    <div
                      key={entry.id}
                      className={`mouse-macro-action-card${entryMove ? ' is-move' : ''}${dragEntryId === entry.id ? ' is-dragging' : ''}${unsupportedReason ? ' is-unsupported' : ''}`}
                      data-macro-unsupported={unsupportedReason ? 'true' : undefined}
                      role="listitem"
                      data-macro-entry
                      data-drop={dragOver?.id === entry.id ? (dragOver.after ? 'after' : 'before') : undefined}
                      draggable={!locked}
                      onDragStart={(event) => handleEntryDragStart(event, entry.id)}
                      onDragOver={(event) => handleEntryDragOver(event, entry.id)}
                      onDragLeave={(event) => handleEntryDragLeave(event, entry.id)}
                      onDrop={(event) => handleEntryDrop(event, entry.id)}
                      onDragEnd={clearDragState}
                    >
                      <div className="mouse-macro-action-card__top">
                        <Tooltip content="拖动卡片调整顺序">
                          <span className="mouse-macro-action-card__grip">
                            <GripVertical size={13} strokeWidth={2} />
                          </span>
                        </Tooltip>
                        <span className="mouse-macro-action-card__index">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="mouse-macro-action-card__kind">{entryMove ? '鼠标移动' : entry.isMouse ? '鼠标' : '键盘'}</span>
                        {unsupportedReason && (
                          <Tooltip content={unsupportedReason}>
                            <span className="mouse-macro-unsupported-tag" role="note" aria-label="不支持下发">!</span>
                          </Tooltip>
                        )}
                        <div className="mouse-macro-action-card__tools">
                          <Tooltip content="删除这条动作">
                            <button
                              type="button"
                              className="mouse-macro-mini-icon-btn mouse-macro-mini-icon-btn--danger"
                              disabled={locked}
                              aria-label="删除动作"
                              onClick={() => deleteEntry(entry.id)}
                            >
                              <Trash2 size={12} strokeWidth={2} />
                            </button>
                          </Tooltip>
                        </div>
                      </div>
                      {entryMove ? (
                        <div className="mouse-macro-action-card__keycap mouse-macro-action-card__movecap" aria-label={macroEntryDisplayLabel(entry)}>
                          <MoveIcon size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                          <span>{macroEntryDisplayLabel(entry)}</span>
                        </div>
                      ) : entry.isMouse ? (
                        <select
                          className="mouse-macro-action-card__keycap mouse-macro-action-card__keycap--select"
                          value={entry.key}
                          aria-label="鼠标按键"
                          disabled={locked}
                          onChange={(event) => updateEntry(entry.id, { key: event.target.value })}
                        >
                          {MOUSE_ENTRY_KEYS.map((name) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                          {!(MOUSE_ENTRY_KEYS as readonly string[]).includes(entry.key) && (
                            <option value={entry.key}>{entry.key}（不支持下发设备）</option>
                          )}
                        </select>
                      ) : (
                        <Tooltip
                          content={
                            capturingEntryId === entry.id
                              ? '按下键盘上要使用的键'
                              : '点击后按键盘上要使用的键'
                          }
                        >
                          <button
                            type="button"
                            className={`mouse-macro-action-card__keycap${capturingEntryId === entry.id ? ' is-capturing' : ''}`}
                            disabled={locked}
                            onClick={() => {
                              const next = capturingEntryId === entry.id ? null : entry.id
                              captureRef.current = next
                              setCapturingEntryId(next)
                              if (next) setStatus('按下键盘上要使用的键')
                            }}
                          >
                            {capturingEntryId === entry.id ? '按键…' : entry.key}
                          </button>
                        </Tooltip>
                      )}
                      {entryMove ? (
                        <div className="mouse-macro-action-card__meta">
                          <span className="mouse-macro-action-card__move-meta">固定延时 {MACRO_MOVE_WIRE_DELAY_MS} ms</span>
                        </div>
                      ) : (
                        <div className="mouse-macro-action-card__meta">
                          <Tooltip content={entry.isDown ? '当前为按下，点击改为松开' : '当前为松开，点击改为按下'}>
                            <button
                              type="button"
                              className={`mouse-macro-action-card__state${entry.isDown ? ' is-down' : ''}`}
                              aria-label={entry.isDown ? '按下' : '松开'}
                              aria-pressed={entry.isDown}
                              disabled={locked}
                              onClick={() => updateEntry(entry.id, { isDown: !entry.isDown })}
                            >
                              {entry.isDown ? '按下' : '松开'}
                            </button>
                          </Tooltip>
                          <label className="mouse-macro-delay-field">
                            <span>延时</span>
                            <input
                              type="number"
                              min={0}
                              max={60000}
                              value={entry.delayMs}
                              aria-label="延时毫秒"
                              disabled={locked}
                              onChange={(event) => updateEntry(entry.id, { delayMs: clampMacroDelay(Number(event.target.value)) })}
                            />
                            <span>ms</span>
                          </label>
                        </div>
                      )}
                    </div>
                    )
                  })}
                </div>
              )}
            </div>

            <footer className="mouse-macro-footer">
              <div className="mouse-macro-footer__add">
                <button type="button" className="mouse-macro-mini-btn" disabled={locked} onClick={addKeyboardAction}>
                  <Plus size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  按键
                </button>
                <Tooltip content="添加鼠标按键动作">
                  <button type="button" className="mouse-macro-mini-btn" disabled={locked} onClick={addMouseAction}>
                    <Plus size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    鼠标
                  </button>
                </Tooltip>
              </div>
              <span className="mouse-macro-footer__status" data-macro-status aria-live="polite" title={hwIssues.length > 0 ? hwIssues.join('；') : (status || statusFallback)}>
                {hwIssues.length > 0 && !status
                  ? `${hwIssues.length} 步动作不支持下发设备（悬停查看）`
                  : status || statusFallback}
              </span>
              <Tooltip content="放弃未保存的草稿修改，恢复到上次保存版本">
                <button
                  type="button"
                  className="mouse-macro-mini-btn"
                  disabled={busy || !dirty}
                  onClick={cancelChanges}
                >
                  取消存储
                </button>
              </Tooltip>
              <Tooltip content="读取鼠标内宏表，并以鼠标为准同步到本机宏库（不写入鼠标，未保存的本机修改会被鼠标内容覆盖）">
                <button
                  type="button"
                  className="mouse-macro-mini-btn mouse-macro-footer__write"
                  aria-label="从鼠标同步宏表"
                  data-testid="macro-sync-button"
                  disabled={busy || recording || playing}
                  onClick={() => void syncToDevice()}
                >
                  <Download size={13} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  {busy ? '读取中…' : '从鼠标同步'}
                </button>
              </Tooltip>
              <Tooltip content="把本机宏库差分写入鼠标（建槽、写入名称与数据并读回校验）；同时更新已绑定按键的播放方式/次数，空宏不写入">
                <button
                  type="button"
                  className="mouse-macro-mini-btn mouse-macro-mini-btn--primary mouse-macro-footer__write"
                  aria-label="同步宏表到鼠标"
                  data-testid="macro-push-button"
                  disabled={busy || recording || playing}
                  onClick={() => void pushToDevice()}
                >
                  <Upload size={13} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  {busy ? '同步中…' : '同步到鼠标'}
                </button>
              </Tooltip>
            </footer>
          </div>
        </div>
      </section>

      <FadeModal
        open={Boolean(macroDialog)}
        label={macroDialog?.mode === 'rename' ? '重命名宏' : '删除宏'}
        onClose={() => setMacroDialog(null)}
      >
        {macroDialog &&
          (macroDialog.mode === 'rename' ? (
            <form
              className="ui-modal__card"
              onSubmit={(event) => {
                event.preventDefault()
                if (confirmRenameMacro(macroDialog.macroId, macroDialog.value)) {
                  setMacroDialog(null)
                }
              }}
            >
              <h4>重命名宏</h4>
              <input
                className="ui-modal__input"
                autoFocus
                value={macroDialog.value}
                maxLength={MACRO_NAME_MAX_LENGTH}
                placeholder={`宏名称（最多 ${MACRO_NAME_MAX_LENGTH} 字）`}
                onChange={(event) =>
                  setMacroDialog((prev) =>
                    prev && prev.mode === 'rename' ? { ...prev, value: event.target.value } : prev,
                  )
                }
              />
              <div className="ui-modal__actions">
                <button type="button" className="mini-btn" onClick={() => setMacroDialog(null)}>
                  取消
                </button>
                <button type="submit" className="mini-btn mini-btn--primary" disabled={!macroDialog.value.trim()}>
                  保存
                </button>
              </div>
            </form>
          ) : (
            <div className="ui-modal__card" role="document">
              <h4>删除宏</h4>
              <p className="mouse-macro-dialog__text">
                删除「{macroDialog.value}」会移除该宏槽位（编号 {macroDialog.macroId}），并清空鼠标固件中对应的宏数据、释放其占用的存储空间。
              </p>
              <p className="mouse-macro-dialog__text mouse-macro-dialog__impact" data-testid="macro-delete-impact">
                {deleteUsage
                  ? `当前「板载配置 ${profileDisplayNo(deleteUsage.currentProfileId, config.profileIds)}」有 ${deleteUsage.currentProfileCount} 个按键绑定此宏；全部板载档共有 ${deleteUsage.allProfilesCount} 个按键绑定此宏。确认后这些按键将恢复为各自默认功能并立即写入鼠标。`
                  : '正在统计该宏在当前配置档与全部配置档中的按键引用…'}
              </p>
              <div className="ui-modal__actions">
                <button type="button" className="mini-btn" disabled={busy} onClick={() => setMacroDialog(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="mini-btn mini-btn--danger"
                  disabled={busy}
                  onClick={() => {
                    void confirmDeleteMacro(macroDialog.macroId).then((ok) => { if (ok) setMacroDialog(null) })
                  }}
                >
                  {busy ? '删除中…' : '删除并清理绑定'}
                </button>
              </div>
            </div>
          ))}
      </FadeModal>
</div>
  )
}
