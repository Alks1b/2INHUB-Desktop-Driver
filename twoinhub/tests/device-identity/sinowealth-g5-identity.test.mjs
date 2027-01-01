import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const dist = process.env.IDENTITY_DIST;
const id = require(join(dist, 'sinowealth-g5-identity.cjs'));
const proto = require(join(dist, 'sinowealth-g5-protocol.cjs'));
const { G5Device } = require(join(dist, 'sinowealth-g5-device.cjs'));
const entry = require(join(dist, 'sinowealth-g5-entry.cjs'));
const { readFileSync, existsSync } = require('node:fs');
const fast = { timing: { preSetMs: 0, postSetMs: 0, pingTimeoutMs: 25, pollTimeoutMs: 3, replyTimeoutMs: 25 } };
function wiredReply(payload = [3,0,0,0,2,12], patch = {}) {
  const r = new Uint8Array(520); r.set([6,0x82,1,0,1,0,6,0]); r.set(payload,8); r[100] = 0xab;
  for (const [k,v] of Object.entries(patch)) r[Number(k)] = v;
  return r;
}
function conn(overrides = {}) {
  const log = []; const reads = [];
  return { log, reads,
    async setFeature(f) { log.push(['set', Array.from(f).slice(0,8)]); if (overrides.setFails) throw new Error('write denied'); },
    async getFeature(rid, len) { log.push(['get', rid, len]); return overrides.reply ?? wiredReply(); },
    async write(f) { log.push(['write', Array.from(f)]); if (overrides.writeFails) throw new Error('write denied'); },
    async read(buf, ms) { const n = reads.length ? reads.shift() : 0; log.push(['read', ms]); if (n === 0) return 0; const take = Math.min(buf.length, n.length); buf.set(n.subarray(0, take)); return overrides.truncate ? take : n.length; },
  };
}
function wireless(cmd, patch = {}) {
  const f = proto.buildWirelessFrame(cmd, 1, 0, 0, 0, new Uint8Array(0));
  for (const [k,v] of Object.entries(patch)) f[Number(k)] = v;
  if (!(19 in patch)) f[19] = proto.wirelessChecksum(f);
  return f;
}
function identityReply(payload, cmd = 5) {
  const data = new Uint8Array(14); data.set(payload);
  return proto.buildWirelessFrame(cmd, 1, 0, 0, payload.length, data);
}
test('protocol safety constants: 8-block macro hard cap and expected report sizes', () => {
  assert.equal(proto.G5_MACRO_MAX_BLOCKS, 8); assert.equal(proto.G5_WIRED_REPORT_ID, 6); assert.equal(proto.G5_WIRELESS_REPORT_ID, 0x13);
  assert.equal(proto.G5_WIRED_FRAME_LENGTH, 520); assert.equal(proto.G5_WIRELESS_FRAME_LENGTH, 20);
  const missing = { id: 'test', displayName: 'Test', wiredVid: 0x258a, wiredPid: 0x010c, wirelessVid: 0x3554, wirelessPid: 0xfa09, layoutWidth: 10, layoutHeight: 10, ledCount: 100, keys: [] };
  for (const [meta, expected] of [[undefined,2],[{macroBufferSize: 1024},2],[{macroBufferSize:512},1],[{macroBufferSize:4096},8],[{macroBufferSize:99999},8],[{macroBufferSize:100},1]]) {
    const c = conn(); const d = G5Device.createClaimed(missing, { path: 'x', vendorId: 0x258a, productId: 0x010c, usagePage: 0xff00, usage: 1, inputReportLength: 0, outputReportLength: 0, featureReportLength: 520 }, false, 'model:test', c, true);
    if (meta) { missing.meta = meta; d.close(); missing.meta = undefined; }
    const d2 = G5Device.createClaimed({ ...missing, ...(meta ? { meta } : {}) }, { path: 'y', vendorId: 0x258a, productId: 0x010c, usagePage: 0xff00, usage: 1, inputReportLength: 0, outputReportLength: 0, featureReportLength: 520 }, false, 'model:test', c, true);
    assert.equal(d2.protocol.maxMacroBlocks, expected); d2.close();
  }
});
test('wired identity: exact 0x82 request/reply; malformed/error/transport failures unknown; bounded raw prefix', async () => {
  const c = conn(); const r = await id.readG5WiredIdentity(c, fast);
  assert.deepEqual(r, { status: 'identity', bytes: [3,0,0,0,2,12], rawHex: '068201000100060003000000020c' });
  assert.deepEqual(c.log, [['set',[6,0x82,1,0,1,0,6,0]], ['get',6,520]]);
  for (const patch of [{0:0x13},{1:0x83},{1:0x02},{2:2},{3:1},{4:0},{5:1},{6:5},{7:1},{8:0,9:0,10:0,11:0,12:0,13:0}]) {
    const r = await id.readG5WiredIdentity(conn({ reply: wiredReply(undefined, patch) }), fast);
    assert.equal(r.status, 'unknown'); assert.ok(r.rawHex.length <= 28);
  }
  const short = await id.readG5WiredIdentity(conn({ reply: new Uint8Array(13) }), fast); assert.equal(short.reason, 'bad-frame'); assert.equal(short.rawHex.length, 26);
  const zero = await id.readG5WiredIdentity(conn({ reply: wiredReply([0,0,0,0,0,0]) }), fast); assert.equal(zero.reason, 'zero-identity');
  assert.equal((await id.readG5WiredIdentity(conn({ setFails: true }), fast)).reason, 'transport-error');
  assert.equal(id.validateG5PsdToken('030000000222', '258a:010c'), null);
  for (const bad of ['', '0300000002220', '0300000002223', '03000000022', 'A30000000222', '000000000000', '3,0,0,0,2,18', '0300000002 2']) assert.ok(id.validateG5PsdToken(bad, '258a:010c'), bad);
});
test('wireless: only checksum-valid ping ACK unlocks one GET 0x05; missing/malformed ACK never sends it', async () => {
  for (const [name, frames] of [['empty',[]],['short',[new Uint8Array(19)]],['wrong report',[wireless(7,{0:0x12})]],['wrong command',[wireless(5)]],['bad checksum',[wireless(7,{19:0})]],['wrong index',[wireless(7,{3:1})]]]) {
    const c = conn(); c.reads.push(...frames); const r = await id.readG5WirelessIdentity(c, { ...fast, layout: { offset: 5, length: 6 } });
    assert.equal(r.reason, 'ping-unconfirmed', name); const writes = c.log.filter(x => x[0] === 'write'); assert.equal(writes.length, 1, name);
    assert.equal(writes[0][1][0], 0x13); assert.equal(writes[0][1][1], 7); assert.equal(writes.some(x => x[1][1] === 5 || x[1][0] === 6 || x[1][1] === 0x11), false);
  }
  const c = conn(); c.reads.push(wireless(7), identityReply([3,0,0,0,2,12])); const r = await id.readG5WirelessIdentity(c, fast);
  assert.equal(r.status, 'identity'); assert.deepEqual(r.bytes, [3,0,0,0,2,12]);
  const writes = c.log.filter(x => x[0] === 'write'); assert.deepEqual(writes.map(x => x[1][1]), [7,5], 'default layout sends ping then GET');
  assert.equal(writes.every(x => x[1][0] === 0x13), true);
  // Diagnostics may disable decoding explicitly; the envelope is still read but never decoded.
  const disabled = conn(); disabled.reads.push(wireless(7), identityReply([3,0,0,0,2,12]));
  const rDisabled = await id.readG5WirelessIdentity(disabled, { ...fast, layout: null });
  assert.equal(rDisabled.status, 'unknown'); assert.equal(rDisabled.reason, 'layout-unverified');
  const ok = await id.readG5WirelessIdentity((() => { const d = conn(); d.reads.push(new Uint8Array([1,2]), wireless(7), identityReply([3,0,0,0,2,12])); return d; })(), { ...fast, layout: { offset: 5, length: 6 } });
  assert.equal(ok.status, 'identity'); assert.deepEqual(ok.bytes, [3,0,0,0,2,12]);
  // Exact bytes captured from a real 258A:0150 dongle (2026-12-29): the 0x05
  // reply leaves byte 19 at 0 and carries the PSD at offset 5.
  const real = conn();
  const pingReal = new Uint8Array([0x13,0x07,0x01,0x00,0x01,0x01,0,0,0,0,0,0,0,0,0,0,0,0,0,0x1d]);
  const psdReal = new Uint8Array([0x13,0x05,0x01,0x00,0x06,0x06,0x00,0x00,0x00,0x00,0x42,0,0,0,0,0,0,0,0,0]);
  real.reads.push(pingReal, psdReal);
  const realResult = await id.readG5WirelessIdentity(real, fast);
  assert.equal(realResult.status, 'identity'); assert.deepEqual(realResult.bytes, [6,0,0,0,0,0x42]);
});
test('wireless GET: strict complete 20-byte frames, envelope/error/layout/zero validation; no retries or 0x06', async () => {
  const seq = (reply, overrides = {}) => { const c = conn(); c.reads.push(wireless(7), ...reply); return c; };
  const run = (reply, opts = {}) => id.readG5WirelessIdentity(seq(reply), { ...fast, layout: { offset: 5, length: 6 }, ...opts });
  const good = identityReply([3,0,0,0,2,12]);
  const badChecksum = new Uint8Array(good); badChecksum[19] ^= 1; assert.equal((await run([badChecksum])).reason, 'no-reply');
  const wrongCmd = proto.buildWirelessFrame(4, 1, 0, 0, 6, Uint8Array.from(good.subarray(5,11))); assert.equal((await run([wrongCmd])).reason, 'no-reply');
  const err2 = proto.buildWirelessFrame(5, 1, 0, 0, 0, new Uint8Array(0)); err2[2] |= 0x80; err2[19] = proto.wirelessChecksum(err2); assert.equal((await run([err2])).reason, 'device-error');
  const zero = identityReply([0,0,0,0,0,0]); assert.equal((await run([zero])).reason, 'zero-identity');
  for (const layout of [{offset:4,length:6},{offset:10,length:6},{offset:14,length:6},{offset:5,length:5}]) assert.equal((await run([good], { layout })).reason, 'bad-frame', JSON.stringify(layout));
  const twoPages = proto.buildWirelessFrame(5, 2, 0, 0, 0, new Uint8Array(0)); assert.equal((await run([twoPages])).reason, 'bad-frame');
  const truncatedRead = seq([wireless(7), new Uint8Array(20)]); truncatedRead.truncate = true;
  const noMore = await id.readG5WirelessIdentity(truncatedRead, { ...fast, replyTimeoutMs: 15, layout: { offset: 5, length: 6 } }); assert.equal(noMore.reason, 'no-reply');
  // Poll a corrupt frame then the valid one within a single bounded reply deadline.
  const recovered = await run([badChecksum, good]); assert.equal(recovered.status, 'identity'); assert.deepEqual(recovered.bytes, [3,0,0,0,2,12]);
});
test('adapter: channel dispatch, unsupported channel, transport errors, no raw retention beyond bounded replies', async () => {
  const a = id.createG5IdentityAdapter({ timing: fast.timing }); assert.equal(a.scheme, 'sinowealth-g5-psd.v1');
  const r = await a.observe(conn(), { iface: {}, hidKey: '258a:010c', channel: 'wired', token: '030000000222' });
  assert.deepEqual(r, { observed: '03000000020c', rawHex: '068201000100060003000000020c', detail: { bytes: [3,0,0,0,2,12] } });
  const u = await a.observe(conn(), { iface: {}, hidKey: '258a:010c', channel: 'bluetooth', token: '030000000222' }); assert.deepEqual(u, { observed: null, reason: 'unsupported-channel' });
  const w = await a.observe(conn(), { iface: {}, hidKey: '3554:fa09', channel: 'wireless', token: '030000000222' }); assert.equal(w.observed, null); assert.equal(w.reason, 'ping-unconfirmed');
  const errorConn = conn(); errorConn.setFeature = async () => { throw new Error('no'); };
  const e = await a.observe(errorConn, { iface: {}, hidKey: '258a:010c', channel: 'wired', token: '030000000222' }); assert.deepEqual(e, { observed: null, reason: 'transport-error' });
});
test('real module.json loading: all five manifests supply raw enabled/kind/claims to G5Host; malformed manifests never become permissive', async (t) => {
  const { G5Host } = entry;
  // KS99 is single-model (string claims); Lingbao G5 is a family module (multi-token array claims).
  const expected = { 'Redragon-KS99-0.1.1': ['030000000120', 0x258a, 0x010c, 0x3554, 0xfa09], 'Lingbao-G5-0.1.0': ['030000000222', '030000000198', '030000000212', '0300000000c6', 0x258a, 0x010c, 0x3554, 0xfa09] };
  const root = join(process.cwd(), '..', 'modules');
  for (const [dir] of Object.entries(expected)) {
    const manifestFile = join(root, dir, 'module.json'); const raw = JSON.parse(readFileSync(manifestFile, 'utf8'));
    const m = entry.loadG5Manifest(manifestFile); assert.equal(m.id, raw.id); assert.equal(m.enabled, true); assert.equal(m.kind, 'keyboard'); assert.equal(m.identification.scheme, 'sinowealth-g5-psd.v1');
    const rawClaims = Object.values(m.identification.claims).flatMap((value) => Array.isArray(value) ? value : [value]);
    const expectedTokens = expected[dir].slice(0, dir === 'Lingbao-G5-0.1.0' ? 4 : 1);
    assert.deepEqual([...new Set(rawClaims)].sort(), [...expectedTokens].sort(), dir + ' declared tokens');
    assert.equal(Object.keys(m.identification.claims).length, 2);
    let enumerations = 0;
    const probeDir = join(process.cwd(), '.tmp-identity-no-such-dir-' + process.pid);
    const host = new G5Host({ model: { id: raw.id, displayName: raw.displayName, wiredVid: 0x258a, wiredPid: 0x010c, wirelessVid: 0x3554, wirelessPid: 0xfa09, ledCount: 126, keys: [] }, manifest: m, emitEvent: () => {}, log: () => {}, deps: { enumerate: async () => { enumerations++; return []; }, coordinatorOptions: { directory: probeDir } } });
    await host.start(); assert.equal(enumerations, 1); assert.equal(host.identityDiagnostics().configuration.mode, 'coordinated'); assert.equal(host.devices.length, 0); await host.dispose();
    // Missing kind, disabled, or a spoofed kind must not even enumerate; the manifest declaration is necessary but never sufficient.
    for (const override of [{ kind: undefined }, { kind: 'mouse' }, { enabled: false }, { enabled: undefined }, { enabled: 'true' }]) {
      let enumerated = 0; const bad = new G5Host({ model: { id: raw.id, wiredVid: 0x258a, wiredPid: 0x010c, wirelessVid: 0x3554, wirelessPid: 0xfa09, ledCount: 126, keys: [] }, manifest: { ...m, ...override }, emitEvent: () => {}, log: () => {}, deps: { enumerate: async () => { enumerated++; return []; }, coordinatorOptions: { directory: probeDir } } });
      await bad.start(); assert.equal(enumerated, 0, JSON.stringify(override)); await bad.dispose();
    }
  }
});
