#!/usr/bin/env bash
# Starts TuringDB and the memory service for local work. Ctrl-C or a TERM signal stops both.
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/../../scripts/env.sh" || exit 1
set -euo pipefail
cd "$HERE"
export TURINGDB_URL="${TURINGDB_URL:-http://127.0.0.1:6666}"
export TURINGDB_PORT="${TURINGDB_PORT:-${TURINGDB_URL##*:}}"
SERVICE_PORT="${MEMORY_SERVICE_PORT:-8790}"
answers() { (exec 4<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

: "${MEMORY_SERVICE_TOKEN:?Set MEMORY_SERVICE_TOKEN}"
# Only the two processes below use this one, so a password made up now is enough.
export TURINGDB_AUTH_TOKEN="${TURINGDB_AUTH_TOKEN:-$(openssl rand -hex 24)}"
if answers "$SERVICE_PORT"; then echo "Port $SERVICE_PORT is in use. The memory service may already be running." >&2; exit 1; fi
if answers "$TURINGDB_PORT"; then echo "Port $TURINGDB_PORT is in use. TuringDB may already be running." >&2; exit 1; fi
uv sync --quiet --frozen

mkdir -p .data
bash turingdb.sh >> .data/turingdb.log 2>&1 & db=$!
service=
stop() {
  trap - EXIT; trap '' TERM INT HUP
  # The service goes first so that a write in progress can finish.
  if [ -n "$service" ]; then kill -TERM "$service" 2>/dev/null || true; wait "$service" 2>/dev/null || true; fi
  kill -TERM "$db" 2>/dev/null || true; wait "$db" 2>/dev/null || true
  echo "Memory service and TuringDB stopped."
}
trap stop EXIT; trap 'exit 0' TERM INT HUP

for _ in $(seq 1 150); do
  answers "$TURINGDB_PORT" && break
  kill -0 "$db" 2>/dev/null || { echo "TuringDB did not start. See $HERE/.data/turingdb.log" >&2; exit 1; }
  sleep 0.2
done
.venv/bin/uvicorn memory_service.app:from_env --factory --host 127.0.0.1 --port "$SERVICE_PORT" --no-access-log & service=$!
# Ends when either process ends.
while kill -0 "$service" 2>/dev/null && kill -0 "$db" 2>/dev/null; do sleep 1; done
exit 1
