#!/usr/bin/env bash
# Source this: loads .env, then fills any blank Supabase values from the local stack. Never prints values.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
load_env_file() {
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"; [[ "$line" =~ ^[[:space:]]*# || "$line" != *=* ]] && continue
    local k="${line%%=*}" v="${line#*=}"; k="${k//[[:space:]]/}"; v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
    v="${v%\"}"; v="${v#\"}"; v="${v%\'}"; v="${v#\'}"
    [[ "$k" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] && [ -n "$v" ] && [ -z "$(printenv "$k" || true)" ] && export "$k=$v"
  done < "$1"; return 0
}
[ -f "$ROOT/.env" ] && load_env_file "$ROOT/.env"
# Development and tests always use the local database. Set USE_HOSTED_SUPABASE=1 to use the project in .env.
if [ "${USE_HOSTED_SUPABASE:-}" != "1" ] || [ -z "${NEXT_PUBLIC_SUPABASE_URL:-}" ]; then
  # The CLI also reads .env and stops at any line it dislikes, so it gets a folder that holds only the config.
  sbdir="${TMPDIR:-/tmp}/marketone-sb-$(id -u)"; mkdir -p "$sbdir/supabase" && cp "$ROOT/supabase/config.toml" "$sbdir/supabase/config.toml"
  status="$(cd "$sbdir" && supabase status -o env --workdir "$sbdir" 2>/dev/null || true)"
  get() { printf '%s\n' "$status" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
  export NEXT_PUBLIC_SUPABASE_URL="$(get API_URL)" NEXT_PUBLIC_SUPABASE_ANON_KEY="$(get ANON_KEY)" SUPABASE_SERVICE_ROLE_KEY="$(get SERVICE_ROLE_KEY)"
fi
case "${NEXT_PUBLIC_SUPABASE_URL:-}" in *rgnennjfrgrdohzobnts*) echo "Refusing to run: this Supabase project belongs to another app." >&2; return 1 2>/dev/null || exit 1;; esac
