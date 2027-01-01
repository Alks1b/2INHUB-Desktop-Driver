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
      { find: '@/components/ui', replacement: resolve(coreRendererSrc, 'components/ui') },
      { find: '@', replacement: resolve(here, 'src') },
      { find: '@shared/config', replacement: resolve(here, 'shared/config.ts') },
      { find: '@shared/bindings', replacement: resolve(here, 'shared/bindings.ts') },
      { find: '@shared/macros', replacement: resolve(here, 'shared/macros.ts') },
      { find: '@shared/module-meta', replacement: resolve(here, 'shared/module.ts') },
      { find: '@shared', replacement: resolve(here, '../../src/shared') },
    ],
  },
  build: {
    outDir: resolve(here, '../../../modules/Xiaomi-X1-0.1.0/frontend'),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: resolve(here, 'src/entry.tsx'),
      name: '__2INHUB_MOUSE_MODULE__',
      formats: ['iife'],
      fileName: () => 'mouse.js',
      cssFileName: 'mouse',
    },
    rollupOptions: {
      // React instances are provided by the driver shell (see keyboard module vite.config.ts).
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
