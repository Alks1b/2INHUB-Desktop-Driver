// Reusable Windows named-pipe fake HID transport.
// It exposes a real HidConnection-shaped object whose ReadFile/WriteFile calls
// go through the production OVERLAPPED + Koffi paths, without opening HID hardware.
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(join(APP_ROOT, 'package.json'))

const koffi = require('koffi')
const kernel = koffi.load('kernel32.dll')
const CreateFileW = kernel.func(
  'void * __stdcall CreateFileW(str16,uint32,uint32,void *,uint32,uint32,void *)',
)
const GENERIC_READ = 0x80000000
const GENERIC_WRITE = 0x40000000
const FILE_SHARE_READ_WRITE = 3
const OPEN_EXISTING = 3
const FILE_FLAG_OVERLAPPED = 0x40000000
const INVALID_HANDLE = 0xffffffffffffffffn

let pipeSeq = 0

function openPipe(name, access) {
  const handle = CreateFileW(name, access, FILE_SHARE_READ_WRITE, null, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, null)
  if (!handle || koffi.address(handle) === INVALID_HANDLE) {
    throw new Error(`Virtual HID could not open local pipe: ${name}`)
  }
  return handle
}

async function closeServer(server, peers) {
  for (const peer of peers) {
    try {
      peer.destroy()
    } catch {
      // ignore
    }
  }
  await new Promise((resolveClose) => {
    try {
      server.close(() => resolveClose())
    } catch {
      resolveClose()
    }
  })
}

/**
 * Virtual HID over two local named pipes:
 *  - write pipe: the code under test writes reports; onPacket(report) fires per report.
 *  - read pipe: call sendReport(bytes, delayMs) to deliver a reply to the code under test.
 *
 * The pipe is a byte stream, so incoming writes are framed into reportSize chunks.
 */
export class VirtualHid {
  static async create({ reportSize = 64, writeTimeoutMs = 1500 } = {}) {
    const id = `${process.pid}-${Date.now()}-${++pipeSeq}`
    const readPipe = `\\\\.\\pipe\\twoinhub-hid-read-${id}`
    const writePipe = `\\\\.\\pipe\\twoinhub-hid-write-${id}`
    const readServer = net.createServer()
    const writeServer = net.createServer()
    readServer.listen(readPipe)
    writeServer.listen(writePipe)
    await Promise.all([once(readServer, 'listening'), once(writeServer, 'listening')])

    const readConnected = once(readServer, 'connection')
    const readHandle = openPipe(readPipe, GENERIC_READ)
    const [readPeer] = await readConnected
    const writeConnected = once(writeServer, 'connection')
    const writeHandle = openPipe(writePipe, GENERIC_WRITE)
    const [writePeer] = await writeConnected

    return new VirtualHid({
      id,
      readServer,
      writeServer,
      readPeer,
      writePeer,
      readHandle,
      writeHandle,
      reportSize,
      writeTimeoutMs,
    })
  }

  constructor(options) {
    Object.assign(this, options)
    this.receivedReports = []
    this.onPacket = null
    this.connection = null
    this.closed = false
    this.rx = Buffer.alloc(0)

    // Framing: a real WriteFile splits/coalesces bytes at pipe level; reassemble reports.
    this.writePeer.on('data', (chunk) => {
      this.rx = Buffer.concat([this.rx, chunk])
      while (this.rx.length >= this.reportSize) {
        const report = new Uint8Array(this.rx.subarray(0, this.reportSize))
        this.rx = this.rx.subarray(this.reportSize)
        this.receivedReports.push(report)
        try {
          this.onPacket?.(report)
        } catch (error) {
          // Keep the pipe alive; scenarios observe failures via assertions.
          console.error('[hid-virtual] packet handler threw:', error)
        }
      }
    })
  }

  /** Deliver one native report to the code under test's read handle. */
  sendReport(bytes, delayMs = 0) {
    if (this.closed) return
    const report = Buffer.from(bytes)
    if (delayMs > 0) {
      setTimeout(() => {
        if (!this.closed) this.readPeer.write(report)
      }, delayMs)
    } else {
      this.readPeer.write(report)
    }
  }

  /** Build a real HidConnection object backed by this virtual transport. */
  createConnection(HidConnectionClass) {
    const connection = Object.assign(Object.create(HidConnectionClass.prototype), {
      info: {
        inputReportLength: this.reportSize,
        outputReportLength: this.reportSize,
        path: `virtual-hid://${this.id}`,
      },
      readHandle: this.readHandle,
      writeHandle: this.writeHandle,
      canWrite: true,
      closed: false,
      broken: false,
      writeTimeoutMs: this.writeTimeoutMs,
      readQueue: Promise.resolve(),
      controlQueue: Promise.resolve(),
    })
    this.connection = connection
    return connection
  }

  resetReceived() {
    this.receivedReports.length = 0
  }

  async close() {
    if (this.closed) return
    this.closed = true
    try {
      this.connection?.close()
    } catch {
      // ignore
    }
    // Let HidConnection close its overlapped handles after its queues settle.
    await delay(60)
    await Promise.all([
      closeServer(this.readServer, [this.readPeer]),
      closeServer(this.writeServer, [this.writePeer]),
    ])
  }
}
