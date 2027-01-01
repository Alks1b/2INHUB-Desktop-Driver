import type { CSSProperties, ReactNode } from 'react'

export interface SegmentedProps {
  /** Index of the active option (0-based). */
  activeIndex: number
  /** Total number of options; drives the sliding thumb width. */
  count: number
  ariaLabel?: string
  role?: string
  className?: string
  children: ReactNode
}

/**
 * Segmented control with a sliding highlight thumb.
 * Buttons keep the shared `.segmented__btn` styles; the white thumb slides between
 * options with a transform transition (same language as .mode-thumb / .perkey-view-thumb).
 */
export function Segmented({
  activeIndex,
  count,
  ariaLabel,
  role = 'group',
  className,
  children,
}: SegmentedProps) {
  const safeCount = Math.max(1, count)
  const safeIndex = Math.max(0, Math.min(safeCount - 1, activeIndex))
  const style = {
    '--seg-index': safeIndex,
    '--seg-count': safeCount,
  } as CSSProperties

  return (
    <div
      className={`segmented segmented--sliding${className ? ` ${className}` : ''}`}
      role={role}
      aria-label={ariaLabel}
      style={style}
    >
      <span className="segmented__thumb" aria-hidden="true" />
      {children}
    </div>
  )
}
