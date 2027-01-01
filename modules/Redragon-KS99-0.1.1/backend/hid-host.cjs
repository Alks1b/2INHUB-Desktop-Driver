Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
// \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __exportAll = (all, flags) => {
	let target = Object.setPrototypeOf({}, null);
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return flags & 2 ? target : Object.preventExtensions(target);
};
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_module = require("node:module");
let node_crypto = require("node:crypto");
let node_fs_promises = require("node:fs/promises");
// module-src/kit/shared/color.ts
var BLACK = {
	r: 0,
	g: 0,
	b: 0
};
var WHITE = {
	r: 255,
	g: 255,
	b: 255
};
function parseRgb(text, fallback = WHITE) {
	if (!text) return fallback;
	const s = text.trim().replace(/^#/, "");
	if (!/^[0-9a-fA-F]{6}$/.test(s)) return fallback;
	return {
		r: Number.parseInt(s.slice(0, 2), 16),
		g: Number.parseInt(s.slice(2, 4), 16),
		b: Number.parseInt(s.slice(4, 6), 16)
	};
}
/** Returns null for invalid color text (matches .NET Rgb.Parse throwing). */
function tryParseRgb(text) {
	if (typeof text !== "string") return null;
	const s = text.trim().replace(/^#/, "");
	if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
	return {
		r: Number.parseInt(s.slice(0, 2), 16),
		g: Number.parseInt(s.slice(2, 4), 16),
		b: Number.parseInt(s.slice(4, 6), 16)
	};
}
function rgbToHex(c) {
	const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
	return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase();
}
function rgbEquals(a, b) {
	return a.r === b.r && a.g === b.g && a.b === b.b;
}
function isBlack(c) {
	return c.r === 0 && c.g === 0 && c.b === 0;
}
function colorEntries(colors) {
	if (colors instanceof Map) return [...colors.entries()];
	return Object.entries(colors).map(([key, color]) => [Number(key), color]);
}
// module-src/kit/node/gif-player.ts
var sleep$4 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var GifPlayer = class {
	publish;
	id = "gif";
	runningFlag = false;
	deviceId = "";
	gifId = "";
	leds = [];
	frames = [];
	delays = [];
	brightness = 100;
	speed = 1;
	loop = true;
	nativeTiming = true;
	frameMs = 80;
	frameIndex = 0;
	seekApplied = false;
	wake = null;
	loopPromise = null;
	frame = /* @__PURE__ */ new Map();
	frameVersion = 0;
	framesRendered = 0;
	lastError = null;
	lastTickMs = 0;
	constructor(publish) {
		this.publish = publish;
	}
	get running() {
		return this.runningFlag;
	}
	wakeLoop() {
		const wake = this.wake;
		this.wake = null;
		wake?.();
	}
	startOrUpdate(deviceId, config, replaceFrames) {
		if (replaceFrames) {
			if (!config.frames || config.frames.length === 0 || config.leds.length === 0) return {
				ok: false,
				message: "没有可播放的 GIF 帧"
			};
		}
		let started = false;
		if (!this.runningFlag) {
			if (!replaceFrames || !config.frames || config.frames.length === 0 || config.leds.length === 0) return {
				ok: false,
				message: "GIF 播放引擎尚未启动"
			};
			this.deviceId = deviceId;
			this.gifId = config.gifId;
			this.leds = config.leds;
			this.frames = config.frames.map((frame) => frame.map((cell) => tryParseRgb(cell)));
			this.delays = config.delays;
			this.brightness = config.brightness;
			this.speed = config.speed;
			this.loop = config.loop;
			this.nativeTiming = config.nativeTiming;
			this.frameMs = config.frameMs;
			this.frameIndex = Math.max(0, Math.min(this.frames.length - 1, config.startFrame));
			this.seekApplied = false;
			this.frame = /* @__PURE__ */ new Map();
			this.frameVersion++;
			this.framesRendered = 0;
			this.lastError = null;
			this.lastTickMs = 0;
			this.runningFlag = true;
			this.loopPromise = this.runLoop();
			started = true;
		} else if (replaceFrames) {
			this.deviceId = deviceId;
			this.gifId = config.gifId;
			this.leds = config.leds;
			this.frames = (config.frames ?? []).map((frame) => frame.map((cell) => tryParseRgb(cell)));
			this.delays = config.delays;
			this.brightness = config.brightness;
			this.speed = config.speed;
			this.loop = config.loop;
			this.nativeTiming = config.nativeTiming;
			this.frameMs = config.frameMs;
			this.frameIndex = Math.max(0, Math.min(this.frames.length - 1, config.startFrame));
			this.seekApplied = true;
			this.wakeLoop();
		} else {
			this.brightness = config.brightness;
			this.speed = config.speed;
			this.loop = config.loop;
			this.nativeTiming = config.nativeTiming;
			this.frameMs = config.frameMs;
		}
		return {
			ok: true,
			message: started ? "GIF 灯效已开始" : "已更新 GIF 灯效参数"
		};
	}
	update(_deviceId, config, seekFrame) {
		if (!this.runningFlag) return {
			ok: true,
			message: "GIF 灯效未在运行"
		};
		this.brightness = config.brightness;
		this.speed = config.speed;
		this.loop = config.loop;
		this.nativeTiming = config.nativeTiming;
		this.frameMs = config.frameMs;
		if (typeof seekFrame === "number" && this.frames.length > 0) {
			this.frameIndex = Math.max(0, Math.min(this.frames.length - 1, seekFrame));
			this.seekApplied = true;
			this.wakeLoop();
		}
		return {
			ok: true,
			message: "已更新 GIF 灯效参数"
		};
	}
	async stop() {
		if (!this.runningFlag && this.loopPromise === null) return;
		this.runningFlag = false;
		this.wakeLoop();
		const promise = this.loopPromise;
		this.loopPromise = null;
		if (promise) await Promise.race([promise, sleep$4(800)]);
		this.frame = /* @__PURE__ */ new Map();
		this.frameVersion++;
		this.frames = [];
		this.leds = [];
		this.delays = [];
		this.seekApplied = false;
	}
	async runLoop() {
		while (true) {
			if (!this.runningFlag) break;
			const frames = this.frames;
			const leds = this.leds;
			if (frames.length === 0 || leds.length === 0) break;
			const frameIndex = Math.max(0, Math.min(frames.length - 1, this.frameIndex));
			const started = Date.now();
			try {
				const output = buildFrame(frames[frameIndex] ?? [], leds, this.brightness);
				this.frame = new Map(output);
				this.frameVersion++;
				this.framesRendered++;
				this.lastError = null;
				this.publish(this.deviceId, output);
			} catch (error) {
				this.lastError = error instanceof Error ? error.message : String(error);
				console.warn(`[gif-player] gif loop: ${this.lastError}`);
			}
			Date.now() - started;
			const delay = frameDelay(frameIndex, this.delays, this.nativeTiming, this.speed, this.frameMs);
			this.lastTickMs = delay;
			if (!this.runningFlag) break;
			const wait = frames.length > 1 ? delay : 1e3;
			await new Promise((resolve) => {
				let done = false;
				const finish = () => {
					if (done) return;
					done = true;
					clearTimeout(timer);
					this.wake = null;
					resolve();
				};
				const timer = setTimeout(finish, wait);
				this.wake = finish;
			});
			if (!this.runningFlag) break;
			if (this.seekApplied) {
				this.seekApplied = false;
				continue;
			}
			if (frames.length > 1) {
				if (this.frameIndex + 1 >= frames.length) {
					if (this.loop) this.frameIndex = 0;
					else {
						this.frameIndex = Math.max(0, frames.length - 1);
						await sleep$4(180);
						if (this.runningFlag) this.runningFlag = false;
						break;
					}
				} else this.frameIndex++;
			}
		}
	}
	buildStatus() {
		const frame = {};
		for (const [led, color] of this.frame) frame[led] = rgbToHex(color);
		return {
			engine: "backend",
			running: this.runningFlag,
			deviceId: this.deviceId,
			gifId: this.gifId,
			frameIndex: this.frameIndex,
			frameCount: this.frames.length,
			framesRendered: this.framesRendered,
			frameVersion: this.frameVersion,
			frame,
			lastError: this.lastError,
			tickMs: this.lastTickMs
		};
	}
};
function frameDelay(frameIndex, delays, nativeTiming, speed, frameMs) {
	const nativeDelay = frameIndex >= 0 && frameIndex < delays.length ? delays[frameIndex] : 0;
	const raw = nativeTiming && nativeDelay > 0 ? nativeDelay / Math.max(.25, speed) : frameMs > 0 ? frameMs : 80;
	return Math.max(20, Math.min(500, Math.round(raw)));
}
function buildFrame(frame, leds, brightness) {
	const output = /* @__PURE__ */ new Map();
	const scale = brightness < 100;
	const k = Math.max(0, Math.min(1, brightness / 100));
	const length = Math.min(frame.length, leds.length);
	for (let i = 0; i < length; i++) {
		const color = frame[i];
		if (!color) continue;
		if (scale) {
			const r = Math.max(0, Math.min(255, Math.round(color.r * k)));
			const g = Math.max(0, Math.min(255, Math.round(color.g * k)));
			const b = Math.max(0, Math.min(255, Math.round(color.b * k)));
			if (r === 0 && g === 0 && b === 0) continue;
			output.set(leds[i], {
				r,
				g,
				b
			});
		} else output.set(leds[i], color);
	}
	return output;
}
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
var koffi$1 = loadKoffi();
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
koffi$1.struct("TWOINHUB_HOOK_MSG", {
	hwnd: "uintptr",
	message: "uint32",
	wParam: "uintptr",
	lParam: "uintptr",
	time: "uint32",
	ptX: "int32",
	ptY: "int32"
});
koffi$1.struct("TWOINHUB_HOOK_POINT", {
	x: "int32",
	y: "int32"
});
var LowLevelProc = koffi$1.proto("intptr __stdcall TwoInHubLowLevelProc(int nCode, uintptr wParam, uintptr lParam)");
var user32 = koffi$1.load("user32.dll");
var kernel$1 = koffi$1.load("kernel32.dll");
var SetWindowsHookExW = user32.func("void * __stdcall SetWindowsHookExW(int idHook, TwoInHubLowLevelProc *lpfn, void *hMod, uint32 dwThreadId)");
var CallNextHookEx = user32.func("intptr __stdcall CallNextHookEx(void *hhk, int nCode, uintptr wParam, uintptr lParam)");
var UnhookWindowsHookEx = user32.func("bool __stdcall UnhookWindowsHookEx(void *hhk)");
var PeekMessageW = user32.func("bool __stdcall PeekMessageW(_Out_ TWOINHUB_HOOK_MSG *lpMsg, void *hWnd, uint32 wMsgFilterMin, uint32 wMsgFilterMax, uint32 wRemoveMsg)");
var TranslateMessage = user32.func("bool __stdcall TranslateMessage(TWOINHUB_HOOK_MSG *lpMsg)");
var DispatchMessageW = user32.func("intptr __stdcall DispatchMessageW(TWOINHUB_HOOK_MSG *lpMsg)");
var GetModuleHandleW = kernel$1.func("void * __stdcall GetModuleHandleW(str16 lpModuleName)");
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
		if (!this.keyProc) this.keyProc = koffi$1.register((nCode, wParam, lParam) => this.keyCallback(nCode, wParam, lParam), koffi$1.pointer(LowLevelProc));
		if (!this.mouseProc) this.mouseProc = koffi$1.register((nCode, wParam, lParam) => this.mouseCallback(nCode, wParam, lParam), koffi$1.pointer(LowLevelProc));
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
				const vk = koffi$1.decode(lParam, "int32");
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
			if (msg === WM_XBUTTONDOWN || msg === WM_XBUTTONUP) action = [(koffi$1.decode(lParam, 8, "uint32") >>> 16 & 65535) === 2 ? "前进" : "后退", msg === WM_XBUTTONDOWN];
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
				koffi$1.unregister(this.keyProc);
			} catch {}
			this.keyProc = null;
		}
		if (this.mouseProc) {
			try {
				koffi$1.unregister(this.mouseProc);
			} catch {}
			this.mouseProc = null;
		}
		this.state.inputActive = false;
		this.state.winLock = false;
	}
};
// module-src/kit/node/stream-sink.ts
var sleep$3 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/**
* Realtime frame output: owns one frame slot + pacing pump PER DEVICE.
* Producers (music / GIF / external frame pushes) only call `publish(deviceId, colors)`;
* the sink handles HID cadence, coalescing and stop semantics. Each device in a
* module runs independently so a second keyboard can never steal another's frames.
*/
var StreamSink = class {
	findDevice;
	ledLimit;
	pumps = /* @__PURE__ */ new Map();
	framesReceived = 0;
	framesCoalesced = 0;
	lastPumpPeriodMs = 0;
	lastPumpElapsedMs = 0;
	lastStreamError = null;
	disposed = false;
	wiredFramePeriodMs = 62;
	constructor(findDevice, ledLimit) {
		this.findDevice = findDevice;
		this.ledLimit = ledLimit;
	}
	get disposedFlag() {
		return this.disposed;
	}
	get streamActiveFlag() {
		return this.pumps.size > 0;
	}
	/** Pumps are created on demand by publish(); start() exists for host symmetry. */
	start() {}
	/**
	* Producer entry: publish a rendered frame for a device (or "*" for the next
	* frame command). Coalesces with any unsent frame for that device.
	*/
	publish(deviceId, frame) {
		if (this.disposed) return;
		const key = deviceId || "*";
		let pump = this.pumps.get(key);
		if (!pump) {
			pump = this.createPump(key, new Map(frame));
			this.pumps.set(key, pump);
		} else {
			if (pump.sentVersion < pump.version) pump.framesCoalesced++;
			pump.frame = new Map(frame);
			pump.version++;
		}
		pump.active = true;
	}
	/** Raw `frame` command: LED index -> #RRGGBB. */
	handleFrameCommand(root) {
		const key = typeof root.deviceId === "string" && root.deviceId ? root.deviceId : "*";
		const limit = Math.max(1, Math.min(256, this.ledLimit(key === "*" ? null : key)));
		const colors = /* @__PURE__ */ new Map();
		const rawColors = root.colors;
		if (rawColors && typeof rawColors === "object" && !Array.isArray(rawColors)) for (const [ledText, value] of Object.entries(rawColors)) {
			const led = Number.parseInt(ledText, 10);
			if (!Number.isInteger(led) || led < 0 || led >= limit) continue;
			if (typeof value !== "string" || !value.trim()) continue;
			colors.set(led, parseRgb(value, BLACK));
		}
		this.framesReceived++;
		let pump = this.pumps.get(key);
		if (!pump) {
			pump = this.createPump(key, colors);
			this.pumps.set(key, pump);
		} else {
			if (pump.sentVersion < pump.version) this.framesCoalesced++;
			pump.frame = colors;
			pump.version++;
		}
		pump.framesReceived++;
		pump.active = true;
	}
	clear(deviceId) {
		if (deviceId) {
			const pump = this.pumps.get(deviceId);
			if (pump) {
				pump.active = false;
				this.pumps.delete(deviceId);
			}
			return;
		}
		for (const pump of this.pumps.values()) pump.active = false;
		this.pumps.clear();
	}
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		const loops = [...this.pumps.values()].map((pump) => pump.loop);
		for (const pump of this.pumps.values()) pump.active = false;
		this.pumps.clear();
		if (loops.length > 0) await Promise.race([Promise.all(loops), sleep$3(800)]);
	}
	diagnostics(deviceId) {
		const pump = deviceId ? this.pumps.get(deviceId) : void 0;
		const device = this.findDevice(deviceId ?? null) ?? this.findDevice(null);
		let framesSent = 0;
		if (pump) framesSent = pump.framesSent;
		else for (const item of this.pumps.values()) framesSent += item.framesSent;
		const connection = device ? device.wired ? "wired" : "wireless" : "offline";
		const result = {
			streamActive: deviceId ? Boolean(pump?.active) : this.pumps.size > 0,
			framesSent,
			framesReceived: pump ? pump.framesReceived : this.framesReceived,
			framesCoalesced: pump ? pump.framesCoalesced : this.framesCoalesced,
			lastStreamError: this.lastStreamError,
			connection,
			pumpPeriodMs: this.lastPumpPeriodMs,
			pumpElapsedMs: this.lastPumpElapsedMs
		};
		if (device) {
			const tuning = device.streamCost().tuning;
			if (tuning) result.tuning = tuning;
		}
		return result;
	}
	createPump(key, initial) {
		const pump = {
			frame: initial,
			version: 1,
			sentVersion: 0,
			active: true,
			pumping: false,
			loop: Promise.resolve(),
			framesSent: 0,
			framesReceived: 0,
			framesCoalesced: 0
		};
		pump.loop = this.loop(key, pump);
		return pump;
	}
	async loop(key, pump) {
		let errorBackoffMs = 120;
		while (!this.disposed && pump.active) {
			const started = Date.now();
			const device = this.findDevice(key === "*" ? null : key);
			if (!device) {
				this.lastStreamError = "设备不支持流式帧";
				await sleep$3(120);
				continue;
			}
			try {
				if (pump.pumping) {
					await sleep$3(5);
					continue;
				}
				pump.pumping = true;
				try {
					if (!pump.active) continue;
					const frame = pump.frame;
					const version = pump.version;
					await device.showFrame(frame);
					if (version > pump.sentVersion) pump.sentVersion = version;
					const cost = device.streamCost();
					if (device.wired || cost.pages > 0) pump.framesSent++;
					this.lastStreamError = null;
				} finally {
					pump.pumping = false;
				}
			} catch (error) {
				this.lastStreamError = error instanceof Error ? error.message : String(error);
				console.warn(`[hid-host] frame error: ${this.lastStreamError}`);
				const wait = errorBackoffMs;
				errorBackoffMs = Math.min(2e3, Math.round(errorBackoffMs * 1.5));
				await sleep$3(wait);
				continue;
			}
			errorBackoffMs = 120;
			const elapsed = Date.now() - started;
			this.lastPumpElapsedMs = elapsed;
			const cost = device.streamCost();
			let period;
			if (device.wired) {
				const override = device.wiredPeriodMs?.();
				period = typeof override === "number" && Number.isFinite(override) && override > 0 ? Math.max(20, Math.min(200, Math.round(override))) : this.wiredFramePeriodMs;
			} else {
				const pages = cost.pages;
				const pageDelay = cost.pageDelayMs;
				if (pages <= 0) period = 20;
				else {
					const pageCost = Math.max(48, Math.min(160, pages * Math.max(0, pageDelay) + pages * 3 + 16));
					period = Math.max(48, Math.min(180, Math.max(elapsed + 8, pageCost)));
				}
			}
			this.lastPumpPeriodMs = period;
			const remaining = period - elapsed;
			if (remaining > 0) await sleep$3(remaining);
		}
	}
};
var BAND_EDGES = [
	30,
	60,
	100,
	160,
	240,
	300,
	350,
	400,
	440,
	500,
	600,
	800,
	1e3,
	1500,
	2e3,
	2600,
	3e3,
	4e3,
	6e3,
	8e3,
	1e4,
	14e3,
	16e3
];
var BAND_TRIM = [
	2,
	0,
	-1,
	-1,
	2,
	2,
	9,
	13,
	8,
	29,
	7,
	2,
	-1,
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	0
];
var FFT_SIZE = 1024;
var TICK_MS = 18;
var SILENT_TICKS_TO_CLEAR = 14;
var SESSION_SILENT_RESTART_MS = 5e3;
var SESSION_NO_PACKET_RESTART_MS = 3e3;
var SESSION_RESTART_DELAY_MS = 400;
var WINDOW = (() => {
	const w = new Float64Array(FFT_SIZE);
	for (let i = 0; i < FFT_SIZE; i++) w[i] = .5 - .5 * Math.cos(2 * Math.PI * i / 1023);
	return w;
})();
var loopbackModule;
function loadLoopback() {
	if (loopbackModule !== void 0) return loopbackModule;
	try {
		const mod = loadAppModule("loopback-capture");
		loopbackModule = mod && typeof mod.LoopbackCapture === "function" ? mod : null;
	} catch (error) {
		console.warn(`[hid-host] audio capture unavailable: ${error instanceof Error ? error.message : String(error)}`);
		loopbackModule = null;
	}
	return loopbackModule;
}
var AudioCapture = class {
	levels = /* @__PURE__ */ new Int32Array(23);
	bands = /* @__PURE__ */ new Float32Array(23);
	level = 0;
	bass = 0;
	mid = 0;
	gain = 1;
	noiseFloor = .05;
	lastPeak = 0;
	lastError = null;
	silentTicks = 0;
	lastPacketAt = 0;
	peakAccum = 0;
	capture = null;
	running = false;
	sessionStartedAt = 0;
	tickTimer = null;
	restartTimer = null;
	re = new Float64Array(FFT_SIZE);
	im = new Float64Array(FFT_SIZE);
	db = /* @__PURE__ */ new Float64Array(23);
	get isRunning() {
		return this.running;
	}
	start() {
		if (this.running) return;
		this.running = true;
		this.lastError = null;
		this.silentTicks = 0;
		this.peakAccum = 0;
		this.level = 0;
		this.lastPeak = 0;
		this.openSession();
		this.tickTimer = setInterval(() => this.tickOnce(), TICK_MS);
		this.tickTimer.unref?.();
	}
	stop() {
		if (!this.running && !this.capture && !this.tickTimer && !this.restartTimer) return;
		this.running = false;
		if (this.tickTimer) {
			clearInterval(this.tickTimer);
			this.tickTimer = null;
		}
		if (this.restartTimer) {
			clearTimeout(this.restartTimer);
			this.restartTimer = null;
		}
		this.closeSession();
		this.level = 0;
		this.bass = 0;
		this.mid = 0;
		this.levels.fill(0);
		this.bands.fill(0);
		this.lastPeak = 0;
		this.silentTicks = 0;
	}
	/**
	* Kept for the music loop: the watchdog/auto-gain now run on their own 18 ms
	* tick (like the legacy AudioCapture behavior), so this only reports a terminal addon error.
	*/
	tick() {
		if (!this.running) return;
		const captureError = this.capture?.lastError;
		if (captureError) this.lastError = captureError;
	}
	openSession() {
		const mod = loadLoopback();
		if (!mod) {
			this.lastError = "loopback-capture addon unavailable";
			return;
		}
		try {
			this.closeSession();
			const capture = new mod.LoopbackCapture();
			capture.startSystemAudio((chunk) => this.onChunk(chunk));
			this.capture = capture;
			this.sessionStartedAt = Date.now();
			this.lastPacketAt = this.sessionStartedAt;
			this.peakAccum = 0;
			this.lastError = null;
		} catch (error) {
			this.closeSession();
			this.lastError = error instanceof Error ? error.message : String(error);
			console.warn(`[hid-host] audio start: ${this.lastError}`);
		}
	}
	closeSession() {
		const capture = this.capture;
		this.capture = null;
		if (!capture) return;
		try {
			capture.stop();
		} catch (error) {
			this.lastError = error instanceof Error ? error.message : String(error);
		}
	}
	scheduleRestart() {
		if (!this.running || this.restartTimer) return;
		this.closeSession();
		this.restartTimer = setTimeout(() => {
			this.restartTimer = null;
			if (!this.running) return;
			this.openSession();
		}, SESSION_RESTART_DELAY_MS);
		this.restartTimer.unref?.();
	}
	/** 18 ms analysis tick (legacy RunSession loop body). */
	tickOnce() {
		if (!this.running) return;
		const captureError = this.capture?.lastError;
		if (captureError) {
			this.lastError = captureError;
			this.scheduleRestart();
			return;
		}
		const now = Date.now();
		let peak = this.peakAccum;
		this.peakAccum = 0;
		if (peak < this.noiseFloor) peak = 0;
		this.lastPeak = peak;
		if (peak < .002) this.silentTicks++;
		else this.silentTicks = 0;
		if (this.silentTicks >= SILENT_TICKS_TO_CLEAR) {
			this.levels.fill(0);
			this.bands.fill(0);
			this.bass = 0;
			this.mid = 0;
		}
		const level = Math.min(1, peak * this.gain);
		this.level = Math.max(this.level * .7, level);
		if (peak > .002) this.gain = Math.max(.5, Math.min(24, this.gain * (peak * this.gain < .75 ? 1.06 : .96)));
		if (this.capture && now - this.sessionStartedAt > SESSION_SILENT_RESTART_MS && this.level < .004 && now - this.lastPacketAt > SESSION_NO_PACKET_RESTART_MS) this.scheduleRestart();
	}
	onChunk(chunk) {
		if (!this.running) return;
		const channels = 2;
		const sampleRate = 48e3;
		const frames = Math.floor(chunk.length / 2 / channels);
		if (frames < 64) return;
		let peak = 0;
		for (let i = 0; i < frames; i++) {
			const value = chunk.readInt16LE(i * channels * 2) / 32768;
			const abs = Math.abs(value);
			if (abs > peak) peak = abs;
		}
		if (peak > this.peakAccum) this.peakAccum = peak;
		this.lastPacketAt = Date.now();
		const start = frames > FFT_SIZE ? frames - FFT_SIZE : 0;
		const avail = frames - start;
		for (let i = 0; i < avail; i++) {
			const frameOffset = (start + i) * channels * 2;
			const value = chunk.readInt16LE(frameOffset) / 32768;
			this.re[i] = value * WINDOW[i];
			this.im[i] = 0;
		}
		for (let i = avail; i < FFT_SIZE; i++) {
			this.re[i] = 0;
			this.im[i] = 0;
		}
		this.fft();
		this.accumulateBands(peak, channels, sampleRate);
	}
	fft() {
		const n = FFT_SIZE;
		const re = this.re;
		const im = this.im;
		for (let i = 1, j = 0; i < n; i++) {
			let bit = 512;
			for (; j & bit; bit >>= 1) j ^= bit;
			j ^= bit;
			if (i < j) {
				let tmp = re[i];
				re[i] = re[j];
				re[j] = tmp;
				tmp = im[i];
				im[i] = im[j];
				im[j] = tmp;
			}
		}
		for (let len = 2; len <= n; len <<= 1) {
			const angle = -2 * Math.PI / len;
			const wLenRe = Math.cos(angle);
			const wLenIm = Math.sin(angle);
			for (let i = 0; i < n; i += len) {
				let wRe = 1;
				let wIm = 0;
				for (let j = 0; j < len / 2; j++) {
					const uRe = re[i + j];
					const uIm = im[i + j];
					const vRe = re[i + j + len / 2] * wRe - im[i + j + len / 2] * wIm;
					const vIm = re[i + j + len / 2] * wIm + im[i + j + len / 2] * wRe;
					re[i + j] = uRe + vRe;
					im[i + j] = uIm + vIm;
					re[i + j + len / 2] = uRe - vRe;
					im[i + j + len / 2] = uIm - vIm;
					const nextRe = wRe * wLenRe - wIm * wLenIm;
					wIm = wRe * wLenIm + wIm * wLenRe;
					wRe = nextRe;
				}
			}
		}
	}
	accumulateBands(_peakRaw, _channels, sampleRate) {
		const n = FFT_SIZE;
		const scale = 4 / n;
		const nyquist = n / 2 - 1;
		for (let b = 0; b < 23; b++) {
			const f0 = BAND_EDGES[b];
			const f1 = b + 1 < 23 ? BAND_EDGES[b + 1] : sampleRate / 2;
			const k0 = Math.max(1, Math.trunc(n * f0 / sampleRate));
			const k1 = Math.min(nyquist, Math.trunc(n * f1 / sampleRate));
			let power = 0;
			for (let k = k0; k <= k1; k++) power += this.re[k] * this.re[k] + this.im[k] * this.im[k];
			const mag = Math.sqrt(power) * scale;
			this.db[b] = 20 * Math.log10(mag + 1e-9) + BAND_TRIM[b];
		}
		for (let b = 0; b < 23; b++) {
			const target = Math.max(0, Math.min(100, Math.trunc(this.db[b] + 85)));
			const prev = this.levels[b];
			const next = target >= prev ? prev + (target - prev) * .75 : prev * .6 + target * .4;
			this.levels[b] = Math.round(next);
			this.bands[b] = this.levels[b] / 100;
		}
		let bassSum = 0;
		for (let b = 0; b < 6; b++) bassSum += this.levels[b];
		let midSum = 0;
		for (let b = 6; b < 13; b++) midSum += this.levels[b];
		this.bass = bassSum / 600;
		this.mid = midSum / 700;
	}
};
// module-src/kit/node/music-tuning.ts
var COLOR_SCHEMES = [
	{
		name: "官方彩虹",
		hue0: 0,
		hue1: 1,
		sat: 1
	},
	{
		name: "海洋",
		hue0: .5,
		hue1: .63,
		sat: .85
	},
	{
		name: "霓虹",
		hue0: .76,
		hue1: .96,
		sat: 1
	},
	{
		name: "日落",
		hue0: .02,
		hue1: .13,
		sat: .95
	},
	{
		name: "森林",
		hue0: .22,
		hue1: .42,
		sat: .9
	},
	{
		name: "冰蓝",
		hue0: .46,
		hue1: .6,
		sat: .55
	},
	{
		name: "紫罗兰",
		hue0: .7,
		hue1: .86,
		sat: .8
	},
	{
		name: "火焰",
		hue0: .96,
		hue1: 1.1,
		sat: 1
	}
];
var WIRED_PACING = {
	name: "有线",
	upTo40: 55,
	upTo60: 70,
	upTo85: 85,
	above85: 100,
	pageDelayMs: 2
};
var OC_PACING = {
	name: "OC",
	upTo40: 16,
	upTo60: 20,
	upTo85: 24,
	above85: 30,
	pageDelayMs: 0
};
var PACING_PROFILES = [
	{
		name: "档1 · 页4",
		upTo40: 75,
		upTo60: 95,
		upTo85: 115,
		above85: 140,
		pageDelayMs: 4
	},
	{
		name: "档2 · 页5",
		upTo40: 75,
		upTo60: 95,
		upTo85: 115,
		above85: 140,
		pageDelayMs: 5
	},
	{
		name: "档3 · 页6",
		upTo40: 75,
		upTo60: 95,
		upTo85: 115,
		above85: 140,
		pageDelayMs: 6
	},
	{
		name: "档4 · 页7",
		upTo40: 75,
		upTo60: 95,
		upTo85: 115,
		above85: 140,
		pageDelayMs: 7
	},
	{
		name: "保守 · 页7",
		upTo40: 90,
		upTo60: 110,
		upTo85: 130,
		above85: 150,
		pageDelayMs: 7
	}
];
/** Clamp helper matching `Math.Clamp` (NaN stays NaN only where legacy would throw; callers pass finite). */
function clamp(x, lo, hi) {
	return x < lo ? lo : x > hi ? hi : x;
}
/** legacy `Math.Round(double)` uses banker's rounding (to-even). */
function roundEven(x) {
	const f = Math.floor(x);
	const diff = x - f;
	if (diff > .5) return f + 1;
	if (diff < .5) return f;
	return f % 2 === 0 ? f : f + 1;
}
var MusicTuningState = class {
	/** Whole-keyboard brightness multiplier (0.4..1.6). */
	brightness = 1;
	/** Global speed multiplier; >1 is faster. */
	speed = 1.2;
	/** Level / gain multiplier. */
	gain = 1;
	/** Sensitivity (0.5..2.5); used as input pre-gain in the renderer. */
	sensitivity = 1;
	hueRotate = 0;
	hueWheelEasterEgg = false;
	rippleSpeed = .55;
	rippleWidth = 1.35;
	/** Inter-frame colour smoothing (seconds). */
	smoothSeconds = .1;
	defaultFrameMs = 80;
	pageDelayMs = 6;
	fullFrames = true;
	gradientColors = true;
	fadeOutSeconds = .35;
	silenceHoldSeconds = 1.2;
	minBrightness = .2;
	fadeInSeconds = .45;
	useWiredPacing = false;
	ocMode = false;
	smoothColors = false;
	wirelessHueLevels = 12;
	wirelessHueSpan = 1;
	pacingProfileIndex = 0;
	colorSchemeIndex = 0;
	customScheme = null;
	get pacing() {
		if (!this.useWiredPacing) return PACING_PROFILES[Math.max(0, Math.min(PACING_PROFILES.length - 1, this.pacingProfileIndex))];
		return this.ocMode ? OC_PACING : WIRED_PACING;
	}
	/** OC compresses the colour transition to ≤40 ms so beats feel "harder". */
	get effectiveSmoothSeconds() {
		return this.ocMode && this.useWiredPacing ? Math.min(this.smoothSeconds, .04) : this.smoothSeconds;
	}
	get scheme() {
		if (this.customScheme) return this.customScheme;
		return COLOR_SCHEMES[Math.max(0, Math.min(COLOR_SCHEMES.length - 1, this.colorSchemeIndex))];
	}
	frameMsForPageCost(pages) {
		if (!this.useWiredPacing) return clamp(pages * 12, 44, 160);
		if (this.ocMode) return clamp(pages * 4, 16, 40);
		return clamp(pages * 10, 40, 120);
	}
	frameMsFor(lit) {
		const p = this.pacing;
		if (lit <= 40) return p.upTo40;
		if (lit <= 60) return p.upTo60;
		if (lit <= 85) return p.upTo85;
		return p.above85;
	}
};
function applyMusicTuning(tuning, cfg, wired) {
	tuning.brightness = clamp(cfg.brightness / 100, 0, 1.6);
	tuning.speed = clamp(cfg.speed, .5, 2.5);
	tuning.smoothSeconds = clamp(cfg.smooth, 0, .5);
	tuning.gain = clamp(cfg.gain, .2, 3);
	tuning.sensitivity = clamp(cfg.sensitivity, .5, 2.5);
	tuning.useWiredPacing = wired;
	tuning.ocMode = wired && cfg.ocMode;
	tuning.smoothColors = wired;
	if (cfg.schemeId >= 0 && cfg.schemeId < COLOR_SCHEMES.length) {
		tuning.colorSchemeIndex = cfg.schemeId;
		tuning.customScheme = null;
	} else tuning.customScheme = {
		name: "自定义",
		hue0: cfg.customScheme.hue0,
		hue1: cfg.customScheme.hue1,
		sat: clamp(cfg.customScheme.sat, .2, 1)
	};
}
// module-src/kit/node/music-patterns.ts
function motion(init) {
	return {
		chromaKeyCount: 0,
		chromaAnchor: 0,
		energyKeyGain: 0,
		minKeysAtSilence: 0,
		chromaEnergyKeyGain: -1,
		layout: "BottomUp",
		verticalSweep: false,
		...init
	};
}
function pattern(id, displayName, note, m, visual, frameIntervalMs, extra = {}) {
	return {
		id,
		displayName,
		note,
		motion: m,
		visual,
		frameIntervalMs,
		pageDelayMs: extra.pageDelayMs ?? 0,
		colorSteps: extra.colorSteps ?? 0,
		colorWiredOnly: extra.colorWiredOnly ?? false,
		solidColors: extra.solidColors ?? false
	};
}
/** 设备 13 凌豹K98Pro music presets (MusicPatterns.All). */
var MUSIC_PATTERNS = [
	pattern("m01", "声浪拾级", "频谱柱自底向上生长，低频决定柱高", motion({
		keyCount: 25,
		anchor: 46,
		spread: 116,
		groups: 3,
		frameMs: 63,
		blankRatio: .68,
		chromaGroups: 6,
		triggerLevel: .3,
		chromaKeyCount: 29,
		chromaAnchor: 44,
		energyKeyGain: .85,
		minKeysAtSilence: 6,
		chromaEnergyKeyGain: 0
	}), "SpectrumBars", 130, { pageDelayMs: 6 }),
	pattern("m05", "一石千浪", "每下鼓点从中心扩散一圈，到边缘消失", motion({
		keyCount: 49,
		anchor: 60,
		spread: 100,
		groups: 3,
		frameMs: 80,
		blankRatio: .2,
		chromaGroups: 6,
		triggerLevel: .15,
		energyKeyGain: .7,
		minKeysAtSilence: 10,
		layout: "Sweep"
	}), "Ripple", 160, { colorWiredOnly: true }),
	pattern("m11", "双生声柱", "低频居中、向两侧对称生长", motion({
		keyCount: 60,
		anchor: 60,
		spread: 110,
		groups: 4,
		frameMs: 120,
		blankRatio: .15,
		chromaGroups: 8,
		triggerLevel: .2,
		energyKeyGain: .65,
		minKeysAtSilence: 8,
		layout: "Band"
	}), "MirrorBars", 120, { pageDelayMs: 6 }),
	pattern("m12", "声压刻度", "整体响度决定条长，最直白的律动", motion({
		keyCount: 40,
		anchor: 60,
		spread: 110,
		groups: 2,
		frameMs: 100,
		blankRatio: .1,
		chromaGroups: 6,
		triggerLevel: .15,
		energyKeyGain: .8,
		minKeysAtSilence: 6
	}), "LevelMeter", 120, { pageDelayMs: 6 }),
	pattern("x03", "声呐扫掠", "旋转扫描线，扫过的扇区按频段留下余晖", motion({
		keyCount: 70,
		anchor: 60,
		spread: 110,
		groups: 6,
		frameMs: 65,
		blankRatio: .05,
		chromaGroups: 10,
		triggerLevel: .1,
		energyKeyGain: .85,
		minKeysAtSilence: 4,
		layout: "Radial"
	}), "RadarSweep", 130),
	pattern("x04", "鼓点星火", "每下鼓点随机点亮一批键，快速衰减", motion({
		keyCount: 50,
		anchor: 60,
		spread: 110,
		groups: 5,
		frameMs: 65,
		blankRatio: .1,
		chromaGroups: 10,
		triggerLevel: .1,
		energyKeyGain: .9,
		minKeysAtSilence: 2,
		layout: "Scatter"
	}), "BeatSpark", 95),
	pattern("x06", "中心迸发", "整盘从中心向外涌出，重拍更亮", motion({
		keyCount: 90,
		anchor: 60,
		spread: 110,
		groups: 6,
		frameMs: 65,
		blankRatio: .05,
		chromaGroups: 10,
		triggerLevel: .1,
		energyKeyGain: .9,
		minKeysAtSilence: 4,
		layout: "Radial"
	}), "CenterBurst", 130),
	pattern("x07", "左隅声涌", "左下角起势的对角扩散，边缘带峰值刻线", motion({
		keyCount: 48,
		anchor: 30,
		spread: 70,
		groups: 3,
		frameMs: 110,
		blankRatio: .18,
		chromaGroups: 6,
		triggerLevel: .2,
		energyKeyGain: .65,
		minKeysAtSilence: 6,
		layout: "Radial"
	}), "CornerBurst", 120),
	pattern("x11", "流光暗涌", "多条正弦干涉的平滑色块流动，声压提高对比", motion({
		keyCount: 86,
		anchor: 60,
		spread: 110,
		groups: 5,
		frameMs: 70,
		blankRatio: .05,
		chromaGroups: 10,
		triggerLevel: .1,
		energyKeyGain: .85,
		minKeysAtSilence: 6,
		layout: "Band"
	}), "Plasma", 90),
	pattern("x12", "双潮相击", "频谱柱从左右两侧向中间生长，拍点抬亮", motion({
		keyCount: 70,
		anchor: 60,
		spread: 110,
		groups: 6,
		frameMs: 65,
		blankRatio: .05,
		chromaGroups: 10,
		triggerLevel: .1,
		energyKeyGain: .9,
		minKeysAtSilence: 4,
		layout: "Band"
	}), "BarsCollide", 70),
	pattern("x13", "燎原焰舞", "热场向上扩散的火焰，低频加燃料", motion({
		keyCount: 70,
		anchor: 44,
		spread: 86,
		groups: 4,
		frameMs: 65,
		blankRatio: .1,
		chromaGroups: 8,
		triggerLevel: .15,
		energyKeyGain: .85,
		minKeysAtSilence: 8
	}), "FireField", 60),
	pattern("x14", "鼓点落格", "每个鼓点冒出 2×2 大方块，快速衰减", motion({
		keyCount: 70,
		anchor: 60,
		spread: 110,
		groups: 6,
		frameMs: 60,
		blankRatio: .05,
		chromaGroups: 10,
		triggerLevel: .1,
		energyKeyGain: .95,
		minKeysAtSilence: 2,
		layout: "Scatter"
	}), "BeatBlocks", 70),
	pattern("x15", "流光巡行", "一条亮棒左右往返，扫过留下余晖", motion({
		keyCount: 50,
		anchor: 60,
		spread: 110,
		groups: 2,
		frameMs: 65,
		blankRatio: .05,
		chromaGroups: 6,
		triggerLevel: .1,
		energyKeyGain: .9,
		minKeysAtSilence: 2,
		layout: "Sweep"
	}), "Scanner", 80)
];
var BY_ID = new Map(MUSIC_PATTERNS.map((p) => [p.id.toLowerCase(), p]));
function findMusicPattern(id) {
	if (!id) return null;
	return BY_ID.get(id.toLowerCase()) ?? null;
}
// module-src/kit/node/music-visual.ts
var GRID_COLS = 18;
var GRID_ROWS = 7;
var BRIGHTNESS_STEPS = 3;
function frac(x) {
	const f = x - Math.floor(x);
	return f < 0 ? f + 1 : f;
}
/** legacy (byte) cast: clamp to 0..255 then truncate toward zero. */
function toByte(x) {
	if (x <= 0) return 0;
	if (x >= 255) return 255;
	return Math.trunc(x);
}
function hash(index, beat) {
	let h = (Math.imul(index >>> 0, 0x9e3779b1) ^ Math.imul(beat >>> 0, 40503)) >>> 0;
	h = (h ^ h >>> 13) >>> 0;
	h = Math.imul(h, 0x5bd1e995) >>> 0;
	return (h ^ h >>> 15) >>> 0;
}
function scaleRgb(c, k) {
	if (k <= 0) return BLACK;
	const kk = roundEven(clamp(k, 0, 1) * BRIGHTNESS_STEPS) / BRIGHTNESS_STEPS;
	if (kk <= 0) return BLACK;
	return {
		r: toByte(c.r * kk),
		g: toByte(c.g * kk),
		b: toByte(c.b * kk)
	};
}
function mixRgb(a, b, k) {
	const kk = clamp(k, 0, 1);
	return {
		r: toByte(a.r + (b.r - a.r) * kk),
		g: toByte(a.g + (b.g - a.g) * kk),
		b: toByte(a.b + (b.b - a.b) * kk)
	};
}
function hueOf(c) {
	const r = c.r / 255;
	const g = c.g / 255;
	const b = c.b / 255;
	const max = Math.max(r, Math.max(g, b));
	const d = max - Math.min(r, Math.min(g, b));
	if (d < 1e-6) return 0;
	let h;
	if (max === r) h = (g - b) / d % 6;
	else if (max === g) h = (b - r) / d + 2;
	else h = (r - g) / d + 4;
	h /= 6;
	return h < 0 ? h + 1 : h;
}
function fromHue(h, s, v) {
	const hh = frac(h);
	const i = Math.trunc(hh * 6);
	const f = hh * 6 - i;
	const p = v * (1 - s);
	const q = v * (1 - f * s);
	const t = v * (1 - (1 - f) * s);
	let r;
	let g;
	let b;
	switch (i % 6) {
		case 0:
			r = v;
			g = t;
			b = p;
			break;
		case 1:
			r = q;
			g = v;
			b = p;
			break;
		case 2:
			r = p;
			g = v;
			b = t;
			break;
		case 3:
			r = p;
			g = q;
			b = v;
			break;
		case 4:
			r = t;
			g = p;
			b = v;
			break;
		default:
			r = v;
			g = p;
			b = q;
	}
	return {
		r: toByte(r * 255),
		g: toByte(g * 255),
		b: toByte(b * 255)
	};
}
/** legacy ShiftHue: rotate the base colour's hue by t*300 degrees. */
function shiftHue(baseColor, tIn) {
	const hue = clamp(tIn, 0, 1) * 300;
	const r = baseColor.r;
	const g = baseColor.g;
	const b = baseColor.b;
	const max = Math.max(r, Math.max(g, b));
	const delta = max - Math.min(r, Math.min(g, b));
	if (delta === 0) return baseColor;
	let h;
	if (max === r) h = 60 * ((g - b) / delta % 6);
	else if (max === g) h = 60 * ((b - r) / delta + 2);
	else h = 60 * ((r - g) / delta + 4);
	h = (h + hue) % 360;
	const s = max === 0 ? 0 : delta / max;
	const v = max / 255;
	const c = v * s;
	const x = c * (1 - Math.abs(h / 60 % 2 - 1));
	const m = v - c;
	let rr;
	let gg;
	let bb;
	switch (Math.trunc(h / 60)) {
		case 0:
			rr = c;
			gg = x;
			bb = 0;
			break;
		case 1:
			rr = x;
			gg = c;
			bb = 0;
			break;
		case 2:
			rr = 0;
			gg = c;
			bb = x;
			break;
		case 3:
			rr = 0;
			gg = x;
			bb = c;
			break;
		case 4:
			rr = x;
			gg = 0;
			bb = c;
			break;
		default:
			rr = c;
			gg = 0;
			bb = x;
	}
	return {
		r: toByte((rr + m) * 255),
		g: toByte((gg + m) * 255),
		b: toByte((bb + m) * 255)
	};
}
function bandAvg(levels, from, to) {
	const n = Math.min(to, levels.length) - from;
	if (n <= 0) return 0;
	let sum = 0;
	for (let i = from; i < from + n; i++) sum += levels[i];
	return sum / (n * 100);
}
function preGain(x, gain) {
	if (x <= 1e-4) return 0;
	const boosted = Math.pow(x, 1 / gain);
	return clamp(1 - Math.pow(1 - boosted, 1), 0, 1);
}
var MusicVisualRenderer = class {
	tuning;
	order = [];
	index;
	u;
	v;
	dist;
	angle;
	/** Deterministic animation clock for low-res state fields (seconds). */
	stateClock = 0;
	/** Vertical center of the A / Q rows in normalized coordinates. */
	centerV = .5;
	expandWave = 0;
	heat = null;
	pongTrail = null;
	lastBeatSeen = 0;
	collidePos = 0;
	scannerPos = 0;
	scannerDir = 1;
	scannerTrail = null;
	smoothMap = /* @__PURE__ */ new Map();
	bassEnv = 0;
	rhythmEnv = 0;
	bassRef = .25;
	beatEnv = 0;
	lastBeat = -1;
	lastSeconds = -1;
	phase = 0;
	silentFor = 0;
	fade = 1;
	beatCooldown = 0;
	beatPending = false;
	ringAge = 10;
	primed = false;
	meterPeak = 0;
	heldLevel = 0;
	beatCount = 0;
	/** True when the current frame is in silence / fade-out. */
	silent = false;
	constructor(keys, tuning) {
		this.tuning = tuning;
		const list = keys.filter((k) => k.index >= 0);
		if (list.length === 0) {
			this.index = [];
			this.u = this.v = this.dist = this.angle = [];
			return;
		}
		let minX = 1e400;
		let maxX = -1e400;
		let minY = 1e400;
		let maxY = -1e400;
		for (const k of list) {
			if (k.x < minX) minX = k.x;
			if (k.x > maxX) maxX = k.x;
			if (k.y < minY) minY = k.y;
			if (k.y > maxY) maxY = k.y;
		}
		const w = Math.max(1, maxX - minX);
		const h = Math.max(1, maxY - minY);
		const midX = (minX + maxX) / 2;
		const midY = (minY + maxY) / 2;
		const half = Math.max(w, h) / 2;
		const seen = /* @__PURE__ */ new Set();
		const idx = [];
		const u = [];
		const v = [];
		const dist = [];
		const ang = [];
		for (const k of list) {
			if (seen.has(k.index)) continue;
			seen.add(k.index);
			idx.push(k.index);
			u.push((k.x - minX) / w);
			v.push(1 - (k.y - minY) / h);
			const dx = (k.x - midX) / half;
			const dy = (midY - k.y) / half;
			dist.push(Math.sqrt(dx * dx + dy * dy));
			ang.push(Math.atan2(dy, dx));
		}
		this.index = idx;
		this.u = u;
		this.v = v;
		this.dist = dist;
		this.angle = ang;
		const centerKeys = list.filter((k) => k.label.toLowerCase() === "a" || k.label.toLowerCase() === "q");
		if (centerKeys.length > 0) {
			let sum = 0;
			for (const k of centerKeys) sum += 1 - (k.y - minY) / h;
			this.centerV = clamp(sum / centerKeys.length, .05, .95);
		}
	}
	get keyCount() {
		return this.index.length;
	}
	get beatAgeSeconds() {
		return this.lastBeat < 0 ? 99 : Math.max(0, this.lastSeconds - this.lastBeat);
	}
	get beats() {
		return this.beatCount;
	}
	deltaSeconds(seconds) {
		const dt = this.lastSeconds < 0 ? 0 : seconds - this.lastSeconds;
		this.lastSeconds = seconds;
		return clamp(dt, 0, .25);
	}
	updateDynamics(bass, dt) {
		if (!this.primed) {
			this.bassEnv = bass;
			this.bassRef = Math.max(.08, bass);
			this.primed = true;
		}
		const rise = bass - this.bassEnv;
		this.bassEnv = bass > this.bassEnv ? bass : this.bassEnv * (1 - Math.min(.35, 3.2 * dt));
		this.rhythmEnv = bass > this.rhythmEnv ? bass : this.rhythmEnv * (1 - Math.min(.3, 2.6 * dt));
		this.beatEnv *= Math.max(0, 1 - 6 * dt);
		if (bass > .2 && rise > .05 && this.beatCooldown <= 0) {
			this.beatEnv = Math.min(1, .45 + .75 * bass);
			this.beatPending = true;
			this.ringAge = 0;
			this.beatCount++;
			this.beatCooldown = .16;
		}
		this.beatCooldown -= dt;
		this.bassRef = this.bassRef * .92 + bass * .08;
		return this.beatEnv;
	}
	render(visual, rawLevels, seconds, color, chromatic, solidColor = false, colorSteps = 0) {
		const frame = /* @__PURE__ */ new Map();
		if (this.index.length === 0) return frame;
		if (rawLevels.length === 0) {
			this.silent = true;
			return frame;
		}
		const spectrum = new Array(23).fill(0);
		const sourceLength = Math.min(rawLevels.length, 23);
		for (let b = 0; b < sourceLength; b++) spectrum[b] = rawLevels[b];
		const band = new Array(23);
		for (let b = 0; b < 23; b++) band[b] = b >= 5 && b <= 13 ? Math.trunc(spectrum[b] * .55) : spectrum[b];
		const bass = bandAvg(band, 0, 6);
		const mid = bandAvg(band, 6, 13);
		const treble = bandAvg(band, 14, 23);
		const kick = bandAvg(band, 0, 5);
		const hats = bandAvg(band, 14, 19);
		const vocal = bandAvg(spectrum, 5, 14);
		let rhythm = clamp(kick * .9 + hats * .4 - vocal * .18, 0, 1);
		let level = clamp(rhythm * .72 + bass * .18 + treble * .1, 0, 1);
		const sens = clamp(this.tuning.sensitivity, .5, 2.5);
		if (Math.abs(sens - 1) > .01) {
			rhythm = preGain(rhythm, sens);
			level = preGain(level, sens);
		}
		const firstFrame = this.lastSeconds < 0;
		const dt = this.deltaSeconds(seconds);
		const tuning = this.tuning;
		if (level < .045) {
			this.silentFor += dt;
			if (this.silentFor < tuning.silenceHoldSeconds && this.heldLevel > .05) level = this.heldLevel;
			this.fade = Math.max(0, this.fade - dt / Math.max(.05, tuning.fadeOutSeconds));
			this.silent = true;
			if (!firstFrame && this.fade > .02 && this.smoothMap.size > 0) {
				const fading = /* @__PURE__ */ new Map();
				for (const [key, c0] of this.smoothMap) {
					const c = scaleRgb(c0, this.fade);
					if (c.r + c.g + c.b > 8) fading.set(key, c);
				}
				return fading;
			}
			this.smoothMap.clear();
			this.fade = 0;
			this.heldLevel = 0;
			return frame;
		}
		this.silentFor = 0;
		this.heldLevel = level;
		this.silent = false;
		this.fade = Math.min(1, this.fade + dt / Math.max(.05, tuning.fadeInSeconds));
		this.phase += dt * (.05 + 1.7 * Math.pow(clamp(rhythm, 0, 1), .6));
		this.updateDynamics(Math.max(rhythm, bass), dt);
		this.ringAge += dt;
		const beatBoost = this.beatPending ? .45 : 0;
		this.beatPending = false;
		let gain = clamp(.65 + .55 * this.rhythmEnv + .85 * this.beatEnv + beatBoost, 0, 1.85) * tuning.brightness;
		gain = Math.max(gain, tuning.minBrightness);
		this.meterPeak = Math.max(.05 + .95 * clamp(level, 0, 1), this.meterPeak - dt * .5);
		const white = .22 * this.beatEnv;
		if (this.order.length !== this.index.length) this.order = Array.from({ length: this.index.length }, (_, i) => i).sort((a, b) => this.u[a] - this.u[b]);
		let hueField = null;
		if (chromatic && !solidColor) {
			const scheme = tuning.scheme;
			const baseHue = tuning.hueWheelEasterEgg ? frac(hueOf(color) + scheme.hue0 + tuning.hueRotate) : frac(scheme.hue0);
			let hueBand = clamp(scheme.hue1 - scheme.hue0, .18, 1);
			if (!tuning.smoothColors) hueBand *= clamp(tuning.wirelessHueSpan, .2, 1);
			hueField = new Array(this.index.length);
			if (tuning.smoothColors) for (const k of this.order) {
				const phase = frac(seconds * .12 + this.u[k] * .6);
				hueField[k] = frac(baseHue + hueBand * phase);
			}
			else {
				const steps = colorSteps > 0 ? colorSteps : Math.max(2, tuning.wirelessHueLevels);
				for (const k of this.order) {
					const phase = frac(seconds * .12 + this.u[k] * .6);
					const hue = frac(baseHue + hueBand * phase);
					const step = Math.floor(hue * steps + .5) % steps;
					hueField[k] = step / steps;
				}
			}
		}
		if (visual === "CenterExpand") this.updateExpandWave(level, bass, dt);
		if (visual === "FireField" || visual === "BeatBlocks" || visual === "Scanner" || visual === "BarsCollide") this.updateLowResState(visual, level, bass, treble, dt);
		for (let i = 0; i < this.index.length; i++) {
			let c = this.compute(visual, i, band, level, bass, mid, treble, this.phase, color, chromatic);
			if (c.r + c.g + c.b === 0) continue;
			let cc = scaleRgb(c, gain);
			if (white > .001) cc = mixRgb(cc, WHITE, white * .6);
			if (chromatic) {
				const scheme = tuning.scheme;
				const lum = (cc.r + cc.g + cc.b) / 3;
				const span = Math.max(1, (color.r + color.g + color.b) / 3);
				const hue = hueField !== null ? hueField[i] : tuning.hueWheelEasterEgg ? frac(hueOf(color) + scheme.hue0 + tuning.hueRotate) : frac(scheme.hue0);
				const lumSteps = tuning.smoothColors ? clamp(lum / span, 0, 1) : Math.max(lum > .5 ? .34 : 0, roundEven(clamp(lum / span, 0, 1)));
				cc = scaleRgb(fromHue(hue, scheme.sat, 1), lumSteps);
			}
			frame.set(this.index[i], cc);
		}
		const interpolate = !chromatic || tuning.smoothColors;
		return this.applyFade(interpolate ? this.smoothFrame(frame, dt) : frame);
	}
	compute(visual, i, band, level, bass, mid, treble, seconds, color, chromatic) {
		switch (visual) {
			case "SpectrumBars": return this.spectrumBars(i, band, color, chromatic);
			case "HueWave": return this.freqwave(i, band, seconds, color, chromatic);
			case "Snowfall": return this.snowfall(i, treble, level, seconds, color, chromatic);
			case "Ripple": return this.ripple(i, bass, color, chromatic);
			case "Bloom": return this.bloom(i, band, seconds, color, chromatic);
			case "BouncingDrops": return this.bouncingDrops(i, band, bass, seconds, color, chromatic);
			case "Clouds": return this.clouds(i, mid, seconds, color, chromatic);
			case "Waterfall": return this.waterfall(i, band, seconds, color, chromatic);
			case "Rain": return this.rain(i, treble, mid, seconds, color, chromatic);
			case "Pulse": return this.pulse(i, bass, seconds, color);
			case "MirrorBars": return this.mirrorBars(i, band, color, chromatic);
			case "LevelMeter": return this.levelMeter(i, level, color, chromatic);
			case "PolarBars": return this.polarBars(i, band, color, chromatic);
			case "Waveform": return this.waveform(i, bass, level, seconds, color, chromatic);
			case "RadarSweep": return this.radarSweep(i, band, level, seconds, color, chromatic);
			case "BeatSpark": return this.beatSpark(i, bass, color, chromatic);
			case "Ribbon": return this.ribbon(i, band, level, seconds, color, chromatic);
			case "CenterBurst": return this.centerBurst(i, level, color, chromatic);
			case "CornerBurst": return this.cornerBurst(i, level, color, chromatic);
			case "CenterExpand": return this.centerExpand(i, level, bass, color, chromatic);
			case "Aurora": return this.aurora(i, mid, bass, seconds, color, chromatic);
			case "Fire": return this.fire(i, bass, level, seconds, color, chromatic);
			case "Heartbeat": return this.heartbeat(i, level, color, chromatic);
			case "Impact": return this.impact(i, level, bass, color, chromatic);
			case "Vortex": return this.vortex(i, band, level, seconds, color, chromatic);
			case "PetalRing": return this.petalRing(i, band, seconds, color, chromatic);
			case "Plasma": return this.plasma(i, level, bass, seconds, color, chromatic);
			case "BarsCollide": return this.barsCollide(i, band, level, color, chromatic);
			case "FireField": return this.fireField(i, level, color, chromatic);
			case "BeatBlocks": return this.beatBlocks(i, level, color, chromatic);
			case "Scanner": return this.scanner(i, level, color, chromatic);
			default: return BLACK;
		}
	}
	shade(color, chromatic, t, bright) {
		const hueSteps = 5;
		const tq = chromatic ? roundEven(frac(t) * hueSteps) / hueSteps % 1 : 0;
		return scaleRgb(chromatic ? shiftHue(color, tq) : color, clamp(bright, 0, 1));
	}
	applyFade(frame) {
		if (this.fade >= .999) return frame;
		const out = /* @__PURE__ */ new Map();
		for (const [key, value] of frame) {
			const c = scaleRgb(value, this.fade);
			if (c.r + c.g + c.b > 8) out.set(key, c);
		}
		return out;
	}
	smoothFrame(frame, dt) {
		const tau = this.tuning.effectiveSmoothSeconds;
		if (tau <= .001 || frame.size === 0 && this.smoothMap.size === 0) {
			this.smoothMap.clear();
			for (const [key, value] of frame) this.smoothMap.set(key, value);
			return frame;
		}
		const alpha = 1 - Math.exp(-dt / tau);
		const out = /* @__PURE__ */ new Map();
		for (const [key, value] of frame) {
			const blended = mixRgb(this.smoothMap.get(key) ?? BLACK, value, alpha);
			this.smoothMap.set(key, blended);
			out.set(key, blended);
		}
		for (const key of [...this.smoothMap.keys()]) {
			if (frame.has(key)) continue;
			const faded = scaleRgb(this.smoothMap.get(key), 1 - alpha);
			if (faded.r + faded.g + faded.b < 9) {
				this.smoothMap.delete(key);
				continue;
			}
			this.smoothMap.set(key, faded);
			out.set(key, faded);
		}
		return out;
	}
	spectrumBars(i, levels, color, chromatic) {
		const band = roundEven(this.u[i] * (levels.length - 1));
		const lv = levels[clamp(band, 0, levels.length - 1)] / 100;
		if (lv <= .02) return BLACK;
		if (this.v[i] > lv) return BLACK;
		const t = band / Math.max(1, levels.length - 1);
		const head = this.v[i] > lv - .08;
		return this.shade(color, chromatic, t, head ? 1 : .55);
	}
	freqwave(i, levels, seconds, color, chromatic) {
		const u = this.u[i];
		const band = clamp(roundEven(u * (levels.length - 1)), 0, levels.length - 1);
		const lv = clamp(levels[band] / 100, 0, 1);
		if (lv <= .04) return BLACK;
		const hue = frac(frac(seconds * .05 - u * .22) * .55 + band / levels.length * .3);
		const bright = lv * (.55 + .45 * this.v[i]);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	snowfall(i, treble, level, seconds, color, chromatic) {
		const col = this.u[i] * 20;
		const colIdx = Math.floor(col);
		const fx = col - colIdx;
		const speedBase = .2 + .35 * level;
		let best = 0;
		for (let layer = 0; layer < 3; layer++) {
			const h = hash(colIdx * 7 + layer, 11);
			if (h % 100 / 100 > .25 + .75 * treble) continue;
			const speed = speedBase * (.75 + .9 * (h >>> 8) % 100 / 100);
			const phase = (h >>> 16) % 100 / 100;
			const y = frac(phase - seconds * speed);
			const drift = .1 * Math.sin(seconds * .7 + phase * 6.28);
			const d = Math.abs(this.v[i] - (1 - y)) + Math.abs(fx - .5) * drift;
			const width = .1 + .05 * treble;
			if (d > width) continue;
			const twinkle = .65 + .35 * Math.sin(seconds * (2 + 3 * phase) + phase * 6.28);
			const b = (1 - d / width) * twinkle * (.45 + .55 * treble);
			if (b > best) best = b;
		}
		if (best < .03) return BLACK;
		const hue = frac(colIdx * .13 + .05);
		return this.shade(color, chromatic, hue, clamp(best, 0, 1));
	}
	ripple(i, bass, color, chromatic) {
		if (this.ringAge > 2.4) return BLACK;
		const grow = 1 - Math.exp(-this.ringAge * (1.25 + 1.1 * bass));
		const d = Math.abs(this.dist[i] - grow);
		const width = (.11 + .06 * bass) * this.tuning.rippleWidth;
		if (d > width) return BLACK;
		const fade = Math.exp(-this.ringAge * .45);
		const bright = (1 - d / width) * (.6 + .4 * bass) * fade;
		const t = frac(this.angle[i] / (2 * Math.PI) + .5);
		return scaleRgb(this.shade(color, chromatic, t, 1), bright);
	}
	updateExpandWave(level, bass, dt) {
		const target = .06 + .94 * clamp(level * .8 + bass * .45, 0, 1);
		const k = target > this.expandWave ? .55 : .15;
		const step = clamp(dt / .05, .4, 3);
		this.expandWave += (target - this.expandWave) * clamp(k * step, 0, .95);
		if (this.expandWave < 5e-4) this.expandWave = 0;
		if (this.expandWave > 1.2) this.expandWave = 1.2;
	}
	centerExpand(i, level, bass, color, chromatic) {
		const d = Math.abs(this.v[i] - this.centerV);
		const dNorm = Math.min(1, d / .5);
		let best = 0;
		let bestRing = -1;
		for (let ring = 0; ring < 3; ring++) {
			const w = this.expandWave * (1 - .22 * ring);
			if (w <= .001) continue;
			const sigma = .06 + .03 * ring + .02 * (1 - level);
			const diff = dNorm - w;
			const g = Math.exp(-(diff * diff) / (2 * sigma * sigma)) * (1 - .26 * ring);
			if (g > best) {
				best = g;
				bestRing = ring;
			}
		}
		const fill = dNorm < this.expandWave ? .26 * (.4 + .6 * (this.expandWave - dNorm) / Math.max(.001, this.expandWave)) : 0;
		if (fill > best) {
			best = fill;
			bestRing = 0;
		}
		const core = Math.exp(-(dNorm * dNorm) / (.2 * .1)) * (.3 + .45 * bass);
		if (core > best) {
			best = core;
			bestRing = -1;
		}
		if (best < .03) return BLACK;
		const bright = Math.min(1, best) * (.55 + .45 * level);
		if (bright < .02) return BLACK;
		const hue = bestRing < 0 ? 0 : frac(.08 + .16 * bestRing);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	cornerBurst(i, level, color, chromatic) {
		const du = this.u[i];
		const dv = this.v[i];
		const d = Math.sqrt(du * du + dv * dv) / 1.41421356;
		if (d > 1) return BLACK;
		const reach = .06 + .94 * clamp(level, 0, 1);
		if (d > reach) return BLACK;
		const bright = (1 - .65 * (d / Math.max(.001, reach))) * (.55 + .45 * level);
		if (this.meterPeak > reach && d > reach - .035 && d <= reach) return scaleRgb(WHITE, .9);
		const hue = frac(this.u[i] * .6 + d * .25);
		return scaleRgb(chromatic ? fromHue(frac(hueOf(color) + hue), 1, 1) : color, bright);
	}
	bloom(i, levels, seconds, color, chromatic) {
		const petals = 8;
		const petalPos = frac(this.angle[i] / (2 * Math.PI) + .5 + seconds * .05) * petals;
		const petalIdx = Math.floor(petalPos);
		const within = petalPos - petalIdx;
		const shape = Math.sin(within * Math.PI);
		if (shape < .45) return BLACK;
		const lv = clamp(levels[clamp(roundEven(petalIdx / 7 * (levels.length - 1)), 0, levels.length - 1)] / 100, 0, 1);
		if (lv <= .05) return BLACK;
		const radial = clamp(this.dist[i] / .88, 0, 1);
		const reach = .15 + .85 * lv;
		if (radial > reach) return BLACK;
		const bright = (.45 + .55 * radial / Math.max(.01, reach)) * (.65 * shape + .35) * lv;
		const hue = frac(petalIdx / petals * .5);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	bouncingDrops(i, levels, bass, seconds, color, chromatic) {
		const band = roundEven(this.u[i] * (levels.length - 1));
		const lv = levels[clamp(band, 0, levels.length - 1)] / 100;
		if (lv <= .03) return BLACK;
		const phase = frac(roundEven(this.u[i] * 17) * .41);
		const bounce = Math.abs(Math.sin((seconds * (.9 + .7 * bass) + phase) * Math.PI));
		const target = lv * bounce;
		if (Math.abs(this.v[i] - target) > .07) return BLACK;
		const t = band / Math.max(1, levels.length - 1);
		return scaleRgb(this.shade(color, chromatic, t, 1), .65 + .35 * bounce);
	}
	clouds(i, mid, seconds, color, chromatic) {
		const x1 = this.u[i] * 1.8 - seconds * .1;
		const x2 = this.u[i] * 3.1 + this.v[i] * .5 - seconds * .17;
		const w1 = .5 + .5 * Math.sin(x1 * Math.PI);
		const w2 = .5 + .5 * Math.sin(x2 * Math.PI + 1.1);
		const bright = Math.max(w1, w2 * .8) * (.25 + .75 * mid);
		if (bright < .42) return BLACK;
		const t = frac(this.u[i] * .5 + seconds * .05);
		return scaleRgb(this.shade(color, chromatic, t, 1), clamp(bright, 0, 1));
	}
	waterfall(i, levels, seconds, color, chromatic) {
		const col = roundEven(this.u[i] * 8);
		const phase = frac(col * .23);
		const band = roundEven(col / 8 * (levels.length - 1));
		const lv = levels[clamp(band, 0, levels.length - 1)] / 100;
		const y = frac(seconds * (.3 + .4 * lv) + phase);
		const d = Math.abs(frac(this.v[i] - y + .5) - .5);
		const width = Math.min(.55, (.16 + .1 * lv) * this.tuning.rippleWidth);
		if (d > width) return BLACK;
		const bright = (1 - d / width) * (.62 + .38 * lv);
		const t = band / Math.max(1, levels.length - 1);
		return scaleRgb(this.shade(color, chromatic, t, 1), bright);
	}
	rain(i, treble, mid, seconds, color, chromatic) {
		if (treble < .2) return BLACK;
		const col = roundEven(this.u[i] * 11);
		if (frac(col * .29) > .55) return BLACK;
		const phase = frac(col * .53);
		const y = frac(seconds * (.55 + .45 * frac(col * .17)) + phase);
		const x = frac(this.u[i] + this.v[i] * .25 - seconds * .12 + phase);
		const d = Math.abs(frac(x * 11) - .5);
		if (d > .07) return BLACK;
		if (Math.abs(frac(this.v[i] - y + .5) - .5) > .55) return BLACK;
		const bright = (.25 + .55 * mid + .4 * treble) * (1 - d / .09);
		const t = frac(col * .11);
		return scaleRgb(this.shade(color, chromatic, t, 1), clamp(bright, 0, 1));
	}
	pulse(i, bass, seconds, color) {
		const attack = .5 + .5 * Math.sin(seconds * 6);
		return scaleRgb(color, clamp(.1 + .7 * bass * attack + .25 * bass, 0, 1));
	}
	mirrorBars(i, levels, color, chromatic) {
		const band = roundEven(Math.abs(this.u[i] - .5) * 2 * (levels.length - 1));
		const lv = levels[clamp(band, 0, levels.length - 1)] / 100;
		if (lv <= .02 || this.v[i] > lv) return BLACK;
		const t = band / Math.max(1, levels.length - 1);
		const head = this.v[i] > lv - .1;
		return this.shade(color, chromatic, t, head ? 1 : .5);
	}
	levelMeter(i, level, color, chromatic) {
		const len = .05 + .95 * clamp(level, 0, 1);
		const u = this.u[i];
		if (u <= len) return this.shade(color, chromatic, u, .55 + .45 * len);
		if (Math.abs(u - this.meterPeak) < .035) return WHITE;
		return BLACK;
	}
	polarBars(i, levels, color, chromatic) {
		const rings = 4;
		const radialPos = clamp(this.dist[i] / .92, 0, 1) * rings;
		const ringIdx = Math.floor(radialPos);
		const within = radialPos - ringIdx;
		const ringWidth = .34;
		if (within >= ringWidth) return BLACK;
		const shaped = Math.sin(within / ringWidth * Math.PI);
		const lv = clamp(levels[clamp(roundEven(Math.min(ringIdx, 3) / 3 * (levels.length - 1)), 0, levels.length - 1)] / 100, 0, 1);
		if (lv <= .05) return BLACK;
		const bright = shaped * (.35 + .65 * lv);
		if (bright < .03) return BLACK;
		const hue = frac(ringIdx / rings * .6);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	waveform(i, bass, level, seconds, color, chromatic) {
		const u = this.u[i];
		const amp = .16 + .24 * bass;
		const phase = seconds * 1.9;
		const y = .5 + (amp * Math.sin(u * Math.PI * 2 + phase) + amp * .35 * Math.sin(u * Math.PI * 5 - phase * 1.7));
		const d = Math.min(Math.abs(this.v[i] - y), Math.abs(this.v[i] - (1 - y)));
		const core = .045 + .045 * level;
		if (d > .22 + core) return BLACK;
		const bright = d <= core ? .75 + .25 * level : Math.exp(-(d - core) * 9) * .45;
		if (bright < .03) return BLACK;
		const hue = frac(u * .85);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	radarSweep(i, levels, level, seconds, color, chromatic) {
		const a = frac(this.angle[i] / (2 * Math.PI) + .5);
		const behind = frac(frac(seconds * (.22 + .3 * level)) - a + 1);
		const trail = Math.exp(-behind * (5 + 6 * level));
		if (trail < .08) return BLACK;
		const bright = trail * (.35 + .65 * (levels[clamp(Math.trunc(a * (levels.length - 1)), 0, levels.length - 1)] / 100));
		return this.shade(color, chromatic, a, bright);
	}
	beatSpark(i, bass, color, chromatic) {
		if (this.beatEnv < .05) return BLACK;
		const n = clamp(roundEven((10 + 55 * bass) * this.beatEnv), 1, 100);
		const h = hash(this.index[i], this.beatCount);
		if (h % 100 >= n) return BLACK;
		const bright = this.beatEnv * (.55 + .45 * ((h >>> 8) % 100) / 100);
		return this.shade(color, chromatic, h % 360 / 360, bright);
	}
	ribbon(i, levels, level, seconds, color, chromatic) {
		const u = this.u[i];
		const lv = clamp(levels[clamp(Math.trunc(u * (levels.length - 1)), 0, levels.length - 1)] / 100, 0, 1);
		const speed = .22 + .35 * level;
		const p1 = frac(this.v[i] + seconds * speed + u * .55);
		const p2 = frac(this.v[i] - seconds * speed * .82 + .5 - u * .35);
		const d1 = Math.min(p1, 1 - p1);
		const d2 = Math.min(p2, 1 - p2);
		const w = .055 + .045 * level;
		const in1 = d1 <= w;
		const in2 = d2 <= w;
		if (!in1 && !in2) return BLACK;
		const b1 = in1 ? 1 - d1 / w : 0;
		const b2 = in2 ? 1 - d2 / w : 0;
		let bright = Math.max(b1, b2) * (.4 + .6 * lv);
		if (in1 && in2) bright = Math.min(1, bright * 1.5 + .2);
		const hue = in1 && in2 ? 0 : in1 ? .12 : .62;
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	centerBurst(i, level, color, chromatic) {
		const reach = .22 + .78 * Math.pow(level, .6);
		if (this.dist[i] > reach) return BLACK;
		const bright = (1 - this.dist[i] / reach) * (.4 + .6 * level) + .3 * this.beatEnv;
		return this.shade(color, chromatic, 1 - this.dist[i], Math.min(1, bright));
	}
	aurora(i, mid, bass, seconds, color, chromatic) {
		const u = this.u[i];
		const v = this.v[i];
		const w1 = .5 + .5 * Math.sin((u * 2.2 - seconds * .3 + v * .55) * Math.PI);
		const w2 = .5 + .5 * Math.sin((u * 3.7 + seconds * .17 - v * .8) * Math.PI);
		const bright = Math.pow(w1 * .65 + w2 * .35, 1.6) * (.3 + .7 * Math.max(mid, bass * .8));
		if (bright < .03) return BLACK;
		const hue = frac(u * .45 + seconds * .03);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	fire(i, bass, level, seconds, color, chromatic) {
		const v = this.v[i];
		const u = this.u[i];
		const height = .28 + .62 * clamp(level * .7 + bass * .5, 0, 1);
		if (v > height) return BLACK;
		const flick = .72 + .28 * Math.sin(seconds * (5 + 4 * frac(u * 7)) + u * 9);
		const heat = (1 - v / Math.max(.01, height)) * flick;
		if (heat < .05) return BLACK;
		const hue = .02 + .1 * (1 - heat);
		return this.shade(color, chromatic, hue, clamp(heat * 1.05, 0, 1));
	}
	heartbeat(i, level, color, chromatic) {
		const pulse = .55 * this.beatEnv + .45 * level;
		if (pulse < .05) return BLACK;
		const radial = clamp(this.dist[i] / .95, 0, 1);
		const bright = pulse * (.45 + .55 * Math.exp(-radial * radial * 2.2));
		if (bright < .03) return BLACK;
		const hue = frac(radial * .2);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	impact(i, level, bass, color, chromatic) {
		if (this.ringAge > 1.2) return BLACK;
		const speed = 1.8 + 1.4 * bass;
		const radius = 1 - Math.exp(-this.ringAge * speed);
		const d = Math.abs(this.dist[i] - radius);
		const sigma = .03;
		if (d > sigma * 3) return BLACK;
		const fade = Math.exp(-this.ringAge * 2.6);
		const bright = Math.exp(-(d * d) / (2 * sigma * sigma)) * fade * (.55 + .45 * level);
		if (bright < .04) return BLACK;
		return this.shade(color, chromatic, 0, clamp(bright, 0, 1));
	}
	vortex(i, levels, level, seconds, color, chromatic) {
		const angle = this.angle[i] / (2 * Math.PI) + .5;
		const radial = clamp(this.dist[i] / .95, 0, 1);
		if (radial > .15 + .85 * level) return BLACK;
		const phase = angle * 3 - radial * 3.2 - seconds * .55;
		const arm = .5 + .5 * Math.sin(phase * 2 * Math.PI);
		const bright = Math.pow(arm, 2.4) * (.35 + .65 * level);
		if (bright < .03) return BLACK;
		const lv = clamp(levels[clamp(Math.trunc(radial * (levels.length - 1)), 0, levels.length - 1)] / 100, 0, 1);
		const hue = frac(radial * .5 + .1);
		return this.shade(color, chromatic, hue, clamp(bright * (.55 + .45 * lv), 0, 1));
	}
	petalRing(i, levels, seconds, color, chromatic) {
		const petals = 8;
		const petalPos = frac(this.angle[i] / (2 * Math.PI) + .5 + seconds * .05) * petals;
		const petalIdx = Math.floor(petalPos);
		const within = petalPos - petalIdx;
		const shape = Math.sin(within * Math.PI);
		const radial = clamp(this.dist[i] / .92, 0, 1);
		const lv = clamp(levels[clamp(roundEven(petalIdx / 7 * (levels.length - 1)), 0, levels.length - 1)] / 100, 0, 1);
		const petalBright = shape >= .45 && radial <= .18 + .82 * lv ? (.45 + .55 * radial / Math.max(.01, .18 + .82 * lv)) * (.65 * shape + .35) * lv : 0;
		let ringBright = 0;
		for (const rr of [.18, .34]) {
			const d = Math.abs(radial - rr);
			if (d > .055) continue;
			const g = 1 - d / .055;
			const bl = clamp(levels[6] / 100, 0, 1);
			ringBright = Math.max(ringBright, g * (.3 + .7 * bl));
		}
		const bright = Math.max(petalBright, ringBright);
		if (bright < .03) return BLACK;
		const hue = petalBright >= ringBright ? frac(petalIdx / petals * .5) : .55;
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	plasma(i, level, bass, seconds, color, chromatic) {
		const u = this.u[i];
		const v = this.v[i];
		const t = seconds * (.55 + .85 * bass);
		const n = frac((Math.sin(u * 5.5 + t) + Math.sin(v * 7 + t * 1.31) + Math.sin((u + v) * 4.2 - t * .77)) / 6 + .5);
		const contrast = 1 - .55 * clamp(level, 0, 1);
		const bright = Math.pow(n, 1 + contrast * 2) * (.45 + .55 * level);
		if (bright < .035) return BLACK;
		return this.shade(color, chromatic, n, clamp(bright * 1.15, 0, 1));
	}
	barsCollide(i, levels, level, color, chromatic) {
		const edge = Math.min(this.u[i], 1 - this.u[i]) * 2;
		const bars = 8;
		const bar = Math.min(7, Math.trunc(edge * bars));
		const barEdge = (bar + .5) / bars;
		const lv = clamp(levels[clamp(roundEven(barEdge * (levels.length - 1)), 0, levels.length - 1)] / 100, 0, 1);
		if (lv <= .04) return BLACK;
		const reach = Math.min(this.collidePos, .1 + .9 * lv);
		if (barEdge > reach) return BLACK;
		let bright = (.35 + .65 * clamp(1 - (reach - barEdge) / .22, 0, 1)) * (.55 + .45 * level);
		const seam = clamp((edge - .93) / .07, 0, 1);
		if (this.collidePos > .9 && seam > 0) bright = Math.max(bright, seam * (.85 + .45 * this.beatEnv));
		if (bright < .03) return BLACK;
		const hue = frac(bar / bars * .5);
		return this.shade(color, chromatic, hue, clamp(bright, 0, 1));
	}
	fireField(i, level, color, chromatic) {
		if (this.heat === null) return BLACK;
		const c = clamp(Math.trunc(this.u[i] * 17 + .5), 0, 17);
		const r = clamp(Math.trunc(this.v[i] * 6 + .5), 0, 6);
		const heat = this.heat[r * GRID_COLS + c];
		if (heat < .03) return BLACK;
		const hue = .02 + .09 * (1 - Math.min(1, heat));
		const bright = clamp(heat * (1.05 + .35 * level), 0, 1);
		return this.shade(color, chromatic, hue, bright);
	}
	beatBlocks(i, level, color, chromatic) {
		if (this.pongTrail === null) return BLACK;
		const c = clamp(Math.trunc(this.u[i] * 17 + .5), 0, 17);
		const r = clamp(Math.trunc(this.v[i] * 6 + .5), 0, 6);
		const trail = this.pongTrail[r * GRID_COLS + c];
		if (trail < .06) return BLACK;
		const bright = Math.min(1, trail) * (.6 + .4 * level);
		if (bright < .04) return BLACK;
		return this.shade(color, chromatic, trail > .85 ? 0 : .5, clamp(bright, 0, 1));
	}
	scanner(i, level, color, chromatic) {
		if (this.scannerTrail === null) return BLACK;
		const c = clamp(Math.trunc(this.u[i] * 17 + .5), 0, 17);
		const trail = this.scannerTrail[c];
		if (trail < .05) return BLACK;
		const bright = Math.min(1, trail) * (.6 + .4 * this.v[i]) * (.55 + .45 * level);
		if (bright < .035) return BLACK;
		return this.shade(color, chromatic, frac(c * .07), clamp(bright, 0, 1));
	}
	updateLowResState(visual, level, bass, treble, dt) {
		const step = clamp(dt / .05, .3, 3);
		this.stateClock += dt;
		if (visual === "FireField") {
			if (this.heat === null) this.heat = /* @__PURE__ */ new Float64Array(126);
			const reach = clamp(.18 + .42 * (level * .6 + bass * .55), .18, .58);
			const tick = Math.trunc(this.stateClock / .12);
			for (let c = 0; c < GRID_COLS; c++) {
				const n = hash(c, tick) % 100 / 100;
				const n2 = hash(c * 7 + 3, Math.trunc(tick / 2)) % 100 / 100;
				const fuel = clamp(level * .55 + bass * .65, 0, 1);
				let strength = .35 + .95 * n;
				if (n2 < .18) strength *= .15;
				const flick = .85 + .3 * Math.sin(this.phase * (5 + 6 * n) + c * 2.3);
				this.heat[c] = Math.max(this.heat[c] * .82, fuel * flick * strength);
			}
			for (let r = 1; r < GRID_ROWS; r++) {
				const rowRatio = r / 6;
				for (let c = 0; c < GRID_COLS; c++) {
					const colTop = .7 + .55 * (hash(c * 13 + 5, 9) % 100) / 100;
					let heightFade = 1 - .72 * rowRatio;
					if (rowRatio > reach * colTop) heightFade *= .3;
					const me = r * GRID_COLS + c;
					const below = (r - 1) * GRID_COLS + c;
					let spread = this.heat[below];
					if (c > 0) spread = Math.max(spread, this.heat[below - 1] * .92);
					if (c < 17) spread = Math.max(spread, this.heat[below + 1] * .92);
					const turbulence = .9 + .2 * (hash(c * 5 + r, Math.trunc(this.stateClock / .09)) % 100 / 100);
					this.heat[me] = clamp(spread * heightFade * turbulence * (.86 + .08 * step), 0, 1);
				}
			}
		} else if (visual === "BeatBlocks") {
			if (this.pongTrail === null) this.pongTrail = /* @__PURE__ */ new Float64Array(126);
			for (let p = 0; p < this.pongTrail.length; p++) this.pongTrail[p] = Math.max(0, this.pongTrail[p] - 4.5 * step * .1);
			const beatNow = this.beatCount;
			if (beatNow !== this.lastBeatSeen) {
				this.lastBeatSeen = beatNow;
				for (let n = 0; n < 3; n++) {
					const h = hash(beatNow * 31 + n, 17);
					const col = Math.trunc(h % 15);
					const row = Math.trunc((h >>> 8) % 5 >>> 0);
					for (let dr = 0; dr < 2; dr++) for (let dc = 0; dc < 3; dc++) {
						const p2 = (row + dr) * GRID_COLS + (col + dc);
						if (p2 >= 0 && p2 < this.pongTrail.length) this.pongTrail[p2] = Math.min(1.3, this.pongTrail[p2] + 1.2);
					}
				}
			}
		} else if (visual === "BarsCollide") {
			const target = clamp(.16 + .95 * level + .45 * this.beatEnv, 0, 1.08);
			const k = target > this.collidePos ? .65 : .12;
			this.collidePos += (target - this.collidePos) * clamp(k * step, 0, .95);
			if (this.collidePos < .001) this.collidePos = 0;
		} else if (visual === "Scanner") {
			if (this.scannerTrail === null) this.scannerTrail = new Float64Array(GRID_COLS);
			for (let c = 0; c < GRID_COLS; c++) this.scannerTrail[c] = Math.max(0, this.scannerTrail[c] - 1.15 * step * .1);
			const beatNow = this.beatCount;
			if (beatNow !== this.lastBeatSeen) {
				this.lastBeatSeen = beatNow;
				this.scannerPos += this.scannerDir;
				if (this.scannerPos >= 17) {
					this.scannerPos = 17;
					this.scannerDir = -1;
				} else if (this.scannerPos <= 0) {
					this.scannerPos = 0;
					this.scannerDir = 1;
				}
			}
			const head = clamp(roundEven(this.scannerPos), 0, 17);
			this.scannerTrail[head] = Math.min(1.4, this.scannerTrail[head] + 1.3);
			const near = head + Math.trunc(this.scannerDir);
			if (near >= 0 && near < GRID_COLS) this.scannerTrail[near] = Math.min(1.4, this.scannerTrail[near] + .85);
		}
	}
};
var sleep$2 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** model `keys[]` -> MusicVisualRenderer LedKey list (center coordinates). */
function buildMusicKeys(keys) {
	const result = [];
	for (const k of keys) {
		if (typeof k.ledIndex !== "number") continue;
		result.push({
			index: k.ledIndex,
			label: k.label,
			x: k.x + k.w / 2,
			y: k.y + k.h / 2
		});
	}
	return result;
}
var MusicEngine = class {
	publish;
	isWired;
	id = "music";
	runningFlag = false;
	deviceId = "";
	config = {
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
		color: "#E5E5E5"
	};
	pattern = null;
	patternId = "m01";
	tuning = new MusicTuningState();
	renderer = null;
	renderedPatternId = "";
	frame = /* @__PURE__ */ new Map();
	frameVersion = 0;
	framesRendered = 0;
	silent = false;
	lastError = null;
	lastRenderMs = 0;
	lastTickMs = 0;
	startedAt = 0;
	loopPromise = null;
	wake = null;
	audio = new AudioCapture();
	keys;
	pageCost;
	log;
	renderedKeysDeviceId = "";
	constructor(keys, publish, isWired, pageCost, log) {
		this.publish = publish;
		this.isWired = isWired;
		this.keys = keys;
		this.pageCost = pageCost ?? (() => 1);
		this.log = log ?? (() => {});
	}
	keysFor(deviceId) {
		return typeof this.keys === "function" ? this.keys(deviceId) : this.keys;
	}
	get running() {
		return this.runningFlag;
	}
	wakeLoop() {
		const wake = this.wake;
		this.wake = null;
		wake?.();
	}
	startOrUpdate(deviceId, config) {
		const pattern = findMusicPattern(config.patternId);
		if (!pattern) return {
			ok: false,
			message: `不支持的音乐律动模式：${config.patternId}`
		};
		if (this.keysFor(deviceId).length === 0) return {
			ok: false,
			message: "未找到键盘灯位布局，无法渲染音乐律动"
		};
		let started = false;
		if (!this.runningFlag) {
			this.deviceId = deviceId;
			this.config = { ...config };
			this.pattern = pattern;
			this.patternId = pattern.id;
			this.frame = /* @__PURE__ */ new Map();
			this.frameVersion = 0;
			this.framesRendered = 0;
			this.silent = false;
			this.lastError = null;
			this.lastRenderMs = 0;
			this.lastTickMs = 0;
			this.startedAt = Date.now();
			this.renderer = null;
			this.renderedPatternId = "";
			this.renderedKeysDeviceId = "";
			this.runningFlag = true;
			this.loopPromise = this.loop();
			started = true;
			try {
				this.audio.start();
			} catch (error) {
				this.lastError = error instanceof Error ? error.message : String(error);
				this.log(`music audio start: ${this.lastError}`);
			}
		} else {
			this.deviceId = deviceId;
			this.config = { ...config };
			this.pattern = pattern;
			this.patternId = pattern.id;
		}
		return {
			ok: true,
			message: started ? "音乐律动已开始" : "已更新音乐律动参数"
		};
	}
	async stop() {
		if (!this.runningFlag && this.loopPromise === null) return;
		this.runningFlag = false;
		this.wakeLoop();
		try {
			this.audio.stop();
		} catch (error) {
			this.log(`music audio stop: ${error instanceof Error ? error.message : String(error)}`);
		}
		const promise = this.loopPromise;
		this.loopPromise = null;
		if (promise) await Promise.race([promise, sleep$2(800)]);
		this.frame = /* @__PURE__ */ new Map();
		this.frameVersion++;
		this.silent = false;
		this.renderer = null;
		this.renderedPatternId = "";
		this.renderedKeysDeviceId = "";
	}
	wiredPeriodMs(deviceId) {
		if (!this.isWired(deviceId) || !this.pattern) return null;
		applyMusicTuning(this.tuning, this.config, true);
		return this.nextPeriodMs(this.pattern, this.config, true, deviceId);
	}
	/** Matches legacy MusicEngine.BuildLevels: clamp(round(raw * gain), 0, 100). */
	buildLevels(gain) {
		const raw = this.audio.levels;
		const levels = new Array(raw.length);
		const g = Math.max(.2, Math.min(2.5, gain));
		for (let i = 0; i < raw.length; i++) levels[i] = Math.max(0, Math.min(100, roundEven(raw[i] * g)));
		return levels;
	}
	async loop() {
		while (true) {
			if (!this.runningFlag) break;
			const cfg = this.config;
			const pattern = this.pattern;
			const deviceId = this.deviceId;
			if (!pattern) break;
			const tickStart = Date.now();
			const wired = this.isWired(deviceId);
			try {
				if (this.renderer === null || this.renderedPatternId !== pattern.id || this.renderedKeysDeviceId !== deviceId) {
					this.renderer = new MusicVisualRenderer(this.keysFor(deviceId), this.tuning);
					this.renderedPatternId = pattern.id;
					this.renderedKeysDeviceId = deviceId;
					this.startedAt = tickStart;
				}
				applyMusicTuning(this.tuning, cfg, wired);
				this.audio.tick();
				const levels = this.buildLevels(cfg.gain);
				const color = parseRgb(cfg.color, {
					r: 229,
					g: 229,
					b: 229
				}) ?? {
					r: 229,
					g: 229,
					b: 229
				};
				const seconds = (tickStart - this.startedAt) / 1e3;
				const frame = this.renderer.render(pattern.visual, levels, seconds, color, cfg.chromatic, pattern.solidColors, pattern.colorSteps);
				const silent = this.renderer.silent || frame.size === 0;
				this.frame = frame;
				this.frameVersion++;
				this.framesRendered++;
				this.silent = silent;
				this.lastRenderMs = Date.now() - tickStart;
				this.lastError = null;
				this.publish(deviceId, new Map(frame));
			} catch (error) {
				this.lastError = error instanceof Error ? error.message : String(error);
				this.log(`music loop: ${this.lastError}`);
			}
			const period = this.nextPeriodMs(pattern, cfg, wired, deviceId);
			this.lastTickMs = period;
			if (!this.runningFlag) break;
			const remaining = period - (Date.now() - tickStart);
			await new Promise((resolve) => {
				let done = false;
				const finish = () => {
					if (done) return;
					done = true;
					clearTimeout(timer);
					this.wake = null;
					resolve();
				};
				const timer = setTimeout(finish, Math.max(0, remaining));
				this.wake = finish;
			});
		}
	}
	nextPeriodMs(pattern, cfg, wired, deviceId) {
		if (wired) {
			if (this.tuning.ocMode && this.tuning.useWiredPacing) return 50;
			const baseMs = pattern.frameIntervalMs > 0 ? pattern.frameIntervalMs : Math.max(this.tuning.frameMsForPageCost(Math.max(1, this.pageCost(deviceId))), this.tuning.frameMsFor(this.litCount()));
			const speed = Math.max(.25, this.tuning.speed);
			return Math.trunc(Math.max(44, Math.min(200, baseMs / speed)));
		}
		const baseMs = pattern.frameIntervalMs > 0 ? pattern.frameIntervalMs : pattern.motion.frameMs > 0 ? pattern.motion.frameMs : this.tuning.defaultFrameMs;
		const speed = Math.max(.25, cfg.speed);
		return Math.max(33, Math.min(250, roundEven(baseMs / speed)));
	}
	litCount() {
		let lit = 0;
		for (const color of this.frame.values()) if (color.r + color.g + color.b > 0) lit++;
		return lit;
	}
	buildStatus() {
		const frame = {};
		for (const [led, color] of this.frame) frame[led] = rgbToHex(color);
		let maxLevel = 0;
		for (let i = 0; i < 23; i++) if (this.audio.levels[i] > maxLevel) maxLevel = this.audio.levels[i];
		return {
			engine: "backend",
			running: this.runningFlag,
			deviceId: this.deviceId,
			patternId: this.patternId,
			framesRendered: this.framesRendered,
			frameVersion: this.frameVersion,
			frame,
			silent: this.silent,
			audioActive: this.runningFlag && this.audio.isRunning,
			audioLevel: maxLevel,
			audioPeak: Math.round(this.audio.lastPeak * 1e4) / 1e4,
			audioBass: Math.round(this.audio.bass * 100),
			audioMid: Math.round(this.audio.mid * 100),
			audioError: this.runningFlag ? this.audio.lastError : null,
			lastError: this.lastError,
			renderMs: this.lastRenderMs,
			tickMs: this.lastTickMs
		};
	}
};
// module-src/kit/shared/device-identity.ts
/**
* Device-kind-neutral identification contract shared by the driver shell and
* every module runtime. Nothing in this file knows a protocol, a VID:PID, PSD,
* a keyboard or a mouse. A scheme is an opaque namespaced vocabulary; tokens
* are opaque canonical ASCII strings meaningful only inside that scheme.
*/
var IDENTITY_SCHEME_PATTERN = /^[a-z][a-z0-9.-]{0,63}$/;
var IDENTITY_TOKEN_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/;
var COORDINATION_POLICY_FILE = "policy.json";
var COORDINATION_LEASES_DIR = "leases";
var COORDINATION_ENV_DIR = "TWOINHUB_DEVICE_COORDINATION_DIR";
var COORDINATION_ENV_MODULE = "TWOINHUB_MODULE_ID";
function hex4(value) {
	if (typeof value === "number") {
		if (!Number.isInteger(value) || value < 0 || value > 65535) return null;
		return value.toString(16).toUpperCase().padStart(4, "0");
	}
	if (typeof value !== "string") return null;
	const match = /^0x([0-9a-fA-F]{1,4})$/.exec(value.trim()) ?? /^([0-9a-fA-F]{1,4})$/.exec(value.trim());
	return match ? match[1].toUpperCase().padStart(4, "0") : null;
}
/** Canonical HID product key: four uppercase hex digits each, e.g. 258A:010C. */
function normalizeHidKey(vendorId, productId) {
	const vendor = hex4(vendorId);
	const product = hex4(productId);
	return vendor && product ? `${vendor}:${product}` : null;
}
/** Canonicalize a textual VID:PID pair already joined by a colon. */
function normalizeHidKeyText(value) {
	if (typeof value !== "string") return null;
	const parts = value.trim().split(":");
	if (parts.length !== 2) return null;
	return normalizeHidKey(parts[0], parts[1]);
}
/**
* Validate a module's optional identification declaration. Invalid fields or
* tokens, or claims for HID keys the module itself did not declare, make the
* whole declaration unusable (never a claim, never a fallback qualification).
*/
function parseDeviceIdentification(raw, ownHidKeys) {
	if (raw === void 0 || raw === null) return {
		declared: false,
		valid: false,
		scheme: null,
		claims: {},
		errors: []
	};
	const errors = [];
	const fail = () => ({
		declared: true,
		valid: false,
		scheme: null,
		claims: {},
		errors
	});
	if (typeof raw !== "object" || Array.isArray(raw)) {
		errors.push("identification 必须是对象");
		return fail();
	}
	const input = raw;
	let scheme = null;
	if (typeof input.scheme !== "string" || !IDENTITY_SCHEME_PATTERN.test(input.scheme)) errors.push("identification.scheme 不是合法的小写命名空间");
	else scheme = input.scheme;
	if (typeof input.claims !== "object" || input.claims === null || Array.isArray(input.claims)) {
		errors.push("identification.claims 必须是对象");
		return fail();
	}
	const own = /* @__PURE__ */ new Set();
	for (const key of ownHidKeys) {
		const canonical = normalizeHidKeyText(key);
		if (canonical) own.add(canonical);
	}
	const claims = {};
	const rawClaims = input.claims;
	const entries = Object.entries(rawClaims);
	if (entries.length === 0) errors.push("identification.claims 不能为空");
	for (const [rawKey, rawToken] of entries) {
		const key = normalizeHidKeyText(rawKey);
		if (!key) {
			errors.push(`claims 的键无效：${rawKey}`);
			continue;
		}
		if (!own.has(key)) {
			errors.push(`claims 键不在本模块 hidFilters 中：${key}`);
			continue;
		}
		const rawList = Array.isArray(rawToken) ? rawToken : [rawToken];
		if (rawList.length === 0) {
			errors.push(`claims ${key} 的 token 列表不能为空`);
			continue;
		}
		const tokens = [];
		let bad = false;
		for (const item of rawList) {
			if (typeof item !== "string" || !IDENTITY_TOKEN_PATTERN.test(item)) {
				errors.push(`claims ${key} 的 token 不是规范小写字符串`);
				bad = true;
				break;
			}
			if (tokens.includes(item)) {
				errors.push(`claims ${key} 存在重复 token：${item}`);
				bad = true;
				break;
			}
			tokens.push(item);
		}
		if (bad) continue;
		if (claims[key] !== void 0) {
			errors.push(`claims 重复声明键：${key}`);
			continue;
		}
		claims[key] = tokens;
	}
	if (errors.length > 0 || scheme === null) return fail();
	return {
		declared: true,
		valid: true,
		scheme,
		claims,
		errors: []
	};
}
/**
* Strictly parse a policy document. Unknown versions, malformed keys or
* incomplete entries invalidate the whole document (callers then assume competition).
*/
function parseCoordinationPolicy(raw) {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
	const input = raw;
	if (input.version !== 1) return null;
	if (typeof input.generation !== "number" || !Number.isSafeInteger(input.generation) || input.generation < 0) return null;
	if (!Array.isArray(input.modules)) return null;
	const modules = [];
	const ids = /* @__PURE__ */ new Set();
	for (const item of input.modules) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
		const entry = item;
		if (typeof entry.id !== "string" || !entry.id.trim() || ids.has(entry.id)) return null;
		if (!Array.isArray(entry.hidKeys)) return null;
		const hidKeys = [];
		for (const key of entry.hidKeys) {
			const canonical = normalizeHidKeyText(key);
			if (canonical === null || canonical !== key || hidKeys.includes(key)) return null;
			hidKeys.push(key);
		}
		const module = {
			id: entry.id,
			hidKeys
		};
		if (entry.identification !== void 0) module.identification = entry.identification;
		modules.push(module);
		ids.add(entry.id);
	}
	return {
		version: 1,
		generation: input.generation,
		modules
	};
}
/** True only when the enabled set contains this module and no other module shares the HID key. */
function isSoleEnabledModuleForHidKey(policy, moduleId, hidKey) {
	const sharing = policy.modules.filter((module) => module.hidKeys.includes(hidKey));
	return sharing.length === 1 && sharing[0].id === moduleId;
}
/** True if the policy's snapshot of this module matches the manifest it is running with. */
function policyMatchesManifestModule(policy, manifest) {
	const entry = policy.modules.find((module) => module.id === manifest.id);
	if (!entry) return false;
	if (entry.hidKeys.length !== manifest.hidKeys.length || entry.hidKeys.some((key, index) => key !== manifest.hidKeys[index])) return false;
	return canonicalIdentity(entry.identification ?? null) === canonicalIdentity(manifest.identification ?? null);
}
/** Stable structural encoding for policy snapshots (object keys sorted at every depth). */
function canonicalIdentity(value) {
	if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
	if (Array.isArray(value)) return "[" + value.map(canonicalIdentity).join(",") + "]";
	const object = value;
	return "{" + Object.keys(object).sort().map((key) => JSON.stringify(key) + ":" + canonicalIdentity(object[key])).join(",") + "}";
}
var ZONE_FIELD_NAMES = [
	"mode",
	"color",
	"brightness",
	"speed"
];
function validatePowerOptions(input) {
	if (!input) return null;
	const zones = input.lightZones ?? [];
	const usedNames = /* @__PURE__ */ new Set();
	const usedAddresses = /* @__PURE__ */ new Set();
	const cleanZones = [];
	const evidenceValues = [
		"upstream",
		"reference",
		"inferred",
		"reference_wired"
	];
	if (input.evidence !== void 0 && !evidenceValues.includes(input.evidence)) throw new Error("无效的 G5 电量/灯区依据标记。");
	if (input.protection !== void 0 && input.protection !== "counter-check" && input.protection !== "nonzero-check") throw new Error("无效的 G5 配置防护模式。");
	for (const zone of zones) {
		if (!zone || typeof zone.id !== "string" || !/^[a-z][a-z0-9_]*$/.test(zone.id) || usedNames.has(zone.id)) throw new Error("无效的 G5 灯区 ID。");
		if (zone.evidence !== void 0 && !evidenceValues.includes(zone.evidence)) throw new Error(`无效的 G5 灯区依据标记：${zone.id}`);
		usedNames.add(zone.id);
		const fields = {};
		for (const name of ZONE_FIELD_NAMES) {
			const spec = zone.fields?.[name];
			if (!spec) continue;
			if (!Number.isInteger(spec.at) || spec.at < 0 || spec.at > 125 || !Number.isInteger(spec.min) || !Number.isInteger(spec.max) || spec.min < 0 || spec.max > 255 || spec.min > spec.max || usedAddresses.has(spec.at)) throw new Error(`无效的 G5 灯区字段描述：${zone.id}.${name}`);
			usedAddresses.add(spec.at);
			fields[name] = {
				at: spec.at,
				min: spec.min,
				max: spec.max
			};
		}
		cleanZones.push({
			id: zone.id,
			...typeof zone.label === "string" ? { label: zone.label.slice(0, 60) } : {},
			...zone.evidence ? { evidence: zone.evidence } : {},
			fields
		});
	}
	return {
		batteryPolling: input.batteryPolling === true,
		protection: input.protection,
		evidence: input.evidence,
		lightZones: cleanZones,
		zonesWiredOnly: input.zonesWiredOnly === true
	};
}
function decodeG5LightZones(specs, cfg) {
	const values = {};
	for (const zone of specs) {
		const fields = {};
		for (const name of ZONE_FIELD_NAMES) {
			const spec = zone.fields[name];
			if (spec) fields[name] = cfg[spec.at];
		}
		values[zone.id] = fields;
	}
	return values;
}
/** Validate a complete zone patch before any read/write. Unknown zones/fields and bad ranges fail. */
function validateG5LightZonePatch(specs, patch) {
	if (typeof patch !== "object" || patch === null || Array.isArray(patch)) throw new TypeError("灯区参数必须是对象。");
	const raw = patch;
	const clean = {};
	for (const key of Object.keys(raw)) {
		const value = raw[key];
		if (value === void 0) continue;
		const zone = specs.find((item) => item.id === key);
		if (!zone) throw new RangeError(`该机型没有可写的灯区：${key}`);
		if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError(`灯区 ${key} 的参数必须是对象。`);
		const fields = value;
		const cleanFields = {};
		for (const field of Object.keys(fields)) {
			const rawValue = fields[field];
			if (rawValue === void 0) continue;
			if (!ZONE_FIELD_NAMES.includes(field)) throw new RangeError(`灯区 ${key} 不支持字段：${field}`);
			const spec = zone.fields[field];
			if (!spec) throw new RangeError(`灯区 ${key} 未开放字段：${field}`);
			if (typeof rawValue !== "number" || !Number.isInteger(rawValue) || rawValue < spec.min || rawValue > spec.max) throw new RangeError(`灯区 ${key}.${field} 必须为 ${spec.min}..${spec.max} 的整数。`);
			cleanFields[field] = rawValue;
		}
		if (Object.keys(cleanFields).length > 0) clean[key] = cleanFields;
	}
	return clean;
}
var DEFAULT_STRIP_SETTINGS = {
	mode: 0,
	color: 0,
	brightness: 4,
	speed: 4
};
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
var sleep$1 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
/**
* Serialize a 6-byte Psd model identity. Accepts [3,0,0,0,2,12], "3,0,0,0,2,12"
* or a 12-hex string. Returns null when absent/unparseable (caller skips check).
*/
function parsePsd(value) {
	if (Array.isArray(value) && value.length === 6) {
		const bytes = value.map((v) => Number(v));
		if (bytes.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return bytes;
		return null;
	}
	if (typeof value === "string") {
		const text = value.trim();
		if (!text) return null;
		if (text.includes(",")) {
			const parts = text.split(",").map((p) => Number(p.trim()));
			if (parts.length === 6 && parts.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return parts;
			return null;
		}
		const hex = text.replace(/^0x/i, "").replace(/[\s_]/g, "");
		if (/^[0-9a-fA-F]{12}$/.test(hex)) {
			const bytes = [];
			for (let i = 0; i < 6; i++) bytes.push(Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16));
			return bytes;
		}
	}
	return null;
}
/**
* Wireless direct-frame palette payload (port of SinoWealthProtocol
* SendWirelessDirectAsync). Groups lit LEDs by bit-depth-quantized color
* (8/5/4/3/2/1 bits per channel): first depth that fits <=64 groups and <=199
* bytes wins. Each group record is [avgR, avgG, avgB, count, ledIndex...].
*/
function buildWirelessDirectPayload(colors, ledCount) {
	const lit = [];
	for (let led = 0; led < ledCount; led++) {
		const c = colors.get(led);
		if (c && !(c.r === 0 && c.g === 0 && c.b === 0)) lit.push({
			led,
			color: c
		});
	}
	if (lit.length === 0) return {
		payload: /* @__PURE__ */ new Uint8Array(0),
		usedBits: 0,
		lit: 0
	};
	for (const bits of [
		8,
		5,
		4,
		3,
		2,
		1
	]) {
		const shift = 8 - bits;
		const groups = /* @__PURE__ */ new Map();
		for (const item of lit) {
			const r = item.color.r >> shift << shift;
			const g = item.color.g >> shift << shift;
			const b = item.color.b >> shift << shift;
			const key = r << 16 | g << 8 | b;
			let group = groups.get(key);
			if (!group) {
				group = [];
				groups.set(key, group);
			}
			group.push(item);
		}
		let size = 0;
		for (const g of groups.values()) size += 4 + g.length;
		if (groups.size > 64 || size > 199) continue;
		const payload = new Uint8Array(size);
		let p = 0;
		for (const group of groups.values()) {
			let sr = 0;
			let sg = 0;
			let sb = 0;
			for (const item of group) {
				sr += item.color.r;
				sg += item.color.g;
				sb += item.color.b;
			}
			payload[p++] = Math.round(sr / group.length) & 255;
			payload[p++] = Math.round(sg / group.length) & 255;
			payload[p++] = Math.round(sb / group.length) & 255;
			payload[p++] = group.length & 255;
			for (const item of group) payload[p++] = item.led & 255;
		}
		return {
			payload,
			usedBits: bits,
			lit: lit.length
		};
	}
	return {
		payload: /* @__PURE__ */ new Uint8Array(0),
		usedBits: 0,
		lit: lit.length
	};
}
var STOCK_COLORS = Uint8Array.from([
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
var PALETTE_TAIL_OFFSET = 506;
var PALETTE_TAIL = Uint8Array.from([90, 165]);
var VALID_SLEEP_LEVELS = [
	1,
	2,
	4,
	6,
	10,
	16,
	20,
	30,
	40
];
function normalizeSleepLevel(level) {
	if (level <= 0) return 0;
	let best = VALID_SLEEP_LEVELS[0];
	let bestDelta = Math.abs(best - level);
	for (const candidate of VALID_SLEEP_LEVELS) {
		const delta = Math.abs(candidate - level);
		if (delta < bestDelta) {
			best = candidate;
			bestDelta = delta;
		}
	}
	return best;
}
function normalizeStrip(value) {
	const v = value ?? DEFAULT_STRIP_SETTINGS;
	return {
		mode: Math.max(0, Math.min(4, Math.trunc(v.mode))),
		color: Math.max(0, Math.min(7, Math.trunc(v.color))),
		brightness: Math.max(0, Math.min(4, Math.trunc(v.brightness))),
		speed: Math.max(0, Math.min(4, Math.trunc(v.speed)))
	};
}
/** Serialize slots -> 512-byte table, preserving the 5A A5 trailer. */
function writeSlotCodes(base, slotCodes) {
	const table = new Uint8Array(base);
	for (const [slot, rawCode] of slotCodes) {
		if (slot < 0 || slot > 125) continue;
		const code = rawCode >>> 0;
		const o = slot * 4;
		table[o] = code >>> 24 & 255;
		table[o + 1] = code >>> 16 & 255;
		table[o + 2] = code >>> 8 & 255;
		table[o + 3] = code & 255;
	}
	table[510] = 90;
	table[511] = 165;
	return table;
}
var G5Protocol = class G5Protocol {
	ledCount;
	mapping;
	psd;
	maxMacroBlocks;
	lightMax;
	connection;
	wiredFeature = null;
	writeLock = Promise.resolve();
	/** Separate queue for complete config transactions (nested HID transfers use writeLock). */
	configLock = Promise.resolve();
	/** Whole-frame queue: during a guarded config transaction, streaming may wait but never interleave. */
	frameLock = Promise.resolve();
	disposed = false;
	/** Incremented after every accepted config write; stream gates compare it. */
	configVersion = 0;
	/** Wireless direct stream page delay (ms); 6 ms default, like the legacy plugin. */
	pageDelayMs = 6;
	lastFramePages = 1;
	lastFrameGroups = 0;
	lastFramePayloadBytes = 0;
	lastFrameSendMs = 0;
	/** Environment monotonic ms of the last stream frame send (battery poll yields). */
	lastFrameAtMs = 0;
	/** Non-null only for models that explicitly opted into verified G5 power/strip behavior. */
	power;
	lightZones;
	zoneValues = {};
	zoneRaw = null;
	batteryPollMs = 6e4;
	batteryIdlePollMs = 3e5;
	batteryMinRefreshMs = 3e3;
	lastBatteryAttemptAtMs = 0;
	stripSettings = {
		ambient: { ...DEFAULT_STRIP_SETTINGS },
		side: { ...DEFAULT_STRIP_SETTINGS }
	};
	constructor(connection, options) {
		this.connection = connection;
		this.ledCount = Math.max(1, Math.min(126, Math.trunc(options.ledCount || 126)));
		this.mapping = options.mapping;
		this.psd = options.psd && options.psd.length === 6 ? options.psd : null;
		const buffer = Math.max(512, Math.trunc(options.macroBufferSize ?? 1024));
		this.maxMacroBlocks = Math.max(1, Math.min(8, Math.floor(buffer / 512)));
		this.lightMax = Math.max(1, Math.min(20, Math.trunc(options.lightMax ?? 4)));
		this.power = validatePowerOptions(options.power);
		this.lightZones = this.power?.lightZones ?? [];
	}
	/** Only the four opt-in Lingbao models allow nearby physical lights to be independently set. */
	get hasPowerProfile() {
		return this.power !== null;
	}
	get powerUnlocked() {
		return Boolean(this.power);
	}
	powerInfo() {
		if (!this.power) return null;
		return {
			evidence: this.power.evidence ?? "unknown",
			zonesWiredOnly: this.power.zonesWiredOnly === true,
			batteryPolling: this.power.batteryPolling === true,
			protection: this.power.protection ?? null,
			lightZones: (this.power.lightZones ?? []).map((zone) => ({
				id: zone.id,
				label: zone.label ?? zone.id,
				evidence: zone.evidence ?? this.power?.evidence ?? "inferred",
				fields: { ...zone.fields }
			}))
		};
	}
	/** Current verified/estimated zone settings from the last read or accepted write. */
	getLightZones() {
		const result = {};
		for (const [id, fields] of Object.entries(this.zoneValues)) result[id] = { ...fields };
		return result;
	}
	get hasWiredFrame() {
		return this.wiredFeature !== null;
	}
	attachWiredFeature(connection) {
		this.wiredFeature = connection;
	}
	setStripSettings(ambient, side) {
		this.stripSettings = {
			ambient: normalizeStrip(ambient),
			side: normalizeStrip(side)
		};
	}
	/** Current cached strip state (ambient + side), as last set by the host/apply. */
	getStripSettings() {
		return {
			ambient: { ...this.stripSettings.ambient },
			side: { ...this.stripSettings.side }
		};
	}
	/** Run one exclusive protocol transaction (mirrors legacy SemaphoreSlim _writeLock). */
	exclusive(task) {
		const run = this.writeLock.then(task, task);
		this.writeLock = run.then(() => void 0, () => void 0);
		return run;
	}
	/** Block-oriented USB feature transfer (report 0x06), payloads split at 512 B. */
	async sendWiredData(command, index, data) {
		const wired = this.wiredFeature;
		if (!wired) throw new Error("有线通道未就绪。");
		const blocks = Math.max(1, Math.ceil(data.length / 512));
		for (let block = 0; block < blocks; block++) {
			const offset = block * 512;
			const length = Math.min(512, data.length - offset);
			const frame = /* @__PURE__ */ new Uint8Array(520);
			frame[0] = 6;
			frame[1] = command & 255;
			frame[2] = index & 255;
			frame[3] = 0;
			frame[4] = blocks & 255;
			frame[5] = block & 255;
			frame[6] = length & 255;
			frame[7] = length >> 8 & 255;
			if (length > 0) frame.set(data.subarray(offset, offset + length), 8);
			await this.exclusive(async () => {
				for (let attempt = 0; attempt < 3; attempt++) try {
					await sleep$1(20);
					await wired.setFeature(frame);
					return;
				} catch (error) {
					if (attempt >= 2) throw error;
					await sleep$1(70);
				}
			});
		}
		this.lastFramePages = 1;
	}
	/** Read one block (<=512 B) through feature report 0x06 (GET = cmd|0x80). */
	async readWiredBlock(command, index, length) {
		const wired = this.wiredFeature;
		if (!wired) throw new Error("有线通道未就绪。");
		const header = /* @__PURE__ */ new Uint8Array(520);
		header[0] = 6;
		header[1] = (command | 128) & 255;
		header[2] = index & 255;
		header[3] = 0;
		header[4] = 1;
		header[5] = 0;
		header[6] = length & 255;
		header[7] = length >> 8 & 255;
		return this.exclusive(async () => {
			for (let attempt = 0; attempt < 3; attempt++) {
				try {
					await sleep$1(15);
					await wired.setFeature(header);
					await sleep$1(30);
					const reply = await wired.getFeature(6, 520);
					if (reply.length >= 8 + length && reply[0] === 6 && (reply[1] & 127) === (command & 127)) return Uint8Array.from(reply.subarray(8, 8 + length));
				} catch (error) {
					if (attempt >= 2) break;
					await sleep$1(70);
				}
				await sleep$1(70);
			}
			throw new Error(`读取有线数据失败（cmd 0x${command.toString(16).toUpperCase().padStart(2, "0")}，index ${index}）。`);
		});
	}
	async waitWirelessAck(command, packageIndex) {
		const buffer = /* @__PURE__ */ new Uint8Array(64);
		for (let attempt = 0; attempt < 2; attempt++) try {
			if (await this.connection.read(buffer, 140) >= 4 && buffer[0] === 19 && (buffer[1] & 127) === (command & 127) && (buffer[2] & 128) === 0 && buffer[3] === packageIndex) return;
		} catch {}
	}
	/** 2.4G 14-byte-per-packet transfer with per-packet retry and optional ACK wait. */
	async sendWirelessData(command, data, pageDelayMs, waitAck = false, operation = 1) {
		const pages = Math.max(1, Math.ceil(data.length / 14));
		for (let page = 0; page < pages; page++) {
			const offset = page * 14;
			const length = Math.min(14, data.length - offset);
			const frame = buildWirelessFrame(command, pages, page, operation, length, data, offset);
			await this.exclusive(async () => {
				let sent = false;
				for (let attempt = 0; attempt < 3 && !sent; attempt++) try {
					await this.connection.write(frame);
					sent = true;
					if (waitAck && command !== 8 && command < 128) await this.waitWirelessAck(command, page);
				} catch (error) {
					if (attempt >= 2) throw error;
					await sleep$1(25);
				}
				await sleep$1(pageDelayMs);
			});
		}
		await sleep$1(50);
	}
	/** Request a logical block over 2.4G and collect all reply packets. */
	async readWireless(getCommand, _sub, length, timeoutMs = 4e3) {
		const out = new Uint8Array(length);
		const received = new Array(Math.ceil(length / 14)).fill(false);
		const cmd = `0x${getCommand.toString(16).toUpperCase().padStart(2, "0")}`;
		const request = buildWirelessFrame(getCommand, 1, 0, 0, 0, /* @__PURE__ */ new Uint8Array(0));
		return this.exclusive(async () => {
			await this.connection.write(request);
			const deadline = Date.now() + Math.max(500, timeoutMs);
			const buffer = /* @__PURE__ */ new Uint8Array(60);
			let badChecksum = 0;
			let malformed = 0;
			let other = 0;
			while (Date.now() < deadline) {
				const read = await this.connection.read(buffer, Math.max(1, Math.min(350, deadline - Date.now())));
				if (read <= 0) continue;
				if (read % 20 !== 0) malformed++;
				for (let pos = 0; pos + 20 <= read; pos += 20) {
					const frame = buffer.subarray(pos, pos + 20);
					if (frame[0] !== 19 || (frame[1] & 127) !== (getCommand & 127)) {
						other++;
						continue;
					}
					if (frame[19] !== wirelessChecksum(frame)) {
						badChecksum++;
						continue;
					}
					if ((frame[2] & 128) !== 0) throw new Error(`设备返回错误（cmd ${cmd}）。`);
					const index = frame[3];
					const offset = index * 14;
					const payloadLen = frame[4] & 15;
					const expectedLen = Math.min(14, length - offset);
					if (index >= received.length || payloadLen > 14 || payloadLen < expectedLen || getCommand === 68 && this.hasPowerProfile && payloadLen !== expectedLen) {
						malformed++;
						continue;
					}
					out.set(frame.subarray(5, 5 + expectedLen), offset);
					received[index] = true;
					if (received.every(Boolean)) return out;
				}
			}
			const pages = received.filter(Boolean).length;
			if (!pages && !badChecksum && !malformed && !other) throw new Error(`设备未响应读取（cmd ${cmd}）。`);
			throw new Error(`2.4G 读取不完整（cmd ${cmd}，有效分包 ${pages}/${received.length}，校验失败 ${badChecksum}，格式异常 ${malformed}，其他帧 ${other}）。`);
		});
	}
	static validateConfig(cfg) {
		if (cfg.length !== 128 || cfg[126] !== 90 || cfg[127] !== 165) throw new Error("配置块缺失有效标记（5A A5），已取消写入；请按键唤醒键盘后重试。");
	}
	/** Never accept a sleeping or zero-filled block for a write to an opt-in model. */
	validatePowerConfig(cfg) {
		G5Protocol.validateConfig(cfg);
		if (!this.hasPowerProfile) return;
		if (this.power?.protection === "counter-check" && (cfg[56] !== 255 || cfg[57] !== 255)) throw new Error("键盘可能处于休眠或返回了空白配置（未通过 FF FF 校验）；请按键唤醒键盘后重试。");
		if (this.power?.protection === "nonzero-check" && cfg.subarray(4, 126).every((b) => b === 0)) throw new Error("键盘返回了空白或未就绪的配置，已取消写入；请按键唤醒键盘后重试。");
	}
	async readRawConfig() {
		return this.hasWiredFrame ? await this.readWiredBlock(132, 0, 128) : await this.readWireless(68, 0, 128);
	}
	async readConfig() {
		const cfg = await this.readRawConfig();
		G5Protocol.validateConfig(cfg);
		if (this.hasPowerProfile) this.validatePowerConfig(cfg);
		return cfg;
	}
	/**
	* Guarded config read for four opt-in models.
	* - MK75: retry only signed sleeping replies (FF FF absent) up to 5 reads at 100 ms.
	* - K98 family reference: require two identical signed replies before returning.
	*/
	async readStablePowerConfig() {
		if (this.power?.protection === "counter-check") {
			for (let attempt = 0; attempt < 5; attempt++) {
				const cfg = await this.readRawConfig();
				if (cfg.length !== 128 || cfg[126] !== 90 || cfg[127] !== 165) throw new Error("配置块缺少有效的 5A A5 标记，已取消操作；请确认键盘已连接。");
				if (cfg[56] === 255 && cfg[57] === 255) return cfg;
				if (attempt < 4) await sleep$1(100);
			}
			throw new Error("键盘处于休眠或尚未就绪（配置块未通过 FF FF 校验）；请按任意键唤醒后重试。");
		}
		let previous = null;
		let lastError = null;
		for (let attempt = 0; attempt < 4; attempt++) {
			try {
				const raw = await this.readRawConfig();
				G5Protocol.validateConfig(raw);
				if (this.power?.protection === "nonzero-check") this.validatePowerConfig(raw);
				if (!this.power?.protection && previous) return raw;
				if (previous && previous.every((v, i) => v === raw[i])) return raw;
				previous = raw;
				if (!this.power?.protection) return raw;
			} catch (error) {
				previous = null;
				lastError = error;
			}
			if (attempt < 3) await sleep$1(120);
		}
		if (lastError) throw lastError;
		throw new Error("配置块连续读取不一致，已取消写入；请稍后重试。");
	}
	/** Record a verified config read or accepted write, for UI display (not used to write stale data). */
	rememberZones(cfg) {
		if (this.lightZones.length > 0) {
			this.zoneValues = decodeG5LightZones(this.lightZones, cfg);
			this.zoneRaw = Uint8Array.from(cfg);
		}
	}
	/** Last validated/successfully read-back config block of this session (conflict-check base only). */
	getLightZoneSnapshot() {
		return this.zoneRaw ? Uint8Array.from(this.zoneRaw) : null;
	}
	/**
	* Read-modify-write the 128-byte config block with read-back verification.
	* Config writes reset the live-frame comparison cache on the device side via
	* `configVersion`, so the first stream frame after a restore is always sent.
	*/
	async writeConfig(cfg, settleMs = 50) {
		if (cfg.length !== 128) throw new Error("配置块长度必须为 128 字节。");
		const next = new Uint8Array(cfg);
		next[126] = 90;
		next[127] = 165;
		this.validatePowerConfig(next);
		if (this.hasWiredFrame) {
			if (next[14] !== 0) throw new Error("键盘当前不在 USB 有线模式（config[14]≠0），请切换到 USB 模式或改用 2.4G 连接。");
			await this.sendWiredData(4, 0, next);
		} else if (this.hasPowerProfile) await this.sendWirelessData(4, next, 20, true, 0);
		else await this.sendWirelessData(4, next, 20);
		await sleep$1(settleMs);
		const back = await this.readConfig();
		if (back.length !== next.length || back.some((v, i) => v !== next[i])) throw new Error("配置写入未被设备接受（回读不一致）。");
		this.rememberZones(back);
		this.configVersion++;
	}
	/** Serialize whole config read-modify-write transactions, not just individual HID transfers. */
	configExclusive(task) {
		const run = this.configLock.then(task, task);
		this.configLock = run.then(() => void 0, () => void 0);
		return run;
	}
	/** Guarded four-model config I/O also waits for/prevents live frames, so an RGB page cannot land inside an RMW. */
	powerConfigExclusive(task) {
		if (!this.hasPowerProfile) return this.configExclusive(task);
		const run = this.frameLock.then(() => this.configExclusive(task));
		this.frameLock = run.then(() => void 0, () => void 0);
		return run;
	}
	frameExclusive(task) {
		if (!this.hasPowerProfile) return task();
		const run = this.frameLock.then(task, task);
		this.frameLock = run.then(() => void 0, () => void 0);
		return run;
	}
	requireZoneIo() {
		if (!this.hasPowerProfile || this.lightZones.length === 0) throw new Error("该机型未配置经确认的 G5 灯区读写。");
		if (this.power?.zonesWiredOnly && !this.hasWiredFrame) throw new Error("该机型的灯区读写仅支持直连 USB，请使用数据线连接后重试。");
	}
	/**
	* Read the model's declared light zones from a fresh, stable config block.
	* Never reads stale cached values and never uses K98Pro's effect-table offsets.
	*/
	async readLightZones() {
		this.requireZoneIo();
		return this.powerConfigExclusive(async () => {
			const cfg = await this.readStablePowerConfig();
			this.rememberZones(cfg);
			return this.getLightZones();
		});
	}
	/** Complete guarded snapshot used by UI confirmation/apply; never exposes partial packets. */
	async inspectPowerConfig() {
		this.requireZoneIo();
		return this.powerConfigExclusive(async () => {
			const cfg = await this.readStablePowerConfig();
			this.rememberZones(cfg);
			return {
				zones: this.getLightZones(),
				snapshot: Uint8Array.from(cfg)
			};
		});
	}
	/**
	* Partial config-block update of the named zones/fields only. Validation happens
	* before any read/write. All other bytes are preserved; writes are serialized,
	* verified by full-block readback, and an empty patch performs no I/O.
	*/
	async writeLightZones(patch, baseBefore, options) {
		const clean = validateG5LightZonePatch(this.lightZones, patch);
		if (Object.keys(clean).length === 0) return this.getLightZones();
		this.requireZoneIo();
		if (this.power?.evidence === "inferred" && options?.acknowledgeInferred !== true) throw new Error("该机型灯区映射仍是同代实验推定，尚未真机核对。请先勾选确认实验模式后再写入。");
		return this.powerConfigExclusive(async () => {
			const cfg = await this.readStablePowerConfig();
			const planned = Uint8Array.from(cfg);
			if (baseBefore && (baseBefore.length !== 128 || cfg.some((b, i) => b !== baseBefore[i]))) throw new Error("配置在确认后被其他设置改变，本次灯区写入已取消；请重新读取后再应用。");
			for (const [id, fields] of Object.entries(clean)) {
				const zone = this.lightZones.find((item) => item.id === id);
				if (!zone) throw new RangeError(`该机型没有可写的灯区：${id}`);
				for (const [field, value] of Object.entries(fields)) {
					const spec = zone.fields[field];
					if (!spec || value === void 0) throw new RangeError(`灯区 ${id}.${field} 未开放`);
					planned[spec.at] = value;
				}
			}
			const settleMs = this.power?.protection === "nonzero-check" ? 350 : 130;
			await this.writeConfig(planned, settleMs);
			return this.getLightZones();
		});
	}
	/** Build the 512-byte effect palette (legacy BuildPalette): all 21 colour slots + tail. */
	buildPalette(effectId, color, rainbow) {
		const palette = /* @__PURE__ */ new Uint8Array(512);
		for (let e = 1; e <= 13; e++) palette.set(STOCK_COLORS, e * 21);
		if (effectId >= 1 && effectId <= 13 && !rainbow) {
			const start = effectId * 21;
			if (start + 3 <= palette.length) {
				palette[start] = color.r & 255;
				palette[start + 1] = color.g & 255;
				palette[start + 2] = color.b & 255;
			}
		}
		palette.set(PALETTE_TAIL, PALETTE_TAIL_OFFSET);
		return palette;
	}
	async writePalette(palette) {
		if (this.hasWiredFrame) await this.sendWiredData(10, 0, palette);
		else if (this.hasPowerProfile) await this.sendWirelessData(9, palette, 20, true, 0);
		else await this.sendWirelessData(9, palette, 20);
	}
	/** Wired live frame: report 0x06 cmd 0x08, 378 B = 126 x RGB (KS99 legacy). */
	async sendWiredFrame(colors) {
		return this.frameExclusive(() => this.sendWiredFrameUnlocked(colors));
	}
	async sendWiredFrameUnlocked(colors) {
		const wired = this.wiredFeature;
		if (!wired) return;
		const frame = /* @__PURE__ */ new Uint8Array(520);
		frame[0] = 6;
		frame[1] = 8;
		frame[2] = 0;
		frame[3] = 0;
		frame[4] = 1;
		frame[5] = 0;
		frame[6] = 122;
		frame[7] = 1;
		let lit = 0;
		for (let led = 0; led < this.ledCount; led++) {
			const c = colors.get(led);
			if (!c) continue;
			frame[8 + led * 3] = c.r & 255;
			frame[8 + led * 3 + 1] = c.g & 255;
			frame[8 + led * 3 + 2] = c.b & 255;
			if (c.r || c.g || c.b) lit++;
		}
		const started = Date.now();
		await this.exclusive(async () => {
			for (let attempt = 0; attempt < 3; attempt++) try {
				await wired.setFeature(frame);
				return;
			} catch (error) {
				if (attempt >= 2) throw error;
				await sleep$1(7);
			}
		});
		const now = Date.now();
		this.lastFrameAtMs = now;
		this.lastFramePages = 1;
		this.lastFrameGroups = lit;
		this.lastFramePayloadBytes = 378;
		this.lastFrameSendMs = now - started;
	}
	/**
	* 2.4G live frame (0x08 direct, KS99 legacy SendWirelessDirectAsync).
	* The payload is bit-depth grouped; protocol-level retries are not used and no
	* ACK is awaited (0x08 is fire-and-forget on 0x13 receivers).
	*/
	async sendWirelessDirect(colors) {
		return this.frameExclusive(() => this.sendWirelessDirectUnlocked(colors));
	}
	async sendWirelessDirectUnlocked(colors) {
		const { payload, lit } = buildWirelessDirectPayload(colors, this.ledCount);
		if (payload.length === 0) {
			await this.sendWirelessLayer2Unlocked({
				r: 0,
				g: 0,
				b: 0
			});
			this.lastFramePages = 1;
			this.lastFrameGroups = 0;
			this.lastFramePayloadBytes = 3;
			this.lastFrameSendMs = 0;
			return;
		}
		const pages = Math.max(1, Math.ceil(payload.length / 14));
		const started = Date.now();
		for (let page = 0; page < pages; page++) {
			const off = page * 14;
			const take = Math.min(14, payload.length - off);
			const frame = /* @__PURE__ */ new Uint8Array(20);
			frame[0] = 19;
			frame[1] = 8;
			frame[2] = pages & 255;
			frame[3] = page & 255;
			frame[4] = (16 | take & 15) & 255;
			frame.set(payload.subarray(off, off + take), 5);
			frame[19] = wirelessChecksum(frame);
			await this.exclusive(async () => {
				await this.connection.write(frame);
			});
			if (page < pages - 1) await sleep$1(2);
		}
		const now = Date.now();
		this.lastFrameAtMs = now;
		this.lastFramePages = pages;
		this.lastFrameGroups = lit;
		this.lastFramePayloadBytes = payload.length;
		this.lastFrameSendMs = now - started;
	}
	/**
	* Send a pre-encoded 0x08 layer-1 group payload (already `[R,G,B,count,led…]`
	* records, <= 199 bytes when produced by the quantizer/planner). No ACK wait.
	* Returns false without sending when the payload exceeds the 199-byte record
	* budget (caller falls back to the vendor bit-depth grouping).
	*/
	async sendWirelessRecordPayload(payload, litCount) {
		if (!this.hasPowerProfile) return this.sendWirelessRecordPayloadUnlocked(payload, litCount);
		return this.frameExclusive(() => this.sendWirelessRecordPayloadUnlocked(payload, litCount));
	}
	async sendWirelessRecordPayloadUnlocked(payload, litCount) {
		if (payload.length === 0) return false;
		if (payload.length > 199) return false;
		const pages = Math.max(1, Math.ceil(payload.length / 14));
		const started = Date.now();
		for (let page = 0; page < pages; page++) {
			const off = page * 14;
			const take = Math.min(14, payload.length - off);
			const frame = /* @__PURE__ */ new Uint8Array(20);
			frame[0] = 19;
			frame[1] = 8;
			frame[2] = pages & 255;
			frame[3] = page & 255;
			frame[4] = (16 | take & 15) & 255;
			frame.set(payload.subarray(off, off + take), 5);
			frame[19] = wirelessChecksum(frame);
			await this.exclusive(async () => {
				await this.connection.write(frame);
			});
			if (page < pages - 1) await sleep$1(2);
		}
		const now = Date.now();
		this.lastFrameAtMs = now;
		this.lastFramePages = pages;
		this.lastFrameGroups = litCount;
		this.lastFramePayloadBytes = payload.length;
		this.lastFrameSendMs = now - started;
		return true;
	}
	/** Layer-2 direct colour packet (all-black clear / audio-level fallback). */
	async sendWirelessLayer2(color) {
		return this.frameExclusive(() => this.sendWirelessLayer2Unlocked(color));
	}
	async sendWirelessLayer2Unlocked(color) {
		const frame = /* @__PURE__ */ new Uint8Array(20);
		frame[0] = 19;
		frame[1] = 8;
		frame[2] = 1;
		frame[3] = 0;
		frame[4] = 35;
		frame[5] = color.r & 255;
		frame[6] = color.g & 255;
		frame[7] = color.b & 255;
		frame[19] = wirelessChecksum(frame);
		await this.exclusive(async () => {
			await this.connection.write(frame);
			this.lastFrameAtMs = Date.now();
		});
	}
	/** ShowFrameAsync: wired single 520 B frame, or 2.4G 0x08 direct groups. */
	async showFrame(colors) {
		if (this.hasWiredFrame) await this.sendWiredFrame(colors);
		else await this.sendWirelessDirect(colors);
	}
	async sendAudioLevel(level) {
		const c = Math.max(0, Math.min(255, Math.trunc(level)));
		await this.sendAudioColor({
			r: c,
			g: c,
			b: c
		});
	}
	async sendAudioColor(color) {
		if (this.hasWiredFrame) {
			const map = /* @__PURE__ */ new Map();
			for (let i = 0; i < this.ledCount; i++) map.set(i, color);
			await this.sendWiredFrame(map);
			return;
		}
		await this.sendWirelessLayer2(color);
	}
	async sendClear() {
		if (this.hasWiredFrame) {
			await this.sendWiredFrame(/* @__PURE__ */ new Map());
			return;
		}
		await this.sendWirelessLayer2({
			r: 0,
			g: 0,
			b: 0
		});
	}
	/**
	* Legacy ApplyEffectAsync behavior:
	*  effectId 0 = off (per-key flag cleared); 1..18 tintable palette effect;
	*  21 = custom per-key mode. Brightness is already the 0..9 baked level,
	*  speedLevel the 0..4 level; rainbow sets the low nibble 7.
	*/
	async applyEffect(effectId, brightness, speedLevel, rainbow, color) {
		return this.mainEffect(() => this.applyEffectUnlocked(effectId, brightness, speedLevel, rainbow, color));
	}
	async applyEffectUnlocked(effectId, brightness, speedLevel, rainbow, color) {
		const cfg = await this.readConfig();
		if (effectId === 0) {
			cfg[9] = 0;
			cfg[10] = 0;
			await this.writeConfig(cfg);
			return;
		}
		if (effectId !== 21) {
			const palette = this.buildPalette(effectId, color, rainbow);
			await this.writePalette(palette);
		}
		cfg[9] = effectId === 21 ? 1 : 0;
		cfg[10] = effectId & 255;
		cfg[11] = 32;
		if (effectId >= 1 && effectId <= 18) {
			const pair = 56 + 2 * effectId;
			cfg[pair] = Math.max(0, Math.min(this.lightMax, Math.trunc(brightness)));
			cfg[pair + 1] = ((Math.max(0, Math.min(4, Math.trunc(speedLevel))) & 15) << 4 | (rainbow ? 7 : 0)) & 255;
		} else if (effectId === 21) cfg[117] = Math.max(0, Math.min(this.lightMax, Math.trunc(brightness)));
		await this.writeConfig(cfg);
	}
	/** Static colour = effect 1 at max brightness, speed 2 (Single colour, not rainbow). */
	async setStaticColor(color) {
		await this.applyEffect(1, this.lightMax, 2, false, color);
	}
	/** Main-light effect updates opt-in models while keeping strip/zone bytes untouched. */
	mainEffect(task) {
		return this.hasPowerProfile ? this.powerConfigExclusive(task) : this.configExclusive(task);
	}
	/**
	* Persistent per-key colours: three 126-byte R/G/B planes.
	* Wired: cmd 0x06 index 0. Wireless: cmd 0x02, KS99 legacy passes operation 0.
	* Then config[9]=1, [10]=21, [11]=0x20, [117]=brightness, verified write.
	*/
	async setPerKey(colors, brightness, _speedLevel) {
		return this.mainEffect(() => this.setPerKeyUnlocked(colors, brightness));
	}
	async setPerKeyUnlocked(colors, brightness) {
		const cfg = await this.readConfig();
		const payload = /* @__PURE__ */ new Uint8Array(378);
		for (const [index, color] of colors) {
			if (index < 0 || index >= 126) continue;
			payload[index] = color.r & 255;
			payload[126 + index] = color.g & 255;
			payload[252 + index] = color.b & 255;
		}
		if (this.hasWiredFrame) await this.sendWiredData(6, 0, payload);
		else await this.sendWirelessData(2, payload, 6, false, 0);
		cfg[9] = 1;
		cfg[10] = 21;
		cfg[11] = 32;
		cfg[117] = Math.max(0, Math.min(this.lightMax, Math.trunc(brightness)));
		await this.writeConfig(cfg);
	}
	/** Tap threshold / sleep / debounce in the shared 0x04 config block. */
	async applyDeviceSettings(tapMs, sleepUnits30s, debounceLevel) {
		return this.mainEffect(async () => {
			const cfg = await this.readConfig();
			cfg[3] = debounceLevel <= 0 ? 0 : Math.max(0, Math.min(4, Math.trunc(debounceLevel) - 1));
			cfg[22] = Math.max(0, Math.min(127, Math.trunc(tapMs)));
			cfg[24] = normalizeSleepLevel(sleepUnits30s) & 255;
			await this.writeConfig(cfg);
		});
	}
	/**
	* Ambient strip fields at config[18..21]. KS99 has only the ambient light bar;
	* the `side` strip is accepted for API parity and ignored (as in legacy).
	*/
	async applyStrips(ambient, side, _baseEffect = null) {
		if (this.hasPowerProfile) throw new Error("该机型的侧灯/灯条已分开管理，请到“电量与灯区”操作；通用灯条写入不会改动灯区。");
		return this.configExclusive(async () => {
			this.setStripSettings(ambient, side);
			const cfg = await this.readConfig();
			const a = normalizeStrip(ambient);
			cfg[18] = a.mode;
			cfg[19] = Math.max(0, Math.min(7, a.color));
			cfg[20] = a.brightness;
			cfg[21] = a.speed;
			await this.writeConfig(cfg);
		});
	}
	async sendLayer(layer, table) {
		if (this.hasWiredFrame) {
			await this.sendWiredData(3, layer, table);
			await sleep$1(50);
			return;
		}
		await this.sendWirelessData(1, table, 15, false, layer & 15);
		await sleep$1(50);
	}
	async readLayer(layer) {
		if (!this.hasWiredFrame) throw new Error("键位读取仅支持有线连接。");
		layer = Math.max(0, Math.min(3, Math.trunc(layer)));
		let lastError = null;
		for (let attempt = 1; attempt <= 3; attempt++) try {
			const table = await this.readWiredBlock(131, layer, 512);
			if (table.every((b) => b === 0)) throw new Error("读回的键位表为空。");
			return table;
		} catch (error) {
			lastError = error instanceof Error ? error : new Error(String(error));
			if (attempt < 3) await sleep$1(120 * attempt);
		}
		throw lastError ?? /* @__PURE__ */ new Error(`读取键位表失败（层 ${layer}）。`);
	}
	async applySlotCodes(slotCodes, layer, baseTable) {
		layer = Math.max(0, Math.min(3, Math.trunc(layer)));
		const base = baseTable && baseTable.length === 512 ? new Uint8Array(baseTable) : this.mapping.defaultTable(layer);
		await this.sendLayer(layer, writeSlotCodes(base, slotCodes));
	}
	async restoreLayer(layer) {
		layer = Math.max(0, Math.min(3, Math.trunc(layer)));
		await this.sendLayer(layer, this.mapping.defaultTable(layer));
	}
	async restoreKeyMaps() {
		for (let i = 0; i < 4; i++) await this.sendLayer(i, this.mapping.defaultTable(i));
	}
	/**
	* Macro table: [N x (offset u16le, length u16le)] then bodies
	* [nameChars*2][name UTF-16LE][events: flag, delay hi/mid/lo, code].
	* Total size is bounded by the model's macro buffer (键位配置 MacroBufferSize),
	* and blocks are hard-capped at 8 (block >= 8 is firmware flash).
	*/
	async applyMacroTable(table) {
		const bodies = [];
		for (const entry of table) {
			if (entry.steps.length === 0) continue;
			const safeName = !entry.name ? "M" : entry.name;
			const nameChars = Math.min(safeName.length, 16);
			const steps = entry.steps.slice();
			if (steps.length > 0 && steps[steps.length - 1].down) {
				const last = steps[steps.length - 1];
				steps.push({
					usage: last.usage,
					down: false,
					delayMs: 0,
					mouse: last.mouse
				});
			}
			const body = [nameChars * 2];
			for (let i = 0; i < nameChars; i++) {
				const code = safeName.charCodeAt(i);
				body.push(code & 255);
				body.push(code >> 8 & 255);
			}
			for (const step of steps) {
				const delay = Math.min(0xfffff, Math.max(3, Math.abs(Math.trunc(step.delayMs))));
				let type;
				let code;
				if (step.mouse || step.usage >= 240) {
					type = 2;
					code = step.usage === 1 || step.usage === 240 ? 1 : step.usage === 3 || step.usage === 241 ? 4 : step.usage === 2 || step.usage === 242 ? 2 : 1;
				} else if (step.usage >= 224 && step.usage <= 231) {
					type = 1;
					code = step.usage;
				} else {
					type = 0;
					code = step.usage;
				}
				body.push(((step.down ? 128 : 0) | type << 4 | delay >> 16 & 15) & 255);
				body.push(delay >> 8 & 255);
				body.push(delay & 255);
				body.push(code & 255);
			}
			bodies.push(Uint8Array.from(body));
		}
		if (bodies.length === 0) return;
		const headerSize = 4 * bodies.length;
		let total = headerSize;
		for (const b of bodies) total += b.length;
		const maxBytes = 512 * this.maxMacroBlocks;
		if (total > maxBytes) throw new Error(`宏内容超过 ${maxBytes} 字节上限（KB.ini MacroBufferSize=${maxBytes}），请精简宏步骤。`);
		const store = new Uint8Array(total);
		let offset = headerSize;
		for (let i = 0; i < bodies.length; i++) {
			store[i * 4] = offset & 255;
			store[i * 4 + 1] = offset >> 8 & 255;
			store[i * 4 + 2] = bodies[i].length & 255;
			store[i * 4 + 3] = bodies[i].length >> 8 & 255;
			store.set(bodies[i], offset);
			offset += bodies[i].length;
		}
		let blockCount = Math.max(1, Math.ceil(total / 512));
		if (blockCount > this.maxMacroBlocks || blockCount > 8) throw new Error(`宏存储不能超过 ${this.maxMacroBlocks} 个 512 字节区块（KB.ini MacroBufferSize=${maxBytes}）。`);
		if (blockCount > 8) blockCount = 8;
		if (this.hasWiredFrame) {
			const padded = new Uint8Array(blockCount * 512);
			padded.set(store, 0);
			await this.sendWiredData(5, 0, padded);
			await sleep$1(50);
		} else {
			for (let block = 0; block < blockCount; block++) {
				const data = /* @__PURE__ */ new Uint8Array(512);
				const copy = Math.max(0, Math.min(512, total - block * 512));
				if (copy > 0) data.set(store.subarray(block * 512, block * 512 + copy), 0);
				await this.sendWirelessData(3, data, 15, false, block & 15);
			}
			await sleep$1(50);
		}
	}
	/** Single-macro write helper mirroring legacy ApplyMacroAsync (M1..M15 slots). */
	async applyMacro(macroIndex, name, steps, layer, slots, loopMode, repeatCount) {
		const table = [{
			name: "IDLE",
			steps: []
		}, ...Array.from({ length: 15 }, (_, i) => ({
			name: `M${i + 1}`,
			steps: []
		}))];
		const slotIndex = Math.max(1, Math.min(15, Math.trunc(macroIndex)));
		table[slotIndex] = {
			name: !name ? `M${slotIndex}` : name,
			steps: steps.map((s) => ({
				usage: s.usage,
				down: s.down,
				delayMs: s.delayMs,
				mouse: s.usage >= 240 && s.usage <= 242
			}))
		};
		await this.applyMacroTable(table);
		const unique = [...new Set(slots.filter((s) => s >= 0 && s <= 125))];
		if (unique.length > 0) {
			const compact = table.filter((t) => t.steps.length > 0).length === 1 ? 0 : slotIndex - 1;
			const codes = /* @__PURE__ */ new Map();
			for (const slot of unique) codes.set(slot, (3 << 24 | (loopMode & 255) << 16 | (repeatCount & 255) << 8 | compact & 255) >>> 0);
			await this.applySlotCodes(codes, layer);
		}
	}
	/**
	* Read battery: wired cmd 0x87 index 2, wireless cmd 0x4A. Reply payload is
	* [percent, flags]; flags 0x01 battery, 0x10 charging, 0x11 charged.
	* NEVER uses 0x06 on the 2.4G channel (factory reset on 0x13 receivers).
	*/
	async readBattery() {
		this.lastBatteryAttemptAtMs = Date.now();
		try {
			const reply = this.hasWiredFrame ? await this.readWiredBlock(135, 2, 2) : await this.readWireless(74, 0, 2, 2500);
			return decodeG5Battery(reply[0], reply[1]);
		} catch {
			return {
				percent: null,
				charging: false,
				state: "unavailable",
				flags: 0
			};
		}
	}
	/** No-op on KS99 (no screen clock); kept so clock_sync can answer consistently. */
	syncClock(_now) {}
	close() {
		if (this.disposed) return;
		this.disposed = true;
		try {
			this.connection.close();
		} catch {}
		if (this.wiredFeature && this.wiredFeature !== this.connection) try {
			this.wiredFeature.close();
		} catch {}
		this.wiredFeature = null;
	}
};
// module-src/kit/node/sinowealth-g5-identity.ts
var G5_IDENTITY_SCHEME = "sinowealth-g5-psd.v1";
/**
* Verified on a real 258A:0150 dongle (2026-12-29) and matched by the Lingbao
* and KS99 device firmwares: `13 05 01 00 06 <6 PSD bytes> ... 00`.
* Pass `layout: null` to disable decoding for diagnostics-only probing.
*/
var G5_WIRELESS_IDENTITY_LAYOUT = {
	offset: 5,
	length: 6
};
var delay$1 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var hexOf = (bytes, max = bytes.length) => Array.from({ length: Math.min(max, bytes.length) }, (_, i) => bytes[i].toString(16).padStart(2, "0")).join("");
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
	trace("wired request: " + hexOf(header, 8));
	try {
		await delay$1(timing.preSetMs);
		await connection.setFeature(header);
		await delay$1(timing.postSetMs);
		const raw = await connection.getFeature(6, 520);
		const reply = Uint8Array.from(raw);
		const prefix = hexOf(reply, 14);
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
		trace("wireless ping: " + hexOf(ping));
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
			trace("wireless ping candidate (" + count + "B): " + hexOf(reply));
			if (!isWirelessReportId(reply[0])) continue;
			if (reply[19] !== wirelessChecksum(reply)) continue;
			if ((reply[1] & 127) !== 7) continue;
			if ((reply[2] & 128) !== 0) return {
				status: "unknown",
				reason: "device-error",
				rawHex: hexOf(reply)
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
		trace("wireless identity request: " + hexOf(request));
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
			rawHex = hexOf(reply);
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
/** Lowercase 12-hex token, six nonzero bytes. Uppercase/CSV/array claims are invalid. */
function validateG5PsdToken(token, _hidKey) {
	if (!/^[0-9a-f]{12}$/.test(token)) return "token must be 12 lowercase hexadecimal digits (six bytes)";
	const bytes = token.match(/../g)?.map((pair) => Number.parseInt(pair, 16)) ?? [];
	if (bytes.length !== 6 || bytes.every((b) => b === 0)) return "PSD must contain six bytes and not be all zero";
	return null;
}
function createG5IdentityAdapter(options = {}) {
	const layout = options.layout === void 0 ? G5_WIRELESS_IDENTITY_LAYOUT : options.layout;
	return {
		scheme: G5_IDENTITY_SCHEME,
		validateClaim: validateG5PsdToken,
		async observe(connection, input) {
			const result = input.channel === "wired" ? await readG5WiredIdentity(connection, {
				timing: options.timing,
				trace: options.trace
			}) : input.channel === "wireless" ? await readG5WirelessIdentity(connection, {
				layout,
				timing: options.timing,
				trace: options.trace
			}) : {
				status: "unknown",
				reason: "unsupported-channel"
			};
			if (result.status === "identity") return {
				observed: result.bytes.map((b) => b.toString(16).padStart(2, "0")).join(""),
				rawHex: result.rawHex,
				detail: { bytes: result.bytes }
			};
			return {
				observed: null,
				reason: result.reason,
				...result.rawHex ? { rawHex: result.rawHex } : {}
			};
		}
	};
}
// module-src/kit/node/device-identity-runtime.ts
/**
* Device-kind-neutral Node runtime for self-described device identification.
*
* It owns coordination policy validation, interface leases, negative caching,
* revocation and single-flight probing. Protocol knowledge lives only in the
* supplied adapter (read-only observe + decode claim token). A future mouse or
* other HID module reuses this class with its own adapter and manifest claims.
*/
var delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function processEnv() {
	return Reflect.get(globalThis, "process")?.env ?? {};
}
function currentPid() {
	return Reflect.get(globalThis, "process")?.pid ?? 0;
}
function errorText(error) {
	return error instanceof Error ? error.message : String(error);
}
function apiErrorCode(error) {
	return error?.code;
}
function interfaceHash(path) {
	return (0, node_crypto.createHash)("sha256").update(path.toLowerCase()).digest("hex");
}
var DeviceIdentityCoordinator = class {
	moduleId;
	adapter;
	open;
	onRevoked;
	log;
	now;
	randomToken;
	leaseTtlMs;
	renewMs;
	mismatchBackoffMs;
	unknownBaseMs;
	unknownMaxMs;
	ownManifest;
	identification;
	ownHidKeys;
	directory;
	coordinationBroken;
	manual;
	claims = /* @__PURE__ */ new Map();
	leases = /* @__PURE__ */ new Map();
	presentPaths = /* @__PURE__ */ new Set();
	/** next renewal due in the injected/business clock for the current leases */
	negative = /* @__PURE__ */ new Map();
	negativeDetail = /* @__PURE__ */ new Map();
	inFlight = /* @__PURE__ */ new Map();
	diagnostics = /* @__PURE__ */ new Map();
	renewing = /* @__PURE__ */ new Set();
	configErrors = [];
	renewTimer = null;
	renewTasks = /* @__PURE__ */ new Set();
	disposed = false;
	manualWarningLogged = false;
	constructor(options) {
		this.moduleId = options.moduleId;
		this.adapter = options.adapter;
		this.open = options.open;
		this.onRevoked = options.onRevoked;
		this.log = options.log ?? (() => {});
		this.now = options.now ?? (() => Date.now());
		this.randomToken = options.randomToken ?? (() => (0, node_crypto.randomBytes)(16).toString("hex"));
		this.leaseTtlMs = options.leaseTtlMs ?? 5e3;
		this.renewMs = options.renewMs ?? 2e3;
		this.mismatchBackoffMs = options.mismatchBackoffMs ?? 3e4;
		this.unknownBaseMs = options.unknownBackoffBaseMs ?? 2e3;
		this.unknownMaxMs = options.unknownBackoffMaxMs ?? 3e4;
		this.ownHidKeys = [...new Set(options.ownHidKeys.map((k) => normalizeHidKeyText(k)).filter((k) => Boolean(k)))].sort();
		this.identification = parseDeviceIdentification(options.identification, this.ownHidKeys);
		this.ownManifest = {
			id: this.moduleId,
			hidKeys: this.ownHidKeys,
			...options.identification !== void 0 ? { identification: options.identification } : {}
		};
		if (!this.identification.valid) for (const message of this.identification.errors) this.configErrors.push(message);
		else if (this.identification.scheme !== this.adapter.scheme) this.configErrors.push(`identification.scheme ${this.identification.scheme} is not supported by adapter ${this.adapter.scheme}`);
		else for (const [key, tokens] of Object.entries(this.identification.claims)) for (const token of tokens) {
			const error = this.adapter.validateClaim(token, key);
			if (error) this.configErrors.push(`claims ${key}: ${error}`);
		}
		const env = processEnv();
		const explicit = options.directory;
		const envDir = env[COORDINATION_ENV_DIR];
		const envModule = env[COORDINATION_ENV_MODULE];
		if (explicit === null) {
			this.directory = null;
			this.coordinationBroken = false;
		} else if (typeof explicit === "string" && explicit.trim()) {
			this.directory = explicit.trim();
			this.coordinationBroken = false;
		} else if (typeof envDir === "string" && envDir.trim()) {
			this.directory = envDir.trim();
			this.coordinationBroken = false;
		} else {
			this.directory = null;
			this.coordinationBroken = Boolean(envModule);
		}
		this.manual = this.directory === null && !this.coordinationBroken;
		if (envModule && envModule !== this.moduleId) this.configErrors.push(`coordination env names module ${envModule}, process is ${this.moduleId}`);
	}
	get configurationErrors() {
		return this.configErrors;
	}
	get isManualUnprotected() {
		return this.manual;
	}
	/** Contracts checked by formal tests and reusable diagnostics. */
	describeConfiguration() {
		return {
			scheme: this.identification.scheme,
			moduleId: this.moduleId,
			declaredClaims: Object.keys(this.identification.claims).length,
			mode: this.manual ? "manual-unprotected" : this.coordinationBroken || this.directory === null ? "unavailable" : "coordinated"
		};
	}
	diagnosticsSnapshot() {
		return [...this.diagnostics.values()].map((entry) => ({
			...entry,
			...entry.detail ? { detail: { ...entry.detail } } : {},
			...entry.lease ? { lease: { ...entry.lease } } : {}
		}));
	}
	record(diagnostic) {
		this.diagnostics.set(diagnostic.path, diagnostic);
	}
	reject(candidate, code, reason, extra = {}, diagnostic = {}) {
		const at = this.now();
		const result = {
			status: "rejected",
			path: candidate.iface.path,
			hidKey: candidate.hidKey,
			code,
			reason,
			...extra
		};
		this.record({
			path: candidate.iface.path,
			hidKey: candidate.hidKey,
			at,
			outcome: "rejected",
			code,
			reason,
			coordination: this.manual ? "manual-unprotected" : this.coordinationBroken || this.directory === null ? "unavailable" : "lease",
			...extra.expected !== void 0 ? { expected: extra.expected } : {},
			...extra.observed !== void 0 ? { observed: extra.observed } : {},
			...diagnostic
		});
		return result;
	}
	/**
	* Evaluate one enumerated candidate. The caller keeps passing the same
	* candidate while it remains enumerated; an unchanged verified/fallback claim
	* returns `existing` without any HID traffic. A changed fingerprint revokes the
	* old claim first (caller must have closed its old device and called release).
	*/
	async evaluate(candidate, options = {}) {
		const path = candidate.iface.path;
		const running = this.inFlight.get(path);
		if (running) {
			const prior = await running;
			if (prior.status === "claimed") return {
				status: "existing",
				claim: prior.claim
			};
			if (prior.status === "existing") return prior;
			return {
				...prior,
				code: prior.code === "disposed" ? "disposed" : "in-flight",
				reason: prior.reason
			};
		}
		const priorClaim = this.claims.get(path);
		if (priorClaim && priorClaim.claim.fingerprint === candidate.fingerprint && priorClaim.claim.hidKey === candidate.hidKey) {
			const at = this.now();
			this.record({
				path,
				hidKey: candidate.hidKey,
				at,
				outcome: priorClaim.claim.verification === "verified" ? "existing" : "existing",
				reason: "claimed-reused",
				expected: priorClaim.claim.expected,
				observed: priorClaim.claim.observed,
				coordination: this.manual ? "manual-unprotected" : priorClaim.claim.verification === "fallback" ? "policy+lease" : "lease",
				policyGeneration: priorClaim.claim.policyGeneration,
				lease: priorClaim.claim.verification === "manual-unverified" ? { held: false } : {
					held: true,
					expiresAt: this.leases.get(path)?.expiresAt
				}
			});
			return {
				status: "existing",
				claim: priorClaim.claim
			};
		}
		if (priorClaim) await this.revoke(path, "identity-signature-changed");
		this.presentPaths.add(path);
		const started = this.evaluateFresh(candidate, Boolean(options.force)).finally(() => {
			this.inFlight.delete(path);
		});
		this.inFlight.set(path, started);
		return started;
	}
	async evaluateFresh(candidate, force) {
		const path = candidate.iface.path;
		const hidKey = candidate.hidKey;
		if (this.disposed) return this.reject(candidate, "disposed", "coordinator-disposed");
		const baseDiag = { policyGeneration: null };
		if (this.configErrors.length > 0 || !this.identification.valid) {
			const reason = this.configErrors.join("; ") || "identification-not-configured";
			const key = "config-error-log";
			if (!this.diagnostics.has(key)) {
				this.record({
					path: key,
					hidKey: "",
					at: this.now(),
					outcome: "rejected",
					code: "configuration-error",
					reason
				});
				this.log(`identity configuration error (${this.moduleId}): ${reason}`);
			}
			return this.reject(candidate, "configuration-error", reason, {
				expected: null,
				observed: null
			}, baseDiag);
		}
		const expectedTokens = this.identification.claims[hidKey];
		if (!Array.isArray(expectedTokens) || expectedTokens.length === 0) return this.reject(candidate, "configuration-error", `no-claim-for-${hidKey}`, {
			expected: null,
			observed: null
		}, baseDiag);
		const expected = expectedTokens.length === 1 ? expectedTokens[0] : expectedTokens.join(",");
		const ownKey = normalizeHidKeyText(hidKey);
		if (!ownKey || !this.ownHidKeys.includes(ownKey)) return this.reject(candidate, "configuration-error", "hid-key-not-in-own-filters", {
			expected,
			observed: null
		}, baseDiag);
		if (this.coordinationBroken) return this.reject(candidate, "coordination-unavailable", "coordination-environment-incomplete-or-mismatched", {
			expected,
			observed: null
		}, {
			...baseDiag,
			coordination: "unavailable"
		});
		if (this.manual && !this.manualWarningLogged) {
			this.manualWarningLogged = true;
			this.log("Single-process manual mode: no cross-process coordination lease/policy protection for this host.");
		}
		const negative = this.negative.get(path);
		if (!force && negative) {
			if (negative.until > this.now()) return this.reject(candidate, "negative-cache", `${negative.code}-backoff`, {
				expected,
				observed: null,
				cached: true,
				retryAt: negative.until
			}, {
				...baseDiag,
				...this.negativeDetail.get(path) ? { detail: this.negativeDetail.get(path) } : {}
			});
		}
		let lease = null;
		if (this.directory !== null) {
			const acquired = await this.acquireLease(path);
			if (!acquired.ok) return this.reject(candidate, acquired.busy ? "lease-busy" : "coordination-unavailable", acquired.reason, {
				expected,
				observed: null
			}, {
				...baseDiag,
				coordination: acquired.busy ? "lease" : "unavailable"
			});
			lease = { token: acquired.token };
			if (this.disposed) {
				await this.releaseLease(path, acquired.token);
				return this.reject(candidate, "disposed", "coordinator-disposed", {
					expected,
					observed: null
				}, baseDiag);
			}
		}
		let connection = null;
		const leaseHeld = () => lease ? { lease: {
			held: true,
			expiresAt: this.now() + this.leaseTtlMs
		} } : {};
		const giveUpLease = async () => {
			if (lease) {
				const token = lease.token;
				lease = null;
				this.leases.delete(path);
				await this.releaseLease(path, token);
			}
		};
		try {
			try {
				connection = await this.open(candidate.iface);
			} catch (error) {
				await giveUpLease();
				return this.reject(candidate, "open-failed", errorText(error), {
					expected,
					observed: null
				}, {
					...baseDiag,
					...lease ? leaseHeld() : {}
				});
			}
			if (this.disposed) {
				connection.close();
				await giveUpLease();
				return this.reject(candidate, "disposed", "coordinator-disposed", {
					expected,
					observed: null
				}, baseDiag);
			}
			let observation;
			try {
				observation = await this.adapter.observe(connection, {
					iface: candidate.iface,
					hidKey,
					channel: candidate.channel,
					token: expectedTokens[0]
				});
			} catch (error) {
				observation = {
					observed: null,
					reason: "adapter-exception",
					detail: { message: errorText(error) }
				};
			}
			if (this.disposed) {
				connection.close();
				connection = null;
				await giveUpLease();
				return this.reject(candidate, "disposed", "coordinator-disposed", {
					expected,
					observed: null
				}, baseDiag);
			}
			const meta = {
				...baseDiag,
				...observation.rawHex ? { detail: {
					rawHex: observation.rawHex,
					...observation.detail ?? {}
				} } : observation.detail ? { detail: observation.detail } : {},
				...leaseHeld()
			};
			if (observation.observed !== null) {
				if (!expectedTokens.includes(observation.observed)) {
					connection.close();
					connection = null;
					await giveUpLease();
					this.setNegative(path, "mismatch", 1, expected, observation);
					return this.reject(candidate, "mismatch", "identity-mismatch", {
						expected,
						observed: observation.observed
					}, {
						...meta,
						lease: { held: false }
					});
				}
				if (lease) {
					this.leases.set(path, {
						token: lease.token,
						file: this.leaseFile(path),
						expiresAt: this.now() + this.leaseTtlMs
					});
					lease = null;
				}
				const claim = {
					path,
					moduleId: this.moduleId,
					hidKey: ownKey,
					scheme: this.adapter.scheme,
					fingerprint: candidate.fingerprint,
					expected: observation.observed,
					observed: observation.observed,
					verification: "verified",
					reason: "identity-matched",
					policyGeneration: null,
					claimedAt: this.now()
				};
				this.claims.set(path, {
					claim,
					connection
				});
				this.negative.delete(path);
				this.negativeDetail.delete(path);
				this.ensureRenewTimer();
				this.record({
					path,
					hidKey,
					at: this.now(),
					outcome: "verified",
					reason: "identity-matched",
					expected,
					observed: observation.observed,
					coordination: this.manual ? "manual-unprotected" : "lease",
					...this.manual ? {} : { lease: {
						held: true,
						expiresAt: this.now() + this.leaseTtlMs
					} },
					policyGeneration: null,
					...meta.detail ? { detail: meta.detail } : {}
				});
				this.log(`identity verified: ${this.moduleId} ${ownKey} ${candidate.channel ?? ""} -> ${observation.observed}${this.manual ? " (manual, no lease)" : ""}`);
				return {
					status: "claimed",
					claim,
					connection
				};
			}
			connection.close();
			connection = null;
			const unknownReason = observation.reason ?? "unknown";
			let verification = null;
			let policyGeneration = null;
			if (this.manual) verification = "manual-unverified";
			else {
				const policy = await this.readPolicy();
				if (policy !== null && policyMatchesManifestModule(policy, this.ownManifest) && isSoleEnabledModuleForHidKey(policy, this.moduleId, ownKey)) {
					verification = "fallback";
					policyGeneration = policy.generation;
				}
			}
			if (verification === null) {
				await giveUpLease();
				const count = (this.presentPaths.has(path) ? this.negative.get(path)?.failures ?? 0 : 0) + 1;
				this.setNegative(path, "unknown", count, expected, observation);
				return this.reject(candidate, "unknown-no-fallback", `unverified:${unknownReason}:not-qualified-or-policy-invalid`, {
					expected,
					observed: null
				}, {
					...meta,
					lease: { held: false }
				});
			}
			if (!this.manual && this.disposed) {
				await giveUpLease();
				return this.reject(candidate, "disposed", "coordinator-disposed", {
					expected,
					observed: null
				}, baseDiag);
			}
			try {
				connection = await this.open(candidate.iface);
			} catch (error) {
				await giveUpLease();
				return this.reject(candidate, "open-failed", `fallback-open-failed:${errorText(error)}`, {
					expected,
					observed: null
				}, {
					...meta,
					...this.manual ? { coordination: "manual-unprotected" } : {}
				});
			}
			if (lease) {
				this.leases.set(path, {
					token: lease.token,
					file: this.leaseFile(path),
					expiresAt: this.now() + this.leaseTtlMs
				});
				lease = null;
			}
			const claim = {
				path,
				moduleId: this.moduleId,
				hidKey: ownKey,
				scheme: this.adapter.scheme,
				fingerprint: candidate.fingerprint,
				expected: expectedTokens.length === 1 ? expectedTokens[0] : expectedTokens.join(","),
				observed: observation.observed ?? "",
				verification,
				reason: `${verification === "fallback" ? "sole-enabled-module" : "manual-single-process"}-unverified:${unknownReason}`,
				policyGeneration,
				claimedAt: this.now()
			};
			this.claims.set(path, {
				claim,
				connection
			});
			if (!this.manual) this.ensureRenewTimer();
			this.record({
				path,
				hidKey,
				at: this.now(),
				outcome: "fallback",
				reason: claim.reason,
				expected,
				observed: null,
				coordination: this.manual ? "manual-unprotected" : "policy+lease",
				policyGeneration,
				...this.manual ? {} : { lease: {
					held: true,
					expiresAt: this.now() + this.leaseTtlMs
				} },
				...meta.detail ? { detail: meta.detail } : {}
			});
			this.log(`identity unknown (${unknownReason}); ${this.manual ? "single-process unprotected" : "sole enabled module"} fallback: ${this.moduleId} ${ownKey}`);
			return {
				status: "claimed",
				claim,
				connection
			};
		} catch (error) {
			if (connection) try {
				connection.close();
			} catch {}
			await giveUpLease().catch(() => {});
			return this.reject(candidate, "open-failed", `identity-probe-error:${errorText(error)}`, {
				expected,
				observed: null
			}, baseDiag);
		}
	}
	/**
	* Remember the latest failure. Expiry only permits another probe: it never
	* erases the consecutive failure count, so unknown probes escalate 2s→4s→…30s.
	*/
	setNegative(path, code, failures, expected, observation) {
		const backoff = code === "mismatch" ? this.mismatchBackoffMs : Math.min(this.unknownMaxMs, this.unknownBaseMs * 2 ** Math.min(Math.max(failures, 1) - 1, 16));
		this.negative.set(path, {
			code,
			until: this.now() + backoff,
			failures
		});
		if (observation) {
			const previous = this.negativeDetail.get(path);
			this.negativeDetail.set(path, {
				...previous ?? {},
				expected: expected ?? null,
				observed: null,
				reason: observation.reason ?? code,
				...observation.rawHex ? { rawHex: observation.rawHex } : {}
			});
		}
	}
	leaseFile(path) {
		return (0, node_path.join)(this.directory, COORDINATION_LEASES_DIR, `${interfaceHash(path)}.json`);
	}
	async withLeaseLock(path, task) {
		const dir = (0, node_path.join)(this.directory, COORDINATION_LEASES_DIR);
		await (0, node_fs_promises.mkdir)(dir, { recursive: true });
		const lock = (0, node_path.join)(dir, `.${interfaceHash(path)}.lock`);
		const start = Date.now();
		let acquired = false;
		for (let attempt = 0; attempt < 140; attempt++) try {
			await (0, node_fs_promises.mkdir)(lock);
			acquired = true;
			break;
		} catch (error) {
			if (apiErrorCode(error) !== "EEXIST") throw error;
			try {
				const info = await (0, node_fs_promises.stat)(lock);
				if (Date.now() - info.mtimeMs > 2e3) await (0, node_fs_promises.rm)(lock, {
					recursive: true,
					force: true
				});
			} catch {}
			if (Date.now() - start > 4e3) throw new Error("coordination lock timeout");
			await delay(12);
		}
		if (!acquired) throw new Error("coordination lock unavailable");
		try {
			return await task();
		} finally {
			await (0, node_fs_promises.rm)(lock, {
				recursive: true,
				force: true
			}).catch(() => {});
		}
	}
	async readLease(file) {
		try {
			return JSON.parse(await (0, node_fs_promises.readFile)(file, "utf8"));
		} catch {
			return null;
		}
	}
	async writeLeaseFile(file, record) {
		const temp = `${file}.${this.randomToken()}.tmp`;
		await (0, node_fs_promises.writeFile)(temp, JSON.stringify(record), "utf8");
		try {
			await (0, node_fs_promises.rename)(temp, file);
		} catch (error) {
			await (0, node_fs_promises.unlink)(temp).catch(() => {});
			throw error;
		}
	}
	async acquireLease(path) {
		if (this.directory === null) return {
			ok: true,
			token: ""
		};
		try {
			return await this.withLeaseLock(path, async () => {
				const file = this.leaseFile(path);
				const existing = await this.readLease(file);
				const now = this.now();
				if (existing && typeof existing.token === "string" && typeof existing.expiresAt === "number" && existing.expiresAt > now) {
					const own = this.leases.get(path);
					if (own && own.token === existing.token) return {
						ok: true,
						token: own.token
					};
					return {
						ok: false,
						busy: true,
						reason: `interface-leased-by-${typeof existing.moduleId === "string" ? existing.moduleId : "other"}`
					};
				}
				const token = this.randomToken();
				const record = {
					version: 1,
					token,
					pid: currentPid(),
					moduleId: this.moduleId,
					expiresAt: now + this.leaseTtlMs
				};
				await this.writeLeaseFile(file, record);
				return {
					ok: true,
					token
				};
			});
		} catch (error) {
			return {
				ok: false,
				busy: false,
				reason: `lease-write-failed:${errorText(error)}`
			};
		}
	}
	async releaseLease(path, token) {
		if (this.directory === null || !token) return;
		const own = this.leases.get(path);
		if (own && own.token === token) this.leases.delete(path);
		try {
			await this.withLeaseLock(path, async () => {
				const file = this.leaseFile(path);
				const existing = await this.readLease(file);
				if (existing && existing.token === token) await (0, node_fs_promises.unlink)(file).catch(() => {});
			});
		} catch {}
	}
	/** Renew every held lease. Any loss of ownership revokes the claim and closes its connection. */
	async renewAll() {
		if (this.disposed) return;
		for (const [path, held] of [...this.leases.entries()]) {
			if (this.renewing.has(path) || this.directory === null) continue;
			this.renewing.add(path);
			const task = (async () => {
				try {
					if (!await this.withLeaseLock(path, async () => {
						const file = held.file;
						const existing = await this.readLease(file);
						if (!existing || existing.token !== held.token || existing.moduleId !== this.moduleId) return false;
						const now = this.now();
						if (typeof existing.expiresAt !== "number" || existing.expiresAt <= now) return false;
						try {
							await this.writeLeaseFile(file, {
								version: 1,
								token: held.token,
								pid: currentPid(),
								moduleId: this.moduleId,
								expiresAt: now + this.leaseTtlMs
							});
						} catch {
							return false;
						}
						held.expiresAt = now + this.leaseTtlMs;
						return true;
					})) await this.revoke(path, "lease-renewal-failed");
				} catch (error) {
					await this.revoke(path, `lease-renewal-failed:${errorText(error)}`);
				} finally {
					this.renewing.delete(path);
				}
			})();
			this.renewTasks.add(task);
			try {
				await task;
			} finally {
				this.renewTasks.delete(task);
			}
		}
	}
	ensureRenewTimer() {
		if (this.renewTimer || this.disposed || this.directory === null) return;
		this.renewTimer = setInterval(() => {
			this.renewAll();
		}, this.renewMs);
		this.renewTimer.unref?.();
	}
	async revoke(path, reason) {
		const entry = this.claims.get(path);
		if (!entry) return;
		const { claim } = entry;
		if (this.disposed || claim.verification === "verified" && reason.startsWith("policy")) return;
		this.claims.delete(path);
		const held = this.leases.get(path);
		if (held) this.leases.delete(path);
		try {
			entry.connection.close();
		} catch {}
		if (held) await this.releaseLease(path, held.token);
		if (reason !== "identity-signature-changed") {
			const failures = (this.negative.get(path)?.failures ?? 0) + 1;
			this.setNegative(path, "unknown", failures, claim.expected);
		}
		if (claim.verification !== "manual-unverified") this.record({
			path,
			hidKey: claim.hidKey,
			at: this.now(),
			outcome: "rejected",
			code: "unknown-no-fallback",
			reason: `revoked:${reason}`,
			expected: claim.expected,
			observed: null,
			policyGeneration: claim.policyGeneration,
			coordination: claim.verification === "fallback" ? "policy+lease" : "lease",
			lease: { held: false }
		});
		this.log(`identity claim revoked (${reason}): ${this.moduleId} ${claim.hidKey}`);
		try {
			this.onRevoked?.(claim, reason);
		} catch {}
	}
	async readPolicy() {
		if (this.directory === null) return null;
		try {
			return parseCoordinationPolicy(JSON.parse(await (0, node_fs_promises.readFile)((0, node_path.join)(this.directory, COORDINATION_POLICY_FILE), "utf8")));
		} catch {
			return null;
		}
	}
	/** Recheck fallback qualification on every poll; verified claims never revoke because of policy. */
	async reviewFallbacks() {
		const policy = await this.readPolicy();
		for (const [path, entry] of [...this.claims.entries()]) {
			if (entry.claim.verification !== "fallback") continue;
			if (!(policy !== null && policyMatchesManifestModule(policy, this.ownManifest) && isSoleEnabledModuleForHidKey(policy, this.moduleId, entry.claim.hidKey))) await this.revoke(path, policy === null ? "policy-unavailable" : "policy-competition-or-stale");
		}
	}
	/**
	* Re-check policy-backed claims. G5Host calls this each poll cycle even when
	* enumeration is unchanged, so lost fallback eligibility releases interface
	* and device without waiting for the next probe.
	*/
	async maintain() {
		if (this.disposed || this.directory === null) return;
		if ([...this.leases.values()].some((held) => held.expiresAt <= this.now())) await this.renewAll();
		await this.reviewFallbacks();
	}
	/** Owner removed a device: drop the runtime claim and its lease (owner closed the connection).
	* `close` is for a caller that has not yet taken ownership of a claimed connection. */
	async release(path, options = {}) {
		const entry = this.claims.get(path);
		this.claims.delete(path);
		if (options.close && entry) try {
			entry.connection.close();
		} catch {}
		this.negative.delete(path);
		this.presentPaths.delete(path);
		const held = this.leases.get(path);
		if (held) await this.releaseLease(path, held.token);
		if (this.leases.size === 0 && this.renewTimer) {
			clearInterval(this.renewTimer);
			this.renewTimer = null;
		}
	}
	/** Forget negative caches and diagnostics for interfaces that vanished. Claims are released by their owner after closing. */
	prune(activePaths) {
		const active = new Set(activePaths);
		this.presentPaths = new Set(active);
		for (const path of [...this.negative.keys()]) if (!active.has(path)) {
			this.negative.delete(path);
			this.negativeDetail.delete(path);
		}
		if (this.disposed) return;
	}
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		if (this.renewTimer) {
			clearInterval(this.renewTimer);
			this.renewTimer = null;
		}
		await Promise.allSettled([...this.inFlight.values()]);
		await Promise.allSettled([...this.renewTasks]);
		for (const [path, entry] of [...this.claims.entries()]) {
			this.claims.delete(path);
			if (entry.connection) try {
				entry.connection.close();
			} catch {}
		}
		await Promise.all([...this.leases.entries()].map(([path, held]) => this.releaseLease(path, held.token)));
		this.leases.clear();
		this.presentPaths.clear();
	}
};
// module-src/kit/node/hid-native.ts
var hid_native_exports = /* @__PURE__ */ __exportAll({
	HidConnection: () => HidConnection,
	enumerateHidInterfaces: () => enumerateHidInterfaces,
	hidIdentityHash: () => hidIdentityHash,
	pathWithPrefix: () => pathWithPrefix
});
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
var TWOINHUB_OVERLAPPED = koffi.struct("TWOINHUB_OVERLAPPED", {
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
var GetLastError = kernel.func("uint32 __stdcall GetLastError()");
var CreateEventW = kernel.func("void * __stdcall CreateEventW(void *lpEventAttributes, bool bManualReset, bool bInitialState, str16 lpName)");
var WaitForSingleObject = kernel.func("uint32 __stdcall WaitForSingleObject(void *hHandle, uint32 dwMilliseconds)");
var WriteFile = kernel.func("bool __stdcall WriteFile(void *hFile, uint8 *lpBuffer, uint32 nNumberOfBytesToWrite, _Out_ uint32 *lpNumberOfBytesWritten, void *lpOverlapped)");
var ReadFile = kernel.func("bool __stdcall ReadFile(void *hFile, _Inout_ uint8 *lpBuffer, uint32 nNumberOfBytesToRead, _Out_ uint32 *lpNumberOfBytesRead, void *lpOverlapped)");
var GetOverlappedResult = kernel.func("bool __stdcall GetOverlappedResult(void *hFile, void *lpOverlapped, _Out_ uint32 *lpNumberOfBytesTransferred, bool bWait)");
var CancelIoEx = kernel.func("bool __stdcall CancelIoEx(void *hFile, void *lpOverlapped)");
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
		return koffi.address(handle) === INVALID_HANDLE;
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
			overlapped = koffi.alloc(TWOINHUB_OVERLAPPED, 1);
			target = koffi.alloc("uint8", buffer.length);
			koffi.encode(target, koffi.array("uint8", buffer.length), Array.from(buffer));
			koffi.encode(overlapped, TWOINHUB_OVERLAPPED, {
				Internal: 0,
				InternalHigh: 0,
				Offset: 0,
				OffsetHigh: 0,
				hEvent: koffi.address(eventHandle)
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
			if (target !== void 0) koffi.free(target);
			if (overlapped !== void 0) koffi.free(overlapped);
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
			overlapped = koffi.alloc(TWOINHUB_OVERLAPPED, 1);
			target = koffi.alloc("uint8", buffer.length);
			koffi.encode(overlapped, TWOINHUB_OVERLAPPED, {
				Internal: 0,
				InternalHigh: 0,
				Offset: 0,
				OffsetHigh: 0,
				hEvent: koffi.address(eventHandle)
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
			if (count > 0) buffer.set(koffi.decode(target, "uint8", count));
			return count;
		} finally {
			if (pending) {
				CancelIoEx(handle, overlapped);
				GetOverlappedResult(handle, overlapped, transferred, true);
			}
			if (target !== void 0) koffi.free(target);
			if (overlapped !== void 0) koffi.free(overlapped);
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
function hidIdentityHash(identity) {
	return (0, node_crypto.createHash)("sha256").update(identity, "utf8").digest("hex").slice(0, 12).toUpperCase();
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
var modifierBits = {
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
var modifierUsages = {
	LCtrl: 224,
	Ctrl: 224,
	左Ctrl: 224,
	LShift: 225,
	Shift: 225,
	左Shift: 225,
	LAlt: 226,
	Alt: 226,
	左Alt: 226,
	LWin: 227,
	Win: 227,
	左Win: 227,
	RCtrl: 228,
	右Ctrl: 228,
	RShift: 229,
	右Shift: 229,
	RAlt: 230,
	右Alt: 230,
	RWin: 231,
	右Win: 231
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
var legacyAssignAliases = {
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
function tryUsage(label) {
	if (!label) return null;
	return usageMap[label.trim()] ?? null;
}
function tryModifierBits(label) {
	if (!label) return null;
	return modifierBits[label.trim()] ?? null;
}
function tryAssignCode(target) {
	if (!target) return null;
	if (target in assignCodes) return assignCodes[target];
	const canonical = legacyAssignAliases[target];
	return canonical && canonical in assignCodes ? assignCodes[canonical] : null;
}
function tryMacroSlot(target) {
	if (!target || target.length < 2 || target[0] !== "M") return null;
	const n = Number.parseInt(target.slice(1), 10);
	return Number.isInteger(n) && n >= 1 && n <= 15 ? n : null;
}
function tryMouseUsage(key) {
	switch ((key ?? "").trim()) {
		case "鼠标左键":
		case "左键": return 1;
		case "鼠标右键":
		case "右键": return 2;
		case "鼠标中键":
		case "中键": return 3;
		case "后退": return 4;
		case "前进": return 5;
		default: return null;
	}
}
/** Macro step key name -> HID usage (modifiers map to 0xE0..0xE7). */
function tryMacroUsage(key) {
	if (!key || !key.trim()) return null;
	let k = key.trim();
	const mod = modifierUsages[k];
	if (mod !== void 0) return mod;
	const direct = tryUsage(k);
	if (direct !== null) return direct;
	if (/^D\d$/i.test(k)) k = k.slice(1);
	if (/^NumPad/i.test(k) && k.length > 6) {
		const tail = k.slice(6);
		k = /^[0-9]$/.test(tail) ? `Num${tail}` : {
			Add: "Num +",
			Subtract: "Num -",
			Multiply: "Num *",
			Divide: "Num /",
			Decimal: "Num ."
		}[tail] ?? k;
	}
	return tryUsage(k);
}
function str$1(obj, name) {
	const v = obj[name];
	return typeof v === "string" ? v : null;
}
function int$1(obj, name, fallback) {
	const v = obj[name];
	return typeof v === "number" && Number.isInteger(v) ? v : fallback;
}
function bool$1(obj, name, fallback) {
	const v = obj[name];
	return typeof v === "boolean" ? v : fallback;
}
/** Build the fixed 16-entry macro table [IDLE, M1..M15] from JS macro slots. */
function buildMacroTable(macros) {
	const table = [{
		name: "IDLE",
		steps: []
	}];
	const items = Array.isArray(macros) ? macros.slice(0, 15) : [];
	for (let i = 0; i < 15; i++) {
		let id = `M${i + 1}`;
		const steps = [];
		const item = i < items.length ? asObject(items[i]) : null;
		if (item) {
			const custom = str$1(item, "name");
			const name = custom && custom.trim() ? custom : str$1(item, "id");
			if (name && name.trim()) id = name;
			const entries = Array.isArray(item.entries) ? item.entries : [];
			if (entries.length > 0) {
				let ok = true;
				const collected = [];
				for (const rawEntry of entries) {
					const e = asObject(rawEntry);
					if (!e) continue;
					const key = str$1(e, "key");
					const isMouse = bool$1(e, "isMouse", false);
					const isDown = bool$1(e, "isDown", true);
					const delay = Math.max(0, Math.min(6e4, int$1(e, "delayMs", 0)));
					if (isMouse) {
						const usage = tryMouseUsage(key);
						if (usage === null) {
							ok = false;
							break;
						}
						collected.push({
							usage,
							down: isDown,
							delayMs: delay,
							mouse: true
						});
						continue;
					}
					const usage = tryMacroUsage(key);
					if (usage === null) {
						ok = false;
						break;
					}
					collected.push({
						usage,
						down: isDown,
						delayMs: delay,
						mouse: false
					});
				}
				if (ok && collected.some((x) => x.down)) steps.push(...collected);
				if (steps.length > 0 && steps[steps.length - 1].down) {
					const last = steps[steps.length - 1];
					steps.push({
						usage: last.usage,
						down: false,
						delayMs: 0,
						mouse: last.mouse
					});
				}
			}
		}
		table.push({
			name: id,
			steps
		});
	}
	return table;
}
/** M1..M15 中非空宏的 0-based 紧凑下标（设备 0x05 只写非空宏）。 */
function compactMacroIndex(nonEmptyMacros, macroSlot) {
	let index = 0;
	for (let s = 1; s < macroSlot; s++) if (nonEmptyMacros.has(s)) index++;
	return index;
}
/** Bindings array -> slot -> code map (same rules as KeymapCodes.BuildSlotCodes). */
function buildSlotCodes(bindings, mapping, skipped, nonEmptyMacros, emptyMacroSkipped) {
	const slotMap = /* @__PURE__ */ new Map();
	if (!Array.isArray(bindings)) return slotMap;
	for (const rawItem of bindings) {
		const item = asObject(rawItem);
		if (!item) continue;
		const keyLabel = str$1(item, "keyLabel");
		const target = str$1(item, "target");
		if (!keyLabel || !keyLabel.trim() || !target || !target.trim()) continue;
		let slot;
		const usage = tryUsage(keyLabel);
		if (usage !== null) slot = mapping.findSlot(usage);
		else {
			const bits = tryModifierBits(keyLabel);
			if (bits === null) {
				skipped.push(keyLabel);
				continue;
			}
			slot = mapping.findModifierSlot(bits);
		}
		if (slot < 0) {
			skipped.push(keyLabel);
			continue;
		}
		let code;
		if (target === "FN") code = 0xd000000;
		else if (target === "FN2") code = 0xd010000;
		else {
			const macroSlot = tryMacroSlot(target);
			if (macroSlot !== null) {
				if (nonEmptyMacros && !nonEmptyMacros.has(macroSlot)) {
					emptyMacroSkipped?.push(keyLabel);
					continue;
				}
				let playMode = int$1(item, "playMode", 1);
				if (playMode !== 1 && playMode !== 2 && playMode !== 4) playMode = 1;
				const count = Math.max(1, Math.min(255, int$1(item, "count", 1)));
				const index = nonEmptyMacros ? compactMacroIndex(nonEmptyMacros, macroSlot) : macroSlot - 1;
				code = (3 << 24 | (playMode & 255) << 16 | count << 8 | index & 255) >>> 0;
			} else {
				const special = tryAssignCode(target);
				if (special !== null) code = special >>> 0;
				else {
					const targetBits = tryModifierBits(target);
					if (targetBits !== null) code = targetBits << 16 >>> 0;
					else {
						const toUsage = tryUsage(target);
						if (toUsage !== null) code = toUsage;
						else {
							skipped.push(`${keyLabel}→${target}`);
							continue;
						}
					}
				}
			}
		}
		slotMap.set(slot, code);
	}
	return slotMap;
}
function buildResetSlots(resetKeys, layer, mapping) {
	const slots = /* @__PURE__ */ new Map();
	if (!Array.isArray(resetKeys)) return slots;
	for (const item of resetKeys) {
		if (typeof item !== "string" || !item.trim()) continue;
		const keyLabel = item;
		let slot;
		const usage = tryUsage(keyLabel);
		if (usage !== null) slot = mapping.findSlot(usage);
		else {
			const bits = tryModifierBits(keyLabel);
			if (bits === null) continue;
			slot = mapping.findModifierSlot(bits);
		}
		if (slot < 0) continue;
		slots.set(slot, mapping.getDefaultSlotCode(layer, slot));
	}
	return slots;
}
function decodeCode(code) {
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
function slotKeyLabels(mapping) {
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
function decodeTable(layer, table, mapping) {
	const labels = slotKeyLabels(mapping);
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
		const decoded = decodeCode(code);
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
function asObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
/** Budget colours from lit key count: payload ~= litKeys + 4 * colours. */
function adaptivePaletteSize(litKeys, configuredMax) {
	if (configuredMax <= 0) return 0;
	const max = Math.max(1, Math.min(32, configuredMax));
	const budget = Math.floor((132 - Math.max(0, litKeys)) / 4);
	return Math.max(Math.min(4, max), Math.min(budget, max));
}
function toSwatch(key, color) {
	const r = color.r / 255;
	const g = color.g / 255;
	const b = color.b / 255;
	const max = Math.max(r, g, b);
	const delta = max - Math.min(r, g, b);
	let h = 0;
	if (delta > 1e-4) {
		if (max === r) h = ((g - b) / delta + (g < b ? 6 : 0)) / 6;
		else if (max === g) h = ((b - r) / delta + 2) / 6;
		else h = ((r - g) / delta + 4) / 6;
	}
	const s = max <= 1e-4 ? 0 : delta / max;
	return {
		key,
		color,
		h,
		s,
		v: max
	};
}
function distance(a, b) {
	let dh = Math.abs(a.h - b.h);
	if (dh > .5) dh = 1 - dh;
	const chroma = Math.min(a.s, b.s);
	const hueCost = dh * (1.55 * chroma);
	const satCost = Math.abs(a.s - b.s) * .55;
	const valCost = Math.abs(a.v - b.v) * 1.25;
	return hueCost + satCost + valCost;
}
function pickSeed(pixels) {
	let best = pixels[0];
	let bestScore = -1;
	for (const p of pixels) {
		const score = p.v * (.35 + .65 * p.s);
		if (score > bestScore) {
			bestScore = score;
			best = p;
		}
	}
	return best;
}
/** Quantize lit colours to at most `maxColors` real pixel colours (0 = disabled). */
function quantize(colors, maxColors) {
	const pixels = [];
	for (const [key, color] of colorEntries(colors)) {
		if (isBlack(color)) continue;
		pixels.push(toSwatch(key, color));
	}
	const result = /* @__PURE__ */ new Map();
	if (pixels.length === 0) return result;
	const distinct = /* @__PURE__ */ new Set();
	for (const p of pixels) distinct.add(`${p.color.r},${p.color.g},${p.color.b}`);
	if (maxColors <= 0 || distinct.size <= maxColors) {
		for (const p of pixels) result.set(p.key, p.color);
		return result;
	}
	const limit = Math.min(maxColors, pixels.length);
	const centers = [pickSeed(pixels)];
	while (centers.length < limit) {
		let best = null;
		let bestDistance = -1;
		for (const p of pixels) {
			let min = Number.MAX_VALUE;
			for (const c of centers) {
				const d = distance(p, c);
				if (d < min) min = d;
			}
			if (min > bestDistance) {
				bestDistance = min;
				best = p;
			}
		}
		if (!best || bestDistance < .06) break;
		centers.push(best);
	}
	const assignment = new Int32Array(pixels.length).fill(-1);
	for (let iteration = 0; iteration < 2; iteration++) {
		let changed = false;
		for (let i = 0; i < pixels.length; i++) {
			let nearest = 0;
			let best = Number.MAX_VALUE;
			for (let c = 0; c < centers.length; c++) {
				const d = distance(pixels[i], centers[c]);
				if (d < best) {
					best = d;
					nearest = c;
				}
			}
			if (assignment[i] !== nearest) {
				assignment[i] = nearest;
				changed = true;
			}
		}
		if (!changed && iteration > 0) break;
		for (let c = 0; c < centers.length; c++) {
			const members = [];
			for (let i = 0; i < pixels.length; i++) if (assignment[i] === c) members.push(i);
			if (members.length === 0) continue;
			if (members.length === 1) {
				centers[c] = pixels[members[0]];
				continue;
			}
			let bestMedoid = centers[c];
			let bestCost = Number.MAX_VALUE;
			for (const candidateIndex of members) {
				let cost = 0;
				for (const otherIndex of members) cost += distance(pixels[candidateIndex], pixels[otherIndex]);
				if (cost < bestCost) {
					bestCost = cost;
					bestMedoid = pixels[candidateIndex];
				}
			}
			centers[c] = bestMedoid;
		}
	}
	for (const p of pixels) {
		let bestColor = centers[0].color;
		let best = Number.MAX_VALUE;
		for (const c of centers) {
			const d = distance(p, c);
			if (d < best) {
				best = d;
				bestColor = c.color;
			}
		}
		result.set(p.key, bestColor);
	}
	return result;
}
function litColors(colors) {
	const lit = /* @__PURE__ */ new Map();
	for (const [key, color] of colors) if (!isBlack(color)) lit.set(key, color);
	return lit;
}
/**
* Full frame: send every lit key, plus black groups for explicitly black or
* previously-lit keys that turned off.
*/
function planFullFrame(colors, previous) {
	const lit = /* @__PURE__ */ new Map();
	const off = /* @__PURE__ */ new Set();
	for (const [key, color] of colors) if (isBlack(color)) off.add(key);
	else lit.set(key, color);
	if (previous) {
		for (const [key, color] of previous) if (!isBlack(color) && !lit.has(key)) off.add(key);
	}
	const groups = [];
	const offList = [...off].sort((a, b) => a - b);
	for (let i = 0; i < offList.length; i += 30) groups.push({
		color: {
			r: 0,
			g: 0,
			b: 0
		},
		keys: offList.slice(i, i + 30)
	});
	for (const g of groupByColor(lit)) groups.push(g);
	return {
		groups,
		lit
	};
}
/**
* Delta frame: only colours that changed since `previous`; keys that went dark
* get an explicit black group; previous === null behaves like a keyframe.
*/
function planFrame(colors, previous) {
	const lit = litColors(colors);
	const groups = [];
	const turnedOff = previous ? [...previous.entries()].filter(([key, color]) => !isBlack(color) && !lit.has(key)).map(([key]) => key).sort((a, b) => a - b) : [];
	for (let i = 0; i < turnedOff.length; i += 30) groups.push({
		color: {
			r: 0,
			g: 0,
			b: 0
		},
		keys: turnedOff.slice(i, i + 30)
	});
	const changed = /* @__PURE__ */ new Map();
	for (const [key, color] of lit) {
		const prev = previous?.get(key);
		if (!prev || !rgbEquals(prev, color)) changed.set(key, color);
	}
	for (const g of groupByColor(changed)) groups.push(g);
	return {
		groups,
		lit
	};
}
function groupByColor(colors) {
	const byColor = /* @__PURE__ */ new Map();
	for (const [key, color] of colors) {
		const id = `${color.r},${color.g},${color.b}`;
		let group = byColor.get(id);
		if (!group) {
			group = {
				color,
				keys: []
			};
			byColor.set(id, group);
		}
		group.keys.push(key);
	}
	for (const group of byColor.values()) group.keys.sort((a, b) => a - b);
	return [...byColor.values()].sort((a, b) => a.color.r - b.color.r || a.color.g - b.color.g || a.color.b - b.color.b || (a.keys[0] ?? 0) - (b.keys[0] ?? 0));
}
/**
* Encode planned groups as the 0x08 layer-1 payload `[R,G,B,count,led...]`,
* mirroring SinoWealthFrames.BuildColorGroupPayload:
*  - groups ordered by minimum key, keys ascending, split at 30 keys per group;
*  - if the byte count is an exact multiple of the 14-byte page size, append a
*    same-colour single-key group so the last page is never full (firmware
*    requires a trailing short page).
* Returns an empty payload when nothing needs sending (caller skips the HID write).
*/
function encodeWirelessGroups(groups) {
	const ordered = groups.map((group) => ({
		color: group.color,
		keys: group.keys.filter((k) => k >= 0 && k < 126).sort((a, b) => a - b)
	})).filter((group) => group.keys.length > 0).sort((a, b) => a.keys[0] - b.keys[0]);
	const records = [];
	let lastColor = null;
	let lastKey = null;
	for (const group of ordered) for (let off = 0; off < group.keys.length; off += 30) {
		const slice = group.keys.slice(off, off + 30);
		if (slice.length === 0) continue;
		lastColor = group.color;
		lastKey = slice[slice.length - 1];
		records.push(group.color.r & 255, group.color.g & 255, group.color.b & 255, slice.length & 255);
		for (const key of slice) records.push(key & 255);
	}
	if (records.length === 0) return Uint8Array.from(records);
	if (records.length % 14 === 0 && lastColor && lastKey !== null && records.length + 5 <= 199) records.push(lastColor.r & 255, lastColor.g & 255, lastColor.b & 255, 1, lastKey & 255);
	return Uint8Array.from(records);
}
/** Same-colour comparator for live gates (lit sets only, order independent). */
function sameColors(a, b) {
	if (a.size !== b.size) return false;
	for (const [key, color] of a) {
		const previous = b.get(key);
		if (!previous || !rgbEquals(previous, color)) return false;
	}
	return true;
}
// module-src/kit/node/sinowealth-g5-device.ts
/**
* One SinoWealth G5 keyboard (KS99 / Lingbao K98 · MK75 · K87 · K75).
*
* Shared by the generic G5 host and every G5-family module. Model parameters
* (VID/PID, LED count, key layout, Psd identity, macro buffer) come from the
* module's model JSON; only the IC2481 G5 protocol constants live in code.
*
* Occupancy notes (versus the old .NET KS99 Node backend):
*  - idle = only a 2 s wireless battery poll; no frame timers, no polling of
*    lights/config while nothing streams (all config I/O is command-driven);
*  - live frames go through StreamSink's per-device slot (one in-flight frame,
*    newer frames coalesce), and this device drops identical frames before any
*    HID traffic (wired: 520-byte feature frame; 2.4G: quantized 0x08 groups);
*  - wired 520-byte set-feature sends are serialized and only reset their
*    comparison cache after a config write (configVersion), never per frame;
*  - 2.4G frames are colour-quantized + palette/keyframe planned so a typical
*    effect needs a handful of 14-byte pages instead of 27+ pages;
*  - stop/dispose is idempotent; all timers/pumps/producers are torn down.
*/
/** Brightness scaling matching KS99 KeyboardLighting.ShowFrame (round(c * k)). */
function scaleColor(color, factor) {
	const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
	return {
		r: clamp(color.r * factor),
		g: clamp(color.g * factor),
		b: clamp(color.b * factor)
	};
}
/**
* KS99 设备实测（2026-12-25）：配置页亮度 0..4 四档（键位配置 Light=0,1,2,3,4）；
* K98 的 键位配置 是 Light=0..9（10 档），因此档位上限来自 model.meta.lightMax（默认 4）。
* 用 roundEven 对齐 旧版 Math.Round。
*/
function quantizeBrightness(percent, max = 4) {
	const p = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 100));
	const cap = Math.max(0, Math.trunc(max));
	return Math.max(0, Math.min(cap, roundEven(p / 100 * cap)));
}
/** KS99 legacy speed levels 0..4 from 0..100 (5 levels, banker's rounding). */
function quantizeSpeed(percent) {
	return Math.max(0, Math.min(4, roundEven(Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 50)) / 100 * 4)));
}
/** Model JSON stores USB IDs as either numbers (Lingbao) or "0x258A" strings (KS99). */
function normalizeG5ModelIds(model) {
	const id = (value) => {
		if (typeof value === "number") return value;
		if (typeof value === "string" && value.trim()) return Number(value.trim());
		return NaN;
	};
	return {
		...model,
		wiredVid: id(model.wiredVid),
		wiredPid: id(model.wiredPid),
		wirelessVid: id(model.wirelessVid),
		wirelessPid: id(model.wirelessPid)
	};
}
var VALID_EFFECT_IDS = /* @__PURE__ */ new Set([...[
	1,
	2,
	3,
	4,
	5,
	6,
	7,
	8,
	9,
	10,
	11,
	12,
	13,
	14,
	15,
	16,
	17,
	18
], 21]);
var G5Device = class G5Device {
	protocol;
	mapping;
	id;
	identity;
	interfacePath;
	wired;
	vendorId;
	productId;
	connection;
	model;
	disposed = false;
	/** Atomically revoked before asynchronous cleanup; checked at every HID operation. */
	claimOpen = false;
	emitChanged = null;
	batteryPercent = null;
	charging = false;
	batteryReadAt = 0;
	batteryTimer = null;
	batteryInFlight = false;
	batteryState = "unknown";
	batteryLow = false;
	batteryStale = true;
	batteryFreshAt = 0;
	brightness = 100;
	streamColors = /* @__PURE__ */ new Map();
	framesSinceKeyframe = 0;
	lastWirelessSentAt = 0;
	wirelessPaletteSize = 16;
	wiredFramePeriodOverride = null;
	streamGen = 0;
	/** Last sent wired/2.4G frame digest: identical frames are never re-sent. */
	lastWiredDigest = null;
	fullFrameMode = true;
	constructor(model, iface, wireless, identity, connection, wiredFeature, protocolOptions) {
		this.model = model;
		this.identity = identity;
		this.interfacePath = iface.path;
		this.wired = !wireless;
		this.vendorId = iface.vendorId;
		this.productId = iface.productId;
		this.connection = wireless ? "wireless" : "wired";
		this.mapping = createKeymapMapping(model);
		const psd = parsePsd(model.psd ?? model.meta?.psd ?? null);
		const macroBufferSize = typeof model.meta?.macroBufferSize === "number" ? model.meta.macroBufferSize : void 0;
		const lightMax = typeof model.meta?.lightMax === "number" ? model.meta.lightMax : 4;
		const power = model.meta?.g5Power ?? null;
		const primary = G5Device.gatedConnection(connection, () => this.claimed);
		const auxiliary = wiredFeature ? G5Device.gatedConnection(wiredFeature, () => this.claimed) : null;
		this.protocol = new G5Protocol(primary, {
			...protocolOptions,
			mapping: this.mapping,
			psd,
			macroBufferSize,
			lightMax,
			power
		});
		if (auxiliary) this.protocol.attachWiredFeature(auxiliary);
		this.id = `kb:${hidIdentityHash(identity)}`;
	}
	/**
	* Channel-aware HID collection predicate. The real wired collection is FF00/01
	* (520-byte feature, vendor command reports 0x06); the 2.4G receiver is
	* FF02/02 (20-byte in/out, report 0x13). A bare VID/PID or product string is
	* deliberately insufficient; ownership still requires the identity decision.
	*/
	static matchesModel(iface, model) {
		const wired = Number.isFinite(model.wiredVid) && Number.isFinite(model.wiredPid) && iface.vendorId === model.wiredVid && iface.productId === model.wiredPid && iface.featureReportLength >= 512 && iface.usagePage === 65280 && iface.usage === 1;
		const wireless = Number.isFinite(model.wirelessVid) && Number.isFinite(model.wirelessPid) && iface.vendorId === model.wirelessVid && iface.productId === model.wirelessPid && iface.outputReportLength >= 20 && iface.usagePage === 65282 && iface.usage === 2;
		return wired || wireless;
	}
	/**
	* Stable per-unit identity:
	*  - serial wins when exposed (true per-unit identity);
	*  - otherwise one wired + one wireless interface of the same model are the
	*    same physical keyboard and merge by model;
	*  - several interfaces in the same connection class do not merge (path key).
	*/
	static identityFor(iface, model, disambiguateByPath = false) {
		const modelKey = model?.id ?? "g5";
		const serial = iface.serialNumber?.trim();
		if (serial) return `serial:${modelKey}:${serial}`;
		if (disambiguateByPath) return `path:${modelKey}:${iface.path.toLowerCase()}`;
		return `model:${modelKey}`;
	}
	/**
	* returns enumeration candidates only, with the legacy selection ordering.
	* NO HID HANDLE IS OPENED, NO TRAFFIC IS SENT and this is NOT an ownership claim.
	* G5Host authenticates each candidate through the generic identity coordinator.
	*/
	static enumerateCandidates(model) {
		model = normalizeG5ModelIds(model);
		const vendorIds = [.../* @__PURE__ */ new Set([model.wiredVid, model.wirelessVid])].filter(Number.isFinite);
		const interfaces = [];
		for (const vid of vendorIds) for (const iface of enumerateHidInterfaces(vid)) if (G5Device.matchesModel(iface, model)) interfaces.push(iface);
		return G5Device.selectCandidates(model, interfaces);
	}
	/** Pure candidate ordering from an already enumerated list; no HID import or I/O. */
	static selectCandidates(model, interfaces) {
		model = normalizeG5ModelIds(model);
		interfaces = interfaces.filter((iface) => G5Device.matchesModel(iface, model));
		const wiredCount = interfaces.filter((i) => i.featureReportLength >= 512).length;
		const wirelessCount = interfaces.filter((i) => i.featureReportLength < 512).length;
		const candidates = /* @__PURE__ */ new Map();
		for (const iface of interfaces) {
			const isWired = iface.featureReportLength >= 512;
			const isWireless = iface.outputReportLength >= 20;
			if (!isWired && !isWireless) continue;
			const disambiguate = isWired ? wiredCount > 1 : wirelessCount > 1;
			const identity = G5Device.identityFor(iface, model, disambiguate);
			const wireless = !isWired;
			const previous = candidates.get(identity);
			if (previous) {
				if (previous.wireless && !wireless) {} else if (previous.wireless === wireless) {
					const prevScore = previous.iface.featureReportLength + previous.iface.outputReportLength;
					if (iface.featureReportLength + iface.outputReportLength <= prevScore) continue;
				} else continue;
			}
			candidates.set(identity, {
				iface,
				wireless
			});
		}
		return [...candidates.entries()].map(([identity, selected]) => ({
			...selected,
			identity
		}));
	}
	/** Enumeration metadata shared with the kind-neutral identity runtime. */
	static matchesCandidate(iface, model) {
		return G5Device.matchesModel(iface, model);
	}
	/**
	* Model-agnostic candidate selection for a family module (several models that
	* share the same HID interface signatures but have distinct PSD tokens).
	* One candidate per physical interface; `identity` is a pre-claim fingerprint
	* (model-agnostic) and the real per-model identity is computed after the
	* verified/fallback claim names the model.
	*/
	static selectFamilyCandidates(models, interfaces) {
		const normalized = models.map((model) => normalizeG5ModelIds(model));
		const matched = interfaces.filter((iface) => normalized.some((model) => G5Device.matchesModel(iface, model)));
		const wiredCount = matched.filter((i) => i.featureReportLength >= 512).length;
		const wirelessCount = matched.filter((i) => i.featureReportLength < 512).length;
		const candidates = /* @__PURE__ */ new Map();
		for (const iface of matched) {
			const isWired = iface.featureReportLength >= 512;
			const isWireless = iface.outputReportLength >= 20;
			if (!isWired && !isWireless) continue;
			const disambiguate = isWired ? wiredCount > 1 : wirelessCount > 1;
			const serial = iface.serialNumber?.trim();
			const fingerprint = serial ? `serial:${serial}` : disambiguate ? `path:${iface.path.toLowerCase()}` : "unit";
			const wireless = !isWired;
			const previous = candidates.get(fingerprint);
			if (previous) {
				if (previous.wireless && !wireless) {} else if (previous.wireless === wireless) {
					const prevScore = previous.iface.featureReportLength + previous.iface.outputReportLength;
					if (iface.featureReportLength + iface.outputReportLength <= prevScore) continue;
				} else continue;
			}
			candidates.set(fingerprint, {
				iface,
				wireless
			});
		}
		return [...candidates.entries()].map(([fingerprint, selected]) => ({
			...selected,
			fingerprint
		}));
	}
	/** Owner-side hook for gated lighting/stream commands. */
	claimGate = null;
	setClaimGate(gate) {
		this.claimGate = gate;
	}
	/** Access requires an explicit live claim AND a non-closed device. */
	get claimed() {
		return this.claimOpen && !this.disposed && (this.claimGate ? this.claimGate() : false);
	}
	static gatedConnection(inner, allowed) {
		const requireAllowed = () => {
			if (!allowed()) throw new Error("设备身份尚未确认或已撤销");
		};
		return {
			setFeature: (frame) => {
				requireAllowed();
				return inner.setFeature(frame);
			},
			getFeature: (reportId, length) => {
				requireAllowed();
				return inner.getFeature(reportId, length);
			},
			write: (report) => {
				requireAllowed();
				return inner.write(report);
			},
			read: async (buffer, timeoutMs) => {
				requireAllowed();
				return await inner.read(buffer, timeoutMs);
			},
			close: () => {
				try {
					inner.close();
				} catch {}
			}
		};
	}
	/**
	* Owner creation after a verified/sole-module identity decision. The
	* connection was opened and observed by the identity runtime; no HID traffic
	* happens here. The auxiliary wired cable channel is deliberately NOT opened
	* from this wireless claim: it is a separate HID interface with no identity or
	* lease decision of its own yet. A future host may pass it only after that
	* interface is independently claimed; until then all owner traffic uses the
	* claimed connection and gated writes stop when the claim is revoked.
	*/
	static createClaimed(model, iface, wireless, identity, connection, claimed) {
		if (!claimed) {
			try {
				connection.close();
			} catch {}
			throw new Error("identity not claimed");
		}
		const wiredFeature = iface.featureReportLength >= 512 ? connection : null;
		const device = new G5Device(model, iface, wireless, identity, connection, wiredFeature, { ledCount: Math.max(1, Math.min(126, Math.trunc(model.ledCount || 126))) });
		device.claimOpen = true;
		const closeDevice = device.close.bind(device);
		device.close = () => {
			device.claimOpen = false;
			closeDevice();
		};
		return device;
	}
	/** Explicitly begin idle/owner operations after the caller has installed the device. */
	startOwnerPolling() {
		if (this.claimed) this.startBatteryPolling();
	}
	/**
	* Wireless battery poll: every 2 s while idle, paused while a stream is
	* actively sending frames (readWireless holds the protocol lock, so polling
	* during live output would add latency and HID traffic). Wired reads are
	* command-driven (`battery_read`) only, so there is no idle timer at all on USB.
	*/
	startBatteryPolling() {
		if (this.protocol.hasWiredFrame || this.disposed) return;
		if (this.protocol.powerUnlocked) {
			this.startOptInBatteryPolling();
			return;
		}
		const schedule = () => {
			if (this.disposed) return;
			this.batteryTimer = setTimeout(() => void tick(), 2e3);
			this.batteryTimer.unref?.();
		};
		const tick = async () => {
			this.batteryTimer = null;
			if (this.disposed) return;
			if (this.batteryInFlight) {
				schedule();
				return;
			}
			if (Date.now() - this.protocol.lastFrameAtMs < 1500) {
				schedule();
				return;
			}
			this.batteryInFlight = true;
			try {
				await this.refreshBattery(false);
			} finally {
				this.batteryInFlight = false;
				schedule();
			}
		};
		this.batteryTimer = setTimeout(() => {
			this.batteryTimer = null;
			tick();
		}, 1500);
		this.batteryTimer.unref?.();
	}
	/**
	* Opt-in G5 cadence (MK75 upstream): initial read, then 60 s while charging and
	* 5 min on battery/unknown. One read in flight; skip streams. KS99 keeps the above
	* historical timer path unchanged. No command here is ever sent to K98Pro.
	*/
	startOptInBatteryPolling() {
		const schedule = (delay) => {
			if (this.disposed) return;
			if (this.batteryTimer) clearTimeout(this.batteryTimer);
			this.batteryTimer = setTimeout(() => void tick(), delay);
			this.batteryTimer.unref?.();
		};
		const tick = async () => {
			this.batteryTimer = null;
			if (this.disposed) return;
			if (this.batteryInFlight) {
				schedule(1500);
				return;
			}
			if (Date.now() - this.protocol.lastFrameAtMs < 1500) {
				schedule(1500);
				return;
			}
			this.batteryInFlight = true;
			try {
				await this.refreshOptInBattery();
			} finally {
				this.batteryInFlight = false;
			}
			if (!this.disposed) schedule(!this.batteryStale && this.charging ? this.protocol.batteryPollMs : this.protocol.batteryIdlePollMs);
		};
		schedule(1500);
	}
	/** Read battery (wired cmd 0x87 index 2 / wireless 0x4A). Opt-in models emit on first reading and changes. */
	async refreshBattery(forceEmit = true) {
		if (this.protocol.powerUnlocked) {
			if (this.batteryInFlight) throw new Error("电量正在读取，请稍候。");
			if (forceEmit && this.protocol.lastBatteryAttemptAtMs && Date.now() - this.protocol.lastBatteryAttemptAtMs < this.protocol.batteryMinRefreshMs) throw new Error("电量刚刚读取过，请至少等待 3 秒后再刷新。");
			this.batteryInFlight = true;
			try {
				return await this.refreshOptInBattery();
			} finally {
				this.batteryInFlight = false;
			}
		}
		const reading = await this.protocol.readBattery();
		this.batteryReadAt = Date.now();
		if (reading.percent !== null) {
			const changed = reading.percent !== this.batteryPercent || reading.charging !== this.charging;
			this.batteryPercent = reading.percent;
			this.charging = reading.charging;
			if (changed && forceEmit) this.emitChanged?.();
		}
		return reading;
	}
	async refreshOptInBattery() {
		this.protocol.lastBatteryAttemptAtMs = Date.now();
		const reading = await this.protocol.readBattery();
		const now = Date.now();
		this.batteryReadAt = now;
		const previousState = this.batteryState;
		const wasStale = this.batteryStale;
		this.batteryState = reading.state;
		const valid = reading.percent !== null;
		const low = valid && reading.percent <= 20 && !reading.charging;
		if (valid) {
			const changed = wasStale || reading.percent !== this.batteryPercent || reading.charging !== this.charging || low !== this.batteryLow || reading.state !== previousState;
			this.batteryPercent = reading.percent;
			this.charging = reading.charging;
			this.batteryLow = low;
			this.batteryStale = false;
			this.batteryFreshAt = now;
			if (changed) this.emitChanged?.();
		} else {
			this.batteryStale = true;
			if (!wasStale || previousState !== reading.state) this.emitChanged?.();
		}
		return reading;
	}
	setWiredFramePeriod(ms) {
		this.wiredFramePeriodOverride = typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null;
	}
	wiredPeriodMs() {
		return this.wiredFramePeriodOverride ?? void 0;
	}
	streamCost() {
		return {
			pages: this.protocol.lastFramePages,
			pageDelayMs: this.protocol.pageDelayMs,
			elapsedMs: this.protocol.lastFrameSendMs,
			tuning: this.diagnostics()
		};
	}
	snapshot() {
		const snapshot = {
			id: this.id,
			name: this.model.displayName,
			model: this.model.id,
			kind: "keyboard",
			connection: this.connection,
			connected: true,
			ledCount: this.protocol.ledCount,
			firmware: "未知"
		};
		if (this.protocol.powerUnlocked) {
			snapshot.batteryPercent = this.batteryPercent;
			snapshot.charging = this.charging;
			snapshot.batteryState = this.batteryStale ? this.batteryPercent === null ? this.batteryState : "stale" : this.batteryState;
			snapshot.batteryLow = !this.batteryStale && this.batteryLow;
			snapshot.batteryUpdatedAt = this.batteryFreshAt;
		} else if (this.connection === "wireless") {
			snapshot.batteryPercent = this.batteryPercent;
			snapshot.charging = this.charging;
		} else if (this.batteryPercent !== null) {
			snapshot.batteryPercent = this.batteryPercent;
			snapshot.charging = this.charging;
		}
		return snapshot;
	}
	diagnostics() {
		return {
			pageDelayMs: this.protocol.pageDelayMs,
			paletteSize: this.wirelessPaletteSize,
			fullFrameMode: this.fullFrameMode,
			brightnessPercent: this.brightness,
			lastFramePages: this.protocol.lastFramePages,
			lastFrameGroups: this.protocol.lastFrameGroups,
			lastFramePayloadBytes: this.protocol.lastFramePayloadBytes,
			lastFrameSendMs: this.protocol.lastFrameSendMs,
			isWired: this.protocol.hasWiredFrame
		};
	}
	setStreamTuning(options) {
		if (typeof options.pageDelayMs === "number" && Number.isFinite(options.pageDelayMs)) this.protocol.pageDelayMs = Math.max(0, Math.min(30, Math.round(options.pageDelayMs)));
		if (typeof options.paletteSize === "number" && Number.isFinite(options.paletteSize)) this.wirelessPaletteSize = Math.max(0, Math.min(32, Math.round(options.paletteSize)));
		if (typeof options.brightnessPercent === "number" && Number.isFinite(options.brightnessPercent)) this.brightness = Math.max(0, Math.min(100, Math.round(options.brightnessPercent)));
		if (typeof options.fullFrameMode === "boolean") {
			this.fullFrameMode = options.fullFrameMode;
			if (this.fullFrameMode) {
				this.streamColors.clear();
				this.framesSinceKeyframe = 0;
			}
		}
	}
	/**
	* Apply off/effect/static/perkey lighting with KS99 KeyboardLighting semantics
	* (KeyboardLighting.ApplyAsync):
	*  - static with a single colour: colour scaled by brightness/100, then effect 1
	*    at level 9 / speed 2 (setStaticColor); >1 colours take the per-key table;
	*  - perkey: three RGB planes + cfg[117] = brightness level (colour NOT scaled);
	*  - off: cfg[9]=0 cfg[10]=0 only (no extra live frame, matching legacy);
	*  - effect: palette + cfg[10]=id, cfg[56+2*id] = level / speed<<4|rainbow.
	*/
	/** Explicit guarded zone read for the four models; fresh I/O, never a cached/default list. */
	async readPowerZones() {
		return this.protocol.inspectPowerConfig();
	}
	async writePowerZones(patch, baseBefore, options) {
		const written = await this.protocol.writeLightZones(patch, baseBefore, options);
		this.lastWiredDigest = null;
		this.streamColors.clear();
		this.framesSinceKeyframe = 0;
		return written;
	}
	async applyLighting(request) {
		this.brightness = Math.max(0, Math.min(100, Math.round(request.brightness)));
		const brightness = this.brightness;
		const level = quantizeBrightness(brightness, typeof this.model.meta?.lightMax === "number" ? this.model.meta.lightMax : 4);
		const speedLevel = quantizeSpeed(request.speed);
		if (request.mode === "perkey") {
			const colors = request.colors ?? /* @__PURE__ */ new Map();
			await this.protocol.setPerKey(colors, level, speedLevel);
			return {
				success: true,
				message: `已写入键盘逐键颜色（${[...colors.values()].filter((c) => !isBlack(c)).length} 键点亮）`
			};
		}
		if (request.mode === "static") {
			const colors = request.colors ?? /* @__PURE__ */ new Map();
			if (colors.size > 1) {
				await this.protocol.setPerKey(colors, level, speedLevel);
				return {
					success: true,
					message: `已写入键盘逐键颜色（${[...colors.values()].filter((c) => !isBlack(c)).length} 键点亮）`
				};
			}
			const base = request.color ?? [...colors.values()][0] ?? {
				r: 255,
				g: 255,
				b: 255
			};
			const scaled = scaleColor(base, brightness / 100);
			await this.protocol.setStaticColor(scaled);
			return {
				success: true,
				message: `已设置静态色 ${rgbToHex(base)}`
			};
		}
		if (request.mode === "off") {
			await this.protocol.applyEffect(0, 0, 0, false, {
				r: 0,
				g: 0,
				b: 0
			});
			return {
				success: true,
				message: "已关闭灯效"
			};
		}
		const effectId = Number.parseInt(request.effectId ?? "", 10);
		if (!Number.isFinite(effectId) || !VALID_EFFECT_IDS.has(effectId)) return {
			success: false,
			message: `未知灯效：${request.effectId}`
		};
		const color = request.color ?? {
			r: 255,
			g: 255,
			b: 255
		};
		await this.protocol.applyEffect(effectId, level, speedLevel, request.rainbow === true, color);
		return {
			success: true,
			message: `已应用灯效 ${request.effectId}`
		};
	}
	/**
	* Settings write (legacy ApplyDeviceSettingsCoreAsync): only cfg[3] debounce,
	* cfg[22] tap ms and cfg[24] sleep units in ONE read-modify-write. Strips are
	* only cached here (legacy SetStripState); the `strips` command persists them.
	*/
	async applySettings(tapMs, sleepUnits30s, debounceLevel, _baseEffect, strips) {
		if (strips) this.protocol.setStripSettings(strips.ambient, strips.side);
		await this.protocol.applyDeviceSettings(tapMs, sleepUnits30s, debounceLevel);
	}
	async applyStrips(ambient, side, baseEffect) {
		await this.protocol.applyStrips(ambient, side, baseEffect);
	}
	/**
	* ShowFrame (live stream / external frame push):
	*  - applies stream brightness scaling (unless the frame is pushed with an
	*    override from tuning that already accounts for it);
	*  - wired: single 520-byte 0x06/0x08 frame, identical frames skipped, send
	*    cost measured so the pump can adapt to the real feature-report latency;
	*  - 2.4G: quantize -> identical skip -> full/delta group planning -> <=199 B
	*    0x08 layer-1 payload; falls back to bit-depth vendor grouping when over.
	*/
	async showFrame(incoming, brightnessPercentOverride) {
		const brightness = brightnessPercentOverride ?? this.brightness;
		let colors = incoming;
		if (brightness < 100 && colors.size > 0) {
			const k = brightness / 100;
			const scaled = /* @__PURE__ */ new Map();
			for (const [index, color] of colors) scaled.set(index, scaleColor(color, k));
			colors = scaled;
		}
		const generation = this.streamGen;
		if (this.protocol.hasWiredFrame) {
			const normalized = /* @__PURE__ */ new Map();
			for (let led = 0; led < this.protocol.ledCount; led++) {
				const c = colors.get(led);
				if (c && !isBlack(c)) normalized.set(led, c);
			}
			const digest = this.wiredDigest(normalized);
			if (digest === this.lastWiredDigest && generation === this.streamGen) {
				this.protocol.lastFramePages = 0;
				this.protocol.lastFrameGroups = 0;
				this.protocol.lastFramePayloadBytes = 0;
				this.protocol.lastFrameSendMs = 0;
				return;
			}
			const started = Date.now();
			await this.protocol.sendWiredFrame(normalized);
			this.lastWiredDigest = digest;
			this.protocol.lastFrameSendMs = Math.max(this.protocol.lastFrameSendMs, Date.now() - started);
			return;
		}
		let hasLit = false;
		for (const color of colors.values()) if (!isBlack(color)) {
			hasLit = true;
			break;
		}
		if (!hasLit) {
			if (this.streamColors.size > 0 || this.lastWirelessSentAt === 0) {
				this.streamColors.clear();
				this.framesSinceKeyframe = 0;
				const started = Date.now();
				await this.protocol.sendClear();
				this.lastWirelessSentAt = Date.now();
				this.protocol.lastFramePages = 1;
				this.protocol.lastFrameGroups = 0;
				this.protocol.lastFramePayloadBytes = 3;
				this.protocol.lastFrameSendMs = Date.now() - started;
				return;
			}
			this.protocol.lastFramePages = 0;
			this.protocol.lastFrameGroups = 0;
			this.protocol.lastFramePayloadBytes = 0;
			this.protocol.lastFrameSendMs = 0;
			return;
		}
		let litKeys = 0;
		for (const color of colors.values()) if (!isBlack(color)) litKeys++;
		const paletteLimit = adaptivePaletteSize(litKeys, this.wirelessPaletteSize);
		const quantized = quantize(colors, paletteLimit);
		if (quantized.size === 0) return;
		if (sameColors(quantized, this.streamColors)) {
			this.protocol.lastFramePages = 0;
			this.protocol.lastFrameGroups = 0;
			this.protocol.lastFramePayloadBytes = 0;
			this.protocol.lastFrameSendMs = 0;
			return;
		}
		const keyframe = this.fullFrameMode || this.framesSinceKeyframe >= 30;
		const planned = keyframe ? planFullFrame(quantized, this.streamColors) : planFrame(quantized, this.streamColors);
		const recordPayload = encodeWirelessGroups(planned.groups);
		let sent = false;
		if (recordPayload.length > 0) sent = await this.protocol.sendWirelessRecordPayload(recordPayload, planned.lit.size);
		if (!sent) await this.protocol.sendWirelessDirect(quantized);
		this.streamColors = new Map(planned.lit);
		this.lastWirelessSentAt = Date.now();
		this.framesSinceKeyframe = keyframe ? 0 : this.framesSinceKeyframe + 1;
	}
	wiredDigest(colors) {
		const parts = [];
		for (let led = 0; led < this.protocol.ledCount; led++) {
			const c = colors.get(led);
			parts.push(c ? `${c.r.toString(16).padStart(2, "0")}${c.g.toString(16).padStart(2, "0")}${c.b.toString(16).padStart(2, "0")}` : "......");
		}
		return parts.join("");
	}
	/** Stream stopped: forget the wire state and force the next frame to resend. */
	resetStreamState() {
		this.streamGen++;
		this.streamColors.clear();
		this.framesSinceKeyframe = 0;
		this.lastWiredDigest = null;
		this.lastWirelessSentAt = 0;
	}
	/** Called by the host whenever any command changed persistent device state. */
	markConfigChanged() {
		this.streamGen++;
		this.lastWiredDigest = null;
		this.lastWirelessSentAt = 0;
	}
	async applyKeymap(layer, slotCodes, baseTable) {
		await this.protocol.applySlotCodes(slotCodes, layer, baseTable);
		this.markConfigChanged();
	}
	async restoreLayer(layer) {
		await this.protocol.restoreLayer(layer);
		this.markConfigChanged();
	}
	async restoreKeymaps() {
		await this.protocol.restoreKeyMaps();
		this.markConfigChanged();
	}
	close() {
		this.claimOpen = false;
		if (this.disposed) return;
		this.disposed = true;
		this.streamGen++;
		if (this.batteryTimer) {
			clearTimeout(this.batteryTimer);
			this.batteryTimer = null;
		}
		this.protocol.close();
	}
	get isDisposed() {
		return this.disposed;
	}
	get lastBatteryReadAt() {
		return this.batteryReadAt;
	}
	get lastBatteryFreshAt() {
		return this.batteryFreshAt;
	}
};
var __vitePreload = function preload(baseModule, deps, importerUrl) {
	function handlePreloadError(err) {
		const e = new Event("vite:preloadError", { cancelable: true });
		e.payload = err;
		window.dispatchEvent(e);
		if (!e.defaultPrevented) throw err;
	}
	return Promise.resolve().then((res) => {
		for (const item of res || []) {
			if (item.status !== "rejected") continue;
			handlePreloadError(item.reason);
		}
		return baseModule().catch(handlePreloadError);
	});
};
// module-src/kit/node/sinowealth-g5-host.ts
/**
* Generic SinoWealth G5 JSON-lines host for the Node `utilityProcess` HID
* backend. Serves Redragon KS99 and the four Lingbao G5 modules (K98 / MK75 /
* K87 / K75) — every model-specific value comes from the model JSON.
*
* Command names and request/response fields mirror the old .NET KS99 Node backend
* (legacy `RedragonKS99Module.Commands` behavior) so `DeviceTransport` implementations can be
* shared unchanged between the Node backend and this host. The `frame` command is
* fire-and-forget; everything else replies `{id, ok, message, ...}`.
*
* Lifecycle: a 2 s device poll is the ONLY idle timer (same as K98Host). Live
* frames (music / GIF / external `frame`) are produced by their engine and
* pushed into StreamSink's per-device frame slot; the sink owns the pump and
* coalesces fast updates. Stopping a producer / stream removes its pump, so no
* frame timer survives a stop. `dispose()` is idempotent.
*/
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function str(root, name) {
	const value = root[name];
	return typeof value === "string" ? value : null;
}
function int(root, name, fallback) {
	const value = root[name];
	return typeof value === "number" && Number.isInteger(value) ? value : fallback;
}
function dbl(root, name, fallback) {
	const value = root[name];
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function bool(root, name, fallback) {
	const value = root[name];
	return typeof value === "boolean" ? value : fallback;
}
function clampInt(value, min, max) {
	return Math.max(min, Math.min(max, Math.trunc(value)));
}
var LAYER_NAMES = [
	"默认",
	"FN1",
	"FN2",
	"Tap"
];
/** Lowercase 12-hex PSD token, or null when the model carries no valid PSD. */
function modelPsdToken(model) {
	const bytes = parsePsd(model.psd ?? model.meta?.psd ?? null);
	if (!bytes) return null;
	return bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
}
var G5Host = class {
	models;
	/** First model; kept for single-model modules and diagnostics. */
	model;
	modelByToken = /* @__PURE__ */ new Map();
	emitEvent;
	log;
	deps;
	identity = null;
	/** Claim-gated device map. A device is inserted only after a successful runtime decision. */
	devices = [];
	hooks = new InputHooks();
	gif;
	music;
	stream;
	producers;
	pollTimer = null;
	probing = null;
	/** A forced refresh arrived while a poll was in flight. */
	probeAgain = false;
	deviceSignature = "";
	deviceBaselineReady = false;
	devicesChangedTimer = null;
	disposed = false;
	/** Serializes state-changing commands so they never interleave HID writes. */
	commandGate = Promise.resolve();
	constructor(options) {
		const models = (options.models && options.models.length > 0 ? options.models : options.model ? [options.model] : []).map((model) => normalizeG5ModelIds(model));
		if (models.length === 0) throw new Error("G5Host requires a model or models");
		this.models = models;
		this.model = models[0];
		for (const model of models) {
			const token = modelPsdToken(model);
			if (!token || this.modelByToken.has(token)) continue;
			this.modelByToken.set(token, model);
		}
		this.emitEvent = options.emitEvent;
		this.log = options.log ?? ((message) => console.warn(`[g5] ${message}`));
		this.deps = options.deps ?? {};
		const manifest = options.manifest;
		if (manifest) {
			const ownHidKeys = [...new Set(manifest.hidFilters.map((filter) => normalizeHidKey(filter.vendorId, filter.productId)).filter((key) => Boolean(key)))];
			const adapter = this.deps.adapter ?? createG5IdentityAdapter(this.deps.adapterOptions);
			if (manifest.enabled !== true || manifest.kind !== "keyboard") {
				this.log("G5 manifest must explicitly declare enabled:true and kind:\"keyboard\"; refusing to claim");
				this.identity = null;
			} else {
				const openNative = async (iface) => {
					const native = await __vitePreload(() => Promise.resolve().then(() => hid_native_exports), void 0);
					const info = iface;
					return new native.HidConnection(info, {
						read: info.inputReportLength > 0,
						write: info.outputReportLength > 0 || info.featureReportLength >= 512
					});
				};
				this.identity = new DeviceIdentityCoordinator({
					moduleId: manifest.id,
					identification: manifest.identification,
					ownHidKeys,
					adapter,
					open: this.deps.open ?? openNative,
					...this.deps.coordinatorOptions ?? {},
					onRevoked: (claim, reason) => this.revokeOwner(claim, reason)
				});
				if (this.identity.isManualUnprotected) {
					this.log("G5 identity requires cross-process coordination; refusing manual-unprotected mode (no claim will be made)");
					this.identity = null;
				}
			}
		} else this.identity = null;
		this.stream = new StreamSink((deviceId) => this.findDevice(deviceId), (deviceId) => this.findDevice(deviceId)?.protocol.ledCount ?? 126);
		this.gif = new GifPlayer((deviceId, frame) => this.stream.publish(deviceId, frame));
		this.music = new MusicEngine((deviceId) => buildMusicKeys(this.findDevice(deviceId)?.model.keys ?? this.model.keys), (deviceId, frame) => this.stream.publish(deviceId, frame), (deviceId) => this.findDevice(deviceId)?.connection === "wired", (deviceId) => this.findDevice(deviceId)?.protocol.lastFramePages ?? 1, (message) => this.log(message));
		this.producers = [this.music, this.gif];
		this.hooks.onCaptured((name, down) => {
			this.emitEvent("input_event", {
				name,
				down
			});
		});
	}
	async start() {
		if (this.disposed) return;
		if (!this.identity) {
			this.log("identity unavailable: module manifest missing; no HID device will be claimed");
			return;
		}
		await this.refreshDevices(false);
		if (this.disposed) return;
		if (!this.pollTimer) {
			this.pollTimer = setInterval(() => {
				this.refreshDevices(false);
			}, 2e3);
			this.pollTimer.unref?.();
		}
		this.stream.start();
	}
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		if (this.pollTimer) {
			clearInterval(this.pollTimer);
			this.pollTimer = null;
		}
		if (this.devicesChangedTimer) {
			clearTimeout(this.devicesChangedTimer);
			this.devicesChangedTimer = null;
		}
		await this.stopProducers();
		await this.stream.dispose();
		try {
			this.hooks.dispose();
		} catch {}
		for (const device of this.devices.splice(0)) device.close();
		this.claimsView.clear();
		try {
			await this.identity?.dispose();
		} finally {
			for (const device of this.devices.splice(0)) device.close();
			this.claimsView.clear();
		}
	}
	findDevice(deviceId) {
		if (deviceId) return this.devices.find((device) => device.id.toLowerCase() === deviceId.toLowerCase()) ?? null;
		return this.devices[0] ?? null;
	}
	/** Owner removed by the runtime: close HID before emitting the changed list. */
	revokeOwner(claim, reason) {
		this.log("identity revoked (" + claim.moduleId + "): " + reason);
		if (this.claimsView.get(claim.path) === claim) this.claimsView.delete(claim.path);
		let removedDeviceId;
		for (let i = this.devices.length - 1; i >= 0; i--) {
			const device = this.devices[i];
			if (device.interfacePath !== claim.path) continue;
			this.devices.splice(i, 1);
			removedDeviceId = device.id;
			device.close();
		}
		if (!removedDeviceId) return;
		this.cancelLiveOutput(removedDeviceId);
		this.scheduleDevicesChanged();
	}
	/** Test/diagnostic snapshot only; rawHex remains bounded and in-memory. */
	identityDiagnostics() {
		return {
			configuration: this.identity?.describeConfiguration() ?? { mode: "unavailable" },
			lastObservations: this.identity?.diagnosticsSnapshot() ?? [],
			claimed: this.devices.map((device) => ({
				id: device.id,
				connection: device.connection,
				verification: this.claimFor(device.interfacePath)?.verification ?? null
			}))
		};
	}
	claimFor(path) {
		return this.claimsView.get(path) ?? null;
	}
	claimsView = /* @__PURE__ */ new Map();
	/** Runtime-only native import; never loaded when a test injects enumeration/open. */
	async loadNative() {
		return await __vitePreload(() => Promise.resolve().then(() => hid_native_exports), void 0);
	}
	/** Stop/cancel output addressed to a removed live device, without touching other owned devices. */
	cancelLiveOutput(deviceId) {
		if (!deviceId) return;
		if (this.devices.length === 0) {
			this.stream.clear();
			Promise.allSettled(this.producers.map((producer) => this.stopProducer(producer))).catch(() => {});
			return;
		}
		this.stream.clear(deviceId);
		for (const producer of this.producers) {
			if (!producer.running || producer.buildStatus().deviceId !== deviceId) continue;
			this.stopProducer(producer).then(() => {
				if (this.devices.length === 0) this.stream.clear();
			}).catch(() => {});
		}
	}
	async refreshDevices(forceRefresh) {
		if (this.disposed) return;
		if (this.probing) {
			if (forceRefresh) this.probeAgain = true;
			return this.probing;
		}
		this.probing = (async () => {
			let nextForce = forceRefresh;
			do {
				this.probeAgain = false;
				try {
					await this.probeOnce(nextForce);
				} catch (error) {
					this.log("device probe failed: " + (error instanceof Error ? error.message : String(error)));
				}
				nextForce = this.probeAgain && !this.disposed;
			} while (nextForce);
		})().finally(() => {
			this.probing = null;
		});
		await this.probing;
	}
	async probeOnce(forceRefresh) {
		try {
			const seen = /* @__PURE__ */ new Set();
			if (!this.identity) {
				this.log("identity manifest missing; refusing to claim devices");
				return;
			}
			const native = this.deps.enumerate ? null : await this.loadNative();
			const enumerate = this.deps.enumerate ?? ((vid) => native.enumerateHidInterfaces(vid));
			const raw = /* @__PURE__ */ new Map();
			const enumerated = [];
			const vids = /* @__PURE__ */ new Set();
			for (const model of this.models) {
				vids.add(model.wiredVid);
				vids.add(model.wirelessVid);
			}
			for (const vid of vids) for (const item of enumerate(vid)) {
				if (!item || typeof item !== "object") continue;
				const iface = item;
				if (typeof iface.path !== "string" || !iface.path.trim()) continue;
				raw.set(iface.path, iface);
				enumerated.push(iface);
			}
			const family = this.models.length > 1;
			const candidates = family ? [...G5Device.selectFamilyCandidates(this.models, enumerated)].sort((a, b) => Number(a.wireless) - Number(b.wireless)) : G5Device.selectCandidates(this.model, enumerated);
			const wiredMatched = enumerated.filter((i) => i.featureReportLength >= 512 && this.models.some((m) => G5Device.matchesCandidate(i, m))).length;
			const wirelessMatched = enumerated.filter((i) => i.featureReportLength < 512 && this.models.some((m) => G5Device.matchesCandidate(i, m))).length;
			for (const entry of candidates) {
				const iface = entry.iface;
				const hidKey = normalizeHidKey(entry.iface.vendorId, entry.iface.productId);
				if (!hidKey) continue;
				const fingerprint = family ? entry.fingerprint ?? "unit" : entry.identity ?? "unit";
				const candidate = {
					iface,
					hidKey,
					channel: entry.wireless ? "wireless" : "wired",
					fingerprint
				};
				let evaluation;
				try {
					evaluation = await this.identity.evaluate(candidate, { force: forceRefresh });
				} catch (error) {
					this.log("identity evaluation failed: " + (error instanceof Error ? error.message : String(error)));
					continue;
				}
				if (this.disposed) {
					if (evaluation.status === "claimed") await this.identity.release(entry.iface.path, { close: true });
					continue;
				}
				if (evaluation.status === "existing") {
					if (this.devices.find((device) => device.interfacePath === entry.iface.path)) {
						seen.add(entry.iface.path);
						continue;
					}
					await this.identity.release(entry.iface.path, { close: true });
					evaluation = await this.identity.evaluate(candidate, { force: true });
				}
				if (evaluation.status !== "claimed") continue;
				if (this.disposed) {
					try {
						evaluation.connection.close();
					} catch {}
					await this.identity.release(entry.iface.path);
					continue;
				}
				const runtimeClaim = evaluation.claim;
				let resolvedModel = this.model;
				let deviceIdentity = entry.identity ?? String(fingerprint);
				if (family) {
					if (runtimeClaim.verification !== "verified") {
						this.log("family module cannot resolve model from unverified identity; releasing claim");
						try {
							evaluation.connection.close();
						} catch {}
						await this.identity.release(entry.iface.path);
						continue;
					}
					const matchedModel = this.modelByToken.get(runtimeClaim.observed);
					if (!matchedModel) {
						this.log(`family module has no model for PSD token ${runtimeClaim.observed}; releasing claim`);
						try {
							evaluation.connection.close();
						} catch {}
						await this.identity.release(entry.iface.path);
						continue;
					}
					resolvedModel = matchedModel;
					const disambiguate = entry.iface.featureReportLength >= 512 ? wiredMatched > 1 : wirelessMatched > 1;
					deviceIdentity = G5Device.identityFor(entry.iface, resolvedModel, disambiguate);
				}
				if (family) {
					if (this.devices.find((item) => item.interfacePath === entry.iface.path)) {
						try {
							evaluation.connection.close();
						} catch {}
						await this.identity.release(entry.iface.path);
						seen.add(entry.iface.path);
						continue;
					}
				}
				let device;
				try {
					device = G5Device.createClaimed(resolvedModel, entry.iface, entry.wireless, deviceIdentity, evaluation.connection, true);
					const existingIndex = this.devices.findIndex((item) => item.interfacePath === entry.iface.path);
					if (existingIndex >= 0) {
						this.devices[existingIndex].close();
						this.devices.splice(existingIndex, 1);
					}
					this.claimsView.set(entry.iface.path, runtimeClaim);
					const gate = () => this.claimsView.get(entry.iface.path) === runtimeClaim && !this.disposed;
					device.setClaimGate(gate);
					this.devices.push(device);
					device.startOwnerPolling();
					seen.add(entry.iface.path);
				} catch (error) {
					this.log("owner creation failed: " + (error instanceof Error ? error.message : String(error)));
					try {
						evaluation.connection.close();
					} catch {}
					await this.identity.release(entry.iface.path);
					continue;
				}
			}
			this.identity.prune([...raw.keys()]);
			for (const path of this.claimsView.keys()) if (!seen.has(path)) {
				this.claimsView.delete(path);
				let removedDeviceId;
				for (let i = this.devices.length - 1; i >= 0; i--) if (this.devices[i].interfacePath === path) {
					const d = this.devices.splice(i, 1)[0];
					removedDeviceId = d.id;
					d.close();
				}
				if (removedDeviceId) this.cancelLiveOutput(removedDeviceId);
				await this.identity.release(path, { close: true });
			}
			await this.identity.maintain();
			const signature = this.devices.map((device) => `${device.id}:${device.connection}:${device.interfacePath}`).join("|");
			if (!this.deviceBaselineReady) {
				this.deviceBaselineReady = true;
				this.deviceSignature = signature;
			} else if (signature !== this.deviceSignature) {
				this.deviceSignature = signature;
				this.scheduleDevicesChanged();
			}
		} catch (error) {
			this.log(`device probe failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	scheduleDevicesChanged() {
		if (this.disposed) return;
		if (this.devicesChangedTimer) clearTimeout(this.devicesChangedTimer);
		this.devicesChangedTimer = setTimeout(() => {
			this.devicesChangedTimer = null;
			if (this.disposed) return;
			this.emitEvent("devices_changed", { devices: this.buildDevices() });
		}, 300);
		this.devicesChangedTimer.unref?.();
	}
	buildDevices() {
		return this.devices.map((device) => ({
			...device.snapshot(),
			...device.protocol.powerUnlocked ? { powerUnlocked: true } : {}
		}));
	}
	async stopProducer(producer) {
		if (!producer.running) return;
		await producer.stop();
	}
	/** Stop every frame producer; used by effect/static/perkey commands and stream_stop. */
	async stopProducers() {
		await Promise.all(this.producers.map((producer) => this.stopProducer(producer)));
		this.stream.clear();
	}
	async stopOtherProducers(keep) {
		for (const producer of this.producers) {
			if (producer === keep) continue;
			await this.stopProducer(producer);
		}
		if (!keep.running) this.stream.clear();
	}
	async stopStreamInternal() {
		const wasMusic = this.music.running;
		await this.stopProducers();
		for (const device of this.devices) {
			device.setWiredFramePeriod(null);
			device.resetStreamState();
		}
		if (wasMusic) for (const device of this.devices) device.protocol.pageDelayMs = 6;
	}
	/** Serialize device-mutating commands; `frame` / status stay non-blocking. */
	withGate(task) {
		const run = this.commandGate.then(task, task);
		this.commandGate = run.then(() => void 0, () => void 0);
		return run;
	}
	async executeCommand(root) {
		const id = typeof root.id === "number" ? root.id : null;
		const cmd = str(root, "cmd");
		if (!cmd) return;
		try {
			const reply = await this.dispatch(cmd, root);
			if (reply !== null && id !== null) this.reply(id, reply);
		} catch (error) {
			this.log(`command ${cmd} error: ${error instanceof Error ? error.message : String(error)}`);
			if (id !== null) this.reply(id, {
				ok: false,
				message: error instanceof Error ? error.message : String(error)
			});
		}
	}
	reply(id, result) {
		this.emitEvent("__reply", {
			id,
			...result
		});
	}
	async dispatch(cmd, root) {
		switch (cmd) {
			case "frame":
				this.handleFrameCommand(root);
				return idReply(root) ? {
					ok: true,
					message: "frame"
				} : null;
			case "devices": return {
				ok: true,
				message: "ok",
				devices: this.buildDevices()
			};
			case "refresh":
				await this.refreshDevices(true);
				return {
					ok: true,
					message: "ok",
					devices: this.buildDevices()
				};
			case "status": {
				const requested = str(root, "deviceId");
				const device = this.findDevice(requested);
				const deviceId = device?.id ?? (requested || void 0);
				const diagnostics = this.stream.diagnostics(deviceId);
				const claim = device ? this.claimFor(device.interfacePath) : null;
				return {
					ok: true,
					message: "ok",
					...diagnostics,
					identity: this.identityDiagnostics(),
					...claim ? {
						identityVerification: claim.verification,
						identityReason: claim.reason,
						expected: claim.expected,
						observed: claim.observed
					} : {}
				};
			}
			case "off": return this.withGate(() => this.cmdOff(root));
			case "effect": return this.withGate(() => this.cmdEffect(root));
			case "static": return this.withGate(() => this.cmdStatic(root));
			case "perkey": return this.withGate(() => this.cmdPerKey(root));
			case "strips": return this.withGate(() => this.cmdStrips(root));
			case "settings_apply": return this.withGate(() => this.cmdSettings(root));
			case "clock_sync": return this.cmdClockSync(root);
			case "win_lock_set": return this.cmdWinLock(root);
			case "battery_read": return this.cmdBatteryRead(root);
			case "g5_power_info": return this.cmdG5PowerInfo(root);
			case "g5_zones_read": return this.withGate(() => this.cmdG5ZonesRead(root));
			case "g5_zones_write": return this.withGate(() => this.cmdG5ZonesWrite(root));
			case "keymap_apply": return this.withGate(() => this.cmdKeymapApply(root));
			case "keymap_read": return this.withGate(() => this.cmdKeymapRead(root));
			case "record_start": return this.cmdRecordStart(root);
			case "record_stop":
				this.hooks.stopInputHook();
				return {
					ok: true,
					message: "录制已停止"
				};
			case "restore_layer": return this.withGate(() => this.cmdRestoreLayer(root));
			case "restore_keymaps": return this.withGate(() => this.cmdRestoreKeymaps(root));
			case "stream_tune": return this.cmdStreamTune(root);
			case "stream_stop":
				await this.stopStreamInternal();
				return {
					ok: true,
					message: "stream stopped"
				};
			case "music_start": return this.withGate(() => this.cmdMusicStart(root));
			case "music_stop":
				await this.stopStreamInternal();
				return {
					ok: true,
					message: "音乐律动已停止"
				};
			case "music_status": return {
				ok: true,
				message: "ok",
				...this.music.buildStatus()
			};
			case "gif_start": return this.withGate(() => this.cmdGifStart(root));
			case "gif_update": return this.cmdGifUpdate(root);
			case "gif_stop":
				await this.withGate(async () => {
					await this.gif.stop();
					this.stream.clear();
				});
				return {
					ok: true,
					message: "GIF 灯效已停止"
				};
			case "gif_status": return {
				ok: true,
				message: "ok",
				...this.gif.buildStatus()
			};
			case "screen_send": return {
				ok: false,
				message: "该机型不支持屏幕动画"
			};
			default: return {
				ok: false,
				message: `unknown command: ${cmd}`
			};
		}
	}
	parseStrips(root) {
		const strips = asObject(root.strips);
		if (!strips) return null;
		const parse = (value) => {
			const item = asObject(value ?? {});
			if (!item) return {
				mode: 0,
				color: 0,
				brightness: 4,
				speed: 4
			};
			return {
				mode: clampInt(int(item, "mode", 0), 0, 4),
				color: clampInt(int(item, "color", 0), 0, 7),
				brightness: clampInt(int(item, "brightness", 4), 0, 4),
				speed: clampInt(int(item, "speed", 4), 0, 4)
			};
		};
		return {
			ambient: parse(strips.ambient),
			side: parse(strips.side)
		};
	}
	parseBaseEffect(root) {
		const base = asObject(root.baseEffect);
		if (!base) return null;
		return {
			effectId: clampInt(int(base, "effectId", 1), 0, 255),
			brightness: clampInt(int(base, "brightness", 16), 0, 20),
			speed: clampInt(int(base, "speed", 2), 0, 5),
			rainbow: bool(base, "rainbow", false)
		};
	}
	parseColors(root, fillBlack, device) {
		const map = /* @__PURE__ */ new Map();
		const ledCount = device?.protocol.ledCount ?? Math.min(126, Math.max(1, Math.max(...this.models.map((m) => m.ledCount || 0)) || 126));
		if (fillBlack) for (let i = 0; i < ledCount; i++) map.set(i, { ...BLACK });
		const colors = asObject(root.colors);
		if (!colors) return map;
		for (const [ledText, value] of Object.entries(colors)) {
			const led = Number.parseInt(ledText, 10);
			if (!Number.isInteger(led) || led < 0 || led >= ledCount) continue;
			if (typeof value !== "string" || !value.trim()) continue;
			map.set(led, parseRgb(value, { ...BLACK }));
		}
		return map;
	}
	/** `frame` command: RGB map pushed straight into the sink (fast, no reply needed). */
	handleFrameCommand(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device || this.disposed || !device.claimed) return;
		const colors = this.parseColors(root, false, device);
		for (const producer of this.producers) if (producer.running) producer.stop();
		this.stream.publish(device.id, colors);
	}
	async requireDevice(root) {
		const device = this.findDevice(str(root, "deviceId"));
		return device && !this.disposed && device.claimed ? device : null;
	}
	async cmdOff(root) {
		await this.stopStreamInternal();
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const strips = this.parseStrips(root);
		if (strips) device.protocol.setStripSettings(strips.ambient, strips.side);
		const result = await device.applyLighting({
			mode: "off",
			brightness: 100,
			speed: 50,
			color: {
				r: 255,
				g: 255,
				b: 255
			}
		});
		device.markConfigChanged();
		this.log(`off -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || "已关闭灯效"
		};
	}
	async cmdEffect(root) {
		await this.stopStreamInternal();
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const effectId = str(root, "effectId") ?? "1";
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const speed = clampInt(int(root, "speed", 50), 0, 100);
		const rainbow = bool(root, "rainbow", false);
		const color = parseRgb(str(root, "color"), {
			r: 255,
			g: 255,
			b: 255
		});
		const strips = this.parseStrips(root);
		if (strips) device.protocol.setStripSettings(strips.ambient, strips.side);
		const result = await device.applyLighting({
			mode: "effect",
			effectId,
			brightness,
			speed,
			rainbow,
			color
		});
		device.markConfigChanged();
		this.log(`effect ${effectId} bri=${brightness} spd=${speed} rainbow=${rainbow} color=${rgbToHex(color)} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已应用灯效 ${effectId}`
		};
	}
	async cmdStatic(root) {
		await this.stopStreamInternal();
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const color = parseRgb(str(root, "color"), {
			r: 255,
			g: 255,
			b: 255
		});
		const strips = this.parseStrips(root);
		if (strips) device.protocol.setStripSettings(strips.ambient, strips.side);
		const result = await device.applyLighting({
			mode: "static",
			brightness,
			speed: 50,
			color
		});
		device.markConfigChanged();
		this.log(`static color=${rgbToHex(color)} bri=${brightness} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已设置静态色 ${rgbToHex(color)}`
		};
	}
	async cmdPerKey(root) {
		await this.stopStreamInternal();
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const speed = clampInt(int(root, "speed", 50), 0, 100);
		const colors = this.parseColors(root, true, device);
		const strips = this.parseStrips(root);
		if (strips) device.protocol.setStripSettings(strips.ambient, strips.side);
		const result = await device.applyLighting({
			mode: "perkey",
			brightness,
			speed,
			colors
		});
		device.markConfigChanged();
		const lit = [...colors.values()].filter((c) => c.r || c.g || c.b).length;
		this.log(`perkey keys=${colors.size} lit=${lit} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已写入键盘逐键颜色（${lit} 键点亮）`
		};
	}
	async cmdStrips(root) {
		await this.stopStreamInternal();
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const strips = this.parseStrips(root);
		if (!strips) return {
			ok: false,
			message: "缺少灯条/侧灯参数"
		};
		const baseEffect = this.parseBaseEffect(root);
		await device.applyStrips(strips.ambient, strips.side, baseEffect);
		device.markConfigChanged();
		this.log(`strips ambient(m=${strips.ambient.mode} c=${strips.ambient.color} b=${strips.ambient.brightness} s=${strips.ambient.speed}) -> ok (side ignored on G5)`);
		return {
			ok: true,
			message: "已写入氛围灯设置"
		};
	}
	async cmdSettings(root) {
		await this.stopStreamInternal();
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const tapMs = clampInt(int(root, "tapMs", 0), 0, 127);
		const sleepUnits = clampInt(int(root, "sleepUnits30s", 0), 0, 40);
		const debounce = clampInt(int(root, "debounceLevel", 0), 0, 5);
		const baseEffect = this.parseBaseEffect(root);
		const strips = this.parseStrips(root);
		await device.applySettings(tapMs, sleepUnits, debounce, baseEffect, strips);
		device.markConfigChanged();
		this.log(`settings_apply tapMs=${tapMs} sleepUnits=${sleepUnits} debounce=${debounce} -> ok`);
		return {
			ok: true,
			message: "键盘设置已写入"
		};
	}
	async cmdClockSync(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		device.protocol.syncClock(/* @__PURE__ */ new Date());
		return {
			ok: true,
			message: "已同步当前时间到键盘"
		};
	}
	cmdWinLock(root) {
		const enabled = bool(root, "enabled", false);
		if (process.platform !== "win32") return {
			ok: false,
			message: "当前系统不支持 Win 键锁定"
		};
		const ok = this.hooks.setWinLock(enabled);
		this.log(`win_lock_set enabled=${enabled} -> ${ok}`);
		if (!ok && enabled) return {
			ok: false,
			message: "无法启用 Win 键锁定：全局键盘钩子安装失败"
		};
		return {
			ok: true,
			message: enabled ? "Win 键锁定已开启" : "Win 键锁定已关闭"
		};
	}
	cmdG5PowerInfo(root) {
		const device = this.findDevice(str(root, "deviceId"));
		const payload = device && device.claimed && !this.disposed ? device.protocol.powerInfo() : null;
		if (!payload) return {
			ok: false,
			supported: false,
			message: "此机型未开放通用 G5 电量/灯区。"
		};
		const info = payload;
		return {
			ok: true,
			supported: true,
			zonesWiredOnly: info.zonesWiredOnly,
			evidence: info.evidence,
			protection: info.protection,
			zones: info.lightZones.map((zone) => ({
				id: zone.id,
				label: zone.label ?? zone.id,
				evidence: zone.evidence ?? info.evidence,
				fields: zone.fields
			})),
			message: info.evidence === "inferred" ? "同代机型实验推定映射，尚未在真机验证" : info.evidence === "reference" ? "仅 K98 有线有公开实现依据；本程序未真机验证" : "依据 MK75 上游公开实现；亮度和速度写入仍待真机确认"
		};
	}
	async cmdG5ZonesRead(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		if (!device.protocol.powerUnlocked) return {
			ok: false,
			message: "此机型未开放通用 G5 灯区读写。"
		};
		try {
			await this.stopStreamInternal();
			const { zones, snapshot } = await device.readPowerZones();
			return {
				ok: true,
				zones,
				zoneSnapshot: Buffer.from(snapshot).toString("hex"),
				message: device.protocol.powerInfo()?.evidence === "inferred" ? "已读取（实验推定映射，待真机核对）" : "已读取设备当前灯区设置"
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log(`g5_zones_read error: ${message}`);
			return {
				ok: false,
				message
			};
		}
	}
	async cmdG5ZonesWrite(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		if (!device.protocol.powerUnlocked) return {
			ok: false,
			message: "此机型未开放通用 G5 灯区写入。"
		};
		const patch = asObject(root.patch);
		if (!patch) return {
			ok: false,
			message: "缺少灯区参数"
		};
		let baseBefore;
		if (root.baseSnapshot !== void 0) {
			if (typeof root.baseSnapshot !== "string" || !/^[0-9a-f]{256}$/i.test(root.baseSnapshot)) return {
				ok: false,
				message: "确认用灯区快照无效，请重新读取。"
			};
			baseBefore = Uint8Array.from(Buffer.from(root.baseSnapshot, "hex"));
		}
		try {
			await this.stopStreamInternal();
			const zones = await device.writePowerZones(patch, baseBefore, { acknowledgeInferred: root.acknowledgedInferred === true });
			const accepted = device.protocol.getLightZoneSnapshot();
			this.log("g5_zones_write -> accepted and read back");
			return {
				ok: true,
				zones,
				...accepted ? { zoneSnapshot: Buffer.from(accepted).toString("hex") } : {},
				message: "灯区设置已写入并回读校验（仅改动所选灯区的已开放字段）"
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log(`g5_zones_write error: ${message}`);
			return {
				ok: false,
				message
			};
		}
	}
	async cmdBatteryRead(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const optIn = device.protocol.powerUnlocked;
		let reading;
		try {
			reading = await device.refreshBattery(optIn);
		} catch (error) {
			return {
				ok: false,
				message: error instanceof Error ? error.message : String(error),
				batteryPercent: null,
				charging: false,
				batteryState: "unavailable"
			};
		}
		if (reading.percent === null) return {
			ok: false,
			message: !optIn || reading.state === "unavailable" ? "未能读取到电量（设备未响应，请稍后重试）" : "电量回复未通过校验，本次未采用；请稍后重试。",
			batteryPercent: null,
			charging: false,
			batteryState: reading.state
		};
		return {
			ok: true,
			message: `当前电量 ${reading.percent}%${reading.charging ? "，充电中" : ""}`,
			batteryPercent: reading.percent,
			charging: reading.charging,
			batteryState: reading.state,
			...optIn ? {
				batteryLow: reading.percent <= 20 && !reading.charging,
				batteryUpdatedAt: device.snapshot().batteryUpdatedAt
			} : {}
		};
	}
	cmdRecordStart(root) {
		const parent = int(root, "parentPid", 0);
		const ok = this.hooks.startInputHook(parent > 0 ? parent : 0);
		this.log(`record_start ok=${ok}`);
		return ok ? {
			ok: true,
			message: "录制已开始"
		} : {
			ok: false,
			message: "无法安装全局输入钩子"
		};
	}
	async cmdKeymapApply(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const layer = clampInt(int(root, "layer", 0), 0, 3);
		const skipped = [];
		const emptyMacroSkipped = [];
		const slotMap = /* @__PURE__ */ new Map();
		const mapping = device.mapping;
		const macroTable = buildMacroTable(Array.isArray(root.macros) ? root.macros : []);
		const nonEmptyMacros = /* @__PURE__ */ new Set();
		for (let i = 1; i < macroTable.length; i++) if (macroTable[i].steps.length > 0) nonEmptyMacros.add(i);
		if (Array.isArray(root.resetKeys)) for (const [slot, code] of buildResetSlots(root.resetKeys, layer, mapping)) slotMap.set(slot, code);
		const bindings = root.bindings;
		for (const [slot, code] of buildSlotCodes(bindings, mapping, skipped, nonEmptyMacros, emptyMacroSkipped)) slotMap.set(slot, code);
		const forceMacros = bool(root, "forceMacros", false);
		let usesMacro = forceMacros;
		if (!usesMacro && Array.isArray(bindings)) {
			for (const item of bindings) if (tryMacroSlot(asObject(item) ? str(item, "target") : null) !== null) {
				usesMacro = true;
				break;
			}
		}
		if (slotMap.size === 0 && !forceMacros) {
			if (emptyMacroSkipped.length > 0) return {
				ok: false,
				message: `没有可写入的键位：所选宏还没有录制内容，已跳过（${emptyMacroSkipped.slice(0, 4).join("、")}）`
			};
			return {
				ok: false,
				message: skipped.length > 0 ? `没有可写入的键位（跳过：${skipped.slice(0, 4).join("、")}）` : "当前没有可写入的键位改动"
			};
		}
		try {
			if (slotMap.size > 0) {
				let baseTable = null;
				if (device.connection === "wired") try {
					baseTable = await device.protocol.readLayer(layer);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					this.log(`keymap base read failed: ${message}`);
					return {
						ok: false,
						message: `读取键盘当前键位失败，已取消写入：${message}`
					};
				}
				await device.applyKeymap(layer, slotMap, baseTable);
			}
			if (usesMacro) {
				const nonEmpty = nonEmptyMacros.size;
				if (slotMap.size > 0 || nonEmpty > 0) await device.protocol.applyMacroTable(macroTable);
				if (slotMap.size === 0) {
					const only = nonEmpty === 0 ? "还没有可同步的宏" : `已同步 ${nonEmpty} 条宏到键盘`;
					return {
						ok: nonEmpty > 0,
						message: only
					};
				}
				let message = nonEmpty === 0 ? `已写入键盘：${slotMap.size} 个键位（${LAYER_NAMES[layer]}）` : `已写入键盘：${slotMap.size} 个键位 + ${nonEmpty} 条宏（${LAYER_NAMES[layer]}）`;
				if (emptyMacroSkipped.length > 0) message += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join("、")}）`;
				else if (skipped.length > 0) message += `；跳过 ${skipped.length} 项`;
				this.log(`keymap layer=${layer} slots=${slotMap.size} macros=${nonEmpty} emptyMacroSkipped=${emptyMacroSkipped.length}`);
				return {
					ok: true,
					message
				};
			}
			this.log(`keymap layer=${layer} slots=${slotMap.size} emptyMacroSkipped=${emptyMacroSkipped.length}`);
			let plain = `已写入键盘：${slotMap.size} 个键位（${LAYER_NAMES[layer]}）`;
			if (emptyMacroSkipped.length > 0) plain += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join("、")}）`;
			else if (skipped.length > 0) plain += `；跳过 ${skipped.length} 项`;
			return {
				ok: true,
				message: plain
			};
		} catch (error) {
			this.log(`keymap error: ${error instanceof Error ? error.message : String(error)}`);
			return {
				ok: false,
				message: `写入失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async cmdKeymapRead(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		if (device.connection !== "wired") return {
			ok: false,
			message: "键位读取仅支持有线连接。"
		};
		const layers = [];
		if (Array.isArray(root.layers)) {
			for (const item of root.layers) if (typeof item === "number" && Number.isInteger(item) && item >= 0 && item <= 3) layers.push(item);
		}
		if (layers.length === 0) layers.push(0, 1, 2, 3);
		const uniqueLayers = [...new Set(layers)];
		await this.stopStreamInternal();
		try {
			const result = [];
			for (const layer of uniqueLayers) {
				let table = null;
				let lastError = null;
				for (let attempt = 1; attempt <= 2 && table === null; attempt++) try {
					table = await device.protocol.readLayer(layer);
				} catch (error) {
					lastError = error instanceof Error ? error : new Error(String(error));
					if (attempt >= 2) break;
					await sleep(180);
				}
				if (table === null) throw lastError ?? /* @__PURE__ */ new Error(`读取键位表失败（层 ${layer}）。`);
				const slotList = decodeTable(layer, table, device.mapping).map((slot) => {
					const entry = {
						slot: slot.slot,
						code: `0x${slot.code.toString(16).toUpperCase().padStart(8, "0")}`,
						keyLabel: slot.keyLabel,
						category: slot.category,
						target: slot.target,
						label: slot.label,
						changed: slot.changed
					};
					if (slot.playMode !== void 0) entry.playMode = slot.playMode;
					if (slot.count !== void 0) entry.count = slot.count;
					return entry;
				});
				result.push({
					layer,
					table: Buffer.from(table).toString("hex").toLowerCase(),
					slots: slotList
				});
			}
			this.log(`keymap_read layers=${uniqueLayers.join(",")}`);
			return {
				ok: true,
				message: "已读取键盘键位",
				layers: result
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log(`keymap_read error: ${message}`);
			return {
				ok: false,
				message
			};
		}
	}
	async cmdRestoreLayer(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const layer = clampInt(int(root, "layer", 0), 0, 3);
		try {
			await device.restoreLayer(layer);
			this.log(`restore layer=${layer}`);
			return {
				ok: true,
				message: `已恢复「${LAYER_NAMES[layer]}」的默认按键`
			};
		} catch (error) {
			return {
				ok: false,
				message: `重置失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async cmdRestoreKeymaps(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		try {
			await device.restoreKeymaps();
			this.log("restore keymaps (4 layers)");
			return {
				ok: true,
				message: "已恢复全部按键的默认功能"
			};
		} catch (error) {
			return {
				ok: false,
				message: `恢复失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	cmdStreamTune(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device || this.disposed || !device.claimed) return {
			ok: false,
			message: "键盘不支持流式调参"
		};
		const options = {};
		if ("pageDelayMs" in root) options.pageDelayMs = clampInt(int(root, "pageDelayMs", device.protocol.pageDelayMs), 0, 30);
		if ("paletteSize" in root) options.paletteSize = clampInt(int(root, "paletteSize", device.diagnostics().paletteSize), 0, 32);
		if ("brightnessPercent" in root) options.brightnessPercent = clampInt(int(root, "brightnessPercent", device.diagnostics().brightnessPercent), 0, 100);
		if (typeof root.fullFrameMode === "boolean") options.fullFrameMode = root.fullFrameMode;
		device.setStreamTuning(options);
		const diagnostics = device.diagnostics();
		return {
			ok: true,
			message: `已更新流式参数：页延时 ${diagnostics.pageDelayMs}ms / 调色板 ${diagnostics.paletteSize} 色`,
			tuning: diagnostics
		};
	}
	parseMusicConfig(root) {
		const custom = asObject(root.customScheme);
		const customDbl = (name, fallback) => {
			if (!custom) return fallback;
			const value = custom[name];
			return typeof value === "number" && Number.isFinite(value) ? value : fallback;
		};
		return {
			patternId: str(root, "patternId") ?? "m01",
			brightness: dbl(root, "brightness", 100),
			speed: dbl(root, "speed", 1.2),
			smooth: dbl(root, "smooth", .1),
			gain: dbl(root, "gain", 1),
			sensitivity: dbl(root, "sensitivity", 1),
			chromatic: bool(root, "chromatic", true),
			ocMode: bool(root, "ocMode", false),
			schemeId: int(root, "schemeId", 0),
			customScheme: {
				hue0: customDbl("hue0", 0),
				hue1: customDbl("hue1", 1),
				sat: customDbl("sat", 1)
			},
			color: str(root, "color") ?? "#E5E5E5"
		};
	}
	async cmdMusicStart(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const config = this.parseMusicConfig(root);
		await this.stopOtherProducers(this.music);
		const pattern = findMusicPattern(config.patternId);
		device.protocol.pageDelayMs = pattern && pattern.pageDelayMs > 0 ? pattern.pageDelayMs : 6;
		const result = this.music.startOrUpdate(device.id, config);
		if (result.ok) {
			if (device.connection === "wired") device.setWiredFramePeriod(this.music.wiredPeriodMs(device.id));
			else device.setWiredFramePeriod(null);
		}
		this.log(`music_start pattern=${config.patternId} chromatic=${config.chromatic} wired=${device.connection === "wired"} ok=${result.ok} ${result.message}`);
		return {
			ok: result.ok,
			message: result.message
		};
	}
	parseGifConfig(root, includeFrames) {
		const leds = [];
		if (Array.isArray(root.leds)) {
			for (const item of root.leds) if (typeof item === "number" && Number.isInteger(item)) leds.push(item);
		}
		const delays = [];
		if (Array.isArray(root.delays)) {
			for (const item of root.delays) if (typeof item === "number" && Number.isInteger(item)) delays.push(item);
		}
		let frames;
		if (includeFrames && Array.isArray(root.frames)) {
			frames = [];
			for (const frame of root.frames) {
				if (!Array.isArray(frame)) {
					frames.push([]);
					continue;
				}
				frames.push(frame.map((cell) => typeof cell === "string" ? cell : null));
			}
		}
		return {
			gifId: str(root, "gifId") ?? "",
			leds,
			frames,
			delays,
			brightness: dbl(root, "brightness", 100),
			speed: dbl(root, "speed", 1),
			loop: bool(root, "loop", true),
			nativeTiming: bool(root, "nativeTiming", true),
			frameMs: int(root, "frameMs", 80),
			startFrame: int(root, "startFrame", 0)
		};
	}
	async cmdGifStart(root) {
		const device = await this.requireDevice(root);
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const config = this.parseGifConfig(root, true);
		if (!config.frames || config.frames.length === 0 || config.leds.length === 0) return {
			ok: false,
			message: "没有可播放的 GIF 帧"
		};
		await this.stopStreamInternal();
		const result = this.gif.startOrUpdate(device.id, config, true);
		this.log(`gif_start gif=${config.gifId} frames=${config.frames.length} speed=${config.speed} brightness=${config.brightness} ok=${result.ok} ${result.message}`);
		return {
			ok: result.ok,
			message: result.message
		};
	}
	cmdGifUpdate(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device || this.disposed || !device.claimed) return {
			ok: false,
			message: "键盘未连接"
		};
		const config = this.parseGifConfig(root, false);
		const seekFrame = typeof root.seekFrame === "number" && Number.isInteger(root.seekFrame) ? root.seekFrame : void 0;
		const result = this.gif.update(device.id, config, seekFrame);
		return {
			ok: result.ok,
			message: result.message
		};
	}
};
function idReply(root) {
	return typeof root.id === "number";
}
// module-src/kit/node/host-entry.ts
function resolveModelPaths(defaultFiles, envVars) {
	const runtimeProcess = Reflect.get(globalThis, "process");
	for (const name of envVars ?? []) {
		const fromEnv = runtimeProcess?.env?.[name];
		if (fromEnv) return [fromEnv];
	}
	const argIndex = process.argv.indexOf("--model");
	if (argIndex >= 0 && process.argv[argIndex + 1]) return [process.argv[argIndex + 1]];
	const stem = typeof __dirname === "string" ? __dirname : process.cwd();
	return defaultFiles.map((file) => (0, node_path.join)(stem, "..", "data", "models", file));
}
function sendLine(line) {
	const parentPort = process.parentPort;
	if (parentPort && typeof parentPort.postMessage === "function") {
		parentPort.postMessage({
			type: "out",
			line
		});
		return;
	}
	if (typeof process.send === "function") {
		process.send({
			type: "out",
			line
		});
		return;
	}
	process.stdout.write(`${line}\n`);
}
function bootJsonLineHost(options, modelPaths, createHost, onModelsLoaded) {
	const { logPrefix } = options;
	const boot = async () => {
		const models = [];
		for (const modelPath of modelPaths) try {
			models.push(JSON.parse((0, node_fs.readFileSync)(modelPath, "utf8")));
		} catch (error) {
			console.error(`[${logPrefix}] cannot load model ${modelPath}: ${error instanceof Error ? error.message : String(error)}`);
			process.exit(1);
			return;
		}
		onModelsLoaded(models);
		const host = createHost(models, (event, payload) => {
			if (event === "__reply") {
				sendLine(JSON.stringify(payload));
				return;
			}
			sendLine(JSON.stringify({
				event,
				payload
			}));
		});
		const starter = host;
		try {
			await starter.start?.();
		} catch (error) {
			console.error(`[${logPrefix}] host start failed: ${error instanceof Error ? error.message : String(error)}`);
		}
		let queue = Promise.resolve();
		const handleLine = (line) => {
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
				await host.executeCommand(parsed);
			}).catch((error) => {
				console.error(`[${logPrefix}] line handler error: ${error instanceof Error ? error.message : String(error)}`);
			});
		};
		let shuttingDown = false;
		const shutdown = () => {
			if (shuttingDown) return;
			shuttingDown = true;
			const force = setTimeout(() => process.exit(0), 3e3);
			force.unref?.();
			host.dispose().catch((error) => {
				console.error(`[${logPrefix}] host dispose failed: ${error instanceof Error ? error.message : String(error)}`);
			}).finally(() => {
				clearTimeout(force);
				process.exit(0);
			});
		};
		const onMessage = (data) => {
			if (typeof data === "string") {
				handleLine(data);
				return;
			}
			if (!data || typeof data !== "object") return;
			const message = data;
			if (message.type === "shutdown") {
				shutdown();
				return;
			}
			if (message.type === "line" && typeof message.line === "string") handleLine(message.line);
		};
		const parentPort = process.parentPort;
		if (parentPort && typeof parentPort.on === "function") parentPort.on("message", (event) => {
			onMessage(event?.data);
		});
		else if (typeof process.send === "function") process.on("message", (message) => {
			onMessage(message);
		});
		else {
			let buffer = "";
			process.stdin.setEncoding("utf8");
			process.stdin.on("data", (chunk) => {
				buffer += chunk;
				let index = buffer.indexOf("\n");
				while (index >= 0) {
					handleLine(buffer.slice(0, index));
					buffer = buffer.slice(index + 1);
					index = buffer.indexOf("\n");
				}
			});
			process.stdin.on("end", () => {
				if (buffer.trim()) handleLine(buffer);
				queue.then(() => host.dispose()).catch((error) => {
					console.error(`[${logPrefix}] host dispose failed: ${error instanceof Error ? error.message : String(error)}`);
				}).finally(() => process.exit(0));
			});
		}
		process.on("SIGTERM", shutdown);
		process.on("SIGINT", shutdown);
		process.on("disconnect", shutdown);
	};
	boot();
}
function runJsonLineHost(options) {
	bootJsonLineHost(options, resolveModelPaths([options.modelFile], options.modelEnvVars), (models, emit) => options.createHost(models[0], emit), (models) => options.onModelLoaded?.(models[0]));
}
function runJsonLineFamilyHost(options) {
	bootJsonLineHost(options, resolveModelPaths(options.modelFiles, options.modelEnvVars), (models, emit) => options.createHost(models, emit), (models) => options.onModelsLoaded?.(models));
}
// module-src/kit/node/sinowealth-g5-entry.ts
/**
* Generic SinoWealth G5 `hid-host.cjs` entry — the ONE entry every G5-family
* module calls. The module's own manifest supplies id, hidFilters and claims;
* model JSON supplies UI/layout/macro data only, never ownership.
*/
function loadG5Manifest(manifestFile) {
	const raw = JSON.parse((0, node_fs.readFileSync)(manifestFile, "utf8"));
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("module.json must be an object");
	const m = raw;
	if (typeof m.id !== "string" || !m.id.trim()) throw new Error("module.json id missing");
	if (!Array.isArray(m.hidFilters)) throw new Error("module.json hidFilters missing");
	const hidFilters = [];
	for (const item of m.hidFilters) {
		if (!item || typeof item !== "object") continue;
		const f = item;
		if (typeof f.vendorId === "string" && typeof f.productId === "string") hidFilters.push({
			vendorId: f.vendorId,
			productId: f.productId
		});
		else if (typeof f.vendorId === "number" && typeof f.productId === "number") hidFilters.push({
			vendorId: "0x" + f.vendorId.toString(16),
			productId: "0x" + f.productId.toString(16)
		});
	}
	return {
		id: m.id,
		hidFilters,
		...typeof m.kind === "string" ? { kind: m.kind } : {},
		...typeof m.enabled === "boolean" ? { enabled: m.enabled } : {},
		...Object.prototype.hasOwnProperty.call(m, "identification") && m.identification !== void 0 ? { identification: m.identification } : {}
	};
}
function runG5JsonLineHost(options) {
	const { logPrefix } = options;
	const loadManifest = () => {
		try {
			const bundleDir = typeof __dirname === "string" ? __dirname : process.cwd();
			return { manifest: loadG5Manifest(options.manifestFile ?? (0, node_path.join)(bundleDir, "..", "module.json")) };
		} catch (error) {
			console.error(`[${logPrefix}] cannot load module manifest for identity: ${error instanceof Error ? error.message : String(error)}; refusing all claims.`);
			return { manifest: void 0 };
		}
	};
	if (options.modelFiles && options.modelFiles.length > 0) {
		runJsonLineFamilyHost({
			logPrefix,
			modelFiles: options.modelFiles,
			modelEnvVars: options.modelEnvVars,
			onModelsLoaded: (models) => {
				console.error(`[${logPrefix}] G5 family models loaded: ${models.map((m) => `${m.displayName} (${m.id})`).join(", ")}; ownership comes only from module.json identification.`);
			},
			createHost: (models, emitEvent) => {
				const { manifest } = loadManifest();
				return new G5Host({
					models,
					emitEvent,
					manifest,
					...options.deps ? { deps: options.deps } : {}
				});
			}
		});
		return;
	}
	if (!options.modelFile) throw new Error("runG5JsonLineHost requires modelFile or modelFiles");
	runJsonLineHost({
		logPrefix,
		modelFile: options.modelFile,
		modelEnvVars: options.modelEnvVars,
		onModelLoaded: (model) => {
			console.error(`[${logPrefix}] G5 model loaded: ${model.displayName} (${model.id}); model PSD is informational, ownership comes only from module.json identification.`);
		},
		createHost: (model, emitEvent) => {
			const { manifest } = loadManifest();
			return new G5Host({
				model,
				emitEvent,
				manifest,
				...options.deps ? { deps: options.deps } : {}
			});
		}
	});
}
// module-src/keyboard-ks99/main/node/host-entry.ts
/**
* Redragon KS99 Node HID host (`backend/hid-host.cjs`).
*
* Uses the generic SinoWealth G5 (IC2481) host shared with the Lingbao
* K98 / MK75 / K87 / K75 modules. All protocol details live in kit/node; this
* entry only names the KS99 model file (resolved under `../data/models/ks99.json`
* next to the compiled bundle, overridable with KS99_MODEL_PATH or --model).
*/
runG5JsonLineHost({
	logPrefix: "ks99-node",
	modelFile: "ks99.json",
	modelEnvVars: ["KS99_MODEL_PATH"]
});
