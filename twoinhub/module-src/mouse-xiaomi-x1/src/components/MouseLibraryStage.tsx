import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface LibraryItem {
  group: string
  header: ReactNode
  body: ReactNode
}

type LibraryPhase = 'idle' | 'leaving' | 'entering' | 'crossing'
type LibraryVariant = 'lift' | 'cross'

interface LibraryState {
  shownGroup: string
  phase: LibraryPhase
  variant: LibraryVariant
}

// Timings kept in sync with mouse.css.
const LIFT_LEAVE_MS = 90
const LIFT_ENTER_MS = 400
const CROSS_MS = 320

const BOARD_GROUPS = new Set(['keyboard', 'combo'])

export interface MouseLibraryStageProps {
  group: string
  header: ReactNode
  children: ReactNode
}

/**
 * 按键指派功能库分类切换舞台（对齐键盘 RemapLibraryStage）：
 * - 非棋盘分类之间（如 常规 ↔ 宏）主体在同层交叉淡入淡出，标题保持静止；
 * - 涉及键盘 / 组合键棋盘分类时先淡出，再上浮淡入（棋盘分类没有标题）。
 */
export function MouseLibraryStage({ group, header, children }: MouseLibraryStageProps) {
  const currentItem: LibraryItem = { group, header, body: children }
  const latestRef = useRef(currentItem)
  latestRef.current = currentItem

  const [state, setState] = useState<LibraryState>({
    shownGroup: group,
    phase: 'idle',
    variant: 'lift',
  })
  const stateRef = useRef(state)
  stateRef.current = state

  const lastShownRef = useRef<LibraryItem>(currentItem)
  if (state.phase !== 'leaving' && group === state.shownGroup) {
    lastShownRef.current = currentItem
  }
  const frozenRef = useRef<LibraryItem | null>(null)

  const leaveTimerRef = useRef<number | null>(null)
  const enterTimerRef = useRef<number | null>(null)
  const crossTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const reduceRef = useRef(false)

  const clearLeave = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }
  const clearEnter = () => {
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current)
      enterTimerRef.current = null
    }
  }
  const clearCross = () => {
    if (crossTimerRef.current !== null) {
      window.clearTimeout(crossTimerRef.current)
      crossTimerRef.current = null
    }
  }

  useEffect(() => {
    mountedRef.current = true
    reduceRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return () => {
      mountedRef.current = false
      clearLeave()
      clearEnter()
      clearCross()
    }
  }, [])

  useLayoutEffect(() => {
    const current = stateRef.current

    if (group === current.shownGroup) {
      if (current.phase === 'leaving') {
        clearLeave()
        clearEnter()
        clearCross()
        setState({ shownGroup: group, phase: 'entering', variant: 'lift' })
        enterTimerRef.current = window.setTimeout(() => {
          enterTimerRef.current = null
          if (!mountedRef.current) return
          setState((prev) =>
            prev.shownGroup === group && prev.phase === 'entering' ? { ...prev, phase: 'idle' } : prev,
          )
        }, LIFT_ENTER_MS)
      }
      return
    }

    if (reduceRef.current) {
      clearLeave()
      clearEnter()
      clearCross()
      frozenRef.current = null
      lastShownRef.current = currentItem
      setState({ shownGroup: group, phase: 'idle', variant: 'lift' })
      return
    }

    const useVariant: LibraryVariant =
      BOARD_GROUPS.has(current.shownGroup) || BOARD_GROUPS.has(group) ? 'lift' : 'cross'

    if (useVariant === 'cross') {
      clearLeave()
      clearEnter()
      clearCross()
      frozenRef.current = lastShownRef.current
      setState({ shownGroup: group, phase: 'crossing', variant: 'cross' })
      crossTimerRef.current = window.setTimeout(() => {
        crossTimerRef.current = null
        if (!mountedRef.current) return
        frozenRef.current = null
        setState((prev) =>
          prev.shownGroup === group && prev.phase === 'crossing' ? { ...prev, phase: 'idle' } : prev,
        )
      }, CROSS_MS)
      return
    }

    // 已在淡出中：由定时器取最新目标分类。
    if (current.phase === 'leaving' && leaveTimerRef.current !== null) return

    clearEnter()
    clearCross()
    frozenRef.current = lastShownRef.current
    setState({ shownGroup: current.shownGroup, phase: 'leaving', variant: 'lift' })
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      if (!mountedRef.current) return
      const target = latestRef.current
      lastShownRef.current = target
      setState({ shownGroup: target.group, phase: 'entering', variant: 'lift' })
      enterTimerRef.current = window.setTimeout(() => {
        enterTimerRef.current = null
        if (!mountedRef.current) return
        setState((prev) => (prev.phase === 'entering' ? { ...prev, phase: 'idle' } : prev))
      }, LIFT_ENTER_MS)
    }, LIFT_LEAVE_MS)
  }, [group, header, children])

  const frozen = frozenRef.current

  if (state.phase === 'crossing' && frozen) {
    return (
      <div className="mouse-library-stage" data-library-phase={state.phase}>
        {header}
        <div className="mouse-library-layers">
          <div className="swap-stage__layer swap-stage__layer--out" key={`out:${frozen.group}`}>
            {frozen.body}
          </div>
          <div className="swap-stage__layer swap-stage__layer--in" key={`in:${state.shownGroup}`}>
            {children}
          </div>
        </div>
      </div>
    )
  }

  if (state.phase === 'leaving' && frozen) {
    return (
      <div
        className="mouse-library-stage mouse-library-stage--leaving"
        data-library-phase={state.phase}
      >
        {frozen.header}
        {frozen.body}
      </div>
    )
  }

  if (state.phase === 'entering') {
    return (
      <div
        className="mouse-library-stage mouse-library-stage--entering"
        data-library-phase={state.phase}
      >
        {header}
        {children}
      </div>
    )
  }

  return (
    <div className="mouse-library-stage" data-library-phase="idle">
      {header}
      {children}
    </div>
  )
}
