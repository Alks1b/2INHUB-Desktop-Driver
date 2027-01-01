import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FakeFirmwareLink } from './fake-firmware.mjs'

const dist = process.env.X1_TEST_DIST
assert.ok(dist, 'X1_TEST_DIST env required')
const load = (name) => import(pathToFileURL(join(dist, name + '.cjs')).href)

const proto = await load('x1-protocol')
const deviceMod = await load('x1-device')
const watcherMod = await load('dpi-change-watcher')

test('X1Device reads the active DPI stage id and snapshot via 05:81 + 05:84', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  assert.equal(await dev.readActiveDpiStageId(), 2)
  assert.deepEqual(await dev.readActiveDpiSnapshot(), { stageId: 2, x: 800, y: 800, stageCount: 5 })
  link.state.activeStageId = 4
  assert.equal(await dev.readActiveDpiStageId(), 4)
  assert.deepEqual(await dev.readActiveDpiSnapshot(), { stageId: 4, x: 3200, y: 3200, stageCount: 5 })
  dev.close()
})

test('X1DpiChangeWatcher seeds baseline silently, reports device-side switches, and ignores observeActiveStage', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  const events = []
  const watcher = new watcherMod.X1DpiChangeWatcher(dev, (payload) => events.push(payload))

  // First poll only seeds the baseline (no popup at startup).
  assert.equal(await watcher.poll(), true)
  assert.equal(events.length, 0)

  // Unchanged stage -> nothing.
  assert.equal(await watcher.poll(), true)
  assert.equal(events.length, 0)

  // Hardware DPI button press changes the active stage -> one event with the stage's value.
  link.state.activeStageId = 3
  assert.equal(await watcher.poll(), true)
  assert.deepEqual(events, [{ stageId: 3, x: 1600, y: 1600, stageCount: 5 }])

  // Same stage again -> no duplicate event.
  assert.equal(await watcher.poll(), true)
  assert.equal(events.length, 1)

  // Our own params_apply changes the stage: observeActiveStage suppresses the notice.
  link.state.activeStageId = 5
  watcher.observeActiveStage(5)
  assert.equal(await watcher.poll(), true)
  assert.equal(events.length, 1)

  // Another hardware switch after that is reported again.
  link.state.activeStageId = 1
  assert.equal(await watcher.poll(), true)
  assert.deepEqual(events[1], { stageId: 1, x: 400, y: 400, stageCount: 5 })

  // reset() drops the baseline: the next poll seeds silently instead of notifying.
  link.state.activeStageId = 6
  watcher.reset()
  assert.equal(await watcher.poll(), true)
  assert.equal(events.length, 2)
  dev.close()
})

test('X1DpiChangeWatcher backs off when the 2.4G link is asleep and swallows the error', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  const originalGet = dev.get.bind(dev)
  dev.get = async () => {
    const err = new proto.X1StatusError(0x05, 0x05, 0x81)
    throw err
  }
  let now = 1000
  const events = []
  const watcher = new watcherMod.X1DpiChangeWatcher(dev, (payload) => events.push(payload), () => now)
  assert.equal(await watcher.poll(), false)
  // Backoff skips polling until the window elapses (no request made).
  dev.get = async () => {
    throw new Error('should not poll during backoff')
  }
  assert.equal(await watcher.poll(), false)
  now += 3500
  dev.get = originalGet
  assert.equal(await watcher.poll(), true, 'resumes and seeds baseline after backoff')
  assert.equal(events.length, 0)
  dev.close()
})
