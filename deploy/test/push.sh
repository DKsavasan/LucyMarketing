#!/usr/bin/env bash
# Tries push-database.sh and the invite rule end to end on a throwaway database with a real auth server of its own.
# Touches no account and no running container: it makes two containers named lucy-push-* and removes them again.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d)"; NET=lucy-push-net; DB=lucy-push-db; AUTH=lucy-push-auth; AUTH_PORT=58999
REF=abcdefghijklmnopqrst; OTHER=zyxwvutsrqponmlkjihg
clean() { docker rm -f "$AUTH" "$DB" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap clean EXIT; clean; mkdir -p "$WORK"
ok() { printf 'ok    %s\n' "$1"; }
bad() { printf 'WRONG %s\n%s\n' "$1" "${2:-}"; exit 1; }
# wants <text> <what> <command...>: the command's output has to contain the text
wants() { local text="$1" what="$2" out; shift 2; out="$("$@" 2>&1 || true)"; case "$out" in *"$text"*) ok "$what" ;; *) bad "$what" "$out" ;; esac; }

# ── A copy of the repo with made-up settings ─────────────────
mkdir -p "$WORK/repo/scripts"; cp "$REPO/scripts/env.sh" "$WORK/repo/scripts/"; cp "$REPO/.env.example" "$WORK/repo/"; cp -R "$REPO/supabase" "$WORK/repo/supabase"
mkdir "$WORK/repo/deploy"; cp "$REPO"/deploy/*.sh "$REPO/deploy/tunnel.template.yml" "$REPO/deploy/public-api.txt" "$WORK/repo/deploy/"
SECRET="a-secret-only-this-test-knows-0123456789"
jwt() { SECRET="$SECRET" node -e 'const c=require("crypto"),b=(x)=>Buffer.from(JSON.stringify(x)).toString("base64url");const h=b({alg:"HS256",typ:"JWT"})+"."+b({role:process.argv[1],ref:process.argv[2],iss:"supabase",aud:"authenticated",exp:4102444800});console.log(h+"."+c.createHmac("sha256",process.env.SECRET).update(h).digest("base64url"))' "$1" "$2"; }
ANON="$(jwt anon $REF)"; SERVICE="$(jwt service_role $REF)"
env_file() { # url anon service dburl
  printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_ANON_KEY=%s\nSUPABASE_SERVICE_ROLE_KEY=%s\nSUPABASE_DB_URL=%s\nADMIN_EMAILS=Owner@Example.com\nALLOWED_EMAILS= friend@example.com , not-an-address\n' "$1" "$2" "$3" "$4" > "$WORK/repo/.env"
}
URL="https://$REF.supabase.co"; POOLER="postgresql://postgres.$REF:p%40ss@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
push() { printf '%s\n' "${ANSWER:-yes}" | LUCY_PSQL="docker exec -i $DB psql -U postgres" /bin/bash "$WORK/repo/deploy/push-database.sh" "$@"; }
q() { docker exec -i "$DB" psql -U postgres -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }

# ── Refusals that need no database ───────────────────────────
env_file "https://rgnennjfrgrdohzobnts.supabase.co" "$ANON" "$SERVICE" "$POOLER"; wants "belongs to another app" "refuses the other app's address" push
env_file "$URL" "$ANON" "$SERVICE" "postgresql://postgres.rgnennjfrgrdohzobnts:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"; wants "belongs to another app" "refuses the other app's database" push
env_file "http://127.0.0.1:55321" "$ANON" "$SERVICE" "$POOLER"; wants "not a hosted project" "refuses the local database" push
env_file "$URL" "$ANON" "$SERVICE" "postgresql://postgres.$OTHER:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"; wants "different projects" "refuses two different projects" push
env_file "$URL" "$SERVICE" "$SERVICE" "$POOLER"; wants "holds the secret key" "refuses the secret key in the public place" push
env_file "$URL" "$ANON" "$(jwt service_role $OTHER)" "$POOLER"; wants "not the secret key of project" "refuses a key of another project" push
env_file "$URL" "$ANON" "$SERVICE" "${POOLER/5432/6543}"; wants "Transaction pooler" "refuses the wrong pooler" push
env_file "$URL" "$ANON" "$SERVICE" ""; wants "SUPABASE_DB_URL is empty" "asks for a missing database address" push

# ── A new project: the database image, the auth server's own tables, and empty storage tables ──
IMAGE="$(docker inspect supabase_db_marketone --format '{{.Config.Image}}')"; AUTH_IMAGE="$(docker inspect supabase_auth_marketone --format '{{.Config.Image}}')"
docker network create "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" -e POSTGRES_PASSWORD=postgres -e JWT_SECRET="$SECRET" "$IMAGE" >/dev/null
for _ in $(seq 1 120); do docker exec "$DB" psql -U postgres -h 127.0.0.1 -Atc 'select 1' >/dev/null 2>&1 && break; sleep 1; done; sleep 3
docker exec "$DB" psql -U supabase_admin -d postgres -q -c "alter role supabase_auth_admin password 'postgres'" -c "drop schema if exists storage cascade" >/dev/null 2>&1
docker exec supabase_db_marketone pg_dump -U supabase_admin --schema-only --schema=storage postgres 2>/dev/null | grep -vE 'media_member_read' | docker exec -i "$DB" psql -U supabase_admin -d postgres -q >/dev/null 2>&1 || true
docker run -d --name "$AUTH" --network "$NET" -p "127.0.0.1:$AUTH_PORT:9999" -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:$AUTH_PORT -e GOTRUE_DB_DRIVER=postgres \
  -e GOTRUE_DB_DATABASE_URL="postgresql://supabase_auth_admin:postgres@$DB:5432/postgres" -e GOTRUE_SITE_URL=http://localhost:3200 -e GOTRUE_JWT_SECRET="$SECRET" -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated \
  -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_DISABLE_SIGNUP=false "$AUTH_IMAGE" >/dev/null
for _ in $(seq 1 60); do curl -fs "http://127.0.0.1:$AUTH_PORT/health" >/dev/null 2>&1 && break; sleep 1; done
q "select 1 from auth.identities limit 1" >/dev/null; q "select 1 from storage.buckets limit 1" >/dev/null

# ── Refusals that need one ───────────────────────────────────
env_file "$URL" "$ANON" "$SERVICE" "$POOLER"
q "create table public.orders (id int)"; wants "tables from something else" "refuses a project with someone else's table" push; q "drop table public.orders"
q "create table public.profiles (id int)"; wants "not made by this script" "refuses look-alike tables" push; q "drop table public.profiles"
q "create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text); insert into supabase_migrations.schema_migrations values ('20200101000000', '{}', 'other')"
wants "not in supabase/migrations" "refuses another app's history" push; q "drop schema supabase_migrations cascade"
ANSWER=no wants "Nothing was changed" "does nothing without a yes" push
[ "$(q "select count(*) from pg_tables where schemaname = 'public'")" = 0 ] || bad "a refusal left something behind"

# ── Sending it, twice ────────────────────────────────────────
wants "Check only" "reports without changing anything" push --check
push || bad "the first run"
files="$(ls "$REPO"/supabase/migrations/*.sql | wc -l | tr -d ' ')"
[ "$(q 'select count(*) from supabase_migrations.schema_migrations')" = "$files" ] && ok "all $files changes are in the history"
[ "$(q "select mode || ' ' || array_to_string(allowed_emails, ' ') from public.signup_settings")" = "invite friend@example.com owner@example.com" ] && ok "sign-ups are closed except for the two listed addresses"
before="$(q "select (select count(*) from public.platforms) || ' ' || (select count(*) from public.platform_rules) || ' ' || (select count(*) from public.benchmarks) || ' ' || (select count(*) from public.prompt_templates) || ' ' || (select count(*) from public.metric_map)")"
out="$(push 2>&1)" || bad "the second run" "$out"
case "$out" in *"0 to add, $files already there"*) ok "the second run adds no table changes" ;; *) bad "the second run" "$out" ;; esac
after="$(q "select (select count(*) from public.platforms) || ' ' || (select count(*) from public.platform_rules) || ' ' || (select count(*) from public.benchmarks) || ' ' || (select count(*) from public.prompt_templates) || ' ' || (select count(*) from public.metric_map)")"
[ "$before" = "$after" ] && ok "reference data is the same after two runs ($after)" || bad "reference data changed: $before, then $after"
echo "-- edited" >> "$WORK/repo/supabase/migrations/20261212000001_foundation.sql"; wants "was edited after it was sent" "notices an edited change" push

# ── The public sign-up address, called directly ──────────────
join() { curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$AUTH_PORT/$1" -H "Content-Type: application/json" ${3:+-H "Authorization: Bearer $3"} -d "$2"; }
[ "$(join signup '{"email":"stranger@example.com","password":"a long password"}')" != 200 ] && ok "direct sign-up: a stranger is refused"
[ "$(join otp '{"email":"stranger@example.com","create_user":true}')" != 200 ] && ok "direct emailed link: a stranger is refused"
[ "$(join signup '{"email":"stranger@example.com","password":"a long password","data":{"invite":"made-up"}}')" != 200 ] && ok "direct sign-up: an invented invite is refused"
[ "$(q "select count(*) from auth.users")" = 0 ] && ok "no account was made" || bad "an account was made"
printf 'what the caller sees: '; curl -s -X POST "http://127.0.0.1:$AUTH_PORT/signup" -H 'Content-Type: application/json' -H 'X-Supabase-Api-Version: 2024-01-01' -d '{"email":"stranger@example.com","password":"a long password"}'; echo
[ "$(join signup '{"email":"Owner@example.com","password":"a long password"}')" = 200 ] && ok "direct sign-up: the owner gets in" || bad "the owner is locked out"
owner="$(q "select id from auth.users where email = 'owner@example.com'")"
ws="$(q "select public.create_first_workspace('$owner', 'Mine', 'USD', 'UTC')")"
[ "$(q "select public.create_workspace_invite('$ws', '$owner', 'guest@example.com', 'viewer', encode(sha256('s3cret'), 'hex'))")" = created ]
[ "$(join signup '{"email":"guest@example.com","password":"a long password"}')" != 200 ] && ok "direct sign-up: the invited address without the secret is refused" || bad "an invited address got in without the secret"
[ "$(join admin/users '{"email":"guest@example.com","password":"a long password","email_confirm":true,"user_metadata":{"invite":"s3cret"}}' "$SERVICE")" = 200 ] && ok "the server's own route lets the invited person in" || bad "the invited person is locked out"
[ "$(q "select m.role from public.workspace_members m join auth.users u on u.id = m.user_id where u.email = 'guest@example.com'")" = viewer ] && ok "and puts them in the workspace"
echo "All good"
