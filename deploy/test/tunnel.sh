#!/usr/bin/env bash
# Tries tunnel-setup.sh with a pretend Cloudflare: cloudflared, curl and dig are replaced by stand-ins that write down what they were asked.
# Nothing here reaches the internet or any account.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; REAL="$(command -v cloudflared)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
UUID=11111111-2222-3333-4444-555555555555
ok() { printf 'ok    %s\n' "$1"; }
bad() { printf 'WRONG %s\n%s\n' "$1" "${2:-}"; exit 1; }
mkdir -p "$WORK/bin" "$WORK/repo/deploy" "$WORK/repo/scripts" "$WORK/repo/apps/web/src"
cp "$REPO"/deploy/*.sh "$REPO/deploy/tunnel.template.yml" "$REPO/deploy/public-api.txt" "$WORK/repo/deploy/"; cp "$REPO/scripts/env.sh" "$WORK/repo/scripts/"

cat > "$WORK/bin/cloudflared" <<S
#!/bin/bash
W="$WORK"; all="\$*"
case "\$all" in *ingress*) exec "$REAL" "\$@" ;; esac
echo "\$all" >> "\$W/calls"
env | grep -E 'TUNNEL_|SUPABASE|API_KEY' >> "\$W/leaks"
case "\$all" in
  *" list "*) [ -f "\$W/no-answer" ] && exit 1; if [ -f "\$W/tunnel" ]; then echo '[{"id":"$UUID","name":"lucy-ads","deleted_at":"0001-01-01T00:00:00Z"}]'; else echo null; fi ;;
  *" create lucy-ads") touch "\$W/tunnel"; echo '{}' > "\$HOME/.cloudflared/$UUID.json"; echo "Created tunnel lucy-ads with id $UUID" ;;
  *" route dns $UUID app.heylucy.app") if [ -f "\$W/wrong" ]; then echo "INF Added CNAME app.heylucy.app.other.com which will route to this tunnel"; else echo "CNAME:$UUID.cfargotunnel.com" > "\$W/record"; [ -f "\$W/mover" ] && touch "\$W/moved"; echo "INF Added CNAME app.heylucy.app which will route to this tunnel tunnelID=$UUID"; fi ;;
  *) echo "unexpected: \$all"; exit 9 ;;
esac
S
cat > "$WORK/bin/curl" <<S
#!/bin/bash
W="$WORK"; out=/dev/stdout; url="\${@: -1}"; prev=
for a in "\$@"; do [ "\$prev" = -o ] && out="\$a"; case "\$a" in -X|--request|-d|--data*) echo "\$*" >> "\$W/writes" ;; esac; prev="\$a"; done
case "\$url" in
  *api.cloudflare.com*/dns_records*) cat > /dev/null; [ -f "\$W/no-api" ] && { echo '{"success":false}'; exit; }; if [ -f "\$W/record" ]; then IFS=: read -r t c < "\$W/record"; echo "{\"success\":true,\"result\":[{\"type\":\"\$t\",\"content\":\"\$c\"}]}"; else echo '{"success":true,"result":[]}'; fi ;;
  *api.cloudflare.com*/zones/*) cat > /dev/null; [ -f "\$W/no-api" ] && { echo '{"success":false}'; exit; }; echo "{\"success\":true,\"result\":{\"name\":\"\$(cat "\$W/zone")\"}}" ;;
  https://heylucy.app|https://www.heylucy.app) if [ -f "\$W/moved" ]; then echo new > "\$out"; else echo page > "\$out"; fi; printf '200 ' ;;
  *) echo "unexpected \$url" >> "\$W/writes"; exit 9 ;;
esac
S
cat > "$WORK/bin/dig" <<S
#!/bin/bash
W="$WORK"
case "\$*" in
  *"NS heylucy.app"*) echo ns.example. ;;
  *"@ns.example. heylucy.app A"|*"www.heylucy.app A") echo 192.0.2.1 ;;
  *"app.heylucy.app A") [ -f "\$W/record" ] && echo 192.0.2.2 ;;
esac
exit 0
S
chmod +x "$WORK"/bin/*
setup() { printf '%s\n' "${ANSWERS:-yes}" | env HOME="$WORK/home" PATH="$WORK/bin:$PATH" TUNNEL_FORCE_PROVISIONING_DNS=true ANTHROPIC_API_KEY=secret /bin/bash "$WORK/repo/deploy/tunnel-setup.sh" "$@" 2>&1; }
fresh() { rm -rf "$WORK/home" "$WORK/repo/deploy/.data" "$WORK/repo/deploy/tunnel.yml"; rm -f "$WORK"/{tunnel,record,wrong,mover,moved,no-api,no-answer,calls,writes,leaks}; : > "$WORK/calls"; echo heylucy.app > "$WORK/zone"; mkdir -p "$WORK/home/.cloudflared"
  { echo "-----BEGIN ARGO TUNNEL TOKEN-----"; printf '{"zoneID":"0123456789abcdef0123456789abcdef","accountID":"a","apiToken":"cert-secret"}' | base64; echo "-----END ARGO TUNNEL TOKEN-----"; } > "$WORK/home/.cloudflared/cert.pem"; }
# wants <text in the answer> <create calls allowed> <what> [args]
wants() { local text="$1" made="$2" what="$3" out n; shift 3; out="$(setup "$@" || true)"; n="$(grep -cE ' create | route ' "$WORK/calls" || true)"
  case "$out" in *"$text"*) ;; *) bad "$what" "$out" ;; esac
  [ "$n" = "$made" ] || bad "$what: $n things created, $made allowed" "$out"
  case "$out" in *cert-secret*) bad "$what: the key was printed" ;; esac
  [ ! -e "$WORK/writes" ] || bad "$what: something other than reading" "$(cat "$WORK/writes")"; ok "$what"; }

fresh; rm "$WORK/home/.cloudflared/cert.pem"; wants "cloudflared tunnel login" 0 "not signed in: says what to run"
fresh; echo other.com > "$WORK/zone"; wants 'signed in for "other.com"' 0 "signed in for another domain: stops"
fresh; touch "$WORK/no-api"; ANSWERS="other.com" wants "Nothing was created" 0 "domain unknown and answered wrongly: stops"
fresh; touch "$WORK/no-answer"; wants "did not answer" 0 "Cloudflare does not answer: stops"
fresh; echo "A:203.0.113.9" > "$WORK/record"; wants "already in use" 0 "address taken by something else: stops"
fresh; echo "CNAME:99999999-2222-3333-4444-555555555555.cfargotunnel.com" > "$WORK/record"; touch "$WORK/tunnel"; echo '{}' > "$WORK/home/.cloudflared/$UUID.json"; wants "already in use" 0 "address points to another tunnel: stops"
fresh; touch "$WORK/no-api"; echo "A:203.0.113.9" > "$WORK/record"; ANSWERS="heylucy.app" wants "already in use" 0 "the same when only public DNS can be read"
fresh; touch "$WORK/tunnel"; wants "its key is not on this Mac" 0 "tunnel made elsewhere: stops"
fresh; ANSWERS=no wants "Nothing was created" 0 "no without a yes"
fresh; wants "Check only" 0 "--check creates nothing" --check
fresh; wants "Unchanged        heylucy.app" 2 "first run: one tunnel and one record"
grep -E ' create | route ' "$WORK/calls" | sed -e "s#$WORK#...#g" -e 's/^/        /'
! grep -qE -- '(^| )(-f|--overwrite-dns|--force|delete|cleanup|run)( |$)' "$WORK/calls" || bad "a forbidden option was used"
[ ! -s "$WORK/leaks" ] && ok "cloudflared sees no TUNNEL_ setting and none of Lucy's keys" || bad "leaked" "$(cat "$WORK/leaks")"
: > "$WORK/calls"; wants "already points to it" 0 "second run: creates nothing"
fresh; touch "$WORK/wrong"; wants "does not name exactly" 2 "record landed elsewhere: says so"
fresh; touch "$WORK/mover"; wants "is different from a minute ago" 2 "heylucy.app changed meanwhile: says so"
echo "All good"
