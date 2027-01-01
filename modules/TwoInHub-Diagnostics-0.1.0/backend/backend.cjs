Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let node_fs = require("node:fs");
let node_fs_promises = require("node:fs/promises");
let node_path = require("node:path");
let electron = require("electron");
const require_device_identity = require("./chunks/device-identity-B1Wu4i8s.cjs");
let node_events = require("node:events");
let node_stream = require("node:stream");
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
var DIAGNOSTICS_SCHEMA = "twoinhub.diagnostics.v1";
// module-src/diagnostics/main/backend.ts
/**
* Diagnostics module backend (Electron main process, CJS).
*
* Read-only: collects environment, module manifests, coordination policy/leases,
* devices, main-process logs, persistent global/module log tails and an optional
* HID worker report; writes only its own report files under `<userData>/diagnostics/`.
* It never talks to a keyboard except through the worker's read-only identity probes.
*/
var MAX_LOG_ENTRIES = 300;
var MAX_LOG_FILES = 8;
var LOG_TAIL_BYTES = 49152;
var LOG_LINE_CHARS = 1200;
var LOG_EXPORT_MAX_BYTES = 33554432;
var WORKER_TIMEOUT_MS = 2e4;
var QUERY_TIMEOUT_MS = 6e4;
var FALLBACK_VENDOR_IDS = [
	9610,
	13652,
	12815
];
var logBuffer = [];
var originalConsole = null;
var consolePatched = false;
/** Keep the diagnostic query log bounded so repeated runs cannot grow it forever. */
var MAX_QUERY_LOG_BYTES = 4194304;
var QUERY_LOG_KEEP_BYTES = 2097152;
async function appendQueryLog(file, line) {
	try {
		if ((await (0, node_fs_promises.stat)(file)).size + Buffer.byteLength(line, "utf8") > MAX_QUERY_LOG_BYTES) {
			const raw = await (0, node_fs_promises.readFile)(file);
			const tail = raw.subarray(Math.max(0, raw.length - QUERY_LOG_KEEP_BYTES));
			const firstNewline = tail.indexOf(10);
			const kept = firstNewline >= 0 ? tail.subarray(firstNewline + 1) : tail;
			await (0, node_fs_promises.writeFile)(file, kept, {
				encoding: "utf8",
				mode: 420
			});
		}
	} catch {}
	await (0, node_fs_promises.appendFile)(file, line, "utf8");
}
function pushLog(level, args) {
	const text = args.map((arg) => {
		if (typeof arg === "string") return arg;
		if (arg instanceof Error) return `${arg.message}`;
		try {
			return JSON.stringify(arg);
		} catch {
			return String(arg);
		}
	}).join(" ").slice(0, 1200);
	if (!text.trim()) return;
	logBuffer.push({
		at: (/* @__PURE__ */ new Date()).toISOString(),
		level,
		text
	});
	if (logBuffer.length > MAX_LOG_ENTRIES) logBuffer = logBuffer.slice(logBuffer.length - MAX_LOG_ENTRIES);
}
function patchConsole() {
	if (consolePatched) return;
	consolePatched = true;
	originalConsole = {
		log: console.log.bind(console),
		info: console.info.bind(console),
		warn: console.warn.bind(console),
		error: console.error.bind(console)
	};
	const make = (key) => {
		console[key] = ((...args) => {
			try {
				pushLog(key, args);
			} catch {}
			originalConsole?.[key](...args);
		});
	};
	make("log");
	make("info");
	make("warn");
	make("error");
}
function restoreConsole() {
	if (!consolePatched || !originalConsole) return;
	console.log = originalConsole.log;
	console.info = originalConsole.info;
	console.warn = originalConsole.warn;
	console.error = originalConsole.error;
	originalConsole = null;
	consolePatched = false;
}
function errorMessage(error) {
	return error instanceof Error ? error.message : String(error);
}
/**
* Runtime env lookup. Reading `process.env` directly gets folded to `{}` by the
* Vite CJS build, so resolve it lazily from globalThis like other modules do.
*/
function runtimeEnv() {
	return Reflect.get(globalThis, "process")?.env ?? {};
}
function nowStamp(date = /* @__PURE__ */ new Date()) {
	const pad = (value) => String(value).padStart(2, "0");
	return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
function parseVendorIds(hidFilters) {
	if (!Array.isArray(hidFilters)) return [];
	const result = [];
	for (const item of hidFilters) {
		if (!item || typeof item !== "object") continue;
		const value = item.vendorId;
		let vendor = null;
		if (typeof value === "number" && Number.isInteger(value)) vendor = value;
		else if (typeof value === "string" && /^0x[0-9a-f]+$/i.test(value.trim())) vendor = Number.parseInt(value.trim(), 16);
		else if (typeof value === "string" && /^[0-9a-f]+$/i.test(value.trim())) vendor = Number.parseInt(value.trim(), 16);
		if (vendor !== null && vendor > 0 && vendor <= 65535) result.push(vendor);
	}
	return result;
}
async function scanManifests(context, disabled) {
	const roots = [{
		dir: context.modulesDir,
		source: "bundled"
	}, {
		dir: (0, node_path.join)(context.userDataDir, "modules"),
		source: "user"
	}];
	const byId = /* @__PURE__ */ new Map();
	const hidKeys = /* @__PURE__ */ new Set();
	const vendorIds = /* @__PURE__ */ new Set();
	const claims = [];
	const errors = [];
	for (const root of roots) {
		let names;
		try {
			names = await (0, node_fs_promises.readdir)(root.dir);
		} catch {
			continue;
		}
		for (const name of names.sort()) {
			if (name.startsWith(".")) continue;
			const dir = (0, node_path.join)(root.dir, name);
			const manifestPath = (0, node_path.join)(dir, "module.json");
			if (!(0, node_fs.existsSync)(manifestPath)) continue;
			try {
				const raw = JSON.parse(await (0, node_fs_promises.readFile)(manifestPath, "utf8"));
				const id = typeof raw.id === "string" ? raw.id.trim() : "";
				if (!id) {
					errors.push(`${manifestPath}: missing id`);
					continue;
				}
				const rawHidKeys = /* @__PURE__ */ new Set();
				if (Array.isArray(raw.hidFilters)) for (const filter of raw.hidFilters) {
					if (!filter || typeof filter !== "object") continue;
					const entry = filter;
					const key = require_device_identity.normalizeHidKey(entry.vendorId, entry.productId);
					if (key) rawHidKeys.add(key);
				}
				const identification = require_device_identity.parseDeviceIdentification(raw.identification, rawHidKeys);
				const frontend = raw.frontend && typeof raw.frontend === "object" ? raw.frontend.entry ?? null : null;
				const backend = raw.backend && typeof raw.backend === "object" ? raw.backend.entry ?? null : null;
				const manifestEnabled = raw.enabled !== false;
				const effectiveEnabled = manifestEnabled && !disabled.includes(id);
				const item = {
					id,
					directory: dir,
					source: root.source,
					manifestPath,
					version: typeof raw.version === "string" ? raw.version : "",
					kind: typeof raw.kind === "string" ? raw.kind : "",
					enabled: effectiveEnabled,
					manifestEnabled,
					effectiveEnabled,
					hidKeys: [...rawHidKeys].sort(),
					hidFilters: Array.isArray(raw.hidFilters) ? raw.hidFilters.filter((filter) => typeof filter === "object" && filter !== null) : [],
					identification: {
						declared: identification.declared,
						valid: identification.valid,
						scheme: identification.scheme,
						claims: Object.fromEntries(Object.entries(identification.claims).map(([key, tokens]) => [key, [...tokens]])),
						errors: [...identification.errors]
					},
					frontendEntry: frontend,
					frontendExists: typeof frontend === "string" && (0, node_fs.existsSync)((0, node_path.join)(dir, frontend)),
					backendEntry: backend,
					backendExists: typeof backend === "string" && (0, node_fs.existsSync)((0, node_path.join)(dir, backend)),
					error: null
				};
				byId.set(id, item);
			} catch (error) {
				errors.push(`${manifestPath}: ${errorMessage(error)}`);
			}
		}
	}
	for (const entry of byId.values()) {
		for (const key of entry.hidKeys) hidKeys.add(key);
		for (const vendor of parseVendorIds(entry.hidFilters)) vendorIds.add(vendor);
		if (entry.identification.valid && entry.identification.scheme) for (const tokens of Object.values(entry.identification.claims)) for (const token of tokens) claims.push({
			moduleId: entry.id,
			scheme: entry.identification.scheme,
			token
		});
	}
	return {
		disk: [...byId.values()],
		disabled,
		hidKeys: [...hidKeys].sort(),
		vendorIds: [...vendorIds].sort((a, b) => a - b),
		claims,
		errors
	};
}
/** Load G5-family model JSONs (keys/psd/fn1 table) so keymap slots can be labelled. */
async function loadG5Models(disk) {
	const models = [];
	const seenIds = /* @__PURE__ */ new Set();
	for (const entry of disk) {
		if (entry.kind !== "keyboard") continue;
		if (!entry.identification.valid || entry.identification.scheme !== "sinowealth-g5-psd.v1") continue;
		const dataDir = (0, node_path.join)(entry.directory, "data", "models");
		let names;
		try {
			names = await (0, node_fs_promises.readdir)(dataDir);
		} catch {
			continue;
		}
		for (const name of names.sort()) {
			if (!name.toLowerCase().endsWith(".json")) continue;
			try {
				const raw = JSON.parse(await (0, node_fs_promises.readFile)((0, node_path.join)(dataDir, name), "utf8"));
				const id = typeof raw.id === "string" ? raw.id : "";
				if (!id || seenIds.has(id)) continue;
				seenIds.add(id);
				models.push(raw);
			} catch {}
		}
	}
	return models;
}
function normalizeQueryResponse(raw) {
	const fallback = {
		ok: false,
		generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
		results: [],
		message: "query failed"
	};
	if (!raw || typeof raw !== "object") return fallback;
	const record = raw;
	const results = [];
	if (Array.isArray(record.results)) for (const item of record.results) {
		if (!item || typeof item !== "object") continue;
		const entry = item;
		if (typeof entry.hidKey !== "string" || typeof entry.path !== "string") continue;
		const status = entry.status;
		if (status !== "ok" && status !== "partial" && status !== "skipped" && status !== "error") continue;
		const channel = entry.channel === "wired" || entry.channel === "wireless" ? entry.channel : "unknown";
		const family = entry.family === "g5" || entry.family === "k98pro" ? entry.family : "unknown";
		results.push({
			hidKey: entry.hidKey,
			vendorId: typeof entry.vendorId === "number" ? entry.vendorId : 0,
			productId: typeof entry.productId === "number" ? entry.productId : 0,
			channel,
			family,
			path: entry.path,
			modelId: typeof entry.modelId === "string" ? entry.modelId : null,
			modelName: typeof entry.modelName === "string" ? entry.modelName : null,
			status,
			...typeof entry.reason === "string" ? { reason: entry.reason } : {},
			...entry.owner && typeof entry.owner === "object" ? { owner: entry.owner } : {},
			...entry.identity && typeof entry.identity === "object" ? { identity: entry.identity } : {},
			...entry.config && typeof entry.config === "object" ? { config: entry.config } : {},
			...entry.battery && typeof entry.battery === "object" ? { battery: entry.battery } : {},
			...entry.keymap && typeof entry.keymap === "object" ? { keymap: entry.keymap } : {},
			...Array.isArray(entry.trace) ? { trace: entry.trace.filter((line) => typeof line === "string") } : {}
		});
	}
	return {
		ok: record.ok === true,
		generatedAt: typeof record.generatedAt === "string" ? record.generatedAt : (/* @__PURE__ */ new Date()).toISOString(),
		results,
		...record.skipped === true ? { skipped: true } : {},
		...typeof record.skippedReason === "string" ? { skippedReason: record.skippedReason } : {},
		...typeof record.message === "string" ? { message: record.message } : {}
	};
}
async function readDisabledList(userDataDir) {
	try {
		const raw = JSON.parse(await (0, node_fs_promises.readFile)((0, node_path.join)(userDataDir, "modules-config.json"), "utf8"));
		if (!Array.isArray(raw.disabled)) return [];
		return raw.disabled.filter((item) => typeof item === "string" && item.trim().length > 0);
	} catch {
		return [];
	}
}
async function readCoordination(userDataDir) {
	const coordinationDir = (0, node_path.join)(userDataDir, "device-coordination");
	let policySummary = {
		present: false,
		valid: false,
		generation: null,
		modules: [],
		error: null
	};
	try {
		const raw = JSON.parse(await (0, node_fs_promises.readFile)((0, node_path.join)(coordinationDir, require_device_identity.COORDINATION_POLICY_FILE), "utf8"));
		const parsed = require_device_identity.parseCoordinationPolicy(raw);
		if (!parsed) policySummary = {
			present: true,
			valid: false,
			generation: null,
			modules: [],
			error: "policy snapshot is invalid"
		};
		else policySummary = {
			present: true,
			valid: true,
			generation: parsed.generation,
			modules: parsed.modules.map((item) => {
				const ident = item.identification && typeof item.identification === "object" ? item.identification : null;
				const claimKeys = ident && ident.claims && typeof ident.claims === "object" ? Object.keys(ident.claims).sort() : [];
				return {
					id: item.id,
					hidKeys: [...item.hidKeys],
					hasIdentification: item.identification !== void 0,
					claimKeys
				};
			}),
			error: null
		};
	} catch {}
	const leases = [];
	let leasesError = null;
	try {
		const leasesDir = (0, node_path.join)(coordinationDir, "leases");
		const files = await (0, node_fs_promises.readdir)(leasesDir);
		const now = Date.now();
		for (const file of files.filter((name) => name.endsWith(".json")).sort()) try {
			const raw = JSON.parse(await (0, node_fs_promises.readFile)((0, node_path.join)(leasesDir, file), "utf8"));
			const expiresAt = typeof raw.expiresAt === "number" ? raw.expiresAt : null;
			leases.push({
				file,
				pid: typeof raw.pid === "number" ? raw.pid : null,
				moduleId: typeof raw.moduleId === "string" ? raw.moduleId : null,
				expiresAt,
				held: expiresAt !== null && expiresAt > now,
				hasToken: typeof raw.token === "string" && raw.token.length > 0
			});
		} catch (error) {
			leases.push({
				file,
				pid: null,
				moduleId: null,
				expiresAt: null,
				held: false,
				hasToken: false
			});
			leasesError = `${leasesError ? `${leasesError}; ` : ""}${file}: ${errorMessage(error)}`;
		}
	} catch {}
	return {
		policy: policySummary,
		leases,
		leasesError
	};
}
var WorkerClient = class {
	entryPath;
	env;
	proc = null;
	pending = /* @__PURE__ */ new Map();
	seq = 0;
	stdoutBuffer = "";
	starting = null;
	onKey;
	constructor(entryPath, env, onKey) {
		this.entryPath = entryPath;
		this.env = env;
		this.onKey = onKey;
	}
	async ensureStarted() {
		if (this.proc && !this.proc.killed) return;
		if (this.starting) return this.starting;
		this.starting = (async () => {
			const link = createNodeHostLink(this.entryPath, { env: this.env });
			this.proc = link;
			link.stdout.on("data", (chunk) => {
				this.stdoutBuffer += typeof chunk === "string" ? chunk : String(chunk);
				let index = this.stdoutBuffer.indexOf("\n");
				while (index >= 0) {
					const line = this.stdoutBuffer.slice(0, index).trim();
					this.stdoutBuffer = this.stdoutBuffer.slice(index + 1);
					if (line) this.handleLine(line);
					index = this.stdoutBuffer.indexOf("\n");
				}
			});
			link.stderr?.on("data", (chunk) => {
				const text = (typeof chunk === "string" ? chunk : String(chunk)).trim();
				if (text) pushLog("worker", [text]);
			});
			link.on("error", (error) => {
				const detail = `worker error: ${errorMessage(error)}`;
				pushLog("worker", [detail]);
				for (const request of this.pending.values()) {
					clearTimeout(request.timer);
					request.reject(new Error(detail));
				}
				this.pending.clear();
				this.proc = null;
			});
			link.on("exit", (code, signal) => {
				const detail = `worker exited (code=${String(code)}${signal ? `, signal=${String(signal)}` : ""})`;
				pushLog("worker", [detail]);
				for (const request of this.pending.values()) {
					clearTimeout(request.timer);
					request.reject(new Error(detail));
				}
				this.pending.clear();
				this.proc = null;
			});
		})();
		try {
			await this.starting;
		} finally {
			this.starting = null;
		}
	}
	handleLine(line) {
		let parsed;
		try {
			parsed = JSON.parse(line);
		} catch {
			return;
		}
		if (!parsed || typeof parsed !== "object") return;
		const message = parsed;
		if (message.event === "diag.log" && message.payload && typeof message.payload === "object") {
			const payload = message.payload;
			const level = payload.level;
			if (typeof payload.text === "string" && payload.text.trim()) pushLog(level === "warn" || level === "error" ? level : "info", [`[worker] ${payload.text.trim()}`]);
			return;
		}
		if (message.event === "diag.key" && message.payload && typeof message.payload === "object") {
			const payload = message.payload;
			if (typeof payload.name === "string" && typeof payload.down === "boolean") this.onKey({
				name: payload.name,
				down: payload.down,
				at: typeof payload.at === "number" ? payload.at : Date.now()
			});
			return;
		}
		if (typeof message.id === "number") {
			const waiter = this.pending.get(message.id);
			if (!waiter) return;
			this.pending.delete(message.id);
			clearTimeout(waiter.timer);
			waiter.resolve(message);
		}
	}
	async request(payload, timeoutMs = WORKER_TIMEOUT_MS) {
		await this.ensureStarted();
		const proc = this.proc;
		if (!proc) throw new Error("诊断 worker 未启动");
		const id = ++this.seq;
		return await new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				const detail = `诊断 worker 请求超时（${Math.round(timeoutMs / 1e3)}s，cmd=${String(payload.cmd ?? "unknown")}）`;
				pushLog("worker", [detail]);
				reject(new Error(detail));
			}, timeoutMs);
			this.pending.set(id, {
				resolve,
				reject,
				timer
			});
			proc.stdin.write(JSON.stringify({
				id,
				...payload
			}) + "\n");
		});
	}
	dispose() {
		const proc = this.proc;
		this.proc = null;
		if (!proc) return;
		try {
			proc.stdin.write(JSON.stringify({ cmd: "shutdown" }) + "\n");
		} catch {}
		try {
			proc.stdin.end();
		} catch {}
		try {
			setTimeout(() => {
				try {
					proc.kill();
				} catch {}
			}, 400);
		} catch {}
	}
};
function normalizeProbeList(raw) {
	if (!Array.isArray(raw)) return [];
	const result = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") continue;
		const record = item;
		if (typeof record.hidKey !== "string" || typeof record.path !== "string") continue;
		const status = record.status;
		if (status !== "identity" && status !== "ok" && status !== "unknown" && status !== "skipped" && status !== "error") continue;
		const channel = record.channel === "wired" || record.channel === "wireless" ? record.channel : "unknown";
		const probe = record.probe === "g5-psd" || record.probe === "s99-version" ? record.probe : "none";
		result.push({
			hidKey: record.hidKey,
			vendorId: typeof record.vendorId === "number" ? record.vendorId : 0,
			productId: typeof record.productId === "number" ? record.productId : 0,
			channel,
			path: record.path,
			probe,
			status,
			...typeof record.reason === "string" ? { reason: record.reason } : {},
			...Array.isArray(record.expected) ? { expected: record.expected.filter((value) => typeof value === "string") } : {},
			...Array.isArray(record.claims) ? { claims: record.claims.filter((claim) => Boolean(claim) && typeof claim === "object").map((claim) => ({
				moduleId: typeof claim.moduleId === "string" ? claim.moduleId : "",
				scheme: typeof claim.scheme === "string" ? claim.scheme : "",
				token: typeof claim.token === "string" ? claim.token : ""
			})).filter((claim) => claim.moduleId && claim.token) } : {},
			...typeof record.observed === "string" ? { observed: record.observed } : {},
			...typeof record.rawHex === "string" ? { rawHex: record.rawHex } : {},
			...Array.isArray(record.trace) ? { trace: record.trace.filter((line) => typeof line === "string") } : {},
			...Array.isArray(record.matchedModules) ? { matchedModules: record.matchedModules.filter((value) => typeof value === "string") } : {},
			...typeof record.version === "string" ? { version: record.version } : {},
			...record.owner && typeof record.owner === "object" ? { owner: record.owner } : {}
		});
	}
	return result;
}
function normalizeShellModules(shell) {
	if (!Array.isArray(shell)) return [];
	return shell.filter((item) => Boolean(item) && typeof item === "object").map((item) => {
		const hidFilters = Array.isArray(item.hidFilters) ? item.hidFilters : [];
		const hidKeys = /* @__PURE__ */ new Set();
		for (const filter of hidFilters) {
			if (!filter || typeof filter !== "object") continue;
			const entry = filter;
			const key = require_device_identity.normalizeHidKey(entry.vendorId, entry.productId);
			if (key) hidKeys.add(key);
		}
		return {
			id: typeof item.id === "string" ? item.id : "",
			displayName: typeof item.displayName === "string" ? item.displayName : "",
			version: typeof item.version === "string" ? item.version : "",
			kind: typeof item.kind === "string" ? item.kind : "",
			enabled: item.enabled === true,
			source: typeof item.source === "string" ? item.source : "",
			backendLoaded: item.backendLoaded === true,
			loadError: typeof item.loadError === "string" ? item.loadError : null,
			conflicts: Array.isArray(item.conflicts) ? item.conflicts.filter((conflict) => Boolean(conflict) && typeof conflict === "object").map((conflict) => ({
				type: typeof conflict.type === "string" ? conflict.type : "",
				message: typeof conflict.message === "string" ? conflict.message : "",
				relatedModuleIds: Array.isArray(conflict.relatedModuleIds) ? conflict.relatedModuleIds.filter((value) => typeof value === "string") : []
			})) : [],
			hidKeys: [...hidKeys].sort()
		};
	}).filter((item) => item.id);
}
function normalizeDevices(devices) {
	if (!Array.isArray(devices)) return [];
	return devices.filter((item) => Boolean(item) && typeof item === "object").map((item) => ({
		id: typeof item.id === "string" ? item.id : "",
		name: typeof item.name === "string" ? item.name : "",
		model: typeof item.model === "string" ? item.model : "",
		kind: typeof item.kind === "string" ? item.kind : "",
		vendorId: typeof item.vendorId === "number" ? item.vendorId : 0,
		productId: typeof item.productId === "number" ? item.productId : 0,
		connected: item.connected === true,
		connection: typeof item.connection === "string" ? item.connection : "",
		firmware: typeof item.firmware === "string" ? item.firmware : "",
		transport: typeof item.transport === "string" ? item.transport : null,
		moduleId: typeof item.moduleId === "string" ? item.moduleId : null
	})).filter((item) => item.id);
}
function normalizeIssues(issues) {
	if (!Array.isArray(issues)) return [];
	return issues.filter((item) => Boolean(item) && typeof item === "object").map((item) => ({
		name: typeof item.name === "string" ? item.name : "",
		directory: typeof item.directory === "string" ? item.directory : "",
		message: typeof item.message === "string" ? item.message : ""
	}));
}
/** Read only the tail of a log file so a big HID/stream log never bloats the JSON report. */
async function readLogTail(filePath, maxBytes) {
	const info = await (0, node_fs_promises.stat)(filePath);
	const start = Math.max(0, info.size - maxBytes);
	const length = info.size - start;
	if (length <= 0) return {
		lines: [],
		truncated: false
	};
	const handle = await (0, node_fs_promises.open)(filePath, "r");
	try {
		const buffer = Buffer.alloc(length);
		const { bytesRead } = await handle.read(buffer, 0, length, start);
		let text = buffer.subarray(0, bytesRead).toString("utf8");
		if (start > 0) {
			const firstNewline = text.indexOf("\n");
			if (firstNewline >= 0) text = text.slice(firstNewline + 1);
		}
		return {
			lines: text.split(/\r?\n/).filter((line) => line.trim().length > 0).slice(-200).map((line) => line.length > LOG_LINE_CHARS ? `${line.slice(0, LOG_LINE_CHARS)}…` : line),
			truncated: start > 0
		};
	} finally {
		await handle.close().catch(() => void 0);
	}
}
/** Read a whole log file for export; own loggers cap each file at 8 MB, 32 MB is a safety stop. */
async function readLogFull(filePath, maxBytes) {
	const info = await (0, node_fs_promises.stat)(filePath);
	const length = Math.min(info.size, maxBytes);
	if (length <= 0) return {
		content: "",
		contentTruncated: false
	};
	const handle = await (0, node_fs_promises.open)(filePath, "r");
	try {
		const buffer = Buffer.alloc(length);
		const { bytesRead } = await handle.read(buffer, 0, length, 0);
		return {
			content: buffer.subarray(0, bytesRead).toString("utf8"),
			contentTruncated: info.size > maxBytes
		};
	} finally {
		await handle.close().catch(() => void 0);
	}
}
/**
* Persistent logs written outside the diagnostics module:
*  - <userData>/logs/2inhub-YYYY-MM-DD.log (shell global main-process log)
*  - <userData>/<module-data-dir>/logs/*.log (e.g. vgn-s99/logs/s99-hid-*.log)
*/
async function collectLogFiles(userDataDir, includeContent = false) {
	const roots = [{
		kind: "global",
		source: "global",
		dir: (0, node_path.join)(userDataDir, "logs")
	}];
	try {
		for (const entry of await (0, node_fs_promises.readdir)(userDataDir, { withFileTypes: true })) {
			if (!entry.isDirectory() || entry.name === "logs" || entry.name.startsWith(".")) continue;
			const dir = (0, node_path.join)(userDataDir, entry.name, "logs");
			if ((0, node_fs.existsSync)(dir)) roots.push({
				kind: "module",
				source: entry.name,
				dir
			});
		}
	} catch {}
	const candidates = [];
	for (const root of roots) {
		let names;
		try {
			names = await (0, node_fs_promises.readdir)(root.dir);
		} catch {
			continue;
		}
		for (const name of names) {
			if (!/\.log$/i.test(name)) continue;
			const filePath = (0, node_path.join)(root.dir, name);
			try {
				const info = await (0, node_fs_promises.stat)(filePath);
				if (!info.isFile() || info.size <= 0) continue;
				candidates.push({
					root,
					path: filePath,
					size: info.size,
					mtimeMs: info.mtimeMs
				});
			} catch {}
		}
	}
	candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
	const files = [];
	for (const candidate of candidates.slice(0, MAX_LOG_FILES)) try {
		const tail = await readLogTail(candidate.path, LOG_TAIL_BYTES);
		const entry = {
			kind: candidate.root.kind,
			source: candidate.root.source,
			path: candidate.path,
			size: candidate.size,
			modifiedAt: new Date(candidate.mtimeMs).toISOString(),
			truncated: tail.truncated,
			lines: tail.lines
		};
		if (includeContent) {
			const full = await readLogFull(candidate.path, LOG_EXPORT_MAX_BYTES);
			entry.content = full.content;
			entry.contentTruncated = full.contentTruncated;
		}
		files.push(entry);
	} catch {}
	return files;
}
async function activate(context) {
	if (context.moduleId !== "twoinhub.diagnostics") console.warn(`[diagnostics] unexpected module id ${context.moduleId}`);
	patchConsole();
	const diagnosticsDir = (0, node_path.join)(context.userDataDir, "diagnostics");
	const latestPath = (0, node_path.join)(diagnosticsDir, "latest.json");
	const workerPath = (0, node_path.join)(context.moduleDir, "backend", "diag-worker.cjs");
	const coordinationDir = (0, node_path.join)(context.userDataDir, "device-coordination");
	const keyEvents = [];
	let listening = false;
	let lastReport = null;
	const worker = new WorkerClient(workerPath, {}, (event) => {
		keyEvents.push(event);
		if (keyEvents.length > 120) keyEvents.splice(0, keyEvents.length - 120);
		context.emit("diagnostic.key", event);
	});
	const runWorkerInspect = async (vendorIds, claims) => {
		const reply = await worker.request({
			cmd: "inspect",
			vendorIds,
			claims,
			coordinationDir
		});
		if (reply.ok !== true) return {
			hid: {
				skipped: true,
				skippedReason: "worker-error",
				vendorIds,
				interfaces: [],
				error: typeof reply.message === "string" ? reply.message : "worker inspect failed"
			},
			probes: []
		};
		const hidRaw = reply.hid && typeof reply.hid === "object" ? reply.hid : {};
		const interfaces = [];
		if (Array.isArray(hidRaw.interfaces)) for (const item of hidRaw.interfaces) {
			if (!item || typeof item !== "object") continue;
			const entry = item;
			if (typeof entry.path !== "string") continue;
			interfaces.push({
				path: entry.path,
				vendorId: typeof entry.vendorId === "number" ? entry.vendorId : 0,
				productId: typeof entry.productId === "number" ? entry.productId : 0,
				usagePage: typeof entry.usagePage === "number" ? entry.usagePage : 0,
				usage: typeof entry.usage === "number" ? entry.usage : 0,
				inputReportLength: typeof entry.inputReportLength === "number" ? entry.inputReportLength : 0,
				outputReportLength: typeof entry.outputReportLength === "number" ? entry.outputReportLength : 0,
				featureReportLength: typeof entry.featureReportLength === "number" ? entry.featureReportLength : 0,
				productString: typeof entry.productString === "string" ? entry.productString : null,
				manufacturer: typeof entry.manufacturer === "string" ? entry.manufacturer : null,
				serialNumber: typeof entry.serialNumber === "string" ? entry.serialNumber : null
			});
		}
		return {
			hid: {
				skipped: hidRaw.skipped === true,
				skippedReason: typeof hidRaw.skippedReason === "string" ? hidRaw.skippedReason : null,
				vendorIds,
				interfaces,
				error: typeof hidRaw.error === "string" ? hidRaw.error : null
			},
			probes: normalizeProbeList(reply.probes)
		};
	};
	return {
		commands: {
			async "diagnostics.collect"(input) {
				const snapshot = input && typeof input === "object" ? input : {};
				const disabled = await readDisabledList(context.userDataDir);
				const diskScan = await scanManifests(context, disabled);
				const coordination = await readCoordination(context.userDataDir);
				const shellModules = normalizeShellModules(snapshot.modules);
				const devices = normalizeDevices(snapshot.devices);
				const issues = normalizeIssues(snapshot.scanIssues);
				const vendorIds = diskScan.vendorIds.length > 0 ? diskScan.vendorIds : FALLBACK_VENDOR_IDS;
				let hid = {
					skipped: true,
					skippedReason: "not-run",
					vendorIds,
					interfaces: [],
					error: null
				};
				let probes = [];
				try {
					const inspect = await runWorkerInspect(vendorIds, diskScan.claims);
					hid = inspect.hid;
					probes = inspect.probes;
				} catch (error) {
					hid = {
						skipped: true,
						skippedReason: "worker-error",
						vendorIds,
						interfaces: [],
						error: errorMessage(error)
					};
				}
				const appInfoRaw = snapshot.appInfo && typeof snapshot.appInfo === "object" ? snapshot.appInfo : {};
				const logFiles = await collectLogFiles(context.userDataDir);
				const report = {
					schema: DIAGNOSTICS_SCHEMA,
					generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
					app: {
						version: typeof appInfoRaw.version === "string" ? appInfoRaw.version : electron.app.getVersion(),
						electron: typeof appInfoRaw.electron === "string" ? appInfoRaw.electron : process.versions.electron ?? "",
						chrome: typeof appInfoRaw.chrome === "string" ? appInfoRaw.chrome : process.versions.chrome ?? "",
						node: typeof appInfoRaw.node === "string" ? appInfoRaw.node : process.versions.node ?? "",
						platform: typeof appInfoRaw.platform === "string" ? appInfoRaw.platform : process.platform,
						arch: process.arch,
						osRelease: process.getSystemVersion?.() ?? "",
						isPackaged: context.isPackaged,
						appPath: context.appPath,
						resourcesDir: context.resourcesDir,
						modulesDir: context.modulesDir,
						repoRoot: context.repoRoot,
						userDataDir: context.userDataDir,
						env: {
							TWOINHUB_TRANSPORT: runtimeEnv()["TWOINHUB_TRANSPORT"] ?? null,
							BECODING_TRANSPORT: runtimeEnv()["BECODING_TRANSPORT"] ?? null,
							TWOINHUB_DIAGNOSTICS_HID: runtimeEnv()["TWOINHUB_DIAGNOSTICS_HID"] ?? null,
							TWOINHUB_USER_DATA: runtimeEnv()["TWOINHUB_USER_DATA"] ?? null,
							TWOINHUB_MODULE_ID: runtimeEnv()["TWOINHUB_MODULE_ID"] ?? null,
							TWOINHUB_DEVICE_COORDINATION_DIR: runtimeEnv()["TWOINHUB_DEVICE_COORDINATION_DIR"] ?? null,
							TWOINHUB_G5_TRACE: runtimeEnv()["TWOINHUB_G5_TRACE"] ?? null
						}
					},
					modules: {
						shell: shellModules,
						disk: diskScan.disk,
						disabled,
						issues: [...issues, ...diskScan.errors.map((message) => ({
							name: "scan",
							directory: "",
							message
						}))]
					},
					coordination,
					devices,
					hid,
					identityProbes: probes,
					inputTest: {
						listening,
						events: [...keyEvents]
					},
					mainLogs: [...logBuffer],
					logs: {
						globalDir: (0, node_path.join)(context.userDataDir, "logs"),
						files: logFiles
					},
					savedPath: null,
					saveError: null
				};
				try {
					await (0, node_fs_promises.mkdir)(diagnosticsDir, { recursive: true });
					await (0, node_fs_promises.writeFile)(latestPath, JSON.stringify(report, null, 2), "utf8");
					report.savedPath = latestPath;
				} catch (error) {
					report.saveError = errorMessage(error);
				}
				lastReport = report;
				return report;
			},
			async "diagnostics.export"() {
				if (!lastReport) return {
					ok: false,
					message: "请先运行一次诊断"
				};
				try {
					await (0, node_fs_promises.mkdir)(diagnosticsDir, { recursive: true });
					const defaultPath = (0, node_path.join)(diagnosticsDir, `2inhub-diagnostics-${nowStamp()}.json`);
					const result = await electron.dialog.showSaveDialog({
						title: "导出诊断文件",
						defaultPath,
						filters: [{
							name: "2InHub 诊断 JSON (*.json)",
							extensions: ["json"]
						}]
					});
					if (result.canceled || !result.filePath) return {
						ok: false,
						canceled: true
					};
					let exportLogFiles = lastReport.logs.files;
					try {
						exportLogFiles = await collectLogFiles(context.userDataDir, true);
					} catch {}
					const exported = {
						...lastReport,
						generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
						logs: {
							...lastReport.logs,
							files: exportLogFiles
						}
					};
					await (0, node_fs_promises.writeFile)(result.filePath, JSON.stringify(exported, null, 2), "utf8");
					return {
						ok: true,
						path: result.filePath
					};
				} catch (error) {
					return {
						ok: false,
						message: errorMessage(error)
					};
				}
			},
			async "diagnostics.query"() {
				try {
					const diskScan = await scanManifests(context, await readDisabledList(context.userDataDir));
					const vendorIds = diskScan.vendorIds.length > 0 ? diskScan.vendorIds : FALLBACK_VENDOR_IDS;
					const g5Models = await loadG5Models(diskScan.disk);
					const reply = await worker.request({
						cmd: "query",
						vendorIds,
						claims: diskScan.claims,
						coordinationDir,
						g5Models
					}, QUERY_TIMEOUT_MS);
					if (reply.ok !== true) return {
						ok: false,
						generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
						results: [],
						message: typeof reply.message === "string" ? reply.message : "worker query failed"
					};
					const query = normalizeQueryResponse(reply.query);
					try {
						await (0, node_fs_promises.mkdir)(diagnosticsDir, { recursive: true });
						await appendQueryLog((0, node_path.join)(diagnosticsDir, "queries.jsonl"), JSON.stringify({
							generatedAt: query.generatedAt,
							results: query.results
						}) + "\n");
					} catch (error) {
						console.warn(`[diagnostics] query log write failed: ${errorMessage(error)}`);
					}
					console.info(`[diagnostics] query results=${query.results.length}` + query.results.map((result) => ` ${result.hidKey}/${result.channel}:${result.status}` + (result.identity?.psd ? ` psd=${result.identity.psd}` : "") + (result.keymap ? ` keymap=${result.keymap.layers.filter((layer) => layer.ok).length}/4` : "")).join(""));
					return query;
				} catch (error) {
					return {
						ok: false,
						generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
						results: [],
						message: errorMessage(error)
					};
				}
			},
			async "diagnostics.openDirectory"() {
				await (0, node_fs_promises.mkdir)(diagnosticsDir, { recursive: true });
				const failure = await electron.shell.openPath(diagnosticsDir);
				if (failure) throw new Error(failure);
				return true;
			},
			async "diagnostics.openLogDirectory"() {
				const globalDir = (0, node_path.join)(context.userDataDir, "logs");
				await (0, node_fs_promises.mkdir)(globalDir, { recursive: true });
				const failure = await electron.shell.openPath(globalDir);
				if (failure) throw new Error(failure);
				return true;
			},
			async "diagnostics.listenStart"() {
				try {
					const reply = await worker.request({ cmd: "listen_start" }, 6e3);
					const ok = reply.ok === true;
					listening = ok;
					return {
						ok,
						message: typeof reply.message === "string" ? reply.message : ok ? "按键听测已开始" : "无法开始按键听测"
					};
				} catch (error) {
					return {
						ok: false,
						message: errorMessage(error)
					};
				}
			},
			async "diagnostics.listenStop"() {
				try {
					const reply = await worker.request({ cmd: "listen_stop" }, 4e3);
					listening = false;
					return {
						ok: reply.ok === true,
						message: typeof reply.message === "string" ? reply.message : "按键听测已停止"
					};
				} catch (error) {
					listening = false;
					return {
						ok: false,
						message: errorMessage(error)
					};
				}
			},
			async "diagnostics.keyEvents"() {
				return [...keyEvents];
			},
			async "diagnostics.clearKeys"() {
				keyEvents.length = 0;
				return true;
			}
		},
		dispose: async () => {
			listening = false;
			worker.dispose();
			restoreConsole();
		}
	};
}
exports.activate = activate;
