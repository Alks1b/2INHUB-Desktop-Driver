import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'

import { PALETTE } from '@/data/palette'
import { clamp, hexToRgb, hsvToHex, normalizeHex, rgbToHsv } from '@/lib/color'

import { Tooltip } from './Tooltip'

export interface ColorPickerProps {
  value: string
  onChange: (hex: string) => void
  disabled?: boolean
  /** Rendered to the right of the 8 preset swatches (e.g. action buttons). */
  actions?: ReactNode
}

interface Hsv {
  h: number
  s: number
  v: number
}

function hsvFromHex(hex: string, prevHue = 0): Hsv {
  const rgb = hexToRgb(hex)
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b)
  return { h: hsv.s > 0.001 ? hsv.h : prevHue, s: hsv.s, v: hsv.v }
}

export function ColorPicker({ value, onChange, disabled = false, actions }: ColorPickerProps) {
  const normalized = normalizeHex(value) ?? '#E5E5E5'
  const [hsv, setHsv] = useState<Hsv>(() => hsvFromHex(normalized))
  const [hexText, setHexText] = useState(normalized)
  const lastEmitted = useRef(normalized)
  const svRef = useRef<HTMLDivElement>(null)
  const hueRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const next = normalizeHex(value) ?? '#E5E5E5'
    if (next === lastEmitted.current) return
    lastEmitted.current = next
    setHexText(next)
    setHsv((prev) => hsvFromHex(next, prev.h))
  }, [value])

  const emit = (next: Hsv) => {
    const hex = hsvToHex(next.h, next.s, next.v)
    lastEmitted.current = hex
    setHsv(next)
    setHexText(hex)
    onChange(hex)
  }

  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>, kind: 'sv' | 'hue') => {
    const el = kind === 'sv' ? svRef.current : hueRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (kind === 'sv') {
      const s = clamp((event.clientX - rect.left) / rect.width, 0, 1)
      const v = clamp(1 - (event.clientY - rect.top) / rect.height, 0, 1)
      emit({ ...hsv, s, v })
    } else {
      const h = clamp((event.clientY - rect.top) / rect.height, 0, 1) * 360
      // 从纯灰/白色开始选择色相时给一个可见饱和度，避免拖动后颜色仍是灰色
      const s = hsv.s <= 0.001 ? 1 : hsv.s
      emit({ ...hsv, h: Math.min(359.9, h), s })
    }
  }

  const onPointerDown =
    (kind: 'sv' | 'hue') => (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      updateFromPointer(event, kind)
    }

  const onPointerMove =
    (kind: 'sv' | 'hue') => (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      updateFromPointer(event, kind)
    }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const onSvKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const step = event.shiftKey ? 0.1 : 0.02
    let { s: sat, v: val } = hsv
    switch (event.key) {
      case 'ArrowLeft':
        sat = clamp(sat - step, 0, 1)
        break
      case 'ArrowRight':
        sat = clamp(sat + step, 0, 1)
        break
      case 'ArrowUp':
        val = clamp(val + step, 0, 1)
        break
      case 'ArrowDown':
        val = clamp(val - step, 0, 1)
        break
      default:
        return
    }
    event.preventDefault()
    emit({ ...hsv, s: sat, v: val })
  }

  const onHueKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const step = event.shiftKey ? 15 : 5
    let next = hsv.h
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next -= step
        break
      case 'ArrowRight':
      case 'ArrowUp':
        next += step
        break
      default:
        return
    }
    event.preventDefault()
    next = ((next % 360) + 360) % 360
    const sat = hsv.s <= 0.001 ? 1 : hsv.s
    emit({ ...hsv, h: Math.min(359.9, next), s: sat })
  }

  const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v)
  const hueColor = hsv.s < 0.02 ? '#9a9c9e' : hsvToHex(hsv.h, 1, 1)

  const commitHex = (text: string) => {
    const next = normalizeHex(text)
    if (!next) {
      setHexText(normalizeHex(value) ?? currentHex)
      return
    }
    setHexText(next)
    if (next !== lastEmitted.current) {
      lastEmitted.current = next
      setHsv((prev) => hsvFromHex(next, prev.h))
      onChange(next)
    }
  }

  return (
    <div className={`color-picker${disabled ? ' is-disabled' : ''}`}>
      <div className="color-picker__top">
        <div
          ref={svRef}
          className="color-picker__sv"
          style={{ backgroundColor: hueColor }}
          onPointerDown={onPointerDown('sv')}
          onPointerMove={onPointerMove('sv')}
          onPointerUp={onPointerUp}
          onKeyDown={onSvKeyDown}
          role="slider"
          aria-label="饱和度与明度"
          aria-valuetext={currentHex}
          tabIndex={disabled ? -1 : 0}
        >
          <span className="color-picker__sv-white" />
          <span className="color-picker__sv-black" />
          <span
            className="color-picker__sv-thumb"
            style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: currentHex }}
          />
        </div>
        <div
          ref={hueRef}
          className="color-picker__hue"
          onPointerDown={onPointerDown('hue')}
          onPointerMove={onPointerMove('hue')}
          onPointerUp={onPointerUp}
          onKeyDown={onHueKeyDown}
          role="slider"
          aria-label="色相"
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(hsv.h)}
          tabIndex={disabled ? -1 : 0}
        >
          <span className="color-picker__hue-thumb" style={{ top: `${(hsv.h / 360) * 100}%` }} />
        </div>
      </div>

      <div className="color-picker__row">
        <span className="color-picker__swatch" style={{ background: currentHex }} />
        <label className="color-picker__hex">
          <span className="color-picker__hex-label">HEX</span>
          <input
            className="color-picker__hex-input"
            value={hexText}
            spellCheck={false}
            maxLength={7}
            disabled={disabled}
            onChange={(event) => {
              const text = event.target.value.toUpperCase()
              setHexText(text)
              const next = normalizeHex(text)
              if (next && next.length === 7) {
                lastEmitted.current = next
                setHsv((prev) => hsvFromHex(next, prev.h))
                onChange(next)
              }
            }}
            onBlur={() => commitHex(hexText)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
            }}
          />
        </label>
      </div>

      <div className="color-picker__bottom">
        <div className="color-picker__presets">
          {PALETTE.map((item) => {
            const active = normalizeHex(item.hex) === currentHex
            return (
              <Tooltip key={item.hex} content={item.name}>
                <button
                  type="button"
                  className={`color-picker__preset${active ? ' is-active' : ''}`}
                  style={{ background: item.hex }}
                  aria-label={item.name}
                  disabled={disabled}
                  onClick={() => {
                    const next = normalizeHex(item.hex) ?? currentHex
                    lastEmitted.current = next
                    setHexText(next)
                    setHsv((prev) => hsvFromHex(next, prev.h))
                    onChange(next)
                  }}
                />
              </Tooltip>
            )
          })}
        </div>
        {actions && <div className="color-picker__actions">{actions}</div>}
      </div>
    </div>
  )
}