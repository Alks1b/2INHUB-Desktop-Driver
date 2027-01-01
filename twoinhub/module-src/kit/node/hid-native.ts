import { createHash } from 'node:crypto'

import { loadKoffi } from './node-module'

const koffi = loadKoffi()

/**
 * Windows HID layer for the Node utilityProcess backend.
 * Mirrors the legacy Hid behavior (SetupAPI enumeration + Win32 HID handles) via koffi,
 * so report sizes, composite interfaces and feature report semantics match the
 * .NET Node backend implementation exactly.
 */

export interface HidInterfaceInfo {
  path: string
  vendorId: number
  productId: number
  usagePage: number
  usage: number
  inputReportLength: number
  outputReportLength: number
  featureReportLength: number
  productString: string | null
  manufacturer: string | null
  serialNumber: string | null
}

export interface HidOpenOptions {
  read?: boolean
  write?: boolean
  exclusive?: boolean
}

const GUID = koffi.struct('TWOINHUB_GUID', {
  Data1: 'uint32',
  Data2: 'uint16',
  Data3: 'uint16',
  Data4: koffi.array('uint8', 8),
})

koffi.struct('TWOINHUB_SP_DEVICE_INTERFACE_DATA', {
  cbSize: 'uint32',
  InterfaceClassGuid: GUID,
  Flags: 'uint32',
  Reserved: 'uintptr',
})

koffi.struct('TWOINHUB_HIDD_ATTRIBUTES', {
  Size: 'uint32',
  VendorID: 'uint16',
  ProductID: 'uint16',
  VersionNumber: 'uint16',
})

koffi.struct('TWOINHUB_HIDP_CAPS', {
  Usage: 'uint16',
  UsagePage: 'uint16',
  InputReportByteLength: 'uint16',
  OutputReportByteLength: 'uint16',
  FeatureReportByteLength: 'uint16',
  Reserved: koffi.array('uint16', 17),
  NumberLinkCollectionNodes: 'uint16',
  NumberInputButtonCaps: 'uint16',
  NumberInputValueCaps: 'uint16',
  NumberInputDataIndices: 'uint16',
  NumberOutputButtonCaps: 'uint16',
  NumberOutputValueCaps: 'uint16',
  NumberOutputDataIndices: 'uint16',
  NumberFeatureButtonCaps: 'uint16',
  NumberFeatureValueCaps: 'uint16',
  NumberFeatureDataIndices: 'uint16',
})

const TWOINHUB_OVERLAPPED = koffi.struct('TWOINHUB_OVERLAPPED', {
  Internal: 'uintptr',
  InternalHigh: 'uintptr',
  Offset: 'uint32',
  OffsetHigh: 'uint32',
  hEvent: 'uintptr',
})

const setupapi = koffi.load('setupapi.dll')
const hid = koffi.load('hid.dll')
const kernel = koffi.load('kernel32.dll')

const SetupDiGetClassDevsW = setupapi.func(
  'void * __stdcall SetupDiGetClassDevsW(TWOINHUB_GUID *ClassGuid, str16 Enumerator, void *hwndParent, uint32 Flags)',
)
const SetupDiEnumDeviceInterfaces = setupapi.func(
  'bool __stdcall SetupDiEnumDeviceInterfaces(void *DeviceInfoSet, void *DeviceInfoData, TWOINHUB_GUID *InterfaceClassGuid, uint32 MemberIndex, _Inout_ TWOINHUB_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData)',
)
const SetupDiGetDeviceInterfaceDetailW = setupapi.func(
  'bool __stdcall SetupDiGetDeviceInterfaceDetailW(void *DeviceInfoSet, TWOINHUB_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData, void *DeviceInterfaceDetailData, uint32 DeviceInterfaceDetailDataSize, _Out_ uint32 *RequiredSize, void *DeviceInfoData)',
)
const SetupDiDestroyDeviceInfoList = setupapi.func(
  'bool __stdcall SetupDiDestroyDeviceInfoList(void *DeviceInfoSet)',
)

const CreateFileW = kernel.func(
  'void * __stdcall CreateFileW(str16 lpFileName, uint32 dwDesiredAccess, uint32 dwShareMode, void *lpSecurityAttributes, uint32 dwCreationDisposition, uint32 dwFlagsAndAttributes, void *hTemplateFile)',
)
const CloseHandle = kernel.func('bool __stdcall CloseHandle(void *hObject)')
const GetLastError = kernel.func('uint32 __stdcall GetLastError()')
const CreateEventW = kernel.func(
  'void * __stdcall CreateEventW(void *lpEventAttributes, bool bManualReset, bool bInitialState, str16 lpName)',
)
const WaitForSingleObject = kernel.func(
  'uint32 __stdcall WaitForSingleObject(void *hHandle, uint32 dwMilliseconds)',
)
const WriteFile = kernel.func(
  'bool __stdcall WriteFile(void *hFile, uint8 *lpBuffer, uint32 nNumberOfBytesToWrite, _Out_ uint32 *lpNumberOfBytesWritten, void *lpOverlapped)',
)
// OVERLAPPED and the read buffer must live in stable native memory (koffi.alloc):
// the kernel writes to both asynchronously after ReadFile returns ERROR_IO_PENDING.
const ReadFile = kernel.func(
  'bool __stdcall ReadFile(void *hFile, _Inout_ uint8 *lpBuffer, uint32 nNumberOfBytesToRead, _Out_ uint32 *lpNumberOfBytesRead, void *lpOverlapped)',
)
const GetOverlappedResult = kernel.func(
  'bool __stdcall GetOverlappedResult(void *hFile, void *lpOverlapped, _Out_ uint32 *lpNumberOfBytesTransferred, bool bWait)',
)
const CancelIoEx = kernel.func('bool __stdcall CancelIoEx(void *hFile, void *lpOverlapped)')

const HidD_GetAttributes = hid.func(
  'bool __stdcall HidD_GetAttributes(void *HidDeviceObject, _Out_ TWOINHUB_HIDD_ATTRIBUTES *Attributes)',
)
const HidD_GetPreparsedData = hid.func(
  'bool __stdcall HidD_GetPreparsedData(void *HidDeviceObject, _Out_ void **PreparsedData)',
)
const HidP_GetCaps = hid.func(
  'int32 __stdcall HidP_GetCaps(void *PreparsedData, _Out_ TWOINHUB_HIDP_CAPS *Capabilities)',
)
const HidD_FreePreparsedData = hid.func('bool __stdcall HidD_FreePreparsedData(void *PreparsedData)')
const HidD_GetProductString = hid.func(
  'bool __stdcall HidD_GetProductString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)',
)
const HidD_GetManufacturerString = hid.func(
  'bool __stdcall HidD_GetManufacturerString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)',
)
const HidD_GetSerialNumberString = hid.func(
  'bool __stdcall HidD_GetSerialNumberString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)',
)
const HidD_GetFeature = hid.func(
  'bool __stdcall HidD_GetFeature(void *HidDeviceObject, _Inout_ uint8 *Buffer, uint32 BufferLength)',
)
const HidD_SetFeature = hid.func(
  'bool __stdcall HidD_SetFeature(void *HidDeviceObject, uint8 *Buffer, uint32 BufferLength)',
)

const HID_INTERFACE_GUID = {
  Data1: 0x4d1e55b2,
  Data2: 0xf16f,
  Data3: 0x11cf,
  Data4: [0x88, 0xcb, 0x00, 0x11, 0x11, 0x00, 0x00, 0x30],
}

const DIGCF_PRESENT = 0x02
const DIGCF_DEVICEINTERFACE = 0x10
const GENERIC_READ = 0x80000000
const GENERIC_WRITE = 0x40000000
const FILE_SHARE_READ = 1
const FILE_SHARE_WRITE = 2
const OPEN_EXISTING = 3
const FILE_FLAG_OVERLAPPED = 0x40000000
const ERROR_OPERATION_ABORTED = 995
const ERROR_IO_INCOMPLETE = 996
const ERROR_IO_PENDING = 997
const ERROR_NOT_FOUND = 1168
const WAIT_OBJECT_0 = 0
const WAIT_TIMEOUT = 0x102
const INVALID_HANDLE = 0xffffffffffffffffn
/** A stalled HID interrupt write must never block the host/IPC queues indefinitely. */
const HID_WRITE_TIMEOUT_MS = 1500

function isInvalidHandle(handle: unknown): boolean {
  if (!handle) return true
  try {
    return koffi.address(handle as never) === INVALID_HANDLE
  } catch {
    return true
  }
}


/** Promise wrapper over koffi's worker-thread FFI call. */
function callAsync<TArgs extends unknown[]>(
  fn: { async: (...args: [...TArgs, (err: unknown, result: unknown) => void]) => void },
  ...args: TArgs
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    fn.async(...args, (err: unknown, result: unknown) => {
      if (err) reject(err instanceof Error ? err : new Error(String(err)))
      else resolve(result)
    })
  })
}

const hidD_SetFeatureAsync = (handle: unknown, buffer: Buffer, length: number): Promise<boolean> =>
  callAsync(HidD_SetFeature, handle, buffer, length) as Promise<boolean>
const hidD_GetFeatureAsync = (handle: unknown, buffer: Buffer, length: number): Promise<boolean> =>
  callAsync(HidD_GetFeature, handle, buffer, length) as Promise<boolean>

function readWideString(
  reader: (handle: unknown, buffer: Buffer, length: number) => boolean,
  handle: unknown,
): string | null {
  const buffer = Buffer.alloc(512)
  if (!reader(handle, buffer, buffer.length)) return null
  const text = buffer.toString('utf16le')
  const end = text.indexOf('\u0000')
  const value = (end >= 0 ? text.slice(0, end) : text).trim()
  return value || null
}

function readInterface(path: string): HidInterfaceInfo | null {
  const handle = CreateFileW(path, 0, FILE_SHARE_READ | FILE_SHARE_WRITE, null, OPEN_EXISTING, 0, null)
  if (isInvalidHandle(handle)) return null
  try {
    const attributes = { Size: 12, VendorID: 0, ProductID: 0, VersionNumber: 0 }
    if (!HidD_GetAttributes(handle, attributes)) return null

    let usagePage = 0
    let usage = 0
    let inputReportLength = 0
    let outputReportLength = 0
    let featureReportLength = 0
    const preparsed: unknown[] = [null]
    if (HidD_GetPreparsedData(handle, preparsed)) {
      try {
        const caps = {
          Usage: 0,
          UsagePage: 0,
          InputReportByteLength: 0,
          OutputReportByteLength: 0,
          FeatureReportByteLength: 0,
          Reserved: new Array<number>(17).fill(0),
          NumberLinkCollectionNodes: 0,
          NumberInputButtonCaps: 0,
          NumberInputValueCaps: 0,
          NumberInputDataIndices: 0,
          NumberOutputButtonCaps: 0,
          NumberOutputValueCaps: 0,
          NumberOutputDataIndices: 0,
          NumberFeatureButtonCaps: 0,
          NumberFeatureValueCaps: 0,
          NumberFeatureDataIndices: 0,
        }
        if (HidP_GetCaps(preparsed[0], caps) === 0x00110000) {
          usage = caps.Usage
          usagePage = caps.UsagePage
          inputReportLength = caps.InputReportByteLength
          outputReportLength = caps.OutputReportByteLength
          featureReportLength = caps.FeatureReportByteLength
        }
      } finally {
        HidD_FreePreparsedData(preparsed[0])
      }
    }

    const productString = readWideString((h, b, l) => HidD_GetProductString(h, b, l), handle)
    const manufacturer = readWideString((h, b, l) => HidD_GetManufacturerString(h, b, l), handle)
    const serialNumber = readWideString((h, b, l) => HidD_GetSerialNumberString(h, b, l), handle)

    return {
      path,
      vendorId: attributes.VendorID,
      productId: attributes.ProductID,
      usagePage,
      usage,
      inputReportLength,
      outputReportLength,
      featureReportLength,
      productString,
      manufacturer,
      serialNumber,
    }
  } finally {
    CloseHandle(handle)
  }
}

/**
 * Enumerate present HID interfaces. Supplying a vendorId filters by the path's
 * vid_xxxx component before opening the device, so periodic hotplug probes never
 * touch unrelated HID devices (which can block for seconds on descriptor reads).
 */
export function enumerateHidInterfaces(vendorId?: number): HidInterfaceInfo[] {
  const result: HidInterfaceInfo[] = []
  const set = SetupDiGetClassDevsW(
    HID_INTERFACE_GUID,
    null,
    null,
    DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
  )
  if (isInvalidHandle(set)) return result
  try {
    const vendorToken =
      vendorId === undefined
        ? null
        : `vid_${vendorId.toString(16).padStart(4, '0')}`
    for (let index = 0; ; index++) {
      const data = {
        cbSize: 32,
        InterfaceClassGuid: {
          Data1: 0,
          Data2: 0,
          Data3: 0,
          Data4: [0, 0, 0, 0, 0, 0, 0, 0],
        },
        Flags: 0,
        Reserved: 0,
      }
      if (!SetupDiEnumDeviceInterfaces(set, null, HID_INTERFACE_GUID, index, data)) break

      const required = [0]
      SetupDiGetDeviceInterfaceDetailW(set, data, null, 0, required, null)
      if (required[0] <= 0) continue

      const buffer = Buffer.alloc(required[0])
      buffer.writeUInt32LE(8, 0)
      if (!SetupDiGetDeviceInterfaceDetailW(set, data, buffer, required[0], null, null)) continue
      const text = buffer.toString('utf16le', 4)
      const end = text.indexOf('\u0000')
      const path = (end >= 0 ? text.slice(0, end) : text).trim()
      if (!path) continue
      if (vendorToken && !path.toLowerCase().includes(vendorToken)) continue
      const info = readInterface(path)
      if (info) result.push(info)
    }
  } finally {
    SetupDiDestroyDeviceInfoList(set)
  }

  const seen = new Set<string>()
  return result
    .filter((item) => {
      const key = item.path.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort(
      (a, b) =>
        a.vendorId - b.vendorId ||
        a.productId - b.productId ||
        a.usagePage - b.usagePage ||
        a.usage - b.usage,
    )
}

export class HidConnection {
  private writeHandle: unknown = null
  private readHandle: unknown = null
  private canWrite = false
  private closed = false
  private broken = false
  private writeTimeoutMs = HID_WRITE_TIMEOUT_MS
  /** Separate read/control queues, matching HidConnection's _readGate/_controlGate. */
  private readQueue: Promise<unknown> = Promise.resolve()
  private controlQueue: Promise<unknown> = Promise.resolve()

  constructor(
    public readonly info: HidInterfaceInfo,
    options: HidOpenOptions = {},
  ) {
    const read = options.read ?? true
    const write = options.write ?? true
    const access = (read ? GENERIC_READ : 0) | (write ? GENERIC_WRITE : 0)
    const share = options.exclusive ? 0 : FILE_SHARE_READ | FILE_SHARE_WRITE

    // WriteFile uses OVERLAPPED + bounded wait so a stalled firmware write times out cleanly.
    const writeHandle = CreateFileW(
      pathWithPrefix(info.path),
      access,
      share,
      null,
      OPEN_EXISTING,
      FILE_FLAG_OVERLAPPED,
      null,
    )
    if (isInvalidHandle(writeHandle)) {
      const error = GetLastError()
      throw new Error(`Cannot open HID interface (error ${error}): ${info.path}`)
    }
    this.writeHandle = writeHandle
    this.canWrite = write

    if (read) {
      const readHandle = CreateFileW(
        pathWithPrefix(info.path),
        access,
        share,
        null,
        OPEN_EXISTING,
        FILE_FLAG_OVERLAPPED,
        null,
      )
      if (isInvalidHandle(readHandle)) {
        const error = GetLastError()
        CloseHandle(writeHandle)
        this.writeHandle = null
        throw new Error(`Cannot open HID read handle (error ${error}): ${info.path}`)
      }
      this.readHandle = readHandle
    }
  }

  get writable(): boolean {
    return this.canWrite && !this.closed && !this.broken && this.writeHandle !== null
  }

  /** False once a HID operation failed/timed out; the owner must reopen the interface. */
  get healthy(): boolean {
    return !this.closed && !this.broken
  }

  private serialize<T>(task: () => Promise<T> | T, queue: 'read' | 'control'): Promise<T> {
    const current = queue === 'read' ? this.readQueue : this.controlQueue
    const run = current.then(task, task)
    const next = run.then(
      () => undefined,
      () => undefined,
    )
    if (queue === 'read') this.readQueue = next
    else this.controlQueue = next
    return run
  }

  write(report: Uint8Array): Promise<void> {
    return this.serialize(async () => {
      if (this.closed) throw new Error('HID connection was disposed')
      if (!this.writable) throw new Error('HID interface was opened without write access.')
      try {
        await this.writeOverlapped(Buffer.from(report), this.writeTimeoutMs)
      } catch (error) {
        // A timed-out/failed write can leave the HID handle wedged and the serialized
        // control queue blocked. Fail the connection so the probe reopens it.
        this.broken = true
        this.close()
        throw error
      }
    }, 'control')
  }

  private async writeOverlapped(buffer: Buffer, timeoutMs: number): Promise<void> {
    const handle = this.writeHandle
    if (this.closed || handle === null) throw new Error('HID connection was disposed')
    const eventHandle = CreateEventW(null, true, false, null)
    if (isInvalidHandle(eventHandle)) throw new Error(`HID CreateEventW failed (Win32 ${GetLastError()})`)

    let overlapped: bigint | undefined
    let target: bigint | undefined
    let pending = false
    let timedOut = false
    const transferred = [0]
    try {
      // Windows reads the OVERLAPPED struct and report bytes asynchronously after
      // WriteFile returns ERROR_IO_PENDING, so both must live in native memory.
      overlapped = koffi.alloc(TWOINHUB_OVERLAPPED, 1)
      target = koffi.alloc('uint8', buffer.length)
      koffi.encode(target, koffi.array('uint8', buffer.length), Array.from(buffer))
      koffi.encode(overlapped, TWOINHUB_OVERLAPPED, {
        Internal: 0,
        InternalHigh: 0,
        Offset: 0,
        OffsetHigh: 0,
        hEvent: koffi.address(eventHandle),
      })
      let cancelling = false
      if (!WriteFile(handle, target, buffer.length, null, overlapped)) {
        const error = GetLastError()
        if (error !== ERROR_IO_PENDING) throw new Error(`HID WriteFile failed (Win32 ${error})`)
        pending = true
        const deadline = Date.now() + Math.max(1, timeoutMs)
        while (true) {
          const wait = Math.max(0, Math.min(deadline - Date.now(), 5))
          const state = WaitForSingleObject(eventHandle, wait)
          if (state === WAIT_OBJECT_0) break
          if (state !== WAIT_TIMEOUT) throw new Error(`HID WaitForSingleObject failed (Win32 ${GetLastError()})`)
          if (this.closed || Date.now() >= deadline) {
            cancelling = true
            timedOut = !this.closed
            if (!CancelIoEx(handle, overlapped)) {
              const code = GetLastError()
              // The write may have completed between the deadline and cancellation.
              if (code !== ERROR_NOT_FOUND) throw new Error(`HID CancelIoEx failed (Win32 ${code})`)
            }
            break
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 0))
        }
      }

      // Cancellation is asynchronous: wait for the final status before freeing buffers.
      if (!GetOverlappedResult(handle, overlapped, transferred, cancelling)) {
        const code = GetLastError()
        pending = code === ERROR_IO_INCOMPLETE
        if (cancelling && code === ERROR_OPERATION_ABORTED) {
          throw new Error(
            timedOut
              ? `HID write timed out after ${timeoutMs}ms for ${this.info.path}`
              : 'HID connection was closed during write',
          )
        }
        throw new Error(`HID GetOverlappedResult failed (Win32 ${code})`)
      }
      pending = false
      if (transferred[0] !== buffer.length) {
        throw new Error(`HID short write ${transferred[0]}/${buffer.length} for ${this.info.path}`)
      }
    } finally {
      if (pending) {
        CancelIoEx(handle, overlapped)
        GetOverlappedResult(handle, overlapped, transferred, true)
      }
      if (target !== undefined) koffi.free(target)
      if (overlapped !== undefined) koffi.free(overlapped)
      CloseHandle(eventHandle)
    }
  }

  read(buffer: Uint8Array, timeoutMs: number): Promise<number> {
    return this.serialize(() => this.readOverlapped(buffer, timeoutMs), 'read')
  }

  private async readOverlapped(buffer: Uint8Array, timeoutMs: number): Promise<number> {
    // close() clears this.readHandle but defers CloseHandle until the read queue settles.
    const handle = this.readHandle
    if (this.closed || handle === null || buffer.length === 0) return 0
    const eventHandle = CreateEventW(null, true, false, null)
    if (isInvalidHandle(eventHandle)) throw new Error(`HID CreateEventW failed (Win32 ${GetLastError()})`)

    let overlapped: bigint | undefined
    let target: bigint | undefined
    let pending = false
    const transferred = [0]
    try {
      // Windows retains BOTH pointers after ReadFile returns ERROR_IO_PENDING.
      // A marshalled JS object would give GetOverlappedResult a stale STATUS_PENDING copy.
      overlapped = koffi.alloc(TWOINHUB_OVERLAPPED, 1)
      target = koffi.alloc('uint8', buffer.length)
      koffi.encode(overlapped, TWOINHUB_OVERLAPPED, {
        Internal: 0,
        InternalHigh: 0,
        Offset: 0,
        OffsetHigh: 0,
        hEvent: koffi.address(eventHandle),
      })
      let cancelling = false
      if (!ReadFile(handle, target, buffer.length, null, overlapped)) {
        const error = GetLastError()
        if (error !== ERROR_IO_PENDING) throw new Error(`HID ReadFile failed (Win32 ${error})`)
        pending = true
        const deadline = Date.now() + Math.max(0, timeoutMs)
        while (true) {
          const wait = Math.max(0, Math.min(deadline - Date.now(), 5))
          const state = WaitForSingleObject(eventHandle, wait)
          if (state === WAIT_OBJECT_0) break
          if (state !== WAIT_TIMEOUT) throw new Error(`HID WaitForSingleObject failed (Win32 ${GetLastError()})`)
          if (this.closed || Date.now() >= deadline) {
            cancelling = true
            if (!CancelIoEx(handle, overlapped)) {
              const code = GetLastError()
              // The report may have completed between the timeout and cancellation.
              if (code !== ERROR_NOT_FOUND) throw new Error(`HID CancelIoEx failed (Win32 ${code})`)
            }
            break
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 0))
        }
      }

      // Cancellation is asynchronous. Collect its final status before freeing either pointer.
      if (!GetOverlappedResult(handle, overlapped, transferred, cancelling)) {
        const code = GetLastError()
        pending = code === ERROR_IO_INCOMPLETE
        if (cancelling && code === ERROR_OPERATION_ABORTED) return 0
        throw new Error(`HID GetOverlappedResult failed (Win32 ${code})`)
      }
      pending = false
      const count = Math.min(transferred[0], buffer.length)
      if (count > 0) buffer.set(koffi.decode(target, 'uint8', count))
      return count
    } finally {
      if (pending) {
        CancelIoEx(handle, overlapped)
        GetOverlappedResult(handle, overlapped, transferred, true)
      }
      if (target !== undefined) koffi.free(target)
      if (overlapped !== undefined) koffi.free(overlapped)
      CloseHandle(eventHandle)
    }
  }

  async getFeature(reportId: number, length: number): Promise<Buffer> {
    return this.serialize(async () => {
      if (this.closed) throw new Error('HID connection was disposed')
      if (this.info.featureReportLength === 0) {
        throw new Error('HID interface has no feature reports.')
      }
      const size = Math.max(Math.max(length, 1), this.info.featureReportLength)
      const buffer = Buffer.alloc(size)
      buffer[0] = reportId
      // Run HidD_GetFeature on a koffi worker thread: a stalled firmware call
      // (error 121) must not block the utilityProcess event loop and queued commands.
      let ok = false
      try {
        ok = await hidD_GetFeatureAsync(this.writeHandle, buffer, size)
      } catch (error) {
        this.broken = true
        this.close()
        throw error
      }
      if (!ok) {
        this.broken = true
        this.close()
        throw new Error(`HID feature read failed (async) for ${this.info.path}`)
      }
      return buffer
    }, 'control')
  }

  async setFeature(report: Uint8Array): Promise<void> {
    return this.serialize(async () => {
      if (this.closed) throw new Error('HID connection was disposed')
      if (this.info.featureReportLength === 0) {
        throw new Error('HID interface has no feature reports.')
      }
      if (!this.writable) throw new Error('HID interface was opened without write access.')
      const buffer = Buffer.from(report)
      let ok = false
      try {
        ok = await hidD_SetFeatureAsync(this.writeHandle, buffer, buffer.length)
      } catch (error) {
        this.broken = true
        this.close()
        throw error
      }
      if (!ok) {
        this.broken = true
        this.close()
        throw new Error(`HID feature write failed (async) for ${this.info.path}`)
      }
    }, 'control')
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    const writeHandle = this.writeHandle
    const readHandle = this.readHandle
    this.writeHandle = null
    this.readHandle = null
    const release = (): void => {
      if (writeHandle !== null) CloseHandle(writeHandle)
      if (readHandle !== null) CloseHandle(readHandle)
    }
    // Feature operations run on koffi worker threads and reads use OVERLAPPED I/O;
    // wait for BOTH queues so no callback touches a handle after CloseHandle.
    void Promise.allSettled([this.controlQueue, this.readQueue]).then(release)
  }
}

/** Device paths returned by SetupDi may omit the \\?\ prefix needed by CreateFile. */
export function pathWithPrefix(path: string): string {
  if (path.startsWith('\\\\?\\')) return path
  if (/^\\\\\?\\/.test(path)) return path
  return path.startsWith('\\\\.\\') ? path : `\\\\?\\${path}`
}

export function hidIdentityHash(identity: string): string {
  return createHash('sha256').update(identity, 'utf8').digest('hex').slice(0, 12).toUpperCase()
}