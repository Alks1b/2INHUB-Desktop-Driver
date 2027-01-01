import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** One saved config: metadata + the opaque snapshot payload owned by this module. */
export interface ProfileSnapshotRecord {
  id: string
  name: string
  capturedAt: number
  payload: unknown
}

/** Persisted at `userDataDir/mouse-xiaomi-x1/profiles.json`. */
export interface ProfileLibraryDoc {
  version: 1
  models: Record<string, { configs: ProfileSnapshotRecord[] }>
}

const EMPTY: ProfileLibraryDoc = { version: 1, models: {} }

function normalizeDoc(value: unknown): ProfileLibraryDoc {
  if (typeof value !== 'object' || value === null) return { version: 1, models: {} }
  const raw = value as Partial<ProfileLibraryDoc>
  const models: ProfileLibraryDoc['models'] = {}
  if (typeof raw.models === 'object' && raw.models !== null) {
    for (const [key, entry] of Object.entries(raw.models)) {
      const configs = Array.isArray(entry?.configs)
        ? entry.configs.filter(
            (item): item is ProfileSnapshotRecord =>
              !!item && typeof item.id === 'string' && typeof item.name === 'string',
          )
        : []
      models[key] = { configs }
    }
  }
  return { version: 1, models }
}

export function normalizeMouseProfileLibraryDoc(value: unknown): ProfileLibraryDoc {
  return normalizeDoc(value)
}

let tempSeq = 0

async function writeAtomic(file: string, data: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.${++tempSeq}.tmp`
  try {
    await writeFile(temp, data, 'utf8')
    await rename(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}

/** Per-model config library for the Xiaomi X1 mouse. */
export class MouseProfileLibrary {
  private readonly file: string
  private doc: ProfileLibraryDoc = EMPTY
  private queue: Promise<void> = Promise.resolve()

  constructor(userDataDir: string) {
    this.file = join(userDataDir, 'mouse-xiaomi-x1', 'profiles.json')
  }

  async load(): Promise<void> {
    try {
      const raw = await readFile(this.file, 'utf8')
      this.doc = normalizeDoc(JSON.parse(raw))
    } catch {
      this.doc = { version: 1, models: {} }
    }
  }

  configs(modelKey: string): ProfileSnapshotRecord[] {
    return this.doc.models[modelKey]?.configs ?? []
  }

  /** Deep copy of the whole library (for backup export). */
  exportDoc(): ProfileLibraryDoc {
    return JSON.parse(JSON.stringify(this.doc)) as ProfileLibraryDoc
  }

  /** Replace the whole library (import); caller passes an already normalized doc. */
  async replaceDoc(doc: ProfileLibraryDoc): Promise<void> {
    const previous = this.doc
    this.doc = doc
    try {
      await this.persist()
    } catch (error) {
      if (this.doc === doc) this.doc = previous
      throw error
    }
  }

  async setConfigs(modelKey: string, configs: ProfileSnapshotRecord[]): Promise<void> {
    const previous = this.doc
    const next: ProfileLibraryDoc = {
      version: 1,
      models: { ...this.doc.models, [modelKey]: { configs } },
    }
    this.doc = next
    try {
      await this.persist()
    } catch (error) {
      if (this.doc === next) this.doc = previous
      throw error
    }
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.doc, null, 2)
    const write = this.queue.then(() => writeAtomic(this.file, snapshot))
    this.queue = write.catch(() => undefined)
    return write
  }
}
