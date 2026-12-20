import { memo, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Heart, LoaderCircle, Menu, Play, Plus, Search, Share2, Shuffle, UserRound, X } from 'lucide-react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { account, auth, getCurated, getMovie, searchMovies } from './services/api'
import type { Movie } from './types'
import './App.css'

const posterUrl = (movie: Movie) =>
  movie.Poster && movie.Poster !== 'N/A' ? movie.Poster : '/poster-fallback.svg'

const heroPosterUrl = (movie: Movie) =>
  posterUrl(movie).replace(/_V1_SX\d+/, '_V1_SX3000')

const movieLink = (movie: Movie) => {
  const id = movie.imdbID || movie.imdbId
  return id ? `/movie/${id}` : '/'
}

const HERO_FALLBACK_ID = 'tt0468569'
const SITE_URL = 'https://moviees.free.je'

function upsertMeta(attribute: 'name' | 'property', key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.appendChild(element)
  }
  element.setAttribute('content', content)
}

function usePageMeta({ title, description, path = '/', jsonLd, noindex = false }: {
  title: string
  description?: string
  path?: string
  jsonLd?: Record<string, unknown> | null
  noindex?: boolean
}) {
  const jsonLdText = jsonLd ? JSON.stringify(jsonLd) : ''
  useEffect(() => {
    document.title = title
    if (description) {
      upsertMeta('name', 'description', description)
      upsertMeta('property', 'og:description', description)
      upsertMeta('name', 'twitter:description', description)
    }
    upsertMeta('name', 'robots', noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large')
    upsertMeta('property', 'og:title', title)
    upsertMeta('name', 'twitter:title', title)
    const canonicalUrl = `${SITE_URL}${path}`
    upsertMeta('property', 'og:url', canonicalUrl)

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.href = canonicalUrl

    const scriptId = 'page-json-ld'
    let script = document.getElementById(scriptId) as HTMLScriptElement | null
    if (!jsonLdText) {
      script?.remove()
      return
    }
    if (!script) {
      script = document.createElement('script')
      script.id = scriptId
      script.type = 'application/ld+json'
      document.head.appendChild(script)
    }
    script.textContent = jsonLdText
  }, [title, description, path, jsonLdText, noindex])
}

function breadcrumbList(items: Array<{ label: string; path: string }>) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.label,
      item: `${SITE_URL}${item.path}`,
    })),
  }
}

function Breadcrumbs({ items }: { items: Array<{ label: string; to?: string }> }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link to="/">Home</Link>
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`}>
          <ChevronRight size={13} aria-hidden="true" />
          {item.to ? <Link to={item.to}>{item.label}</Link> : <span aria-current={index === items.length - 1 ? 'page' : undefined}>{item.label}</span>}
        </span>
      ))}
    </nav>
  )
}

function Brand({ className = 'brand' }: { className?: string }) {
  return (
    <Link className={className} to="/" aria-label="CineScope home">
      <img className="brand-logo" src="/logo.svg" alt="" />
    </Link>
  )
}

function Header() {
  const { user, setUser } = useAuth()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [scrolled, setScrolled] = useState(false)
  const searchInput = useRef<HTMLInputElement | null>(null)
  const navigate = useNavigate()
  const location = useLocation()
  useEffect(() => {
    const updateHeader = () => setScrolled(window.scrollY > 24)
    updateHeader()
    window.addEventListener('scroll', updateHeader, { passive: true })
    return () => window.removeEventListener('scroll', updateHeader)
  }, [])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        searchInput.current?.focus()
      }
      if (event.key === 'Escape' && document.activeElement === searchInput.current) {
        setQuery('')
        searchInput.current?.blur()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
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
    <header className={scrolled ? 'header scrolled' : 'header'}>
      <Brand />
      <nav className={open ? 'nav open' : 'nav'} aria-label="Main navigation">
        <Link className={location.pathname === '/' ? 'active' : ''} to="/" onClick={() => setOpen(false)}>Home</Link>
        <Link className={location.pathname === '/search' && location.search.includes('type=movie') ? 'active' : ''} to="/search?type=movie" onClick={() => setOpen(false)}>Movies</Link>
        <Link className={location.pathname === '/search' && location.search.includes('type=series') ? 'active' : ''} to="/search?type=series" onClick={() => setOpen(false)}>TV Series</Link>
      </nav>
      <form className="searchbar" onSubmit={submit} role="search">
        <Search size={17} aria-hidden="true" />
        <input
          ref={searchInput}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search movies"
          aria-label="Search movies"
          aria-keyshortcuts="/"
          autoComplete="off"
        />
        <kbd className="search-shortcut" aria-hidden="true">/</kbd>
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

const PosterCard = memo(function PosterCard({ movie, priority = false, rank }: {
  movie: Movie
  priority?: boolean
  rank?: number
}) {
  const id = movie.imdbID || movie.imdbId
  if (!id) return null
  return (
    <Link className="poster-card" to={movieLink(movie)}>
      <div className="poster-wrap">
        <img
          src={posterUrl(movie)}
          alt={`${movie.Title} poster`}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
        />
        <div className="poster-shade" />
        {rank && <span className="rank-badge" aria-hidden="true">{rank}</span>}
        {movie.imdbRating && <span className="rating">★ {movie.imdbRating}</span>}
        <div className="poster-hover">
          <div className="poster-hover-actions">
            <span className="poster-action play" aria-hidden="true"><Play size={15} fill="currentColor" /></span>
            <span className="poster-action" aria-hidden="true"><Plus size={16} /></span>
            <span className="poster-action chevron" aria-hidden="true"><ChevronDown size={16} /></span>
          </div>
          <strong>{movie.Title}</strong>
          <span>{movie.Year}{movie.Type ? ` · ${movie.Type === 'series' ? 'Series' : 'Movie'}` : ''}</span>
        </div>
      </div>
      <h3>{movie.Title}</h3>
      <p>{movie.Year}{movie.Type ? ` · ${movie.Type === 'series' ? 'Series' : 'Movie'}` : ''}</p>
    </Link>
  )
})

const BROWSE_TAGS = [
  { label: 'Editors’ picks', section: 'picks' },
  { label: 'Action', section: 'action' },
  { label: 'Adventure', section: 'adventure' },
  { label: 'Animation', section: 'animation' },
  { label: 'Biography', section: 'biography' },
  { label: 'Bollywood', section: 'bollywood' },
  { label: 'Comedy', section: 'comedy' },
  { label: 'Crime', section: 'crime' },
  { label: 'Documentary', section: 'documentary' },
  { label: 'Drama', section: 'drama' },
  { label: 'Family', section: 'family' },
  { label: 'Fantasy', section: 'fantasy' },
  { label: 'Hollywood', section: 'hollywood' },
  { label: 'Horror', section: 'horror' },
  { label: 'Mystery', section: 'mystery' },
  { label: 'Romance', section: 'romance' },
  { label: 'Sci-Fi', section: 'scifi' },
  { label: 'Thriller', section: 'thriller' },
  { label: 'War', section: 'war' },
  { label: 'Western', section: 'western' },
  { label: 'World cinema', section: 'world' },
  { label: 'Top rated', section: 'topRated' },
] as const

const POPULAR_SEARCHES = ['Inception', 'The Dark Knight', 'Interstellar', 'The Godfather', 'Breaking Bad', 'Stranger Things']
const FINDER_KEYWORDS = ['thief', 'heist', 'robbery', 'con', 'stolen', 'detective', 'space', 'war', 'love', 'haunted']
const YEAR_CHIPS = ['2024', '2023', '2022', '2021', '2020', '2015', '2010', '2000', '1990']

const GENRE_BLURBS: Record<string, string> = {
  picks: 'Editor-picked films and series worth starting with tonight.',
  action: 'Fast chases, big stakes and high-energy blockbusters.',
  adventure: 'Epic journeys, quests and world-spanning stories.',
  animation: 'Animated features for every age, from classics to modern favourites.',
  biography: 'True stories about real people, careers and turning points.',
  bollywood: 'Hindi-language hits from Mumbai cinema, old and new.',
  comedy: 'Feel-good laughs, sitcoms and comic classics.',
  crime: 'Heists, mob dramas, detectives and dark underworlds.',
  documentary: 'Real-world stories, people and subjects on film.',
  drama: 'Character-driven stories with emotional weight.',
  family: 'Titles made for watching together across generations.',
  fantasy: 'Magic, mythical worlds and larger-than-life adventures.',
  hollywood: 'Popular English-language films from the major studios.',
  horror: 'Scares, suspense and supernatural chillers.',
  mystery: 'Whodunits, puzzles and stories built around secrets.',
  romance: 'Love stories, relationships and romantic classics.',
  scifi: 'Space, the future and speculative worlds.',
  thriller: 'Tense, edge-of-your-seat stories full of twists.',
  war: 'Conflict, history and the human cost of war.',
  western: 'Frontier tales, gunslingers and classic Westerns.',
  world: 'Award-winning films from Korea, Japan, Brazil, France, Spain and beyond.',
  topRated: 'The highest-rated titles in the CineScope catalogue.',
}

function TagRail({ compact = false }: { compact?: boolean }) {
  return (
    <section className={compact ? 'tag-rail compact' : 'tag-rail'} aria-label="Browse by tag">
      <div className="section-heading">
        <div>
          <h2>{compact ? 'Popular tags' : 'Explore by mood'}</h2>
          <span>One-click curated collections</span>
        </div>
        <Link className="section-link" to="/browse?tag=picks">Browse all <ChevronRight size={15} aria-hidden="true" /></Link>
      </div>
      <div className="tag-list">
        {BROWSE_TAGS.map((tag) => (
          <Link className="tag-chip" key={tag.section} to={`/browse?tag=${tag.section}`}>
            {tag.label}
          </Link>
        ))}
      </div>
    </section>
  )
}

const GenreGrid = memo(function GenreGrid() {
  return (
    <section className="genre-section" aria-labelledby="genre-heading">
      <div className="section-heading">
        <div>
          <h2 id="genre-heading">Every genre, one place</h2>
          <span>Movies and TV series across the full catalogue</span>
        </div>
      </div>
      <div className="genre-grid">
        {BROWSE_TAGS.map((tag) => (
          <Link className="genre-card" key={tag.section} to={`/browse?tag=${tag.section}`}>
            <span>{tag.label}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </section>
  )
})

function GenresPage() {
  usePageMeta({
    title: 'All movie and TV genres | CineScope',
    description: 'Browse every CineScope genre: action, comedy, horror, romance, sci-fi, thriller, animation, documentary, family, fantasy, crime, war, western and more.',
    path: '/genres',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        breadcrumbList([{ label: 'Home', path: '/' }, { label: 'Genres', path: '/genres' }]),
        {
          '@type': 'CollectionPage',
          name: 'All movie and TV genres',
          url: `${SITE_URL}/genres`,
          hasPart: BROWSE_TAGS.map((tag) => ({
            '@type': 'CollectionPage',
            name: tag.label,
            url: `${SITE_URL}/browse?tag=${tag.section}`,
          })),
        },
      ],
    },
  })
  return (
    <main className="inner-page genres-page">
      <Breadcrumbs items={[{ label: 'Genres' }]} />
      <span className="eyebrow"><span className="eyebrow-mark">C</span> FULL CATALOGUE</span>
      <h1>Every genre on CineScope</h1>
      <p className="hero-plot">Pick a mood and jump straight into a curated collection. Each genre links to movies and TV series with posters, ratings and details.</p>
      <div className="genre-directory">
        {BROWSE_TAGS.map((tag) => (
          <Link className="genre-directory-card" key={tag.section} to={`/browse?tag=${tag.section}`}>
            <h2>{tag.label}</h2>
            <p>{GENRE_BLURBS[tag.section]}</p>
            <span>Explore {tag.label} <ChevronRight size={15} aria-hidden="true" /></span>
          </Link>
        ))}
      </div>
    </main>
  )
}

const MovieRow = memo(function MovieRow({ title, section, label, priority = false, ranked = false }: {
  title: string
  section: string
  label?: string
  priority?: boolean
  ranked?: boolean
}) {
  const sectionRef = useRef<HTMLElement | null>(null)
  const rowRef = useRef<HTMLDivElement | null>(null)
  const [movies, setMovies] = useState<Movie[]>([])
  const [shouldLoad, setShouldLoad] = useState(() => priority || !('IntersectionObserver' in window))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')

  useEffect(() => {
    if (priority || !('IntersectionObserver' in window)) return
    const sectionElement = sectionRef.current
    if (!sectionElement) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setShouldLoad(true)
        observer.disconnect()
      }
    }, { rootMargin: '100px 0px' })
    observer.observe(sectionElement)
    return () => observer.disconnect()
  }, [priority])

  useEffect(() => {
    if (!shouldLoad) return
    let active = true
    getCurated(section)
      .then((result) => {
        if (!active) return
        setMovies(result.movies)
        setWarning(result.warning || '')
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load curated titles')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [section, shouldLoad])
  const scrollRow = (direction: -1 | 1) => {
    const element = rowRef.current
    if (!element) return
    element.scrollBy({ left: direction * Math.max(element.clientWidth * .8, 240), behavior: 'smooth' })
  }
  return (
    <section className="movie-section" ref={sectionRef}>
      <div className="section-heading">
        <div><h2>{title}</h2>{label && <span>{label}</span>}</div>
        <div className="row-controls">
          <button type="button" className="row-arrow" onClick={() => scrollRow(-1)} aria-label={`Scroll ${title} left`}><ChevronLeft size={18} /></button>
          <button type="button" className="row-arrow" onClick={() => scrollRow(1)} aria-label={`Scroll ${title} right`}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="poster-row" ref={rowRef} tabIndex={0} aria-label={`${title} titles`}>
        {loading || !shouldLoad ? Array.from({ length: 6 }, (_, i) => <div className="poster-card skeleton" key={i}><div /><h3 /><p /></div>) :
          movies.length ? movies.map((movie, index) => (
            <PosterCard
              key={movie.imdbID || movie.imdbId}
              movie={movie}
              priority={priority && index === 0}
              rank={ranked && index < 10 ? index + 1 : undefined}
            />
          )) :
            <p className={error ? 'error-box' : 'empty-state'}>{error || 'No curated titles are available right now.'}</p>}
      </div>
      {warning && <p className="api-warning" role="status">{warning}</p>}
    </section>
  )
})

function Home() {
  usePageMeta({
    title: 'CineScope | Discover Movies and TV Series',
    description: 'Discover movies and TV series, explore IMDb details, and save favourites, watchlists and viewing history with CineScope.',
    path: '/',
  })
  const [slides, setSlides] = useState<Movie[]>([])
  const [heroIndex, setHeroIndex] = useState(0)
  const [heroError, setHeroError] = useState('')
  const [paused, setPaused] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    let mounted = true
    const load = async () => {
      try {
        const result = await getCurated('picks')
        const list = result.movies.filter((movie) => movie.imdbID || movie.imdbId).slice(0, 5)
        if (!list.length) throw new Error('No featured titles')
        if (mounted) setSlides(list)
      } catch {
        try {
          const movie = await getMovie(HERO_FALLBACK_ID)
          if (mounted) setSlides([movie])
        } catch (cause: unknown) {
          if (mounted) setHeroError(cause instanceof Error ? cause.message : 'Unable to load featured movie')
        }
      }
    }
    void load()
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (slides.length < 2 || paused) return
    const timer = window.setInterval(() => setHeroIndex((index) => (index + 1) % slides.length), 7000)
    return () => window.clearInterval(timer)
  }, [slides.length, paused])

  const hero = slides[heroIndex]
  const move = (step: number) => setHeroIndex((index) => (index + step + slides.length) % slides.length)
  const surprise = () => {
    if (!slides.length) return
    const pick = slides[Math.floor(Math.random() * slides.length)]
    navigate(movieLink(pick))
  }

  return (
    <main>
      {hero ? (
        <section
          className="hero"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          <img className="hero-backdrop" src={heroPosterUrl(hero)} alt="" aria-hidden="true" />
          <img className="hero-background" src={heroPosterUrl(hero)} alt="" aria-hidden="true" loading="eager" fetchPriority="high" decoding="sync" />
          <div className="hero-content" key={hero.imdbID || hero.imdbId}>
            <div className="hero-kicker">
              <span className="eyebrow"><span className="eyebrow-mark">C</span> CURATED FEATURE</span>
              <span className="hero-kind">{hero.Type === 'series' ? 'SERIES' : 'MOVIE'}</span>
            </div>
            <h1>{hero.Title}</h1>
            <p className="hero-meta">
              {hero.Year && <span>{hero.Year}</span>}
              {hero.Rated && <span className="rated">{hero.Rated}</span>}
              {hero.Runtime && <span>{hero.Runtime}</span>}
              {hero.Genre && <span className="genre">{hero.Genre.split(',')[0].trim()}</span>}
            </p>
            <p className="hero-plot">{hero.Plot}</p>
            <div className="hero-actions">
              <Link className="primary-button" to={movieLink(hero)}><Play size={18} fill="currentColor" /> View details</Link>
              <Link className="secondary-button hero-more" to={movieLink(hero)}>More info <ChevronDown size={18} /></Link>
              <button className="secondary-button hero-more" type="button" onClick={surprise}><Shuffle size={16} /> Surprise me</button>
              {hero.imdbRating && <span className="hero-rating">★ <strong>{hero.imdbRating}</strong><small>IMDb</small></span>}
            </div>
          </div>
          {slides.length > 1 && (
            <div className="hero-pager" aria-label="Featured titles">
              <button className="hero-arrow" onClick={() => move(-1)} aria-label="Previous featured title"><ChevronLeft size={16} /></button>
              {slides.map((slide, index) => (
                <button
                  key={slide.imdbID || slide.imdbId}
                  className={index === heroIndex ? 'hero-dot active' : 'hero-dot'}
                  onClick={() => setHeroIndex(index)}
                  aria-label={`Show ${slide.Title}`}
                  aria-current={index === heroIndex}
                />
              ))}
              <button className="hero-arrow" onClick={() => move(1)} aria-label="Next featured title"><ChevronRight size={16} /></button>
              <span className="hero-slide-label">{heroIndex + 1} / {slides.length}</span>
            </div>
          )}
        </section>
      ) : heroError ? (
        <section className="hero hero-error">
          <div className="hero-content">
            <span className="eyebrow"><span className="eyebrow-mark">C</span> FEATURED UNAVAILABLE</span>
            <h1>Featured movie unavailable</h1>
            <p className="hero-plot">We couldn’t load the featured title right now. Please try again in a moment.</p>
            <button className="primary-button" onClick={() => window.location.reload()}>Try again</button>
            <details className="error-details">
              <summary>Technical details</summary>
              <p className="error-box">{heroError}</p>
            </details>
          </div>
        </section>
      ) : (
        <div className="hero hero-loading" />
      )}
      <div className="content">
        <TagRail />
        <MovieRow title="Top 10 in CineScope Today" section="picks" label="Trending now" priority ranked />
        <MovieRow title="More to Discover" section="featured" label="Hand-picked for you" />
        <MovieRow title="Award Winners" section="topRated" label="Critically acclaimed" />
        <MovieRow title="Action" section="action" label="High voltage" />
        <MovieRow title="Comedy" section="comedy" label="Feel-good favourites" />
        <MovieRow title="Horror" section="horror" label="Lights out" />
        <MovieRow title="Thriller" section="thriller" label="Edge of your seat" />
        <MovieRow title="Romance" section="romance" label="Love stories" />
        <MovieRow title="Science Fiction" section="scifi" label="Beyond the ordinary" />
        <GenreGrid />
      </div>
    </main>
  )
}

function SearchPage() {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const [query, setQuery] = useState(params.get('q') || '')
  const [type, setType] = useState(params.get('type') || '')
  const [year, setYear] = useState(params.get('year') || '')
  const [sort, setSort] = useState('relevance')
  const [results, setResults] = useState<Movie[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)
  const navigate = useNavigate()
  usePageMeta({
    title: query ? `${query} | CineScope search` : 'Search movies and TV series | CineScope',
    description: 'Search thousands of movies and TV series by title, release year and type, then explore IMDb ratings and details on CineScope.',
    path: '/search',
    // Search result pages are thin and infinite; keep the base page indexable.
    noindex: Boolean(query),
  })
  const runSearch = async (nextPage: number, append: boolean, title = query, yearValue = year, typeValue = type) => {
    if (!title.trim()) return
    const currentRequest = ++requestId.current
    setLoading(true); setError('')
    navigate(`/search?q=${encodeURIComponent(title)}&type=${typeValue}&year=${yearValue}`)
    try {
      const data = await searchMovies(title, yearValue, typeValue, nextPage)
      if (currentRequest !== requestId.current) return
      setResults((current) => append ? [...current, ...(data.Search || [])] : data.Search || [])
      setTotal(Number(data.totalResults) || 0)
      setPage(nextPage)
    } catch (cause) {
      if (currentRequest !== requestId.current) return
      setError(cause instanceof Error ? cause.message : 'Search failed')
      if (!append) setResults([])
    } finally {
      if (currentRequest === requestId.current) setLoading(false)
    }
  }
  const run = (event: FormEvent) => {
    event.preventDefault()
    void runSearch(1, false)
  }
  useEffect(() => {
    if (query) void runSearch(1, false)
  }, [])
  const sortedResults = results.slice().sort((a, b) => {
    if (sort === 'az') return (a.Title || '').localeCompare(b.Title || '')
    if (sort === 'za') return (b.Title || '').localeCompare(a.Title || '')
    if (sort === 'newest') return (Number(b.Year) || 0) - (Number(a.Year) || 0)
    if (sort === 'oldest') return (Number(a.Year) || 0) - (Number(b.Year) || 0)
    return 0
  })
  return (
    <main className="inner-page">
      <h1>Search CineScope</h1>
      <TagRail compact />
      <form className="filter-bar" onSubmit={run}>
        <label><span>Title</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Movie or series title" /></label>
        <label><span>Year</span><input value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="2024" /></label>
        <label><span>Type</span><select value={type} onChange={(e) => setType(e.target.value)}><option value="">All</option><option value="movie">Movie</option><option value="series">Series</option></select></label>
        <button className="primary-button" type="submit">Search</button>
      </form>
      <div className="search-suggestions" aria-label="Popular searches">
        <span>Popular:</span>
        {POPULAR_SEARCHES.map((term) => (
          <button
            type="button"
            className="suggestion-chip"
            key={term}
            onClick={() => { setQuery(term); void runSearch(1, false, term) }}
          >
            {term}
          </button>
        ))}
      </div>

      <div className="finder-panel">
        <div className="finder-heading">
          <strong>Forgot the name?</strong>
          <span>Type a word you remember from the title, then narrow it by year and type.</span>
        </div>
        <div className="finder-chips" aria-label="Remembered title words">
          {FINDER_KEYWORDS.map((term) => (
            <button type="button" key={term} className="suggestion-chip" onClick={() => { setQuery(term); void runSearch(1, false, term) }}>{term}</button>
          ))}
        </div>
        <div className="finder-chips" aria-label="Quick year filters">
          {YEAR_CHIPS.map((value) => (
            <button
              type="button"
              key={value}
              className={year === value ? 'suggestion-chip active' : 'suggestion-chip'}
              onClick={() => { setYear(value); if (query.trim()) void runSearch(1, false, query, value) }}
            >
              {value}
            </button>
          ))}
          <button type="button" className="suggestion-chip" onClick={() => { setYear(''); if (query.trim()) void runSearch(1, false, query, '') }}>Any year</button>
        </div>
        <div className="search-toolbar">
          <span>{query ? `Showing matches for “${query}”` : 'Searches the full OMDb catalogue'}</span>
          <label>Sort
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="relevance">Relevance</option>
              <option value="az">Title A–Z</option>
              <option value="za">Title Z–A</option>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
          {(query || year || type) && <button type="button" className="text-button" onClick={() => { setQuery(''); setYear(''); setType(''); setResults([]); setTotal(0); navigate('/search') }}>Clear</button>}
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}
      {loading && !results.length ? <div className="results-grid">{Array.from({ length: 10 }, (_, i) => <div className="skeleton-grid" key={i} />)}</div> :
        sortedResults.length ? <><p className="result-count">{total} result(s)</p><div className="results-grid">{sortedResults.map((movie) => <PosterCard key={movie.imdbID} movie={movie} />)}</div></> :
        query ? <p className="empty-state">No matching titles found.</p> : null}
      {results.length < total && results.length > 0 && <button className="secondary-button load-more" disabled={loading} onClick={() => void runSearch(page + 1, true)}>{loading ? 'Loading...' : 'Load more'}</button>}
    </main>
  )
}

function BrowsePage() {
  const location = useLocation()
  const requested = new URLSearchParams(location.search).get('tag') || 'picks'
  const tag = BROWSE_TAGS.find((item) => item.section === requested) ?? BROWSE_TAGS[0]
  const [movies, setMovies] = useState<Movie[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')
  const browsePath = `/browse?tag=${tag.section}`

  usePageMeta({
    title: `${tag.label} movies and series | CineScope`,
    description: `Explore ${tag.label} movies and TV series with posters, IMDb ratings and details on CineScope.`,
    path: browsePath,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        breadcrumbList([
          { label: 'Home', path: '/' },
          { label: 'Genres', path: '/genres' },
          { label: tag.label, path: browsePath },
        ]),
        ...(movies.length ? [{
          '@type': 'ItemList',
          name: `${tag.label} movies and series`,
          numberOfItems: movies.length,
          itemListElement: movies.map((movie, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: movie.Title,
            url: `${SITE_URL}${movieLink(movie)}`,
          })),
        }] : []),
      ],
    },
  })

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setWarning('')
    getCurated(tag.section)
      .then((result) => {
        if (!active) return
        setMovies(result.movies)
        setWarning(result.warning || '')
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load this collection')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tag.section])

  return (
    <main className="inner-page">
      <Breadcrumbs items={[{ label: 'Genres', to: '/genres' }, { label: tag.label }]} />
      <div className="browse-heading">
        <div>
          <span className="eyebrow"><span className="eyebrow-mark">C</span> CURATED COLLECTION</span>
          <h1>{tag.label}</h1>
          <p className="hero-plot">Hand-picked titles from CineScope’s curated catalogue.</p>
        </div>
        <Link className="secondary-button" to="/search">Advanced search</Link>
      </div>
      <TagRail compact />
      {error && <div className="error-box">{error}</div>}
      {loading ? (
        <div className="results-grid">{Array.from({ length: 6 }, (_, i) => <div className="skeleton-grid" key={i} />)}</div>
      ) : movies.length ? (
        <div className="results-grid">{movies.map((movie) => <PosterCard key={movie.imdbID || movie.imdbId} movie={movie} />)}</div>
      ) : (
        <p className="empty-state">No titles are available in this collection right now.</p>
      )}
      {warning && <p className="api-warning" role="status">{warning}</p>}
    </main>
  )
}

function MovieDetail() {
  const { slug } = useParams()
  const id = slug?.match(/(tt\d+)$/)?.[1]
  const [movie, setMovie] = useState<Movie | null>(null)
  const [error, setError] = useState('')
  const { user } = useAuth()
  const relatedGenres = movie?.Genre
    ? movie.Genre.split(',')
      .map((genre) => genre.trim())
      .map((genre) => BROWSE_TAGS.find((tag) => tag.label.toLowerCase() === genre.toLowerCase()))
      .filter((tag): tag is (typeof BROWSE_TAGS)[number] => Boolean(tag))
      .slice(0, 4)
    : []
  const watchLinks = movie?.Title ? [
    { label: 'JustWatch', url: `https://www.justwatch.com/us/search?q=${encodeURIComponent(movie.Title)}` },
    { label: 'Netflix', url: `https://www.netflix.com/search?q=${encodeURIComponent(movie.Title)}` },
    { label: 'Prime Video', url: `https://www.amazon.com/s?k=${encodeURIComponent(movie.Title)}&i=instant-video` },
    { label: 'Disney+', url: `https://www.disneyplus.com/search?q=${encodeURIComponent(movie.Title)}` },
    { label: 'Apple TV', url: `https://tv.apple.com/search?term=${encodeURIComponent(movie.Title)}` },
  ] : []
  const jsonLd = movie ? {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': movie.Type === 'series' ? 'TVSeries' : 'Movie',
        name: movie.Title,
        description: movie.Plot,
        image: posterUrl(movie),
        genre: movie.Genre ? movie.Genre.split(', ') : undefined,
        director: movie.Director ? movie.Director.split(', ').map((name) => ({ '@type': 'Person', name })) : undefined,
        actor: movie.Actors ? movie.Actors.split(', ').map((name) => ({ '@type': 'Person', name })) : undefined,
        aggregateRating: movie.imdbRating ? {
          '@type': 'AggregateRating',
          ratingValue: movie.imdbRating,
          bestRating: '10',
          ratingCount: Number(String(movie.imdbVotes || '').replace(/[^\d]/g, '')) || undefined,
        } : undefined,
        sameAs: movie.imdbID ? `https://www.imdb.com/title/${movie.imdbID}/` : undefined,
      },
      breadcrumbList([
        { label: 'Home', path: '/' },
        { label: movie.Title || 'Movie', path: id ? `/movie/${id}` : '/' },
      ]),
    ],
  } : null
  usePageMeta({
    title: movie ? `${movie.Title} (${movie.Year}) | CineScope` : 'Movie details | CineScope',
    description: movie?.Plot,
    path: id ? `/movie/${id}` : '/',
    jsonLd,
  })
  useEffect(() => {
    if (!id) { setError('Invalid movie link'); return }
    getMovie(id).then((data) => { setMovie(data); if (user) account.recordHistory(id).catch(() => undefined) }).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load'))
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
      <Breadcrumbs items={[{ label: movie.Title || 'Movie' }]} />
      <div className="detail-grid">
        <img className="detail-poster" src={posterUrl(movie)} alt={`${movie.Title} poster`} loading="eager" fetchPriority="high" decoding="async" />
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
          {watchLinks.length > 0 && (
            <div className="watch-options">
              <h2>Where to watch</h2>
              <p>Availability varies by country. These links open each service’s search in a new tab.</p>
              <div className="watch-links">
                {watchLinks.map((link) => (
                  <a className="watch-link" key={link.label} href={link.url} target="_blank" rel="noreferrer noopener" aria-label={`Search ${movie.Title} on ${link.label}`}>
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          )}
          {relatedGenres.length > 0 && (
            <div className="related-genres">
              <h2>Explore more</h2>
              <div className="tag-list">
                {relatedGenres.map((genreTag) => (
                  <Link className="tag-chip" key={genreTag.section} to={`/browse?tag=${genreTag.section}`}>{genreTag.label}</Link>
                ))}
              </div>
            </div>
          )}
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
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const { setUser, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { from?: string } | null
  usePageMeta({
    title: mode === 'login' ? 'Log in | CineScope' : 'Create your CineScope account',
    description: 'Save favourites, build a watchlist and keep track of what you want to watch with a free CineScope account.',
    path: mode === 'login' ? '/login' : '/register',
    noindex: true,
  })
  const passwordChecks = [
    password.length >= 12,
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
  ]
  const passwordScore = passwordChecks.filter(Boolean).length
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setLoading(true)
    try {
      const user = mode === 'login'
        ? await auth.login({ email, password })
        : await auth.register({ name, email, password, passwordConfirmation: confirmation })
      setUser(user); navigate(state?.from || '/dashboard', { replace: true })
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to continue') }
    finally { setLoading(false) }
  }
  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <Brand className="brand auth-brand" />
        <h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p>{mode === 'login' ? 'Continue building your personal watchlist.' : 'Save favourites and keep track of what you want to watch.'}</p>
        {mode === 'register' && <label>Name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required autoFocus /></label>}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus={mode === 'login'} /></label>
        <label>Password
          <span className="password-field">
            <input type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
            <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </span>
        </label>
        {mode === 'register' && <>
          <div className="password-strength" aria-label={`Password strength ${passwordScore} of 4`}>
            {[0, 1, 2, 3].map((part) => <span key={part} className={passwordScore > part ? 'filled' : ''} />)}
          </div>
          <div className="password-rules">
            {[
              ['12+ characters', passwordChecks[0]],
              ['Lowercase', passwordChecks[1]],
              ['Uppercase', passwordChecks[2]],
              ['Number', passwordChecks[3]],
            ].map(([label, valid]) => <span key={String(label)} className={valid ? 'valid' : ''}><Check size={13} /> {label}</span>)}
          </div>
          <label>Confirm password
            <span className="password-field">
              <input type={showConfirmation ? 'text' : 'password'} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="new-password" required />
              <button type="button" onClick={() => setShowConfirmation((visible) => !visible)} aria-label={showConfirmation ? 'Hide confirmation' : 'Show confirmation'}>{showConfirmation ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </span>
          </label>
        </>}
        {error && <div className="error-box">{error}</div>}
        <button className="primary-button auth-submit" disabled={loading || authLoading}>{loading ? <><LoaderCircle className="spin" size={18} /> Please wait...</> : authLoading ? 'Checking session...' : mode === 'login' ? 'Log in' : 'Create account'}</button>
        <p className="auth-switch">{mode === 'login' ? 'New to CineScope?' : 'Already have an account?' } <Link to={mode === 'login' ? '/register' : '/login'}>{mode === 'login' ? 'Join now' : 'Log in'}</Link></p>
      </form>
    </main>
  )
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <main className="auth-loading"><LoaderCircle className="spin" size={30} /><span>Loading your account...</span></main>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return children
}

function Dashboard() {
  const { user, setUser } = useAuth()
  const [favorites, setFavorites] = useState<Movie[]>([])
  const [watchlist, setWatchlist] = useState<Movie[]>([])
  const [history, setHistory] = useState<Movie[]>([])
  usePageMeta({
    title: 'Your dashboard | CineScope',
    description: 'Your CineScope favourites, watchlist and recently viewed titles.',
    path: '/dashboard',
    noindex: true,
  })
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
      <div className="footer-brand"><Brand /><p>A curated path through cinema.</p></div>
      <div><h3>Explore</h3><Link to="/search?type=movie">Movies</Link><Link to="/search?type=series">TV Series</Link><Link to="/search">Advanced search</Link><Link to="/genres">All genres</Link></div>
      <div><h3>Genres</h3><Link to="/browse?tag=action">Action</Link><Link to="/browse?tag=comedy">Comedy</Link><Link to="/browse?tag=horror">Horror</Link><Link to="/browse?tag=scifi">Sci-Fi</Link><Link to="/browse?tag=animation">Animation</Link></div>
      <div><h3>CineScope</h3><Link to="/about">About</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><a href="mailto:hello@cinescope.app">Contact</a></div>
      <div className="copyright">
        <span>© {new Date().getFullYear()} CineScope</span>
        <button type="button" className="back-to-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Back to top ↑</button>
      </div>
    </footer>
  )
}

function NotFound() {
  usePageMeta({ title: 'Page not found | CineScope', path: '/404', noindex: true })
  return <main className="inner-page"><h1>Page not found</h1><Link className="primary-button" to="/">Return home</Link></main>
}

function Layout() {
  return (
    <AuthProvider>
      <AppFrame />
    </AuthProvider>
  )
}

function AppFrame() {
  const { error: authError } = useAuth()
  return (
    <>
      <Header />
      {authError && <div className="api-notice" role="status">Account status unavailable: {authError}</div>}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/browse" element={<BrowsePage />} />
        <Route path="/genres" element={<GenresPage />} />
        <Route path="/movie/:slug" element={<MovieDetail />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/about" element={<main className="inner-page info-page"><h1>About CineScope</h1><p>CineScope is a legal movie discovery platform for exploring films and series through the OMDb database.</p></main>} />
        <Route path="/privacy" element={<main className="inner-page info-page"><h1>Privacy</h1><p>Account data is stored in MongoDB. OMDb credentials remain on the backend.</p><p>Third-party advertising partners may serve ads and use cookies or similar technologies.</p></main>} />
        <Route path="/terms" element={<main className="inner-page info-page"><h1>Terms</h1><p>CineScope provides discovery information only and does not offer piracy or unauthorised streaming.</p></main>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer />
    </>
  )
}

export default function App() {
  return <BrowserRouter><Layout /></BrowserRouter>
}
