import type { MarketQuote } from '../shared/types.js'

export interface MarketOptions {
  fetchImpl?: typeof fetch
  now?: Date
}

async function withTimeout(url: string, init?: RequestInit, fetchImpl: typeof fetch = fetch, timeoutMs = 10_000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function getJson(url: string, init?: RequestInit, fetchImpl?: typeof fetch): Promise<unknown> {
  const res = await withTimeout(url, init, fetchImpl)
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`)
  return res.json()
}

async function getText(url: string, init?: RequestInit, fetchImpl?: typeof fetch): Promise<string> {
  const res = await withTimeout(url, init, fetchImpl)
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`)
  return res.text()
}

/** FRED fredgraph.csv: letzte zwei Datenzeilen → aktueller + Vortageswert. */
function lastTwoCsvRows(text: string): Array<Record<string, string>> {
  const lines = text.trim().split('\n').filter(l => l.trim() !== '')
  const header = lines[0].split(',')
  const data = lines.slice(1)
  const take = data.slice(-2)
  return take.map(line => {
    const cells = line.split(',')
    const row: Record<string, string> = {}
    header.forEach((h, i) => { row[h.trim()] = (cells[i] ?? '').trim() })
    return row
  })
}

function quote(
  symbol: string,
  label: string,
  value: number,
  source: string,
  fetchedAt: string,
  unit?: string,
  changePct?: number
): MarketQuote {
  return {
    symbol,
    label,
    value,
    ...(unit !== undefined ? { unit } : {}),
    ...(changePct !== undefined && Number.isFinite(changePct) ? { changePct } : {}),
    source,
    fetchedAt
  }
}

const YAHOO_HEADERS = { 'User-Agent': 'Mozilla/5.0' }

async function yahooQuote(
  symbol: string,
  yahooSym: string,
  label: string,
  unit: string,
  source: string,
  fetchedAt: string,
  fetchImpl?: typeof fetch
): Promise<MarketQuote> {
  const data = (await getJson(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=1d&range=1d`,
    { headers: YAHOO_HEADERS },
    fetchImpl
  )) as {
    chart: { result: Array<{ meta: { regularMarketPrice: number; chartPreviousClose: number } }> }
  }
  const meta = data.chart.result[0].meta
  return quote(symbol, label, meta.regularMarketPrice, source, fetchedAt, unit, (meta.regularMarketPrice - meta.chartPreviousClose) / meta.chartPreviousClose * 100)
}

async function btcQuote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  try {
    const data = (await getJson('https://api.hyperliquid.xyz/info', { method: 'POST', body: '{"type":"allMids"}' }, fetchImpl)) as { allMids: Record<string, string> }
    return quote('BTC', 'Bitcoin', Number(data.allMids.BTC), 'hyperliquid', fetchedAt, '$')
  } catch { /* Fallback */ }
  try {
    const data = (await getJson('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true', undefined, fetchImpl)) as { bitcoin: { usd: number; usd_24h_change: number } }
    return quote('BTC', 'Bitcoin', data.bitcoin.usd, 'coingecko', fetchedAt, '$', data.bitcoin.usd_24h_change)
  } catch { /* Fallback */ }
  const data = (await getJson('https://api.kraken.com/0/public/Ticker?pair=XBTUSD', undefined, fetchImpl)) as {
    result: { XXBTZUSD: { c: string[]; o: string } }
  }
  const k = data.result.XXBTZUSD
  const close = Number(k.c[0])
  const open = Number(k.o)
  return quote('BTC', 'Bitcoin', close, 'kraken', fetchedAt, '$', (close - open) / open * 100)
}

async function eurusdQuote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  const data = (await getJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR', undefined, fetchImpl)) as { rates: { EUR: number } }
  return quote('EURUSD', 'EUR/USD', 1 / data.rates.EUR, 'frankfurter', fetchedAt)
}

async function goldQuote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  try {
    const data = (await getJson('https://api.gold-api.com/price/XAU', undefined, fetchImpl)) as { price: number }
    return quote('GOLD', 'Gold', data.price, 'gold-api', fetchedAt, '$')
  } catch { /* Fallback */ }
  return yahooQuote('GOLD', 'GC=F', 'Gold', '$', 'yahoo', fetchedAt, fetchImpl)
}

async function oilQuote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  try {
    const rows = lastTwoCsvRows(await getText('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DCOILWTICO', undefined, fetchImpl))
    if (rows.length === 2) {
      const prev = Number(rows[0].DCOILWTICO)
      const curr = Number(rows[1].DCOILWTICO)
      if (Number.isFinite(prev) && Number.isFinite(curr) && prev > 0) {
        return quote('WTI', 'Öl (WTI)', curr, 'fred', fetchedAt, '$', (curr - prev) / prev * 100)
      }
    }
    throw new Error('FRED-Daten unvollständig')
  } catch { /* Fallback */ }
  return yahooQuote('WTI', 'CL=F', 'Öl (WTI)', '$', 'yahoo', fetchedAt, fetchImpl)
}

async function us10yQuote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  try {
    const rows = lastTwoCsvRows(await getText('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10', undefined, fetchImpl))
    if (rows.length === 2) {
      const prev = Number(rows[0].DGS10)
      const curr = Number(rows[1].DGS10)
      if (Number.isFinite(prev) && Number.isFinite(curr) && prev > 0) {
        return quote('US10Y', 'US-10Y', curr, 'fred', fetchedAt, '%', (curr - prev) / prev * 100)
      }
    }
    throw new Error('FRED-Daten unvollständig')
  } catch { /* Fallback */ }
  return yahooQuote('US10Y', '^TNX', 'US-10Y', '%', 'yahoo', fetchedAt, fetchImpl)
}

async function sp500Quote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  try {
    const rows = lastTwoCsvRows(await getText('https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500', undefined, fetchImpl))
    if (rows.length === 2) {
      const prev = Number(rows[0].SP500)
      const curr = Number(rows[1].SP500)
      if (Number.isFinite(prev) && Number.isFinite(curr) && prev > 0) {
        return quote('SP500', 'S&P 500', curr, 'fred', fetchedAt, '$', (curr - prev) / prev * 100)
      }
    }
    throw new Error('FRED-Daten unvollständig')
  } catch { /* Fallback */ }
  return yahooQuote('SP500', '^GSPC', 'S&P 500', '$', 'yahoo', fetchedAt, fetchImpl)
}

async function bundQuote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  // ECB AAA-Zinsstrukturkurve, 10J Par-Yield (Bund-Proxy); Wert in %,
  // changePct aus den letzten zwei Tagesbeobachtungen. Die ECB-API ist
  // flaky (503er) — daher 1 Retry mit kurzem Backoff.
  const url = 'https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.PY_10Y?format=csvdata&lastNObservations=2'
  let text: string
  try {
    text = await getText(url, undefined, fetchImpl)
  } catch {
    await new Promise(r => setTimeout(r, 2000))
    text = await getText(url, undefined, fetchImpl)
  }
  const rows = lastTwoCsvRows(text)
  if (rows.length === 2) {
    const prev = Number(rows[0].OBS_VALUE)
    const curr = Number(rows[1].OBS_VALUE)
    if (Number.isFinite(prev) && Number.isFinite(curr) && prev > 0) {
      return quote('DE10Y', 'Bund 10Y', curr, 'ecb', fetchedAt, '%', (curr - prev) / prev * 100)
    }
  }
  throw new Error('ECB-Daten unvollständig')
}

async function daxQuote(fetchedAt: string, fetchImpl?: typeof fetch): Promise<MarketQuote> {
  // DAX: formal Punktwert, Anzeige mit € gemäß Redaktionswunsch
  return yahooQuote('DAX', '^GDAXI', 'DAX', '€', 'yahoo', fetchedAt, fetchImpl)
}

async function blockHeight(fetchImpl?: typeof fetch): Promise<number | undefined> {
  try {
    return Number((await getText('https://mempool.space/api/blocks/tip/height', undefined, fetchImpl)).trim())
  } catch { /* Fallback */ }
  return Number((await getText('https://blockstream.info/api/blocks/tip/height', undefined, fetchImpl)).trim())
}

export async function fetchMarket(opts: MarketOptions = {}): Promise<{ row: MarketQuote[]; blockHeight?: number }> {
  const now = opts.now ?? new Date()
  const fetchedAt = now.toISOString()
  const fetchImpl = opts.fetchImpl

  const attempts: Array<() => Promise<MarketQuote>> = [
    () => btcQuote(fetchedAt, fetchImpl),
    () => eurusdQuote(fetchedAt, fetchImpl),
    () => goldQuote(fetchedAt, fetchImpl),
    () => oilQuote(fetchedAt, fetchImpl),
    () => us10yQuote(fetchedAt, fetchImpl),
    () => sp500Quote(fetchedAt, fetchImpl),
    () => bundQuote(fetchedAt, fetchImpl),
    () => daxQuote(fetchedAt, fetchImpl)
  ]

  const settled = await Promise.allSettled(attempts.map(a => a()))
  const row = settled.flatMap(s => (s.status === 'fulfilled' ? [s.value] : []))

  if (row.length === 0) {
    const reasons = settled.map(s => (s.status === 'rejected' ? (s.reason as Error).message : 'ok'))
    throw new Error(`Marktzeile komplett leer — keine Quelle erreichbar: ${reasons.join(' | ')}`)
  }

  const height = await blockHeight(fetchImpl).catch(() => undefined)
  return { row, ...(height !== undefined ? { blockHeight: height } : {}) }
}
