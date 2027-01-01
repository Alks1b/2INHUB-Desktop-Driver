import type {
  DeviceConfig,
  LayerId,
  LightingConfig,
  MacroSlot,
  RemapConfig,
  SettingsConfig,
} from '@shared/config'
import type { DeviceInfo, KeymapBindingInput } from '@shared/device'
import {
  PROFILE_CHANGED_EVENT,
  type ProfileApplyResult,
  type ProfileConfigMeta,
  type ProfileModelSummary,
  type ProfileTier,
} from '@shared/profiles'

import type { DeviceService } from './device-service'
import { KeyboardProfileLibrary, normalizeProfileLibraryDoc, type ProfileSnapshotRecord } from './profile-library'

type CommandHandler = (...args: unknown[]) => unknown

const LAYERS: LayerId[] = ['default', 'fn1', 'fn2', 'tap']
const LAYER_INDEX: Record<LayerId, number> = { default: 0, fn1: 1, fn2: 2, tap: 3 }

/** Sections a keyboard profile snapshot carries; `screen` is deliberately excluded. */
interface KeyboardProfilePayload {
  remap?: RemapConfig
  macros?: MacroSlot[]
  lighting?: LightingConfig
  settings?: SettingsConfig
}

/**
 * One model a keyboard module exposes to 我的配置. Modules that handle a device family
 * (e.g. Lingbao G5: K75 / K87 / K98 / MK75) return one entry per model, each with its own
 * config library and its own layout-based key label resolver.
 */
export interface KeyboardProfileModel {
  modelKey: string
  modelName: string
  /** keyId (`k0`..) -> firmware key label; without it keymap writes are skipped for this model. */
  resolveKeyLabel?: (keyId: string) => string | null
  /** Picks the devices that belong to this model (defaults to every device of the module). */
  matchesDevice?: (device: DeviceInfo) => boolean
}

export interface KeyboardProfileOptions {
  deviceService: DeviceService
  /** Model-scoped data folder (holds `device-config.json`); profiles.json sits beside it. */
  dataDir: string
  models: () => KeyboardProfileModel[]
  emit: (event: string, payload: unknown) => void
}

/**
 * Builds a keyId -> firmware key label resolver from a model's shared layout table
 * (`[raw, x, y, w, h, led]` slots, same order as keyIds `k0..`). The numpad Enter keeps
 * its own `Num Enter` label because the main Enter shares the raw name `Enter`.
 */
export function layoutKeyLabelResolver(
  slots: ReadonlyArray<readonly [string, number, ...unknown[]]>,
): (keyId: string) => string | null {
  return (keyId: string) => {
    const index = Number(keyId.replace(/^k/, ''))
    const slot = slots[index]
    if (!slot) return null
    const raw = slot[0]
    return raw === 'Enter' && slot[1] > 15 ? 'Num Enter' : raw
  }
}

function serializeLayer(
  profile: RemapConfig['profiles'][number] | undefined,
  layer: LayerId,
  resolveKeyLabel: (keyId: string) => string | null,
): KeymapBindingInput[] {
  if (!profile) return []
  const map = profile.layers?.[layer] ?? {}
  const out: KeymapBindingInput[] = []
  for (const [key, binding] of Object.entries(map)) {
    if (!binding) continue
    const keyLabel = resolveKeyLabel(key)
    if (!keyLabel) continue
    out.push({
      key,
      keyLabel,
      category: binding.category,
      target: binding.target,
      label: binding.label,
      ...(binding.macroTrigger
        ? { playMode: binding.macroTrigger.playMode, count: binding.macroTrigger.count }
        : {}),
    })
  }
  return out
}

function activeProfile(remap: RemapConfig | undefined) {
  if (!remap || !Array.isArray(remap.profiles) || remap.profiles.length === 0) return undefined
  return remap.profiles.find((item) => item.id === remap.activeProfileId) ?? remap.profiles[0]
}

function pickTierConfig(
  current: DeviceConfig,
  snapshot: KeyboardProfilePayload,
  tier: ProfileTier,
): DeviceConfig {
  const basics = tier === 'basic'
  const lighting: LightingConfig = basics
    ? {
        ...current.lighting,
        mode: 'basic',
        basic: snapshot.lighting?.basic ?? current.lighting.basic,
      }
    : (snapshot.lighting ?? current.lighting)
  const settings: SettingsConfig = basics
    ? {
        ...current.settings,
        winLock: snapshot.settings?.winLock ?? current.settings.winLock,
        debounce: snapshot.settings?.debounce ?? current.settings.debounce,
      }
    : (snapshot.settings ?? current.settings)
  return {
    remap: snapshot.remap ?? current.remap,
    macros: snapshot.macros ?? current.macros,
    lighting,
    settings,
    // Screen never participates in profile switching.
    screen: current.screen,
  }
}

export function createKeyboardProfileCommands(
  options: KeyboardProfileOptions,
): Record<string, CommandHandler> {
  const { deviceService, models, emit } = options
  const library = new KeyboardProfileLibrary(options.dataDir)
  let loadPromise: Promise<void> | null = null
  const ensureLoaded = (): Promise<void> => (loadPromise ??= library.load())
  // One command at a time: device writes and library updates are read-modify-write cycles,
  // so overlapping capture/rename/apply calls could otherwise drop each other's changes.
  let commandQueue: Promise<unknown> = Promise.resolve()
  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const run = commandQueue.then(task, task) as Promise<T>
    commandQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  const meta = (record: ProfileSnapshotRecord): ProfileConfigMeta => ({
    id: record.id,
    name: record.name,
    capturedAt: record.capturedAt,
  })

  const emitChanged = (modelKey: string, configs: ProfileSnapshotRecord[]): void => {
    emit(PROFILE_CHANGED_EVENT, { modelKey, configs: configs.map(meta) })
  }

  const nextName = (configs: ProfileSnapshotRecord[]): string => {
    const used = new Set(configs.map((item) => item.name))
    for (let index = 1; index < 100; index++) {
      const candidate = `配置${index}`
      if (!used.has(candidate)) return candidate
    }
    return `配置${configs.length + 1}`
  }

  const modelByKey = (modelKey: unknown): KeyboardProfileModel => {
    const all = models()
    return all.find((item) => item.modelKey === modelKey) ?? all[0]
  }

  // A config id belongs to whichever model's library contains it; `modelKey` from the
  // caller (shell/UI) wins when present.
  const modelForConfig = (modelKey: unknown, configId: unknown): KeyboardProfileModel => {
    const all = models()
    if (typeof modelKey === 'string' && modelKey) {
      const direct = all.find((item) => item.modelKey === modelKey)
      if (direct) return direct
    }
    const owner = all.find((item) =>
      library.configs(item.modelKey).some((config) => config.id === configId),
    )
    return owner ?? all[0]
  }

  const pickDevice = async (
    model: KeyboardProfileModel,
    explicit?: unknown,
  ): Promise<DeviceInfo | null> => {
    const all = await deviceService.list()
    const scoped = model.matchesDevice ? all.filter(model.matchesDevice) : all
    if (typeof explicit === 'string' && explicit) {
      return scoped.find((item) => item.id === explicit) ?? null
    }
    return scoped.find((item) => item.connected) ?? scoped[0] ?? null
  }

  const capturePayload = async (deviceId: string): Promise<KeyboardProfilePayload> => {
    const config = await deviceService.readConfig(deviceId)
    return {
      remap: config.remap,
      macros: config.macros,
      lighting: config.lighting,
      settings: config.settings,
    }
  }

  const handlers: Record<string, CommandHandler> = {
    'profiles.list': async (): Promise<ProfileModelSummary[]> => {
      await ensureLoaded()
      const devices = await deviceService.list()
      const out: ProfileModelSummary[] = []
      for (const model of models()) {
        const scoped = model.matchesDevice ? devices.filter(model.matchesDevice) : devices
        let configs = library.configs(model.modelKey)
        // First sight of a connected model: capture its current state as the starter 配置1.
        if (configs.length === 0) {
          const device = scoped.find((item) => item.connected)
          if (device) {
            try {
              const record: ProfileSnapshotRecord = {
                id: `${model.modelKey}-default`,
                name: '配置1',
                capturedAt: Date.now(),
                payload: await capturePayload(device.id),
              }
              await library.setConfigs(model.modelKey, [record])
              configs = [record]
            } catch {
              // Device read failed: leave the library empty rather than inventing a config.
            }
          }
        }
        out.push({
          moduleId: '',
          modelKey: model.modelKey,
          modelName: model.modelName,
          kind: 'keyboard',
          connected: scoped.some((device) => device.connected),
          configs: configs.map(meta),
        })
      }
      return out
    },
    'profiles.capture': async (payload) => {
      await ensureLoaded()
      const body = (payload ?? {}) as { name?: unknown; deviceId?: unknown; modelKey?: unknown }
      const model = modelByKey(body.modelKey)
      const device = await pickDevice(model, body.deviceId)
      if (!device) throw new Error('键盘未连接')
      const existing = library.configs(model.modelKey)
      const name =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 24)
          : nextName(existing)
      const record: ProfileSnapshotRecord = {
        id: `${model.modelKey}-${Date.now().toString(36)}`,
        name,
        capturedAt: Date.now(),
        payload: await capturePayload(device.id),
      }
      const next = [...existing, record]
      await library.setConfigs(model.modelKey, next)
      emitChanged(model.modelKey, next)
      return { config: meta(record), configs: next.map(meta) }
    },
    'profiles.overwrite': async (payload) => {
      await ensureLoaded()
      const body = (payload ?? {}) as {
        configId?: unknown
        deviceId?: unknown
        modelKey?: unknown
      }
      const model = modelForConfig(body.modelKey, body.configId)
      const existing = library.configs(model.modelKey)
      const target = existing.find((item) => item.id === body.configId)
      if (!target) throw new Error('配置不存在')
      const device = await pickDevice(model, body.deviceId)
      if (!device) throw new Error('键盘未连接')
      const captured = await capturePayload(device.id)
      const merged = existing.map((item) =>
        item.id === target.id ? { ...item, capturedAt: Date.now(), payload: captured } : item,
      )
      await library.setConfigs(model.modelKey, merged)
      emitChanged(model.modelKey, merged)
      return {
        config: meta(merged.find((item) => item.id === target.id)!),
        configs: merged.map(meta),
      }
    },
    'profiles.rename': async (payload) => {
      await ensureLoaded()
      const body = (payload ?? {}) as { configId?: unknown; name?: unknown; modelKey?: unknown }
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 24) : ''
      if (!name) throw new Error('名称不能为空')
      const model = modelForConfig(body.modelKey, body.configId)
      const existing = library.configs(model.modelKey)
      if (!existing.some((item) => item.id === body.configId)) throw new Error('配置不存在')
      const next = existing.map((item) => (item.id === body.configId ? { ...item, name } : item))
      await library.setConfigs(model.modelKey, next)
      emitChanged(model.modelKey, next)
      return { configs: next.map(meta) }
    },
    'profiles.remove': async (payload) => {
      await ensureLoaded()
      const body = (payload ?? {}) as { configId?: unknown; modelKey?: unknown }
      const model = modelForConfig(body.modelKey, body.configId)
      const existing = library.configs(model.modelKey)
      if (!existing.some((item) => item.id === body.configId)) throw new Error('配置不存在')
      const next = existing.filter((item) => item.id !== body.configId)
      await library.setConfigs(model.modelKey, next)
      emitChanged(model.modelKey, next)
      return { configs: next.map(meta) }
    },
    'profiles.apply': async (payload): Promise<ProfileApplyResult> => {
      await ensureLoaded()
      const body = (payload ?? {}) as {
        configId?: unknown
        tier?: unknown
        deviceId?: unknown
        modelKey?: unknown
      }
      const model = modelForConfig(body.modelKey, body.configId)
      const record = library.configs(model.modelKey).find((item) => item.id === body.configId)
      if (!record) throw new Error('配置不存在')
      const tier: ProfileTier = body.tier === 'basic' ? 'basic' : 'full'
      const device = await pickDevice(model, body.deviceId)
      if (!device || !device.connected) return { ok: false, skipped: true, reason: '未连接' }
      const startedAt = Date.now()
      const current = await deviceService.readConfig(device.id)
      const snapshot = (record.payload ?? {}) as KeyboardProfilePayload
      const next = pickTierConfig(current, snapshot, tier)
      const resolveKeyLabel = model.resolveKeyLabel

      // 1) keymap layers + macros
      if (resolveKeyLabel) {
        const currentProfile = activeProfile(current.remap)
        const nextProfile = activeProfile(next.remap)
        for (const layer of LAYERS) {
          const bindings = serializeLayer(nextProfile, layer, resolveKeyLabel)
          const before = serializeLayer(currentProfile, layer, resolveKeyLabel)
          const afterKeys = new Set(bindings.map((item) => item.key))
          const resetKeys = before
            .filter((item) => !afterKeys.has(item.key))
            .map((item) => item.keyLabel)
          const layerChanged =
            resetKeys.length > 0 ||
            JSON.stringify(bindings) !==
              JSON.stringify(before.filter((item) => afterKeys.has(item.key)))
          if (!layerChanged && bindings.length === 0) continue
          const result = await deviceService.applyKeymap({
            deviceId: device.id,
            layer: LAYER_INDEX[layer],
            bindings,
            macros: next.macros,
            resetKeys,
            forceMacros: layer === 'default' && bindings.length === 0,
          })
          if (!result.success) throw new Error(result.message || '按键指派写入失败')
        }
      }

      // 2) lighting (+ persists the merged config)
      const cfgResult = await deviceService.applyConfig({ deviceId: device.id, config: next })
      if (!cfgResult.success) throw new Error(cfgResult.message || '灯效写入失败')

      // 3) settings
      const setResult = await deviceService.applySettings({
        deviceId: device.id,
        settings: next.settings,
        lighting: next.lighting,
      })
      if (!setResult.success) throw new Error(setResult.message || '键盘设置写入失败')
      await deviceService.setWinLock(device.id, next.settings.winLock).catch(() => undefined)

      return { ok: true, durationMs: Date.now() - startedAt }
    },
    'profiles.export': async () => {
      await ensureLoaded()
      const doc = library.exportDoc()
      return { version: 1, models: doc.models }
    },
    'profiles.import': async (payload) => {
      await ensureLoaded()
      const body = (payload ?? {}) as { doc?: unknown }
      const doc = normalizeProfileLibraryDoc(body.doc)
      const known = new Set(models().map((item) => item.modelKey))
      for (const key of Object.keys(doc.models)) {
        if (!known.has(key)) delete doc.models[key]
      }
      await library.replaceDoc(doc)
      for (const model of models()) emitChanged(model.modelKey, library.configs(model.modelKey))
      return { ok: true, models: Object.keys(doc.models) }
    },
  }

  const serialized: Record<string, CommandHandler> = {}
  for (const [name, handler] of Object.entries(handlers)) {
    serialized[name] = (...args) => serialize(() => Promise.resolve(handler(...args)))
  }
  return serialized
}
