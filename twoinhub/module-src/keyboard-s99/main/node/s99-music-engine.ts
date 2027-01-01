/**
 * VGN S99 music engine: WASAPI loopback -> 23-band spectrum -> MusicVisualRenderer
 * -> per-key RGB frame -> host StreamSink (one pump per device).
 *
 * Ported from the legacy reference MusicEngine and patterned
 * after keyboard/main/node/k98-music-engine.ts (local copy; no cross-module import).
 *
 * Differences from K98Pro:
 *  - S99's legacy MusicEngine uses one cadence rule for both transports:
 *      period = clamp(roundEven(baseMs / max(0.25, cfg.speed)), 33, 250)
 *    where baseMs = pattern.frameIntervalMs (else motion.frameMs, else 80).
 *    The Node backend pump separately paces wired frames (62 ms) / wireless pages.
 *  - S99 wireless 0x12 sends its own 2 ms page gaps inside the protocol and
 *    ShowFrameAsync calls with BrightnessPercent=100, so the engine scales colors
 *    itself (MusicTuning brightness -> renderer). OC only affects tuning when wired.
 *  - Wired OC paces at resolveS99WiredOcPeriodMs() (packet-structure floor, raised
 *    by S99Device from the measured whole-frame cost); wired non-OC and wireless
 *    keep the legacy cadence and sink default above.
 */
import { parseRgb, rgbToHex, type Rgb } from '../../../kit/shared/color'
import { AudioCapture } from '../../../kit/node/audio-capture'
import type { FrameProducer } from '../../../kit/node/stream-sink'
import { applyMusicTuning, MusicTuningState, roundEven } from '../../../kit/node/music-tuning'
import { findMusicPattern, type MusicPattern } from '../../../kit/node/music-patterns'
import { MusicVisualRenderer, type LedKey } from '../../../kit/node/music-visual'
import { S99_WIRED_OC_TICK_MS } from './s99-protocol'

export interface MusicConfig {
  patternId: string
  brightness: number
  speed: number
  smooth: number
  gain: number
  sensitivity: number
  chromatic: boolean
  ocMode: boolean
  schemeId: number
  customScheme: { hue0: number; hue1: number; sat: number }
  color: string
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** S99 model `keys[]` -> MusicVisualRenderer LedKey list (center coordinates, as LedLayout.AddKeys). */
export function buildMusicKeys(
  keys: Array<{ code?: string; label: string; x: number; y: number; w: number; h: number; ledIndex?: number }>,
): LedKey[] {
  const result: LedKey[] = []
  for (const key of keys) {
    if (typeof key.ledIndex !== 'number') continue
    result.push({
      index: key.ledIndex,
      label: key.label,
      x: key.x + key.w / 2,
      y: key.y + key.h / 2,
    })
  }
  return result
}

export class S99MusicEngine implements FrameProducer {
  readonly id = 'music'

  private runningFlag = false
  private deviceId = ''
  private config: MusicConfig = {
    patternId: 'm01',
    brightness: 100,
    speed: 1.2,
    smooth: 0.1,
    gain: 1,
    sensitivity: 1,
    chromatic: true,
    ocMode: false,
    schemeId: 0,
    customScheme: { hue0: 0, hue1: 1, sat: 1 },
    color: '#E5E5E5',
  }
  private pattern: MusicPattern | null = null
  private patternId = 'm01'
  private readonly tuning = new MusicTuningState()
  private renderer: MusicVisualRenderer | null = null
  private renderedPatternId = ''
  private frame = new Map<number, Rgb>()
  private frameVersion = 0
  private framesRendered = 0
  private silent = false
  private lastError: string | null = null
  private lastRenderMs = 0
  private lastTickMs = 0
  private startedAt = 0
  private loopPromise: Promise<void> | null = null
  private wake: (() => void) | null = null
  private readonly audio = new AudioCapture()
  private readonly keys: LedKey[]

  constructor(
    keys: LedKey[],
    private readonly publish: (deviceId: string, frame: Map<number, Rgb>) => void,
    private readonly isWired: (deviceId: string) => boolean,
  ) {
    this.keys = keys
  }

  get running(): boolean {
    return this.runningFlag
  }

  private wakeLoop(): void {
    const wake = this.wake
    this.wake = null
    wake?.()
  }

  startOrUpdate(deviceId: string, config: MusicConfig): { ok: boolean; message: string } {
    const pattern = findMusicPattern(config.patternId)
    if (!pattern) return { ok: false, message: `不支持的音乐律动模式：${config.patternId}` }
    if (this.keys.length === 0) return { ok: false, message: '未找到键盘灯位布局，无法渲染音乐律动' }
    let started = false
    if (!this.runningFlag) {
      this.deviceId = deviceId
      this.config = { ...config, customScheme: { ...config.customScheme } }
      this.pattern = pattern
      this.patternId = pattern.id
      this.frame = new Map()
      this.frameVersion = 0
      this.framesRendered = 0
      this.silent = false
      this.lastError = null
      this.lastRenderMs = 0
      this.lastTickMs = 0
      this.startedAt = Date.now()
      this.renderer = null
      this.renderedPatternId = ''
      this.runningFlag = true
      this.loopPromise = this.loop()
      started = true
      try {
        this.audio.start()
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] music audio start: ${this.lastError}`)
      }
    } else {
      if (deviceId.toLowerCase() !== this.deviceId.toLowerCase()) this.deviceId = deviceId
      this.config = { ...config, customScheme: { ...config.customScheme } }
      this.pattern = pattern
      this.patternId = pattern.id
    }
    return { ok: true, message: started ? '音乐律动已开始' : '已更新音乐律动参数' }
  }

  async stop(): Promise<void> {
    if (!this.runningFlag && this.loopPromise === null) return
    this.runningFlag = false
    this.wakeLoop()
    try {
      this.audio.stop()
    } catch (error) {
      console.warn(`[s99-node] music audio stop: ${error instanceof Error ? error.message : String(error)}`)
    }
    const promise = this.loopPromise
    this.loopPromise = null
    if (promise) await Promise.race([promise, sleep(800)])
    this.frame = new Map()
    this.frameVersion++
    this.silent = false
    this.renderer = null
    this.renderedPatternId = ''
  }

  /** legacy MusicEngine.BuildLevels: clamp(round(raw * gain), 0, 100); gain clamped to 0.2..2.5. */
  private buildLevels(gain: number): number[] {
    const raw = this.audio.levels
    const levels = new Array<number>(raw.length)
    const g = Math.max(0.2, Math.min(2.5, gain))
    for (let i = 0; i < raw.length; i++) levels[i] = Math.max(0, Math.min(100, roundEven(raw[i] * g)))
    return levels
  }

  private async loop(): Promise<void> {
    while (true) {
      if (!this.runningFlag) break
      const cfg = this.config
      const pattern = this.pattern
      const deviceId = this.deviceId
      if (!pattern) break
      const tickStart = Date.now()
      const wired = this.isWired(deviceId)
      try {
        if (this.renderer === null || this.renderedPatternId !== pattern.id) {
          this.renderer = new MusicVisualRenderer(this.keys, this.tuning)
          this.renderedPatternId = pattern.id
          this.startedAt = tickStart
        }
        applyMusicTuning(this.tuning, cfg, wired)
        this.audio.tick()
        const levels = this.buildLevels(cfg.gain)
        const color = parseRgb(cfg.color, { r: 229, g: 229, b: 229 }) ?? { r: 229, g: 229, b: 229 }
        const seconds = (tickStart - this.startedAt) / 1000
        const frame = this.renderer.render(
          pattern.visual,
          levels,
          seconds,
          color,
          cfg.chromatic,
          pattern.solidColors,
          pattern.colorSteps,
        )
        const silent = this.renderer.silent || frame.size === 0
        this.frame = frame
        this.frameVersion++
        this.framesRendered++
        this.silent = silent
        this.lastRenderMs = Date.now() - tickStart
        this.lastError = null
        this.publish(deviceId, new Map(frame))
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] music loop: ${this.lastError}`)
      }

      const period = this.nextPeriodMs(pattern, cfg, wired)
      this.lastTickMs = period
      if (!this.runningFlag) break
      const elapsed = Date.now() - tickStart
      const remaining = period - elapsed
      await new Promise<void>((resolve) => {
        let done = false
        const finish = (): void => {
          if (done) return
          done = true
          clearTimeout(timer)
          this.wake = null
          resolve()
        }
        const timer = setTimeout(finish, Math.max(0, remaining))
        this.wake = finish
      })
    }
  }

  /** Wired OC override marker for the host; undefined keeps the sink default (62 ms). */
  wiredPeriodMs(deviceId: string): number | undefined {
    return this.isWired(deviceId) && this.config.ocMode ? S99_WIRED_OC_TICK_MS : undefined
  }

  /**
   * legacy S99 MusicEngine cadence (same for wired and wireless):
   * ec = max(0.25, cfg.speed); raw = baseMs / ec; clamp(round(raw), 33, 250).
   * baseMs = pattern.frameIntervalMs, else pattern.motion.frameMs, else default 80.
   * Only wired + ocMode bypasses it with the fixed 33 ms OC render tick.
   */
  private nextPeriodMs(pattern: MusicPattern, cfg: MusicConfig, wired = this.isWired(this.deviceId)): number {
    if (wired && cfg.ocMode) return S99_WIRED_OC_TICK_MS
    const baseMs =
      pattern.frameIntervalMs > 0
        ? pattern.frameIntervalMs
        : pattern.motion.frameMs > 0
          ? pattern.motion.frameMs
          : this.tuning.defaultFrameMs
    const speed = Math.max(0.25, cfg.speed)
    return Math.max(33, Math.min(250, roundEven(baseMs / speed)))
  }

  buildStatus(): Record<string, unknown> {
    const frame: Record<number, string> = {}
    for (const [led, color] of this.frame) frame[led] = rgbToHex(color)
    let maxLevel = 0
    for (let i = 0; i < 23; i++) {
      if (this.audio.levels[i] > maxLevel) maxLevel = this.audio.levels[i]
    }
    return {
      engine: 'backend',
      running: this.runningFlag,
      deviceId: this.deviceId,
      patternId: this.patternId,
      framesRendered: this.framesRendered,
      frameVersion: this.frameVersion,
      frame,
      silent: this.silent,
      audioActive: this.runningFlag && this.audio.isRunning,
      audioLevel: maxLevel,
      audioPeak: Math.round(this.audio.lastPeak * 10000) / 10000,
      audioBass: Math.round(this.audio.bass * 100),
      audioMid: Math.round(this.audio.mid * 100),
      audioError: this.runningFlag ? this.audio.lastError : null,
      lastError: this.lastError,
      renderMs: this.lastRenderMs,
      tickMs: this.lastTickMs,
    }
  }
}
