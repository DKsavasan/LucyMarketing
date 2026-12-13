#!/usr/bin/env bash
# Restarts the local app on port 3200 at a quiet moment. The dev server sometimes keeps old background jobs after a save; this loads them again.
# Only stops the copy that scripts/dev.sh started, never the live site. Safe to call from several places: the second call waits for the first.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; LOCK="${TMPDIR:-/tmp}/marketone-restart.lock"; DB=supabase_db_marketone
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then rmdir "$LOCK"; mkdir "$LOCK" || exit 1
  else while [ -d "$LOCK" ]; do sleep 2; done; exec bash "$ROOT/scripts/ensure-app.sh"; fi
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
busy() { docker exec "$DB" psql -U postgres -At -c "select count(*) from campaigns where status in ('generating','planning','publishing') and updated_at > now() - interval '3 minutes'" 2>/dev/null || echo 0; }
for _ in $(seq 1 75); do [ "$(busy)" = 0 ] && break; sleep 4; done

# The script that started the server is above it in the process tree
pid="$(lsof -nP -iTCP:3200 -sTCP:LISTEN -t 2>/dev/null | head -1)"; top=""
while [ -n "$pid" ] && [ "$pid" -gt 1 ]; do [ "$(ps -o command= -p "$pid")" = "bash scripts/dev.sh" ] && { top="$pid"; break; }; pid="$(ps -o ppid= -p "$pid" | tr -d ' ')"; done
if [ -n "$top" ]; then
  kill -TERM "$top"
  for _ in $(seq 1 40); do kill -0 "$top" 2>/dev/null || break; sleep 0.5; done
elif lsof -nP -iTCP:3200 -sTCP:LISTEN -t >/dev/null 2>&1; then echo "Something else runs on port 3200, so nothing was stopped" >&2; exit 1; fi
bash "$ROOT/scripts/ensure-app.sh" || exit 1
for _ in $(seq 1 30); do jobs="$(curl -s -m 20 http://localhost:3200/api/inngest | sed -n 's/.*"function_count":\([0-9]*\).*/\1/p')"; [ -n "$jobs" ] && break; sleep 2; done
echo "background jobs loaded: ${jobs:-none, look at the log}"
