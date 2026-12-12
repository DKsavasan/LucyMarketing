#!/usr/bin/env bash
# Runs TuringDB and, beside it, the watcher that gives back the empty space in its files. Used by run.sh and by the container.
# TuringDB reads commands from stdin and quits when stdin ends, so it gets a pipe that never closes.
set -euo pipefail
cd "$(dirname "$0")"
: "${TURINGDB_AUTH_TOKEN:?Set TURINGDB_AUTH_TOKEN}"
DIR="${TURINGDB_DIR:-$PWD/.data/turing}"; HOST="${TURINGDB_BIND:-127.0.0.1}"; PORT="${TURINGDB_PORT:-6666}"
BIN="${TURINGDB_BIN:-$PWD/.venv/bin}"
mkdir -p "$DIR"
pipe="$(mktemp -u)"; mkfifo "$pipe"; exec 3<>"$pipe"; rm -f "$pipe"

HOME="$(dirname "$DIR")" "$BIN/turingdb" start -i "$HOST" -p "$PORT" -turing-dir "$DIR" -auth-on <&3 & db=$!
"$BIN/python" -m memory_service.sparsify "$DIR" <&3 & sweeper=$!
trap 'kill -TERM "$db" 2>/dev/null' TERM INT HUP
code=0
while kill -0 "$db" 2>/dev/null; do wait "$db" && code=0 || code=$?; done
kill -TERM "$sweeper" 2>/dev/null || true; wait "$sweeper" 2>/dev/null || true
exit "$code"
