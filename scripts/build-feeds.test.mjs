import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildFeeds } from './build-feeds-lib.mjs'

const market = [
  { symbol: 'BTC', label: 'Bitcoin', value: 120000, source: 'hyperliquid', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'GOLD', label: 'Gold', value: 2700, source: 'gold-api', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'EURUSD', label: 'EUR/USD', value: 1.1, source: 'frankfurter', fetchedAt: '2026-12-07T12:00:00Z' }
]

const mainPost = {
  type: 'main',
  slot: '10',
  dateISO: '2026-12-07T10:00:00+01:00',
  headline: 'Bitcoin-Marke bei 120000 Dollar',
  marketRow: market,
  items: [{ title: 'Bitcoin übersteigt 120000 Dollar', summary: 'Der Kurs ist über die Marke geklettert.\n\nQuellen: https://theblock.co/post/1', sources: ['https://theblock.co/post/1'] }]
}
const morningPost = {
  ...mainPost,
  type: 'morning',
  dateISO: '2026-12-06T06:00:00+01:00',
  headline: 'Morning Brief: EZB senkt Leitzins',
  items: [{ title: 'EZB senkt Leitzins', summary: 'Die Bank senkt den Satz um 25 Basispunkte.\n\nQuellen: https://wsj.com/a', sources: ['https://wsj.com/a'] }]
}

describe('buildFeeds', () => {
  it('erzeugt feed.xml, feed/briefings.xml, feed.json', async () => {
    const root = await mkdtemp(join(tmpdir(), 'buildfeeds-'))
    const contentDir = join(root, 'content')
    const distDir = join(root, 'dist')
    const postsDir = join(contentDir, 'posts')
    const wireDir = join(contentDir, 'wire')
    await mkdir(postsDir, { recursive: true })
    await mkdir(wireDir, { recursive: true })
    await writeFile(join(postsDir, '2026-12-07-100032.json'), JSON.stringify(mainPost))
    await writeFile(join(postsDir, '2026-12-06-060010.json'), JSON.stringify(morningPost))
    await writeFile(join(wireDir, 'index.json'), JSON.stringify([
      { slug: '2026-12-07-100032', type: 'main', title: mainPost.headline, publishedAt: mainPost.dateISO },
      { slug: '2026-12-06-060010', type: 'morning', title: 'Andere Headline', publishedAt: morningPost.dateISO }
    ]))
    try {
      const files = await buildFeeds({ contentDir, distDir, siteUrl: 'https://newsdesk.dennisreimann.de' })
      expect(files.sort()).toEqual(['feed.json', 'feed.xml', 'feed/briefings.xml'])

      const feedXml = await readFile(join(distDir, 'feed.xml'), 'utf8')
      expect(feedXml).toContain('<language>de</language>')
      expect(feedXml).toContain('Bitcoin-Marke bei 120000 Dollar')
      expect(feedXml).toContain('Morning Brief')

      const briefings = await readFile(join(distDir, 'feed', 'briefings.xml'), 'utf8')
      expect(briefings).toContain('Morning Brief')
      expect(briefings).not.toContain('Bitcoin-Marke bei 120000 Dollar')

      const jsonFeed = JSON.parse(await readFile(join(distDir, 'feed.json'), 'utf8'))
      expect(jsonFeed.version).toBe('https://jsonfeed.org/version/1.1')
      expect(jsonFeed.title).toBe('NewsDesk')
      expect(jsonFeed.items.length).toBe(2)
      expect(jsonFeed.items.find(i => i.url.includes('2026-12-06-060010')).title).toBe('Morning Brief: EZB senkt Leitzins')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
