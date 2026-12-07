// Settings → 账号 → 档位: what the signed-in person pays for (hub/plans.ts, hub/billing.ts, from hub_me): their plan,
// MOGA's 14-day Plus trial while it lasts, how much their cloud space keeps and on how many devices a project is edited
// at once. When the Hub has opened sales to them (plan.checkout), offers a subscription (hub_checkout, a Waffo Pancake
// checkout in the browser); while one runs, a link to the payment portal and cancelling it (after a confirmation).
// When the Hub has Waffo Test Mode enabled instead (plan.test_checkout), the same controls start a Test Mode checkout.
import { openUrl, signal, Text, View, type JSX } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { HubBilling, HubPlan } from '../../core/types';
import { op } from '../api';
import { mode, tell, uiLocale } from '../store';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { size } from './imports';
import { dialogBox } from '../ui/dialog';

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
const canceling = signal(false);
const busyBilling = signal(false);
/** How long a failed renewal keeps the plan (hub/org-life.ts GRACE_DAYS). */
const GRACE_DAYS = 7;

async function startCheckout(plan: PaidPlan, live: boolean) {
  busyPlan.set(plan);
  checkoutError.set('');
  try {
    const r = await op<{ checkout_url: string }>(live ? 'hub_checkout' : 'hub_test_checkout', {
      plan,
      interval: interval(),
      dark_mode: mode() === 'dark',
      language: uiLocale(),
    });
    void openUrl(r.checkout_url).catch(() => {});
    tell(tr(live ? 'plan.live_checkout_opened' : 'plan.checkout_opened'));
  } catch (e) {
    checkoutError.set((e as Error).message);
  } finally {
    busyPlan.set('');
  }
}

async function billingAct(name: 'hub_billing_portal' | 'hub_cancel_plan', done?: () => void) {
  busyBilling.set(true);
  checkoutError.set('');
  try {
    const r = await op<{ portal_url?: string; until?: string | null }>(name, {});
    if (r.portal_url) void openUrl(r.portal_url).catch(() => {});
    else tell(tr('plan.canceled_now', { date: r.until ? dateOf(r.until) : '' }));
    done?.();
  } catch (e) {
    checkoutError.set((e as Error).message);
  } finally {
    busyBilling.set(false);
  }
}

function billingLabel(b: HubBilling): string {
  const date = b.period_end ? dateOf(b.period_end) : '';
  const k = b.mode === 'live' ? 'plan.live_' : 'plan.billing_';
  if (b.status === 'canceling') return tr(`${k}canceling`, { date });
  if (b.status === 'past_due') return tr(`${k}past_due`);
  if (b.status === 'canceled') return tr(`${k}canceled`);
  return tr(`${k}active_${b.interval === 'yearly' ? 'yearly' : 'monthly'}`, { date });
}

function CancelDialog(props: { plan: () => HubPlan | undefined; onRefresh?: () => void }) {
  const b = () => props.plan()?.billing;
  return (
    <Dialog
      open={canceling()}
      onOpenChange={({ open }) => !open && canceling.set(false)}
      accessibilityLabel={tr('plan.cancel_title')}
      style={dialogBox(440)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="plan-cancel-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('plan.cancel_title')}</Text>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
        {tr('plan.cancel_body', { plan: b() ? tr(names[b()!.plan]) : '', date: b()?.period_end ? dateOf(b()!.period_end!) : '' })}
      </Text>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('plan.cancel_keep')} variant="text" onPress={() => canceling.set(false)} testID="plan-cancel-keep" />
        <Button
          label={tr('plan.cancel')}
          variant="danger"
          disabled={busyBilling()}
          onPress={() => {
            canceling.set(false);
            void billingAct('hub_cancel_plan', props.onRefresh);
          }}
          testID="plan-cancel-go"
        />
      </View>
    </Dialog>
  );
}

export function PlanSection(props: {
  Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element;
  plan: () => HubPlan | undefined;
  onRefresh?: () => void;
}) {
  const Row = props.Row;
  const p = props.plan;
  const live = () => (p()?.billing?.mode === 'live' ? p()!.billing : undefined);
  return (
    <>
      <CancelDialog plan={p} onRefresh={props.onRefresh} />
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
            {live() && live()!.status !== 'canceled' ? (
              <View class="gap-(--space-2) pt-(--space-1)" testID="plan-billing">
                {live()!.status === 'past_due' ? (
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="plan-past-due-hint">
                    {tr('plan.past_due_hint', { days: GRACE_DAYS })}
                  </Text>
                ) : null}
                <View class="flex-row flex-wrap items-center gap-(--space-2)">
                  <Button
                    label={tr('plan.manage')}
                    icon="external-link"
                    variant="tonal"
                    size="sm"
                    disabled={busyBilling()}
                    onPress={() => void billingAct('hub_billing_portal')}
                    testID="plan-manage"
                  />
                  {live()!.status !== 'canceling' ? (
                    <Button
                      label={tr('plan.cancel')}
                      variant="text"
                      size="sm"
                      disabled={busyBilling()}
                      onPress={() => canceling.set(true)}
                      testID="plan-cancel"
                    />
                  ) : null}
                  {props.onRefresh ? (
                    <Button label={tr('plan.refresh')} icon="refresh-cw" variant="text" size="sm" onPress={() => props.onRefresh?.()} testID="plan-refresh" />
                  ) : null}
                </View>
              </View>
            ) : null}
            {p()!.checkout || p()!.test_checkout ? (
              <View class="gap-(--space-2) pt-(--space-1)" testID={p()!.checkout ? 'plan-checkout' : 'plan-test-checkout'}>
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
                      onPress={() => void startCheckout(o.plan, !!p()!.checkout)}
                      testID={`plan-checkout-${o.plan}`}
                    />
                  ))}
                </View>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {tr(p()!.checkout ? 'plan.live_note' : 'plan.test_mode_note')}
                </Text>
              </View>
            ) : null}
            {checkoutError() ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="plan-checkout-error">
                {checkoutError()}
              </Text>
            ) : null}
          </View>
        </Row>
      ) : null}
    </>
  );
}
