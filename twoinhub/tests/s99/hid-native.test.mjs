// Windows integration test: use the real Koffi/Win32 read path, never a HID device.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const dist = process.env.NODE_S99_DIST
const { S99Protocol } = require(join(dist, 's99-protocol.cjs'))
const windows = { skip: process.platform !== 'win32', timeout: 10000 }

async function pipe(t) {
  // The temporary bundle resolves Koffi from the app, just like an installed host.
  process.env.TWOINHUB_APP_PATH = fileURLToPath(new URL('../../', import.meta.url))
  const { HidConnection } = require(join(dist, 'hid-native.cjs'))
  const name = `\\\\.\\pipe\\twoinhub-test-${randomUUID()}`
  const server = createServer()
  const clients = []
  server.on('connection', socket => clients.push(socket))
  server.listen(name)
  await once(server, 'listening')
  t.after(() => {
    for (const client of clients) client.destroy()
    server.close()
  })
  // Use one local pipe endpoint for reads; outgoing requests are simulated below.
  const k = require('koffi')
  const open = k.load('kernel32.dll').func('void * __stdcall CreateFileW(str16,uint32,uint32,void *,uint32,uint32,void *)')
  const connected = once(server, 'connection')
  const handle = open(name, 0x80000000, 3, null, 3, 0x40000000, null)
  assert.ok(handle && k.address(handle) !== 0xffffffffffffffffn)
  const connection = Object.assign(Object.create(HidConnection.prototype), {
    info: { inputReportLength: 64, outputReportLength: 64 },
    readHandle: handle, writeHandle: null, closed: false,
    readQueue: Promise.resolve(), controlQueue: Promise.resolve(),
  })
  t.after(() => connection.close())
  const [peer] = await connected
  return { connection, peer }
}

test('Win32 reads queued and delayed reports without changing bytes outside the result', windows, async t => {
  const { connection, peer } = await pipe(t)
  for (const ms of [0, 1, 5, 20, 50]) {
    const bytes = Buffer.alloc(ms === 0 ? 20 : 64, ms + 1)
    const out = new Uint8Array(70).fill(0xcc)
    if (ms === 0) {
      peer.write(bytes)
      await delay(20)
    } else {
      setTimeout(() => peer.write(bytes), ms)
    }
    assert.equal(await connection.read(out.subarray(2, 66), 600), bytes.length)
    assert.deepEqual(Buffer.from(out.subarray(2, 2 + bytes.length)), bytes)
    assert.equal(out[1], 0xcc)
    assert.equal(out[2 + bytes.length], 0xcc)
  }
})

test('Win32 OVERLAPPED write path writes a full report through koffi', windows, async t => {
  const { HidConnection } = require(join(dist, 'hid-native.cjs'))
  const open = require('koffi').load('kernel32.dll').func(
    'void * __stdcall CreateFileW(str16,uint32,uint32,void *,uint32,uint32,void *)',
  )
  const file = join(tmpdir(), `twoinhub-write-${randomUUID()}.bin`)
  // GENERIC_WRITE, share read/write, OPEN_ALWAYS, FILE_FLAG_OVERLAPPED
  const handle = open(file, 0x40000000, 3, null, 4, 0x40000000, null)
  assert.ok(handle && require('koffi').address(handle) !== 0xffffffffffffffffn)
  const connection = Object.assign(Object.create(HidConnection.prototype), {
    info: { inputReportLength: 64, outputReportLength: 64, path: file },
    writeHandle: handle, readHandle: null, canWrite: true, closed: false, broken: false,
    writeTimeoutMs: 3000, readQueue: Promise.resolve(), controlQueue: Promise.resolve(),
  })
  t.after(async () => {
    connection.close()
    await delay(40) // close() releases the handle after the control queue settles
    rmSync(file, { force: true })
  })

  const payload = Buffer.from(Array.from({ length: 64 }, (_, i) => i))
  await connection.write(payload)
  assert.equal(connection.healthy, true)
  assert.deepEqual(readFileSync(file), payload)
})

test('Win32 timeout cancellation leaves the next read usable; close settles queued reads', windows, async t => {
  const { connection, peer } = await pipe(t)
  const out = Buffer.alloc(64)
  for (let i = 1; i <= 8; i++) {
    assert.equal(await connection.read(out, 1), 0)
    const read = connection.read(out, 600)
    setTimeout(() => peer.write(Buffer.from([i])), 10)
    assert.equal(await read, 1)
    assert.equal(out[0], i)
  }
  const first = connection.read(out, 3000)
  const second = connection.read(out, 3000)
  await delay(20)
  connection.close()
  assert.deepEqual(await Promise.all([first, second]), [0, 0])
})

test('Win32 report racing the timeout is delivered exactly once', windows, async t => {
  const { connection, peer } = await pipe(t)
  const out = Buffer.alloc(64)
  for (let i = 1; i <= 8; i++) {
    const read = connection.read(out, 10)
    setTimeout(() => peer.write(Buffer.from([i])), 10)
    // Either the read or the cancellation can win. A late report belongs to the next read.
    const count = await read
    assert.equal(count || await connection.read(out, 600), 1)
    assert.equal(out[0], i)
    assert.equal(await connection.read(out, 1), 0)
  }
})

test('Win32 disconnect reaches the protocol as a native error, not a timeout', windows, async t => {
  const { connection, peer } = await pipe(t)
  const protocol = new S99Protocol(connection, false, { timing: { drainMaxFrames: 0 } })
  connection.write = async () => { setTimeout(() => peer.destroy(), 20) }
  await assert.rejects(protocol.readVersion(), /HID (ReadFile|GetOverlappedResult) failed \(Win32 \d+\)/)
})

function ks99Config(connection) {
  const { G5Protocol, buildWirelessFrame } = require(join(dist, 'sinowealth-g5-protocol.cjs'))
  connection.info = { inputReportLength: 20, outputReportLength: 20 }
  const protocol = new G5Protocol(connection, { mapping: {} })
  const cfg = Uint8Array.from({ length: 128 }, (_, i) => i)
  cfg.set([0x5a, 0xa5], 126)
  const pages = Array.from({ length: 10 }, (_, i) =>
    buildWirelessFrame(0x44, 10, i, 0, i === 9 ? 2 : 14, cfg, i * 14))
  return { protocol, cfg, pages }
}

test('KS99 0x44 reads ten delayed 20-byte reports and grouped pages via Win32', windows, async t => {
  const { connection, peer } = await pipe(t)
  const { protocol, cfg, pages } = ks99Config(connection)
  for (const group of [1, 3]) {
    connection.write = async packet => {
      assert.equal(Buffer.from(packet).toString('hex'), '13440100' + '00'.repeat(15) + '58')
      for (let i = 0; i < pages.length; i += group) {
        const chunk = Buffer.concat(pages.slice(i, i + group))
        setTimeout(() => peer.write(chunk), (1 + i / group) * 40)
      }
    }
    assert.deepEqual(await protocol.readConfig(), cfg)
  }
})

test('KS99 rejects a missing page even if the 5A A5 tail arrived and reports checksum failures', windows, async t => {
  const { connection, peer } = await pipe(t)
  const { protocol, pages } = ks99Config(connection)
  const sent = []
  connection.write = async packet => {
    sent.push(packet[1])
    pages[3][19] ^= 1
    for (const page of pages) setTimeout(() => peer.write(page), (1 + page[3]) * 25)
  }
  await assert.rejects(protocol.applyEffect(1, 4, 2, false, { r: 1, g: 2, b: 3 }), /0x44.*9\/10.*校验失败 1/)
  assert.deepEqual(sent, [0x44])
})

for (const wireless of [false, true]) {
  test(`S99 ${wireless ? '2.4G' : 'USB'} reads delayed version, FunctionInfo and power via Win32`, windows, async t => {
    const { connection, peer } = await pipe(t)
    const protocol = new S99Protocol(connection, wireless)
    const requests = []
    connection.write = async packet => {
      const reply = Buffer.from(packet)
      const cmd = reply[3]
      const offset = reply.readUInt16LE(5)
      requests.push([cmd, offset])
      assert.equal(reply.readUInt16LE(1), 0)
      if (cmd === 3) reply.writeUInt16LE(0x1234, 12)
      if (cmd === 5) reply.fill(offset + 1, 8, 32)
      if (cmd === 26) reply.set([87, 1], 8)
      setTimeout(() => peer.write(reply), 20)
    }
    assert.equal(await protocol.readVersion(), 'V1234')
    assert.deepEqual(await protocol.readFunctionInfo(), new Uint8Array(48).fill(1).fill(25, 24))
    assert.deepEqual(await protocol.readPower(), { responded: true, percent: 87, charging: true })
    assert.deepEqual(requests, [[3, 0], [3, 24], [5, 0], [5, 24], [26, 0]])
  })
}
