import { describe, expect, it } from 'vitest'
import { validateDigest, ValidationError } from './validate.js'
import type { MarketQuote } from '../shared/types.js'

const market: MarketQuote[] = [
  { symbol: 'BTC', label: 'Bitcoin', value: 120000, source: 'hyperliquid', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'GOLD', label: 'Gold', value: 2700, source: 'gold-api', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'EURUSD', label: 'EUR/USD', value: 1.1, source: 'frankfurter', fetchedAt: '2026-12-07T12:00:00Z' }
]

const valid = {
  type: 'main',
  slot: '10',
  dateISO: '2026-12-07T10:00:00+01:00',
  headline: 'Bitcoin-Marke bei 120000 Dollar',
  marketRow: market,
  items: [
    {
      title: 'Bitcoin übersteigt 120000 Dollar',
      summary: 'Der Kurs ist am Vormittag über die Marke geklettert und wurde mehrere Male getestet.\n\nQuellen: https://theblock.co/post/1',
      sources: ['https://theblock.co/post/1']
    }
  ]
}

describe('validateDigest', () => {
  it('gültiges Digest → typisiertes Objekt', () => {
    const d = validateDigest(valid, market)
    expect(d.type).toBe('main')
    expect(d.items.length).toBe(1)
  })

  it('fehlende Quellen → throw', () => {
    const bad = { ...valid, items: [{ title: 'T', summary: 'Das ist von Bedeutung für den Markt', sources: [] }] }
    expect(() => validateDigest(bad, market)).toThrow(ValidationError)
  })

  it('http://-URL → throw', () => {
    const bad = { ...valid, items: [{ title: 'T', summary: 'Das ist von Bedeutung für den Markt', sources: ['http://insecure.example/x'] }] }
    expect(() => validateDigest(bad, market)).toThrow(ValidationError)
  })

  it('leeres items → throw', () => {
    expect(() => validateDigest({ ...valid, items: [] }, market)).toThrow(ValidationError)
  })

  it('marketRow mit nur 2 Quotes → throw', () => {
    const two = market.slice(0, 2)
    expect(() => validateDigest({ ...valid, marketRow: two }, two)).toThrow(ValidationError)
  })

  it('marketRow ohne BTC → throw', () => {
    const noBtc = market.slice(1)
    expect(() => validateDigest({ ...valid, marketRow: noBtc }, noBtc)).toThrow(ValidationError)
  })

  it('marketRow mit 3 Quotes inkl. BTC = Minimum erfüllt → ok', () => {
    expect(() => validateDigest(valid, market)).not.toThrow()
  })

  it('marketRow-Wert weicht vom Input ab → throw', () => {
    const tampered = market.map(q => (q.symbol === 'BTC' ? { ...q, value: 999999 } : q))
    expect(() => validateDigest({ ...valid, marketRow: tampered }, market)).toThrow(ValidationError)
  })

  it('summary ohne deutsches Stopwort → throw', () => {
    const bad = { ...valid, items: [{ title: 'T', summary: 'Prices surged above key resistance levels today', sources: ['https://theblock.co/post/1'] }] }
    expect(() => validateDigest(bad, market)).toThrow(ValidationError)
  })

  it('Telegramm-Stil ohne Artikel, mit erweiterten Stopwörtern → ok', () => {
    const items = [
      { title: 'T1', summary: 'Bitcoin fällt unter 100.000-Dollar-Marke — Abverkauf an Börsen um 5 %.', sources: ['https://theblock.co/post/1'] },
      { title: 'T2', summary: 'EZB senkt Zins. Sparer verlieren Milliarden, Banken stocken Reserven auf.', sources: ['https://theblock.co/post/1'] }
    ]
    expect(() => validateDigest({ ...valid, items }, market)).not.toThrow()
  })

  it('headline mit NEWSDESK-Kopfzeile → throw (Kopfzeile macht die Seite, nicht das LLM)', () => {
    expect(() => validateDigest({ ...valid, headline: 'NEWSDESK EVENING BRIEF | 07.12.2026 18:00 CET | BLOCK 979170 | BTC …' }, market)).toThrow(ValidationError)
  })

  it('headline mit BLOCK-Angabe → throw', () => {
    expect(() => validateDigest({ ...valid, headline: 'BLOCK 979170 — Tagesrückblick' }, market)).toThrow(ValidationError)
  })

  it('ungültiges theme → throw', () => {
    expect(() => validateDigest({ ...valid, items: [{ ...valid.items[0], theme: 'unsinn' }] }, market)).toThrow(ValidationError)
  })

  it('leere headline → throw', () => {
    expect(() => validateDigest({ ...valid, headline: '' }, market)).toThrow(ValidationError)
  })
})
