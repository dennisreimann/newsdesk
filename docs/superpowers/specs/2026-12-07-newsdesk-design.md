# newsdesk — Deutschsprachige Citadel-Wire-Edition (Designdokument)

Stand: 2026-12-07 · Projekt: `/home/d11n/Sources/projekte/newsdesk`

## Intent & Warum

Eine vollautomatische, deutschsprachige Nachrichten-Wire nach dem Vorbild von
citadelwire.com: kuratierte, hochsignale Meldungen aus internationalen Quellen,
auf Deutsch redigiert, mit Bitcoin-/Makro-Schwerpunkt und zusätzlich starker
Gewichtung von KI-Themen (Modell-Frontier, Regulierung, Industrieökonomie).
Kein Mainstream-Nachrichtenportal, sondern ein komprimierter Ticker mit
Digest-Charakter. Die „Redaktion" ist Prompt- und Quellen-Optimierung;
der Betrieb muss ohne manuelle Eingriffe laufen.

**Name:** NewsDesk · **Domain:** newsdesk.dennisreimann.de

## Ziele

- **MAIN WIRE** im 4-Stunden-Turnus: 06, 10, 14, 18, 22 Uhr Ortszeit (DE).
  Digest-Post mit Marktzeile + komprimierten Meldungen
  (Titel + 2–3 Sätze, mit Quellenangabe), wie beim Original.
- **Briefings** in die Turnus-Läufe integriert: 06:00 = Morning-Brief,
  18:00 = Evening-Brief (ausführlicher, Overnight-/Tagesrückblick),
  Weekly am Sonntag um 06:00 (ersetzt den Morning-Brief). Kein
  Editor-/Kommentar-Wire.
- Alles auf Deutsch, Quellen international; Bitcoin-, Makro- und
  KI-Themen priorisiert, Mainstream gefiltert und mit Einordnung.
- Marktzeile pro Ausgabe: BTC, Gold, Öl, EUR/USD, DAX, US-10Y, Blockhöhe.
  (10Y-Bund-Zins: Backlog, keine freie verlässliche Quelle verifiziert.
  Minimum: BTC + 2 weitere Quotes; Ausfälle einzelner Quotes fallen auf
  verifizierte Fallback-Quellen zurück, DAX ist best effort.)
- RSS (All + Briefings), JSON-Feed, PWA-Manifest — wie das Original.
- Vollautomatik auf GitHub Actions; LLM-Zusammenfassung über OpenCode-Inferenz
  (OpenAI-kompatible Endpunkte, Console-API-Key als Repo-Secret).

## Non-Ziele / Anti-Ziele

- Kein EDITOR WIRE, kein LLM-Kommentar, keine Anlageempfehlungen.
- Keine Übersetzungsmaschinen-Ästhetik: Digests sollen als eigenständige
  deutsche Redaktionsleistung wirken, nicht als Übersetzungsfeed.
- Kein Login, keine Nutzerdaten, keine Kommentare.
- Keine serverseitige Laufzeit: alles statisch, nur Build + Deploy.

## Anti-Ziele (Fehlschlag-Kriterien)

- Halluzinierte Meldungen oder Quellen ohne Links → harte Ablehnung im Build.
- Wire-Ausfälle ohne Alarmierung.
- Rechtswidriger Betrieb (fehlendes Impressum/Datenschutz in DE).

## Constraints

- Hosting/Runner: GitHub Actions + GitHub Pages (Free-Tier).
- LLM: OpenCode-Subscription (Go), Endpunkte `https://opencode.ai/inference/go/v1/...`,
  Key als GitHub-Secret. Fallback-Modell konfigurierbar.
- Marktdaten nur aus frei zugänglichen APIs (keine Keys, keine Scrapes mit ToS-Risiko).
- deutsche Rechtslage: Impressumspflicht, Datenschutzerklärung,
  klarer „keine Anlageberatung"-Hinweis; Kennzeichnung der KI-Erstellung.

## Approaches (abgewogen)

1. **A — Vollstatik (Astro + Pages):** SEO-ideal, geringster Aufwand, aber
   Startseite ohne Live-Ticker-Gefühl. Verworfen als alleinige Lösung.
2. **B — SPA (Vite + React):** Original-Nähe, aber Archiv/SEO schlecht.
3. **Hybrid A+B (gewählt):** React/Vite für alles; Startseite als SPA
   (liest `latest.json`), ältere Ausgaben als statisch vorgebaute Post-Seiten.
   Feeds + Manifest aus demselben Build. Deployment: GitHub Pages.

## Architektur (Hybrid)

```
Quellen (RSS/Atom/JSON)          Marktdaten
        │                             │
        ▼                             ▼
 [1] fetch ──► raw store (JSON, git)  [2] market: Hyperliquid, CoinGecko, Kraken,
        │                             gold-api, FRED, Yahoo (Fallback),
        │                             Frankfurter, mempool, blockstream
 [3] score: Dedupe (Cluster),
     Bitcoin/Makro-Gewichtung, Mindestbestätigung
        ▼
 [4] compose: LLM schreibt deutschen Digest
     (strenges JSON-Schema, jede Meldung mit Quellen-URLs)
        ▼
 [5] validate: Quellen-Links vorhanden, Sprache, Schema,
     Marktzeile-Minimum (BTC + 2 weitere Quotes); sonst Fail (kein Deploy)
        ▼
 [6] publish: Content-Dateien ins Repo (Archiv = Git-Historie)
        ▼
 [7] build: Vite → SPA-Startseite + statische Post-Seiten,
     /feed.xml, /feed/briefings.xml, /feed.json, manifest
        ▼
 GitHub Pages
```

- **Runner:** GitHub Actions. Workflow läuft stündlich (`0 * * * *` UTC); ein
  Guard-Step berechnet CET/CEST und veröffentlicht nur bei Ortszeit
  6/10/14/18/22 (sonntags 06:00 Weekly statt Morning-Brief) — DST-stabil.
  Aktionen selbst-heilend: Fehlversuche retried, `workflow_dispatch` für
  manuelle Tests. Alarmierung: die GitHub-Actions-Failure-Benachrichtigung
  (E-Mail an den Repo-Owner) gilt als Alarm bei Wire-Ausfällen.
- **Rohdaten als JSON:** `data/raw/<YYYY-MM-DD>.json` (gefetchte Meldungen mit
  Quell-Metadaten) wird als JSON ins Repo committed → diffbare Historie,
  auditierte Pipeline-Zwischenschritte, kein CMS nötig. Die redigierten
  Ausgaben liegen analog als Markdown/JSON unter `content/`.
- **Sprachpipeline:** LLM-Prompt mit festem Format (Titelzeile, Marktzeile,
  Bullet-Meldungen mit „Quellen: …"), temperiert niedrig, JSON-Ausgabe erzzwungen.
- **Quellenliste:** `sources.yaml` (Name, Feed-URL, Kategorie, Gewichtung).
  Starter-Set (Feed-Erreichbarkeit am 2026-12-07 live verifiziert): CNBC,
  WSJ, MarketWatch, The Block, Bitcoin Magazine, Blockworks, Cointelegraph
  (gefiltert); AI-Spur: Ars Technica, The Verge, TechCrunch, Hacker News
  (Frontpage-RSS). Reuters, AP und CoinDesk haben keine abrufbaren Feeds
  mehr (eingestellt bzw. Datacenter-Block) und bleiben als dokumentierte,
  deaktivierte Einträge im Repo. Nostr-Primal-Wires: später. Erweiterbar.
- **Dedupe/Scoring:** Cluster nach Titelähnlichkeit + Zeitfenster;
  bevorzugt Meldungen mit ≥2 unabhängigen Quellen („bestätigt").
  Gewichtung: Bitcoin und KI erhalten die höchste Kategorie-Priorität,
  Makro dahinter, Rest als Filter-Grundrauschen.
- **Startseite (SPA):** Live-Wire (neueste Ausgabe + letzte N Ausgaben),
  Marktzeile oben, Dark/Light-Toggle, Wire-Filter (Main/Briefings).
- **Archiv:** `/posts/<YYYY-MM-DD>-<hhmmss>/` je Ausgabe, statisch,
  Monats-/Tagelisten.
- **PWA + Feeds** wie Original (RSS all, RSS briefings, JSON Feed, manifest).

## Was dem Builder überlassen bleibt

- Konkrete Bibliothekswahl (Vite-Plugins, Feed-Builder, i18n-Negligibles).
- Prompt-Feinschliff (Startversion liegt im Repo unter `prompts/`,
  iterativ optimierbar — das ist die künftige „Redaktion").
- CSS/Design-Details (dunkles Default wie Original, heller Modus möglich).
- Exakte Cluster-Heuristik (Start: normalized-title-trigram + Jaccard).

## Offene Punkte

- Ob Twitter-/Nostr-Mirror der Ausgaben gewünscht ist (später ergänzbar,
  nicht Teil des Startumfangs).
