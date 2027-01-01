/**
 * VGN S99 (static control / 胜威) static-control HID protocol.
 *
 * Wire format (matches S99 驱动 / the VGN S99 controller in the 参照客户端 client / 参照播放器):
 *   native output report: reportId 0x04 + logical header + payload, zero padded
 *   to the interface's real outputReportLength.
 *   logical header: [requestCodeLo, requestCodeHi, cmd, declaredLength,
 *                    offsetLo, offsetHi, 0], payload from byte 8.
 *   Static control (S99 驱动 static control) sends requestCode 0 and matches replies by cmd+offset.
 *   The 2.4G link probe also uses 0. Only streaming 0x12 frames use incrementing codes.
 *   Timeouts before the Win32 OVERLAPPED fix do not establish firmware compatibility.
 *
 * Critical hardware rules learned from the device firmware:
 *  - Writes are PACED, not ACKed, and never resent (a duplicated cmd1/page corrupts
 *    the block-write state machine).
 *  - Reads keep the desktop 旧版驱动 spacing: cmd 6 / 2.4G cmd 5+10 reads 50 ms/page,
 *    2.4G readKey 100 ms/page, version 20 ms/page, and a 5 ms wired read gap.
 *  - Writes use the agreed conservative compromise, NOT a literal copy of the
 *    web driver's async sendBuffer timing: every output packet waits >=50 ms
 *    (cmd 6 50 ms, wired block/macro pages 50 ms, 2.4G block pages 70 ms +
 *    1000 ms settle, 2.4G macro 100 ms/page). Battery (cmd 26) and factory
 *    reset (cmd 13) keep the awaited 200 ms wait. Writes are never ACK-retried.
 *  - Only read requests are retried, and only on timeout.
 */
import type { HidConnection } from '../../../kit/node/hid-native'
import { roundEven } from '../../../kit/node/music-tuning'

export type Json = Record<string, unknown>
export type S99Log = (line: string) => void

// ---------------------------------------------------------------------------
// Protocol constants
// ---------------------------------------------------------------------------
export const S99_REPORT_ID = 0x04
export const S99_RAW_REPORT_LENGTH = 64
export const S99_HEADER_LENGTH = 8
export const S99_WIRELESS_BLOCK_LENGTH = 360
export const S99_WIRELESS_TRANSFER_BYTES = S99_WIRELESS_BLOCK_LENGTH

/**
 * Pacing. Reads follow the device legacy driver desktop capture (fast, command-specific
 * sleeps). Writes use a conservative floor: every write packet waits at least
 * S99_MIN_WRITE_WAIT_MS (50 ms). The device web driver's static control calls
 * sendBuffer asynchronously (5 ms polling up to ~200 ms, with per-mode loop
 * sleeps 50/70/100 ms and possible resend), so this is intentionally paced
 * differently and must not be described as byte-for-byte web-driver timing.
 */
export const S99_SEND_BUFFER_WAIT_MS = 200
export const S99_WIRED_PACKET_GAP_MS = 5
export const S99_WIRED_WRITE_GAP_MS = 50
export const S99_MIN_WRITE_WAIT_MS = 50
export const S99_FUNCTION_INFO_WRITE_EXTRA_MS = 50
export const S99_VERSION_WAIT_MS = 20
export const S99_WIRELESS_BLOCK_PAGE_EXTRA_MS = 70
export const S99_WIRELESS_BLOCK_SETTLE_MS = 1000
export const S99_WIRELESS_MACRO_EXTRA_MS = 100
export const S99_WIRELESS_READ_KEY_EXTRA_MS = 100

export const S99_WIRED_REQUEST_TIMEOUT_MS = 600
export const S99_WIRELESS_REQUEST_TIMEOUT_MS = 900
export const S99_WIRED_PAGE_BYTES = 56

/** Custom command bytes (WsCmd). */
export const S99_CMD_BEGIN = 1
export const S99_CMD_COMMIT = 2
export const S99_CMD_READ_VERSION = 3
export const S99_CMD_READ_FUNCTION_INFO = 5
export const S99_CMD_WRITE_FUNCTION_INFO = 6
export const S99_CMD_READ_KEYMAP_DEFAULT = 8
export const S99_CMD_WRITE_KEYMAP_DEFAULT = 9
export const S99_CMD_READ_CUSTOM_TABLE = 10
export const S99_CMD_WRITE_CUSTOM_TABLE = 11
export const S99_CMD_FACTORY_RESET = 13
export const S99_CMD_WRITE_MACRO = 21
export const S99_CMD_READ_POWER = 26
export const S99_CMD_READ_KEYMAP_FN = 38
export const S99_CMD_WRITE_KEYMAP_FN = 39
export const S99_CMD_EVISION_FRAME = 0x12
export const S99_CMD_NACK = 0xff

/**
 * streaming 0x12 streaming parameters.
 *  - Wired and 2.4G both follow the VGN S99 controller in the shared HUB client: incrementing
 *    requestCode in bytes[1..2] + Stop-and-Wait ACK matched by echoed requestCode;
 *    cmd 0xff is a NACK. (OpenRGB's checksum-only variant also works because the
 *    firmware echoes bytes[1..2], but device S99 software uses requestCode.)
 *  - Wired mirrors the reference client 3.2.38 S99 controller transport: incrementing
 *    requestCode per 56-byte page, Stop-and-Wait ACK, no extra inter-page delay
 *    after the ACK (local capture: ACK ~4.5 ms, next page ~0.5 ms later), no idle
 *    keepalive and no cmd 0x13. The frame is the full 131-slot / 393-byte RGB888
 *    table (8 pages: 7x56 + 1 = 393 bytes) so side/numpad keys (ledIndex 96..111)
 *    are addressed too; the old 85-slot/255B table only covered ledIndex 0..83 and
 *    left the numpad dark.
 *  - 2.4G follows reference player v1.1.0: same 131-slot / 393-byte frame, chunk 56 bytes,
 *    1 ms inter-page gap, 350 ms page ACK timeout, 1200 ms first-timeout cooldown,
 *    1300 ms cmd 26 link probe and 2..5 s degraded backoff (device reference UI blocks 2.4G).
 *  - Both transports write FunctionInfo mode 29 then mode 254 before the first
 *    frame; S99's 0x12 handler requires application-control mode 254.
 */
export const S99_EVISION_CHUNK_BYTES = 56
export const S99_EVISION_CHUNK_MIN = 8
export const S99_EVISION_CHUNK_MAX = 56
export const S99_EVISION_WIRED_GAP_MS = 0
export const S99_EVISION_WIRELESS_GAP_MS = 1
export const S99_EVISION_GAP_MAX_MS = 20
export const S99_EVISION_ACK_TIMEOUT_MS = 500
export const S99_EVISION_WIRELESS_ACK_TIMEOUT_MS = 350
export const S99_EVISION_WIRELESS_PROBE_TIMEOUT_MS = 1300
// --- Lighting geometry (device legacy driver S99: 128 keys / 384B table) ----------
export const S99_LED_COUNT = 128
export const S99_FUNCTION_INFO_LENGTH = 48
export const S99_CUSTOM_TABLE_LENGTH = 384
/** 0x12 RGB888 table: 131 slots (393B, 8 pages) covers all 99 S99 keys incl. numpad. */
export const S99_STREAM_SLOT_COUNT = 131
export const S99_STREAM_TABLE_LENGTH = S99_STREAM_SLOT_COUNT * 3
/** Wired uses the same full 131-slot table; 85 slots (255B) omitted numpad ledIndex 96..111. */
export const S99_WIRED_STREAM_SLOT_COUNT = S99_STREAM_SLOT_COUNT
export const S99_WIRED_STREAM_TABLE_LENGTH = S99_STREAM_TABLE_LENGTH

export const S99_WIRED_DEFAULT_PERIOD_MS = 62
export const S99_WIRED_OC_HEADROOM_MS = 8
export const S99_WIRED_OC_MIN_PERIOD_MS = 20
export const S99_WIRED_OC_TICK_MS = 33

/**
 * Wired 有线加速 pump period: measured whole-frame send time + headroom, bounded
 * to 20..62 ms. Without a measurement yet it keeps the normal 62 ms cadence.
 */
export function resolveS99WiredOcPeriodMs(measuredFrameMs = 0): number {
  if (!Number.isFinite(measuredFrameMs) || measuredFrameMs <= 0) return S99_WIRED_DEFAULT_PERIOD_MS
  return Math.min(
    S99_WIRED_DEFAULT_PERIOD_MS,
    Math.max(S99_WIRED_OC_MIN_PERIOD_MS, Math.ceil(measuredFrameMs) + S99_WIRED_OC_HEADROOM_MS),
  )
}

export const S99_FACTORY_RESET_SETTLE_MS = 3000
export const S99_DEVICE_POLL_INTERVAL_MS = 2000
export const S99_BATTERY_POLL_INTERVAL_MS = 15000
export const S99_BATTERY_FAILURE_LIMIT = 3
export const S99_DEVICES_CHANGED_DEBOUNCE_MS = 300

export const S99_VENDOR_ID = 0x320f
export const S99_WIRED_PRODUCT_ID = 0x5055
export const S99_WIRELESS_PRODUCT_ID = 0x5088
export const S99_USAGE_PAGE = 0xff1c
export const S99_USAGE = 0x92
export const S99_COMMAND_INTERFACE_PATH_HINT = 'mi_01&col01'

/** UI brightness 0..100% -> device FunctionInfo[2] 0..4 scale (round-half-even). */
export function quantizeBrightness(brightness: number): number {
  const clamped = Math.max(0, Math.min(100, brightness))
  return Math.max(0, Math.min(4, roundEven(clamped / 25.0)))
}

/** UI speed 0..100% -> device FunctionInfo[3] inverted 0..4 scale (UI 4 -> raw 0). */
export function quantizeSpeedRaw(speed: number): number {
  const clamped = Math.max(0, Math.min(100, speed))
  const ui = Math.max(0, Math.min(4, roundEven(clamped / 25.0)))
  return Math.max(0, Math.min(4, 4 - ui))
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}

export interface S99Response {
  cmd: number
  declaredLength: number
  offset: number
  payload: Uint8Array
  /** Echoed requestCode (all commands / streaming ACK matching). */
  requestCode: number
  /** Native header byte 7: 0 = ACK, non-zero = event/error status (streaming Query). */
  status: number
}

export interface S99PowerResult {
  responded: boolean
  percent: number | null
  charging: boolean
}

export class S99EvisionTimeoutError extends Error {
  constructor(message = 'S99 0x12 推流应答超时') {
    super(message)
    this.name = 'S99EvisionTimeoutError'
  }
}

export class S99EvisionRejectedError extends Error {
  constructor(message = 'S99 0x12 推流被键盘拒绝（NACK）') {
    super(message)
    this.name = 'S99EvisionRejectedError'
  }
}

export class S99StreamingDisabledError extends Error {
  constructor(message = 'S99 实时灯效请使用 cmd 0x12 推流路径') {
    super(message)
    this.name = 'S99StreamingDisabledError'
  }
}

export interface S99Timing {
  sendBufferWaitMs: number
  wiredPacketGapMs: number
  wiredWriteGapMs: number
  minWriteWaitMs: number
  functionInfoExtraMs: number
  versionExtraMs: number
  wirelessBlockPageExtraMs: number
  wirelessBlockSettleMs: number
  wirelessMacroExtraMs: number
  wirelessReadKeyExtraMs: number
  evisionAckTimeoutMs: number
  evisionAckTimeoutWirelessMs: number
  readTimeoutWiredMs: number
  readTimeoutWirelessMs: number
  readRetries: number
  readGapMs: number
  drainTimeoutMs: number
  drainMaxFrames: number
}

export function defaultS99Timing(): S99Timing {
  return {
    sendBufferWaitMs: S99_SEND_BUFFER_WAIT_MS,
    wiredPacketGapMs: S99_WIRED_PACKET_GAP_MS,
    wiredWriteGapMs: S99_WIRED_WRITE_GAP_MS,
    minWriteWaitMs: S99_MIN_WRITE_WAIT_MS,
    functionInfoExtraMs: S99_FUNCTION_INFO_WRITE_EXTRA_MS,
    versionExtraMs: S99_VERSION_WAIT_MS,
    wirelessBlockPageExtraMs: S99_WIRELESS_BLOCK_PAGE_EXTRA_MS,
    wirelessBlockSettleMs: S99_WIRELESS_BLOCK_SETTLE_MS,
    wirelessMacroExtraMs: S99_WIRELESS_MACRO_EXTRA_MS,
    wirelessReadKeyExtraMs: S99_WIRELESS_READ_KEY_EXTRA_MS,
    evisionAckTimeoutMs: S99_EVISION_ACK_TIMEOUT_MS,
    evisionAckTimeoutWirelessMs: S99_EVISION_WIRELESS_ACK_TIMEOUT_MS,
    readTimeoutWiredMs: S99_WIRED_REQUEST_TIMEOUT_MS,
    readTimeoutWirelessMs: S99_WIRELESS_REQUEST_TIMEOUT_MS,
    readRetries: 2,
    readGapMs: 10,
    drainTimeoutMs: 1,
    drainMaxFrames: 16,
  }
}

function byteHex(bytes: Uint8Array, count = 16): string {
  const slice = bytes.subarray(0, Math.min(count, bytes.length))
  return Array.from(slice, (b) => b.toString(16).padStart(2, '0')).join(' ')
}

/**
 * Port of static control (S99 4.0.11 / device web driver) static control.
 * All HID operations are serialized through one FIFO gate.
 */
export class S99Protocol {
  private gate: Promise<void> = Promise.resolve()
  private disposed = false
  private activeTasks = 0
  private requestCodeSeq = 0
  private readonly timing: S99Timing
  private readonly log: S99Log | null
  private readonly outputReportLength: number
  private readonly inputReportLength: number

  constructor(
    private readonly connection: HidConnection,
    public readonly wireless: boolean,
    options: { timing?: Partial<S99Timing>; log?: S99Log } = {},
  ) {
    this.timing = { ...defaultS99Timing(), ...options.timing }
    this.log = options.log ?? null
    const info = connection.info
    this.outputReportLength = Math.max(8, Math.floor(info?.outputReportLength ?? 0) || S99_RAW_REPORT_LENGTH)
    this.inputReportLength = Math.max(8, Math.floor(info?.inputReportLength ?? 0) || S99_RAW_REPORT_LENGTH)
  }

  get isWireless(): boolean {
    return this.wireless
  }

  /** False once a HID write failed/timed out; the host probe reopens the interface. */
  get healthy(): boolean {
    return !this.disposed && this.connection.healthy !== false
  }

  /** True while any command is queued or executing on the HID gate. */
  get busy(): boolean {
    return this.activeTasks > 0
  }

  private emit(message: string): void {
    try {
      this.log?.(message)
    } catch {
      // logging must never break HID I/O
    }
  }

  private async withGate<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.gate
    let release!: () => void
    this.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    this.activeTasks++
    try {
      await previous
      if (this.disposed) throw new Error('S99 HID connection was disposed')
      return await task()
    } finally {
      this.activeTasks--
      release()
    }
  }

  /** Build one native output report padded to the interface's real output length. */
  buildPacket(
    cmd: number,
    data: Uint8Array,
    offset: number,
    declaredLength: number,
    requestCode = 0,
  ): Uint8Array {
    const outputLength = this.outputReportLength
    const raw = new Uint8Array(outputLength)
    if (outputLength < 8) throw new Error(`S99 输出报告长度无效：${outputLength}`)
    if (declaredLength < 0 || declaredLength > 0xff) {
      throw new Error(`S99 声明长度无效：${declaredLength}`)
    }
    const capacity = outputLength - S99_HEADER_LENGTH
    if (declaredLength > capacity) {
      throw new Error(`S99 数据超过接口能力：len=${declaredLength}, capacity=${capacity}`)
    }
    if (data.length > declaredLength) {
      throw new Error(`S99 数据长度超过声明长度：${data.length} > ${declaredLength}`)
    }
    raw[0] = S99_REPORT_ID
    raw[1] = requestCode & 0xff
    raw[2] = (requestCode >> 8) & 0xff
    raw[3] = cmd & 0xff
    raw[4] = declaredLength
    raw[5] = offset & 0xff
    raw[6] = (offset >> 8) & 0xff
    raw[7] = 0
    if (data.length > 0) raw.set(data.subarray(0, data.length), S99_HEADER_LENGTH)
    return raw
  }

  private async writePacket(
    cmd: number,
    data: Uint8Array,
    offset: number,
    declaredLength: number,
    waitAfterMs = 0,
    requestCode?: number,
  ): Promise<void> {
    if (!this.healthy) throw new Error('S99 HID 连接已失效，等待自动重连')
    // legacy driver static control uses requestCode 0; streaming builds its own packets.
    const req = requestCode ?? 0
    const packet = this.buildPacket(cmd, data, offset, declaredLength, req)
    const wait = Math.max(0, waitAfterMs)
    const started = Date.now()
    this.emit(
      `tx cmd=${cmd} off=${offset} len=${declaredLength} req=${req} data=${data.length} wait=${wait}ms head=[${byteHex(packet, 18)}]`,
    )
    try {
      await this.connection.write(packet)
    } catch (error) {
      this.emit(`tx FAILED cmd=${cmd} off=${offset}: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
    if (wait > 0) await sleep(wait)
    this.emit(`tx done cmd=${cmd} off=${offset} elapsed=${Date.now() - started}ms`)
  }

  /** Write-side pacing: every write packet waits at least minWriteWaitMs. */
  private async writePacedPacket(
    cmd: number,
    data: Uint8Array,
    offset: number,
    declaredLength: number,
    waitAfterMs = 0,
  ): Promise<void> {
    const wait = Math.max(waitAfterMs, this.timing.minWriteWaitMs)
    await this.writePacket(cmd, data, offset, declaredLength, wait)
  }

  /** Empty reads are not errors. Preserve native failures instead of retrying them as timeouts. */
  private async readPacket(timeoutMs: number): Promise<S99Response | null> {
    if (!this.healthy) throw new Error('S99 HID 连接已失效，等待自动重连')
    const buffer = new Uint8Array(this.inputReportLength)
    const read = await this.connection.read(buffer, Math.max(1, timeoutMs))
    if (read <= 0) return null
    if (read < 7) {
      this.emit(`rx short read=${read} head=[${byteHex(buffer, read)}]`)
      return null
    }
    const base = buffer[0] === S99_REPORT_ID ? 1 : 0
    if (read < base + 7) return null
    const requestCode = buffer[base] | (buffer[base + 1] << 8)
    const cmd = buffer[base + 2]
    const declaredLength = buffer[base + 3]
    const offset = buffer[base + 4] | (buffer[base + 5] << 8)
    const status = buffer[base + 6]
    const payloadStart = base + 7
    const available = Math.max(0, read - payloadStart)
    const payloadLength = Math.min(declaredLength, available)
    const payload = new Uint8Array(payloadLength)
    if (payloadLength > 0) payload.set(buffer.subarray(payloadStart, payloadStart + payloadLength))
    return { cmd, declaredLength, offset, payload, requestCode, status }
  }

  /** Consume late write echoes/duplicate frames so the next read sees fresh data. */
  private async drainInput(): Promise<void> {
    const max = Math.max(0, this.timing.drainMaxFrames)
    for (let i = 0; i < max; i++) {
      const frame = await this.readPacket(this.timing.drainTimeoutMs)
      if (!frame) return
      this.emit(`rx discard cmd=${frame.cmd} off=${frame.offset} len=${frame.declaredLength} payload=${frame.payload.length}`)
    }
  }

  private async readUntil(
    cmd: number,
    offset: number,
    expectedPayload: number,
    timeoutMs: number,
    requestCode?: number,
  ): Promise<S99Response> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const remaining = Math.max(1, deadline - Date.now())
      // Wait the full remaining timeout in one OVERLAPPED read. Slicing this read
      // (the old 45 ms CancelIoEx loop) dropped replies that arrived near a slice
      // boundary and made S99 reads randomly time out on both USB and 2.4G.
      const packet = await this.readPacket(remaining)
      if (!packet) continue
      if (
        packet.cmd !== cmd ||
        packet.offset !== offset ||
        (requestCode !== undefined && packet.requestCode !== requestCode)
      ) {
        this.emit(
          `rx stale/other cmd=${packet.cmd} off=${packet.offset} len=${packet.declaredLength} req=${packet.requestCode}`,
        )
        continue
      }
      this.emit(
        `rx cmd=${packet.cmd} off=${packet.offset} len=${packet.declaredLength} payload=${packet.payload.length} req=${packet.requestCode}`,
      )
      if (packet.payload.length < expectedPayload) {
        throw new Error(
          `S99 响应不完整 cmd=${cmd} off=${offset}: 需要 ${expectedPayload}B, 收到 ${packet.payload.length}B`,
        )
      }
      return packet
    }
    throw new Error(`S99 读取超时 cmd=${cmd} off=${offset} (${timeoutMs}ms)`)
  }

  private get readTimeoutMs(): number {
    return this.wireless ? this.timing.readTimeoutWirelessMs : this.timing.readTimeoutWiredMs
  }

  /**
   * Device post-request spacing. Mirrors the explicit sleep after each read
   * request (and the awaited 200 ms sendBuffer for battery). Wired block reads
   * get a small non-zero wired packet gap instead of a 0 ms burst.
   */
  private readSpacingMs(cmd: number): number {
    if (cmd === S99_CMD_READ_POWER) return this.timing.sendBufferWaitMs
    if (cmd === S99_CMD_READ_VERSION) return this.timing.versionExtraMs
    if (!this.wireless) return this.timing.wiredPacketGapMs
    if (cmd === S99_CMD_READ_FUNCTION_INFO || cmd === S99_CMD_READ_CUSTOM_TABLE) {
      return this.timing.functionInfoExtraMs
    }
    if (cmd === S99_CMD_READ_KEYMAP_DEFAULT || cmd === S99_CMD_READ_KEYMAP_FN) {
      return this.timing.wirelessReadKeyExtraMs
    }
    return 0
  }

  private get wiredGapMs(): number {
    return this.wireless ? 0 : this.timing.wiredPacketGapMs
  }

  /**
   * Idempotent read request: send a short header, validate the matching response.
   * Only reads are retried on timeout; malformed responses fail immediately.
   */
  private async requestPage(cmd: number, declaredLength: number, offset: number): Promise<S99Response> {
    let lastError: unknown = null
    const attempts = Math.max(1, Math.min(4, Math.floor(this.timing.readRetries)))
    // static control static reads send requestCode 0 and match replies by cmd+offset.
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await this.drainInput()
        await this.writePacket(cmd, new Uint8Array(0), offset, declaredLength, 0)
        const response = await this.readUntil(
          cmd,
          offset,
          declaredLength,
          this.readTimeoutMs,
        )
        const spacing = this.readSpacingMs(cmd)
        if (spacing > 0) await sleep(spacing)
        return response
      } catch (error) {
        lastError = error
        const message = error instanceof Error ? error.message : String(error)
        const isTimeout = message.includes('读取超时')
        this.emit(`read attempt ${attempt}/${attempts} cmd=${cmd} off=${offset} failed: ${message}`)
        if (!isTimeout || attempt >= attempts) throw error
        if (this.timing.readGapMs > 0) await sleep(this.timing.readGapMs)
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError))
  }

  private async sendQuick(cmd: number, waitMs = 0): Promise<void> {
    await this.writePacket(cmd, new Uint8Array(0), 0, 0, waitMs)
  }

  /** streaming 0x12/0x13 requestCode (1..65535, never 0). */
  private nextRequestCode(): number {
    this.requestCodeSeq = (this.requestCodeSeq + 1) & 0xffff
    if (this.requestCodeSeq === 0) this.requestCodeSeq = 1
    return this.requestCodeSeq
  }

  /**
   * Wait for the streaming reply carrying this requestCode: true=ACK, false=NACK,
   * null=timeout. Mirrors both reference player and the VGN S99 controller:
   * match the echoed requestCode and treat cmd 0xff as NACK; no per-page checksum
   * or offset validation (the firmware only guarantees the requestCode echo).
   */
  private async waitEvisonAck(
    requestCode: number,
    timeoutMs: number,
    context?: string,
  ): Promise<boolean | null> {
    const deadline = Date.now() + timeoutMs
    let loggedOther = false
    while (Date.now() < deadline) {
      const remaining = Math.max(1, deadline - Date.now())
      const packet = await this.readPacket(remaining)
      if (!packet) continue
      if (packet.requestCode !== requestCode) {
        if (!loggedOther) {
          loggedOther = true
          this.emit(
            `evision rx other${context ? ` (${context})` : ''} req=${packet.requestCode} want=${requestCode} cmd=${packet.cmd} off=${packet.offset} status=${packet.status}`,
          )
        }
        continue
      }
      if (packet.cmd === S99_CMD_NACK) return false
      return true
    }
    return null
  }

  // -------------------------------------------------------------------------
  // Function info (cmd 5/6)
  // -------------------------------------------------------------------------
  async readFunctionInfo(): Promise<Uint8Array> {
    return this.withGate(async () => {
      const result = new Uint8Array(S99_FUNCTION_INFO_LENGTH)
      for (let packet = 0; packet < 2; packet++) {
        const offset = packet * 24
        const response = await this.requestPage(S99_CMD_READ_FUNCTION_INFO, 24, offset)
        result.set(response.payload.subarray(0, 24), offset)
      }
      return result
    })
  }

  async writeFunctionInfo(info: Uint8Array): Promise<void> {
    return this.withGate(async () => {
      if (info.length < S99_FUNCTION_INFO_LENGTH) {
        throw new Error(`S99 功能信息长度不足：${info.length}`)
      }
      for (let packet = 0; packet < 2; packet++) {
        const offset = packet * 24
        const chunk = info.subarray(offset, offset + 24)
        // Device setFunctionalInformation: sendBuffer (not awaited) + sleep(50).
        await this.writePacedPacket(
          S99_CMD_WRITE_FUNCTION_INFO,
          chunk,
          offset,
          24,
          this.timing.functionInfoExtraMs,
        )
      }
      await this.drainInput()
    })
  }

  // -------------------------------------------------------------------------
  // Large block reads/writes (cmd 8/9, 10, 38/39; 384 bytes)
  // -------------------------------------------------------------------------
  async readBlock(cmd: number, totalLength: number): Promise<Uint8Array> {
    return this.withGate(async () => {
      const result = new Uint8Array(totalLength)
      if (this.wireless) {
        const wirelessLength = Math.min(totalLength, S99_WIRELESS_TRANSFER_BYTES)
        for (let offset = 0; offset < wirelessLength; offset += 24) {
          const len = Math.min(24, wirelessLength - offset)
          const response = await this.requestPage(cmd, len, offset)
          result.set(response.payload.subarray(0, len), offset)
        }
        return result
      }

      await this.sendQuick(S99_CMD_BEGIN, this.wiredGapMs)
      try {
        for (let offset = 0; offset < totalLength; offset += S99_WIRED_PAGE_BYTES) {
          const len = Math.min(S99_WIRED_PAGE_BYTES, totalLength - offset)
          const response = await this.requestPage(cmd, len, offset)
          result.set(response.payload.subarray(0, len), offset)
        }
      } catch (error) {
        // Best-effort commit cleanup; never mask the original read error.
        try {
          await this.sendQuick(S99_CMD_COMMIT, this.wiredGapMs)
        } catch {
          // connection may already be broken
        }
        throw error
      }
      await this.sendQuick(S99_CMD_COMMIT, this.wiredGapMs)
      return result
    })
  }

  async writeBlock(cmd: number, data: Uint8Array): Promise<void> {
    return this.withGate(async () => {
      if (this.wireless) {
        const wirelessLength = Math.min(data.length, S99_WIRELESS_TRANSFER_BYTES)
        for (let offset = 0; offset < wirelessLength; offset += 24) {
          const len = Math.min(24, wirelessLength - offset)
          await this.writePacedPacket(
            cmd,
            data.subarray(offset, offset + len),
            offset,
            len,
            this.timing.wirelessBlockPageExtraMs,
          )
        }
        if (this.timing.wirelessBlockSettleMs > 0) await sleep(this.timing.wirelessBlockSettleMs)
        await this.drainInput()
        return
      }

      const writeGap = this.timing.wiredWriteGapMs
      await this.writePacedPacket(S99_CMD_BEGIN, new Uint8Array(0), 0, 0, writeGap)
      for (let offset = 0; offset < data.length; offset += S99_WIRED_PAGE_BYTES) {
        const len = Math.min(S99_WIRED_PAGE_BYTES, data.length - offset)
        // Wired writes use a conservative 50 ms floor so pages are never queued
        // back-to-back into the firmware (the old 4-5 ms burst was unsafe).
        await this.writePacedPacket(cmd, data.subarray(offset, offset + len), offset, len, writeGap)
      }
      // Only commit after every page was accepted. If a page write times out the
      // connection is failed/reopened; sending cmd 2 on a dead handle would just
      // increase the stall and mask the original error.
      await this.writePacedPacket(S99_CMD_COMMIT, new Uint8Array(0), 0, 0, writeGap)
      await this.drainInput()
    })
  }

  /**
   * Write the custom colour table (cmd 11).
   * Static writes follow the device paced sequences. Realtime frames use the
   * dedicated streaming 0x12/0x13 path (`sendEvisionColors`), not repeated cmd 11.
   */
  async writeCustomTable(data: Uint8Array, streaming = false): Promise<void> {
    if (streaming) {
      throw new S99StreamingDisabledError('S99 实时灯效请使用 cmd 0x12 推流路径')
    }
    await this.writeBlock(S99_CMD_WRITE_CUSTOM_TABLE, data)
  }

  async restoreFactory(): Promise<void> {
    return this.withGate(async () => {
      // Device factoryDataReset awaits sendBuffer (~200 ms) before the 3 s settle.
      await this.writePacedPacket(
        S99_CMD_FACTORY_RESET,
        new Uint8Array(0),
        0,
        0,
        this.timing.sendBufferWaitMs,
      )
      await this.drainInput()
    })
  }

  async writeMacro(payload: Uint8Array): Promise<void> {
    return this.withGate(async () => {
      if (this.wireless) {
        for (let offset = 0; offset < payload.length; offset += 24) {
          const len = Math.min(24, payload.length - offset)
          // Device dongle branch always declares len=24 and zero-pads the tail.
          await this.writePacedPacket(
            S99_CMD_WRITE_MACRO,
            payload.subarray(offset, offset + len),
            offset,
            24,
            this.timing.wirelessMacroExtraMs,
          )
        }
      } else {
        for (let offset = 0; offset < payload.length; offset += S99_WIRED_PAGE_BYTES) {
          const len = Math.min(S99_WIRED_PAGE_BYTES, payload.length - offset)
          await this.writePacedPacket(
            S99_CMD_WRITE_MACRO,
            payload.subarray(offset, offset + len),
            offset,
            len,
            this.timing.wiredWriteGapMs,
          )
        }
      }
      await this.drainInput()
    })
  }

  // -------------------------------------------------------------------------
  // Battery / link probe (cmd 26) and firmware version (cmd 3)
  // -------------------------------------------------------------------------
  async readPower(): Promise<S99PowerResult> {
    return this.withGate(async () => {
      let response: S99Response
      try {
        response = await this.requestPage(S99_CMD_READ_POWER, 6, 0)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('读取超时')) return { responded: false, percent: null, charging: false }
        throw error
      }
      if (response.cmd === S99_CMD_NACK) return { responded: false, percent: null, charging: false }
      if (response.payload.length >= 2 && response.payload[0] <= 100) {
        return { responded: true, percent: response.payload[0], charging: response.payload[1] !== 0 }
      }
      return { responded: true, percent: null, charging: false }
    })
  }

  async readBattery(): Promise<{ percent: number; charging: boolean } | null> {
    const result = await this.readPower()
    if (!result.responded || result.percent === null) return null
    return { percent: result.percent, charging: result.charging }
  }

  async readVersion(): Promise<string> {
    return this.withGate(async () => {
      let second: Uint8Array | null = null
      for (let packet = 0; packet < 2; packet++) {
        const offset = packet * 24
        const response = await this.requestPage(S99_CMD_READ_VERSION, 24, offset)
        if (packet === 1) second = response.payload
      }
      if (second !== null && second.length >= 6) {
        const hi = second[5].toString(16).toUpperCase()
        const lo = second[4].toString(16).toUpperCase().padStart(2, '0')
        return `V${hi}${lo}`
      }
      return '未知'
    })
  }

  // -------------------------------------------------------------------------
  // streaming 0x12/0x13 realtime push
  //  - Both wired and 2.4G use the VGN S99 controller framing: incrementing
  //    requestCode in bytes[1..2], payload from byte 8, Stop-and-Wait ACK
  //    matched by echoed requestCode, cmd 0xff = NACK.
  // -------------------------------------------------------------------------
  /**
   * streaming frame push. Every 56-byte page allocates a new requestCode and waits
   * for the matching reply before sending the next page. Any NACK or timeout
   * aborts the remaining pages immediately (no replay).
   */
  async sendEvisionColors(
    rgbTable: Uint8Array,
    chunkSize = S99_EVISION_CHUNK_BYTES,
    gapMs = S99_EVISION_WIRED_GAP_MS,
  ): Promise<void> {
    const chunk = Math.max(
      S99_EVISION_CHUNK_MIN,
      Math.min(S99_EVISION_CHUNK_MAX, Math.floor(chunkSize) || S99_EVISION_CHUNK_BYTES),
    )
    const gap = Math.max(0, Math.min(S99_EVISION_GAP_MAX_MS, gapMs))
    if (this.outputReportLength - S99_HEADER_LENGTH < chunk) {
      throw new Error(
        `S99 实时推流需要 ${chunk + S99_HEADER_LENGTH} 字节输出报告，当前接口仅 ${this.outputReportLength} 字节`,
      )
    }
    return this.withGate(async () => {
      for (let offset = 0; offset < rgbTable.length; offset += chunk) {
        const len = Math.min(chunk, rgbTable.length - offset)
        const requestCode = this.nextRequestCode()
        const packet = this.buildPacket(
          S99_CMD_EVISION_FRAME,
          rgbTable.subarray(offset, offset + len),
          offset,
          len,
          requestCode,
        )
        try {
          await this.connection.write(packet)
        } catch (error) {
          this.emit(
            `evision tx failed cmd=${S99_CMD_EVISION_FRAME} off=${offset} req=${requestCode}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          )
          throw error
        }
        const ack = await this.waitEvisonAck(
          requestCode,
          this.wireless ? this.timing.evisionAckTimeoutWirelessMs : this.timing.evisionAckTimeoutMs,
          `${this.wireless ? '2.4G' : 'wired'} off=${offset}`,
        )
        if (ack === null) {
          this.emit(
            `evision ${this.wireless ? 'wireless' : 'wired'} ack timeout off=${offset} req=${requestCode}`,
          )
          throw new S99EvisionTimeoutError()
        }
        if (ack === false) {
          this.emit(`evision NACK off=${offset} req=${requestCode}`)
          throw new S99EvisionRejectedError()
        }
        if (gap > 0 && offset + len < rgbTable.length) await sleep(gap)
      }
    })
  }

  /**
   * 2.4G link probe: one cmd 26 packet using the static requestCode 0 (static control),
   * waiting up to 1300 ms for a cmd 26 reply / NACK (0xff = sleeping/offline).
   * The receiver's internal RF transaction timeout is ~1018 ms, hence the longer window.
   */
  async probeWirelessLink(
    timeoutMs = S99_EVISION_WIRELESS_PROBE_TIMEOUT_MS,
  ): Promise<boolean> {
    if (!this.wireless) return true
    return this.withGate(async () => {
      const packet = this.buildPacket(S99_CMD_READ_POWER, new Uint8Array(0), 0, 0, 0)
      try {
        await this.connection.write(packet)
      } catch (error) {
        this.emit(
          `wireless probe tx failed: ${error instanceof Error ? error.message : String(error)}`,
        )
        return false
      }
      const deadline = Date.now() + Math.max(50, timeoutMs)
      while (Date.now() < deadline) {
        const remaining = Math.max(1, deadline - Date.now())
        const reply = await this.readPacket(remaining)
        if (!reply) continue
        if (reply.cmd === S99_CMD_NACK) {
          this.emit('wireless probe NACK')
          return false
        }
        if (reply.cmd !== S99_CMD_READ_POWER) continue
        this.emit(`wireless probe ok cmd=${reply.cmd}`)
        return true
      }
      this.emit(`wireless probe timeout (${timeoutMs}ms)`)
      return false
    })
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    // Let the active FIFO task observe disposed and drain before closing native handles.
    try {
      await Promise.race([this.gate.catch(() => undefined), sleep(500)])
    } catch {
      // ignore
    }
    try {
      this.connection.close()
    } catch {
      // ignore
    }
  }
}
