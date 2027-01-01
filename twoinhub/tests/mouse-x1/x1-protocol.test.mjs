import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { FakeFirmwareLink as BaseFakeFirmwareLink } from './fake-firmware.mjs'

const dist = process.env.X1_TEST_DIST
assert.ok(dist, 'X1_TEST_DIST env required')
const load = (name) => import(`file://${join(dist, name + '.cjs').replace(/\\/g, '/')}`)

const proto = await load('x1-protocol')
const deviceMod = await load('x1-device')
const bindingsMod = await load('bindings')
const configMod = await load('config')
const mockMod = await load('mock-transport')

function hexToBytes(hex) {
  const clean = hex.trim().replace(/\s+/g, '')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

test('checksum & frame framing match real official capture vectors (Battery V1012 real X1)', () => {
  const batteryRx = hexToBytes('00 01 08 81 01 02 00 28 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 b5 00')
  assert.equal(batteryRx.length, 65)
  assert.equal(proto.hasValidX1Checksum(batteryRx), true)
  const parsed = proto.parseX1Response(batteryRx, 0x08, 0x81)
  assert.equal(proto.parseBatteryPercent(parsed.data), 40)

  const req = proto.buildX1Request({ group: 0x01, sub: 0x09, dataLength: 2, data: [1, 0x08], modeByte: 0 })
  assert.equal(req.length, 65)
  assert.deepEqual([...req.subarray(0, 9)], [0, 0, 0x01, 0x09, 2, 0, 0, 1, 8])
  assert.equal(proto.hasValidX1Checksum(req), true)
  assert.equal(proto.parseFirmwareVersion(new Uint8Array([0x12, 0x10, 0, 0])), 'V1012')
})

test('parseDpiAll parses official 5-stage layout and buildDpiAllSet mirrors layout', () => {
  const raw = proto.buildX1Request({
    group: 0x05,
    sub: 0x84,
    dataLength: 0x1c,
    modeByte: 0,
    data: [
      0x00, 0x02, 0x05,
      0x01, 0x90, 0x01, 0x90, 0x01,
      0x02, 0x20, 0x03, 0x20, 0x03,
      0x03, 0x40, 0x06, 0x40, 0x06,
      0x04, 0x80, 0x0c, 0x80, 0x0c,
      0x05, 0x00, 0x19, 0x00, 0x19,
    ],
  })
  raw[1] = 1
  proto.applyX1Checksum(raw)
  const res = proto.parseX1Response(raw, 0x05, 0x84)
  const dpi = proto.parseDpiAll(res.data)
  assert.equal(dpi.count, 5)
  assert.equal(dpi.activeStageId, 2)
  assert.deepEqual(dpi.stages.map((s) => s.x), [400, 800, 1600, 3200, 6400])

  const set = proto.buildDpiAllSet(dpi.stages, 3, true)
  assert.equal(set.dataLength, 0x38)
  assert.equal(set.data[1], 3)
  assert.equal(set.data[2], 5)
  assert.equal(proto.u16le(set.data, 4), 400)
})

test('response validation rejects echo mismatch, bad checksum and NACK statuses', () => {
  const valid = proto.buildX1Request({ group: 0x08, sub: 0x81, dataLength: 1, data: [40], modeByte: 0 })
  valid[1] = 1
  proto.applyX1Checksum(valid)

  assert.throws(() => proto.parseX1Response(valid, 0x05, 0x84), proto.X1EchoMismatchError)
  const corrupted = Uint8Array.from(valid)
  corrupted[7] = 41
  assert.throws(() => proto.parseX1Response(corrupted, 0x08, 0x81), proto.X1ChecksumError)
  const nack = Uint8Array.from(valid)
  nack[1] = 5
  proto.applyX1Checksum(nack)
  assert.throws(
    () => proto.parseX1Response(nack, 0x08, 0x81),
    (err) => err instanceof proto.X1StatusError && err.status === 5,
  )
})

test('binding catalog & label mapping match verified wire tuples', () => {
  assert.equal(bindingsMod.describeBinding(1, 1), '鼠标左键')
  assert.equal(bindingsMod.describeBinding(1, 2), '鼠标右键')
  assert.equal(bindingsMod.describeBinding(1, 3), '鼠标中键')
  assert.equal(bindingsMod.describeBinding(1, 4), '后退')
  assert.equal(bindingsMod.describeBinding(1, 5), '前进')
  assert.equal(bindingsMod.describeBinding(9, 1), 'DPI+')
  assert.equal(bindingsMod.describeBinding(9, 2), 'DPI-')
  assert.equal(bindingsMod.describeBinding(9, 3), 'DPI 循环')
  assert.equal(bindingsMod.describeBinding(2, 0x04, 0, 0), 'A')
  assert.equal(bindingsMod.describeBinding(2, 0x28, 0, 0), 'Enter')
  assert.equal(bindingsMod.describeBinding(2, 0x04, 1, 0), 'Ctrl + A（全选）')
  assert.equal(bindingsMod.describeBinding(13, 0xe9, 0, 0), '音量+')
  assert.equal(bindingsMod.describeBinding(13, 0x23, 0x02, 0), '主页')
  assert.equal(bindingsMod.describeBinding(12, 0x81, 0, 0), '电源')
  assert.equal(bindingsMod.defaultActionForSlot(11).code, 3)
})

class FakeFirmwareLink extends BaseFakeFirmwareLink {
  constructor() { super(proto) }
}

test('X1Device end-to-end roundtrip over simulated firmware with stale reply draining', async () => {
  const link = new FakeFirmwareLink()
  // Inject a stale FwVersion response ahead of the first Battery transaction reply:
  link.staleQueue.push(link.replyBytes(0x01, 0x87, [0x12, 0x10, 0, 0], 4))
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })

  const status = await dev.readStatus()
  assert.equal(status.batteryPercent, 50)
  assert.equal(status.firmware, 'V1012')
  assert.equal(status.charging, true)

  const initial = await dev.readParams()
  assert.equal(initial.profileId, 1)
  assert.equal(initial.activeStageId, 2)
  assert.equal(initial.pollingRate, 1000)
  assert.deepEqual(initial.stages.map((s) => s.x), [400, 800, 1600, 3200, 6400])
  assert.equal(initial.sleepTimeSeconds, 300)
  assert.equal(initial.lowBatteryThreshold, 10)
  assert.equal(initial.motionSync, true)
  assert.equal(initial.lod, 0)

  const next = await dev.applyPatch(
    {
      activeStageId: 3,
      pollingRate: 4000,
      lod: 1,
      motionSync: false,
      sleepTimeSeconds: 600,
      lowBatteryThreshold: 25,
      stages: [
        { id: 1, x: 1200, y: 1200, color: '#FF0000' },
        { id: 3, x: 1800, y: 2000, color: '#24d14c' },
      ],
      xyLinked: false,
      lighting: { enabled: false, brightness: 40, color: '#12AB34' },
      buttons: [{ buttonId: 5, type: 2, code: 0x04, param1: 1 }],
    },
    initial,
    [],
  )
  assert.equal(next.activeStageId, 3)
  assert.equal(next.pollingRate, 4000)
  assert.equal(next.lod, 1)
  assert.equal(next.motionSync, false)
  assert.equal(next.sleepTimeSeconds, 600)
  assert.equal(next.lowBatteryThreshold, 25)
  assert.equal(next.stages[0].x, 1200)
  assert.equal(next.stages[0].color, '#FF0000')
  assert.equal(next.stages[2].x, 1800)
  assert.equal(next.stages[2].y, 2000)
  assert.equal(next.xyLinked, false)
  assert.equal(next.lighting.enabled, false)
  assert.equal(next.lighting.brightness, 40)
  assert.equal(next.lighting.color, '#12AB34')
  assert.equal(next.buttons.find((b) => b.buttonId === 5)?.label, 'Ctrl + A（全选）')

  // Unchanged polling rate should not be re-written again on a repeat identical patch.
  const writesBefore = link.state.setCounts.get('1:9') ?? 0
  await dev.applyPatch({ pollingRate: 4000 }, next, [])
  assert.equal(link.state.setCounts.get('1:9') ?? 0, writesBefore)

  // Profile isolation: profile 2 buttons are independent and switchable.
  const p2 = await dev.applyPatch({ profileId: 2 }, next, [])
  assert.equal(p2.profileId, 2)
  assert.notEqual(p2.buttons.find((b) => b.buttonId === 5)?.label, 'Ctrl + A（全选）')
  await dev.resetButtonsToDefault(1)
  const backP1 = await dev.applyPatch({ profileId: 1 }, p2, [])
  assert.equal(backP1.buttons.find((b) => b.buttonId === 5)?.label, '前进')
  dev.close()
})

test('MockMouseTransport applies patches, isolates profiles and validates inputs', async () => {
  const mock = new mockMod.MockMouseTransport()
  await mock.start()
  const devices = await mock.listDevices()
  assert.equal(devices[0].kind, 'mouse')
  assert.equal(devices[0].moduleId, undefined)
  const first = await mock.readParams(devices[0].id, [])
  assert.equal(first.profileId, 1)
  const updated = await mock.applyParams(devices[0].id, { pollingRate: 8000, buttons: [{ buttonId: 2, type: 9, code: 1 }] }, [])
  assert.equal(updated.pollingRate, 8000)
  assert.equal(updated.buttons.find((b) => b.buttonId === 2).label, 'DPI+')
  await assert.rejects(() => mock.applyParams(devices[0].id, { pollingRate: 999 }, []))
  await mock.setConnected(false)
  await assert.rejects(() => mock.readParams(devices[0].id, []))
  await mock.setConnected(true)
  const after = await mock.readParams(devices[0].id, [])
  assert.equal(after.pollingRate, 8000)
  void configMod
})
