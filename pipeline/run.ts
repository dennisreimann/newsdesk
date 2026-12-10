import type { Cluster, Digest, MarketQuote, RawItem } from '../shared/types.js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { loadSources } from './sources.js'
import { fetchFeeds } from './fetch.js'
import { fetchReleases, loadGhRepos } from './gh-releases.js'
import { filterThemedSources } from './themes.js'
import { saveRaw } from './raw-store.js'
import { clusterItems, rankClusters, similarTitles } from './cluster.js'
import { fetchMarket } from './market.js'
import { composeWire, berlinISO, type ComposeContext } from './compose-wire.js'
import { validateDigest } from './validate.js'
import { publish, publishLatest, readIndex, readMarketHistory, readPublishedTitles } from './publish.js'
import { shouldPublish, lastDueSlot } from './schedule.js'

export class EmptyWireError extends Error {
  constructor() {
    super('Wire-Fenster leer: 0 Cluster nach Fetch')
    this.name = 'EmptyWireError'
  }
}

export interface RunWireDeps {
  now: Date
  dataDir: string
  contentDir: string
  fetchImpl?: typeof fetch
  callLlmFn?: ComposeContext['callLlmFn']
  env?: Record<string, string | undefined>
  sourcesPath?: string
  /** YAML mit GitHub-Repos (tägliche Release-Checks). */
  ghReposPath?: string
  /** Ablage für gh-announced.json (Default: dataDir). */
  stateDir?: string
  /** Force-Lauf: zuletzt fälligen Slot nachholen (Recovery) bzw. bereits
   *  veröffentlichten Slot erneut publishen (überschreibt, deterministischer Slug). */
  force?: boolean
}

export interface RunWireResult {
  published: boolean
  reason?: 'outside-slot' | 'already-published'
  digest?: Digest
  slot?: string
}

// Published-Dedupe: Cluster aussieben, deren Titel in den letzten 3 Ausgaben
// bereits veröffentlicht wurde (max aus Trigramm-/Wort-Jaccard;
// Kalibrierung: echte Dupes ≥ 0.30, Negativfälle ≤ 0.08 → Threshold 0.28).
const PUBLISHED_DEDUPE_THRESHOLD = 0.28
const PUBLISHED_DEDUPE_EDITIONS = 3

async function dedupeAgainstPublished(clusters: Cluster[], deps: RunWireDeps): Promise<Cluster[]> {
  const published = await readPublishedTitles(deps.contentDir)
  if (published.length === 0) return clusters
  const editions = [...new Set(published.map(p => p.dateISO))]
    .sort((a, b) => (a < b ? 1 : -1))
    .slice(0, PUBLISHED_DEDUPE_EDITIONS)
  const recent = published.filter(p => editions.includes(p.dateISO))
  if (recent.length === 0) return clusters
  return clusters.filter(c =>
    !recent.some(p => similarTitles(c.title, p.title) >= PUBLISHED_DEDUPE_THRESHOLD)
  )
}

export async function enrichChangePct(row: MarketQuote[], contentDir: string, now: Date): Promise<MarketQuote[]> {
  if (row.every(q => q.changePct !== undefined)) return row
  const hist = await readMarketHistory(contentDir)
  if (hist.length === 0) return row
  // Eigenen Slot ausschließen — sonst vergleicht sich der Lauf mit sich selbst.
  const day = now.toISOString().slice(0, 10)
  const guard = shouldPublish(now)
  const candidates = hist.filter(h => !(h.dateISO.slice(0, 10) === day && h.slot === guard.slot))
  if (candidates.length === 0) return row
  return row.map(q => {
    if (q.changePct !== undefined) return q
    // Zins-Quotes: keine %-Änderung anzeigen — deren Info ist der nächste
    // Entscheidungstermin (note), nicht ein ±0,00 % zwischen Entscheidungen.
    if (q.symbol === 'FEDRATE' || q.symbol === 'ECBRATE') return q
    const prev = [...candidates].reverse().find(h => h.quotes.some(pq => pq.symbol === q.symbol))
    const prevQuote = prev?.quotes.find(pq => pq.symbol === q.symbol)
    if (!prevQuote || prevQuote.value <= 0) return q
    return { ...q, changePct: (q.value - prevQuote.value) / prevQuote.value * 100 }
  })
}

function batchReleaseItem(releases: RawItem[], now: Date): RawItem[] {
  if (releases.length === 0) return []
  const { slot } = shouldPublish(now)
  const day = now.toISOString().slice(0, 10)
  const summary = releases.map(r => `${r.title}\n${r.url}`).join('\n')
  return [{
    id: `code-updates-${day}-${slot}`,
    source: 'github',
    title: `Code-Updates: ${releases.length} neues${releases.length === 1 ? 's' : ''} Release${releases.length === 1 ? '' : 's'}`,
    url: releases[0].url,
    summary,
    publishedAt: now.toISOString(),
    fetchedAt: now.toISOString(),
    categories: ['bitcoin']
  }]
}

async function fetchGithubReleases(deps: RunWireDeps): Promise<RawItem[]> {
  if (!deps.ghReposPath) return []
  const repos = loadGhRepos(deps.ghReposPath)
  let seen: string[] = []
  try {
    seen = JSON.parse(readFileSync(`${deps.stateDir ?? deps.dataDir}/gh-announced.json`, 'utf8'))
  } catch { /* erste Runde */ }
  return fetchReleases(repos, {
    now: deps.now,
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.env?.NEWSDESK_GH_TOKEN ? { token: deps.env.NEWSDESK_GH_TOKEN } : {}),
    seenIds: seen
  })
}

function markReleasesAnnounced(deps: RunWireDeps, releaseItems: RawItem[]): void {
  if (releaseItems.length === 0) return
  const stateDir = deps.stateDir ?? deps.dataDir
  mkdirSync(stateDir, { recursive: true })
  const stateFile = `${stateDir}/gh-announced.json`
  let seen: string[] = []
  try {
    seen = JSON.parse(readFileSync(stateFile, 'utf8'))
  } catch { /* erste Runde */ }
  writeFileSync(stateFile, JSON.stringify([...seen, ...releaseItems.map(i => i.id)]), 'utf8')
}

export async function runWire(deps: RunWireDeps): Promise<RunWireResult> {
  let guard = shouldPublish(deps.now)
  if (!guard.publish && deps.force) {
    // Force-Lauf: zuletzt fälligen Slot nachholen — verpasste Slots (z. B.
    // gedroppte Crons) lassen sich so per workflow_dispatch nachziehen.
    const past = lastDueSlot(deps.now)
    if (past) guard = { publish: true, type: past.type, slot: past.slot }
  }
  if (!guard.publish) {
    return { published: false, reason: 'outside-slot' }
  }

  // Idempotenz: Der Schedule tickt mehrfach pro Slot-Stunde (Absicherung
  // gegen gedroppte Crons). Ein bereits veröffentlichter Slot wird
  // übersprungen — kein zweiter Fetch/LLM-Lauf, kein Überschreiben des Digests.
  if (!deps.force) {
    const day = berlinISO(deps.now).slice(0, 10)
    const slug = `${day}-${guard.slot}`
    if ((await readIndex(deps.contentDir)).some(e => e.slug === slug)) {
      return { published: false, reason: 'already-published' }
    }
  }

  const sources = loadSources(deps.sourcesPath ?? 'sources.yaml')
  const [items, releaseItems] = await Promise.all([
    fetchFeeds(sources, { now: deps.now, fetchImpl: deps.fetchImpl }),
    fetchGithubReleases(deps)
  ])
  // GitHub-Updates als eine Batch-Meldung statt Einzel-Ankündigungen
  const allItems = filterThemedSources([...items, ...batchReleaseItem(releaseItems, deps.now)])

  await saveRaw(deps.dataDir, deps.now.toISOString(), allItems)
  // Rohdaten bleiben unbegrenzt erhalten (auditierte Historie, kein Prune).

  const clusters = await dedupeAgainstPublished(
    clusterItems(allItems, { now: deps.now }),
    deps
  )
  if (clusters.length === 0) throw new EmptyWireError()

  const { row, blockHeight } = await fetchMarket({ now: deps.now, fetchImpl: deps.fetchImpl })
  // Quellen ohne intraday changePct (EUR/USD, Gold): Wertentwicklung aus der
  // Markt-Historie berechnen (letzter Wert aus anderem Slot). Vor Compose —
  // der LLM berührt Marktwerte weiter nicht, validate prüft gegen diese Zeile.
  const rowWithChange = await enrichChangePct(row, deps.contentDir, deps.now)

  // Compose + Validate mit 1 Retry: Validierungsfehler (z. B. Deutsch-Heuristik)
  // gehen als Kontext zurück ans LLM, statt den Lauf hart zu beenden.
  let validated: Digest | undefined
  let lastError: string | undefined
  for (let attempt = 0; attempt < 2; attempt++) {
    const digest = await composeWire(guard.type, rankClusters(clusters), rowWithChange, {
      now: deps.now,
      slot: guard.slot || undefined,
      ...(blockHeight !== undefined ? { blockHeight } : {}),
      ...(deps.callLlmFn ? { callLlmFn: deps.callLlmFn } : {}),
      ...(lastError ? { previousError: lastError } : {}),
      llmEnv: {
        apiKey: deps.env?.OPENCODE_API_KEY,
        ...(deps.env?.NEWSDESK_LLM_BASE_URL ? { baseUrl: deps.env.NEWSDESK_LLM_BASE_URL } : {}),
        ...(deps.env?.NEWSDESK_LLM_MODEL ? { model: deps.env.NEWSDESK_LLM_MODEL } : {})
      }
    })
    try {
      validated = validateDigest(digest, rowWithChange)
      break
    } catch (err) {
      lastError = (err as Error).message
      if (attempt === 1) throw err
    }
  }
  await publish(validated, { contentDir: deps.contentDir, now: deps.now })
  await publishLatest(validated, deps.contentDir)
  markReleasesAnnounced(deps, releaseItems)

  return { published: true, digest: validated, slot: guard.slot }
}
