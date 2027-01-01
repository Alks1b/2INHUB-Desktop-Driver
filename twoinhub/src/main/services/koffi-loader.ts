import { app } from 'electron'
import { createRequire } from 'node:module'
import { join } from 'node:path'

let koffiCache: unknown | null | undefined

/** Resolve the native koffi module once and reuse it from every main-process service. */
export function resolveKoffi(appPath?: string): unknown | null {
  if (koffiCache !== undefined) return koffiCache
  const candidates: Array<() => unknown> = []
  const roots = appPath ? [appPath, app.getAppPath(), process.cwd()] : [app.getAppPath(), process.cwd()]
  for (const root of roots) {
    try {
      const req = createRequire(join(root, 'package.json'))
      candidates.push(() => req('koffi'))
    } catch {
      // try next resolution strategy
    }
  }
  candidates.push(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('koffi')
  })
  for (const attempt of candidates) {
    try {
      koffiCache = attempt()
      return koffiCache
    } catch {
      // try next resolution strategy
    }
  }
  koffiCache = null
  return null
}
