// What an organization pays for, under its row in Settings → 账号 → 组织 (docs/decisions/hub.md#lifecycle): its state
// said in words (waiting for payment, renewal cancelled, a failed charge, paused), and for its owner the one way to pay
// that fits it now (hub_org_checkout): a subscription or a period paid once while it is unpaid or paused, its seats while
// a subscription runs (hub_org_cancel stops it renewing), the next period or more seats while a prepaid one does.
import { openUrl, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { op } from '../api';
import { mode, uiLocale } from '../store';

export type OrgState = 'pending' | 'active' | 'canceling' | 'past_due' | 'suspended' | 'deleted';
/** What org-billing reads of an organization (hub_org). */
export type OrgPay = {
  id: string;
  state: OrgState;
  seats: number;
  taken: number;
  billing: { pay: 'subscription' | 'prepaid'; interval: 'monthly' | 'yearly' | null; seats: number; status: string; period_end: string | null } | null;
  expires?: string;
  suspends?: string;
};
type Act = <T>(key: string, run: () => Promise<T>, done?: (r: T) => string) => Promise<T | undefined>;

/** Team, a seat: hub/billing.ts TEAM_OFFER. */
const MONTH = 10;
const YEAR = 100;
type Way = 'monthly' | 'yearly' | 1 | 3 | 12;
const way = signal<Way>('monthly');
const seatsText = signal('');
const dateOf = (iso: string | null | undefined) => (iso ?? '').slice(0, 10);
const cents = (n: number) => (Math.round(n * 100) / 100).toFixed(n % 1 ? 2 : 0);
const priceOf = (w: Way, seats: number) => (w === 'monthly' ? MONTH : w === 'yearly' || w === 12 ? YEAR : MONTH * w) * seats;
/** The days left of a period, as the Hub charges them (30-day months, at least half a month's half). */
const prorate = (perMonth: number, until: string | null) => Math.max(0.5, (perMonth * Math.max(0, Date.parse(until ?? '') - Date.now())) / (30 * 86_400_000));

const muted = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

/** The organization's state in words, for everyone in it; nothing while it simply works. */
export function OrgStateNote(props: { o: OrgPay }) {
  const o = () => props.o;
  const line = () =>
    o().state === 'pending'
      ? tr('orgs.pending_note', { date: dateOf(o().expires) })
      : o().state === 'canceling'
        ? tr('orgs.state_canceling', { date: dateOf(o().billing?.period_end) })
        : o().state === 'past_due'
          ? tr('orgs.state_past_due', { date: dateOf(o().suspends) })
          : o().state === 'suspended'
            ? tr('orgs.state_suspended')
            : '';
  const bad = () => o().state === 'past_due' || o().state === 'suspended';
  return line() ? (
    <View class="flex-row items-start gap-(--space-2)" testID={`org-state-${o().state}`}>
      <Chip label={tr(`orgs.state_${o().state}_chip`)} icon={bad() ? 'circle-exclamation-point' : 'clock'} tone={bad() ? 'bad' : 'secondary'} size="sm" />
      <Text class={`flex-1 ${muted}`}>{line()}</Text>
    </View>
  ) : null;
}

/** How the organization pays, and what its owner may buy now. */
export function OrgBilling(props: { o: OrgPay; busy: () => string; act: Act; done: () => void }) {
  const o = () => props.o;
  const b = () => o().billing;
  const fresh = () => o().state === 'pending' || o().state === 'suspended';
  const least = () => Math.max(1, o().taken);
  const seats = () => {
    const n = Math.floor(Number(seatsText()));
    return Number.isFinite(n) && n >= 1 ? n : fresh() ? least() : (b()?.seats ?? least());
  };
  const checkout = (body: Record<string, unknown>) =>
    void props
      .act(
        'checkout',
        () => op<{ checkout_url: string }>('hub_org_checkout', { id: o().id, ...body, dark_mode: mode() === 'dark', language: uiLocale() }),
        () => tr('orgs.checkout_opened'),
      )
      .then((r) => {
        if (r?.checkout_url) void openUrl(r.checkout_url).catch(() => {});
        seatsText.set('');
      });
  const pay = () => {
    const w = way();
    checkout(typeof w === 'number' ? { pay: 'prepaid', months: w, seats: seats() } : { pay: 'subscription', interval: w, seats: seats() });
  };
  const ways: Way[] = ['monthly', 'yearly', 1, 3, 12];
  const wayLabel = (w: Way) => (w === 'monthly' ? tr('orgs.pay_monthly') : w === 'yearly' ? tr('orgs.pay_yearly') : tr('orgs.pay_months', { months: w }));
  const seatsField = () => (
    <View class="flex-row items-center gap-(--space-2)">
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('orgs.seats_label')}</Text>
      <View class="w-20">
        <TextField value={seatsText() || String(seats())} onChange={seatsText.set} label={tr('orgs.seats_label')} testID="org-seats" />
      </View>
    </View>
  );
  const portal = () =>
    void props
      .act('portal', () => op<{ portal_url: string }>('hub_test_portal'))
      .then((r) => {
        if (r?.portal_url) void openUrl(r.portal_url).catch(() => {});
      });
  return (
    <View class="gap-(--space-2)" testID={`org-billing-${o().id}`}>
      {b() && o().state === 'active' ? (
        <Text class={muted} testID="org-billing-line">
          {b()!.pay === 'subscription'
            ? tr('orgs.billing_sub', {
                seats: b()!.seats,
                interval: tr(b()!.interval === 'yearly' ? 'orgs.year' : 'orgs.month'),
                date: dateOf(b()!.period_end),
              })
            : tr('orgs.billing_prepaid', { seats: b()!.seats, date: dateOf(b()!.period_end) })}
        </Text>
      ) : null}
      {fresh() ? (
        <>
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) text-foreground">{tr('orgs.pay_title')}</Text>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {ways.map((w) => (
              <Chip label={wayLabel(w)} selected={way() === w} onPress={() => way.set(w)} size="sm" testID={`org-way-${w}`} />
            ))}
          </View>
          <View class="flex-row items-center gap-(--space-2)">
            {seatsField()}
            <Button
              label={tr('orgs.pay', { price: cents(priceOf(way(), seats())) })}
              icon="external-link"
              disabled={!!props.busy() || seats() < least()}
              onPress={pay}
              testID="org-pay"
            />
          </View>
          <Text class={muted}>{tr('orgs.pay_note')}</Text>
        </>
      ) : b()?.pay === 'subscription' && o().state !== 'canceling' ? (
        <>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {seatsField()}
            <Button
              label={tr('orgs.change_seats', { seats: seats() })}
              variant="tonal"
              disabled={!!props.busy() || seats() === b()!.seats || seats() < least()}
              onPress={() => checkout({ seats: seats() })}
              testID="org-change-seats"
            />
            <Button
              label={tr('orgs.cancel_renewal')}
              variant="text"
              disabled={!!props.busy()}
              onPress={() =>
                void props
                  .act(
                    'cancel',
                    () => op<{ until: string | null }>('hub_org_cancel', { id: o().id }),
                    (r) => tr('orgs.canceled_renewal', { date: dateOf(r.until) }),
                  )
                  .then(props.done)
              }
              testID="org-cancel"
            />
            <Button label={tr('orgs.manage_payment')} icon="external-link" variant="text" disabled={!!props.busy()} onPress={portal} testID="org-portal" />
          </View>
          <Text class={muted}>{tr('orgs.seats_hint')}</Text>
        </>
      ) : b()?.pay === 'prepaid' ? (
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {([1, 3, 12] as const).map((m) => (
            <Button
              label={`${tr('orgs.renew')} · ${tr('orgs.pay_months', { months: m })}`}
              variant="tonal"
              size="sm"
              disabled={!!props.busy()}
              onPress={() => checkout({ months: m, seats: b()!.seats })}
              testID={`org-renew-${m}`}
            />
          ))}
          {seatsField()}
          <Button
            label={tr('orgs.add_seats', { price: cents(prorate(MONTH * Math.max(0, seats() - b()!.seats), b()!.period_end)) })}
            variant="text"
            size="sm"
            disabled={!!props.busy() || seats() <= b()!.seats}
            onPress={() => checkout({ seats: seats() })}
            testID="org-add-seats"
          />
        </View>
      ) : null}
    </View>
  );
}
