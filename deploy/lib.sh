#!/usr/bin/env bash
# Shared by the scripts in this folder. Sourcing it changes nothing.
# shellcheck disable=SC2034
DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$DEPLOY")"

# The only tunnel and the only address these scripts may ever create. Nothing else on the account is theirs.
readonly TUNNEL_NAME="lucy-ads" APP_HOST="app.heylucy.app" ZONE="heylucy.app"
readonly APP_URL="https://app.heylucy.app"
# This Supabase project runs another live app
readonly FORBIDDEN_REF="rgnennjfrgrdohzobnts"

# Its own ports, so the development stack (3200, 8790, 8791, 8288, 6666) can run at the same time
readonly WEB_PORT=3300 MEMORY_PORT=8890 JUDGE_PORT=8891 JOBS_PORT=8388 TURING_PORT=6766 METRICS_PORT=20341
readonly JOBS_GATEWAY_PORT=18389 JOBS_GATEWAY_GRPC_PORT=18390 JOBS_EXECUTOR_GRPC_PORT=18391
readonly ALL_PORTS="$WEB_PORT $MEMORY_PORT $JUDGE_PORT $JOBS_PORT $TURING_PORT $METRICS_PORT $JOBS_GATEWAY_PORT $JOBS_GATEWAY_GRPC_PORT $JOBS_EXECUTOR_GRPC_PORT"
readonly PARTS="memory judge jobs web tunnel awake"
readonly NEXT_DIR=".next-live"

DATA="$DEPLOY/.data"; RUN="$DATA/run"; LOGS="$DATA/logs"
CF_HOME="$HOME/.cloudflared"; TUNNEL_FILE="$DEPLOY/tunnel.yml"; TUNNEL_ID_FILE="$DATA/tunnel-id"

say() { printf '%s\n' "$*"; }
stop_with() { printf '\n%s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || stop_with "$2"; }

# ── Settings ─────────────────────────────────────────────────

# Loads .env through scripts/env.sh and nothing else: a value left over in this terminal must not win over the file.
load_settings() {
  local name
  [ -f "$REPO/.env" ] || stop_with "There is no .env file in $REPO. Copy .env.example to .env and fill it in."
  for name in $(sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' "$REPO/.env.example") ALLOWED_EMAILS; do unset "$name"; done
  export USE_HOSTED_SUPABASE=1
  # A blank address would make env.sh fall back to the local database. The checks below refuse that.
  # shellcheck source=../scripts/env.sh
  source "$REPO/scripts/env.sh" || exit 1
}

is_set() { [ -n "$(printenv "$1" || true)" ]; }

# The project's short name from https://<name>.supabase.co. Empty for anything else, the local database included
ref_of_url() { if [[ "$1" =~ ^https://([a-z0-9]{20})\.supabase\.co/?$ ]]; then printf '%s' "${BASH_REMATCH[1]}"; fi; }
# The same from a connection string, for the pooler (user postgres.<name>) and the direct address (db.<name>.supabase.co)
ref_of_db_url() {
  if [[ "$1" =~ ^postgres(ql)?://postgres\.([a-z0-9]{20}):.*@[a-z0-9.-]+\.pooler\.supabase\.com:[0-9]+/ ]]; then printf '%s' "${BASH_REMATCH[2]}"
  elif [[ "$1" =~ ^postgres(ql)?://postgres:.*@db\.([a-z0-9]{20})\.supabase\.co:[0-9]+/ ]]; then printf '%s' "${BASH_REMATCH[2]}"; fi
}

# Says who a Supabase key is for, never the key itself: "anon <project>", "service_role <project>" or "unknown"
key_kind() {
  case "$1" in
    sb_publishable_*) printf 'anon' ;;
    sb_secret_*) printf 'service_role' ;;
    *) KEY="$1" node -e 'try { const c = JSON.parse(Buffer.from(process.env.KEY.split(".")[1], "base64url")); console.log(c.role ?? "unknown", c.ref ?? ""); } catch { console.log("unknown"); }' ;;
  esac
}

# Checks the three Supabase settings belong together and to a project of Lucy's own. Prints each problem; returns 1 when there is one.
check_supabase_settings() {
  local bad=0 ref anon service
  for name in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY; do
    is_set "$name" || { say "  $name is empty in .env"; bad=1; }
  done
  [ "$bad" = 0 ] || return 1
  case "$NEXT_PUBLIC_SUPABASE_URL" in *"$FORBIDDEN_REF"*) say "  NEXT_PUBLIC_SUPABASE_URL points at a project that belongs to another app"; return 1 ;; esac
  ref="$(ref_of_url "$NEXT_PUBLIC_SUPABASE_URL")"
  if [ -z "$ref" ]; then
    case "$NEXT_PUBLIC_SUPABASE_URL" in
      http://127.0.0.1*|http://localhost*)
        say "  NEXT_PUBLIC_SUPABASE_URL is empty in .env, or is the database on this Mac. That is not a hosted project."
        say "  The database on this Mac uses keys that anyone can look up, so it must never be used for the public address" ;;
      *) say "  NEXT_PUBLIC_SUPABASE_URL is not a hosted project. It has to look like https://<project>.supabase.co" ;;
    esac
    return 1
  fi
  anon="$(key_kind "$NEXT_PUBLIC_SUPABASE_ANON_KEY")"; service="$(key_kind "$SUPABASE_SERVICE_ROLE_KEY")"
  case "$anon" in
    anon|"anon $ref") ;;
    service_role*) say "  NEXT_PUBLIC_SUPABASE_ANON_KEY holds the secret key. Every visitor would receive it. Put the public one there"; bad=1 ;;
    *) say "  NEXT_PUBLIC_SUPABASE_ANON_KEY is not the public key of project $ref"; bad=1 ;;
  esac
  case "$service" in
    service_role|"service_role $ref") ;;
    *) say "  SUPABASE_SERVICE_ROLE_KEY is not the secret key of project $ref"; bad=1 ;;
  esac
  return "$bad"
}

# GET with a Supabase key. The key goes in through stdin, so it never shows in the list of running programs
supabase_get() {
  local key="$1" path="$2"
  { printf 'header = "apikey: %s"\n' "$key"
    case "$key" in sb_*) ;; *) printf 'header = "Authorization: Bearer %s"\n' "$key" ;; esac
  } | curl -sS -f -m 20 -K - "${NEXT_PUBLIC_SUPABASE_URL%/}$path"
}

# One fingerprint for everything push-database.sh sends
database_files_hash() { (cd "$REPO" && cat supabase/migrations/*.sql supabase/seeds/*.sql) | shasum -a 256 | cut -c1-64; }

# ── Tunnel ───────────────────────────────────────────────────

# cloudflared with a clean environment: it gets none of Lucy's keys, and no TUNNEL_ variable can change what a command does
cloudflared_clean() { env -i HOME="$HOME" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" cloudflared "$@"; }

# public-api.txt as one pattern: dots are literal, [id] is one part of an address
public_api_pattern() { sed -n 's#^\(/api/[^ ]*\) *$#\1#p' "$DEPLOY/public-api.txt" | sed -e 's/\./\\./g' -e 's/\[[^]]*\]/[^\/]+/g' | paste -sd '|' -; }

write_tunnel_file() {
  local id="$1" api text
  [[ "$id" =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || stop_with "That is not a tunnel number: $id"
  api="$(public_api_pattern)"; [ -n "$api" ] || stop_with "deploy/public-api.txt lists no addresses"
  text="$(cat "$DEPLOY/tunnel.template.yml")"
  text="${text//__TUNNEL_ID__/$id}"; text="${text//__CREDENTIALS__/$CF_HOME/$id.json}"; text="${text//__METRICS_PORT__/$METRICS_PORT}"
  text="${text//__WEB_PORT__/$WEB_PORT}"; text="${text//__PUBLIC_API__/$api}"
  printf '%s\n' "$text" > "$TUNNEL_FILE"
}

# What the tunnel would do with an address: the service of the first rule that fits. Works offline
tunnel_answer() { cloudflared_clean tunnel --config "$TUNNEL_FILE" ingress rule "$1" 2>/dev/null | sed -n 's/^[[:space:]]*service: //p'; }

check_tunnel_file() {
  local web="http://127.0.0.1:$WEB_PORT" closed="http_status:404" path hosts
  cloudflared_clean tunnel --config "$TUNNEL_FILE" ingress validate >/dev/null 2>&1 || stop_with "deploy/tunnel.yml is not valid. Run: cloudflared tunnel --config deploy/tunnel.yml ingress validate"
  hosts="$(sed -n 's/^.*hostname: *//p' "$TUNNEL_FILE" | sort -u)"
  [ "$hosts" = "$APP_HOST" ] || stop_with "deploy/tunnel.yml serves an address other than $APP_HOST"
  for path in /api/inngest /api/inngest/ "/api/inngest?fnId=x" /API/INNGEST //api//inngest /api/%69nngest /api/health /x/../api/health //api/health /api/anything-new /api; do
    [ "$(tunnel_answer "$APP_URL$path")" = "$closed" ] || stop_with "deploy/tunnel.yml would let $path through. The tunnel stays closed."
  done
  for path in / /signin /results /api/webhooks/fal /api/media; do
    [ "$(tunnel_answer "$APP_URL$path")" = "$web" ] || stop_with "deploy/tunnel.yml does not pass $path on to the app"
  done
  for path in https://heylucy.app/ https://www.heylucy.app/; do [ "$(tunnel_answer "$path")" = "$closed" ] || stop_with "deploy/tunnel.yml answers for $path"; done
}

# Routes in the app that public-api.txt does not mention, so a new one is never forgotten quietly
unlisted_api_routes() {
  local route
  (cd "$REPO/apps/web/src/app" && find api -name 'route.ts' -o -name 'route.tsx') | sed -e 's#/route\.tsx\{0,1\}$##' -e 's#/([^)]*)##g' -e 's#^#/#' | sort | while IFS= read -r route; do
    grep -qxF -e "$route" -e "closed $route" "$DEPLOY/public-api.txt" || say "$route"
  done
}

# The name server that holds the domain, asked directly: no cache in between, and asking about an unused name leaves no trace in one
name_server() { dig +short +time=5 +tries=2 NS "$ZONE" | sort | head -1; }
ask_dns() { dig +short +time=5 +tries=2 "@$1" "$2" "$3" | grep -v '^;' | sort || true; }

# ── Running parts ────────────────────────────────────────────
# Every part is written down as number|this start-up of the Mac|start time. A number alone is reused by the system,
# so nothing is ever stopped unless all three still fit.

boot_id() { sysctl -n kern.bootsessionuuid; }
started_at() { ps -o lstart= -p "$1" 2>/dev/null || true; }
write_down() { printf '%s|%s|%s\n' "$2" "$(boot_id)" "$(started_at "$2")" > "$RUN/$1"; }

# Prints the number of a part that is still ours, or nothing. With "group", also when only its children are left
number_of() {
  local pid boot at now
  [ -f "$RUN/$1" ] || return 0
  IFS='|' read -r pid boot at < "$RUN/$1" || return 0
  [[ "$pid" =~ ^[0-9]+$ ]] && [ "$pid" -gt 1 ] && [ "$boot" = "$(boot_id)" ] || return 0
  now="$(started_at "$pid")"
  if [ -n "$now" ]; then if [ "$now" = "$at" ]; then printf '%s' "$pid"; fi
  elif [ "${2:-}" = group ] && kill -0 -- "-$pid" 2>/dev/null; then printf '%s' "$pid"; fi
}
runs() { [ -n "$(number_of "$1")" ]; }

# Stops the named parts with everything they started, politely first
stop_parts() {
  local part pid left _
  for part in "$@"; do
    pid="$(number_of "$part" group)"; [ -n "$pid" ] || { rm -f "$RUN/$part"; continue; }
    kill -TERM -- "-$pid" 2>/dev/null || true
  done
  for _ in $(seq 1 40); do
    left=""
    for part in "$@"; do if [ -n "$(number_of "$part" group)" ]; then left=1; fi; done
    [ -n "$left" ] || break
    sleep 0.5
  done
  for part in "$@"; do
    pid="$(number_of "$part" group)"
    if [ -n "$pid" ]; then kill -KILL -- "-$pid" 2>/dev/null || true; fi
    rm -f "$RUN/$part"
  done
}

# ── Health ───────────────────────────────────────────────────

code() { curl -s -m "${2:-5}" -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || true; }
health_url() {
  case "$1" in
    memory) printf 'http://127.0.0.1:%s/health' "$MEMORY_PORT" ;;
    judge) printf 'http://127.0.0.1:%s/health' "$JUDGE_PORT" ;;
    jobs) printf 'http://127.0.0.1:%s/health' "$JOBS_PORT" ;;
    web) printf 'http://127.0.0.1:%s/signin' "$WEB_PORT" ;;
    tunnel) printf 'http://127.0.0.1:%s/ready' "$METRICS_PORT" ;;
  esac
}
# A page that asks for a key or another method is still up
healthy() { local c; c="$(code "$(health_url "$1")")"; [ "${c:-000}" -ge 200 ] && [ "$c" -lt 500 ]; }
label() { case "$1" in memory) printf 'memory service' ;; judge) printf 'Brox test audience' ;; jobs) printf 'background jobs' ;; web) printf 'web app' ;; tunnel) printf 'tunnel' ;; awake) printf 'keep-awake' ;; esac; }

# Asks the public address from outside this Mac's own name cache, which may still remember that it did not exist
public_code() {
  local ns ip
  ns="$(name_server)"; [ -n "$ns" ] || return 0
  ip="$(ask_dns "$ns" "$APP_HOST" A | grep -E '^[0-9.]+$' | head -1 || true)"; [ -n "$ip" ] || return 0
  curl -s -m 20 -o /dev/null -w '%{http_code}' --resolve "$APP_HOST:443:$ip" "$APP_URL$1" 2>/dev/null || true
}
