// Complete test-only backend for a kind:'mouse' module. It reuses the generic
// kind-neutral runtime; nothing here imports a keyboard or SinoWealth/G5 module.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createFakeMouse } = require('./fake-hid.cjs');
const manifest = JSON.parse(readFileSync(join(__dirname, 'module.json'), 'utf8'));
const scheme = 'synthetic-mouse-fixture.v1';
const hidKey = '1234:5678';
const path = () => process.env.SYNTHETIC_MOUSE_PATH || '\\?\\synthetic-mouse#fixture-1';
async function activate(context) {
  if (manifest.kind !== 'mouse' || context.moduleId !== manifest.id) throw new Error('synthetic mouse fixture activated with wrong manifest/module');
  // The test runner supplies the freshly bundled generic runtime. Production modules
  // would import their bundled runtime; this fixture deliberately has no native path.
  const runtimePath = process.env.SYNTHETIC_IDENTITY_RUNTIME;
  if (!runtimePath) throw new Error('SYNTHETIC_IDENTITY_RUNTIME is required for the offline fixture');
  const { DeviceIdentityCoordinator } = require(runtimePath);
  const fake = createFakeMouse();
  let owner = null;
  const adapter = {
    scheme,
    validateClaim(token) { return /^[a-z0-9][a-z0-9._-]{7,31}$/.test(token) ? null : 'invalid synthetic mouse token'; },
    async observe(connection) {
      fake.state.observes++;
      const report = await connection.getFeature(0x71, 32);
      const observed = Buffer.from(report.subarray(2)).toString('utf8').replace(/\0+$/, '');
      // Offline fault injection for unknown/no-reply paths; the fake still records
      // the GET above so tests can prove the read happened before refusal.
      if (process.env.SYNTHETIC_MOUSE_UNKNOWN === '1') return { observed: null, reason: 'no-reply', rawHex: Buffer.from(report).toString('hex') };
      return { status: 'identity', observed, rawHex: Buffer.from(report).toString('hex') };
    },
  };
  const coordinator = new DeviceIdentityCoordinator({
    moduleId: manifest.id,
    identification: manifest.identification,
    ownHidKeys: [hidKey],
    adapter,
    directory: process.env.TWOINHUB_DEVICE_COORDINATION_DIR || join(context.userDataDir, 'device-coordination'),
    open: () => fake.open(),
    log: () => {},
    onRevoked: () => { owner = null; },
  });
  const summary = (result) => ({ result: result.status === 'claimed'
    ? { status: result.status, verification: result.claim.verification, expected: result.claim.expected, observed: result.claim.observed }
    : { status: result.status, code: result.code, reason: result.reason }, counts: { ...fake.state } });
  return {
    commands: {
      async claim(args = {}) {
        const candidate = { iface: { path: path() }, hidKey, channel: 'synthetic-mouse', fingerprint: 'fixture-mouse-1' };
        const result = await coordinator.evaluate(candidate, { force: Boolean(args.force) });
        if (result.status === 'claimed') owner = result;
        return summary(result);
      },
      async pulse() {
        if (!owner) return { ok: false, error: 'no synthetic mouse owner', counts: { ...fake.state } };
        try { await owner.connection.write(Buffer.from([0x42, 0x01, 0x02])); return { ok: true, counts: { ...fake.state } }; }
        catch (error) { return { ok: false, error: error.message, counts: { ...fake.state } }; }
      },
      async release() {
        if (owner) { try { owner.connection.close(); } catch {} owner = null; }
        await coordinator.release(path(), { close: false });
        return { ok: true, counts: { ...fake.state } };
      },
      async diagnostics() { return { configuration: coordinator.describeConfiguration(), counts: { ...fake.state }, recent: coordinator.diagnosticsSnapshot().slice(-2) }; },
    },
    device: { list: async () => [], refresh: async () => [] },
    async dispose() { owner = null; await coordinator.dispose(); },
  };
}
module.exports = { activate };
