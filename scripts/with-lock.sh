#!/usr/bin/env bash
# Runs one install at a time when several jobs work in the repo: scripts/with-lock.sh pnpm install
set -euo pipefail
LOCK="${TMPDIR:-/tmp}/marketone-install.lock"
for _ in $(seq 1 600); do if mkdir "$LOCK" 2>/dev/null; then trap 'rmdir "$LOCK"' EXIT; "$@"; exit $?; fi; sleep 1; done
echo "Could not get the install lock ($LOCK)" >&2; exit 1
