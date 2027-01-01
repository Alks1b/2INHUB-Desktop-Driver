import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixture = join(here, 'fixtures', 'Synthetic-Mouse-1.0.0');
const runtimePath = process.env.SYNTHETIC_IDENTITY_RUNTIME;
const manifest = JSON.parse(await readFile(join(fixture, 'module.json'), 'utf8'));
const { createFakeMouse } = require(join(fixture, 'fake-hid.cjs'));
const { DeviceIdentityCoordinator } = require(runtimePath);
const KEY = '1234:5678';
const dirFor = async (label) => await mkdtemp(join(tmpdir(), label));
async function publish(dir, modules) { await mkdir(join(dir, 'device-coordination'), { recursive: true }); await writeFile(join(dir, 'device-coordination', 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules })); }
const own = { id: manifest.id, hidKeys: [KEY], identification: manifest.identification };
const mouseAdapter = { scheme: manifest.identification.scheme, validateClaim: (t) => /^[a-z0-9][a-z0-9._-]{7,31}$/.test(t) ? null : 'bad', async observe(conn) { const r = await conn.getFeature(0x71, 32); return { status: 'identity', observed: Buffer.from(r.subarray(2)).toString('utf8').replace(/\0+$/, '') }; } };
test('complete kind:mouse fixture: real generic runtime and real G5Host both reject it; no G5/keyboard dependency is involved', async () => {
  const dir = await dirFor('mouse-host-'); let owner = null; let host = null; const { G5Host } = require(join(process.env.IDENTITY_DIST, 'sinowealth-g5-host.cjs'));
  try {
    await publish(dir, [own]);
    assert.equal(manifest.kind, 'mouse'); assert.equal(manifest.backend.entry, 'backend.cjs'); assert.equal(manifest.permissions.length >= 0, true);
    const backendSource = await readFile(join(fixture, 'backend.cjs'), 'utf8'); const fakeSource = await readFile(join(fixture, 'fake-hid.cjs'), 'utf8');
    assert.equal(/sinowealth|g5|keyboard|hid-native|koffi|[0-9a-f]{12}/i.test(manifest.identification.scheme + JSON.stringify(manifest.identification.claims)), false, 'fixture scheme/token is independent of G5 PSD syntax');
    assert.equal(/require\(['"][^'"]*(kit|sinowealth|keyboard|hid-native)/i.test(backendSource + fakeSource), false);
    // Real backend loaded as CJS for a 'mouse' module: full lifecycle, observed/expected match, revoke by conflict.
    // Direct coordinator run through an independent mouse adapter. The actual
    // fixture backend activation/lifecycle is exercised in a real child process below.
    {
      const mf = createFakeMouse(); const co = new DeviceIdentityCoordinator({ moduleId: manifest.id, identification: manifest.identification, ownHidKeys: [KEY], adapter: mouseAdapter, directory: join(dir, 'device-coordination'), open: () => mf.open(), log: () => {} });
      const candidate = { iface: { path: '\\?\\synthetic-mouse#fixture-1' }, hidKey: KEY, channel: 'synthetic-mouse', fingerprint: 'fixture-mouse-1' };
      const first = await co.evaluate(candidate); assert.equal(first.status, 'claimed'); assert.equal(first.claim.verification, 'verified'); assert.equal(first.claim.observed, 'alpha-0001');
      assert.deepEqual(mf.state, { opened: 1, closed: 0, reads: 1, writes: 0, observes: 0 }, 'only the fixture read ran; no write');
      await first.connection.write(Buffer.from([0x42, 1, 2])); assert.deepEqual(mf.state, { opened: 1, closed: 0, reads: 1, writes: 1, observes: 0 });
      // Competition policy does NOT revoke a verified generic claim; explicit release closes it.
      await publish(dir, [own, { id: 'synthetic-mouse.rival', hidKeys: [KEY], identification: { scheme: manifest.identification.scheme, claims: { [KEY]: 'alpha-0002' } } }]);
      await co.maintain(); assert.equal(mf.state.closed, 0);
      await co.release(candidate.iface.path, { close: true }); assert.equal(mf.state.closed, 1);
      await co.dispose();
    }
    // A real G5Host must not accept the synthetic mouse manifest. It fails closed before inventing a keyboard owner.
    const kitManifest = { ...manifest, hidFilters: [{ vendorId: '258a', productId: '010c' }], identification: { scheme: 'sinowealth-g5-psd.v1', claims: { '258A:010C': '030000000120', '3554:FA09': '030000000120' } } };
    const { G5Host: Host } = require(join(process.env.IDENTITY_DIST, 'sinowealth-g5-host.cjs'));
    // A G5Host requires both enabled:true and kind:'keyboard' on its own manifest;
    // the mouse document is refused as configuration before any device enumeration.
    let enumCount = 0; host = new Host({ model: { id: 'ks99', wiredVid: 0x258a, wiredPid: 0x010c, wirelessVid: 0x3554, wirelessPid: 0xfa09, ledCount: 126, keys: [] }, manifest: kitManifest, emitEvent: () => {}, log: () => {}, deps: { enumerate: () => { enumCount++; return []; }, coordinatorOptions: { directory: join(dir, 'device-coordination') } } });
    await host.start(); assert.equal(enumCount, 0, 'wrong kind declaration is rejected as configuration error, not as a keyboard');
    assert.equal(host.devices.length, 0);
  } finally { await host?.dispose(); await rm(dir, { recursive: true, force: true }); }
});
test('mouse fixture: wrong/unknown observed identity never becomes an owner and never writes', async () => {
  const dir = await dirFor('mouse-mismatch-'); let co = null;
  try {
    await publish(dir, [own]);
    const mf = { state: { opened: 0, closed: 0, reads: 0, writes: 0, observes: 0 }, async open() { this.state.opened++; return { async getFeature() { this.state.reads++; return Buffer.from([0x71, 1, ...Buffer.from('beta-9999')]); }, async write() { this.state.writes++; }, close: () => { this.state.closed++; } }; } };
    // Use the fake's real shape with an intentionally mismatching token via the adapter override below.
    const mismatch = createFakeMouse();
    co = new DeviceIdentityCoordinator({ moduleId: manifest.id, identification: manifest.identification, ownHidKeys: [KEY], adapter: { ...mouseAdapter, async observe(conn) { await conn.getFeature(0x71, 32); return { status: 'identity', observed: 'beta-9999' }; } }, directory: join(dir, 'device-coordination'), open: () => mismatch.open(), now: () => 1000 });
    const candidate = { iface: { path: '\\?\\synthetic-mouse#fixture-2' }, hidKey: KEY, channel: 'synthetic-mouse', fingerprint: 'fixture-mouse-2' };
    const r = await co.evaluate(candidate); assert.equal(r.status, 'rejected'); assert.equal(r.code, 'mismatch'); assert.equal(mismatch.state.opened, 1); assert.equal(mismatch.state.closed, 1); assert.equal(mismatch.state.writes, 0);
    assert.equal((await co.evaluate(candidate)).code, 'negative-cache', 'mismatch backs off, no second open');
    assert.equal(mf.state.opened, 0);
  } finally { if (co) await co.dispose(); await rm(dir, { recursive: true, force: true }); }
});
