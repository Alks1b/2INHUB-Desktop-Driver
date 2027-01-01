import {
  MOUSE_BOARD_COLUMNS,
  MOUSE_BOARD_ROWS,
  type MouseBoardKey,
} from '../data/keyboardBoard'

export interface MouseKeyBoardProps {
  keys: MouseBoardKey[]
  activeUsages?: Set<number>
  onPick: (key: MouseBoardKey) => void
  ariaLabel?: string
  className?: string
}

/** Full 108-key ANSI on-screen keyboard (same board language as the keyboard module's BaseBoard). */
export function MouseKeyBoard({
  keys,
  activeUsages,
  onPick,
  ariaLabel = '键盘按键',
  className,
}: MouseKeyBoardProps) {
  return (
    <div className={`mouse-board${className ? ` ${className}` : ''}`} role="group" aria-label={ariaLabel}>
      {keys.map((key) => {
        const disabled = key.usage === null
        const active = key.usage !== null && Boolean(activeUsages?.has(key.usage))
        return (
          <button
            key={key.id}
            type="button"
            className={`mouse-board__key${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
            disabled={disabled}
            data-base-key={key.target}
            aria-label={disabled ? `键盘按键 ${key.target}（鼠标不支持）` : `键盘按键 ${key.target}`}
            aria-pressed={active || undefined}
            onClick={() => {
              if (key.usage !== null) onPick(key)
            }}
            style={{
              left: `calc(${(key.x / MOUSE_BOARD_COLUMNS) * 100}% + var(--mouse-board-inset, 2px))`,
              top: `calc(${(key.row / MOUSE_BOARD_ROWS) * 100}% + var(--mouse-board-inset, 2px))`,
              width: `calc(${(key.w / MOUSE_BOARD_COLUMNS) * 100}% - var(--mouse-board-inset, 2px) - var(--mouse-board-inset, 2px))`,
              height: `calc(${(key.span / MOUSE_BOARD_ROWS) * 100}% - var(--mouse-board-inset, 2px) - var(--mouse-board-inset, 2px))`,
            }}
          >
            <span>{key.label}</span>
          </button>
        )
      })}
    </div>
  )
}
