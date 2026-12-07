import type { RawItem } from '../shared/types.js'

/**
 * Redaktioneller Themenfilter für General-Feeds (heise, Golem): Nur Meldungen,
 * die einen Wire-Schwerpunkt treffen (Bitcoin, KI, IT-Security, Makro), kommen
 * in den Cluster-Lauf — der Rest ist Grundrauschen.
 */
export type Theme = 'bitcoin' | 'ai' | 'security' | 'macro'

export const THEME_PATTERNS: Record<Theme, RegExp> = {
  bitcoin: /bitcoin|btc\b|lightning|satoshi|kryptowährung|\bkrypto\b|crypto|blockchain|mining-rig/i,
  ai: /\bki\b|künstliche intelligenz|\bai\b|llm\b|chatbot|openai|anthropic|\bgemini\b|deepseek|mistral|copilot|machine learning|large language/i,
  security: /sicherheitslücke|sicherheits|hack|angriff|malware|ransomware|phishing|datenschutz|zero-day|exploit|\bsecurity\b|breach|vulnerab|cyber|dsgvo|hacker/i,
  macro: /\bezb\b|notenbank|\bfed\b|zins|inflation|rezession|börse|\bdax\b|aktien|wall street|arbeitsmarkt|\bbip\b|konjunktur|defizit|haushalt|tarif/i
}

/** Erstes passendes Thema für einen Text (Reihenfolge: Bitcoin, AI, Security, Makro). */
export function classifyTheme(text: string): Theme | undefined {
  for (const [theme, re] of Object.entries(THEME_PATTERNS) as Array<[Theme, RegExp]>) {
    if (re.test(text)) return theme
  }
  return undefined
}

/** Quellen, die generalistisch sind und deshalb gefiltert werden (Präfix-Match). */
export const THEMED_SOURCES = ['heise', 'golem']

export function isThemedSource(sourceName: string): boolean {
  return THEMED_SOURCES.some(prefix => sourceName.startsWith(prefix))
}

export function matchesTheme(item: RawItem): boolean {
  return classifyTheme(`${item.title} ${item.summary ?? ''}`) !== undefined
}

export function filterThemedSources(items: RawItem[]): RawItem[] {
  return items.filter(i => !isThemedSource(i.source) || matchesTheme(i))
}
