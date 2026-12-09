import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, access, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publish, readIndex, publishLatest } from './publish.js'
import type { Digest } from '../shared/types.js'

const market = [
  { symbol: 'BTC', label: 'Bitcoin', value: 120000, source: 'hyperliquid', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'GOLD', label: 'Gold', value: 2700, source: 'gold-api', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'EURUSD', label: 'EUR/USD', value: 1.1, source: 'frankfurter', fetchedAt: '2026-12-07T12:00:00Z' }
]

const digest: Digest = {
  type: 'main',
  slot: '10',
  dateISO: '2026-12-07T10:00:00+01:00',
  headline: 'Bitcoin-Marke bei 120000 Dollar',
  marketRow: market,
  items: [
    {
      title: 'Bitcoin übersteigt 120000 Dollar',
      summary: 'Der Kurs ist am Vormittag über die Marke geklettert.\n\nQuellen: https://theblock.co/post/1',
      sources: ['https://theblock.co/post/1']
    }
  ],
  blockHeight: 875000
}

function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'publish-'))
}

describe('publish', () => {
  it('schreibt JSON + MD und Index-Eintrag', async () => {
    const dir = await tempDir()
    try {
      const now = new Date('2026-12-07T09:00:32Z')
      const post = await publish(digest, { contentDir: dir, now })
      expect(post.slug).toBe('2026-12-07-10')
      const json = JSON.parse(await readFile(join(dir, 'posts', `${post.slug}.json`), 'utf8'))
      expect(json.headline).toBe(digest.headline)
      expect(json.marketRow).toEqual(market)
      await access(join(dir, 'posts', `${post.slug}.md`))
      const md = await readFile(join(dir, 'posts', `${post.slug}.md`), 'utf8')
      expect(md).toContain('NEWSDESK')
      expect(md).toContain('Bitcoin')
      const index = await readIndex(dir)
      expect(index.length).toBe(1)
      expect(index[0].slug).toBe('2026-12-07-10')
      expect(index[0].type).toBe('main')
      expect(index[0].blockHeight).toBe(875000) // Blockzeit des jeweiligen Posts
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('publish führt die Meldungstitel als published-titles (Dedupe-Basis)', async () => {
    const dir = await tempDir()
    try {
      await publish(digest, { contentDir: dir, now: new Date('2026-12-07T09:00:32Z') })
      const titles = JSON.parse(await readFile(join(dir, 'wire', 'published-titles.json'), 'utf8'))
      expect(titles.length).toBe(1)
      expect(titles[0].title).toBe(digest.items[0].title)
      expect(titles[0].dateISO).toBe(digest.dateISO)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('publish schreibt zusätzlich content/wire/latest.json', async () => {
    const dir = await tempDir()
    try {
      await publish(digest, { contentDir: dir, now: new Date('2026-12-07T09:00:32Z') })
      const latest = JSON.parse(await readFile(join(dir, 'wire', 'latest.json'), 'utf8'))
      expect(latest.headline).toBe(digest.headline)
      expect(latest.marketRow).toEqual(market)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('Republish im selben Slot ersetzt die Ausgabe (kein Duplikat)', async () => {
    const dir = await tempDir()
    try {
      await publish(digest, { contentDir: dir, now: new Date('2026-12-07T09:00:32Z') })
      const updated: Digest = { ...digest, headline: 'Updated: ' + digest.headline }
      await publish(updated, { contentDir: dir, now: new Date('2026-12-07T09:30:00Z') })
      const index = await readIndex(dir)
      expect(index.length).toBe(1)
      expect(index[0].title).toBe(updated.headline)
      const posts = await readdir(join(dir, 'posts'))
      expect(posts.filter(f => f.endsWith('.json')).length).toBe(1)
      const latest = JSON.parse(await readFile(join(dir, 'wire', 'latest.json'), 'utf8'))
      expect(latest.headline).toBe(updated.headline)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('schreibt Markt-Historie für Charts (wire/market-history.json)', async () => {
    const dir = await tempDir()
    try {
      await publish(digest, { contentDir: dir, now: new Date() }) // 07.12. Slot 10
      const day2: Digest = { ...digest, slot: '14', dateISO: '2026-12-07T14:00:00+01:00', marketRow: [{ ...market[0], value: 121000 }] }
      await publish(day2, { contentDir: dir, now: new Date() })
      const hist = JSON.parse(await readFile(join(dir, 'wire', 'market-history.json'), 'utf8'))
      expect(hist.length).toBe(2)
      expect(hist.map((h: any) => h.slot)).toEqual(['10', '14']) // aufsteigend
      const quotes = hist[1].quotes as any[]
      expect(quotes.find((q: any) => q.symbol === 'BTC')?.value).toBe(121000)
      expect(quotes.find((q: any) => q.symbol === 'BTC')?.changePct).toBeUndefined() // optionale Felder erlaubt
      // Republish im selben Slot ersetzt den Historien-Eintrag
      const day2b: Digest = { ...day2, marketRow: [{ ...market[0], value: 122000 }] }
      await publish(day2b, { contentDir: dir, now: new Date() })
      const hist2 = JSON.parse(await readFile(join(dir, 'wire', 'market-history.json'), 'utf8'))
      expect(hist2.length).toBe(2)
      expect((hist2[1].quotes as any[]).find((q: any) => q.symbol === 'BTC')?.value).toBe(122000)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('zweiter Publish → Index sortiert (neuester zuerst)', async () => {
    const dir = await tempDir()
    try {
      await publish(digest, { contentDir: dir, now: new Date('2026-12-07T09:00:32Z') })
      const earlier: Digest = { ...digest, dateISO: '2026-12-06T10:00:00+01:00' }
      await publish(earlier, { contentDir: dir, now: new Date('2026-12-06T09:00:10Z') })
      const index = await readIndex(dir)
      expect(index.map(x => x.slug)).toEqual(['2026-12-07-10', '2026-12-06-10'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('Index behält alle Einträge (unbegrenzte Aufbewahrung)', { timeout: 30_000 }, async () => {
    const dir = await tempDir()
    try {
      const slots = ['06', '10', '14', '18', '22']
      for (let i = 0; i < 502; i++) {
        // Eindeutige (Monat, Tag, Slot)-Kombination: 12 Monate × 30 Tage × 5 Slots
        const month = String(Math.floor(i / 150) % 12 + 1).padStart(2, '0')
        const day = String(Math.floor(i / 5) % 30 + 1).padStart(2, '0')
        const d: Digest = { ...digest, slot: slots[i % 5] as any, dateISO: `2026-${month}-${day}T${slots[i % 5]}:00:00+01:00` }
        await publish(d, { contentDir: dir, now: new Date(Date.UTC(2026, 0, 1, 9, i, 0)) })
      }
      const index = await readIndex(dir)
      expect(index.length).toBe(502) // kein Trim
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
