import type { Digest, MarketQuote, RawItem } from '../shared/types.js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { loadSources } from './sources.js'
import { fetchFeeds } from './fetch.js'
import { fetchReleases, loadGhRepos } from './gh-releases.js'
import { filterThemedSources } from './themes.js'
import { saveRaw, pruneRaw } from './raw-store.js'
import { clusterItems, rankClusters } from './cluster.js'
import { fetchMarket } from './market.js'
import { composeWire, type ComposeContext } from './compose-wire.js'
import { validateDigest } from './validate.js'
import { publish, publishLatest, readMarketHistory } from './publish.js'
import { shouldPublish } from './schedule.js'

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
}

export interface RunWireResult {
  published: boolean
  reason?: 'outside-slot'
  digest?: Digest
  slot?: string
}

async function enrichChangePct(row: MarketQuote[], contentDir: string, now: Date): Promise<MarketQuote[]> {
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
  const guard = shouldPublish(deps.now)
  if (!guard.publish) {
    return { published: false, reason: 'outside-slot' }
  }

  const sources = loadSources(deps.sourcesPath ?? 'sources.yaml')
  const [items, releaseItems] = await Promise.all([
    fetchFeeds(sources, { now: deps.now, fetchImpl: deps.fetchImpl }),
    fetchGithubReleases(deps)
  ])
  // GitHub-Updates als eine Batch-Meldung statt Einzel-Ankündigungen
  const allItems = filterThemedSources([...items, ...batchReleaseItem(releaseItems, deps.now)])

  await saveRaw(deps.dataDir, deps.now.toISOString(), allItems)

  const cutoff = new Date(deps.now.getTime() - 14 * 24 * 60 * 60 * 1000)
  await pruneRaw(deps.dataDir, cutoff.toISOString())

  const clusters = clusterItems(allItems, { now: deps.now })
  if (clusters.length === 0) throw new EmptyWireError()

  const { row, blockHeight } = await fetchMarket({ now: deps.now, fetchImpl: deps.fetchImpl })
  // Quellen ohne intraday changePct (EUR/USD, Gold): Wertentwicklung aus der
  // Markt-Historie berechnen (letzter Wert aus anderem Slot). Vor Compose —
  // der LLM berührt Marktwerte weiter nicht, validate prüft gegen diese Zeile.
  const rowWithChange = await enrichChangePct(row, deps.contentDir, deps.now)

  const digest = await composeWire(guard.type, rankClusters(clusters), rowWithChange, {
    now: deps.now,
    slot: guard.slot || undefined,
    ...(blockHeight !== undefined ? { blockHeight } : {}),
    ...(deps.callLlmFn ? { callLlmFn: deps.callLlmFn } : {}),
    llmEnv: {
      apiKey: deps.env?.OPENCODE_API_KEY,
      ...(deps.env?.NEWSDESK_LLM_BASE_URL ? { baseUrl: deps.env.NEWSDESK_LLM_BASE_URL } : {}),
      ...(deps.env?.NEWSDESK_LLM_MODEL ? { model: deps.env.NEWSDESK_LLM_MODEL } : {})
    }
  })

  const validated = validateDigest(digest, rowWithChange)
  await publish(validated, { contentDir: deps.contentDir, now: deps.now })
  await publishLatest(validated, deps.contentDir)
  markReleasesAnnounced(deps, releaseItems)

  return { published: true, digest: validated, slot: guard.slot }
}
