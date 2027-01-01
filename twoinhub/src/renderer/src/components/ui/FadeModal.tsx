import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface FadeModalProps {
  open: boolean
  label: string
  children: ReactNode
  /** Called when the user presses Esc or clicks the backdrop. Omit to disable dismissal. */
  onClose?: () => void
}

/**
 * Simple modal backdrop/card with enter + exit transition. When `open` turns false the
 * last rendered content stays mounted for ~120ms so the backdrop and card can fade out.
 */
const FOCUSABLE_SELECTOR =
  'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export function FadeModal({ open, label, children, onClose }: FadeModalProps) {
  const [rendered, setRendered] = useState(open)
  const [closing, setClosing] = useState(false)
  const lastChildrenRef = useRef<ReactNode>(children)
  const onCloseRef = useRef(onClose)
  const rootRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  onCloseRef.current = onClose
  // Capture the opener during render (before React applies autoFocus inside the modal).
  if (open && !wasOpenRef.current) {
    if (!rootRef.current?.contains(document.activeElement)) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
    }
  }
  wasOpenRef.current = open
  if (open) lastChildrenRef.current = children

  useEffect(() => {
    if (!open) return
    const frame = document.querySelector<HTMLElement>('.app-frame')
    if (frame) frame.inert = true
    const focusables = (): HTMLElement[] => {
      const root = rootRef.current
      if (!root) return []
      return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
    }
    const raf = window.requestAnimationFrame(() => {
      const root = rootRef.current
      if (!root) return
      if (root.contains(document.activeElement)) return
      const auto = root.querySelector<HTMLElement>('[autofocus], [data-autofocus]')
      ;(auto ?? focusables()[0] ?? root).focus()
    })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!onCloseRef.current) return
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const root = rootRef.current
      if (!root) return
      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown, true)
      if (frame) frame.inert = false
    }
  }, [open])

  // Restore focus only after the closing card has actually unmounted; focusing an element
  // inside the still-fading dialog would let its removal drop focus back to <body>.
  useEffect(() => {
    if (open || rendered) return
    const previous = previousFocusRef.current
    previousFocusRef.current = null
    if (previous?.isConnected) previous.focus()
  }, [open, rendered])

  useEffect(() => {
    if (open) {
      setRendered(true)
      setClosing(false)
      return
    }
    if (!rendered) return
    setClosing(true)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(
      () => {
        setRendered(false)
        setClosing(false)
      },
      reduce ? 0 : 120,
    )
    return () => window.clearTimeout(timer)
  }, [open, rendered])

  if (!open && !rendered) return null
  // Portal to body so the fixed overlay escapes page-level stacking contexts
  // (e.g. .workspace z-index:1 under .topbar z-index:20).
  return createPortal(
    <div
      ref={rootRef}
      tabIndex={-1}
      className={`ui-modal${closing ? ' ui-modal--closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        if (!open || !onCloseRef.current) return
        onCloseRef.current()
      }}
    >
      {open ? children : lastChildrenRef.current}
    </div>,
    document.body,
  )
}
