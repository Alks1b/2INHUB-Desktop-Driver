/**
 * Persistent main-process log for troubleshooting.
 *
 * Mirrors every console.log/info/warn/error to <dataDir>/logs/2inhub-YYYY-MM-DD.log.
 * Writes are batched (timer/flush) so HID host stderr bursts or renderer events never
 * block the Electron main process with one synchronous disk write per line.
 * This is independent of the diagnostics module so it starts before modules load.
 */
import { appendFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MAX_LOG_BYTES = 8 * 1024 * 1024
const MAX_LINE_CHARS = 4000
const FLUSH_DELAY_MS = 120
const FLUSH_BATCH_LINES = 60

type ConsoleKey = 'log' | 'info' | 'warn' | 'error'

let installed = false
let logDir: string | null = null
let pending: string[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
let originals: Record<ConsoleKey, (...args: unknown[]) => void> | null = null

function dayStamp(date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function formatArg(arg: unknown): string {
  if (typeof arg === 'string') return arg
  if (arg instanceof Error) return arg.stack || arg.message
  try {
    return JSON.stringify(arg)
  } catch {
    return String(arg)
  }
}

function formatLine(level: ConsoleKey, args: unknown[]): string {
  const text = args.map(formatArg).join(' ')
  const clipped = text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text
  return `${new Date().toISOString()} [main:${level}] ${clipped}\n`
}

function flush(): void {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (pending.length === 0) return
  const lines = pending
  pending = []
  if (!logDir) return
  try {
    const file = join(logDir, `2inhub-${dayStamp()}.log`)
    if (existsSync(file) && statSync(file).size >= MAX_LOG_BYTES) return
    appendFileSync(file, lines.join(''), 'utf8')
  } catch {
    // logging must never break the app
  }
}

function enqueue(level: ConsoleKey, args: unknown[]): void {
  pending.push(formatLine(level, args))
  if (pending.length >= FLUSH_BATCH_LINES) {
    flush()
    return
  }
  if (!flushTimer) {
    flushTimer = setTimeout(flush, FLUSH_DELAY_MS)
    flushTimer.unref?.()
  }
}

/** Install once at main-process startup; returns the log directory (or null on failure). */
export function installGlobalLogger(dataDir: string): string | null {
  const nextDir = join(dataDir, 'logs')
  if (installed && logDir === nextDir) return logDir
  try {
    mkdirSync(nextDir, { recursive: true })
  } catch {
    // Keep the previous binding if the new directory is unusable.
    return installed ? logDir : null
  }
  if (installed) {
    // prepareDataDir may fall back from a read-only portable dir to app userData;
    // rebind the already-installed logger to the actual data directory.
    logDir = nextDir
    return logDir
  }
  logDir = nextDir
  installed = true
  originals = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  }
  const wrap =
    (key: ConsoleKey): ((...args: unknown[]) => void) =>
    (...args: unknown[]) => {
      try {
        enqueue(key, args)
      } catch {
        // never let logging break console output
      }
      originals?.[key](...args)
    }
  console.log = wrap('log')
  console.info = wrap('info')
  console.warn = wrap('warn')
  console.error = wrap('error')
  return logDir
}

export function getGlobalLogDir(): string | null {
  return logDir
}

export function flushGlobalLog(): void {
  flush()
}
