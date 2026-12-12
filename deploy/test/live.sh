#!/usr/bin/env bash
# Tries live.sh, status.sh and offline.sh with small stand-ins for every part, on the real ports.
# Nothing here reaches the internet, any account or any paid service.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; REAL="$(command -v cloudflared)"
WORK="$(mktemp -d)"; R="$WORK/repo"; UUID=11111111-2222-3333-4444-555555555555; REF=abcdefghijklmnopqrst
ok() { printf 'ok    %s\n' "$1"; }
bad() { printf 'WRONG %s\n%s\n' "$1" "${2:-}"; exit 1; }
off() { env HOME="$WORK/home" PATH="$WORK/bin:$PATH" /bin/bash "$R/deploy/offline.sh"; }
trap 'off >/dev/null 2>&1 || true; [ -z "${STRANGER:-}" ] || kill "$STRANGER" 2>/dev/null || true; rm -rf "$WORK"' EXIT

mkdir -p "$WORK/bin" "$WORK/home/.cloudflared" "$R/deploy" "$R/scripts" "$R/node_modules/.bin" "$R/supabase/migrations" "$R/supabase/seeds" "$R/packages" \
  "$R/apps/web/node_modules/.bin" "$R/apps/web/src/app/api/inngest" "$R/apps/web/src/app/api/brand-new" "$R/apps/memory" "$R/apps/brox-demo-mcp/node_modules/.bin"
cp "$REPO"/deploy/*.sh "$REPO/deploy/tunnel.template.yml" "$REPO/deploy/public-api.txt" "$R/deploy/"; cp "$REPO/scripts/env.sh" "$R/scripts/"; cp "$REPO/.env.example" "$R/"
touch "$R/pnpm-lock.yaml" "$R/supabase/migrations/1.sql" "$R/supabase/seeds/1.sql" "$R/apps/web/src/app/api/inngest/route.ts" "$R/apps/web/src/app/api/brand-new/route.ts"; echo '{}' > "$WORK/home/.cloudflared/$UUID.json"
mkdir -p "$R/deploy/.data"; echo "$UUID" > "$R/deploy/.data/tunnel-id"

# serve <port> <what it prints into its log> : answers 200, and refuses job calls that come from outside
cat > "$WORK/bin/serve.js" <<'S'
const [port, name] = process.argv.slice(2);
console.log(name, "sees", Object.keys(process.env).filter((k) => /KEY|TOKEN|SECRET/.test(k)).length, "keys");
require("http").createServer((q, r) => { r.statusCode = q.url.startsWith("/api/inngest") && q.headers["cf-ray"] && !process.env.OPEN_JOBS ? 403 : 200; if (q.url === "/auth/callback") { r.statusCode = 307; r.setHeader("location", process.env.BACK ?? "/signin"); } r.end(name); }).listen(Number(port), "127.0.0.1");
S
node_stub() { printf '#!/bin/bash\n%s\n' "$2" > "$1"; chmod +x "$1"; }
S="$WORK/bin/serve.js"
node_stub "$R/apps/web/node_modules/.bin/next" "if [ \"\$1\" = build ]; then echo \"\$NEXT_PUBLIC_APP_URL\" >> '$WORK/builds'; mkdir -p \$NEXT_DIST_DIR/static; echo id > \$NEXT_DIST_DIR/BUILD_ID; echo \"\${LEAK:-fine}\" > \$NEXT_DIST_DIR/static/a.js; exit; fi; exec node $S \$5 web"
node_stub "$R/node_modules/.bin/inngest" "exec node $S 8388 jobs"
node_stub "$R/apps/brox-demo-mcp/node_modules/.bin/tsx" "exec node $S \$BROX_MCP_PORT judge"
echo "node $S \$TURINGDB_PORT turing & node $S \$MEMORY_SERVICE_PORT memory & wait" > "$R/apps/memory/run.sh"
node_stub "$WORK/bin/cloudflared" "case \"\$*\" in *ingress*) exec '$REAL' \"\$@\" ;; *\" run $UUID\") exec node $S 20341 tunnel ;; *) echo \"\$*\" >> '$WORK/forbidden'; exit 9 ;; esac"
node_stub "$WORK/bin/dig" "case \"\$*\" in *'NS heylucy.app'*) echo ns.example. ;; *'app.heylucy.app A') echo 192.0.2.2 ;; esac"
node_stub "$WORK/bin/curl" "case \"\$*\" in
  *supabase.co/rest*) cat > /dev/null; cat '$WORK/mode' ;;
  *supabase.co/auth*) cat > /dev/null; cat '$WORK/auth' ;;
  *--resolve*) if /usr/bin/curl -s -m 2 -o /dev/null http://127.0.0.1:20341/ready; then case \"\$*\" in */signin*) printf 200 ;; *) printf 404 ;; esac; else printf 530; fi ;;
  *127.0.0.1*) exec /usr/bin/curl \"\$@\" ;;
  *) echo \"\$*\" >> '$WORK/forbidden'; exit 9 ;; esac"
jwt() { node -e 'const b=(x)=>Buffer.from(JSON.stringify(x)).toString("base64url");console.log([b({}),b({role:process.argv[1],ref:process.argv[2]}),"signature-long-enough"].join("."))' "$1" "$REF"; }
settings() { printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_ANON_KEY=%s\nSUPABASE_SERVICE_ROLE_KEY=%s\nANTHROPIC_API_KEY=anthropic-secret-value\nADMIN_EMAILS=a@example.com\nNEXT_PUBLIC_APP_URL=http://localhost:3200\nMEMORY_SERVICE_URL=http://127.0.0.1:8790\nTURINGDB_URL=http://127.0.0.1:6666\nINTEGRATION_DOUBLES=%s\n' "${1:-https://$REF.supabase.co}" "$(jwt anon)" "$(jwt service_role)" "${2:-}" > "$R/.env"; }
closed() { echo '[{"mode":"invite"}]' > "$WORK/mode"; echo '{"mailer_autoconfirm":false}' > "$WORK/auth"; }
live() { env -u INTEGRATION_DOUBLES HOME="$WORK/home" PATH="$WORK/bin:$PATH" LUCY_WAIT_SECONDS=40 "$@"; }
wants() { local text="$1" what="$2" out; shift 2; out="$(live "$@" 2>&1 || true)"; case "$out" in *"$text"*) ok "$what" ;; *) bad "$what" "$out" ;; esac; }
quiet() { for p in 3300 8890 8891 8388 6766 20341; do if lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1; then return 1; fi; done; }
L="$R/deploy/live.sh"
quiet || bad "the ports are in use, so this test cannot run"

# ── Refusals ─────────────────────────────────────────────────
closed; settings "http://127.0.0.1:55321"; wants "not a hosted project" "refuses the local database" /bin/bash "$L"
settings "https://rgnennjfrgrdohzobnts.supabase.co"; wants "belongs to another app" "refuses the other app's project" /bin/bash "$L"
settings "" 1; wants "INTEGRATION_DOUBLES has to be empty" "refuses made-up answers" /bin/bash "$L"
settings; echo '[{"mode":"open"}]' > "$WORK/mode"; wants "lets anyone make an account" "refuses open sign-ups" /bin/bash "$L"
echo 'nonsense' > "$WORK/mode"; wants "no sign-up rule" "refuses a database without the rule" /bin/bash "$L"
closed; echo '{"mailer_autoconfirm":true}' > "$WORK/auth"; wants "turn on Confirm email" "refuses unconfirmed addresses" /bin/bash "$L"
closed; node "$S" 8890 stranger >/dev/null & STRANGER=$!; sleep 1; wants "Port 8890 is in use" "refuses a taken port" /bin/bash "$L"; kill -0 "$STRANGER" && ok "and leaves the other program alone"; kill "$STRANGER"; sleep 1
wants "/api/brand-new" "names a new address that stays closed" /bin/bash "$L" --check
[ ! -e "$WORK/builds" ] && quiet && ok "none of that started or built anything"
wants "would send ANTHROPIC_API_KEY to every visitor" "refuses a build that gives a key away" env LEAK=anthropic-secret-value /bin/bash "$L"; quiet || bad "something is still running"
wants "It has to refuse" "refuses an app that takes job calls from outside" env OPEN_JOBS=1 /bin/bash "$L"; quiet && ok "and stops everything again" || bad "something is still running"
rm -f "$WORK/builds"

# ── Online ───────────────────────────────────────────────────
start() { (exec env "$@" HOME="$WORK/home" PATH="$WORK/bin:$PATH" LUCY_WAIT_SECONDS=40 /bin/bash "$L") > "$WORK/out" 2>&1 & LIVE=$!; }
said() { for _ in $(seq 1 60); do grep -q "$1" "$WORK/out" && return 0; sleep 1; done; return 1; }
start; said "Lucy is ONLINE at https://app.heylucy.app. Everything" && ok "goes online" || bad "did not go online" "$(cat "$WORK/out")"
[ ! -e "$WORK/builds" ] && ok "reuses the build"
! grep -q WARNING "$WORK/out" || bad "a warning without a reason" "$(cat "$WORK/out")"
grep -q "sees 0 keys" "$R/deploy/.data/logs/tunnel.log" && ok "the tunnel program gets none of the keys"
wants "already online" "a second start is refused" /bin/bash "$L"
wants "is open to visitors" "status says it is open" /bin/bash "$R/deploy/status.sh"
first="$(cut -d'|' -f1 "$R/deploy/.data/run/web")"; kill -KILL "$first"
said "OFFLINE for the moment. Starting again: web app" && ok "notices that the web app stopped" || bad "silent about the web app" "$(cat "$WORK/out")"
for _ in $(seq 1 30); do [ "$(tail -1 "$WORK/out" | grep -c 'Everything is running')" = 1 ] && break; sleep 1; done
[ "$(cut -d'|' -f1 "$R/deploy/.data/run/web")" != "$first" ] && tail -1 "$WORK/out" | grep -q "Everything is running" && ok "starts it again" || bad "did not recover" "$(cat "$WORK/out")"
pkill -KILL -P "$(cut -d'|' -f1 "$R/deploy/.data/run/memory")"; sleep 1
for _ in $(seq 1 30); do lsof -nP -iTCP:8890 -sTCP:LISTEN >/dev/null 2>&1 && break; sleep 1; done; lsof -nP -iTCP:8890 -sTCP:LISTEN >/dev/null 2>&1 && ok "starts the memory service again" || bad "memory stayed down" "$(cat "$WORK/out")"
live /bin/bash "$R/deploy/offline.sh" >/dev/null && quiet && ! kill -0 "$LIVE" 2>/dev/null && ok "offline.sh stops all of it" || bad "offline left something" "$(cat "$WORK/out")"
wants "Nothing to stop" "offline twice is harmless" /bin/bash "$R/deploy/offline.sh"
wants "switched off" "status says it is off" /bin/bash "$R/deploy/status.sh"

start BACK=https://127.0.0.1:3300/signin; said "Everything is running" || bad "did not start again" "$(cat "$WORK/out")"
grep -q "WARNING: after a link in an email or Google" "$WORK/out" && ok "warns when sign-in links would lead to this Mac"
kill -KILL "$LIVE"; sleep 1; quiet && bad "expected parts left over"; live /bin/bash "$R/deploy/offline.sh" >/dev/null; quiet && ok "offline.sh cleans up after a killed window" || bad "left something"
# A number written down before a restart of the Mac, or now used by another program, is never touched
sleep 300 & STRANGER=$!; mkdir -p "$R/deploy/.data/run"; echo "$STRANGER|$(sysctl -n kern.bootsessionuuid)|Mon Jan  1 00:00:00 2024" > "$R/deploy/.data/run/web"; echo "$STRANGER|OLD-BOOT|$(ps -o lstart= -p $STRANGER)" > "$R/deploy/.data/run/jobs"
live /bin/bash "$R/deploy/offline.sh" >/dev/null; kill -0 "$STRANGER" && ok "never stops another program that got the same number"
echo "// edit" > "$R/apps/web/src/new.ts"; start; said "something changed, so Lucy is built again" && said "Everything is running" && ok "builds again after a change" || bad "no new build" "$(cat "$WORK/out")"
grep -qx "https://app.heylucy.app" "$WORK/builds" && ok "builds for the public address"
grep -q "^$LIVE|" "$R/deploy/.data/run/live" || bad "the wrong number was written down"; kill -TERM "$LIVE"; for _ in $(seq 1 30); do kill -0 "$LIVE" 2>/dev/null || break; sleep 1; done; quiet && ok "stopping the window stops all parts" || bad "left something"
if command -v expect >/dev/null; then
  env HOME="$WORK/home" PATH="$WORK/bin:$PATH" LUCY_WAIT_SECONDS=40 expect -c "log_user 0; set timeout 60; spawn /bin/bash $L; expect {Everything is running} {send \\003} timeout {exit 1}; expect {Lucy is offline} {} timeout {exit 1}; expect eof" && quiet && ok "Ctrl-C takes everything offline" || bad "Ctrl-C did not work"
fi
[ ! -e "$WORK/forbidden" ] && ok "no other Cloudflare command and no other address was used" || bad "unexpected call" "$(cat "$WORK/forbidden")"
echo "All good"
