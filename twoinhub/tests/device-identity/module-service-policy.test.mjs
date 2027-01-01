import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { ModuleService } = require(join(process.env.IDENTITY_DIST, 'module-service.cjs'));
const KEY = '258A:010C'; const KEY2 = '3554:FA09';
const G5 = 'sinowealth-g5-psd.v1';
function manifest(id, kind, keys, identification, backendSource, extra = {}) {
  return { id, displayName: id, version: '1.0.0', kind, capabilities: [], permissions: [], enabled: true,
    hidFilters: keys.map((k) => { const [vendorId, productId] = k.split(':'); return { vendorId, productId }; }),
    ...(identification !== undefined ? { identification } : {}),
    ...(backendSource !== null ? { backend: { entry: 'backend.cjs' } } : {}), ...extra };
}
const DEFAULT_BACKEND = "exports.activate = async (context) => ({ commands: { who: async () => context.moduleId } });";
async function bundled(app, id, m, backendSource = DEFAULT_BACKEND) {
  const dir = join(app, 'bundled', id); await mkdir(dir, { recursive: true }); await writeFile(join(dir, 'module.json'), JSON.stringify(m)); if (backendSource !== null) await writeFile(join(dir, 'backend.cjs'), backendSource); return dir;
}
const g5 = (claims) => ({ scheme: G5, claims });
async function opts(user, app) { return { userDataDir: user, appPath: app, resourcesDir: join(app, 'res'), modulesDir: join(app, 'bundled'), repoRoot: app, isPackaged: false }; }
async function setup(t, mk, activateBackend = true) {
  const app = await mkdtemp(join(tmpdir(), 'mod-shell-app-')); const user = await mkdtemp(join(tmpdir(), 'mod-shell-user-')); await mkdir(join(app, 'bundled'), { recursive: true });
  await mk({ app, user });
  const svc = new ModuleService(join(app, 'bundled'), user); await svc.init();
  if (activateBackend) await svc.loadBackends(await opts(user, app));
  t.after(async () => { await svc.dispose(); await rm(app, { recursive: true, force: true }); await rm(user, { recursive: true, force: true }); });
  return { svc, app, user, policyFile: join(user, 'device-coordination', 'policy.json') };
}
const readPolicy = async (file) => JSON.parse(await readFile(file, 'utf8'));
const byId = (svc, id) => svc.list().find((m) => m.id === id);
const ids = (policy) => policy.modules.map((m) => m.id).sort();
const relatedOf = (svc, id) => byId(svc, id).conflicts.flatMap((c) => c.relatedModuleIds).sort();
const conflictsBidirectional = (svc, a, b) => relatedOf(svc, a).includes(b) && relatedOf(svc, b).includes(a);
test('shell publishes enabled modules of all kinds with raw declarations; only valid same-scheme distinct tokens resolve a shared HID key', async (t) => {
  const { svc, policyFile } = await setup(t, async ({ app }) => {
    await bundled(app, 'mod.kbd.alpha', manifest('mod.kbd.alpha', 'keyboard', [KEY, KEY2], g5({ [KEY]: '030000000120', [KEY2]: '030000000120' })));
    await bundled(app, 'mod.mouse.beta', manifest('mod.mouse.beta', 'mouse', [KEY], { scheme: 'synthetic.mouse.v1', claims: { [KEY]: 'mouse-alpha-7' } }));
    await bundled(app, 'mod.kbd.gamma', manifest('mod.kbd.gamma', 'keyboard', [KEY], g5({ [KEY]: '030000000222' })));
    await bundled(app, 'mod.misc.delta', manifest('mod.misc.delta', 'gamepad', [KEY2], { scheme: 'synthetic.pad.v1', claims: { [KEY2]: 'pad-one' } }, null));
    await bundled(app, 'mod.kbd.legacy', manifest('mod.kbd.legacy', 'keyboard', [KEY], undefined, null));
    await bundled(app, 'mod.mouse.same', manifest('mod.mouse.same', 'mouse', [KEY], { scheme: 'synthetic.other.v1', claims: { [KEY]: 'mouse-one' } }, null));
  });
  assert.deepEqual(svc.getScanIssues(), []);
  const p1 = await readPolicy(policyFile); assert.equal(p1.version, 1); assert.equal(p1.generation, 1);
  assert.deepEqual(ids(p1), ['mod.kbd.alpha', 'mod.kbd.gamma', 'mod.kbd.legacy', 'mod.misc.delta', 'mod.mouse.beta', 'mod.mouse.same']);
  const alphaPolicy = p1.modules.find((m) => m.id === 'mod.kbd.alpha');
  assert.deepEqual(alphaPolicy, { id: 'mod.kbd.alpha', hidKeys: [KEY, KEY2], identification: g5({ [KEY]: '030000000120', [KEY2]: '030000000120' }) });
  assert.deepEqual(p1.modules.find((m) => m.id === 'mod.mouse.beta').identification, { scheme: 'synthetic.mouse.v1', claims: { [KEY]: 'mouse-alpha-7' } });
  assert.equal(p1.modules.find((m) => m.id === 'mod.kbd.legacy').identification, undefined);
  // alpha/gamma: same scheme, valid distinct tokens => resolved. Every pair that is invalid, missing or cross-scheme stays a two-sided HID conflict.
  for (const id of ['mod.kbd.alpha', 'mod.kbd.gamma']) assert.equal(relatedOf(svc, id).includes(id === 'mod.kbd.alpha' ? 'mod.kbd.gamma' : 'mod.kbd.alpha'), false);
  for (const id of ['mod.kbd.legacy', 'mod.mouse.beta', 'mod.mouse.same', 'mod.misc.delta']) assert.ok(relatedOf(svc, id).includes('mod.kbd.alpha'), id + ' still conflicts with alpha');
  for (const id of ['mod.kbd.legacy', 'mod.mouse.beta', 'mod.mouse.same']) assert.ok(relatedOf(svc, id).includes('mod.kbd.gamma'), id + ' still conflicts with gamma');
  // Cross-scheme tokens are never compared for inequality: two different mouse schemes still conflict.
  assert.equal(conflictsBidirectional(svc, 'mod.mouse.beta', 'mod.mouse.same'), true);
  assert.equal(await svc.invoke('mod.kbd.alpha', 'who', []), 'mod.kbd.alpha');
  // Disabling removes the module from the policy snapshot and generation advances; failures never keep it enabled in-memory without a publish.
  await svc.setEnabled('mod.mouse.beta', false); const p2 = await readPolicy(policyFile); assert.equal(p2.generation, 2);
  assert.deepEqual(ids(p2), ['mod.kbd.alpha', 'mod.kbd.gamma', 'mod.kbd.legacy', 'mod.misc.delta', 'mod.mouse.same']);
  assert.deepEqual(byId(svc, 'mod.mouse.beta').conflicts, [], 'disabled module is not a conflict participant');
  await assert.rejects(() => svc.invoke('mod.mouse.beta', 'who', []), /模块已禁用/);
  await svc.setEnabled('mod.mouse.beta', true); const p3 = await readPolicy(policyFile); assert.equal(p3.generation, 3);
  assert.deepEqual(ids(p3), ['mod.kbd.alpha', 'mod.kbd.gamma', 'mod.kbd.legacy', 'mod.misc.delta', 'mod.mouse.beta', 'mod.mouse.same']);
  assert.equal(await svc.invoke('mod.mouse.beta', 'who', []), 'mod.mouse.beta');
});
test('conflict matrix: equal token, invalid declaration, missing declaration and same-token cross-scheme all keep both sides conflicted', async (t) => {
  const pairs = { equal: ['1111:0001', G5, 'token-one', G5, 'token-one'], distinct: ['2222:0002', G5, 'token-one', G5, 'token-two'], cross: ['3333:0003', G5, 'same-token', 'other.scheme.v1', 'same-token'], invalid: ['4444:0004', G5, 'token-one', G5, 'NOT CANONICAL'], missing: ['5555:0005', G5, 'token-one', null, null], empty: ['6666:0006', G5, 'token-one', G5, ''] };
  const { svc, policyFile } = await setup(t, async ({ app }) => {
    for (const [name, [key, sa, ta, sb, tb]] of Object.entries(pairs)) {
      await bundled(app, name + '-a', manifest(name + '-a', 'keyboard', [key], { scheme: sa, claims: { [key]: ta } }, null));
      await bundled(app, name + '-b', manifest(name + '-b', 'keyboard', [key], tb === null ? undefined : { scheme: sb, claims: { [key]: tb } }, null));
    }
  });
  for (const name of ['equal', 'cross', 'invalid', 'missing', 'empty']) { assert.equal(conflictsBidirectional(svc, name + '-a', name + '-b'), true, name); }
  assert.deepEqual(relatedOf(svc, 'distinct-a'), []); assert.deepEqual(relatedOf(svc, 'distinct-b'), []);
  // An invalid or empty declaration never becomes part of the published claim, yet the module still appears as enabled.
  const pub = await readPolicy(policyFile); assert.equal(pub.modules.length, 12);
  assert.deepEqual(pub.modules.find((m) => m.id === 'invalid-b').identification, { scheme: G5, claims: { '4444:0004': 'NOT CANONICAL' } }, 'shell publishes raw data; runtimes validate it');
  assert.equal(pub.modules.find((m) => m.id === 'missing-b').identification, undefined);
});
test('reload republishes, preserves persisted disables, and a missing dedicated coordination directory fails reads as null without dropping enabled modules', async (t) => {
  const { svc, user, policyFile } = await setup(t, async ({ app }) => { await bundled(app, 'mod.kbd.a', manifest('mod.kbd.a', 'keyboard', [KEY], g5({ [KEY]: 'token-one' }), null)); await bundled(app, 'mod.kbd.b', manifest('mod.kbd.b', 'keyboard', [KEY], g5({ [KEY]: 'token-two' }), null)); });
  assert.equal((await readPolicy(policyFile)).generation, 1);
  await svc.setEnabled('mod.kbd.b', false); let p = await readPolicy(policyFile); assert.equal(p.generation, 2); assert.deepEqual(ids(p), ['mod.kbd.a']);
  await svc.reload(); p = await readPolicy(policyFile); assert.equal(p.generation, 3); assert.deepEqual(ids(p), ['mod.kbd.a'], 'reload keeps persisted disable');
  await svc.setEnabled('mod.kbd.b', true); p = await readPolicy(policyFile); assert.equal(p.generation, 4); assert.deepEqual(ids(p), ['mod.kbd.a', 'mod.kbd.b']);
  await writeFile(policyFile, '{broken json'); assert.equal(await svc.readCoordinationPolicy(), null); assert.equal(svc.list().length, 2, 'corrupt read never mutates module descriptors');
  await rm(policyFile); assert.equal(await svc.readCoordinationPolicy(), null);
  await svc.reload(); p = await readPolicy(policyFile); assert.equal(p.generation, 5); assert.equal(p.modules.length, 2);
  assert.ok(existsSync(join(user, 'device-coordination')));
});
test('publication failure warns, invalidates the old snapshot fail-closed without crashing enable/disable, preserves operator backup bytes, and a later publish recovers', async (t) => {
  const { svc, policyFile, user } = await setup(t, async ({ app }) => { await bundled(app, 'mod.kbd.a', manifest('mod.kbd.a', 'keyboard', [KEY], g5({ [KEY]: 'token-one' }), null)); });
  const old = await readPolicy(policyFile); const backup = policyFile + '.bak'; const log = console.warn; const warns = []; console.warn = (...args) => { warns.push(args.map(String).join(' ')); };
  try {
    await rename(policyFile, backup); await mkdir(policyFile); // rename over a non-empty directory fails while backup keeps the old bytes
    await svc.setEnabled('mod.kbd.a', false); assert.equal(byId(svc, 'mod.kbd.a').enabled, false);
    assert.equal(warns.some((w) => w.includes('failed to publish device coordination policy')), true);
    // The canonical path no longer contains a readable valid policy: runtimes treat it
    // as competitive/unavailable rather than trusting the old enabled snapshot.
    assert.equal(await svc.readCoordinationPolicy(), null);
    const coordDir = join(user, 'device-coordination'); const leftovers = await readdir(coordDir);
    assert.equal(leftovers.some((name) => name.endsWith('.tmp')), false, 'failed publish cleans its temporary document');
    assert.deepEqual(await readPolicy(backup), old, 'operator backup is not touched');
    await rm(policyFile, { recursive: true, force: true });
    await rename(backup, policyFile); assert.deepEqual(await readPolicy(policyFile), old);
    await svc.setEnabled('mod.kbd.a', true); const p = await readPolicy(policyFile); assert.ok(p.generation > old.generation); assert.deepEqual(ids(p), ['mod.kbd.a']);
  } finally { console.warn = log; await rm(policyFile + '.bak', { recursive: true, force: true }).catch(() => {}); }
});
function storedZip(files) {
  const locals = []; const centrals = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8'); const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(0, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x800, 8); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data); centrals.push(central, nameBuf); offset += 30 + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals); const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); const count = Object.keys(files).length; eocd.writeUInt16LE(count, 8); eocd.writeUInt16LE(count, 10); eocd.writeUInt32LE(centralBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}
test('lifecycle: enable publishes before activate, disable disposes before removing the policy entry, backend dispose is awaited, reload disposes and reactivates', async (t) => {
  // Backends run in a separate CJS module realm: append observations to a real file,
  // synchronous so ordering of awaited dispose vs. publication is deterministic.
  const backend = [
    "const fs = require('node:fs'); const path = require('node:path');",
    "const read = (c) => fs.readFileSync(path.join(c.userDataDir, 'device-coordination', 'policy.json'), 'utf8');",
    "exports.activate = async (context) => { const seen = JSON.parse(read(context)).modules.map((m) => m.id).sort(); fs.appendFileSync(path.join(context.appPath, 'lifelog.txt'), 'activate:' + context.moduleId + ':' + seen.join(',') + '\\n'); let disposed = false; return { commands: { who: async () => context.moduleId }, dispose: async () => { if (disposed) fs.appendFileSync(path.join(context.appPath, 'lifelog.txt'), 'DOUBLE_DISPOSE\\n'); disposed = true; await new Promise((r) => setTimeout(r, 15)); fs.appendFileSync(path.join(context.appPath, 'lifelog.txt'), 'dispose:' + context.moduleId + ':' + JSON.parse(read(context)).modules.map((m) => m.id).sort().join(',') + '\\n'); } }; };",
  ].join(' ');
  const { svc, app, policyFile } = await setup(t, async ({ app }) => { await bundled(app, 'mod.kbd.life', manifest('mod.kbd.life', 'keyboard', [KEY], g5({ [KEY]: 'token-life' })), backend); });
  const readLog = async () => (existsSync(join(app, 'lifelog.txt')) ? (await readFile(join(app, 'lifelog.txt'), 'utf8')).split('\n').filter(Boolean) : []);
  assert.deepEqual(await readLog(), ['activate:mod.kbd.life:mod.kbd.life']); assert.equal(byId(svc, 'mod.kbd.life').backendLoaded, true); assert.equal(await svc.invoke('mod.kbd.life', 'who', []), 'mod.kbd.life');
  const g0 = (await readPolicy(policyFile)).generation; const list = await svc.reload(); assert.equal(list[0].backendLoaded, true); assert.equal((await readPolicy(policyFile)).generation, g0 + 1);
  assert.deepEqual((await readLog()).slice(1), ['dispose:mod.kbd.life:mod.kbd.life', 'activate:mod.kbd.life:mod.kbd.life']);
  await svc.setEnabled('mod.kbd.life', false); const l2 = await readLog(); assert.equal(l2[3], 'dispose:mod.kbd.life:mod.kbd.life', 'old backend is disposed while the old policy still lists it');
  assert.equal((await readPolicy(policyFile)).generation, g0 + 2); assert.deepEqual((await readPolicy(policyFile)).modules, []); assert.equal(byId(svc, 'mod.kbd.life').backendLoaded, false);
  await svc.setEnabled('mod.kbd.life', true); assert.equal((await readLog())[4], 'activate:mod.kbd.life:mod.kbd.life', 'new backend sees a policy that already lists it as enabled');
  assert.equal((await readPolicy(policyFile)).generation, g0 + 3); assert.equal(await svc.invoke('mod.kbd.life', 'who', []), 'mod.kbd.life');
  assert.equal((await readLog()).includes('DOUBLE_DISPOSE'), false); assert.equal(byId(svc, 'mod.kbd.life').backendLoaded, true);
});
test('archive install/update/uninstall: only successful installs republish; a rejected archive leaves the previous module, file and policy generation untouched', async (t) => {
  const KEY3 = '7777:0007';
  // loadBackends() records the shell's options; installation reloads and activates through them.
  // Each archive version gets its own module filename so Node's CJS require cache cannot reuse the old class.
  const source = (version) => "exports.activate = async (context) => ({ commands: { version: async () => '" + version + "' }, dispose: async () => {} });";
  const uniqueBackend = (m, version) => { const entry = 'backend-' + version + '.cjs'; m.backend = { entry }; return entry; };
  const { svc, user, policyFile } = await setup(t, async () => {}, true);
  try {
    const zipDir = await mkdtemp(join(tmpdir(), 'mod-shell-zip-')); t.after(() => rm(zipDir, { recursive: true, force: true }));
    const makeZip = async (label, id, m, backend) => { const file = join(zipDir, label + '.2inmod'); await writeFile(file, storedZip({ [id + '/module.json']: JSON.stringify(m), [id + '/' + m.backend.entry]: backend })); return file; };
    const m1 = manifest('mod.kbd.installed', 'keyboard', [KEY3], g5({ [KEY3]: 'token-v1' })); uniqueBackend(m1, 'v1');
    const zip1 = await makeZip('v1', 'mod.kbd.installed', m1, source('1.0.0'));
    const legacy = join(zipDir, 'legacy.zip'); await writeFile(legacy, await readFile(zip1)); await assert.rejects(() => svc.installArchive(legacy, true), /仅支持 \.2inmod/);
    const before = await readFile(policyFile, 'utf8');
    const bogus = join(zipDir, 'bogus.2inmod'); await writeFile(bogus, 'not a package'); await assert.rejects(() => svc.installArchive(bogus, true));
    assert.equal(await readFile(policyFile, 'utf8'), before, 'failed extraction does not publish or mutate policy');
    const outcome = await svc.installArchive(zip1, false); assert.equal(outcome.needsConfirm, false); assert.equal(outcome.updated, false);
    const p1 = await readPolicy(policyFile); assert.equal(p1.generation, 2); assert.deepEqual(ids(p1), ['mod.kbd.installed']); assert.deepEqual(p1.modules[0].identification, g5({ [KEY3]: 'token-v1' }));
    assert.equal(byId(svc, 'mod.kbd.installed').source, 'user'); assert.equal(byId(svc, 'mod.kbd.installed').backendLoaded, true); assert.equal(await svc.invoke('mod.kbd.installed', 'version', []), '1.0.0');
    assert.equal(existsSync(join(user, 'modules', 'mod.kbd.installed', 'backend-v1.cjs')), true);
    const confirm = await svc.installArchive(zip1, false); assert.equal(confirm.needsConfirm, true); assert.deepEqual(await readPolicy(policyFile), p1);
    const m2 = manifest('mod.kbd.installed', 'keyboard', [KEY3], g5({ [KEY3]: 'token-v2' })); uniqueBackend(m2, 'v2'); m2.version = '2.0.0';
    const zip2 = await makeZip('v2', 'mod.kbd.installed', m2, source('2.0.0'));
    const update = await svc.installArchive(zip2, true); assert.equal(update.needsConfirm, false); assert.equal(update.updated, true);
    const p2 = await readPolicy(policyFile); assert.equal(p2.generation, 3); assert.deepEqual(p2.modules[0].identification, g5({ [KEY3]: 'token-v2' })); assert.equal(byId(svc, 'mod.kbd.installed').version, '2.0.0'); assert.equal(await svc.invoke('mod.kbd.installed', 'version', []), '2.0.0');
    // Update failure: valid zip with a missing declared backend must be rejected before replacing the working module.
    const bad = join(zipDir, 'bad.2inmod'); await writeFile(bad, storedZip({ 'x/module.json': JSON.stringify({ ...m1, version: '9.0.0', backend: { entry: 'missing.cjs' } }) }));
    await assert.rejects(() => svc.installArchive(bad, true), /后端入口文件不存在或路径不安全/);
    assert.equal(byId(svc, 'mod.kbd.installed').version, '2.0.0'); assert.equal(await svc.invoke('mod.kbd.installed', 'version', []), '2.0.0'); assert.deepEqual(await readPolicy(policyFile), p2);
    const removed = await svc.uninstallModule('mod.kbd.installed'); assert.equal(removed.length, 0); const p3 = await readPolicy(policyFile); assert.equal(p3.generation, 4); assert.deepEqual(p3.modules, []);
    assert.equal(existsSync(join(user, 'modules', 'mod.kbd.installed')), false); await assert.rejects(() => svc.uninstallModule('mod.kbd.installed'), /模块未找到/);
    // A bundled module with the same id is not user-uninstallable; uninstall only removed the user copy.
  } finally {}
});

test('multi-token family claim: disjoint token sets resolve the shared HID key; an overlapping token keeps both sides conflicted', async (t) => {
  const g5claims = { [KEY]: ['token-one', 'token-two'], [KEY2]: ['token-one', 'token-two'] };
  const { svc } = await setup(t, async ({ app }) => {
    await bundled(app, 'family-a', manifest('family-a', 'keyboard', [KEY, KEY2], g5(g5claims), null));
    await bundled(app, 'single-b', manifest('single-b', 'keyboard', [KEY, KEY2], g5({ [KEY]: 'token-three', [KEY2]: 'token-three' }), null));
    await bundled(app, 'overlap-c', manifest('overlap-c', 'keyboard', [KEY], g5({ [KEY]: ['token-two', 'token-four'] }), null));
    await bundled(app, 'legacy-d', manifest('legacy-d', 'keyboard', [KEY], undefined, null));
  });
  assert.equal(conflictsBidirectional(svc, 'family-a', 'single-b'), false, 'disjoint multi-token vs single-token resolves');
  assert.equal(conflictsBidirectional(svc, 'family-a', 'overlap-c'), true, 'an overlapping token cannot be separated');
  assert.equal(conflictsBidirectional(svc, 'family-a', 'legacy-d'), true, 'legacy undeclared still conflicts');
  assert.equal(conflictsBidirectional(svc, 'single-b', 'overlap-c'), false, 'disjoint token sets resolve');
});

test('multi-token declaration: duplicate token inside one key, empty token list and non-string entries invalidate the declaration', async (t) => {
  const { svc } = await setup(t, async ({ app }) => {
    await bundled(app, 'dup-a', manifest('dup-a', 'keyboard', [KEY], g5({ [KEY]: ['token-a', 'token-a'] }), null));
    await bundled(app, 'empty-b', manifest('empty-b', 'keyboard', [KEY], g5({ [KEY]: [] }), null));
    await bundled(app, 'bad-c', manifest('bad-c', 'keyboard', [KEY], g5({ [KEY]: ['token-a', 7] }), null));
    await bundled(app, 'good-d', manifest('good-d', 'keyboard', [KEY], g5({ [KEY]: ['token-x', 'token-y'] }), null));
  });
  // Invalid declarations conflict with a valid declaration and publish their raw values.
  for (const id of ['dup-a', 'empty-b', 'bad-c']) {
    assert.equal(conflictsBidirectional(svc, id, 'good-d'), true, id + ' stays conflicted');
  }
});

test('real bundled modules: Lingbao G5 merges four models into one module, publishes multi-token claims, and does not conflict with KS99 or K98Pro', async (t) => {
  const realModules = join(process.cwd(), '..', 'modules');
  const user = await mkdtemp(join(tmpdir(), 'mod-shell-real-'));
  const app = await mkdtemp(join(tmpdir(), 'mod-shell-real-app-'));
  const svc = new ModuleService(realModules, user);
  t.after(async () => { await svc.dispose(); await rm(user, { recursive: true, force: true }); await rm(app, { recursive: true, force: true }); });
  await svc.init();
  const list = svc.list();
  const g5 = list.find((m) => m.id === 'twoinhub.keyboard.lingbao.g5');
  assert.ok(g5, 'merged Lingbao G5 module discovered');
  for (const old of ['twoinhub.keyboard.lingbao.k75', 'twoinhub.keyboard.lingbao.k87', 'twoinhub.keyboard.lingbao.k98', 'twoinhub.keyboard.lingbao.mk75']) {
    assert.equal(list.some((m) => m.id === old), false, old + ' no longer exists as a separate module');
  }
  assert.ok(list.some((m) => m.id === 'twoinhub.keyboard.lingbao.k98pro'), 'K98Pro stays independent');
  assert.ok(list.some((m) => m.id === 'twoinhub.keyboard.redragon.ks99'), 'KS99 stays independent');
  // Per-model skins resolve for every supported model key.
  assert.deepEqual(Object.keys(g5.skinsByModel ?? {}).sort(), ['k75', 'k87', 'k98', 'mk75']);
  for (const key of ['k75', 'k87', 'k98', 'mk75']) {
    assert.ok(g5.skinsByModel[key].length >= 4, key + ' skins present');
    assert.ok(g5.skinsByModel[key][0].img.includes('twoinhub-module://'), key + ' skins are scheme URLs');
  }
  // Shell conflict logic: family declaration (4 tokens) vs KS99 single token is separable on shared keys.
  const ks99 = list.find((m) => m.id === 'twoinhub.keyboard.redragon.ks99');
  assert.deepEqual(g5.conflicts.flatMap((c) => c.relatedModuleIds).filter((id) => id === ks99.id), []);
  assert.deepEqual(ks99.conflicts.flatMap((c) => c.relatedModuleIds).filter((id) => id === g5.id), []);
  // Policy snapshot carries the raw multi-token declaration through unchanged.
  const policy = await svc.readCoordinationPolicy();
  const entry = policy.modules.find((m) => m.id === g5.id);
  assert.ok(entry && Array.isArray(entry.identification.claims['258A:010C']));
  assert.deepEqual([...entry.identification.claims['258A:010C']].sort(), ['0300000000c6', '030000000198', '030000000212', '030000000222']);
});
