// The paying operations' Hono client types: the core copies stay the same as ops/, and wrong inputs or results do not
// compile.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const sameTest: Same<import('../core/billing-rpc.ts').TestCheckout, import('../ops/hub-billing.ts').TestCheckoutResult> = true;
const sameLive: Same<import('../core/billing-rpc.ts').LiveCheckout, import('../ops/hub-billing.ts').CheckoutResult> = true;
const sameCanceled: Same<import('../core/billing-rpc.ts').Canceled, Awaited<ReturnType<typeof import('../ops/hub-billing.ts').cancelPlan>>> = true;
const sameOrgCheckout: Same<
  import('../core/operation-rpc.ts').RpcResults['hub_org_checkout'],
  Awaited<ReturnType<typeof import('../ops/hub-orgs.ts').orgCheckout>>
> = true;
const sameOrgCancel: Same<
  import('../core/operation-rpc.ts').RpcResults['hub_org_cancel'],
  Awaited<ReturnType<typeof import('../ops/hub-orgs.ts').orgCancel>>
> = true;
void [sameTest, sameLive, sameCanceled, sameOrgCheckout, sameOrgCancel];

async function paying(base: string) {
  // @ts-expect-error one's own plan is plus, pro or studio
  void requestOperation(base, 'hub_checkout', { plan: 'team', interval: 'monthly' });
  // @ts-expect-error a live checkout names its interval
  void requestOperation(base, 'hub_checkout', { plan: 'plus' });
  // @ts-expect-error a prepaid period is 1, 3 or 12 months
  void requestOperation(base, 'hub_org_checkout', { id: 'org_1', pay: 'prepaid', months: 2 });
  const live = await (await requestOperation(base, 'hub_checkout', { plan: 'plus', interval: 'monthly' })).json();
  if (live.ok) void live.result.checkout_url.trim();
  const test = await (await requestOperation(base, 'hub_test_checkout', { plan: 'plus', months: 3 })).json();
  // @ts-expect-error a Test Mode checkout may have no interval
  if (test.ok) void test.result.interval.trim();
}
void paying;
