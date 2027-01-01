// S99 virtual device responder + full-protocol scenarios over real Windows pipes.
import assert from 'node:assert/strict'
import { VirtualHid } from '../bench.mjs'

function s99Report(reqCode, cmd, declared, offset, payload = []) {
  const out = new Uint8Array(64)
  out[0] = 4
  out[1] = reqCode & 0xff
  out[2] = (reqCode >> 8) & 0xff
  out[3] = cmd
  out[4] = declared
  out[5] = offset & 0xff
  out[6] = (offset >> 8) & 0xff
  out[7] = 0
  const bytes = payload instanceof Uint8Array ? payload : Uint8Array.from(payload)
  out.set(bytes.subarray(0, declared), 8)
  return out
}

class VirtualS99 {
  constructor(vhid, { replyDelayMs = 20 } = {}) {
    this.vhid = vhid
    this.replyDelayMs = replyDelayMs
    this.state = {
      info: new Uint8Array(48),
      custom: new Uint8Array(384),
      keymap0: new Uint8Array(384),
      keymap1: new Uint8Array(384),
    }
    this.state.info.set([0, 1, 100, 2, 0, 0, 255, 51, 102, 0, 255, 51, 102, 60, 0], 0)
    this.state.info[1] = 6
    this.state.info[2] = 4
    this.state.info[28] = 1
    this.sent = []
    // Fault-injection switches for scenarios.
    this.dropNextRead = null
    this.nackStream = false
    vhid.onPacket = (report) => this.handle(report)
  }

  resetSent() {
    this.sent.length = 0
  }

  reply(report, delayMs = this.replyDelayMs) {
    this.vhid.sendReport(report, delayMs)
  }

  handle(report) {
    const reqCode = report[1] | (report[2] << 8)
    const cmd = report[3]
    const declared = report[4]
    const offset = report[5] | (report[6] << 8)
    const payload = Uint8Array.from(report.subarray(8, 8 + declared))
    this.sent.push({ req: reqCode, cmd, declared, offset, payload })

    if (cmd === 6) {
      this.state.info.set(payload, offset)
      return
    }
    if (cmd === 11) {
      this.state.custom.set(payload, offset)
      return
    }
    if (cmd === 9) {
      this.state.keymap0.set(payload, offset)
      return
    }
    if (cmd === 39) {
      this.state.keymap1.set(payload, offset)
      return
    }
    if (cmd === 13) {
      this.state.info.fill(0)
      this.state.custom.fill(0)
      return
    }
    if (this.dropNextRead === cmd) {
      this.dropNextRead = null
      return
    }
    if (cmd === 5) {
      this.reply(s99Report(reqCode, 5, 24, offset, this.state.info.subarray(offset, offset + 24)))
      return
    }
    if (cmd === 10 || cmd === 8 || cmd === 38) {
      const source = cmd === 10 ? this.state.custom : cmd === 8 ? this.state.keymap0 : this.state.keymap1
      this.reply(s99Report(reqCode, cmd, declared, offset, source.subarray(offset, offset + declared)))
      return
    }
    if (cmd === 3) {
      const version = new Uint8Array(24)
      version[4] = 0x34
      version[5] = 0x12
      this.reply(s99Report(reqCode, 3, 24, offset, version))
      return
    }
    if (cmd === 26) {
      this.reply(s99Report(reqCode, 26, 6, 0, [76, 1, 0, 0, 0, 0]))
      return
    }
    if (cmd === 18) {
      if (this.nackStream) {
        this.reply(s99Report(reqCode, 0xff, 0, 0), 5)
        return
      }
      // streaming ACK: echo requestCode (wired header echoed as well).
      this.reply(s99Report(reqCode, cmd, declared, offset), 5)
    }
  }
}

async function setup(target, { wireless = false, replyDelayMs = 20, timing } = {}) {
  const vhid = await VirtualHid.create({ reportSize: 64 })
  const device = new VirtualS99(vhid, { replyDelayMs })
  const connection = vhid.createConnection(target.HidConnection)
  const options = {}
  if (timing) options.timing = timing
  const protocol = new target.S99Protocol(connection, wireless, options)
  const lighting = new target.S99Lighting(protocol)
  const cleanup = async () => {
    try {
      await lighting.dispose()
    } catch {
      // ignore
    }
    try {
      await protocol.dispose()
    } catch {
      // ignore
    }
    await vhid.close()
  }
  return { vhid, device, protocol, lighting, cleanup }
}

export const scenarios = [
  {
    name: 's99: delayed Win32 reads (version, FunctionInfo, power)',
    async run({ target }) {
      const ctx = await setup(target)
      try {
        const { protocol, device } = ctx
        assert.equal(await protocol.readVersion(), 'V1234')
        assert.deepEqual(
          Array.from(await protocol.readFunctionInfo()),
          Array.from(device.state.info),
        )
        assert.deepEqual(await protocol.readPower(), { responded: true, percent: 76, charging: true })
      } finally {
        await ctx.cleanup()
      }
    },
  },
  {
    name: 's99: dropped read reply retries and succeeds over real OVERLAPPED',
    async run({ target }) {
      const timing = {
        ...target.defaultS99Timing(),
        readTimeoutWiredMs: 60,
        readRetries: 2,
        drainTimeoutMs: 1,
        drainMaxFrames: 4,
      }
      const ctx = await setup(target, { timing })
      try {
        const { protocol, device } = ctx
        device.dropNextRead = 5
        const info = await protocol.readFunctionInfo()
        assert.deepEqual(Array.from(info), Array.from(device.state.info))
        const cmd5Writes = device.sent.filter((p) => p.cmd === 5)
        assert.equal(cmd5Writes.length, 3, 'page 0 retried once + page 1 (2 packets)')
      } finally {
        await ctx.cleanup()
      }
    },
  },
  {
    name: 's99: per-key apply writes table + reads back (numpad led 110)',
    async run({ target }) {
      const ctx = await setup(target)
      try {
        const { lighting, device } = ctx
        assert.equal(await lighting.initialize(), true)
        device.resetSent()
        const result = await lighting.apply({
          mode: 'static',
          effectId: 'perkey',
          colors: new Map([
            [0, { r: 255, g: 0, b: 0 }],
            [110, { r: 0, g: 0, b: 255 }],
          ]),
          brightness: 100,
          speed: 50,
        })
        assert.equal(result.success, true, `per-key apply failed: ${result.message}`)
        assert.deepEqual(Array.from(device.state.custom.subarray(110 * 3, 110 * 3 + 3)), [0, 0, 255])
        assert.equal(device.state.info[1], 19)
        const cmds = device.sent.map((p) => p.cmd)
        for (const cmd of [1, 11, 2, 6, 5, 10]) {
          assert.ok(cmds.includes(cmd), `missing cmd ${cmd} in per-key flow (${cmds.join(',')})`)
        }
        assert.equal(device.sent.filter((p) => p.cmd === 11).length, 7, '384B table = 7 wired pages')
      } finally {
        await ctx.cleanup()
      }
    },
  },
  {
    name: 's99: wired frame is 131 slots / 8 pages & includes numpad',
    async run({ target }) {
      const ctx = await setup(target)
      try {
        const { lighting, device } = ctx
        assert.equal(await lighting.initialize(), true)
        device.resetSent()
        const colors = new Map([
          [0, { r: 255, g: 0, b: 0 }],
          [110, { r: 0, g: 255, b: 0 }],
        ])
        await lighting.showFrame(colors)
        const frames = device.sent.filter((p) => p.cmd === 18)
        assert.equal(frames.length, 8, 'wired 393B frame is 8 pages')
        const all = Buffer.concat(frames.map((p) => Buffer.from(p.payload)))
        assert.equal(all.length, 393)
        assert.deepEqual([...all.subarray(110 * 3, 110 * 3 + 3)], [0, 255, 0], 'numpad led 110')
        assert.equal(device.state.info[1], 254)

        device.resetSent()
        await lighting.showFrame(colors)
        assert.equal(device.sent.filter((p) => p.cmd === 18).length, 8, 'wired resends identical frame')
        await lighting.stopStream()
        assert.equal(device.state.info[1], 6, 'stop restores cached static mode')
      } finally {
        await ctx.cleanup()
      }
    },
  },
  {
    name: 's99: 2.4G frame is 131 slots, dedupes identical frame, restores mode',
    async run({ target }) {
      const ctx = await setup(target, { wireless: true, replyDelayMs: 5 })
      try {
        const { lighting, device } = ctx
        assert.equal(await lighting.initialize(), true)
        device.resetSent()
        const colors = new Map([
          [0, { r: 255, g: 0, b: 0 }],
          [110, { r: 255, g: 255, b: 0 }],
        ])
        await lighting.showFrame(colors)
        const frames = device.sent.filter((p) => p.cmd === 18)
        assert.equal(frames.length, 8)
        const all = Buffer.concat(frames.map((p) => Buffer.from(p.payload)))
        assert.equal(all.length, 393)
        assert.deepEqual([...all.subarray(110 * 3, 110 * 3 + 3)], [255, 255, 0])
        assert.equal(device.state.info[1], 254)

        device.resetSent()
        await lighting.showFrame(colors)
        assert.equal(device.sent.length, 0, 'identical 2.4G frame sends no HID traffic')
        await lighting.stopStream()
        assert.equal(device.state.info[1], 6)
      } finally {
        await ctx.cleanup()
      }
    },
  },
]
