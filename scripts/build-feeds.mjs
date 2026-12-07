import { fileURLToPath } from 'node:url'
import { buildFeeds } from './build-feeds-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const files = await buildFeeds({
  contentDir: `${root}/content`,
  distDir: `${root}/site/dist`,
  siteUrl: 'https://newsdesk.dennisreimann.de'
})
console.log(`[build-feeds] erzeugt: ${files.join(', ')}`)
