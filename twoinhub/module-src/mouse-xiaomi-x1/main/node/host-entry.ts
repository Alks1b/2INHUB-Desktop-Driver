import { X1Host } from './x1-host'

type Json = Record<string, unknown>

interface ParentPortLike {
  on(event: 'message', listener: (event: { data: unknown }) => void): void
  postMessage(message: unknown): void
}

/**
 * Self-contained JSON-lines utilityProcess entry for `hid-host.cjs` (no model file needed).
 * Speaks the exact same message framing as kit's `runJsonLineHost` + `createNodeHostLink`.
 */
const emit = (event: string, payload: Json): void => {
  const line = event === '__reply' ? JSON.stringify(payload) : JSON.stringify({ event, payload })
  sendOut(line)
}

function sendOut(line: string): void {
  const parentPort = (process as unknown as { parentPort?: { postMessage(m: unknown): void } }).parentPort
  if (parentPort && typeof parentPort.postMessage === 'function') {
    parentPort.postMessage({ type: 'out', line })
    return
  }
  process.stdout.write(`${line}\n`)
}

const host = new X1Host(emit)
let queue: Promise<unknown> = Promise.resolve()
let shuttingDown = false

function handleLine(line: string): void {
  const trimmed = line.trim()
  if (!trimmed) return
  queue = queue
    .then(async () => {
      let parsed: unknown
      try {
        parsed = JSON.parse(trimmed)
      } catch {
        return
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
      const root = parsed as Json
      const id = typeof root.id === 'number' ? root.id : null
      try {
        const reply = await host.executeCommand(root)
        if (reply && id !== null) emit('__reply', { id, ...reply })
      } catch (error) {
        if (id !== null) {
          emit('__reply', {
            id,
            ok: false,
            message: error instanceof Error ? error.message : String(error),
          })
        }
      }
    })
    .catch(() => undefined)
}

function shutdown(): void {
  if (shuttingDown) return
  shuttingDown = true
  const force = setTimeout(() => process.exit(0), 3000)
  force.unref?.()
  void host
    .dispose()
    .catch(() => undefined)
    .finally(() => {
      clearTimeout(force)
      process.exit(0)
    })
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort
if (parentPort && typeof parentPort.on === 'function') {
  parentPort.on('message', (event) => {
    const data = event?.data as { type?: string; line?: string } | string | undefined
    if (typeof data === 'string') handleLine(data)
    else if (data?.type === 'shutdown') shutdown()
    else if (data?.type === 'line' && typeof data.line === 'string') handleLine(data.line)
  })
} else {
  let buffer = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk: string) => {
    buffer += chunk
    let idx = buffer.indexOf('\n')
    while (idx >= 0) {
      handleLine(buffer.slice(0, idx))
      buffer = buffer.slice(idx + 1)
      idx = buffer.indexOf('\n')
    }
  })
  process.stdin.on('end', shutdown)
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

void host.start().catch((error) => {
  console.error(`[x1-host] start failed: ${error instanceof Error ? error.message : String(error)}`)
})
