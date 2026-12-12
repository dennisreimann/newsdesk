# NewsDesk

Vollautomatische, deutschsprachige Nachrichten-Wire mit Bitcoin-, Makro- und
KI-Schwerpunkt: **newsdesk.dennisreimann.de**

NewsDesk imitiert den Telegramm-Stil einer klassischen Wire-Ausgabe: Die
Pipeline holt stündlich Quellen-Feeds und Marktdaten, clustert und gewichtet
Meldungen, lässt die OpenCode-Inferenz die deutschen Digests schreiben,
validiert sie hart (jede Meldung mit Quellen-URL, Marktzeile-Minimum BTC + 2
weitere Quotes, Deutsch-Heuristik) und veröffentlicht sie als Content-Dateien
in dieses Repo. Ein Vite/React-Build erzeugt daraus die Startseite (SPA),
statische Post-Seiten, Archiv, Feeds und PWA-Manifest für GitHub Pages.

## Aufbau

```
sources.yaml            Quellen-Feeds (Name, URL, Kategorie, Gewichtung)
prompts/*.md            Redaktions-Prompts je Wire-Typ (die „Redaktion“)
pipeline/               TypeScript-Pipeline (fetch, cluster, market, llm,
                        compose, validate, publish, schedule, run, cli)
shared/types.ts         zod-Schemas + Typen
data/raw/               Rohdaten als JSON (14 Tage Retention)
content/                Ausgaben (posts/*.json + *.md, wire/index.json,
                        wire/latest.json)
site/                   Vite + React SPA
.github/workflows/      Stundenlicher Wire-Workflow + Pages-Deploy
```

Wire-Typen: `main` (10/14/22 Uhr), `morning` (06:00, Sonntags durch `weekly`
ersetzt), `evening` (18:00), `weekly` (Sonntag 06:00, Wochenrückblick).

## Betrieb

### Einrichtung

1. Repo auf GitHub anlegen und pushen.
2. LLM-Authentifizierung: Der Workflow tauscht das GitHub-OIDC-Token
   (Audience `https://opencode.ai/console`) gegen ein kurzlebiges
   `OPENCODE_API_KEY` (Token-Exchange gegen die OpenCode-Console).
   Secret `OPENCODE_CLIENT_ID` setzen (die OpenCode-Credential-ID `sk_…`,
   nicht der Key selbst).
   Optional: Variablen `NEWSDESK_LLM_BASE_URL` (Default:
   `https://opencode.ai/inference/go/v1`) und `NEWSDESK_LLM_MODEL`
   (Default: `glm-5.3-flash`).
3. GitHub Pages: Source „GitHub Actions“ wählen und Custom Domain
   `newsdesk.dennisreimann.de` aktivieren (CNAME-Datei liegt im Repo).
4. Workflow tickt alle 30 Minuten (`cron '3,33 * * * *'`) und veröffentlicht
   nur zu den Ortszeit-Slots 6/10/14/18/22 Uhr (CEST/CET-stabil). Die Minuten
   3/33 liegen abseits der Lastspitzen :00/:30, unter denen GitHub Crons
   verzögert oder komplett verwirft; der zweite Tick pro Slot-Stunde sichert
   gedroppte Crons ab (bereits veröffentlichte Slots werden idempotent
   übersprungen). Manuelle Läufe über `workflow_dispatch` (Actions-Tab →
   „Wire“ → Run workflow) — mit **Force**-Option wird der zuletzt fällige
   Slot nachgeholt bzw. erneut veröffentlicht (Recovery, wenn ein Slot
   komplett gedroppt wurde).
5. **Genau ein Deploy pro Änderung:** Menschliche Pushes auf `main` bauen und
   deployen die Seite über den `Pages`-Workflow; der Wire-Lauf deployt nach
   dem Publish selbst (Pushes mit `GITHUB_TOKEN` triggern nach GitHub-Regel
   keine weiteren Workflows — `pages.yml` springt für den Bot-Push nicht
   an). Der `Wire`-Workflow startet nur per Cron/Dispatch — redaktionelle
   Änderungen stören den Takt nicht. Scheitert der Wire-Deploy am bekannten
   Artifact-API-Race („Found 0 artifacts“), genügt
   `gh run rerun <run-id> --failed` — das wiederholt nur den `deploy`-Job,
   nicht den Wire-Lauf.

### Alarmierung

Wire-Ausfälle melden sich über die GitHub-Actions-Failure-Benachrichtigungen
(E-Mail an den Repo-Owner, standardmäßig aktiv). Zusätzlich sendet der
Run-Fehler in den Actions-Logs die Ursache mit.

### Externer Trigger (wenn GitHub-Schedule stumm bleibt)

Beobachtet: Auf frisch angelegten Repos liefert GitHub Schedule-Events teils
erst nach einem Tag — oder gar nicht. Fallback: `scripts/trigger-wire.sh`
löst den Wire-Workflow über die Dispatch-API aus und verhält sich exakt wie
der Cron (Slot-Guard, idempotent, „already-published“-Überspringung), darf
also bedenkenlos im 30-Minuten-Takt laufen. Token: Fine-grained PAT (nur
dieses Repo, Berechtigung „Actions: write“), z. B. in
`~/.config/newsdesk/trigger-token` — oder ohne eigenes PAT einfach mit `gh`
angemeldet sein (Script nutzt dann `gh auth token`).

Lokaler Cron (gleicher Takt wie der GitHub-Cron):

```cron
0 * * * *  /pfad/zu/newsdesk/scripts/trigger-wire.sh >> ~/.newsdesk-trigger.log 2>&1
```

Ohne eigenen Rechner: ein Webscheduler wie cron-job.org mit Methode POST,
URL `https://api.github.com/repos/dennisreimann/newsdesk/actions/workflows/wire.yml/dispatches`,
Headern `Authorization: Bearer <PAT>`, `Accept: application/vnd.github+json`,
`Content-Type: application/json`, Body `{"ref":"main","inputs":{"force":"false"}}`
— alle 30 Minuten.

### Lokal

```bash
npm ci
npm test
npm run build
```

Ein deterministischer Trockenlauf des Guards:

```bash
npx tsx pipeline/cli.ts guard --at 2026-12-07T21:00:00Z   # exit 0 (Slot 22)
npx tsx pipeline/cli.ts guard --at 2026-12-07T20:00:00Z   # exit 1 (kein Slot)
```

Einen verpassten Slot nachholen bzw. erneut veröffentlichen — echter Lauf
mit Fetch und LLM, überschreibt die bestehende Ausgabe des Slots:

```bash
npx tsx pipeline/cli.ts run --force
```

Vollständiger Wire-Lauf (erfordert `OPENCODE_API_KEY` in der Umgebung):

```bash
npx tsx pipeline/cli.ts run
```

## Redaktion

- **Prompts:** `prompts/base.md` — Redaktionsregeln und JSON-Schema; die
  Typ-spezifischen Zusätze (Umfang, Rückblick-Abschnitt) stehen in
  `pipeline/compose-wire.ts` unter `TYPE_EXTRAS`.
- **Quellen:** `sources.yaml` — Feed-URLs mit Kategorie (`bitcoin`, `macro`,
  `ai`, `security`) und optionaler Gewichtung (Default: bitcoin/ai→3, macro→2, sonst→1).
  Deaktivierte Quellen werden als dokumentierte Kommentare geführt
  (Reuters, AP, Nostr-Primal). CoinDesk bleibt als aktiver Eintrag geführt,
  wird aber derzeit geblockt (Vercel-Checkpoint → 429) übersprungen.
  Geblockte Feeds können über den VPS-Feed-Cache
  (feeds.newsdesk.dennisreimann.de, siehe `vps/README.md`) wieder aktiviert
  werden — BleepingComputer läuft so seit 2026-12.
- **GitHub-Releases:** `gh-repos.yaml` — Liste von Bitcoin-Infrastruktur-Repos
  (Core, LND, Electrum, BTCPay Server, Mempool u. a.). Bei jedem Lauf checkt
  die Pipeline die Release-Listen (GitHub-API, authentifiziert via
  `NEWSDESK_GH_TOKEN` = Workflow-`github.token`; ohne Auth würden die sich
  das 60-Req/h-Kontingent der geteilten Runner-IP teilen → 403). Repos ohne Releases
  fallen auf Tags zurück (z. B. GrapheneOS). Neue Releases/Tags der letzten
  3 Tage werden als **eine Batch-Meldung „Code-Updates“** pro Ausgabe
  angekündigt (Dedupe über `data/gh-announced.json`).
- **Doppelungen:** Meldungen der letzten **3 Ausgaben** werden gegen neue
  Cluster gefiltert (`content/wire/published-titles.json`, Titelsimilarity
  ≥ 0.28) — dieselbe Story erscheint nicht mehr in aufeinanderfolgenden
  Ausgaben.

## Wartung

- **Aufbewahrung:** Alles bleibt unbegrenzt erhalten — `data/raw/` wird nicht
  geprünt, der Wire-Index (`content/wire/index.json`) umfasst alle Ausgaben,
  die Markt-Historie (`content/wire/market-history.json`) wächst unbeschränkt
  (Chart-Basis).
- **Startseite:** zeigt die Ausgaben der letzten 5 Tage, danach verlinkt sie
  ins **Archiv** (`/posts/`): Monatsübersicht, je Monat eine eigene Seite mit
  Wochen-Trennern und Vor-/Zurück-Navigation.
- **Marktzeile:** Fallback-Ketten pro Quote (BTC: Hyperliquid → CoinGecko →
  Kraken; Gold: gold-api → Yahoo; Öl/US-10Y/S&P 500: FRED → Yahoo; DAX: nur
  Yahoo). Unterschreitet die Zeile BTC + 2 weitere Quotes, failt der Lauf
  hart (kein Publish).
- **Datenschutzerklärung:** unter `/#/datenschutz`.
