import { describe, expect, it, vi } from 'vitest'
import { composeWire } from './compose-wire.js'
import type { Cluster, MarketQuote, RawItem } from '../shared/types.js'

const raw: RawItem = {
  id: 'a1',
  source: 'theblock',
  title: 'Bitcoin übersteigt 120000 Dollar',
  url: 'https://theblock.co/post/1',
  publishedAt: '2026-12-07T11:00:00Z',
  fetchedAt: '2026-12-07T11:05:00Z',
  categories: ['bitcoin']
}

const cluster: Cluster = {
  key: 'bitcoin-übersteigt-120000-dollar-x',
  title: 'Bitcoin übersteigt 120000 Dollar',
  items: [raw],
  categories: ['bitcoin'],
  weight: 3,
  confirmed: false
}

const market: MarketQuote[] = [
  { symbol: 'BTC', label: 'Bitcoin', value: 120000, unit: '$', source: 'hyperliquid', fetchedAt: '2026-12-07T12:00:00Z' }
]

const validDigestJson = {
  headline: 'Bitcoin-Marke bei 120000 Dollar',
  items: [
    {
      title: 'Bitcoin übersteigt 120000 Dollar',
      summary: 'Der Kurs zog am Vormittag an.\n\nQuellen: https://theblock.co/post/1',
      sources: ['https://theblock.co/post/1']
    }
  ]
}

const ctx = { now: new Date('2026-12-07T10:00:00Z'), blockHeight: 875000 }

describe('composeWire', () => {
  it('liefert DigestSchema-valides Objekt mit verbatim marketRow', async () => {
    const llmEnv = { apiKey: 'k' }
    const fn = vi.fn().mockResolvedValue(JSON.stringify(validDigestJson))
    const digest = await composeWire('main', [cluster], market, { ...ctx, llmEnv, callLlmFn: fn })
    expect(digest.type).toBe('main')
    expect(digest.slot).toBe('10')
    expect(digest.blockHeight).toBe(875000)
    expect(digest.marketRow).toEqual(market) // verbatim
    expect(digest.items[0].theme).toBe('bitcoin') // Thema aus dem Text klassifiziert
    expect(digest.items[0].sources).toContain('https://theblock.co/post/1')
    expect(new Date(digest.dateISO).toISOString()).toBe(ctx.now.toISOString())
  })

  it('reicht llmEnv an callLlm durch und nutzt type/slot aus Argumenten', async () => {
    const fn = vi.fn().mockResolvedValue(JSON.stringify(validDigestJson))
    const llmEnv = { apiKey: 'secret', model: 'x-model' }
    await composeWire('evening', [cluster], market, { ...ctx, slot: '18', llmEnv, callLlmFn: fn })
    expect(fn).toHaveBeenCalledWith(expect.anything(), llmEnv)
    // User-Payload enthält Cluster-URL und Marktzeile
    const userPayload = JSON.parse(fn.mock.calls[0][0].user)
    expect(userPayload.meldungen[0].url).toBe('https://theblock.co/post/1')
    expect(userPayload.marktzeile[0].symbol).toBe('BTC')
  })

  it('System-Prompt: Basis-Regeln + typspezifische Extras aus dem Code', async () => {
    const fn = vi.fn().mockResolvedValue(JSON.stringify(validDigestJson))
    await composeWire('morning', [cluster], market, { ...ctx, callLlmFn: fn })
    const system = fn.mock.calls[0][0].system
    expect(system).toContain('Telegramm-Stil') // Basis-Regeln
    expect(system).toContain('Overnight-Abschnitt') // Typ-Extra
    expect(system).toContain('bis zu 8 Meldungen')
    await composeWire('main', [cluster], market, { ...ctx, callLlmFn: fn })
    const mainSystem = fn.mock.calls[1][0].system
    expect(mainSystem).toContain('bis zu 10 Meldungen')
    expect(mainSystem).not.toContain('Overnight')
  })

  it('kaputtes JSON → 2 Aufrufe, dann throw', async () => {
    const fn = vi.fn().mockResolvedValue('kaputt {{')
    await expect(composeWire('main', [cluster], market, { ...ctx, callLlmFn: fn })).rejects.toThrow()
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
