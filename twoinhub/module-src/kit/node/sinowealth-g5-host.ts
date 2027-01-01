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
import {
  BLACK,
  parseRgb,
  rgbToHex,
  type Rgb,
} from '../shared/color'
import { GifPlayer, type GifConfig } from './gif-player'
import { InputHooks } from './input-hooks'
import type { FrameProducer } from './stream-sink'
import { StreamSink } from './stream-sink'
import { MusicEngine, buildMusicKeys, type MusicConfig } from './music-engine'
import { findMusicPattern } from './music-patterns'
import type { HidInterfaceInfo } from './hid-native'
import { normalizeHidKey } from '../shared/device-identity'
import { createG5IdentityAdapter } from './sinowealth-g5-identity'
import {
  DeviceIdentityCoordinator,
  type IdentityAdapter,
  type IdentityCandidate,
  type IdentityClaim,
} from './device-identity-runtime'
import { parsePsd } from './sinowealth-g5-protocol'
import {
  G5Device,
  normalizeG5ModelIds,
  type G5Diagnostics,
  type G5Model,
  type StripBaseEffect,
  type StripLightingSettings,
} from './sinowealth-g5-device'
import {
  asObject,
  buildMacroTable,
  buildResetSlots,
  buildSlotCodes,
  decodeTable,
  tryMacroSlot,
  type Json,
} from './sinowealth-g5-keymap'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function str(root: Json, name: string): string | null {
  const value = root[name]
  return typeof value === 'string' ? value : null
}
function int(root: Json, name: string, fallback: number): number {
  const value = root[name]
  return typeof value === 'number' && Number.isInteger(value) ? value : fallback
}
function dbl(root: Json, name: string, fallback: number): number {
  const value = root[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}
function bool(root: Json, name: string, fallback: boolean): boolean {
  const value = root[name]
  return typeof value === 'boolean' ? value : fallback
}
function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

const LAYER_NAMES = ['默认', 'FN1', 'FN2', 'Tap'] as const

/** The module's own manifest: owner of the claims and HID keys; never read from model PSD data. */
export interface G5HostManifest {
  id: string
  hidFilters: Array<{ vendorId: string; productId: string }>
  /** Raw manifest kind; the G5 host is only allowed to drive enabled keyboard modules. */
  kind?: string
  enabled?: boolean
  identification?: unknown
}
type HostIface = { path: string; [key: string]: unknown } & Partial<HidInterfaceInfo>
type HostConn = { close(): void }
export interface G5HostDependencies {
  /** Test seams only. Production defaults to native HID enumeration/open and the strict G5 adapter. */
  enumerate?: (vendorId: number) => HostIface[]
  open?: (iface: HostIface) => Promise<HostConn> | HostConn
  adapter?: IdentityAdapter<HostIface, HostConn>
  log?: (message: string) => void
  adapterOptions?: { layout?: { offset: number; length: 6 } | null; timing?: Record<string, number>; trace?: (line: string) => void }
  coordinatorOptions?: { directory?: string | null; now?: () => number; randomToken?: () => string; leaseTtlMs?: number; renewMs?: number; mismatchBackoffMs?: number; unknownBackoffBaseMs?: number; unknownBackoffMaxMs?: number }
}

export interface G5HostOptions {
  /** Single-model module: the only model this host can drive. */
  model?: G5Model
  /** Family module: several models distinguished only by the verified PSD token. */
  models?: G5Model[]
  emitEvent: (event: string, payload: Record<string, unknown>) => void
  log?: (message: string) => void
  /** Own raw manifest; absence is a configuration rejection, never a PSD-derived claim. */
  manifest?: G5HostManifest
  deps?: G5HostDependencies
}

/** Lowercase 12-hex PSD token, or null when the model carries no valid PSD. */
function modelPsdToken(model: G5Model): string | null {
  const bytes = parsePsd(model.psd ?? model.meta?.psd ?? null)
  if (!bytes) return null
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('')
}

export class G5Host {
  private readonly models: G5Model[]
  /** First model; kept for single-model modules and diagnostics. */
  private readonly model: G5Model
  private readonly modelByToken = new Map<string, G5Model>()
  private readonly emitEvent: (event: string, payload: Record<string, unknown>) => void
  private readonly log: (message: string) => void
  private readonly deps: G5HostDependencies
  private identity: DeviceIdentityCoordinator<HostIface, HostConn> | null = null
  /** Claim-gated device map. A device is inserted only after a successful runtime decision. */
  private readonly devices: G5Device[] = []
  private readonly hooks = new InputHooks()
  private readonly gif: GifPlayer
  private readonly music: MusicEngine
  private readonly stream: StreamSink<G5Device>
  private readonly producers: FrameProducer[]
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private probing: Promise<void> | null = null
  /** A forced refresh arrived while a poll was in flight. */
  private probeAgain = false
  private deviceSignature = ''
  private deviceBaselineReady = false
  private devicesChangedTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  /** Serializes state-changing commands so they never interleave HID writes. */
  private commandGate: Promise<void> = Promise.resolve()

  constructor(options: G5HostOptions) {
    const models = (options.models && options.models.length > 0
      ? options.models
      : options.model
        ? [options.model]
        : []
    ).map((model) => normalizeG5ModelIds(model))
    if (models.length === 0) throw new Error('G5Host requires a model or models')
    this.models = models
    this.model = models[0]
    for (const model of models) {
      const token = modelPsdToken(model)
      if (!token || this.modelByToken.has(token)) continue
      this.modelByToken.set(token, model)
    }
    this.emitEvent = options.emitEvent
    this.log = options.log ?? ((message) => console.warn(`[g5] ${message}`))
    this.deps = options.deps ?? {}
    const manifest = options.manifest
    if (manifest) {
      const ownHidKeys = [...new Set(manifest.hidFilters.map((filter) => normalizeHidKey(filter.vendorId, filter.productId)).filter((key): key is string => Boolean(key)))]
      const adapter = this.deps.adapter ?? createG5IdentityAdapter(this.deps.adapterOptions)
      // This host speaks only for an enabled keyboard module. A loose manifest cast
      // (e.g. another kind or a disabled module) is refused before any enumeration.
      // Only a manifest with its own matching HID keys and valid same-scheme claims
      // can reach the coordinator; kind alone never grants ownership.
      if (manifest.enabled !== true || manifest.kind !== 'keyboard') {
        this.log('G5 manifest must explicitly declare enabled:true and kind:"keyboard"; refusing to claim')
        this.identity = null
      } else {
        const openNative = async (iface: HostIface): Promise<HostConn> => {
          const native = await import('./hid-native') as typeof import('./hid-native')
          const info = iface as import('./hid-native').HidInterfaceInfo
          return new native.HidConnection(info, { read: info.inputReportLength > 0, write: info.outputReportLength > 0 || info.featureReportLength >= 512 }) as unknown as HostConn
        }
        this.identity = new DeviceIdentityCoordinator({
          moduleId: manifest.id,
          identification: manifest.identification,
          ownHidKeys,
          adapter: adapter as unknown as IdentityAdapter<HostIface, HostConn>,
          open: this.deps.open ?? openNative,
          ...(this.deps.coordinatorOptions ?? {}),
          onRevoked: (claim, reason) => this.revokeOwner(claim, reason),
        })
        // G5 identity is a security boundary: never use the generic runtime's
        // manual-unprotected legacy mode (which would accept unknown wireless).
        if (this.identity.isManualUnprotected) {
          this.log('G5 identity requires cross-process coordination; refusing manual-unprotected mode (no claim will be made)')
          this.identity = null
        }
      }
    } else {
      // An unmanifested host cannot validate claims; all candidates are rejected.
      this.identity = null
    }
    this.stream = new StreamSink<G5Device>(
      (deviceId) => this.findDevice(deviceId),
      (deviceId) => this.findDevice(deviceId)?.protocol.ledCount ?? 126,
    )
    this.gif = new GifPlayer((deviceId, frame) => this.stream.publish(deviceId, frame))
    this.music = new MusicEngine(
      (deviceId) => buildMusicKeys(this.findDevice(deviceId)?.model.keys ?? this.model.keys),
      (deviceId, frame) => this.stream.publish(deviceId, frame),
      (deviceId) => this.findDevice(deviceId)?.connection === 'wired',
      (deviceId) => this.findDevice(deviceId)?.protocol.lastFramePages ?? 1,
      (message) => this.log(message),
    )
    this.producers = [this.music, this.gif]
    this.hooks.onCaptured((name, down) => {
      this.emitEvent('input_event', { name, down })
    })
  }

  async start(): Promise<void> {
    if (this.disposed) return
    if (!this.identity) {
      // Missing/invalid manifest: fail closed even when a test provided enumeration.
      this.log('identity unavailable: module manifest missing; no HID device will be claimed')
      return
    }
    await this.refreshDevices(false)
    if (this.disposed) return
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.refreshDevices(false)
      }, 2000)
      this.pollTimer.unref?.()
    }
    this.stream.start()
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.devicesChangedTimer) {
      clearTimeout(this.devicesChangedTimer)
      this.devicesChangedTimer = null
    }
    await this.stopProducers()
    await this.stream.dispose()
    try { this.hooks.dispose() } catch { /* best-effort */ }
    // Close the owner first so gated commands stop immediately, then release the
    // runtime's leases/connections. Both steps are idempotent and always attempted.
    for (const device of this.devices.splice(0)) device.close()
    this.claimsView.clear()
    try { await this.identity?.dispose() } finally {
      for (const device of this.devices.splice(0)) device.close()
      this.claimsView.clear()
    }
  }

  private findDevice(deviceId: string | null | undefined): G5Device | null {
    // No preference means the legacy default (first live owner). An explicit
    // id that is unknown or was revoked must never fall through to another
    // owner: its late frame/GIF/music/status commands would hit the wrong HID.
    if (deviceId) return this.devices.find((device) => device.id.toLowerCase() === deviceId.toLowerCase()) ?? null
    return this.devices[0] ?? null
  }

  /** Owner removed by the runtime: close HID before emitting the changed list. */
  private revokeOwner(claim: IdentityClaim, reason: string): void {
    this.log('identity revoked (' + claim.moduleId + '): ' + reason)
    const view = this.claimsView.get(claim.path)
    if (view === claim) this.claimsView.delete(claim.path)
    let removedDeviceId: string | undefined
    for (let i = this.devices.length - 1; i >= 0; i--) {
      const device = this.devices[i]
      if (device.interfacePath !== claim.path) continue
      // Detach first so concurrent commands can no longer address it.
      this.devices.splice(i, 1)
      removedDeviceId = device.id
      device.close()
    }
    // A view-only or duplicate callback has no HID owner to quiesce. In particular,
    // never turn a missing removed id into a global stop of other live owners' pumps.
    if (!removedDeviceId) return
    // The owner callback is synchronous: stop scheduling HID immediately and
    // cancel output addressed to this device, leaving other owners untouched.
    this.cancelLiveOutput(removedDeviceId)
    this.scheduleDevicesChanged()
  }

  /** Test/diagnostic snapshot only; rawHex remains bounded and in-memory. */
  identityDiagnostics(): Record<string, unknown> {
    return {
      configuration: this.identity?.describeConfiguration() ?? { mode: 'unavailable' },
      lastObservations: this.identity?.diagnosticsSnapshot() ?? [],
      claimed: this.devices.map((device) => ({ id: device.id, connection: device.connection, verification: this.claimFor(device.interfacePath)?.verification ?? null })),
    }
  }

  private claimFor(path: string): IdentityClaim | null {
    // Coordinator claims are private state; keep a host-side view keyed by
    // interface path, only ever populated from returned claimed decisions.
    return this.claimsView.get(path) ?? null
  }
  private readonly claimsView = new Map<string, IdentityClaim>()

  /** Runtime-only native import; never loaded when a test injects enumeration/open. */
  private async loadNative(): Promise<typeof import('./hid-native')> {
    return await import('./hid-native') as typeof import('./hid-native')
  }

  /** Stop/cancel output addressed to a removed live device, without touching other owned devices. */
  private cancelLiveOutput(deviceId: string): void {
    if (!deviceId) return
    if (this.devices.length === 0) {
      // The last owner is gone; no remaining device can legitimately consume a pump or producer.
      this.stream.clear()
      void Promise.allSettled(this.producers.map((producer) => this.stopProducer(producer))).catch(() => {})
      return
    }
    // MusicEngine/GifPlayer each have one active target. Only stop a producer
    // when that target is the removed device; stopping it also clears its pump.
    this.stream.clear(deviceId)
    for (const producer of this.producers) {
      if (!producer.running || producer.buildStatus().deviceId !== deviceId) continue
      void this.stopProducer(producer).then(() => { if (this.devices.length === 0) this.stream.clear() }).catch(() => {})
    }
  }

  private async refreshDevices(forceRefresh: boolean): Promise<void> {
    if (this.disposed) return
    if (this.probing) {
      // A forced request arriving during a poll is remembered for one more pass so
      // an explicit refresh (e.g. after policy/enable change) is not silently lost.
      if (forceRefresh) this.probeAgain = true
      return this.probing
    }
    this.probing = (async () => {
      let nextForce = forceRefresh
      do {
        this.probeAgain = false
        try { await this.probeOnce(nextForce) }
        catch (error) { this.log('device probe failed: ' + (error instanceof Error ? error.message : String(error))) }
        nextForce = this.probeAgain && !this.disposed
      } while (nextForce)
    })().finally(() => { this.probing = null })
    await this.probing
  }

  private async probeOnce(forceRefresh: boolean): Promise<void> {
      try {
        const seen = new Set<string>()
        if (!this.identity) {
          // Missing/invalid manifest: fail closed, no enumeration result is claimable.
          this.log('identity manifest missing; refusing to claim devices')
          return
        }
        const native = this.deps.enumerate ? null : await this.loadNative()
        const enumerate = this.deps.enumerate ?? ((vid: number) => native!.enumerateHidInterfaces(vid) as unknown as HostIface[])
        const raw = new Map<string, Record<string, unknown>>()
        const enumerated: HidInterfaceInfo[] = []
        const vids = new Set<number>()
        for (const model of this.models) { vids.add(model.wiredVid); vids.add(model.wirelessVid) }
        for (const vid of vids) {
          for (const item of enumerate(vid)) {
            // Enumeration is untrusted metadata until validated. Skip malformed
            // entries (null/non-object/empty or non-string path) individually so
            // one garbage row cannot suppress valid interfaces or become a claim.
            if (!item || typeof item !== 'object') continue
            const iface = item as HidInterfaceInfo
            if (typeof iface.path !== 'string' || !iface.path.trim()) continue
            raw.set(iface.path, iface as unknown as Record<string, unknown>)
            enumerated.push(iface)
          }
        }
        // Pure metadata ordering over the injected/enumerated interfaces; no additional I/O.
        const family = this.models.length > 1
        type FamilyCandidate = { iface: HidInterfaceInfo; wireless: boolean; identity?: string; fingerprint?: string }
        const candidates: FamilyCandidate[] = family
          ? [...G5Device.selectFamilyCandidates(this.models, enumerated)].sort((a, b) => Number(a.wireless) - Number(b.wireless))
          : G5Device.selectCandidates(this.model, enumerated)
        const wiredMatched = enumerated.filter((i) => i.featureReportLength >= 512 && this.models.some((m) => G5Device.matchesCandidate(i, m))).length
        const wirelessMatched = enumerated.filter((i) => i.featureReportLength < 512 && this.models.some((m) => G5Device.matchesCandidate(i, m))).length
        for (const entry of candidates) {
          const iface = entry.iface as unknown as Record<string, unknown>
          const hidKey = normalizeHidKey(entry.iface.vendorId, entry.iface.productId)
          if (!hidKey) continue
          const fingerprint = family ? (entry.fingerprint ?? 'unit') : (entry.identity ?? 'unit')
          const candidate: IdentityCandidate<HostIface> = { iface: iface as HostIface, hidKey, channel: entry.wireless ? 'wireless' : 'wired', fingerprint }
          let evaluation
          try { evaluation = await this.identity.evaluate(candidate, { force: forceRefresh }) } catch (error) {
            this.log('identity evaluation failed: ' + (error instanceof Error ? error.message : String(error)))
            continue
          }
          if (this.disposed) { if (evaluation.status === 'claimed') await this.identity.release(entry.iface.path, { close: true }); continue }
          if (evaluation.status === 'existing') {
            const current = this.devices.find((device) => device.interfacePath === entry.iface.path)
            if (current) { seen.add(entry.iface.path); continue }
            // A claim without an owner (e.g. previous owner creation failed): release for a fresh probe rather than pretending ownership.
            await this.identity.release(entry.iface.path, { close: true })
            evaluation = await this.identity.evaluate(candidate, { force: true })
          }
          if (evaluation.status !== 'claimed') continue
          if (this.disposed) { try { (evaluation.connection as HostConn).close() } catch { /* best effort */ } await this.identity.release(entry.iface.path); continue }
          const runtimeClaim = evaluation.claim
          // Family modules can only pick a model from a verified PSD token; an
          // unverified fallback is ambiguous across models, so fail closed instead
          // of guessing (the single-model path keeps its legacy fallback).
          let resolvedModel: G5Model = this.model
          let deviceIdentity: string = entry.identity ?? String(fingerprint)
          if (family) {
            if (runtimeClaim.verification !== 'verified') {
              this.log('family module cannot resolve model from unverified identity; releasing claim')
              try { (evaluation.connection as HostConn).close() } catch { /* best effort */ }
              await this.identity.release(entry.iface.path)
              continue
            }
            const matchedModel = this.modelByToken.get(runtimeClaim.observed)
            if (!matchedModel) {
              this.log(`family module has no model for PSD token ${runtimeClaim.observed}; releasing claim`)
              try { (evaluation.connection as HostConn).close() } catch { /* best effort */ }
              await this.identity.release(entry.iface.path)
              continue
            }
            resolvedModel = matchedModel
            const isWired = entry.iface.featureReportLength >= 512
            const disambiguate = isWired ? wiredMatched > 1 : wirelessMatched > 1
            deviceIdentity = G5Device.identityFor(entry.iface, resolvedModel, disambiguate)
          }
          if (family) {
            const existingByPath = this.devices.find((item) => item.interfacePath === entry.iface.path)
            if (existingByPath) {
              // already represented: drop the duplicate probe connection
              try { (evaluation.connection as HostConn).close() } catch { /* best effort */ }
              await this.identity.release(entry.iface.path)
              seen.add(entry.iface.path)
              continue
            }
          }
          let device: G5Device
          try {
            device = G5Device.createClaimed(resolvedModel, entry.iface, entry.wireless, deviceIdentity, evaluation.connection as never, true)
            const existingIndex = this.devices.findIndex((item) => item.interfacePath === entry.iface.path)
            if (existingIndex >= 0) { this.devices[existingIndex].close(); this.devices.splice(existingIndex, 1) }
            this.claimsView.set(entry.iface.path, runtimeClaim)
            const gate = (): boolean => this.claimsView.get(entry.iface.path) === runtimeClaim && !this.disposed
            device.setClaimGate(gate)
            this.devices.push(device)
            device.startOwnerPolling()
            seen.add(entry.iface.path)
          } catch (error) {
            this.log('owner creation failed: ' + (error instanceof Error ? error.message : String(error)))
            try { evaluation.connection.close() } catch { /* best effort */ }
            await this.identity.release(entry.iface.path)
            continue
          }
        }
        // Revoke owners whose verified/fallback claim is no longer present or valid.
        this.identity.prune([...raw.keys()])
        for (const path of this.claimsView.keys()) {
          if (!seen.has(path)) {
            this.claimsView.delete(path)
            let removedDeviceId: string | undefined
            for (let i = this.devices.length - 1; i >= 0; i--) {
              if (this.devices[i].interfacePath === path) { const d = this.devices.splice(i, 1)[0]; removedDeviceId = d.id; d.close() }
            }
            if (removedDeviceId) this.cancelLiveOutput(removedDeviceId)
            await this.identity.release(path, { close: true })
          }
        }
        // Renewal and fallback review can revoke owners here; revokeOwner already
        // removes the host view, stops live output and schedules the change event.
        await this.identity.maintain()
        const signature = this.devices
          .map((device) => `${device.id}:${device.connection}:${device.interfacePath}`)
          .join('|')
        if (!this.deviceBaselineReady) { this.deviceBaselineReady = true; this.deviceSignature = signature }
        else if (signature !== this.deviceSignature) { this.deviceSignature = signature; this.scheduleDevicesChanged() }
      } catch (error) {
        this.log(`device probe failed: ${error instanceof Error ? error.message : String(error)}`)
      }
  }
  private scheduleDevicesChanged(): void {
    if (this.disposed) return
    if (this.devicesChangedTimer) clearTimeout(this.devicesChangedTimer)
    this.devicesChangedTimer = setTimeout(() => {
      this.devicesChangedTimer = null
      if (this.disposed) return
      this.emitEvent('devices_changed', { devices: this.buildDevices() })
    }, 300)
    this.devicesChangedTimer.unref?.()
  }

  private buildDevices(): Array<Record<string, unknown>> {
    // battery changes on the wireless poll surface through the same push event.
    return this.devices.map((device) => ({ ...device.snapshot(), ...(device.protocol.powerUnlocked ? { powerUnlocked: true } : {}) }))
  }

  private async stopProducer(producer: FrameProducer): Promise<void> {
    if (!producer.running) return
    await producer.stop()
  }

  /** Stop every frame producer; used by effect/static/perkey commands and stream_stop. */
  private async stopProducers(): Promise<void> {
    await Promise.all(this.producers.map((producer) => this.stopProducer(producer)))
    this.stream.clear()
  }

  private async stopOtherProducers(keep: FrameProducer): Promise<void> {
    for (const producer of this.producers) {
      if (producer === keep) continue
      await this.stopProducer(producer)
    }
    if (!keep.running) this.stream.clear()
  }

  private async stopStreamInternal(): Promise<void> {
    const wasMusic = this.music.running
    await this.stopProducers()
    for (const device of this.devices) {
      device.setWiredFramePeriod(null)
      device.resetStreamState()
    }
    if (wasMusic) {
      for (const device of this.devices) device.protocol.pageDelayMs = 6
    }
  }

  /** Serialize device-mutating commands; `frame` / status stay non-blocking. */
  private withGate<T>(task: () => Promise<T>): Promise<T> {
    const run = this.commandGate.then(task, task)
    this.commandGate = run.then(() => undefined, () => undefined)
    return run
  }

  async executeCommand(root: Json): Promise<void> {
    const id = typeof root.id === 'number' ? root.id : null
    const cmd = str(root, 'cmd')
    if (!cmd) return
    try {
      const reply = await this.dispatch(cmd, root)
      if (reply !== null && id !== null) this.reply(id, reply)
    } catch (error) {
      this.log(`command ${cmd} error: ${error instanceof Error ? error.message : String(error)}`)
      if (id !== null) {
        this.reply(id, { ok: false, message: error instanceof Error ? error.message : String(error) })
      }
    }
  }

  private reply(id: number, result: Json): void {
    this.emitEvent('__reply', { id, ...result })
  }

  private async dispatch(cmd: string, root: Json): Promise<Json | null> {
    // win_lock_set / record_* operate only on host input hooks, never HID. Any
    // device-bound command is gated inside requireDevice (and each device method
    // rechecks its live claim at the connection boundary).
    switch (cmd) {
      case 'frame':
        // Fire-and-forget: never awaits HID inside the JSON-line queue.
        this.handleFrameCommand(root)
        return idReply(root) ? { ok: true, message: 'frame' } : null
      case 'devices':
        return { ok: true, message: 'ok', devices: this.buildDevices() }
      case 'refresh':
        await this.refreshDevices(true)
        return { ok: true, message: 'ok', devices: this.buildDevices() }
      case 'status': {
        const requested = str(root, 'deviceId')
        const device = this.findDevice(requested)
        const deviceId = device?.id ?? (requested || undefined)
        const diagnostics = this.stream.diagnostics(deviceId)
        const claim = device ? this.claimFor(device.interfacePath) : null
        // Add identity status without altering existing stream diagnostic fields.
        return { ok: true, message: 'ok', ...diagnostics, identity: this.identityDiagnostics(),
          ...(claim ? { identityVerification: claim.verification, identityReason: claim.reason, expected: claim.expected, observed: claim.observed } : {}) }
      }
      case 'off':
        return this.withGate(() => this.cmdOff(root))
      case 'effect':
        return this.withGate(() => this.cmdEffect(root))
      case 'static':
        return this.withGate(() => this.cmdStatic(root))
      case 'perkey':
        return this.withGate(() => this.cmdPerKey(root))
      case 'strips':
        return this.withGate(() => this.cmdStrips(root))
      case 'settings_apply':
        return this.withGate(() => this.cmdSettings(root))
      case 'clock_sync':
        return this.cmdClockSync(root)
      case 'win_lock_set':
        return this.cmdWinLock(root)
      case 'battery_read':
        return this.cmdBatteryRead(root)
      case 'g5_power_info':
        return this.cmdG5PowerInfo(root)
      case 'g5_zones_read':
        return this.withGate(() => this.cmdG5ZonesRead(root))
      case 'g5_zones_write':
        return this.withGate(() => this.cmdG5ZonesWrite(root))
      case 'keymap_apply':
        return this.withGate(() => this.cmdKeymapApply(root))
      case 'keymap_read':
        return this.withGate(() => this.cmdKeymapRead(root))
      case 'record_start':
        return this.cmdRecordStart(root)
      case 'record_stop':
        this.hooks.stopInputHook()
        return { ok: true, message: '录制已停止' }
      case 'restore_layer':
        return this.withGate(() => this.cmdRestoreLayer(root))
      case 'restore_keymaps':
        return this.withGate(() => this.cmdRestoreKeymaps(root))
      case 'stream_tune':
        return this.cmdStreamTune(root)
      case 'stream_stop':
        await this.stopStreamInternal()
        return { ok: true, message: 'stream stopped' }
      case 'music_start':
        return this.withGate(() => this.cmdMusicStart(root))
      case 'music_stop':
        await this.stopStreamInternal()
        return { ok: true, message: '音乐律动已停止' }
      case 'music_status':
        return { ok: true, message: 'ok', ...this.music.buildStatus() }
      case 'gif_start':
        return this.withGate(() => this.cmdGifStart(root))
      case 'gif_update':
        return this.cmdGifUpdate(root)
      case 'gif_stop':
        await this.withGate(async () => {
          await this.gif.stop()
          this.stream.clear()
        })
        return { ok: true, message: 'GIF 灯效已停止' }
      case 'gif_status':
        return { ok: true, message: 'ok', ...this.gif.buildStatus() }
      case 'screen_send':
        return { ok: false, message: '该机型不支持屏幕动画' }
      default:
        return { ok: false, message: `unknown command: ${cmd}` }
    }
  }

  // ------------------------------------------------------------------ helpers

  private parseStrips(root: Json): {
    ambient: StripLightingSettings
    side: StripLightingSettings
  } | null {
    const strips = asObject(root.strips)
    if (!strips) return null
    const parse = (value: unknown): StripLightingSettings => {
      const item = asObject(value ?? {})
      if (!item) return { mode: 0, color: 0, brightness: 4, speed: 4 }
      return {
        mode: clampInt(int(item, 'mode', 0), 0, 4),
        color: clampInt(int(item, 'color', 0), 0, 7),
        brightness: clampInt(int(item, 'brightness', 4), 0, 4),
        speed: clampInt(int(item, 'speed', 4), 0, 4),
      }
    }
    return {
      ambient: parse(strips.ambient),
      side: parse(strips.side),
    }
  }

  private parseBaseEffect(root: Json): StripBaseEffect | null {
    const base = asObject(root.baseEffect)
    if (!base) return null
    return {
      effectId: clampInt(int(base, 'effectId', 1), 0, 255),
      brightness: clampInt(int(base, 'brightness', 16), 0, 20),
      speed: clampInt(int(base, 'speed', 2), 0, 5),
      rainbow: bool(base, 'rainbow', false),
    }
  }

  private parseColors(root: Json, fillBlack: boolean, device: G5Device | null): Map<number, Rgb> {
    const map = new Map<number, Rgb>()
    const ledCount = device?.protocol.ledCount ?? Math.min(126, Math.max(1, Math.max(...this.models.map((m) => m.ledCount || 0)) || 126))
    if (fillBlack) {
      for (let i = 0; i < ledCount; i++) map.set(i, { ...BLACK })
    }
    const colors = asObject(root.colors)
    if (!colors) return map
    for (const [ledText, value] of Object.entries(colors)) {
      const led = Number.parseInt(ledText, 10)
      if (!Number.isInteger(led) || led < 0 || led >= ledCount) continue
      if (typeof value !== 'string' || !value.trim()) continue
      map.set(led, parseRgb(value, { ...BLACK }))
    }
    return map
  }

  /** `frame` command: RGB map pushed straight into the sink (fast, no reply needed). */
  private handleFrameCommand(root: Json): void {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device || this.disposed || !device.claimed) return
    const colors = this.parseColors(root, false, device)
    // Explicit frame pushes run outside a producer: stop music/GIF so the two
    // never interleave frames on the same device (same as K98's stream semantics).
    for (const producer of this.producers) {
      if (producer.running) void producer.stop()
    }
    this.stream.publish(device.id, colors)
  }

  private async requireDevice(root: Json): Promise<G5Device | null> {
    const device = this.findDevice(str(root, 'deviceId'))
    // Re-check the live claim at command time as well as at the low-level HID
    // boundary: stale/queued commands must not even reach a policy.
    return device && !this.disposed && device.claimed ? device : null
  }

  // ------------------------------------------------------------ lighting cmds

  private async cmdOff(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    // legacy ApplyOffAsync: SetStripState only caches the strip settings; the `strips`
    // command is what persists config[18..21]. No extra live frame is pushed.
    const strips = this.parseStrips(root)
    if (strips) device.protocol.setStripSettings(strips.ambient, strips.side)
    const result = await device.applyLighting({
      mode: 'off',
      brightness: 100,
      speed: 50,
      color: { r: 255, g: 255, b: 255 },
    })
    device.markConfigChanged()
    this.log(`off -> ${result.success} ${result.message}`)
    return { ok: result.success, message: result.message || '已关闭灯效' }
  }

  private async cmdEffect(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const effectId = str(root, 'effectId') ?? '1'
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const speed = clampInt(int(root, 'speed', 50), 0, 100)
    const rainbow = bool(root, 'rainbow', false)
    const color = parseRgb(str(root, 'color'), { r: 255, g: 255, b: 255 })
    // legacy ApplyEffectAsync: SetStripState only caches strips (no strip write here).
    const strips = this.parseStrips(root)
    if (strips) device.protocol.setStripSettings(strips.ambient, strips.side)
    const result = await device.applyLighting({
      mode: 'effect',
      effectId,
      brightness,
      speed,
      rainbow,
      color,
    })
    device.markConfigChanged()
    this.log(`effect ${effectId} bri=${brightness} spd=${speed} rainbow=${rainbow} color=${rgbToHex(color)} -> ${result.success} ${result.message}`)
    return { ok: result.success, message: result.message || `已应用灯效 ${effectId}` }
  }

  private async cmdStatic(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const color = parseRgb(str(root, 'color'), { r: 255, g: 255, b: 255 })
    const strips = this.parseStrips(root)
    if (strips) device.protocol.setStripSettings(strips.ambient, strips.side)
    const result = await device.applyLighting({
      mode: 'static',
      brightness,
      speed: 50,
      color,
    })
    device.markConfigChanged()
    this.log(`static color=${rgbToHex(color)} bri=${brightness} -> ${result.success} ${result.message}`)
    return { ok: result.success, message: result.message || `已设置静态色 ${rgbToHex(color)}` }
  }

  private async cmdPerKey(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const brightness = clampInt(int(root, 'brightness', 100), 0, 100)
    const speed = clampInt(int(root, 'speed', 50), 0, 100)
    const colors = this.parseColors(root, true, device)
    const strips = this.parseStrips(root)
    if (strips) device.protocol.setStripSettings(strips.ambient, strips.side)
    const result = await device.applyLighting({
      mode: 'perkey',
      brightness,
      speed,
      colors,
    })
    device.markConfigChanged()
    const lit = [...colors.values()].filter((c) => c.r || c.g || c.b).length
    this.log(`perkey keys=${colors.size} lit=${lit} -> ${result.success} ${result.message}`)
    return {
      ok: result.success,
      message: result.message || `已写入键盘逐键颜色（${lit} 键点亮）`,
    }
  }

  private async cmdStrips(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const strips = this.parseStrips(root)
    if (!strips) return { ok: false, message: '缺少灯条/侧灯参数' }
    const baseEffect = this.parseBaseEffect(root)
    // KS99 has only an ambient light bar: config[18..21]; "side" is accepted and ignored.
    await device.applyStrips(strips.ambient, strips.side, baseEffect)
    device.markConfigChanged()
    this.log(
      `strips ambient(m=${strips.ambient.mode} c=${strips.ambient.color} b=${strips.ambient.brightness} s=${strips.ambient.speed}) -> ok (side ignored on G5)`,
    )
    return { ok: true, message: '已写入氛围灯设置' }
  }

  private async cmdSettings(root: Json): Promise<Json> {
    await this.stopStreamInternal()
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const tapMs = clampInt(int(root, 'tapMs', 0), 0, 127)
    const sleepUnits = clampInt(int(root, 'sleepUnits30s', 0), 0, 40)
    const debounce = clampInt(int(root, 'debounceLevel', 0), 0, 5)
    const baseEffect = this.parseBaseEffect(root)
    const strips = this.parseStrips(root)
    // legacy ApplyDeviceSettingsWithBaselineAsync ignores baseEffect for this protocol;
    // strips are only cached (SetStripState) and persist via the `strips` command.
    await device.applySettings(tapMs, sleepUnits, debounce, baseEffect, strips)
    device.markConfigChanged()
    this.log(`settings_apply tapMs=${tapMs} sleepUnits=${sleepUnits} debounce=${debounce} -> ok`)
    return { ok: true, message: '键盘设置已写入' }
  }

  private async cmdClockSync(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    device.protocol.syncClock(new Date())
    return { ok: true, message: '已同步当前时间到键盘' }
  }

  private cmdWinLock(root: Json): Json {
    const enabled = bool(root, 'enabled', false)
    if (process.platform !== 'win32') {
      return { ok: false, message: '当前系统不支持 Win 键锁定' }
    }
    // KS99 legacy uses a host-side global Win-key blocker (no firmware Win-lock bit).
    const ok = this.hooks.setWinLock(enabled)
    this.log(`win_lock_set enabled=${enabled} -> ${ok}`)
    if (!ok && enabled) {
      return { ok: false, message: '无法启用 Win 键锁定：全局键盘钩子安装失败' }
    }
    return { ok: true, message: enabled ? 'Win 键锁定已开启' : 'Win 键锁定已关闭' }
  }

  private cmdG5PowerInfo(root: Json): Json {
    const device = this.findDevice(str(root, 'deviceId'))
    const payload = device && device.claimed && !this.disposed ? device.protocol.powerInfo() : null
    if (!payload) return { ok: false, supported: false, message: '此机型未开放通用 G5 电量/灯区。' }
    const info = payload
    return {
      ok: true, supported: true, zonesWiredOnly: info.zonesWiredOnly, evidence: info.evidence, protection: info.protection,
      zones: info.lightZones.map((zone) => ({ id: zone.id, label: zone.label ?? zone.id, evidence: zone.evidence ?? info.evidence, fields: zone.fields })),
      message: info.evidence === 'inferred' ? '同代机型实验推定映射，尚未在真机验证' : info.evidence === 'reference' ? '仅 K98 有线有公开实现依据；本程序未真机验证' : '依据 MK75 上游公开实现；亮度和速度写入仍待真机确认',
    }
  }

  private async cmdG5ZonesRead(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    if (!device.protocol.powerUnlocked) return { ok: false, message: '此机型未开放通用 G5 灯区读写。' }
    try {
      // A saved board profile must not be edited while its live RGB stream still owns the LEDs.
      await this.stopStreamInternal()
      const { zones, snapshot } = await device.readPowerZones()
      return {
        ok: true, zones, zoneSnapshot: Buffer.from(snapshot).toString('hex'),
        message: device.protocol.powerInfo()?.evidence === 'inferred' ? '已读取（实验推定映射，待真机核对）' : '已读取设备当前灯区设置',
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.log(`g5_zones_read error: ${message}`)
      return { ok: false, message }
    }
  }

  private async cmdG5ZonesWrite(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    if (!device.protocol.powerUnlocked) return { ok: false, message: '此机型未开放通用 G5 灯区写入。' }
    const patch = asObject(root.patch)
    if (!patch) return { ok: false, message: '缺少灯区参数' }
    let baseBefore: Uint8Array | undefined
    if (root.baseSnapshot !== undefined) {
      if (typeof root.baseSnapshot !== 'string' || !/^[0-9a-f]{256}$/i.test(root.baseSnapshot)) {
        return { ok: false, message: '确认用灯区快照无效，请重新读取。' }
      }
      baseBefore = Uint8Array.from(Buffer.from(root.baseSnapshot, 'hex'))
    }
    try {
      await this.stopStreamInternal()
      const zones = await device.writePowerZones(patch, baseBefore, { acknowledgeInferred: root.acknowledgedInferred === true })
      const accepted = device.protocol.getLightZoneSnapshot()
      this.log('g5_zones_write -> accepted and read back')
      return {
        ok: true, zones, ...(accepted ? { zoneSnapshot: Buffer.from(accepted).toString('hex') } : {}),
        message: '灯区设置已写入并回读校验（仅改动所选灯区的已开放字段）',
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.log(`g5_zones_write error: ${message}`)
      return { ok: false, message }
    }
  }

  private async cmdBatteryRead(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const optIn = device.protocol.powerUnlocked
    let reading: Awaited<ReturnType<G5Device['refreshBattery']>>
    try {
      reading = await device.refreshBattery(optIn)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error), batteryPercent: null, charging: false, batteryState: 'unavailable' }
    }
    if (reading.percent === null) {
      const missing = !optIn || reading.state === 'unavailable'
      return {
        ok: false,
        message: missing ? '未能读取到电量（设备未响应，请稍后重试）' : '电量回复未通过校验，本次未采用；请稍后重试。',
        batteryPercent: null,
        charging: false,
        batteryState: reading.state,
      }
    }
    return {
      ok: true,
      message: `当前电量 ${reading.percent}%${reading.charging ? '，充电中' : ''}`,
      batteryPercent: reading.percent,
      charging: reading.charging,
      batteryState: reading.state,
      ...(optIn ? {
        batteryLow: reading.percent <= 20 && !reading.charging,
        batteryUpdatedAt: device.snapshot().batteryUpdatedAt,
      } : {}),
    }
  }

  private cmdRecordStart(root: Json): Json {
    const parent = int(root, 'parentPid', 0)
    const ok = this.hooks.startInputHook(parent > 0 ? parent : 0)
    this.log(`record_start ok=${ok}`)
    return ok ? { ok: true, message: '录制已开始' } : { ok: false, message: '无法安装全局输入钩子' }
  }

  // ------------------------------------------------------------- keymap cmds

  private async cmdKeymapApply(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const layer = clampInt(int(root, 'layer', 0), 0, 3)
    const skipped: string[] = []
    const emptyMacroSkipped: string[] = []
    const slotMap = new Map<number, number>()
    const mapping = device.mapping

    const macros = Array.isArray(root.macros) ? root.macros : []
    const macroTable = buildMacroTable(macros)
    const nonEmptyMacros = new Set<number>()
    for (let i = 1; i < macroTable.length; i++) {
      if (macroTable[i].steps.length > 0) nonEmptyMacros.add(i)
    }

    if (Array.isArray(root.resetKeys)) {
      for (const [slot, code] of buildResetSlots(root.resetKeys, layer, mapping)) {
        slotMap.set(slot, code)
      }
    }

    const bindings = root.bindings
    for (const [slot, code] of buildSlotCodes(
      bindings,
      mapping,
      skipped,
      nonEmptyMacros,
      emptyMacroSkipped,
    )) {
      slotMap.set(slot, code)
    }

    const forceMacros = bool(root, 'forceMacros', false)
    let usesMacro = forceMacros
    if (!usesMacro && Array.isArray(bindings)) {
      for (const item of bindings) {
        const target = asObject(item) ? str(item as Json, 'target') : null
        if (tryMacroSlot(target) !== null) {
          usesMacro = true
          break
        }
      }
    }

    if (slotMap.size === 0 && !forceMacros) {
      if (emptyMacroSkipped.length > 0) {
        return {
          ok: false,
          message: `没有可写入的键位：所选宏还没有录制内容，已跳过（${emptyMacroSkipped.slice(0, 4).join('、')}）`,
        }
      }
      return {
        ok: false,
        message:
          skipped.length > 0
            ? `没有可写入的键位（跳过：${skipped.slice(0, 4).join('、')}）`
            : '当前没有可写入的键位改动',
      }
    }

    try {
      if (slotMap.size > 0) {
        let baseTable: Uint8Array | null = null
        if (device.connection === 'wired') {
          // Read-modify-write: never overwrite other software's bindings with the
          // factory table. 2.4G cannot read the layer, so it falls back to default.
          try {
            baseTable = await device.protocol.readLayer(layer)
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            this.log(`keymap base read failed: ${message}`)
            return { ok: false, message: `读取键盘当前键位失败，已取消写入：${message}` }
          }
        }
        await device.applyKeymap(layer, slotMap, baseTable)
      }

      if (usesMacro) {
        const nonEmpty = nonEmptyMacros.size
        if (slotMap.size > 0 || nonEmpty > 0) {
          await device.protocol.applyMacroTable(macroTable)
        }
        if (slotMap.size === 0) {
          const only = nonEmpty === 0 ? '还没有可同步的宏' : `已同步 ${nonEmpty} 条宏到键盘`
          return { ok: nonEmpty > 0, message: only }
        }
        let message =
          nonEmpty === 0
            ? `已写入键盘：${slotMap.size} 个键位（${LAYER_NAMES[layer]}）`
            : `已写入键盘：${slotMap.size} 个键位 + ${nonEmpty} 条宏（${LAYER_NAMES[layer]}）`
        if (emptyMacroSkipped.length > 0) {
          message += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join('、')}）`
        } else if (skipped.length > 0) {
          message += `；跳过 ${skipped.length} 项`
        }
        this.log(`keymap layer=${layer} slots=${slotMap.size} macros=${nonEmpty} emptyMacroSkipped=${emptyMacroSkipped.length}`)
        return { ok: true, message }
      }

      this.log(`keymap layer=${layer} slots=${slotMap.size} emptyMacroSkipped=${emptyMacroSkipped.length}`)
      let plain = `已写入键盘：${slotMap.size} 个键位（${LAYER_NAMES[layer]}）`
      if (emptyMacroSkipped.length > 0) {
        plain += `；空宏已跳过 ${emptyMacroSkipped.length} 项（${emptyMacroSkipped.slice(0, 4).join('、')}）`
      } else if (skipped.length > 0) {
        plain += `；跳过 ${skipped.length} 项`
      }
      return { ok: true, message: plain }
    } catch (error) {
      this.log(`keymap error: ${error instanceof Error ? error.message : String(error)}`)
      return { ok: false, message: `写入失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  private async cmdKeymapRead(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    if (device.connection !== 'wired') return { ok: false, message: '键位读取仅支持有线连接。' }
    const layers: number[] = []
    if (Array.isArray(root.layers)) {
      for (const item of root.layers) {
        if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 3) layers.push(item)
      }
    }
    if (layers.length === 0) layers.push(0, 1, 2, 3)
    const uniqueLayers = [...new Set(layers)]
    await this.stopStreamInternal()
    try {
      const result: Json[] = []
      for (const layer of uniqueLayers) {
        let table: Uint8Array | null = null
        let lastError: Error | null = null
        for (let attempt = 1; attempt <= 2 && table === null; attempt++) {
          try {
            table = await device.protocol.readLayer(layer)
          } catch (error) {
            lastError = error instanceof Error ? error : new Error(String(error))
            if (attempt >= 2) break
            await sleep(180)
          }
        }
        if (table === null) throw lastError ?? new Error(`读取键位表失败（层 ${layer}）。`)
        const slots = decodeTable(layer, table, device.mapping)
        const slotList = slots.map((slot) => {
          const entry: Json = {
            slot: slot.slot,
            code: `0x${slot.code.toString(16).toUpperCase().padStart(8, '0')}`,
            keyLabel: slot.keyLabel,
            category: slot.category,
            target: slot.target,
            label: slot.label,
            changed: slot.changed,
          }
          if (slot.playMode !== undefined) entry.playMode = slot.playMode
          if (slot.count !== undefined) entry.count = slot.count
          return entry
        })
        result.push({
          layer,
          table: Buffer.from(table).toString('hex').toLowerCase(),
          slots: slotList,
        })
      }
      this.log(`keymap_read layers=${uniqueLayers.join(',')}`)
      return { ok: true, message: '已读取键盘键位', layers: result }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.log(`keymap_read error: ${message}`)
      return { ok: false, message }
    }
  }

  private async cmdRestoreLayer(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const layer = clampInt(int(root, 'layer', 0), 0, 3)
    try {
      await device.restoreLayer(layer)
      this.log(`restore layer=${layer}`)
      return { ok: true, message: `已恢复「${LAYER_NAMES[layer]}」的默认按键` }
    } catch (error) {
      return { ok: false, message: `重置失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  private async cmdRestoreKeymaps(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    try {
      await device.restoreKeymaps()
      this.log('restore keymaps (4 layers)')
      return { ok: true, message: '已恢复全部按键的默认功能' }
    } catch (error) {
      return { ok: false, message: `恢复失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  // ------------------------------------------------------------ stream / tuning

  private cmdStreamTune(root: Json): Json {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device || this.disposed || !device.claimed) return { ok: false, message: '键盘不支持流式调参' }
    const options: {
      pageDelayMs?: number
      paletteSize?: number
      brightnessPercent?: number
      fullFrameMode?: boolean
    } = {}
    if ('pageDelayMs' in root) {
      options.pageDelayMs = clampInt(int(root, 'pageDelayMs', device.protocol.pageDelayMs), 0, 30)
    }
    if ('paletteSize' in root) {
      options.paletteSize = clampInt(int(root, 'paletteSize', device.diagnostics().paletteSize), 0, 32)
    }
    if ('brightnessPercent' in root) {
      options.brightnessPercent = clampInt(int(root, 'brightnessPercent', device.diagnostics().brightnessPercent), 0, 100)
    }
    if (typeof root.fullFrameMode === 'boolean') options.fullFrameMode = root.fullFrameMode
    device.setStreamTuning(options)
    const diagnostics = device.diagnostics()
    return {
      ok: true,
      message: `已更新流式参数：页延时 ${diagnostics.pageDelayMs}ms / 调色板 ${diagnostics.paletteSize} 色`,
      tuning: diagnostics,
    }
  }

  private parseMusicConfig(root: Json): MusicConfig {
    const custom = asObject(root.customScheme)
    const customDbl = (name: string, fallback: number): number => {
      if (!custom) return fallback
      const value = custom[name]
      return typeof value === 'number' && Number.isFinite(value) ? value : fallback
    }
    return {
      patternId: str(root, 'patternId') ?? 'm01',
      brightness: dbl(root, 'brightness', 100),
      speed: dbl(root, 'speed', 1.2),
      smooth: dbl(root, 'smooth', 0.1),
      gain: dbl(root, 'gain', 1),
      sensitivity: dbl(root, 'sensitivity', 1),
      chromatic: bool(root, 'chromatic', true),
      ocMode: bool(root, 'ocMode', false),
      schemeId: int(root, 'schemeId', 0),
      customScheme: { hue0: customDbl('hue0', 0), hue1: customDbl('hue1', 1), sat: customDbl('sat', 1) },
      color: str(root, 'color') ?? '#E5E5E5',
    }
  }

  private async cmdMusicStart(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseMusicConfig(root)
    await this.stopOtherProducers(this.music)
    const pattern = findMusicPattern(config.patternId)
    // Pattern PageDelayMs when set, else 6 ms (matches legacy StartMusic / legacy pump).
    device.protocol.pageDelayMs = pattern && pattern.pageDelayMs > 0 ? pattern.pageDelayMs : 6
    const result = this.music.startOrUpdate(device.id, config)
    if (result.ok) {
      if (device.connection === 'wired') {
        device.setWiredFramePeriod(this.music.wiredPeriodMs(device.id))
      } else {
        device.setWiredFramePeriod(null)
      }
    }
    this.log(`music_start pattern=${config.patternId} chromatic=${config.chromatic} wired=${device.connection === 'wired'} ok=${result.ok} ${result.message}`)
    return { ok: result.ok, message: result.message }
  }

  private parseGifConfig(root: Json, includeFrames: boolean): GifConfig {
    const leds: number[] = []
    if (Array.isArray(root.leds)) {
      for (const item of root.leds) {
        if (typeof item === 'number' && Number.isInteger(item)) leds.push(item)
      }
    }
    const delays: number[] = []
    if (Array.isArray(root.delays)) {
      for (const item of root.delays) {
        if (typeof item === 'number' && Number.isInteger(item)) delays.push(item)
      }
    }
    let frames: Array<Array<string | null>> | undefined
    if (includeFrames && Array.isArray(root.frames)) {
      frames = []
      for (const frame of root.frames) {
        if (!Array.isArray(frame)) {
          frames.push([])
          continue
        }
        frames.push(frame.map((cell) => (typeof cell === 'string' ? cell : null)))
      }
    }
    return {
      gifId: str(root, 'gifId') ?? '',
      leds,
      frames,
      delays,
      brightness: dbl(root, 'brightness', 100),
      speed: dbl(root, 'speed', 1),
      loop: bool(root, 'loop', true),
      nativeTiming: bool(root, 'nativeTiming', true),
      frameMs: int(root, 'frameMs', 80),
      startFrame: int(root, 'startFrame', 0),
    }
  }

  private async cmdGifStart(root: Json): Promise<Json> {
    const device = await this.requireDevice(root)
    if (!device) return { ok: false, message: '键盘未连接' }
    const config = this.parseGifConfig(root, true)
    if (!config.frames || config.frames.length === 0 || config.leds.length === 0) {
      return { ok: false, message: '没有可播放的 GIF 帧' }
    }
    await this.stopStreamInternal()
    const result = this.gif.startOrUpdate(device.id, config, true)
    this.log(`gif_start gif=${config.gifId} frames=${config.frames.length} speed=${config.speed} brightness=${config.brightness} ok=${result.ok} ${result.message}`)
    return { ok: result.ok, message: result.message }
  }

  private cmdGifUpdate(root: Json): Json {
    const device = this.findDevice(str(root, 'deviceId'))
    if (!device || this.disposed || !device.claimed) return { ok: false, message: '键盘未连接' }
    const config = this.parseGifConfig(root, false)
    const seekFrame = typeof root.seekFrame === 'number' && Number.isInteger(root.seekFrame)
      ? root.seekFrame
      : undefined
    const result = this.gif.update(device.id, config, seekFrame)
    return { ok: result.ok, message: result.message }
  }
}

function idReply(root: Json): boolean {
  return typeof root.id === 'number'
}

export type { G5Diagnostics }
