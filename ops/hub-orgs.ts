// Organizations on MOGA Hub (hub/orgs.ts, docs/decisions/hub.md#organizations), as this computer asks for them: a space
// several people share, with its members, invitations, roles, seats and use. The operations are registry/orgs.ts.
import { adminAuthed, authed, call, token } from './hub.ts';
import type { TestCheckoutResult } from './hub-billing.ts';
import { coded } from '../core/error-code.ts';

export type OrgRole = 'owner' | 'admin' | 'member';
/** One of your organizations, as the list shows it. */
export type OrgState = 'pending' | 'active' | 'canceling' | 'past_due' | 'suspended' | 'deleted';
/** What MOGA set an organization's plan to: none until its seats are paid for. */
export type OrgPlan = 'team' | 'enterprise';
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
/** What an organization's owner buys for it: a subscription (interval) or a period paid once (months), seats. */
export type OrgBuy = {
  pay?: 'subscription' | 'prepaid';
  interval?: 'monthly' | 'yearly';
  months?: number;
  seats?: number;
  success_url?: string;
  dark_mode?: boolean;
  language?: string;
};
/** An organization as its members see it. */
export type Org = {
  id: string;
  name: string;
  owner: string;
  /** org-life.ts: pending (unpaid), active, canceling, past_due (a charge failed), suspended, deleted */
  state: OrgState;
  plan: OrgPlan | null;
  /** how it pays: by subscription or a period paid once, its seats and when its period ends */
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
  /** pending: when it stops counting as the one unpaid organization its owner may have; past_due: when it is suspended unless the charge goes through */
  payment_review?: boolean;
  expires?: string;
  suspends?: string;
  /** how many people it holds, open invitations included, and how many are taken */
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

const need = () => {
  if (!token()) throw coded('account/signed_out', {}, 'organizations need an account: sign in first (hub_sign_in)');
};
const send = <T>(p: string, method: string, body?: unknown) => {
  need();
  return call<T>(p, {
    method,
    headers: { ...authed(), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
};
const at = (id: string) => `/v1/orgs/${encodeURIComponent(id)}`;

export const orgs = () => send<{ orgs: OrgCard[] }>('/v1/me/orgs', 'GET');
export const org = (id: string) => send<Org>(at(id), 'GET');
export const createOrg = (name: string, buy: OrgBuy = {}) => send<Org & { checkout: unknown; note?: string }>('/v1/orgs', 'POST', { name, ...buy });
/** Gives someone an organization, unpaid and working at once. Staff only, as themselves. */
export const giveOrg = (to: { owner: string; name: string; seats?: number; plan?: string; until?: string | null }) => {
  need();
  return call<Org>('/v1/admin/orgs', { method: 'POST', headers: { ...adminAuthed(), 'content-type': 'application/json' }, body: JSON.stringify(to) });
};
export const orgCheckout = (id: string, buy: OrgBuy) => send<TestCheckoutResult>(`${at(id)}/checkout`, 'POST', buy);
export const orgCancel = (id: string) => send<{ id: string; canceling: boolean; until: string | null }>(`${at(id)}/cancel`, 'POST', {});
export const renameOrg = (id: string, name: string) => send<Org>(at(id), 'PATCH', { name });
export const deleteOrg = (id: string) => send<{ id: string; deleted: true }>(at(id), 'DELETE');
export const invite = (id: string, email: string) => send<Org>(`${at(id)}/invitations`, 'POST', { email });
export const revokeInvitation = (id: string, invitation: string) => send<Org>(`${at(id)}/invitations/${encodeURIComponent(invitation)}`, 'DELETE');
export const setRole = (id: string, user: string, role: OrgRole) => send<Org>(`${at(id)}/members/${encodeURIComponent(user)}`, 'PUT', { role });
export const removeMember = (id: string, user: string) =>
  send<Org | { left: string } | { id: string; removed: string }>(`${at(id)}/members/${encodeURIComponent(user)}`, 'DELETE');
