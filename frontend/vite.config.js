import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      buffer: 'buffer/',
    },
  },
  define: {
    // Buffer polyfill for stellar-sdk and bb.js
    'global': 'globalThis',
  },
  optimizeDeps: {
    // Pre-bundle heavy WASM-dependent packages
    exclude: ['@aztec/bb.js'],
  },
  build: {
    target: 'esnext',
  },
})