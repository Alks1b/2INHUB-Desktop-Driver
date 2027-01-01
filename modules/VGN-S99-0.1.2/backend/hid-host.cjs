Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let node_module = require("node:module");
let node_path = require("node:path");
let node_crypto = require("node:crypto");
let node_fs = require("node:fs");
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
// module-src/kit/node/gif-player.ts
var sleep$3 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
		if (promise) await Promise.race([promise, sleep$3(800)]);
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
						await sleep$3(180);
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
// module-src/kit/node/stream-sink.ts
var sleep$2 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
		if (loops.length > 0) await Promise.race([Promise.all(loops), sleep$2(800)]);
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
				await sleep$2(120);
				continue;
			}
			try {
				if (pump.pumping) {
					await sleep$2(5);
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
				await sleep$2(wait);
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
			if (remaining > 0) await sleep$2(remaining);
		}
	}
};
// module-src/keyboard-s99/main/node/s99-remap-options.ts
var S99_REMAP_OPTIONS = [
	{
		target: "FN",
		label: "Fn",
		category: "keyboard",
		code: [
			160,
			1,
			0
		]
	},
	{
		target: "电源",
		label: "电源",
		category: "command",
		code: [
			64,
			1,
			0
		]
	},
	{
		target: "唤醒",
		label: "唤醒",
		category: "command",
		code: [
			64,
			2,
			0
		]
	},
	{
		target: "睡眠",
		label: "睡眠",
		category: "command",
		code: [
			64,
			4,
			0
		]
	},
	{
		target: "鼠标左键",
		label: "鼠标左键",
		category: "mouse",
		code: [
			16,
			1,
			0
		]
	},
	{
		target: "鼠标右键",
		label: "鼠标右键",
		category: "mouse",
		code: [
			16,
			2,
			0
		]
	},
	{
		target: "鼠标中键",
		label: "鼠标中键",
		category: "mouse",
		code: [
			16,
			4,
			0
		]
	},
	{
		target: "后退",
		label: "后退",
		category: "mouse",
		code: [
			16,
			8,
			0
		]
	},
	{
		target: "前进",
		label: "前进",
		category: "mouse",
		code: [
			16,
			16,
			0
		]
	},
	{
		target: "播放器",
		label: "播放器",
		category: "media",
		code: [
			48,
			131,
			1
		]
	},
	{
		target: "停止播放",
		label: "停止播放",
		category: "media",
		code: [
			48,
			183,
			0
		]
	},
	{
		target: "播放/暂停",
		label: "播放/暂停",
		category: "media",
		code: [
			48,
			205,
			0
		]
	},
	{
		target: "上一曲",
		label: "上一曲",
		category: "media",
		code: [
			48,
			182,
			0
		]
	},
	{
		target: "下一曲",
		label: "下一曲",
		category: "media",
		code: [
			48,
			181,
			0
		]
	},
	{
		target: "静音",
		label: "静音",
		category: "media",
		code: [
			48,
			226,
			0
		]
	},
	{
		target: "音量-",
		label: "音量-",
		category: "media",
		code: [
			48,
			234,
			0
		]
	},
	{
		target: "音量+",
		label: "音量+",
		category: "media",
		code: [
			48,
			233,
			0
		]
	},
	{
		target: "邮件",
		label: "邮件",
		category: "media",
		code: [
			48,
			138,
			1
		]
	},
	{
		target: "主页",
		label: "主页",
		category: "media",
		code: [
			48,
			35,
			2
		]
	},
	{
		target: "搜索",
		label: "搜索",
		category: "media",
		code: [
			48,
			33,
			2
		]
	},
	{
		target: "刷新",
		label: "刷新",
		category: "media",
		code: [
			48,
			39,
			2
		]
	},
	{
		target: "收藏夹",
		label: "收藏夹",
		category: "media",
		code: [
			48,
			42,
			2
		]
	},
	{
		target: "网页停止",
		label: "网页停止",
		category: "media",
		code: [
			48,
			38,
			2
		]
	},
	{
		target: "网页后退",
		label: "网页后退",
		category: "media",
		code: [
			48,
			37,
			2
		]
	},
	{
		target: "网页前进",
		label: "网页前进",
		category: "media",
		code: [
			48,
			36,
			2
		]
	},
	{
		target: "计算器",
		label: "计算器",
		category: "media",
		code: [
			48,
			146,
			1
		]
	},
	{
		target: "我的电脑",
		label: "我的电脑",
		category: "media",
		code: [
			48,
			148,
			1
		]
	},
	{
		target: "office-enabled",
		label: "开启",
		category: "command",
		code: [
			32,
			16,
			18
		]
	},
	{
		target: "office-new",
		label: "新建",
		category: "command",
		code: [
			32,
			16,
			17
		]
	},
	{
		target: "office-restore",
		label: "还原",
		category: "command",
		code: [
			32,
			16,
			29
		]
	},
	{
		target: "office-save",
		label: "保存",
		category: "command",
		code: [
			32,
			16,
			22
		]
	},
	{
		target: "office-copy",
		label: "复制",
		category: "command",
		code: [
			32,
			16,
			6
		]
	},
	{
		target: "office-cut",
		label: "剪切",
		category: "command",
		code: [
			32,
			16,
			27
		]
	},
	{
		target: "office-paste",
		label: "粘贴",
		category: "command",
		code: [
			32,
			16,
			25
		]
	},
	{
		target: "office-search",
		label: "搜索",
		category: "command",
		code: [
			32,
			16,
			9
		]
	},
	{
		target: "office-select-all",
		label: "全选",
		category: "command",
		code: [
			32,
			16,
			4
		]
	},
	{
		target: "office-zoom-out",
		label: "缩小",
		category: "command",
		code: [
			32,
			16,
			45
		]
	},
	{
		target: "office-zoom-in",
		label: "放大",
		category: "command",
		code: [
			32,
			16,
			46
		]
	},
	{
		target: "F1",
		label: "F1",
		category: "keyboard",
		code: [
			32,
			0,
			58
		]
	},
	{
		target: "F2",
		label: "F2",
		category: "keyboard",
		code: [
			32,
			0,
			59
		]
	},
	{
		target: "F3",
		label: "F3",
		category: "keyboard",
		code: [
			32,
			0,
			60
		]
	},
	{
		target: "F4",
		label: "F4",
		category: "keyboard",
		code: [
			32,
			0,
			61
		]
	},
	{
		target: "F5",
		label: "F5",
		category: "keyboard",
		code: [
			32,
			0,
			62
		]
	},
	{
		target: "F6",
		label: "F6",
		category: "keyboard",
		code: [
			32,
			0,
			63
		]
	},
	{
		target: "F7",
		label: "F7",
		category: "keyboard",
		code: [
			32,
			0,
			64
		]
	},
	{
		target: "F8",
		label: "F8",
		category: "keyboard",
		code: [
			32,
			0,
			65
		]
	},
	{
		target: "F9",
		label: "F9",
		category: "keyboard",
		code: [
			32,
			0,
			66
		]
	},
	{
		target: "F10",
		label: "F10",
		category: "keyboard",
		code: [
			32,
			0,
			67
		]
	},
	{
		target: "F11",
		label: "F11",
		category: "keyboard",
		code: [
			32,
			0,
			68
		]
	},
	{
		target: "F12",
		label: "F12",
		category: "keyboard",
		code: [
			32,
			0,
			69
		]
	},
	{
		target: "1",
		label: "1",
		category: "keyboard",
		code: [
			32,
			0,
			30
		]
	},
	{
		target: "2",
		label: "2",
		category: "keyboard",
		code: [
			32,
			0,
			31
		]
	},
	{
		target: "3",
		label: "3",
		category: "keyboard",
		code: [
			32,
			0,
			32
		]
	},
	{
		target: "4",
		label: "4",
		category: "keyboard",
		code: [
			32,
			0,
			33
		]
	},
	{
		target: "5",
		label: "5",
		category: "keyboard",
		code: [
			32,
			0,
			34
		]
	},
	{
		target: "6",
		label: "6",
		category: "keyboard",
		code: [
			32,
			0,
			35
		]
	},
	{
		target: "7",
		label: "7",
		category: "keyboard",
		code: [
			32,
			0,
			36
		]
	},
	{
		target: "8",
		label: "8",
		category: "keyboard",
		code: [
			32,
			0,
			37
		]
	},
	{
		target: "9",
		label: "9",
		category: "keyboard",
		code: [
			32,
			0,
			38
		]
	},
	{
		target: "0",
		label: "0",
		category: "keyboard",
		code: [
			32,
			0,
			39
		]
	},
	{
		target: "A",
		label: "A",
		category: "keyboard",
		code: [
			32,
			0,
			4
		]
	},
	{
		target: "B",
		label: "B",
		category: "keyboard",
		code: [
			32,
			0,
			5
		]
	},
	{
		target: "C",
		label: "C",
		category: "keyboard",
		code: [
			32,
			0,
			6
		]
	},
	{
		target: "D",
		label: "D",
		category: "keyboard",
		code: [
			32,
			0,
			7
		]
	},
	{
		target: "E",
		label: "E",
		category: "keyboard",
		code: [
			32,
			0,
			8
		]
	},
	{
		target: "F",
		label: "F",
		category: "keyboard",
		code: [
			32,
			0,
			9
		]
	},
	{
		target: "G",
		label: "G",
		category: "keyboard",
		code: [
			32,
			0,
			10
		]
	},
	{
		target: "H",
		label: "H",
		category: "keyboard",
		code: [
			32,
			0,
			11
		]
	},
	{
		target: "I",
		label: "I",
		category: "keyboard",
		code: [
			32,
			0,
			12
		]
	},
	{
		target: "J",
		label: "J",
		category: "keyboard",
		code: [
			32,
			0,
			13
		]
	},
	{
		target: "K",
		label: "K",
		category: "keyboard",
		code: [
			32,
			0,
			14
		]
	},
	{
		target: "L",
		label: "L",
		category: "keyboard",
		code: [
			32,
			0,
			15
		]
	},
	{
		target: "M",
		label: "M",
		category: "keyboard",
		code: [
			32,
			0,
			16
		]
	},
	{
		target: "N",
		label: "N",
		category: "keyboard",
		code: [
			32,
			0,
			17
		]
	},
	{
		target: "O",
		label: "O",
		category: "keyboard",
		code: [
			32,
			0,
			18
		]
	},
	{
		target: "P",
		label: "P",
		category: "keyboard",
		code: [
			32,
			0,
			19
		]
	},
	{
		target: "Q",
		label: "Q",
		category: "keyboard",
		code: [
			32,
			0,
			20
		]
	},
	{
		target: "R",
		label: "R",
		category: "keyboard",
		code: [
			32,
			0,
			21
		]
	},
	{
		target: "S",
		label: "S",
		category: "keyboard",
		code: [
			32,
			0,
			22
		]
	},
	{
		target: "T",
		label: "T",
		category: "keyboard",
		code: [
			32,
			0,
			23
		]
	},
	{
		target: "U",
		label: "U",
		category: "keyboard",
		code: [
			32,
			0,
			24
		]
	},
	{
		target: "V",
		label: "V",
		category: "keyboard",
		code: [
			32,
			0,
			25
		]
	},
	{
		target: "W",
		label: "W",
		category: "keyboard",
		code: [
			32,
			0,
			26
		]
	},
	{
		target: "X",
		label: "X",
		category: "keyboard",
		code: [
			32,
			0,
			27
		]
	},
	{
		target: "Y",
		label: "Y",
		category: "keyboard",
		code: [
			32,
			0,
			28
		]
	},
	{
		target: "Z",
		label: "Z",
		category: "keyboard",
		code: [
			32,
			0,
			29
		]
	},
	{
		target: "`",
		label: "`",
		category: "keyboard",
		code: [
			32,
			0,
			53
		]
	},
	{
		target: "-",
		label: "-",
		category: "keyboard",
		code: [
			32,
			0,
			45
		]
	},
	{
		target: "=",
		label: "=",
		category: "keyboard",
		code: [
			32,
			0,
			46
		]
	},
	{
		target: "[",
		label: "[",
		category: "keyboard",
		code: [
			32,
			0,
			47
		]
	},
	{
		target: "]",
		label: "]",
		category: "keyboard",
		code: [
			32,
			0,
			48
		]
	},
	{
		target: "\\\\",
		label: "\\\\",
		category: "keyboard",
		code: [
			32,
			0,
			49
		]
	},
	{
		target: ";",
		label: ";",
		category: "keyboard",
		code: [
			32,
			0,
			51
		]
	},
	{
		target: "'",
		label: "'",
		category: "keyboard",
		code: [
			32,
			0,
			52
		]
	},
	{
		target: ",",
		label: ",",
		category: "keyboard",
		code: [
			32,
			0,
			54
		]
	},
	{
		target: ".",
		label: ".",
		category: "keyboard",
		code: [
			32,
			0,
			55
		]
	},
	{
		target: "/",
		label: "/",
		category: "keyboard",
		code: [
			32,
			0,
			56
		]
	},
	{
		target: "Esc",
		label: "Esc",
		category: "keyboard",
		code: [
			32,
			0,
			41
		]
	},
	{
		target: "Backspace",
		label: "Backspace",
		category: "keyboard",
		code: [
			32,
			0,
			42
		]
	},
	{
		target: "Tab",
		label: "Tab",
		category: "keyboard",
		code: [
			32,
			0,
			43
		]
	},
	{
		target: "CapsLock",
		label: "CapsLock",
		category: "keyboard",
		code: [
			32,
			0,
			57
		]
	},
	{
		target: "Enter",
		label: "Enter",
		category: "keyboard",
		code: [
			32,
			0,
			40
		]
	},
	{
		target: "LShift",
		label: "LShift",
		category: "keyboard",
		code: [
			32,
			2,
			0
		]
	},
	{
		target: "RShift",
		label: "RShift",
		category: "keyboard",
		code: [
			32,
			32,
			0
		]
	},
	{
		target: "LCtrl",
		label: "LCtrl",
		category: "keyboard",
		code: [
			32,
			1,
			0
		]
	},
	{
		target: "LAlt",
		label: "LAlt",
		category: "keyboard",
		code: [
			32,
			4,
			0
		]
	},
	{
		target: "LWin",
		label: "LWin",
		category: "keyboard",
		code: [
			32,
			8,
			0
		]
	},
	{
		target: "Space",
		label: "Space",
		category: "keyboard",
		code: [
			32,
			0,
			44
		]
	},
	{
		target: "RAlt",
		label: "RAlt",
		category: "keyboard",
		code: [
			32,
			64,
			0
		]
	},
	{
		target: "RWin",
		label: "RWin",
		category: "keyboard",
		code: [
			32,
			128,
			0
		]
	},
	{
		target: "App",
		label: "App",
		category: "keyboard",
		code: [
			32,
			0,
			101
		]
	},
	{
		target: "RCtrl",
		label: "RCtrl",
		category: "keyboard",
		code: [
			32,
			16,
			0
		]
	},
	{
		target: "Print",
		label: "Print",
		category: "keyboard",
		code: [
			32,
			0,
			70
		]
	},
	{
		target: "ScrollLk",
		label: "ScrollLk",
		category: "keyboard",
		code: [
			32,
			0,
			71
		]
	},
	{
		target: "Pause",
		label: "Pause",
		category: "keyboard",
		code: [
			32,
			0,
			72
		]
	},
	{
		target: "Insert",
		label: "Insert",
		category: "keyboard",
		code: [
			32,
			0,
			73
		]
	},
	{
		target: "Delete",
		label: "Delete",
		category: "keyboard",
		code: [
			32,
			0,
			76
		]
	},
	{
		target: "Home",
		label: "Home",
		category: "keyboard",
		code: [
			32,
			0,
			74
		]
	},
	{
		target: "End",
		label: "End",
		category: "keyboard",
		code: [
			32,
			0,
			77
		]
	},
	{
		target: "PgUp",
		label: "PgUp",
		category: "keyboard",
		code: [
			32,
			0,
			75
		]
	},
	{
		target: "PgDn",
		label: "PgDn",
		category: "keyboard",
		code: [
			32,
			0,
			78
		]
	},
	{
		target: "Left",
		label: "Left",
		category: "keyboard",
		code: [
			32,
			0,
			80
		]
	},
	{
		target: "Right",
		label: "Right",
		category: "keyboard",
		code: [
			32,
			0,
			79
		]
	},
	{
		target: "Up",
		label: "Up",
		category: "keyboard",
		code: [
			32,
			0,
			82
		]
	},
	{
		target: "Down",
		label: "Down",
		category: "keyboard",
		code: [
			32,
			0,
			81
		]
	},
	{
		target: "NumLock",
		label: "NumLock",
		category: "keyboard",
		code: [
			32,
			0,
			83
		]
	},
	{
		target: "Num /",
		label: "Num /",
		category: "keyboard",
		code: [
			32,
			0,
			84
		]
	},
	{
		target: "Num *",
		label: "Num *",
		category: "keyboard",
		code: [
			32,
			0,
			85
		]
	},
	{
		target: "Num -",
		label: "Num -",
		category: "keyboard",
		code: [
			32,
			0,
			86
		]
	},
	{
		target: "Num +",
		label: "Num +",
		category: "keyboard",
		code: [
			32,
			0,
			87
		]
	},
	{
		target: "Num .",
		label: "Num .",
		category: "keyboard",
		code: [
			32,
			0,
			99
		]
	},
	{
		target: "Num Enter",
		label: "Num Enter",
		category: "keyboard",
		code: [
			32,
			0,
			88
		]
	},
	{
		target: "Num1",
		label: "Num1",
		category: "keyboard",
		code: [
			32,
			0,
			89
		]
	},
	{
		target: "Num2",
		label: "Num2",
		category: "keyboard",
		code: [
			32,
			0,
			90
		]
	},
	{
		target: "Num3",
		label: "Num3",
		category: "keyboard",
		code: [
			32,
			0,
			91
		]
	},
	{
		target: "Num4",
		label: "Num4",
		category: "keyboard",
		code: [
			32,
			0,
			92
		]
	},
	{
		target: "Num5",
		label: "Num5",
		category: "keyboard",
		code: [
			32,
			0,
			93
		]
	},
	{
		target: "Num6",
		label: "Num6",
		category: "keyboard",
		code: [
			32,
			0,
			94
		]
	},
	{
		target: "Num7",
		label: "Num7",
		category: "keyboard",
		code: [
			32,
			0,
			95
		]
	},
	{
		target: "Num8",
		label: "Num8",
		category: "keyboard",
		code: [
			32,
			0,
			96
		]
	},
	{
		target: "Num9",
		label: "Num9",
		category: "keyboard",
		code: [
			32,
			0,
			97
		]
	},
	{
		target: "Num0",
		label: "Num0",
		category: "keyboard",
		code: [
			32,
			0,
			98
		]
	}
];
var S99_REMAP_ALIASES = {
	"停止": "停止播放",
	"上一首": "上一曲",
	"下一首": "下一曲",
	"暂停/播放": "播放/暂停",
	"邮箱": "邮件",
	"Back": "Backspace",
	"Del": "Delete",
	"Ins": "Insert",
	"CapsLk": "CapsLock",
	"ScrLk": "ScrollLk",
	"NumLk": "NumLock",
	"Num*": "Num *",
	"Num-": "Num -",
	"Num+": "Num +",
	"Num/": "Num /",
	"Num.": "Num .",
	"Print Screen": "Print",
	"Scroll Lock": "ScrollLk",
	"Menu": "App",
	"Left Shift": "LShift",
	"Right Shift": "RShift",
	"Left Ctrl": "LCtrl",
	"Right Ctrl": "RCtrl",
	"Left Alt": "LAlt",
	"Right Alt": "RAlt",
	"Left Win": "LWin",
	"Right Win": "RWin",
	"Num enter": "Num Enter",
	"NumEnter": "Num Enter"
};
function upperKeys(map) {
	const out = /* @__PURE__ */ new Map();
	for (const [k, v] of Object.entries(map)) out.set(k.toUpperCase(), v);
	return out;
}
var MODIFIER_BITS = upperKeys({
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
});
var CONSUMER_BY_NAME = upperKeys({
	"播放/暂停": 205,
	"暂停/播放": 205,
	"上一曲": 182,
	"下一曲": 181,
	"停止": 183,
	"音量+": 233,
	"音量-": 234,
	"静音": 226,
	"邮件": 394,
	"邮箱": 394,
	"主页": 547,
	"计算器": 402,
	"我的电脑": 404,
	"播放器": 387,
	"屏幕亮度+": 111,
	"屏幕亮度-": 112
});
var NAMED_COMBOS = /* @__PURE__ */ new Map([
	["资源管理器", {
		mods: 8,
		usage: 8
	}],
	["运行命令", {
		mods: 8,
		usage: 21
	}],
	["锁定计算机", {
		mods: 8,
		usage: 15
	}],
	["显示桌面", {
		mods: 8,
		usage: 7
	}],
	["撤销", {
		mods: 1,
		usage: 29
	}],
	["保存", {
		mods: 1,
		usage: 22
	}],
	["关闭窗口", {
		mods: 4,
		usage: 61
	}],
	["任务管理器", {
		mods: 3,
		usage: 41
	}],
	["放大视图", {
		mods: 1,
		usage: 46
	}],
	["缩小视图", {
		mods: 1,
		usage: 45
	}]
]);
var MOUSE_BY_NAME = /* @__PURE__ */ new Map([
	["鼠标左键", 1],
	["左键", 1],
	["鼠标右键", 2],
	["右键", 2],
	["鼠标中键", 4],
	["中键", 4],
	["后退", 8],
	["前进", 16]
]);
function buildUsageMap() {
	const map = upperKeys({
		Esc: 41,
		Tab: 43,
		CapsLock: 57,
		CapsLk: 57,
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
		App: 101,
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
		NumLock: 83,
		"Num /": 84,
		"Num*": 85,
		"Num *": 85,
		"Num -": 86,
		"Num +": 87,
		"Num .": 99,
		"Num Enter": 88,
		NumEnter: 88
	});
	for (let i = 0; i < 26; i++) map.set(String.fromCharCode(65 + i), 4 + i);
	for (let i = 1; i <= 9; i++) map.set(String(i), 29 + i);
	map.set("0", 39);
	for (let i = 0; i < 12; i++) map.set(`F${i + 1}`, 58 + i);
	for (let i = 1; i <= 9; i++) map.set(`Num${i}`, 88 + i);
	map.set("Num0", 98);
	return map;
}
var USAGE_BY_NAME = buildUsageMap();
/** first name registered for each usage (insertion order; matches legacy GroupBy first). */
var NAME_BY_USAGE = (() => {
	const map = /* @__PURE__ */ new Map();
	for (const [name, usage] of USAGE_BY_NAME) if (!map.has(usage)) map.set(usage, name);
	return map;
})();
function normalizeName(name) {
	const trimmed = name.trim();
	switch (trimmed.toUpperCase()) {
		case "NUM*": return "Num *";
		case "NUM-": return "Num -";
		case "NUM+": return "Num +";
		case "NUM/": return "Num /";
		case "NUM.": return "Num .";
		case "CAPSLK": return "CapsLock";
		case "INS": return "Insert";
		case "DEL": return "Delete";
		case "BACK": return "Backspace";
		case "SCRLK": return "ScrollLk";
		case "NUMLK": return "NumLock";
		default: return trimmed;
	}
}
function tryUsage(name) {
	const normalized = normalizeName(name);
	const direct = USAGE_BY_NAME.get(normalized.toUpperCase());
	if (direct !== void 0) return direct;
	const upper = normalized.toUpperCase();
	if (upper.length > 1) {
		const first = USAGE_BY_NAME.get(upper.slice(0, 1));
		if (first !== void 0) return first;
	}
	return null;
}
var REMAP_BY_TARGET = (() => {
	const map = /* @__PURE__ */ new Map();
	for (const entry of S99_REMAP_OPTIONS) map.set(entry.target.toUpperCase(), [...entry.code]);
	for (const [alias, target] of Object.entries(S99_REMAP_ALIASES)) {
		const code = map.get(target.toUpperCase());
		if (code) map.set(alias.toUpperCase(), code);
	}
	return map;
})();
var REMAP_BY_CODE = (() => {
	const map = /* @__PURE__ */ new Map();
	for (const entry of S99_REMAP_OPTIONS) map.set(entry.code[0] << 16 | entry.code[1] << 8 | entry.code[2], entry);
	return map;
})();
function remapTryGetByTarget(name) {
	if (!name || !name.trim()) return null;
	const found = REMAP_BY_TARGET.get(name.trim().toUpperCase());
	return found ? [...found] : null;
}
function remapTryGetByCode(b0, b1, b2) {
	return REMAP_BY_CODE.get(b0 << 16 | b1 << 8 | b2) ?? null;
}
/** Factory default table: 128 slots, empty slots = 0x20 0x00 0x00. */
function defaultTable(model) {
	const table = /* @__PURE__ */ new Uint8Array(384);
	for (let i = 0; i < 128; i++) {
		table[i * 3] = 32;
		table[i * 3 + 1] = 0;
		table[i * 3 + 2] = 0;
	}
	for (const key of model.keys) {
		const slot = key.ledIndex;
		if (typeof slot !== "number" || slot < 0 || slot >= 128) continue;
		const code = defaultCode(key);
		table[slot * 3] = code[0];
		table[slot * 3 + 1] = code[1];
		table[slot * 3 + 2] = code[2];
	}
	return table;
}
/** Factory Fn layer: only slots 1-12 carry media keys; the rest are empty (0x00). */
function defaultFnTable() {
	const table = /* @__PURE__ */ new Uint8Array(384);
	const media = [
		404,
		547,
		402,
		387,
		182,
		181,
		205,
		183,
		226,
		234,
		233,
		394
	];
	for (let i = 0; i < media.length; i++) {
		const slot = i + 1;
		table[slot * 3] = 48;
		table[slot * 3 + 1] = media[i] & 255;
		table[slot * 3 + 2] = media[i] >> 8 & 255;
	}
	return table;
}
function defaultCode(key) {
	const code = key.code.trim();
	if (code === "FN" || code === "Fn") return [
		160,
		1,
		0
	];
	const bits = MODIFIER_BITS.get(code.toUpperCase());
	if (bits !== void 0) return [
		32,
		bits,
		0
	];
	if (typeof key.hidUsage === "number" && key.hidUsage > 0 && key.hidUsage <= 255) return [
		32,
		0,
		key.hidUsage
	];
	return [
		32,
		0,
		0
	];
}
/**
* Resolve keyId (`k<index>`) or keyLabel to the model's LED slot.
* `Num Enter` maps to the last Enter key in the model (numpad Enter, slot 111).
*/
function slotForKey(model, keyId, keyLabel) {
	if (keyId && keyId.length > 1 && keyId[0] === "k") {
		const indexText = keyId.slice(1);
		if (/^\d+$/.test(indexText)) {
			const index = Number.parseInt(indexText, 10);
			if (index >= 0 && index < model.keys.length) return model.keys[index].ledIndex ?? null;
		}
	}
	if (!keyLabel || !keyLabel.trim()) return null;
	const normalized = normalizeName(keyLabel);
	if (normalized.toUpperCase() === "NUM ENTER") {
		let numEnter = null;
		for (const key of model.keys) if (key.code.toUpperCase() === "ENTER") numEnter = key;
		if (numEnter && typeof numEnter.ledIndex === "number") return numEnter.ledIndex;
	}
	for (const key of model.keys) if (key.code.toUpperCase() === normalized.toUpperCase() || key.label.toUpperCase() === normalized.toUpperCase()) return key.ledIndex ?? null;
	return null;
}
function isSupportedKeyType(type) {
	return type === 20 || type === 32 || type === 48 || type === 64 || type === 16 || type === 160 || type === 112 || type === 113;
}
function jsonStr(item, name) {
	const value = item[name];
	return typeof value === "string" ? value : null;
}
function jsonInt(item, name, fallback) {
	const value = item[name];
	return typeof value === "number" && Number.isInteger(value) ? value : fallback;
}
/** Encode one binding payload item into the firmware's 3-byte slot code. */
function tryEncodeBinding(item) {
	const category = jsonStr(item, "category") ?? "keyboard";
	const target = (jsonStr(item, "target") ?? jsonStr(item, "label") ?? "").trim();
	const label = jsonStr(item, "label") ?? target;
	if (category === "macro" || target.length > 1 && target[0] === "M" && /[0-9]/.test(target[1])) {
		const macroIndex = parseMacroIndex(target);
		if (macroIndex === null) return {
			ok: false,
			error: `无法识别的宏目标：${target}`
		};
		const playMode = jsonInt(item, "playMode", 1);
		const count = Math.max(1, Math.min(255, jsonInt(item, "count", 1)));
		if (playMode === 1 || playMode === 0) return {
			ok: true,
			code: [
				113,
				macroIndex,
				count
			]
		};
		if (playMode === 4 || playMode === 3) return {
			ok: true,
			code: [
				112,
				macroIndex,
				3
			]
		};
		return {
			ok: true,
			code: [
				112,
				macroIndex,
				1
			]
		};
	}
	const value = item.value;
	if (Array.isArray(value) && value.length === 3) {
		const raw = [
			0,
			0,
			0
		];
		let valid = true;
		for (let i = 0; i < 3; i++) {
			const part = value[i];
			if (typeof part !== "number" || !Number.isInteger(part) || part < 0 || part > 255) {
				valid = false;
				break;
			}
			raw[i] = part;
		}
		if (valid && isSupportedKeyType(raw[0])) {
			if (raw[0] === 20 && raw[2] === 0) raw[2] = 255;
			return {
				ok: true,
				code: raw
			};
		}
		return {
			ok: false,
			error: `S99 无法识别的键值：${target}`
		};
	}
	const byTarget = remapTryGetByTarget(target);
	if (byTarget) return {
		ok: true,
		code: byTarget
	};
	if (label.toUpperCase() !== target.toUpperCase()) {
		const byLabel = remapTryGetByTarget(label);
		if (byLabel) return {
			ok: true,
			code: byLabel
		};
	}
	const mouseMask = MOUSE_BY_NAME.get(target);
	if (category === "mouse" || target.includes("鼠标") || category !== "media" && mouseMask !== void 0) {
		if (mouseMask !== void 0) return {
			ok: true,
			code: [
				16,
				mouseMask,
				0
			]
		};
	}
	const consumer = CONSUMER_BY_NAME.get(target.toUpperCase());
	if (consumer !== void 0) return {
		ok: true,
		code: [
			48,
			consumer & 255,
			consumer >> 8 & 255
		]
	};
	const named = NAMED_COMBOS.get(target);
	if (named) return {
		ok: true,
		code: [
			32,
			named.mods,
			named.usage
		]
	};
	if (target.includes("+")) {
		const parts = target.split("+").map((part) => part.trim()).filter(Boolean);
		if (parts.length >= 2) {
			let mods = 0;
			let ok = true;
			for (let i = 0; i < parts.length - 1; i++) {
				const bit = MODIFIER_BITS.get(parts[i].toUpperCase());
				if (bit === void 0) {
					ok = false;
					break;
				}
				mods |= bit;
			}
			const usage = ok ? tryUsage(parts[parts.length - 1]) : null;
			if (ok && usage !== null) return {
				ok: true,
				code: [
					32,
					mods,
					usage
				]
			};
		}
	}
	const modifier = MODIFIER_BITS.get(target.toUpperCase());
	if (modifier !== void 0) return {
		ok: true,
		code: [
			32,
			modifier,
			0
		]
	};
	const usage = tryUsage(target) ?? tryUsage(label);
	if (usage !== null) return {
		ok: true,
		code: [
			32,
			0,
			usage
		]
	};
	return {
		ok: false,
		error: `S99 暂不支持改键目标：${target}`
	};
}
function parseMacroIndex(target) {
	if (target.length >= 2 && (target[0] === "M" || target[0] === "m") && /^\d+$/.test(target.slice(1))) {
		const index = Number.parseInt(target.slice(1), 10);
		if (index >= 1 && index <= 16) return index - 1;
	}
	return null;
}
/**
* Decode changed slots (diff vs factory defaults) for the frontend.
* Matches S99Keymap.DecodeSlots: unchanged slots are omitted.
*/
function decodeSlots(model, table, defaults) {
	const result = [];
	for (const key of model.keys) {
		const slot = key.ledIndex;
		if (typeof slot !== "number" || slot < 0 || slot >= 128) continue;
		const actual = [
			table[slot * 3] ?? 0,
			table[slot * 3 + 1] ?? 0,
			table[slot * 3 + 2] ?? 0
		];
		const initial = [
			defaults[slot * 3] ?? 0,
			defaults[slot * 3 + 1] ?? 0,
			defaults[slot * 3 + 2] ?? 0
		];
		if (actual[0] === initial[0] && actual[1] === initial[1] && actual[2] === initial[2]) continue;
		const decoded = decodeCode(actual);
		const entry = {
			slot,
			code: `0x${actual[0].toString(16).toUpperCase().padStart(2, "0")}${actual[1].toString(16).toUpperCase().padStart(2, "0")}${actual[2].toString(16).toUpperCase().padStart(2, "0")}`,
			keyLabel: key.code.toUpperCase() === "ENTER" && slot > 100 ? "Num Enter" : key.code,
			category: decoded.category,
			target: decoded.target,
			label: decoded.label,
			changed: true
		};
		if (decoded.playMode !== null) entry.playMode = decoded.playMode;
		if (decoded.count !== null) entry.count = decoded.count;
		result.push(entry);
	}
	return result;
}
function decodeCode(code) {
	const [type, b1, b2] = code;
	const official = remapTryGetByCode(type, b1, b2);
	if (official) return {
		category: official.category,
		target: official.target,
		label: official.label,
		playMode: null,
		count: null
	};
	if (type === 20) {
		const continuous = b2 === 0 || b2 === 255;
		const count = continuous ? 0 : b2;
		const label = continuous ? `火力键 · 间隔 ${b1}ms · 持续` : `火力键 · 间隔 ${b1}ms × ${b2}`;
		return {
			category: "combo",
			target: `fire-${b1}-${count}`,
			label,
			playMode: null,
			count: null
		};
	}
	if (type === 160) return {
		category: "keyboard",
		target: "FN",
		label: "Fn",
		playMode: null,
		count: null
	};
	if (type === 48) {
		const usage = b1 | b2 << 8;
		for (const [name, value] of CONSUMER_BY_NAME) if (value === usage) return {
			category: "media",
			target: name,
			label: name,
			playMode: null,
			count: null
		};
		const label = `Media 0x${usage.toString(16).toUpperCase().padStart(4, "0")}`;
		return {
			category: "media",
			target: label,
			label,
			playMode: null,
			count: null
		};
	}
	if (type === 16) {
		const name = b1 === 1 ? "鼠标左键" : b1 === 2 ? "鼠标右键" : b1 === 4 ? "鼠标中键" : b1 === 8 ? "后退" : b1 === 16 ? "前进" : `鼠标 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
		return {
			category: "mouse",
			target: name,
			label: name,
			playMode: null,
			count: null
		};
	}
	if (type === 112 || type === 113) {
		const index = Math.max(0, Math.min(15, b1));
		const target = `M${index + 1}`;
		if (type === 113) return {
			category: "macro",
			target,
			label: `宏 ${index + 1}`,
			playMode: 1,
			count: Math.max(1, b2)
		};
		const mode = b2 === 3 ? 4 : 2;
		return {
			category: "macro",
			target,
			label: `宏 ${index + 1}`,
			playMode: mode,
			count: 1
		};
	}
	if (type === 32) {
		if (b1 !== 0 && b2 === 0) {
			const name = b1 === 1 ? "LCtrl" : b1 === 2 ? "LShift" : b1 === 4 ? "LAlt" : b1 === 8 ? "LWin" : b1 === 16 ? "RCtrl" : b1 === 32 ? "RShift" : b1 === 64 ? "RAlt" : b1 === 128 ? "RWin" : `Modifier 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
			return {
				category: "keyboard",
				target: name,
				label: name,
				playMode: null,
				count: null
			};
		}
		if (b2 === 0) {
			const label = `HID 0x${b1.toString(16).toUpperCase().padStart(2, "0")}`;
			return {
				category: "keyboard",
				target: label,
				label,
				playMode: null,
				count: null
			};
		}
		const keyName = NAME_BY_USAGE.get(b2) ?? `HID 0x${b2.toString(16).toUpperCase().padStart(2, "0")}`;
		if (b1 === 0) return {
			category: "keyboard",
			target: keyName,
			label: keyName,
			playMode: null,
			count: null
		};
		const combo = `${b1 === 1 ? "Ctrl" : b1 === 2 ? "Shift" : b1 === 3 ? "Ctrl+Shift" : b1 === 4 ? "Alt" : b1 === 8 ? "Win" : `0x${b1.toString(16).toUpperCase().padStart(2, "0")}`}+${keyName}`;
		return {
			category: "combo",
			target: combo,
			label: combo,
			playMode: null,
			count: null
		};
	}
	const hex = `0x${type.toString(16).toUpperCase().padStart(2, "0")}${b1.toString(16).toUpperCase().padStart(2, "0")}${b2.toString(16).toUpperCase().padStart(2, "0")}`;
	return {
		category: "command",
		target: hex,
		label: `功能 ${hex}`,
		playMode: null,
		count: null
	};
}
function encodeMacroStep(key, isMouse, isDown) {
	if (isMouse || MOUSE_BY_NAME.has(key)) {
		const mask = MOUSE_BY_NAME.get(key);
		if (mask === void 0) return null;
		return {
			flags: 1 | (isDown ? 128 : 0),
			keyCode: mask
		};
	}
	const modifier = MODIFIER_BITS.get(key.toUpperCase());
	if (modifier !== void 0) return {
		flags: 9 | (isDown ? 128 : 0),
		keyCode: modifier
	};
	const usage = tryUsage(key);
	if (usage !== null) return {
		flags: 10 | (isDown ? 128 : 0),
		keyCode: usage
	};
	return null;
}
/**
* Pack all 16 macro slots exactly like S99Keymap.EncodeMacros.
* Each `macros` element: { entries: [{ key, isDown, isMouse, delayMs }] }.
* Empty macros carry only an address (no ActionHeader).
*/
function encodeMacros(macrosElement) {
	const macros = [];
	if (Array.isArray(macrosElement)) for (const macroEl of macrosElement) {
		const events = [];
		if (macroEl && typeof macroEl === "object" && !Array.isArray(macroEl)) {
			const entries = macroEl.entries;
			if (Array.isArray(entries)) for (const entry of entries) {
				if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
				const item = entry;
				const key = typeof item.key === "string" ? item.key : "";
				if (!key.trim()) continue;
				const isDown = typeof item.isDown === "boolean" ? item.isDown : true;
				const step = encodeMacroStep(key, typeof item.isMouse === "boolean" ? item.isMouse : false, isDown);
				if (!step) continue;
				const rawDelay = typeof item.delayMs === "number" && Number.isInteger(item.delayMs) ? item.delayMs : 0;
				const delay = Math.max(0, Math.min(65535, rawDelay));
				events.push({
					delay,
					flags: step.flags,
					keyCode: step.keyCode
				});
			}
		}
		macros.push(events);
	}
	while (macros.length < 16) macros.push([]);
	if (macros.length > 16) macros.length = 16;
	const macroCount = macros.length;
	const totalEvents = macros.reduce((sum, m) => sum + m.length, 0);
	const useLen = 16 + 2 * macroCount + 4 * macroCount + 4 * totalEvents;
	const buffer = [];
	const u16 = (v) => {
		buffer.push(v & 255, v >> 8 & 255);
	};
	u16(21930);
	u16(useLen);
	u16(macroCount);
	for (let i = 0; i < 10; i++) buffer.push(0);
	const addressPos = buffer.length;
	for (let i = 0; i < macroCount; i++) buffer.push(0, 0);
	let actionIndex = 16 + 2 * macroCount;
	for (let i = 0; i < macroCount; i++) {
		const events = macros[i];
		buffer[addressPos + i * 2] = actionIndex & 255;
		buffer[addressPos + i * 2 + 1] = actionIndex >> 8 & 255;
		if (events.length === 0) continue;
		const size = events.length;
		buffer.push(size & 255, size >> 8 & 255, size >> 8 & 255, size >> 16 & 255);
		for (const event of events) {
			u16(event.delay);
			buffer.push(event.flags, event.keyCode);
		}
		actionIndex += 4 + events.length * 4;
	}
	return Uint8Array.from(buffer);
}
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
var S99_WIRELESS_BLOCK_SETTLE_MS = 1e3;
var S99_EVISION_WIRELESS_PROBE_TIMEOUT_MS = 1300;
/**
* Wired 有线加速 pump period: measured whole-frame send time + headroom, bounded
* to 20..62 ms. Without a measurement yet it keeps the normal 62 ms cadence.
*/
function resolveS99WiredOcPeriodMs(measuredFrameMs = 0) {
	if (!Number.isFinite(measuredFrameMs) || measuredFrameMs <= 0) return 62;
	return Math.min(62, Math.max(20, Math.ceil(measuredFrameMs) + 8));
}
var S99_FACTORY_RESET_SETTLE_MS = 3e3;
var S99_DEVICE_POLL_INTERVAL_MS = 2e3;
var S99_BATTERY_POLL_INTERVAL_MS = 15e3;
var S99_VENDOR_ID = 12815;
var S99_WIRED_PRODUCT_ID = 20565;
var S99_WIRELESS_PRODUCT_ID = 20616;
var S99_COMMAND_INTERFACE_PATH_HINT = "mi_01&col01";
/** UI brightness 0..100% -> device FunctionInfo[2] 0..4 scale (round-half-even). */
function quantizeBrightness(brightness) {
	return Math.max(0, Math.min(4, roundEven(Math.max(0, Math.min(100, brightness)) / 25)));
}
/** UI speed 0..100% -> device FunctionInfo[3] inverted 0..4 scale (UI 4 -> raw 0). */
function quantizeSpeedRaw(speed) {
	const ui = Math.max(0, Math.min(4, roundEven(Math.max(0, Math.min(100, speed)) / 25)));
	return Math.max(0, Math.min(4, 4 - ui));
}
function sleep$1(ms) {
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
		if (wait > 0) await sleep$1(wait);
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
			if (spacing > 0) await sleep$1(spacing);
			return response;
		} catch (error) {
			lastError = error;
			const message = error instanceof Error ? error.message : String(error);
			const isTimeout = message.includes("读取超时");
			this.emit(`read attempt ${attempt}/${attempts} cmd=${cmd} off=${offset} failed: ${message}`);
			if (!isTimeout || attempt >= attempts) throw error;
			if (this.timing.readGapMs > 0) await sleep$1(this.timing.readGapMs);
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
				if (this.timing.wirelessBlockSettleMs > 0) await sleep$1(this.timing.wirelessBlockSettleMs);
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
				if (gap > 0 && offset + len < rgbTable.length) await sleep$1(gap);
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
			await Promise.race([this.gate.catch(() => void 0), sleep$1(500)]);
		} catch {}
		try {
			this.connection.close();
		} catch {}
	}
};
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
// module-src/keyboard-s99/main/node/s99-device.ts
/**
* VGN S99 Node HID device layer: probe/identity, firmware + battery polling,
* lighting state, FunctionInfo, custom table and static writes aligned with the
* device S99 / web driver (static control, cmd 5/6/10/11/8/9/38/39/26).
* Realtime music/GIF streaming uses streaming cmd 0x12:
*  - both transports first write FunctionInfo mode 29 then mode 254 (reference S99
*    sequence; preserving current brightness/speed/colour and [28] light switch);
*  - both transports use the VGN S99 controller framing: incrementing requestCode +
*    Stop-and-Wait ACK matched by the echoed requestCode, cmd 0xff = NACK;
*  - 2.4G (PID 0x5088): reference player v1.1.0 settings — 131-slot table (393B), chunk 56,
*    1 ms page gap, 350 ms ACK timeout, 1200 ms cooldown, 1300 ms cmd 26 probe,
*    2..5 s degraded backoff;
*  - wired (PID 0x5055): same 131-slot table (393B) so numpad/side keys light too,
*    5 pages of 56/56/56/56/31 bytes with no extra inter-page gap, continuous
*    frame pushes (no idle keepalive), no cmd 0x13 end command.
*/
var MODE_TABLE = [
	{
		id: "6",
		name: "常亮",
		raw: 6,
		speed: false,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "1",
		name: "随波逐流",
		raw: 1,
		speed: true,
		color: true,
		chroma: true,
		direction: true
	},
	{
		id: "2",
		name: "彩云纷飞",
		raw: 2,
		speed: true,
		color: true,
		chroma: true,
		direction: true
	},
	{
		id: "3",
		name: "峰回路转",
		raw: 3,
		speed: true,
		color: true,
		chroma: true,
		direction: true
	},
	{
		id: "4",
		name: "光之审判",
		raw: 4,
		speed: true,
		color: false,
		chroma: false,
		direction: false
	},
	{
		id: "5",
		name: "呼吸",
		raw: 5,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "7",
		name: "踏雪无痕",
		raw: 7,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "8",
		name: "泛起涟漪",
		raw: 8,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "9",
		name: "奔逸绝尘",
		raw: 9,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "10",
		name: "暗流涌动",
		raw: 10,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "11",
		name: "百花争艳",
		raw: 11,
		speed: true,
		color: false,
		chroma: false,
		direction: false
	},
	{
		id: "12",
		name: "流星赶月",
		raw: 12,
		speed: true,
		color: false,
		chroma: false,
		direction: false
	},
	{
		id: "13",
		name: "大鹏展翅",
		raw: 13,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "14",
		name: "川流不息",
		raw: 14,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "15",
		name: "落雨纷纷",
		raw: 15,
		speed: true,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "16",
		name: "左右逢源",
		raw: 16,
		speed: false,
		color: true,
		chroma: true,
		direction: false
	},
	{
		id: "17",
		name: "众志成城",
		raw: 17,
		speed: false,
		color: false,
		chroma: false,
		direction: false
	},
	{
		id: "18",
		name: "速度激情",
		raw: 18,
		speed: false,
		color: false,
		chroma: false,
		direction: false
	},
	{
		id: "19",
		name: "自定义",
		raw: 19,
		speed: false,
		color: true,
		chroma: false,
		direction: false
	}
];
function modeFor(effectId) {
	if (effectId === "static") return MODE_TABLE.find((m) => m.raw === 6) ?? null;
	if (effectId === "perkey") return MODE_TABLE.find((m) => m.raw === 19) ?? null;
	const byId = MODE_TABLE.find((m) => m.id === effectId);
	if (byId) return byId;
	if (effectId && /^\d+$/.test(effectId)) {
		const raw = Number.parseInt(effectId, 10);
		return MODE_TABLE.find((m) => m.raw === raw) ?? null;
	}
	return null;
}
function rawModeFor(effectId) {
	return modeFor(effectId)?.raw ?? 6;
}
function allZero$1(bytes) {
	for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return false;
	return true;
}
function anyNonZero(bytes) {
	for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return true;
	return false;
}
function sameBytes(a, b) {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}
function clampByte(value) {
	return Math.max(0, Math.min(255, Math.round(value)));
}
/** reference player streaming health: 1200ms first-timeout cooldown, 2..5s degraded backoff. */
var STREAM_TIMEOUT_COOLDOWN_MS = 1200;
var STREAM_BACKOFF_MIN_MS = 2e3;
var STREAM_BACKOFF_MAX_MS = 5e3;
/** Raw firmware mode for "音乐律动" selected in 参照客户端 before engine start. */
var STREAM_MUSIC_MODE_RAW = 29;
/** Let the firmware finish switching modes before the next cmd 6 / first 0x12 page. */
var STREAM_MODE_SETTLE_MS = 80;
/**
* Static lighting operations aligned with device static control. All public
* operations serialize through `withGate`
* (legacy SemaphoreSlim(1,1)); ShowFrame/StopStream/Apply/FunctionInfo never overlap.
*/
var S99Lighting = class {
	protocol;
	gate = Promise.resolve();
	info = /* @__PURE__ */ new Uint8Array(48);
	infoLoaded = false;
	streamPrepared = false;
	streamBrightness = 100;
	state = {
		mode: "static",
		effectId: "1",
		params: {},
		colors: /* @__PURE__ */ new Map(),
		brightness: 100,
		speed: 50,
		direction: "none"
	};
	lastFrameSendMs = 0;
	lastPayloadBytes = 0;
	/** Bumped by Apply/StopStream so a frame that entered ShowFrame before the stop
	* can detect the cancellation after acquiring the gate and skip the send. */
	streamEpoch = 0;
	disposed = false;
	streamCooldownUntil = 0;
	streamBackoffMs = STREAM_BACKOFF_MIN_MS;
	streamConsecutiveTimeouts = 0;
	streamProbeFailures = 0;
	streamNeedProbe = false;
	lastFrameTable = null;
	pageDelayMs = 5;
	fullFrameMode = true;
	wirelessPaletteSize = 0;
	lastFramePages = 1;
	lastFrameGroups = 0;
	constructor(protocol) {
		this.protocol = protocol;
		this.initDefaultInfo();
	}
	get wireless() {
		return this.protocol.wireless;
	}
	get ledCount() {
		return 128;
	}
	get lastFramePayloadBytes() {
		return this.lastPayloadBytes;
	}
	get lastFrameSentAtMs() {
		return this.lastFrameSendMs;
	}
	set brightnessPercent(value) {
		this.streamBrightness = Math.max(0, Math.min(100, Math.round(value)));
	}
	get brightnessPercent() {
		return this.streamBrightness;
	}
	withGate(task) {
		const previous = this.gate;
		let release;
		this.gate = new Promise((resolve) => {
			release = resolve;
		});
		return previous.then(async () => {
			try {
				if (this.disposed) throw new Error("S99 lighting was disposed");
				return await task();
			} finally {
				release();
			}
		});
	}
	initDefaultInfo() {
		const info = /* @__PURE__ */ new Uint8Array(48);
		info[1] = 6;
		info[2] = 4;
		info[3] = 2;
		info[4] = 0;
		info[5] = 0;
		info[6] = 255;
		info[7] = 51;
		info[8] = 102;
		info[9] = 0;
		info[10] = 255;
		info[11] = 51;
		info[12] = 102;
		info[13] = 88;
		info[14] = 2;
		info[20] = 0;
		info[21] = 0;
		info[22] = 0;
		info[27] = 0;
		info[28] = 0;
		info[33] = 0;
		this.info = info;
	}
	writeColor(offset, color) {
		this.info[offset] = color.r;
		this.info[offset + 1] = color.g;
		this.info[offset + 2] = color.b;
	}
	async tryReadInfo() {
		try {
			const read = await this.protocol.readFunctionInfo();
			if (read.length !== 48 || allZero$1(read)) return false;
			this.info = read;
			this.infoLoaded = true;
			return true;
		} catch {
			return false;
		}
	}
	async ensureInfo() {
		if (this.infoLoaded) return;
		if (!await this.tryReadInfo()) throw new Error("无法读取键盘功能信息，已取消写入以保护键盘现有设置");
	}
	/** Read cmd 5 back and require the fields we just wrote to match. */
	async verifyFunctionInfo(expected, action) {
		const read = await this.protocol.readFunctionInfo();
		if (read.length !== 48) throw new Error(`${action}后读回功能信息失败（长度 ${read.length}）`);
		for (const [offset, value] of expected) if (read[offset] !== (value & 255)) throw new Error(`${action}后读回不一致：字节[${offset}] 期望 0x${value.toString(16).padStart(2, "0")}，实际 0x${read[offset].toString(16).padStart(2, "0")}`);
		this.info = read;
		this.infoLoaded = true;
	}
	/** Read a 384B table back (cmd 10/8/38) and compare the transferable bytes. */
	async verifyTable(readCmd, expected, action) {
		const read = await this.protocol.readBlock(readCmd, 384);
		const length = this.protocol.wireless ? Math.min(expected.length, 360) : Math.min(expected.length, 384);
		for (let i = 0; i < length; i++) if (read[i] !== expected[i]) throw new Error(`${action}后读回不一致：偏移 ${i} 期望 0x${expected[i].toString(16).padStart(2, "0")}，实际 0x${read[i].toString(16).padStart(2, "0")}`);
	}
	/** 连接后主动读一次功能信息；失败不落默认值，避免后续写回未知字段。 */
	async initialize() {
		return this.withGate(async () => this.tryReadInfo());
	}
	resetStreamHealth() {
		this.streamCooldownUntil = 0;
		this.streamBackoffMs = STREAM_BACKOFF_MIN_MS;
		this.streamConsecutiveTimeouts = 0;
		this.streamProbeFailures = 0;
		this.streamNeedProbe = false;
		this.lastFrameTable = null;
	}
	registerStreamFailure(error) {
		const name = error instanceof Error ? error.name : "";
		const message = error instanceof Error ? error.message : String(error);
		const now = Date.now();
		let degraded = false;
		if (name === "S99EvisionRejectedError") {
			const wait = this.streamBackoffMs;
			this.streamBackoffMs = Math.min(STREAM_BACKOFF_MAX_MS, Math.round(this.streamBackoffMs * 1.5));
			this.streamCooldownUntil = now + wait;
			this.streamConsecutiveTimeouts = 0;
			degraded = true;
		} else if (name === "S99EvisionTimeoutError") {
			this.streamConsecutiveTimeouts++;
			if (this.streamConsecutiveTimeouts >= 2) {
				const wait = this.streamBackoffMs;
				this.streamBackoffMs = Math.min(STREAM_BACKOFF_MAX_MS, Math.round(this.streamBackoffMs * 1.5));
				this.streamCooldownUntil = now + wait;
				degraded = true;
			} else this.streamCooldownUntil = now + STREAM_TIMEOUT_COOLDOWN_MS;
		} else {
			this.streamCooldownUntil = now + STREAM_TIMEOUT_COOLDOWN_MS;
			degraded = true;
		}
		this.streamNeedProbe = this.protocol.wireless;
		if (!this.streamPrepared || degraded) this.streamPrepared = false;
		this.lastFrameTable = null;
		console.warn(`[s99-node] stream failure: ${message}; cooldown=${Math.max(0, this.streamCooldownUntil - now)}ms`);
	}
	/** Cached static/effect mode to restore after leaving mode 29/254. */
	cachedLightingMode() {
		if (this.state.mode === "off") return 20;
		if (this.state.effectId === "perkey") return 19;
		if (this.state.mode === "static") return 6;
		if (this.state.effectId) return rawModeFor(this.state.effectId);
		return 6;
	}
	/**
	* Must be called with the gate held. End the streaming push and repair the
	* mode-254 cache so later static writes never persist 254. On wired the reference
	* S99 controller and reference player send no 0x13; stopStream restores the cached
	* lighting mode via cmd 6 directly, while callers that write FunctionInfo
	* themselves pass restoreHardware=false to avoid a duplicate cmd 6.
	*/
	async endStreamIfActive(restoreHardware = false) {
		const wasStreaming = this.streamPrepared;
		if (this.info[1] === 254 || this.info[1] === STREAM_MUSIC_MODE_RAW) this.info[1] = this.cachedLightingMode();
		if (restoreHardware && wasStreaming) try {
			await this.protocol.writeFunctionInfo(this.info);
		} catch (error) {
			console.warn(`[s99-node] stream stop mode restore failed: ${error instanceof Error ? error.message : String(error)}`);
		}
		this.streamPrepared = false;
		this.resetStreamHealth();
	}
	/** Explicitly stop realtime output: ends the stream and restores the cached lighting mode. */
	async stopStream() {
		this.streamEpoch++;
		await this.withGate(async () => {
			try {
				await this.endStreamIfActive(true);
			} catch {}
		});
	}
	async apply(request) {
		this.streamEpoch++;
		return this.withGate(async () => {
			try {
				await this.endStreamIfActive();
				await this.ensureInfo();
				const colors = request.colors ?? /* @__PURE__ */ new Map();
				let color = WHITE;
				for (const c of colors.values()) {
					color = c;
					break;
				}
				const brightness = Math.max(0, Math.min(100, Math.round(request.brightness ?? 100)));
				const speed = Math.max(0, Math.min(100, Math.round(request.speed ?? 50)));
				const direction = request.direction ?? "none";
				const params = request.params ?? {};
				if (request.mode === "off") {
					this.info[1] = 20;
					await this.protocol.writeFunctionInfo(this.info);
					await this.verifyFunctionInfo([[1, 20]], "关闭灯效");
					this.state = {
						mode: "off",
						effectId: null,
						params: {},
						colors: new Map(colors),
						brightness,
						speed,
						direction
					};
					return {
						success: true,
						message: ""
					};
				}
				if (request.effectId === "perkey" || request.mode === "static" && colors.size > 1) {
					const table = /* @__PURE__ */ new Uint8Array(384);
					for (const [led, c] of colors) {
						if (led < 0 || led >= 128) continue;
						table[led * 3] = c.r;
						table[led * 3 + 1] = c.g;
						table[led * 3 + 2] = c.b;
					}
					await this.protocol.writeCustomTable(table, false);
					this.info[1] = 19;
					this.info[5] = 0;
					this.info[2] = quantizeBrightness(brightness);
					await this.protocol.writeFunctionInfo(this.info);
					await this.verifyFunctionInfo([
						[1, 19],
						[5, 0],
						[2, this.info[2]]
					], "逐键灯效");
					await this.verifyTable(10, table, "逐键灯效");
					this.state = {
						mode: "static",
						effectId: "perkey",
						params: { ...params },
						colors: new Map(colors),
						brightness,
						speed,
						direction
					};
					return {
						success: true,
						message: ""
					};
				}
				if (request.mode === "static") {
					this.info[1] = 6;
					this.info[2] = quantizeBrightness(brightness);
					this.info[5] = 0;
					this.writeColor(6, color);
					await this.protocol.writeFunctionInfo(this.info);
					await this.verifyFunctionInfo([
						[1, 6],
						[2, this.info[2]],
						[5, 0],
						[6, color.r],
						[7, color.g],
						[8, color.b]
					], "静态灯效");
					this.state = {
						mode: "static",
						effectId: "static",
						params: { ...params },
						colors: new Map(colors),
						brightness,
						speed,
						direction
					};
					return {
						success: true,
						message: ""
					};
				}
				const effectId = request.effectId ?? "6";
				const meta = modeFor(effectId);
				if (!meta) return {
					success: false,
					message: `不支持的灯效：${String(effectId)}`
				};
				const mode = meta.raw;
				const rainbow = (params.rainbow ?? 0) > .5 && meta?.chroma === true;
				this.info[1] = mode;
				this.info[2] = quantizeBrightness(brightness);
				if (meta?.speed === true) this.info[3] = quantizeSpeedRaw(speed);
				if (meta?.direction === true) this.info[4] = direction === "right" ? 1 : 0;
				if (meta?.chroma === true) this.info[5] = rainbow ? 1 : 0;
				if (meta?.color === true && !rainbow) this.writeColor(6, color);
				await this.protocol.writeFunctionInfo(this.info);
				const expected = [[1, mode], [2, this.info[2]]];
				if (meta?.speed === true) expected.push([3, this.info[3]]);
				if (meta?.direction === true) expected.push([4, this.info[4]]);
				if (meta?.chroma === true) expected.push([5, this.info[5]]);
				if (meta?.color === true && !rainbow) expected.push([6, color.r], [7, color.g], [8, color.b]);
				await this.verifyFunctionInfo(expected, `灯效 ${effectId}`);
				this.state = {
					mode: "effect",
					effectId,
					params: { ...params },
					colors: new Map(colors),
					brightness,
					speed,
					direction
				};
				return {
					success: true,
					message: ""
				};
			} catch (error) {
				return {
					success: false,
					message: error instanceof Error ? error.message : String(error)
				};
			}
		});
	}
	/**
	* streaming realtime output for S99:
	*  - first frame on both transports mirrors reference S99: cmd 6 mode 29 (preserving
	*    current brightness/speed/colour, chroma off) -> settle -> cmd 6 mode 254 ->
	*    settle; on 2.4G this also satisfies reference player's pre-set mode 254 requirement;
	*  - 2.4G: reference player v1.1.0 path — 131-slot RGB888 table (393B), chunk 56,
	*    1 ms gap, 350 ms ACK timeout, incrementing requestCode + Stop-and-Wait ACK;
	*    link recovery uses the 1300 ms cmd 26 probe and 2..5 s degraded backoff;
	*  - wired: reference client S99 0x12 controller transport, full 131-slot RGB888 table
	*    (393B, 8 pages) so numpad/side LEDs 96..111 are included, continuous frame
	*    pushes with no extra inter-page gap and no keepalive;
	*  - 2.4G skips identical consecutive frames (reference player idle-sleep behaviour);
	*    wired resends identical frames like the reference controller does;
	*  - NACK/timeout aborts the rest of the frame and enters cooldown/backoff (wireless
	*    also probes cmd 26 before retrying); packets are never replayed.
	*/
	async showFrame(colors) {
		const epoch = this.streamEpoch;
		return this.withGate(async () => {
			if (this.disposed) throw new Error("S99 lighting was disposed");
			if (epoch !== this.streamEpoch) return;
			const now = Date.now();
			if (now < this.streamCooldownUntil) throw new Error(`S99 实时灯效冷却中，约 ${Math.ceil((this.streamCooldownUntil - now) / 100) / 10}s 后重试`);
			if (this.protocol.wireless && this.streamNeedProbe) {
				let responded = false;
				try {
					responded = await this.protocol.probeWirelessLink();
				} catch {
					responded = false;
				}
				if (!responded) {
					this.streamProbeFailures++;
					const wait = this.streamBackoffMs;
					this.streamBackoffMs = Math.min(STREAM_BACKOFF_MAX_MS, Math.round(this.streamBackoffMs * 1.5));
					this.streamCooldownUntil = Date.now() + wait;
					this.streamPrepared = false;
					this.lastFrameTable = null;
					throw new Error(`S99 2.4G 实时灯效探活无响应（连续 ${this.streamProbeFailures} 次），已退避`);
				}
				this.streamNeedProbe = false;
				this.streamProbeFailures = 0;
			}
			if (!this.streamPrepared) try {
				await this.ensureInfo();
				const restoreMode = this.cachedLightingMode();
				this.info[1] = STREAM_MUSIC_MODE_RAW;
				this.info[5] = 0;
				await this.protocol.writeFunctionInfo(this.info);
				await sleep$1(STREAM_MODE_SETTLE_MS);
				this.info[1] = 254;
				try {
					await this.protocol.writeFunctionInfo(this.info);
				} catch (error) {
					this.info[1] = restoreMode;
					try {
						await this.protocol.writeFunctionInfo(this.info);
					} catch {}
					throw error;
				}
				await sleep$1(STREAM_MODE_SETTLE_MS);
				this.streamPrepared = true;
			} catch (error) {
				this.registerStreamFailure(error);
				throw error;
			}
			const wireless = this.protocol.wireless;
			const table = /* @__PURE__ */ new Uint8Array(393);
			const scale = Math.max(0, Math.min(100, this.streamBrightness)) / 100;
			for (const [led, c] of colors) {
				if (led < 0 || led >= 131) continue;
				const offset = led * 3;
				table[offset] = scale >= .999 ? clampByte(c.r) : clampByte(c.r * scale);
				table[offset + 1] = scale >= .999 ? clampByte(c.g) : clampByte(c.g * scale);
				table[offset + 2] = scale >= .999 ? clampByte(c.b) : clampByte(c.b * scale);
			}
			if (wireless && this.lastFrameTable && sameBytes(this.lastFrameTable, table)) return;
			const started = performance.now();
			try {
				await this.protocol.sendEvisionColors(table, 56, wireless ? 1 : 0);
			} catch (error) {
				this.registerStreamFailure(error);
				throw error;
			}
			this.streamBackoffMs = STREAM_BACKOFF_MIN_MS;
			this.streamConsecutiveTimeouts = 0;
			this.streamProbeFailures = 0;
			this.streamNeedProbe = false;
			this.lastFrameTable = Uint8Array.from(table);
			this.lastFrameSendMs = Math.round(performance.now() - started);
			this.lastFramePages = Math.ceil(table.length / 56);
			this.lastPayloadBytes = table.length;
		});
	}
	/** Read back FunctionInfo (cmd 5) and refresh the cache. */
	async readFunctionInfo() {
		return this.withGate(async () => {
			const read = await this.protocol.readFunctionInfo();
			if (read.length === 48 && anyNonZero(read)) {
				this.info = read;
				this.infoLoaded = true;
			}
			return read;
		});
	}
	/** Read back the custom colour table (cmd 10, 384B). */
	async readCustomTable() {
		return this.withGate(async () => this.protocol.readBlock(10, 384));
	}
	async applySettingsEx(sleepUnits30s, sixKeyRollover, smartSpeed, pollingRate, macMode, wasdSwap) {
		await this.withGate(async () => {
			await this.endStreamIfActive();
			await this.ensureInfo();
			if (sleepUnits30s <= 0) {
				this.info[13] = 255;
				this.info[14] = 255;
			} else {
				const seconds = Math.max(0, Math.min(65534, sleepUnits30s * 30));
				this.info[13] = seconds & 255;
				this.info[14] = seconds >> 8 & 255;
			}
			this.info[20] = sixKeyRollover ? 0 : 1;
			this.info[33] = smartSpeed ? 1 : 0;
			this.info[22] = Math.max(0, Math.min(3, pollingRate));
			this.info[27] = macMode ? 1 : 0;
			if (wasdSwap !== null) this.info[19] = wasdSwap ? 1 : 0;
			await this.protocol.writeFunctionInfo(this.info);
			const expected = [
				[13, this.info[13]],
				[14, this.info[14]],
				[20, this.info[20]],
				[33, this.info[33]],
				[22, this.info[22]],
				[27, this.info[27]]
			];
			if (wasdSwap !== null) expected.push([19, this.info[19]]);
			await this.verifyFunctionInfo(expected, "键盘设置");
		});
	}
	/** Write one FunctionInfo byte (e.g. Win lock [21]); validates offset 0..47. */
	async setFunctionByte(offset, value) {
		if (offset < 0 || offset >= 48) throw new RangeError(`FunctionInfo offset out of range: ${offset}`);
		await this.withGate(async () => {
			await this.endStreamIfActive();
			await this.ensureInfo();
			this.info[offset] = value & 255;
			await this.protocol.writeFunctionInfo(this.info);
			await this.verifyFunctionInfo([[offset, this.info[offset]]], `功能字节 ${offset}`);
		});
	}
	/** Read one keymap layer table (cmd 8 = default, cmd 38 = Fn). */
	async readKeymapLayer(layer) {
		const cmd = layer === 0 ? 8 : 38;
		const table = await this.protocol.readBlock(cmd, 384);
		if (layer === 0 && allZero$1(table)) throw new Error("读取默认层键位失败（返回全零表）");
		return table;
	}
	async writeKeymapLayer(layer, table) {
		const cmd = layer === 0 ? 9 : 39;
		const readCmd = layer === 0 ? 8 : 38;
		await this.protocol.writeBlock(cmd, table);
		await this.verifyTable(readCmd, table, layer === 0 ? "默认层键位" : "Fn 层键位");
	}
	async writeMacroTable(payload) {
		await this.protocol.writeMacro(payload);
	}
	async writeCustomTableForPerKey(table) {
		await this.protocol.writeCustomTable(table, false);
	}
	async readPower() {
		return this.protocol.readPower();
	}
	async restoreFactory() {
		await this.withGate(async () => {
			await this.endStreamIfActive();
			await this.protocol.restoreFactory();
			await sleep$1(S99_FACTORY_RESET_SETTLE_MS);
			this.infoLoaded = false;
			try {
				await this.tryReadInfo();
			} catch {}
			await sleep$1(100);
			try {
				await this.protocol.readBlock(10, 384);
			} catch {}
			await sleep$1(100);
			try {
				await this.protocol.readBlock(8, 384);
				await this.protocol.readBlock(38, 384);
			} catch {}
			await sleep$1(100);
		});
	}
	setStreamTuning(options) {
		if (options.pageDelayMs !== void 0) this.pageDelayMs = Math.max(0, Math.min(30, Math.round(options.pageDelayMs)));
		if (options.paletteSize !== void 0) this.wirelessPaletteSize = Math.max(0, Math.min(32, Math.round(options.paletteSize)));
		if (options.brightnessPercent !== void 0) this.brightnessPercent = options.brightnessPercent;
		if (options.fullFrameMode !== void 0) this.fullFrameMode = options.fullFrameMode;
	}
	diagnostics() {
		return {
			pageDelayMs: this.pageDelayMs,
			paletteSize: this.wirelessPaletteSize,
			fullFrameMode: this.fullFrameMode,
			brightnessPercent: this.streamBrightness,
			lastFramePages: this.lastFramePages,
			lastFrameGroups: this.lastFrameGroups,
			lastFramePayloadBytes: this.lastPayloadBytes,
			lastFrameSendMs: this.lastFrameSendMs,
			isWired: !this.protocol.wireless
		};
	}
	get isStreamPrepared() {
		return this.streamPrepared;
	}
	get currentState() {
		return this.state;
	}
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		try {
			await Promise.race([this.gate.catch(() => void 0), sleep$1(500)]);
		} catch {}
	}
};
var S99_MODEL_ID = "vgn-s99";
function parseIntAuto(text) {
	const trimmed = text.trim();
	if (/^0x[0-9a-f]+$/i.test(trimmed)) return Number.parseInt(trimmed.slice(2), 16);
	return Number.parseInt(trimmed, 10);
}
/**
* Physical identity: legacy VgnS99Module uses `model:{WiredVendorId:X4}:{model.Id}`
* (wired and 2.4G interfaces of one unit share it, wired is preferred).
* deviceId = `kb:` + first 12 hex chars of SHA-256(identity) (S99Device.CreateAsync).
*/
function s99Identity(model) {
	return `model:${(Number.isFinite(parseIntAuto(model.wiredVid)) ? parseIntAuto(model.wiredVid) : S99_VENDOR_ID).toString(16).toUpperCase().padStart(4, "0")}:${model.id || S99_MODEL_ID}`;
}
var S99Device = class S99Device {
	protocol;
	lighting;
	id;
	identity;
	interfacePath;
	wired;
	connection;
	vendorId;
	productId;
	model;
	ledCount;
	firmware = "未知";
	batteryPercent = null;
	charging = false;
	connected = true;
	closed = false;
	changeEmitter = null;
	batteryTimer = null;
	batteryLoop = null;
	batteryWake = null;
	batteryStopped = false;
	constructor(model, iface, wireless, identity, connection) {
		this.model = model;
		this.identity = identity;
		this.interfacePath = iface.path;
		this.wired = !wireless;
		this.connection = wireless ? "wireless" : "wired";
		this.vendorId = iface.vendorId;
		this.productId = iface.productId;
		this.ledCount = model.ledCount || 128;
		this.id = `kb:${hidIdentityHash(identity)}`;
		this.protocol = new S99Protocol(connection, wireless, { log: (line) => console.warn(`[s99-node] hid ${line}`) });
		this.lighting = new S99Lighting(this.protocol);
	}
	static setChangeEmitter(device, callback) {
		device.changeEmitter = callback;
	}
	emitChanged() {
		try {
			this.changeEmitter?.();
		} catch {}
	}
	/**
	* Probe the S99 interfaces (VID 0x320F, usage page 0xFF1C / usage 0x92,
	* PID 0x5055 wired or 0x5088 2.4G). Wired is preferred when both are present;
	* the two PIDs of one physical unit are merged into a single device by model
	* identity, and an interface switch reopens the channel (legacy ProbeAsync).
	*/
	static async probe(model, existing) {
		const vendorId = Number.isFinite(parseIntAuto(model.wiredVid)) ? parseIntAuto(model.wiredVid) : S99_VENDOR_ID;
		const wiredPid = Number.isFinite(parseIntAuto(model.wiredPid)) ? parseIntAuto(model.wiredPid) : S99_WIRED_PRODUCT_ID;
		const wirelessPid = Number.isFinite(parseIntAuto(model.wirelessPid)) ? parseIntAuto(model.wirelessPid) : S99_WIRELESS_PRODUCT_ID;
		let interfaces = [];
		try {
			interfaces = enumerateHidInterfaces(vendorId);
		} catch (error) {
			console.warn(`[s99-node] device enumeration failed: ${error instanceof Error ? error.message : String(error)}`);
			return existing;
		}
		const candidates = interfaces.filter((iface) => iface.vendorId === vendorId && iface.usagePage === 65308 && iface.usage === 146 && (iface.productId === wiredPid || iface.productId === wirelessPid)).sort((a, b) => {
			const hintRank = (iface) => iface.path.toLowerCase().includes("mi_01&col01") ? 0 : 1;
			const hint = hintRank(a) - hintRank(b);
			if (hint !== 0) return hint;
			return (a.productId === wirelessPid ? 1 : 0) - (b.productId === wirelessPid ? 1 : 0);
		});
		const capsValid = (iface) => {
			const wireless = iface.productId === wirelessPid;
			const minOut = wireless ? 32 : 64;
			const minIn = wireless ? 32 : 64;
			return iface.outputReportLength >= minOut && iface.inputReportLength >= minIn;
		};
		console.warn(`[s99-node] HID candidates (${candidates.length}): ` + (candidates.length === 0 ? "none" : candidates.map((i) => `${i.path} pid=0x${i.productId.toString(16)} in=${i.inputReportLength} out=${i.outputReportLength} hint=${i.path.toLowerCase().includes(S99_COMMAND_INTERFACE_PATH_HINT)}`).join(" | ")));
		const selected = candidates.find(capsValid) ?? null;
		if (!selected && candidates.length > 0) console.warn("[s99-node] HID candidates exist but none has usable input/output report lengths");
		const identity = s99Identity(model);
		const current = existing[0] ?? null;
		if (!selected) {
			if (current) {
				await current.close();
				console.warn("[s99-node] Keyboard disconnected.");
			}
			return [];
		}
		if (current && current.healthy && current.identity === identity && current.interfacePath === selected.path) {
			current.connected = true;
			return [current];
		}
		if (current) {
			await current.close();
			if (current.identity === identity) console.warn("[s99-node] Keyboard channel switched or HID handle was reset, reopening interface.");
		}
		try {
			return [await S99Device.create(model, selected, selected.productId !== wiredPid, identity)];
		} catch (error) {
			console.warn(`[s99-node] Cannot open keyboard interface ${selected.path}: ${error instanceof Error ? error.message : String(error)}`);
			return [];
		}
	}
	static async create(model, iface, wireless, identity) {
		const minOut = wireless ? 32 : 64;
		const minIn = wireless ? 32 : 64;
		if (iface.outputReportLength < minOut || iface.inputReportLength < minIn) throw new Error(`S99 命令接口报告长度不可用：in=${iface.inputReportLength} out=${iface.outputReportLength} path=${iface.path}`);
		const connection = new HidConnection(iface, {
			read: true,
			write: true
		});
		const device = new S99Device(model, iface, wireless, identity, connection);
		console.warn(`[s99-node] Keyboard detected: ${model.displayName} (${wireless ? "2.4G" : "USB"}) id=${device.id} path=${iface.path} in=${iface.inputReportLength} out=${iface.outputReportLength}`);
		try {
			const version = await device.protocol.readVersion();
			if (version && version !== "未知") device.firmware = version;
		} catch {}
		try {
			await device.lighting.initialize();
		} catch {}
		device.startBatteryPolling();
		return device;
	}
	/** False after a HID write timeout/failure until the probe reopens the interface. */
	get healthy() {
		return !this.closed && this.protocol.healthy;
	}
	/** True while a HID command/frame is queued or executing on the protocol gate. */
	get busy() {
		return this.protocol.busy;
	}
	snapshot() {
		return {
			id: this.id,
			name: this.model.displayName,
			model: this.model.id,
			kind: "keyboard",
			connection: this.connection,
			connected: this.connected,
			ledCount: this.lighting.ledCount ?? this.ledCount,
			firmware: this.firmware || "未知",
			batteryPercent: this.batteryPercent,
			charging: this.charging
		};
	}
	/** StreamTarget: realtime frames are sent by S99Lighting.showFrame. */
	async showFrame(frame) {
		if (this.closed) throw new Error("S99 device is closed");
		await this.lighting.showFrame(frame);
	}
	/** StreamTarget pacing diagnostics (wireless page cost is pageDelayMs-based). */
	streamCost() {
		const diag = this.lighting.diagnostics();
		return {
			pages: diag.lastFramePages,
			pageDelayMs: diag.pageDelayMs,
			elapsedMs: diag.lastFrameSendMs,
			tuning: diag
		};
	}
	wiredFramePeriodOverride = null;
	/** Host arms the wired OC floor here on music_start; null restores the sink default (62 ms). */
	setWiredFramePeriod(ms) {
		this.wiredFramePeriodOverride = typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null;
	}
	/**
	* StreamTarget wired cadence: armed override uses the last measured whole-frame
	* send time + headroom, capped at the ordinary wired 62 ms. No measurement yet
	* (or wireless/non-OC) -> undefined (62 ms default).
	*/
	wiredPeriodMs() {
		if (this.wiredFramePeriodOverride === null) return void 0;
		return resolveS99WiredOcPeriodMs(this.lighting.lastFrameSentAtMs);
	}
	/**
	* Battery/link probe every 15 s (cmd 26), mirroring S99Device.StartBatteryPolling:
	*  - responded: battery/charging updated only when the firmware provides a percent;
	*    connected stays true.
	*  - 3 consecutive failures: connected=false ("连接超时") and a devices_changed push.
	*/
	startBatteryPolling() {
		this.batteryLoop = (async () => {
			let failures = 0;
			while (!this.batteryStopped && !this.closed) {
				try {
					const power = await this.lighting.readPower();
					if (this.closed || this.batteryStopped) break;
					if (power.responded) {
						failures = 0;
						let changed = false;
						if (power.percent !== null) {
							if (this.batteryPercent !== power.percent || this.charging !== power.charging) changed = true;
							this.batteryPercent = power.percent;
							this.charging = power.charging;
						}
						if (!this.connected) {
							this.connected = true;
							changed = true;
						}
						if (changed) this.emitChanged();
					} else failures++;
				} catch {
					failures++;
				}
				if (failures >= 3 && this.connected) {
					this.connected = false;
					this.emitChanged();
				}
				if (this.closed || this.batteryStopped) break;
				await new Promise((resolve) => {
					let done = false;
					const finish = () => {
						if (done) return;
						done = true;
						if (this.batteryTimer) clearTimeout(this.batteryTimer);
						this.batteryTimer = null;
						this.batteryWake = null;
						resolve();
					};
					this.batteryWake = finish;
					this.batteryTimer = setTimeout(finish, S99_BATTERY_POLL_INTERVAL_MS);
					this.batteryTimer.unref?.();
				});
			}
		})().catch(() => void 0);
	}
	/** Force a fresh battery/link read (used by the s99_read_battery host command). */
	async readBatteryNow() {
		const power = await this.lighting.readPower();
		if (power.responded) {
			this.connected = true;
			if (power.percent !== null) {
				this.batteryPercent = power.percent;
				this.charging = power.charging;
			}
			this.emitChanged();
		}
		return power;
	}
	async close() {
		if (this.closed) return;
		this.closed = true;
		this.batteryStopped = true;
		if (this.batteryTimer) {
			clearTimeout(this.batteryTimer);
			this.batteryTimer = null;
		}
		const wake = this.batteryWake;
		this.batteryWake = null;
		wake?.();
		try {
			await this.lighting.dispose();
		} catch {}
		try {
			await this.protocol.dispose();
		} catch {}
		await Promise.race([this.batteryLoop?.catch(() => void 0) ?? Promise.resolve(), sleep$1(500)]);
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
// module-src/keyboard-s99/main/node/s99-music-engine.ts
/**
* VGN S99 music engine: WASAPI loopback -> 23-band spectrum -> MusicVisualRenderer
* -> per-key RGB frame -> host StreamSink (one pump per device).
*
* Ported from the legacy reference MusicEngine and patterned
* after keyboard/main/node/k98-music-engine.ts (local copy; no cross-module import).
*
* Differences from K98Pro:
*  - S99's legacy MusicEngine uses one cadence rule for both transports:
*      period = clamp(roundEven(baseMs / max(0.25, cfg.speed)), 33, 250)
*    where baseMs = pattern.frameIntervalMs (else motion.frameMs, else 80).
*    The Node backend pump separately paces wired frames (62 ms) / wireless pages.
*  - S99 wireless 0x12 sends its own 2 ms page gaps inside the protocol and
*    ShowFrameAsync calls with BrightnessPercent=100, so the engine scales colors
*    itself (MusicTuning brightness -> renderer). OC only affects tuning when wired.
*  - Wired OC paces at resolveS99WiredOcPeriodMs() (packet-structure floor, raised
*    by S99Device from the measured whole-frame cost); wired non-OC and wireless
*    keep the legacy cadence and sink default above.
*/
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** S99 model `keys[]` -> MusicVisualRenderer LedKey list (center coordinates, as LedLayout.AddKeys). */
function buildMusicKeys(keys) {
	const result = [];
	for (const key of keys) {
		if (typeof key.ledIndex !== "number") continue;
		result.push({
			index: key.ledIndex,
			label: key.label,
			x: key.x + key.w / 2,
			y: key.y + key.h / 2
		});
	}
	return result;
}
var S99MusicEngine = class {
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
	constructor(keys, publish, isWired) {
		this.publish = publish;
		this.isWired = isWired;
		this.keys = keys;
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
		if (this.keys.length === 0) return {
			ok: false,
			message: "未找到键盘灯位布局，无法渲染音乐律动"
		};
		let started = false;
		if (!this.runningFlag) {
			this.deviceId = deviceId;
			this.config = {
				...config,
				customScheme: { ...config.customScheme }
			};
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
			this.runningFlag = true;
			this.loopPromise = this.loop();
			started = true;
			try {
				this.audio.start();
			} catch (error) {
				this.lastError = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] music audio start: ${this.lastError}`);
			}
		} else {
			if (deviceId.toLowerCase() !== this.deviceId.toLowerCase()) this.deviceId = deviceId;
			this.config = {
				...config,
				customScheme: { ...config.customScheme }
			};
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
			console.warn(`[s99-node] music audio stop: ${error instanceof Error ? error.message : String(error)}`);
		}
		const promise = this.loopPromise;
		this.loopPromise = null;
		if (promise) await Promise.race([promise, sleep(800)]);
		this.frame = /* @__PURE__ */ new Map();
		this.frameVersion++;
		this.silent = false;
		this.renderer = null;
		this.renderedPatternId = "";
	}
	/** legacy MusicEngine.BuildLevels: clamp(round(raw * gain), 0, 100); gain clamped to 0.2..2.5. */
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
				if (this.renderer === null || this.renderedPatternId !== pattern.id) {
					this.renderer = new MusicVisualRenderer(this.keys, this.tuning);
					this.renderedPatternId = pattern.id;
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
				console.warn(`[s99-node] music loop: ${this.lastError}`);
			}
			const period = this.nextPeriodMs(pattern, cfg, wired);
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
	/** Wired OC override marker for the host; undefined keeps the sink default (62 ms). */
	wiredPeriodMs(deviceId) {
		return this.isWired(deviceId) && this.config.ocMode ? 33 : void 0;
	}
	/**
	* legacy S99 MusicEngine cadence (same for wired and wireless):
	* ec = max(0.25, cfg.speed); raw = baseMs / ec; clamp(round(raw), 33, 250).
	* baseMs = pattern.frameIntervalMs, else pattern.motion.frameMs, else default 80.
	* Only wired + ocMode bypasses it with the fixed 33 ms OC render tick.
	*/
	nextPeriodMs(pattern, cfg, wired = this.isWired(this.deviceId)) {
		if (wired && cfg.ocMode) return 33;
		const baseMs = pattern.frameIntervalMs > 0 ? pattern.frameIntervalMs : pattern.motion.frameMs > 0 ? pattern.motion.frameMs : this.tuning.defaultFrameMs;
		const speed = Math.max(.25, cfg.speed);
		return Math.max(33, Math.min(250, roundEven(baseMs / speed)));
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
// module-src/keyboard-s99/main/node/s99-host.ts
/**
* VGN S99 Node HID host (`hid-host.cjs`).
*
* JSON-lines dispatcher that ports the legacy reference VgnS99 module commands
* onto the kit Node runtime: StreamSink (one pump per device), GifPlayer, InputHooks,
* AudioCapture + MusicVisualRenderer (via S99MusicEngine) and the S99 HID protocol.
*
* Implemented command names mirror the .NET plugin (`s99_*`), plus the generic
* `devices` / `refresh` / `status` / `frame` commands of the Node backend. Every reply is
* `{id, ok, message, ...fields}`; failures never throw out of `executeCommand`.
*
* No real device frame is sent during host startup: probe only reads version,
* FunctionInfo and the 15 s battery/link probe (cmd 26), exactly like S99Device.
*/
function asObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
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
function parseColor(text, fallback) {
	if (!text || !text.trim()) return fallback;
	return tryParseRgb(text) ?? fallback;
}
function rgbHex(color) {
	const toHex = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0").toUpperCase();
	return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
}
function bytesToHex(bytes) {
	return Buffer.from(bytes).toString("hex").toLowerCase();
}
function allZero(bytes) {
	for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return false;
	return true;
}
var S99Host = class {
	model;
	emitEvent;
	devices = [];
	hooks = new InputHooks();
	gif;
	music;
	stream;
	producers;
	ledCount;
	pollTimer = null;
	probeRetryTimer = null;
	probing = null;
	deviceSignature = "";
	deviceBaselineReady = false;
	devicesChangedTimer = null;
	disposed = false;
	/** Host-level serialization for compound commands (keymap/settings) mirroring legacy _sendGate. */
	sendGate = Promise.resolve();
	constructor(options) {
		this.model = options.model;
		this.emitEvent = options.emitEvent;
		this.ledCount = this.model.ledCount || 128;
		this.stream = new StreamSink((deviceId) => this.findDevice(deviceId), () => this.ledCount);
		this.gif = new GifPlayer((deviceId, frame) => {
			if (!this.disposed) this.stream.publish(deviceId, frame);
		});
		this.music = new S99MusicEngine(buildMusicKeys(this.model.keys), (deviceId, frame) => {
			if (!this.disposed) this.stream.publish(deviceId, frame);
		}, (deviceId) => this.findDevice(deviceId)?.connection === "wired");
		this.producers = [this.music, this.gif];
		this.hooks.onCaptured((name, down) => {
			this.emitEvent("input_event", {
				name,
				down
			});
		});
	}
	async start() {
		await this.refreshDevices();
		this.pollTimer = setInterval(() => {
			this.refreshDevices();
		}, S99_DEVICE_POLL_INTERVAL_MS);
		this.pollTimer.unref?.();
		this.stream.start();
	}
	async dispose() {
		if (this.disposed) return;
		this.disposed = true;
		if (this.probing) try {
			await this.probing;
		} catch {}
		if (this.pollTimer) {
			clearInterval(this.pollTimer);
			this.pollTimer = null;
		}
		if (this.probeRetryTimer) {
			clearTimeout(this.probeRetryTimer);
			this.probeRetryTimer = null;
		}
		if (this.devicesChangedTimer) {
			clearTimeout(this.devicesChangedTimer);
			this.devicesChangedTimer = null;
		}
		try {
			await this.stopProducers();
		} catch {}
		try {
			this.hooks.dispose();
		} catch {}
		for (const device of this.devices) try {
			await device.lighting.stopStream();
		} catch {}
		try {
			await this.stream.dispose();
		} catch {}
		for (const device of this.devices.splice(0)) try {
			await device.close();
		} catch {}
	}
	findDevice(deviceId) {
		if (deviceId) return this.devices.find((device) => device.id.toLowerCase() === deviceId.toLowerCase()) ?? null;
		return this.devices[0] ?? null;
	}
	async refreshDevices() {
		if (this.probing) return this.probing;
		const active = this.devices[0];
		if (active && active.healthy && active.busy) {
			if (!this.probeRetryTimer) {
				this.probeRetryTimer = setTimeout(() => {
					this.probeRetryTimer = null;
					if (!this.disposed) this.refreshDevices();
				}, 250);
				this.probeRetryTimer.unref?.();
			}
			return;
		}
		this.probing = (async () => {
			try {
				const previous = this.devices.slice();
				const found = await S99Device.probe(this.model, previous);
				if (this.disposed) {
					for (const device of found) try {
						await device.close();
					} catch {}
					return;
				}
				this.devices.length = 0;
				this.devices.push(...found);
				for (const device of found) S99Device.setChangeEmitter(device, () => {
					if (!this.disposed) this.scheduleDevicesChanged();
				});
				const signature = this.devices.map((device) => `${device.id}:${device.connection}:${device.interfacePath}`).join("|");
				if (!this.deviceBaselineReady) {
					this.deviceBaselineReady = true;
					this.deviceSignature = signature;
				} else if (signature !== this.deviceSignature) {
					this.deviceSignature = signature;
					this.scheduleDevicesChanged();
				}
			} catch (error) {
				console.warn(`[s99-node] device probe failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		})();
		try {
			await this.probing;
		} finally {
			this.probing = null;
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
		return this.devices.map((device) => device.snapshot());
	}
	async stopProducer(producer) {
		if (!producer.running) return;
		try {
			await producer.stop();
		} catch (error) {
			console.warn(`[s99-node] stop producer ${producer.id}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	/** legacy StopStreamInternal: music.Stop + gif.Stop + commandHost.StopStream (clears frame slots). */
	async stopProducers() {
		await Promise.all(this.producers.map((producer) => this.stopProducer(producer)));
		for (const device of this.devices) device.setWiredFramePeriod(null);
		this.stream.clear();
	}
	/** Stop every other frame producer; clear pending stream slots when target is not already running. */
	async stopOtherProducers(keep) {
		for (const producer of this.producers) {
			if (producer === keep) continue;
			await this.stopProducer(producer);
		}
		if (!keep.running) this.stream.clear();
	}
	/** legacy StopStreamAndLightingAsync: stop producers, clear frames, end streaming/mode-254 stream. */
	async stopStreamAndLighting() {
		await this.stopProducers();
		for (const device of this.devices) try {
			await device.lighting.stopStream();
		} catch {}
	}
	async executeCommand(root) {
		const id = typeof root.id === "number" && Number.isInteger(root.id) ? root.id : null;
		const cmd = str(root, "cmd");
		if (!cmd) return;
		let reply = null;
		try {
			if (this.devices.length > 0 && this.devices.some((device) => !device.healthy)) await this.refreshDevices();
			reply = await this.dispatch(cmd, root);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`[s99-node] command ${cmd} error: ${message}`);
			reply = {
				ok: false,
				message
			};
		}
		if (reply && id !== null) this.emitEvent("__reply", {
			id,
			...reply
		});
	}
	async dispatch(rawCmd, root) {
		switch (rawCmd.startsWith("s99_") ? rawCmd.slice(4) : rawCmd) {
			case "devices": return {
				ok: true,
				message: "ok",
				devices: this.buildDevices()
			};
			case "refresh":
				await this.refreshDevices();
				return {
					ok: true,
					message: "ok",
					devices: this.buildDevices()
				};
			case "status": return this.buildStatus(root);
			case "frame":
				this.stream.handleFrameCommand(root);
				return {
					ok: true,
					message: "frame"
				};
			case "off": return this.cmdOff(root);
			case "effect": return this.cmdEffect(root);
			case "static": return this.cmdStatic(root);
			case "perkey": return this.cmdPerKey(root);
			case "settings_apply": return this.cmdSettingsApply(root);
			case "win_lock_set": return this.cmdWinLock(root);
			case "keymap_apply": return this.cmdKeymapApply(root);
			case "keymap_read": return this.cmdKeymapRead(root);
			case "read_state": return this.cmdReadState(root);
			case "restore_layer": return this.cmdRestoreLayer(root);
			case "restore_keymaps": return this.cmdRestoreKeymaps(root);
			case "factory_reset": return this.cmdFactoryReset(root);
			case "record_start": return this.cmdRecordStart(root);
			case "record_stop":
				this.hooks.stopInputHook();
				return {
					ok: true,
					message: "录制已停止"
				};
			case "stream_tune": return this.cmdStreamTune(root);
			case "stream_stop":
				await this.stopStreamAndLighting();
				return {
					ok: true,
					message: "stream stopped"
				};
			case "music_start": return this.cmdMusicStart(root);
			case "music_stop":
				await this.stopStreamAndLighting();
				return {
					ok: true,
					message: "音乐律动已停止"
				};
			case "music_status": return {
				ok: true,
				message: "ok",
				...this.music.buildStatus()
			};
			case "gif_start": return this.cmdGifStart(root);
			case "gif_update": return this.cmdGifUpdate(root);
			case "gif_stop":
				await this.gif.stop();
				await this.stopStreamAndLighting();
				return {
					ok: true,
					message: "GIF 灯效已停止"
				};
			case "gif_status": return {
				ok: true,
				message: "ok",
				...this.gif.buildStatus()
			};
			case "read_battery":
			case "battery": return this.cmdReadBattery(root);
			default: return {
				ok: false,
				message: `unknown command: ${rawCmd}`
			};
		}
	}
	buildStatus(root) {
		const device = this.findDevice(str(root, "deviceId"));
		const diagnostics = this.stream.diagnostics(str(root, "deviceId") ?? void 0);
		const tuning = device ? device.lighting.diagnostics() : null;
		return {
			ok: true,
			message: "ok",
			...diagnostics,
			...tuning ? { tuning: {
				pageDelayMs: tuning.pageDelayMs,
				paletteSize: tuning.paletteSize,
				fullFrameMode: tuning.fullFrameMode,
				brightnessPercent: tuning.brightnessPercent,
				lastFramePages: tuning.lastFramePages,
				lastFrameGroups: tuning.lastFrameGroups,
				lastFramePayloadBytes: tuning.lastFramePayloadBytes,
				lastFrameSendMs: tuning.lastFrameSendMs,
				isWired: tuning.isWired
			} } : {}
		};
	}
	/** legacy ParseColors(fillBlack): 0..ledCount-1 map, invalid entries skipped. */
	parseColors(root, fillBlack) {
		const map = /* @__PURE__ */ new Map();
		if (fillBlack) for (let i = 0; i < this.ledCount; i++) map.set(i, { ...BLACK });
		const colors = asObject(root.colors);
		if (!colors) return map;
		for (const [ledText, value] of Object.entries(colors)) {
			const led = /^\d+$/.test(ledText) ? Number.parseInt(ledText, 10) : NaN;
			if (!Number.isInteger(led) || led < 0 || led >= this.ledCount) continue;
			if (typeof value !== "string" || !value.trim()) continue;
			const parsed = tryParseRgb(value);
			if (parsed) map.set(led, parsed);
		}
		return map;
	}
	async cmdOff(root) {
		await this.stopProducers();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const result = await device.lighting.apply({ mode: "off" });
		console.warn(`[s99-node] off -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || "已关闭灯效"
		};
	}
	async cmdEffect(root) {
		await this.stopProducers();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const effectId = str(root, "effectId") ?? "6";
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const speed = clampInt(int(root, "speed", 50), 0, 100);
		const rainbow = bool(root, "rainbow", false);
		const reverse = bool(root, "direction", false);
		const color = parseColor(str(root, "color"), { ...WHITE });
		const request = {
			mode: "effect",
			effectId,
			params: { rainbow: rainbow ? 1 : 0 },
			colors: /* @__PURE__ */ new Map([[0, color]]),
			brightness,
			speed,
			direction: reverse ? "right" : "left"
		};
		const result = await device.lighting.apply(request);
		console.warn(`[s99-node] effect ${effectId} bri=${brightness} spd=${speed} rainbow=${rainbow} direction=${reverse ? 1 : 0} color=${rgbHex(color)} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已应用灯效 ${effectId}`
		};
	}
	async cmdStatic(root) {
		await this.stopProducers();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const color = parseColor(str(root, "color"), { ...WHITE });
		const result = await device.lighting.apply({
			mode: "static",
			effectId: "static",
			colors: /* @__PURE__ */ new Map([[0, color]]),
			brightness,
			speed: 50
		});
		console.warn(`[s99-node] static color=${rgbHex(color)} bri=${brightness} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已设置静态色 ${rgbHex(color)}`
		};
	}
	async cmdPerKey(root) {
		await this.stopProducers();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const speed = clampInt(int(root, "speed", 50), 0, 100);
		const colors = this.parseColors(root, true);
		const result = await device.lighting.apply({
			mode: "static",
			effectId: "perkey",
			colors,
			brightness,
			speed
		});
		let lit = 0;
		for (const color of colors.values()) if (color.r !== 0 || color.g !== 0 || color.b !== 0) lit++;
		console.warn(`[s99-node] perkey keys=${colors.size} lit=${lit} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已写入键盘逐键颜色（${lit} 键点亮）`
		};
	}
	async cmdSettingsApply(root) {
		await this.stopProducers();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const sleepUnits = clampInt(int(root, "sleepUnits30s", 20), 0, 60);
		const sixKey = bool(root, "sixKeyRollover", true);
		const smart = bool(root, "smartSpeed", false);
		const polling = clampInt(int(root, "pollingRate", 0), 0, 3);
		const mac = bool(root, "macMode", false);
		const wasdRaw = root.wasdSwap;
		const wasd = typeof wasdRaw === "boolean" ? wasdRaw : null;
		return this.withSendGate(async () => {
			try {
				await device.lighting.applySettingsEx(sleepUnits, sixKey, smart, polling, mac, wasd);
				console.warn(`[s99-node] settings_apply sleep=${sleepUnits} sixKey=${sixKey} smart=${smart} polling=${polling} mac=${mac} wasd=${wasd} -> ok`);
				return {
					ok: true,
					message: "键盘设置已写入"
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] settings_apply failed: ${message}`);
				return {
					ok: false,
					message: `设置写入失败：${message}`
				};
			}
		});
	}
	async cmdWinLock(root) {
		const enabled = bool(root, "enabled", false);
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接，无法写入 Win 键锁定"
		};
		const written = await this.withSendGate(async () => {
			try {
				await device.lighting.setFunctionByte(21, enabled ? 1 : 0);
				return {
					ok: true,
					message: ""
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] win_lock_set write failed: ${message}`);
				return {
					ok: false,
					message: `Win 键锁定写入失败：${message}`
				};
			}
		});
		if (!written.ok) return {
			ok: false,
			message: written.message
		};
		const hookOk = this.hooks.setWinLock(enabled);
		console.warn(`[s99-node] win_lock_set enabled=${enabled} keyboard=ok hook=${hookOk}`);
		if (!hookOk && enabled) return {
			ok: true,
			message: "Win 键锁定已写入键盘（主机钩子未能启用）"
		};
		return {
			ok: true,
			message: enabled ? "Win 键锁定已开启" : "Win 键锁定已关闭"
		};
	}
	async cmdFactoryReset(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		return this.withSendGate(async () => {
			try {
				await this.stopStreamAndLighting();
				await device.lighting.restoreFactory();
				console.warn("[s99-node] factory_reset -> ok");
				return {
					ok: true,
					message: "已恢复出厂设置"
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] factory_reset error: ${message}`);
				return {
					ok: false,
					message: `恢复出厂设置失败：${message}`
				};
			}
		});
	}
	async cmdKeymapApply(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const layer = int(root, "layer", 0);
		if (layer !== 0 && layer !== 1) return {
			ok: false,
			message: "S99 仅支持默认层与 Fn 层（layer 0/1）"
		};
		const defaults = layer === 0 ? defaultTable(this.model) : defaultFnTable();
		return this.withSendGate(async () => {
			try {
				await this.stopStreamAndLighting();
				let table;
				try {
					table = await device.lighting.readKeymapLayer(layer);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					console.warn(`[s99-node] keymap_apply read baseline failed: ${message}`);
					return {
						ok: false,
						message: `读取当前键位失败，已取消写入：${message}`
					};
				}
				if (table.length !== 384) return {
					ok: false,
					message: `读取当前键位失败：长度 ${table.length}`
				};
				const next = new Uint8Array(table);
				let count = 0;
				const bindingsRaw = root.bindings;
				if (Array.isArray(bindingsRaw)) for (const rawItem of bindingsRaw) {
					const item = asObject(rawItem);
					if (!item) continue;
					const slot = slotForKey(this.model, str(item, "key"), str(item, "keyLabel"));
					if (slot === null || slot < 0 || slot >= 128) {
						console.warn(`[s99-node] keymap_apply ignored unknown key ${str(item, "key")}/${str(item, "keyLabel")}`);
						continue;
					}
					const encoded = tryEncodeBinding(item);
					if (!encoded.ok) return {
						ok: false,
						message: encoded.error
					};
					next[slot * 3] = encoded.code[0];
					next[slot * 3 + 1] = encoded.code[1];
					next[slot * 3 + 2] = encoded.code[2];
					count++;
				}
				const resetRaw = root.resetKeys;
				if (Array.isArray(resetRaw)) {
					let resetCount = 0;
					for (const labelRaw of resetRaw) {
						if (typeof labelRaw !== "string" || !labelRaw.trim()) continue;
						const slot = slotForKey(this.model, null, labelRaw);
						if (slot === null || slot < 0 || slot >= 128) continue;
						next[slot * 3] = defaults[slot * 3];
						next[slot * 3 + 1] = defaults[slot * 3 + 1];
						next[slot * 3 + 2] = defaults[slot * 3 + 2];
						resetCount++;
					}
					if (resetCount > 0) count += resetCount;
				}
				await device.lighting.writeKeymapLayer(layer, next);
				let macroWritten = false;
				if (bool(root, "forceMacros", false) && root.macros !== void 0) {
					const payload = encodeMacros(root.macros);
					await device.lighting.writeMacroTable(payload);
					macroWritten = true;
					console.warn(`[s99-node] keymap_apply macros bytes=${payload.length}`);
				}
				const message = macroWritten ? `已写入键盘（层 ${layer}，${count} 项），宏表已发送（硬件未确认）` : `已写入键盘（层 ${layer}，${count} 项）`;
				console.warn(`[s99-node] keymap_apply layer=${layer} bindings=${count} macros=${macroWritten}`);
				return {
					ok: true,
					message
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] keymap_apply error: ${message}`);
				return {
					ok: false,
					message: `键位写入失败：${message}`
				};
			}
		});
	}
	async cmdKeymapRead(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const layers = [];
		if (Array.isArray(root.layers)) {
			for (const item of root.layers) if (typeof item === "number" && Number.isInteger(item) && (item === 0 || item === 1)) layers.push(item);
		}
		if (layers.length === 0) layers.push(0, 1);
		const uniqueLayers = [...new Set(layers)];
		return this.withSendGate(async () => {
			try {
				await this.stopStreamAndLighting();
				const result = [];
				for (const layer of uniqueLayers) {
					const table = await device.lighting.readKeymapLayer(layer);
					const defaults = layer === 0 ? defaultTable(this.model) : defaultFnTable();
					result.push({
						layer,
						table: bytesToHex(table),
						slots: decodeSlots(this.model, table, defaults)
					});
				}
				console.warn(`[s99-node] keymap_read layers=${uniqueLayers.join(",")}`);
				return {
					ok: true,
					message: "已读取键盘键位",
					layers: result
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] keymap_read error: ${message}`);
				return {
					ok: false,
					message: `读取键盘键位失败：${message}`
				};
			}
		});
	}
	async cmdReadState(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const includeKeymaps = bool(root, "keymaps", true);
		return this.withSendGate(async () => {
			try {
				await this.stopStreamAndLighting();
				const info = await device.lighting.readFunctionInfo();
				if (info.length !== 48 || allZero(info)) return {
					ok: false,
					message: "读取键盘功能信息失败（无回包）"
				};
				const table = await device.lighting.readCustomTable();
				const extra = {
					info: bytesToHex(info),
					customTable: bytesToHex(table),
					version: device.firmware || "",
					connection: device.connection === "wired" ? "usb" : "wireless"
				};
				const readLayers = [];
				if (includeKeymaps) {
					const layers = [];
					for (const layer of [0, 1]) {
						let layerTable;
						try {
							layerTable = await device.lighting.readKeymapLayer(layer);
						} catch (error) {
							console.warn(`[s99-node] read_state keymap layer=${layer} failed: ${error instanceof Error ? error.message : String(error)}`);
							continue;
						}
						if (layerTable.length !== 384 || allZero(layerTable)) continue;
						const defaults = layer === 0 ? defaultTable(this.model) : defaultFnTable();
						layers.push({
							layer,
							table: bytesToHex(layerTable),
							slots: decodeSlots(this.model, layerTable, defaults)
						});
						readLayers.push(layer);
					}
					extra.layers = layers;
					extra.keymapLayers = readLayers;
				}
				console.warn(`[s99-node] read_state info=${info.length}B table=${table.length}B layers=${readLayers.join(",")}`);
				return {
					ok: true,
					message: "已读取键盘状态",
					...extra
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] read_state error: ${message}`);
				return {
					ok: false,
					message: `读取键盘状态失败：${message}`
				};
			}
		});
	}
	async cmdRestoreLayer(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const layer = int(root, "layer", 0);
		if (layer !== 0 && layer !== 1) return {
			ok: false,
			message: "S99 仅支持默认层与 Fn 层（layer 0/1）"
		};
		const table = layer === 0 ? defaultTable(this.model) : defaultFnTable();
		return this.withSendGate(async () => {
			try {
				await this.stopStreamAndLighting();
				await device.lighting.writeKeymapLayer(layer, table);
				console.warn(`[s99-node] restore_layer layer=${layer} -> ok`);
				return {
					ok: true,
					message: layer === 0 ? "已恢复默认层出厂键位" : "已恢复 Fn 层出厂键位"
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] restore_layer error: ${message}`);
				return {
					ok: false,
					message: `重置本层失败：${message}`
				};
			}
		});
	}
	async cmdRestoreKeymaps(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		return this.withSendGate(async () => {
			try {
				await this.stopStreamAndLighting();
				await device.lighting.writeKeymapLayer(0, defaultTable(this.model));
				await device.lighting.writeKeymapLayer(1, defaultFnTable());
				console.warn("[s99-node] restore_keymaps -> ok");
				return {
					ok: true,
					message: "已恢复全部键位出厂设置"
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[s99-node] restore_keymaps error: ${message}`);
				return {
					ok: false,
					message: `恢复全部键位失败：${message}`
				};
			}
		});
	}
	async cmdRecordStart(root) {
		try {
			const parent = int(root, "parentPid", 0);
			const ok = this.hooks.startInputHook(parent > 0 ? parent : 0);
			console.warn(`[s99-node] record_start ok=${ok}`);
			return ok ? {
				ok: true,
				message: "录制已开始"
			} : {
				ok: false,
				message: "无法安装全局输入钩子"
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`[s99-node] record_start error: ${message}`);
			return {
				ok: false,
				message: `无法安装全局输入钩子：${message}`
			};
		}
	}
	cmdStreamTune(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const options = {};
		if ("pageDelayMs" in root) options.pageDelayMs = clampInt(int(root, "pageDelayMs", device.lighting.pageDelayMs), 0, 30);
		if ("paletteSize" in root) options.paletteSize = clampInt(int(root, "paletteSize", device.lighting.wirelessPaletteSize), 0, 32);
		if ("brightnessPercent" in root) options.brightnessPercent = clampInt(int(root, "brightnessPercent", device.lighting.brightnessPercent), 0, 100);
		if (typeof root.fullFrameMode === "boolean") options.fullFrameMode = root.fullFrameMode;
		device.lighting.setStreamTuning(options);
		const diag = device.lighting.diagnostics();
		return {
			ok: true,
			message: `已更新流式参数：页延时 ${diag.pageDelayMs}ms / 调色板 ${diag.paletteSize} 色`
		};
	}
	parseMusicConfig(root) {
		const custom = asObject(root.customScheme);
		const customDbl = (name, fallback) => {
			if (!custom) return fallback;
			const value = custom[name];
			return typeof value === "number" && Number.isFinite(value) ? value : fallback;
		};
		const clampDbl = (value, min, max) => Math.max(min, Math.min(max, value));
		return {
			patternId: str(root, "patternId") ?? "m01",
			brightness: clampDbl(dbl(root, "brightness", 100), 0, 100),
			speed: clampDbl(dbl(root, "speed", 1.2), .25, 3),
			smooth: clampDbl(dbl(root, "smooth", .1), .02, .3),
			gain: clampDbl(dbl(root, "gain", 1), .2, 2.5),
			sensitivity: clampDbl(dbl(root, "sensitivity", 1), .5, 2.5),
			chromatic: bool(root, "chromatic", true),
			ocMode: bool(root, "ocMode", false),
			schemeId: clampInt(int(root, "schemeId", 0), 0, 8),
			customScheme: {
				hue0: clampDbl(customDbl("hue0", 0), 0, 360),
				hue1: clampDbl(customDbl("hue1", 1), 0, 360),
				sat: clampDbl(customDbl("sat", 1), .2, 1)
			},
			color: str(root, "color") ?? "#E5E5E5"
		};
	}
	parseGifConfig(root, includeFrames) {
		const leds = [];
		if (Array.isArray(root.leds)) {
			if (root.leds.length > 256) throw new Error("GIF 灯位数量超出限制");
			for (const item of root.leds) if (typeof item === "number" && Number.isInteger(item) && item >= 0 && item < 128) leds.push(item);
		}
		const delays = [];
		if (Array.isArray(root.delays)) {
			if (root.delays.length > 2e3) throw new Error("GIF 帧时长数量超出限制");
			for (const item of root.delays) if (typeof item === "number" && Number.isFinite(item)) delays.push(clampInt(Math.round(item), 0, 1e4));
		}
		let frames;
		if (includeFrames && Array.isArray(root.frames)) {
			if (root.frames.length > 2e3) throw new Error("GIF 帧数量超出限制");
			frames = [];
			for (const frame of root.frames) {
				if (!Array.isArray(frame)) {
					frames.push([]);
					continue;
				}
				if (frame.length > 256) throw new Error("GIF 单帧灯位数量超出限制");
				frames.push(frame.map((cell) => typeof cell === "string" && cell.length <= 16 ? cell : null));
			}
		}
		return {
			gifId: str(root, "gifId") ?? "",
			leds,
			frames,
			delays,
			brightness: clampInt(Math.round(dbl(root, "brightness", 100)), 0, 100),
			speed: Math.max(.25, Math.min(4, dbl(root, "speed", 1))),
			loop: bool(root, "loop", true),
			nativeTiming: bool(root, "nativeTiming", true),
			frameMs: clampInt(int(root, "frameMs", 80), 1, 5e3),
			startFrame: clampInt(int(root, "startFrame", 0), 0, 1999)
		};
	}
	async cmdReadBattery(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		try {
			const power = await device.readBatteryNow();
			return {
				ok: true,
				message: power.responded ? "ok" : "设备未响应电量查询",
				responded: power.responded,
				percent: power.percent,
				charging: power.charging,
				batteryPercent: power.percent
			};
		} catch (error) {
			return {
				ok: false,
				message: error instanceof Error ? error.message : String(error)
			};
		}
	}
	async cmdMusicStart(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const config = this.parseMusicConfig(root);
		const pattern = findMusicPattern(config.patternId);
		if (!pattern) return {
			ok: false,
			message: `不支持的音乐律动模式：${config.patternId}`
		};
		const wasRunning = this.music.running;
		await this.stopOtherProducers(this.music);
		if (!wasRunning) this.stream.clear();
		device.lighting.setStreamTuning({
			pageDelayMs: pattern.pageDelayMs > 0 ? Math.min(pattern.pageDelayMs, 5) : 5,
			brightnessPercent: 100
		});
		const result = this.music.startOrUpdate(device.id, config);
		device.setWiredFramePeriod(this.music.wiredPeriodMs(device.id));
		console.warn(`[s99-node] music_start pattern=${config.patternId} ok=${result.ok} ${result.message}`);
		return {
			ok: result.ok,
			message: result.message
		};
	}
	async cmdGifStart(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const config = this.parseGifConfig(root, true);
		if (!config.frames || config.frames.length === 0 || config.leds.length === 0) return {
			ok: false,
			message: "没有可播放的 GIF 帧"
		};
		await this.stopProducers();
		device.setWiredFramePeriod(null);
		device.lighting.setStreamTuning({ brightnessPercent: 100 });
		const result = this.gif.startOrUpdate(device.id, config, true);
		console.warn(`[s99-node] gif_start gif=${config.gifId} frames=${config.frames.length} ok=${result.ok} ${result.message}`);
		return {
			ok: result.ok,
			message: result.message
		};
	}
	async cmdGifUpdate(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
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
	withSendGate(task) {
		const previous = this.sendGate;
		let release;
		this.sendGate = new Promise((resolve) => {
			release = resolve;
		});
		return previous.then(async () => {
			try {
				return await task();
			} finally {
				release();
			}
		});
	}
};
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
// module-src/keyboard-s99/main/node/host-entry.ts
/**
* VGN S99 Node HID host (`hid-host.cjs`).
* Transport/bootstrapping (utilityProcess postMessage / stdin JSON-lines, model
* lookup, signal/disconnect shutdown) lives in kit/node/host-entry; this entry
* only supplies the S99 model path and host factory.
*/
runJsonLineHost({
	logPrefix: "s99-node",
	modelFile: "s99.json",
	modelEnvVars: ["S99_MODEL_PATH"],
	onModelLoaded: (model) => {
		console.error(`[s99-node] Keyboard model loaded: ${model.displayName}, ${model.keys.length} keys, ${model.ledCount} LEDs.`);
	},
	createHost: (model, emitEvent) => new S99Host({
		model,
		emitEvent
	})
});
