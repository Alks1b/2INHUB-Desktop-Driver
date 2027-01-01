import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'

import { app, utilityProcess } from 'electron'

/**
 * Adapts an Electron utilityProcess to the ChildProcessWithoutNullStreams-like
 * surface expected by NodeHostTransport. Requests go over postMessage as newline
 * JSON strings, replies/events come back on the utility stdout stream.
 */
/** Generic environment for a module's own Node host; no device kind or module-id rules here. */
export interface NodeHostLinkOptions {
  /** Extra environment values (undefined entries are omitted); merged after the parent environment. */
  env?: Record<string, string | undefined>
}

export function createNodeHostLink(hostPath: string, options: NodeHostLinkOptions = {}): unknown {
  const runtimeProcess = Reflect.get(globalThis, 'process') as
    | { env?: Record<string, string | undefined> }
    | undefined
  const parentEnv = runtimeProcess?.env ?? {}
  const extraEnv: Record<string, string> = {}
  for (const [name, value] of Object.entries(options.env ?? {})) if (value !== undefined) extraEnv[name] = value
  const proc = utilityProcess.fork(hostPath, [], {
    serviceName: '2InHub HID Host',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...parentEnv,
      ...extraEnv,
      // hid-host.cjs lives under modules/<id>/backend, outside app.asar; tell it where
      // the app package lives so native deps resolve from app.asar/node_modules.
      TWOINHUB_APP_PATH: app.getAppPath(),
      NODE_PATH: [parentEnv['NODE_PATH'], join(app.getAppPath(), 'node_modules')]
        .filter(Boolean)
        .join(';'),
    },
  })

  const emitter = new EventEmitter() as EventEmitter & {
    stdin: { write(chunk: unknown): boolean; end(): void }
    stdout: PassThrough
    stderr: NodeJS.ReadableStream
    killed: boolean
    kill(): boolean
    pid?: number
  }

  const fakeStdout = new PassThrough()
  const fakeStderr = proc.stderr ?? new PassThrough()
  emitter.stdout = fakeStdout
  emitter.stderr = fakeStderr
  emitter.killed = false
  emitter.pid = proc.pid

  let inputBuffer = ''
  emitter.stdin = {
    write(chunk: unknown): boolean {
      const text =
        typeof chunk === 'string'
          ? chunk
          : Buffer.isBuffer(chunk)
            ? chunk.toString('utf8')
            : String(chunk)
      inputBuffer += text
      let index = inputBuffer.indexOf('\n')
      while (index >= 0) {
        const line = inputBuffer.slice(0, index)
        inputBuffer = inputBuffer.slice(index + 1)
        if (line.trim()) proc.postMessage({ type: 'line', line })
        index = inputBuffer.indexOf('\n')
      }
      return true
    },
    end(): void {
      if (inputBuffer.trim()) {
        proc.postMessage({ type: 'line', line: inputBuffer })
        inputBuffer = ''
      }
      proc.postMessage({ type: 'shutdown' })
    },
  }
  emitter.kill = (): boolean => {
    if (emitter.killed) return true
    emitter.killed = true
    try {
      proc.kill()
    } catch {
      // ignore
    }
    return true
  }

  proc.on('message', (message: unknown) => {
    const data = message as { type?: string; line?: string } | string | undefined
    if (typeof data === 'string') {
      fakeStdout.write(`${data}\n`)
      return
    }
    if (data && data.type === 'out' && typeof data.line === 'string') {
      fakeStdout.write(`${data.line}\n`)
    }
  })
  proc.on('error', (type: string, location: string, report: string) => {
    const error = new Error(`HID host fatal error: ${type} at ${location}\n${report}`)
    emitter.emit('error', error)
  })
  proc.on('exit', (code: number) => {
    emitter.killed = true
    fakeStdout.end()
    emitter.emit('exit', code, null)
  })
  return emitter
}
