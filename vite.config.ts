import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import handleNetease from './api/netease.ts'
import { handleDownload, handleLyricScrape, handleTranslate } from './api/tools.ts'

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
        server.middlewares.use('/api/translate', handleTranslate)
        server.middlewares.use('/api/lyrics', handleLyricScrape)
        server.middlewares.use('/api/download', handleDownload)
      },
      configurePreviewServer(server) {
        server.middlewares.use('/api/netease', handleNetease)
        server.middlewares.use('/api/translate', handleTranslate)
        server.middlewares.use('/api/lyrics', handleLyricScrape)
        server.middlewares.use('/api/download', handleDownload)
      },
    },
  ],
})
