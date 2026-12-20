import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Development only: /api requests are proxied to the local Flask backend.
// Production builds must call Render directly through VITE_API_BASE_URL.
// A broken production bundle must never be emitted, so this is a hard failure
// rather than a warning.
// https://vite.dev/config/
function productionApiUrlError(value: string) {
  const url = value.trim()
  if (!url) return 'VITE_API_BASE_URL is missing.'
  if (value !== url) return 'VITE_API_BASE_URL has leading or trailing whitespace.'

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'VITE_API_BASE_URL must be an absolute HTTPS URL with no trailing slash.'
  }
  if (parsed.protocol !== 'https:') return 'VITE_API_BASE_URL must use https://.'
  if (parsed.username || parsed.password || parsed.port) {
    return 'VITE_API_BASE_URL must not contain credentials or a port.'
  }
  if (url.endsWith('/') || parsed.pathname !== '/') {
    return 'VITE_API_BASE_URL must be the backend base URL only, with no trailing slash or path.'
  }
  if (parsed.search || parsed.hash) return 'VITE_API_BASE_URL must not contain a query string or fragment.'

  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || !host.includes('.') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return 'VITE_API_BASE_URL must use a public backend hostname, not localhost or an IP address.'
  }
  if (/^(your-service|example|changeme|placeholder|localhost)(?:\.|$)/.test(host)) {
    return 'VITE_API_BASE_URL still contains a placeholder. Set it to the real Render service URL.'
  }
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')
    || !/^(?!-)[a-z0-9-]+(?:\.(?!-)[a-z0-9-]+)+$/.test(host)) {
    return 'VITE_API_BASE_URL has an invalid hostname.'
  }
  return null
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (mode === 'production') {
    const error = productionApiUrlError(env.VITE_API_BASE_URL ?? '')
    if (error) throw new Error(`CineScope production build refused: ${error}`)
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
