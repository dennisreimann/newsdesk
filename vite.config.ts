import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))

/**
 * Dev-Serve für generierte Artefakte: Archiv (/posts), Feeds (/feed*) und die
 * gehashten Assets liegen in site/dist — der Dev-Server kennt sie nicht.
 * (npm start / vite preview serviert dist ohnehin nativ.)
 */
function serveDistArtifacts() {
  return {
    name: 'serve-dist-artifacts',
    apply: 'serve' as const,
    configureServer(server: { middlewares: { use: (prefix: string, fn: (req: any, res: any, next: () => void) => void) => void } }) {
      const serve = (req: any, res: any, next: () => void, distSub: string) => {
        let rel = decodeURIComponent(req.url).split('?')[0]
        if (rel === '' || rel.endsWith('/')) rel += 'index.html'
        const file = join(root, 'site/dist', distSub, rel)
        if (!existsSync(file) || !statSync(file).isFile()) return next()
        const type = file.endsWith('.html') ? 'text/html; charset=utf-8'
          : file.endsWith('.css') ? 'text/css'
          : file.endsWith('.js') ? 'text/javascript'
          : file.endsWith('.json') ? 'application/json'
          : file.endsWith('.xml') ? 'application/xml; charset=utf-8'
          : 'application/octet-stream'
        res.setHeader('Content-Type', type)
        res.end(readFileSync(file))
      }
      server.middlewares.use('/posts', (req, res, next) => serve(req, res, next, 'posts'))
      server.middlewares.use('/feed', (req, res, next) => serve(req, res, next, ''))
      server.middlewares.use('/assets', (req, res, next) => serve(req, res, next, 'assets'))
      server.middlewares.use('/feed.xsl', (req, res, next) => serve(req, res, next, ''))
      server.middlewares.use('/manifest.webmanifest', (req, res, next) => serve(req, res, next, ''))
    }
  }
}

export default defineConfig({
  root: 'site',
  plugins: [react(), serveDistArtifacts()],
  build: {
    outDir: 'dist'
  }
})
