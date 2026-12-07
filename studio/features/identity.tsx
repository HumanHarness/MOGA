// Settings › 账号 › 我的身份: who one is on MOGA. Oneself, on one's own plan, and one's role in each organization one is
// in, each with the page that manages it: what a plan costs is Settings › 方案与账单 (billing-page.tsx), an
// organization's people Settings › 组织 (orgs.tsx). With no organization, the way to buy Team (team-flow.tsx).
import { View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { ListCard, ListRow } from '../ui/list';
import { loadOrgs, myOrgs } from './org-data';
import type { HubPlan } from './plan';
import { openTeamFlow } from './team-flow';

/** Who one is on MOGA: oneself, on one's own plan, and a role in each organization one is in. What a plan costs is
 * Settings › 方案与账单, an organization's people Settings › 组织. */
export function Identity(props: {
  Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element;
  plan: () => HubPlan | undefined;
  go: (to: 'org' | 'billing') => void;
}) {
  const Row = props.Row;
  // drawn once signed in: their organizations, read now
  void loadOrgs();
  const orgs = () => myOrgs() ?? [];
  const count = () => 1 + Math.max(1, orgs().length);
  return (
    <Row title={tr('account.identity_title')} body={tr('account.identity_body')}>
      <ListCard testID="account-identity">
        <ListRow
          index={0}
          count={count()}
          icon="user"
          headline={tr('account.identity_personal')}
          supporting={tr('account.identity_personal_body')}
          trailing={
            <View class="flex-row items-center gap-(--space-2)">
              {props.plan() ? <Chip label={tr(`plan.name_${props.plan()!.plan}`)} icon="badge-check" tone="primary" size="sm" /> : null}
              <Button label={tr('account.manage_plan')} variant="text" size="sm" onPress={() => props.go('billing')} testID="account-to-billing" />
            </View>
          }
          testID="account-identity-personal"
        />
        {orgs().length ? (
          orgs().map((c, k) => (
            <ListRow
              index={k + 1}
              count={count()}
              icon="users"
              headline={c.name}
              supporting={tr('account.identity_org', {
                seats: c.seats,
                members: c.members,
              })}
              trailing={
                <View class="flex-row items-center gap-(--space-2)">
                  <Chip label={tr(`orgs.role_${c.role}`)} icon={c.role === 'owner' ? 'crown' : c.role === 'admin' ? 'key-round' : 'user'} size="sm" />
                  <Button label={tr('account.manage_members')} variant="text" size="sm" onPress={() => props.go('org')} testID={`account-to-org-${c.id}`} />
                </View>
              }
              testID={`account-identity-${c.id}`}
            />
          ))
        ) : (
          <ListRow
            index={1}
            count={count()}
            icon="users"
            headline={tr('account.identity_no_org')}
            supporting={tr('account.identity_no_org_body')}
            dim
            trailing={
              <Button
                label={tr('orgs.buy')}
                icon="sparkles"
                variant="tonal"
                size="sm"
                onPress={() => void openTeamFlow({ closed: () => props.go('org') })}
                testID="account-buy-team"
              />
            }
            testID="account-identity-no-org"
          />
        )}
      </ListCard>
    </Row>
  );
}
