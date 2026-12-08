#!/usr/bin/env bash
# NewsDesk: externer Workflow-Dispatch — Ersatz-Fahrplan, falls der
# GitHub-Schedule nicht feuert (auf Tag-1/Tag-2-Repos beobachtet).
#
# Löst den Wire-Workflow exakt wie der Cron aus: Der Guard auf GitHub
# entscheidet anhand Europe/Berlin über den Slot (No-op außerhalb),
# bereits veröffentlichte Slots werden idempotent übersprungen. Deshalb
# darf das Script bedenkenlos alle 30 Minuten laufen.
#
#   scripts/trigger-wire.sh            # normaler Lauf (Slot-Guard aktiv)
#   scripts/trigger-wire.sh --force    # zuletzt fälligen Slot nachholen/republishen
#
# Token-Quelle (erste Treffer gewinnt):
#   1. $NEWSDESK_TRIGGER_TOKEN   (Fine-grained PAT, nur dieses Repo, „Actions: write“)
#   2. $GITHUB_TOKEN
#   3. ~/.config/newsdesk/trigger-token  (Datei mit nur dem Token)
#   4. `gh auth token`           (wenn gh installiert und angemeldet ist)
#
# Lokaler Cron (gleicher Takt wie der GitHub-Cron):
#   13,43 * * * *  /pfad/zu/newsdesk/scripts/trigger-wire.sh >> ~/.newsdesk-trigger.log 2>&1
set -euo pipefail

REPO="dennisreimann/newsdesk"
WORKFLOW="wire.yml" # Dateiname in .github/workflows/ dient als Workflow-ID
REF="main"
API="https://api.github.com/repos/$REPO/actions/workflows/$WORKFLOW/dispatches"

force=false
case "${1:-}" in
  --force|-f) force=true ;;
  "") ;;
  *) echo "Usage: $0 [--force]" >&2; exit 2 ;;
esac

token="${NEWSDESK_TRIGGER_TOKEN:-${GITHUB_TOKEN:-}}"
if [ -z "$token" ] && [ -f "$HOME/.config/newsdesk/trigger-token" ]; then
  token=$(tr -d '[:space:]' < "$HOME/.config/newsdesk/trigger-token")
fi
if [ -z "$token" ] && command -v gh >/dev/null 2>&1; then
  token=$(gh auth token 2>/dev/null || true)
fi
if [ -z "$token" ]; then
  echo "Kein Token gefunden. NEWSDESK_TRIGGER_TOKEN/GITHUB_TOKEN setzen," >&2
  echo "~/.config/newsdesk/trigger-token anlegen oder mit gh anmelden." >&2
  exit 1
fi

auth=(-H "Authorization: Bearer $token" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28")

# Dispatch-Inputs müssen Strings sein; force=false = normaler Slot-Guard.
body=$(printf '{"ref":"%s","inputs":{"force":"%s"}}' "$REF" "$force")

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
http_code=$(curl -sS -X POST -o "$tmp" -w '%{http_code}' \
  "${auth[@]}" -H "Content-Type: application/json" -d "$body" "$API")

if [ "$http_code" != "204" ]; then
  echo "Dispatch fehlgeschlagen (HTTP $http_code): $(head -c 400 "$tmp")" >&2
  echo "Hinweis: 401/403 = Token ungültig oder ohne 'Actions: write' auf $REPO." >&2
  exit 1
fi
echo "Dispatch ausgelöst (force=$force) — $(date -u +%FT%TZ)."

# Kurz warten, dann den erzeugten Run melden (reine Info; Dispatch selbst war erfolgreich).
sleep 3
if curl -sS "${auth[@]}" "https://api.github.com/repos/$REPO/actions/workflows/$WORKFLOW/runs?per_page=1" -o "$tmp" 2>/dev/null; then
  grep -m2 -E '"(status|html_url)"' "$tmp" || true
else
  echo "(Run-Status nicht abrufbar — Dispatch war trotzdem erfolgreich.)" >&2
fi
