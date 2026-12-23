# Organizations: paid by the seat, opened once paid

## Sub-features

- `hub_org_create` (pending until paid; with `pay`, the checkout that opens it), `hub_org_checkout` (pay, renew, change seats), `hub_org_cancel`, `hub_org_delete` (cancels every subscription that may charge first, or refuses; what WorkOS does not let go of goes on daily), `hub_orgs` / `hub_org` (`state`, `billing`). Suspended because a charge failed, `billing.earlier` says `may_charge` or `canceling`: `hub_org_checkout` refuses (409, saying what to do) until `hub_org_cancel` answers `canceling: false`, or a new card is charged. Limits: 3 owned, 1 unpaid; unpaid for 7 days counts no more, and only its owner deletes it. A first payment that arrived and opened nothing yet: `payment_review`, and `hub_org_checkout` refuses (409).
- `hub_org_give { owner, name, seats, until }` (staff): an organization with no payment, active at once, suspended after `until`; `hub_plan` on its id changes seats or the end, or takes it back ([why](../../../../docs/decisions/hub.md#org-gift)).
- A person's own plan: `hub_test_checkout { plan, interval | months }`, `hub_test_change`, `hub_test_cancel`, `hub_test_portal`.
- States and what each allows: `hub/org-life.ts`, [lifecycle](../../../../docs/decisions/hub.md#lifecycle); `pnpm verify:billing` model-checks the table.

## How to get to it (user POV)

Settings › 账号 › 组织: a row per organization with its state (待付款, 已暂停); opened, its state in words (扣费失败, 即将到期), and for its owner 为组织付费 (按月/按年自动续订 or 单次 1/3/12 个月, 席位, 付款), or its seats (改为 N 个席位), 取消续订 and 付款方式 while a subscription runs, or 续费 and more seats while a prepaid period does. Suspended by a failed charge it shows 取消旧订阅 and 付款方式 instead of 付款重新开通, then 重新查询 while the provider has not confirmed the cancel; once it is over, 付款重新开通 comes back. Only the owner sees these; members read the state alone.

## Driving it with verify-moga

`test/hub-org-billing.test.ts` drives the whole money path against stand-ins for WorkOS and Waffo (signed webhooks). For the Studio, run a Hub on this computer with a WorkOS stand-in that keeps organizations (as `test/hub-org-billing.test.ts` does), sign a person in by writing `hub.json` into the run's `MOGA_HOME`, make three organizations (one paid with `PUT /v1/admin/plans/<org>`, one set past_due in its space, one left pending), then `moga serve` with that home and `MOGA_HUB_URL`, and `cd studio && nsh test --target web test/org-billing-shots.test.tsx` (light and dark, each state).

For a charge that failed, `node test/hub-pay-serve.ts <home>` starts that Hub with its stand-ins, signs the owner in and prints a control that does what Waffo would. `studio/test/org-earlier.test.tsx` says how to serve against it, and drives both ways out: refused, canceling, over, paid again; and a new card. The cancel and the status query answer as Waffo's documentation says, not as a real run showed.

## Gotchas

- Paying and canceling are the person's: agents are refused `hub_org_checkout` and `hub_org_cancel` before the Hub is asked. The CLI shows the Hub's own words.
- Test Mode only: payments go to Waffo Pancake's Test Mode store; never a live key. Migration 0021 must be applied before the webhook can bind an organization's checkout.
- `hub/local.ts`'s `fakeWorkos` only signs in; it keeps no organizations.
- Waffo's documentation has a plan change open a new order; the Hub takes that or the old order. Whether it takes a plan change to the same product (a seat change on a subscription) is still to be tried on its Test Mode.
