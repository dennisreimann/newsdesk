import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { Digest, WireType } from '../shared/types.js'

export interface PublishedPost {
  slug: string
  jsonPath: string
  mdPath: string
}

export interface IndexEntry {
  slug: string
  type: WireType
  title: string
  publishedAt: string
  blockHeight?: number
}

export interface MarketHistoryEntry {
  dateISO: string
  slot: string
  quotes: Array<{ symbol: string; label: string; value: number; unit?: string; changePct?: number }>
}

export async function readMarketHistory(contentDir: string): Promise<MarketHistoryEntry[]> {
  try {
    return JSON.parse(await readFile(`${contentDir}/wire/market-history.json`, 'utf8')) as MarketHistoryEntry[]
  } catch {
    return []
  }
}

/** Zeitreihe für Charts: ein Eintrag je (Datum, Slot), aufsteigend. */
export async function updateMarketHistory(d: Digest, contentDir: string): Promise<void> {
  const hist = await readMarketHistory(contentDir)
  const entry: MarketHistoryEntry = {
    dateISO: d.dateISO,
    slot: d.slot,
    quotes: d.marketRow.map(({ symbol, label, value, unit, changePct }) => ({
      symbol, label, value, ...(unit !== undefined ? { unit } : {}), ...(changePct !== undefined ? { changePct } : {})
    }))
  }
  const merged = [...hist.filter(h => !(h.dateISO.slice(0, 10) === d.dateISO.slice(0, 10) && h.slot === d.slot)), entry]
    .sort((a, b) => new Date(a.dateISO).getTime() - new Date(b.dateISO).getTime())
  await mkdir(`${contentDir}/wire`, { recursive: true })
  await writeFile(`${contentDir}/wire/market-history.json`, JSON.stringify(merged, null, 2), 'utf8')
}

interface PublishOptions {
  contentDir: string
  now?: Date
}

/** Deterministischer Slug pro (Datum, Slot): Republish im selben Slot ersetzt die Ausgabe statt sie zu duplizieren. */
function slugFor(d: Digest): string {
  const day = d.dateISO.slice(0, 10)
  return `${day}-${d.slot}`
}

function marketTable(d: Digest): string {
  const header = '| Quote | Wert | Änderung | Quelle |\n|---|---|---|---|'
  const rows = d.marketRow.map(q => {
    const change = q.changePct !== undefined ? `${q.changePct.toFixed(2)} %` : '—'
    return `| ${q.label} | ${q.value} ${q.unit ?? ''} | ${change} | ${q.source} |`
  })
  return [header, ...rows].join('\n')
}

function digestMarkdown(d: Digest): string {
  const lines: string[] = []
  lines.push(`# NEWSDESK ${d.type.toUpperCase()} — ${d.headline}`)
  lines.push('')
  lines.push(d.dateISO)
  if (d.blockHeight !== undefined) lines.push(`Block ${d.blockHeight}`)
  lines.push('')
  lines.push('## Marktzeile')
  lines.push('')
  lines.push(marketTable(d))
  lines.push('')
  lines.push('## Meldungen')
  lines.push('')
  for (const item of d.items) {
    lines.push(`- **${item.title}**`)
    for (const line of item.summary.split('\n')) lines.push(`  ${line}`)
    lines.push('')
  }
  lines.push('---')
  lines.push('KI-generierte Zusammenfassungen · keine Anlageberatung')
  return lines.join('\n')
}

async function readIndexRaw(contentDir: string): Promise<IndexEntry[]> {
  try {
    const text = await readFile(`${contentDir}/wire/index.json`, 'utf8')
    return JSON.parse(text) as IndexEntry[]
  } catch {
    return []
  }
}

const PUBLISHED_TITLES_DAYS = 7

async function readPublishedTitlesRaw(contentDir: string): Promise<Array<{ title: string; dateISO: string }>> {
  try {
    return JSON.parse(await readFile(`${contentDir}/wire/published-titles.json`, 'utf8'))
  } catch {
    return []
  }
}

/** Meldungstitel der letzten 7 Tage — Basis für das Published-Dedupe in runWire. */
export async function readPublishedTitles(contentDir: string) {
  return readPublishedTitlesRaw(contentDir)
}

async function updatePublishedTitles(d: Digest, contentDir: string): Promise<void> {
  const existing = await readPublishedTitlesRaw(contentDir)
  const cutoff = Date.now() - PUBLISHED_TITLES_DAYS * 24 * 60 * 60 * 1000
  const kept = existing.filter(e => new Date(e.dateISO).getTime() >= cutoff)
  const entries = d.items.map(i => ({ title: i.title, dateISO: d.dateISO }))
  await mkdir(`${contentDir}/wire`, { recursive: true })
  await writeFile(`${contentDir}/wire/published-titles.json`, JSON.stringify([...kept, ...entries], null, 2), 'utf8')
}

export async function publishLatest(d: Digest, contentDir: string): Promise<void> {
  const wireDir = `${contentDir}/wire`
  await mkdir(wireDir, { recursive: true })
  await writeFile(`${wireDir}/latest.json`, JSON.stringify(d, null, 2), 'utf8')
}

export async function publish(d: Digest, opts: PublishOptions): Promise<PublishedPost> {
  const postsDir = `${opts.contentDir}/posts`
  const wireDir = `${opts.contentDir}/wire`
  await mkdir(postsDir, { recursive: true })
  await mkdir(wireDir, { recursive: true })

  const slug = slugFor(d)
  const jsonPath = `${postsDir}/${slug}.json`
  const mdPath = `${postsDir}/${slug}.md`
  await writeFile(jsonPath, JSON.stringify(d, null, 2), 'utf8')
  await writeFile(mdPath, digestMarkdown(d), 'utf8')
  await publishLatest(d, opts.contentDir)
  await updateMarketHistory(d, opts.contentDir)
  await updatePublishedTitles(d, opts.contentDir)

  const entry: IndexEntry = {
    slug,
    type: d.type,
    title: d.headline,
    publishedAt: d.dateISO,
    ...(d.blockHeight !== undefined ? { blockHeight: d.blockHeight } : {})
  }
  const index = [...(await readIndexRaw(opts.contentDir)).filter(e => e.slug !== slug), entry]
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
  await writeFile(`${wireDir}/index.json`, JSON.stringify(index, null, 2), 'utf8')

  return { slug, jsonPath, mdPath }
}

export async function readIndex(contentDir: string): Promise<IndexEntry[]> {
  return readIndexRaw(contentDir)
}
