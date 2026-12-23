# Handoff: PR [#2266](https://github.com/HumanHarness/MOGA/issues/2266), organization gifts, payments and deletion

https://github.com/HumanHarness/MOGA/pull/2266 · branch `claude/org-gift` · base `feature/wgpu`
**Merged on 23 December 2026 at 03:53 UTC and live on UAT.** The text below was written before that. Still to do: confirm that the backup in step 5 was taken (if not, D1 Time Travel can still reach a time before the merge), then steps 7 and 8.
Pushed head: `a72cc515f`, on base `4b9c38275`. It passed the full pre-push hook. Nobody has reviewed it independently yet. **Do not merge the earlier heads** (`1344cbb43`, `261970238`): they can delete an organization somebody paid for.

## Goal

Staff can give a person an organization with seats, free, with an optional end date. Along the way the PR fixes organization payments: money that arrives is applied or put in front of a person, never dropped; nobody pays twice; a paid organization is never deleted as unpaid. The two known gaps below are the exceptions.
Out of scope: opening real payments. What that needs is in [#2414](https://github.com/HumanHarness/MOGA/issues/2414).

## State

`a72cc515f` adds, on top of `1344cbb43`:

- Only its owner deletes an organization. Listing changes nothing, and a late payment still opens an old unpaid one.
- Deleting (`hub/org-delete.ts`) marks the organization first, only if nothing changed since it was read, then cancels every order the Hub knows may charge. If one cannot be canceled, the mark is undone and it answers an error. Waffo's own 503 counts as "could not cancel".
- If WorkOS fails after that, the organization stays deleted for its owner. A row `delete:<org id>` in `org_creates` makes the daily task finish it, canceling first whatever was paid meanwhile.
- Payments not set up on the Hub: deletion is refused (409, nothing written) while a known order may still charge. Unknown counts as may charge. No order, a prepaid order, an ended order, or one canceled with no later news does not block it.
- A first payment that arrived but opened nothing yet: a new checkout answers 409 and the Studio says a payment is being checked.
- A first payment that reached only the organization's own store, then came again under another event id: D1 is now told too. Before, D1 said `pending` for good.

Migrations 0033 and 0034 are added by this PR; this round adds none. Design: `docs/decisions/hub.md`, sections `#lifecycle` and `#org-gift`.

## What is verified

On the pushed head `a72cc515f`:

- Full pre-push hook: 4,026 tests, of which 4,024 pass, 0 fail, 2 are the known gaps below. Render tests: 227 of 228 pass, 1 skipped itself. Pixel tests, key walk, UI performance, scene CI, types and lint pass.
- `pnpm verify:billing` passes: the Money model covers 2,475,060 states, its two liveness runs 95,800 each, and the variants that drop one fix each fail as expected.

On the same Hub code before the latest base was merged in (`30327b2be`):

- Random walks: 12,000 walks of 60 steps, seeds 300000 to 311999, no failure.

During the round, on the code before the base merge:

- Taking out the fixes one at a time turned at least one fixed test red for each. One guard is doubled: in the late D1 write, the check that the checkout is still `pending` is also in the SQL, so removing only one of the two turns nothing red.
- The Studio journey, just before `30327b2be` was committed, in Chinese and English, light and dark. All 28 captures were looked at and are right. Two small flaws were left: a refused cancel is shown in English in the Chinese Studio, and that message stays until it is closed.

GitHub's own CI passed on this head (46 checks).
Never tried anywhere: Waffo's own Test Mode, a deployed Hub, a real rollback. WorkOS and Waffo are local stand-ins written from public documentation.

How to run:

- Model: `pnpm verify:billing` (Java needed; `ONLY=Money` for this model alone). Files: `formal/billing/Money.tla`, `Money*.cfg`, expected results in `check.mjs`.
- Random walks: `MONEY_SEED=300000 MONEY_WALKS=1000 MONEY_STEPS=60 node --import ./test/home.ts --test test/hub-org-money.test.ts`. Repeat with seeds 301000 to 311000 for all 12,000. A failure prints its seed and a shortened walk.
- Fixed cases: `test/hub-org-owed.test.ts`, `test/hub-org-earlier.test.ts`, `test/hub-org-billing.test.ts`.
- Studio journey: `studio/test/org-earlier.test.tsx`. It writes the 28 captures to `out/org-earlier/`; they are not in git or on the PR. From the repository root, with ports 8790 and 8791 free:
  1. `node test/hub-pay-serve.ts <empty folder> 8791` starts the stand-in Hub and prints its address.
  2. `MOGA_HOME=<that folder> MOGA_HUB_URL=<that address> node cli/moga.ts serve --project <a copy of examples/tobs> --port 8790`
  3. `mkdir -p out/org-earlier`, then in `studio/`: `nsh test --target web test/org-earlier.test.tsx`
  4. Look at every capture, then stop both servers.

Two known gaps, both `todo` tests and both in [#2414](https://github.com/HumanHarness/MOGA/issues/2414):

1. Staff can set fewer seats than were paid for. Only staff can, by hand, and they can set it back.
2. If WorkOS or D1 is unavailable for the provider's whole 45-minute retry window, a payment can leave no trace a person sees. Acceptable only while payments are Test Mode; before real ones it needs reconciliation against the provider's orders.

Two more limits, to settle before real payments, both in [#2414](https://github.com/HumanHarness/MOGA/issues/2414). Read the review comment on that issue too: it lists more to settle first.

- The webhook does not compare the amount paid with the price asked. It checks product, currency, billing period, store, buyer and organization.
- News of a refund is written down and changes nothing.

## What is left, in order

1. Get an independent review of `git diff 1344cbb43...30327b2be` (the change without the base merge). Start with `hub/org-delete.ts`, then `hub/billing.ts`, `hub/billing-sold.ts`, `hub/billing-pay.ts`, `hub/space.ts`. Keep the PR a draft until it passes.
2. If the review changes Hub code, run the model and the 12,000 walks again.
3. Merge the latest base. Check that no other migration took 0033 or 0034. Push with the full hook, never `--no-verify`.
4. Ask the user for UAT access: Cloudflare with D1 rights, and a staff sign-in on the UAT Hub. Neither was ever used for this PR.
5. Back up UAT **before** merging. The commands are under "Deploying" in the PR body:
   a. a D1 Time Travel bookmark and a D1 export;
   b. a snapshot of what every organization has, read through the Hub. This is not in the D1 export: paid periods live in Durable Objects, which have no backup;
   c. the version the Hub runs now.
6. Pause Test Mode payments, take the snapshot, and merge only when the user says so.
7. After the deploy, run the PR body's checklist and compare the snapshots.
8. Then [#2414](https://github.com/HumanHarness/MOGA/issues/2414), before any real payment is opened.

## Traps

- Merging to `feature/wgpu` deploys UAT by itself once CI passes, migrations first. A backup after the merge is too late.
- **Until the new Hub is deployed, no owner of an unpaid organization may open their organization list** (the Studio's organizations page, `hub_orgs`, `GET /v1/me/orgs`). On the old Hub, listing deletes one unpaid for 7 days, even if a payment is on its way. A WorkOS deletion cannot be undone.
- Going back to the old Hub brings that deletion back, and it ignores gift end dates, so ended gifts work again. Prefer to repair forward.
- Never restore D1 alone: the Durable Objects would still hold newer payments.
- According to Waffo's documentation a plan or seat change opens a new order. The code accepts both a new order and the same one.
- The space (Durable Object) commits first, then D1. An error answer to a webhook can still mean the payment was applied; redelivery finishes it.
- Use Test Mode and stand-ins only. No real payments, accounts or production.
