import { createElement, useEffect, useState, type ReactNode } from 'react'
import type { Digest, WireType, MarketQuote } from '../../shared/types.js'
import { Datenschutz } from './pages/legal.tsx'

export interface IndexEntry {
  slug: string
  type: WireType
  title: string
  publishedAt: string
}

export interface AppData {
  latest: Digest
  index: IndexEntry[]
}

export interface AppProps {
  /** Wenn gesetzt: kein Fetch, statisches Rendern (Task 13). */
  initialData?: Partial<AppData>
  /** Nur für Tests: hook zum Prüfen, ob gefetcht wurde. */
  onFetchRef?: (fn: unknown) => void
}

const hasStorage = () => typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function'

function useTheme(): [boolean, () => void] {
  const [dark, setDark] = useState<boolean>(() => (hasStorage() ? localStorage.getItem('newsdesk-theme') !== 'light' : true))
  useEffect(() => {
    document.documentElement.classList.toggle('light', !dark)
    if (hasStorage()) localStorage.setItem('newsdesk-theme', dark ? 'dark' : 'light')
  }, [dark])
  return [dark, () => setDark(v => !v)]
}

export function MarketRow({ marketRow }: { marketRow: MarketQuote[] }) {
  if (marketRow.length === 0) return null
  // Reihenfolge kommt aus fetchMarket.
  // Einheiten: $/€ vorangestellt, % als Suffix (Zins-Konvention).
  const value = (q: MarketQuote) => (
    <>
      <span className="market-value">
        {q.unit && q.unit !== '%' ? `${q.unit}` : ''}
        {q.value.toLocaleString('de-DE', { maximumFractionDigits: 2 })}
        {q.unit === '%' ? ' %' : ''}
      </span>
      {q.changePct !== undefined && (
        <span className={`market-change ${q.changePct === 0 ? 'flat' : q.changePct >= 0 ? 'up' : 'down'}`}>
          {q.changePct === 0 ? '±' : q.changePct >= 0 ? '+' : ''}
          {q.changePct.toFixed(2)} %
        </span>
      )}
    </>
  )
  return (
    <div className="market-row" data-testid="market-row">
      {marketRow.map(q => (
        <div className="market-quote" key={q.symbol}>
          <span className="market-label">{q.label}</span>
          {value(q)}
          {q.note && <span className="market-change">{q.note}</span>}
        </div>
      ))}
    </div>
  )
}

/** Startseiten-Liste: nur die letzten 3 Tage, tageweise gruppiert; Älteres → Archiv. */
export const LIST_WINDOW_DAYS = 3

export function WireList({ index, blockHeight }: { index: IndexEntry[]; blockHeight?: number }) {
  const newest = index[0]?.publishedAt
  const cutoff = newest ? new Date(newest).getTime() - LIST_WINDOW_DAYS * 24 * 60 * 60 * 1000 : 0
  const entries = index.filter(e => new Date(e.publishedAt).getTime() >= cutoff)
  // Tagesgruppen: relativ zum neuesten Eintrag (Heute/Gestern), sonst Wochentag + Datum
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' })
  const groups: Array<{ label: string; entries: IndexEntry[] }> = []
  for (const e of entries) {
    const key = dayOf(e.publishedAt)
    let label: string
    if (key === dayOf(newest!)) label = `Heute`
    else if (key === dayOf(new Date(new Date(newest!).getTime() - 86_400_000))) label = `Gestern`
    else label = new Date(e.publishedAt).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long' })
    let g = groups.find(x => x.label === label)
    if (!g) { g = { label, entries: [] }; groups.push(g) }
    g.entries.push(e)
  }
  return (
    <section className="wire-list" data-testid="wire-list">
      {groups.map(g => (
        <div className="wire-day" key={g.label}>
          <div className="wire-day-head">{g.label}</div>
          <ul>
            {g.entries.map(e => (
              <li key={e.slug}>
                <a href={`/posts/${e.slug}/`}>
                  <span className="wire-dt">
                    <span className="wire-date">
                      {new Date(e.publishedAt).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="wire-dot"> · </span>
                    <span className="wire-block">{e.blockHeight ?? blockHeight}</span>
                    <span className="wire-dot"> · </span>
                  </span>
                  <span className="wire-title">
                    {e.title}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <a className="archive-link" href="/posts/">→ Archiv</a>
    </section>
  )
}

function formatTz(dateISO: string): string {
  const m = dateISO.match(/([+-])(\d{2}):\d{2}$/)
  return m && m[2] === '02' ? 'CEST' : 'CET'
}

/** Detail-Headline: „NEWSDESK | DD.MM.YY hh:mm CET|CEST" — Rest gehört in die Details. */
export function formatDetailHeadline(dateISO: string): string {
  const d = new Date(dateISO)
  const fmt = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit', month: '2-digit', year: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  })
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]))
  const hh = p.hour === '24' ? '00' : p.hour
  const m = dateISO.match(/([+-])(\d{2}):\d{2}$/)
  const tz = m && m[2] === '02' ? 'CEST' : 'CET'
  return `NEWSDESK | ${p.day}.${p.month}.${p.year} ${hh}:${p.minute} ${tz}`
}

/** Meta-Zeile: Label grau-klein, Wert weiß in normaler Größe, Linie zum Werteband. */
export function PostMetaLine({ dateISO, blockHeight, label = 'Letzte Aktualisierung' }: { dateISO: string; blockHeight?: number; label?: string }) {
  return (
    <div className="wire-date-line">
      <span className="meta-label">{label}</span>
      <span className="meta-value">
        {new Date(dateISO).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' })}
        {', '}
        {new Date(dateISO).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })}
        {' '}{formatTz(dateISO)}
        {blockHeight !== undefined && <> · Block {blockHeight}</>}
      </span>
    </div>
  )
}

export function PostView({ digest }: { digest: Digest }) {
  return (
    <article className="post-view" data-testid="post-view">
      <PostMetaLine dateISO={digest.dateISO} blockHeight={digest.blockHeight} label="Einträge von" />
      <MarketRow marketRow={digest.marketRow} />
      <header className="post-header">
        <p className="kicker">{digest.headline}</p>
      </header>
      {digest.items.map((item, i) => (
        <div className="digest-item" key={i}>
          {item.theme && (
            <span className="wire-badge" data-theme={item.theme}>
              {({ bitcoin: 'Bitcoin', ai: 'AI', security: 'Security', macro: 'Makro', tech: 'Tech' } as const)[item.theme]}
            </span>
          )}
          <h2>{item.title}</h2>
          {item.summary.split('\n').map((line, j) => (
            <p key={j}>
              {line.startsWith('Quellen:') ? (
                <span className="sources">
                  {line.split(/\s+/).filter(Boolean).map((token, k, tokens) => {
                    if (!token.startsWith('https://')) return <span key={k}>{token} </span>
                    // Mehrere Quellen: ' · ' getrennt
                    const prevIsLink = tokens[k - 1]?.startsWith('https://')
                    return (
                      <span key={k}>
                        {prevIsLink && <span className="wire-dot"> · </span>}
                        <a href={token}>{token.replace(/^https:\/\/([^/]+).*$/, '$1')}</a>
                      </span>
                    )
                  })}
                </span>
              ) : (
                line
              )}
            </p>
          ))}
        </div>
      ))}
    </article>
  )
}

export function useHashRoute(): string {
  const [hash, setHash] = useState(() => (typeof location !== 'undefined' ? location.hash : ''))
  useEffect(() => {
    const onChange = () => setHash(location.hash)
    if (typeof window !== 'undefined') window.addEventListener('hashchange', onChange)
    return () => { if (typeof window !== 'undefined') window.removeEventListener('hashchange', onChange) }
  }, [])
  return hash
}

function LegalPage({ route }: { route: string }) {
  if (route === '#/datenschutz') return createElement(Datenschutz)
  return null
}

export function App({ initialData, onFetchRef }: AppProps) {
  const route = useHashRoute()
  const [dark, toggleTheme] = useTheme()
  const [latest, setLatest] = useState<Digest | null>(initialData?.latest ?? null)
  const [index, setIndex] = useState<IndexEntry[]>(initialData?.index ?? [])
  const [loading, setLoading] = useState(initialData === undefined)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (initialData !== undefined) return
    const run = async () => {
      try {
        const idxRes = await fetch('wire/index.json')
        setIndex(idxRes.ok ? await idxRes.json() : [])
      } catch {
        setError(true)
      }
      try {
        const latestRes = await fetch('wire/latest.json')
        setLatest(latestRes.ok ? await latestRes.json() : null)
      } catch {
        setLatest(null) // Leerzustand statt Crash
      }
      setLoading(false)
    }
    onFetchRef?.(run)
    run()
  }, [])

  return (
    <div className="app">
      <header className="site-header">
        <h1 className="brand">NEWSDESK</h1>
        <div className="header-actions">
          <a className="rss-button" href="/feed.xml" aria-label="RSS-Feed" title="RSS-Feed">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6.18 20.82a2.18 2.18 0 1 1-4.36 0 2.18 2.18 0 0 1 4.36 0zM1.82 9.64v3.27c5.06 0 9.18 4.12 9.18 9.18h3.27c0-6.88-5.57-12.45-12.45-12.45zM1.82 3.09v3.27c8.89 0 16.09 7.2 16.09 16.09h3.27c0-10.7-8.66-19.36-19.36-19.36z"/>
            </svg>
          </a>
          <button className="theme-toggle" onClick={toggleTheme} aria-label="Farbschema wechseln">
            {dark ? '☀' : '☾'}
          </button>
        </div>
      </header>
      <main>
        {route.startsWith('#/') ? (
          <LegalPage route={route} />
        ) : (
          <>
            {loading ? <p className="status">Lade…</p> : (
              <>
                {latest && <PostMetaLine dateISO={latest.dateISO} blockHeight={latest.blockHeight} />}
                <MarketRow marketRow={latest?.marketRow ?? []} />
              </>
            )}
            {error ? <p className="status">Wire-Liste derzeit nicht verfügbar.</p> : <WireList index={index} blockHeight={latest?.blockHeight} />}
          </>
        )}
      </main>
      <footer className="site-footer">
        KI-generierte Zusammenfassungen · keine Anlageberatung · <a href="/#/datenschutz">Datenschutz</a> · <a href="/feed.xml">RSS</a> · <a href="/feed.json">JSON Feed</a>
      </footer>
    </div>
  )
}

export function renderApp(node: ReactNode): string {
  // Fassade für Task 13 (renderToStaticMarkup), hier nur Typ-Ersatz.
  return String(node)
}
