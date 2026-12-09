import { describe, expect, it } from 'vitest'
import { loadSources, SourceError } from './sources.js'

describe('loadSources', () => {
  it('läd valides Set mit N Einträgen und Default-Weights', () => {
    const s = loadSources('pipeline/fixtures/sources-valid.yaml')
    expect(s.map(x => x.name)).toEqual(['on', 'keep'])
    expect(s[0].weight).toBe(2) // macro
    expect(s[1].weight).toBe(3) // bitcoin
  })

  it('security-Kategorie bekommt Default-Weight 3', () => {
    const s = loadSources('pipeline/fixtures/sources-security.yaml')
    expect(s[0].weight).toBe(3)
  })

  it('explizites weight überschreibt Default', () => {
    const s = loadSources('pipeline/fixtures/sources-explicit.yaml')
    expect(s[0].weight).toBe(1)
  })

  it('filtert disabled', () => {
    const s = loadSources('pipeline/fixtures/sources-disabled.yaml')
    expect(s.map(x => x.name)).not.toContain('off')
  })

  it('ungültige URL → SourceError', () => {
    expect(() => loadSources('pipeline/fixtures/sources-invalid.yaml')).toThrow(SourceError)
  })

  it('echte sources.yaml lädt gegen Schema', () => {
    const s = loadSources('sources.yaml')
    expect(s.length).toBe(25)
    expect(s.every(x => x.feed.startsWith('https://'))).toBe(true)
    expect(s.find(x => x.name === 'cointelegraph')?.weight).toBe(1)
  })
})
