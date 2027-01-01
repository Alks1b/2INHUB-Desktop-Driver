import { parseRgb, rgbToHex, type Rgb } from '../../../kit/shared/color'
import { AudioCapture } from '../../../kit/node/audio-capture'
import type { FrameProducer } from '../../../kit/node/stream-sink'
import { applyMusicTuning, MusicTuningState, roundEven } from '../../../kit/node/music-tuning'
import { findMusicPattern, type MusicPattern } from '../../../kit/node/music-patterns'
import { MusicVisualRenderer, type LedKey } from '../../../kit/node/music-visual'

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

/** Fixed wired OC cadence: a single 09 08 SET_FEATURE takes ~47 ms; ~50 ms gives ≈20 fps. */
export const MUSIC_OC_PERIOD_MS = 50

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * k98pro.json `keys[]` -> MusicVisualRenderer LedKey list (center coordinates,
 * same derivation as legacy LedLayout.AddKeys / KeyboardViewModel.BuildLedKeys).
 */
export function buildMusicKeys(
  keys: Array<{
    label: string
    x: number
    y: number
    w: number
    h: number
    ledIndex?: number
  }>,
): LedKey[] {
  const result: LedKey[] = []
  for (const k of keys) {
    if (typeof k.ledIndex !== 'number') continue
    result.push({
      index: k.ledIndex,
      label: k.label,
      x: k.x + k.w / 2,
      y: k.y + k.h / 2,
    })
  }
  return result
}

export class K98MusicEngine implements FrameProducer {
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
  /** Pages of the last frame actually sent (wired = 1); read via a device probe. */
  private readonly pageCost: (deviceId: string) => number

  constructor(
    keys: LedKey[],
    private readonly publish: (deviceId: string, frame: Map<number, Rgb>) => void,
    private readonly isWired: (deviceId: string) => boolean,
    pageCost?: (deviceId: string) => number,
  ) {
    this.keys = keys
    this.pageCost = pageCost ?? (() => 1)
  }

  get running(): boolean {
    return this.runningFlag
  }

  private wakeLoop(): void {
    const wake = this.wake
    this.wake = null
    wake?.()
  }

  startOrUpdate(
    deviceId: string,
    config: MusicConfig,
  ): { ok: boolean; message: string } {
    const pattern = findMusicPattern(config.patternId)
    if (!pattern) {
      return { ok: false, message: `不支持的音乐律动模式：${config.patternId}` }
    }
    if (this.keys.length === 0) {
      return { ok: false, message: '未找到键盘灯位布局，无法渲染音乐律动' }
    }
    let started = false
    if (!this.runningFlag) {
      this.deviceId = deviceId
      this.config = { ...config }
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
        console.warn(`[k98pro-node] music audio start: ${this.lastError}`)
      }
    } else {
      this.deviceId = deviceId
      this.config = { ...config }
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
      console.warn(
        `[k98pro-node] music audio stop: ${error instanceof Error ? error.message : String(error)}`,
      )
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

  /**
   * Target start-to-start period for the StreamSink pump on wired devices
   * (OC = fixed 50 ms; normal wired = legacy PumpLoop interval / speed).
   */
  wiredPeriodMs(deviceId: string): number | null {
    if (!this.isWired(deviceId) || !this.pattern) return null
    applyMusicTuning(this.tuning, this.config, true)
    return this.nextPeriodMs(this.pattern, this.config, true, deviceId, Date.now())
  }

  /** Matches legacy MusicEngine.BuildLevels: clamp(round(raw * gain), 0, 100). */
  private buildLevels(gain: number): number[] {
    const raw = this.audio.levels
    const levels = new Array<number>(raw.length)
    const g = Math.max(0.2, Math.min(2.5, gain))
    for (let i = 0; i < raw.length; i++) {
      levels[i] = Math.max(0, Math.min(100, roundEven(raw[i] * g)))
    }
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
        console.warn(`[k98pro-node] music loop: ${this.lastError}`)
      }

      const period = this.nextPeriodMs(pattern, cfg, wired, deviceId, tickStart)
      this.lastTickMs = period
      if (!this.runningFlag) break
      const elapsed = Date.now() - tickStart
      const remaining = period - elapsed
      await new Promise<void>((resolve) => {
        let done = false
        const finish = () => {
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

  /**
   * Cadence rules (legacy KeyboardViewModel.PumpLoop + MusicTuning):
   *  - Wired OC: fixed 50 ms cycle (single 09 08 write is ~47 ms; avoids error 121).
   *  - Wired normal: pattern interval, or max(FrameMsForPageCost(pages), FrameMsFor(lit)),
   *    divided by speed, clamped to 44..200 ms; the period is measured from frame start.
   *  - Wireless: legacy MusicEngine rule — pattern interval / speed, clamped 33..250 ms.
   */
  private nextPeriodMs(
    pattern: MusicPattern,
    cfg: MusicConfig,
    wired: boolean,
    deviceId: string,
    tickStart: number,
  ): number {
    void tickStart
    if (wired) {
      if (this.tuning.ocMode && this.tuning.useWiredPacing) return MUSIC_OC_PERIOD_MS
      const baseMs =
        pattern.frameIntervalMs > 0
          ? pattern.frameIntervalMs
          : Math.max(
              this.tuning.frameMsForPageCost(Math.max(1, this.pageCost(deviceId))),
              this.tuning.frameMsFor(this.litCount()),
            )
      const speed = Math.max(0.25, this.tuning.speed)
      // legacy: (int)Math.Clamp(interval / speed, 44, 200) — truncating cast.
      return Math.trunc(Math.max(44, Math.min(200, baseMs / speed)))
    }
    const baseMs =
      pattern.frameIntervalMs > 0
        ? pattern.frameIntervalMs
        : pattern.motion.frameMs > 0
          ? pattern.motion.frameMs
          : this.tuning.defaultFrameMs
    const speed = Math.max(0.25, cfg.speed)
    return Math.max(33, Math.min(250, roundEven(baseMs / speed)))
  }

  private litCount(): number {
    let lit = 0
    for (const color of this.frame.values()) {
      if (color.r + color.g + color.b > 0) lit++
    }
    return lit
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
