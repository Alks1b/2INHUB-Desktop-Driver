import { BLACK, parseRgb, rgbToHex, WHITE, type Rgb } from '../../../kit/shared/color'
import {
  buildK108KeymapTable,
  buildK108MacroTable,
  buildK108ResetSlots,
  buildK108SlotMap,
  decodeK108Table,
} from './k108-keymap'
import {
  K108Device,
  type DeviceSnapshot,
  type K108Model,
} from './k108-device'
import { GifPlayer, type GifConfig } from '../../../kit/node/gif-player'
import { InputHooks } from '../../../kit/node/input-hooks'
import {
  buildMusicKeys,
  K98MusicEngine,
  type MusicConfig,
} from './k98-music-engine'
import { findMusicPattern } from '../../../kit/node/music-patterns'
import { StreamSink, type FrameProducer } from '../../../kit/node/stream-sink'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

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

export interface K108HostOptions {
  model: K108Model
  emitEvent: (event: string, payload: Record<string, unknown>) => void
}

export class K108Host {
  private model: K108Model
  private readonly emitEvent: (event: string, payload: Record<string, unknown>) => void
  private readonly devices: K108Device[] = []
  private readonly hooks = new InputHooks()
  private readonly gif: GifPlayer
  private readonly music: K98MusicEngine
  private readonly stream: StreamSink<K108Device>
  private readonly producers: FrameProducer[]
  private pollTimer: NodeJS.Timeout | null = null
  private probing: Promise<void> | null = null
  private deviceSignature = ''
  private deviceBaselineReady = false
  private devicesChangedTimer: NodeJS.Timeout | null = null
  private disposed = false

  constructor(options: K108HostOptions) {
    this.model = options.model
    this.emitEvent = options.emitEvent
    this.stream = new StreamSink<K108Device>(
      (deviceId) => this.findDevice(deviceId),
      (deviceId) => this.findDevice(deviceId)?.model.ledCount ?? 124,
    )
    this.gif = new GifPlayer((deviceId, frame) => this.stream.publish(deviceId, frame))
    this.music = new K98MusicEngine(
      buildMusicKeys(this.model.keys),
      (deviceId, frame) => this.stream.publish(deviceId, frame),
      (deviceId) => this.findDevice(deviceId)?.connection === 'wired',
      (deviceId) => this.findDevice(deviceId)?.protocol.lastFramePages ?? 1,
    )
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

  private findDevice(deviceId: string | null | undefined): K108Device | null {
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
        await K108Device.probe(this.model, this.devices, () => this.scheduleDevicesChanged())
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
          `[k108pro-node] device probe failed: ${error instanceof Error ? error.message : String(error)}`,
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

  private async stopProducers(): Promise<void> {
    await Promise.all(this.producers.map((producer) => this.stopProducer(producer)))
    this.stream.clear()
  }

  private async stopOtherProducers(keep: FrameProducer): Promise<void> {
    for (const producer of this.producers) {
      if (producer === keep) continue
      await this.stopProducer(producer)
    }
    if (!keep.running) this.stream.clear()
  }

  private async stopStreamInternal(): Promise<void> {
    await this.stopProducers()
    for (const device of this.devices) device.setWiredFramePeriod(null)
  }

  async executeCommand(root: Json): Promise<void> {
    const id = typeof root.id === 'number' ? root.id : null
    const cmd = str(root, 'cmd')
    if (!cmd) return
    try {
      const reply = await this.dispatch(cmd, root)
      if (reply && id !== null) this.reply(id, reply)
    } catch (error) {
      console.warn(
        `[k108pro-node] command error: ${error instanceof Error ? error.message : String(error)}`,
      )
      if (id !== null) {
        this.reply(id, { ok: false, message: error instanceof Error ? error.message : String(error) })
      }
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
        return { ok: true, message: '当前型号没有灯条与侧灯' }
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

  private parseColors(root: Json, fillBlack: boolean, device: K108Device | null): Map<number, Rgb> {
    const map = new Map<number, Rgb>()
    const ledCount = device?.model.ledCount ?? 124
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
    const direction = bool(root, 'direction', false)
    const result = await device.applyLighting({
      mode: 'effect',
      effectId,
      brightness,
      speed,
      rainbow,
      color,
      direction,
    })
    console.warn(
      `[k108pro-node] effect ${effectId} bri=${brightness} spd=${speed} rainbow=${rainbow} dir=${direction} color=${rgbToHex(color)} -> ${result.success} ${result.message}`,
    )
    return { ok: result.success, message: result.message || `已应用灯效 ${effectId}` }
  }

  private async cmdStatic(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const color = parseRgb(str(root, 'color'), { ...WHITE })
    const rainbow = bool(root, 'rainbow', false)
    const result = await device.applyLighting({
      mode: 'static',
      brightness,
      speed: 50,
      color,
      rainbow,
    })
    console.warn(
      `[k108pro-node] static color=${rgbToHex(color)} bri=${brightness} rainbow=${rainbow} -> ${result.success} ${result.message}`,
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
    const result = await device.applyLighting({
      mode: 'perkey',
      brightness,
      speed,
      colors,
    })
    const lit = [...colors.values()].filter((c) => c.r || c.g || c.b).length
    console.warn(`[k108pro-node] perkey keys=${colors.size} lit=${lit} -> ${result.success} ${result.message}`)
    return {
      ok: result.success,
      message: result.message || `已写入键盘逐键颜色（${lit} 键点亮）`,
    }
  }

  private async cmdSettings(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    let sleepEnum = int(root, 'sleep', -1)
    if (sleepEnum < 0) {
      const legacy = int(root, 'sleepUnits30s', 2)
      sleepEnum = legacy <= 1 ? Math.max(0, legacy) : legacy <= 10 ? 2 : 3
    }
    sleepEnum = clampInt(sleepEnum, 0, 3)
    const response = clampInt(
      int(root, 'response', int(root, 'debounceLevel', 2) || 2),
      1,
      3,
    )
    const winDisable = bool(root, 'winDisable', false)
    const altF4Disable = bool(root, 'altF4Disable', false)
    const altTabDisable = bool(root, 'altTabDisable', false)
    await device.applySettings({
      sleep: sleepEnum,
      response,
      winDisable,
      altF4Disable,
      altTabDisable,
    })
    console.warn(
      `[k108pro-node] settings_apply sleep=${sleepEnum} response=${response} win=${winDisable} altF4=${altF4Disable} altTab=${altTabDisable} -> ok`,
    )
    return { ok: true, message: '键盘设置已写入' }
  }

  private async cmdClockSync(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    await device.protocol.syncClock(new Date())
    console.warn('[k108pro-node] clock_sync -> ok')
    return { ok: true, message: '已同步当前时间到键盘' }
  }

  private cmdWinLock(root: Json): Json {
    const enabled = bool(root, 'enabled', false)
    const ok = this.hooks.setWinLock(enabled)
    console.warn(`[k108pro-node] win_lock_set enabled=${enabled} -> ${ok}`)
    if (!ok && enabled) {
      return { ok: false, message: '无法启用 Win 键锁定：全局键盘钩子安装失败' }
    }
    return { ok: true, message: enabled ? 'Win 键锁定已开启' : 'Win 键锁定已关闭' }
  }

  private async cmdRecordStart(root: Json): Promise<Json> {
    const parent = int(root, 'parentPid', 0)
    const ok = this.hooks.startInputHook(parent > 0 ? parent : 0)
    console.warn(`[k108pro-node] record_start ok=${ok}`)
    return ok ? { ok: true, message: '录制已开始' } : { ok: false, message: '无法安装全局输入钩子' }
  }

  private async cmdKeymapApply(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const rawLayer = clampInt(int(root, 'layer', 0), 0, 3)
    if (rawLayer > 1) {
      return { ok: false, message: 'K108 PRO 仅支持默认层与 FN 层键位。' }
    }
    const layer = rawLayer as 0 | 1
    const skipped: string[] = []
    const emptyMacroSkipped: string[] = []
    const slotMap = new Map<number, Uint8Array>()
    const mapping = device.protocol.mappingLookup

    const macros = Array.isArray(root.macros) ? root.macros : []
    const macroBuild = buildK108MacroTable(macros)
    const nonEmptyMacros = new Set(macroBuild.macroIndices)

    if (Array.isArray(root.resetKeys)) {
      for (const [keyIndex, slot] of buildK108ResetSlots(root.resetKeys, mapping)) {
        slotMap.set(keyIndex, slot)
      }
    }
    const bindings = root.bindings
    for (const [keyIndex, slot] of buildK108SlotMap(
      bindings,
      mapping,
      skipped,
      nonEmptyMacros,
      emptyMacroSkipped,
    )) {
      slotMap.set(keyIndex, slot)
    }

    const forceMacros = bool(root, 'forceMacros', false)
    let usesMacro = forceMacros
    if (!usesMacro && Array.isArray(bindings)) {
      for (const item of bindings) {
        const target = asObject(item) ? str(item as Json, 'target') : null
        if (target && /^M\d+$/.test(target)) {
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
      const layerNames = ['默认', 'FN', 'FN', '默认']
      if (slotMap.size > 0) {
        const table = buildK108KeymapTable(mapping, slotMap)
        await device.protocol.applyKeymapLayer(layer, table)
      }

      const nonEmpty = nonEmptyMacros.size
      if (usesMacro && (slotMap.size > 0 || nonEmpty > 0 || forceMacros)) {
        await device.protocol.applyMacroTable(macroBuild)
      }

      if (usesMacro) {
        if (slotMap.size === 0) {
          console.warn(`[k108pro-node] macro update only macros=${nonEmpty}`)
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
          `[k108pro-node] keymap layer=${layer} slots=${slotMap.size} macros=${nonEmpty} emptyMacroSkipped=${emptyMacroSkipped.length}`,
        )
        return { ok: true, message }
      }

      console.warn(
        `[k108pro-node] keymap layer=${layer} slots=${slotMap.size} emptyMacroSkipped=${emptyMacroSkipped.length}`,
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
        `[k108pro-node] keymap error: ${error instanceof Error ? error.message : String(error)}`,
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
    const layers: number[] = []
    if (Array.isArray(root.layers)) {
      for (const item of root.layers) {
        if (typeof item === 'number' && Number.isInteger(item) && (item === 0 || item === 1)) {
          layers.push(item)
        }
      }
    }
    if (layers.length === 0) layers.push(0, 1)
    const uniqueLayers = [...new Set(layers)]
    await this.stopStreamInternal()
    try {
      const mapping = device.protocol.mappingLookup
      const result: Json[] = []
      for (const layer of uniqueLayers) {
        const table = await device.readKeymapLayer(layer as 0 | 1)
        const slots = decodeK108Table(table, mapping).map((slot) => {
          const entry: Json = {
            slot: slot.slot,
            code: slot.code,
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
          slots,
        })
      }
      console.warn(`[k108pro-node] keymap_read layers=${uniqueLayers.join(',')}`)
      return { ok: true, message: '已读取键盘键位', layers: result }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[k108pro-node] keymap_read error: ${message}`)
      return { ok: false, message }
    }
  }

  private async cmdRestoreLayer(root: Json): Promise<Json> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const layer = clampInt(int(root, 'layer', 0), 0, 3)
    const names = ['默认', 'FN', 'FN', '默认']
    if (layer > 1) return { ok: false, message: 'K108 PRO 仅支持默认层与 FN 层键位。' }
    try {
      await device.protocol.resetKeymapLayer(layer as 0 | 1)
      console.warn(`[k108pro-node] restore layer=${layer}`)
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
      await device.protocol.resetKeymapLayer(0)
      await device.protocol.resetKeymapLayer(1)
      console.warn('[k108pro-node] restore keymaps (2 layers)')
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
      options.pageDelayMs = clampInt(int(root, 'pageDelayMs', device.protocol.pageDelayMs), 0, 30)
    }
    if ('brightnessPercent' in root) {
      options.brightnessPercent = clampInt(
        int(root, 'brightnessPercent', device.diagnostics().brightnessPercent),
        0,
        100,
      )
    }
    if (typeof root.fullFrameMode === 'boolean') options.fullFrameMode = root.fullFrameMode
    device.setStreamTuning(options)
    const diagnostics = device.diagnostics()
    return {
      ok: true,
      message: `已更新流式参数：页延时 ${diagnostics.pageDelayMs}ms`,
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
    if (device.connection !== 'wired') {
      return { ok: false, message: '2.4G 无线连接暂不支持实时灯效输出，请使用 USB 有线连接。' }
    }
    const config = this.parseMusicConfig(root)
    await this.stopOtherProducers(this.music)
    const pattern = findMusicPattern(config.patternId)
    device.protocol.pageDelayMs = pattern && pattern.pageDelayMs > 0 ? pattern.pageDelayMs : 0
    const result = this.music.startOrUpdate(device.id, config)
    if (result.ok) device.setWiredFramePeriod(null)
    console.warn(
      `[k108pro-node] music_start pattern=${config.patternId} chromatic=${config.chromatic} ok=${result.ok} ${result.message}`,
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
    if (device.connection !== 'wired') {
      return { ok: false, message: '2.4G 无线连接暂不支持实时灯效输出，请使用 USB 有线连接。' }
    }
    const config = this.parseGifConfig(root, true)
    if (!config.frames || config.frames.length === 0 || config.leds.length === 0) {
      return { ok: false, message: '没有可播放的 GIF 帧' }
    }
    await this.stopStreamInternal()
    const result = this.gif.startOrUpdate(device.id, config, true)
    console.warn(
      `[k108pro-node] gif_start gif=${config.gifId} frames=${config.frames.length} speed=${config.speed} brightness=${config.brightness} ok=${result.ok} ${result.message}`,
    )
    return { ok: result.ok, message: result.message }
  }

  private cmdGifUpdate(root: Json): Json {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseGifConfig(root, false)
    const seekFrame =
      typeof root.seekFrame === 'number' && Number.isInteger(root.seekFrame)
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
      // K108 PRO 与凌豹K98Pro 保持一致：TFT 动画最多 40 帧。
      if (frames.length >= 40) break
      if (typeof item !== 'string' || !item.trim()) continue
      if (!isStrictBase64(item)) return { ok: false, message: '屏幕帧数据格式无效' }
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
      await device.protocol.sendScreenFrames(frames, intervalMs, 1, (value) => {
        const clamped = Math.max(0, Math.min(1, value))
        this.emitEvent('screen_progress', {
          deviceId,
          progress: clamped,
          frameCount,
          frameIndex: Math.min(frameCount, Math.max(1, Math.ceil(clamped * frameCount))),
        })
      })
      console.warn(
        `[k108pro-node] screen_send frames=${frames.length} interval=${intervalMs} durationMs=${Date.now() - started} -> ok`,
      )
      return { ok: true, message: `已下发到屏幕：${frames.length} 帧` }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[k108pro-node] screen_send failed: ${message}`)
      return { ok: false, message: `下发到屏幕失败：${message}` }
    }
  }
}

void sleep
