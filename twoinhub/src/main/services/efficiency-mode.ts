import { app } from 'electron'

import { resolveKoffi } from './koffi-loader'

/**
 * Windows efficiency mode (EcoQoS) for the app's own processes.
 *
 * When the main window is hidden to the tray or minimized, the shell and renderer
 * have no foreground work; marking the Electron processes with EcoQoS lets Windows
 * schedule them on efficiency cores / lower power states and reclaim their idle
 * working set more aggressively. Live light output runs in a module utilityProcess
 * at a 50-100 ms cadence; the frame budget easily fits the throttled schedule, and
 * restoring normal QoS on window show keeps interactive UI snappy.
 *
 * The native call is `kernel32!SetProcessInformation(ProcessPowerThrottling)` plus
 * low `MemoryPriority`; koffi is loaded lazily (the same package the device hosts
 * already ship with), so nothing is loaded unless efficiency mode is actually used.
 */

const PROCESS_SET_INFORMATION = 0x200
const PROCESS_QUERY_INFORMATION = 0x400
const IDLE_PRIORITY_CLASS = 0x40
const NORMAL_PRIORITY_CLASS = 0x20
const PROCESS_POWER_THROTTLING_CURRENT_VERSION = 1
const PROCESS_POWER_THROTTLING_EXECUTION_SPEED = 0x1
const PROCESS_POWER_THROTTLING_CLASS = 4
const PROCESS_MEMORY_PRIORITY_CLASS = 0
const MEMORY_PRIORITY_NORMAL = 5
const MEMORY_PRIORITY_VERY_LOW = 1

interface KernelApi {
  openProcess(pid: number, access?: number): unknown
  setProcessInformation(handle: unknown, infoClass: number, buffer: Buffer, size: number): boolean
  getPriorityClass(handle: unknown): number
  setPriorityClass(handle: unknown, priorityClass: number): boolean
  closeHandle(handle: unknown): boolean
  isInvalidHandle(handle: unknown): boolean
}

let kernelCache: KernelApi | null | undefined

function loadKernel(): KernelApi | null {
  if (kernelCache !== undefined) return kernelCache
  try {
    const koffi = resolveKoffi() as
      | {
          load: (path: string) => { func: (signature: string) => (...args: unknown[]) => unknown }
          address: (handle: unknown) => unknown
        }
      | null
    if (!koffi) {
      kernelCache = null
      return null
    }
    const kernel = koffi.load('kernel32.dll')
    const openProcess = kernel.func(
      'void * __stdcall OpenProcess(uint32 dwDesiredAccess, bool bInheritHandle, uint32 dwProcessId)',
    )
    const setProcessInformation = kernel.func(
      'bool __stdcall SetProcessInformation(void *hProcess, uint32 ProcessInformationClass, _In_ void *ProcessInformation, uint32 ProcessInformationSize)',
    )
    const getPriorityClass = kernel.func('uint32 __stdcall GetPriorityClass(void *hProcess)')
    const setPriorityClass = kernel.func(
      'bool __stdcall SetPriorityClass(void *hProcess, uint32 dwPriorityClass)',
    )
    const closeHandle = kernel.func('bool __stdcall CloseHandle(void *hObject)')
    kernelCache = {
      openProcess: (pid, access = PROCESS_SET_INFORMATION) => openProcess(access, false, pid),
      setProcessInformation: (handle, infoClass, buffer, size) =>
        Boolean(
          (setProcessInformation as unknown as (
            h: unknown,
            c: number,
            b: Buffer,
            s: number,
          ) => boolean)(handle, infoClass, buffer, size),
        ),
      getPriorityClass: (handle) =>
        Number((getPriorityClass as unknown as (h: unknown) => number)(handle)),
      setPriorityClass: (handle, priorityClass) =>
        Boolean(
          (setPriorityClass as unknown as (h: unknown, p: number) => boolean)(handle, priorityClass),
        ),
      closeHandle: (handle) => Boolean((closeHandle as unknown as (h: unknown) => boolean)(handle)),
      isInvalidHandle: (handle) => {
        if (!handle) return true
        try {
          return koffi.address(handle) === 0xffffffffffffffffn
        } catch {
          return true
        }
      },
    }
    return kernelCache
  } catch (error) {
    console.warn('[efficiency-mode] kernel32 bindings unavailable:', error)
    kernelCache = null
    return null
  }
}

/** Original priority classes recorded before lowering, restored when the window returns. */
const originalPriority = new Map<number, number>()

/** Set/clear EcoQoS + memory priority + low scheduling priority for one PID. */
function setProcessEfficiency(kernel: KernelApi, pid: number, enabled: boolean): boolean {
  const access = PROCESS_SET_INFORMATION | PROCESS_QUERY_INFORMATION
  const handle = kernel.openProcess(pid, access)
  if (kernel.isInvalidHandle(handle)) return false
  try {
    // PROCESS_POWER_THROTTLING_STATE: { Version, ControlMask, StateMask }
    const throttle = Buffer.alloc(12)
    throttle.writeUInt32LE(PROCESS_POWER_THROTTLING_CURRENT_VERSION, 0)
    throttle.writeUInt32LE(PROCESS_POWER_THROTTLING_EXECUTION_SPEED, 4)
    throttle.writeUInt32LE(enabled ? PROCESS_POWER_THROTTLING_EXECUTION_SPEED : 0, 8)
    let ok = kernel.setProcessInformation(handle, PROCESS_POWER_THROTTLING_CLASS, throttle, throttle.length)

    // MEMORY_PRIORITY_INFORMATION: { MemoryPriority } — very low lets Windows trim idle pages.
    const priority = Buffer.alloc(4)
    priority.writeUInt32LE(enabled ? MEMORY_PRIORITY_VERY_LOW : MEMORY_PRIORITY_NORMAL, 0)
    ok = kernel.setProcessInformation(handle, PROCESS_MEMORY_PRIORITY_CLASS, priority, priority.length) && ok

    // Background scheduling priority: IDLE lets the CPU scheduler run these processes only
    // with spare cycles (and is what Task Manager shows as efficiency mode); restore the
    // original class on show so the foreground UI is not throttled.
    if (enabled) {
      if (!originalPriority.has(pid)) {
        const current = kernel.getPriorityClass(handle)
        if (current > 0) originalPriority.set(pid, current)
      }
      ok = kernel.setPriorityClass(handle, IDLE_PRIORITY_CLASS) && ok
    } else {
      const restore = originalPriority.get(pid) ?? NORMAL_PRIORITY_CLASS
      kernel.setPriorityClass(handle, restore)
      originalPriority.delete(pid)
    }
    return ok
  } finally {
    kernel.closeHandle(handle)
  }
}

let currentEfficiency = false

function applyToCurrentProcesses(kernel: KernelApi, enabled: boolean): number {
  const pids = new Set<number>()
  try {
    for (const metric of app.getAppMetrics()) {
      if (typeof metric.pid === 'number' && metric.pid > 0) pids.add(metric.pid)
    }
  } catch (error) {
    console.warn('[efficiency-mode] app metrics unavailable:', error)
    return 0
  }
  // Drop saved priorities for processes that already exited (avoids PID-reuse bugs).
  for (const savedPid of [...originalPriority.keys()]) {
    if (!pids.has(savedPid)) originalPriority.delete(savedPid)
  }
  let applied = 0
  for (const pid of pids) {
    if (setProcessEfficiency(kernel, pid, enabled)) applied += 1
  }
  return applied
}

/**
 * Mark all processes owned by this Electron app as efficiency-mode (or restore normal
 * scheduling). Safe to call repeatedly; failures are logged once and ignored.
 */
export function setAppEfficiencyMode(enabled: boolean): void {
  if (process.platform !== 'win32') return
  if (enabled === currentEfficiency) return
  const kernel = loadKernel()
  if (!kernel) return
  const applied = applyToCurrentProcesses(kernel, enabled)
  currentEfficiency = enabled
  if (enabled && applied === 0) {
    console.warn('[efficiency-mode] no process accepted EcoQoS')
  }
}

/**
 * Re-apply efficiency mode to newly spawned app processes while the window is hidden
 * (e.g. a module host activated by HID hotplug after close-to-tray).
 */
export function refreshAppEfficiencyMode(): void {
  if (!currentEfficiency || process.platform !== 'win32') return
  const kernel = loadKernel()
  if (!kernel) return
  applyToCurrentProcesses(kernel, true)
}
