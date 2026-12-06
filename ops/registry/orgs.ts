// Organizations on MOGA Hub (ops/hub-orgs.ts, docs/decisions/hub.md#organizations): a space several people share, and
// moving a cloud project between spaces. Part of the operation registry (DP6), listed with the cloud operations. The
// person's own account: only they run these (agent/toolset.ts STUDIO_ONLY).
import type { Operation } from '../operation.ts';
import * as orgs from '../hub-orgs.ts';
import * as hub from '../hub.ts';
import { cloudMove } from '../cloud.ts';

const ID = { type: 'string', description: 'The organization (org_…), from hub_orgs' };
const id = (): Operation['input'] => ({ type: 'object', required: ['id'], properties: { id: ID } });

export const ORG_OPERATIONS: Operation[] = [
  {
    name: 'hub_orgs',
    openWorld: true,
    fr: 'FR1',
    description:
      'The MOGA Hub organizations you belong to: each { id, name, role (owner, admin or member), seats, members, used, quota }. An organization is a space several people share: the cloud projects and packages it owns are counted against its quota (5 GB a seat; a free one has 3 seats, open invitations included) and every member works on them (cloud_projects { space }, cloud_save { space }, hub_publish { space }). Needs hub_sign_in.',
    input: { type: 'object', properties: {} },
    run: () => orgs.orgs(),
  },
  {
    name: 'hub_org',
    openWorld: true,
    fr: 'FR1',
    description: 'One of your organizations: its name, owner, seats and how many are taken, used and quota, members (name, email, role) and open invitations.',
    input: id(),
    positional: ['id'],
    run: (_ctx, i) => orgs.org(i.id),
  },
  {
    name: 'hub_org_create',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Make an organization on MOGA Hub, with you as its owner (3 seats, 15 GB). Answers it as hub_org does.',
    input: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: '1 to 80 characters' } } },
    positional: ['name'],
    run: (_ctx, i) => orgs.createOrg(i.name),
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
    description: 'Delete an organization (its owner only), once it owns no cloud project and no package: delete or move them first (cloud_move).',
    input: id(),
    run: (_ctx, i) => orgs.deleteOrg(i.id),
  },
  {
    name: 'hub_org_invite',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Invite someone to an organization by email (its admins and owner): WorkOS emails them, and they join when they accept, signing in with that address. An invitation takes a seat until it is accepted or taken back (hub_org_revoke); refused when every seat is taken.',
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
