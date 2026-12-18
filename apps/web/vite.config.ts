import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  // Shown in Settings > General so you can tell which build is running.
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  // '/assets/*' is an app route (asset pages), so build files live under /_app/.
  build: { assetsDir: '_app' },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
