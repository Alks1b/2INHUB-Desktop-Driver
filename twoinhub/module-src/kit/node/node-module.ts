import { createRequire } from 'node:module'
import { join } from 'node:path'

import type koffiType from 'koffi'

type Koffi = typeof koffiType

let koffiInstance: Koffi | null = null

/**
 * Resolve a runtime npm package from the Electron app's node_modules even though
 * the utilityProcess entry lives under modules/<id>/backend (outside app.asar).
 * Falls back to normal Node resolution for standalone probes.
 */
export function loadAppModule<T = unknown>(name: string): T {
  const attempts: Array<() => T> = []
  const runtimeProcess = Reflect.get(globalThis, 'process') as
    | { env?: Record<string, string | undefined> }
    | undefined
  const appPath = runtimeProcess?.env?.['TWOINHUB_APP_PATH']
  if (appPath) {
    attempts.push(() => {
      const req = createRequire(join(appPath, 'package.json'))
      return req(name) as T
    })
  }
  attempts.push(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(name) as T
  })
  let lastError: unknown
  for (const attempt of attempts) {
    try {
      return attempt()
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Cannot load module ${name}`)
}

export function loadKoffi(): Koffi {
  if (!koffiInstance) koffiInstance = loadAppModule<Koffi>('koffi')
  return koffiInstance
}