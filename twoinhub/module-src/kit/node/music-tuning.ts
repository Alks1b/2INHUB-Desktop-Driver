/**
 * Port of the legacy reference MusicTuning.
 *
 * legacy kept these as process-wide statics (one keyboard per Node backend). The Node
 * kit hosts several devices/producers inside one process, so the same values
 * live on a per-renderer `MusicTuningState` instance instead; the names and
 * defaults mirror the legacy class one-to-one.
 */

export interface ColorScheme {
  name: string
  hue0: number
  hue1: number
  sat: number
}

export interface PacingProfile {
  name: string
  upTo40: number
  upTo60: number
  upTo85: number
  above85: number
  pageDelayMs: number
}

export const COLOR_SCHEMES: readonly ColorScheme[] = [
  { name: '官方彩虹', hue0: 0.0, hue1: 1.0, sat: 1.0 },
  { name: '海洋', hue0: 0.5, hue1: 0.63, sat: 0.85 },
  { name: '霓虹', hue0: 0.76, hue1: 0.96, sat: 1.0 },
  { name: '日落', hue0: 0.02, hue1: 0.13, sat: 0.95 },
  { name: '森林', hue0: 0.22, hue1: 0.42, sat: 0.9 },
  { name: '冰蓝', hue0: 0.46, hue1: 0.6, sat: 0.55 },
  { name: '紫罗兰', hue0: 0.7, hue1: 0.86, sat: 0.8 },
  { name: '火焰', hue0: 0.96, hue1: 1.1, sat: 1.0 },
]

export const WIRED_PACING: PacingProfile = {
  name: '有线',
  upTo40: 55,
  upTo60: 70,
  upTo85: 85,
  above85: 100,
  pageDelayMs: 2,
}

export const OC_PACING: PacingProfile = {
  name: 'OC',
  upTo40: 16,
  upTo60: 20,
  upTo85: 24,
  above85: 30,
  pageDelayMs: 0,
}

export const PACING_PROFILES: readonly PacingProfile[] = [
  { name: '档1 · 页4', upTo40: 75, upTo60: 95, upTo85: 115, above85: 140, pageDelayMs: 4 },
  { name: '档2 · 页5', upTo40: 75, upTo60: 95, upTo85: 115, above85: 140, pageDelayMs: 5 },
  { name: '档3 · 页6', upTo40: 75, upTo60: 95, upTo85: 115, above85: 140, pageDelayMs: 6 },
  { name: '档4 · 页7', upTo40: 75, upTo60: 95, upTo85: 115, above85: 140, pageDelayMs: 7 },
  { name: '保守 · 页7', upTo40: 90, upTo60: 110, upTo85: 130, above85: 150, pageDelayMs: 7 },
]

/** Clamp helper matching `Math.Clamp` (NaN stays NaN only where legacy would throw; callers pass finite). */
export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}

/** legacy `Math.Round(double)` uses banker's rounding (to-even). */
export function roundEven(x: number): number {
  const f = Math.floor(x)
  const diff = x - f
  if (diff > 0.5) return f + 1
  if (diff < 0.5) return f
  return f % 2 === 0 ? f : f + 1
}

export class MusicTuningState {
  /** Whole-keyboard brightness multiplier (0.4..1.6). */
  brightness = 1.0
  /** Global speed multiplier; >1 is faster. */
  speed = 1.2
  /** Level / gain multiplier. */
  gain = 1.0
  /** Sensitivity (0.5..2.5); used as input pre-gain in the renderer. */
  sensitivity = 1.0
  hueRotate = 0.0
  hueWheelEasterEgg = false
  rippleSpeed = 0.55
  rippleWidth = 1.35
  /** Inter-frame colour smoothing (seconds). */
  smoothSeconds = 0.1
  defaultFrameMs = 80
  pageDelayMs = 6
  fullFrames = true
  gradientColors = true
  fadeOutSeconds = 0.35
  silenceHoldSeconds = 1.2
  minBrightness = 0.2
  fadeInSeconds = 0.45

  useWiredPacing = false
  ocMode = false
  smoothColors = false
  wirelessHueLevels = 12
  wirelessHueSpan = 1.0
  pacingProfileIndex = 0

  colorSchemeIndex = 0
  customScheme: ColorScheme | null = null

  get pacing(): PacingProfile {
    if (!this.useWiredPacing) {
      const idx = Math.max(
        0,
        Math.min(PACING_PROFILES.length - 1, this.pacingProfileIndex),
      )
      return PACING_PROFILES[idx]
    }
    return this.ocMode ? OC_PACING : WIRED_PACING
  }

  /** OC compresses the colour transition to ≤40 ms so beats feel "harder". */
  get effectiveSmoothSeconds(): number {
    return this.ocMode && this.useWiredPacing
      ? Math.min(this.smoothSeconds, 0.04)
      : this.smoothSeconds
  }

  get scheme(): ColorScheme {
    if (this.customScheme) return this.customScheme
    const idx = Math.max(0, Math.min(COLOR_SCHEMES.length - 1, this.colorSchemeIndex))
    return COLOR_SCHEMES[idx]
  }

  frameMsForPageCost(pages: number): number {
    if (!this.useWiredPacing) return clamp(pages * 12, 44, 160)
    if (this.ocMode) return clamp(pages * 4, 16, 40)
    return clamp(pages * 10, 40, 120)
  }

  frameMsFor(lit: number): number {
    const p = this.pacing
    if (lit <= 40) return p.upTo40
    if (lit <= 60) return p.upTo60
    if (lit <= 85) return p.upTo85
    return p.above85
  }
}

/** Lightweight projection of MusicConfig -> MusicTuningState (matches legacy ApplyTuning). */
export interface MusicTuningInput {
  brightness: number
  speed: number
  smooth: number
  gain: number
  sensitivity: number
  ocMode: boolean
  schemeId: number
  customScheme: { hue0: number; hue1: number; sat: number }
}

export function applyMusicTuning(
  tuning: MusicTuningState,
  cfg: MusicTuningInput,
  wired: boolean,
): void {
  tuning.brightness = clamp(cfg.brightness / 100.0, 0.0, 1.6)
  tuning.speed = clamp(cfg.speed, 0.5, 2.5)
  tuning.smoothSeconds = clamp(cfg.smooth, 0.0, 0.5)
  tuning.gain = clamp(cfg.gain, 0.2, 3.0)
  tuning.sensitivity = clamp(cfg.sensitivity, 0.5, 2.5)
  tuning.useWiredPacing = wired
  tuning.ocMode = wired && cfg.ocMode
  tuning.smoothColors = wired
  if (cfg.schemeId >= 0 && cfg.schemeId < COLOR_SCHEMES.length) {
    tuning.colorSchemeIndex = cfg.schemeId
    tuning.customScheme = null
  } else {
    tuning.customScheme = {
      name: '自定义',
      hue0: cfg.customScheme.hue0,
      hue1: cfg.customScheme.hue1,
      sat: clamp(cfg.customScheme.sat, 0.2, 1.0),
    }
  }
}
