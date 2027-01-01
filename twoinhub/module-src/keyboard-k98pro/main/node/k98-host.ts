import {
  BLACK,
  parseRgb,
  rgbToHex,
  WHITE,
  type Rgb,
} from './k98-frames'
import {
  buildMacroTable,
  buildResetSlots,
  buildSlotCodes,
  decodeTable,
  tryMacroSlot,
} from './k98-keymap'
import {
  K98Device,
  type K98Model,
  type DeviceSnapshot,
} from './k98-device'
import { GifPlayer, type GifConfig } from '../../../kit/node/gif-player'
import { InputHooks } from '../../../kit/node/input-hooks'
import {
  buildMusicKeys,
  K98MusicEngine,
  type MusicConfig,
} from './k98-music-engine'
import { findMusicPattern } from '../../../kit/node/music-patterns'
import { StreamSink, type FrameProducer } from '../../../kit/node/stream-sink'
import type { StripBaseEffect, StripLightingSettings } from './k98-protocol'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Strict base64 check matching .NET Convert.FromBase64String. */
function isStrictBase64(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed.length % 4 !== 0) return false
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) return false
  return trimmed.indexOf('=') === -1 || trimmed.indexOf('=') >= trimmed.length - 2
}

type Json = Record<string, unknown>

function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null
}

function str(root: Json, name: string): string | null {
  const value = root[name]
  return typeof value === 'string' ? value : null
}

function int(root: Json, name: string, fallback: number): number {
  const value = root[name]
  return typeof value === 'number' && Number.isInteger(value) ? value : fallback
}

function dbl(root: Json, name: string, fallback: number): number {
  const value = root[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function bool(root: Json, name: string, fallback: boolean): boolean {
  const value = root[name]
  return typeof value === 'boolean' ? value : fallback
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

export interface K98HostOptions {
  model: K98Model
  emitEvent: (event: string, payload: Record<string, unknown>) => void
}

export class K98Host {
  private model: K98Model
  private readonly emitEvent: (event: string, payload: Record<string, unknown>) => void
  private readonly devices: K98Device[] = []
  private readonly hooks = new InputHooks()
  private readonly gif: GifPlayer
  private readonly music: K98MusicEngine
  private readonly stream: StreamSink<K98Device>
  /** Producers that render live frames; only one may run at a time. */
  private readonly producers: FrameProducer[]
  private pollTimer: NodeJS.Timeout | null = null
  private probing: Promise<void> | null = null
  private deviceSignature = ''
  private deviceBaselineReady = false
  private devicesChangedTimer: NodeJS.Timeout | null = null
  private disposed = false

  constructor(options: K98HostOptions) {
    this.model = options.model
    this.emitEvent = options.emitEvent
    this.stream = new StreamSink<K98Device>(
      (deviceId) => this.findDevice(deviceId),
      (deviceId) => this.findDevice(deviceId)?.model.ledCount ?? 119,
    )
    this.gif = new GifPlayer((deviceId, frame) => this.stream.publish(deviceId, frame))
    this.music = new K98MusicEngine(
      buildMusicKeys(this.model.keys),
      (deviceId, frame) => this.stream.publish(deviceId, frame),
      (deviceId) => this.findDevice(deviceId)?.connection === 'wired',
      (deviceId) => this.findDevice(deviceId)?.protocol.lastFramePages ?? 1,
    )
    // New frame sources (screen sampling, external push, plugins) register here
    // so lifecycle/status stays in one place.
    this.producers = [this.music, this.gif]
    this.hooks.onCaptured((name, down) => {
      this.emitEvent('input_event', { name, down })
    })
  }

  async start(): Promise<void> {
    await this.refreshDevices(false)
    this.pollTimer = setInterval(() => {
      void this.refreshDevices(false)
    }, 2000)
    this.stream.start()
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.devicesChangedTimer) {
      clearTimeout(this.devicesChangedTimer)
      this.devicesChangedTimer = null
    }
    await this.stopProducers()
    await this.stream.dispose()
    this.hooks.dispose()
    for (const device of this.devices.splice(0)) device.close()
  }

  private findDevice(deviceId: string | null | undefined): K98Device | null {
    if (deviceId) {
      const match = this.devices.find(
        (device) => device.id.toLowerCase() === deviceId.toLowerCase(),
      )
      if (match) return match
    }
    return this.devices[0] ?? null
  }

  private async refreshDevices(forceRefresh: boolean): Promise<void> {
    if (this.probing) return this.probing
    this.probing = (async () => {
      try {
        await K98Device.probe(this.model, this.devices, () => this.scheduleDevicesChanged())
        const signature = this.devices
          .map((device) => `${device.id}:${device.connection}:${device.interfacePath}`)
          .join('|')
        if (!this.deviceBaselineReady) {
          this.deviceBaselineReady = true
          this.deviceSignature = signature
        } else if (signature !== this.deviceSignature) {
          this.deviceSignature = signature
          this.scheduleDevicesChanged()
        }
        void forceRefresh
      } catch (error) {
        console.warn(
          `[k98pro-node] device probe failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    })()
    try {
      await this.probing
    } finally {
      this.probing = null
    }
  }

  private scheduleDevicesChanged(): void {
    if (this.devicesChangedTimer) clearTimeout(this.devicesChangedTimer)
    this.devicesChangedTimer = setTimeout(() => {
      this.devicesChangedTimer = null
      this.emitEvent('devices_changed', { devices: this.buildDevices() })
    }, 300)
  }

  private buildDevices(): DeviceSnapshot[] {
    return this.devices.map((device) => device.snapshot())
  }

  private async stopProducer(producer: FrameProducer): Promise<void> {
    if (!producer.running) return
    await producer.stop()
  }

  /** Stops every frame producer; used by effect/static/perkey commands and stream_stop. */
  private async stopProducers(): Promise<void> {
    await Promise.all(this.producers.map((producer) => this.stopProducer(producer)))
    this.stream.clear()
  }

  /** Ensures no other live producer keeps publishing while a new one starts. */
  private async stopOtherProducers(keep: FrameProducer): Promise<void> {
    for (const producer of this.producers) {
      if (producer === keep) continue
      await this.stopProducer(producer)
    }
    if (!keep.running) this.stream.clear()
  }

  private async stopStreamInternal(): Promise<void> {
    const wasMusic = this.music.running
    await this.stopProducers()
    for (const device of this.devices) device.setWiredFramePeriod(null)
    if (wasMusic) {
      const device = this.findDevice(null)
      if (device) device.protocol.pageDelayMs = 6
    }
  }

  async executeCommand(root: Json): Promise<void> {
    const id = typeof root.id === 'number' ? root.id : null
    const cmd = str(root, 'cmd')
    if (!cmd) return
    try {
      const reply = await this.dispatch(cmd, root)
      if (reply && id !== null) this.reply(id, reply)
    } catch (error) {
      console.warn(`[k98pro-node] command error: ${error instanceof Error ? error.message : String(error)}`)
      if (id !== null) this.reply(id, { ok: false, message: error instanceof Error ? error.message : String(error) })
    }
  }

  private reply(id: number, result: Json): void {
    this.emitEvent('__reply', { id, ...result })
  }

  private async dispatch(cmd: string, root: Json): Promise<Json | null> {
    switch (cmd) {
      case 'frame':
        this.stream.handleFrameCommand(root)
        return { ok: true, message: 'frame' }
      case 'devices':
        return { ok: true, message: 'ok', devices: this.buildDevices() }
      case 'refresh':
        await this.refreshDevices(true)
        return { ok: true, message: 'ok', devices: this.buildDevices() }
      case 'status':
        return { ok: true, message: 'ok', ...(this.stream.diagnostics() as Json) }
      case 'off':
        return this.cmdOff(root)
      case 'effect':
        return this.cmdEffect(root)
      case 'static':
        return this.cmdStatic(root)
      case 'perkey':
        return this.cmdPerKey(root)
      case 'strips':
        return this.cmdStrips(root)
      case 'settings_apply':
        return this.cmdSettings(root)
      case 'clock_sync':
        return this.cmdClockSync(root)
      case 'win_lock_set':
        return this.cmdWinLock(root)
      case 'keymap_apply':
        return this.cmdKeymapApply(root)
      case 'keymap_read':
        return this.cmdKeymapRead(root)
      case 'record_start':
        return this.cmdRecordStart(root)
      case 'record_stop':
        this.hooks.stopInputHook()
        return { ok: true, message: '录制已停止' }
      case 'restore_layer':
        return this.cmdRestoreLayer(root)
      case 'restore_keymaps':
        return this.cmdRestoreKeymaps(root)
      case 'stream_tune':
        return this.cmdStreamTune(root)
      case 'stream_stop':
        await this.stopStreamInternal()
        return { ok: true, message: 'stream stopped' }
      case 'music_start':
        return await this.cmdMusicStart(root)
      case 'music_stop':
        await this.stopStreamInternal()
        return { ok: true, message: '音乐律动已停止' }
      case 'music_status':
        return { ok: true, message: 'ok', ...this.music.buildStatus() }
      case 'gif_start':
        return await this.cmdGifStart(root)
      case 'gif_update':
        return this.cmdGifUpdate(root)
      case 'gif_stop':
        await this.gif.stop()
        this.stream.clear()
        return { ok: true, message: 'GIF 灯效已停止' }
      case 'gif_status':
        return { ok: true, message: 'ok', ...this.gif.buildStatus() }
      case 'screen_send':
        return await this.cmdScreenSend(root)
      default:
        return { ok: false, message: `unknown command: ${cmd}` }
    }
  }

  private parseStrips(root: Json): {
    ambient: StripLightingSettings
    side: StripLightingSettings
  } | null {
    const strips = asObject(root.strips)
    if (!strips) return null
    const parse = (value: unknown): StripLightingSettings => {
      const item = asObject(value ?? {})
      if (!item) return { mode: 0, color: 0, brightness: 4, speed: 4 }
      return {
        mode: clampInt(int(item, 'mode', 0), 0, 4),
        color: clampInt(int(item, 'color', 0), 0, 6),
        brightness: clampInt(int(item, 'brightness', 4), 0, 4),
        speed: clampInt(int(item, 'speed', 4), 0, 4),
      }
    }
    return {
      ambient: parse(strips.ambient),
      side: parse(strips.side),
    }
  }

  private parseBaseEffect(root: Json): StripBaseEffect | null {
    const base = asObject(root.baseEffect)
    if (!base) return null
    return {
      effectId: clampInt(int(base, 'effectId', 1), 0, 255),
      brightness: clampInt(int(base, 'brightness', 16), 0, 20),
      speed: clampInt(int(base, 'speed', 2), 0, 5),
      rainbow: bool(base, 'rainbow', false),
    }
  }

  private setStripState(root: Json, device: K98Device | null): void {
    if (!device) return
    const strips = this.parseStrips(root)
    if (strips) device.protocol.setStripSettings(strips.ambient, strips.side)
  }

  private parseColors(root: Json, fillBlack: boolean, device: K98Device | null): Map<number, Rgb> {
    const map = new Map<number, Rgb>()
    const ledCount = device?.model.ledCount ?? 119
    if (fillBlack) {
      for (let i = 0; i < ledCount; i++) map.set(i, { ...BLACK })
    }
    const colors = asObject(root.colors)
    if (!colors) return map
    for (const [ledText, value] of Object.entries(colors)) {
      const led = Number.parseInt(ledText, 10)
      if (!Number.isInteger(led) || led < 0 || led >= ledCount) continue
      if (typeof value !== 'string' || !value.trim()) continue
      map.set(led, parseRgb(value, { ...BLACK }))
    }
    return map
  }

  private async cmdOff(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    this.setStripState(root, device)
    const result = await device.applyLighting({
      mode: 'off',
      brightness: 100,
      speed: 50,
      color: { ...WHITE },
    })
    return { ok: result.success, message: result.message || '已关闭灯效' }
  }

  private async cmdEffect(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const effectId = str(root, 'effectId') ?? '1'
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const speed = clampInt(int(root, 'speed', 50), 0, 100)
    const rainbow = bool(root, 'rainbow', false)
    const color = parseRgb(str(root, 'color'), { ...WHITE })
    this.setStripState(root, device)
    const result = await device.applyLighting({
      mode: 'effect',
      effectId,
      brightness,
      speed,
      rainbow,
      color,
    })
    console.warn(
      `[k98pro-node] effect ${effectId} bri=${brightness} spd=${speed} rainbow=${rainbow} color=${rgbToHex(color)} -> ${result.success} ${result.message}`,
    )
    return { ok: result.success, message: result.message || `已应用灯效 ${effectId}` }
  }

  private async cmdStatic(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const color = parseRgb(str(root, 'color'), { ...WHITE })
    this.setStripState(root, device)
    const result = await device.applyLighting({
      mode: 'static',
      brightness,
      speed: 50,
      color,
    })
    console.warn(
      `[k98pro-node] static color=${rgbToHex(color)} bri=${brightness} -> ${result.success} ${result.message}`,
    )
    return { ok: result.success, message: result.message || `已设置静态色 ${rgbToHex(color)}` }
  }

  private async cmdPerKey(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const speed = clampInt(int(root, 'speed', 50), 0, 100)
    const colors = this.parseColors(root, true, device)
    this.setStripState(root, device)
    const result = await device.applyLighting({
      mode: 'perkey',
      brightness,
      speed,
      colors,
    })
    const lit = [...colors.values()].filter((c) => c.r || c.g || c.b).length
    console.warn(`[k98pro-node] perkey keys=${colors.size} lit=${lit} -> ${result.success} ${result.message}`)
    return {
      ok: result.success,
      message: result.message || `已写入键盘逐键颜色（${lit} 键点亮）`,
    }
  }

  private async cmdStrips(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const strips = this.parseStrips(root)
    if (!strips) return { ok: false, message: '缺少灯条/侧灯参数' }
    const baseEffect = this.parseBaseEffect(root)
    await device.applyStrips(strips.ambient, strips.side, baseEffect)
    console.warn(
      `[k98pro-node] strips ambient(m=${strips.ambient.mode} c=${strips.ambient.color} b=${strips.ambient.brightness} s=${strips.ambient.speed}) side(m=${strips.side.mode} c=${strips.side.color} b=${strips.side.brightness} s=${strips.side.speed}) -> ok`,
    )
    return { ok: true, message: '已写入灯条与侧灯设置' }
  }

  private async cmdSettings(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const tapMs = clampInt(int(root, 'tapMs', 0), 0, 127)
    const sleepUnits = clampInt(int(root, 'sleepUnits30s', 0), 0, 40)
    const debounce = clampInt(int(root, 'debounceLevel', 0), 0, 5)
    const baseEffect = this.parseBaseEffect(root)
    const strips = this.parseStrips(root)
    await device.applySettings(tapMs, sleepUnits, debounce, baseEffect, strips)
    console.warn(
      `[k98pro-node] settings_apply tapMs=${tapMs} sleepUnits=${sleepUnits} debounce=${debounce} -> ok`,
    )
    return { ok: true, message: '键盘设置已写入' }
  }

  private async cmdClockSync(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    await device.protocol.syncClock(new Date())
    console.warn('[k98pro-node] clock_sync -> ok')
    return { ok: true, message: '已同步当前时间到键盘' }
  }

  private cmdWinLock(root: Json): Json {
    const enabled = bool(root, 'enabled', false)
    const ok = this.hooks.setWinLock(enabled)
    console.warn(`[k98pro-node] win_lock_set enabled=${enabled} -> ${ok}`)
    if (!ok && enabled) {
      return { ok: false, message: '无法启用 Win 键锁定：全局键盘钩子安装失败' }
    }
    return { ok: true, message: enabled ? 'Win 键锁定已开启' : 'Win 键锁定已关闭' }
  }

  private async cmdRecordStart(root: Json): Promise<Json> {
    const parent = int(root, 'parentPid', 0)
    const ok = this.hooks.startInputHook(parent > 0 ? parent : 0)
    console.warn(`[k98pro-node] record_start ok=${ok}`)
    return ok ? { ok: true, message: '录制已开始' } : { ok: false, message: '无法安装全局输入钩子' }
  }

  private async cmdKeymapApply(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const layer = clampInt(int(root, 'layer', 0), 0, 3)
    const skipped: string[] = []
    const emptyMacroSkipped: string[] = []
    const slotMap = new Map<number, number>()

    const macros = Array.isArray(root.macros) ? root.macros : []
    const macroTable = buildMacroTable(macros)
    const nonEmptyMacros = new Set<number>()
    for (let i = 1; i < macroTable.length; i++) {
      if (macroTable[i].steps.length > 0) nonEmptyMacros.add(i)
    }

    if (Array.isArray(root.resetKeys)) {
      for (const [slot, code] of buildResetSlots(root.resetKeys, layer, device.protocol)) {
        slotMap.set(slot, code)
      }
    }

    const bindings = root.bindings
    for (const [slot, code] of buildSlotCodes(
      bindings,
      device.protocol,
      skipped,
      nonEmptyMacros,
      emptyMacroSkipped,
    )) {
      slotMap.set(slot, code)
    }

    const forceMacros = bool(root, 'forceMacros', false)
    let usesMacro = forceMacros
    if (!usesMacro && Array.isArray(bindings)) {
      for (const item of bindings) {
        const target = asObject(item) ? str(item as Json, 'target') : null
        if (tryMacroSlot(target) !== null) {
          usesMacro = true
          break
        }
      }
    }

    if (slotMap.size === 0 && !forceMacros) {
      if (emptyMacroSkipped.length > 0) {
        return {
          ok: false,
          message: `没有可写入的键位：所选宏还没有录制内容，已跳过（${emptyMacroSkipped.slice(0, 4).join('、')}）`,
        }
      }
      return {
        ok: false,
        message:
          skipped.length > 0
            ? `没有可写入的键位（跳过：${skipped.slice(0, 4).join('、')}）`
            : '当前没有可写入的键位改动',
      }
    }

    try {
      const layerNames = ['默认', 'FN1', 'FN2', 'Tap']
      if (slotMap.size > 0) {
        let baseTable: Uint8Array | null = null
        if (device.connection === 'wired') {
          try {
            baseTable = await device.protocol.readLayer(layer)
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            console.warn(`[k98pro-node] keymap base read failed: ${message}`)
            return { ok: false, message: `读取键盘当前键位失败，已取消写入：${message}` }
          }
        }
        await device.protocol.applySlotCodes(slotMap, layer, baseTable)
      }

      if (usesMacro) {
        const nonEmpty = nonEmptyMacros.size
        if (slotMap.size > 0 || nonEmpty > 0) {
          await device.protocol.applyMacroTable(macroTable)
        }
        if (slotMap.size === 0) {
          console.warn(`[k98pro-node] macro update only macros=${nonEmpty}`)
          const only = nonEmpty === 0 ? '还没有可同步的宏' : `已同步 ${nonEmpty} 条宏到键盘`
          return { ok: nonEmpty > 0, message: only }
        }
        let message =
          nonEmpty === 0
            ? `已写入键盘：${slotMap.size} 个键位（${layerNames[layer]}）`
            : `已写入键盘：${slotMap.size} 个键位 + ${nonEmpty} 条宏（${layerNames[layer]}）`
        if (emptyMacroSkipped.length > 0) {
          message += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join('、')}）`
        } else if (skipped.length > 0) {
          message += `；跳过 ${skipped.length} 项`
        }
        console.warn(
          `[k98pro-node] keymap layer=${layer} slots=${slotMap.size} macros=${nonEmpty} emptyMacroSkipped=${emptyMacroSkipped.length}`,
        )
        return { ok: true, message }
      }

      console.warn(
        `[k98pro-node] keymap layer=${layer} slots=${slotMap.size} emptyMacroSkipped=${emptyMacroSkipped.length}`,
      )
      let plain = `已写入键盘：${slotMap.size} 个键位（${layerNames[layer]}）`
      if (emptyMacroSkipped.length > 0) {
        plain += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join('、')}）`
      } else if (skipped.length > 0) {
        plain += `；跳过 ${skipped.length} 项`
      }
      return { ok: true, message: plain }
    } catch (error) {
      console.warn(
        `[k98pro-node] keymap error: ${error instanceof Error ? error.message : String(error)}`,
      )
      return {
        ok: false,
        message: `写入失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  private async cmdKeymapRead(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    if (device.connection !== 'wired') {
      return { ok: false, message: '键位读取仅支持有线连接。' }
    }
    const layers: number[] = []
    if (Array.isArray(root.layers)) {
      for (const item of root.layers) {
        if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 3) {
          layers.push(item)
        }
      }
    }
    if (layers.length === 0) layers.push(0, 1, 2, 3)
    const uniqueLayers = [...new Set(layers)]
    await this.stopStreamInternal()
    try {
      const result: Json[] = []
      for (const layer of uniqueLayers) {
        let table: Uint8Array | null = null
        let lastError: Error | null = null
        for (let attempt = 1; attempt <= 2 && table === null; attempt++) {
          try {
            table = await device.protocol.readLayer(layer)
          } catch (error) {
            lastError = error instanceof Error ? error : new Error(String(error))
            if (attempt >= 2) break
            await sleep(180)
          }
        }
        if (table === null) throw lastError ?? new Error(`读取键位表失败（层 ${layer}）。`)
        const slots = decodeTable(layer, table, device.protocol)
        const slotList = slots.map((slot) => {
          const entry: Json = {
            slot: slot.slot,
            code: `0x${slot.code.toString(16).toUpperCase().padStart(8, '0')}`,
            keyLabel: slot.keyLabel,
            category: slot.category,
            target: slot.target,
            label: slot.label,
            changed: slot.changed,
          }
          if (slot.playMode !== undefined) entry.playMode = slot.playMode
          if (slot.count !== undefined) entry.count = slot.count
          return entry
        })
        result.push({
          layer,
          table: Buffer.from(table).toString('hex').toLowerCase(),
          slots: slotList,
        })
      }
      console.warn(`[k98pro-node] keymap_read layers=${uniqueLayers.join(',')}`)
      return { ok: true, message: '已读取键盘键位', layers: result }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[k98pro-node] keymap_read error: ${message}`)
      return { ok: false, message }
    }
  }

  private async cmdRestoreLayer(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const layer = clampInt(int(root, 'layer', 0), 0, 3)
    const names = ['默认', 'FN1', 'FN2', 'Tap']
    try {
      await device.protocol.restoreLayer(layer)
      console.warn(`[k98pro-node] restore layer=${layer}`)
      return { ok: true, message: `已恢复「${names[layer]}」的默认按键` }
    } catch (error) {
      return {
        ok: false,
        message: `重置失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  private async cmdRestoreKeymaps(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    try {
      await device.protocol.restoreKeyMaps()
      console.warn('[k98pro-node] restore keymaps (4 layers)')
      return { ok: true, message: '已恢复全部按键的默认功能' }
    } catch (error) {
      return {
        ok: false,
        message: `恢复失败：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  private cmdStreamTune(root: Json): Json {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘不支持流式调参' }
    const options: {
      pageDelayMs?: number
      paletteSize?: number
      brightnessPercent?: number
      fullFrameMode?: boolean
    } = {}
    if ('pageDelayMs' in root) {
      options.pageDelayMs = clampInt(
        int(root, 'pageDelayMs', device.protocol.pageDelayMs),
        0,
        30,
      )
    }
    if ('paletteSize' in root) {
      options.paletteSize = clampInt(
        int(root, 'paletteSize', device.diagnostics().paletteSize),
        0,
        32,
      )
    }
    if ('brightnessPercent' in root) {
      options.brightnessPercent = clampInt(
        int(root, 'brightnessPercent', device.diagnostics().brightnessPercent),
        0,
        100,
      )
    }
    if (typeof root.fullFrameMode === 'boolean') {
      options.fullFrameMode = root.fullFrameMode
    }
    device.setStreamTuning(options)
    const diagnostics = device.diagnostics()
    return {
      ok: true,
      message: `已更新流式参数：页延时 ${diagnostics.pageDelayMs}ms / 调色板 ${diagnostics.paletteSize} 色`,
    }
  }

  private parseMusicConfig(root: Json): MusicConfig {
    const custom = asObject(root.customScheme)
    const customDbl = (name: string, fallback: number): number => {
      if (!custom) return fallback
      const value = custom[name]
      return typeof value === 'number' && Number.isFinite(value) ? value : fallback
    }
    return {
      patternId: str(root, 'patternId') ?? 'm01',
      brightness: dbl(root, 'brightness', 100),
      speed: dbl(root, 'speed', 1.2),
      smooth: dbl(root, 'smooth', 0.1),
      gain: dbl(root, 'gain', 1),
      sensitivity: dbl(root, 'sensitivity', 1),
      chromatic: bool(root, 'chromatic', true),
      ocMode: bool(root, 'ocMode', false),
      schemeId: int(root, 'schemeId', 0),
      customScheme: {
        hue0: customDbl('hue0', 0),
        hue1: customDbl('hue1', 1),
        sat: customDbl('sat', 1),
      },
      color: str(root, 'color') ?? '#E5E5E5',
    }
  }

  private async cmdMusicStart(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseMusicConfig(root)
    await this.stopOtherProducers(this.music)
    const pattern = findMusicPattern(config.patternId)
    // Matches legacy StartMusic / legacy PumpLoop: pattern PageDelayMs when set, else 6 ms.
    device.protocol.pageDelayMs =
      pattern && pattern.pageDelayMs > 0 ? pattern.pageDelayMs : 6
    const result = this.music.startOrUpdate(device.id, config)
    if (result.ok) {
      // Wired OC follows the legacy pump: fixed ~50 ms cycle (single 09 08 write
      // is ~47 ms; anything faster risks error 121 / backlog). Normal wired music
      // uses the pattern's target interval so the pump never outruns the renderer.
      device.setWiredFramePeriod(
        device.connection === 'wired' ? this.music.wiredPeriodMs(device.id) : null,
      )
    }
    console.warn(
      `[k98pro-node] music_start pattern=${config.patternId} chromatic=${config.chromatic} wired=${device.connection === 'wired'} ok=${result.ok} ${result.message}`,
    )
    return { ok: result.ok, message: result.message }
  }

  private parseGifConfig(root: Json, includeFrames: boolean): GifConfig {
    const leds: number[] = []
    if (Array.isArray(root.leds)) {
      for (const item of root.leds) {
        if (typeof item === 'number' && Number.isInteger(item)) leds.push(item)
      }
    }
    const delays: number[] = []
    if (Array.isArray(root.delays)) {
      for (const item of root.delays) {
        if (typeof item === 'number' && Number.isInteger(item)) delays.push(item)
      }
    }
    let frames: Array<Array<string | null>> | undefined
    if (includeFrames && Array.isArray(root.frames)) {
      frames = []
      for (const frame of root.frames) {
        if (!Array.isArray(frame)) {
          frames.push([])
          continue
        }
        frames.push(frame.map((cell) => (typeof cell === 'string' ? cell : null)))
      }
    }
    return {
      gifId: str(root, 'gifId') ?? '',
      leds,
      frames,
      delays,
      brightness: dbl(root, 'brightness', 100),
      speed: dbl(root, 'speed', 1),
      loop: bool(root, 'loop', true),
      nativeTiming: bool(root, 'nativeTiming', true),
      frameMs: int(root, 'frameMs', 80),
      startFrame: int(root, 'startFrame', 0),
    }
  }

  private async cmdGifStart(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseGifConfig(root, true)
    if (!config.frames || config.frames.length === 0 || config.leds.length === 0) {
      return { ok: false, message: '没有可播放的 GIF 帧' }
    }
    await this.stopStreamInternal()
    const result = this.gif.startOrUpdate(device.id, config, true)
    console.warn(
      `[k98pro-node] gif_start gif=${config.gifId} frames=${config.frames.length} speed=${config.speed} brightness=${config.brightness} ok=${result.ok} ${result.message}`,
    )
    return { ok: result.ok, message: result.message }
  }

  private cmdGifUpdate(root: Json): Json {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseGifConfig(root, false)
    const seekFrame = typeof root.seekFrame === 'number' && Number.isInteger(root.seekFrame)
      ? root.seekFrame
      : undefined
    const result = this.gif.update(device.id, config, seekFrame)
    return { ok: result.ok, message: result.message }
  }

  private async cmdScreenSend(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    if (device.connection !== 'wired') {
      return { ok: false, message: '屏幕图像只支持 USB 有线连接' }
    }
    const intervalMs = Math.max(20, Math.min(2000, int(root, 'intervalMs', 100)))
    const rawFrames = root.frames
    if (!Array.isArray(rawFrames)) return { ok: false, message: '没有可下发的屏幕帧' }
    const frames: Uint8Array[] = []
    for (const item of rawFrames) {
      if (frames.length >= 40) break
      if (typeof item !== 'string' || !item.trim()) continue
      if (!isStrictBase64(item)) {
        return { ok: false, message: '屏幕帧数据格式无效' }
      }
      let bytes: Buffer
      try {
        bytes = Buffer.from(item, 'base64')
      } catch {
        return { ok: false, message: '屏幕帧数据格式无效' }
      }
      if (bytes.length !== 240 * 135 * 2) {
        return { ok: false, message: '屏幕帧长度无效（需要 240×135 RGB565）' }
      }
      frames.push(new Uint8Array(bytes))
    }
    if (frames.length === 0) return { ok: false, message: '没有可下发的屏幕帧' }
    await this.stopStreamInternal()
    const started = Date.now()
    try {
      const deviceId = str(root, 'deviceId') ?? ''
      const frameCount = frames.length
      await device.protocol.sendScreenFrames(frames, intervalMs, (value) => {
        const clamped = Math.max(0, Math.min(1, value))
        this.emitEvent('screen_progress', {
          deviceId,
          progress: clamped,
          frameCount,
          frameIndex: Math.min(frameCount, Math.max(1, Math.ceil(clamped * frameCount))),
        })
      })
      console.warn(
        `[k98pro-node] screen_send frames=${frames.length} interval=${intervalMs} durationMs=${Date.now() - started} -> ok`,
      )
      return { ok: true, message: `已下发到屏幕：${frames.length} 帧` }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[k98pro-node] screen_send failed: ${message}`)
      return { ok: false, message: `下发到屏幕失败：${message}` }
    }
  }
}