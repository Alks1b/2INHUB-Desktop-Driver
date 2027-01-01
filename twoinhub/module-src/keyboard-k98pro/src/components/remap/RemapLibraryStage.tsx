import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import type { RemapLibraryTab } from '@/data/remap'

interface LibraryItem {
  tab: RemapLibraryTab
  header: ReactNode
  body: ReactNode
}

type LibraryPhase = 'idle' | 'leaving' | 'entering' | 'crossing'
type LibraryVariant = 'lift' | 'cross'

interface LibraryState {
  shownTab: RemapLibraryTab
  phase: LibraryPhase
  variant: LibraryVariant
}

// Timings kept in sync with workspace.css.
const LIFT_LEAVE_MS = 90
const LIFT_ENTER_MS = 400
const CROSS_MS = 320

export interface RemapLibraryStageProps {
  tab: RemapLibraryTab
  header: ReactNode
  children: ReactNode
}

/**
 * Function-library switch stage for 按键指派:
 * - Between non-keyboard categories (e.g. 鼠标功能 <-> 宏) the bodies cross-fade in the
 *   same layer while the "功能库" header stays completely static.
 * - Any switch involving 键盘按键 fades the old content out, then applies a gentle upward
 *   fade-in to the new content (header included when the target is a tile category).
 */
export function RemapLibraryStage({ tab, header, children }: RemapLibraryStageProps) {
  const currentItem: LibraryItem = { tab, header, body: children }
  const latestRef = useRef(currentItem)
  latestRef.current = currentItem

  const [state, setState] = useState<LibraryState>({
    shownTab: tab,
    phase: 'idle',
    variant: 'lift',
  })
  const stateRef = useRef(state)
  stateRef.current = state

  const lastShownRef = useRef<LibraryItem>(currentItem)
  if (state.phase !== 'leaving' && tab === state.shownTab) {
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

    if (tab === current.shownTab) {
      if (current.phase === 'leaving') {
        clearLeave()
        clearEnter()
        clearCross()
        setState({ shownTab: tab, phase: 'entering', variant: 'lift' })
        enterTimerRef.current = window.setTimeout(() => {
          enterTimerRef.current = null
          if (!mountedRef.current) return
          setState((prev) =>
            prev.shownTab === tab && prev.phase === 'entering' ? { ...prev, phase: 'idle' } : prev,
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
      setState({ shownTab: tab, phase: 'idle', variant: 'lift' })
      return
    }

    const useVariant: LibraryVariant =
      current.shownTab === 'keyboard' || tab === 'keyboard' ? 'lift' : 'cross'

    if (useVariant === 'cross') {
      clearLeave()
      clearEnter()
      clearCross()
      frozenRef.current = lastShownRef.current
      setState({ shownTab: tab, phase: 'crossing', variant: 'cross' })
      crossTimerRef.current = window.setTimeout(() => {
        crossTimerRef.current = null
        if (!mountedRef.current) return
        frozenRef.current = null
        setState((prev) =>
          prev.shownTab === tab && prev.phase === 'crossing' ? { ...prev, phase: 'idle' } : prev,
        )
      }, CROSS_MS)
      return
    }

    // Already fading out: the pending timer will pick up the latest requested tab.
    if (current.phase === 'leaving' && leaveTimerRef.current !== null) return

    clearEnter()
    clearCross()
    frozenRef.current = lastShownRef.current
    setState({ shownTab: current.shownTab, phase: 'leaving', variant: 'lift' })
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      if (!mountedRef.current) return
      const target = latestRef.current
      lastShownRef.current = target
      setState({ shownTab: target.tab, phase: 'entering', variant: 'lift' })
      enterTimerRef.current = window.setTimeout(() => {
        enterTimerRef.current = null
        if (!mountedRef.current) return
        setState((prev) => (prev.phase === 'entering' ? { ...prev, phase: 'idle' } : prev))
      }, LIFT_ENTER_MS)
    }, LIFT_LEAVE_MS)
  }, [tab, header, children])

  const frozen = frozenRef.current

  if (state.phase === 'crossing' && frozen) {
    return (
      <div className="remap-library-stage" data-library-phase={state.phase}>
        {header}
        <div className="remap-library-layers">
          <div className="swap-stage__layer swap-stage__layer--out" key={`out:${frozen.tab}`}>
            {frozen.body}
          </div>
          <div className="swap-stage__layer swap-stage__layer--in" key={`in:${state.shownTab}`}>
            {children}
          </div>
        </div>
      </div>
    )
  }

  if (state.phase === 'leaving' && frozen) {
    return (
      <div
        className="remap-library-stage remap-library-stage--leaving"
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
        className="remap-library-stage remap-library-stage--entering"
        data-library-phase={state.phase}
      >
        {header}
        {children}
      </div>
    )
  }

  return (
    <div className="remap-library-stage" data-library-phase="idle">
      {header}
      {children}
    </div>
  )
}
