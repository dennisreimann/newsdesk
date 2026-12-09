import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { PostView, formatDetailHeadline } from '../site/src/App.tsx'

const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

async function stableCss(distDir) {
  // Gehashte CSS-Namen überleben keinen neuen vite-Build (dist wird geleert) —
  // statische Seiten linken daher auf eine stabile Kopie /assets/site.css.
  try {
    const css = (await readdir(`${distDir}/assets`)).find(f => f.endsWith('.css'))
    if (!css) return undefined
    await (await import('node:fs/promises')).copyFile(`${distDir}/assets/${css}`, `${distDir}/assets/site.css`)
    return '/assets/site.css'
  } catch {
    return undefined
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
<div class="header-actions">
<a class="rss-button" href="/feed.xml" aria-label="RSS-Feed" title="RSS-Feed"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.18 20.82a2.18 2.18 0 1 1-4.36 0 2.18 2.18 0 0 1 4.36 0zM1.82 9.64v3.27c5.06 0 9.18 4.12 9.18 9.18h3.27c0-6.88-5.57-12.45-12.45-12.45zM1.82 3.09v3.27c8.89 0 16.09 7.2 16.09 16.09h3.27c0-10.7-8.66-19.36-19.36-19.36z"/></svg></a>
<button class="theme-toggle" id="theme-toggle" aria-label="Farbschema wechseln">☀</button>
</div>
</header>
<script>
(function(){
  try {
    if (localStorage.getItem('newsdesk-theme') === 'light') document.documentElement.classList.add('light');
    document.getElementById('theme-toggle').addEventListener('click', function(){
      var light = document.documentElement.classList.toggle('light');
      localStorage.setItem('newsdesk-theme', light ? 'light' : 'dark');
    });
  } catch (e) {}
})();
</script>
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
  const [posts, index, cssHref] = await Promise.all([readPosts(contentDir), readIndex(contentDir), stableCss(distDir)])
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

  // Archiv: Monatsübersicht + je Monat eine Seite, Einträge nach Wochen gruppiert
  const byMonth = new Map()
  for (const e of index) {
    const d = new Date(e.publishedAt)
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    if (!byMonth.has(key)) byMonth.set(key, { key, label: `${MONTHS_DE[d.getUTCMonth()]} ${d.getUTCFullYear()}`, entries: [] })
    byMonth.get(key).entries.push(e)
  }
  const months = [...byMonth.values()]
  months.sort((a, b) => (a.key < b.key ? 1 : -1))

  const weekHeadline = (publishedAt) => {
    const d = new Date(publishedAt)
    const day = (d.getUTCDay() + 6) % 7 // Montag = 0
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day))
    const sunday = new Date(monday.getTime() + 6 * 86400_000)
    const fmt = (x) => `${String(x.getUTCDate()).padStart(2, '0')}.${String(x.getUTCMonth() + 1).padStart(2, '0')}.`
    return `Woche vom ${fmt(monday)} bis ${fmt(sunday)}.`
  }

  const weekGroups = (entries) => {
    const byWeek = new Map()
    for (const e of entries) {
      const h = weekHeadline(e.publishedAt)
      if (!byWeek.has(h)) byWeek.set(h, [])
      byWeek.get(h).push(e)
    }
    return [...byWeek.entries()].map(([headline, entries]) => ({ headline, entries }))
  }

  const monthBody = (group, prev, next) => renderToStaticMarkup(
    createElement('div', { className: 'archive' },
      createElement('h1', null, `Archiv — ${group.label}`),
      weekGroups(group.entries).map(wk =>
        createElement('section', { key: wk.headline, className: 'archive-week' },
          createElement('h2', null, wk.headline),
          wk.entries.map(e =>
            createElement('div', { key: e.slug, className: 'archive-entry' },
              createElement('a', { href: `/posts/${e.slug}/` }, e.title),
              createElement('span', { className: 'wire-date' },
                new Date(e.publishedAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })
              )
            )
          )
        )
      ),
      createElement('nav', { className: 'archive-nav' },
        prev ? createElement('a', { href: `/posts/${prev.key}/` }, `← ${prev.label}`) : null,
        next ? createElement('a', { href: `/posts/${next.key}/` }, `${next.label} →`) : null
      )
    )
  )

  for (let i = 0; i < months.length; i++) {
    const group = months[i]
    const prev = months[i + 1]
    const next = months[i - 1]
    const body = monthBody(group, prev, next)
    await mkdir(`${distDir}/posts/${group.key}`, { recursive: true })
    await writeFile(
      `${distDir}/posts/${group.key}/index.html`,
      htmlShell({ title: `Archiv ${group.label} — NewsDesk`, body, cssHref })
    )
    written.push(`posts/${group.key}/index.html`)
  }

  // Übersicht: alle Monate (neueste zuerst)
  const overviewBody = renderToStaticMarkup(
    createElement('div', { className: 'archive' },
      createElement('h1', null, 'Archiv'),
      months.map(group =>
        createElement('div', { key: group.key, className: 'archive-entry' },
          createElement('a', { href: `/posts/${group.key}/` }, group.label),
          createElement('span', { className: 'wire-date' }, `${group.entries.length} Ausgaben`)
        )
      )
    )
  )
  await writeFile(
    `${distDir}/posts/index.html`,
    htmlShell({ title: 'Archiv — NewsDesk', body: overviewBody, cssHref })
  )
  written.push('posts/index.html')

  return written
}
