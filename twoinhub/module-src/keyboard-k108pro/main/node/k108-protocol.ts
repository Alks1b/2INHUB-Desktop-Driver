import type { HidConnection } from '../../../kit/node/hid-native'
import { BLACK, type Rgb } from '../../../kit/shared/color'
import type { K108KeyMapping, MacroTableBuild } from './k108-keymap'

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))

const FEATURE_LEN = 65
const KEYMAP_TABLE_LEN = 576
const KEY_COLOR_TABLE_LEN = 576
const STREAM_TABLE_LEN = 512
const SETTINGS_LEN = 64
const TFT_HEADER_LEN = 256
const TFT_FRAME_MAX = 40

/** 2.4G control packets use bytes 1..3 as command/page echo and byte 32 as checksum. */
function checksum24(packet: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < 32; i++) sum += packet[i] ?? 0
  return sum & 0xff
}

function clampLevel(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(max, Math.round(value)))
}

export interface K108LightingPayloadInput {
  mode: number
  color: Rgb
  /** 多彩 / 彩色开关 (p8) */
  rainbow: boolean
  /** 0..6 档 */
  brightness: number
  /** 0..6 档 */
  speed: number
  /** 0/1，仅支持方向的模式有意义 (p11) */
  direction: boolean
}

export function buildK108LightingPayload(input: K108LightingPayloadInput): Uint8Array {
  const payload = new Uint8Array(16)
  if (input.mode !== 0) {
    payload[0] = input.mode & 0xff
    // Static / user-light packets from the device firmware put 0xff in p1 only for
    // regular modes; mode 0x80 (user lighting) leaves p1..p3 zero.
    if (input.mode !== 0x80) {
      payload[1] = input.color.r & 0xff
      payload[2] = input.color.g & 0xff
      payload[3] = input.color.b & 0xff
    }
    payload[8] = input.rainbow ? 1 : 0
    payload[9] = clampLevel(input.brightness, 6)
    payload[10] = clampLevel(input.speed, 6)
    payload[11] = input.direction ? 1 : 0
  }
  payload[14] = 0xaa
  payload[15] = 0x55
  return payload
}

export interface K108ClockFields {
  yearOffset: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  dayOfWeek: number
}

export function clockFieldsFromDate(now: Date): K108ClockFields {
  return {
    yearOffset: now.getFullYear() % 2000,
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
    second: now.getSeconds(),
    dayOfWeek: now.getDay(),
  }
}

function buildClockWiredPayload(fields: K108ClockFields): Uint8Array {
  const payload = new Uint8Array(SETTINGS_LEN)
  payload[0] = 0x00
  payload[1] = 0x01
  payload[2] = 0x5a
  payload[3] = fields.yearOffset
  payload[4] = fields.month
  payload[5] = fields.day
  payload[6] = fields.hour
  payload[7] = fields.minute
  payload[8] = fields.second
  payload[9] = 0x00
  payload[10] = fields.dayOfWeek
  payload[62] = 0xaa
  payload[63] = 0x55
  return payload
}

function buildClock24Payload(fields: K108ClockFields): Uint8Array {
  const payload = new Uint8Array(16)
  payload[0] = 0x00
  payload[1] = 0x01
  payload[2] = 0x5a
  payload[3] = fields.yearOffset
  payload[4] = fields.month
  payload[5] = fields.day
  payload[6] = fields.hour
  payload[7] = fields.minute
  payload[8] = fields.second
  payload[9] = 0x00
  payload[10] = fields.dayOfWeek
  payload[14] = 0xaa
  payload[15] = 0x55
  return payload
}

export interface K108SettingsPayloadInput {
  sleep: number // 0=off,1=1min,2=5min,3=30min
  response: number // 1..3
  winDisable: boolean
  altF4Disable: boolean
  altTabDisable: boolean
}

/**
 * 64-byte wired settings blob (also used as the prefix of the 16-byte 2.4G packet):
 * [0]=0 [1]=1 [2]=禁用Win [3]=禁用Alt+F4 [4]=禁用Alt+Tab [5]=语言(0)
 * [6]=休眠枚举 [7]=0 [8]=响应时间档位 [62..63]=AA55.
 */
export function buildK108SettingsBlob(input: K108SettingsPayloadInput): Uint8Array {
  const payload = new Uint8Array(SETTINGS_LEN)
  payload[0] = 0x00
  payload[1] = 0x01
  payload[2] = input.winDisable ? 1 : 0
  payload[3] = input.altF4Disable ? 1 : 0
  payload[4] = input.altTabDisable ? 1 : 0
  payload[5] = 0x00
  payload[6] = clampLevel(input.sleep, 3)
  payload[7] = 0x00
  payload[8] = Math.max(1, Math.min(3, Math.round(input.response)))
  payload[62] = 0xaa
  payload[63] = 0x55
  return payload
}

export function buildK108Settings24Payload(input: K108SettingsPayloadInput): Uint8Array {
  const blob = buildK108SettingsBlob(input)
  const payload = new Uint8Array(16)
  payload.set(blob.subarray(0, 14), 0)
  payload[14] = 0xaa
  payload[15] = 0x55
  return payload
}

export function buildKeyColorTable(
  colors: Map<number, Rgb> | Record<number, Rgb>,
  keyIndices: number[],
): Uint8Array {
  const table = new Uint8Array(KEY_COLOR_TABLE_LEN)
  const map =
    colors instanceof Map
      ? colors
      : new Map(Object.entries(colors).map(([k, v]) => [Number(k), v as Rgb]))
  for (const keyIndex of [...keyIndices].sort((a, b) => a - b)) {
    const offset = keyIndex * 4
    if (offset + 3 >= KEY_COLOR_TABLE_LEN - 2) continue
    const color = map.get(keyIndex) ?? BLACK
    table[offset] = keyIndex & 0xff
    table[offset + 1] = color.r & 0xff
    table[offset + 2] = color.g & 0xff
    table[offset + 3] = color.b & 0xff
  }
  table[KEY_COLOR_TABLE_LEN - 2] = 0xaa
  table[KEY_COLOR_TABLE_LEN - 1] = 0x55
  return table
}

export function buildKeymapTable(slotCodes: Map<number, Uint8Array>): Uint8Array {
  const table = new Uint8Array(KEYMAP_TABLE_LEN)
  for (const [keyIndex, slot] of slotCodes) {
    const offset = keyIndex * 4
    if (offset < 0 || offset + 3 >= KEYMAP_TABLE_LEN - 2) continue
    table[offset] = slot[0] ?? 0
    table[offset + 1] = slot[1] ?? 0
    table[offset + 2] = slot[2] ?? 0
    table[offset + 3] = slot[3] ?? 0
  }
  table[KEYMAP_TABLE_LEN - 2] = 0xaa
  table[KEYMAP_TABLE_LEN - 1] = 0x55
  return table
}

export function buildStreamTable(
  colors: Map<number, Rgb> | Record<number, Rgb>,
  keyIndices: number[],
): Uint8Array {
  const table = new Uint8Array(STREAM_TABLE_LEN)
  const map =
    colors instanceof Map
      ? colors
      : new Map(Object.entries(colors).map(([k, v]) => [Number(k), v as Rgb]))
  const sorted = [...keyIndices].sort((a, b) => a - b)
  for (let slot = 0; slot < sorted.length && slot < 128; slot++) {
    const keyIndex = sorted[slot]
    const color = map.get(keyIndex) ?? BLACK
    const offset = slot * 4
    table[offset] = keyIndex & 0xff
    table[offset + 1] = color.r & 0xff
    table[offset + 2] = color.g & 0xff
    table[offset + 3] = color.b & 0xff
  }
  return table
}

export function buildTftPayload(
  frames: Uint8Array[],
  intervalMs: number,
): { payload: Uint8Array; blockCount: number; frameCount: number } {
  if (frames.length === 0) throw new Error('没有可下发的屏幕帧')
  if (frames.length > TFT_FRAME_MAX) throw new Error(`屏幕动画最多 ${TFT_FRAME_MAX} 帧`)
  const frameBytes = 240 * 135 * 2
  for (const frame of frames) {
    if (frame.length !== frameBytes) throw new Error('屏幕帧长度无效（需要 240×135 RGB565）')
  }
  const total = TFT_HEADER_LEN + frames.length * frameBytes
  const blockCount = Math.ceil(total / 4096)
  const payload = new Uint8Array(blockCount * 4096)
  payload.fill(0xff)
  payload[0] = frames.length & 0xff
  const units = Math.max(1, Math.min(255, Math.round(intervalMs / 2)))
  for (let i = 0; i < frames.length; i++) payload[1 + i] = units
  let offset = TFT_HEADER_LEN
  for (const frame of frames) {
    payload.set(frame, offset)
    offset += frameBytes
  }
  return { payload, blockCount, frameCount: frames.length }
}

export class K108Protocol {
  private writeQueue: Promise<unknown> = Promise.resolve()
  private closed = false
  private readonly keyIndices: number[]
  private readonly mapping: K108KeyMapping
  readonly wired: boolean
  readonly hasBulk: boolean
  readonly keymapCache = new Map<number, Uint8Array>()
  private readonly writeLength: number
  private readonly readLength: number
  private readonly commandDelayMs = 12

  pageDelayMs = 0
  lastFramePages = 1
  lastFrameGroups = 0
  lastFramePayloadBytes = 0
  lastFrameSendMs = 0

  constructor(
    private readonly control: HidConnection,
    options: {
      wired: boolean
      bulk?: HidConnection | null
      keyIndices: number[]
      mapping: K108KeyMapping
    },
  ) {
    this.wired = options.wired
    this.hasBulk = Boolean(options.bulk)
    this.bulk = options.bulk ?? null
    this.keyIndices = [...new Set(options.keyIndices)].sort((a, b) => a - b)
    this.mapping = options.mapping
    this.writeLength = Math.max(33, Math.min(4097, control.info.outputReportLength || 33))
    this.readLength = Math.max(65, Math.min(4097, control.info.inputReportLength || 65))
  }

  private readonly bulk: HidConnection | null

  get hasWiredFrame(): boolean {
    return this.wired
  }

  get mappingLookup(): K108KeyMapping {
    return this.mapping
  }

  private lock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task)
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  /* ------------------------------------------------------------ wired */

  private featureFrame(payload: Uint8Array | number[], reportId = 0): Uint8Array {
    const frame = new Uint8Array(FEATURE_LEN)
    frame[0] = reportId & 0xff
    const max = Math.min(payload.length, FEATURE_LEN - 1)
    for (let i = 0; i < max; i++) frame[1 + i] = (payload as ArrayLike<number>)[i] & 0xff
    return frame
  }

  private headerFrame(opcode: number, extra = 0, payload2 = 0): Uint8Array {
    const frame = new Uint8Array(FEATURE_LEN)
    frame[0] = 0x00
    frame[1] = 0x04
    frame[2] = opcode & 0xff
    frame[3] = payload2 & 0xff
    frame[9] = extra & 0xff
    return frame
  }

  private async writeRawWired(frame: Uint8Array, delayMs = this.commandDelayMs): Promise<void> {
    await this.control.setFeature(frame)
    if (delayMs > 0) await sleep(delayMs)
  }

  private async writeAckWired(frame: Uint8Array): Promise<void> {
    await this.control.setFeature(frame)
    if (this.commandDelayMs > 0) await sleep(Math.min(this.commandDelayMs, 8))
    const reply = await this.control.getFeature(0x00, FEATURE_LEN)
    if (!reply || reply.length < 5 || reply[4] !== 0x01) {
      throw new Error('键盘未确认指令（ACK 校验失败）')
    }
    if (this.commandDelayMs > 0) await sleep(4)
  }

  private async wiredEnter(): Promise<void> {
    await this.writeAckWired(this.headerFrame(0x18))
  }

  private async wiredCommit(): Promise<void> {
    await this.writeAckWired(this.headerFrame(0x02))
  }

  private async wiredFinish(): Promise<void> {
    await this.writeAckWired(this.headerFrame(0xf0))
  }

  private async writeWiredChunks(data: Uint8Array, chunkSize: number): Promise<void> {
    const total = Math.ceil(data.length / chunkSize)
    for (let i = 0; i < total; i++) {
      const chunk = data.subarray(i * chunkSize, i * chunkSize + chunkSize)
      await this.writeRawWired(this.featureFrame(chunk))
    }
  }

  private async sendWiredLightingPacket(payload: Uint8Array): Promise<void> {
    await this.wiredEnter()
    await this.writeAckWired(this.headerFrame(0x13, 0x01))
    await this.writeRawWired(this.featureFrame(payload))
    await this.wiredCommit()
    await this.wiredFinish()
  }

  private async sendWiredTable(opcode: number, table: Uint8Array): Promise<void> {
    const chunks = Math.ceil(table.length / 64)
    await this.wiredEnter()
    await this.writeAckWired(this.headerFrame(opcode, chunks))
    await this.writeWiredChunks(table, 64)
    await this.wiredCommit()
    await this.wiredFinish()
  }

  /* ------------------------------------------------------------ 2.4G */

  private async send24Raw(cmd: number, page: number, data: Uint8Array): Promise<Uint8Array> {
    const packet = new Uint8Array(this.writeLength)
    packet[0] = 0x00
    packet[1] = cmd & 0xff
    packet[2] = (cmd >> 8) & 0xff
    packet[3] = page & 0xff
    const max = Math.min(data.length, 28)
    for (let i = 0; i < max; i++) packet[4 + i] = data[i] & 0xff
    packet[32] = checksum24(packet)
    await this.control.write(packet)
    const deadline = Date.now() + 600
    const lo = packet[1]
    const hi = packet[2]
    const pg = packet[3]
    const readBuf = new Uint8Array(this.readLength)
    while (Date.now() < deadline) {
      try {
        const count = await this.control.read(readBuf, 120)
        if (count <= 0) continue
        if (readBuf[1] === lo && readBuf[2] === hi && readBuf[3] === pg) {
          return readBuf.slice(0, Math.min(this.readLength, count))
        }
      } catch {
        // Retry reading until the deadline (the device wrapper also polls input reports).
      }
    }
    throw new Error(`2.4G 通信未收到响应（cmd 0x${cmd.toString(16).padStart(4, '0')}）`)
  }

  private async send24Table(baseLow: number, table: Uint8Array, extraPage = false): Promise<void> {
    const validLen = table.length
    const pageCount = Math.ceil(validLen / 28) + (extraPage ? 1 : 0)
    const padded = new Uint8Array(pageCount * 28)
    padded.set(table, 0)
    // 576-byte keymap / lighting tables already carry the AA55 trailer at offset 574;
    // macro tables only send validLen bytes, so the sender appends AA55 on the extra page.
    if (extraPage) {
      padded[padded.length - 2] = 0xaa
      padded[padded.length - 1] = 0x55
    }
    const remainder = validLen % 28 || 28
    for (let page = 0; page < pageCount; page++) {
      const chunk = padded.subarray(page * 28, page * 28 + 28)
      const final = page === pageCount - 1
      const cmd = final
        ? ((remainder & 0xff) << 8) | (baseLow & 0xff)
        : 0x1c00 | (baseLow & 0xff)
      await this.send24Raw(cmd, page, chunk)
    }
  }

  /* ------------------------------------------------------------ controls */

  async syncClock(now: Date): Promise<void> {
    const fields = clockFieldsFromDate(now)
    if (!this.wired) {
      await this.lock(() => this.send24Raw(0x100c, 0, buildClock24Payload(fields)))
      return
    }
    const payload = buildClockWiredPayload(fields)
    await this.lock(async () => {
      await this.wiredEnter()
      await this.writeAckWired(this.headerFrame(0x28, 0x01))
      // Clock data is sent through the ACK helper in the device feature path.
      await this.writeAckWired(this.featureFrame(payload))
      await this.wiredCommit()
    })
  }

  async probeBattery(): Promise<number | null> {
    if (this.wired) return null
    try {
      const reply = await this.lock(() => this.send24Raw(0x0120, 0, new Uint8Array(0)))
      const raw = reply[4] ?? 0
      if (raw >= 1 && raw <= 100) return raw
      return null
    } catch {
      return null
    }
  }

  async applyLighting(payload: Uint8Array): Promise<void> {
    if (!this.wired) {
      await this.lock(() => this.send24Raw(0x1005, 0, payload))
      return
    }
    await this.lock(() => this.sendWiredLightingPacket(payload))
  }

  async setPerKey(colors: Map<number, Rgb> | Record<number, Rgb>, brightness: number): Promise<void> {
    const table = buildKeyColorTable(colors, this.keyIndices)
    const light = buildK108LightingPayload({
      mode: 0x80,
      color: BLACK,
      rainbow: false,
      brightness,
      speed: 0,
      direction: false,
    })
    if (!this.wired) {
      await this.lock(async () => {
        await this.send24Raw(0x1005, 0, light)
        await this.send24Table(0x14, table)
      })
      return
    }
    await this.lock(async () => {
      await this.sendWiredLightingPacket(light)
      await this.sendWiredTable(0x23, table)
    })
  }

  async readLightingTable(): Promise<Uint8Array | null> {
    if (!this.wired) return null
    return this.lock(async () => {
      const request = this.headerFrame(0xf5, 0x09)
      await this.control.setFeature(request)
      await sleep(20)
      const out = new Uint8Array(KEY_COLOR_TABLE_LEN)
      for (let chunk = 0; chunk < 9; chunk++) {
        const reply = await this.control.getFeature(0x00, FEATURE_LEN)
        const copy = Math.min(64, out.length - chunk * 64)
        for (let i = 0; i < copy; i++) out[chunk * 64 + i] = reply[1 + i] ?? 0
      }
      return out
    })
  }

  async applyDeviceSettings(blob: Uint8Array): Promise<void> {
    if (!this.wired) {
      const payload = new Uint8Array(16)
      payload.set(blob.subarray(0, 14), 0)
      payload[14] = 0xaa
      payload[15] = 0x55
      await this.lock(() => this.send24Raw(0x1007, 0, payload))
      return
    }
    await this.lock(async () => {
      await this.wiredEnter()
      // The 04 17 header sets both payload[2] and payload[8] to 1.
      await this.writeAckWired(this.headerFrame(0x17, 0x01, 0x01))
      await this.writeRawWired(this.featureFrame(blob))
      await this.wiredCommit()
    })
  }

  async applyKeymapLayer(layer: 0 | 1, table: Uint8Array): Promise<void> {
    if (table.length !== KEYMAP_TABLE_LEN) throw new Error('键位表长度不是 576 字节。')
    if (table[574] !== 0xaa || table[575] !== 0x55) {
      throw new Error('键位表缺少 AA55 结束标记，已取消写入。')
    }
    this.keymapCache.set(layer, new Uint8Array(table))
    if (!this.wired) {
      await this.lock(() => this.send24Table(layer === 0 ? 0x10 : 0x12, table))
      return
    }
    await this.lock(async () => {
      await this.wiredEnter()
      await this.writeAckWired(this.headerFrame(layer === 0 ? 0x11 : 0x27, Math.ceil(table.length / 64)))
      await this.writeWiredChunks(table, 64)
      await this.wiredCommit()
      await this.wiredFinish()
    })
  }

  /** Writes zeros + AA55 to a layer (restores factory defaults), or fills a filtered table. */
  async resetKeymapLayer(layer: 0 | 1): Promise<void> {
    const table = new Uint8Array(KEYMAP_TABLE_LEN)
    table[KEYMAP_TABLE_LEN - 2] = 0xaa
    table[KEYMAP_TABLE_LEN - 1] = 0x55
    await this.applyKeymapLayer(layer, table)
  }

  async applyMacroTable(build: MacroTableBuild): Promise<void> {
    const { table, validLen } = build
    if (!this.wired) {
      await this.lock(() => this.send24Table(0x09, table.subarray(0, validLen), true))
      return
    }
    const chunks = Math.ceil(validLen / 64) + 1
    const padded = new Uint8Array(chunks * 64)
    padded.set(table.subarray(0, validLen), 0)
    padded[padded.length - 2] = 0xaa
    padded[padded.length - 1] = 0x55
    await this.lock(async () => {
      await this.writeAckWired(this.headerFrame(0x19))
      await this.writeAckWired(this.headerFrame(0x15, chunks))
      await sleep(30)
      await this.writeWiredChunks(padded, 64)
      await sleep(30)
      await this.wiredCommit()
    })
  }

  async sendScreenFrames(
    frames: Uint8Array[],
    intervalMs: number,
    slot: number,
    onProgress?: (progress: number) => void,
  ): Promise<void> {
    if (!this.wired) throw new Error('屏幕图像只支持 USB 有线连接。')
    const bulk = this.bulk
    if (!bulk) throw new Error('未找到 TFT 屏幕传输接口。')
    const { payload, blockCount, frameCount } = buildTftPayload(frames, intervalMs)
    await this.lock(async () => {
      await this.wiredEnter()
      const header = new Uint8Array(FEATURE_LEN)
      header[0] = 0x00
      header[1] = 0x04
      header[2] = 0x72
      header[3] = Math.max(1, Math.min(0xff, slot)) & 0xff
      header[9] = blockCount & 0xff
      header[10] = (blockCount >> 8) & 0xff
      await this.writeAckWired(header)

      const out = new Uint8Array(4097)
      const status = new Uint8Array(Math.max(4097, bulk.info.inputReportLength || 4097))
      for (let block = 0; block < blockCount; block++) {
        out.fill(0, 0, out.length)
        out[0] = 0x00
        out.set(payload.subarray(block * 4096, block * 4096 + 4096), 1)
        await bulk.write(out)
        try {
          await bulk.read(status, 1000)
        } catch {
          // Some firmware revisions don't return a status report for every block.
        }
        onProgress?.((block + 1) / blockCount)
        if ((block & 15) === 15) await sleep(1)
      }
      await this.wiredCommit()
      this.lastFramePages = 1
      void frameCount
    })
  }

  async sendWiredStreamFrame(colors: Map<number, Rgb> | Record<number, Rgb>): Promise<void> {
    if (!this.wired) throw new Error('2.4G 无线连接暂不支持实时灯效输出。')
    const table = buildStreamTable(colors, this.keyIndices)
    const started = Date.now()
    await this.lock(async () => {
      await this.writeAckWired(this.headerFrame(0x20, 8))
      for (let i = 0; i < 8; i++) {
        const chunk = table.subarray(i * 64, i * 64 + 64)
        await this.writeRawWired(this.featureFrame(chunk), 0)
      }
      await this.wiredCommit()
      this.lastFramePages = 1
      this.lastFrameGroups = 1
      this.lastFramePayloadBytes = table.length
    })
    this.lastFrameSendMs = Date.now() - started
  }

  async sendClearFrame(): Promise<void> {
    if (!this.wired) return
    const map = new Map<number, Rgb>()
    for (const key of this.keyIndices) map.set(key, { ...BLACK })
    await this.sendWiredStreamFrame(map)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    if (this.bulk && this.bulk !== this.control) this.bulk.close()
    this.control.close()
  }
}
