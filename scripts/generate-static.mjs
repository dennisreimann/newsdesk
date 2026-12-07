import { fileURLToPath } from 'node:url'
import { generateStatic } from './generate-static-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const contentDir = `${root}/content`
const distDir = `${root}/site/dist`

const files = await generateStatic({ contentDir, distDir })
console.log(`[generate-static] ${files.length} HTML-Dateien erzeugt`)
