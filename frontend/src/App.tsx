import { useEffect, useState, type FormEvent } from 'react'
import { BrowserRouter, Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { Bookmark, Heart, Menu, Search, Share2, UserRound, X } from 'lucide-react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { account, auth, getCurated, getMovie, searchMovies } from './services/api'
import type { Movie } from './types'
import './App.css'

const posterUrl = (movie: Movie) =>
  movie.Poster && movie.Poster !== 'N/A' ? movie.Poster : '/poster-fallback.svg'

function Header() {
  const { user, setUser } = useAuth()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const value = query.trim()
    if (value) navigate(`/search?q=${encodeURIComponent(value)}`)
  }
  const logout = async () => {
    await auth.logout()
    setUser(null)
  }
  return (
    <header className="header">
      <Link className="brand" to="/" aria-label="CineScope home"><span>CINE</span>SCOPE</Link>
      <nav className={open ? 'nav open' : 'nav'} aria-label="Main navigation">
        <Link to="/" onClick={() => setOpen(false)}>Home</Link>
        <Link to="/search?type=movie" onClick={() => setOpen(false)}>Movies</Link>
        <Link to="/search?type=series" onClick={() => setOpen(false)}>TV Series</Link>
      </nav>
      <form className="searchbar" onSubmit={submit}>
        <Search size={17} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search movies" aria-label="Search movies" />
      </form>
      <div className="header-actions">
        {user ? (
          <>
            <Link className="profile-link" to="/dashboard"><UserRound size={18} /><span>{user.name.split(' ')[0]}</span></Link>
            <button className="text-button" onClick={logout}>Log out</button>
          </>
        ) : (
          <>
            <Link className="text-button" to="/login">Log in</Link>
            <Link className="primary-button small" to="/register">Join now</Link>
          </>
        )}
        <button className="menu-button" onClick={() => setOpen(!open)} aria-label="Toggle menu">{open ? <X /> : <Menu />}</button>
      </div>
    </header>
  )
}

function PosterCard({ movie }: { movie: Movie }) {
  const id = movie.imdbID || movie.imdbId
  if (!id) return null
  return (
    <Link className="poster-card" to={`/movie/${movie.Title?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${id}`}>
      <div className="poster-wrap">
        <img src={posterUrl(movie)} alt={`${movie.Title} poster`} loading="lazy" />
        <div className="poster-shade" />
        {movie.imdbRating && <span className="rating">★ {movie.imdbRating}</span>}
      </div>
      <h3>{movie.Title}</h3>
      <p>{movie.Year}{movie.Type ? ` · ${movie.Type === 'series' ? 'Series' : 'Movie'}` : ''}</p>
    </Link>
  )
}

function MovieRow({ title, section, label }: { title: string; section: string; label?: string }) {
  const [movies, setMovies] = useState<Movie[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    getCurated(section).then(setMovies).finally(() => setLoading(false))
  }, [section])
  return (
    <section className="movie-section">
      <div className="section-heading"><div><h2>{title}</h2>{label && <span>{label}</span>}</div></div>
      <div className="poster-row">
        {loading ? Array.from({ length: 6 }, (_, i) => <div className="poster-card skeleton" key={i}><div /><h3 /><p /></div>) :
          movies.map((movie) => <PosterCard key={movie.imdbID} movie={movie} />)}
      </div>
    </section>
  )
}

function Home() {
  const [hero, setHero] = useState<Movie | null>(null)
  useEffect(() => { getMovie('tt0468569').then(setHero).catch(() => undefined) }, [])
  return (
    <main>
      {hero ? (
        <section className="hero" style={{ backgroundImage: `linear-gradient(90deg, rgba(7,8,12,.98) 18%, rgba(7,8,12,.55) 60%, rgba(7,8,12,.15)), linear-gradient(0deg, #08090d 0%, transparent 35%), url(${posterUrl(hero).replace('300.jpg', '800.jpg')})` }}>
          <div className="hero-content">
            <span className="eyebrow">EDITOR'S CINEMATIC PICK</span>
            <h1>{hero.Title}</h1>
            <p className="hero-meta">{hero.Year} · {hero.Rated} · {hero.Runtime}</p>
            <p className="hero-plot">{hero.Plot}</p>
            <div className="hero-actions">
              <Link className="primary-button" to={`/movie/${hero.Title?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${hero.imdbID}`}>View details</Link>
              {hero.imdbRating && <span className="hero-rating">★ <strong>{hero.imdbRating}</strong><small>IMDb</small></span>}
            </div>
          </div>
        </section>
      ) : <div className="hero hero-loading" />}
      <div className="content">
        <MovieRow title="Featured Picks" section="picks" label="Curated selection" />
        <MovieRow title="Popular Movie Discoveries" section="featured" label="Curated selection" />
        <MovieRow title="Top Rated" section="topRated" label="Curated selection" />
        <MovieRow title="Recently Released" section="featured" label="Curated selection" />
        <MovieRow title="Action" section="action" label="Curated selection" />
        <MovieRow title="Comedy" section="comedy" label="Curated selection" />
        <MovieRow title="Horror" section="horror" label="Curated selection" />
        <MovieRow title="Thriller" section="thriller" label="Curated selection" />
        <MovieRow title="Romance" section="romance" label="Curated selection" />
        <MovieRow title="Science Fiction" section="scifi" label="Curated selection" />
      </div>
    </main>
  )
}

function SearchPage() {
  const params = new URLSearchParams(window.location.search)
  const [query, setQuery] = useState(params.get('q') || '')
  const [type, setType] = useState(params.get('type') || '')
  const [year, setYear] = useState(params.get('year') || '')
  const [results, setResults] = useState<Movie[]>([])
  const [total, setTotal] = useState('0')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const run = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!query.trim()) return
    setLoading(true); setError('')
    navigate(`/search?q=${encodeURIComponent(query)}&type=${type}&year=${year}`)
    try {
      const data = await searchMovies(query, year, type)
      setResults(data.Search || []); setTotal(data.totalResults)
    } catch (e) { setError(e instanceof Error ? e.message : 'Search failed'); setResults([]) }
    finally { setLoading(false) }
  }
  useEffect(() => {
    if (query) run()
  }, [])
  return (
    <main className="inner-page">
      <h1>Search CineScope</h1>
      <form className="filter-bar" onSubmit={run}>
        <label><span>Title</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Movie or series title" /></label>
        <label><span>Year</span><input value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="2024" /></label>
        <label><span>Type</span><select value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option><option value="movie">Movie</option><option value="series">Series</option></select></label>
        <button className="primary-button" type="submit">Search</button>
      </form>
      {error && <div className="error-box">{error}</div>}
      {loading ? <div className="results-grid">{Array.from({ length: 10 }, (_, i) => <div className="skeleton-grid" key={i} />)}</div> :
        results.length ? <><p className="result-count">{total} result(s)</p><div className="results-grid">{results.map((movie) => <PosterCard key={movie.imdbID} movie={movie} />)}</div></> :
        query ? <p className="empty-state">No matching titles found.</p> : null}
    </main>
  )
}

function MovieDetail() {
  const { slug } = useParams()
  const id = slug?.match(/(tt\d+)$/)?.[1]
  const [movie, setMovie] = useState<Movie | null>(null)
  const [error, setError] = useState('')
  const { user } = useAuth()
  useEffect(() => {
    if (!id) { setError('Invalid movie link'); return }
    getMovie(id).then((data) => { setMovie(data); document.title = `${data.Title} (${data.Year}) | CineScope`; if (user) account.recordHistory(id).catch(() => undefined) }).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load'))
  }, [id, user])
  const save = async (kind: 'favorites' | 'watchlist') => {
    if (!user) return
    if (kind === 'favorites') await account.addFavorite(id!)
    else await account.addWatchlist(id!)
  }
  const share = async () => { await navigator.clipboard?.writeText(window.location.href) }
  if (error) return <main className="inner-page"><div className="error-box">{error}</div></main>
  if (!movie) return <main className="detail-skeleton" />
  return (
    <main className="detail-page" style={{ backgroundImage: `linear-gradient(90deg, rgba(7,8,12,.98) 5%, rgba(7,8,12,.82) 48%, rgba(7,8,12,.65)), url(${posterUrl(movie)})` }}>
      <div className="detail-grid">
        <img className="detail-poster" src={posterUrl(movie)} alt={`${movie.Title} poster`} />
        <div className="detail-copy">
          <span className="eyebrow">{movie.Genre}</span>
          <h1>{movie.Title}</h1>
          <div className="detail-meta"><span>{movie.Year}</span><span>{movie.Rated}</span><span>{movie.Runtime}</span></div>
          {movie.imdbRating && <div className="detail-rating"><strong>★ {movie.imdbRating}</strong><span>{movie.imdbVotes} IMDb votes</span></div>}
          <p className="detail-plot">{movie.Plot}</p>
          <dl className="facts">
            {['Director', 'Writer', 'Actors', 'Language', 'Country', 'Awards'].map((label) => {
              const value = movie[label as keyof Movie]
              return value ? <div key={label}><dt>{label}</dt><dd>{String(value)}</dd></div> : null
            })}
          </dl>
          <div className="detail-actions">
            {user ? <>
              <button className="primary-button" onClick={() => save('favorites')}><Heart size={17} /> Favourite</button>
              <button className="secondary-button" onClick={() => save('watchlist')}><Bookmark size={17} /> Watchlist</button>
            </> : <Link className="primary-button" to="/login">Log in to save</Link>}
            <button className="icon-button" onClick={share} aria-label="Share movie"><Share2 size={18} /></button>
            {movie.imdbID && <a className="secondary-button" href={`https://www.imdb.com/title/${movie.imdbID}/`} target="_blank" rel="noreferrer">View on IMDb</a>}
          </div>
        </div>
      </div>
    </main>
  )
}

function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setLoading(true)
    try {
      const user = mode === 'login'
        ? await auth.login({ email, password })
        : await auth.register({ name, email, password, passwordConfirmation: confirmation })
      setUser(user); navigate('/dashboard')
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to continue') }
    finally { setLoading(false) }
  }
  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <Link className="brand auth-brand" to="/"><span>CINE</span>SCOPE</Link>
        <h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p>{mode === 'login' ? 'Continue building your personal watchlist.' : 'Save favourites and keep track of what you want to watch.'}</p>
        {mode === 'register' && <label>Name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required /></label>}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required /></label>
        {mode === 'register' && <label>Confirm password<input type="password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="new-password" required /></label>}
        {error && <div className="error-box">{error}</div>}
        <button className="primary-button auth-submit" disabled={loading}>{loading ? 'Please wait...' : mode === 'login' ? 'Log in' : 'Create account'}</button>
        <p className="auth-switch">{mode === 'login' ? 'New to CineScope?' : 'Already have an account?' } <Link to={mode === 'login' ? '/register' : '/login'}>{mode === 'login' ? 'Join now' : 'Log in'}</Link></p>
      </form>
    </main>
  )
}

function Dashboard() {
  const { user, setUser } = useAuth()
  const [favorites, setFavorites] = useState<Movie[]>([])
  const [watchlist, setWatchlist] = useState<Movie[]>([])
  const [history, setHistory] = useState<Movie[]>([])
  useEffect(() => {
    if (!user) return
    account.favorites().then((data) => setFavorites(data.items)).catch(() => undefined)
    account.watchlist().then((data) => setWatchlist(data.items)).catch(() => undefined)
    account.history().then((data) => setHistory(data.items)).catch(() => undefined)
  }, [user])
  if (!user) return <main className="inner-page"><div className="empty-state">Please <Link to="/login">log in</Link> to view your dashboard.</div></main>
  const logout = async () => { await auth.logout(); setUser(null) }
  const remove = async (kind: 'favorites' | 'watchlist', id: string) => {
    if (kind === 'favorites') { await account.removeFavorite(id); setFavorites((items) => items.filter((item) => (item.imdbID || item.imdbId) !== id)) }
    else { await account.removeWatchlist(id); setWatchlist((items) => items.filter((item) => (item.imdbID || item.imdbId) !== id)) }
  }
  const List = ({ items, kind }: { items: Movie[]; kind: 'favorites' | 'watchlist' }) => (
    <div className="dashboard-list">
      {items.map((movie) => {
        const id = movie.imdbID || movie.imdbId || ''
        return <div className="dashboard-item" key={id}>
          <img src={posterUrl(movie)} alt="" />
          <div><strong>{movie.Title || id}</strong><span>{movie.Year}</span></div>
          <button onClick={() => remove(kind, id)} aria-label={`Remove ${movie.Title || id}`}>Remove</button>
        </div>
      })}
      {!items.length && <p className="muted">No titles saved yet.</p>}
    </div>
  )
  return (
    <main className="inner-page dashboard">
      <aside className="profile-card">
        <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>
        <h1>{user.name}</h1><p>{user.email}</p>
        <button className="secondary-button" onClick={logout}>Log out</button>
      </aside>
      <div className="dashboard-content">
        <section><div className="section-heading"><h2>Favourite movies</h2></div><List items={favorites} kind="favorites" /></section>
        <section><div className="section-heading"><h2>My watchlist</h2></div><List items={watchlist} kind="watchlist" /></section>
        <section><div className="section-heading"><h2>Recently viewed</h2></div>
          <div className="poster-row recent-row">{history.map((movie) => <PosterCard key={movie.imdbID || movie.imdbId} movie={movie} />)}{!history.length && <p className="muted">No viewing history yet.</p>}</div>
        </section>
      </div>
    </main>
  )
}

function Footer() {
  return (
    <footer>
      <div className="footer-brand"><Link className="brand" to="/"><span>CINE</span>SCOPE</Link><p>A curated path through cinema.</p></div>
      <div><h3>Explore</h3><Link to="/search?type=movie">Movies</Link><Link to="/search?type=series">TV Series</Link></div>
      <div><h3>CineScope</h3><Link to="/about">About</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><a href="mailto:hello@cinescope.app">Contact</a></div>
      <p className="copyright">© {new Date().getFullYear()} CineScope</p>
    </footer>
  )
}

function NotFound() {
  return <main className="inner-page"><h1>Page not found</h1><Link className="primary-button" to="/">Return home</Link></main>
}

function Layout() {
  return (
    <AuthProvider>
      <Header />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/movie/:slug" element={<MovieDetail />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/about" element={<main className="inner-page info-page"><h1>About CineScope</h1><p>CineScope is a legal movie discovery platform for exploring films and series through the OMDb database.</p></main>} />
        <Route path="/privacy" element={<main className="inner-page info-page"><h1>Privacy</h1><p>Account data is stored in MongoDB. OMDb credentials remain on the backend.</p></main>} />
        <Route path="/terms" element={<main className="inner-page info-page"><h1>Terms</h1><p>CineScope provides discovery information only and does not offer piracy or unauthorised streaming.</p></main>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer />
    </AuthProvider>
  )
}

export default function App() {
  return <BrowserRouter><Layout /></BrowserRouter>
}
