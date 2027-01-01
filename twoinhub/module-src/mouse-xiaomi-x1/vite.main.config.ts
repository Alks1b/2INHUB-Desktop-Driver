import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vite'

const here = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: here,
  resolve: {
    alias: [
      { find: '@shared/config', replacement: resolve(here, 'shared/config.ts') },
      { find: '@shared/bindings', replacement: resolve(here, 'shared/bindings.ts') },
      { find: '@shared/macros', replacement: resolve(here, 'shared/macros.ts') },
      { find: '@shared/module-meta', replacement: resolve(here, 'shared/module.ts') },
      { find: '@shared', replacement: resolve(here, '../../src/shared') },
    ],
  },
  build: {
    outDir: resolve(here, '../../../modules/Xiaomi-X1-0.1.0/backend'),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        backend: resolve(here, 'main/backend.ts'),
        'hid-host': resolve(here, 'main/node/host-entry.ts'),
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
