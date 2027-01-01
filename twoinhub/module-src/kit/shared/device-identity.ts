/**
 * Device-kind-neutral identification contract shared by the driver shell and
 * every module runtime. Nothing in this file knows a protocol, a VID:PID, PSD,
 * a keyboard or a mouse. A scheme is an opaque namespaced vocabulary; tokens
 * are opaque canonical ASCII strings meaningful only inside that scheme.
 */

export const IDENTITY_SCHEME_PATTERN = /^[a-z][a-z0-9.-]{0,63}$/
export const IDENTITY_TOKEN_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/
export const COORDINATION_VERSION = 1 as const
export const COORDINATION_DIR_NAME = 'device-coordination'
export const COORDINATION_POLICY_FILE = 'policy.json'
export const COORDINATION_LEASES_DIR = 'leases'
export const COORDINATION_ENV_DIR = 'TWOINHUB_DEVICE_COORDINATION_DIR'
export const COORDINATION_ENV_MODULE = 'TWOINHUB_MODULE_ID'
export const LEASE_TTL_MS = 5000
export const LEASE_RENEW_MS = 2000
export const MISMATCH_BACKOFF_MS = 30_000
export const UNKNOWN_BACKOFF_BASE_MS = 2_000
export const UNKNOWN_BACKOFF_MAX_MS = 30_000

export interface DeviceIdentificationInput {
  scheme?: unknown
  claims?: unknown
}

/** Result of validating a manifest identification declaration against its own HID keys. */
export interface ParsedDeviceIdentification {
  /** The manifest contained an identification value (null/undefined = legacy/undeclared). */
  declared: boolean
  /** True only when the entire declaration is syntactically usable. */
  valid: boolean
  scheme: string | null
  /** Canonical, valid claims only (one or more tokens per HID key); always empty unless valid. */
  claims: Readonly<Record<string, readonly string[]>>
  errors: string[]
}

function hex4(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) return null
    return value.toString(16).toUpperCase().padStart(4, '0')
  }
  if (typeof value !== 'string') return null
  const match = /^0x([0-9a-fA-F]{1,4})$/.exec(value.trim()) ?? /^([0-9a-fA-F]{1,4})$/.exec(value.trim())
  return match ? match[1].toUpperCase().padStart(4, '0') : null
}

/** Canonical HID product key: four uppercase hex digits each, e.g. 258A:010C. */
export function normalizeHidKey(vendorId: unknown, productId: unknown): string | null {
  const vendor = hex4(vendorId)
  const product = hex4(productId)
  return vendor && product ? `${vendor}:${product}` : null
}

/** Canonicalize a textual VID:PID pair already joined by a colon. */
export function normalizeHidKeyText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const parts = value.trim().split(':')
  if (parts.length !== 2) return null
  return normalizeHidKey(parts[0], parts[1])
}

/**
 * Validate a module's optional identification declaration. Invalid fields or
 * tokens, or claims for HID keys the module itself did not declare, make the
 * whole declaration unusable (never a claim, never a fallback qualification).
 */
export function parseDeviceIdentification(
  raw: unknown,
  ownHidKeys: Iterable<string>,
): ParsedDeviceIdentification {
  if (raw === undefined || raw === null) {
    return { declared: false, valid: false, scheme: null, claims: {}, errors: [] }
  }
  const errors: string[] = []
  const fail = (): ParsedDeviceIdentification => ({
    declared: true, valid: false, scheme: null, claims: {}, errors,
  })
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('identification 必须是对象')
    return fail()
  }
  const input = raw as DeviceIdentificationInput
  let scheme: string | null = null
  if (typeof input.scheme !== 'string' || !IDENTITY_SCHEME_PATTERN.test(input.scheme)) {
    errors.push('identification.scheme 不是合法的小写命名空间')
  } else {
    scheme = input.scheme
  }
  if (typeof input.claims !== 'object' || input.claims === null || Array.isArray(input.claims)) {
    errors.push('identification.claims 必须是对象')
    return fail()
  }
  const own = new Set<string>()
  for (const key of ownHidKeys) {
    const canonical = normalizeHidKeyText(key)
    if (canonical) own.add(canonical)
  }
  const claims: Record<string, string[]> = {}
  const rawClaims = input.claims as Record<string, unknown>
  const entries = Object.entries(rawClaims)
  if (entries.length === 0) errors.push('identification.claims 不能为空')
  for (const [rawKey, rawToken] of entries) {
    const key = normalizeHidKeyText(rawKey)
    if (!key) { errors.push(`claims 的键无效：${rawKey}`); continue }
    if (!own.has(key)) { errors.push(`claims 键不在本模块 hidFilters 中：${key}`); continue }
    // A HID key may list one token (single-model module) or several tokens
    // (family module covering multiple models distinguished by their PSD).
    const rawList = Array.isArray(rawToken) ? rawToken : [rawToken]
    if (rawList.length === 0) { errors.push(`claims ${key} 的 token 列表不能为空`); continue }
    const tokens: string[] = []
    let bad = false
    for (const item of rawList) {
      if (typeof item !== 'string' || !IDENTITY_TOKEN_PATTERN.test(item)) {
        errors.push(`claims ${key} 的 token 不是规范小写字符串`)
        bad = true
        break
      }
      if (tokens.includes(item)) { errors.push(`claims ${key} 存在重复 token：${item}`); bad = true; break }
      tokens.push(item)
    }
    if (bad) continue
    if (claims[key] !== undefined) { errors.push(`claims 重复声明键：${key}`); continue }
    claims[key] = tokens
  }
  if (errors.length > 0 || scheme === null) return fail()
  return { declared: true, valid: true, scheme, claims, errors: [] }
}

export interface IdentityParticipant {
  id: string
  hidKeys: readonly string[]
  identification: ParsedDeviceIdentification
}

/** True if the two valid declarations guarantee this shared HID key is separable. */
export function isHidKeyDistinguishable(
  first: IdentityParticipant,
  second: IdentityParticipant,
  key: string,
): boolean {
  const a = first.identification
  const b = second.identification
  if (!a.valid || !b.valid || a.scheme === null || a.scheme !== b.scheme) return false
  const left = a.claims[key]
  const right = b.claims[key]
  if (!left || !right || left.length === 0 || right.length === 0) return false
  // Two participants are separable only if their declared token sets are disjoint:
  // a shared token would let the same physical unit match both modules.
  return !left.some((token) => right.includes(token))
}

/**
 * Shared HID keys still needing the legacy conflict error. Only a shared key
 * that both sides validly declare in the same scheme with different tokens is
 * resolved; equal, missing, invalid or cross-scheme declarations remain unsafe.
 */
export function unresolvedHidOverlap(
  first: IdentityParticipant,
  second: IdentityParticipant,
): string[] {
  const right = new Set(second.hidKeys)
  return [...new Set(first.hidKeys)].filter((key) => right.has(key) && !isHidKeyDistinguishable(first, second, key)).sort()
}

export interface CoordinationPolicyModule {
  id: string
  /** Canonical HID product keys from the manifest's hidFilters, deduplicated. */
  hidKeys: string[]
  /** Raw manifest identification (validated again by the module against its own manifest). */
  identification?: unknown
}

/** Data-only snapshot of enabled modules; carries no device-type or protocol rules. */
export interface CoordinationPolicy {
  version: typeof COORDINATION_VERSION
  generation: number
  modules: CoordinationPolicyModule[]
}

/**
 * Strictly parse a policy document. Unknown versions, malformed keys or
 * incomplete entries invalidate the whole document (callers then assume competition).
 */
export function parseCoordinationPolicy(raw: unknown): CoordinationPolicy | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const input = raw as Record<string, unknown>
  if (input.version !== COORDINATION_VERSION) return null
  if (typeof input.generation !== 'number' || !Number.isSafeInteger(input.generation) || input.generation < 0) return null
  if (!Array.isArray(input.modules)) return null
  const modules: CoordinationPolicyModule[] = []
  const ids = new Set<string>()
  for (const item of input.modules) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null
    const entry = item as Record<string, unknown>
    if (typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id)) return null
    if (!Array.isArray(entry.hidKeys)) return null
    const hidKeys: string[] = []
    for (const key of entry.hidKeys) {
      const canonical = normalizeHidKeyText(key)
      if (canonical === null || canonical !== key || hidKeys.includes(key)) return null
      hidKeys.push(key)
    }
    const module: CoordinationPolicyModule = { id: entry.id, hidKeys }
    if (entry.identification !== undefined) module.identification = entry.identification
    modules.push(module)
    ids.add(entry.id)
  }
  return { version: COORDINATION_VERSION, generation: input.generation, modules }
}

/** True only when the enabled set contains this module and no other module shares the HID key. */
export function isSoleEnabledModuleForHidKey(
  policy: CoordinationPolicy,
  moduleId: string,
  hidKey: string,
): boolean {
  const sharing = policy.modules.filter((module) => module.hidKeys.includes(hidKey))
  return sharing.length === 1 && sharing[0].id === moduleId
}

/** True if the policy's snapshot of this module matches the manifest it is running with. */
export function policyMatchesManifestModule(
  policy: CoordinationPolicy,
  manifest: CoordinationPolicyModule,
): boolean {
  const entry = policy.modules.find((module) => module.id === manifest.id)
  if (!entry) return false
  if (entry.hidKeys.length !== manifest.hidKeys.length
    || entry.hidKeys.some((key, index) => key !== manifest.hidKeys[index])) return false
  // JSON object key order is not semantic: compare a canonical representation.
  return canonicalIdentity(entry.identification ?? null) === canonicalIdentity(manifest.identification ?? null)
}

/** Stable structural encoding for policy snapshots (object keys sorted at every depth). */
function canonicalIdentity(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined'
  if (Array.isArray(value)) return '[' + value.map(canonicalIdentity).join(',') + ']'
  const object = value as Record<string, unknown>
  return '{' + Object.keys(object).sort().map((key) => JSON.stringify(key) + ':' + canonicalIdentity(object[key])).join(',') + '}'
}
