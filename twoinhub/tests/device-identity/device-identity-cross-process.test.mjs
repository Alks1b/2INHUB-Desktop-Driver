import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fixtureDir = join(here, 'fixtures');
const harness = join(fixtureDir, 'mouse-child.cjs');
const manifest = JSON.parse(await readFile(join(fixtureDir, 'Synthetic-Mouse-1.0.0', 'module.json'), 'utf8'));
const own = { id: manifest.id, hidKeys: ['1234:5678'], identification: manifest.identification };
const hashPath = (path) => createHash('sha256').update(path.trim().toLowerCase(), 'utf8').digest('hex');
async function makeEnv(modules, observed = 'alpha-0001') {
  const base = await mkdtemp(join(tmpdir(), 'synthetic-mouse-'));
  const coord = join(base, 'device-coordination'); const log = join(base, 'transport.ndjson');
  await mkdir(coord, { recursive: true }); await writeFile(join(coord, 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules }));
  return { base, coord, log, observed };
}
function startChild(env, extraEnv = {}) {
  const child = spawn(process.execPath, [harness], { cwd: fixtureDir, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, SYNTHETIC_IDENTITY_RUNTIME: process.env.SYNTHETIC_IDENTITY_RUNTIME, SYNTHETIC_MOUSE_LOG: env.log, SYNTHETIC_MOUSE_OBSERVED: extraEnv.observed ?? env.observed, ...(extraEnv.unknown ? { SYNTHETIC_MOUSE_UNKNOWN: '1' } : {}), TWOINHUB_MODULE_ID: manifest.id, TWOINHUB_DEVICE_COORDINATION_DIR: env.coord, TWOINHUB_TEST_UNRELATED: 'x' } });
  const lines = []; const waiters = []; let stderr = ''; let id = 0; let closed = false;
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  let buf = ''; child.stdout.on('data', (d) => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; let m; try { m = JSON.parse(line); } catch { m = { text: line }; } lines.push(m); for (const w of [...waiters]) if (w.predicate(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); } } });
  const ready = new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('child did not become ready; stderr=' + stderr)), 5000); waiters.push({ predicate: (m) => m.ready === true, resolve: (m) => { clearTimeout(timer); resolve(m); } }); child.once('exit', (code) => { if (code !== 0) { clearTimeout(timer); reject(new Error('child exited ' + code + ': ' + stderr)); } }); });
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => { closed = true; resolve({ code, signal }); }));
  const call = (cmd, args = {}) => new Promise((resolve, reject) => { if (closed) return reject(new Error('child closed')); const myId = ++id; const timer = setTimeout(() => reject(new Error('child timeout: ' + cmd + ' stderr=' + stderr + ' lines=' + JSON.stringify(lines))), 6000); waiters.push({ predicate: (m) => m.id === myId, resolve: (m) => { clearTimeout(timer); resolve(m); } }); child.stdin.write(JSON.stringify({ id: myId, cmd, args }) + '\n'); });
  return { child, call, ready, exited, lines, stderr: () => stderr, kill: () => { try { child.kill(); } catch {} } };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
test('two real Node child processes: identity verified once, second process is lease-busy, release lets it claim, no toy writes on mismatched observation', async () => {
  const env = await makeEnv([own]); const a = startChild(env); const b = startChild(env);
  try {
    const readyA = await a.ready; const readyB = await b.ready; assert.equal(readyA.kind, 'mouse'); assert.notEqual(readyA.pid, readyB.pid);
    const r1 = await a.call('claim'); assert.equal(r1.ok, true); assert.equal(r1.result.result.status, 'claimed'); assert.equal(r1.result.result.verification, 'verified'); assert.equal(r1.result.result.observed, 'alpha-0001');
    const conflict = await b.call('claim'); assert.equal(conflict.result.result.status, 'rejected'); assert.equal(conflict.result.result.code, 'lease-busy');
    // While A owns the lease, B's write path is unreachable (it never received an owner connection).
    const bPulse = await b.call('pulse'); assert.equal(bPulse.result.ok, false);
    const aPulse = await a.call('pulse'); assert.equal(aPulse.result.ok, true); assert.equal(aPulse.result.counts.writes, 1);
    const rel = await a.call('release'); assert.equal(rel.result.ok, true); assert.equal(rel.result.counts.closed, 1);
    assert.deepEqual(await readFileUnchecked(join(env.coord, 'leases')), [], 'A removed only its own lease');
    const r2 = await b.call('claim', { force: true }); assert.equal(r2.result.result.status, 'claimed'); assert.equal(r2.result.result.verification, 'verified');
    const aPulseLate = await a.call('pulse'); assert.equal(aPulseLate.result.ok, false);
    const aAgain = await a.call('claim', { force: true }); assert.equal(aAgain.result.result.code, 'lease-busy');
  } finally { for (const c of [a, b]) { try { const r = await c.call('dispose'); assert.equal(r.ok, true); } catch {} c.kill(); } await Promise.all([a.exited, b.exited]); await rm(env.base, { recursive: true, force: true }); }
});
async function readFileUnchecked(p) { const { readdir } = await import('node:fs/promises'); return await readdir(p); }
async function corruptUnknownEnv() { const env = await makeEnv([own]); await writeFile(join(env.coord, 'policy.json'), '{ not valid policy'); return env; }
test('real child with corrupt policy fails closed: read-only unknown is rejected without fallback, no toy writes, and no lease remains', async () => {
  const env = await corruptUnknownEnv(); const child = startChild(env, { unknown: true });
  try {
    await child.ready;
    const r = await child.call('claim');
    assert.equal(r.ok, true); assert.equal(r.result.result.status, 'rejected'); assert.equal(r.result.result.code, 'unknown-no-fallback');
    assert.match(r.result.result.reason, /unverified:/);
    // Observation (GET 0x71) happened once on the fake HID, then the probe connection closed. No frame was sent.
    assert.equal(r.result.counts.observes, 1); assert.equal(r.result.counts.writes, 0); assert.equal(r.result.counts.closed, 1);
    assert.equal((await child.call('pulse')).result.ok, false, 'no owner was handed out');
    assert.deepEqual(await readFileUnchecked(join(env.coord, 'leases')), [], 'a rejected unknown probe releases its acquisition lease');
  } finally { try { await child.call('dispose'); } catch {} child.kill(); await child.exited.catch(() => {}); await rm(env.base, { recursive: true, force: true }); }
});
test('separate child with a wrong observed token never claims or writes and cannot steal the lease', async () => {
  const env = await makeEnv([own]); const a = startChild(env); const wrong = startChild(env, { observed: 'beta-9999' });
  try {
    await Promise.all([a.ready, wrong.ready]);
    const m = await wrong.call('claim'); assert.equal(m.result.result.status, 'rejected'); assert.equal(m.result.result.code, 'mismatch'); assert.equal(m.result.counts.writes, 0); assert.equal(m.result.counts.closed, 1);
    const r = await a.call('claim'); assert.equal(r.result.result.status, 'claimed'); assert.equal(r.result.result.verification, 'verified');
    assert.equal((await wrong.call('pulse')).result.ok, false);
  } finally { for (const c of [a, wrong]) { try { await c.call('dispose'); } catch {} c.kill(); } await Promise.all([a.exited, wrong.exited]); await rm(env.base, { recursive: true, force: true }); }
});
test('real lease records child pid/module; a hard-killed owner leaves only a TTL lease, and another live process acquires it after real-clock expiry', async () => {
  const env = await makeEnv([own]); const a = startChild(env); const b = startChild(env);
  try {
    const ready = await a.ready; await b.ready; assert.notEqual(a.child.pid, b.child.pid);
    const r = await a.call('claim'); assert.equal(r.result.result.status, 'claimed'); assert.equal(r.result.result.verification, 'verified');
    const { readdir } = await import('node:fs/promises'); const leaseDir = join(env.coord, 'leases'); const files = await readdir(leaseDir); assert.equal(files.length, 1);
    const lease = JSON.parse(await readFile(join(leaseDir, files[0]), 'utf8')); assert.equal(lease.pid, ready.pid); assert.equal(lease.moduleId, manifest.id); assert.ok(lease.expiresAt > Date.now());
    const writesBefore = r.result.counts.writes;
    a.kill(); await a.exited;
    // Hard kill bypasses dispose/renew. The file is still present until TTL expiry, so a rival cannot take over early.
    assert.equal((await readdir(leaseDir)).length, 1, 'killed owner had no auto-released handle');
    const tooEarly = await b.call('claim'); assert.equal(tooEarly.result.result.status, 'rejected'); assert.equal(tooEarly.result.result.code, 'lease-busy');
    assert.equal(tooEarly.result.counts.writes, writesBefore, 'busy rival never writes a toy frame');
    const waitMs = Math.max(0, lease.expiresAt - Date.now() + 150);
    if (waitMs > 0) await sleep(waitMs);
    assert.ok(Date.now() > lease.expiresAt, 'test actually waited past the real-clock lease expiry');
    const take = await b.call('claim', { force: true });
    assert.equal(take.result.result.status, 'claimed', JSON.stringify(take.result)); assert.equal(take.result.result.verification, 'verified'); assert.equal(take.result.result.observed, 'alpha-0001');
    assert.equal(take.result.counts.writes, writesBefore, 'verification/claim itself performs only the read observation');
    const pulse = await b.call('pulse'); assert.equal(pulse.result.ok, true, 'new verified owner can use its connection after taking over an expired lease');
    const taken = JSON.parse(await readFile(join(leaseDir, files[0]), 'utf8'));
    assert.equal(taken.pid, b.child.pid); assert.notEqual(taken.token, lease.token, 'takeover replaces the dead owner token');
    assert.ok(taken.expiresAt > lease.expiresAt, 'takeover writes a fresh expiry for the live process');
  } finally { for (const c of [a, b]) { try { await c.call('dispose'); } catch {} c.kill(); } await Promise.all([a.exited.catch(() => {}), b.exited.catch(() => {})]); await rm(env.base, { recursive: true, force: true }); }
});
