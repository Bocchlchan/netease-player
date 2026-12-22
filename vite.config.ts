import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  build: {
    rolldownOptions: { input: ['index.html', 'desktop-lyric.html'] },
  },
  plugins: [react(), tailwindcss()],
  server: {
    watch: {
      ignored: ['**/src-tauri/**', '**/release/**', '**/build/**'],
    },
    proxy: {
      '/api/netease': {
        target: 'https://music.163.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/netease/, ''),
        headers: {
          Referer: 'https://music.163.com',
          Origin: 'https://music.163.com',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
      },
    },
  },
})
