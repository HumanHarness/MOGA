// The organizations one is in, as the Hub says (hub_orgs, hub_org): their types and the list every part of the Studio
// that shows them reads (Settings › 组织 and 账号, the start screen, the 素材 panel, publishing as one).
import { signal } from 'nsh';
import { op } from '../api';
import { ask as cachedAsk } from '../query';

export type OrgState = 'pending' | 'active' | 'canceling' | 'past_due' | 'suspended' | 'deleted';
/** What org-billing reads of an organization (hub_org). */
export type OrgPay = {
  id: string;
  state: OrgState;
  seats: number;
  taken: number;
  billing: {
    pay: 'subscription' | 'prepaid';
    interval: 'monthly' | 'yearly' | null;
    seats: number;
    status: string;
    period_end: string | null;
  } | null;
  expires?: string;
  suspends?: string;
};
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
