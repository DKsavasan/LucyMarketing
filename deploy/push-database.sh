#!/usr/bin/env bash
# Sends Lucy's tables and reference data to the hosted Supabase project in .env, and makes sign-ups invite-only there.
# It only adds. It never resets, drops or empties anything, and it can be run again after every update.
#   deploy/push-database.sh          asks before it changes anything
#   deploy/push-database.sh --check  looks and reports, changes nothing
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=lib.sh
source ./lib.sh

CHECK=""
case "${1:-}" in "") ;; --check) CHECK=1 ;; *) stop_with "Usage: deploy/push-database.sh [--check]" ;; esac

# ── The right project ────────────────────────────────────────
load_settings
check_supabase_settings || stop_with "Fix these in .env, then run this again."
REF="$(ref_of_url "$NEXT_PUBLIC_SUPABASE_URL")"
is_set SUPABASE_DB_URL || stop_with "SUPABASE_DB_URL is empty in .env. In the Supabase project press Connect, choose Session pooler, copy the address and put the database password in it."
case "$SUPABASE_DB_URL" in *"$FORBIDDEN_REF"*) stop_with "SUPABASE_DB_URL points at a project that belongs to another app. Nothing was changed." ;; esac
DB_REF="$(ref_of_db_url "$SUPABASE_DB_URL")"
[ -n "$DB_REF" ] || stop_with "SUPABASE_DB_URL is not an address of a hosted Supabase project. Use Connect > Session pooler."
[ "$DB_REF" = "$REF" ] || stop_with "The two addresses in .env belong to different projects: NEXT_PUBLIC_SUPABASE_URL is $REF, SUPABASE_DB_URL is $DB_REF. Nothing was changed."
case "$SUPABASE_DB_URL" in *:6543/*) stop_with "SUPABASE_DB_URL uses the Transaction pooler (port 6543). Use the Session pooler (port 5432)." ;; esac
is_set ADMIN_EMAILS || stop_with "ADMIN_EMAILS is empty in .env. Put your own email address there, or nobody could sign up."

# ── psql, from this Mac or from a container ──────────────────
# The password travels as an environment variable, so it never shows in the list of running programs.
case "$SUPABASE_DB_URL" in *"[YOUR-PASSWORD]"*) stop_with "SUPABASE_DB_URL still says [YOUR-PASSWORD]. Put the database password there." ;; esac
{ IFS= read -r PGUSER; IFS= read -r PGPASSWORD; IFS= read -r PGHOST; IFS= read -r PGPORT; IFS= read -r PGDATABASE; } < <(node -e '
  const [, user, password, host, port, name] = /^postgres(?:ql)?:\/\/([^:]+):(.*)@([^@:/]+):(\d+)\/([^?]*)/.exec(process.env.SUPABASE_DB_URL);
  const plain = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  console.log([user, plain(password), host, port, name || "postgres"].join("\n"));')
export PGUSER PGPASSWORD PGHOST PGPORT PGDATABASE PGSSLMODE=require PGCONNECT_TIMEOUT=20
db() {
  # LUCY_PSQL is for deploy/test only: it runs the same steps against a throwaway database
  if [ -n "${LUCY_PSQL:-}" ]; then $LUCY_PSQL -X -q -v ON_ERROR_STOP=1 "$@"
  elif command -v psql >/dev/null 2>&1; then psql -X -q -v ON_ERROR_STOP=1 "$@"
  else docker run --rm -i -e PGUSER -e PGPASSWORD -e PGHOST -e PGPORT -e PGDATABASE -e PGSSLMODE -e PGCONNECT_TIMEOUT --entrypoint psql "$IMAGE" -X -q -v ON_ERROR_STOP=1 "$@"; fi
}
if [ -z "${LUCY_PSQL:-}" ] && ! command -v psql >/dev/null 2>&1; then
  docker info >/dev/null 2>&1 || stop_with "This needs psql or Docker. Open Docker Desktop, wait until it is ready, then run this again."
  # The local database's own image already has psql in it
  IMAGE="$(docker inspect supabase_db_marketone --format '{{.Config.Image}}' 2>/dev/null || echo postgres:17-alpine)"
fi

# ── What is there now ────────────────────────────────────────
cd "$REPO"
say "Looking at project $REF"
FOUND="$(db -At <<'SQL'
select 'users ' || count(*) from auth.users;
select 'table ' || n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'f', 'v', 'm') and not c.relispartition
    and n.nspname !~ '^(pg_|_)' and n.nspname not in ('information_schema', 'auth', 'storage', 'realtime', 'vault', 'extensions', 'graphql', 'graphql_public', 'pgsodium', 'pgbouncer', 'supabase_migrations', 'supabase_functions', 'net', 'cron', 'pgmq')
    and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e');
select to_regclass('supabase_migrations.schema_migrations') is not null as has_history \gset
\if :has_history
  select 'applied ' || version || ' ' || md5(coalesce(array_to_string(statements, ''), '')) from supabase_migrations.schema_migrations order by version;
\endif
select 'end';
SQL
)" || stop_with "Could not read the database. Check the password in SUPABASE_DB_URL. Nothing was changed."
[ "$(printf '%s\n' "$FOUND" | tail -1)" = end ] || stop_with "The database gave an incomplete answer. Nothing was changed."

TABLES="$(printf '%s\n' "$FOUND" | sed -n 's/^table //p')"
APPLIED="$(printf '%s\n' "$FOUND" | sed -n 's/^applied //p')"
USERS="$(printf '%s\n' "$FOUND" | sed -n 's/^users //p')"

# Every table and view Lucy's own files create
OURS="$(sed -nE 's/^[[:space:]]*create (or replace )?(unlogged |materialized )?(table|view) (if not exists )?([a-z_]+\.[a-z0-9_]+).*/\5/p' supabase/migrations/*.sql | sort -u)"
STRANGE="$(printf '%s\n' "$TABLES" | grep -v '^$' | grep -vxF -f <(printf '%s\n' "$OURS") || true)"
[ -z "$STRANGE" ] || { say "These are not Lucy's:"; printf '%s\n' "$STRANGE" | sed 's/^/  /'; stop_with "Project $REF holds tables from something else. Use a new, empty project. Nothing was changed."; }

if [ -z "$APPLIED" ]; then
  [ -z "$TABLES" ] || stop_with "Project $REF already has tables with Lucy's names, but they were not made by this script. Use a new, empty project. Nothing was changed."
  [ "$USERS" = 0 ] || stop_with "Project $REF already has $USERS account(s), so it may belong to another app. Use a new, empty project. Nothing was changed."
fi

PENDING=""; COUNT=0
while read -r version sum; do
  [ -n "$version" ] || continue
  file="$(ls supabase/migrations/"$version"_*.sql 2>/dev/null | head -1 || true)"
  [ -n "$file" ] || stop_with "Project $REF has a change ($version) that is not in supabase/migrations. It may belong to another app, or this copy of Lucy is older than the database. Nothing was changed."
  [ "$(md5 -q "$file")" = "$sum" ] || stop_with "$file was edited after it was sent to $REF, so the database still has the older version. Put the difference in a new migration file. Nothing was changed."
done <<EOF
$APPLIED
EOF
for file in supabase/migrations/*.sql; do
  version="$(basename "$file")"; version="${version%%_*}"
  [[ "$version" =~ ^[0-9]{14}$ ]] || stop_with "$file does not start with a 14-digit version"
  case "
$APPLIED" in *"
$version "*) ;; *) PENDING="$PENDING $file"; COUNT=$((COUNT + 1)) ;; esac
done

# Only addresses that look like one, in lower case, once each
EMAILS="$(printf '%s,%s\n' "${ADMIN_EMAILS:-}" "${ALLOWED_EMAILS:-}" | tr ',;' '\n\n' | tr '[:upper:]' '[:lower:]' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -E "^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$" | sort -u || true)"
[ -n "$EMAILS" ] || stop_with "ADMIN_EMAILS in .env holds no complete email address."

say ""
say "Project          $REF"
say "Accounts there   $USERS"
say "Table changes    $COUNT to add, $(printf '%s\n' "$APPLIED" | grep -c . || true) already there"
say "Reference data   $(ls supabase/seeds/*.sql | wc -l | tr -d ' ') files, added or brought up to date"
say "Sign-ups         by invite only, plus $(printf '%s\n' "$EMAILS" | grep -c .) address(es) from ADMIN_EMAILS and ALLOWED_EMAILS"
if [ -n "$CHECK" ]; then say ""; say "Check only: nothing was changed."; exit 0; fi
say ""
printf 'Send this to project %s? Type yes to go ahead: ' "$REF"
read -r answer || answer=""
[ "$answer" = yes ] || stop_with "Stopped. Nothing was changed."

# ── Send it ──────────────────────────────────────────────────
TAG="lucy_$(openssl rand -hex 8)"
# Each file goes in whole or not at all, together with its line in the history the Supabase tool also uses
apply_all() {
  local file version name
  say "set client_min_messages = warning;"
  say "create schema if not exists supabase_migrations;"
  say "create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);"
  for file in $PENDING; do
    version="$(basename "$file" .sql)"; name="${version#*_}"; version="${version%%_*}"
    say "\\echo '  table change $version $name'"
    say "begin;"
    cat "$file"; say ""
    printf 'insert into supabase_migrations.schema_migrations (version, name, statements) values (%s, %s, array[$%s$' "'$version'" "'$name'" "$TAG"
    cat "$file"
    printf '$%s$]);\ncommit;\n' "$TAG"
  done
  say "\\echo '  sign-ups by invite only'"
  say "begin;"
  say "insert into public.signup_settings (id, mode, allowed_emails) values (true, 'invite', string_to_array('$(printf '%s\n' "$EMAILS" | paste -sd ',' -)', ','))"
  say "  on conflict (id) do update set mode = excluded.mode, allowed_emails = excluded.allowed_emails;"
  say "commit;"
  for file in supabase/seeds/*.sql; do
    say "\\echo '  reference data $(basename "$file")'"
    say "begin;"; cat "$file"; say ""; say "commit;"
  done
  say "notify pgrst, 'reload schema';"
  say "select 'sign-ups are ' || mode from public.signup_settings;"
}
HASH="$(database_files_hash)"
apply_all | db -At || stop_with "It stopped at the line above. Finished files stay in place and that one was undone, so it is safe to run this again once it is fixed."

# live.sh compares this with the files, to say when the app is ahead of the database
mkdir -p "$DATA"; printf '%s %s\n' "$REF" "$HASH" > "$DATA/database-sent"
say ""
say "Done. Project $REF is ready, and only listed or invited people can make an account."
