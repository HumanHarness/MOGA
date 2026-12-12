// Settings → 方案与账单 → 档位: what the signed-in person pays for (hub/plans.ts, hub/billing.ts, from hub_me): their plan,
// MOGA's 14-day Plus trial while it lasts (and when it ends), how much their cloud space keeps and on how many devices a
// project is edited at once; while a subscription runs, a link to the payment portal and cancelling it (after a
// confirmation). When the Hub has opened sales to them (plan.checkout, a trial included), a second row, 选择档位, lays
// the three plans side by side with their prices by the month or the year, each with its own subscribe button
// (hub_checkout, a Waffo Pancake checkout in the browser).
// When the Hub has Waffo Test Mode enabled instead (plan.test_checkout), the same controls start a Test Mode checkout.
import { openUrl, signal, Text, View, type JSX } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { HubBilling, HubPlan } from '../../core/types';
import { rpc } from '../api';
import { here } from '../scope';
import { mode, tell, uiLocale } from '../store';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { size } from './imports';
import { dialogBox } from '../ui/dialog';

export type { HubBilling, HubPlan };

type PaidPlan = 'plus' | 'pro' | 'studio';
type Interval = 'monthly' | 'yearly';

const GB = 1024 ** 3;
/** What each plan costs and keeps (hub/billing.ts PERSONAL_OFFERS, hub/plans.ts PERSON_PLANS). */
const OFFERS: { plan: PaidPlan; monthly: number; yearly: number; quota: number; devices: number }[] = [
  { plan: 'plus', monthly: 6, yearly: 60, quota: 10 * GB, devices: 3 },
  { plan: 'pro', monthly: 12, yearly: 120, quota: 100 * GB, devices: 5 },
  { plan: 'studio', monthly: 24, yearly: 240, quota: 500 * GB, devices: 10 },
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
  const w = here();
  busyPlan.set(plan);
  checkoutError.set('');
  try {
    const look = { plan, interval: interval(), dark_mode: mode() === 'dark', language: uiLocale() };
    const r = await (live ? rpc('hub_checkout', look, w) : rpc('hub_test_checkout', look, w));
    void openUrl(r.checkout_url).catch(() => {});
    w.run(() => tell(tr(live ? 'plan.live_checkout_opened' : 'plan.checkout_opened')));
  } catch (e) {
    checkoutError.set((e as Error).message);
  } finally {
    busyPlan.set('');
  }
}

async function billingAct(name: 'hub_billing_portal' | 'hub_cancel_plan', done?: () => void) {
  const w = here();
  busyBilling.set(true);
  checkoutError.set('');
  try {
    if (name === 'hub_billing_portal') void openUrl((await rpc(name, {}, w)).portal_url).catch(() => {});
    else {
      const r = await rpc(name, {}, w);
      w.run(() => tell(tr('plan.canceled_now', { date: r.until ? dateOf(r.until) : '' })));
    }
    w.run(() => done?.());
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

/** A plan's tile is no narrower than this, so three sit in a row on a wide page and wrap on a narrow one. */
const TILE_MIN = 200;

/** One plan to choose: its name, price for the interval chosen, what it keeps, and the way to subscribe. */
function PlanTile(props: { o: (typeof OFFERS)[number]; current: boolean; trial: boolean; live: boolean }) {
  const o = props.o;
  const yearly = () => interval() === 'yearly';
  return (
    <View
      style={{ minWidth: TILE_MIN }}
      class={`flex-1 gap-(--space-2) rounded-(--radius-lg) p-(--space-4) ${props.current ? 'bg-secondary-container' : 'bg-surface-container-high'}`}
      testID={`plan-tile-${o.plan}`}
    >
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{tr(names[o.plan])}</Text>
        {props.current ? (
          <Chip label={tr(props.trial ? 'plan.tile_trial' : 'plan.tile_current')} icon={props.trial ? 'clock' : 'badge-check'} tone="primary" size="sm" />
        ) : null}
      </View>
      <Text class="tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground">
        {tr(yearly() ? 'plan.price_yearly' : 'plan.price_monthly', { price: yearly() ? o.yearly : o.monthly })}
      </Text>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
        {tr('plan.line', { quota: size(o.quota), devices: o.devices })}
      </Text>
      <View class="flex-row pt-(--space-2)">
        <Button
          label={tr('plan.subscribe', { plan: tr(names[o.plan]) })}
          icon="external-link"
          variant={props.current ? 'outlined' : 'filled'}
          size="sm"
          disabled={!!busyPlan()}
          onPress={() => void startCheckout(o.plan, props.live)}
          testID={`plan-checkout-${o.plan}`}
        />
      </View>
    </View>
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
  const canBuy = () => !!(p()?.checkout || p()?.test_checkout);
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
            {p()!.trial ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="plan-trial-note">
                {tr(canBuy() ? 'plan.trial_note_buy' : 'plan.trial_note', { date: dateOf(p()!.trial!) })}
              </Text>
            ) : p()!.plan === 'free' ? (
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
                      variant="danger-text"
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
            {checkoutError() && !canBuy() ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="plan-checkout-error">
                {checkoutError()}
              </Text>
            ) : null}
          </View>
        </Row>
      ) : null}
      {p() && canBuy() ? (
        <Row title={tr('plan.pick_title')} body={tr('plan.pick_body')}>
          <View class="gap-(--space-3)" testID={p()!.checkout ? 'plan-checkout' : 'plan-test-checkout'}>
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              <Chip
                label={tr('plan.interval_monthly')}
                selected={interval() === 'monthly'}
                onPress={() => interval.set('monthly')}
                size="sm"
                testID="plan-interval-monthly"
              />
              <Chip
                label={tr('plan.interval_yearly_save')}
                selected={interval() === 'yearly'}
                onPress={() => interval.set('yearly')}
                size="sm"
                testID="plan-interval-yearly"
              />
              {props.onRefresh ? (
                <Button label={tr('plan.refresh')} icon="refresh-cw" variant="text" size="sm" onPress={() => props.onRefresh?.()} testID="plan-refresh" />
              ) : null}
            </View>
            <View class="flex-row flex-wrap gap-(--space-3)">
              {OFFERS.map((o) => (
                <PlanTile o={o} current={p()!.plan === o.plan} trial={!!p()!.trial} live={!!p()!.checkout} />
              ))}
            </View>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {tr(p()!.checkout ? 'plan.live_note' : 'plan.test_mode_note')}
            </Text>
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
