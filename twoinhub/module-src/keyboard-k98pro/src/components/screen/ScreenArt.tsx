import { memo, useLayoutEffect, useRef } from 'react'

import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenConfig, type ScreenFrame } from '@shared/config'

import { drawScreenFrameToCanvas } from '@/data/screen'

export interface ScreenArtProps {
  frame: ScreenFrame | null | undefined
  className?: string
  /** Live preview: draw the frame's layers straight into the canvas (no PNG round trip). */
  live?: boolean
  /** Playback mode used by live layer sampling (defaults to loop). */
  playback?: ScreenConfig['playback']
}

/** Decoded composed-frame cache (bounded LRU; drag recomposition creates new PNG data URLs). */
const frameImageCache = new Map<string, HTMLImageElement>()
const FRAME_CACHE_LIMIT = 180

function getCachedFrameImage(pixels: string): HTMLImageElement | undefined {
  const cached = frameImageCache.get(pixels)
  if (!cached) return undefined
  // Refresh recency so frames currently on screen survive cache pressure.
  frameImageCache.delete(pixels)
  frameImageCache.set(pixels, cached)
  return cached
}

function cacheFrameImage(pixels: string, img: HTMLImageElement): void {
  frameImageCache.delete(pixels)
  if (frameImageCache.size >= FRAME_CACHE_LIMIT) {
    const oldest = frameImageCache.keys().next().value
    if (oldest !== undefined) frameImageCache.delete(oldest)
  }
  frameImageCache.set(pixels, img)
}

/**
 * 显示一帧 240×135 合成结果（旧版 ScreenFrameItem.Thumbnail 的等价物）。
 * 预览、时间轴缩略图和动画库都只绘制 frame.pixels（由图层合成器输出），
 * 用 240×135 canvas 直接重绘，避免 <img> 在 5× 缩放 + 圆角裁剪下出现边缘采样残条。
 * `live` 模式供屏幕预览使用：直接按图层重绘，拖动时不必每帧 toDataURL。
 */
export const ScreenArt = memo(function ScreenArt({
  frame,
  className,
  live = false,
  playback = 'loop',
}: ScreenArtProps) {
  const pixels = frame?.pixels
  const liveFrame = live && frame && frame.layers && frame.layers.length > 0 ? frame : null
  const hasLiveLayers = Boolean(liveFrame)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    if (liveFrame && drawScreenFrameToCanvas(canvas, liveFrame, playback)) {
      return
    }
    if (!pixels) return

    let cancelled = false
    const render = (img: HTMLImageElement) => {
      if (cancelled) return
      ctx.save()
      ctx.imageSmoothingEnabled = false
      ctx.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
      ctx.fillStyle = '#05070a'
      ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
      ctx.drawImage(img, 0, 0, SCREEN_WIDTH, SCREEN_HEIGHT)
      ctx.restore()
    }

    const cached = getCachedFrameImage(pixels)
    if (cached && cached.complete) {
      render(cached)
      return
    }
    const img = new Image()
    img.onload = () => {
      if (cancelled) return
      cacheFrameImage(pixels, img)
      render(img)
    }
    img.src = pixels
    return () => {
      cancelled = true
    }
  }, [pixels, liveFrame, playback])

  if (!pixels && !hasLiveLayers) {
    return <div className={`screen-art screen-art--empty${className ? ` ${className}` : ''}`} />
  }
  return (
    <div className={`screen-art${className ? ` ${className}` : ''}`} aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="screen-art__frame"
        width={SCREEN_WIDTH}
        height={SCREEN_HEIGHT}
      />
    </div>
  )
})
