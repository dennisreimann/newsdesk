import { rm, mkdir, readdir, cp } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Mapped content/ auf target/ (= site/public/wire, URL /wire/…):
 * content/wire/* → target/*  (SPA fetcht /wire/index.json auf Root-Ebene)
 * content/<dir>/* → target/<dir>/*  (z. B. posts/)
 */
export async function copyContent(contentDir, target) {
  await rm(target, { recursive: true, force: true })
  await mkdir(target, { recursive: true })
  const wireSrc = join(contentDir, 'wire')
  try {
    for (const entry of await readdir(wireSrc)) {
      await cp(join(wireSrc, entry), join(target, entry), { recursive: true })
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err
  }
  for (const entry of await readdir(contentDir)) {
    if (entry === 'wire') continue
    await cp(join(contentDir, entry), join(target, entry), { recursive: true })
  }
}
