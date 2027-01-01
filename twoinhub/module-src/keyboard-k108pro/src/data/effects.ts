import { clamp, frac, hslToHex, mixHex, scaleHex } from '@/lib/color'

import { GIF_BUILTINS, KEYS, LAYOUT_HEIGHT, LAYOUT_WIDTH } from './catalog'

/**
 * Simulated lighting effect renderers (ported from the legacy/demo preview engine).
 * Returns a map of LED index -> #RRGGBB for the current frame.
 */

const FX_KEYS = KEYS.map((key) => ({
  key,
  led: key.led,
  x: key.x,
  y: key.y,
  w: key.w,
  hgt: key.h,
  u: key.u,
  v: key.v,
  h: key.hNorm,
  du: key.du,
  dv: key.dv,
  dist: key.dist,
  angle: key.angle,
}))

function hash(a: number, b: number): number {
  let x = Math.imul((a + 17) | 0, 374761393) ^ Math.imul((b + 31) | 0, 668265263)
  x = Math.imul(x ^ (x >>> 13), 1274126177)
  return ((x ^ (x >>> 16)) >>> 0) % 1000
}

function schemeHue(scheme: { hue0: number; hue1: number; sat: number }, pos: number, t = 0, drift = 0): number {
  const p = frac(pos + t * drift)
  return frac(scheme.hue0 + (scheme.hue1 - scheme.hue0) * p) * 360
}

function tint(hex: string, brightness: number): string | null {
  const k = clamp(brightness, 0, 1.5)
  if (k <= 0.015) return null
  return scaleHex(hex, Math.min(1.35, k))
}

export function effectSpeedScale(speedPercent: number): number {
  return 0.3 + (clamp(speedPercent, 0, 100) / 100) * 1.9
}

export interface BasicFrameOptions {
  color: string
  rainbow: boolean
  /** 0..1 */
  brightness: number
  /** Key-press pulses for trigger effects (一触即发 / 涟漪扩散 / 如影随形). Age is in speed-scaled seconds. */
  presses?: PressPulse[]
}

export interface PressPulse {
  led: number
  /** Physical key center in layout units (u = 0..LAYOUT_WIDTH, v = 0..LAYOUT_HEIGHT scaled). */
  x: number
  y: number
  /** Seconds since press, already multiplied by effectSpeedScale. */
  age: number
}

/** Saturated discrete palette used by the device firmware's "multicolor" mode. */
const RANDOM_PALETTE = [
  '#ff2a1f',
  '#ff8a00',
  '#ffe100',
  '#35e04a',
  '#00e5ff',
  '#2b6bff',
  '#c026ff',
]

function randomKeyColor(led: number, salt = 7): string {
  return RANDOM_PALETTE[hash(led, salt) % RANDOM_PALETTE.length]
}

const ROW_Y = [0, 1.28, 2.28, 3.28, 4.28, 5.28]

function rowOf(y: number): number {
  let best = 0
  let bestDist = Number.POSITIVE_INFINITY
  for (let i = 0; i < ROW_Y.length; i++) {
    const d = Math.abs(y - ROW_Y[i])
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}

/** 凌豹K108Pro 设备 mode id -> 预览渲染器语义 id（尽量保持与 K98Pro 预览观感一致）。 */
const K108_BASIC_RENDER: Record<string, string> = {
  '1': '1', // 静态恒亮
  '2': '12', // 单点亮：按下点亮该键后熄灭
  '3': '3', // 单熄灭：整盘常亮，按下该键短暂熄灭
  '4': '8', // 繁星点点
  '5': '5', // 漫天飞舞
  '6': '17', // 百花争艳（固定）
  '7': '2', // 动态呼吸
  '8': '3', // 光谱循环（固定）
  '9': '10', // 彩泉涌动
  '10': '10', // 多彩纵横
  '11': '11', // 随波逐流
  '12': '13', // 峰回路转
  '13': '4', // 一触即发
  '14': '7', // 一石二鸟
  '15': '7', // 涟漪扩散
  '16': '10', // 川流不息
  '17': '10', // 重峦叠嶂
  '18': '5', // 斜风细雨
  '19': '11', // 来回穿梭
}

export function renderBasicColors(
  effectId: string,
  t: number,
  opts: BasicFrameOptions,
): Record<number, string> {

  effectId = K108_BASIC_RENDER[effectId] ?? effectId
  const base = opts.color || '#E5E5E5'
  const rainbow = !!opts.rainbow
  const presses = opts.presses ?? []
  const out: Record<number, string> = {}
  const ts = t

  const apply = (key: (typeof FX_KEYS)[number], color: string, mult = 1) => {
    const c = tint(color, mult * opts.brightness)
    if (c) out[key.led] = c
  }
  const keyColor = (key: (typeof FX_KEYS)[number]) =>
    rainbow ? randomKeyColor(key.led) : base

  for (const k of FX_KEYS) {
    switch (effectId) {
      case '1': // 常亮：单色恒定 / 多彩为固定无序随机色块
        apply(k, keyColor(k), 1)
        break

      case '2': { // 呼吸：颜色不变，整盘亮度约 3.9s 一个周期（速度 100%）
        const p = 0.34 + 0.66 * (0.5 + 0.5 * Math.sin(ts * 0.727 - Math.PI / 2))
        apply(k, keyColor(k), p)
        break
      }

      case '3': { // 单熄灭：整盘常亮，按下的按键短暂熄灭
        let dark = false
        for (const press of presses) {
          if (press.led === k.led && press.age < 0.6) {
            dark = true
            break
          }
        }
        if (!dark) apply(k, keyColor(k), 1)
        break
      }

      case '4': { // 一触即发：未触发纯黑；按下后只在按键所在行从该键向左右依次点亮
        for (const press of presses) {
          if (press.age > 1.35) continue
          if (Math.abs(k.y + k.hgt / 2 - press.y) > 0.3) continue
          const dist = Math.abs(k.x - press.x)
          const front = press.age * 13
          if (dist > front) continue
          const fade = 1 - 0.35 * (press.age / 1.35)
          const white = front - dist < 1.1 ? 0.45 : 0
          const col = white ? mixHex(keyColor(k), '#ffffff', white) : keyColor(k)
          apply(k, col, fade)
        }
        break
      }

      case '5': { // 雨中漫步（保持原实现）
        const col = Math.floor(k.u * 18)
        const phase = frac(ts * 0.34 + (hash(col, 7) % 100) / 100)
        const drop = 0.12 + phase * 0.78
        const d = Math.abs(k.v - drop)
        const lane = Math.abs(k.u - (col + 0.5) / 18) < 0.032
        if (lane && d < 0.085) apply(k, keyColor(k), (1 - d / 0.085) * 0.95)
        else if (hash(k.key.index, Math.floor(ts * 1.4)) % 100 < 4) {
          apply(k, keyColor(k), 0.55)
        }
        break
      }

      case '7': { // 涟漪扩散：未触发纯黑；按下后从该键向外扩散到整盘
        apply(k, keyColor(k), 0)
        for (const press of presses) {
          if (press.age > 2.2) continue
          const dx = k.x - press.x
          const dy = k.y - press.y
          const dist = Math.sqrt(dx * dx + dy * dy)
          const front = press.age * 14
          if (dist > front) continue
          const fade = 1 - 0.3 * (press.age / 2.2)
          const white = front - dist < 1.2 ? 0.5 : 0
          const col = white ? mixHex(keyColor(k), '#ffffff', white) : keyColor(k)
          apply(k, col, fade)
        }
        break
      }

      case '8': { // 繁星点点：暗底上随机位置冒随机颜色的星点并闪烁
        const slot = Math.floor(ts * 1.7)
        const h = hash(k.led, slot)
        if (h % 100 < 9) {
          const flick = 0.55 + 0.45 * Math.sin(ts * 9 + h * 0.1)
          const col = rainbow ? RANDOM_PALETTE[(h >> 3) % RANDOM_PALETTE.length] : base
          apply(k, col, Math.max(0.2, flick))
        }
        break
      }

      case '10': { // 川流不息：逐行流动的色块条带（整行移动的亮带）
        const row = rowOf(k.y)
        const head = (ts * 0.95) % ROW_Y.length
        let d = Math.abs(row - head)
        if (d > ROW_Y.length / 2) d = ROW_Y.length - d
        if (d < 0.72) {
          const col = rainbow
            ? RANDOM_PALETTE[hash(k.key.index, row + Math.floor(ts * 0.95)) % RANDOM_PALETTE.length]
            : base
          apply(k, col, 1 - d * 0.25)
        }
        break
      }

      case '11': { // 随波逐流：斜向大色带整体移动 / 单色为暗底上的明暗波
        if (rainbow) {
          const hue = frac(k.u * 0.62 - ts * 0.24 + k.v * 0.05) * 360
          apply(k, hslToHex(hue, 0.95, 0.53), 1)
        } else {
          const wave = 0.5 + 0.5 * Math.sin((k.u * 0.5 + k.v * 0.35) * 7 - ts * 2.6)
          apply(k, base, 0.25 + 0.75 * Math.pow(wave, 1.2))
        }
        break
      }

      case '12': { // 如影随形：按下只点亮被按下的键一小会，彩色为随机颜色
        for (const press of presses) {
          if (press.led !== k.led) continue
          if (press.age > 0.75) continue
          const fade = 1 - press.age / 0.75
          apply(k, rainbow ? randomKeyColor(k.led, 31) : base, fade)
        }
        break
      }

      case '13': { // 正弦光波：亮色正弦波带扫过整盘，波带外保持熄灭
        const cy = 0.5 + 0.38 * Math.sin(k.u * Math.PI * 2.6 - ts * 2.2)
        const d = Math.abs(k.v - cy)
        if (d < 0.13) {
          const slot = Math.floor(ts * 1.1 + k.u * 0.4)
          const col = rainbow
            ? RANDOM_PALETTE[hash(k.led, slot) % RANDOM_PALETTE.length]
            : base
          apply(k, col, 1 - (d / 0.13) * 0.35)
        }
        break
      }

      default:
        apply(k, keyColor(k), 1)
    }
  }
  return out
}

export interface FixedFrameOptions {
  /** 0..1 */
  brightness: number
}

/** 凌豹K108Pro 固定彩色灯效 id -> K98Pro 预览渲染器。 */
const K108_FIXED_RENDER: Record<string, string> = {
  '6': '17', // 百花争艳 -> 中心放射
  '8': '3', // 光谱循环 -> 整盘色相循环
}

export function renderFixedColors(
  effectId: string,
  t: number,
  opts: FixedFrameOptions,
): Record<number, string> {

  effectId = K108_FIXED_RENDER[effectId] ?? effectId
  const out: Record<number, string> = {}
  const ts = t
  const apply = (k: (typeof FX_KEYS)[number], color: string, mult = 1) => {
    const c = tint(color, mult * opts.brightness)
    if (c) out[k.led] = c
  }

  for (const k of FX_KEYS) {
    switch (effectId) {
      case '3': { // 梦幻彩虹：整盘同一色相，约 8s 完成一圈色相循环
        const hue = frac(ts * 0.0568) * 360
        apply(k, hslToHex(hue, 1, 0.5), 1)
        break
      }
      case '15': { // 旋转风车：6 扇区绕中心旋转（保持与旧版一致）
        const a = k.angle + ts * 0.11
        const sector = Math.floor(frac(a) * 6) % 6
        const hue = sector * 60 + 10
        apply(k, hslToHex(hue, 0.95, 0.58), 0.85 + 0.15 * k.h)
        break
      }
      case '16': { // 七彩瀑布：整行单色色带自上而下滚动
        const row = rowOf(k.y)
        const band = Math.floor((row - ts * 0.75) * 1.6)
        apply(k, RANDOM_PALETTE[((band % RANDOM_PALETTE.length) + RANDOM_PALETTE.length) % RANDOM_PALETTE.length], 1)
        break
      }
      case '17': { // 花开富贵：以中心为圆心的同心色环 + 色相循环
        const ring = Math.floor(k.dist * 4 - ts * 1.1)
        apply(k, RANDOM_PALETTE[((ring % RANDOM_PALETTE.length) + RANDOM_PALETTE.length) % RANDOM_PALETTE.length], 1 - k.dist * 0.12)
        break
      }
      default:
        apply(k, '#FFFFFF', 0.8)
    }
  }
  return out
}

/* ------------------------------------------------------------- music */

export interface MusicScheme {
  hue0: number
  hue1: number
  sat: number
}

export interface MusicFrameOptions {
  color: string
  chromatic: boolean
  scheme: MusicScheme
  gain: number
  sensitivity: number
  /** overall brightness multiplier 0..1 (UI brightness 0..100% / 100) */
  brightness: number
}

export interface MusicSpectrum {
  levels: number[]
  beat: number
  bass: number
  treble: number
  overall: number
}

function synthSpectrum(t: number): MusicSpectrum {
  const beatPos = frac(t * 1.92)
  const beat = Math.pow(1 - beatPos, 4.2)
  const levels: number[] = new Array(23)
  for (let i = 0; i < 23; i++) {
    const wob = 0.5 + 0.5 * Math.sin(t * (0.9 + i * 0.11) + i * 0.73)
    const wob2 = 0.5 + 0.5 * Math.sin(t * 0.47 + i * 1.31 + 1.4)
    const base = (off: number) =>
      0.18 + 0.55 * wob * (0.55 + 0.45 * wob2) + 0.26 * beat * Math.exp(-i * off)
    const v = i < 6 ? base(0.1) : base(0.22) * (0.82 + 0.18 * Math.sin(t * 1.7 + i))
    levels[i] = clamp(v * 100, 0, 100)
  }
  const bass = (levels[0] + levels[1] + levels[2] + levels[3] + levels[4] + levels[5]) / 600
  const treble = (levels[14] + levels[15] + levels[16] + levels[17] + levels[18]) / 500
  const overall = levels.reduce((a, b) => a + b, 0) / (levels.length * 100)
  return { levels, beat, bass, treble, overall }
}

function schemeColorAt(
  scheme: MusicScheme,
  chromatic: boolean,
  baseColor: string,
  pos: number,
  light = 0.58,
  t = 0,
  drift = 0,
): string {
  if (!chromatic) return scaleHex(baseColor, clamp(light / 0.62, 0.15, 1.35))
  const hue = schemeHue(scheme, pos, t, drift)
  return hslToHex(hue, clamp(scheme.sat, 0.35, 1), clamp(light, 0.2, 0.82))
}

/** Simulated audio-reactive lighting preview (13 rhythm patterns). */
export function renderMusicColors(
  patternId: string,
  t: number,
  opts: MusicFrameOptions,
  spectrum?: MusicSpectrum,
): Record<number, string> {
  const ts = t
  const out: Record<number, string> = {}
  const spec = spectrum ?? synthSpectrum(ts)
  const levels = spec.levels
  const scheme = opts.scheme
  const chromatic = opts.chromatic !== false
  const baseColor = opts.color || '#E5E5E5'
  const gain = clamp(opts.gain || 1, 0.2, 2.4)
  const sens = clamp(opts.sensitivity || 1, 0.3, 2.5)
  const levelScale = clamp(0.55 + 0.55 * sens, 0.35, 1.75)
  const brightness = clamp(opts.brightness ?? 1, 0, 2.2)
  const beat = spec.beat
  const beatIndex = Math.floor(ts * 1.92)
  const beatPhase = frac(ts * 1.92)

  const put = (k: (typeof FX_KEYS)[number], color: string, bright: number) => {
    const b = clamp(bright * brightness * gain * (0.5 + 0.5 * levelScale), 0, 1.45)
    if (b <= 0.025) return
    const c = tint(color, Math.min(1.35, b))
    if (c) out[k.led] = c
  }

  const schemeColor = (pos: number, light = 0.6, drift = 0.03) =>
    schemeColorAt(scheme, chromatic, baseColor, pos, light, ts, drift)
  const bandLevel = (u: number) => levels[clamp(Math.floor(u * 22), 0, 22)] / 100
  const lvOverall = clamp(spec.overall * 1.25 + beat * 0.28, 0, 1)

  switch (patternId) {
    case 'm01': { // 声浪拾级
      for (const k of FX_KEYS) {
        const lv = bandLevel(k.u) * levelScale
        if (k.h > lv || lv < 0.08) continue
        const head = k.h > lv - 0.13
        put(k, schemeColor(k.u, 0.62, 0.045), head ? 1.05 : 0.58 + 0.2 * lv)
      }
      break
    }
    case 'm05': { // 一石千浪
      const cycle = frac(ts / 2.1)
      const radius = cycle * 1.22
      const width = 0.11
      for (const k of FX_KEYS) {
        const d = Math.abs(k.dist - radius)
        if (d > width) continue
        const fade = 1 - cycle * 0.45
        put(k, schemeColor(k.angle, 0.64, 0.02), (1 - d / width) * (0.55 + 0.45 * spec.bass) * fade)
      }
      break
    }
    case 'm11': { // 双生声柱
      for (const k of FX_KEYS) {
        const side = Math.abs(k.u - 0.5) * 2
        const band = clamp(Math.floor(side * 11), 0, 10)
        const lv = (levels[band] / 100) * levelScale
        if (k.h > lv * 0.92 || lv < 0.08) continue
        const head = k.h > lv * 0.92 - 0.1
        put(k, schemeColor(band / 11, 0.62, 0.03), head ? 1 : 0.62)
      }
      break
    }
    case 'm12': { // 声压刻度
      const reach = clamp(lvOverall, 0.05, 1)
      for (const k of FX_KEYS) {
        if (k.h > reach) continue
        const edge = Math.abs(k.h - reach) < 0.05
        put(k, edge ? '#FFFFFF' : schemeColor(k.u * 0.35 + k.v * 0.3, 0.58, 0.03), edge ? 1.05 : 0.75)
      }
      break
    }
    case 'x03': { // 声呐扫掠
      const sweep = frac(ts * 0.24)
      for (const k of FX_KEYS) {
        const behind = frac(sweep - k.angle + 1)
        const trail = Math.exp(-behind * 5.2)
        if (trail < 0.1) continue
        const lv = bandLevel(k.angle) * levelScale
        put(k, schemeColor(k.angle, 0.64, 0.03), trail * (0.42 + 0.72 * lv))
      }
      break
    }
    case 'x04': { // 鼓点星火
      if (beatPhase > 0.62) break
      const decay = Math.pow(1 - beatPhase / 0.62, 1.7)
      for (const k of FX_KEYS) {
        const h = hash(k.key.index, beatIndex)
        const threshold = Math.round(12 + 58 * spec.bass + 18 * spec.overall)
        if (h % 100 >= threshold) continue
        put(
          k,
          chromatic ? hslToHex(h % 360, 0.92, 0.64) : baseColor,
          decay * (0.65 + (0.35 * ((h >> 3) % 100)) / 100),
        )
      }
      break
    }
    case 'x06': { // 中心迸发
      const energy = clamp(0.28 + 0.42 * lvOverall + 0.28 * beat, 0.2, 1)
      for (const k of FX_KEYS) {
        if (k.dist > energy) continue
        const edge = k.dist > energy - 0.16
        put(k, schemeColor(k.angle, 0.62, 0.03), edge ? 1.05 : 0.45 + 0.55 * (1 - k.dist / energy))
      }
      break
    }
    case 'x07': { // 左隅声涌
      for (const k of FX_KEYS) {
        const du = k.u
        const dv = 1 - k.v
        const d = Math.sqrt(du * du + dv * dv) / 1.42
        const reach = clamp(0.2 + lvOverall * 0.85, 0.18, 1.05)
        if (d > reach) continue
        const edge = d > reach - 0.1
        const lv = clamp((levels[Math.min(22, Math.floor(d * 22))] / 100) * levelScale, 0.3, 1.3)
        put(k, schemeColor(d, 0.62, 0.03), (edge ? 1 : 0.42 + 0.48 * lv) * (0.7 + 0.3 * lv))
      }
      break
    }
    case 'x11': { // 流光暗涌
      for (const k of FX_KEYS) {
        const value =
          Math.sin(k.u * 5.6 + ts * 0.55) +
          Math.sin(k.v * 7.2 + ts * 0.71 + 1.3) +
          Math.sin((k.u + k.v) * 4.4 - ts * 0.43)
        const n = frac(value / 6 + 0.5)
        const bright = Math.pow(n, 1.25 + 0.9 * (1 - lvOverall)) * (0.55 + 0.65 * lvOverall) * 1.15
        if (bright < 0.17) continue
        put(k, schemeColor(n, 0.6, 0.02), bright * 1.3)
      }
      break
    }
    case 'x12': { // 双潮相击
      const collide = clamp(0.36 + 0.5 * (0.5 + 0.5 * Math.sin(ts * 1.2)) + 0.18 * beat, 0.1, 1.05)
      const bars = 10
      for (const k of FX_KEYS) {
        const edge = Math.min(k.u, 1 - k.u) * 2
        const bar = Math.min(bars - 1, Math.floor(edge * bars))
        const barPos = (bar + 0.5) / bars
        const lv = clamp((levels[Math.floor(barPos * 22)] / 100) * levelScale, 0, 1.3)
        const reach = Math.min(collide, 0.1 + 0.9 * lv)
        if (barPos > reach) continue
        const tip = clamp(1 - (reach - barPos) / 0.2, 0, 1)
        let bright = (0.38 + 0.62 * tip) * (0.55 + 0.45 * lvOverall)
        const seam = clamp((edge - 0.92) / 0.08, 0, 1)
        if (collide > 0.9 && seam > 0) bright = Math.max(bright, seam * (0.85 + 0.4 * beat))
        put(k, schemeColor(bar / bars, 0.64, 0.03), bright)
      }
      break
    }
    case 'x13': { // 燎原焰舞
      for (const k of FX_KEYS) {
        const n = 0.5 + 0.5 * Math.sin(ts * 2.4 + k.u * 9 + Math.sin(ts * 1.1 + k.v * 6) * 2.5)
        const fuel = 0.28 + 0.45 * spec.bass + 0.35 * beat
        const height = clamp(fuel * (0.75 + 0.35 * n), 0, 1)
        const heat = clamp((height - k.h * 0.9) * 1.85 * (0.7 + 0.5 * n), 0, 1)
        if (heat < 0.15) continue
        const col = chromatic ? mixHex('#ff3b1f', '#ffe39a', Math.pow(heat, 1.35)) : baseColor
        put(k, col, 0.45 + 0.75 * heat)
      }
      break
    }
    case 'x14': { // 鼓点落格
      const blocks: { u0: number; u1: number; v0: number; v1: number; hue: number; brightness: number }[] = []
      const alive = beatPhase < 0.72 ? Math.pow(1 - beatPhase / 0.72, 1.4) : 0
      if (alive > 0.04) {
        for (let n = 0; n < 3; n++) {
          const h = hash(beatIndex * 31 + n, 17)
          const col = h % 16
          const row = (h >> 4) % 5
          blocks.push({
            u0: col / 18,
            u1: (col + 3) / 18,
            v0: 0.12 + row * 0.14,
            v1: 0.12 + row * 0.14 + 0.3,
            hue: h % 300,
            brightness: alive,
          })
        }
      }
      for (const k of FX_KEYS) {
        const hit = blocks.find((b) => k.u >= b.u0 && k.u <= b.u1 && k.v >= b.v0 && k.v <= b.v1)
        if (!hit) continue
        put(k, chromatic ? hslToHex(hit.hue, 0.9, 0.62) : baseColor, hit.brightness)
      }
      break
    }
    case 'x15': { // 流光巡行
      const pos = (0.5 + 0.5 * Math.sin(ts * 0.85)) * 20
      for (const k of FX_KEYS) {
        const col = k.u * 20
        const d = Math.abs(col - pos)
        const trail = Math.max(0, 1 - d * 0.2)
        if (trail < 0.1) continue
        put(k, d < 0.65 ? '#FFFFFF' : schemeColor(col / 20, 0.62, 0.02), trail * (0.68 + 0.4 * beat))
      }
      break
    }
    default: {
      for (const k of FX_KEYS) {
        const lv = bandLevel(k.u) * levelScale
        if (k.h <= lv) put(k, schemeColor(k.u, 0.62, 0.04), 0.7)
      }
    }
  }
  return out
}

/* --------------------------------------------------------------- gif */

export type GifAlignMode = 'auto' | 'fill' | 'manual'
export type GifNumpadMode = 'auto' | 'skip' | 'keep'

export interface GifFrameOptions {
  alignMode: GifAlignMode
  numpad: GifNumpadMode
  offsetX: number
  offsetRows: number
  scaleX: number
  /** 0..100 */
  brightness: number
}

function gifHash(a: number, b: number): number {
  let x = Math.imul((a + 13) | 0, 374761393) ^ Math.imul((b + 29) | 0, 668265263)
  x = Math.imul(x ^ (x >>> 13), 1274126177)
  return ((x ^ (x >>> 16)) >>> 0) % 1000
}

function sampleGifPattern(
  pattern: string,
  u: number,
  v: number,
  p: number,
  frame: number,
): string | null {
  switch (pattern) {
    case 'heart': {
      const x = (u - 0.5) * 1.85
      const y = (0.5 - v) * 1.85 + 0.08
      const f = Math.pow(x * x + y * y - 1, 3) - x * x * y * y * y
      if (f > 0.05) return null
      const edge = clamp(1 - Math.abs(f) * 8, 0, 1)
      const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 2 + Math.sqrt(x * x + y * y) * 4)
      const light = 0.34 + 0.26 * pulse + 0.14 * edge
      const hue = 338 + Math.sin(p * Math.PI * 2) * 10
      return hslToHex(hue, 0.88, clamp(light, 0.2, 0.74))
    }
    case 'aurora': {
      const a =
        Math.sin(u * 5.5 + p * Math.PI * 2) +
        Math.cos(v * 4.5 - p * 5.4) +
        Math.sin((u + v) * 3.8 + p * 3.1)
      const n = frac(a / 6 + 0.5)
      const band = Math.pow(n, 1.6)
      if (band < 0.24) return null
      const hue = 145 + n * 150 + p * 30
      return hslToHex(hue, 0.82, 0.34 + 0.28 * band)
    }
    case 'rain': {
      const col = Math.floor(u * 22)
      const phase = frac(p + (gifHash(col, 4) % 100) / 100)
      const d = Math.abs(v - phase)
      const lane = Math.abs(u - (col + 0.5) / 22) < 0.025
      if (lane && d < 0.11) return hslToHex(192 + (gifHash(col, 9) % 40), 0.9, 0.68 - d * 1.4)
      const h = gifHash(Math.floor(u * 30), frame)
      if (h % 100 < 6) return hslToHex(205, 0.7, 0.4)
      return null
    }
    case 'rainbow': {
      const wave = 0.55 + 0.45 * Math.sin((u * 7.5 + v * 4.1 - p * 2.4) * Math.PI)
      if (wave < 0.32) return null
      const hue = frac(u * 0.8 + v * 0.16 + p) * 360
      return hslToHex(hue, 0.92, 0.36 + 0.28 * wave)
    }
    default:
      return null
  }
}

function gifTransform(
  key: (typeof FX_KEYS)[number]['key'],
  opts: GifFrameOptions,
): { u: number; v: number } | null {
  if (opts.alignMode !== 'manual') return { u: key.u, v: key.v }
  if (opts.numpad === 'skip' && key.x >= 16.4) return null
  const scaleX = clamp(Number(opts.scaleX) || 1, 0.4, 2)
  const offsetX = clamp(Number(opts.offsetX) || 0, -3, 3)
  const offsetRows = clamp(Number(opts.offsetRows) || 0, -5, 5)
  return {
    u: 0.5 + (key.u - 0.5) / scaleX - offsetX * (1 / LAYOUT_WIDTH),
    v: key.v - offsetRows * (1 / LAYOUT_HEIGHT),
  }
}

export function renderGifColors(
  gifId: string,
  frameIndex: number,
  opts: GifFrameOptions,
): Record<number, string> {
  const out: Record<number, string> = {}
  const item = GIF_BUILTINS.find((entry) => entry.id === gifId) ?? GIF_BUILTINS[0]
  const count = Math.max(1, item.frames)
  const frame = ((frameIndex % count) + count) % count
  const p = frame / count
  const brightness = clamp(Number(opts.brightness ?? 100), 0, 100) / 100
  if (brightness <= 0.015) return out

  for (const k of FX_KEYS) {
    const uv = gifTransform(k.key, opts)
    if (!uv) continue
    const u = ((uv.u % 1) + 1) % 1
    const v = ((uv.v % 1) + 1) % 1
    const color = sampleGifPattern(item.pattern, u, v, p, frame)
    if (!color) continue
    const scaled = scaleHex(color, brightness)
    if (scaled !== '#000000') out[k.led] = scaled
  }
  return out
}

export interface GifTimingOptions {
  nativeTiming: boolean
  frameMs: number
  speed: number
}

export function gifDelayMs(gifId: string, _frameIndex: number, opts: GifTimingOptions): number {
  const item = GIF_BUILTINS.find((entry) => entry.id === gifId) ?? GIF_BUILTINS[0]
  if (opts.nativeTiming) {
    return clamp(Math.round(item.delayMs / clamp(Number(opts.speed) || 1, 0.25, 4)), 20, 500)
  }
  return clamp(Math.round(Number(opts.frameMs) || 80), 20, 500)
}