// Builds test-only CJS bundles into the OS temp directory; never touches _work or real HID.
// G5 bundles alias ./hid-native to a fake that throws on every native call; no DLL is loaded.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'rolldown';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = process.env.IDENTITY_DIST ?? mkdtempSync(join(tmpdir(), 'twoinhub-identity-test-'));
const owned = !process.env.IDENTITY_DIST;
const g5Native = join(dirname(fileURLToPath(import.meta.url)), 'hid-native.fake.cjs');
const fakeHooks = join(dirname(fileURLToPath(import.meta.url)), 'input-hooks.fake.cjs');
const entries = {
  'device-identity': 'module-src/kit/shared/device-identity.ts',
  'device-identity-runtime': 'module-src/kit/node/device-identity-runtime.ts',
  'sinowealth-g5-identity': 'module-src/kit/node/sinowealth-g5-identity.ts',
  'sinowealth-g5-protocol': 'module-src/kit/node/sinowealth-g5-protocol.ts',
  'sinowealth-g5-device': 'module-src/kit/node/sinowealth-g5-device.ts',
  'sinowealth-g5-host': 'module-src/kit/node/sinowealth-g5-host.ts',
  'sinowealth-g5-entry': 'module-src/kit/node/sinowealth-g5-entry.ts',
  'module-service': 'src/main/services/module-service.ts',
};
try {
  for (const [name, entry] of Object.entries(entries)) {
    await build({
      input: join(root, entry),
      cwd: root,
      platform: 'node',
      external: [/^node:/],
      plugins: name === 'module-service' ? [{
        name: 'offline-shell-deps',
        resolveId(source) {
          if (source === 'electron') return join(root, 'tests/device-identity/fake-electron.cjs');
          if (source === '@shared/ipc') return join(root, 'src/shared/ipc.ts');
          if (source === '@shared/module') return join(root, 'src/shared/module.ts');
          // Native HID loader is never executed by these tests; keep it external so the offline
          // bundle never tries to parse the Windows .node binary.
          if (source === 'koffi' || source === '@koromix/koffi-win32-x64') return { id: source, external: true };
          return null;
        },
      }] : name.startsWith('sinowealth-g5-') ? [{
        name: 'fake-native',
        // input-hooks/audio-capture load koffi through node-module; never load any native library in tests.
        resolveId(source, importer) {
          if (!importer || !importer.replace(/\\/g, '/').endsWith('.ts')) return null;
          if (source === './hid-native' || source === './node-module') return g5Native;
          if (source === './input-hooks') return fakeHooks;
          return null;
        },
      }] : [],
      output: { format: 'cjs', file: join(dist, name + '.cjs') },
    });
  }
  const t = spawnSync(process.execPath, ['--test', ...process.argv.slice(2)], { cwd: root, env: { ...process.env, IDENTITY_DIST: dist, SYNTHETIC_IDENTITY_RUNTIME: join(dist, 'device-identity-runtime.cjs') }, encoding: 'utf8' });
  process.stdout.write(t.stdout); process.stderr.write(t.stderr); process.exitCode = t.status ?? 1;
} finally { if (owned) rmSync(dist, { recursive: true, force: true }); }