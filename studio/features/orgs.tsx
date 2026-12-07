// Organizations (docs/decisions/hub.md#organizations): a space several people share on MOGA Hub. Settings → 账号 is
// where its people are managed: one's organizations (hub_orgs), making one (hub_org_create), and under the one opened its
// members and their roles, inviting by email and taking an invitation back, removing someone, leaving, deleting. What
// it keeps (its cloud projects and packages) shows where one's own do: the start screen and the 素材 panel.
// What a person may do follows their role and the organization's state (org-billing.tsx, hub/org-life.ts): admins and
// the owner invite while it is paid, remove and change roles; the owner pays for it, hands it on and deletes it. A new
// one waits for its owner to pay before anyone can use it.
import { computed, signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { TextField } from '../ui/field';
import { ListCard, ListRow } from '../ui/list';
import { op } from '../api';
import { ask as cachedAsk } from '../query';
import { tell, tellError } from '../store';
import { size } from './imports';
import { OrgBilling, OrgStateNote, type OrgPay, type OrgState } from './org-billing';

export type OrgRole = 'owner' | 'admin' | 'member';
export type OrgPlan = 'team' | 'enterprise';
export type OrgCard = {
  id: string;
  name: string;
  role: OrgRole;
  state: OrgState;
  seats: number;
  members: number;
  used: number;
  quota: number;
  plan: OrgPlan | null;
};
export type Org = OrgPay & {
  id: string;
  name: string;
  owner: string;
  seats: number;
  plan: OrgPlan | null;
  taken: number;
  used: number;
  quota: number;
  members: { id: string; name: string; email: string | null; role: OrgRole }[];
  invitations: { id: string; email: string }[];
};

/** The organizations one belongs to (null: not read yet). */
export const myOrgs = signal<OrgCard[] | null>(null);
/** The person's organizations, through the Studio's cache (query.ts): asked again once older than a minute, or after
 * anything changed one. */
export const loadOrgs = () =>
  cachedAsk(['hub_orgs'], () => op<{ orgs: OrgCard[] }>('hub_orgs')).then(
    (r) => (myOrgs.set(r.orgs), r.orgs),
    () => (myOrgs.set([]), []),
  );
/** An organization's name by its id, for a project or package it owns. */
export const orgName = (id: string | undefined) => myOrgs()?.find((o) => o.id === id)?.name;

/** The organization opened under its row, as hub_org read it. */
const shown = signal<Org | null>(null);
const newName = signal('');
const email = signal('');
const busy = signal('');
const bytes = (n: number) => (n < 1024 ? '1 KB' : size(n));

async function act<T>(key: string, run: () => Promise<T>, done?: (r: T) => string) {
  busy.set(key);
  try {
    const r = await run();
    if (done) tell(done(r));
    return r;
  } catch (e) {
    tellError((e as Error).message, e);
  } finally {
    busy.set('');
  }
}

const openOrg = async (id: string) => {
  const o = await act(`open-${id}`, () => op<Org>('hub_org', { id }));
  if (o) shown.set(o);
};
const refresh = (o: Org | { left: string } | { deleted: true } | undefined) => {
  // left or deleted: nothing to show under its row
  shown.set(o && 'members' in o ? o : null);
  void loadOrgs();
};

/** An organization's seats, members and what one may do with them, under its row. */
function OrgMembers(props: { o: Org; me: string | undefined }) {
  const o = () => props.o;
  const me = () => o().members.find((m) => m.id === props.me);
  const admin = () => me()?.role === 'owner' || me()?.role === 'admin';
  // invitations while it is paid and not behind on a charge (hub/org-life.ts ORG_ALLOWS)
  const open = () => o().state === 'active' || o().state === 'canceling';
  const roleName = (r: OrgRole) => tr(`orgs.role_${r}`);
  return (
    <View class="gap-(--space-3) rounded-b-(--radius-lg) bg-surface-container-high p-(--space-3)" testID={`org-detail-${o().id}`}>
      {o().state === 'pending' ? null : (
        <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {o().plan
            ? tr('orgs.seats_line', {
                plan: tr(o().plan === 'enterprise' ? 'orgs.plan_enterprise' : 'orgs.plan_team'),
                taken: o().taken,
                seats: o().seats,
                used: bytes(o().used),
                quota: bytes(o().quota),
              })
            : tr('orgs.unpaid')}
        </Text>
      )}
      <OrgStateNote o={o()} />
      {me()?.role === 'owner' ? <OrgBilling o={o()} busy={busy} act={act} done={() => void openOrg(o().id)} /> : null}
      <ListCard testID={`org-members-${o().id}`}>
        {o().members.map((m, k, all) => (
          <ListRow
            index={k}
            count={all.length + o().invitations.length}
            icon="user"
            headline={m.name}
            supporting={m.email ?? undefined}
            testID={`org-member-${m.id}`}
            chips={<Chip label={roleName(m.role)} icon={m.role === 'member' ? 'user' : 'key-round'} testID={`org-role-${m.id}`} />}
            trailing={
              admin() && m.role !== 'owner' && m.id !== props.me ? (
                <View class="flex-row items-center gap-(--space-1)">
                  <IconButton
                    icon="key-round"
                    label={m.role === 'admin' ? tr('orgs.make_member') : tr('orgs.make_admin')}
                    size="sm"
                    disabled={!!busy()}
                    onPress={() =>
                      void act(`role-${m.id}`, () => op<Org>('hub_org_role', { id: o().id, user: m.id, role: m.role === 'admin' ? 'member' : 'admin' })).then(
                        refresh,
                      )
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
                        () => op<Org>('hub_org_remove', { id: o().id, user: m.id }),
                        () => tr('orgs.removed', { name: m.name }),
                      ).then(refresh)
                    }
                    testID={`org-remove-${m.id}`}
                  />
                </View>
              ) : undefined
            }
          />
        ))}
        {o().invitations.map((i, k) => (
          <ListRow
            index={o().members.length + k}
            count={o().members.length + o().invitations.length}
            icon="clock"
            headline={i.email}
            supporting={tr('orgs.invited')}
            dim
            testID={`org-invitation-${i.email}`}
            trailing={
              admin() ? (
                <IconButton
                  icon="x"
                  label={tr('orgs.revoke')}
                  size="sm"
                  disabled={!!busy()}
                  onPress={() => void act(`revoke-${i.id}`, () => op<Org>('hub_org_revoke', { id: o().id, invitation: i.id })).then(refresh)}
                  testID={`org-revoke-${i.email}`}
                />
              ) : undefined
            }
          />
        ))}
      </ListCard>
      {admin() && open() ? (
        <View class="flex-row items-end gap-(--space-2)">
          <View class="flex-1">
            <TextField value={email()} onChange={email.set} label={tr('orgs.invite_label')} placeholder="name@example.com" testID="org-invite-email" />
          </View>
          <Button
            label={tr('orgs.invite')}
            icon="plus"
            disabled={!!busy() || !email().trim() || o().taken >= o().seats}
            onPress={() =>
              void act(
                'invite',
                () => op<Org>('hub_org_invite', { id: o().id, email: email().trim() }),
                () => tr('orgs.invited_now', { email: email().trim() }),
              ).then((r) => (r && email.set(''), refresh(r)))
            }
            testID="org-invite"
          />
        </View>
      ) : null}
      {admin() && open() && o().taken >= o().seats ? (
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('orgs.full', { seats: o().seats })}</Text>
      ) : null}
      <View class="flex-row justify-end gap-(--space-2)">
        {me()?.role === 'owner' ? (
          <Button
            label={tr('orgs.delete')}
            icon="trash"
            variant="text"
            size="sm"
            disabled={!!busy()}
            onPress={() =>
              void act(
                'delete',
                () => op<{ deleted: true }>('hub_org_delete', { id: o().id }),
                () => tr('orgs.deleted', { name: o().name }),
              ).then(refresh)
            }
            testID="org-delete"
          />
        ) : (
          <Button
            label={tr('orgs.leave')}
            icon="log-out"
            variant="text"
            size="sm"
            disabled={!!busy()}
            onPress={() =>
              void act(
                'leave',
                () => op<{ left: string }>('hub_org_leave', { id: o().id }),
                () => tr('orgs.left', { name: o().name }),
              ).then(refresh)
            }
            testID="org-leave"
          />
        )}
      </View>
    </View>
  );
}

/** Settings → 账号 → 组织. */
export function OrgsSection(props: { me: string | undefined; Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element }) {
  const Row = props.Row;
  if (myOrgs() === null) void loadOrgs();
  const list = computed(() => myOrgs() ?? []);
  return (
    <Row title={tr('orgs.title')} body={tr('orgs.body')}>
      <View class="gap-(--space-3)" testID="orgs">
        {list().length ? (
          <View class="gap-(--space-1)">
            {list().map((c, k, all) => (
              <View>
                <ListRow
                  index={k}
                  count={all.length}
                  icon="users"
                  headline={c.name}
                  supporting={tr(
                    c.state === 'pending' ? 'orgs.row_pending' : c.state === 'suspended' ? 'orgs.row_suspended' : c.plan ? 'orgs.row' : 'orgs.row_unpaid',
                    {
                      role: tr(`orgs.role_${c.role}`),
                      members: c.members,
                      seats: c.seats,
                      used: bytes(c.used),
                      quota: bytes(c.quota),
                    },
                  )}
                  selected={shown()?.id === c.id}
                  joined={shown()?.id === c.id}
                  fill="highest"
                  trailing={<Icon name={shown()?.id === c.id ? 'chevron-up' : 'chevron-down'} size={20} tone="muted-foreground" />}
                  onPress={() => (shown()?.id === c.id ? shown.set(null) : void openOrg(c.id))}
                  testID={`org-${c.id}`}
                />
                {shown()?.id === c.id ? <OrgMembers o={shown()!} me={props.me} /> : null}
              </View>
            ))}
          </View>
        ) : (
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('orgs.none')}</Text>
        )}
        <View class="flex-row items-end gap-(--space-2)">
          <View class="flex-1">
            <TextField value={newName()} onChange={newName.set} label={tr('orgs.new_label')} placeholder={tr('orgs.new_placeholder')} testID="org-new-name" />
          </View>
          <Button
            label={tr('orgs.create')}
            icon="plus"
            variant="tonal"
            disabled={!!busy() || !newName().trim()}
            onPress={() =>
              void act(
                'create',
                () => op<Org>('hub_org_create', { name: newName().trim() }),
                () => tr('orgs.created', { name: newName().trim() }),
              ).then((o) => {
                if (!o) return;
                newName.set('');
                shown.set(o);
                void loadOrgs();
              })
            }
            testID="org-create"
          />
        </View>
      </View>
    </Row>
  );
}
