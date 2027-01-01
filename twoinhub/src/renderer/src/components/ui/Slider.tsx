import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'

export interface SliderProps {
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
  label?: string
  display?: string
  minLabel?: string
  maxLabel?: string
  disabled?: boolean
  ariaLabel?: string
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

const HOLD_DELAY_MS = 140
const DRAG_THRESHOLD_PX = 3
const FALLBACK_THUMB_SIZE = 20

interface TrackGeo {
  left: number
  centerInset: number
  usable: number
}

export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  label,
  display,
  minLabel,
  maxLabel,
  disabled = false,
  ariaLabel,
}: SliderProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const stepsCount = step > 0 ? Math.max(1, Math.round((max - min) / step)) : 0
  const valueToRatio = useCallback(
    (next: number) =>
      max > min ? clamp01((Math.min(max, Math.max(min, next)) - min) / (max - min)) : 0,
    [min, max],
  )

  const [halo, setHalo] = useState(false)
  const [dragging, setDragging] = useState(false)

  const visualRef = useRef(0)
  const valueRef = useRef(value)
  const interactingRef = useRef(false)
  const animRef = useRef<number | null>(null)
  const holdTimerRef = useRef<number | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const geoRef = useRef<TrackGeo>({ left: 0, centerInset: FALLBACK_THUMB_SIZE / 2, usable: 1 })
  const pressRef = useRef({ active: false, pointerId: -1, startX: 0, startY: 0, moved: false })

  // Paint the continuous ratio straight to the DOM: no React render per pointermove / spring frame.
  const paintRatio = useCallback((ratio: number) => {
    const next = clamp01(ratio)
    visualRef.current = next
    const el = rootRef.current
    if (!el) return
    el.style.setProperty('--slider-ratio', String(next))
    if (next <= 0.0001) el.setAttribute('data-at-min', 'true')
    else el.removeAttribute('data-at-min')
    if (next >= 0.9999) el.setAttribute('data-at-max', 'true')
    else el.removeAttribute('data-at-max')
  }, [])

  const stopAnim = useCallback(() => {
    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current)
      animRef.current = null
    }
  }, [])

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }, [])

  // Release snap: slightly under-damped spring settles into the nearest detent with a small rebound.
  const startSnap = useCallback(
    (target: number) => {
      stopAnim()
      const startRatio = visualRef.current
      if (Math.abs(startRatio - target) < 0.0005) {
        interactingRef.current = false
        paintRatio(target)
        return
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        interactingRef.current = false
        paintRatio(target)
        return
      }

      let prevTime = performance.now()
      let x = startRatio
      let velocity = 0
      const stiffness = 240
      const damping = 23

      interactingRef.current = true
      const tick = (now: number) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - prevTime) / 1000))
        prevTime = now
        const substeps = Math.max(1, Math.ceil(dt / (1 / 180)))
        const h = dt / substeps
        for (let i = 0; i < substeps; i++) {
          const acceleration = -stiffness * (x - target) - damping * velocity
          velocity += acceleration * h
          x += velocity * h
        }
        if (Math.abs(x - target) < 0.0015 && Math.abs(velocity) < 0.025) {
          animRef.current = null
          interactingRef.current = false
          paintRatio(target)
          return
        }
        paintRatio(x)
        animRef.current = requestAnimationFrame(tick)
      }
      animRef.current = requestAnimationFrame(tick)
    },
    [paintRatio, stopAnim],
  )

  useLayoutEffect(() => {
    paintRatio(valueToRatio(valueRef.current))
  }, [paintRatio, valueToRatio])

  useEffect(() => {
    valueRef.current = value
    if (!interactingRef.current && !pressRef.current.active) {
      paintRatio(valueToRatio(value))
    }
  }, [value, min, max, paintRatio, valueToRatio])

  useEffect(() => {
    return () => {
      stopAnim()
      clearHoldTimer()
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [stopAnim, clearHoldTimer])

  const commitValue = (next: number) => {
    const normalized = Math.min(max, Math.max(min, next))
    if (normalized !== valueRef.current) {
      valueRef.current = normalized
      onChange(normalized)
    }
  }

  // Snap only after crossing the midpoint (with a small deadband) so steps do not flicker or jump early.
  const ratioToValue = (ratio: number, currentValue: number): number => {
    if (stepsCount <= 0) return Math.min(max, Math.max(min, min + ratio * (max - min)))
    const raw = ratio * stepsCount
    const currentIdx = Math.round((currentValue - min) / step)
    let idx = Math.round(raw)
    if (idx !== currentIdx) {
      const deadband = 0.06
      if (idx > currentIdx && raw < currentIdx + 0.5 + deadband) idx = currentIdx
      else if (idx < currentIdx && raw > currentIdx - 0.5 - deadband) idx = currentIdx
    }
    idx = Math.max(0, Math.min(stepsCount, idx))
    return Math.round((min + idx * step) * 1000) / 1000
  }

  // Cache track geometry at press time so pointermove never forces layout / style reads.
  const measureTrack = (): TrackGeo => {
    const el = rootRef.current
    if (!el) return geoRef.current
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    const cssThumb = parseFloat(style.getPropertyValue('--slider-thumb-size'))
    const thumbSize =
      Number.isFinite(cssThumb) && cssThumb > 0 ? cssThumb : FALLBACK_THUMB_SIZE
    const cssInset = parseFloat(style.getPropertyValue('--slider-thumb-inset'))
    const centerInset =
      Number.isFinite(cssInset) && cssInset >= 0 ? cssInset : thumbSize / 2
    return {
      left: rect.left,
      centerInset,
      usable: Math.max(1, rect.width - centerInset * 2),
    }
  }

  // Pointer x -> continuous track ratio, inset by half the thumb so the thumb stays under the finger.
  const getPointerRatio = (clientX: number): number => {
    const geo = geoRef.current
    return clamp01((clientX - geo.left - geo.centerInset) / geo.usable)
  }

  const finishPress = useCallback(() => {
    const press = pressRef.current
    if (!press.active) return
    press.active = false
    clearHoldTimer()
    cleanupRef.current?.()
    cleanupRef.current = null
    try {
      const root = rootRef.current
      if (root && press.pointerId >= 0 && root.hasPointerCapture(press.pointerId)) {
        root.releasePointerCapture(press.pointerId)
      }
    } catch {
      // ignore capture failures
    }
    setHalo(false)
    setDragging(false)
    startSnap(valueToRatio(valueRef.current))
  }, [clearHoldTimer, startSnap, valueToRatio])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return
    event.preventDefault()
    stopAnim()
    clearHoldTimer()
    cleanupRef.current?.()
    cleanupRef.current = null
    rootRef.current?.focus({ preventScroll: true })
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // ignore capture failures; window listeners still track the drag
    }

    geoRef.current = measureTrack()
    const pointerId = event.pointerId
    const press = {
      active: true,
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    }
    pressRef.current = press
    interactingRef.current = true
    setDragging(false)
    setHalo(false)

    const ratio = getPointerRatio(event.clientX)
    const targetValue = ratioToValue(ratio, valueRef.current)
    // Clicking the track springs from the current value to the clicked detent;
    // once the pointer moves past the drag threshold we follow the finger 1:1.
    commitValue(targetValue)
    startSnap(valueToRatio(targetValue))

    // Halo only appears when held (press-and-hold) or dragged; a quick click never shows it.
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null
      if (pressRef.current.active) setHalo(true)
    }, HOLD_DELAY_MS)

    const onWindowMove = (moveEvent: PointerEvent) => {
      if (!pressRef.current.active || moveEvent.pointerId !== pointerId) return
      if (!pressRef.current.moved) {
        const distance = Math.hypot(moveEvent.clientX - press.startX, moveEvent.clientY - press.startY)
        if (distance > DRAG_THRESHOLD_PX) {
          pressRef.current.moved = true
          clearHoldTimer()
          stopAnim()
          setHalo(true)
          setDragging(true)
        }
      }
      const nextRatio = getPointerRatio(moveEvent.clientX)
      paintRatio(nextRatio)
      commitValue(ratioToValue(nextRatio, valueRef.current))
    }
    const onWindowUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return
      finishPress()
    }
    const onWindowBlur = () => finishPress()
    const onResize = () => {
      geoRef.current = measureTrack()
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowMove)
      window.removeEventListener('pointerup', onWindowUp)
      window.removeEventListener('pointercancel', onWindowUp)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('resize', onResize)
    }
    window.addEventListener('pointermove', onWindowMove)
    window.addEventListener('pointerup', onWindowUp)
    window.addEventListener('pointercancel', onWindowUp)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('resize', onResize)
    cleanupRef.current = cleanup
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const current = valueRef.current
    let next: number | null = null
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = current + step
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        next = current - step
        break
      case 'Home':
        next = min
        break
      case 'End':
        next = max
        break
      case 'PageUp':
        next = current + step * 2
        break
      case 'PageDown':
        next = current - step * 2
        break
      default:
        return
    }
    event.preventDefault()
    const clamped = Math.min(max, Math.max(min, next))
    if (clamped !== current) {
      commitValue(clamped)
      startSnap(valueToRatio(clamped))
    }
  }

  return (
    <div className={`ui-slider${disabled ? ' is-disabled' : ''}`}>
      {(label || display) && (
        <div className="ui-slider__head">
          {label && <span className="ui-slider__label">{label}</span>}
          {display && <span className="ui-slider__value">{display}</span>}
        </div>
      )}
      <div
        ref={rootRef}
        className="ui-slider__root"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel ?? label ?? '滑块'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-orientation="horizontal"
        aria-disabled={disabled || undefined}
        data-halo={halo ? 'true' : undefined}
        data-dragging={dragging ? 'true' : undefined}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
      >
        <span className="ui-slider__track" aria-hidden="true">
          <span className="ui-slider__range" />
        </span>
        <span className="ui-slider__thumb-wrap" aria-hidden="true">
          <span className="ui-slider__thumb" />
        </span>
      </div>
      {(minLabel || maxLabel) && (
        <div className="ui-slider__scale">
          <span>{minLabel ?? ''}</span>
          <span>{maxLabel ?? ''}</span>
        </div>
      )}
    </div>
  )
}