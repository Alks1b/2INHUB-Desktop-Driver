import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const here = fileURLToPath(new URL('.', import.meta.url))
const coreRendererSrc = resolve(here, '../../src/renderer/src')

export default defineConfig({
  root: here,
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@shared/model-data', replacement: resolve(here, 'shared/model-data.ts') },
      { find: '@shared/keymap-defaults', replacement: resolve(here, 'shared/keymap-defaults.ts') },
      // Shared UI kit comes from the driver SDK and is bundled into the module package.
      { find: '@/components/ui', replacement: resolve(coreRendererSrc, 'components/ui') },
      { find: '@', replacement: resolve(here, 'src') },
      { find: '@shared/config', replacement: resolve(here, 'shared/config.ts') },
      { find: '@shared/device', replacement: resolve(here, 'shared/device.ts') },
      { find: '@shared/gif', replacement: resolve(here, 'shared/gif.ts') },
            { find: '@shared/macro-file', replacement: resolve(here, 'shared/macro-file.ts') },
      { find: '@shared', replacement: resolve(here, '../../src/shared') },
    ],
  },
  build: {
    outDir: resolve(here, '../../../modules/Lingbao-G5-0.1.0/frontend'),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: resolve(here, 'src/entry.tsx'),
      name: '__2INHUB_KEYBOARD_MODULE__',
      formats: ['iife'],
      fileName: () => 'keyboard.js',
      cssFileName: 'keyboard',
    },
    rollupOptions: {
      // React is provided as globals by the driver shell so the module shares the same
      // React instance/hooks dispatcher instead of bundling a second copy.
      external: ['react', 'react-dom', 'react/jsx-runtime'],
      output: {
        globals: {
          react: 'React',
          'react-dom': 'ReactDOM',
          'react/jsx-runtime': 'ReactJSXRuntime',
        },
        inlineDynamicImports: true,
      },
    },
  },
})