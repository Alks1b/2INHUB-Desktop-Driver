import { memo, useEffect, useRef, useState } from 'react'

import { catalogFor } from '@/data/catalog'
import { useSessionModelKey } from '@/data/model-hooks'

export interface GifFramePreviewProps {
  frames: Record<number, string>[]
  activeId: string
  preparing: boolean
  error: string | null
  /** Optional seek callback (updates the imperative play ref if provided; no config write). */
  onSeek?: (index: number) => void
  /** Right side of the meta line, e.g. "原速 13090 ms · 当前 13090 ms". */
  timingText: string
}

const THUMB_W = 200
const THUMB_H = 80
const THUMB_BG = '#17181a'
const KEY_IDLE = '#2b2d30'

function drawFrame(canvas: HTMLCanvasElement, frame: Record<number, string>, modelKey?: string | null): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = THUMB_BG
  ctx.fillRect(0, 0, THUMB_W, THUMB_H)
  const pad = 6
  const catalog = catalogFor(modelKey ?? undefined)
  const scale = Math.min((THUMB_W - pad * 2) / catalog.layoutWidth, (THUMB_H - pad * 2) / catalog.layoutHeight)
  const ox = (THUMB_W - catalog.layoutWidth * scale) / 2
  const oy = (THUMB_H - catalog.layoutHeight * scale) / 2
  for (const key of catalog.keys) {
    const color = frame[key.led]
    const inset = 0.35
    const x = ox + key.x * scale + inset
    const y = oy + key.y * scale + inset
    const w = Math.max(1, key.w * scale - inset * 2)
    const h = Math.max(1, key.h * scale - inset * 2)
    ctx.fillStyle = color || KEY_IDLE
    ctx.fillRect(x, y, w, h)
  }
}

const FrameThumb = memo(function FrameThumb({
  index,
  frame,
  active,
  onSeek,
  modelKey,
}: {
  index: number
  frame: Record<number, string>
  active: boolean
  onSeek: (index: number) => void
  modelKey: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawnRef = useRef<Record<number, string> | null>(null)
  const drawnModelRef = useRef<string>('')
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true)
      },
      { rootMargin: '120px' },
    )
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !visible) return
    if (drawnRef.current === frame && drawnModelRef.current === modelKey) return
    drawFrame(canvas, frame, modelKey)
    drawnRef.current = frame
    drawnModelRef.current = modelKey
  }, [frame, visible, modelKey])
  return (
    <button
      type="button"
      data-frame-index={index}
      className={`gif-thumb${active ? ' is-active' : ''}`}
      aria-label={`第 ${index + 1} 帧`}
      aria-pressed={active}
      onClick={() => onSeek(index)}
    >
      <span className="gif-thumb__num">{index + 1}</span>
      <canvas ref={canvasRef} width={THUMB_W} height={THUMB_H} />
    </button>
  )
})

export function GifFramePreview({
  frames,
  activeId,
  preparing,
  error,
  onSeek,
  timingText,
}: GifFramePreviewProps) {
  const count = frames.length
  const listRef = useRef<HTMLDivElement>(null)
  // The preview is a static frame browser: it does NOT follow realtime playback.
  // Clicking a thumbnail selects it for viewing (and sets the playback start frame).
  const [index, setIndex] = useState(0)
  const modelKey = useSessionModelKey()

  useEffect(() => {
    setIndex(0)
  }, [activeId])

  useEffect(() => {
    setIndex((prev) => Math.min(prev, Math.max(0, count - 1)))
  }, [count])

  const selectFrame = (next: number) => {
    setIndex(next)
    onSeek?.(next)
  }

  let emptyTitle = ''
  let emptyDetail = ''
  if (count === 0) {
    if (error) {
      emptyTitle = 'GIF 解码失败'
      emptyDetail = error
    } else if (preparing) {
      emptyTitle = '正在解码 GIF…'
    } else {
      emptyTitle = '暂无可预览帧'
      emptyDetail = '请先在左侧选择或导入 GIF 素材'
    }
  }

  return (
    <div className="gif-preview">
      {count === 0 ? (
        <div className="gif-preview__empty" role="status">
          <span className="gif-preview__empty-title">{emptyTitle}</span>
          {emptyDetail && (
            <span className="gif-preview__empty-detail" title={emptyDetail}>
              {emptyDetail}
            </span>
          )}
        </div>
      ) : (
        <div className="gif-thumbs" ref={listRef} role="listbox" aria-label="帧预览">
          {frames.map((frame, i) => (
            <FrameThumb
              key={i}
              index={i}
              frame={frame}
              active={i === index}
              onSeek={selectFrame}
              modelKey={modelKey}
            />
          ))}
        </div>
      )}
      <div className="gif-preview__meta">
        <span>{count > 0 ? `第 ${index + 1} / ${count} 帧` : '第 — / — 帧'}</span>
        <span className="gif-preview__timing">{timingText}</span>
      </div>
    </div>
  )
}
