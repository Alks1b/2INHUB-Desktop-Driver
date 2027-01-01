import { basename } from 'node:path'

import { resolveKoffi } from './koffi-loader'

/**
 * Polls the foreground window's process image name (exe basename only).
 * Uses Win32 through koffi: GetForegroundWindow -> GetWindowThreadProcessId ->
 * OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) -> QueryFullProcessImageNameW.
 * Never reads process memory and never injects into another process.
 */

export interface ForegroundInfo {
  /** Lower-case executable file name, e.g. `league of legends.exe`. */
  exe: string | null
  pid: number | null
}

/** One running application window, used by the 「添加应用」 process picker. */
export interface RunningWindowApp {
  exe: string
  title: string
  pid: number
}

interface ForegroundApi {
  foreground(): ForegroundInfo
  foregroundGame(gameExes: readonly string[]): boolean
  runningApps(): RunningWindowApp[]
}

const NOISE_EXES = new Set([
  'textinputhost.exe',
  'applicationframehost.exe',
  'shellexperiencehost.exe',
  'startmenuexperiencehost.exe',
  'searchhost.exe',
  'lockapp.exe',
])
const NOISE_TITLES = new Set(['Program Manager', 'Windows Input Experience', 'Windows 输入体验'])
/**
 * Fullscreen windows from these apps are not treated as games by the heuristic.
 * Games can still be recognised explicitly through profile rules (`kind: 'game'`).
 */
const NON_GAME_FULLSCREEN_EXES = new Set([
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'brave.exe',
  'opera.exe',
  'iexplore.exe',
  'vlc.exe',
  'mpv.exe',
  'potplayer.exe',
  'potplayermini.exe',
  'potplayermini64.exe',
  'wmplayer.exe',
  'video.ui.exe',
  'music.ui.exe',
  'explorer.exe',
  'powerpnt.exe',
  'wpp.exe',
  'zoom.exe',
  'teams.exe',
  'ms-teams.exe',
  'discord.exe',
  'code.exe',
  'windowsterminal.exe',
  'wt.exe',
  'electron.exe',
])

let apiCache: ForegroundApi | null | undefined

function loadApi(): ForegroundApi | null {
  if (apiCache !== undefined) return apiCache
  if (process.platform !== 'win32') {
    apiCache = null
    return null
  }
  try {
    const koffi = resolveKoffi() as
      | { load: (path: string) => { func: (signature: string) => (...args: unknown[]) => unknown } }
      | null
    if (!koffi) {
      apiCache = null
      return null
    }
    const user32 = koffi.load('user32.dll')
    const kernel32 = koffi.load('kernel32.dll')
    const shell32 = koffi.load('shell32.dll')
    const queryUserNotificationState = shell32.func(
      'int32 __stdcall SHQueryUserNotificationState(_Out_ int32 *state)',
    ) as (state: Int32Array) => number
    const notificationState = new Int32Array(1)
    const getForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()') as () => unknown
    const getWindowThreadProcessId = user32.func(
      'uint32 __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *lpdwProcessId)',
    ) as (hwnd: unknown, pid: Uint32Array) => number
    const openProcess = kernel32.func(
      'void * __stdcall OpenProcess(uint32 dwDesiredAccess, bool bInheritHandle, uint32 dwProcessId)',
    ) as (access: number, inherit: boolean, pid: number) => unknown
    const queryFullProcessImageNameW = kernel32.func(
      'bool __stdcall QueryFullProcessImageNameW(void *hProcess, uint32 dwFlags, _Out_ void *lpExeName, _Inout_ uint32 *lpdwSize)',
    ) as (handle: unknown, flags: number, buffer: Buffer, size: Uint32Array) => boolean
    const closeHandle = kernel32.func('bool __stdcall CloseHandle(void *hObject)') as (
      handle: unknown,
    ) => boolean
    const createToolhelp32Snapshot = kernel32.func(
      'void * __stdcall CreateToolhelp32Snapshot(uint32 dwFlags, uint32 th32ProcessID)',
    ) as (flags: number, pid: number) => unknown
    const process32FirstW = kernel32.func(
      'bool __stdcall Process32FirstW(void *hSnapshot, _Inout_ void *lppe)',
    ) as (snapshot: unknown, entry: Buffer) => boolean
    const process32NextW = kernel32.func(
      'bool __stdcall Process32NextW(void *hSnapshot, _Inout_ void *lppe)',
    ) as (snapshot: unknown, entry: Buffer) => boolean
    const getTopWindow = user32.func('void * __stdcall GetTopWindow(void *hWnd)') as (
      hwnd: unknown,
    ) => unknown
    const getWindow = user32.func('void * __stdcall GetWindow(void *hWnd, uint32 uCmd)') as (
      hwnd: unknown,
      cmd: number,
    ) => unknown
    const isWindowVisible = user32.func('bool __stdcall IsWindowVisible(void *hWnd)') as (
      hwnd: unknown,
    ) => boolean
    const getWindowTextLengthW = user32.func('int __stdcall GetWindowTextLengthW(void *hWnd)') as (
      hwnd: unknown,
    ) => number
    const getWindowTextW = user32.func(
      'int __stdcall GetWindowTextW(void *hWnd, _Out_ void *lpString, int nMaxCount)',
    ) as (hwnd: unknown, buffer: Buffer, maxCount: number) => number
    const getWindowRect = user32.func(
      'bool __stdcall GetWindowRect(void *hWnd, _Out_ void *lpRect)',
    ) as (hwnd: unknown, rect: Buffer) => boolean
    const monitorFromWindow = user32.func(
      'void * __stdcall MonitorFromWindow(void *hWnd, uint32 dwFlags)',
    ) as (hwnd: unknown, flags: number) => unknown
    const getMonitorInfoW = user32.func(
      'bool __stdcall GetMonitorInfoW(void *hMonitor, _Out_ void *lpmi)',
    ) as (monitor: unknown, info: Buffer) => boolean
    const windowRect = Buffer.alloc(16)
    const monitorInfo = Buffer.alloc(40)
    const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
    const INVALID_HANDLE = 0xffffffffffffffffn
    const TH32CS_SNAPPROCESS = 0x2
    const buffer = Buffer.alloc(1024 * 2)
    const size = new Uint32Array(1)
    // PROCESSENTRY32W (64-bit: dwSize 0, pid 8, szExeFile 44; 32-bit: szExeFile 36).
    const entrySize = process.arch === 'ia32' ? 556 : 568
    const exeOffset = process.arch === 'ia32' ? 36 : 44
    const processEntry = Buffer.alloc(600)

    /**
     * Fallback for targets we cannot OpenProcess (e.g. games running elevated):
     * CreateToolhelp32Snapshot lists every process's exe basename without opening it.
     */
    const exeByPid = (pid: number): string | null => {
      try {
        const snapshot = createToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        if (!snapshot) return null
        try {
          if (BigInt(koffiAddress(snapshot)) === INVALID_HANDLE) return null
          processEntry.writeUInt32LE(entrySize, 0)
          let ok = process32FirstW(snapshot, processEntry)
          while (ok) {
            if (processEntry.readUInt32LE(8) === pid) {
              const raw = processEntry.toString('utf16le', exeOffset, exeOffset + 260 * 2)
              const nul = raw.indexOf('\u0000')
              const name = (nul >= 0 ? raw.slice(0, nul) : raw).trim().toLowerCase()
              return name || null
            }
            ok = process32NextW(snapshot, processEntry)
          }
          return null
        } finally {
          closeHandle(snapshot)
        }
      } catch {
        return null
      }
    }

    const titleBuffer = Buffer.alloc(512 * 2)
    /** pid -> exe basename for every running process (one snapshot per call). */
    const snapshotExeMap = (): Map<number, string> => {
      const map = new Map<number, string>()
      try {
        const snapshot = createToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        if (!snapshot) return map
        try {
          if (BigInt(koffiAddress(snapshot)) === INVALID_HANDLE) return map
          processEntry.writeUInt32LE(entrySize, 0)
          let ok = process32FirstW(snapshot, processEntry)
          while (ok) {
            const pid = processEntry.readUInt32LE(8)
            const raw = processEntry.toString('utf16le', exeOffset, exeOffset + 260 * 2)
            const nul = raw.indexOf('\u0000')
            map.set(pid, (nul >= 0 ? raw.slice(0, nul) : raw).trim().toLowerCase())
            ok = process32NextW(snapshot, processEntry)
          }
        } finally {
          closeHandle(snapshot)
        }
      } catch {
        // leave partial map
      }
      return map
    }

    const exeForPid = (pid: number): string | null => {
      if (!pid) return null
      const handle = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
      if (!handle) return exeByPid(pid)
      try {
        if (BigInt(koffiAddress(handle)) === INVALID_HANDLE) return exeByPid(pid)
        size[0] = 1024
        const ok = queryFullProcessImageNameW(handle, 0, buffer, size)
        if (!ok) return exeByPid(pid)
        const chars = size[0] ?? 0
        if (chars <= 0) return exeByPid(pid)
        return basename(buffer.toString('utf16le', 0, chars * 2)).toLowerCase()
      } finally {
        closeHandle(handle)
      }
    }

    const isFullscreenHwnd = (hwnd: unknown): boolean => {
      if (!getWindowRect(hwnd, windowRect)) return false
      const monitor = monitorFromWindow(hwnd, 2) // MONITOR_DEFAULTTONEAREST
      if (!monitor || BigInt(koffiAddress(monitor)) === INVALID_HANDLE) return false
      monitorInfo.fill(0)
      monitorInfo.writeUInt32LE(40, 0) // sizeof(MONITORINFO)
      if (!getMonitorInfoW(monitor, monitorInfo)) return false
      const monLeft = monitorInfo.readInt32LE(4)
      const monTop = monitorInfo.readInt32LE(8)
      const monRight = monitorInfo.readInt32LE(12)
      const monBottom = monitorInfo.readInt32LE(16)
      const winLeft = windowRect.readInt32LE(0)
      const winTop = windowRect.readInt32LE(4)
      const winRight = windowRect.readInt32LE(8)
      const winBottom = windowRect.readInt32LE(12)
      const tolerance = 2
      return (
        winLeft <= monLeft + tolerance &&
        winTop <= monTop + tolerance &&
        winRight >= monRight - tolerance &&
        winBottom >= monBottom - tolerance
      )
    }

    apiCache = {
      foreground: () => {
        try {
          const hwnd = getForegroundWindow()
          if (!hwnd) return { exe: null, pid: null }
          const pidOut = new Uint32Array(1)
          getWindowThreadProcessId(hwnd, pidOut)
          const pid = pidOut[0] ?? 0
          if (!pid) return { exe: null, pid: null }
          return { exe: exeForPid(pid), pid }
        } catch {
          return { exe: null, pid: null }
        }
      },
      foregroundGame: (gameExes) => {
        try {
          const hwnd = getForegroundWindow()
          if (!hwnd || BigInt(koffiAddress(hwnd)) === INVALID_HANDLE) return false
          const pidOut = new Uint32Array(1)
          getWindowThreadProcessId(hwnd, pidOut)
          const pid = pidOut[0] ?? 0
          if (!pid || pid === process.pid) return false
          const exe = exeForPid(pid)
          if (exe) {
            for (const gameExe of gameExes) {
              if (gameExe.toLowerCase() === exe) return true
            }
          }
          // Windows shell's own "is a full-screen D3D game running" signal.
          notificationState[0] = 0
          if (queryUserNotificationState(notificationState) === 0 && notificationState[0] === 3) {
            return true
          }
          if (exe && NON_GAME_FULLSCREEN_EXES.has(exe)) return false
          // Borderless/windowed fullscreen games and other full-screen game windows.
          return isFullscreenHwnd(hwnd)
        } catch {
          return false
        }
      },
      /** Top-level visible unowned windows in Z-order (front-most first), deduped by exe. */
      runningApps: () => {
        const out: RunningWindowApp[] = []
        try {
          const exes = snapshotExeMap()
          const seen = new Set<string>()
          let hwnd = getTopWindow(null)
          let guard = 0
          while (hwnd && guard++ < 2000) {
            const pidOut = new Uint32Array(1)
            getWindowThreadProcessId(hwnd, pidOut)
            const pid = pidOut[0] ?? 0
            if (
              pid &&
              pid !== process.pid &&
              isWindowVisible(hwnd) &&
              !getWindow(hwnd, 4) // GW_OWNER: skip owned dialogs/tool windows
            ) {
              if (getWindowTextLengthW(hwnd) > 0) {
                titleBuffer.fill(0)
                const chars = getWindowTextW(hwnd, titleBuffer, 512)
                if (chars > 0) {
                  const title = titleBuffer
                    .toString('utf16le', 0, Math.min(chars, 511) * 2)
                    .trim()
                  const exe = exes.get(pid) ?? ''
                  if (
                    title &&
                    exe &&
                    !NOISE_EXES.has(exe) &&
                    !NOISE_TITLES.has(title) &&
                    !seen.has(exe)
                  ) {
                    seen.add(exe)
                    out.push({ exe, title: title.slice(0, 60), pid })
                    if (out.length >= 30) break
                  }
                }
              }
            }
            hwnd = getWindow(hwnd, 2) // GW_HWNDNEXT
          }
        } catch {
          // return what we have
        }
        return out
      },
    }
    return apiCache
  } catch {
    apiCache = null
    return null
  }
}

function koffiAddress(handle: unknown): bigint {
  try {
    const koffi = resolveKoffi() as { address?: (value: unknown) => bigint | number } | null
    const value = koffi?.address?.(handle)
    if (typeof value === 'bigint') return value
    if (typeof value === 'number') return BigInt(value)
  } catch {
    // fall through
  }
  return 0n
}

export class ForegroundMonitor {
  private timer: NodeJS.Timeout | null = null
  private lastExe: string | null | undefined = undefined
  private lastPid: number | null = null
  private listener: ((info: ForegroundInfo) => void) | null = null

  constructor(private readonly intervalMs = 900) {}

  onChange(listener: (info: ForegroundInfo) => void): void {
    this.listener = listener
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), this.intervalMs)
    this.tick()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private tick(): void {
    const api = loadApi()
    const info = api ? api.foreground() : { exe: null, pid: null }
    if (info.exe === this.lastExe && info.pid === this.lastPid) return
    this.lastExe = info.exe
    this.lastPid = info.pid
    this.listener?.(info)
  }
}

/** Lists real visible application windows for the 「添加应用」 process picker. */
export function listRunningWindowApps(): RunningWindowApp[] {
  const api = loadApi()
  if (!api) return []
  return api.runningApps()
}

/**
 * True when a game is active: the foreground exe is an explicit game rule, Windows reports a
 * full-screen D3D game, or the foreground window is fullscreen and not a known non-game app.
 */
export function isForegroundGameActive(gameExes: readonly string[] = []): boolean {
  const api = loadApi()
  return api ? api.foregroundGame(gameExes) : false
}
