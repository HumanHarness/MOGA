// Waffo Pancake checkout on MOGA Hub, as this computer calls it: the live subscription (hub/billing-live.ts,
// docs/decisions/hub.md#billing-live), open once the Hub opens sales, and Test Mode (hub/billing.ts, #billing-test),
// which the Hub refuses unless WAFFO_TEST_MODE is enabled on the server.
import { authed, call, token } from './hub.ts';
import { coded } from '../core/error-code.ts';

export type TestCheckoutPlan = 'plus' | 'pro' | 'studio';
export type TestCheckoutInterval = 'monthly' | 'yearly';

export type TestCheckoutResult = {
  mode: 'test';
  /** subscription, change, prepaid (months paid once), upgrade (a higher plan for the rest of a prepaid period) or seats */
  kind: 'subscription' | 'change' | 'prepaid' | 'upgrade' | 'seats';
  plan: TestCheckoutPlan | 'team';
  interval: TestCheckoutInterval | null;
  months?: number;
  seats?: number;
  org?: string;
  currency: 'USD';
  amount: number | null;
  checkout_id: string;
  session_id: string;
  checkout_url: string;
  expires_at: string | null;
};

type Look = { success_url?: string; dark_mode?: boolean; language?: string };
const look = (o: Look) => ({
  ...(o.success_url ? { success_url: o.success_url } : {}),
  ...(o.dark_mode !== undefined ? { dark_mode: o.dark_mode } : {}),
  ...(o.language ? { language: o.language } : {}),
});
const post = <T>(p: string, body: unknown) => {
  if (!token()) throw coded('account/signed_out', {}, 'checkout needs an account: sign in first (hub_sign_in)');
  return call<T>(p, { method: 'POST', headers: { ...authed(), 'content-type': 'application/json' }, body: JSON.stringify(body) });
};

/** Starts a Waffo Pancake Test Mode checkout for the signed-in person's own plan: a subscription (interval) or a
 * period paid once (months: 1, 3 or 12; a higher plan during one is an upgrade for the days left). */
export function testCheckout(o: { plan: TestCheckoutPlan; interval?: TestCheckoutInterval; months?: number } & Look): Promise<TestCheckoutResult> {
  return post('/v1/billing/test/checkout', { plan: o.plan, ...(o.months !== undefined ? { months: o.months } : { interval: o.interval }), ...look(o) });
}

/** Moves a running subscription to another plan: a higher one now, a lower one from the next period. */
export const testChange = (o: { plan: TestCheckoutPlan; interval: TestCheckoutInterval } & Look) =>
  post<TestCheckoutResult>('/v1/billing/test/change', { plan: o.plan, interval: o.interval, ...look(o) });

/** Stops a subscription renewing; it lasts until its period ends. */
export const testCancel = () => post<{ ok: true; canceling: true; until: string | null }>('/v1/billing/test/cancel', {});

/** A link into the payment portal (card, receipts, a cancellation taken back). */
export const testPortal = () => post<{ portal_url: string }>('/v1/billing/test/portal', {});

export type CheckoutResult = {
  mode: 'live';
  plan: TestCheckoutPlan;
  interval: TestCheckoutInterval;
  currency: 'USD';
  amount: number;
  checkout_id: string;
  checkout_url: string;
  expires_at: string | null;
};

/** Starts a checkout for the signed-in person's own subscription: what they pay for is their plan once it is paid. */
export const checkout = (o: { plan: TestCheckoutPlan; interval: TestCheckoutInterval } & Look) =>
  post<CheckoutResult>('/v1/billing/checkout', { plan: o.plan, interval: o.interval, ...look(o) });

/** Stops their subscription renewing; it lasts until its paid period ends. */
export const cancelPlan = () => post<{ ok: true; canceling: true; until: string | null }>('/v1/billing/cancel', {});

/** A link into the payment portal (card, receipts, invoices). */
export const billingPortal = () => post<{ portal_url: string }>('/v1/billing/portal', {});
