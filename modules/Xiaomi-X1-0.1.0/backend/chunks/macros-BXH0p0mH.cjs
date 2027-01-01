// src/shared/notifications.ts
/** Module event names surfaced by the shell notification layer. */
var MODULE_EVENT_DPI_CHANGED = "mouse.dpi-changed";
var MODULE_EVENT_BACKGROUND_ERROR = "background.error";
/** Host utility-process -> module backend event names (transport bridge). */
var HOST_EVENT_DPI_CHANGED = "host.dpi-changed";
var HOST_EVENT_BACKGROUND_ERROR = "host.background-error";
// module-src/mouse-xiaomi-x1/shared/module.ts
var MOUSE_MODEL = "xiaomi-x1";
var MOUSE_DISPLAY_NAME = "小米鼠标 X1";
var MOUSE_VENDOR_ID = 10007;
var MOUSE_WIRED_PID = 20646;
var MOUSE_WIRELESS_PID = 20645;
var MOUSE_CAPABILITIES = [
	"dpi",
	"performance",
	"remap",
	"lighting",
	"battery"
];
var DPI_MAX = 26e3;
/** Firmware rate code is a bit mask: 125Hz=0x01 ... 8000Hz=0x40 (verified on X1 firmware V1012). */
var POLLING_RATE_TO_CODE = {
	125: 1,
	250: 2,
	500: 4,
	1e3: 8,
	2e3: 16,
	4e3: 32,
	8e3: 64
};
var DEFAULT_POLLING_CODE_TO_RATE = Object.fromEntries(Object.entries(POLLING_RATE_TO_CODE).map(([hz, code]) => [code, Number(hz)]));
/** Device button slot IDs on group 0x04. Verified from native GetSingleButton reads. */
var X1_BUTTON_IDS = [
	1,
	2,
	3,
	4,
	5,
	11
];
var X1_BUTTON_LABELS = {
	1: "左键",
	2: "右键",
	3: "中键",
	4: "后退",
	5: "前进",
	11: "DPI 键"
};
/** Default hardware bindings (`type`, `code`) read from X1 defaults. */
var DEFAULT_BUTTON_TUPLES = {
	1: {
		type: 1,
		code: 1
	},
	2: {
		type: 1,
		code: 2
	},
	3: {
		type: 1,
		code: 3
	},
	4: {
		type: 1,
		code: 4
	},
	5: {
		type: 1,
		code: 5
	},
	11: {
		type: 9,
		code: 3
	}
};
/** Default DPI indicator colors (matching device X1 stage colors). */
var DEFAULT_STAGE_COLORS = [
	"#ff3b30",
	"#b119e5",
	"#2f6bff",
	"#24d14c",
	"#ff9f1c",
	"#00c8d7"
];
var DEFAULT_DPI_VALUES = [
	400,
	800,
	1600,
	3200,
	6400,
	12800
];
var MOUSE_BUTTON_SLOTS = X1_BUTTON_IDS.map((id) => ({
	id,
	label: X1_BUTTON_LABELS[id] ?? `按键 ${id}`
}));
function clampDpi(value) {
	if (!Number.isFinite(value)) return 50;
	return Math.min(DPI_MAX, Math.max(50, Math.round(Math.min(DPI_MAX, Math.max(50, Math.round(value))) / 50) * 50));
}
function hexToRgb(hex) {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
	if (!m) return null;
	const n = parseInt(m[1], 16);
	return {
		r: n >> 16 & 255,
		g: n >> 8 & 255,
		b: n & 255
	};
}
function rgbToHex(r, g, b) {
	const to = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
	return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}
// module-src/mouse-xiaomi-x1/shared/bindings.ts
var mouseActions = [
	{
		id: "mouse-left",
		group: "mouse",
		label: "鼠标左键",
		type: 1,
		code: 1,
		param1: 0,
		param2: 0,
		keywords: "left click",
		hint: "触发一次鼠标左键单击"
	},
	{
		id: "mouse-right",
		group: "mouse",
		label: "鼠标右键",
		type: 1,
		code: 2,
		param1: 0,
		param2: 0,
		keywords: "right click",
		hint: "触发一次鼠标右键单击"
	},
	{
		id: "mouse-middle",
		group: "mouse",
		label: "鼠标中键",
		type: 1,
		code: 3,
		param1: 0,
		param2: 0,
		keywords: "middle click wheel",
		hint: "触发鼠标中键单击（按下滚轮）"
	},
	{
		id: "mouse-back",
		group: "mouse",
		label: "后退",
		type: 1,
		code: 4,
		param1: 0,
		param2: 0,
		keywords: "back backspace",
		hint: "触发鼠标后退键（浏览上一页等）"
	},
	{
		id: "mouse-forward",
		group: "mouse",
		label: "前进",
		type: 1,
		code: 5,
		param1: 0,
		param2: 0,
		keywords: "forward",
		hint: "触发鼠标前进键（浏览下一页等）"
	},
	{
		id: "mouse-doubleclick",
		group: "mouse",
		label: "鼠标双击",
		type: 1,
		code: 6,
		param1: 0,
		param2: 0,
		keywords: "double click",
		hint: "触发一次鼠标左键双击"
	}
];
var dpiActions = [
	{
		id: "dpi-add",
		group: "dpi",
		label: "DPI+",
		type: 9,
		code: 1,
		param1: 0,
		param2: 0,
		keywords: "dpi add up increase 加",
		hint: "提高一档 DPI"
	},
	{
		id: "dpi-sub",
		group: "dpi",
		label: "DPI-",
		type: 9,
		code: 2,
		param1: 0,
		param2: 0,
		keywords: "dpi sub down decrease 减",
		hint: "降低一档 DPI"
	},
	{
		id: "dpi-loop",
		group: "dpi",
		label: "DPI 循环",
		type: 9,
		code: 3,
		param1: 0,
		param2: 0,
		keywords: "dpi loop cycle 循环",
		hint: "在当前 DPI 档位间循环切换"
	}
];
/** 17 verified consumer usages (the 18th table entry 0x183 label not confirmed in XML order — omitted). */
var VERIFIED_MEDIA_SPECS = [
	{
		label: "播放/暂停",
		usage: 205,
		icon: "play",
		keywords: "play pause media 播放 暂停",
		hint: "切换媒体播放与暂停"
	},
	{
		label: "停止",
		usage: 183,
		icon: "stop",
		keywords: "stop media 停止",
		hint: "停止媒体播放"
	},
	{
		label: "上一曲",
		usage: 182,
		icon: "prev",
		keywords: "previous prev track 上一首 上一曲",
		hint: "切换到上一曲"
	},
	{
		label: "下一曲",
		usage: 181,
		icon: "next",
		keywords: "next track 下一首 下一曲",
		hint: "切换到下一曲"
	},
	{
		label: "音量-",
		usage: 234,
		icon: "vol-down",
		keywords: "volume down vol 音量 减 小声",
		hint: "降低系统音量"
	},
	{
		label: "音量+",
		usage: 233,
		icon: "vol-up",
		keywords: "volume up vol 音量 加 大声",
		hint: "提高系统音量"
	},
	{
		label: "静音",
		usage: 226,
		icon: "mute",
		keywords: "mute silent 静音 声音",
		hint: "开启或关闭系统静音"
	},
	{
		label: "主页",
		usage: 547,
		icon: "home",
		keywords: "www home browser 主页 首页 浏览器",
		hint: "打开默认浏览器主页"
	},
	{
		label: "刷新网页",
		usage: 551,
		icon: "refresh",
		keywords: "refresh reload 刷新 网页",
		hint: "刷新当前网页"
	},
	{
		label: "停止加载",
		usage: 550,
		icon: "stop",
		keywords: "stop load 停止加载",
		hint: "停止加载当前网页"
	},
	{
		label: "网页后退",
		usage: 548,
		icon: "back",
		keywords: "back browser 返回 后退 浏览器",
		hint: "返回上一页"
	},
	{
		label: "网页前进",
		usage: 549,
		icon: "forward",
		keywords: "forward browser 前进 向前 浏览器",
		hint: "前进到下一页"
	},
	{
		label: "网页收藏",
		usage: 554,
		icon: "star",
		keywords: "bookmarks favorite star 收藏 喜爱 书签",
		hint: "收藏当前网页"
	},
	{
		label: "网页搜索",
		usage: 545,
		icon: "search",
		keywords: "search web 搜索 查找",
		hint: "打开浏览器搜索"
	},
	{
		label: "我的电脑",
		usage: 404,
		icon: "pc",
		keywords: "my computer explorer this pc 我的电脑 计算机 资源管理器",
		hint: "打开“此电脑 / 我的电脑”"
	},
	{
		label: "计算器",
		usage: 402,
		icon: "calc",
		keywords: "calculator calc 计算器",
		hint: "打开系统计算器"
	},
	{
		label: "邮件",
		usage: 394,
		icon: "mail",
		keywords: "mail email outlook 邮件 邮箱",
		hint: "打开系统默认邮件应用"
	}
];
var VERIFIED_MEDIA_USAGE_SET = new Set(VERIFIED_MEDIA_SPECS.map((m) => m.usage));
var mediaActions = VERIFIED_MEDIA_SPECS.map((m) => ({
	id: `media-${m.usage.toString(16)}`,
	group: "media",
	label: m.label,
	type: 13,
	code: m.usage & 255,
	param1: m.usage >> 8 & 255,
	param2: 0,
	keywords: m.keywords,
	hint: m.hint
}));
/** Verified system power tuples (type 12, code 0x81/0x82/0x83) — shown alongside media in the 6-tab layout. */
var systemActions = [
	{
		id: "system-power",
		group: "media",
		label: "电源",
		type: 12,
		code: 129,
		param1: 0,
		param2: 0,
		keywords: "power shutdown system 电源 关机 系统",
		hint: "触发系统电源操作"
	},
	{
		id: "system-sleep",
		group: "media",
		label: "休眠",
		type: 12,
		code: 130,
		param1: 0,
		param2: 0,
		keywords: "sleep system 休眠 睡眠 系统",
		hint: "让电脑进入休眠"
	},
	{
		id: "system-wake",
		group: "media",
		label: "唤醒",
		type: 12,
		code: 131,
		param1: 0,
		param2: 0,
		keywords: "wake up sleep system 唤醒 系统",
		hint: "唤醒电脑"
	}
];
/** Standard USB HID keyboard usages -> labels (page 0x07). */
var HID_KEYS = [
	...Array.from({ length: 26 }, (_, i) => [4 + i, String.fromCharCode("A".charCodeAt(0) + i)]),
	...[
		"1",
		"2",
		"3",
		"4",
		"5",
		"6",
		"7",
		"8",
		"9",
		"0"
	].map((ch, i) => [30 + i, ch]),
	[40, "Enter"],
	[41, "Esc"],
	[42, "Backspace"],
	[43, "Tab"],
	[44, "Space"],
	[45, "-"],
	[46, "="],
	[47, "["],
	[48, "]"],
	[49, "\\"],
	[51, ";"],
	[52, "'"],
	[53, "`"],
	[54, ","],
	[55, "."],
	[56, "/"],
	[57, "CapsLock"],
	...Array.from({ length: 12 }, (_, i) => [58 + i, `F${i + 1}`]),
	[70, "Print"],
	[71, "ScrollLk"],
	[72, "Pause"],
	[73, "Insert"],
	[74, "Home"],
	[75, "PgUp"],
	[76, "Delete"],
	[77, "End"],
	[78, "PgDn"],
	[79, "Right"],
	[80, "Left"],
	[81, "Down"],
	[82, "Up"],
	[83, "NumLock"],
	[84, "Num /"],
	[85, "Num *"],
	[86, "Num -"],
	[87, "Num +"],
	[88, "Num Enter"],
	[89, "Num1"],
	[90, "Num2"],
	[91, "Num3"],
	[92, "Num4"],
	[93, "Num5"],
	[94, "Num6"],
	[95, "Num7"],
	[96, "Num8"],
	[97, "Num9"],
	[98, "Num0"],
	[99, "Num ."],
	[224, "LCtrl"],
	[225, "LShift"],
	[226, "LAlt"],
	[227, "LWin"],
	[228, "RCtrl"],
	[229, "RShift"],
	[230, "RAlt"],
	[231, "RWin"]
];
/** Chinese/legacy aliases -> HID usage so old drafts/imports still resolve cleanly. */
var HID_ALIAS_LABELS = {
	左ctrl: 224,
	左shift: 225,
	左alt: 226,
	左win: 227,
	右ctrl: 228,
	右shift: 229,
	右alt: 230,
	右win: 231,
	"左 Ctrl": 224,
	"左 Shift": 225,
	"左 Alt": 226,
	"左 Win": 227,
	"右 Ctrl": 228,
	"右 Shift": 229,
	"右 Alt": 230,
	"右 Win": 231,
	Ctrl: 224,
	Shift: 225,
	Alt: 226,
	Win: 227,
	控制键: 224,
	Esc: 41,
	Escape: 41,
	空格: 44,
	回车: 40,
	退格: 42,
	PrintScreen: 70,
	ScrollLock: 71,
	PageUp: 75,
	PageDown: 78,
	CapsLk: 57,
	Back: 42,
	Ins: 73,
	Del: 76,
	ScrLk: 71,
	NumLk: 83,
	"小键盘 /": 84,
	"小键盘 *": 85,
	"小键盘 -": 86,
	"小键盘 +": 87,
	"小键盘 Enter": 88,
	"小键盘 1": 89,
	"小键盘 2": 90,
	"小键盘 3": 91,
	"小键盘 4": 92,
	"小键盘 5": 93,
	"小键盘 6": 94,
	"小键盘 7": 95,
	"小键盘 8": 96,
	"小键盘 9": 97,
	"小键盘 0": 98,
	"小键盘 .": 99,
	"- _": 45,
	"-": 45,
	Minus: 45,
	"= +": 46,
	"=": 46,
	Equal: 46,
	"[ {": 47,
	"[": 47,
	"] }": 48,
	"]": 48,
	"\\ |": 49,
	"\\": 49,
	"; :": 51,
	";": 51,
	"' \"": 52,
	"'": 52,
	"` ~": 53,
	"`": 53,
	"~": 53,
	", <": 54,
	",": 54,
	". >": 55,
	".": 55,
	"/ ?": 56,
	"/": 56
};
var KEY_USAGE_BY_LABEL = (() => {
	const out = {};
	for (const [usage, label] of HID_KEYS) {
		out[label] = usage;
		out[label.toLowerCase()] = usage;
	}
	for (const [label, usage] of Object.entries(HID_ALIAS_LABELS)) {
		out[label] = usage;
		out[label.toLowerCase()] = usage;
	}
	for (let i = 1; i <= 9; i++) {
		out[`num${i}`] = 88 + i;
		out[`numpad${i}`] = 88 + i;
	}
	out["num0"] = 98;
	out["numpad0"] = 98;
	return out;
})();
function keyUsageForLabel(label) {
	const raw = label.trim();
	if (!raw) return null;
	if (/^0x[0-9a-f]{2}$/i.test(raw)) {
		const v = parseInt(raw.slice(2), 16);
		return HID_KEYS.some(([u]) => u === v) ? v : null;
	}
	const direct = KEY_USAGE_BY_LABEL[raw] ?? KEY_USAGE_BY_LABEL[raw.toLowerCase()];
	if (direct !== void 0) return direct;
	if (/^[a-z]$/i.test(raw)) return 4 + raw.toUpperCase().charCodeAt(0) - 65;
	if (/^[0-9]$/.test(raw)) return raw === "0" ? 39 : 30 + Number(raw);
	return null;
}
function labelForHidUsage(usage) {
	return HID_KEYS.find(([u]) => u === usage)?.[1] ?? null;
}
/** Human-readable keyboard label with Chinese hint for action tiles (e.g. Ctrl, 左 Shift). */
function keyActionLabel(usage, shortLabel) {
	const nice = {
		45: "-",
		46: "=",
		47: "[",
		48: "]",
		49: "\\",
		51: ";",
		52: "'",
		53: "`",
		54: ",",
		55: ".",
		56: "/",
		70: "Print",
		71: "ScrollLk",
		75: "PgUp",
		78: "PgDn",
		224: "左 Ctrl",
		225: "左 Shift",
		226: "左 Alt",
		227: "左 Win",
		228: "右 Ctrl",
		229: "右 Shift",
		230: "右 Alt",
		231: "右 Win"
	};
	if (nice[usage] !== void 0) return nice[usage];
	if (shortLabel.startsWith("Num")) {
		const n = shortLabel.slice(3);
		const zh = {
			"/": "小键盘 /",
			"*": "小键盘 *",
			"-": "小键盘 -",
			"+": "小键盘 +",
			"Enter": "小键盘 Enter",
			".": "小键盘 ."
		};
		if (zh[n]) return zh[n];
		return `小键盘 ${n}`;
	}
	return shortLabel;
}
var keyboardActions = HID_KEYS.map(([usage, label]) => ({
	id: `kb-${usage.toString(16)}`,
	group: "keyboard",
	label: keyActionLabel(usage, label),
	type: 2,
	code: usage,
	param1: 0,
	param2: 0,
	keywords: usage === 224 ? "ctrl control" : usage === 225 ? "shift" : usage === 226 ? "alt" : usage === 227 ? "win windows meta 徽标" : void 0
}));
function combo(label, usage, modMask, keywords) {
	const hex = usage.toString(16).padStart(2, "0");
	return {
		id: `combo-${modMask.toString(16)}-${hex}`,
		group: "combo",
		label,
		type: 2,
		code: usage,
		param1: modMask,
		param2: 0,
		keywords
	};
}
var comboActions = [
	combo("Ctrl + C（复制）", 6, 1, "copy ctrl c 复制"),
	combo("Ctrl + V（粘贴）", 25, 1, "paste ctrl v 粘贴"),
	combo("Ctrl + X（剪切）", 27, 1, "cut ctrl x 剪切"),
	combo("Ctrl + A（全选）", 4, 1, "select all ctrl a 全选"),
	combo("Ctrl + Z（撤销）", 29, 1, "undo ctrl z 撤销"),
	combo("Ctrl + S（保存）", 22, 1, "save ctrl s 保存"),
	combo("Ctrl + Shift + Esc（任务管理器）", 41, 3, "task manager ctrl shift esc 任务管理器"),
	combo("Alt + F4（关闭窗口）", 61, 4, "close alt f4 关闭"),
	combo("Alt + Tab（切换窗口）", 43, 4, "switch window alt tab 切换窗口"),
	combo("Win + D（显示桌面）", 7, 8, "desktop win d 显示桌面"),
	combo("Win + E（资源管理器）", 8, 8, "explorer win e 资源管理器 文件夹"),
	combo("Win + L（锁定电脑）", 15, 8, "lock win l 锁屏 锁定")
];
var MOUSE_ACTION_CATALOG = [
	...mouseActions,
	...dpiActions,
	...keyboardActions,
	...comboActions,
	...mediaActions,
	...systemActions
];
/** Modifier bit labels for `type=2` param1 masks. */
var MODIFIER_BIT_LABELS = [
	{
		bit: 1,
		label: "Ctrl"
	},
	{
		bit: 2,
		label: "Shift"
	},
	{
		bit: 4,
		label: "Alt"
	},
	{
		bit: 8,
		label: "Win"
	},
	{
		bit: 16,
		label: "RCtrl"
	},
	{
		bit: 32,
		label: "RShift"
	},
	{
		bit: 64,
		label: "RAlt"
	},
	{
		bit: 128,
		label: "RWin"
	}
];
function isMacroTupleType(type) {
	return type === 4 || type === 5 || type === 6 || type === 7;
}
/** Extract 1-based macro slot number (1..8) from a hardware macro tuple, or null. */
function macroSlotNumberFromTuple(type, code, param1 = 0) {
	if (!isMacroTupleType(type)) return null;
	const macroId = (param1 & 255) << 8 | code & 255;
	return macroId >= 1 && macroId <= 8 ? macroId : null;
}
/** Human description for a verified macro hardware tuple (`type 4..7`). */
function describeMacroTuple(type, macroIdNum, repeatTimes = 0) {
	const name = macroIdNum >= 1 && macroIdNum <= 8 ? `宏 ${macroIdNum}` : `宏 ${macroIdNum}`;
	if (type === 5) return `${name}（释放停止）`;
	if (type === 6) return `${name}（按下停止）`;
	if (type === 7) return `${name}（释放立即停止）`;
	if (type === 4) return repeatTimes > 1 ? `${name} × ${repeatTimes} 次` : `${name}`;
	return name;
}
function describeBinding(type, code, param1 = 0, param2 = 0) {
	const exact = MOUSE_ACTION_CATALOG.find((a) => a.type === type && a.code === code && a.param1 === param1 && a.param2 === param2);
	if (exact) return exact.label;
	if (isMacroTupleType(type)) {
		const macroId = (param1 & 255) << 8 | code & 255;
		if (macroId >= 1 && macroId <= 8) return describeMacroTuple(type, macroId, type === 4 ? param2 : 0);
	}
	if (type === 2) {
		const base = labelForHidUsage(code);
		if (param1 !== 0 && base) {
			const mods = MODIFIER_BIT_LABELS.filter((m) => (param1 & m.bit) !== 0).map((m) => m.label);
			if (mods.length) return `${mods.join(" + ")} + ${keyActionLabel(code, base)}`;
		}
		if (base) return keyActionLabel(code, base);
	}
	if (type === 13) {
		const usage = code & 255 | (param1 & 255) << 8;
		const media = VERIFIED_MEDIA_SPECS.find((m) => m.usage === usage);
		if (media) return media.label;
		return `媒体键 (0x${usage.toString(16).padStart(4, "0")})`;
	}
	if (type === 12) {
		if (code === 129) return "电源";
		if (code === 130) return "休眠";
		if (code === 131) return "唤醒";
		return `系统功能 (0x${code.toString(16)})`;
	}
	if (type === 1) return `鼠标功能 (${code})`;
	if (type === 9) return `DPI 功能 (${code})`;
	return `自定义 (${type}, ${code}${param1 ? `, ${param1}` : ""})`;
}
function defaultActionForSlot(buttonId) {
	return buttonId === 11 ? dpiActions[2] : mouseActions.find((a) => a.code === buttonId) ?? mouseActions[0];
}
/** Verify a button tuple before writing group 0x04 (rejects unverified kinds 0, 3, 8, 10, 11 etc.). */
function validateHardwareButtonTuple(input) {
	const { buttonId, type, code } = input;
	const param1 = input.param1 ?? 0;
	const param2 = input.param2 ?? 0;
	if (!buttonId || buttonId < 1 || buttonId > 32) return `不支持的按键槽位 ${buttonId}`;
	if (type === 1) {
		if (code >= 1 && code <= 6) return null;
		return `未验证的鼠标按键编码 code=${code}`;
	}
	if (type === 2) {
		if (labelForHidUsage(code) === null) return `未识别的 HID 键盘键码 0x${code.toString(16)}`;
		if (param1 < 0 || param1 > 255) return "修饰键掩码超出范围";
		return null;
	}
	if (type === 9) {
		if (code === 1 || code === 2 || code === 3) return null;
		return `未验证的 DPI 功能编码 ${code}`;
	}
	if (type === 13) {
		const usage = code & 255 | (param1 & 255) << 8;
		if (!VERIFIED_MEDIA_USAGE_SET.has(usage)) return `未验证的媒体 consumer 编码 0x${usage.toString(16)}`;
		return null;
	}
	if (type === 12) {
		if (code === 129 || code === 130 || code === 131) return null;
		return `未验证的系统键编码 0x${code.toString(16)}`;
	}
	if (isMacroTupleType(type)) {
		const macroId = (param1 & 255) << 8 | code & 255;
		if (macroId < 1 || macroId > 8) return `宏槽位编号需在 1..8 之间：${macroId}`;
		if (type === 4 && (param2 < 1 || param2 > 255)) return "按次播放次数需在 1..255 之间";
		return null;
	}
	return `不支持写入鼠标的按键类型 type=${type}（未通过协议验证）`;
}
/** Shared device macro storage budget (bytes, `06:87` total on real X1). */
var MACRO_SPACE_TOTAL = 49792;
var MACRO_SIZE_MAX = 16384;
[...Array.from({ length: 26 }, (_, i) => String.fromCharCode("A".charCodeAt(0) + i))];
function clampMacroCount(value) {
	return Math.max(1, Math.min(255, Math.round(Number.isFinite(value) ? value : 1)));
}
function clampMacroDelay(value) {
	return Math.max(0, Math.min(6e4, Math.round(Number.isFinite(value) ? value : 0)));
}
/** Slot index (1-based) for `M<n>` ids, or null for other ids. */
function macroSlotIndex(id) {
	const m = /^M(\d{1,3})$/.exec(id.trim().toUpperCase());
	if (!m) return null;
	const n = Number(m[1]);
	return n >= 1 && n <= 24 ? n : null;
}
/** Display name: custom name first, otherwise the firmware slot — `M1` → `宏 1`. */
function macroDisplayName(macro) {
	const trimmed = macro.name.trim();
	if (trimmed) return trimmed;
	const index = macroSlotIndex(macro.id);
	return index === null ? macro.id : `宏 ${index}`;
}
/** Validates/normalizes a movement vector: one axis only, magnitude 1..255. */
function normalizeMacroMove(raw) {
	if (!raw || typeof raw !== "object") return null;
	const r = raw;
	const dxRaw = Number(r.dx ?? 0);
	const dyRaw = Number(r.dy ?? 0);
	if (!Number.isFinite(dxRaw) || !Number.isFinite(dyRaw)) return null;
	const dx = Math.max(-255, Math.min(255, Math.round(dxRaw)));
	const dy = Math.max(-255, Math.min(255, Math.round(dyRaw)));
	if (dx === 0 && dy === 0 || dx !== 0 && dy !== 0) return null;
	return {
		dx,
		dy
	};
}
function macroMoveDirection(move) {
	if (move.dx < 0) return "left";
	if (move.dx > 0) return "right";
	if (move.dy < 0) return "up";
	return "down";
}
var MACRO_MOVE_KEY = {
	up: "鼠标上移",
	down: "鼠标下移",
	left: "鼠标左移",
	right: "鼠标右移"
};
function macroMoveKey(direction) {
	return MACRO_MOVE_KEY[direction];
}
function normalizeEntry(raw, index) {
	if (!raw || typeof raw !== "object") return null;
	const e = raw;
	const key = typeof e.key === "string" ? e.key.trim().slice(0, 32) : "";
	if (!key) return null;
	const move = normalizeMacroMove(e.move);
	if (move) return {
		id: typeof e.id === "string" && e.id ? e.id : `e-${index}-${key}`,
		key: macroMoveKey(macroMoveDirection(move)),
		isDown: true,
		isMouse: true,
		delayMs: 100,
		move
	};
	const rawDelay = e.delayMs;
	const delayMs = clampMacroDelay(typeof rawDelay === "number" ? rawDelay : Number(rawDelay ?? 0));
	return {
		id: typeof e.id === "string" && e.id ? e.id : `e-${index}-${key}`,
		key,
		isDown: typeof e.isDown === "boolean" ? e.isDown : true,
		isMouse: typeof e.isMouse === "boolean" ? e.isMouse : false,
		delayMs
	};
}
function normalizePlayMode(raw) {
	return raw === 2 || raw === 4 || raw === 7 ? raw : 1;
}
/** Normalizes a macro coming from disk/import; returns null when nothing usable. */
function normalizeMacro(raw, fallbackId) {
	if (!raw || typeof raw !== "object") return null;
	const m = raw;
	const nameRaw = m.name ?? m.Name;
	let name = typeof nameRaw === "string" ? nameRaw.trim().slice(0, 20) : "";
	const idRaw = m.id ?? m.slot;
	const id = typeof idRaw === "string" && idRaw.trim() ? idRaw.trim().slice(0, 24) : fallbackId;
	if (/^M\d{1,2}$/i.test(name)) {
		if (!idRaw) return normalizeMacro({
			...m,
			id: name.toUpperCase(),
			name: ""
		}, fallbackId);
		name = "";
	}
	const entriesRaw = m.entries ?? m.Entries;
	const entries = [];
	if (Array.isArray(entriesRaw)) entriesRaw.slice(0, 125).forEach((e, i) => {
		const entry = normalizeEntry(e, i);
		if (entry) entries.push(entry);
	});
	return {
		id,
		name,
		playMode: normalizePlayMode(m.playMode ?? m.LoopMode),
		count: clampMacroCount(Number(m.count ?? m.RepeatCount ?? 1)),
		entries,
		updatedAt: typeof m.updatedAt === "number" ? m.updatedAt : Date.now()
	};
}
/** Empty slot for the dynamic macro library. */
function createEmptyMacro(id, name = "") {
	return {
		id,
		name,
		playMode: 1,
		count: 1,
		entries: [],
		updatedAt: Date.now()
	};
}
/** True when a slot has no custom name and no actions. */
function isMacroSlotEmpty(macro) {
	return macro.entries.length === 0 && macro.name.trim().length === 0;
}
/**
* Normalizes a persisted list into the fixed 24-slot macro library (`M1..M24`, like the keyboard's
* 15 fixed slots): every slot always exists — missing slots are empty placeholders (never written to
* the device and not bindable). Items with a valid unique `M1..M24` id claim that exact slot (ids are
* stable, gaps are kept so hardware button tuples that reference a slot number never shift);
* remaining non-empty items fill the lowest empty placeholder slot.
*/
function createMacroSlots(macros = []) {
	const bySlot = /* @__PURE__ */ new Map();
	const overflow = [];
	macros.forEach((m) => {
		const slot = macroSlotIndex(m.id);
		if (slot !== null && !bySlot.has(slot)) bySlot.set(slot, m);
		else overflow.push(m);
	});
	for (let slot = 1; slot <= 24; slot++) if (!bySlot.has(slot)) bySlot.set(slot, createEmptyMacro("M" + slot));
	for (const m of overflow) {
		if (isMacroSlotEmpty(m)) continue;
		for (let slot = 1; slot <= 24; slot++) if (isMacroSlotEmpty(bySlot.get(slot))) {
			bySlot.set(slot, {
				...m,
				id: "M" + slot
			});
			break;
		}
	}
	const out = [];
	for (let slot = 1; slot <= 24; slot++) out.push({
		...bySlot.get(slot),
		id: "M" + slot
	});
	return out;
}
/**
* Normalizes a persisted list into the dynamic slot library (see `createMacroSlots`).
*/
function normalizeMacroList(raw) {
	const list = Array.isArray(raw) ? raw : [];
	const parsed = [];
	list.forEach((item, index) => {
		const macro = normalizeMacro(item, "M" + (index + 1));
		if (macro) parsed.push(macro);
	});
	return createMacroSlots(parsed);
}
/** Physical macro allocation bytes (50-byte aligned) required for a macro; empty macros are not written (0). */
function macroSlotSize(macro) {
	if (macro.entries.length === 0) return 0;
	const bytes = buildMacroWireRecords(macro).length;
	if (bytes > 16384) throw new Error(`宏动作编码后 ${bytes} 字节，超过单宏 ${MACRO_SIZE_MAX} 字节上限`);
	return Math.max(50, Math.ceil(bytes / 50) * 50);
}
/** Builds an export document (only slots that have actions or a custom name). */
function buildMacroFile(macros) {
	return {
		version: 1,
		device: "xiaomi-x1",
		macros: macros.filter((m) => m.entries.length > 0 || m.name.trim()).map((m) => ({
			id: m.id,
			...m.name ? { name: m.name } : {},
			playMode: m.playMode,
			count: m.count,
			entries: m.entries.map((e) => ({
				key: e.key,
				isDown: e.isDown,
				isMouse: e.isMouse,
				delayMs: e.delayMs,
				...e.move ? { move: e.move } : {}
			}))
		}))
	};
}
/** Parses an imported file (our export shape, a bare array, or { macros: [...] }). */
function parseMacroFile(parsed) {
	let list = [];
	if (Array.isArray(parsed)) list = parsed;
	else if (parsed && typeof parsed === "object") {
		const holder = parsed;
		const inner = holder.macros ?? holder.Macros;
		if (Array.isArray(inner)) list = inner;
	}
	const out = [];
	const claimed = /* @__PURE__ */ new Set();
	list.forEach((item, index) => {
		const macro = normalizeMacro(item, `M${index + 1}`);
		if (!macro) return;
		let id = macro.id.toUpperCase();
		if (macroSlotIndex(id) === null || claimed.has(id)) id = `EXT-${index + 1}`;
		claimed.add(id);
		out.push({
			...macro,
			id,
			updatedAt: Date.now()
		});
	});
	return out;
}
/** X1 macro mouse button wire code (`param` of type 2 down / type 1 up records). */
function mouseMacroWireParam(key) {
	switch (key.trim()) {
		case "左键":
		case "鼠标左键": return 176;
		case "右键":
		case "鼠标右键": return 177;
		case "中键":
		case "鼠标中键": return 178;
		case "后退": return 179;
		case "前进": return 180;
		default: return null;
	}
}
function labelFromMouseMacroParam(param) {
	if (param === 176) return "左键";
	if (param === 177) return "右键";
	if (param === 178) return "中键";
	if (param === 179) return "后退";
	if (param === 180) return "前进";
	return null;
}
var MODIFIER_HIDS = /* @__PURE__ */ new Set([
	224,
	225,
	226,
	227,
	228,
	229,
	230,
	231
]);
/** Macro entry -> HID keyboard usage (for keyboard) or macro mouse param (for mouse); null if unknown/wheel. */
function macroStepKeyUsage(entry) {
	if (entry.move) return null;
	if (entry.isMouse) return mouseMacroWireParam(entry.key);
	return keyUsageForLabel(entry.key);
}
/** Same semantics as keyboard `isMacroSendable`: non-empty, all steps known, at least one down action. */
function isMacroSendable(macro) {
	if (macro.entries.length === 0 || macro.entries.length > 125) return false;
	let hasDown = false;
	for (const entry of macro.entries) {
		if (entry.move) {
			if (!normalizeMacroMove(entry.move)) return false;
			hasDown = true;
			continue;
		}
		if (macroStepKeyUsage(entry) === null) return false;
		if (entry.isDown) hasDown = true;
	}
	return hasDown;
}
/** Same semantics as keyboard `validateMacro`: lists unrecognizable steps and missing down action. */
function validateMacroEntries(entries) {
	const issues = [];
	entries.forEach((entry, index) => {
		if (entry.move) {
			if (!normalizeMacroMove(entry.move)) issues.push(`第 ${index + 1} 步「鼠标移动」移动参数无效（需为单方向 1–255）`);
			return;
		}
		if (macroStepKeyUsage(entry) === null) {
			const why = entry.isMouse && entry.key.includes("滚") ? "滚轮动作不支持设备宏同步" : "无法发送（未识别的按键）";
			issues.push(`第 ${index + 1} 步「${entry.key}」${why}`);
		}
	});
	if (entries.length > 0 && !entries.some((e) => e.isDown || Boolean(e.move))) issues.push("缺少按下动作");
	return issues;
}
/** Issues that prevent syncing this macro's action stream to X1 device macro slots. Empty slots are clearable. */
function macroHardwareSyncIssues(macro) {
	if (macro.entries.length === 0) return [];
	const issues = validateMacroEntries(macro.entries);
	macro.entries.forEach((entry, index) => {
		if (entry.move) return;
		if (entry.isMouse) return;
		const usage = keyUsageForLabel(entry.key);
		if (usage !== null && MODIFIER_HIDS.has(usage)) issues.push(`第 ${index + 1} 步「${entry.key}」为单独修饰键，设备宏编码暂未确认（请用组合键绑定替代）`);
		if (entry.delayMs > 65535) issues.push(`第 ${index + 1} 步延时超过固件 65535ms 上限`);
	});
	if (macro.entries.length > 125) issues.push(`动作数超过 125 步上限`);
	return [...new Set(issues)];
}
/**
* Hardware macro button tuple (`type 4..7`) for a slot number (1..8) and trigger mode/count.
* - playMode 1 (正常 / 播放完指定次数后停止) -> type 4, param2 = count (1..255)
* - playMode 4 (释放停止) -> type 5
* - playMode 2 (按下停止) -> type 6
* - playMode 7 (释放立即停止) -> type 7
*/
function macroTupleForTrigger(slotNumber, playMode, count) {
	const code = Math.max(1, Math.min(24, Math.round(slotNumber))) & 255;
	if (playMode === 4) return {
		type: 5,
		code,
		param1: 0,
		param2: 0
	};
	if (playMode === 2) return {
		type: 6,
		code,
		param1: 0,
		param2: 0
	};
	if (playMode === 7) return {
		type: 7,
		code,
		param1: 0,
		param2: 0
	};
	return {
		type: 4,
		code,
		param1: 0,
		param2: clampMacroCount(count)
	};
}
function macroTupleForMacro(macro) {
	const slot = macroSlotIndex(macro.id);
	if (slot === null) return null;
	return macroTupleForTrigger(slot, macro.playMode, macro.count);
}
/** Derive `{ macroId, playMode, count }` from a hardware macro tuple (type 4/5/6/7). */
function bindingFromHardwareTuple(type, code, param1 = 0, param2 = 0) {
	const slotNum = macroSlotNumberFromTuple(type, code, param1);
	if (slotNum === null || slotNum > 24) return null;
	if (type === 5) return {
		macroId: `M${slotNum}`,
		playMode: 4,
		count: 1
	};
	if (type === 6) return {
		macroId: `M${slotNum}`,
		playMode: 2,
		count: 1
	};
	if (type === 7) return {
		macroId: `M${slotNum}`,
		playMode: 7,
		count: 1
	};
	return {
		macroId: `M${slotNum}`,
		playMode: 1,
		count: param2 >= 1 ? Math.min(255, param2) : 1
	};
}
/**
* Serializes macro entries into X1 3-byte wire records `[type, paramLo, paramHi]` (unpadded).
* Action record first, then `type=13` delay record when `delayMs > 0` (device serializer order).
*/
function buildMacroWireRecords(macro) {
	const out = [];
	for (const entry of macro.entries) {
		if (entry.move) {
			const move = normalizeMacroMove(entry.move);
			if (!move) throw new Error("宏动作「鼠标移动」参数无效");
			const horizontal = move.dx !== 0;
			const delta = horizontal ? move.dx : move.dy;
			out.push(horizontal ? 15 : 16, delta & 255, delta >> 8 & 255);
			out.push(13, 100, 0);
			continue;
		}
		if (entry.isMouse) {
			const param = mouseMacroWireParam(entry.key);
			if (param === null) throw new Error(`宏动作「${entry.key}」不支持下发到设备`);
			out.push(entry.isDown ? 2 : 1, param & 255, param >> 8 & 255);
		} else {
			const usage = keyUsageForLabel(entry.key);
			if (usage === null || MODIFIER_HIDS.has(usage)) throw new Error(`宏按键「${entry.key}」不支持下发到设备宏`);
			out.push(entry.isDown ? 4 : 3, usage & 255, usage >> 8 & 255);
		}
		const delayMs = clampMacroDelay(entry.delayMs);
		if (delayMs > 0) out.push(13, delayMs & 255, delayMs >> 8 & 255);
	}
	if (out.length > 16384) throw new Error(`宏动作编码后 ${out.length} 字节，超过设备单宏 ${MACRO_SIZE_MAX} 字节上限`);
	return out;
}
/** Packs macro into its dynamically sized slot block (`macroSlotSize`, zero-padded; throws on overflow). */
function packMacroHardwareBlock(macro) {
	const records = buildMacroWireRecords(macro);
	const block = new Array(macroSlotSize(macro)).fill(0);
	for (let i = 0; i < records.length; i++) block[i] = records[i];
	return block;
}
/**
* Parses a hardware slot block (3-byte records until `type=0` terminator or end) back into macro
* entries. Action + following delay records pair into one entry's `delayMs`.
* Returns null if an unknown non-zero record type appears (so caller never silently drops custom data).
*/
function unpackMacroHardwareBlock(block) {
	const records = [];
	const maxLen = Math.min(MACRO_SIZE_MAX, block.length);
	for (let off = 0; off + 3 <= maxLen; off += 3) {
		const type = block[off] & 255;
		if (type === 0) break;
		const param = (block[off + 2] & 255) << 8 | block[off + 1] & 255;
		if (type !== 1 && type !== 2 && type !== 3 && type !== 4 && type !== 13 && type !== 15 && type !== 16) return null;
		records.push({
			type,
			param
		});
	}
	const entries = [];
	for (let i = 0; i < records.length; i++) {
		const r = records[i];
		if (r.type === 13) {
			if (entries.length > 0) entries[entries.length - 1].delayMs = clampMacroDelay(entries[entries.length - 1].delayMs + r.param);
			continue;
		}
		if (r.type === 15 || r.type === 16) {
			const signed = r.param > 32767 ? r.param - 65536 : r.param;
			if (signed === 0 || Math.abs(signed) > 255) return null;
			const move = r.type === 15 ? {
				dx: signed,
				dy: 0
			} : {
				dx: 0,
				dy: signed
			};
			let delayMs = 0;
			while (i + 1 < records.length && records[i + 1].type === 13) {
				delayMs += records[i + 1].param;
				i += 1;
			}
			entries.push({
				id: `hw-${entries.length + 1}`,
				key: macroMoveKey(macroMoveDirection(move)),
				isDown: true,
				isMouse: true,
				delayMs: clampMacroDelay(delayMs || 100),
				move
			});
			continue;
		}
		const isMouse = r.type === 1 || r.type === 2;
		const isDown = r.type === 2 || r.type === 4;
		let key = null;
		if (isMouse) key = labelFromMouseMacroParam(r.param);
		else key = labelForHidUsage(r.param);
		if (!key) return null;
		let delayMs = 0;
		while (i + 1 < records.length && records[i + 1].type === 13) {
			delayMs += records[i + 1].param;
			i += 1;
		}
		entries.push({
			id: `hw-${entries.length + 1}`,
			key,
			isDown,
			isMouse,
			delayMs: clampMacroDelay(delayMs)
		});
	}
	return entries;
}
function utf16leBytes(text) {
	const out = [];
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		out.push(code & 255, code >> 8 & 255);
	}
	return out;
}
function stringFromUtf16le(bytes, byteLength) {
	const len = Math.min(bytes.length, byteLength ?? bytes.length);
	const units = [];
	for (let i = 0; i + 1 < len; i += 2) {
		const u = bytes[i] & 255 | (bytes[i + 1] & 255) << 8;
		if (u === 0) break;
		units.push(u);
	}
	let s = "";
	for (let i = 0; i < units.length; i += 1024) s += String.fromCharCode(...units.slice(i, i + 1024));
	return s;
}
/**
* Converts a device macro table into the local fixed 24-slot library with the DEVICE as source of truth:
* - device slot id `1..24` maps to local `M{id}` (actions decoded from the wire block, name kept);
* - slots not present on the device become empty placeholders, local macros missing on the device are
*   dropped (device wins);
* - device slots with id >24 or an undecodable data block are reported in `skipped` (that slot keeps
*   the fallback local macro so unknown data is never silently discarded);
* - `playMode`/`count` come from `triggers` (hardware button tuples) when provided, else fallback local.
*/
function macrosFromDeviceTable(table, options) {
	const fallback = createMacroSlots(options?.fallback ?? []);
	const triggers = options?.triggers ?? {};
	const skipped = [];
	const imported = [];
	const out = /* @__PURE__ */ new Map();
	for (const slot of table.slots) {
		const idNum = Math.round(slot.macroId);
		if (!Number.isFinite(idNum) || idNum < 1 || idNum > 24) {
			skipped.push({
				id: `M${idNum}`,
				reason: `设备宏槽 ${idNum} 超出本机 24 槽上限，未导入`
			});
			continue;
		}
		if (out.has(idNum)) continue;
		const id = `M${idNum}`;
		const entries = unpackMacroHardwareBlock(slot.data);
		if (entries === null) {
			skipped.push({
				id,
				reason: "设备宏数据含无法识别的动作记录，已跳过（保留本机原内容）"
			});
			out.set(idNum, fallback[idNum - 1]);
			continue;
		}
		const name = slot.name.trim().slice(0, 20);
		if (entries.length === 0 && name.length === 0) {
			out.set(idNum, createEmptyMacro(id));
			continue;
		}
		const prev = fallback[idNum - 1];
		const trigger = triggers[id];
		imported.push(id);
		out.set(idNum, {
			id,
			name,
			playMode: trigger?.playMode ?? prev?.playMode ?? 1,
			count: trigger?.count ?? prev?.count ?? 1,
			entries,
			updatedAt: Date.now()
		});
	}
	const macros = [];
	for (let slot = 1; slot <= 24; slot++) macros.push(out.get(slot) ?? createEmptyMacro("M" + slot));
	return {
		macros: createMacroSlots(macros),
		imported,
		skipped
	};
}
/**
* Computes the dynamic macro sync plan between the device macro table and the local library:
* - Local `M<n>` maps to device macro ID `n` (1..24); slot ids are stable, gaps are kept.
* - Device slots not present locally (or whose local slot is an empty macro) are deleted;
*   missing slots or slots whose allocation size differs from the macro's wire size are
*   (re)created with the exact required size (`06:03`).
* - Custom name is synced; when local name is blank, existing device name is kept.
* - Empty macros are never written to device memory (and cost 0 bytes of the space budget).
* - Slots with unsupported steps are skipped with exact step reasons and never touched.
*/
function planMacroSlotSync(deviceSlots, localMacros) {
	const slots = createMacroSlots(localMacros);
	const byDeviceId = new Map(deviceSlots.map((s) => [s.macroId, s]));
	const plan = {
		deletes: [],
		creates: [],
		writes: [],
		unchanged: [],
		skipped: [],
		space: {
			total: MACRO_SPACE_TOTAL,
			used: 0
		}
	};
	const desiredIds = /* @__PURE__ */ new Set();
	const entries = [];
	for (const macro of slots) {
		const slotNum = macroSlotIndex(macro.id);
		if (slotNum === null) continue;
		if (macro.entries.length === 0) continue;
		desiredIds.add(slotNum);
		const issues = macroHardwareSyncIssues(macro);
		if (macro.entries.length > 0 && !isMacroSendable(macro)) {
			const firstIssue = validateMacroEntries(macro.entries)[0] ?? "宏动作不可发送";
			plan.skipped.push({
				id: macro.id,
				reason: issues.join("；") || firstIssue
			});
			continue;
		}
		if (issues.length > 0) {
			plan.skipped.push({
				id: macro.id,
				reason: issues.join("；")
			});
			continue;
		}
		let block;
		try {
			block = packMacroHardwareBlock(macro);
		} catch (error) {
			plan.skipped.push({
				id: macro.id,
				reason: error instanceof Error ? error.message : String(error)
			});
			continue;
		}
		plan.space.used += block.length;
		entries.push({
			macro,
			slotNum,
			block,
			size: block.length
		});
	}
	for (const s of deviceSlots) if (!desiredIds.has(s.macroId)) plan.deletes.push(s.macroId);
	for (const e of entries) {
		const device = byDeviceId.get(e.slotNum);
		const needsRecreate = !device || device.byteSize !== e.size;
		const customName = e.macro.name.trim().slice(0, 20);
		const desiredName = customName || device?.name || "YM00";
		const writeName = Boolean(customName) && (needsRecreate || device?.name !== desiredName);
		const writeData = needsRecreate || !sameByteArray(device?.data ?? [], e.block, e.size);
		if (needsRecreate) {
			if (device) plan.deletes.push(e.slotNum);
			plan.creates.push({
				macroId: e.slotNum,
				localId: e.macro.id,
				size: e.size
			});
		}
		if (!writeName && !writeData) {
			plan.unchanged.push(e.macro.id);
			continue;
		}
		plan.writes.push({
			macroId: e.slotNum,
			localId: e.macro.id,
			name: desiredName,
			dataBlock: writeData ? e.block : null,
			writeName,
			writeData,
			displayName: macroDisplayName(e.macro),
			size: e.size
		});
	}
	plan.deletes.sort((a, b) => b - a);
	return plan;
}
function sameByteArray(a, b, len) {
	if (a.length < len || b.length < len) return false;
	for (let i = 0; i < len; i++) if ((a[i] & 255) !== (b[i] & 255)) return false;
	return true;
}
function normalizeMacroBindingMap(raw) {
	const out = {};
	if (!raw || typeof raw !== "object") return out;
	for (const [profileKey, perButton] of Object.entries(raw)) {
		if (!perButton || typeof perButton !== "object") continue;
		const inner = {};
		for (const [buttonKey, value] of Object.entries(perButton)) {
			if (!value || typeof value !== "object") continue;
			const v = value;
			const macroId = typeof v.macroId === "string" ? v.macroId : "";
			if (!macroId) continue;
			inner[buttonKey] = {
				macroId,
				playMode: v.playMode === 2 || v.playMode === 4 || v.playMode === 7 ? v.playMode : 1,
				count: clampMacroCount(Number(v.count ?? 1))
			};
		}
		if (Object.keys(inner).length > 0) out[profileKey] = inner;
	}
	return out;
}
/** Derives macro bindings map for one profile from real hardware `config.buttons` tuples. */
function macroBindingsFromButtons(profileId, buttons) {
	const out = {};
	for (const b of buttons) {
		if (!isMacroTupleType(b.type)) continue;
		const mb = bindingFromHardwareTuple(b.type, b.code, b.param1, b.param2);
		if (mb) out[String(b.buttonId)] = mb;
	}
	return out;
}
/** Removes a macro from every profile in a macro binding map. */
function removeMacroFromBindingMap(map, macroId) {
	const next = {};
	for (const [pk, perButton] of Object.entries(map)) {
		const inner = {};
		for (const [bk, binding] of Object.entries(perButton)) if (binding.macroId !== macroId) inner[bk] = binding;
		if (Object.keys(inner).length > 0) next[pk] = inner;
	}
	return next;
}
/** Stable content signature of the macro library (ignores updatedAt timestamps). */
function macroContentSignature(list) {
	return JSON.stringify(normalizeMacroList(list).map((m) => [
		m.id,
		m.name.trim(),
		m.playMode,
		m.count,
		m.entries.map((e) => [
			e.key,
			e.isDown ? 1 : 0,
			e.isMouse ? 1 : 0,
			e.delayMs,
			e.move ? [e.move.dx, e.move.dy] : null
		])
	]));
}
Object.defineProperty(exports, "DEFAULT_BUTTON_TUPLES", {
	enumerable: true,
	get: function() {
		return DEFAULT_BUTTON_TUPLES;
	}
});
Object.defineProperty(exports, "DEFAULT_DPI_VALUES", {
	enumerable: true,
	get: function() {
		return DEFAULT_DPI_VALUES;
	}
});
Object.defineProperty(exports, "DEFAULT_POLLING_CODE_TO_RATE", {
	enumerable: true,
	get: function() {
		return DEFAULT_POLLING_CODE_TO_RATE;
	}
});
Object.defineProperty(exports, "DEFAULT_STAGE_COLORS", {
	enumerable: true,
	get: function() {
		return DEFAULT_STAGE_COLORS;
	}
});
Object.defineProperty(exports, "DPI_MAX", {
	enumerable: true,
	get: function() {
		return DPI_MAX;
	}
});
Object.defineProperty(exports, "HOST_EVENT_BACKGROUND_ERROR", {
	enumerable: true,
	get: function() {
		return HOST_EVENT_BACKGROUND_ERROR;
	}
});
Object.defineProperty(exports, "HOST_EVENT_DPI_CHANGED", {
	enumerable: true,
	get: function() {
		return HOST_EVENT_DPI_CHANGED;
	}
});
Object.defineProperty(exports, "MACRO_SPACE_TOTAL", {
	enumerable: true,
	get: function() {
		return MACRO_SPACE_TOTAL;
	}
});
Object.defineProperty(exports, "MODULE_EVENT_BACKGROUND_ERROR", {
	enumerable: true,
	get: function() {
		return MODULE_EVENT_BACKGROUND_ERROR;
	}
});
Object.defineProperty(exports, "MODULE_EVENT_DPI_CHANGED", {
	enumerable: true,
	get: function() {
		return MODULE_EVENT_DPI_CHANGED;
	}
});
Object.defineProperty(exports, "MOUSE_BUTTON_SLOTS", {
	enumerable: true,
	get: function() {
		return MOUSE_BUTTON_SLOTS;
	}
});
Object.defineProperty(exports, "MOUSE_CAPABILITIES", {
	enumerable: true,
	get: function() {
		return MOUSE_CAPABILITIES;
	}
});
Object.defineProperty(exports, "MOUSE_DISPLAY_NAME", {
	enumerable: true,
	get: function() {
		return MOUSE_DISPLAY_NAME;
	}
});
Object.defineProperty(exports, "MOUSE_MODEL", {
	enumerable: true,
	get: function() {
		return MOUSE_MODEL;
	}
});
Object.defineProperty(exports, "MOUSE_VENDOR_ID", {
	enumerable: true,
	get: function() {
		return MOUSE_VENDOR_ID;
	}
});
Object.defineProperty(exports, "MOUSE_WIRED_PID", {
	enumerable: true,
	get: function() {
		return MOUSE_WIRED_PID;
	}
});
Object.defineProperty(exports, "MOUSE_WIRELESS_PID", {
	enumerable: true,
	get: function() {
		return MOUSE_WIRELESS_PID;
	}
});
Object.defineProperty(exports, "POLLING_RATE_TO_CODE", {
	enumerable: true,
	get: function() {
		return POLLING_RATE_TO_CODE;
	}
});
Object.defineProperty(exports, "X1_BUTTON_IDS", {
	enumerable: true,
	get: function() {
		return X1_BUTTON_IDS;
	}
});
Object.defineProperty(exports, "buildMacroFile", {
	enumerable: true,
	get: function() {
		return buildMacroFile;
	}
});
Object.defineProperty(exports, "clampDpi", {
	enumerable: true,
	get: function() {
		return clampDpi;
	}
});
Object.defineProperty(exports, "defaultActionForSlot", {
	enumerable: true,
	get: function() {
		return defaultActionForSlot;
	}
});
Object.defineProperty(exports, "describeBinding", {
	enumerable: true,
	get: function() {
		return describeBinding;
	}
});
Object.defineProperty(exports, "hexToRgb", {
	enumerable: true,
	get: function() {
		return hexToRgb;
	}
});
Object.defineProperty(exports, "isMacroSendable", {
	enumerable: true,
	get: function() {
		return isMacroSendable;
	}
});
Object.defineProperty(exports, "isMacroTupleType", {
	enumerable: true,
	get: function() {
		return isMacroTupleType;
	}
});
Object.defineProperty(exports, "macroBindingsFromButtons", {
	enumerable: true,
	get: function() {
		return macroBindingsFromButtons;
	}
});
Object.defineProperty(exports, "macroContentSignature", {
	enumerable: true,
	get: function() {
		return macroContentSignature;
	}
});
Object.defineProperty(exports, "macroDisplayName", {
	enumerable: true,
	get: function() {
		return macroDisplayName;
	}
});
Object.defineProperty(exports, "macroHardwareSyncIssues", {
	enumerable: true,
	get: function() {
		return macroHardwareSyncIssues;
	}
});
Object.defineProperty(exports, "macroSlotIndex", {
	enumerable: true,
	get: function() {
		return macroSlotIndex;
	}
});
Object.defineProperty(exports, "macroSlotNumberFromTuple", {
	enumerable: true,
	get: function() {
		return macroSlotNumberFromTuple;
	}
});
Object.defineProperty(exports, "macroTupleForMacro", {
	enumerable: true,
	get: function() {
		return macroTupleForMacro;
	}
});
Object.defineProperty(exports, "macrosFromDeviceTable", {
	enumerable: true,
	get: function() {
		return macrosFromDeviceTable;
	}
});
Object.defineProperty(exports, "normalizeMacro", {
	enumerable: true,
	get: function() {
		return normalizeMacro;
	}
});
Object.defineProperty(exports, "normalizeMacroBindingMap", {
	enumerable: true,
	get: function() {
		return normalizeMacroBindingMap;
	}
});
Object.defineProperty(exports, "normalizeMacroList", {
	enumerable: true,
	get: function() {
		return normalizeMacroList;
	}
});
Object.defineProperty(exports, "parseMacroFile", {
	enumerable: true,
	get: function() {
		return parseMacroFile;
	}
});
Object.defineProperty(exports, "planMacroSlotSync", {
	enumerable: true,
	get: function() {
		return planMacroSlotSync;
	}
});
Object.defineProperty(exports, "removeMacroFromBindingMap", {
	enumerable: true,
	get: function() {
		return removeMacroFromBindingMap;
	}
});
Object.defineProperty(exports, "rgbToHex", {
	enumerable: true,
	get: function() {
		return rgbToHex;
	}
});
Object.defineProperty(exports, "stringFromUtf16le", {
	enumerable: true,
	get: function() {
		return stringFromUtf16le;
	}
});
Object.defineProperty(exports, "utf16leBytes", {
	enumerable: true,
	get: function() {
		return utf16leBytes;
	}
});
Object.defineProperty(exports, "validateHardwareButtonTuple", {
	enumerable: true,
	get: function() {
		return validateHardwareButtonTuple;
	}
});
