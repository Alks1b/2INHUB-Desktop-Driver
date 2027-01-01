import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vite'

const here = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: here,
  resolve: {
    alias: [
      { find: '@shared/config', replacement: resolve(here, 'shared/config.ts') },
      { find: '@shared/device', replacement: resolve(here, 'shared/device.ts') },
      { find: '@shared/gif', replacement: resolve(here, 'shared/gif.ts') },
      { find: '@shared/keyboard-layout', replacement: resolve(here, 'shared/keyboard-layout.ts') },
      { find: '@shared/macro-file', replacement: resolve(here, 'shared/macro-file.ts') },
      { find: '@shared', replacement: resolve(here, '../../src/shared') },
    ],
  },
  build: {
    outDir: resolve(here, '../../../modules/Redragon-KS99-0.1.1/backend'),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        backend: resolve(here, 'main/backend.ts'),
        // Generic SinoWealth G5 Node HID host (same entry drives K98/MK75/K87/K75).
        'hid-host': resolve(here, 'main/node/host-entry.ts'),
        'gif-worker': resolve(here, 'main/gif/gif-worker.ts'),
      },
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
