import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type DragEvent } from 'react'

import { MOUSE_BUTTON_SLOTS } from '@shared/config'
import type { ButtonBinding } from '@shared/config'
import {
  X1_BOTTOM_SHAPES,
  X1_BOTTOM_VB,
  X1_BOTTOM_VIEWBOX,
  X1_HOTSPOTS,
  X1_TOP_SHAPES,
  X1_TOP_VB,
  X1_TOP_VIEWBOX,
  type X1Shape,
} from './x1-preview-geometry'

/**
 * Xiaomi Mouse X1 vector preview (top / bottom).
 * - Mouse silhouette always uses compact viewBox `0 0 262 512` so the body fills its box.
 * - Interactive labels are HTML overlays at a fixed 11.5–12px screen size, with exact SVG
 *   leader lines computed from measured container geometry.
 * - Supports multi-button press highlight (`pressedButtonIds`) and order badges (`trailBadges`).
 */

export type MousePreviewView = 'top' | 'bottom'

export interface MousePreviewProps {
  view?: MousePreviewView
  buttons?: ButtonBinding[]
  selectedButtonId?: number | null
  onSelectButton?: (id: number) => void
  accentColor?: string
  /** Indicator RGB LED state (pass real `config.lighting`). */
  led?: { enabled: boolean; color: string; brightness: number }
  subtitles?: Record<number, string>
  interactive?: boolean
  /** @deprecated Kept for call compatibility — LED pill reflects `led` prop. */
  dpiIndicatorColor?: string
  hideCallouts?: boolean
  pressedButtonIds?: number[]
  trailBadges?: Record<number, number>
  className?: string
  onDropButton?: (buttonId: number, event: DragEvent) => void
}

function shapePaint(shape: X1Shape): { stroke: string; fill: string } {
  switch (shape.role) {
    case 'body-fill': return { stroke: 'none', fill: 'var(--x1-body-fill)' }
    case 'outline': return { stroke: 'var(--x1-stroke)', fill: 'var(--x1-body-fill)' }
    case 'wheel-well':
    case 'led-pill': return { stroke: 'var(--x1-stroke)', fill: 'var(--x1-inset-fill)' }
    case 'wheel-groove': return { stroke: 'var(--x1-stroke-soft)', fill: 'none' }
    case 'side-button': return { stroke: 'var(--x1-stroke)', fill: 'none' }
    case 'sensor':
    case 'switch':
    case 'dpi-button': return { stroke: 'var(--x1-stroke)', fill: 'var(--x1-inset-fill)' }
    case 'sensor-inner':
    case 'switch-inner':
    case 'dpi-button-inner': return { stroke: 'var(--x1-stroke-soft)', fill: 'none' }
    case 'sensor-lens': return { stroke: 'var(--x1-stroke)', fill: 'var(--x1-lens-fill)' }
    case 'divider-fill': return { stroke: 'none', fill: 'var(--x1-stroke)' }
    default: return { stroke: 'var(--x1-stroke-soft)', fill: 'none' }
  }
}

function VectorShapes({ shapes }: { shapes: X1Shape[] }) {
  return (
    <>
      {shapes.map((shape, idx) => {
        const paint = shapePaint(shape)
        const common = {
          fill: paint.fill,
          stroke: paint.stroke,
          strokeWidth: shape.strokeWidth ?? 2,
          strokeLinejoin: shape.strokeLinejoin ?? ('round' as const),
          strokeLinecap: shape.strokeLinecap,
          vectorEffect: 'non-scaling-stroke' as const,
          ...(shape.fillOpacity !== undefined ? { fillOpacity: shape.fillOpacity } : {}),
        }
        if (shape.tag === 'circle') {
          return <circle key={idx} cx={shape.cx} cy={shape.cy} r={shape.r} {...common} />
        }
        return shape.tag === 'rect' ? (
          <rect key={idx} x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx} {...common} />
        ) : (
          <path key={idx} d={shape.d} {...common} />
        )
      })}
    </>
  )
}

function LedPill({ led }: { led?: { enabled: boolean; color: string; brightness: number } }) {
  const ledOn = Boolean(led?.enabled)
  const color = ledOn ? led?.color ?? '#FFFFFF' : null
  const opacity = ledOn ? Math.max(0.3, Math.min(1, (led?.brightness ?? 100) / 100)) : 0.25
  return (
    <>
      {ledOn && color && (
        <rect x={118} y={201} width={27} height={13} rx={6} fill={color} opacity={opacity * 0.5} pointerEvents="none" />
      )}
      <rect
        x={123.802}
        y={206.006}
        width={15.107}
        height={3.132}
        rx={1.566}
        fill={color ?? 'var(--x1-inset-fill)'}
        opacity={opacity}
        pointerEvents="none"
      />
    </>
  )
}

function HotspotHighlight({ id, accent, pressed }: { id: number; accent?: string; pressed?: boolean }) {
  const hot = X1_HOTSPOTS.find((h) => h.id === id)
  if (!hot) return null
  const stroke = accent || 'var(--accent)'
  return (
    <svg x={hot.box.x} y={hot.box.y} width={hot.box.w} height={hot.box.h} viewBox={hot.vb.join(' ')} overflow="visible" pointerEvents="none">
      {hot.shapes.map((shape, i) =>
        shape.tag === 'rect' ? (
          <rect
            key={i} x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx}
            fill="var(--accent)" fillOpacity={pressed ? 0.4 : 0.18}
            stroke={i === 0 ? 'none' : stroke} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          />
        ) : (
          <path
            key={i} d={shape.d}
            fill="var(--accent)" fillOpacity={pressed ? 0.4 : 0.18}
            stroke={stroke} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          />
        ),
      )}
    </svg>
  )
}

/** Anchor points in mouse top-view 0..262 × 0..512 space. */
const TOP_ANCHORS: Record<number, { x: number; y: number }> = {
  1: { x: 66, y: 150 },
  2: { x: 196, y: 150 },
  3: { x: 131, y: 105 },
  5: { x: 20, y: 200 },
  4: { x: 22, y: 276 },
}

const TRAIL_BADGE_POS: Record<number, { x: number; y: number }> = {
  1: { x: 52, y: 118 },
  2: { x: 210, y: 118 },
  3: { x: 131, y: 58 },
  5: { x: 28, y: 196 },
  4: { x: 30, y: 252 },
}

/** Non-overlapping label slots (percentage of mouse viewBox height, labels centered via translateY(-50%)). */
const CALLOUT_SPECS: Array<{ id: number; side: 'left' | 'right'; yPct: number }> = [
  { id: 3, side: 'right', yPct: 8 },
  { id: 1, side: 'left', yPct: 13 },
  { id: 2, side: 'right', yPct: 32 },
  { id: 5, side: 'left', yPct: 40 },
  { id: 4, side: 'left', yPct: 67 },
]

/** Bottom-left DPI button geometry from the device bottom-shell skin (`keyset_right_mouse_back.svg`). */
const BOTTOM_DPI = { cx: 80.5884, cy: 294.551, r: 15.0283, hitR: 27, calloutY: 0.4 } as const
/** Bottom-right power switch geometry (non-programmable, static callout only). */
const BOTTOM_SWITCH = { cx: 226.85, cy: 295.05, calloutY: 0.58 } as const

interface LabelLayout {
  width: number
  height: number
  items: Array<{ id: number; left: number; top: number; width: number; points: string; ax: number; ay: number; active: boolean }>
}

export function MousePreview({
  view = 'top',
  buttons,
  selectedButtonId = null,
  onSelectButton,
  accentColor,
  led,
  subtitles,
  interactive = Boolean(onSelectButton),
  hideCallouts = false,
  pressedButtonIds,
  trailBadges,
  className,
  onDropButton,
}: MousePreviewProps) {
  const mapRef = useRef<HTMLDivElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [layout, setLayout] = useState<LabelLayout | null>(null)

  const subtitleFor = useCallback((id: number): string => {
    return (
      subtitles?.[id] ??
      buttons?.find((b) => b.buttonId === id)?.label ??
      MOUSE_BUTTON_SLOTS.find((s) => s.id === id)?.label ??
      ''
    )
  }, [buttons, subtitles])

  const activeIds = useMemo(() => {
    const set = new Set<number>()
    if (selectedButtonId !== null && selectedButtonId !== undefined) set.add(selectedButtonId)
    for (const id of pressedButtonIds ?? []) set.add(id)
    return [...set]
  }, [selectedButtonId, pressedButtonIds])

  const recomputeLayout = useCallback(() => {
    if (hideCallouts) {
      setLayout(null)
      return
    }
    const map = mapRef.current
    if (!map) return
    const mapRect = map.getBoundingClientRect()
    if (mapRect.width < 10 || mapRect.height < 10) return

    if (view === 'bottom') {
      const labelW = 112
      const left = mapRect.width + 12
      const specs = [
        { id: 11, anchor: BOTTOM_DPI, yPct: BOTTOM_DPI.calloutY, active: activeIds.includes(11) },
        { id: 0, anchor: BOTTOM_SWITCH, yPct: BOTTOM_SWITCH.calloutY, active: false },
      ]
      const items: LabelLayout['items'] = specs.map((spec) => {
        const ax = ((spec.anchor.cx - X1_BOTTOM_VB.x) / X1_BOTTOM_VB.w) * mapRect.width
        const ay = ((spec.anchor.cy - X1_BOTTOM_VB.y) / X1_BOTTOM_VB.h) * mapRect.height
        const top = spec.yPct * mapRect.height
        const pillEdgeX = left
        const elbowX = left - 7
        return {
          id: spec.id,
          left,
          top,
          width: labelW,
          points: `${ax.toFixed(1)},${ay.toFixed(1)} ${elbowX.toFixed(1)},${top.toFixed(1)} ${pillEdgeX.toFixed(1)},${top.toFixed(1)}`,
          ax,
          ay,
          active: spec.active,
        }
      })
      const next: LabelLayout = { width: mapRect.width, height: mapRect.height, items }
      setLayout((prev) => {
        if (
          prev &&
          prev.width === next.width &&
          prev.height === next.height &&
          prev.items.length === next.items.length &&
          prev.items.every((it, i) => it.left === next.items[i].left && it.top === next.items[i].top && it.width === next.items[i].width && it.points === next.items[i].points && it.active === next.items[i].active)
        ) return prev
        return next
      })
      return
    }

    const wrap = wrapRef.current
    if (!wrap) return
    const wrapRect = wrap.getBoundingClientRect()
    if (wrapRect.width < 10 || wrapRect.height < 10) return

    const wx = wrapRect.left - mapRect.left
    const wy = wrapRect.top - mapRect.top
    const ww = wrapRect.width
    const wh = wrapRect.height
    const gap = 12
    const desiredW = 124
    const sideLeftSpace = wx - gap - 4
    const sideRightSpace = mapRect.width - (wx + ww) - gap - 4
    const labelW = Math.max(96, Math.min(desiredW, sideLeftSpace, sideRightSpace))
    const actualGap = sideLeftSpace >= labelW ? Math.min(gap, sideLeftSpace - labelW) : gap

    const items: LabelLayout['items'] = []
    for (const spec of CALLOUT_SPECS) {
      const anchor = TOP_ANCHORS[spec.id]
      const ax = wx + ((anchor.x - X1_TOP_VB.x) / X1_TOP_VB.w) * ww
      const ay = wy + ((anchor.y - X1_TOP_VB.y) / X1_TOP_VB.h) * wh
      const top = wy + (spec.yPct / 100) * wh
      const left = spec.side === 'left'
        ? Math.max(4, wx - labelW - actualGap)
        : Math.min(mapRect.width - labelW - 4, wx + ww + gap)
      const pillEdgeX = spec.side === 'left' ? left + labelW : left
      const elbowX = spec.side === 'left' ? pillEdgeX + 7 : pillEdgeX - 7
      items.push({
        id: spec.id,
        left,
        top,
        width: labelW,
        points: `${ax.toFixed(1)},${ay.toFixed(1)} ${elbowX.toFixed(1)},${top.toFixed(1)} ${pillEdgeX.toFixed(1)},${top.toFixed(1)}`,
        ax,
        ay,
        active: activeIds.includes(spec.id),
      })
    }

    const next: LabelLayout = { width: mapRect.width, height: mapRect.height, items }
    setLayout((prev) => {
      if (
        prev &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.items.length === next.items.length &&
        prev.items.every((it, i) => it.left === next.items[i].left && it.top === next.items[i].top && it.width === next.items[i].width && it.points === next.items[i].points && it.active === next.items[i].active)
      ) return prev
      return next
    })
  }, [activeIds, hideCallouts, view])

  useLayoutEffect(() => {
    recomputeLayout()
    if (hideCallouts) return
    const map = mapRef.current
    if (!map || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', recomputeLayout)
      return () => window.removeEventListener('resize', recomputeLayout)
    }
    const ro = new ResizeObserver(() => recomputeLayout())
    ro.observe(map)
    if (wrapRef.current) ro.observe(wrapRef.current)
    const t = window.setTimeout(recomputeLayout, 60)
    return () => {
      window.clearTimeout(t)
      ro.disconnect()
    }
  }, [hideCallouts, view, recomputeLayout])

  useEffect(() => {
    // Recompute after fonts / styles settle.
    const id = window.setTimeout(recomputeLayout, 120)
    return () => window.clearTimeout(id)
  }, [recomputeLayout])

  const handleKey = (event: KeyboardEvent, id: number) => {
    if (!interactive) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelectButton?.(id)
    }
  }

  const handleDrop = (event: DragEvent, id: number) => {
    if (!onDropButton) return
    event.preventDefault()
    event.stopPropagation()
    onDropButton(id, event)
  }

  if (view === 'bottom') {
    const dpiActive = activeIds.includes(11)
    const dpiPressed = Boolean(pressedButtonIds?.includes(11))
    const dpiTrail = trailBadges?.[11]
    const dpiTitle = MOUSE_BUTTON_SLOTS.find((s) => s.id === 11)?.label ?? 'DPI 键'
    const dpiSubtitle = subtitleFor(11)
    const showDpiSub = Boolean(dpiSubtitle && dpiSubtitle !== dpiTitle)
    const hasCallouts = !hideCallouts
    return (
      <div className={`mouse-preview-bottom-box${className ? ` ${className}` : ''}`} ref={mapRef}>
        <svg
          className="mouse-svg mouse-svg--bottom"
          viewBox={X1_BOTTOM_VIEWBOX}
          role="img"
          aria-label="小米鼠标 X1 底部视图"
        >
          <VectorShapes shapes={X1_BOTTOM_SHAPES} />
          <rect x="147" y="287" width="11" height="16" rx="5" fill="var(--x1-lens-fill)" opacity="0.6" pointerEvents="none" />
          {dpiActive && (
            <circle
              cx={BOTTOM_DPI.cx} cy={BOTTOM_DPI.cy} r={BOTTOM_DPI.r}
              fill="var(--accent)" fillOpacity={dpiPressed ? 0.4 : 0.18}
              stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}
          {interactive && (
            <circle
              className="mouse-hotspot is-clickable"
              cx={BOTTOM_DPI.cx} cy={BOTTOM_DPI.cy} r={BOTTOM_DPI.hitR}
              onClick={() => onSelectButton?.(11)}
              onKeyDown={(e) => handleKey(e, 11)}
              onDragOver={onDropButton ? (e) => { e.preventDefault() } : undefined}
              onDrop={onDropButton ? (e) => handleDrop(e, 11) : undefined}
              role="button"
              tabIndex={0}
              aria-label="选择DPI 键"
            />
          )}
        </svg>
        {dpiTrail !== undefined && Number.isFinite(dpiTrail) && (
          <span
            className="mouse-trail-badge"
            style={{
              left: `${((BOTTOM_DPI.cx + 26 - X1_BOTTOM_VB.x) / X1_BOTTOM_VB.w) * 100}%`,
              top: `${((BOTTOM_DPI.cy - 34 - X1_BOTTOM_VB.y) / X1_BOTTOM_VB.h) * 100}%`,
            }}
            aria-hidden="true"
          >
            {dpiTrail}
          </span>
        )}
        {hasCallouts && layout && (
          <>
            <svg className="mouse-leader-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
              {layout.items.map((it) => (
                <g key={`bottom-leader-${it.id}`} className={`mouse-leader${it.active ? ' is-active' : ''}`}>
                  <polyline className="mouse-leader__line" points={it.points} />
                  <circle className="mouse-leader__dot" cx={it.ax} cy={it.ay} r={2.4} />
                </g>
              ))}
            </svg>
            {layout.items.map((it) => {
              if (it.id === 0) {
                return (
                  <div
                    key="bottom-power-callout"
                    className="mouse-callout-label mouse-callout-label--static"
                    style={{ left: it.left, top: it.top, width: it.width }}
                  >
                    <span className="mouse-callout-label__top">
                      <strong>电源开关</strong>
                    </span>
                    <span className="mouse-callout-label__sub">ON / OFF</span>
                  </div>
                )
              }
              const selected = selectedButtonId === 11
              const pressed = Boolean(pressedButtonIds?.includes(11))
              return (
                <button
                  key="bottom-dpi-callout"
                  type="button"
                  data-preview-label={11}
                  className={`mouse-callout-label${selected || pressed ? ' is-selected' : ''}${interactive ? ' is-clickable' : ''}`}
                  style={{ left: it.left, top: it.top, width: it.width }}
                  disabled={!interactive}
                  onClick={interactive ? () => onSelectButton?.(11) : undefined}
                  onDragOver={onDropButton ? (e) => { e.preventDefault() } : undefined}
                  onDrop={onDropButton ? (e) => { e.preventDefault(); e.stopPropagation(); handleDrop(e, 11) } : undefined}
                >
                  <span className="mouse-callout-label__top">
                    <strong>{dpiTitle}</strong>
                    <i className="mouse-callout-label__num">6</i>
                  </span>
                  {showDpiSub && <span className="mouse-callout-label__sub">{dpiSubtitle || '—'}</span>}
                </button>
              )
            })}
          </>
        )}
      </div>
    )
  }

  const hasCallouts = !hideCallouts
  return (
    <div className={`mouse-preview-map${hasCallouts ? ' has-callouts' : ' is-clean'}${className ? ` ${className}` : ''}`} ref={mapRef}>
      <div className="mouse-preview-svg-wrap" ref={wrapRef}>
        <svg className="mouse-svg" viewBox={X1_TOP_VIEWBOX} role="img" aria-label="小米鼠标 X1 顶视图">
          <VectorShapes shapes={X1_TOP_SHAPES} />
          <LedPill led={led} />

          {activeIds.map((id) => (
            <HotspotHighlight key={`hl-${id}`} id={id} accent={accentColor} pressed={pressedButtonIds?.includes(id)} />
          ))}

          {interactive &&
            X1_HOTSPOTS.map((hot) => (
              <rect
                key={`hit-${hot.id}`}
                className="mouse-hotspot is-clickable"
                x={hot.box.x} y={hot.box.y} width={hot.box.w} height={hot.box.h}
                rx={Math.min(hot.box.w, hot.box.h) * 0.24}
                onClick={() => onSelectButton?.(hot.id)}
                onKeyDown={(e) => handleKey(e, hot.id)}
                onDragOver={onDropButton ? (e) => { e.preventDefault() } : undefined}
                onDrop={onDropButton ? (e) => handleDrop(e, hot.id) : undefined}
                role="button"
                tabIndex={0}
                aria-label={`选择${hot.label}`}
              />
            ))}

        </svg>

        {trailBadges &&
          Object.entries(trailBadges).map(([key, order]) => {
            const id = Number(key)
            const pos = TRAIL_BADGE_POS[id]
            if (!pos || !Number.isFinite(order)) return null
            return (
              <span
                key={`trail-${id}`}
                className="mouse-trail-badge"
                style={{
                  left: `${((pos.x - X1_TOP_VB.x) / X1_TOP_VB.w) * 100}%`,
                  top: `${((pos.y - X1_TOP_VB.y) / X1_TOP_VB.h) * 100}%`,
                }}
                aria-hidden="true"
              >
                {order}
              </span>
            )
          })}
      </div>

      {hasCallouts && layout && (
        <>
          <svg className="mouse-leader-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
            {layout.items.map((it) => (
              <g key={it.id} className={`mouse-leader${it.active ? ' is-active' : ''}`}>
                <polyline className="mouse-leader__line" points={it.points} />
                <circle className="mouse-leader__dot" cx={it.ax} cy={it.ay} r={2.4} />
              </g>
            ))}
          </svg>
          {CALLOUT_SPECS.map((spec) => {
            const it = layout.items.find((x) => x.id === spec.id)!
            const selected = selectedButtonId === spec.id
            const pressed = Boolean(pressedButtonIds?.includes(spec.id))
            const title = MOUSE_BUTTON_SLOTS.find((s) => s.id === spec.id)?.label ?? `按键 ${spec.id}`
            const subtitle = subtitleFor(spec.id)
            const defaultTitle = title
            const showSub = Boolean(subtitle && subtitle !== defaultTitle)
            return (
              <button
                key={spec.id}
                type="button"
                data-preview-label={spec.id}
                className={`mouse-callout-label${selected || pressed ? ' is-selected' : ''}${interactive ? ' is-clickable' : ''}`}
                style={{ left: it.left, top: it.top, width: it.width }}
                disabled={!interactive}
                onClick={interactive ? () => onSelectButton?.(spec.id) : undefined}
                onDragOver={onDropButton ? (e) => { e.preventDefault() } : undefined}
                onDrop={onDropButton ? (e) => handleDrop(e, spec.id) : undefined}
              >
                <span className="mouse-callout-label__top">
                  <strong>{title}</strong>
                  <i className="mouse-callout-label__num">{spec.id}</i>
                </span>
                {showSub && <span className="mouse-callout-label__sub">{subtitle || '—'}</span>}
              </button>
            )
          })}
        </>
      )}
    </div>
  )
}
