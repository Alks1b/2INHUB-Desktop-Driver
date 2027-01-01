import { readdir, readFile, stat } from 'node:fs/promises'

import { writeFileAtomic } from './atomic-write'
import { basename, join } from 'node:path'

const MAX_LOG_FILE_BYTES = 4 * 1024 * 1024
const MAX_TOTAL_LOG_BYTES = 20 * 1024 * 1024
const MAX_LOG_FILES = 24

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }
  return table
})()

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f)
  const day =
    (((date.getFullYear() - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f)
  return { time, date: day }
}

export interface ZipEntryInput {
  name: string
  data: Buffer
}

/** Minimal standard ZIP writer (stored entries, UTF-8 names) for diagnostic snapshots. */
export function createZip(entries: ZipEntryInput[]): Buffer {
  const now = dosDateTime(new Date())
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8')
    const data = entry.data
    const crc = crc32(data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(now.time, 10)
    local.writeUInt16LE(now.date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(now.time, 12)
    central.writeUInt16LE(now.date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)

    offset += local.length + name.length + data.length
  }

  const centralBuffer = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralBuffer.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)

  return Buffer.concat([...locals, centralBuffer, end])
}

async function collectLogFiles(dataDir: string): Promise<ZipEntryInput[]> {
  const files: string[] = []
  const collectDir = async (dir: string): Promise<void> => {
    try {
      const names = await readdir(dir)
      for (const name of names) {
        if (!/\.(log|txt)$/i.test(name)) continue
        const full = join(dir, name)
        try {
          const info = await stat(full)
          if (info.isFile() && info.size > 0) files.push(full)
        } catch {
          // Skip vanished files.
        }
      }
    } catch {
      // Directory may not exist yet.
    }
  }
  await collectDir(join(dataDir, 'logs'))
  try {
    const subdirs = await readdir(dataDir, { withFileTypes: true })
    for (const sub of subdirs) {
      if (sub.isDirectory() && sub.name !== 'logs') {
        await collectDir(join(dataDir, sub.name, 'logs'))
      }
    }
  } catch {
    // Ignore dataDir scan failures.
  }

  const entries: ZipEntryInput[] = []
  let total = 0
  for (const full of files.slice(0, MAX_LOG_FILES)) {
    try {
      const info = await stat(full)
      if (info.size > MAX_LOG_FILE_BYTES || total + info.size > MAX_TOTAL_LOG_BYTES) continue
      const data = await readFile(full)
      const relative = full.slice(dataDir.length + 1).replace(/\\/g, '/')
      const mtime = new Date(info.mtimeMs)
      const stamp = `${mtime.getFullYear()}${String(mtime.getMonth() + 1).padStart(2, '0')}${String(mtime.getDate()).padStart(2, '0')}-${String(mtime.getHours()).padStart(2, '0')}${String(mtime.getMinutes()).padStart(2, '0')}`
      entries.push({ name: `logs/${stamp}-${basename(relative)}`, data })
      total += info.size
    } catch {
      // Skip unreadable logs.
    }
  }
  return entries
}

export interface DiagnosticsArchiveInput {
  filePath: string
  dataDir: string
  snapshot: Record<string, unknown>
}

export async function writeDiagnosticsArchive(
  input: DiagnosticsArchiveInput,
): Promise<{ bytes: number; entries: number }> {
  const logEntries = await collectLogFiles(input.dataDir)
  const meta = Buffer.from(JSON.stringify(input.snapshot, null, 2), 'utf8')
  const entries: ZipEntryInput[] = [{ name: 'diagnostics.json', data: meta }, ...logEntries]
  const zip = createZip(entries)
  await writeFileAtomic(input.filePath, zip)
  return { bytes: zip.length, entries: entries.length }
}
