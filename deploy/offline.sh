#!/usr/bin/env bash
# Takes Lucy offline: stops what deploy/live.sh started and nothing else. The development stack, other tunnels and heylucy.app are left alone.
# The address app.heylucy.app stays reserved and shows a Cloudflare error page until deploy/live.sh runs again.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=lib.sh
source ./lib.sh

FOUND=""
for part in live $PARTS; do if [ -n "$(number_of "$part" group)" ]; then FOUND=1; fi; done
[ -n "$FOUND" ] || { rm -rf "$RUN"; say "Lucy was not online. Nothing to stop."; exit 0; }

# live.sh stops its own parts in the right order. Anything left after that is stopped here
LIVE="$(number_of live)"
if [ -n "$LIVE" ]; then
  say "Asking the window that runs Lucy to stop"
  kill -TERM "$LIVE" 2>/dev/null || true
  for _ in $(seq 1 90); do runs live || break; sleep 1; done
fi
stop_parts tunnel
# shellcheck disable=SC2086
stop_parts $PARTS
rm -f "$RUN/live"
say "Lucy is offline."
