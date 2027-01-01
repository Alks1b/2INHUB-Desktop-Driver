/**
 * Shared music visual engine for the keyboard Node hosts (K98Pro uses its own
 * copy in keyboard-k98pro/main/node; G5 family uses this one).
 *
 * Ported from keyboard-k98pro/main/node/k98-music-engine.ts. The old KS99 .NET plugin
 * forwarded audio levels to hardware (legacy MusicEngine), which the KS99 firmware
 * does not render for custom effects; K98Pro's Node renderer is the working
 * design, so the G5 host renders locally and streams 0x06 0x08 / 0x13 0x08.
 *
 * Pacing: wired OC = 50 ms fixed; wired normal = pattern cadence divided by
 * speed clamped 44..200 ms (single 520-byte feature send is ~40..47 ms);
 * wireless = pattern cadence / speed, 33..250 ms. The StreamSink pump owns the
 * actual frame slot and coalesces; this engine never touches HID directly.
 */
import { parseRgb, rgbToHex, type Rgb } from '../shared/color'
import { AudioCapture } from './audio-capture'
import type { FrameProducer } from './stream-sink'
import { applyMusicTuning, MusicTuningState, roundEven } from './music-tuning'
import { findMusicPattern, type MusicPattern } from './music-patterns'
import { MusicVisualRenderer, type LedKey } from './music-visual'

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

export const MUSIC_OC_PERIOD_MS = 50

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** model `keys[]` -> MusicVisualRenderer LedKey list (center coordinates). */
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

export class MusicEngine implements FrameProducer {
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
  private readonly keys: LedKey[] | ((deviceId: string) => LedKey[])
  private readonly pageCost: (deviceId: string) => number
  private readonly log: (message: string) => void
  private renderedKeysDeviceId = ''

  constructor(
    keys: LedKey[] | ((deviceId: string) => LedKey[]),
    private readonly publish: (deviceId: string, frame: Map<number, Rgb>) => void,
    private readonly isWired: (deviceId: string) => boolean,
    pageCost?: (deviceId: string) => number,
    log?: (message: string) => void,
  ) {
    this.keys = keys
    this.pageCost = pageCost ?? (() => 1)
    this.log = log ?? (() => {})
  }

  private keysFor(deviceId: string): LedKey[] {
    return typeof this.keys === 'function' ? this.keys(deviceId) : this.keys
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
    if (this.keysFor(deviceId).length === 0) return { ok: false, message: '未找到键盘灯位布局，无法渲染音乐律动' }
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
      this.renderedKeysDeviceId = ''
      this.runningFlag = true
      this.loopPromise = this.loop()
      started = true
      try {
        this.audio.start()
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error)
        this.log(`music audio start: ${this.lastError}`)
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
      this.log(`music audio stop: ${error instanceof Error ? error.message : String(error)}`)
    }
    const promise = this.loopPromise
    this.loopPromise = null
    if (promise) await Promise.race([promise, sleep(800)])
    this.frame = new Map()
    this.frameVersion++
    this.silent = false
    this.renderer = null
    this.renderedPatternId = ''
    this.renderedKeysDeviceId = ''
  }

  wiredPeriodMs(deviceId: string): number | null {
    if (!this.isWired(deviceId) || !this.pattern) return null
    applyMusicTuning(this.tuning, this.config, true)
    return this.nextPeriodMs(this.pattern, this.config, true, deviceId)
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
        if (this.renderer === null || this.renderedPatternId !== pattern.id || this.renderedKeysDeviceId !== deviceId) {
          this.renderer = new MusicVisualRenderer(this.keysFor(deviceId), this.tuning)
          this.renderedPatternId = pattern.id
          this.renderedKeysDeviceId = deviceId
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
        this.log(`music loop: ${this.lastError}`)
      }

      const period = this.nextPeriodMs(pattern, cfg, wired, deviceId)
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

  private nextPeriodMs(
    pattern: MusicPattern,
    cfg: MusicConfig,
    wired: boolean,
    deviceId: string,
  ): number {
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
