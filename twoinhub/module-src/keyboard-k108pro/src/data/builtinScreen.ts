import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenAnimation, type ScreenFrame } from '@shared/config'

/** Built-in screen animation shown in the animation library (always available). */
export const BUILTIN_SCREEN_ANIMATION_ID = 'builtin-neon-pulse'
export const BUILTIN_SCREEN_ANIMATION_NAME = '霓虹脉冲'

const FRAME_COUNT = 10
const INTERVAL_MS = 90

interface Star {
  x: number
  y: number
  phase: number
  size: number
  color: string
}

function makeStars(): Star[] {
  let seed = 0x2f6e2b1
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  }
  const colors = ['#ffffff', '#9be8ff', '#ff9edb', '#ffe58a']
  return Array.from({ length: 42 }, (_, index) => ({
    x: Math.round(next() * SCREEN_WIDTH),
    y: Math.round(next() * 92),
    phase: next() * Math.PI * 2,
    size: index % 7 === 0 ? 2 : 1,
    color: colors[index % colors.length],
  }))
}

let cachedStars: Star[] | null = null
let cachedAnimation: ScreenAnimation | null = null

function drawFrame(ctx: CanvasRenderingContext2D, frameIndex: number): void {
  const w = SCREEN_WIDTH
  const h = SCREEN_HEIGHT
  const t = frameIndex / FRAME_COUNT
  const cx = w / 2
  const cy = 56

  // Deep-space backdrop.
  const bg = ctx.createLinearGradient(0, 0, 0, h)
  bg.addColorStop(0, '#070b22')
  bg.addColorStop(0.55, '#14103a')
  bg.addColorStop(1, '#2b0f3f')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  // Horizon glow.
  const horizon = ctx.createRadialGradient(cx, 94, 0, cx, 94, 104)
  horizon.addColorStop(0, 'rgba(255, 86, 176, 0.32)')
  horizon.addColorStop(0.55, 'rgba(108, 82, 255, 0.14)')
  horizon.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = horizon
  ctx.fillRect(0, 0, w, h)

  // Twinkling stars.
  if (!cachedStars) cachedStars = makeStars()
  for (const star of cachedStars) {
    const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(star.phase + t * Math.PI * 4))
    ctx.globalAlpha = twinkle
    ctx.fillStyle = star.color
    ctx.fillRect(star.x, star.y, star.size, star.size)
  }
  ctx.globalAlpha = 1

  // Retro perspective floor.
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 100, w, h - 100)
  ctx.clip()
  ctx.strokeStyle = 'rgba(122, 240, 255, 0.24)'
  ctx.lineWidth = 1
  for (let i = -9; i <= 9; i += 1) {
    ctx.beginPath()
    ctx.moveTo(cx, 96)
    ctx.lineTo(cx + i * 26, h + 8)
    ctx.stroke()
  }
  const scroll = (t * 20) % 16
  for (let y = 102 + scroll; y < h + 4; y += 12) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
    ctx.stroke()
  }
  ctx.restore()

  // Expanding pulse rings.
  for (let k = 0; k < 3; k += 1) {
    const p = (t + k / 3) % 1
    const radius = 22 + p * 46
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.strokeStyle = k % 2 === 0
      ? `rgba(126, 249, 255, ${(1 - p) * 0.72})`
      : `rgba(255, 107, 214, ${(1 - p) * 0.72})`
    ctx.lineWidth = 2
    ctx.stroke()
  }

  // Neon orb aura.
  const aura = ctx.createRadialGradient(cx, cy, 10, cx, cy, 52)
  aura.addColorStop(0, 'rgba(126, 249, 255, 0.38)')
  aura.addColorStop(0.45, 'rgba(122, 77, 255, 0.22)')
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = aura
  ctx.beginPath()
  ctx.arc(cx, cy, 52, 0, Math.PI * 2)
  ctx.fill()

  // Orb body with a moving metallic sheen.
  const radius = 20 + Math.sin(t * Math.PI * 2) * 1.4
  const orb = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius)
  orb.addColorStop(0, '#f3ffff')
  orb.addColorStop(0.28, '#78f4ff')
  orb.addColorStop(0.62, '#6a52ff')
  orb.addColorStop(1, '#ff4fa3')
  ctx.fillStyle = orb
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fill()

  const sheen = ctx.createRadialGradient(cx - 8, cy - 9, 0, cx - 8, cy - 9, radius)
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.72)')
  sheen.addColorStop(0.42, 'rgba(255, 255, 255, 0.12)')
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = sheen
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fill()

  // Tiny orbiting satellite.
  const angle = t * Math.PI * 2
  const sx = cx + Math.cos(angle) * 41
  const sy = cy + Math.sin(angle) * 15
  ctx.fillStyle = '#ffe36e'
  ctx.beginPath()
  ctx.arc(sx, sy, 2.4, 0, Math.PI * 2)
  ctx.fill()

  // Flowing neon waveform near the floor.
  const waves: Array<{ y: number; amp: number; freq: number; speed: number; color: string }> = [
    { y: 116, amp: 6, freq: 0.045, speed: 1, color: 'rgba(126, 249, 255, 0.86)' },
    { y: 121, amp: 4, freq: 0.06, speed: -1.35, color: 'rgba(255, 107, 214, 0.72)' },
    { y: 126, amp: 3, freq: 0.08, speed: 0.7, color: 'rgba(165, 140, 255, 0.62)' },
  ]
  for (const wave of waves) {
    ctx.beginPath()
    for (let x = 0; x <= w; x += 3) {
      const y = wave.y + Math.sin(x * wave.freq + t * Math.PI * 2 * wave.speed) * wave.amp
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = wave.color
    ctx.lineWidth = 1.4
    ctx.stroke()
  }
}

function buildFrames(): ScreenFrame[] {
  const canvas = document.createElement('canvas')
  canvas.width = SCREEN_WIDTH
  canvas.height = SCREEN_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return []
  const frames: ScreenFrame[] = []
  for (let i = 0; i < FRAME_COUNT; i += 1) {
    drawFrame(ctx, i)
    frames.push({
      id: `${BUILTIN_SCREEN_ANIMATION_ID}-f${i}`,
      durationMs: INTERVAL_MS,
      background: '#000000',
      layers: [],
      pixels: canvas.toDataURL('image/png'),
      layerFrameIndex: -1,
    })
  }
  return frames
}

/** Returns the built-in screen animations (generated once per renderer session). */
export function getBuiltinScreenAnimations(): ScreenAnimation[] {
  if (!cachedAnimation) {
    const frames = buildFrames()
    if (frames.length === 0) return []
    cachedAnimation = {
      id: BUILTIN_SCREEN_ANIMATION_ID,
      name: BUILTIN_SCREEN_ANIMATION_NAME,
      frames,
      intervalMs: INTERVAL_MS,
      savedAt: '2026-12-22T00:00:00.000Z',
    }
  }
  return [cachedAnimation]
}