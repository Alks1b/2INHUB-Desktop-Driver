import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { build } from 'rolldown'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const dist = process.env.NODE_X1_TEST_DIST ?? mkdtempSync(join(tmpdir(), 'twoinhub-x1-test-'))
const ownDist = !process.env.NODE_X1_TEST_DIST

try {
  await build({
    input: {
      'x1-protocol': join(root, 'module-src/mouse-xiaomi-x1/main/node/x1-protocol.ts'),
      'x1-device': join(root, 'module-src/mouse-xiaomi-x1/main/node/x1-device.ts'),
      bindings: join(root, 'module-src/mouse-xiaomi-x1/shared/bindings.ts'),
      config: join(root, 'module-src/mouse-xiaomi-x1/shared/config.ts'),
      macros: join(root, 'module-src/mouse-xiaomi-x1/shared/macros.ts'),
      'mock-transport': join(root, 'module-src/mouse-xiaomi-x1/main/transport/mock-transport.ts'),
      'config-store': join(root, 'module-src/mouse-xiaomi-x1/main/config-store.ts'),
      'dpi-change-watcher': join(root, 'module-src/mouse-xiaomi-x1/main/node/dpi-change-watcher.ts'),
    },
    platform: 'node',
    external: [/^node:/],
    output: { dir: dist, format: 'cjs', entryFileNames: '[name].cjs', chunkFileNames: 'chunks/[name]-[hash].cjs', exports: 'named', codeSplitting: true },
  })

  const args = process.argv.slice(2)
  const testFiles = args.length
    ? args
    : readdirSync(here).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join(here, f))
  const res = spawnSync(process.execPath, ['--test', ...testFiles], {
    stdio: 'inherit',
    env: { ...process.env, X1_TEST_DIST: dist },
  })
  process.exitCode = res.status ?? 1
} finally {
  if (ownDist) rmSync(dist, { recursive: true, force: true })
}
