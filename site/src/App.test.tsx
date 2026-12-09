// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { App, MarketRow, PostView } from './App.js'
import type { Digest } from '../../shared/types.js'

const latest: Digest = {
  type: 'main',
  slot: '10',
  dateISO: '2026-12-07T10:00:00+01:00',
  headline: 'Bitcoin-Marke bei 120000 Dollar',
  marketRow: [
    { symbol: 'BTC', label: 'Bitcoin', value: 120000, unit: '$', source: 'hyperliquid', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'EURUSD', label: 'EUR/USD', value: 1.1, source: 'frankfurter', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'GOLD', label: 'Gold', value: 2700, unit: '$', source: 'gold-api', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'WTI', label: 'Öl (WTI)', value: 86.72, unit: '$', changePct: 4.77, source: 'fred', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'SP500', label: 'S&P 500', value: 7406, changePct: 0.06, source: 'fred', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'DAX', label: 'DAX', value: 25799, unit: '€', changePct: -0.45, source: 'yahoo', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'US10Y', label: 'US-10Y', value: 5.08, unit: '%', changePct: 0.2, source: 'fred', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'DE10Y', label: 'Bund 10Y', value: 3.24, unit: '%', changePct: -1.19, source: 'ecb', fetchedAt: '2026-12-07T12:00:00Z' },
    { symbol: 'ECBRATE', label: 'EZB-Zins', value: 2.5, unit: '%', source: 'ecb', fetchedAt: '2026-12-07T12:00:00Z', note: '16.12.2026' },
    { symbol: 'FEDRATE', label: 'Fed-Zins', value: 4.0, unit: '%', source: 'fred', fetchedAt: '2026-12-07T12:00:00Z', note: '09.12.2026' }
  ],
  items: [
    {
      title: 'Bitcoin übersteigt 120000 Dollar',
      summary: 'Der Kurs ist über die Marke geklettert.\n\nQuellen: https://theblock.co/post/1 https://theverge.com/a',
      sources: ['https://theblock.co/post/1', 'https://theverge.com/a'],
      theme: 'bitcoin'
    }
  ],
  blockHeight: 979170
}

const index = [
  { slug: '2026-12-07-100032', type: 'main', title: 'Bitcoin-Marke bei 120000 Dollar', publishedAt: '2026-12-07T10:00:00+01:00', blockHeight: 979170 },
  { slug: '2026-12-06-060010', type: 'morning', title: 'Morning Brief', publishedAt: '2026-12-06T06:00:00+01:00', blockHeight: 977500 },
  { slug: '2026-11-30-100010', type: 'main', title: 'Ältere Ausgabe', publishedAt: '2026-11-30T10:00:00+01:00', blockHeight: 970000 }
]

function mockFetch(latestMode: 'ok' | 'fail' = 'ok') {
  return vi.fn(async (input: any) => {
    const url = typeof input === 'string' ? input : input.url
    if (url.includes('wire/index.json')) {
      return new Response(JSON.stringify(index), { headers: { 'content-type': 'application/json' } })
    }
    if (url.includes('wire/latest.json')) {
      if (latestMode === 'fail') throw new Error('404')
      return new Response(JSON.stringify(latest), { headers: { 'content-type': 'application/json' } })
    }
    throw new Error(`unexpected: ${url}`)
  }) as unknown as typeof fetch
}

describe('App', () => {
  beforeEach(() => { document.documentElement.className = '' })
  afterEach(() => cleanup())

  it('rendert Meta-Zeile (letzter Zyklus), Marktzeile, Liste, Footer', async () => {
    vi.stubGlobal('fetch', mockFetch())
    render(<App />)
    await waitFor(() => expect(screen.getByText('Gold')).toBeTruthy())
    // Meta-Zeile: Label grau, Wert weiß darunter, Linie zum Werteband
    expect(screen.getByText('Letzte Aktualisierung')).toBeTruthy()
    const metaValue = document.querySelector('.wire-date-line .meta-value') as HTMLElement
    expect(metaValue.textContent).toMatch(/07\.12\.2026, 10:00 CET · Block 979170/)
    const main = document.querySelector('main') as HTMLElement
    expect(main.innerHTML.indexOf('wire-date-line')).toBeLessThan(main.innerHTML.indexOf('market-row'))
    expect((document.querySelector('.site-footer') as HTMLElement).textContent).toMatch(/KI-generierte Zusammenfassungen · keine Anlageberatung · Datenschutz/)
    expect(screen.getByText('Morning Brief')).toBeTruthy()
    const rss = document.querySelector('a.rss-button') as HTMLElement
    expect(rss?.getAttribute('href')).toBe('/feed.xml')
  })

  it('Wire-Liste: Datum erste Spalte, Blockzeit pro Eintrag orange vor dem Linktext', async () => {
    vi.stubGlobal('fetch', mockFetch())
    render(<App />)
    await waitFor(() => expect(screen.getByText('Morning Brief')).toBeTruthy())
    // Tagesgruppierung: Datum als Gruppen-Header, links nur die Uhrzeit
    const heads = Array.from(document.querySelectorAll('.wire-day-head')).map(el => el.textContent)
    expect(heads).toEqual(['Heute', 'Gestern'])
    const link = screen.getByText('Morning Brief').closest('a') as HTMLElement
    expect(link.querySelector('.wire-date')?.textContent).toMatch(/^06:00$/)
    // Blockzeit pro Eintrag (aus dem Post), nicht die von latest
    const blocks = Array.from(document.querySelectorAll('.wire-block')).map(el => el.textContent)
    expect(blocks).toEqual(['979170', '977500'])
    const dot = link.querySelector('.wire-dot') as HTMLElement
    expect(dot?.textContent).toBe(' · ')
    expect(dot?.className).toContain('wire-dot')
    expect(link.textContent).toMatch(/06:00 · 977500 · Morning Brief/)
  })

  it('keine Filter-Buttons — alle Einträge in einer Liste', async () => {
    vi.stubGlobal('fetch', mockFetch())
    render(<App />)
    await waitFor(() => expect(screen.getByText('Morning Brief')).toBeTruthy())
    expect(screen.queryByText('Bitcoin-Marke bei 120000 Dollar')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'morning' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Alle' })).toBeNull()
  })

  it('latest.json wirft → Leerzustand statt Crash', async () => {
    vi.stubGlobal('fetch', mockFetch('fail'))
    render(<App />)
    await waitFor(() => expect(screen.getByText('Morning Brief')).toBeTruthy())
    expect(screen.queryByText('Gold')).toBeNull()
    expect(screen.getByText(/KI-generierte Zusammenfassungen/)).toBeTruthy()
  })

  it('PostView: kein Typ-Badge, kein großes NEWSDESK-H1; beginnt mit grauer Headline + Datum + Block', () => {
    render(<PostView digest={latest} />)
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.queryByText('main')).toBeNull() // Wire-Typ-Badge entfällt
    // Graue Headline (kicker) + Datum/Block als Meta
    expect(screen.getByText('Bitcoin-Marke bei 120000 Dollar').className).toContain('kicker')
    expect(screen.getByText(/07\.12\.2026/)).toBeTruthy()
    expect(screen.getByText(/Block 979170/)).toBeTruthy()
    // Reihenfolge: Meta-Zeile → Werteband → graue Headline → Meldungen
    const article = screen.getByTestId('post-view')
    expect(article.innerHTML.indexOf('post-meta')).toBeLessThan(article.innerHTML.indexOf('market-row'))
    expect(article.innerHTML.indexOf('market-row')).toBeLessThan(article.innerHTML.indexOf('kicker'))
    expect((document.querySelector('.post-view .meta-label') as HTMLElement).textContent).toBe('Einträge von')
    expect((document.querySelector('.post-view .meta-value') as HTMLElement).textContent).toMatch(/07\.12\.2026, 10:00 CET · Block 979170/)
    // Themen-Badge an der Meldung
    const badge = document.querySelector('.digest-item .wire-badge') as HTMLElement
    expect(badge?.textContent).toBe('Bitcoin')
    expect(badge?.dataset.theme).toBe('bitcoin')
    // Mehrere Quellen mit ' · ' getrennt
    const sources = document.querySelector('.digest-item .sources') as HTMLElement
    const linkTexts = Array.from(sources.querySelectorAll('a')).map(a => a.textContent)
    expect(linkTexts).toEqual(['theblock.co', 'theverge.com'])
    expect(sources.textContent).toMatch(/theblock\.co · theverge\.com/)
  })

  it('Marktzeile: 2×4 gleiche Spalten (Grid, kein Scroll)', () => {
    render(<PostView digest={latest} />)
    expect(document.querySelectorAll('.market-row-break').length).toBe(0)
    const row = document.querySelector('.market-row') as HTMLElement
    const symbols = Array.from(row.querySelectorAll('.market-label')).map(el => el.textContent)
    // Zeile 1: BTC, EUR/USD, Gold, Öl — Zeile 2: US-10Y, S&P 500, Bund, EZB-Zins, DAX
    expect(symbols).toEqual(['Bitcoin', 'EUR/USD', 'Gold', 'Öl (WTI)', 'S&P 500', 'DAX', 'US-10Y', 'Bund 10Y', 'EZB-Zins', 'Fed-Zins'])
    // changePct in eigener Zeile
    const sp500 = Array.from(row.querySelectorAll('.market-quote')).find(el => el.querySelector('.market-label')?.textContent === 'S&P 500') as HTMLElement
    expect(sp500.querySelector('.market-change')?.textContent).toMatch(/\+0\.06 %/)
    // ±0,00 % grau statt up/down (top-level import in Datei vorhanden)
    const flatQuote = { symbol: 'X', label: 'X', value: 1, changePct: 0, source: 'x', fetchedAt: 'x' } as any
    render(MarketRow({ marketRow: [flatQuote] }))
    const flat = Array.from(document.querySelectorAll('.market-change')).find(el => el.textContent?.includes('0.00')) as HTMLElement
    expect(flat.className).toContain('flat')
    expect(flat.textContent).toBe('±0.00 %')
    // note (Entscheidungstermin) unter dem Wert — eigene market-change-Klasse
    const ecb = Array.from(row.querySelectorAll('.market-quote')).find(el => el.querySelector('.market-label')?.textContent === 'EZB-Zins') as HTMLElement
    expect(ecb.querySelector('.market-change')?.textContent).toBe('16.12.2026')
    expect(ecb.querySelector('.market-change')?.className).toBe('market-change')
  })

  it('initialData gesetzt → kein Fetch, Direktrender', async () => {
    const f = vi.fn()
    render(<App initialData={{ latest, index }} onFetchRef={f as any} />)
    expect(screen.getByText('Gold')).toBeTruthy()
    expect(screen.getByText(/KI-generierte Zusammenfassungen/)).toBeTruthy()
  })
})
