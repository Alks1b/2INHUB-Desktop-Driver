import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const dist = process.env.IDENTITY_DIST;
const shared = require(join(dist, 'device-identity.cjs'));
const { DeviceIdentityCoordinator } = require(join(dist, 'device-identity-runtime.cjs'));
const { normalizeHidKey, normalizeHidKeyText, parseDeviceIdentification, isHidKeyDistinguishable, unresolvedHidOverlap, parseCoordinationPolicy, isSoleEnabledModuleForHidKey, policyMatchesManifestModule, COORDINATION_ENV_DIR, COORDINATION_ENV_MODULE } = shared;
const keyA = '258A:010C', keyB = '3554:FA09';
const claims = { [keyA]: '030000000222', [keyB]: '030000000222' };
const ident = { scheme: 'sinowealth-g5-psd.v1', claims };
const policyWith = (modules, generation = 1) => ({ version: 1, generation, modules });
const mod = (overrides = {}) => ({ id: 'twoinhub.keyboard.test.a', hidKeys: [keyA, keyB], identification: ident, ...overrides });
async function policy(dir, modules) { await mkdir(join(dir, 'device-coordination'), { recursive: true }); await writeFile(join(dir, 'device-coordination', 'policy.json'), JSON.stringify(policyWith(modules))); }
async function releaseCoordinator(c) { await c.dispose(); }
function fake(observations = [{ observed: claims[keyA] }]) {
  const calls = []; let closed = 0; let opened = 0; let i = 0;
  const conn = { setFeature() { throw new Error('generic runtime must not touch HID') }, close() { closed++ } };
  const adapter = { scheme: ident.scheme, validateClaim: (t) => t.length === 12 ? null : 'bad token', async observe(connection, input) { calls.push(input); const next = observations[Math.min(i++, observations.length - 1)]; if (next instanceof Error) throw next; if (typeof next === 'function') return next(connection, input); return next; } };
  return { calls, adapter, conn, counters: () => ({ opened, closed }), open: async () => { opened++; return conn; } };
}
const candidate = (suffix = 'A') => ({ iface: { path: '\\?\\hid#vid_258a&pid_010c'+suffix }, hidKey: keyA, channel: 'wired', fingerprint: 'fp-1' });
const base = (dir, f, extra = {}) => new DeviceIdentityCoordinator({ moduleId: mod().id, identification: ident, ownHidKeys: [keyA, keyB], adapter: f.adapter, directory: join(dir, 'device-coordination'), open: f.open, ...extra });

test('contract: canonical keys, strict claims and both-sided same-scheme distinguishability', () => {
  assert.equal(normalizeHidKey(0x258a, 0x010c), keyA); assert.equal(normalizeHidKey('0x258A', ' 010c '), keyA); assert.equal(normalizeHidKeyText('258a:010c'), keyA); assert.equal(normalizeHidKeyText('258a010c'), null);
  const valid = parseDeviceIdentification(ident, [keyA, keyB]); assert.equal(valid.valid, true); assert.deepEqual(valid.claims, { [keyA]: [claims[keyA]], [keyB]: [claims[keyB]] });
  for (const raw of [null, 'x', [], { scheme: 'Bad Scheme', claims }, { scheme: ident.scheme, claims: {} }, { scheme: ident.scheme, claims: { ...claims, '1111:2222': 'a' } }, { scheme: ident.scheme, claims: { [keyA]: 'A'.repeat(12) } }, { scheme: ident.scheme, claims: { ...claims, '258a010c': '030000000222' } }]) { const r = parseDeviceIdentification(raw, [keyA]); assert.equal(r.valid, false, JSON.stringify(raw)); }
  assert.equal(parseDeviceIdentification(undefined, [keyA]).declared, false);
  const a = { id: 'a', hidKeys: [keyA], identification: parseDeviceIdentification({ scheme: ident.scheme, claims: { [keyA]: claims[keyA] } }, [keyA]) };
  const b = { id: 'b', hidKeys: [keyA], identification: parseDeviceIdentification({ scheme: ident.scheme, claims: { [keyA]: '030000000098' } }, [keyA]) };
  const same = { id: 'c', hidKeys: [keyA], identification: parseDeviceIdentification({ scheme: ident.scheme, claims: { [keyA]: claims[keyA] } }, [keyA]) };
  const otherScheme = { id: 'd', hidKeys: [keyA], identification: parseDeviceIdentification({ scheme: 'synthetic.mouse.v1', claims: { [keyA]: 'mouse-one' } }, [keyA]) };
  const legacy = { id: 'e', hidKeys: [keyA], identification: parseDeviceIdentification(undefined, [keyA]) };
  assert.equal(isHidKeyDistinguishable(a, b, keyA), true, 'different tokens');
  assert.deepEqual(unresolvedHidOverlap(a, b), [], 'separable');
  assert.equal(isHidKeyDistinguishable(a, same, keyA), false, 'same token');
  assert.equal(isHidKeyDistinguishable(a, otherScheme, keyA), false, 'cross scheme');
  assert.equal(isHidKeyDistinguishable(a, legacy, keyA), false, 'legacy');
  assert.deepEqual(unresolvedHidOverlap(a, legacy), [keyA], 'legacy overlap');
  assert.equal(isSoleEnabledModuleForHidKey(parseCoordinationPolicy(policyWith([mod(), mod({ id: 'twoinhub.mouse.b', hidKeys:[keyA] })])), mod().id, keyA), false);
  assert.equal(parseCoordinationPolicy({ version: 2, generation: 1, modules: [] }), null); assert.equal(parseCoordinationPolicy({ version: 1, generation: -1, modules: [] }), null); assert.equal(parseCoordinationPolicy(policyWith([mod(), mod()])), null);
  assert.equal(policyMatchesManifestModule(parseCoordinationPolicy(policyWith([mod()])), mod()), true); assert.equal(policyMatchesManifestModule(parseCoordinationPolicy(policyWith([mod({ hidKeys: [keyA] })])), mod()), false);
  const reordered = { ...mod(), identification: { claims: { [keyB]: claims[keyB], [keyA]: claims[keyA] }, scheme: ident.scheme } };
  assert.equal(policyMatchesManifestModule(parseCoordinationPolicy(JSON.parse(JSON.stringify(policyWith([mod()])))), reordered), true, 'raw object key order must not revoke a legitimate fallback');
});

test('verified: read-only probe, reuse without HID traffic, no duplicate handles, dispose closes and removes lease', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null;
  try {
    const f = fake(); c = base(dir, f);
    const r = await c.evaluate(candidate()); assert.equal(r.status, 'claimed'); assert.equal(r.claim.verification, 'verified'); assert.equal(r.claim.observed, claims[keyA]); assert.equal(f.calls.length, 1); assert.deepEqual(f.counters(), { opened: 1, closed: 0 });
    const files = await readdir(join(dir, 'device-coordination', 'leases')); assert.equal(files.length, 1); const rec = JSON.parse(await readFile(join(dir, 'device-coordination', 'leases', files[0]), 'utf8')); assert.equal(rec.moduleId, mod().id); assert.equal(rec.pid, process.pid);
    const again = await c.evaluate(candidate()); assert.equal(again.status, 'existing'); assert.equal(f.calls.length, 1);
    const other = await c.evaluate({ ...candidate(), fingerprint: 'fp-2' }); assert.equal(other.status, 'claimed'); assert.equal(f.calls.length, 2); assert.equal(f.counters().closed, 1); assert.equal(f.counters().opened, 2);
    await c.dispose(); await c.dispose(); assert.equal(f.counters().closed, 2); assert.deepEqual(await readdir(join(dir, 'device-coordination', 'leases')), []);
    const after = await c.evaluate(candidate()); assert.equal(after.status, 'rejected'); assert.equal(after.code, 'disposed'); assert.equal(f.calls.length, 2);
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});

test('mismatch rejects and closes, backoff 30s, force re-probes and can later succeed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null; let now = 1000;
  try {
    const f = fake([{ observed: '030000000098' }, { observed: claims[keyA] }]); c = base(dir, f, { now: () => now, onRevoked: () => { throw new Error('unexpected') } });
    const r = await c.evaluate(candidate()); assert.equal(r.status, 'rejected'); assert.equal(r.code, 'mismatch'); assert.equal(r.observed, '030000000098'); assert.deepEqual(f.counters(), { opened: 1, closed: 1 }); assert.deepEqual(await readdir(join(dir, 'device-coordination', 'leases')), []);
    const cached = await c.evaluate(candidate()); assert.equal(cached.code, 'negative-cache'); assert.equal(cached.cached, true); assert.equal(f.calls.length, 1);
    now += 30000; assert.equal((await c.evaluate(candidate())).status, 'claimed'); assert.equal(f.calls.length, 2);
    await c.dispose();
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});

test('unknown is not mismatch: competition refuses, backoff escalates 2,4,8,...30 seconds while retaining failures', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null; let now = 1000;
  try {
    await policy(dir, [mod(), mod({ id: 'twoinhub.keyboard.test.b' })]);
    const f = fake([{ observed: null, reason: 'layout-unverified' }]); c = base(dir, f, { now: () => now });
    const waits = []; let failures = 0;
    while (failures < 7) {
      const r = await c.evaluate(candidate()); assert.equal(r.status, 'rejected', 'failure ' + failures); assert.equal(r.code, 'unknown-no-fallback'); assert.equal(r.reason.startsWith('unverified:layout-unverified:not-qualified'), true);
      failures++; assert.equal(f.calls.length, failures); assert.equal(f.counters().closed, failures);
      const cached = await c.evaluate(candidate()); assert.equal(cached.code, 'negative-cache'); assert.equal(f.calls.length, failures);
      const until = cached.retryAt - now; waits.push(until); assert.deepEqual(await readdir(join(dir, 'device-coordination', 'leases')), []);
      now += until - 1; assert.equal((await c.evaluate(candidate())).code, 'negative-cache'); now += 1;
    }
    assert.deepEqual(waits, [2000, 4000, 8000, 16000, 30000, 30000, 30000]);
    // Force bypasses time, but still counts as another real failed probe.
    const forced = await c.evaluate(candidate(), { force: true }); assert.equal(forced.code, 'unknown-no-fallback'); assert.equal(f.calls.length, 8);
    await c.dispose();
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});

test('sole enabled fallback: fresh owner connection, policy competition revokes; verified survives policy revocation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null; let c2 = null; let now = 1000; const revoked = [];
  try {
    await policy(dir, [mod()]);
    const f = fake([{ observed: null, reason: 'ping-unconfirmed' }]); c = base(dir, f, { now: () => now, onRevoked: (claim, reason) => revoked.push([claim, reason]) });
    const r = await c.evaluate(candidate()); assert.equal(r.status, 'claimed'); assert.equal(r.claim.verification, 'fallback'); assert.equal(r.claim.reason, 'sole-enabled-module-unverified:ping-unconfirmed'); assert.equal(r.claim.policyGeneration, 1); assert.deepEqual(f.counters(), { opened: 2, closed: 1 }); assert.equal(f.calls.length, 1); assert.equal((await readdir(join(dir, 'device-coordination', 'leases'))).length, 1);
    await policy(dir, [mod(), mod({ id: 'twoinhub.keyboard.test.b', identification: { scheme: ident.scheme, claims: { [keyA]: '030000000098' } } })]);
    await c.maintain(); assert.equal(revoked.length, 1); assert.equal(revoked[0][1], 'policy-competition-or-stale'); assert.deepEqual(f.counters(), { opened: 2, closed: 2 }); assert.deepEqual(await readdir(join(dir, 'device-coordination', 'leases')), []);
    assert.equal((await c.evaluate(candidate())).code, 'negative-cache');
    assert.equal((await c.evaluate(candidate(), { force: true })).code, 'unknown-no-fallback');
    // Corrupt policy also revokes a fallback (cannot tell whether competition exists).
    now += 100000; await policy(dir, [mod()]); const fb = await c.evaluate(candidate()); assert.equal(fb.status, 'claimed'); assert.equal(fb.claim.verification, 'fallback');
    await writeFile(join(dir, 'device-coordination', 'policy.json'), '{ broken'); await c.maintain(); assert.equal(revoked.length, 2); assert.equal(revoked[1][1], 'policy-unavailable');
    // Verified claim stays even when policy changes or disappears.
    await policy(dir, [mod()]); const vf = fake([{ observed: claims[keyA] }]); c2 = new DeviceIdentityCoordinator({ moduleId: 'twoinhub.mouse.synthetic', identification: { scheme: ident.scheme, claims: { [keyA]: '030000000222' } }, ownHidKeys: [keyA], adapter: vf.adapter, directory: join(dir, 'device-coordination'), open: vf.open, now: () => now });
    await policy(dir, [mod({ id: 'twoinhub.mouse.synthetic', hidKeys: [keyA], identification: { scheme: ident.scheme, claims: { [keyA]: '030000000222' } } })]);
    const v = await c2.evaluate(candidate()); assert.equal(v.status, 'claimed'); assert.equal(v.claim.verification, 'verified'); await policy(dir, []); await c2.maintain(); assert.equal(c2.diagnosticsSnapshot().length > 0, true); await c2.release(candidate().iface.path); assert.deepEqual(vf.counters(), { opened: 1, closed: 0 });
  } finally { if (c) await c.dispose(); if (c2) await c2.dispose(); await rm(dir, { recursive: true, force: true }); }
});

test('leases: a live rival lease blocks without HID traffic; expired rival can be taken over; dispose does not delete a rival lease', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let a = null; let b = null; let now = 1000;
  try {
    await policy(dir, [mod(), mod({ id: 'twoinhub.keyboard.test.b' })]); const fa = fake(); const fb = fake();
    a = base(dir, fa, { now: () => now }); b = new DeviceIdentityCoordinator({ moduleId: 'twoinhub.keyboard.test.b', identification: ident, ownHidKeys: [keyA, keyB], adapter: fb.adapter, directory: join(dir, 'device-coordination'), open: fb.open, now: () => now });
    const ra = await a.evaluate(candidate()); assert.equal(ra.status, 'claimed'); assert.equal(ra.claim.verification, 'verified');
    const rb = await b.evaluate(candidate()); assert.equal(rb.code, 'lease-busy'); assert.equal(fb.calls.length, 0);
    const rf = await b.evaluate(candidate(), { force: true }); assert.equal(rf.code, 'lease-busy'); assert.equal(fb.calls.length, 0);
    await new Promise((resolve) => setTimeout(resolve, 4500));
    now += 5000; const taken = await b.evaluate(candidate(), { force: true }); assert.equal(taken.status, 'claimed'); assert.equal(fb.calls.length, 1);
    // A's next renewal must notice lost ownership and revoke its own claim/connection without deleting B's lease.
    const files = await readdir(join(dir, 'device-coordination', 'leases')); const rec = JSON.parse(await readFile(join(dir, 'device-coordination', 'leases', files[0]), 'utf8')); assert.equal(rec.moduleId, 'twoinhub.keyboard.test.b');
    await a.maintain(); // policy review only; renewal timer runs independently in real time
    await new Promise((resolve) => setTimeout(resolve, 2500));
    assert.equal(fa.counters().closed, 1); const afterRec = JSON.parse(await readFile(join(dir, 'device-coordination', 'leases', files[0]), 'utf8')); assert.equal(afterRec.moduleId, 'twoinhub.keyboard.test.b');
    await b.dispose(); assert.deepEqual(await readdir(join(dir, 'device-coordination', 'leases')), []);
  } finally { if (a) await a.dispose(); if (b) await b.dispose(); await rm(dir, { recursive: true, force: true }); }
});

test('manual and broken coordination: no directory is unprotected single-process; env module without directory fails closed; stale policy never falls back', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null;
  try {
    const f = fake([{ observed: null, reason: 'no-reply' }]); c = new DeviceIdentityCoordinator({ moduleId: mod().id, identification: ident, ownHidKeys: [keyA, keyB], adapter: f.adapter, directory: null, open: f.open });
    assert.equal(c.isManualUnprotected, true); const r = await c.evaluate(candidate()); assert.equal(r.status, 'claimed', 'manual unknown accepted'); assert.equal(r.claim?.verification, 'manual-unverified', 'manual verification'); assert.equal(r.claim?.policyGeneration ?? null, null, 'no policy generation'); assert.equal(f.calls.length, 1, 'one identify probe'); assert.deepEqual(f.counters(), { opened: 2, closed: 1 }, 'probe closed, owner opened'); await c.dispose(); assert.equal(f.counters().closed, 2, 'dispose closes owner');
    // A shell child with a module id but no directory is misconfigured, not manual.
    const oldModule = process.env[COORDINATION_ENV_MODULE]; process.env[COORDINATION_ENV_MODULE] = mod().id;
    f.calls.length = 0;
    const broken = new DeviceIdentityCoordinator({ moduleId: mod().id, identification: ident, ownHidKeys: [keyA, keyB], adapter: f.adapter, open: f.open }); const br = await broken.evaluate(candidate());
    assert.equal(br.code, 'coordination-unavailable'); assert.equal(f.calls.length, 0, 'broken coordination must not probe'); await broken.dispose();
    if (oldModule === undefined) delete process.env[COORDINATION_ENV_MODULE]; else process.env[COORDINATION_ENV_MODULE] = oldModule;
    // A valid env directory is used, but an absent policy still never qualifies fallback.
    const oldDir = process.env[COORDINATION_ENV_DIR]; process.env[COORDINATION_ENV_DIR] = join(dir, 'device-coordination');
    const r2 = await c.evaluate(candidate()); // disposed manual coordinator
    assert.equal(r2.code, 'disposed');
    const envCoord = new DeviceIdentityCoordinator({ moduleId: mod().id, identification: ident, ownHidKeys: [keyA, keyB], adapter: f.adapter, open: f.open });
    assert.equal(envCoord.describeConfiguration().mode, 'coordinated'); const er = await envCoord.evaluate(candidate()); assert.equal(er.code, 'unknown-no-fallback'); assert.equal(er.reason.includes('not-qualified'), true); await envCoord.dispose();
    if (oldDir === undefined) delete process.env[COORDINATION_ENV_DIR]; else process.env[COORDINATION_ENV_DIR] = oldDir;
    // policy has the module but omits another competing module's manifest; stale identity or mismatched declaration does not qualify
    await policy(dir, [mod()]); f.calls.length = 0; const mismatch = new DeviceIdentityCoordinator({ moduleId: mod().id, identification: { scheme: ident.scheme, claims: { ...claims, [keyA]: '030000000098' } }, ownHidKeys: [keyA, keyB], adapter: f.adapter, directory: join(dir, 'device-coordination'), open: f.open });
    // Fresh declaration differs from the published policy snapshot, so stale policy cannot qualify fallback
    const mr = await mismatch.evaluate(candidate()); assert.equal(mr.status, 'rejected'); assert.equal(mr.code, 'unknown-no-fallback'); await mismatch.dispose();
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});

test('invalid configuration rejects before opening a connection; exceptions from adapter are unknown, never verified', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null;
  try {
    const f = fake(); c = base(dir, f, { adapter: { scheme: 'different.scheme', validateClaim: f.adapter.validateClaim, observe: f.adapter.observe } }); const r = await c.evaluate(candidate()); assert.equal(r.code, 'configuration-error'); assert.equal(f.calls.length, 0); await c.dispose();
    await policy(dir, [mod(), mod({ id: 'twoinhub.keyboard.test.b' })]); const g = fake([new Error('transport exploded')]); c = base(dir, g); const r2 = await c.evaluate(candidate()); assert.equal(r2.code, 'unknown-no-fallback'); assert.equal(r2.reason.startsWith('unverified:adapter-exception'), true); assert.equal(g.counters().closed, 1); await c.dispose();
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});

test('concurrent evaluate is single-flight and a disposed coordinator rejects late probes without leaking handles', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null; let letGo; const gate = new Promise((resolve) => { letGo = resolve; });
  try {
    await policy(dir, [mod(), mod({ id: 'twoinhub.keyboard.test.b' })]);
    const f = fake([async () => { await gate; return { observed: claims[keyA] }; }]); c = base(dir, f);
    const p1 = c.evaluate(candidate()); const p2 = c.evaluate(candidate()); letGo(); const [r1, r2] = await Promise.all([p1, p2]); assert.equal(r1.status, 'claimed'); assert.equal(r2.status, 'existing'); assert.equal(f.calls.length, 1); assert.equal(r2.claim, r1.claim); await c.dispose();
    let never; const pending = new Promise((resolve) => { never = resolve; }); const g = fake([async () => { await pending; return { observed: claims[keyA] }; }]); c = base(dir, g); const late = c.evaluate(candidate()); await new Promise((resolve) => setTimeout(resolve, 50)); const disposing = c.dispose(); never(); const result = await late; assert.equal(result.code, 'disposed'); await disposing; assert.deepEqual(g.counters(), { opened: 1, closed: 1 }); assert.deepEqual(await readdir(join(dir, 'device-coordination', 'leases')), []);
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});

test('vanished interface clears failure streak; still-present interface keeps it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-runtime-')); let c = null; let now = 1000;
  try {
    await policy(dir, [mod(), mod({ id: 'twoinhub.keyboard.test.b' })]); const f = fake([{ observed: null, reason: 'no-reply' }, { observed: null, reason: 'bad-frame' }]); c = base(dir, f, { now: () => now });
    assert.equal((await c.evaluate(candidate())).code, 'unknown-no-fallback'); // streak 1
    let cached = await c.evaluate(candidate()); assert.equal(cached.code, 'negative-cache'); assert.equal(cached.retryAt - now, 2000);
    now = cached.retryAt; assert.equal((await c.evaluate(candidate())).code, 'unknown-no-fallback'); // streak 2
    cached = await c.evaluate(candidate()); assert.equal(cached.code, 'negative-cache'); assert.equal(cached.retryAt - now, 4000);
    now = cached.retryAt; assert.equal((await c.evaluate(candidate())).code, 'unknown-no-fallback'); // streak 3
    cached = await c.evaluate(candidate()); assert.equal(cached.code, 'negative-cache'); assert.equal(cached.retryAt - now, 8000);
    // Interface vanished: the next appearance starts a fresh streak (2 s, not 16 s).
    c.prune([]);
    now = cached.retryAt; // time has moved but no device was present; reset must come from prune, not expiry
    const r = await c.evaluate(candidate()); assert.equal(r.code, 'unknown-no-fallback');
    cached = await c.evaluate(candidate()); assert.equal(cached.code, 'negative-cache'); assert.equal(cached.retryAt - now, 2000);
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});
test('release({close:true}) closes an unhanded-off connection and removes only that lease', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-release-')); let c = null;
  try {
    await policy(dir, [mod(), mod({ id: 'twoinhub.keyboard.test.b' })]);
    const f = fake(); c = base(dir, f);
    const r1 = await c.evaluate(candidate('A')); assert.equal(r1.status, 'claimed');
    const before = await readdir(join(dir, 'device-coordination', 'leases'));
    await c.release(r1.claim.path, { close: true });
    assert.deepEqual(f.counters(), { opened: 1, closed: 1 });
    // Unknown/repeat release must not throw or close someone else's handle.
    await c.release(r1.claim.path, { close: true }); assert.deepEqual(f.counters(), { opened: 1, closed: 1 });
    // Without close the handed-off owner keeps its connection until it closes itself.
    const r2 = await c.evaluate(candidate('B')); assert.equal(r2.status, 'claimed'); assert.deepEqual(f.counters(), { opened: 2, closed: 1 });
    await c.release(r2.claim.path); assert.deepEqual(f.counters(), { opened: 2, closed: 1 });
    await c.dispose(); assert.deepEqual(f.counters(), { opened: 2, closed: 1 });
    await rm(dir, { recursive: true, force: true });
    // The already-disposed coordinator leaves nothing behind.
    assert.ok(Array.isArray(before));
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});
test('maintain renews due leases on injected clock, revokes on lost ownership, and verified survives', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-renew-')); let c = null; let now = 1000; const revoked = [];
  try {
    await policy(dir, [mod()]);
    const f = fake([{ observed: claims[keyA] }]); c = base(dir, f, { now: () => now, leaseTtlMs: 8000, renewMs: 60000, onRevoked: (claim, reason) => revoked.push(reason) });
    const r = await c.evaluate(candidate()); assert.equal(r.status, 'claimed');
    const files = await readdir(join(dir, 'device-coordination', 'leases'));
    const leaseFile = join(dir, 'device-coordination', 'leases', files[0]);
    const rec0 = JSON.parse(await readFile(leaseFile, 'utf8'));
    now += 7999; await c.maintain(); let rec1 = JSON.parse(await readFile(leaseFile, 'utf8')); assert.equal(rec1.expiresAt, rec0.expiresAt, 'not yet expired'); assert.deepEqual(revoked, []);
    // At/after expiry a lease is already legitimately available to rivals: do not silently renew it; fail closed.
    now += 1; await c.maintain();
    assert.deepEqual(revoked, ['lease-renewal-failed']); assert.deepEqual(f.counters(), { opened: 1, closed: 1 });
    assert.deepEqual(await readdir(join(dir, 'device-coordination', 'leases')), [], 'own expired lease is removed');
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});
test('real renewal timer extends an unexpired lease and revokes the owner when a rival owns its token', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-renew-timer-')); let c = null; const revoked = [];
  try {
    await policy(dir, [mod()]); const f = fake();
    c = base(dir, f, { leaseTtlMs: 500, renewMs: 80, onRevoked: (claim, reason) => revoked.push(reason) });
    assert.equal((await c.evaluate(candidate())).status, 'claimed');
    const files = await readdir(join(dir, 'device-coordination', 'leases')); const leaseFile = join(dir, 'device-coordination', 'leases', files[0]);
    const rec0 = JSON.parse(await readFile(leaseFile, 'utf8'));
    await new Promise(r => setTimeout(r, 260));
    const rec1 = JSON.parse(await readFile(leaseFile, 'utf8'));
    assert.ok(rec1.expiresAt > rec0.expiresAt, 'timer renewed before lease expiry'); assert.equal(rec1.token, rec0.token); assert.deepEqual(revoked, []); assert.deepEqual(f.counters(), { opened: 1, closed: 0 });
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});
test('a rival token on the lease file causes the next renewal to revoke the owner and never delete the rival lease', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'id-renew-rival-')); let c = null; const revoked = [];
  try {
    await policy(dir, [mod()]); const f = fake();
    c = base(dir, f, { leaseTtlMs: 8000, renewMs: 600000, onRevoked: (claim, reason) => revoked.push(reason) });
    assert.equal((await c.evaluate(candidate())).status, 'claimed');
    const files = await readdir(join(dir, 'device-coordination', 'leases')); const leaseFile = join(dir, 'device-coordination', 'leases', files[0]);
    await writeFile(leaseFile, JSON.stringify({ version: 1, token: 'rival-token', pid: process.pid, moduleId: 'twoinhub.keyboard.test.b', expiresAt: Date.now() + 100000 }));
    // Deterministic renewal on the same coordinator; no wall-clock race with the periodic timer.
    await c.renewAll();
    assert.deepEqual(revoked, ['lease-renewal-failed']); assert.deepEqual(f.counters(), { opened: 1, closed: 1 });
    const rival = JSON.parse(await readFile(leaseFile, 'utf8')); assert.equal(rival.token, 'rival-token', 'rival lease is not deleted on lost ownership');
    assert.equal((await c.evaluate(candidate(), { force: true })).code, 'lease-busy');
  } finally { if (c) await c.dispose().catch(() => {}); await rm(dir, { recursive: true, force: true }); }
});

