import { mkdir, readdir, readFile, writeFile, unlink } from 'node:fs/promises'
import type { RawItem } from '../shared/types.js'

function dayFile(dir: string, dateISO: string): string {
  const day = dateISO.slice(0, 10)
  return `${dir}/${day}.json`
}

export async function loadRaw(dir: string, dateISO: string): Promise<RawItem[]> {
  try {
    const text = await readFile(dayFile(dir, dateISO), 'utf8')
    return JSON.parse(text) as RawItem[]
  } catch {
    return []
  }
}

export async function saveRaw(dir: string, dateISO: string, items: RawItem[]): Promise<RawItem[]> {
  await mkdir(dir, { recursive: true })
  const existing = await loadRaw(dir, dateISO)
  const byId = new Map(existing.map(i => [i.id, i]))
  for (const item of items) {
    if (!byId.has(item.id)) byId.set(item.id, item)
  }
  const merged = [...byId.values()].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  )
  await writeFile(dayFile(dir, dateISO), JSON.stringify(merged, null, 2), 'utf8')
  return merged
}

export async function pruneRaw(dir: string, cutoffISO: string): Promise<number> {
  const cutoff = cutoffISO.slice(0, 10)
  let removed = 0
  let entries: string[] = []
  try {
    entries = await readdir(dir)
  } catch {
    return 0
  }
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    const day = entry.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    if (day < cutoff) {
      await unlink(`${dir}/${entry}`)
      removed++
    }
  }
  return removed
}
