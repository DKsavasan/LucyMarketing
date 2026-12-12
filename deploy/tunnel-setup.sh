#!/usr/bin/env bash
# First-time setup of the free Cloudflare Tunnel for https://app.heylucy.app. Run it once; running it again is harmless.
#
# It can create exactly two things on Cloudflare: one tunnel named lucy-ads and one DNS record, app.heylucy.app.
# Both only when they do not exist. It never overwrites, changes or deletes anything, and it never touches heylucy.app,
# www.heylucy.app, the Worker "heylucy" or the domain's email records. It takes a picture of those before and after and compares.
#   deploy/tunnel-setup.sh          asks before it creates anything
#   deploy/tunnel-setup.sh --check  looks and reports, creates nothing
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=lib.sh
source ./lib.sh

CHECK=""
case "${1:-}" in "") ;; --check) CHECK=1 ;; *) stop_with "Usage: deploy/tunnel-setup.sh [--check]" ;; esac
CERT="$CF_HOME/cert.pem"
mkdir -p "$DATA"

# ── Signed in, with the right domain ─────────────────────────
need cloudflared "cloudflared is not installed. Run: brew install cloudflared"
need node "Node is not installed."
need dig "dig is missing. It normally comes with macOS."
[ -f "$CERT" ] || stop_with "This Mac is not signed in to Cloudflare yet. Run this, and choose heylucy.app on the page that opens:

  cloudflared tunnel login

Then run deploy/tunnel-setup.sh again."

# The sign-in file holds the domain's number and a key. Both stay inside this script
from_cert() { CERT="$CERT" FIELD="$1" node -e '
  const block = /-----BEGIN ARGO TUNNEL TOKEN-----([\s\S]+?)-----END/.exec(require("fs").readFileSync(process.env.CERT, "utf8"));
  console.log(block ? JSON.parse(Buffer.from(block[1].replace(/\s/g, ""), "base64").toString())[process.env.FIELD] ?? "" : "");' 2>/dev/null || true; }
ZONE_ID="$(from_cert zoneID)"
[[ "$ZONE_ID" =~ ^[0-9a-f]{32}$ ]] || stop_with "The sign-in file $CERT could not be read. Run cloudflared tunnel login again and choose heylucy.app."
# Reading only: this is the one place that talks to Cloudflare's API directly, and it only ever sends GET. The key goes in through stdin
cf_read() { printf 'header = "Authorization: Bearer %s"\n' "$(from_cert apiToken)" | curl -sS -m 20 -G -K - "https://api.cloudflare.com/client/v4$1" 2>/dev/null || true; }
answer() { node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { try { const r = JSON.parse(s); if (r.success) console.log(new Function("r", "return " + process.argv[1])(r.result)); } catch {} });' "$1"; }

# cloudflared puts the record in whichever domain was chosen at sign-in, even when the name belongs to another one.
# So the domain has to be certain before anything is created.
ZONE_NAME="$(cf_read "/zones/$ZONE_ID" | answer 'r.name')"
if [ -z "$ZONE_NAME" ]; then
  say "Cloudflare does not let this sign-in read the domain's name, so please confirm it."
  printf 'Which domain did you choose on the Cloudflare page? Type it: '
  read -r ZONE_NAME || ZONE_NAME=""
fi
[ "$ZONE_NAME" = "$ZONE" ] || stop_with "This Mac is signed in for \"$ZONE_NAME\", not $ZONE. Nothing was created.
Move $CERT to the Trash, run cloudflared tunnel login again and choose heylucy.app."
say "Signed in for    $ZONE"

# ── A picture of everything that must stay as it is ──────────
NS="$(name_server)"; [ -n "$NS" ] || stop_with "Could not find the name server of $ZONE. Check the internet connection."
# The page's fingerprint, or a note when the page itself differs from one visit to the next
page() {
  local a b file="$DATA/page.tmp"
  a="$(curl -sS -m 30 -o "$file" -w '%{http_code} %{redirect_url}' "$1" 2>/dev/null || true) $(shasum -a 256 < "$file" | cut -c1-64)"
  b="$(curl -sS -m 30 -o "$file" -w '%{http_code} %{redirect_url}' "$1" 2>/dev/null || true) $(shasum -a 256 < "$file" | cut -c1-64)"
  rm -f "$file"
  if [ "$a" = "$b" ]; then printf '%s' "$a"; else printf '%s changes on every visit' "${a% *}"; fi
}
picture() {
  local name type
  for name in "$ZONE" "www.$ZONE"; do for type in A AAAA CNAME MX TXT NS CAA; do printf '%s %s: %s\n' "$name" "$type" "$(ask_dns "$NS" "$name" "$type" | paste -sd ' ' -)"; done; done
  for name in "_dmarc.$ZONE TXT" "autodiscover.$ZONE CNAME" "selector1._domainkey.$ZONE CNAME" "selector2._domainkey.$ZONE CNAME"; do
    # shellcheck disable=SC2086
    printf '%s: %s\n' "$name" "$(ask_dns "$NS" $name | paste -sd ' ' -)"
  done
  for name in "https://$ZONE" "https://www.$ZONE"; do printf '%s: %s\n' "$name" "$(page "$name")"; done
}
picture > "$DATA/heylucy-before.txt"
grep -q "^https://$ZONE: [23]" "$DATA/heylucy-before.txt" || stop_with "https://$ZONE does not answer right now, so a change to it could not be noticed. Nothing was created. Try again later."
say "Pictured         $ZONE and www.$ZONE, pages and DNS"

# ── What exists already ──────────────────────────────────────
# With a settings file of its own, so one that another project keeps in ~/.cloudflared has no say here
printf 'no-autoupdate: true\n' > "$DATA/plain.yml"
tunnel_cmd() { cloudflared_clean tunnel --config "$DATA/plain.yml" --origincert "$CERT" "$@"; }
find_tunnel() {
  local list
  list="$(tunnel_cmd list --name "$TUNNEL_NAME" --output json 2>/dev/null)" || return 1
  printf '%s' "$list" | NAME="$TUNNEL_NAME" node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { for (const t of JSON.parse(s || "null") ?? []) if (t.name === process.env.NAME && (!t.deleted_at || t.deleted_at.startsWith("0001"))) console.log(t.id); });'
}
ID="$(find_tunnel)" || stop_with "Cloudflare did not answer when asked for the list of tunnels. Nothing was created."
[ "$(printf '%s' "$ID" | grep -c . || true)" -le 1 ] || stop_with "There is more than one tunnel named $TUNNEL_NAME. Nothing was created."
if [ -n "$ID" ] && [ ! -f "$CF_HOME/$ID.json" ]; then
  stop_with "A tunnel named $TUNNEL_NAME exists, but its key is not on this Mac, so it may have been made elsewhere. Nothing was created.
If it is yours, fetch the key with this and run deploy/tunnel-setup.sh again:

  cloudflared tunnel token --cred-file $CF_HOME/$ID.json $TUNNEL_NAME"
fi

# "free", "ours" or "taken"
address_state() {
  local records seen
  records="$(cf_read "/zones/$ZONE_ID/dns_records?name=$APP_HOST" | answer 'r.length + " " + r.map((x) => x.type + ":" + x.content).join(" ")')"
  seen="$(ask_dns "$NS" "$APP_HOST" A)$(ask_dns "$NS" "$APP_HOST" AAAA)$(ask_dns "$NS" "$APP_HOST" CNAME)$(ask_dns "$NS" "$APP_HOST" TXT)$(ask_dns "$NS" "$APP_HOST" MX)"
  if [ -n "$records" ]; then
    if [ -n "$ID" ] && [ "$records" = "1 CNAME:$ID.cfargotunnel.com" ]; then say ours
    elif [ "${records%% *}" = 0 ] && [ -z "$seen" ]; then say free
    else say taken; fi
  elif [ -z "$seen" ]; then say free
  elif [ -n "$ID" ] && [ "$(cat "$DATA/address-added" 2>/dev/null || true)" = "$ID" ]; then say ours
  else say taken; fi
}
STATE="$(address_state)"
[ "$STATE" != taken ] || stop_with "$APP_HOST is already in use and does not point to this tunnel. Nothing was created or changed.
Look at it in the Cloudflare dashboard under $ZONE > DNS. If it is left over and yours, remove that one record by hand and run this again."

say "Tunnel           $TUNNEL_NAME $([ -n "$ID" ] && echo "exists" || echo "will be created")"
say "Address          $APP_HOST $([ "$STATE" = ours ] && echo "already points to it" || echo "is unused and will point to it")"
if [ -n "$CHECK" ]; then say ""; say "Check only: nothing was created."; exit 0; fi

if [ -z "$ID" ] || [ "$STATE" = free ]; then
  say ""
  printf 'Create only what is listed above? Type yes to go ahead: '
  read -r reply || reply=""
  [ "$reply" = yes ] || stop_with "Stopped. Nothing was created."
fi

# ── Create what is missing ───────────────────────────────────
if [ -z "$ID" ]; then
  tunnel_cmd create "$TUNNEL_NAME" || stop_with "The tunnel could not be created. Nothing else was done."
  ID="$(find_tunnel)" || ID=""
  [ -n "$ID" ] && [ -f "$CF_HOME/$ID.json" ] || stop_with "The tunnel was created, but its key did not arrive in $CF_HOME. Run this again."
fi
chmod 600 "$CF_HOME/$ID.json"
printf '%s\n' "$ID" > "$TUNNEL_ID_FILE"
write_tunnel_file "$ID"
check_tunnel_file
say "Wrote            deploy/tunnel.yml, with background jobs and the health page closed"

if [ "$STATE" = free ]; then
  # Never with the overwrite option: if the name was taken in the meantime, Cloudflare refuses and everything stays as it was
  OUT="$(tunnel_cmd route dns "$ID" "$APP_HOST" 2>&1)" || { say "$OUT"; stop_with "Cloudflare did not add $APP_HOST. Nothing existing was changed."; }
  case " $OUT " in
    *" $APP_HOST is already"*|*" $APP_HOST which "*) printf '%s\n' "$ID" > "$DATA/address-added" ;;
    *) say "$OUT"; stop_with "The answer above does not name exactly $APP_HOST. Check the DNS page of the domain it names and remove the record it added there." ;;
  esac
  say "Added            $APP_HOST"
fi

# ── Nothing else moved ───────────────────────────────────────
picture > "$DATA/heylucy-after.txt"
if ! diff "$DATA/heylucy-before.txt" "$DATA/heylucy-after.txt"; then
  stop_with "Something about $ZONE or www.$ZONE is different from a minute ago; the lines above show what.
This script does not touch either of them, so it may be someone else's change, but look at both before going on."
fi
say "Unchanged        $ZONE and www.$ZONE, pages and DNS"
say ""
say "Done. Put Lucy online with: deploy/live.sh"
