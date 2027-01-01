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
Object.defineProperty(exports, "COORDINATION_POLICY_FILE", {
	enumerable: true,
	get: function() {
		return COORDINATION_POLICY_FILE;
	}
});
Object.defineProperty(exports, "normalizeHidKey", {
	enumerable: true,
	get: function() {
		return normalizeHidKey;
	}
});
Object.defineProperty(exports, "parseCoordinationPolicy", {
	enumerable: true,
	get: function() {
		return parseCoordinationPolicy;
	}
});
Object.defineProperty(exports, "parseDeviceIdentification", {
	enumerable: true,
	get: function() {
		return parseDeviceIdentification;
	}
});
