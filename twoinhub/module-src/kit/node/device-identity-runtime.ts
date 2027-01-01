/**
 * Device-kind-neutral Node runtime for self-described device identification.
 *
 * It owns coordination policy validation, interface leases, negative caching,
 * revocation and single-flight probing. Protocol knowledge lives only in the
 * supplied adapter (read-only observe + decode claim token). A future mouse or
 * other HID module reuses this class with its own adapter and manifest claims.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  COORDINATION_ENV_DIR,
  COORDINATION_ENV_MODULE,
  COORDINATION_LEASES_DIR,
  COORDINATION_POLICY_FILE,
  LEASE_RENEW_MS,
  LEASE_TTL_MS,
  MISMATCH_BACKOFF_MS,
  UNKNOWN_BACKOFF_BASE_MS,
  UNKNOWN_BACKOFF_MAX_MS,
  isSoleEnabledModuleForHidKey,
  normalizeHidKeyText,
  parseCoordinationPolicy,
  parseDeviceIdentification,
  policyMatchesManifestModule,
  type CoordinationPolicy,
  type CoordinationPolicyModule,
  type ParsedDeviceIdentification,
} from '../shared/device-identity'

export interface IdentityInterfaceLike { path: string }
export interface IdentityConnectionLike { close(): void }

/** What an adapter observed. `observed: null` means unknown, never a mismatch. */
export interface IdentityObservation {
  observed: string | null
  /** Machine-readable reason when observed is null (e.g. no-reply, bad-frame). */
  reason?: string
  /** Bounded raw reply for in-memory diagnostics only. */
  rawHex?: string
  detail?: Record<string, unknown>
}

export interface IdentityAdapter<TInterface extends IdentityInterfaceLike, TConnection extends IdentityConnectionLike> {
  /** Opaque scheme this adapter implements; must equal the manifest declaration's scheme. */
  readonly scheme: string
  /** Decode one manifest claim token for this HID key. Return an error message or null when valid. */
  validateClaim(token: string, hidKey: string): string | null
  /** Read-only observation using a freshly opened temporary connection. Must never mutate device state. */
  observe(
    connection: TConnection,
    input: { iface: TInterface; hidKey: string; channel?: string; token: string },
  ): Promise<IdentityObservation>
}

export interface IdentityCandidate<TInterface extends IdentityInterfaceLike> {
  iface: TInterface
  /** Canonical HID product key this candidate would claim. */
  hidKey: string
  /** Opaque adapter channel hint, e.g. wired / wireless. */
  channel?: string
  /** Owner-visible connection signature; a change forces re-verification. */
  fingerprint: string
}

export type IdentityVerification = 'verified' | 'fallback' | 'manual-unverified'
export interface IdentityClaim {
  path: string
  moduleId: string
  hidKey: string
  scheme: string
  fingerprint: string
  expected: string
  observed: string
  verification: IdentityVerification
  reason: string
  policyGeneration: number | null
  claimedAt: number
}

export type IdentityRejectionCode =
  | 'configuration-error'
  | 'policy-unavailable'
  | 'coordination-unavailable'
  | 'lease-busy'
  | 'open-failed'
  | 'mismatch'
  | 'unknown-no-fallback'
  | 'negative-cache'
  | 'in-flight'
  | 'disposed'

export type IdentityEvaluation<TConnection extends IdentityConnectionLike> =
  | { status: 'claimed'; claim: IdentityClaim; connection: TConnection }
  | { status: 'existing'; claim: IdentityClaim }
  | {
      status: 'rejected'
      path: string
      hidKey: string
      code: IdentityRejectionCode
      reason: string
      expected?: string | null
      observed?: string | null
      cached?: boolean
      retryAt?: number
    }

export interface DeviceIdentityDiagnostic {
  path: string
  hidKey: string
  at: number
  outcome: 'verified' | 'fallback' | 'rejected' | 'existing'
  code?: IdentityRejectionCode
  reason?: string
  expected?: string | null
  observed?: string | null
  detail?: Record<string, unknown>
  policyGeneration?: number | null
  coordination?: 'lease' | 'policy+lease' | 'manual-unprotected' | 'unavailable'
  lease?: { held: boolean; expiresAt?: number }
}

export interface DeviceIdentityCoordinatorOptions<
  TInterface extends IdentityInterfaceLike,
  TConnection extends IdentityConnectionLike,
> {
  moduleId: string
  /** Raw module.json identification for this module (same manifest as its process). */
  identification: unknown
  /** Canonical HID keys from this module's own hidFilters. */
  ownHidKeys: readonly string[]
  adapter: IdentityAdapter<TInterface, TConnection>
  /** Defaults to TWOINHUB_DEVICE_COORDINATION_DIR; absent in a hand-started host = manual unprotected. */
  directory?: string | null
  open: (iface: TInterface) => Promise<TConnection> | TConnection
  onRevoked?: (claim: IdentityClaim, reason: string) => void
  log?: (message: string) => void
  now?: () => number
  randomToken?: () => string
  leaseTtlMs?: number
  renewMs?: number
  mismatchBackoffMs?: number
  unknownBackoffBaseMs?: number
  unknownBackoffMaxMs?: number
}

export interface LeaseRecord { version: 1; token: string; pid: number; moduleId: string; expiresAt: number }

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function processEnv(): Record<string, string | undefined> {
  const runtimeProcess = Reflect.get(globalThis, 'process') as { env?: Record<string, string | undefined>; pid?: number } | undefined
  return runtimeProcess?.env ?? {}
}

function currentPid(): number {
  return (Reflect.get(globalThis, 'process') as { pid?: number } | undefined)?.pid ?? 0
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function apiErrorCode(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code
}

function interfaceHash(path: string): string {
  return createHash('sha256').update(path.toLowerCase()).digest('hex')
}

export class DeviceIdentityCoordinator<
  TInterface extends IdentityInterfaceLike,
  TConnection extends IdentityConnectionLike,
> {
  private readonly moduleId: string
  private readonly adapter: IdentityAdapter<TInterface, TConnection>
  private readonly open: (iface: TInterface) => Promise<TConnection> | TConnection
  private readonly onRevoked?: (claim: IdentityClaim, reason: string) => void
  private readonly log: (message: string) => void
  private readonly now: () => number
  private readonly randomToken: () => string
  private readonly leaseTtlMs: number
  private readonly renewMs: number
  private readonly mismatchBackoffMs: number
  private readonly unknownBaseMs: number
  private readonly unknownMaxMs: number
  private readonly ownManifest: CoordinationPolicyModule
  private readonly identification: ParsedDeviceIdentification
  private readonly ownHidKeys: string[]
  private readonly directory: string | null
  private readonly coordinationBroken: boolean
  private readonly manual: boolean
  private readonly claims = new Map<string, { claim: IdentityClaim; connection: TConnection }>()
  private readonly leases = new Map<string, { token: string; file: string; expiresAt: number }>()
  private presentPaths = new Set<string>()
  /** next renewal due in the injected/business clock for the current leases */
  private readonly negative = new Map<string, { code: 'mismatch' | 'unknown'; until: number; failures: number }>()
  private readonly negativeDetail = new Map<string, Record<string, unknown>>()
  private readonly inFlight = new Map<string, Promise<IdentityEvaluation<TConnection>>>()

  private readonly diagnostics = new Map<string, DeviceIdentityDiagnostic>()
  private readonly renewing = new Set<string>()
  private readonly configErrors: string[] = []
  private renewTimer: ReturnType<typeof setInterval> | null = null
  private readonly renewTasks = new Set<Promise<void>>()
  private disposed = false
  private manualWarningLogged = false

  constructor(options: DeviceIdentityCoordinatorOptions<TInterface, TConnection>) {
    this.moduleId = options.moduleId
    this.adapter = options.adapter
    this.open = options.open
    this.onRevoked = options.onRevoked
    this.log = options.log ?? (() => {})
    this.now = options.now ?? (() => Date.now())
    this.randomToken = options.randomToken ?? (() => randomBytes(16).toString('hex'))
    this.leaseTtlMs = options.leaseTtlMs ?? LEASE_TTL_MS
    this.renewMs = options.renewMs ?? LEASE_RENEW_MS
    this.mismatchBackoffMs = options.mismatchBackoffMs ?? MISMATCH_BACKOFF_MS
    this.unknownBaseMs = options.unknownBackoffBaseMs ?? UNKNOWN_BACKOFF_BASE_MS
    this.unknownMaxMs = options.unknownBackoffMaxMs ?? UNKNOWN_BACKOFF_MAX_MS
    this.ownHidKeys = [...new Set(options.ownHidKeys.map((k) => normalizeHidKeyText(k)).filter((k): k is string => Boolean(k)))].sort()
    this.identification = parseDeviceIdentification(options.identification, this.ownHidKeys)
    this.ownManifest = { id: this.moduleId, hidKeys: this.ownHidKeys, ...(options.identification !== undefined ? { identification: options.identification } : {}) }
    if (!this.identification.valid) {
      for (const message of this.identification.errors) this.configErrors.push(message)
    } else if (this.identification.scheme !== this.adapter.scheme) {
      this.configErrors.push(`identification.scheme ${this.identification.scheme} is not supported by adapter ${this.adapter.scheme}`)
    } else {
      for (const [key, tokens] of Object.entries(this.identification.claims)) {
        for (const token of tokens) {
          const error = this.adapter.validateClaim(token, key)
          if (error) this.configErrors.push(`claims ${key}: ${error}`)
        }
      }
    }
    const env = processEnv()
    const explicit = options.directory
    const envDir = env[COORDINATION_ENV_DIR]
    const envModule = env[COORDINATION_ENV_MODULE]
    if (explicit === null) {
      this.directory = null
      this.coordinationBroken = false
    } else if (typeof explicit === 'string' && explicit.trim()) {
      this.directory = explicit.trim()
      this.coordinationBroken = false
    } else if (typeof envDir === 'string' && envDir.trim()) {
      this.directory = envDir.trim()
      this.coordinationBroken = false
    } else {
      this.directory = null
      // A shell-started host always receives both variables. A missing directory
      // there means broken coordination, not permission for unprotected fallback.
      this.coordinationBroken = Boolean(envModule)
    }
    this.manual = this.directory === null && !this.coordinationBroken
    if (envModule && envModule !== this.moduleId) {
      this.configErrors.push(`coordination env names module ${envModule}, process is ${this.moduleId}`)
    }
  }

  get configurationErrors(): readonly string[] {
    return this.configErrors
  }

  get isManualUnprotected(): boolean {
    return this.manual
  }

  /** Contracts checked by formal tests and reusable diagnostics. */
  describeConfiguration(): { scheme: string | null; moduleId: string; declaredClaims: number; mode: 'manual-unprotected' | 'coordinated' | 'unavailable' } {
    return {
      scheme: this.identification.scheme,
      moduleId: this.moduleId,
      declaredClaims: Object.keys(this.identification.claims).length,
      mode: this.manual ? 'manual-unprotected' : this.coordinationBroken || this.directory === null ? 'unavailable' : 'coordinated',
    }
  }

  diagnosticsSnapshot(): DeviceIdentityDiagnostic[] {
    return [...this.diagnostics.values()].map((entry) => ({ ...entry, ...(entry.detail ? { detail: { ...entry.detail } } : {}), ...(entry.lease ? { lease: { ...entry.lease } } : {}) }))
  }

  private record(diagnostic: DeviceIdentityDiagnostic): void {
    this.diagnostics.set(diagnostic.path, diagnostic)
  }

  private reject(
    candidate: IdentityCandidate<TInterface>,
    code: IdentityRejectionCode,
    reason: string,
    extra: Partial<IdentityEvaluation<TConnection> & { status: 'rejected' }> = {},
    diagnostic: Partial<DeviceIdentityDiagnostic> = {},
  ): IdentityEvaluation<TConnection> {
    const at = this.now()
    const result = { status: 'rejected' as const, path: candidate.iface.path, hidKey: candidate.hidKey, code, reason, ...extra }
    this.record({
      path: candidate.iface.path, hidKey: candidate.hidKey, at, outcome: 'rejected', code, reason,
      coordination: this.manual ? 'manual-unprotected' : this.coordinationBroken || this.directory === null ? 'unavailable' : 'lease',
      ...(extra.expected !== undefined ? { expected: extra.expected } : {}),
      ...(extra.observed !== undefined ? { observed: extra.observed } : {}),
      ...diagnostic,
    })
    return result
  }

  /**
   * Evaluate one enumerated candidate. The caller keeps passing the same
   * candidate while it remains enumerated; an unchanged verified/fallback claim
   * returns `existing` without any HID traffic. A changed fingerprint revokes the
   * old claim first (caller must have closed its old device and called release).
   */
  async evaluate(
    candidate: IdentityCandidate<TInterface>,
    options: { force?: boolean } = {},
  ): Promise<IdentityEvaluation<TConnection>> {
    const path = candidate.iface.path
    const running = this.inFlight.get(path)
    if (running) {
      const prior = await running
      if (prior.status === 'claimed') return { status: 'existing', claim: prior.claim }
      if (prior.status === 'existing') return prior
      return { ...prior, code: prior.code === 'disposed' ? 'disposed' : 'in-flight', reason: prior.reason }
    }
    const priorClaim = this.claims.get(path)
    if (priorClaim && priorClaim.claim.fingerprint === candidate.fingerprint && priorClaim.claim.hidKey === candidate.hidKey) {
      const at = this.now()
      this.record({
        path, hidKey: candidate.hidKey, at, outcome: priorClaim.claim.verification === 'verified' ? 'existing' : 'existing',
        reason: 'claimed-reused', expected: priorClaim.claim.expected, observed: priorClaim.claim.observed,
        coordination: this.manual ? 'manual-unprotected' : priorClaim.claim.verification === 'fallback' ? 'policy+lease' : 'lease',
        policyGeneration: priorClaim.claim.policyGeneration,
        lease: priorClaim.claim.verification === 'manual-unverified' ? { held: false } : { held: true, expiresAt: this.leases.get(path)?.expiresAt },
      })
      return { status: 'existing', claim: priorClaim.claim }
    }
    if (priorClaim) {
      // The interface's owner-visible signature changed (e.g. reconnect). Revoke
      // the stale claim first so the owner closes its old connection and the old
      // lease is released before a fresh probe.
      await this.revoke(path, 'identity-signature-changed')
    }
    this.presentPaths.add(path)
    const started = this.evaluateFresh(candidate, Boolean(options.force)).finally(() => { this.inFlight.delete(path) })
    this.inFlight.set(path, started)
    return started
  }

  private async evaluateFresh(candidate: IdentityCandidate<TInterface>, force: boolean): Promise<IdentityEvaluation<TConnection>> {
    const path = candidate.iface.path
    const hidKey = candidate.hidKey
    if (this.disposed) return this.reject(candidate, 'disposed', 'coordinator-disposed')
    const baseDiag: Partial<DeviceIdentityDiagnostic> = { policyGeneration: null }
    if (this.configErrors.length > 0 || !this.identification.valid) {
      const reason = this.configErrors.join('; ') || 'identification-not-configured'
      // Log configuration errors once per coordinator, not on every 2 s poll.
      const key = 'config-error-log'
      if (!this.diagnostics.has(key)) {
        this.record({ path: key, hidKey: '', at: this.now(), outcome: 'rejected', code: 'configuration-error', reason })
        this.log(`identity configuration error (${this.moduleId}): ${reason}`)
      }
      return this.reject(candidate, 'configuration-error', reason, { expected: null, observed: null }, baseDiag)
    }
    const expectedTokens = this.identification.claims[hidKey]
    if (!Array.isArray(expectedTokens) || expectedTokens.length === 0) {
      return this.reject(candidate, 'configuration-error', `no-claim-for-${hidKey}`, { expected: null, observed: null }, baseDiag)
    }
    // Diagnostic string: the single declared token for one-model modules, or the
    // declared token set for a family module. Verification matches the set.
    const expected = expectedTokens.length === 1 ? expectedTokens[0] : expectedTokens.join(',')
    const ownKey = normalizeHidKeyText(hidKey)
    if (!ownKey || !this.ownHidKeys.includes(ownKey)) {
      return this.reject(candidate, 'configuration-error', 'hid-key-not-in-own-filters', { expected, observed: null }, baseDiag)
    }
    if (this.coordinationBroken) {
      return this.reject(candidate, 'coordination-unavailable', 'coordination-environment-incomplete-or-mismatched', { expected, observed: null }, { ...baseDiag, coordination: 'unavailable' })
    }
    if (this.manual && !this.manualWarningLogged) {
      this.manualWarningLogged = true
      this.log('Single-process manual mode: no cross-process coordination lease/policy protection for this host.')
    }
    const negative = this.negative.get(path)
    if (!force && negative) {
      if (negative.until > this.now()) {
        return this.reject(candidate, 'negative-cache', `${negative.code}-backoff`, { expected, observed: null, cached: true, retryAt: negative.until }, { ...baseDiag, ...(this.negativeDetail.get(path) ? { detail: this.negativeDetail.get(path) } : {}) })
      }
    }
    let lease: { token: string } | null = null
    if (this.directory !== null) {
      const acquired = await this.acquireLease(path)
      if (!acquired.ok) {
        return this.reject(candidate, acquired.busy ? 'lease-busy' : 'coordination-unavailable', acquired.reason, { expected, observed: null }, { ...baseDiag, coordination: acquired.busy ? 'lease' : 'unavailable' })
      }
      lease = { token: acquired.token }
      if (this.disposed) { await this.releaseLease(path, acquired.token); return this.reject(candidate, 'disposed', 'coordinator-disposed', { expected, observed: null }, baseDiag) }
    }
    let connection: TConnection | null = null
    const leaseHeld = (): Partial<DeviceIdentityDiagnostic> => lease ? { lease: { held: true, expiresAt: this.now() + this.leaseTtlMs } } : {}
    const giveUpLease = async (): Promise<void> => {
      if (lease) {
        const token = lease.token
        lease = null
        this.leases.delete(path)
        await this.releaseLease(path, token)
      }
    }
    try {
      try {
        connection = await this.open(candidate.iface)
      } catch (error) {
        await giveUpLease()
        return this.reject(candidate, 'open-failed', errorText(error), { expected, observed: null }, { ...baseDiag, ...(lease ? leaseHeld() : {}) })
      }
      if (this.disposed) { connection.close(); await giveUpLease(); return this.reject(candidate, 'disposed', 'coordinator-disposed', { expected, observed: null }, baseDiag) }
      let observation: IdentityObservation
      try {
        observation = await this.adapter.observe(connection, { iface: candidate.iface, hidKey, channel: candidate.channel, token: expectedTokens[0] })
      } catch (error) {
        observation = { observed: null, reason: 'adapter-exception', detail: { message: errorText(error) } }
      }
      if (this.disposed) {
        connection.close(); connection = null; await giveUpLease()
        return this.reject(candidate, 'disposed', 'coordinator-disposed', { expected, observed: null }, baseDiag)
      }
      const meta: Partial<DeviceIdentityDiagnostic> = {
        ...baseDiag,
        ...(observation.rawHex ? { detail: { rawHex: observation.rawHex, ...(observation.detail ?? {}) } } : observation.detail ? { detail: observation.detail } : {}),
        ...leaseHeld(),
      }
      if (observation.observed !== null) {
        if (!expectedTokens.includes(observation.observed)) {
          connection.close(); connection = null
          await giveUpLease()
          this.setNegative(path, 'mismatch', 1, expected, observation)
          return this.reject(candidate, 'mismatch', 'identity-mismatch', { expected, observed: observation.observed }, { ...meta, lease: { held: false } })
        }
        // Verified: hand the already-open connection to the owner together with the lease.
        if (lease) {
          this.leases.set(path, { token: lease.token, file: this.leaseFile(path), expiresAt: this.now() + this.leaseTtlMs })
          lease = null
        }
        const claim: IdentityClaim = {
          path, moduleId: this.moduleId, hidKey: ownKey, scheme: this.adapter.scheme, fingerprint: candidate.fingerprint,
          expected: observation.observed, observed: observation.observed, verification: 'verified', reason: 'identity-matched',
          policyGeneration: null, claimedAt: this.now(),
        }
        this.claims.set(path, { claim, connection })
        this.negative.delete(path)
        this.negativeDetail.delete(path)
        this.ensureRenewTimer()
        this.record({
          path, hidKey, at: this.now(), outcome: 'verified', reason: 'identity-matched', expected, observed: observation.observed,
          coordination: this.manual ? 'manual-unprotected' : 'lease',
          ...(this.manual ? {} : { lease: { held: true, expiresAt: this.now() + this.leaseTtlMs } }),
          policyGeneration: null, ...(meta.detail ? { detail: meta.detail } : {}),
        })
        this.log(`identity verified: ${this.moduleId} ${ownKey} ${candidate.channel ?? ''} -> ${observation.observed}${this.manual ? ' (manual, no lease)' : ''}`)
        return { status: 'claimed', claim, connection }
      }
      // Unknown: the probe connection was used only for identification. Close it
      // before the qualification decision and, if accepted, open a fresh owner connection.
      connection.close(); connection = null
      const unknownReason = observation.reason ?? 'unknown'
      let verification: 'fallback' | 'manual-unverified' | null = null
      let policyGeneration: number | null = null
      if (this.manual) {
        verification = 'manual-unverified'
      } else {
        const policy = await this.readPolicy()
        if (policy !== null && policyMatchesManifestModule(policy, this.ownManifest) && isSoleEnabledModuleForHidKey(policy, this.moduleId, ownKey)) {
          verification = 'fallback'
          policyGeneration = policy.generation
        }
      }
      if (verification === null) {
        await giveUpLease()
        // Streaks are tied to a present interface. prune(activePaths) preserves
        // entries seen in its latest poll and clears vanished ones; cache expiry
        // between polls never resets the count.
        const present = this.presentPaths.has(path)
        const count = (present ? (this.negative.get(path)?.failures ?? 0) : 0) + 1
        this.setNegative(path, 'unknown', count, expected, observation)
        return this.reject(candidate, 'unknown-no-fallback', `unverified:${unknownReason}:not-qualified-or-policy-invalid`, { expected, observed: null }, { ...meta, lease: { held: false } })
      }
      if (!this.manual && this.disposed) { await giveUpLease(); return this.reject(candidate, 'disposed', 'coordinator-disposed', { expected, observed: null }, baseDiag) }
      // Keep the probe lease (if any) across the short owner-open step so no rival
      // can acquire the interface between the unknown observation and fallback.
      try {
        connection = await this.open(candidate.iface)
      } catch (error) {
        await giveUpLease()
        return this.reject(candidate, 'open-failed', `fallback-open-failed:${errorText(error)}`, { expected, observed: null }, { ...meta, ...(this.manual ? { coordination: 'manual-unprotected' } : {}) })
      }
      if (lease) {
        this.leases.set(path, { token: lease.token, file: this.leaseFile(path), expiresAt: this.now() + this.leaseTtlMs })
        lease = null
      }
      const claim: IdentityClaim = {
        path, moduleId: this.moduleId, hidKey: ownKey, scheme: this.adapter.scheme, fingerprint: candidate.fingerprint,
        expected: expectedTokens.length === 1 ? expectedTokens[0] : expectedTokens.join(','), observed: observation.observed ?? '', verification, reason: `${verification === 'fallback' ? 'sole-enabled-module' : 'manual-single-process'}-unverified:${unknownReason}`,
        policyGeneration, claimedAt: this.now(),
      }
      this.claims.set(path, { claim, connection })
      // Do not reset a prior unknown streak here: a fallback owner exists now, so
      // count the next qualification failure as another failure, not a fresh one.
      void observation
      if (!this.manual) this.ensureRenewTimer()
      this.record({
        path, hidKey, at: this.now(), outcome: 'fallback', reason: claim.reason, expected, observed: null,
        coordination: this.manual ? 'manual-unprotected' : 'policy+lease', policyGeneration,
        ...(this.manual ? {} : { lease: { held: true, expiresAt: this.now() + this.leaseTtlMs } }),
        ...(meta.detail ? { detail: meta.detail } : {}),
      })
      this.log(`identity unknown (${unknownReason}); ${this.manual ? 'single-process unprotected' : 'sole enabled module'} fallback: ${this.moduleId} ${ownKey}`)
      return { status: 'claimed', claim, connection }
    } catch (error) {
      if (connection) { try { connection.close() } catch { /* best effort */ } }
      await giveUpLease().catch(() => {})
      return this.reject(candidate, 'open-failed', `identity-probe-error:${errorText(error)}`, { expected, observed: null }, baseDiag)
    }
  }

  /**
   * Remember the latest failure. Expiry only permits another probe: it never
   * erases the consecutive failure count, so unknown probes escalate 2s→4s→…30s.
   */
  private setNegative(path: string, code: 'mismatch' | 'unknown', failures: number, expected?: string, observation?: IdentityObservation): void {
    const backoff = code === 'mismatch'
      ? this.mismatchBackoffMs
      : Math.min(this.unknownMaxMs, this.unknownBaseMs * 2 ** Math.min(Math.max(failures, 1) - 1, 16))
    this.negative.set(path, { code, until: this.now() + backoff, failures })
    if (observation) {
      const previous = this.negativeDetail.get(path)
      // Never retain more than one bounded last-read diagnostic, in memory only.
      this.negativeDetail.set(path, { ...(previous ?? {}), expected: expected ?? null, observed: null, reason: observation.reason ?? code, ...(observation.rawHex ? { rawHex: observation.rawHex } : {}) })
    }
  }


  private leaseFile(path: string): string {
    return join(this.directory as string, COORDINATION_LEASES_DIR, `${interfaceHash(path)}.json`)
  }

  private async withLeaseLock<T>(path: string, task: () => Promise<T>): Promise<T> {
    const dir = join(this.directory as string, COORDINATION_LEASES_DIR)
    await mkdir(dir, { recursive: true })
    const lock = join(dir, `.${interfaceHash(path)}.lock`)
    // Lock staleness is about real elapsed time in the filesystem, independent of
    // any injected business clock used for lease expiry and backoff.
    const start = Date.now()
    let acquired = false
    for (let attempt = 0; attempt < 140; attempt++) {
      try {
        await mkdir(lock)
        acquired = true
        break
      } catch (error) {
        if (apiErrorCode(error) !== 'EEXIST') throw error
        try {
          const info = await stat(lock)
          // Critical sections are a few file writes; a crashed participant's lock is recoverable.
          if (Date.now() - info.mtimeMs > 2000) await rm(lock, { recursive: true, force: true })
        } catch { /* retry */ }
        if (Date.now() - start > 4000) throw new Error('coordination lock timeout')
        await delay(12)
      }
    }
    if (!acquired) throw new Error('coordination lock unavailable')
    try { return await task() } finally { await rm(lock, { recursive: true, force: true }).catch(() => {}) }
  }

  private async readLease(file: string): Promise<Partial<LeaseRecord> | null> {
    try { return JSON.parse(await readFile(file, 'utf8')) as Partial<LeaseRecord> } catch { return null }
  }

  private async writeLeaseFile(file: string, record: LeaseRecord): Promise<void> {
    const temp = `${file}.${this.randomToken()}.tmp`
    await writeFile(temp, JSON.stringify(record), 'utf8')
    try { await rename(temp, file) } catch (error) { await unlink(temp).catch(() => {}); throw error }
  }

  private async acquireLease(path: string): Promise<{ ok: true; token: string } | { ok: false; busy: boolean; reason: string }> {
    if (this.directory === null) return { ok: true, token: '' }
    try {
      return await this.withLeaseLock(path, async () => {
        const file = this.leaseFile(path)
        const existing = await this.readLease(file)
        const now = this.now()
        if (existing && typeof existing.token === 'string' && typeof existing.expiresAt === 'number' && existing.expiresAt > now) {
          const own = this.leases.get(path)
          if (own && own.token === existing.token) return { ok: true as const, token: own.token }
          return { ok: false as const, busy: true, reason: `interface-leased-by-${typeof existing.moduleId === 'string' ? existing.moduleId : 'other'}` }
        }
        const token = this.randomToken()
        const record: LeaseRecord = { version: 1, token, pid: currentPid(), moduleId: this.moduleId, expiresAt: now + this.leaseTtlMs }
        // Under the per-interface lock, replacing an expired/malformed file is an exclusive acquisition.
        await this.writeLeaseFile(file, record)
        return { ok: true as const, token }
      })
    } catch (error) {
      return { ok: false, busy: false, reason: `lease-write-failed:${errorText(error)}` }
    }
  }

  private async releaseLease(path: string, token: string): Promise<void> {
    if (this.directory === null || !token) return
    const own = this.leases.get(path)
    if (own && own.token === token) this.leases.delete(path)
    try {
      await this.withLeaseLock(path, async () => {
        const file = this.leaseFile(path)
        const existing = await this.readLease(file)
        if (existing && existing.token === token) await unlink(file).catch(() => {})
      })
    } catch { /* cannot safely mutate; expiry cleans up */ }
  }

  /** Renew every held lease. Any loss of ownership revokes the claim and closes its connection. */
  private async renewAll(): Promise<void> {
    if (this.disposed) return
    for (const [path, held] of [...this.leases.entries()]) {
      if (this.renewing.has(path) || this.directory === null) continue

      this.renewing.add(path)
      const task = (async () => {
      try {
        const ok = await this.withLeaseLock(path, async () => {
          const file = held.file
          const existing = await this.readLease(file)
          if (!existing || existing.token !== held.token || existing.moduleId !== this.moduleId) return false
          const now = this.now()
          if (typeof existing.expiresAt !== 'number' || existing.expiresAt <= now) return false
          try {
            await this.writeLeaseFile(file, { version: 1, token: held.token, pid: currentPid(), moduleId: this.moduleId, expiresAt: now + this.leaseTtlMs })
          } catch { return false }
          held.expiresAt = now + this.leaseTtlMs
          return true
        })
        if (!ok) await this.revoke(path, 'lease-renewal-failed')
      } catch (error) {
        await this.revoke(path, `lease-renewal-failed:${errorText(error)}`)
      } finally {
        this.renewing.delete(path)
      }
      })()
      this.renewTasks.add(task)
      try { await task } finally { this.renewTasks.delete(task) }
    }
  }

  private ensureRenewTimer(): void {
    if (this.renewTimer || this.disposed || this.directory === null) return
    this.renewTimer = setInterval(() => { void this.renewAll() }, this.renewMs)
    ;(this.renewTimer as unknown as { unref?: () => void }).unref?.()
  }

  private async revoke(path: string, reason: string): Promise<void> {
    const entry = this.claims.get(path)
    if (!entry) return
    const { claim } = entry
    if (this.disposed || (claim.verification === 'verified' && reason.startsWith('policy'))) return
    this.claims.delete(path)
    const held = this.leases.get(path)
    if (held) this.leases.delete(path)
    // Stop HID traffic before any async filesystem work. The runtime owns this
    // connection and closes it even if the owner's revocation callback fails.
    try { entry.connection.close() } catch { /* keep revoking */ }
    if (held) await this.releaseLease(path, held.token)
    if (reason !== 'identity-signature-changed') {
      // A lost fallback must back off before it can attempt an unprotected read again.
      const failures = (this.negative.get(path)?.failures ?? 0) + 1
      this.setNegative(path, 'unknown', failures, claim.expected)
    }
    if (claim.verification !== 'manual-unverified') {
      this.record({ path, hidKey: claim.hidKey, at: this.now(), outcome: 'rejected', code: 'unknown-no-fallback', reason: `revoked:${reason}`, expected: claim.expected, observed: null, policyGeneration: claim.policyGeneration, coordination: claim.verification === 'fallback' ? 'policy+lease' : 'lease', lease: { held: false } })
    }
    this.log(`identity claim revoked (${reason}): ${this.moduleId} ${claim.hidKey}`)
    try { this.onRevoked?.(claim, reason) } catch { /* owner cleanup must still close */ }
  }

  private async readPolicy(): Promise<CoordinationPolicy | null> {
    if (this.directory === null) return null
    try {
      return parseCoordinationPolicy(JSON.parse(await readFile(join(this.directory, COORDINATION_POLICY_FILE), 'utf8')) as unknown)
    } catch { return null }
  }

  /** Recheck fallback qualification on every poll; verified claims never revoke because of policy. */
  private async reviewFallbacks(): Promise<void> {
    const policy = await this.readPolicy()
    for (const [path, entry] of [...this.claims.entries()]) {
      if (entry.claim.verification !== 'fallback') continue
      const qualifies = policy !== null && policyMatchesManifestModule(policy, this.ownManifest) && isSoleEnabledModuleForHidKey(policy, this.moduleId, entry.claim.hidKey)
      if (!qualifies) await this.revoke(path, policy === null ? 'policy-unavailable' : 'policy-competition-or-stale')
    }
  }

  /**
   * Re-check policy-backed claims. G5Host calls this each poll cycle even when
   * enumeration is unchanged, so lost fallback eligibility releases interface
   * and device without waiting for the next probe.
   */
  async maintain(): Promise<void> {
    if (this.disposed || this.directory === null) return
    // Re-check recent failures only for interfaces that vanished from a claim-free
    // state; a present owner is maintained via its valid lease/policy.
    // A lease expiring at the current business-clock instant is due whether or
    // not real wall time happened to cross an interval boundary; this is also
    // required for deterministic injected-clock hosts/tests.
    if ([...this.leases.values()].some((held) => held.expiresAt <= this.now())) await this.renewAll()
    await this.reviewFallbacks()
  }

  /** Owner removed a device: drop the runtime claim and its lease (owner closed the connection).
   * `close` is for a caller that has not yet taken ownership of a claimed connection. */
  async release(path: string, options: { close?: boolean } = {}): Promise<void> {
    const entry = this.claims.get(path)
    this.claims.delete(path)
    if (options.close && entry) { try { entry.connection.close() } catch { /* best effort */ } }
    this.negative.delete(path)
    this.presentPaths.delete(path)
    const held = this.leases.get(path)
    if (held) await this.releaseLease(path, held.token)
    if (this.leases.size === 0 && this.renewTimer) { clearInterval(this.renewTimer); this.renewTimer = null }
  }

  /** Forget negative caches and diagnostics for interfaces that vanished. Claims are released by their owner after closing. */
  prune(activePaths: Iterable<string>): void {
    const active = new Set(activePaths)
    this.presentPaths = new Set(active)
    // Absence (not merely elapsed backoff time) clears a failure streak.
    for (const path of [...this.negative.keys()]) if (!active.has(path)) { this.negative.delete(path); this.negativeDetail.delete(path) }
    // Claims/leases are intentionally NOT dropped here: owner cleanup is
    // explicit. A vanished device is also not renewed on behalf of a ghost.
    if (this.disposed) return
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (this.renewTimer) { clearInterval(this.renewTimer); this.renewTimer = null }
    // Let in-flight probes observe the disposed flag; they close and release themselves.
    await Promise.allSettled([...this.inFlight.values()])
    await Promise.allSettled([...this.renewTasks])
    for (const [path, entry] of [...this.claims.entries()]) {
      this.claims.delete(path)
      if (entry.connection) { try { entry.connection.close() } catch { /* best effort */ } }
    }
    await Promise.all([...this.leases.entries()].map(([path, held]) => this.releaseLease(path, held.token)))
    this.leases.clear()
    this.presentPaths.clear()
  }
}
