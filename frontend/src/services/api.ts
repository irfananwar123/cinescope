import type { Movie, User } from '../types'

let csrfToken = ''

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  headers.set('Content-Type', 'application/json')
  if (options.method && options.method !== 'GET' && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken)
  }
  const response = await fetch(path, { ...options, headers, credentials: 'include' })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'Request failed')
  return data as T
}

export async function me() {
  const data = await request<{ user: User | null; csrfToken?: string }>('/api/auth/me')
  csrfToken = data.csrfToken || ''
  return data.user
}

export const auth = {
  register: (body: { name: string; email: string; password: string; passwordConfirmation: string }) =>
    request<{ user: User; csrfToken: string }>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }).then((data) => { csrfToken = data.csrfToken; return data.user }),
  login: (body: { email: string; password: string }) =>
    request<{ user: User; csrfToken: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }).then((data) => { csrfToken = data.csrfToken; return data.user }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: '{}' }),
}

export async function searchMovies(title: string, year = '', type = '', page = 1) {
  const params = new URLSearchParams({ title, page: String(page) })
  if (year) params.set('year', year)
  if (type) params.set('type', type)
  return request<{ Search: Movie[]; totalResults: string }>(`/api/movies/search?${params}`)
}

export function getMovie(id: string) {
  return request<Movie>(`/api/movies/${encodeURIComponent(id)}`)
}

export async function getCurated(section: string) {
  const data = await request<{ ids: string[] }>(`/api/movies/curated?section=${encodeURIComponent(section)}`)
  const unique = [...new Set(data.ids)]
  const movies = await Promise.all(unique.map((id) => getMovie(id).catch(() => null)))
  return movies.filter((movie): movie is Movie => Boolean(movie))
}

function userRequest<T>(path: string, method = 'GET', body?: unknown) {
  return request<T>(path, { method, body: body ? JSON.stringify(body) : undefined })
}

export const account = {
  favorites: () => userRequest<{ items: Movie[] }>('/api/user/favorites'),
  addFavorite: (imdbId: string) => userRequest('/api/user/favorites', 'POST', { imdbId }),
  removeFavorite: (imdbId: string) => userRequest(`/api/user/favorites/${imdbId}`, 'DELETE'),
  watchlist: () => userRequest<{ items: Movie[] }>('/api/user/watchlist'),
  addWatchlist: (imdbId: string) => userRequest('/api/user/watchlist', 'POST', { imdbId }),
  removeWatchlist: (imdbId: string) => userRequest(`/api/user/watchlist/${imdbId}`, 'DELETE'),
  history: () => userRequest<{ items: Movie[] }>('/api/user/history'),
  recordHistory: (imdbId: string) => userRequest('/api/user/history', 'POST', { imdbId }),
}
