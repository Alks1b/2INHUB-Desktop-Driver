import { useEffect, useRef, useState } from 'react'

interface WallpaperLayer {
  key: number
  src: string
}

interface CrossfadeWallpaperProps {
  src: string
  className: string
  fadeMs?: number
}

/**
 * Cross-fades between wallpaper images while keeping the outgoing bitmap visible
 * underneath, so switching never flashes the base background color.
 */
export function CrossfadeWallpaper({
  src,
  className,
  fadeMs = 420,
}: CrossfadeWallpaperProps) {
  const sequenceRef = useRef(0)
  const currentSrcRef = useRef(src)
  const [layers, setLayers] = useState<WallpaperLayer[]>(() => [
    { key: ++sequenceRef.current, src },
  ])

  useEffect(() => {
    if (!src || src === currentSrcRef.current) return
    let cancelled = false
    let applied = false
    let fallbackTimer: number | undefined

    const apply = () => {
      if (cancelled || applied) return
      if (src === currentSrcRef.current) return
      applied = true
      const previousSrc = currentSrcRef.current
      currentSrcRef.current = src
      setLayers([
        { key: ++sequenceRef.current, src: previousSrc },
        { key: ++sequenceRef.current, src },
      ])
    }

    const image = new Image()
    image.onload = apply
    image.onerror = apply
    image.src = src
    if (image.complete) apply()
    fallbackTimer = window.setTimeout(apply, 500)

    return () => {
      cancelled = true
      image.onload = null
      image.onerror = null
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
    }
  }, [src])

  useEffect(() => {
    if (layers.length <= 1) return
    const timer = window.setTimeout(() => {
      setLayers((prev) =>
        prev.length > 1
          ? [{ key: prev[prev.length - 1].key, src: prev[prev.length - 1].src }]
          : prev,
      )
    }, fadeMs + 30)
    return () => window.clearTimeout(timer)
  }, [layers, fadeMs])

  const fading = layers.length > 1

  return (
    <>
      {layers.map((layer, index) => {
        const entering = fading && index === layers.length - 1
        const outgoing = fading && index !== layers.length - 1
        const layerClass = [
          className,
          entering ? 'crossfade-wallpaper--entering' : '',
          outgoing ? 'crossfade-wallpaper--outgoing' : '',
        ]
          .filter(Boolean)
          .join(' ')
        return (
          <div
            key={layer.key}
            className={layerClass}
            style={{ backgroundImage: `url("${layer.src}")` }}
            aria-hidden="true"
          />
        )
      })}
    </>
  )
}