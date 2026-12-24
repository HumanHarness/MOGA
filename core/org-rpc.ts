// Organizations on MOGA Hub (docs/decisions/hub.md#organizations) as Settings › 组织, the team flow and every list of
// one's organizations use them: the list, making, renaming and deleting one, its invitations, roles and members, and
// leaving it, and paying for it. The inputs the operation registry and the Studio's Hono client share, and what each answers.

import type { Checkout } from './billing-rpc.ts';

/** An organization's id, as every organization operation names it. */
export const ORG_ID = { type: 'string', description: 'The organization (org_…), from hub_orgs' } as const;
/** What an organization's owner buys for it, as hub_org_create and hub_org_checkout take it. */
export const ORG_BUY = {
  pay: {
    type: 'string',
    enum: ['subscription', 'prepaid'],
    description: 'subscription: renews by card each period; prepaid: a period paid once (WeChat Pay too), renewed by hand',
  },
  interval: { type: 'string', enum: ['monthly', 'yearly'], description: 'A subscription: $12 a seat a month, or $120 a year' },
  months: { type: 'number', enum: [1, 3, 12], description: 'A prepaid period' },
  seats: { type: 'number', description: 'How many seats: at least 1 (yours) and those taken (members and open invitations)' },
  success_url: { type: 'string', description: 'Optional absolute https:// page to return to after paying' },
} as const;
export const orgInputs = {
  hub_orgs: { type: 'object', properties: {} },
  hub_org: { type: 'object', required: ['id'], properties: { id: ORG_ID } },
  hub_org_checkout: { type: 'object', required: ['id'], properties: { id: ORG_ID, ...ORG_BUY } },
  hub_org_cancel: { type: 'object', required: ['id'], properties: { id: ORG_ID } },
  hub_org_create: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: '1 to 80 characters' }, ...ORG_BUY } },
  hub_org_rename: { type: 'object', required: ['id', 'name'], properties: { id: ORG_ID, name: { type: 'string' } } },
  hub_org_delete: { type: 'object', required: ['id'], properties: { id: ORG_ID } },
  hub_org_invite: { type: 'object', required: ['id', 'email'], properties: { id: ORG_ID, email: { type: 'string' } } },
  hub_org_revoke: { type: 'object', required: ['id', 'invitation'], properties: { id: ORG_ID, invitation: { type: 'string' } } },
  hub_org_role: {
    type: 'object',
    required: ['id', 'user', 'role'],
    properties: {
      id: ORG_ID,
      user: { type: 'string', description: "The member's id, from hub_org" },
      role: { type: 'string', enum: ['owner', 'admin', 'member'] },
    },
  },
  hub_org_remove: { type: 'object', required: ['id', 'user'], properties: { id: ORG_ID, user: { type: 'string' } } },
  hub_org_leave: { type: 'object', required: ['id'], properties: { id: ORG_ID } },
} as const;

/** ops/hub-orgs.ts's organization types (test/org-rpc.types.ts keeps the copies here the same as ops/). */
export type OrgRole = 'owner' | 'admin' | 'member';
/** pending (unpaid), active, canceling, past_due (a charge failed), suspended, deleted */
export type OrgState = 'pending' | 'active' | 'canceling' | 'past_due' | 'suspended' | 'deleted';
/** What MOGA set the organization's plan to: none until its seats are paid for. */
export type OrgPlan = 'team' | 'enterprise';
/** One of your organizations, as the list shows it. */
export type OrgCard = {
  id: string;
  name: string;
  role: OrgRole;
  state: OrgState;
  plan: OrgPlan | null;
  seats: number;
  members: number;
  used: number;
  quota: number;
};
/** An organization as its members see it. */
export type Org = {
  id: string;
  name: string;
  owner: string;
  state: OrgState;
  plan: OrgPlan | null;
  billing: {
    pay: 'subscription' | 'prepaid';
    interval: 'monthly' | 'yearly' | null;
    seats: number;
    status: string;
    period_end: string | null;
    /** suspended, and its subscription is not over: it may still charge, or is being canceled. Until it is, the organization
     * cannot be paid for again; hub_org_cancel cancels it, and asked again finds out whether it is over */
    earlier?: 'may_charge' | 'canceling';
    scheduled?: { since: string; seats: number }[];
  } | null;
  payment_review?: boolean;
  expires?: string;
  suspends?: string;
  /** MOGA gave it, unpaid: until when (null: no end) */
  gift?: { until: string | null };
  seats: number;
  taken: number;
  used: number;
  quota: number;
  created: string;
  members: { id: string; name: string; email: string | null; avatar: string | null; role: OrgRole }[];
  invitations: { id: string; email: string; expires: string | null; created: string | null }[];
};

export type OrgResults = {
  hub_orgs: { orgs: OrgCard[] };
  hub_org: Org;
  hub_org_checkout: Checkout;
  /** canceling: false once the provider says the subscription is over */
  hub_org_cancel: { id: string; canceling: boolean; until: string | null };
  hub_org_create: Org & { checkout: unknown; note?: string };
  hub_org_rename: Org;
  hub_org_delete: { id: string; deleted: true };
  hub_org_invite: Org;
  hub_org_revoke: Org;
  hub_org_role: Org;
  /** removed: WorkOS could not be read for the organization's view; the removal stands */
  hub_org_remove: Org | { left: string } | { id: string; removed: string };
  hub_org_leave: Org | { left: string } | { id: string; removed: string };
};
