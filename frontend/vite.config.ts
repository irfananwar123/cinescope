import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Development only: /api requests are proxied to the local Flask backend.
// Production builds use VITE_API_BASE_URL and call Render directly (see
// frontend/.env.example); Cloudflare Pages Functions are no longer involved.
// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (mode === 'production' && !env.VITE_API_BASE_URL) {
    console.warn(
      'WARNING: VITE_API_BASE_URL is not set. The built frontend will call /api/... on its own origin, which fails on InfinityFree.',
    )
  }
  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5001',
          changeOrigin: true,
        },
      },
    },
  }
})
