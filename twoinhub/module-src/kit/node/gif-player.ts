import { rgbToHex, tryParseRgb, type Rgb } from '../shared/color'
import type { FrameProducer } from './stream-sink'

export interface GifConfig {
  gifId: string
  ledCount?: number
  leds: number[]
  frames?: Array<Array<string | null>>
  delays: number[]
  brightness: number
  speed: number
  loop: boolean
  nativeTiming: boolean
  frameMs: number
  startFrame: number
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export class GifPlayer implements FrameProducer {
  readonly id = 'gif'

  private runningFlag = false
  private deviceId = ''
  private gifId = ''
  private leds: number[] = []
  private frames: Array<Array<Rgb | null>> = []
  private delays: number[] = []
  private brightness = 100
  private speed = 1
  private loop = true
  private nativeTiming = true
  private frameMs = 80
  private frameIndex = 0
  private seekApplied = false
  private wake: (() => void) | null = null
  private loopPromise: Promise<void> | null = null
  private frame = new Map<number, Rgb>()
  private frameVersion = 0
  private framesRendered = 0
  private lastError: string | null = null
  private lastTickMs = 0

  constructor(
    private readonly publish: (deviceId: string, frame: Map<number, Rgb>) => void,
  ) {}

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
    config: GifConfig,
    replaceFrames: boolean,
  ): { ok: boolean; message: string } {
    if (replaceFrames) {
      if (!config.frames || config.frames.length === 0 || config.leds.length === 0) {
        return { ok: false, message: '没有可播放的 GIF 帧' }
      }
    }

    let started = false
    if (!this.runningFlag) {
      if (!replaceFrames || !config.frames || config.frames.length === 0 || config.leds.length === 0) {
        return { ok: false, message: 'GIF 播放引擎尚未启动' }
      }
      this.deviceId = deviceId
      this.gifId = config.gifId
      this.leds = config.leds
      this.frames = config.frames.map((frame) =>
        frame.map((cell) => tryParseRgb(cell)),
      )
      this.delays = config.delays
      this.brightness = config.brightness
      this.speed = config.speed
      this.loop = config.loop
      this.nativeTiming = config.nativeTiming
      this.frameMs = config.frameMs
      this.frameIndex = Math.max(0, Math.min(this.frames.length - 1, config.startFrame))
      this.seekApplied = false
      this.frame = new Map()
      this.frameVersion++
      this.framesRendered = 0
      this.lastError = null
      this.lastTickMs = 0
      this.runningFlag = true
      this.loopPromise = this.runLoop()
      started = true
    } else if (replaceFrames) {
      this.deviceId = deviceId
      this.gifId = config.gifId
      this.leds = config.leds
      this.frames = (config.frames ?? []).map((frame) =>
        frame.map((cell) => tryParseRgb(cell)),
      )
      this.delays = config.delays
      this.brightness = config.brightness
      this.speed = config.speed
      this.loop = config.loop
      this.nativeTiming = config.nativeTiming
      this.frameMs = config.frameMs
      this.frameIndex = Math.max(0, Math.min(this.frames.length - 1, config.startFrame))
      this.seekApplied = true
      this.wakeLoop()
    } else {
      this.brightness = config.brightness
      this.speed = config.speed
      this.loop = config.loop
      this.nativeTiming = config.nativeTiming
      this.frameMs = config.frameMs
    }
    return { ok: true, message: started ? 'GIF 灯效已开始' : '已更新 GIF 灯效参数' }
  }

  update(
    _deviceId: string,
    config: GifConfig,
    seekFrame?: number,
  ): { ok: boolean; message: string } {
    if (!this.runningFlag) return { ok: true, message: 'GIF 灯效未在运行' }
    this.brightness = config.brightness
    this.speed = config.speed
    this.loop = config.loop
    this.nativeTiming = config.nativeTiming
    this.frameMs = config.frameMs
    if (typeof seekFrame === 'number' && this.frames.length > 0) {
      this.frameIndex = Math.max(0, Math.min(this.frames.length - 1, seekFrame))
      this.seekApplied = true
      this.wakeLoop()
    }
    return { ok: true, message: '已更新 GIF 灯效参数' }
  }

  async stop(): Promise<void> {
    if (!this.runningFlag && this.loopPromise === null) return
    this.runningFlag = false
    this.wakeLoop()
    const promise = this.loopPromise
    this.loopPromise = null
    if (promise) {
      await Promise.race([promise, sleep(800)])
    }
    this.frame = new Map()
    this.frameVersion++
    this.frames = []
    this.leds = []
    this.delays = []
    this.seekApplied = false
  }

  private async runLoop(): Promise<void> {
    while (true) {
      if (!this.runningFlag) break
      const frames = this.frames
      const leds = this.leds
      if (frames.length === 0 || leds.length === 0) break
      const frameIndex = Math.max(0, Math.min(frames.length - 1, this.frameIndex))
      const started = Date.now()
      try {
        const current = frames[frameIndex] ?? []
        const output = buildFrame(current, leds, this.brightness)
        this.frame = new Map(output)
        this.frameVersion++
        this.framesRendered++
        this.lastError = null
        this.publish(this.deviceId, output)
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error)
        console.warn(`[gif-player] gif loop: ${this.lastError}`)
      }
      const elapsed = Date.now() - started
      const delay = frameDelay(frameIndex, this.delays, this.nativeTiming, this.speed, this.frameMs)
      this.lastTickMs = delay
      if (!this.runningFlag) break

      const wait = frames.length > 1 ? delay : 1000
      await new Promise<void>((resolve) => {
        let done = false
        const finish = () => {
          if (done) return
          done = true
          clearTimeout(timer)
          this.wake = null
          resolve()
        }
        const timer = setTimeout(finish, wait)
        this.wake = finish
      })
      // Avoid a busy loop if the machine slept and timers fired early/late.
      void elapsed
      if (!this.runningFlag) break
      if (this.seekApplied) {
        this.seekApplied = false
        continue
      }
      if (frames.length > 1) {
        if (this.frameIndex + 1 >= frames.length) {
          if (this.loop) {
            this.frameIndex = 0
          } else {
            this.frameIndex = Math.max(0, frames.length - 1)
            await sleep(180)
            if (this.runningFlag) this.runningFlag = false
            break
          }
        } else {
          this.frameIndex++
        }
      }
    }
  }

  buildStatus(): Record<string, unknown> {
    const frame: Record<number, string> = {}
    for (const [led, color] of this.frame) frame[led] = rgbToHex(color)
    return {
      engine: 'backend',
      running: this.runningFlag,
      deviceId: this.deviceId,
      gifId: this.gifId,
      frameIndex: this.frameIndex,
      frameCount: this.frames.length,
      framesRendered: this.framesRendered,
      frameVersion: this.frameVersion,
      frame,
      lastError: this.lastError,
      tickMs: this.lastTickMs,
    }
  }
}

function frameDelay(
  frameIndex: number,
  delays: number[],
  nativeTiming: boolean,
  speed: number,
  frameMs: number,
): number {
  const nativeDelay = frameIndex >= 0 && frameIndex < delays.length ? delays[frameIndex] : 0
  const raw =
    nativeTiming && nativeDelay > 0
      ? nativeDelay / Math.max(0.25, speed)
      : frameMs > 0
        ? frameMs
        : 80
  return Math.max(20, Math.min(500, Math.round(raw)))
}

function buildFrame(frame: Array<Rgb | null>, leds: number[], brightness: number): Map<number, Rgb> {
  const output = new Map<number, Rgb>()
  const scale = brightness < 100
  const k = Math.max(0, Math.min(1, brightness / 100))
  const length = Math.min(frame.length, leds.length)
  for (let i = 0; i < length; i++) {
    const color = frame[i]
    if (!color) continue
    if (scale) {
      const r = Math.max(0, Math.min(255, Math.round(color.r * k)))
      const g = Math.max(0, Math.min(255, Math.round(color.g * k)))
      const b = Math.max(0, Math.min(255, Math.round(color.b * k)))
      if (r === 0 && g === 0 && b === 0) continue
      output.set(leds[i], { r, g, b })
    } else {
      output.set(leds[i], color)
    }
  }
  return output
}