// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { generateStatic } from './generate-static-lib.mjs'

const execFileP = promisify(execFile)

const market = [
  { symbol: 'BTC', label: 'Bitcoin', value: 120000, source: 'hyperliquid', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'GOLD', label: 'Gold', value: 2700, source: 'gold-api', fetchedAt: '2026-12-07T12:00:00Z' },
  { symbol: 'EURUSD', label: 'EUR/USD', value: 1.1, source: 'frankfurter', fetchedAt: '2026-12-07T12:00:00Z' }
]

const digestA = {
  type: 'main',
  slot: '10',
  dateISO: '2026-12-07T10:00:00+01:00',
  headline: 'Bitcoin-Marke bei 120000 Dollar',
  marketRow: market,
  items: [{ title: 'Bitcoin übersteigt 120000 Dollar', summary: 'Der Kurs ist über die Marke geklettert.\n\nQuellen: https://theblock.co/post/1', sources: ['https://theblock.co/post/1'] }]
}
const digestB = {
  ...digestA,
  dateISO: '2026-12-06T10:00:00+01:00',
  headline: 'EZB senkt Leitzins',
  items: [{ title: 'EZB senkt Leitzins', summary: 'Die Bank senkt den Satz um 25 Basispunkte.\n\nQuellen: https://wsj.com/a', sources: ['https://wsj.com/a'] }]
}
const digestC = {
  ...digestA,
  dateISO: '2026-12-02T14:00:00+01:00',
  headline: 'Neuer Post Quantum Standard',
  items: [{ title: 'PQ', summary: 'Das Thema ist von Bedeutung für den Markt.\n\nQuellen: https://cointelegraph.com/x', sources: ['https://cointelegraph.com/x'] }]
}
const digestD = {
  ...digestA,
  dateISO: '2026-11-20T10:00:00+01:00',
  headline: 'November-Wire',
  items: [{ title: 'Nov', summary: 'Der Markt war aufmerksam in diesem Fall.\n\nQuellen: https://wsj.com/nov', sources: ['https://wsj.com/nov'] }]
}

function tempDir() {
  return mkdtemp(join(tmpdir(), 'genstatic-'))
}

async function setup(contentDir) {
  const postsDir = join(contentDir, 'posts')
  const wireDir = join(contentDir, 'wire')
  await mkdir(postsDir, { recursive: true })
  await mkdir(wireDir, { recursive: true })
  await writeFile(join(postsDir, '2026-12-07-100032.json'), JSON.stringify(digestA))
  await writeFile(join(postsDir, '2026-12-06-100010.json'), JSON.stringify(digestB))
  await writeFile(join(postsDir, '2026-12-02-140020.json'), JSON.stringify(digestC))
  await writeFile(join(postsDir, '2026-11-20-100030.json'), JSON.stringify(digestD))
  await writeFile(join(wireDir, 'index.json'), JSON.stringify([
    { slug: '2026-12-07-100032', type: 'main', title: digestA.headline, publishedAt: digestA.dateISO, blockHeight: 979170 },
    { slug: '2026-12-06-100010', type: 'main', title: 'Andere Headline als im Digest', publishedAt: digestB.dateISO, blockHeight: 979000 },
    { slug: '2026-12-02-140020', type: 'main', title: digestC.headline, publishedAt: digestC.dateISO, blockHeight: 978500 },
    { slug: '2026-11-20-100030', type: 'main', title: digestD.headline, publishedAt: digestD.dateISO, blockHeight: 977000 }
  ]))
}

describe('generateStatic', () => {
  it('erzeugt 3 HTML-Dateien, Titel, Archiv-Gruppierung', async () => {
    const root = await tempDir()
    const contentDir = join(root, 'content')
    const distDir = join(root, 'dist')
    await setup(contentDir)
    // Vite erzeugt gehashte Asset-Namen
    await mkdir(join(distDir, 'assets'), { recursive: true })
    await writeFile(join(distDir, 'assets', 'index-AbC123.css'), 'body{}')
    await writeFile(join(distDir, 'assets', 'index-XyZ789.js'), 'export{}')
    try {
      const files = await generateStatic({ contentDir, distDir })
      expect(files.sort()).toEqual([
        'posts/2026-11-20-100030/index.html',
        'posts/2026-11/index.html',
        'posts/2026-12-02-140020/index.html',
        'posts/2026-12-06-100010/index.html',
        'posts/2026-12-07-100032/index.html',
        'posts/2026-12/index.html',
        'posts/index.html'
      ])
      const postHtml = await readFile(join(distDir, 'posts', '2026-12-07-100032', 'index.html'), 'utf8')
      expect(postHtml).toContain('<title>NEWSDESK | 07.12.26 10:00 CET</title>')
      expect(postHtml).not.toContain('<title>Bitcoin-Marke bei 120000 Dollar')
      expect(postHtml).toContain('Bitcoin-Marke bei 120000 Dollar') // Originale Headline bleibt als Inhalt
      expect(postHtml).toContain('/assets/site.css') // stabiler Pfad, überlebt neue Builds
      expect(postHtml).not.toContain('<script type="module"')
      expect(postHtml).toContain('<div class="app">') // Zentrierungs-Container wie SPA
      expect(postHtml).toContain('href="/?back=1"') // Rücklink zum Wire
      expect(postHtml).toContain('Bitcoin übersteigt 120000 Dollar')
      expect(postHtml).toContain('KI-generierte Zusammenfassungen')
      expect(postHtml).toContain('site-footer') // gleicher Footer wie Startseite
      expect(postHtml).toContain('Datenschutz')
      expect(postHtml).toContain('class="market-row"') // Werteband auch auf Detailseite
expect(postHtml).toContain('Einträge von') // Meta-Zeile der Detailseite
      // Header wie Startseite: RSS-Button + Theme-Toggle
      expect(postHtml).toContain('rss-button')
      expect(postHtml).toContain('theme-toggle')
      expect(postHtml).toContain('<link rel="alternate" type="application/rss+xml" title="NewsDesk — alle Ausgaben" href="/feed.xml" />')
      expect(postHtml).toContain('href="/feed.json"')
      const archivHtml = await readFile(join(distDir, 'posts', 'index.html'), 'utf8')
      expect(archivHtml).toContain('Dezember 2026')
      expect(archivHtml).toContain('<div class="app">')
      const archiv = await readFile(join(distDir, 'posts', '2026-12', 'index.html'), 'utf8')
      expect(archiv).toContain('/posts/2026-12-07-100032/')
      expect(archiv).toContain('/posts/2026-12-06-100010/')
      const postB = await readFile(join(distDir, 'posts', '2026-12-06-100010', 'index.html'), 'utf8')
      expect(postB).toContain('<title>NEWSDESK | 06.12.26 10:00 CET</title>')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
