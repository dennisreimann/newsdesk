import { describe, expect, it, vi } from 'vitest'
import { fetchReleases, loadGhRepos } from './gh-releases.js'

const releaseJson = (tag: string, name: string, publishedAt: string, body = 'Änderungen') =>
  [{ tag_name: tag, name, html_url: `https://github.com/bitcoin/bitcoin/releases/tag/${tag}`, published_at: publishedAt, body }]

const now = new Date('2026-12-07T12:00:00Z')

describe('fetchReleases (Auth)', () => {
  it('sendet Authorization- und API-Version-Header bei Token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response('[]', { status: 200 })
    )
    await fetchReleases(['bitcoin/bitcoin'], { now, fetchImpl, seenIds: [], token: 'gh_t0k' })
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(String(url)).toContain('api.github.com')
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer gh_t0k',
      'X-GitHub-Api-Version': '2022-11-28'
    })
  })

  it('ohne Token kein Authorization-Header', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response('[]', { status: 200 })
    )
    await fetchReleases(['bitcoin/bitcoin'], { now, fetchImpl, seenIds: [] })
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined()
  })

  it('Tag-Fallback: alle GitHub-Calls tragen den Token', async () => {
    const fetchImpl = vi.fn((input: any) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.includes('/tags?')) {
        return Promise.resolve(new Response(JSON.stringify([
          { name: 'v1.0', commit: { url: 'https://api.github.com/repos/x/y/commits/abc' } }
        ]), { status: 200 }))
      }
      if (url.includes('/commits/')) {
        return Promise.resolve(new Response(JSON.stringify({ committer: { date: '2026-12-06T10:00:00Z' } }), { status: 200 }))
      }
      return Promise.resolve(new Response('[]', { status: 200 }))
    })
    const items = await fetchReleases(['x/y'], { now, fetchImpl: fetchImpl as unknown as typeof fetch, seenIds: [], token: 'gh_t0k' })
    expect(items.length).toBe(1)
    for (const [, init] of fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>) {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer gh_t0k')
    }
  })
})

describe('fetchReleases', () => {
  it('mappt Releases zu RawItems', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(releaseJson('v29.0', 'Bitcoin Core 29.0', '2026-12-06T10:00:00Z')), { status: 200 })
    )
    const items = await fetchReleases(['bitcoin/bitcoin'], { now, fetchImpl, seenIds: [] })
    expect(items.length).toBe(1)
    expect(items[0].id).toBe('bitcoin/bitcoin-v29.0')
    expect(items[0].source).toBe('github:bitcoin/bitcoin')
    expect(items[0].title).toContain('v29.0')
    expect(items[0].url).toBe('https://github.com/bitcoin/bitcoin/releases/tag/v29.0')
    expect(items[0].publishedAt).toBe('2026-12-06T10:00:00Z')
    expect(items[0].categories).toEqual(['bitcoin'])
    expect(items[0].summary).toContain('Änderungen')
  })

  it('filtert Releases außerhalb des Cutoffs', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(releaseJson('v28.0', 'Bitcoin Core 28.0', '2026-11-01T10:00:00Z')), { status: 200 })
    )
    const items = await fetchReleases(['bitcoin/bitcoin'], { now, fetchImpl, seenIds: [], cutoffDays: 3 })
    expect(items).toEqual([])
  })

  it('filtert bereits angekündigte Releases (seenIds)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(releaseJson('v29.0', 'Bitcoin Core 29.0', '2026-12-06T10:00:00Z')), { status: 200 })
    )
    const items = await fetchReleases(['bitcoin/bitcoin'], { now, fetchImpl, seenIds: ['bitcoin/bitcoin-v29.0'] })
    expect(items).toEqual([])
  })

  it('isoliert Fehler pro Repo', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new Error('429'))
      .mockResolvedValueOnce(new Response(JSON.stringify(releaseJson('v1.1', 'LND 1.1', '2026-12-06T10:00:00Z')), { status: 200 }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const items = await fetchReleases(['lightningnetwork/lnd', 'a/b'], { now, fetchImpl, seenIds: [] })
    expect(items.length).toBe(1)
    expect(items[0].source).toBe('github:a/b')
    warn.mockRestore()
  })

  it('Mehrere Releases pro Repo, sortiert nach publishedAt', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([
        ...releaseJson('v29.0', 'Core 29.0', '2026-12-06T10:00:00Z'),
        ...releaseJson('v28.1', 'Core 28.1', '2026-12-05T10:00:00Z')
      ]), { status: 200 })
    )
    const items = await fetchReleases(['bitcoin/bitcoin'], { now, fetchImpl, seenIds: [] })
    expect(items.map(i => i.id)).toEqual(['bitcoin/bitcoin-v29.0', 'bitcoin/bitcoin-v28.1'])
  })
})

describe('Tag-Fallback (Repos ohne Releases)', () => {
  const tagJson = (tag: string, sha: string) => [{ name: tag, commit: { sha, url: `https://api.github.com/repos/GrapheneOS/platform_manifest/git/commits/${sha}` } }]

  it('ohne Releases → Tags mit Commit-Datum und tree-URL', async () => {
    const fetchImpl = vi.fn(async (input: any) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.includes('/releases')) return new Response('[]', { status: 200 })
      if (url.includes('/tags')) return new Response(JSON.stringify(tagJson('2026120700', 'abc123')), { status: 200 })
      if (url.includes('/git/commits/')) return new Response(JSON.stringify({ committer: { date: '2026-12-06T10:00:00Z' }, author: { date: '2026-12-06T10:00:00Z' }, message: 'Build 2026120700' }), { status: 200 })
      throw new Error(`unexpected: ${url}`)
    }) as unknown as typeof fetch
    const items = await fetchReleases(['GrapheneOS/platform_manifest'], { now, fetchImpl, seenIds: [] })
    expect(items.length).toBe(1)
    expect(items[0].id).toBe('GrapheneOS/platform_manifest-tag-2026120700')
    expect(items[0].url).toBe('https://github.com/GrapheneOS/platform_manifest/tree/2026120700')
    expect(items[0].publishedAt).toBe('2026-12-06T10:00:00Z')
    expect(items[0].title).toContain('2026120700')
  })

  it('alter Tag (Commit-Datum außerhalb Cutoff) → gefiltert', async () => {
    const fetchImpl = vi.fn(async (input: any) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.includes('/releases')) return new Response('[]', { status: 200 })
      if (url.includes('/tags')) return new Response(JSON.stringify(tagJson('2026010100', 'old123')), { status: 200 })
      if (url.includes('/git/commits/')) return new Response(JSON.stringify({ committer: { date: '2026-01-01T10:00:00Z' }, author: { date: '2026-01-01T10:00:00Z' }, message: 'Build' }), { status: 200 })
      throw new Error(`unexpected: ${url}`)
    }) as unknown as typeof fetch
    const items = await fetchReleases(['GrapheneOS/platform_manifest'], { now, fetchImpl, seenIds: [], cutoffDays: 3 })
    expect(items).toEqual([])
  })

  it('Repo MIT Releases → kein Tag-Fallback', async () => {
    const fetchImpl = vi.fn(async (input: any) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.includes('/releases')) return new Response(JSON.stringify(releaseJson('v1.0', 'Rel', '2026-12-06T10:00:00Z')), { status: 200 })
      throw new Error(`unexpected: ${url}`)
    }) as unknown as typeof fetch
    const items = await fetchReleases(['bitcoin/bitcoin'], { now, fetchImpl, seenIds: [] })
    expect(items.length).toBe(1)
    expect(items[0].url).toContain('/releases/tag/v1.0')
  })
})

describe('loadGhRepos', () => {
  it('lädt Repo-Liste und dedupliziert', () => {
    const repos = loadGhRepos('pipeline/fixtures/gh-repos.yaml')
    expect(repos).toEqual(['bitcoin/bitcoin', 'lightningnetwork/lnd', 'mempool/mempool'])
  })
})
