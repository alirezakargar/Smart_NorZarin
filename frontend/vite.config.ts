// vite.config.ts
import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },

  assetsInclude: ['**/*.svg', '**/*.csv'],

  // Proxy settings for development
  server: {
    proxy: {
      // WebSocket proxy – very important for Django Channels
      '/ws': {
        target: 'ws://localhost:8000',     // correct – use ws://
        ws: true,                          // required for WebSocket upgrade
        changeOrigin: true,                // helps with Host header / routing
        secure: false,                     // localhost doesn't use HTTPS
        rewrite: (path) => path,           // optional – usually not needed
      },

      // HTTP API proxy – for REST calls if you add them later
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        secure: false,
        // If your Django API endpoints do NOT start with /api/ → uncomment:
        // rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },

    // Optional but sometimes helpful during development
    host: '0.0.0.0',          // allow access from network / docker host
    port: 5173,               // explicit – default anyway
    strictPort: true,         // fail if port is taken
  },
})