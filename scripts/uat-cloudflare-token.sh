#!/usr/bin/env bash
#
# Checks a Cloudflare API token for the UAT deploy (.github/workflows/deploy-uat.yml) and saves it as the
# CLOUDFLARE_API_TOKEN secret of the GitHub `uat` environment. docs/uat-deployment.md#cloudflare-api-token
# says which permissions the token needs; scripts/uat-cloudflare-token-wizard.sh walks through creating it.
#
#   pbpaste | scripts/uat-cloudflare-token.sh             # token on stdin (never in shell history)
#   CLOUDFLARE_API_TOKEN=... scripts/uat-cloudflare-token.sh --check-only
#   scripts/uat-cloudflare-token.sh --deploy              # also start Deploy UAT on main once it is saved
#
# Options:
#   --check-only   check the token, save nothing
#   --skip-check   save without checking (when api.cloudflare.com is unreachable)
#   --deploy       after saving, run the Deploy UAT workflow on main (needs `gh` signed in)
#   --dry-run-deploy  after saving, run Deploy UAT with dry_run=true instead
#   --repo OWNER/NAME (default humanharness/moga)   --env NAME (default uat)
#
# The checks only read: they never change anything on Cloudflare.

set -euo pipefail

ACCOUNT_ID=332e72d480d7cb3e60ee671d3ca0cad0
ZONE_NAME=trymoga.app
HUB_WORKER=moga-hub-uat
WEB_WORKER=moga-web-uat
D1_NAME=moga-hub-uat
R2_BUCKET=moga-hub-uat
SECRET_NAME=CLOUDFLARE_API_TOKEN
API=https://api.cloudflare.com/client/v4

REPO=humanharness/moga
GH_ENV=uat
CHECK=1
SAVE=1
DEPLOY=""

while (($#)); do
  case "$1" in
    --check-only) SAVE=0 ;;
    --skip-check) CHECK=0 ;;
    --deploy) DEPLOY=real ;;
    --dry-run-deploy) DEPLOY=dry ;;
    --repo) REPO="$2"; shift ;;
    --env) GH_ENV="$2"; shift ;;
    -h | --help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

if [[ -t 1 ]]; then G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; D=$'\033[2m'; N=$'\033[0m'; else G=; Y=; R=; D=; N=; fi
ok() { printf '  %s✓%s %s\n' "$G" "$N" "$1"; }
bad() { printf '  %s✗%s %s\n' "$R" "$N" "$1"; FAILED=1; }
soft() { printf '  %s!%s %s\n' "$Y" "$N" "$1"; }
note() { printf '  %s%s%s\n' "$D" "$1" "$N"; }

need() { command -v "$1" >/dev/null 2>&1 || { echo "needs $1 on PATH" >&2; exit 1; }; }
need curl
((SAVE)) && need gh

# The token: $CLOUDFLARE_API_TOKEN, else stdin, else a hidden prompt.
TOKEN="${CLOUDFLARE_API_TOKEN:-}"
if [[ -z "$TOKEN" ]]; then
  if [[ -t 0 ]]; then
    printf 'Paste the Cloudflare API token (input hidden): '
    read -rs TOKEN
    printf '\n'
  else
    TOKEN=$(cat)
  fi
fi
TOKEN="${TOKEN//[$'\t\r\n ']/}"
[[ -n "$TOKEN" ]] || { echo "no token given" >&2; exit 1; }

# cf PATH prints the HTTP status, and the body into $BODY.
BODY_FILE=$(mktemp)
trap 'rm -f "$BODY_FILE"' EXIT
cf() {
  curl -sS -o "$BODY_FILE" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API$1" 2>/dev/null || echo 000
}
body() { cat "$BODY_FILE"; }
has() { grep -q "$1" "$BODY_FILE"; }

FAILED=0
if ((CHECK)); then
  echo "Checking the token against Cloudflare account $ACCOUNT_ID (read-only):"

  # 1. The token is active. A user token verifies at /user/tokens/verify, an account-owned token at the account.
  s=$(cf /user/tokens/verify)
  [[ "$s" == 200 ]] || s=$(cf "/accounts/$ACCOUNT_ID/tokens/verify")
  if [[ "$s" == 200 ]] && has '"status":"active"'; then ok "token is active"
  elif [[ "$s" == 000 ]]; then echo "cannot reach api.cloudflare.com; re-run with --skip-check to save anyway" >&2; exit 1
  else echo "  ${R}✗${N} token is not valid or not active (HTTP $s): check that it was copied whole" >&2; exit 1; fi

  # 2. Workers Scripts: Edit (deploys both Workers, their assets, Durable Objects, crons and custom domains).
  for w in "$HUB_WORKER" "$WEB_WORKER"; do
    s=$(cf "/accounts/$ACCOUNT_ID/workers/scripts/$w/settings")
    case "$s" in
      200) ok "Workers Scripts: can read Worker $w" ;;
      404) soft "Workers Scripts: the token works, but Worker $w does not exist yet (the first deploy creates it)" ;;
      *) bad "Workers Scripts: cannot read Worker $w (HTTP $s): add Account › Workers Scripts › Edit" ;;
    esac
  done

  # 3. D1: Edit (wrangler d1 migrations apply --remote).
  s=$(cf "/accounts/$ACCOUNT_ID/d1/database?name=$D1_NAME")
  if [[ "$s" == 200 ]] && has "\"name\":\"$D1_NAME\""; then ok "D1: can see database $D1_NAME"
  elif [[ "$s" == 200 ]]; then bad "D1: database $D1_NAME not found in account $ACCOUNT_ID"
  else bad "D1: cannot list databases (HTTP $s): add Account › D1 › Edit"; fi

  # 4. Workers R2 Storage: Read (wrangler checks that the BLOBS bucket exists; it never writes to it).
  s=$(cf "/accounts/$ACCOUNT_ID/r2/buckets/$R2_BUCKET")
  case "$s" in
    200) ok "R2: can see bucket $R2_BUCKET" ;;
    404) bad "R2: bucket $R2_BUCKET does not exist" ;;
    *) soft "R2: cannot read bucket $R2_BUCKET (HTTP $s): add Account › Workers R2 Storage › Read (deploys still work without it once the Worker exists)" ;;
  esac

  # 5. Zone trymoga.app › Workers Routes: Edit (the custom domains uat-hub / uat-app.trymoga.app).
  s=$(cf "/zones?name=$ZONE_NAME&account.id=$ACCOUNT_ID")
  zone_id=$(body | grep -o '"id":"[0-9a-f]\{32\}"' | head -n1 | cut -d'"' -f4 || true)
  if [[ "$s" == 200 && -n "$zone_id" ]]; then
    s=$(cf "/zones/$zone_id/workers/routes")
    if [[ "$s" == 200 ]]; then ok "Workers Routes: can read routes of zone $ZONE_NAME"
    else bad "Workers Routes: cannot read routes of zone $ZONE_NAME (HTTP $s): add Zone › Workers Routes › Edit for $ZONE_NAME"; fi
  else
    bad "zone $ZONE_NAME is not visible to the token: add Zone › Workers Routes › Edit, Specific zone › $ZONE_NAME"
  fi

  note "Edit and Read cannot be told apart without changing something; the dashboard's token summary is the place to confirm 'Edit'."
  if ((FAILED)); then
    echo "${R}The token is missing permissions; nothing was saved.${N}" >&2
    exit 1
  fi
fi

((SAVE)) || { echo "${G}Token looks right (--check-only: nothing saved).${N}"; exit 0; }

gh auth status >/dev/null 2>&1 || { echo "gh is not signed in: run gh auth login" >&2; exit 1; }
printf '%s' "$TOKEN" | gh secret set "$SECRET_NAME" --env "$GH_ENV" --repo "$REPO"
ok "saved $SECRET_NAME in the GitHub '$GH_ENV' environment of $REPO"
note "https://github.com/$REPO/settings/environments"

if [[ -n "$DEPLOY" ]]; then
  dry=false; [[ "$DEPLOY" == dry ]] && dry=true
  gh workflow run deploy-uat.yml --repo "$REPO" --ref main -f dry_run="$dry"
  ok "started Deploy UAT on main (dry_run=$dry)"
  note "follow it: gh run watch --repo $REPO \$(gh run list --repo $REPO --workflow deploy-uat.yml --limit 1 --json databaseId -q '.[0].databaseId')"
fi
