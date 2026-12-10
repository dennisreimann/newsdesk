import { describe, expect, it } from 'vitest'
import { parseJsonLenient } from './json-repair.js'

describe('parseJsonLenient', () => {
  it('parst valides JSON unverändert', () => {
    expect(parseJsonLenient('{"a": 1, "b": ["x"]}')).toEqual({ a: 1, b: ['x'] })
  })

  it('stript Code-Fences', () => {
    const raw = '```json\n{"a": 1}\n```'
    expect(parseJsonLenient(raw)).toEqual({ a: 1 })
  })

  it('entfernt hängende Kommas in Objekt und Array', () => {
    expect(parseJsonLenient('{"a": 1,}')).toEqual({ a: 1 })
    expect(parseJsonLenient('{"a": [1, 2,],}')).toEqual({ a: [1, 2] })
  })

  it('escapet unescapte Anführungszeichen in String-Werten', () => {
    const raw = '{"title": "Der "Hamsterkauf" boomt", "n": 1}'
    expect(parseJsonLenient(raw)).toEqual({ title: 'Der "Hamsterkauf" boomt', n: 1 })
  })

  it('escapet inneres Quote vor Doppelpunkt (Reden-Fall)', () => {
    const raw = '{"title": "Er "sagte": laut", "n": 1}'
    expect(parseJsonLenient(raw)).toEqual({ title: 'Er "sagte": laut', n: 1 })
  })

  it('schützt bereits escapte Quotes (\\")', () => {
    const raw = '{"title": "Er \\"sagte\\" laut", "n": 1}'
    expect(parseJsonLenient(raw)).toEqual({ title: 'Er "sagte" laut', n: 1 })
  })

  it('escapet rohe Steuerzeichen in Strings', () => {
    const raw = '{"summary": "Zeile eins\nZeile zwei", "n": 1}'
    expect(parseJsonLenient(raw)).toEqual({ summary: 'Zeile eins\nZeile zwei', n: 1 })
  })

  it('schliesst trunciertes JSON (max_tokens-Schnitt)', () => {
    const raw = '{"headline": "X", "items": [{"title": "Y'
    expect(parseJsonLenient(raw)).toEqual({ headline: 'X', items: [{ title: 'Y' }] })
  })

  it('wirft SyntaxError bei Unrettbarem', () => {
    expect(() => parseJsonLenient('nicht json { [ }')).toThrow(SyntaxError)
  })
})
