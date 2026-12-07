import { createHash } from 'node:crypto'
import Parser from 'rss-parser'
import type { RawItem, SourceConfig } from '../shared/types.js'

export interface FetchOptions {
  now?: Date
  fetchImpl?: typeof fetch
}

function sha256hex(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`)
  return res.text()
}

export async function fetchFeeds(
  sources: SourceConfig[],
  opts: FetchOptions = {}
): Promise<RawItem[]> {
  const now = opts.now ?? new Date()
  const fetchImpl = opts.fetchImpl ?? fetch
  const parser = new Parser()
  const fetchedAt = now.toISOString()
  const result: RawItem[] = []

  await Promise.all(
    sources.map(async source => {
      try {
        const text = await fetchText(source.feed, fetchImpl)
        const feed = await parser.parseString(text)
        const items = feed.items ?? []
        for (const item of items) {
          const url = item.link
          if (!url) continue
          const id = (item as { guid?: string }).guid ?? (item as { id?: string }).id ?? sha256hex(url)
          const publishedAt = item.isoDate ?? new Date(item.pubDate ?? Date.now()).toISOString()
          const summary = (item as { summary?: string }).summary ?? item.contentSnippet
          result.push({
            id,
            source: source.name,
            title: item.title ?? '',
            url,
            ...(summary ? { summary } : {}),
            publishedAt,
            fetchedAt,
            categories: source.categories.length > 0 ? [...source.categories] : ['sonstiges']
          })
        }
      } catch (err) {
        console.warn(`[fetch] Quelle übersprungen: ${source.name} (${(err as Error).message})`)
      }
    })
  )

  return result
}
