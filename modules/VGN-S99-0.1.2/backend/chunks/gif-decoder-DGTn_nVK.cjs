// module-src/keyboard-s99/shared/keyboard-layout.ts
var KEYBOARD_LAYOUT_WIDTH = 19.5;
var KEYBOARD_LAYOUT_HEIGHT = 6.5;
var KEYBOARD_KEY_SLOTS = [
	[
		"Esc",
		0,
		0,
		1,
		1,
		0
	],
	[
		"F1",
		1.25,
		0,
		1,
		1,
		1
	],
	[
		"F2",
		2.25,
		0,
		1,
		1,
		2
	],
	[
		"F3",
		3.25,
		0,
		1,
		1,
		3
	],
	[
		"F4",
		4.25,
		0,
		1,
		1,
		4
	],
	[
		"F5",
		5.5,
		0,
		1,
		1,
		5
	],
	[
		"F6",
		6.5,
		0,
		1,
		1,
		6
	],
	[
		"F7",
		7.5,
		0,
		1,
		1,
		7
	],
	[
		"F8",
		8.5,
		0,
		1,
		1,
		8
	],
	[
		"F9",
		9.75,
		0,
		1,
		1,
		9
	],
	[
		"F10",
		10.75,
		0,
		1,
		1,
		10
	],
	[
		"F11",
		11.75,
		0,
		1,
		1,
		11
	],
	[
		"F12",
		12.75,
		0,
		1,
		1,
		12
	],
	[
		"Insert",
		15.5,
		0,
		1,
		1,
		13
	],
	[
		"Home",
		16.5,
		0,
		1,
		1,
		14
	],
	[
		"PgUp",
		17.5,
		0,
		1,
		1,
		15
	],
	[
		"`",
		0,
		1.25,
		1,
		1,
		16
	],
	[
		"1",
		1,
		1.25,
		1,
		1,
		17
	],
	[
		"2",
		2,
		1.25,
		1,
		1,
		18
	],
	[
		"3",
		3,
		1.25,
		1,
		1,
		19
	],
	[
		"4",
		4,
		1.25,
		1,
		1,
		20
	],
	[
		"5",
		5,
		1.25,
		1,
		1,
		21
	],
	[
		"6",
		6,
		1.25,
		1,
		1,
		22
	],
	[
		"7",
		7,
		1.25,
		1,
		1,
		23
	],
	[
		"8",
		8,
		1.25,
		1,
		1,
		24
	],
	[
		"9",
		9,
		1.25,
		1,
		1,
		25
	],
	[
		"0",
		10,
		1.25,
		1,
		1,
		26
	],
	[
		"-",
		11,
		1.25,
		1,
		1,
		27
	],
	[
		"=",
		12,
		1.25,
		1,
		1,
		28
	],
	[
		"Backspace",
		13,
		1.25,
		2,
		1,
		29
	],
	[
		"PgDn",
		18.5,
		0,
		1,
		1,
		30
	],
	[
		"Delete",
		14,
		0,
		1,
		1,
		31
	],
	[
		"Tab",
		0,
		2.25,
		1.5,
		1,
		32
	],
	[
		"Q",
		1.5,
		2.25,
		1,
		1,
		33
	],
	[
		"W",
		2.5,
		2.25,
		1,
		1,
		34
	],
	[
		"E",
		3.5,
		2.25,
		1,
		1,
		35
	],
	[
		"R",
		4.5,
		2.25,
		1,
		1,
		36
	],
	[
		"T",
		5.5,
		2.25,
		1,
		1,
		37
	],
	[
		"Y",
		6.5,
		2.25,
		1,
		1,
		38
	],
	[
		"U",
		7.5,
		2.25,
		1,
		1,
		39
	],
	[
		"I",
		8.5,
		2.25,
		1,
		1,
		40
	],
	[
		"O",
		9.5,
		2.25,
		1,
		1,
		41
	],
	[
		"P",
		10.5,
		2.25,
		1,
		1,
		42
	],
	[
		"[",
		11.5,
		2.25,
		1,
		1,
		43
	],
	[
		"]",
		12.5,
		2.25,
		1,
		1,
		44
	],
	[
		"\\",
		13.5,
		2.25,
		1.5,
		1,
		45
	],
	[
		"CapsLock",
		0,
		3.25,
		1.75,
		1,
		48
	],
	[
		"A",
		1.75,
		3.25,
		1,
		1,
		49
	],
	[
		"S",
		2.75,
		3.25,
		1,
		1,
		50
	],
	[
		"D",
		3.75,
		3.25,
		1,
		1,
		51
	],
	[
		"F",
		4.75,
		3.25,
		1,
		1,
		52
	],
	[
		"G",
		5.75,
		3.25,
		1,
		1,
		53
	],
	[
		"H",
		6.75,
		3.25,
		1,
		1,
		54
	],
	[
		"J",
		7.75,
		3.25,
		1,
		1,
		55
	],
	[
		"K",
		8.75,
		3.25,
		1,
		1,
		56
	],
	[
		"L",
		9.75,
		3.25,
		1,
		1,
		57
	],
	[
		";",
		10.75,
		3.25,
		1,
		1,
		58
	],
	[
		"'",
		11.75,
		3.25,
		1,
		1,
		59
	],
	[
		"Enter",
		12.75,
		3.25,
		2.25,
		1,
		61
	],
	[
		"LShift",
		0,
		4.25,
		2.25,
		1,
		64
	],
	[
		"Z",
		2.25,
		4.25,
		1,
		1,
		66
	],
	[
		"X",
		3.25,
		4.25,
		1,
		1,
		67
	],
	[
		"C",
		4.25,
		4.25,
		1,
		1,
		68
	],
	[
		"V",
		5.25,
		4.25,
		1,
		1,
		69
	],
	[
		"B",
		6.25,
		4.25,
		1,
		1,
		70
	],
	[
		"N",
		7.25,
		4.25,
		1,
		1,
		71
	],
	[
		"M",
		8.25,
		4.25,
		1,
		1,
		72
	],
	[
		",",
		9.25,
		4.25,
		1,
		1,
		73
	],
	[
		".",
		10.25,
		4.25,
		1,
		1,
		74
	],
	[
		"/",
		11.25,
		4.25,
		1,
		1,
		75
	],
	[
		"RShift",
		12.25,
		4.25,
		1.75,
		1,
		77
	],
	[
		"Up",
		14.25,
		4.5,
		1,
		1,
		78
	],
	[
		"Num1",
		15.5,
		4.25,
		1,
		1,
		79
	],
	[
		"LCtrl",
		0,
		5.25,
		1.25,
		1,
		80
	],
	[
		"LWin",
		1.25,
		5.25,
		1.25,
		1,
		81
	],
	[
		"LAlt",
		2.5,
		5.25,
		1.25,
		1,
		82
	],
	[
		"Space",
		3.75,
		5.25,
		6.25,
		1,
		85
	],
	[
		"RAlt",
		10,
		5.25,
		1,
		1,
		89
	],
	[
		"FN",
		11,
		5.25,
		1,
		1,
		90
	],
	[
		"RCtrl",
		12,
		5.25,
		1,
		1,
		92
	],
	[
		"Left",
		13.25,
		5.5,
		1,
		1,
		93
	],
	[
		"Down",
		14.25,
		5.5,
		1,
		1,
		94
	],
	[
		"Right",
		15.25,
		5.5,
		1,
		1,
		95
	],
	[
		"NumLock",
		15.5,
		1.25,
		1,
		1,
		96
	],
	[
		"Num /",
		16.5,
		1.25,
		1,
		1,
		97
	],
	[
		"Num*",
		17.5,
		1.25,
		1,
		1,
		98
	],
	[
		"Num-",
		18.5,
		1.25,
		1,
		1,
		99
	],
	[
		"Num7",
		15.5,
		2.25,
		1,
		1,
		100
	],
	[
		"Num8",
		16.5,
		2.25,
		1,
		1,
		101
	],
	[
		"Num9",
		17.5,
		2.25,
		1,
		1,
		102
	],
	[
		"Num4",
		15.5,
		3.25,
		1,
		1,
		103
	],
	[
		"Num5",
		16.5,
		3.25,
		1,
		1,
		104
	],
	[
		"Num6",
		17.5,
		3.25,
		1,
		1,
		105
	],
	[
		"Num+",
		18.5,
		2.25,
		1,
		2,
		106
	],
	[
		"Num2",
		16.5,
		4.25,
		1,
		1,
		107
	],
	[
		"Num3",
		17.5,
		4.25,
		1,
		1,
		108
	],
	[
		"Num0",
		16.5,
		5.25,
		1,
		1,
		109
	],
	[
		"Num .",
		17.5,
		5.25,
		1,
		1,
		110
	],
	[
		"Enter",
		18.5,
		4.25,
		1,
		2,
		111
	]
];
// module-src/kit/main/gif/gif-decoder.ts
var BufferReader = class {
	buf;
	pos = 0;
	constructor(buf) {
		this.buf = buf;
	}
	get remaining() {
		return this.buf.length - this.pos;
	}
	u8() {
		if (this.pos >= this.buf.length) throw new Error("GIF 数据意外结束");
		return this.buf[this.pos++];
	}
	u16() {
		return this.u8() | this.u8() << 8;
	}
	bytes(count) {
		if (this.pos + count > this.buf.length) throw new Error("GIF 数据意外结束");
		const out = this.buf.subarray(this.pos, this.pos + count);
		this.pos += count;
		return out;
	}
	/** One size-prefixed data block; size 0 is the terminator. */
	block() {
		const size = this.u8();
		return size === 0 ? /* @__PURE__ */ new Uint8Array(0) : this.bytes(size);
	}
	skipBlocks() {
		while (this.pos < this.buf.length) {
			const size = this.u8();
			if (size === 0) return;
			this.pos += size;
			if (this.pos > this.buf.length) throw new Error("GIF 子块越界");
		}
	}
	readBlockChain() {
		const parts = [];
		let total = 0;
		while (this.pos < this.buf.length) {
			const size = this.u8();
			if (size === 0) break;
			const part = this.bytes(size);
			parts.push(part);
			total += part.length;
		}
		const out = new Uint8Array(total);
		let offset = 0;
		for (const part of parts) {
			out.set(part, offset);
			offset += part.length;
		}
		return out;
	}
};
function readColorTable(reader, size) {
	return reader.bytes(size * 3);
}
function lzwDecode(minCodeSize, data, pixelCount) {
	const clearCode = 1 << minCodeSize;
	const endCode = clearCode + 1;
	const out = new Uint8Array(pixelCount);
	let outPos = 0;
	let codeSize = minCodeSize + 1;
	let bitPos = 0;
	let nextCode = endCode + 1;
	let dictionary = new Array(4096);
	const resetDictionary = () => {
		dictionary = new Array(4096);
		for (let i = 0; i < clearCode; i++) dictionary[i] = Uint8Array.of(i);
		codeSize = minCodeSize + 1;
		nextCode = endCode + 1;
	};
	resetDictionary();
	const readCode = () => {
		const bytePos = bitPos >> 3;
		const bitOffset = bitPos & 7;
		const b0 = data[bytePos] ?? 0;
		const b1 = data[bytePos + 1] ?? 0;
		const b2 = data[bytePos + 2] ?? 0;
		const value = (b0 | b1 << 8 | b2 << 16) >> bitOffset & (1 << codeSize) - 1;
		bitPos += codeSize;
		return value;
	};
	let prev = null;
	while (bitPos < data.length * 8 && outPos < pixelCount) {
		const code = readCode();
		if (code === clearCode) {
			resetDictionary();
			prev = null;
			continue;
		}
		if (code === endCode) break;
		let entry;
		if (code < nextCode && dictionary[code]) entry = dictionary[code];
		else if (code === nextCode && prev) {
			entry = new Uint8Array(prev.length + 1);
			entry.set(prev);
			entry[prev.length] = prev[0];
		} else break;
		const take = Math.min(entry.length, pixelCount - outPos);
		for (let i = 0; i < take; i++) out[outPos++] = entry[i];
		if (prev && nextCode < 4096) {
			const next = new Uint8Array(prev.length + 1);
			next.set(prev);
			next[prev.length] = entry[0];
			dictionary[nextCode++] = next;
			if (nextCode === 1 << codeSize && codeSize < 12) codeSize++;
		}
		prev = entry;
	}
	return out;
}
function deinterlace(indices, width, height) {
	const out = new Uint8Array(indices.length);
	const passes = [
		[0, 8],
		[4, 8],
		[2, 4],
		[1, 2]
	];
	let srcRow = 0;
	for (const [start, step] of passes) for (let y = start; y < height && srcRow < height; y += step) {
		const from = srcRow * width;
		out.set(indices.subarray(from, from + width), y * width);
		srcRow++;
	}
	return out;
}
function parseGif(buf) {
	const reader = new BufferReader(buf);
	const header = String.fromCharCode(...reader.bytes(6));
	if (header !== "GIF87a" && header !== "GIF89a") throw new Error("不是有效的 GIF 文件");
	const width = reader.u16();
	const height = reader.u16();
	if (width <= 0 || height <= 0 || width > 8192 || height > 8192) throw new Error("GIF 画布尺寸无效");
	const packed = reader.u8();
	reader.u8();
	reader.u8();
	const gctSize = packed & 128 ? 1 << (packed & 7) + 1 : 0;
	const globalColorTable = gctSize > 0 ? readColorTable(reader, gctSize) : null;
	let pendingDelay = 0;
	let pendingDisposal = 0;
	let pendingTransparent = null;
	const rawFrames = [];
	while (reader.remaining > 0) {
		const marker = reader.u8();
		if (marker === 59) break;
		if (marker === 33) {
			if (reader.u8() === 249) {
				const first = reader.block();
				if (first.length >= 4) {
					const gcePacked = first[0];
					pendingDisposal = gcePacked >> 2 & 7;
					pendingDelay = first[1] | first[2] << 8;
					pendingTransparent = gcePacked & 1 ? first[3] : null;
				}
				reader.skipBlocks();
			} else reader.skipBlocks();
			continue;
		}
		if (marker === 44) {
			const left = reader.u16();
			const top = reader.u16();
			const frameW = reader.u16();
			const frameH = reader.u16();
			const descPacked = reader.u8();
			if (frameW <= 0 || frameH <= 0 || left + frameW > width || top + frameH > height) throw new Error("GIF 帧尺寸超出画布");
			const lctFlag = descPacked & 128;
			const interlaced = (descPacked & 64) !== 0;
			const lctSize = lctFlag ? 1 << (descPacked & 7) + 1 : 0;
			const palette = (lctFlag ? readColorTable(reader, lctSize) : null) ?? globalColorTable;
			if (!palette) throw new Error("GIF 缺少调色板");
			const minCodeSize = reader.u8();
			if (minCodeSize < 2 || minCodeSize > 11) throw new Error("GIF LZW 参数无效");
			let indices = lzwDecode(minCodeSize, reader.readBlockChain(), frameW * frameH);
			if (interlaced) indices = deinterlace(indices, frameW, frameH);
			const pixels = new Uint8ClampedArray(frameW * frameH * 4);
			for (let i = 0; i < frameW * frameH; i++) {
				const idx = indices[i];
				if (pendingTransparent !== null && idx === pendingTransparent) continue;
				const p = idx * 3;
				if (p + 2 >= palette.length) continue;
				const o = i * 4;
				pixels[o] = palette[p];
				pixels[o + 1] = palette[p + 1];
				pixels[o + 2] = palette[p + 2];
				pixels[o + 3] = 255;
			}
			rawFrames.push({
				left,
				top,
				width: frameW,
				height: frameH,
				pixels,
				disposal: pendingDisposal,
				delayMs: pendingDelay <= 1 ? 0 : pendingDelay * 10
			});
			pendingDelay = 0;
			pendingDisposal = 0;
			pendingTransparent = null;
			continue;
		}
		break;
	}
	return {
		width,
		height,
		rawFrames
	};
}
function composeFrames(parsed) {
	const { width, height, rawFrames } = parsed;
	let canvas = new Uint8ClampedArray(width * height * 4);
	const frames = [];
	const delays = [];
	for (const raw of rawFrames) {
		const snapshot = raw.disposal === 3 ? new Uint8ClampedArray(canvas) : null;
		for (let y = 0; y < raw.height; y++) {
			const dy = raw.top + y;
			if (dy < 0 || dy >= height) continue;
			for (let x = 0; x < raw.width; x++) {
				const dx = raw.left + x;
				if (dx < 0 || dx >= width) continue;
				const si = (y * raw.width + x) * 4;
				const alpha = raw.pixels[si + 3];
				if (alpha === 0) continue;
				const di = (dy * width + dx) * 4;
				if (alpha === 255) {
					canvas[di] = raw.pixels[si];
					canvas[di + 1] = raw.pixels[si + 1];
					canvas[di + 2] = raw.pixels[si + 2];
					canvas[di + 3] = 255;
				} else {
					const a = alpha / 255;
					const da = canvas[di + 3] / 255;
					const outA = a + da * (1 - a);
					if (outA <= 0) continue;
					for (let c = 0; c < 3; c++) {
						const sc = raw.pixels[si + c] / 255;
						const dc = canvas[di + c] / 255;
						canvas[di + c] = Math.round((sc * a + dc * da * (1 - a)) / outA * 255);
					}
					canvas[di + 3] = Math.round(outA * 255);
				}
			}
		}
		frames.push(new Uint8ClampedArray(canvas));
		delays.push(raw.delayMs);
		if (raw.disposal === 2) for (let y = Math.max(0, raw.top); y < Math.min(height, raw.top + raw.height); y++) {
			const start = (y * width + Math.max(0, raw.left)) * 4;
			const count = (Math.min(width, raw.left + raw.width) - Math.max(0, raw.left)) * 4;
			if (count > 0) canvas.fill(0, start, start + count);
		}
		else if (raw.disposal === 3 && snapshot) canvas = snapshot;
	}
	return {
		width,
		height,
		frames,
		delays
	};
}
function downscaleFrames(decoded, maxWidth) {
	if (decoded.width <= maxWidth) return decoded;
	const scale = maxWidth / decoded.width;
	const w = Math.max(2, Math.round(decoded.width * scale));
	const h = Math.max(2, Math.round(decoded.height * scale));
	return {
		width: w,
		height: h,
		frames: decoded.frames.map((src) => {
			const target = new Uint8ClampedArray(w * h * 4);
			for (let y = 0; y < h; y++) {
				const sy0 = Math.floor(y / scale);
				const sy1 = Math.min(decoded.height, Math.max(sy0 + 1, Math.floor((y + 1) / scale)));
				for (let x = 0; x < w; x++) {
					const sx0 = Math.floor(x / scale);
					const sx1 = Math.min(decoded.width, Math.max(sx0 + 1, Math.floor((x + 1) / scale)));
					let r = 0;
					let g = 0;
					let b = 0;
					let a = 0;
					let n = 0;
					for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) {
						const i = (sy * decoded.width + sx) * 4;
						r += src[i];
						g += src[i + 1];
						b += src[i + 2];
						a += src[i + 3];
						n++;
					}
					if (n === 0) n = 1;
					const o = (y * w + x) * 4;
					target[o] = Math.round(r / n);
					target[o + 1] = Math.round(g / n);
					target[o + 2] = Math.round(b / n);
					target[o + 3] = Math.round(a / n);
				}
			}
			return target;
		}),
		delays: decoded.delays
	};
}
function decodeGif(buffer, maxWidth = 960) {
	if (buffer.length < 13) throw new Error("GIF 文件过小");
	const parsed = parseGif(buffer);
	if (parsed.rawFrames.length === 0) throw new Error("GIF 中没有可解码的帧");
	const limit = 1200;
	if (parsed.rawFrames.length > limit) parsed.rawFrames.length = limit;
	const decoded = composeFrames(parsed);
	return maxWidth > 0 ? downscaleFrames(decoded, maxWidth) : decoded;
}
Object.defineProperty(exports, "KEYBOARD_KEY_SLOTS", {
	enumerable: true,
	get: function() {
		return KEYBOARD_KEY_SLOTS;
	}
});
Object.defineProperty(exports, "KEYBOARD_LAYOUT_HEIGHT", {
	enumerable: true,
	get: function() {
		return KEYBOARD_LAYOUT_HEIGHT;
	}
});
Object.defineProperty(exports, "KEYBOARD_LAYOUT_WIDTH", {
	enumerable: true,
	get: function() {
		return KEYBOARD_LAYOUT_WIDTH;
	}
});
Object.defineProperty(exports, "decodeGif", {
	enumerable: true,
	get: function() {
		return decodeGif;
	}
});
