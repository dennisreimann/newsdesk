import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fetchFeeds } from './fetch.js'
import type { SourceConfig } from '../shared/types.js'

const xml = readFileSync('pipeline/fixtures/rss-sample.xml', 'utf8')

const src = (name: string, feed: string): SourceConfig => ({
  name,
  feed,
  categories: ['macro'],
  weight: 2,
  enabled: true
})

describe('fetchFeeds', () => {
  it('normalisiert RSS-Items zu RawItems', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(xml, { headers: { 'content-type': 'application/xml' } }))
    const items = await fetchFeeds([src('a', 'https://example.com/rss')], { now: new Date('2026-12-07T12:00:00Z'), fetchImpl })
    expect(items.length).toBe(2)
    expect(items[0].id).toBe('art-1')
    expect(items[0].source).toBe('a')
    expect(items[0].title).toBe('Blue Origin schließt Funding')
    expect(items[0].url).toBe('https://example.com/art1')
    expect(items[0].publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(items[0].summary).toBe('Erste Nachricht.')
    expect(items[0].categories).toEqual(['macro'])
  })

  it('id ohne guid = sha256(url), stabil', async () => {
    const xmlNoGuid = xml.replace(/<guid>art-1<\/guid>/, '')
    const fetchImpl = vi.fn().mockResolvedValue(new Response(xmlNoGuid, { headers: { 'content-type': 'application/xml' } }))
    const items = await fetchFeeds([src('a', 'https://example.com/rss')], { now: new Date(), fetchImpl })
    const expected = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('https://example.com/art1')))).map(b => b.toString(16).padStart(2, '0')).join('')
    expect(items[0].id).toBe(expected)
  })

  it('isoliert Fehler pro Quelle', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new Error('netz kaputt'))
      .mockResolvedValueOnce(new Response(xml, { headers: { 'content-type': 'application/xml' } }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const items = await fetchFeeds([src('bad', 'https://example.com/rss'), src('good', 'https://example.com/rss')], { now: new Date(), fetchImpl })
    expect(items.length).toBe(2)
    expect(items.every(i => i.source === 'good')).toBe(true)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('leere Kategorien → [sonstiges]', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(xml, { headers: { 'content-type': 'application/xml' } }))
    const s: SourceConfig = { ...src('a', 'https://example.com/rss'), categories: [] }
    const items = await fetchFeeds([s], { now: new Date(), fetchImpl })
    expect(items[0].categories).toEqual(['sonstiges'])
  })
})
