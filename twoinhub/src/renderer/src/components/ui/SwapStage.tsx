import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export type SwapStageVariant = 'fade' | 'lift' | 'cross'

export interface SwapStageProps {
  /** Identity of the content currently requested. */
  contentKey: string
  children: ReactNode
  className?: string
  leavingMs?: number
  enteringMs?: number
  /** Slower, gentler cross-fade for the floating right-side lighting action panel content swaps. */
  soft?: boolean
  /**
   * Transition style:
   * - fade: quick sequential fade (default)
   * - lift: quick fade out, then a gentle upward fade-in
   * - cross: outgoing and incoming content overlap in the same layer (opacity cross-fade)
   */
  variant?: SwapStageVariant
}

type SwapPhase = 'idle' | 'leaving' | 'entering' | 'crossing'

interface SwapState {
  shownKey: string
  phase: SwapPhase
  soft: boolean
  variant: SwapStageVariant
}

// Timings kept in sync with the CSS rules in workspace.css.
const SOFT_LEAVE_MS = 170
const SOFT_ENTER_MS = 270
const LIFT_LEAVE_MS = 90
const LIFT_ENTER_MS = 400
const CROSS_IN_MS = 320

/**
 * Swaps content in place without touching surrounding layout:
 * - fade: outgoing subtree fades out briefly, then the new subtree fades in.
 * - lift: outgoing fades out, then the new subtree lifts up slightly while fading in.
 * - cross: both subtrees overlap in the same grid cell and cross-fade simultaneously.
 *
 * The outer wrapper stays mounted so surrounding cards/layout never jump. Only opacity /
 * transform are animated (compositor friendly), and the outgoing subtree is frozen during
 * the fade-out. Rapid key changes converge on the last requested key.
 */
export function SwapStage({
  contentKey,
  children,
  className = '',
  leavingMs = 70,
  enteringMs = 140,
  soft = false,
  variant = 'fade',
}: SwapStageProps) {
  const [state, setState] = useState<SwapState>({
    shownKey: contentKey,
    phase: 'idle',
    soft: false,
    variant,
  })
  const stateRef = useRef(state)
  stateRef.current = state

  const latestRef = useRef({ key: contentKey, node: children })
  latestRef.current = { key: contentKey, node: children }

  // Latest live subtree for state.shownKey; when a new key arrives before React renders,
  // this still holds the outgoing subtree from the previous committed render.
  const lastShownRef = useRef<{ key: string; node: ReactNode }>({ key: contentKey, node: children })
  if (state.phase !== 'leaving' && contentKey === state.shownKey) {
    lastShownRef.current = { key: state.shownKey, node: children }
  }
  const frozenRef = useRef<{ key: string; node: ReactNode } | null>(null)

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

  // Paint the leaving/crossing state synchronously before the browser paints the new subtree,
  // so a changed key never flashes the new content before its fade-in.
  useLayoutEffect(() => {
    const current = stateRef.current

    if (contentKey === current.shownKey) {
      if (current.phase === 'leaving') {
        const useSoft = current.soft
        const useVariant = current.variant
        const enterDuration =
          useVariant === 'lift'
            ? LIFT_ENTER_MS
            : useSoft
              ? SOFT_ENTER_MS
              : enteringMs
        clearLeave()
        clearEnter()
        setState({ shownKey: contentKey, phase: 'entering', soft: useSoft, variant: useVariant })
        enterTimerRef.current = window.setTimeout(() => {
          enterTimerRef.current = null
          if (!mountedRef.current) return
          setState((prev) =>
            prev.shownKey === contentKey && prev.phase === 'entering'
              ? { ...prev, phase: 'idle', soft: false }
              : prev,
          )
        }, enterDuration)
      }
      return
    }

    if (reduceRef.current) {
      clearLeave()
      clearEnter()
      clearCross()
      frozenRef.current = null
      lastShownRef.current = { key: contentKey, node: children }
      setState({ shownKey: contentKey, phase: 'idle', soft: false, variant })
      return
    }

    // Same-layer cross-fade: keep the outgoing subtree on top of the incoming one in the
    // same grid cell and fade both simultaneously.
    if (variant === 'cross') {
      clearLeave()
      clearEnter()
      clearCross()
      frozenRef.current = { key: current.shownKey, node: lastShownRef.current.node }
      setState({ shownKey: contentKey, phase: 'crossing', soft: false, variant: 'cross' })
      crossTimerRef.current = window.setTimeout(() => {
        crossTimerRef.current = null
        if (!mountedRef.current) return
        frozenRef.current = null
        setState((prev) =>
          prev.shownKey === contentKey && prev.phase === 'crossing'
            ? { ...prev, phase: 'idle' }
            : prev,
        )
      }, CROSS_IN_MS)
      return
    }

    // Already fading out: the pending timer will pick up the latest key.
    if (current.phase === 'leaving' && leaveTimerRef.current !== null) return

    clearEnter()
    clearCross()
    frozenRef.current = { key: current.shownKey, node: lastShownRef.current.node }
    const useSoft = Boolean(soft)
    const leaveDuration = variant === 'lift' ? LIFT_LEAVE_MS : useSoft ? SOFT_LEAVE_MS : leavingMs
    const enterDuration = variant === 'lift' ? LIFT_ENTER_MS : useSoft ? SOFT_ENTER_MS : enteringMs
    setState({ shownKey: current.shownKey, phase: 'leaving', soft: useSoft, variant })
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      if (!mountedRef.current) return
      const target = latestRef.current
      lastShownRef.current = { key: target.key, node: target.node }
      setState({ shownKey: target.key, phase: 'entering', soft: useSoft, variant })
      enterTimerRef.current = window.setTimeout(() => {
        enterTimerRef.current = null
        if (!mountedRef.current) return
        setState((prev) => (prev.phase === 'entering' ? { ...prev, phase: 'idle', soft: false } : prev))
      }, enterDuration)
    }, leaveDuration)
  }, [contentKey, leavingMs, enteringMs, soft, variant])

  const crossing = state.phase === 'crossing'
  const leaving = state.phase === 'leaving'
  const pendingNewKey = contentKey !== state.shownKey
  const frozen = frozenRef.current

  let content: ReactNode
  if (crossing && frozen) {
    content = (
      <>
        <div className="swap-stage__layer swap-stage__layer--out" key={`out:${frozen.key}`}>
          {frozen.node}
        </div>
        <div className="swap-stage__layer swap-stage__layer--in" key={`in:${state.shownKey}`}>
          {children}
        </div>
      </>
    )
  } else if (leaving) {
    content = frozen?.node
  } else if (pendingNewKey) {
    content = lastShownRef.current.node
  } else {
    content = children
  }

  const classes = ['swap-stage']
  if (className) classes.push(className)
  if (state.variant === 'lift') classes.push('swap-stage--lift')
  if (state.soft) classes.push('swap-stage--soft')
  if (crossing) {
    classes.push('swap-stage--crossing')
  } else if (leaving || (pendingNewKey && !reduceRef.current && variant !== 'cross')) {
    classes.push('swap-stage--leaving')
  } else if (state.phase === 'entering') {
    classes.push('swap-stage--entering')
  }

  return (
    <div className={classes.join(' ')} data-swap-key={state.shownKey}>
      {content}
    </div>
  )
}
