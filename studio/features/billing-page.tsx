// Settings › 方案与账单: what one pays for, apart from who one is (账号) and the people of one's organizations (组织).
// One's own plan (plan.tsx, from hub_me), and for each organization one owns what it pays and what its owner may change
// (org-billing.tsx: seats, renewal, the next prepaid period, the payment method); with none, Team and the way to buy it
// (the Team dialog, team-flow.tsx). Members who do not own an organization see who pays in 组织.
import { signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here, type Win } from '../scope';
import { tell, tellError } from '../store';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { account, loadAccount, requireSignIn } from './account';
import { OrgBilling, OrgStateNote } from './org-billing';
import { loadOrgs, myOrgs, type Org } from './org-data';
import { PlanSection } from './plan';
import { openTeamFlow } from './team-flow';
import { TEAM_MONTH, TEAM_YEAR } from './team-offer';
import { errorWords } from './error-words';

type RowProps = { title: string; body?: string; children?: JSX.Element };

/** The organizations one owns, as hub_org reads them (their billing is there). */
const owned = signal<Org[]>([]);
const busy = signal('');

/** Runs one billing action: its notice, or why it failed, goes to the window it was pressed in. */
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

const readOwned = async (w = here()) => {
  const mine = (myOrgs() ?? []).filter((c) => c.role === 'owner');
  const read = await Promise.all(mine.map((c) => rpc('hub_org', { id: c.id }, w).catch(() => null)));
  owned.set(read.filter((o): o is Org => !!o));
};
const again = () => {
  const w = here();
  void loadOrgs(w).then(() => readOwned(w));
};

export function BillingPage(props: { Row: (p: RowProps) => JSX.Element }) {
  const Row = props.Row;
  // signed in, what their own organizations pay
  const w = here();
  void (account() === undefined ? loadAccount() : Promise.resolve(account())).then((a) => a && loadOrgs(w).then(() => readOwned(w)));
  const buy = () => requireSignIn(() => void openTeamFlow({ closed: again }));
  return (
    <View class="gap-(--space-4)" testID="billing-page">
      <PlanSection Row={Row} plan={() => account()?.plan} onRefresh={() => void loadAccount()} />
      {owned().map((o) => (
        <Row title={o.name} body={tr('billing.org_body')}>
          <View class="gap-(--space-3)" testID={`billing-org-${o.id}`}>
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              <Chip label={tr(o.plan === 'enterprise' ? 'orgs.plan_enterprise' : 'orgs.plan_team')} icon="badge-check" tone="primary" />
              <Chip label={tr('billing.seats', { seats: o.seats })} icon="users" />
            </View>
            <OrgStateNote o={o} mine />
            <OrgBilling o={o} busy={busy} act={act} done={again} />
          </View>
        </Row>
      ))}
      {account() === null ? (
        <Row title={tr('settings.section.billing')} body={tr('billing.sign_in')}>
          <View class="flex-row">
            <Button label={tr('account.sign_in')} icon="log-in" onPress={() => requireSignIn(again)} testID="billing-sign-in" />
          </View>
        </Row>
      ) : null}
      {account() && myOrgs() !== null && !owned().length ? (
        <Row title="Team" body={tr('billing.team_body')}>
          <View class="flex-row flex-wrap items-center gap-(--space-3)">
            <Button label={tr('orgs.buy')} icon="sparkles" onPress={buy} testID="billing-buy-team" />
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {tr('orgs.buy_price', { month: TEAM_MONTH, year: TEAM_YEAR })}
            </Text>
          </View>
        </Row>
      ) : null}
    </View>
  );
}
