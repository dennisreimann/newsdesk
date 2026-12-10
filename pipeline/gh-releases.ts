import { readFileSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'
import type { RawItem } from '../shared/types.js'

export interface GhReleaseOptions {
  now: Date
  fetchImpl?: typeof fetch
  /** Bereits angekündigte Release-IDs werden übersprungen. */
  seenIds: string[]
  cutoffDays?: number
  /** GitHub-Token (Bearer) — ohne Auth teilen sich unauthentifizierte Requests
   *  nur 60/h pro IP, auf Actions-Runnern praktisch immer aufgebraucht (403). */
  token?: string
}

interface GhRelease {
  tag_name?: string
  name?: string | null
  html_url?: string
  published_at?: string | null
  body?: string | null
  draft?: boolean
  prerelease?: boolean
}

/** Repo-Liste aus YAML, dedupliziert. */
export function loadGhRepos(path: string): string[] {
  return [...new Set(parseYaml(readFileSync(path, 'utf8')) as string[])]
}

interface GhTag {
  name?: string
  commit?: { sha?: string; url?: string }
}

function ghHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  }
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

/** Repos ohne Releases: neueste Tags via Commits-API datieren und ankündigen. */
async function fetchTags(
  repo: string,
  opts: GhReleaseOptions,
  seen: Set<string>,
  items: RawItem[]
): Promise<void> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const cutoffMs = (opts.cutoffDays ?? 3) * 24 * 60 * 60 * 1000
  const res = await fetchImpl(`https://api.github.com/repos/${repo}/tags?per_page=5`, {
    headers: ghHeaders(opts.token)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${repo} (tags)`)
  const tags = (await res.json()) as GhTag[]
  for (const tag of tags) {
    if (!tag.name || !tag.commit?.url) continue
    const id = `${repo}-tag-${tag.name}`
    if (seen.has(id)) continue
    const commit = (await (await fetchImpl(tag.commit.url, { headers: ghHeaders(opts.token) })).json()) as {
      committer?: { date?: string }
      author?: { date?: string }
    }
    const published = commit.committer?.date ?? commit.author?.date
    if (!published) continue
    if (opts.now.getTime() - new Date(published).getTime() > cutoffMs) continue
    items.push({
      id,
      source: `github:${repo}`,
      title: `${repo} — Tag ${tag.name}`,
      url: `https://github.com/${repo}/tree/${tag.name}`,
      publishedAt: published,
      fetchedAt: opts.now.toISOString(),
      categories: ['bitcoin']
    })
  }
}

export async function fetchReleases(repos: string[], opts: GhReleaseOptions): Promise<RawItem[]> {
  const now = opts.now ?? new Date()
  const fetchImpl = opts.fetchImpl ?? fetch
  const cutoffMs = (opts.cutoffDays ?? 3) * 24 * 60 * 60 * 1000
  const seen = new Set(opts.seenIds)
  const items: RawItem[] = []

  await Promise.all(
    repos.map(async repo => {
      try {
        const res = await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
          headers: ghHeaders(opts.token)
        })
        if (!res.ok) throw new Error(`HTTP ${res.status} für ${repo}`)
        const releases = (await res.json()) as GhRelease[]
        for (const rel of releases) {
          if (rel.draft || rel.prerelease) continue
          if (!rel.tag_name || !rel.html_url || !rel.published_at) continue
          const id = `${repo}-${rel.tag_name}`
          if (seen.has(id)) continue
          const published = new Date(rel.published_at)
          if (now.getTime() - published.getTime() > cutoffMs) continue
          const name = rel.name?.trim() ? rel.name.trim() : rel.tag_name
          const body = (rel.body ?? '').trim().slice(0, 500)
          items.push({
            id,
            source: `github:${repo}`,
            title: `${repo} — Release ${rel.tag_name}: ${name}`,
            url: rel.html_url,
            ...(body ? { summary: body } : {}),
            publishedAt: rel.published_at,
            fetchedAt: now.toISOString(),
            categories: ['bitcoin']
          })
        }
        if (releases.length === 0) {
          await fetchTags(repo, opts, seen, items)
        }
      } catch (err) {
        console.warn(`[gh-releases] Repo übersprungen: ${repo} (${(err as Error).message})`)
      }
    })
  )

  return items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
}
