/**
 * SinoWealth G5 read-only device identity primitives and identity adapter.
 *
 * This is the ONLY place that knows G5's 0x82 / 0x07+0x05 identity traffic.
 * The generic runtime sees an opaque lowercase hex token in the adapter's
 * scheme and never imports this file, a PSD, a keyboard or any G5 constant.
 *
 * Evidence boundary:
 *  - wired request/reply shape is from the real KS99 device-driver capture:
 *      setFeature 06 82 01 00 01 00 06 00 ...
 *      getFeature 06 82 01 00 01 00 06 00 <6 bytes> ...
 *    The fake HID layer changed VID/PID, not the feature reply bytes.
 *  - the wireless identity shape is from the 2026-12-29 real 258A:0150 dongle
 *    probe and the Lingbao/KS99 device firmwares:
 *      ping 13 07 -> 13 07 01 00 01 01 00 ... <sum of bytes 0..18>
 *      GET  13 05 -> 13 05 01 00 06 <6 PSD bytes> ... 00
 *    The dongle returns the six PSD bytes at report offset 5 (length byte at
 *    offset 4 = 6) and leaves the trailing checksum byte at 0. The device
 *    driver accepts that reply and matches the PSD against its 键位配置. The
 *    verified layout is therefore `G5_WIRELESS_IDENTITY_LAYOUT`; the 0x05
 *    reply trailer may be either the byte sum or 0.
 */
import type { G5Connection } from './sinowealth-g5-protocol'
import { G5_WIRELESS_FRAME_LENGTH, G5_WIRED_FRAME_LENGTH, G5_WIRED_REPORT_ID, buildWirelessFrame, wirelessChecksum } from './sinowealth-g5-protocol'
import type { HidInterfaceInfo } from './hid-native'
import type { IdentityAdapter, IdentityObservation } from './device-identity-runtime'

export const G5_IDENTITY_SCHEME = 'sinowealth-g5-psd.v1' as const
export const G5_WIRED_IDENTITY_COMMAND = 0x82 as const
export const G5_WIRELESS_PING_COMMAND = 0x07 as const
export const G5_WIRELESS_IDENTITY_COMMAND = 0x05 as const
export const G5_PSD_BYTES = 6 as const

/** Where the six identity bytes sit in a validated wireless payload. */
export interface G5WirelessIdentityLayout {
  /** Offset in the complete 20-byte report (payload starts at byte 5). */
  readonly offset: number
  readonly length: typeof G5_PSD_BYTES
}

/**
 * Verified on a real 258A:0150 dongle (2026-12-29) and matched by the Lingbao
 * and KS99 device firmwares: `13 05 01 00 06 <6 PSD bytes> ... 00`.
 * Pass `layout: null` to disable decoding for diagnostics-only probing.
 */
export const G5_WIRELESS_IDENTITY_LAYOUT: G5WirelessIdentityLayout = { offset: 5, length: G5_PSD_BYTES }

export type G5IdentityUnknownReason =
  | 'layout-unverified'
  | 'no-reply'
  | 'bad-frame'
  | 'device-error'
  | 'zero-identity'
  | 'transport-error'
  | 'ping-unconfirmed'
  | 'unsupported-channel'

export type G5IdentityReadResult =
  | { status: 'identity'; bytes: number[]; rawHex: string }
  | { status: 'unknown'; reason: G5IdentityUnknownReason; rawHex?: string }

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const hexOf = (bytes: ArrayLike<number>, max = bytes.length): string =>
  Array.from({ length: Math.min(max, bytes.length) }, (_, i) => bytes[i].toString(16).padStart(2, '0')).join('')

function traceLine(trace: ((line: string) => void) | undefined, line: string): void {
  if (trace) { try { trace(line) } catch { /* diagnostics never break probing */ } }
}

function enabledTrace(trace?: (line: string) => void): (line: string) => void {
  if (trace) return (line) => traceLine(trace, line)
  const runtimeProcess = Reflect.get(globalThis, 'process') as { env?: Record<string, string | undefined> } | undefined
  if (runtimeProcess?.env?.['TWOINHUB_G5_TRACE'] === '1') return (line) => console.error('[g5-identity] ' + line)
  return () => {}
}

/** Test-only timing injection; production keeps the captured RX/TX cadence. */
export interface G5IdentityTiming {
  preSetMs?: number
  postSetMs?: number
  pingTimeoutMs?: number
  replyTimeoutMs?: number
  pollTimeoutMs?: number
}

const DEFAULT_TIMING = { preSetMs: 15, postSetMs: 30, pingTimeoutMs: 300, replyTimeoutMs: 500, pollTimeoutMs: 120 }

/** Wired read-only identity. Bounded, strict envelope validation; never retries with other commands, never reads palette bytes. */
export async function readG5WiredIdentity(
  connection: G5Connection,
  options: { timing?: G5IdentityTiming; trace?: (line: string) => void } = {},
): Promise<G5IdentityReadResult> {
  const timing = { ...DEFAULT_TIMING, ...(options.timing ?? {}) }
  const trace = enabledTrace(options.trace)
  const header = new Uint8Array(G5_WIRED_FRAME_LENGTH)
  header[0] = G5_WIRED_REPORT_ID
  header[1] = G5_WIRED_IDENTITY_COMMAND
  header[2] = 1
  header[3] = 0
  header[4] = 1
  header[5] = 0
  header[6] = G5_PSD_BYTES
  header[7] = 0
  trace('wired request: ' + hexOf(header, 8))
  try {
    await delay(timing.preSetMs)
    await connection.setFeature(header)
    await delay(timing.postSetMs)
    const raw = await connection.getFeature(G5_WIRED_REPORT_ID, G5_WIRED_FRAME_LENGTH)
    const reply = Uint8Array.from(raw as ArrayLike<number>)
    const prefix = hexOf(reply, 14)
    trace('wired reply (' + reply.length + 'B): ' + prefix)
    // All fields below are present in the real capture reply. No masked command,
    // no partial acceptance, no retry with another index/length.
    if (reply.length < 8 + G5_PSD_BYTES) return { status: 'unknown', reason: 'bad-frame', rawHex: prefix }
    if (reply[0] !== G5_WIRED_REPORT_ID || reply[1] !== G5_WIRED_IDENTITY_COMMAND
      || reply[2] !== 1 || reply[3] !== 0 || reply[4] !== 1 || reply[5] !== 0
      || reply[6] !== G5_PSD_BYTES || reply[7] !== 0) {
      return { status: 'unknown', reason: 'bad-frame', rawHex: prefix }
    }
    const bytes = Array.from(reply.subarray(8, 8 + G5_PSD_BYTES))
    if (bytes.every((b) => b === 0)) return { status: 'unknown', reason: 'zero-identity', rawHex: prefix }
    return { status: 'identity', bytes, rawHex: prefix }
  } catch {
    return { status: 'unknown', reason: 'transport-error' }
  }
}

function isWirelessReportId(byte: number): boolean { return byte === 0x13 }

/**
 * Read-only wireless identity: bounded ping (0x07) confirmation first, then one
 * bounded GET (0x05) request. Never 0x06, never ODS/0x44/0x49, no zero padding.
 */
export async function readG5WirelessIdentity(
  connection: G5Connection,
  options: { layout?: G5WirelessIdentityLayout | null; timing?: G5IdentityTiming; trace?: (line: string) => void } = {},
): Promise<G5IdentityReadResult> {
  const timing = { ...DEFAULT_TIMING, ...(options.timing ?? {}) }
  const trace = enabledTrace(options.trace)
  const ping = buildWirelessFrame(G5_WIRELESS_PING_COMMAND, 1, 0, 0, 0, new Uint8Array(0))
  try {
    trace('wireless ping: ' + hexOf(ping))
    await connection.write(ping)
    // Real dongles echo the ping as a checksum-valid 20-byte reply
    // (`13 07 01 00 01 01 00 ... sum`). Only a checksum-valid, error-free echo
    // unlocks the 0x05 identity read.
    let acked = false
    const pingDeadline = Date.now() + Math.max(0, timing.pingTimeoutMs)
    while (Date.now() < pingDeadline) {
      const buffer = new Uint8Array(64)
      let count = 0
      try { count = await connection.read(buffer, Math.max(1, Math.min(timing.pollTimeoutMs, Math.max(1, pingDeadline - Date.now())))) } catch { continue }
      if (count <= 0) continue
      if (count !== G5_WIRELESS_FRAME_LENGTH) continue
      const reply = buffer.subarray(0, G5_WIRELESS_FRAME_LENGTH)
      trace('wireless ping candidate (' + count + 'B): ' + hexOf(reply))
      if (!isWirelessReportId(reply[0])) continue
      if (reply[19] !== wirelessChecksum(reply)) continue
      if ((reply[1] & 0x7f) !== G5_WIRELESS_PING_COMMAND) continue
      if ((reply[2] & 0x80) !== 0) return { status: 'unknown', reason: 'device-error', rawHex: hexOf(reply) }
      if (reply[3] !== 0) continue
      acked = true
      break
    }
    if (!acked) return { status: 'unknown', reason: 'ping-unconfirmed' }
    const request = buildWirelessFrame(G5_WIRELESS_IDENTITY_COMMAND, 1, 0, 0, 0, new Uint8Array(0))
    trace('wireless identity request: ' + hexOf(request))
    await connection.write(request)
    let rawHex: string | undefined
    const replyDeadline = Date.now() + Math.max(0, timing.replyTimeoutMs)
    while (Date.now() < replyDeadline) {
      const buffer = new Uint8Array(64)
      let count = 0
      try { count = await connection.read(buffer, Math.max(1, Math.min(timing.pollTimeoutMs, Math.max(1, replyDeadline - Date.now())))) } catch { continue }
      if (count <= 0) continue
      // Only exact, untruncated 20-byte frames are candidates. Short HID reads are
      // not zero-padded into a response.
      if (count !== G5_WIRELESS_FRAME_LENGTH) continue
      const reply = buffer.subarray(0, G5_WIRELESS_FRAME_LENGTH)
      rawHex = hexOf(reply)
      trace('wireless identity reply: ' + rawHex)
      if (!isWirelessReportId(reply[0])) continue
      // Real dongles leave the 0x05 trailer at 0; the synthetic/checksum form is accepted too.
      if (reply[19] !== wirelessChecksum(reply) && reply[19] !== 0) continue
      if ((reply[1] & 0x7f) !== G5_WIRELESS_IDENTITY_COMMAND) continue
      if ((reply[2] & 0x80) !== 0) return { status: 'unknown', reason: 'device-error', rawHex }
      // Total pages (low 7 bits) must be exactly one, index zero, payload 1..14.
      if ((reply[2] & 0x7f) !== 1 || reply[3] !== 0) return { status: 'unknown', reason: 'bad-frame', rawHex }
      const payloadLength = reply[4] & 0x0f
      if (payloadLength < 1 || payloadLength > 14) return { status: 'unknown', reason: 'bad-frame', rawHex }
      const layout = options.layout === undefined ? G5_WIRELESS_IDENTITY_LAYOUT : options.layout
      if (layout === null) return { status: 'unknown', reason: 'layout-unverified', rawHex }
      if (layout.length !== G5_PSD_BYTES || layout.offset < 5 || layout.offset + layout.length > 5 + payloadLength || layout.offset + layout.length > 19) {
        return { status: 'unknown', reason: 'bad-frame', rawHex }
      }
      const bytes = Array.from(reply.subarray(layout.offset, layout.offset + layout.length))
      if (bytes.every((b) => b === 0)) return { status: 'unknown', reason: 'zero-identity', rawHex }
      return { status: 'identity', bytes, rawHex }
    }
    return { status: 'unknown', reason: 'no-reply', ...(rawHex ? { rawHex } : {}) }
  } catch {
    return { status: 'unknown', reason: 'transport-error' }
  }
}

/** Lowercase 12-hex token, six nonzero bytes. Uppercase/CSV/array claims are invalid. */
export function validateG5PsdToken(token: string, _hidKey: string): string | null {
  if (!/^[0-9a-f]{12}$/.test(token)) return 'token must be 12 lowercase hexadecimal digits (six bytes)'
  const bytes = token.match(/../g)?.map((pair) => Number.parseInt(pair, 16)) ?? []
  if (bytes.length !== 6 || bytes.every((b) => b === 0)) return 'PSD must contain six bytes and not be all zero'
  return null
}

export interface G5IdentityAdapterOptions {
  /** Wireless PSD layout; defaults to the verified `{ offset: 5, length: 6 }`. Pass null to disable decoding. */
  layout?: G5WirelessIdentityLayout | null
  timing?: G5IdentityTiming
  trace?: (line: string) => void
}

export type G5Channel = 'wired' | 'wireless'

export interface G5IdentityCandidateMeta extends HidInterfaceInfo {}

export function createG5IdentityAdapter(options: G5IdentityAdapterOptions = {}): IdentityAdapter<G5IdentityCandidateMeta, G5Connection> {
  const layout = options.layout === undefined ? G5_WIRELESS_IDENTITY_LAYOUT : options.layout
  return {
    scheme: G5_IDENTITY_SCHEME,
    validateClaim: validateG5PsdToken,
    async observe(connection: G5Connection, input: { iface: G5IdentityCandidateMeta; hidKey: string; channel?: string; token: string }): Promise<IdentityObservation> {
      const result = input.channel === 'wired'
        ? await readG5WiredIdentity(connection, { timing: options.timing, trace: options.trace })
        : input.channel === 'wireless'
          ? await readG5WirelessIdentity(connection, { layout, timing: options.timing, trace: options.trace })
          : { status: 'unknown' as const, reason: 'unsupported-channel' as const }
      if (result.status === 'identity') {
        const observed = result.bytes.map((b) => b.toString(16).padStart(2, '0')).join('')
        return { observed, rawHex: result.rawHex, detail: { bytes: result.bytes } }
      }
      return { observed: null, reason: result.reason, ...(result.rawHex ? { rawHex: result.rawHex } : {}) }
    },
  }
}
