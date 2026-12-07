import { writeFileSync } from 'node:fs'
import { runWire } from './run.js'

interface CliArgs {
  command: 'guard' | 'run'
  at?: string
  force?: boolean
}

function parseArgs(argv: string[]): CliArgs {
  const [command, ...rest] = argv
  if (command !== 'guard' && command !== 'run') {
    console.error('Usage: tsx pipeline/cli.ts <guard|run> [--at <ISO>] [--force]')
    process.exit(2)
  }
  let at: string | undefined
  const idx = rest.indexOf('--at')
  if (idx !== -1 && rest[idx + 1]) at = rest[idx + 1]
  const force = rest.includes('--force')
    || process.env.NEWSDESK_FORCE === '1'
    || process.env.NEWSDESK_FORCE === 'true'
  return { command, at, force }
}

async function main(): Promise<number> {
  const { command, at, force } = parseArgs(process.argv.slice(2))
  const now = at ? new Date(at) : new Date()
  if (Number.isNaN(now.getTime())) {
    console.error(`Ungültiges --at Datum: ${at}`)
    return 2
  }

  if (command === 'guard') {
    const { shouldPublish } = await import('./schedule.js')
    const decision = shouldPublish(now)
    console.log(JSON.stringify(decision))
    return decision.publish ? 0 : 1
  }

  try {
    const result = await runWire({
      now,
      dataDir: 'data',
      contentDir: 'content',
      ghReposPath: 'gh-repos.yaml',
      env: process.env as Record<string, string | undefined>,
      force
    })
    if (!result.published) {
      // Kein Slot fällig — kein Fehler: Der stündliche Cron würde sonst
      // 14×/Tag fehlschlagen und echte Wire-Ausfälle im Alarmrauschen verstecken.
      console.log(JSON.stringify(result))
      return 0
    }
    const githubEnv = process.env.GITHUB_ENV
    if (githubEnv) {
      writeFileSync(githubEnv, `NEWSDESK_SLOT=${result.slot}\n`, { flag: 'a' })
    }
    console.log(JSON.stringify({ published: true, slot: result.slot, headline: result.digest?.headline }))
    return 0
  } catch (err) {
    console.error(`[wire] Fehler: ${(err as Error).message}`)
    return 1
  }
}

main().then(code => process.exit(code))
