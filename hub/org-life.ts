// The lifecycles of what a person and an organization pay for (docs/decisions/hub.md#lifecycle), each one state machine
// with every move checked against its table, as live sync's link is (ops/live-link.ts). formal/billing/Billing.tla
// model-checks the same tables: an organization is never usable unpaid, a deleted one never comes back, and no member
// is left in one that is deleted.
//
// An organization:
//
//   pending ──paid──▶ active ◀──renewed / recovered / uncanceled──┐
//      │                │  │                                       │
//      │                │  └──payment failed──▶ past_due ──────────┤
//      │                │                          │               │
//      │                └──cancel at period end──▶ canceling ──────┘
//      │                                           │   │
//      │                 period over / grace over  ▼   ▼
//      │                                       suspended ──paid again──▶ active
//      ▼                                           │
//   deleted ◀─────────── the owner deletes it, from any state ◀────────┘
//
// A person (their own plan; never an organization's seat):
//
//   trial ──14 days──▶ free ──paid──▶ active ──cancel──▶ canceling ──period over──▶ free
//                       ▲               │ ▲                  │
//                       │               ▼ │ recovered        └──uncanceled──▶ active
//                       └─grace over── past_due
//
// What each state allows is ORG_ALLOWS; who of its people may is their role (who.ts may()). Neither is ever read
// without the other: allowed(state, role, act).
import type { Role } from './base.ts';
import { machine } from '../core/machine.ts';

/** What org-life reads of an organization's profile (space.ts OrgProfile). */
type OrgLike = {
  owner: string;
  created: string;
  plan?: string | null;
  state?: OrgState;
  sub?: { periodEnd: string | null } | null;
  gift?: { until: string | null } | null;
};

export type OrgState = 'pending' | 'active' | 'canceling' | 'past_due' | 'suspended' | 'deleted';
/** Where an organization may go from each state: the drawing at the top as a table. Staying is a move too (a renewal). */
export const ORG: Record<OrgState, OrgState[]> = {
  pending: ['pending', 'active', 'deleted'],
  active: ['active', 'canceling', 'past_due', 'suspended', 'deleted'],
  canceling: ['canceling', 'active', 'suspended', 'deleted'],
  past_due: ['past_due', 'active', 'canceling', 'suspended', 'deleted'],
  suspended: ['suspended', 'active', 'deleted'],
  deleted: ['deleted'],
};

export type PersonState = 'trial' | 'free' | 'active' | 'canceling' | 'past_due';
/** Where a person's own plan may go from each state. */
export const PERSON: Record<PersonState, PersonState[]> = {
  trial: ['trial', 'free', 'active'],
  free: ['free', 'active'],
  active: ['active', 'canceling', 'past_due', 'free'],
  canceling: ['canceling', 'active', 'free'],
  past_due: ['past_due', 'active', 'canceling', 'free'],
};

const orgMachine = machine('organization', ORG);
const personMachine = machine('plan', PERSON);
/** An organization's next state; a move not in ORG is a bug. */
export function moveOrg(from: OrgState, to: OrgState): OrgState {
  orgMachine.move(from, to);
  return to;
}
/** A person's plan's next state; a move not in PERSON is a bug. */
export function movePerson(from: PersonState, to: PersonState): PersonState {
  personMachine.move(from, to);
  return to;
}

/** What is done in an organization: open its projects and packages; save, live-sync, publish and move in; invite
 * (seats taken); pay (checkout, seats, cancel, resubscribe); delete it. */
export type OrgAct = 'read' | 'write' | 'invite' | 'billing' | 'delete';
/** What each state allows anyone at all: unpaid, nothing but paying or deleting; suspended, read-only. */
export const ORG_ALLOWS: Record<OrgState, readonly OrgAct[]> = {
  pending: ['billing', 'delete'],
  active: ['read', 'write', 'invite', 'billing', 'delete'],
  canceling: ['read', 'write', 'invite', 'billing', 'delete'],
  past_due: ['read', 'write', 'billing', 'delete'],
  suspended: ['read', 'billing', 'delete'],
  deleted: [],
};
/** The least role each act needs. */
export const ORG_ROLE: Record<OrgAct, Role> = { read: 'member', write: 'member', invite: 'admin', billing: 'owner', delete: 'owner' };
const RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

/** Whether someone with this role may do this in an organization in this state. */
export const allowed = (state: OrgState, role: Role | null | undefined, act: OrgAct) =>
  !!role && ORG_ALLOWS[state].includes(act) && RANK[role] >= RANK[ORG_ROLE[act]];

/** How long an unpaid organization waits for its first payment before its owner's next look deletes it. */
export const PENDING_DAYS = 7;
/** How long a failed payment leaves an organization working before it is suspended. */
export const GRACE_DAYS = 7;
/** How many organizations one person may own at once (any state but deleted), and how many of them unpaid. */
export const MAX_OWNED = 3;
export const MAX_PENDING = 1;

const DAY = 86_400_000;
const plus = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString();

/** An organization's state as it stands now: what was kept, moved on by time alone (a period that ended, a grace
 * that ran out). An organization from before states (none kept) is active when it has a plan and suspended when not,
 * so what it holds stays readable. One MOGA gave (gift) works until the gift ends, whatever an older payment says, then
 * is suspended at once: nothing failed, so there is no grace. */
export function orgStateOf(o: OrgLike | null | undefined, now = new Date().toISOString()): OrgState {
  if (!o || o.owner === '') return 'deleted';
  const kept: OrgState = o.state ?? (o.plan ? 'active' : 'suspended');
  if (o.gift && kept === 'active') return o.gift.until && o.gift.until <= now ? 'suspended' : 'active';
  const end = o.sub?.periodEnd ?? null;
  if (!end || end > now) return kept;
  // the paid period is over: a cancelled one stops; any other gets GRACE_DAYS, as a failed charge does (a prepaid period
  // not bought again, a renewal whose news is late), working but taking no one new, then stops
  if (kept === 'canceling') return 'suspended';
  if (kept === 'active' || kept === 'past_due') return plus(end, GRACE_DAYS) <= now ? 'suspended' : 'past_due';
  return kept;
}

/** Whether an unpaid organization has waited too long for its first payment. */
export const expired = (o: OrgLike, now = new Date().toISOString()) => orgStateOf(o, now) === 'pending' && plus(o.created, PENDING_DAYS) <= now;

/** The state a verified subscription event moves an organization to (billing.ts); deleted stays deleted. */
export function orgOnEvent(from: OrgState, event: string): OrgState {
  if (from === 'deleted') return 'deleted';
  const to: OrgState | null =
    event === 'subscription.activated' || event === 'subscription.renewed' || event === 'subscription.recovered' || event === 'subscription.uncanceled'
      ? 'active'
      : event === 'subscription.canceling'
        ? 'canceling'
        : event === 'subscription.past_due'
          ? 'past_due'
          : event === 'subscription.canceled'
            ? from === 'pending'
              ? 'pending'
              : 'suspended'
            : null;
  if (!to || !orgMachine.can(from, to)) return from;
  return to;
}

/** A person's state from their plan as plans.ts works it out. */
export function personStateOf(p: { plan: string; trial: string | null; billing?: { status: string } }): PersonState {
  if (p.plan === 'free') return 'free';
  if (p.trial) return 'trial';
  const s = p.billing?.status;
  return s === 'canceling' ? 'canceling' : s === 'past_due' ? 'past_due' : 'active';
}
