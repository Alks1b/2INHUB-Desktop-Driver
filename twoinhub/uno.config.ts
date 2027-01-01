import { defineConfig, presetUno } from 'unocss'

export default defineConfig({
  presets: [presetUno()],
  content: {
    pipeline: {
      include: [/\.(ts|tsx|html)($|\?)/],
    },
  },
})