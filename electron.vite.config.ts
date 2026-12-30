import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

export default defineConfig({
  main: {},
  preload: {
    // Con sandbox el preload debe ser CommonJS.
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react()],
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['jassub'] },
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } }
  }
})
