import assert from 'node:assert/strict'

/** In-memory X1 firmware simulator speaking real 65-byte packets on SetFeature/GetFeature. */
export class FakeFirmwareLink {
  constructor(proto) {
    this.proto = proto
    this.closed = false
    this.lastReq = null
    this.staleQueue = []
    this.state = {
      stages: [
        { id: 1, x: 400, y: 400 },
        { id: 2, x: 800, y: 800 },
        { id: 3, x: 1600, y: 1600 },
        { id: 4, x: 3200, y: 3200 },
        { id: 5, x: 6400, y: 6400 },
      ],
      activeStageId: 2,
      pollingCode: 0x08,
      pollingFlag: 1,
      lod: 0,
      motionSync: 1,
      angleSnap: 0,
      ripple: 0,
      autoSleep: 1,
      sleepSeconds: 300,
      lowBattery: 10,
      ledOn: 1,
      ledBright: 255,
      ledRgb: [10, 20, 30],
      activeProfile: 1,
      profileIds: [1, 2, 3, 4],
      profiles: new Map(),
      setCounts: new Map(),
      stageColors: new Map([
        [1, [255, 0, 0]],
        [2, [128, 0, 128]],
        [3, [0, 0, 255]],
        [4, [0, 255, 0]],
        [5, [255, 128, 0]],
        [6, [0, 200, 255]],
      ]),
      macros: new Map(),
    }
    for (const pid of [1, 2, 3, 4]) {
      const m = new Map()
      for (const id of [1, 2, 3, 4, 5, 11]) {
        m.set(id, id === 11 ? [pid, id, 9, 3, 0, 0] : [pid, id, 1, id, 0, 0])
      }
      this.state.profiles.set(pid, m)
    }
    // Dynamic macro slots: device starts with no macros (real X1 allows creating 1..32).
  }

  close() {
    this.closed = true
  }

  replyBytes(group, sub, data, dataLength = data.length) {
    const out = new Uint8Array(65)
    out[0] = 0
    out[1] = 1
    out[2] = group
    out[3] = sub
    out[4] = dataLength
    out[5] = 0
    data.forEach((v, i) => {
      if (i < 56) out[7 + i] = v & 0xff
    })
    this.proto.applyX1Checksum(out)
    return out
  }

  async setFeature(buf65) {
    assert.equal(buf65.length, 65)
    assert.equal(this.proto.hasValidX1Checksum(buf65), true)
    this.lastReq = Uint8Array.from(buf65)
    const g = buf65[2]
    const s = buf65[3]
    const d = [...buf65.subarray(7, 63)]
    const key = `${g.toString(16)}:${s.toString(16)}`
    this.state.setCounts.set(key, (this.state.setCounts.get(key) ?? 0) + 1)

    switch (key) {
      case '1:9': this.state.pollingFlag = d[0]; this.state.pollingCode = d[1]; break
      case '5:4': {
        const count = d[2]
        this.state.stages = []
        for (let i = 0; i < count; i++) {
          const off = 3 + i * 5
          this.state.stages.push({ id: d[off], x: d[off + 1] | (d[off + 2] << 8), y: d[off + 3] | (d[off + 4] << 8) })
        }
        this.state.activeStageId = d[1]
        break
      }
      case '5:5': this.state.stageColors.set(d[1], [d[2], d[3], d[4]]); break
      case '5:1': this.state.activeStageId = d[1]; break
      case '5:2': {
        const x = d[1] | (d[2] << 8)
        const st = this.state.stages.find((s) => s.id === this.state.activeStageId)
        if (st) { st.x = x; st.y = d[3] | (d[4] << 8) }
        break
      }
      case '7:2': this.state.lod = d[2] ? 1 : 0; break
      case '7:3': this.state.ripple = d[1]; break
      case '7:4': this.state.angleSnap = d[1]; break
      case '7:5': this.state.motionSync = d[1]; break
      case '8:2': this.state.lowBattery = d[0]; break
      case '8:4': this.state.autoSleep = d[1]; break
      case '8:5': this.state.sleepSeconds = d[1] | (d[2] << 8); break
      case '3:1': this.state.ledOn = d[2]; break
      case '3:2': this.state.ledRgb = [d[2], d[3], d[4]]; break
      case '3:3': this.state.ledBright = d[2]; break
      case '2:6': this.state.activeProfile = d[0]; break
      case '2:4': {
        // Delete onboard profile slot: [id] (keep at least one; deleting active switches away first).
        const id = d[0]
        if (this.state.profileIds.length > 1 && this.state.profileIds.includes(id)) {
          this.state.profileIds = this.state.profileIds.filter((x) => x !== id)
          this.state.profiles.delete(id)
          if (this.state.activeProfile === id) this.state.activeProfile = this.state.profileIds[0]
        }
        break
      }
      case '2:5': {
        // Device reset profile: [id] — restore that slot's buttons to slot defaults.
        const id = d[0]
        const m = this.state.profiles.get(id)
        if (m) for (const btn of [1, 2, 3, 4, 5, 11]) m.set(btn, [id, btn, 1, btn, 0, 0])
        break
      }
      case '4:1': {
        const btn = d[1]
        this.state.profiles.get(d[0]).set(btn, [d[0], d[1], d[2], d[3], d[4], d[5]])
        break
      }
      case '6:3': {
        // Create macro slot: [idLo,idHi,sizeLo,sizeHi,0,0] (no leading zero byte)
        const id = d[0] | (d[1] << 8)
        const size = d[2] | (d[3] << 8)
        if (id >= 1 && id <= 32 && size > 0 && size <= 16384 && !this.state.macros.has(id)) {
          this.state.macros.set(id, { id, size, nameBytes: [], data: new Array(size).fill(0) })
        }
        break
      }
      case '6:4': {
        // Delete macro slot: [idLo,idHi]
        const id = d[0] | (d[1] << 8)
        this.state.macros.delete(id)
        break
      }
      case '6:5': {
        const id = d[0] | (d[1] << 8)
        const off = d[2] | (d[3] << 8)
        const total = d[4] | (d[5] << 8)
        const slot = this.state.macros.get(id)
        if (slot && total <= 100) {
          const next = new Array(total).fill(0)
          for (let i = 0; i < total; i++) {
            if (off + i < total && i < 50) next[off + i] = d[6 + i]
            else if (off + i < slot.nameBytes.length) next[i] = slot.nameBytes[off + i]
          }
          // Fill bytes outside current chunk from old bytes at same positions
          for (let i = 0; i < total; i++) {
            if (i < off || i >= off + 50) next[i] = slot.nameBytes[i] ?? 0
          }
          slot.nameBytes = next
        }
        break
      }
      case '6:6': {
        const id = d[0] | (d[1] << 8)
        const off = d[2] | (d[3] << 8)
        const slot = this.state.macros.get(id)
        if (slot && off >= 0 && off < slot.size) {
          for (let i = 0; i < 50 && off + i < slot.size; i++) slot.data[off + i] = d[6 + i]
        }
        break
      }
      default: break
    }
  }

  async getFeature() {
    if (this.staleQueue.length > 0) return this.staleQueue.shift()
    const r = this.lastReq
    const g = r[2]
    const s = r[3]
    const d = [...r.subarray(7, 63)]
    const st = this.state
    switch (`${g.toString(16)}:${(s | 0x80).toString(16)}`) {
      case '8:81': return this.replyBytes(g, s, [50], 1)
      case '8:83': return this.replyBytes(g, s, [4], 1)
      case '1:87': return this.replyBytes(g, s, [0x12, 0x10, 0, 0], 4)
      case '1:84': return this.replyBytes(g, s, [0x17, 0x27, 0xa6, 0x50], 4)
      case '1:89': return this.replyBytes(g, s, [st.pollingFlag, st.pollingCode], 2)
      case '2:86': return this.replyBytes(g, s, [st.activeProfile], 1)
      case '2:84': return this.replyBytes(g, s, [d[0]], 1)
      case '2:85': return this.replyBytes(g, s, [d[0]], 1)
      case '2:82': return this.replyBytes(g, s, [st.profileIds.length, ...st.profileIds], 17)
      case '5:84': {
        const payload = [0, st.activeStageId, st.stages.length]
        for (const stage of st.stages) payload.push(stage.id, stage.x & 0xff, stage.x >> 8, stage.y & 0xff, stage.y >> 8)
        return this.replyBytes(g, s, payload, payload.length)
      }
      case '5:81': return this.replyBytes(g, s, [0, st.activeStageId], 2)
      case '5:85': {
        const rgb = st.stageColors.get(d[1]) ?? [0, 0, 0]
        return this.replyBytes(g, s, [0, d[1], rgb[0], rgb[1], rgb[2], 0], 6)
      }
      case '7:81': return this.replyBytes(g, s, [0, 0x51, 0, 0], 4)
      case '7:82': return this.replyBytes(g, s, [0, st.lod, 0], 3)
      case '7:83': return this.replyBytes(g, s, [0, st.ripple], 2)
      case '7:84': return this.replyBytes(g, s, [0, st.angleSnap], 2)
      case '7:85': return this.replyBytes(g, s, [0, st.motionSync], 2)
      case '8:82': return this.replyBytes(g, s, [st.lowBattery], 1)
      case '8:84': return this.replyBytes(g, s, [0, st.autoSleep], 2)
      case '8:85': return this.replyBytes(g, s, [0, st.sleepSeconds & 0xff, st.sleepSeconds >> 8], 3)
      case '3:81': return this.replyBytes(g, s, [0, 1, st.ledOn], 3)
      case '3:82': return this.replyBytes(g, s, [0, 1, ...st.ledRgb], 5)
      case '3:83': return this.replyBytes(g, s, [0, 1, st.ledBright], 3)
      case '4:81': return this.replyBytes(g, s, st.profiles.get(d[0]).get(d[1]), 6)
      case '6:81': return this.replyBytes(g, s, [st.macros.size, 0], 2)
      case '6:82': {
        const ids = [...st.macros.keys()].sort((a, b) => a - b)
        const want = Math.min(d[0] || ids.length, ids.length)
        const out = [want, 0, 0, 0]
        for (const id of ids.slice(0, want)) out.push(id & 0xff, (id >> 8) & 0xff)
        while (out.length < 56) out.push(0)
        return this.replyBytes(g, s, out, 56)
      }
      case '6:83': {
        const id = d[0] | (d[1] << 8)
        const sz = st.macros.get(id)?.size ?? 50
        return this.replyBytes(g, s, [id & 0xff, id >> 8, sz & 0xff, sz >> 8, 0, 0], 6)
      }
      case '6:85': {
        const id = d[0] | (d[1] << 8)
        const off = d[2] | (d[3] << 8)
        const nb = st.macros.get(id)?.nameBytes ?? []
        const out = [id & 0xff, id >> 8, off & 0xff, off >> 8, nb.length & 0xff, (nb.length >> 8) & 0xff]
        for (let i = 0; i < 50; i++) out.push(nb[off + i] ?? 0)
        return this.replyBytes(g, s, out, 56)
      }
      case '6:86': {
        const id = d[0] | (d[1] << 8)
        const off = d[2] | (d[3] << 8)
        const arr = st.macros.get(id)?.data ?? []
        const out = [id & 0xff, id >> 8, off & 0xff, off >> 8, 0, 0]
        for (let i = 0; i < 50; i++) out.push(arr[off + i] ?? 0)
        return this.replyBytes(g, s, out, 56)
      }
      case '6:87': return this.replyBytes(g, s, [0x20, 0, 0x80, 0xc2, 0, 0, 0, 0, 0, 0], 10)
      default: {
        const out = this.replyBytes(g, s, [])
        out[1] = 5
        this.proto.applyX1Checksum(out)
        return out
      }
    }
  }
}
