#!/usr/bin/env bash
# Puts Lucy online at https://app.heylucy.app from this Mac, and keeps it there until Ctrl-C.
# Only the web app is reachable from outside. The memory service, the Brox test audience and the job server answer on this Mac only.
# It uses its own ports, so the development stack can keep running next to it.
#   deploy/live.sh               check, build when something changed, start everything, open the tunnel
#   deploy/live.sh --check       only the checks; starts nothing
#   deploy/live.sh --keep-build  use the last build even though files changed since
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=lib.sh
source ./lib.sh

CHECK=""; KEEP=""
for arg in "$@"; do case "$arg" in --check) CHECK=1 ;; --keep-build) KEEP=1 ;; *) stop_with "Usage: deploy/live.sh [--check] [--keep-build]" ;; esac; done
WEB="$REPO/apps/web"; BUILD="$WEB/$NEXT_DIR"
WAIT_SECONDS="${LUCY_WAIT_SECONDS:-300}"

# ── Checks, before anything starts ───────────────────────────
need node "Node is not installed."; need uv "uv is not installed. Run: brew install uv"; need cloudflared "cloudflared is not installed. Run: brew install cloudflared"
mkdir -p "$RUN" "$LOGS" "$DATA/turing" "$DATA/jobs"
if runs live; then stop_with "Lucy is already online from another window. See deploy/status.sh, or take it offline with deploy/offline.sh."; fi
for bin in "$REPO/node_modules/.bin/inngest" "$WEB/node_modules/.bin/next" "$REPO/apps/brox-demo-mcp/node_modules/.bin/tsx"; do
  [ -x "$bin" ] || stop_with "Some packages are missing. Run pnpm install in $REPO."
done

load_settings
say "Settings"
BAD=""
check_supabase_settings || BAD=1
case "${LLM_PROVIDER:-anthropic}" in openai) LLM_KEY=OPENAI_API_KEY ;; google) LLM_KEY=GOOGLE_GENERATIVE_AI_API_KEY ;; *) LLM_KEY=ANTHROPIC_API_KEY ;; esac
for name in "$LLM_KEY" ADMIN_EMAILS; do is_set "$name" || { say "  $name is empty in .env"; BAD=1; }; done
case "${INTEGRATION_DOUBLES:-}" in ""|0|false) ;; *) say "  INTEGRATION_DOUBLES has to be empty in .env. With it, visitors would get made-up answers"; BAD=1 ;; esac
[ -z "$BAD" ] || stop_with "Fix these in .env, then run this again. Nothing was started."
for name in FAL_KEY FIRECRAWL_API_KEY PANO_API_KEY; do is_set "$name" || say "  $name is empty, so the parts of Lucy that need it will not work"; done
is_set FIRECRAWL_WEBHOOK_SECRET || say "  FIRECRAWL_WEBHOOK_SECRET is empty, so Lucy asks Firecrawl for news instead of being told, and website scans take a little longer"
REF="$(ref_of_url "$NEXT_PUBLIC_SUPABASE_URL")"

# The database has to be Lucy's, up to date, and closed to strangers
json() { node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { let r; try { r = JSON.parse(s); } catch { return; } for (const k of process.argv[1].split(".")) r = r?.[k]; console.log(r ?? ""); });' "$1"; }
MODE="$(supabase_get "$SUPABASE_SERVICE_ROLE_KEY" '/rest/v1/signup_settings?select=mode' 2>/dev/null | json 0.mode || true)"
[ "$MODE" = invite ] || stop_with "Project $REF $([ -n "$MODE" ] && echo "lets anyone make an account" || echo "has no sign-up rule yet, or does not answer"). Run deploy/push-database.sh first. Nothing was started."
AUTOCONFIRM="$(supabase_get "$NEXT_PUBLIC_SUPABASE_ANON_KEY" /auth/v1/settings 2>/dev/null | json mailer_autoconfirm || true)"
[ "$AUTOCONFIRM" = false ] || stop_with "Project $REF $([ "$AUTOCONFIRM" = true ] && echo "does not confirm email addresses, so a stranger could sign up with yours" || echo "did not answer").
In Supabase open Authentication > Sign In / Providers > Email and turn on Confirm email. Nothing was started."
say "  Project $REF, sign-ups by invite only, email addresses confirmed"
[ "$(cat "$DATA/database-sent" 2>/dev/null || true)" = "$REF $(database_files_hash)" ] || say "  The database files changed since they were last sent. Run deploy/push-database.sh when you can, or new parts of Lucy may not work"

ID="$(cat "$TUNNEL_ID_FILE" 2>/dev/null || true)"
[ -n "$ID" ] && [ -f "$CF_HOME/$ID.json" ] || stop_with "The tunnel is not set up on this Mac yet. Run deploy/tunnel-setup.sh first. Nothing was started."
write_tunnel_file "$ID"; check_tunnel_file
UNLISTED="$(unlisted_api_routes)"
if [ -n "$UNLISTED" ]; then say "  Closed from outside because deploy/public-api.txt does not list them: $(printf '%s' "$UNLISTED" | paste -sd ' ' -)"; fi
say "  Tunnel for $APP_HOST only, background jobs closed"

# Left over from a run that ended without cleaning up, for example after a crash
# shellcheck disable=SC2086
stop_parts $PARTS
for port in $ALL_PORTS; do
  if holder="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR == 2 { print $1 " (number " $2 ")" }')" && [ -n "$holder" ]; then
    stop_with "Port $port is in use by $holder, which this script did not start. Close that program, then run this again. Nothing was started."
  fi
done
say "  Ports are free. The development stack uses others and is left alone"
if pmset -g batt 2>/dev/null | grep -q "Battery Power"; then say "  This Mac runs on battery. Plug it in, and keep the lid open: closing it takes Lucy offline"; fi
if [ -n "$CHECK" ]; then say ""; say "All checks passed. Nothing was started."; exit 0; fi

# ── Everything the parts need to know ────────────────────────
unset INNGEST_EVENT_KEY INNGEST_SIGNING_KEY
export NEXT_PUBLIC_APP_URL="$APP_URL" INNGEST_DEV="http://127.0.0.1:$JOBS_PORT" INTEGRATION_DOUBLES=""
export MEMORY_SERVICE_PORT="$MEMORY_PORT" MEMORY_SERVICE_URL="http://127.0.0.1:$MEMORY_PORT" BROX_MCP_HOST=127.0.0.1 BROX_MCP_PORT="$JUDGE_PORT" BROX_MCP_URL="http://127.0.0.1:$JUDGE_PORT/mcp"
export TURINGDB_URL="http://127.0.0.1:$TURING_PORT" TURINGDB_PORT="$TURING_PORT" TURINGDB_DIR="$DATA/turing" TURINGDB_BIND=127.0.0.1
# All of them start from here, so passwords made up now are enough
MEMORY_SERVICE_TOKEN="$(openssl rand -hex 24)"; BROX_MCP_TOKEN="$(openssl rand -hex 24)"; TURINGDB_AUTH_TOKEN="$(openssl rand -hex 24)"
export MEMORY_SERVICE_TOKEN BROX_MCP_TOKEN TURINGDB_AUTH_TOKEN
# For the web app: requests come through Cloudflare, so cf-connecting-ip is the visitor's real address
export LUCY_TUNNEL=1 NEXT_DIST_DIR="$NEXT_DIR" NEXT_TELEMETRY_DISABLED=1

# ── Build, unless the last one still fits ────────────────────
source_hash() {
  { (cd "$REPO" && find apps/web packages \( -name node_modules -o -name '.next*' -o -name test -o -name e2e -o -name test-results -o -name playwright-report -o -name coverage -o -name dist -o -name .turbo \) -prune -o -type f ! -name '*.tsbuildinfo' ! -name next-env.d.ts ! -name .DS_Store -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256)
    shasum -a 256 < "$REPO/pnpm-lock.yaml"
    # These are written into the pages while building
    printf '%s\n' "$NEXT_PUBLIC_APP_URL" "$NEXT_PUBLIC_SUPABASE_URL" "$NEXT_PUBLIC_SUPABASE_ANON_KEY" "${NEXT_PUBLIC_SENTRY_DSN:-}"
  } | shasum -a 256 | cut -c1-64
}
# Secret values must never end up in files that browsers download. Says the name only
check_bundle() {
  local name
  for name in SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL ANTHROPIC_API_KEY OPENAI_API_KEY GOOGLE_GENERATIVE_AI_API_KEY FAL_KEY FIRECRAWL_API_KEY FIRECRAWL_WEBHOOK_SECRET PANO_API_KEY RESEND_API_KEY; do
    is_set "$name" || continue
    if grep -rqF -f <(printenv "$name") "$BUILD/static"; then rm -f "$DATA/build"; stop_with "The build would send $name to every visitor. Nothing was started. This has to be fixed in the code first."; fi
  done
}
WANT="$(source_hash)"; HAVE="$(cat "$DATA/build" 2>/dev/null || true)"
if [ "$WANT" != "$HAVE" ] || [ ! -f "$BUILD/BUILD_ID" ]; then
  if [ -n "$KEEP" ] && [ -f "$BUILD/BUILD_ID" ] && [ -n "$HAVE" ]; then say "Build            the last one, although files changed since"
  else
    say "Build            something changed, so Lucy is built again. This takes a few minutes and a lot of memory"
    rm -f "$DATA/build"
    (cd "$WEB" && NODE_ENV=production node_modules/.bin/next build) > "$LOGS/build.log" 2>&1 || { tail -30 "$LOGS/build.log" >&2; stop_with "The build failed. Nothing was started. All of it is in deploy/.data/logs/build.log"; }
    printf '*\n' > "$BUILD/.gitignore"
    check_bundle
    printf '%s\n' "$WANT" > "$DATA/build"
  fi
else say "Build            nothing changed, so the last one is used"; fi
check_bundle

# ── Start, watch, stop ───────────────────────────────────────
SERVICES=(memory judge jobs web tunnel); STATE=(off off off off off); TRIES=(0 0 0 0 0); SINCE=(0 0 0 0 0); DUE=(0 0 0 0 0)

# run <part> <folder> <command...>: in a process group of its own, so stopping it also stops whatever it started
run() {
  local part="$1" dir="$2"; shift 2
  set -m
  (cd "$dir" && exec "$@") < /dev/null >> "$LOGS/$part.log" 2>&1 &
  set +m
  write_down "$part" "$!"
}
launch() {
  case "$1" in
    memory) run memory "$REPO/apps/memory" bash run.sh ;;
    judge) run judge "$REPO/apps/brox-demo-mcp" node_modules/.bin/tsx src/server.ts ;;
    jobs) run jobs "$DATA/jobs" "$REPO/node_modules/.bin/inngest" dev --no-discovery --persist --host 127.0.0.1 --port "$JOBS_PORT" --connect-gateway-port "$JOBS_GATEWAY_PORT" \
      --connect-gateway-grpc-port "$JOBS_GATEWAY_GRPC_PORT" --connect-executor-grpc-port "$JOBS_EXECUTOR_GRPC_PORT" -u "http://127.0.0.1:$WEB_PORT/api/inngest" ;;
    web) run web "$WEB" env NODE_ENV=production node_modules/.bin/next start -H 127.0.0.1 -p "$WEB_PORT" ;;
    tunnel) run tunnel "$DATA" env -i HOME="$HOME" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" cloudflared tunnel --config "$TUNNEL_FILE" run "$ID" ;;
    awake) run awake "$DATA" caffeinate -is ;;
  esac
}

ENDING=""
take_offline() {
  [ -z "$ENDING" ] || return 0; ENDING=1
  trap '' INT TERM HUP; set +e
  say ""; say "Taking Lucy offline"
  # Visitors first, then the app, then what it depends on
  stop_parts tunnel; stop_parts web jobs; stop_parts judge memory awake
  rm -f "$RUN/live"
  say "Lucy is offline. Only what this script started was stopped."
}
trap 'take_offline; exit 130' INT
trap 'take_offline; exit 143' TERM HUP
trap take_offline EXIT

write_down live "$$"
for part in memory judge jobs web tunnel awake; do [ ! -f "$LOGS/$part.log" ] || mv -f "$LOGS/$part.log" "$LOGS/$part.log.1"; done
launch awake

# start_and_wait <number>...: starts those services and waits until each answers
start_and_wait() {
  local i part waiting deadline=$((SECONDS + WAIT_SECONDS))
  for i in "$@"; do launch "${SERVICES[$i]}"; SINCE[$i]=$SECONDS; done
  while :; do
    waiting=""
    for i in "$@"; do
      part="${SERVICES[$i]}"; [ "${STATE[$i]}" != up ] || continue
      if healthy "$part"; then STATE[$i]=up; say "  $(label "$part") is ready"
      elif ! runs "$part"; then tail -20 "$LOGS/$part.log" >&2; stop_with "The $(label "$part") stopped before it was ready. Its last lines are above, the rest is in deploy/.data/logs/$part.log"
      else waiting="$waiting $(label "$part"),"; fi
    done
    [ -n "$waiting" ] || return 0
    [ "$SECONDS" -lt "$deadline" ] || stop_with "Still waiting after $WAIT_SECONDS seconds for:${waiting%,}. See deploy/.data/logs"
    sleep 1
  done
}
say "Starting"
start_and_wait 0 1 2 3

# ── Last looks before the door opens ─────────────────────────
LISTENS="$(lsof -nP -iTCP:"$WEB_PORT" -sTCP:LISTEN -Fn 2>/dev/null | sed -n 's/^n//p' | sort -u)"
[ "$LISTENS" = "127.0.0.1:$WEB_PORT" ] || stop_with "The web app listens on $LISTENS instead of 127.0.0.1 only. The tunnel stays closed."
# The tunnel refuses these too. This is the second lock, inside the app, in case the first is ever changed
for method in GET POST PUT; do
  answer="$(curl -s -m 30 -o /dev/null -w '%{http_code}' -X "$method" -H "cf-ray: check" -H "cf-connecting-ip: 203.0.113.1" "http://127.0.0.1:$WEB_PORT/api/inngest" || true)"
  case "$answer" in 403|404) ;; *) stop_with "The app answered $answer to $method /api/inngest from outside. It has to refuse (403 or 404) when a request carries cf-ray. The tunnel stays closed." ;; esac
done
# Links in emails and Google come back here. Behind the tunnel the app has to send people on to its public address, not to this Mac
GOES_TO="$(curl -s -m 30 -o /dev/null -w '%{redirect_url}' -H "Host: $APP_HOST" -H "X-Forwarded-Proto: https" "http://127.0.0.1:$WEB_PORT/auth/callback" || true)"
case "$GOES_TO" in "$APP_URL"/*|"http://127.0.0.1:$WEB_PORT"/*) ;; *) say "  WARNING: after a link in an email or Google, the app sends people to ${GOES_TO:-nowhere} instead of $APP_URL. Those sign-ins will fail" ;; esac

start_and_wait 4

ONLINE=""
look_outside() {
  local seen; seen="$(public_code /signin)"
  if [ "$seen" = 200 ]; then ONLINE=yes; else ONLINE="${seen:-no answer}"; fi
}
for _ in $(seq 1 20); do look_outside; [ "$ONLINE" != yes ] || break; sleep 3; done
if [ "$ONLINE" = yes ]; then
  for path in /api/inngest /api/health; do
    seen="$(public_code "$path")"
    [ "$seen" = 404 ] || stop_with "$APP_URL$path answered ${seen:-nothing} from outside instead of 404."
  done
fi

LAST=""
# One line, and only when it says something new
announce() {
  local i part down="" broken="" line
  for i in 0 1 2 3 4; do
    part="${SERVICES[$i]}"; [ "${STATE[$i]}" != up ] || continue
    down="$down, $(label "$part") (deploy/.data/logs/$part.log)"
    case "$part" in web|tunnel) broken=1 ;; esac
  done
  down="${down#, }"
  if [ -n "$broken" ]; then line="Lucy is OFFLINE for the moment. Starting again: $down"
  elif [ "$ONLINE" != yes ]; then line="Lucy runs on this Mac, but $APP_URL gives: $ONLINE. Check the internet connection; deploy/status.sh says more"
  elif [ -n "$down" ]; then line="Lucy is ONLINE at $APP_URL, but not everything works. Starting again: $down"
  else line="Lucy is ONLINE at $APP_URL. Everything is running. Press Ctrl-C to take it offline"; fi
  if [ "$line" != "$LAST" ]; then LAST="$line"; printf '%s  %s\n' "$(date +%H:%M)" "$line"; fi
}
say ""; announce

# A part that stopped is started again: at once the first time, then with longer pauses up to a minute. It never gives up.
TICK=0
while :; do
  sleep 2; TICK=$((TICK + 1))
  runs awake || launch awake
  for i in 0 1 2 3 4; do
    part="${SERVICES[$i]}"
    if runs "$part"; then
      if [ "${STATE[$i]}" != up ] && healthy "$part"; then STATE[$i]=up; fi
      if [ "${TRIES[$i]}" -gt 0 ] && [ $((SECONDS - SINCE[$i])) -gt 600 ]; then TRIES[$i]=0; fi
      continue
    fi
    if [ "${STATE[$i]}" != waiting ]; then
      STATE[$i]=waiting; pause=$((TRIES[$i] * TRIES[$i] * 2)); [ "$pause" -le 60 ] || pause=60
      DUE[$i]=$((SECONDS + pause)); TRIES[$i]=$((TRIES[$i] + 1))
    fi
    if [ "$SECONDS" -ge "${DUE[$i]}" ]; then
      stop_parts "$part"; printf '\n--- started again %s\n' "$(date)" >> "$LOGS/$part.log"
      launch "$part"; SINCE[$i]=$SECONDS; STATE[$i]=starting
    fi
  done
  if [ $((TICK % 30)) = 0 ]; then look_outside; fi
  announce
done
