# Cloudflare UAT Deployment and Verification

MOGA maintains a reusable Cloudflare UAT environment connecting **Studio Web** and **MOGA Hub** end-to-end without touching production (`moga-web`, `moga-hub`, `app.trymoga.app`, `hub.trymoga.app`), WorkOS Production, or Pancake Live.

> **Production promotion is a separate decision.** Nothing in the UAT configs, scripts, or GitHub Actions workflow deploys to, migrates, or accesses production resources or credentials.

## Topology and Isolation

| Surface          | Worker service | Custom domain                 | Config                   |
| ---------------- | -------------- | ----------------------------- | ------------------------ |
| Studio Web (UAT) | `moga-web-uat` | `https://uat-app.trymoga.app` | `web/wrangler.uat.jsonc` |
| MOGA Hub (UAT)   | `moga-hub-uat` | `https://uat-hub.trymoga.app` | `hub/wrangler.uat.jsonc` |

- **Cloudflare account:** `332e72d480d7cb3e60ee671d3ca0cad0` (shared account; isolated Workers, bindings, and custom domains).
- **Fixed custom domains only:** Both UAT Workers bind solely to their fixed custom domains (`uat-app.trymoga.app` and `uat-hub.trymoga.app`) with `"workers_dev": false` and `"preview_urls": false`.
- **No Cloudflare Access gate (invite-only via WorkOS Staging AuthKit):** Testers reach `https://uat-app.trymoga.app` directly with no Cloudflare Access gate. To keep UAT invite-only without adding an in-app admission system, disable public signups in WorkOS Staging AuthKit and invite tester emails via WorkOS Staging ([WorkOS AuthKit Hosted UI docs](https://workos.com/docs/authkit/hosted-ui.md)). After a tester registers and signs in, UAT staff can find them with `hub_users` and grant a time-limited test plan via `hub_plan`.
- **D1 & R2:** Explicit bindings `DB` → D1 database `moga-hub-uat` (ID injected from `MOGA_UAT_D1_DATABASE_ID`, never implicitly provisioned) and `BLOBS` → R2 bucket `moga-hub-uat`.
- **Durable Objects:** Per-Worker `ROOMS` (`Room`), `SPACES` (`Space`), and `TALLIES` (`Tally`) owned solely by `moga-hub-uat`.
- **Rate limits:** Separate Cloudflare rate-limit namespaces (`2002` / `2003`) so UAT traffic never shares limits with production (`1002` / `1003`).
- **Search indexing & telemetry:** Both UAT Workers send `x-robots-tag: noindex, nofollow`, and UAT Studio Web skips production PostHog telemetry.
- **No production fallback:** `web/src/hub-config.ts`, `web/src/moga.ts`, and `web/vite.config.ts` wire `ops/hub-session.ts` directly via `setHubUrl()` and fail both the Vite build and browser boot if a UAT build or UAT host (`uat-app.trymoga.app`, `uat-*.trymoga.app`) is missing `VITE_MOGA_HUB_URL` or points at `https://hub.trymoga.app`. `scripts/uat-config.ts` explicitly rejects production D1 IDs, production WorkOS IDs, production routes, and production hosts.

## Configuration

### 1. GitHub `uat` Environment (Repository Settings → Environments → `uat`)

Restrict deployment branches on the `uat` environment to `main` only.

| Kind     | Name                       | Required                          | Purpose                                                                                                                                                                                                                                                                                   |
| -------- | -------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Secret   | `CLOUDFLARE_API_TOKEN`     | Yes (real deploys)                | Cloudflare API token scoped to account `332e72d480d7cb3e60ee671d3ca0cad0` and zone `trymoga.app` with the four permissions in [Cloudflare API token](#cloudflare-api-token). Never store production secrets here.                                                                         |
| Variable | `MOGA_UAT_D1_DATABASE_ID`  | Yes (GitHub deploys and dry runs) | UUID of the pre-provisioned `moga-hub-uat` D1 database.                                                                                                                                                                                                                                   |
| Variable | `WORKOS_STAGING_CLIENT_ID` | Yes (GitHub deploys and dry runs) | Public WorkOS **Staging** AuthKit client ID (`client_...`), mapped to `WORKOS_CLIENT_ID` on `moga-hub-uat`.                                                                                                                                                                               |
| Variable | `WORKOS_STAGING_ADMIN_ORG` | Optional                          | Public WorkOS **Staging** organization ID (`org_...`), mapped to `HUB_ADMIN_ORG` on `moga-hub-uat`. Members with the `org-moga-admin` role in this Staging org act as UAT Hub staff (including granting manual time-limited test plans via `hub_plan`). Never set to production's org ID. |

### Cloudflare API token

The `deploy` job runs Wrangler 4 with this token for three things only: `wrangler d1 migrations apply moga-hub-uat --remote`, `wrangler deploy` of `moga-hub-uat` (Durable Objects, cron, rate limits, D1/R2 bindings, custom domain `uat-hub.trymoga.app`) and `wrangler deploy` of `moga-web-uat` (static assets, Browser Rendering binding, custom domain `uat-app.trymoga.app`). Stale checks and smoke checks use public HTTPS and need no token. Create a **custom token** with exactly:

| Scope   | Permission         | Level | Why                                                                                                                                 |
| ------- | ------------------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Account | Workers Scripts    | Edit  | Upload both Workers and their assets; their bindings, Durable Object classes, crons and custom-domain records go with the upload.   |
| Account | D1                 | Edit  | Apply `hub/migrations` to the `moga-hub-uat` database.                                                                              |
| Account | Workers R2 Storage | Read  | Wrangler's resource check looks up the `moga-hub-uat` bucket before it binds it (a deploy of an existing Worker passes without it). |
| Zone    | Workers Routes     | Edit  | Attach and keep the `uat-hub` / `uat-app.trymoga.app` custom domains.                                                               |

Resources: **Account Resources** → Include → Specific account → `332e72d480d7cb3e60ee671d3ca0cad0`; **Zone Resources** → Include → Specific zone → `trymoga.app`. No client IP filter (GitHub-hosted runners have no fixed IPs). Not needed: Account Settings, User Details, Memberships, Workers KV, Workers Tail, DNS, Browser Rendering (the account id is in the config, and a binding needs no permission on the bound resource). Classic tokens cannot be narrowed to one Worker, so Workers Scripts › Edit reaches every Worker in the account, production included: keep this token only in the `uat` environment (deployment branches limited to `main`), separate from the token used for production deploys.

`scripts/uat-cloudflare-token-wizard.sh` walks through creating it in the dashboard and saving it. `scripts/uat-cloudflare-token.sh` does the saving alone: it checks the token read-only against the Worker settings, the D1 database, the R2 bucket and the zone's routes, then runs `gh secret set CLOUDFLARE_API_TOKEN --env uat` (`pbpaste | scripts/uat-cloudflare-token.sh`, `--check-only` to only check, `--deploy` to start Deploy UAT on `main` afterwards).

### 2. Cloudflare Worker Secrets on `moga-hub-uat` (Kept Outside GitHub)

Do **not** grant GitHub Actions access to WorkOS API keys, webhook secrets, or Pancake signing keys. Inject them directly into `moga-hub-uat` as Cloudflare Worker Secrets (via Cloudflare Dashboard → Workers → `moga-hub-uat` → Settings → Variables and Secrets, or `wrangler secret put <NAME> --config hub/wrangler.uat.jsonc`):

- **WorkOS Staging (required for organizations, `org-moga-admin` staff roles, `hub_plan`, and membership webhooks):**
  - `WORKOS_API_KEY`: WorkOS **Staging** API key (`sk_test_...`). Without this Worker Secret, `moga-hub-uat` cannot verify `org-moga-admin` memberships or manage WorkOS Staging organizations.
  - `WORKOS_WEBHOOK_SECRET`: Signing secret for the WorkOS **Staging** webhook endpoint.
  - `HUB_ADMIN_TOKEN` _(optional break-glass only)_: Separate UAT-only admin token if ever needed.
- **Waffo Pancake Test Mode (optional; test-only, never Pancake Live):**
  - Worker Secrets: `WAFFO_TEST_PRIVATE_KEY`, `WAFFO_TEST_WEBHOOK_PUBLIC_KEY`.
  - Worker Variables (preserved across deploys by `"keep_vars": true` in `hub/wrangler.uat.jsonc`): `WAFFO_TEST_MODE=true`, `WAFFO_TEST_MERCHANT_ID`, `WAFFO_TEST_STORE_ID`, `WAFFO_TEST_PRODUCTS` (or the six `WAFFO_TEST_PRODUCT_<PLAN>_<INTERVAL>` vars), and optional `WAFFO_TEST_ALLOW_USERS`. `WAFFO_ORG_CHECKOUT=on` (organizations may buy) is set in `hub/wrangler.uat.jsonc`.
  - Until `WAFFO_TEST_MODE` and all required Test Mode credentials/products are set, `/v1/billing/test/checkout` and `/v1/webhooks/waffo/test` safely return `503`.
- **Live billing rehearsed against Waffo Test Mode (optional; [billing-live](decisions/hub.md#billing-live)):** UAT runs production's live billing code with Test Mode keys, never Pancake Live ones.
  - Worker Variables: `WAFFO_LIVE_ENV=test`, `WAFFO_LIVE_CHECKOUT=on`, optional `WAFFO_LIVE_ALLOW_USERS`. With `WAFFO_LIVE_ENV=test` the Hub uses the Test Mode credentials and products above for any `WAFFO_LIVE_*` left unset, so no key is copied.
  - Optional Worker Secret `STAFF_EMAIL`: who is emailed when a payment's amount is off ([runbook](billing-runbook.md)); the endpoint must be subscribed to `subscription.payment_succeeded`.
  - Until the Test Mode set is complete, `/v1/billing/checkout`, `/v1/billing/cancel`, `/v1/billing/portal` and `/v1/webhooks/waffo` return `503`.

### 3. External Staging Callback & Webhook Endpoints

- **WorkOS Staging AuthKit:**
  - Ensure **Device Authorization Grant** is enabled for `WORKOS_STAGING_CLIENT_ID` (sign-in uses OAuth device flow via `/v1/auth/device` and `/v1/auth/token`, so Studio Web requires no browser OAuth redirect callback for sign-in).
  - Ensure your chosen staging sign-in providers (e.g. Google / GitHub / email) are enabled in WorkOS Staging.
  - For `org-moga-admin` staff access, create the Staging admin organization, assign the `org-moga-admin` role to staff members, set its org ID in `WORKOS_STAGING_ADMIN_ORG`, and inject the Staging `WORKOS_API_KEY` into `moga-hub-uat` Worker Secrets.
  - For WorkOS organization invitations, ensure WorkOS Staging's AuthKit invitation / sign-in redirect settings are valid for your staging AuthKit domain.
  - Register the WorkOS **Staging** webhook pointing to:
    `https://uat-hub.trymoga.app/v1/workos/events`
    subscribed to `organization_membership.*` events.
- **Waffo Pancake Test Mode (when testing checkout/webhooks):**
  - Register the Test Mode webhook pointing to:
    `https://uat-hub.trymoga.app/v1/webhooks/waffo/test`.
  - To rehearse live billing instead, point it at `https://uat-hub.trymoga.app/v1/webhooks/waffo` (each endpoint takes only the orders its own checkouts made).

## Invite-Only Onboarding and Manual Time-Limited Test Plans (No Real Card Required)

Access-free invite-only onboarding uses WorkOS Staging AuthKit's built-in disabled public signups plus invited-email registration ([WorkOS AuthKit Hosted UI](https://workos.com/docs/authkit/hosted-ui.md)) — no additional in-app admission feature or Cloudflare Access gate is required.

Separate from Waffo Pancake Test Mode checkout, UAT staff in `WORKOS_STAGING_ADMIN_ORG` with the `org-moga-admin` role can list signed-in UAT accounts with `hub_users` and grant manual time-limited test plans with `hub_plan` (CLI or MCP) — **no card or payment checkout required**:

1. Sign in to UAT Hub as a WorkOS Staging staff user (`org-moga-admin` in `WORKOS_STAGING_ADMIN_ORG`):
   ```sh
   export MOGA_HUB_URL=https://uat-hub.trymoga.app
   export MOGA_HOME="$HOME/.moga-uat"
   moga hub-sign-in --wait
   ```
2. After the invited tester registers and signs in on `https://uat-app.trymoga.app`, look up their user ID with `hub_users` and grant a time-limited personal or organization plan with `hub_plan` (for example, `pro` with an expiry date, or `team` with seats for an org):
   ```sh
   # Look up signed-in UAT accounts
   moga hub-users
   # Personal time-limited plan
   moga hub-plan "$TEST_UAT_USER_ID" pro --until 2027-01-31T00:00:00Z
   # Organization seats for testing WorkOS Staging invitations
   moga hub-plan "$TEST_UAT_ORG_ID" team --seats 5 --until 2027-01-31T00:00:00Z
   ```
   Set `TEST_UAT_USER_ID` and `TEST_UAT_ORG_ID` to the IDs you intend to grant. Both operations are also available via MCP with the same UAT Hub URL and MOGA home.
3. **Use a separate test user for Pancake Test Mode checkout:** manual plans live on the user's `PlanRecord` and take precedence over Pancake Test Mode subscriptions (`hub/billing.ts` returns `409` if a user with an active staff-set paid plan tries Test Mode checkout). Keep one test account for staff-granted `hub_plan` verification and a separate test account (without an active staff-set paid plan) for Pancake sandbox checkout.

## Deployment Workflow (`.github/workflows/deploy-uat.yml`)

Studio Web builds in a job without deployment credentials. That job pins the commit to deploy, takes the packaged Studio and the Wasm that commit's push CI built (`ui-perf`'s `web-parts`, kept for a day), makes the site of them, and passes it to the UAT deployment job. When there are none, for an older commit or a push that left the Studio alone, it builds them itself, which takes about 15 minutes.

- **Source branch:** UAT tracks `feature/wgpu`, the integration branch whose work UAT accepts. `main` holds the released line; deploying it would replace UAT with an older Hub and Studio, such as one that rejects TSX layer packages. GitHub runs `workflow_run` from the default branch's copy of the workflow, so `main` and `feature/wgpu` keep the same `deploy-uat.yml`.
- **Automatic deploys:** Triggered via `workflow_run` after `moga-ci` completes with `conclusion == 'success'` on a trusted `push` to `feature/wgpu` (never `pull_request`, never forks). Checks out the exact `workflow_run.head_sha` that passed CI.
- **Manual deploys:** Run **Actions → Deploy UAT → Run workflow** from branch `main` or `feature/wgpu`:
  - `ref`: optional commit SHA or ref on `feature/wgpu` (default its head; verified via `git merge-base --is-ancestor <sha> origin/feature/wgpu`).
  - `dry_run`: run config guards, Studio Web UAT build + bundle verification, and `wrangler deploy --dry-run` without touching Cloudflare.
  - `allow_rollback`: emergency use only. Supply the full SHA of an earlier commit on `feature/wgpu` to roll back both Workers together. The final check confirms the target is still an ancestor of the remote head.
- **Serialization & stale-run protection:** The `deploy` job uses `concurrency: { group: deploy-uat, cancel-in-progress: false }`. While holding the lock, `scripts/uat-deploy.ts check-stale` reads `GET https://uat-hub.trymoga.app/` (`env: "uat"`, `sha`) and compares the target's ancestry with that live commit. If a delayed `workflow_run` is older than the live Hub SHA or both Workers already serve the target, it exits cleanly without rolling back UAT.
- **Final check:** Immediately before migration, the workflow checks the latest push CI for the exact commit and re-reads the remote `feature/wgpu` head. When the head is a later commit, the target is still deployed if no later push started `moga-ci` (they changed documents alone, which `ci.yml`'s `paths` leaves out): no other run would deploy it. A stale target or missing, pending or failed CI leaves UAT unchanged. The same rule applies to normal manual runs. GitHub API errors fail the job before migration. A run that deploys nothing still ends green, with one more job, `Nothing deployed`: its warning says why, on the run's page and in its summary. Smoke checks compare the Hub root SHA and the Web `x-moga-deploy-sha` header with the same target. Test unmerged changes locally or in an isolated environment. Never deploy a feature branch directly to shared UAT.
- **Deploy order:**
  1. Dry-run Hub config & bundle validation (`migrate-hub --dry-run --require-config`, `deploy-hub --dry-run`).
  2. Build UAT Studio Web (`build-web`, which verifies `https://uat-hub.trymoga.app` and the fallback guard in `web/dist`) + `deploy-web --dry-run`.
  3. Apply D1 migrations to `moga-hub-uat` only (`migrate-hub`).
  4. Deploy `moga-hub-uat` (`deploy-hub`) with `MOGA_DEPLOY_SHA`, `WORKOS_CLIENT_ID` (from `WORKOS_STAGING_CLIENT_ID`), and optional `HUB_ADMIN_ORG` (from `WORKOS_STAGING_ADMIN_ORG`).
  5. Deploy `moga-web-uat` (`deploy-web`) with `MOGA_DEPLOY_SHA`.
  6. Run automated post-deploy UAT smoke checks (`smoke`) against `https://uat-hub.trymoga.app` and `https://uat-app.trymoga.app`.

### Local Dry Run (No Cloudflare Mutations)

```sh
node scripts/uat-deploy.ts migrate-hub --dry-run
node scripts/uat-deploy.ts deploy-hub --dry-run
node scripts/uat-deploy.ts build-web
node scripts/uat-deploy.ts deploy-web --dry-run
```

## Runtime Verification Checklist

Run these checks after the first UAT deploy (and whenever auth, organizations, or billing changes):

1. **Automated smoke check (CLI or CI):**

   ```sh
   node scripts/uat-deploy.ts smoke --sha <deployed-sha>
   ```

   Confirms `https://uat-hub.trymoga.app` identity + `noindex` + exact SHA, D1 `/v1/packages`, CORS preflight (`PATCH` + `x-moga-space`), WorkOS client wiring, Pancake Test Mode gating, `https://uat-app.trymoga.app` HTML + SHA header + served UAT Hub bundle, `no-transform` on `/stage.html` and `/engine.html`, and `/relay/*` origin checks.

2. **Browser isolation check:**
   - Open `https://uat-app.trymoga.app` with DevTools Network tab open.
   - Verify the Studio boots, `window.mogaHubUrl === "https://uat-hub.trymoga.app"`, and **zero** requests go to `https://hub.trymoga.app` or `https://app.trymoga.app`.

3. **Sign-in with WorkOS Staging:**
   - Open **Settings → 账号** in UAT Studio Web and start sign-in (`hub_sign_in`).
   - Confirm the device-flow request goes to `https://uat-hub.trymoga.app/v1/auth/device` and opens the WorkOS **Staging** verification URL.
   - Complete sign-in with a WorkOS Staging test user; confirm `hub_me` succeeds, profile/plan loads from `moga-hub-uat`, and signing out + signing back in works cleanly.

4. **Staff role & manual time-limited test plans (`WORKOS_STAGING_ADMIN_ORG` + `WORKOS_API_KEY`):**
   - Sign in as a staff user with `org-moga-admin` in `WORKOS_STAGING_ADMIN_ORG` and confirm `hub_me` reports `staff: true`.
   - Use `hub_plan` against `MOGA_HUB_URL=https://uat-hub.trymoga.app` to set a time-limited plan on a tester's account (no card required) and confirm the tester sees the updated plan in Studio Web.

5. **Organization interactions with WorkOS Staging (requires `WORKOS_API_KEY` + `WORKOS_WEBHOOK_SECRET` secrets on `moga-hub-uat`):**
   - In **Settings → 账号 → 组织**, create a staging organization (`POST /v1/orgs`), verify it appears in WorkOS Staging and in `hub_orgs`.
   - Rename the organization (`PATCH /v1/orgs/<id>`) from the browser to confirm CORS preflight succeeds.
   - Grant temporary Team seats via `hub_plan`, then test inviting a second WorkOS Staging user, revoking an invitation, changing member roles, and verifying WorkOS webhook delivery (`POST https://uat-hub.trymoga.app/v1/workos/events`) updates memberships immediately.
   - Clean up by deleting the empty test organization.

6. **Cloud save, live sync, and Marketplace on UAT:**
   - Create a project in UAT Studio Web, save to cloud (`cloud_save`), and verify the copied project link points to `https://uat-app.trymoga.app/?project=...`.
   - Open the project in a second tab to confirm live sync connects via `wss://uat-hub.trymoga.app/v1/rooms/...`.

7. **Waffo Pancake Test Mode only (when Test Mode vars/secrets are set on `moga-hub-uat`):**
   - Sign in as an allowed UAT test user (with no active manual paid plan) in **Settings → 账号 → 档位** and confirm Test Mode controls appear only when `WAFFO_TEST_MODE` is enabled and all six test `PROD_…` IDs are configured.
   - Start a Test Mode checkout (`POST /v1/billing/test/checkout`), complete a test payment in Waffo Test Mode (no real card), and verify the signed webhook reaches `https://uat-hub.trymoga.app/v1/webhooks/waffo/test` and updates the user's test plan in `hub_me`.
   - Verify no Pancake Live credentials exist on UAT and live production billing remains unaffected.
8. **Live billing rehearsal (when the `WAFFO_LIVE_*` set above points at Waffo Test Mode):**
   - Sign in as a listed user, subscribe from **Settings → 账号 → 档位** (`hub_checkout`), pay with a Waffo test card, and check `hub_me` shows the plan with `billing.mode: live`.
   - Cancel (`hub_cancel_plan`): the plan stays until the period ends; open the portal (`hub_billing_portal`) and take the cancellation back.
   - Set `WAFFO_LIVE_CHECKOUT=off`: checkout is refused while the subscription, cancelling and the portal keep working.
