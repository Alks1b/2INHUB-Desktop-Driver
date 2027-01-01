import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { inflateRaw } from 'node:zlib'

const inflateRawAsync = promisify(inflateRaw) as (
  buffer: Buffer,
  options: { maxOutputLength?: number },
) => Promise<Buffer>

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const MAX_ENTRIES = 5000
const MAX_TOTAL_UNCOMPRESSED = 256 * 1024 * 1024
const MAX_ZIP_SIZE = 256 * 1024 * 1024

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
  isDirectory: boolean
}

function decodeZipName(bytes: Buffer, utf8Flag: boolean): string {
  if (utf8Flag) return new TextDecoder('utf-8').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('gbk').decode(bytes)
    } catch {
      return bytes.toString('latin1')
    }
  }
}

function sanitizeZipPath(raw: string): string | null {
  if (raw.includes('\0')) throw new Error('压缩包内包含非法文件名')
  const normalized = raw.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`压缩包内包含绝对路径：${raw}`)
  }
  const parts: string[] = []
  for (const part of normalized.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') throw new Error(`压缩包内包含非法路径：${raw}`)
    parts.push(part)
  }
  return parts.length > 0 ? parts.join('/') : null
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  const minOffset = Math.max(0, buffer.length - 22 - 0xffff)
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset
  }
  return -1
}

function readCentralEntries(buffer: Buffer): ZipEntry[] {
  const eocd = findEndOfCentralDirectory(buffer)
  if (eocd < 0) throw new Error('不是有效的 2InHub 模块包（.2inmod）')
  const totalEntries = buffer.readUInt16LE(eocd + 10)
  const centralSize = buffer.readUInt32LE(eocd + 12)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('暂不支持 ZIP64 压缩包')
  }
  if (totalEntries > MAX_ENTRIES) throw new Error(`压缩包文件数量过多（最多 ${MAX_ENTRIES} 个）`)
  if (centralOffset + centralSize > buffer.length) throw new Error('ZIP 中央目录损坏')

  const entries: ZipEntry[] = []
  let cursor = centralOffset
  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error('ZIP 中央目录损坏')
    }
    const flags = buffer.readUInt16LE(cursor + 8)
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const uncompressedSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const externalAttrs = buffer.readUInt32LE(cursor + 38)
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42)
    const nameEnd = cursor + 46 + nameLength
    if (nameEnd > buffer.length) throw new Error('ZIP 文件名损坏')
    const decodedName = decodeZipName(buffer.subarray(cursor + 46, nameEnd), (flags & 0x800) !== 0)
    const unixMode = (externalAttrs >>> 16) & 0xffff
    if ((unixMode & 0o170000) === 0o120000) {
      throw new Error(`压缩包内不支持符号链接：${decodedName}`)
    }
    const normalized = sanitizeZipPath(decodedName)
    if (normalized) {
      entries.push({
        name: normalized,
        method,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        isDirectory: decodedName.endsWith('/') || decodedName.endsWith('\\'),
      })
    }
    cursor = nameEnd + extraLength + commentLength
  }
  return entries
}

/**
 * Minimal ZIP extractor for user-installed keyboard feature modules.
 * Supports store/deflate entries, UTF-8 and GBK filenames, guards against zip-slip and zip bombs.
 */
export async function extractZipToDirectory(zipPath: string, destinationDir: string): Promise<void> {
  // Check size before loading the archive into memory; a huge file must not allocate first.
  const info = await stat(zipPath)
  if (!info.isFile()) throw new Error('压缩包路径不是文件')
  if (info.size > MAX_ZIP_SIZE) throw new Error('压缩包过大（最大 256MB）')
  const buffer = await readFile(zipPath)
  const entries = readCentralEntries(buffer)
  const root = resolve(destinationDir)
  let totalDeclared = 0
  let totalActual = 0

  for (const entry of entries) {
    totalDeclared += entry.uncompressedSize
    if (totalDeclared > MAX_TOTAL_UNCOMPRESSED) {
      throw new Error('压缩包解压后体积过大（最大 256MB）')
    }
    const target = resolve(root, entry.name)
    if (target !== root && !target.startsWith(root + sep)) {
      throw new Error(`压缩包内包含非法路径：${entry.name}`)
    }
    if (entry.isDirectory) {
      await mkdir(target, { recursive: true })
      continue
    }

    const header = entry.localHeaderOffset
    if (header + 30 > buffer.length || buffer.readUInt32LE(header) !== LOCAL_SIGNATURE) {
      throw new Error(`ZIP 文件头损坏：${entry.name}`)
    }
    const localNameLength = buffer.readUInt16LE(header + 26)
    const localExtraLength = buffer.readUInt16LE(header + 28)
    const dataStart = header + 30 + localNameLength + localExtraLength
    const dataEnd = dataStart + entry.compressedSize
    if (dataEnd > buffer.length) throw new Error(`ZIP 数据损坏：${entry.name}`)
    const compressed = buffer.subarray(dataStart, dataEnd)

    let data: Buffer
    if (entry.method === 0) {
      data = compressed
    } else if (entry.method === 8) {
      const remainingBudget = Math.max(1, MAX_TOTAL_UNCOMPRESSED - totalActual)
      const maxOutputLength = Math.min(
        remainingBudget,
        Math.max(1, entry.uncompressedSize + 1024 * 1024),
      )
      try {
        data = await inflateRawAsync(compressed, { maxOutputLength })
      } catch (error) {
        if ((error as { code?: string } | null)?.code === 'ERR_BUFFER_TOO_LARGE') {
          throw new Error(`ZIP 解压输出超过声明大小：${entry.name}`)
        }
        throw error
      }
    } else {
      throw new Error(`不支持的 ZIP 压缩方式（${entry.method}）：${entry.name}`)
    }
    // Count the bytes actually inflated, not the size declared in the zip header:
    // 5000 entries claiming 0 bytes could otherwise expand far past the 256MB limit.
    totalActual += data.length
    if (totalActual > MAX_TOTAL_UNCOMPRESSED) {
      throw new Error('压缩包解压后体积过大（最大 256MB）')
    }
    if (data.length > entry.uncompressedSize + 1024 * 1024) {
      throw new Error(`ZIP 文件大小异常：${entry.name}`)
    }
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
  }
}