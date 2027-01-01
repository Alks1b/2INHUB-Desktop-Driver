import { useEffect, useRef, useState } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'
import * as Dialog from '@radix-ui/react-dialog'

export interface GifRangeSelection {
  /** 0-based inclusive start frame */
  start: number
  count: number
}

export interface GifRangeDialogProps {
  open: boolean
  baseName: string
  totalFrames: number
  maxFrames: number
  previewFrames: string[]
  onCancel: () => void
  onApply: (selection: GifRangeSelection) => void
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

/**
 * 超过 40 帧的 GIF 选帧窗格（对齐 旧版 GifRangeDialog）：
 * 选择连续片段（起点 + 段长 ≤ 40），预览显示起始帧，应用后只导入所选范围。
 * 视觉与交互与全局滑块一致：胶囊轨道 + 灰黑渐变选区 + 圆环滑块，另提供精确帧号输入。
 */
export function GifRangeDialog({
  open,
  baseName,
  totalFrames,
  maxFrames,
  previewFrames,
  onCancel,
  onApply,
}: GifRangeDialogProps) {
  const total = Math.max(1, totalFrames)
  const max = Math.max(1, Math.min(maxFrames, total))
  const [start, setStart] = useState(1)
  const [end, setEnd] = useState(1)
  const [dragHandle, setDragHandle] = useState<'start' | 'end' | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ pointerId: number; handle: 'start' | 'end' } | null>(null)
  const rangeRef = useRef({ start, end })
  rangeRef.current = { start, end }

  useEffect(() => {
    if (!open) return
    setStart(1)
    setEnd(Math.min(total, max))
    dragRef.current = null
    setDragHandle(null)
  }, [open, total, max])

  const applyRange = (rawStart: number, rawEnd: number) => {
    const s = clampInt(rawStart, 1, total)
    let e = clampInt(rawEnd, s, total)
    if (e < s) e = s
    const count = Math.min(max, e - s + 1)
    e = s + count - 1
    setStart(s)
    setEnd(e)
  }

  const count = Math.max(0, end - start + 1)
  const preview = previewFrames[start - 1]

  const ratioOf = (frame: number): number => (total > 1 ? (frame - 1) / (total - 1) : 0)
  const startRatio = ratioOf(start)
  const endRatio = ratioOf(end)
  const span = (r: number) =>
    `calc(var(--slider-thumb-inset, 10px) + (100% - var(--slider-thumb-inset, 10px) * 2) * ${r})`
  const usable = 'calc(100% - var(--slider-thumb-inset, 10px) * 2)'
  const capRadius = 'var(--slider-cap-radius, 10px)'

  const frameFromClientX = (clientX: number): number => {
    const el = trackRef.current
    if (!el || total <= 1) return 1
    const rect = el.getBoundingClientRect()
    const inset = 10
    const usablePx = Math.max(1, rect.width - inset * 2)
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left - inset) / usablePx))
    return Math.round(1 + ratio * (total - 1))
  }

  const onTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const frame = frameFromClientX(event.clientX)
    const current = rangeRef.current
    let handle: 'start' | 'end'
    if (current.start === current.end) {
      handle = frame >= current.start ? 'end' : 'start'
    } else {
      handle =
        Math.abs(frame - current.start) <= Math.abs(frame - current.end) ? 'start' : 'end'
    }
    dragRef.current = { pointerId: event.pointerId, handle }
    setDragHandle(handle)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // ignore capture failures; pointer events still bubble to the track
    }
    if (handle === 'start') applyRange(frame, current.end)
    else applyRange(current.start, frame)
  }

  const onTrackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const frame = frameFromClientX(event.clientX)
    const current = rangeRef.current
    if (drag.handle === 'start') applyRange(frame, current.end)
    else applyRange(current.start, frame)
  }

  const finishTrackDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragHandle(null)
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // ignore
    }
  }

  const onThumbKeyDown = (handle: 'start' | 'end', event: ReactKeyboardEvent<HTMLDivElement>) => {
    const current = rangeRef.current
    if (handle === 'start') {
      switch (event.key) {
        case 'ArrowLeft':
        case 'ArrowDown':
          event.preventDefault()
          applyRange(current.start - 1, current.end)
          return
        case 'ArrowRight':
        case 'ArrowUp':
          event.preventDefault()
          applyRange(current.start + 1, current.end)
          return
        case 'Home':
          event.preventDefault()
          applyRange(1, current.end)
          return
        case 'End':
          event.preventDefault()
          applyRange(current.end, current.end)
          return
        default:
          return
      }
    }
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        event.preventDefault()
        applyRange(current.start, current.end - 1)
        return
      case 'ArrowRight':
      case 'ArrowUp':
        event.preventDefault()
        applyRange(current.start, current.end + 1)
        return
      case 'Home':
        event.preventDefault()
        applyRange(current.start, current.start)
        return
      case 'End':
        event.preventDefault()
        applyRange(current.start, total)
        return
      default:
    }
  }

  const submit = () => {
    if (count <= 0) return
    onApply({ start: start - 1, count })
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="screen-dialog-overlay" data-gif-range-overlay />
        <Dialog.Content
          className="screen-dialog-card gif-range-dialog"
          aria-describedby="gif-range-desc"
          data-gif-range-dialog
          onOpenAutoFocus={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <div className="gif-range-head">
            <div className="gif-range-head__text">
              <Dialog.Title className="screen-dialog__title">选择 GIF 片段</Dialog.Title>
              <Dialog.Description id="gif-range-desc" className="screen-dialog__hint">
                这个 GIF 共 {totalFrames} 帧，最多只能取 {max} 帧。拖动滑块或输入帧号选择连续片段。
              </Dialog.Description>
            </div>
            <span className="mini-pill gif-range-total">{totalFrames} 帧 GIF</span>
          </div>

          <div className="gif-range-body">
            <div className="gif-range-preview">
              <div className="gif-range-preview__frame">
                {preview ? (
                  <img src={preview} alt={`第 ${start} 帧预览`} draggable={false} />
                ) : (
                  <span>第 {start} 帧</span>
                )}
              </div>
              <span className="gif-range-preview__badge">
                {baseName} · 第 {start} 帧
              </span>
            </div>

            <div className="gif-range-panel">
              <div className="gif-range-panel__stat">
                <span className="gif-range-panel__label">已选帧数</span>
                <strong className="gif-range-panel__count">
                  {count}
                  <em>/ {max} 帧</em>
                </strong>
              </div>
              <div className="gif-range-field">
                <label htmlFor="gif-range-start">起始帧</label>
                <span className="gif-range-input-wrap">
                  <input
                    id="gif-range-start"
                    type="number"
                    className="gif-range-num"
                    min={1}
                    max={total}
                    step={1}
                    value={start}
                    aria-label="起始帧"
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (Number.isFinite(value)) applyRange(value, rangeRef.current.end)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        submit()
                      }
                    }}
                  />
                  <span>帧</span>
                </span>
              </div>
              <div className="gif-range-field">
                <label htmlFor="gif-range-end">结束帧</label>
                <span className="gif-range-input-wrap">
                  <input
                    id="gif-range-end"
                    type="number"
                    className="gif-range-num"
                    min={1}
                    max={total}
                    step={1}
                    value={end}
                    aria-label="结束帧"
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (Number.isFinite(value)) applyRange(rangeRef.current.start, value)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        submit()
                      }
                    }}
                  />
                  <span>帧</span>
                </span>
              </div>
            </div>
          </div>

          <div className="gif-range-slider">
            <div
              ref={trackRef}
              className={`gif-range-track${dragHandle ? ' is-dragging' : ''}`}
              onPointerDown={onTrackPointerDown}
              onPointerMove={onTrackPointerMove}
              onPointerUp={finishTrackDrag}
              onPointerCancel={finishTrackDrag}
            >
              <span
                className="gif-range-fill"
                aria-hidden="true"
                style={{
                  left: `calc(var(--slider-thumb-inset, 10px) - ${capRadius} + ${usable} * ${startRatio})`,
                  width: `calc(${capRadius} * 2 + ${usable} * ${endRatio - startRatio})`,
                }}
              />
              <div
                role="slider"
                tabIndex={0}
                aria-label="起始帧滑块"
                aria-valuemin={1}
                aria-valuemax={total}
                aria-valuenow={start}
                className={`gif-range-thumb${dragHandle === 'start' ? ' is-active' : ''}`}
                style={{ left: span(startRatio) }}
                onKeyDown={(event) => onThumbKeyDown('start', event)}
              />
              <div
                role="slider"
                tabIndex={0}
                aria-label="结束帧滑块"
                aria-valuemin={1}
                aria-valuemax={total}
                aria-valuenow={end}
                className={`gif-range-thumb${dragHandle === 'end' ? ' is-active' : ''}`}
                style={{ left: span(endRatio), zIndex: dragHandle === 'end' ? 3 : 2 }}
                onKeyDown={(event) => onThumbKeyDown('end', event)}
              />
            </div>
            <div className="gif-range-ticks" aria-hidden="true">
              <span>1 帧</span>
              <span>{total} 帧</span>
            </div>
          </div>

          <div className={`gif-range-count${count >= max ? ' is-max' : ''}`} data-range-count>
            已选第 {start} – {end} 帧，共 {count} 帧
            {count >= max ? `（已达单次上限 ${max} 帧）` : ''}
          </div>

          <div className="screen-dialog__actions">
            <button
              type="button"
              className="screen-dialog__btn"
              data-action="gif-range-cancel"
              onClick={onCancel}
            >
              取消
            </button>
            <button
              type="button"
              className="screen-dialog__btn screen-dialog__btn--primary"
              data-action="gif-range-apply"
              disabled={count <= 0}
              onClick={submit}
            >
              使用这一段
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
