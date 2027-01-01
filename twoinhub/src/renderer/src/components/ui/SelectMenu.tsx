import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'

export interface SelectMenuOption<T extends string | number = number> {
  value: T
  label: string
}

export interface SelectMenuProps<T extends string | number = number> {
  ariaLabel: string
  value: T
  options: SelectMenuOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}

const MENU_GAP = 4
const VIEWPORT_MARGIN = 8
const MIN_MENU_WIDTH = 150

/**
 * Monochrome custom select (trigger + portaled option list).
 * Replaces the native <select> so the dropdown matches the app's glass surfaces,
 * pill radii and motion language. Opens upward when the trigger sits near the bottom.
 */
export function SelectMenu<T extends string | number>({
  ariaLabel,
  value,
  options,
  onChange,
  disabled = false,
}: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [menuSide, setMenuSide] = useState<'top' | 'bottom'>('bottom')
  const [menuStyle, setMenuStyle] = useState<{ left: number; top: number; width: number }>({
    left: 0,
    top: 0,
    width: MIN_MENU_WIDTH,
  })
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )
  const selected = options[selectedIndex] ?? null

  const close = (restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }

  const commit = (next: T) => {
    if (next !== value) onChange(next)
    close(true)
  }

  useLayoutEffect(() => {
    if (!open) return
    const trigger = triggerRef.current
    const menu = menuRef.current
    if (!trigger || !menu) return
    const rect = trigger.getBoundingClientRect()
    const menuHeight = menu.offsetHeight
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN
    const spaceAbove = rect.top - VIEWPORT_MARGIN
    const openAbove = spaceBelow < menuHeight + MENU_GAP && spaceAbove > spaceBelow
    const width = Math.min(
      Math.max(rect.width, MIN_MENU_WIDTH),
      window.innerWidth - VIEWPORT_MARGIN * 2,
    )
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN),
    )
    const top = openAbove
      ? Math.max(VIEWPORT_MARGIN, rect.top - menuHeight - MENU_GAP)
      : Math.min(rect.bottom + MENU_GAP, window.innerHeight - menuHeight - VIEWPORT_MARGIN)
    setMenuSide(openAbove ? 'top' : 'bottom')
    setMenuStyle({ left, top, width })
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    setActiveIndex(selectedIndex)
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onDismiss = () => setOpen(false)
    const onScroll = (event: Event) => {
      const target = event.target as Node | null
      if (target && menuRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('resize', onDismiss)
    window.addEventListener('blur', onDismiss)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('resize', onDismiss)
      window.removeEventListener('blur', onDismiss)
      window.removeEventListener('scroll', onScroll, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedIndex])

  useEffect(() => {
    if (!open) return
    const el = menuRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    el?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  const moveActive = (delta: number) => {
    if (options.length === 0) return
    setActiveIndex((prev) => (prev + delta + options.length) % options.length)
  }

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (!open) {
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Enter' ||
        event.key === ' '
      ) {
        event.preventDefault()
        setOpen(true)
      }
      return
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveActive(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        moveActive(-1)
        break
      case 'Home':
        event.preventDefault()
        setActiveIndex(0)
        break
      case 'End':
        event.preventDefault()
        setActiveIndex(options.length - 1)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (options[activeIndex]) commit(options[activeIndex].value)
        break
      case 'Escape':
        event.preventDefault()
        close(true)
        break
      case 'Tab':
        close()
        break
      default:
    }
  }

  return (
    <span className={`ui-select${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="ui-select__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (disabled) return
          if (open) close()
          else setOpen(true)
        }}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="ui-select__value">{selected?.label ?? ''}</span>
        <ChevronDown
          size={12}
          strokeWidth={2.2}
          className="ui-select__chevron"
          aria-hidden="true"
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="ui-select__menu"
            role="listbox"
            aria-label={ariaLabel}
            data-side={menuSide}
            style={menuStyle}
            onPointerDown={(event) => event.preventDefault()}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value
              return (
                <button
                  key={String(option.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-value={option.value}
                  data-active={index === activeIndex ? 'true' : undefined}
                  className={`ui-select__option${isSelected ? ' is-selected' : ''}${
                    index === activeIndex ? ' is-active' : ''
                  }`}
                  onPointerEnter={() => setActiveIndex(index)}
                  onClick={() => commit(option.value)}
                >
                  <span className="ui-select__option-label">{option.label}</span>
                  {isSelected ? (
                    <Check
                      size={13}
                      strokeWidth={2.4}
                      className="ui-select__check"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </span>
  )
}
