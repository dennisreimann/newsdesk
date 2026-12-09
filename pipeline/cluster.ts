import type { Cluster, RawItem } from '../shared/types.js'

export interface ClusterOptions {
  now: Date
  windowMin?: number
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function trigrams(title: string): Set<string> {
  const norm = normalizeTitle(title)
  const set = new Set<string>()
  for (let i = 0; i < norm.length - 2; i++) set.add(norm.slice(i, i + 3))
  return set
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

const DEDUPE_STOPWORDS = new Set([
  'der', 'die', 'das', 'und', 'ist', 'von', 'mit', 'auf', 'fuer', 'um', 'im', 'in', 'an', 'am',
  'den', 'dem', 'des', 'ein', 'eine', 'sich', 'nicht', 'auch', 'noch', 'nur', 'seit', 'gegen',
  'zum', 'zur', 'vom', 'beim', 'es', 'man', 'aus', 'bei', 'nach', 'ueber', 'the'
])

/** Ähnlichkeit 0..1 für Published-Dedupe: max(Trigramm-Jaccard, Inhaltswort-Jaccard). */
export function similarTitles(a: string, b: string): number {
  const ta = trigrams(a)
  const tb = trigrams(b)
  const wa = new Set(normalizeTitle(a).split(' ').filter(w => w && !DEDUPE_STOPWORDS.has(w)))
  const wb = new Set(normalizeTitle(b).split(' ').filter(w => w && !DEDUPE_STOPWORDS.has(w)))
  return Math.max(jaccard(ta, tb), jaccard(wa, wb))
}

export function slugify(title: string): string {
  return normalizeTitle(title).replace(/\s+/g, '-').slice(0, 60) || 'meldung'
}

const CATEGORY_WEIGHT: Record<string, number> = { bitcoin: 3, ai: 3, security: 3, macro: 2 }

function weightFor(categories: string[]): number {
  let w = 1
  for (const c of categories) {
    const cw = CATEGORY_WEIGHT[c] ?? 1
    if (cw > w) w = cw
  }
  return w
}

export function clusterItems(items: RawItem[], opts: ClusterOptions): Cluster[] {
  const windowMs = (opts.windowMin ?? 300) * 60_000
  const clusters: Cluster[] = []

  for (const item of items) {
    const t = new Date(item.publishedAt).getTime()
    const tg = trigrams(item.title)
    let target: Cluster | undefined
    for (const cluster of clusters) {
      const { oldest, newest } = cluster.items.reduce(
        (acc, i) => {
          const tt = new Date(i.publishedAt).getTime()
          return { oldest: Math.min(acc.oldest, tt), newest: Math.max(acc.newest, tt) }
        },
        { oldest: Infinity, newest: -Infinity }
      )
      if (t < oldest - windowMs || t > newest + windowMs) continue
      if (jaccard(tg, trigrams(cluster.title)) >= 0.6) {
        target = cluster
        break
      }
    }
    if (target) {
      target.items.push(item)
      const w = Math.max(target.weight, weightFor(item.categories))
      target.weight = w
      target.confirmed = new Set(target.items.map(i => i.source)).size >= 2
    } else {
      clusters.push({
        key: `${slugify(item.title)}-${item.fetchedAt}`,
        title: item.title,
        items: [item],
        categories: [...item.categories],
        weight: weightFor(item.categories),
        confirmed: false
      })
    }
  }

  return clusters
}

export function rankClusters(clusters: Cluster[]): Cluster[] {
  return [...clusters].sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight
    if (a.confirmed !== b.confirmed) return a.confirmed ? -1 : 1
    const pa = Math.max(...a.items.map(i => new Date(i.publishedAt).getTime()))
    const pb = Math.max(...b.items.map(i => new Date(i.publishedAt).getTime()))
    return pb - pa
  })
}
