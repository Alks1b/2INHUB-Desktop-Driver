Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let node_path = require("node:path");
const require_gif_decoder = require("./chunks/gif-decoder-DGTn_nVK.cjs");
let node_fs = require("node:fs");
let node_fs_promises = require("node:fs/promises");
let node_crypto = require("node:crypto");
let node_worker_threads = require("node:worker_threads");
let electron = require("electron");
let node_zlib = require("node:zlib");
let node_readline = require("node:readline");
let node_events = require("node:events");
let node_stream = require("node:stream");
var SLEEP_UNITS = [
	{
		units: 2,
		label: "1 分钟"
	},
	{
		units: 6,
		label: "3 分钟"
	},
	{
		units: 10,
		label: "5 分钟"
	},
	{
		units: 20,
		label: "10 分钟"
	},
	{
		units: 60,
		label: "30 分钟"
	}
].map((option) => option.units);
var DEFAULT_SETTINGS = {
	productColor: 2,
	sleep: {
		enabled: true,
		units: 20
	},
	sixKeyRollover: true,
	smartSpeed: false,
	pollingRate: 0,
	macMode: false,
	wasdSwap: false,
	wasdSwapBackup: null,
	winLock: false
};
function clampSettingsInt(value, min, max, fallback) {
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	return Math.min(max, Math.max(min, Math.round(value)));
}
var BINDING_CATEGORIES = [
	"keyboard",
	"mouse",
	"media",
	"macro",
	"command",
	"combo"
];
function normalizeWasdBackup(raw) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const out = {};
	for (const [keyId, value] of Object.entries(raw)) {
		if (!value || typeof value !== "object") continue;
		const item = value;
		if (typeof item.category !== "string" || !BINDING_CATEGORIES.includes(item.category) || typeof item.target !== "string" || item.target.length === 0 || typeof item.label !== "string") continue;
		const binding = {
			category: item.category,
			target: item.target,
			label: item.label
		};
		const trigger = item.macroTrigger;
		if (trigger && typeof trigger === "object" && (trigger.playMode === 1 || trigger.playMode === 2 || trigger.playMode === 4) && typeof trigger.count === "number" && Number.isFinite(trigger.count)) binding.macroTrigger = {
			playMode: trigger.playMode,
			count: Math.max(1, Math.round(trigger.count))
		};
		out[keyId] = binding;
	}
	return Object.keys(out).length > 0 ? out : null;
}
/** 归一化并补齐旧版配置缺失的键盘设置字段。 */
function normalizeSettingsConfig(raw) {
	const source = raw && typeof raw === "object" ? raw : {};
	const productColor = clampSettingsInt(source.productColor, 0, 8, DEFAULT_SETTINGS.productColor);
	const rawSleepUnits = clampSettingsInt(source.sleep?.units, SLEEP_UNITS[0], SLEEP_UNITS[SLEEP_UNITS.length - 1], DEFAULT_SETTINGS.sleep.units);
	const sleepUnits = SLEEP_UNITS.reduce((best, units) => Math.abs(units - rawSleepUnits) < Math.abs(best - rawSleepUnits) ? units : best, SLEEP_UNITS[0]);
	const pollingRate = clampSettingsInt(source.pollingRate, 0, 3, DEFAULT_SETTINGS.pollingRate);
	return {
		productColor,
		sleep: {
			enabled: typeof source.sleep?.enabled === "boolean" ? source.sleep.enabled : DEFAULT_SETTINGS.sleep.enabled,
			units: sleepUnits
		},
		sixKeyRollover: typeof source.sixKeyRollover === "boolean" ? source.sixKeyRollover : DEFAULT_SETTINGS.sixKeyRollover,
		smartSpeed: typeof source.smartSpeed === "boolean" ? source.smartSpeed : DEFAULT_SETTINGS.smartSpeed,
		pollingRate,
		macMode: typeof source.macMode === "boolean" ? source.macMode : DEFAULT_SETTINGS.macMode,
		wasdSwap: typeof source.wasdSwap === "boolean" ? source.wasdSwap : DEFAULT_SETTINGS.wasdSwap,
		wasdSwapBackup: normalizeWasdBackup(source.wasdSwapBackup),
		winLock: typeof source.winLock === "boolean" ? source.winLock : DEFAULT_SETTINGS.winLock
	};
}
/** 就地归一化整个配置里的 settings 字段（供旧配置加载迁移使用）。 */
function ensureSettingsConfig(config) {
	config.settings = normalizeSettingsConfig(config.settings);
}
/** 将界面设置映射为 Node backend 的键盘设置字段（休眠关闭时下发 0 表示永不）。 */
function toDeviceSettingsPayload(settings) {
	const normalized = normalizeSettingsConfig(settings);
	return {
		sleepUnits30s: normalized.sleep.enabled ? normalized.sleep.units : 0,
		sixKeyRollover: normalized.sixKeyRollover,
		smartSpeed: normalized.smartSpeed,
		pollingRate: normalized.pollingRate,
		macMode: normalized.macMode
	};
}
var DEFAULT_PROFILE_ID = "profile-factory";
function createDefaultConfig() {
	const emptyLayers = () => ({
		default: {},
		fn1: {}
	});
	const factoryLayers = emptyLayers();
	const macros = Array.from({ length: 16 }, (_, index) => {
		const id = `M${index + 1}`;
		if (index === 0) return {
			id,
			playMode: 1,
			count: 1,
			entries: [
				{
					id: "m1-1",
					key: "LCtrl",
					isDown: true,
					isMouse: false,
					delayMs: 40
				},
				{
					id: "m1-2",
					key: "C",
					isDown: true,
					isMouse: false,
					delayMs: 40
				},
				{
					id: "m1-3",
					key: "C",
					isDown: false,
					isMouse: false,
					delayMs: 60
				},
				{
					id: "m1-4",
					key: "LCtrl",
					isDown: false,
					isMouse: false,
					delayMs: 120
				},
				{
					id: "m1-5",
					key: "LCtrl",
					isDown: true,
					isMouse: false,
					delayMs: 40
				},
				{
					id: "m1-6",
					key: "V",
					isDown: true,
					isMouse: false,
					delayMs: 40
				},
				{
					id: "m1-7",
					key: "V",
					isDown: false,
					isMouse: false,
					delayMs: 60
				},
				{
					id: "m1-8",
					key: "LCtrl",
					isDown: false,
					isMouse: false,
					delayMs: 0
				}
			]
		};
		if (index === 1) return {
			id,
			playMode: 4,
			count: 1,
			entries: [{
				id: "m2-1",
				key: "F5",
				isDown: true,
				isMouse: false,
				delayMs: 60
			}, {
				id: "m2-2",
				key: "F5",
				isDown: false,
				isMouse: false,
				delayMs: 0
			}]
		};
		return {
			id,
			playMode: 1,
			count: 1,
			entries: []
		};
	});
	return {
		lighting: {
			mode: "basic",
			basic: {
				effectId: "6",
				color: "#e5e5e5",
				rainbow: false,
				brightness: 80,
				speed: 40,
				direction: false
			},
			firmware: {
				effectId: "4",
				brightness: 80,
				speed: 40,
				direction: false
			},
			custom: {
				effectId: "21",
				color: "#e5e5e5",
				colors: {}
			},
			perKey: {
				colors: {},
				brush: "#e5e5e5"
			},
			music: {
				patternId: "m01",
				brightness: 100,
				speed: 1.2,
				smooth: .1,
				gain: 1,
				sensitivity: 1,
				chromatic: true,
				ocMode: false,
				schemeId: 0,
				customScheme: {
					hue0: 0,
					hue1: 1,
					sat: 1
				},
				color: "#e5e5e5"
			},
			gif: {
				gifId: "builtin-wave",
				playing: true,
				loop: true,
				speed: 1,
				brightness: 100,
				alignMode: "auto",
				numpad: "auto",
				offsetX: 0,
				offsetRows: 0,
				scaleX: 1,
				nativeTiming: true,
				frameMs: 80,
				favoriteIds: ["builtin-wave", "builtin-heart"]
			}
		},
		remap: {
			profiles: [{
				id: DEFAULT_PROFILE_ID,
				name: "出厂配置",
				layers: factoryLayers
			}],
			activeProfileId: DEFAULT_PROFILE_ID,
			activeLayer: "default"
		},
		macros,
		settings: {
			...DEFAULT_SETTINGS,
			sleep: { ...DEFAULT_SETTINGS.sleep }
		}
	};
}
// module-src/kit/main/device-service.ts
/**
* Main-process device service:
* owns the device cache, serializes requests, and publishes device change events.
*/
var DeviceService = class {
	transport;
	devices = [];
	listeners = /* @__PURE__ */ new Set();
	screenProgressListeners = /* @__PURE__ */ new Set();
	inputCapturedListeners = /* @__PURE__ */ new Set();
	unsubscribeTransport;
	unsubscribeScreenProgress;
	unsubscribeInputCaptured;
	constructor(transport) {
		this.transport = transport;
	}
	async start() {
		this.unsubscribeTransport = this.transport.onChange((devices) => this.publish(devices));
		this.unsubscribeScreenProgress = this.transport.onScreenProgress?.((progress) => {
			for (const listener of this.screenProgressListeners) listener(progress);
		});
		this.unsubscribeInputCaptured = this.transport.onInputCaptured?.((event) => {
			for (const listener of this.inputCapturedListeners) listener(event);
		});
		this.devices = await this.transport.listDevices();
	}
	async list() {
		return this.snapshot();
	}
	async refresh() {
		const devices = await this.transport.refreshDevices();
		this.publish(devices);
		return this.snapshot();
	}
	async setConnected(deviceId, connected) {
		if (!this.transport.setConnected) return this.snapshot();
		const devices = await this.transport.setConnected(deviceId, connected);
		this.publish(devices);
		return this.snapshot();
	}
	async readConfig(deviceId) {
		if (typeof deviceId !== "string" || deviceId.length === 0) throw new Error("无效的设备 ID");
		return this.transport.readConfig(deviceId);
	}
	async applyConfig(payload) {
		if (!isConfigApplyRequest(payload)) return {
			success: false,
			message: "无效的配置写入请求"
		};
		return this.transport.applyConfig(payload.deviceId, payload.config);
	}
	async persistConfig(payload) {
		if (!isConfigApplyRequest(payload)) return {
			success: false,
			message: "无效的配置保存请求"
		};
		if (!this.transport.persistConfig) return {
			success: false,
			message: "当前传输不支持本地保存"
		};
		return this.transport.persistConfig(payload.deviceId, payload.config);
	}
	async applyKeymap(payload) {
		if (!isKeymapApplyRequest(payload)) return {
			success: false,
			message: "无效的键位写入请求"
		};
		if (!this.transport.applyKeymap) return {
			success: false,
			message: "当前传输不支持键位下发"
		};
		return this.transport.applyKeymap(payload.deviceId, payload);
	}
	async restoreKeymapLayer(deviceId, layer) {
		if (typeof deviceId !== "string" || !deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.restoreKeymapLayer) return {
			success: false,
			message: "当前传输不支持键位重置"
		};
		return this.transport.restoreKeymapLayer(deviceId, Math.max(0, Math.min(3, Math.round(Number(layer) || 0))));
	}
	async readKeymap(deviceId, layers) {
		if (typeof deviceId !== "string" || !deviceId) throw new Error("无效的设备 ID");
		if (!this.transport.readKeymap) throw new Error("当前传输不支持读取键盘键位");
		let requested;
		if (Array.isArray(layers) && layers.length > 0) {
			const unique = /* @__PURE__ */ new Set();
			for (const item of layers) {
				const n = Math.round(Number(item));
				if (Number.isFinite(n) && n >= 0 && n <= 3) unique.add(n);
			}
			if (unique.size > 0) requested = [...unique].sort((a, b) => a - b);
		}
		return this.transport.readKeymap(deviceId, requested);
	}
	async factoryReset(deviceId) {
		if (typeof deviceId !== "string" || !deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.factoryReset) return {
			success: false,
			message: "当前传输不支持恢复出厂设置"
		};
		return this.transport.factoryReset(deviceId);
	}
	async readBattery(deviceId) {
		if (typeof deviceId !== "string" || !deviceId) return {
			success: false,
			percent: null,
			charging: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.readBattery) return {
			success: false,
			percent: null,
			charging: false,
			message: "当前传输不支持读取电量"
		};
		return this.transport.readBattery(deviceId);
	}
	async readG5PowerInfo(deviceId) {
		if (!deviceId) return {
			success: false,
			supported: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.readG5PowerInfo) return {
			success: false,
			supported: false,
			message: "当前传输不支持读取型号灯区定义"
		};
		return this.transport.readG5PowerInfo(deviceId);
	}
	async readG5Zones(deviceId) {
		if (typeof deviceId !== "string" || !deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.readG5Zones) return {
			success: false,
			message: "当前传输不支持读取独立灯区"
		};
		return this.transport.readG5Zones(deviceId);
	}
	async applyG5Zones(request) {
		if (typeof request?.deviceId !== "string" || !request.deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.applyG5Zones) return {
			success: false,
			message: "当前传输不支持写入独立灯区"
		};
		return this.transport.applyG5Zones(request);
	}
	async recordStart() {
		if (!this.transport.recordStart) return {
			success: false,
			message: "当前传输不支持全局输入录制"
		};
		return this.transport.recordStart();
	}
	async recordStop() {
		if (!this.transport.recordStop) return {
			success: false,
			message: "当前传输不支持全局输入录制"
		};
		return this.transport.recordStop();
	}
	async restoreKeymaps(deviceId) {
		if (typeof deviceId !== "string" || !deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.restoreKeymaps) return {
			success: false,
			message: "当前传输不支持键位恢复"
		};
		return this.transport.restoreKeymaps(deviceId);
	}
	async applyLighting(payload) {
		if (!isLightingApplyRequest(payload)) return {
			success: false,
			message: "无效的灯效请求"
		};
		return this.transport.applyLighting(payload.deviceId, payload.request);
	}
	async applySettings(payload) {
		if (!isSettingsApplyRequest(payload)) return {
			success: false,
			message: "无效的键盘设置请求"
		};
		if (!this.transport.applySettings) return {
			success: false,
			message: "当前传输不支持写入键盘设置"
		};
		return this.transport.applySettings(payload.deviceId, normalizeSettingsConfig(payload.settings), payload.lighting);
	}
	async syncClock(deviceId) {
		if (typeof deviceId !== "string" || !deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.syncClock) return {
			success: false,
			message: "当前传输不支持同步屏幕时间"
		};
		return this.transport.syncClock(deviceId);
	}
	async setWinLock(deviceId, enabled) {
		if (typeof deviceId !== "string" || !deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.setWinLock) return {
			success: false,
			message: "当前传输不支持 Win 键锁定"
		};
		return this.transport.setWinLock(deviceId, Boolean(enabled));
	}
	sendFrame(deviceId, colors) {
		if (!deviceId) return;
		this.transport.sendFrame?.(deviceId, colors);
	}
	stopStream(deviceId) {
		if (!deviceId) return;
		this.transport.stopStream?.(deviceId);
	}
	async streamStatus(deviceId) {
		if (this.transport.streamStatus) return this.transport.streamStatus(deviceId);
		const connection = this.devices.find((item) => item.id === deviceId)?.connection ?? "offline";
		return {
			deviceId,
			connection: connection === "usb" ? "usb" : connection === "wireless" ? "wireless" : "offline",
			streamActive: false,
			framesSent: 0,
			lastStreamError: null
		};
	}
	async musicStart(deviceId, config) {
		if (!deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.musicStart) return {
			success: false,
			message: "当前传输不支持音乐律动"
		};
		return this.transport.musicStart(deviceId, config);
	}
	async musicStop(deviceId) {
		if (!deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.musicStop) return {
			success: true,
			message: "已停止音乐律动"
		};
		return this.transport.musicStop(deviceId);
	}
	async musicStatus(deviceId) {
		if (this.transport.musicStatus) return this.transport.musicStatus(deviceId);
		return {
			deviceId,
			engine: "mock",
			running: false,
			patternId: "",
			framesRendered: 0,
			frameVersion: 0,
			frame: {},
			silent: false,
			audioActive: false,
			audioLevel: 0,
			audioPeak: 0,
			audioBass: 0,
			audioMid: 0,
			lastError: null
		};
	}
	async gifStart(deviceId, config, data) {
		if (!deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.gifStart) return {
			success: false,
			message: "当前传输不支持 GIF 灯效"
		};
		return this.transport.gifStart(deviceId, config, data);
	}
	async gifUpdate(deviceId, config, seekFrame) {
		if (!deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.gifUpdate) return {
			success: true,
			message: "已更新 GIF 灯效参数"
		};
		return this.transport.gifUpdate(deviceId, config, seekFrame);
	}
	async gifStop(deviceId) {
		if (!deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!this.transport.gifStop) return {
			success: true,
			message: "已停止 GIF 灯效"
		};
		return this.transport.gifStop(deviceId);
	}
	async gifStatus(deviceId) {
		if (this.transport.gifStatus) return this.transport.gifStatus(deviceId);
		return {
			deviceId,
			engine: "mock",
			running: false,
			gifId: "",
			frameIndex: 0,
			frameCount: 0,
			framesRendered: 0,
			frameVersion: 0,
			frame: {},
			lastError: null
		};
	}
	async sendScreen(deviceId, frames, intervalMs) {
		if (!deviceId) return {
			success: false,
			message: "无效的设备 ID"
		};
		if (!Array.isArray(frames) || frames.length === 0) return {
			success: false,
			message: "没有可下发的屏幕帧"
		};
		if (!this.transport.sendScreen) return {
			success: false,
			message: "当前传输不支持屏幕下发"
		};
		const safeInterval = Math.max(20, Math.min(2e3, Math.round(Number(intervalMs) || 100)));
		return this.transport.sendScreen(deviceId, frames.slice(0, 40), safeInterval);
	}
	subscribe(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	onScreenProgress(listener) {
		this.screenProgressListeners.add(listener);
		return () => {
			this.screenProgressListeners.delete(listener);
		};
	}
	onInputCaptured(listener) {
		this.inputCapturedListeners.add(listener);
		return () => {
			this.inputCapturedListeners.delete(listener);
		};
	}
	async dispose() {
		this.unsubscribeTransport?.();
		this.unsubscribeScreenProgress?.();
		this.unsubscribeInputCaptured?.();
		this.listeners.clear();
		this.screenProgressListeners.clear();
		this.inputCapturedListeners.clear();
		await this.transport.dispose();
	}
	publish(devices) {
		this.devices = devices;
		const snapshot = this.snapshot();
		for (const listener of this.listeners) listener(snapshot);
	}
	snapshot() {
		return this.devices.map((device) => ({
			...device,
			capabilities: [...device.capabilities]
		}));
	}
};
function isConfigApplyRequest(value) {
	if (typeof value !== "object" || value === null) return false;
	const payload = value;
	if (typeof payload.deviceId !== "string" || payload.deviceId.length === 0) return false;
	if (typeof payload.config !== "object" || payload.config === null) return false;
	return true;
}
function isSettingsApplyRequest(value) {
	if (typeof value !== "object" || value === null) return false;
	const payload = value;
	if (typeof payload.deviceId !== "string" || payload.deviceId.length === 0) return false;
	if (typeof payload.settings !== "object" || payload.settings === null) return false;
	if (typeof payload.lighting !== "object" || payload.lighting === null) return false;
	return true;
}
function isLightingApplyRequest(value) {
	if (typeof value !== "object" || value === null) return false;
	const payload = value;
	if (typeof payload.deviceId !== "string" || payload.deviceId.length === 0) return false;
	if (typeof payload.request !== "object" || payload.request === null) return false;
	return [
		"static",
		"perkey",
		"off"
	].includes(payload.request.mode);
}
function isKeymapApplyRequest(value) {
	if (typeof value !== "object" || value === null) return false;
	const payload = value;
	if (typeof payload.deviceId !== "string" || payload.deviceId.length === 0) return false;
	if (typeof payload.layer !== "number" || payload.layer < 0 || payload.layer > 3) return false;
	if (!Array.isArray(payload.bindings)) return false;
	if (!Array.isArray(payload.macros)) return false;
	return true;
}
// module-src/kit/main/gif-service.ts
var MAX_GIF_IMPORT_BYTES = 33554432;
/** Sample files bundled by older builds; removed from existing libraries on startup. */
var DEFAULT_LEGACY_SAMPLE_FILES = [
	"3月8视频87.gif",
	"75.gif",
	"霹雳无敌灯效全键通用.gif"
];
function clamp(value, min, max) {
	return Math.min(max, Math.max(min, value));
}
function makeId(fileName, salt) {
	return `gif-${(0, node_crypto.createHash)("sha1").update(`${fileName}:${salt}`).digest("hex").slice(0, 12)}`;
}
function safeName(fileName) {
	return (0, node_path.basename)(fileName).replace(/[\\/:*?"<>|]/g, "_");
}
/** A stored GIF entry must point to a plain .gif basename inside the library directory. */
function isSafeGifFileName(fileName) {
	return typeof fileName === "string" && fileName.length > 0 && fileName.length <= 255 && !/[\\/]/.test(fileName) && fileName !== "." && fileName !== ".." && (0, node_path.basename)(fileName) === fileName && (0, node_path.extname)(fileName).toLowerCase() === ".gif";
}
function gifLibraryLockState() {
	const key = Symbol.for("twoinhub.gif-library-lock-v1");
	const host = globalThis;
	if (!host[key]) host[key] = { chains: /* @__PURE__ */ new Map() };
	return host[key];
}
/**
* Main-process GIF library + decoder/aligner service.
* All GIF parsing/composition/alignment stays here; the renderer only receives
* prepared LED frames and renders/interacts with them.
*/
var GifService = class {
	libraryDir;
	sampleDir;
	legacyLibraryDirs;
	entries = null;
	preparedCache = /* @__PURE__ */ new Map();
	worker = null;
	workerSeq = 0;
	workerWaiters = /* @__PURE__ */ new Map();
	importsDir;
	legacySampleFiles;
	constructor(libraryDir, sampleDir, legacyLibraryDirs = [], legacySampleFiles = DEFAULT_LEGACY_SAMPLE_FILES) {
		this.libraryDir = libraryDir;
		this.sampleDir = sampleDir;
		this.legacyLibraryDirs = legacyLibraryDirs;
		this.legacySampleFiles = new Set(legacySampleFiles);
		this.importsDir = (0, node_path.join)((0, node_path.dirname)(libraryDir), "imports");
	}
	/**
	* Merge GIFs that older builds kept inside a model-scoped folder into the
	* shared library. Existing entries/files win; only missing ones are copied.
	*/
	async mergeLegacyLibraries(entries) {
		let changed = false;
		for (const legacyDir of this.legacyLibraryDirs) {
			if (!legacyDir || (0, node_path.resolve)(legacyDir) === (0, node_path.resolve)(this.libraryDir)) continue;
			let legacyEntries = [];
			try {
				const raw = await (0, node_fs_promises.readFile)((0, node_path.join)(legacyDir, "index.json"), "utf8");
				const parsed = JSON.parse(raw);
				if (!Array.isArray(parsed)) continue;
				legacyEntries = parsed.filter((item) => typeof item === "object" && item !== null && typeof item.id === "string" && typeof item.fileName === "string" && isSafeGifFileName(item.fileName));
			} catch {
				continue;
			}
			for (const legacy of legacyEntries) {
				if (entries.some((item) => item.id === legacy.id || item.fileName === legacy.fileName)) continue;
				const source = (0, node_path.join)(legacyDir, legacy.fileName);
				if (!(0, node_fs.existsSync)(source)) continue;
				let fileName = safeName(legacy.fileName);
				if ((0, node_fs.existsSync)((0, node_path.join)(this.libraryDir, fileName))) {
					const base = (0, node_path.basename)(fileName, (0, node_path.extname)(fileName));
					const ext = (0, node_path.extname)(fileName);
					let counter = 2;
					while ((0, node_fs.existsSync)((0, node_path.join)(this.libraryDir, fileName))) {
						fileName = safeName(`${base} (${counter})${ext}`);
						counter += 1;
					}
				}
				try {
					await (0, node_fs_promises.copyFile)(source, (0, node_path.join)(this.libraryDir, fileName));
				} catch {
					continue;
				}
				entries.push({
					...legacy,
					fileName
				});
				changed = true;
			}
		}
		return changed;
	}
	ensureWorker() {
		if (this.worker) return this.worker;
		const workerPath = (0, node_path.join)(__dirname, "gif-worker.cjs");
		const worker = new node_worker_threads.Worker(workerPath);
		worker.on("message", (message) => {
			const waiter = this.workerWaiters.get(message.id);
			if (!waiter || waiter.worker !== worker) return;
			this.workerWaiters.delete(message.id);
			if (message.ok) waiter.resolve({
				prepared: message.prepared,
				meta: message.meta
			});
			else waiter.reject(new Error(message.error || "GIF 解码失败"));
		});
		const failWorker = (error) => {
			if (this.worker === worker) this.worker = null;
			for (const [id, waiter] of [...this.workerWaiters]) {
				if (waiter.worker !== worker) continue;
				this.workerWaiters.delete(id);
				waiter.reject(error);
			}
		};
		worker.on("error", (error) => failWorker(error));
		worker.on("exit", () => failWorker(/* @__PURE__ */ new Error("GIF 解码线程已退出")));
		this.worker = worker;
		return worker;
	}
	runWorkerPrepare(filePath, gifId, gifName, options) {
		const worker = this.ensureWorker();
		const id = ++this.workerSeq;
		return new Promise((resolvePromise, reject) => {
			this.workerWaiters.set(id, {
				worker,
				resolve: resolvePromise,
				reject
			});
			worker.postMessage({
				id,
				type: "prepare",
				filePath,
				gifId,
				gifName,
				options
			});
		});
	}
	runWorkerDecode(filePath) {
		const worker = this.ensureWorker();
		const id = ++this.workerSeq;
		return new Promise((resolvePromise, reject) => {
			this.workerWaiters.set(id, {
				worker,
				resolve: resolvePromise,
				reject
			});
			worker.postMessage({
				id,
				type: "decode",
				filePath
			});
		});
	}
	/**
	* The GIF library index is shared by every keyboard module backend (each bundles its
	* own copy of this service in the same Electron main process). Serialize all index
	* read-modify-write sections through a process-wide lock keyed by library directory.
	*/
	withLibraryLock(job) {
		const state = gifLibraryLockState();
		const key = (0, node_path.resolve)(this.libraryDir);
		const run = (state.chains.get(key) ?? Promise.resolve()).then(job, job);
		const next = run.then(() => void 0, () => void 0);
		state.chains.set(key, next);
		return run;
	}
	dispose() {
		if (this.worker) {
			this.worker.terminate();
			this.worker = null;
		}
		for (const waiter of this.workerWaiters.values()) waiter.reject(/* @__PURE__ */ new Error("GIF 服务已关闭"));
		this.workerWaiters.clear();
	}
	get indexPath() {
		return (0, node_path.join)(this.libraryDir, "index.json");
	}
	async init() {
		return this.withLibraryLock(() => this.initLocked());
	}
	async initLocked() {
		await (0, node_fs_promises.mkdir)(this.libraryDir, { recursive: true });
		await (0, node_fs_promises.mkdir)(this.importsDir, { recursive: true });
		const entries = await this.loadEntries();
		let changed = false;
		for (let i = entries.length - 1; i >= 0; i -= 1) {
			const entry = entries[i];
			if (!this.legacySampleFiles.has(entry.fileName)) continue;
			entries.splice(i, 1);
			changed = true;
			try {
				await (0, node_fs_promises.unlink)((0, node_path.join)(this.libraryDir, entry.fileName));
			} catch {}
		}
		try {
			await (0, node_fs_promises.mkdir)(this.sampleDir, { recursive: true });
			const samples = (await (0, node_fs_promises.readdir)(this.sampleDir)).filter((f) => /\.gif$/i.test(f));
			for (const file of samples) {
				const fileName = safeName(file);
				const source = (0, node_path.join)(this.sampleDir, file);
				const target = (0, node_path.join)(this.libraryDir, fileName);
				let needsCopy = !(0, node_fs.existsSync)(target);
				if (!needsCopy) try {
					const [bundled, existing] = await Promise.all([(0, node_fs_promises.readFile)(source), (0, node_fs_promises.readFile)(target)]);
					if (!bundled.equals(existing)) needsCopy = true;
				} catch {
					needsCopy = true;
				}
				if (needsCopy) await (0, node_fs_promises.copyFile)(source, target);
				let entry = entries.find((item) => item.fileName === fileName);
				if (!entry) {
					entry = {
						id: makeId(file, "sample"),
						name: (0, node_path.basename)(file, (0, node_path.extname)(file)),
						fileName,
						addedAt: (/* @__PURE__ */ new Date()).toISOString()
					};
					entries.push(entry);
					changed = true;
				}
			}
		} catch {}
		if (await this.mergeLegacyLibraries(entries)) changed = true;
		if (changed) await this.saveEntries();
	}
	async list() {
		return this.withLibraryLock(async () => {
			return (await this.loadEntries()).map((entry) => this.toItem(entry));
		});
	}
	async importFromDialog() {
		await (0, node_fs_promises.mkdir)(this.importsDir, { recursive: true });
		const result = await electron.dialog.showOpenDialog({
			title: "选择 GIF 灯效文件",
			defaultPath: this.importsDir,
			filters: [{
				name: "GIF 文件",
				extensions: ["gif"]
			}],
			properties: ["openFile"]
		});
		if (result.canceled || result.filePaths.length === 0) return null;
		return this.importPath(result.filePaths[0]);
	}
	async importPath(sourcePath) {
		return this.withLibraryLock(() => this.importPathLocked(sourcePath));
	}
	async importPathLocked(sourcePath) {
		if (!sourcePath || typeof sourcePath !== "string") throw new Error("无效的 GIF 路径");
		const full = (0, node_path.resolve)(sourcePath);
		let info;
		try {
			info = await (0, node_fs_promises.stat)(full);
		} catch {
			throw new Error("GIF 文件不存在或无法读取");
		}
		if (!info.isFile()) throw new Error("选择的路径不是文件");
		if ((0, node_path.extname)(full).toLowerCase() !== ".gif") throw new Error("仅支持导入 .gif 文件");
		if (info.size > MAX_GIF_IMPORT_BYTES) throw new Error("GIF 文件超过 32 MB，请压缩后再导入");
		const buffer = await (0, node_fs_promises.readFile)(full);
		const decodedMeta = (await this.runWorkerDecode(full)).meta;
		if (!decodedMeta || decodedMeta.frameCount === 0) throw new Error("GIF 中没有可解码的帧");
		await (0, node_fs_promises.mkdir)(this.libraryDir, { recursive: true });
		const entries = await this.loadEntries();
		const base = (0, node_path.basename)(full, (0, node_path.extname)(full));
		const id = makeId((0, node_path.basename)(full), String(buffer.length) + ":" + buffer.subarray(0, 4096).toString("hex"));
		let entry = entries.find((item) => item.id === id);
		if (!entry) {
			const ext = (0, node_path.extname)(full);
			let fileName = safeName((0, node_path.basename)(full));
			let counter = 2;
			while ((0, node_fs.existsSync)((0, node_path.join)(this.libraryDir, fileName))) {
				fileName = safeName(`${base} (${counter})${ext}`);
				counter++;
			}
			const target = (0, node_path.join)(this.libraryDir, fileName);
			try {
				await (0, node_fs_promises.copyFile)(full, target);
			} catch {
				throw new Error("无法将 GIF 复制到素材库");
			}
			entry = {
				id,
				name: base,
				fileName,
				addedAt: (/* @__PURE__ */ new Date()).toISOString()
			};
			entries.push(entry);
		}
		entry.frameCount = decodedMeta.frameCount;
		entry.width = decodedMeta.width;
		entry.height = decodedMeta.height;
		entry.totalDurationMs = decodedMeta.totalDurationMs;
		await this.saveEntries();
		return this.toItem(entry);
	}
	async remove(gifId) {
		return this.withLibraryLock(() => this.removeLocked(gifId));
	}
	async removeLocked(gifId) {
		const entries = await this.loadEntries();
		const index = entries.findIndex((item) => item.id === gifId);
		if (index >= 0) {
			const [removed] = entries.splice(index, 1);
			if (!isSafeGifFileName(removed.fileName)) throw new Error("GIF 素材文件名无效");
			const target = (0, node_path.join)(this.libraryDir, removed.fileName);
			try {
				await (0, node_fs_promises.unlink)(target);
			} catch {}
			await this.saveEntries();
			for (const key of [...this.preparedCache.keys()]) if (key.startsWith(`${gifId}|`)) this.preparedCache.delete(key);
		}
		return entries.map((entry) => this.toItem(entry));
	}
	async rename(gifId, name) {
		return this.withLibraryLock(() => this.renameLocked(gifId, name));
	}
	async renameLocked(gifId, name) {
		const trimmed = typeof name === "string" ? name.trim() : "";
		if (!trimmed) throw new Error("名称不能为空");
		if (trimmed.length > 60) throw new Error("名称不能超过 60 个字符");
		const entries = await this.loadEntries();
		const entry = entries.find((item) => item.id === gifId);
		if (!entry) throw new Error("GIF 素材不存在");
		entry.name = trimmed;
		await this.saveEntries();
		return entries.map((item) => this.toItem(item));
	}
	async prepare(request) {
		return this.withLibraryLock(() => this.prepareLocked(request));
	}
	async prepareLocked(request) {
		if (!request || typeof request.gifId !== "string") throw new Error("无效的 GIF 请求");
		const entry = (await this.loadEntries()).find((item) => item.id === request.gifId);
		if (!entry) throw new Error("GIF 素材不存在");
		if (!isSafeGifFileName(entry.fileName)) throw new Error("GIF 素材文件名无效");
		const model = typeof request.model === "string" ? request.model : void 0;
		const options = {
			alignMode: request.alignMode === "fill" || request.alignMode === "manual" ? request.alignMode : "auto",
			numpad: request.numpad === "skip" || request.numpad === "keep" ? request.numpad : "auto",
			offsetX: clamp(Number(request.offsetX) || 0, -1.5, 1.5),
			offsetRows: clamp(Math.round(Number(request.offsetRows) || 0), -3, 3),
			scaleX: clamp(Number(request.scaleX) || 1, .5, 1.5),
			...model ? { model } : {}
		};
		const cacheKey = `${entry.id}|${options.alignMode}|${options.numpad}|${options.offsetX.toFixed(2)}|${options.offsetRows}|${options.scaleX.toFixed(3)}|${model ?? ""}`;
		const cached = this.preparedCache.get(cacheKey);
		if (cached) return cached;
		let result;
		try {
			result = await this.runWorkerPrepare((0, node_path.join)(this.libraryDir, entry.fileName), entry.id, entry.name, options);
		} catch (error) {
			throw new Error(`GIF 解码失败：${error instanceof Error ? error.message : String(error)}`);
		}
		const prepared = result.prepared;
		if (!prepared || prepared.frameCount === 0) throw new Error("GIF 未能映射到任何按键");
		this.preparedCache.set(cacheKey, prepared);
		while (this.preparedCache.size > 8) {
			const oldest = this.preparedCache.keys().next().value;
			if (oldest === void 0) break;
			this.preparedCache.delete(oldest);
		}
		const meta = result.meta;
		if (meta && (entry.frameCount !== meta.frameCount || entry.width !== meta.width || entry.height !== meta.height)) {
			entry.frameCount = meta.frameCount;
			entry.width = meta.width;
			entry.height = meta.height;
			entry.totalDurationMs = meta.totalDurationMs;
			await this.saveEntries();
		}
		return prepared;
	}
	async loadEntries() {
		try {
			const raw = await (0, node_fs_promises.readFile)(this.indexPath, "utf8");
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) {
				this.entries = parsed.filter((item) => typeof item === "object" && item !== null && typeof item.id === "string" && typeof item.fileName === "string" && isSafeGifFileName(item.fileName));
				return this.entries;
			}
		} catch {}
		this.entries = [];
		return this.entries;
	}
	async saveEntries() {
		if (!this.entries) return;
		await (0, node_fs_promises.mkdir)(this.libraryDir, { recursive: true });
		const tmp = (0, node_path.join)(this.libraryDir, `.index-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`);
		try {
			await (0, node_fs_promises.writeFile)(tmp, JSON.stringify(this.entries, null, 2), "utf8");
			await (0, node_fs_promises.rename)(tmp, this.indexPath);
		} catch (error) {
			await (0, node_fs_promises.unlink)(tmp).catch(() => void 0);
			throw error;
		}
	}
	toItem(entry) {
		return {
			id: entry.id,
			name: entry.name,
			fileName: entry.fileName,
			addedAt: entry.addedAt,
			frameCount: entry.frameCount ?? null,
			width: entry.width ?? null,
			height: entry.height ?? null,
			totalDurationMs: entry.totalDurationMs ?? null
		};
	}
};
// module-src/keyboard-s99/src/data/s99RemapOptions.ts
/** 设备全部 142 个改键选项（含基础键），供 mock 编解码对齐设备值。 */
var S99_ALL_OPTIONS = [
	{
		id: "s99-opt-0",
		category: "keyboard",
		target: "FN",
		label: "Fn",
		hint: "输入 Fn 修饰键",
		value: [
			160,
			1,
			0
		]
	},
	{
		id: "s99-opt-1",
		category: "command",
		target: "电源",
		label: "电源",
		hint: "模拟键盘电源键",
		value: [
			64,
			1,
			0
		]
	},
	{
		id: "s99-opt-2",
		category: "command",
		target: "唤醒",
		label: "唤醒",
		hint: "从睡眠中唤醒系统",
		value: [
			64,
			2,
			0
		]
	},
	{
		id: "s99-opt-3",
		category: "command",
		target: "睡眠",
		label: "睡眠",
		hint: "让系统进入睡眠",
		value: [
			64,
			4,
			0
		]
	},
	{
		id: "s99-opt-4",
		category: "mouse",
		target: "鼠标左键",
		label: "鼠标左键",
		hint: "触发一次鼠标左键单击",
		value: [
			16,
			1,
			0
		]
	},
	{
		id: "s99-opt-5",
		category: "mouse",
		target: "鼠标右键",
		label: "鼠标右键",
		hint: "触发一次鼠标右键单击",
		value: [
			16,
			2,
			0
		]
	},
	{
		id: "s99-opt-6",
		category: "mouse",
		target: "鼠标中键",
		label: "鼠标中键",
		hint: "触发鼠标中键单击",
		value: [
			16,
			4,
			0
		]
	},
	{
		id: "s99-opt-7",
		category: "mouse",
		target: "后退",
		label: "后退",
		hint: "触发鼠标后退键",
		value: [
			16,
			8,
			0
		]
	},
	{
		id: "s99-opt-8",
		category: "mouse",
		target: "前进",
		label: "前进",
		hint: "触发鼠标前进键",
		value: [
			16,
			16,
			0
		]
	},
	{
		id: "s99-opt-9",
		category: "media",
		target: "播放器",
		label: "播放器",
		hint: "打开系统默认媒体播放器",
		value: [
			48,
			131,
			1
		]
	},
	{
		id: "s99-opt-10",
		category: "media",
		target: "停止播放",
		label: "停止播放",
		hint: "停止媒体播放",
		value: [
			48,
			183,
			0
		]
	},
	{
		id: "s99-opt-11",
		category: "media",
		target: "播放/暂停",
		label: "播放/暂停",
		hint: "切换媒体播放与暂停",
		value: [
			48,
			205,
			0
		]
	},
	{
		id: "s99-opt-12",
		category: "media",
		target: "上一曲",
		label: "上一曲",
		hint: "切换到上一曲",
		value: [
			48,
			182,
			0
		]
	},
	{
		id: "s99-opt-13",
		category: "media",
		target: "下一曲",
		label: "下一曲",
		hint: "切换到下一曲",
		value: [
			48,
			181,
			0
		]
	},
	{
		id: "s99-opt-14",
		category: "media",
		target: "静音",
		label: "静音",
		hint: "开启或关闭系统静音",
		value: [
			48,
			226,
			0
		]
	},
	{
		id: "s99-opt-15",
		category: "media",
		target: "音量-",
		label: "音量-",
		hint: "降低系统音量",
		value: [
			48,
			234,
			0
		]
	},
	{
		id: "s99-opt-16",
		category: "media",
		target: "音量+",
		label: "音量+",
		hint: "提高系统音量",
		value: [
			48,
			233,
			0
		]
	},
	{
		id: "s99-opt-17",
		category: "media",
		target: "邮件",
		label: "邮件",
		hint: "打开系统默认邮件应用",
		value: [
			48,
			138,
			1
		]
	},
	{
		id: "s99-opt-18",
		category: "media",
		target: "主页",
		label: "主页",
		hint: "打开默认浏览器主页",
		value: [
			48,
			35,
			2
		]
	},
	{
		id: "s99-opt-19",
		category: "media",
		target: "搜索",
		label: "搜索",
		hint: "打开系统网页搜索",
		value: [
			48,
			33,
			2
		]
	},
	{
		id: "s99-opt-20",
		category: "media",
		target: "刷新",
		label: "刷新",
		hint: "刷新当前网页",
		value: [
			48,
			39,
			2
		]
	},
	{
		id: "s99-opt-21",
		category: "media",
		target: "收藏夹",
		label: "收藏夹",
		hint: "打开浏览器收藏夹",
		value: [
			48,
			42,
			2
		]
	},
	{
		id: "s99-opt-22",
		category: "media",
		target: "网页停止",
		label: "网页停止",
		hint: "停止加载当前网页",
		value: [
			48,
			38,
			2
		]
	},
	{
		id: "s99-opt-23",
		category: "media",
		target: "网页后退",
		label: "网页后退",
		hint: "返回浏览器上一页",
		value: [
			48,
			37,
			2
		]
	},
	{
		id: "s99-opt-24",
		category: "media",
		target: "网页前进",
		label: "网页前进",
		hint: "前进到浏览器下一页",
		value: [
			48,
			36,
			2
		]
	},
	{
		id: "s99-opt-25",
		category: "media",
		target: "计算器",
		label: "计算器",
		hint: "打开系统计算器",
		value: [
			48,
			146,
			1
		]
	},
	{
		id: "s99-opt-26",
		category: "media",
		target: "我的电脑",
		label: "我的电脑",
		hint: "打开此电脑 / 我的电脑",
		value: [
			48,
			148,
			1
		]
	},
	{
		id: "s99-opt-27",
		category: "command",
		target: "office-enabled",
		label: "开启",
		hint: "发送办公“开启”键",
		value: [
			32,
			16,
			18
		]
	},
	{
		id: "s99-opt-28",
		category: "command",
		target: "office-new",
		label: "新建",
		hint: "发送办公“新建”键",
		value: [
			32,
			16,
			17
		]
	},
	{
		id: "s99-opt-29",
		category: "command",
		target: "office-restore",
		label: "还原",
		hint: "发送办公“还原”键",
		value: [
			32,
			16,
			29
		]
	},
	{
		id: "s99-opt-30",
		category: "command",
		target: "office-save",
		label: "保存",
		hint: "发送办公“保存”键",
		value: [
			32,
			16,
			22
		]
	},
	{
		id: "s99-opt-31",
		category: "command",
		target: "office-copy",
		label: "复制",
		hint: "发送办公“复制”键",
		value: [
			32,
			16,
			6
		]
	},
	{
		id: "s99-opt-32",
		category: "command",
		target: "office-cut",
		label: "剪切",
		hint: "发送办公“剪切”键",
		value: [
			32,
			16,
			27
		]
	},
	{
		id: "s99-opt-33",
		category: "command",
		target: "office-paste",
		label: "粘贴",
		hint: "发送办公“粘贴”键",
		value: [
			32,
			16,
			25
		]
	},
	{
		id: "s99-opt-34",
		category: "command",
		target: "office-search",
		label: "搜索",
		hint: "发送办公“搜索”键",
		value: [
			32,
			16,
			9
		]
	},
	{
		id: "s99-opt-35",
		category: "command",
		target: "office-select-all",
		label: "全选",
		hint: "发送办公“全选”键",
		value: [
			32,
			16,
			4
		]
	},
	{
		id: "s99-opt-36",
		category: "command",
		target: "office-zoom-out",
		label: "缩小",
		hint: "发送办公“缩小”键",
		value: [
			32,
			16,
			45
		]
	},
	{
		id: "s99-opt-37",
		category: "command",
		target: "office-zoom-in",
		label: "放大",
		hint: "发送办公“放大”键",
		value: [
			32,
			16,
			46
		]
	},
	{
		id: "s99-opt-38",
		category: "keyboard",
		target: "F1",
		label: "F1",
		hint: "指派 F1",
		value: [
			32,
			0,
			58
		]
	},
	{
		id: "s99-opt-39",
		category: "keyboard",
		target: "F2",
		label: "F2",
		hint: "指派 F2",
		value: [
			32,
			0,
			59
		]
	},
	{
		id: "s99-opt-40",
		category: "keyboard",
		target: "F3",
		label: "F3",
		hint: "指派 F3",
		value: [
			32,
			0,
			60
		]
	},
	{
		id: "s99-opt-41",
		category: "keyboard",
		target: "F4",
		label: "F4",
		hint: "指派 F4",
		value: [
			32,
			0,
			61
		]
	},
	{
		id: "s99-opt-42",
		category: "keyboard",
		target: "F5",
		label: "F5",
		hint: "指派 F5",
		value: [
			32,
			0,
			62
		]
	},
	{
		id: "s99-opt-43",
		category: "keyboard",
		target: "F6",
		label: "F6",
		hint: "指派 F6",
		value: [
			32,
			0,
			63
		]
	},
	{
		id: "s99-opt-44",
		category: "keyboard",
		target: "F7",
		label: "F7",
		hint: "指派 F7",
		value: [
			32,
			0,
			64
		]
	},
	{
		id: "s99-opt-45",
		category: "keyboard",
		target: "F8",
		label: "F8",
		hint: "指派 F8",
		value: [
			32,
			0,
			65
		]
	},
	{
		id: "s99-opt-46",
		category: "keyboard",
		target: "F9",
		label: "F9",
		hint: "指派 F9",
		value: [
			32,
			0,
			66
		]
	},
	{
		id: "s99-opt-47",
		category: "keyboard",
		target: "F10",
		label: "F10",
		hint: "指派 F10",
		value: [
			32,
			0,
			67
		]
	},
	{
		id: "s99-opt-48",
		category: "keyboard",
		target: "F11",
		label: "F11",
		hint: "指派 F11",
		value: [
			32,
			0,
			68
		]
	},
	{
		id: "s99-opt-49",
		category: "keyboard",
		target: "F12",
		label: "F12",
		hint: "指派 F12",
		value: [
			32,
			0,
			69
		]
	},
	{
		id: "s99-opt-50",
		category: "keyboard",
		target: "1",
		label: "1",
		hint: "指派 1",
		value: [
			32,
			0,
			30
		]
	},
	{
		id: "s99-opt-51",
		category: "keyboard",
		target: "2",
		label: "2",
		hint: "指派 2",
		value: [
			32,
			0,
			31
		]
	},
	{
		id: "s99-opt-52",
		category: "keyboard",
		target: "3",
		label: "3",
		hint: "指派 3",
		value: [
			32,
			0,
			32
		]
	},
	{
		id: "s99-opt-53",
		category: "keyboard",
		target: "4",
		label: "4",
		hint: "指派 4",
		value: [
			32,
			0,
			33
		]
	},
	{
		id: "s99-opt-54",
		category: "keyboard",
		target: "5",
		label: "5",
		hint: "指派 5",
		value: [
			32,
			0,
			34
		]
	},
	{
		id: "s99-opt-55",
		category: "keyboard",
		target: "6",
		label: "6",
		hint: "指派 6",
		value: [
			32,
			0,
			35
		]
	},
	{
		id: "s99-opt-56",
		category: "keyboard",
		target: "7",
		label: "7",
		hint: "指派 7",
		value: [
			32,
			0,
			36
		]
	},
	{
		id: "s99-opt-57",
		category: "keyboard",
		target: "8",
		label: "8",
		hint: "指派 8",
		value: [
			32,
			0,
			37
		]
	},
	{
		id: "s99-opt-58",
		category: "keyboard",
		target: "9",
		label: "9",
		hint: "指派 9",
		value: [
			32,
			0,
			38
		]
	},
	{
		id: "s99-opt-59",
		category: "keyboard",
		target: "0",
		label: "0",
		hint: "指派 0",
		value: [
			32,
			0,
			39
		]
	},
	{
		id: "s99-opt-60",
		category: "keyboard",
		target: "A",
		label: "A",
		hint: "指派 A",
		value: [
			32,
			0,
			4
		]
	},
	{
		id: "s99-opt-61",
		category: "keyboard",
		target: "B",
		label: "B",
		hint: "指派 B",
		value: [
			32,
			0,
			5
		]
	},
	{
		id: "s99-opt-62",
		category: "keyboard",
		target: "C",
		label: "C",
		hint: "指派 C",
		value: [
			32,
			0,
			6
		]
	},
	{
		id: "s99-opt-63",
		category: "keyboard",
		target: "D",
		label: "D",
		hint: "指派 D",
		value: [
			32,
			0,
			7
		]
	},
	{
		id: "s99-opt-64",
		category: "keyboard",
		target: "E",
		label: "E",
		hint: "指派 E",
		value: [
			32,
			0,
			8
		]
	},
	{
		id: "s99-opt-65",
		category: "keyboard",
		target: "F",
		label: "F",
		hint: "指派 F",
		value: [
			32,
			0,
			9
		]
	},
	{
		id: "s99-opt-66",
		category: "keyboard",
		target: "G",
		label: "G",
		hint: "指派 G",
		value: [
			32,
			0,
			10
		]
	},
	{
		id: "s99-opt-67",
		category: "keyboard",
		target: "H",
		label: "H",
		hint: "指派 H",
		value: [
			32,
			0,
			11
		]
	},
	{
		id: "s99-opt-68",
		category: "keyboard",
		target: "I",
		label: "I",
		hint: "指派 I",
		value: [
			32,
			0,
			12
		]
	},
	{
		id: "s99-opt-69",
		category: "keyboard",
		target: "J",
		label: "J",
		hint: "指派 J",
		value: [
			32,
			0,
			13
		]
	},
	{
		id: "s99-opt-70",
		category: "keyboard",
		target: "K",
		label: "K",
		hint: "指派 K",
		value: [
			32,
			0,
			14
		]
	},
	{
		id: "s99-opt-71",
		category: "keyboard",
		target: "L",
		label: "L",
		hint: "指派 L",
		value: [
			32,
			0,
			15
		]
	},
	{
		id: "s99-opt-72",
		category: "keyboard",
		target: "M",
		label: "M",
		hint: "指派 M",
		value: [
			32,
			0,
			16
		]
	},
	{
		id: "s99-opt-73",
		category: "keyboard",
		target: "N",
		label: "N",
		hint: "指派 N",
		value: [
			32,
			0,
			17
		]
	},
	{
		id: "s99-opt-74",
		category: "keyboard",
		target: "O",
		label: "O",
		hint: "指派 O",
		value: [
			32,
			0,
			18
		]
	},
	{
		id: "s99-opt-75",
		category: "keyboard",
		target: "P",
		label: "P",
		hint: "指派 P",
		value: [
			32,
			0,
			19
		]
	},
	{
		id: "s99-opt-76",
		category: "keyboard",
		target: "Q",
		label: "Q",
		hint: "指派 Q",
		value: [
			32,
			0,
			20
		]
	},
	{
		id: "s99-opt-77",
		category: "keyboard",
		target: "R",
		label: "R",
		hint: "指派 R",
		value: [
			32,
			0,
			21
		]
	},
	{
		id: "s99-opt-78",
		category: "keyboard",
		target: "S",
		label: "S",
		hint: "指派 S",
		value: [
			32,
			0,
			22
		]
	},
	{
		id: "s99-opt-79",
		category: "keyboard",
		target: "T",
		label: "T",
		hint: "指派 T",
		value: [
			32,
			0,
			23
		]
	},
	{
		id: "s99-opt-80",
		category: "keyboard",
		target: "U",
		label: "U",
		hint: "指派 U",
		value: [
			32,
			0,
			24
		]
	},
	{
		id: "s99-opt-81",
		category: "keyboard",
		target: "V",
		label: "V",
		hint: "指派 V",
		value: [
			32,
			0,
			25
		]
	},
	{
		id: "s99-opt-82",
		category: "keyboard",
		target: "W",
		label: "W",
		hint: "指派 W",
		value: [
			32,
			0,
			26
		]
	},
	{
		id: "s99-opt-83",
		category: "keyboard",
		target: "X",
		label: "X",
		hint: "指派 X",
		value: [
			32,
			0,
			27
		]
	},
	{
		id: "s99-opt-84",
		category: "keyboard",
		target: "Y",
		label: "Y",
		hint: "指派 Y",
		value: [
			32,
			0,
			28
		]
	},
	{
		id: "s99-opt-85",
		category: "keyboard",
		target: "Z",
		label: "Z",
		hint: "指派 Z",
		value: [
			32,
			0,
			29
		]
	},
	{
		id: "s99-opt-86",
		category: "keyboard",
		target: "`",
		label: "`",
		hint: "指派 `",
		value: [
			32,
			0,
			53
		]
	},
	{
		id: "s99-opt-87",
		category: "keyboard",
		target: "-",
		label: "-",
		hint: "指派 -",
		value: [
			32,
			0,
			45
		]
	},
	{
		id: "s99-opt-88",
		category: "keyboard",
		target: "=",
		label: "=",
		hint: "指派 =",
		value: [
			32,
			0,
			46
		]
	},
	{
		id: "s99-opt-89",
		category: "keyboard",
		target: "[",
		label: "[",
		hint: "指派 [",
		value: [
			32,
			0,
			47
		]
	},
	{
		id: "s99-opt-90",
		category: "keyboard",
		target: "]",
		label: "]",
		hint: "指派 ]",
		value: [
			32,
			0,
			48
		]
	},
	{
		id: "s99-opt-91",
		category: "keyboard",
		target: "\\",
		label: "\\",
		hint: "指派 \\",
		value: [
			32,
			0,
			49
		]
	},
	{
		id: "s99-opt-92",
		category: "keyboard",
		target: ";",
		label: ";",
		hint: "指派 ;",
		value: [
			32,
			0,
			51
		]
	},
	{
		id: "s99-opt-93",
		category: "keyboard",
		target: "'",
		label: "'",
		hint: "指派 '",
		value: [
			32,
			0,
			52
		]
	},
	{
		id: "s99-opt-94",
		category: "keyboard",
		target: ",",
		label: ",",
		hint: "指派 ,",
		value: [
			32,
			0,
			54
		]
	},
	{
		id: "s99-opt-95",
		category: "keyboard",
		target: ".",
		label: ".",
		hint: "指派 .",
		value: [
			32,
			0,
			55
		]
	},
	{
		id: "s99-opt-96",
		category: "keyboard",
		target: "/",
		label: "/",
		hint: "指派 /",
		value: [
			32,
			0,
			56
		]
	},
	{
		id: "s99-opt-97",
		category: "keyboard",
		target: "Esc",
		label: "Esc",
		hint: "指派 Esc",
		value: [
			32,
			0,
			41
		]
	},
	{
		id: "s99-opt-98",
		category: "keyboard",
		target: "Backspace",
		label: "Backspace",
		hint: "指派 Backspace",
		value: [
			32,
			0,
			42
		]
	},
	{
		id: "s99-opt-99",
		category: "keyboard",
		target: "Tab",
		label: "Tab",
		hint: "指派 Tab",
		value: [
			32,
			0,
			43
		]
	},
	{
		id: "s99-opt-100",
		category: "keyboard",
		target: "CapsLock",
		label: "CapsLock",
		hint: "指派 CapsLock",
		value: [
			32,
			0,
			57
		]
	},
	{
		id: "s99-opt-101",
		category: "keyboard",
		target: "Enter",
		label: "Enter",
		hint: "指派 Enter",
		value: [
			32,
			0,
			40
		]
	},
	{
		id: "s99-opt-102",
		category: "keyboard",
		target: "LShift",
		label: "LShift",
		hint: "指派 LShift",
		value: [
			32,
			2,
			0
		]
	},
	{
		id: "s99-opt-103",
		category: "keyboard",
		target: "RShift",
		label: "RShift",
		hint: "指派 RShift",
		value: [
			32,
			32,
			0
		]
	},
	{
		id: "s99-opt-104",
		category: "keyboard",
		target: "LCtrl",
		label: "LCtrl",
		hint: "指派 LCtrl",
		value: [
			32,
			1,
			0
		]
	},
	{
		id: "s99-opt-105",
		category: "keyboard",
		target: "LAlt",
		label: "LAlt",
		hint: "指派 LAlt",
		value: [
			32,
			4,
			0
		]
	},
	{
		id: "s99-opt-106",
		category: "keyboard",
		target: "LWin",
		label: "LWin",
		hint: "指派 LWin",
		value: [
			32,
			8,
			0
		]
	},
	{
		id: "s99-opt-107",
		category: "keyboard",
		target: "Space",
		label: "Space",
		hint: "指派 Space",
		value: [
			32,
			0,
			44
		]
	},
	{
		id: "s99-opt-108",
		category: "keyboard",
		target: "RAlt",
		label: "RAlt",
		hint: "指派 RAlt",
		value: [
			32,
			64,
			0
		]
	},
	{
		id: "s99-opt-109",
		category: "keyboard",
		target: "RWin",
		label: "RWin",
		hint: "指派 RWin",
		value: [
			32,
			128,
			0
		]
	},
	{
		id: "s99-opt-110",
		category: "keyboard",
		target: "App",
		label: "App",
		hint: "指派 App",
		value: [
			32,
			0,
			101
		]
	},
	{
		id: "s99-opt-111",
		category: "keyboard",
		target: "RCtrl",
		label: "RCtrl",
		hint: "指派 RCtrl",
		value: [
			32,
			16,
			0
		]
	},
	{
		id: "s99-opt-112",
		category: "keyboard",
		target: "Print",
		label: "Print",
		hint: "指派 Print",
		value: [
			32,
			0,
			70
		]
	},
	{
		id: "s99-opt-113",
		category: "keyboard",
		target: "ScrollLk",
		label: "ScrollLk",
		hint: "指派 ScrollLk",
		value: [
			32,
			0,
			71
		]
	},
	{
		id: "s99-opt-114",
		category: "keyboard",
		target: "Pause",
		label: "Pause",
		hint: "指派 Pause",
		value: [
			32,
			0,
			72
		]
	},
	{
		id: "s99-opt-115",
		category: "keyboard",
		target: "Insert",
		label: "Insert",
		hint: "指派 Insert",
		value: [
			32,
			0,
			73
		]
	},
	{
		id: "s99-opt-116",
		category: "keyboard",
		target: "Delete",
		label: "Delete",
		hint: "指派 Delete",
		value: [
			32,
			0,
			76
		]
	},
	{
		id: "s99-opt-117",
		category: "keyboard",
		target: "Home",
		label: "Home",
		hint: "指派 Home",
		value: [
			32,
			0,
			74
		]
	},
	{
		id: "s99-opt-118",
		category: "keyboard",
		target: "End",
		label: "End",
		hint: "指派 End",
		value: [
			32,
			0,
			77
		]
	},
	{
		id: "s99-opt-119",
		category: "keyboard",
		target: "PgUp",
		label: "PgUp",
		hint: "指派 PgUp",
		value: [
			32,
			0,
			75
		]
	},
	{
		id: "s99-opt-120",
		category: "keyboard",
		target: "PgDn",
		label: "PgDn",
		hint: "指派 PgDn",
		value: [
			32,
			0,
			78
		]
	},
	{
		id: "s99-opt-121",
		category: "keyboard",
		target: "Left",
		label: "Left",
		hint: "指派 Left",
		value: [
			32,
			0,
			80
		]
	},
	{
		id: "s99-opt-122",
		category: "keyboard",
		target: "Right",
		label: "Right",
		hint: "指派 Right",
		value: [
			32,
			0,
			79
		]
	},
	{
		id: "s99-opt-123",
		category: "keyboard",
		target: "Up",
		label: "Up",
		hint: "指派 Up",
		value: [
			32,
			0,
			82
		]
	},
	{
		id: "s99-opt-124",
		category: "keyboard",
		target: "Down",
		label: "Down",
		hint: "指派 Down",
		value: [
			32,
			0,
			81
		]
	},
	{
		id: "s99-opt-125",
		category: "keyboard",
		target: "NumLock",
		label: "NumLock",
		hint: "指派 NumLock",
		value: [
			32,
			0,
			83
		]
	},
	{
		id: "s99-opt-126",
		category: "keyboard",
		target: "Num /",
		label: "Num /",
		hint: "指派 Num /",
		value: [
			32,
			0,
			84
		]
	},
	{
		id: "s99-opt-127",
		category: "keyboard",
		target: "Num *",
		label: "Num *",
		hint: "指派 Num *",
		value: [
			32,
			0,
			85
		]
	},
	{
		id: "s99-opt-128",
		category: "keyboard",
		target: "Num -",
		label: "Num -",
		hint: "指派 Num -",
		value: [
			32,
			0,
			86
		]
	},
	{
		id: "s99-opt-129",
		category: "keyboard",
		target: "Num +",
		label: "Num +",
		hint: "指派 Num +",
		value: [
			32,
			0,
			87
		]
	},
	{
		id: "s99-opt-130",
		category: "keyboard",
		target: "Num .",
		label: "Num .",
		hint: "指派 Num .",
		value: [
			32,
			0,
			99
		]
	},
	{
		id: "s99-opt-131",
		category: "keyboard",
		target: "Num Enter",
		label: "Num Enter",
		hint: "指派 Num Enter",
		value: [
			32,
			0,
			88
		]
	},
	{
		id: "s99-opt-132",
		category: "keyboard",
		target: "Num1",
		label: "Num1",
		hint: "指派 Num1",
		value: [
			32,
			0,
			89
		]
	},
	{
		id: "s99-opt-133",
		category: "keyboard",
		target: "Num2",
		label: "Num2",
		hint: "指派 Num2",
		value: [
			32,
			0,
			90
		]
	},
	{
		id: "s99-opt-134",
		category: "keyboard",
		target: "Num3",
		label: "Num3",
		hint: "指派 Num3",
		value: [
			32,
			0,
			91
		]
	},
	{
		id: "s99-opt-135",
		category: "keyboard",
		target: "Num4",
		label: "Num4",
		hint: "指派 Num4",
		value: [
			32,
			0,
			92
		]
	},
	{
		id: "s99-opt-136",
		category: "keyboard",
		target: "Num5",
		label: "Num5",
		hint: "指派 Num5",
		value: [
			32,
			0,
			93
		]
	},
	{
		id: "s99-opt-137",
		category: "keyboard",
		target: "Num6",
		label: "Num6",
		hint: "指派 Num6",
		value: [
			32,
			0,
			94
		]
	},
	{
		id: "s99-opt-138",
		category: "keyboard",
		target: "Num7",
		label: "Num7",
		hint: "指派 Num7",
		value: [
			32,
			0,
			95
		]
	},
	{
		id: "s99-opt-139",
		category: "keyboard",
		target: "Num8",
		label: "Num8",
		hint: "指派 Num8",
		value: [
			32,
			0,
			96
		]
	},
	{
		id: "s99-opt-140",
		category: "keyboard",
		target: "Num9",
		label: "Num9",
		hint: "指派 Num9",
		value: [
			32,
			0,
			97
		]
	},
	{
		id: "s99-opt-141",
		category: "keyboard",
		target: "Num0",
		label: "Num0",
		hint: "指派 Num0",
		value: [
			32,
			0,
			98
		]
	}
];
/** 目标名（含旧版别名）→ 设备 3 字节键值，供写入键盘时附带精确 value。 */
var S99_REMAP_VALUE_BY_TARGET = {
	"FN": [
		160,
		1,
		0
	],
	"电源": [
		64,
		1,
		0
	],
	"唤醒": [
		64,
		2,
		0
	],
	"睡眠": [
		64,
		4,
		0
	],
	"鼠标左键": [
		16,
		1,
		0
	],
	"鼠标右键": [
		16,
		2,
		0
	],
	"鼠标中键": [
		16,
		4,
		0
	],
	"后退": [
		16,
		8,
		0
	],
	"前进": [
		16,
		16,
		0
	],
	"播放器": [
		48,
		131,
		1
	],
	"停止播放": [
		48,
		183,
		0
	],
	"播放/暂停": [
		48,
		205,
		0
	],
	"上一曲": [
		48,
		182,
		0
	],
	"下一曲": [
		48,
		181,
		0
	],
	"静音": [
		48,
		226,
		0
	],
	"音量-": [
		48,
		234,
		0
	],
	"音量+": [
		48,
		233,
		0
	],
	"邮件": [
		48,
		138,
		1
	],
	"主页": [
		48,
		35,
		2
	],
	"搜索": [
		48,
		33,
		2
	],
	"刷新": [
		48,
		39,
		2
	],
	"收藏夹": [
		48,
		42,
		2
	],
	"网页停止": [
		48,
		38,
		2
	],
	"网页后退": [
		48,
		37,
		2
	],
	"网页前进": [
		48,
		36,
		2
	],
	"计算器": [
		48,
		146,
		1
	],
	"我的电脑": [
		48,
		148,
		1
	],
	"office-enabled": [
		32,
		16,
		18
	],
	"office-new": [
		32,
		16,
		17
	],
	"office-restore": [
		32,
		16,
		29
	],
	"office-save": [
		32,
		16,
		22
	],
	"office-copy": [
		32,
		16,
		6
	],
	"office-cut": [
		32,
		16,
		27
	],
	"office-paste": [
		32,
		16,
		25
	],
	"office-search": [
		32,
		16,
		9
	],
	"office-select-all": [
		32,
		16,
		4
	],
	"office-zoom-out": [
		32,
		16,
		45
	],
	"office-zoom-in": [
		32,
		16,
		46
	],
	"F1": [
		32,
		0,
		58
	],
	"F2": [
		32,
		0,
		59
	],
	"F3": [
		32,
		0,
		60
	],
	"F4": [
		32,
		0,
		61
	],
	"F5": [
		32,
		0,
		62
	],
	"F6": [
		32,
		0,
		63
	],
	"F7": [
		32,
		0,
		64
	],
	"F8": [
		32,
		0,
		65
	],
	"F9": [
		32,
		0,
		66
	],
	"F10": [
		32,
		0,
		67
	],
	"F11": [
		32,
		0,
		68
	],
	"F12": [
		32,
		0,
		69
	],
	"1": [
		32,
		0,
		30
	],
	"2": [
		32,
		0,
		31
	],
	"3": [
		32,
		0,
		32
	],
	"4": [
		32,
		0,
		33
	],
	"5": [
		32,
		0,
		34
	],
	"6": [
		32,
		0,
		35
	],
	"7": [
		32,
		0,
		36
	],
	"8": [
		32,
		0,
		37
	],
	"9": [
		32,
		0,
		38
	],
	"0": [
		32,
		0,
		39
	],
	"A": [
		32,
		0,
		4
	],
	"B": [
		32,
		0,
		5
	],
	"C": [
		32,
		0,
		6
	],
	"D": [
		32,
		0,
		7
	],
	"E": [
		32,
		0,
		8
	],
	"F": [
		32,
		0,
		9
	],
	"G": [
		32,
		0,
		10
	],
	"H": [
		32,
		0,
		11
	],
	"I": [
		32,
		0,
		12
	],
	"J": [
		32,
		0,
		13
	],
	"K": [
		32,
		0,
		14
	],
	"L": [
		32,
		0,
		15
	],
	"M": [
		32,
		0,
		16
	],
	"N": [
		32,
		0,
		17
	],
	"O": [
		32,
		0,
		18
	],
	"P": [
		32,
		0,
		19
	],
	"Q": [
		32,
		0,
		20
	],
	"R": [
		32,
		0,
		21
	],
	"S": [
		32,
		0,
		22
	],
	"T": [
		32,
		0,
		23
	],
	"U": [
		32,
		0,
		24
	],
	"V": [
		32,
		0,
		25
	],
	"W": [
		32,
		0,
		26
	],
	"X": [
		32,
		0,
		27
	],
	"Y": [
		32,
		0,
		28
	],
	"Z": [
		32,
		0,
		29
	],
	"`": [
		32,
		0,
		53
	],
	"-": [
		32,
		0,
		45
	],
	"=": [
		32,
		0,
		46
	],
	"[": [
		32,
		0,
		47
	],
	"]": [
		32,
		0,
		48
	],
	"\\": [
		32,
		0,
		49
	],
	";": [
		32,
		0,
		51
	],
	"'": [
		32,
		0,
		52
	],
	",": [
		32,
		0,
		54
	],
	".": [
		32,
		0,
		55
	],
	"/": [
		32,
		0,
		56
	],
	"Esc": [
		32,
		0,
		41
	],
	"Backspace": [
		32,
		0,
		42
	],
	"Tab": [
		32,
		0,
		43
	],
	"CapsLock": [
		32,
		0,
		57
	],
	"Enter": [
		32,
		0,
		40
	],
	"LShift": [
		32,
		2,
		0
	],
	"RShift": [
		32,
		32,
		0
	],
	"LCtrl": [
		32,
		1,
		0
	],
	"LAlt": [
		32,
		4,
		0
	],
	"LWin": [
		32,
		8,
		0
	],
	"Space": [
		32,
		0,
		44
	],
	"RAlt": [
		32,
		64,
		0
	],
	"RWin": [
		32,
		128,
		0
	],
	"App": [
		32,
		0,
		101
	],
	"RCtrl": [
		32,
		16,
		0
	],
	"Print": [
		32,
		0,
		70
	],
	"ScrollLk": [
		32,
		0,
		71
	],
	"Pause": [
		32,
		0,
		72
	],
	"Insert": [
		32,
		0,
		73
	],
	"Delete": [
		32,
		0,
		76
	],
	"Home": [
		32,
		0,
		74
	],
	"End": [
		32,
		0,
		77
	],
	"PgUp": [
		32,
		0,
		75
	],
	"PgDn": [
		32,
		0,
		78
	],
	"Left": [
		32,
		0,
		80
	],
	"Right": [
		32,
		0,
		79
	],
	"Up": [
		32,
		0,
		82
	],
	"Down": [
		32,
		0,
		81
	],
	"NumLock": [
		32,
		0,
		83
	],
	"Num /": [
		32,
		0,
		84
	],
	"Num *": [
		32,
		0,
		85
	],
	"Num -": [
		32,
		0,
		86
	],
	"Num +": [
		32,
		0,
		87
	],
	"Num .": [
		32,
		0,
		99
	],
	"Num Enter": [
		32,
		0,
		88
	],
	"Num1": [
		32,
		0,
		89
	],
	"Num2": [
		32,
		0,
		90
	],
	"Num3": [
		32,
		0,
		91
	],
	"Num4": [
		32,
		0,
		92
	],
	"Num5": [
		32,
		0,
		93
	],
	"Num6": [
		32,
		0,
		94
	],
	"Num7": [
		32,
		0,
		95
	],
	"Num8": [
		32,
		0,
		96
	],
	"Num9": [
		32,
		0,
		97
	],
	"Num0": [
		32,
		0,
		98
	],
	"停止": [
		48,
		183,
		0
	],
	"上一首": [
		48,
		182,
		0
	],
	"下一首": [
		48,
		181,
		0
	],
	"暂停/播放": [
		48,
		205,
		0
	],
	"邮箱": [
		48,
		138,
		1
	],
	"Back": [
		32,
		0,
		42
	],
	"Del": [
		32,
		0,
		76
	],
	"Ins": [
		32,
		0,
		73
	],
	"CapsLk": [
		32,
		0,
		57
	],
	"ScrLk": [
		32,
		0,
		71
	],
	"NumLk": [
		32,
		0,
		83
	],
	"Num*": [
		32,
		0,
		85
	],
	"Num-": [
		32,
		0,
		86
	],
	"Num+": [
		32,
		0,
		87
	],
	"Num/": [
		32,
		0,
		84
	],
	"Num.": [
		32,
		0,
		99
	],
	"Print Screen": [
		32,
		0,
		70
	],
	"Scroll Lock": [
		32,
		0,
		71
	],
	"Menu": [
		32,
		0,
		101
	],
	"Left Shift": [
		32,
		2,
		0
	],
	"Right Shift": [
		32,
		32,
		0
	],
	"Left Ctrl": [
		32,
		1,
		0
	],
	"Right Ctrl": [
		32,
		16,
		0
	],
	"Left Alt": [
		32,
		4,
		0
	],
	"Right Alt": [
		32,
		64,
		0
	],
	"Left Win": [
		32,
		8,
		0
	],
	"Right Win": [
		32,
		128,
		0
	],
	"Num enter": [
		32,
		0,
		88
	],
	"NumEnter": [
		32,
		0,
		88
	]
};
// module-src/keyboard-s99/shared/macro-file.ts
var OFFICIAL_MODIFIER_BY_BIT = {
	1: "LCtrl",
	2: "LShift",
	4: "LAlt",
	8: "LWin",
	16: "RCtrl",
	32: "RShift",
	64: "RAlt",
	128: "RWin"
};
var OFFICIAL_MOUSE_BY_MASK = {
	1: "左键",
	2: "右键",
	4: "中键",
	8: "后退",
	16: "前进"
};
function officialKeyName(type, value, deviceType) {
	if (deviceType === 2 || type === 1) {
		const key = OFFICIAL_MOUSE_BY_MASK[value & 255];
		return key ? {
			key,
			isMouse: true
		} : null;
	}
	if (type === 9) {
		const key = OFFICIAL_MODIFIER_BY_BIT[value & 255];
		return key ? {
			key,
			isMouse: false
		} : null;
	}
	const option = S99_ALL_OPTIONS.find((item) => item.value[0] === 32 && item.value[1] === 0 && item.value[2] === (value & 255));
	return option ? {
		key: option.target,
		isMouse: false
	} : null;
}
function officialMacroEntries(raw) {
	const content = raw.content;
	if (!Array.isArray(content)) return [];
	const entries = [];
	for (const rawEntry of content) {
		if (typeof rawEntry !== "object" || rawEntry === null) continue;
		const event = rawEntry;
		const mapped = officialKeyName(typeof event.type === "number" ? event.type : 10, typeof event.value === "number" ? event.value : 0, typeof event.deviceType === "number" ? event.deviceType : 1);
		if (!mapped) continue;
		const delayRaw = typeof event.delay === "number" && Number.isFinite(event.delay) ? event.delay : 0;
		entries.push({
			key: mapped.key,
			delayMs: Math.max(0, Math.min(65530, Math.round(delayRaw))),
			isDown: event.keyStatus !== 0,
			isMouse: mapped.isMouse
		});
	}
	return entries;
}
function officialMacroPlayMode(raw) {
	const mode = Number(raw);
	if (mode === 1) return 2;
	if (mode === 3) return 4;
	return 1;
}
/**
* Normalize macro files from the current export shape or legacy exports:
* - current: { version: 1, macros: [{ id?, name?, playMode, count, entries: [{ key, isDown, isMouse, delayMs }] }] }
* - array of macro objects with lower-case or legacy PascalCase fields
*/
function normalizeMacroFile(value) {
	let list = [];
	if (Array.isArray(value)) list = value;
	else if (typeof value === "object" && value !== null) {
		const holder = value;
		if (Array.isArray(holder.macros)) list = holder.macros;
		else if (Array.isArray(holder.content) || "mode" in holder) list = [value];
	}
	const result = [];
	for (const raw of list) {
		if (typeof raw !== "object" || raw === null) continue;
		const item = raw;
		const idRaw = item.id ?? item.slot;
		let id;
		if (typeof idRaw === "string") {
			const upper = idRaw.trim().toUpperCase();
			if (/^M([1-9]|1[0-6])$/.test(upper)) id = upper;
		}
		const nameRaw = item.name ?? item.Name;
		let name = typeof nameRaw === "string" ? nameRaw.trim().slice(0, 16) : "";
		if (!id && name && /^M([1-9]|1[0-6])$/i.test(name)) {
			id = name.toUpperCase();
			name = "";
		}
		const playRaw = item.playMode ?? item.LoopMode;
		const playMode = playRaw === 2 || playRaw === 4 ? playRaw : playRaw === 1 ? 1 : Array.isArray(item.content) ? officialMacroPlayMode(item.mode) : 1;
		const countRaw = item.count ?? item.RepeatCount ?? (Array.isArray(item.content) ? item.num : void 0);
		const count = Math.max(1, Math.min(255, Math.round(typeof countRaw === "number" && Number.isFinite(countRaw) ? countRaw : 1)));
		const entriesRaw = item.entries ?? item.Entries;
		const entries = [];
		if (Array.isArray(entriesRaw)) for (const entryRaw of entriesRaw) {
			if (typeof entryRaw !== "object" || entryRaw === null) continue;
			const entry = entryRaw;
			const keyRaw = entry.key ?? entry.Key;
			const key = typeof keyRaw === "string" ? keyRaw.trim() : "";
			if (!key) continue;
			const delayRaw = entry.delayMs ?? entry.DelayMs;
			const delayMs = Math.max(0, Math.min(6e4, Math.round(typeof delayRaw === "number" && Number.isFinite(delayRaw) ? delayRaw : 0)));
			const downRaw = entry.isDown ?? entry.IsDown;
			const mouseRaw = entry.isMouse ?? entry.IsMouse;
			entries.push({
				key,
				delayMs,
				isDown: typeof downRaw === "boolean" ? downRaw : true,
				isMouse: typeof mouseRaw === "boolean" ? mouseRaw : false
			});
		}
		else if (Array.isArray(item.content)) entries.push(...officialMacroEntries(item));
		const normalized = {
			playMode,
			count,
			entries
		};
		if (id) normalized.id = id;
		if (name) normalized.name = name;
		result.push(normalized);
	}
	return result;
}
/** Build the on-disk export document from the current 16 macro slots. */
function buildMacroFile(macros) {
	return {
		version: 1,
		macros: normalizeMacroFile(macros)
	};
}
// src/shared/module.ts
/** Generic module command names shared by the shell and every keyboard module backend. */
var BACKGROUND_STATE_COMMAND = "lighting.backgroundState";
var BACKGROUND_STOP_COMMAND = "lighting.backgroundStop";
// module-src/kit/main/screen-import.ts
/** 屏幕源位图在导入阶段预缩到 480px 内（2× 目标尺寸）；图层仍保留屏幕外像素，由合成器实时输出 240×135。 */
var MAX_IMPORT_EDGE = 480;
var MAX_SCREEN_IMPORT_BYTES = 33554432;
/** GIF 超过该帧数时必须让用户通过范围窗格截取连续片段。 */
var SCREEN_MAX_GIF_FRAMES = 40;
/** Range picker previews are encoded as small PNG data URLs (max edge 240px). */
var GIF_PREVIEW_MAX_EDGE = 240;
var MIME_BY_EXT = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".bmp": "image/bmp",
	".gif": "image/gif",
	".webp": "image/webp"
};
var CRC_TABLE = (() => {
	const table = /* @__PURE__ */ new Uint32Array(256);
	for (let n = 0; n < 256; n += 1) {
		let c = n;
		for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();
function pngCrc32(buffer) {
	let c = 0xffffffff;
	for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 255] ^ c >>> 8;
	return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length, 0);
	const typeBuffer = Buffer.from(type, "ascii");
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(pngCrc32(Buffer.concat([typeBuffer, data])), 0);
	return Buffer.concat([
		length,
		typeBuffer,
		data,
		crc
	]);
}
/** Minimal RGBA PNG encoder for the GIF range picker previews (Node zlib only). */
function encodeRgbaPng(rgba, width, height) {
	const stride = width * 4;
	const raw = Buffer.alloc((stride + 1) * height);
	for (let y = 0; y < height; y += 1) {
		const rowOffset = y * (stride + 1);
		raw[rowOffset] = 0;
		const start = y * stride;
		raw.set(rgba.subarray(start, start + stride), rowOffset + 1);
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 6;
	ihdr[10] = 0;
	ihdr[11] = 0;
	ihdr[12] = 0;
	const signature = Buffer.from([
		137,
		80,
		78,
		71,
		13,
		10,
		26,
		10
	]);
	return Buffer.concat([
		signature,
		pngChunk("IHDR", ihdr),
		pngChunk("IDAT", (0, node_zlib.deflateSync)(raw, { level: 6 })),
		pngChunk("IEND", Buffer.alloc(0))
	]);
}
/** Resize an RGBA frame with nearest-neighbour sampling and encode a small PNG data URL. */
function makeGifPreviewDataUrl(rgba, width, height) {
	const scale = Math.min(1, GIF_PREVIEW_MAX_EDGE / Math.max(width, height));
	let out = rgba;
	let outW = width;
	let outH = height;
	if (scale < 1) {
		outW = Math.max(1, Math.round(width * scale));
		outH = Math.max(1, Math.round(height * scale));
		const resized = new Uint8ClampedArray(outW * outH * 4);
		for (let y = 0; y < outH; y += 1) {
			const sy = Math.min(height - 1, Math.floor(y / scale));
			for (let x = 0; x < outW; x += 1) {
				const sx = Math.min(width - 1, Math.floor(x / scale));
				const si = (sy * width + sx) * 4;
				const di = (y * outW + x) * 4;
				resized[di] = rgba[si];
				resized[di + 1] = rgba[si + 1];
				resized[di + 2] = rgba[si + 2];
				resized[di + 3] = rgba[si + 3];
			}
		}
		out = resized;
	}
	return `data:image/png;base64,${encodeRgbaPng(out, outW, outH).toString("base64")}`;
}
/**
* Pick a screen image / GIF (native dialog, or an explicit path for tests) and
* decode it into renderer-friendly data. GIFs are composed into full-canvas
* RGBA frames by the shared main-process decoder (same disposal handling as GIF lighting).
*
* Test hook: TWOINHUB_SCREEN_PICK_FILE (legacy BECODING_SCREEN_PICK_FILE is also accepted) can hold a ';'-separated queue of paths so
* automated probes can exercise the native "导入图片/GIF" buttons without a dialog.
*/
async function pickScreenImage(forcedPath, gifRange, importsDir) {
	let filePath = forcedPath;
	if (!filePath && !electron.app.isPackaged) {
		const pickEnvKey = {}["TWOINHUB_SCREEN_PICK_FILE"] !== void 0 ? "TWOINHUB_SCREEN_PICK_FILE" : "BECODING_SCREEN_PICK_FILE";
		const queued = {}[pickEnvKey];
		if (queued) {
			const parts = queued.split(";").filter(Boolean);
			filePath = parts.shift();
			if (parts.length > 0) ({})[pickEnvKey] = parts.join(";");
			else delete {}[pickEnvKey];
		}
	}
	if (!filePath) {
		const owner = electron.BrowserWindow.getFocusedWindow() ?? electron.BrowserWindow.getAllWindows()[0];
		const result = await electron.dialog.showOpenDialog(owner, {
			title: "选择屏幕图片或 GIF",
			...importsDir ? { defaultPath: importsDir } : {},
			properties: ["openFile"],
			filters: [{
				name: "图片或 GIF",
				extensions: [
					"png",
					"jpg",
					"jpeg",
					"bmp",
					"gif",
					"webp"
				]
			}]
		});
		if (result.canceled || result.filePaths.length === 0) return null;
		filePath = result.filePaths[0];
	}
	const ext = (0, node_path.extname)(filePath).toLowerCase();
	if (!MIME_BY_EXT[ext]) throw new Error("仅支持导入 PNG / JPG / WebP / BMP / GIF 图片");
	const info = await (0, node_fs_promises.stat)(filePath);
	if (!info.isFile()) throw new Error("选择的路径不是文件");
	if (info.size > MAX_SCREEN_IMPORT_BYTES) throw new Error("图片或 GIF 超过 32 MB，请压缩后再导入");
	const bytes = await (0, node_fs_promises.readFile)(filePath);
	const fileName = (0, node_path.basename)(filePath);
	const baseName = (0, node_path.basename)(filePath, (0, node_path.extname)(filePath));
	if (ext === ".gif") {
		const decoded = require_gif_decoder.decodeGif(new Uint8Array(bytes), MAX_IMPORT_EDGE);
		const totalFrames = decoded.frames.length;
		if (totalFrames === 0) throw new Error("这个 GIF 没有可用的帧");
		if (totalFrames <= SCREEN_MAX_GIF_FRAMES || gifRange) {
			let start = 0;
			let count = Math.min(totalFrames, SCREEN_MAX_GIF_FRAMES);
			if (gifRange) {
				start = Math.max(0, Math.min(totalFrames - 1, Math.floor(Number(gifRange.start) || 0)));
				count = Math.max(1, Math.min(totalFrames - start, Math.min(SCREEN_MAX_GIF_FRAMES, Math.floor(Number(gifRange.count) || 1))));
			}
			const frames = decoded.frames.slice(start, start + count).map((rgba) => ({
				width: decoded.width,
				height: decoded.height,
				rgbaBase64: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength).toString("base64")
			}));
			return {
				fileName,
				baseName,
				filePath,
				isGif: true,
				width: decoded.width,
				height: decoded.height,
				totalFrames,
				frames,
				delaysMs: decoded.delays.slice(start, start + count)
			};
		}
		const previewFrames = decoded.frames.map((frame) => makeGifPreviewDataUrl(frame, decoded.width, decoded.height));
		return {
			fileName,
			baseName,
			filePath,
			isGif: true,
			width: decoded.width,
			height: decoded.height,
			totalFrames,
			rangeRequired: true,
			previewFrames,
			delaysMs: decoded.delays.slice()
		};
	}
	const native = electron.nativeImage.createFromPath(filePath);
	if (!native.isEmpty()) {
		const size = native.getSize();
		return {
			fileName,
			baseName,
			isGif: false,
			dataUrl: `data:image/png;base64,${(size.width > MAX_IMPORT_EDGE || size.height > MAX_IMPORT_EDGE ? size.width >= size.height ? native.resize({
				width: MAX_IMPORT_EDGE,
				quality: "best"
			}) : native.resize({
				height: MAX_IMPORT_EDGE,
				quality: "best"
			}) : native).toPNG().toString("base64")}`
		};
	}
	return {
		fileName,
		baseName,
		isGif: false,
		dataUrl: `data:${MIME_BY_EXT[ext] ?? "image/png"};base64,${bytes.toString("base64")}`
	};
}
// module-src/kit/main/keyboard-commands.ts
function normalizePresets(value, maxLed) {
	if (!Array.isArray(value)) return [];
	const result = [];
	for (const raw of value) {
		if (typeof raw !== "object" || raw === null) continue;
		const item = raw;
		const rawName = item.name ?? item.Name;
		const name = typeof rawName === "string" ? rawName.trim() : "";
		const colorsRaw = item.colors ?? item.Colors;
		if (!name || typeof colorsRaw !== "object" || colorsRaw === null) continue;
		const colors = {};
		for (const [ledText, color] of Object.entries(colorsRaw)) {
			const led = Number(ledText);
			if (!Number.isInteger(led) || led < 0 || led >= maxLed) continue;
			if (typeof color !== "string") continue;
			if (!/^#[0-9a-fA-F]{6}$/.test(color)) continue;
			colors[led] = color.toUpperCase();
		}
		if (Object.keys(colors).length === 0) continue;
		result.push({
			name,
			colors
		});
	}
	return result;
}
function perKeyPresetsPath(dataDir) {
	return (0, node_path.join)(dataDir, "presets", "perkey-presets.json");
}
async function loadPerKeyPresets(dataDir, maxLed) {
	try {
		const raw = await (0, node_fs_promises.readFile)(perKeyPresetsPath(dataDir), "utf8");
		return normalizePresets(JSON.parse(raw), maxLed);
	} catch {
		return [];
	}
}
async function savePerKeyPresets(dataDir, presets, maxLed) {
	const clean = normalizePresets(presets, maxLed);
	const file = perKeyPresetsPath(dataDir);
	await (0, node_fs_promises.mkdir)((0, node_path.dirname)(file), { recursive: true });
	const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
	try {
		await (0, node_fs_promises.writeFile)(temp, JSON.stringify(clean, null, 2), "utf8");
		await (0, node_fs_promises.rename)(temp, file);
	} catch (error) {
		await (0, node_fs_promises.unlink)(temp).catch(() => void 0);
		throw error;
	}
}
async function importPerKeyPresetsDialog(dataDir, maxLed) {
	const importsDir = (0, node_path.join)(dataDir, "imports");
	await (0, node_fs_promises.mkdir)(importsDir, { recursive: true });
	const result = await electron.dialog.showOpenDialog({
		title: "导入配色预设",
		defaultPath: importsDir,
		filters: [{
			name: "2InHub 配色预设 (*.json)",
			extensions: ["json"]
		}],
		properties: ["openFile"]
	});
	if (result.canceled || result.filePaths.length === 0) return null;
	const raw = await (0, node_fs_promises.readFile)(result.filePaths[0], "utf8");
	const parsed = JSON.parse(raw);
	const incoming = normalizePresets(Array.isArray(parsed) ? parsed : [parsed], maxLed);
	if (incoming.length === 0) throw new Error("文件中没有可用的配色预设");
	return incoming;
}
async function exportPerKeyPresetsDialog(dataDir, presets, maxLed) {
	const clean = normalizePresets(presets, maxLed);
	if (clean.length === 0) throw new Error("当前没有可导出的配色预设");
	const exportsDir = (0, node_path.join)(dataDir, "exports");
	await (0, node_fs_promises.mkdir)(exportsDir, { recursive: true });
	const result = await electron.dialog.showSaveDialog({
		title: "导出配色预设",
		defaultPath: (0, node_path.join)(exportsDir, "2inhub-perkey-colors.json"),
		filters: [{
			name: "2InHub 配色预设 (*.json)",
			extensions: ["json"]
		}]
	});
	if (result.canceled || !result.filePath) return null;
	const wpfShape = clean.map((preset) => ({
		Name: preset.name,
		Colors: preset.colors
	}));
	await (0, node_fs_promises.writeFile)(result.filePath, JSON.stringify(wpfShape, null, 2), "utf8");
	return result.filePath;
}
async function exportMacrosDialog(dataDir, macro, macroSlots) {
	if (!macro || typeof macro !== "object") throw new Error("未选择要导出的宏");
	const file = buildMacroFile([macro]);
	if (file.macros.length === 0) throw new Error("未选择要导出的宏");
	const macroIndex = typeof macro.id === "string" && /^M\d+$/.test(macro.id) ? Number(macro.id.slice(1)) : 0;
	const slotId = macroIndex >= 1 && macroIndex <= macroSlots ? macro.id : "macro";
	const safeName = (typeof macro.name === "string" && macro.name.trim() ? macro.name.trim() : slotId).replace(/[<>:"/\\|?*]/g, "-").slice(0, 20) || slotId;
	const exportsDir = (0, node_path.join)(dataDir, "exports");
	await (0, node_fs_promises.mkdir)(exportsDir, { recursive: true });
	const result = await electron.dialog.showSaveDialog({
		title: "导出当前宏",
		defaultPath: (0, node_path.join)(exportsDir, `2inhub-macro-${safeName}.json`),
		filters: [{
			name: "2InHub 宏配置 (*.json)",
			extensions: ["json"]
		}]
	});
	if (result.canceled || !result.filePath) return null;
	await (0, node_fs_promises.writeFile)(result.filePath, JSON.stringify(file, null, 2), "utf8");
	return result.filePath;
}
async function importMacrosDialog(dataDir) {
	const importsDir = (0, node_path.join)(dataDir, "imports");
	await (0, node_fs_promises.mkdir)(importsDir, { recursive: true });
	const result = await electron.dialog.showOpenDialog({
		title: "导入宏",
		defaultPath: importsDir,
		filters: [{
			name: "2InHub 宏配置 (*.json)",
			extensions: ["json"]
		}, {
			name: "所有文件 (*.*)",
			extensions: ["*"]
		}],
		properties: ["openFile"]
	});
	if (result.canceled || result.filePaths.length === 0) return null;
	const raw = await (0, node_fs_promises.readFile)(result.filePaths[0], "utf8");
	const incoming = normalizeMacroFile(JSON.parse(raw));
	if (incoming.length === 0) throw new Error("文件中没有可用的宏");
	return incoming;
}
/**
* Keyboard feature-module command map.
* The driver shell only knows `module.invoke(moduleId, method, ...args)`; all keyboard
* protocol/config/dialog commands live behind this module boundary.
*/
function createKeyboardModuleCommands(deps) {
	const { deviceService, gifService, dataDir } = deps;
	const maxLed = Math.max(1, Math.min(256, deps.ledCount ?? 119));
	const macroSlots = Math.max(1, Math.min(99, deps.macroSlots ?? 15));
	const importsDir = (0, node_path.join)(dataDir, "imports");
	return {
		"home.presentation": async (deviceId) => {
			if (typeof deviceId !== "string" || !deviceId) return { skinIndex: null };
			try {
				return { skinIndex: (await deviceService.readConfig(deviceId)).settings.productColor ?? null };
			} catch {
				return { skinIndex: null };
			}
		},
		"lighting.apply": (payload) => deviceService.applyLighting(payload),
		"lighting.frame": (payload) => {
			const request = payload;
			if (request && typeof request.deviceId === "string" && request.colors && typeof request.colors === "object") deviceService.sendFrame(request.deviceId, request.colors);
		},
		"lighting.streamStop": (deviceId) => {
			if (typeof deviceId === "string") deviceService.stopStream(deviceId);
		},
		"lighting.streamStatus": (deviceId) => deviceService.streamStatus(String(deviceId ?? "")),
		"lighting.musicStart": (payload) => {
			const request = payload;
			if (!request || typeof request.deviceId !== "string" || !request.config) return Promise.resolve({
				success: false,
				message: "无效的音乐律动请求"
			});
			return deviceService.musicStart(request.deviceId, request.config);
		},
		"lighting.musicStop": (deviceId) => {
			if (typeof deviceId !== "string" || !deviceId) return Promise.resolve({
				success: false,
				message: "无效的设备 ID"
			});
			return deviceService.musicStop(deviceId);
		},
		"lighting.musicStatus": (deviceId) => deviceService.musicStatus(typeof deviceId === "string" ? deviceId : ""),
		"lighting.gifStart": (payload) => {
			const request = payload;
			if (!request || typeof request.deviceId !== "string" || !request.config || !request.data || !Array.isArray(request.data.frames) || !Array.isArray(request.data.leds) || !Array.isArray(request.data.delays)) return Promise.resolve({
				success: false,
				message: "无效的 GIF 灯效请求"
			});
			return deviceService.gifStart(request.deviceId, request.config, request.data);
		},
		"lighting.gifUpdate": (payload) => {
			const request = payload;
			if (!request || typeof request.deviceId !== "string" || !request.config) return Promise.resolve({
				success: false,
				message: "无效的 GIF 灯效请求"
			});
			const seekFrame = typeof request.seekFrame === "number" && Number.isFinite(request.seekFrame) ? Math.max(0, Math.round(request.seekFrame)) : void 0;
			return deviceService.gifUpdate(request.deviceId, request.config, seekFrame);
		},
		"lighting.gifStop": (deviceId) => {
			if (typeof deviceId !== "string" || !deviceId) return Promise.resolve({
				success: false,
				message: "无效的设备 ID"
			});
			return deviceService.gifStop(deviceId);
		},
		"lighting.gifStatus": (deviceId) => deviceService.gifStatus(typeof deviceId === "string" ? deviceId : ""),
		[BACKGROUND_STATE_COMMAND]: async (deviceId) => {
			if (typeof deviceId !== "string" || !deviceId) return {
				musicRunning: false,
				gifRunning: false
			};
			const [music, gif] = await Promise.all([deviceService.musicStatus(deviceId).catch(() => null), deviceService.gifStatus(deviceId).catch(() => null)]);
			return {
				musicRunning: Boolean(music?.running),
				gifRunning: Boolean(gif?.running)
			};
		},
		[BACKGROUND_STOP_COMMAND]: async (deviceId) => {
			if (typeof deviceId !== "string" || !deviceId) return {
				success: false,
				message: "无效的设备 ID"
			};
			const [music, gif] = await Promise.all([deviceService.musicStop(deviceId).catch(() => null), deviceService.gifStop(deviceId).catch(() => null)]);
			const ok = Boolean(music?.success || gif?.success);
			return {
				success: ok,
				message: ok ? "已停止后台输出" : music?.message || gif?.message || "停止后台输出失败"
			};
		},
		"screen.pickImage": (filePath, gifRange) => {
			const range = gifRange && typeof gifRange === "object" ? {
				start: Number(gifRange.start) || 0,
				count: Number(gifRange.count) || 40
			} : void 0;
			return pickScreenImage(typeof filePath === "string" && filePath.length > 0 ? filePath : void 0, range, importsDir);
		},
		"screen.send": (payload) => {
			const request = payload;
			if (!request || typeof request.deviceId !== "string" || !Array.isArray(request.frames) || request.frames.some((frame) => typeof frame !== "string")) return Promise.resolve({
				success: false,
				message: "无效的屏幕下发请求"
			});
			return deviceService.sendScreen(request.deviceId, request.frames, Number(request.intervalMs) || 100);
		},
		"config.read": (deviceId) => deviceService.readConfig(String(deviceId ?? "")),
		"config.apply": (payload) => deviceService.applyConfig(payload),
		"config.save": (payload) => deviceService.persistConfig(payload),
		"settings.apply": (payload) => deviceService.applySettings(payload),
		"settings.syncClock": (deviceId) => deviceService.syncClock(String(deviceId ?? "")),
		"settings.setWinLock": (deviceId, enabled) => deviceService.setWinLock(String(deviceId ?? ""), Boolean(enabled)),
		"settings.factoryReset": (deviceId) => deviceService.factoryReset(String(deviceId ?? "")),
		"device.readBattery": (deviceId) => deviceService.readBattery(String(deviceId ?? "")),
		"device.g5PowerInfo": (deviceId) => deviceService.readG5PowerInfo(String(deviceId ?? "")),
		"lighting.g5ZonesRead": (deviceId) => deviceService.readG5Zones(String(deviceId ?? "")),
		"lighting.g5ZonesApply": (payload) => deviceService.applyG5Zones(payload),
		"keymap.apply": (payload) => deviceService.applyKeymap(payload),
		"keymap.read": (deviceId, layers) => deviceService.readKeymap(String(deviceId ?? ""), layers),
		"keymap.restoreLayer": (deviceId, layer) => deviceService.restoreKeymapLayer(String(deviceId ?? ""), Number(layer) || 0),
		"keymap.restoreAll": (deviceId) => deviceService.restoreKeymaps(String(deviceId ?? "")),
		"input.recordStart": () => deviceService.recordStart(),
		"input.recordStop": () => deviceService.recordStop(),
		"gif.list": () => gifService.list(),
		"gif.import": () => gifService.importFromDialog(),
		"gif.importPath": (filePath) => gifService.importPath(String(filePath ?? "")),
		"gif.prepare": (request) => gifService.prepare(request),
		"gif.remove": (gifId) => gifService.remove(String(gifId ?? "")),
		"gif.rename": (gifId, name) => gifService.rename(String(gifId ?? ""), String(name ?? "")),
		"perkey.listPresets": () => loadPerKeyPresets(dataDir, maxLed),
		"perkey.savePresets": (presets) => savePerKeyPresets(dataDir, presets, maxLed),
		"perkey.importDialog": () => importPerKeyPresetsDialog(dataDir, maxLed),
		"perkey.exportDialog": (presets) => exportPerKeyPresetsDialog(dataDir, presets, maxLed),
		"macro.exportDialog": (macro) => exportMacrosDialog(dataDir, macro, macroSlots),
		"macro.importDialog": () => importMacrosDialog(dataDir)
	};
}
// src/shared/profiles.ts
/** Module event emitted after its config library changed (rename / remove / overwrite). */
var PROFILE_CHANGED_EVENT = "profiles.changed";
// module-src/kit/main/profile-library.ts
function normalizeProfileLibraryDoc(value) {
	if (typeof value !== "object" || value === null) return {
		version: 1,
		models: {}
	};
	const raw = value;
	const models = {};
	if (typeof raw.models === "object" && raw.models !== null) for (const [key, entry] of Object.entries(raw.models)) models[key] = { configs: Array.isArray(entry?.configs) ? entry.configs.filter((item) => !!item && typeof item.id === "string" && typeof item.name === "string") : [] };
	return {
		version: 1,
		models
	};
}
var tempSeq = 0;
async function writeAtomic(file, data) {
	await (0, node_fs_promises.mkdir)((0, node_path.dirname)(file), { recursive: true });
	const temp = `${file}.${process.pid}.${Date.now()}.${++tempSeq}.tmp`;
	try {
		await (0, node_fs_promises.writeFile)(temp, data, "utf8");
		await (0, node_fs_promises.rename)(temp, file);
	} catch (error) {
		await (0, node_fs_promises.unlink)(temp).catch(() => void 0);
		throw error;
	}
}
/** Per-model keyboard config library stored next to `device-config.json`. */
var KeyboardProfileLibrary = class {
	file;
	doc = {
		version: 1,
		models: {}
	};
	queue = Promise.resolve();
	constructor(dataDir) {
		this.file = (0, node_path.join)(dataDir, "profiles.json");
	}
	async load() {
		try {
			const raw = await (0, node_fs_promises.readFile)(this.file, "utf8");
			this.doc = normalizeProfileLibraryDoc(JSON.parse(raw));
		} catch {
			this.doc = {
				version: 1,
				models: {}
			};
		}
	}
	/** Deep copy of the whole library (for backup export). */
	exportDoc() {
		return JSON.parse(JSON.stringify(this.doc));
	}
	/** Replace the whole library (import); caller passes an already normalized doc. */
	async replaceDoc(doc) {
		const previous = this.doc;
		this.doc = doc;
		try {
			await this.persist();
		} catch (error) {
			if (this.doc === doc) this.doc = previous;
			throw error;
		}
	}
	configs(modelKey) {
		return this.doc.models[modelKey]?.configs ?? [];
	}
	async setConfigs(modelKey, configs) {
		const previous = this.doc;
		const next = {
			version: 1,
			models: {
				...this.doc.models,
				[modelKey]: { configs }
			}
		};
		this.doc = next;
		try {
			await this.persist();
		} catch (error) {
			if (this.doc === next) this.doc = previous;
			throw error;
		}
	}
	persist() {
		const snapshot = JSON.stringify(this.doc, null, 2);
		const write = this.queue.then(() => writeAtomic(this.file, snapshot));
		this.queue = write.catch(() => void 0);
		return write;
	}
};
// module-src/kit/main/profile-commands.ts
var LAYERS = [
	"default",
	"fn1",
	"fn2",
	"tap"
];
var LAYER_INDEX = {
	default: 0,
	fn1: 1,
	fn2: 2,
	tap: 3
};
/**
* Builds a keyId -> firmware key label resolver from a model's shared layout table
* (`[raw, x, y, w, h, led]` slots, same order as keyIds `k0..`). The numpad Enter keeps
* its own `Num Enter` label because the main Enter shares the raw name `Enter`.
*/
function layoutKeyLabelResolver(slots) {
	return (keyId) => {
		const slot = slots[Number(keyId.replace(/^k/, ""))];
		if (!slot) return null;
		const raw = slot[0];
		return raw === "Enter" && slot[1] > 15 ? "Num Enter" : raw;
	};
}
function serializeLayer(profile, layer, resolveKeyLabel) {
	if (!profile) return [];
	const map = profile.layers?.[layer] ?? {};
	const out = [];
	for (const [key, binding] of Object.entries(map)) {
		if (!binding) continue;
		const keyLabel = resolveKeyLabel(key);
		if (!keyLabel) continue;
		out.push({
			key,
			keyLabel,
			category: binding.category,
			target: binding.target,
			label: binding.label,
			...binding.macroTrigger ? {
				playMode: binding.macroTrigger.playMode,
				count: binding.macroTrigger.count
			} : {}
		});
	}
	return out;
}
function activeProfile(remap) {
	if (!remap || !Array.isArray(remap.profiles) || remap.profiles.length === 0) return void 0;
	return remap.profiles.find((item) => item.id === remap.activeProfileId) ?? remap.profiles[0];
}
function pickTierConfig(current, snapshot, tier) {
	const basics = tier === "basic";
	const lighting = basics ? {
		...current.lighting,
		mode: "basic",
		basic: snapshot.lighting?.basic ?? current.lighting.basic
	} : snapshot.lighting ?? current.lighting;
	const settings = basics ? {
		...current.settings,
		winLock: snapshot.settings?.winLock ?? current.settings.winLock,
		debounce: snapshot.settings?.debounce ?? current.settings.debounce
	} : snapshot.settings ?? current.settings;
	return {
		remap: snapshot.remap ?? current.remap,
		macros: snapshot.macros ?? current.macros,
		lighting,
		settings,
		screen: current.screen
	};
}
function createKeyboardProfileCommands(options) {
	const { deviceService, models, emit } = options;
	const library = new KeyboardProfileLibrary(options.dataDir);
	let loadPromise = null;
	const ensureLoaded = () => loadPromise ??= library.load();
	let commandQueue = Promise.resolve();
	const serialize = (task) => {
		const run = commandQueue.then(task, task);
		commandQueue = run.then(() => void 0, () => void 0);
		return run;
	};
	const meta = (record) => ({
		id: record.id,
		name: record.name,
		capturedAt: record.capturedAt
	});
	const emitChanged = (modelKey, configs) => {
		emit(PROFILE_CHANGED_EVENT, {
			modelKey,
			configs: configs.map(meta)
		});
	};
	const nextName = (configs) => {
		const used = new Set(configs.map((item) => item.name));
		for (let index = 1; index < 100; index++) {
			const candidate = `配置${index}`;
			if (!used.has(candidate)) return candidate;
		}
		return `配置${configs.length + 1}`;
	};
	const modelByKey = (modelKey) => {
		const all = models();
		return all.find((item) => item.modelKey === modelKey) ?? all[0];
	};
	const modelForConfig = (modelKey, configId) => {
		const all = models();
		if (typeof modelKey === "string" && modelKey) {
			const direct = all.find((item) => item.modelKey === modelKey);
			if (direct) return direct;
		}
		return all.find((item) => library.configs(item.modelKey).some((config) => config.id === configId)) ?? all[0];
	};
	const pickDevice = async (model, explicit) => {
		const all = await deviceService.list();
		const scoped = model.matchesDevice ? all.filter(model.matchesDevice) : all;
		if (typeof explicit === "string" && explicit) return scoped.find((item) => item.id === explicit) ?? null;
		return scoped.find((item) => item.connected) ?? scoped[0] ?? null;
	};
	const capturePayload = async (deviceId) => {
		const config = await deviceService.readConfig(deviceId);
		return {
			remap: config.remap,
			macros: config.macros,
			lighting: config.lighting,
			settings: config.settings
		};
	};
	const handlers = {
		"profiles.list": async () => {
			await ensureLoaded();
			const devices = await deviceService.list();
			const out = [];
			for (const model of models()) {
				const scoped = model.matchesDevice ? devices.filter(model.matchesDevice) : devices;
				let configs = library.configs(model.modelKey);
				if (configs.length === 0) {
					const device = scoped.find((item) => item.connected);
					if (device) try {
						const record = {
							id: `${model.modelKey}-default`,
							name: "配置1",
							capturedAt: Date.now(),
							payload: await capturePayload(device.id)
						};
						await library.setConfigs(model.modelKey, [record]);
						configs = [record];
					} catch {}
				}
				out.push({
					moduleId: "",
					modelKey: model.modelKey,
					modelName: model.modelName,
					kind: "keyboard",
					connected: scoped.some((device) => device.connected),
					configs: configs.map(meta)
				});
			}
			return out;
		},
		"profiles.capture": async (payload) => {
			await ensureLoaded();
			const body = payload ?? {};
			const model = modelByKey(body.modelKey);
			const device = await pickDevice(model, body.deviceId);
			if (!device) throw new Error("键盘未连接");
			const existing = library.configs(model.modelKey);
			const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 24) : nextName(existing);
			const record = {
				id: `${model.modelKey}-${Date.now().toString(36)}`,
				name,
				capturedAt: Date.now(),
				payload: await capturePayload(device.id)
			};
			const next = [...existing, record];
			await library.setConfigs(model.modelKey, next);
			emitChanged(model.modelKey, next);
			return {
				config: meta(record),
				configs: next.map(meta)
			};
		},
		"profiles.overwrite": async (payload) => {
			await ensureLoaded();
			const body = payload ?? {};
			const model = modelForConfig(body.modelKey, body.configId);
			const existing = library.configs(model.modelKey);
			const target = existing.find((item) => item.id === body.configId);
			if (!target) throw new Error("配置不存在");
			const device = await pickDevice(model, body.deviceId);
			if (!device) throw new Error("键盘未连接");
			const captured = await capturePayload(device.id);
			const merged = existing.map((item) => item.id === target.id ? {
				...item,
				capturedAt: Date.now(),
				payload: captured
			} : item);
			await library.setConfigs(model.modelKey, merged);
			emitChanged(model.modelKey, merged);
			return {
				config: meta(merged.find((item) => item.id === target.id)),
				configs: merged.map(meta)
			};
		},
		"profiles.rename": async (payload) => {
			await ensureLoaded();
			const body = payload ?? {};
			const name = typeof body.name === "string" ? body.name.trim().slice(0, 24) : "";
			if (!name) throw new Error("名称不能为空");
			const model = modelForConfig(body.modelKey, body.configId);
			const existing = library.configs(model.modelKey);
			if (!existing.some((item) => item.id === body.configId)) throw new Error("配置不存在");
			const next = existing.map((item) => item.id === body.configId ? {
				...item,
				name
			} : item);
			await library.setConfigs(model.modelKey, next);
			emitChanged(model.modelKey, next);
			return { configs: next.map(meta) };
		},
		"profiles.remove": async (payload) => {
			await ensureLoaded();
			const body = payload ?? {};
			const model = modelForConfig(body.modelKey, body.configId);
			const existing = library.configs(model.modelKey);
			if (!existing.some((item) => item.id === body.configId)) throw new Error("配置不存在");
			const next = existing.filter((item) => item.id !== body.configId);
			await library.setConfigs(model.modelKey, next);
			emitChanged(model.modelKey, next);
			return { configs: next.map(meta) };
		},
		"profiles.apply": async (payload) => {
			await ensureLoaded();
			const body = payload ?? {};
			const model = modelForConfig(body.modelKey, body.configId);
			const record = library.configs(model.modelKey).find((item) => item.id === body.configId);
			if (!record) throw new Error("配置不存在");
			const tier = body.tier === "basic" ? "basic" : "full";
			const device = await pickDevice(model, body.deviceId);
			if (!device || !device.connected) return {
				ok: false,
				skipped: true,
				reason: "未连接"
			};
			const startedAt = Date.now();
			const current = await deviceService.readConfig(device.id);
			const next = pickTierConfig(current, record.payload ?? {}, tier);
			const resolveKeyLabel = model.resolveKeyLabel;
			if (resolveKeyLabel) {
				const currentProfile = activeProfile(current.remap);
				const nextProfile = activeProfile(next.remap);
				for (const layer of LAYERS) {
					const bindings = serializeLayer(nextProfile, layer, resolveKeyLabel);
					const before = serializeLayer(currentProfile, layer, resolveKeyLabel);
					const afterKeys = new Set(bindings.map((item) => item.key));
					const resetKeys = before.filter((item) => !afterKeys.has(item.key)).map((item) => item.keyLabel);
					if (!(resetKeys.length > 0 || JSON.stringify(bindings) !== JSON.stringify(before.filter((item) => afterKeys.has(item.key)))) && bindings.length === 0) continue;
					const result = await deviceService.applyKeymap({
						deviceId: device.id,
						layer: LAYER_INDEX[layer],
						bindings,
						macros: next.macros,
						resetKeys,
						forceMacros: layer === "default" && bindings.length === 0
					});
					if (!result.success) throw new Error(result.message || "按键指派写入失败");
				}
			}
			const cfgResult = await deviceService.applyConfig({
				deviceId: device.id,
				config: next
			});
			if (!cfgResult.success) throw new Error(cfgResult.message || "灯效写入失败");
			const setResult = await deviceService.applySettings({
				deviceId: device.id,
				settings: next.settings,
				lighting: next.lighting
			});
			if (!setResult.success) throw new Error(setResult.message || "键盘设置写入失败");
			await deviceService.setWinLock(device.id, next.settings.winLock).catch(() => void 0);
			return {
				ok: true,
				durationMs: Date.now() - startedAt
			};
		},
		"profiles.export": async () => {
			await ensureLoaded();
			return {
				version: 1,
				models: library.exportDoc().models
			};
		},
		"profiles.import": async (payload) => {
			await ensureLoaded();
			const doc = normalizeProfileLibraryDoc((payload ?? {}).doc);
			const known = new Set(models().map((item) => item.modelKey));
			for (const key of Object.keys(doc.models)) if (!known.has(key)) delete doc.models[key];
			await library.replaceDoc(doc);
			for (const model of models()) emitChanged(model.modelKey, library.configs(model.modelKey));
			return {
				ok: true,
				models: Object.keys(doc.models)
			};
		}
	};
	const serialized = {};
	for (const [name, handler] of Object.entries(handlers)) serialized[name] = (...args) => serialize(() => Promise.resolve(handler(...args)));
	return serialized;
}
// module-src/kit/main/backend-kit.ts
/** Model-scoped user data folder: twoinhub.keyboard.<brand>.<model> -> <brand>-<model>. */
function moduleDataDir(context) {
	const slug = context.moduleId.replace(/^twoinhub\.keyboard\./, "").replace(/[^a-zA-Z0-9._-]/g, "-").replace(/\./g, "-").toLowerCase();
	return (0, node_path.join)(context.userDataDir, slug || "keyboard");
}
async function moveIfMissing(source, target) {
	if (!(0, node_fs.existsSync)(source) || (0, node_fs.existsSync)(target)) return;
	await (0, node_fs_promises.mkdir)((0, node_path.dirname)(target), { recursive: true });
	try {
		await (0, node_fs_promises.rename)(source, target);
	} catch {
		await (0, node_fs_promises.copyFile)(source, target);
		await (0, node_fs_promises.unlink)(source).catch(() => void 0);
	}
}
/** Merge one legacy per-model config store into the family store (existing device ids win). */
async function mergeLegacyConfigStore(source, target) {
	if (!(0, node_fs.existsSync)(source)) return;
	let legacy;
	try {
		const raw = JSON.parse(await (0, node_fs_promises.readFile)(source, "utf8"));
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
		legacy = raw;
	} catch {
		return;
	}
	let targetDoc = {};
	if ((0, node_fs.existsSync)(target)) try {
		const rawTarget = JSON.parse(await (0, node_fs_promises.readFile)(target, "utf8"));
		if (rawTarget && typeof rawTarget === "object" && !Array.isArray(rawTarget)) targetDoc = rawTarget;
	} catch {
		targetDoc = {};
	}
	const legacyDevices = legacy && typeof legacy === "object" && "devices" in legacy && legacy.devices && typeof legacy.devices === "object" ? { ...legacy.devices } : {};
	if (Object.keys(legacyDevices).length === 0 && !("lighting" in legacy)) {
		const maybeSingle = legacy && typeof legacy === "object" && !Array.isArray(legacy) ? legacy : null;
		if (!maybeSingle || !("lighting" in maybeSingle)) return;
	}
	const targetDevices = targetDoc.devices && typeof targetDoc.devices === "object" && !Array.isArray(targetDoc.devices) ? { ...targetDoc.devices } : {};
	for (const [deviceId, config] of Object.entries(legacyDevices)) if (!(deviceId in targetDevices)) targetDevices[deviceId] = config;
	const mergedDevices = targetDevices;
	const isV2 = legacy && typeof legacy === "object" && "devices" in legacy;
	let legacyFallback = targetDoc.legacy ?? (isV2 ? legacy.legacy : legacy);
	!isV2 && "lighting" in targetDoc;
	const version = Object.keys(mergedDevices).length > 0 || legacyFallback ? 2 : void 0;
	const next = {
		...version ? { version } : {},
		...Object.keys(mergedDevices).length > 0 ? { devices: mergedDevices } : {},
		...legacyFallback ? { legacy: legacyFallback } : {}
	};
	if (version === void 0 && Object.keys(targetDoc).length > 0) return;
	await (0, node_fs_promises.mkdir)((0, node_path.dirname)(target), { recursive: true });
	const tmp = `${target}.tmp`;
	await (0, node_fs_promises.writeFile)(tmp, JSON.stringify(next, null, 2), "utf8");
	await (0, node_fs_promises.rename)(tmp, target);
}
/** Merge one legacy per-model perkey preset list into the family preset file (existing names win). */
async function mergeLegacyPresets(source, target) {
	if (!(0, node_fs.existsSync)(source)) return;
	let incoming;
	try {
		incoming = JSON.parse(await (0, node_fs_promises.readFile)(source, "utf8"));
	} catch {
		return;
	}
	if (!Array.isArray(incoming)) return;
	let existing = [];
	if ((0, node_fs.existsSync)(target)) try {
		const parsed = JSON.parse(await (0, node_fs_promises.readFile)(target, "utf8"));
		if (Array.isArray(parsed)) existing = parsed;
	} catch {
		existing = [];
	}
	const seen = new Set(existing.map((item) => item && typeof item === "object" ? String(item.name ?? "") : ""));
	let changed = false;
	for (const item of incoming) {
		if (!item || typeof item !== "object" || Array.isArray(item)) continue;
		const name = String(item.name ?? "");
		if (!name || seen.has(name)) continue;
		seen.add(name);
		existing.push(item);
		changed = true;
	}
	if (!changed) return;
	await (0, node_fs_promises.mkdir)((0, node_path.dirname)(target), { recursive: true });
	const tmp = `${target}.tmp`;
	await (0, node_fs_promises.writeFile)(tmp, JSON.stringify(existing, null, 2), "utf8");
	await (0, node_fs_promises.rename)(tmp, target);
}
/**
* Shared backend activation for keyboard feature modules.
*
* Every keyboard keeps its own module backend (own config folder, own device
* table, own transport / utilityProcess host); only the implementation is shared
* through kit. A new keyboard module's `backend.ts` therefore only supplies its
* transport factory and model constants.
*/
async function activateKeyboardModule(context, options) {
	const dataDir = moduleDataDir(context);
	if (options.migrateRootConfig) {
		await moveIfMissing((0, node_path.join)(context.userDataDir, "device-config.json"), (0, node_path.join)(dataDir, "device-config.json"));
		await moveIfMissing((0, node_path.join)(context.userDataDir, "presets", "perkey-presets.json"), (0, node_path.join)(dataDir, "presets", "perkey-presets.json"));
	}
	if (options.legacyModelDataDirs && options.legacyModelDataDirs.length > 0) {
		const storePath = (0, node_path.join)(dataDir, "device-config.json");
		for (const legacyDir of options.legacyModelDataDirs) {
			await mergeLegacyConfigStore((0, node_path.join)(context.userDataDir, legacyDir, "device-config.json"), storePath);
			await mergeLegacyPresets((0, node_path.join)(context.userDataDir, legacyDir, "presets", "perkey-presets.json"), (0, node_path.join)(dataDir, "presets", "perkey-presets.json"));
		}
	}
	const storePath = (0, node_path.join)(dataDir, "device-config.json");
	const deviceService = new DeviceService(options.createTransport(storePath, context));
	await deviceService.start();
	const gifService = new GifService((0, node_path.join)(context.userDataDir, "gif-library"), (0, node_path.join)(context.resourcesDir, "gif-samples"), options.legacyGifLibraryDirs?.(context, dataDir) ?? [], options.legacyGifSampleFiles);
	await gifService.init();
	deviceService.subscribe((devices) => context.emitDeviceChanged(devices));
	deviceService.onScreenProgress((progress) => context.emit("screen.progress", progress));
	deviceService.onInputCaptured((event) => context.emit("input.captured", event));
	return {
		commands: {
			...createKeyboardModuleCommands({
				deviceService,
				gifService,
				dataDir,
				ledCount: options.ledCount,
				macroSlots: options.macroSlots
			}),
			...createKeyboardProfileCommands({
				deviceService,
				dataDir,
				models: () => options.profileModels ? options.profileModels() : [{
					modelKey: (0, node_path.basename)(dataDir),
					modelName: options.profileModelName ?? context.moduleId,
					resolveKeyLabel: options.profileKeyLabel
				}],
				emit: (event, payload) => context.emit(event, payload)
			}),
			...options.extraCommands?.() ?? {}
		},
		device: {
			list: () => deviceService.list(),
			refresh: () => deviceService.refresh(),
			setConnected: (deviceId, connected) => deviceService.setConnected(deviceId, connected)
		},
		dispose: async () => {
			gifService.dispose();
			await deviceService.dispose();
		}
	};
}
// module-src/kit/main/transport-mode.ts
/** Explicit keyboard transport selection. It never falls back to another transport. */
/** An explicitly supplied variable wins, even when invalid; blank values are unset. */
function selectKeyboardTransport(env) {
	const raw = env["TWOINHUB_TRANSPORT"]?.trim() || env["BECODING_TRANSPORT"]?.trim() || "node";
	const mode = raw.toLowerCase();
	if (mode === "node" || mode === "mock") return mode;
	throw new Error(`不支持的键盘传输模式：${raw}（只支持 node 或 mock）`);
}
/** The Node HID host always sits at this fixed path inside the module's own directory. */
function nodeKeyboardHostPath(moduleDir) {
	if (typeof moduleDir !== "string" || !moduleDir.trim()) throw new Error("键盘模块目录未配置");
	return (0, node_path.join)((0, node_path.resolve)(moduleDir), "backend", "hid-host.cjs");
}
/** Resolve this module's host, rejecting missing or non-regular files before activation. */
function requireNodeKeyboardHost(moduleDir) {
	const hostPath = nodeKeyboardHostPath(moduleDir);
	let isFile = false;
	try {
		isFile = (0, node_fs.statSync)(hostPath).isFile();
	} catch {}
	if (!isFile) throw new Error(`Keyboard Node HID host not found or not a regular file: ${hostPath}`);
	return hostPath;
}
// module-src/keyboard-s99/main/transport/keymap-mock.ts
/**
* Pure-TS mirror of the S99 Node backend keymap codec for MockTransport：
* 2 层（默认 / FN）、128 槽 × 3 字节（384B）、设备 3 字节键值表。
* 让无硬件预览也能完整走通设备功能库的写入与读回。
*/
var SLOT_COUNT = 128;
var TABLE_LENGTH = 384;
var LAYER_COUNT = 2;
function keyLabelFor(raw, led) {
	if (raw === "Enter" && led > 100) return "Num Enter";
	return raw;
}
var LAYOUT_KEYS = require_gif_decoder.KEYBOARD_KEY_SLOTS.map(([raw, , , , , led], index) => ({
	index,
	keyId: `k${index}`,
	raw,
	label: keyLabelFor(raw, led),
	led
}));
var NORMALIZE_TARGET = {
	"Num*": "Num *",
	"Num-": "Num -",
	"Num+": "Num +",
	"Num/": "Num /",
	"Num.": "Num ."
};
function canonicalBasicTarget(key) {
	if (key.raw === "FN" || key.raw === "Fn") return "FN";
	if (key.raw === "Enter" && key.led > 100) return "Num Enter";
	return NORMALIZE_TARGET[key.raw] ?? key.raw;
}
function valueFromTarget(target) {
	return S99_REMAP_VALUE_BY_TARGET[target.trim()];
}
function writeValue(table, slot, value) {
	if (slot < 0 || slot >= SLOT_COUNT) return;
	table[slot * 3] = value[0] & 255;
	table[slot * 3 + 1] = value[1] & 255;
	table[slot * 3 + 2] = value[2] & 255;
}
function readValue(table, slot) {
	const o = slot * 3;
	return [
		table[o] & 255,
		table[o + 1] & 255,
		table[o + 2] & 255
	];
}
function buildDefaultMainTable() {
	const table = new Array(TABLE_LENGTH).fill(0);
	for (let slot = 0; slot < SLOT_COUNT; slot++) table[slot * 3] = 32;
	for (const key of LAYOUT_KEYS) {
		const value = valueFromTarget(canonicalBasicTarget(key)) ?? [
			32,
			0,
			0
		];
		writeValue(table, key.led, value);
	}
	return table;
}
var FN_DEFAULT_TARGETS = [
	"我的电脑",
	"主页",
	"计算器",
	"播放器",
	"上一曲",
	"下一曲",
	"播放/暂停",
	"停止播放",
	"静音",
	"音量-",
	"音量+",
	"邮件"
];
function buildDefaultFnTable() {
	const table = new Array(TABLE_LENGTH).fill(0);
	FN_DEFAULT_TARGETS.forEach((target, index) => {
		const value = valueFromTarget(target);
		if (value) writeValue(table, index + 1, value);
	});
	return table;
}
var DEFAULT_TABLES = [buildDefaultMainTable(), buildDefaultFnTable()];
var OPTION_BY_CODE = /* @__PURE__ */ new Map();
for (const option of S99_ALL_OPTIONS) {
	const [b0, b1, b2] = option.value;
	OPTION_BY_CODE.set(b0 << 16 | b1 << 8 | b2, {
		category: option.category,
		target: option.target,
		label: option.label
	});
}
var SLOT_BY_KEY_ID = new Map(LAYOUT_KEYS.map((key) => [key.keyId, key.led]));
function normalizeLabel(label) {
	return label.replace(/\s+/g, "").toLowerCase();
}
var SLOT_BY_LABEL = /* @__PURE__ */ new Map();
for (const key of LAYOUT_KEYS) {
	SLOT_BY_LABEL.set(normalizeLabel(key.raw), key.led);
	SLOT_BY_LABEL.set(normalizeLabel(key.label), key.led);
}
function decodeBytes(bytes) {
	const [b0, b1, b2] = bytes;
	const official = OPTION_BY_CODE.get(b0 << 16 | b1 << 8 | b2);
	if (official) return { ...official };
	const codeHex = `${b0.toString(16).padStart(2, "0")}${b1.toString(16).padStart(2, "0")}${b2.toString(16).padStart(2, "0")}`;
	if (b0 === 113) {
		const index = Math.max(0, Math.min(15, b1));
		return {
			category: "macro",
			target: `M${index + 1}`,
			label: `宏 ${index + 1}`,
			playMode: 1,
			count: Math.max(1, b2)
		};
	}
	if (b0 === 112) {
		const index = Math.max(0, Math.min(15, b1));
		return {
			category: "macro",
			target: `M${index + 1}`,
			label: `宏 ${index + 1}`,
			playMode: b2 === 3 ? 4 : 2,
			count: 1
		};
	}
	if (b0 === 20) return {
		category: "combo",
		target: `fire-${b1}-${b2}`,
		label: b2 === 0 ? `火力键 · 间隔 ${b1}ms · 持续` : `火力键 · 间隔 ${b1}ms × ${b2}`
	};
	if (b0 === 32 && b1 !== 0 && b2 !== 0) {
		const modName = b1 === 1 ? "Ctrl" : b1 === 2 ? "Shift" : b1 === 4 ? "Alt" : b1 === 8 ? "Win" : `0x${b1.toString(16).padStart(2, "0")}`;
		const keyName = S99_ALL_OPTIONS.find((option) => option.value[0] === 32 && option.value[1] === 0 && option.value[2] === b2)?.label ?? `HID 0x${b2.toString(16).padStart(2, "0").toUpperCase()}`;
		return {
			category: "combo",
			target: `combo-${b1}-${b2}`,
			label: `${modName} + ${keyName}`
		};
	}
	return {
		category: "command",
		target: `0x${codeHex.toUpperCase()}`,
		label: `功能 0x${codeHex.toUpperCase()}`
	};
}
function bytesToHex(bytes) {
	return bytes.map((b) => (b & 255).toString(16).padStart(2, "0")).join("");
}
function isSelfBinding(keyLabel, category, target) {
	return category === "keyboard" && keyLabel.trim().length > 0 && keyLabel.trim().toLowerCase() === target.trim().toLowerCase();
}
function decodeLayerTable(layer, table) {
	const defaults = DEFAULT_TABLES[layer] ?? DEFAULT_TABLES[0];
	const slots = [];
	for (const key of LAYOUT_KEYS) {
		const actual = readValue(table, key.led);
		const initial = readValue(defaults, key.led);
		if (actual[0] === initial[0] && actual[1] === initial[1] && actual[2] === initial[2]) continue;
		const decoded = decodeBytes(actual);
		if (isSelfBinding(key.label, decoded.category, decoded.target)) continue;
		const record = {
			slot: key.led,
			code: `0x${actual.map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`,
			keyLabel: key.label,
			category: decoded.category,
			target: decoded.target,
			label: decoded.label,
			changed: true
		};
		if (decoded.playMode !== void 0) record.playMode = decoded.playMode;
		if (decoded.count !== void 0) record.count = decoded.count;
		slots.push(record);
	}
	return {
		layer,
		table: bytesToHex(table),
		slots
	};
}
function slotForKey(keyId, keyLabel) {
	if (keyId) {
		const byId = SLOT_BY_KEY_ID.get(keyId.trim());
		if (byId !== void 0) return byId;
	}
	if (!keyLabel) return null;
	return SLOT_BY_LABEL.get(normalizeLabel(keyLabel)) ?? null;
}
function encodeBinding(binding, macros) {
	const target = (binding.target ?? "").trim();
	const label = (binding.label ?? "").trim();
	if (binding.category === "macro" || /^M([1-9]|1[0-6])$/.test(target)) {
		const match = /^M([1-9]|1[0-6])$/.exec(target);
		if (!match) return { skipReason: "unsupported" };
		const index = Number(match[1]) - 1;
		const macro = macros.find((item) => item.id === target);
		if (!macro || macro.entries.length === 0) return { skipReason: "empty-macro" };
		const playMode = [
			1,
			2,
			4
		].includes(Number(binding.playMode ?? 1)) ? Number(binding.playMode ?? 1) : 1;
		const count = Math.max(1, Math.min(255, Math.round(Number(binding.count ?? 1) || 1)));
		if (playMode === 1 || playMode === 0) return { value: [
			113,
			index,
			count
		] };
		if (playMode === 4 || playMode === 3) return { value: [
			112,
			index,
			3
		] };
		return { value: [
			112,
			index,
			1
		] };
	}
	if (Array.isArray(binding.value) && binding.value.length === 3 && binding.value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return { value: [
		binding.value[0],
		binding.value[1],
		binding.value[2]
	] };
	const value = valueFromTarget(target) ?? valueFromTarget(label);
	if (value) return { value };
	return { skipReason: "unsupported" };
}
/** Per-device mock keymap state: two 384-byte S99 tables (default / FN). */
var MockKeymapStore = class {
	tables = [];
	constructor() {
		this.resetAll();
	}
	resetAll() {
		this.tables = DEFAULT_TABLES.map((table) => [...table]);
	}
	resetLayer(layer) {
		if (layer < 0 || layer >= LAYER_COUNT) return;
		this.tables[layer] = [...DEFAULT_TABLES[layer]];
	}
	read(layers) {
		const wanted = layers && layers.length > 0 ? layers : [0, 1];
		return [...new Set(wanted)].filter((n) => n >= 0 && n < LAYER_COUNT).sort((a, b) => a - b).map((layer) => decodeLayerTable(layer, this.tables[layer]));
	}
	/** Apply a keymap request; returns { success, message } mirroring Node backend behavior. */
	apply(request, macros) {
		const layer = Math.max(0, Math.min(1, Math.round(request.layer || 0)));
		const table = this.tables[layer];
		const defaults = DEFAULT_TABLES[layer];
		const skipped = [];
		const emptyMacroSkipped = [];
		let applied = 0;
		for (const keyLabel of request.resetKeys ?? []) {
			const slot = slotForKey(void 0, keyLabel);
			if (slot === null) {
				skipped.push(keyLabel);
				continue;
			}
			writeValue(table, slot, readValue(defaults, slot));
			applied++;
		}
		for (const binding of request.bindings ?? []) {
			const target = (binding.target ?? "").trim();
			if (!target) continue;
			const slot = slotForKey(binding.key, binding.keyLabel);
			if (slot === null) {
				skipped.push(binding.keyLabel || binding.key);
				continue;
			}
			const encoded = encodeBinding(binding, macros);
			if (!encoded.value) {
				if (encoded.skipReason === "empty-macro") emptyMacroSkipped.push(binding.keyLabel || target);
				else skipped.push(`${binding.keyLabel || binding.key}→${target}`);
				continue;
			}
			writeValue(table, slot, encoded.value);
			applied++;
		}
		const forceMacros = Boolean(request.forceMacros);
		const usesMacro = forceMacros || (request.bindings ?? []).some((b) => b.category === "macro" || /^M([1-9]|1[0-6])$/.test((b.target ?? "").trim()));
		if (applied === 0 && !forceMacros) {
			if (emptyMacroSkipped.length > 0) return {
				success: false,
				message: `没有可写入的键位：所选宏还没有录制内容，已跳过（${emptyMacroSkipped.slice(0, 4).join("、")}）`
			};
			return {
				success: false,
				message: skipped.length > 0 ? `没有可写入的键位（跳过：${skipped.slice(0, 4).join("、")}）` : "当前没有可写入的键位改动"
			};
		}
		const nonEmpty = (request.macros ?? []).filter((macro) => macro.entries.length > 0).length;
		if (applied === 0 && forceMacros) return nonEmpty > 0 ? {
			success: true,
			message: `已同步 ${nonEmpty} 条宏到键盘（模拟）`
		} : {
			success: false,
			message: "还没有可同步的宏"
		};
		const layerNames = ["默认", "FN"];
		let message = usesMacro ? nonEmpty > 0 ? `已写入键盘：${applied} 个键位 + ${nonEmpty} 条宏（${layerNames[layer]}）（模拟）` : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）` : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）`;
		if (skipped.length > 0) message += `，跳过 ${skipped.length} 项`;
		return {
			success: true,
			message
		};
	}
};
// module-src/keyboard-s99/main/transport/s99-config-store.ts
/**
* Per-device persisted config store for VGN S99.
*
* File format is identical to kit/main/config-store.ts (and K98Pro):
*
*   { "version": 2, "devices": { "<deviceId>": DeviceConfig }, "legacy"?: DeviceConfig }
*
* The kit helpers assume K98Pro-specific fields (`screen`, `strips`, 15 macros),
* while S99's DeviceConfig has no `screen`/`strips` and always has 16 macro slots,
* so the S99 descriptor lives here instead. The v2 shape, the legacy fallback and
* the "unknown device gets a deep copy of legacy, else factory defaults" rule are
* kept exactly the same as kit.
*/
/** S99 DeviceConfig shape check (lighting + remap + 15/16 macros; settings optional for old files). */
function isS99DeviceConfig(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const config = value;
	if (!config.lighting || typeof config.lighting !== "object") return false;
	if (!config.remap || typeof config.remap !== "object") return false;
	if (!Array.isArray(config.macros) || config.macros.length !== 15 && config.macros.length !== 16) return false;
	const remap = config.remap;
	if (!Array.isArray(remap.profiles) || remap.profiles.length === 0) return false;
	if (typeof remap.activeProfileId !== "string") return false;
	return true;
}
/**
* One-time migration for S99 configs written by older builds:
*  - 15 -> 16 macro slots (append M16 empty macro)
*  - fill missing custom music scheme; convert legacy brightness/speed slider ranges
*  - prune legacy clock demo frames before dropping K98Pro-only fields
*  - strip K98Pro fields (screen/strips/tap/debounce/screenTimeSyncedAt)
*  - normalize remap layers to S99's default + fn1
*  - normalize keyboard settings
*/
function normalizeS99LoadedConfig(parsed) {
	if (Array.isArray(parsed.macros) && parsed.macros.length === 15) parsed.macros.push({
		id: "M16",
		playMode: 1,
		count: 1,
		entries: []
	});
	const defaults = createDefaultConfig();
	if (parsed.lighting && typeof parsed.lighting === "object") {
		const music = parsed.lighting.music;
		if (music && typeof music === "object") {
			if (!music.customScheme) music.customScheme = { ...defaults.lighting.music.customScheme };
			if (music.brightness <= 2) music.brightness = Math.round(Math.min(1, Math.max(0, music.brightness)) * 100);
			if (music.speed <= 1 && music.speed > 0) music.speed = Math.round(music.speed * 1.2 * 100) / 100;
			music.speed = Math.min(2.04, Math.max(.6, music.speed));
			music.brightness = Math.min(100, Math.max(0, music.brightness));
			music.gain = Math.min(2, Math.max(.4, music.gain));
			music.sensitivity = Math.min(2.5, Math.max(.5, music.sensitivity));
			music.smooth = Math.min(.3, Math.max(.02, music.smooth));
		}
	} else parsed.lighting = defaults.lighting;
	const legacyScreen = parsed.screen;
	if (legacyScreen && Array.isArray(legacyScreen.frames)) {
		const kept = legacyScreen.frames.filter((frame) => !(frame && typeof frame.id === "string" && frame.id.startsWith("frame-clock-")));
		legacyScreen.frames = kept;
		if (kept.length > 0 && !kept.some((frame) => frame.id === legacyScreen.selectedFrameId)) legacyScreen.selectedFrameId = kept[kept.length - 1]?.id ?? "";
	}
	normalizeRemapLayers(parsed);
	ensureSettingsConfig(parsed);
	return parsed;
}
/** Parse a persisted JSON document (version 2 store or legacy single config). */
function parseS99ConfigStore(raw) {
	const devices = /* @__PURE__ */ new Map();
	let legacy = null;
	if (isS99DeviceConfig(raw)) {
		legacy = normalizeS99LoadedConfig(raw);
		return {
			devices,
			legacy
		};
	}
	if (raw && typeof raw === "object" && !Array.isArray(raw)) {
		const doc = raw;
		if (doc.legacy && isS99DeviceConfig(doc.legacy)) legacy = normalizeS99LoadedConfig(doc.legacy);
		if (doc.devices && typeof doc.devices === "object" && !Array.isArray(doc.devices)) {
			for (const [deviceId, value] of Object.entries(doc.devices)) if (deviceId && isS99DeviceConfig(value)) devices.set(deviceId, normalizeS99LoadedConfig(value));
		}
	}
	return {
		devices,
		legacy
	};
}
/**
* Resolve the config for one device: existing section -> deep copy of legacy ->
* factory defaults. Never returns a shared legacy object and always registers
* the resolved section so subsequent saves and edits persist per device.
*/
function resolveS99DeviceConfig(store, deviceId) {
	const key = deviceId || "*";
	const existing = store.devices.get(key);
	if (existing) return existing;
	const config = store.legacy ? JSON.parse(JSON.stringify(store.legacy)) : createDefaultConfig();
	store.devices.set(key, config);
	return config;
}
/** Serialize the store; devices sorted for stable diffs. */
function serializeS99ConfigStore(store) {
	const devices = {};
	for (const key of [...store.devices.keys()].sort()) devices[key] = store.devices.get(key);
	const doc = {
		version: 2,
		devices
	};
	if (store.legacy) doc.legacy = store.legacy;
	return JSON.stringify(doc, null, 2);
}
/** 清理旧配置中遗留的 K98Pro 字段，并把改键层归一化为 S99 的默认层 + FN 层。 */
function normalizeRemapLayers(config) {
	const legacy = config;
	delete legacy.screen;
	if (config.lighting) delete config.lighting.strips;
	if (config.settings) {
		const settings = config.settings;
		delete settings.tap;
		delete settings.debounce;
		delete settings.screenTimeSyncedAt;
	}
	const remap = config.remap;
	if (!remap) return;
	if (remap.activeLayer !== "default" && remap.activeLayer !== "fn1") remap.activeLayer = "default";
	for (const profile of remap.profiles) {
		const layers = profile.layers;
		if (!layers) continue;
		for (const key of Object.keys(layers)) if (key !== "default" && key !== "fn1") delete layers[key];
		if (!layers.default) layers.default = {};
		if (!layers.fn1) layers.fn1 = {};
	}
}
// module-src/keyboard-s99/main/transport/mock-transport.ts
var DEVICE_ID = "vgn-s99";
function createMockDevices() {
	return [{
		id: DEVICE_ID,
		name: "VGN S99",
		model: "vgn-s99",
		kind: "keyboard",
		vendorId: 12815,
		productId: 20565,
		connected: true,
		capabilities: [
			"lighting",
			"perkey",
			"remap",
			"macro",
			"settings"
		],
		batteryPercent: 76,
		charging: false,
		firmware: "V1.02",
		connection: "usb",
		ledCount: 128,
		transport: "mock"
	}];
}
function clone$1(value) {
	return JSON.parse(JSON.stringify(value));
}
/**
* In-memory (optionally file-backed) transport for developing the full driver
* flow before real HID backends are wired. The applied configuration is stored
* on disk so readback survives app restarts, mirroring on-board profile storage.
*/
var MockTransport = class {
	storePath;
	devices = createMockDevices();
	listeners = /* @__PURE__ */ new Set();
	configStore = null;
	loadingStore = null;
	colors = /* @__PURE__ */ new Map();
	musicRunning = false;
	musicConfig = null;
	gifRunning = false;
	gifConfig = null;
	keymap = new MockKeymapStore();
	constructor(storePath) {
		this.storePath = storePath;
	}
	async listDevices() {
		return this.snapshot();
	}
	async refreshDevices() {
		const current = this.devices.find((device) => device.id === DEVICE_ID);
		const next = createMockDevices();
		if (current) {
			next[0].connected = current.connected;
			next[0].connection = current.connection;
		}
		this.devices = next;
		this.emit();
		return this.snapshot();
	}
	async setConnected(deviceId, connected) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device) return this.snapshot();
		device.connected = connected;
		device.connection = connected ? "usb" : "offline";
		await delay$1(220);
		this.emit();
		return this.snapshot();
	}
	async readBattery(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device?.connected) return {
			success: false,
			percent: null,
			charging: false,
			message: "设备未连接"
		};
		await delay$1(180);
		const percent = device.batteryPercent;
		if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 0 || percent > 100) return {
			success: false,
			percent: null,
			charging: false,
			message: "本次未读到有效电量（模拟）"
		};
		const charging = device.charging === true;
		return {
			success: true,
			percent,
			charging,
			low: !charging && percent <= 20,
			message: `模拟电量 ${percent}%${charging ? "（模拟充电中）" : ""}`
		};
	}
	async readConfig(deviceId) {
		if (!this.requireDevice(deviceId).connected) throw new Error("设备未连接，无法读取配置");
		await delay$1(140);
		return clone$1(await this.configFor(deviceId));
	}
	async applyConfig(deviceId, config) {
		const started = Date.now();
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device) return {
			success: false,
			message: `设备不存在：${deviceId}`
		};
		if (!device.connected) return {
			success: false,
			message: "设备未连接，请重新连接后再写入"
		};
		if (!isS99DeviceConfig(config)) return {
			success: false,
			message: "配置内容无效，已取消写入"
		};
		await delay$1(360);
		(await this.loadConfigStore()).devices.set(deviceId, config);
		await this.saveConfigStore();
		this.colors.clear();
		return {
			success: true,
			message: "配置已写入键盘，并完成回读校验",
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: Date.now() - started
		};
	}
	async persistConfig(deviceId, config) {
		if (!isS99DeviceConfig(config)) return {
			success: false,
			message: "配置内容无效，已取消保存"
		};
		(await this.loadConfigStore()).devices.set(deviceId || "*", config);
		await this.saveConfigStore();
		return {
			success: true,
			message: "已保存到本机（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async applyKeymap(deviceId, request) {
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接"
		};
		await delay$1(160);
		const result = this.keymap.apply(request, request.macros ?? []);
		return {
			success: result.success,
			message: result.message,
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async readKeymap(deviceId, layers) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device?.connected) throw new Error("设备未连接");
		if (device.connection !== "usb") throw new Error("键位读取仅支持有线连接。");
		await delay$1(120);
		return this.keymap.read(layers);
	}
	async restoreKeymapLayer(deviceId, layer) {
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接"
		};
		await delay$1(180);
		this.keymap.resetLayer(layer);
		return {
			success: true,
			message: `已恢复「${["默认", "FN"][layer] ?? layer}」的默认按键（模拟）`,
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async restoreKeymaps(deviceId) {
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接"
		};
		await delay$1(260);
		this.keymap.resetAll();
		return {
			success: true,
			message: "已恢复全部按键的默认功能（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async factoryReset(deviceId) {
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接"
		};
		await delay$1(300);
		this.keymap.resetAll();
		this.colors.clear();
		(await this.loadConfigStore()).devices.set(deviceId, createDefaultConfig());
		await this.saveConfigStore();
		return {
			success: true,
			message: "已恢复出厂设置（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async applyLighting(deviceId, request) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device) return {
			success: false,
			message: `设备不存在: ${deviceId}`
		};
		if (!device.connected) return {
			success: false,
			message: `设备未连接: ${device.name}`
		};
		if (!device.capabilities.includes("lighting")) return {
			success: false,
			message: `设备不支持灯效: ${device.name}`
		};
		await delay$1(30);
		if (request.mode === "off") {
			this.colors.clear();
			return {
				success: true,
				message: `已关闭 ${device.name} 灯效（模拟）`
			};
		}
		if (request.mode === "perkey" && request.colors) for (const [led, rgb] of Object.entries(request.colors)) this.colors.set(Number(led), rgb);
		const store = await this.loadConfigStore();
		const config = JSON.parse(JSON.stringify(resolveS99DeviceConfig(store, deviceId)));
		config.lighting.mode = request.mode === "perkey" ? "perkey" : "basic";
		if (request.colors) {
			const colors = {};
			for (const [led, rgb] of Object.entries(request.colors)) colors[Number(led)] = rgbToHex$1(rgb);
			if (request.mode === "perkey") config.lighting.perKey.colors = colors;
			else {
				const first = Object.values(request.colors)[0];
				if (first) config.lighting.basic.color = rgbToHex$1(first).toLowerCase();
			}
		}
		if (typeof request.brightness === "number") config.lighting.basic.brightness = Math.max(0, Math.min(100, Math.round(request.brightness)));
		store.devices.set(deviceId, config);
		await this.saveConfigStore();
		return {
			success: true,
			message: `已下发 ${device.name} 灯效（模拟）`,
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async applySettings(deviceId, settings, _lighting) {
		const started = Date.now();
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device) return {
			success: false,
			message: `设备不存在：${deviceId}`
		};
		if (!device.connected) return {
			success: false,
			message: "设备未连接，设置未写入键盘"
		};
		if (!device.capabilities.includes("settings")) return {
			success: false,
			message: `设备不支持键盘设置：${device.name}`
		};
		await delay$1(120);
		const store = await this.loadConfigStore();
		const config = JSON.parse(JSON.stringify(resolveS99DeviceConfig(store, deviceId)));
		config.settings = normalizeSettingsConfig(settings);
		store.devices.set(deviceId, config);
		await this.saveConfigStore();
		return {
			success: true,
			message: "键盘设置已写入（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: Date.now() - started
		};
	}
	async setWinLock(deviceId, enabled) {
		if (!this.devices.find((item) => item.id === deviceId)) return {
			success: false,
			message: `设备不存在：${deviceId}`
		};
		await delay$1(60);
		const config = resolveS99DeviceConfig(await this.loadConfigStore(), deviceId);
		if (config.settings && config.settings.winLock !== enabled) {
			config.settings.winLock = enabled;
			await this.saveConfigStore();
		}
		return {
			success: true,
			message: enabled ? "Win 键锁定已开启（模拟）" : "Win 键锁定已关闭（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	onChange(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	async musicStart(deviceId, config) {
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接，无法开启音乐律动"
		};
		this.musicConfig = clone$1(config);
		this.musicRunning = true;
		return {
			success: true,
			message: "音乐律动已开始（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: 0
		};
	}
	async musicStop(_deviceId) {
		this.musicRunning = false;
		return {
			success: true,
			message: "音乐律动已停止（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async musicStatus(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		return {
			deviceId,
			engine: "mock",
			running: this.musicRunning && Boolean(device?.connected),
			patternId: this.musicConfig?.patternId ?? "",
			framesRendered: 0,
			frameVersion: 0,
			frame: {},
			silent: false,
			audioActive: false,
			audioLevel: 0,
			audioPeak: 0,
			audioBass: 0,
			audioMid: 0,
			lastError: null
		};
	}
	async gifStart(deviceId, config, _data) {
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接，无法开启 GIF 灯效"
		};
		this.gifConfig = clone$1(config);
		this.gifRunning = true;
		return {
			success: true,
			message: "GIF 灯效已开始（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: 0
		};
	}
	async gifUpdate(_deviceId, config, _seekFrame) {
		if (this.gifConfig) this.gifConfig = clone$1(config);
		return {
			success: true,
			message: "已更新 GIF 灯效参数（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async gifStop(_deviceId) {
		this.gifRunning = false;
		return {
			success: true,
			message: "GIF 灯效已停止（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async gifStatus(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		return {
			deviceId,
			engine: "mock",
			running: this.gifRunning && Boolean(device?.connected),
			gifId: this.gifConfig?.gifId ?? "",
			frameIndex: 0,
			frameCount: 0,
			framesRendered: 0,
			frameVersion: 0,
			frame: {},
			lastError: null
		};
	}
	async dispose() {
		this.listeners.clear();
	}
	requireDevice(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device) throw new Error(`设备不存在：${deviceId}`);
		return device;
	}
	/** Loads the versioned S99 store (or migrates a legacy single config) once. */
	loadConfigStore() {
		if (this.configStore) return Promise.resolve(this.configStore);
		if (this.loadingStore) return this.loadingStore;
		this.loadingStore = (async () => {
			let store = {
				devices: /* @__PURE__ */ new Map(),
				legacy: null
			};
			if (this.storePath) try {
				const raw = await (0, node_fs_promises.readFile)(this.storePath, "utf8");
				store = parseS99ConfigStore(JSON.parse(raw));
			} catch {}
			this.configStore = store;
			return store;
		})();
		return this.loadingStore;
	}
	/** Resolves one device's config (per-device section -> legacy copy -> defaults). */
	async configFor(deviceId) {
		return resolveS99DeviceConfig(await this.loadConfigStore(), deviceId);
	}
	saveQueue = Promise.resolve();
	savePending = false;
	/** Coalesced persist of the whole per-device map (atomic temp-file swap). */
	saveConfigStore() {
		if (!this.storePath) return Promise.resolve();
		this.savePending = true;
		this.saveQueue = this.saveQueue.catch(() => void 0).then(async () => {
			const path = this.storePath;
			const store = this.configStore;
			if (!path || !store) return;
			while (this.savePending) {
				this.savePending = false;
				try {
					const payload = serializeS99ConfigStore(store);
					await (0, node_fs_promises.mkdir)((0, node_path.dirname)(path), { recursive: true });
					const tmp = `${path}.tmp`;
					await (0, node_fs_promises.writeFile)(tmp, payload, "utf8");
					await (0, node_fs_promises.rename)(tmp, path);
				} catch {}
			}
		});
		return this.saveQueue;
	}
	snapshot() {
		return this.devices.map((device) => ({
			...device,
			capabilities: [...device.capabilities]
		}));
	}
	emit() {
		const devices = this.snapshot();
		for (const listener of this.listeners) listener(devices);
	}
};
function delay$1(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
function rgbToHex$1({ r, g, b }) {
	const toHex = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}
// module-src/kit/main/node-host-link.ts
function createNodeHostLink(hostPath, options = {}) {
	const parentEnv = Reflect.get(globalThis, "process")?.env ?? {};
	const extraEnv = {};
	for (const [name, value] of Object.entries(options.env ?? {})) if (value !== void 0) extraEnv[name] = value;
	const proc = electron.utilityProcess.fork(hostPath, [], {
		serviceName: "2InHub HID Host",
		stdio: [
			"ignore",
			"pipe",
			"pipe"
		],
		env: {
			...parentEnv,
			...extraEnv,
			TWOINHUB_APP_PATH: electron.app.getAppPath(),
			NODE_PATH: [parentEnv["NODE_PATH"], (0, node_path.join)(electron.app.getAppPath(), "node_modules")].filter(Boolean).join(";")
		}
	});
	const emitter = new node_events.EventEmitter();
	const fakeStdout = new node_stream.PassThrough();
	const fakeStderr = proc.stderr ?? new node_stream.PassThrough();
	emitter.stdout = fakeStdout;
	emitter.stderr = fakeStderr;
	emitter.killed = false;
	emitter.pid = proc.pid;
	let inputBuffer = "";
	emitter.stdin = {
		write(chunk) {
			const text = typeof chunk === "string" ? chunk : Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
			inputBuffer += text;
			let index = inputBuffer.indexOf("\n");
			while (index >= 0) {
				const line = inputBuffer.slice(0, index);
				inputBuffer = inputBuffer.slice(index + 1);
				if (line.trim()) proc.postMessage({
					type: "line",
					line
				});
				index = inputBuffer.indexOf("\n");
			}
			return true;
		},
		end() {
			if (inputBuffer.trim()) {
				proc.postMessage({
					type: "line",
					line: inputBuffer
				});
				inputBuffer = "";
			}
			proc.postMessage({ type: "shutdown" });
		}
	};
	emitter.kill = () => {
		if (emitter.killed) return true;
		emitter.killed = true;
		try {
			proc.kill();
		} catch {}
		return true;
	};
	proc.on("message", (message) => {
		const data = message;
		if (typeof data === "string") {
			fakeStdout.write(`${data}\n`);
			return;
		}
		if (data && data.type === "out" && typeof data.line === "string") fakeStdout.write(`${data.line}\n`);
	});
	proc.on("error", (type, location, report) => {
		const error = /* @__PURE__ */ new Error(`HID host fatal error: ${type} at ${location}\n${report}`);
		emitter.emit("error", error);
	});
	proc.on("exit", (code) => {
		emitter.killed = true;
		fakeStdout.end();
		emitter.emit("exit", code, null);
	});
	return emitter;
}
// module-src/keyboard-s99/main/transport/node-host-transport.ts
function clone(value) {
	return JSON.parse(JSON.stringify(value));
}
function delay(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
/**
* Historical name: JSON-lines transport adapter. It launches only this module's Node
* utilityProcess HID host (hid-host.cjs), never a .NET process or another module's host.
* Framing is newline-delimited JSON over postMessage/stdout. Device listing, lighting,
* keymap/macros and streaming commands are the existing host protocol and stay unchanged.
* Config persistence stays local so readback/draft/applied flow stays the same.
*/
var NodeHostTransport = class NodeHostTransport {
	storePath;
	options;
	proc = null;
	seq = 0;
	pending = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	inputListeners = /* @__PURE__ */ new Set();
	refreshingDevices = false;
	devices = [];
	configStore = null;
	loadingStore = null;
	readStateCache = /* @__PURE__ */ new Map();
	starting = null;
	winLockEnabled = false;
	transportLabel = "node";
	logFilePath = null;
	logDay = "";
	logPathAnnounced = false;
	logPending = [];
	logFlushTimer = null;
	static LOG_MAX_BYTES = 8388608;
	constructor(storePath, options) {
		this.storePath = storePath;
		this.options = options;
	}
	/** Module-side HID log: <module data dir>/logs/s99-hid-YYYY-MM-DD.log */
	ensureLogPath() {
		if (!this.storePath) return null;
		const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
		if (this.logFilePath && this.logDay === day) return this.logFilePath;
		try {
			const dir = (0, node_path.join)((0, node_path.dirname)(this.storePath), "logs");
			(0, node_fs.mkdirSync)(dir, { recursive: true });
			this.logDay = day;
			this.logFilePath = (0, node_path.join)(dir, `s99-hid-${day}.log`);
			if (!this.logPathAnnounced) {
				this.logPathAnnounced = true;
				console.warn(`[s99] HID log file: ${this.logFilePath}`);
			}
			return this.logFilePath;
		} catch {
			return null;
		}
	}
	/**
	* HID streaming emits ~3 log lines per 0x12 page; batch file writes so a stream
	* never turns into hundreds of synchronous appendFileSync calls per second.
	*/
	appendLog(channel, message) {
		const text = message.length > 4e3 ? `${message.slice(0, 4e3)}…` : message;
		this.logPending.push(`${(/* @__PURE__ */ new Date()).toISOString()} [${channel}] ${text}\n`);
		if (this.logPending.length >= 40) {
			this.flushLog();
			return;
		}
		if (!this.logFlushTimer) {
			this.logFlushTimer = setTimeout(() => {
				this.logFlushTimer = null;
				this.flushLog();
			}, 120);
			this.logFlushTimer.unref?.();
		}
	}
	flushLog() {
		if (this.logFlushTimer) {
			clearTimeout(this.logFlushTimer);
			this.logFlushTimer = null;
		}
		if (this.logPending.length === 0) return;
		const lines = this.logPending;
		this.logPending = [];
		try {
			const file = this.ensureLogPath();
			if (!file) return;
			if ((0, node_fs.existsSync)(file) && (0, node_fs.statSync)(file).size >= NodeHostTransport.LOG_MAX_BYTES) return;
			(0, node_fs.appendFileSync)(file, lines.join(""), "utf8");
		} catch {}
	}
	async ensureStarted() {
		if (this.proc && !this.proc.killed) return;
		if (this.starting) return this.starting;
		const nodeHostPath = this.options.nodeHostPath;
		if (!nodeHostPath) throw new Error("未配置键盘 Node HID 主机");
		this.starting = (async () => {
			const proc = createNodeHostLink(nodeHostPath);
			this.proc = proc;
			this.appendLog("host", `started ${nodeHostPath}`);
			proc.on("error", (error) => {
				const message = error instanceof Error ? error.message : String(error);
				this.appendLog("host", `error: ${message}`);
				for (const p of this.pending.values()) {
					clearTimeout(p.timer);
					p.reject(error instanceof Error ? error : new Error(String(error)));
				}
				this.pending.clear();
				this.proc = null;
			});
			proc.on("exit", () => {
				this.appendLog("host", "exited");
				for (const p of this.pending.values()) {
					clearTimeout(p.timer);
					p.reject(/* @__PURE__ */ new Error("2InHub HID host 已退出"));
				}
				this.pending.clear();
				this.proc = null;
			});
			(0, node_readline.createInterface)({ input: proc.stderr }).on("line", (line) => {
				const trimmed = line.trim();
				if (!trimmed) return;
				console.warn(`[hid-host] ${trimmed}`);
				this.appendLog("host", trimmed);
			});
			(0, node_readline.createInterface)({ input: proc.stdout }).on("line", (line) => {
				if (!line.trim()) return;
				try {
					const message = JSON.parse(line);
					if (message.event === "input_event") {
						const payload = message.payload ?? {};
						const name = typeof payload.name === "string" ? payload.name : "";
						if (!name) return;
						const event = {
							name,
							down: payload.down === true
						};
						for (const listener of this.inputListeners) listener(event);
						return;
					}
					if (message.event === "devices_changed") {
						this.refreshFromPush(message.payload);
						return;
					}
					if (typeof message.id !== "number") return;
					const waiter = this.pending.get(message.id);
					if (!waiter) return;
					this.pending.delete(message.id);
					clearTimeout(waiter.timer);
					waiter.resolve(message);
					this.appendLog("ipc", `<- id=${message.id} ok=${message.ok} ${typeof message.message === "string" ? message.message : ""}`);
				} catch {}
			});
			if (this.winLockEnabled) this.sendLine({
				cmd: "s99_win_lock_set",
				enabled: true
			});
		})();
		try {
			await this.starting;
		} finally {
			this.starting = null;
		}
	}
	async request(payload, timeoutMs = 25e3) {
		const cmd = typeof payload.cmd === "string" ? payload.cmd : "";
		if (cmd.startsWith("s99_") && cmd !== "s99_read_state") {
			const deviceId = typeof payload.deviceId === "string" ? payload.deviceId : void 0;
			if (deviceId) this.readStateCache.delete(deviceId);
			else this.readStateCache.clear();
		}
		await this.ensureStarted();
		const proc = this.proc;
		if (!proc) throw new Error("2InHub HID host 未启动");
		const id = ++this.seq;
		this.appendLog("ipc", `-> id=${id} cmd=${cmd} timeout=${timeoutMs}ms`);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				this.appendLog("ipc", `timeout id=${id} cmd=${cmd} after ${timeoutMs}ms`);
				reject(/* @__PURE__ */ new Error("HID host 命令超时"));
			}, timeoutMs);
			this.pending.set(id, {
				resolve,
				reject,
				timer
			});
			try {
				proc.stdin.write(JSON.stringify({
					id,
					...payload
				}) + "\n");
			} catch (error) {
				clearTimeout(timer);
				this.pending.delete(id);
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		});
	}
	sendLine(payload) {
		const proc = this.proc;
		if (!proc || proc.killed) return;
		try {
			proc.stdin.write(JSON.stringify(payload) + "\n");
		} catch {}
	}
	async fetchDevices(refresh) {
		if (refresh) this.readStateCache.clear();
		const reply = await this.request(refresh ? { cmd: "refresh" } : { cmd: "devices" }, refresh ? 2e4 : 12e3);
		if (!reply.ok) throw new Error(reply.message || "设备枚举失败");
		const raw = Array.isArray(reply.devices) ? reply.devices : [];
		this.devices = this.mapDevices(raw);
		for (const listener of this.listeners) listener(this.snapshot());
		return this.snapshot();
	}
	mapDevices(raw) {
		return raw.map((item) => ({
			id: item.id,
			name: item.name,
			model: item.model,
			kind: "keyboard",
			vendorId: 12815,
			productId: item.connection === "wired" ? 20565 : 20616,
			connected: Boolean(item.connected),
			capabilities: [
				"lighting",
				"perkey",
				"remap",
				"macro",
				"settings"
			],
			batteryPercent: typeof item.batteryPercent === "number" ? item.batteryPercent : null,
			charging: item.charging === true,
			firmware: item.firmware || "未知",
			connection: item.connection === "wireless" ? "wireless" : item.connection === "wired" ? "usb" : "offline",
			ledCount: item.ledCount || 128,
			transport: this.transportLabel
		}));
	}
	pendingPushDevices = null;
	pushQueued = false;
	refreshFromPush(payload) {
		if (Array.isArray(payload?.devices)) this.pendingPushDevices = payload.devices;
		if (this.refreshingDevices) {
			this.pushQueued = true;
			return;
		}
		this.runPushRefresh();
	}
	async runPushRefresh() {
		this.refreshingDevices = true;
		this.readStateCache.clear();
		try {
			do {
				this.pushQueued = false;
				const raw = this.pendingPushDevices;
				this.pendingPushDevices = null;
				if (raw) {
					this.devices = this.mapDevices(raw);
					for (const listener of this.listeners) listener(this.snapshot());
				} else await this.fetchDevices(false);
			} while (this.pushQueued);
		} catch {} finally {
			this.refreshingDevices = false;
		}
	}
	async listDevices() {
		await this.loadConfigStore().catch(() => void 0);
		try {
			return await this.fetchDevices(false);
		} catch {
			return this.snapshot();
		}
	}
	async refreshDevices() {
		try {
			return await this.fetchDevices(true);
		} catch {
			return this.snapshot();
		}
	}
	async setConnected(_deviceId, _connected) {
		return this.snapshot();
	}
	async readBattery(deviceId) {
		try {
			const reply = await this.request({
				cmd: "s99_read_battery",
				deviceId
			}, 8e3);
			const rawPercent = reply.batteryPercent;
			const percent = typeof rawPercent === "number" && Number.isInteger(rawPercent) && rawPercent >= 0 && rawPercent <= 100 ? rawPercent : null;
			const responded = reply.responded !== false;
			const success = reply.ok === true && responded && percent !== null;
			const charging = success && reply.charging === true;
			const rawMessage = typeof reply.message === "string" ? reply.message.trim() : "";
			const message = success ? rawMessage && rawMessage !== "ok" ? rawMessage : `当前电量 ${percent}%${charging ? "，充电中" : ""}` : rawMessage || (reply.ok === true && responded ? "设备已响应，但未返回有效电量" : "本次未读到有效电量");
			return {
				success,
				percent: success ? percent : null,
				charging,
				message
			};
		} catch (error) {
			return {
				success: false,
				percent: null,
				charging: false,
				message: `读取电量失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async readConfig(deviceId) {
		await delay(80);
		const store = await this.loadConfigStore();
		const local = clone(store.devices.get(deviceId) ?? null ?? await this.configFor(deviceId));
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return local;
		const state = await this.readKeyboardState(deviceId);
		if (!state) return local;
		const merged = clone(local);
		let changed = false;
		try {
			changed = mergeKeyboardStateIntoConfig(merged, state);
		} catch (error) {
			this.appendLog("config", `merge read_state failed: ${error instanceof Error ? error.message : String(error)}`);
			return local;
		}
		if (changed) {
			store.devices.set(deviceId, merged);
			await this.saveConfigStore();
			this.syncWinLockFromStore();
		}
		return merged;
	}
	/** 连接初始化全量读回（功能信息 + 自定义灯色表 + 主层/Fn 键位），带短缓存。 */
	async readKeyboardState(deviceId) {
		const cached = this.readStateCache.get(deviceId);
		if (cached && Date.now() - cached.at < 15e3) return cached.state;
		try {
			const reply = await this.request({
				cmd: "s99_read_state",
				deviceId,
				keymaps: true
			}, 6e4);
			const state = reply.ok && typeof reply.info === "string" && typeof reply.customTable === "string" ? reply : null;
			if (state) this.readStateCache.set(deviceId, {
				at: Date.now(),
				state
			});
			else this.readStateCache.delete(deviceId);
			return state;
		} catch {
			this.readStateCache.delete(deviceId);
			return null;
		}
	}
	async applyConfig(deviceId, config) {
		const started = Date.now();
		if (!isS99DeviceConfig(config)) return {
			success: false,
			message: "配置内容无效，已取消写入"
		};
		try {
			(await this.loadConfigStore()).devices.set(deviceId || "*", config);
			await this.saveConfigStore();
			this.syncWinLockFromStore();
		} catch (error) {
			this.appendLog("config", `save before apply failed: ${error instanceof Error ? error.message : String(error)}`);
			return {
				success: false,
				message: "本机配置保存失败，已取消写入键盘"
			};
		}
		const result = await this.dispatchLighting(deviceId, config.lighting, config.lighting.mode !== "off");
		if (!result.success) return result;
		return {
			success: true,
			message: result.message || "配置已写入键盘",
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: Date.now() - started
		};
	}
	async persistConfig(deviceId, config) {
		if (!isS99DeviceConfig(config)) return {
			success: false,
			message: "配置内容无效，已取消保存"
		};
		try {
			(await this.loadConfigStore()).devices.set(deviceId || "*", config);
			await this.saveConfigStore();
			this.syncWinLockFromStore();
			return {
				success: true,
				message: "已保存到本机",
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `本机配置保存失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async applySettings(deviceId, settings, _lighting) {
		const started = Date.now();
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接，设置未写入键盘"
		};
		const normalized = normalizeSettingsConfig(settings);
		const payload = toDeviceSettingsPayload(normalized);
		try {
			const reply = await this.request({
				cmd: "s99_settings_apply",
				deviceId,
				...payload,
				wasdSwap: normalized.wasdSwap
			}, 35e3);
			if (reply.ok) try {
				const current = resolveS99DeviceConfig(await this.loadConfigStore(), deviceId);
				current.settings = normalized;
				await this.saveConfigStore();
				this.syncWinLockFromStore();
			} catch {}
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "键盘设置已写入" : "设置写入失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `设置写入失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async setWinLock(deviceId, enabled) {
		const started = Date.now();
		try {
			const reply = await this.request({
				cmd: "s99_win_lock_set",
				deviceId,
				enabled
			}, 15e3);
			if (reply.ok) {
				this.winLockEnabled = enabled;
				try {
					const current = resolveS99DeviceConfig(await this.loadConfigStore(), deviceId);
					if (current.settings && current.settings.winLock !== enabled) {
						current.settings.winLock = enabled;
						await this.saveConfigStore();
					}
				} catch {}
			}
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? enabled ? "Win 键锁定已开启" : "Win 键锁定已关闭" : "Win 键锁定设置失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `Win 键锁定设置失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async factoryReset(deviceId) {
		try {
			const reply = await this.request({
				cmd: "s99_factory_reset",
				deviceId
			}, 15e3);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已恢复出厂设置" : "恢复出厂设置失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `恢复出厂设置失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async applyKeymap(deviceId, request) {
		const started = Date.now();
		try {
			const reply = await this.request({
				cmd: "s99_keymap_apply",
				deviceId,
				layer: request.layer,
				bindings: request.bindings,
				macros: request.macros,
				resetKeys: request.resetKeys ?? [],
				forceMacros: request.forceMacros ?? false
			}, 9e4);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已写入键盘" : "写入失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `写入失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async readKeymap(deviceId, layers) {
		const reply = await this.request({
			cmd: "s99_keymap_read",
			deviceId,
			...layers && layers.length > 0 ? { layers } : {}
		}, 6e4);
		if (!reply.ok) throw new Error(reply.message || "读取键盘键位失败");
		const rawLayers = Array.isArray(reply.layers) ? reply.layers : [];
		const result = [];
		for (const item of rawLayers) {
			if (!item || typeof item !== "object") continue;
			const layer = item;
			const layerIndex = typeof layer.layer === "number" ? layer.layer : 0;
			const table = typeof layer.table === "string" ? layer.table : "";
			const rawSlots = Array.isArray(layer.slots) ? layer.slots : [];
			const slots = [];
			for (const rawSlot of rawSlots) {
				if (!rawSlot || typeof rawSlot !== "object") continue;
				const s = rawSlot;
				if (typeof s.slot !== "number") continue;
				const record = {
					slot: s.slot,
					code: typeof s.code === "string" ? s.code : "",
					keyLabel: typeof s.keyLabel === "string" ? s.keyLabel : "",
					category: typeof s.category === "string" ? s.category : "keyboard",
					target: typeof s.target === "string" ? s.target : "",
					label: typeof s.label === "string" ? s.label : ""
				};
				if (typeof s.changed === "boolean") record.changed = s.changed;
				if (typeof s.playMode === "number") record.playMode = s.playMode;
				if (typeof s.count === "number") record.count = s.count;
				slots.push(record);
			}
			result.push({
				layer: layerIndex,
				table,
				slots
			});
		}
		return result;
	}
	async recordStart() {
		try {
			const reply = await this.request({
				cmd: "s99_record_start",
				parentPid: process.pid
			}, 6e3);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "录制已开始" : "无法开始全局录制")
			};
		} catch (error) {
			return {
				success: false,
				message: `无法开始全局录制：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async recordStop() {
		try {
			const reply = await this.request({ cmd: "s99_record_stop" }, 4e3);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "录制已停止" : "停止录制失败")
			};
		} catch (error) {
			return {
				success: false,
				message: `停止录制失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	onInputCaptured(listener) {
		this.inputListeners.add(listener);
		return () => {
			this.inputListeners.delete(listener);
		};
	}
	async restoreKeymapLayer(deviceId, layer) {
		try {
			const reply = await this.request({
				cmd: "s99_restore_layer",
				deviceId,
				layer
			}, 6e4);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已重置本层" : "重置失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `重置失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async restoreKeymaps(deviceId) {
		try {
			const reply = await this.request({
				cmd: "s99_restore_keymaps",
				deviceId
			}, 12e4);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已恢复全部键位" : "恢复失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `恢复失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async dispatchLighting(deviceId, lighting, powerOn) {
		const started = Date.now();
		try {
			let reply;
			if (!powerOn || lighting.mode === "off") reply = await this.request({
				cmd: "s99_off",
				deviceId
			});
			else if (lighting.mode === "basic") reply = await this.request({
				cmd: "s99_effect",
				deviceId,
				effectId: lighting.basic.effectId,
				brightness: lighting.basic.brightness,
				speed: lighting.basic.speed,
				rainbow: lighting.basic.rainbow,
				direction: !!lighting.basic.direction,
				color: lighting.basic.color
			});
			else if (lighting.mode === "firmware") reply = await this.request({
				cmd: "s99_effect",
				deviceId,
				effectId: lighting.firmware.effectId,
				brightness: lighting.firmware.brightness,
				speed: lighting.firmware.speed,
				rainbow: false,
				direction: !!lighting.firmware.direction,
				color: "#FFFFFF"
			});
			else if (lighting.mode === "perkey") reply = await this.request({
				cmd: "s99_perkey",
				deviceId,
				colors: lighting.perKey.colors,
				brightness: 100,
				speed: 50
			});
			else return {
				success: true,
				message: "已保存（实时灯效由右侧实时输出开关控制）",
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已写入键盘" : "写入失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `写入失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async applyLighting(deviceId, request) {
		try {
			let reply;
			const extended = request;
			const mode = typeof extended.mode === "string" ? extended.mode : "";
			if (mode === "off") reply = await this.request({
				cmd: "s99_off",
				deviceId
			});
			else if (mode === "effect") {
				const first = request.colors ? Object.values(request.colors)[0] : void 0;
				reply = await this.request({
					cmd: "s99_effect",
					deviceId,
					effectId: typeof extended.effectId === "string" ? extended.effectId : "6",
					brightness: request.brightness ?? 100,
					speed: request.speed ?? 50,
					rainbow: extended.rainbow === true,
					direction: extended.direction === true,
					color: first ? rgbToHex(first) : "#FFFFFF"
				});
			} else if (mode === "perkey" && request.colors) reply = await this.request({
				cmd: "s99_perkey",
				deviceId,
				colors: hexMapFromRgb(request.colors),
				...request.brightness !== void 0 ? { brightness: request.brightness } : {}
			});
			else if (mode === "static" && request.colors) {
				const first = Object.values(request.colors)[0];
				reply = await this.request({
					cmd: "s99_static",
					deviceId,
					color: first ? rgbToHex(first) : "#FFFFFF",
					brightness: request.brightness ?? 100
				});
			} else reply = await this.request({
				cmd: "s99_off",
				deviceId
			});
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已下发灯效" : "下发失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `下发失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	/** Fire-and-forget LED frame send for music/GIF realtime output. */
	sendFrame(deviceId, colors) {
		if (!this.proc) return;
		this.sendLine({
			cmd: "frame",
			deviceId,
			colors
		});
	}
	stopStream(deviceId) {
		if (!this.proc) return;
		this.sendLine({
			cmd: "s99_stream_stop",
			deviceId
		});
	}
	async streamStatus(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		const connection = device?.connection === "usb" ? "usb" : device?.connection === "wireless" ? "wireless" : "offline";
		try {
			const reply = await this.request({
				cmd: "status",
				deviceId
			}, 5e3);
			const num = (key) => typeof reply[key] === "number" ? reply[key] : void 0;
			const rawTuning = reply.tuning;
			const tuning = rawTuning && typeof rawTuning === "object" ? {
				pageDelayMs: Number(rawTuning.pageDelayMs) || 0,
				paletteSize: Number(rawTuning.paletteSize) || 0,
				fullFrameMode: Boolean(rawTuning.fullFrameMode),
				brightnessPercent: Number(rawTuning.brightnessPercent) || 0,
				lastFramePages: Number(rawTuning.lastFramePages) || 0,
				lastFrameGroups: Number(rawTuning.lastFrameGroups) || 0,
				lastFrameSendMs: Number(rawTuning.lastFrameSendMs) || 0,
				isWired: Boolean(rawTuning.isWired)
			} : void 0;
			return {
				deviceId,
				connection,
				streamActive: Boolean(reply.streamActive),
				framesSent: Number(reply.framesSent) || 0,
				framesReceived: num("framesReceived"),
				framesCoalesced: num("framesCoalesced"),
				lastStreamError: typeof reply.lastStreamError === "string" ? reply.lastStreamError : null,
				pumpPeriodMs: num("pumpPeriodMs"),
				pumpElapsedMs: num("pumpElapsedMs"),
				tuning
			};
		} catch {
			return {
				deviceId,
				connection,
				streamActive: false,
				framesSent: 0,
				lastStreamError: "无法读取后端流状态"
			};
		}
	}
	async musicStart(deviceId, config) {
		const started = Date.now();
		try {
			const reply = await this.request({
				cmd: "s99_music_start",
				deviceId,
				...config
			}, 1e4);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "音乐律动已开始" : "音乐律动启动失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `音乐律动启动失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async musicStop(deviceId) {
		try {
			const reply = await this.request({
				cmd: "s99_music_stop",
				deviceId
			}, 8e3);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "音乐律动已停止" : "停止音乐律动失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `停止音乐律动失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async musicStatus(deviceId) {
		try {
			const reply = await this.request({
				cmd: "s99_music_status",
				deviceId
			}, 4e3);
			const rawFrame = reply.frame;
			const frame = {};
			if (rawFrame && typeof rawFrame === "object") {
				for (const [led, hex] of Object.entries(rawFrame)) if (typeof hex === "string") frame[Number(led)] = hex;
			}
			const num = (key) => typeof reply[key] === "number" ? reply[key] : 0;
			return {
				deviceId,
				engine: "backend",
				running: Boolean(reply.running),
				patternId: typeof reply.patternId === "string" ? reply.patternId : "",
				framesRendered: num("framesRendered"),
				frameVersion: num("frameVersion"),
				frame,
				silent: Boolean(reply.silent),
				audioActive: Boolean(reply.audioActive),
				audioLevel: num("audioLevel"),
				audioPeak: num("audioPeak"),
				audioBass: num("audioBass"),
				audioMid: num("audioMid"),
				audioError: typeof reply.audioError === "string" ? reply.audioError : null,
				lastError: typeof reply.lastError === "string" ? reply.lastError : null,
				renderMs: num("renderMs"),
				tickMs: num("tickMs")
			};
		} catch (error) {
			return {
				deviceId,
				engine: "backend",
				running: false,
				patternId: "",
				framesRendered: 0,
				frameVersion: 0,
				frame: {},
				silent: false,
				audioActive: false,
				audioLevel: 0,
				audioPeak: 0,
				audioBass: 0,
				audioMid: 0,
				lastError: error instanceof Error ? error.message : String(error)
			};
		}
	}
	async gifStart(deviceId, config, data) {
		const started = Date.now();
		try {
			const reply = await this.request({
				cmd: "s99_gif_start",
				deviceId,
				...config,
				leds: data.leds,
				frames: data.frames,
				delays: data.delays
			}, 2e4);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "GIF 灯效已开始" : "GIF 灯效启动失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `GIF 灯效启动失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async gifUpdate(deviceId, config, seekFrame) {
		try {
			const reply = await this.request({
				cmd: "s99_gif_update",
				deviceId,
				...config,
				...typeof seekFrame === "number" ? { seekFrame } : {}
			}, 6e3);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已更新 GIF 灯效参数" : "更新 GIF 灯效参数失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `更新 GIF 灯效参数失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async gifStop(deviceId) {
		try {
			const reply = await this.request({
				cmd: "s99_gif_stop",
				deviceId
			}, 8e3);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "GIF 灯效已停止" : "停止 GIF 灯效失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			return {
				success: false,
				message: `停止 GIF 灯效失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async gifStatus(deviceId) {
		try {
			const reply = await this.request({
				cmd: "s99_gif_status",
				deviceId
			}, 4e3);
			const rawFrame = reply.frame;
			const frame = {};
			if (rawFrame && typeof rawFrame === "object") {
				for (const [led, hex] of Object.entries(rawFrame)) if (typeof hex === "string") frame[Number(led)] = hex;
			}
			const num = (key) => typeof reply[key] === "number" ? reply[key] : 0;
			return {
				deviceId,
				engine: "backend",
				running: Boolean(reply.running),
				gifId: typeof reply.gifId === "string" ? reply.gifId : "",
				frameIndex: num("frameIndex"),
				frameCount: num("frameCount"),
				framesRendered: num("framesRendered"),
				frameVersion: num("frameVersion"),
				frame,
				lastError: typeof reply.lastError === "string" ? reply.lastError : null,
				tickMs: num("tickMs")
			};
		} catch (error) {
			return {
				deviceId,
				engine: "backend",
				running: false,
				gifId: "",
				frameIndex: 0,
				frameCount: 0,
				framesRendered: 0,
				frameVersion: 0,
				frame: {},
				lastError: error instanceof Error ? error.message : String(error)
			};
		}
	}
	onChange(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	async dispose() {
		this.listeners.clear();
		this.inputListeners.clear();
		this.readStateCache.clear();
		this.flushLog();
		const proc = this.proc;
		this.proc = null;
		if (proc) {
			await new Promise((resolve) => {
				let settled = false;
				let timer;
				const finish = () => {
					if (settled) return;
					settled = true;
					if (timer) clearTimeout(timer);
					proc.removeListener("exit", finish);
					resolve();
				};
				timer = setTimeout(finish, 2500);
				proc.once("exit", finish);
				try {
					proc.stdin.end();
				} catch {
					finish();
				}
			});
			try {
				proc.kill();
			} catch {}
		}
		this.flushLog();
	}
	snapshot() {
		return this.devices.map((device) => ({
			...device,
			capabilities: [...device.capabilities]
		}));
	}
	/** Loads the versioned S99 store (or migrates a legacy single config) once. */
	loadConfigStore() {
		if (this.configStore) return Promise.resolve(this.configStore);
		if (this.loadingStore) return this.loadingStore;
		this.loadingStore = (async () => {
			let store = {
				devices: /* @__PURE__ */ new Map(),
				legacy: null
			};
			if (this.storePath) try {
				const raw = await (0, node_fs_promises.readFile)(this.storePath, "utf8");
				store = parseS99ConfigStore(JSON.parse(raw));
			} catch {}
			this.configStore = store;
			this.syncWinLockFromStore();
			return store;
		})();
		return this.loadingStore;
	}
	/** Resolves one device's config (per-device section -> legacy copy -> defaults). */
	async configFor(deviceId) {
		return resolveS99DeviceConfig(await this.loadConfigStore(), deviceId);
	}
	/**
	* Host-side Win lock is process-wide (it intercepts Win keys while the driver runs).
	* Replay when any device section says enabled, or the legacy fallback says so.
	*/
	syncWinLockFromStore() {
		const store = this.configStore;
		if (!store) return;
		let enabled = false;
		for (const config of store.devices.values()) if (config.settings?.winLock) enabled = true;
		if (!enabled && store.legacy?.settings?.winLock) enabled = true;
		if (enabled === this.winLockEnabled) return;
		this.winLockEnabled = enabled;
		if (enabled) this.sendLine({
			cmd: "s99_win_lock_set",
			enabled: true
		});
	}
	saveQueue = Promise.resolve();
	savePending = false;
	/** Coalesced persist of the whole per-device map (atomic temp-file swap). */
	saveConfigStore() {
		if (!this.storePath) return Promise.resolve();
		this.savePending = true;
		this.saveQueue = this.saveQueue.catch(() => void 0).then(async () => {
			const path = this.storePath;
			const store = this.configStore;
			if (!path || !store) return;
			while (this.savePending) {
				this.savePending = false;
				try {
					const payload = serializeS99ConfigStore(store);
					await (0, node_fs_promises.mkdir)((0, node_path.dirname)(path), { recursive: true });
					const tmp = `${path}.tmp`;
					await (0, node_fs_promises.writeFile)(tmp, payload, "utf8");
					await (0, node_fs_promises.rename)(tmp, path);
				} catch {}
			}
		});
		return this.saveQueue;
	}
};
function hexMapFromRgb(colors) {
	const out = {};
	for (const [led, rgb] of Object.entries(colors)) out[Number(led)] = rgbToHex(rgb);
	return out;
}
function rgbToHex({ r, g, b }) {
	const toHex = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}
var S99_BASIC_RAW_MODES = /* @__PURE__ */ new Set([
	1,
	2,
	3,
	5,
	6,
	7,
	8,
	9,
	10,
	13,
	14,
	15,
	16
]);
var S99_FIRMWARE_RAW_MODES = /* @__PURE__ */ new Set([
	4,
	11,
	12,
	17,
	18
]);
var S99_BINDING_CATEGORIES = [
	"keyboard",
	"mouse",
	"media",
	"macro",
	"command",
	"combo"
];
function hexToBytes(hex) {
	if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) return /* @__PURE__ */ new Uint8Array(0);
	const out = new Uint8Array(hex.length / 2);
	for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return out;
}
function byteHex(value) {
	return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0").toUpperCase();
}
var KEY_ID_BY_LED = new Map(require_gif_decoder.KEYBOARD_KEY_SLOTS.map((slot, index) => [slot[5], `k${index}`]));
function parseSlotRawValue(code) {
	if (typeof code !== "string") return void 0;
	const match = /^0x([0-9a-fA-F]{6})$/.exec(code.trim());
	if (!match) return void 0;
	const value = Number.parseInt(match[1], 16);
	return [
		value >> 16 & 255,
		value >> 8 & 255,
		value & 255
	];
}
/**
* 把键盘读回状态合并进本地配置：
* - 灯光（功能信息 5 + 自定义灯色表 10）与键盘设置每次都以键盘实际值为准；
* - 键位（主层 8 / Fn 层 38）仅在本地对应层没有任何草稿覆盖时回填，避免丢失尚未写入键盘的本地编辑。
*/
function mergeKeyboardStateIntoConfig(config, state) {
	let changed = false;
	const info = hexToBytes(state.info);
	if (info.length < 48) return false;
	const table = hexToBytes(state.customTable);
	const rawMode = info[1];
	const lightSwitchOff = info[28] !== 0;
	const brightness = Math.max(0, Math.min(100, Math.round(Math.min(4, info[2])) * 25));
	const speed = Math.max(0, Math.min(100, (4 - Math.max(0, Math.min(4, info[3]))) * 25));
	const rainbow = info[5] !== 0;
	const direction = info[4] !== 0;
	const color = `#${byteHex(info[6])}${byteHex(info[7])}${byteHex(info[8])}`;
	if (lightSwitchOff || rawMode === 20 || rawMode === 0) {
		if (config.lighting.mode !== "off") {
			config.lighting.mode = "off";
			changed = true;
		}
	} else if (rawMode === 19) {
		const colors = {};
		for (let led = 0; led < 128 && led * 3 + 2 < table.length; led++) {
			const r = table[led * 3];
			const g = table[led * 3 + 1];
			const b = table[led * 3 + 2];
			if (r !== 0 || g !== 0 || b !== 0) colors[led] = `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`;
		}
		if (config.lighting.mode !== "perkey" || JSON.stringify(config.lighting.perKey.colors) !== JSON.stringify(colors)) {
			config.lighting.mode = "perkey";
			config.lighting.perKey.colors = colors;
			changed = true;
		}
		if (!config.lighting.perKey.brush) {
			config.lighting.perKey.brush = color;
			changed = true;
		}
	} else if (S99_BASIC_RAW_MODES.has(rawMode)) {
		const next = {
			...config.lighting.basic,
			effectId: String(rawMode),
			brightness,
			speed,
			direction,
			...rawMode === 6 ? {
				color,
				rainbow
			} : {}
		};
		if (JSON.stringify(next) !== JSON.stringify(config.lighting.basic)) {
			config.lighting.basic = next;
			changed = true;
		}
		if (config.lighting.mode !== "basic") {
			config.lighting.mode = "basic";
			changed = true;
		}
	} else if (S99_FIRMWARE_RAW_MODES.has(rawMode)) {
		const next = {
			...config.lighting.firmware,
			effectId: String(rawMode),
			brightness,
			speed,
			direction
		};
		if (JSON.stringify(next) !== JSON.stringify(config.lighting.firmware)) {
			config.lighting.firmware = next;
			changed = true;
		}
		if (config.lighting.mode !== "firmware") {
			config.lighting.mode = "firmware";
			changed = true;
		}
	}
	const sleepRaw = info[13] | info[14] << 8;
	const sleepEnabled = !(info[13] === 255 && info[14] === 255) && sleepRaw > 0;
	let sleepUnits = config.settings.sleep.units;
	if (sleepEnabled) {
		const units = Math.max(1, Math.round(sleepRaw / 30));
		sleepUnits = SLEEP_UNITS.reduce((best, candidate) => Math.abs(candidate - units) < Math.abs(best - units) ? candidate : best, SLEEP_UNITS[0]);
	}
	const settings = normalizeSettingsConfig({
		...config.settings,
		sleep: {
			enabled: sleepEnabled,
			units: sleepUnits
		},
		sixKeyRollover: info[20] === 0,
		smartSpeed: info[33] !== 0,
		pollingRate: Math.max(0, Math.min(3, info[22])),
		macMode: info[27] !== 0,
		wasdSwap: info[19] !== 0,
		winLock: info[21] !== 0
	});
	if (JSON.stringify(settings) !== JSON.stringify(config.settings)) {
		config.settings = settings;
		changed = true;
	}
	if (Array.isArray(state.layers) && state.layers.length > 0) {
		const profile = config.remap.profiles.find((item) => item.id === config.remap.activeProfileId) ?? config.remap.profiles[0];
		if (profile) for (const layerRead of state.layers) {
			const layerId = layerRead.layer === 0 ? "default" : layerRead.layer === 1 ? "fn1" : null;
			if (!layerId) continue;
			const existing = profile.layers[layerId] ?? {};
			if (Object.keys(existing).length > 0) continue;
			const nextLayer = {};
			for (const slot of layerRead.slots) {
				if (!slot || typeof slot !== "object") continue;
				const slotNumber = typeof slot.slot === "number" ? slot.slot : -1;
				const keyId = KEY_ID_BY_LED.get(slotNumber);
				if (!keyId) continue;
				const categoryRaw = typeof slot.category === "string" ? slot.category : "keyboard";
				const category = S99_BINDING_CATEGORIES.includes(categoryRaw) ? categoryRaw : "keyboard";
				const targetRaw = typeof slot.target === "string" ? slot.target : "";
				const labelRaw = typeof slot.label === "string" ? slot.label : targetRaw;
				const target = targetRaw || labelRaw;
				if (!target) continue;
				if (category === "keyboard" && typeof slot.keyLabel === "string" && slot.keyLabel.trim().toLowerCase() === target.trim().toLowerCase()) continue;
				const binding = {
					category,
					target,
					label: labelRaw || target
				};
				const value = parseSlotRawValue(slot.code);
				if (value) binding.value = value;
				if (category === "macro") binding.macroTrigger = {
					playMode: slot.playMode === 2 || slot.playMode === 4 ? slot.playMode : 1,
					count: Math.max(1, Math.min(255, Math.round(Number(slot.count ?? 1) || 1)))
				};
				nextLayer[keyId] = binding;
			}
			profile.layers[layerId] = nextLayer;
			changed = true;
		}
	}
	return changed;
}
// module-src/keyboard-s99/main/backend.ts
function createTransport(storePath, context) {
	if (selectKeyboardTransport(Reflect.get(globalThis, "process")?.env ?? {}) === "mock") return new MockTransport(storePath);
	return new NodeHostTransport(storePath, { nodeHostPath: requireNodeKeyboardHost(context.moduleDir) });
}
/**
* Keyboard feature-module Electron backend entry (VGN S99).
* this module chooses its own Node host or explicit mock transport.
*/
async function activate(context) {
	return activateKeyboardModule(context, {
		createTransport,
		ledCount: 128,
		macroSlots: 16,
		legacyGifLibraryDirs: (_context, dataDir) => [(0, node_path.join)(dataDir, "gif-library")],
		legacyGifSampleFiles: ["3月8视频87.gif", "75.gif"],
		profileModelName: "VGN S99",
		profileKeyLabel: layoutKeyLabelResolver(require_gif_decoder.KEYBOARD_KEY_SLOTS)
	});
}
exports.activate = activate;
