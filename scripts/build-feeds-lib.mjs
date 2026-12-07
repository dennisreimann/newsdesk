import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { Feed } from 'feed'

const BASE = { title: 'NewsDesk', short: 'NewsDesk', id: 'https://newsdesk.dennisreimann.de', link: 'https://newsdesk.dennisreimann.de', language: 'de', copyright: 'NewsDesk — KI-generierte Zusammenfassungen · keine Anlageberatung' }

async function readPosts(contentDir) {
  try {
    const postsDir = `${contentDir}/posts`
    const files = (await readdir(postsDir)).filter(f => f.endsWith('.json'))
    const posts = []
    for (const file of files) posts.push(JSON.parse(await readFile(`${postsDir}/${file}`, 'utf8')))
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

function postHtml(d) {
  const lines = [`<h1>${d.headline}</h1>`]
  for (const item of d.items) {
    lines.push(`<h2>${item.title}</h2>`)
    lines.push(item.summary.split('\n').map(l => `<p>${l}</p>`).join('\n'))
  }
  return lines.join('\n')
}

/**
 * Erzeugt RSS (alle), RSS (Briefings, type ≠ main) und JSON Feed 1.1.
 * @returns {Promise<string[]>} erzeugte Dateien (relativ zu distDir)
 */
export async function buildFeeds({ contentDir, distDir, siteUrl = 'https://newsdesk.dennisreimann.de' }) {
  const [posts, index] = await Promise.all([readPosts(contentDir), readIndex(contentDir)])
  const slugFor = (d) => index.find(e => e.publishedAt === d.dateISO)?.slug ?? index.find(e => e.title === d.headline)?.slug ?? d.dateISO.replace(/[:+]/g, '-').slice(0, 16)

  const makeFeed = (postList, title) => {
    const feed = new Feed({
      ...BASE,
      title,
      updated: new Date(),
      feedLinks: {
        rss: `${siteUrl}/feed.xml`,
        json: `${siteUrl}/feed.json`
      }
    })
    for (const d of postList) {
      feed.addItem({
        title: d.headline,
        id: `${siteUrl}/posts/${slugFor(d)}/`,
        link: `${siteUrl}/posts/${slugFor(d)}/`,
        description: postHtml(d),
        content: postHtml(d),
        date: new Date(d.dateISO)
      })
    }
    return feed
  }

  const all = makeFeed(posts, 'NewsDesk — alle Ausgaben')
  const briefings = makeFeed(posts.filter(d => d.type !== 'main'), 'NewsDesk — Briefings')

  const jsonFeed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'NewsDesk',
    language: 'de',
    home_page_url: siteUrl,
    feed_url: `${siteUrl}/feed.json`,
    description: 'KI-generierte deutschsprachige Nachrichten-Wire mit Bitcoin-, Makro- und KI-Schwerpunkt.',
    items: posts.map(d => ({
      id: `${siteUrl}/posts/${slugFor(d)}/`,
      url: `${siteUrl}/posts/${slugFor(d)}/`,
      title: d.headline,
      content_html: postHtml(d),
      date_published: d.dateISO
    }))
  }

  await mkdir(`${distDir}/feed`, { recursive: true })
  await writeFile(`${distDir}/feed.xml`, all.rss2(), 'utf8')
  await writeFile(`${distDir}/feed/briefings.xml`, briefings.rss2(), 'utf8')
  await writeFile(`${distDir}/feed.json`, JSON.stringify(jsonFeed, null, 2), 'utf8')

  return ['feed.xml', 'feed/briefings.xml', 'feed.json']
}
