Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
require("node:crypto");
let node_module = require("node:module");
let node_path = require("node:path");
const require_macros = require("./chunks/macros-BXH0p0mH.cjs");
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
var koffi = loadKoffi();
var GUID = koffi.struct("TWOINHUB_GUID", {
	Data1: "uint32",
	Data2: "uint16",
	Data3: "uint16",
	Data4: koffi.array("uint8", 8)
});
koffi.struct("TWOINHUB_SP_DEVICE_INTERFACE_DATA", {
	cbSize: "uint32",
	InterfaceClassGuid: GUID,
	Flags: "uint32",
	Reserved: "uintptr"
});
koffi.struct("TWOINHUB_HIDD_ATTRIBUTES", {
	Size: "uint32",
	VendorID: "uint16",
	ProductID: "uint16",
	VersionNumber: "uint16"
});
koffi.struct("TWOINHUB_HIDP_CAPS", {
	Usage: "uint16",
	UsagePage: "uint16",
	InputReportByteLength: "uint16",
	OutputReportByteLength: "uint16",
	FeatureReportByteLength: "uint16",
	Reserved: koffi.array("uint16", 17),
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
koffi.struct("TWOINHUB_OVERLAPPED", {
	Internal: "uintptr",
	InternalHigh: "uintptr",
	Offset: "uint32",
	OffsetHigh: "uint32",
	hEvent: "uintptr"
});
var setupapi = koffi.load("setupapi.dll");
var hid = koffi.load("hid.dll");
var kernel = koffi.load("kernel32.dll");
var SetupDiGetClassDevsW = setupapi.func("void * __stdcall SetupDiGetClassDevsW(TWOINHUB_GUID *ClassGuid, str16 Enumerator, void *hwndParent, uint32 Flags)");
var SetupDiEnumDeviceInterfaces = setupapi.func("bool __stdcall SetupDiEnumDeviceInterfaces(void *DeviceInfoSet, void *DeviceInfoData, TWOINHUB_GUID *InterfaceClassGuid, uint32 MemberIndex, _Inout_ TWOINHUB_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData)");
var SetupDiGetDeviceInterfaceDetailW = setupapi.func("bool __stdcall SetupDiGetDeviceInterfaceDetailW(void *DeviceInfoSet, TWOINHUB_SP_DEVICE_INTERFACE_DATA *DeviceInterfaceData, void *DeviceInterfaceDetailData, uint32 DeviceInterfaceDetailDataSize, _Out_ uint32 *RequiredSize, void *DeviceInfoData)");
var SetupDiDestroyDeviceInfoList = setupapi.func("bool __stdcall SetupDiDestroyDeviceInfoList(void *DeviceInfoSet)");
var CreateFileW = kernel.func("void * __stdcall CreateFileW(str16 lpFileName, uint32 dwDesiredAccess, uint32 dwShareMode, void *lpSecurityAttributes, uint32 dwCreationDisposition, uint32 dwFlagsAndAttributes, void *hTemplateFile)");
var CloseHandle = kernel.func("bool __stdcall CloseHandle(void *hObject)");
kernel.func("uint32 __stdcall GetLastError()");
kernel.func("void * __stdcall CreateEventW(void *lpEventAttributes, bool bManualReset, bool bInitialState, str16 lpName)");
kernel.func("uint32 __stdcall WaitForSingleObject(void *hHandle, uint32 dwMilliseconds)");
kernel.func("bool __stdcall WriteFile(void *hFile, uint8 *lpBuffer, uint32 nNumberOfBytesToWrite, _Out_ uint32 *lpNumberOfBytesWritten, void *lpOverlapped)");
kernel.func("bool __stdcall ReadFile(void *hFile, _Inout_ uint8 *lpBuffer, uint32 nNumberOfBytesToRead, _Out_ uint32 *lpNumberOfBytesRead, void *lpOverlapped)");
kernel.func("bool __stdcall GetOverlappedResult(void *hFile, void *lpOverlapped, _Out_ uint32 *lpNumberOfBytesTransferred, bool bWait)");
kernel.func("bool __stdcall CancelIoEx(void *hFile, void *lpOverlapped)");
var HidD_GetAttributes = hid.func("bool __stdcall HidD_GetAttributes(void *HidDeviceObject, _Out_ TWOINHUB_HIDD_ATTRIBUTES *Attributes)");
var HidD_GetPreparsedData = hid.func("bool __stdcall HidD_GetPreparsedData(void *HidDeviceObject, _Out_ void **PreparsedData)");
var HidP_GetCaps = hid.func("int32 __stdcall HidP_GetCaps(void *PreparsedData, _Out_ TWOINHUB_HIDP_CAPS *Capabilities)");
var HidD_FreePreparsedData = hid.func("bool __stdcall HidD_FreePreparsedData(void *PreparsedData)");
var HidD_GetProductString = hid.func("bool __stdcall HidD_GetProductString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)");
var HidD_GetManufacturerString = hid.func("bool __stdcall HidD_GetManufacturerString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)");
var HidD_GetSerialNumberString = hid.func("bool __stdcall HidD_GetSerialNumberString(void *HidDeviceObject, _Out_ uint8 *Buffer, uint32 BufferLength)");
hid.func("bool __stdcall HidD_GetFeature(void *HidDeviceObject, _Inout_ uint8 *Buffer, uint32 BufferLength)");
hid.func("bool __stdcall HidD_SetFeature(void *HidDeviceObject, uint8 *Buffer, uint32 BufferLength)");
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
var OPEN_EXISTING$1 = 3;
var INVALID_HANDLE = 18446744073709551615n;
function isInvalidHandle(handle) {
	if (!handle) return true;
	try {
		return koffi.address(handle) === INVALID_HANDLE;
	} catch {
		return true;
	}
}
function readWideString(reader, handle) {
	const buffer = Buffer.alloc(512);
	if (!reader(handle, buffer, buffer.length)) return null;
	const text = buffer.toString("utf16le");
	const end = text.indexOf("\0");
	return (end >= 0 ? text.slice(0, end) : text).trim() || null;
}
function readInterface(path) {
	const handle = CreateFileW(path, 0, 3, null, OPEN_EXISTING$1, 0, null);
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
var X1_CMD = {
	firmware: {
		group: 1,
		sub: 7
	},
	pidVid: {
		group: 1,
		sub: 4
	},
	polling: {
		group: 1,
		sub: 9
	},
	activeProfile: {
		group: 2,
		sub: 6
	},
	profileList: {
		group: 2,
		sub: 2
	},
	/** Onboard profile count (Get 02:81 → data[0] = count). */
	profileCount: {
		group: 2,
		sub: 1
	},
	/** Onboard profile block Get 02:87 / Set 02:07: `[id][00][00][lenLo lenHi][UTF-16LE name …]` (len = bytes). */
	profileBlock: {
		group: 2,
		sub: 7
	},
	/** device firmware sends Set 02:03 [id] before a 02:07 block write (device may answer 0x03; ignored). */
	profileSelect: {
		group: 2,
		sub: 3
	},
	/** Delete an onboard profile slot: Set 02:04 [id] (device switches away from it first if active). */
	deleteProfile: {
		group: 2,
		sub: 4
	},
	/** Device reset current profile: Set 02:05 [id] — restores that slot's factory defaults (keeps its name / slot list). */
	resetProfile: {
		group: 2,
		sub: 5
	},
	ledState: {
		group: 3,
		sub: 1
	},
	ledRgb: {
		group: 3,
		sub: 2
	},
	ledBrightness: {
		group: 3,
		sub: 3
	},
	button: {
		group: 4,
		sub: 1
	},
	dpiStage: {
		group: 5,
		sub: 1
	},
	activeDpi: {
		group: 5,
		sub: 2
	},
	dpiAll: {
		group: 5,
		sub: 4
	},
	/** DPI stage indicator color: Set 05:05 (b4=5), Get 05:85 (b4=6) — data [flag, stageId, R, G, B]. */
	dpiStageColor: {
		group: 5,
		sub: 5
	},
	/** Macro table commands (group 0x06): count, ID list, per-slot byte size, name, data, space info. */
	macroNum: {
		group: 6,
		sub: 1
	},
	macroIdList: {
		group: 6,
		sub: 2
	},
	/** Get 06:83 = read a slot's allocation size; Set 06:03 = create a slot with given size. */
	macroDataSize: {
		group: 6,
		sub: 3
	},
	/** Delete a macro slot: Set 06:04 [idLo, idHi] (b4=2). */
	macroDelete: {
		group: 6,
		sub: 4
	},
	macroName: {
		group: 6,
		sub: 5
	},
	macroData: {
		group: 6,
		sub: 6
	},
	macroSpace: {
		group: 6,
		sub: 7
	},
	sensorInfo: {
		group: 7,
		sub: 1
	},
	sensorLift: {
		group: 7,
		sub: 2
	},
	ripple: {
		group: 7,
		sub: 3
	},
	angleSnap: {
		group: 7,
		sub: 4
	},
	motionSync: {
		group: 7,
		sub: 5
	},
	battery: {
		group: 8,
		sub: 1
	},
	/** Low-battery LED warning threshold: Get 08:82 (data[0] = 0..100), Set 08:02 (data[0] = threshold). */
	lowBattery: {
		group: 8,
		sub: 2
	},
	charger: {
		group: 8,
		sub: 3
	},
	autoSleep: {
		group: 8,
		sub: 4
	},
	timeToSleep: {
		group: 8,
		sub: 5
	}
};
var X1ProtocolError = class extends Error {
	constructor(message) {
		super(message);
		this.name = "X1ProtocolError";
	}
};
/** Response did not belong to the in-flight command (stale feature report) — retryable. */
var X1EchoMismatchError = class extends X1ProtocolError {
	constructor(message = "X1 回包与请求命令不匹配") {
		super(message);
		this.name = "X1EchoMismatchError";
	}
};
var X1ChecksumError = class extends X1ProtocolError {
	constructor(message = "X1 回包校验和不正确") {
		super(message);
		this.name = "X1ChecksumError";
	}
};
/** Firmware explicitly rejected the command with a NACK status byte — do not blindly retry. */
var X1StatusError = class extends X1ProtocolError {
	status;
	group;
	sub;
	constructor(status, group, sub) {
		super(describeNack(status, group, sub));
		this.name = "X1StatusError";
		this.status = status;
		this.group = group;
		this.sub = sub;
	}
};
function describeNack(status, group, sub) {
	if (status === 5) return `鼠标拒绝了控制请求（状态 0x05，命令 ${group.toString(16).padStart(2, "0")}:${sub.toString(16).padStart(2, "0")}）。若使用 2.4G，链路可能正在待机或鼠标处于休眠/非当前无线模式，请移动鼠标唤醒或切换连接模式后重试。`;
	if (status === 3) return `设备参数校验未通过（状态 0x03，命令 ${group.toString(16).padStart(2, "0")}:${sub.toString(16).padStart(2, "0")}）。`;
	return `设备返回错误状态 0x${status.toString(16).padStart(2, "0")}（命令 ${group.toString(16).padStart(2, "0")}:${sub.toString(16).padStart(2, "0")}）。`;
}
function x1Checksum(buf) {
	let sum = 0;
	for (let i = 0; i < 63; i++) sum = sum + buf[i] & 65535;
	return sum;
}
function applyX1Checksum(buf) {
	const sum = x1Checksum(buf);
	buf[63] = sum & 255;
	buf[64] = sum >> 8 & 255;
	return buf;
}
function hasValidX1Checksum(buf) {
	if (buf.length < 65) return false;
	return (buf[63] | buf[64] << 8) === x1Checksum(buf);
}
function getSub(setSub) {
	return setSub | 128;
}
function buildX1Request(options) {
	const buf = /* @__PURE__ */ new Uint8Array(65);
	buf[0] = 0;
	buf[1] = 0;
	buf[2] = options.group & 255;
	buf[3] = options.sub & 255;
	buf[4] = options.dataLength & 255;
	buf[5] = options.modeByte & 255;
	buf[6] = 0;
	const src = options.data ?? [];
	const max = Math.min(src.length, 56);
	for (let i = 0; i < max; i++) buf[7 + i] = src[i] & 255;
	return applyX1Checksum(buf);
}
function parseX1Response(raw, expectedGroup, expectedSub) {
	if (raw.length < 65) throw new X1ProtocolError(`X1 回包长度不足：${raw.length}`);
	if (raw[2] !== expectedGroup || raw[3] !== expectedSub) throw new X1EchoMismatchError(`X1 回包回显不符：期望 ${expectedGroup.toString(16)}:${expectedSub.toString(16)}，收到 ${raw[2].toString(16)}:${raw[3].toString(16)}`);
	if (!hasValidX1Checksum(raw)) throw new X1ChecksumError();
	if (raw[1] !== 1) throw new X1StatusError(raw[1], expectedGroup, expectedSub);
	const dataLength = Math.max(0, Math.min(56, raw[4]));
	const readCount = Math.max(dataLength, Math.min(8, 56));
	return {
		group: raw[2],
		sub: raw[3],
		dataLength,
		data: Uint8Array.from(raw.subarray(7, 7 + Math.min(56, readCount)))
	};
}
function u16le(buf, index) {
	return (buf[index] | buf[index + 1] << 8) & 65535;
}
function parseBatteryPercent(data) {
	return Math.max(0, Math.min(100, data[0] ?? 0));
}
function parseFirmwareVersion(data) {
	const code = u16le(data, 0);
	if (!code) return "未知";
	return `V${code.toString(16).toUpperCase()}`;
}
function parsePidVid(data) {
	return {
		vendorId: u16le(data, 0),
		productId: u16le(data, 2)
	};
}
function parsePolling(data) {
	return {
		selector: data[0] ?? 0,
		code: data[1] ?? 0
	};
}
/** Set 01:09: `[selector][rateCode]` — selector 0 targets the current active profile. */
function buildPollingSet(rateCode, selector = 0) {
	return new Uint8Array([selector & 255, rateCode & 255]);
}
/**
* 05:84 response layout (verified on device): `[selector][activeStageId][count][stageId,xLo,xHi,yLo,yHi]…`.
* DPI stages/active stage are stored per onboard profile — request with data[0]=0 reads the active
* profile, data[0]=<id> reads that profile. X/Y linkage is implicit: linked stages have x === y.
*/
function parseDpiAll(data) {
	const selector = data[0] ?? 0;
	const activeStageId = data[1] ?? 1;
	const count = Math.max(0, Math.min(12, data[2] ?? 0));
	const stages = [];
	for (let i = 0; i < count; i++) {
		const off = 3 + i * 5;
		if (off + 5 > data.length) break;
		stages.push({
			stageId: data[off] || i + 1,
			x: u16le(data, off + 1),
			y: u16le(data, off + 3)
		});
	}
	return {
		selector,
		activeStageId,
		count: stages.length,
		stages
	};
}
/**
* Set 05:04 DPI-all block: byte0 is the profile selector (0 = current active profile — callers
* switch the active profile first). X/Y linkage is expressed by the x/y values themselves.
*/
function buildDpiAllSet(stages, activeStageId, xyLinked, selector = 0) {
	const data = /* @__PURE__ */ new Uint8Array(56);
	data[0] = selector & 255;
	data[1] = activeStageId & 255;
	data[2] = stages.length & 255;
	stages.slice(0, 12).forEach((stage, i) => {
		const off = 3 + i * 5;
		data[off] = stage.id & 255;
		data[off + 1] = stage.x & 255;
		data[off + 2] = stage.x >> 8 & 255;
		const y = xyLinked ? stage.x : stage.y;
		data[off + 3] = y & 255;
		data[off + 4] = y >> 8 & 255;
	});
	return {
		dataLength: 56,
		data
	};
}
function parseActiveStageId(data) {
	return data[1] ?? 1;
}
function buildActiveStageSet(stageId, selector = 0) {
	return new Uint8Array([selector & 255, stageId & 255]);
}
function parseSensorValue(data) {
	return data[1] ?? 0;
}
function buildSensorValueSet(value) {
	return new Uint8Array([0, value & 255]);
}
/** LOD Set takes level at payload index 2 (`b[9]`), whereas Get reports level at `b[8]` (verified on X1). */
function buildLodSet(level) {
	return new Uint8Array([
		0,
		0,
		level ? 1 : 0
	]);
}
function parseSleepSeconds(data) {
	return u16le(data, 1);
}
function buildSleepSecondsSet(seconds) {
	const s = Math.max(10, Math.min(65535, Math.round(seconds)));
	return new Uint8Array([
		0,
		s & 255,
		s >> 8 & 255
	]);
}
/** Low-battery warning threshold percentage (0..100); 0 disables the red LED blink alert. */
function parseLowBatteryThreshold(data) {
	return Math.max(0, Math.min(100, Math.round(data[0] ?? 10)));
}
function buildLowBatteryThresholdSet(percent) {
	return new Uint8Array([Math.max(0, Math.min(100, Math.round(percent)))]);
}
function parseLedOn(data) {
	return (data[2] ?? 0) !== 0;
}
function buildLedStateSet(on) {
	return new Uint8Array([
		0,
		1,
		on ? 1 : 0
	]);
}
function parseLedRgb(data) {
	return {
		r: data[2] ?? 0,
		g: data[3] ?? 0,
		b: data[4] ?? 0
	};
}
function buildLedRgbSet(r, g, b) {
	const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
	return new Uint8Array([
		0,
		1,
		c(r),
		c(g),
		c(b)
	]);
}
function parseLedBrightnessByte(data) {
	return data[2] ?? 255;
}
function buildLedBrightnessSet(byte) {
	return new Uint8Array([
		0,
		1,
		Math.max(0, Math.min(255, Math.round(byte)))
	]);
}
function parseButtonBinding(data) {
	return {
		profileId: data[0] ?? 0,
		buttonId: data[1] ?? 0,
		type: data[2] ?? 0,
		code: data[3] ?? 0,
		param1: data[4] ?? 0,
		param2: data[5] ?? 0
	};
}
function buildButtonGetData(profileId, buttonId) {
	return new Uint8Array([
		profileId & 255,
		buttonId & 255,
		0
	]);
}
function buildButtonSetData(binding) {
	return new Uint8Array([
		binding.profileId & 255,
		binding.buttonId & 255,
		binding.type & 255,
		binding.code & 255,
		binding.param1 & 255,
		binding.param2 & 255
	]);
}
function parseActiveProfileId(data) {
	return data[0] || 1;
}
function buildActiveProfileSet(profileId) {
	return new Uint8Array([profileId & 255]);
}
function parseProfileIds(data) {
	const count = Math.max(0, Math.min(16, data[0] ?? 0));
	if (count === 0) return [1];
	const wide = [];
	for (let i = 0; i < count; i++) {
		const id = (data[1 + i * 2] ?? 0) | (data[2 + i * 2] ?? 0) << 8;
		if (id <= 0 || id > 16) {
			wide.length = 0;
			break;
		}
		wide.push(id);
	}
	if (wide.length === count && new Set(wide).size === count) return wide;
	const ids = [];
	for (let i = 0; i < count; i++) {
		const v = data[1 + i] ?? 0;
		if (v) ids.push(v);
	}
	return ids.length ? ids : [1];
}
/** Onboard profile count (Get 02:81). */
function parseProfileCount(data) {
	return Math.max(0, Math.min(16, data[0] ?? 0));
}
/** Read request payload for the name block of `profileId` (len field = max name bytes). */
function buildProfileNameGet(profileId) {
	return new Uint8Array([
		profileId & 255,
		0,
		0,
		48,
		0
	]);
}
/** Set 02:07 name block: `[id][00][00][lenLo lenHi][UTF-16LE name, zero-padded to 56B]`. */
function buildProfileNameSet(profileId, name) {
	const out = /* @__PURE__ */ new Uint8Array(56);
	out[0] = profileId & 255;
	const chars = Array.from(name).slice(0, 24);
	const bytes = Math.min(chars.length * 2, 51);
	out[3] = bytes & 255;
	out[4] = bytes >> 8 & 255;
	for (let i = 0; i < bytes / 2; i++) {
		const code = chars[i].charCodeAt(0);
		out[5 + i * 2] = code & 255;
		out[6 + i * 2] = code >> 8 & 255;
	}
	return out;
}
/** Parse a 02:07/02:87 name block: `[id][00][00][lenLo lenHi][UTF-16LE name]` (len = bytes). */
function parseProfileNameBlock(data) {
	const id = data[0] ?? 0;
	const len = ((data[3] ?? 0) | (data[4] ?? 0) << 8) & 65535;
	const maxBytes = Math.min(len, Math.max(0, data.length - 5 & -2));
	let name = "";
	for (let i = 0; i + 1 < maxBytes; i += 2) {
		const code = (data[5 + i] ?? 0) | (data[6 + i] ?? 0) << 8;
		if (!code) break;
		name += String.fromCharCode(code);
	}
	return {
		id,
		name: name.trim()
	};
}
function parseSensorCode(data) {
	return data[1] || data[0] || 0;
}
function u32le(buf, index) {
	return (buf[index] & 255 | (buf[index + 1] & 255) << 8 | (buf[index + 2] & 255) << 16 | (buf[index + 3] & 255) << 24) >>> 0;
}
function buildDpiStageColorGet(stageId) {
	return new Uint8Array([
		0,
		stageId & 255,
		0,
		0,
		0,
		0
	]);
}
function buildDpiStageColorSet(stageId, r, g, b, selector = 0) {
	const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
	return new Uint8Array([
		selector & 255,
		stageId & 255,
		c(r),
		c(g),
		c(b)
	]);
}
/** RX data layout: `[flag, stageId, R, G, B]` (stage color is stored per stage, flag byte ignored by firmware). */
function parseDpiStageColor(data) {
	return {
		stageId: data[1] ?? 0,
		r: data[2] ?? 0,
		g: data[3] ?? 0,
		b: data[4] ?? 0
	};
}
/** Per-macro allocation ceiling accepted by firmware (tested: 16384 ok, 32768 rejected). */
var MACRO_SIZE_MAX = 16384;
/** 06:82 ID list request (b4=56): data `[count,0,0,0,...0]`; RX `data[0]`=count, u16LE IDs from `data[4]`. */
function buildMacroIdListGet(maxCount = 24) {
	const out = /* @__PURE__ */ new Uint8Array(56);
	out[0] = Math.min(64, Math.max(1, Math.round(maxCount)));
	return out;
}
function parseMacroIdList(data) {
	const count = Math.max(0, Math.min(24, data[0] ?? 0));
	const ids = [];
	for (let i = 0; i < count; i++) {
		const id = u16le(data, 4 + i * 2);
		if (id > 0 && id < 65535) ids.push(id);
	}
	return ids;
}
/** 06:83 slot size request (b4=6): req `[idLo,idHi,0,0,0,0]`; RX `u16le(data,2)` = byte size. */
function buildMacroDataSizeGet(macroId) {
	return new Uint8Array([
		macroId & 255,
		macroId >> 8 & 255,
		0,
		0,
		0,
		0
	]);
}
/** Set 06:03 create macro slot (b4=6): `[idLo,idHi,sizeLo,sizeHi,0,0]` — NO leading zero byte. */
function buildMacroCreateData(macroId, size) {
	const s = Math.max(1, Math.min(MACRO_SIZE_MAX, Math.round(size)));
	return new Uint8Array([
		macroId & 255,
		macroId >> 8 & 255,
		s & 255,
		s >> 8 & 255,
		0,
		0
	]);
}
/** Set 06:04 delete macro slot (b4=2): `[idLo,idHi]`. */
function buildMacroDeleteData(macroId) {
	return new Uint8Array([macroId & 255, macroId >> 8 & 255]);
}
/** 06:87 space info request (b4=10): req 10 zero bytes; RX flag `data[0]`, total u32 `data[2..5]`, used u32 `data[6..9]`. */
function buildMacroSpaceGet() {
	return /* @__PURE__ */ new Uint8Array(10);
}
function parseMacroSpaceInfo(data) {
	return {
		flag: data[0] ?? 0,
		totalBytes: u32le(data, 2),
		usedBytes: u32le(data, 6)
	};
}
/** 06:86 GetMacroData chunk: data `[idLo,idHi, offLo,offHi, 0,0, ...50 zeros]`; RX payload in `data[6..55]`. */
function buildMacroDataGet(macroId, offset) {
	const out = /* @__PURE__ */ new Uint8Array(56);
	out[0] = macroId & 255;
	out[1] = macroId >> 8 & 255;
	out[2] = offset & 255;
	out[3] = offset >> 8 & 255;
	return out;
}
/** 06:06 SetMacroData chunk: data `[idLo,idHi, offLo,offHi, 0,0, ...50 packed bytes]` (b4=56). */
function buildMacroDataSetChunk(macroId, offset, chunk) {
	const out = /* @__PURE__ */ new Uint8Array(56);
	out[0] = macroId & 255;
	out[1] = macroId >> 8 & 255;
	out[2] = offset & 255;
	out[3] = offset >> 8 & 255;
	for (let i = 0; i < 50; i++) out[6 + i] = chunk && i < chunk.length ? chunk[i] & 255 : 0;
	return out;
}
/** Extract the 50-byte chunk payload from a `GetMacroData` response `data` (`data[6..55]`). */
function parseMacroDataChunk(data) {
	const out = [];
	for (let i = 0; i < 50; i++) out.push(data[6 + i] & 255);
	return out;
}
/** 06:85 GetMacroName request (b4=56): `[idLo,idHi, offLo,offHi, totalOrReqLo,Hi, ...0]`; RX byteLen at `data[4..5]`, UTF-16LE at `data[6..]`. */
function buildMacroNameGet(macroId, offset, reqLen = 50) {
	const out = /* @__PURE__ */ new Uint8Array(56);
	out[0] = macroId & 255;
	out[1] = macroId >> 8 & 255;
	out[2] = offset & 255;
	out[3] = offset >> 8 & 255;
	out[4] = reqLen & 255;
	out[5] = reqLen >> 8 & 255;
	return out;
}
/** 06:05 SetMacroName chunk (b4=56): `data[4..5]` = total UTF-16LE byte length, `data[2..3]` = byte offset. */
function buildMacroNameSetChunk(macroId, offset, totalByteLength, nameBytes) {
	const out = /* @__PURE__ */ new Uint8Array(56);
	out[0] = macroId & 255;
	out[1] = macroId >> 8 & 255;
	out[2] = offset & 255;
	out[3] = offset >> 8 & 255;
	out[4] = totalByteLength & 255;
	out[5] = totalByteLength >> 8 & 255;
	for (let i = 0; i < 50 && offset + i < nameBytes.length; i++) out[6 + i] = nameBytes[offset + i] & 255;
	return out;
}
function parseMacroNameChunk(data) {
	const byteLength = Math.max(0, Math.min(4096, u16le(data, 4)));
	const bytes = [];
	for (let i = 0; i < 50; i++) bytes.push(data[6 + i] & 255);
	return {
		offset: u16le(data, 2),
		byteLength,
		bytes
	};
}
// module-src/mouse-xiaomi-x1/main/node/x1-device.ts
function delay(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
function normalizeHex(color, fallback) {
	const rgb = require_macros.hexToRgb(color);
	return rgb ? require_macros.rgbToHex(rgb.r, rgb.g, rgb.b) : fallback;
}
var X1Device = class {
	options;
	queue = Promise.resolve();
	disposed = false;
	settleMs;
	log;
	lastLatencyMs = null;
	lastError = null;
	constructor(options) {
		this.options = options;
		this.settleMs = options.settleMs ?? (options.modeByte === 0 ? 12 : 28);
		this.log = options.log ?? (() => {});
	}
	get closed() {
		return this.disposed;
	}
	get lastLatency() {
		return this.lastLatencyMs;
	}
	close() {
		if (this.disposed) return;
		this.disposed = true;
		this.options.link.close();
	}
	serialize(job) {
		const run = this.queue.then(job, job);
		this.queue = run.then(() => void 0, () => void 0);
		return run;
	}
	/**
	* Status 0x00 / 0x02 are transient "busy / not ready yet" replies (seen right after a write and
	* while the 2.4G link resumes — docs: 短暂 st=0/st=2 后回到 st=1). Real firmware NACKs are
	* 0x03 / 0x05 and must surface immediately. Exception: `06:85` uses 0x02 for "macro slot has no
	* name", which callers treat as an empty name, so that command never retries.
	*/
	isTransientStatus(error, group, sub) {
		if (group === X1_CMD.macroName.group && sub === getSub(X1_CMD.macroName.sub)) return false;
		return error.status === 0 || error.status === 2;
	}
	/** Atomic SetFeature -> settle -> GetFeature transaction with echo/checksum validation. */
	transact(group, sub, dataLength, data = []) {
		return this.serialize(async () => {
			if (this.disposed) throw new Error("X1 控制连接已关闭");
			const packet = buildX1Request({
				group,
				sub,
				dataLength,
				data,
				modeByte: this.options.modeByte
			});
			const t0 = Date.now();
			const maxAttempts = 5;
			let lastErr = null;
			for (let attempt = 0; attempt < maxAttempts; attempt++) try {
				await this.options.link.setFeature(packet);
				await delay(this.settleMs + attempt * 6);
				for (let drain = 0; drain < 4; drain++) {
					const raw = await this.options.link.getFeature(0, 65);
					try {
						const parsed = parseX1Response(raw, group, sub);
						this.lastLatencyMs = Date.now() - t0;
						this.lastError = null;
						return parsed;
					} catch (error) {
						if (error instanceof X1StatusError) throw error;
						if (error instanceof X1EchoMismatchError || error instanceof X1ChecksumError) {
							lastErr = error;
							await delay(4);
							continue;
						}
						throw error;
					}
				}
				await delay(12);
			} catch (error) {
				if (error instanceof X1StatusError) {
					if (!this.isTransientStatus(error, group, sub)) {
						this.lastError = error.message;
						throw error;
					}
					lastErr = error;
					await delay(20 + attempt * 15);
				} else {
					lastErr = error;
					await delay(20);
				}
			}
			const message = lastErr instanceof Error ? lastErr.message : String(lastErr);
			this.lastError = message;
			this.log(`X1 transaction failed group=0x${group.toString(16)} sub=0x${sub.toString(16)}: ${message}`);
			throw new Error(`小米鼠标 X1 通信超时（命令 0x${group.toString(16).padStart(2, "0")}:0x${sub.toString(16).padStart(2, "0")}）：${message}`);
		});
	}
	get(cmd, dataLength, data = []) {
		return this.transact(cmd.group, getSub(cmd.sub), dataLength, data);
	}
	set(cmd, dataLength, data = []) {
		return this.transact(cmd.group, cmd.sub, dataLength, data);
	}
	async readStatus() {
		const safe = async (fn, fallback) => {
			try {
				return await fn();
			} catch {
				return fallback;
			}
		};
		const battery = await safe(async () => parseBatteryPercent((await this.get(X1_CMD.battery, 1)).data), null);
		const powerCode = await safe(async () => (await this.get(X1_CMD.charger, 1)).data[0] ?? null, null);
		const firmwareRaw = await safe(async () => parseFirmwareVersion((await this.get(X1_CMD.firmware, 4)).data), "未知");
		const pidvid = await safe(async () => parsePidVid((await this.get(X1_CMD.pidVid, 4)).data), {
			vendorId: null,
			productId: null
		});
		return {
			batteryPercent: battery,
			powerCode,
			charging: this.options.modeByte === 0 || powerCode !== null && powerCode !== 1 && powerCode !== 0,
			firmware: firmwareRaw,
			internalVendorId: pidvid.vendorId,
			internalProductId: pidvid.productId,
			latencyMs: this.lastLatencyMs,
			lastError: this.lastError
		};
	}
	async readActiveProfileId() {
		return parseActiveProfileId((await this.get(X1_CMD.activeProfile, 2)).data);
	}
	/** Lightweight read of the active DPI stage id (`05:81` data[1]) for background watching. */
	async readActiveDpiStageId() {
		return parseActiveStageId((await this.get(X1_CMD.dpiStage, 2)).data) || 1;
	}
	/** Active DPI stage + its current X/Y value and stage count (`05:81` + `05:84`). */
	async readActiveDpiSnapshot() {
		const stageId = parseActiveStageId((await this.get(X1_CMD.dpiStage, 2)).data) || 1;
		const dpiAll = parseDpiAll((await this.get(X1_CMD.dpiAll, 56)).data);
		const found = dpiAll.stages.find((stage) => stage.stageId === stageId) ?? dpiAll.stages[stageId - 1];
		return {
			stageId,
			x: found?.x ?? 0,
			y: found?.y ?? found?.x ?? 0,
			stageCount: dpiAll.count
		};
	}
	async setActiveProfileId(profileId) {
		const id = Math.max(1, Math.min(16, Math.round(profileId)));
		await this.set(X1_CMD.activeProfile, 1, buildActiveProfileSet(id));
	}
	async readProfileIds() {
		try {
			return parseProfileIds((await this.get(X1_CMD.profileList, 32)).data);
		} catch {
			return [
				1,
				2,
				3
			];
		}
	}
	/** Onboard profile count via 02:81 (data[0]). */
	async readProfileCount() {
		return parseProfileCount((await this.get(X1_CMD.profileCount, 1)).data);
	}
	/** Onboard profile name block read (02:87). */
	async readProfileName(profileId) {
		return parseProfileNameBlock((await this.get(X1_CMD.profileBlock, 56, buildProfileNameGet(profileId))).data).name;
	}
	/**
	* Write an onboard profile name block (02:07) — also creates the slot on the device when
	* `profileId` is a new id (device firmware flow: best-effort 02:03 [id] then 02:07 block;
	* the device may reject 02:03 with status 0x03, which is ignored like the device firmware does).
	*/
	async writeProfileName(profileId, name) {
		const id = Math.max(1, Math.min(16, Math.round(profileId)));
		try {
			await this.set(X1_CMD.profileSelect, 1, [id]);
		} catch {}
		await this.set(X1_CMD.profileBlock, 56, buildProfileNameSet(id, name));
	}
	/** Delete an onboard profile slot (02:04 [id]); switches away first when deleting the active slot. */
	async deleteProfileSlot(profileId) {
		const id = Math.max(1, Math.min(16, Math.round(profileId)));
		const ids = await this.readProfileIds();
		if (ids.length <= 1) throw new Error("至少保留一个板载配置档");
		if (!ids.includes(id)) return ids;
		if (await this.readActiveProfileId() === id) {
			const fallback = ids.find((x) => x !== id);
			if (fallback) await this.setActiveProfileId(fallback);
		}
		await this.set(X1_CMD.deleteProfile, 1, [id]);
		return this.readProfileIds();
	}
	/** Device profile reset (Set 02:05 [id]): firmware restores the slot's factory defaults (keeps its name). */
	async resetProfileSlot(profileId) {
		const id = Math.max(1, Math.min(16, Math.round(profileId)));
		await this.set(X1_CMD.resetProfile, 1, [id]);
	}
	async readButtons(profileId) {
		const out = [];
		for (const buttonId of require_macros.X1_BUTTON_IDS) try {
			const b = parseButtonBinding((await this.get(X1_CMD.button, 6, buildButtonGetData(profileId, buttonId))).data);
			out.push({
				profileId,
				buttonId,
				type: b.type,
				code: b.code,
				param1: b.param1,
				param2: b.param2,
				label: require_macros.describeBinding(b.type, b.code, b.param1, b.param2)
			});
		} catch (error) {
			this.log(`read button ${buttonId} failed: ${error instanceof Error ? error.message : String(error)}`);
			const def = require_macros.defaultActionForSlot(buttonId);
			out.push({
				profileId,
				buttonId,
				type: def.type,
				code: def.code,
				param1: def.param1,
				param2: def.param2,
				label: def.label
			});
		}
		return out;
	}
	/** Reads a complete parameter snapshot from the mouse (serialised on the transaction queue). */
	async readParams(stageColors = require_macros.DEFAULT_STAGE_COLORS) {
		const [dpiAllRes, pollingRes, liftRes, angleRes, motionRes, rippleRes, sleepModeRes, sleepTimeRes, lowBatteryRes, ledOnRes, ledRgbRes, ledBrightRes] = await Promise.all([
			this.get(X1_CMD.dpiAll, 56),
			this.get(X1_CMD.polling, 2),
			this.get(X1_CMD.sensorLift, 3),
			this.get(X1_CMD.angleSnap, 2),
			this.get(X1_CMD.motionSync, 2),
			this.get(X1_CMD.ripple, 2),
			this.get(X1_CMD.autoSleep, 2),
			this.get(X1_CMD.timeToSleep, 3),
			this.get(X1_CMD.lowBattery, 1).catch(() => null),
			this.get(X1_CMD.ledState, 3, new Uint8Array([
				0,
				1,
				0
			])),
			this.get(X1_CMD.ledRgb, 5, new Uint8Array([
				0,
				1,
				0
			])),
			this.get(X1_CMD.ledBrightness, 3, new Uint8Array([
				0,
				1,
				0
			]))
		]).then((results) => results);
		const dpiAll = parseDpiAll(dpiAllRes.data);
		const activeStageId = parseActiveStageId((await this.get(X1_CMD.dpiStage, 2)).data) || dpiAll.activeStageId || 1;
		const count = Math.max(1, Math.min(6, dpiAll.count || 5));
		const stages = Array.from({ length: count }, (_, i) => {
			const found = dpiAll.stages.find((s) => s.stageId === i + 1) ?? dpiAll.stages[i];
			return {
				id: i + 1,
				x: require_macros.clampDpi(found?.x ?? require_macros.DEFAULT_DPI_VALUES[i] ?? 800),
				y: require_macros.clampDpi(found?.y ?? found?.x ?? require_macros.DEFAULT_DPI_VALUES[i] ?? 800),
				color: normalizeHex(stageColors[i] ?? "", require_macros.DEFAULT_STAGE_COLORS[i % require_macros.DEFAULT_STAGE_COLORS.length])
			};
		});
		for (let i = 0; i < stages.length; i++) try {
			const c = await this.getDpiStageColor(stages[i].id);
			stages[i].color = require_macros.rgbToHex(c.r, c.g, c.b);
		} catch {}
		const activeStage = stages.find((s) => s.id === activeStageId) ?? stages[0];
		const xyLinked = stages.every((s) => s.x === s.y);
		const polling = parsePolling(pollingRes.data);
		const pollingRate = require_macros.DEFAULT_POLLING_CODE_TO_RATE[polling.code] ?? 1e3;
		const profileId = await this.readActiveProfileId().catch(() => 1);
		const profileIds = await this.readProfileIds();
		const buttons = await this.readButtons(profileId);
		const sensorCode = await this.get(X1_CMD.sensorInfo, 4).then((r) => parseSensorCode(r.data)).catch(() => null);
		const brightnessByte = parseLedBrightnessByte(ledBrightRes.data);
		const rgb = parseLedRgb(ledRgbRes.data);
		return {
			profileId,
			profileIds: profileIds.length ? profileIds : [
				1,
				2,
				3
			],
			activeStageId: activeStage.id,
			stageCount: count,
			maxStageCount: 6,
			xyLinked,
			stages,
			pollingRate,
			lod: parseSensorValue(liftRes.data) ? 1 : 0,
			motionSync: parseSensorValue(motionRes.data) !== 0,
			rippleControl: parseSensorValue(rippleRes.data) !== 0,
			angleSnap: parseSensorValue(angleRes.data) !== 0,
			autoSleepEnabled: parseSensorValue(sleepModeRes.data) !== 0,
			sleepTimeSeconds: parseSleepSeconds(sleepTimeRes.data),
			lowBatteryThreshold: lowBatteryRes ? parseLowBatteryThreshold(lowBatteryRes.data) : 10,
			lighting: {
				enabled: parseLedOn(ledOnRes.data),
				brightness: Math.round(brightnessByte / 255 * 100),
				color: require_macros.rgbToHex(rgb.r, rgb.g, rgb.b)
			},
			buttons,
			sensorCode
		};
	}
	async getDpiStageColor(stageId) {
		return parseDpiStageColor((await this.get(X1_CMD.dpiStageColor, 6, buildDpiStageColorGet(stageId))).data);
	}
	async writeDpiStageColor(stageId, hex, profileId = 0) {
		const rgb = require_macros.hexToRgb(hex);
		if (!rgb) throw new Error(`无效的档位颜色：${hex}`);
		await this.set(X1_CMD.dpiStageColor, 5, buildDpiStageColorSet(stageId, rgb.r, rgb.g, rgb.b, profileId));
	}
	async readMacroName(macroId) {
		const rawBytes = [];
		let totalByteLength = -1;
		for (let offset = 0; offset < 400 && (totalByteLength < 0 || offset < totalByteLength); offset += 50) {
			const chunk = parseMacroNameChunk((await this.get(X1_CMD.macroName, 56, buildMacroNameGet(macroId, offset, 50))).data);
			totalByteLength = chunk.byteLength;
			for (let i = 0; i < chunk.bytes.length && offset + i < 400; i++) rawBytes[offset + i] = chunk.bytes[i];
			if (totalByteLength === 0) return "";
			if (totalByteLength <= 50) break;
		}
		return require_macros.stringFromUtf16le(rawBytes, totalByteLength >= 0 ? totalByteLength : void 0);
	}
	/** Reads `byteSize` bytes of macro data in ≤50-byte chunks (`06:86`); defaults to the slot's allocation size. */
	async readMacroDataBlock(macroId, byteSize) {
		let size = byteSize && byteSize > 0 ? byteSize : 0;
		if (!size) try {
			size = u16le((await this.get(X1_CMD.macroDataSize, 6, buildMacroDataSizeGet(macroId))).data, 2);
		} catch {
			size = 0;
		}
		if (!size || size > 16384) size = 750;
		const chunks = Math.max(1, Math.ceil(size / 50));
		const out = new Array(size).fill(0);
		for (let k = 0; k < chunks; k++) {
			const off = k * 50;
			const chunk = parseMacroDataChunk((await this.get(X1_CMD.macroData, 56, buildMacroDataGet(macroId, off))).data);
			for (let i = 0; i < 50 && off + i < size; i++) out[off + i] = chunk[i];
		}
		return out;
	}
	/**
	* Reads the full device macro table (`06:81/82/83/85/86/87`).
	* `strict: true` (used by device → local sync, where the device is the source of truth) throws on
	* read failures instead of falling back to an empty table, so a timeout/NACK can never wipe the
	* local library. A `0x02` status from `06:85` means "slot has no name" and is kept as `''`.
	*/
	async readMacroTable(options) {
		const strict = options?.strict === true;
		const fail = (step, error) => {
			const msg = error instanceof Error ? error.message : String(error);
			throw new Error(`读取鼠标宏表失败（${step}）：${msg}`);
		};
		let count = 0;
		try {
			count = (await this.get(X1_CMD.macroNum, 2)).data[0] ?? 0;
		} catch (error) {
			if (strict) fail("数量", error);
			count = 0;
		}
		let ids = [];
		if (count > 0) {
			try {
				ids = parseMacroIdList((await this.get(X1_CMD.macroIdList, 56, buildMacroIdListGet(Math.min(count, 26)))).data);
			} catch (error) {
				if (strict) fail("槽列表", error);
				ids = [];
			}
			if (ids.length === 0 && strict) fail("槽列表", /* @__PURE__ */ new Error("固件返回空槽列表"));
			if (ids.length === 0) ids = Array.from({ length: Math.min(count, 24) }, (_, i) => i + 1);
		}
		let space = null;
		try {
			space = parseMacroSpaceInfo((await this.get(X1_CMD.macroSpace, 10, buildMacroSpaceGet())).data);
		} catch (error) {
			if (strict) fail("空间信息", error);
			space = null;
		}
		const slots = [];
		for (const macroId of ids) {
			let byteSize = 0;
			try {
				byteSize = u16le((await this.get(X1_CMD.macroDataSize, 6, buildMacroDataSizeGet(macroId))).data, 2);
			} catch (error) {
				if (strict) fail(`槽 ${macroId} 大小`, error);
				byteSize = 0;
			}
			let name = "";
			try {
				name = await this.readMacroName(macroId);
			} catch (error) {
				const msg = error instanceof Error ? error.message : String(error);
				if (strict && !/0x0*2\b/i.test(msg)) fail(`槽 ${macroId} 名称`, error);
				name = "";
			}
			let data = [];
			try {
				data = await this.readMacroDataBlock(macroId, byteSize || void 0);
			} catch (error) {
				if (strict) fail(`槽 ${macroId} 数据`, error);
				data = [];
			}
			slots.push({
				macroId,
				byteSize: byteSize || data.length,
				name,
				data
			});
		}
		return {
			count: ids.length || count,
			macroIds: ids,
			space,
			slots
		};
	}
	/** Creates a macro slot with an explicit allocation size (`Set 06:03 [idLo,idHi,sizeLo,sizeHi,0,0]`). */
	async createMacroSlot(macroId, size) {
		const id = Math.max(1, Math.min(32, Math.round(macroId)));
		const sz = Math.max(50, Math.min(MACRO_SIZE_MAX, Math.ceil(size / 50) * 50));
		await this.set(X1_CMD.macroDataSize, 6, buildMacroCreateData(id, sz));
	}
	/** Deletes a macro slot (`Set 06:04 [idLo,idHi]`). */
	async deleteMacroSlot(macroId) {
		const id = Math.max(1, Math.min(32, Math.round(macroId)));
		await this.set(X1_CMD.macroDelete, 2, buildMacroDeleteData(id));
	}
	/** Writes a UTF-16LE macro name in ≤50-byte chunks (`06:05`) and verifies by reading it back (`06:85`). */
	async writeMacroName(macroId, name) {
		const bytes = require_macros.utf16leBytes(name);
		if (bytes.length > 100) throw new Error("宏名称编码超过固件长度上限");
		for (let offset = 0; offset < bytes.length; offset += 50) await this.set(X1_CMD.macroName, 56, buildMacroNameSetChunk(macroId, offset, bytes.length, bytes));
		if (bytes.length === 0) await this.set(X1_CMD.macroName, 56, buildMacroNameSetChunk(macroId, 0, 0, []));
		const back = await this.readMacroName(macroId);
		if (back !== name) throw new Error(`宏 ${macroId} 名称写入校验失败：期望「${name}」，读回「${back}」`);
	}
	/** Writes the slot block in ≤50-byte chunks (`06:06`, b4=56) and verifies via `06:86` readback. */
	async writeMacroDataBlock(macroId, block) {
		if (block.length <= 0 || block.length > 16384) throw new Error(`宏数据块长度必须在 1..${MACRO_SIZE_MAX} 字节之间，实际 ${block.length}`);
		const chunks = Math.ceil(block.length / 50);
		for (let k = 0; k < chunks; k++) {
			const off = k * 50;
			await this.set(X1_CMD.macroData, 56, buildMacroDataSetChunk(macroId, off, block.slice(off, off + 50)));
		}
		const back = await this.readMacroDataBlock(macroId, block.length);
		for (let i = 0; i < block.length; i++) if (back[i] !== (block[i] & 255)) throw new Error(`宏 ${macroId} 数据写入校验失败（字节偏移 ${i}）`);
	}
	/**
	* Syncs the dynamic macro library to the device:
	* reads the device macro table → deletes unused slots (descending) → (re)creates missing or
	* resized slots (`06:03`) → writes only changed slots (name/data) with readback verification.
	* Slots with unverified/unsupported actions are reported in `skipped` with exact step reasons.
	*/
	async syncMacros(macros) {
		const table = await this.readMacroTable();
		const plan = require_macros.planMacroSlotSync(table.slots, macros);
		if (plan.space.used > 49792) throw new Error(`宏存储空间不足：需要 ${plan.space.used} 字节，设备上限 ${require_macros.MACRO_SPACE_TOTAL} 字节`);
		for (const id of plan.deletes) await this.deleteMacroSlot(id);
		for (const c of plan.creates) await this.createMacroSlot(c.macroId, c.size);
		const synced = [];
		for (const w of plan.writes) {
			if (w.writeName) await this.writeMacroName(w.macroId, w.name);
			if (w.dataBlock) await this.writeMacroDataBlock(w.macroId, w.dataBlock);
			synced.push({
				id: w.localId,
				macroId: w.macroId,
				wroteData: w.writeData,
				wroteName: w.writeName
			});
		}
		return {
			ok: true,
			synced,
			unchanged: plan.unchanged,
			skipped: plan.skipped,
			updatedButtonCount: 0
		};
	}
	/**
	* Clears all macro button tuples pointing at `macroIdNum` across ALL onboard profiles back to
	* their slot defaults, and verifies by `04:81` readback. Falls back to temporarily activating
	* a profile only if firmware ignores non-active profile writes. Restores original active profile.
	*/
	async clearMacroButtonBindings(macroIdNum) {
		const originalActive = await this.readActiveProfileId().catch(() => 1);
		const profileIds = await this.readProfileIds();
		const perProfileCounts = {};
		let allProfilesCount = 0;
		let currentProfileCount = 0;
		let switched = false;
		try {
			for (const pid of profileIds) {
				const hits = (await this.readButtons(pid)).filter((b) => require_macros.macroSlotNumberFromTuple(b.type, b.code, b.param1) === macroIdNum);
				perProfileCounts[pid] = hits.length;
				allProfilesCount += hits.length;
				if (pid === originalActive) currentProfileCount = hits.length;
				if (hits.length === 0) continue;
				const defaults = hits.map((h) => {
					const def = require_macros.defaultActionForSlot(h.buttonId);
					return {
						buttonId: h.buttonId,
						type: def.type,
						code: def.code,
						param1: def.param1,
						param2: def.param2
					};
				});
				await this.writeButtonBindings(pid, defaults);
				const verify = await this.readButtons(pid);
				if (!defaults.every((d) => {
					const got = verify.find((v) => v.buttonId === d.buttonId);
					return Boolean(got && got.type === d.type && got.code === d.code && got.param1 === d.param1 && got.param2 === d.param2);
				})) {
					await this.setActiveProfileId(pid);
					switched = true;
					await this.writeButtonBindings(pid, defaults);
				}
			}
		} finally {
			if (switched || await this.readActiveProfileId().catch(() => originalActive) !== originalActive) await this.setActiveProfileId(originalActive);
		}
		return {
			currentProfileId: originalActive,
			currentProfileCount,
			allProfilesCount,
			perProfileCounts
		};
	}
	async writeButtonBindings(profileId, bindings) {
		for (const b of bindings) await this.set(X1_CMD.button, 6, buildButtonSetData({
			profileId,
			buttonId: b.buttonId,
			type: b.type,
			code: b.code,
			param1: b.param1 ?? 0,
			param2: b.param2 ?? 0
		}));
	}
	async resetButtonsToDefault(profileId) {
		await this.writeButtonBindings(profileId, require_macros.X1_BUTTON_IDS.map((id) => {
			const def = require_macros.defaultActionForSlot(id);
			return {
				buttonId: id,
				type: def.type,
				code: def.code,
				param1: def.param1,
				param2: def.param2
			};
		}));
	}
	/**
	* Applies only fields present in `patch` (and differing from `current`), then re-reads
	* affected state from firmware so callers always get the device's stored truth.
	*/
	async applyPatch(patch, current, stageColors) {
		if (patch.profileId !== void 0 && patch.profileId !== current.profileId) {
			await this.setActiveProfileId(patch.profileId);
			const fresh = await this.readParams(stageColors);
			const rest = { ...patch };
			delete rest.profileId;
			if (Object.keys(rest).length > 0) return this.applyPatch(rest, fresh, stageColors);
			return fresh;
		}
		const mergedStages = current.stages.map((s) => {
			const incoming = patch.stages?.find((p) => p.id === s.id);
			return incoming ? {
				...s,
				x: require_macros.clampDpi(incoming.x),
				y: require_macros.clampDpi(incoming.y),
				color: normalizeHex(incoming.color ?? s.color, s.color)
			} : { ...s };
		});
		if (patch.stageCount !== void 0) {
			const targetCount = Math.max(1, Math.min(6, Math.round(patch.stageCount)));
			while (mergedStages.length < targetCount) {
				const nextId = mergedStages.length + 1;
				mergedStages.push({
					id: nextId,
					x: require_macros.clampDpi(require_macros.DEFAULT_DPI_VALUES[nextId - 1] ?? 1600),
					y: require_macros.clampDpi(require_macros.DEFAULT_DPI_VALUES[nextId - 1] ?? 1600),
					color: stageColors[nextId - 1] ?? require_macros.DEFAULT_STAGE_COLORS[(nextId - 1) % require_macros.DEFAULT_STAGE_COLORS.length]
				});
			}
			mergedStages.splice(targetCount);
		}
		const nextActiveStageId = patch.activeStageId !== void 0 ? patch.activeStageId : current.activeStageId;
		const effectiveActiveStageId = mergedStages.some((s) => s.id === nextActiveStageId) ? nextActiveStageId : mergedStages[0]?.id ?? 1;
		const nextXyLinked = patch.xyLinked !== void 0 ? patch.xyLinked : current.xyLinked;
		if (nextXyLinked) for (const s of mergedStages) s.y = s.x;
		if (mergedStages.some((s, i) => current.stages[i]?.x !== s.x || current.stages[i]?.y !== s.y) || patch.stageCount !== void 0 || nextXyLinked !== current.xyLinked) {
			const payload = buildDpiAllSet(mergedStages, effectiveActiveStageId, nextXyLinked, current.profileId);
			await this.set(X1_CMD.dpiAll, payload.dataLength, payload.data);
		} else if (effectiveActiveStageId !== current.activeStageId) await this.set(X1_CMD.dpiStage, 2, buildActiveStageSet(effectiveActiveStageId, current.profileId));
		for (const stage of mergedStages) {
			if (stage.id > 6) continue;
			const prevColor = current.stages.find((s) => s.id === stage.id)?.color;
			if (stage.id > current.stageCount || normalizeHex(stage.color, "") !== normalizeHex(prevColor ?? "", "__none__")) {
				if (normalizeHex(stage.color, "") !== "") await this.writeDpiStageColor(stage.id, stage.color, current.profileId);
			}
		}
		if (patch.pollingRate !== void 0 && patch.pollingRate !== current.pollingRate) {
			const code = require_macros.POLLING_RATE_TO_CODE[patch.pollingRate];
			if (!code) throw new Error(`不支持的回报率：${patch.pollingRate}Hz`);
			await this.set(X1_CMD.polling, 2, buildPollingSet(code, current.profileId));
		}
		if (patch.lod !== void 0 && patch.lod !== current.lod) await this.set(X1_CMD.sensorLift, 3, buildLodSet(patch.lod ? 1 : 0));
		if (patch.motionSync !== void 0 && patch.motionSync !== current.motionSync) await this.set(X1_CMD.motionSync, 2, buildSensorValueSet(patch.motionSync ? 1 : 0));
		if (patch.rippleControl !== void 0 && patch.rippleControl !== current.rippleControl) await this.set(X1_CMD.ripple, 2, buildSensorValueSet(patch.rippleControl ? 1 : 0));
		if (patch.angleSnap !== void 0 && patch.angleSnap !== current.angleSnap) await this.set(X1_CMD.angleSnap, 2, buildSensorValueSet(patch.angleSnap ? 1 : 0));
		if (patch.autoSleepEnabled !== void 0 && patch.autoSleepEnabled !== current.autoSleepEnabled) await this.set(X1_CMD.autoSleep, 2, buildSensorValueSet(patch.autoSleepEnabled ? 1 : 0));
		if (patch.sleepTimeSeconds !== void 0 && patch.sleepTimeSeconds !== current.sleepTimeSeconds) await this.set(X1_CMD.timeToSleep, 3, buildSleepSecondsSet(patch.sleepTimeSeconds));
		if (patch.lowBatteryThreshold !== void 0) {
			const threshold = Math.max(0, Math.min(100, Math.round(patch.lowBatteryThreshold)));
			if (threshold !== current.lowBatteryThreshold) await this.set(X1_CMD.lowBattery, 1, buildLowBatteryThresholdSet(threshold));
		}
		if (patch.lighting) {
			if (patch.lighting.enabled !== void 0 && patch.lighting.enabled !== current.lighting.enabled) await this.set(X1_CMD.ledState, 3, buildLedStateSet(patch.lighting.enabled));
			if (patch.lighting.brightness !== void 0 && patch.lighting.brightness !== current.lighting.brightness) {
				const byte = Math.round(Math.max(0, Math.min(100, patch.lighting.brightness)) / 100 * 255);
				await this.set(X1_CMD.ledBrightness, 3, buildLedBrightnessSet(byte));
			}
			if (patch.lighting.color !== void 0 && patch.lighting.color !== current.lighting.color) {
				const rgb = require_macros.hexToRgb(patch.lighting.color);
				if (!rgb) throw new Error(`无效的颜色值：${patch.lighting.color}`);
				await this.set(X1_CMD.ledRgb, 5, buildLedRgbSet(rgb.r, rgb.g, rgb.b));
			}
		}
		if (patch.buttons && patch.buttons.length > 0) {
			for (const b of patch.buttons) {
				const reason = require_macros.validateHardwareButtonTuple(b);
				if (reason) throw new Error(`按键 ${b.buttonId} 配置未通过验证：${reason}`);
			}
			const changed = patch.buttons.filter((b) => {
				const old = current.buttons.find((o) => o.buttonId === b.buttonId);
				if (!old) return true;
				return old.type !== b.type || old.code !== b.code || old.param1 !== (b.param1 ?? 0) || old.param2 !== (b.param2 ?? 0);
			});
			if (changed.length > 0) await this.writeButtonBindings(current.profileId, changed);
		}
		return this.readParams(stageColors);
	}
	static get dpiBounds() {
		return {
			min: 50,
			max: require_macros.DPI_MAX
		};
	}
};
// module-src/mouse-xiaomi-x1/main/node/dpi-change-watcher.ts
var ERROR_BACKOFF_MS = 3e3;
/**
* Polls the mouse's active DPI stage and reports changes made on the device itself (e.g. the
* bottom DPI button). Our own params reads/writes call `observeActiveStage()` so UI-driven
* stage changes never fire background notices. While the 2.4G link is asleep every read answers
* status 0x05 quickly; the watcher backs off briefly so the radio stays quiet.
*/
var X1DpiChangeWatcher = class {
	device;
	onChanged;
	now;
	lastStageId = null;
	backoffUntil = 0;
	constructor(device, onChanged, now = () => Date.now()) {
		this.device = device;
		this.onChanged = onChanged;
		this.now = now;
	}
	/** Forget the baseline (device closed / reconnected / profile switched). */
	reset() {
		this.lastStageId = null;
		this.backoffUntil = 0;
	}
	/** Update the baseline after our own hardware read/write returned the active stage. */
	observeActiveStage(stageId) {
		if (Number.isFinite(stageId) && stageId > 0) this.lastStageId = Math.round(stageId);
		this.backoffUntil = 0;
	}
	/** Returns true when the active stage could be read; failures set a short backoff. */
	async poll() {
		if (this.now() < this.backoffUntil) return false;
		try {
			const stageId = await this.device.readActiveDpiStageId();
			if (!Number.isFinite(stageId) || stageId <= 0) {
				this.backoffUntil = this.now() + ERROR_BACKOFF_MS;
				return false;
			}
			if (this.lastStageId === null) {
				this.lastStageId = stageId;
				return true;
			}
			if (stageId === this.lastStageId) return true;
			this.lastStageId = stageId;
			try {
				const snapshot = await this.device.readActiveDpiSnapshot();
				if (Number.isFinite(snapshot.stageId) && snapshot.stageId > 0) this.lastStageId = snapshot.stageId;
				this.onChanged(snapshot);
			} catch {
				this.onChanged({
					stageId,
					x: 0,
					y: 0,
					stageCount: 0
				});
			}
			return true;
		} catch {
			this.backoffUntil = this.now() + ERROR_BACKOFF_MS;
			return false;
		}
	}
};
// module-src/mouse-xiaomi-x1/main/node/x1-host.ts
var OPEN_EXISTING = 3;
var X1_LOGICAL_DEVICE_ID = "xiaomi-x1:primary";
function callKoffiAsync(fn, ...args) {
	return new Promise((resolve, reject) => {
		fn.async(...args, (error, result) => {
			if (error) reject(error instanceof Error ? error : new Error(String(error)));
			else resolve(result);
		});
	});
}
/**
* Single-handle feature transport (matches device DLL single-handle open).
* Feature calls run on koffi worker threads so a stalled firmware call cannot
* block the utilityProcess event loop or the 5s / 1.5s polling timers.
*/
var Win32FeatureLink = class {
	label;
	handle = null;
	closed = false;
	releaseRequested = false;
	pendingOps = 0;
	setFeatureFn;
	getFeatureFn;
	constructor(path, label) {
		this.label = label;
		const koffi = loadKoffi();
		const kernel = koffi.load("kernel32.dll");
		const hid = koffi.load("hid.dll");
		const createFileW = kernel.func("void * __stdcall CreateFileW(str16 lpFileName, uint32 dwDesiredAccess, uint32 dwShareMode, void *lpSecurityAttributes, uint32 dwCreationDisposition, uint32 dwFlagsAndAttributes, void *hTemplateFile)");
		this.setFeatureFn = hid.func("bool __stdcall HidD_SetFeature(void *hDevice, const uint8 *lpReportBuffer, uint32 dwBufferLength)");
		this.getFeatureFn = hid.func("bool __stdcall HidD_GetFeature(void *hDevice, uint8 *lpReportBuffer, uint32 dwBufferLength)");
		const fullPath = path.startsWith("\\\\?\\") ? path : `\\\\?\\${path.replace(/^\\+\?\?/, "")}`;
		this.handle = createFileW(fullPath, -0x40000000, 3, null, OPEN_EXISTING, 0, null);
		const addr = BigInt(koffi.address(this.handle));
		if (addr === 0n || addr === 18446744073709551615n) {
			this.handle = null;
			throw new Error(`无法打开小米鼠标 X1 控制接口：${label}`);
		}
		this.closeHandleFn = kernel.func("bool __stdcall CloseHandle(void *hObject)");
	}
	closeHandleFn;
	async setFeature(report) {
		if (this.closed || !this.handle) throw new Error("HID 控制句柄已关闭");
		const buffer = Buffer.from(report);
		this.pendingOps += 1;
		try {
			if (!await callKoffiAsync(this.setFeatureFn, this.handle, buffer, buffer.length)) throw new Error(`HID SetFeature 写入失败：${this.label}`);
		} finally {
			this.pendingOps -= 1;
			this.releaseIfIdle();
		}
	}
	async getFeature(reportId, length) {
		if (this.closed || !this.handle) throw new Error("HID 控制句柄已关闭");
		const buffer = Buffer.alloc(Math.max(length, 65));
		buffer[0] = reportId;
		this.pendingOps += 1;
		try {
			if (!await callKoffiAsync(this.getFeatureFn, this.handle, buffer, buffer.length)) throw new Error(`HID GetFeature 读取失败：${this.label}`);
			return new Uint8Array(buffer);
		} finally {
			this.pendingOps -= 1;
			this.releaseIfIdle();
		}
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		this.releaseRequested = true;
		this.releaseIfIdle();
	}
	releaseIfIdle() {
		if (!this.releaseRequested || this.pendingOps > 0) return;
		this.releaseRequested = false;
		if (this.handle) {
			try {
				this.closeHandleFn(this.handle);
			} catch {}
			this.handle = null;
		}
	}
};
function isControlInterface(info) {
	if (info.vendorId !== 10007) return false;
	if (info.productId !== 20646 && info.productId !== 20645) return false;
	if (info.featureReportLength !== 65) return false;
	return info.path.toLowerCase().includes("mi_02");
}
function pickPreferredControl(infos) {
	const controls = infos.filter(isControlInterface);
	return controls.find((i) => i.productId === 20646) ?? controls[0] ?? null;
}
/**
* Runs inside `hid-host.cjs` utilityProcess. Owns the active X1 link, hot-plug fallback
* (wired USB 0x50A6 <-> 2.4G dongle 0x50A5) and slow status polling.
*/
var X1Host = class {
	emitEvent;
	log;
	device = null;
	activeInfo = null;
	status = null;
	lastParams = null;
	lastStageColors = [...require_macros.DEFAULT_STAGE_COLORS];
	poller = null;
	tickRunning = false;
	linkWarning = null;
	dpiPollTimer = null;
	dpiPollRunning = false;
	activeCommands = 0;
	lastBackgroundError = "";
	lastBackgroundErrorAt = 0;
	dpiWatcher = new X1DpiChangeWatcher({
		readActiveDpiStageId: () => {
			const device = this.device;
			if (!device || device.closed) return Promise.reject(/* @__PURE__ */ new Error("鼠标未连接"));
			return device.readActiveDpiStageId();
		},
		readActiveDpiSnapshot: () => {
			const device = this.device;
			if (!device || device.closed) return Promise.reject(/* @__PURE__ */ new Error("鼠标未连接"));
			return device.readActiveDpiSnapshot();
		}
	}, (snapshot) => {
		this.emitEvent(require_macros.HOST_EVENT_DPI_CHANGED, {
			deviceId: X1_LOGICAL_DEVICE_ID,
			deviceName: require_macros.MOUSE_DISPLAY_NAME,
			...snapshot
		});
	});
	constructor(emitEvent, log = (m) => console.log(`[x1-host] ${m}`)) {
		this.emitEvent = emitEvent;
		this.log = log;
	}
	async start() {
		await this.reconcileLinks();
		this.poller = setInterval(() => {
			if (this.tickRunning) return;
			this.tickRunning = true;
			this.tick().catch((error) => {
				const message = error instanceof Error ? error.message : String(error);
				this.log(`tick error: ${message}`);
				this.reportBackgroundError("鼠标后台状态轮询失败", message);
			}).finally(() => {
				this.tickRunning = false;
			});
		}, 5e3);
		this.poller.unref?.();
		this.dpiPollTimer = setInterval(() => {
			this.pollDpi();
		}, 1500);
		this.dpiPollTimer.unref?.();
	}
	async dispose() {
		if (this.poller) clearInterval(this.poller);
		this.poller = null;
		if (this.dpiPollTimer) clearInterval(this.dpiPollTimer);
		this.dpiPollTimer = null;
		this.closeActive();
	}
	reportBackgroundError(message, detail) {
		const now = Date.now();
		const signature = `${message}|${detail ?? ""}`;
		if (signature === this.lastBackgroundError && now - this.lastBackgroundErrorAt < 6e4) return;
		this.lastBackgroundError = signature;
		this.lastBackgroundErrorAt = now;
		this.emitEvent(require_macros.HOST_EVENT_BACKGROUND_ERROR, {
			title: "鼠标后台错误",
			message,
			...detail ? { detail } : {}
		});
	}
	async pollDpi() {
		if (this.dpiPollRunning || this.activeCommands > 0) return;
		if (!this.device || this.device.closed || !this.activeInfo) return;
		this.dpiPollRunning = true;
		try {
			await this.dpiWatcher.poll();
		} finally {
			this.dpiPollRunning = false;
		}
	}
	closeActive() {
		this.dpiWatcher.reset();
		if (this.device) {
			this.device.close();
			this.device = null;
		}
		this.activeInfo = null;
	}
	async reconcileLinks(forceReopen = false) {
		const preferred = pickPreferredControl(enumerateHidInterfaces(require_macros.MOUSE_VENDOR_ID).filter(isControlInterface));
		if (!preferred) {
			if (this.device || this.activeInfo) {
				this.closeActive();
				this.status = null;
				this.emitDevicesChanged();
			}
			return null;
		}
		if (forceReopen || !this.device || this.device.closed || !this.activeInfo || this.activeInfo.path.toLowerCase() !== preferred.path.toLowerCase()) {
			this.closeActive();
			const link = new Win32FeatureLink(preferred.path, `PID 0x${preferred.productId.toString(16).toUpperCase()} MI_02`);
			const isWired = preferred.productId === require_macros.MOUSE_WIRED_PID;
			this.device = new X1Device({
				modeByte: isWired ? 0 : 2,
				link,
				log: (m) => this.log(m)
			});
			this.activeInfo = preferred;
			this.linkWarning = null;
			try {
				this.status = await this.device.readStatus();
			} catch (error) {
				this.linkWarning = error instanceof Error ? error.message : String(error);
				this.log(`initial status read failed: ${this.linkWarning}`);
			}
			this.emitDevicesChanged();
		}
		return this.device;
	}
	async requireDevice() {
		const device = await this.reconcileLinks();
		if (!device) throw new Error("未检测到小米鼠标 X1（请确认 USB 线或 2.4G 接收器已连接）");
		return device;
	}
	async tick() {
		const beforePath = this.activeInfo?.path.toLowerCase() ?? null;
		const beforePid = this.activeInfo?.productId ?? null;
		await this.reconcileLinks();
		const afterPath = this.activeInfo?.path.toLowerCase() ?? null;
		const afterPid = this.activeInfo?.productId ?? null;
		if (beforePath !== afterPath || beforePid !== afterPid) return;
		if (this.device && this.status) {
			const nextStatus = await this.device.readStatus().catch(() => null);
			if (nextStatus) {
				const changed = nextStatus.batteryPercent !== this.status.batteryPercent || nextStatus.charging !== this.status.charging;
				this.status = nextStatus;
				if (changed) this.emitDevicesChanged();
			}
		}
	}
	buildDevice() {
		const info = this.activeInfo;
		const isWired = info ? info.productId === require_macros.MOUSE_WIRED_PID : true;
		const productId = info?.productId ?? 20646;
		const connection = info ? isWired ? "usb" : "wireless" : "offline";
		return {
			id: X1_LOGICAL_DEVICE_ID,
			name: require_macros.MOUSE_DISPLAY_NAME,
			model: require_macros.MOUSE_MODEL,
			kind: "mouse",
			vendorId: require_macros.MOUSE_VENDOR_ID,
			productId,
			connected: Boolean(info),
			capabilities: [...require_macros.MOUSE_CAPABILITIES],
			batteryPercent: this.status?.batteryPercent ?? null,
			charging: this.status?.charging ?? false,
			firmware: this.status?.firmware ?? "读取中",
			connection,
			ledCount: 1,
			linkState: info ? this.linkWarning ? "warning" : "online" : "offline"
		};
	}
	emitDevicesChanged() {
		this.emitEvent("devices_changed", { devices: [this.buildDevice()] });
	}
	stageColorsFrom(root) {
		const raw = root.stageColors;
		if (Array.isArray(raw) && raw.length > 0) this.lastStageColors = raw.map((c) => typeof c === "string" ? c : "#ffffff");
		return this.lastStageColors;
	}
	async executeCommand(root) {
		this.activeCommands++;
		try {
			return await this.executeCommandInner(root);
		} finally {
			this.activeCommands--;
		}
	}
	async executeCommandInner(root) {
		const cmd = typeof root.cmd === "string" ? root.cmd : "";
		switch (cmd) {
			case "devices":
				await this.reconcileLinks();
				return {
					ok: true,
					message: "ok",
					devices: [this.buildDevice()],
					linkWarning: this.linkWarning
				};
			case "refresh":
				await this.reconcileLinks(true);
				if (this.device) try {
					this.status = await this.device.readStatus();
					this.linkWarning = null;
				} catch (error) {
					this.linkWarning = error instanceof Error ? error.message : String(error);
				}
				return {
					ok: true,
					message: "ok",
					devices: [this.buildDevice()],
					linkWarning: this.linkWarning,
					latencyMs: this.status?.latencyMs ?? this.device?.lastLatency ?? null
				};
			case "battery_read": {
				const device = await this.requireDevice();
				this.status = await device.readStatus();
				this.emitDevicesChanged();
				return {
					ok: true,
					batteryPercent: this.status.batteryPercent,
					charging: this.status.charging,
					devices: [this.buildDevice()],
					linkWarning: this.linkWarning,
					latencyMs: this.status.latencyMs
				};
			}
			case "profile_state": {
				const device = await this.requireDevice();
				return {
					ok: true,
					profileId: await device.readActiveProfileId(),
					profileIds: await device.readProfileIds()
				};
			}
			case "profile_slot_delete": {
				const device = await this.requireDevice();
				const profileId = Math.round(Number(root.profileId));
				if (!Number.isFinite(profileId) || profileId < 1 || profileId > 16) throw new Error("无效的板载配置档编号");
				const profileIds = await device.deleteProfileSlot(profileId);
				this.dpiWatcher.reset();
				return {
					ok: true,
					profileIds
				};
			}
			case "profile_slot_create": {
				const device = await this.requireDevice();
				const profileId = Math.round(Number(root.profileId));
				if (!Number.isFinite(profileId) || profileId < 1 || profileId > 16) throw new Error("无效的板载配置档编号");
				const name = typeof root.name === "string" ? root.name : "";
				await device.writeProfileName(profileId, name);
				return {
					ok: true,
					profileIds: await device.readProfileIds()
				};
			}
			case "params_read": {
				const device = await this.requireDevice();
				const colors = this.stageColorsFrom(root);
				const params = await device.readParams(colors);
				this.lastParams = params;
				this.dpiWatcher.observeActiveStage(params.activeStageId);
				this.linkWarning = null;
				return {
					ok: true,
					config: params,
					linkWarning: null,
					latencyMs: device.lastLatency,
					devices: [this.buildDevice()]
				};
			}
			case "params_apply": {
				const device = await this.requireDevice();
				const colors = this.stageColorsFrom(root);
				const patch = root.patch ?? {};
				const base = this.lastParams ?? await device.readParams(colors);
				const next = await device.applyPatch(patch, base, colors);
				this.lastParams = next;
				this.dpiWatcher.observeActiveStage(next.activeStageId);
				this.status = await device.readStatus().catch(() => this.status);
				this.linkWarning = null;
				this.emitDevicesChanged();
				return {
					ok: true,
					config: next,
					devices: [this.buildDevice()],
					linkWarning: this.linkWarning,
					latencyMs: device.lastLatency
				};
			}
			case "profile_factory_reset": {
				const device = await this.requireDevice();
				const colors = this.stageColorsFrom(root);
				const ids = [...await device.readProfileIds()].sort((a, b) => a - b);
				const keepId = ids[0] ?? 1;
				for (let i = ids.length - 1; i >= 0; i--) if (ids[i] !== keepId) await device.deleteProfileSlot(ids[i]);
				if (await device.readActiveProfileId().catch(() => keepId) !== keepId) await device.setActiveProfileId(keepId);
				await device.resetProfileSlot(keepId);
				const next = await device.readParams(colors);
				this.lastParams = next;
				this.dpiWatcher.observeActiveStage(next.activeStageId);
				this.linkWarning = null;
				this.status = await device.readStatus().catch(() => this.status);
				this.emitDevicesChanged();
				return {
					ok: true,
					config: next,
					linkWarning: null,
					latencyMs: device.lastLatency,
					profileIds: await device.readProfileIds()
				};
			}
			case "profile_reset": {
				const device = await this.requireDevice();
				const colors = this.stageColorsFrom(root);
				const activeId = await device.readActiveProfileId().catch(() => 1);
				await device.resetProfileSlot(activeId);
				const next = await device.readParams(colors);
				this.lastParams = next;
				this.dpiWatcher.observeActiveStage(next.activeStageId);
				this.linkWarning = null;
				this.status = await device.readStatus().catch(() => this.status);
				this.emitDevicesChanged();
				return {
					ok: true,
					config: next,
					linkWarning: null,
					latencyMs: device.lastLatency,
					profileIds: await device.readProfileIds()
				};
			}
			case "buttons_all_read": {
				const device = await this.requireDevice();
				const profileIds = await device.readProfileIds();
				const out = {};
				for (const pid of profileIds) out[pid] = await device.readButtons(pid);
				return {
					ok: true,
					buttons: out,
					linkWarning: this.linkWarning,
					latencyMs: device.lastLatency
				};
			}
			case "macros_read": {
				const device = await this.requireDevice();
				const table = await device.readMacroTable({ strict: true });
				this.linkWarning = null;
				return {
					ok: true,
					table,
					linkWarning: this.linkWarning,
					latencyMs: device.lastLatency
				};
			}
			case "macros_sync": {
				const device = await this.requireDevice();
				const list = Array.isArray(root.macros) ? root.macros : [];
				const result = await device.syncMacros(list);
				this.linkWarning = null;
				return {
					...result,
					linkWarning: this.linkWarning,
					latencyMs: device.lastLatency
				};
			}
			case "macros_remove": {
				const device = await this.requireDevice();
				const macroIdNum = typeof root.macroIdNum === "number" ? Math.round(root.macroIdNum) : 0;
				if (macroIdNum < 1 || macroIdNum > 64) return {
					ok: false,
					message: "无效的宏槽位编号"
				};
				const result = await device.clearMacroButtonBindings(macroIdNum);
				this.lastParams = await device.readParams(this.lastStageColors).catch(() => this.lastParams);
				if (this.lastParams) this.dpiWatcher.observeActiveStage(this.lastParams.activeStageId);
				this.linkWarning = null;
				return {
					ok: true,
					result,
					linkWarning: this.linkWarning,
					latencyMs: device.lastLatency
				};
			}
			default: return {
				ok: false,
				message: `未知的小米鼠标 X1 宿主命令：${cmd}`
			};
		}
	}
};
// module-src/mouse-xiaomi-x1/main/node/host-entry.ts
/**
* Self-contained JSON-lines utilityProcess entry for `hid-host.cjs` (no model file needed).
* Speaks the exact same message framing as kit's `runJsonLineHost` + `createNodeHostLink`.
*/
var emit = (event, payload) => {
	sendOut(event === "__reply" ? JSON.stringify(payload) : JSON.stringify({
		event,
		payload
	}));
};
function sendOut(line) {
	const parentPort = process.parentPort;
	if (parentPort && typeof parentPort.postMessage === "function") {
		parentPort.postMessage({
			type: "out",
			line
		});
		return;
	}
	process.stdout.write(`${line}\n`);
}
var host = new X1Host(emit);
var queue = Promise.resolve();
var shuttingDown = false;
function handleLine(line) {
	const trimmed = line.trim();
	if (!trimmed) return;
	queue = queue.then(async () => {
		let parsed;
		try {
			parsed = JSON.parse(trimmed);
		} catch {
			return;
		}
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
		const root = parsed;
		const id = typeof root.id === "number" ? root.id : null;
		try {
			const reply = await host.executeCommand(root);
			if (reply && id !== null) emit("__reply", {
				id,
				...reply
			});
		} catch (error) {
			if (id !== null) emit("__reply", {
				id,
				ok: false,
				message: error instanceof Error ? error.message : String(error)
			});
		}
	}).catch(() => void 0);
}
function shutdown() {
	if (shuttingDown) return;
	shuttingDown = true;
	const force = setTimeout(() => process.exit(0), 3e3);
	force.unref?.();
	host.dispose().catch(() => void 0).finally(() => {
		clearTimeout(force);
		process.exit(0);
	});
}
var parentPort = process.parentPort;
if (parentPort && typeof parentPort.on === "function") parentPort.on("message", (event) => {
	const data = event?.data;
	if (typeof data === "string") handleLine(data);
	else if (data?.type === "shutdown") shutdown();
	else if (data?.type === "line" && typeof data.line === "string") handleLine(data.line);
});
else {
	let buffer = "";
	process.stdin.setEncoding("utf8");
	process.stdin.on("data", (chunk) => {
		buffer += chunk;
		let idx = buffer.indexOf("\n");
		while (idx >= 0) {
			handleLine(buffer.slice(0, idx));
			buffer = buffer.slice(idx + 1);
			idx = buffer.indexOf("\n");
		}
	});
	process.stdin.on("end", shutdown);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
host.start().catch((error) => {
	console.error(`[x1-host] start failed: ${error instanceof Error ? error.message : String(error)}`);
});
