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

/** Merge-Schwelle für Cluster. Kalibriert an realen Cross-Outlet-Headlines
 *  derselben Story (Ledger/Taproot 2026-12-11): echte Dupes 0.22–0.44,
 *  verschiedene Stories ≤ 0.085 — deckungsgleich mit der Published-Dedupe-
 *  Kalibrierung („echte Dupes ≥ 0.30, Negativfälle ≤ 0.08“). Der alte Wert
 *  0.6 mergte praktisch nichts (992 Items → 992 Singletons, Run 12-11). */
const CLUSTER_MERGE_THRESHOLD = 0.3

/** Bitcoin-Ranking-Bonus: bei gleichem Gewicht (und Confirmed-Status
 *  beeinflusst der Bonus die Reihenfolge) schlägt Bitcoin AI/Security —
 *  redaktioneller Schwerpunkt der Wire. */
export const BITCOIN_RANK_BONUS = 0.5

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

  // Merge-Ähnlichkeit = similarTitles (max aus Trigramm- und Inhaltswort-
  // Jaccard) — reine Trigramme brechen bei kurzen Headlines mit umgestellten
  // Worten (Ledger-Story 2026-12-11: 0.103 Trigramm vs 0.412 mit Wortsignal).
  // Memoization je Titel-Paar.
  const simCache = new Map<string, number>()
  const simOf = (a: string, b: string): number => {
    const key = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`
    let s = simCache.get(key)
    if (s === undefined) {
      s = similarTitles(a, b)
      simCache.set(key, s)
    }
    return s
  }

  for (const item of items) {
    const t = new Date(item.publishedAt).getTime()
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
      // Best match gegen ALLE Mitglieds-Titel, nicht nur den Anker-Titel.
      const sim = Math.max(...cluster.items.map(i => simOf(item.title, i.title)))
      if (sim >= CLUSTER_MERGE_THRESHOLD) {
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

  return mergeSimilarClusters(clusters, windowMs, simOf)
}

/** Spanne zweier Cluster (ms), für Zeitfenster-Check beim Cluster-Merge. */
function spanOf(c: Cluster): { oldest: number; newest: number } {
  return c.items.reduce(
    (acc, i) => {
      const tt = new Date(i.publishedAt).getTime()
      return { oldest: Math.min(acc.oldest, tt), newest: Math.max(acc.newest, tt) }
    },
    { oldest: Infinity, newest: -Infinity }
  )
}

function mergeInto(target: Cluster, source: Cluster): void {
  target.items.push(...source.items)
  target.weight = Math.max(target.weight, source.weight)
  target.confirmed = new Set(target.items.map(i => i.source)).size >= 2
}

/** Zweite Phase: Cluster verschmelzen, deren MITGLIEDER paarweise ähnlich sind
 *  — der inkrementelle Durchlauf matcht nur gegen den ersten passenden Cluster
 *  und lässt so Ketten zurück (A≈B, B≈C, aber A lief zuerst). Läuft bis stabil. */
function mergeSimilarClusters(
  clusters: Cluster[],
  windowMs: number,
  simOf: (a: string, b: string) => number
): Cluster[] {
  let merged = true
  while (merged) {
    merged = false
    outer: for (let i = 0; i < clusters.length; i++) {
      for (let j = clusters.length - 1; j > i; j--) {
        const a = clusters[i]!
        const b = clusters[j]!
        const sa = spanOf(a)
        const sb = spanOf(b)
        // Gleiche Fenster-Semantik wie der inkrementelle Lauf: JEDES Mitglied
        // des einen Clusters muss im (erweiterten) Spanne des anderen liegen.
        const inSpan = (t: number, s: { oldest: number; newest: number }): boolean =>
          t >= s.oldest - windowMs && t <= s.newest + windowMs
        if (!a.items.every(ia => inSpan(new Date(ia.publishedAt).getTime(), sb))) continue
        if (!b.items.every(ib => inSpan(new Date(ib.publishedAt).getTime(), sa))) continue
        let sim = 0
        for (const ia of a.items) {
          for (const ib of b.items) {
            sim = Math.max(sim, simOf(ia.title, ib.title))
          }
        }
        if (sim >= CLUSTER_MERGE_THRESHOLD) {
          mergeInto(a, b)
          clusters.splice(j, 1)
          merged = true
          break outer
        }
      }
    }
  }
  return clusters
}

export function rankClusters(clusters: Cluster[]): Cluster[] {
  const bonus = (c: Cluster): number =>
    c.categories.includes('bitcoin') || c.items.some(i => i.categories.includes('bitcoin'))
      ? BITCOIN_RANK_BONUS
      : 0
  return [...clusters].sort((a, b) => {
    const wa = a.weight + bonus(a)
    const wb = b.weight + bonus(b)
    if (wb !== wa) return wb - wa
    if (a.confirmed !== b.confirmed) return a.confirmed ? -1 : 1
    const pa = Math.max(...a.items.map(i => new Date(i.publishedAt).getTime()))
    const pb = Math.max(...b.items.map(i => new Date(i.publishedAt).getTime()))
    return pb - pa
  })
}
