# AGENTS.md — Hinweise für Coding-Agenten

NewsDesk ist eine **vollautomatische, deutschsprachige Nachrichten-Wire**
(Bitcoin/Makro/KI-Schwerpunkt): Eine TypeScript-Pipeline holt RSS-Feeds und
Marktdaten, clustert und gewichtet Meldungen, lässt ein LLM deutsche
Digests schreiben, validiert sie hart und veröffentlicht sie als
Content-Dateien **in dieses Repo** (Wire-Lauf committet selbst). Ein
Vite/React-Build erzeugt daraus die statische Seite auf GitHub Pages.
Betriebsdetails stehen im `README.md`, die Entwurfsentscheidungen in
`docs/superpowers/specs/2026-12-07-newsdesk-design.md`.

## Sprache & Konventionen

- **Alles auf Deutsch**: Code-Kommentare, Commit-Messages, Tests, Docs, UI.
- Commit-Stil: `feat:`/`fix:`/`content:` Präfixe; Bot-Commits der Pipeline
  folgen dem Muster `wire: <slot> <run-id>` — nicht anfassen.
- ESM mit `.js`-Endungen in TS-Imports; zod-Schemas in `shared/types.ts`
  sind die single source of truth für alle Datenformen.

## Befehle

```bash
npm test                                     # vitest run (kein Netz/LLM nötig)
npm run build                                # copy-content + vite build + generate-static + build-feeds
npm start                                    # Vite-Dev-Server (serviert archiv/feeds aus dist/)
npx tsx pipeline/cli.ts guard --at <ISO>     # Slot-Guard-Trockenlauf (exit 0 = Slot fällig)
npx tsx pipeline/cli.ts run --force          # echter Lauf: holt zuletzt fälligen Slot nach (Fetch + LLM!)
npx tsx pipeline/cli.ts run                  # voller Lauf, braucht OPENCODE_API_KEY
```

## Architektur / Pipeline-Fluss

`pipeline/run.ts` orchestriert in dieser Reihenfolge:

1. **fetch.ts** — Feed-URLs aus `sources.yaml` (überspringt nicht erreichbare
   Quellen mit Warnung), plus GitHub-Releases aus `gh-repos.yaml`
   (Batch-Meldung „Code-Updates", Dedupe über `data/gh-announced.json`).
2. **themes.ts** — redaktioneller Themenfilter für General-Feeds
   (`THEMED_SOURCES`, Präfix-Match: heise/golem): nur Meldungen, die einen
   Regexp-Schwerpunkt (bitcoin/ai/security/macro) treffen, kommen weiter.
3. **cluster.ts** — Clustern (Merge-Schwelle 0.3 über `similarTitles`, max aus
   Trigramm- und Inhaltswort-Jaccard; Merge gegen alle Mitglieds-Titel +
   nachgelagerter Cluster-Merge bis stabil); Ranking mit Bitcoin-Rank-Bonus
   (+0.5, Gleichstand gegen AI/Security); Ranking (Gewichte aus sources.yaml)
   passiert beim Übergab an compose-wire (`rankClusters`).
4. **run.ts: dedupeAgainstPublished** — Titel-Similarity (Threshold 0.28)
   gegen die letzten 3 Ausgaben (`content/wire/published-titles.json`).
5. **market.ts** — Marktzeile mit Fallback-Ketten je Quote (README
   „Marktzeile"); Minimum BTC + 2 weitere Quotes, sonst failt der Lauf hart.
6. **compose-wire.ts** — LLM-Aufruf mit `prompts/base.md` + `TYPE_EXTRAS`
   (typ-spezifische Zusätze je Wire-Typ); Retry mit Validierungs-Feedback.
7. **validate.ts** — harte Validierung: zod-Schema, Deutsch-Heuristik,
   Quellen-URLs verbatim, Marktzeile-Minimum, keine erfundenen Kopfzeilen.
   Vor dem Parse repariert `pipeline/json-repair.ts` kaputte LLM-JSON-Ausgaben
   (unescapte Anführungszeichen, hängende Kommas, Fences, Truncation).
8. **publish.ts** — schreibt `content/posts/` + `content/wire/` (Index,
   latest, market-history), committet und pusht.

Site: `site/src` (React SPA, Hash-Routing, Archiv unter `/posts/`).
Build-Helper in `scripts/*.mjs` mit eigenen Tests.

## Schedule & Deploy (heikel)

- Slots **06/10/14/18/22 Uhr Europe/Berlin** (DST-stabil via
  `Intl.DateTimeFormat`), Sonntag 06 = `weekly` statt `morning`. Die
  Slot-Logik in `pipeline/schedule.ts` ist **gespiegelt als Guard-Step im
  `wire.yml`** — bei Änderungen beide Stellen anpassen.
- Der `schedule:`-Trigger im `wire.yml` ist aktuell **auskommentiert**; der
  Takt läuft extern über `scripts/trigger-wire.sh` (Dispatch, idempotent,
  gleicher Slot-Guard).
- **Genau ein Deploy pro Änderung:** Pushes auf `main` → `pages.yml`;
  der Wire-Lauf deployed nach Publish selbst (Bot-Pushes triggern nach
  GitHub-Regel keine Workflows — `pages.yml` springt für den Bot-Push
  nicht an). Der `wire.yml` hat dafür **zwei Jobs**: `wire` (Fetch/LLM/
  Publish/Commit) und `deploy` (Pages) — deploy-pages hängt gelegentlich
  an einem Artifact-API-Race (Upload grün, Lookup „Found 0 artifacts“);
  ein Poll-Step wartet auf das Artifact, und falls der Deploy trotzdem
  scheitert, heilt `gh run rerun <id> --failed` **nur den deploy-Job**
  nach — ohne erneuten Wire-/LLM-Lauf. Der deploy-Job checkt **`ref: main`**
  aus, nie `github.sha`: bei `workflow_dispatch` ist das die
  Dispatch-Zeit-SHA — also VOR dem Bot-Commit (Déploy baute sonst den
  Alt-Stand, 2026-12-12). Bereits veröffentlichte Slots
  werden idempotent übersprungen.

## Quellen pflegen (sources.yaml)

- Schema: `{ name, feed, categories, weight? }` (zod-validiert); `feed`
  muss `https://` sein. Categories: `bitcoin`, `macro`, `ai`, `security`.
- Gewichts-Default: bitcoin/ai/security → 3, macro → 2, sonst → 1;
  `weight: 1` = bewusst herabgestuft (z. B. DE-Duplikat-Feeds).
- **Vor dem Aufnehmen testen**: `curl -sS -o /dev/null -w "%{http_code}\n" -L <url>`
  — viele große Publisher blocken Datacenter-IPs (Cloudflare 403 / 429).
  Solche Fälle werden als **dokumentierte Kommentare im „deaktiviert"-Block**
  geführt (mit Grund), nicht gelöscht. Aktive Quellen mit bekanntem Block
  (z. B. CoinDesk, 429) bleiben eingetragen und kommentiert — sie
  aktivieren sich automatisch, sobald erreichbar.
- **VPS-Feed-Cache:** Feeds, die Runner/Datacenter-IPs aussperren, können über den
  Pull-Cache auf `feeds.newsdesk.dennisreimann.de` wiedereingebunden werden
  (`vps/README.md`: Cron holt Feed → statisches XML, Caddy serviert
  `/feeds/<name>.xml`). Neuer geblockter Feed: `FEEDS`-Map im
  Cache-Skript erweitern, URL in `sources.yaml` auf die Cache-URL stellen.
- **ACHTUNG:** `pipeline/sources.test.ts` assertiert die **exakte Anzahl**
  aktiver Quellen (`expect(s.length).toBe(N)`) — beim Hinzufügen/Entfernen
  mitziehen.
- Generalistische DE-Feeds (Nachrichten-Mix statt Fach-Feed) gehören zusätzlich
  in `THEMED_SOURCES` in `pipeline/themes.ts`, sonst Grundrauschen im Wire.

## Tests & Fixtures

- Alle Tests laufen deterministisch und offline: `now`, `fetchImpl`,
  `callLlmFn` werden injiziert; Feed-/API-Fixtures in `pipeline/fixtures/`.
  Kein echter Netz- oder LLM-Call im Testlauf.
- `node scripts/*.test.mjs`-Tests für die Build-Helper laufen auch über vitest.

## Content-Verzeichnisse

- `content/` ist **Pipeline-Ausgabe** (wird vom nächsten Wire-Lauf
  überschrieben) — nicht händisch redigieren, außer als bewussten
  Content-Patch mit eigenem `content:`-Commit (siehe Git-Historie).
- `data/raw/` = Rohdaten-JSON pro Tag; `data/gh-announced.json` =
  Release-Dedupe-State.
- `rates-calendar.yaml` = EZB/FED-Zinswerte + nächste Entscheidungstermine
  für das Werteband der Marktzeile.
