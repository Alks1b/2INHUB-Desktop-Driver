import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Write a file via temp + rename so a crash never leaves a half-written file. */
export async function writeFileAtomic(filePath: string, data: string | Buffer): Promise<void> {
  const dir = dirname(filePath)
  await mkdir(dir, { recursive: true })
  const temp = join(
    dir,
    `.${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  )
  try {
    await writeFile(temp, data)
    await rename(temp, filePath)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}
