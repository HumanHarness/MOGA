// Waffo Pancake Test Mode checkout on MOGA Hub (hub/billing.ts, docs/decisions/hub.md#billing-test), as this computer
// calls it. Test-only: the Hub refuses unless WAFFO_TEST_MODE is enabled on the server.
import { authed, call, token } from './hub.ts';

export type TestCheckoutPlan = 'plus' | 'pro' | 'studio';
export type TestCheckoutInterval = 'monthly' | 'yearly';

export type TestCheckoutResult = {
  mode: 'test';
  plan: TestCheckoutPlan;
  interval: TestCheckoutInterval;
  currency: 'USD';
  amount: number;
  checkout_id: string;
  session_id: string;
  checkout_url: string;
  expires_at: string | null;
};

/** Starts a Waffo Pancake Test Mode checkout session for the signed-in person's Hub account. */
export function testCheckout(o: {
  plan: TestCheckoutPlan;
  interval: TestCheckoutInterval;
  success_url?: string;
  dark_mode?: boolean;
  language?: string;
}): Promise<TestCheckoutResult> {
  if (!token()) throw new Error('test checkout needs an account: sign in first (hub_sign_in)');
  return call<TestCheckoutResult>('/v1/billing/test/checkout', {
    method: 'POST',
    headers: { ...authed(), 'content-type': 'application/json' },
    body: JSON.stringify({
      plan: o.plan,
      interval: o.interval,
      ...(o.success_url ? { success_url: o.success_url } : {}),
      ...(o.dark_mode !== undefined ? { dark_mode: o.dark_mode } : {}),
      ...(o.language ? { language: o.language } : {}),
    }),
  });
}
