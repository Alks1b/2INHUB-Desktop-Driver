import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const dist = process.env.NODE_S99_DIST
const P = require(join(dist, 's99-protocol.cjs'))
const K = require(join(dist, 's99-keymap.cjs'))
const D = require(join(dist, 's99-device.cjs'))

const FAST_TIMING = {
  sendBufferWaitMs: 2,
  wiredPacketGapMs: 1,
  wiredWriteGapMs: 1,
  minWriteWaitMs: 1,
  functionInfoExtraMs: 1,
  versionExtraMs: 1,
  wirelessBlockPageExtraMs: 1,
  wirelessBlockSettleMs: 5,
  wirelessMacroExtraMs: 1,
  wirelessReadKeyExtraMs: 1,
  evisionAckTimeoutMs: 15,
  evisionAckTimeoutWirelessMs: 15,
  readTimeoutWiredMs: 40,
  readTimeoutWirelessMs: 40,
  readRetries: 2,
  readGapMs: 1,
  drainTimeoutMs: 1,
  drainMaxFrames: 4,
}

function headerOf(packet) {
  return {
    req: packet[1] | (packet[2] << 8),
    cmd: packet[3],
    declared: packet[4],
    offset: packet[5] | (packet[6] << 8),
    payload: packet.slice(8, 8 + packet[4]),
  }
}

class FakeS99 {
  constructor({ wireless = false, inputReportLength = 64, outputReportLength = 64, replyDelayMs = 0 } = {}) {
    this.info = { inputReportLength, outputReportLength }
    this.wireless = wireless
    this.writes = []
    this.reads = []
    this.queue = []
    this.queueReadyAt = []
    this.replyDelayMs = replyDelayMs
    this.failReads = false
    this.healthy = true
    this.failWriteCmd = null
    this.writeAttempts = []
    this.tamperInfo = null
    this.tamperKeymap = null
    this.streamNack = false
    this.streamNoAck = false
    this.streamStatus = 0
    this.state = {
      info: new Uint8Array(48),
      custom: new Uint8Array(384),
      keymap0: new Uint8Array(384),
      keymap1: new Uint8Array(384),
    }
    // Default keymap slot 0 = Esc [0x20,0,0x29], slot 1 = F1 [0x20,0,0x3a]
    this.state.keymap0.set([0x20, 0, 0x29, 0x20, 0, 0x3a], 0)
    this.state.info.set([0, 1, 100, 2, 0, 0, 255, 51, 102, 0, 255, 51, 102, 60, 0], 0)
  }

  enqueueFrame(frame) {
    this.queue.push(frame)
    this.queueReadyAt.push(Date.now() + this.replyDelayMs)
  }

  enqueueResponse(cmd, offset, declared, payload, req = 0) {
    const out = new Uint8Array(this.info.inputReportLength)
    out[0] = 4
    out[1] = req & 0xff
    out[2] = (req >> 8) & 0xff
    out[3] = cmd
    out[4] = declared
    out[5] = offset & 0xff
    out[6] = (offset >> 8) & 0xff
    out.set(payload.subarray(0, declared), 8)
    this.enqueueFrame(out)
  }

  handleWritePacket(packet) {
    const h = headerOf(packet)
    if (h.cmd === 6) {
      this.state.info.set(h.payload, h.offset)
      if (this.tamperInfo) this.tamperInfo(this.state.info)
      return
    }
    if (h.cmd === 11) {
      this.state.custom.set(h.payload, h.offset)
      return
    }
    if (h.cmd === 9) {
      this.state.keymap0.set(h.payload, h.offset)
      if (this.tamperKeymap) this.tamperKeymap(this.state.keymap0)
      return
    }
    if (h.cmd === 39) {
      this.state.keymap1.set(h.payload, h.offset)
      return
    }
    if (h.cmd === 13) {
      this.state.info.fill(0)
      this.state.custom.fill(0)
      this.state.keymap0.fill(0)
      this.state.keymap1.fill(0)
      return
    }
    if (h.cmd === 5) {
      if (this.failReads) return
      this.enqueueResponse(5, h.offset, 24, this.state.info.subarray(h.offset, h.offset + 24), h.req)
      return
    }
    if (h.cmd === 3) {
      if (this.failReads) return
      const payload = new Uint8Array(24)
      payload[4] = 2
      payload[5] = 1
      this.enqueueResponse(3, h.offset, 24, payload, h.req)
      return
    }
    if (h.cmd === 10 || h.cmd === 8 || h.cmd === 38) {
      if (this.failReads) return
      const source = h.cmd === 10 ? this.state.custom : h.cmd === 8 ? this.state.keymap0 : this.state.keymap1
      const len = h.declared
      this.enqueueResponse(h.cmd, h.offset, len, source.subarray(h.offset, h.offset + len), h.req)
      return
    }
    if (h.cmd === 26) {
      if (this.failReads) return
      this.enqueueResponse(26, 0, 6, new Uint8Array([76, 1, 0, 0, 0, 0]), h.req)
      return
    }
    if (h.cmd === 18 || h.cmd === 19) {
      // 2.4G reference player ACK echoes requestCode; wired streaming echoes checksum and
      // reports status in byte 7. cmd 0xff = NACK on both transports.
      if (this.streamNoAck) return
      const out = new Uint8Array(this.info.inputReportLength)
      out[0] = 4
      out[1] = packet[1]
      out[2] = packet[2]
      out[3] = this.streamNack ? 0xff : h.cmd
      if (!this.wireless) {
        out[4] = h.declared
        out[5] = h.offset & 0xff
        out[6] = (h.offset >> 8) & 0xff
        out[7] = this.streamStatus
      }
      this.enqueueFrame(out)
      return
    }
  }

  write(packet) {
    const h = headerOf(packet)
    this.writeAttempts.push({ cmd: h.cmd, offset: h.offset, declared: h.declared })
    if (this.failWriteCmd === h.cmd) {
      this.failWriteCmd = null
      return Promise.reject(new Error('simulated HID write failure'))
    }
    this.writes.push({ time: Date.now(), packet: Uint8Array.from(packet), ...h, payload: Uint8Array.from(h.payload) })
    this.handleWritePacket(packet)
    return Promise.resolve()
  }

  async read(buffer, timeoutMs) {
    this.reads.push(timeoutMs)
    if (this.queue.length === 0) return 0
    const waitMs = this.queueReadyAt[0] - Date.now()
    if (waitMs > 0) {
      if (waitMs >= timeoutMs) {
        // A caller that cancels the read at the timeout loses the pending reply.
        await new Promise((resolve) => setTimeout(resolve, timeoutMs))
        this.queue.shift()
        this.queueReadyAt.shift()
        return 0
      }
      await new Promise((resolve) => setTimeout(resolve, waitMs))
    }
    const frame = this.queue.shift()
    this.queueReadyAt.shift()
    buffer.set(frame.subarray(0, buffer.length))
    return Math.min(frame.length, buffer.length)
  }

  close() {
    this.healthy = false
  }
}

function newProtocol(fake, wireless = false, timing = FAST_TIMING) {
  return new P.S99Protocol(fake, wireless, { timing, log: () => {} })
}

function loadCapture(name) {
  const raw = JSON.parse(readFileSync(process.env.S99_CAPTURE_JSON, 'utf8'))
  const action = raw.find((item) => item.name === name)
  assert.ok(action, `capture action ${name}`)
  return action.frames.filter((frame) => frame.dir === 'out').map((frame) => Uint8Array.from(frame.bytes))
}

test('official pacing defaults match VHUB capture (not 4/22 ms and not 200 ms per loop page)', () => {
  const timing = P.defaultS99Timing()
  // sendBufferWaitMs=200 only applies to awaited battery / factory reset commands.
  assert.equal(timing.sendBufferWaitMs, 200)
  assert.equal(timing.wiredPacketGapMs, 5)
  assert.equal(timing.evisionAckTimeoutWirelessMs, 350)
  assert.equal(P.S99_EVISION_WIRELESS_GAP_MS, 1)
  assert.equal(P.S99_EVISION_WIRED_GAP_MS, 0)
  assert.equal(P.S99_STREAM_SLOT_COUNT, 131)
  assert.equal(P.S99_WIRED_STREAM_SLOT_COUNT, 131)
  assert.equal(P.S99_WIRED_STREAM_TABLE_LENGTH, 393)
  assert.equal(P.resolveS99WiredOcPeriodMs(0), 62, 'no measurement keeps normal 62 ms cadence')
  assert.equal(P.resolveS99WiredOcPeriodMs(22), 30, 'OC uses measured send time + 8 ms headroom')
  assert.equal(P.resolveS99WiredOcPeriodMs(60), 62, 'OC never exceeds the 62 ms default')
  // Writes use a conservative 50 ms floor; wired block/macro pages are 50 ms.
  assert.equal(timing.wiredWriteGapMs, 50)
  assert.equal(timing.minWriteWaitMs, 50)
  assert.equal(timing.functionInfoExtraMs, 50)
  assert.equal(timing.versionExtraMs, 20)
  assert.equal(timing.wirelessBlockPageExtraMs, 70)
  assert.equal(timing.wirelessBlockSettleMs, 1000)
  assert.equal(timing.wirelessMacroExtraMs, 100)
  assert.equal(timing.wirelessReadKeyExtraMs, 100)
  assert.equal(timing.evisionAckTimeoutMs, 500)
})

test('cmd6 pages use their dedicated wait, not the 200 ms sendBufferWait', async () => {
  const slow = {
    ...FAST_TIMING,
    sendBufferWaitMs: 400,
    functionInfoExtraMs: 15,
    versionExtraMs: 10,
  }
  const fake = new FakeS99()
  const protocol = newProtocol(fake, false, slow)
  const info = new Uint8Array(48)
  const started = Date.now()
  await protocol.writeFunctionInfo(info)
  const elapsed = Date.now() - started
  assert.equal(fake.writes.length, 2)
  assert.ok(elapsed < 250, `cmd6 must use the 50ms loop wait, not sendBufferWaitMs (elapsed ${elapsed}ms)`)
})

test('wired block writes use the write gap and obey the min write floor', async () => {
  const timed = { ...FAST_TIMING, sendBufferWaitMs: 400, wiredWriteGapMs: 12, minWriteWaitMs: 10 }
  const fake = new FakeS99()
  const protocol = newProtocol(fake, false, timed)
  await protocol.writeCustomTable(new Uint8Array(384), false)
  assert.equal(fake.writes.length, 9)
  for (let i = 1; i < fake.writes.length; i++) {
    const gap = fake.writes[i].time - fake.writes[i - 1].time
    assert.ok(gap >= 10, `wired page ${i} gap ${gap}ms must be >= 10ms`)
  }
})

test('wired reads keep the fast read gap instead of the write floor', async () => {
  const timed = {
    ...FAST_TIMING,
    wiredPacketGapMs: 1,
    wiredWriteGapMs: 100,
    minWriteWaitMs: 100,
    readTimeoutWiredMs: 40,
  }
  const fake = new FakeS99()
  const protocol = newProtocol(fake, false, timed)
  const started = Date.now()
  const table = await protocol.readBlock(10, 384)
  const elapsed = Date.now() - started
  assert.equal(table.length, 384)
  assert.ok(elapsed < 500, `wired readBlock should not use the 100 ms write floor (elapsed ${elapsed}ms)`)
})

test('battery read works with native report id header', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  const power = await protocol.readPower()
  assert.deepEqual(power, { responded: true, percent: 76, charging: true })
  assert.equal(fake.writeAttempts.length, 1)
  const batteryPacket = fake.writes[0].packet
  assert.equal(batteryPacket[0], 4)
  assert.equal(batteryPacket[1] | (batteryPacket[2] << 8), 0, 'VHUB static reads keep requestCode 0')
  assert.deepEqual(Array.from(batteryPacket.slice(3, 8)), [26, 6, 0, 0, 0])
})

test('cmd 6 function info write matches official capture byte-for-byte and is never resent', async () => {
  const frames = loadCapture('mode 呼吸')
  assert.equal(frames.length, 2)
  const info = new Uint8Array(48)
  info.set(frames[0].slice(7, 31), 0)
  info.set(frames[1].slice(7, 31), 24)

  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  await protocol.writeFunctionInfo(info)

  assert.equal(fake.writes.length, 2, 'exactly two write packets (no ACK resend)')
  for (let i = 0; i < 2; i++) {
    const packet = fake.writes[i].packet
    assert.equal(packet[0], 4)
    // static control sends requestCode 0 for static control; real S99 firmware only
    // replies to requestCode 0. Compare the whole logical header+payload to the capture.
    assert.equal(packet[1] | (packet[2] << 8), 0, 'static writes keep requestCode 0')
    assert.deepEqual(Array.from(packet.slice(3, 32)), Array.from(frames[i].slice(2)))
    assert.ok(packet.slice(32).every((b) => b === 0), 'padding stays zero')
  }
  assert.deepEqual(Array.from(fake.state.info), Array.from(info))
})

test('wired cmd 11 block write uses cmd1 + 7 pages (last 48B at 336) + cmd2, and reads back strictly', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  const table = new Uint8Array(384)
  for (let i = 0; i < table.length; i++) table[i] = (i * 7 + 3) & 0xff
  await protocol.writeCustomTable(table, false)

  const hdrs = fake.writes.map((w) => ({ cmd: w.cmd, offset: w.offset, declared: w.declared }))
  assert.deepEqual(hdrs, [
    { cmd: 1, offset: 0, declared: 0 },
    { cmd: 11, offset: 0, declared: 56 },
    { cmd: 11, offset: 56, declared: 56 },
    { cmd: 11, offset: 112, declared: 56 },
    { cmd: 11, offset: 168, declared: 56 },
    { cmd: 11, offset: 224, declared: 56 },
    { cmd: 11, offset: 280, declared: 56 },
    { cmd: 11, offset: 336, declared: 48 },
    { cmd: 2, offset: 0, declared: 0 },
  ])
  assert.deepEqual(Array.from(fake.state.custom), Array.from(table))

  const read = await protocol.readBlock(10, 384)
  assert.deepEqual(Array.from(read), Array.from(table))
})

test('wireless cmd 11 uses 15 x 24B pages with 24B offsets (no cmd1/cmd2)', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  const table = new Uint8Array(384)
  for (let i = 0; i < table.length; i++) table[i] = (i * 3 + 5) & 0xff
  await protocol.writeCustomTable(table, false)

  assert.equal(fake.writes.length, 15)
  for (let i = 0; i < 15; i++) {
    const w = fake.writes[i]
    assert.equal(w.cmd, 11)
    assert.equal(w.declared, 24)
    assert.equal(w.offset, i * 24)
    assert.equal(w.packet.length, 64)
    assert.deepEqual(Array.from(w.payload), Array.from(table.subarray(i * 24, i * 24 + 24)))
  }
  assert.deepEqual(Array.from(fake.state.custom.subarray(0, 360)), Array.from(table.subarray(0, 360)))
})

test('macro encoding and packetization match official capture (16 empty macros)', async () => {
  const frames = loadCapture('macro 保存')
  assert.equal(frames.length, 1)
  const payload = K.encodeMacros(Array.from({ length: 16 }, () => ({ entries: [] })))
  assert.equal(payload.length, 48)
  assert.deepEqual(Array.from(payload), Array.from(frames[0].slice(7, 7 + 48)))

  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  await protocol.writeMacro(payload)
  assert.equal(fake.writes.length, 1)
  const packet = fake.writes[0].packet
  assert.equal(packet[0], 4)
  assert.equal(packet[1] | (packet[2] << 8), 0, 'static macro writes keep requestCode 0')
  assert.deepEqual(Array.from(packet.slice(3, 64)), Array.from(frames[0].slice(2)))
})

test('macro ActionHeader preserves the official shifted count bytes for >=256 events', () => {
  const events = Array.from({ length: 256 }, () => ({ key: 'A', isDown: true, delayMs: 0 }))
  const payload = K.encodeMacros([{ entries: events }])
  const actionOffset = 16 + 16 * 2
  assert.deepEqual(Array.from(payload.slice(actionOffset, actionOffset + 4)), [0, 1, 1, 0])
})

test('defaultTable modifier slots match official S99KeyData', () => {
  const model = JSON.parse(readFileSync(new URL('../../../modules/VGN-S99-0.1.2/data/models/s99.json', import.meta.url), 'utf8'))
  const table = K.defaultTable(model)
  const expected = {
    0: [0x20, 0, 0x29],
    64: [0x20, 2, 0],
    77: [0x20, 32, 0],
    80: [0x20, 1, 0],
    81: [0x20, 8, 0],
    82: [0x20, 4, 0],
    89: [0x20, 64, 0],
    90: [0xa0, 1, 0],
    92: [0x20, 16, 0],
  }
  for (const [slot, bytes] of Object.entries(expected)) {
    const offset = Number(slot) * 3
    assert.deepEqual(Array.from(table.slice(offset, offset + 3)), bytes, `slot ${slot}`)
  }
})

test('wireless macro last page keeps declared len=24 and zero-pads short payload', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  const payload = new Uint8Array(30)
  for (let i = 0; i < payload.length; i++) payload[i] = i + 1
  await protocol.writeMacro(payload)
  assert.equal(fake.writes.length, 2)
  assert.equal(fake.writes[0].declared, 24)
  assert.equal(fake.writes[1].declared, 24)
  assert.equal(fake.writes[1].offset, 24)
  assert.deepEqual(Array.from(fake.writes[1].payload.subarray(0, 6)), Array.from(payload.subarray(24, 30)))
  assert.ok(fake.writes[1].payload.subarray(6).every((b) => b === 0))
})

test('read timeouts retry reads only; write failures are never retried and queue recovers', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  fake.failReads = true
  await assert.rejects(() => protocol.readFunctionInfo(), /读取超时/)
  // 2 pages? first page retries readRetries=2 then throws.
  assert.equal(fake.writeAttempts.length, 2, 'read timeout retried exactly once')

  fake.failReads = false
  fake.writeAttempts.length = 0
  fake.failWriteCmd = 6
  const info = new Uint8Array(48)
  info[1] = 6
  await assert.rejects(() => protocol.writeFunctionInfo(info), /simulated HID write failure/)
  assert.equal(fake.writeAttempts.length, 1, 'failed write is never resent')

  // Queue is not poisoned: a later write succeeds.
  fake.writeAttempts.length = 0
  await protocol.writeFunctionInfo(info)
  assert.equal(fake.writeAttempts.length, 2)
  assert.equal(fake.state.info[1], 6)
})

test('wired block write failure aborts without cmd2 commit and queue stays usable', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  fake.failWriteCmd = 11
  await assert.rejects(
    () => protocol.writeCustomTable(new Uint8Array(384), false),
    /simulated HID write failure/,
  )
  assert.deepEqual(
    fake.writeAttempts.map((w) => w.cmd),
    [1, 11],
    'failed cmd11 page must not be followed by a cmd2 commit on a wedged handle',
  )

  fake.writeAttempts.length = 0
  await protocol.writeFunctionInfo(new Uint8Array(48))
  assert.equal(fake.writeAttempts.length, 2, 'protocol gate recovers after a failed block write')
})

test('protocol rejects work on a failed HID connection until reopened', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  fake.healthy = false
  await assert.rejects(() => protocol.readPower(), /连接已失效/)
  await assert.rejects(() => protocol.writeFunctionInfo(new Uint8Array(48)), /连接已失效/)
  assert.equal(fake.writeAttempts.length, 0, 'unhealthy connection performs no HID traffic')
})

test('per-key apply reports a HID write failure quickly and succeeds on retry', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  const lighting = new D.S99Lighting(protocol)
  assert.equal(await lighting.initialize(), true)
  fake.writes.length = 0
  fake.writeAttempts.length = 0
  fake.failWriteCmd = 11
  const colors = new Map([
    [0, { r: 255, g: 0, b: 0 }],
    [110, { r: 0, g: 0, b: 255 }],
  ])
  const failed = await lighting.apply({
    mode: 'static',
    effectId: 'perkey',
    colors,
    brightness: 100,
    speed: 50,
  })
  assert.equal(failed.success, false)
  assert.match(failed.message, /simulated HID write failure/)
  const ok = await lighting.apply({
    mode: 'static',
    effectId: 'perkey',
    colors,
    brightness: 100,
    speed: 50,
  })
  assert.equal(ok.success, true)
  assert.deepEqual(Array.from(fake.state.custom.subarray(110 * 3, 110 * 3 + 3)), [0, 0, 255])
})

test('reads wait the full timeout instead of cancelling in 45 ms slices', async () => {
  const fake = new FakeS99({ replyDelayMs: 80 })
  const timed = { ...FAST_TIMING, readTimeoutWiredMs: 300, readRetries: 1 }
  const protocol = newProtocol(fake, false, timed)
  const started = Date.now()
  const power = await protocol.readPower()
  assert.deepEqual(power, { responded: true, percent: 76, charging: true })
  assert.ok(Date.now() - started >= 70, 'response arriving after 80 ms must not be dropped')
})

test('legacy cmd 11 streaming flag is rejected in favour of the EVision 0x12 path', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  await assert.rejects(() => protocol.writeCustomTable(new Uint8Array(384), true), /cmd 0x12/)
  assert.equal(fake.writeAttempts.length, 0)
})

test('wired EVision 0x12 uses full 131-slot 393B frame, 8 pages, no keepalive, no 0x13 end', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake, false)
  const table = new Uint8Array(P.S99_WIRED_STREAM_TABLE_LENGTH)
  assert.equal(table.length, 393)
  for (let i = 0; i < table.length; i++) table[i] = (i * 7 + 3) & 0xff
  await protocol.sendEvisionColors(table, 56, 0)

  const frames = fake.writes.filter((w) => w.cmd === 18)
  assert.equal(frames.length, 8, '393B = 7x56 + 1 (full 131-slot wired frame)')
  const expectedLens = [56, 56, 56, 56, 56, 56, 56, 1]
  for (let i = 0; i < frames.length; i++) {
    const w = frames[i]
    const offset = i * 56
    const len = expectedLens[i]
    assert.equal(w.offset, offset)
    assert.equal(w.declared, len)
    assert.equal(w.packet.length, 64)
    assert.equal(w.packet[0], 4)
    assert.equal(w.req, i + 1, 'wired EVision uses incrementing requestCode 1..5')
    assert.deepEqual(Array.from(w.payload), Array.from(table.subarray(offset, offset + len)))
    assert.ok(w.packet.slice(8 + len).every((b) => b === 0), 'tail padding stays zero')
  }

  assert.equal(fake.writes.filter((w) => w.cmd === 19).length, 0, 'ATK S99 wired controller sends no cmd 0x13 end')
})

test('wired EVision rejects NACK and timeouts without resending and recovers', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake, false)
  const table = new Uint8Array(P.S99_WIRED_STREAM_TABLE_LENGTH)

  fake.streamNack = true
  await assert.rejects(() => protocol.sendEvisionColors(table, 56, 0), /拒绝|NACK/)
  assert.equal(fake.writes.length, 1, 'NACK aborts after the first page')

  fake.streamNack = false
  fake.streamNoAck = true
  await assert.rejects(() => protocol.sendEvisionColors(table, 56, 0), /超时/)
  assert.equal(fake.writes.length, 2, 'timeout is never retried or resent')

  fake.streamNoAck = false
  fake.writes.length = 0
  await protocol.sendEvisionColors(table, 56, 0)
  assert.equal(fake.writes.length, 8, 'queue recovers for the next frame')
})

test('EVision 0x12 stream sends 8 pages with incrementing requestCode and Stop-and-Wait ACKs', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  const table = new Uint8Array(P.S99_STREAM_TABLE_LENGTH)
  assert.equal(table.length, 393)
  for (let i = 0; i < table.length; i++) table[i] = (i * 5 + 1) & 0xff
  await protocol.sendEvisionColors(table, 56, 0)

  const frames = fake.writes.filter((w) => w.cmd === 18)
  assert.equal(frames.length, 8)
  for (let i = 0; i < frames.length; i++) {
    const w = frames[i]
    const offset = i * 56
    const len = Math.min(56, table.length - offset)
    assert.equal(w.offset, offset)
    assert.equal(w.declared, len)
    assert.equal(w.packet.length, 64)
    assert.equal(w.packet[0], 4)
    assert.equal(w.packet[1] | (w.packet[2] << 8), i + 1, 'requestCode increments 1..8')
    assert.deepEqual(Array.from(w.payload), Array.from(table.subarray(offset, offset + len)))
    assert.ok(w.packet.slice(8 + len).every((b) => b === 0), 'tail padding stays zero')
  }

  assert.equal(fake.writes.filter((w) => w.cmd === 19).length, 0, 'KeyMusic / ATK S99 send no cmd 0x13 end on 2.4G')
})

test('2.4G link probe sends static cmd 26 (requestCode 0), accepts reply, timeout = offline', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  assert.equal(await protocol.probeWirelessLink(100), true)
  const probe = fake.writes[fake.writes.length - 1]
  assert.equal(probe.cmd, 26)
  assert.equal(probe.declared, 0)
  assert.equal(probe.req, 0, 'probe keeps the static requestCode 0')
  assert.equal(probe.packet[0], 4)

  fake.failReads = true
  const started = Date.now()
  assert.equal(await protocol.probeWirelessLink(50), false)
  assert.ok(Date.now() - started >= 45, 'probe waits for the full timeout window')
  assert.equal(fake.writes.filter((w) => w.cmd === 26).length, 2, 'probe is a single packet, never retried internally')
})

test('EVision NACK and timeout abort the frame without resending; the queue recovers', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  const table = new Uint8Array(P.S99_STREAM_TABLE_LENGTH)
  for (let i = 0; i < table.length; i++) table[i] = i & 0xff

  fake.streamNack = true
  await assert.rejects(() => protocol.sendEvisionColors(table, 56, 0), /拒绝|NACK/)
  assert.equal(fake.writes.length, 1, 'NACK aborts the frame after the first page')

  fake.streamNack = false
  fake.streamNoAck = true
  await assert.rejects(() => protocol.sendEvisionColors(table, 56, 0), /超时/)
  assert.equal(fake.writes.length, 2, 'timeout is never retried or resent')

  fake.streamNoAck = false
  fake.writes.length = 0
  await protocol.sendEvisionColors(table, 56, 0)
  assert.equal(fake.writes.length, 8, 'queue recovers for the next frame')
})

test('S99Lighting.showFrame prepares mode 29 -> 254, streams 131 slots and dedupes identical frames on 2.4G', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  const lighting = new D.S99Lighting(protocol)
  fake.state.info[2] = 3 // current keyboard brightness (reference keeps it)
  fake.state.info[28] = 1 // preserve light switch byte
  assert.equal(await lighting.initialize(), true)

  fake.writeAttempts.length = 0
  fake.writes.length = 0
  const colors = new Map([
    [0, { r: 255, g: 0, b: 0 }],
    [110, { r: 0, g: 255, b: 0 }],
  ])
  await lighting.showFrame(colors)

  assert.equal(fake.state.info[1], 254)
  assert.equal(fake.state.info[2], 3, '2.4G pre-step preserves current brightness like ATK')
  assert.equal(fake.state.info[5], 0)
  assert.equal(fake.state.info[28], 1, 'light switch byte must be preserved in streaming mode')
  const modeWrites = fake.writes.filter((w) => w.cmd === 6)
  assert.equal(modeWrites.length, 4, '2.4G pre-step: mode 29 (2 pages) then mode 254 (2 pages)')
  assert.equal(modeWrites[0].payload[1], 29, 'first cmd 6 writes music mode 29')
  assert.equal(modeWrites[2].payload[1], 254, 'second cmd 6 writes application mode 254')

  const frameWrites = fake.writes.filter((w) => w.cmd === 18)
  assert.equal(frameWrites.length, 8)
  const page0 = frameWrites.find((w) => w.offset === 0)
  assert.deepEqual(Array.from(page0.payload.slice(0, 3)), [255, 0, 0])
  const page280 = frameWrites.find((w) => w.offset === 280)
  const slot110Offset = 110 * 3 - 280
  assert.deepEqual(Array.from(page280.payload.slice(slot110Offset, slot110Offset + 3)), [0, 255, 0])

  const writesAfterFirst = fake.writes.length
  await lighting.showFrame(colors)
  assert.equal(fake.writes.length, writesAfterFirst, 'identical frame sends zero HID writes')

  await lighting.showFrame(new Map([[0, { r: 0, g: 0, b: 255 }]]))
  assert.ok(fake.writes.filter((w) => w.cmd === 18).length > 8, 'changed frame is sent')

  const beforeStop = fake.writes.length
  await lighting.stopStream()
  assert.equal(fake.writes.filter((w) => w.cmd === 19).length, 0, '2.4G stop sends no cmd 0x13')
  assert.ok(
    fake.writes.slice(beforeStop).some((w) => w.cmd === 6),
    '2.4G stop restores the cached lighting mode via cmd 6',
  )
  assert.notEqual(fake.state.info[1], 254, 'mode 254 must not persist after stop')
  assert.equal(lighting.isStreamPrepared, false)
})

test('S99Lighting wired showFrame prepares mode 29 -> 254, streams full 131-slot 393B, no keepalive/0x13', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake, false)
  const lighting = new D.S99Lighting(protocol)
  fake.state.info[2] = 3 // current keyboard brightness (device keeps it)
  fake.state.info[28] = 1 // preserve light switch byte
  assert.equal(await lighting.initialize(), true)
  fake.writeAttempts.length = 0
  fake.writes.length = 0
  const colors = new Map([
    [0, { r: 255, g: 0, b: 0 }],
    [31, { r: 0, g: 255, b: 0 }],
    [110, { r: 0, g: 0, b: 255 }],
  ])
  await lighting.showFrame(colors)

  assert.equal(fake.state.info[1], 254, 'wired 0x12 requires application control mode 254')
  assert.equal(fake.state.info[2], 3, 'wired pre-step preserves current brightness like ATK')
  assert.equal(fake.state.info[5], 0)
  assert.equal(fake.state.info[28], 1, 'light switch byte must be preserved in streaming mode')
  const modeWrites = fake.writes.filter((w) => w.cmd === 6)
  assert.equal(modeWrites.length, 4, 'wired pre-step: mode 29 (2 pages) then mode 254 (2 pages)')
  const mode29Page0 = modeWrites[0].payload
  const mode254Page0 = modeWrites[2].payload
  assert.equal(mode29Page0[1], 29, 'first cmd 6 writes mode 29 like ATK 音乐律动 selection')
  assert.equal(mode254Page0[1], 254, 'second cmd 6 writes mode 254 like ATK engine start')
  assert.equal(mode29Page0[2], 3, 'mode 29 keeps current brightness')
  assert.equal(mode254Page0[2], 3, 'mode 254 keeps current brightness')
  const frameWrites = fake.writes.filter((w) => w.cmd === 18)
  assert.equal(frameWrites.length, 8, 'wired 393B table is 8 pages')
  const page0 = frameWrites.find((w) => w.offset === 0)
  const page56 = frameWrites.find((w) => w.offset === 56)
  const page280 = frameWrites.find((w) => w.offset === 280)
  assert.deepEqual(Array.from(page0.payload.slice(0, 3)), [255, 0, 0], 'led 0 -> slot 0')
  assert.deepEqual(Array.from(page56.payload.slice(37, 40)), [0, 255, 0], 'led 31 -> slot 31')
  assert.deepEqual(Array.from(page280.payload.slice(50, 53)), [0, 0, 255], 'numpad led 110 -> slot 110')
  const allFrame = Buffer.concat(frameWrites.map((w) => Buffer.from(w.payload)))
  assert.equal(allFrame.length, 393)
  const diag = lighting.diagnostics()
  assert.equal(diag.lastFramePages, 8)
  assert.equal(diag.lastFramePayloadBytes, 393)

  const writesAfterFirst = fake.writes.length
  await lighting.showFrame(colors)
  const repeatWrites = fake.writes.slice(writesAfterFirst).filter((w) => w.cmd === 18)
  assert.equal(repeatWrites.length, 8, 'wired resends identical full frames like the ATK controller (no dedupe)')
  assert.equal(fake.writes.length, writesAfterFirst + 8, 'no partial keepalive packet is emitted')

  const beforeIdle = fake.writes.length
  await new Promise((resolve) => setTimeout(resolve, 320))
  assert.equal(fake.writes.length, beforeIdle, 'wired stream sends no idle keepalive when not ticking')

  await lighting.stopStream()
  assert.equal(fake.writes.filter((w) => w.cmd === 19).length, 0, 'wired stop sends no cmd 0x13 (ATK S99)')
  assert.notEqual(fake.state.info[1], 254, 'wired stop restores the cached mode')
  const afterStop = fake.writes.length
  await new Promise((resolve) => setTimeout(resolve, 320))
  assert.equal(fake.writes.length, afterStop, 'stopStream leaves no timer behind')
  lighting.dispose()
})

test('S99Lighting.showFrame enters cooldown after an EVision NACK without extra HID traffic', async () => {
  const fake = new FakeS99({ wireless: true })
  const protocol = newProtocol(fake, true)
  const lighting = new D.S99Lighting(protocol)
  assert.equal(await lighting.initialize(), true)
  fake.writeAttempts.length = 0
  fake.writes.length = 0
  fake.streamNack = true

  await assert.rejects(
    () => lighting.showFrame(new Map([[0, { r: 1, g: 2, b: 3 }]])),
    /拒绝|NACK/,
  )
  const afterFail = fake.writeAttempts.length
  assert.equal(afterFail, 5, 'mode 29 (2 pages) + mode 254 (2 pages) + first EVision page before NACK')

  await assert.rejects(
    () => lighting.showFrame(new Map([[0, { r: 4, g: 5, b: 6 }]])),
    /冷却/,
  )
  assert.equal(fake.writeAttempts.length, afterFail, 'cooldown call emits no HID traffic')
})

test('lighting apply writes, reads back cmd 5 and rejects mismatched readback', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  const lighting = new D.S99Lighting(protocol)
  // Byte 28 is the light switch; device legacy driver only changes it via setLightSwitch,
  // so effect/static/perkey writes must preserve the value read from the keyboard.
  fake.state.info[28] = 1
  assert.equal(await lighting.initialize(), true)

  fake.writeAttempts.length = 0
  const result = await lighting.apply({
    mode: 'static',
    effectId: 'static',
    colors: new Map([[0, { r: 255, g: 0, b: 0 }]]),
    brightness: 100,
    speed: 50,
  })
  assert.equal(result.success, true, result.message)
  assert.equal(fake.state.info[1], 6)
  assert.equal(fake.state.info[2], 4)
  assert.equal(fake.state.info[28], 1, 'light switch byte must be preserved')
  assert.deepEqual([fake.state.info[6], fake.state.info[7], fake.state.info[8]], [255, 0, 0])
  assert.ok(fake.writeAttempts.some((w) => w.cmd === 5), 'read back function info after write')

  // Firmware silently ignoring brightness must fail the readback check.
  fake.tamperInfo = (info) => {
    info[2] = 0
  }
  const bad = await lighting.apply({
    mode: 'static',
    effectId: 'static',
    colors: new Map([[0, { r: 0, g: 255, b: 0 }]]),
    brightness: 100,
    speed: 50,
  })
  assert.equal(bad.success, false)
  assert.match(bad.message, /读回不一致/)
})

test('keymap write reads back cmd 8/38 and rejects a mismatched table', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  const lighting = new D.S99Lighting(protocol)
  assert.equal(await lighting.initialize(), true)

  const table = new Uint8Array(384)
  table.set([0x20, 0, 0x04, 0x20, 0, 0x05], 0)
  await lighting.writeKeymapLayer(0, table)
  assert.deepEqual(Array.from(fake.state.keymap0.subarray(0, 6)), Array.from(table.subarray(0, 6)))

  fake.tamperKeymap = (keymap) => {
    keymap[2] = 0x06
  }
  await assert.rejects(() => lighting.writeKeymapLayer(0, table), /读回不一致/)
})

test('keymap read failure rejects instead of returning a fabricated table', async () => {
  const fake = new FakeS99()
  const protocol = newProtocol(fake)
  const lighting = new D.S99Lighting(protocol)
  assert.equal(await lighting.initialize(), true)
  fake.failReads = true
  await assert.rejects(() => lighting.readKeymapLayer(0), /读取超时/)
})

test('lighting refuses to write when initial function-info read fails', async () => {
  const fake = new FakeS99()
  fake.failReads = true
  const protocol = newProtocol(fake)
  const lighting = new D.S99Lighting(protocol)
  assert.equal(await lighting.initialize(), false)
  fake.writeAttempts.length = 0
  const result = await lighting.apply({
    mode: 'static',
    effectId: 'static',
    colors: new Map([[0, { r: 255, g: 255, b: 255 }]]),
    brightness: 100,
    speed: 50,
  })
  assert.equal(result.success, false)
  assert.match(result.message, /无法读取键盘功能信息/)
  assert.ok(fake.writeAttempts.every((w) => w.cmd === 5), 'only read attempts, no write commands')
})
