import type { Digest, MarketQuote } from '../shared/types.js'
import { DigestSchema, MarketQuoteSchema } from '../shared/types.js'

export class ValidationError extends Error {
  readonly fields: string[]
  constructor(fields: string[]) {
    super(`Digest-Validierung fehlgeschlagen: ${fields.join('; ')}`)
    this.name = 'ValidationError'
    this.fields = fields
  }
}

// Funktionswörter inkl. Telegramm-Stil-Ersatz: Artikel können im Telegramm-Stil
// wegfallen — deshalb auch Präfix-/Kurzformen ('zum', 'vom', 'beim', 'um'),
// Pronomen und Negationen. Keine englischen False-Positives ('in', 'an', 'hat' bewusst weggelassen).
const GERMAN_STOPWORDS = [
  'der', 'die', 'das', 'und', 'ist', 'von', 'mit', 'auf', 'für', 'wird', 'wurde', 'haben',
  'ein', 'eine', 'einem', 'einen', 'einer', 'eines', 'des', 'dem', 'den',
  'sich', 'nicht', 'wie', 'auch', 'noch', 'nur', 'seit', 'gegen',
  'zum', 'zur', 'vom', 'beim', 'um', 'man', 'es'
]

function hasGermanStopword(summary: string): boolean {
  const words = summary.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/)
  return GERMAN_STOPWORDS.some(w => words.includes(w))
}

function deepEqualMarketRow(a: unknown, b: unknown): boolean {
  // Normalisiert über dasselbe Schema — vergleicht Werte, nicht Key-Order.
  return JSON.stringify(MarketQuoteSchema.array().parse(a)) === JSON.stringify(MarketQuoteSchema.array().parse(b))
}

export function validateDigest(d: unknown, market: MarketQuote[]): Digest {
  const fields: string[] = []

  let parsed: Digest
  try {
    parsed = DigestSchema.parse(d)
  } catch (err) {
    throw new ValidationError([`Schema-Fehler: ${(err as Error).message}`])
  }

  if (parsed.items.length < 1) fields.push('items: mindestens 1 Meldung erforderlich')
  if (parsed.headline.trim() === '') fields.push('headline: darf nicht leer sein')
  // Kopfzeile (NEWSDESK | Datum | Block | Marktzeile) erzeugt die Seite selbst —
  // nicht das LLM. Sonst entsteht Redundanz in Listen-Linktexten und erfundene Blockhöhen.
  if (/^NEWSDESK/i.test(parsed.headline.trim())) fields.push('headline: darf keine NEWSDESK-Kopfzeile enthalten')
  if (/BLOCK\s*\d/i.test(parsed.headline)) fields.push('headline: darf keine BLOCK-Angabe enthalten')
  if (parsed.marketRow.length < 3) fields.push(`marketRow: Minimum BTC + 2 weitere verletzt (${parsed.marketRow.length} Quotes)`)
  if (!parsed.marketRow.some(q => q.symbol === 'BTC')) fields.push('marketRow: BTC-Quote fehlt')
  if (!deepEqualMarketRow(parsed.marketRow, market)) fields.push('marketRow: weicht vom Markt-Input ab (LLM darf Marktwerte nicht verändern)')

  for (let i = 0; i < parsed.items.length; i++) {
    const item = parsed.items[i]
    if (item.sources.length < 1) fields.push(`items[${i}]: keine Quellen`)
    for (const url of item.sources) {
      if (!url.startsWith('https://')) fields.push(`items[${i}].sources: nicht-https URL ${url}`)
    }
    if (!hasGermanStopword(item.summary)) fields.push(`items[${i}].summary: keine deutsche Heuristik erfüllt (Stopwort fehlt)`)
  }

  if (fields.length > 0) throw new ValidationError(fields)
  return parsed
}
