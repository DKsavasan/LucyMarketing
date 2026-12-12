#!/usr/bin/env bash
[ -f "${TMPDIR:-/tmp}/demo-deadline.txt" ] && cat "${TMPDIR:-/tmp}/demo-deadline.txt"
# Starts the whole local app once, in the background, and waits until it answers. Safe to call from several jobs at a time.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; LOG="${TMPDIR:-/tmp}/marketone-dev.log"; LOCK="${TMPDIR:-/tmp}/marketone-app.lock"
up() { curl -fsS -m 5 -o /dev/null http://localhost:3200/signin 2>/dev/null; }
up && { echo "app is up on http://localhost:3200 (log: $LOG)"; exit 0; }
if mkdir "$LOCK" 2>/dev/null; then
  (cd "$ROOT" && INTEGRATION_DOUBLES="${INTEGRATION_DOUBLES-1}" nohup bash scripts/dev.sh > "$LOG" 2>&1 &) ; sleep 2; rmdir "$LOCK"
fi
for _ in $(seq 1 90); do up && { echo "app is up on http://localhost:3200 (log: $LOG)"; exit 0; }; sleep 2; done
echo "app did not come up; see $LOG" >&2; tail -20 "$LOG" >&2; exit 1
