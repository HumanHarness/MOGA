// Organizations (docs/decisions/hub.md#organizations): a space several people share on MOGA Hub. Settings › 组织 is
// where its people are managed: with none, one way in (购买 Team, the Team dialog: team-flow.tsx); with one, who it is
// (its name, one's role, its seats and space) and its members and their roles, inviting (the Team dialog's invite
// step), taking an invitation back, removing someone, leaving, deleting. What it pays is Settings › 方案与账单
// (billing-page.tsx, org-billing.tsx). What it keeps (its cloud projects and packages) shows where one's own do: the
// start screen and the 素材 panel. What a person may do follows their role and the organization's state
// (hub/org-life.ts): admins and the owner invite while it is paid, remove and change roles; the owner pays for it and
// deletes it. A new one waits for its owner to pay before anyone can use it.
import { signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { ListCard, ListRow } from '../ui/list';
import { rpc } from '../api';
import { here, type Win } from '../scope';
import { tell, tellError } from '../store';
import { size } from './imports';
import { OrgStateNote, lapsed } from './org-billing';
import { loadOrgs, myOrgs, type Org, type OrgRole } from './org-data';
import { openTeamFlow } from './team-flow';
import { TEAM_MONTH, TEAM_YEAR, SEAT_GB } from './team-offer';
import { account, loadAccount, requireSignIn } from './account';
import { errorWords } from './error-words';

/** The organization opened under its row, as hub_org read it. */
const shown = signal<Org | null>(null);
const busy = signal('');
const bytes = (n: number) => (n <= 0 ? '0 GB' : n < 1024 ? '1 KB' : size(n));

/** Runs one action on an organization: its notice, or why it failed, goes to the window it was pressed in. */
async function act<T>(key: string, run: (w: Win) => Promise<T>, done?: (r: T) => string) {
  const w = here();
  busy.set(key);
  try {
    const r = await run(w);
    if (done) w.run(() => tell(done(r)));
    return r;
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  } finally {
    busy.set('');
  }
}

const openOrg = async (id: string) => {
  const o = await act(`open-${id}`, (w) => rpc('hub_org', { id }, w));
  if (o) shown.set(o);
};
const refresh = (o: Org | { left: string } | { id: string; removed: string } | { deleted: true } | undefined) => {
  if (o && 'removed' in o) {
    // removed while WorkOS could not be read for the organization's view: it is still theirs, so it stays shown,
    // without the person removed, and is read again
    const was = shown();
    if (was?.id === o.id) shown.set({ ...was, members: was.members.filter((m) => m.id !== o.removed) });
    void loadOrgs();
    void openOrg(o.id);
    return;
  }
  // left or deleted: the next one, if any, is shown
  shown.set(o && 'members' in o ? o : null);
  void loadOrgs().then(showFirst);
};
/** After the Team dialog closes: the organization it bought or invited into, as it is now. */
const reopen = (id: string | null) => void loadOrgs().then((all) => (id ? void openOrg(id) : showFirst(all)));
/** The first organization, unless the one shown is still theirs. */
const showFirst = (all: { id: string }[]) => {
  if (all[0] && !all.some((c) => c.id === shown()?.id)) void openOrg(all[0].id);
  if (!all.length) shown.set(null);
};

const body = 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground';
const small = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

/** A share of a bar: taken, and (lighter) held by open invitations. */
function Meter(props: { parts: { value: number; tone: 'bg-primary' | 'bg-primary-container' }[]; of: number }) {
  return (
    <View class="h-2 flex-row gap-(--space-1) overflow-hidden rounded-(--radius-full) bg-surface-container-highest">
      {props.parts.map((p) => (
        <View
          class={`rounded-(--radius-full) ${p.tone}`}
          style={{
            width: `${Math.min(100, (p.value / Math.max(1, props.of)) * 100)}%`,
          }}
        />
      ))}
    </View>
  );
}

function Stat(props: { label: string; value: string; children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-low p-(--space-5)" testID={props.testID}>
      <Text class={small}>{props.label}</Text>
      <Text class="tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground">{props.value}</Text>
      {props.children}
    </View>
  );
}

/** With no organization: what Team is, and the one way in. */
function BuyTeam() {
  const buy = () => requireSignIn(() => void openTeamFlow({ closed: reopen, changed: reopen }));
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-6) rounded-(--radius-xl) bg-surface-container-low p-(--space-7)" testID="org-buy-team">
      <View class="min-w-64 flex-1 gap-(--space-4)">
        <View class="flex-row">
          <Chip label="Team" icon="sparkles" tone="primary" size="sm" />
        </View>
        <View class="gap-(--space-2)">
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('orgs.buy_title')}</Text>
          <Text class={body}>{tr('orgs.buy_body')}</Text>
        </View>
        <View class="gap-(--space-3)">
          {(
            [
              ['cloud', tr('orgs.buy_space', { gb: SEAT_GB })],
              ['users', tr('orgs.buy_invite')],
              ['shield-check', tr('orgs.buy_roles')],
            ] as const
          ).map(([icon, line]) => (
            <View class="flex-row items-center gap-(--space-3)">
              <Icon name={icon} size={20} tone="primary" />
              <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{line}</Text>
            </View>
          ))}
        </View>
        <View class="flex-row flex-wrap items-center gap-(--space-4)">
          <Button label={tr('orgs.buy')} icon="sparkles" size="lg" onPress={buy} testID="org-buy" />
          <Text class={`tabular-nums ${small}`}>{tr('orgs.buy_price', { month: TEAM_MONTH, year: TEAM_YEAR })}</Text>
        </View>
      </View>
      {/* seats, some taken and some free: what Team is, at a glance */}
      <View class="w-64 flex-row flex-wrap gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high p-(--space-5)">
        {Array.from({ length: 8 }, (_, k) => (
          <View class={`h-12 w-12 items-center justify-center rounded-(--radius-lg) ${k < 4 ? 'bg-primary-container' : 'bg-surface-container-lowest'}`}>
            <Icon name={k < 4 ? 'user' : 'plus'} size={20} tone={k < 4 ? 'on-primary-container' : 'muted-foreground'} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** Who the organization is, its seats and space, and its people. */
function OrgView(props: { o: Org; me: string | undefined; go: (to: 'billing') => void }) {
  const o = () => props.o;
  const me = () => o().members.find((m) => m.id === props.me);
  const admin = () => me()?.role === 'owner' || me()?.role === 'admin';
  // invitations while it is paid and not behind on a charge (hub/org-life.ts ORG_ALLOWS)
  const open = () => o().state === 'active' || o().state === 'canceling';
  const roleName = (r: OrgRole) => tr(`orgs.role_${r}`);
  const roleIcon = (r: OrgRole) => (r === 'owner' ? 'crown' : r === 'admin' ? 'key-round' : 'user');
  const fullFrom = () => o().billing?.scheduled?.find((p) => p.seats <= o().taken);
  const invite = () =>
    void openTeamFlow({
      org: o().id,
      step: 'invite',
      closed: reopen,
      changed: reopen,
    });
  return (
    <View class="gap-(--space-5)" testID={`org-detail-${o().id}`}>
      <View class="flex-row items-center gap-(--space-5) rounded-(--radius-xl) bg-surface-container-low p-(--space-5)">
        <View class="h-14 w-14 items-center justify-center rounded-(--radius-lg) bg-primary-container">
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-on-primary-container">
            {[...o().name.trim()][0]?.toUpperCase() ?? '?'}
          </Text>
        </View>
        <View class="flex-1 gap-(--space-1)">
          <Text class="truncate text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{o().name}</Text>
          <Text class={small} testID="org-who">
            {tr('orgs.you_are', {
              role: roleName(me()?.role ?? 'member'),
              plan: o().plan ? tr(o().plan === 'enterprise' ? 'orgs.plan_enterprise' : 'orgs.plan_team') : tr('orgs.unpaid'),
            })}
          </Text>
        </View>
        {admin() && open() ? (
          <Button label={tr('orgs.invite_people')} icon="plus" disabled={o().taken >= o().seats || !!fullFrom()} onPress={invite} testID="org-invite" />
        ) : me()?.role === 'owner' && o().billing?.earlier ? (
          <Button label={tr('orgs.earlier_open')} icon="receipt" onPress={() => props.go('billing')} testID="org-earlier" />
        ) : me()?.role === 'owner' && ((o().state === 'pending' && !o().payment_review) || o().state === 'suspended' || lapsed(o())) ? (
          <Button
            label={tr(o().state === 'pending' ? 'orgs.finish_buying' : 'orgs.pay_again')}
            icon="credit-card"
            onPress={() =>
              void openTeamFlow({
                org: o().id,
                step: 'pay',
                closed: reopen,
                changed: reopen,
              })
            }
            testID="org-pay"
          />
        ) : null}
      </View>
      <OrgStateNote o={o()} mine={me()?.role === 'owner'} />
      {o().state === 'pending' ? null : (
        <View class="flex-row flex-wrap gap-(--space-3)">
          <Stat label={tr('orgs.seats_label')} value={`${o().taken} / ${o().seats}`} testID="org-seats">
            <Meter
              of={o().seats}
              parts={[
                { value: o().members.length, tone: 'bg-primary' },
                { value: o().invitations.length, tone: 'bg-primary-container' },
              ]}
            />
          </Stat>
          <Stat label={tr('orgs.space')} value={`${bytes(o().used)} / ${bytes(o().quota)}`} testID="org-space">
            <Meter of={o().quota} parts={[{ value: o().used, tone: 'bg-primary' }]} />
          </Stat>
        </View>
      )}
      <View class="gap-(--space-3)">
        <View class="flex-row items-center gap-(--space-2)">
          <Text class="flex-1 text-(length:--type-title-small) leading-(--type-title-small-line) text-foreground">{tr('orgs.members')}</Text>
          <Text class={`tabular-nums ${small}`}>
            {tr('orgs.members_line', {
              members: o().members.length,
              invitations: o().invitations.length,
            })}
          </Text>
        </View>
        <ListCard testID={`org-members-${o().id}`}>
          {o().members.map((m, k, all) => (
            <ListRow
              index={k}
              count={all.length + o().invitations.length}
              icon={roleIcon(m.role)}
              headline={m.id === props.me ? tr('orgs.you', { name: m.name }) : m.name}
              supporting={m.email ?? undefined}
              testID={`org-member-${m.id}`}
              trailing={
                <View class="flex-row items-center gap-(--space-1)">
                  <Chip label={roleName(m.role)} icon={roleIcon(m.role)} size="sm" testID={`org-role-${m.id}`} />
                  {admin() && m.role !== 'owner' && m.id !== props.me ? (
                    <>
                      <IconButton
                        icon="key-round"
                        label={m.role === 'admin' ? tr('orgs.make_member') : tr('orgs.make_admin')}
                        size="sm"
                        disabled={!!busy()}
                        onPress={() =>
                          void act(`role-${m.id}`, (w) =>
                            rpc('hub_org_role', { id: o().id, user: m.id, role: m.role === 'admin' ? 'member' : 'admin' }, w),
                          ).then(refresh)
                        }
                        testID={`org-toggle-admin-${m.id}`}
                      />
                      <IconButton
                        icon="trash"
                        label={tr('orgs.remove')}
                        size="sm"
                        disabled={!!busy()}
                        onPress={() =>
                          void act(
                            `remove-${m.id}`,
                            (w) => rpc('hub_org_remove', { id: o().id, user: m.id }, w),
                            () => tr('orgs.removed', { name: m.name }),
                          ).then(refresh)
                        }
                        testID={`org-remove-${m.id}`}
                      />
                    </>
                  ) : null}
                </View>
              }
            />
          ))}
          {o().invitations.map((i, k) => (
            <ListRow
              index={o().members.length + k}
              count={o().members.length + o().invitations.length}
              icon="mail"
              headline={i.email}
              supporting={tr('orgs.invited_seat')}
              testID={`org-invitation-${i.email}`}
              trailing={
                <View class="flex-row items-center gap-(--space-1)">
                  <Chip label={tr('orgs.waiting_accept')} icon="clock" tone="secondary" size="sm" />
                  {admin() ? (
                    <IconButton
                      icon="x"
                      label={tr('orgs.revoke')}
                      size="sm"
                      disabled={!!busy()}
                      onPress={() => void act(`revoke-${i.id}`, (w) => rpc('hub_org_revoke', { id: o().id, invitation: i.id }, w)).then(refresh)}
                      testID={`org-revoke-${i.email}`}
                    />
                  ) : null}
                </View>
              }
            />
          ))}
        </ListCard>
        {admin() && open() && o().taken < o().seats && fullFrom() ? (
          <Text class={small}>
            {tr('orgs.scheduled_seats', { seats: fullFrom()!.seats, date: fullFrom()!.since.slice(0, 10) })} {tr('orgs.full', { seats: fullFrom()!.seats })}
          </Text>
        ) : null}
        {admin() && open() && o().taken >= o().seats ? <Text class={small}>{tr('orgs.full', { seats: o().seats })}</Text> : null}
      </View>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        {me()?.role === 'owner' ? (
          <Button label={tr('orgs.to_billing')} icon="receipt" variant="tonal" size="sm" onPress={() => props.go('billing')} testID="org-to-billing" />
        ) : null}
        <View class="flex-1" />
        {me()?.role === 'owner' ? (
          <Button
            label={tr('orgs.delete')}
            icon="trash"
            variant="text"
            size="sm"
            disabled={!!busy()}
            onPress={() => {
              const { id, name } = o();
              void act(
                'delete',
                (w) => rpc('hub_org_delete', { id }, w),
                () => tr('orgs.deleted', { name }),
              ).then(refresh);
            }}
            testID="org-delete"
          />
        ) : (
          <Button
            label={tr('orgs.leave')}
            icon="log-out"
            variant="text"
            size="sm"
            disabled={!!busy()}
            onPress={() => {
              const { id, name } = o();
              void act(
                'leave',
                (w) => rpc('hub_org_leave', { id }, w),
                () => tr('orgs.left', { name }),
              ).then(refresh);
            }}
            testID="org-leave"
          />
        )}
      </View>
    </View>
  );
}

/** Settings › 组织: 购买 Team with none; with some, the one chosen (a chip each when there are several). */
export function OrgPage(props: { go: (to: 'billing') => void }) {
  // signed in, their organizations, and the first of them shown (or the one shown before, while it is still theirs)
  void (account() === undefined ? loadAccount() : Promise.resolve(account())).then((a) => a && loadOrgs().then(showFirst));
  const list = () => myOrgs() ?? [];
  return (
    <View class="gap-(--space-5)" testID="orgs">
      {account() === undefined ? null : !account() || (myOrgs() !== null && !list().length) ? (
        <BuyTeam />
      ) : (
        <>
          {list().length > 1 ? (
            <View class="flex-row flex-wrap gap-(--space-2)">
              {list().map((c) => (
                <Chip
                  label={c.name}
                  icon="users"
                  selected={shown()?.id === c.id}
                  onPress={() => void openOrg(c.id)}
                  count={c.state === 'pending' ? tr('orgs.state_pending_chip') : undefined}
                  testID={`org-${c.id}`}
                />
              ))}
            </View>
          ) : null}
          {shown() ? <OrgView o={shown()!} me={account()?.id} go={props.go} /> : null}
          <View class="flex-row">
            <Button
              label={tr('orgs.buy_another')}
              icon="plus"
              variant="text"
              size="sm"
              onPress={() => void openTeamFlow({ closed: reopen, changed: reopen })}
              testID="org-buy-another"
            />
          </View>
        </>
      )}
    </View>
  );
}
