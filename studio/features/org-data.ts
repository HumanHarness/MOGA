// The organizations one is in, as the Hub says (hub_orgs, hub_org): their types and the list every part of the Studio
// that shows them reads (Settings › 组织 and 账号, the start screen, the 素材 panel, publishing as one).
import { signal } from 'nsh';
import { rpc } from '../api';
import { here } from '../scope';
import type { Org, OrgCard, OrgPlan, OrgRole, OrgState } from '../../core/org-rpc.ts';
import { ask as cachedAsk } from '../query';

export type { Org, OrgCard, OrgPlan, OrgRole, OrgState };
/** What org-billing reads of an organization (hub_org). */
export type OrgPay = Pick<Org, 'id' | 'state' | 'seats' | 'taken' | 'billing' | 'payment_review' | 'expires' | 'suspends'>;

/** The organizations one belongs to (null: not read yet). */
export const myOrgs = signal<OrgCard[] | null>(null);
/** The person's organizations, through the Studio's cache (query.ts): asked again once older than a minute, or after
 * anything changed one. */
export const loadOrgs = (w = here()) =>
  cachedAsk(['hub_orgs'], () => rpc('hub_orgs', {}, w)).then(
    (r) => (myOrgs.set(r.orgs), r.orgs),
    () => (myOrgs.set([]), []),
  );
/** An organization's name by its id, for a project or package it owns. */
export const orgName = (id: string | undefined) => myOrgs()?.find((o) => o.id === id)?.name;
