// Settings → 账号 → 档位: what the signed-in person pays for (hub/plans.ts, hub/billing.ts, from hub_me): their plan,
// MOGA's 14-day Plus trial while it lasts, how much their cloud space keeps and on how many devices a project is edited
// at once. When the Hub has Waffo Pancake Test Mode enabled (plan.test_checkout), offers the minimal controls to start
// a personal Test Mode checkout and refresh status.
import { openUrl, signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { HubBilling, HubPlan } from '../../core/types';
import { op } from '../api';
import { mode, tell, uiLocale } from '../store';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { size } from './imports';

export type { HubBilling, HubPlan };

type PaidPlan = 'plus' | 'pro' | 'studio';
type Interval = 'monthly' | 'yearly';

const OFFERS: { plan: PaidPlan; monthly: number; yearly: number }[] = [
  { plan: 'plus', monthly: 6, yearly: 60 },
  { plan: 'pro', monthly: 12, yearly: 120 },
  { plan: 'studio', monthly: 24, yearly: 240 },
];

const names = { free: 'plan.name_free', plus: 'plan.name_plus', pro: 'plan.name_pro', studio: 'plan.name_studio' } as const satisfies Record<
  HubPlan['plan'],
  string
>;
const daysLeft = (iso: string) => Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));
const dateOf = (iso: string) => iso.slice(0, 10);

const interval = signal<Interval>('monthly');
const busyPlan = signal<PaidPlan | ''>('');
const checkoutError = signal('');

async function startTestCheckout(plan: PaidPlan) {
  busyPlan.set(plan);
  checkoutError.set('');
  try {
    const r = await op<{ checkout_url: string }>('hub_test_checkout', {
      plan,
      interval: interval(),
      dark_mode: mode() === 'dark',
      language: uiLocale(),
    });
    void openUrl(r.checkout_url).catch(() => {});
    tell(tr('plan.checkout_opened'));
  } catch (e) {
    checkoutError.set((e as Error).message);
  } finally {
    busyPlan.set('');
  }
}

function billingLabel(b: HubBilling): string {
  const date = b.period_end ? dateOf(b.period_end) : '';
  if (b.status === 'canceling') return tr('plan.billing_canceling', { date });
  if (b.status === 'past_due') return tr('plan.billing_past_due');
  if (b.status === 'canceled') return tr('plan.billing_canceled');
  return tr(b.interval === 'yearly' ? 'plan.billing_active_yearly' : 'plan.billing_active_monthly', { date });
}

export function PlanSection(props: {
  Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element;
  plan: () => HubPlan | undefined;
  onRefresh?: () => void;
}) {
  const Row = props.Row;
  const p = props.plan;
  return (
    <>
      {p() ? (
        <Row title={tr('plan.title')} body={tr('plan.body')}>
          <View class="gap-(--space-2)" testID="plan">
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              <Chip label={tr(names[p()!.plan])} icon="badge-check" tone="primary" testID="plan-name" />
              {p()!.trial ? <Chip label={tr('plan.trial', { days: daysLeft(p()!.trial!) })} icon="clock" testID="plan-trial" /> : null}
              {p()!.billing ? (
                <Chip
                  label={billingLabel(p()!.billing!)}
                  icon={p()!.billing!.status === 'past_due' ? 'circle-exclamation-point' : 'clock'}
                  tone={p()!.billing!.status === 'past_due' ? 'bad' : 'secondary'}
                  testID="plan-billing-status"
                />
              ) : null}
            </View>
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="plan-line">
              {tr('plan.line', { quota: size(p()!.quota), devices: p()!.devices })}
            </Text>
            {p()!.plan === 'free' ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('plan.free_note')}</Text>
            ) : null}
            {p()!.test_checkout ? (
              <View class="gap-(--space-2) pt-(--space-1)" testID="plan-test-checkout">
                <View class="flex-row flex-wrap items-center gap-(--space-2)">
                  <Chip
                    label={tr('plan.interval_monthly')}
                    selected={interval() === 'monthly'}
                    onPress={() => interval.set('monthly')}
                    size="sm"
                    testID="plan-interval-monthly"
                  />
                  <Chip
                    label={tr('plan.interval_yearly')}
                    selected={interval() === 'yearly'}
                    onPress={() => interval.set('yearly')}
                    size="sm"
                    testID="plan-interval-yearly"
                  />
                  {props.onRefresh ? (
                    <Button label={tr('plan.refresh')} icon="refresh-cw" variant="text" size="sm" onPress={() => props.onRefresh?.()} testID="plan-refresh" />
                  ) : null}
                </View>
                <View class="flex-row flex-wrap items-center gap-(--space-2)">
                  {OFFERS.map((o) => (
                    <Button
                      label={tr(interval() === 'yearly' ? 'plan.checkout_yearly' : 'plan.checkout_monthly', {
                        plan: tr(names[o.plan]),
                        price: interval() === 'yearly' ? o.yearly : o.monthly,
                      })}
                      icon="external-link"
                      variant="tonal"
                      size="sm"
                      disabled={!!busyPlan()}
                      onPress={() => void startTestCheckout(o.plan)}
                      testID={`plan-checkout-${o.plan}`}
                    />
                  ))}
                </View>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('plan.test_mode_note')}</Text>
                {checkoutError() ? (
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="plan-checkout-error">
                    {checkoutError()}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </Row>
      ) : null}
    </>
  );
}
