#!/usr/bin/env bash
# STAR STUDIO watchdog. Checks /api/health, heals once if unhealthy, exits non-zero if still bad.
# Usage: scripts/watch.sh [base-url]    WATCHDOG_TOKEN (optional) enables the heal step.
set -u
BASE="${1:-${WATCHDOG_URL:-https://minion-me.vercel.app}}"
get() { curl -sS -m 25 -o /tmp/health.json -w '%{http_code}' ${2:+-H "Authorization: Bearer $2"} "$BASE/api/health$1" 2>/dev/null || echo 000; }
code=$(get "")
status=$(python3 -c 'import json;print(json.load(open("/tmp/health.json")).get("status","?"))' 2>/dev/null || echo unreachable)
problems=$(python3 -c 'import json;print(",".join(json.load(open("/tmp/health.json")).get("problems",[])))' 2>/dev/null || echo "")
echo "$(date -u +%FT%TZ) http=$code status=$status problems=${problems:-none}"
if [ "$status" = "ok" ]; then exit 0; fi
# event_paused alone is a deliberate admin choice: warn, never override.
if [ "$problems" = "event_paused" ]; then echo "::warning::Event is paused"; exit 0; fi
if [ -n "${WATCHDOG_TOKEN:-}" ]; then
  echo "Trying heal..."; code=$(get "?heal=1" "$WATCHDOG_TOKEN"); sleep 20
  code=$(get ""); status=$(python3 -c 'import json;print(json.load(open("/tmp/health.json")).get("status","?"))' 2>/dev/null || echo unreachable)
  echo "after heal: http=$code status=$status"
  [ "$status" = "ok" ] && exit 0
fi
echo "::error::STAR STUDIO unhealthy: status=$status problems=$problems"; exit 1
