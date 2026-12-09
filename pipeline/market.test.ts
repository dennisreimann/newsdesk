import { describe, expect, it } from 'vitest'
import { fetchMarket } from './market.js'

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>

function routerFetch(routes: Array<{ match: RegExp; handler: Handler }>): typeof fetch {
  return async (input: any, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url
    for (const r of routes) {
      if (r.match.test(url)) return r.handler(url, init)
    }
    throw new Error(`unexpected fetch: ${url}`)
  }
}

const json = (obj: any) => new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json' } })
const now = new Date('2026-12-07T12:00:00Z')

// Basis-Routen: alle Endpunkte erfolgreich — Tests überschreiben gezielt die Störung.
function baseRoutes(): Array<{ match: RegExp; handler: Handler }> {
  return [
    { match: /hyperliquid\.xyz\/info/, handler: () => json({ allMids: { BTC: '100000' } }) },
    { match: /frankfurter\.dev/, handler: () => json({ rates: { EUR: 0.9 } }) },
    { match: /gold-api\.com/, handler: () => json({ price: 2700.5 }) },
    { match: /fredgraph\.csv.*DCOILWTICO/, handler: () => new Response('observation_date,DCOILWTICO\n2026-12-05,70.00\n2026-12-07,71.40') },
    { match: /fredgraph\.csv.*DGS10/, handler: () => new Response('observation_date,DGS10\n2026-12-05,4.20\n2026-12-07,4.10') },
    { match: /yahoo\.com/, handler: () => json({ chart: { result: [{ meta: { regularMarketPrice: 20000, chartPreviousClose: 19900 } }] } }) },
    { match: /fredgraph\.csv.*SP500/, handler: () => new Response('observation_date,SP500\n2026-12-05,6000.00\n2026-12-07,6060.00') },
    { match: /data-api\.ecb\.europa\.eu/, handler: () => new Response('KEY,TIME_PERIOD,OBS_VALUE\nPY_10Y,2026-12-03,3.28\nPY_10Y,2026-12-04,3.24') },
    { match: /mempool\.space/, handler: () => new Response('875000') }
  ]
}

function routerWith(routes: Array<{ match: RegExp; handler: Handler }> = []): typeof fetch {
  return routerFetch([...routes, ...baseRoutes()])
}

describe('fetchMarket', () => {
  it('Hyperliquid → BTC-Quote mit symbol BTC', async () => {
    const fetchImpl = routerFetch([
      { match: /hyperliquid\.xyz\/info/, handler: () => json({ allMids: { BTC: '100000', ETH: '3000' } }) }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const btc = row.find(q => q.symbol === 'BTC')
    expect(btc?.value).toBe(100000)
    expect(btc?.label).toBe('Bitcoin')
    expect(btc?.source).toBe('hyperliquid')
  })

  it('Hyperliquid fail → CoinGecko-BTC inkl changePct', async () => {
    const fetchImpl = routerFetch([
      { match: /hyperliquid\.xyz\/info/, handler: () => { throw new Error('fail') } },
      { match: /coingecko\.com/, handler: () => json({ bitcoin: { usd: 101000, usd_24h_change: 1.5 } }) }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const btc = row.find(q => q.symbol === 'BTC')
    expect(btc?.value).toBe(101000)
    expect(btc?.changePct).toBe(1.5)
    expect(btc?.source).toBe('coingecko')
  })

  it('Hyperliquid + CoinGecko fail → Kraken-BTC', async () => {
    const fetchImpl = routerFetch([
      { match: /hyperliquid\.xyz\/info/, handler: () => { throw new Error('fail') } },
      { match: /coingecko\.com/, handler: () => { throw new Error('fail') } },
      { match: /kraken\.com/, handler: () => json({ error: [], result: { XXBTZUSD: { c: ['100500', '1', '0.1'], o: '100000' } } }) }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const btc = row.find(q => q.symbol === 'BTC')
    expect(btc?.value).toBe(100500)
    expect(btc?.changePct).toBeCloseTo(0.5)
    expect(btc?.source).toBe('kraken')
  })

  it('alle BTC-Quellen fail → row ohne BTC, kein Throw', async () => {
    const fetchImpl: typeof fetch = async (input: any) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.includes('hyperliquid') || url.includes('coingecko') || url.includes('kraken')) throw new Error('BTC weg')
      return routerWith()(input as any)
    }
    const { row } = await fetchMarket({ fetchImpl, now })
    expect(row.find(q => q.symbol === 'BTC')).toBeUndefined()
  })

  it('gold-api → Gold-Wert ohne changePct', async () => {
    const fetchImpl = routerFetch([
      { match: /gold-api\.com/, handler: () => json({ price: 2700.5 }) }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const gold = row.find(q => q.symbol === 'GOLD')
    expect(gold?.value).toBe(2700.5)
    expect(gold?.changePct).toBeUndefined()
  })

  it('FRED-CSV → Öl + US-10Y mit changePct', async () => {
    const fetchImpl = routerFetch([
      { match: /fredgraph\.csv.*DCOILWTICO/, handler: () => new Response('observation_date,DCOILWTICO\n2026-12-05,70.00\n2026-12-07,71.40') },
      { match: /fredgraph\.csv.*DGS10/, handler: () => new Response('observation_date,DGS10\n2026-12-05,4.20\n2026-12-07,4.10') }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const oil = row.find(q => q.symbol === 'WTI')
    expect(oil?.value).toBe(71.4)
    expect(oil?.changePct).toBeCloseTo((71.4 - 70) / 70 * 100)
    const tenY = row.find(q => q.symbol === 'US10Y')
    expect(tenY?.value).toBe(4.1)
    expect(tenY?.changePct).toBeCloseTo((4.1 - 4.2) / 4.2 * 100)
  })

  it('Yahoo 200 → DAX-Quote', async () => {
    const fetchImpl = routerFetch([
      { match: /yahoo\.com.*%5EGDAXI/, handler: () => json({ chart: { result: [{ meta: { regularMarketPrice: 20000, chartPreviousClose: 19900 } }] } }) }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const dax = row.find(q => q.symbol === 'DAX')
    expect(dax?.value).toBe(20000)
    expect(dax?.changePct).toBeCloseTo((20000 - 19900) / 19900 * 100)
  })

  it('Yahoo 429 → DAX fehlt, kein Throw', async () => {
    const fetchImpl = routerWith([{ match: /yahoo\.com/, handler: () => new Response('blocked', { status: 429 }) }])
    const { row } = await fetchMarket({ fetchImpl, now })
    expect(row.find(q => q.symbol === 'DAX')).toBeUndefined()
  })

  it('Frankfurter → EUR/USD', async () => {
    const fetchImpl = routerFetch([
      { match: /frankfurter\.dev/, handler: () => json({ rates: { EUR: 0.9 } }) }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const eurusd = row.find(q => q.symbol === 'EURUSD')
    expect(eurusd?.value).toBeCloseTo(1 / 0.9)
  })

  it('mempool fail → blockstream-Blockhöhe', async () => {
    const fetchImpl = routerWith([
      { match: /mempool\.space/, handler: () => { throw new Error('fail') } },
      { match: /blockstream\.info/, handler: () => new Response('875000') }
    ])
    const { blockHeight } = await fetchMarket({ fetchImpl, now })
    expect(blockHeight).toBe(875000)
  })

  it('FRED SP500 → S&P 500 mit changePct', async () => {
    const fetchImpl = routerFetch([
      { match: /fredgraph\.csv.*SP500/, handler: () => new Response('observation_date,SP500\n2026-12-05,6000.00\n2026-12-07,6060.00') }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const sp = row.find(q => q.symbol === 'SP500')
    expect(sp?.value).toBe(6060)
    expect(sp?.changePct).toBeCloseTo((6060 - 6000) / 6000 * 100)
    expect(sp?.label).toBe('S&P 500')
  })

  it('FRED SP500 fail → Yahoo ^GSPC-Fallback', async () => {
    const fetchImpl = routerWith([
      { match: /fredgraph\.csv.*SP500/, handler: () => { throw new Error('fail') } },
      { match: /yahoo\.com/, handler: (url: any) => {
        const u = typeof url === 'string' ? url : url.url
        if (!u.includes('%5EGSPC')) throw new Error('nur GSPC verfügbar')
        return json({ chart: { result: [{ meta: { regularMarketPrice: 6100, chartPreviousClose: 6000 } }] } })
      } }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    expect(row.find(q => q.symbol === 'SP500')?.value).toBe(6100)
  })

  it('ECB PY_10Y → Bund 10Y mit changePct', async () => {
    const fetchImpl = routerFetch([
      { match: /data-api\.ecb\.europa\.eu/, handler: () => new Response('KEY,TIME_PERIOD,OBS_VALUE\nPY_10Y,2026-12-03,3.28\nPY_10Y,2026-12-04,3.24') }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    const bund = row.find(q => q.symbol === 'DE10Y')
    expect(bund?.value).toBeCloseTo(3.24)
    expect(bund?.changePct).toBeCloseTo((3.24 - 3.28) / 3.28 * 100)
    expect(bund?.label).toBe('Bund 10Y')
    expect(bund?.source).toBe('ecb')
  })

  it('ECB 503 dann 200 → Retry holt Bund-Quote', async () => {
    let calls = 0
    const fetchImpl = routerFetch([
      { match: /data-api\.ecb\.europa\.eu.*\/FM\//, handler: () => new Response('KEY,TIME_PERIOD,OBS_VALUE\nDFR,2026-09-16,2.5') },
      { match: /data-api\.ecb\.europa\.eu/, handler: () => {
        calls++
        if (calls === 1) return new Response('service unavailable', { status: 503 })
        return new Response('KEY,TIME_PERIOD,OBS_VALUE\nPY_10Y,2026-12-03,3.28\nPY_10Y,2026-12-04,3.24')
      } }
    ])
    const { row } = await fetchMarket({ fetchImpl, now })
    expect(row.find(q => q.symbol === 'DE10Y')?.value).toBeCloseTo(3.24)
    expect(calls).toBe(2)
  })

  it('ECB fail → Bund fehlt, kein Throw', async () => {
    const fetchImpl = routerWith([{ match: /data-api\.ecb\.europa\.eu/, handler: () => { throw new Error('fail') } }])
    const { row } = await fetchMarket({ fetchImpl, now })
    expect(row.find(q => q.symbol === 'DE10Y')).toBeUndefined()
  })

  it('FRED DFEDTARU → Fed-Zins ohne changePct', async () => {
    const fetchImpl = routerFetch([
      { match: /fredgraph\.csv.*DFEDTARU/, handler: () => new Response('observation_date,DFEDTARU\n2026-12-05,4.00\n2026-12-07,4.00') },
    ])
    const { row } = await fetchMarket({ fetchImpl, now, ratesCalendarPath: 'pipeline/fixtures/rates-calendar.yaml' })
    const fed = row.find(q => q.symbol === 'FEDRATE')
    expect(fed?.value).toBe(4.0)
    expect(fed?.label).toBe('Fed-Zins')
    expect(fed?.note).toBe('Entscheidung 09.12.2026')
  })

  it('ECB DFR → EZB-Zins mit nächstem Entscheidungstermin', async () => {
    const fetchImpl = routerFetch([
      { match: /data-api\.ecb\.europa\.eu.*\/FM\//, handler: () => new Response('KEY,TIME_PERIOD,OBS_VALUE\nDFR,2026-06-17,2.25\nDFR,2026-09-16,2.5') },
    ])
    const { row } = await fetchMarket({ fetchImpl, now, ratesCalendarPath: 'pipeline/fixtures/rates-calendar-ecb.yaml' })
    const ecb = row.find(q => q.symbol === 'ECBRATE')
    expect(ecb?.value).toBe(2.5)
    expect(ecb?.label).toBe('EZB-Zins')
    expect(ecb?.note).toBe('Entscheidung 04.02.2027') // nächste Zukunft, nicht die 12.09 in der Vergangenheit
  })

  it('Kalender fehlt → Zinsquotes ohne note', async () => {
    const fetchImpl = routerFetch([
      { match: /fredgraph\.csv.*DFEDTARU/, handler: () => new Response('observation_date,DFEDTARU\n2026-12-07,4.00') }
    ])
    const { row } = await fetchMarket({ fetchImpl, now, ratesCalendarPath: 'rates-calendar-nicht-da.yaml' })
    const fed = row.find(q => q.symbol === 'FEDRATE')
    expect(fed?.note).toBeUndefined()
  })

  it('row komplett leer → throw', async () => {
    const fetchImpl: typeof fetch = async () => { throw new Error('nichts erreichbar') }
    await expect(fetchMarket({ fetchImpl, now })).rejects.toThrow()
  })
})
