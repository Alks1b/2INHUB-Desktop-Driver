// Rebuild ONLY the keyboard module Node backends (each package's own Vite main config:
// Lingbao-K98Pro, VGN-S99, Redragon-KS99, Lingbao-G5, Lingbao-K108Pro).
// No electron-vite shell, UI/frontend build, or real HID host execution.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const cli = join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const modules = ['keyboard-k98pro', 'keyboard-s99', 'keyboard-ks99', 'keyboard-lingbao-g5', 'keyboard-k108pro']
for (const dir of modules) {
  const config = join(root, 'module-src', dir, 'vite.main.config.ts')
  if (!existsSync(config)) throw new Error(`missing keyboard main build config: ${config}`)
  const result = spawnSync(process.execPath, [cli, 'build', '--config', config], { cwd: root, stdio: 'inherit', env: process.env })
  if (result.error) throw result.error
  if (result.status !== 0) { process.exitCode = result.status ?? 1; break }
}
