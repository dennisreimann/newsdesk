import { readFileSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'
import { SourceConfigSchema, type SourceConfig } from '../shared/types.js'

export class SourceError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message)
    this.name = 'SourceError'
    if (cause !== undefined) this.cause = cause
  }
}

export function defaultWeight(categories: string[]): 1 | 2 | 3 {
  if (categories.includes('bitcoin') || categories.includes('ai') || categories.includes('security')) return 3
  if (categories.includes('macro')) return 2
  return 1
}

export function loadSources(path: string): SourceConfig[] {
  let doc: unknown
  try {
    doc = parseYaml(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new SourceError(`sources.yaml nicht lesbar/parsebar: ${path}`, err)
  }
  const parsed = SourceConfigSchema.array().safeParse(doc)
  if (!parsed.success) {
    throw new SourceError(`sources.yaml Schema-Fehler: ${parsed.error.message}`)
  }
  return parsed.data
    .filter(s => s.enabled)
    .map(s => ({ ...s, weight: s.weight ?? defaultWeight(s.categories) }))
}
