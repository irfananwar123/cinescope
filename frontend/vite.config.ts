import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Development only: /api requests are proxied to the local Flask backend.
// Production builds use VITE_API_BASE_URL and call Render directly (see
// frontend/.env.example); Cloudflare Pages Functions are no longer involved.
// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5001',
        changeOrigin: true,
      },
    },
  },
})
