import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import type { ModuleBackendContext, ModuleBackendExports } from '@shared/module'

import { DeviceService } from './device-service'
import { GifService } from './gif-service'
import { createKeyboardModuleCommands } from './keyboard-commands'
import { createKeyboardProfileCommands, type KeyboardProfileModel } from './profile-commands'
import type { DeviceTransport } from './transport'

type CommandHandler = (...args: unknown[]) => unknown

export interface KeyboardBackendOptions {
  /** Build the module's transport; receives the persisted model config path. */
  createTransport: (storePath: string, context: ModuleBackendContext) => DeviceTransport
  /** LED count used to validate per-key presets. Defaults to 119 (凌豹K98Pro). */
  ledCount?: number
  /** Macro slots exported/validated by the macro dialog helpers. Defaults to 15. */
  macroSlots?: number
  /**
   * 凌豹K98Pro-era builds wrote device-config.json / presets into the profile root;
   * move them into the model-scoped folder once on first launch.
   */
  migrateRootConfig?: boolean
  /** Legacy GIF library directories merged into the shared library on init. */
  legacyGifLibraryDirs?: (context: ModuleBackendContext, dataDir: string) => string[]
  /** Legacy model-scoped data folders (siblings of dataDir) whose configs/presets merge into this module's folder. */
  legacyModelDataDirs?: string[]
  /** Bundled GIF sample filenames pruned from existing libraries on init. */
  legacyGifSampleFiles?: string[]
  /** Additional module-specific commands merged on top of the shared keyboard set. */
  extraCommands?: () => Record<string, CommandHandler>
  /** Display name of this keyboard model in 我的配置 (defaults to the module id). */
  profileModelName?: string
  /**
   * keyId (`k0`..) -> canonical firmware key label, taken from the model's own layout table.
   * Models that do not pass it skip keymap writes on profile apply.
   */
  profileKeyLabel?: (keyId: string) => string | null
  /**
   * Family modules (one backend, several models) list every model here. When omitted the
   * module is treated as a single model keyed by its data folder name.
   */
  profileModels?: () => KeyboardProfileModel[]
}

/** Model-scoped user data folder: twoinhub.keyboard.<brand>.<model> -> <brand>-<model>. */
export function moduleDataDir(context: ModuleBackendContext): string {
  const slug = context.moduleId
    .replace(/^twoinhub\.keyboard\./, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/\./g, '-')
    .toLowerCase()
  return join(context.userDataDir, slug || 'keyboard')
}

async function moveIfMissing(source: string, target: string): Promise<void> {
  if (!existsSync(source) || existsSync(target)) return
  await mkdir(dirname(target), { recursive: true })
  try {
    await rename(source, target)
  } catch {
    await copyFile(source, target)
    await unlink(source).catch(() => undefined)
  }
}

/** Merge one legacy per-model config store into the family store (existing device ids win). */
async function mergeLegacyConfigStore(source: string, target: string): Promise<void> {
  if (!existsSync(source)) return
  let legacy: { devices?: Record<string, unknown>; legacy?: unknown } | Record<string, unknown>
  try {
    const raw = JSON.parse(await readFile(source, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    legacy = raw as Record<string, unknown>
  } catch {
    return
  }
  let targetDoc: Record<string, unknown> = {}
  if (existsSync(target)) {
    try {
      const rawTarget = JSON.parse(await readFile(target, 'utf8')) as unknown
      if (rawTarget && typeof rawTarget === 'object' && !Array.isArray(rawTarget)) targetDoc = rawTarget as Record<string, unknown>
    } catch {
      targetDoc = {}
    }
  }
  const legacyDevices = legacy && typeof legacy === 'object' && 'devices' in legacy && legacy.devices && typeof legacy.devices === 'object'
    ? { ...(legacy.devices as Record<string, unknown>) }
    : {}
  if (Object.keys(legacyDevices).length === 0 && !('lighting' in legacy)) {
    // Not a v2 store nor a single config document; unlikely shape, skip.
    const maybeSingle = legacy && typeof legacy === 'object' && !Array.isArray(legacy) ? legacy as Record<string, unknown> : null
    if (!maybeSingle || !('lighting' in maybeSingle)) return
  }
  const targetDevices = targetDoc.devices && typeof targetDoc.devices === 'object' && !Array.isArray(targetDoc.devices)
    ? { ...(targetDoc.devices as Record<string, unknown>) }
    : {}
  for (const [deviceId, config] of Object.entries(legacyDevices)) {
    if (!(deviceId in targetDevices)) targetDevices[deviceId] = config
  }
  const mergedDevices = targetDevices
  // If the source is a legacy single-config document (no devices map), use it as fallback when target has none.
  const isV2 = legacy && typeof legacy === 'object' && 'devices' in legacy
  let legacyFallback = targetDoc.legacy ?? (isV2 ? (legacy as { legacy?: unknown }).legacy : legacy)
  if (!isV2 && 'lighting' in targetDoc) {
    // target already a single config document: treat it as legacy and merge devices from source (none).
  }
  const version = Object.keys(mergedDevices).length > 0 || legacyFallback ? 2 : undefined
  const next: Record<string, unknown> = {
    ...(version ? { version } : {}),
    ...(Object.keys(mergedDevices).length > 0 ? { devices: mergedDevices } : {}),
    ...(legacyFallback ? { legacy: legacyFallback } : {}),
  }
  // Preserve a flat single-config target if it had no v2 wrapper.
  if (version === undefined && Object.keys(targetDoc).length > 0) return
  await mkdir(dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  await writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
  await rename(tmp, target)
}

/** Merge one legacy per-model perkey preset list into the family preset file (existing names win). */
async function mergeLegacyPresets(source: string, target: string): Promise<void> {
  if (!existsSync(source)) return
  let incoming: unknown
  try {
    incoming = JSON.parse(await readFile(source, 'utf8'))
  } catch {
    return
  }
  if (!Array.isArray(incoming)) return
  let existing: unknown[] = []
  if (existsSync(target)) {
    try {
      const parsed = JSON.parse(await readFile(target, 'utf8'))
      if (Array.isArray(parsed)) existing = parsed
    } catch {
      existing = []
    }
  }
  const seen = new Set(existing.map((item) => (item && typeof item === 'object' ? String((item as { name?: unknown }).name ?? '') : '')))
  let changed = false
  for (const item of incoming) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const name = String((item as { name?: unknown }).name ?? '')
    if (!name || seen.has(name)) continue
    seen.add(name)
    existing.push(item)
    changed = true
  }
  if (!changed) return
  await mkdir(dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  await writeFile(tmp, JSON.stringify(existing, null, 2), 'utf8')
  await rename(tmp, target)
}

/**
 * Shared backend activation for keyboard feature modules.
 *
 * Every keyboard keeps its own module backend (own config folder, own device
 * table, own transport / utilityProcess host); only the implementation is shared
 * through kit. A new keyboard module's `backend.ts` therefore only supplies its
 * transport factory and model constants.
 */
export async function activateKeyboardModule(
  context: ModuleBackendContext,
  options: KeyboardBackendOptions,
): Promise<ModuleBackendExports> {
  const dataDir = moduleDataDir(context)
  if (options.migrateRootConfig) {
    await moveIfMissing(
      join(context.userDataDir, 'device-config.json'),
      join(dataDir, 'device-config.json'),
    )
    await moveIfMissing(
      join(context.userDataDir, 'presets', 'perkey-presets.json'),
      join(dataDir, 'presets', 'perkey-presets.json'),
    )
  }
  if (options.legacyModelDataDirs && options.legacyModelDataDirs.length > 0) {
    const storePath = join(dataDir, 'device-config.json')
    for (const legacyDir of options.legacyModelDataDirs) {
      await mergeLegacyConfigStore(
        join(context.userDataDir, legacyDir, 'device-config.json'),
        storePath,
      )
      await mergeLegacyPresets(
        join(context.userDataDir, legacyDir, 'presets', 'perkey-presets.json'),
        join(dataDir, 'presets', 'perkey-presets.json'),
      )
    }
  }

  const storePath = join(dataDir, 'device-config.json')
  const transport = options.createTransport(storePath, context)
  const deviceService = new DeviceService(transport)
  await deviceService.start()

  const gifService = new GifService(
    join(context.userDataDir, 'gif-library'),
    join(context.resourcesDir, 'gif-samples'),
    options.legacyGifLibraryDirs?.(context, dataDir) ?? [],
    options.legacyGifSampleFiles,
  )
  await gifService.init()

  deviceService.subscribe((devices) => context.emitDeviceChanged(devices))
  deviceService.onScreenProgress((progress) => context.emit('screen.progress', progress))
  deviceService.onInputCaptured((event) => context.emit('input.captured', event))

  const commands = {
    ...createKeyboardModuleCommands({
      deviceService,
      gifService,
      dataDir,
      ledCount: options.ledCount,
      macroSlots: options.macroSlots,
    }),
    ...createKeyboardProfileCommands({
      deviceService,
      dataDir,
      models: () =>
        options.profileModels
          ? options.profileModels()
          : [
              {
                modelKey: basename(dataDir),
                modelName: options.profileModelName ?? context.moduleId,
                resolveKeyLabel: options.profileKeyLabel,
              },
            ],
      emit: (event, payload) => context.emit(event, payload),
    }),
    ...(options.extraCommands?.() ?? {}),
  }

  return {
    commands,
    device: {
      list: () => deviceService.list(),
      refresh: () => deviceService.refresh(),
      setConnected: (deviceId, connected) => deviceService.setConnected(deviceId, connected),
    },
    dispose: async () => {
      gifService.dispose()
      await deviceService.dispose()
    },
  }
}
