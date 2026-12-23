// Organizations on MOGA Hub (ops/hub-orgs.ts, docs/decisions/hub.md#organizations): a space several people share, and
// moving a cloud project between spaces. Part of the operation registry (DP6), listed with the cloud operations. The
// person's own account: only they run these (agent/toolset.ts STUDIO_ONLY).
import { rpcOperation, type Operation } from '../operation.ts';
import * as orgs from '../hub-orgs.ts';
import * as hub from '../hub.ts';
import { cloudMove } from '../cloud.ts';
import { coded } from '../../core/error-code.ts';

const buy = (i: Record<string, any>) => {
  const o: Record<string, unknown> = {};
  for (const k of ['pay', 'interval', 'months', 'seats', 'success_url'] as const) if (i[k] !== undefined) o[k] = i[k];
  return o;
};

export const ORG_OPERATIONS: Operation[] = [
  rpcOperation('hub_orgs', {
    openWorld: true,
    fr: 'FR1',
    description:
      'The MOGA Hub organizations you belong to: each { id, name, role (owner, admin or member), state, seats, members, used, quota }. An organization is a space several people share: the cloud projects and packages it owns are counted against its quota (Team: 100 GB a seat, pooled; members and open invitations take seats) and every member works on them (cloud_projects { space }, cloud_save { space }, hub_publish { space }). None is free: it opens once its owner pays for its seats (hub_org_checkout). state: pending (unpaid), active, canceling (ends with its period), past_due (a charge failed: usable, no new invitations), suspended (readable only), deleted. Needs hub_sign_in.',
    run: () => orgs.orgs(),
  }),
  rpcOperation('hub_org', {
    openWorld: true,
    fr: 'FR1',
    description:
      'One of your organizations: its name, owner, state, how it pays (billing: subscription or prepaid, seats, period_end), seats and how many are taken, used and quota, members (name, email, role) and open invitations (invitations_complete false: only the newest were read, and taken counts those).',
    positional: ['id'],
    run: (_ctx, i) => orgs.org(i.id),
  }),
  rpcOperation('hub_org_create', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Make an organization on MOGA Hub, with you as its owner. It starts pending: nobody can use it until its seats are paid for (at least 1, yours). With pay, the answer carries the checkout that opens it (checkout.checkout_url); without, pay later with hub_org_checkout. Unpaid it stays until its owner deletes it (hub_org_delete). One person owns at most 3, one of them unpaid at a time; one unpaid for 7 days counts no more. Answers it as hub_org does.',
    positional: ['name'],
    run: (_ctx, i) => orgs.createOrg(i.name, buy(i)),
  }),
  rpcOperation('hub_org_checkout', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Pay for an organization (its owner only): opens a checkout and answers its checkout_url. Unpaid or suspended: a subscription { pay: subscription, interval, seats } or a prepaid period { pay: prepaid, months, seats }. Paid by subscription: { seats } changes them (more now, the difference for the days left; fewer from the next period). Prepaid: { months } buys the next period, { seats } more seats for the days left. One way at a time: no prepaid period beside a renewing subscription. Suspended because a charge failed (billing.earlier in hub_org), its old subscription may still charge: hub_org_cancel first, or change the card in hub_test_portal.',
    positional: ['id'],
    run: (_ctx, i) => orgs.orgCheckout(i.id, buy(i)),
  }),
  rpcOperation('hub_org_cancel', {
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description:
      "Stop an organization's subscription renewing (its owner only): it works until its paid period ends, then is suspended (readable, nothing new kept) until paid again. No refund. Suspended with a charge that failed, this is what lets it be paid for again: canceling true means the payment provider has not said yet that the old subscription is over; call it again to ask, safely, until canceling is false.",
    run: (_ctx, i) => orgs.orgCancel(i.id),
  }),
  rpcOperation('hub_org_rename', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Rename an organization (its admins and owner).',
    run: (_ctx, i) => orgs.renameOrg(i.id, i.name),
  }),
  rpcOperation('hub_org_delete', {
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description:
      'Delete an organization (its owner only), once it owns no cloud project and no package: delete or move them first (cloud_move). A subscription it still renews is canceled (no refund), open invitations are taken back, every member leaves it, and its seats go.',
    run: (_ctx, i) => orgs.deleteOrg(i.id),
  }),
  rpcOperation('hub_org_invite', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Invite someone to an organization by email (its admins and owner): WorkOS emails them, and they join when they accept, signing in with that address. An invitation takes a seat until it is accepted or taken back (hub_org_revoke); refused when every seat is taken, and unless the organization is active or canceling (paid).',
    run: (_ctx, i) => orgs.invite(i.id, i.email),
  }),
  rpcOperation('hub_org_revoke', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Take an open invitation back (its id from hub_org), freeing its seat.',
    run: (_ctx, i) => orgs.revokeInvitation(i.id, i.invitation),
  }),
  rpcOperation('hub_org_role', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Change a member's role (admins and the owner): admin (invites, removes, renames) or member. owner hands the organization on (its owner only; they stay as an admin).",
    run: (_ctx, i) => orgs.setRole(i.id, i.user, i.role),
  }),
  rpcOperation('hub_org_remove', {
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description: 'Remove someone from an organization (admins and the owner). What they made in it stays its own.',
    run: (_ctx, i) => orgs.removeMember(i.id, i.user),
  }),
  rpcOperation('hub_org_leave', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Leave an organization. Its owner hands it on first (hub_org_role owner).',
    run: async (_ctx, i) => {
      const me = await hub.me();
      if (!me) throw coded('account/signed_out', {}, 'sign in first (hub_sign_in)');
      return orgs.removeMember(i.id, me.id);
    },
  }),
  rpcOperation('cloud_move', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Move this project's cloud project to another space: an organization of yours (org_…, hub_orgs), whose members then open, save and live-sync it, or back to your own (your user id, hub_me). Its files are counted in that space instead; refused when they would leave it over its quota. Taking a project out of an organization needs its admin.",
    positional: ['space'],
    run: (ctx, i) => cloudMove(ctx.project.dir, i.space, i.id),
  }),
];
