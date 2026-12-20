import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export const getApiProxyTarget = (target = process.env.WPC_API_PROXY_TARGET) =>
  target || 'http://127.0.0.1:4000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    open: true,
    proxy: {
      '/api': {
        target: getApiProxyTarget(),
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      '/api': {
        target: getApiProxyTarget(),
        changeOrigin: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
})
