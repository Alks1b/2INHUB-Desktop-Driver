import { loadAppModule } from './node-module'

/**
 * WASAPI loopback capture + 23-band FFT analysis.
 *
 * Mirrors the legacy reference AudioCapture behavior:
 *  - 18 ms analysis tick (peak gate, -54 dBFS silence watchdog, auto-gain 0.5..24)
 *  - 1024-point Hann FFT, 23 band edges with per-band trim, dB + auto gain -> 0..100
 *  - session restart when the loopback stream goes quiet for 3 s (picks up a new
 *    default playback device, like the legacy multi-endpoint re-selection loop)
 *
 * Endpoint transport uses the prebuilt `loopback-capture` N-API addon (forced
 * PCM16 stereo 48 kHz with AUTOCONVERTPCM). The addon binds the system default
 * render endpoint at start(); it does not expose WASAPI endpoint enumeration, so
 * switching endpoints is done by tearing down and reopening the session, which
 * re-resolves GetDefaultAudioEndpoint (the legacy build's explicit EnumAudioEndpoints
 * signal competition is therefore not replicated here).
 */

export const BAND_COUNT = 23
export const BAR_COUNT = 13
export const BAND_EDGES = [
  30, 60, 100, 160, 240, 300, 350, 400, 440, 500, 600, 800, 1000, 1500, 2000, 2600, 3000,
  4000, 6000, 8000, 10000, 14000, 16000,
]
const BAND_TRIM = [
  2, 0, -1, -1, 2, 2, 9, 13, 8, 29, 7, 2, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
]

const FFT_SIZE = 1024
const TICK_MS = 18
const SILENT_TICKS_TO_CLEAR = 14
const SESSION_SILENT_RESTART_MS = 5000
const SESSION_NO_PACKET_RESTART_MS = 3000
const SESSION_RESTART_DELAY_MS = 400

const WINDOW = (() => {
  const w = new Float64Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1))
  }
  return w
})()

interface LoopbackCaptureLike {
  startSystemAudio(callback: (chunk: Buffer) => void): void
  stop(): void
  readonly lastError?: string | null
}

interface LoopbackModule {
  LoopbackCapture: new () => LoopbackCaptureLike
}

let loopbackModule: LoopbackModule | null | undefined

function loadLoopback(): LoopbackModule | null {
  if (loopbackModule !== undefined) return loopbackModule
  try {
    const mod = loadAppModule<LoopbackModule>('loopback-capture')
    loopbackModule = mod && typeof mod.LoopbackCapture === 'function' ? mod : null
  } catch (error) {
    console.warn(
      `[hid-host] audio capture unavailable: ${error instanceof Error ? error.message : String(error)}`,
    )
    loopbackModule = null
  }
  return loopbackModule
}

export class AudioCapture {
  readonly levels = new Int32Array(BAND_COUNT)
  readonly bands = new Float32Array(BAND_COUNT)

  level = 0
  bass = 0
  mid = 0
  gain = 1
  noiseFloor = 0.05
  lastPeak = 0
  lastError: string | null = null
  silentTicks = 0

  private lastPacketAt = 0
  private peakAccum = 0
  private capture: LoopbackCaptureLike | null = null
  private running = false
  private sessionStartedAt = 0
  private tickTimer: NodeJS.Timeout | null = null
  private restartTimer: NodeJS.Timeout | null = null
  private readonly re = new Float64Array(FFT_SIZE)
  private readonly im = new Float64Array(FFT_SIZE)
  private readonly db = new Float64Array(BAND_COUNT)

  get isRunning(): boolean {
    return this.running
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.lastError = null
    this.silentTicks = 0
    this.peakAccum = 0
    this.level = 0
    this.lastPeak = 0
    this.openSession()
    this.tickTimer = setInterval(() => this.tickOnce(), TICK_MS)
    this.tickTimer.unref?.()
  }

  stop(): void {
    if (!this.running && !this.capture && !this.tickTimer && !this.restartTimer) return
    this.running = false
    if (this.tickTimer) {
      clearInterval(this.tickTimer)
      this.tickTimer = null
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    this.closeSession()
    this.level = 0
    this.bass = 0
    this.mid = 0
    this.levels.fill(0)
    this.bands.fill(0)
    this.lastPeak = 0
    this.silentTicks = 0
  }

  /**
   * Kept for the music loop: the watchdog/auto-gain now run on their own 18 ms
   * tick (like the legacy AudioCapture behavior), so this only reports a terminal addon error.
   */
  tick(): void {
    if (!this.running) return
    const captureError = this.capture?.lastError
    if (captureError) this.lastError = captureError
  }

  private openSession(): void {
    const mod = loadLoopback()
    if (!mod) {
      this.lastError = 'loopback-capture addon unavailable'
      return
    }
    try {
      this.closeSession()
      const capture = new mod.LoopbackCapture()
      capture.startSystemAudio((chunk) => this.onChunk(chunk))
      this.capture = capture
      this.sessionStartedAt = Date.now()
      this.lastPacketAt = this.sessionStartedAt
      this.peakAccum = 0
      this.lastError = null
    } catch (error) {
      this.closeSession()
      this.lastError = error instanceof Error ? error.message : String(error)
      console.warn(`[hid-host] audio start: ${this.lastError}`)
    }
  }

  private closeSession(): void {
    const capture = this.capture
    this.capture = null
    if (!capture) return
    try {
      capture.stop()
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
    }
  }

  private scheduleRestart(): void {
    if (!this.running || this.restartTimer) return
    this.closeSession()
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      if (!this.running) return
      this.openSession()
    }, SESSION_RESTART_DELAY_MS)
    this.restartTimer.unref?.()
  }

  /** 18 ms analysis tick (legacy RunSession loop body). */
  private tickOnce(): void {
    if (!this.running) return
    const captureError = this.capture?.lastError
    if (captureError) {
      this.lastError = captureError
      this.scheduleRestart()
      return
    }

    const now = Date.now()
    let peak = this.peakAccum
    this.peakAccum = 0
    if (peak < this.noiseFloor) peak = 0
    this.lastPeak = peak

    if (peak < 0.002) this.silentTicks++
    else this.silentTicks = 0
    if (this.silentTicks >= SILENT_TICKS_TO_CLEAR) {
      this.levels.fill(0)
      this.bands.fill(0)
      this.bass = 0
      this.mid = 0
    }

    const level = Math.min(1, peak * this.gain)
    this.level = Math.max(this.level * 0.7, level)

    if (peak > 0.002) {
      this.gain = Math.max(
        0.5,
        Math.min(24, this.gain * (peak * this.gain < 0.75 ? 1.06 : 0.96)),
      )
    }

    // Session restart when the endpoint stops delivering (e.g. default output switched):
    // mirrors RunSession's 5 s / 3 s / 0.004 silence exit + 400 ms retry.
    if (
      this.capture &&
      now - this.sessionStartedAt > SESSION_SILENT_RESTART_MS &&
      this.level < 0.004 &&
      now - this.lastPacketAt > SESSION_NO_PACKET_RESTART_MS
    ) {
      this.scheduleRestart()
    }
  }

  private onChunk(chunk: Buffer): void {
    if (!this.running) return
    const channels = 2
    const sampleRate = 48000
    const frames = Math.floor(chunk.length / 2 / channels)
    if (frames < 64) return
    // Peak covers the whole packet (matches the legacy AudioCapture behavior); only the last
    // FFT_SIZE frames of the first channel feed the FFT window.
    let peak = 0
    for (let i = 0; i < frames; i++) {
      const value = chunk.readInt16LE(i * channels * 2) / 32768
      const abs = Math.abs(value)
      if (abs > peak) peak = abs
    }
    if (peak > this.peakAccum) this.peakAccum = peak
    this.lastPacketAt = Date.now()

    const start = frames > FFT_SIZE ? frames - FFT_SIZE : 0
    const avail = frames - start
    for (let i = 0; i < avail; i++) {
      const frameOffset = (start + i) * channels * 2
      const value = chunk.readInt16LE(frameOffset) / 32768
      this.re[i] = value * WINDOW[i]
      this.im[i] = 0
    }
    for (let i = avail; i < FFT_SIZE; i++) {
      this.re[i] = 0
      this.im[i] = 0
    }

    this.fft()
    this.accumulateBands(peak, channels, sampleRate)
  }

  private fft(): void {
    const n = FFT_SIZE
    const re = this.re
    const im = this.im
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) {
        let tmp = re[i]
        re[i] = re[j]
        re[j] = tmp
        tmp = im[i]
        im[i] = im[j]
        im[j] = tmp
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const angle = (-2 * Math.PI) / len
      const wLenRe = Math.cos(angle)
      const wLenIm = Math.sin(angle)
      for (let i = 0; i < n; i += len) {
        let wRe = 1
        let wIm = 0
        for (let j = 0; j < len / 2; j++) {
          const uRe = re[i + j]
          const uIm = im[i + j]
          const vRe = re[i + j + len / 2] * wRe - im[i + j + len / 2] * wIm
          const vIm = re[i + j + len / 2] * wIm + im[i + j + len / 2] * wRe
          re[i + j] = uRe + vRe
          im[i + j] = uIm + vIm
          re[i + j + len / 2] = uRe - vRe
          im[i + j + len / 2] = uIm - vIm
          const nextRe = wRe * wLenRe - wIm * wLenIm
          wIm = wRe * wLenIm + wIm * wLenRe
          wRe = nextRe
        }
      }
    }
  }

  private accumulateBands(_peakRaw: number, _channels: number, sampleRate: number): void {
    const n = FFT_SIZE
    const scale = 4.0 / n
    const nyquist = n / 2 - 1
    for (let b = 0; b < BAND_COUNT; b++) {
      const f0 = BAND_EDGES[b]
      const f1 = b + 1 < BAND_COUNT ? BAND_EDGES[b + 1] : sampleRate / 2
      const k0 = Math.max(1, Math.trunc((n * f0) / sampleRate))
      const k1 = Math.min(nyquist, Math.trunc((n * f1) / sampleRate))
      let power = 0
      for (let k = k0; k <= k1; k++) {
        power += this.re[k] * this.re[k] + this.im[k] * this.im[k]
      }
      const mag = Math.sqrt(power) * scale
      this.db[b] = 20 * Math.log10(mag + 1e-9) + BAND_TRIM[b]
    }

    for (let b = 0; b < BAND_COUNT; b++) {
      const target = Math.max(0, Math.min(100, Math.trunc(this.db[b] + 85)))
      const prev = this.levels[b]
      const next =
        target >= prev ? prev + (target - prev) * 0.75 : prev * 0.6 + target * 0.4
      this.levels[b] = Math.round(next)
      this.bands[b] = this.levels[b] / 100
    }

    let bassSum = 0
    for (let b = 0; b < 6; b++) bassSum += this.levels[b]
    let midSum = 0
    for (let b = 6; b < BAR_COUNT; b++) midSum += this.levels[b]
    this.bass = bassSum / 600
    this.mid = midSum / ((BAR_COUNT - 6) * 100)
  }
}
