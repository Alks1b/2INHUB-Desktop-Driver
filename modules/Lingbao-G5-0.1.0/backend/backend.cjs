Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let node_path = require("node:path");
const require_gif_decoder = require("./chunks/gif-decoder-v2FhAOXT.cjs");
let node_fs = require("node:fs");
let node_fs_promises = require("node:fs/promises");
let node_crypto = require("node:crypto");
let node_worker_threads = require("node:worker_threads");
let electron = require("electron");
let node_zlib = require("node:zlib");
const require_preload_helper = require("./chunks/preload-helper-Dad8_0IP.cjs");
let node_readline = require("node:readline");
let node_events = require("node:events");
let node_stream = require("node:stream");
/** 与 K98Pro 对齐后的可用灯效 ID：基础页 10 个可调色 + 固定页 4 个固定色。 */
var VALID_BASIC_EFFECT_IDS = /* @__PURE__ */ new Set([
	"1",
	"2",
	"4",
	"5",
	"7",
	"8",
	"10",
	"11",
	"12",
	"13"
]);
var VALID_FIRMWARE_EFFECT_IDS = /* @__PURE__ */ new Set([
	"3",
	"15",
	"16",
	"17"
]);
/** 旧配置若选了已下线的 6/9/14/18 灯效，加载时回退到同页默认灯效。 */
function normalizeLightingEffectIds(lighting) {
	if (!VALID_BASIC_EFFECT_IDS.has(lighting.basic.effectId)) lighting.basic.effectId = "1";
	if (!VALID_FIRMWARE_EFFECT_IDS.has(lighting.firmware.effectId)) lighting.firmware.effectId = "3";
}
var DEFAULT_STRIP_LIGHTING = {
	mode: 0,
	color: 0,
	brightness: 4,
	speed: 4
};
/** 补齐旧版配置缺失的 strips 字段并把数值钳制到固件档位范围。 */
function ensureStripsConfig(lighting) {
	const raw = lighting.strips;
	const clampInt = (value, min, max, fallback) => {
		if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
		return Math.min(max, Math.max(min, Math.round(value)));
	};
	const normalize = (value) => {
		const item = value ?? {};
		return {
			mode: clampInt(item.mode, 0, 4, DEFAULT_STRIP_LIGHTING.mode),
			color: clampInt(item.color, 0, 6, DEFAULT_STRIP_LIGHTING.color),
			brightness: clampInt(item.brightness, 0, 4, DEFAULT_STRIP_LIGHTING.brightness),
			speed: clampInt(item.speed, 0, 4, DEFAULT_STRIP_LIGHTING.speed)
		};
	};
	lighting.strips = {
		ambient: normalize(raw?.ambient),
		side: normalize(raw?.side)
	};
}
var SLEEP_UNITS = [
	{
		units: 2,
		label: "1 分钟"
	},
	{
		units: 3,
		label: "1 分 30 秒"
	},
	{
		units: 4,
		label: "2 分钟"
	},
	{
		units: 6,
		label: "3 分钟"
	},
	{
		units: 8,
		label: "4 分钟"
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
		units: 30,
		label: "15 分钟"
	},
	{
		units: 40,
		label: "20 分钟"
	}
].map((option) => option.units);
var DEFAULT_SETTINGS = {
	productColor: 0,
	tap: {
		enabled: true,
		ms: 127
	},
	sleep: {
		enabled: true,
		units: 6
	},
	debounce: {
		enabled: true,
		level: 2
	},
	macMode: false,
	wasdSwap: false,
	wasdSwapBackup: null,
	winLock: false,
	screenTimeSyncedAt: null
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
	const productColor = clampSettingsInt(source.productColor, 0, 7, DEFAULT_SETTINGS.productColor);
	const tapMs = clampSettingsInt(source.tap?.ms, 1, 127, DEFAULT_SETTINGS.tap.ms);
	const rawSleepUnits = clampSettingsInt(source.sleep?.units, SLEEP_UNITS[0], SLEEP_UNITS[SLEEP_UNITS.length - 1], DEFAULT_SETTINGS.sleep.units);
	const sleepUnits = SLEEP_UNITS.reduce((best, units) => Math.abs(units - rawSleepUnits) < Math.abs(best - rawSleepUnits) ? units : best, SLEEP_UNITS[0]);
	const debounceLevel = clampSettingsInt(source.debounce?.level, 1, 5, DEFAULT_SETTINGS.debounce.level);
	const syncedAt = typeof source.screenTimeSyncedAt === "string" && source.screenTimeSyncedAt.length > 0 ? source.screenTimeSyncedAt : null;
	return {
		productColor,
		tap: {
			enabled: typeof source.tap?.enabled === "boolean" ? source.tap.enabled : DEFAULT_SETTINGS.tap.enabled,
			ms: tapMs
		},
		sleep: {
			enabled: typeof source.sleep?.enabled === "boolean" ? source.sleep.enabled : DEFAULT_SETTINGS.sleep.enabled,
			units: sleepUnits
		},
		debounce: {
			enabled: typeof source.debounce?.enabled === "boolean" ? source.debounce.enabled : DEFAULT_SETTINGS.debounce.enabled,
			level: debounceLevel
		},
		macMode: typeof source.macMode === "boolean" ? source.macMode : DEFAULT_SETTINGS.macMode,
		wasdSwap: typeof source.wasdSwap === "boolean" ? source.wasdSwap : DEFAULT_SETTINGS.wasdSwap,
		wasdSwapBackup: normalizeWasdBackup(source.wasdSwapBackup),
		winLock: typeof source.winLock === "boolean" ? source.winLock : DEFAULT_SETTINGS.winLock,
		screenTimeSyncedAt: syncedAt
	};
}
/** 就地归一化整个配置里的 settings 字段（供旧配置加载迁移使用）。 */
function ensureSettingsConfig(config) {
	config.settings = normalizeSettingsConfig(config.settings);
}
/**
* 将界面设置映射为 K75 0x04 设置表字段：关闭的项下发 0。
* 与 旧版 ApplyDeviceSettings 一致（tap=0 / sleep=0 / debounce=0 即关闭）。
*/
function toDeviceSettingsPayload(settings) {
	const normalized = normalizeSettingsConfig(settings);
	return {
		tapMs: normalized.tap.enabled ? normalized.tap.ms : 0,
		sleepUnits30s: normalized.sleep.enabled ? normalized.sleep.units : 0,
		debounceLevel: normalized.debounce.enabled ? normalized.debounce.level : 0
	};
}
var DEFAULT_PROFILE_ID = "profile-factory";
function createDefaultConfig() {
	const emptyLayers = () => ({
		default: {},
		fn1: {},
		fn2: {},
		tap: {}
	});
	const factoryLayers = emptyLayers();
	const macros = Array.from({ length: 15 }, (_, index) => {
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
				effectId: "1",
				color: "#e5e5e5",
				rainbow: false,
				brightness: 80,
				speed: 40
			},
			firmware: {
				effectId: "3",
				brightness: 80,
				speed: 40
			},
			custom: {
				effectId: "21",
				color: "#e5e5e5",
				colors: {}
			},
			perKey: {
				colors: {},
				brush: "#e5e5e5",
				version: 2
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
			},
			strips: {
				ambient: {
					mode: 0,
					color: 0,
					brightness: 4,
					speed: 4
				},
				side: {
					mode: 0,
					color: 0,
					brightness: 4,
					speed: 4
				}
			}
		},
		remap: {
			profiles: [{
				id: DEFAULT_PROFILE_ID,
				name: "出厂配置",
				layers: factoryLayers
			}],
			activeProfileId: DEFAULT_PROFILE_ID,
			activeLayer: "default",
			layoutVersion: 2
		},
		macros,
		screen: {
			frames: [],
			intervalMs: 100,
			playback: "loop",
			selectedFrameId: "",
			library: [],
			version: 2
		},
		settings: {
			...DEFAULT_SETTINGS,
			tap: { ...DEFAULT_SETTINGS.tap },
			sleep: { ...DEFAULT_SETTINGS.sleep },
			debounce: { ...DEFAULT_SETTINGS.debounce }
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
// module-src/keyboard-lingbao-g5/shared/macro-file.ts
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
	}
	const result = [];
	for (const raw of list) {
		if (typeof raw !== "object" || raw === null) continue;
		const item = raw;
		const idRaw = item.id ?? item.slot;
		let id;
		if (typeof idRaw === "string") {
			const upper = idRaw.trim().toUpperCase();
			if (/^M([1-9]|1[0-5])$/.test(upper)) id = upper;
		}
		const nameRaw = item.name ?? item.Name;
		let name = typeof nameRaw === "string" ? nameRaw.trim().slice(0, 4) : "";
		if (!id && name && /^M([1-9]|1[0-5])$/i.test(name)) {
			id = name.toUpperCase();
			name = "";
		}
		const playRaw = item.playMode ?? item.LoopMode;
		const playMode = playRaw === 2 || playRaw === 4 ? playRaw : 1;
		const countRaw = item.count ?? item.RepeatCount;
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
/** Build the on-disk export document from the current 15 macro slots. */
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
function isDeviceConfig$2(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const config = value;
	if (!config.lighting || typeof config.lighting !== "object") return false;
	if (!config.remap || typeof config.remap !== "object") return false;
	if (!config.screen || typeof config.screen !== "object") return false;
	if (!Array.isArray(config.macros)) return false;
	return true;
}
/**
* One-time migration for configs written by older builds (same rules as the
* original NodeHostTransport.loadConfig): fill new fields, convert legacy music
* slider ranges to the legacy-aligned ones, prune clock demo frames.
*/
function normalizeLoadedConfig(parsed) {
	const defaults = createDefaultConfig();
	if (!parsed.lighting || typeof parsed.lighting !== "object" || !parsed.lighting.music) parsed.lighting = defaults.lighting;
	if (!parsed.lighting.music.customScheme) parsed.lighting.music.customScheme = defaults.lighting.music.customScheme;
	if (parsed.lighting.music.brightness <= 2) parsed.lighting.music.brightness = Math.round(Math.min(1, Math.max(0, parsed.lighting.music.brightness)) * 100);
	if (parsed.lighting.music.speed <= 1 && parsed.lighting.music.speed > 0) parsed.lighting.music.speed = Math.round(parsed.lighting.music.speed * 1.2 * 100) / 100;
	parsed.lighting.music.speed = Math.min(2.04, Math.max(.6, parsed.lighting.music.speed));
	parsed.lighting.music.brightness = Math.min(100, Math.max(0, parsed.lighting.music.brightness));
	parsed.lighting.music.gain = Math.min(2, Math.max(.4, parsed.lighting.music.gain));
	parsed.lighting.music.sensitivity = Math.min(2.5, Math.max(.5, parsed.lighting.music.sensitivity));
	parsed.lighting.music.smooth = Math.min(.3, Math.max(.02, parsed.lighting.music.smooth));
	ensureStripsConfig(parsed.lighting);
	ensureSettingsConfig(parsed);
	if (Array.isArray(parsed.screen.frames)) {
		const kept = parsed.screen.frames.filter((frame) => !(frame && typeof frame.id === "string" && frame.id.startsWith("frame-clock-")));
		if (kept.length !== parsed.screen.frames.length) {
			parsed.screen.frames = kept;
			if (!kept.some((frame) => frame.id === parsed.screen.selectedFrameId)) parsed.screen.selectedFrameId = kept[kept.length - 1]?.id ?? "";
		}
	}
	return parsed;
}
/** Parse a persisted JSON document (version 2 store or legacy single config). */
function parseConfigStore(raw) {
	const devices = /* @__PURE__ */ new Map();
	let legacy = null;
	if (isDeviceConfig$2(raw)) {
		legacy = normalizeLoadedConfig(raw);
		return {
			devices,
			legacy
		};
	}
	if (raw && typeof raw === "object" && !Array.isArray(raw)) {
		const doc = raw;
		if (doc.legacy && isDeviceConfig$2(doc.legacy)) legacy = normalizeLoadedConfig(doc.legacy);
		if (doc.devices && typeof doc.devices === "object" && !Array.isArray(doc.devices)) {
			for (const [deviceId, value] of Object.entries(doc.devices)) if (deviceId && isDeviceConfig$2(value)) devices.set(deviceId, normalizeLoadedConfig(value));
		}
	}
	return {
		devices,
		legacy
	};
}
/**
* Resolve the config for one device:
*  - existing per-device section
*  - else the legacy fallback (consumed as a copy, never shared by reference)
*  - else factory defaults
*/
function resolveDeviceConfig(store, deviceId) {
	const key = deviceId || "*";
	const existing = store.devices.get(key);
	if (existing) return existing;
	const config = store.legacy ? JSON.parse(JSON.stringify(store.legacy)) : createDefaultConfig();
	store.devices.set(key, config);
	return config;
}
/** Serialize the store; devices sorted for stable diffs/tests. */
function serializeConfigStore(store) {
	const devices = {};
	for (const key of [...store.devices.keys()].sort()) devices[key] = store.devices.get(key);
	const doc = {
		version: 2,
		devices
	};
	if (store.legacy) doc.legacy = store.legacy;
	return JSON.stringify(doc, null, 2);
}
// module-src/keyboard-lingbao-g5/shared/keymap-defaults.ts
var MODEL_KEYMAPS = {
	"k75": {
		"layers": [
			{
				"layer": 0,
				"id": "default",
				"tableHex": "00000029000000350000002b000000390002000000010000000000000000001e00000014000000040000001d000800000000003a0000001f0000001a000000160000001b000400000000003b00000020000000080000000700000006000000000000003c00000021000000150000000900000019000000000000003d00000022000000170000000a000000050000002c0000003e000000230000001c0000000b00000011000000000000003f00000024000000180000000d000000100000000000000040000000250000000c0000000e000000360d0000000000004100000026000000120000000f0000003700100000000000420000002700000013000000330000003800000000000000430000002d0000002f000000340000000000000000000000440000002e00000030000000000000000000000000000000450000002a000000310000002800200000000000500000004900000000000000000000000000000052000000510000004c0000004a0000004b0000004e0000004d0000004f0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 1,
				"id": "fn1",
				"tableHex": "0700000407000008080200000000000008000002080400020000000007000005070000190000000008020002070000010200007007000006070000180000000000000000000000000200006f070000070700001a0000000000000000000000000004002b00000000000000000000000000000000000000000008000800000000000000000700000a0700000c00000000080302000000000000000000000000000000000000000000080301000000000000000046000000000000000000000000020000b60000000000000047000000000000000000000000020000cd0000000000000048000000000803000108040001020000b50000000000000000000000000802000100000000020000e20000000000000000000000000000000000000000020000ea0000000000000000000000000000000000000000020000e900000000080000000000000008000001080402000000000000000000000000000000000008030100080302000000000000000000000000000000000000000000080401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 2,
				"id": "fn2",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 3,
				"id": "tap",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			}
		],
		"slotLabels": {
			"0": "Esc",
			"12": "F1",
			"18": "F2",
			"24": "F3",
			"30": "F4",
			"36": "F5",
			"42": "F6",
			"48": "F7",
			"54": "F8",
			"60": "F9",
			"66": "F10",
			"72": "F11",
			"78": "F12",
			"94": "End",
			"1": "`",
			"7": "1",
			"13": "2",
			"19": "3",
			"25": "4",
			"31": "5",
			"37": "6",
			"43": "7",
			"49": "8",
			"55": "9",
			"61": "0",
			"67": "-",
			"73": "=",
			"79": "Backspace",
			"91": "Home",
			"2": "Tab",
			"8": "Q",
			"14": "W",
			"20": "E",
			"26": "R",
			"32": "T",
			"38": "Y",
			"44": "U",
			"50": "I",
			"56": "O",
			"62": "P",
			"68": "[",
			"74": "]",
			"80": "\\",
			"92": "PgUp",
			"3": "CapsLock",
			"9": "A",
			"15": "S",
			"21": "D",
			"27": "F",
			"33": "G",
			"39": "H",
			"45": "J",
			"51": "K",
			"57": "L",
			"63": ";",
			"69": "'",
			"81": "Enter",
			"4": "LShift",
			"10": "Z",
			"16": "X",
			"22": "C",
			"28": "V",
			"34": "B",
			"40": "N",
			"46": "M",
			"52": ",",
			"58": ".",
			"64": "/",
			"82": "RShift",
			"88": "Up",
			"5": "LCtrl",
			"11": "LWin",
			"17": "LAlt",
			"35": "Space",
			"59": "RCtrl",
			"53": "FN",
			"83": "Left",
			"89": "Down",
			"95": "Right",
			"93": "PgDn",
			"84": "Insert",
			"90": "Delete",
			"108": "Mute"
		}
	},
	"k87": {
		"layers": [
			{
				"layer": 0,
				"id": "default",
				"tableHex": "00000029000000350000002b000000390002000000010000000000000000001e00000014000000040000001d000800000000003a0000001f0000001a000000160000001b000400000000003b00000020000000080000000700000006000000000000003c00000021000000150000000900000019000000000000003d00000022000000170000000a000000050000002c0000003e000000230000001c0000000b00000011000000000000003f00000024000000180000000d000000100000000000000040000000250000000c0000000e00000036004000000000004100000026000000120000000f000000370d000000000000420000002700000013000000330000003800000065000000430000002d0000002f000000340000000000000000000000440000002e00000030000000000000000000000000000000450000002a0000003100000028002000000010000000000046000000490000004c000000000000000000000050000000470000004a0000004d000000000000005200000051000000480000004b0000004e00000000000000000000004f0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 1,
				"id": "fn1",
				"tableHex": "0700000407000008080200000000000008000002080400020000000007000005070000190000000008020002070000010200007007000006070000180000000000000000000000000200006f070000070700001a0000000000000000000000000004002b00000000000000000000000000000000000000000004002900000000000000000700000a0700000c00000000080302000000000000000000000000000000000000000000080301000000000000000000000000000000000000000000020000b60000000000000000000000000000000008030001020000cd0000000000000000000000000000000000000000020000b50000000000000000000000000802000100000000020000e20000000000000000000000000000000000000000020000ea0000000000000000000000000000000000000000020000e900000000080000000000000008000001080400010000000000000000000000000000000000000000080402000000000000000000000000000000000008030100080302000000000000000000000000000000000000000000080401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 2,
				"id": "fn2",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 3,
				"id": "tap",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			}
		],
		"slotLabels": {
			"0": "Esc",
			"12": "F1",
			"18": "F2",
			"24": "F3",
			"30": "F4",
			"36": "F5",
			"42": "F6",
			"48": "F7",
			"54": "F8",
			"60": "F9",
			"66": "F10",
			"72": "F11",
			"78": "F12",
			"1": "`",
			"7": "1",
			"13": "2",
			"19": "3",
			"25": "4",
			"31": "5",
			"37": "6",
			"43": "7",
			"49": "8",
			"55": "9",
			"61": "0",
			"67": "-",
			"73": "=",
			"79": "Backspace",
			"84": "Print",
			"90": "ScrollLk",
			"96": "Pause",
			"2": "Tab",
			"8": "Q",
			"14": "W",
			"20": "E",
			"26": "R",
			"32": "T",
			"38": "Y",
			"44": "U",
			"50": "I",
			"56": "O",
			"62": "P",
			"68": "[",
			"74": "]",
			"80": "\\",
			"86": "Delete",
			"85": "Insert",
			"91": "Home",
			"97": "PgUp",
			"3": "CapsLock",
			"9": "A",
			"15": "S",
			"21": "D",
			"27": "F",
			"33": "G",
			"39": "H",
			"45": "J",
			"51": "K",
			"57": "L",
			"63": ";",
			"69": "'",
			"81": "Enter",
			"92": "End",
			"98": "PgDn",
			"4": "LShift",
			"10": "Z",
			"16": "X",
			"22": "C",
			"28": "V",
			"34": "B",
			"40": "N",
			"46": "M",
			"52": ",",
			"58": ".",
			"64": "/",
			"82": "RShift",
			"94": "Up",
			"83": "RCtrl",
			"5": "LCtrl",
			"11": "LWin",
			"17": "LAlt",
			"35": "Space",
			"53": "RAlt",
			"59": "FN",
			"65": "App",
			"89": "Left",
			"95": "Down",
			"101": "Right",
			"108": "Mute"
		}
	},
	"k98": {
		"layers": [
			{
				"layer": 0,
				"id": "default",
				"tableHex": "00000029000000350000002b000000390002000000010000000000000000001e00000014000000040000001d000800000000003a0000001f0000001a000000160000001b000400000000003b00000020000000080000000700000006000000000000003c00000021000000150000000900000019000000000000003d00000022000000170000000a000000050000002c0000003e000000230000001c0000000b00000011000000000000003f00000024000000180000000d000000100000000000000040000000250000000c0000000e000000360d0000000000004100000026000000120000000f0000003700100000000000420000002700000013000000330000003800000000000000430000002d0000002f000000340000000000000000000000440000002e00000030000000000000000000000000000000450000002a000000310000002800200000000000500000004c000000490000004b0000004e000000520000005100000046000000530000005f0000005c000000590000004f0000004700000054000000600000005d0000005a000000620000004a00000055000000610000005e0000005b000000630000004d00000056000000570000000000000058000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 1,
				"id": "fn1",
				"tableHex": "0700001e07000008080200000000000008000002080400020000000007000005070000190000000008020002070000010200022307000006070000180000000000000000000000000200018a070000070700001a0000000000000000000000000004002b00000000000000000000000000000000000000000008000800000000000000000700000a0700000c07000004080302000000000000000000000000000000000000000000080301000000000000000000000000000000000000000000020000b60000000000000000000000000000000000000000020000cd0000000000000000000000000804000108030001020000b50000000000000000000000000802000100000000020000e20000000000000000000000000000000000000000020000ea0000000000000000000000000000000000000000020000e900000000080000000000000008000001080402000000000000000000000000000000000008030100080302000000000000000000000000000000000000000000080401000000000000000000000000000000000000000000000000000000004800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 2,
				"id": "fn2",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 3,
				"id": "tap",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			}
		],
		"slotLabels": {
			"0": "Esc",
			"12": "F1",
			"18": "F2",
			"24": "F3",
			"30": "F4",
			"36": "F5",
			"42": "F6",
			"48": "F7",
			"54": "F8",
			"60": "F9",
			"66": "F10",
			"72": "F11",
			"78": "F12",
			"90": "Print",
			"96": "ScrollLk",
			"1": "`",
			"7": "1",
			"13": "2",
			"19": "3",
			"25": "4",
			"31": "5",
			"37": "6",
			"43": "7",
			"49": "8",
			"55": "9",
			"61": "0",
			"67": "-",
			"73": "=",
			"79": "Backspace",
			"85": "Insert",
			"102": "Home",
			"86": "PgUp",
			"91": "NumLock",
			"97": "Num /",
			"103": "Num*",
			"109": "Num-",
			"2": "Tab",
			"8": "Q",
			"14": "W",
			"20": "E",
			"26": "R",
			"32": "T",
			"38": "Y",
			"44": "U",
			"50": "I",
			"56": "O",
			"62": "P",
			"68": "[",
			"74": "]",
			"80": "\\",
			"84": "Delete",
			"108": "End",
			"87": "PgDn",
			"92": "Num7",
			"98": "Num8",
			"104": "Num9",
			"110": "Num+",
			"3": "CapsLock",
			"9": "A",
			"15": "S",
			"21": "D",
			"27": "F",
			"33": "G",
			"39": "H",
			"45": "J",
			"51": "K",
			"57": "L",
			"63": ";",
			"69": "'",
			"81": "Enter",
			"93": "Num4",
			"99": "Num5",
			"105": "Num6",
			"4": "LShift",
			"10": "Z",
			"16": "X",
			"22": "C",
			"28": "V",
			"34": "B",
			"40": "N",
			"46": "M",
			"52": ",",
			"58": ".",
			"64": "/",
			"82": "RShift",
			"88": "Up",
			"94": "Num1",
			"100": "Num2",
			"106": "Num3",
			"5": "LCtrl",
			"11": "LWin",
			"17": "LAlt",
			"35": "Space",
			"53": "FN",
			"59": "RCtrl",
			"83": "Left",
			"89": "Down",
			"95": "Right",
			"101": "Num0",
			"107": "Num .",
			"112": "Num Enter"
		}
	},
	"mk75": {
		"layers": [
			{
				"layer": 0,
				"id": "default",
				"tableHex": "00000029000000350000002b000000390002000000010000000000000000001e00000014000000040000001d000800000000003a0000001f0000001a000000160000001b000400000000003b00000020000000080000000700000006000000000000003c00000021000000150000000900000019000000000000003d00000022000000170000000a000000050000002c0000003e000000230000001c0000000b00000011000000000000003f00000024000000180000000d000000100000000000000040000000250000000c0000000e00000036004000000000004100000026000000120000000f000000370d000000000000420000002700000013000000330000003800100000000000430000002d0000002f000000340000000000000000000000440000002e00000030000000000000000000000000000000450000002a00000031000000280020000000000050000000000000000000000000000000000000005200000051000000000000004c0000004d0000004b0000004e0000004f0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 1,
				"id": "fn1",
				"tableHex": "07000004070000080802000000000000000000000000000000000000070000050700001600000000000000000700000102000223070000060700000e0000000000000000000000000200018a070000070700000f0000000000000000000000000004002b00000000000000000000000000000000000000000008000800000000000000000700000a0700001100000000080302000000000000000000000000000000000000000000080301000000000000000046000000000000000000000000020000b60000000000000047000000000000000008030001020000cd0000000000000048000000000000000000000000020000b50000000000000000000000000802000108040001020000e20000000000000000000000000000000000000000020000ea0000000000000000000000000000000000000000020000e9070000130800000000000000080000010804020000000000000000000000000000000000080301000803020000000000000000490000004a0000000000000000080401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 2,
				"id": "fn2",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			},
			{
				"layer": 3,
				"id": "tap",
				"tableHex": "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5"
			}
		],
		"slotLabels": {
			"0": "Esc",
			"12": "F1",
			"18": "F2",
			"24": "F3",
			"30": "F4",
			"36": "F5",
			"42": "F6",
			"48": "F7",
			"54": "F8",
			"60": "F9",
			"66": "F10",
			"72": "F11",
			"78": "F12",
			"94": "PgDn",
			"1": "`",
			"7": "1",
			"13": "2",
			"19": "3",
			"25": "4",
			"31": "5",
			"37": "6",
			"43": "7",
			"49": "8",
			"55": "9",
			"61": "0",
			"67": "-",
			"73": "=",
			"79": "Backspace",
			"91": "Delete",
			"2": "Tab",
			"8": "Q",
			"14": "W",
			"20": "E",
			"26": "R",
			"32": "T",
			"38": "Y",
			"44": "U",
			"50": "I",
			"56": "O",
			"62": "P",
			"68": "[",
			"74": "]",
			"80": "\\",
			"92": "End",
			"3": "CapsLock",
			"9": "A",
			"15": "S",
			"21": "D",
			"27": "F",
			"33": "G",
			"39": "H",
			"45": "J",
			"51": "K",
			"57": "L",
			"63": ";",
			"69": "'",
			"81": "Enter",
			"4": "LShift",
			"10": "Z",
			"16": "X",
			"22": "C",
			"28": "V",
			"34": "B",
			"40": "N",
			"46": "M",
			"52": ",",
			"58": ".",
			"64": "/",
			"82": "RShift",
			"88": "Up",
			"5": "LCtrl",
			"11": "LWin",
			"17": "LAlt",
			"35": "Space",
			"59": "FN",
			"53": "RAlt",
			"83": "Left",
			"89": "Down",
			"95": "Right",
			"93": "PgUp",
			"65": "RCtrl",
			"108": "Mute"
		}
	}
};
// module-src/keyboard-lingbao-g5/main/transport/keymap-mock.ts
/**
* Pure-TS mirror of the keymap codec for MockTransport:
* decodes 512-byte layer tables into slot records and applies write requests so the
* keymap-read UI can be exercised without hardware.
*
* Slot record layout: 4 bytes `[type, b1, b2, b3]` big-endian integer.
*/
var USAGE_NAMES = {
	41: "Esc",
	43: "Tab",
	57: "CapsLock",
	44: "Space",
	42: "Backspace",
	40: "Enter",
	73: "Insert",
	76: "Delete",
	74: "Home",
	77: "End",
	75: "PgUp",
	78: "PgDn",
	70: "Print",
	72: "Pause",
	71: "ScrollLk",
	101: "App",
	251: "FN2",
	80: "Left",
	79: "Right",
	82: "Up",
	81: "Down",
	53: "`",
	45: "-",
	46: "=",
	47: "[",
	48: "]",
	49: "\\",
	51: ";",
	52: "'",
	54: ",",
	55: ".",
	56: "/",
	39: "0",
	83: "NumLock",
	98: "Num0",
	84: "Num /",
	85: "Num*",
	86: "Num-",
	87: "Num+",
	99: "Num .",
	88: "Num Enter"
};
for (let i = 0; i < 26; i++) USAGE_NAMES[4 + i] = String.fromCharCode(65 + i);
for (let i = 0; i < 9; i++) USAGE_NAMES[30 + i] = String(i + 1);
for (let i = 0; i < 12; i++) USAGE_NAMES[58 + i] = `F${i + 1}`;
for (let i = 1; i <= 9; i++) USAGE_NAMES[88 + i] = `Num${i}`;
var MODIFIER_NAMES = {
	1: "LCtrl",
	2: "LShift",
	4: "LAlt",
	8: "LWin",
	16: "RCtrl",
	32: "RShift",
	64: "RAlt",
	128: "RWin"
};
var MODIFIER_BITS = {
	LCtrl: 1,
	Ctrl: 1,
	左Ctrl: 1,
	LShift: 2,
	Shift: 2,
	左Shift: 2,
	LAlt: 4,
	Alt: 4,
	左Alt: 4,
	LWin: 8,
	Win: 8,
	左Win: 8,
	RCtrl: 16,
	右Ctrl: 16,
	RShift: 32,
	右Shift: 32,
	RAlt: 64,
	右Alt: 64,
	RWin: 128,
	右Win: 128
};
var USAGE_MAP = { ...Object.fromEntries(Object.entries(USAGE_NAMES).map(([k, v]) => [v, Number(k)])) };
USAGE_MAP["CapsLk"] = 57;
USAGE_MAP["Back"] = 42;
USAGE_MAP["Ins"] = 73;
USAGE_MAP["Del"] = 76;
USAGE_MAP["ScrLk"] = 71;
USAGE_MAP["NumLk"] = 83;
USAGE_MAP["Num/"] = 84;
USAGE_MAP["Num *"] = 85;
USAGE_MAP["Num -"] = 86;
USAGE_MAP["Num +"] = 87;
USAGE_MAP["Num."] = 99;
for (let i = 1; i <= 9; i++) USAGE_MAP[`Num${i}`] = 88 + i;
USAGE_MAP["Num0"] = 98;
/** Mirrors the keymap codec AssignCodes behavior. */
var ASSIGN_CODES = {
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
	关闭窗口: 277760,
	任务管理器: 196649,
	锁定计算机: 524303,
	显示桌面: 524295,
	撤销: 65565,
	保存: 65558,
	无功能: 0,
	放大视图: 65582,
	缩小视图: 65581,
	运行命令: 524309,
	"旋钮按键（菜单确认/静音）": 0x700000d,
	"锁 Win 键": 0x7000001,
	锁键盘: 0x7000002,
	复位键盘: 0x7000004,
	应用程序: 0x7000016,
	麦克风: 524299,
	开关键盘小屏幕: 0x700001c,
	切换窗口: 0x7000024,
	切换旋钮功能: 0x700001a,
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
/** 旧版配置 / 模板目标名 → 当前规范目标名（只做编码兼容；解码始终返回规范名）。 */
var LEGACY_ASSIGN_ALIASES = {
	"滚轮按键（菜单确认/静音）": "旋钮按键（菜单确认/静音）",
	切换滚轮功能: "切换旋钮功能",
	切换灯光模式: "切换主灯光模式",
	切换灯光颜色: "切换主灯光颜色",
	切换灯光亮度: "切换主灯光亮度",
	"背光亮度+": "主灯光亮度+",
	"背光亮度-": "主灯光亮度-",
	切换灯条灯效速度: "切换灯条速度",
	转换窗口: "切换窗口",
	"亮度+": "屏幕亮度+",
	"亮度-": "屏幕亮度-",
	放大: "放大视图",
	缩小: "缩小视图",
	"开/关屏幕": "开关键盘小屏幕",
	打开资源管理器: "资源管理器"
};
var COMBO_NAMES = {};
var MOUSE_NAMES = {};
var MEDIA_NAMES = {};
var FN_COMMAND_NAMES = {};
for (const [name, code] of Object.entries(ASSIGN_CODES)) {
	const type = code >>> 24 & 255;
	const b1 = code >>> 16 & 255;
	const b3 = code & 255;
	if (type === 5) MOUSE_NAMES[code] ??= name;
	else if (type === 2) MEDIA_NAMES[code] ??= name;
	else if (type === 7 || type === 8) FN_COMMAND_NAMES[code] ??= name;
	else if (type === 0 && b1 !== 0 && b3 !== 0) COMBO_NAMES[code] ??= name;
}
COMBO_NAMES[277760] ??= "Alt+F4";
FN_COMMAND_NAMES[0x8000001] ??= "切换主灯光模式";
FN_COMMAND_NAMES[0x8020001] ??= "切换主灯光颜色";
var modelStateCache = /* @__PURE__ */ new Map();
function stateFor(modelKey) {
	const key = modelKey ? require_gif_decoder.findModelDefinition(modelKey).key : require_gif_decoder.DEFAULT_MODEL_KEY;
	let cached = modelStateCache.get(key);
	if (!cached) {
		const entry = MODEL_KEYMAPS[key] ?? MODEL_KEYMAPS[require_gif_decoder.DEFAULT_MODEL_KEY];
		cached = {
			layers: entry.layers.map((item) => hexToBytes(item.tableHex)),
			slotLabels: entry.slotLabels
		};
		modelStateCache.set(key, cached);
	}
	return cached;
}
function hexToBytes(hex) {
	const out = new Array(hex.length / 2);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) & 255;
	return out;
}
function bytesToHex(bytes) {
	return bytes.map((b) => (b & 255).toString(16).padStart(2, "0")).join("");
}
function codeAt(table, slot) {
	const o = slot * 4;
	return (table[o] << 24 | table[o + 1] << 16 | table[o + 2] << 8 | table[o + 3]) >>> 0 & 0xffffffff;
}
function writeCode(table, slot, code) {
	if (slot < 0 || slot > 126) return;
	const o = slot * 4;
	table[o] = code >>> 24 & 255;
	table[o + 1] = code >>> 16 & 255;
	table[o + 2] = code >>> 8 & 255;
	table[o + 3] = code & 255;
}
function defaultCode(layer, slot, modelKey) {
	const state = stateFor(modelKey);
	return codeAt(state.layers[layer] ?? state.layers[0], slot);
}
function slotKeyLabels(modelKey) {
	return stateFor(modelKey).slotLabels;
}
function decodeCode(code) {
	const type = code >>> 24 & 255;
	const b1 = code >>> 16 & 255;
	const b2 = code >>> 8 & 255;
	const b3 = code & 255;
	switch (type) {
		case 0: {
			if (b1 === 0) {
				const name = USAGE_NAMES[b3] ?? `Usage 0x${b3.toString(16).toUpperCase().padStart(2, "0")}`;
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
				const name = MODIFIER_NAMES[b1] ?? `Mod 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
				return {
					category: "keyboard",
					target: name,
					label: name
				};
			}
			if (COMBO_NAMES[code]) {
				const name = COMBO_NAMES[code];
				return {
					category: "combo",
					target: name,
					label: name
				};
			}
			const parts = [];
			for (const [bit, name] of Object.entries(MODIFIER_NAMES)) if ((b1 & Number(bit)) !== 0) parts.push(name);
			parts.push(USAGE_NAMES[b3] ?? `0x${b3.toString(16).toUpperCase().padStart(2, "0")}`);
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
		case 2: {
			const fallback = `多媒体 0x${b2.toString(16).toUpperCase().padStart(2, "0")}${b3.toString(16).toUpperCase().padStart(2, "0")}`;
			if (code === 33554979) return {
				category: "media",
				target: "主页",
				label: "主页"
			};
			const name = MEDIA_NAMES[code] ?? fallback;
			return {
				category: "media",
				target: name,
				label: name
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
		case 5: {
			const name = MOUSE_NAMES[code] ?? (b1 === 5 ? "鼠标扩展功能" : `鼠标按键 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`);
			return {
				category: "mouse",
				target: name,
				label: name
			};
		}
		case 7: {
			const name = code === 0x700000d ? "旋钮按键（菜单确认/静音）" : FN_COMMAND_NAMES[code] ?? `内置功能 0x${b3.toString(16).toUpperCase().padStart(2, "0")}`;
			return {
				category: "command",
				target: name,
				label: name
			};
		}
		case 8: {
			const fallback = `FN 功能 ${[
				b1,
				b2,
				b3
			].map((v) => v.toString(16).toUpperCase().padStart(2, "0")).join(" ")}`;
			const name = FN_COMMAND_NAMES[code] ?? fallback;
			return {
				category: "command",
				target: name,
				label: name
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
/** Mirrors keymap codec IsSelfBinding: a key bound to itself (A → A) is excluded from readback. */
function isSelfBinding(keyLabel, category, target) {
	return category === "keyboard" && keyLabel.trim().length > 0 && keyLabel.trim().toLowerCase() === target.trim().toLowerCase();
}
function decodeLayerTable(layer, table, modelKey) {
	const labels = slotKeyLabels(modelKey);
	const slots = [];
	for (let slot = 0; slot < 127; slot++) {
		const code = codeAt(table, slot);
		if (code === 0) {
			if (defaultCode(layer, slot, modelKey) === 0) continue;
			const keyLabel = labels[slot] ?? `槽${slot}`;
			slots.push({
				slot,
				code: "0x00000000",
				keyLabel,
				category: "command",
				target: "无功能",
				label: "无功能",
				changed: true
			});
			continue;
		}
		const decoded = decodeCode(code);
		const keyLabel = labels[slot] ?? `槽${slot}`;
		if (isSelfBinding(keyLabel, decoded.category, decoded.target)) continue;
		const record = {
			slot,
			code: `0x${code.toString(16).toUpperCase().padStart(8, "0")}`,
			keyLabel,
			category: decoded.category,
			target: decoded.target,
			label: decoded.label,
			changed: code !== defaultCode(layer, slot, modelKey)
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
function slotOfLabel(label, modelKey) {
	const trimmed = label.trim();
	const labels = slotKeyLabels(modelKey);
	for (const [slotStr, name] of Object.entries(labels)) if (name.toLowerCase() === trimmed.toLowerCase()) return { slot: Number(slotStr) };
	return null;
}
function encodeTarget(target) {
	if (target === "FN") return 0xd000000;
	if (target === "FN2") return 0xd010000;
	const macro = /^M(1[0-5]|[1-9])$/.exec(target);
	if (macro) return -Number(macro[1]);
	if (target in ASSIGN_CODES) return ASSIGN_CODES[target];
	const canonical = LEGACY_ASSIGN_ALIASES[target];
	if (canonical && canonical in ASSIGN_CODES) return ASSIGN_CODES[canonical];
	if (target in MODIFIER_BITS) return MODIFIER_BITS[target] << 16;
	if (target in USAGE_MAP) return USAGE_MAP[target];
	return null;
}
function isMacroSendable(macro) {
	if (!macro || macro.entries.length === 0) return false;
	let hasDown = false;
	for (const entry of macro.entries) {
		if (!entry.isDown) continue;
		hasDown = true;
	}
	return hasDown;
}
/** Per-device mock keymap state: four mutable 512-byte tables initialized from factory defaults. */
var MockKeymapStore = class {
	tables = [];
	modelKey = require_gif_decoder.DEFAULT_MODEL_KEY;
	constructor(modelKey) {
		this.modelKey = modelKey ? require_gif_decoder.findModelDefinition(modelKey).key : require_gif_decoder.DEFAULT_MODEL_KEY;
		this.resetAll();
	}
	setModel(modelKey) {
		const next = modelKey ? require_gif_decoder.findModelDefinition(modelKey).key : require_gif_decoder.DEFAULT_MODEL_KEY;
		if (next === this.modelKey) return;
		this.modelKey = next;
		this.resetAll();
	}
	resetAll() {
		this.tables = stateFor(this.modelKey).layers.map((table) => [...table]);
	}
	resetLayer(layer) {
		if (layer < 0 || layer > 3) return;
		this.tables[layer] = [...stateFor(this.modelKey).layers[layer]];
	}
	read(layers) {
		return (layers && layers.length > 0 ? layers : [
			0,
			1,
			2,
			3
		]).filter((n) => n >= 0 && n <= 3).map((layer) => decodeLayerTable(layer, this.tables[layer], this.modelKey));
	}
	/** Apply a keymap request; returns { success, message } mirroring Node backend behavior. */
	apply(request, macros) {
		const layer = Math.max(0, Math.min(3, Math.round(request.layer || 0)));
		const table = this.tables[layer];
		const skipped = [];
		const emptyMacroSkipped = [];
		let applied = 0;
		for (const keyLabel of request.resetKeys ?? []) {
			const found = slotOfLabel(keyLabel, this.modelKey);
			if (!found) {
				skipped.push(keyLabel);
				continue;
			}
			writeCode(table, found.slot, defaultCode(layer, found.slot, this.modelKey));
			applied++;
		}
		for (const binding of request.bindings ?? []) {
			const keyLabel = binding.keyLabel?.trim();
			const target = binding.target?.trim();
			if (!keyLabel || !target) continue;
			const found = slotOfLabel(keyLabel, this.modelKey);
			if (!found) {
				skipped.push(keyLabel);
				continue;
			}
			let code;
			if (target === "FN") code = 0xd000000;
			else if (target === "FN2") code = 0xd010000;
			else if (/^M(1[0-5]|[1-9])$/.test(target)) {
				const index = Number(target.slice(1));
				if (!isMacroSendable(macros.find((item) => item.id === target))) {
					emptyMacroSkipped.push(keyLabel);
					continue;
				}
				const playMode = [
					1,
					2,
					4
				].includes(Number(binding.playMode ?? 1)) ? Number(binding.playMode ?? 1) : 1;
				const count = Math.max(1, Math.min(255, Math.round(Number(binding.count ?? 1) || 1)));
				code = (3 << 24 | (playMode & 255) << 16 | (count & 255) << 8 | index & 255) >>> 0;
			} else {
				code = encodeTarget(target);
				if (code === null || code < 0) {
					skipped.push(`${keyLabel}→${target}`);
					continue;
				}
			}
			writeCode(table, found.slot, code);
			applied++;
		}
		const forceMacros = Boolean(request.forceMacros);
		const usesMacro = forceMacros || (request.bindings ?? []).some((b) => b.category === "macro" || /^M(1[0-5]|[1-9])$/.test(b.target ?? ""));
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
		const layerNames = [
			"默认",
			"FN1",
			"FN2",
			"Tap"
		];
		let message = usesMacro ? nonEmpty > 0 ? `已写入键盘：${applied} 个键位 + ${nonEmpty} 条宏（${layerNames[layer]}）（模拟）` : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）` : `已写入键盘：${applied} 个键位（${layerNames[layer]}）（模拟）`;
		if (emptyMacroSkipped.length > 0) message += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join("、")}）`;
		else if (skipped.length > 0) message += `；跳过 ${skipped.length} 项`;
		return {
			success: true,
			message
		};
	}
};
// module-src/keyboard-lingbao-g5/main/transport/mock-transport.ts
var DEVICE_IDS = {
	k75: "lingbao-k75",
	k87: "lingbao-k87",
	k98: "lingbao-k98",
	mk75: "lingbao-mk75"
};
function createMockDevices() {
	return require_gif_decoder.MODEL_DEFINITIONS.map((model) => ({
		id: DEVICE_IDS[model.key] ?? model.modelId,
		name: model.displayName,
		model: model.modelId,
		kind: "keyboard",
		vendorId: 9610,
		productId: 268,
		connected: true,
		powerUnlocked: true,
		capabilities: [
			"battery",
			"lightZones",
			"lighting",
			"perkey",
			"remap",
			"macro",
			"settings"
		],
		batteryPercent: null,
		firmware: "V2.4",
		connection: "usb",
		ledCount: model.ledCount,
		transport: "mock"
	}));
}
function modelKeyOfDevice(device) {
	return device ? require_gif_decoder.findModelDefinition(device.model || device.name).key : require_gif_decoder.MODEL_DEFINITIONS[0].key;
}
function powerMetaOf(device) {
	return require_gif_decoder.findModelDefinition(modelKeyOfDevice(device)).g5Power;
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
	screenProgressListeners = /* @__PURE__ */ new Set();
	configStore = null;
	loadingStore = null;
	colors = /* @__PURE__ */ new Map();
	/** Explicit mock-only fixture state (per device), persisted beside (not inside) the generic config store. */
	mockPowerStates = /* @__PURE__ */ new Map();
	mockPowerHydrating = null;
	mockPowerQueue = Promise.resolve();
	lastBatteryMockAt = 0;
	mockBatteryBusy = false;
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
		const previous = new Map(this.devices.map((device) => [device.id, device]));
		const next = createMockDevices();
		for (const device of next) {
			const prior = previous.get(device.id);
			if (prior) {
				device.connected = prior.connected;
				device.connection = prior.connection;
			}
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
		if (!isDeviceConfig$1(config)) return {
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
		if (!isDeviceConfig$1(config)) return {
			success: false,
			message: "配置内容无效，已取消保存"
		};
		(await this.loadConfigStore()).devices.set(deviceId, config);
		await this.saveConfigStore();
		return {
			success: true,
			message: "已保存到本机（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async applyKeymap(deviceId, request) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (device) this.keymap.setModel(modelKeyOfDevice(device));
		if (!device?.connected) return {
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
		if (device) this.keymap.setModel(modelKeyOfDevice(device));
		if (!device?.connected) throw new Error("设备未连接");
		if (device.connection !== "usb") throw new Error("键位读取仅支持有线连接。");
		await delay$1(120);
		return this.keymap.read(layers);
	}
	async restoreKeymapLayer(deviceId, layer) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (device) this.keymap.setModel(modelKeyOfDevice(device));
		if (!device?.connected) return {
			success: false,
			message: "设备未连接"
		};
		await delay$1(180);
		this.keymap.resetLayer(layer);
		return {
			success: true,
			message: `已恢复「${[
				"默认",
				"FN1",
				"FN2",
				"Tap"
			][layer] ?? layer}」的默认按键（模拟）`,
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async restoreKeymaps(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (device) this.keymap.setModel(modelKeyOfDevice(device));
		if (!device?.connected) return {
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
	async readBattery(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device?.connected) return {
			success: false,
			percent: null,
			charging: false,
			message: "设备未连接"
		};
		if (this.mockBatteryBusy) return {
			success: false,
			percent: null,
			charging: false,
			message: "电量正在读取，请稍候（模拟）"
		};
		if (Date.now() - this.lastBatteryMockAt < 3e3) return {
			success: false,
			percent: null,
			charging: false,
			message: "模拟刷新冷却：请等待 3 秒后再读取"
		};
		this.mockBatteryBusy = true;
		try {
			if (!this.mockPowerStates.has(device.id)) await this.loadConfigStore();
			this.lastBatteryMockAt = Date.now();
			await delay$1(160);
			const state = (this.batteryMockStep = (this.batteryMockStep ?? 0) + 1) % 3;
			const percent = state === 0 ? 86 : state === 1 ? 18 : 42;
			const charging = state === 1;
			const batteryState = state === 0 ? "battery" : state === 1 ? "charging" : "battery";
			device.batteryPercent = percent;
			device.charging = charging;
			this.emit();
			return {
				success: true,
				percent,
				charging,
				state: batteryState,
				low: !charging && percent <= 20,
				updatedAt: this.lastBatteryMockAt,
				message: `模拟电量 ${percent}%${charging ? "（模拟充电中）" : ""}`
			};
		} finally {
			this.mockBatteryBusy = false;
		}
	}
	batteryMockStep = 0;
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
		const config = await this.configFor(deviceId);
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
		const config = await this.configFor(deviceId);
		config.settings = normalizeSettingsConfig(settings);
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
		return {
			success: true,
			message: enabled ? "Win 键锁定已开启（模拟）" : "Win 键锁定已关闭（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async syncClock(deviceId) {
		const started = Date.now();
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device) return {
			success: false,
			message: `设备不存在：${deviceId}`
		};
		if (!device.connected) return {
			success: false,
			message: "设备未连接，无法同步屏幕时间"
		};
		await delay$1(80);
		return {
			success: true,
			message: "已同步当前时间到键盘（模拟）",
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: Date.now() - started
		};
	}
	onScreenProgress(listener) {
		this.screenProgressListeners.add(listener);
		return () => {
			this.screenProgressListeners.delete(listener);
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
	async sendScreen(deviceId, frames, intervalMs) {
		const started = Date.now();
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device?.connected) return {
			success: false,
			message: "设备未连接，无法下发到屏幕"
		};
		if (device.connection !== "usb") return {
			success: false,
			message: "屏幕图像只支持 USB 有线连接"
		};
		if (!frames.length) return {
			success: false,
			message: "没有可下发的屏幕帧"
		};
		const expectedBytes = 64800;
		if (frames.find((frame) => {
			if (typeof frame !== "string") return true;
			try {
				return Buffer.from(frame, "base64").length !== expectedBytes;
			} catch {
				return true;
			}
		}) !== void 0) return {
			success: false,
			message: "屏幕帧数据格式无效"
		};
		const totalMs = Math.min(1600, 420 + frames.length * 80 + Math.max(0, intervalMs) * .5);
		const steps = 10;
		for (let step = 1; step <= steps; step += 1) {
			await delay$1(totalMs / steps);
			const progress = step / steps;
			const update = {
				deviceId,
				progress,
				frameCount: frames.length,
				frameIndex: Math.min(frames.length, Math.max(1, Math.ceil(progress * frames.length)))
			};
			for (const listener of this.screenProgressListeners) listener(update);
		}
		return {
			success: true,
			message: `已下发到屏幕：${frames.length} 帧（模拟）`,
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: Date.now() - started
		};
	}
	async dispose() {
		this.listeners.clear();
	}
	requireDevice(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device) throw new Error(`设备不存在：${deviceId}`);
		this.keymap.setModel(modelKeyOfDevice(device));
		return device;
	}
	async loadConfigStore() {
		if (this.configStore) return this.configStore;
		if (this.loadingStore) return this.loadingStore;
		this.loadingStore = (async () => {
			let store = {
				devices: /* @__PURE__ */ new Map(),
				legacy: null
			};
			if (this.storePath) try {
				const raw = await (0, node_fs_promises.readFile)(this.storePath, "utf8");
				store = parseConfigStore(JSON.parse(raw));
			} catch {}
			for (const [key, config] of store.devices) store.devices.set(key, normalizeK75Config$1(config));
			if (store.legacy) store.legacy = normalizeK75Config$1(store.legacy);
			this.configStore = store;
			return store;
		})();
		return this.loadingStore;
	}
	/** Offline simulation only. Deliberately lives beside, not inside, hardware code. */
	async readG5PowerInfo(deviceId) {
		const power = powerMetaOf(this.devices.find((item) => item.id === deviceId));
		return {
			success: true,
			supported: true,
			zonesWiredOnly: power.zonesWiredOnly === true,
			evidence: power.evidence,
			protection: null,
			message: "模拟环境：灯区与电量为模拟数据，不代表真实硬件或已验证映射。",
			zones: (power.lightZones ?? []).map((z) => ({
				...z,
				fields: { ...z.fields }
			}))
		};
	}
	async readG5Zones(deviceId) {
		const device = this.devices.find((item) => item.id === deviceId);
		if (!device || !device.connected) return {
			success: false,
			message: "设备未连接（模拟）"
		};
		await delay$1(65);
		return {
			success: true,
			zones: clone$1(await this.ensureMockPowerZones(device)),
			zoneSnapshot: "mock-only",
			message: "已读取模拟灯区（不代表硬件实时值）"
		};
	}
	async applyG5Zones(payload) {
		const device = this.devices.find((item) => item.id === payload?.deviceId);
		if (!device || !device.connected) return {
			success: false,
			message: "设备未连接（模拟）"
		};
		if (!payload.patch || typeof payload.patch !== "object" || Array.isArray(payload.patch)) return {
			success: false,
			message: "灯区参数无效"
		};
		const queue = this.mockPowerQueue.then(async () => {
			const power = powerMetaOf(device);
			let zones = await this.ensureMockPowerZones(device);
			if (payload.baseSnapshot !== void 0 && payload.baseSnapshot !== "mock-only") return {
				success: false,
				message: "配置在确认后发生变化，请重新读取后再应用。"
			};
			if (power.evidence === "inferred" && payload.acknowledgedInferred !== true) return {
				success: false,
				message: "模拟同代实验模式：请先勾选确认实验模式后再应用。"
			};
			const patch = payload.patch;
			for (const key of Object.keys(patch)) {
				const rawZone = patch[key];
				if (rawZone === void 0) continue;
				const zone = (power.lightZones ?? []).find((item) => item.id === key);
				if (!zone) return {
					success: false,
					message: `该机型没有可写的灯区：${key}`
				};
				if (!rawZone || typeof rawZone !== "object" || Array.isArray(rawZone)) return {
					success: false,
					message: `灯区 ${key} 参数无效`
				};
				if (Object.keys(rawZone).length === 0) continue;
				for (const [field, rawValue] of Object.entries(rawZone)) {
					if (rawValue === void 0) continue;
					const range = zone.fields[field];
					if (!range) return {
						success: false,
						message: `灯区 ${key} 未开放字段：${field}`
					};
					if (typeof rawValue !== "number" || !Number.isInteger(rawValue) || rawValue < range.min || rawValue > range.max) return {
						success: false,
						message: `灯区 ${key}.${field} 必须为 ${range.min}..${range.max} 的整数。`
					};
				}
			}
			const next = Object.fromEntries(Object.entries(await this.ensureMockPowerZones(device)).map(([id, values]) => [id, { ...values }]));
			for (const [key, rawZone] of Object.entries(patch)) if (rawZone !== void 0) next[key] = {
				...next[key],
				...rawZone
			};
			await this.saveMockPowerState(device, next);
			await delay$1(180);
			zones = next;
			this.mockPowerStates.set(device.id, next);
			return {
				success: true,
				zones: clone$1(zones),
				zoneSnapshot: "mock-only",
				message: "模拟设备已应用所选灯区；此处只演示交互流程，不代表硬件写入。"
			};
		});
		this.mockPowerQueue = queue.then(() => void 0, () => void 0);
		return queue;
	}
	async ensureMockPowerZones(device) {
		const existing = this.mockPowerStates.get(device.id);
		if (existing) return existing;
		if (this.mockPowerHydrating) {
			await this.mockPowerHydrating;
			return this.mockPowerStates.get(device.id) ?? {};
		}
		this.mockPowerHydrating = (async () => {
			const modelKey = modelKeyOfDevice(device);
			const power = powerMetaOf(device);
			const fixture = modelKey === "mk75" ? { side: {
				mode: 1,
				color: 5,
				brightness: 3,
				speed: 2
			} } : modelKey === "k98" ? {
				side: {
					mode: 3,
					color: 2,
					brightness: 3
				},
				top: { mode: 1 }
			} : {
				side: {
					mode: 2,
					color: 4,
					brightness: 3,
					speed: 2
				},
				ambient: {
					mode: 1,
					color: 0,
					brightness: 3,
					speed: 2
				}
			};
			let saved = {};
			if (this.storePath) try {
				const raw = JSON.parse(await (0, node_fs_promises.readFile)(this.storePath + ".g5-zones." + device.id + ".json", "utf8"));
				if (raw && typeof raw === "object" && !Array.isArray(raw)) saved = raw;
			} catch {}
			const hydrated = {};
			const spec = power.lightZones ?? [];
			for (const [id, rawZone] of Object.entries(saved)) {
				const zone = spec.find((item) => item.id === id);
				if (!zone || !rawZone || typeof rawZone !== "object" || Array.isArray(rawZone)) continue;
				const fields = {};
				for (const [field, rawValue] of Object.entries(rawZone)) {
					const range = zone.fields[field];
					if (range && typeof rawValue === "number" && Number.isInteger(rawValue) && rawValue >= range.min && rawValue <= range.max) fields[field] = rawValue;
				}
				hydrated[id] = fields;
			}
			this.mockPowerStates.set(device.id, {
				...fixture,
				...hydrated
			});
		})();
		try {
			await this.mockPowerHydrating;
		} finally {
			this.mockPowerHydrating = null;
		}
		return this.mockPowerStates.get(device.id) ?? {};
	}
	async saveMockPowerState(device, zones) {
		if (!this.storePath) return;
		const path = this.storePath + ".g5-zones." + device.id + ".json";
		await (0, node_fs_promises.mkdir)((0, node_path.dirname)(path), { recursive: true });
		const temp = path + "." + process.pid + "." + Date.now() + ".tmp";
		await (0, node_fs_promises.writeFile)(temp, JSON.stringify(zones), "utf8");
		try {
			await (0, node_fs_promises.rename)(temp, path);
		} catch (error) {
			await require_preload_helper.__vitePreload(() => import("node:fs/promises").then((fs) => fs.rm(temp, { force: true }).catch(() => void 0)), void 0);
			throw error;
		}
	}
	/** Resolves one device's config (per-device section -> legacy fallback -> defaults). */
	async configFor(deviceId) {
		return resolveDeviceConfig(await this.loadConfigStore(), deviceId);
	}
	saveQueue = Promise.resolve();
	savePending = false;
	/** Coalesced atomic persist of the whole device map (v2 store). */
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
					const payload = serializeConfigStore(store);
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
function isDeviceConfig$1(value) {
	if (typeof value !== "object" || value === null) return false;
	const config = value;
	if (typeof config.lighting !== "object" || config.lighting === null) return false;
	if (typeof config.remap !== "object" || config.remap === null) return false;
	if (!Array.isArray(config.macros) || config.macros.length !== 15) return false;
	if (typeof config.screen !== "object" || config.screen === null) return false;
	const remap = config.remap;
	if (!Array.isArray(remap.profiles) || remap.profiles.length === 0) return false;
	if (typeof remap.activeProfileId !== "string") return false;
	return true;
}
/**
* K75-specific migrations applied ON TOP of kit/main/config-store's
* parseConfigStore (which already ran normalizeLoadedConfig for the shared
* music/strips/settings/clock-frame upgrades; do not repeat those here).
*/
function normalizeK75Config$1(parsed) {
	if (!parsed.lighting || typeof parsed.lighting !== "object") return parsed;
	if (!parsed.settings || typeof parsed.settings !== "object") parsed.settings = createDefaultConfig().settings;
	if (parsed.lighting.perKey && parsed.lighting.perKey.version !== 2) {
		parsed.lighting.perKey.colors = {};
		parsed.lighting.perKey.version = 2;
		if (parsed.lighting.custom) parsed.lighting.custom.colors = {};
	}
	if (parsed.remap && Array.isArray(parsed.remap.profiles) && parsed.remap.layoutVersion !== 2) {
		for (const profile of parsed.remap.profiles) profile.layers = {
			default: {},
			fn1: {},
			fn2: {},
			tap: {}
		};
		parsed.remap.layoutVersion = 2;
		parsed.settings.wasdSwap = false;
		parsed.settings.wasdSwapBackup = null;
	}
	normalizeLightingEffectIds(parsed.lighting);
	return parsed;
}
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
// module-src/keyboard-lingbao-g5/main/transport/node-host-transport.ts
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
var NodeHostTransport = class {
	storePath;
	options;
	proc = null;
	seq = 0;
	pending = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	screenProgressListeners = /* @__PURE__ */ new Set();
	inputListeners = /* @__PURE__ */ new Set();
	refreshingDevices = false;
	devices = [];
	configStore = null;
	starting = null;
	winLockEnabled = false;
	transportLabel = "node";
	constructor(storePath, options) {
		this.storePath = storePath;
		this.options = options;
	}
	async ensureStarted() {
		if (this.proc && !this.proc.killed) return;
		if (this.starting) return this.starting;
		const nodeHostPath = this.options.nodeHostPath;
		if (!nodeHostPath) throw new Error("未配置键盘 Node HID 主机");
		this.starting = (async () => {
			const proc = createNodeHostLink(nodeHostPath, { env: this.options.nodeHostEnv });
			this.proc = proc;
			proc.on("error", (error) => {
				for (const p of this.pending.values()) {
					clearTimeout(p.timer);
					p.reject(error instanceof Error ? error : new Error(String(error)));
				}
				this.pending.clear();
				this.proc = null;
			});
			proc.on("exit", () => {
				for (const p of this.pending.values()) {
					clearTimeout(p.timer);
					p.reject(/* @__PURE__ */ new Error("2InHub HID host 已退出"));
				}
				this.pending.clear();
				this.proc = null;
			});
			(0, node_readline.createInterface)({ input: proc.stderr }).on("line", (line) => {
				if (line.trim()) console.warn(`[hid-host] ${line.trim()}`);
			});
			(0, node_readline.createInterface)({ input: proc.stdout }).on("line", (line) => {
				if (!line.trim()) return;
				try {
					const message = JSON.parse(line);
					if (message.event === "screen_progress") {
						const payload = message.payload ?? {};
						const progress = typeof payload.progress === "number" ? payload.progress : NaN;
						if (!Number.isFinite(progress)) return;
						const update = {
							deviceId: typeof payload.deviceId === "string" ? payload.deviceId : "",
							progress: Math.max(0, Math.min(1, progress)),
							frameIndex: typeof payload.frameIndex === "number" ? payload.frameIndex : 0,
							frameCount: typeof payload.frameCount === "number" ? payload.frameCount : 0
						};
						for (const listener of this.screenProgressListeners) listener(update);
						return;
					}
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
				} catch {}
			});
			if (this.winLockEnabled) this.sendLine({
				cmd: "win_lock_set",
				enabled: true
			});
		})();
		try {
			await this.starting;
		} finally {
			this.starting = null;
		}
	}
	async request(payload, timeoutMs = 12e3) {
		await this.ensureStarted();
		const proc = this.proc;
		if (!proc) throw new Error("2InHub HID host 未启动");
		const id = ++this.seq;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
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
			vendorId: item.connection === "wireless" ? 13652 : 9610,
			productId: item.connection === "wireless" ? 64009 : 268,
			connected: Boolean(item.connected),
			capabilities: [
				"lighting",
				"perkey",
				"remap",
				"macro",
				"settings"
			],
			batteryPercent: typeof item.batteryPercent === "number" && Number.isFinite(item.batteryPercent) ? Math.max(0, Math.min(100, Math.round(item.batteryPercent))) : null,
			charging: item.charging === true,
			batteryState: typeof item.batteryState === "string" ? item.batteryState : void 0,
			batteryLow: item.batteryLow === true,
			batteryUpdatedAt: typeof item.batteryUpdatedAt === "number" && Number.isFinite(item.batteryUpdatedAt) ? item.batteryUpdatedAt : void 0,
			powerUnlocked: item.powerUnlocked === true,
			firmware: item.firmware || "未知",
			connection: item.connection === "wireless" ? "wireless" : item.connection === "wired" ? "usb" : "offline",
			ledCount: item.ledCount || 126,
			transport: this.transportLabel
		}));
	}
	async readG5PowerInfo(deviceId) {
		try {
			const reply = await this.request({
				cmd: "g5_power_info",
				deviceId
			}, 8e3);
			return {
				success: reply.ok === true && reply.supported === true,
				supported: reply.supported === true,
				message: typeof reply.message === "string" ? reply.message : void 0,
				zonesWiredOnly: reply.zonesWiredOnly === true || void 0,
				evidence: typeof reply.evidence === "string" ? reply.evidence : void 0,
				protection: typeof reply.protection === "string" ? reply.protection : null,
				zones: Array.isArray(reply.zones) ? reply.zones : void 0
			};
		} catch (error) {
			return {
				success: false,
				supported: false,
				message: `读取灯区定义失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async readG5Zones(deviceId) {
		try {
			const reply = await this.request({
				cmd: "g5_zones_read",
				deviceId
			}, 4e4);
			return {
				success: reply.ok === true && reply.zones !== void 0 && reply.zones !== null,
				message: typeof reply.message === "string" ? reply.message : void 0,
				zones: reply.zones,
				zoneSnapshot: typeof reply.zoneSnapshot === "string" ? reply.zoneSnapshot : void 0,
				state: typeof reply.batteryState === "string" ? reply.batteryState : void 0
			};
		} catch (error) {
			return {
				success: false,
				message: `读取灯区失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async applyG5Zones(payload) {
		try {
			if (!payload || typeof payload.deviceId !== "string" || !payload.patch || typeof payload.patch !== "object" || Array.isArray(payload.patch)) return {
				success: false,
				message: "灯区参数无效"
			};
			const reply = await this.request({
				cmd: "g5_zones_write",
				deviceId: payload.deviceId,
				patch: payload.patch,
				baseSnapshot: payload.baseSnapshot,
				acknowledgedInferred: payload.acknowledgedInferred === true
			}, 4e4);
			return {
				success: reply.ok === true && reply.zones !== void 0 && reply.zones !== null,
				message: typeof reply.message === "string" ? reply.message : void 0,
				zones: reply.zones,
				zoneSnapshot: typeof reply.zoneSnapshot === "string" ? reply.zoneSnapshot : void 0
			};
		} catch (error) {
			return {
				success: false,
				message: `灯区操作失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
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
	async readConfig(deviceId) {
		await delay(80);
		return clone(await this.configFor(deviceId));
	}
	async applyConfig(deviceId, config) {
		const started = Date.now();
		if (!isDeviceConfig(config)) return {
			success: false,
			message: "配置内容无效，已取消写入"
		};
		const store = await this.loadConfigStore();
		const previous = store.devices.get(deviceId) ?? store.legacy ?? null;
		store.devices.set(deviceId, config);
		await this.saveConfigStore();
		this.syncWinLockFromStore();
		const stripsOnly = previous !== null && configCoreKey(previous) === configCoreKey(config) && JSON.stringify(previous.lighting.strips) !== JSON.stringify(config.lighting.strips);
		const result = await this.dispatchLighting(deviceId, config.lighting, config.lighting.mode !== "off", stripsOnly);
		if (!result.success) return result;
		return {
			success: true,
			message: result.message || "配置已写入键盘",
			readAt: (/* @__PURE__ */ new Date()).toISOString(),
			durationMs: Date.now() - started
		};
	}
	async persistConfig(deviceId, config) {
		if (!isDeviceConfig(config)) return {
			success: false,
			message: "配置内容无效，已取消保存"
		};
		(await this.loadConfigStore()).devices.set(deviceId, config);
		await this.saveConfigStore();
		this.syncWinLockFromStore();
		return {
			success: true,
			message: "已保存到本机",
			readAt: (/* @__PURE__ */ new Date()).toISOString()
		};
	}
	async applySettings(deviceId, settings, lighting) {
		const started = Date.now();
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接，设置未写入键盘"
		};
		const payload = toDeviceSettingsPayload(normalizeSettingsConfig(settings));
		try {
			const reply = await this.request({
				cmd: "settings_apply",
				deviceId,
				...payload,
				baseEffect: stripBaseEffect(lighting, lighting.mode !== "off"),
				strips: stripsPayload(lighting)
			}, 2e4);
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
	async readBattery(deviceId) {
		try {
			const reply = await this.request({
				cmd: "battery_read",
				deviceId
			}, 8e3);
			const rawPercent = reply.batteryPercent;
			const percent = typeof rawPercent === "number" && Number.isInteger(rawPercent) && rawPercent >= 0 && rawPercent <= 100 ? rawPercent : null;
			return {
				success: reply.ok && percent !== null,
				percent,
				charging: reply.charging === true,
				state: typeof reply.batteryState === "string" ? reply.batteryState : void 0,
				message: reply.message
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
	async syncClock(deviceId) {
		const started = Date.now();
		if (!this.devices.find((item) => item.id === deviceId)?.connected) return {
			success: false,
			message: "设备未连接，无法同步屏幕时间"
		};
		try {
			const reply = await this.request({
				cmd: "clock_sync",
				deviceId
			}, 1e4);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已同步当前时间到键盘" : "同步时间失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `同步时间失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async setWinLock(_deviceId, enabled) {
		const started = Date.now();
		try {
			const reply = await this.request({
				cmd: "win_lock_set",
				enabled
			}, 5e3);
			if (reply.ok) this.winLockEnabled = enabled;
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
	async applyKeymap(deviceId, request) {
		const started = Date.now();
		try {
			const reply = await this.request({
				cmd: "keymap_apply",
				deviceId,
				layer: request.layer,
				bindings: request.bindings,
				macros: request.macros,
				resetKeys: request.resetKeys ?? [],
				forceMacros: request.forceMacros ?? false
			}, 3e4);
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
			cmd: "keymap_read",
			deviceId,
			...layers && layers.length > 0 ? { layers } : {}
		}, 2e4);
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
				cmd: "record_start",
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
			const reply = await this.request({ cmd: "record_stop" }, 4e3);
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
				cmd: "restore_layer",
				deviceId,
				layer
			}, 3e4);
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
				cmd: "restore_keymaps",
				deviceId
			}, 6e4);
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
	async dispatchLighting(deviceId, lighting, powerOn, stripsOnly = false) {
		const started = Date.now();
		try {
			const strips = stripsPayload(lighting);
			const baseEffect = stripBaseEffect(lighting, powerOn);
			let reply;
			if (stripsOnly) reply = await this.request({
				cmd: "strips",
				deviceId,
				strips,
				baseEffect
			}, 3e4);
			else if (!powerOn || lighting.mode === "off") reply = await this.request({
				cmd: "off",
				deviceId,
				strips
			});
			else if (lighting.mode === "basic") reply = await this.request({
				cmd: "effect",
				deviceId,
				effectId: lighting.basic.effectId,
				brightness: lighting.basic.brightness,
				speed: lighting.basic.speed,
				rainbow: lighting.basic.rainbow,
				color: lighting.basic.color,
				strips
			});
			else if (lighting.mode === "firmware") reply = await this.request({
				cmd: "effect",
				deviceId,
				effectId: lighting.firmware.effectId,
				brightness: lighting.firmware.brightness,
				speed: lighting.firmware.speed,
				rainbow: false,
				color: "#FFFFFF",
				strips
			});
			else if (lighting.mode === "perkey") reply = await this.request({
				cmd: "perkey",
				deviceId,
				colors: lighting.perKey.colors,
				brightness: 100,
				speed: 50,
				strips
			});
			else reply = await this.request({
				cmd: "strips",
				deviceId,
				strips,
				baseEffect
			}, 3e4);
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
			const current = await this.configFor(deviceId).catch(() => null);
			const strips = current ? stripsPayload(current.lighting) : void 0;
			let reply;
			if (request.mode === "off") reply = await this.request({
				cmd: "off",
				deviceId,
				...strips ? { strips } : {}
			});
			else if (request.mode === "perkey" && request.colors) reply = await this.request({
				cmd: "perkey",
				deviceId,
				colors: hexMapFromRgb(request.colors),
				...strips ? { strips } : {}
			});
			else if (request.mode === "static" && request.colors) {
				const first = Object.values(request.colors)[0];
				reply = await this.request({
					cmd: "static",
					deviceId,
					color: first ? rgbToHex(first) : "#FFFFFF",
					brightness: request.brightness ?? 100,
					...strips ? { strips } : {}
				});
			} else reply = await this.request({
				cmd: "off",
				deviceId,
				...strips ? { strips } : {}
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
			cmd: "stream_stop",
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
				cmd: "music_start",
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
				cmd: "music_stop",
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
				cmd: "music_status",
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
				cmd: "gif_start",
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
				cmd: "gif_update",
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
				cmd: "gif_stop",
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
				cmd: "gif_status",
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
	async sendScreen(deviceId, frames, intervalMs) {
		const started = Date.now();
		try {
			const timeout = Math.max(3e4, frames.length * 15e3 + intervalMs * frames.length + 15e3);
			const reply = await this.request({
				cmd: "screen_send",
				deviceId,
				intervalMs,
				frames
			}, timeout);
			return {
				success: reply.ok,
				message: reply.message || (reply.ok ? "已下发到屏幕" : "下发到屏幕失败"),
				readAt: (/* @__PURE__ */ new Date()).toISOString(),
				durationMs: Date.now() - started
			};
		} catch (error) {
			return {
				success: false,
				message: `下发到屏幕失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	onScreenProgress(listener) {
		this.screenProgressListeners.add(listener);
		return () => {
			this.screenProgressListeners.delete(listener);
		};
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
		this.screenProgressListeners.clear();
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
	}
	snapshot() {
		return this.devices.map((device) => ({
			...device,
			capabilities: [...device.capabilities]
		}));
	}
	loadingStore = null;
	/** Loads the versioned per-device store (v2) or migrates a legacy single config once. */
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
				store = parseConfigStore(JSON.parse(raw));
			} catch {}
			for (const [key, config] of store.devices) store.devices.set(key, normalizeK75Config(config));
			if (store.legacy) store.legacy = normalizeK75Config(store.legacy);
			this.configStore = store;
			this.syncWinLockFromStore();
			return store;
		})();
		return this.loadingStore;
	}
	/** Resolves one device's config (per-device section -> legacy fallback -> defaults). */
	async configFor(deviceId) {
		return resolveDeviceConfig(await this.loadConfigStore(), deviceId);
	}
	/**
	* Host-side Win lock is process-wide. Replay it when ANY device section says
	* enabled (or the legacy fallback does before per-device sections exist).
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
			cmd: "win_lock_set",
			enabled: true
		});
	}
	saveQueue = Promise.resolve();
	savePending = false;
	/** Coalesced atomic persist of the whole device map. */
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
					const payload = serializeConfigStore(store);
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
/**
* K75-specific migrations applied ON TOP of kit/main/config-store's
* parseConfigStore (which already ran normalizeLoadedConfig for the shared
* music/strips/settings/clock-frame upgrades — do not repeat those here, or
* legacy speed values would be converted twice):
*  - old 100-key layout -> 97-key layout: stale local assignments are cleared;
*  - LED map corrected: old per-key colors / custom colors are cleared;
*  - retired lighting effect IDs normalized to the current catalog.
*/
function normalizeK75Config(parsed) {
	if (!parsed.lighting || typeof parsed.lighting !== "object") return parsed;
	if (!parsed.settings || typeof parsed.settings !== "object") parsed.settings = createDefaultConfig().settings;
	if (parsed.lighting.perKey && parsed.lighting.perKey.version !== 2) {
		parsed.lighting.perKey.colors = {};
		parsed.lighting.perKey.version = 2;
		if (parsed.lighting.custom) parsed.lighting.custom.colors = {};
	}
	if (parsed.remap && Array.isArray(parsed.remap.profiles) && parsed.remap.layoutVersion !== 2) {
		for (const profile of parsed.remap.profiles) profile.layers = {
			default: {},
			fn1: {},
			fn2: {},
			tap: {}
		};
		parsed.remap.layoutVersion = 2;
		parsed.settings.wasdSwap = false;
		parsed.settings.wasdSwapBackup = null;
	}
	normalizeLightingEffectIds(parsed.lighting);
	return parsed;
}
function stripsPayload(lighting) {
	return {
		ambient: {
			...DEFAULT_STRIP_LIGHTING,
			...lighting.strips?.ambient ?? {}
		},
		side: {
			...DEFAULT_STRIP_LIGHTING,
			...lighting.strips?.side ?? {}
		}
	};
}
function stripBaseEffect(lighting, powerOn) {
	const parseEffectId = (value, fallback) => {
		const parsed = Number.parseInt(value, 10);
		return Number.isFinite(parsed) ? Math.max(0, Math.min(255, parsed)) : fallback;
	};
	const quantizeBrightness = (value) => Math.round(Math.min(100, Math.max(0, value)) / 100 * 5) * 4;
	const quantizeSpeed = (value) => Math.round(Math.min(100, Math.max(0, value)) / 100 * 5);
	if (!powerOn || lighting.mode === "off") return {
		effectId: 0,
		brightness: 16,
		speed: 2,
		rainbow: false
	};
	if (lighting.mode === "firmware") return {
		effectId: parseEffectId(lighting.firmware.effectId, 1),
		brightness: quantizeBrightness(lighting.firmware.brightness),
		speed: quantizeSpeed(lighting.firmware.speed),
		rainbow: false
	};
	if (lighting.mode === "perkey") return {
		effectId: 21,
		brightness: 20,
		speed: 2,
		rainbow: false
	};
	return {
		effectId: parseEffectId(lighting.basic.effectId, 1),
		brightness: quantizeBrightness(lighting.basic.brightness),
		speed: quantizeSpeed(lighting.basic.speed),
		rainbow: lighting.basic.rainbow
	};
}
function configCoreKey(config) {
	return JSON.stringify({
		...config,
		lighting: {
			...config.lighting,
			strips: void 0
		}
	});
}
function hexMapFromRgb(colors) {
	const out = {};
	for (const [led, rgb] of Object.entries(colors)) out[Number(led)] = rgbToHex(rgb);
	return out;
}
function rgbToHex({ r, g, b }) {
	const toHex = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}
function isDeviceConfig(value) {
	if (typeof value !== "object" || value === null) return false;
	const config = value;
	if (typeof config.lighting !== "object" || config.lighting === null) return false;
	if (typeof config.remap !== "object" || config.remap === null) return false;
	if (!Array.isArray(config.macros) || config.macros.length !== 15) return false;
	if (typeof config.screen !== "object" || config.screen === null) return false;
	const remap = config.remap;
	if (!Array.isArray(remap.profiles) || remap.profiles.length === 0) return false;
	if (typeof remap.activeProfileId !== "string") return false;
	return true;
}
// module-src/keyboard-lingbao-g5/main/backend.ts
function createTransport(storePath, context) {
	if (selectKeyboardTransport(Reflect.get(globalThis, "process")?.env ?? {}) === "mock") return new MockTransport(storePath);
	return new NodeHostTransport(storePath, {
		nodeHostPath: requireNodeKeyboardHost(context.moduleDir),
		nodeHostEnv: {
			TWOINHUB_MODULE_ID: context.moduleId,
			TWOINHUB_DEVICE_COORDINATION_DIR: (0, node_path.join)(context.userDataDir, "device-coordination")
		}
	});
}
/**
* Keyboard feature-module Electron backend entry (merged Lingbao G5 family: K75 / K87 / K98 / MK75).
* Shared device service / GIF pipeline / command map come from module-src/kit;
* the real HID path is the generic SinoWealth G5 Node host (or explicit mock for offline debugging).
*/
async function activate(context) {
	return activateKeyboardModule(context, {
		createTransport,
		ledCount: 126,
		macroSlots: 15,
		legacyModelDataDirs: [
			"lingbao-k75",
			"lingbao-k87",
			"lingbao-k98",
			"lingbao-mk75"
		],
		profileModels: () => require_gif_decoder.MODEL_DEFINITIONS.map((definition) => ({
			modelKey: definition.key,
			modelName: definition.displayName,
			resolveKeyLabel: layoutKeyLabelResolver(definition.slots),
			matchesDevice: (device) => require_gif_decoder.findModelDefinition(device.model || device.name).key === definition.key
		}))
	});
}
exports.activate = activate;
