// Virtual HID bench runner.
// Usage (from twoinhub/): npm run test:hid-virtual [target...]
// Default: all targets (currently s99). Windows-only; re-executes itself under
// the app's Electron runtime so Koffi/Win32 behavior matches the shipped app.
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const require = createRequire(import.meta.url)

const TARGETS = {
  s99: {
    entry: join(HERE, 'targets/s99.ts'),
    scenarios: join(HERE, 'scenarios/s99.mjs'),
  },
}

function targetArgs() {
  return process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
}

async function main() {
  if (process.platform !== 'win32') {
    console.log('[hid-virtual] Windows only; skipped.')
    return
  }
  const args = targetArgs()
  const inner = process.argv.includes('--inner')
  if (!inner) {
    const electronExe = join(ROOT, 'node_modules/electron/dist/electron.exe')
    if (existsSync(electronExe)) {
      const result = spawnSync(
        electronExe,
        [fileURLToPath(import.meta.url), '--inner', ...args],
        {
          cwd: ROOT,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          stdio: 'inherit',
          windowsHide: true,
        },
      )
      process.exit(result.status ?? 1)
    }
    console.warn('[hid-virtual] electron.exe not found; falling back to current Node runtime.')
  }

  process.env.TWOINHUB_APP_PATH = ROOT
  const selected = args.length > 0 ? args : Object.keys(TARGETS)
  for (const name of selected) {
    if (!TARGETS[name]) {
      throw new Error(`unknown target: ${name} (available: ${Object.keys(TARGETS).join(', ')})`)
    }
  }

  const { build } = await import('rolldown')
  const dist = mkdtempSync(join(tmpdir(), 'twoinhub-hid-virtual-'))
  let passed = 0
  let failed = 0
  try {
    for (const name of selected) {
      const target = TARGETS[name]
      await build({
        input: target.entry,
        cwd: ROOT,
        platform: 'node',
        external: [/^node:/],
        output: { format: 'cjs', file: join(dist, `${name}.cjs`), minify: false },
      })
    }

    const koffiVersion = createRequire(join(ROOT, 'package.json'))('koffi').version
    console.log(
      `[hid-virtual] Electron ${process.versions.electron ?? '(none)'} · Node ${process.version} · Koffi ${koffiVersion}`,
    )

    for (const name of selected) {
      const bundle = require(join(dist, `${name}.cjs`))
      const module = await import(pathToFileURL(TARGETS[name].scenarios).href)
      for (const scenario of module.scenarios) {
        const started = Date.now()
        try {
          await scenario.run({ target: bundle })
          passed++
          console.log(`  PASS ${scenario.name} (${Date.now() - started}ms)`)
        } catch (error) {
          failed++
          console.error(`  FAIL ${scenario.name} (${Date.now() - started}ms)`)
          console.error(error)
        }
      }
    }
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }

  console.log(`[hid-virtual] ${passed} passed, ${failed} failed`)
  if (failed > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error('[hid-virtual] fatal:', error)
  process.exitCode = 1
})
