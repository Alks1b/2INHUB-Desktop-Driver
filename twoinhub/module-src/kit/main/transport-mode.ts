/** Explicit keyboard transport selection. It never falls back to another transport. */
import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'

export type KeyboardTransportMode = 'node' | 'mock'

/** An explicitly supplied variable wins, even when invalid; blank values are unset. */
export function selectKeyboardTransport(env: Readonly<Record<string, string | undefined>>): KeyboardTransportMode {
  const raw = env['TWOINHUB_TRANSPORT']?.trim() || env['BECODING_TRANSPORT']?.trim() || 'node'
  const mode = raw.toLowerCase()
  if (mode === 'node' || mode === 'mock') return mode
  throw new Error(`不支持的键盘传输模式：${raw}（只支持 node 或 mock）`)
}

/** The Node HID host always sits at this fixed path inside the module's own directory. */
export function nodeKeyboardHostPath(moduleDir: string): string {
  if (typeof moduleDir !== 'string' || !moduleDir.trim()) throw new Error('键盘模块目录未配置')
  return join(resolve(moduleDir), 'backend', 'hid-host.cjs')
}

/** Resolve this module's host, rejecting missing or non-regular files before activation. */
export function requireNodeKeyboardHost(moduleDir: string): string {
  const hostPath = nodeKeyboardHostPath(moduleDir)
  let isFile = false
  try { isFile = statSync(hostPath).isFile() } catch { /* reported below */ }
  if (!isFile) throw new Error(`Keyboard Node HID host not found or not a regular file: ${hostPath}`)
  return hostPath
}
