import {
  DEFAULT_POLLING_CODE_TO_RATE,
  DEFAULT_STAGE_COLORS,
  DEFAULT_DPI_VALUES,
  DPI_MAX,
  DPI_MIN,
  POLLING_RATE_TO_CODE,
  X1_BUTTON_IDS,
  clampDpi,
  hexToRgb,
  rgbToHex,
  type DpiStage,
  type MouseConfigPatch,
  type MouseParams,
} from '../../shared/config'
import { defaultActionForSlot, describeBinding, macroSlotNumberFromTuple, validateHardwareButtonTuple } from '../../shared/bindings'
import {
  planMacroSlotSync,
  stringFromUtf16le,
  utf16leBytes,
  MACRO_SLOT_LIMIT,
  MACRO_SPACE_TOTAL,
  type DeviceMacroSlotSnapshot,
  type MacroSyncResult,
  type MouseMacro,
} from '../../shared/macros'
import {
  X1_CMD,
  X1ChecksumError,
  X1EchoMismatchError,
  X1_REPORT_BYTES,
  X1StatusError,
  MACRO_CHUNK_BYTES,
  MACRO_SIZE_MAX,
  buildMacroCreateData,
  buildMacroDataGet,
  buildMacroDataSetChunk,
  buildMacroDataSizeGet,
  buildMacroDeleteData,
  buildMacroIdListGet,
  buildMacroNameGet,
  buildMacroNameSetChunk,
  buildMacroSpaceGet,
  buildActiveProfileSet,
  buildActiveStageSet,
  buildButtonGetData,
  buildButtonSetData,
  buildDpiAllSet,
  buildDpiStageColorGet,
  buildDpiStageColorSet,
  buildLedBrightnessSet,
  buildLedRgbSet,
  buildLedStateSet,
  buildLodSet,
  buildPollingSet,
  buildLowBatteryThresholdSet,
  buildProfileNameGet,
  buildProfileNameSet,
  buildSensorValueSet,
  buildSleepSecondsSet,
  buildX1Request,
  getSub,
  parseActiveProfileId,
  parseActiveStageId,
  parseBatteryPercent,
  parseButtonBinding,
  parseDpiAll,
  parseDpiStageColor,
  parseFirmwareVersion,
  parseLedBrightnessByte,
  parseLedOn,
  parseLedRgb,
  parseLowBatteryThreshold,
  parseMacroDataChunk,
  parseMacroIdList,
  parseMacroNameChunk,
  parseMacroSpaceInfo,
  parsePidVid,
  parsePolling,
  parseProfileCount,
  parseProfileIds,
  parseProfileNameBlock,
  parseSensorCode,
  parseSensorValue,
  parseSleepSeconds,
  parseX1Response,
  u16le,
  type X1Response,
} from './x1-protocol'

/** Structural subset of kit `HidConnection` used by X1 — lets tests inject an in-memory firmware link. */
export interface X1FeatureLink {
  setFeature(report: Uint8Array): Promise<void>
  getFeature(reportId: number, length: number): Promise<Uint8Array>
  close(): void
}

export interface X1DeviceStatus {
  batteryPercent: number | null
  powerCode: number | null
  charging: boolean
  firmware: string
  internalVendorId: number | null
  internalProductId: number | null
  latencyMs: number | null
  lastError: string | null
}

export interface X1DeviceOptions {
  /** 0x00 wired, 0x02 wireless — must match link. */
  modeByte: number
  link: X1FeatureLink
  /** Delay between SetFeature and GetFeature (device used 5/20/40ms by link mode). */
  settleMs?: number
  log?: (message: string) => void
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizeHex(color: string, fallback: string): string {
  const rgb = hexToRgb(color)
  return rgb ? rgbToHex(rgb.r, rgb.g, rgb.b) : fallback
}

export class X1Device {
  private queue: Promise<unknown> = Promise.resolve()
  private disposed = false
  private readonly settleMs: number
  private readonly log: (message: string) => void
  private lastLatencyMs: number | null = null
  private lastError: string | null = null

  constructor(private readonly options: X1DeviceOptions) {
    this.settleMs = options.settleMs ?? (options.modeByte === 0 ? 12 : 28)
    this.log = options.log ?? (() => {})
  }

  get closed(): boolean {
    return this.disposed
  }

  get lastLatency(): number | null {
    return this.lastLatencyMs
  }

  close(): void {
    if (this.disposed) return
    this.disposed = true
    this.options.link.close()
  }

  private serialize<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  /**
   * Status 0x00 / 0x02 are transient "busy / not ready yet" replies (seen right after a write and
   * while the 2.4G link resumes — docs: 短暂 st=0/st=2 后回到 st=1). Real firmware NACKs are
   * 0x03 / 0x05 and must surface immediately. Exception: `06:85` uses 0x02 for "macro slot has no
   * name", which callers treat as an empty name, so that command never retries.
   */
  private isTransientStatus(error: X1StatusError, group: number, sub: number): boolean {
    if (group === X1_CMD.macroName.group && sub === getSub(X1_CMD.macroName.sub)) return false
    return error.status === 0x00 || error.status === 0x02
  }

  /** Atomic SetFeature -> settle -> GetFeature transaction with echo/checksum validation. */
  private transact(
    group: number,
    sub: number,
    dataLength: number,
    data: ArrayLike<number> = [],
  ): Promise<X1Response> {
    return this.serialize(async () => {
      if (this.disposed) throw new Error('X1 控制连接已关闭')
      const packet = buildX1Request({ group, sub, dataLength, data, modeByte: this.options.modeByte })
      const t0 = Date.now()
      const maxAttempts = 5
      let lastErr: unknown = null
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          await this.options.link.setFeature(packet)
          await delay(this.settleMs + attempt * 6)
          // Drain up to 3 stale reports before re-sending SetFeature.
          for (let drain = 0; drain < 4; drain++) {
            const raw = await this.options.link.getFeature(0, X1_REPORT_BYTES)
            try {
              const parsed = parseX1Response(raw, group, sub)
              this.lastLatencyMs = Date.now() - t0
              this.lastError = null
              return parsed
            } catch (error) {
              if (error instanceof X1StatusError) throw error
              if (error instanceof X1EchoMismatchError || error instanceof X1ChecksumError) {
                lastErr = error
                await delay(4)
                continue
              }
              throw error
            }
          }
          await delay(12)
        } catch (error) {
          if (error instanceof X1StatusError) {
            if (!this.isTransientStatus(error, group, sub)) {
              this.lastError = error.message
              throw error
            }
            lastErr = error
            await delay(20 + attempt * 15)
          } else {
            lastErr = error
            await delay(20)
          }
        }
      }
      const message = lastErr instanceof Error ? lastErr.message : String(lastErr)
      this.lastError = message
      this.log(`X1 transaction failed group=0x${group.toString(16)} sub=0x${sub.toString(16)}: ${message}`)
      throw new Error(`小米鼠标 X1 通信超时（命令 0x${group.toString(16).padStart(2, '0')}:0x${sub.toString(16).padStart(2, '0')}）：${message}`)
    })
  }

  private get(cmd: { group: number; sub: number }, dataLength: number, data: ArrayLike<number> = []): Promise<X1Response> {
    return this.transact(cmd.group, getSub(cmd.sub), dataLength, data)
  }

  private set(cmd: { group: number; sub: number }, dataLength: number, data: ArrayLike<number> = []): Promise<X1Response> {
    return this.transact(cmd.group, cmd.sub, dataLength, data)
  }

  async readStatus(): Promise<X1DeviceStatus> {
    const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn()
      } catch {
        return fallback
      }
    }
    const battery = await safe(async () => parseBatteryPercent((await this.get(X1_CMD.battery, 1)).data), null)
    const powerCode = await safe(async () => (await this.get(X1_CMD.charger, 1)).data[0] ?? null, null)
    const firmwareRaw = await safe(async () => parseFirmwareVersion((await this.get(X1_CMD.firmware, 4)).data), '未知')
    const pidvid = await safe(async () => parsePidVid((await this.get(X1_CMD.pidVid, 4)).data), { vendorId: null, productId: null } as { vendorId: number | null; productId: number | null })
    const isWiredLink = this.options.modeByte === 0
    return {
      batteryPercent: battery,
      powerCode,
      // USB mode charges battery continuously; wireless powerCode 1 = battery, others report charge state.
      charging: isWiredLink || (powerCode !== null && powerCode !== 1 && powerCode !== 0),
      firmware: firmwareRaw,
      internalVendorId: pidvid.vendorId,
      internalProductId: pidvid.productId,
      latencyMs: this.lastLatencyMs,
      lastError: this.lastError,
    }
  }

  async readActiveProfileId(): Promise<number> {
    const r = await this.get(X1_CMD.activeProfile, 2)
    return parseActiveProfileId(r.data)
  }

  /** Lightweight read of the active DPI stage id (`05:81` data[1]) for background watching. */
  async readActiveDpiStageId(): Promise<number> {
    const r = await this.get(X1_CMD.dpiStage, 2)
    return parseActiveStageId(r.data) || 1
  }

  /** Active DPI stage + its current X/Y value and stage count (`05:81` + `05:84`). */
  async readActiveDpiSnapshot(): Promise<{ stageId: number; x: number; y: number; stageCount: number }> {
    const stageRes = await this.get(X1_CMD.dpiStage, 2)
    const stageId = parseActiveStageId(stageRes.data) || 1
    const dpiRes = await this.get(X1_CMD.dpiAll, 0x38)
    const dpiAll = parseDpiAll(dpiRes.data)
    const found = dpiAll.stages.find((stage) => stage.stageId === stageId) ?? dpiAll.stages[stageId - 1]
    return {
      stageId,
      x: found?.x ?? 0,
      y: found?.y ?? found?.x ?? 0,
      stageCount: dpiAll.count,
    }
  }

  async setActiveProfileId(profileId: number): Promise<void> {
    const id = Math.max(1, Math.min(16, Math.round(profileId)))
    await this.set(X1_CMD.activeProfile, 1, buildActiveProfileSet(id))
  }

  async readProfileIds(): Promise<number[]> {
    try {
      // Response is `[count][ids…]` — one byte per id once populated (6 slots → 7 bytes).
      const r = await this.get(X1_CMD.profileList, 32)
      return parseProfileIds(r.data)
    } catch {
      return [1, 2, 3]
    }
  }

  /** Onboard profile count via 02:81 (data[0]). */
  async readProfileCount(): Promise<number> {
    const r = await this.get(X1_CMD.profileCount, 1)
    return parseProfileCount(r.data)
  }

  /** Onboard profile name block read (02:87). */
  async readProfileName(profileId: number): Promise<string> {
    const r = await this.get(X1_CMD.profileBlock, 56, buildProfileNameGet(profileId))
    return parseProfileNameBlock(r.data).name
  }

  /**
   * Write an onboard profile name block (02:07) — also creates the slot on the device when
   * `profileId` is a new id (device firmware flow: best-effort 02:03 [id] then 02:07 block;
   * the device may reject 02:03 with status 0x03, which is ignored like the device firmware does).
   */
  async writeProfileName(profileId: number, name: string): Promise<void> {
    const id = Math.max(1, Math.min(16, Math.round(profileId)))
    try {
      await this.set(X1_CMD.profileSelect, 1, [id])
    } catch {
      // 02:03 answers 0x03 on current firmware; the 02:07 block write still applies.
    }
    await this.set(X1_CMD.profileBlock, 56, buildProfileNameSet(id, name))
  }

  /** Delete an onboard profile slot (02:04 [id]); switches away first when deleting the active slot. */
  async deleteProfileSlot(profileId: number): Promise<number[]> {
    const id = Math.max(1, Math.min(16, Math.round(profileId)))
    const ids = await this.readProfileIds()
    if (ids.length <= 1) throw new Error('至少保留一个板载配置档')
    if (!ids.includes(id)) return ids
    const active = await this.readActiveProfileId()
    if (active === id) {
      const fallback = ids.find((x) => x !== id)
      if (fallback) await this.setActiveProfileId(fallback)
    }
    await this.set(X1_CMD.deleteProfile, 1, [id])
    return this.readProfileIds()
  }

  /** Device profile reset (Set 02:05 [id]): firmware restores the slot's factory defaults (keeps its name). */
  async resetProfileSlot(profileId: number): Promise<void> {
    const id = Math.max(1, Math.min(16, Math.round(profileId)))
    await this.set(X1_CMD.resetProfile, 1, [id])
  }

  async readButtons(profileId: number): Promise<MouseParams['buttons']> {
    const out: MouseParams['buttons'] = []
    for (const buttonId of X1_BUTTON_IDS) {
      try {
        const r = await this.get(X1_CMD.button, 6, buildButtonGetData(profileId, buttonId))
        const b = parseButtonBinding(r.data)
        out.push({
          profileId,
          buttonId,
          type: b.type,
          code: b.code,
          param1: b.param1,
          param2: b.param2,
          label: describeBinding(b.type, b.code, b.param1, b.param2),
        })
      } catch (error) {
        this.log(`read button ${buttonId} failed: ${error instanceof Error ? error.message : String(error)}`)
        const def = defaultActionForSlot(buttonId)
        out.push({
          profileId,
          buttonId,
          type: def.type,
          code: def.code,
          param1: def.param1,
          param2: def.param2,
          label: def.label,
        })
      }
    }
    return out
  }

  /** Reads a complete parameter snapshot from the mouse (serialised on the transaction queue). */
  async readParams(stageColors: string[] = DEFAULT_STAGE_COLORS): Promise<MouseParams> {
    const [dpiAllRes, pollingRes, liftRes, angleRes, motionRes, rippleRes, sleepModeRes, sleepTimeRes, lowBatteryRes, ledOnRes, ledRgbRes, ledBrightRes] =
      await Promise.all([
        this.get(X1_CMD.dpiAll, 0x38),
        this.get(X1_CMD.polling, 2),
        this.get(X1_CMD.sensorLift, 3),
        this.get(X1_CMD.angleSnap, 2),
        this.get(X1_CMD.motionSync, 2),
        this.get(X1_CMD.ripple, 2),
        this.get(X1_CMD.autoSleep, 2),
        this.get(X1_CMD.timeToSleep, 3),
        // Verified on X1 (08:82); tolerate older firmware NACK without failing the whole read.
        this.get(X1_CMD.lowBattery, 1).catch(() => null),
        this.get(X1_CMD.ledState, 3, new Uint8Array([0, 1, 0])),
        this.get(X1_CMD.ledRgb, 5, new Uint8Array([0, 1, 0])),
        this.get(X1_CMD.ledBrightness, 3, new Uint8Array([0, 1, 0])),
      ]).then((results) => results)

    const dpiAll = parseDpiAll(dpiAllRes.data)
    const activeStageRaw = parseActiveStageId((await this.get(X1_CMD.dpiStage, 2)).data)
    const activeStageId = activeStageRaw || dpiAll.activeStageId || 1
    const count = Math.max(1, Math.min(6, dpiAll.count || 5))
    const stages: DpiStage[] = Array.from({ length: count }, (_, i) => {
      const found = dpiAll.stages.find((s) => s.stageId === i + 1) ?? dpiAll.stages[i]
      return {
        id: i + 1,
        x: clampDpi(found?.x ?? DEFAULT_DPI_VALUES[i] ?? 800),
        y: clampDpi(found?.y ?? found?.x ?? DEFAULT_DPI_VALUES[i] ?? 800),
        color: normalizeHex(stageColors[i] ?? '', DEFAULT_STAGE_COLORS[i % DEFAULT_STAGE_COLORS.length]),
      }
    })
    // Hardware DPI stage indicator colors (`05:85`) are the ground truth per stage.
    for (let i = 0; i < stages.length; i++) {
      try {
        const c = await this.getDpiStageColor(stages[i].id)
        stages[i].color = rgbToHex(c.r, c.g, c.b)
      } catch {
        // Keep persisted fallback when an old firmware NACKs stage color get.
      }
    }
    const activeStage = stages.find((s) => s.id === activeStageId) ?? stages[0]
    // Firmware has no separate X/Y-link flag: linked stages store x === y (see 05:84 dump).
    const xyLinked = stages.every((s) => s.x === s.y)

    const polling = parsePolling(pollingRes.data)
    const pollingRate = DEFAULT_POLLING_CODE_TO_RATE[polling.code] ?? 1000
    const profileId = await this.readActiveProfileId().catch(() => 1)
    const profileIds = await this.readProfileIds()
    const buttons = await this.readButtons(profileId)
    const sensorCode = await this.get(X1_CMD.sensorInfo, 4).then((r) => parseSensorCode(r.data)).catch(() => null)

    const brightnessByte = parseLedBrightnessByte(ledBrightRes.data)
    const rgb = parseLedRgb(ledRgbRes.data)

    return {
      profileId,
      profileIds: profileIds.length ? profileIds : [1, 2, 3],
      activeStageId: activeStage.id,
      stageCount: count,
      maxStageCount: 6,
      xyLinked,
      stages,
      pollingRate,
      lod: parseSensorValue(liftRes.data) ? 1 : 0,
      motionSync: parseSensorValue(motionRes.data) !== 0,
      rippleControl: parseSensorValue(rippleRes.data) !== 0,
      angleSnap: parseSensorValue(angleRes.data) !== 0,
      autoSleepEnabled: parseSensorValue(sleepModeRes.data) !== 0,
      sleepTimeSeconds: parseSleepSeconds(sleepTimeRes.data),
      lowBatteryThreshold: lowBatteryRes ? parseLowBatteryThreshold(lowBatteryRes.data) : 10,
      lighting: {
        enabled: parseLedOn(ledOnRes.data),
        brightness: Math.round((brightnessByte / 255) * 100),
        color: rgbToHex(rgb.r, rgb.g, rgb.b),
      },
      buttons,
      sensorCode,
    }
  }

  async getDpiStageColor(stageId: number): Promise<{ stageId: number; r: number; g: number; b: number }> {
    const r = await this.get(X1_CMD.dpiStageColor, 6, buildDpiStageColorGet(stageId))
    return parseDpiStageColor(r.data)
  }

  async writeDpiStageColor(stageId: number, hex: string, profileId = 0): Promise<void> {
    const rgb = hexToRgb(hex)
    if (!rgb) throw new Error(`无效的档位颜色：${hex}`)
    await this.set(X1_CMD.dpiStageColor, 5, buildDpiStageColorSet(stageId, rgb.r, rgb.g, rgb.b, profileId))
  }

  async readMacroName(macroId: number): Promise<string> {
    const rawBytes: number[] = []
    let totalByteLength = -1
    for (let offset = 0; offset < 400 && (totalByteLength < 0 || offset < totalByteLength); offset += MACRO_CHUNK_BYTES) {
      const r = await this.get(X1_CMD.macroName, 56, buildMacroNameGet(macroId, offset, MACRO_CHUNK_BYTES))
      const chunk = parseMacroNameChunk(r.data)
      totalByteLength = chunk.byteLength
      for (let i = 0; i < chunk.bytes.length && offset + i < 400; i++) rawBytes[offset + i] = chunk.bytes[i]
      if (totalByteLength === 0) return ''
      if (totalByteLength <= MACRO_CHUNK_BYTES) break
    }
    return stringFromUtf16le(rawBytes, totalByteLength >= 0 ? totalByteLength : undefined)
  }

  /** Reads `byteSize` bytes of macro data in ≤50-byte chunks (`06:86`); defaults to the slot's allocation size. */
  async readMacroDataBlock(macroId: number, byteSize?: number): Promise<number[]> {
    let size = byteSize && byteSize > 0 ? byteSize : 0
    if (!size) {
      try {
        size = u16le((await this.get(X1_CMD.macroDataSize, 6, buildMacroDataSizeGet(macroId))).data, 2)
      } catch {
        size = 0
      }
    }
    if (!size || size > MACRO_SIZE_MAX) size = 750
    const chunks = Math.max(1, Math.ceil(size / MACRO_CHUNK_BYTES))
    const out = new Array<number>(size).fill(0)
    for (let k = 0; k < chunks; k++) {
      const off = k * MACRO_CHUNK_BYTES
      const r = await this.get(X1_CMD.macroData, 56, buildMacroDataGet(macroId, off))
      const chunk = parseMacroDataChunk(r.data)
      for (let i = 0; i < MACRO_CHUNK_BYTES && off + i < size; i++) out[off + i] = chunk[i]
    }
    return out
  }

  /**
   * Reads the full device macro table (`06:81/82/83/85/86/87`).
   * `strict: true` (used by device → local sync, where the device is the source of truth) throws on
   * read failures instead of falling back to an empty table, so a timeout/NACK can never wipe the
   * local library. A `0x02` status from `06:85` means "slot has no name" and is kept as `''`.
   */
  async readMacroTable(options?: { strict?: boolean }): Promise<{
    count: number
    macroIds: number[]
    space: { flag: number; totalBytes: number; usedBytes: number } | null
    slots: DeviceMacroSlotSnapshot[]
  }> {
    const strict = options?.strict === true
    const fail = (step: string, error: unknown): never => {
      const msg = error instanceof Error ? error.message : String(error)
      throw new Error(`读取鼠标宏表失败（${step}）：${msg}`)
    }
    let count = 0
    try {
      count = (await this.get(X1_CMD.macroNum, 2)).data[0] ?? 0
    } catch (error) {
      if (strict) fail('数量', error)
      count = 0
    }
    let ids: number[] = []
    if (count > 0) {
      try {
        // `06:82` rejects a requested count larger than the actual macro count.
        const r = await this.get(X1_CMD.macroIdList, 56, buildMacroIdListGet(Math.min(count, 26)))
        ids = parseMacroIdList(r.data)
      } catch (error) {
        if (strict) fail('槽列表', error)
        ids = []
      }
      if (ids.length === 0 && strict) fail('槽列表', new Error('固件返回空槽列表'))
      if (ids.length === 0) {
        ids = Array.from({ length: Math.min(count, MACRO_SLOT_LIMIT) }, (_, i) => i + 1)
      }
    }
    let space: { flag: number; totalBytes: number; usedBytes: number } | null = null
    try {
      space = parseMacroSpaceInfo((await this.get(X1_CMD.macroSpace, 10, buildMacroSpaceGet())).data)
    } catch (error) {
      if (strict) fail('空间信息', error)
      space = null
    }
    const slots: DeviceMacroSlotSnapshot[] = []
    for (const macroId of ids) {
      let byteSize = 0
      try {
        byteSize = u16le((await this.get(X1_CMD.macroDataSize, 6, buildMacroDataSizeGet(macroId))).data, 2)
      } catch (error) {
        if (strict) fail(`槽 ${macroId} 大小`, error)
        byteSize = 0
      }
      let name = ''
      try {
        name = await this.readMacroName(macroId)
      } catch (error) {
        // 0x02 from 06:85 = the slot has no custom name (verified on real X1).
        const msg = error instanceof Error ? error.message : String(error)
        if (strict && !/0x0*2\b/i.test(msg)) fail(`槽 ${macroId} 名称`, error)
        name = ''
      }
      let data: number[] = []
      try {
        data = await this.readMacroDataBlock(macroId, byteSize || undefined)
      } catch (error) {
        if (strict) fail(`槽 ${macroId} 数据`, error)
        data = []
      }
      slots.push({ macroId, byteSize: byteSize || data.length, name, data })
    }
    return { count: ids.length || count, macroIds: ids, space, slots }
  }

  /** Creates a macro slot with an explicit allocation size (`Set 06:03 [idLo,idHi,sizeLo,sizeHi,0,0]`). */
  async createMacroSlot(macroId: number, size: number): Promise<void> {
    const id = Math.max(1, Math.min(32, Math.round(macroId)))
    const sz = Math.max(
      MACRO_CHUNK_BYTES,
      Math.min(MACRO_SIZE_MAX, Math.ceil(size / MACRO_CHUNK_BYTES) * MACRO_CHUNK_BYTES),
    )
    await this.set(X1_CMD.macroDataSize, 6, buildMacroCreateData(id, sz))
  }

  /** Deletes a macro slot (`Set 06:04 [idLo,idHi]`). */
  async deleteMacroSlot(macroId: number): Promise<void> {
    const id = Math.max(1, Math.min(32, Math.round(macroId)))
    await this.set(X1_CMD.macroDelete, 2, buildMacroDeleteData(id))
  }

  /** Writes a UTF-16LE macro name in ≤50-byte chunks (`06:05`) and verifies by reading it back (`06:85`). */
  async writeMacroName(macroId: number, name: string): Promise<void> {
    const bytes = utf16leBytes(name)
    if (bytes.length > 100) throw new Error('宏名称编码超过固件长度上限')
    for (let offset = 0; offset < bytes.length; offset += MACRO_CHUNK_BYTES) {
      await this.set(X1_CMD.macroName, 56, buildMacroNameSetChunk(macroId, offset, bytes.length, bytes))
    }
    if (bytes.length === 0) {
      // Setting an empty name is avoided by sync planner (keeps existing name), but handle safely.
      await this.set(X1_CMD.macroName, 56, buildMacroNameSetChunk(macroId, 0, 0, []))
    }
    const back = await this.readMacroName(macroId)
    if (back !== name) {
      throw new Error(`宏 ${macroId} 名称写入校验失败：期望「${name}」，读回「${back}」`)
    }
  }

  /** Writes the slot block in ≤50-byte chunks (`06:06`, b4=56) and verifies via `06:86` readback. */
  async writeMacroDataBlock(macroId: number, block: number[]): Promise<void> {
    if (block.length <= 0 || block.length > MACRO_SIZE_MAX) {
      throw new Error(`宏数据块长度必须在 1..${MACRO_SIZE_MAX} 字节之间，实际 ${block.length}`)
    }
    const chunks = Math.ceil(block.length / MACRO_CHUNK_BYTES)
    for (let k = 0; k < chunks; k++) {
      const off = k * MACRO_CHUNK_BYTES
      await this.set(X1_CMD.macroData, 56, buildMacroDataSetChunk(macroId, off, block.slice(off, off + MACRO_CHUNK_BYTES)))
    }
    const back = await this.readMacroDataBlock(macroId, block.length)
    for (let i = 0; i < block.length; i++) {
      if (back[i] !== (block[i] & 0xff)) {
        throw new Error(`宏 ${macroId} 数据写入校验失败（字节偏移 ${i}）`)
      }
    }
  }

  /**
   * Syncs the dynamic macro library to the device:
   * reads the device macro table → deletes unused slots (descending) → (re)creates missing or
   * resized slots (`06:03`) → writes only changed slots (name/data) with readback verification.
   * Slots with unverified/unsupported actions are reported in `skipped` with exact step reasons.
   */
  async syncMacros(macros: MouseMacro[]): Promise<MacroSyncResult> {
    const table = await this.readMacroTable()
    const plan = planMacroSlotSync(table.slots, macros)
    if (plan.space.used > MACRO_SPACE_TOTAL) {
      throw new Error(`宏存储空间不足：需要 ${plan.space.used} 字节，设备上限 ${MACRO_SPACE_TOTAL} 字节`)
    }
    for (const id of plan.deletes) await this.deleteMacroSlot(id)
    for (const c of plan.creates) await this.createMacroSlot(c.macroId, c.size)
    const synced: MacroSyncResult['synced'] = []
    for (const w of plan.writes) {
      if (w.writeName) await this.writeMacroName(w.macroId, w.name)
      if (w.dataBlock) await this.writeMacroDataBlock(w.macroId, w.dataBlock)
      synced.push({ id: w.localId, macroId: w.macroId, wroteData: w.writeData, wroteName: w.writeName })
    }
    return {
      ok: true,
      synced,
      unchanged: plan.unchanged,
      skipped: plan.skipped,
      updatedButtonCount: 0,
    }
  }

  /**
   * Clears all macro button tuples pointing at `macroIdNum` across ALL onboard profiles back to
   * their slot defaults, and verifies by `04:81` readback. Falls back to temporarily activating
   * a profile only if firmware ignores non-active profile writes. Restores original active profile.
   */
  async clearMacroButtonBindings(macroIdNum: number): Promise<{
    currentProfileId: number
    currentProfileCount: number
    allProfilesCount: number
    perProfileCounts: Record<number, number>
  }> {
    const originalActive = await this.readActiveProfileId().catch(() => 1)
    const profileIds = await this.readProfileIds()
    const perProfileCounts: Record<number, number> = {}
    let allProfilesCount = 0
    let currentProfileCount = 0
    let switched = false
    try {
      for (const pid of profileIds) {
        const btns = await this.readButtons(pid)
        const hits = btns.filter(
          (b) => macroSlotNumberFromTuple(b.type, b.code, b.param1) === macroIdNum,
        )
        perProfileCounts[pid] = hits.length
        allProfilesCount += hits.length
        if (pid === originalActive) currentProfileCount = hits.length
        if (hits.length === 0) continue

        const defaults = hits.map((h) => {
          const def = defaultActionForSlot(h.buttonId)
          return { buttonId: h.buttonId, type: def.type, code: def.code, param1: def.param1, param2: def.param2 }
        })
        await this.writeButtonBindings(pid, defaults)
        const verify = await this.readButtons(pid)
        const verified = defaults.every((d) => {
          const got = verify.find((v) => v.buttonId === d.buttonId)
          return Boolean(got && got.type === d.type && got.code === d.code && got.param1 === d.param1 && got.param2 === d.param2)
        })
        if (!verified) {
          await this.setActiveProfileId(pid)
          switched = true
          await this.writeButtonBindings(pid, defaults)
        }
      }
    } finally {
      if (switched || (await this.readActiveProfileId().catch(() => originalActive)) !== originalActive) {
        await this.setActiveProfileId(originalActive)
      }
    }
    return { currentProfileId: originalActive, currentProfileCount, allProfilesCount, perProfileCounts }
  }

  async writeButtonBindings(
    profileId: number,
    bindings: Array<{ buttonId: number; type: number; code: number; param1?: number; param2?: number }>,
  ): Promise<void> {
    for (const b of bindings) {
      await this.set(X1_CMD.button, 6, buildButtonSetData({
        profileId,
        buttonId: b.buttonId,
        type: b.type,
        code: b.code,
        param1: b.param1 ?? 0,
        param2: b.param2 ?? 0,
      }))
    }
  }

  async resetButtonsToDefault(profileId: number): Promise<void> {
    await this.writeButtonBindings(
      profileId,
      X1_BUTTON_IDS.map((id) => {
        const def = defaultActionForSlot(id)
        return { buttonId: id, type: def.type, code: def.code, param1: def.param1, param2: def.param2 }
      }),
    )
  }

  /**
   * Applies only fields present in `patch` (and differing from `current`), then re-reads
   * affected state from firmware so callers always get the device's stored truth.
   */
  async applyPatch(
    patch: MouseConfigPatch,
    current: MouseParams,
    stageColors: string[],
  ): Promise<MouseParams> {
    // Profile switch: switch board profile first and reload everything for that profile.
    if (patch.profileId !== undefined && patch.profileId !== current.profileId) {
      await this.setActiveProfileId(patch.profileId)
      const fresh = await this.readParams(stageColors)
      const rest: MouseConfigPatch = { ...patch }
      delete rest.profileId
      if (Object.keys(rest).length > 0) return this.applyPatch(rest, fresh, stageColors)
      return fresh
    }

    // DPI: if stages values/count/stage selection changed, use atomic DPIAll write (verified on X1).
    const mergedStages: DpiStage[] = current.stages.map((s) => {
      const incoming = patch.stages?.find((p) => p.id === s.id)
      return incoming
        ? {
            ...s,
            x: clampDpi(incoming.x),
            y: clampDpi(incoming.y),
            color: normalizeHex(incoming.color ?? s.color, s.color),
          }
        : { ...s }
    })
    if (patch.stageCount !== undefined) {
      const targetCount = Math.max(1, Math.min(6, Math.round(patch.stageCount)))
      while (mergedStages.length < targetCount) {
        const nextId = mergedStages.length + 1
        mergedStages.push({
          id: nextId,
          x: clampDpi(DEFAULT_DPI_VALUES[nextId - 1] ?? 1600),
          y: clampDpi(DEFAULT_DPI_VALUES[nextId - 1] ?? 1600),
          color: stageColors[nextId - 1] ?? DEFAULT_STAGE_COLORS[(nextId - 1) % DEFAULT_STAGE_COLORS.length],
        })
      }
      mergedStages.splice(targetCount)
    }
    const nextActiveStageId = patch.activeStageId !== undefined ? patch.activeStageId : current.activeStageId
    const activeStageValid = mergedStages.some((s) => s.id === nextActiveStageId)
    const effectiveActiveStageId = activeStageValid ? nextActiveStageId : mergedStages[0]?.id ?? 1
    const nextXyLinked = patch.xyLinked !== undefined ? patch.xyLinked : current.xyLinked

    if (nextXyLinked) {
      for (const s of mergedStages) s.y = s.x
    }

    const stagesChanged = mergedStages.some(
      (s, i) => current.stages[i]?.x !== s.x || current.stages[i]?.y !== s.y,
    )
    const dpiTableDirty =
      stagesChanged || patch.stageCount !== undefined || nextXyLinked !== current.xyLinked

    if (dpiTableDirty) {
      const payload = buildDpiAllSet(mergedStages, effectiveActiveStageId, nextXyLinked, current.profileId)
      await this.set(X1_CMD.dpiAll, payload.dataLength, payload.data)
    } else if (effectiveActiveStageId !== current.activeStageId) {
      await this.set(X1_CMD.dpiStage, 2, buildActiveStageSet(effectiveActiveStageId, current.profileId))
    }

    // DPI stage indicator colors (`05:05`): write changed/new stage colors, then verify via `readParams`.
    for (const stage of mergedStages) {
      if (stage.id > 6) continue
      const prevColor = current.stages.find((s) => s.id === stage.id)?.color
      const isNewStage = stage.id > current.stageCount
      if (isNewStage || normalizeHex(stage.color, '') !== normalizeHex(prevColor ?? '', '__none__')) {
        if (normalizeHex(stage.color, '') !== '') {
          await this.writeDpiStageColor(stage.id, stage.color, current.profileId)
        }
      }
    }

    // Polling rate
    if (patch.pollingRate !== undefined && patch.pollingRate !== current.pollingRate) {
      const code = POLLING_RATE_TO_CODE[patch.pollingRate]
      if (!code) throw new Error(`不支持的回报率：${patch.pollingRate}Hz`)
      await this.set(X1_CMD.polling, 2, buildPollingSet(code, current.profileId))
    }

    // Sensor toggles / LOD
    if (patch.lod !== undefined && patch.lod !== current.lod) {
      await this.set(X1_CMD.sensorLift, 3, buildLodSet(patch.lod ? 1 : 0))
    }
    if (patch.motionSync !== undefined && patch.motionSync !== current.motionSync) {
      await this.set(X1_CMD.motionSync, 2, buildSensorValueSet(patch.motionSync ? 1 : 0))
    }
    if (patch.rippleControl !== undefined && patch.rippleControl !== current.rippleControl) {
      await this.set(X1_CMD.ripple, 2, buildSensorValueSet(patch.rippleControl ? 1 : 0))
    }
    if (patch.angleSnap !== undefined && patch.angleSnap !== current.angleSnap) {
      await this.set(X1_CMD.angleSnap, 2, buildSensorValueSet(patch.angleSnap ? 1 : 0))
    }

    // Sleep
    if (patch.autoSleepEnabled !== undefined && patch.autoSleepEnabled !== current.autoSleepEnabled) {
      await this.set(X1_CMD.autoSleep, 2, buildSensorValueSet(patch.autoSleepEnabled ? 1 : 0))
    }
    if (patch.sleepTimeSeconds !== undefined && patch.sleepTimeSeconds !== current.sleepTimeSeconds) {
      await this.set(X1_CMD.timeToSleep, 3, buildSleepSecondsSet(patch.sleepTimeSeconds))
    }
    if (patch.lowBatteryThreshold !== undefined) {
      const threshold = Math.max(0, Math.min(100, Math.round(patch.lowBatteryThreshold)))
      if (threshold !== current.lowBatteryThreshold) {
        await this.set(X1_CMD.lowBattery, 1, buildLowBatteryThresholdSet(threshold))
      }
    }

    // Lighting
    if (patch.lighting) {
      if (patch.lighting.enabled !== undefined && patch.lighting.enabled !== current.lighting.enabled) {
        await this.set(X1_CMD.ledState, 3, buildLedStateSet(patch.lighting.enabled))
      }
      if (patch.lighting.brightness !== undefined && patch.lighting.brightness !== current.lighting.brightness) {
        const byte = Math.round((Math.max(0, Math.min(100, patch.lighting.brightness)) / 100) * 255)
        await this.set(X1_CMD.ledBrightness, 3, buildLedBrightnessSet(byte))
      }
      if (patch.lighting.color !== undefined && patch.lighting.color !== current.lighting.color) {
        const rgb = hexToRgb(patch.lighting.color)
        if (!rgb) throw new Error(`无效的颜色值：${patch.lighting.color}`)
        await this.set(X1_CMD.ledRgb, 5, buildLedRgbSet(rgb.r, rgb.g, rgb.b))
      }
    }

    // Buttons (only changed tuples; reject unverified tuple kinds before touching hardware)
    if (patch.buttons && patch.buttons.length > 0) {
      for (const b of patch.buttons) {
        const reason = validateHardwareButtonTuple(b)
        if (reason) throw new Error(`按键 ${b.buttonId} 配置未通过验证：${reason}`)
      }
      const changed = patch.buttons.filter((b) => {
        const old = current.buttons.find((o) => o.buttonId === b.buttonId)
        if (!old) return true
        return (
          old.type !== b.type ||
          old.code !== b.code ||
          old.param1 !== (b.param1 ?? 0) ||
          old.param2 !== (b.param2 ?? 0)
        )
      })
      if (changed.length > 0) await this.writeButtonBindings(current.profileId, changed)
    }

    return this.readParams(stageColors)
  }

  // Expose DPI bounds helpers for tests/consumers without re-implementing.
  static get dpiBounds(): { min: number; max: number } {
    return { min: DPI_MIN, max: DPI_MAX }
  }
}
