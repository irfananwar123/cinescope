import type { Movie, User } from '../types'

let csrfToken = ''
let authMeRequest: Promise<User | null> | null = null
const movieRequests = new Map<string, { expiresAt: number; promise: Promise<Movie> }>()
const curatedRequests = new Map<string, { expiresAt: number; promise: Promise<{ movies: Movie[]; warning?: string | null }> }>()
const searchRequests = new Map<string, Promise<{ Search: Movie[]; totalResults: string }>>()
const REQUEST_FAILURE_COOLDOWN_MS = 5_000
const RATE_LIMIT_COOLDOWN_MS = 30_000

type CuratedResponse = { movies: Movie[]; warning?: string | null }

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function isCuratedResponse(data: unknown): data is CuratedResponse {
  if (
    typeof data !== 'object'
    || data === null
    || !('movies' in data)
    || !Array.isArray(data.movies)
    || ('warning' in data && data.warning !== undefined && data.warning !== null && typeof data.warning !== 'string')
  ) {
    return false
  }
  return data.movies.every((movie: unknown) =>
    typeof movie === 'object'
    && movie !== null
    && 'Title' in movie
    && typeof movie.Title === 'string'
    && (('imdbID' in movie && typeof movie.imdbID === 'string') || ('imdbId' in movie && typeof movie.imdbId === 'string')),
  )
}

function failureCooldown(error: unknown) {
  return error instanceof ApiError && error.status === 429
    ? RATE_LIMIT_COOLDOWN_MS
    : REQUEST_FAILURE_COOLDOWN_MS
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  headers.set('Content-Type', 'application/json')
  if (options.method && options.method !== 'GET' && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken)
  }
  const response = await fetch(path, { ...options, headers, credentials: 'include' })
  const data = await response.json().catch(() => ({ error: `Request failed (${response.status})` }))
  if (!response.ok) {
    const message = response.status === 429
      ? 'The movie service is temporarily rate-limited. Please wait a moment before trying again.'
      : data.error || `Request failed (${response.status})`
    throw new ApiError(message, response.status)
  }
  return data as T
}

export async function me() {
  if (!authMeRequest) {
    authMeRequest = request<{ user: User | null; csrfToken?: string }>('/api/auth/me')
      .then((data) => {
        csrfToken = data.csrfToken || ''
        return data.user
      })
      .catch((error: unknown) => {
        authMeRequest = null
        throw error
      })
  }
  return authMeRequest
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
  const key = params.toString()
  const cachedRequest = searchRequests.get(key)
  if (cachedRequest) return cachedRequest

  const searchRequest = request<{ Search: Movie[]; totalResults: string }>(`/api/movies/search?${params}`)
  searchRequests.set(key, searchRequest)
  searchRequest.then(
    () => {
      if (searchRequests.get(key) === searchRequest) searchRequests.delete(key)
    },
    () => {
      if (searchRequests.get(key) === searchRequest) searchRequests.delete(key)
    },
  )
  return searchRequest
}

export function getMovie(id: string) {
  const cached = movieRequests.get(id)
  if (cached && cached.expiresAt > Date.now()) return cached.promise

  const movieRequest = request<Movie>(`/api/movies/${encodeURIComponent(id)}`)
  const entry = { expiresAt: Date.now() + 6 * 60 * 60 * 1000, promise: movieRequest }
  movieRequests.set(id, entry)
  movieRequest.then(
    () => undefined,
    (error: unknown) => {
      if (movieRequests.get(id) !== entry) return
      entry.expiresAt = Date.now() + failureCooldown(error)
    },
  )
  return movieRequest
}

export function getCurated(section: string) {
  const cached = curatedRequests.get(section)
  if (cached && cached.expiresAt > Date.now()) return cached.promise

  const promise = request<unknown>(`/api/movies/curated?section=${encodeURIComponent(section)}`)
    .then((data) => {
      if (!isCuratedResponse(data)) {
        throw new Error('Invalid curated response from server')
      }
      return data
    })
  curatedRequests.set(section, { expiresAt: Date.now() + 55 * 60 * 1000, promise })
  promise.then((result) => {
    if (result.warning && curatedRequests.get(section)?.promise === promise) {
      curatedRequests.delete(section)
    }
  }, (error: unknown) => {
    const entry = curatedRequests.get(section)
    if (entry?.promise === promise) entry.expiresAt = Date.now() + failureCooldown(error)
  })
  return promise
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
