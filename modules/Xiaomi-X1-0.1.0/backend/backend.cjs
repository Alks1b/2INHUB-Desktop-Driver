Object.defineProperties(exports, {
	__esModule: { value: true },
	[Symbol.toStringTag]: { value: "Module" }
});
let node_child_process = require("node:child_process");
let node_fs_promises = require("node:fs/promises");
let node_path = require("node:path");
let electron = require("electron");
const require_macros = require("./chunks/macros-BXH0p0mH.cjs");
let node_fs = require("node:fs");
let node_events = require("node:events");
let node_stream = require("node:stream");
// src/shared/profiles.ts
/** Module event emitted after its config library changed (rename / remove / overwrite). */
var PROFILE_CHANGED_EVENT = "profiles.changed";
// module-src/mouse-xiaomi-x1/main/config-store.ts
function sanitizeColors(raw) {
	if (!Array.isArray(raw) || raw.length === 0) return [...require_macros.DEFAULT_STAGE_COLORS];
	return raw.slice(0, 8).map((c, i) => typeof c === "string" && /^#?[0-9a-f]{6}$/i.test(c.trim()) ? c.trim() : require_macros.DEFAULT_STAGE_COLORS[i % require_macros.DEFAULT_STAGE_COLORS.length]);
}
/**
* Module-scoped persisted metadata (stage color fallback, Home skin choice and the local
* macro library). Device parameters themselves are read from the mouse hardware.
* All disk writes are serialized and atomic (`.tmp` + rename).
*/
var MouseStateStore = class {
	state;
	writeQueue = Promise.resolve();
	file;
	constructor(userDataDir) {
		const dir = (0, node_path.join)(userDataDir, "mouse-xiaomi-x1");
		(0, node_fs.mkdirSync)(dir, { recursive: true });
		this.file = (0, node_path.join)(dir, "state.json");
		this.state = this.load();
	}
	load() {
		try {
			if ((0, node_fs.existsSync)(this.file)) {
				const raw = JSON.parse((0, node_fs.readFileSync)(this.file, "utf8"));
				const legacyColors = sanitizeColors(raw.stageColors);
				const byProfile = {};
				if (raw.stageColorsByProfile && typeof raw.stageColorsByProfile === "object") {
					for (const [k, v] of Object.entries(raw.stageColorsByProfile)) if (Array.isArray(v) && v.length > 0) byProfile[k] = sanitizeColors(v);
				}
				if (Object.keys(byProfile).length === 0 && Array.isArray(raw.stageColors) && raw.stageColors.length > 0) for (const pid of [
					1,
					2,
					3,
					4
				]) byProfile[String(pid)] = [...legacyColors];
				return {
					stageColors: legacyColors,
					stageColorsByProfile: byProfile,
					skinIndexByDevice: raw.skinIndexByDevice && typeof raw.skinIndexByDevice === "object" ? { ...raw.skinIndexByDevice } : {},
					macros: require_macros.normalizeMacroList(raw.macros),
					macroBindings: require_macros.normalizeMacroBindingMap(raw.macroBindings),
					macroLastSyncedSignature: typeof raw.macroLastSyncedSignature === "string" ? raw.macroLastSyncedSignature : null
				};
			}
		} catch {}
		return {
			stageColors: [...require_macros.DEFAULT_STAGE_COLORS],
			stageColorsByProfile: {},
			skinIndexByDevice: {},
			macros: [],
			macroBindings: {},
			macroLastSyncedSignature: null
		};
	}
	persist() {
		const snapshot = JSON.stringify(this.state, null, 2);
		const file = this.file;
		const write = this.writeQueue.then(() => {
			(0, node_fs.mkdirSync)((0, node_path.dirname)(file), { recursive: true });
			const tmp = `${file}.tmp`;
			(0, node_fs.writeFileSync)(tmp, snapshot, "utf8");
			(0, node_fs.renameSync)(tmp, file);
		});
		this.writeQueue = write.catch(() => void 0);
		return write;
	}
	getStageColors(profileId) {
		if (profileId !== void 0) {
			const perProfile = this.state.stageColorsByProfile[String(profileId)];
			if (perProfile && perProfile.length > 0) return [...perProfile];
		}
		return [...this.state.stageColors];
	}
	getAllStageColorsByProfile() {
		return JSON.parse(JSON.stringify(this.state.stageColorsByProfile));
	}
	async updateStageColorsFromStages(stages, profileId) {
		if (!stages || stages.length === 0) return;
		const previousStageColors = [...this.state.stageColors];
		const previousByProfile = JSON.parse(JSON.stringify(this.state.stageColorsByProfile));
		const next = profileId !== void 0 ? this.getStageColors(profileId) : [...this.state.stageColors];
		stages.forEach((stage, index) => {
			if (!stage || typeof stage.color !== "string" || !stage.color) return;
			const slotIndex = typeof stage.id === "number" && stage.id >= 1 && stage.id <= 8 ? stage.id - 1 : index;
			next[slotIndex] = stage.color;
		});
		this.state.stageColors = [...next];
		if (profileId !== void 0) this.state.stageColorsByProfile[String(profileId)] = [...next];
		try {
			await this.persist();
		} catch (error) {
			this.state.stageColors = previousStageColors;
			this.state.stageColorsByProfile = previousByProfile;
			throw error;
		}
	}
	getSkinIndex(deviceId) {
		const v = this.state.skinIndexByDevice[deviceId];
		return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
	}
	setSkinIndex(deviceId, skinIndex) {
		this.state.skinIndexByDevice[deviceId] = skinIndex;
		return this.persist();
	}
	getMacros() {
		return require_macros.normalizeMacroList(this.state.macros).map((m) => ({
			...m,
			entries: m.entries.map((e) => ({ ...e }))
		}));
	}
	async setMacros(macros) {
		const previous = this.state.macros;
		this.state.macros = require_macros.normalizeMacroList(macros);
		try {
			await this.persist();
		} catch (error) {
			this.state.macros = previous;
			throw error;
		}
		return this.getMacros();
	}
	getMacroLastSyncedSignature() {
		return this.state.macroLastSyncedSignature ?? null;
	}
	async setMacroLastSyncedSignature(sig) {
		const previous = this.state.macroLastSyncedSignature;
		this.state.macroLastSyncedSignature = sig;
		try {
			await this.persist();
		} catch (error) {
			this.state.macroLastSyncedSignature = previous;
			throw error;
		}
	}
	async saveMacros(macros) {
		const previous = this.state.macros;
		this.state.macros = require_macros.normalizeMacroList(macros);
		try {
			await this.persist();
		} catch (error) {
			this.state.macros = previous;
			throw error;
		}
		return this.getMacros();
	}
	getMacroBindings() {
		return JSON.parse(JSON.stringify(this.state.macroBindings));
	}
	async setMacroBindings(map) {
		const previous = this.state.macroBindings;
		this.state.macroBindings = require_macros.normalizeMacroBindingMap(map);
		try {
			await this.persist();
		} catch (error) {
			this.state.macroBindings = previous;
			throw error;
		}
		return this.getMacroBindings();
	}
	async removeMacroFromBindings(macroId) {
		const previous = this.state.macroBindings;
		this.state.macroBindings = require_macros.removeMacroFromBindingMap(this.state.macroBindings, macroId);
		try {
			await this.persist();
		} catch (error) {
			this.state.macroBindings = previous;
			throw error;
		}
		return this.getMacroBindings();
	}
};
// module-src/mouse-xiaomi-x1/main/profile-library.ts
var EMPTY = {
	version: 1,
	models: {}
};
function normalizeDoc(value) {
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
function normalizeMouseProfileLibraryDoc(value) {
	return normalizeDoc(value);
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
/** Per-model config library for the Xiaomi X1 mouse. */
var MouseProfileLibrary = class {
	file;
	doc = EMPTY;
	queue = Promise.resolve();
	constructor(userDataDir) {
		this.file = (0, node_path.join)(userDataDir, "mouse-xiaomi-x1", "profiles.json");
	}
	async load() {
		try {
			const raw = await (0, node_fs_promises.readFile)(this.file, "utf8");
			this.doc = normalizeDoc(JSON.parse(raw));
		} catch {
			this.doc = {
				version: 1,
				models: {}
			};
		}
	}
	configs(modelKey) {
		return this.doc.models[modelKey]?.configs ?? [];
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
// module-src/mouse-xiaomi-x1/main/transport/node-transport.ts
function resolveHostPath(moduleDir) {
	const hostPath = (0, node_path.join)((0, node_path.resolve)(moduleDir), "backend", "hid-host.cjs");
	let ok = false;
	try {
		ok = (0, node_fs.statSync)(hostPath).isFile();
	} catch {
		ok = false;
	}
	if (!ok) throw new Error(`小米鼠标 X1 HID 宿主不存在：${hostPath}（请先构建模块后端）`);
	return hostPath;
}
function normalizeConnection(raw) {
	if (raw === "usb" || raw === "wired") return "usb";
	if (raw === "wireless") return "wireless";
	return "offline";
}
function mapRawDevices(raw) {
	if (!Array.isArray(raw)) return [];
	return raw.map((item, index) => {
		const r = item ?? {};
		const productId = typeof r.productId === "number" ? r.productId : r.connection === "wireless" ? require_macros.MOUSE_WIRELESS_PID : require_macros.MOUSE_WIRED_PID;
		return {
			id: typeof r.id === "string" && r.id ? r.id : `xiaomi-x1:${index}`,
			name: typeof r.name === "string" && r.name ? r.name : require_macros.MOUSE_DISPLAY_NAME,
			model: typeof r.model === "string" && r.model ? r.model : require_macros.MOUSE_MODEL,
			kind: "mouse",
			vendorId: typeof r.vendorId === "number" ? r.vendorId : require_macros.MOUSE_VENDOR_ID,
			productId,
			connected: r.connected !== false,
			capabilities: require_macros.MOUSE_CAPABILITIES,
			batteryPercent: typeof r.batteryPercent === "number" ? r.batteryPercent : null,
			charging: r.charging === true,
			firmware: typeof r.firmware === "string" && r.firmware ? r.firmware : "未知",
			connection: normalizeConnection(r.connection),
			ledCount: 1,
			transport: "node"
		};
	});
}
/**
* JSON-lines bridge to `backend/hid-host.cjs` running in an Electron `utilityProcess`
* (same pattern as keyboard NodeHostTransport, mapped for kind:'mouse' devices).
*/
var NodeMouseTransport = class {
	moduleDir;
	link = null;
	seq = 0;
	devices = [];
	pending = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	eventListeners = /* @__PURE__ */ new Set();
	disposed = false;
	refreshing = null;
	lastLinkWarning = null;
	lastLatencyMs = null;
	updateMeta(reply) {
		if ("linkWarning" in reply) this.lastLinkWarning = typeof reply.linkWarning === "string" && reply.linkWarning ? reply.linkWarning : null;
		if (typeof reply.latencyMs === "number" && Number.isFinite(reply.latencyMs)) this.lastLatencyMs = reply.latencyMs;
	}
	linkMeta() {
		return {
			linkWarning: this.lastLinkWarning,
			latencyMs: this.lastLatencyMs
		};
	}
	constructor(moduleDir) {
		this.moduleDir = moduleDir;
	}
	async start() {
		await this.refreshDevices();
	}
	ensureLink() {
		if (this.disposed) throw new Error("鼠标模块传输层已释放");
		if (this.link && !this.link.killed) return this.link;
		const child = createNodeHostLink(resolveHostPath(this.moduleDir));
		this.link = child;
		let buffer = "";
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk) => {
			buffer += chunk.toString();
			let idx = buffer.indexOf("\n");
			while (idx >= 0) {
				const line = buffer.slice(0, idx).trim();
				buffer = buffer.slice(idx + 1);
				idx = buffer.indexOf("\n");
				if (line) this.handleLine(line);
			}
		});
		child.on("exit", (...args) => {
			const code = typeof args[0] === "number" ? args[0] : null;
			if (this.link === child) this.link = null;
			for (const [id, entry] of this.pending) {
				clearTimeout(entry.timer);
				entry.reject(/* @__PURE__ */ new Error(`小米鼠标 X1 HID 宿主进程已退出 (code=${code ?? "unknown"})`));
				this.pending.delete(id);
			}
			if (this.devices.some((d) => d.connected)) {
				this.devices = this.devices.map((d) => ({
					...d,
					connected: false,
					connection: "offline"
				}));
				this.notifyDevices();
			}
			if (!this.disposed) this.notifyEvent(require_macros.HOST_EVENT_BACKGROUND_ERROR, {
				title: "鼠标后台服务异常",
				message: "鼠标 HID 服务已退出，操作时会自动重新连接",
				detail: `退出码 ${code ?? "未知"}`
			});
		});
		child.on("error", (...args) => {
			if (this.disposed) return;
			const error = args[0];
			const detail = error instanceof Error ? error.message : String(error);
			this.notifyEvent(require_macros.HOST_EVENT_BACKGROUND_ERROR, {
				title: "鼠标后台服务异常",
				message: "鼠标 HID 服务发生错误",
				detail
			});
		});
		return child;
	}
	handleLine(line) {
		let parsed;
		try {
			parsed = JSON.parse(line);
		} catch {
			return;
		}
		if (!parsed || typeof parsed !== "object") return;
		const msg = parsed;
		if (typeof msg.id === "number") {
			const entry = this.pending.get(msg.id);
			if (entry) {
				this.pending.delete(msg.id);
				clearTimeout(entry.timer);
				entry.resolve(msg);
			}
			return;
		}
		if (msg.event === "devices_changed" && msg.payload) {
			const incoming = mapRawDevices(msg.payload.devices);
			if (incoming.length) {
				this.devices = incoming;
				this.notifyDevices();
			}
			return;
		}
		if (typeof msg.event === "string" && msg.payload && typeof msg.payload === "object") this.notifyEvent(msg.event, msg.payload);
	}
	notifyEvent(event, payload) {
		for (const listener of this.eventListeners) try {
			listener(event, payload);
		} catch {}
	}
	notifyDevices() {
		const snapshot = this.snapshot();
		for (const l of this.listeners) l(snapshot);
	}
	snapshot() {
		return this.devices.map((d) => ({
			...d,
			capabilities: [...d.capabilities]
		}));
	}
	request(cmd, timeoutMs = 2e4) {
		const child = this.ensureLink();
		const id = ++this.seq;
		const line = JSON.stringify({
			...cmd,
			id
		}) + "\n";
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(/* @__PURE__ */ new Error(`小米鼠标 X1 命令超时：${String(cmd.cmd)}`));
			}, timeoutMs);
			this.pending.set(id, {
				resolve,
				reject,
				timer
			});
			try {
				child.stdin.write(line);
			} catch (error) {
				clearTimeout(timer);
				this.pending.delete(id);
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		});
	}
	async listDevices() {
		return this.snapshot();
	}
	async refreshDevices() {
		if (this.refreshing) return this.refreshing;
		this.refreshing = this.request({ cmd: "refresh" }, 25e3).then((reply) => {
			this.updateMeta(reply);
			const mapped = mapRawDevices(reply.devices);
			if (mapped.length) this.devices = mapped;
			return this.snapshot();
		}).finally(() => {
			this.refreshing = null;
		});
		return this.refreshing;
	}
	async readBattery(_deviceId) {
		const reply = await this.request({ cmd: "battery_read" });
		this.updateMeta(reply);
		if (!reply.ok) throw new Error(reply.message || "读取电量失败");
		if (Array.isArray(reply.devices)) {
			const mapped = mapRawDevices(reply.devices);
			if (mapped.length) this.devices = mapped;
		}
		return {
			batteryPercent: typeof reply.batteryPercent === "number" ? reply.batteryPercent : null,
			charging: reply.charging === true
		};
	}
	async readParams(_deviceId, stageColors) {
		const reply = await this.request({
			cmd: "params_read",
			stageColors
		}, 3e4);
		this.updateMeta(reply);
		if (!reply.ok || !reply.config) throw new Error(reply.message || "读取鼠标参数失败");
		if (Array.isArray(reply.devices)) {
			const mapped = mapRawDevices(reply.devices);
			if (mapped.length) this.devices = mapped;
		}
		return reply.config;
	}
	async readProfileState(_deviceId) {
		const reply = await this.request({ cmd: "profile_state" }, 15e3);
		this.updateMeta(reply);
		if (!reply.ok) throw new Error(reply.message || "读取板载配置档失败");
		return {
			profileId: typeof reply.profileId === "number" ? reply.profileId : 1,
			profileIds: Array.isArray(reply.profileIds) ? reply.profileIds.filter((id) => typeof id === "number" && id > 0) : [1]
		};
	}
	async createProfileSlot(_deviceId, profileId, name) {
		const reply = await this.request({
			cmd: "profile_slot_create",
			profileId,
			name
		}, 15e3);
		this.updateMeta(reply);
		if (!reply.ok) throw new Error(reply.message || "新建板载配置档失败");
		return { profileIds: Array.isArray(reply.profileIds) ? reply.profileIds.filter((id) => typeof id === "number" && id > 0) : [] };
	}
	async deleteProfileSlot(_deviceId, profileId) {
		const reply = await this.request({
			cmd: "profile_slot_delete",
			profileId
		}, 15e3);
		this.updateMeta(reply);
		if (!reply.ok) throw new Error(reply.message || "删除板载配置档失败");
		return { profileIds: Array.isArray(reply.profileIds) ? reply.profileIds.filter((id) => typeof id === "number" && id > 0) : [] };
	}
	async applyParams(_deviceId, patch, stageColors) {
		const reply = await this.request({
			cmd: "params_apply",
			patch,
			stageColors
		}, 45e3);
		this.updateMeta(reply);
		if (!reply.ok || !reply.config) throw new Error(reply.message || "写入鼠标参数失败");
		if (Array.isArray(reply.devices)) {
			const mapped = mapRawDevices(reply.devices);
			if (mapped.length) {
				this.devices = mapped;
				this.notifyDevices();
			}
		}
		return reply.config;
	}
	async resetButtons(_deviceId, _profileId, stageColors) {
		const reply = await this.request({
			cmd: "profile_factory_reset",
			stageColors
		}, 45e3);
		this.updateMeta(reply);
		if (!reply.ok || !reply.config) throw new Error(reply.message || "恢复默认按键失败");
		return reply.config;
	}
	async resetProfile(_deviceId, profileId, stageColors) {
		const reply = await this.request({
			cmd: "profile_reset",
			profileId,
			stageColors
		}, 3e4);
		this.updateMeta(reply);
		if (!reply.ok || !reply.config) throw new Error(reply.message || "重置当前配置失败");
		return reply.config;
	}
	async readMacros(_deviceId) {
		const reply = await this.request({ cmd: "macros_read" }, 12e4);
		this.updateMeta(reply);
		if (!reply.ok || !reply.table) throw new Error(reply.message || "读取鼠标宏表失败");
		return reply.table;
	}
	async readAllButtons(_deviceId) {
		const reply = await this.request({ cmd: "buttons_all_read" }, 3e4);
		this.updateMeta(reply);
		if (!reply.ok || !reply.buttons || typeof reply.buttons !== "object") throw new Error(reply.message || "读取板载按键失败");
		return reply.buttons;
	}
	async syncMacros(_deviceId, macros) {
		const reply = await this.request({
			cmd: "macros_sync",
			macros
		}, 12e4);
		this.updateMeta(reply);
		if (!reply.ok) throw new Error(reply.message || "同步设备宏表失败");
		const r = reply;
		return {
			ok: true,
			synced: Array.isArray(r.synced) ? r.synced : [],
			unchanged: Array.isArray(r.unchanged) ? r.unchanged : [],
			skipped: Array.isArray(r.skipped) ? r.skipped : [],
			updatedButtonCount: typeof r.updatedButtonCount === "number" ? r.updatedButtonCount : 0
		};
	}
	async removeMacroBindings(_deviceId, macroIdNum) {
		const reply = await this.request({
			cmd: "macros_remove",
			macroIdNum
		}, 6e4);
		this.updateMeta(reply);
		if (!reply.ok || !reply.result || typeof reply.result !== "object") throw new Error(reply.message || "清理宏按键绑定失败");
		return reply.result;
	}
	onDevicesChanged(listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
	onEvent(listener) {
		this.eventListeners.add(listener);
		return () => {
			this.eventListeners.delete(listener);
		};
	}
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		for (const entry of this.pending.values()) clearTimeout(entry.timer);
		this.pending.clear();
		const link = this.link;
		this.link = null;
		if (link) {
			try {
				link.stdin.end();
			} catch {}
			setTimeout(() => {
				try {
					link.kill();
				} catch {}
			}, 800).unref?.();
		}
	}
};
// module-src/mouse-xiaomi-x1/main/transport/mock-transport.ts
function cloneStages(stages) {
	return stages.map((s) => ({ ...s }));
}
function cloneButtons(buttons) {
	return buttons.map((b) => ({ ...b }));
}
function makeDefaultButtons(profileId) {
	return require_macros.MOUSE_BUTTON_SLOTS.map(({ id }) => {
		const def = require_macros.defaultActionForSlot(id);
		return {
			profileId,
			buttonId: id,
			type: def.type,
			code: def.code,
			param1: 0,
			param2: 0,
			label: require_macros.describeBinding(def.type, def.code, def.param1, def.param2)
		};
	});
}
/**
* Offline simulation transport (selected explicitly via `TWOINHUB_TRANSPORT=mock`).
* Never touches real HID; models onboard profiles, per-profile stages & bindings, shared
* sensor/lighting/sleep settings and a dynamic device macro table (same diff semantics as real X1).
*/
var MockMouseTransport = class {
	connected = true;
	battery = 78;
	device = {
		id: "xiaomi-x1:mock",
		name: require_macros.MOUSE_DISPLAY_NAME,
		model: require_macros.MOUSE_MODEL,
		kind: "mouse",
		vendorId: require_macros.MOUSE_VENDOR_ID,
		productId: require_macros.MOUSE_WIRELESS_PID,
		connected: true,
		capabilities: [...require_macros.MOUSE_CAPABILITIES],
		batteryPercent: 78,
		charging: false,
		firmware: "V1012",
		connection: "wireless",
		ledCount: 1,
		transport: "mock"
	};
	activeProfileId = 1;
	profileIds = [
		1,
		2,
		3
	];
	lod = 0;
	motionSync = true;
	rippleControl = false;
	angleSnap = false;
	autoSleepEnabled = true;
	sleepTimeSeconds = 300;
	lowBatteryThreshold = 10;
	lighting = {
		enabled: true,
		brightness: 100,
		color: "#FF7A1A"
	};
	sensorCode = 81;
	profiles = /* @__PURE__ */ new Map();
	macroSlots = [];
	listeners = /* @__PURE__ */ new Set();
	constructor() {
		for (const pid of [
			1,
			2,
			3
		]) this.profiles.set(pid, {
			stages: require_macros.DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
				id: i + 1,
				x: dpi,
				y: dpi,
				color: require_macros.DEFAULT_STAGE_COLORS[i % require_macros.DEFAULT_STAGE_COLORS.length]
			})),
			activeStageId: 2,
			xyLinked: true,
			pollingRate: 1e3,
			buttons: makeDefaultButtons(pid)
		});
	}
	async start() {
		this.emitChange();
	}
	currentProfile() {
		const p = this.profiles.get(this.activeProfileId);
		if (!p) throw new Error(`未知配置档 ${this.activeProfileId}`);
		return p;
	}
	buildParams() {
		const p = this.currentProfile();
		return {
			profileId: this.activeProfileId,
			profileIds: [...this.profileIds],
			activeStageId: p.activeStageId,
			stageCount: p.stages.length,
			maxStageCount: 6,
			xyLinked: p.xyLinked,
			stages: cloneStages(p.stages),
			pollingRate: p.pollingRate,
			lod: this.lod,
			motionSync: this.motionSync,
			rippleControl: this.rippleControl,
			angleSnap: this.angleSnap,
			autoSleepEnabled: this.autoSleepEnabled,
			sleepTimeSeconds: this.sleepTimeSeconds,
			lowBatteryThreshold: this.lowBatteryThreshold,
			lighting: { ...this.lighting },
			buttons: cloneButtons(p.buttons),
			sensorCode: this.sensorCode
		};
	}
	assertConnected() {
		if (!this.connected) throw new Error("模拟鼠标当前处于未连接状态");
	}
	linkMeta() {
		return {
			linkWarning: this.connected ? null : "模拟鼠标未连接",
			latencyMs: this.connected ? 9 : null
		};
	}
	async listDevices() {
		return [{
			...this.device,
			connected: this.connected,
			connection: this.connected ? "wireless" : "offline",
			batteryPercent: this.battery
		}];
	}
	async refreshDevices() {
		return this.listDevices();
	}
	async setConnected(connected) {
		this.connected = connected;
		this.device.connected = connected;
		this.emitChange();
		return this.listDevices();
	}
	async readBattery(_deviceId) {
		this.assertConnected();
		return {
			batteryPercent: this.battery,
			charging: false
		};
	}
	async readParams(_deviceId, _stageColors) {
		this.assertConnected();
		return this.buildParams();
	}
	async readProfileState(_deviceId) {
		this.assertConnected();
		return {
			profileId: this.activeProfileId,
			profileIds: [...this.profileIds]
		};
	}
	async createProfileSlot(_deviceId, profileId, _name) {
		this.assertConnected();
		const id = Math.round(profileId);
		if (!Number.isFinite(id) || id < 1 || id > 16) throw new Error("无效的板载配置档编号");
		if (!this.profileIds.includes(id)) {
			this.profileIds.push(id);
			this.profileIds.sort((a, b) => a - b);
			this.profiles.set(id, {
				stages: require_macros.DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
					id: i + 1,
					x: dpi,
					y: dpi,
					color: require_macros.DEFAULT_STAGE_COLORS[i % require_macros.DEFAULT_STAGE_COLORS.length]
				})),
				activeStageId: 2,
				xyLinked: true,
				pollingRate: 1e3,
				buttons: makeDefaultButtons(id)
			});
			this.emitChange();
		}
		return { profileIds: [...this.profileIds] };
	}
	async deleteProfileSlot(_deviceId, profileId) {
		this.assertConnected();
		const id = Math.round(profileId);
		if (!this.profileIds.includes(id)) return { profileIds: [...this.profileIds] };
		if (this.profileIds.length <= 1) throw new Error("至少保留一个板载配置档");
		const idx = this.profileIds.indexOf(id);
		this.profileIds.splice(idx, 1);
		this.profiles.delete(id);
		if (this.activeProfileId === id) this.activeProfileId = this.profileIds[0];
		this.emitChange();
		return { profileIds: [...this.profileIds] };
	}
	async readAllButtons(_deviceId) {
		this.assertConnected();
		const out = {};
		for (const [pid, p] of this.profiles) out[pid] = cloneButtons(p.buttons);
		return out;
	}
	async syncMacros(_deviceId, macros) {
		this.assertConnected();
		const plan = require_macros.planMacroSlotSync(this.macroSlots, macros);
		for (const id of plan.deletes) this.macroSlots = this.macroSlots.filter((s) => s.macroId !== id);
		for (const c of plan.creates) this.macroSlots.push({
			macroId: c.macroId,
			byteSize: c.size,
			name: "YM00",
			data: new Array(c.size).fill(0)
		});
		const synced = [];
		for (const w of plan.writes) {
			const slot = this.macroSlots.find((s) => s.macroId === w.macroId);
			if (!slot) continue;
			if (w.writeName) slot.name = w.name;
			if (w.dataBlock) slot.data = [...w.dataBlock];
			synced.push({
				id: w.localId,
				macroId: w.macroId,
				wroteData: w.writeData,
				wroteName: w.writeName
			});
		}
		this.macroSlots.sort((a, b) => a.macroId - b.macroId);
		return {
			ok: true,
			synced,
			unchanged: plan.unchanged,
			skipped: plan.skipped,
			updatedButtonCount: 0
		};
	}
	async readMacros(_deviceId) {
		this.assertConnected();
		const slots = [...this.macroSlots].sort((a, b) => a.macroId - b.macroId).map((s) => ({
			macroId: s.macroId,
			byteSize: s.byteSize,
			name: s.name,
			data: [...s.data]
		}));
		const usedBytes = slots.reduce((sum, s) => sum + s.byteSize, 0);
		return {
			count: slots.length,
			macroIds: slots.map((s) => s.macroId),
			space: {
				flag: 32,
				totalBytes: require_macros.MACRO_SPACE_TOTAL,
				usedBytes
			},
			slots
		};
	}
	async removeMacroBindings(_deviceId, macroIdNum) {
		this.assertConnected();
		const perProfileCounts = {};
		let allProfilesCount = 0;
		for (const [pid, p] of this.profiles) {
			const hits = p.buttons.filter((b) => require_macros.isMacroTupleType(b.type) && require_macros.macroSlotNumberFromTuple(b.type, b.code, b.param1) === macroIdNum);
			perProfileCounts[pid] = hits.length;
			allProfilesCount += hits.length;
			if (hits.length > 0) p.buttons = p.buttons.map((b) => {
				if (!hits.some((h) => h.buttonId === b.buttonId)) return b;
				const def = require_macros.defaultActionForSlot(b.buttonId);
				return {
					profileId: pid,
					buttonId: b.buttonId,
					type: def.type,
					code: def.code,
					param1: def.param1,
					param2: def.param2,
					label: def.label
				};
			});
		}
		return {
			currentProfileId: this.activeProfileId,
			currentProfileCount: perProfileCounts[this.activeProfileId] ?? 0,
			allProfilesCount,
			perProfileCounts
		};
	}
	async applyParams(_deviceId, patch, stageColors) {
		this.assertConnected();
		if (patch.profileId !== void 0 && patch.profileId !== this.activeProfileId) {
			if (!this.profiles.has(patch.profileId)) throw new Error(`不支持的配置档：${patch.profileId}`);
			this.activeProfileId = patch.profileId;
		}
		const p = this.currentProfile();
		if (patch.stages || patch.stageCount !== void 0 || patch.activeStageId !== void 0 || patch.xyLinked !== void 0) {
			const targetCount = patch.stageCount !== void 0 ? Math.max(1, Math.min(6, Math.round(patch.stageCount))) : p.stages.length;
			const nextStages = Array.from({ length: targetCount }, (_, i) => {
				const id = i + 1;
				const base = p.stages.find((s) => s.id === id);
				const incoming = patch.stages?.find((s) => s.id === id);
				const x = require_macros.clampDpi(incoming?.x ?? base?.x ?? require_macros.DEFAULT_DPI_VALUES[i] ?? 1600);
				return {
					id,
					x,
					y: patch.xyLinked === false ? require_macros.clampDpi(incoming?.y ?? base?.y ?? x) : x,
					color: incoming?.color ?? base?.color ?? stageColors[i] ?? require_macros.DEFAULT_STAGE_COLORS[i % require_macros.DEFAULT_STAGE_COLORS.length]
				};
			});
			p.stages = nextStages;
			const nextActive = patch.activeStageId ?? p.activeStageId;
			p.activeStageId = nextStages.some((s) => s.id === nextActive) ? nextActive : nextStages[0].id;
			if (patch.xyLinked !== void 0) p.xyLinked = patch.xyLinked;
		}
		if (patch.pollingRate !== void 0) {
			if (!require_macros.POLLING_RATE_TO_CODE[patch.pollingRate]) throw new Error(`不支持的回报率：${patch.pollingRate}Hz`);
			p.pollingRate = patch.pollingRate;
		}
		if (patch.lod !== void 0) this.lod = patch.lod ? 1 : 0;
		if (patch.motionSync !== void 0) this.motionSync = Boolean(patch.motionSync);
		if (patch.rippleControl !== void 0) this.rippleControl = Boolean(patch.rippleControl);
		if (patch.angleSnap !== void 0) this.angleSnap = Boolean(patch.angleSnap);
		if (patch.autoSleepEnabled !== void 0) this.autoSleepEnabled = Boolean(patch.autoSleepEnabled);
		if (patch.sleepTimeSeconds !== void 0) this.sleepTimeSeconds = Math.max(10, Math.round(patch.sleepTimeSeconds));
		if (patch.lowBatteryThreshold !== void 0) this.lowBatteryThreshold = Math.max(0, Math.min(100, Math.round(patch.lowBatteryThreshold)));
		if (patch.lighting) {
			if (patch.lighting.enabled !== void 0) this.lighting.enabled = Boolean(patch.lighting.enabled);
			if (patch.lighting.brightness !== void 0) this.lighting.brightness = Math.max(0, Math.min(100, Math.round(patch.lighting.brightness)));
			if (patch.lighting.color !== void 0) {
				const rgb = require_macros.hexToRgb(patch.lighting.color);
				if (!rgb) throw new Error(`无效颜色：${patch.lighting.color}`);
				this.lighting.color = require_macros.rgbToHex(rgb.r, rgb.g, rgb.b);
			}
		}
		if (patch.buttons && patch.buttons.length > 0) {
			const nextButtons = cloneButtons(p.buttons);
			for (const b of patch.buttons) {
				const idx = nextButtons.findIndex((old) => old.buttonId === b.buttonId);
				const entry = {
					profileId: this.activeProfileId,
					buttonId: b.buttonId,
					type: b.type,
					code: b.code,
					param1: b.param1 ?? 0,
					param2: b.param2 ?? 0,
					label: require_macros.describeBinding(b.type, b.code, b.param1 ?? 0, b.param2 ?? 0)
				};
				if (idx >= 0) nextButtons[idx] = entry;
				else nextButtons.push(entry);
			}
			p.buttons = nextButtons;
		}
		return this.buildParams();
	}
	async resetButtons(_deviceId, _profileId, _stageColors) {
		this.assertConnected();
		const keepId = [...this.profileIds].sort((a, b) => a - b)[0] ?? 1;
		for (const pid of [...this.profileIds]) if (pid !== keepId) {
			this.profileIds.splice(this.profileIds.indexOf(pid), 1);
			this.profiles.delete(pid);
		}
		this.activeProfileId = keepId;
		this.profiles.set(keepId, {
			stages: require_macros.DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
				id: i + 1,
				x: dpi,
				y: dpi,
				color: require_macros.DEFAULT_STAGE_COLORS[i % require_macros.DEFAULT_STAGE_COLORS.length]
			})),
			activeStageId: 2,
			xyLinked: true,
			pollingRate: 1e3,
			buttons: makeDefaultButtons(keepId)
		});
		this.emitChange();
		return this.buildParams();
	}
	async resetProfile(_deviceId, profileId, _stageColors) {
		this.assertConnected();
		const id = Math.round(profileId);
		if (!this.profileIds.includes(id)) throw new Error(`不支持的配置档：${profileId}`);
		this.profiles.set(id, {
			stages: require_macros.DEFAULT_DPI_VALUES.slice(0, 5).map((dpi, i) => ({
				id: i + 1,
				x: dpi,
				y: dpi,
				color: require_macros.DEFAULT_STAGE_COLORS[i % require_macros.DEFAULT_STAGE_COLORS.length]
			})),
			activeStageId: 2,
			xyLinked: true,
			pollingRate: 1e3,
			buttons: makeDefaultButtons(id)
		});
		this.emitChange();
		return this.buildParams();
	}
	onDevicesChanged(listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
	onEvent(_listener) {
		return () => void 0;
	}
	emitChange() {
		const list = [{
			...this.device,
			connected: this.connected,
			connection: this.connected ? "wireless" : "offline",
			batteryPercent: this.battery
		}];
		for (const l of this.listeners) l(list);
	}
	async dispose() {
		this.listeners.clear();
	}
};
// module-src/mouse-xiaomi-x1/main/backend.ts
function selectTransportMode() {
	const env = Reflect.get(globalThis, "process")?.env ?? {};
	const raw = env["TWOINHUB_TRANSPORT"] ?? env["BECODING_TRANSPORT"] ?? "";
	if (raw === "mock") return "mock";
	if (raw.trim() === "") return "node";
	const lower = raw.trim().toLowerCase();
	if (lower === "mock" || lower === "node") return lower;
	throw new Error(`不支持的鼠标传输模式：${raw}（仅支持 node 或 mock）`);
}
function buildButtonsFromDefaults(profileId) {
	return require_macros.MOUSE_BUTTON_SLOTS.map(({ id }) => {
		const def = require_macros.DEFAULT_BUTTON_TUPLES[id] ?? {
			type: 1,
			code: id
		};
		return {
			profileId,
			buttonId: id,
			type: def.type,
			code: def.code,
			param1: 0,
			param2: 0,
			label: require_macros.describeBinding(def.type, def.code)
		};
	});
}
/** Exported pure helper used by tests to sanity-check default tuple formatting. */
function describeDefaultButtons(profileId) {
	return buildButtonsFromDefaults(profileId).map((b) => b.label);
}
async function activate(context) {
	const mode = selectTransportMode();
	const store = new MouseStateStore(context.userDataDir);
	const profiles = new MouseProfileLibrary(context.userDataDir);
	await profiles.load();
	const transport = mode === "mock" ? new MockMouseTransport() : new NodeMouseTransport(context.moduleDir);
	await transport.start();
	const offTransportEvents = transport.onEvent((event, payload) => {
		if (event === "host.dpi-changed") {
			const stageId = typeof payload.stageId === "number" && payload.stageId > 0 ? Math.round(payload.stageId) : 1;
			context.emit(require_macros.MODULE_EVENT_DPI_CHANGED, {
				deviceId: typeof payload.deviceId === "string" ? payload.deviceId : "xiaomi-x1:primary",
				deviceName: typeof payload.deviceName === "string" ? payload.deviceName : require_macros.MOUSE_DISPLAY_NAME,
				stageId,
				...typeof payload.stageCount === "number" && payload.stageCount > 0 ? { stageCount: payload.stageCount } : {},
				x: typeof payload.x === "number" ? payload.x : 0,
				y: typeof payload.y === "number" ? payload.y : 0
			});
			return;
		}
		if (event === "host.background-error") context.emit(require_macros.MODULE_EVENT_BACKGROUND_ERROR, {
			title: typeof payload.title === "string" && payload.title ? payload.title : "鼠标后台错误",
			message: typeof payload.message === "string" && payload.message ? payload.message : "鼠标后台任务失败",
			...typeof payload.detail === "string" && payload.detail ? { detail: payload.detail } : {}
		});
	});
	const configMeta = (record) => {
		const rawSlot = (record.payload ?? {}).config?.profileId;
		return {
			id: record.id,
			name: record.name,
			capturedAt: record.capturedAt,
			...typeof rawSlot === "number" && rawSlot > 0 ? { slotId: Math.round(rawSlot) } : {}
		};
	};
	const emitProfilesChanged = (configs) => {
		context.emit(PROFILE_CHANGED_EVENT, {
			modelKey: require_macros.MOUSE_MODEL,
			configs: configs.map(configMeta)
		});
	};
	const nextProfileName = (configs) => {
		const used = new Set(configs.map((item) => item.name));
		for (let index = 1; index < 100; index++) {
			const candidate = `配置${index}`;
			if (!used.has(candidate)) return candidate;
		}
		return `配置${configs.length + 1}`;
	};
	const pickDeviceId = async (explicit) => {
		if (typeof explicit === "string" && explicit) return explicit;
		return (await transport.listDevices())[0]?.id ?? "xiaomi-x1:primary";
	};
	const buildLinkStatus = async (deviceId) => {
		const list = await transport.listDevices();
		const dev = list.find((d) => d.id === deviceId) ?? list[0];
		const meta = transport.linkMeta();
		return {
			batteryPercent: dev?.batteryPercent ?? null,
			charging: dev?.charging ?? false,
			firmware: dev?.firmware || "未知",
			connection: dev?.connection ?? "offline",
			connected: dev?.connected ?? false,
			productId: dev?.productId ?? 20645,
			linkWarning: meta.linkWarning,
			latencyMs: meta.latencyMs
		};
	};
	const readSnapshot = async (deviceIdArg) => {
		const deviceId = await pickDeviceId(deviceIdArg);
		return {
			deviceId,
			config: await transport.readParams(deviceId, store.getStageColors()),
			link: await buildLinkStatus(deviceId)
		};
	};
	const notify = (snapshot) => {
		context.emit("mouse.changed", snapshot);
	};
	const onDevicesChanged = transport.onDevicesChanged(() => {
		transport.listDevices().then((d) => context.emitDeviceChanged(d));
	});
	const openSystemMouseProperties = () => {
		if (process.platform !== "win32") return { ok: false };
		try {
			const child = (0, node_child_process.spawn)("rundll32.exe", ["user32.dll,MouseProperties"], {
				detached: true,
				stdio: "ignore",
				windowsHide: false
			});
			child.on("error", () => void 0);
			child.unref();
			return { ok: true };
		} catch {
			return { ok: false };
		}
	};
	const localMacroForSlotNumber = (macros, slotNum) => macros.find((m) => require_macros.macroSlotIndex(m.id) === slotNum);
	/** Ensure macro library slots referenced by button tuples exist on device before writing macro bindings. */
	const preSyncMacrosForButtonPatch = async (deviceId, buttons) => {
		const macroButtons = buttons.filter((b) => require_macros.isMacroTupleType(b.type));
		if (macroButtons.length === 0) return;
		const local = store.getMacros();
		const neededLocalIds = /* @__PURE__ */ new Set();
		for (const b of macroButtons) {
			const slotNum = require_macros.macroSlotNumberFromTuple(b.type, b.code, b.param1 ?? 0);
			if (!slotNum) throw new Error(`按键 ${b.buttonId} 的宏编号超出有效范围`);
			const macro = localMacroForSlotNumber(local, slotNum);
			const label = macro ? require_macros.macroDisplayName(macro) : `宏 ${slotNum}`;
			if (!macro || macro.entries.length === 0) throw new Error(`无法绑定「${label}」：该宏槽位为空，请先在「宏编辑」中录制动作`);
			if (!require_macros.isMacroSendable(macro)) throw new Error(`无法绑定「${label}」：宏不可发送（需至少一个按下动作且全部按键可识别）`);
			const hwIssues = require_macros.macroHardwareSyncIssues(macro);
			if (hwIssues.length > 0) throw new Error(`无法绑定「${label}」：包含设备不支持的动作 — ${hwIssues.join("；")}`);
			neededLocalIds.add(macro.id);
		}
		const blocked = (await transport.syncMacros(deviceId, local)).skipped.filter((s) => neededLocalIds.has(s.id));
		if (blocked.length > 0) throw new Error(`宏同步到设备失败，未执行绑定：${blocked.map((s) => `${s.id}（${s.reason}）`).join("；")}`);
	};
	const computeMacroBindingUsage = async (deviceId, macroId, activeProfileHint) => {
		const slotNum = require_macros.macroSlotIndex(macroId);
		if (slotNum === null) throw new Error(`无效宏槽位：${macroId}`);
		const all = await transport.readAllButtons(deviceId);
		const perProfile = {};
		let allProfilesCount = 0;
		for (const [pk, buttons] of Object.entries(all)) {
			const pid = Number(pk);
			const count = buttons.filter((b) => require_macros.isMacroTupleType(b.type) && require_macros.macroSlotNumberFromTuple(b.type, b.code, b.param1) === slotNum).length;
			perProfile[pid] = count;
			allProfilesCount += count;
		}
		let currentProfileId = activeProfileHint ?? 0;
		if (!currentProfileId) currentProfileId = (await transport.readParams(deviceId, store.getStageColors())).profileId;
		return {
			macroId,
			currentProfileId,
			currentProfileCount: perProfile[currentProfileId] ?? 0,
			allProfilesCount,
			perProfile
		};
	};
	const commands = {
		"home.presentation": async (deviceId) => {
			if (typeof deviceId !== "string" || !deviceId) return { skinIndex: null };
			return { skinIndex: store.getSkinIndex(deviceId) };
		},
		"presentation.saveSkin": async (deviceId, skinIndex) => {
			if (typeof deviceId !== "string" || !deviceId || typeof skinIndex !== "number") return {
				ok: false,
				skinIndex: null
			};
			await store.setSkinIndex(deviceId, skinIndex);
			return {
				ok: true,
				skinIndex
			};
		},
		"params.read": async (deviceId) => readSnapshot(deviceId),
		"config.apply": async (payload) => {
			const body = payload ?? {};
			const patch = body.patch ?? payload ?? {};
			const deviceId = await pickDeviceId(body.deviceId ?? deviceIdArgFrom(payload));
			for (const b of patch.buttons ?? []) {
				const reason = require_macros.validateHardwareButtonTuple(b);
				if (reason) throw new Error(`按键 ${b.buttonId} 配置未通过验证：${reason}`);
			}
			await preSyncMacrosForButtonPatch(deviceId, patch.buttons ?? []);
			await store.updateStageColorsFromStages(patch.stages, patch.profileId);
			const snapshot = {
				deviceId,
				config: await transport.applyParams(deviceId, patch, store.getStageColors(patch.profileId)),
				link: await buildLinkStatus(deviceId)
			};
			notify(snapshot);
			return snapshot;
		},
		"profile.set": async (profileOrPayload, maybeProfileId) => {
			let deviceIdArg;
			let profileId;
			if (typeof profileOrPayload === "number") profileId = profileOrPayload;
			else if (profileOrPayload && typeof profileOrPayload === "object") {
				const p = profileOrPayload;
				profileId = p.profileId;
				deviceIdArg = p.deviceId;
			} else if (typeof profileOrPayload === "string" && typeof maybeProfileId === "number") {
				deviceIdArg = profileOrPayload;
				profileId = maybeProfileId;
			}
			if (typeof profileId !== "number") throw new Error("缺少要切换的配置档编号");
			return commands["config.apply"]({
				deviceId: deviceIdArg,
				patch: { profileId }
			});
		},
		"buttons.reset": async (deviceId) => {
			const id = await pickDeviceId(deviceId);
			const before = await transport.readProfileState(id).catch(() => null);
			const ids = before ? [...before.profileIds].sort((a, b) => a - b) : [];
			const keepId = ids[0] ?? 1;
			const config = await transport.resetButtons(id, keepId, store.getStageColors(keepId));
			if (ids.length > 1) {
				const existing = profiles.configs(require_macros.MOUSE_MODEL);
				const kept = existing.filter((record) => {
					const raw = (record.payload ?? {}).config?.profileId;
					const pid = typeof raw === "number" ? Math.round(raw) : null;
					return pid === null || !ids.includes(pid) || pid === keepId;
				});
				if (kept.length !== existing.length) {
					await profiles.setConfigs(require_macros.MOUSE_MODEL, kept);
					emitProfilesChanged(kept);
				}
			}
			const snapshot = {
				deviceId: id,
				config,
				link: await buildLinkStatus(id)
			};
			notify(snapshot);
			return snapshot;
		},
		"profile.resetCurrent": async (deviceId) => {
			const id = await pickDeviceId(deviceId);
			const pid = (await transport.readParams(id, store.getStageColors())).profileId;
			const snapshot = {
				deviceId: id,
				config: await transport.resetProfile(id, pid, store.getStageColors(pid)),
				link: await buildLinkStatus(id)
			};
			notify(snapshot);
			return snapshot;
		},
		"battery.read": async (deviceId) => {
			const id = await pickDeviceId(deviceId);
			const result = await transport.readBattery(id);
			const list = await transport.listDevices();
			context.emitDeviceChanged(list);
			return result;
		},
		"device.readBattery": async (deviceId) => {
			const id = await pickDeviceId(deviceId);
			return transport.readBattery(id);
		},
		"settings.openMouseProperties": async () => openSystemMouseProperties(),
		"macros.list": async () => ({
			macros: store.getMacros(),
			lastSyncedSignature: store.getMacroLastSyncedSignature()
		}),
		"macros.save": async (payload) => {
			const body = payload ?? {};
			const list = Array.isArray(body.macros) ? body.macros : Array.isArray(payload) ? payload : [];
			return { macros: await store.saveMacros(list) };
		},
		"macros.sync": async (payload) => {
			const body = payload ?? {};
			const list = Array.isArray(body.macros) ? body.macros : store.getMacros();
			const deviceId = await pickDeviceId(body.deviceId);
			const saved = await store.saveMacros(list);
			const syncRes = await transport.syncMacros(deviceId, saved);
			const syncSignature = syncRes.skipped.length === 0 ? require_macros.macroContentSignature(saved) : null;
			await store.setMacroLastSyncedSignature(syncSignature);
			const currentParams = await transport.readParams(deviceId, store.getStageColors());
			const triggerUpdates = [];
			for (const b of currentParams.buttons) {
				if (!require_macros.isMacroTupleType(b.type)) continue;
				const slotNum = require_macros.macroSlotNumberFromTuple(b.type, b.code, b.param1);
				if (!slotNum) continue;
				const macro = localMacroForSlotNumber(saved, slotNum);
				if (!macro || macro.entries.length === 0 || !require_macros.isMacroSendable(macro) || require_macros.macroHardwareSyncIssues(macro).length > 0) continue;
				const desired = require_macros.macroTupleForMacro(macro);
				if (!desired) continue;
				if (b.type !== desired.type || b.code !== desired.code || b.param1 !== desired.param1 || b.param2 !== desired.param2) triggerUpdates.push({
					buttonId: b.buttonId,
					...desired
				});
			}
			let config = currentParams;
			if (triggerUpdates.length > 0) config = await transport.applyParams(deviceId, { buttons: triggerUpdates }, store.getStageColors(currentParams.profileId));
			const link = await buildLinkStatus(deviceId);
			const snapshot = {
				deviceId,
				config,
				link
			};
			notify(snapshot);
			const summaryBits = [];
			if (syncRes.synced.length) summaryBits.push(`写入 ${syncRes.synced.length} 个宏槽`);
			if (syncRes.unchanged.length) summaryBits.push(`${syncRes.unchanged.length} 个槽未变化`);
			if (triggerUpdates.length) summaryBits.push(`更新 ${triggerUpdates.length} 个宏按键触发方式`);
			if (syncRes.skipped.length) summaryBits.push(`${syncRes.skipped.length} 个宏未下发（含不支持动作）`);
			return {
				...syncRes,
				updatedButtonCount: triggerUpdates.length,
				macros: saved,
				snapshot,
				message: summaryBits.join(" · ") || "宏库已保存到本机",
				lastSyncedSignature: syncSignature
			};
		},
		"macros.readDevice": async (payload) => {
			const deviceId = await pickDeviceId((payload ?? {}).deviceId);
			const table = await transport.readMacros(deviceId);
			const config = await transport.readParams(deviceId, store.getStageColors());
			const triggers = {};
			for (const binding of Object.values(require_macros.macroBindingsFromButtons(config.profileId, config.buttons))) if (!triggers[binding.macroId]) triggers[binding.macroId] = {
				playMode: binding.playMode,
				count: binding.count
			};
			const { macros: fresh, imported, skipped } = require_macros.macrosFromDeviceTable(table, {
				triggers,
				fallback: store.getMacros()
			});
			const saved = await store.saveMacros(fresh);
			const syncedSignature = skipped.length === 0 ? require_macros.macroContentSignature(saved) : null;
			await store.setMacroLastSyncedSignature(syncedSignature);
			const snapshot = {
				deviceId,
				config,
				link: await buildLinkStatus(deviceId)
			};
			notify(snapshot);
			const bits = [`${imported.length} 个槽已读取`];
			if (skipped.length) bits.push(`${skipped.length} 个槽未导入`);
			return {
				ok: true,
				synced: [],
				unchanged: [],
				skipped,
				updatedButtonCount: 0,
				macros: saved,
				snapshot,
				message: `已从鼠标同步宏表：${bits.join("，")}（以鼠标为准，已覆盖本机宏库）`,
				lastSyncedSignature: syncedSignature,
				imported
			};
		},
		"macros.bindingUsage": async (payload) => {
			const body = payload ?? {};
			if (typeof body.macroId !== "string" || !body.macroId) throw new Error("缺少宏编号");
			const deviceId = await pickDeviceId();
			return computeMacroBindingUsage(deviceId, body.macroId, body.activeProfileId);
		},
		"macros.remove": async (payload) => {
			const body = payload ?? {};
			if (typeof body.macroId !== "string") throw new Error("缺少要删除的宏编号");
			const slotNum = require_macros.macroSlotIndex(body.macroId);
			if (slotNum === null || !body.macroId) throw new Error(`无效宏槽位`);
			const targetMacroId = body.macroId.toUpperCase();
			const deviceId = await pickDeviceId(body.deviceId);
			const cleared = await transport.removeMacroBindings(deviceId, slotNum);
			const next = store.getMacros().filter((m) => m.id.toUpperCase() !== targetMacroId);
			const saved = await store.saveMacros(next);
			await store.removeMacroFromBindings(targetMacroId);
			const rmSig = (await transport.syncMacros(deviceId, saved)).skipped.length === 0 ? require_macros.macroContentSignature(saved) : null;
			await store.setMacroLastSyncedSignature(rmSig);
			const snapshot = await readSnapshot(deviceId);
			notify(snapshot);
			return {
				macros: saved,
				snapshot,
				cleared,
				lastSyncedSignature: rmSig
			};
		},
		"macros.importDialog": async () => {
			const importsDir = (0, node_path.join)(context.userDataDir, "mouse-xiaomi-x1", "imports");
			await (0, node_fs_promises.mkdir)(importsDir, { recursive: true });
			const result = await electron.dialog.showOpenDialog({
				title: "导入宏",
				defaultPath: importsDir,
				filters: [{
					name: "2InHub 鼠标宏 (*.json)",
					extensions: ["json"]
				}, {
					name: "所有文件 (*.*)",
					extensions: ["*"]
				}],
				properties: ["openFile"]
			});
			if (result.canceled || result.filePaths.length === 0) return {
				canceled: true,
				macros: []
			};
			const raw = await (0, node_fs_promises.readFile)(result.filePaths[0], "utf8");
			const parsed = JSON.parse(raw);
			const macros = require_macros.parseMacroFile(parsed);
			if (macros.length === 0) throw new Error("文件中没有可用的宏");
			return {
				canceled: false,
				macros
			};
		},
		"macros.bindings.read": async () => {
			const deviceId = await pickDeviceId();
			try {
				const all = await transport.readAllButtons(deviceId);
				const derived = {};
				for (const [pk, buttons] of Object.entries(all)) {
					const per = require_macros.macroBindingsFromButtons(Number(pk), buttons);
					if (Object.keys(per).length > 0) derived[pk] = per;
				}
				await store.setMacroBindings(derived);
				return { bindings: derived };
			} catch {
				return { bindings: store.getMacroBindings() };
			}
		},
		"macros.bindings.save": async (payload) => {
			const body = payload ?? {};
			return { bindings: await store.setMacroBindings(body.bindings) };
		},
		"macros.exportDialog": async (payload) => {
			const body = payload ?? {};
			const all = store.getMacros();
			const selected = Array.isArray(body.macros) ? body.macros.map((raw, i) => require_macros.normalizeMacro(raw, `M${i % 8 + 1}`)).filter((m) => m !== null) : body.macroId ? all.filter((m) => m.id === body.macroId) : all;
			if (selected.length === 0) throw new Error("当前没有可导出的宏");
			const exportsDir = (0, node_path.join)(context.userDataDir, "mouse-xiaomi-x1", "exports");
			await (0, node_fs_promises.mkdir)(exportsDir, { recursive: true });
			const singleName = selected.length === 1 ? selected[0] : null;
			const safeName = (singleName?.name.trim() || singleName?.id || "macros").replace(/[<>:"/\|?*]/g, "-").slice(0, 20);
			const result = await electron.dialog.showSaveDialog({
				title: singleName ? "导出当前宏" : "导出宏库",
				defaultPath: (0, node_path.join)(exportsDir, singleName ? `2inhub-x1-macro-${safeName}.json` : "2inhub-x1-macros.json"),
				filters: [{
					name: "2InHub 鼠标宏 (*.json)",
					extensions: ["json"]
				}]
			});
			if (result.canceled || !result.filePath) return {
				canceled: true,
				filePath: null
			};
			const file = require_macros.buildMacroFile(selected);
			await (0, node_fs_promises.writeFile)(result.filePath, JSON.stringify(file, null, 2), "utf8");
			return {
				canceled: false,
				filePath: result.filePath
			};
		},
		"profiles.list": async () => {
			const devices = await transport.listDevices();
			const connectedDevice = devices.find((item) => item.connected);
			const connected = Boolean(connectedDevice);
			let configs = profiles.configs(require_macros.MOUSE_MODEL);
			if (configs.length === 0) {
				const device = devices.find((item) => item.connected);
				if (device) try {
					const snapshot = await readSnapshot(device.id);
					const record = {
						id: `${require_macros.MOUSE_MODEL}-default`,
						name: "配置1",
						capturedAt: Date.now(),
						payload: {
							config: snapshot.config,
							macros: store.getMacros()
						}
					};
					await profiles.setConfigs(require_macros.MOUSE_MODEL, [record]);
					configs = [record];
				} catch {}
			}
			let slots = null;
			if (connectedDevice) try {
				const state = await transport.readProfileState(connectedDevice.id);
				slots = {
					slotId: state.profileId,
					slotIds: state.profileIds
				};
			} catch {
				slots = null;
			}
			if (slots && configs.length > 0) {
				let changed = false;
				const aligned = configs.map((record, index) => {
					if (index >= slots.slotIds.length) return record;
					const payload = record.payload ?? {};
					if (!payload.config || typeof payload.config !== "object") return record;
					const want = slots.slotIds[index];
					if (payload.config.profileId === want) return record;
					changed = true;
					return {
						...record,
						payload: {
							...payload,
							config: {
								...payload.config,
								profileId: want
							}
						}
					};
				});
				if (changed) {
					await profiles.setConfigs(require_macros.MOUSE_MODEL, aligned);
					configs = aligned;
				}
			}
			return [{
				moduleId: context.moduleId,
				modelKey: require_macros.MOUSE_MODEL,
				modelName: require_macros.MOUSE_DISPLAY_NAME,
				kind: "mouse",
				connected,
				configs: configs.map(configMeta),
				...slots ?? {}
			}];
		},
		"profiles.slot": async (payload) => {
			const body = payload ?? {};
			const slotId = Math.round(Number(body.slotId));
			if (!Number.isFinite(slotId) || slotId < 1 || slotId > 16) throw new Error("无效的板载配置档编号");
			const deviceId = await pickDeviceId(body.deviceId);
			const devices = await transport.listDevices();
			if (!(devices.find((item) => item.id === deviceId) ?? devices[0])?.connected) throw new Error("鼠标未连接，无法切换板载配置档");
			const config = await transport.applyParams(deviceId, { profileId: slotId }, store.getStageColors(slotId));
			if (config.profileId !== slotId) throw new Error(`设备未切换到板载档 ${slotId}（当前档 ${config.profileId}）`);
			return {
				slotId: config.profileId,
				slotIds: config.profileIds
			};
		},
		"profiles.capture": async (payload) => {
			const body = payload ?? {};
			const deviceId = await pickDeviceId(body.deviceId);
			const existing = profiles.configs(require_macros.MOUSE_MODEL);
			const name = (typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 24) : null) ?? nextProfileName(existing);
			let target = null;
			let state = null;
			try {
				state = await transport.readProfileState(deviceId);
			} catch {
				state = null;
			}
			if (state) {
				const bound = /* @__PURE__ */ new Set();
				for (const record of existing) {
					const pid = (record.payload ?? {}).config?.profileId;
					if (typeof pid === "number") bound.add(pid);
				}
				target = state.profileIds.find((id) => !bound.has(id)) ?? null;
				if (target === null) {
					const newId = state.profileIds.reduce((m, id) => Math.max(m, id), 0) + 1;
					if (newId > 16) throw new Error("鼠标板载配置档已达上限（16 档），请先删除不用的配置");
					if (!(await transport.createProfileSlot(deviceId, newId, name)).profileIds.includes(newId)) throw new Error(`在鼠标上新建板载档 ${newId} 失败`);
					target = newId;
				}
			}
			let config = null;
			if (target !== null) try {
				config = await transport.applyParams(deviceId, { profileId: target }, store.getStageColors(target));
			} catch {
				config = null;
			}
			if (!config) config = (await readSnapshot(deviceId)).config;
			const record = {
				id: `x1-${Date.now().toString(36)}`,
				name,
				capturedAt: Date.now(),
				payload: {
					config,
					macros: store.getMacros()
				}
			};
			const next = [...existing, record];
			await profiles.setConfigs(require_macros.MOUSE_MODEL, next);
			emitProfilesChanged(next);
			return {
				config: configMeta(record),
				configs: next.map(configMeta)
			};
		},
		"profiles.overwrite": async (payload) => {
			const body = payload ?? {};
			const existing = profiles.configs(require_macros.MOUSE_MODEL);
			const target = existing.find((item) => item.id === body.configId);
			if (!target) throw new Error("配置不存在");
			const deviceId = await pickDeviceId(body.deviceId);
			const boundSlotRaw = (target.payload ?? {}).config?.profileId;
			const boundSlot = typeof boundSlotRaw === "number" ? Math.round(boundSlotRaw) : null;
			let config;
			if (boundSlot && boundSlot >= 1 && boundSlot <= 16) config = await transport.applyParams(deviceId, { profileId: boundSlot }, store.getStageColors(boundSlot));
			else config = (await readSnapshot(deviceId)).config;
			const next = existing.map((item) => item.id === target.id ? {
				...item,
				capturedAt: Date.now(),
				payload: {
					config,
					macros: store.getMacros()
				}
			} : item);
			await profiles.setConfigs(require_macros.MOUSE_MODEL, next);
			emitProfilesChanged(next);
			return {
				config: configMeta(next.find((item) => item.id === target.id)),
				configs: next.map(configMeta)
			};
		},
		"profiles.rename": async (payload) => {
			const body = payload ?? {};
			const name = typeof body.name === "string" ? body.name.trim().slice(0, 24) : "";
			if (!name) throw new Error("名称不能为空");
			const existing = profiles.configs(require_macros.MOUSE_MODEL);
			if (!existing.some((item) => item.id === body.configId)) throw new Error("配置不存在");
			const next = existing.map((item) => item.id === body.configId ? {
				...item,
				name
			} : item);
			await profiles.setConfigs(require_macros.MOUSE_MODEL, next);
			emitProfilesChanged(next);
			return { configs: next.map(configMeta) };
		},
		"profiles.remove": async (payload) => {
			const body = payload ?? {};
			const existing = profiles.configs(require_macros.MOUSE_MODEL);
			const target = existing.find((item) => item.id === body.configId);
			if (!target) throw new Error("配置不存在");
			try {
				const slotId = (target.payload ?? {}).config?.profileId;
				if (typeof slotId === "number" && slotId >= 1 && slotId <= 16) {
					const device = (await transport.listDevices()).find((item) => item.connected);
					if (device) await transport.deleteProfileSlot(device.id, slotId);
				}
			} catch {}
			const next = existing.filter((item) => item.id !== body.configId);
			await profiles.setConfigs(require_macros.MOUSE_MODEL, next);
			emitProfilesChanged(next);
			return { configs: next.map(configMeta) };
		},
		"profiles.apply": async (payload) => {
			const body = payload ?? {};
			const record = profiles.configs(require_macros.MOUSE_MODEL).find((item) => item.id === body.configId);
			if (!record) throw new Error("配置不存在");
			const deviceId = await pickDeviceId(body.deviceId);
			const devices = await transport.listDevices();
			if (!(devices.find((item) => item.id === deviceId) ?? devices[0])?.connected) return {
				ok: false,
				skipped: true,
				reason: "未连接"
			};
			const startedAt = Date.now();
			const stored = record.payload ?? {};
			const macros = Array.isArray(stored.macros) ? stored.macros : [];
			if (macros.length > 0) await commands["macros.sync"]({
				macros,
				deviceId
			});
			const config = stored.config;
			if (config) {
				const patch = {
					profileId: config.profileId,
					activeStageId: config.activeStageId,
					xyLinked: config.xyLinked,
					stages: config.stages,
					stageCount: config.stageCount,
					pollingRate: config.pollingRate,
					lod: config.lod,
					motionSync: config.motionSync,
					rippleControl: config.rippleControl,
					angleSnap: config.angleSnap,
					autoSleepEnabled: config.autoSleepEnabled,
					sleepTimeSeconds: config.sleepTimeSeconds,
					lowBatteryThreshold: config.lowBatteryThreshold,
					lighting: config.lighting,
					buttons: config.buttons.map((button) => ({
						buttonId: button.buttonId,
						type: button.type,
						code: button.code,
						param1: button.param1,
						param2: button.param2
					}))
				};
				await commands["config.apply"]({
					deviceId,
					patch
				});
			}
			return {
				ok: true,
				durationMs: Date.now() - startedAt
			};
		},
		"profiles.export": async () => {
			return {
				version: 1,
				models: profiles.exportDoc().models
			};
		},
		"profiles.import": async (payload) => {
			const doc = normalizeMouseProfileLibraryDoc((payload ?? {}).doc);
			const models = {};
			if (doc.models["xiaomi-x1"]) models[require_macros.MOUSE_MODEL] = doc.models[require_macros.MOUSE_MODEL];
			await profiles.replaceDoc({
				version: 1,
				models
			});
			emitProfilesChanged(profiles.configs(require_macros.MOUSE_MODEL));
			return {
				ok: true,
				models: Object.keys(models)
			};
		},
		"device.debugInfo": async () => {
			let profiles = [
				1,
				2,
				3
			];
			try {
				profiles = (await readSnapshot()).config.profileIds;
			} catch {}
			return {
				mode,
				displayName: require_macros.MOUSE_DISPLAY_NAME,
				model: require_macros.MOUSE_MODEL,
				vendorId: require_macros.MOUSE_VENDOR_ID,
				profiles
			};
		}
	};
	const device = {
		list: () => transport.listDevices(),
		refresh: () => transport.refreshDevices(),
		setConnected: async (deviceId, connected) => {
			if (transport instanceof MockMouseTransport) return transport.setConnected(connected);
			return transport.refreshDevices();
		}
	};
	if (mode === "mock") {
		commands["test.emitDpiChanged"] = async (payload) => {
			const body = payload ?? {};
			const stageId = typeof body.stageId === "number" && body.stageId > 0 ? Math.round(body.stageId) : 3;
			const x = typeof body.x === "number" ? Math.round(body.x) : 1600;
			const y = typeof body.y === "number" ? Math.round(body.y) : x;
			context.emit(require_macros.MODULE_EVENT_DPI_CHANGED, {
				deviceId: "xiaomi-x1:mock",
				deviceName: require_macros.MOUSE_DISPLAY_NAME,
				stageId,
				stageCount: 5,
				x,
				y
			});
			return { ok: true };
		};
		commands["test.emitBackgroundError"] = async (payload) => {
			const body = payload ?? {};
			context.emit(require_macros.MODULE_EVENT_BACKGROUND_ERROR, {
				title: typeof body.title === "string" && body.title ? body.title : "鼠标后台错误",
				message: typeof body.message === "string" && body.message ? body.message : "模拟后台错误"
			});
			return { ok: true };
		};
	}
	return {
		commands,
		device,
		dispose: async () => {
			offTransportEvents();
			onDevicesChanged();
			await transport.dispose();
		}
	};
}
function deviceIdArgFrom(payload) {
	if (payload && typeof payload === "object" && "deviceId" in payload) return payload.deviceId;
}
var backend_default = { activate };
exports.activate = activate;
exports.default = backend_default;
exports.describeDefaultButtons = describeDefaultButtons;
