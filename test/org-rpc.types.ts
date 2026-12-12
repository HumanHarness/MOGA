// The organization operations' Hono client types: the core copies stay the same as ops/, and wrong inputs or results
// do not compile.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const sameRole: Same<import('../core/org-rpc.ts').OrgRole, import('../ops/hub-orgs.ts').OrgRole> = true;
const sameState: Same<import('../core/org-rpc.ts').OrgState, import('../ops/hub-orgs.ts').OrgState> = true;
const sameCard: Same<import('../core/org-rpc.ts').OrgCard, import('../ops/hub-orgs.ts').OrgCard> = true;
const sameOrg: Same<import('../core/org-rpc.ts').Org, import('../ops/hub-orgs.ts').Org> = true;
const sameMade: Same<
  import('../core/operation-rpc.ts').RpcResults['hub_org_create'],
  Awaited<ReturnType<typeof import('../ops/hub-orgs.ts').createOrg>>
> = true;
const sameGone: Same<
  import('../core/operation-rpc.ts').RpcResults['hub_org_remove'],
  Awaited<ReturnType<typeof import('../ops/hub-orgs.ts').removeMember>>
> = true;
void [sameRole, sameState, sameCard, sameOrg, sameMade, sameGone];

async function organizations(base: string) {
  // @ts-expect-error a role is owner, admin or member
  void requestOperation(base, 'hub_org_role', { id: 'org_1', user: 'user_bo', role: 'boss' });
  // @ts-expect-error an invitation names who it goes to
  void requestOperation(base, 'hub_org_invite', { id: 'org_1' });
  // @ts-expect-error a prepaid period is 1, 3 or 12 months
  void requestOperation(base, 'hub_org_create', { name: 'Studio', months: 2 });
  const listed = await (await requestOperation(base, 'hub_orgs', {})).json();
  if (listed.ok) listed.result.orgs.map((o) => o.quota.toFixed());
  const left = await (await requestOperation(base, 'hub_org_leave', { id: 'org_1' })).json();
  // @ts-expect-error leaving may answer only who left
  if (left.ok) void left.result.members;
}
void organizations;
