import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { PostView, WireList, formatDetailHeadline } from '../site/src/App.tsx'

const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

async function hashedAssets(distDir) {
  try {
    const files = await readdir(`${distDir}/assets`)
    return {
      css: files.find(f => f.endsWith('.css')),
      js: files.find(f => f.endsWith('.js'))
    }
  } catch {
    return { css: undefined, js: undefined }
  }
}

function htmlShell({ title, body, cssHref }) {
  // Statische Seiten binden bewusst KEIN JS ein: Das SPA-Mounting würde den
  // statischen Inhalt durch die Startseite ersetzen.
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
<link rel="alternate" type="application/rss+xml" title="NewsDesk — alle Ausgaben" href="/feed.xml" />
<link rel="alternate" type="application/rss+xml" title="NewsDesk — Briefings" href="/feed/briefings.xml" />
<link rel="alternate" type="application/json" title="NewsDesk JSON Feed" href="/feed.json" />
${cssHref ? `<link rel="stylesheet" href="${cssHref}" />` : ''}
</head>
<body>
<div id="root"><div class="app">
<header class="site-header">
<h1 class="brand"><a href="/?back=1" class="brand-link">NEWSDESK</a></h1>
<div class="header-actions"><a class="rss-button" href="/feed.xml" aria-label="RSS-Feed" title="RSS-Feed">RSS</a></div>
</header>
<main>
${body}
</main>
<footer class="site-footer">KI-generierte Zusammenfassungen · keine Anlageberatung · <a href="/#/datenschutz">Datenschutz</a> · <a href="/feed.xml">RSS</a> · <a href="/feed.json">JSON Feed</a></footer>
</div></div>
</body>
</html>`
}

async function readPosts(contentDir) {
  try {
    const postsDir = `${contentDir}/posts`
    const files = (await readdir(postsDir)).filter(f => f.endsWith('.json'))
    const posts = []
    for (const file of files) {
      posts.push(JSON.parse(await readFile(`${postsDir}/${file}`, 'utf8')))
    }
    return posts.sort((a, b) => new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime())
  } catch {
    return []
  }
}

async function readIndex(contentDir) {
  try {
    return JSON.parse(await readFile(`${contentDir}/wire/index.json`, 'utf8'))
  } catch {
    return []
  }
}

/**
 * Erzeugt statische Post-Seiten + Archivliste.
 * @returns {Promise<string[]>} Liste der erzeugten Dateien (relativ zu distDir)
 */
export async function generateStatic({ contentDir, distDir }) {
  const [posts, index, assets] = await Promise.all([readPosts(contentDir), readIndex(contentDir), hashedAssets(distDir)])
  const cssHref = assets.css ? `/assets/${assets.css}` : undefined
  const written = []

  await mkdir(`${distDir}/posts`, { recursive: true })

  for (const digest of posts) {
    const slug = index.find(e => e.publishedAt === digest.dateISO)?.slug ?? index.find(e => e.title === digest.headline)?.slug ?? digest.dateISO.replace(/[:+]/g, '-').slice(0, 16)
    const body = renderToStaticMarkup(createElement(PostView, { digest }))
    await mkdir(`${distDir}/posts/${slug}`, { recursive: true })
    await writeFile(
      `${distDir}/posts/${slug}/index.html`,
      htmlShell({ title: formatDetailHeadline(digest.dateISO), body, cssHref })
    )
    written.push(`posts/${slug}/index.html`)
  }

  // Archivliste nach Monaten gruppiert
  const byMonth = new Map()
  for (const e of index) {
    const d = new Date(e.publishedAt)
    const key = `${d.getUTCMonth()}-${d.getUTCFullYear()}`
    if (!byMonth.has(key)) byMonth.set(key, { label: `${MONTHS_DE[d.getUTCMonth()]} ${d.getUTCFullYear()}`, entries: [] })
    byMonth.get(key).entries.push(e)
  }
  const archiveEntries = [...byMonth.values()].map(group => ({ label: group.label, entries: group.entries }))

  const archiveBody = renderToStaticMarkup(
    createElement(
      'div',
      { className: 'archive' },
      createElement('h1', null, 'Archiv'),
      archiveEntries.map(group =>
        createElement('section', { key: group.label, className: 'archive-month' },
          createElement('h2', null, group.label),
          group.entries.map(e =>
            createElement('div', { key: e.slug, className: 'archive-entry' },
              createElement('a', { href: `/posts/${e.slug}/` }, e.title),
              createElement('span', { className: 'wire-date' },
                new Date(e.publishedAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })
              ),
              createElement('span', { className: 'wire-type' }, e.type)
            )
          )
        )
      ),
      createElement(WireList, { index })
    )
  )
  await writeFile(
    `${distDir}/posts/index.html`,
    htmlShell({ title: 'Archiv — NewsDesk', body: archiveBody, cssHref })
  )
  written.push('posts/index.html')

  return written
}
