import { describe, expect, it } from 'vitest'
import { filterThemedSources, isThemedSource, matchesTheme } from './themes.js'
import type { RawItem } from '../shared/types.js'

const item = (source: string, title: string, summary?: string): RawItem => ({
  id: title,
  source,
  title,
  url: `https://example.com/${title}`,
  ...(summary ? { summary } : {}),
  publishedAt: '2026-12-07T10:00:00Z',
  fetchedAt: '2026-12-07T10:00:00Z',
  categories: ['security']
})

describe('Themenfilter für General-Feeds (heise/Golem)', () => {
  it('Security-Thema bleibt', () => {
    expect(matchesTheme(item('heise', 'Sicherheitslücke in Chrome geschlossen'))).toBe(true)
  })
  it('KI-Thema bleibt', () => {
    expect(matchesTheme(item('golem', 'Neues KI-Modell von Mistral'))).toBe(true)
  })
  it('Makro-Thema bleibt', () => {
    expect(matchesTheme(item('heise', 'EZB senkt Leitzins um 25 Basispunkte'))).toBe(true)
  })
  it('Bitcoin-Thema bleibt', () => {
    expect(matchesTheme(item('golem', 'Bitcoin-ETF: Zuflüsse steigen weiter'))).toBe(true)
  })
  it('Themenfernes Item wird gefiltert', () => {
    expect(matchesTheme(item('heise', 'Günstige Kompostieranlage im Test'))).toBe(false)
  })
  it('filterThemedSources: nur heise/golem-Items werden gefiltert', () => {
    const items = [
      item('heise', 'Günstige Kompostieranlage im Test'),
      item('theblock', 'Günstige Kompostieranlage im Test'),
      item('golem', 'Angriff auf Passwort-Manager entdeckt')
    ]
    const kept = filterThemedSources(items)
    expect(kept.map(i => i.source)).toEqual(['theblock', 'golem'])
  })
  it('isThemedSource mit Präfix-Match (golem-security)', () => {
    expect(isThemedSource('golem-security')).toBe(true)
    expect(isThemedSource('heise')).toBe(true)
    expect(isThemedSource('theblock')).toBe(false)
  })
  it('Summary zählt mit', () => {
    expect(matchesTheme(item('heise', 'Google-Ankündigung', 'Das Unternehmen stellt neue KI-Funktionen vor'))).toBe(true)
  })
})
