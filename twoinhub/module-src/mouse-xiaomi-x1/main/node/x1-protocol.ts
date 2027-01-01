/**
 * Xiaomi Mouse X1 vendor HID protocol (Feature reports on MI_02, VID 0x2717).
 *
 * Frame format (65 bytes on SetFeature/GetFeature):
 *   b[0]      report ID = 0
 *   b[1]      status (0 on request, 1 = success on response; 3 / 5 = firmware NACK)
 *   b[2]      command group   (0x01 system, 0x02 profile, 0x03 LED, 0x04 buttons, 0x05 DPI,
 *                              0x07 sensor, 0x08 power/sleep)
 *   b[3]      sub command     (Get sub = Set sub | 0x80; response echoes group and sub)
 *   b[4]      data byte count (TX requests use fixed field capacity, e.g. 0x38 for DPI all)
 *   b[5]      link mode byte  (0x00 wired USB, 0x02 2.4G wireless — verified on real X1)
 *   b[6]      reserved 0
 *   b[7..]    payload data
 *   b[63..64] uint16 LE checksum = sum(b[0..62]) & 0xFFFF (recomputed by device on replies)
 *
 * All layouts below were cross-checked against the device `XiaoMiMouseLibrary.dll`
 * (`SDK/XIAOMI_MOUSE`) and verified on real X1 firmware V1012 over wired USB.
 */

export const X1_REPORT_BYTES = 65
export const X1_PAYLOAD_MAX = 56 // indices 7..62 (before checksum)
export const X1_USAGE_PAGE = 0xffff
export const X1_USAGE = 0x01

export interface X1CommandDef {
  group: number
  sub: number // set sub; get sub = sub | 0x80
}

export const X1_CMD = {
  firmware: { group: 0x01, sub: 0x07 },
  pidVid: { group: 0x01, sub: 0x04 },
  polling: { group: 0x01, sub: 0x09 },
  activeProfile: { group: 0x02, sub: 0x06 },
  profileList: { group: 0x02, sub: 0x02 },
  /** Onboard profile count (Get 02:81 → data[0] = count). */
  profileCount: { group: 0x02, sub: 0x01 },
  /** Onboard profile block Get 02:87 / Set 02:07: `[id][00][00][lenLo lenHi][UTF-16LE name …]` (len = bytes). */
  profileBlock: { group: 0x02, sub: 0x07 },
  /** device firmware sends Set 02:03 [id] before a 02:07 block write (device may answer 0x03; ignored). */
  profileSelect: { group: 0x02, sub: 0x03 },
  /** Delete an onboard profile slot: Set 02:04 [id] (device switches away from it first if active). */
  deleteProfile: { group: 0x02, sub: 0x04 },
  /** Device reset current profile: Set 02:05 [id] — restores that slot's factory defaults (keeps its name / slot list). */
  resetProfile: { group: 0x02, sub: 0x05 },
  ledState: { group: 0x03, sub: 0x01 },
  ledRgb: { group: 0x03, sub: 0x02 },
  ledBrightness: { group: 0x03, sub: 0x03 },
  button: { group: 0x04, sub: 0x01 },
  dpiStage: { group: 0x05, sub: 0x01 },
  activeDpi: { group: 0x05, sub: 0x02 },
  dpiAll: { group: 0x05, sub: 0x04 },
  /** DPI stage indicator color: Set 05:05 (b4=5), Get 05:85 (b4=6) — data [flag, stageId, R, G, B]. */
  dpiStageColor: { group: 0x05, sub: 0x05 },
  /** Macro table commands (group 0x06): count, ID list, per-slot byte size, name, data, space info. */
  macroNum: { group: 0x06, sub: 0x01 },
  macroIdList: { group: 0x06, sub: 0x02 },
  /** Get 06:83 = read a slot's allocation size; Set 06:03 = create a slot with given size. */
  macroDataSize: { group: 0x06, sub: 0x03 },
  /** Delete a macro slot: Set 06:04 [idLo, idHi] (b4=2). */
  macroDelete: { group: 0x06, sub: 0x04 },
  macroName: { group: 0x06, sub: 0x05 },
  macroData: { group: 0x06, sub: 0x06 },
  macroSpace: { group: 0x06, sub: 0x07 },
  sensorInfo: { group: 0x07, sub: 0x01 },
  sensorLift: { group: 0x07, sub: 0x02 },
  ripple: { group: 0x07, sub: 0x03 },
  angleSnap: { group: 0x07, sub: 0x04 },
  motionSync: { group: 0x07, sub: 0x05 },
  battery: { group: 0x08, sub: 0x01 },
  /** Low-battery LED warning threshold: Get 08:82 (data[0] = 0..100), Set 08:02 (data[0] = threshold). */
  lowBattery: { group: 0x08, sub: 0x02 },
  charger: { group: 0x08, sub: 0x03 },
  autoSleep: { group: 0x08, sub: 0x04 },
  timeToSleep: { group: 0x08, sub: 0x05 },
} as const satisfies Record<string, X1CommandDef>

export class X1ProtocolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'X1ProtocolError'
  }
}

/** Response did not belong to the in-flight command (stale feature report) — retryable. */
export class X1EchoMismatchError extends X1ProtocolError {
  constructor(message = 'X1 回包与请求命令不匹配') {
    super(message)
    this.name = 'X1EchoMismatchError'
  }
}

export class X1ChecksumError extends X1ProtocolError {
  constructor(message = 'X1 回包校验和不正确') {
    super(message)
    this.name = 'X1ChecksumError'
  }
}

/** Firmware explicitly rejected the command with a NACK status byte — do not blindly retry. */
export class X1StatusError extends X1ProtocolError {
  readonly status: number
  readonly group: number
  readonly sub: number

  constructor(status: number, group: number, sub: number) {
    super(describeNack(status, group, sub))
    this.name = 'X1StatusError'
    this.status = status
    this.group = group
    this.sub = sub
  }
}

function describeNack(status: number, group: number, sub: number): string {
  if (status === 0x05) {
    return `鼠标拒绝了控制请求（状态 0x05，命令 ${group.toString(16).padStart(2, '0')}:${sub.toString(16).padStart(2, '0')}）。若使用 2.4G，链路可能正在待机或鼠标处于休眠/非当前无线模式，请移动鼠标唤醒或切换连接模式后重试。`
  }
  if (status === 0x03) {
    return `设备参数校验未通过（状态 0x03，命令 ${group.toString(16).padStart(2, '0')}:${sub.toString(16).padStart(2, '0')}）。`
  }
  return `设备返回错误状态 0x${status.toString(16).padStart(2, '0')}（命令 ${group.toString(16).padStart(2, '0')}:${sub.toString(16).padStart(2, '0')}）。`
}

export function x1Checksum(buf: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < 63; i++) sum = (sum + buf[i]) & 0xffff
  return sum
}

export function applyX1Checksum(buf: Uint8Array): Uint8Array {
  const sum = x1Checksum(buf)
  buf[63] = sum & 0xff
  buf[64] = (sum >> 8) & 0xff
  return buf
}

export function hasValidX1Checksum(buf: Uint8Array): boolean {
  if (buf.length < X1_REPORT_BYTES) return false
  return (buf[63] | (buf[64] << 8)) === x1Checksum(buf)
}

export interface X1RequestOptions {
  group: number
  sub: number // raw sub (use getSub(sub) for reads)
  dataLength: number
  data?: ArrayLike<number>
  modeByte: number // 0 wired, 2 wireless
}

export function getSub(setSub: number): number {
  return setSub | 0x80
}

export function buildX1Request(options: X1RequestOptions): Uint8Array {
  const buf = new Uint8Array(X1_REPORT_BYTES)
  buf[0] = 0
  buf[1] = 0
  buf[2] = options.group & 0xff
  buf[3] = options.sub & 0xff
  buf[4] = options.dataLength & 0xff
  buf[5] = options.modeByte & 0xff
  buf[6] = 0
  const src = options.data ?? []
  const max = Math.min(src.length, X1_PAYLOAD_MAX)
  for (let i = 0; i < max; i++) buf[7 + i] = src[i] & 0xff
  return applyX1Checksum(buf)
}

export interface X1Response {
  group: number
  sub: number
  dataLength: number
  data: Uint8Array
}

export function parseX1Response(raw: Uint8Array, expectedGroup: number, expectedSub: number): X1Response {
  if (raw.length < X1_REPORT_BYTES) {
    throw new X1ProtocolError(`X1 回包长度不足：${raw.length}`)
  }
  if (raw[2] !== expectedGroup || raw[3] !== expectedSub) {
    throw new X1EchoMismatchError(
      `X1 回包回显不符：期望 ${expectedGroup.toString(16)}:${expectedSub.toString(16)}，收到 ${raw[2].toString(16)}:${raw[3].toString(16)}`,
    )
  }
  if (!hasValidX1Checksum(raw)) {
    throw new X1ChecksumError()
  }
  if (raw[1] !== 0x01) {
    throw new X1StatusError(raw[1], expectedGroup, expectedSub)
  }
  const dataLength = Math.max(0, Math.min(X1_PAYLOAD_MAX, raw[4]))
  const readCount = Math.max(dataLength, Math.min(8, X1_PAYLOAD_MAX))
  return {
    group: raw[2],
    sub: raw[3],
    dataLength,
    data: Uint8Array.from(raw.subarray(7, 7 + Math.min(X1_PAYLOAD_MAX, readCount))),
  }
}

export function u16le(buf: ArrayLike<number>, index: number): number {
  return (buf[index] | (buf[index + 1] << 8)) & 0xffff
}

// --- Pure payload builders / parsers (verified byte offsets) ---

export function parseBatteryPercent(data: Uint8Array): number {
  return Math.max(0, Math.min(100, data[0] ?? 0))
}

export function parseFirmwareVersion(data: Uint8Array): string {
  const code = u16le(data, 0)
  if (!code) return '未知'
  return `V${code.toString(16).toUpperCase()}`
}

export function parsePidVid(data: Uint8Array): { vendorId: number; productId: number } {
  return { vendorId: u16le(data, 0), productId: u16le(data, 2) }
}

export interface X1PollingInfo {
  /** Profile selector echoed by the device: 0 = current/active profile, 1..16 = explicit id. */
  selector: number
  code: number
}

export function parsePolling(data: Uint8Array): X1PollingInfo {
  return { selector: data[0] ?? 0, code: data[1] ?? 0 }
}

/** Set 01:09: `[selector][rateCode]` — selector 0 targets the current active profile. */
export function buildPollingSet(rateCode: number, selector = 0): Uint8Array {
  return new Uint8Array([selector & 0xff, rateCode & 0xff])
}

export interface X1RawDpiStage {
  stageId: number
  x: number
  y: number
}

export interface X1DpiAllInfo {
  /** Profile selector echoed by the device: 0 = current/active profile, 1..16 = explicit id. */
  selector: number
  activeStageId: number
  count: number
  stages: X1RawDpiStage[]
}

/**
 * 05:84 response layout (verified on device): `[selector][activeStageId][count][stageId,xLo,xHi,yLo,yHi]…`.
 * DPI stages/active stage are stored per onboard profile — request with data[0]=0 reads the active
 * profile, data[0]=<id> reads that profile. X/Y linkage is implicit: linked stages have x === y.
 */
export function parseDpiAll(data: Uint8Array): X1DpiAllInfo {
  const selector = data[0] ?? 0
  const activeStageId = data[1] ?? 1
  const count = Math.max(0, Math.min(12, data[2] ?? 0))
  const stages: X1RawDpiStage[] = []
  for (let i = 0; i < count; i++) {
    const off = 3 + i * 5
    if (off + 5 > data.length) break
    stages.push({
      stageId: data[off] || i + 1,
      x: u16le(data, off + 1),
      y: u16le(data, off + 3),
    })
  }
  return { selector, activeStageId, count: stages.length, stages }
}

/**
 * Set 05:04 DPI-all block: byte0 is the profile selector (0 = current active profile — callers
 * switch the active profile first). X/Y linkage is expressed by the x/y values themselves.
 */
export function buildDpiAllSet(
  stages: Array<{ id: number; x: number; y: number }>,
  activeStageId: number,
  xyLinked: boolean,
  selector = 0,
): { dataLength: number; data: Uint8Array } {
  const data = new Uint8Array(X1_PAYLOAD_MAX)
  // byte0 = profile selector (device firmware writes the explicit profile id here; 0 = current active)
  data[0] = selector & 0xff
  data[1] = activeStageId & 0xff
  data[2] = stages.length & 0xff
  stages.slice(0, 12).forEach((stage, i) => {
    const off = 3 + i * 5
    data[off] = stage.id & 0xff
    data[off + 1] = stage.x & 0xff
    data[off + 2] = (stage.x >> 8) & 0xff
    const y = xyLinked ? stage.x : stage.y
    data[off + 3] = y & 0xff
    data[off + 4] = (y >> 8) & 0xff
  })
  // Device TX uses fixed dataLength 0x38 (verified via dry-run capture of device DLL).
  return { dataLength: 0x38, data }
}

export function parseActiveStageId(data: Uint8Array): number {
  return data[1] ?? 1
}

export function buildActiveStageSet(stageId: number, selector = 0): Uint8Array {
  return new Uint8Array([selector & 0xff, stageId & 0xff])
}

export interface X1ActiveDpi {
  flag: number
  x: number
  y: number
}

export function parseActiveDpi(data: Uint8Array): X1ActiveDpi {
  return { flag: data[0] ?? 0, x: u16le(data, 1), y: u16le(data, 3) }
}

export function buildActiveDpiSet(xyLinked: boolean, x: number, y: number): Uint8Array {
  const out = new Uint8Array([xyLinked ? 0 : 1, 0, 0, 0, 0])
  out[1] = x & 0xff
  out[2] = (x >> 8) & 0xff
  out[3] = y & 0xff
  out[4] = (y >> 8) & 0xff
  return out
}

export function parseSensorValue(data: Uint8Array): number {
  return data[1] ?? 0
}

export function buildSensorValueSet(value: number): Uint8Array {
  return new Uint8Array([0, value & 0xff])
}

/** LOD Set takes level at payload index 2 (`b[9]`), whereas Get reports level at `b[8]` (verified on X1). */
export function buildLodSet(level: number): Uint8Array {
  return new Uint8Array([0, 0, level ? 1 : 0])
}

export function parseSleepSeconds(data: Uint8Array): number {
  return u16le(data, 1)
}

export function buildSleepSecondsSet(seconds: number): Uint8Array {
  const s = Math.max(10, Math.min(65535, Math.round(seconds)))
  return new Uint8Array([0, s & 0xff, (s >> 8) & 0xff])
}

/** Low-battery warning threshold percentage (0..100); 0 disables the red LED blink alert. */
export function parseLowBatteryThreshold(data: Uint8Array): number {
  return Math.max(0, Math.min(100, Math.round(data[0] ?? 10)))
}

export function buildLowBatteryThresholdSet(percent: number): Uint8Array {
  const v = Math.max(0, Math.min(100, Math.round(percent)))
  return new Uint8Array([v])
}

export function parseLedOn(data: Uint8Array): boolean {
  return (data[2] ?? 0) !== 0
}

export function buildLedStateSet(on: boolean): Uint8Array {
  return new Uint8Array([0, 1, on ? 1 : 0])
}

export function parseLedRgb(data: Uint8Array): { r: number; g: number; b: number } {
  return { r: data[2] ?? 0, g: data[3] ?? 0, b: data[4] ?? 0 }
}

export function buildLedRgbSet(r: number, g: number, b: number): Uint8Array {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return new Uint8Array([0, 1, c(r), c(g), c(b)])
}

export function parseLedBrightnessByte(data: Uint8Array): number {
  return data[2] ?? 255
}

export function buildLedBrightnessSet(byte: number): Uint8Array {
  return new Uint8Array([0, 1, Math.max(0, Math.min(255, Math.round(byte)))])
}

export interface X1RawButtonBinding {
  profileId: number
  buttonId: number
  type: number
  code: number
  param1: number
  param2: number
}

export function parseButtonBinding(data: Uint8Array): X1RawButtonBinding {
  return {
    profileId: data[0] ?? 0,
    buttonId: data[1] ?? 0,
    type: data[2] ?? 0,
    code: data[3] ?? 0,
    param1: data[4] ?? 0,
    param2: data[5] ?? 0,
  }
}

export function buildButtonGetData(profileId: number, buttonId: number): Uint8Array {
  return new Uint8Array([profileId & 0xff, buttonId & 0xff, 0])
}

export function buildButtonSetData(binding: X1RawButtonBinding): Uint8Array {
  return new Uint8Array([
    binding.profileId & 0xff,
    binding.buttonId & 0xff,
    binding.type & 0xff,
    binding.code & 0xff,
    binding.param1 & 0xff,
    binding.param2 & 0xff,
  ])
}

export function parseActiveProfileId(data: Uint8Array): number {
  return data[0] || 1
}

export function buildActiveProfileSet(profileId: number): Uint8Array {
  return new Uint8Array([profileId & 0xff])
}

export function parseProfileIds(data: Uint8Array): number[] {
  const count = Math.max(0, Math.min(16, data[0] ?? 0))
  if (count === 0) return [1]
  // Two encodings observed on the same firmware: `[count][byte id]…` (e.g. `06 01 02 03 04 05 06`
  // → 6 slots) and `[count][uint16 LE id]…` (e.g. `02 01 00 03 00` → [1, 3]). Try 16-bit first,
  // fall back to byte-per-id when the 16-bit reading is out of range.
  const wide: number[] = []
  for (let i = 0; i < count; i++) {
    const id = (data[1 + i * 2] ?? 0) | ((data[2 + i * 2] ?? 0) << 8)
    if (id <= 0 || id > 16) {
      wide.length = 0
      break
    }
    wide.push(id)
  }
  if (wide.length === count && new Set(wide).size === count) return wide
  const ids: number[] = []
  for (let i = 0; i < count; i++) {
    const v = data[1 + i] ?? 0
    if (v) ids.push(v)
  }
  return ids.length ? ids : [1]
}

/** Onboard profile count (Get 02:81). */
export function parseProfileCount(data: Uint8Array): number {
  return Math.max(0, Math.min(16, data[0] ?? 0))
}

/** Name block length in bytes for UTF-16LE text. */
export const PROFILE_NAME_BLOCK_BYTES = 56
export const PROFILE_NAME_MAX_CHARS = 24
/** Read request payload for the name block of `profileId` (len field = max name bytes). */
export function buildProfileNameGet(profileId: number): Uint8Array {
  const len = PROFILE_NAME_MAX_CHARS * 2
  return new Uint8Array([profileId & 0xff, 0, 0, len & 0xff, (len >> 8) & 0xff])
}

/** Set 02:07 name block: `[id][00][00][lenLo lenHi][UTF-16LE name, zero-padded to 56B]`. */
export function buildProfileNameSet(profileId: number, name: string): Uint8Array {
  const out = new Uint8Array(PROFILE_NAME_BLOCK_BYTES)
  out[0] = profileId & 0xff
  const chars = Array.from(name).slice(0, PROFILE_NAME_MAX_CHARS)
  const bytes = Math.min(chars.length * 2, PROFILE_NAME_BLOCK_BYTES - 5)
  out[3] = bytes & 0xff
  out[4] = (bytes >> 8) & 0xff
  for (let i = 0; i < bytes / 2; i++) {
    const code = chars[i].charCodeAt(0)
    out[5 + i * 2] = code & 0xff
    out[6 + i * 2] = (code >> 8) & 0xff
  }
  return out
}

/** Parse a 02:07/02:87 name block: `[id][00][00][lenLo lenHi][UTF-16LE name]` (len = bytes). */
export function parseProfileNameBlock(data: Uint8Array): { id: number; name: string } {
  const id = data[0] ?? 0
  const len = ((data[3] ?? 0) | ((data[4] ?? 0) << 8)) & 0xffff
  const maxBytes = Math.min(len, Math.max(0, (data.length - 5) & ~1))
  let name = ''
  for (let i = 0; i + 1 < maxBytes; i += 2) {
    const code = (data[5 + i] ?? 0) | ((data[6 + i] ?? 0) << 8)
    if (!code) break
    name += String.fromCharCode(code)
  }
  return { id, name: name.trim() }
}

export function parseSensorCode(data: Uint8Array): number {
  return data[1] || data[0] || 0
}

export function u32le(buf: ArrayLike<number>, index: number): number {
  return ((buf[index] & 0xff) | ((buf[index + 1] & 0xff) << 8) | ((buf[index + 2] & 0xff) << 16) | ((buf[index + 3] & 0xff) << 24)) >>> 0
}

/* -------- DPI stage color (05:05 / 05:85 — verified on real X1 V1012) -------- */

export function buildDpiStageColorGet(stageId: number): Uint8Array {
  return new Uint8Array([0, stageId & 0xff, 0, 0, 0, 0])
}

export function buildDpiStageColorSet(stageId: number, r: number, g: number, b: number, selector = 0): Uint8Array {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return new Uint8Array([selector & 0xff, stageId & 0xff, c(r), c(g), c(b)])
}

/** RX data layout: `[flag, stageId, R, G, B]` (stage color is stored per stage, flag byte ignored by firmware). */
export function parseDpiStageColor(data: Uint8Array): { stageId: number; r: number; g: number; b: number } {
  return { stageId: data[1] ?? 0, r: data[2] ?? 0, g: data[3] ?? 0, b: data[4] ?? 0 }
}

/* -------- Macro table (group 0x06 — verified on real X1 V1012 + device DLL dry-run) -------- */

/** Wire chunk size for macro name/data transfers (50 bytes per 06:06 / 06:86 frame). */
export const MACRO_CHUNK_BYTES = 50
/** Per-macro allocation ceiling accepted by firmware (tested: 16384 ok, 32768 rejected). */
export const MACRO_SIZE_MAX = 16384
/** Shared macro storage budget reported by 06:87 (bytes). */
export const MACRO_SPACE_TOTAL = 49792
export const MACRO_CMD_DATA_LENGTH = 56 // b4 = 0x38 on macro name/data multi-byte commands

/** 06:82 ID list request (b4=56): data `[count,0,0,0,...0]`; RX `data[0]`=count, u16LE IDs from `data[4]`. */
export function buildMacroIdListGet(maxCount = 24): Uint8Array {
  const out = new Uint8Array(MACRO_CMD_DATA_LENGTH)
  out[0] = Math.min(64, Math.max(1, Math.round(maxCount)))
  return out
}

export function parseMacroIdList(data: Uint8Array): number[] {
  const count = Math.max(0, Math.min(24, data[0] ?? 0))
  const ids: number[] = []
  for (let i = 0; i < count; i++) {
    const id = u16le(data, 4 + i * 2)
    if (id > 0 && id < 0xffff) ids.push(id)
  }
  return ids
}

/** 06:83 slot size request (b4=6): req `[idLo,idHi,0,0,0,0]`; RX `u16le(data,2)` = byte size. */
export function buildMacroDataSizeGet(macroId: number): Uint8Array {
  return new Uint8Array([macroId & 0xff, (macroId >> 8) & 0xff, 0, 0, 0, 0])
}

/** Set 06:03 create macro slot (b4=6): `[idLo,idHi,sizeLo,sizeHi,0,0]` — NO leading zero byte. */
export function buildMacroCreateData(macroId: number, size: number): Uint8Array {
  const s = Math.max(1, Math.min(MACRO_SIZE_MAX, Math.round(size)))
  return new Uint8Array([
    macroId & 0xff,
    (macroId >> 8) & 0xff,
    s & 0xff,
    (s >> 8) & 0xff,
    0,
    0,
  ])
}

/** Set 06:04 delete macro slot (b4=2): `[idLo,idHi]`. */
export function buildMacroDeleteData(macroId: number): Uint8Array {
  return new Uint8Array([macroId & 0xff, (macroId >> 8) & 0xff])
}

/** 06:87 space info request (b4=10): req 10 zero bytes; RX flag `data[0]`, total u32 `data[2..5]`, used u32 `data[6..9]`. */
export function buildMacroSpaceGet(): Uint8Array {
  return new Uint8Array(10)
}

export function parseMacroSpaceInfo(data: Uint8Array): { flag: number; totalBytes: number; usedBytes: number } {
  return { flag: data[0] ?? 0, totalBytes: u32le(data, 2), usedBytes: u32le(data, 6) }
}

/** 06:86 GetMacroData chunk: data `[idLo,idHi, offLo,offHi, 0,0, ...50 zeros]`; RX payload in `data[6..55]`. */
export function buildMacroDataGet(macroId: number, offset: number): Uint8Array {
  const out = new Uint8Array(MACRO_CMD_DATA_LENGTH)
  out[0] = macroId & 0xff
  out[1] = (macroId >> 8) & 0xff
  out[2] = offset & 0xff
  out[3] = (offset >> 8) & 0xff
  return out
}

/** 06:06 SetMacroData chunk: data `[idLo,idHi, offLo,offHi, 0,0, ...50 packed bytes]` (b4=56). */
export function buildMacroDataSetChunk(macroId: number, offset: number, chunk: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(MACRO_CMD_DATA_LENGTH)
  out[0] = macroId & 0xff
  out[1] = (macroId >> 8) & 0xff
  out[2] = offset & 0xff
  out[3] = (offset >> 8) & 0xff
  for (let i = 0; i < MACRO_CHUNK_BYTES; i++) {
    out[6 + i] = chunk && i < chunk.length ? chunk[i] & 0xff : 0
  }
  return out
}

/** Extract the 50-byte chunk payload from a `GetMacroData` response `data` (`data[6..55]`). */
export function parseMacroDataChunk(data: Uint8Array): number[] {
  const out: number[] = []
  for (let i = 0; i < MACRO_CHUNK_BYTES; i++) out.push(data[6 + i] & 0xff)
  return out
}

/** 06:85 GetMacroName request (b4=56): `[idLo,idHi, offLo,offHi, totalOrReqLo,Hi, ...0]`; RX byteLen at `data[4..5]`, UTF-16LE at `data[6..]`. */
export function buildMacroNameGet(macroId: number, offset: number, reqLen = 50): Uint8Array {
  const out = new Uint8Array(MACRO_CMD_DATA_LENGTH)
  out[0] = macroId & 0xff
  out[1] = (macroId >> 8) & 0xff
  out[2] = offset & 0xff
  out[3] = (offset >> 8) & 0xff
  out[4] = reqLen & 0xff
  out[5] = (reqLen >> 8) & 0xff
  return out
}

/** 06:05 SetMacroName chunk (b4=56): `data[4..5]` = total UTF-16LE byte length, `data[2..3]` = byte offset. */
export function buildMacroNameSetChunk(
  macroId: number,
  offset: number,
  totalByteLength: number,
  nameBytes: ArrayLike<number>,
): Uint8Array {
  const out = new Uint8Array(MACRO_CMD_DATA_LENGTH)
  out[0] = macroId & 0xff
  out[1] = (macroId >> 8) & 0xff
  out[2] = offset & 0xff
  out[3] = (offset >> 8) & 0xff
  out[4] = totalByteLength & 0xff
  out[5] = (totalByteLength >> 8) & 0xff
  for (let i = 0; i < MACRO_CHUNK_BYTES && offset + i < nameBytes.length; i++) {
    out[6 + i] = nameBytes[offset + i] & 0xff
  }
  return out
}

export function parseMacroNameChunk(data: Uint8Array): { offset: number; byteLength: number; bytes: number[] } {
  const byteLength = Math.max(0, Math.min(4096, u16le(data, 4)))
  const bytes: number[] = []
  for (let i = 0; i < MACRO_CHUNK_BYTES; i++) bytes.push(data[6 + i] & 0xff)
  return { offset: u16le(data, 2), byteLength, bytes }
}
