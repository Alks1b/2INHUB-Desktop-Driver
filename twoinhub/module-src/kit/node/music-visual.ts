import { BLACK, WHITE, type Rgb } from '../shared/color'
import { clamp, roundEven, type MusicTuningState } from './music-tuning'
import type { MusicVisual } from './music-patterns'

/**
 * Port of the legacy reference MusicVisualRenderer.
 *
 * Given 23-band spectrum levels, time and a base colour, compute per-LED RGB.
 * One instance is meant to be called serially frame-by-frame; keep one per
 * device/music engine (legacy had one per plugin process).
 *
 * legacy semantics preserved deliberately:
 *  - `Math.Round` is banker's rounding (roundEven).
 *  - `(byte)double` truncates toward zero.
 *  - `Hash` is uint32 arithmetic.
 */

export interface LedKey {
  index: number
  label: string
  x: number
  y: number
}

type Frame = Map<number, Rgb>

const GRID_COLS = 18
const GRID_ROWS = 7
const BRIGHTNESS_STEPS = 3.0

function frac(x: number): number {
  const f = x - Math.floor(x)
  return f < 0 ? f + 1 : f
}

/** legacy (byte) cast: clamp to 0..255 then truncate toward zero. */
function toByte(x: number): number {
  if (x <= 0) return 0
  if (x >= 255) return 255
  return Math.trunc(x)
}

function hash(index: number, beat: number): number {
  let h = (Math.imul(index >>> 0, 2654435761) ^ Math.imul(beat >>> 0, 40503)) >>> 0
  h = (h ^ (h >>> 13)) >>> 0
  h = Math.imul(h, 0x5bd1e995) >>> 0
  return (h ^ (h >>> 15)) >>> 0
}

function scaleRgb(c: Rgb, k: number): Rgb {
  if (k <= 0) return BLACK
  // legacy: k = Math.Round(Math.Clamp(k, 0, 1) * BrightnessSteps) / BrightnessSteps
  const kk = roundEven(clamp(k, 0, 1) * BRIGHTNESS_STEPS) / BRIGHTNESS_STEPS
  if (kk <= 0) return BLACK
  return {
    r: toByte(c.r * kk),
    g: toByte(c.g * kk),
    b: toByte(c.b * kk),
  }
}

function mixRgb(a: Rgb, b: Rgb, k: number): Rgb {
  const kk = clamp(k, 0, 1)
  return {
    r: toByte(a.r + (b.r - a.r) * kk),
    g: toByte(a.g + (b.g - a.g) * kk),
    b: toByte(a.b + (b.b - a.b) * kk),
  }
}

function hueOf(c: Rgb): number {
  const r = c.r / 255.0
  const g = c.g / 255.0
  const b = c.b / 255.0
  const max = Math.max(r, Math.max(g, b))
  const min = Math.min(r, Math.min(g, b))
  const d = max - min
  if (d < 1e-6) return 0
  let h: number
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  h /= 6.0
  return h < 0 ? h + 1 : h
}

function fromHue(h: number, s: number, v: number): Rgb {
  const hh = frac(h)
  const i = Math.trunc(hh * 6.0)
  const f = hh * 6.0 - i
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)
  let r: number
  let g: number
  let b: number
  switch (i % 6) {
    case 0:
      r = v; g = t; b = p
      break
    case 1:
      r = q; g = v; b = p
      break
    case 2:
      r = p; g = v; b = t
      break
    case 3:
      r = p; g = q; b = v
      break
    case 4:
      r = t; g = p; b = v
      break
    default:
      r = v; g = p; b = q
      break
  }
  return { r: toByte(r * 255), g: toByte(g * 255), b: toByte(b * 255) }
}

/** legacy ShiftHue: rotate the base colour's hue by t*300 degrees. */
function shiftHue(baseColor: Rgb, tIn: number): Rgb {
  const t = clamp(tIn, 0, 1)
  const hue = t * 300.0
  const r = baseColor.r
  const g = baseColor.g
  const b = baseColor.b
  const max = Math.max(r, Math.max(g, b))
  const min = Math.min(r, Math.min(g, b))
  const delta = max - min
  if (delta === 0) return baseColor

  let h: number
  if (max === r) h = 60 * (((g - b) / delta) % 6)
  else if (max === g) h = 60 * ((b - r) / delta + 2)
  else h = 60 * ((r - g) / delta + 4)

  h = (h + hue) % 360
  const s = max === 0 ? 0 : delta / max
  const v = max / 255.0

  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let rr: number
  let gg: number
  let bb: number
  switch (Math.trunc(h / 60)) {
    case 0: rr = c; gg = x; bb = 0; break
    case 1: rr = x; gg = c; bb = 0; break
    case 2: rr = 0; gg = c; bb = x; break
    case 3: rr = 0; gg = x; bb = c; break
    case 4: rr = x; gg = 0; bb = c; break
    default: rr = c; gg = 0; bb = x; break
  }
  return {
    r: toByte((rr + m) * 255),
    g: toByte((gg + m) * 255),
    b: toByte((bb + m) * 255),
  }
}

function bandAvg(levels: readonly number[], from: number, to: number): number {
  const n = Math.min(to, levels.length) - from
  if (n <= 0) return 0
  let sum = 0
  for (let i = from; i < from + n; i++) sum += levels[i]
  return sum / (n * 100.0)
}

function preGain(x: number, gain: number): number {
  if (x <= 0.0001) return 0
  const boosted = Math.pow(x, 1.0 / gain)
  return clamp(1.0 - Math.pow(1.0 - boosted, 1.0), 0, 1)
}

export class MusicVisualRenderer {
  private order: number[] = []

  private readonly index: number[]
  private readonly u: number[]
  private readonly v: number[]
  private readonly dist: number[]
  private readonly angle: number[]

  /** Deterministic animation clock for low-res state fields (seconds). */
  private stateClock = 0
  /** Vertical center of the A / Q rows in normalized coordinates. */
  private readonly centerV: number = 0.5
  private expandWave = 0

  private heat: Float64Array | null = null
  private pongTrail: Float64Array | null = null
  private lastBeatSeen = 0
  private collidePos = 0
  private scannerPos = 0
  private scannerDir = 1.0
  private scannerTrail: Float64Array | null = null

  private smoothMap = new Map<number, Rgb>()
  private bassEnv = 0
  private rhythmEnv = 0
  private bassRef = 0.25
  private beatEnv = 0
  private lastBeat = -1
  private lastSeconds = -1
  private phase = 0
  private silentFor = 0
  private fade = 1.0
  private beatCooldown = 0
  private beatPending = false
  private ringAge = 10
  private primed = false
  private meterPeak = 0
  private heldLevel = 0
  private beatCount = 0

  /** True when the current frame is in silence / fade-out. */
  silent = false

  constructor(
    keys: readonly LedKey[],
    private readonly tuning: MusicTuningState,
  ) {
    const list = keys.filter((k) => k.index >= 0)
    if (list.length === 0) {
      this.index = []
      this.u = this.v = this.dist = this.angle = []
      return
    }

    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const k of list) {
      if (k.x < minX) minX = k.x
      if (k.x > maxX) maxX = k.x
      if (k.y < minY) minY = k.y
      if (k.y > maxY) maxY = k.y
    }
    const w = Math.max(1.0, maxX - minX)
    const h = Math.max(1.0, maxY - minY)
    const midX = (minX + maxX) / 2.0
    const midY = (minY + maxY) / 2.0
    const half = Math.max(w, h) / 2.0

    const seen = new Set<number>()
    const idx: number[] = []
    const u: number[] = []
    const v: number[] = []
    const dist: number[] = []
    const ang: number[] = []

    for (const k of list) {
      if (seen.has(k.index)) continue
      seen.add(k.index)
      idx.push(k.index)
      u.push((k.x - minX) / w)
      v.push(1.0 - (k.y - minY) / h)
      const dx = (k.x - midX) / half
      const dy = (midY - k.y) / half
      dist.push(Math.sqrt(dx * dx + dy * dy))
      ang.push(Math.atan2(dy, dx))
    }

    this.index = idx
    this.u = u
    this.v = v
    this.dist = dist
    this.angle = ang

    const centerKeys = list.filter(
      (k) => k.label.toLowerCase() === 'a' || k.label.toLowerCase() === 'q',
    )
    if (centerKeys.length > 0) {
      let sum = 0
      for (const k of centerKeys) sum += 1.0 - (k.y - minY) / h
      this.centerV = clamp(sum / centerKeys.length, 0.05, 0.95)
    }
  }

  get keyCount(): number {
    return this.index.length
  }

  get beatAgeSeconds(): number {
    return this.lastBeat < 0 ? 99.0 : Math.max(0, this.lastSeconds - this.lastBeat)
  }

  get beats(): number {
    return this.beatCount
  }

  private deltaSeconds(seconds: number): number {
    const dt = this.lastSeconds < 0 ? 0 : seconds - this.lastSeconds
    this.lastSeconds = seconds
    return clamp(dt, 0, 0.25)
  }

  private updateDynamics(bass: number, dt: number): number {
    if (!this.primed) {
      this.bassEnv = bass
      this.bassRef = Math.max(0.08, bass)
      this.primed = true
    }
    const rise = bass - this.bassEnv
    this.bassEnv = bass > this.bassEnv ? bass : this.bassEnv * (1.0 - Math.min(0.35, 3.2 * dt))
    this.rhythmEnv = bass > this.rhythmEnv ? bass : this.rhythmEnv * (1.0 - Math.min(0.30, 2.6 * dt))
    this.beatEnv *= Math.max(0.0, 1.0 - 6.0 * dt)

    if (bass > 0.20 && rise > 0.05 && this.beatCooldown <= 0) {
      this.beatEnv = Math.min(1.0, 0.45 + 0.75 * bass)
      this.beatPending = true
      this.ringAge = 0
      this.beatCount++
      this.beatCooldown = 0.16
    }
    this.beatCooldown -= dt
    this.bassRef = this.bassRef * 0.92 + bass * 0.08
    return this.beatEnv
  }

  render(
    visual: MusicVisual,
    rawLevels: readonly number[],
    seconds: number,
    color: Rgb,
    chromatic: boolean,
    solidColor = false,
    colorSteps = 0,
  ): Frame {
    const frame: Frame = new Map()
    if (this.index.length === 0) return frame
    if (rawLevels.length === 0) {
      this.silent = true
      return frame
    }

    const spectrum = new Array<number>(23).fill(0)
    const sourceLength = Math.min(rawLevels.length, 23)
    for (let b = 0; b < sourceLength; b++) spectrum[b] = rawLevels[b]

    const band = new Array<number>(23)
    for (let b = 0; b < 23; b++) {
      band[b] = b >= 5 && b <= 13 ? Math.trunc(spectrum[b] * 0.55) : spectrum[b]
    }

    const bass = bandAvg(band, 0, 6)
    const mid = bandAvg(band, 6, 13)
    const treble = bandAvg(band, 14, 23)
    const kick = bandAvg(band, 0, 5)
    const hats = bandAvg(band, 14, 19)
    const vocal = bandAvg(spectrum, 5, 14)

    let rhythm = clamp(kick * 0.9 + hats * 0.4 - vocal * 0.18, 0, 1)
    let level = clamp(rhythm * 0.72 + bass * 0.18 + treble * 0.1, 0, 1)

    const sens = clamp(this.tuning.sensitivity, 0.5, 2.5)
    if (Math.abs(sens - 1.0) > 0.01) {
      rhythm = preGain(rhythm, sens)
      level = preGain(level, sens)
    }

    const firstFrame = this.lastSeconds < 0
    const dt = this.deltaSeconds(seconds)
    const tuning = this.tuning

    if (level < 0.045) {
      this.silentFor += dt
      if (this.silentFor < tuning.silenceHoldSeconds && this.heldLevel > 0.05) {
        level = this.heldLevel
      }
      this.fade = Math.max(0.0, this.fade - dt / Math.max(0.05, tuning.fadeOutSeconds))
      this.silent = true
      if (!firstFrame && this.fade > 0.02 && this.smoothMap.size > 0) {
        const fading: Frame = new Map()
        for (const [key, c0] of this.smoothMap) {
          const c = scaleRgb(c0, this.fade)
          if (c.r + c.g + c.b > 8) fading.set(key, c)
        }
        return fading
      }
      this.smoothMap.clear()
      this.fade = 0
      this.heldLevel = 0
      return frame
    }

    this.silentFor = 0
    this.heldLevel = level
    this.silent = false
    this.fade = Math.min(1.0, this.fade + dt / Math.max(0.05, tuning.fadeInSeconds))

    this.phase += dt * (0.05 + 1.70 * Math.pow(clamp(rhythm, 0, 1), 0.6))

    this.updateDynamics(Math.max(rhythm, bass), dt)
    this.ringAge += dt
    const beatBoost = this.beatPending ? 0.45 : 0.0
    this.beatPending = false
    let gain =
      clamp(0.65 + 0.55 * this.rhythmEnv + 0.85 * this.beatEnv + beatBoost, 0.0, 1.85) *
      tuning.brightness
    gain = Math.max(gain, tuning.minBrightness)

    this.meterPeak = Math.max(0.05 + 0.95 * clamp(level, 0, 1), this.meterPeak - dt * 0.5)
    const white = 0.22 * this.beatEnv

    if (this.order.length !== this.index.length) {
      this.order = Array.from({ length: this.index.length }, (_, i) => i).sort(
        (a, b) => this.u[a] - this.u[b],
      )
    }

    let hueField: number[] | null = null
    if (chromatic && !solidColor) {
      const scheme = tuning.scheme
      const baseHue = tuning.hueWheelEasterEgg
        ? frac(hueOf(color) + scheme.hue0 + tuning.hueRotate)
        : frac(scheme.hue0)
      let hueBand = clamp(scheme.hue1 - scheme.hue0, 0.18, 1.0)
      if (!tuning.smoothColors) hueBand *= clamp(tuning.wirelessHueSpan, 0.2, 1.0)
      hueField = new Array<number>(this.index.length)

      if (tuning.smoothColors) {
        for (const k of this.order) {
          const phase = frac(seconds * 0.12 + this.u[k] * 0.60)
          hueField[k] = frac(baseHue + hueBand * phase)
        }
      } else {
        const steps = colorSteps > 0 ? colorSteps : Math.max(2, tuning.wirelessHueLevels)
        for (const k of this.order) {
          const phase = frac(seconds * 0.12 + this.u[k] * 0.60)
          const hue = frac(baseHue + hueBand * phase)
          const step = Math.floor(hue * steps + 0.5) % steps
          hueField[k] = step / steps
        }
      }
    }

    if (visual === 'CenterExpand') this.updateExpandWave(level, bass, dt)
    if (
      visual === 'FireField' ||
      visual === 'BeatBlocks' ||
      visual === 'Scanner' ||
      visual === 'BarsCollide'
    ) {
      this.updateLowResState(visual, level, bass, treble, dt)
    }

    for (let i = 0; i < this.index.length; i++) {
      // legacy feeds `_phase` as each visual's `seconds` argument.
      let c = this.compute(visual, i, band, level, bass, mid, treble, this.phase, color, chromatic)
      if (c.r + c.g + c.b === 0) continue
      let cc = scaleRgb(c, gain)
      if (white > 0.001) cc = mixRgb(cc, WHITE, white * 0.6)
      if (chromatic) {
        const scheme = tuning.scheme
        const lum = (cc.r + cc.g + cc.b) / 3.0
        const span = Math.max(1.0, (color.r + color.g + color.b) / 3.0)
        const hue =
          hueField !== null
            ? hueField[i]
            : tuning.hueWheelEasterEgg
              ? frac(hueOf(color) + scheme.hue0 + tuning.hueRotate)
              : frac(scheme.hue0)
        const lumSteps = tuning.smoothColors
          ? clamp(lum / span, 0, 1)
          : Math.max(
              lum > 0.5 ? 0.34 : 0.0,
              roundEven(clamp(lum / span, 0, 1)),
            )
        cc = scaleRgb(fromHue(hue, scheme.sat, 1.0), lumSteps)
      }
      frame.set(this.index[i], cc)
    }

    const interpolate = !chromatic || tuning.smoothColors
    return this.applyFade(interpolate ? this.smoothFrame(frame, dt) : frame)
  }

  private compute(
    visual: MusicVisual,
    i: number,
    band: readonly number[],
    level: number,
    bass: number,
    mid: number,
    treble: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    switch (visual) {
      case 'SpectrumBars':
        return this.spectrumBars(i, band, color, chromatic)
      case 'HueWave':
        return this.freqwave(i, band, seconds, color, chromatic)
      case 'Snowfall':
        return this.snowfall(i, treble, level, seconds, color, chromatic)
      case 'Ripple':
        return this.ripple(i, bass, color, chromatic)
      case 'Bloom':
        return this.bloom(i, band, seconds, color, chromatic)
      case 'BouncingDrops':
        return this.bouncingDrops(i, band, bass, seconds, color, chromatic)
      case 'Clouds':
        return this.clouds(i, mid, seconds, color, chromatic)
      case 'Waterfall':
        return this.waterfall(i, band, seconds, color, chromatic)
      case 'Rain':
        return this.rain(i, treble, mid, seconds, color, chromatic)
      case 'Pulse':
        return this.pulse(i, bass, seconds, color)
      case 'MirrorBars':
        return this.mirrorBars(i, band, color, chromatic)
      case 'LevelMeter':
        return this.levelMeter(i, level, color, chromatic)
      case 'PolarBars':
        return this.polarBars(i, band, color, chromatic)
      case 'Waveform':
        return this.waveform(i, bass, level, seconds, color, chromatic)
      case 'RadarSweep':
        return this.radarSweep(i, band, level, seconds, color, chromatic)
      case 'BeatSpark':
        return this.beatSpark(i, bass, color, chromatic)
      case 'Ribbon':
        return this.ribbon(i, band, level, seconds, color, chromatic)
      case 'CenterBurst':
        return this.centerBurst(i, level, color, chromatic)
      case 'CornerBurst':
        return this.cornerBurst(i, level, color, chromatic)
      case 'CenterExpand':
        return this.centerExpand(i, level, bass, color, chromatic)
      case 'Aurora':
        return this.aurora(i, mid, bass, seconds, color, chromatic)
      case 'Fire':
        return this.fire(i, bass, level, seconds, color, chromatic)
      case 'Heartbeat':
        return this.heartbeat(i, level, color, chromatic)
      case 'Impact':
        return this.impact(i, level, bass, color, chromatic)
      case 'Vortex':
        return this.vortex(i, band, level, seconds, color, chromatic)
      case 'PetalRing':
        return this.petalRing(i, band, seconds, color, chromatic)
      case 'Plasma':
        return this.plasma(i, level, bass, seconds, color, chromatic)
      case 'BarsCollide':
        return this.barsCollide(i, band, level, color, chromatic)
      case 'FireField':
        return this.fireField(i, level, color, chromatic)
      case 'BeatBlocks':
        return this.beatBlocks(i, level, color, chromatic)
      case 'Scanner':
        return this.scanner(i, level, color, chromatic)
      default:
        return BLACK
    }
  }

  private shade(color: Rgb, chromatic: boolean, t: number, bright: number): Rgb {
    const hueSteps = 5.0
    const tq = chromatic ? (roundEven(frac(t) * hueSteps) / hueSteps) % 1.0 : 0.0
    const c = chromatic ? shiftHue(color, tq) : color
    return scaleRgb(c, clamp(bright, 0, 1))
  }

  private applyFade(frame: Frame): Frame {
    if (this.fade >= 0.999) return frame
    const out: Frame = new Map()
    for (const [key, value] of frame) {
      const c = scaleRgb(value, this.fade)
      if (c.r + c.g + c.b > 8) out.set(key, c)
    }
    return out
  }

  private smoothFrame(frame: Frame, dt: number): Frame {
    const tau = this.tuning.effectiveSmoothSeconds
    if (tau <= 0.001 || (frame.size === 0 && this.smoothMap.size === 0)) {
      this.smoothMap.clear()
      for (const [key, value] of frame) this.smoothMap.set(key, value)
      return frame
    }

    const alpha = 1.0 - Math.exp(-dt / tau)
    const out: Frame = new Map()

    for (const [key, value] of frame) {
      const prev = this.smoothMap.get(key) ?? BLACK
      const blended = mixRgb(prev, value, alpha)
      this.smoothMap.set(key, blended)
      out.set(key, blended)
    }

    for (const key of [...this.smoothMap.keys()]) {
      if (frame.has(key)) continue
      const prev = this.smoothMap.get(key)!
      const faded = scaleRgb(prev, 1.0 - alpha)
      if (faded.r + faded.g + faded.b < 9) {
        this.smoothMap.delete(key)
        continue
      }
      this.smoothMap.set(key, faded)
      out.set(key, faded)
    }

    return out
  }

  // ---- Per-visual implementations ---------------------------------------

  private spectrumBars(i: number, levels: readonly number[], color: Rgb, chromatic: boolean): Rgb {
    const band = roundEven(this.u[i] * (levels.length - 1))
    const lv = levels[clamp(band, 0, levels.length - 1)] / 100.0
    if (lv <= 0.02) return BLACK
    if (this.v[i] > lv) return BLACK
    const t = band / Math.max(1, levels.length - 1)
    const head = this.v[i] > lv - 0.08
    return this.shade(color, chromatic, t, head ? 1.0 : 0.55)
  }

  private freqwave(
    i: number,
    levels: readonly number[],
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const u = this.u[i]
    const band = clamp(roundEven(u * (levels.length - 1)), 0, levels.length - 1)
    const lv = clamp(levels[band] / 100.0, 0, 1)
    if (lv <= 0.04) return BLACK
    const flow = frac(seconds * 0.05 - u * 0.22)
    const hue = frac(flow * 0.55 + (band / levels.length) * 0.30)
    const bright = lv * (0.55 + 0.45 * this.v[i])
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private snowfall(
    i: number,
    treble: number,
    level: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const col = this.u[i] * 20.0
    const colIdx = Math.floor(col)
    const fx = col - colIdx
    const speedBase = 0.20 + 0.35 * level
    let best = 0.0
    for (let layer = 0; layer < 3; layer++) {
      const h = hash(colIdx * 7 + layer, 11)
      const gate = (h % 100) / 100.0
      if (gate > 0.25 + 0.75 * treble) continue
      // legacy: 0.75 + 0.9 * (h >> 8) % 100 / 100.0  (left-associative * / % on doubles)
      const speed = speedBase * (0.75 + ((0.9 * (h >>> 8)) % 100) / 100.0)
      const phase = ((h >>> 16) % 100) / 100.0
      const y = frac(phase - seconds * speed)
      const drift = 0.10 * Math.sin(seconds * 0.7 + phase * 6.28)
      const d = Math.abs(this.v[i] - (1.0 - y)) + Math.abs(fx - 0.5) * drift
      const width = 0.10 + 0.05 * treble
      if (d > width) continue
      const twinkle = 0.65 + 0.35 * Math.sin(seconds * (2.0 + 3.0 * phase) + phase * 6.28)
      const b = (1.0 - d / width) * twinkle * (0.45 + 0.55 * treble)
      if (b > best) best = b
    }
    if (best < 0.03) return BLACK
    const hue = frac(colIdx * 0.13 + 0.05)
    return this.shade(color, chromatic, hue, clamp(best, 0, 1))
  }

  private ripple(i: number, bass: number, color: Rgb, chromatic: boolean): Rgb {
    if (this.ringAge > 2.4) return BLACK
    const grow = 1.0 - Math.exp(-this.ringAge * (1.25 + 1.10 * bass))
    const d = Math.abs(this.dist[i] - grow)
    const width = (0.11 + 0.06 * bass) * this.tuning.rippleWidth
    if (d > width) return BLACK
    const fade = Math.exp(-this.ringAge * 0.45)
    const bright = (1.0 - d / width) * (0.60 + 0.40 * bass) * fade
    const t = frac(this.angle[i] / (2 * Math.PI) + 0.5)
    return scaleRgb(this.shade(color, chromatic, t, 1.0), bright)
  }

  private updateExpandWave(level: number, bass: number, dt: number): void {
    const drive = clamp(level * 0.80 + bass * 0.45, 0, 1)
    const target = 0.06 + 0.94 * drive
    const k = target > this.expandWave ? 0.55 : 0.15
    const step = clamp(dt / 0.05, 0.4, 3.0)
    this.expandWave += (target - this.expandWave) * clamp(k * step, 0, 0.95)
    if (this.expandWave < 0.0005) this.expandWave = 0
    if (this.expandWave > 1.2) this.expandWave = 1.2
  }

  private centerExpand(i: number, level: number, bass: number, color: Rgb, chromatic: boolean): Rgb {
    const d = Math.abs(this.v[i] - this.centerV)
    const dNorm = Math.min(1.0, d / 0.5)
    let best = 0.0
    let bestRing = -1
    for (let ring = 0; ring < 3; ring++) {
      const w = this.expandWave * (1.0 - 0.22 * ring)
      if (w <= 0.001) continue
      const sigma = 0.06 + 0.03 * ring + 0.02 * (1.0 - level)
      const diff = dNorm - w
      const g = Math.exp(-(diff * diff) / (2 * sigma * sigma)) * (1.0 - 0.26 * ring)
      if (g > best) {
        best = g
        bestRing = ring
      }
    }
    const fill =
      dNorm < this.expandWave
        ? 0.26 * (0.4 + (0.6 * (this.expandWave - dNorm)) / Math.max(0.001, this.expandWave))
        : 0
    if (fill > best) {
      best = fill
      bestRing = 0
    }
    const core = Math.exp(-(dNorm * dNorm) / (2 * 0.10 * 0.10)) * (0.30 + 0.45 * bass)
    if (core > best) {
      best = core
      bestRing = -1
    }
    if (best < 0.03) return BLACK
    const bright = Math.min(1.0, best) * (0.55 + 0.45 * level)
    if (bright < 0.02) return BLACK
    const hue = bestRing < 0 ? 0.0 : frac(0.08 + 0.16 * bestRing)
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private cornerBurst(i: number, level: number, color: Rgb, chromatic: boolean): Rgb {
    const du = this.u[i]
    const dv = this.v[i]
    const d = Math.sqrt(du * du + dv * dv) / 1.41421356
    if (d > 1.0) return BLACK
    const reach = 0.06 + 0.94 * clamp(level, 0, 1)
    if (d > reach) return BLACK
    const t = d / Math.max(0.001, reach)
    const bright = (1.0 - 0.65 * t) * (0.55 + 0.45 * level)
    if (this.meterPeak > reach && d > reach - 0.035 && d <= reach) {
      return scaleRgb(WHITE, 0.9)
    }
    const hue = frac(this.u[i] * 0.6 + d * 0.25)
    return scaleRgb(
      chromatic ? fromHue(frac(hueOf(color) + hue), 1.0, 1.0) : color,
      bright,
    )
  }

  private bloom(
    i: number,
    levels: readonly number[],
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const petals = 8
    const a = frac(this.angle[i] / (2 * Math.PI) + 0.5 + seconds * 0.05)
    const petalPos = a * petals
    const petalIdx = Math.floor(petalPos)
    const within = petalPos - petalIdx
    const shape = Math.sin(within * Math.PI)
    if (shape < 0.45) return BLACK
    const band = clamp(
      roundEven((petalIdx / (petals - 1)) * (levels.length - 1)),
      0,
      levels.length - 1,
    )
    const lv = clamp(levels[band] / 100.0, 0, 1)
    if (lv <= 0.05) return BLACK
    const radial = clamp(this.dist[i] / 0.88, 0, 1)
    const reach = 0.15 + 0.85 * lv
    if (radial > reach) return BLACK
    const bright = (0.45 + (0.55 * radial) / Math.max(0.01, reach)) * (0.65 * shape + 0.35) * lv
    const hue = frac((petalIdx / petals) * 0.5)
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private bouncingDrops(
    i: number,
    levels: readonly number[],
    bass: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const band = roundEven(this.u[i] * (levels.length - 1))
    const lv = levels[clamp(band, 0, levels.length - 1)] / 100.0
    if (lv <= 0.03) return BLACK
    const col = roundEven(this.u[i] * 17)
    const phase = frac(col * 0.41)
    const bounce = Math.abs(Math.sin((seconds * (0.9 + 0.7 * bass) + phase) * Math.PI))
    const target = lv * bounce
    if (Math.abs(this.v[i] - target) > 0.07) return BLACK
    const t = band / Math.max(1, levels.length - 1)
    return scaleRgb(this.shade(color, chromatic, t, 1.0), 0.65 + 0.35 * bounce)
  }

  private clouds(i: number, mid: number, seconds: number, color: Rgb, chromatic: boolean): Rgb {
    const x1 = this.u[i] * 1.8 - seconds * 0.10
    const x2 = this.u[i] * 3.1 + this.v[i] * 0.5 - seconds * 0.17
    const w1 = 0.5 + 0.5 * Math.sin(x1 * Math.PI)
    const w2 = 0.5 + 0.5 * Math.sin(x2 * Math.PI + 1.1)
    const wave = Math.max(w1, w2 * 0.8)
    const bright = wave * (0.25 + 0.75 * mid)
    if (bright < 0.42) return BLACK
    const t = frac(this.u[i] * 0.5 + seconds * 0.05)
    return scaleRgb(this.shade(color, chromatic, t, 1.0), clamp(bright, 0, 1))
  }

  private waterfall(
    i: number,
    levels: readonly number[],
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const col = roundEven(this.u[i] * 8)
    const phase = frac(col * 0.23)
    const band = roundEven((col / 8) * (levels.length - 1))
    const lv = levels[clamp(band, 0, levels.length - 1)] / 100.0
    const y = frac(seconds * (0.30 + 0.40 * lv) + phase)
    const d = Math.abs(frac(this.v[i] - y + 0.5) - 0.5)
    const width = Math.min(0.55, (0.16 + 0.10 * lv) * this.tuning.rippleWidth)
    if (d > width) return BLACK
    const bright = (1.0 - d / width) * (0.62 + 0.38 * lv)
    const t = band / Math.max(1, levels.length - 1)
    return scaleRgb(this.shade(color, chromatic, t, 1.0), bright)
  }

  private rain(
    i: number,
    treble: number,
    mid: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    if (treble < 0.20) return BLACK
    const col = roundEven(this.u[i] * 11)
    if (frac(col * 0.29) > 0.55) return BLACK
    const phase = frac(col * 0.53)
    const speed = 0.55 + 0.45 * frac(col * 0.17)
    const y = frac(seconds * speed + phase)
    const x = frac(this.u[i] + this.v[i] * 0.25 - seconds * 0.12 + phase)
    const d = Math.abs(frac(x * 11.0) - 0.5)
    if (d > 0.07) return BLACK
    if (Math.abs(frac(this.v[i] - y + 0.5) - 0.5) > 0.55) return BLACK
    const bright = (0.25 + 0.55 * mid + 0.4 * treble) * (1.0 - d / 0.09)
    const t = frac(col * 0.11)
    return scaleRgb(this.shade(color, chromatic, t, 1.0), clamp(bright, 0, 1))
  }

  private pulse(i: number, bass: number, seconds: number, color: Rgb): Rgb {
    void i
    const attack = 0.5 + 0.5 * Math.sin(seconds * 6.0)
    const bright = clamp(0.10 + 0.70 * bass * attack + 0.25 * bass, 0, 1)
    return scaleRgb(color, bright)
  }

  private mirrorBars(i: number, levels: readonly number[], color: Rgb, chromatic: boolean): Rgb {
    const d = Math.abs(this.u[i] - 0.5) * 2
    const band = roundEven(d * (levels.length - 1))
    const lv = levels[clamp(band, 0, levels.length - 1)] / 100.0
    if (lv <= 0.02 || this.v[i] > lv) return BLACK
    const t = band / Math.max(1, levels.length - 1)
    const head = this.v[i] > lv - 0.10
    return this.shade(color, chromatic, t, head ? 1.0 : 0.5)
  }

  private levelMeter(i: number, level: number, color: Rgb, chromatic: boolean): Rgb {
    const len = 0.05 + 0.95 * clamp(level, 0, 1)
    const u = this.u[i]
    if (u <= len) return this.shade(color, chromatic, u, 0.55 + 0.45 * len)
    if (Math.abs(u - this.meterPeak) < 0.035) return WHITE
    return BLACK
  }

  private polarBars(i: number, levels: readonly number[], color: Rgb, chromatic: boolean): Rgb {
    const rings = 4
    const radial = clamp(this.dist[i] / 0.92, 0, 1)
    const radialPos = radial * rings
    const ringIdx = Math.floor(radialPos)
    const within = radialPos - ringIdx
    const ringWidth = 0.34
    if (within >= ringWidth) return BLACK
    const shaped = Math.sin((within / ringWidth) * Math.PI)
    const band = clamp(
      roundEven((Math.min(ringIdx, rings - 1) / (rings - 1)) * (levels.length - 1)),
      0,
      levels.length - 1,
    )
    const lv = clamp(levels[band] / 100.0, 0, 1)
    if (lv <= 0.05) return BLACK
    const bright = shaped * (0.35 + 0.65 * lv)
    if (bright < 0.03) return BLACK
    const hue = frac((ringIdx / rings) * 0.6)
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private waveform(
    i: number,
    bass: number,
    level: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const u = this.u[i]
    const amp = 0.16 + 0.24 * bass
    const phase = seconds * 1.9
    const wave =
      amp * Math.sin(u * Math.PI * 2.0 + phase) +
      amp * 0.35 * Math.sin(u * Math.PI * 5.0 - phase * 1.7)
    const y = 0.5 + wave
    const d = Math.min(Math.abs(this.v[i] - y), Math.abs(this.v[i] - (1.0 - y)))
    const core = 0.045 + 0.045 * level
    const glow = 0.22
    if (d > glow + core) return BLACK
    const bright = d <= core ? 0.75 + 0.25 * level : Math.exp(-(d - core) * 9.0) * 0.45
    if (bright < 0.03) return BLACK
    const hue = frac(u * 0.85)
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private radarSweep(
    i: number,
    levels: readonly number[],
    level: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const a = frac(this.angle[i] / (2 * Math.PI) + 0.5)
    const sweep = frac(seconds * (0.22 + 0.30 * level))
    const behind = frac(sweep - a + 1.0)
    const trail = Math.exp(-behind * (5.0 + 6.0 * level))
    if (trail < 0.08) return BLACK
    const band = clamp(Math.trunc(a * (levels.length - 1)), 0, levels.length - 1)
    const lv = levels[band] / 100.0
    const bright = trail * (0.35 + 0.65 * lv)
    return this.shade(color, chromatic, a, bright)
  }

  private beatSpark(i: number, bass: number, color: Rgb, chromatic: boolean): Rgb {
    if (this.beatEnv < 0.05) return BLACK
    const n = clamp(roundEven((10 + 55 * bass) * this.beatEnv), 1, 100)
    const h = hash(this.index[i], this.beatCount)
    if (h % 100 >= n) return BLACK
    const bright = this.beatEnv * (0.55 + (0.45 * ((h >>> 8) % 100)) / 100.0)
    return this.shade(color, chromatic, (h % 360) / 360.0, bright)
  }

  private ribbon(
    i: number,
    levels: readonly number[],
    level: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const u = this.u[i]
    const band = clamp(Math.trunc(u * (levels.length - 1)), 0, levels.length - 1)
    const lv = clamp(levels[band] / 100.0, 0, 1)
    const speed = 0.22 + 0.35 * level
    const p1 = frac(this.v[i] + seconds * speed + u * 0.55)
    const p2 = frac(this.v[i] - seconds * speed * 0.82 + 0.5 - u * 0.35)
    const d1 = Math.min(p1, 1.0 - p1)
    const d2 = Math.min(p2, 1.0 - p2)
    const w = 0.055 + 0.045 * level
    const in1 = d1 <= w
    const in2 = d2 <= w
    if (!in1 && !in2) return BLACK
    const b1 = in1 ? 1.0 - d1 / w : 0.0
    const b2 = in2 ? 1.0 - d2 / w : 0.0
    let bright = Math.max(b1, b2) * (0.40 + 0.60 * lv)
    if (in1 && in2) bright = Math.min(1.0, bright * 1.5 + 0.20)
    const hue = in1 && in2 ? 0.0 : in1 ? 0.12 : 0.62
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private centerBurst(i: number, level: number, color: Rgb, chromatic: boolean): Rgb {
    const reach = 0.22 + 0.78 * Math.pow(level, 0.6)
    if (this.dist[i] > reach) return BLACK
    const bright = (1.0 - this.dist[i] / reach) * (0.40 + 0.60 * level) + 0.30 * this.beatEnv
    return this.shade(color, chromatic, 1.0 - this.dist[i], Math.min(1.0, bright))
  }

  private aurora(
    i: number,
    mid: number,
    bass: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const u = this.u[i]
    const v = this.v[i]
    const w1 = 0.5 + 0.5 * Math.sin((u * 2.2 - seconds * 0.30 + v * 0.55) * Math.PI)
    const w2 = 0.5 + 0.5 * Math.sin((u * 3.7 + seconds * 0.17 - v * 0.80) * Math.PI)
    const curtain = Math.pow(w1 * 0.65 + w2 * 0.35, 1.6)
    const bright = curtain * (0.30 + 0.70 * Math.max(mid, bass * 0.8))
    if (bright < 0.03) return BLACK
    const hue = frac(u * 0.45 + seconds * 0.03)
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private fire(
    i: number,
    bass: number,
    level: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const v = this.v[i]
    const u = this.u[i]
    const height = 0.28 + 0.62 * clamp(level * 0.7 + bass * 0.5, 0, 1)
    if (v > height) return BLACK
    const flick = 0.72 + 0.28 * Math.sin(seconds * (5.0 + 4.0 * frac(u * 7.0)) + u * 9.0)
    const heat = (1.0 - v / Math.max(0.01, height)) * flick
    if (heat < 0.05) return BLACK
    const hue = 0.02 + 0.10 * (1.0 - heat)
    return this.shade(color, chromatic, hue, clamp(heat * 1.05, 0, 1))
  }

  private heartbeat(i: number, level: number, color: Rgb, chromatic: boolean): Rgb {
    const pulse = 0.55 * this.beatEnv + 0.45 * level
    if (pulse < 0.05) return BLACK
    const radial = clamp(this.dist[i] / 0.95, 0, 1)
    const halo = Math.exp(-radial * radial * 2.2)
    const bright = pulse * (0.45 + 0.55 * halo)
    if (bright < 0.03) return BLACK
    const hue = frac(radial * 0.20)
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private impact(i: number, level: number, bass: number, color: Rgb, chromatic: boolean): Rgb {
    if (this.ringAge > 1.2) return BLACK
    const speed = 1.8 + 1.4 * bass
    const radius = 1.0 - Math.exp(-this.ringAge * speed)
    const d = Math.abs(this.dist[i] - radius)
    const sigma = 0.030
    if (d > sigma * 3) return BLACK
    const fade = Math.exp(-this.ringAge * 2.6)
    const bright = Math.exp(-(d * d) / (2 * sigma * sigma)) * fade * (0.55 + 0.45 * level)
    if (bright < 0.04) return BLACK
    return this.shade(color, chromatic, 0.0, clamp(bright, 0, 1))
  }

  private vortex(
    i: number,
    levels: readonly number[],
    level: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const angle = this.angle[i] / (2 * Math.PI) + 0.5
    const radial = clamp(this.dist[i] / 0.95, 0, 1)
    if (radial > 0.15 + 0.85 * level) return BLACK
    const arms = 3.0
    const phase = angle * arms - radial * 3.2 - seconds * 0.55
    const arm = 0.5 + 0.5 * Math.sin(phase * 2 * Math.PI)
    const bright = Math.pow(arm, 2.4) * (0.35 + 0.65 * level)
    if (bright < 0.03) return BLACK
    const band = clamp(Math.trunc(radial * (levels.length - 1)), 0, levels.length - 1)
    const lv = clamp(levels[band] / 100.0, 0, 1)
    const hue = frac(radial * 0.5 + 0.10)
    return this.shade(color, chromatic, hue, clamp(bright * (0.55 + 0.45 * lv), 0, 1))
  }

  private petalRing(
    i: number,
    levels: readonly number[],
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const petals = 8
    const a = frac(this.angle[i] / (2 * Math.PI) + 0.5 + seconds * 0.05)
    const petalPos = a * petals
    const petalIdx = Math.floor(petalPos)
    const within = petalPos - petalIdx
    const shape = Math.sin(within * Math.PI)
    const radial = clamp(this.dist[i] / 0.92, 0, 1)
    const band = clamp(
      roundEven((petalIdx / (petals - 1)) * (levels.length - 1)),
      0,
      levels.length - 1,
    )
    const lv = clamp(levels[band] / 100.0, 0, 1)
    const petalBright =
      shape >= 0.45 && radial <= 0.18 + 0.82 * lv
        ? (0.45 + (0.55 * radial) / Math.max(0.01, 0.18 + 0.82 * lv)) *
          (0.65 * shape + 0.35) *
          lv
        : 0.0
    let ringBright = 0.0
    for (const rr of [0.18, 0.34]) {
      const d = Math.abs(radial - rr)
      if (d > 0.055) continue
      const g = 1.0 - d / 0.055
      const bl = clamp(levels[6] / 100.0, 0, 1)
      ringBright = Math.max(ringBright, g * (0.30 + 0.70 * bl))
    }
    const bright = Math.max(petalBright, ringBright)
    if (bright < 0.03) return BLACK
    const hue = petalBright >= ringBright ? frac((petalIdx / petals) * 0.5) : 0.55
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private plasma(
    i: number,
    level: number,
    bass: number,
    seconds: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const u = this.u[i]
    const v = this.v[i]
    const t = seconds * (0.55 + 0.85 * bass)
    const value =
      Math.sin(u * 5.5 + t) +
      Math.sin(v * 7.0 + t * 1.31) +
      Math.sin((u + v) * 4.2 - t * 0.77)
    const n = frac(value / 6.0 + 0.5)
    const contrast = 1.0 - 0.55 * clamp(level, 0, 1)
    const bright = Math.pow(n, 1.0 + contrast * 2.0) * (0.45 + 0.55 * level)
    if (bright < 0.035) return BLACK
    return this.shade(color, chromatic, n, clamp(bright * 1.15, 0, 1))
  }

  private barsCollide(
    i: number,
    levels: readonly number[],
    level: number,
    color: Rgb,
    chromatic: boolean,
  ): Rgb {
    const edge = Math.min(this.u[i], 1.0 - this.u[i]) * 2.0
    const bars = 8
    const bar = Math.min(bars - 1, Math.trunc(edge * bars))
    const barEdge = (bar + 0.5) / bars
    const band = clamp(roundEven(barEdge * (levels.length - 1)), 0, levels.length - 1)
    const lv = clamp(levels[band] / 100.0, 0, 1)
    if (lv <= 0.04) return BLACK
    const reach = Math.min(this.collidePos, 0.10 + 0.90 * lv)
    if (barEdge > reach) return BLACK
    const tipness = clamp(1.0 - (reach - barEdge) / 0.22, 0, 1)
    let bright = (0.35 + 0.65 * tipness) * (0.55 + 0.45 * level)
    const seam = clamp((edge - 0.93) / 0.07, 0, 1)
    if (this.collidePos > 0.90 && seam > 0) {
      bright = Math.max(bright, seam * (0.85 + 0.45 * this.beatEnv))
    }
    if (bright < 0.03) return BLACK
    const hue = frac((bar / bars) * 0.5)
    return this.shade(color, chromatic, hue, clamp(bright, 0, 1))
  }

  private fireField(i: number, level: number, color: Rgb, chromatic: boolean): Rgb {
    if (this.heat === null) return BLACK
    const c = clamp(Math.trunc(this.u[i] * (GRID_COLS - 1) + 0.5), 0, GRID_COLS - 1)
    const r = clamp(Math.trunc(this.v[i] * (GRID_ROWS - 1) + 0.5), 0, GRID_ROWS - 1)
    const heat = this.heat[r * GRID_COLS + c]
    if (heat < 0.03) return BLACK
    const hue = 0.02 + 0.09 * (1.0 - Math.min(1.0, heat))
    const bright = clamp(heat * (1.05 + 0.35 * level), 0, 1)
    return this.shade(color, chromatic, hue, bright)
  }

  private beatBlocks(i: number, level: number, color: Rgb, chromatic: boolean): Rgb {
    if (this.pongTrail === null) return BLACK
    const c = clamp(Math.trunc(this.u[i] * (GRID_COLS - 1) + 0.5), 0, GRID_COLS - 1)
    const r = clamp(Math.trunc(this.v[i] * (GRID_ROWS - 1) + 0.5), 0, GRID_ROWS - 1)
    const trail = this.pongTrail[r * GRID_COLS + c]
    if (trail < 0.06) return BLACK
    const bright = Math.min(1.0, trail) * (0.60 + 0.40 * level)
    if (bright < 0.04) return BLACK
    return this.shade(color, chromatic, trail > 0.85 ? 0.0 : 0.5, clamp(bright, 0, 1))
  }

  private scanner(i: number, level: number, color: Rgb, chromatic: boolean): Rgb {
    if (this.scannerTrail === null) return BLACK
    const c = clamp(Math.trunc(this.u[i] * (GRID_COLS - 1) + 0.5), 0, GRID_COLS - 1)
    const trail = this.scannerTrail[c]
    if (trail < 0.05) return BLACK
    const bright = Math.min(1.0, trail) * (0.60 + 0.40 * this.v[i]) * (0.55 + 0.45 * level)
    if (bright < 0.035) return BLACK
    return this.shade(color, chromatic, frac(c * 0.07), clamp(bright, 0, 1))
  }

  private updateLowResState(
    visual: MusicVisual,
    level: number,
    bass: number,
    treble: number,
    dt: number,
  ): void {
    void treble
    const step = clamp(dt / 0.05, 0.3, 3.0)
    this.stateClock += dt

    if (visual === 'FireField') {
      if (this.heat === null) this.heat = new Float64Array(GRID_COLS * GRID_ROWS)
      const reach = clamp(0.18 + 0.42 * (level * 0.6 + bass * 0.55), 0.18, 0.58)
      const tick = Math.trunc(this.stateClock / 0.12)
      for (let c = 0; c < GRID_COLS; c++) {
        const n = (hash(c, tick) % 100) / 100.0
        const n2 = (hash(c * 7 + 3, Math.trunc(tick / 2)) % 100) / 100.0
        const fuel = clamp(level * 0.55 + bass * 0.65, 0, 1.0)
        let strength = 0.35 + 0.95 * n
        if (n2 < 0.18) strength *= 0.15
        const flick = 0.85 + 0.30 * Math.sin(this.phase * (5.0 + 6.0 * n) + c * 2.3)
        this.heat[c] = Math.max(this.heat[c] * 0.82, fuel * flick * strength)
      }
      for (let r = 1; r < GRID_ROWS; r++) {
        const rowRatio = r / (GRID_ROWS - 1)
        for (let c = 0; c < GRID_COLS; c++) {
          const colTop = 0.70 + (0.55 * (hash(c * 13 + 5, 9) % 100)) / 100.0
          let heightFade = 1.0 - 0.72 * rowRatio
          if (rowRatio > reach * colTop) heightFade *= 0.30
          const me = r * GRID_COLS + c
          const below = (r - 1) * GRID_COLS + c
          let spread = this.heat[below]
          if (c > 0) spread = Math.max(spread, this.heat[below - 1] * 0.92)
          if (c < GRID_COLS - 1) spread = Math.max(spread, this.heat[below + 1] * 0.92)
          const turbulence =
            0.90 + 0.20 * ((hash(c * 5 + r, Math.trunc(this.stateClock / 0.09)) % 100) / 100.0)
          this.heat[me] = clamp(spread * heightFade * turbulence * (0.86 + 0.08 * step), 0, 1.0)
        }
      }
    } else if (visual === 'BeatBlocks') {
      if (this.pongTrail === null) this.pongTrail = new Float64Array(GRID_COLS * GRID_ROWS)
      for (let p = 0; p < this.pongTrail.length; p++) {
        this.pongTrail[p] = Math.max(0.0, this.pongTrail[p] - 4.5 * step * 0.10)
      }
      const beatNow = this.beatCount
      if (beatNow !== this.lastBeatSeen) {
        this.lastBeatSeen = beatNow
        for (let n = 0; n < 3; n++) {
          const h = hash(beatNow * 31 + n, 17)
          const col = Math.trunc(h % (GRID_COLS - 3))
          const row = Math.trunc(((h >>> 8) % (GRID_ROWS - 2)) >>> 0)
          for (let dr = 0; dr < 2; dr++) {
            for (let dc = 0; dc < 3; dc++) {
              const p2 = (row + dr) * GRID_COLS + (col + dc)
              if (p2 >= 0 && p2 < this.pongTrail.length) {
                this.pongTrail[p2] = Math.min(1.3, this.pongTrail[p2] + 1.20)
              }
            }
          }
        }
      }
    } else if (visual === 'BarsCollide') {
      const target = clamp(0.16 + 0.95 * level + 0.45 * this.beatEnv, 0, 1.08)
      const k = target > this.collidePos ? 0.65 : 0.12
      this.collidePos += (target - this.collidePos) * clamp(k * step, 0, 0.95)
      if (this.collidePos < 0.001) this.collidePos = 0
    } else if (visual === 'Scanner') {
      if (this.scannerTrail === null) this.scannerTrail = new Float64Array(GRID_COLS)
      for (let c = 0; c < GRID_COLS; c++) {
        this.scannerTrail[c] = Math.max(0.0, this.scannerTrail[c] - 1.15 * step * 0.10)
      }
      const beatNow = this.beatCount
      if (beatNow !== this.lastBeatSeen) {
        this.lastBeatSeen = beatNow
        this.scannerPos += this.scannerDir
        if (this.scannerPos >= GRID_COLS - 1) {
          this.scannerPos = GRID_COLS - 1
          this.scannerDir = -1.0
        } else if (this.scannerPos <= 0) {
          this.scannerPos = 0
          this.scannerDir = 1.0
        }
      }
      const head = clamp(roundEven(this.scannerPos), 0, GRID_COLS - 1)
      this.scannerTrail[head] = Math.min(1.4, this.scannerTrail[head] + 1.30)
      const near = head + Math.trunc(this.scannerDir)
      if (near >= 0 && near < GRID_COLS) {
        this.scannerTrail[near] = Math.min(1.4, this.scannerTrail[near] + 0.85)
      }
    }
  }
}
