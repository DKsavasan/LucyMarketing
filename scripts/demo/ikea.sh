#!/usr/bin/env bash
# Prepares the IKEA demo with the real paid services, in the local database only.
# Usage: scripts/demo/ikea.sh <setup|scan|market|range|finish|plan|size|generate>. Each stage can be run again.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export DEMO_OUT="${DEMO_OUT:?Set DEMO_OUT to a folder outside the repo}" DEMO_STAGE="${1:?Name a stage}"
source "$ROOT/scripts/env.sh" >/dev/null
case "${NEXT_PUBLIC_SUPABASE_URL:-}" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "This only runs against the local database." >&2; exit 1;; esac
export INTEGRATION_DOUBLES="${DEMO_DOUBLES:-}"
cd "$ROOT/apps/web" && exec npx vitest run --config "$ROOT/scripts/demo/vitest.config.ts"
