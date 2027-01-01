// Family module (merged Lingbao G5) model resolution tests:
// one module declares four PSD tokens; the verified token selects the model,
// unverified/unknown claims fail closed rather than guessing a model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const dist = process.env.IDENTITY_DIST;
const { G5Host } = require(join(dist, 'sinowealth-g5-host.cjs'));
const { G5Device } = require(join(dist, 'sinowealth-g5-device.cjs'));
const entry = require(join(dist, 'sinowealth-g5-entry.cjs'));
const fastTiming = { preSetMs: 0, postSetMs: 0, pollTimeoutMs: 2, pingTimeoutMs: 20, replyTimeoutMs: 20 };
const K75_PSD = [3, 0, 0, 0, 2, 34];
const K87_PSD = [3, 0, 0, 0, 1, 152];
const K98_PSD = [3, 0, 0, 0, 2, 18];
const MK75_PSD = [3, 0, 0, 0, 0, 198];

function iface({ vid = 0x258a, pid = 0x010c, wireless = false, path = wireless ? '\\?\\hid#fam-wireless' : '\\?\\hid#fam-wired' } = {}) {
  return wireless
    ? { path, vendorId: vid, productId: pid, usagePage: 0xff02, usage: 2, inputReportLength: 20, outputReportLength: 20, featureReportLength: 0, productString: 'fake', manufacturer: 'fake', serialNumber: null }
    : { path, vendorId: vid, productId: pid, usagePage: 0xff00, usage: 1, inputReportLength: 0, outputReportLength: 0, featureReportLength: 520, productString: 'fake', manufacturer: 'fake', serialNumber: null };
}
function wiredReply(psd) { const r = new Uint8Array(520); r.set([6, 0x82, 1, 0, 1, 0, 6, 0]); r.set(psd, 8); return r; }
function modelSpec(id, displayName, psd) {
  return { id, displayName, wiredVid: 0x258a, wiredPid: 0x010c, wirelessVid: 0x3554, wirelessPid: 0xfa09, layoutWidth: 16, layoutHeight: 6, ledCount: 126, psd, keys: [{ label: 'Esc', x: 0, y: 0, w: 1, h: 1, ledIndex: 0, hidUsage: 41 }] };
}
const models = [
  modelSpec('lingbao-k75', 'K75', K75_PSD),
  modelSpec('lingbao-k87', 'K87', K87_PSD),
  modelSpec('lingbao-k98', 'K98', K98_PSD),
  modelSpec('lingbao-mk75', 'MK75', MK75_PSD),
];
const manifest = {
  id: 'twoinhub.keyboard.lingbao.g5', kind: 'keyboard', enabled: true,
  hidFilters: [{ vendorId: '0x258A', productId: '0x010C' }, { vendorId: '0x3554', productId: '0xFA09' }],
  identification: {
    scheme: 'sinowealth-g5-psd.v1',
    claims: {
      '258A:010C': ['030000000222', '030000000198', '030000000212', '0300000000c6'],
      '3554:FA09': ['030000000222', '030000000198', '030000000212', '0300000000c6'],
    },
  },
};

test('family host selects the model from the verified PSD token (all four models)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g5-family-'));
  try {
    for (const [psd, expectedId] of [[K75_PSD, 'lingbao-k75'], [K87_PSD, 'lingbao-k87'], [K98_PSD, 'lingbao-k98'], [MK75_PSD, 'lingbao-mk75']]) {
      const opened = [];
      const open = async (i) => {
        opened.push(i.path);
        return { setFeature: async () => {}, getFeature: async () => wiredReply(psd), write: async () => {}, read: async () => 0, close() {} };
      };
      const h = new G5Host({
        models, manifest, emitEvent: () => {}, log: () => {},
        deps: { enumerate: () => [iface({ path: `\\?\\hid#fam-${expectedId}` })], open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: join(dir, 'device-coordination') }, log: () => {} },
      });
      try {
        await h.start();
        assert.equal(h.devices.length, 1, expectedId + ' claimed');
        assert.equal(h.devices[0].model.id, expectedId, 'model resolved from PSD');
        assert.equal(h.devices[0].snapshot().model, expectedId, 'snapshot reports resolved model');
        assert.equal(h.identityDiagnostics().claimed[0].verification, 'verified');
      } finally {
        await h.dispose();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('family host fails closed for an unknown PSD token (never guesses a model)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g5-family-unknown-'));
  try {
    let closed = 0;
    const open = async () => ({ setFeature: async () => {}, getFeature: async () => wiredReply([3, 0, 0, 0, 9, 99]), write: async () => {}, read: async () => 0, close() { closed++; } });
    const h = new G5Host({
      models, manifest, emitEvent: () => {}, log: () => {},
      deps: { enumerate: () => [iface({ path: '\\?\\hid#fam-unknown' })], open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: join(dir, 'device-coordination') }, log: () => {} },
    });
    try {
      await h.start();
      // The runtime rejects an unrecognised PSD as a mismatch (it is not in declared tokens).
      assert.equal(h.devices.length, 0, 'unknown PSD creates no owner');
      assert.equal(closed, 1, 'probe connection closed');
    } finally {
      await h.dispose();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('family host refuses a token declared elsewhere but unmatched to a model (runtime mismatch)', async () => {
  // All four declared tokens are mirrored in module.json; a module.json that omits
  // one model's token must not let that model be claimed, and host maps tokens 1:1.
  const dir = await mkdtemp(join(tmpdir(), 'g5-family-nomodel-'));
  try {
    const partialModels = models.filter((m) => m.id !== 'lingbao-mk75');
    const open = async () => ({ setFeature: async () => {}, getFeature: async () => wiredReply(MK75_PSD), write: async () => {}, read: async () => 0, close() {} });
    const h = new G5Host({
      models: partialModels, manifest, emitEvent: () => {}, log: () => {},
      deps: { enumerate: () => [iface({ path: '\\?\\hid#fam-nomodel' })], open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: join(dir, 'device-coordination') }, log: () => {} },
    });
    try {
      await h.start();
      assert.equal(h.devices.length, 0, 'PSD token with no loaded model is rejected, not guessed as first model');
    } finally {
      await h.dispose();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('family host never claims an unverified (unknown) fallback across multiple models', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g5-family-fallback-'));
  try {
    const policyDir = join(dir, 'device-coordination');
    await mkdir(policyDir, { recursive: true });
    const own = { id: manifest.id, hidKeys: ['258A:010C', '3554:FA09'], identification: manifest.identification };
    // Sole-enabled policy: single-model modules would accept an unknown PSD as a
    // policy fallback. A family module must NOT, because the model is ambiguous.
    await writeFile(join(policyDir, 'policy.json'), JSON.stringify({ version: 1, generation: 1, modules: [own] }));
    let closed = 0;
    const open = async () => ({ setFeature: async () => {}, getFeature: async () => wiredReply([0, 0, 0, 0, 0, 0]), write: async () => {}, read: async () => 0, close() { closed++; } });
    const h = new G5Host({
      models, manifest, emitEvent: () => {}, log: () => {},
      deps: { enumerate: () => [iface({ path: '\\?\\hid#fam-fallback' })], open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: policyDir }, log: () => {} },
    });
    try {
      await h.start();
      assert.equal(h.devices.length, 0, 'family module refuses ambiguous unverified fallback');
      assert.equal(h.identityDiagnostics().claimed.length, 0);
    } finally {
      await h.dispose();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('family host selects the model from a wireless 0x05 PSD reply (default real-dongle layout)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'g5-family-wl-'));
  try {
    for (const [psd, expectedId] of [[K75_PSD, 'lingbao-k75'], [K87_PSD, 'lingbao-k87'], [K98_PSD, 'lingbao-k98'], [MK75_PSD, 'lingbao-mk75']]) {
      // Real 258A:0150 dongle replies (2026-12-29): ping echoes with a valid sum,
      // the 0x05 reply carries the 6 PSD bytes at offset 5 and leaves byte 19 at 0.
      const ping = new Uint8Array([0x13, 0x07, 0x01, 0x00, 0x01, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      let sum = 0; for (let i = 0; i < 19; i++) sum += ping[i]; ping[19] = sum & 0xff;
      const reply = new Uint8Array(20);
      reply[0] = 0x13; reply[1] = 0x05; reply[2] = 1; reply[3] = 0; reply[4] = 6; reply.set(psd, 5);
      const reads = [];
      const open = async () => ({
        setFeature: async () => { throw new Error('wireless must never use feature reports') },
        getFeature: async () => { throw new Error('wireless must never use feature reports') },
        write: async (frame) => {
          if (frame[0] !== 0x13) throw new Error('unexpected report id');
          if (frame[1] === 7) reads.push(ping);
          if (frame[1] === 5) reads.push(reply);
        },
        read: async (buffer) => {
          const n = reads.shift();
          if (!n) return 0;
          buffer.set(n.subarray(0, Math.min(n.length, buffer.length)));
          return n.length;
        },
        close() {},
      });
      const h = new G5Host({
        models, manifest, emitEvent: () => {}, log: () => {},
        deps: { enumerate: () => [iface({ wireless: true, vid: 0x3554, pid: 0xfa09, path: `\\?\\hid#fam-wl-${expectedId}` })], open, adapterOptions: { timing: fastTiming }, coordinatorOptions: { directory: join(dir, 'device-coordination') }, log: () => {} },
      });
      try {
        await h.start();
        assert.equal(h.devices.length, 1, expectedId + ' wireless claimed');
        assert.equal(h.devices[0].connection, 'wireless');
        assert.equal(h.devices[0].model.id, expectedId, 'model resolved from wireless PSD');
        assert.equal(h.identityDiagnostics().claimed[0].verification, 'verified');
      } finally {
        await h.dispose();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('family candidate selection merges one wired + one wireless interface into a single unit', () => {
  const wired = iface({ path: '\\?\\hid#unit-wired' });
  const wireless = iface({ wireless: true, vid: 0x3554, pid: 0xfa09, path: '\\?\\hid#unit-wireless' });
  const candidates = G5Device.selectFamilyCandidates(models, [wired, wireless]);
  assert.equal(candidates.length, 1, 'wired + wireless of the same unit collapse to one candidate');
  assert.equal(candidates[0].wireless, false, 'wired preferred over wireless');
  const twoWired = G5Device.selectFamilyCandidates(models, [wired, iface({ path: '\\?\\hid#unit-wired-2' })]);
  assert.equal(twoWired.length, 2, 'two wired units stay distinct');
});

test('merged module manifest declaration matches family token set and is valid for shell parsing', async () => {
  const repo = join(process.cwd(), '..', 'modules');
  const manifestFile = join(repo, 'Lingbao-G5-0.1.0', 'module.json');
  const m = entry.loadG5Manifest(manifestFile);
  assert.equal(m.id, 'twoinhub.keyboard.lingbao.g5');
  assert.equal(m.enabled, true);
  assert.equal(m.kind, 'keyboard');
  for (const key of ['258A:010C', '3554:FA09']) {
    const tokens = m.identification.claims[key];
    assert.ok(Array.isArray(tokens) && tokens.length === 4, key + ' declares 4 PSD tokens');
    assert.deepEqual([...new Set(tokens)].sort(), ['0300000000c6', '030000000198', '030000000212', '030000000222']);
  }
});
