import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig } from 'vite'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

export default defineConfig({
  plugins: [
    react(),
    nodePolyfills({
      include: ['buffer'],
      globals: { Buffer: true },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Shim pino CJS → ESM for browser compatibility (used by @aztec/bb.js)
      'pino': path.resolve(__dirname, './src/lib/pino-shim.js'),
    },
  },
  define: {
    'global': 'globalThis',
  },
  optimizeDeps: {
    exclude: [
      '@aztec/bb.js',
      '@noir-lang/noir_js',
      '@noir-lang/acvm_js',
      '@noir-lang/noirc_abi',
      '@noir-lang/types',
    ],
    esbuildOptions: {
      define: { global: 'globalThis' },
    },
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    fs: {
      // Allow serving files from the entire project (needed for node_modules wasm)
      allow: ['..'],
    },
  },
  build: {
    target: 'esnext',
  },
})