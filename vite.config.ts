import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2023', chunkSizeWarningLimit: 700 },
  test: { testTimeout: 60_000, hookTimeout: 120_000 },
} as import('vite').UserConfig)
