import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'

/**
 * Marker shipped next to the executable in green/portable builds.
 * When present, the app stays fully self-contained: no tray icon, no login item
 * (startup) registration, so nothing is written to the user profile or Run key.
 */
export const PORTABLE_MARKER_FILE = '2inhub.portable'

/** True when running a packaged portable build that ships the marker file. */
export function isPortableMode(): boolean {
  if (!app.isPackaged) return false
  const candidates = [dirname(process.execPath)]
  if (process.resourcesPath) candidates.push(process.resourcesPath)
  return candidates.some((dir) => {
    try {
      return existsSync(join(dir, PORTABLE_MARKER_FILE))
    } catch {
      return false
    }
  })
}
