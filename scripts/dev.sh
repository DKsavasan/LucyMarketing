#!/usr/bin/env bash
# Starts everything MarketOne needs on this machine, waits until it answers, and stops what it started on Ctrl-C.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
# shellcheck source=env.sh
source "$ROOT/scripts/env.sh" || exit 1
shopt -s extglob

APP_PORT=3200
APP="http://localhost:$APP_PORT"
WAIT_SECONDS="${DEV_WAIT_SECONDS:-240}"

say() { printf '%-9s %s\n' "$1" "$2"; }
code() { curl -s -m 4 -o /dev/null -w '%{http_code}' "$1" 2>/dev/null; }
# A page that asks for a sign-in or another method is still up
answers() { local c; c="$(code "$1")"; [ "$c" -ge 200 ] 2>/dev/null && [ "$c" -lt 500 ]; }
taken() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

if taken "$APP_PORT"; then
  say web "Something is already running on port $APP_PORT. Stop it first, or open $APP"
  exit 1
fi

# ── Local database ───────────────────────────────────────────
# The Supabase tool reads any .env in its folder and gives up on lines it cannot parse, so it runs from a folder without one.
CLI_HOME="$ROOT/node_modules/.cache/marketone-supabase"
mkdir -p "$CLI_HOME" && ln -sfn "$ROOT/supabase" "$CLI_HOME/supabase"
sb() { (cd "$CLI_HOME" && supabase "$@"); }

if [ "${USE_HOSTED_SUPABASE:-}" = "1" ]; then
  say database "Using the hosted project from .env"
else
  if ! values="$(sb status -o env 2>/dev/null)" || [ -z "$values" ]; then
    say database "Starting the local database. The first time takes a few minutes"
    sb start || { say database "Did not start. Check that Docker is running, then try again"; exit 1; }
    values="$(sb status -o env 2>/dev/null)"
  fi
  value() { printf '%s\n' "$values" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
  export NEXT_PUBLIC_SUPABASE_URL="$(value API_URL)" NEXT_PUBLIC_SUPABASE_ANON_KEY="$(value ANON_KEY)" SUPABASE_SERVICE_ROLE_KEY="$(value SERVICE_ROLE_KEY)"
  answers "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/health" || { say database "Not answering on ${NEXT_PUBLIC_SUPABASE_URL:-its port}"; exit 1; }
  say database "Ready       $NEXT_PUBLIC_SUPABASE_URL"
fi

export NEXT_PUBLIC_APP_URL="$APP" INNGEST_DEV="http://localhost:8288"
export MEMORY_SERVICE_URL="${MEMORY_SERVICE_URL:-http://127.0.0.1:8790}" BROX_MCP_URL="${BROX_MCP_URL:-http://127.0.0.1:8791/mcp}"
# Both sides of each connection start from this script, so a password made up now is enough
export MEMORY_SERVICE_TOKEN="${MEMORY_SERVICE_TOKEN:-$(openssl rand -hex 24)}" BROX_MCP_TOKEN="${BROX_MCP_TOKEN:-$(openssl rand -hex 24)}"

# ── Services ─────────────────────────────────────────────────
NAMES=(); PIDS=(); HEALTH=(); STATE=()

prefix() { trap '' INT TERM; while IFS= read -r line || [ -n "$line" ]; do printf '%-9s | %s\n' "$1" "$line"; [ "$1" = web ] && explain "$line"; done; }

# One job file that does not load stops every background job and can turn every page into an error. Next repeats a long report about it
# each time the job server asks, so this adds one plain line: at once, then once a minute until the file is fixed.
where="" what="" broken="" told="" told_at=""
explain() {
  local plain="${1//$'\e'\[*([0-9;])m/}" at
  if [[ "$plain" == "⨯ ./"* ]]; then where="${plain#⨯ ./}" what=""
  elif [[ "$plain" == "⨯ "* ]]; then where="" what="${plain#⨯ }"
  elif [[ "$plain" == "Error: "* && -n "$where" && -z "$what" ]]; then what="${plain#Error: }"
  elif [[ "$plain" == *" at "*"(src/"*")" && -z "$where" && -n "$what" ]]; then at="${plain##*\(}"; where="apps/web/${at%\)}"
  fi
  # The report ends with the files that led to it, so this is how a broken page is told from a broken job
  if [[ "$plain" == *app/api/inngest/route.ts* && -n "$where$what" ]]; then broken="$where  $what"; where="" what=""
  elif [[ "$plain" == *" /api/inngest 500 "* ]]; then
    if [ -z "$told_at" ] || [ "$broken" != "$told" ] || [ $((SECONDS - told_at)) -ge 60 ]; then
      told="$broken"; told_at=$SECONDS
      say jobs "Cannot load: ${broken:-see the web lines above}"
      say jobs "Until that file is fixed, no background job runs and pages can show an error"
    fi
  elif [[ "$plain" == *" /api/inngest 200 "* && -n "$told_at" ]]; then broken="" told="" told_at=""; say jobs "Every background job loads again"
  fi
}

# Passwords are made up on each start, so a copy left over from another start answers but turns this one away
refuses() { [ "$(printf 'header = "Authorization: Bearer %s"\n' "$2" | curl -s -m 4 -K - -o /dev/null -w '%{http_code}' "$1" 2>/dev/null)" = 401 ]; }

# start <name> <health address> <folder> <command...>
start() {
  local name="$1" health="$2" dir="$3"; shift 3
  if answers "$health"; then
    if { [ "$name" = memory ] && refuses "$MEMORY_SERVICE_URL/recall" "$MEMORY_SERVICE_TOKEN"; } || { [ "$name" = judge ] && refuses "$BROX_MCP_URL" "$BROX_MCP_TOKEN"; }; then
      say "$name" "Already running, but it was started with another password, so the app cannot use it. Stop that copy, then start again"
    else say "$name" "Already running, so it is used as it is"
    fi
    return
  fi
  # Job control gives the service its own process group, so stopping it also stops whatever it started. It is on only for this line:
  # left on, each later command would own the terminal and receive the Ctrl-C meant for this script.
  set -m
  (cd "$dir" && exec "$@") < /dev/null > >(prefix "$name") 2>&1 &
  set +m
  NAMES+=("$name"); PIDS+=("$!"); HEALTH+=("$health"); STATE+=("starting")
}
skip() { say "$1" "Skipped: $2 is not there yet"; }

stopping=""
stop_all() {
  [ -n "$stopping" ] && return; stopping=1
  trap '' INT TERM HUP
  local i pid
  for pid in "${PIDS[@]}"; do kill -TERM -- "-$pid" 2>/dev/null; done
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16; do
    local alive=""
    for pid in "${PIDS[@]}"; do kill -0 -- "-$pid" 2>/dev/null && alive=1; done
    [ -z "$alive" ] && break
    sleep 0.5
  done
  for pid in "${PIDS[@]}"; do kill -KILL -- "-$pid" 2>/dev/null; done
  say stopped "Everything this script started has stopped. The local database keeps running"
}
trap 'stop_all; exit 130' INT
trap 'stop_all; exit 143' TERM HUP
trap 'stop_all' EXIT

if [ -f apps/memory/run.sh ]; then start memory "$MEMORY_SERVICE_URL/health" "$ROOT/apps/memory" bash run.sh; else skip memory apps/memory/run.sh; fi
if [ -f apps/brox-demo-mcp/src/server.ts ]; then start judge "${BROX_MCP_URL%/mcp}/health" "$ROOT/apps/brox-demo-mcp" node_modules/.bin/tsx src/server.ts; else skip judge apps/brox-demo-mcp/src/server.ts; fi
start jobs "$INNGEST_DEV/health" "$ROOT" node_modules/.bin/inngest dev --no-discovery --port 8288 -u "$APP/api/inngest"
start web "$APP/signin" "$ROOT/apps/web" node_modules/.bin/next dev -p "$APP_PORT"

running() { kill -0 "$1" 2>/dev/null; }
deadline=$((SECONDS + WAIT_SECONDS))
while :; do
  waiting=""
  for i in "${!NAMES[@]}"; do
    name="${NAMES[$i]}"
    case "${STATE[$i]}" in
      starting)
        if ! running "${PIDS[$i]}"; then
          STATE[$i]=ended; say "$name" "Stopped before it was ready. See its lines above"
        elif answers "${HEALTH[$i]}"; then
          STATE[$i]=ready; say "$name" "Ready       ${HEALTH[$i]%/signin}"
        elif [ "$SECONDS" -ge "$deadline" ]; then
          STATE[$i]=slow; say "$name" "Still not answering after $WAIT_SECONDS seconds. See its lines above"
        else waiting=1
        fi ;;
      ready|slow)
        if ! running "${PIDS[$i]}"; then STATE[$i]=ended; say "$name" "Stopped. See its lines above"; fi ;;
    esac
    if [ "$name" = web ] && [ "${STATE[$i]}" = ended ]; then exit 1; fi
  done
  if [ -z "$waiting" ] && [ -z "$announced" ]; then announced=1; say marketone "Open $APP. Press Ctrl-C to stop"; fi
  sleep 1
done
