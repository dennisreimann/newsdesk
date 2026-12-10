# NewsDesk Feed-Cache (VPS)

Einmal pro Viertelstunde holt dieses Skript Feeds, die GitHub-Runner-
IPs nicht erreichen können (Cloudflare 403 etc.), und legt sie als
statisches XML ab. Die Pipeline liest stattdessen die VPS-URL — die
Quelle ist damit wieder nutzbar. Getestet 2026-12: BleepingComputer
liefert 200 vom VPS; CoinDesk bleibt geblockt (Vercel-Checkpoint, 429
auch vom VPS) und läuft bewusst NICHT über den Cache.

Das Skript wurde lokal gegen beide Pfade verifiziert: Erfolgsfall
schreibt valides RSS in den Cache; im Fehlerfall (HTTP 429) bleibt der
bestehende Cache unangetastet, Exit-Code 1.

## Setup

```bash
# 1. Skript auf den VPS
scp vps/feed-cache.sh vps:/opt/newsdesk-feed-cache/feed-cache.sh
ssh vps 'chmod +x /opt/newsdesk-feed-cache/feed-cache.sh'

# 2. Erster Lauf + Prüfung
ssh vps '/opt/newsdesk-feed-cache/feed-cache.sh && ls -la /var/www/newsdesk-feeds/'

# 3. Cron: alle 15 Minuten
ssh vps '(crontab -l 2>/dev/null; echo "*/15 * * * * /opt/newsdesk-feed-cache/feed-cache.sh >> /var/log/newsdesk-feed-cache.log 2>&1") | crontab -'

# 4. Caddy: Block aus Caddyfile.example in den bestehenden Site-Block
#    der Domain übernehmen, dann validieren und neu laden:
ssh vps 'caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy'
```

## Prüfen (von außen)

```bash
curl -sS -o /dev/null -w "%{http_code} %{content_type}\n" \
     "https://<vps-hostname>/feeds/bleepingcomputer.xml"
```

Erwartet: `200 application/rss+xml`. Erst wenn das steht, wird die
Quelle in `sources.yaml` auf die VPS-URL umgestellt (`bleepingcomputer`,
categories: [security]) und der „deaktiviert"-Kommentar entfernt.

## Betriebshinweise

- Schlägt ein Fetch fehl (nicht-200 oder kein RSS-Markup), bleibt der
  letzte gute Cache stehen — die Quellen werden nie mit Fehlerseiten
  überschrieben.
- Das Skript ist kein offener Proxy: Caddy serviert nur die Dateien im
  Cache-Verzeichnis (kein Directory-Listing, kein Pass-Through).
- Neue geblockte Feeds → `FEEDS`-Map im Skript erweitern; Caddy braucht
  keine Zusatzkonfiguration (file_server serviert, was im Verzeichnis
  liegt), dann hier und in `sources.yaml` dokumentieren.
