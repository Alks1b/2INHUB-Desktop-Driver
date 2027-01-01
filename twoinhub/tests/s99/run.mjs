// Offline S99 tests: bundle the real TypeScript protocol/device/keymap sources to a
// temp CJS dir, then run node --test. Device tests stub HID. Only the Windows pipe
// test loads the separate native entry, without enumerating or opening hardware.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { build } from 'rolldown'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const dist = process.env.NODE_S99_DIST ?? mkdtempSync(join(tmpdir(), 'twoinhub-s99-test-'))
const ownDist = !process.env.NODE_S99_DIST

const hidStub = {
  name: 'stub-hid-native',
  resolveId(source, importer) {
    if (source.includes('kit/node/hid-native')) return '\0hid-native-stub'
    return null
  },
  load(id) {
    if (id !== '\0hid-native-stub') return null
    return `
      export const enumerateHidInterfaces = () => []
      export const hidIdentityHash = (s) => 'TESTHASH'
      export class HidConnection {
        constructor(info) { this.info = info }
        write() { return Promise.resolve() }
        read() { return Promise.resolve(0) }
        close() {}
      }
    `
  },
}

try {
  const entries = [
    { name: 's99-protocol', entry: 'module-src/keyboard-s99/main/node/s99-protocol.ts' },
    { name: 's99-keymap', entry: 'module-src/keyboard-s99/main/node/s99-keymap.ts' },
    { name: 's99-device', entry: 'module-src/keyboard-s99/main/node/s99-device.ts' },
  ]
  const args = process.argv.slice(2)
  if (process.platform === 'win32' && args.some(arg => arg.endsWith('hid-native.test.mjs'))) {
    entries.push(
      { name: 'hid-native', entry: 'module-src/kit/node/hid-native.ts' },
      { name: 'sinowealth-g5-protocol', entry: 'module-src/kit/node/sinowealth-g5-protocol.ts' },
    )
  }
  for (const { name, entry } of entries) {
    await build({
      input: join(root, entry),
      cwd: root,
      platform: 'node',
      external: [/^node:/],
      plugins: name === 'hid-native' ? [] : [hidStub],
      output: { format: 'cjs', file: join(dist, name + '.cjs'), minify: false },
    })
  }
  if (args.length === 0) throw new Error('pass at least one test file')
  const capturePath = process.env.S99_CAPTURE_JSON ?? 'D:/2In HUB/_work/vgn_hid_capture/capture.json'
  const t = spawnSync(process.execPath, ['--test', ...args], {
    cwd: root,
    env: { ...process.env, NODE_S99_DIST: dist, S99_CAPTURE_JSON: capturePath },
    encoding: 'utf8',
  })
  if (t.error) throw t.error
  process.stdout.write(t.stdout ?? '')
  process.stderr.write(t.stderr ?? '')
  process.exitCode = t.status ?? 1
} finally {
  if (ownDist) rmSync(dist, { recursive: true, force: true })
}
