import { Fragment, memo, useEffect, useRef } from 'react'
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'

import { Command as CommandIcon } from 'lucide-react'

import { Tooltip } from '@/components/ui/Tooltip'
import { KEYS, LAYOUT_HEIGHT, LAYOUT_WIDTH, type KeyDef } from '@/data/catalog'
import { mixHex, relativeLuminance } from '@/lib/color'


/**
 * 宏编辑页预览专用：与按键指派的角标/选中/拖放语义完全隔离，
 * 只负责宏试放与录制时的按键高亮。
 */
export interface MacroKeyOverlay {
  /** keyId 当前处于按下状态（试放中的 down 步骤 / 录制中物理按下的键）。 */
  down?: ReadonlySet<string>
  /** keyId 刚被触发，做一次短促的按下脉冲。 */
  flash?: ReadonlySet<string>
  /** keyId → 1 起始的动作顺序号，用于静态轨迹标记。 */
  trail?: Readonly<Record<string, number>>
}

export interface KeyAssignmentIndicator {
  /** Binding category, used to pick the dot color. */
  category: string
  /** Target display name, shown in the hover tooltip. */
  label: string
}

export interface KeyboardBoardProps {
  /** Static LED colors (LED index -> hex). Used when colorSource is not provided. */
  ledColors?: Record<number, string> | null
  /** Animated frame source: polled ~22fps, applied directly to DOM (no React re-render). */
  colorSource?: (() => Record<number, string>) | null
  /** Non-streaming pages: smoothly transition keycap color changes (streaming frames stay instant). */
  smoothColors?: boolean
  selectedKeyIds?: ReadonlySet<string>
  onKeyClick?: (key: KeyDef) => void
  onKeyContextMenu?: (event: ReactMouseEvent<HTMLButtonElement>, key: KeyDef) => void
  onKeyPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>, key: KeyDef) => void
  onKeyPointerEnter?: (event: ReactPointerEvent<HTMLButtonElement>, key: KeyDef) => void
  /** Remap page: keyId -> assignment indicator shown as a colored corner dot with a hover tooltip. */
  keyIndicators?: Record<string, KeyAssignmentIndicator> | null
  /** Remap page: keyId currently hovered by a dragged library command. */
  dropKeyId?: string | null
  /** Remap page: allow dragging a function onto a key. */
  onKeyDragOver?: (event: ReactDragEvent<HTMLButtonElement>, key: KeyDef) => void
  onKeyDrop?: (event: ReactDragEvent<HTMLButtonElement>, key: KeyDef) => void
  /** Macro page: playback / recording highlight overlay. */
  macroOverlay?: MacroKeyOverlay | null
  className?: string
  connection?: 'usb' | 'wireless'
  /** 键盘设置页：仅切换预览键名（Mac 布局为 Option / Command），不改变实际按键行为。 */
  macMode?: boolean
}

const MAC_PREVIEW_LABELS: Record<string, string> = {
  LWin: 'Option',
  LAlt: 'Command',
  RAlt: 'Command',
  RWin: 'Option',
}

type KeyLabelDisplay =
  | { kind: 'text'; text: string }
  | { kind: 'icon'; icon: 'win' | 'command' }

/** 预览键帽内容：Windows Win 键与 Mac Command 键使用图标，其余保持文字。 */
function keyLabelDisplay(raw: string, label: string, macMode: boolean): KeyLabelDisplay {
  if (macMode) {
    const macLabel = MAC_PREVIEW_LABELS[raw]
    if (macLabel === 'Command') return { kind: 'icon', icon: 'command' }
    if (macLabel) return { kind: 'text', text: macLabel }
  }
  if (raw === 'LWin' || raw === 'RWin') return { kind: 'icon', icon: 'win' }
  return { kind: 'text', text: label }
}

function WindowsKeyIcon() {
  return (
    <svg
      className="kb-key__icon kb-key__icon--win"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.2 5.55 10.4 4.6v6.95H3.2V5.55Zm8.25-1.07L20.8 3v8.55h-9.35V4.48ZM3.2 12.55h7.2v6.95l-7.2-1.05v-5.9Zm8.25 0h9.35V21l-9.35-1.35v-7.1Z" />
    </svg>
  )
}

// Must match --keycap-bg / --keycap-led-mix in tokens.css.
const KEYCAP_BASE = '#ECEDEE'
const KEYCAP_LED_MIX = 0.5

const KEY_STYLES: Record<string, CSSProperties> = Object.fromEntries(
  KEYS.map((key) => [
    key.id,
    {
      left: `${(key.x / LAYOUT_WIDTH) * 100}%`,
      top: `${(key.y / LAYOUT_HEIGHT) * 100}%`,
      width: `${(key.w / LAYOUT_WIDTH) * 100}%`,
      height: `${(key.h / LAYOUT_HEIGHT) * 100}%`,
    },
  ]),
)

interface KeyboardBoardKeysProps {
  keyEls: { current: Map<number, HTMLButtonElement> }
  selectedKeyIds?: ReadonlySet<string>
  onKeyClick?: (key: KeyDef) => void
  onKeyContextMenu?: (event: ReactMouseEvent<HTMLButtonElement>, key: KeyDef) => void
  onKeyPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>, key: KeyDef) => void
  onKeyPointerEnter?: (event: ReactPointerEvent<HTMLButtonElement>, key: KeyDef) => void
  keyIndicators: Record<string, KeyAssignmentIndicator> | null
  dropKeyId: string | null
  onKeyDragOver?: (event: ReactDragEvent<HTMLButtonElement>, key: KeyDef) => void
  onKeyDrop?: (event: ReactDragEvent<HTMLButtonElement>, key: KeyDef) => void
  macroOverlay: MacroKeyOverlay | null
  macMode: boolean
}

/** Key grid is isolated behind memo so preview-only updates skip 97 key vnodes. */
const KeyboardBoardKeys = memo(function KeyboardBoardKeys({
  keyEls,
  selectedKeyIds,
  onKeyClick,
  onKeyContextMenu,
  onKeyPointerDown,
  onKeyPointerEnter,
  keyIndicators,
  dropKeyId,
  onKeyDragOver,
  onKeyDrop,
  macroOverlay,
  macMode,
}: KeyboardBoardKeysProps) {
  return (
    <>
      {KEYS.map((key) => {
        const selected = selectedKeyIds?.has(key.id) ?? false
        const indicator = keyIndicators?.[key.id]
        const macroDown = macroOverlay?.down?.has(key.id) ?? false
        const macroFlash = macroOverlay?.flash?.has(key.id) ?? false
        const macroTrailOrder = macroOverlay?.trail?.[key.id]
        const macroTrail = macroTrailOrder != null
        const macLabel = macMode ? MAC_PREVIEW_LABELS[key.raw] : undefined
        const display = keyLabelDisplay(key.raw, key.label, macMode)
        const ariaLabel = macLabel
          ? `${key.raw} (${macLabel})`
          : display.kind === 'icon' && display.icon === 'win'
            ? `${key.raw} (Win)`
            : key.raw
        const button = (
          <button
            type="button"
            ref={(el) => {
              if (el) keyEls.current.set(key.led, el)
              else keyEls.current.delete(key.led)
            }}
            className={`kb-key${key.labelClass ? ` kb-key--${key.labelClass}` : ''}${macLabel ? ' kb-key--mac-label' : ''}${indicator ? ' kb-key--assigned' : ''}${macroDown ? ' kb-key--macro-down' : ''}${macroFlash ? ' kb-key--macro-flash' : ''}${macroTrail ? ' kb-key--macro-trail' : ''}`}
            data-selected={selected ? 'true' : undefined}
            data-assigned={indicator ? 'true' : undefined}
            data-drop={dropKeyId === key.id ? 'true' : undefined}
            style={KEY_STYLES[key.id]}
            tabIndex={-1}
            aria-label={ariaLabel}
            onClick={onKeyClick ? () => onKeyClick(key) : undefined}
            onPointerDown={
              onKeyPointerDown ? (event) => onKeyPointerDown(event, key) : undefined
            }
            onPointerEnter={
              onKeyPointerEnter ? (event) => onKeyPointerEnter(event, key) : undefined
            }
            onContextMenu={
              onKeyContextMenu
                ? (event) => {
                    event.preventDefault()
                    onKeyContextMenu(event, key)
                  }
                : undefined
            }
            onDragOver={
              onKeyDragOver
                ? (event) => {
                    event.preventDefault()
                    onKeyDragOver(event, key)
                  }
                : undefined
            }
            onDrop={
              onKeyDrop
                ? (event) => {
                    event.preventDefault()
                    onKeyDrop(event, key)
                  }
                : undefined
            }
          >
            <span className="kb-key__cap">
              <span
                className={`kb-key__label${display.kind === 'icon' ? ' kb-key__label--icon' : ''}`}
              >
                {display.kind === 'icon' ? (
                  display.icon === 'win' ? (
                    <WindowsKeyIcon />
                  ) : (
                    <CommandIcon
                      className="kb-key__icon kb-key__icon--command"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                  )
                ) : (
                  display.text
                )}
              </span>
              {indicator && (
                <span
                  className="kb-key__assign-dot"
                  data-category={indicator.category}
                  aria-hidden="true"
                />
              )}
              {macroTrail && (
                <span className="kb-key__macro-mark" aria-hidden="true">
                  {macroTrailOrder}
                </span>
              )}
            </span>
          </button>
        )
        if (!indicator) return <Fragment key={key.id}>{button}</Fragment>
        return (
          <Tooltip key={key.id} content={`${key.raw} → ${indicator.label}`} side="top">
            {button}
          </Tooltip>
        )
      })}
    </>
  )
})

export function KeyboardBoard({
  ledColors = null,
  colorSource = null,
  smoothColors = false,
  selectedKeyIds,
  onKeyClick,
  onKeyContextMenu,
  onKeyPointerDown,
  onKeyPointerEnter,
  keyIndicators = null,
  dropKeyId = null,
  onKeyDragOver,
  onKeyDrop,
  macroOverlay = null,
  className,
  macMode = false,
}: KeyboardBoardProps) {
  const keyEls = useRef(new Map<number, HTMLButtonElement>())
  const prevColors = useRef<Record<number, string>>({})

  const applyColors = (colors: Record<number, string> | null) => {
    for (const key of KEYS) {
      const el = keyEls.current.get(key.led)
      if (!el) continue
      const next = colors ? (colors[key.led] ?? null) : null
      const prev = prevColors.current[key.led] ?? null
      if (next === prev) continue
      if (next) {
        el.style.setProperty('--led', next)
        // Label contrast follows the actual blended keycap fill, without altering the fill itself.
        const fill = mixHex(KEYCAP_BASE, next, KEYCAP_LED_MIX)
        el.style.setProperty(
          '--keycap-lit-text',
          relativeLuminance(fill) < 0.19 ? '#ffffff' : '#111213',
        )
        el.classList.add('is-lit')
        prevColors.current[key.led] = next
      } else {
        el.classList.remove('is-lit')
        el.style.removeProperty('--led')
        el.style.removeProperty('--keycap-lit-text')
        delete prevColors.current[key.led]
      }
    }
  }

  useEffect(() => {
    if (!colorSource) {
      applyColors(ledColors ?? null)
      return
    }

    // Throttle to ~22fps and mutate CSS vars directly: avoids re-rendering 97 keys
    // every frame and keeps the animation off the React commit path.
    // Hidden (tray / minimized to tray): do not compute or touch the DOM at all and
    // stop the rAF loop; a 1s wake timer keeps the lifecycle alive so visibility
    // change resumes immediately. backgroundThrottling is disabled app-wide, so
    // without pausing here rAF would keep firing at full rate in hidden windows.
    let raf = 0
    let last = 0
    let wakeTimer = 0
    let paused = false
    const onVisibility = () => {
      if (document.hidden) {
        paused = true
        window.clearTimeout(wakeTimer)
        wakeTimer = window.setTimeout(() => {
          if (document.hidden) onVisibility()
        }, 1000)
      } else if (paused) {
        paused = false
        window.clearTimeout(wakeTimer)
        last = 0
        raf = window.requestAnimationFrame(tick)
      }
    }
    const tick = (now: number) => {
      if (document.hidden) {
        onVisibility()
        return
      }
      if (now - last >= 45) {
        last = now
        applyColors(colorSource())
      }
      raf = window.requestAnimationFrame(tick)
    }
    document.addEventListener('visibilitychange', onVisibility)
    if (document.hidden) onVisibility()
    else raf = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(wakeTimer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colorSource, ledColors])

  const interactive = Boolean(
    onKeyClick ||
      onKeyContextMenu ||
      onKeyPointerDown ||
      onKeyPointerEnter ||
      onKeyDragOver ||
      onKeyDrop,
  )

  return (
    <div
      className={`kb kb--s99${interactive ? ' kb--interactive' : ''}${macroOverlay ? ' kb--macro-preview' : ''}${smoothColors ? ' kb--smooth-colors' : ''}${className ? ` ${className}` : ''}`}
      data-mac-mode={macMode ? 'true' : undefined}
    >
      <div className="kb__frame" aria-hidden="true" />
      <div className="kb__board">
        <KeyboardBoardKeys
          keyEls={keyEls}
          selectedKeyIds={selectedKeyIds}
          onKeyClick={onKeyClick}
          onKeyContextMenu={onKeyContextMenu}
          onKeyPointerDown={onKeyPointerDown}
          onKeyPointerEnter={onKeyPointerEnter}
          keyIndicators={keyIndicators}
          dropKeyId={dropKeyId}
          onKeyDragOver={onKeyDragOver}
          onKeyDrop={onKeyDrop}
          macroOverlay={macroOverlay}
          macMode={macMode}
        />
      </div>
    </div>
  )
}
