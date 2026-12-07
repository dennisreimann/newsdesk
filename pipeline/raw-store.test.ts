import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadRaw, saveRaw, pruneRaw } from './raw-store.js'
import type { RawItem } from '../shared/types.js'

const item = (id: string, publishedAt: string): RawItem => ({
  id,
  source: 'test',
  title: `Titel ${id}`,
  url: `https://example.com/${id}`,
  publishedAt,
  fetchedAt: '2026-12-07T12:00:00Z',
  categories: ['macro']
})

function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'rawstore-'))
}

describe('raw-store', () => {
  it('speichert und lädt', async () => {
    const dir = await tempDir()
    try {
      const saved = await saveRaw(dir, '2026-12-07', [item('a', '2026-12-07T11:00:00Z'), item('b', '2026-12-07T10:00:00Z')])
      expect(saved.length).toBe(2)
      const file = join(dir, '2026-12-07.json')
      const parsed = JSON.parse(await readFile(file, 'utf8'))
      expect(parsed.length).toBe(2)
      const loaded = await loadRaw(dir, '2026-12-07')
      expect(loaded.map(x => x.id)).toEqual(['a', 'b']) // sortiert publishedAt desc
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('merged nach id, existierende bleiben unverändert', async () => {
    const dir = await tempDir()
    try {
      await saveRaw(dir, '2026-12-07', [item('a', '2026-12-07T11:00:00Z')])
      const changed = { ...item('a', '2026-12-07T11:00:00Z'), title: 'GEÄNDERT' }
      const saved = await saveRaw(dir, '2026-12-07', [changed, item('c', '2026-12-07T09:00:00Z')])
      expect(saved.length).toBe(2)
      expect(saved.find(x => x.id === 'a')?.title).toBe('Titel a')
      expect((await loadRaw(dir, '2026-12-07')).map(x => x.id)).toEqual(['a', 'c'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('liefert leeres Array bei fehlender Datei', async () => {
    const dir = await tempDir()
    try {
      expect(await loadRaw(dir, '2026-12-07')).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('prune löscht nur Tage < cutoff', async () => {
    const dir = await tempDir()
    try {
      await writeFile(join(dir, '2026-11-20.json'), '[]')
      await writeFile(join(dir, '2026-12-07.json'), '[]')
      await writeFile(join(dir, 'not-json.txt'), 'x')
      const removed = await pruneRaw(dir, '2026-12-01')
      expect(removed).toBe(1)
      const files = await readdir(dir)
      expect(files).toContain('2026-12-07.json')
      expect(files).toContain('not-json.txt')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
