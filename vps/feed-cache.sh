#!/usr/bin/env bash
# NewsDesk Feed-Cache: holt geblockte Feeds und legt sie als statisches XML ab,
# das Caddy unter https://<vps>/feeds/<name>.xml serviert. Die Pipeline
# (GitHub Actions) zieht sich die gecachten URLs aus sources.yaml.
#
# Design:
# - Nur HTTP 200 UND plausibles RSS/Atom-Markup werden übernommen (Content-Sniff)
#   — Fehlerseiten überschreiben den Cache nie.
# - Atomischer mv: nginx serviert nie halbe Dateien.
# - Bewusst KEIN offener Forward-Proxy: nur feste Dateinamen, kein Pass-Through.
set -u

CACHE_DIR="${NEWSDESK_CACHE_DIR:-/var/www/newsdesk-feeds}"
UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

# name → URL (nur Feeds, die von Datacenter-IPs geblockt werden)
declare -A FEEDS=(
  [bleepingcomputer]="https://www.bleepingcomputer.com/feed/"
)

mkdir -p "$CACHE_DIR"
rc=0
for name in "${!FEEDS[@]}"; do
  url="${FEEDS[$name]}"
  tmp="$(mktemp)"
  code="$(curl -sS -L --compressed --max-time 30 -A "$UA" -o "$tmp" -w '%{http_code}' "$url" 2>/dev/null || echo 000)"
  if [ "$code" = "200" ] && head -c 200 "$tmp" | grep -qiE '<\?xml|<rss|<feed'; then
    chmod 644 "$tmp"
    mv "$tmp" "$CACHE_DIR/$name.xml"
    echo "$(date '+%F %T') $name: OK"
  else
    rm -f "$tmp"
    echo "$(date '+%F %T') $name: FEHLER (HTTP $code) — bestehender Cache bleibt stehen"
    rc=1
  fi
  sleep 2
done
exit "$rc"
