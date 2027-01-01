/**
 * VGN S99 Node HID device layer: probe/identity, firmware + battery polling,
 * lighting state, FunctionInfo, custom table and static writes aligned with the
 * device S99 / web driver (static control, cmd 5/6/10/11/8/9/38/39/26).
 * Realtime music/GIF streaming uses streaming cmd 0x12:
 *  - both transports first write FunctionInfo mode 29 then mode 254 (reference S99
 *    sequence; preserving current brightness/speed/colour and [28] light switch);
 *  - both transports use the VGN S99 controller framing: incrementing requestCode +
 *    Stop-and-Wait ACK matched by the echoed requestCode, cmd 0xff = NACK;
 *  - 2.4G (PID 0x5088): reference player v1.1.0 settings — 131-slot table (393B), chunk 56,
 *    1 ms page gap, 350 ms ACK timeout, 1200 ms cooldown, 1300 ms cmd 26 probe,
 *    2..5 s degraded backoff;
 *  - wired (PID 0x5055): same 131-slot table (393B) so numpad/side keys light too,
 *    5 pages of 56/56/56/56/31 bytes with no extra inter-page gap, continuous
 *    frame pushes (no idle keepalive), no cmd 0x13 end command.
 */
import {
  enumerateHidInterfaces,
  hidIdentityHash,
  HidConnection,
  type HidInterfaceInfo,
} from '../../../kit/node/hid-native'
import { BLACK, WHITE, type Rgb } from '../../../kit/shared/color'
import {
  S99_BATTERY_FAILURE_LIMIT,
  S99_BATTERY_POLL_INTERVAL_MS,
  S99_CUSTOM_TABLE_LENGTH,
  S99_FACTORY_RESET_SETTLE_MS,
  S99_FUNCTION_INFO_LENGTH,
  S99_LED_COUNT,
  S99_USAGE,
  S99_USAGE_PAGE,
  S99_VENDOR_ID,
  S99_WIRED_PRODUCT_ID,
  S99_WIRELESS_PRODUCT_ID,
  S99_CMD_READ_CUSTOM_TABLE,
  S99_CMD_READ_KEYMAP_DEFAULT,
  S99_CMD_READ_KEYMAP_FN,
  S99_CMD_WRITE_KEYMAP_DEFAULT,
  S99_CMD_WRITE_KEYMAP_FN,
  S99_WIRELESS_BLOCK_LENGTH,
  S99_STREAM_SLOT_COUNT,
  S99_STREAM_TABLE_LENGTH,
  S99_EVISION_CHUNK_BYTES,
  S99_EVISION_WIRED_GAP_MS,
  S99_EVISION_WIRELESS_GAP_MS,
  S99_COMMAND_INTERFACE_PATH_HINT,
  sleep,
  S99Protocol,
  quantizeBrightness,
  quantizeSpeedRaw,
  resolveS99WiredOcPeriodMs,
  type Json,
  type S99PowerResult,
} from './s99-protocol'
import {
  S99_KEYMAP_SLOT_COUNT,
  S99_KEYMAP_TABLE_LENGTH,
  defaultFnTable,
  defaultTable,
} from './s99-keymap'

export interface S99ModelKey {
  code: string
  label: string
  x: number
  y: number
  w: number
  h: number
  ledIndex?: number
  hidUsage?: number
  layer?: string
}

export interface S99Model {
  id: string
  displayName: string
  wiredVid: string
  wiredPid: string
  wirelessVid: string
  wirelessPid: string
  layoutWidth?: number
  layoutHeight?: number
  ledCount: number
  keys: S99ModelKey[]
}

export interface DeviceSnapshot {
  id: string
  name: string
  model: string
  kind: string
  connection: 'wired' | 'wireless' | 'unknown'
  connected: boolean
  ledCount: number
  firmware: string
  batteryPercent: number | null
  charging: boolean
}

// ---------------------------------------------------------------------------
// Lighting metadata — device legacy driver lighting data (S99): Id is the firmware mode
// number; capability flags mirror the device isDisable* flags.
// ---------------------------------------------------------------------------
interface ModeMeta {
  id: string
  name: string
  raw: number
  speed: boolean
  color: boolean
  chroma: boolean
  direction: boolean
}

const MODE_TABLE: readonly ModeMeta[] = [
  { id: '6', name: '常亮', raw: 6, speed: false, color: true, chroma: true, direction: false },
  { id: '1', name: '随波逐流', raw: 1, speed: true, color: true, chroma: true, direction: true },
  { id: '2', name: '彩云纷飞', raw: 2, speed: true, color: true, chroma: true, direction: true },
  { id: '3', name: '峰回路转', raw: 3, speed: true, color: true, chroma: true, direction: true },
  { id: '4', name: '光之审判', raw: 4, speed: true, color: false, chroma: false, direction: false },
  { id: '5', name: '呼吸', raw: 5, speed: true, color: true, chroma: true, direction: false },
  { id: '7', name: '踏雪无痕', raw: 7, speed: true, color: true, chroma: true, direction: false },
  { id: '8', name: '泛起涟漪', raw: 8, speed: true, color: true, chroma: true, direction: false },
  { id: '9', name: '奔逸绝尘', raw: 9, speed: true, color: true, chroma: true, direction: false },
  { id: '10', name: '暗流涌动', raw: 10, speed: true, color: true, chroma: true, direction: false },
  { id: '11', name: '百花争艳', raw: 11, speed: true, color: false, chroma: false, direction: false },
  { id: '12', name: '流星赶月', raw: 12, speed: true, color: false, chroma: false, direction: false },
  { id: '13', name: '大鹏展翅', raw: 13, speed: true, color: true, chroma: true, direction: false },
  { id: '14', name: '川流不息', raw: 14, speed: true, color: true, chroma: true, direction: false },
  { id: '15', name: '落雨纷纷', raw: 15, speed: true, color: true, chroma: true, direction: false },
  { id: '16', name: '左右逢源', raw: 16, speed: false, color: true, chroma: true, direction: false },
  { id: '17', name: '众志成城', raw: 17, speed: false, color: false, chroma: false, direction: false },
  { id: '18', name: '速度激情', raw: 18, speed: false, color: false, chroma: false, direction: false },
  { id: '19', name: '自定义', raw: 19, speed: false, color: true, chroma: false, direction: false },
]

function modeFor(effectId: string | null | undefined): ModeMeta | null {
  if (effectId === 'static') return MODE_TABLE.find((m) => m.raw === 6) ?? null
  if (effectId === 'perkey') return MODE_TABLE.find((m) => m.raw === 19) ?? null
  const byId = MODE_TABLE.find((m) => m.id === effectId)
  if (byId) return byId
  if (effectId && /^\d+$/.test(effectId)) {
    const raw = Number.parseInt(effectId, 10)
    return MODE_TABLE.find((m) => m.raw === raw) ?? null
  }
  return null
}

function rawModeFor(effectId: string | null | undefined): number {
  return modeFor(effectId)?.raw ?? 6
}

function allZero(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return false
  return true
}

function anyNonZero(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return true
  return false
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

/** reference player streaming health: 1200ms first-timeout cooldown, 2..5s degraded backoff. */
const STREAM_TIMEOUT_COOLDOWN_MS = 1200
const STREAM_BACKOFF_MIN_MS = 2000
const STREAM_BACKOFF_MAX_MS = 5000
/** Raw firmware mode for "音乐律动" selected in 参照客户端 before engine start. */
const STREAM_MUSIC_MODE_RAW = 29
/** Let the firmware finish switching modes before the next cmd 6 / first 0x12 page. */
const STREAM_MODE_SETTLE_MS = 80

// ---------------------------------------------------------------------------
// Lighting state / operations
// ---------------------------------------------------------------------------
export type S99LightingMode = 'off' | 'static' | 'effect'
export type S99Direction = 'none' | 'left' | 'right'

export interface S99LightingRequest {
  mode: S99LightingMode
  effectId?: string | null
  /** LED index -> Rgb. legacy Dictionary order is preserved (first color is the primary tint). */
  colors?: Map<number, Rgb>
  brightness?: number
  speed?: number
  direction?: S99Direction
  params?: Record<string, number>
}

export interface S99LightingState {
  mode: S99LightingMode
  effectId: string | null
  params: Record<string, number>
  colors: Map<number, Rgb>
  brightness: number
  speed: number
  direction: S99Direction
}

export interface S99Tuning {
  pageDelayMs: number
  paletteSize: number
  fullFrameMode: boolean
  brightnessPercent: number
}

export interface S99StreamDiagnostics {
  pageDelayMs: number
  paletteSize: number
  fullFrameMode: boolean
  brightnessPercent: number
  lastFramePages: number
  lastFrameGroups: number
  lastFramePayloadBytes: number
  lastFrameSendMs: number
  isWired: boolean
}

export interface S99OperationResult {
  success: boolean
  message: string
}


/**
 * Static lighting operations aligned with device static control. All public
 * operations serialize through `withGate`
 * (legacy SemaphoreSlim(1,1)); ShowFrame/StopStream/Apply/FunctionInfo never overlap.
 */
export class S99Lighting {
  private gate: Promise<void> = Promise.resolve()
  private info: Uint8Array = new Uint8Array(S99_FUNCTION_INFO_LENGTH)
  private infoLoaded = false
  private streamPrepared = false
  private streamBrightness = 100
  private state: S99LightingState = {
    mode: 'static',
    effectId: '1',
    params: {},
    colors: new Map(),
    brightness: 100,
    speed: 50,
    direction: 'none',
  }
  private lastFrameSendMs = 0
  private lastPayloadBytes = 0
  /** Bumped by Apply/StopStream so a frame that entered ShowFrame before the stop
   * can detect the cancellation after acquiring the gate and skip the send. */
  private streamEpoch = 0
  private disposed = false
  // streaming health state (reference player Stop-and-Wait backpressure / cooldown).
  private streamCooldownUntil = 0
  private streamBackoffMs = STREAM_BACKOFF_MIN_MS
  private streamConsecutiveTimeouts = 0
  private streamProbeFailures = 0
  private streamNeedProbe = false
  private lastFrameTable: Uint8Array | null = null

  // IStreamTuning
  pageDelayMs = 5
  fullFrameMode = true
  wirelessPaletteSize = 0
  lastFramePages = 1
  lastFrameGroups = 0

  constructor(private readonly protocol: S99Protocol) {
    this.initDefaultInfo()
  }

  get wireless(): boolean {
    return this.protocol.wireless
  }

  get ledCount(): number {
    return S99_LED_COUNT
  }

  get lastFramePayloadBytes(): number {
    return this.lastPayloadBytes
  }

  get lastFrameSentAtMs(): number {
    return this.lastFrameSendMs
  }

  set brightnessPercent(value: number) {
    this.streamBrightness = Math.max(0, Math.min(100, Math.round(value)))
  }

  get brightnessPercent(): number {
    return this.streamBrightness
  }

  // ---- serialization -------------------------------------------------------
  private withGate<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.gate
    let release!: () => void
    this.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    return previous.then(async () => {
      try {
        if (this.disposed) throw new Error('S99 lighting was disposed')
        return await task()
      } finally {
        release()
      }
    })
  }

  // ---- function info helpers ----------------------------------------------
  private initDefaultInfo(): void {
    const info = new Uint8Array(S99_FUNCTION_INFO_LENGTH)
    info[1] = 6 // 常亮
    info[2] = 4 // 亮度 4 档
    info[3] = 2 // 速度原始档
    info[4] = 0 // 左→右
    info[5] = 0 // 炫彩关
    info[6] = 0xff
    info[7] = 0x33
    info[8] = 0x66
    info[9] = 0
    info[10] = 0xff
    info[11] = 0x33
    info[12] = 0x66
    info[13] = 0x58
    info[14] = 0x02 // 600s = 10 分钟
    info[20] = 0 // 6 键无冲开
    info[21] = 0 // Win 锁关
    info[22] = 0 // 1000Hz
    info[27] = 0 // Windows
    info[28] = 0 // 灯效开
    info[33] = 0 // Smart Speed X 关
    this.info = info
  }

  private writeColor(offset: number, color: Rgb): void {
    this.info[offset] = color.r
    this.info[offset + 1] = color.g
    this.info[offset + 2] = color.b
  }

  private async tryReadInfo(): Promise<boolean> {
    try {
      const read = await this.protocol.readFunctionInfo()
      if (read.length !== S99_FUNCTION_INFO_LENGTH || allZero(read)) return false
      this.info = read
      // Some firmware read back raw brightness 0..4; keep as-is (all-zero already treated as failure).
      this.infoLoaded = true
      return true
    } catch {
      return false
    }
  }

  private async ensureInfo(): Promise<void> {
    if (this.infoLoaded) return
    if (!(await this.tryReadInfo())) {
      throw new Error('无法读取键盘功能信息，已取消写入以保护键盘现有设置')
    }
  }

  /** Read cmd 5 back and require the fields we just wrote to match. */
  private async verifyFunctionInfo(expected: Array<[number, number]>, action: string): Promise<void> {
    const read = await this.protocol.readFunctionInfo()
    if (read.length !== S99_FUNCTION_INFO_LENGTH) {
      throw new Error(`${action}后读回功能信息失败（长度 ${read.length}）`)
    }
    for (const [offset, value] of expected) {
      if (read[offset] !== (value & 0xff)) {
        throw new Error(
          `${action}后读回不一致：字节[${offset}] 期望 0x${value.toString(16).padStart(2, '0')}，实际 0x${read[offset].toString(16).padStart(2, '0')}`,
        )
      }
    }
    this.info = read
    this.infoLoaded = true
  }

  /** Read a 384B table back (cmd 10/8/38) and compare the transferable bytes. */
  private async verifyTable(readCmd: number, expected: Uint8Array, action: string): Promise<void> {
    const read = await this.protocol.readBlock(readCmd, S99_CUSTOM_TABLE_LENGTH)
    const length = this.protocol.wireless
      ? Math.min(expected.length, S99_WIRELESS_BLOCK_LENGTH)
      : Math.min(expected.length, S99_CUSTOM_TABLE_LENGTH)
    for (let i = 0; i < length; i++) {
      if (read[i] !== expected[i]) {
        throw new Error(
          `${action}后读回不一致：偏移 ${i} 期望 0x${expected[i].toString(16).padStart(2, '0')}，实际 0x${read[i].toString(16).padStart(2, '0')}`,
        )
      }
    }
  }

  /** 连接后主动读一次功能信息；失败不落默认值，避免后续写回未知字段。 */
  async initialize(): Promise<boolean> {
    return this.withGate(async () => this.tryReadInfo())
  }

  // ---- stream teardown -----------------------------------------------------
  private resetStreamHealth(): void {
    this.streamCooldownUntil = 0
    this.streamBackoffMs = STREAM_BACKOFF_MIN_MS
    this.streamConsecutiveTimeouts = 0
    this.streamProbeFailures = 0
    this.streamNeedProbe = false
    this.lastFrameTable = null
  }

  private registerStreamFailure(error: unknown): void {
    const name = error instanceof Error ? error.name : ''
    const message = error instanceof Error ? error.message : String(error)
    const now = Date.now()
    let degraded = false
    if (name === 'S99EvisionRejectedError') {
      // NACK: receiver rejected the frame (sleeping / busy) -> degraded backoff 2..5s.
      const wait = this.streamBackoffMs
      this.streamBackoffMs = Math.min(STREAM_BACKOFF_MAX_MS, Math.round(this.streamBackoffMs * 1.5))
      this.streamCooldownUntil = now + wait
      this.streamConsecutiveTimeouts = 0
      degraded = true
    } else if (name === 'S99EvisionTimeoutError') {
      // First timeout: 1200ms cooldown for the receiver's ~1018ms RF timeout; second
      // consecutive timeout escalates to degraded backoff (2..5s).
      this.streamConsecutiveTimeouts++
      if (this.streamConsecutiveTimeouts >= 2) {
        const wait = this.streamBackoffMs
        this.streamBackoffMs = Math.min(STREAM_BACKOFF_MAX_MS, Math.round(this.streamBackoffMs * 1.5))
        this.streamCooldownUntil = now + wait
        degraded = true
      } else {
        this.streamCooldownUntil = now + STREAM_TIMEOUT_COOLDOWN_MS
      }
    } else {
      this.streamCooldownUntil = now + STREAM_TIMEOUT_COOLDOWN_MS
      degraded = true
    }
    // The wireless 2.4G link may disappear behind a stale handle and needs a cmd 26
    // probe; wired USB direct mode can simply retry after the cooldown.
    // Keep streamPrepared after a single timeout (mode 254 was already
    // written; rewriting cmd 6 immediately raced the mode switch), but force a fresh
    // mode-254 prepare once we enter degraded backoff so recovery still works after
    // sleep/reconnect or a firmware mode change.
    this.streamNeedProbe = this.protocol.wireless
    if (!this.streamPrepared || degraded) {
      this.streamPrepared = false
    }
    this.lastFrameTable = null
    console.warn(
      `[s99-node] stream failure: ${message}; cooldown=${Math.max(0, this.streamCooldownUntil - now)}ms`,
    )
  }

  /** Cached static/effect mode to restore after leaving mode 29/254. */
  private cachedLightingMode(): number {
    if (this.state.mode === 'off') return 20
    if (this.state.effectId === 'perkey') return 19
    if (this.state.mode === 'static') return 6
    if (this.state.effectId) return rawModeFor(this.state.effectId)
    return 6
  }

  /**
   * Must be called with the gate held. End the streaming push and repair the
   * mode-254 cache so later static writes never persist 254. On wired the reference
   * S99 controller and reference player send no 0x13; stopStream restores the cached
   * lighting mode via cmd 6 directly, while callers that write FunctionInfo
   * themselves pass restoreHardware=false to avoid a duplicate cmd 6.
   */
  private async endStreamIfActive(restoreHardware = false): Promise<void> {
    const wasStreaming = this.streamPrepared
    if (this.info[1] === 254 || this.info[1] === STREAM_MUSIC_MODE_RAW) {
      this.info[1] = this.cachedLightingMode()
    }
    if (restoreHardware && wasStreaming) {
      try {
        await this.protocol.writeFunctionInfo(this.info)
      } catch (error) {
        console.warn(
          `[s99-node] stream stop mode restore failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    this.streamPrepared = false
    this.resetStreamHealth()
  }

  /** Explicitly stop realtime output: ends the stream and restores the cached lighting mode. */
  async stopStream(): Promise<void> {
    this.streamEpoch++
    await this.withGate(async () => {
      try {
        await this.endStreamIfActive(true)
      } catch {
        // best effort
      }
    })
  }

  // ---- fixed lighting apply (S99Lighting.ApplyAsync) -----------------------
  async apply(request: S99LightingRequest): Promise<S99OperationResult> {
    this.streamEpoch++
    return this.withGate(async () => {
      try {
        await this.endStreamIfActive()
        await this.ensureInfo()

        const colors = request.colors ?? new Map<number, Rgb>()
        let color: Rgb = WHITE
        for (const c of colors.values()) {
          color = c
          break
        }
        const brightness = Math.max(0, Math.min(100, Math.round(request.brightness ?? 100)))
        const speed = Math.max(0, Math.min(100, Math.round(request.speed ?? 50)))
        const direction: S99Direction = request.direction ?? 'none'
        const params = request.params ?? {}

        if (request.mode === 'off') {
          // Device closedLighting only writes mode 20; leave the [28] light switch alone.
          this.info[1] = 20
          await this.protocol.writeFunctionInfo(this.info)
          await this.verifyFunctionInfo([[1, 20]], '关闭灯效')
          this.state = {
            mode: 'off',
            effectId: null,
            params: {},
            colors: new Map(colors),
            brightness,
            speed,
            direction,
          }
          return { success: true, message: '' }
        }

        if (request.effectId === 'perkey' || (request.mode === 'static' && colors.size > 1)) {
          const table = new Uint8Array(S99_CUSTOM_TABLE_LENGTH)
          for (const [led, c] of colors) {
            if (led < 0 || led >= S99_LED_COUNT) continue
            table[led * 3] = c.r
            table[led * 3 + 1] = c.g
            table[led * 3 + 2] = c.b
          }
          await this.protocol.writeCustomTable(table, false)
          this.info[1] = 19 // 自定义
          this.info[5] = 0 // 炫彩关
          this.info[2] = quantizeBrightness(brightness)
          await this.protocol.writeFunctionInfo(this.info)
          await this.verifyFunctionInfo(
            [[1, 19], [5, 0], [2, this.info[2]]],
            '逐键灯效',
          )
          await this.verifyTable(S99_CMD_READ_CUSTOM_TABLE, table, '逐键灯效')
          this.state = {
            mode: 'static',
            effectId: 'perkey',
            params: { ...params },
            colors: new Map(colors),
            brightness,
            speed,
            direction,
          }
          return { success: true, message: '' }
        }

        if (request.mode === 'static') {
          this.info[1] = 6 // 常亮
          this.info[2] = quantizeBrightness(brightness)
          this.info[5] = 0 // 单色
          this.writeColor(6, color) // device only touches [6..8] primary theme color
          await this.protocol.writeFunctionInfo(this.info)
          await this.verifyFunctionInfo(
            [[1, 6], [2, this.info[2]], [5, 0], [6, color.r], [7, color.g], [8, color.b]],
            '静态灯效',
          )
          this.state = {
            mode: 'static',
            effectId: 'static',
            params: { ...params },
            colors: new Map(colors),
            brightness,
            speed,
            direction,
          }
          return { success: true, message: '' }
        }

        const effectId = request.effectId ?? '6'
        const meta = modeFor(effectId)
        if (!meta) {
          return { success: false, message: `不支持的灯效：${String(effectId)}` }
        }
        const mode = meta.raw
        const rainbowRequested = (params.rainbow ?? 0) > 0.5
        const rainbow = rainbowRequested && meta?.chroma === true
        this.info[1] = mode
        this.info[2] = quantizeBrightness(brightness)
        // Only write fields the current mode supports; keep firmware values for unsupported ones.
        if (meta?.speed === true) this.info[3] = quantizeSpeedRaw(speed)
        if (meta?.direction === true) this.info[4] = direction === 'right' ? 1 : 0
        if (meta?.chroma === true) this.info[5] = rainbow ? 1 : 0
        if (meta?.color === true && !rainbow) this.writeColor(6, color)
        await this.protocol.writeFunctionInfo(this.info)
        const expected: Array<[number, number]> = [[1, mode], [2, this.info[2]]]
        if (meta?.speed === true) expected.push([3, this.info[3]])
        if (meta?.direction === true) expected.push([4, this.info[4]])
        if (meta?.chroma === true) expected.push([5, this.info[5]])
        if (meta?.color === true && !rainbow) {
          expected.push([6, color.r], [7, color.g], [8, color.b])
        }
        await this.verifyFunctionInfo(expected, `灯效 ${effectId}`)
        this.state = {
          mode: 'effect',
          effectId,
          params: { ...params },
          colors: new Map(colors),
          brightness,
          speed,
          direction,
        }
        return { success: true, message: '' }
      } catch (error) {
        return { success: false, message: error instanceof Error ? error.message : String(error) }
      }
    })
  }

  // ---- realtime frames (streaming 0x12/0x13) ----------------------------------
  /**
   * streaming realtime output for S99:
   *  - first frame on both transports mirrors reference S99: cmd 6 mode 29 (preserving
   *    current brightness/speed/colour, chroma off) -> settle -> cmd 6 mode 254 ->
   *    settle; on 2.4G this also satisfies reference player's pre-set mode 254 requirement;
   *  - 2.4G: reference player v1.1.0 path — 131-slot RGB888 table (393B), chunk 56,
   *    1 ms gap, 350 ms ACK timeout, incrementing requestCode + Stop-and-Wait ACK;
   *    link recovery uses the 1300 ms cmd 26 probe and 2..5 s degraded backoff;
   *  - wired: reference client S99 0x12 controller transport, full 131-slot RGB888 table
   *    (393B, 8 pages) so numpad/side LEDs 96..111 are included, continuous frame
   *    pushes with no extra inter-page gap and no keepalive;
   *  - 2.4G skips identical consecutive frames (reference player idle-sleep behaviour);
   *    wired resends identical frames like the reference controller does;
   *  - NACK/timeout aborts the rest of the frame and enters cooldown/backoff (wireless
   *    also probes cmd 26 before retrying); packets are never replayed.
   */
  async showFrame(colors: Map<number, Rgb>): Promise<void> {
    const epoch = this.streamEpoch
    return this.withGate(async () => {
      if (this.disposed) throw new Error('S99 lighting was disposed')
      if (epoch !== this.streamEpoch) return
      const now = Date.now()
      if (now < this.streamCooldownUntil) {
        throw new Error(
          `S99 实时灯效冷却中，约 ${Math.ceil((this.streamCooldownUntil - now) / 100) / 10}s 后重试`,
        )
      }
      if (this.protocol.wireless && this.streamNeedProbe) {
        let responded = false
        try {
          responded = await this.protocol.probeWirelessLink()
        } catch {
          responded = false
        }
        if (!responded) {
          this.streamProbeFailures++
          const wait = this.streamBackoffMs
          this.streamBackoffMs = Math.min(STREAM_BACKOFF_MAX_MS, Math.round(this.streamBackoffMs * 1.5))
          this.streamCooldownUntil = Date.now() + wait
          this.streamPrepared = false
          this.lastFrameTable = null
          throw new Error(`S99 2.4G 实时灯效探活无响应（连续 ${this.streamProbeFailures} 次），已退避`)
        }
        this.streamNeedProbe = false
        this.streamProbeFailures = 0
      }

      if (!this.streamPrepared) {
        try {
          await this.ensureInfo()
          // 参照 S99 sequence (wired capture + patched wireless UI): selecting 音乐律动
          // writes cmd 6 mode 29 with the current FunctionInfo fields, then engine
          // start writes mode 254. Preserve brightness/speed/colour; clear chroma.
          // On 2.4G this also satisfies reference player's pre-set mode 254 requirement.
          const restoreMode = this.cachedLightingMode()
          this.info[1] = STREAM_MUSIC_MODE_RAW
          this.info[5] = 0
          await this.protocol.writeFunctionInfo(this.info)
          await sleep(STREAM_MODE_SETTLE_MS)
          this.info[1] = 254 // streaming / application control
          try {
            await this.protocol.writeFunctionInfo(this.info)
          } catch (error) {
            // Do not leave the keyboard parked in mode 29 if the 254 step fails.
            this.info[1] = restoreMode
            try {
              await this.protocol.writeFunctionInfo(this.info)
            } catch {
              // best effort restore
            }
            throw error
          }
          await sleep(STREAM_MODE_SETTLE_MS)
          this.streamPrepared = true
        } catch (error) {
          this.registerStreamFailure(error)
          throw error
        }
      }

      const wireless = this.protocol.wireless
      // Both transports use S99's 131-slot RGB888 table; slot N addresses firmware
      // LED index N (S99 keys use 0..111 incl. numpad 96..111).
      const table = new Uint8Array(S99_STREAM_TABLE_LENGTH)
      const scale = Math.max(0, Math.min(100, this.streamBrightness)) / 100
      for (const [led, c] of colors) {
        if (led < 0 || led >= S99_STREAM_SLOT_COUNT) continue
        const slot = led
        const offset = slot * 3
        table[offset] = scale >= 0.999 ? clampByte(c.r) : clampByte(c.r * scale)
        table[offset + 1] = scale >= 0.999 ? clampByte(c.g) : clampByte(c.g * scale)
        table[offset + 2] = scale >= 0.999 ? clampByte(c.b) : clampByte(c.b * scale)
      }

      // 2.4G same-frame dedupe matches reference player's idle-sleep behaviour. Wired mirrors
      // the reference controller: every tick pushes the full 8-page frame (no keepalive).
      if (wireless && this.lastFrameTable && sameBytes(this.lastFrameTable, table)) return

      const started = performance.now()
      try {
        await this.protocol.sendEvisionColors(
          table,
          S99_EVISION_CHUNK_BYTES,
          wireless ? S99_EVISION_WIRELESS_GAP_MS : S99_EVISION_WIRED_GAP_MS,
        )
      } catch (error) {
        this.registerStreamFailure(error)
        throw error
      }
      this.streamBackoffMs = STREAM_BACKOFF_MIN_MS
      this.streamConsecutiveTimeouts = 0
      this.streamProbeFailures = 0
      this.streamNeedProbe = false
      this.lastFrameTable = Uint8Array.from(table)
      this.lastFrameSendMs = Math.round(performance.now() - started)
      this.lastFramePages = Math.ceil(table.length / S99_EVISION_CHUNK_BYTES)
      this.lastPayloadBytes = table.length
    })
  }

  // ---- readbacks -----------------------------------------------------------
  /** Read back FunctionInfo (cmd 5) and refresh the cache. */
  async readFunctionInfo(): Promise<Uint8Array> {
    return this.withGate(async () => {
      const read = await this.protocol.readFunctionInfo()
      if (read.length === S99_FUNCTION_INFO_LENGTH && anyNonZero(read)) {
        this.info = read
        this.infoLoaded = true
      }
      return read
    })
  }

  /** Read back the custom colour table (cmd 10, 384B). */
  async readCustomTable(): Promise<Uint8Array> {
    return this.withGate(async () => this.protocol.readBlock(S99_CMD_READ_CUSTOM_TABLE, S99_CUSTOM_TABLE_LENGTH))
  }

  // ---- settings (FunctionInfo fields) --------------------------------------
  async applySettingsEx(
    sleepUnits30s: number,
    sixKeyRollover: boolean,
    smartSpeed: boolean,
    pollingRate: number,
    macMode: boolean,
    wasdSwap: boolean | null,
  ): Promise<void> {
    await this.withGate(async () => {
      await this.endStreamIfActive()
      await this.ensureInfo()
      if (sleepUnits30s <= 0) {
        this.info[13] = 0xff
        this.info[14] = 0xff // never sleep
      } else {
        const seconds = Math.max(0, Math.min(0xfffe, sleepUnits30s * 30))
        this.info[13] = seconds & 0xff
        this.info[14] = (seconds >> 8) & 0xff
      }
      this.info[20] = sixKeyRollover ? 0 : 1
      this.info[33] = smartSpeed ? 1 : 0
      this.info[22] = Math.max(0, Math.min(3, pollingRate))
      this.info[27] = macMode ? 1 : 0
      if (wasdSwap !== null) this.info[19] = wasdSwap ? 1 : 0
      await this.protocol.writeFunctionInfo(this.info)
      const expected: Array<[number, number]> = [
        [13, this.info[13]],
        [14, this.info[14]],
        [20, this.info[20]],
        [33, this.info[33]],
        [22, this.info[22]],
        [27, this.info[27]],
      ]
      if (wasdSwap !== null) expected.push([19, this.info[19]])
      await this.verifyFunctionInfo(expected, '键盘设置')
    })
  }

  /** Write one FunctionInfo byte (e.g. Win lock [21]); validates offset 0..47. */
  async setFunctionByte(offset: number, value: number): Promise<void> {
    if (offset < 0 || offset >= S99_FUNCTION_INFO_LENGTH) {
      throw new RangeError(`FunctionInfo offset out of range: ${offset}`)
    }
    await this.withGate(async () => {
      await this.endStreamIfActive()
      await this.ensureInfo()
      this.info[offset] = value & 0xff
      await this.protocol.writeFunctionInfo(this.info)
      await this.verifyFunctionInfo([[offset, this.info[offset]]], `功能字节 ${offset}`)
    })
  }

  // ---- keymap/block helpers (used by host under its own _sendGate) ---------
  /** Read one keymap layer table (cmd 8 = default, cmd 38 = Fn). */
  async readKeymapLayer(layer: number): Promise<Uint8Array> {
    const cmd = layer === 0 ? S99_CMD_READ_KEYMAP_DEFAULT : S99_CMD_READ_KEYMAP_FN
    const table = await this.protocol.readBlock(cmd, S99_KEYMAP_TABLE_LENGTH)
    // Fn layer may legitimately be all-zero (empty). The default layer must not be.
    if (layer === 0 && allZero(table)) {
      throw new Error('读取默认层键位失败（返回全零表）')
    }
    return table
  }

  async writeKeymapLayer(layer: number, table: Uint8Array): Promise<void> {
    const cmd = layer === 0 ? S99_CMD_WRITE_KEYMAP_DEFAULT : S99_CMD_WRITE_KEYMAP_FN
    const readCmd = layer === 0 ? S99_CMD_READ_KEYMAP_DEFAULT : S99_CMD_READ_KEYMAP_FN
    await this.protocol.writeBlock(cmd, table)
    await this.verifyTable(readCmd, table, layer === 0 ? '默认层键位' : 'Fn 层键位')
  }

  async writeMacroTable(payload: Uint8Array): Promise<void> {
    await this.protocol.writeMacro(payload)
  }

  async writeCustomTableForPerKey(table: Uint8Array): Promise<void> {
    await this.protocol.writeCustomTable(table, false)
  }

  async readPower(): Promise<S99PowerResult> {
    return this.protocol.readPower()
  }

  async restoreFactory(): Promise<void> {
    await this.withGate(async () => {
      await this.endStreamIfActive()
      await this.protocol.restoreFactory()
      await sleep(S99_FACTORY_RESET_SETTLE_MS)
      // Fresh legacy driver factoryDataReset follow-up: cmd5, 100ms, cmd10, 100ms, cmd8+cmd38, 100ms.
      // Failures stay non-fatal; the next write/read will refresh or refuse without a valid read.
      this.infoLoaded = false
      try {
        await this.tryReadInfo()
      } catch {}
      await sleep(100)
      try {
        await this.protocol.readBlock(S99_CMD_READ_CUSTOM_TABLE, S99_CUSTOM_TABLE_LENGTH)
      } catch {}
      await sleep(100)
      try {
        await this.protocol.readBlock(S99_CMD_READ_KEYMAP_DEFAULT, S99_KEYMAP_TABLE_LENGTH)
        await this.protocol.readBlock(S99_CMD_READ_KEYMAP_FN, S99_KEYMAP_TABLE_LENGTH)
      } catch {}
      await sleep(100)
    })
  }

  // ---- stream tuning / diagnostics -----------------------------------------
  setStreamTuning(options: {
    pageDelayMs?: number
    paletteSize?: number
    brightnessPercent?: number
    fullFrameMode?: boolean
  }): void {
    if (options.pageDelayMs !== undefined) this.pageDelayMs = Math.max(0, Math.min(30, Math.round(options.pageDelayMs)))
    if (options.paletteSize !== undefined) this.wirelessPaletteSize = Math.max(0, Math.min(32, Math.round(options.paletteSize)))
    if (options.brightnessPercent !== undefined) this.brightnessPercent = options.brightnessPercent
    if (options.fullFrameMode !== undefined) this.fullFrameMode = options.fullFrameMode
  }

  diagnostics(): S99StreamDiagnostics {
    return {
      pageDelayMs: this.pageDelayMs,
      paletteSize: this.wirelessPaletteSize,
      fullFrameMode: this.fullFrameMode,
      brightnessPercent: this.streamBrightness,
      lastFramePages: this.lastFramePages,
      lastFrameGroups: this.lastFrameGroups,
      lastFramePayloadBytes: this.lastPayloadBytes,
      lastFrameSendMs: this.lastFrameSendMs,
      isWired: !this.protocol.wireless,
    }
  }

  get isStreamPrepared(): boolean {
    return this.streamPrepared
  }

  get currentState(): S99LightingState {
    return this.state
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    try {
      await Promise.race([this.gate.catch(() => undefined), sleep(500)])
    } catch {
      // ignore
    }
  }
}

// ---------------------------------------------------------------------------
// Device
// ---------------------------------------------------------------------------
const S99_MODEL_ID = 'vgn-s99'

function parseIntAuto(text: string): number {
  const trimmed = text.trim()
  if (/^0x[0-9a-f]+$/i.test(trimmed)) return Number.parseInt(trimmed.slice(2), 16)
  return Number.parseInt(trimmed, 10)
}

/**
 * Physical identity: legacy VgnS99Module uses `model:{WiredVendorId:X4}:{model.Id}`
 * (wired and 2.4G interfaces of one unit share it, wired is preferred).
 * deviceId = `kb:` + first 12 hex chars of SHA-256(identity) (S99Device.CreateAsync).
 */
export function s99Identity(model: S99Model): string {
  const vendorId = Number.isFinite(parseIntAuto(model.wiredVid)) ? parseIntAuto(model.wiredVid) : S99_VENDOR_ID
  return `model:${vendorId.toString(16).toUpperCase().padStart(4, '0')}:${model.id || S99_MODEL_ID}`
}

export class S99Device {
  readonly protocol: S99Protocol
  readonly lighting: S99Lighting
  readonly id: string
  readonly identity: string
  readonly interfacePath: string
  readonly wired: boolean
  readonly connection: 'wired' | 'wireless'
  readonly vendorId: number
  readonly productId: number
  readonly model: S99Model
  readonly ledCount: number
  firmware = '未知'
  batteryPercent: number | null = null
  charging = false
  connected = true
  private closed = false
  private changeEmitter: (() => void) | null = null
  private batteryTimer: NodeJS.Timeout | null = null
  private batteryLoop: Promise<void> | null = null
  private batteryWake: (() => void) | null = null
  private batteryStopped = false

  private constructor(
    model: S99Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
    connection: HidConnection,
  ) {
    this.model = model
    this.identity = identity
    this.interfacePath = iface.path
    this.wired = !wireless
    this.connection = wireless ? 'wireless' : 'wired'
    this.vendorId = iface.vendorId
    this.productId = iface.productId
    this.ledCount = model.ledCount || S99_LED_COUNT
    this.id = `kb:${hidIdentityHash(identity)}`
    this.protocol = new S99Protocol(connection, wireless, {
      log: (line) => console.warn(`[s99-node] hid ${line}`),
    })
    this.lighting = new S99Lighting(this.protocol)
  }

  static setChangeEmitter(device: S99Device, callback: () => void): void {
    device.changeEmitter = callback
  }

  private emitChanged(): void {
    try {
      this.changeEmitter?.()
    } catch {
      // ignore
    }
  }

  /**
   * Probe the S99 interfaces (VID 0x320F, usage page 0xFF1C / usage 0x92,
   * PID 0x5055 wired or 0x5088 2.4G). Wired is preferred when both are present;
   * the two PIDs of one physical unit are merged into a single device by model
   * identity, and an interface switch reopens the channel (legacy ProbeAsync).
   */
  static async probe(
    model: S99Model,
    existing: S99Device[],
  ): Promise<S99Device[]> {
    const vendorId = Number.isFinite(parseIntAuto(model.wiredVid)) ? parseIntAuto(model.wiredVid) : S99_VENDOR_ID
    const wiredPid = Number.isFinite(parseIntAuto(model.wiredPid)) ? parseIntAuto(model.wiredPid) : S99_WIRED_PRODUCT_ID
    const wirelessPid = Number.isFinite(parseIntAuto(model.wirelessPid)) ? parseIntAuto(model.wirelessPid) : S99_WIRELESS_PRODUCT_ID

    let interfaces: HidInterfaceInfo[] = []
    try {
      interfaces = enumerateHidInterfaces(vendorId)
    } catch (error) {
      console.warn(`[s99-node] device enumeration failed: ${error instanceof Error ? error.message : String(error)}`)
      return existing
    }
    const candidates = interfaces
      .filter(
        (iface) =>
          iface.vendorId === vendorId &&
          iface.usagePage === S99_USAGE_PAGE &&
          iface.usage === S99_USAGE &&
          (iface.productId === wiredPid || iface.productId === wirelessPid),
      )
      .sort((a, b) => {
        // Device legacy driver matches the command collection `mi_01&col01`; prefer it first.
        const hintRank = (iface: HidInterfaceInfo): number =>
          iface.path.toLowerCase().includes(S99_COMMAND_INTERFACE_PATH_HINT) ? 0 : 1
        const hint = hintRank(a) - hintRank(b)
        if (hint !== 0) return hint
        // legacy: .OrderBy(i => i.ProductId == 0x5088 ? 1 : 0) — wired first, stable within class.
        return (a.productId === wirelessPid ? 1 : 0) - (b.productId === wirelessPid ? 1 : 0)
      })

    const capsValid = (iface: HidInterfaceInfo): boolean => {
      const wireless = iface.productId === wirelessPid
      const minOut = wireless ? 32 : 64
      const minIn = wireless ? 32 : 64
      return iface.outputReportLength >= minOut && iface.inputReportLength >= minIn
    }
    console.warn(
      `[s99-node] HID candidates (${candidates.length}): ` +
        (candidates.length === 0
          ? 'none'
          : candidates
              .map(
                (i) =>
                  `${i.path} pid=0x${i.productId.toString(16)} in=${i.inputReportLength} out=${i.outputReportLength} hint=${i.path.toLowerCase().includes(S99_COMMAND_INTERFACE_PATH_HINT)}`,
              )
              .join(' | ')),
    )
    const selected = candidates.find(capsValid) ?? null
    if (!selected && candidates.length > 0) {
      console.warn('[s99-node] HID candidates exist but none has usable input/output report lengths')
    }
    const identity = s99Identity(model)
    const current = existing[0] ?? null

    if (!selected) {
      if (current) {
        await current.close()
        console.warn('[s99-node] Keyboard disconnected.')
      }
      return []
    }

    if (
      current &&
      current.healthy &&
      current.identity === identity &&
      current.interfacePath === selected.path
    ) {
      current.connected = true
      return [current]
    }

    if (current) {
      await current.close()
      if (current.identity === identity) {
        console.warn('[s99-node] Keyboard channel switched or HID handle was reset, reopening interface.')
      }
    }

    try {
      const device = await S99Device.create(model, selected, selected.productId !== wiredPid, identity)
      return [device]
    } catch (error) {
      console.warn(
        `[s99-node] Cannot open keyboard interface ${selected.path}: ${error instanceof Error ? error.message : String(error)}`,
      )
      return []
    }
  }

  private static async create(
    model: S99Model,
    iface: HidInterfaceInfo,
    wireless: boolean,
    identity: string,
  ): Promise<S99Device> {
    const minOut = wireless ? 32 : 64
    const minIn = wireless ? 32 : 64
    if (iface.outputReportLength < minOut || iface.inputReportLength < minIn) {
      throw new Error(
        `S99 命令接口报告长度不可用：in=${iface.inputReportLength} out=${iface.outputReportLength} path=${iface.path}`,
      )
    }
    // legacy opens the command interface with Read + Write (64-byte output / input reports).
    const connection = new HidConnection(iface, { read: true, write: true })
    const device = new S99Device(model, iface, wireless, identity, connection)
    console.warn(
      `[s99-node] Keyboard detected: ${model.displayName} (${wireless ? '2.4G' : 'USB'}) id=${device.id} path=${iface.path} in=${iface.inputReportLength} out=${iface.outputReportLength}`,
    )
    // Firmware version (cmd 3) — failure does not block connection.
    try {
      const version = await device.protocol.readVersion()
      if (version && version !== '未知') device.firmware = version
    } catch {
      // ignore
    }
    // Read FunctionInfo once on connect; failure keeps defaults unpersisted and retries before any write.
    try {
      await device.lighting.initialize()
    } catch {
      // ignore
    }
    device.startBatteryPolling()
    return device
  }

  /** False after a HID write timeout/failure until the probe reopens the interface. */
  get healthy(): boolean {
    return !this.closed && this.protocol.healthy
  }

  /** True while a HID command/frame is queued or executing on the protocol gate. */
  get busy(): boolean {
    return this.protocol.busy
  }

  snapshot(): DeviceSnapshot {
    return {
      id: this.id,
      name: this.model.displayName,
      model: this.model.id,
      kind: 'keyboard',
      connection: this.connection,
      connected: this.connected,
      ledCount: this.lighting.ledCount ?? this.ledCount,
      firmware: this.firmware || '未知',
      batteryPercent: this.batteryPercent,
      charging: this.charging,
    }
  }

  /** StreamTarget: realtime frames are sent by S99Lighting.showFrame. */
  async showFrame(frame: Map<number, Rgb>): Promise<void> {
    if (this.closed) throw new Error('S99 device is closed')
    await this.lighting.showFrame(frame)
  }

  /** StreamTarget pacing diagnostics (wireless page cost is pageDelayMs-based). */
  streamCost(): { pages: number; pageDelayMs: number; elapsedMs: number; tuning: Json | null } {
    const diag = this.lighting.diagnostics()
    return {
      pages: diag.lastFramePages,
      pageDelayMs: diag.pageDelayMs,
      elapsedMs: diag.lastFrameSendMs,
      tuning: diag as unknown as Json,
    }
  }

  private wiredFramePeriodOverride: number | null = null

  /** Host arms the wired OC floor here on music_start; null restores the sink default (62 ms). */
  setWiredFramePeriod(ms: number | null | undefined): void {
    this.wiredFramePeriodOverride =
      typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null
  }

  /**
   * StreamTarget wired cadence: armed override uses the last measured whole-frame
   * send time + headroom, capped at the ordinary wired 62 ms. No measurement yet
   * (or wireless/non-OC) -> undefined (62 ms default).
   */
  wiredPeriodMs(): number | undefined {
    if (this.wiredFramePeriodOverride === null) return undefined
    return resolveS99WiredOcPeriodMs(this.lighting.lastFrameSentAtMs)
  }

  /**
   * Battery/link probe every 15 s (cmd 26), mirroring S99Device.StartBatteryPolling:
   *  - responded: battery/charging updated only when the firmware provides a percent;
   *    connected stays true.
   *  - 3 consecutive failures: connected=false ("连接超时") and a devices_changed push.
   */
  private startBatteryPolling(): void {
    this.batteryLoop = (async () => {
      let failures = 0
      while (!this.batteryStopped && !this.closed) {
        try {
          const power = await this.lighting.readPower()
          if (this.closed || this.batteryStopped) break
          if (power.responded) {
            failures = 0
            let changed = false
            if (power.percent !== null) {
              if (this.batteryPercent !== power.percent || this.charging !== power.charging) changed = true
              this.batteryPercent = power.percent
              this.charging = power.charging
            }
            if (!this.connected) {
              this.connected = true
              changed = true
            }
            if (changed) this.emitChanged()
          } else {
            failures++
          }
        } catch {
          failures++
        }
        if (failures >= S99_BATTERY_FAILURE_LIMIT && this.connected) {
          this.connected = false
          this.emitChanged()
        }
        if (this.closed || this.batteryStopped) break
        await new Promise<void>((resolve) => {
          let done = false
          const finish = (): void => {
            if (done) return
            done = true
            if (this.batteryTimer) clearTimeout(this.batteryTimer)
            this.batteryTimer = null
            this.batteryWake = null
            resolve()
          }
          this.batteryWake = finish
          this.batteryTimer = setTimeout(finish, S99_BATTERY_POLL_INTERVAL_MS)
          this.batteryTimer.unref?.()
        })
      }
    })().catch(() => undefined)
  }

  /** Force a fresh battery/link read (used by the s99_read_battery host command). */
  async readBatteryNow(): Promise<S99PowerResult> {
    const power = await this.lighting.readPower()
    if (power.responded) {
      this.connected = true
      if (power.percent !== null) {
        this.batteryPercent = power.percent
        this.charging = power.charging
      }
      this.emitChanged()
    }
    return power
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.batteryStopped = true
    if (this.batteryTimer) {
      clearTimeout(this.batteryTimer)
      this.batteryTimer = null
    }
    const wake = this.batteryWake
    this.batteryWake = null
    wake?.()
    try {
      await this.lighting.dispose()
    } catch {
      // ignore
    }
    try {
      await this.protocol.dispose()
    } catch {
      // ignore
    }
    await Promise.race([this.batteryLoop?.catch(() => undefined) ?? Promise.resolve(), sleep(500)])
  }
}

export { BLACK, WHITE, S99_LED_COUNT, S99_KEYMAP_SLOT_COUNT, defaultFnTable, defaultTable, quantizeBrightness, quantizeSpeedRaw }
