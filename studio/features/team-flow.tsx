// Buying Team, one step at a time in a dialog (docs/decisions/hub.md#lifecycle): the team's name, how it pays (a card
// renewing every month or year, or 1, 3 or 12 months paid once with WeChat Pay, Alipay or a card) and how many seats;
// paying for them on Waffo's checkout page (hub_org_create makes the organization, pending until paid;
// hub_org_checkout opens the page; hub_org is asked again until the payment has opened it); inviting people by email
// (hub_org_invite, each invitation holds a seat, and whoever accepts takes it with nothing more to do); done. Settings ›
// 组织 opens it (购买 Team, or 继续开通 for one still waiting for its payment), as does an organization's 邀请成员, at
// the invite step. Nothing here is the UI's alone: each step is an operation the CLI and MCP have too.
import { openUrl, Scroll, Text, View } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here, scoped, type Win } from '../scope';
import { tell, tellError } from '../store';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { dialogBox } from '../ui/dialog';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { ListCard, ListRow } from '../ui/list';
import { Enter } from '../ui/motion';
import { CircularProgress } from '../ui/progress';
import { SEAT_GB, TEAM_MONTH, TEAM_YEAR } from './team-offer';
import { loadOrgs, myOrgs, type Org } from './org-data';
import { errorWords } from './error-words';

/** The steps, in order. */
export const TEAM_STEPS = ['start', 'pay', 'invite', 'done'] as const;
export type TeamStep = (typeof TEAM_STEPS)[number];
/** A subscription renewed by card every month or year, or a period paid once (WeChat Pay, Alipay, a card) that does
 * not renew. */
type Interval = 'monthly' | 'yearly' | 'prepaid';
type Months = 1 | 3 | 12;

const open = scoped(false);
const step = scoped<TeamStep>('start');
/** The organization being bought once hub_org_create made it (pending until paid). */
const org = scoped<Org | null>(null);
const name = scoped('');
const seats = scoped(3);
const interval = scoped<Interval>('yearly');
/** How long a period paid once lasts. */
const months = scoped<Months>(3);
/** The checkout page is open and the payment not seen yet. */
const waiting = scoped(false);
const busy = scoped(false);
const emails = scoped<string[]>([]);
const draft = scoped('');
/** Each invitation the Hub refused, with why. */
const refused = scoped<{ email: string; why: string }[]>([]);
/** Called once it closes, the organization open (or null): Settings shows it. */
let onClosed: ((id: string | null) => void) | null = null;
/** Called when the organization changed under the dialog (paid, people invited): the page behind it shows it so. */
let onChanged: ((id: string) => void) | null = null;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** How often the dialog asks whether the payment has come through, while the checkout page is open. */
const POLL_MS = 3000;
/** How long the payment is waited for before the dialog stops asking the Hub every few seconds (cost/reconnect-forever). */
const POLL_DEADLINE_MS = 30 * 60_000;
const paid = (o: Org | null) => !!o && (o.state === 'active' || o.state === 'canceling');
/** What a seat costs for what is bought (hub/billing.ts prepaidUsd: twelve months cost a year). */
const perSeat = () => (interval() === 'yearly' ? TEAM_YEAR : interval() === 'monthly' ? TEAM_MONTH : months() === 12 ? TEAM_YEAR : TEAM_MONTH * months());
/** The line that says what is bought: seats × a seat's price, and for how long. */
const sumLine = () =>
  interval() === 'prepaid'
    ? tr('team.sum_prepaid', { seats: seats(), price: perSeat(), months: months() })
    : tr(interval() === 'yearly' ? 'team.sum_year' : 'team.sum_month', { seats: seats(), price: perSeat() });
const wayName = () => (interval() === 'prepaid' ? tr('team.prepaid_for', { months: months() }) : tr(`team.${interval()}`));
const total = () => perSeat() * seats();

/** Opens the Team dialog: at the start, or for an organization at the step it is at (paying for a pending one,
 * inviting into a paid one). `closed` hears which organization to show after. */
export async function openTeamFlow(
  o: {
    org?: string;
    step?: TeamStep;
    closed?: (id: string | null) => void;
    changed?: (id: string) => void;
  } = {},
) {
  onClosed = o.closed ?? null;
  onChanged = o.changed ?? null;
  emails.set([]);
  draft.set('');
  refused.set([]);
  waiting.set(false);
  busy.set(false);
  // one already made and waiting for its payment: carry on paying for it (a person has one unpaid at a time)
  const waitingOne = myOrgs()?.find((c) => c.role === 'owner' && c.state === 'pending');
  if (!o.org && waitingOne) return openTeamFlow({ ...o, org: waitingOne.id, step: 'pay' });
  if (!o.org) {
    org.set(null);
    name.set('');
    seats.set(3);
    interval.set('yearly');
    step.set('start');
    open.set(true);
    return;
  }
  const w = here();
  try {
    const got = await rpc('hub_org', { id: o.org }, w);
    w.run(() => {
      org.set(got);
      name.set(got.name);
      seats.set(Math.max(got.seats, got.taken, 1));
      step.set(o.step ?? (paid(got) ? 'invite' : 'pay'));
      open.set(true);
    });
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
}

function close() {
  open.set(false);
  waiting.set(false);
  const id = org()?.id ?? null;
  void loadOrgs();
  onClosed?.(id);
  onClosed = null;
  onChanged = null;
}

/** 下一步：付款. Makes the organization the first time, renames it when the name changed after. */
async function toPay() {
  const w = here();
  busy.set(true);
  try {
    const n = name().trim();
    const o = org();
    const made = !o ? await rpc('hub_org_create', { name: n }, w) : o.name !== n ? await rpc('hub_org_rename', { id: o.id, name: n }, w) : o;
    w.run(() => {
      org.set(made);
      step.set('pay');
    });
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  } finally {
    w.run(() => busy.set(false));
  }
}

/** Opens Waffo's checkout page, then waits for the payment to open the organization. */
async function pay() {
  const w = here();
  const o = org();
  if (!o) return;
  busy.set(true);
  try {
    const every = interval();
    const r = await rpc(
      'hub_org_checkout',
      {
        id: o.id,
        ...(every === 'prepaid' ? { pay: 'prepaid' as const, months: months() } : { pay: 'subscription' as const, interval: every }),
        seats: seats(),
      },
      w,
    );
    void openUrl(r.checkout_url).catch(() => {});
    w.run(() => waiting.set(true));
    poll(w, o.id, Date.now() + POLL_DEADLINE_MS);
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  } finally {
    w.run(() => busy.set(false));
  }
}

/** Asks again and again, in window `w`, whether the payment came through, while its dialog still waits for it. */
function poll(w: Win, id: string, deadline: number) {
  setTimeout(() => {
    const still = w.run(() => open() && step() === 'pay' && waiting() && org()?.id === id);
    if (!still || Date.now() > deadline) return;
    void check(id, w).then((done) => !done && poll(w, id, deadline));
  }, POLL_MS);
}

/** Whether the payment came through: then on to inviting. */
async function check(id: string, w: Win = here()): Promise<boolean> {
  try {
    const o = await rpc('hub_org', { id }, w);
    return w.run(() => {
      org.set(o);
      if (!paid(o)) return false;
      waiting.set(false);
      step.set('invite');
      onChanged?.(id);
      return true;
    });
  } catch {
    return false;
  }
}

/** Seats an invitation may still take: all of them less members and open invitations, less those added here. */
const free = () => {
  const o = org();
  return o ? o.seats - o.taken - emails().length : 0;
};

function addEmail(raw: string) {
  const e = raw.trim().replace(/[,;]$/, '').toLowerCase();
  if (!e) return;
  if (!EMAIL.test(e)) return tell(tr('team.not_email', { email: e }));
  if (emails().includes(e) || org()?.members.some((m) => m.email?.toLowerCase() === e) || org()?.invitations.some((i) => i.email === e))
    return tell(tr('team.already', { email: e }));
  if (free() <= 0) return tell(tr('team.no_seat'));
  emails.set([...emails(), e]);
  draft.set('');
}

/** Sends each invitation; one refused leaves the others sent. */
async function invite() {
  const w = here();
  const o = org();
  if (!o) return;
  if (draft().trim()) addEmail(draft());
  busy.set(true);
  const no: { email: string; why: string }[] = [];
  let latest = o;
  for (const email of emails()) {
    try {
      latest = await rpc('hub_org_invite', { id: o.id, email }, w);
    } catch (e) {
      no.push({ email, why: errorWords(e) });
    }
  }
  w.run(() => {
    org.set(latest);
    onChanged?.(o.id);
    refused.set(no);
    emails.set(no.map((x) => x.email));
    busy.set(false);
    if (!no.length) step.set('done');
  });
}

const body = 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground';
const small = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
const label = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground';
const title = 'text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground';

/** Where the steps are: a bar each, filled up to the one shown, and their names. */
function Steps() {
  const at = () => TEAM_STEPS.indexOf(step());
  return (
    <View class="flex-row gap-(--space-3)" testID="team-steps">
      {TEAM_STEPS.map((s, k) => (
        <View class="flex-1 gap-(--space-3)">
          <View class={`h-1 rounded-(--radius-full) ${k <= at() ? 'bg-primary' : 'bg-surface-container-highest'}`} />
          <View class="flex-row items-center gap-(--space-1)">
            {k < at() ? <Icon name="check" size={14} tone="primary" /> : null}
            <Text
              class={`text-(length:--type-label-medium) leading-(--type-label-medium-line) ${k === at() ? 'font-medium text-foreground' : k < at() ? 'text-primary' : 'text-muted-foreground'}`}
            >
              {tr(`team.step_${s}`)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** One way to pay, as a card: its price a seat and what that is per. */
function Way(props: { value: Interval }) {
  const on = () => interval() === props.value;
  return (
    <Press
      onPress={() => interval.set(props.value)}
      selected={on()}
      accessibilityLabel={tr(`team.${props.value}`)}
      class="flex-1 gap-(--space-1) rounded-(--radius-lg) bg-surface-container-highest px-(--space-5) py-(--space-4) hover:bg-accent selected:bg-secondary-container"
      testID={`team-way-${props.value}`}
    >
      <View class="flex-row items-center gap-(--space-2)">
        <Text class={label}>{tr(`team.${props.value}`)}</Text>
        {props.value === 'yearly' ? (
          <Chip
            label={tr('team.save', {
              percent: Math.round((1 - TEAM_YEAR / (TEAM_MONTH * 12)) * 100),
            })}
            tone="good"
            size="sm"
          />
        ) : null}
      </View>
      <Text class="tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground">
        ${props.value === 'yearly' ? TEAM_YEAR : TEAM_MONTH}
      </Text>
      <Text class={small}>
        {tr(props.value === 'yearly' ? 'team.per_seat_year' : props.value === 'prepaid' ? 'team.per_seat_once' : 'team.per_seat_month')}
      </Text>
    </Press>
  );
}

function Start() {
  return (
    <Enter class="gap-(--space-5)">
      <View class="gap-(--space-1)">
        <Text class={title}>{tr('team.start_title')}</Text>
        <Text class={body}>{tr('team.start_body')}</Text>
      </View>
      <TextField value={name()} onChange={name.set} label={tr('team.name')} placeholder={tr('team.name_placeholder')} autoFocus testID="team-name" />
      <View class="gap-(--space-2)">
        <Text class={label}>{tr('team.how')}</Text>
        <View class="flex-row gap-(--space-3)">
          <Way value="monthly" />
          <Way value="yearly" />
          <Way value="prepaid" />
        </View>
        {interval() === 'prepaid' ? (
          <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="team-months">
            {([1, 3, 12] as const).map((m) => (
              <Chip label={tr('orgs.pay_months', { months: m })} selected={months() === m} onPress={() => months.set(m)} testID={`team-months-${m}`} />
            ))}
          </View>
        ) : null}
      </View>
      <View class="gap-(--space-2)">
        <Text class={label}>{tr('team.seats')}</Text>
        <View class="flex-row flex-wrap items-center gap-(--space-4)">
          <View class="flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-highest p-(--space-1)">
            <IconButton
              icon="minus"
              label={tr('team.fewer')}
              variant="tonal"
              disabled={seats() <= 1}
              onPress={() => seats.set(seats() - 1)}
              testID="team-fewer"
            />
            <Text
              class="w-14 text-center tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground"
              testID="team-seats"
            >
              {seats()}
            </Text>
            <IconButton
              icon="plus"
              label={tr('team.more')}
              variant="tonal"
              disabled={seats() >= 500}
              onPress={() => seats.set(seats() + 1)}
              testID="team-more"
            />
          </View>
          <Text class={`flex-1 tabular-nums ${body}`}>{tr('team.seats_note', { gb: seats() * SEAT_GB })}</Text>
        </View>
        {/* a tile a seat, the first one yours: what the number buys, at a glance */}
        <View class="flex-row flex-wrap gap-(--space-2)">
          {Array.from({ length: Math.min(seats(), 40) }, (_, k) => (
            <View class={`h-6 w-6 items-center justify-center rounded-(--radius-sm) ${k ? 'bg-primary-container' : 'bg-primary'}`}>
              {k ? null : <Icon name="user" size={14} tone="primary-foreground" />}
            </View>
          ))}
        </View>
      </View>
      <View class="flex-row items-center gap-(--space-4) rounded-(--radius-lg) bg-surface-container-lowest px-(--space-5) py-(--space-4)">
        <View class="flex-1 gap-(--space-1)">
          <Text class={`tabular-nums ${body}`}>{sumLine()}</Text>
          <Text class={small}>{tr(interval() === 'prepaid' ? 'team.renews_prepaid' : interval() === 'yearly' ? 'team.renews_year' : 'team.renews_month')}</Text>
        </View>
        <Text class="tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground" testID="team-total">
          ${total()}
        </Text>
      </View>
    </Enter>
  );
}

function Pay() {
  return (
    <Enter class="gap-(--space-5)">
      <View class="gap-(--space-1)">
        <Text class={title}>{tr('team.pay_title')}</Text>
        <Text class={body}>{tr(interval() === 'prepaid' ? 'team.pay_body_prepaid' : 'team.pay_body')}</Text>
      </View>
      <ListCard>
        <ListRow index={0} count={3} icon="users" headline={org()?.name ?? name()} supporting={wayName()} fill="highest" />
        <ListRow index={1} count={3} icon="user" headline={sumLine()} supporting={tr('team.seats_note', { gb: seats() * SEAT_GB })} fill="highest" />
        <ListRow index={2} count={3} icon="receipt" headline={tr('team.due_today', { price: total() })} fill="highest" testID="team-due" />
      </ListCard>
      {waiting() ? (
        <Enter class="flex-row items-center gap-(--space-4) rounded-(--radius-lg) bg-surface-container-lowest p-(--space-5)" testID="team-waiting">
          <CircularProgress size={24} />
          <View class="flex-1 gap-(--space-1)">
            <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) text-foreground">{tr('team.waiting')}</Text>
            <Text class={small}>{tr('team.waiting_body')}</Text>
          </View>
          <Button label={tr('team.reopen')} variant="text" size="sm" disabled={busy()} onPress={() => void pay()} testID="team-reopen" />
        </Enter>
      ) : null}
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name="lock" size={14} tone="muted-foreground" />
        <Text class={`flex-1 ${small}`}>{tr('team.secure')}</Text>
      </View>
    </Enter>
  );
}

function Invite() {
  const o = () => org();
  const taken = () => (o()?.taken ?? 0) + emails().length;
  return (
    <Enter class="gap-(--space-5)">
      <View class="items-center gap-(--space-2)">
        <Enter from="grow" class="h-16 w-16 items-center justify-center rounded-(--radius-xl) bg-good">
          <Icon name="check" size={24} tone="good-foreground" />
        </Enter>
        <Text class={`text-center ${title}`}>{tr('team.invite_title')}</Text>
        <Text class={`text-center ${body}`}>
          {tr('team.invite_body', {
            name: o()?.name ?? '',
            seats: o()?.seats ?? 0,
          })}
        </Text>
      </View>
      <View class="gap-(--space-2)">
        <TextField
          value={draft()}
          onChange={(v) => {
            // a comma, semicolon or space after an address adds it, as Enter does
            if (/[,;\s]$/.test(v)) addEmail(v);
            else draft.set(v);
          }}
          onSubmit={() => addEmail(draft())}
          label={tr('team.invite_label')}
          placeholder="name@example.com"
          icon="mail"
          autoFocus
          testID="team-email"
        />
        {emails().length ? (
          <View class="flex-row flex-wrap gap-(--space-2)" testID="team-emails">
            {emails().map((e) => (
              <Chip label={e} icon="mail" tone="secondary" onPress={() => emails.set(emails().filter((x) => x !== e))} testID={`team-email-${e}`} />
            ))}
          </View>
        ) : null}
        {refused().map((r) => (
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">
            {tr('team.refused', { email: r.email, why: r.why })}
          </Text>
        ))}
      </View>
      <View class="gap-(--space-2)">
        <View class="flex-row">
          <Text class={`flex-1 ${label}`}>{tr('team.seats')}</Text>
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground" testID="team-taken">
            {tr(free() > 0 ? 'team.taken' : 'team.taken_full', {
              taken: taken(),
              seats: o()?.seats ?? 0,
            })}
          </Text>
        </View>
        <View class="h-2 flex-row gap-(--space-1) overflow-hidden rounded-(--radius-full) bg-surface-container-highest">
          <View
            class="rounded-(--radius-full) bg-primary"
            style={{
              width: `${((o()?.taken ?? 0) / Math.max(1, o()?.seats ?? 1)) * 100}%`,
            }}
          />
          <View
            class="rounded-(--radius-full) bg-primary-container"
            style={{
              width: `${(emails().length / Math.max(1, o()?.seats ?? 1)) * 100}%`,
            }}
          />
        </View>
        <Text class={small}>{tr('team.accept_note')}</Text>
      </View>
    </Enter>
  );
}

function Done() {
  const o = () => org();
  return (
    <Enter class="gap-(--space-5)">
      <View class="gap-(--space-1)">
        <Text class={title}>{tr('team.done_title')}</Text>
        <Text class={body}>{tr('team.done_body', { name: o()?.name ?? '' })}</Text>
      </View>
      <ListCard testID="team-done-list">
        {(o()?.members ?? []).map((m, k, all) => (
          <ListRow
            index={k}
            count={all.length + (o()?.invitations.length ?? 0)}
            icon={m.role === 'owner' ? 'crown' : 'user'}
            headline={m.name}
            supporting={m.email ?? undefined}
            fill="highest"
            trailing={<Chip label={tr('team.seated')} icon="check" tone="good" size="sm" />}
          />
        ))}
        {(o()?.invitations ?? []).map((i, k) => (
          <ListRow
            index={(o()?.members.length ?? 0) + k}
            count={(o()?.members.length ?? 0) + (o()?.invitations.length ?? 0)}
            icon="mail"
            headline={i.email}
            supporting={tr('team.accept_note')}
            fill="highest"
            trailing={<Chip label={tr('team.pending_accept')} icon="clock" tone="secondary" size="sm" />}
            testID={`team-invited-${i.email}`}
          />
        ))}
      </ListCard>
      <View class="flex-row gap-(--space-2)">
        {(['email', 'sign_in', 'seat'] as const).map((s, k) => (
          <View class="flex-1 gap-(--space-1) rounded-(--radius-lg) bg-surface-container-lowest p-(--space-4)">
            <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) text-foreground">{`${k + 1} · ${tr(`team.how_${s}`)}`}</Text>
            <Text class={small}>{tr(`team.how_${s}_body`)}</Text>
          </View>
        ))}
      </View>
    </Enter>
  );
}

/** The Team dialog, mounted once beside the app's other dialogs. */
export function TeamFlowDialog() {
  return (
    <Dialog
      open={open()}
      onOpenChange={({ open: o }) => !o && close()}
      accessibilityLabel={tr('team.dialog')}
      style={dialogBox(600)}
      class="m-auto gap-(--space-5) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="team-dialog"
    >
      <View class="flex-row items-center gap-(--space-2)">
        <Chip label="Team" icon="sparkles" tone="primary" size="sm" />
        <View class="flex-1" />
        <IconButton icon="x" label={tr('team.close')} size="sm" onPress={close} testID="team-close" />
      </View>
      <Steps />
      <Scroll class="shrink" contentClass="gap-(--space-4)" testID={`team-step-${step()}`}>
        {step() === 'start' ? <Start /> : step() === 'pay' ? <Pay /> : step() === 'invite' ? <Invite /> : <Done />}
      </Scroll>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        {step() === 'start' ? (
          <>
            <View class="flex-1" />
            <Button label={tr('common.cancel')} variant="text" onPress={close} testID="team-cancel" />
            <Button label={tr('team.to_pay')} icon="arrow-right" disabled={busy() || !name().trim()} onPress={() => void toPay()} testID="team-next" />
          </>
        ) : step() === 'pay' ? (
          <>
            <Button label={tr('team.back')} variant="text" disabled={busy()} onPress={() => (waiting.set(false), step.set('start'))} testID="team-back" />
            <View class="flex-1" />
            {waiting() ? (
              <Button label={tr('team.check')} variant="tonal" disabled={busy()} onPress={() => void check(org()!.id)} testID="team-check" />
            ) : (
              <Button
                label={tr(interval() === 'prepaid' ? 'team.pay_once' : 'team.pay', { price: total() })}
                icon="credit-card"
                disabled={busy()}
                onPress={() => void pay()}
                testID="team-pay"
              />
            )}
          </>
        ) : step() === 'invite' ? (
          <>
            <Button label={tr('team.later')} variant="text" disabled={busy()} onPress={() => step.set('done')} testID="team-later" />
            <View class="flex-1" />
            <Button
              label={emails().length ? tr('team.send', { count: emails().length }) : tr('team.send_none')}
              icon="mail"
              disabled={busy() || (!emails().length && !EMAIL.test(draft().trim()))}
              onPress={() => void invite()}
              testID="team-send"
            />
          </>
        ) : (
          <>
            <View class="flex-1" />
            <Button label={tr('team.finish')} icon="arrow-right" onPress={close} testID="team-finish" />
          </>
        )}
      </View>
    </Dialog>
  );
}
