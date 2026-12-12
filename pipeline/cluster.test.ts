import { describe, expect, it } from 'vitest'
import { clusterItems, rankClusters } from './cluster.js'
import type { RawItem } from '../shared/types.js'

const item = (id: string, title: string, source: string, publishedAt: string, categories = ['macro']): RawItem => ({
  id,
  source,
  title,
  url: `https://example.com/${id}`,
  publishedAt,
  fetchedAt: '2026-12-07T12:00:00Z',
  categories
})

const now = new Date('2026-12-07T12:00:00Z')

describe('clusterItems', () => {
  it('(a) identische Headlines verschiedener Quellen im Fenster → 1 Cluster, confirmed', () => {
    const items = [
      item('1', 'EZB senkt Leitzins um 25 Basispunkte', 'reuters', '2026-12-07T11:00:00Z'),
      item('2', 'EZB senkt Leitzins um 25 Basispunkte', 'bloomberg', '2026-12-07T11:05:00Z')
    ]
    const clusters = clusterItems(items, { now })
    expect(clusters.length).toBe(1)
    expect(clusters[0].confirmed).toBe(true)
  })

  it('(b) ähnliche Titel (Jaccard ≥ 0.6) werden gemerged', () => {
    const items = [
      item('1', 'EZB senkt Leitzins um 25 Basispunkte', 'wsj', '2026-12-07T11:00:00Z'),
      item('2', 'EZB senkt Leitzins um 25 Basispunkte zusätzlich', 'cnbc', '2026-12-07T11:10:00Z')
    ]
    const clusters = clusterItems(items, { now })
    expect(clusters.length).toBe(1)
  })

  it('(c) verschiedene Themen trotz Zeitgleiche → 2 Cluster', () => {
    const items = [
      item('1', 'EZB senkt Leitzins um 25 Basispunkte', 'wsj', '2026-12-07T11:00:00Z'),
      item('2', 'Bitcoin übersteigt erstmals 120000 Dollar', 'theblock', '2026-12-07T11:00:00Z')
    ]
    const clusters = clusterItems(items, { now })
    expect(clusters.length).toBe(2)
  })

  it('(d) Items außerhalb des Fensters bleiben getrennt', () => {
    const items = [
      item('1', 'EZB senkt Leitzins um 25 Basispunkte', 'wsj', '2026-12-07T10:00:00Z'),
      item('2', 'EZB senkt Leitzins um 25 Basispunkte', 'cnbc', '2026-12-07T14:00:00Z')
    ]
    const clusters = clusterItems(items, { now, windowMin: 120 })
    expect(clusters.length).toBe(2)
  })

  it('(e) Bitcoin-Kategorie schlägt sonstiges bei Gewicht', () => {
    const items = [
      item('1', 'Bitcoin übersteigt erstmals 120000 Dollar', 'theblock', '2026-12-07T11:00:00Z', ['bitcoin']),
      item('2', 'Bitcoin übersteigt erstmals 120000 Dollar', 'random', '2026-12-07T11:01:00Z', ['sonstiges'])
    ]
    const clusters = clusterItems(items, { now })
    expect(clusters[0].weight).toBe(3)
  })

  it('(f) leeres Array → []', () => {
    expect(clusterItems([], { now })).toEqual([])
  })
})

describe('rankClusters', () => {
  it('sortiert: weight desc, confirmed first, publishedAt desc', () => {
    const mk = (key: string, weight: number, confirmed: boolean, publishedAt: string) => ({
      key,
      title: `T ${key}`,
      items: [item(key, `T ${key}`, 'x', publishedAt)],
      categories: ['macro'],
      weight,
      confirmed
    })
    const clusters = [
      mk('a', 2, false, '2026-12-07T11:00:00Z'),
      mk('b', 3, false, '2026-12-07T09:00:00Z'),
      mk('c', 2, true, '2026-12-07T10:00:00Z'),
      mk('d', 2, true, '2026-12-07T12:00:00Z')
    ]
    const ranked = rankClusters(clusters)
    expect(ranked.map(c => c.key)).toEqual(['b', 'd', 'c', 'a'])
  })
})

describe('clusterItems (reale Cross-Outlet-Headlines)', () => {
  it('(g) dieselbe Story in unterschiedlichen Headlines mergt zu einem confirmed Cluster', () => {
    // Reale Ledger/Taproot-Story vom 2026-12-11 (Paar-Ähnlichkeiten 0.30–0.54,
    // reine Trigramme waren zu schwach — deshalb similarTitles im Merge):
    const items = [
      item('1', 'EDITOR WIRE: Ledger confirms Bitcoin Taproot risk on Bitcoin app versions below 2.6.0, urges users to move funds today', 'citadelwire', '2026-12-11T10:49:00Z', ['bitcoin']),
      item('2', 'Ledger confirms flaw in older Bitcoin app versions, urges affected Taproot users to move funds today', 'theblock', '2026-12-11T13:14:00Z', ['bitcoin']),
      item('3', 'Ledger Confirms Flaw in Older Bitcoin App Can Expose Taproot Keys, Galaxy Says 1,211 BTC At Risk', 'bitcoinmagazine', '2026-12-11T14:26:00Z', ['bitcoin'])
    ]
    const clusters = clusterItems(items, { now })
    expect(clusters.length).toBe(1)
    expect(clusters[0].confirmed).toBe(true)
    expect(clusters[0].items.length).toBe(3)
  })

  it('(h) verschiedene Teilmeldungen (Ähnlichkeit < Threshold) bleiben getrennt', () => {
    const items = [
      item('1', 'Ledger Users Urged to Update After Taproot Wallets Drained', 'bitbo', '2026-12-11T13:20:00Z', ['bitcoin']),
      item('2', 'Ledger entdeckt 7 weitere Apps, die von einer Schwachstelle privater Schlüssel betroffen sind', 'bitbo', '2026-12-11T19:59:00Z', ['bitcoin'])
    ]
    expect(clusterItems(items, { now }).length).toBe(2)
  })
})

describe('rankClusters (Bitcoin-Priorität)', () => {
  const mk = (key: string, categories: string[], confirmed: boolean, publishedAt: string) => ({
    key,
    title: `T ${key}`,
    items: [item(key, `T ${key}`, 'x', publishedAt, categories)],
    categories,
    weight: 3,
    confirmed
  })

  it('(i) Bitcoin-Cluster gewinnt Gleichstand gegen AI/Security (Rank-Bonus)', () => {
    const clusters = [
      mk('ai', ['ai'], true, '2026-12-07T12:00:00Z'),
      mk('btc', ['bitcoin'], true, '2026-12-07T11:00:00Z'),
      mk('sec', ['security'], true, '2026-12-07T11:30:00Z')
    ]
    const ranked = rankClusters(clusters)
    expect(ranked[0].key).toBe('btc')
  })

  it('(j)Bonus gilt auch, wenn nur Item-Kategorien bitcoin tragen', () => {
    const clusters = [
      mk('ai', ['ai'], true, '2026-12-07T12:00:00Z'),
      { ...mk('btc', ['macro'], true, '2026-12-07T10:00:00Z'), items: [item('btc-i', 'T btc', 'theblock', '2026-12-07T10:00:00Z', ['macro', 'bitcoin'])] }
    ]
    expect(rankClusters(clusters)[0].key).toBe('btc')
  })
})
