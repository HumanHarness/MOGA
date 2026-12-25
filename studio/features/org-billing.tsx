// What an organization pays for, in Settings › 方案与账单 (docs/decisions/hub.md#lifecycle): its state said in words
// (waiting for payment, renewal cancelled, a failed charge, paused), and for its owner what fits it now: paying for it
// in the Team dialog while it is unpaid or paused (team-flow.tsx), its seats while a subscription runs
// (hub_org_checkout; hub_org_cancel stops it renewing), the next period or more seats while a prepaid one does. Paused
// by a charge that failed, its subscription may still charge: it is canceled, or its card changed, before paying again.
import { openUrl, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { rpc } from '../api';
import type { RpcInput } from '../../core/operation-rpc.ts';
import type { Win } from '../scope';
import { openTeamFlow } from './team-flow';
import type { OrgPay } from './org-data';
import { TEAM_MONTH as MONTH } from './team-offer';

type Act = <T>(key: string, run: (w: Win) => Promise<T>, done?: (r: T) => string) => Promise<T | undefined>;

const seatInput = signal({ org: '', value: '' });
const dateOf = (iso: string | null | undefined) => (iso ?? '').slice(0, 10);
const cents = (n: number) => (Math.round(n * 100) / 100).toFixed(n % 1 ? 2 : 0);
/** The days left of a period, as the Hub charges them (30-day months, at least half a month's half). */
const prorate = (perMonth: number, until: string | null) => Math.max(0.5, (perMonth * Math.max(0, Date.parse(until ?? '') - Date.now())) / (30 * 86_400_000));

const muted = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

/** A charge failed and its subscription ended: it works until `suspends`, and is paid for again as a stopped one is. */
export const lapsed = (o: OrgPay) => o.state === 'past_due' && o.billing?.status === 'canceled';

/** The organization's state in words, for everyone in it; nothing while it simply works. `mine`: said to its owner, who
 * can do something about the subscription that stopped it. */
export function OrgStateNote(props: { o: OrgPay; mine?: boolean }) {
  const o = () => props.o;
  const line = () =>
    o().payment_review
      ? tr('orgs.payment_review')
      : o().state === 'pending'
        ? tr('orgs.pending_note')
        : o().state === 'canceling'
          ? tr('orgs.state_canceling', { date: dateOf(o().billing?.period_end) })
          : o().state === 'past_due'
            ? tr(lapsed(o()) ? 'orgs.state_lapsed' : 'orgs.state_past_due', { date: dateOf(o().suspends) })
            : o().state === 'suspended'
              ? tr(props.mine && o().billing?.earlier ? `orgs.earlier_${o().billing!.earlier!}` : 'orgs.state_suspended')
              : '';
  const bad = () => o().state === 'past_due' || o().state === 'suspended';
  // only the states line() words have a chip
  const chip = () => o().state as 'pending' | 'canceling' | 'past_due' | 'suspended';
  return line() ? (
    <View class="flex-row items-start gap-(--space-2)" testID={`org-state-${o().state}`}>
      {!o().payment_review ? (
        <Chip label={tr(`orgs.state_${chip()}_chip`)} icon={bad() ? 'circle-exclamation-point' : 'clock'} tone={bad() ? 'bad' : 'secondary'} size="sm" />
      ) : null}
      <Text class={`flex-1 ${muted}`}>{line()}</Text>
    </View>
  ) : null;
}

/** How the organization pays, and what its owner may buy now. */
export function OrgBilling(props: { o: OrgPay; busy: () => string; act: Act; done: () => void }) {
  const o = () => props.o;
  const b = () => o().billing;
  const currentEnd = () => b()?.scheduled?.[0]?.since ?? b()?.period_end ?? null;
  const fresh = () => o().state === 'pending' || o().state === 'suspended' || lapsed(o());
  const least = () => Math.max(1, o().taken);
  const seatsText = () => (seatInput().org === o().id ? seatInput().value : '');
  const setSeats = (value: string) => seatInput.set({ org: o().id, value });
  const seats = () => {
    const n = Math.floor(Number(seatsText()));
    return Number.isFinite(n) && n >= 1 ? n : fresh() ? least() : (b()?.seats ?? least());
  };
  const checkout = (body: Omit<RpcInput<'hub_org_checkout'>, 'id'>) =>
    void props
      .act(
        'checkout',
        (w) => rpc('hub_org_checkout', { id: o().id, ...body }, w),
        () => tr('orgs.checkout_opened'),
      )
      .then((r) => {
        if (r?.checkout_url) void openUrl(r.checkout_url).catch(() => {});
        setSeats('');
      });
  const seatsField = () => (
    <View class="flex-row items-center gap-(--space-2)">
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('orgs.seats_label')}</Text>
      <View class="w-20">
        <TextField value={seatsText() || String(seats())} onChange={setSeats} label={tr('orgs.seats_label')} testID="org-seats" />
      </View>
    </View>
  );
  const cancel = (label: string, variant: 'text' | 'tonal') => (
    <Button
      label={label}
      variant={variant}
      disabled={!!props.busy()}
      onPress={() =>
        void props
          .act(
            'cancel',
            (w) => rpc('hub_org_cancel', { id: o().id }, w),
            (r) =>
              o().state !== 'suspended' && o().state !== 'past_due'
                ? tr('orgs.canceled_renewal', { date: dateOf(r.until) })
                : tr(r.canceling ? 'orgs.earlier_asked' : 'orgs.earlier_over'),
          )
          .then(props.done)
      }
      testID="org-cancel"
    />
  );
  const card = () => (
    <Button label={tr('orgs.manage_payment')} icon="external-link" variant="text" disabled={!!props.busy()} onPress={portal} testID="org-portal" />
  );
  const portal = () =>
    void props
      .act('portal', (w) => rpc('hub_test_portal', {}, w))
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
            : tr('orgs.billing_prepaid', {
                seats: b()!.seats,
                date: dateOf(currentEnd()),
              })}
        </Text>
      ) : null}
      {b()?.scheduled?.map((change) => (
        <Text class={muted}>{tr('orgs.scheduled_seats', { seats: change.seats, date: dateOf(change.since) })}</Text>
      ))}
      {b()?.pay === 'prepaid' && b()?.scheduled?.length ? <Text class={muted}>{tr('orgs.paid_through', { date: dateOf(b()!.period_end) })}</Text> : null}
      {b()?.earlier ? (
        // paid for again only once the subscription that stopped it is over
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {cancel(tr(b()!.earlier === 'canceling' ? 'orgs.earlier_check' : 'orgs.earlier_cancel'), 'tonal')}
          {b()!.earlier === 'canceling' ? null : card()}
        </View>
      ) : o().state === 'pending' && o().payment_review ? null : fresh() ? (
        <View class="flex-row">
          <Button
            label={tr(o().state === 'pending' ? 'orgs.finish_buying' : 'orgs.pay_again')}
            icon="credit-card"
            disabled={!!props.busy()}
            onPress={() =>
              void openTeamFlow({
                org: o().id,
                step: 'pay',
                closed: props.done,
              })
            }
            testID="org-pay"
          />
        </View>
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
            {cancel(tr('orgs.cancel_renewal'), 'text')}
            {card()}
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
              disabled={!!props.busy() || seats() < least()}
              onPress={() => checkout({ months: m, seats: seats() })}
              testID={`org-renew-${m}`}
            />
          ))}
          {seatsField()}
          <Button
            label={tr('orgs.add_seats', {
              price: cents(prorate(MONTH * Math.max(0, seats() - b()!.seats), currentEnd())),
            })}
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
