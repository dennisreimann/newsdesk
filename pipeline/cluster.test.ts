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
