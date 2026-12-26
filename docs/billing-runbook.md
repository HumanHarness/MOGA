# Billing support runbook (Waffo Pancake, live)

What MOGA staff do when a paying person writes to `contact@trymoga.app`, or Waffo raises a complaint or a chargeback. How live billing works is in [docs/decisions/hub.md#billing-live](decisions/hub.md#billing-live). Issue #668 tracks the launch.

Where to look:

- **Waffo Dashboard** (`pancake.waffo.ai`, store `STO_1JEmAQH34F0YtLPzenmxR5`, 生产模式): Payments, Subscriptions, and the Risk page (complaints and chargebacks).
- **The person's plan:** `moga hub-plan user_…` (staff, signed in with `moga hub-sign-in`). `moga hub-users <name or email>` finds the id. The answer's `billing` shows the live subscription: plan, status, period end.
- **What the Hub received:** D1 `moga-hub`, tables `billing_live_checkouts` (which Hub user an order belongs to) and `billing_live_events` (every verified webhook delivery and its `outcome`):

  ```sh
  pnpm exec wrangler d1 execute moga-hub --remote --config hub/wrangler.jsonc --command \
    "SELECT event_type, outcome, user_id, order_id, event_at FROM billing_live_events WHERE order_id = 'ORD_…' ORDER BY event_at"
  ```

  To find a person's orders: `SELECT external_id, order_id, plan, interval, status, created_at FROM billing_live_checkouts WHERE user_id = 'user_…'`.

- **Dodo Payments** (Test Mode on UAT, Live Mode on production, [decision](decisions/hub.md#billing-dodo)): its rows share the same tables, with `env` / `mode` `dodo:test_mode` or `dodo:live_mode`, the Dodo business id as `store_id`, and the Dodo subscription id (`sub_…`) as `order_id`. Its dashboard is `app.dodopayments.com` (switch Test / Live Mode there). Opening sales: `DODO_CHECKOUT=on` (with `DODO_ALLOW_USERS` for a first real purchase); rolling back: `DODO_CHECKOUT=off`, and existing Dodo subscriptions keep their webhooks, cancelling and portal.
- **What staff did by hand:** `GET /v1/admin/audit?target=user_…` (every `hub_plan` change, with who made it).

## Daily check: unhandled events

The Hub acknowledges partial refunds, chargebacks and plan changes made in Waffo's dashboard but does not act on them (`outcome = 'unhandled'`). A payment whose amount is off (`amount_mismatch`) is emailed to `STAFF_EMAIL` as it comes, and is in this list too, in case the email was not delivered. Look once a day while sales are open:

```sh
pnpm exec wrangler d1 execute moga-hub --remote --config hub/wrangler.jsonc --command \
  "SELECT event_type, outcome, user_id, order_id, price, expected, charged, event_at FROM billing_live_events WHERE outcome IN ('unhandled', 'refunded_still_renews', 'amount_mismatch') ORDER BY received_at DESC LIMIT 50"
```

Each row is one of the cases below. Also look for `refunded_still_renews` (a full refund whose subscription Waffo would not cancel). Also look for `outcome = 'stale'` or events with no `user_id` from the same order: those mean a delivery could not be matched to a person and the plan may be wrong.

## A payment whose amount is off

The plan works as usual; nothing was stopped. Compare the three amounts in the email or in `billing_live_events`: `price` is what MOGA quoted, `expected` what Waffo meant to charge with tax and discount, `charged` what it took.

1. Open the payment in Waffo by its order id. Some of Waffo's pages show the list price, not the charge: trust `charged`.
2. `expected` does not follow from `price`: the product's price in Waffo is wrong. Correct it there, then look for other payments of the same plan.
3. `charged` differs from `expected`, or is empty: ask Waffo why.
4. If the person paid too much, treat it as a charge made in error (below). If too little, ask the owner; do not end the plan by yourself.

Setting it up, once per environment: in Waffo's dashboard (Store, Settings, Webhooks) the endpoint `/v1/webhooks/waffo` must be subscribed to `subscription.payment_succeeded`, or nothing is compared. In Cloudflare, the address must be a verified destination of Email Routing; then `pnpm exec wrangler secret put STAFF_EMAIL --config hub/wrangler.jsonc`. If no email comes, search the Worker's logs for `billing:`.

## A payment that waits for a person

Organizations' payments only (Test Mode for now). The email names the checkout or event to look at; `moga hub-payments` lists all of them ([how it works](decisions/hub.md#payment-review)).

1. `retrying: true`: leave it, Waffo may still deliver it.
2. Open the order in Waffo by its `order` id, and the organization with `moga hub-plan org_…`.
3. `news` says what came and why it waits. `Cannot verify occupied seats`: WorkOS was out of reach. `product is not a mapped test product`: the Hub's product variables changed. Put the cause right first. `charged … quoted …`: see "A payment whose amount is off" above. A refund in part, or of a payment that is not the last: decide whether the plan or the seats should change too. A dispute: see "A chargeback" below, and never refund it. `never came` or `never reached MOGA` (the daily comparison with Waffo): check in Waffo that the Test webhook is subscribed to all billing events and delivered, then give what was paid for. `pays for nothing at MOGA`: cancel that subscription in Waffo and refund what it took for nothing.
4. Empty `news`: the payment came and nothing could be given for it, such as a second subscription for an organization that has one. The Hub canceled that subscription already, except one opened by a change of seats (`kind: change`): cancel that one in Waffo unless you give its seats. When it says the subscription `may still charge`, Waffo did not cancel it: cancel it there, or it charges again.
5. Refund the payment in Waffo, or give what was paid for with `moga hub-plan`.
6. `moga hub-payments <id> "<what was done>"`. The note goes to the audit trail.

## A refund request (email)

1. Reply within one working day, and always within 72 hours.
2. Find the payment in Waffo (Payments, by the person's email or the order id) and the person in the Hub (`moga hub-users`, then `moga hub-plan`). Check that the order's `user_id` in `billing_live_checkouts` is that person.
3. Decide. **MOGA's policy: no refunds, except in special cases.** Every person gets a free trial first, and cancelling ends renewal while keeping the plan until the paid period ends (what Studio's cancel dialog says). A special case is one where MOGA is at fault: a charge made in error (twice, or after a confirmed cancel), or the person could not use what they paid for because MOGA was broken. Anything else gets a polite no and how to cancel; if unsure, ask the owner.
4. To refund, open the payment in Waffo and refund the whole payment in one go.
5. A full refund ends the person's plan at once: the Hub reads Waffo's `refund.succeeded`, ends the plan and cancels the subscription at Waffo, so it charges no more. Check with `moga hub-plan user_…` a few minutes later: the plan is back to Free. In `billing_live_events` the refund's outcome is `refunded`; `refunded_still_renews` means Waffo refused the cancel, so cancel it on Waffo's Subscriptions page by hand.
   A partial refund changes nothing (`unhandled`): the plan stays and the subscription keeps renewing. Cancel it on Waffo if it should stop. Several partial refunds that add up to the whole payment do not count as a full one.
6. Reply with the amount and that it takes 5–10 business days to arrive.

Refunds cannot be undone. Waffo sets no time limit on them.

## A complaint on the Waffo Risk page

Waffo emails each new complaint with its deadline. The first response is due **72 hours** after it was filed; after that it is Overdue, Waffo may refund the person itself, and it is more likely to become a chargeback.

1. Reply in the complaint (up to 2,000 characters), or mark it resolved with a note. Either counts as the response.
2. Investigate as for a refund request above. If a refund is right, refund from the complaint's Payment card, then reply or mark it resolved (refunding alone does not change its status).
3. The person can reopen it within 7 days, which restarts the 72 hours.

## A chargeback

Raised by the card's bank, not the person. It costs $25 at once, $10 more to contest.

1. Open the case on the Risk page: amount, reason code, payment, due date. The due date cannot be extended.
2. **Never refund to settle a chargeback**: the person would be paid twice. Either accept it (Accept chargeback) or contest with evidence (PDF, JPEG or PNG; at least one file; first cycle only): the `billing_live_events` rows for the order, and the plan's use if the person did use it.
3. Cancel the subscription on Waffo's Subscriptions page so it cannot charge again.
4. Too many chargebacks can suspend the store. Tell the team on #668 about each one.

## A payment that failed

Nothing to do by hand. Waffo retries; the Hub keeps the plan for 7 days past the period end (`past_due`) and Studio shows the person how to fix their card. If the person writes in, point them to 管理账单 in Studio's plan section, which opens Waffo's portal.

## A plan change done in Waffo's dashboard

Not supported live yet. If one happens, the event is `unhandled` and the person's plan stays the old one. Set the right plan by hand with `moga hub-plan user_… <plan> --until <period end>` and note it on #668.

## Stopping sales

Set `WAFFO_LIVE_CHECKOUT=off` (see the production wizard). Only new checkouts stop: the webhook, cancelling and the portal keep working for everyone who already pays.
