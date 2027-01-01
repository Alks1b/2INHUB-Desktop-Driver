import type { ModuleHidFilter } from '@shared/module'

import { resolveKoffi } from './koffi-loader'

/**
 * Lightweight HID interface presence for the Electron shell.
 *
 * The shell only enumerates SetupAPI HID interfaces and reads their preparsed
 * caps, so it can tell which installed modules *might* own a currently attached
 * device before spawning their utility-process backends. Authoritative model
 * identity is still verified by each module's own host; this layer is purely a
 * "is there a matching interface present?" pre-filter.
 *
 * It never opens read/write data paths and never sends commands. koffi is loaded
 * lazily (only when a probe runs and a declared filter key is present), keeping
 * the shell's startup memory footprint unchanged. If enumeration is unavailable
 * (non-Windows or native loader failure) the scanner returns `null`, and callers
 * fail open by activating modules eager as before.
 */
export interface PresentHidInterface {
  path: string
  vendorId: number
  productId: number
  usagePage: number
  usage: number
  featureReportLength: number
  outputReportLength: number
}

/** Canonical `VVVV:PPPP` (uppercase hex) parsed from an interface path. */
export function productKeyFromPath(path: string): string | null {
  const match = /vid_([0-9a-f]{1,4})&pid_([0-9a-f]{1,4})/i.exec(path)
  if (!match) return null
  return `${match[1].toUpperCase().padStart(4, '0')}:${match[2].toUpperCase().padStart(4, '0')}`
}

function parseHex4(value: string | undefined): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = /^(?:0x)?([0-9a-fA-F]{1,4})$/i.exec(trimmed)
  if (!match) return null
  return Number.parseInt(match[1], 16)
}

/** Distinct canonical `VVVV:PPPP` keys declared by any installed module filter. */
export function collectProductKeys(
  modules: Iterable<readonly ModuleHidFilter[]>,
): Set<string> {
  const keys = new Set<string>()
  for (const filters of modules) {
    for (const filter of filters) {
      const vendor = parseHex4(filter.vendorId)
      const product = parseHex4(filter.productId)
      if (vendor === null || product === null) continue
      keys.add(
        `${vendor.toString(16).toUpperCase().padStart(4, '0')}:${product
          .toString(16)
          .toUpperCase()
          .padStart(4, '0')}`,
      )
    }
  }
  return keys
}

/** True when a manifest filter matches one present interface's declared fields. */
export function hidFilterMatchesInterface(
  filter: ModuleHidFilter,
  iface: PresentHidInterface,
): boolean {
  const vendor = parseHex4(filter.vendorId)
  const product = parseHex4(filter.productId)
  if (vendor === null || product === null) return false
  if (vendor !== iface.vendorId || product !== iface.productId) return false
  if (filter.usagePage !== undefined) {
    const usagePage = parseHex4(filter.usagePage)
    if (usagePage === null || usagePage !== iface.usagePage) return false
  }
  if (filter.usage !== undefined) {
    const usage = parseHex4(filter.usage)
    if (usage === null || usage !== iface.usage) return false
  }
  return true
}

export function moduleHasPresentHid(
  filters: readonly ModuleHidFilter[],
  interfaces: readonly PresentHidInterface[],
): boolean {
  if (filters.length === 0) return false
  return interfaces.some((iface) => filters.some((filter) => hidFilterMatchesInterface(filter, iface)))
}

// ------------------------------------------------------------------ native FFI

interface NativeStructCaps {
  Usage: number
  UsagePage: number
  InputReportByteLength: number
  OutputReportByteLength: number
  FeatureReportByteLength: number
  Reserved: number[]
  NumberLinkCollectionNodes: number
  NumberInputButtonCaps: number
  NumberInputValueCaps: number
  NumberInputDataIndices: number
  NumberOutputButtonCaps: number
  NumberOutputValueCaps: number
  NumberOutputDataIndices: number
  NumberFeatureButtonCaps: number
  NumberFeatureValueCaps: number
  NumberFeatureDataIndices: number
}

interface NativeHid {
  setupDiGetClassDevs(vendorFilter: boolean): unknown
  setupDiEnumDeviceInterfaces(
    set: unknown,
    index: number,
    data: Record<string, unknown>,
  ): boolean
  setupDiGetDeviceInterfaceDetail(
    set: unknown,
    data: Record<string, unknown>,
    buffer: Buffer | null,
    size: number,
    required: number[],
  ): boolean
  setupDiDestroyDeviceInfoList(set: unknown): boolean
  createFile(path: string): unknown
  closeHandle(handle: unknown): boolean
  getPreparsedData(handle: unknown, out: unknown[]): boolean
  getCaps(preparsed: unknown, caps: NativeStructCaps): number
  freePreparsedData(preparsed: unknown): boolean
  isInvalidHandle(handle: unknown): boolean
}

const HID_INTERFACE_GUID = {
  Data1: 0x4d1e55b2,
  Data2: 0xf16f,
  Data3: 0x11cf,
  Data4: [0x88, 0xcb, 0x00, 0x11, 0x11, 0x00, 0x00, 0x30],
}
const DIGCF_PRESENT = 0x02
const DIGCF_DEVICEINTERFACE = 0x10
const FILE_SHARE_READ = 1
const FILE_SHARE_WRITE = 2
const OPEN_EXISTING = 3
const INVALID_HANDLE = 0xffffffffffffffffn

let nativeCache: NativeHid | null | false | undefined

function loadNativeHid(appPath: string | undefined): NativeHid | null {
  if (nativeCache !== undefined) return nativeCache || null
  try {
    const koffi = resolveKoffi(appPath) as
      | {
          struct: (name: string, def: Record<string, unknown>) => unknown
          array: (type: string, count: number) => unknown
          load: (path: string) => { func: (signature: string) => (...args: unknown[]) => unknown }
          address: (handle: unknown) => unknown
        }
      | null
    if (!koffi) {
      nativeCache = false
      return null
    }
    const guid = koffi.struct('TWOHUB_HID_GUID', {
      Data1: 'uint32',
      Data2: 'uint16',
      Data3: 'uint16',
      Data4: koffi.array('uint8', 8),
    })
    koffi.struct('TWOHUB_HID_SP_DEVICE_INTERFACE_DATA', {
      cbSize: 'uint32',
      InterfaceClassGuid: guid,
      Flags: 'uint32',
      Reserved: 'uintptr',
    })
    koffi.struct('TWOHUB_HIDP_CAPS', {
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
    const setupapi = koffi.load('setupapi.dll')
    const hid = koffi.load('hid.dll')
    const kernel = koffi.load('kernel32.dll')
    const setupDiGetClassDevsW = setupapi.func(
      'void * __stdcall SetupDiGetClassDevsW(TWOHUB_HID_GUID *ClassGuid, str16 Enumerator, void *hwndParent, uint32 Flags)',
    )
    const setupDiEnumDeviceInterfaces = setupapi.func(
      'bool __stdcall SetupDiEnumDeviceInterfaces(void *DeviceInfoSet, void *DeviceInfoData, TWOHUB_HID_GUID *InterfaceClassGuid, uint32 MemberIndex, _Inout_ TWOHUB_HID_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData)',
    )
    const setupDiGetDeviceInterfaceDetailW = setupapi.func(
      'bool __stdcall SetupDiGetDeviceInterfaceDetailW(void *DeviceInfoSet, TWOHUB_HID_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData, void *DeviceInterfaceDetailData, uint32 DeviceInterfaceDetailDataSize, _Out_ uint32 *RequiredSize, void *DeviceInfoData)',
    )
    const setupDiDestroyDeviceInfoList = setupapi.func(
      'bool __stdcall SetupDiDestroyDeviceInfoList(void *DeviceInfoSet)',
    )
    const createFileW = kernel.func(
      'void * __stdcall CreateFileW(str16 lpFileName, uint32 dwDesiredAccess, uint32 dwShareMode, void *lpSecurityAttributes, uint32 dwCreationDisposition, uint32 dwFlagsAndAttributes, void *hTemplateFile)',
    )
    const closeHandle = kernel.func('bool __stdcall CloseHandle(void *hObject)')
    const hidDGetPreparsedData = hid.func(
      'bool __stdcall HidD_GetPreparsedData(void *HidDeviceObject, _Out_ void **PreparsedData)',
    )
    const hidPGetCaps = hid.func(
      'int32 __stdcall HidP_GetCaps(void *PreparsedData, _Out_ TWOHUB_HIDP_CAPS *Capabilities)',
    )
    const hidDFreePreparsedData = hid.func('bool __stdcall HidD_FreePreparsedData(void *PreparsedData)')

    const native: NativeHid = {
      setupDiGetClassDevs: () =>
        setupDiGetClassDevsW(HID_INTERFACE_GUID, null, null, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE),
      setupDiEnumDeviceInterfaces: (set, index, data) =>
        Boolean(
          (setupDiEnumDeviceInterfaces as unknown as (
            a: unknown,
            b: unknown,
            c: unknown,
            d: number,
            e: unknown,
          ) => boolean)(set, null, HID_INTERFACE_GUID, index, data),
        ),
      setupDiGetDeviceInterfaceDetail: (set, data, buffer, size, required) =>
        Boolean(
          (setupDiGetDeviceInterfaceDetailW as unknown as (
            a: unknown,
            b: unknown,
            c: unknown,
            d: number,
            e: number[],
            f: unknown,
          ) => boolean)(set, data, buffer, size, required, null),
        ),
      setupDiDestroyDeviceInfoList: (set) =>
        Boolean(
          (setupDiDestroyDeviceInfoList as unknown as (a: unknown) => boolean)(set),
        ),
      createFile: (path) => createFileW(path, 0, FILE_SHARE_READ | FILE_SHARE_WRITE, null, OPEN_EXISTING, 0, null),
      closeHandle: (handle) => Boolean((closeHandle as unknown as (a: unknown) => boolean)(handle)),
      getPreparsedData: (handle, out) =>
        Boolean((hidDGetPreparsedData as unknown as (a: unknown, b: unknown[]) => boolean)(handle, out)),
      getCaps: (preparsed, caps) =>
        Number(
          (hidPGetCaps as unknown as (a: unknown, b: NativeStructCaps) => number)(preparsed, caps),
        ),
      freePreparsedData: (preparsed) =>
        Boolean((hidDFreePreparsedData as unknown as (a: unknown) => boolean)(preparsed)),
      isInvalidHandle: (handle) => {
        if (!handle) return true
        try {
          return koffi.address(handle) === INVALID_HANDLE
        } catch {
          return true
        }
      },
    }
    nativeCache = native
    return native
  } catch (error) {
    console.warn('[hid-presence] native HID library unavailable:', error)
    nativeCache = false
    return null
  }
}

function readInterfaceCaps(
  native: NativeHid,
  path: string,
): { usagePage: number; usage: number; featureReportLength: number; outputReportLength: number } | null {
  const fullPath = path.startsWith('\\\\?\\') ? path : `\\\\?\\${path}`
  const handle = native.createFile(fullPath)
  if (handle === null || handle === undefined || native.isInvalidHandle(handle)) return null
  try {
    const preparsed: unknown[] = [null]
    if (!native.getPreparsedData(handle, preparsed)) return null
    try {
      const caps: NativeStructCaps = {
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
      if (native.getCaps(preparsed[0], caps) !== 0x00110000) return null
      return {
        usagePage: caps.UsagePage,
        usage: caps.Usage,
        featureReportLength: caps.FeatureReportByteLength,
        outputReportLength: caps.OutputReportByteLength,
      }
    } finally {
      native.freePreparsedData(preparsed[0])
    }
  } finally {
    native.closeHandle(handle)
  }
}

/**
 * Scan present HID interfaces whose `VID:PID` is in `wantedProductKeys` (or all
 * if omitted). Returns `null` when probing is not possible on this host.
 */
export function scanPresentHidInterfaces(
  wantedProductKeys?: ReadonlySet<string>,
  appPath?: string,
): PresentHidInterface[] | null {
  if (process.platform !== 'win32') return null
  if (wantedProductKeys && wantedProductKeys.size === 0) return []
  const native = loadNativeHid(appPath)
  if (!native) return null
  try {
    const set = native.setupDiGetClassDevs(true)
    if (!set || native.isInvalidHandle(set)) return []
    const result: PresentHidInterface[] = []
    try {
      for (let index = 0; ; index++) {
        const data = {
          cbSize: 32,
          InterfaceClassGuid: { Data1: 0, Data2: 0, Data3: 0, Data4: [0, 0, 0, 0, 0, 0, 0, 0] },
          Flags: 0,
          Reserved: 0,
        }
        if (!native.setupDiEnumDeviceInterfaces(set, index, data)) break
        const required = [0]
        native.setupDiGetDeviceInterfaceDetail(set, data, null, 0, required)
        if (required[0] <= 0) continue
        const buffer = Buffer.alloc(required[0])
        buffer.writeUInt32LE(8, 0)
        if (!native.setupDiGetDeviceInterfaceDetail(set, data, buffer, required[0], required)) {
          continue
        }
        const text = buffer.toString('utf16le', 4)
        const end = text.indexOf('\u0000')
        const path = (end >= 0 ? text.slice(0, end) : text).trim()
        if (!path) continue
        const key = productKeyFromPath(path)
        if (!key) continue
        if (wantedProductKeys && !wantedProductKeys.has(key)) continue
        const vendorId = Number.parseInt(key.slice(0, 4), 16)
        const productId = Number.parseInt(key.slice(5), 16)
        const caps = readInterfaceCaps(native, path)
        if (!caps) continue
        result.push({
          path,
          vendorId,
          productId,
          usagePage: caps.usagePage,
          usage: caps.usage,
          featureReportLength: caps.featureReportLength,
          outputReportLength: caps.outputReportLength,
        })
      }
    } finally {
      native.setupDiDestroyDeviceInfoList(set)
    }
    return result
  } catch (error) {
    console.warn('[hid-presence] HID enumeration failed:', error)
    return null
  }
}
