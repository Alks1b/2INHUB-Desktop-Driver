Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let node_crypto = require("node:crypto");
let node_fs_promises = require("node:fs/promises");
let node_path = require("node:path");
const require_device_identity = require("./chunks/device-identity-B1Wu4i8s.cjs");
let node_module = require("node:module");
/** Decode G5 power reply [percent, flags]. Byte 0 must be a whole percentage 0..100. */
function decodeG5Battery(percentByte, flags) {
	if (!Number.isInteger(percentByte) || percentByte < 0 || percentByte > 100) return {
		percent: null,
		charging: false,
		state: "unknown",
		flags
	};
	const hi = flags & 240;
	const lo = flags & 15;
	const state = hi === 0 && lo === 1 ? "battery" : hi !== 0 && lo === 0 ? "charging" : hi !== 0 && lo === 1 ? "charged" : "unknown";
	return {
		percent: percentByte,
		charging: state === "charging",
		state,
		flags
	};
}
/** 1-byte checksum over bytes 0..18 (wireless packets). */
function wirelessChecksum(frame) {
	let sum = 0;
	for (let i = 0; i < 19 && i < frame.length; i++) sum += frame[i];
	return sum & 255;
}
function buildWirelessFrame(command, total, index, operation, length, data, offset = 0) {
	const frame = /* @__PURE__ */ new Uint8Array(20);
	frame[0] = 19;
	frame[1] = command & 255;
	frame[2] = total & 255;
	frame[3] = index & 255;
	frame[4] = ((operation & 15) << 4 | length & 15) & 255;
	if (length > 0 && offset + length <= data.length) {
		const take = Math.min(14, length);
		for (let i = 0; i < take; i++) frame[5 + i] = data[offset + i];
	}
	frame[19] = wirelessChecksum(frame);
	return frame;
}
Uint8Array.from([
	255,
	0,
	0,
	0,
	255,
	0,
	0,
	0,
	255,
	255,
	255,
	0,
	255,
	0,
	255,
	0,
	255,
	255,
	255,
	255,
	255
]);
Uint8Array.from([90, 165]);
// module-src/kit/node/node-module.ts
var koffiInstance = null;
/**
* Resolve a runtime npm package from the Electron app's node_modules even though
* the utilityProcess entry lives under modules/<id>/backend (outside app.asar).
* Falls back to normal Node resolution for standalone probes.
*/
function loadAppModule(name) {
	const attempts = [];
	const appPath = Reflect.get(globalThis, "process")?.env?.["TWOINHUB_APP_PATH"];
	if (appPath) attempts.push(() => {
		return (0, node_module.createRequire)((0, node_path.join)(appPath, "package.json"))(name);
	});
	attempts.push(() => {
		return require(name);
	});
	let lastError;
	for (const attempt of attempts) try {
		return attempt();
	} catch (error) {
		lastError = error;
	}
	throw lastError instanceof Error ? lastError : /* @__PURE__ */ new Error(`Cannot load module ${name}`);
}
function loadKoffi() {
	if (!koffiInstance) koffiInstance = loadAppModule("koffi");
	return koffiInstance;
}
// module-src/kit/node/hid-native.ts
var koffi$1 = loadKoffi();
var GUID = koffi$1.struct("TWOINHUB_GUID", {
	Data1: "uint32",
	Data2: "uint16",
	Data3: "uint16",
	Data4: koffi$1.array("uint8", 8)
});
koffi$1.struct("TWOINHUB_SP_DEVICE_INTERFACE_DATA", {
	cbSize: "uint32",
	InterfaceClassGuid: GUID,
	Flags: "uint32",
	Reserved: "uintptr"
});
koffi$1.struct("TWOINHUB_HIDD_ATTRIBUTES", {
	Size: "uint32",
	VendorID: "uint16",
	ProductID: "uint16",
	VersionNumber: "uint16"
});
koffi$1.struct("TWOINHUB_HIDP_CAPS", {
	Usage: "uint16",
	UsagePage: "uint16",
	InputReportByteLength: "uint16",
	OutputReportByteLength: "uint16",
	FeatureReportByteLength: "uint16",
	Reserved: koffi$1.array("uint16", 17),
	NumberLinkCollectionNodes: "uint16",
	NumberInputButtonCaps: "uint16",
	NumberInputValueCaps: "uint16",
	NumberInputDataIndices: "uint16",
	NumberOutputButtonCaps: "uint16",
	NumberOutputValueCaps: "uint16",
	NumberOutputDataIndices: "uint16",
	NumberFeatureButtonCaps: "uint16",
	NumberFeatureValueCaps: "uint16",
	NumberFeatureDataIndices: "uint16"
});
var TWOINHUB_OVERLAPPED = koffi$1.struct("TWOINHUB_OVERLAPPED", {
	Internal: "uintptr",
	InternalHigh: "uintptr",
	Offset: "uint32",
	OffsetHigh: "uint32",
	hEvent: "uintptr"
});
var setupapi = koffi$1.load("setupapi.dll");
var hid = koffi$1.load("hid.dll");
var kernel$1 = koffi$1.load("kernel32.dll");
var SetupDiGetClassDevsW = setupapi.func("void * __stdcall SetupDiGetClassDevsW(TWOINHUB_GUID *ClassGuid, str16 Enumerator, void *hwndParent, uint32 Flags)");
var SetupDiEnumDeviceInterfaces = setupapi.func("bool __stdcall SetupDiEnumDeviceInterfaces(void *DeviceInfoSet, void *DeviceInfoData, TWOINHUB_GUID *InterfaceClassGuid, uint32 MemberIndex, _Inout_ TWOINHUB_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData)");
var SetupDiGetDeviceInterfaceDetailW = setupapi.func("bool __stdcall SetupDiGetDeviceInterfaceDetailW(void *DeviceInfoSet, TWOINHUB_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData, void *DeviceInterfaceDetailData, uint32 DeviceInterfaceDetailDataSize, _Out_ uint32 *RequiredSize, void *DeviceInfoData)");
var SetupDiDestroyDeviceInfoList = setupapi.func("bool __stdcall SetupDiDestroyDeviceInfoList(void *DeviceInfoSet)");
var CreateFileW = kernel$1.func("void * __stdcall CreateFileW(str16 lpFileName, uint32 dwDesiredAccess, uint32 dwShareMode, void *lpSecurityAttributes, uint32 dwCreationDisposition, uint32 dwFlagsAndAttributes, void *hTemplateFile)");
var CloseHandle = kernel$1.func("bool __stdcall CloseHandle(void *hObject)");
var GetLastError = kernel$1.func("uint32 __stdcall GetLastError()");
var CreateEventW = kernel$1.func("void * __stdcall CreateEventW(void *lpEventAttributes, bool bManualReset, bool bInitialState, str16 lpName)");
var WaitForSingleObject = kernel$1.func("uint32 __stdcall WaitForSingleObject(void *hHandle, uint32 dwMilliseconds)");
var WriteFile = kernel$1.func("bool __stdcall WriteFile(void *hFile, uint8 *lpBuffer, uint32 nNumberOfBytesToWrite, _Out_ uint32 *lpNumberOfBytesWritten, void *lpOverlapped)");
var ReadFile = kernel$1.func("bool __stdcall ReadFile(void *hFile, _Inout_ uint8 *lpBuffer, uint32 nNumberOfBytesToRead, _Out_ uint32 *lpNumberOfBytesRead, void *lpOverlapped)");
var GetOverlappedResult = kernel$1.func("bool __stdcall GetOverlappedResult(void *hFile, void *lpOverlapped, _Out_ uint32 *lpNumberOfBytesTransferred, bool bWait)");
var CancelIoEx = kernel$1.func("bool __stdcall CancelIoEx(void *hFile, void *lpOverlapped)");
var HidD_GetAttributes = hid.func("bool __stdcall HidD_GetAttributes(void *HidDeviceObject, _Out_ TWOINHUB_HIDD_ATTRIBUTES *Attributes)");
var HidD_GetPreparsedData = hid.func("bool __stdcall HidD_GetPreparsedData(void *HidDeviceObject, _Out_ void **PreparsedData)");
var HidP_GetCaps = hid.func("int32 __stdcall HidP_GetCaps(void *PreparsedData, _Out_ TWOINHUB_HIDP_CAPS *Capabilities)");
var HidD_FreePreparsedData = hid.func("bool __stdcall HidD_FreePreparsedData(void *PreparsedData)");
var HidD_GetProductString = hid.func("bool __stdcall HidD_GetProductString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)");
var HidD_GetManufacturerString = hid.func("bool __stdcall HidD_GetManufacturerString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)");
var HidD_GetSerialNumberString = hid.func("bool __stdcall HidD_GetSerialNumberString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)");
var HidD_GetFeature = hid.func("bool __stdcall HidD_GetFeature(void *HidDeviceObject, _Inout_ uint8 *Buffer, uint32 BufferLength)");
var HidD_SetFeature = hid.func("bool __stdcall HidD_SetFeature(void *HidDeviceObject, uint8 *Buffer, uint32 BufferLength)");
var HID_INTERFACE_GUID = {
	Data1: 0x4d1e55b2,
	Data2: 61807,
	Data3: 4559,
	Data4: [
		136,
		203,
		0,
		17,
		17,
		0,
		0,
		48
	]
};
var GENERIC_READ = 0x80000000;
var GENERIC_WRITE = 0x40000000;
var OPEN_EXISTING = 3;
var FILE_FLAG_OVERLAPPED = 0x40000000;
var ERROR_OPERATION_ABORTED = 995;
var ERROR_IO_INCOMPLETE = 996;
var ERROR_IO_PENDING = 997;
var ERROR_NOT_FOUND = 1168;
var WAIT_OBJECT_0 = 0;
var WAIT_TIMEOUT = 258;
var INVALID_HANDLE = 18446744073709551615n;
/** A stalled HID interrupt write must never block the host/IPC queues indefinitely. */
var HID_WRITE_TIMEOUT_MS = 1500;
function isInvalidHandle(handle) {
	if (!handle) return true;
	try {
		return koffi$1.address(handle) === INVALID_HANDLE;
	} catch {
		return true;
	}
}
/** Promise wrapper over koffi's worker-thread FFI call. */
function callAsync(fn, ...args) {
	return new Promise((resolve, reject) => {
		fn.async(...args, (err, result) => {
			if (err) reject(err instanceof Error ? err : new Error(String(err)));
			else resolve(result);
		});
	});
}
var hidD_SetFeatureAsync = (handle, buffer, length) => callAsync(HidD_SetFeature, handle, buffer, length);
var hidD_GetFeatureAsync = (handle, buffer, length) => callAsync(HidD_GetFeature, handle, buffer, length);
function readWideString(reader, handle) {
	const buffer = Buffer.alloc(512);
	if (!reader(handle, buffer, buffer.length)) return null;
	const text = buffer.toString("utf16le");
	const end = text.indexOf("\0");
	return (end >= 0 ? text.slice(0, end) : text).trim() || null;
}
function readInterface(path) {
	const handle = CreateFileW(path, 0, 3, null, OPEN_EXISTING, 0, null);
	if (isInvalidHandle(handle)) return null;
	try {
		const attributes = {
			Size: 12,
			VendorID: 0,
			ProductID: 0,
			VersionNumber: 0
		};
		if (!HidD_GetAttributes(handle, attributes)) return null;
		let usagePage = 0;
		let usage = 0;
		let inputReportLength = 0;
		let outputReportLength = 0;
		let featureReportLength = 0;
		const preparsed = [null];
		if (HidD_GetPreparsedData(handle, preparsed)) try {
			const caps = {
				Usage: 0,
				UsagePage: 0,
				InputReportByteLength: 0,
				OutputReportByteLength: 0,
				FeatureReportByteLength: 0,
				Reserved: new Array(17).fill(0),
				NumberLinkCollectionNodes: 0,
				NumberInputButtonCaps: 0,
				NumberInputValueCaps: 0,
				NumberInputDataIndices: 0,
				NumberOutputButtonCaps: 0,
				NumberOutputValueCaps: 0,
				NumberOutputDataIndices: 0,
				NumberFeatureButtonCaps: 0,
				NumberFeatureValueCaps: 0,
				NumberFeatureDataIndices: 0
			};
			if (HidP_GetCaps(preparsed[0], caps) === 1114112) {
				usage = caps.Usage;
				usagePage = caps.UsagePage;
				inputReportLength = caps.InputReportByteLength;
				outputReportLength = caps.OutputReportByteLength;
				featureReportLength = caps.FeatureReportByteLength;
			}
		} finally {
			HidD_FreePreparsedData(preparsed[0]);
		}
		const productString = readWideString((h, b, l) => HidD_GetProductString(h, b, l), handle);
		const manufacturer = readWideString((h, b, l) => HidD_GetManufacturerString(h, b, l), handle);
		const serialNumber = readWideString((h, b, l) => HidD_GetSerialNumberString(h, b, l), handle);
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
			serialNumber
		};
	} finally {
		CloseHandle(handle);
	}
}
/**
* Enumerate present HID interfaces. Supplying a vendorId filters by the path's
* vid_xxxx component before opening the device, so periodic hotplug probes never
* touch unrelated HID devices (which can block for seconds on descriptor reads).
*/
function enumerateHidInterfaces(vendorId) {
	const result = [];
	const set = SetupDiGetClassDevsW(HID_INTERFACE_GUID, null, null, 18);
	if (isInvalidHandle(set)) return result;
	try {
		const vendorToken = vendorId === void 0 ? null : `vid_${vendorId.toString(16).padStart(4, "0")}`;
		for (let index = 0;; index++) {
			const data = {
				cbSize: 32,
				InterfaceClassGuid: {
					Data1: 0,
					Data2: 0,
					Data3: 0,
					Data4: [
						0,
						0,
						0,
						0,
						0,
						0,
						0,
						0
					]
				},
				Flags: 0,
				Reserved: 0
			};
			if (!SetupDiEnumDeviceInterfaces(set, null, HID_INTERFACE_GUID, index, data)) break;
			const required = [0];
			SetupDiGetDeviceInterfaceDetailW(set, data, null, 0, required, null);
			if (required[0] <= 0) continue;
			const buffer = Buffer.alloc(required[0]);
			buffer.writeUInt32LE(8, 0);
			if (!SetupDiGetDeviceInterfaceDetailW(set, data, buffer, required[0], null, null)) continue;
			const text = buffer.toString("utf16le", 4);
			const end = text.indexOf("\0");
			const path = (end >= 0 ? text.slice(0, end) : text).trim();
			if (!path) continue;
			if (vendorToken && !path.toLowerCase().includes(vendorToken)) continue;
			const info = readInterface(path);
			if (info) result.push(info);
		}
	} finally {
		SetupDiDestroyDeviceInfoList(set);
	}
	const seen = /* @__PURE__ */ new Set();
	return result.filter((item) => {
		const key = item.path.toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	}).sort((a, b) => a.vendorId - b.vendorId || a.productId - b.productId || a.usagePage - b.usagePage || a.usage - b.usage);
}
var HidConnection = class {
	info;
	writeHandle = null;
	readHandle = null;
	canWrite = false;
	closed = false;
	broken = false;
	writeTimeoutMs = HID_WRITE_TIMEOUT_MS;
	/** Separate read/control queues, matching HidConnection's _readGate/_controlGate. */
	readQueue = Promise.resolve();
	controlQueue = Promise.resolve();
	constructor(info, options = {}) {
		this.info = info;
		const read = options.read ?? true;
		const write = options.write ?? true;
		const access = (read ? GENERIC_READ : 0) | (write ? GENERIC_WRITE : 0);
		const share = options.exclusive ? 0 : 3;
		const writeHandle = CreateFileW(pathWithPrefix(info.path), access, share, null, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, null);
		if (isInvalidHandle(writeHandle)) {
			const error = GetLastError();
			throw new Error(`Cannot open HID interface (error ${error}): ${info.path}`);
		}
		this.writeHandle = writeHandle;
		this.canWrite = write;
		if (read) {
			const readHandle = CreateFileW(pathWithPrefix(info.path), access, share, null, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, null);
			if (isInvalidHandle(readHandle)) {
				const error = GetLastError();
				CloseHandle(writeHandle);
				this.writeHandle = null;
				throw new Error(`Cannot open HID read handle (error ${error}): ${info.path}`);
			}
			this.readHandle = readHandle;
		}
	}
	get writable() {
		return this.canWrite && !this.closed && !this.broken && this.writeHandle !== null;
	}
	/** False once a HID operation failed/timed out; the owner must reopen the interface. */
	get healthy() {
		return !this.closed && !this.broken;
	}
	serialize(task, queue) {
		const run = (queue === "read" ? this.readQueue : this.controlQueue).then(task, task);
		const next = run.then(() => void 0, () => void 0);
		if (queue === "read") this.readQueue = next;
		else this.controlQueue = next;
		return run;
	}
	write(report) {
		return this.serialize(async () => {
			if (this.closed) throw new Error("HID connection was disposed");
			if (!this.writable) throw new Error("HID interface was opened without write access.");
			try {
				await this.writeOverlapped(Buffer.from(report), this.writeTimeoutMs);
			} catch (error) {
				this.broken = true;
				this.close();
				throw error;
			}
		}, "control");
	}
	async writeOverlapped(buffer, timeoutMs) {
		const handle = this.writeHandle;
		if (this.closed || handle === null) throw new Error("HID connection was disposed");
		const eventHandle = CreateEventW(null, true, false, null);
		if (isInvalidHandle(eventHandle)) throw new Error(`HID CreateEventW failed (Win32 ${GetLastError()})`);
		let overlapped;
		let target;
		let pending = false;
		let timedOut = false;
		const transferred = [0];
		try {
			overlapped = koffi$1.alloc(TWOINHUB_OVERLAPPED, 1);
			target = koffi$1.alloc("uint8", buffer.length);
			koffi$1.encode(target, koffi$1.array("uint8", buffer.length), Array.from(buffer));
			koffi$1.encode(overlapped, TWOINHUB_OVERLAPPED, {
				Internal: 0,
				InternalHigh: 0,
				Offset: 0,
				OffsetHigh: 0,
				hEvent: koffi$1.address(eventHandle)
			});
			let cancelling = false;
			if (!WriteFile(handle, target, buffer.length, null, overlapped)) {
				const error = GetLastError();
				if (error !== ERROR_IO_PENDING) throw new Error(`HID WriteFile failed (Win32 ${error})`);
				pending = true;
				const deadline = Date.now() + Math.max(1, timeoutMs);
				while (true) {
					const state = WaitForSingleObject(eventHandle, Math.max(0, Math.min(deadline - Date.now(), 5)));
					if (state === WAIT_OBJECT_0) break;
					if (state !== WAIT_TIMEOUT) throw new Error(`HID WaitForSingleObject failed (Win32 ${GetLastError()})`);
					if (this.closed || Date.now() >= deadline) {
						cancelling = true;
						timedOut = !this.closed;
						if (!CancelIoEx(handle, overlapped)) {
							const code = GetLastError();
							if (code !== ERROR_NOT_FOUND) throw new Error(`HID CancelIoEx failed (Win32 ${code})`);
						}
						break;
					}
					await new Promise((resolve) => setTimeout(resolve, 0));
				}
			}
			if (!GetOverlappedResult(handle, overlapped, transferred, cancelling)) {
				const code = GetLastError();
				pending = code === ERROR_IO_INCOMPLETE;
				if (cancelling && code === ERROR_OPERATION_ABORTED) throw new Error(timedOut ? `HID write timed out after ${timeoutMs}ms for ${this.info.path}` : "HID connection was closed during write");
				throw new Error(`HID GetOverlappedResult failed (Win32 ${code})`);
			}
			pending = false;
			if (transferred[0] !== buffer.length) throw new Error(`HID short write ${transferred[0]}/${buffer.length} for ${this.info.path}`);
		} finally {
			if (pending) {
				CancelIoEx(handle, overlapped);
				GetOverlappedResult(handle, overlapped, transferred, true);
			}
			if (target !== void 0) koffi$1.free(target);
			if (overlapped !== void 0) koffi$1.free(overlapped);
			CloseHandle(eventHandle);
		}
	}
	read(buffer, timeoutMs) {
		return this.serialize(() => this.readOverlapped(buffer, timeoutMs), "read");
	}
	async readOverlapped(buffer, timeoutMs) {
		const handle = this.readHandle;
		if (this.closed || handle === null || buffer.length === 0) return 0;
		const eventHandle = CreateEventW(null, true, false, null);
		if (isInvalidHandle(eventHandle)) throw new Error(`HID CreateEventW failed (Win32 ${GetLastError()})`);
		let overlapped;
		let target;
		let pending = false;
		const transferred = [0];
		try {
			overlapped = koffi$1.alloc(TWOINHUB_OVERLAPPED, 1);
			target = koffi$1.alloc("uint8", buffer.length);
			koffi$1.encode(overlapped, TWOINHUB_OVERLAPPED, {
				Internal: 0,
				InternalHigh: 0,
				Offset: 0,
				OffsetHigh: 0,
				hEvent: koffi$1.address(eventHandle)
			});
			let cancelling = false;
			if (!ReadFile(handle, target, buffer.length, null, overlapped)) {
				const error = GetLastError();
				if (error !== ERROR_IO_PENDING) throw new Error(`HID ReadFile failed (Win32 ${error})`);
				pending = true;
				const deadline = Date.now() + Math.max(0, timeoutMs);
				while (true) {
					const state = WaitForSingleObject(eventHandle, Math.max(0, Math.min(deadline - Date.now(), 5)));
					if (state === WAIT_OBJECT_0) break;
					if (state !== WAIT_TIMEOUT) throw new Error(`HID WaitForSingleObject failed (Win32 ${GetLastError()})`);
					if (this.closed || Date.now() >= deadline) {
						cancelling = true;
						if (!CancelIoEx(handle, overlapped)) {
							const code = GetLastError();
							if (code !== ERROR_NOT_FOUND) throw new Error(`HID CancelIoEx failed (Win32 ${code})`);
						}
						break;
					}
					await new Promise((resolve) => setTimeout(resolve, 0));
				}
			}
			if (!GetOverlappedResult(handle, overlapped, transferred, cancelling)) {
				const code = GetLastError();
				pending = code === ERROR_IO_INCOMPLETE;
				if (cancelling && code === ERROR_OPERATION_ABORTED) return 0;
				throw new Error(`HID GetOverlappedResult failed (Win32 ${code})`);
			}
			pending = false;
			const count = Math.min(transferred[0], buffer.length);
			if (count > 0) buffer.set(koffi$1.decode(target, "uint8", count));
			return count;
		} finally {
			if (pending) {
				CancelIoEx(handle, overlapped);
				GetOverlappedResult(handle, overlapped, transferred, true);
			}
			if (target !== void 0) koffi$1.free(target);
			if (overlapped !== void 0) koffi$1.free(overlapped);
			CloseHandle(eventHandle);
		}
	}
	async getFeature(reportId, length) {
		return this.serialize(async () => {
			if (this.closed) throw new Error("HID connection was disposed");
			if (this.info.featureReportLength === 0) throw new Error("HID interface has no feature reports.");
			const size = Math.max(Math.max(length, 1), this.info.featureReportLength);
			const buffer = Buffer.alloc(size);
			buffer[0] = reportId;
			let ok = false;
			try {
				ok = await hidD_GetFeatureAsync(this.writeHandle, buffer, size);
			} catch (error) {
				this.broken = true;
				this.close();
				throw error;
			}
			if (!ok) {
				this.broken = true;
				this.close();
				throw new Error(`HID feature read failed (async) for ${this.info.path}`);
			}
			return buffer;
		}, "control");
	}
	async setFeature(report) {
		return this.serialize(async () => {
			if (this.closed) throw new Error("HID connection was disposed");
			if (this.info.featureReportLength === 0) throw new Error("HID interface has no feature reports.");
			if (!this.writable) throw new Error("HID interface was opened without write access.");
			const buffer = Buffer.from(report);
			let ok = false;
			try {
				ok = await hidD_SetFeatureAsync(this.writeHandle, buffer, buffer.length);
			} catch (error) {
				this.broken = true;
				this.close();
				throw error;
			}
			if (!ok) {
				this.broken = true;
				this.close();
				throw new Error(`HID feature write failed (async) for ${this.info.path}`);
			}
		}, "control");
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		const writeHandle = this.writeHandle;
		const readHandle = this.readHandle;
		this.writeHandle = null;
		this.readHandle = null;
		const release = () => {
			if (writeHandle !== null) CloseHandle(writeHandle);
			if (readHandle !== null) CloseHandle(readHandle);
		};
		Promise.allSettled([this.controlQueue, this.readQueue]).then(release);
	}
};
/** Device paths returned by SetupDi may omit the \\?\ prefix needed by CreateFile. */
function pathWithPrefix(path) {
	if (path.startsWith("\\\\?\\")) return path;
	if (/^\\\\\?\\/.test(path)) return path;
	return path.startsWith("\\\\.\\") ? path : `\\\\?\\${path}`;
}
/**
* Verified on a real 258A:0150 dongle (2026-12-29) and matched by the Lingbao
* and KS99 device firmwares: `13 05 01 00 06 <6 PSD bytes> ... 00`.
* Pass `layout: null` to disable decoding for diagnostics-only probing.
*/
var G5_WIRELESS_IDENTITY_LAYOUT = {
	offset: 5,
	length: 6
};
var delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var hexOf$1 = (bytes, max = bytes.length) => Array.from({ length: Math.min(max, bytes.length) }, (_, i) => bytes[i].toString(16).padStart(2, "0")).join("");
function traceLine(trace, line) {
	if (trace) try {
		trace(line);
	} catch {}
}
function enabledTrace(trace) {
	if (trace) return (line) => traceLine(trace, line);
	if (Reflect.get(globalThis, "process")?.env?.["TWOINHUB_G5_TRACE"] === "1") return (line) => console.error("[g5-identity] " + line);
	return () => {};
}
var DEFAULT_TIMING = {
	preSetMs: 15,
	postSetMs: 30,
	pingTimeoutMs: 300,
	replyTimeoutMs: 500,
	pollTimeoutMs: 120
};
/** Wired read-only identity. Bounded, strict envelope validation; never retries with other commands, never reads palette bytes. */
async function readG5WiredIdentity(connection, options = {}) {
	const timing = {
		...DEFAULT_TIMING,
		...options.timing ?? {}
	};
	const trace = enabledTrace(options.trace);
	const header = /* @__PURE__ */ new Uint8Array(520);
	header[0] = 6;
	header[1] = 130;
	header[2] = 1;
	header[3] = 0;
	header[4] = 1;
	header[5] = 0;
	header[6] = 6;
	header[7] = 0;
	trace("wired request: " + hexOf$1(header, 8));
	try {
		await delay(timing.preSetMs);
		await connection.setFeature(header);
		await delay(timing.postSetMs);
		const raw = await connection.getFeature(6, 520);
		const reply = Uint8Array.from(raw);
		const prefix = hexOf$1(reply, 14);
		trace("wired reply (" + reply.length + "B): " + prefix);
		if (reply.length < 14) return {
			status: "unknown",
			reason: "bad-frame",
			rawHex: prefix
		};
		if (reply[0] !== 6 || reply[1] !== 130 || reply[2] !== 1 || reply[3] !== 0 || reply[4] !== 1 || reply[5] !== 0 || reply[6] !== 6 || reply[7] !== 0) return {
			status: "unknown",
			reason: "bad-frame",
			rawHex: prefix
		};
		const bytes = Array.from(reply.subarray(8, 14));
		if (bytes.every((b) => b === 0)) return {
			status: "unknown",
			reason: "zero-identity",
			rawHex: prefix
		};
		return {
			status: "identity",
			bytes,
			rawHex: prefix
		};
	} catch {
		return {
			status: "unknown",
			reason: "transport-error"
		};
	}
}
function isWirelessReportId(byte) {
	return byte === 19;
}
/**
* Read-only wireless identity: bounded ping (0x07) confirmation first, then one
* bounded GET (0x05) request. Never 0x06, never ODS/0x44/0x49, no zero padding.
*/
async function readG5WirelessIdentity(connection, options = {}) {
	const timing = {
		...DEFAULT_TIMING,
		...options.timing ?? {}
	};
	const trace = enabledTrace(options.trace);
	const ping = buildWirelessFrame(7, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0));
	try {
		trace("wireless ping: " + hexOf$1(ping));
		await connection.write(ping);
		let acked = false;
		const pingDeadline = Date.now() + Math.max(0, timing.pingTimeoutMs);
		while (Date.now() < pingDeadline) {
			const buffer = /* @__PURE__ */ new Uint8Array(64);
			let count = 0;
			try {
				count = await connection.read(buffer, Math.max(1, Math.min(timing.pollTimeoutMs, Math.max(1, pingDeadline - Date.now()))));
			} catch {
				continue;
			}
			if (count <= 0) continue;
			if (count !== 20) continue;
			const reply = buffer.subarray(0, 20);
			trace("wireless ping candidate (" + count + "B): " + hexOf$1(reply));
			if (!isWirelessReportId(reply[0])) continue;
			if (reply[19] !== wirelessChecksum(reply)) continue;
			if ((reply[1] & 127) !== 7) continue;
			if ((reply[2] & 128) !== 0) return {
				status: "unknown",
				reason: "device-error",
				rawHex: hexOf$1(reply)
			};
			if (reply[3] !== 0) continue;
			acked = true;
			break;
		}
		if (!acked) return {
			status: "unknown",
			reason: "ping-unconfirmed"
		};
		const request = buildWirelessFrame(5, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0));
		trace("wireless identity request: " + hexOf$1(request));
		await connection.write(request);
		let rawHex;
		const replyDeadline = Date.now() + Math.max(0, timing.replyTimeoutMs);
		while (Date.now() < replyDeadline) {
			const buffer = /* @__PURE__ */ new Uint8Array(64);
			let count = 0;
			try {
				count = await connection.read(buffer, Math.max(1, Math.min(timing.pollTimeoutMs, Math.max(1, replyDeadline - Date.now()))));
			} catch {
				continue;
			}
			if (count <= 0) continue;
			if (count !== 20) continue;
			const reply = buffer.subarray(0, 20);
			rawHex = hexOf$1(reply);
			trace("wireless identity reply: " + rawHex);
			if (!isWirelessReportId(reply[0])) continue;
			if (reply[19] !== wirelessChecksum(reply) && reply[19] !== 0) continue;
			if ((reply[1] & 127) !== 5) continue;
			if ((reply[2] & 128) !== 0) return {
				status: "unknown",
				reason: "device-error",
				rawHex
			};
			if ((reply[2] & 127) !== 1 || reply[3] !== 0) return {
				status: "unknown",
				reason: "bad-frame",
				rawHex
			};
			const payloadLength = reply[4] & 15;
			if (payloadLength < 1 || payloadLength > 14) return {
				status: "unknown",
				reason: "bad-frame",
				rawHex
			};
			const layout = options.layout === void 0 ? G5_WIRELESS_IDENTITY_LAYOUT : options.layout;
			if (layout === null) return {
				status: "unknown",
				reason: "layout-unverified",
				rawHex
			};
			if (layout.length !== 6 || layout.offset < 5 || layout.offset + layout.length > 5 + payloadLength || layout.offset + layout.length > 19) return {
				status: "unknown",
				reason: "bad-frame",
				rawHex
			};
			const bytes = Array.from(reply.subarray(layout.offset, layout.offset + layout.length));
			if (bytes.every((b) => b === 0)) return {
				status: "unknown",
				reason: "zero-identity",
				rawHex
			};
			return {
				status: "identity",
				bytes,
				rawHex
			};
		}
		return {
			status: "unknown",
			reason: "no-reply",
			...rawHex ? { rawHex } : {}
		};
	} catch {
		return {
			status: "unknown",
			reason: "transport-error"
		};
	}
}
// module-src/kit/node/sinowealth-g5-keymap.ts
/** Device KS99 [FN1] factory layer (module-src/kit/node/data/keymap-ks99-default.json, layer 1). */
var KS99_FN1_TABLE_HEX = "0700000400000000000000000700001200000000000000000200007007000005000000000000000000000000070000010200006f07000006000000000000000000000000000000000004002b07000007000000000000000000000000000000000008000b07000008000000000000000000000000000000000008000700000000000000000700000a0000000000000000020002210000000000000000000000000000000000000000020000b60000000000000000000000000000000000000000020000cd0000000000000000000000000000000000000000020000b50000000000000000000000000000000000000000020000e2000000000000004a000000460000000000000000020000ea000000000000004d000000480000000000000000020000e900000000000000470000000000000000000000000700001108070000000000000000000000000000080402000000000000000000000000000000000008030100080302000800000000000000000000000000000000000000080401000802000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000700001400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5";
var usageNames = {};
var usageMap = {
	Esc: 41,
	Tab: 43,
	CapsLk: 57,
	CapsLock: 57,
	Space: 44,
	Backspace: 42,
	Back: 42,
	Enter: 40,
	Insert: 73,
	Ins: 73,
	Delete: 76,
	Del: 76,
	Home: 74,
	End: 77,
	PgUp: 75,
	PgDn: 78,
	Print: 70,
	Pause: 72,
	ScrollLk: 71,
	ScrLk: 71,
	App: 101,
	FN2: 251,
	Left: 80,
	Right: 79,
	Up: 82,
	Down: 81,
	"`": 53,
	"-": 45,
	"=": 46,
	"[": 47,
	"]": 48,
	"\\": 49,
	";": 51,
	"'": 52,
	",": 54,
	".": 55,
	"/": 56,
	NumLk: 83,
	NumLock: 83,
	"Num /": 84,
	"Num/": 84,
	"Num *": 85,
	"Num*": 85,
	"Num -": 86,
	"Num-": 86,
	"Num +": 87,
	"Num+": 87,
	"Num .": 99,
	"Num.": 99,
	"Num Enter": 88,
	F1: 58,
	F2: 59,
	F3: 60,
	F4: 61,
	F5: 62,
	F6: 63,
	F7: 64,
	F8: 65,
	F9: 66,
	F10: 67,
	F11: 68,
	F12: 69,
	Num0: 98,
	Num1: 89,
	Num2: 90,
	Num3: 91,
	Num4: 92,
	Num5: 93,
	Num6: 94,
	Num7: 95,
	Num8: 96,
	Num9: 97,
	"1": 30,
	"2": 31,
	"3": 32,
	"4": 33,
	"5": 34,
	"6": 35,
	"7": 36,
	"8": 37,
	"9": 38,
	"0": 39
};
for (let i = 0; i < 26; i++) {
	usageMap[String.fromCharCode(65 + i)] = 4 + i;
	usageNames[4 + i] = String.fromCharCode(65 + i);
}
var modifierNames = {
	1: "LCtrl",
	2: "LShift",
	4: "LAlt",
	8: "LWin",
	16: "RCtrl",
	32: "RShift",
	64: "RAlt",
	128: "RWin"
};
usageNames[41] = "Esc";
usageNames[43] = "Tab";
usageNames[57] = "CapsLock";
usageNames[44] = "Space";
usageNames[42] = "Backspace";
usageNames[40] = "Enter";
usageNames[73] = "Insert";
usageNames[76] = "Delete";
usageNames[74] = "Home";
usageNames[77] = "End";
usageNames[75] = "PgUp";
usageNames[78] = "PgDn";
usageNames[70] = "Print";
usageNames[72] = "Pause";
usageNames[71] = "ScrollLk";
usageNames[101] = "App";
usageNames[251] = "FN2";
usageNames[83] = "NumLock";
usageNames[80] = "Left";
usageNames[79] = "Right";
usageNames[82] = "Up";
usageNames[81] = "Down";
usageNames[53] = "`";
usageNames[45] = "-";
usageNames[46] = "=";
usageNames[47] = "[";
usageNames[48] = "]";
usageNames[49] = "\\";
usageNames[51] = ";";
usageNames[52] = "'";
usageNames[54] = ",";
usageNames[55] = ".";
usageNames[56] = "/";
for (let i = 0; i < 26; i++) usageNames[4 + i] = String.fromCharCode(65 + i);
for (let i = 0; i < 9; i++) usageNames[30 + i] = String(i + 1);
usageNames[39] = "0";
for (let i = 0; i < 12; i++) usageNames[58 + i] = `F${i + 1}`;
for (let i = 1; i <= 9; i++) usageNames[88 + i] = `Num${i}`;
usageNames[98] = "Num0";
usageNames[84] = "Num /";
usageNames[85] = "Num*";
usageNames[86] = "Num-";
usageNames[87] = "Num+";
usageNames[99] = "Num .";
usageNames[88] = "Num Enter";
/** Assignable target names -> raw firmware slot code (KeymapCodes.AssignCodes). */
var assignCodes = {
	播放: 33554637,
	"播放/暂停": 33554637,
	上一曲: 33554614,
	下一曲: 33554613,
	"音量+": 33554665,
	"音量-": 33554666,
	静音: 33554658,
	邮件: 33554826,
	主页: 33554979,
	收藏夹: 33554986,
	返回: 33554980,
	搜索: 33554977,
	停止: 33554615,
	计算器: 33554834,
	我的电脑: 33554836,
	播放器: 33554819,
	"屏幕亮度+": 33554543,
	"屏幕亮度-": 33554544,
	"Ctrl+C": 65542,
	"Ctrl+V": 65561,
	"Ctrl+X": 65563,
	"Ctrl+Z": 65565,
	"Ctrl+A": 65540,
	"Ctrl+S": 65558,
	"Ctrl+Shift+Esc": 196649,
	"Shift+Tab": 131115,
	"Alt+Tab": 262187,
	"Alt+F4": 277760,
	"Win+D": 524295,
	"Win+L": 524303,
	资源管理器: 524296,
	鼠标左键: 83951616,
	鼠标右键: 84017152,
	鼠标中键: 84148224,
	无功能: 0,
	关闭窗口: 277760,
	任务管理器: 196649,
	锁定计算机: 524303,
	显示桌面: 524295,
	撤销: 65565,
	保存: 65558,
	放大视图: 65582,
	缩小视图: 65581,
	运行命令: 524309,
	"锁 Win 键": 0x7000001,
	锁键盘: 0x7000002,
	复位键盘: 0x7000004,
	应用程序: 0x7000016,
	麦克风: 524299,
	开关键盘小屏幕: 0x700001c,
	切换窗口: 0x7000024,
	切换旋钮功能: 0x700001a,
	"旋钮按键（菜单确认/静音）": 0x700000d,
	恢复默认设置: 0x8ff0000,
	切换主灯光模式: 0x8000000,
	切换侧灯模式: 0x8000002,
	切换主灯光颜色: 0x8020000,
	切换侧灯颜色: 0x8020002,
	切换主灯光亮度: 0x8030001,
	切换侧灯亮度: 0x8030002,
	"主灯光亮度+": 0x8030100,
	"主灯光亮度-": 0x8030200,
	切换灯条速度: 0x8040001,
	切换侧灯速度: 0x8040002,
	"主灯光速度+": 0x8040100,
	"主灯光速度-": 0x8040200,
	灯光DIY: 0x8070000,
	"灯光 DIY": 0x8070000,
	"蓝牙通道 1": 0x7000005,
	"蓝牙通道 2": 0x7000006,
	"蓝牙通道 3": 0x7000007,
	"2.4G 配对": 0x7000008,
	游戏模式: 0x700000a,
	电量指示: 0x7000011,
	显示电量: 0x700000c,
	"Windows 系统模式": 0x7000018,
	"Android 系统模式": 0x7000019,
	"macOS 系统模式": 0x700001a,
	"Linux 系统模式": 0x700001b,
	"旋钮 / 模式键": 0x700001d
};
var comboNames = {};
var mouseNamesByCode = {};
var mediaNamesByCode = {};
for (const [name, code] of Object.entries(assignCodes)) {
	const type = code >>> 24 & 255;
	if (type === 5) mouseNamesByCode[code] ??= name;
	else if (type === 2) mediaNamesByCode[code] ??= name;
	else if (type === 0 && (code >>> 16 & 255) !== 0 && (code & 255) !== 0) comboNames[code] ??= name;
}
comboNames[277760] ??= "Alt+F4";
function decodeCode$1(code) {
	const type = code >>> 24 & 255;
	const b1 = code >>> 16 & 255;
	const b2 = code >>> 8 & 255;
	const b3 = code & 255;
	switch (type) {
		case 0:
			if (b1 === 0) {
				const name = usageNames[b3] ?? `Usage 0x${b3.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "keyboard",
					target: name,
					label: name
				};
			}
			if (code === 524299) return {
				category: "media",
				target: "麦克风",
				label: "麦克风"
			};
			if (b2 === 0 && b3 === 0) {
				const name = modifierNames[b1] ?? `Mod 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "keyboard",
					target: name,
					label: name
				};
			}
			if (comboNames[code]) return {
				category: "combo",
				target: comboNames[code],
				label: comboNames[code]
			};
			{
				const parts = [];
				for (const [bit, name] of Object.entries(modifierNames)) if ((b1 & Number(bit)) !== 0) parts.push(name);
				parts.push(usageNames[b3] ?? `0x${b3.toString(16).toUpperCase().padStart(2, "0")}`);
				const text = parts.join("+");
				return {
					category: "combo",
					target: text,
					label: text
				};
			}
		case 1: {
			const name = {
				1: "关闭窗口",
				2: "锁定计算机",
				3: "运行命令",
				4: "显示桌面",
				5: "放大视图",
				6: "缩小视图",
				7: "任务管理器",
				8: "撤销",
				9: "保存",
				11: "锁 Win 键",
				12: "锁键盘",
				13: "复位键盘"
			}[b1] ?? `常用命令 #${b1}`;
			return {
				category: "command",
				target: name,
				label: name
			};
		}
		case 2:
			if (code === 33554979) return {
				category: "media",
				target: "主页",
				label: "主页"
			};
			if (mediaNamesByCode[code]) return {
				category: "media",
				target: mediaNamesByCode[code],
				label: mediaNamesByCode[code]
			};
			{
				const text = `多媒体 0x${b2.toString(16).toUpperCase().padStart(2, "0")}${b3.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "media",
					target: text,
					label: text
				};
			}
		case 3: {
			const index = b3 + 1;
			return {
				category: "macro",
				target: `M${index}`,
				label: `宏 ${index}`,
				playMode: b1,
				count: b2
			};
		}
		case 5:
			if (mouseNamesByCode[code]) return {
				category: "mouse",
				target: mouseNamesByCode[code],
				label: mouseNamesByCode[code]
			};
			if (b1 === 5) return {
				category: "mouse",
				target: "鼠标扩展功能",
				label: "鼠标扩展功能"
			};
			{
				const text = `鼠标按键 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "mouse",
					target: text,
					label: text
				};
			}
		case 7: {
			const name = {
				0x7000001: "锁 Win 键",
				0x7000002: "锁键盘",
				0x7000004: "复位键盘",
				0x7000005: "蓝牙通道 1",
				0x7000006: "蓝牙通道 2",
				0x7000007: "蓝牙通道 3",
				0x7000008: "2.4G 配对",
				0x700000a: "游戏模式",
				0x700000c: "显示电量",
				0x7000011: "电量指示",
				0x7000018: "Windows 系统模式",
				0x7000019: "Android 系统模式",
				0x700001a: "macOS 系统模式",
				0x700001b: "Linux 系统模式",
				0x700001d: "旋钮 / 模式键",
				0x7000016: "应用程序",
				0x700000d: "旋钮按键（菜单确认/静音）",
				0x700001c: "开关键盘小屏幕",
				0x7000024: "切换窗口"
			}[code];
			if (name) return {
				category: "command",
				target: name,
				label: name
			};
			{
				const text = `内置功能 0x${b3.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "command",
					target: text,
					label: text
				};
			}
		}
		case 8: {
			const name = {
				0x8ff0000: "恢复默认设置",
				0x8000000: "切换主灯光模式",
				0x8000001: "切换主灯光模式",
				0x8000002: "切换侧灯模式",
				0x8020000: "切换主灯光颜色",
				0x8020001: "切换主灯光颜色",
				0x8020002: "切换侧灯颜色",
				0x8030001: "切换主灯光亮度",
				0x8030002: "切换侧灯亮度",
				0x8030100: "主灯光亮度+",
				0x8030200: "主灯光亮度-",
				0x8040001: "切换灯条速度",
				0x8040002: "切换侧灯速度",
				0x8040100: "主灯光速度+",
				0x8040200: "主灯光速度-",
				0x8070000: "灯光 DIY"
			}[code];
			if (name) return {
				category: "command",
				target: name,
				label: name
			};
			{
				const text = `FN 功能 ${b1.toString(16).toUpperCase().padStart(2, "0")} ${b2.toString(16).toUpperCase().padStart(2, "0")} ${b3.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "command",
					target: text,
					label: text
				};
			}
		}
		case 13: return b1 === 1 ? {
			category: "keyboard",
			target: "FN2",
			label: "FN2"
		} : {
			category: "keyboard",
			target: "FN",
			label: "FN"
		};
		default: {
			const text = `未识别 0x${code.toString(16).toUpperCase().padStart(8, "0")}`;
			return {
				category: "keyboard",
				target: text,
				label: text
			};
		}
	}
}
function isSelfBinding(keyLabel, category, target) {
	return category === "keyboard" && keyLabel.trim() !== "" && keyLabel.trim().toLowerCase() === target.trim().toLowerCase();
}
/**
* Model-driven default keymap:
*  - layer 0 (default) is generated from `keys[]` (hinUsage -> HID usage, modifiers
*    -> 00 mm 00 00, FN -> 0x0D000000), extra keys without hidUsage default to 0.
*  - layer 1 (FN1) uses `meta.fn1TableHex` when supplied, otherwise the device
*    KS99 factory FN1 table (same IC2481 G5 family).
*  - layers 2/3 are empty (zeroed) factory tables like KS99.
* Slots are 键位配置 LED indices; the model `keys[].ledIndex` is authoritative.
*/
function createKeymapMapping(model) {
	const layers = [
		0,
		1,
		2,
		3
	].map(() => /* @__PURE__ */ new Uint8Array(512));
	layers[0][510] = 90;
	layers[0][511] = 165;
	layers[2][510] = 90;
	layers[2][511] = 165;
	layers[3][510] = 90;
	layers[3][511] = 165;
	const setCode = (table, slot, code) => {
		if (slot < 0 || slot >= 126) return;
		table[slot * 4] = code >>> 24 & 255;
		table[slot * 4 + 1] = code >>> 16 & 255;
		table[slot * 4 + 2] = code >>> 8 & 255;
		table[slot * 4 + 3] = code & 255;
	};
	const slotOfUsage = (table, usage) => {
		for (let slot = 0; slot < 126; slot++) {
			const o = slot * 4;
			if (table[o] === 0 && table[o + 1] === 0 && table[o + 2] === 0 && table[o + 3] === usage) return slot;
		}
		return -1;
	};
	const slotOfModifier = (table, bits) => {
		for (let slot = 0; slot < 126; slot++) {
			const o = slot * 4;
			if (table[o] === 0 && table[o + 1] === bits && table[o + 2] === 0 && table[o + 3] === 0) return slot;
		}
		return -1;
	};
	const keys = Array.isArray(model.keys) ? model.keys : [];
	for (const key of keys) {
		const slot = key.ledIndex;
		if (typeof slot !== "number" || slot < 0 || slot >= 126) continue;
		const usage = typeof key.hidUsage === "number" ? key.hidUsage : void 0;
		let code = 0;
		if (usage !== void 0) {
			if (usage >= 224 && usage <= 231) code = 1 << usage - 224 << 16;
			else if (usage === 251) code = 0xd000000;
			else code = usage;
		}
		setCode(layers[0], slot, code);
	}
	const hidden = Array.isArray(model.hiddenKeys) ? model.hiddenKeys : [];
	for (const key of hidden) key && typeof key.ledIndex === "number" && key.ledIndex >= 0 && key.ledIndex;
	const metaHex = typeof model.meta?.fn1TableHex === "string" ? model.meta.fn1TableHex.trim() : "";
	const fn1Hex = /^[0-9a-fA-F]{1024}$/.test(metaHex) ? metaHex : KS99_FN1_TABLE_HEX;
	for (let i = 0; i < 512; i++) layers[1][i] = Number.parseInt(fn1Hex.slice(i * 2, i * 2 + 2), 16);
	layers[1][510] = 90;
	layers[1][511] = 165;
	const labels = {};
	for (const key of keys) {
		const slot = key.ledIndex;
		if (typeof slot === "number" && slot >= 0 && slot < 126) {
			const label = key.label || key.code;
			labels[slot] = key.hidUsage === 88 ? "Num Enter" : label;
		}
	}
	for (let slot = 0; slot < 126; slot++) {
		if (labels[slot]) continue;
		const code = (layers[0][slot * 4] << 24 | layers[0][slot * 4 + 1] << 16 | layers[0][slot * 4 + 2] << 8 | layers[0][slot * 4 + 3]) >>> 0;
		if (code === 0) continue;
		const type = code >>> 24 & 255;
		const b1 = code >>> 16 & 255;
		const b3 = code & 255;
		if (type === 0 && b1 === 0 && usageNames[b3]) labels[slot] = usageNames[b3];
		else if (type === 0 && b3 === 0 && modifierNames[b1]) labels[slot] = modifierNames[b1];
		else if (type === 13) labels[slot] = b1 === 1 ? "FN2" : "FN";
	}
	labels[108] ??= "Mute";
	const mapping = {
		defaultTable(layer) {
			return new Uint8Array(layers[Math.max(0, Math.min(3, Math.trunc(layer)))]);
		},
		getDefaultSlotCode(layer, slot) {
			const clamped = Math.max(0, Math.min(3, Math.trunc(layer)));
			if (slot < 0 || slot >= 126) return 0;
			const table = layers[clamped];
			const o = slot * 4;
			return (table[o] << 24 | table[o + 1] << 16 | table[o + 2] << 8 | table[o + 3]) >>> 0;
		},
		findSlot(usage) {
			return slotOfUsage(layers[0], usage);
		},
		findModifierSlot(bits) {
			return slotOfModifier(layers[0], bits);
		}
	};
	setMappingLabels(mapping, labels);
	return mapping;
}
var mappingLabels = /* @__PURE__ */ new WeakMap();
function setMappingLabels(mapping, labels) {
	mappingLabels.set(mapping, labels);
}
/** Slot -> key cap name (from the model; `home_key`/`Mute` fallbacks). */
function slotKeyLabels$1(mapping) {
	const existing = mappingLabels.get(mapping);
	if (existing) return existing;
	const labels = { 108: "home_key" };
	for (let slot = 0; slot < 126; slot++) {
		const code = mapping.getDefaultSlotCode(0, slot);
		if (code === 0) continue;
		const type = code >>> 24 & 255;
		const b1 = code >>> 16 & 255;
		const b3 = code & 255;
		if (type === 0 && b1 === 0 && usageNames[b3]) labels[slot] = usageNames[b3];
		else if (type === 0 && b3 === 0 && modifierNames[b1]) labels[slot] = modifierNames[b1];
		else if (type === 13) labels[slot] = b1 === 1 ? "FN2" : "FN";
	}
	return labels;
}
/**
* Decode one 512-byte layer table into non-empty slots (KeymapCodes.DecodeTable):
* disabled keys (zeroed factory cells) are reported as 无功能; self-mappings and
* blank factory slots are skipped.
*/
function decodeTable$1(layer, table, mapping) {
	const labels = slotKeyLabels$1(mapping);
	const result = [];
	if (table.length !== 512) return result;
	for (let slot = 0; slot < 127; slot++) {
		const o = slot * 4;
		const code = (table[o] << 24 | table[o + 1] << 16 | table[o + 2] << 8 | table[o + 3]) >>> 0;
		const keyLabel = labels[slot] ?? `槽${slot}`;
		if (code === 0) {
			if (mapping.getDefaultSlotCode(layer, slot) === 0) continue;
			result.push({
				slot,
				code: 0,
				keyLabel,
				category: "command",
				target: "无功能",
				label: "无功能",
				changed: true
			});
			continue;
		}
		const decoded = decodeCode$1(code);
		if (isSelfBinding(keyLabel, decoded.category, decoded.target)) continue;
		result.push({
			slot,
			code,
			keyLabel,
			category: decoded.category,
			target: decoded.target,
			label: decoded.label,
			changed: code !== mapping.getDefaultSlotCode(layer, slot),
			...decoded.playMode !== void 0 ? { playMode: decoded.playMode } : {},
			...decoded.count !== void 0 ? { count: decoded.count } : {}
		});
	}
	return result;
}
// module-src/kit/shared/color.ts
var BLACK = {
	r: 0,
	g: 0,
	b: 0
};
// module-src/keyboard-k98pro/main/node/k98-frames.ts
function frameChecksum(frame) {
	let sum = 0;
	for (let i = 0; i < 19 && i < frame.length; i++) sum += frame[i];
	return sum & 255;
}
function buildFrame(command, kind, page, pageData, total) {
	const frame = /* @__PURE__ */ new Uint8Array(20);
	frame[0] = 19;
	frame[1] = command;
	frame[2] = kind;
	frame[3] = page;
	const length = Math.min(14, pageData.length);
	frame[4] = command === 136 ? total ?? 0 : length;
	for (let i = 0; i < length; i++) frame[5 + i] = pageData[i];
	frame[19] = frameChecksum(frame);
	return frame;
}
function writeColor(payload, offset, color) {
	payload[offset] = color.r;
	payload[offset + 1] = color.g;
	payload[offset + 2] = color.b;
}
function buildStaticColorPayload(color) {
	const payload = /* @__PURE__ */ new Uint8Array(512);
	writeColor(payload, 21, color);
	writeColor(payload, 25, color);
	payload[506] = 90;
	payload[507] = 165;
	return payload;
}
var SINGLE_COLOR_TABLE = Buffer.from("AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP///////wAAAP8AAAD///8A/wD/AP//////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABapQAAAAA=", "base64");
var RAINBOW_TABLE = Buffer.from("AAAAAAAAAAAA/wD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD///////8AAAD/AAAA////AP8A/wD//////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABapQAAAAA=", "base64");
var EFFECT_COLOR_SLOTS = {
	1: 21,
	2: 42,
	4: 84,
	5: 105,
	7: 147,
	8: 168,
	10: 210,
	11: 231,
	12: 252,
	13: 273
};
function effectColorOffset(effectId) {
	return EFFECT_COLOR_SLOTS[effectId] ?? 21;
}
function buildEffectColorPayload(color, rainbow, effectId, brightness = 20) {
	const table = new Uint8Array((rainbow ? RAINBOW_TABLE : SINGLE_COLOR_TABLE).subarray());
	if (!rainbow) {
		const scale = effectId === 1 ? 1 : Math.max(0, Math.min(20, brightness)) / 20;
		const offset = effectColorOffset(effectId);
		table[offset] = Math.round(color.r * scale);
		table[offset + 1] = Math.round(color.g * scale);
		table[offset + 2] = Math.round(color.b * scale);
	}
	return table;
}
var EFFECT_TABLES = {
	0: Buffer.from("AAMDAQAAEwQLAAAgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	1: Buffer.from("AAMDAQAAEwQLAAEgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	2: Buffer.from("AAMDAQAAEwQLAAIgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFAUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	3: Buffer.from("AAMDAQAAEwQLAAMgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	4: Buffer.from("AAMDAQAAEwQLAAQgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	5: Buffer.from("AAMDAQAAEwQLAAUgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	7: Buffer.from("AAMDAQAAEwQLAAcgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	8: Buffer.from("AAMDAQAAEwQLAAggAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	10: Buffer.from("AAMDAQAAEwQLAAogAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	11: Buffer.from("AAMDAQAAEwQLAAsgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFAUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	12: Buffer.from("AAMDAQAAEwQLAAwgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFAUUBRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	13: Buffer.from("AAMDAQAAEwQLAA0gAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRQFFcUVxRQFFAUVxRQFFAUVxRQFFAUUBRQFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	15: Buffer.from("AAMDAQAAEwQLAA8gAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	16: Buffer.from("AAMDAQAAEwQLABAgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	17: Buffer.from("AAMDAQAAEwQLABEgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64"),
	21: Buffer.from("AAMDAQAAEwQLARUgAQAABAQAAAAAAACZAAAAAAAAAAAAAAAABAQ1AAAAAAAAAAEAAABjAAEAACX//xRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFFcUVxRXFBcUFxQXFBcUFxQXFBcUFxQXFBcUFBQUFBQUFBQUWqU=", "base64")
};
function buildEffectPayload(effectId, brightness, speedLevel, rainbow) {
	const source = EFFECT_TABLES[effectId] ?? EFFECT_TABLES[1];
	const table = new Uint8Array(source.subarray());
	table[10] = effectId;
	const level = Math.max(0, Math.min(20, brightness));
	table[58] = level;
	if (level < 20) {
		for (let offset = 58; offset <= 124; offset += 2) if (table[offset] > level && table[offset] <= 20) table[offset] = level;
	}
	if (effectId === 21) table[24] = 4;
	else {
		const speed = Math.max(0, Math.min(5, speedLevel)) << 4;
		for (let offset = 59; offset <= 85; offset += 2) {
			const mode = rainbow ? 7 : table[offset] & 15;
			table[offset] = speed | mode;
		}
	}
	return table;
}
function buildPerKeyPayload(colors) {
	const table = /* @__PURE__ */ new Uint8Array(378);
	const entries = colors instanceof Map ? colors.entries() : Object.entries(colors).map(([k, v]) => [Number(k), v]);
	for (const [index, color] of entries) {
		if (index < 0 || index >= 126) continue;
		table[index] = color.r;
		table[126 + index] = color.g;
		table[252 + index] = color.b;
	}
	return table;
}
function buildClockPayload(now) {
	return buildClockFrame(now, 5, 96, 27);
}
function buildClockConfirmPayload(now) {
	return buildClockFrame(now, 245, 191, 117);
}
function buildClockFrame(now, tail1, tail2, tail3) {
	const data = /* @__PURE__ */ new Uint8Array(14);
	data[0] = 46;
	const year = now.getFullYear();
	data[3] = year & 255;
	data[4] = year >> 8 & 255;
	data[5] = now.getMonth() + 1;
	data[6] = now.getDate();
	data[7] = now.getHours();
	data[8] = now.getMinutes();
	data[9] = now.getSeconds();
	data[10] = 1;
	data[11] = tail1;
	data[12] = tail2;
	data[13] = tail3;
	return data;
}
function buildColorGroupPayload(groups, ledCount = 119) {
	if (groups.length === 0) return /* @__PURE__ */ new Uint8Array(0);
	const ordered = groups.map((g) => ({
		color: g.color,
		keys: g.keys.filter((k) => k >= 0 && k < ledCount).sort((a, b) => a - b)
	})).filter((g) => g.keys.length > 0).sort((a, b) => a.keys[0] - b.keys[0]);
	if (ordered.length === 0) return /* @__PURE__ */ new Uint8Array(0);
	const payload = [];
	let lastColor = null;
	let lastKey = null;
	for (const group of ordered) for (let off = 0; off < group.keys.length; off += 30) {
		const slice = group.keys.slice(off, off + 30);
		if (slice.length === 0) continue;
		lastColor = group.color;
		lastKey = slice[slice.length - 1];
		payload.push(group.color.r, group.color.g, group.color.b, slice.length);
		for (const k of slice) payload.push(k);
	}
	if (payload.length === 0) return /* @__PURE__ */ new Uint8Array(0);
	if (payload.length % 14 === 0 && lastColor && lastKey !== null) payload.push(lastColor.r, lastColor.g, lastColor.b, 1, lastKey);
	return Uint8Array.from(payload);
}
// module-src/keyboard-k98pro/main/node/k98-protocol.ts
var sleep$1 = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
var LAYER_MAPS = [
	"AAAAKQAAADUAAAArAAAAOQACAAAAAQAAAAAAAAAAAB4AAAAUAAAABAAAAAAACAAAAAAAOgAAAB8AAAAaAAAAFgAAAB0ABAAAAAAAOwAAACAAAAAIAAAABwAAABsAAAAAAAAAPAAAACEAAAAVAAAACQAAAAYAAAAAAAAAPQAAACIAAAAXAAAACgAAABkAAAAsAAAAPgAAACMAAAAcAAAACwAAAAUAAAAAAAAAPwAAACQAAAAYAAAADQAAABEAAAAAAAAAQAAAACUAAAAMAAAADgAAABAAAAAAAAAAQQAAACYAAAASAAAADwAAADYAAAAAAAAAQgAAACcAAAATAAAAMwAAADcNAAAAAAAAQwAAAC0AAAAvAAAANAAAADgAEAAAAAAARAAAAC4AAAAwAAAAAAAAAAAAAAAAAAAARQAAACoAAAAxAAAAKAAgAAAAAABQAAAAAAAAAAAAAAAAAAAAAAAAAFIAAABRAAAATAAAAEkAAABLAAAATgAAAAAAAABPAAAAAAAAAFMAAABfAAAAXAAAAFkAAABiAAAAAAAAAFQAAABgAAAAXQAAAFoAAAAABwAADQAAAFUAAABhAAAAXgAAAFsAAABjAAAAAAAAAFYAAABXAAAAAAAAAFgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU=",
	"CP8AAAAAAAAAAAAABwAAHQgAAAEIAwABAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAABAgACIwAAAAAAAAAAAAAAAAgCAAEAAAAAAgABigAAAAAAAAAAAAAAAAgEAAEAAAAABwAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgACAAAAAAAAAAABwAACgAAAAAAAAAACAMCAAAAAAAAAAAAAAAAAAAAAAAAAAAACAMBAAAAAAAAAABGAAAAAAAAAAAAAAAAAgAAtgAAAAAAAABHAAAAAAAAAAAAAAAAAgAAzQAAAAAAAABIAAAAAAAAAAAAAAAAAgAAtQAAAAAAAAAAAAAAAAgEAAIAAAAAAgAA4gAAAAAAAAAAAAAAAAgCAAIIAwACAgAA6gAAAAAAAAAAAAAAAAAAAAAAAAAAAgAA6QcAABwAAAAAAAAAAAgAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABKAAAATQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwAAGgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU=",
	"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU=",
	"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWqU="
].map((text) => new Uint8Array(Buffer.from(text, "base64")));
var DEFAULT_STRIP = {
	mode: 0,
	color: 0,
	brightness: 4,
	speed: 4
};
var K98Protocol = class {
	connection;
	ledCount;
	wiredFeature = null;
	keepAliveToggle = 0;
	ambientStrip = { ...DEFAULT_STRIP };
	sideStrip = { ...DEFAULT_STRIP };
	lastEffectTable = null;
	writeQueue = Promise.resolve();
	closed = false;
	pageDelayMs = 6;
	screenPageDelayMs = 70;
	lastFramePages = 1;
	lastFrameGroups = 0;
	lastFramePayloadBytes = 0;
	lastFrameSendMs = 0;
	constructor(connection, ledCount = 119) {
		this.connection = connection;
		this.ledCount = ledCount;
	}
	get hasWiredFrame() {
		return this.wiredFeature !== null;
	}
	attachWiredFeature(connection) {
		this.wiredFeature = connection;
	}
	lock(task) {
		const run = this.writeQueue.then(task, task);
		this.writeQueue = run.then(() => void 0, () => void 0);
		return run;
	}
	/**
	* Firmware occasionally stalls a 520-byte feature write for ~5 s and then fails
	* (error 121). One retry right after the stall usually succeeds, so a burst of
	* commands doesn't leave the keyboard in a half-applied state.
	*/
	lastPersistentWriteAt = 0;
	async writeFeatureWithRetry(connection, frame) {
		try {
			await connection.setFeature(frame);
		} catch {
			await sleep$1(20);
			await connection.setFeature(frame);
		}
	}
	/**
	* Firmware stalls a burst of persistent 520-byte writes every ~20-40 commands
	* (error 121 after a ~5 s timeout). Back-to-back commands with a 50 ms gap did
	* not trigger it in stress tests, so keep a small cooldown after each persistent
	* write (static/effect/perkey/table). Stream frames are paced separately (~62 ms).
	*/
	async waitPersistentSlot() {
		const wait = this.lastPersistentWriteAt + 50 - Date.now();
		if (wait > 0) await sleep$1(wait);
	}
	markPersistentWrite() {
		this.lastPersistentWriteAt = Date.now();
	}
	setStripSettings(ambient, side) {
		this.ambientStrip = this.normalizeStrip(ambient);
		this.sideStrip = this.normalizeStrip(side);
	}
	normalizeStrip(value) {
		return {
			mode: Math.max(0, Math.min(4, value.mode)),
			color: Math.max(0, Math.min(6, value.color)),
			brightness: Math.max(0, Math.min(4, value.brightness)),
			speed: Math.max(0, Math.min(4, value.speed))
		};
	}
	withStrips(table) {
		if (table.length < 38) return table;
		table[13] = this.ambientStrip.mode;
		table[14] = this.ambientStrip.color;
		table[15] = this.ambientStrip.brightness;
		table[16] = this.ambientStrip.speed;
		table[34] = this.sideStrip.mode;
		table[35] = this.sideStrip.color;
		table[36] = this.sideStrip.brightness;
		table[37] = this.sideStrip.speed;
		return table;
	}
	/** Wired realtime frame: 09 08 + 119 interleaved RGB (520-byte feature report). */
	async sendWiredFrame(colors) {
		const wired = this.wiredFeature;
		if (!wired) return;
		const frame = /* @__PURE__ */ new Uint8Array(520);
		frame[0] = 9;
		frame[1] = 8;
		frame[2] = 0;
		frame[3] = 0;
		frame[4] = 1;
		frame[5] = 0;
		frame[6] = 122;
		frame[7] = 1;
		const entries = colors instanceof Map ? colors : new Map(Object.entries(colors).map(([k, v]) => [Number(k), v]));
		for (let led = 0; led < this.ledCount; led++) {
			const c = entries.get(led);
			if (!c) continue;
			frame[8 + led * 3] = c.r;
			frame[8 + led * 3 + 1] = c.g;
			frame[8 + led * 3 + 2] = c.b;
		}
		this.keepAliveToggle ^= 1;
		frame[385] = this.keepAliveToggle;
		await this.lock(async () => {
			await this.writeFeatureWithRetry(wired, frame);
			this.lastFramePages = 1;
		});
	}
	/** Wired per-key persistent write: 09 06 planes -> 09 84 commit -> 09 04 effect table. */
	async sendWiredCustomFrame(colors) {
		const wired = this.wiredFeature;
		if (!wired) return;
		const frame = /* @__PURE__ */ new Uint8Array(520);
		frame[0] = 9;
		frame[1] = 6;
		frame[4] = 1;
		frame[6] = 122;
		frame[7] = 1;
		const entries = colors instanceof Map ? colors : new Map(Object.entries(colors).map(([k, v]) => [Number(k), v]));
		for (let led = 0; led < this.ledCount; led++) {
			const c = entries.get(led);
			if (!c) continue;
			frame[8 + led] = c.r;
			frame[134 + led] = c.g;
			frame[260 + led] = c.b;
		}
		const commit = /* @__PURE__ */ new Uint8Array(520);
		commit[0] = 9;
		commit[1] = 132;
		commit[4] = 1;
		commit[6] = 128;
		const effectTable = this.withStrips(buildEffectPayload(21, 20, 5, false));
		const effectFrame = /* @__PURE__ */ new Uint8Array(520);
		effectFrame[0] = 9;
		effectFrame[1] = 4;
		effectFrame[4] = 1;
		effectFrame[6] = 128;
		effectFrame.set(effectTable, 8);
		await this.lock(async () => {
			await this.waitPersistentSlot();
			await this.writeFeatureWithRetry(wired, frame);
			await this.writeFeatureWithRetry(wired, commit);
			await this.writeFeatureWithRetry(wired, effectFrame);
			this.lastEffectTable = effectTable;
			this.lastFramePages = 1;
			this.markPersistentWrite();
		});
	}
	async sendWiredEffect(effectId, brightness, speedLevel, rainbow, color) {
		const wired = this.wiredFeature;
		if (!wired) return;
		const colors = buildEffectColorPayload(color, rainbow, effectId);
		const payloadLen = Math.min(colors.length, 512);
		const payloadOffset = colors.length - payloadLen;
		const effect = this.withStrips(buildEffectPayload(effectId, brightness, speedLevel, rainbow));
		const colorFrame = /* @__PURE__ */ new Uint8Array(520);
		colorFrame[0] = 9;
		colorFrame[1] = 10;
		colorFrame[4] = 1;
		colorFrame[7] = 2;
		colorFrame.set(colors.subarray(payloadOffset), 8);
		const commit = /* @__PURE__ */ new Uint8Array(520);
		commit[0] = 9;
		commit[1] = 132;
		commit[4] = 1;
		commit[6] = 128;
		const effectFrame = /* @__PURE__ */ new Uint8Array(520);
		effectFrame[0] = 9;
		effectFrame[1] = 4;
		effectFrame[4] = 1;
		effectFrame[6] = 128;
		effectFrame.set(effect, 8);
		await this.lock(async () => {
			await this.waitPersistentSlot();
			await this.writeFeatureWithRetry(wired, colorFrame);
			await this.writeFeatureWithRetry(wired, commit);
			await this.writeFeatureWithRetry(wired, effectFrame);
			this.lastEffectTable = effect;
			this.lastFramePages = 1;
			this.markPersistentWrite();
		});
	}
	async sendWiredStaticColor(color) {
		const wired = this.wiredFeature;
		if (!wired) return;
		const table = buildStaticColorPayload(color);
		const frame = /* @__PURE__ */ new Uint8Array(520);
		frame[0] = 9;
		frame[1] = 10;
		frame[4] = 1;
		frame[7] = 2;
		frame.set(table, 8);
		const commit = /* @__PURE__ */ new Uint8Array(520);
		commit[0] = 9;
		commit[1] = 132;
		commit[4] = 1;
		commit[6] = 128;
		await this.lock(async () => {
			await this.waitPersistentSlot();
			await this.writeFeatureWithRetry(wired, frame);
			await this.writeFeatureWithRetry(wired, commit);
			this.lastFramePages = 1;
			this.markPersistentWrite();
		});
	}
	slotOfModifier(bits) {
		const table = LAYER_MAPS[0];
		for (let slot = 0; slot < 128; slot++) {
			const o = slot * 4;
			if (table[o + 1] === bits && table[o + 3] === 0) return slot;
		}
		return -1;
	}
	findSlot(usage) {
		return this.slotOfUsage(usage);
	}
	findModifierSlot(bits) {
		return this.slotOfModifier(bits);
	}
	slotOfUsage(usage) {
		const table = LAYER_MAPS[0];
		for (let slot = 0; slot < 128; slot++) if (table[slot * 4 + 3] === usage) return slot;
		return -1;
	}
	getDefaultSlotCode(layer, slot) {
		layer = Math.max(0, Math.min(3, layer));
		if (slot < 0 || slot > 126) return 0;
		const table = LAYER_MAPS[layer];
		const o = slot * 4;
		return (table[o] << 24 | table[o + 1] << 16 | table[o + 2] << 8 | table[o + 3]) >>> 0;
	}
	async applySlotCodes(slotCodes, layer, baseTable = null) {
		if (slotCodes.size === 0) return;
		layer = Math.max(0, Math.min(3, layer));
		if (baseTable && baseTable.length !== 512) throw new Error("键位底表长度不是 512 字节。");
		const table = baseTable ? new Uint8Array(baseTable.subarray()) : new Uint8Array(LAYER_MAPS[layer].subarray());
		for (const [slot, code] of slotCodes) {
			if (slot < 0 || slot > 126) continue;
			const o = slot * 4;
			table[o] = code >>> 24 & 255;
			table[o + 1] = code >>> 16 & 255;
			table[o + 2] = code >>> 8 & 255;
			table[o + 3] = code & 255;
		}
		table[508] = 0;
		table[509] = 0;
		table[510] = 90;
		table[511] = 165;
		await this.sendLayer(layer, table, !baseTable);
	}
	async readLayer(layer) {
		const wired = this.wiredFeature;
		if (!wired) throw new Error("键位读取仅支持有线连接。");
		layer = Math.max(0, Math.min(3, layer));
		const featLen = Math.max(wired.info.featureReportLength, 520);
		let lastError = null;
		for (let attempt = 1; attempt <= 8; attempt++) try {
			return await this.readLayerOnce(wired, featLen, layer);
		} catch (error) {
			lastError = error instanceof Error ? error : new Error(String(error));
			if (attempt >= 8) break;
			await sleep$1(attempt >= 4 ? 220 : 110);
		}
		throw lastError ?? /* @__PURE__ */ new Error(`读取键位表失败（层 ${layer}）。`);
	}
	async readLayerOnce(wired, featLen, layer) {
		const table = /* @__PURE__ */ new Uint8Array(512);
		const len = 252;
		const stride = 248;
		let covered = 0;
		for (let block = 0; block * stride < table.length; block++) {
			const frame = new Uint8Array(featLen);
			frame[0] = 9;
			frame[1] = 131;
			frame[2] = (block << 2 | layer) & 255;
			frame[4] = 1;
			frame[6] = 252;
			frame[7] = 0;
			const start = block * stride;
			const overlap = Math.min(Math.max(0, covered - start), 16);
			const reply = await this.lock(async () => {
				await this.writeFeatureWithRetry(wired, frame);
				await sleep$1(55);
				const buf = await wired.getFeature(9, featLen);
				if (buf.length < 260 || buf[0] !== 9 || buf[1] !== 131 || buf[2] !== frame[2]) throw new Error(`读取键位表失败（层 ${layer}，块 ${block}）。`);
				for (let k = 0; k < overlap; k++) {
					if (buf[8 + k] === table[start + k]) continue;
					throw new Error(`读回的键位表重叠区不一致（层 ${layer}，偏移 ${start + k}）。`);
				}
				return buf;
			});
			const n = Math.min(len, table.length - start);
			for (let i = 0; i < n; i++) table[start + i] = reply[8 + i];
			covered = start + n;
			await sleep$1(45);
		}
		if (!(table[510] === 90 && table[511] === 165 || table[510] === 0 && table[511] === 0)) throw new Error("读回的键位表结束标记无效。");
		return table;
	}
	async sendLayer(index, table, requireEscFirstSlot = true) {
		if (table.length !== 512) throw new Error("键位表长度不是 512，已取消写入。");
		if (table[508] !== 0 || table[509] !== 0 || table[510] !== 90 || table[511] !== 165) throw new Error("键位表缺少 5AA5 结束标记，已取消写入。");
		if (requireEscFirstSlot && index === 0 && table[3] !== 41) throw new Error("主键表首槽不是 Esc，已取消写入。");
		if (this.hasWiredFrame) {
			await this.sendWiredLayer(index, table);
			return;
		}
		await this.sendAsync(1, 1, table, 25, index);
		await sleep$1(300);
	}
	async sendWiredLayer(index, table) {
		const wired = this.wiredFeature;
		if (!wired) throw new Error("有线通道未就绪。");
		const frame = /* @__PURE__ */ new Uint8Array(520);
		frame[0] = 9;
		frame[1] = 3;
		frame[2] = index & 3;
		frame[4] = 1;
		frame[6] = 0;
		frame[7] = 2;
		frame.set(table, 8);
		await this.lock(async () => {
			await this.writeFeatureWithRetry(wired, frame);
			this.lastFramePages = 1;
		});
	}
	async sendScreenFrames(frames, intervalMs, onProgress) {
		const wired = this.wiredFeature;
		if (!wired) throw new Error("屏幕图像只支持 USB 有线连接。");
		if (frames.length === 0) return;
		const frameBytes = 64800;
		const pageSize = 512;
		const pages = Math.ceil(frameBytes / pageSize);
		await this.lock(async () => {
			const sendControl = async (flag, frameCount) => {
				const ctl = /* @__PURE__ */ new Uint8Array(520);
				ctl[0] = 9;
				ctl[1] = 13;
				ctl[2] = 0;
				ctl[3] = 0;
				ctl[4] = 1;
				ctl[5] = 0;
				ctl[6] = 5;
				ctl[7] = 0;
				ctl[8] = flag;
				ctl[9] = frameCount;
				ctl[11] = 90;
				await this.writeFeatureWithRetry(wired, ctl);
			};
			await sendControl(64, Math.min(frames.length, 255));
			for (let f = 0; f < frames.length; f++) {
				const data = frames[f];
				if (data.length < frameBytes) throw new Error("屏幕帧长度不足 240×135×2。");
				for (let p = 0; p < pages; p++) {
					const offset = p * pageSize;
					const length = Math.min(pageSize, frameBytes - offset);
					const frame = /* @__PURE__ */ new Uint8Array(520);
					frame[0] = 9;
					frame[1] = 12;
					frame[2] = f >> 8 & 255;
					frame[3] = f & 255;
					frame[4] = p & 255;
					frame[6] = length & 255;
					frame[7] = length >> 8 & 255;
					frame.set(data.subarray(offset, offset + length), 8);
					let sent = false;
					for (let attempt = 0; attempt < 3 && !sent; attempt++) try {
						await this.writeFeatureWithRetry(wired, frame);
						sent = true;
					} catch (error) {
						if (attempt === 2) throw error;
						await sleep$1(60);
					}
					if (this.screenPageDelayMs > 0 && p < 126) await sleep$1(this.screenPageDelayMs);
					onProgress?.((f * pages + p + 1) / (frames.length * pages));
				}
				if (f < frames.length - 1) {
					const gap = intervalMs > 0 ? intervalMs : this.screenPageDelayMs;
					if (gap > 0) await sleep$1(gap);
				}
			}
			await sendControl(0, Math.min(frames.length, 255));
			this.lastFramePages = 1;
		});
	}
	async applyMacroTable(table) {
		const blocks = [];
		for (let index = 0; index < table.length; index++) {
			const { steps } = table[index];
			const label = table[index].name && table[index].name.trim() ? table[index].name : `M${index + 1}`;
			const block = [];
			const pushLabel = () => {
				const bytesLen = Math.min(label.length * 2, 255);
				block.push(bytesLen);
				for (const ch of label) {
					const code = ch.charCodeAt(0);
					block.push(code & 255, code >> 8 & 255);
				}
			};
			if (steps.length === 0) {
				pushLabel();
				block.push(0);
				blocks.push(block);
				continue;
			}
			const list = steps.map((s) => ({ ...s }));
			const last = list[list.length - 1];
			if (last.down) list.push({
				usage: last.usage,
				down: false,
				delayMs: 0,
				mouse: last.mouse
			});
			pushLabel();
			block.push(list.some((x) => x.mouse) ? 32 : 0);
			const init = Math.max(0, Math.min(65535, list[0].delayMs));
			block.push(init >> 8 & 255, init & 255);
			for (let k = 0; k < list.length; k++) {
				const st = list[k];
				block.push(st.usage & 255);
				if (k === list.length - 1) break;
				block.push((st.down ? 128 : 0) | (st.mouse ? 32 : 0));
				const d = Math.max(0, Math.min(65535, st.delayMs));
				block.push(d >> 8 & 255, d & 255);
			}
			blocks.push(block);
		}
		if (blocks.length === 0) return;
		const headerSize = 4 + 4 * (blocks.length - 1);
		const baseId = 16 + (Date.now() & 63);
		const payload = [
			headerSize & 255,
			headerSize >> 8 & 255,
			baseId & 255,
			baseId >> 8 & 255
		];
		let offset = headerSize;
		for (let i = 0; i < blocks.length; i++) {
			if (i === 0) {
				offset += blocks[i].length;
				continue;
			}
			payload.push(offset & 255, offset >> 8 & 255, blocks[i].length & 255, blocks[i].length >> 8 & 255);
			offset += blocks[i].length;
		}
		for (const b of blocks) payload.push(...b);
		const bytes = Uint8Array.from(payload);
		if (this.hasWiredFrame) {
			const wired = this.wiredFeature;
			if (wired) {
				const frame = /* @__PURE__ */ new Uint8Array(520);
				frame[0] = 9;
				frame[1] = 5;
				frame[4] = 1;
				frame[6] = bytes.length >> 8 & 255;
				frame[7] = bytes.length & 255;
				frame.set(bytes.subarray(0, Math.min(bytes.length, 512)), 8);
				await this.lock(async () => {
					await this.writeFeatureWithRetry(wired, frame);
					this.lastFramePages = 1;
				});
				await sleep$1(150);
			}
			return;
		}
		const pages = Math.max(1, Math.ceil(bytes.length / 14));
		await this.sendAsync(3, pages, bytes, 25);
	}
	async restoreKeyMaps() {
		for (let i = 0; i < 4; i++) await this.sendLayer(i, LAYER_MAPS[i]);
	}
	async restoreLayer(layer) {
		layer = Math.max(0, Math.min(3, layer));
		await this.sendLayer(layer, LAYER_MAPS[layer]);
	}
	async applyKeyRemap(usageRemap, layer) {
		if (usageRemap.size === 0) return;
		layer = Math.max(0, Math.min(3, layer));
		const table = new Uint8Array(LAYER_MAPS[layer].subarray());
		for (const [from, to] of usageRemap) {
			let patched = false;
			for (let slot = 0; slot < 128; slot++) {
				const o = slot * 4;
				if (table[o + 3] !== from) continue;
				table[o + 3] = to;
				patched = true;
				break;
			}
			if (patched) continue;
			for (let slot = 0; slot < 127; slot++) {
				const o = slot * 4;
				if (table[o] || table[o + 1] || table[o + 2] || table[o + 3]) continue;
				table[o] = 0;
				table[o + 1] = 0;
				table[o + 2] = 0;
				table[o + 3] = to;
				break;
			}
		}
		await this.sendLayer(layer, table);
	}
	async sendAsync(command, kind, data, pageDelayMs = 15, layer = -1) {
		await this.lock(async () => {
			const pages = Math.max(1, Math.ceil(data.length / 14));
			for (let page = 0; page < pages; page++) {
				const offset = page * 14;
				const length = Math.min(14, data.length - offset);
				let frame;
				if (layer >= 0) {
					frame = /* @__PURE__ */ new Uint8Array(20);
					frame[0] = 19;
					frame[1] = command;
					frame[2] = pages & 255;
					frame[3] = page & 255;
					frame[4] = ((layer & 15) << 4 | length & 15) & 255;
					frame.set(data.subarray(offset, offset + length), 5);
					frame[19] = frameChecksum(frame);
				} else frame = buildFrame(command, kind, page, data.subarray(offset, offset + length));
				await this.connection.write(frame);
				await this.delayPages(pageDelayMs);
			}
		});
	}
	/**
	* Mirrors SinoWealthProtocol.DelayPagesAsync: on Windows a plain setTimeout(6)
	* sleeps ~15.6 ms, so sleep the coarse part and spin the last 1-2 ms.
	*/
	async delayPages(ms) {
		if (ms <= 0) return;
		if (ms > 2) {
			await sleep$1(ms - 1);
			const start = process.hrtime.bigint();
			while (process.hrtime.bigint() - start < 1000000n);
			return;
		}
		const targetNs = BigInt(ms) * 1000000n;
		const start = process.hrtime.bigint();
		while (process.hrtime.bigint() - start < targetNs);
	}
	async sendRaw(frame) {
		await this.lock(async () => {
			await this.connection.write(frame);
		});
	}
	async sendStreamKeepAlive() {
		if (this.hasWiredFrame) return;
		const frame = buildFrame(136, 1, 0, /* @__PURE__ */ new Uint8Array(14), 35);
		await this.sendRaw(frame);
	}
	async sendAudioColor(color) {
		if (this.hasWiredFrame) return;
		const payload = /* @__PURE__ */ new Uint8Array(14);
		payload[0] = color.r;
		payload[1] = color.g;
		payload[2] = color.b;
		const frame = buildFrame(136, 1, 0, payload, 35);
		await this.sendRaw(frame);
	}
	async sendClear() {
		if (this.hasWiredFrame) {
			const black = /* @__PURE__ */ new Map();
			for (let i = 0; i < this.ledCount; i++) black.set(i, { ...BLACK });
			await this.sendWiredFrame(black);
			return;
		}
		const payload = /* @__PURE__ */ new Uint8Array(14);
		payload[2] = 255;
		const frame = buildFrame(136, 1, 0, payload, 20);
		await this.sendRaw(frame);
	}
	async setStaticColor(color) {
		if (this.hasWiredFrame) {
			await this.sendWiredStaticColor(color);
			return;
		}
		await this.sendAsync(9, 37, buildStaticColorPayload(color));
	}
	async applyDeviceSettingsWithBaseline(tapMs, sleepUnits30s, debounceLevel, baseEffect) {
		const table = this.lastEffectTable ? new Uint8Array(this.lastEffectTable.subarray()) : baseEffect ? buildEffectPayload(baseEffect.effectId, baseEffect.brightness, baseEffect.speed, baseEffect.rainbow) : buildEffectPayload(1, 8, 2, false);
		table[3] = Math.max(0, Math.min(5, debounceLevel));
		table[22] = Math.max(0, Math.min(127, tapMs));
		table[24] = Math.max(0, Math.min(40, sleepUnits30s));
		this.withStrips(table);
		await this.sendEffectTable(table);
		this.lastEffectTable = table;
	}
	async applyStrips(ambient, side, baseEffect) {
		this.setStripSettings(ambient, side);
		const table = this.lastEffectTable ? new Uint8Array(this.lastEffectTable.subarray()) : baseEffect ? buildEffectPayload(baseEffect.effectId, baseEffect.brightness, baseEffect.speed, baseEffect.rainbow) : buildEffectPayload(1, 16, 2, false);
		this.withStrips(table);
		await this.sendEffectTable(table);
		this.lastEffectTable = table;
	}
	async sendEffectTable(table) {
		if (this.hasWiredFrame) {
			const wired = this.wiredFeature;
			if (!wired) return;
			const frame = /* @__PURE__ */ new Uint8Array(520);
			frame[0] = 9;
			frame[1] = 4;
			frame[4] = 1;
			frame[6] = 128;
			frame.set(table, 8);
			const commit = /* @__PURE__ */ new Uint8Array(520);
			commit[0] = 9;
			commit[1] = 132;
			commit[4] = 1;
			commit[6] = 128;
			await this.lock(async () => {
				await this.waitPersistentSlot();
				await this.writeFeatureWithRetry(wired, frame);
				await this.writeFeatureWithRetry(wired, commit);
				this.lastFramePages = 1;
				this.markPersistentWrite();
			});
			return;
		}
		await this.sendAsync(4, 10, table, 24);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
	}
	async applyEffect(effectId, brightness, speedLevel, rainbow, color) {
		if (this.hasWiredFrame) {
			await this.sendWiredEffect(effectId, brightness, speedLevel, rainbow, color);
			return;
		}
		await this.sendAsync(9, 37, buildEffectColorPayload(color, rainbow, effectId, brightness));
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		await sleep$1(200);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		await sleep$1(200);
		const effectTable = this.withStrips(buildEffectPayload(effectId, brightness, speedLevel, rainbow));
		await this.sendAsync(4, 10, effectTable, 24);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		this.lastEffectTable = effectTable;
	}
	async sendColorGroups(groups) {
		const payload = buildColorGroupPayload(groups, this.ledCount);
		if (payload.length === 0) {
			this.lastFrameGroups = 0;
			this.lastFramePayloadBytes = 0;
			this.lastFrameSendMs = 0;
			return;
		}
		this.lastFrameGroups = groups.filter((g) => g.keys.some((k) => k >= 0 && k < this.ledCount)).length;
		this.lastFramePayloadBytes = payload.length;
		const started = Date.now();
		await this.lock(async () => {
			const pages = Math.ceil(payload.length / 14);
			this.lastFramePages = Math.max(1, pages);
			for (let page = 0; page < pages; page++) {
				const off = page * 14;
				const take = Math.min(14, payload.length - off);
				const frame = buildFrame(136, pages & 255, page, payload.subarray(off, off + take), take + 16 & 255);
				await this.connection.write(frame);
				if (page < pages - 1) await this.delayPages(this.pageDelayMs);
			}
		});
		this.lastFrameSendMs = Date.now() - started;
	}
	async setPerKey(colors, brightness, speedLevel) {
		if (this.hasWiredFrame) {
			await this.sendWiredCustomFrame(colors);
			return;
		}
		const level = Math.max(0, Math.min(20, brightness));
		let target = colors;
		if (level < 20) {
			const k = level / 20;
			const scaled = /* @__PURE__ */ new Map();
			const entries = colors instanceof Map ? colors : new Map(Object.entries(colors).map(([key, value]) => [Number(key), value]));
			for (const [index, color] of entries) scaled.set(index, {
				r: Math.round(color.r * k),
				g: Math.round(color.g * k),
				b: Math.round(color.b * k)
			});
			target = scaled;
		}
		await this.sendAsync(2, 27, buildPerKeyPayload(target));
		await sleep$1(200);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		await sleep$1(200);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		await sleep$1(200);
		const perKeyTable = this.withStrips(buildEffectPayload(21, brightness, speedLevel, false));
		await this.sendAsync(4, 10, perKeyTable, 24);
		this.lastEffectTable = perKeyTable;
	}
	async setPerKeyFast(colors) {
		const payload = buildPerKeyPayload(colors);
		await this.lock(async () => {
			const pages = Math.ceil(payload.length / 14);
			for (let page = 0; page < pages; page++) {
				const offset = page * 14;
				const length = Math.min(14, payload.length - offset);
				const frame = buildFrame(2, 27, page, payload.subarray(offset, offset + length));
				await this.connection.write(frame);
				if (page < pages - 1) await sleep$1(3);
			}
			await sleep$1(8);
			const commit = buildFrame(68, 1, 0, /* @__PURE__ */ new Uint8Array(0));
			await this.connection.write(commit);
			await sleep$1(8);
			await this.connection.write(commit);
		});
	}
	async sendRawWired(command, sub, payload) {
		const wired = this.wiredFeature;
		if (!wired) throw new Error("有线通道未就绪。");
		const frame = /* @__PURE__ */ new Uint8Array(520);
		frame[0] = 9;
		frame[1] = command;
		frame[2] = sub;
		frame[4] = 1;
		frame[6] = payload.length & 255;
		frame[7] = payload.length >> 8 & 255;
		frame.set(payload, 8);
		await this.lock(async () => {
			await this.writeFeatureWithRetry(wired, frame);
			this.lastFramePages = 1;
		});
	}
	async syncClock(now) {
		const set = buildClockPayload(now);
		const confirm = buildClockConfirmPayload(now);
		if (this.hasWiredFrame) {
			await this.sendRawWired(11, 1, set);
			await this.sendRawWired(11, 1, confirm);
			return;
		}
		await this.sendAsync(11, 1, set);
		await this.sendAsync(11, 1, confirm);
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		this.connection.close();
		if (this.wiredFeature && this.wiredFeature !== this.connection) this.wiredFeature.close();
		this.wiredFeature = null;
	}
};
// module-src/keyboard-k98pro/main/node/k98-keymap.ts
/**
* Key / macro code mappings for the 凌豹K98Pro keymap tables.
* Mirrors the legacy reference keymap codec behavior.
*/
var UsageMap = /* @__PURE__ */ new Map();
var ModifierBits = /* @__PURE__ */ new Map();
var ModifierUsages = /* @__PURE__ */ new Map();
var AssignCodes = /* @__PURE__ */ new Map();
var LegacyAssignAliases = /* @__PURE__ */ new Map();
var UsageNames = /* @__PURE__ */ new Map();
var ModifierNames = /* @__PURE__ */ new Map([
	[1, "LCtrl"],
	[2, "LShift"],
	[4, "LAlt"],
	[8, "LWin"],
	[16, "RCtrl"],
	[32, "RShift"],
	[64, "RAlt"],
	[128, "RWin"]
]);
var ComboNames = /* @__PURE__ */ new Map();
var MouseNamesByCode = /* @__PURE__ */ new Map();
var MediaNamesByCode = /* @__PURE__ */ new Map();
function initTables() {
	const addUsage = (name, usage) => UsageMap.set(name.toLowerCase(), usage);
	const addMod = (name, bits) => ModifierBits.set(name.toLowerCase(), bits);
	const addModUsage = (name, usage) => ModifierUsages.set(name.toLowerCase(), usage);
	const addAssign = (name, code) => AssignCodes.set(name, code);
	addUsage("Esc", 41);
	addUsage("Tab", 43);
	addUsage("CapsLk", 57);
	addUsage("CapsLock", 57);
	addUsage("Space", 44);
	addUsage("Backspace", 42);
	addUsage("Back", 42);
	addUsage("Enter", 40);
	addUsage("Insert", 73);
	addUsage("Ins", 73);
	addUsage("Delete", 76);
	addUsage("Del", 76);
	addUsage("Home", 74);
	addUsage("End", 77);
	addUsage("PgUp", 75);
	addUsage("PgDn", 78);
	addUsage("Print", 70);
	addUsage("Pause", 72);
	addUsage("ScrollLk", 71);
	addUsage("ScrLk", 71);
	addUsage("App", 101);
	addUsage("FN2", 251);
	addUsage("Left", 80);
	addUsage("Right", 79);
	addUsage("Up", 82);
	addUsage("Down", 81);
	addUsage("`", 53);
	addUsage("-", 45);
	addUsage("=", 46);
	addUsage("[", 47);
	addUsage("]", 48);
	addUsage("\\", 49);
	addUsage(";", 51);
	addUsage("'", 52);
	addUsage(",", 54);
	addUsage(".", 55);
	addUsage("/", 56);
	addUsage("NumLk", 83);
	addUsage("NumLock", 83);
	addUsage("Num /", 84);
	addUsage("Num/", 84);
	addUsage("Num *", 85);
	addUsage("Num*", 85);
	addUsage("Num -", 86);
	addUsage("Num-", 86);
	addUsage("Num +", 87);
	addUsage("Num+", 87);
	addUsage("Num .", 99);
	addUsage("Num.", 99);
	addUsage("Num Enter", 88);
	for (const [name, bits] of [
		["LCtrl", 1],
		["Ctrl", 1],
		["左Ctrl", 1],
		["LShift", 2],
		["Shift", 2],
		["左Shift", 2],
		["LAlt", 4],
		["Alt", 4],
		["左Alt", 4],
		["LWin", 8],
		["Win", 8],
		["左Win", 8],
		["RCtrl", 16],
		["右Ctrl", 16],
		["RShift", 32],
		["右Shift", 32],
		["RAlt", 64],
		["右Alt", 64],
		["RWin", 128],
		["右Win", 128]
	]) addMod(name, bits);
	for (const [name, usage] of [
		["LCtrl", 224],
		["Ctrl", 224],
		["左Ctrl", 224],
		["LShift", 225],
		["Shift", 225],
		["左Shift", 225],
		["LAlt", 226],
		["Alt", 226],
		["左Alt", 226],
		["LWin", 227],
		["Win", 227],
		["左Win", 227],
		["RCtrl", 228],
		["右Ctrl", 228],
		["RShift", 229],
		["右Shift", 229],
		["RAlt", 230],
		["右Alt", 230],
		["RWin", 231],
		["右Win", 231]
	]) addModUsage(name, usage);
	for (const [name, code] of [
		["播放/暂停", 33554637],
		["上一曲", 33554614],
		["下一曲", 33554613],
		["音量+", 33554665],
		["音量-", 33554666],
		["静音", 33554658],
		["邮件", 33554826],
		["主页", 33554979],
		["停止", 33554615],
		["计算器", 33554834],
		["我的电脑", 33554836],
		["播放器", 33554819],
		["屏幕亮度+", 33554543],
		["屏幕亮度-", 33554544],
		["Ctrl+C", 65542],
		["Ctrl+V", 65561],
		["Ctrl+X", 65563],
		["Ctrl+Z", 65565],
		["Ctrl+A", 65540],
		["Ctrl+S", 65558],
		["Ctrl+Shift+Esc", 196649],
		["Shift+Tab", 131115],
		["Alt+Tab", 262187],
		["Alt+F4", 277760],
		["Win+D", 524295],
		["Win+L", 524303],
		["资源管理器", 524296],
		["鼠标左键", 16843008],
		["鼠标右键", 16908544],
		["鼠标中键", 16974080],
		["后退", 17039616],
		["前进", 17105152],
		["关闭窗口", 277760],
		["任务管理器", 196649],
		["锁定计算机", 524303],
		["显示桌面", 524295],
		["撤销", 65565],
		["保存", 65558],
		["放大视图", 65582],
		["缩小视图", 65581],
		["运行命令", 524309],
		["锁 Win 键", 0x7000001],
		["开关键盘小屏幕", 0x700001c],
		["切换窗口", 0x7000024],
		["切换旋钮功能", 0x700001a],
		["旋钮按键（菜单确认/静音）", 0x700000d],
		["恢复默认设置", 0x8ff0000],
		["切换主灯光模式", 0x8000001],
		["切换侧灯模式", 0x8000002],
		["切换主灯光颜色", 0x8020001],
		["切换侧灯颜色", 0x8020002],
		["切换主灯光亮度", 0x8030001],
		["切换侧灯亮度", 0x8030002],
		["主灯光亮度+", 0x8030100],
		["主灯光亮度-", 0x8030200],
		["切换灯条速度", 0x8040001],
		["切换侧灯速度", 0x8040002]
	]) addAssign(name, code);
	for (const [alias, canonical] of [
		["滚轮按键（菜单确认/静音）", "旋钮按键（菜单确认/静音）"],
		["切换滚轮功能", "切换旋钮功能"],
		["切换灯光模式", "切换主灯光模式"],
		["切换灯光颜色", "切换主灯光颜色"],
		["切换灯光亮度", "切换主灯光亮度"],
		["背光亮度+", "主灯光亮度+"],
		["背光亮度-", "主灯光亮度-"],
		["切换灯条灯效速度", "切换灯条速度"],
		["转换窗口", "切换窗口"],
		["亮度+", "屏幕亮度+"],
		["亮度-", "屏幕亮度-"],
		["放大", "放大视图"],
		["缩小", "缩小视图"],
		["开/关屏幕", "开关键盘小屏幕"],
		["打开资源管理器", "资源管理器"]
	]) LegacyAssignAliases.set(alias, canonical);
	for (let i = 0; i < 26; i++) addUsage(String.fromCharCode(65 + i), 4 + i);
	addUsage("1", 30);
	addUsage("2", 31);
	addUsage("3", 32);
	addUsage("4", 33);
	addUsage("5", 34);
	addUsage("6", 35);
	addUsage("7", 36);
	addUsage("8", 37);
	addUsage("9", 38);
	addUsage("0", 39);
	for (let i = 0; i < 12; i++) addUsage(`F${i + 1}`, 58 + i);
	for (let i = 1; i <= 9; i++) addUsage(`Num${i}`, 88 + i);
	addUsage("Num0", 98);
	UsageNames.set(41, "Esc");
	UsageNames.set(43, "Tab");
	UsageNames.set(57, "CapsLock");
	UsageNames.set(44, "Space");
	UsageNames.set(42, "Backspace");
	UsageNames.set(40, "Enter");
	UsageNames.set(73, "Insert");
	UsageNames.set(76, "Delete");
	UsageNames.set(74, "Home");
	UsageNames.set(77, "End");
	UsageNames.set(75, "PgUp");
	UsageNames.set(78, "PgDn");
	UsageNames.set(70, "Print");
	UsageNames.set(72, "Pause");
	UsageNames.set(71, "ScrollLk");
	UsageNames.set(101, "App");
	UsageNames.set(251, "FN2");
	UsageNames.set(83, "NumLock");
	UsageNames.set(80, "Left");
	UsageNames.set(79, "Right");
	UsageNames.set(82, "Up");
	UsageNames.set(81, "Down");
	UsageNames.set(53, "`");
	UsageNames.set(45, "-");
	UsageNames.set(46, "=");
	UsageNames.set(47, "[");
	UsageNames.set(48, "]");
	UsageNames.set(49, "\\");
	UsageNames.set(51, ";");
	UsageNames.set(52, "'");
	UsageNames.set(54, ",");
	UsageNames.set(55, ".");
	UsageNames.set(56, "/");
	for (let i = 0; i < 26; i++) UsageNames.set(4 + i, String.fromCharCode(65 + i));
	for (let i = 0; i < 9; i++) UsageNames.set(30 + i, String(i + 1));
	UsageNames.set(39, "0");
	for (let i = 0; i < 12; i++) UsageNames.set(58 + i, `F${i + 1}`);
	for (let i = 1; i <= 9; i++) UsageNames.set(88 + i, `Num${i}`);
	UsageNames.set(98, "Num0");
	UsageNames.set(84, "Num /");
	UsageNames.set(85, "Num*");
	UsageNames.set(86, "Num-");
	UsageNames.set(87, "Num+");
	UsageNames.set(99, "Num .");
	UsageNames.set(88, "Num Enter");
	for (const [name, code] of AssignCodes) {
		const type = code >>> 24 & 255;
		if (type === 1 && !MouseNamesByCode.has(code)) MouseNamesByCode.set(code, name);
		else if (type === 2 && !MediaNamesByCode.has(code)) MediaNamesByCode.set(code, name);
		else if (type === 0 && (code >>> 16 & 255) !== 0 && (code & 255) !== 0 && !ComboNames.has(code)) ComboNames.set(code, name);
	}
	if (!ComboNames.has(277760)) ComboNames.set(277760, "Alt+F4");
}
initTables();
var slotKeyLabels = null;
function getSlotKeyLabels(mapping) {
	if (slotKeyLabels) return slotKeyLabels;
	const labels = /* @__PURE__ */ new Map();
	for (let slot = 0; slot < 127; slot++) {
		if (slot === 108) {
			labels.set(slot, "home_key");
			continue;
		}
		const code = mapping.getDefaultSlotCode(0, slot);
		if (code === 0) continue;
		const type = code >>> 24 & 255;
		const b1 = code >>> 16 & 255;
		const b3 = code & 255;
		if (type === 0 && b1 === 0 && UsageNames.has(b3)) labels.set(slot, UsageNames.get(b3));
		else if (type === 0 && b3 === 0 && ModifierNames.has(b1)) labels.set(slot, ModifierNames.get(b1));
		else if (type === 13) labels.set(slot, b1 === 1 ? "FN2" : "FN");
	}
	slotKeyLabels = labels;
	return labels;
}
function decodeCode(code) {
	const type = code >>> 24 & 255;
	const b1 = code >>> 16 & 255;
	const b2 = code >>> 8 & 255;
	const b3 = code & 255;
	switch (type) {
		case 0:
			if (b1 === 0) {
				const name = UsageNames.get(b3) ?? `Usage 0x${b3.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "keyboard",
					target: name,
					label: name
				};
			}
			if (b2 === 0 && b3 === 0) {
				const name = ModifierNames.get(b1) ?? `Mod 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "keyboard",
					target: name,
					label: name
				};
			}
			if (ComboNames.has(code)) {
				const combo = ComboNames.get(code);
				return {
					category: "combo",
					target: combo,
					label: combo
				};
			}
			{
				const parts = [];
				for (const [bit, name] of ModifierNames) if ((b1 & bit) !== 0) parts.push(name);
				parts.push(UsageNames.get(b3) ?? `0x${b3.toString(16).toUpperCase().padStart(2, "0")}`);
				const text = parts.join("+");
				return {
					category: "combo",
					target: text,
					label: text
				};
			}
		case 1:
			if (MouseNamesByCode.has(code)) {
				const mouse = MouseNamesByCode.get(code);
				return {
					category: "mouse",
					target: mouse,
					label: mouse
				};
			}
			{
				const text = `鼠标按键 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "mouse",
					target: text,
					label: text
				};
			}
		case 2:
			if (code === 33554979) return {
				category: "media",
				target: "主页",
				label: "主页"
			};
			if (MediaNamesByCode.has(code)) {
				const media = MediaNamesByCode.get(code);
				return {
					category: "media",
					target: media,
					label: media
				};
			}
			{
				const text = `多媒体 0x${b2.toString(16).toUpperCase().padStart(2, "0")}${b3.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "media",
					target: text,
					label: text
				};
			}
		case 3: return {
			category: "macro",
			target: `M${b3}`,
			label: `宏 ${b3}`,
			playMode: b1,
			count: b2
		};
		case 7: {
			const name = {
				0x7000001: "锁 Win 键",
				0x700000d: "旋钮按键（菜单确认/静音）",
				0x700001a: "切换旋钮功能",
				0x700001c: "开关键盘小屏幕",
				0x7000024: "切换窗口"
			}[code];
			if (name) return {
				category: "command",
				target: name,
				label: name
			};
			const text = `内置功能 0x${b3.toString(16).toUpperCase().padStart(2, "0")}`;
			return {
				category: "command",
				target: text,
				label: text
			};
		}
		case 8: {
			const name = {
				0x8ff0000: "恢复默认设置",
				0x8000001: "切换主灯光模式",
				0x8000002: "切换侧灯模式",
				0x8020001: "切换主灯光颜色",
				0x8020002: "切换侧灯颜色",
				0x8030001: "切换主灯光亮度",
				0x8030002: "切换侧灯亮度",
				0x8030100: "主灯光亮度+",
				0x8030200: "主灯光亮度-",
				0x8040001: "切换灯条速度",
				0x8040002: "切换侧灯速度"
			}[code];
			if (name) return {
				category: "command",
				target: name,
				label: name
			};
			const hex = (v) => v.toString(16).toUpperCase().padStart(2, "0");
			const text = `FN 功能 ${hex(b1)} ${hex(b2)} ${hex(b3)}`;
			return {
				category: "command",
				target: text,
				label: text
			};
		}
		case 13: return b1 === 1 ? {
			category: "keyboard",
			target: "FN2",
			label: "FN2"
		} : {
			category: "keyboard",
			target: "FN",
			label: "FN"
		};
		default: {
			const text = `未识别 0x${code.toString(16).toUpperCase().padStart(8, "0")}`;
			return {
				category: "keyboard",
				target: text,
				label: text
			};
		}
	}
}
function decodeTable(layer, table, mapping) {
	const labels = getSlotKeyLabels(mapping);
	const result = [];
	if (table.length !== 512) return result;
	for (let slot = 0; slot < 127; slot++) {
		const o = slot * 4;
		const code = (table[o] << 24 | table[o + 1] << 16 | table[o + 2] << 8 | table[o + 3]) >>> 0;
		if (code === 0) continue;
		const decoded = decodeCode(code);
		const keyLabel = labels.get(slot) ?? `槽${slot}`;
		if (decoded.category === "keyboard" && keyLabel.trim().toLowerCase() === decoded.target.trim().toLowerCase()) continue;
		const changed = code !== mapping.getDefaultSlotCode(layer, slot) >>> 0;
		result.push({
			slot,
			code,
			keyLabel,
			category: decoded.category,
			target: decoded.target,
			label: decoded.label,
			changed,
			...decoded.playMode !== void 0 ? { playMode: decoded.playMode } : {},
			...decoded.count !== void 0 ? { count: decoded.count } : {}
		});
	}
	return result;
}
// module-src/kit/node/input-hooks.ts
/**
* Global low-level keyboard/mouse hooks (macro recording + Win key lock).
* Installed on the utilityProcess main thread and pumped with a short PeekMessage
* loop; koffi invokes the JS callback synchronously during the pump, mirroring
* the .NET thread + GetMessage loop used by InputHook/WinKeyBlocker.
*
* Model-independent: key names come from the Windows virtual-key table, not from
* any keyboard's keymap.
*/
var koffi = loadKoffi();
var WH_KEYBOARD_LL = 13;
var WH_MOUSE_LL = 14;
var WM_KEYDOWN = 256;
var WM_KEYUP = 257;
var WM_SYSKEYDOWN = 260;
var WM_SYSKEYUP = 261;
var WM_LBUTTONDOWN = 513;
var WM_LBUTTONUP = 514;
var WM_RBUTTONDOWN = 516;
var WM_RBUTTONUP = 517;
var WM_MBUTTONDOWN = 519;
var WM_MBUTTONUP = 520;
var WM_XBUTTONDOWN = 523;
var WM_XBUTTONUP = 524;
var PM_REMOVE = 1;
var VK_LWIN = 91;
var VK_RWIN = 92;
koffi.struct("TWOINHUB_HOOK_MSG", {
	hwnd: "uintptr",
	message: "uint32",
	wParam: "uintptr",
	lParam: "uintptr",
	time: "uint32",
	ptX: "int32",
	ptY: "int32"
});
koffi.struct("TWOINHUB_HOOK_POINT", {
	x: "int32",
	y: "int32"
});
var LowLevelProc = koffi.proto("intptr __stdcall TwoInHubLowLevelProc(int nCode, uintptr wParam, uintptr lParam)");
var user32 = koffi.load("user32.dll");
var kernel = koffi.load("kernel32.dll");
var SetWindowsHookExW = user32.func("void * __stdcall SetWindowsHookExW(int idHook, TwoInHubLowLevelProc *lpfn, void *hMod, uint32 dwThreadId)");
var CallNextHookEx = user32.func("intptr __stdcall CallNextHookEx(void *hhk, int nCode, uintptr wParam, uintptr lParam)");
var UnhookWindowsHookEx = user32.func("bool __stdcall UnhookWindowsHookEx(void *hhk)");
var PeekMessageW = user32.func("bool __stdcall PeekMessageW(_Out_ TWOINHUB_HOOK_MSG *lpMsg, void *hWnd, uint32 wMsgFilterMin, uint32 wMsgFilterMax, uint32 wRemoveMsg)");
var TranslateMessage = user32.func("bool __stdcall TranslateMessage(TWOINHUB_HOOK_MSG *lpMsg)");
var DispatchMessageW = user32.func("intptr __stdcall DispatchMessageW(TWOINHUB_HOOK_MSG *lpMsg)");
var GetModuleHandleW = kernel.func("void * __stdcall GetModuleHandleW(str16 lpModuleName)");
var GetCursorPos = user32.func("bool __stdcall GetCursorPos(_Out_ TWOINHUB_HOOK_POINT *lpPoint)");
var WindowFromPoint = user32.func("void * __stdcall WindowFromPoint(TWOINHUB_HOOK_POINT point)");
var GetAncestor = user32.func("void * __stdcall GetAncestor(void *hwnd, uint32 gaFlags)");
var GetWindowThreadProcessId = user32.func("uint32 __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *lpdwProcessId)");
function keyName(vk) {
	if (vk >= 48 && vk <= 57) return String.fromCharCode(vk);
	if (vk >= 65 && vk <= 90) return String.fromCharCode(vk);
	if (vk >= 112 && vk <= 123) return `F${vk - 111}`;
	if (vk >= 96 && vk <= 105) return `Num${vk - 96}`;
	switch (vk) {
		case 8: return "Backspace";
		case 9: return "Tab";
		case 13: return "Enter";
		case 19: return "Pause";
		case 27: return "Esc";
		case 32: return "Space";
		case 33: return "PgUp";
		case 34: return "PgDn";
		case 35: return "End";
		case 36: return "Home";
		case 37: return "Left";
		case 38: return "Up";
		case 39: return "Right";
		case 40: return "Down";
		case 44: return "Print";
		case 45: return "Insert";
		case 46: return "Delete";
		case 20: return "CapsLock";
		case 144: return "NumLock";
		case 145: return "ScrollLk";
		case 106: return "Num *";
		case 107: return "Num +";
		case 109: return "Num -";
		case 110: return "Num .";
		case 111: return "Num /";
		case 186: return ";";
		case 187: return "=";
		case 188: return ",";
		case 189: return "-";
		case 190: return ".";
		case 191: return "/";
		case 192: return "`";
		case 219: return "[";
		case 220: return "\\";
		case 221: return "]";
		case 222: return "'";
		case 160: return "LShift";
		case 161: return "RShift";
		case 162: return "LCtrl";
		case 163: return "RCtrl";
		case 164: return "LAlt";
		case 165: return "RAlt";
		case 91: return "LWin";
		case 92: return "RWin";
		case 16: return "LShift";
		case 17: return "LCtrl";
		case 18: return "LAlt";
		default: return null;
	}
}
var InputHooks = class {
	keyHook = null;
	mouseHook = null;
	keyProc = null;
	mouseProc = null;
	pumpTimer = null;
	state = {
		winLock: false,
		inputActive: false,
		parentPid: 0,
		ignoreMouseUntil: 0,
		downKeys: /* @__PURE__ */ new Set(),
		captured: null
	};
	queue = [];
	flushScheduled = false;
	onCaptured(listener) {
		this.state.captured = listener;
	}
	setWinLock(enabled) {
		this.state.winLock = enabled;
		if (!enabled) return true;
		if (!this.ensureHooks()) {
			this.state.winLock = false;
			return false;
		}
		return true;
	}
	startInputHook(parentPid) {
		this.state.parentPid = parentPid;
		this.state.downKeys.clear();
		this.state.ignoreMouseUntil = Date.now() + 250;
		this.state.inputActive = true;
		if (!this.ensureHooks()) {
			this.state.inputActive = false;
			return false;
		}
		return true;
	}
	stopInputHook() {
		this.state.inputActive = false;
		this.state.downKeys.clear();
		this.queue.length = 0;
		if (!this.state.winLock) this.releaseHooks();
	}
	ensureHooks() {
		if (this.keyHook && this.mouseHook) return true;
		const module = GetModuleHandleW(null);
		if (!this.keyProc) this.keyProc = koffi.register((nCode, wParam, lParam) => this.keyCallback(nCode, wParam, lParam), koffi.pointer(LowLevelProc));
		if (!this.mouseProc) this.mouseProc = koffi.register((nCode, wParam, lParam) => this.mouseCallback(nCode, wParam, lParam), koffi.pointer(LowLevelProc));
		if (!this.keyHook) this.keyHook = SetWindowsHookExW(WH_KEYBOARD_LL, this.keyProc, module, 0);
		if (!this.mouseHook) this.mouseHook = SetWindowsHookExW(WH_MOUSE_LL, this.mouseProc, module, 0);
		if (!this.keyHook && !this.mouseHook) return false;
		this.startPump();
		return true;
	}
	startPump() {
		if (this.pumpTimer) return;
		this.pumpTimer = setInterval(() => this.pump(), 4);
	}
	releaseHooks() {
		if (this.pumpTimer) {
			clearInterval(this.pumpTimer);
			this.pumpTimer = null;
		}
		if (this.keyHook) {
			try {
				UnhookWindowsHookEx(this.keyHook);
			} catch {}
			this.keyHook = null;
		}
		if (this.mouseHook) {
			try {
				UnhookWindowsHookEx(this.mouseHook);
			} catch {}
			this.mouseHook = null;
		}
	}
	pump() {
		const msg = {
			hwnd: 0,
			message: 0,
			wParam: 0,
			lParam: 0,
			time: 0,
			ptX: 0,
			ptY: 0
		};
		for (let i = 0; i < 50; i++) {
			if (!PeekMessageW(msg, null, 0, 0, PM_REMOVE)) break;
			TranslateMessage(msg);
			DispatchMessageW(msg);
		}
		this.flush();
	}
	flush() {
		if (this.queue.length === 0 || !this.state.captured) return;
		const pending = this.queue;
		this.queue = [];
		for (const [name, down] of pending) try {
			this.state.captured(name, down);
		} catch {}
	}
	emit(name, down) {
		if (!this.state.inputActive) return;
		this.queue.push([name, down]);
		if (!this.flushScheduled) {
			this.flushScheduled = true;
			setImmediate(() => {
				this.flushScheduled = false;
				this.flush();
			});
		}
	}
	keyCallback(nCode, wParam, lParam) {
		if (nCode >= 0) {
			const msg = Number(wParam);
			const down = msg === WM_KEYDOWN || msg === WM_SYSKEYDOWN;
			if (down || msg === WM_KEYUP || msg === WM_SYSKEYUP) {
				const vk = koffi.decode(lParam, "int32");
				if (this.state.winLock && (vk === VK_LWIN || vk === VK_RWIN)) return 1n;
				if (this.state.inputActive) {
					const name = keyName(vk);
					if (name) {
						if (down) {
							if (!this.state.downKeys.has(vk)) {
								this.state.downKeys.add(vk);
								this.emit(name, true);
							}
						} else if (this.state.downKeys.delete(vk)) this.emit(name, false);
					}
				}
			}
		}
		return CallNextHookEx(null, nCode, wParam, lParam);
	}
	mouseCallback(nCode, wParam, lParam) {
		if (nCode >= 0 && this.state.inputActive) {
			const msg = Number(wParam);
			let action = {
				[WM_LBUTTONDOWN]: ["左键", true],
				[WM_LBUTTONUP]: ["左键", false],
				[WM_RBUTTONDOWN]: ["右键", true],
				[WM_RBUTTONUP]: ["右键", false],
				[WM_MBUTTONDOWN]: ["中键", true],
				[WM_MBUTTONUP]: ["中键", false]
			}[msg];
			if (msg === WM_XBUTTONDOWN || msg === WM_XBUTTONUP) action = [(koffi.decode(lParam, 8, "uint32") >>> 16 & 65535) === 2 ? "前进" : "后退", msg === WM_XBUTTONDOWN];
			if (action) {
				const [name, down] = action;
				if (Date.now() >= this.state.ignoreMouseUntil && !this.isCursorOverOwnWindow()) this.emit(name, down);
			}
		}
		return CallNextHookEx(null, nCode, wParam, lParam);
	}
	isCursorOverOwnWindow() {
		if (this.state.parentPid === 0) return false;
		try {
			const pt = {
				x: 0,
				y: 0
			};
			if (!GetCursorPos(pt)) return false;
			const hwnd = WindowFromPoint(pt);
			if (!hwnd) return false;
			const target = GetAncestor(hwnd, 2) || hwnd;
			const pid = [0];
			GetWindowThreadProcessId(target, pid);
			return pid[0] === this.state.parentPid;
		} catch {
			return false;
		}
	}
	dispose() {
		this.releaseHooks();
		if (this.keyProc) {
			try {
				koffi.unregister(this.keyProc);
			} catch {}
			this.keyProc = null;
		}
		if (this.mouseProc) {
			try {
				koffi.unregister(this.mouseProc);
			} catch {}
			this.mouseProc = null;
		}
		this.state.inputActive = false;
		this.state.winLock = false;
	}
};
var S99_WIRELESS_BLOCK_SETTLE_MS = 1e3;
var S99_EVISION_WIRELESS_PROBE_TIMEOUT_MS = 1300;
function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}
var S99EvisionTimeoutError = class extends Error {
	constructor(message = "S99 0x12 推流应答超时") {
		super(message);
		this.name = "S99EvisionTimeoutError";
	}
};
var S99EvisionRejectedError = class extends Error {
	constructor(message = "S99 0x12 推流被键盘拒绝（NACK）") {
		super(message);
		this.name = "S99EvisionRejectedError";
	}
};
var S99StreamingDisabledError = class extends Error {
	constructor(message = "S99 实时灯效请使用 cmd 0x12 推流路径") {
		super(message);
		this.name = "S99StreamingDisabledError";
	}
};
function defaultS99Timing() {
	return {
		sendBufferWaitMs: 200,
		wiredPacketGapMs: 5,
		wiredWriteGapMs: 50,
		minWriteWaitMs: 50,
		functionInfoExtraMs: 50,
		versionExtraMs: 20,
		wirelessBlockPageExtraMs: 70,
		wirelessBlockSettleMs: S99_WIRELESS_BLOCK_SETTLE_MS,
		wirelessMacroExtraMs: 100,
		wirelessReadKeyExtraMs: 100,
		evisionAckTimeoutMs: 500,
		evisionAckTimeoutWirelessMs: 350,
		readTimeoutWiredMs: 600,
		readTimeoutWirelessMs: 900,
		readRetries: 2,
		readGapMs: 10,
		drainTimeoutMs: 1,
		drainMaxFrames: 16
	};
}
function byteHex(bytes, count = 16) {
	const slice = bytes.subarray(0, Math.min(count, bytes.length));
	return Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
}
/**
* Port of static control (S99 4.0.11 / device web driver) static control.
* All HID operations are serialized through one FIFO gate.
*/
var S99Protocol = class {
	connection;
	wireless;
	gate = Promise.resolve();
	disposed = false;
	activeTasks = 0;
	requestCodeSeq = 0;
	timing;
	log;
	outputReportLength;
	inputReportLength;
	constructor(connection, wireless, options = {}) {
		this.connection = connection;
		this.wireless = wireless;
		this.timing = {
			...defaultS99Timing(),
			...options.timing
		};
		this.log = options.log ?? null;
		const info = connection.info;
		this.outputReportLength = Math.max(8, Math.floor(info?.outputReportLength ?? 0) || 64);
		this.inputReportLength = Math.max(8, Math.floor(info?.inputReportLength ?? 0) || 64);
	}
	get isWireless() {
		return this.wireless;
	}
	/** False once a HID write failed/timed out; the host probe reopens the interface. */
	get healthy() {
		return !this.disposed && this.connection.healthy !== false;
	}
	/** True while any command is queued or executing on the HID gate. */
	get busy() {
		return this.activeTasks > 0;
	}
	emit(message) {
		try {
			this.log?.(message);
		} catch {}
	}
	async withGate(task) {
		const previous = this.gate;
		let release;
		this.gate = new Promise((resolve) => {
			release = resolve;
		});
		this.activeTasks++;
		try {
			await previous;
			if (this.disposed) throw new Error("S99 HID connection was disposed");
			return await task();
		} finally {
			this.activeTasks--;
			release();
		}
	}
	/** Build one native output report padded to the interface's real output length. */
	buildPacket(cmd, data, offset, declaredLength, requestCode = 0) {
		const outputLength = this.outputReportLength;
		const raw = new Uint8Array(outputLength);
		if (outputLength < 8) throw new Error(`S99 输出报告长度无效：${outputLength}`);
		if (declaredLength < 0 || declaredLength > 255) throw new Error(`S99 声明长度无效：${declaredLength}`);
		const capacity = outputLength - 8;
		if (declaredLength > capacity) throw new Error(`S99 数据超过接口能力：len=${declaredLength}, capacity=${capacity}`);
		if (data.length > declaredLength) throw new Error(`S99 数据长度超过声明长度：${data.length} > ${declaredLength}`);
		raw[0] = 4;
		raw[1] = requestCode & 255;
		raw[2] = requestCode >> 8 & 255;
		raw[3] = cmd & 255;
		raw[4] = declaredLength;
		raw[5] = offset & 255;
		raw[6] = offset >> 8 & 255;
		raw[7] = 0;
		if (data.length > 0) raw.set(data.subarray(0, data.length), 8);
		return raw;
	}
	async writePacket(cmd, data, offset, declaredLength, waitAfterMs = 0, requestCode) {
		if (!this.healthy) throw new Error("S99 HID 连接已失效，等待自动重连");
		const req = requestCode ?? 0;
		const packet = this.buildPacket(cmd, data, offset, declaredLength, req);
		const wait = Math.max(0, waitAfterMs);
		const started = Date.now();
		this.emit(`tx cmd=${cmd} off=${offset} len=${declaredLength} req=${req} data=${data.length} wait=${wait}ms head=[${byteHex(packet, 18)}]`);
		try {
			await this.connection.write(packet);
		} catch (error) {
			this.emit(`tx FAILED cmd=${cmd} off=${offset}: ${error instanceof Error ? error.message : String(error)}`);
			throw error;
		}
		if (wait > 0) await sleep(wait);
		this.emit(`tx done cmd=${cmd} off=${offset} elapsed=${Date.now() - started}ms`);
	}
	/** Write-side pacing: every write packet waits at least minWriteWaitMs. */
	async writePacedPacket(cmd, data, offset, declaredLength, waitAfterMs = 0) {
		const wait = Math.max(waitAfterMs, this.timing.minWriteWaitMs);
		await this.writePacket(cmd, data, offset, declaredLength, wait);
	}
	/** Empty reads are not errors. Preserve native failures instead of retrying them as timeouts. */
	async readPacket(timeoutMs) {
		if (!this.healthy) throw new Error("S99 HID 连接已失效，等待自动重连");
		const buffer = new Uint8Array(this.inputReportLength);
		const read = await this.connection.read(buffer, Math.max(1, timeoutMs));
		if (read <= 0) return null;
		if (read < 7) {
			this.emit(`rx short read=${read} head=[${byteHex(buffer, read)}]`);
			return null;
		}
		const base = buffer[0] === 4 ? 1 : 0;
		if (read < base + 7) return null;
		const requestCode = buffer[base] | buffer[base + 1] << 8;
		const cmd = buffer[base + 2];
		const declaredLength = buffer[base + 3];
		const offset = buffer[base + 4] | buffer[base + 5] << 8;
		const status = buffer[base + 6];
		const payloadStart = base + 7;
		const available = Math.max(0, read - payloadStart);
		const payloadLength = Math.min(declaredLength, available);
		const payload = new Uint8Array(payloadLength);
		if (payloadLength > 0) payload.set(buffer.subarray(payloadStart, payloadStart + payloadLength));
		return {
			cmd,
			declaredLength,
			offset,
			payload,
			requestCode,
			status
		};
	}
	/** Consume late write echoes/duplicate frames so the next read sees fresh data. */
	async drainInput() {
		const max = Math.max(0, this.timing.drainMaxFrames);
		for (let i = 0; i < max; i++) {
			const frame = await this.readPacket(this.timing.drainTimeoutMs);
			if (!frame) return;
			this.emit(`rx discard cmd=${frame.cmd} off=${frame.offset} len=${frame.declaredLength} payload=${frame.payload.length}`);
		}
	}
	async readUntil(cmd, offset, expectedPayload, timeoutMs, requestCode) {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			const remaining = Math.max(1, deadline - Date.now());
			const packet = await this.readPacket(remaining);
			if (!packet) continue;
			if (packet.cmd !== cmd || packet.offset !== offset || requestCode !== void 0 && packet.requestCode !== requestCode) {
				this.emit(`rx stale/other cmd=${packet.cmd} off=${packet.offset} len=${packet.declaredLength} req=${packet.requestCode}`);
				continue;
			}
			this.emit(`rx cmd=${packet.cmd} off=${packet.offset} len=${packet.declaredLength} payload=${packet.payload.length} req=${packet.requestCode}`);
			if (packet.payload.length < expectedPayload) throw new Error(`S99 响应不完整 cmd=${cmd} off=${offset}: 需要 ${expectedPayload}B, 收到 ${packet.payload.length}B`);
			return packet;
		}
		throw new Error(`S99 读取超时 cmd=${cmd} off=${offset} (${timeoutMs}ms)`);
	}
	get readTimeoutMs() {
		return this.wireless ? this.timing.readTimeoutWirelessMs : this.timing.readTimeoutWiredMs;
	}
	/**
	* Device post-request spacing. Mirrors the explicit sleep after each read
	* request (and the awaited 200 ms sendBuffer for battery). Wired block reads
	* get a small non-zero wired packet gap instead of a 0 ms burst.
	*/
	readSpacingMs(cmd) {
		if (cmd === 26) return this.timing.sendBufferWaitMs;
		if (cmd === 3) return this.timing.versionExtraMs;
		if (!this.wireless) return this.timing.wiredPacketGapMs;
		if (cmd === 5 || cmd === 10) return this.timing.functionInfoExtraMs;
		if (cmd === 8 || cmd === 38) return this.timing.wirelessReadKeyExtraMs;
		return 0;
	}
	get wiredGapMs() {
		return this.wireless ? 0 : this.timing.wiredPacketGapMs;
	}
	/**
	* Idempotent read request: send a short header, validate the matching response.
	* Only reads are retried on timeout; malformed responses fail immediately.
	*/
	async requestPage(cmd, declaredLength, offset) {
		let lastError = null;
		const attempts = Math.max(1, Math.min(4, Math.floor(this.timing.readRetries)));
		for (let attempt = 1; attempt <= attempts; attempt++) try {
			await this.drainInput();
			await this.writePacket(cmd, /* @__PURE__ */ new Uint8Array(0), offset, declaredLength, 0);
			const response = await this.readUntil(cmd, offset, declaredLength, this.readTimeoutMs);
			const spacing = this.readSpacingMs(cmd);
			if (spacing > 0) await sleep(spacing);
			return response;
		} catch (error) {
			lastError = error;
			const message = error instanceof Error ? error.message : String(error);
			const isTimeout = message.includes("读取超时");
			this.emit(`read attempt ${attempt}/${attempts} cmd=${cmd} off=${offset} failed: ${message}`);
			if (!isTimeout || attempt >= attempts) throw error;
			if (this.timing.readGapMs > 0) await sleep(this.timing.readGapMs);
		}
		throw lastError instanceof Error ? lastError : new Error(String(lastError));
	}
	async sendQuick(cmd, waitMs = 0) {
		await this.writePacket(cmd, /* @__PURE__ */ new Uint8Array(0), 0, 0, waitMs);
	}
	/** streaming 0x12/0x13 requestCode (1..65535, never 0). */
	nextRequestCode() {
		this.requestCodeSeq = this.requestCodeSeq + 1 & 65535;
		if (this.requestCodeSeq === 0) this.requestCodeSeq = 1;
		return this.requestCodeSeq;
	}
	/**
	* Wait for the streaming reply carrying this requestCode: true=ACK, false=NACK,
	* null=timeout. Mirrors both reference player and the VGN S99 controller:
	* match the echoed requestCode and treat cmd 0xff as NACK; no per-page checksum
	* or offset validation (the firmware only guarantees the requestCode echo).
	*/
	async waitEvisonAck(requestCode, timeoutMs, context) {
		const deadline = Date.now() + timeoutMs;
		let loggedOther = false;
		while (Date.now() < deadline) {
			const remaining = Math.max(1, deadline - Date.now());
			const packet = await this.readPacket(remaining);
			if (!packet) continue;
			if (packet.requestCode !== requestCode) {
				if (!loggedOther) {
					loggedOther = true;
					this.emit(`evision rx other${context ? ` (${context})` : ""} req=${packet.requestCode} want=${requestCode} cmd=${packet.cmd} off=${packet.offset} status=${packet.status}`);
				}
				continue;
			}
			if (packet.cmd === 255) return false;
			return true;
		}
		return null;
	}
	async readFunctionInfo() {
		return this.withGate(async () => {
			const result = /* @__PURE__ */ new Uint8Array(48);
			for (let packet = 0; packet < 2; packet++) {
				const offset = packet * 24;
				const response = await this.requestPage(5, 24, offset);
				result.set(response.payload.subarray(0, 24), offset);
			}
			return result;
		});
	}
	async writeFunctionInfo(info) {
		return this.withGate(async () => {
			if (info.length < 48) throw new Error(`S99 功能信息长度不足：${info.length}`);
			for (let packet = 0; packet < 2; packet++) {
				const offset = packet * 24;
				const chunk = info.subarray(offset, offset + 24);
				await this.writePacedPacket(6, chunk, offset, 24, this.timing.functionInfoExtraMs);
			}
			await this.drainInput();
		});
	}
	async readBlock(cmd, totalLength) {
		return this.withGate(async () => {
			const result = new Uint8Array(totalLength);
			if (this.wireless) {
				const wirelessLength = Math.min(totalLength, 360);
				for (let offset = 0; offset < wirelessLength; offset += 24) {
					const len = Math.min(24, wirelessLength - offset);
					const response = await this.requestPage(cmd, len, offset);
					result.set(response.payload.subarray(0, len), offset);
				}
				return result;
			}
			await this.sendQuick(1, this.wiredGapMs);
			try {
				for (let offset = 0; offset < totalLength; offset += 56) {
					const len = Math.min(56, totalLength - offset);
					const response = await this.requestPage(cmd, len, offset);
					result.set(response.payload.subarray(0, len), offset);
				}
			} catch (error) {
				try {
					await this.sendQuick(2, this.wiredGapMs);
				} catch {}
				throw error;
			}
			await this.sendQuick(2, this.wiredGapMs);
			return result;
		});
	}
	async writeBlock(cmd, data) {
		return this.withGate(async () => {
			if (this.wireless) {
				const wirelessLength = Math.min(data.length, 360);
				for (let offset = 0; offset < wirelessLength; offset += 24) {
					const len = Math.min(24, wirelessLength - offset);
					await this.writePacedPacket(cmd, data.subarray(offset, offset + len), offset, len, this.timing.wirelessBlockPageExtraMs);
				}
				if (this.timing.wirelessBlockSettleMs > 0) await sleep(this.timing.wirelessBlockSettleMs);
				await this.drainInput();
				return;
			}
			const writeGap = this.timing.wiredWriteGapMs;
			await this.writePacedPacket(1, /* @__PURE__ */ new Uint8Array(0), 0, 0, writeGap);
			for (let offset = 0; offset < data.length; offset += 56) {
				const len = Math.min(56, data.length - offset);
				await this.writePacedPacket(cmd, data.subarray(offset, offset + len), offset, len, writeGap);
			}
			await this.writePacedPacket(2, /* @__PURE__ */ new Uint8Array(0), 0, 0, writeGap);
			await this.drainInput();
		});
	}
	/**
	* Write the custom colour table (cmd 11).
	* Static writes follow the device paced sequences. Realtime frames use the
	* dedicated streaming 0x12/0x13 path (`sendEvisionColors`), not repeated cmd 11.
	*/
	async writeCustomTable(data, streaming = false) {
		if (streaming) throw new S99StreamingDisabledError("S99 实时灯效请使用 cmd 0x12 推流路径");
		await this.writeBlock(11, data);
	}
	async restoreFactory() {
		return this.withGate(async () => {
			await this.writePacedPacket(13, /* @__PURE__ */ new Uint8Array(0), 0, 0, this.timing.sendBufferWaitMs);
			await this.drainInput();
		});
	}
	async writeMacro(payload) {
		return this.withGate(async () => {
			if (this.wireless) for (let offset = 0; offset < payload.length; offset += 24) {
				const len = Math.min(24, payload.length - offset);
				await this.writePacedPacket(21, payload.subarray(offset, offset + len), offset, 24, this.timing.wirelessMacroExtraMs);
			}
			else for (let offset = 0; offset < payload.length; offset += 56) {
				const len = Math.min(56, payload.length - offset);
				await this.writePacedPacket(21, payload.subarray(offset, offset + len), offset, len, this.timing.wiredWriteGapMs);
			}
			await this.drainInput();
		});
	}
	async readPower() {
		return this.withGate(async () => {
			let response;
			try {
				response = await this.requestPage(26, 6, 0);
			} catch (error) {
				if ((error instanceof Error ? error.message : String(error)).includes("读取超时")) return {
					responded: false,
					percent: null,
					charging: false
				};
				throw error;
			}
			if (response.cmd === 255) return {
				responded: false,
				percent: null,
				charging: false
			};
			if (response.payload.length >= 2 && response.payload[0] <= 100) return {
				responded: true,
				percent: response.payload[0],
				charging: response.payload[1] !== 0
			};
			return {
				responded: true,
				percent: null,
				charging: false
			};
		});
	}
	async readBattery() {
		const result = await this.readPower();
		if (!result.responded || result.percent === null) return null;
		return {
			percent: result.percent,
			charging: result.charging
		};
	}
	async readVersion() {
		return this.withGate(async () => {
			let second = null;
			for (let packet = 0; packet < 2; packet++) {
				const offset = packet * 24;
				const response = await this.requestPage(3, 24, offset);
				if (packet === 1) second = response.payload;
			}
			if (second !== null && second.length >= 6) return `V${second[5].toString(16).toUpperCase()}${second[4].toString(16).toUpperCase().padStart(2, "0")}`;
			return "未知";
		});
	}
	/**
	* streaming frame push. Every 56-byte page allocates a new requestCode and waits
	* for the matching reply before sending the next page. Any NACK or timeout
	* aborts the remaining pages immediately (no replay).
	*/
	async sendEvisionColors(rgbTable, chunkSize = 56, gapMs = 0) {
		const chunk = Math.max(8, Math.min(56, Math.floor(chunkSize) || 56));
		const gap = Math.max(0, Math.min(20, gapMs));
		if (this.outputReportLength - 8 < chunk) throw new Error(`S99 实时推流需要 ${chunk + 8} 字节输出报告，当前接口仅 ${this.outputReportLength} 字节`);
		return this.withGate(async () => {
			for (let offset = 0; offset < rgbTable.length; offset += chunk) {
				const len = Math.min(chunk, rgbTable.length - offset);
				const requestCode = this.nextRequestCode();
				const packet = this.buildPacket(18, rgbTable.subarray(offset, offset + len), offset, len, requestCode);
				try {
					await this.connection.write(packet);
				} catch (error) {
					this.emit(`evision tx failed cmd=18 off=${offset} req=${requestCode}: ${error instanceof Error ? error.message : String(error)}`);
					throw error;
				}
				const ack = await this.waitEvisonAck(requestCode, this.wireless ? this.timing.evisionAckTimeoutWirelessMs : this.timing.evisionAckTimeoutMs, `${this.wireless ? "2.4G" : "wired"} off=${offset}`);
				if (ack === null) {
					this.emit(`evision ${this.wireless ? "wireless" : "wired"} ack timeout off=${offset} req=${requestCode}`);
					throw new S99EvisionTimeoutError();
				}
				if (ack === false) {
					this.emit(`evision NACK off=${offset} req=${requestCode}`);
					throw new S99EvisionRejectedError();
				}
				if (gap > 0 && offset + len < rgbTable.length) await sleep(gap);
			}
		});
	}
	/**
	* 2.4G link probe: one cmd 26 packet using the static requestCode 0 (static control),
	* waiting up to 1300 ms for a cmd 26 reply / NACK (0xff = sleeping/offline).
	* The receiver's internal RF transaction timeout is ~1018 ms, hence the longer window.
	*/
	async probeWirelessLink(timeoutMs = S99_EVISION_WIRELESS_PROBE_TIMEOUT_MS) {
		if (!this.wireless) return true;
		return this.withGate(async () => {
			const packet = this.buildPacket(26, /* @__PURE__ */ new Uint8Array(0), 0, 0, 0);
			try {
				await this.connection.write(packet);
			} catch (error) {
				this.emit(`wireless probe tx failed: ${error instanceof Error ? error.message : String(error)}`);
				return false;
			}
			const deadline = Date.now() + Math.max(50, timeoutMs);
			while (Date.now() < deadline) {
				const remaining = Math.max(1, deadline - Date.now());
				const reply = await this.readPacket(remaining);
				if (!reply) continue;
				if (reply.cmd === 255) {
					this.emit("wireless probe NACK");
					return false;
				}
				if (reply.cmd !== 26) continue;
				this.emit(`wireless probe ok cmd=${reply.cmd}`);
				return true;
			}
			this.emit(`wireless probe timeout (${timeoutMs}ms)`);
			return false;
		});
	}
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		try {
			await Promise.race([this.gate.catch(() => void 0), sleep(500)]);
		} catch {}
		try {
			this.connection.close();
		} catch {}
	}
};
// module-src/diagnostics/main/diag-worker.ts
/**
* Read-only diagnostics worker (`diag-worker.cjs`, Electron utilityProcess).
*
* Request/response (newline-delimited JSON on stdin/stdout or utilityProcess
* postMessage — same framing the backend's NodeHostLink uses):
*   request  {"id":N,"cmd":"inspect","vendorIds":[9610,...],"claims":[...],"coordinationDir":"..."}
*   response {"id":N,"ok":true,"hid":{...},"probes":[...]}
*   request  {"id":N,"cmd":"listen_start"} / {"id":N,"cmd":"listen_stop"}
*   event    {"event":"diag.key","payload":{name,down,at}}
*
* Safety boundary:
*  - Only enumerates the vendor IDs supplied by the backend (derived from
*    installed module hidFilters) and never opens unrelated HID devices.
*  - G5 wired identity uses the existing 0x82 / 0x06 read-only request.
*  - G5 wireless identity is only the read-only 0x07 ping + 0x05 GET. It uses
*    the verified real-dongle layout ({ offset: 5, length: 6 }) so a valid 0x05
*    reply can be matched against module claims; rawHex/trace stay bounded.
*  - `query` (manual, user-triggered) only sends GET commands for 258A-family
*    devices (G5 0x82/0x84/0x83/0x87 wired, 0x07+0x05/0x44/0x4A wireless;
*    K98Pro 0x82/0x83/0x84/0x87 wired, 0x07+0x05/0x44/0x4A wireless) and reads
*    replies leniently (real dongle trailers are not always byte-sum checksums;
*    one HID read can concatenate several 20-byte reports). Never sends wireless
*    0x06 or wired 0x11 and never writes config/macros/keymaps.
*  - S99 only uses `readVersion()` (cmd 3), a read command.
*  - An interface leased in `<coordination>/leases/*.json` by a live module
*    process is skipped (`lease-held`) so a running keyboard host is not disturbed.
*  - `TWOINHUB_DIAGNOSTICS_HID=off`, non-win32, or `TWOINHUB_TRANSPORT=mock`
*    yields skipped HID/probes with a reason.
*/
var G5_WIRED_FRAME_LENGTH = 520;
/** SinoWealth G5 family HID keys only (KS99 + Lingbao K98/MK75/K87/K75). */
var G5_HID_KEYS = /* @__PURE__ */ new Set(["258A:010C", "3554:FA09"]);
var out = (message) => {
	const parentPort = process.parentPort;
	if (parentPort && typeof parentPort.postMessage === "function") {
		parentPort.postMessage({
			type: "out",
			line: JSON.stringify(message)
		});
		return;
	}
	process.stdout.write(JSON.stringify(message) + "\n");
};
/** Stage/progress log forwarded to the backend's mainLogs ring buffer. */
function emitLog(level, text) {
	out({
		event: "diag.log",
		payload: {
			at: Date.now(),
			level,
			text
		}
	});
}
function envValue(name) {
	return (Reflect.get(globalThis, "process")?.env?.[name] ?? "").trim();
}
function hidDisabledReason() {
	if (process.platform !== "win32") return "non-windows";
	if (envValue("TWOINHUB_DIAGNOSTICS_HID").toLowerCase() === "off") return "disabled-by-env";
	if ((envValue("TWOINHUB_TRANSPORT") || envValue("BECODING_TRANSPORT")).toLowerCase() === "mock") return "mock-transport";
	return null;
}
function interfaceHash(path) {
	return (0, node_crypto.createHash)("sha256").update(path.toLowerCase()).digest("hex");
}
async function readCoordinationLeases(directory) {
	const byHash = /* @__PURE__ */ new Map();
	if (!directory) return byHash;
	let files;
	try {
		files = await (0, node_fs_promises.readdir)((0, node_path.join)(directory, "leases"));
	} catch {
		return byHash;
	}
	const now = Date.now();
	for (const file of files) {
		if (!file.endsWith(".json")) continue;
		try {
			const raw = JSON.parse(await (0, node_fs_promises.readFile)((0, node_path.join)(directory, "leases", file), "utf8"));
			const expiresAt = typeof raw.expiresAt === "number" ? raw.expiresAt : null;
			if (expiresAt === null || expiresAt <= now) continue;
			const base = file.slice(0, -5).toLowerCase();
			const owner = {
				...typeof raw.pid === "number" ? { pid: raw.pid } : {},
				...typeof raw.moduleId === "string" ? { moduleId: raw.moduleId } : {},
				expiresAt
			};
			const list = byHash.get(base) ?? [];
			list.push(owner);
			byHash.set(base, list);
		} catch {}
	}
	return byHash;
}
function toPublicInterface(iface) {
	return {
		path: iface.path,
		vendorId: iface.vendorId,
		productId: iface.productId,
		usagePage: iface.usagePage,
		usage: iface.usage,
		inputReportLength: iface.inputReportLength,
		outputReportLength: iface.outputReportLength,
		featureReportLength: iface.featureReportLength,
		productString: iface.productString,
		manufacturer: iface.manufacturer,
		serialNumber: iface.serialNumber
	};
}
function isG5ModelInterface(iface) {
	const hidKey = require_device_identity.normalizeHidKey(iface.vendorId, iface.productId);
	if (hidKey === "258A:010C") return iface.featureReportLength >= G5_WIRED_FRAME_LENGTH && iface.usagePage === 65280 && iface.usage === 1;
	if (hidKey === "3554:FA09") return iface.outputReportLength >= 20 && iface.usagePage === 65282 && iface.usage === 2;
	return false;
}
function isS99Interface(iface) {
	return iface.vendorId === 12815 && (iface.productId === 20565 || iface.productId === 20616) && iface.usagePage === 65308 && iface.usage === 146 && (iface.outputReportLength > 0 || iface.featureReportLength > 0);
}
/** K98Pro (258A:019D wired / 258A:0150 wireless): FF02/02 command collection. */
function isK98ProInterface(iface) {
	if (iface.vendorId !== 9610 || iface.usagePage !== 65282 || iface.usage !== 2) return false;
	if (iface.productId === 413) return iface.featureReportLength >= 512;
	if (iface.productId === 336) return iface.outputReportLength >= 20;
	return false;
}
async function probeG5(iface, channel, claims) {
	const hidKey = require_device_identity.normalizeHidKey(iface.vendorId, iface.productId) ?? "";
	const expected = [...new Set(claims.map((claim) => claim.token))];
	const trace = [];
	const base = {
		hidKey,
		vendorId: iface.vendorId,
		productId: iface.productId,
		channel,
		path: iface.path,
		probe: "g5-psd",
		status: "unknown",
		expected,
		claims: claims.map((claim) => ({ ...claim }))
	};
	let connection = null;
	try {
		connection = new HidConnection(iface, channel === "wired" ? {
			read: false,
			write: true
		} : {
			read: true,
			write: true
		});
		const active = connection;
		const connectionLike = {
			setFeature: (frame) => active.setFeature(frame),
			getFeature: (reportId, length) => active.getFeature(reportId, length),
			write: (report) => active.write(report),
			read: (buffer, timeoutMs) => active.read(buffer, timeoutMs),
			close: () => active.close()
		};
		const recordTrace = (line) => {
			if (trace.length < 32) trace.push(line);
		};
		const result = channel === "wired" ? await readG5WiredIdentity(connectionLike, { trace: recordTrace }) : await readG5WirelessIdentity(connectionLike, { trace: recordTrace });
		if (result.status === "identity") {
			const observed = result.bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
			return {
				...base,
				status: "identity",
				observed,
				rawHex: result.rawHex,
				trace,
				matchedModules: claims.filter((claim) => claim.token === observed).map((claim) => claim.moduleId)
			};
		}
		return {
			...base,
			status: "unknown",
			reason: result.reason,
			...result.rawHex ? { rawHex: result.rawHex } : {},
			trace
		};
	} catch (error) {
		return {
			...base,
			status: "error",
			reason: error instanceof Error ? error.message : String(error),
			trace
		};
	} finally {
		try {
			connection?.close();
		} catch {}
	}
}
async function probeS99(iface) {
	const base = {
		hidKey: require_device_identity.normalizeHidKey(iface.vendorId, iface.productId) ?? "",
		vendorId: iface.vendorId,
		productId: iface.productId,
		channel: iface.productId === 20616 ? "wireless" : "wired",
		path: iface.path,
		probe: "s99-version",
		status: "unknown",
		claims: []
	};
	let connection = null;
	try {
		connection = new HidConnection(iface, {
			read: true,
			write: true
		});
		const version = await new S99Protocol(connection, base.channel === "wireless").readVersion();
		if (version && version !== "未知") return {
			...base,
			status: "ok",
			reason: "version-response",
			version
		};
		return {
			...base,
			status: "unknown",
			reason: "no-version-response"
		};
	} catch (error) {
		return {
			...base,
			status: "error",
			reason: error instanceof Error ? error.message : String(error)
		};
	} finally {
		try {
			connection?.close();
		} catch {}
	}
}
async function inspect(options) {
	const skippedReason = hidDisabledReason();
	if (skippedReason) {
		emitLog("info", `HID inspection skipped: ${skippedReason}`);
		return {
			ok: true,
			hid: {
				skipped: true,
				skippedReason,
				vendorIds: options.vendorIds,
				interfaces: [],
				error: null
			},
			probes: []
		};
	}
	const interfaces = [];
	let hidError = null;
	const enumerationStartedAt = Date.now();
	for (const vendorId of options.vendorIds) {
		const startedAt = Date.now();
		const vendorTag = `0x${vendorId.toString(16).padStart(4, "0")}`;
		emitLog("info", `enumerate vendor ${vendorTag} start`);
		try {
			let found = 0;
			for (const iface of enumerateHidInterfaces(vendorId)) {
				found += 1;
				if (!interfaces.some((item) => item.path === iface.path)) interfaces.push(toPublicInterface(iface));
			}
			emitLog("info", `enumerate vendor ${vendorTag} done: ${found} interface(s), ${Date.now() - startedAt}ms`);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			emitLog("warn", `enumerate vendor ${vendorTag} failed: ${message}`);
			hidError = `${hidError ? `${hidError}; ` : ""}vid ${vendorTag}: ${message}`;
		}
	}
	emitLog("info", `enumeration done: ${interfaces.length} interface(s) across ${options.vendorIds.length} vendor(s), ${Date.now() - enumerationStartedAt}ms${hidError ? `, error=${hidError}` : ""}`);
	const leases = await readCoordinationLeases(options.coordinationDir);
	emitLog("info", `coordination leases loaded: ${leases.size} live path(s)`);
	const probes = [];
	for (const iface of interfaces) {
		const isG5 = isG5ModelInterface(iface);
		const isS99 = isS99Interface(iface);
		const channel = isG5 ? iface.featureReportLength >= G5_WIRED_FRAME_LENGTH ? "wired" : "wireless" : iface.productId === 20616 ? "wireless" : "wired";
		const base = {
			hidKey: require_device_identity.normalizeHidKey(iface.vendorId, iface.productId) ?? "",
			vendorId: iface.vendorId,
			productId: iface.productId,
			channel,
			path: iface.path
		};
		if (!isG5 && !isS99) {
			probes.push({
				...base,
				probe: "none",
				status: "skipped",
				reason: "unsupported-interface",
				claims: []
			});
			continue;
		}
		const probeKind = isG5 ? "g5-psd" : "s99-version";
		const pathTag = iface.path.length > 96 ? `...${iface.path.slice(-96)}` : iface.path;
		const heldLease = leases.get(interfaceHash(iface.path))?.[0];
		if (heldLease) {
			emitLog("info", `probe skip (lease-held) ${base.hidKey} ${probeKind} ${pathTag}`);
			probes.push({
				...base,
				probe: isG5 ? "g5-psd" : "s99-version",
				status: "skipped",
				reason: "lease-held",
				owner: heldLease,
				claims: []
			});
			continue;
		}
		const claimsForInterface = G5_HID_KEYS.has(base.hidKey) ? options.claims.filter((claim) => claim.scheme === "sinowealth-g5-psd.v1") : [];
		const probeStartedAt = Date.now();
		emitLog("info", `probe start ${base.hidKey} ${probeKind} channel=${channel} ${pathTag}`);
		const probe = isG5 ? await probeG5(iface, channel, claimsForInterface) : await probeS99(iface);
		emitLog("info", `probe done ${base.hidKey} ${probeKind} status=${probe.status}${probe.reason ? ` reason=${probe.reason}` : ""} ${Date.now() - probeStartedAt}ms`);
		const owner = leases.get(interfaceHash(iface.path))?.[0];
		probes.push(owner ? {
			...probe,
			owner
		} : probe);
	}
	return {
		ok: true,
		hid: {
			skipped: false,
			skippedReason: null,
			vendorIds: options.vendorIds,
			interfaces,
			error: hidError
		},
		probes
	};
}
function parsePsdValue(value) {
	if (Array.isArray(value) && value.length === 6) {
		const bytes = value.map((v) => Number(v));
		return bytes.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ? bytes : null;
	}
	if (typeof value === "string") {
		const parts = value.split(",").map((p) => Number(p.trim()));
		if (parts.length === 6 && parts.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return parts;
	}
	return null;
}
function hexOf(bytes) {
	return Array.from({ length: bytes.length }, (_, i) => Number(bytes[i]).toString(16).padStart(2, "0")).join("");
}
function parseG5Models(raw) {
	const models = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") continue;
		const record = item;
		const id = typeof record.id === "string" ? record.id : "";
		if (!id) continue;
		const meta = record.meta && typeof record.meta === "object" ? record.meta : null;
		models.push({
			id,
			displayName: typeof record.displayName === "string" ? record.displayName : id,
			psd: parsePsdValue(record.psd) ?? parsePsdValue(meta?.psd),
			keys: Array.isArray(record.keys) ? record.keys : [],
			hiddenKeys: Array.isArray(record.hiddenKeys) ? record.hiddenKeys : void 0,
			fn1TableHex: typeof meta?.fn1TableHex === "string" ? meta.fn1TableHex : null
		});
	}
	return models;
}
async function drainWirelessInput(connection, maxReads = 4) {
	let drained = 0;
	for (let i = 0; i < maxReads; i++) {
		const buffer = /* @__PURE__ */ new Uint8Array(64);
		let read = 0;
		try {
			read = await connection.read(buffer, 10);
		} catch {
			break;
		}
		if (read <= 0) break;
		drained++;
	}
	return drained;
}
/**
* Lenient 2.4G GET: accept real-dongle replies whose trailer is either the
* byte sum or 0 (real 258A:0150 leaves many trailers non-summed), and handle
* a single HID read that concatenates several 20-byte reports.
*/
async function readWirelessLenient(connection, command, length, options = {}) {
	const timeoutMs = options.timeoutMs ?? 2500;
	await drainWirelessInput(connection);
	const request = buildWirelessFrame(command, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0));
	const pages = [];
	const rawHex = [];
	const seen = /* @__PURE__ */ new Set();
	await connection.write(request);
	await new Promise((resolve) => setTimeout(resolve, 80));
	const deadline = Date.now() + Math.max(400, timeoutMs);
	while (Date.now() < deadline) {
		const buffer = /* @__PURE__ */ new Uint8Array(64);
		let read = 0;
		try {
			read = await connection.read(buffer, 350);
		} catch {
			continue;
		}
		if (read < 20) continue;
		for (let offset = 0; offset + 20 <= read; offset += 20) {
			const frame = buffer.subarray(offset, offset + 20);
			if (frame[0] !== 19) continue;
			if ((frame[1] & 127) !== (command & 127)) continue;
			rawHex.push(hexOf(frame));
			if ((frame[2] & 128) !== 0) continue;
			const total = frame[2] & 127;
			const index = frame[3];
			const payloadLen = Math.min(14, frame[4] & 15);
			const page = /* @__PURE__ */ new Uint8Array(14);
			page.set(frame.subarray(5, 5 + payloadLen), 0);
			if (!seen.has(index)) {
				seen.add(index);
				pages[index] = page;
			}
			if (total > 0 && pages.filter(Boolean).length >= total) break;
			if (options.expectedPages && pages.filter(Boolean).length >= options.expectedPages) break;
			if (!options.expectedPages && offset + 20 >= read && pages.length > 0) {
				if (total <= 1) break;
			}
		}
		if (pages.filter(Boolean).length > 0) {
			const want = options.expectedPages ?? Math.max(1, pages.length);
			if (want > 0 && pages.filter(Boolean).length >= want) break;
		}
	}
	return {
		pages,
		rawHex
	};
}
function joinWirelessPages(pages, length) {
	const out = new Uint8Array(length);
	for (let i = 0; i < pages.length; i++) {
		const page = pages[i];
		if (!page) continue;
		const offset = i * 14;
		if (offset >= length) break;
		const take = Math.min(14, length - offset);
		out.set(page.subarray(0, take), offset);
	}
	return out;
}
function slotsToQuery(list) {
	return list.map((slot) => ({
		slot: slot.slot,
		code: `0x${(slot.code >>> 0).toString(16).toUpperCase().padStart(8, "0")}`,
		keyLabel: slot.keyLabel,
		category: slot.category,
		target: slot.target,
		label: slot.label,
		changed: slot.changed
	}));
}
async function queryG5(iface, channel, models, claims) {
	const hidKey = require_device_identity.normalizeHidKey(iface.vendorId, iface.productId) ?? "";
	const trace = [];
	const recordTrace = (line) => {
		if (trace.length < 64) trace.push(line);
	};
	const base = {
		hidKey,
		vendorId: iface.vendorId,
		productId: iface.productId,
		channel,
		family: "g5",
		path: iface.path,
		modelId: null,
		modelName: null,
		status: "ok",
		trace
	};
	let connection = null;
	try {
		connection = new HidConnection(iface, channel === "wired" ? {
			read: false,
			write: true
		} : {
			read: true,
			write: true
		});
		const active = connection;
		const connectionLike = {
			setFeature: (frame) => active.setFeature(frame),
			getFeature: (reportId, length) => active.getFeature(reportId, length),
			write: (report) => active.write(report),
			read: (buffer, timeoutMs) => active.read(buffer, timeoutMs),
			close: () => active.close()
		};
		let identity = {
			ok: false,
			reason: "no-reply"
		};
		const identityRaw = channel === "wired" ? await readG5WiredIdentity(connectionLike, { trace: recordTrace }) : await readG5WirelessIdentity(connectionLike, { trace: recordTrace });
		const identityPsd = identityRaw.status === "identity" ? identityRaw.bytes : null;
		if (identityRaw.status === "identity") {
			identity = {
				ok: true,
				psd: identityRaw.bytes.map((b) => b.toString(16).padStart(2, "0")).join(""),
				rawHex: identityRaw.rawHex
			};
			recordTrace(`identity psd ${identity.psd}`);
		} else {
			identity = {
				ok: false,
				reason: identityRaw.reason,
				...identityRaw.rawHex ? { rawHex: identityRaw.rawHex } : {}
			};
			recordTrace(`identity failed: ${identityRaw.reason}`);
		}
		base.identity = identity;
		const token = identity.psd ?? null;
		const model = token ? models.find((m) => m.psd && m.psd.map((b) => b.toString(16).padStart(2, "0")).join("") === token) ?? null : null;
		base.modelId = model?.id ?? null;
		base.modelName = model?.displayName ?? null;
		let config;
		if (channel === "wired") try {
			const result = await readWiredOnce(connectionLike, 132, 0, 128);
			const tailValid = result.length >= 128 && result[126] === 90 && result[127] === 165;
			config = {
				ok: true,
				length: result.length,
				hex: hexOf(result),
				tailValid
			};
		} catch (error) {
			config = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		else try {
			const { pages, rawHex } = await readWirelessLenient(connectionLike, 68, 128, {
				timeoutMs: 2500,
				expectedPages: 10
			});
			const joined = joinWirelessPages(pages, 128);
			const received = pages.filter(Boolean).length;
			const tailValid = pages[9] !== void 0 || received >= 10 ? joined[126] === 90 && joined[127] === 165 : void 0;
			config = {
				ok: received > 0,
				length: Math.min(128, received * 14),
				hex: hexOf(joined),
				...tailValid !== void 0 ? { tailValid } : {},
				...received > 0 ? {} : { reason: "no-reply" }
			};
			if (rawHex.length > 0) recordTrace(`config raw frames: ${rawHex.join(" ")}`);
		} catch (error) {
			config = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		base.config = config;
		let battery;
		if (channel === "wired") try {
			const reply = await readWiredOnce(connectionLike, 135, 2, 2);
			const reading = decodeG5Battery(reply[0], reply[1]);
			battery = {
				ok: true,
				percent: reading.percent,
				charging: reading.charging,
				state: reading.state,
				flags: reading.flags,
				rawHex: hexOf(reply)
			};
		} catch (error) {
			battery = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		else try {
			const { pages, rawHex } = await readWirelessLenient(connectionLike, 74, 2, { timeoutMs: 1500 });
			if (pages.length > 0 && pages[0]) {
				const reading = decodeG5Battery(pages[0][0], pages[0][1]);
				battery = {
					ok: true,
					percent: reading.percent,
					charging: reading.charging,
					state: reading.state,
					flags: reading.flags,
					rawHex: hexOf(pages[0].subarray(0, 2))
				};
				if (rawHex.length > 0) recordTrace(`battery raw frames: ${rawHex.join(" ")}`);
			} else battery = {
				ok: false,
				reason: "no-reply"
			};
		} catch (error) {
			battery = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		base.battery = battery;
		if (channel === "wired") base.keymap = await readG5Keymap(connectionLike, model, recordTrace);
		else base.keymap = {
			ok: false,
			layers: [],
			reason: "wired-only"
		};
		const anyOk = Boolean(identity.ok || config.ok || battery.ok || base.keymap?.ok);
		const allOk = Boolean(identity.ok && config.ok && battery.ok && (base.keymap?.ok ?? false));
		base.status = anyOk ? allOk ? "ok" : "partial" : "error";
		if (!anyOk) base.reason = identity.reason ?? "no-reply";
		return {
			result: base,
			identityPsd
		};
	} catch (error) {
		return {
			result: {
				...base,
				status: "error",
				reason: error instanceof Error ? error.message : String(error)
			},
			identityPsd: null
		};
	} finally {
		try {
			connection?.close();
		} catch {}
	}
}
/** One lenient wired GET through feature report 0x06 (same header shape as readWiredBlock). */
async function readWiredOnce(connection, command, index, length) {
	const header = new Uint8Array(G5_WIRED_FRAME_LENGTH);
	header[0] = 6;
	header[1] = (command | 128) & 255;
	header[2] = index & 255;
	header[3] = 0;
	header[4] = 1;
	header[5] = 0;
	header[6] = length & 255;
	header[7] = length >> 8 & 255;
	await new Promise((resolve) => setTimeout(resolve, 15));
	await connection.setFeature(header);
	await new Promise((resolve) => setTimeout(resolve, 30));
	const reply = await connection.getFeature(6, G5_WIRED_FRAME_LENGTH);
	if (reply.length < 8 + length || reply[0] !== 6 || (reply[1] & 127) !== (command & 127)) throw new Error(`读取有线数据失败（cmd 0x${command.toString(16).toUpperCase()}）`);
	return Uint8Array.from(reply.subarray(8, 8 + length));
}
async function readG5Keymap(connection, model, trace) {
	const layers = [];
	const mapping = model ? createKeymapMapping({
		keys: model.keys,
		hiddenKeys: model.hiddenKeys,
		meta: { fn1TableHex: model.fn1TableHex ?? void 0 }
	}) : null;
	for (let layer = 0; layer <= 3; layer++) try {
		let table = null;
		let lastError = "";
		for (let attempt = 1; attempt <= 2 && table === null; attempt++) {
			const result = await readWiredOnce(connection, 131, layer, 512);
			if (result.every((b) => b === 0)) {
				lastError = "empty-table";
				continue;
			}
			table = result;
		}
		if (!table) {
			layers.push({
				layer,
				ok: false,
				reason: lastError || "no-reply"
			});
			continue;
		}
		trace(`keymap layer ${layer}: ${hexOf(table.subarray(0, 16))}… tail=${hexOf(table.subarray(508, 512))}`);
		const entry = {
			layer,
			ok: true,
			tableHex: hexOf(table)
		};
		if (mapping) {
			const decoded = decodeTable$1(layer, table, mapping);
			entry.slotCount = decoded.length;
			entry.slots = slotsToQuery(decoded);
		}
		layers.push(entry);
	} catch (error) {
		layers.push({
			layer,
			ok: false,
			reason: error instanceof Error ? error.message : String(error)
		});
	}
	const okLayers = layers.filter((layer) => layer.ok).length;
	return {
		ok: okLayers > 0,
		layers,
		...okLayers === 4 ? {} : { reason: okLayers === 0 ? "all-layers-failed" : `${okLayers}/4 layers` }
	};
}
async function queryK98Pro(iface, channel) {
	const hidKey = require_device_identity.normalizeHidKey(iface.vendorId, iface.productId) ?? "";
	const trace = [];
	const recordTrace = (line) => {
		if (trace.length < 64) trace.push(line);
	};
	const base = {
		hidKey,
		vendorId: iface.vendorId,
		productId: iface.productId,
		channel,
		family: "k98pro",
		path: iface.path,
		modelId: "lingbao-k98pro",
		modelName: "凌豹K98Pro",
		status: "ok",
		trace
	};
	let connection = null;
	let protocol = null;
	try {
		connection = new HidConnection(iface, channel === "wired" ? {
			read: false,
			write: true
		} : {
			read: true,
			write: true
		});
		const active = connection;
		protocol = new K98Protocol(active, 119);
		if (channel === "wired") protocol.attachWiredFeature(active);
		let identity;
		if (channel === "wired") try {
			const reply = await readK98WiredRead(active, 130, 1, 8);
			identity = {
				ok: true,
				psd: hexOf(reply.subarray(0, 6)),
				rawHex: hexOf(reply)
			};
		} catch (error) {
			identity = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		else try {
			await drainWirelessInput(active);
			await active.write(buildWirelessFrame(7, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0)));
			await new Promise((resolve) => setTimeout(resolve, 60));
			const pingReply = await readWirelessFirstFrame(active, 7, 600, false, recordTrace);
			recordTrace(`ping reply: ${pingReply ? hexOf(pingReply) : "none"}`);
			if (!pingReply) identity = {
				ok: false,
				reason: "ping-unconfirmed"
			};
			else {
				await new Promise((resolve) => setTimeout(resolve, 120));
				await drainWirelessInput(active);
				await active.write(buildWirelessFrame(5, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0)));
				await new Promise((resolve) => setTimeout(resolve, 100));
				const psdReply = await readWirelessFirstFrame(active, 5, 1500, false, recordTrace);
				if (!psdReply) identity = {
					ok: false,
					reason: "no-reply"
				};
				else {
					const payloadLength = psdReply[4] & 15;
					const psdBytes = Array.from(psdReply.subarray(5, 5 + Math.max(0, Math.min(payloadLength, 14))));
					identity = {
						ok: psdBytes.length >= 6,
						psd: psdBytes.slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join(""),
						rawHex: hexOf(psdReply),
						...psdBytes.length >= 6 ? {} : { reason: "bad-frame" }
					};
				}
			}
		} catch (error) {
			identity = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		base.identity = identity;
		if (channel === "wired") {
			const layers = [];
			for (let layer = 0; layer <= 3; layer++) try {
				const table = await protocol.readLayer(layer);
				recordTrace(`keymap layer ${layer}: ${hexOf(table.subarray(0, 16))}… tail=${hexOf(table.subarray(508, 512))}`);
				const decoded = decodeTable(layer, table, protocol);
				layers.push({
					layer,
					ok: true,
					tableHex: hexOf(table),
					slotCount: decoded.length,
					slots: slotsToQuery(decoded)
				});
			} catch (error) {
				layers.push({
					layer,
					ok: false,
					reason: error instanceof Error ? error.message : String(error)
				});
			}
			const okLayers = layers.filter((entry) => entry.ok).length;
			base.keymap = {
				ok: okLayers > 0,
				layers,
				...okLayers === 4 ? {} : { reason: okLayers === 0 ? "all-layers-failed" : `${okLayers}/4 layers` }
			};
		} else base.keymap = {
			ok: false,
			layers: [],
			reason: "wired-only"
		};
		if (channel === "wired") try {
			const reply = await readK98WiredRead(active, 132, 0, 128);
			base.config = {
				ok: true,
				length: reply.length,
				hex: hexOf(reply),
				tailValid: reply[126] === 90 && reply[127] === 165
			};
		} catch (error) {
			base.config = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		else try {
			await new Promise((resolve) => setTimeout(resolve, 120));
			await drainWirelessInput(active);
			const frame = buildWirelessFrame(68, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0));
			await active.write(frame);
			await new Promise((resolve) => setTimeout(resolve, 100));
			const pages = await collectWirelessPages(active, 68, 10, 2500);
			const joined = joinWirelessPages(pages, 128);
			const received = pages.filter(Boolean).length;
			const tailValid = pages[9] !== void 0 || received >= 10 ? joined[126] === 90 && joined[127] === 165 : void 0;
			base.config = {
				ok: received > 0,
				length: Math.min(128, received * 14),
				hex: hexOf(joined),
				...tailValid !== void 0 ? { tailValid } : {},
				...received > 0 ? {} : { reason: "no-reply" }
			};
		} catch (error) {
			base.config = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		if (channel === "wired") try {
			base.battery = {
				ok: true,
				percent: null,
				rawHex: hexOf(await readK98WiredRead(active, 135, 2, 2)),
				state: "unimplemented-or-unknown"
			};
		} catch (error) {
			base.battery = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		else try {
			await new Promise((resolve) => setTimeout(resolve, 120));
			await drainWirelessInput(active);
			const frame = buildWirelessFrame(74, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0));
			await active.write(frame);
			await new Promise((resolve) => setTimeout(resolve, 100));
			const reply = await readWirelessFirstFrame(active, 74, 1500, false, recordTrace);
			base.battery = reply ? {
				ok: true,
				percent: null,
				rawHex: hexOf(reply.subarray(0, 2)),
				state: "raw"
			} : {
				ok: false,
				reason: "no-reply"
			};
		} catch (error) {
			base.battery = {
				ok: false,
				reason: error instanceof Error ? error.message : String(error)
			};
		}
		const anyOk = Boolean(identity.ok || base.keymap?.ok || base.config?.ok);
		const allOk = Boolean(identity.ok && base.keymap?.ok && base.config?.ok);
		base.status = anyOk ? allOk ? "ok" : "partial" : "error";
		if (!anyOk) base.reason = identity.reason ?? "no-reply";
		return base;
	} catch (error) {
		return {
			...base,
			status: "error",
			reason: error instanceof Error ? error.message : String(error)
		};
	} finally {
		try {
			protocol?.close();
		} catch {}
		try {
			connection?.close();
		} catch {}
	}
}
/** Wired K98Pro GET: report 0x09, 520B feature, data from offset 8. */
async function readK98WiredRead(connection, command, index, length) {
	const frame = new Uint8Array(Math.max(connection.info.featureReportLength, 520));
	frame[0] = 9;
	frame[1] = (command | 128) & 255;
	frame[2] = index & 255;
	frame[3] = 0;
	frame[4] = 1;
	frame[5] = 0;
	frame[6] = length & 255;
	frame[7] = length >> 8 & 255;
	await connection.setFeature(frame);
	await new Promise((resolve) => setTimeout(resolve, 40));
	const reply = await connection.getFeature(9, frame.length);
	if (reply.length < 8 + length || reply[0] !== 9 || (reply[1] & 127) !== (command & 127)) throw new Error(`读取有线数据失败（cmd 0x${command.toString(16).toUpperCase()}）`);
	return Uint8Array.from(reply.subarray(8, 8 + length));
}
async function collectWirelessPages(connection, command, expectedPages, timeoutMs) {
	const pages = [];
	const seen = /* @__PURE__ */ new Set();
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const buffer = /* @__PURE__ */ new Uint8Array(64);
		let read = 0;
		try {
			read = await connection.read(buffer, 300);
		} catch {
			continue;
		}
		if (read < 20) continue;
		for (let offset = 0; offset + 20 <= read; offset += 20) {
			const frame = buffer.subarray(offset, offset + 20);
			if (frame[0] !== 19) continue;
			if ((frame[1] & 127) !== (command & 127)) continue;
			if ((frame[2] & 128) !== 0) continue;
			const index = frame[3];
			const payloadLen = Math.min(14, frame[4] & 15);
			const page = /* @__PURE__ */ new Uint8Array(14);
			page.set(frame.subarray(5, 5 + payloadLen), 0);
			if (!seen.has(index)) {
				seen.add(index);
				pages[index] = page;
			}
		}
		if (pages.filter(Boolean).length >= expectedPages) break;
	}
	return pages;
}
async function readWirelessFirstFrame(connection, command, timeoutMs, sendRequest = false, trace) {
	if (sendRequest) {
		const request = buildWirelessFrame(command, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0));
		trace?.(`wireless ${command.toString(16)} request: ${hexOf(request)}`);
		await connection.write(request);
	}
	const deadline = Date.now() + Math.max(300, timeoutMs);
	while (Date.now() < deadline) {
		const buffer = /* @__PURE__ */ new Uint8Array(64);
		let read = 0;
		try {
			read = await connection.read(buffer, 300);
		} catch {
			continue;
		}
		if (read < 20) {
			if (read > 0) trace?.(`wireless ${command.toString(16)} short read: ${hexOf(buffer.subarray(0, read))}`);
			else trace?.(`wireless ${command.toString(16)} read empty`);
			continue;
		}
		trace?.(`wireless ${command.toString(16)} read(${read}): ${hexOf(buffer.subarray(0, read))}`);
		for (let offset = 0; offset + 20 <= read; offset += 20) {
			const frame = buffer.subarray(offset, offset + 20);
			if (frame[0] !== 19) continue;
			if ((frame[1] & 127) !== (command & 127)) continue;
			return Uint8Array.from(frame);
		}
	}
	return null;
}
async function queryDevices(options) {
	const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
	const skippedReason = hidDisabledReason();
	if (skippedReason) return {
		ok: true,
		generatedAt,
		results: [],
		skipped: true,
		skippedReason
	};
	const interfaces = [];
	for (const vendorId of options.vendorIds) try {
		for (const iface of enumerateHidInterfaces(vendorId)) if (!interfaces.some((item) => item.path === iface.path)) interfaces.push(iface);
	} catch {}
	const leases = await readCoordinationLeases(options.coordinationDir);
	const results = [];
	for (const iface of interfaces) {
		const hidKey = require_device_identity.normalizeHidKey(iface.vendorId, iface.productId) ?? "";
		const isK98 = isK98ProInterface(iface);
		if (!(!isK98 && G5_HID_KEYS.has(hidKey) && (hidKey === "258A:010C" && iface.featureReportLength >= G5_WIRED_FRAME_LENGTH && iface.usagePage === 65280 && iface.usage === 1 || hidKey === "3554:FA09" && iface.outputReportLength >= 20 && iface.usagePage === 65282 && iface.usage === 2)) && !isK98) continue;
		const channel = isK98 ? iface.featureReportLength >= 512 ? "wired" : "wireless" : iface.featureReportLength >= G5_WIRED_FRAME_LENGTH ? "wired" : "wireless";
		const heldLease = leases.get(interfaceHash(iface.path))?.[0];
		if (heldLease) {
			emitLog("info", `query skip (lease-held) ${hidKey} ${iface.path.slice(-64)}`);
			results.push({
				hidKey,
				vendorId: iface.vendorId,
				productId: iface.productId,
				channel,
				family: isK98 ? "k98pro" : "g5",
				path: iface.path,
				modelId: null,
				modelName: null,
				status: "skipped",
				reason: "lease-held",
				owner: heldLease
			});
			continue;
		}
		emitLog("info", `query start ${hidKey} channel=${channel} family=${isK98 ? "k98pro" : "g5"}`);
		const startedAt = Date.now();
		const result = isK98 ? await queryK98Pro(iface, channel) : (await queryG5(iface, channel, options.g5Models, G5_HID_KEYS.has(hidKey) ? options.claims.filter((claim) => claim.scheme === "sinowealth-g5-psd.v1") : [])).result;
		emitLog("info", `query done ${hidKey} status=${result.status}${result.reason ? ` reason=${result.reason}` : ""} ${Date.now() - startedAt}ms`);
		results.push(result);
	}
	return {
		ok: true,
		generatedAt,
		results
	};
}
async function main() {
	let inputHooks = null;
	let listening = false;
	const ensureHooks = async () => {
		if (inputHooks) return true;
		try {
			inputHooks = new InputHooks();
			inputHooks.onCaptured((name, down) => {
				out({
					event: "diag.key",
					payload: {
						name,
						down,
						at: Date.now()
					}
				});
			});
			return true;
		} catch (error) {
			console.warn(`[diag-worker] cannot load input hooks: ${error instanceof Error ? error.message : String(error)}`);
			inputHooks = null;
			return false;
		}
	};
	const handle = async (request) => {
		const id = typeof request.id === "number" ? request.id : void 0;
		const reply = (payload) => ({
			id,
			...payload
		});
		switch (request.cmd) {
			case "inspect": {
				const vendorIds = Array.isArray(request.vendorIds) ? request.vendorIds.filter((item) => typeof item === "number" && Number.isInteger(item) && item > 0 && item <= 65535) : [];
				const coordinationDir = typeof request.coordinationDir === "string" && request.coordinationDir.trim() ? request.coordinationDir.trim() : null;
				const claims = [];
				if (Array.isArray(request.claims)) for (const item of request.claims) {
					if (!item || typeof item !== "object") continue;
					const entry = item;
					if (typeof entry.moduleId === "string" && typeof entry.token === "string" && typeof entry.scheme === "string") claims.push({
						moduleId: entry.moduleId,
						scheme: entry.scheme,
						token: entry.token
					});
				}
				return reply(await inspect({
					vendorIds: [...new Set(vendorIds)],
					coordinationDir,
					claims
				}));
			}
			case "query": {
				const vendorIds = Array.isArray(request.vendorIds) ? request.vendorIds.filter((item) => typeof item === "number" && Number.isInteger(item) && item > 0 && item <= 65535) : [];
				const coordinationDir = typeof request.coordinationDir === "string" && request.coordinationDir.trim() ? request.coordinationDir.trim() : null;
				const claims = [];
				if (Array.isArray(request.claims)) for (const item of request.claims) {
					if (!item || typeof item !== "object") continue;
					const entry = item;
					if (typeof entry.moduleId === "string" && typeof entry.token === "string" && typeof entry.scheme === "string") claims.push({
						moduleId: entry.moduleId,
						scheme: entry.scheme,
						token: entry.token
					});
				}
				const g5Models = parseG5Models(Array.isArray(request.g5Models) ? request.g5Models : []);
				return reply({
					ok: true,
					query: await queryDevices({
						vendorIds: [...new Set(vendorIds)],
						coordinationDir,
						claims,
						g5Models
					})
				});
			}
			case "listen_start":
				if (process.platform !== "win32") return reply({
					ok: false,
					message: "仅 Windows 支持按键听测"
				});
				if (!await ensureHooks()) return reply({
					ok: false,
					message: "无法加载输入钩子模块"
				});
				if (!inputHooks?.startInputHook(0)) return reply({
					ok: false,
					message: "无法安装全局键盘/鼠标钩子"
				});
				listening = true;
				return reply({
					ok: true,
					message: "按键听测已开始"
				});
			case "listen_stop":
				inputHooks?.stopInputHook();
				listening = false;
				return reply({
					ok: true,
					message: "按键听测已停止"
				});
			case "ping": return reply({
				ok: true,
				message: "pong"
			});
			default: return reply({
				ok: false,
				message: `unknown command: ${String(request.cmd)}`
			});
		}
	};
	const shutdown = () => {
		try {
			inputHooks?.stopInputHook();
			inputHooks?.dispose();
		} catch {}
		listening = false;
		process.exit(0);
	};
	const onMessage = (line) => {
		let parsed;
		try {
			parsed = JSON.parse(line);
		} catch {
			return;
		}
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
		const request = parsed;
		if (request.cmd === "shutdown") {
			shutdown();
			return;
		}
		handle(request).then((reply) => {
			if (reply) out(reply);
		}).catch((error) => {
			out({
				id: typeof request.id === "number" ? request.id : void 0,
				ok: false,
				message: error instanceof Error ? error.message : String(error)
			});
		});
	};
	let buffer = "";
	const onChunk = (chunk) => {
		buffer += chunk;
		let index = buffer.indexOf("\n");
		while (index >= 0) {
			const line = buffer.slice(0, index).trim();
			buffer = buffer.slice(index + 1);
			if (line) onMessage(line);
			index = buffer.indexOf("\n");
		}
	};
	const parentPort = process.parentPort;
	if (parentPort && typeof parentPort.on === "function") parentPort.on("message", (event) => {
		const data = event?.data;
		if (typeof data === "string") onChunk(data + "\n");
		else if (data && typeof data === "object") {
			const record = data;
			if (record.type === "line" && typeof record.line === "string") onChunk(record.line + "\n");
			else if (record.type === "shutdown") shutdown();
			else if (typeof record.cmd === "string") onMessage(JSON.stringify(record));
		}
	});
	else {
		process.stdin.setEncoding("utf8");
		process.stdin.on("data", (chunk) => onChunk(chunk));
		process.stdin.on("end", shutdown);
	}
	process.on("SIGTERM", shutdown);
	process.on("SIGINT", shutdown);
	process.on("disconnect", shutdown);
	out({
		event: "diag.ready",
		payload: {
			listening,
			platform: process.platform
		}
	});
}
main();
