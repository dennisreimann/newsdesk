import { describe, expect, it } from 'vitest'
import { RawItemSchema, DigestSchema, SourceConfigSchema } from './types.js'

const raw = { id: 'a1', source: 'reuters', title: 'Blue Origin schließt Funding', url: 'https://example.com/x', publishedAt: '2026-12-07T11:00:00Z', fetchedAt: '2026-12-07T11:05:00Z', categories: ['macro'] }

describe('schemas', () => {
  it('RawItem akzeptiert gültiges Item', () => expect(() => RawItemSchema.parse(raw)).not.toThrow())
  it('RawItem verlangt http-URL', () => expect(() => RawItemSchema.parse({ ...raw, url: 'nope' })).toThrow())
  it('Digest verlangt Quellen pro Item', () => expect(() => DigestSchema.parse({ type: 'main', slot: '10', dateISO: '2026-12-07T10:00:00+01:00', headline: 'X', marketRow: [], items: [{ title: 'T', summary: 'S', sources: [] }] })).toThrow())
  it('SourceConfig akzeptiert Gewichtung', () => expect(() => SourceConfigSchema.parse({ name: 'reuters', feed: 'https://r.example/rss', categories: ['macro'], weight: 1 })).not.toThrow())
})
