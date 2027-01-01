import type { HidConnection } from '../../../kit/node/hid-native'
import {
  BLACK,
  buildClockConfirmPayload,
  buildClockPayload,
  buildColorGroupPayload,
  buildEffectColorPayload,
  buildEffectPayload,
  buildFrame,
  buildPerKeyPayload,
  buildStaticColorPayload,
  frameChecksum,
  type ColorGroup,
  type Rgb,
} from './k98-frames'
import type { MacroTableEntry } from './k98-keymap'

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))

const LAYER_KEY_MAPS: string[] = [
  'AAAAKQAAADUAAAArAAAAOQACAAAAAQAAAAAAAAAAAB4AAAAUAAAABAAAAAAACAAAAAAAOgAAAB8AAAAaAAAAFgAAAB0ABAAAAAAAOwAAACAAAAAIAAAABwAAABsAAAAAAAAAPAAAACEAAAAVAAAACQAAAAYAAAAAAAAAPQAAACIAAAAXAAAACgAAABkAAAAsAAAAPgAAACMAAAAcAAAACwAAAAUAAAAAAAAAPwAAACQAAAAYAAAADQAAABEAAAAAAAAAQAAAACUAAAAMAAAADgAAABAAAAAAAAAAQQAAACYAAAASAAAADwAAADYAAAAAAAAAQgAAACcAAAATAAAAMwAAADcNAAAAAAAAQwAAAC0AAAAvAAAANAAAADgAEAAAAAAARAAAAC4AAAAwAAAAAAAAAAAAAAAAAAAARQAAACoAAAAxAAAAKAAgAAAAAABQAAAAAAAAAAAAAAAAAAAAAAAAAFIAAABRAAAATAAAAEkAAABLAAAATgAAAAAAAABPAAAAAAAAAFMAAABfAAAAXAAAAFkAAABiAAAAAAAAAFQAAABgAAAAXQAAAFoAAAAABwAADQAAAFUAAABhAAAAXgAAAFsAAABjAAAAAAAAAFYAAABXAAAAAAAAAFgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU=',
  'CP8AAAAAAAAAAAAABwAAHQgAAAEIAwABAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAABAgACIwAAAAAAAAAAAAAAAAgCAAEAAAAAAgABigAAAAAAAAAAAAAAAAgEAAEAAAAABwAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgACAAAAAAAAAAABwAACgAAAAAAAAAACAMCAAAAAAAAAAAAAAAAAAAAAAAAAAAACAMBAAAAAAAAAABGAAAAAAAAAAAAAAAAAgAAtgAAAAAAAABHAAAAAAAAAAAAAAAAAgAAzQAAAAAAAABIAAAAAAAAAAAAAAAAAgAAtQAAAAAAAAAAAAAAAAgEAAIAAAAAAgAA4gAAAAAAAAAAAAAAAAgCAAIIAwACAgAA6gAAAAAAAAAAAAAAAAAAAAAAAAAAAgAA6QcAABwAAAAAAAAAAAgAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABKAAAATQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwAAGgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU=',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU=',
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU=',
]

const LAYER_MAPS: Uint8Array[] = LAYER_KEY_MAPS.map((text) => new Uint8Array(Buffer.from(text, 'base64')))

export interface StripLightingSettings {
  mode: number
  color: number
  brightness: number
  speed: number
}

export const DEFAULT_STRIP: StripLightingSettings = {
  mode: 0,
  color: 0,
  brightness: 4,
  speed: 4,
}

export interface StripBaseEffect {
  effectId: number
  brightness: number
  speed: number
  rainbow: boolean
}

export class K98Protocol {
  private wiredFeature: HidConnection | null = null
  private keepAliveToggle = 0
  private ambientStrip: StripLightingSettings = { ...DEFAULT_STRIP }
  private sideStrip: StripLightingSettings = { ...DEFAULT_STRIP }
  private lastEffectTable: Uint8Array | null = null
  private writeQueue: Promise<unknown> = Promise.resolve()
  private closed = false

  pageDelayMs = 6
  screenPageDelayMs = 70

  lastFramePages = 1
  lastFrameGroups = 0
  lastFramePayloadBytes = 0
  lastFrameSendMs = 0

  constructor(
    private readonly connection: HidConnection,
    private readonly ledCount = 119,
  ) {}

  get hasWiredFrame(): boolean {
    return this.wiredFeature !== null
  }

  attachWiredFeature(connection: HidConnection): void {
    this.wiredFeature = connection
  }

  private lock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task)
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  /**
   * Firmware occasionally stalls a 520-byte feature write for ~5 s and then fails
   * (error 121). One retry right after the stall usually succeeds, so a burst of
   * commands doesn't leave the keyboard in a half-applied state.
   */
  private lastPersistentWriteAt = 0

  private async writeFeatureWithRetry(connection: HidConnection, frame: Uint8Array): Promise<void> {
    try {
      await connection.setFeature(frame)
    } catch {
      await sleep(20)
      await connection.setFeature(frame)
    }
  }

  /**
   * Firmware stalls a burst of persistent 520-byte writes every ~20-40 commands
   * (error 121 after a ~5 s timeout). Back-to-back commands with a 50 ms gap did
   * not trigger it in stress tests, so keep a small cooldown after each persistent
   * write (static/effect/perkey/table). Stream frames are paced separately (~62 ms).
   */
  private async waitPersistentSlot(): Promise<void> {
    const wait = this.lastPersistentWriteAt + 50 - Date.now()
    if (wait > 0) await sleep(wait)
  }

  private markPersistentWrite(): void {
    this.lastPersistentWriteAt = Date.now()
  }

  setStripSettings(ambient: StripLightingSettings, side: StripLightingSettings): void {
    this.ambientStrip = this.normalizeStrip(ambient)
    this.sideStrip = this.normalizeStrip(side)
  }

  private normalizeStrip(value: StripLightingSettings): StripLightingSettings {
    return {
      mode: Math.max(0, Math.min(4, value.mode)),
      color: Math.max(0, Math.min(6, value.color)),
      brightness: Math.max(0, Math.min(4, value.brightness)),
      speed: Math.max(0, Math.min(4, value.speed)),
    }
  }

  private withStrips(table: Uint8Array): Uint8Array {
    if (table.length < 0x26) return table
    table[0x0d] = this.ambientStrip.mode
    table[0x0e] = this.ambientStrip.color
    table[0x0f] = this.ambientStrip.brightness
    table[0x10] = this.ambientStrip.speed
    table[0x22] = this.sideStrip.mode
    table[0x23] = this.sideStrip.color
    table[0x24] = this.sideStrip.brightness
    table[0x25] = this.sideStrip.speed
    return table
  }

  /** Wired realtime frame: 09 08 + 119 interleaved RGB (520-byte feature report). */
  async sendWiredFrame(colors: Map<number, Rgb> | Record<number, Rgb>): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) return
    const frame = new Uint8Array(520)
    frame[0] = 0x09
    frame[1] = 0x08
    frame[2] = 0x00
    frame[3] = 0x00
    frame[4] = 0x01
    frame[5] = 0x00
    frame[6] = 0x7a
    frame[7] = 0x01
    const entries = colors instanceof Map ? colors : new Map(Object.entries(colors).map(([k, v]) => [Number(k), v]))
    for (let led = 0; led < this.ledCount; led++) {
      const c = entries.get(led)
      if (!c) continue
      frame[8 + led * 3] = c.r
      frame[8 + led * 3 + 1] = c.g
      frame[8 + led * 3 + 2] = c.b
    }
    this.keepAliveToggle ^= 1
    frame[8 + 125 * 3 + 2] = this.keepAliveToggle

    await this.lock(async () => {
      await this.writeFeatureWithRetry(wired, frame)
      this.lastFramePages = 1
    })
  }

  /** Wired per-key persistent write: 09 06 planes -> 09 84 commit -> 09 04 effect table. */
  async sendWiredCustomFrame(colors: Map<number, Rgb> | Record<number, Rgb>): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) return
    const frame = new Uint8Array(520)
    frame[0] = 0x09
    frame[1] = 0x06
    frame[4] = 0x01
    frame[6] = 0x7a
    frame[7] = 0x01
    const entries = colors instanceof Map ? colors : new Map(Object.entries(colors).map(([k, v]) => [Number(k), v]))
    for (let led = 0; led < this.ledCount; led++) {
      const c = entries.get(led)
      if (!c) continue
      frame[8 + led] = c.r
      frame[134 + led] = c.g
      frame[260 + led] = c.b
    }
    const commit = new Uint8Array(520)
    commit[0] = 0x09
    commit[1] = 0x84
    commit[4] = 0x01
    commit[6] = 0x80

    const effectTable = this.withStrips(buildEffectPayload(21, 20, 5, false))
    const effectFrame = new Uint8Array(520)
    effectFrame[0] = 0x09
    effectFrame[1] = 0x04
    effectFrame[4] = 0x01
    effectFrame[6] = 0x80
    effectFrame.set(effectTable, 8)

    await this.lock(async () => {
      await this.waitPersistentSlot()
      await this.writeFeatureWithRetry(wired, frame)
      await this.writeFeatureWithRetry(wired, commit)
      await this.writeFeatureWithRetry(wired, effectFrame)
      this.lastEffectTable = effectTable
      this.lastFramePages = 1
      this.markPersistentWrite()
    })
  }

  async sendWiredEffect(
    effectId: number,
    brightness: number,
    speedLevel: number,
    rainbow: boolean,
    color: Rgb,
  ): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) return
    const colors = buildEffectColorPayload(color, rainbow, effectId)
    // 彩虹调色板原始长度 554 字节（无线可分页发送）；有线 520 字节 Feature 帧只装得下 512 字节，
    // 尾段才是带 5A A5 结束标记的完整 512 字节表。
    const payloadLen = Math.min(colors.length, 512)
    const payloadOffset = colors.length - payloadLen
    const effect = this.withStrips(buildEffectPayload(effectId, brightness, speedLevel, rainbow))

    const colorFrame = new Uint8Array(520)
    colorFrame[0] = 0x09
    colorFrame[1] = 0x0a
    colorFrame[4] = 0x01
    colorFrame[7] = 0x02
    colorFrame.set(colors.subarray(payloadOffset), 8)

    const commit = new Uint8Array(520)
    commit[0] = 0x09
    commit[1] = 0x84
    commit[4] = 0x01
    commit[6] = 0x80

    const effectFrame = new Uint8Array(520)
    effectFrame[0] = 0x09
    effectFrame[1] = 0x04
    effectFrame[4] = 0x01
    effectFrame[6] = 0x80
    effectFrame.set(effect, 8)

    await this.lock(async () => {
      await this.waitPersistentSlot()
      await this.writeFeatureWithRetry(wired, colorFrame)
      await this.writeFeatureWithRetry(wired, commit)
      await this.writeFeatureWithRetry(wired, effectFrame)
      this.lastEffectTable = effect
      this.lastFramePages = 1
      this.markPersistentWrite()
    })
  }

  async sendWiredStaticColor(color: Rgb): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) return
    const table = buildStaticColorPayload(color)
    const frame = new Uint8Array(520)
    frame[0] = 0x09
    frame[1] = 0x0a
    frame[4] = 0x01
    frame[7] = 0x02
    frame.set(table, 8)

    const commit = new Uint8Array(520)
    commit[0] = 0x09
    commit[1] = 0x84
    commit[4] = 0x01
    commit[6] = 0x80

    await this.lock(async () => {
      await this.waitPersistentSlot()
      await this.writeFeatureWithRetry(wired, frame)
      await this.writeFeatureWithRetry(wired, commit)
      this.lastFramePages = 1
      this.markPersistentWrite()
    })
  }

  slotOfModifier(bits: number): number {
    const table = LAYER_MAPS[0]
    for (let slot = 0; slot < 128; slot++) {
      const o = slot * 4
      if (table[o + 1] === bits && table[o + 3] === 0x00) return slot
    }
    return -1
  }

  findSlot(usage: number): number {
    return this.slotOfUsage(usage)
  }

  findModifierSlot(bits: number): number {
    return this.slotOfModifier(bits)
  }

  slotOfUsage(usage: number): number {
    const table = LAYER_MAPS[0]
    for (let slot = 0; slot < 128; slot++) {
      if (table[slot * 4 + 3] === usage) return slot
    }
    return -1
  }

  getDefaultSlotCode(layer: number, slot: number): number {
    layer = Math.max(0, Math.min(3, layer))
    if (slot < 0 || slot > 126) return 0
    const table = LAYER_MAPS[layer]
    const o = slot * 4
    return ((table[o] << 24) | (table[o + 1] << 16) | (table[o + 2] << 8) | table[o + 3]) >>> 0
  }

  async applySlotCodes(
    slotCodes: Map<number, number>,
    layer: number,
    baseTable: Uint8Array | null = null,
  ): Promise<void> {
    if (slotCodes.size === 0) return
    layer = Math.max(0, Math.min(3, layer))
    if (baseTable && baseTable.length !== 512) {
      throw new Error('键位底表长度不是 512 字节。')
    }
    const table = baseTable ? new Uint8Array(baseTable.subarray()) : new Uint8Array(LAYER_MAPS[layer].subarray())
    for (const [slot, code] of slotCodes) {
      if (slot < 0 || slot > 126) continue
      const o = slot * 4
      table[o] = (code >>> 24) & 0xff
      table[o + 1] = (code >>> 16) & 0xff
      table[o + 2] = (code >>> 8) & 0xff
      table[o + 3] = code & 0xff
    }
    // Tables written by the device firmware may come back with 0000 instead of
    // the 5A A5 terminator; normalize the tail before writing.
    table[508] = 0
    table[509] = 0
    table[510] = 0x5a
    table[511] = 0xa5
    await this.sendLayer(layer, table, !baseTable)
  }

  async readLayer(layer: number): Promise<Uint8Array> {
    const wired = this.wiredFeature
    if (!wired) throw new Error('键位读取仅支持有线连接。')
    layer = Math.max(0, Math.min(3, layer))
    const featLen = Math.max(wired.info.featureReportLength, 520)
    let lastError: Error | null = null
    // The firmware sometimes returns a block whose first bytes are garbage and
    // then recovers; whole-layer attempts with a slightly longer settle gap were
    // the only sequence that produced a reliable read on this unit (8 attempts,
    // 55 ms wait / 45 ms block gap, growing backoff).
    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        return await this.readLayerOnce(wired, featLen, layer)
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error))
        if (attempt >= 8) break
        await sleep(attempt >= 4 ? 220 : 110)
      }
    }
    throw lastError ?? new Error(`读取键位表失败（层 ${layer}）。`)
  }

  private async readLayerOnce(
    wired: HidConnection,
    featLen: number,
    layer: number,
  ): Promise<Uint8Array> {
    const table = new Uint8Array(512)
    const len = 0xfc
    const stride = 0xf8
    let covered = 0

    for (let block = 0; block * stride < table.length; block++) {
      const frame = new Uint8Array(featLen)
      frame[0] = 0x09
      frame[1] = 0x83
      frame[2] = ((block << 2) | layer) & 0xff
      frame[4] = 0x01
      frame[6] = len & 0xff
      frame[7] = (len >> 8) & 0xff

      const start = block * stride
      const overlap = Math.min(Math.max(0, covered - start), 16)
      const reply = await this.lock(async () => {
        await this.writeFeatureWithRetry(wired, frame)
        await sleep(55)
        const buf = await wired.getFeature(0x09, featLen)
        if (
          buf.length < 8 + len ||
          buf[0] !== 0x09 ||
          buf[1] !== 0x83 ||
          buf[2] !== frame[2]
        ) {
          throw new Error(`读取键位表失败（层 ${layer}，块 ${block}）。`)
        }
        for (let k = 0; k < overlap; k++) {
          if (buf[8 + k] === table[start + k]) continue
          throw new Error(`读回的键位表重叠区不一致（层 ${layer}，偏移 ${start + k}）。`)
        }
        return buf
      })
      const n = Math.min(len, table.length - start)
      for (let i = 0; i < n; i++) table[start + i] = reply[8 + i]
      covered = start + n
      await sleep(45)
    }

    // 设备写回的表可能没有 5A A5 结束标记（尾两字节为 0），空层也可能是
    // 全 0 表；两者都视为有效读回，写入前再补回 5A A5。
    const tailOk =
      (table[510] === 0x5a && table[511] === 0xa5) ||
      (table[510] === 0 && table[511] === 0)
    if (!tailOk) throw new Error('读回的键位表结束标记无效。')
    return table
  }

  private async sendLayer(index: number, table: Uint8Array, requireEscFirstSlot = true): Promise<void> {
    if (table.length !== 512) throw new Error('键位表长度不是 512，已取消写入。')
    if (table[508] !== 0 || table[509] !== 0 || table[510] !== 0x5a || table[511] !== 0xa5) {
      throw new Error('键位表缺少 5AA5 结束标记，已取消写入。')
    }
    if (requireEscFirstSlot && index === 0 && table[3] !== 0x29) {
      throw new Error('主键表首槽不是 Esc，已取消写入。')
    }
    if (this.hasWiredFrame) {
      await this.sendWiredLayer(index, table)
      return
    }
    await this.sendAsync(0x01, 0x01, table, 25, index)
    await sleep(300)
  }

  private async sendWiredLayer(index: number, table: Uint8Array): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) throw new Error('有线通道未就绪。')
    const frame = new Uint8Array(520)
    frame[0] = 0x09
    frame[1] = 0x03
    frame[2] = index & 0x03
    frame[4] = 0x01
    frame[6] = 0x00
    frame[7] = 0x02
    frame.set(table, 8)
    await this.lock(async () => {
      await this.writeFeatureWithRetry(wired, frame)
      this.lastFramePages = 1
    })
  }

  async sendScreenFrames(
    frames: Uint8Array[],
    intervalMs: number,
    onProgress?: (progress: number) => void,
  ): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) throw new Error('屏幕图像只支持 USB 有线连接。')
    if (frames.length === 0) return
    const frameBytes = 240 * 135 * 2
    const pageSize = 512
    const pages = Math.ceil(frameBytes / pageSize)

    await this.lock(async () => {
      const sendControl = async (flag: number, frameCount: number) => {
        const ctl = new Uint8Array(520)
        ctl[0] = 0x09
        ctl[1] = 0x0d
        ctl[2] = 0x00
        ctl[3] = 0x00
        ctl[4] = 0x01
        ctl[5] = 0x00
        ctl[6] = 0x05
        ctl[7] = 0x00
        ctl[8] = flag
        ctl[9] = frameCount
        ctl[11] = 0x5a
        await this.writeFeatureWithRetry(wired, ctl)
      }
      await sendControl(0x40, Math.min(frames.length, 255))

      for (let f = 0; f < frames.length; f++) {
        const data = frames[f]
        if (data.length < frameBytes) throw new Error('屏幕帧长度不足 240×135×2。')
        for (let p = 0; p < pages; p++) {
          const offset = p * pageSize
          const length = Math.min(pageSize, frameBytes - offset)
          const frame = new Uint8Array(520)
          frame[0] = 0x09
          frame[1] = 0x0c
          frame[2] = (f >> 8) & 0xff
          frame[3] = f & 0xff
          frame[4] = p & 0xff
          frame[6] = length & 0xff
          frame[7] = (length >> 8) & 0xff
          frame.set(data.subarray(offset, offset + length), 8)

          let sent = false
          for (let attempt = 0; attempt < 3 && !sent; attempt++) {
            try {
              await this.writeFeatureWithRetry(wired, frame)
              sent = true
            } catch (error) {
              if (attempt === 2) throw error
              await sleep(60)
            }
          }
          if (this.screenPageDelayMs > 0 && p < pages - 1) await sleep(this.screenPageDelayMs)
          onProgress?.((f * pages + p + 1) / (frames.length * pages))
        }
        if (f < frames.length - 1) {
          const gap = intervalMs > 0 ? intervalMs : this.screenPageDelayMs
          if (gap > 0) await sleep(gap)
        }
      }
      await sendControl(0x00, Math.min(frames.length, 255))
      this.lastFramePages = 1
    })
  }

  async applyMacroTable(table: MacroTableEntry[]): Promise<void> {
    const blocks: number[][] = []
    for (let index = 0; index < table.length; index++) {
      const { steps } = table[index]
      const label = table[index].name && table[index].name.trim() ? table[index].name : `M${index + 1}`
      const block: number[] = []
      const pushLabel = () => {
        const bytesLen = Math.min(label.length * 2, 0xff)
        block.push(bytesLen)
        for (const ch of label) {
          const code = ch.charCodeAt(0)
          block.push(code & 0xff, (code >> 8) & 0xff)
        }
      }
      if (steps.length === 0) {
        pushLabel()
        block.push(0x00)
        blocks.push(block)
        continue
      }
      const list = steps.map((s) => ({ ...s }))
      const last = list[list.length - 1]
      if (last.down) {
        list.push({ usage: last.usage, down: false, delayMs: 0, mouse: last.mouse })
      }
      pushLabel()
      block.push(list.some((x) => x.mouse) ? 0x20 : 0x00)
      const init = Math.max(0, Math.min(0xffff, list[0].delayMs))
      block.push((init >> 8) & 0xff, init & 0xff)
      for (let k = 0; k < list.length; k++) {
        const st = list[k]
        block.push(st.usage & 0xff)
        if (k === list.length - 1) break
        block.push((st.down ? 0x80 : 0x00) | (st.mouse ? 0x20 : 0x00))
        const d = Math.max(0, Math.min(0xffff, st.delayMs))
        block.push((d >> 8) & 0xff, d & 0xff)
      }
      blocks.push(block)
    }
    if (blocks.length === 0) return

    const headerSize = 4 + 4 * (blocks.length - 1)
    const baseId = 0x10 + (Date.now() & 0x3f)
    const payload: number[] = [headerSize & 0xff, (headerSize >> 8) & 0xff, baseId & 0xff, (baseId >> 8) & 0xff]
    let offset = headerSize
    for (let i = 0; i < blocks.length; i++) {
      if (i === 0) {
        offset += blocks[i].length
        continue
      }
      payload.push(offset & 0xff, (offset >> 8) & 0xff, blocks[i].length & 0xff, (blocks[i].length >> 8) & 0xff)
      offset += blocks[i].length
    }
    for (const b of blocks) payload.push(...b)
    const bytes = Uint8Array.from(payload)

    if (this.hasWiredFrame) {
      const wired = this.wiredFeature
      if (wired) {
        const frame = new Uint8Array(520)
        frame[0] = 0x09
        frame[1] = 0x05
        frame[4] = 0x01
        frame[6] = (bytes.length >> 8) & 0xff
        frame[7] = bytes.length & 0xff
        frame.set(bytes.subarray(0, Math.min(bytes.length, 512)), 8)
        await this.lock(async () => {
          await this.writeFeatureWithRetry(wired, frame)
          this.lastFramePages = 1
        })
        await sleep(150)
      }
      return
    }
    const pages = Math.max(1, Math.ceil(bytes.length / 14))
    await this.sendAsync(0x03, pages, bytes, 25)
  }

  async restoreKeyMaps(): Promise<void> {
    for (let i = 0; i < 4; i++) await this.sendLayer(i, LAYER_MAPS[i])
  }

  async restoreLayer(layer: number): Promise<void> {
    layer = Math.max(0, Math.min(3, layer))
    await this.sendLayer(layer, LAYER_MAPS[layer])
  }

  async applyKeyRemap(usageRemap: Map<number, number>, layer: number): Promise<void> {
    if (usageRemap.size === 0) return
    layer = Math.max(0, Math.min(3, layer))
    const table = new Uint8Array(LAYER_MAPS[layer].subarray())
    for (const [from, to] of usageRemap) {
      let patched = false
      for (let slot = 0; slot < 128; slot++) {
        const o = slot * 4
        if (table[o + 3] !== from) continue
        table[o + 3] = to
        patched = true
        break
      }
      if (patched) continue
      for (let slot = 0; slot < 127; slot++) {
        const o = slot * 4
        if (table[o] || table[o + 1] || table[o + 2] || table[o + 3]) continue
        table[o] = 0
        table[o + 1] = 0
        table[o + 2] = 0
        table[o + 3] = to
        break
      }
    }
    await this.sendLayer(layer, table)
  }

  async sendAsync(
    command: number,
    kind: number,
    data: Uint8Array,
    pageDelayMs = 15,
    layer = -1,
  ): Promise<void> {
    await this.lock(async () => {
      const pages = Math.max(1, Math.ceil(data.length / 14))
      for (let page = 0; page < pages; page++) {
        const offset = page * 14
        const length = Math.min(14, data.length - offset)
        let frame: Uint8Array
        if (layer >= 0) {
          frame = new Uint8Array(20)
          frame[0] = 0x13
          frame[1] = command
          frame[2] = pages & 0xff
          frame[3] = page & 0xff
          frame[4] = (((layer & 0x0f) << 4) | (length & 0x0f)) & 0xff
          frame.set(data.subarray(offset, offset + length), 5)
          frame[19] = frameChecksum(frame)
        } else {
          frame = buildFrame(command, kind, page, data.subarray(offset, offset + length))
        }
        await this.connection.write(frame)
        await this.delayPages(pageDelayMs)
      }
    })
  }

  /**
   * Mirrors SinoWealthProtocol.DelayPagesAsync: on Windows a plain setTimeout(6)
   * sleeps ~15.6 ms, so sleep the coarse part and spin the last 1-2 ms.
   */
  private async delayPages(ms: number): Promise<void> {
    if (ms <= 0) return
    if (ms > 2) {
      await sleep(ms - 1)
      const start = process.hrtime.bigint()
      while (process.hrtime.bigint() - start < 1_000_000n) {
        // spin the last ~1 ms
      }
      return
    }
    const targetNs = BigInt(ms) * 1_000_000n
    const start = process.hrtime.bigint()
    while (process.hrtime.bigint() - start < targetNs) {
      // spin
    }
  }

  async sendRaw(frame: Uint8Array): Promise<void> {
    await this.lock(async () => {
      await this.connection.write(frame)
    })
  }

  async sendStreamKeepAlive(): Promise<void> {
    if (this.hasWiredFrame) return
    const frame = buildFrame(0x88, 1, 0, new Uint8Array(14), 35)
    await this.sendRaw(frame)
  }

  async sendAudioColor(color: Rgb): Promise<void> {
    if (this.hasWiredFrame) return
    const payload = new Uint8Array(14)
    payload[0] = color.r
    payload[1] = color.g
    payload[2] = color.b
    const frame = buildFrame(0x88, 1, 0, payload, 35)
    await this.sendRaw(frame)
  }

  async sendClear(): Promise<void> {
    if (this.hasWiredFrame) {
      const black = new Map<number, Rgb>()
      for (let i = 0; i < this.ledCount; i++) black.set(i, { ...BLACK })
      await this.sendWiredFrame(black)
      return
    }
    const payload = new Uint8Array(14)
    payload[2] = 0xff
    const frame = buildFrame(0x88, 1, 0, payload, 20)
    await this.sendRaw(frame)
  }

  async setStaticColor(color: Rgb): Promise<void> {
    if (this.hasWiredFrame) {
      await this.sendWiredStaticColor(color)
      return
    }
    await this.sendAsync(0x09, 0x25, buildStaticColorPayload(color))
  }

  async applyDeviceSettingsWithBaseline(
    tapMs: number,
    sleepUnits30s: number,
    debounceLevel: number,
    baseEffect: StripBaseEffect | null,
  ): Promise<void> {
    const table = this.lastEffectTable
      ? new Uint8Array(this.lastEffectTable.subarray())
      : baseEffect
        ? buildEffectPayload(baseEffect.effectId, baseEffect.brightness, baseEffect.speed, baseEffect.rainbow)
        : buildEffectPayload(1, 8, 2, false)
    table[3] = Math.max(0, Math.min(5, debounceLevel))
    table[22] = Math.max(0, Math.min(127, tapMs))
    table[24] = Math.max(0, Math.min(40, sleepUnits30s))
    this.withStrips(table)
    await this.sendEffectTable(table)
    this.lastEffectTable = table
  }

  async applyStrips(
    ambient: StripLightingSettings,
    side: StripLightingSettings,
    baseEffect: StripBaseEffect | null,
  ): Promise<void> {
    this.setStripSettings(ambient, side)
    const table = this.lastEffectTable
      ? new Uint8Array(this.lastEffectTable.subarray())
      : baseEffect
        ? buildEffectPayload(baseEffect.effectId, baseEffect.brightness, baseEffect.speed, baseEffect.rainbow)
        : buildEffectPayload(1, 16, 2, false)
    this.withStrips(table)
    await this.sendEffectTable(table)
    this.lastEffectTable = table
  }

  private async sendEffectTable(table: Uint8Array): Promise<void> {
    if (this.hasWiredFrame) {
      const wired = this.wiredFeature
      if (!wired) return
      const frame = new Uint8Array(520)
      frame[0] = 0x09
      frame[1] = 0x04
      frame[4] = 0x01
      frame[6] = 0x80
      frame.set(table, 8)
      const commit = new Uint8Array(520)
      commit[0] = 0x09
      commit[1] = 0x84
      commit[4] = 0x01
      commit[6] = 0x80
      await this.lock(async () => {
        await this.waitPersistentSlot()
        await this.writeFeatureWithRetry(wired, frame)
        await this.writeFeatureWithRetry(wired, commit)
        this.lastFramePages = 1
        this.markPersistentWrite()
      })
      return
    }
    await this.sendAsync(0x04, 0x0a, table, 24)
    await this.sendAsync(0x44, 0x01, new Uint8Array(0))
  }

  async applyEffect(
    effectId: number,
    brightness: number,
    speedLevel: number,
    rainbow: boolean,
    color: Rgb,
  ): Promise<void> {
    if (this.hasWiredFrame) {
      await this.sendWiredEffect(effectId, brightness, speedLevel, rainbow, color)
      return
    }
    await this.sendAsync(0x09, 0x25, buildEffectColorPayload(color, rainbow, effectId, brightness))
    await this.sendAsync(0x44, 0x01, new Uint8Array(0))
    await sleep(200)
    await this.sendAsync(0x44, 0x01, new Uint8Array(0))
    await sleep(200)
    const effectTable = this.withStrips(buildEffectPayload(effectId, brightness, speedLevel, rainbow))
    await this.sendAsync(0x04, 0x0a, effectTable, 24)
    await this.sendAsync(0x44, 0x01, new Uint8Array(0))
    this.lastEffectTable = effectTable
  }

  async sendColorGroups(groups: ColorGroup[]): Promise<void> {
    const payload = buildColorGroupPayload(groups, this.ledCount)
    if (payload.length === 0) {
      this.lastFrameGroups = 0
      this.lastFramePayloadBytes = 0
      this.lastFrameSendMs = 0
      return
    }
    this.lastFrameGroups = groups.filter((g) => g.keys.some((k) => k >= 0 && k < this.ledCount)).length
    this.lastFramePayloadBytes = payload.length
    const started = Date.now()
    await this.lock(async () => {
      const pages = Math.ceil(payload.length / 14)
      this.lastFramePages = Math.max(1, pages)
      for (let page = 0; page < pages; page++) {
        const off = page * 14
        const take = Math.min(14, payload.length - off)
        const frame = buildFrame(0x88, pages & 0xff, page, payload.subarray(off, off + take), (take + 16) & 0xff)
        await this.connection.write(frame)
        if (page < pages - 1) await this.delayPages(this.pageDelayMs)
      }
    })
    this.lastFrameSendMs = Date.now() - started
  }

  async setPerKey(
    colors: Map<number, Rgb> | Record<number, Rgb>,
    brightness: number,
    speedLevel: number,
  ): Promise<void> {
    if (this.hasWiredFrame) {
      await this.sendWiredCustomFrame(colors)
      return
    }
    const level = Math.max(0, Math.min(20, brightness))
    let target = colors
    if (level < 20) {
      const k = level / 20
      const scaled = new Map<number, Rgb>()
      const entries = colors instanceof Map ? colors : new Map(Object.entries(colors).map(([key, value]) => [Number(key), value]))
      for (const [index, color] of entries) {
        scaled.set(index, {
          r: Math.round(color.r * k),
          g: Math.round(color.g * k),
          b: Math.round(color.b * k),
        })
      }
      target = scaled
    }
    await this.sendAsync(0x02, 0x1b, buildPerKeyPayload(target))
    await sleep(200)
    await this.sendAsync(0x44, 0x01, new Uint8Array(0))
    await sleep(200)
    await this.sendAsync(0x44, 0x01, new Uint8Array(0))
    await sleep(200)
    const perKeyTable = this.withStrips(buildEffectPayload(21, brightness, speedLevel, false))
    await this.sendAsync(0x04, 0x0a, perKeyTable, 24)
    this.lastEffectTable = perKeyTable
  }

  async setPerKeyFast(colors: Map<number, Rgb> | Record<number, Rgb>): Promise<void> {
    const payload = buildPerKeyPayload(colors)
    await this.lock(async () => {
      const pages = Math.ceil(payload.length / 14)
      for (let page = 0; page < pages; page++) {
        const offset = page * 14
        const length = Math.min(14, payload.length - offset)
        const frame = buildFrame(0x02, 0x1b, page, payload.subarray(offset, offset + length))
        await this.connection.write(frame)
        if (page < pages - 1) await sleep(3)
      }
      await sleep(8)
      const commit = buildFrame(0x44, 0x01, 0, new Uint8Array(0))
      await this.connection.write(commit)
      await sleep(8)
      await this.connection.write(commit)
    })
  }

  async sendRawWired(command: number, sub: number, payload: Uint8Array): Promise<void> {
    const wired = this.wiredFeature
    if (!wired) throw new Error('有线通道未就绪。')
    const frame = new Uint8Array(520)
    frame[0] = 0x09
    frame[1] = command
    frame[2] = sub
    frame[4] = 0x01
    frame[6] = payload.length & 0xff
    frame[7] = (payload.length >> 8) & 0xff
    frame.set(payload, 8)
    await this.lock(async () => {
      await this.writeFeatureWithRetry(wired, frame)
      this.lastFramePages = 1
    })
  }

  async syncClock(now: Date): Promise<void> {
    const set = buildClockPayload(now)
    const confirm = buildClockConfirmPayload(now)
    if (this.hasWiredFrame) {
      await this.sendRawWired(0x0b, 0x01, set)
      await this.sendRawWired(0x0b, 0x01, confirm)
      return
    }
    await this.sendAsync(0x0b, 0x01, set)
    await this.sendAsync(0x0b, 0x01, confirm)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.connection.close()
    if (this.wiredFeature && this.wiredFeature !== this.connection) this.wiredFeature.close()
    this.wiredFeature = null
  }
}