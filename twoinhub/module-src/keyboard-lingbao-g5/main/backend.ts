import { join } from 'node:path'

import type { ModuleBackendContext, ModuleBackendExports } from '@shared/module'

import { findModelDefinition, MODEL_DEFINITIONS } from '@shared/model-data'

import { activateKeyboardModule } from '../../kit/main/backend-kit'
import { layoutKeyLabelResolver } from '../../kit/main/profile-commands'
import { requireNodeKeyboardHost, selectKeyboardTransport } from '../../kit/main/transport-mode'
import { MockTransport } from './transport/mock-transport'
import { NodeHostTransport } from './transport/node-host-transport'
import type { DeviceTransport } from './transport/transport'

function createTransport(storePath: string, context: ModuleBackendContext): DeviceTransport {
  // Hardware uses this module's Node utilityProcess host (`backend/hid-host.cjs`).
  // `mock` is only an explicit offline debugging mode; never fall back to another transport.
  // Read lazily via Reflect so the Vite bundle keeps the runtime env lookup instead of inlining {}.
  const runtimeProcess = Reflect.get(globalThis, 'process') as
    | { env?: Record<string, string | undefined> }
    | undefined
  const mode = selectKeyboardTransport(runtimeProcess?.env ?? {})
  if (mode === 'mock') return new MockTransport(storePath)
  const nodeHostPath = requireNodeKeyboardHost(context.moduleDir)
  return new NodeHostTransport(storePath, {
    nodeHostPath,
    nodeHostEnv: {
      // Generic runtime identity of this module's own host; claims come only from module.json.
      TWOINHUB_MODULE_ID: context.moduleId,
      TWOINHUB_DEVICE_COORDINATION_DIR: join(context.userDataDir, 'device-coordination'),
    },
  })
}

/**
 * Keyboard feature-module Electron backend entry (merged Lingbao G5 family: K75 / K87 / K98 / MK75).
 * Shared device service / GIF pipeline / command map come from module-src/kit;
 * the real HID path is the generic SinoWealth G5 Node host (or explicit mock for offline debugging).
 */
export async function activate(context: ModuleBackendContext): Promise<ModuleBackendExports> {
  return activateKeyboardModule(context, {
    createTransport,
    // All four models share the G5 plane default of 126 LED slots.
    ledCount: 126,
    // 15 user macros M1..M15 (IDLE is table index 0) across the family.
    macroSlots: 15,
    // Legacy per-model module data folders are merged into the family folder on first launch.
    legacyModelDataDirs: ['lingbao-k75', 'lingbao-k87', 'lingbao-k98', 'lingbao-mk75'],
    // One config library + one layout-based key label resolver per model in the family.
    profileModels: () =>
      MODEL_DEFINITIONS.map((definition) => ({
        modelKey: definition.key,
        modelName: definition.displayName,
        resolveKeyLabel: layoutKeyLabelResolver(definition.slots),
        matchesDevice: (device) =>
          findModelDefinition(device.model || device.name).key === definition.key,
      })),
  })
}
