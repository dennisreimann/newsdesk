import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWire, EmptyWireError, enrichChangePct } from './run.js'
import type { MarketQuote } from '../shared/types.js'

const rssXml = `<rss version="2.0"><channel>
<item><guid>art-1</guid><title>EZB senkt Leitzins um 25 Basispunkte</title><link>https://wsj.com/a</link><description>Die EZB senkt den Leitzins.</description><pubDate>Mon, 07 Dec 2026 08:00:00 GMT</pubDate></item>
<item><guid>art-2</guid><title>EZB senkt Leitzins um 25 Basispunkte</title><link>https://cnbc.com/b</link><description>Die EZB senkt den Leitzins.</description><pubDate>Mon, 07 Dec 2026 08:30:00 GMT</pubDate></item>
</channel></rss>`

const validDigestJson = JSON.stringify({
  headline: 'EZB senkt Leitzins',
  items: [{ title: 'EZB senkt Leitzins', summary: 'Die Bank senkt den Satz und wurde mehrfach bestätigt.\n\nQuellen: https://wsj.com/a', sources: ['https://wsj.com/a'] }]
})

const market = [
  { symbol: 'BTC', label: 'Bitcoin', value: 120000, source: 'hyperliquid', fetchedAt: '2026-12-07T10:00:00Z' },
  { symbol: 'GOLD', label: 'Gold', value: 2700, source: 'gold-api', fetchedAt: '2026-12-07T10:00:00Z' },
  { symbol: 'EURUSD', label: 'EUR/USD', value: 1.1, source: 'frankfurter', fetchedAt: '2026-12-07T10:00:00Z' }
]

const happyFetch: typeof fetch = (async (input: any) => {
  const url = typeof input === 'string' ? input : input.url
  if (url.includes('hyperliquid')) return new Response(JSON.stringify({ allMids: { BTC: '120000' } }), { headers: { 'content-type': 'application/json' } })
  if (url.includes('frankfurter')) return new Response(JSON.stringify({ rates: { EUR: 0.9 } }), { headers: { 'content-type': 'application/json' } })
  if (url.includes('gold-api')) return new Response(JSON.stringify({ price: 2700 }), { headers: { 'content-type': 'application/json' } })
  if (url.includes('DFEDTARU')) return new Response('observation_date,DFEDTARU\n2026-12-07,4.00')
  if (url.includes('fredgraph')) return new Response('observation_date,X\n2026-12-05,1\n2026-12-07,2')
  if (url.includes('data-api.ecb.europa.eu') && url.includes('/YC/')) return new Response('KEY,TIME_PERIOD,OBS_VALUE\nPY_10Y,2026-12-03,3.28\nPY_10Y,2026-12-04,3.24')
  if (url.includes('data-api.ecb.europa.eu')) return new Response('KEY,TIME_PERIOD,OBS_VALUE\nDFR,2026-09-16,2.5')
  if (url.includes('mempool')) return new Response('875000')
  if (url.includes('api.github.com')) return new Response(JSON.stringify([{ tag_name: 'v29.0', name: 'Bitcoin Core 29.0', html_url: 'https://github.com/bitcoin/bitcoin/releases/tag/v29.0', published_at: '2026-12-06T10:00:00Z', body: 'Neue Version' }]), { headers: { 'content-type': 'application/json' } })
  if (url.includes('yahoo')) return new Response('blocked', { status: 429 })
  // Catch-all: Quellen-Feeds (sources.yaml) → RSS-Fixture
  return new Response(rssXml, { headers: { 'content-type': 'application/xml' } })
}) as unknown as typeof fetch

const slot10 = new Date('2026-12-07T09:00:00Z') // 10:00 CET

describe('runWire', () => {
  it('(a) außerhalb Slots → outside-slot, keine Dateien', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    try {
      const result = await runWire({
        now: new Date('2026-12-07T20:00:00Z'),
        dataDir: join(root, 'data'),
        contentDir: join(root, 'content'),
        fetchImpl: happyFetch,
        sourcesPath: 'sources.yaml'
      })
      expect(result).toEqual({ published: false, reason: 'outside-slot' })
      const contentFiles = await readdir(join(root, 'content')).catch(() => [])
      expect(contentFiles).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(b) 0 Items → EmptyWireError, kein Publish', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    try {
      const emptyFetch: typeof fetch = async () => {
        throw new Error('netz weg')
      }
      await expect(runWire({
        now: slot10,
        dataDir: join(root, 'data'),
        contentDir: join(root, 'content'),
        fetchImpl: emptyFetch,
        sourcesPath: 'sources.yaml'
      })).rejects.toThrow(EmptyWireError)
      const contentFiles = await readdir(join(root, 'content')).catch(() => [])
      expect(contentFiles).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(e) Published-Dedupe: Cluster ähnlich zu gestern veröffentlichter Meldung wird ausgesiebt', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    try {
      const contentDir = join(root, 'content')
      await mkdir(join(contentDir, 'wire'), { recursive: true })
      await writeFile(join(contentDir, 'wire', 'published-titles.json'), JSON.stringify([
        { title: 'EZB senkt Leitzins um 25 Basispunkte gestern', dateISO: '2026-12-06T10:00:00+01:00' },
        { title: 'Meldung A der drittletzten Ausgabe', dateISO: '2026-12-06T06:00:00+01:00' },
        { title: 'Meldung B der viertletzten Ausgabe', dateISO: '2026-12-05T22:00:00+01:00' }
      ]))
      await expect(runWire({
        now: slot10, dataDir: join(root, 'data'), contentDir,
        fetchImpl: happyFetch, sourcesPath: 'sources.yaml', callLlmFn: vi.fn().mockResolvedValue(validDigestJson)
      })).rejects.toThrow(EmptyWireError) // alle Items sind die gedoppelte Story (in den letzten 3 Ausgaben)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(f) Published-Dedupe: unähnlicher Titel bleibt unberührt', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    try {
      const contentDir = join(root, 'content')
      await mkdir(join(contentDir, 'wire'), { recursive: true })
      await writeFile(join(contentDir, 'wire', 'published-titles.json'), JSON.stringify([
        { title: 'EZB senkt Leitzins um 25 Basispunkte (4. Ausgabe)', dateISO: '2026-12-05T22:00:00+01:00' }, // außerhalb der 3 neuesten Ausgaben
        { title: 'Vollkommen andere Meldung über Börsen in Tokio', dateISO: '2026-12-06T10:00:00+01:00' }
      ]))
      const result = await runWire({
        now: slot10, dataDir: join(root, 'data'), contentDir,
        fetchImpl: happyFetch, sourcesPath: 'sources.yaml', callLlmFn: vi.fn().mockResolvedValue(validDigestJson),
        ghReposPath: 'pipeline/fixtures/gh-repos.yaml', stateDir: join(root, 'data')
      })
      expect(result.published).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(g) NEWSDESK_GH_TOKEN fließt als Authorization-Header in GitHub-API-Calls', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    try {
      const calls: Array<{ url: string; init?: RequestInit }> = []
      const recordingFetch: typeof fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input?.url
        if (String(url).includes('api.github.com')) calls.push({ url: String(url), init })
        return happyFetch(input, init)
      }) as unknown as typeof fetch
      const result = await runWire({
        now: slot10, dataDir: join(root, 'data'), contentDir: join(root, 'content'),
        fetchImpl: recordingFetch, sourcesPath: 'sources.yaml', callLlmFn: vi.fn().mockResolvedValue(validDigestJson),
        ghReposPath: 'pipeline/fixtures/gh-repos.yaml', stateDir: join(root, 'data'),
        env: { NEWSDESK_GH_TOKEN: 'gh_t0k' }
      })
      expect(result.published).toBe(true)
      expect(calls.length).toBeGreaterThan(0)
      for (const { init } of calls) {
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer gh_t0k')
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(d) Validierungsfehler → 1 Compose-Retry mit Fehlermeldung, dann publish', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    try {
      const llmFn = vi.fn()
        .mockResolvedValueOnce(JSON.stringify({ headline: 'X', items: [{ title: 'T', summary: 'Prices surged above resistance', sources: ['https://theblock.co/post/1'] }] }))
        .mockResolvedValueOnce(validDigestJson)
      const result = await runWire({
        now: slot10, dataDir: join(root, 'data'), contentDir: join(root, 'content'),
        fetchImpl: happyFetch, sourcesPath: 'sources.yaml', callLlmFn: llmFn,
        ghReposPath: 'pipeline/fixtures/gh-repos.yaml', stateDir: join(root, 'data')
      })
      expect(result.published).toBe(true)
      expect(llmFn).toHaveBeenCalledTimes(2)
      // Fehlermeldung als Zusatzkontext im Retry
      const retryUser = llmFn.mock.calls[1][0].user
      expect(retryUser).toMatch(/ungültig|fehlgeschlagen/i)
      expect(retryUser).toMatch(/items\[0\]\.summary/)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(c) Happy Path → published, Dateien geschrieben', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    const llmFn = vi.fn().mockResolvedValue(validDigestJson)
    // Historie der Vorwoche → EUR/USD bekommt Wertentwicklung (Quelle liefert kein changePct)
    const contentDir = join(root, 'content')
    await mkdir(contentDir, { recursive: true })
    await mkdir(join(contentDir, 'wire'), { recursive: true })
    await writeFile(join(contentDir, 'wire', 'market-history.json'), JSON.stringify([
      { dateISO: '2026-12-04T10:00:00+01:00', slot: '10', quotes: [{ symbol: 'EURUSD', label: 'EUR/USD', value: 1.08 }] }
    ]))
    try {
      const result = await runWire({
        now: slot10,
        dataDir: join(root, 'data'),
        contentDir: join(root, 'content'),
        fetchImpl: happyFetch,
        sourcesPath: 'sources.yaml',
        callLlmFn: llmFn,
        env: { NEWSDESK_LLM_BASE_URL: 'https://example.com/llm', OPENCODE_API_KEY: 'k', NEWSDESK_LLM_MODEL: 'glm-5.3-flash' },
        ghReposPath: 'pipeline/fixtures/gh-repos.yaml',
        stateDir: join(root, 'data')
      })
      expect(result.published).toBe(true)
      const llmEnv = llmFn.mock.calls[0][1] as any
      expect(llmEnv.baseUrl).toBe('https://example.com/llm')
      expect(llmEnv.apiKey).toBe('k')
      expect(llmEnv.model).toBe('glm-5.3-flash')
      const postsDir = join(root, 'content', 'posts')
      const posts = await readdir(postsDir)
      expect(posts.some(f => f.endsWith('.json'))).toBe(true)
      await readFile(join(root, 'content', 'wire', 'index.json'), 'utf8')
      await readFile(join(root, 'content', 'wire', 'latest.json'), 'utf8')
      const raw = JSON.parse(await readFile(join(root, 'data', '2026-12-07.json'), 'utf8'))
      expect(raw.length).toBeGreaterThan(0)
      // Releases als eine Batch-Meldung (eine Meldung, alle Updates im Summary)
      const batch = raw.find((i: any) => i.source === 'github')
      expect(batch).toBeTruthy()
      expect(batch.id).toBe('code-updates-2026-12-07-10')
      expect(batch.title).toMatch(/Code-Updates/)
      expect(batch.summary).toContain('bitcoin/bitcoin — Release v29.0')
      expect(batch.summary).toContain('lightningnetwork/lnd — Release v29.0')
      expect(batch.url).toBe('https://github.com/bitcoin/bitcoin/releases/tag/v29.0')
      // Releases werden als angekündigt markiert (Dedupe über Läufe)
      const announced = JSON.parse(await readFile(join(root, 'data', 'gh-announced.json'), 'utf8'))
      expect(announced).toContain('bitcoin/bitcoin-v29.0')
      // Digest enthält Marktzeile unverändert
      const digest = JSON.parse(await readFile(join(postsDir, posts.find(f => f.endsWith('.json'))!), 'utf8'))
      expect(digest.marketRow.length).toBe(6)
      expect(digest.marketRow.find((q: any) => q.symbol === 'DE10Y')?.value).toBeCloseTo(3.24)
      expect(digest.marketRow.find((q: any) => q.symbol === 'FEDRATE')?.value).toBe(4.0)
      expect(digest.marketRow.find((q: any) => q.symbol === 'ECBRATE')?.note).toMatch(/\d{2}\.\d{2}\.\d{4}/) // nächster Termin aus rates-calendar.yaml
      expect(digest.marketRow.find((q: any) => q.symbol === 'BTC').value).toBe(120000)
      const eurusd = digest.marketRow.find((q: any) => q.symbol === 'EURUSD')
      expect(eurusd.value).toBeCloseTo(1 / 0.9)
      expect(eurusd.changePct).toBeCloseTo((1 / 0.9 - 1.08) / 1.08 * 100)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(d) bereits veröffentlichter Slot → already-published, kein LLM-Aufruf', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    const contentDir = join(root, 'content')
    await mkdir(join(contentDir, 'wire'), { recursive: true })
    await writeFile(join(contentDir, 'wire', 'index.json'), JSON.stringify([
      { slug: '2026-12-07-10', type: 'main', title: 'Frühere Ausgabe', publishedAt: '2026-12-07T10:00:00+01:00' }
    ]))
    const llmFn = vi.fn().mockResolvedValue(validDigestJson)
    try {
      const result = await runWire({
        now: slot10,
        dataDir: join(root, 'data'),
        contentDir,
        fetchImpl: happyFetch,
        sourcesPath: 'sources.yaml',
        callLlmFn: llmFn
      })
      expect(result).toEqual({ published: false, reason: 'already-published' })
      expect(llmFn).not.toHaveBeenCalled()
      const posts = await readdir(join(contentDir, 'posts')).catch(() => [])
      expect(posts).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(e) force im veröffentlichten Slot → Republish (überschreibt)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    const contentDir = join(root, 'content')
    await mkdir(join(contentDir, 'wire'), { recursive: true })
    await writeFile(join(contentDir, 'wire', 'index.json'), JSON.stringify([
      { slug: '2026-12-07-10', type: 'main', title: 'Frühere Ausgabe', publishedAt: '2026-12-07T10:00:00+01:00' }
    ]))
    const llmFn = vi.fn().mockResolvedValue(validDigestJson)
    try {
      const result = await runWire({
        now: slot10,
        dataDir: join(root, 'data'),
        contentDir,
        fetchImpl: happyFetch,
        sourcesPath: 'sources.yaml',
        callLlmFn: llmFn,
        force: true
      })
      expect(result.published).toBe(true)
      expect(llmFn).toHaveBeenCalled()
      const digest = JSON.parse(await readFile(join(contentDir, 'posts', '2026-12-07-10.json'), 'utf8'))
      expect(digest.headline).toBe('EZB senkt Leitzins')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('(f) force außerhalb des Slots → veröffentlicht zuletzt fälligen Slot (Recovery)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    const contentDir = join(root, 'content')
    const llmFn = vi.fn().mockResolvedValue(validDigestJson)
    try {
      // 20:00Z = 21:00 Berlin — Slot 18 (evening) war heute fällig
      const result = await runWire({
        now: new Date('2026-12-07T20:00:00Z'),
        dataDir: join(root, 'data'),
        contentDir,
        fetchImpl: happyFetch,
        sourcesPath: 'sources.yaml',
        callLlmFn: llmFn,
        force: true
      })
      expect(result.published).toBe(true)
      expect(result.slot).toBe('18')
      expect(result.digest?.type).toBe('evening')
      const digest = JSON.parse(await readFile(join(contentDir, 'posts', '2026-12-07-18.json'), 'utf8'))
      expect(digest.slot).toBe('18')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('enrichChangePct', () => {
  it('Zins-Quotes (FEDRATE/ECBRATE) bekommen kein changePct aus der Historie — dort steht nur der Entscheidungs-Termin', async () => {
    const root = await mkdtemp(join(tmpdir(), 'runwire-'))
    try {
      const contentDir = join(root, 'content')
      await mkdir(join(contentDir, 'wire'), { recursive: true })
      await writeFile(join(contentDir, 'wire', 'market-history.json'), JSON.stringify([
        { dateISO: '2026-12-08T10:00:00+01:00', slot: '10', quotes: [
          { symbol: 'BTC', label: 'Bitcoin', value: 100000 },
          { symbol: 'FEDRATE', label: 'Fed-Zins', value: 4.0 }
        ] }
      ]))
      const row: MarketQuote[] = [
        { symbol: 'BTC', label: 'Bitcoin', value: 101000, source: 'hyperliquid', fetchedAt: '2026-12-09T10:00:00Z' },
        { symbol: 'FEDRATE', label: 'Fed-Zins', value: 4.0, unit: '%', source: 'fred', fetchedAt: '2026-12-09T10:00:00Z', note: '17.12.2026' }
      ]
      const enriched = await enrichChangePct(row, contentDir, new Date('2026-12-09T09:00:00Z'))
      expect(enriched.find(q => q.symbol === 'BTC')?.changePct).toBeCloseTo(1, 5)
      expect(enriched.find(q => q.symbol === 'FEDRATE')?.changePct).toBeUndefined()
      expect(enriched.find(q => q.symbol === 'FEDRATE')?.note).toBe('17.12.2026')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
