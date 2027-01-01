import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vite'

const here = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: here,
  resolve: {
    alias: [
      { find: '@shared/module', replacement: resolve(here, 'shared/module.ts') },
      { find: '@shared/config', replacement: resolve(here, 'shared/config.ts') },
      { find: '@shared/device', replacement: resolve(here, 'shared/device.ts') },
      { find: '@shared/gif', replacement: resolve(here, 'shared/gif.ts') },
      { find: '@shared/keyboard-layout', replacement: resolve(here, 'shared/keyboard-layout.ts') },
      { find: '@shared/macro-file', replacement: resolve(here, 'shared/macro-file.ts') },
      { find: '@shared', replacement: resolve(here, '../../src/shared') },
    ],
  },
  build: {
    outDir: resolve(here, '../../../modules/VGN-S99-0.1.2/backend'),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        backend: resolve(here, 'main/backend.ts'),
        'gif-worker': resolve(here, 'main/gif/gif-worker.ts'),
        'hid-host': resolve(here, 'main/node/host-entry.ts'),
      },
      // Native deps of the Node HID host (koffi) and audio capture (loopback-capture)
      // resolve at runtime from the Electron app node_modules; never bundle them.
      external: ['electron', 'koffi', 'loopback-capture', /^node:/],
      output: {
        format: 'cjs',
        entryFileNames: '[name].cjs',
        chunkFileNames: 'chunks/[name]-[hash].cjs',
        exports: 'named',
      },
    },
  },
})