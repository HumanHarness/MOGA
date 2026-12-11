// Organizations on MOGA Hub (ops/hub-orgs.ts, docs/decisions/hub.md#organizations): a space several people share, and
// moving a cloud project between spaces. Part of the operation registry (DP6), listed with the cloud operations. The
// person's own account: only they run these (agent/toolset.ts STUDIO_ONLY).
import type { Operation } from '../operation.ts';
import * as orgs from '../hub-orgs.ts';
import * as hub from '../hub.ts';
import { cloudMove } from '../cloud.ts';

const ID = { type: 'string', description: 'The organization (org_…), from hub_orgs' };
const BUY = {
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
const buy = (i: Record<string, any>) => {
  const o: Record<string, unknown> = {};
  for (const k of ['pay', 'interval', 'months', 'seats', 'success_url'] as const) if (i[k] !== undefined) o[k] = i[k];
  return o;
};
const id = (): Operation['input'] => ({ type: 'object', required: ['id'], properties: { id: ID } });

export const ORG_OPERATIONS: Operation[] = [
  {
    name: 'hub_orgs',
    openWorld: true,
    fr: 'FR1',
    description:
      'The MOGA Hub organizations you belong to: each { id, name, role (owner, admin or member), state, seats, members, used, quota }. An organization is a space several people share: the cloud projects and packages it owns are counted against its quota (Team: 100 GB a seat, pooled; members and open invitations take seats) and every member works on them (cloud_projects { space }, cloud_save { space }, hub_publish { space }). None is free: it opens once its owner pays for its seats (hub_org_checkout). state: pending (unpaid), active, canceling (ends with its period), past_due (a charge failed: usable, no new invitations), suspended (readable only), deleted. Needs hub_sign_in.',
    input: { type: 'object', properties: {} },
    run: () => orgs.orgs(),
  },
  {
    name: 'hub_org',
    openWorld: true,
    fr: 'FR1',
    description:
      'One of your organizations: its name, owner, state, how it pays (billing: subscription or prepaid, seats, period_end), seats and how many are taken, used and quota, members (name, email, role) and open invitations.',
    input: id(),
    positional: ['id'],
    run: (_ctx, i) => orgs.org(i.id),
  },
  {
    name: 'hub_org_create',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Make an organization on MOGA Hub, with you as its owner. It starts pending: nobody can use it until its seats are paid for (at least 1, yours). With pay, the answer carries the checkout that opens it (checkout.checkout_url); without, pay later with hub_org_checkout. Unpaid for 7 days it is deleted. One person owns at most 3, one of them unpaid at a time. Answers it as hub_org does.',
    input: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: '1 to 80 characters' }, ...BUY } },
    positional: ['name'],
    run: (_ctx, i) => orgs.createOrg(i.name, buy(i)),
  },
  {
    name: 'hub_org_checkout',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Pay for an organization (its owner only): opens a checkout and answers its checkout_url. Unpaid or suspended: a subscription { pay: subscription, interval, seats } or a prepaid period { pay: prepaid, months, seats }. Paid by subscription: { seats } changes them (more now, the difference for the days left; fewer from the next period). Prepaid: { months } buys the next period, { seats } more seats for the days left. One way at a time: no prepaid period beside a renewing subscription.',
    input: { type: 'object', required: ['id'], properties: { id: ID, ...BUY } },
    positional: ['id'],
    run: (_ctx, i) => orgs.orgCheckout(i.id, buy(i)),
  },
  {
    name: 'hub_org_cancel',
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description:
      "Stop an organization's subscription renewing (its owner only): it works until its paid period ends, then is suspended (readable, nothing new kept) until paid again. No refund.",
    input: id(),
    run: (_ctx, i) => orgs.orgCancel(i.id),
  },
  {
    name: 'hub_org_rename',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Rename an organization (its admins and owner).',
    input: { type: 'object', required: ['id', 'name'], properties: { id: ID, name: { type: 'string' } } },
    run: (_ctx, i) => orgs.renameOrg(i.id, i.name),
  },
  {
    name: 'hub_org_delete',
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description:
      'Delete an organization (its owner only), once it owns no cloud project and no package: delete or move them first (cloud_move). A subscription it still renews is canceled (no refund), open invitations are taken back, every member leaves it, and its seats go.',
    input: id(),
    run: (_ctx, i) => orgs.deleteOrg(i.id),
  },
  {
    name: 'hub_org_invite',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Invite someone to an organization by email (its admins and owner): WorkOS emails them, and they join when they accept, signing in with that address. An invitation takes a seat until it is accepted or taken back (hub_org_revoke); refused when every seat is taken, and unless the organization is active or canceling (paid).',
    input: { type: 'object', required: ['id', 'email'], properties: { id: ID, email: { type: 'string' } } },
    run: (_ctx, i) => orgs.invite(i.id, i.email),
  },
  {
    name: 'hub_org_revoke',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Take an open invitation back (its id from hub_org), freeing its seat.',
    input: { type: 'object', required: ['id', 'invitation'], properties: { id: ID, invitation: { type: 'string' } } },
    run: (_ctx, i) => orgs.revokeInvitation(i.id, i.invitation),
  },
  {
    name: 'hub_org_role',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Change a member's role (admins and the owner): admin (invites, removes, renames) or member. owner hands the organization on (its owner only; they stay as an admin).",
    input: {
      type: 'object',
      required: ['id', 'user', 'role'],
      properties: {
        id: ID,
        user: { type: 'string', description: "The member's id, from hub_org" },
        role: { type: 'string', enum: ['owner', 'admin', 'member'] },
      },
    },
    run: (_ctx, i) => orgs.setRole(i.id, i.user, i.role),
  },
  {
    name: 'hub_org_remove',
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description: 'Remove someone from an organization (admins and the owner). What they made in it stays its own.',
    input: { type: 'object', required: ['id', 'user'], properties: { id: ID, user: { type: 'string' } } },
    run: (_ctx, i) => orgs.removeMember(i.id, i.user),
  },
  {
    name: 'hub_org_leave',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Leave an organization. Its owner hands it on first (hub_org_role owner).',
    input: id(),
    run: async (_ctx, i) => {
      const me = await hub.me();
      if (!me) throw new Error('sign in first (hub_sign_in)');
      return orgs.removeMember(i.id, me.id);
    },
  },
  {
    name: 'cloud_move',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Move this project's cloud project to another space: an organization of yours (org_…, hub_orgs), whose members then open, save and live-sync it, or back to your own (your user id, hub_me). Its files are counted in that space instead; refused when they would leave it over its quota. Taking a project out of an organization needs its admin.",
    input: {
      type: 'object',
      required: ['space'],
      properties: { space: { type: 'string' }, id: { type: 'string', description: "A cloud project's id (cloud_projects), instead of this project's" } },
    },
    positional: ['space'],
    run: (ctx, i) => cloudMove(ctx.project.dir, i.space, i.id),
  },
];
