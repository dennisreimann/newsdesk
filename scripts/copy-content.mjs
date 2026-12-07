import { mkdir, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { copyContent } from './copy-content-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

try {
  await access(`${root}/content`)
  await mkdir(`${root}/site/public`, { recursive: true })
  await copyContent(`${root}/content`, `${root}/site/public/wire`)
  console.log('[copy-content] content/ → site/public/wire/ kopiert')
} catch {
  console.warn('[copy-content] content/ nicht vorhanden — übersprungen')
}
