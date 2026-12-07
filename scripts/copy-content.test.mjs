import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyContent } from './copy-content-lib.mjs'

describe('copyContent', () => {
  // Erwartete Layout im Ziel: die Kinder von content/ liegen direkt in target/
  // (SPA fetcht /wire/index.json und /wire/latest.json auf Root-Ebene).
  it('spiegelt die Kinder von content/ in target/, auch bei wiederholtem Aufruf', async () => {
    const root = await mkdtemp(join(tmpdir(), 'copycontent-'))
    try {
      const contentDir = join(root, 'content')
      const wireDir = join(contentDir, 'wire')
      const postsDir = join(contentDir, 'posts')
      await mkdir(wireDir, { recursive: true })
      await mkdir(postsDir, { recursive: true })
      await writeFile(join(wireDir, 'latest.json'), '{"headline":"A"}')
      await writeFile(join(wireDir, 'index.json'), '[]')
      await writeFile(join(postsDir, 'x.md'), 'A')

      const target = join(root, 'site', 'public', 'wire')
      await copyContent(contentDir, target)
      // content/wire/* → target/* (SPA fetcht /wire/index.json auf Root-Ebene)
      expect((await readdir(target)).sort()).toEqual(['index.json', 'latest.json', 'posts'])
      expect(await readFile(join(target, 'latest.json'), 'utf8')).toBe('{"headline":"A"}')
      expect(await readFile(join(target, 'posts', 'x.md'), 'utf8')).toBe('A')

      // Zweiter Aufruf: frische Kopie, kein Duplikat
      await writeFile(join(wireDir, 'latest.json'), '{"headline":"B"}')
      await copyContent(contentDir, target)
      expect(await readFile(join(target, 'latest.json'), 'utf8')).toBe('{"headline":"B"}')
      expect((await readdir(target)).sort()).toEqual(['index.json', 'latest.json', 'posts'])
      // fehlender Unterordner wird entfernt (kein Stale-Zustand)
      await rm(postsDir, { recursive: true })
      await copyContent(contentDir, target)
      expect((await readdir(target)).sort()).toEqual(['index.json', 'latest.json'])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
