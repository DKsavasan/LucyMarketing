#!/usr/bin/env bash
# Says whether Lucy is online and how each part is doing. Changes nothing.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=lib.sh
source ./lib.sh

WRONG=""
if runs live; then say "Lucy is switched on from this Mac"; else say "Lucy is switched off. Start it with deploy/live.sh"; fi
for part in web jobs memory judge tunnel; do
  if ! runs "$part"; then word="not running"; WRONG="$WRONG $part"
  elif healthy "$part"; then word="running"
  else word="running, but not answering"; WRONG="$WRONG $part"; fi
  printf '  %-20s %s\n' "$(label "$part")" "$word"
done
say ""
CODE="$(public_code /signin)"
case "$CODE" in
  200) say "$APP_URL is open to visitors" ;;
  "") say "$APP_URL is not set up yet, or this Mac has no internet connection" ;;
  530|502|503|504) say "$APP_URL is closed: visitors see a Cloudflare error page ($CODE)" ;;
  *) say "$APP_URL answers $CODE, which is not Lucy's sign-in page" ;;
esac
if [ "$CODE" = 200 ]; then
  for path in /api/inngest /api/health; do
    seen="$(public_code "$path")"; [ "$seen" = 404 ] || { say "WARNING: $APP_URL$path answers $seen from outside. It has to be 404. Run deploy/offline.sh"; WRONG="$WRONG tunnel"; }
  done
fi
if runs live; then for part in $WRONG; do
  [ -s "$LOGS/$part.log" ] || continue
  say ""; say "Last lines of the $(label "$part") (deploy/.data/logs/$part.log):"; tail -5 "$LOGS/$part.log" | cut -c1-200 | sed 's/^/  /'
done; fi
