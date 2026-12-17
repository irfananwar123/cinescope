/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Render backend base URL used by the built frontend (no trailing slash). */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
