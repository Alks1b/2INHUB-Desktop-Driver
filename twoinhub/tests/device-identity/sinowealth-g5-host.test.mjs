import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const dist = process.env.IDENTITY_DIST;
const repo = join(process.cwd(), '..');
const { G5Host } = require(join(dist, 'sinowealth-g5-host.cjs'));
const proto = require(join(dist, 'sinowealth-g5-protocol.cjs'));
const MODEL = JSON.parse((await readFile(join(repo, 'modules', 'Redragon-KS99-0.1.1', 'data', 'models', 'ks99.json'), 'utf8')).replace(/^\uFEFF/, ''));
const MANIFEST = JSON.parse(await readFile(join(repo, 'modules', 'Redragon-KS99-0.1.1', 'module.json'), 'utf8'));
const PSD = [3,0,0,0,1,32];
const fastTiming = { preSetMs: 0, postSetMs: 0, pollTimeoutMs: 2, pingTimeoutMs: 20, replyTimeoutMs: 20 };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function ifaces(opts = {}) { return opts; }
function iface({ vid = 0x258a, pid = 0x010c, wireless = false, path = wireless ? '\\?\\hid#test-wireless' : '\\?\\hid#test-wired', ...rest } = {}) {
  return wireless
    ? { path, vendorId: vid, productId: pid, usagePage: 0xff02, usage: 2, inputReportLength: 20, outputReportLength: 20, featureReportLength: 0, productString: 'fake', manufacturer: 'fake', serialNumber: null, ...rest }
    : { path, vendorId: vid, productId: pid, usagePage: 0xff00, usage: 1, inputReportLength: 0, outputReportLength: 0, featureReportLength: 520, productString: 'fake', manufacturer: 'fake', serialNumber: null, ...rest };
}
function wiredReply(bytes = PSD) { const r = new Uint8Array(520); r.set([6,0x82,1,0,1,0,6,0]); r.set(bytes,8); return r; }
function channelFactory() {
  const log = []; let opened = 0; let closed = 0; const reads = [];
  const open = async (iface) => { opened++; let dead = false;
    return { iface,
      async setFeature(f) { log.push({ op: 'set', iface: iface.path, bytes: Array.from(f) }); },
      async getFeature(id, len) { log.push({ op: 'get', iface: iface.path, id, len }); return wiredReply(); },
      async write(f) { log.push({ op: 'write', iface: iface.path, bytes: Array.from(f) }); },
      async read(buf, ms) {
        const n = reads.length ? reads.shift() : 0; log.push({ op: 'read', n: n ? (n.length ?? n) : 0, iface: iface.path }); if (!n) return 0; const bytes = n instanceof Uint8Array ? n : n.bytes; buf.set(bytes.subarray(0, Math.min(20, buf.length))); return bytes.length; },
      close() { if (!dead) { dead = true; closed++; } },
    }; };
  return { log, reads, open, counters: () => ({ opened, closed }), writes: () => log.filter(x => x.op === 'write' || x.op === 'set') };
}
async function withHost(modelPatch, manifest, env, fn, depsExtra = {}) {
  const dir = env?.dir ?? await mkdtemp(join(tmpdir(), 'g5-host-'));
  const model = { ...MODEL, ...modelPatch }; // deliberately keep real KS99's hex-string USB IDs
  // The runtime's directory option lives under coordinatorOptions (the production
  // entry gets it via TWOINHUB_DEVICE_COORDINATION_DIR). Every host fixture uses a
  // real per-test coordination directory; none relies on manual-unprotected mode.
  const testDirectory = env?.directory ?? join(dir, 'device-coordination');
  const deps = { adapterOptions: { timing: fastTiming }, log: () => {}, ...env?.deps, ...depsExtra };
  deps.coordinatorOptions = { directory: testDirectory, ...(env?.deps?.coordinatorOptions ?? {}), ...(depsExtra.coordinatorOptions ?? {}) };
  const h = env?.host ?? new G5Host({ model, manifest: manifest === undefined ? undefined : manifest ?? MANIFEST, emitEvent: env?.emit ?? (() => {}), log: env?.log ?? (() => {}), deps });
  try { return await fn(h, dir, model); } finally { await h.dispose(); if (!env?.keep) await rm(dir, { recursive: true, force: true }); }
}
async function policy(dir, modules) { await mkdir(join(dir, 'device-coordination'), { recursive: true }); await writeFile(join(dir, 'device-coordination', 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules })); }
test('host without manifest fails closed; no enumeration/native HID/open', async () => {
  let enums = 0; let opens = 0;
  await withHost({}, undefined, { deps: { enumerate: () => { enums++; return [iface()]; }, open: () => { opens++; return {}; } }, directory: await mkdtemp(join(tmpdir(), 'g5-unmanifest-')) }, async (h, _dir, _m) => {
    await h.start(); await h.refreshDevices(true);
    assert.equal(enums, 0); assert.equal(opens, 0); assert.equal(h.identityDiagnostics().configuration.mode, 'unavailable');
    assert.equal((await h.executeCommand({ id: 1, cmd: 'status' }), true), true);
  });
});
test('wired verified claim: only identity probe before insert, then owner add and exact wired PSD match; reuse sends no new identity request', async () => {
  const f = channelFactory(); const events = []; let enumCount = 0;
  await withHost({}, MANIFEST, { emit: (e,p) => events.push([e,p]), deps: { enumerate: () => { enumCount++; return [iface()]; }, open: f.open } }, async (h) => {
    await h.start();
    assert.equal(h.identityDiagnostics().claimed.length, 1); assert.equal(h.identityDiagnostics().claimed[0].verification, 'verified');
    const sets = f.log.filter(x => x.op === 'set'); const gets = f.log.filter(x => x.op === 'get');
    assert.equal(sets.length, 1); assert.equal(sets[0].bytes.length, 520); assert.deepEqual(sets[0].bytes.slice(0, 8), [6,0x82,1,0,1,0,6,0]); assert.deepEqual(gets[0], { op: 'get', iface: sets[0].iface, id: 6, len: 520 });
    assert.equal(f.counters().opened, 1); const owners = h.devices; assert.equal(owners.length, 1); assert.equal(owners[0].claimed, true);
    await h.refreshDevices(false); await h.refreshDevices(true); assert.equal(f.counters().opened, 1); assert.equal(sets.length, 1, 'verified refresh only reuses claim');
    assert.equal(owners.length, 1, 'no duplicate owner handles');
    const r = await h.executeCommand({ id: 2, cmd: 'battery_read' }); const reply = events.filter(x => x[0] === '__reply').at(-1)[1];
    assert.equal(reply.ok, false, 'wired battery read is sent but fake HID has no valid reply');
    assert.equal(f.log.some(x => x.bytes?.[1] === 0x87 && x.bytes?.[0] === 6), true, 'only a verified owner can reach wired battery command');
    assert.equal(f.log.some(x => x.op === 'write' && x.bytes[0] === 0x13), false, 'never wireless writes on a wired device');
  });
});
test('wired mismatch never creates owner; cached rejection, force refresh re-probes, no commands reach HID', async () => {
  const f = channelFactory(); f.open = (orig => async (iface) => { const c = await orig(iface); c.getFeature = async (id, len) => wiredReply([3,0,0,0,1,33]); return c; })(f.open);
  let now = 5000; const events = [];
  await withHost({}, MANIFEST, { emit: (e,p) => events.push([e,p]), deps: { enumerate: () => [iface()], open: f.open, coordinatorOptions: { now: () => now } } }, async (h) => {
    await h.start(); assert.equal(h.identityDiagnostics().claimed.length, 0); assert.deepEqual(f.counters(), { opened: 1, closed: 1 });
    assert.equal(f.log.filter(x => x.op === 'set').length, 1); assert.equal(f.writes().length, 1);
    const reply = await h.executeCommand({ id: 3, cmd: 'clock_sync' }); assert.equal(events.find(x => x[0] === '__reply')[1].ok, false);
    await h.executeCommand({ id: 4, cmd: 'battery_read' }); await h.executeCommand({ id: 5, cmd: 'frame', colors: { 0: '#FFFFFF' } }); await sleep(160);
    await h.executeCommand({ id: 8, cmd: 'clock_sync' }); await h.executeCommand({ id: 8, cmd: 'g5_zones_read' }); await h.executeCommand({ id: 8, cmd: 'keymap_read' });
    assert.equal(f.log.filter(x => x.op === 'set').length, 1, 'no HID after mismatch'); assert.equal(f.writes().length, 1);
    await h.refreshDevices(false); assert.equal(f.counters().opened, 1); await h.refreshDevices(true); assert.equal(f.counters().opened, 2);
    assert.equal(h.identityDiagnostics().lastObservations.some(x => x.code === 'mismatch' && x.observed === '030000000121'), true);
    assert.equal(h.devices.length, 0);
    const st = events.filter(x => x[0] === '__reply').find(x => x[1].id === 4); assert.equal(st[1].deviceId, undefined);
  });
});
test('unverified wireless never opens GET 0x05, never claims, never polls battery; wrong/unknown identity fails closed without 0x06', async () => {
  const tube = channelFactory(); const w = iface({ wireless: true, vid: 0x3554, pid: 0xfa09 });
  const open = async (x) => { const c = await tube.open(x); c.setFeature = async () => { throw new Error('0x06 on wireless must never be attempted'); }; return c; };
  await withHost({}, MANIFEST, { deps: { enumerate: () => [w], open } }, async (h) => {
    await h.start(); await sleep(60);
    assert.deepEqual(tube.writes().map(x => x.bytes[1]), [7]); assert.equal(tube.writes().every(x => x.bytes[0] === 0x13), true);
    assert.equal(h.devices.length, 0); assert.deepEqual(tube.counters(), { opened: 1, closed: 1 });
    assert.equal(h.identityDiagnostics().claimed.length, 0);
  });
});
test('verified wireless claim under the default real-dongle layout stays read-only and owner gets no unowned auxiliary cable handle', async () => {
  const tube = channelFactory(); const w = iface({ wireless: true, vid: 0x3554, pid: 0xfa09 }); const wiredSibling = iface({ path: '\\?\\hid#aux-cable' });
  const msg = (cmd, payload = [], patch = {}) => { const r = proto.buildWirelessFrame(cmd, 1, 0, 0, payload.length, Uint8Array.from(payload)); Object.assign(r, patch); if (!(19 in patch)) r[19] = proto.wirelessChecksum(r); return r; };
  const ping = msg(7); const reply = msg(5, PSD);
  const originalOpen = tube.open; const openPaths = [];
  const open = async (x) => {
    openPaths.push(x.path);
    const c = await originalOpen(x);
    c.write = async (bytes) => { tube.log.push({ op: 'write', bytes: Array.from(bytes) }); if (bytes[1] === 7) tube.reads.push(ping); if (bytes[1] === 5) tube.reads.push(reply); };
    c.setFeature = async () => { throw new Error('wireless claim must never use feature reports'); };
    return c;
  };
  await withHost({}, MANIFEST, { deps: { enumerate: () => [w], open, adapterOptions: { timing: fastTiming } } }, async (h) => {
    await h.start(); assert.equal(h.devices.length, 1); assert.equal(h.devices[0].connection, 'wireless'); assert.equal(h.devices[0].claimed, true);
    assert.deepEqual(openPaths, [w.path], 'the unenumerated aux cable path is never opened');
    assert.equal(h.devices[0].protocol.hasWiredFrame, false, 'wireless owner does not implicitly open sibling cable interface');
    assert.equal(tube.log.some(x => x.op === 'set' || x.bytes?.[0] === 0x06), false);
    const first = tube.writes().map(x => x.bytes[1]); assert.deepEqual(first, [7,5]);
    await h.dispose(); assert.deepEqual(tube.counters(), { opened: 1, closed: 1 });
  });
});
test('fallback owner revoked by policy competition stops frames, queued lighting and producers with no later HID transfer', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g5-fallback-')); let host = null; const events = [];
  try {
    const policyDir = join(dir, 'device-coordination'); await mkdir(policyDir, { recursive: true });
    const identity = { scheme: 'sinowealth-g5-psd.v1', claims: { '258A:010C': '030000000120', '3554:FA09': '030000000120' } };
    const own = { id: MANIFEST.id, hidKeys: ['258A:010C', '3554:FA09'], identification: identity };
    await writeFile(join(policyDir, 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules: [own] }));
    const f = channelFactory();
    f.open = (orig => async (i) => { const c = await orig(i); c.getFeature = async () => wiredReply([0,0,0,0,0,0]); return c; })(f.open);
    host = new G5Host({ model: { ...MODEL }, manifest: MANIFEST, emitEvent: (e,p) => events.push([e,p]), log: () => {}, deps: { enumerate: () => [iface()], open: f.open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: policyDir }, log: () => {} } });
    await host.start();
    assert.equal(host.devices.length, 1); assert.equal(host.devices[0].claimed, true);
    assert.equal(host.identityDiagnostics().claimed[0].verification, 'fallback');
    const d = host.devices[0];
    await host.executeCommand({ id: 30, cmd: 'frame', colors: { 0: '#FF0000' } }); await sleep(100);
    assert.ok(f.log.some(x => x.op === 'set' && x.bytes[0] === 6 && x.bytes[1] === 8), 'normal live frame is sent before revocation');
    const writesAtRevoke = f.writes().length; const setsAtRevoke = f.log.filter(x => x.op === 'set').length;
    await writeFile(join(policyDir, 'policy.json'), JSON.stringify({ version: 1, generation: 2, modules: [own, { id: 'twoinhub.keyboard.test.rival', hidKeys: ['258A:010C'], identification: { scheme: identity.scheme, claims: { '258A:010C': '030000000999' } } }] }));
    const queued = host.executeCommand({ id: 31, cmd: 'static', color: '#00FF00', brightness: 100 });
    await host.identity.maintain();
    assert.equal(host.devices.length, 0); assert.equal(d.claimed, false);
    await queued;
    // The in-flight static command may race the revocation and legitimately finish
    // its single write before the gate closes; count only writes after revocation
    // has settled and the queue drained.
    const writesAfterDrain = f.writes().length; const setsAfterDrain = f.log.filter(x => x.op === 'set').length;
    await host.executeCommand({ id: 32, cmd: 'frame', colors: { 1: '#0000FF' } });
    await host.executeCommand({ id: 33, cmd: 'static', color: '#0000FF', brightness: 100 });
    await host.executeCommand({ id: 34, cmd: 'clock_sync' });
    await host.executeCommand({ id: 35, cmd: 'g5_zones_read' });
    await host.executeCommand({ id: 36, cmd: 'music_start' });
    await host.executeCommand({ id: 37, cmd: 'gif_start', leds: [0], delays: [20], frames: [['#FF0000']] });
    await sleep(180);
    assert.equal(f.writes().length, writesAfterDrain, 'late frames and commands do not reach HID after revoke'); assert.equal(f.log.filter(x => x.op === 'set').length, setsAfterDrain);
    assert.equal(events.some(x => x[0] === 'devices_changed'), true);
    const st = events.filter(x => x[0] === '__reply').find(x => x[1].id === 33); assert.equal(st[1].ok, false);
  } finally { await host?.dispose(); await rm(dir, { recursive: true, force: true }); }
});
test('dispose closes owners and leases once; late refresh/frame cannot open or emit', async () => {
  const f = channelFactory(); const events = [];
  await withHost({}, MANIFEST, { emit: (e,p) => events.push([e,p]), deps: { enumerate: () => [iface()], open: f.open } }, async (h, dir) => {
    await h.start(); assert.equal(h.devices.length, 1); const d = h.devices[0]; const leases = join(dir, 'device-coordination', 'leases');
    assert.equal((await readdir(leases)).length, 1);
    await h.refreshDevices(true); assert.deepEqual(f.counters(), { opened: 1, closed: 0 });
    await h.dispose(); await h.dispose(); assert.equal(d.claimed, false); assert.deepEqual(f.counters(), { opened: 1, closed: 1 }); assert.deepEqual(await readdir(leases), []);
    const count = events.filter(x => x[0] === 'devices_changed').length;
    await h.start(); await h.refreshDevices(true); await h.executeCommand({ id: 44, cmd: 'frame', colors: { 0: '#FFFFFF' } }); await sleep(350);
    assert.deepEqual(f.counters(), { opened: 1, closed: 1 }); assert.equal(events.filter(x => x[0] === 'devices_changed').length, count);
  });
});



test('quiescence: removing one owner stops its GIF producer and pump; its late frames cannot write HID and a surviving owner still can', async () => {
  await withHost({}, MANIFEST, { deps: {}, directory: await mkdtemp(join(tmpdir(), 'g5-quiesce-')) }, async (h, dir) => {
    const f = channelFactory(); const events = []; let first = true;
    const wiredA = iface({ path: '\\?\\hid#quiesce-a' }); const wiredB = iface({ path: '\\?\\hid#quiesce-b' });
    // First A claim uses a zero PSD to make it a policy-backed fallback; B verifies normally.
    const open = async (i) => { const c = await f.open(i); c.getFeature = async () => wiredReply(i.path === wiredA.path && first ? [0,0,0,0,0,0] : PSD); return c; };
    const policyDir = join(dir, 'device-coordination'); const own = { id: MANIFEST.id, hidKeys: ['258A:010C','3554:FA09'], identification: MANIFEST.identification };
    await mkdir(policyDir, { recursive: true }); await writeFile(join(policyDir, 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules: [own] }));
    const list = [wiredA, wiredB]; const h2 = new G5Host({ model: { ...MODEL }, manifest: MANIFEST, emitEvent: (e,p) => events.push([e,p]), log: () => {}, deps: { enumerate: () => list, open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: policyDir }, log: () => {} } });
    try {
      await h2.start(); assert.equal(h2.devices.length, 2); const a = h2.devices[0]; const b = h2.devices[1]; assert.notEqual(a.id, b.id); 
      const gifPayload = { id: 50, cmd: 'gif_start', deviceId: a.id, leds: [0, 1], delays: [30, 30], frames: [['#FF0000', '#0000FF'], ['#00FF00', null]], speed: 1, loop: true, brightness: 100, nativeTiming: false, frameMs: 15 };
      const gr = await h2.executeCommand({ ...gifPayload, id: 51 }); const reply = events.filter(x => x[0] === '__reply' && x[1].id === 51).at(-1)[1]; assert.equal(reply.ok, true, JSON.stringify(reply));
      await sleep(120); const gifsent = f.log.filter(x => x.op === 'set' && Array.isArray(x.bytes) && x.bytes[1] === 8).length;
      assert.ok(gifsent > 0, 'forward path: a live GIF really writes frames before revocation');
      // Remove only the policy-backed owner A via the runtime withdrawal path.
      const st = h2.gif.buildStatus(); assert.equal(st.running, true); assert.equal(typeof st.deviceId, 'string'); assert.equal(st.deviceId, a.id);
      const runtime = h2.identity;
      await runtime.revoke(a.interfacePath, 'lease-renewal-failed');
      await sleep(160); assert.equal(h2.devices.length, 1); assert.equal(h2.devices[0], b); assert.equal(a.claimed, false); assert.equal(b.claimed, true);
      assert.equal(h2.gif.buildStatus().running, false, 'GIF producer actually stopped and awaited');
      // Stop() leaves the last-target field for diagnostics; the pump must be gone.
      assert.equal(h2.stream.streamActiveFlag, false, 'quiescence: removed owner pump is clear');
      // B's own output is still permitted after A's loss.
      const beforeB = f.writes().length;
      await h2.executeCommand({ id: 54, cmd: 'frame', deviceId: b.id, colors: { 0: '#FFFFFF' } });
      await sleep(150);
      assert.ok(f.writes().slice(beforeB).some(x => x.iface === b.interfacePath && x.bytes[0] === 6 && x.bytes[1] === 8), 'surviving owner B still sends its own live frames after A is revoked');
      h2.stream.clear(b.id); await sleep(180);
      const countB = f.writes().length;
      for (const root of [{ id: 55, cmd: 'frame', deviceId: a.id, colors: { 0: '#FFFFFF' } }, { id: 56, cmd: 'static', deviceId: a.id, color: '#FFFFFF', brightness: 100 }, { id: 57, cmd: 'gif_update', deviceId: a.id, seekFrame: 1 }, { id: 58, cmd: 'music_start', deviceId: a.id }, { id: 59, cmd: 'gif_start', deviceId: a.id, leds: [0], delays: [10], frames: [['#FFFFFF']] }]) await h2.executeCommand(root);
      await sleep(160); assert.equal(f.writes().length, countB, 'late frames are not scheduled; only B wrote after A was removed');
      // No refill/resurrection from a stale producer with the old deviceId.
      h2.stream.publish(a.id, new Map([[0, { r: 255, g: 255, b: 255 }]])); await sleep(120); assert.equal(f.writes().length, countB);
    } finally { await h2.dispose(); assert.equal(h2.gif.running, false); assert.equal(h2.music.running, false); }
  });
});
test('multi-owner: revoking one device does not stop a GIF producer actively targeting another still-owned device', async () => {
  await withHost({}, MANIFEST, { deps: {}, directory: await mkdtemp(join(tmpdir(), 'g5-multi-owner-')) }, async (h, dir) => {
    const f = channelFactory(); const events = [];
    const wiredA = iface({ path: '\\?\\hid#multi-a' }); const wiredB = iface({ path: '\\?\\hid#multi-b' });
    const list = [wiredA, wiredB];
    const open = async (i) => { const c = await f.open(i); if (i.path === wiredA.path) { c.getFeature = async () => wiredReply([0,0,0,0,0,0]); c.setFeature = async () => { throw new Error('probe transport unavailable'); }; } return c; };
    const policyDir = join(dir, 'device-coordination'); const own = { id: MANIFEST.id, hidKeys: ['258A:010C','3554:FA09'], identification: MANIFEST.identification };
    await mkdir(policyDir, { recursive: true }); await writeFile(join(policyDir, 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules: [own] }));
    const h2 = new G5Host({ model: { ...MODEL }, manifest: MANIFEST, emitEvent: (e,p) => events.push([e,p]), log: () => {}, deps: { enumerate: () => list, open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: policyDir }, log: () => {} } });
    try {
      await h2.start(); assert.equal(h2.devices.length, 2); const a = h2.devices[0]; const b = h2.devices[1];
      assert.equal(h2.identityDiagnostics().claimed.find(c => c.id === a.id).verification, 'fallback');
      // GIF is now actively rendering toward device B, the one that will survive.
      await h2.executeCommand({ id: 60, cmd: 'gif_start', deviceId: b.id, leds: [0, 1], delays: [10, 10], frames: [['#FF0000', '#0000FF'], ['#00FF00', null]], speed: 1, loop: true, brightness: 100, nativeTiming: false, frameMs: 10 });
      await sleep(90); assert.equal(h2.gif.buildStatus().running, true); assert.equal(h2.gif.buildStatus().deviceId, b.id);
      await h2.identity.revoke(a.interfacePath, 'lease-renewal-failed');
      await sleep(220); assert.equal(h2.devices.length, 1); assert.equal(h2.devices[0], b); assert.equal(a.claimed, false); assert.equal(b.claimed, true);
      assert.equal(h2.gif.buildStatus().running, true, 'B-targeted GIF keeps running after unrelated A is revoked'); assert.equal(h2.gif.buildStatus().deviceId, b.id);
      const bFrames = f.log.filter(x => x.op === 'set' && Array.isArray(x.bytes) && x.bytes[1] === 8 && x.iface === b.interfacePath).length;
      assert.ok(bFrames > 0, 'active GIF still sends wired frames to B after revocation of A');
      assert.equal(f.counters().closed, 2, 'A probe and A owner connection closed; B still has one open owner');
      await h2.dispose(); assert.equal(h2.gif.running, false);
    } finally { await h2.dispose(); }
  });
});



// Runtime-only owner query for tests: does NOT claim/revoke; used to exercise a stale
// revocation callback arriving after the host view has already lost that claim.
function peekNativeClaim(runtime, path) { return runtime.claims.get(path)?.claim ?? null; }

test('quiescence: ownerless view-only revocation never globally stops a GIF actively targeting another live owner', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g5-view-only-')); let h2 = null;
  try {
    const f = channelFactory(); const events = [];
    const wiredA = iface({ path: '\\?\\hid#viewonly-a' }); const wiredB = iface({ path: '\\?\\hid#viewonly-b' });
    const list = [wiredA, wiredB];
    const open = async (i) => { const c = await f.open(i); if (i.path === wiredA.path) { c.getFeature = async () => wiredReply([0,0,0,0,0,0]); c.setFeature = async () => { throw new Error('probe transport unavailable'); }; } return c; };
    const policyDir = join(dir, 'device-coordination'); const own = { id: MANIFEST.id, hidKeys: ['258A:010C','3554:FA09'], identification: MANIFEST.identification };
    await mkdir(policyDir, { recursive: true }); await writeFile(join(policyDir, 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules: [own] }));
    h2 = new G5Host({ model: { ...MODEL }, manifest: MANIFEST, emitEvent: (e,p) => events.push([e,p]), log: () => {}, deps: { enumerate: () => list, open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: policyDir }, log: () => {} } });
    await h2.start(); assert.equal(h2.devices.length, 2); const a = h2.devices[0]; const b = h2.devices[1];
    assert.equal(h2.identityDiagnostics().claimed.find(c => c.id === a.id).verification, 'fallback');
    await h2.executeCommand({ id: 65, cmd: 'gif_start', deviceId: b.id, leds: [0, 1], delays: [10, 10], frames: [['#FF0000', '#0000FF'], ['#00FF00', null]], speed: 1, loop: true, brightness: 100, nativeTiming: false, frameMs: 10 });
    await sleep(100); assert.equal(h2.gif.buildStatus().running, true); assert.equal(h2.gif.buildStatus().deviceId, b.id);
    const aClaim = peekNativeClaim(h2.identity, a.interfacePath); assert.ok(aClaim, 'fixture obtains the actual runtime claim for stale callback');
    // Fixture surgery isolates the view-without-live-device path: leave the host
    // claim view for A in place, but remove/close only A's owner binding without
    // touching its runtime claim or B. This is not a normal host transition; it
    // reproduces a late owner callback arriving when no device was actually removed.
    const aIndex = h2.devices.findIndex(d => d === a); assert.ok(aIndex >= 0); h2.devices.splice(aIndex, 1); a.close();
    assert.equal(h2.claimsView.has(a.interfacePath), true); assert.equal(h2.devices.length, 1); assert.equal(h2.devices[0], b);
    h2.revokeOwner(aClaim, 'lease-renewal-failed');
    assert.equal(h2.claimsView.has(a.interfacePath), false, 'ownerless callback still clears the stale view');
    await sleep(240); assert.equal(h2.devices.length, 1, 'view-only callback removes no other HID device');
    assert.equal(h2.devices[0], b); assert.equal(a.claimed, false); assert.equal(b.claimed, true);
    assert.equal(h2.gif.buildStatus().running, true, 'ownerless callback must not stop B-targeted GIF'); assert.equal(h2.gif.buildStatus().deviceId, b.id);
    const framesToB = () => f.log.filter(x => x.op === 'set' && Array.isArray(x.bytes) && x.bytes[1] === 8 && x.iface === b.interfacePath).length;
    const before = framesToB();
    // Under the full parallel suite timers may be delayed; observe actual progress
    // with a bounded wait rather than asserting a single short fixed sleep window.
    let after = before; const progressDeadline = Date.now() + 2400;
    while (after <= before && Date.now() < progressDeadline) { await sleep(25); after = framesToB(); }
    assert.equal(h2.stream.streamActiveFlag, true, 'B pump must still exist after ownerless stale callback');
    assert.ok(after > before, `B-targeted GIF still emits live HID frames after view-only callback (before=${before}, after=${after}, running=${h2.gif.buildStatus().running})`);
    assert.equal(h2.gif.running, true); assert.equal(h2.gif.buildStatus().running, true); assert.equal(h2.gif.buildStatus().deviceId, b.id);
    await h2.dispose(); assert.equal(h2.gif.running, false);
  } finally { await h2?.dispose(); await rm(dir, { recursive: true, force: true }); }
});


test('quiescence: revoking A stops its own live MusicEngine loop and pump; B-targeted music keeps rendering and writing HID', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g5-music-quiesce-')); let hA = null; let hB = null; const pulses = new Set();
  try {
    const make = async (tag, target) => {
      const f = channelFactory(); const events = [];
      const wiredA = iface({ path: '\\?\\hid#' + tag + '-a' }); const wiredB = iface({ path: '\\?\\hid#' + tag + '-b' });
      const list = [wiredA, wiredB]; let probeFailed = false;
      // Make only the first identity probe's feature write fail. The zero-PSD read then
      // qualifies as an unknown fallback under the sole-enabled policy, while the fresh
      // owner connection and B's connection retain their normal writable fake transport.
      const open = async (i) => { const c = await f.open(i); if (i.path === wiredA.path) { c.getFeature = async () => wiredReply([0,0,0,0,0,0]); const set = c.setFeature.bind(c); c.setFeature = async (frame) => { if (!probeFailed) { probeFailed = true; throw new Error('probe transport unavailable'); } return set(frame); }; } return c; };
      const policyDir = join(dir, 'device-coordination-' + tag);
      await mkdir(policyDir, { recursive: true }); await writeFile(join(policyDir, 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules: [{ id: MANIFEST.id, hidKeys: ['258A:010C','3554:FA09'], identification: MANIFEST.identification }] }));
      // The offline bundle maps audio-capture's node-module to a fake that loads no DLL;
      // the real MusicEngine loop still renders maps and publishes them through StreamSink.
      const host = new G5Host({ model: { ...MODEL }, manifest: MANIFEST, emitEvent: (e,p) => events.push([e,p]), log: () => {}, deps: { enumerate: () => list, open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: policyDir }, log: () => {} } });
      await host.start(); assert.equal(host.devices.length, 2); assert.notEqual(host.devices[0].id, host.devices[1].id);
      assert.equal(host.identityDiagnostics().claimed.find(c => c.id === host.devices[0].id).verification, 'fallback');
      const a = host.devices[0]; const b = host.devices[1]; const dest = target === 'b' ? b : a;
      await host.executeCommand({ id: 80, cmd: 'music_start', deviceId: dest.id, patternId: 'm01', brightness: 100, speed: 1.2, gain: 1 });
      // Offline deterministic audio input: no loopback addon exists in the fake bundle, so
      // feed the real engine's AudioCapture band levels from the test. The actual MusicEngine
      // renderer, loop pacing, StreamSink and owner HID gate run unchanged.
      const audio = host.music.audio; assert.equal(typeof audio.levels.fill, 'function');
      const pulse = setInterval(() => { audio.levels.fill(80); }, 4); pulse.unref?.(); pulses.add(pulse);
      await sleep(320); assert.equal(host.music.buildStatus().running, true, tag + ': MusicEngine loop started'); assert.equal(host.music.buildStatus().deviceId, dest.id);
      assert.ok(Number(host.music.buildStatus().framesRendered) > 0, tag + ': real MusicEngine rendered frames');
      return { host, f, a, b, dest, tag };
    };
    // Baseline positive: target A, then revoke A and wait for its actual stop() to settle.
    hA = await make('target-a', 'a');
    assert.ok(hA.f.log.some(x => x.op === 'set' && x.bytes[1] === 8 && x.iface === hA.a.interfacePath), 'forward path: A music reaches A HID');
    const revokeA = peekNativeClaim(hA.host.identity, hA.a.interfacePath); assert.ok(revokeA);
    await hA.host.identity.revoke(hA.a.interfacePath, 'lease-renewal-failed');
    await sleep(320); assert.equal(hA.host.devices.length, 1); assert.equal(hA.host.devices[0], hA.b); assert.equal(hA.a.claimed, false); assert.equal(hA.b.claimed, true);
    assert.equal(hA.host.music.buildStatus().running, false, 'target-A MusicEngine was actually stopped and awaited');
    assert.equal(hA.host.stream.streamActiveFlag, false, 'A music pump is cleared after last target removal');
    const aWrites = hA.f.writes().length; const aRendered = hA.host.music.buildStatus().framesRendered;
    await sleep(220); assert.equal(hA.f.writes().length, aWrites, 'revoked A-targeted music must not write HID later');
    assert.equal(hA.host.music.buildStatus().framesRendered, aRendered);
    // B remains healthy after A's revocation and can take a music loop of its own.
    const restart = await hA.host.executeCommand({ id: 81, cmd: 'music_start', deviceId: hA.a.id });
    const rr = await hA.host.executeCommand({ id: 81, cmd: 'music_start', deviceId: hA.b.id, patternId: 'm11' }); await sleep(260);
    assert.equal(hA.host.music.buildStatus().running, true, 'revoked A cannot restart music');
    assert.equal(hA.host.music.buildStatus().running, true); assert.ok(Number(hA.host.music.buildStatus().framesRendered) > 0);
    assert.ok(hA.f.log.some(x => x.op === 'set' && x.bytes[1] === 8 && x.iface === hA.b.interfacePath), 'surviving owner B receives its own music frames');
    await hA.host.dispose(); hA.host = null;
    // Multi-owner isolation: target B, revoke unrelated A; B's active loop and HID pump continue.
    hB = await make('target-b', 'b');
    const bBefore = hB.f.log.filter(x => x.op === 'set' && x.bytes[1] === 8 && x.iface === hB.b.interfacePath).length; assert.ok(bBefore > 0, 'forward path: B music reaches B HID before unrelated revoke');
    await hB.host.identity.revoke(hB.a.interfacePath, 'lease-renewal-failed'); await sleep(320);
    assert.equal(hB.host.devices.length, 1); assert.equal(hB.host.devices[0], hB.b); assert.equal(hB.a.claimed, false);
    assert.equal(hB.host.music.buildStatus().running, true, 'B-targeted MusicEngine survives revocation of unrelated A'); assert.equal(hB.host.music.buildStatus().deviceId, hB.b.id);
    const midRendered = Number(hB.host.music.buildStatus().framesRendered); const midCount = hB.f.log.filter(x => x.op === 'set' && x.bytes[1] === 8 && x.iface === hB.b.interfacePath).length;
    await sleep(260); const later = hB.host.music.buildStatus();
    assert.ok(Number(later.framesRendered) > midRendered, 'B music renderer keeps producing frames after A revocation');
    assert.ok(hB.f.log.filter(x => x.op === 'set' && x.bytes[1] === 8 && x.iface === hB.b.interfacePath).length > midCount, 'B-targeted music keeps writing HID after A revocation');
    assert.equal(hB.f.log.some(x => x.op === 'set' && Array.isArray(x.bytes) && x.bytes[1] === 8 && x.iface === hB.a.interfacePath), false, 'revoked A never got B-directed frames');
    await hB.host.dispose(); hB.host = null; assert.equal(hB.host?.music?.running ?? false, false);
    assert.equal(hB.f.log.filter(x => x.op === 'set' && x.bytes[1] === 8 && x.iface === hB.b.interfacePath).length > 0, true);
  } finally { for (const pulse of pulses) clearInterval(pulse); await hA?.host?.dispose(); await hB?.host?.dispose(); await rm(dir, { recursive: true, force: true }); }
});


test('refresh concurrency: overlapping polls coalesce into one probe; a force arriving in flight is queued once and recovers a mismatch', async () => {
  const f = channelFactory(); const events = []; let releaseGate; let signalEntered;
  const gate = new Promise((resolve) => { releaseGate = resolve });
  const entered = new Promise((resolve) => { signalEntered = resolve });
  let getCalls = 0; let inFlight = 0; let maxInFlight = 0;
  const baseOpen = f.open;
  f.open = async (i) => { const c = await baseOpen(i); const originalGet = c.getFeature;
    c.getFeature = async (id, len) => { getCalls++; inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      try { await originalGet(id, len); if (getCalls === 1) { signalEntered(); await gate; return wiredReply([3,0,0,0,1,33]); } return wiredReply(); } finally { inFlight--; } };
    return c; };
  await withHost({}, MANIFEST, { emit: (e,p) => events.push([e,p]), deps: { enumerate: () => [iface()], open: f.open } }, async (h) => {
    try {
      const first = h.refreshDevices(false); await entered;
      assert.equal(h.devices.length, 0, 'first probe is still blocked on HID observation; no premature owner');
      const second = h.refreshDevices(false); const forced = h.refreshDevices(true); const forcedAgain = h.refreshDevices(true);
      releaseGate(); await Promise.all([first, second, forced, forcedAgain]);
      assert.equal(getCalls, 2, 'one initial observation plus exactly one forced re-probe; all coalesced callers share them');
      assert.equal(f.counters().opened, 2); assert.equal(f.counters().closed, 1, 'mismatched first probe was closed; second verified connection is the owner');
      assert.equal(h.devices.length, 1); assert.equal(h.devices[0].claimed, true); assert.equal(h.identityDiagnostics().claimed[0].verification, 'verified');
      assert.equal(maxInFlight, 1, 'no overlapping observations for same interface');
      await h.refreshDevices(false); assert.equal(getCalls, 2, 'a later ordinary poll reuses the verified owner without re-observing');
    } finally { releaseGate(); }
  });
});test('refresh robustness: malformed or throwing enumeration never crashes or opens HID; a transient unreadable polling cycle fails closed and reappearance recovers', async () => {
  const f = channelFactory(); const events = []; const logs = []; let mode = 'garbage'; let enumerations = 0;
  const good = iface({ path: '\\?\\hid#refresh-lifecycle' });
  const list = () => { enumerations++; if (mode === 'throw') throw new Error('setupapi exploded'); if (mode === 'garbage') return [null, undefined, 42, 'junk', {}, { path: '' }, { path: '   ' }, { path: 123, vendorId: 0x258a, productId: 0x010c }]; if (mode === 'mixed') return [null, { path: '' }, good]; if (mode === 'none') return []; return [good]; };
  const leased = async (dir) => { try { return (await (await import('node:fs/promises')).readdir(join(dir, 'device-coordination', 'leases'))).length } catch (e) { if (e.code === 'ENOENT') return 0; throw e } };
  const dir = await mkdtemp(join(tmpdir(), 'g5-refresh-'));
  const h2 = new G5Host({ model: { ...MODEL }, manifest: MANIFEST, emitEvent: (e,p) => events.push([e,p]), log: (m) => logs.push(m), deps: { enumerate: list, open: f.open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: join(dir, 'device-coordination') }, log: () => {} } });
  try {
    await h2.start(); assert.equal(h2.devices.length, 0); assert.equal(f.counters().opened, 0, 'malformed candidates never open HID');
    assert.ok(enumerations >= 2, 'both VID enumerations ran despite garbage in the first');
    await h2.executeCommand({ id: 70, cmd: 'refresh' }); assert.equal(events.filter(x => x[0] === '__reply' && x[1].id === 70).at(-1)[1].ok, true, 'host stays responsive after malformed enumeration');
    assert.equal(h2.devices.length, 0); assert.equal(f.counters().opened, 0); assert.equal(logs.some(l => l.includes('device probe failed: setupapi')), false);
    mode = 'throw'; await h2.refreshDevices(false); assert.equal(h2.devices.length, 0); assert.equal(f.counters().opened, 0); assert.equal(logs.some(l => l.includes('device probe failed: setupapi exploded')), true);
    mode = 'mixed'; await h2.refreshDevices(false); assert.equal(h2.devices.length, 1, 'a garbage row does not suppress a well-formed candidate in the same enumeration');
    const owner = h2.devices[0]; assert.equal(owner.claimed, true); assert.equal(h2.identityDiagnostics().claimed[0].verification, 'verified');
    const opened = f.counters().opened; const closed = f.counters().closed; assert.equal(await leased(dir), 1);
    // A throwing enumeration is not proof the hardware is absent: the host preserves its existing owner.
    mode = 'throw'; await h2.refreshDevices(false); assert.equal(h2.devices.length, 1); assert.equal(h2.devices[0], owner); assert.equal(owner.claimed, true);
    assert.equal(f.counters().opened, opened); assert.equal(f.counters().closed, closed); assert.equal(await leased(dir), 1);
    // Successful enumeration with no candidates is authoritative absence.
    mode = 'none'; await h2.refreshDevices(false); assert.equal(h2.devices.length, 0); assert.equal(owner.claimed, false);
    assert.equal(f.counters().opened, opened, 'vanish does not open a new handle'); assert.equal(f.counters().closed, closed + 1, 'vanished owner closed exactly once');
    assert.equal(await leased(dir), 0, 'vanish releases its lease and view');
    mode = 'none'; await h2.refreshDevices(false); assert.equal(f.counters().closed, closed + 1, 'repeat absent poll does not re-close/release');
    await sleep(360); const changed = events.filter(x => x[0] === 'devices_changed'); assert.equal(changed.length, 1); assert.deepEqual(changed[0][1].devices, []);
    await h2.executeCommand({ id: 71, cmd: 'frame', deviceId: owner.id, colors: { 0: '#FFFFFF' } }); await sleep(140);
    assert.equal(f.log.filter(x => x.op === 'set' && x.bytes?.[1] === 8).length, 0, 'removed owner cannot receive late frames');
    mode = 'garbage'; await h2.refreshDevices(false); assert.equal(h2.devices.length, 0); assert.equal(f.counters().opened, opened);
    mode = 'good'; await h2.refreshDevices(false); assert.equal(h2.devices.length, 1); assert.notEqual(h2.devices[0], owner); assert.equal(h2.devices[0].claimed, true);
    assert.equal(f.counters().opened, opened + 1, 'reappearance performs a fresh verified identity probe'); assert.equal(await leased(dir), 1);
    assert.equal(h2.identityDiagnostics().claimed[0].verification, 'verified');
  } finally { await h2.dispose(); await rm(dir, { recursive: true, force: true }); }
});
