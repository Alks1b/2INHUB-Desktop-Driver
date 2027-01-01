/**
 * VGN S99 Node HID host (`hid-host.cjs`).
 *
 * JSON-lines dispatcher that ports the legacy reference VgnS99 module commands
 * onto the kit Node runtime: StreamSink (one pump per device), GifPlayer, InputHooks,
 * AudioCapture + MusicVisualRenderer (via S99MusicEngine) and the S99 HID protocol.
 *
 * Implemented command names mirror the .NET plugin (`s99_*`), plus the generic
 * `devices` / `refresh` / `status` / `frame` commands of the Node backend. Every reply is
 * `{id, ok, message, ...fields}`; failures never throw out of `executeCommand`.
 *
 * No real device frame is sent during host startup: probe only reads version,
 * FunctionInfo and the 15 s battery/link probe (cmd 26), exactly like S99Device.
 */
import { BLACK, tryParseRgb, WHITE, type Rgb } from '../../../kit/shared/color'
import { GifPlayer, type GifConfig } from '../../../kit/node/gif-player'
import { InputHooks } from '../../../kit/node/input-hooks'
import { findMusicPattern } from '../../../kit/node/music-patterns'
import { StreamSink, type FrameProducer } from '../../../kit/node/stream-sink'
import {
  defaultFnTable,
  defaultTable,
  decodeSlots,
  encodeMacros,
  slotForKey,
  tryEncodeBinding,
  type DecodedKeymapSlot,
} from './s99-keymap'
import {
  S99_DEVICE_POLL_INTERVAL_MS,
  S99_DEVICES_CHANGED_DEBOUNCE_MS,
  S99_LED_COUNT,
  S99_FACTORY_RESET_SETTLE_MS,
  sleep,
  type Json,
  type S99Response,
} from './s99-protocol'
import {
  S99Device,
  quantizeBrightness,
  quantizeSpeedRaw,
  type DeviceSnapshot,
  type S99Direction,
  type S99LightingRequest,
  type S99Model,
} from './s99-device'
import { S99MusicEngine, buildMusicKeys, type MusicConfig } from './s99-music-engine'

const S99_MODEL_FALLBACK_ID = 'vgn-s99'

export interface S99HostOptions {
  model: S99Model
  emitEvent: (event: string, payload: Record<string, unknown>) => void
}

type HostReply = Json & { ok: boolean; message: string }

// ---------------------------------------------------------------------------
// JSON helpers (legacy TryGetInt32 only accepts integer numbers; TryGetDouble any number)
// ---------------------------------------------------------------------------
function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null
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

function parseColor(text: string | null | undefined, fallback: Rgb): Rgb {
  if (!text || !text.trim()) return fallback
  return tryParseRgb(text) ?? fallback
}

function rgbHex(color: Rgb): string {
  const toHex = (value: number): string =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0').toUpperCase()
  return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`
}

function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex').toLowerCase()
}

function allZero(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return false
  return true
}

export class S99Host {
  private model: S99Model
  private readonly emitEvent: (event: string, payload: Record<string, unknown>) => void
  private readonly devices: S99Device[] = []
  private readonly hooks = new InputHooks()
  private readonly gif: GifPlayer
  private readonly music: S99MusicEngine
  private readonly stream: StreamSink<S99Device>
  private readonly producers: FrameProducer[]
  private readonly ledCount: number
  private pollTimer: NodeJS.Timeout | null = null
  private probeRetryTimer: NodeJS.Timeout | null = null
  private probing: Promise<void> | null = null
  private deviceSignature = ''
  private deviceBaselineReady = false
  private devicesChangedTimer: NodeJS.Timeout | null = null
  private disposed = false
  /** Host-level serialization for compound commands (keymap/settings) mirroring legacy _sendGate. */
  private sendGate: Promise<void> = Promise.resolve()

  constructor(options: S99HostOptions) {
    this.model = options.model
    this.emitEvent = options.emitEvent
    this.ledCount = this.model.ledCount || S99_LED_COUNT
    this.stream = new StreamSink<S99Device>(
      (deviceId) => this.findDevice(deviceId),
      () => this.ledCount,
    )
    this.gif = new GifPlayer((deviceId, frame) => {
      if (!this.disposed) this.stream.publish(deviceId, frame)
    })
    this.music = new S99MusicEngine(
      buildMusicKeys(this.model.keys),
      (deviceId, frame) => {
        if (!this.disposed) this.stream.publish(deviceId, frame)
      },
      (deviceId) => this.findDevice(deviceId)?.connection === 'wired',
    )
    this.producers = [this.music, this.gif]
    this.hooks.onCaptured((name, down) => {
      this.emitEvent('input_event', { name, down })
    })
  }

  async start(): Promise<void> {
    await this.refreshDevices()
    this.pollTimer = setInterval(() => {
      void this.refreshDevices()
    }, S99_DEVICE_POLL_INTERVAL_MS)
    this.pollTimer.unref?.()
    this.stream.start()
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (this.probing) {
      try {
        await this.probing
      } catch {
        // ignore
      }
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.probeRetryTimer) {
      clearTimeout(this.probeRetryTimer)
      this.probeRetryTimer = null
    }
    if (this.devicesChangedTimer) {
      clearTimeout(this.devicesChangedTimer)
      this.devicesChangedTimer = null
    }
    try {
      await this.stopProducers()
    } catch {
      // ignore
    }
    try {
      this.hooks.dispose()
    } catch {
      // ignore
    }
    // End the streaming stream (best effort) before closing HID handles.
    for (const device of this.devices) {
      try {
        await device.lighting.stopStream()
      } catch {
        // ignore
      }
    }
    try {
      await this.stream.dispose()
    } catch {
      // ignore
    }
    for (const device of this.devices.splice(0)) {
      try {
        await device.close()
      } catch {
        // ignore
      }
    }
  }

  // ---- device table ---------------------------------------------------------
  private findDevice(deviceId: string | null | undefined): S99Device | null {
    if (deviceId) {
      return this.devices.find((device) => device.id.toLowerCase() === deviceId.toLowerCase()) ?? null
    }
    return this.devices[0] ?? null
  }

  private async refreshDevices(): Promise<void> {
    if (this.probing) return this.probing
    // The probe enumerates HID interfaces with synchronous Win32 calls. If a HID
    // write/frame is in flight, opening the same device here blocks the utilityProcess
    // event loop behind that write (the old freeze symptom). Defer until the gate is idle.
    const active = this.devices[0]
    if (active && active.healthy && active.busy) {
      if (!this.probeRetryTimer) {
        this.probeRetryTimer = setTimeout(() => {
          this.probeRetryTimer = null
          if (!this.disposed) void this.refreshDevices()
        }, 250)
        this.probeRetryTimer.unref?.()
      }
      return
    }
    this.probing = (async () => {
      try {
        const previous = this.devices.slice()
        const found = await S99Device.probe(this.model, previous)
        if (this.disposed) {
          for (const device of found) {
            try {
              await device.close()
            } catch {
              // ignore
            }
          }
          return
        }
        // Replace the host table with the probe result.
        this.devices.length = 0
        this.devices.push(...found)
        for (const device of found) {
          S99Device.setChangeEmitter(device, () => {
            if (!this.disposed) this.scheduleDevicesChanged()
          })
        }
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
      } catch (error) {
        console.warn(`[s99-node] device probe failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    })()
    try {
      await this.probing
    } finally {
      this.probing = null
    }
  }

  private scheduleDevicesChanged(): void {
    if (this.disposed) return
    if (this.devicesChangedTimer) clearTimeout(this.devicesChangedTimer)
    this.devicesChangedTimer = setTimeout(() => {
      this.devicesChangedTimer = null
      if (this.disposed) return
      this.emitEvent('devices_changed', { devices: this.buildDevices() })
    }, S99_DEVICES_CHANGED_DEBOUNCE_MS)
    this.devicesChangedTimer.unref?.()
  }

  private buildDevices(): DeviceSnapshot[] {
    return this.devices.map((device) => device.snapshot())
  }

  // ---- producer/stream lifecycle --------------------------------------------
  private async stopProducer(producer: FrameProducer): Promise<void> {
    if (!producer.running) return
    try {
      await producer.stop()
    } catch (error) {
      console.warn(`[s99-node] stop producer ${producer.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** legacy StopStreamInternal: music.Stop + gif.Stop + commandHost.StopStream (clears frame slots). */
  private async stopProducers(): Promise<void> {
    await Promise.all(this.producers.map((producer) => this.stopProducer(producer)))
    for (const device of this.devices) device.setWiredFramePeriod(null)
    this.stream.clear()
  }

  /** Stop every other frame producer; clear pending stream slots when target is not already running. */
  private async stopOtherProducers(keep: FrameProducer): Promise<void> {
    for (const producer of this.producers) {
      if (producer === keep) continue
      await this.stopProducer(producer)
    }
    if (!keep.running) this.stream.clear()
  }

  /** legacy StopStreamAndLightingAsync: stop producers, clear frames, end streaming/mode-254 stream. */
  private async stopStreamAndLighting(): Promise<void> {
    await this.stopProducers()
    for (const device of this.devices) {
      try {
        await device.lighting.stopStream()
      } catch {
        // best effort
      }
    }
  }

  // ---- JSON-lines command entry ---------------------------------------------
  async executeCommand(root: Json): Promise<void> {
    const id = typeof root.id === 'number' && Number.isInteger(root.id) ? root.id : null
    const cmd = str(root, 'cmd')
    if (!cmd) return
    let reply: HostReply | null = null
    try {
      // A timed-out write marks its HID handle unhealthy. Reopen before handling the
      // next command (e.g. the user's retry) instead of waiting for the next 2s poll.
      if (this.devices.length > 0 && this.devices.some((device) => !device.healthy)) {
        await this.refreshDevices()
      }
      reply = await this.dispatch(cmd, root)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[s99-node] command ${cmd} error: ${message}`)
      reply = { ok: false, message }
    }
    if (reply && id !== null) {
      this.emitEvent('__reply', { id, ...reply })
    }
  }

  private async dispatch(rawCmd: string, root: Json): Promise<HostReply | null> {
    // Accept both the plugin's `s99_*` names and the bare Node backend-style aliases.
    const cmd = rawCmd.startsWith('s99_') ? rawCmd.slice(4) : rawCmd
    switch (cmd) {
      case 'devices':
        return { ok: true, message: 'ok', devices: this.buildDevices() }
      case 'refresh':
        await this.refreshDevices()
        return { ok: true, message: 'ok', devices: this.buildDevices() }
      case 'status':
        return this.buildStatus(root)
      case 'frame':
        this.stream.handleFrameCommand(root)
        return { ok: true, message: 'frame' }
      case 'off':
        return this.cmdOff(root)
      case 'effect':
        return this.cmdEffect(root)
      case 'static':
        return this.cmdStatic(root)
      case 'perkey':
        return this.cmdPerKey(root)
      case 'settings_apply':
        return this.cmdSettingsApply(root)
      case 'win_lock_set':
        return this.cmdWinLock(root)
      case 'keymap_apply':
        return this.cmdKeymapApply(root)
      case 'keymap_read':
        return this.cmdKeymapRead(root)
      case 'read_state':
        return this.cmdReadState(root)
      case 'restore_layer':
        return this.cmdRestoreLayer(root)
      case 'restore_keymaps':
        return this.cmdRestoreKeymaps(root)
      case 'factory_reset':
        return this.cmdFactoryReset(root)
      case 'record_start':
        return this.cmdRecordStart(root)
      case 'record_stop':
        this.hooks.stopInputHook()
        return { ok: true, message: '录制已停止' }
      case 'stream_tune':
        return this.cmdStreamTune(root)
      case 'stream_stop':
        await this.stopStreamAndLighting()
        return { ok: true, message: 'stream stopped' }
      case 'music_start':
        return this.cmdMusicStart(root)
      case 'music_stop':
        await this.stopStreamAndLighting()
        return { ok: true, message: '音乐律动已停止' }
      case 'music_status':
        return { ok: true, message: 'ok', ...this.music.buildStatus() }
      case 'gif_start':
        return this.cmdGifStart(root)
      case 'gif_update':
        return this.cmdGifUpdate(root)
      case 'gif_stop':
        await this.gif.stop()
        await this.stopStreamAndLighting()
        return { ok: true, message: 'GIF 灯效已停止' }
      case 'gif_status':
        return { ok: true, message: 'ok', ...this.gif.buildStatus() }
      case 'read_battery':
      case 'battery':
        return this.cmdReadBattery(root)
      default:
        return { ok: false, message: `unknown command: ${rawCmd}` }
    }
  }

  private buildStatus(root: Json): HostReply {
    const device = this.findDevice(str(root, 'deviceId'))
    const diagnostics = this.stream.diagnostics(str(root, 'deviceId') ?? undefined)
    const tuning = device ? device.lighting.diagnostics() : null
    return {
      ok: true,
      message: 'ok',
      ...diagnostics,
      ...(tuning
        ? {
            tuning: {
              pageDelayMs: tuning.pageDelayMs,
              paletteSize: tuning.paletteSize,
              fullFrameMode: tuning.fullFrameMode,
              brightnessPercent: tuning.brightnessPercent,
              lastFramePages: tuning.lastFramePages,
              lastFrameGroups: tuning.lastFrameGroups,
              lastFramePayloadBytes: tuning.lastFramePayloadBytes,
              lastFrameSendMs: tuning.lastFrameSendMs,
              isWired: tuning.isWired,
            },
          }
        : {}),
    }
  }

  // ---- colour parsing ---------------------------------------------------------
  /** legacy ParseColors(fillBlack): 0..ledCount-1 map, invalid entries skipped. */
  private parseColors(root: Json, fillBlack: boolean): Map<number, Rgb> {
    const map = new Map<number, Rgb>()
    if (fillBlack) {
      for (let i = 0; i < this.ledCount; i++) map.set(i, { ...BLACK })
    }
    const colors = asObject(root.colors)
    if (!colors) return map
    for (const [ledText, value] of Object.entries(colors)) {
      const led = /^\d+$/.test(ledText) ? Number.parseInt(ledText, 10) : Number.NaN
      if (!Number.isInteger(led) || led < 0 || led >= this.ledCount) continue
      if (typeof value !== 'string' || !value.trim()) continue
      const parsed = tryParseRgb(value)
      if (parsed) map.set(led, parsed)
    }
    return map
  }

  // ---- fixed lighting commands -------------------------------------------------
  private async cmdOff(root: Json): Promise<HostReply> {
    await this.stopProducers()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const result = await device.lighting.apply({ mode: 'off' })
    console.warn(`[s99-node] off -> ${result.success} ${result.message}`)
    return { ok: result.success, message: result.message || '已关闭灯效' }
  }

  private async cmdEffect(root: Json): Promise<HostReply> {
    await this.stopProducers()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const effectId = str(root, 'effectId') ?? '6'
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const speed = clampInt(int(root, 'speed', 50), 0, 100)
    const rainbow = bool(root, 'rainbow', false)
    // FunctionInfo [4]: 0 = forward, 1 = reverse; frontend "反向" maps to Direction.Right.
    const reverse = bool(root, 'direction', false)
    const color = parseColor(str(root, 'color'), { ...WHITE })
    const colors = new Map<number, Rgb>([[0, color]])
    const request: S99LightingRequest = {
      mode: 'effect',
      effectId,
      params: { rainbow: rainbow ? 1 : 0 },
      colors,
      brightness,
      speed,
      direction: reverse ? 'right' : 'left',
    }
    const result = await device.lighting.apply(request)
    console.warn(
      `[s99-node] effect ${effectId} bri=${brightness} spd=${speed} rainbow=${rainbow} direction=${reverse ? 1 : 0} color=${rgbHex(color)} -> ${result.success} ${result.message}`,
    )
    return { ok: result.success, message: result.message || `已应用灯效 ${effectId}` }
  }

  private async cmdStatic(root: Json): Promise<HostReply> {
    await this.stopProducers()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const color = parseColor(str(root, 'color'), { ...WHITE })
    const result = await device.lighting.apply({
      mode: 'static',
      effectId: 'static',
      colors: new Map<number, Rgb>([[0, color]]),
      brightness,
      speed: 50,
    })
    console.warn(`[s99-node] static color=${rgbHex(color)} bri=${brightness} -> ${result.success} ${result.message}`)
    return { ok: result.success, message: result.message || `已设置静态色 ${rgbHex(color)}` }
  }

  private async cmdPerKey(root: Json): Promise<HostReply> {
    await this.stopProducers()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const speed = clampInt(int(root, 'speed', 50), 0, 100)
    const colors = this.parseColors(root, true)
    const result = await device.lighting.apply({
      mode: 'static',
      effectId: 'perkey',
      colors,
      brightness,
      speed,
    })
    let lit = 0
    for (const color of colors.values()) if (color.r !== 0 || color.g !== 0 || color.b !== 0) lit++
    console.warn(`[s99-node] perkey keys=${colors.size} lit=${lit} -> ${result.success} ${result.message}`)
    return { ok: result.success, message: result.message || `已写入键盘逐键颜色（${lit} 键点亮）` }
  }

  // ---- settings / win lock / factory reset ------------------------------------
  private async cmdSettingsApply(root: Json): Promise<HostReply> {
    await this.stopProducers()
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const sleepUnits = clampInt(int(root, 'sleepUnits30s', 20), 0, 60)
    const sixKey = bool(root, 'sixKeyRollover', true)
    const smart = bool(root, 'smartSpeed', false)
    const polling = clampInt(int(root, 'pollingRate', 0), 0, 3)
    const mac = bool(root, 'macMode', false)
    const wasdRaw = root.wasdSwap
    const wasd = typeof wasdRaw === 'boolean' ? wasdRaw : null
    return this.withSendGate(async () => {
      try {
        await device.lighting.applySettingsEx(sleepUnits, sixKey, smart, polling, mac, wasd)
        console.warn(
          `[s99-node] settings_apply sleep=${sleepUnits} sixKey=${sixKey} smart=${smart} polling=${polling} mac=${mac} wasd=${wasd} -> ok`,
        )
        return { ok: true, message: '键盘设置已写入' }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] settings_apply failed: ${message}`)
        return { ok: false, message: `设置写入失败：${message}` }
      }
    })
  }

  private async cmdWinLock(root: Json): Promise<HostReply> {
    const enabled = bool(root, 'enabled', false)
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接，无法写入 Win 键锁定' }
    const written = await this.withSendGate(async () => {
      try {
        await device.lighting.setFunctionByte(21, enabled ? 1 : 0)
        return { ok: true as const, message: '' }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] win_lock_set write failed: ${message}`)
        return { ok: false as const, message: `Win 键锁定写入失败：${message}` }
      }
    })
    if (!written.ok) return { ok: false, message: written.message }
    // Host-side Win key hook (kit InputHooks) mirrors WinKeyBlocker; failure only warns.
    const hookOk = this.hooks.setWinLock(enabled)
    console.warn(`[s99-node] win_lock_set enabled=${enabled} keyboard=ok hook=${hookOk}`)
    if (!hookOk && enabled) {
      return { ok: true, message: 'Win 键锁定已写入键盘（主机钩子未能启用）' }
    }
    return { ok: true, message: enabled ? 'Win 键锁定已开启' : 'Win 键锁定已关闭' }
  }

  private async cmdFactoryReset(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    return this.withSendGate(async () => {
      try {
        await this.stopStreamAndLighting()
        // S99Lighting.restoreFactory writes cmd 13 and waits S99_FACTORY_RESET_SETTLE_MS.
        await device.lighting.restoreFactory()
        console.warn('[s99-node] factory_reset -> ok')
        return { ok: true, message: '已恢复出厂设置' }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] factory_reset error: ${message}`)
        return { ok: false, message: `恢复出厂设置失败：${message}` }
      }
    })
  }

  // ---- keymap ------------------------------------------------------------------
  private async cmdKeymapApply(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const layer = int(root, 'layer', 0)
    if (layer !== 0 && layer !== 1) {
      return { ok: false, message: 'S99 仅支持默认层与 Fn 层（layer 0/1）' }
    }
    const defaults = layer === 0 ? defaultTable(this.model) : defaultFnTable()
    return this.withSendGate(async () => {
      try {
        await this.stopStreamAndLighting()
        // Read the current layer first; never synthesize factory defaults on a read failure
        // (writing a defaults baseline would wipe the user's remaps and look like a dead keyboard).
        let table: Uint8Array
        try {
          table = await device.lighting.readKeymapLayer(layer)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          console.warn(`[s99-node] keymap_apply read baseline failed: ${message}`)
          return { ok: false, message: `读取当前键位失败，已取消写入：${message}` }
        }
        if (table.length !== 384) {
          return { ok: false, message: `读取当前键位失败：长度 ${table.length}` }
        }
        const next = new Uint8Array(table)

        let count = 0
        const bindingsRaw = root.bindings
        if (Array.isArray(bindingsRaw)) {
          for (const rawItem of bindingsRaw) {
            const item = asObject(rawItem)
            if (!item) continue
            const slot = slotForKey(this.model, str(item, 'key'), str(item, 'keyLabel'))
            if (slot === null || slot < 0 || slot >= 128) {
              console.warn(`[s99-node] keymap_apply ignored unknown key ${str(item, 'key')}/${str(item, 'keyLabel')}`)
              continue
            }
            const encoded = tryEncodeBinding(item)
            if (!encoded.ok) return { ok: false, message: encoded.error }
            next[slot * 3] = encoded.code[0]
            next[slot * 3 + 1] = encoded.code[1]
            next[slot * 3 + 2] = encoded.code[2]
            count++
          }
        }

        // resetKeys: restore the listed key labels to their factory slot code (frontend
        // "reset selected key" passes the label of the key being cleared).
        const resetRaw = root.resetKeys
        if (Array.isArray(resetRaw)) {
          let resetCount = 0
          for (const labelRaw of resetRaw) {
            if (typeof labelRaw !== 'string' || !labelRaw.trim()) continue
            const slot = slotForKey(this.model, null, labelRaw)
            if (slot === null || slot < 0 || slot >= 128) continue
            next[slot * 3] = defaults[slot * 3]
            next[slot * 3 + 1] = defaults[slot * 3 + 1]
            next[slot * 3 + 2] = defaults[slot * 3 + 2]
            resetCount++
          }
          if (resetCount > 0) count += resetCount
        }

        await device.lighting.writeKeymapLayer(layer, next)

        let macroWritten = false
        if (bool(root, 'forceMacros', false) && root.macros !== undefined) {
          const payload = encodeMacros(root.macros)
          await device.lighting.writeMacroTable(payload)
          macroWritten = true
          console.warn(`[s99-node] keymap_apply macros bytes=${payload.length}`)
        }
        const message = macroWritten
          ? `已写入键盘（层 ${layer}，${count} 项），宏表已发送（硬件未确认）`
          : `已写入键盘（层 ${layer}，${count} 项）`
        console.warn(`[s99-node] keymap_apply layer=${layer} bindings=${count} macros=${macroWritten}`)
        return { ok: true, message }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] keymap_apply error: ${message}`)
        return { ok: false, message: `键位写入失败：${message}` }
      }
    })
  }

  private async cmdKeymapRead(root: Json): Promise<HostReply> {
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

    return this.withSendGate(async () => {
      try {
        await this.stopStreamAndLighting()
        const result: Json[] = []
        for (const layer of uniqueLayers) {
          // readKeymapLayer throws on any failed page; layer 0 all-zero is rejected there too.
          const table = await device.lighting.readKeymapLayer(layer)
          const defaults = layer === 0 ? defaultTable(this.model) : defaultFnTable()
          result.push({
            layer,
            table: bytesToHex(table),
            slots: decodeSlots(this.model, table, defaults),
          })
        }
        console.warn(`[s99-node] keymap_read layers=${uniqueLayers.join(',')}`)
        return { ok: true, message: '已读取键盘键位', layers: result }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] keymap_read error: ${message}`)
        return { ok: false, message: `读取键盘键位失败：${message}` }
      }
    })
  }

  private async cmdReadState(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const includeKeymaps = bool(root, 'keymaps', true)
    return this.withSendGate(async () => {
      try {
        await this.stopStreamAndLighting()
        const info = await device.lighting.readFunctionInfo()
        if (info.length !== 48 || allZero(info)) {
          return { ok: false, message: '读取键盘功能信息失败（无回包）' }
        }
        const table = await device.lighting.readCustomTable()
        const extra: Json = {
          info: bytesToHex(info),
          customTable: bytesToHex(table),
          version: device.firmware || '',
          connection: device.connection === 'wired' ? 'usb' : 'wireless',
        }
        const readLayers: number[] = []
        if (includeKeymaps) {
          const layers: Json[] = []
          for (const layer of [0, 1]) {
            let layerTable: Uint8Array
            try {
              layerTable = await device.lighting.readKeymapLayer(layer)
            } catch (error) {
              console.warn(
                `[s99-node] read_state keymap layer=${layer} failed: ${error instanceof Error ? error.message : String(error)}`,
              )
              continue
            }
            if (layerTable.length !== 384 || allZero(layerTable)) continue
            const defaults = layer === 0 ? defaultTable(this.model) : defaultFnTable()
            layers.push({
              layer,
              table: bytesToHex(layerTable),
              slots: decodeSlots(this.model, layerTable, defaults),
            })
            readLayers.push(layer)
          }
          extra.layers = layers
          extra.keymapLayers = readLayers
        }
        console.warn(
          `[s99-node] read_state info=${info.length}B table=${table.length}B layers=${readLayers.join(',')}`,
        )
        return { ok: true, message: '已读取键盘状态', ...extra }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] read_state error: ${message}`)
        return { ok: false, message: `读取键盘状态失败：${message}` }
      }
    })
  }

  private async cmdRestoreLayer(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const layer = int(root, 'layer', 0)
    if (layer !== 0 && layer !== 1) {
      return { ok: false, message: 'S99 仅支持默认层与 Fn 层（layer 0/1）' }
    }
    const table = layer === 0 ? defaultTable(this.model) : defaultFnTable()
    return this.withSendGate(async () => {
      try {
        await this.stopStreamAndLighting()
        await device.lighting.writeKeymapLayer(layer, table)
        console.warn(`[s99-node] restore_layer layer=${layer} -> ok`)
        return { ok: true, message: layer === 0 ? '已恢复默认层出厂键位' : '已恢复 Fn 层出厂键位' }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] restore_layer error: ${message}`)
        return { ok: false, message: `重置本层失败：${message}` }
      }
    })
  }

  private async cmdRestoreKeymaps(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    return this.withSendGate(async () => {
      try {
        await this.stopStreamAndLighting()
        await device.lighting.writeKeymapLayer(0, defaultTable(this.model))
        await device.lighting.writeKeymapLayer(1, defaultFnTable())
        console.warn('[s99-node] restore_keymaps -> ok')
        return { ok: true, message: '已恢复全部键位出厂设置' }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[s99-node] restore_keymaps error: ${message}`)
        return { ok: false, message: `恢复全部键位失败：${message}` }
      }
    })
  }

  // ---- input recording ---------------------------------------------------------
  private async cmdRecordStart(root: Json): Promise<HostReply> {
    try {
      const parent = int(root, 'parentPid', 0)
      const ok = this.hooks.startInputHook(parent > 0 ? parent : 0)
      console.warn(`[s99-node] record_start ok=${ok}`)
      return ok
        ? { ok: true, message: '录制已开始' }
        : { ok: false, message: '无法安装全局输入钩子' }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[s99-node] record_start error: ${message}`)
      return { ok: false, message: `无法安装全局输入钩子：${message}` }
    }
  }

  // ---- stream tuning / battery ------------------------------------------------
  private cmdStreamTune(root: Json): HostReply {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const options: {
      pageDelayMs?: number
      paletteSize?: number
      brightnessPercent?: number
      fullFrameMode?: boolean
    } = {}
    if ('pageDelayMs' in root) {
      options.pageDelayMs = clampInt(int(root, 'pageDelayMs', device.lighting.pageDelayMs), 0, 30)
    }
    if ('paletteSize' in root) {
      options.paletteSize = clampInt(
        int(root, 'paletteSize', device.lighting.wirelessPaletteSize),
        0,
        32,
      )
    }
    if ('brightnessPercent' in root) {
      options.brightnessPercent = clampInt(
        int(root, 'brightnessPercent', device.lighting.brightnessPercent),
        0,
        100,
      )
    }
    if (typeof root.fullFrameMode === 'boolean') options.fullFrameMode = root.fullFrameMode
    device.lighting.setStreamTuning(options)
    const diag = device.lighting.diagnostics()
    return {
      ok: true,
      message: `已更新流式参数：页延时 ${diag.pageDelayMs}ms / 调色板 ${diag.paletteSize} 色`,
    }
  }

  private parseMusicConfig(root: Json): MusicConfig {
    const custom = asObject(root.customScheme)
    const customDbl = (name: string, fallback: number): number => {
      if (!custom) return fallback
      const value = custom[name]
      return typeof value === 'number' && Number.isFinite(value) ? value : fallback
    }
    const clampDbl = (value: number, min: number, max: number): number =>
      Math.max(min, Math.min(max, value))
    return {
      patternId: str(root, 'patternId') ?? 'm01',
      brightness: clampDbl(dbl(root, 'brightness', 100), 0, 100),
      speed: clampDbl(dbl(root, 'speed', 1.2), 0.25, 3),
      smooth: clampDbl(dbl(root, 'smooth', 0.1), 0.02, 0.3),
      gain: clampDbl(dbl(root, 'gain', 1), 0.2, 2.5),
      sensitivity: clampDbl(dbl(root, 'sensitivity', 1), 0.5, 2.5),
      chromatic: bool(root, 'chromatic', true),
      ocMode: bool(root, 'ocMode', false),
      schemeId: clampInt(int(root, 'schemeId', 0), 0, 8),
      customScheme: {
        hue0: clampDbl(customDbl('hue0', 0), 0, 360),
        hue1: clampDbl(customDbl('hue1', 1), 0, 360),
        sat: clampDbl(customDbl('sat', 1), 0.2, 1),
      },
      color: str(root, 'color') ?? '#E5E5E5',
    }
  }

  private parseGifConfig(root: Json, includeFrames: boolean): GifConfig {
    const leds: number[] = []
    if (Array.isArray(root.leds)) {
      if (root.leds.length > 256) throw new Error('GIF 灯位数量超出限制')
      for (const item of root.leds) {
        if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < 128) {
          leds.push(item)
        }
      }
    }
    const delays: number[] = []
    if (Array.isArray(root.delays)) {
      if (root.delays.length > 2000) throw new Error('GIF 帧时长数量超出限制')
      for (const item of root.delays) {
        if (typeof item === 'number' && Number.isFinite(item)) {
          delays.push(clampInt(Math.round(item), 0, 10000))
        }
      }
    }
    let frames: Array<Array<string | null>> | undefined
    if (includeFrames && Array.isArray(root.frames)) {
      if (root.frames.length > 2000) throw new Error('GIF 帧数量超出限制')
      frames = []
      for (const frame of root.frames) {
        if (!Array.isArray(frame)) {
          frames.push([])
          continue
        }
        if (frame.length > 256) throw new Error('GIF 单帧灯位数量超出限制')
        frames.push(
          frame.map((cell) =>
            typeof cell === 'string' && cell.length <= 16 ? cell : null,
          ),
        )
      }
    }
    return {
      gifId: str(root, 'gifId') ?? '',
      leds,
      frames,
      delays,
      brightness: clampInt(Math.round(dbl(root, 'brightness', 100)), 0, 100),
      speed: Math.max(0.25, Math.min(4, dbl(root, 'speed', 1))),
      loop: bool(root, 'loop', true),
      nativeTiming: bool(root, 'nativeTiming', true),
      frameMs: clampInt(int(root, 'frameMs', 80), 1, 5000),
      startFrame: clampInt(int(root, 'startFrame', 0), 0, 1999),
    }
  }

  private async cmdReadBattery(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    try {
      const power = await device.readBatteryNow()
      return {
        ok: true,
        message: power.responded ? 'ok' : '设备未响应电量查询',
        responded: power.responded,
        percent: power.percent,
        charging: power.charging,
        batteryPercent: power.percent,
      }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  }

  // ---- music -------------------------------------------------------------------
  private async cmdMusicStart(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseMusicConfig(root)
    const pattern = findMusicPattern(config.patternId)
    if (!pattern) return { ok: false, message: `不支持的音乐律动模式：${config.patternId}` }
    const wasRunning = this.music.running
    await this.stopOtherProducers(this.music)
    if (!wasRunning) this.stream.clear()
    device.lighting.setStreamTuning({
      // S99 0x12 streaming: both transports send the full 131-slot frame (8 pages, 393B).
      // 5 ms pageDelay yields StreamSink's ~80 ms wireless period (~12 fps, reference player default).
      pageDelayMs: pattern.pageDelayMs > 0 ? Math.min(pattern.pageDelayMs, 5) : 5,
      // MusicEngine already scales colors by MusicTuning brightness.
      brightnessPercent: 100,
    })
    const result = this.music.startOrUpdate(device.id, config)
    device.setWiredFramePeriod(this.music.wiredPeriodMs(device.id))
    console.warn(
      `[s99-node] music_start pattern=${config.patternId} ok=${result.ok} ${result.message}`,
    )
    return { ok: result.ok, message: result.message }
  }

  // ---- GIF ---------------------------------------------------------------------
  private async cmdGifStart(root: Json): Promise<HostReply> {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseGifConfig(root, true)
    if (!config.frames || config.frames.length === 0 || config.leds.length === 0) {
      return { ok: false, message: '没有可播放的 GIF 帧' }
    }
    await this.stopProducers()
    device.setWiredFramePeriod(null)
    device.lighting.setStreamTuning({ brightnessPercent: 100 })
    const result = this.gif.startOrUpdate(device.id, config, true)
    console.warn(
      `[s99-node] gif_start gif=${config.gifId} frames=${config.frames.length} ok=${result.ok} ${result.message}`,
    )
    return { ok: result.ok, message: result.message }
  }

  private async cmdGifUpdate(root: Json): Promise<HostReply> {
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

  // ---- serialization helper -----------------------------------------------------
  private withSendGate<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.sendGate
    let release!: () => void
    this.sendGate = new Promise<void>((resolve) => {
      release = resolve
    })
    return previous.then(async () => {
      try {
        return await task()
      } finally {
        release()
      }
    })
  }
}

export { S99_FACTORY_RESET_SETTLE_MS, sleep, quantizeBrightness, quantizeSpeedRaw }
export type { S99Response, S99Direction, S99Model, DecodedKeymapSlot }
export { S99_MODEL_FALLBACK_ID }
