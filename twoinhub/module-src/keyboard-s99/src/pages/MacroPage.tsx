import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent as ReactDragEvent } from 'react'
import {
  Download,
  Eraser,
  GripVertical,
  Keyboard,
  ListPlus,
  MousePointer2,
  Pencil,
  Play,
  Plus,
  Repeat,
  Route,
  Square,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react'

import {
  MACRO_NAME_MAX_LENGTH,
  type LayerId,
  type MacroEntry,
  type MacroSlot,
  type MacroTrigger,
} from '@shared/config'

import { KeyboardBoard, type MacroKeyOverlay } from '@/components/keyboard/KeyboardBoard'
import { FadeModal } from '@/components/ui/FadeModal'
import { Segmented } from '@/components/ui/Segmented'
import { Tooltip } from '@/components/ui/Tooltip'
import { serializeLayerBindings } from '@/data/keymapPayload'
import { macroKeyToKeyId, macroPreviewTrail, validateMacro } from '@/data/macroPreview'
import {
  LAYER_TABS,
  MOUSE_ENTRY_KEYS,
  isMacroSendable,
  keyNameFromCode,
  layerIndex,
  macroDisplayName,
  macroModeLabel,
  macroSummary,
  mergeImportedMacros,
  mouseButtonNameFromCode,
  removeMacroBindingsInProfile,
  syncMacroTriggerInProfile,
} from '@/data/remap'
import { api } from '@/shared/bridge'
import {
  clearMacroFocus,
  getSessionState,
  saveConfigDraft,
  saveConfigDraftDebounced,
  updateConfig,
  useSession,
} from '@/store/sessionStore'
import { toast } from '@/store/toast'

let entrySeq = 0
function nextEntryId(prefix: string): string {
  entrySeq += 1
  return `${prefix}-${Date.now().toString(36)}-${entrySeq}`
}

/** 停止后端的原生全局输入钩子；失败不阻塞页面状态（窗口内监听见下方回退）。 */
function stopNativeInputHook(): void {
  try {
    void api.input.recordStop().catch(() => {})
  } catch {
    // ignore: 桥接不可用时仅依赖窗口内监听
  }
}

const PLAY_MODES: { value: MacroTrigger['playMode']; label: string; hint: string }[] = [
  { value: 1, label: '按次执行', hint: '单击执行，按设定次数完整执行快捷指令' },
  { value: 2, label: '按住循环', hint: '按下重复执行，弹起后完成此次快捷指令后停止' },
  { value: 4, label: '松开即停', hint: '按下重复执行，弹起立刻停止' },
]

function clampCount(value: number): number {
  return Math.max(1, Math.min(255, Math.round(value || 1)))
}

function clampDelay(value: number): number {
  return Math.max(0, Math.min(65530, Math.round(value || 0)))
}

type PreviewLive = {
  kind: 'key' | 'mouse'
  label: string
  isDown: boolean
  tick?: number
}

/**
 * 宏编辑页。
 * 上方键盘预览只用于宏的试放 / 轨迹标记 / 录制实时高亮，不承载按键指派逻辑；
 * 下方左侧是 16 个宏的列表，右侧是宏编辑器：
 * 录制 / 清空 → 播放方式 → 动作列表（键名、按下/松开、延时、拖放排序、删除）→ 添加动作。
 * 本页不提供按键绑定入口，绑定统一在「按键指派 → 宏」中完成；
 * 「同步宏表」默认只写入宏表；若修改过触发方式或导入过宏，
 * 会一并更新受影响的按键层绑定，使 playMode / 次数生效。
 */
export function MacroPage() {
  const session = useSession()
  const config = session.config
  const macros: MacroSlot[] = config?.macros ?? []
  const remap = config?.remap
  const profile = remap?.profiles.find((item) => item.id === remap.activeProfileId) ?? remap?.profiles[0]
  const device = session.device
  const offline = !device?.connected

  const [activeMacroId, setActiveMacroId] = useState<string>(() => {
    const focus = session.macroFocusId
    if (focus && macros.some((item) => item.id === focus)) return focus
    return macros[0]?.id ?? 'M1'
  })
  const [recording, setRecording] = useState(false)
  const [capturingEntryId, setCapturingEntryId] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [dragEntryId, setDragEntryId] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<{ id: string; after: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [writing, setWriting] = useState(false)
  const [macroDialog, setMacroDialog] = useState<null | {
    mode: 'rename' | 'delete'
    macroId: string
    value: string
  }>(null)

  // 宏预览（纯本地演示，不读写配置、不下发键盘）
  const [playing, setPlaying] = useState(false)
  const [playStep, setPlayStep] = useState(-1)
  const [playTotal, setPlayTotal] = useState(0)
  const [playCurrent, setPlayCurrent] = useState<PreviewLive | null>(null)
  const [playDownIds, setPlayDownIds] = useState<string[]>([])
  const [playFlashIds, setPlayFlashIds] = useState<string[]>([])
  const [loopPlayback, setLoopPlayback] = useState(false)
  const [showTrail, setShowTrail] = useState(true)
  // 录制时实时高亮
  const [recordDownIds, setRecordDownIds] = useState<string[]>([])
  const [recordLive, setRecordLive] = useState<PreviewLive | null>(null)

  const recordClockRef = useRef(0)
  /** 设备「间隔时间」：0 = 实际间隔（记录事件之间的真实间隔），1 = 默认间隔（固定毫秒）。 */
  const [recordIntervalMode, setRecordIntervalMode] = useState<0 | 1>(0)
  const [recordIntervalMs, setRecordIntervalMs] = useState(100)
  const recordIntervalModeRef = useRef<0 | 1>(0)
  recordIntervalModeRef.current = recordIntervalMode
  const recordIntervalMsRef = useRef(100)
  recordIntervalMsRef.current = recordIntervalMs
  /** 上一个录制事件的时间戳，用于把两事件间隔写到上一个动作的 delay（设备格式：delay 为动作后延时）。 */
  const recordLastAtRef = useRef<number | null>(null)
  const activeMacroRef = useRef<string>(activeMacroId)
  activeMacroRef.current = activeMacroId
  const recordingRef = useRef(recording)
  recordingRef.current = recording
  const playingRef = useRef(playing)
  playingRef.current = playing
  const lockedRef = useRef(recording || playing)
  lockedRef.current = recording || playing
  const loopRef = useRef(loopPlayback)
  loopRef.current = loopPlayback
  const captureRef = useRef<string | null>(null)
  captureRef.current = capturingEntryId
  const entriesListRef = useRef<HTMLDivElement | null>(null)
  const revealEntriesEndRef = useRef(false)
  const dragEntryRef = useRef<string | null>(null)
  const dragOverRef = useRef<{ id: string; after: boolean } | null>(null)
  const dragBlockedRef = useRef(false)
  const recordDownRef = useRef<Set<string>>(new Set())
  /** 原生钩子已激活（Node backend 全局录制/单步捕获）；为 true 时窗口内 DOM 监听跳过，避免重复记录。 */
  const hookActiveRef = useRef(false)
  /** 原生钩子启动请求序号，用于丢弃并发/过期请求的结果。 */
  const hookSeqRef = useRef(0)
  /** 原生钩子最近一次按下的键名，用于兜底过滤长按产生的重复 keydown。 */
  const nativeDownRef = useRef<Set<string>>(new Set())
  const recordTickRef = useRef(0)
  const playTokenRef = useRef(0)
  const playTimersRef = useRef<Set<number>>(new Set())
  /** 触发方式被修改过的宏 id：同步时把绑定了这些宏的按键层一并写入，确保 playMode/count 生效。 */
  const dirtyTriggerRef = useRef<Set<string>>(new Set())
  /** 删除宏后需要把按键自身绑定写回设备的相关层。 */
  const dirtyLayerRef = useRef<Set<LayerId>>(new Set())

  const activeMacro = macros.find((item) => item.id === activeMacroId) ?? macros[0]
  const locked = recording || playing
  const hookWanted = recording || capturingEntryId !== null

  const clearDragState = useCallback(() => {
    dragEntryRef.current = null
    dragOverRef.current = null
    dragBlockedRef.current = false
    setDragEntryId(null)
    setDragOver(null)
  }, [])

  const stopRecording = useCallback(() => {
    if (!recordingRef.current && !captureRef.current) return
    const wasRecording = recordingRef.current
    const trimStopClick = wasRecording && hookActiveRef.current
    const macroId = activeMacroRef.current
    recordingRef.current = false
    captureRef.current = null
    recordDownRef.current.clear()
    nativeDownRef.current.clear()
    if (hookActiveRef.current) {
      hookActiveRef.current = false
      stopNativeInputHook()
    }
    setRecording(false)
    setCapturingEntryId(null)
    setRecordDownIds([])
    setRecordLive(null)
    // 原生钩子会捕获到用户点击「停止录制」的那一下：像 旧版 TrimTrailingStopClick 一样，
    // 从末尾剔除最多 2 条鼠标动作（按下/抬起），避免把停止按钮的点击录进宏里。
    if (trimStopClick) {
      const target = getSessionState().config?.macros.find((item) => item.id === macroId)
      if (target && target.entries[target.entries.length - 1]?.isMouse) {
        let trimmed = false
        updateConfig((cfg) => {
          const nextMacros = cfg.macros.map((item) => {
            if (item.id !== macroId) return item
            const entries = [...item.entries]
            let removed = 0
            while (removed < 2 && entries.length > 0 && entries[entries.length - 1].isMouse) {
              entries.pop()
              removed += 1
            }
            if (removed === 0) return item
            trimmed = true
            return { ...item, entries }
          })
          return trimmed ? { ...cfg, macros: nextMacros } : cfg
        })
        if (trimmed) saveConfigDraftDebounced()
      }
    }
  }, [])

  const stopPlayback = useCallback(() => {
    playTokenRef.current += 1
    for (const id of playTimersRef.current) window.clearTimeout(id)
    playTimersRef.current.clear()
    playingRef.current = false
    setPlaying(false)
    setPlayStep(-1)
    setPlayTotal(0)
    setPlayCurrent(null)
    setPlayDownIds([])
    setPlayFlashIds([])
  }, [])

  // 从按键指派的宏磁贴跳转过来时，聚焦对应宏。
  useEffect(() => {
    if (!session.macroFocusId) return
    if (macros.some((item) => item.id === session.macroFocusId)) {
      stopRecording()
      stopPlayback()
      clearDragState()
      setActiveMacroId(session.macroFocusId)
    }
    clearMacroFocus()
  }, [session.macroFocusId, macros, stopRecording, stopPlayback, clearDragState])

  useEffect(() => {
    const el = document.querySelector<HTMLElement>(`.macro-item[data-macro-id="${activeMacroId}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeMacroId])

  // 切换宏时回到动作序列开头；手动添加/录制新动作时横向滚动到末尾。
  useEffect(() => {
    const el = entriesListRef.current
    if (el) el.scrollLeft = 0
  }, [activeMacroId])

  useEffect(() => {
    if (!revealEntriesEndRef.current) return
    revealEntriesEndRef.current = false
    const el = entriesListRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [activeMacro?.entries.length])

  const updateMacros = useCallback((updater: (list: MacroSlot[]) => MacroSlot[]) => {
    updateConfig((cfg) => ({ ...cfg, macros: updater(cfg.macros) }))
    saveConfigDraftDebounced()
  }, [])

  const updateActiveMacro = useCallback(
    (updater: (macro: MacroSlot) => MacroSlot) => {
      updateMacros((list) =>
        list.map((item) => (item.id === activeMacroRef.current ? updater(item) : item)),
      )
    },
    [updateMacros],
  )

  const patchMacroTrigger = useCallback(
    (trigger: MacroTrigger) => {
      if (playingRef.current) stopPlayback()
      const macroId = activeMacroRef.current
      dirtyTriggerRef.current.add(macroId)
      updateConfig((cfg) => ({
        ...cfg,
        macros: cfg.macros.map((item) =>
          item.id === macroId ? { ...item, playMode: trigger.playMode, count: trigger.count } : item,
        ),
        remap: {
          ...cfg.remap,
          profiles: cfg.remap.profiles.map((p) => syncMacroTriggerInProfile(p, macroId, trigger)),
        },
      }))
      saveConfigDraftDebounced()
    },
    [stopPlayback],
  )

  const addEntry = (key: string, isMouse: boolean, delayMs = 100, isDown = true) => {
    const entry: MacroEntry = {
      id: nextEntryId(activeMacroRef.current.toLowerCase()),
      key,
      isDown,
      isMouse,
      delayMs,
    }
    revealEntriesEndRef.current = true
    if (playingRef.current) stopPlayback()
    updateActiveMacro((macro) => ({ ...macro, entries: [...macro.entries, entry] }))
    return entry
  }

  const updateEntry = (entryId: string, patch: Partial<MacroEntry>) => {
    if (playingRef.current) stopPlayback()
    updateActiveMacro((macro) => ({
      ...macro,
      entries: macro.entries.map((entry) =>
        entry.id === entryId ? { ...entry, ...patch } : entry,
      ),
    }))
  }

  const deleteEntry = (entryId: string) => {
    if (playingRef.current) stopPlayback()
    updateActiveMacro((macro) => ({
      ...macro,
      entries: macro.entries.filter((entry) => entry.id !== entryId),
    }))
  }

  const reorderEntry = (draggedId: string, targetId: string, placeAfter: boolean) => {
    if (playingRef.current) stopPlayback()
    if (draggedId === targetId) return
    updateActiveMacro((macro) => {
      const from = macro.entries.findIndex((entry) => entry.id === draggedId)
      if (from < 0) return macro
      const entries = [...macro.entries]
      const [moved] = entries.splice(from, 1)
      const targetIndex = entries.findIndex((entry) => entry.id === targetId)
      if (targetIndex < 0) return macro
      entries.splice(placeAfter ? targetIndex + 1 : targetIndex, 0, moved)
      return { ...macro, entries }
    })
  }

  const handleEntryDragStart = (event: ReactDragEvent<HTMLDivElement>, entryId: string) => {
    if (lockedRef.current) {
      event.preventDefault()
      return
    }
    if (capturingEntryId) {
      captureRef.current = null
      setCapturingEntryId(null)
    }
    dragEntryRef.current = entryId
    dragOverRef.current = null
    setDragEntryId(entryId)
    setDragOver(null)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', entryId)
  }

  const handleEntryDragOver = (event: ReactDragEvent<HTMLDivElement>, entryId: string) => {
    const dragged = dragEntryRef.current
    if (!dragged || dragged === entryId || lockedRef.current) return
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
    if (!dragged || dragged === entryId || lockedRef.current) {
      clearDragState()
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const after = event.clientX > rect.left + rect.width / 2
    reorderEntry(dragged, entryId, after)
    clearDragState()
    const current = macros.find((item) => item.id === activeMacroRef.current)
    setStatus(`已调整「${macroDisplayName(activeMacroRef.current, current?.name)}」的动作顺序`)
  }

  const clearEntries = () => {
    if (lockedRef.current) return
    stopPlayback()
    captureRef.current = null
    setCapturingEntryId(null)
    updateActiveMacro((macro) => ({ ...macro, entries: [] }))
    const current = macros.find((item) => item.id === activeMacroRef.current)
    setStatus(`已清空「${macroDisplayName(activeMacroRef.current, current?.name)}」`)
  }

  const addKeyboardAction = () => {
    if (lockedRef.current) return
    const entry = addEntry('A', false)
    setCapturingEntryId(entry.id)
    setStatus('按下键盘上要使用的键')
  }

  const addMouseAction = () => {
    if (lockedRef.current) return
    addEntry('左键', true)
    setStatus('已添加鼠标动作')
  }

  const startPlayback = useCallback(() => {
    const macro = macros.find((item) => item.id === activeMacroRef.current)
    if (!macro || macro.entries.length === 0) {
      toast('当前宏还没有动作，先录制或添加动作', 'info')
      return
    }
    // 互斥：开始试放前先停止录制与按键捕获（同时停止原生钩子并清理停止点击）。
    stopRecording()
    clearDragState()
    stopPlayback()

    const token = playTokenRef.current + 1
    playTokenRef.current = token
    playingRef.current = true
    const entries = macro.entries.map((entry) => ({ ...entry }))
    const total = entries.length
    const down = new Set<string>()
    const flashTimers = new Map<string, number>()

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

    const flashKey = (keyId: string) => {
      setPlayFlashIds((prev) => (prev.includes(keyId) ? prev : [...prev, keyId]))
      const prev = flashTimers.get(keyId)
      if (prev != null) {
        window.clearTimeout(prev)
        playTimersRef.current.delete(prev)
      }
      const timeoutId = window.setTimeout(() => {
        playTimersRef.current.delete(timeoutId)
        flashTimers.delete(keyId)
        if (playTokenRef.current === token) {
          setPlayFlashIds((list) => list.filter((id) => id !== keyId))
        }
      }, 380)
      playTimersRef.current.add(timeoutId)
      flashTimers.set(keyId, timeoutId)
    }

    const runStep = (index: number) => {
      if (playTokenRef.current !== token) return
      const entry = entries[index]
      setPlayStep(index)
      setPlayCurrent({
        kind: entry.isMouse ? 'mouse' : 'key',
        label: entry.key,
        isDown: entry.isDown,
      })
      if (!entry.isMouse) {
        const keyId = macroKeyToKeyId(entry.key)
        if (keyId) {
          flashKey(keyId)
          if (entry.isDown) down.add(keyId)
          else down.delete(keyId)
          setPlayDownIds([...down])
        }
      }
      // S99 宏的 delay 是动作后延时：先执行动作，再等待这个动作的 delayMs。
      // 0 延时步骤至少保留 50ms，让本地预览的按下/松开看得见；不改变写入键盘的数据。
      const rawWait = Math.max(0, Math.min(65530, entry.delayMs || 0))
      if (index + 1 < total) {
        schedule(() => runStep(index + 1), Math.max(50, rawWait))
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
        }, Math.max(420, rawWait))
      }
    }
    runStep(0)
  }, [macros, stopRecording, clearDragState, stopPlayback])

  const togglePlayback = () => {
    if (playingRef.current) {
      stopPlayback()
      return
    }
    startPlayback()
  }

  // 录制与单步按键捕获的共享写入逻辑（DOM 回退与原生全局钩子共用，始终读取最新 refs）。
  const appendRecorded = useCallback(
    (key: string, isDown: boolean, isMouse: boolean) => {
      const now = performance.now()
      const fixed = recordIntervalModeRef.current === 1
      const interval = Math.max(0, Math.min(65530, Math.round(recordIntervalMsRef.current || 0)))
      const lastAt = recordLastAtRef.current
      recordLastAtRef.current = now
      const entry: MacroEntry = {
        id: nextEntryId(activeMacroRef.current.toLowerCase()),
        key,
        isDown,
        isMouse,
        // S99 宏表里 delay 是「这个动作执行后等多久」：
        // 实际间隔模式下每个动作先记 0，下一个事件到来时回填上一个动作的间隔；
        // 默认间隔模式下每个动作都写固定毫秒（最后一个动作也写）。
        delayMs: fixed ? interval : 0,
      }
      revealEntriesEndRef.current = true
      updateActiveMacro((macro) => {
        let entries = macro.entries
        if (!fixed && lastAt !== null && entries.length > 0) {
          const gap = Math.max(0, Math.min(65530, Math.round(now - lastAt)))
          entries = entries.map((item, index) =>
            index === entries.length - 1 ? { ...item, delayMs: gap } : item,
          )
        }
        return { ...macro, entries: [...entries, entry] }
      })
    },
    [updateActiveMacro],
  )

  const pushRecordLive = useCallback((next: Omit<PreviewLive, 'tick'>) => {
    recordTickRef.current += 1
    setRecordLive({ ...next, tick: recordTickRef.current })
  }, [])

  /** 单步捕获到按键（鼠标或键盘）：填入当前捕获中的动作，并结束捕获。 */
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

  /** 录制期间追加一条键盘 / 鼠标动作（含预览高亮）。 */
  const recordCapturedEntry = useCallback(
    (key: string, isDown: boolean, isMouse: boolean) => {
      if (isMouse) {
        pushRecordLive({ kind: 'mouse', label: key, isDown })
        appendRecorded(key, isDown, true)
        return
      }
      const keyId = macroKeyToKeyId(key)
      if (keyId) {
        if (isDown) recordDownRef.current.add(keyId)
        else recordDownRef.current.delete(keyId)
        setRecordDownIds([...recordDownRef.current])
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
    nativeDownRef.current.clear()
    setRecordDownIds([])
    setRecordLive(null)
    recordTickRef.current = 0
    recordClockRef.current = performance.now()
    recordLastAtRef.current = null
    recordingRef.current = true
    setRecording(true)
    setStatus('正在录制，按键盘或鼠标按键记录动作')
  }

  // 原生全局输入钩子（Node backend）：录入录制或单步捕获时启动，结束时停止。
  // 设备不是 Node backend 传输或启动失败时 hookActiveRef=false，由下方 DOM 监听回退。
  useEffect(() => {
    if (!hookWanted) return
    if (device?.transport !== 'node') return
    let cancelled = false
    const seq = hookSeqRef.current + 1
    hookSeqRef.current = seq
    void api.input
      .recordStart()
      .then((result) => {
        // 过期 / 已卸载 / 已取消的请求：cleanup 已发过 recordStop，这里不再操作钩子，
        // 避免把后续新一轮启动的钩子误停（StrictMode 双调用 / 快速切换）。
        if (cancelled || hookSeqRef.current !== seq) return
        if (!result.success) {
          hookActiveRef.current = false
          if (recordingRef.current) {
            toast('全局录制不可用，已切换为窗口内录制', 'info')
          }
          return
        }
        hookActiveRef.current = true
        // 原生命中列表重置：避免上一轮未收到抬起的键被当成重复按下过滤。
        nativeDownRef.current.clear()
        // 钩子启动前已经开始的录制/捕获，回退计时从此刻起算。
        recordClockRef.current = performance.now()
        recordLastAtRef.current = null
      })
      .catch(() => {
        if (!cancelled && hookSeqRef.current === seq) hookActiveRef.current = false
      })
    return () => {
      cancelled = true
      hookActiveRef.current = false
      stopNativeInputHook()
    }
  }, [hookWanted, device?.transport])

  // 原生捕获事件：与窗口内监听走同一套写入逻辑。
  useEffect(() => {
    const unsubscribe = api.input.onCaptured((event) => {
      if (!hookActiveRef.current) return
      const { name, down } = event
      if (!name) return
      const isMouse = (MOUSE_ENTRY_KEYS as readonly string[]).includes(name)
      // 钩子未上报目标窗口：键盘捕获 / 录制只接受键盘，滚轮等未识别输入忽略。
      if (captureRef.current) {
        if (!down) return
        applyCapturedKey(name, isMouse)
        if (!recordingRef.current) {
          hookActiveRef.current = false
          stopNativeInputHook()
        }
        return
      }
      if (!recordingRef.current) return
      if (!isMouse) {
        // 兜底过滤长按重复 keydown（钩子本身已过滤）：每次物理按下只接受一次 down。
        if (down) {
          if (nativeDownRef.current.has(name)) return
          nativeDownRef.current.add(name)
        } else {
          nativeDownRef.current.delete(name)
        }
      }
      recordCapturedEntry(name, down, isMouse)
    })
    return unsubscribe
  }, [applyCapturedKey, recordCapturedEntry])

  // 录制与单步按键捕获监听窗口内输入（DOM 回退），同时更新预览的实时高亮。
  // 原生钩子激活时跳过，避免同一事件被记录两次。
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null
      return Boolean(
        el &&
          (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable),
      )
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return
      const keyName = keyNameFromCode(event.code)
      if (!keyName) return
      if (captureRef.current) {
        event.preventDefault()
        if (hookActiveRef.current) return
        applyCapturedKey(keyName, false)
        return
      }
      if (!recordingRef.current || event.repeat) return
      event.preventDefault()
      // 原生钩子已接管：仅阻止窗口内默认行为（避免触发按钮/快捷键），不重复记录。
      if (hookActiveRef.current) return
      recordCapturedEntry(keyName, true, false)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (hookActiveRef.current) return
      if (!recordingRef.current || captureRef.current || isTypingTarget(event.target)) return
      const keyName = keyNameFromCode(event.code)
      if (!keyName) return
      recordCapturedEntry(keyName, false, false)
    }

    const shouldIgnoreMouse = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null
      if (!el?.closest) return false
      return Boolean(
        el.closest('[data-macro-record]') ||
          el.closest('.lighting__editor') ||
          el.closest('.lighting__preview') ||
          el.closest('.ws-bottom'),
      )
    }

    const onMouseDown = (event: MouseEvent) => {
      if (hookActiveRef.current) return
      if (!recordingRef.current || captureRef.current || shouldIgnoreMouse(event.target)) return
      const name = mouseButtonNameFromCode(event.button)
      if (!name) return
      recordCapturedEntry(name, true, true)
    }

    const onMouseUp = (event: MouseEvent) => {
      if (hookActiveRef.current) return
      if (!recordingRef.current || captureRef.current || shouldIgnoreMouse(event.target)) return
      const name = mouseButtonNameFromCode(event.button)
      if (!name) return
      recordCapturedEntry(name, false, true)
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('mouseup', onMouseUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('mouseup', onMouseUp, true)
    }
  }, [applyCapturedKey, recordCapturedEntry])

  // 离开页面时结束录制、按键捕获、原生钩子和试放计时器。
  useEffect(() => {
    return () => {
      recordingRef.current = false
      captureRef.current = null
      hookSeqRef.current += 1
      if (hookActiveRef.current) {
        hookActiveRef.current = false
        stopNativeInputHook()
      }
      playTokenRef.current += 1
      for (const id of playTimersRef.current) window.clearTimeout(id)
      playTimersRef.current.clear()
    }
  }, [])

  const selectMacro = (macroId: string) => {
    if (macroId === activeMacroId) return
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)
    setActiveMacroId(macroId)
    setStatus('')
  }

  const writeMacroToKeyboard = async () => {
    if (!activeMacro) {
      toast('请先选择一个宏', 'info')
      return
    }
    if (!device?.connected) {
      const msg = '设备未连接'
      setStatus(msg)
      toast(msg, 'error')
      return
    }
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)
    const sendable = macros.filter(isMacroSendable).length

    // 触发方式修改后，需要把绑定了这些宏的按键层一并写入；否则设备端仍按旧 playMode/count 执行。
    // 触发方式/名称会同步到所有 profile，因此按全部 profile 检测受影响层，避免只检查当前 profile 漏层。
    // 写入内容仍是当前激活 profile 的该层（设备反映当前 profile）；当前 profile 该层没有任何绑定时不额外入队，
    // 避免向 Node backend 发送空 bindings 触发「当前没有可写入的键位改动」。
    const dirtyMacros = dirtyTriggerRef.current
    const dirtyLayerIds = dirtyLayerRef.current
    const layersToWrite: LayerId[] = []
    const allProfiles = remap?.profiles?.length ? remap.profiles : profile ? [profile] : []
    if (profile && (dirtyMacros.size > 0 || dirtyLayerIds.size > 0)) {
      for (const layer of LAYER_TABS) {
        const hasActiveBindings = Object.keys(profile.layers[layer.id] ?? {}).length > 0
        const triggerChanged =
          dirtyMacros.size > 0 &&
          allProfiles.some((item) =>
            Object.values(item.layers[layer.id] ?? {}).some(
              (binding) => binding.category === 'macro' && dirtyMacros.has(binding.target),
            ),
          )
        if (
          dirtyLayerIds.has(layer.id) ||
          (triggerChanged && hasActiveBindings)
        ) {
          layersToWrite.push(layer.id)
        }
      }
    }

    if (sendable === 0 && layersToWrite.length === 0) {
      const msg = '没有可同步的宏，请先录制或添加动作'
      setStatus(msg)
      toast(msg, 'info')
      return
    }
    setWriting(true)
    try {
      const requests =
        layersToWrite.length > 0 && profile
          ? layersToWrite.map((layer) => ({
              layer,
              index: layerIndex(layer),
              bindings: serializeLayerBindings(profile, layer),
            }))
          : [{ layer: 'default' as LayerId, index: 0, bindings: [] }]

      let lastMessage = ''
      for (let i = 0; i < requests.length; i += 1) {
        const request = requests[i]
        const result = await api.keymap.apply({
          deviceId: device.id,
          layer: request.index,
          bindings: request.bindings,
          macros,
          forceMacros: i === 0,
        })
        if (!result.success) {
          const msg = result.message || '同步失败'
          setStatus(msg)
          toast(msg, 'error')
          return
        }
        lastMessage = result.message ?? ''
      }

      dirtyTriggerRef.current.clear()
      dirtyLayerRef.current.clear()
      if (layersToWrite.length > 0) {
        const layerNames = layersToWrite
          .map((layer) => LAYER_TABS.find((item) => item.id === layer)?.label ?? layer)
          .join('、')
        const msg = `已同步宏表，并更新 ${layerNames} 层按键绑定`
        setStatus(msg)
        toast(msg, 'success')
      } else {
        const msg = lastMessage || `已同步 ${sendable} 条宏到键盘`
        setStatus(msg)
        toast(msg, 'success')
      }
      const saved = await saveConfigDraft({ silent: true })
      if (!saved) toast('键盘已更新，但本机配置保存失败', 'error')
    } catch (error) {
      const msg = `同步失败：${error instanceof Error ? error.message : String(error)}`
      setStatus(msg)
      toast(msg, 'error')
    } finally {
      setWriting(false)
    }
  }

  const openRenameDialog = (macro: MacroSlot) => {
    stopRecording()
    stopPlayback()
    clearDragState()
    setMacroDialog({
      mode: 'rename',
      macroId: macro.id,
      value: (macro.name ?? macroDisplayName(macro.id)).slice(0, MACRO_NAME_MAX_LENGTH),
    })
  }

  const openDeleteDialog = (macro: MacroSlot) => {
    stopRecording()
    stopPlayback()
    clearDragState()
    setMacroDialog({
      mode: 'delete',
      macroId: macro.id,
      value: macroDisplayName(macro.id, macro.name),
    })
  }

  const confirmRenameMacro = (macroId: string, rawValue: string): boolean => {
    const value = rawValue.trim().slice(0, MACRO_NAME_MAX_LENGTH)
    if (!value) {
      toast('请输入宏名称', 'info')
      return false
    }
    const current = macros.find((item) => item.id === macroId)
    if (!current) return false
    // 输入默认展示名「宏 N」时清除自定义名称。
    const customName = value === macroDisplayName(macroId) ? undefined : value
    const display = macroDisplayName(macroId, customName)
    stopRecording()
    stopPlayback()
    clearDragState()
    updateConfig((cfg) => {
      const nextMacros = cfg.macros.map((item) => {
        if (item.id !== macroId) return item
        const next: MacroSlot = { ...item }
        if (customName) next.name = customName
        else delete next.name
        return next
      })
      const nextMacro = nextMacros.find((item) => item.id === macroId)
      if (!nextMacro) return { ...cfg, macros: nextMacros }
      return {
        ...cfg,
        macros: nextMacros,
        remap: {
          ...cfg.remap,
          profiles: cfg.remap.profiles.map((p) =>
            syncMacroTriggerInProfile(
              p,
              macroId,
              { playMode: nextMacro.playMode, count: nextMacro.count },
              display,
            ),
          ),
        },
      }
    })
    saveConfigDraftDebounced()
    const msg = `已重命名为「${display}」`
    setStatus(msg)
    toast(msg, 'success')
    return true
  }

  const confirmDeleteMacro = (macroId: string) => {
    const current = macros.find((item) => item.id === macroId)
    const oldName = current ? macroDisplayName(macroId, current.name) : macroDisplayName(macroId)
    stopRecording()
    stopPlayback()
    clearDragState()
    setCapturingEntryId(null)

    // 统计本地受影响的绑定：这些按键会改为绑定按键自身，并将相关层标记为待同步。
    let affectedBindings = 0
    const affectedLayers: string[] = []
    if (profile) {
      for (const layer of LAYER_TABS) {
        const count = Object.values(profile.layers[layer.id] ?? {}).filter(
          (binding) => binding.category === 'macro' && binding.target === macroId,
        ).length
        if (count > 0) {
          affectedBindings += count
          affectedLayers.push(layer.label)
          dirtyLayerRef.current.add(layer.id)
        }
      }
    }

    dirtyTriggerRef.current.delete(macroId)
    updateConfig((cfg) => ({
      ...cfg,
      macros: cfg.macros.map((item) =>
        item.id === macroId ? { id: item.id, playMode: 1, count: 1, entries: [] } : item,
      ),
      remap: {
        ...cfg.remap,
        profiles: cfg.remap.profiles.map((p) => removeMacroBindingsInProfile(p, macroId)),
      },
    }))
    saveConfigDraftDebounced()
    const msg = `已删除「${oldName}」`
    setStatus(msg)
    toast(msg, 'success')
    if (affectedBindings > 0) {
      const note = `已取消 ${affectedBindings} 个按键的宏指派（${affectedLayers.join('、')}），请同步宏表或到按键指派页写入键盘以同步设备端`
      setStatus(`${msg} · ${note}`)
      toast(note, 'info')
    }
  }

  const exportSelectedMacro = async () => {
    if (!activeMacro) {
      const msg = '请先选择一个宏再导出'
      setStatus(msg)
      toast(msg, 'info')
      return
    }
    if (busy) return
    setBusy(true)
    try {
      const file = await api.macro.exportDialog(activeMacro)
      if (!file) return
      const msg = `已导出「${macroDisplayName(activeMacro.id, activeMacro.name)}」`
      setStatus(msg)
      toast(msg, 'success')
    } catch (error) {
      toast(`导出失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const importMacros = async () => {
    if (busy) return
    setBusy(true)
    try {
      const incoming = await api.macro.importDialog()
      if (!incoming || incoming.length === 0) return
      stopRecording()
      stopPlayback()
      clearDragState()
      setCapturingEntryId(null)
      const { macros: next, touched, skipped } = mergeImportedMacros(macros, incoming)
      if (touched.length === 0) {
        const msg = '没有可导入的宏（没有可用槽位）'
        setStatus(msg)
        toast(msg, 'info')
        return
      }
      for (const id of touched) dirtyTriggerRef.current.add(id)
      const nextById = new Map(next.map((m) => [m.id, m]))
      updateConfig((cfg) => ({
        ...cfg,
        macros: next,
        remap: {
          ...cfg.remap,
          profiles: cfg.remap.profiles.map((p) => {
            let nextProfile = p
            for (const id of touched) {
              const macro = nextById.get(id)
              if (!macro) continue
              nextProfile = syncMacroTriggerInProfile(
                nextProfile,
                id,
                { playMode: macro.playMode, count: macro.count },
                macroDisplayName(id, macro.name),
              )
            }
            return nextProfile
          }),
        },
      }))
      saveConfigDraftDebounced()
      setActiveMacroId(touched[0])
      const msg =
        skipped > 0
          ? `已导入 ${touched.length} 个宏，${skipped} 个未导入`
          : `已导入 ${touched.length} 个宏`
      setStatus(msg)
      toast(msg, skipped > 0 ? 'info' : 'success')
    } catch (error) {
      toast(`导入失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const boundCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const layerEntries of Object.values(profile?.layers ?? {})) {
      for (const binding of Object.values(layerEntries)) {
        if (binding.category !== 'macro') continue
        counts[binding.target] = (counts[binding.target] ?? 0) + 1
      }
    }
    return counts
  }, [profile])

  const trailMap = useMemo(
    () => macroPreviewTrail({ entries: activeMacro?.entries ?? [] }),
    [activeMacro?.entries],
  )
  const trailKeyCount = Object.keys(trailMap).length
  const macroIssues = useMemo(
    () => validateMacro({ entries: activeMacro?.entries ?? [] }),
    [activeMacro?.entries],
  )
  const macroOverlay = useMemo<MacroKeyOverlay>(
    () => ({
      down: new Set(recording ? recordDownIds : playing ? playDownIds : []),
      flash: new Set(playing ? playFlashIds : []),
      trail: showTrail && !recording ? trailMap : {},
    }),
    [recording, playing, recordDownIds, playDownIds, playFlashIds, showTrail, trailMap],
  )

  if (!config || !activeMacro) {
    return (
      <div className="lighting lighting--empty">
        <span>正在读取宏配置…</span>
      </div>
    )
  }

  const activeMacroName = macroDisplayName(activeMacro.id, activeMacro.name)
  const boundForMacro = boundCounts[activeMacro.id] ?? 0
  const statusFallback = `${activeMacroName} · ${macroModeLabel(activeMacro.playMode)}`

  const previewProgress =
    playing && playTotal > 0 ? Math.max(0, Math.min(1, (playStep + 1) / playTotal)) : 0
  const liveInfo: PreviewLive | null = recording ? recordLive : playing ? playCurrent : null
  const liveKey = liveInfo
    ? `${liveInfo.kind}-${liveInfo.label}-${liveInfo.isDown ? 'down' : 'up'}-${
        liveInfo.tick ?? playStep
      }`
    : 'idle'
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
        : '在键盘预览上试放当前宏（不会写入键盘）'
  return (
    <div className="lighting remap-page remap-page--macro">
      <div className="lighting__preview">
        <div className="remap-preview-stage">
          <KeyboardBoard
            macroOverlay={macroOverlay}
            connection={device?.connection === 'wireless' ? 'wireless' : 'usb'}
          />
          <aside className="macro-preview-panel" aria-label="宏预览控制">
            <div className="macro-preview-panel__main">
              <Tooltip content={playTooltip}>
                <button
                  type="button"
                  className={`macro-preview-play${playing ? ' is-playing' : ''}`}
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
              <div className="macro-preview-toggles">
                <Tooltip content="循环播放当前宏">
                  <button
                    type="button"
                    className={`macro-preview-toggle${loopPlayback ? ' is-active' : ''}`}
                    aria-pressed={loopPlayback}
                    onClick={() => setLoopPlayback((prev) => !prev)}
                  >
                    <Repeat size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    循环
                  </button>
                </Tooltip>
                <Tooltip content="在键盘上标记当前宏用到的按键与顺序">
                  <button
                    type="button"
                    className={`macro-preview-toggle${showTrail ? ' is-active' : ''}`}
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
              className="macro-preview-status"
              data-macro-preview-status
              data-state={recording ? 'recording' : playing ? 'playing' : 'idle'}
              aria-live="polite"
            >
              <div className="macro-preview-status__top">
                <span className="macro-preview-status__title" data-preview-title>
                  <span className="macro-preview-status__dot" aria-hidden="true" />
                  {previewTitle}
                </span>
                <span className="macro-preview-status__count">{previewCount}</span>
              </div>
              <div className="macro-preview-progress" aria-hidden="true">
                <span style={{ transform: `scaleX(${previewProgress})` }} />
              </div>
              {liveInfo ? (
                <div
                  key={liveKey}
                  className={`macro-preview-live${liveInfo.kind === 'mouse' ? ' is-mouse' : ''}${
                    liveInfo.isDown ? ' is-down' : ''
                  }`}
                  data-preview-live={liveInfo.kind}
                >
                  {liveInfo.kind === 'mouse' ? (
                    <MousePointer2
                      size={12}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : (
                    <Keyboard
                      size={12}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  <span>{liveInfo.label}</span>
                  <em>{liveInfo.isDown ? '按下' : '松开'}</em>
                </div>
              ) : (
                <div className="macro-preview-meta">
                  {recording
                    ? '等待键盘或鼠标输入'
                    : activeMacro.entries.length === 0
                      ? '先录制或添加动作'
                      : showTrail
                        ? `轨迹 ${trailKeyCount} 键`
                        : '轨迹已隐藏'}
                </div>
              )}
              {macroIssues.length > 0 && (
                <Tooltip content={macroIssues.join('；')}>
                  <span className="macro-preview-warn" data-preview-warn role="status">
                    <TriangleAlert
                      size={11}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {macroIssues.length} 项需处理
                  </span>
                </Tooltip>
              )}
            </div>
          </aside>
        </div>
      </div>

      <section className="lighting__editor remap-editor" aria-label="宏编辑">
        <div className="editor-grid remap-editor-grid">
          {/* 左栏：宏列表 */}
          <div className="editor-col editor-col--effects">
            <div className="editor-col__title">
              <h3>宏</h3>
              <div className="macro-head-actions">
                <span className="mini-pill">{macros.length} 个</span>
                <Tooltip content="从 JSON 导入宏配置">
                  <button
                    type="button"
                    className="icon-action-btn icon-action-btn--sm"
                    aria-label="导入宏"
                    disabled={busy}
                    onClick={() => void importMacros()}
                  >
                    <Download size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </button>
                </Tooltip>
                <Tooltip content={activeMacro ? '导出当前选中的宏' : '请先选择一个宏再导出'}>
                  <button
                    type="button"
                    className="icon-action-btn icon-action-btn--sm"
                    aria-label="导出当前宏"
                    disabled={busy || !activeMacro}
                    onClick={() => void exportSelectedMacro()}
                  >
                    <Upload size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </button>
                </Tooltip>
              </div>
            </div>
            <div className="macro-list" role="list" aria-label="宏列表">
              <div className="macro-list__scroll">
                {macros.map((macro, index) => {
                  const selected = macro.id === activeMacroId
                  const bound = boundCounts[macro.id] ?? 0
                  const displayName = macroDisplayName(macro.id, macro.name)
                  return (
                    <div
                      key={macro.id}
                      role="listitem"
                      className={`macro-item${selected ? ' is-active' : ''}`}
                      data-macro-id={macro.id}
                    >
                      <button
                        type="button"
                        className="macro-item__main"
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => selectMacro(macro.id)}
                      >
                        <span className="macro-item__num" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="macro-item__body">
                          <span className="macro-item__top">
                            <span className="macro-item__name">{displayName}</span>
                            {bound > 0 && <span className="macro-item__bound">已绑 {bound}</span>}
                          </span>
                          <span className="macro-item__meta">{macroSummary(macro)}</span>
                        </span>
                      </button>
                      <div className="macro-item__actions">
                        <Tooltip content="重命名宏">
                          <button
                            type="button"
                            className="macro-item__action"
                            aria-label={`重命名 ${displayName}`}
                            onClick={() => openRenameDialog(macro)}
                          >
                            <Pencil size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                          </button>
                        </Tooltip>
                        <Tooltip content="删除宏">
                          <button
                            type="button"
                            className="macro-item__action macro-item__action--danger"
                            aria-label={`删除 ${displayName}`}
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
          <div className="editor-col editor-col--tuning macro-editor-col">
            <div className="editor-col__title">
              <div className="macro-title-left">
                <h3>宏编辑</h3>
                <span className="mini-pill" data-macro-active>
                  {activeMacroName}
                </span>
              </div>
              <div className="macro-toolbar">
                <Tooltip
                  content={
                    playing
                      ? '试放中，先停止试放'
                      : recording
                        ? '停止录制'
                        : '录制键盘与鼠标动作'
                  }
                >
                  <button
                    type="button"
                    className={`macro-record-btn${recording ? ' is-recording' : ''}`}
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
                <Tooltip
                  content={
                    activeMacro.entries.length === 0
                      ? '当前宏没有动作'
                      : playing
                        ? '试放中，先停止试放'
                        : '清空当前宏的全部动作'
                  }
                >
                  <button
                    type="button"
                    className="icon-action-btn icon-action-btn--sm"
                    aria-label="清空动作"
                    disabled={activeMacro.entries.length === 0 || locked}
                    onClick={clearEntries}
                  >
                    <Eraser size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </button>
                </Tooltip>
              </div>
            </div>

            <div className="macro-modebar">
              <Segmented
                className="macro-mode-tabs"
                ariaLabel="播放方式"
                activeIndex={Math.max(
                  0,
                  PLAY_MODES.findIndex((mode) => mode.value === activeMacro.playMode),
                )}
                count={PLAY_MODES.length}
              >
                {PLAY_MODES.map((mode) => {
                  const active = activeMacro.playMode === mode.value
                  return (
                    <Tooltip key={mode.value} content={mode.hint}>
                      <button
                        type="button"
                        className={`segmented__btn${active ? ' is-active' : ''}`}
                        data-macro-mode={mode.value}
                        aria-pressed={active}
                        disabled={locked}
                        onClick={() =>
                          patchMacroTrigger({ playMode: mode.value, count: activeMacro.count })
                        }
                      >
                        {mode.label}
                      </button>
                    </Tooltip>
                  )
                })}
              </Segmented>
              <div className="macro-interval-field" data-macro-interval>
                <span className="macro-interval-field__label">录制间隔</span>
                <select
                  className="macro-interval-select"
                  aria-label="录制间隔模式"
                  value={recordIntervalMode}
                  disabled={locked}
                  onChange={(event) => setRecordIntervalMode(Number(event.target.value) === 1 ? 1 : 0)}
                >
                  <option value={0}>实际间隔</option>
                  <option value={1}>默认间隔</option>
                </select>
                {recordIntervalMode === 1 && (
                  <span className="macro-interval-ms">
                    <input
                      type="number"
                      min={0}
                      max={65530}
                      value={recordIntervalMs}
                      aria-label="默认间隔毫秒"
                      disabled={locked}
                      onChange={(event) => {
                        const next = Number(event.target.value)
                        setRecordIntervalMs(
                          Math.max(0, Math.min(65530, Math.round(Number.isFinite(next) ? next : 0))),
                        )
                      }}
                    />
                    <em>MS</em>
                  </span>
                )}
              </div>
              {activeMacro.playMode === 1 && (
                <label className="macro-count-field" data-macro-count>
                  <span>次数</span>
                  <input
                    type="number"
                    min={1}
                    max={255}
                    value={activeMacro.count}
                    className="macro-count-input"
                    aria-label="次数"
                    disabled={locked}
                    onChange={(event) =>
                      patchMacroTrigger({
                        playMode: 1,
                        count: clampCount(Number(event.target.value)),
                      })
                    }
                  />
                  <span>次</span>
                </label>
              )}
              <span className="macro-modebar__meta">
                {boundForMacro > 0 ? `已绑定 ${boundForMacro} 个按键` : '未绑定按键'}
              </span>
            </div>

            <div
              className={`macro-actions-panel${recording ? ' is-recording' : ''}${
                playing ? ' is-playing' : ''
              }`}
            >
              {activeMacro.entries.length === 0 ? (
                <div className="macro-actions__empty">
                  <span className="macro-actions__empty-icon" aria-hidden="true">
                    <ListPlus
                      size={19}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </span>
                  <strong>还没有动作</strong>
                  <span>
                    {recording
                      ? '现在按下键盘或鼠标按键，动作会依次记录在这里'
                      : '点击「开始录制」，或用下方按钮手动添加动作'}
                  </span>
                </div>
              ) : (
                <div className="macro-actions__list" role="list" ref={entriesListRef}>
                  {activeMacro.entries.map((entry, index) => (
                    <div
                      key={entry.id}
                      className={`macro-action-card${dragEntryId === entry.id ? ' is-dragging' : ''}`}
                      role="listitem"
                      data-macro-entry
                      data-drop={
                        dragOver?.id === entry.id ? (dragOver.after ? 'after' : 'before') : undefined
                      }
                      draggable={!locked}
                      onMouseDown={(event) => {
                        const target = event.target as HTMLElement
                        dragBlockedRef.current = Boolean(
                          target.closest('input, select, button, textarea, label'),
                        )
                      }}
                      onDragStart={(event) => {
                        if (dragBlockedRef.current) {
                          event.preventDefault()
                          return
                        }
                        handleEntryDragStart(event, entry.id)
                      }}
                      onDragOver={(event) => handleEntryDragOver(event, entry.id)}
                      onDragLeave={(event) => handleEntryDragLeave(event, entry.id)}
                      onDrop={(event) => handleEntryDrop(event, entry.id)}
                      onDragEnd={clearDragState}
                    >
                      <div className="macro-action-card__top">
                        <Tooltip content="拖动卡片调整顺序">
                          <span className="macro-action-card__grip">
                            <GripVertical size={13} strokeWidth={2} />
                          </span>
                        </Tooltip>
                        <span className="macro-action-card__index">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="macro-action-card__kind">
                          {entry.isMouse ? '鼠标' : '键盘'}
                        </span>
                        <div className="macro-action-card__tools">
                          <Tooltip content="删除这条动作">
                            <button
                              type="button"
                              className="mini-icon-btn mini-icon-btn--danger"
                              disabled={locked}
                              aria-label="删除动作"
                              onClick={() => deleteEntry(entry.id)}
                            >
                              <Trash2 size={12} strokeWidth={2} />
                            </button>
                          </Tooltip>
                        </div>
                      </div>
                      {entry.isMouse ? (
                        <select
                          className="macro-action-card__keycap macro-action-card__keycap--select"
                          value={entry.key}
                          aria-label="鼠标按键"
                          disabled={locked}
                          onChange={(event) =>
                            updateEntry(entry.id, { key: event.target.value })
                          }
                        >
                          {(MOUSE_ENTRY_KEYS as readonly string[]).includes(entry.key) ? (
                            MOUSE_ENTRY_KEYS.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))
                          ) : (
                            <>
                              <option value={entry.key}>{entry.key}</option>
                              {MOUSE_ENTRY_KEYS.map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                            </>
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
                            className={`macro-action-card__keycap${capturingEntryId === entry.id ? ' is-capturing' : ''}`}
                            disabled={locked}
                            onClick={() => {
                              const next = capturingEntryId === entry.id ? null : entry.id
                              captureRef.current = next
                              setCapturingEntryId(next)
                            }}
                          >
                            {capturingEntryId === entry.id ? '按键…' : entry.key}
                          </button>
                        </Tooltip>
                      )}
                      <div className="macro-action-card__meta">
                        <Tooltip
                          content={
                            entry.isDown ? '当前为按下，点击改为松开' : '当前为松开，点击改为按下'
                          }
                        >
                          <button
                            type="button"
                            className={`macro-action-card__state${entry.isDown ? ' is-down' : ''}`}
                            aria-label={entry.isDown ? '按下' : '松开'}
                            aria-pressed={entry.isDown}
                            disabled={locked}
                            onClick={() => updateEntry(entry.id, { isDown: !entry.isDown })}
                          >
                            {entry.isDown ? '按下' : '松开'}
                          </button>
                        </Tooltip>
                        <label className="macro-delay-field">
                          <span>延时</span>
                          <input
                            type="number"
                            min={0}
                            max={65530}
                            value={entry.delayMs}
                            aria-label="延时毫秒"
                            disabled={locked}
                            onChange={(event) =>
                              updateEntry(entry.id, {
                                delayMs: clampDelay(Number(event.target.value)),
                              })
                            }
                          />
                          <span>ms</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <footer className="macro-footer">
              <div className="macro-footer__add">
                <button
                  type="button"
                  className="mini-btn"
                  disabled={locked}
                  onClick={addKeyboardAction}
                >
                  <Plus size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  按键
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={locked}
                  onClick={addMouseAction}
                >
                  <Plus size={12} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  鼠标
                </button>
              </div>
              <span className="macro-footer__status" data-macro-status aria-live="polite">
                {status || statusFallback}
              </span>
              <Tooltip content={offline ? '设备未连接' : '同步宏表到键盘；若修改过触发方式、导入或删除宏，会一并更新相关按键层绑定'}>
                <button
                  type="button"
                  className="mini-btn mini-btn--primary macro-footer__write"
                  aria-label="同步宏表到键盘"
                  disabled={writing || offline}
                  onClick={() => void writeMacroToKeyboard()}
                >
                  <Upload size={13} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  {writing ? '同步中…' : '同步宏表'}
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
        {macroDialog && (
          macroDialog.mode === 'rename' ? (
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
                    prev ? { ...prev, value: event.target.value } : prev,
                  )
                }
              />
              <div className="ui-modal__actions">
                <button type="button" className="mini-btn" onClick={() => setMacroDialog(null)}>
                  取消
                </button>
                <button
                  type="submit"
                  className="mini-btn mini-btn--primary"
                  disabled={!macroDialog.value.trim()}
                >
                  保存
                </button>
              </div>
            </form>
          ) : (
            <div className="ui-modal__card" role="document">
              <h4>删除宏</h4>
              <p className="macro-dialog__text">
                删除「{macroDialog.value}」后，动作记录和已绑定的按键会一并移除，槽位保留为空。
              </p>
              <div className="ui-modal__actions">
                <button type="button" className="mini-btn" onClick={() => setMacroDialog(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="mini-btn macro-dialog__danger"
                  onClick={() => {
                    confirmDeleteMacro(macroDialog.macroId)
                    setMacroDialog(null)
                  }}
                >
                  删除
                </button>
              </div>
            </div>
          )
        )}
      </FadeModal>
    </div>
  )
}