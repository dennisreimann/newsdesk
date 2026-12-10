import { readFileSync } from 'node:fs'
import type { Cluster, Digest, MarketQuote, WireType } from '../shared/types.js'
import { DigestSchema } from '../shared/types.js'
import { callLlm, type LlmEnv } from './llm.js'
import { parseJsonLenient } from './json-repair.js'
import { rankClusters } from './cluster.js'
import { classifyTheme } from './themes.js'

export interface ComposeContext {
  now: Date
  blockHeight?: number
  llmEnv?: LlmEnv
  /** Wird normalerweise von shouldPublish/runWire gesetzt; Default aus Typ. */
  slot?: '06' | '10' | '14' | '18' | '22'
  callLlmFn?: typeof callLlm
  /** Validierungsfehler des Vorlaufs — als Kontext im Retry. */
  previousError?: string
}

const DEFAULT_SLOT: Record<WireType, '06' | '10' | '14' | '18' | '22'> = {
  main: '10',
  morning: '06',
  evening: '18',
  weekly: '06'
}

/** `dateISO` = Wanduhrzeit in Europe/Berlin mit Offset (CET +01:00 / CEST +02:00). */
export function berlinISO(now: Date): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  })
  const p = Object.fromEntries(fmt.formatToParts(now).map(x => [x.type, x.value]))
  const hh = p.hour === '24' ? '00' : p.hour
  const berH = Number(hh)
  let diff = berH - now.getUTCHours()
  if (diff > 12) diff -= 24
  if (diff < -12) diff += 24
  const offset = diff >= 0 ? `+${String(diff).padStart(2, '0')}` : `-${String(-diff).padStart(2, '0')}`
  return `${p.year}-${p.month}-${p.day}T${hh}:${p.minute}:${p.second}${offset}:00`
}

/** Typ-spezifische Prompt-Zusätze — bewusst im Code, der Rest steht in prompts/base.md. */
const TYPE_EXTRAS: Record<WireType, string> = {
  main: 'Umfang: bis zu 10 Meldungen, gewichtete Priorität (Bitcoin/KI/IT-Security vor Makro vor Rest), bestätigte Meldungen zuerst.',
  morning: 'Umfang: bis zu 8 Meldungen, gewichtete Priorität (Bitcoin/KI/IT-Security vor Makro vor Rest), bestätigte Meldungen zuerst.\nZusätzlich: Beginne mit einem Overnight-Abschnitt (2–3 Meldungen zu Entwicklungen der letzten Nacht).',
  evening: 'Umfang: bis zu 8 Meldungen, gewichtete Priorität (Bitcoin/KI/IT-Security vor Makro vor Rest), bestätigte Meldungen zuerst.\nZusätzlich: Beginne mit einem Tagesrückblick-Abschnitt (2–3 Meldungen zu den wichtigsten Entwicklungen des Tages).',
  weekly: 'Umfang: bis zu 8 Meldungen, gewichtete Priorität (Bitcoin/KI/IT-Security vor Makro vor Rest), bestätigte Meldungen zuerst.\nZusätzlich: Beginne mit einem Wochenrückblick-Abschnitt (2–3 Meldungen zu den wichtigsten Entwicklungen der vergangenen Woche).'
}

function loadPrompt(type: WireType): string {
  return `${readFileSync('prompts/base.md', 'utf8')}\n\n${TYPE_EXTRAS[type]}`
}

function buildUserPayload(
  type: WireType,
  clusters: Cluster[],
  market: MarketQuote[],
  now: Date
): string {
  const top = rankClusters(clusters).slice(0, 12)
  return JSON.stringify({
    type,
    datumCET: berlinISO(now),
    marktzeile: market,
    meldungen: top.map(c => {
      const best = c.items.reduce((a, b) => (new Date(b.publishedAt).getTime() > new Date(a.publishedAt).getTime() ? b : a))
      return {
        titelOriginal: c.title,
        summary: best.summary ?? '',
        url: best.url,
        source: best.source,
        categories: c.categories,
        confirmed: c.confirmed
      }
    })
  })
}

export async function composeWire(
  type: WireType,
  clusters: Cluster[],
  market: MarketQuote[],
  ctx: ComposeContext
): Promise<Digest> {
  const callLlmFn = ctx.callLlmFn ?? callLlm
  const slot = ctx.slot ?? DEFAULT_SLOT[type]
  const system = loadPrompt(type)
  const user = buildUserPayload(type, clusters, market, ctx.now)

  const attempt = (extraUser?: string) =>
    callLlmFn({ system, user: extraUser ? `${user}\n\n${extraUser}` : user }, ctx.llmEnv)
  // Validierungsfehler des Vorlaufs (runWire-Retry) als Zusatzkontext.
  const retryNote = ctx.previousError
    ? `Deine vorherige Ausgabe war ungültig: ${ctx.previousError}\nErzeuge die Ausgabe erneut, ausschließlich gültiges JSON nach dem Schema. Schreibe die Zusammenfassungen in vollständigen deutschen Sätzen.`
    : undefined

  let rawJson: string
  try {
    rawJson = await attempt(retryNote)
  } catch (err) {
    throw new Error(`LLM-Aufruf fehlgeschlagen: ${(err as Error).message}`, { cause: err })
  }

  try {
    return parseDigestJson(rawJson, type, slot, market, ctx.now, ctx.blockHeight)
  } catch (err) {
    const retryUser = `Deine vorherige Antwort war ungültig: ${(err as Error).message}\n\nAntworte erneut, ausschließlich mit gültigem JSON nach Schema aus dem System-Prompt.`
    const retryJson = await attempt(retryUser)
    try {
      return parseDigestJson(retryJson, type, slot, market, ctx.now, ctx.blockHeight)
    } catch (err2) {
      throw new Error(`LLM-JSON nach Retry weiterhin ungültig: ${(err2 as Error).message}`, { cause: err2 })
    }
  }
}

function parseDigestJson(
  rawJson: string,
  type: WireType,
  slot: '06' | '10' | '14' | '18' | '22',
  market: MarketQuote[],
  now: Date,
  blockHeight?: number
): Digest {
  const start = rawJson.indexOf('{')
  const end = rawJson.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) throw new Error('kein JSON-Objekt in der Antwort')
  const parsed = parseJsonLenient(rawJson.slice(start, end + 1)) as Record<string, unknown>
  // blockHeight kommt ausschließlich aus ctx (Pipeline), nicht vom LLM.
  delete parsed.blockHeight
  // Themen-Badge aus dem Meldungstext klassifizieren (LLM liefert kein theme).
  const items = (parsed.items ?? []) as Array<{ title: string; summary: string; sources: string[] }>
  parsed.items = items.map(item => ({
    ...item,
    theme: classifyTheme(`${item.title} ${item.summary}`) ?? 'tech'
  }))
  return DigestSchema.parse({
    ...parsed,
    type,
    slot,
    marketRow: market,
    dateISO: berlinISO(now),
    ...(blockHeight !== undefined ? { blockHeight } : {})
  })
}
