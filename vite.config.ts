import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import handleNetease from './api/netease.ts'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  build: {
    rolldownOptions: { input: ['index.html', 'desktop-lyric.html'] },
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'ctunes-web-api',
      configureServer(server) {
        server.middlewares.use('/api/netease', handleNetease)
      },
      configurePreviewServer(server) {
        server.middlewares.use('/api/netease', handleNetease)
      },
    },
  ],
})
