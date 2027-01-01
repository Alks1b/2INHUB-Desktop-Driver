import { join } from 'node:path'

import { KEYBOARD_KEY_SLOTS } from '@shared/keyboard-layout'
import type { ModuleBackendContext, ModuleBackendExports } from '@shared/module'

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
 * Keyboard feature-module Electron backend entry (Redragon KS99).
 * Shared device service / GIF pipeline / command map come from module-src/kit;
 * the real HID path is the generic SinoWealth G5 Node host (or explicit mock for offline debugging).
 */
export async function activate(context: ModuleBackendContext): Promise<ModuleBackendExports> {
  return activateKeyboardModule(context, {
    createTransport,
    // KS99 has 126 LEDs (model ledCount=126, G5 fixed plane 126); matches mock-transport.
    ledCount: 126,
    // KS99 firmware macro area holds 15 user macros M1..M15 (IDLE is table index 0).
    macroSlots: 15,
    profileModelName: '红龙 KS99',
    profileKeyLabel: layoutKeyLabelResolver(KEYBOARD_KEY_SLOTS),
  })
}
