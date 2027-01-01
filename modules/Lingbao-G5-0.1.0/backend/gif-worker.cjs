Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let node_fs_promises = require("node:fs/promises");
let node_worker_threads = require("node:worker_threads");
const require_gif_decoder = require("./chunks/gif-decoder-v2FhAOXT.cjs");
// module-src/keyboard-lingbao-g5/main/gif/gif-align.ts
var layoutCache = /* @__PURE__ */ new Map();
function resolveModelKey(model) {
	if (!model) return require_gif_decoder.DEFAULT_MODEL_KEY;
	const direct = require_gif_decoder.findModelDefinition(model).key;
	if (require_gif_decoder.MODEL_DEFINITIONS.some((item) => item.key === direct)) return direct;
	return require_gif_decoder.modelKeyFromDeviceModel(model);
}
function layoutFor(model) {
	const key = resolveModelKey(model);
	let cached = layoutCache.get(key);
	if (!cached) {
		const definition = require_gif_decoder.findModelDefinition(key);
		const keys = definition.slots.map(([raw, x, y, w, h, led]) => ({
			raw,
			led,
			x,
			y,
			w,
			h
		}));
		cached = {
			key,
			keys,
			allLeds: keys.map((item) => item.led),
			layoutWidth: definition.layoutWidth,
			layoutHeight: definition.layoutHeight
		};
		layoutCache.set(key, cached);
	}
	return cached;
}
var GAP_PENALTY = .45;
var NO_OVERLAP_COST = 1.6;
var SAMPLE_FRAMES = 18;
function luma(r, g, b) {
	return .299 * r + .587 * g + .114 * b;
}
function median(values) {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function sampleFrames(frames) {
	const result = [];
	const step = Math.max(1, Math.floor(frames.length / SAMPLE_FRAMES));
	for (let i = 0; i < frames.length; i += step) {
		result.push(frames[i]);
		if (result.length >= SAMPLE_FRAMES) break;
	}
	return result;
}
function findBackground(samples, width, height) {
	const ring = /* @__PURE__ */ new Map();
	const whole = /* @__PURE__ */ new Map();
	const add = (table, key, r, g, b) => {
		const entry = table.get(key);
		if (entry) {
			entry.r += r;
			entry.g += g;
			entry.b += b;
			entry.count++;
		} else table.set(key, {
			r,
			g,
			b,
			count: 1
		});
	};
	for (const frame of samples) for (let y = 0; y < height; y += 2) {
		const edgeRow = y <= 2 || y >= height - 3;
		const rowOffset = y * width * 4;
		for (let x = 0; x < width; x += 2) {
			const i = rowOffset + x * 4;
			const r = frame[i];
			const g = frame[i + 1];
			const b = frame[i + 2];
			const key = r >> 5 << 10 | g >> 5 << 5 | b >> 5;
			add(whole, key, r, g, b);
			if (edgeRow || x <= 2 || x >= width - 3) add(ring, key, r, g, b);
		}
	}
	const ringCount = [...ring.values()].reduce((sum, v) => sum + v.count, 0);
	const dominant = (table) => {
		let best = null;
		for (const entry of table.values()) if (!best || entry.count > best.count) best = entry;
		return best;
	};
	let picked = ringCount > 0 ? dominant(ring) : null;
	if (picked && picked.count * 2 < Math.max(1, ringCount)) picked = dominant(whole);
	if (!picked) picked = dominant(whole) ?? {
		r: 255,
		g: 255,
		b: 255,
		count: 1
	};
	return [
		Math.round(picked.r / picked.count),
		Math.round(picked.g / picked.count),
		Math.round(picked.b / picked.count)
	];
}
function buildUnionMask(samples, width, height, background) {
	const mask = new Uint8Array(width * height);
	for (const frame of samples) for (let y = 0; y < height; y++) {
		const rowOffset = y * width;
		const pixelRow = rowOffset * 4;
		for (let x = 0; x < width; x++) {
			const index = rowOffset + x;
			if (mask[index]) continue;
			const i = pixelRow + x * 4;
			if (Math.abs(frame[i] - background[0]) + Math.abs(frame[i + 1] - background[1]) + Math.abs(frame[i + 2] - background[2]) > 72) mask[index] = 1;
		}
	}
	return mask;
}
function horizontalRuns(mask, width, y0, y1) {
	const runs = [];
	let start = -1;
	let lastSet = -1;
	for (let x = 0; x < width; x++) {
		let set = false;
		for (let y = y0; y <= y1; y++) if (mask[y * width + x]) {
			set = true;
			break;
		}
		if (set) {
			if (start < 0) start = x;
			lastSet = x;
		} else if (start >= 0 && x - lastSet > 1) {
			runs.push([start, lastSet]);
			start = -1;
		}
	}
	if (start >= 0) runs.push([start, lastSet]);
	return runs.filter(([s, e]) => s > 1 && e < width - 2);
}
function findRowBands(mask, width, height, minRun) {
	const maxRun = minRun <= 8 ? 140 : 70;
	const separator = new Uint8Array(height);
	for (let y = 0; y < height; y++) {
		const rowOffset = y * width;
		let blocks = 0;
		let runStart = -1;
		for (let x = 0; x < width; x++) {
			if (mask[rowOffset + x]) {
				if (runStart < 0) runStart = x;
				continue;
			}
			if (runStart >= 0) {
				const len = x - runStart;
				if (len >= minRun && len <= maxRun) blocks++;
				runStart = -1;
			}
		}
		if (runStart >= 0) {
			const len = width - runStart;
			if (len >= minRun && len <= maxRun) blocks++;
		}
		separator[y] = blocks < 2 ? 1 : 0;
	}
	const raw = [];
	let start = -1;
	for (let y = 0; y < height; y++) {
		if (!separator[y]) {
			if (start < 0) start = y;
			continue;
		}
		if (start >= 0) {
			raw.push([start, y - 1]);
			start = -1;
		}
	}
	if (start >= 0) raw.push([start, height - 1]);
	const candidates = raw.filter(([a, b]) => b - a + 1 >= 10 && b - a + 1 <= 70);
	if (candidates.length === 0) return {
		bands: candidates,
		raw
	};
	const med = median(candidates.map(([a, b]) => b - a + 1));
	return {
		bands: candidates.filter(([a, b]) => b - a + 1 >= med * .62),
		raw
	};
}
function extractSolidRows(mask, width, bands, minKeyRun) {
	const rows = [];
	if (bands.length === 0) return rows;
	const medHeight = median(bands.map(([a, b]) => b - a + 1));
	for (const [start, end] of bands) {
		const y1 = Math.min(end, start + medHeight);
		const segments = horizontalRuns(mask, width, start, y1).filter(([s, e]) => e - s + 1 >= minKeyRun);
		const covered = segments.reduce((sum, [s, e]) => sum + (e - s + 1), 0);
		if (segments.length < 2 || covered < width * .06) continue;
		rows.push(segments.map(([s, e], col) => ({
			row: rows.length,
			col,
			x0: s,
			y0: start,
			x1: e,
			y1
		})));
	}
	return rows;
}
function findBorderColumns(samples, mask, width, y0, y1) {
	const bandHeight = y1 - y0 + 1;
	const bright = new Uint8Array(width);
	for (let x = 1; x < width - 1; x++) {
		let votes = 0;
		for (const frame of samples) {
			let hits = 0;
			for (let y = y0; y <= y1; y++) {
				if (!mask[y * width + x]) continue;
				const i = (y * width + x) * 4;
				if (luma(frame[i], frame[i + 1], frame[i + 2]) >= 168) hits++;
			}
			if (hits >= bandHeight * .8) votes++;
		}
		if (votes * 2 >= samples.length) bright[x] = 1;
	}
	const runs = [];
	let start = -1;
	for (let x = 0; x < width; x++) if (bright[x]) {
		if (start < 0) start = x;
	} else if (start >= 0) {
		runs.push([start, x - 1]);
		start = -1;
	}
	if (start >= 0) runs.push([start, width - 1]);
	return runs.filter(([s, e]) => e - s + 1 <= 10 && s > 1 && e < width - 2);
}
function extractOutlineRows(samples, mask, width, bands) {
	const rows = [];
	for (const [start, end] of bands) {
		const borders = findBorderColumns(samples, mask, width, start, end);
		if (borders.length < 6) continue;
		const cells = [];
		for (let i = 1; i < borders.length; i++) {
			const x0 = borders[i - 1][1] + 1;
			const x1 = borders[i][0] - 1;
			if (x1 - x0 + 1 < 6) continue;
			cells.push({
				row: rows.length,
				col: cells.length,
				x0,
				x1,
				y0: start,
				y1: end
			});
		}
		if (cells.length >= 4) rows.push(cells);
	}
	return rows;
}
function detectGrid(frames, width, height) {
	if (frames.length === 0 || width < 32 || height < 32) return null;
	const samples = sampleFrames(frames);
	const background = findBackground(samples, width, height);
	let mask = buildUnionMask(samples, width, height, background);
	const fineRun = Math.min(12, Math.max(5, Math.floor(width / 120)));
	let attempt = findRowBands(mask, width, height, 12);
	if (attempt.bands.length < 3) attempt = findRowBands(mask, width, height, fineRun);
	let bands = attempt.bands;
	let inverted = false;
	if (bands.length < 3) {
		const flipped = new Uint8Array(mask.length);
		for (let i = 0; i < mask.length; i++) flipped[i] = mask[i] ? 0 : 1;
		let alt = findRowBands(flipped, width, height, 12);
		if (alt.bands.length < 3) alt = findRowBands(flipped, width, height, fineRun);
		if (alt.bands.length > bands.length) {
			mask = flipped;
			bands = alt.bands;
			inverted = true;
		}
	}
	if (bands.length < 3) return null;
	const solidRows = extractSolidRows(mask, width, bands, fineRun);
	const outlineRows = extractOutlineRows(samples, mask, width, bands);
	const score = (rows) => {
		const cells = rows.reduce((sum, r) => sum + r.length, 0);
		return rows.length < 4 ? cells / 4 : rows.length * 1e3 + cells;
	};
	let rows = solidRows;
	let outline = false;
	if (score(outlineRows) > score(solidRows)) {
		rows = outlineRows;
		outline = true;
	}
	if (rows.length === 0) return null;
	const widths = rows.flat().map((c) => c.x1 - c.x0 + 1);
	const diffs = [];
	for (const row of rows) {
		const xs = row.map((c) => c.x0).sort((a, b) => a - b);
		for (let i = 1; i < xs.length; i++) {
			const d = xs[i] - xs[i - 1];
			if (d >= 6) diffs.push(d);
		}
	}
	let pitch = widths.length > 0 ? median(widths) * 1.06 : 34;
	if (diffs.length >= 4) {
		const rough = median(diffs);
		const unit = diffs.filter((d) => d >= rough * .6 && d <= rough * 1.35);
		if (unit.length >= 4) pitch = median(unit);
	}
	return {
		canvasWidth: width,
		canvasHeight: height,
		background,
		outline,
		inverted,
		pitch: pitch > 1 ? pitch : 34,
		rows
	};
}
function toPoint(cell, gifLeft, gifPitch, options) {
	const start = (cell.x0 - gifLeft) / gifPitch * options.scaleX + options.offsetX;
	const end = (cell.x1 - gifLeft) / gifPitch * options.scaleX + options.offsetX;
	return {
		cell,
		start,
		end,
		center: (start + end) / 2,
		width: end - start
	};
}
function buildKeyRows(keys) {
	const heights = keys.map((k) => k.h).sort((a, b) => a - b);
	const medHeight = heights[heights.length >> 1];
	const tolerance = Math.max(.5, medHeight * .6);
	const rows = [];
	for (const key of [...keys].sort((a, b) => a.y - b.y || a.x - b.x)) {
		const row = rows[rows.length - 1];
		if (row && Math.abs(row[0].y - key.y) <= tolerance) {
			row.push(key);
			continue;
		}
		rows.push([key]);
	}
	for (const row of rows) row.sort((a, b) => a.x - b.x);
	return rows;
}
function numpadLeftX(keys) {
	const tolerance = .6;
	const groups = /* @__PURE__ */ new Map();
	for (const key of keys) {
		const bucket = Math.round(key.x / tolerance);
		const entry = groups.get(bucket);
		if (entry) {
			entry.x = Math.min(entry.x, key.x);
			entry.count++;
		} else groups.set(bucket, {
			x: key.x,
			count: 1
		});
	}
	const columns = [...groups.values()].sort((a, b) => b.x - a.x);
	if (columns.length >= 4) {
		const leftmost = Math.min(...columns.slice(0, 4).map((c) => c.x));
		if (keys.filter((k) => k.x >= leftmost).length >= 12) return leftmost;
	}
	return Math.max(...keys.map((k) => k.x + k.w)) - 4.2;
}
function pairCost(cell, key) {
	const overlap = Math.min(cell.end, key.end) - Math.max(cell.start, key.start);
	const centerDistance = Math.abs(cell.center - key.center);
	if (overlap > cell.width * .2 || overlap > .25) return centerDistance * .08 + Math.max(0, cell.width - key.width) * .05;
	if (overlap > -.25) return .25 + centerDistance * .1;
	return NO_OVERLAP_COST + centerDistance * .2;
}
function rowCost(cells, keys) {
	const n = cells.length;
	const m = keys.length;
	if (n === 0 || m === 0) return 1;
	const table = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
	for (let i = 0; i <= n; i++) table[i][0] = i * GAP_PENALTY;
	for (let j = 0; j <= m; j++) table[0][j] = j * GAP_PENALTY;
	for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
		const pair = table[i - 1][j - 1] + pairCost(cells[i - 1], keys[j - 1]);
		table[i][j] = Math.min(pair, table[i - 1][j] + GAP_PENALTY, table[i][j - 1] + GAP_PENALTY);
	}
	return table[n][m] / Math.max(n, m);
}
function alignRow(cells, keys) {
	const n = cells.length;
	const m = keys.length;
	const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
	const step = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
	for (let i = 0; i <= n; i++) cost[i][0] = i * GAP_PENALTY;
	for (let j = 0; j <= m; j++) cost[0][j] = j * GAP_PENALTY;
	for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
		const pair = cost[i - 1][j - 1] + pairCost(cells[i - 1], keys[j - 1]);
		const skipCell = cost[i - 1][j] + GAP_PENALTY;
		const skipKey = cost[i][j - 1] + GAP_PENALTY;
		let best = pair;
		let dir = 0;
		if (skipCell < best) {
			best = skipCell;
			dir = 1;
		}
		if (skipKey < best) {
			best = skipKey;
			dir = 2;
		}
		cost[i][j] = best;
		step[i][j] = dir;
	}
	const result = [];
	let x = n;
	let y = m;
	while (x > 0 && y > 0) if (step[x][y] === 0) {
		result.push([cells[x - 1].cell, keys[y - 1].key]);
		x--;
		y--;
	} else if (step[x][y] === 1) x--;
	else y--;
	return result.sort((a, b) => a[0].col - b[0].col);
}
function matchRows(grid, keyRows, gifLeft, gifPitch, options) {
	const n = grid.rows.length;
	const m = keyRows.length;
	const cost = Array.from({ length: n }, () => new Array(m).fill(0));
	const keyTop = Math.min(...keyRows.flat().map((k) => k.y));
	const keyBottom = Math.max(...keyRows.flat().map((k) => k.y + k.h));
	const rowCenters = keyRows.map((r) => r.reduce((s, k) => s + k.y + k.h / 2, 0) / r.length);
	const rowPitch = rowCenters.length > 1 ? (rowCenters[rowCenters.length - 1] - rowCenters[0]) / (rowCenters.length - 1) : 1;
	for (let i = 0; i < n; i++) {
		const cells = grid.rows[i].map((c) => toPoint(c, gifLeft, gifPitch, options));
		const guessedY = keyTop + grid.rows[i].reduce((s, c) => s + (c.y0 + c.y1) / 2, 0) / grid.rows[i].length / Math.max(1, grid.canvasHeight) * (keyBottom - keyTop);
		for (let j = 0; j < m; j++) {
			const keys = keyRows[j].map((key) => {
				const start = key.x;
				const end = key.x + key.w;
				return {
					key,
					start,
					end,
					center: (start + end) / 2,
					width: end - start
				};
			});
			const vertical = Math.abs(guessedY - rowCenters[j]) / Math.max(.15, rowPitch);
			cost[i][j] = rowCost(cells, keys) + vertical * .22;
		}
	}
	const ROW_GAP = .4;
	const table = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
	const step = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
	for (let i = 0; i <= n; i++) table[i][0] = i * ROW_GAP;
	for (let j = 0; j <= m; j++) table[0][j] = j * ROW_GAP;
	for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
		const pair = table[i - 1][j - 1] + cost[i - 1][j - 1];
		const skipGif = table[i - 1][j] + ROW_GAP;
		const skipKey = table[i][j - 1] + ROW_GAP;
		let best = pair;
		let dir = 0;
		if (skipGif < best) {
			best = skipGif;
			dir = 1;
		}
		if (skipKey < best) {
			best = skipKey;
			dir = 2;
		}
		table[i][j] = best;
		step[i][j] = dir;
	}
	const assignment = new Array(n).fill(-1);
	let x = n;
	let y = m;
	while (x > 0 && y > 0) if (step[x][y] === 0) {
		assignment[x - 1] = y - 1;
		x--;
		y--;
	} else if (step[x][y] === 1) x--;
	else y--;
	return assignment;
}
function isFunctionRow(row) {
	let count = 0;
	for (const key of row) if (/^F([1-9]|1[0-2])$/i.test(key.raw)) count++;
	return count >= 8;
}
function sampleCell(frame, width, height, cell) {
	const cellW = cell.x1 - cell.x0 + 1;
	const cellH = cell.y1 - cell.y0 + 1;
	const dx = Math.max(2, Math.floor(cellW * .18));
	const dy = Math.max(2, Math.floor(cellH * .22));
	const x0 = Math.min(width - 1, Math.max(0, cell.x0 + dx));
	const x1 = Math.max(x0, Math.min(width - 1, cell.x1 - dx));
	const y0 = Math.min(height - 1, Math.max(0, cell.y0 + dy));
	const y1 = Math.max(y0, Math.min(height - 1, cell.y1 - dy));
	let maxLuma = 0;
	for (let y = y0; y <= y1; y++) {
		const row = y * width;
		for (let x = x0; x <= x1; x++) {
			const i = (row + x) * 4;
			const l = luma(frame[i], frame[i + 1], frame[i + 2]);
			if (l > maxLuma) maxLuma = l;
		}
	}
	if (maxLuma < 18) return [
		0,
		0,
		0
	];
	const threshold = maxLuma * .72;
	let r = 0;
	let g = 0;
	let b = 0;
	let count = 0;
	for (let y = y0; y <= y1; y++) {
		const row = y * width;
		for (let x = x0; x <= x1; x++) {
			const i = (row + x) * 4;
			if (luma(frame[i], frame[i + 1], frame[i + 2]) < threshold) continue;
			r += frame[i];
			g += frame[i + 1];
			b += frame[i + 2];
			count++;
		}
	}
	if (count === 0) return [
		0,
		0,
		0
	];
	const ar = r / count;
	const ag = g / count;
	const ab = b / count;
	const avg = luma(ar, ag, ab);
	if (avg <= 18) return [
		0,
		0,
		0
	];
	const gain = (avg - 18) / avg;
	return [
		Math.min(255, Math.round(ar * gain)),
		Math.min(255, Math.round(ag * gain)),
		Math.min(255, Math.round(ab * gain))
	];
}
function sampleCellDominant(frame, width, height, cell) {
	const cellW = cell.x1 - cell.x0 + 1;
	const cellH = cell.y1 - cell.y0 + 1;
	const dx = Math.max(1, Math.floor(cellW * .1));
	const dy = Math.max(1, Math.floor(cellH * .18));
	const x0 = Math.min(width - 1, Math.max(0, cell.x0 + dx));
	const x1 = Math.max(x0, Math.min(width - 1, cell.x1 - dx));
	const y0 = Math.min(height - 1, Math.max(0, cell.y0 + dy));
	const y1 = Math.max(y0, Math.min(height - 1, cell.y1 - dy));
	const buckets = /* @__PURE__ */ new Map();
	let total = 0;
	let nearWhite = 0;
	for (let y = y0; y <= y1; y++) {
		const row = y * width;
		for (let x = x0; x <= x1; x++) {
			const i = (row + x) * 4;
			const r = frame[i];
			const g = frame[i + 1];
			const b = frame[i + 2];
			total++;
			if (luma(r, g, b) < 20) continue;
			if (r > 220 && g > 220 && b > 220) {
				nearWhite++;
				continue;
			}
			const key = r >> 4 << 8 | g >> 4 << 4 | b >> 4;
			const entry = buckets.get(key);
			if (entry) {
				entry.r += r;
				entry.g += g;
				entry.b += b;
				entry.count++;
			} else buckets.set(key, {
				r,
				g,
				b,
				count: 1
			});
		}
	}
	if (total > 0 && nearWhite / total >= .45) return [
		255,
		255,
		255
	];
	if (buckets.size === 0) return [
		0,
		0,
		0
	];
	let best = null;
	for (const entry of buckets.values()) if (!best || entry.count > best.count) best = entry;
	if (!best) return [
		0,
		0,
		0
	];
	const ar = best.r / best.count;
	const ag = best.g / best.count;
	const ab = best.b / best.count;
	const avg = luma(ar, ag, ab);
	if (avg <= 18) return [
		0,
		0,
		0
	];
	const gain = (avg - 18) / avg;
	return [
		Math.min(255, Math.round(ar * gain)),
		Math.min(255, Math.round(ag * gain)),
		Math.min(255, Math.round(ab * gain))
	];
}
function toHex(rgb) {
	if (rgb[0] + rgb[1] + rgb[2] === 0) return null;
	const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
	return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`.toUpperCase();
}
/** 去掉整图动画装饰产生的离群大格（如 K99 通用 GIF 右侧的整块指示条），
*  否则它会被误判成小键盘列，把只覆盖主键区的通用 98/99 模板也错误铺满 99 键。 */
function pruneGrid(grid) {
	const pitch = grid.pitch > 1 ? grid.pitch : 34;
	const rows = grid.rows.map((row) => {
		const cells = [...row];
		while (cells.length > 1) {
			const last = cells[cells.length - 1];
			if (last.x1 - last.x0 + 1 > pitch * 2.6) cells.pop();
			else break;
		}
		return cells.map((cell, col) => ({
			...cell,
			col
		}));
	}).filter((row) => row.length >= 2);
	return {
		...grid,
		rows: rows.map((row, index) => row.map((cell) => ({
			...cell,
			row: index
		})))
	};
}
/**
* K99/G98「通用 98/99」模板只画了主键区 64 格的边框，顶行（18 键，含导航键）和
* 小键盘是整块黑底/背景动画（不描边），但仍占据模板坐标空间。检测到这种 5 行 64 格、
* 右侧和顶部留出完整键盘空间的画布时，补齐顶行与小键盘采样格。
*/
function expandUniversalTemplate(grid, layout) {
	if (grid.rows.length !== 5) return null;
	const pitch = grid.pitch > 1 ? grid.pitch : 34;
	const cells = grid.rows.flat();
	if (cells.length < 58 || cells.length > 70) return null;
	const mainLeft = Math.min(...cells.map((c) => c.x0));
	const mainRight = Math.max(...grid.rows.slice(0, 3).flat().map((c) => c.x1));
	if (grid.canvasWidth - mainRight < pitch * 3) return null;
	const rowTops = grid.rows.map((row) => Math.min(...row.map((c) => c.y0)));
	const rowBottoms = grid.rows.map((row) => Math.max(...row.map((c) => c.y1)));
	const cellH = Math.max(6, median(cells.map((c) => c.y1 - c.y0 + 1)));
	const rowStep = (rowTops[rowTops.length - 1] - rowTops[0]) / (grid.rows.length - 1);
	if (!(rowStep > 4) || rowTops[0] < rowStep * .75) return null;
	const allBoardKeys = layout.keys.filter((k) => k.led >= 0);
	const numLeft = numpadLeftX(allBoardKeys);
	const topRowY = Math.min(...allBoardKeys.map((k) => k.y));
	const boardRight = Math.min(grid.canvasWidth - 1, grid.canvasWidth - mainLeft);
	const numLeftPx = boardRight - pitch * 4;
	const unit = Math.max(8, (mainRight - mainLeft) / 15);
	const topCenters = [...[
		.47,
		2.5,
		3.53,
		4.53,
		5.57,
		7.03,
		8.03,
		9.03,
		10.04,
		11.56,
		12.59,
		13.6,
		14.6,
		15.8
	].map((u) => mainLeft + u * unit), ...Array.from({ length: 3 }, (_, i) => numLeftPx + (i + .5) * pitch)];
	const fWidth = unit * .9;
	const fHeight = rowStep * .72;
	const fCenterY = rowTops[0] - rowStep * .82;
	const fY0 = Math.max(0, Math.round(fCenterY - fHeight / 2));
	const fY1 = Math.min(grid.canvasHeight - 1, Math.round(fCenterY + fHeight / 2) - 1);
	if (fY1 - fY0 < 4) return null;
	const rows = [topCenters.map((cx, i) => ({
		row: 0,
		col: i,
		x0: Math.max(0, Math.round(cx - fWidth / 2)),
		x1: Math.min(grid.canvasWidth - 1, Math.round(cx + fWidth / 2) - 1),
		y0: fY0,
		y1: fY1
	})), ...grid.rows.map((row, ri) => row.map((c, ci) => ({
		...c,
		row: ri + 1,
		col: ci
	})))];
	const rightCells = [];
	const numpadKeys = allBoardKeys.filter((k) => k.x >= numLeft && k.y > topRowY + .45);
	if (numpadKeys.length >= 12) {
		const keyMinX = Math.min(...numpadKeys.map((k) => k.x));
		const keyMaxX = Math.max(...numpadKeys.map((k) => k.x + k.w));
		const keyMinY = Math.min(...numpadKeys.map((k) => k.y));
		const keyMaxY = Math.max(...numpadKeys.map((k) => k.y + k.h));
		const spanX = Math.max(.01, keyMaxX - keyMinX);
		const spanY = Math.max(.01, keyMaxY - keyMinY);
		const numTop = rowTops[0];
		const numBottom = Math.min(rowBottoms[rowBottoms.length - 1], rowTops[rowTops.length - 1] + cellH - 1);
		const pxW = Math.max(1, boardRight - numLeftPx);
		const pxH = Math.max(1, numBottom - numTop);
		for (const k of numpadKeys) {
			const x0 = Math.round(numLeftPx + (k.x - keyMinX) / spanX * pxW);
			const x1 = Math.round(numLeftPx + (k.x + k.w - keyMinX) / spanX * pxW) - 1;
			const y0 = Math.round(numTop + (k.y - keyMinY) / spanY * pxH);
			const y1 = Math.round(numTop + (k.y + k.h - keyMinY) / spanY * pxH) - 1;
			if (x1 - x0 < 2 || y1 - y0 < 2) continue;
			rightCells.push({
				row: -1,
				col: -1,
				x0,
				x1,
				y0,
				y1
			});
		}
	}
	return {
		grid: {
			...grid,
			rows
		},
		rightCells
	};
}
function buildGridFrames(decoded, grid, options, layout) {
	const { width, height, frames } = decoded;
	const KEYS = layout.keys;
	const ALL_LEDS = layout.allLeds;
	const allBoardKeys = KEYS.filter((k) => k.led >= 0);
	if (allBoardKeys.length === 0) return {
		frames: [],
		report: "没有可用的配列",
		mappedKeys: 0
	};
	const gifLeft = Math.min(...grid.rows.flat().map((c) => c.x0));
	const gifPitch = grid.pitch > 1 ? grid.pitch : 34;
	const physicalLeft = Math.min(...allBoardKeys.map((k) => k.x));
	const physicalPitch = 1;
	const numLeft = numpadLeftX(allBoardKeys);
	const numLeftU = (numLeft - physicalLeft) / physicalPitch;
	const topRowY = Math.min(...allBoardKeys.map((k) => k.y));
	const isNumpadKey = (key) => key.x >= numLeft && key.y > topRowY + .45;
	const numpadKeys = allBoardKeys.filter(isNumpadKey);
	const navKeys = allBoardKeys.filter((key) => !isNumpadKey(key) && key.x >= numLeft);
	let numpadMode = "none";
	const mainKeys = allBoardKeys.filter((key) => !isNumpadKey(key));
	let extraRightCells = [];
	let expandedTemplate = false;
	if (numpadKeys.length >= 12 && options.numpad !== "skip") {
		const expanded = expandUniversalTemplate(grid, layout);
		if (expanded) {
			grid = expanded.grid;
			extraRightCells = expanded.rightCells;
			expandedTemplate = true;
		}
	}
	if (numpadKeys.length >= 12) {
		if (options.numpad === "skip") numpadMode = "skip";
		else if (expandedTemplate) numpadMode = "map";
		else numpadMode = Math.max(...grid.rows.flat().map((c) => toPoint(c, gifLeft, gifPitch, options).end)) >= numLeftU + 3 || options.numpad === "keep" ? "map" : "skip";
	}
	const keyRows = buildKeyRows(mainKeys);
	if (keyRows.length === 0) return {
		frames: [],
		report: "没有可用的配列",
		mappedKeys: 0
	};
	const pairing = /* @__PURE__ */ new Map();
	const report = [`GIF ${grid.rows.length} 行 / ${grid.rows.flat().length} 格 / 单元 ${grid.pitch.toFixed(1)}px / ${grid.outline ? "描边格" : "实心格"}`];
	if (expandedTemplate) report.push("通用 98/99 模板：已补齐顶行（含导航键）与小键盘");
	if (numpadMode === "skip") report.push("GIF 没画小键盘，已跳过小键盘");
	const rowAssignment = matchRows(grid, keyRows, gifLeft, gifPitch, options);
	for (let r = 0; r < grid.rows.length; r++) {
		const row = grid.rows[r];
		if (row.length === 0) continue;
		const assigned = rowAssignment[r];
		if (assigned < 0) continue;
		const targetIndex = assigned + options.offsetRows;
		if (targetIndex < 0 || targetIndex >= keyRows.length) continue;
		const target = keyRows[targetIndex];
		if (target.length === 0) continue;
		const functionRow = isFunctionRow(target) && row.length >= 13;
		let cells = row.map((c) => toPoint(c, gifLeft, gifPitch, options));
		if (cells.length === 0) continue;
		const targets = target.map((key) => {
			const start = (key.x - physicalLeft) / physicalPitch;
			const end = (key.x + key.w - physicalLeft) / physicalPitch;
			return {
				key,
				start,
				end,
				center: (start + end) / 2,
				width: end - start
			};
		});
		if (numpadMode === "map" && target.every((key) => key.y > topRowY + .45) && cells.length > targets.length) cells = cells.slice(0, targets.length);
		const pairs = functionRow ? cells.slice(0, Math.min(cells.length, targets.length)).map((point, i) => [point.cell, targets[i].key]) : cells.length === targets.length ? cells.map((point, i) => [point.cell, targets[i].key]) : alignRow(cells, targets);
		let mapped = 0;
		for (const [cell, key] of pairs) {
			if (pairing.has(key.led)) continue;
			pairing.set(key.led, cell);
			mapped++;
		}
		report.push(`行${r}→键盘行${targetIndex}: GIF ${row.length} 格 → ${target.length} 键，配上 ${mapped}`);
	}
	if (numpadMode === "map") {
		const usedCells = new Set(pairing.values());
		const rightCells = [...grid.rows.flat(), ...extraRightCells].filter((cell) => !usedCells.has(cell) && toPoint(cell, gifLeft, gifPitch, options).center >= numLeftU);
		const colGroups = [];
		for (const cell of rightCells) {
			const group = colGroups.find((g) => Math.abs(g.x - cell.x0) <= gifPitch * .45);
			if (group) group.cells.push(cell);
			else colGroups.push({
				x: cell.x0,
				cells: [cell]
			});
		}
		colGroups.sort((a, b) => a.x - b.x);
		const numpadCols = colGroups.slice(-4);
		const navCols = colGroups.slice(0, Math.max(0, colGroups.length - 4));
		const orderedNavKeys = [...navKeys].sort((a, b) => a.x - b.x);
		const orderedNavCells = navCols.flatMap((g) => g.cells).filter((cell) => !usedCells.has(cell)).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
		const navTargets = orderedNavCells.length === 3 && orderedNavKeys.length === 4 ? orderedNavKeys.filter((key) => !/^home$/i.test(key.raw)) : orderedNavKeys;
		const matchedNavKeys = navTargets.length >= orderedNavCells.length ? navTargets : orderedNavKeys;
		let navMapped = 0;
		for (let i = 0; i < Math.min(orderedNavCells.length, matchedNavKeys.length); i++) {
			pairing.set(matchedNavKeys[i].led, orderedNavCells[i]);
			navMapped++;
		}
		const numpadCells = numpadCols.flatMap((g) => g.cells);
		let numpadMapped = 0;
		if (numpadCells.length >= 8 && numpadKeys.length > 0) {
			const cellMinX = Math.min(...numpadCells.map((c) => c.x0));
			const cellMaxX = Math.max(...numpadCells.map((c) => c.x1));
			const cellMinY = Math.min(...numpadCells.map((c) => c.y0));
			const cellMaxY = Math.max(...numpadCells.map((c) => c.y1));
			const keyMinX = Math.min(...numpadKeys.map((k) => k.x));
			const keyMaxX = Math.max(...numpadKeys.map((k) => k.x + k.w));
			const keyMinY = Math.min(...numpadKeys.map((k) => k.y));
			const keyMaxY = Math.max(...numpadKeys.map((k) => k.y + k.h));
			const spanX = Math.max(.01, keyMaxX - keyMinX);
			const spanY = Math.max(.01, keyMaxY - keyMinY);
			const pxW = cellMaxX - cellMinX + 1;
			const pxH = cellMaxY - cellMinY + 1;
			for (const key of numpadKeys) {
				const x0 = Math.round(cellMinX + (key.x - keyMinX) / spanX * pxW);
				const x1 = Math.round(cellMinX + (key.x + key.w - keyMinX) / spanX * pxW) - 1;
				const y0 = Math.round(cellMinY + (key.y - keyMinY) / spanY * pxH);
				const y1 = Math.round(cellMinY + (key.y + key.h - keyMinY) / spanY * pxH) - 1;
				if (x1 - x0 < 2 || y1 - y0 < 2) continue;
				pairing.set(key.led, {
					row: -1,
					col: -1,
					x0: Math.max(0, x0),
					y0: Math.max(0, y0),
					x1: Math.min(width - 1, x1),
					y1: Math.min(height - 1, y1)
				});
				numpadMapped++;
			}
		}
		if (navMapped > 0) report.push(`导航键按列对齐 ${navMapped} 键`);
		if (numpadMapped > 0) report.push(`小键盘按块对齐 ${numpadMapped} 键`);
	}
	if (pairing.size === 0) return {
		frames: [],
		report: "未能对齐任何键位",
		mappedKeys: 0
	};
	const extras = [];
	const pairedCells = new Set(pairing.values());
	const allCells = grid.rows.flat();
	const numpadCells = new Set(numpadMode === "map" ? allCells.filter((c) => toPoint(c, gifLeft, gifPitch, options).center >= numLeftU) : []);
	if (allCells.some((cell) => !pairedCells.has(cell) && !numpadCells.has(cell))) {
		const kTop = Math.min(...keyRows.flat().map((k) => k.y));
		const kBottom = Math.max(...keyRows.flat().map((k) => k.y + k.h));
		const allKeys = keyRows.flat();
		for (const cell of allCells) {
			if (pairedCells.has(cell) || numpadCells.has(cell)) continue;
			const pt = toPoint(cell, gifLeft, gifPitch, options);
			const cu = (pt.start + pt.end) / 2;
			const cv = kTop + (cell.y0 + cell.y1) / 2 / Math.max(1, grid.canvasHeight) * (kBottom - kTop);
			let best = null;
			let bestCost = Number.MAX_VALUE;
			for (const key of allKeys) {
				const ku = key.x + key.w / 2;
				const kv = key.y + key.h / 2;
				const cost = Math.abs(ku - cu) + Math.abs(kv - cv) * .8;
				if (cost < bestCost) {
					bestCost = cost;
					best = key;
				}
			}
			if (best) extras.push({
				led: best.led,
				cell
			});
		}
		if (extras.length > 0) report.push(`就近并入 ${extras.length} 格`);
	}
	const pairedMainCells = [...pairedCells].filter((c) => c.row >= 0).length;
	const leftover = allCells.length - pairedMainCells - numpadCells.size;
	if (leftover > 0 && extras.length === 0 && pairing.size < KEYS.length) report.push(`另有 ${leftover} 格没对上键位（可在对齐里微调偏移/缩放）`);
	report.push(`合计 ${pairing.size} 键参与灯效`);
	const outFrames = [];
	for (const frame of frames) {
		const colors = /* @__PURE__ */ new Map();
		for (const [led, cell] of pairing) colors.set(led, cell.row < 0 ? sampleCellDominant(frame, width, height, cell) : sampleCell(frame, width, height, cell));
		for (const { led, cell } of extras) {
			const c = sampleCell(frame, width, height, cell);
			const prev = colors.get(led);
			colors.set(led, prev ? [
				Math.max(prev[0], c[0]),
				Math.max(prev[1], c[1]),
				Math.max(prev[2], c[2])
			] : c);
		}
		outFrames.push(ALL_LEDS.map((led) => colors.has(led) ? toHex(colors.get(led)) : null));
	}
	return {
		frames: outFrames,
		report: report.join("；"),
		mappedKeys: pairing.size
	};
}
function buildStretchFrames(decoded, grid, layout) {
	const { width, height, frames } = decoded;
	const KEYS = layout.keys;
	const out = [];
	for (const frame of frames) out.push(KEYS.map((key) => {
		const u = (key.x + key.w / 2) / layout.layoutWidth;
		const v = (key.y + key.h / 2) / layout.layoutHeight;
		const x = Math.max(0, Math.min(width - 1, Math.round(u * (width - 1))));
		const i = (Math.max(0, Math.min(height - 1, Math.round(v * (height - 1)))) * width + x) * 4;
		if (frame[i + 3] < 16) return null;
		return toHex([
			frame[i],
			frame[i + 1],
			frame[i + 2]
		]);
	}));
	return {
		frames: out,
		report: grid ? `整图铺满：${frames.length} 帧铺到 ${KEYS.length} 键上` : `未识别键位格，按整图铺满处理：${frames.length} 帧铺到 ${KEYS.length} 键上`
	};
}
/** Entry point: decode result -> prepared LED frames for the renderer. */
function alignGifToKeyboard(decoded, options, gifId, gifName) {
	const { width, height, frames, delays } = decoded;
	const layout = layoutFor(options.model);
	const ALL_LEDS = layout.allLeds;
	const totalDurationMs = delays.reduce((sum, d) => sum + (d > 0 ? d : 0), 0);
	let grid = null;
	try {
		grid = detectGrid(frames, width, height);
		if (grid) grid = pruneGrid(grid);
	} catch {
		grid = null;
	}
	const gridSummary = grid ? `${grid.rows.length} 行 / ${grid.rows.flat().length} 格 / 单元 ${grid.pitch.toFixed(1)}px / ${grid.outline ? "描边格" : "实心格"}${grid.inverted ? " / 黑键白底" : ""}` : "未识别键位格";
	let strategy = "stretch";
	let preparedFrames = [];
	let report = "";
	if (options.alignMode === "fill") {
		const result = buildStretchFrames(decoded, grid, layout);
		preparedFrames = result.frames;
		report = result.report;
	} else if (grid) {
		try {
			const result = buildGridFrames(decoded, grid, options, layout);
			if (result.frames.length > 0) {
				preparedFrames = result.frames;
				report = result.report;
				strategy = "grid";
			}
		} catch {
			preparedFrames = [];
		}
		if (preparedFrames.length === 0) {
			const result = buildStretchFrames(decoded, grid, layout);
			preparedFrames = result.frames;
			report = `没认出键位格，已按整图铺满处理；${result.report}`;
			strategy = "stretch";
		}
	} else {
		const result = buildStretchFrames(decoded, null, layout);
		preparedFrames = result.frames;
		report = result.report;
		strategy = "stretch";
	}
	return {
		id: gifId,
		name: gifName,
		width,
		height,
		frameCount: preparedFrames.length,
		delays,
		leds: ALL_LEDS,
		frames: preparedFrames,
		report,
		gridSummary,
		strategy,
		totalDurationMs
	};
}
// module-src/keyboard-lingbao-g5/main/gif/gif-worker.ts
/**
* Worker-thread entry for GIF decode + align.
* Decoding a 300-frame GIF takes ~2s; running it here keeps the Electron main
* process (window controls, IPC, device polling) responsive.
*/
var cachedPath = null;
var cachedDecoded = null;
var MAX_SAMPLE_WIDTH = 960;
async function ensureDecoded(filePath) {
	if (cachedPath === filePath && cachedDecoded) return cachedDecoded;
	const buffer = await (0, node_fs_promises.readFile)(filePath);
	const decoded = require_gif_decoder.decodeGif(new Uint8Array(buffer), MAX_SAMPLE_WIDTH);
	cachedPath = filePath;
	cachedDecoded = decoded;
	return decoded;
}
if (node_worker_threads.parentPort) node_worker_threads.parentPort.on("message", async (message) => {
	try {
		if (message.type === "clear") {
			cachedPath = null;
			cachedDecoded = null;
			node_worker_threads.parentPort.postMessage({
				id: message.id,
				ok: true
			});
			return;
		}
		if (message.type === "decode") {
			const decoded = await ensureDecoded(message.filePath);
			node_worker_threads.parentPort.postMessage({
				id: message.id,
				ok: true,
				meta: {
					frameCount: decoded.frames.length,
					width: decoded.width,
					height: decoded.height,
					totalDurationMs: decoded.delays.reduce((sum, d) => sum + Math.max(0, d), 0)
				}
			});
			return;
		}
		if (message.type !== "prepare") return;
		const decoded = await ensureDecoded(message.filePath);
		const prepared = alignGifToKeyboard(decoded, message.options, message.gifId, message.gifName);
		node_worker_threads.parentPort.postMessage({
			id: message.id,
			ok: true,
			prepared,
			meta: {
				frameCount: decoded.frames.length,
				width: decoded.width,
				height: decoded.height,
				totalDurationMs: decoded.delays.reduce((sum, d) => sum + Math.max(0, d), 0)
			}
		});
	} catch (error) {
		node_worker_threads.parentPort.postMessage({
			id: message.id ?? 0,
			ok: false,
			error: error instanceof Error ? error.message : String(error)
		});
	}
});
