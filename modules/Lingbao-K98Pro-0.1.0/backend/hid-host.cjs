Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let node_crypto = require("node:crypto");
let node_module = require("node:module");
let node_path = require("node:path");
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
// module-src/keyboard-k98pro/main/node/k98-frames.ts
function frameChecksum(frame) {
	let sum = 0;
	for (let i = 0; i < 19 && i < frame.length; i++) sum += frame[i];
	return sum & 255;
}
function buildFrame$1(command, kind, page, pageData, total) {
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
function planFrame(colors, previous = null) {
	const entries = colorEntries(colors);
	const lit = /* @__PURE__ */ new Map();
	for (const [key, color] of entries) if (!isBlack(color)) lit.set(key, color);
	const groups = [];
	const prevEntries = previous ? colorEntries(previous) : [];
	if (previous) {
		const turnedOff = prevEntries.filter(([key, color]) => !isBlack(color) && !lit.has(key)).map(([key]) => key);
		const uniqueSorted = [...new Set(turnedOff)].sort((a, b) => a - b);
		for (let i = 0; i < uniqueSorted.length; i += 30) groups.push({
			color: BLACK,
			keys: uniqueSorted.slice(i, i + 30)
		});
	}
	const changed = [];
	const prevMap = new Map(prevEntries);
	for (const [key, color] of lit) {
		const p = prevMap.get(key);
		if (!previous || !p || !rgbEquals(p, color)) changed.push([key, color]);
	}
	const byColor = /* @__PURE__ */ new Map();
	for (const [key, color] of changed) {
		const id = `${color.r},${color.g},${color.b}`;
		let bucket = byColor.get(id);
		if (!bucket) {
			bucket = {
				color,
				keys: []
			};
			byColor.set(id, bucket);
		}
		bucket.keys.push(key);
	}
	const sorted = [...byColor.values()].sort((a, b) => a.color.r - b.color.r || a.color.g - b.color.g || a.color.b - b.color.b);
	for (const bucket of sorted) groups.push({
		color: bucket.color,
		keys: bucket.keys.sort((a, b) => a - b)
	});
	return {
		groups,
		lit
	};
}
function planFullFrame(colors, previous = null) {
	const entries = colorEntries(colors);
	const lit = /* @__PURE__ */ new Map();
	const off = /* @__PURE__ */ new Set();
	for (const [key, color] of entries) if (isBlack(color)) off.add(key);
	else lit.set(key, color);
	if (previous) {
		for (const [key, color] of colorEntries(previous)) if (!isBlack(color) && !lit.has(key)) off.add(key);
	}
	const groups = [];
	const offList = [...off].sort((a, b) => a - b);
	for (let i = 0; i < offList.length; i += 30) groups.push({
		color: BLACK,
		keys: offList.slice(i, i + 30)
	});
	const byColor = /* @__PURE__ */ new Map();
	for (const [key, color] of lit) {
		const id = `${color.r},${color.g},${color.b}`;
		let bucket = byColor.get(id);
		if (!bucket) {
			bucket = {
				color,
				keys: []
			};
			byColor.set(id, bucket);
		}
		bucket.keys.push(key);
	}
	const sorted = [...byColor.values()].sort((a, b) => a.color.r - b.color.r || a.color.g - b.color.g || a.color.b - b.color.b);
	for (const bucket of sorted) groups.push({
		color: bucket.color,
		keys: bucket.keys.sort((a, b) => a - b)
	});
	return {
		groups,
		lit
	};
}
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
function tryUsage(label) {
	if (!label) return null;
	return UsageMap.get(label.trim().toLowerCase()) ?? null;
}
function tryModifierBits(label) {
	if (!label) return null;
	return ModifierBits.get(label.trim().toLowerCase()) ?? null;
}
function tryAssignCode(target) {
	if (!target) return null;
	const direct = AssignCodes.get(target);
	if (direct !== void 0) return direct;
	const canonical = LegacyAssignAliases.get(target);
	return canonical ? AssignCodes.get(canonical) ?? null : null;
}
function tryMacroSlot(target) {
	if (!target || target.length < 2 || target[0] !== "M") return null;
	const suffix = target.slice(1);
	if (!/^[0-9]+$/.test(suffix)) return null;
	const n = Number.parseInt(suffix, 10);
	if (!Number.isInteger(n) || n < 1 || n > 15) return null;
	return n;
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
function tryMacroUsage(key) {
	if (!key || !key.trim()) return null;
	let k = key.trim();
	const mod = ModifierUsages.get(k.toLowerCase());
	if (mod !== void 0) return mod;
	const usage = tryUsage(k);
	if (usage !== null) return usage;
	if (/^D\d$/i.test(k)) k = k.slice(1);
	if (/^NumPad/i.test(k) && k.length > 6) {
		const tail = k.slice(6);
		k = /^[0-9]$/.test(tail) ? `Num${tail}` : tail === "Add" ? "Num +" : tail === "Subtract" ? "Num -" : tail === "Multiply" ? "Num *" : tail === "Divide" ? "Num /" : tail === "Decimal" ? "Num ." : k;
	}
	return tryUsage(k);
}
function asObj(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
function strField(value, name) {
	const obj = asObj(value);
	if (!obj) return null;
	return typeof obj[name] === "string" ? obj[name] : null;
}
function intField(value, name, fallback) {
	const obj = asObj(value);
	if (!obj) return fallback;
	const n = obj[name];
	return typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : fallback;
}
function boolField(value, name, fallback) {
	const obj = asObj(value);
	if (!obj) return fallback;
	return typeof obj[name] === "boolean" ? obj[name] : fallback;
}
function buildSlotCodes(bindings, mapping, skipped, nonEmptyMacros, emptyMacroSkipped) {
	const slotMap = /* @__PURE__ */ new Map();
	if (!Array.isArray(bindings)) return slotMap;
	for (const item of bindings) {
		const keyLabel = strField(item, "keyLabel");
		const target = strField(item, "target");
		if (!keyLabel || !keyLabel.trim() || !target || !target.trim()) continue;
		let slot = -1;
		const fromUsage = tryUsage(keyLabel);
		if (fromUsage !== null) slot = mapping.findSlot(fromUsage);
		else {
			const bits = tryModifierBits(keyLabel);
			if (bits !== null) slot = mapping.findModifierSlot(bits);
			else {
				skipped.push(keyLabel);
				continue;
			}
		}
		if (slot < 0) {
			skipped.push(keyLabel);
			continue;
		}
		let code = null;
		if (target === "FN") code = 0xd000000;
		else if (target === "FN2") code = 0xd010000;
		else {
			const macroSlot = tryMacroSlot(target);
			if (macroSlot !== null) {
				if (nonEmptyMacros && !nonEmptyMacros.has(macroSlot)) {
					emptyMacroSkipped?.push(keyLabel);
					continue;
				}
				let playMode = intField(item, "playMode", 1);
				if (playMode !== 1 && playMode !== 2 && playMode !== 4) playMode = 1;
				const count = Math.max(1, Math.min(255, intField(item, "count", 1)));
				code = 3 << 24 | (playMode & 255) << 16 | count << 8 | macroSlot & 255;
			} else {
				const special = tryAssignCode(target);
				if (special !== null) code = special;
				else {
					const targetBits = tryModifierBits(target);
					if (targetBits !== null) code = targetBits << 16;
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
		let slot = -1;
		const usage = tryUsage(item);
		if (usage !== null) slot = mapping.findSlot(usage);
		else {
			const bits = tryModifierBits(item);
			if (bits !== null) slot = mapping.findModifierSlot(bits);
		}
		if (slot < 0) continue;
		slots.set(slot, mapping.getDefaultSlotCode(layer, slot));
	}
	return slots;
}
function buildMacroTable(macros) {
	const table = [{
		name: "IDLE",
		steps: []
	}];
	const slots = Array.isArray(macros) ? macros.slice(0, 15) : [];
	for (let i = 0; i < 15; i++) {
		let id = `M${i + 1}`;
		let steps = [];
		if (i < slots.length) {
			const item = slots[i];
			const name = strField(item, "id");
			if (name && name.trim()) id = name;
			const entries = asObj(item) && Array.isArray(item.entries) ? item.entries : [];
			if (entries.length > 0) {
				let ok = true;
				for (const e of entries) {
					const key = strField(e, "key");
					const isMouse = boolField(e, "isMouse", false);
					const isDown = boolField(e, "isDown", true);
					const delay = Math.max(0, Math.min(6e4, intField(e, "delayMs", 0)));
					if (isMouse) {
						const mu = tryMouseUsage(key);
						if (mu === null) {
							ok = false;
							break;
						}
						steps.push({
							usage: mu,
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
					steps.push({
						usage,
						down: isDown,
						delayMs: delay,
						mouse: false
					});
				}
				if (!ok || !steps.some((x) => x.down)) steps = [];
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
function hidIdentityHash(identity) {
	return (0, node_crypto.createHash)("sha256").update(identity, "utf8").digest("hex").slice(0, 12).toUpperCase();
}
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
// module-src/keyboard-k98pro/main/node/k98-protocol.ts
var sleep$5 = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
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
			await sleep$5(20);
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
		if (wait > 0) await sleep$5(wait);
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
			await sleep$5(attempt >= 4 ? 220 : 110);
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
				await sleep$5(55);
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
			await sleep$5(45);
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
		await sleep$5(300);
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
						await sleep$5(60);
					}
					if (this.screenPageDelayMs > 0 && p < 126) await sleep$5(this.screenPageDelayMs);
					onProgress?.((f * pages + p + 1) / (frames.length * pages));
				}
				if (f < frames.length - 1) {
					const gap = intervalMs > 0 ? intervalMs : this.screenPageDelayMs;
					if (gap > 0) await sleep$5(gap);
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
				await sleep$5(150);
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
				} else frame = buildFrame$1(command, kind, page, data.subarray(offset, offset + length));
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
			await sleep$5(ms - 1);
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
		const frame = buildFrame$1(136, 1, 0, /* @__PURE__ */ new Uint8Array(14), 35);
		await this.sendRaw(frame);
	}
	async sendAudioColor(color) {
		if (this.hasWiredFrame) return;
		const payload = /* @__PURE__ */ new Uint8Array(14);
		payload[0] = color.r;
		payload[1] = color.g;
		payload[2] = color.b;
		const frame = buildFrame$1(136, 1, 0, payload, 35);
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
		const frame = buildFrame$1(136, 1, 0, payload, 20);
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
		await sleep$5(200);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		await sleep$5(200);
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
				const frame = buildFrame$1(136, pages & 255, page, payload.subarray(off, off + take), take + 16 & 255);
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
		await sleep$5(200);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		await sleep$5(200);
		await this.sendAsync(68, 1, /* @__PURE__ */ new Uint8Array(0));
		await sleep$5(200);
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
				const frame = buildFrame$1(2, 27, page, payload.subarray(offset, offset + length));
				await this.connection.write(frame);
				if (page < pages - 1) await sleep$5(3);
			}
			await sleep$5(8);
			const commit = buildFrame$1(68, 1, 0, /* @__PURE__ */ new Uint8Array(0));
			await this.connection.write(commit);
			await sleep$5(8);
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
// module-src/keyboard-k98pro/main/node/k98-device.ts
var sleep$4 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** .NET Math.Round default mode is banker's rounding (to even). */
function roundHalfEven(value) {
	const floor = Math.floor(value);
	const diff = value - floor;
	if (diff > .5) return floor + 1;
	if (diff < .5) return floor;
	return floor % 2 === 0 ? floor : floor + 1;
}
function quantizeBrightness(brightness) {
	return roundHalfEven(Math.max(0, Math.min(100, Math.round(brightness))) / 100 * 5) * 4;
}
function quantizeSpeed(speed) {
	return roundHalfEven(Math.max(0, Math.min(100, Math.round(speed))) / 100 * 5);
}
function scaleColor(color, k) {
	return {
		r: Math.round(color.r * k),
		g: Math.round(color.g * k),
		b: Math.round(color.b * k)
	};
}
var K98Device = class K98Device {
	protocol;
	id;
	identity;
	interfacePath;
	wired;
	vendorId;
	productId;
	connection;
	model;
	disposed = false;
	brightness = 100;
	streamColors = /* @__PURE__ */ new Map();
	framesSinceKeyframe = 0;
	wirelessPaletteSize = 16;
	lastKeepAliveAt = 0;
	fullFrameMode = true;
	wiredFramePeriodOverride = null;
	constructor(model, iface, wireless, identity, connection, wiredFeature) {
		this.model = model;
		this.identity = identity;
		this.interfacePath = iface.path;
		this.wired = !wireless;
		this.vendorId = iface.vendorId;
		this.productId = iface.productId;
		this.connection = wireless ? "wireless" : "wired";
		this.protocol = new K98Protocol(connection, model.ledCount || 119);
		if (wiredFeature) this.protocol.attachWiredFeature(wiredFeature);
		this.id = `kb:${hidIdentityHash(identity)}`;
	}
	/**
	* Physical identity of one keyboard.
	* - Serial number wins when firmware exposes it (true per-unit identity).
	* - Without a serial, a single wired + single wireless interface are the same unit
	*   (K98's USB composite device and 2.4G dongle use different instance paths), so
	*   they merge by model like the legacy plugin does.
	* - When several units of the same model are present in the same connection class
	*   (e.g. two wired K98s), fall back to the instance path so they stay separate
	*   and never receive each other's commands or frames.
	*/
	static identityFor(iface, model, disambiguateByPath = false) {
		const modelKey = `${iface.vendorId.toString(16).toUpperCase().padStart(4, "0")}:${model?.id ?? "kb"}`;
		const serial = iface.serialNumber?.trim();
		if (serial) return `serial:${modelKey}:${serial}`;
		if (disambiguateByPath) return `path:${modelKey}:${iface.path.toLowerCase()}`;
		return `model:${modelKey}`;
	}
	static async probe(model, existing, onDevicesChanged) {
		const valid = enumerateHidInterfaces(9610).filter((iface) => iface.vendorId === 9610 && iface.usagePage === 65282 && iface.usage === 2).filter((iface) => iface.featureReportLength >= 512 || iface.outputReportLength >= 20);
		const wiredCount = valid.filter((iface) => iface.featureReportLength >= 512).length;
		const wirelessCount = valid.filter((iface) => iface.featureReportLength < 512).length;
		const candidates = /* @__PURE__ */ new Map();
		for (const iface of valid) {
			const isWired = iface.featureReportLength >= 512;
			if (!(iface.outputReportLength >= 20) && !isWired) continue;
			const disambiguate = isWired ? wiredCount > 1 : wirelessCount > 1;
			const identity = K98Device.identityFor(iface, model, disambiguate);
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
		for (let i = existing.length - 1; i >= 0; i--) {
			const device = existing[i];
			if (candidates.has(device.identity)) continue;
			existing.splice(i, 1);
			device.close();
			onDevicesChanged();
		}
		const found = [];
		for (const [identity, selected] of candidates) {
			const match = existing.find((d) => d.identity === identity);
			if (match) {
				if (match.interfacePath === selected.iface.path) {
					found.push(match);
					continue;
				}
				const index = existing.indexOf(match);
				if (index >= 0) existing.splice(index, 1);
				match.close();
			}
			try {
				const device = await K98Device.create(model, selected.iface, selected.wireless, identity);
				existing.push(device);
				found.push(device);
				console.warn(`[k98pro-node] Keyboard detected: ${model.displayName} (${selected.wireless ? "2.4G" : "USB"})`);
			} catch (error) {
				console.warn(`[k98pro-node] Cannot open keyboard interface ${selected.iface.path}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		return found;
	}
	static async create(model, iface, wireless, identity) {
		if (iface.outputReportLength < 20 && iface.featureReportLength < 512) throw new Error(`Unexpected interface: out=${iface.outputReportLength}, feature=${iface.featureReportLength}.`);
		const main = new HidConnection(iface, {
			read: iface.inputReportLength > 0,
			write: iface.outputReportLength > 0 || iface.featureReportLength >= 512
		});
		let wiredFeature = null;
		try {
			if (iface.featureReportLength >= 512) wiredFeature = main;
			else if (iface.featureReportLength === 0) {
				const feature = enumerateHidInterfaces(9610).filter((item) => item.vendorId === 9610 && item.productId === 413 && item.usagePage === 65282 && item.usage === 2).find((item) => item.featureReportLength >= 512);
				if (feature) try {
					wiredFeature = new HidConnection(feature, {
						read: false,
						write: true
					});
				} catch (error) {
					console.warn(`[k98pro-node] Cannot open wired LED channel: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
		} catch {
			main.close();
			throw new Error("failed to open wired feature channel");
		}
		const device = new K98Device(model, iface, wireless, identity, main, wiredFeature);
		(async () => {
			await sleep$4(600);
			if (device.disposed) return;
			try {
				await device.protocol.syncClock(/* @__PURE__ */ new Date());
			} catch (error) {
				console.warn(`[k98pro-node] Clock sync on open failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		})();
		return device;
	}
	/** Music OC / wired tuning override for the StreamSink pump cadence (null = default 62 ms). */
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
			tuning: {
				pageDelayMs: this.protocol.pageDelayMs,
				paletteSize: this.wirelessPaletteSize,
				fullFrameMode: this.fullFrameMode,
				brightnessPercent: this.brightness,
				lastFramePages: this.protocol.lastFramePages,
				lastFrameGroups: this.protocol.lastFrameGroups,
				lastFramePayloadBytes: this.protocol.lastFramePayloadBytes,
				lastFrameSendMs: this.protocol.lastFrameSendMs,
				isWired: this.protocol.hasWiredFrame
			}
		};
	}
	snapshot() {
		return {
			id: this.id,
			name: this.model.displayName,
			model: this.model.id,
			kind: "keyboard",
			connection: this.connection,
			connected: true,
			ledCount: this.model.ledCount || 119,
			firmware: "未知",
			batteryPercent: null,
			charging: false
		};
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
		if (typeof options.pageDelayMs === "number") this.protocol.pageDelayMs = Math.max(0, Math.min(30, options.pageDelayMs));
		if (typeof options.paletteSize === "number") this.wirelessPaletteSize = Math.max(0, Math.min(32, options.paletteSize));
		if (typeof options.brightnessPercent === "number") this.brightness = Math.max(0, Math.min(100, options.brightnessPercent));
		if (typeof options.fullFrameMode === "boolean") this.fullFrameMode = options.fullFrameMode;
	}
	/** Apply off/effect/static/perkey lighting with the same semantics as KeyboardLighting.ApplyAsync. */
	async applyLighting(request) {
		this.brightness = Math.max(0, Math.min(100, Math.round(request.brightness)));
		const brightness = this.brightness;
		const level = quantizeBrightness(brightness);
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
			const color = request.color ?? [...colors.values()][0] ?? {
				r: 255,
				g: 255,
				b: 255
			};
			const scaled = scaleColor(color, brightness / 100);
			await this.protocol.setStaticColor(scaled);
			return {
				success: true,
				message: `已设置静态色 ${rgbToHex(color)}`
			};
		}
		const effectId = request.mode === "off" ? 0 : Number.parseInt(request.effectId ?? "", 10);
		const known = /* @__PURE__ */ new Set([
			1,
			2,
			3,
			4,
			5,
			7,
			8,
			10,
			11,
			12,
			13,
			15,
			16,
			17,
			21
		]);
		if (request.mode !== "off" && (!Number.isFinite(effectId) || !known.has(effectId))) return {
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
			message: request.mode === "off" ? "已关闭灯效" : `已应用灯效 ${request.effectId}`
		};
	}
	async applySettings(tapMs, sleepUnits30s, debounceLevel, baseEffect, strips) {
		if (strips) this.protocol.setStripSettings(strips.ambient, strips.side);
		await this.protocol.applyDeviceSettingsWithBaseline(tapMs, sleepUnits30s, debounceLevel, baseEffect);
	}
	async applyStrips(ambient, side, baseEffect) {
		await this.protocol.applyStrips(ambient, side, baseEffect);
	}
	/** Legacy ShowFrameAsync behavior (wired single 520B frame / 2.4G 0x88 groups). */
	async showFrame(incoming, brightnessPercentOverride) {
		const brightness = brightnessPercentOverride ?? this.brightness;
		let colors = incoming;
		if (brightness < 100 && colors.size > 0) {
			const k = brightness / 100;
			const scaled = /* @__PURE__ */ new Map();
			for (const [index, color] of colors) scaled.set(index, scaleColor(color, k));
			colors = scaled;
		}
		if (this.protocol.hasWiredFrame) {
			this.streamColors.clear();
			this.framesSinceKeyframe = 0;
			const started = Date.now();
			await this.protocol.sendWiredFrame(colors);
			this.protocol.lastFramePages = 1;
			this.protocol.lastFrameGroups = 1;
			this.protocol.lastFramePayloadBytes = 0;
			this.protocol.lastFrameSendMs = Date.now() - started;
			return;
		}
		let hasLit = false;
		for (const color of colors.values()) if (!isBlack(color)) {
			hasLit = true;
			break;
		}
		if (!hasLit) {
			const now = Date.now();
			if (this.streamColors.size > 0 || this.lastKeepAliveAt === 0) {
				this.streamColors.clear();
				this.framesSinceKeyframe = 0;
				const started = Date.now();
				await this.protocol.sendClear();
				this.lastKeepAliveAt = now === 0 ? 1 : now;
				this.protocol.lastFramePages = 1;
				this.protocol.lastFrameGroups = 0;
				this.protocol.lastFramePayloadBytes = 0;
				this.protocol.lastFrameSendMs = Date.now() - started;
				return;
			}
			if (now - this.lastKeepAliveAt >= 100) {
				const started = Date.now();
				await this.protocol.sendStreamKeepAlive();
				this.lastKeepAliveAt = now;
				this.protocol.lastFramePages = 1;
				this.protocol.lastFrameGroups = 0;
				this.protocol.lastFramePayloadBytes = 0;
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
		const { groups, lit } = keyframe ? planFullFrame(quantized, this.streamColors) : planFrame(quantized, this.streamColors);
		if (groups.length === 0) {
			this.protocol.lastFramePages = 0;
			this.protocol.lastFrameGroups = 0;
			this.protocol.lastFramePayloadBytes = 0;
			this.protocol.lastFrameSendMs = 0;
			return;
		}
		await this.protocol.sendColorGroups(groups);
		this.streamColors = new Map(lit);
		this.lastKeepAliveAt = 0;
		this.framesSinceKeyframe = keyframe ? 0 : this.framesSinceKeyframe + 1;
	}
	close() {
		if (this.disposed) return;
		this.disposed = true;
		this.protocol.close();
	}
};
function sameColors(a, b) {
	if (a.size !== b.size) return false;
	for (const [key, color] of a) {
		const previous = b.get(key);
		if (!previous || !rgbEquals(previous, color)) return false;
	}
	return true;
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
/**
* k98pro.json `keys[]` -> MusicVisualRenderer LedKey list (center coordinates,
* same derivation as legacy LedLayout.AddKeys / KeyboardViewModel.BuildLedKeys).
*/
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
var K98MusicEngine = class {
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
	/** Pages of the last frame actually sent (wired = 1); read via a device probe. */
	pageCost;
	constructor(keys, publish, isWired, pageCost) {
		this.publish = publish;
		this.isWired = isWired;
		this.keys = keys;
		this.pageCost = pageCost ?? (() => 1);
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
			this.runningFlag = true;
			this.loopPromise = this.loop();
			started = true;
			try {
				this.audio.start();
			} catch (error) {
				this.lastError = error instanceof Error ? error.message : String(error);
				console.warn(`[k98pro-node] music audio start: ${this.lastError}`);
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
			console.warn(`[k98pro-node] music audio stop: ${error instanceof Error ? error.message : String(error)}`);
		}
		const promise = this.loopPromise;
		this.loopPromise = null;
		if (promise) await Promise.race([promise, sleep$2(800)]);
		this.frame = /* @__PURE__ */ new Map();
		this.frameVersion++;
		this.silent = false;
		this.renderer = null;
		this.renderedPatternId = "";
	}
	/**
	* Target start-to-start period for the StreamSink pump on wired devices
	* (OC = fixed 50 ms; normal wired = legacy PumpLoop interval / speed).
	*/
	wiredPeriodMs(deviceId) {
		if (!this.isWired(deviceId) || !this.pattern) return null;
		applyMusicTuning(this.tuning, this.config, true);
		return this.nextPeriodMs(this.pattern, this.config, true, deviceId, Date.now());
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
				console.warn(`[k98pro-node] music loop: ${this.lastError}`);
			}
			const period = this.nextPeriodMs(pattern, cfg, wired, deviceId, tickStart);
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
	/**
	* Cadence rules (legacy KeyboardViewModel.PumpLoop + MusicTuning):
	*  - Wired OC: fixed 50 ms cycle (single 09 08 write is ~47 ms; avoids error 121).
	*  - Wired normal: pattern interval, or max(FrameMsForPageCost(pages), FrameMsFor(lit)),
	*    divided by speed, clamped to 44..200 ms; the period is measured from frame start.
	*  - Wireless: legacy MusicEngine rule — pattern interval / speed, clamped 33..250 ms.
	*/
	nextPeriodMs(pattern, cfg, wired, deviceId, tickStart) {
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
// module-src/kit/node/stream-sink.ts
var sleep$1 = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
		if (loops.length > 0) await Promise.race([Promise.all(loops), sleep$1(800)]);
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
				await sleep$1(120);
				continue;
			}
			try {
				if (pump.pumping) {
					await sleep$1(5);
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
				await sleep$1(wait);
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
			if (remaining > 0) await sleep$1(remaining);
		}
	}
};
// module-src/keyboard-k98pro/main/node/k98-host.ts
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Strict base64 check matching .NET Convert.FromBase64String. */
function isStrictBase64(text) {
	const trimmed = text.trim();
	if (trimmed.length === 0 || trimmed.length % 4 !== 0) return false;
	if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) return false;
	return trimmed.indexOf("=") === -1 || trimmed.indexOf("=") >= trimmed.length - 2;
}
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
var K98Host = class {
	model;
	emitEvent;
	devices = [];
	hooks = new InputHooks();
	gif;
	music;
	stream;
	/** Producers that render live frames; only one may run at a time. */
	producers;
	pollTimer = null;
	probing = null;
	deviceSignature = "";
	deviceBaselineReady = false;
	devicesChangedTimer = null;
	disposed = false;
	constructor(options) {
		this.model = options.model;
		this.emitEvent = options.emitEvent;
		this.stream = new StreamSink((deviceId) => this.findDevice(deviceId), (deviceId) => this.findDevice(deviceId)?.model.ledCount ?? 119);
		this.gif = new GifPlayer((deviceId, frame) => this.stream.publish(deviceId, frame));
		this.music = new K98MusicEngine(buildMusicKeys(this.model.keys), (deviceId, frame) => this.stream.publish(deviceId, frame), (deviceId) => this.findDevice(deviceId)?.connection === "wired", (deviceId) => this.findDevice(deviceId)?.protocol.lastFramePages ?? 1);
		this.producers = [this.music, this.gif];
		this.hooks.onCaptured((name, down) => {
			this.emitEvent("input_event", {
				name,
				down
			});
		});
	}
	async start() {
		await this.refreshDevices(false);
		this.pollTimer = setInterval(() => {
			this.refreshDevices(false);
		}, 2e3);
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
		this.hooks.dispose();
		for (const device of this.devices.splice(0)) device.close();
	}
	findDevice(deviceId) {
		if (deviceId) {
			const match = this.devices.find((device) => device.id.toLowerCase() === deviceId.toLowerCase());
			if (match) return match;
		}
		return this.devices[0] ?? null;
	}
	async refreshDevices(forceRefresh) {
		if (this.probing) return this.probing;
		this.probing = (async () => {
			try {
				await K98Device.probe(this.model, this.devices, () => this.scheduleDevicesChanged());
				const signature = this.devices.map((device) => `${device.id}:${device.connection}:${device.interfacePath}`).join("|");
				if (!this.deviceBaselineReady) {
					this.deviceBaselineReady = true;
					this.deviceSignature = signature;
				} else if (signature !== this.deviceSignature) {
					this.deviceSignature = signature;
					this.scheduleDevicesChanged();
				}
			} catch (error) {
				console.warn(`[k98pro-node] device probe failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		})();
		try {
			await this.probing;
		} finally {
			this.probing = null;
		}
	}
	scheduleDevicesChanged() {
		if (this.devicesChangedTimer) clearTimeout(this.devicesChangedTimer);
		this.devicesChangedTimer = setTimeout(() => {
			this.devicesChangedTimer = null;
			this.emitEvent("devices_changed", { devices: this.buildDevices() });
		}, 300);
	}
	buildDevices() {
		return this.devices.map((device) => device.snapshot());
	}
	async stopProducer(producer) {
		if (!producer.running) return;
		await producer.stop();
	}
	/** Stops every frame producer; used by effect/static/perkey commands and stream_stop. */
	async stopProducers() {
		await Promise.all(this.producers.map((producer) => this.stopProducer(producer)));
		this.stream.clear();
	}
	/** Ensures no other live producer keeps publishing while a new one starts. */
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
		for (const device of this.devices) device.setWiredFramePeriod(null);
		if (wasMusic) {
			const device = this.findDevice(null);
			if (device) device.protocol.pageDelayMs = 6;
		}
	}
	async executeCommand(root) {
		const id = typeof root.id === "number" ? root.id : null;
		const cmd = str(root, "cmd");
		if (!cmd) return;
		try {
			const reply = await this.dispatch(cmd, root);
			if (reply && id !== null) this.reply(id, reply);
		} catch (error) {
			console.warn(`[k98pro-node] command error: ${error instanceof Error ? error.message : String(error)}`);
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
				this.stream.handleFrameCommand(root);
				return {
					ok: true,
					message: "frame"
				};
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
			case "status": return {
				ok: true,
				message: "ok",
				...this.stream.diagnostics()
			};
			case "off": return this.cmdOff(root);
			case "effect": return this.cmdEffect(root);
			case "static": return this.cmdStatic(root);
			case "perkey": return this.cmdPerKey(root);
			case "strips": return this.cmdStrips(root);
			case "settings_apply": return this.cmdSettings(root);
			case "clock_sync": return this.cmdClockSync(root);
			case "win_lock_set": return this.cmdWinLock(root);
			case "keymap_apply": return this.cmdKeymapApply(root);
			case "keymap_read": return this.cmdKeymapRead(root);
			case "record_start": return this.cmdRecordStart(root);
			case "record_stop":
				this.hooks.stopInputHook();
				return {
					ok: true,
					message: "录制已停止"
				};
			case "restore_layer": return this.cmdRestoreLayer(root);
			case "restore_keymaps": return this.cmdRestoreKeymaps(root);
			case "stream_tune": return this.cmdStreamTune(root);
			case "stream_stop":
				await this.stopStreamInternal();
				return {
					ok: true,
					message: "stream stopped"
				};
			case "music_start": return await this.cmdMusicStart(root);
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
			case "gif_start": return await this.cmdGifStart(root);
			case "gif_update": return this.cmdGifUpdate(root);
			case "gif_stop":
				await this.gif.stop();
				this.stream.clear();
				return {
					ok: true,
					message: "GIF 灯效已停止"
				};
			case "gif_status": return {
				ok: true,
				message: "ok",
				...this.gif.buildStatus()
			};
			case "screen_send": return await this.cmdScreenSend(root);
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
				color: clampInt(int(item, "color", 0), 0, 6),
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
	setStripState(root, device) {
		if (!device) return;
		const strips = this.parseStrips(root);
		if (strips) device.protocol.setStripSettings(strips.ambient, strips.side);
	}
	parseColors(root, fillBlack, device) {
		const map = /* @__PURE__ */ new Map();
		const ledCount = device?.model.ledCount ?? 119;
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
	async cmdOff(root) {
		await this.stopStreamInternal();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		this.setStripState(root, device);
		const result = await device.applyLighting({
			mode: "off",
			brightness: 100,
			speed: 50,
			color: { ...WHITE }
		});
		return {
			ok: result.success,
			message: result.message || "已关闭灯效"
		};
	}
	async cmdEffect(root) {
		await this.stopStreamInternal();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const effectId = str(root, "effectId") ?? "1";
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const speed = clampInt(int(root, "speed", 50), 0, 100);
		const rainbow = bool(root, "rainbow", false);
		const color = parseRgb(str(root, "color"), { ...WHITE });
		this.setStripState(root, device);
		const result = await device.applyLighting({
			mode: "effect",
			effectId,
			brightness,
			speed,
			rainbow,
			color
		});
		console.warn(`[k98pro-node] effect ${effectId} bri=${brightness} spd=${speed} rainbow=${rainbow} color=${rgbToHex(color)} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已应用灯效 ${effectId}`
		};
	}
	async cmdStatic(root) {
		await this.stopStreamInternal();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const color = parseRgb(str(root, "color"), { ...WHITE });
		this.setStripState(root, device);
		const result = await device.applyLighting({
			mode: "static",
			brightness,
			speed: 50,
			color
		});
		console.warn(`[k98pro-node] static color=${rgbToHex(color)} bri=${brightness} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已设置静态色 ${rgbToHex(color)}`
		};
	}
	async cmdPerKey(root) {
		await this.stopStreamInternal();
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const brightness = clampInt(int(root, "brightness", 100), 0, 100);
		const speed = clampInt(int(root, "speed", 50), 0, 100);
		const colors = this.parseColors(root, true, device);
		this.setStripState(root, device);
		const result = await device.applyLighting({
			mode: "perkey",
			brightness,
			speed,
			colors
		});
		const lit = [...colors.values()].filter((c) => c.r || c.g || c.b).length;
		console.warn(`[k98pro-node] perkey keys=${colors.size} lit=${lit} -> ${result.success} ${result.message}`);
		return {
			ok: result.success,
			message: result.message || `已写入键盘逐键颜色（${lit} 键点亮）`
		};
	}
	async cmdStrips(root) {
		await this.stopStreamInternal();
		const device = this.findDevice(str(root, "deviceId"));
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
		console.warn(`[k98pro-node] strips ambient(m=${strips.ambient.mode} c=${strips.ambient.color} b=${strips.ambient.brightness} s=${strips.ambient.speed}) side(m=${strips.side.mode} c=${strips.side.color} b=${strips.side.brightness} s=${strips.side.speed}) -> ok`);
		return {
			ok: true,
			message: "已写入灯条与侧灯设置"
		};
	}
	async cmdSettings(root) {
		await this.stopStreamInternal();
		const device = this.findDevice(str(root, "deviceId"));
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
		console.warn(`[k98pro-node] settings_apply tapMs=${tapMs} sleepUnits=${sleepUnits} debounce=${debounce} -> ok`);
		return {
			ok: true,
			message: "键盘设置已写入"
		};
	}
	async cmdClockSync(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		await device.protocol.syncClock(/* @__PURE__ */ new Date());
		console.warn("[k98pro-node] clock_sync -> ok");
		return {
			ok: true,
			message: "已同步当前时间到键盘"
		};
	}
	cmdWinLock(root) {
		const enabled = bool(root, "enabled", false);
		const ok = this.hooks.setWinLock(enabled);
		console.warn(`[k98pro-node] win_lock_set enabled=${enabled} -> ${ok}`);
		if (!ok && enabled) return {
			ok: false,
			message: "无法启用 Win 键锁定：全局键盘钩子安装失败"
		};
		return {
			ok: true,
			message: enabled ? "Win 键锁定已开启" : "Win 键锁定已关闭"
		};
	}
	async cmdRecordStart(root) {
		const parent = int(root, "parentPid", 0);
		const ok = this.hooks.startInputHook(parent > 0 ? parent : 0);
		console.warn(`[k98pro-node] record_start ok=${ok}`);
		return ok ? {
			ok: true,
			message: "录制已开始"
		} : {
			ok: false,
			message: "无法安装全局输入钩子"
		};
	}
	async cmdKeymapApply(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const layer = clampInt(int(root, "layer", 0), 0, 3);
		const skipped = [];
		const emptyMacroSkipped = [];
		const slotMap = /* @__PURE__ */ new Map();
		const macroTable = buildMacroTable(Array.isArray(root.macros) ? root.macros : []);
		const nonEmptyMacros = /* @__PURE__ */ new Set();
		for (let i = 1; i < macroTable.length; i++) if (macroTable[i].steps.length > 0) nonEmptyMacros.add(i);
		if (Array.isArray(root.resetKeys)) for (const [slot, code] of buildResetSlots(root.resetKeys, layer, device.protocol)) slotMap.set(slot, code);
		const bindings = root.bindings;
		for (const [slot, code] of buildSlotCodes(bindings, device.protocol, skipped, nonEmptyMacros, emptyMacroSkipped)) slotMap.set(slot, code);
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
			const layerNames = [
				"默认",
				"FN1",
				"FN2",
				"Tap"
			];
			if (slotMap.size > 0) {
				let baseTable = null;
				if (device.connection === "wired") try {
					baseTable = await device.protocol.readLayer(layer);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					console.warn(`[k98pro-node] keymap base read failed: ${message}`);
					return {
						ok: false,
						message: `读取键盘当前键位失败，已取消写入：${message}`
					};
				}
				await device.protocol.applySlotCodes(slotMap, layer, baseTable);
			}
			if (usesMacro) {
				const nonEmpty = nonEmptyMacros.size;
				if (slotMap.size > 0 || nonEmpty > 0) await device.protocol.applyMacroTable(macroTable);
				if (slotMap.size === 0) {
					console.warn(`[k98pro-node] macro update only macros=${nonEmpty}`);
					const only = nonEmpty === 0 ? "还没有可同步的宏" : `已同步 ${nonEmpty} 条宏到键盘`;
					return {
						ok: nonEmpty > 0,
						message: only
					};
				}
				let message = nonEmpty === 0 ? `已写入键盘：${slotMap.size} 个键位（${layerNames[layer]}）` : `已写入键盘：${slotMap.size} 个键位 + ${nonEmpty} 条宏（${layerNames[layer]}）`;
				if (emptyMacroSkipped.length > 0) message += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join("、")}）`;
				else if (skipped.length > 0) message += `；跳过 ${skipped.length} 项`;
				console.warn(`[k98pro-node] keymap layer=${layer} slots=${slotMap.size} macros=${nonEmpty} emptyMacroSkipped=${emptyMacroSkipped.length}`);
				return {
					ok: true,
					message
				};
			}
			console.warn(`[k98pro-node] keymap layer=${layer} slots=${slotMap.size} emptyMacroSkipped=${emptyMacroSkipped.length}`);
			let plain = `已写入键盘：${slotMap.size} 个键位（${layerNames[layer]}）`;
			if (emptyMacroSkipped.length > 0) plain += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join("、")}）`;
			else if (skipped.length > 0) plain += `；跳过 ${skipped.length} 项`;
			return {
				ok: true,
				message: plain
			};
		} catch (error) {
			console.warn(`[k98pro-node] keymap error: ${error instanceof Error ? error.message : String(error)}`);
			return {
				ok: false,
				message: `写入失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async cmdKeymapRead(root) {
		const device = this.findDevice(str(root, "deviceId"));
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
				const slotList = decodeTable(layer, table, device.protocol).map((slot) => {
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
			console.warn(`[k98pro-node] keymap_read layers=${uniqueLayers.join(",")}`);
			return {
				ok: true,
				message: "已读取键盘键位",
				layers: result
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`[k98pro-node] keymap_read error: ${message}`);
			return {
				ok: false,
				message
			};
		}
	}
	async cmdRestoreLayer(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const layer = clampInt(int(root, "layer", 0), 0, 3);
		const names = [
			"默认",
			"FN1",
			"FN2",
			"Tap"
		];
		try {
			await device.protocol.restoreLayer(layer);
			console.warn(`[k98pro-node] restore layer=${layer}`);
			return {
				ok: true,
				message: `已恢复「${names[layer]}」的默认按键`
			};
		} catch (error) {
			return {
				ok: false,
				message: `重置失败：${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	async cmdRestoreKeymaps(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		try {
			await device.protocol.restoreKeyMaps();
			console.warn("[k98pro-node] restore keymaps (4 layers)");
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
		if (!device) return {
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
			message: `已更新流式参数：页延时 ${diagnostics.pageDelayMs}ms / 调色板 ${diagnostics.paletteSize} 色`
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
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		const config = this.parseMusicConfig(root);
		await this.stopOtherProducers(this.music);
		const pattern = findMusicPattern(config.patternId);
		device.protocol.pageDelayMs = pattern && pattern.pageDelayMs > 0 ? pattern.pageDelayMs : 6;
		const result = this.music.startOrUpdate(device.id, config);
		if (result.ok) device.setWiredFramePeriod(device.connection === "wired" ? this.music.wiredPeriodMs(device.id) : null);
		console.warn(`[k98pro-node] music_start pattern=${config.patternId} chromatic=${config.chromatic} wired=${device.connection === "wired"} ok=${result.ok} ${result.message}`);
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
		await this.stopStreamInternal();
		const result = this.gif.startOrUpdate(device.id, config, true);
		console.warn(`[k98pro-node] gif_start gif=${config.gifId} frames=${config.frames.length} speed=${config.speed} brightness=${config.brightness} ok=${result.ok} ${result.message}`);
		return {
			ok: result.ok,
			message: result.message
		};
	}
	cmdGifUpdate(root) {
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
	async cmdScreenSend(root) {
		const device = this.findDevice(str(root, "deviceId"));
		if (!device) return {
			ok: false,
			message: "键盘未连接"
		};
		if (device.connection !== "wired") return {
			ok: false,
			message: "屏幕图像只支持 USB 有线连接"
		};
		const intervalMs = Math.max(20, Math.min(2e3, int(root, "intervalMs", 100)));
		const rawFrames = root.frames;
		if (!Array.isArray(rawFrames)) return {
			ok: false,
			message: "没有可下发的屏幕帧"
		};
		const frames = [];
		for (const item of rawFrames) {
			if (frames.length >= 40) break;
			if (typeof item !== "string" || !item.trim()) continue;
			if (!isStrictBase64(item)) return {
				ok: false,
				message: "屏幕帧数据格式无效"
			};
			let bytes;
			try {
				bytes = Buffer.from(item, "base64");
			} catch {
				return {
					ok: false,
					message: "屏幕帧数据格式无效"
				};
			}
			if (bytes.length !== 64800) return {
				ok: false,
				message: "屏幕帧长度无效（需要 240×135 RGB565）"
			};
			frames.push(new Uint8Array(bytes));
		}
		if (frames.length === 0) return {
			ok: false,
			message: "没有可下发的屏幕帧"
		};
		await this.stopStreamInternal();
		const started = Date.now();
		try {
			const deviceId = str(root, "deviceId") ?? "";
			const frameCount = frames.length;
			await device.protocol.sendScreenFrames(frames, intervalMs, (value) => {
				const clamped = Math.max(0, Math.min(1, value));
				this.emitEvent("screen_progress", {
					deviceId,
					progress: clamped,
					frameCount,
					frameIndex: Math.min(frameCount, Math.max(1, Math.ceil(clamped * frameCount)))
				});
			});
			console.warn(`[k98pro-node] screen_send frames=${frames.length} interval=${intervalMs} durationMs=${Date.now() - started} -> ok`);
			return {
				ok: true,
				message: `已下发到屏幕：${frames.length} 帧`
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`[k98pro-node] screen_send failed: ${message}`);
			return {
				ok: false,
				message: `下发到屏幕失败：${message}`
			};
		}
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
// module-src/keyboard-k98pro/main/node/host-entry.ts
/**
* 凌豹K98Pro Node HID host (`hid-host.cjs`).
* All transport/bootstrapping lives in kit/node/host-entry; this entry only
* supplies the K98 model data path and host factory.
*/
runJsonLineHost({
	logPrefix: "k98pro-node",
	modelFile: "k98pro.json",
	modelEnvVars: ["K98_MODEL_PATH"],
	onModelLoaded: (model) => {
		console.error(`[k98pro-node] Keyboard model loaded: ${model.displayName}, ${model.keys.length} keys, ${model.ledCount} LEDs.`);
	},
	createHost: (model, emitEvent) => new K98Host({
		model,
		emitEvent
	})
});
