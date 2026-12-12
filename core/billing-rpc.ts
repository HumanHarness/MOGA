// Paying for one's own MOGA Hub plan (docs/decisions/hub.md#billing-live, #billing-test) as Settings › 套餐 uses it: a
// checkout, live or Test Mode, a cancellation and the payment portal. The inputs the operation registry and the
// Studio's Hono client share, and what each answers (copies of ops/hub-billing.ts; test/billing-rpc.types.ts keeps
// them the same).

export const billingInputs = {
  hub_checkout: {
    type: 'object',
    required: ['plan', 'interval'],
    properties: {
      plan: { type: 'string', enum: ['plus', 'pro', 'studio'] },
      interval: { type: 'string', enum: ['monthly', 'yearly'] },
      success_url: { type: 'string', description: 'Optional absolute https:// redirect URL after payment' },
      dark_mode: { type: 'boolean', description: 'Show the hosted checkout page in dark mode' },
      language: { type: 'string', description: 'Optional checkout UI language (e.g. en, zh-Hans, ja-JP)' },
    },
  },
  hub_cancel_plan: { type: 'object', properties: {} },
  hub_billing_portal: { type: 'object', properties: {} },
  hub_test_checkout: {
    type: 'object',
    required: ['plan'],
    properties: {
      plan: { type: 'string', enum: ['plus', 'pro', 'studio'] },
      interval: { type: 'string', enum: ['monthly', 'yearly'], description: 'A subscription' },
      months: { type: 'number', enum: [1, 3, 12], description: 'A period paid once, instead of interval' },
      success_url: { type: 'string', description: 'Optional absolute https:// redirect URL after payment' },
      dark_mode: { type: 'boolean', description: 'Show the hosted checkout page in dark mode' },
      language: { type: 'string', description: 'Optional checkout UI language (e.g. en, zh-Hans, ja-JP)' },
    },
  },
  hub_test_portal: { type: 'object', properties: {} },
} as const;

export type PaidPlan = 'plus' | 'pro' | 'studio';
export type Interval = 'monthly' | 'yearly';
/** A Test Mode checkout: for one's own plan, or an organization's seats (plan team). */
export type TestCheckout = {
  mode: 'test';
  /** subscription, change, prepaid (months paid once), upgrade (a higher plan for the rest of a prepaid period) or seats */
  kind: 'subscription' | 'change' | 'prepaid' | 'upgrade' | 'seats';
  plan: PaidPlan | 'team';
  interval: Interval | null;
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
/** A live checkout for one's own subscription. */
export type LiveCheckout = {
  mode: 'live';
  plan: PaidPlan;
  interval: Interval;
  currency: 'USD';
  amount: number;
  checkout_id: string;
  checkout_url: string;
  expires_at: string | null;
};
/** What an organization's checkout answers (hub_org_checkout). */
export type Checkout = TestCheckout;
/** A subscription that renews no more: it lasts until `until`. */
export type Canceled = { ok: true; canceling: true; until: string | null };

export type BillingResults = {
  hub_checkout: LiveCheckout;
  hub_cancel_plan: Canceled;
  hub_billing_portal: { portal_url: string };
  hub_test_checkout: TestCheckout;
  hub_test_portal: { portal_url: string };
};
