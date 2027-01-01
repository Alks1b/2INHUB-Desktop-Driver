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
  return new NodeHostTransport(storePath, { nodeHostPath })
}

/**
 * Keyboard feature-module Electron backend entry (VGN S99).
 * this module chooses its own Node host or explicit mock transport.
 */
export async function activate(context: ModuleBackendContext): Promise<ModuleBackendExports> {
  return activateKeyboardModule(context, {
    createTransport,
    ledCount: 128,
    macroSlots: 16,
    legacyGifLibraryDirs: (_context, dataDir) => [join(dataDir, 'gif-library')],
    // S99's shared library keeps the universal 99-key sample; never prune it.
    legacyGifSampleFiles: ['3月8视频87.gif', '75.gif'],
    profileModelName: 'VGN S99',
    profileKeyLabel: layoutKeyLabelResolver(KEYBOARD_KEY_SLOTS),
  })
}
