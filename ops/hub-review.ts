// Upload review on MOGA Hub, from MOGA (FR1.2; the Hub's side is hub/review.ts). A person's package is private until
// MOGA approves a request to list it: its owner asks (requestPublic), a person who runs the Hub, signed in as themselves,
// lists the queue, approves or rejects with a reason, and marks people trusted (their packages are public at once).
import { adminAuthed, authed, call, token } from './hub.ts';
import type { HubCard } from './hub.ts';

export const REVIEW_STATES = ['pending', 'approved', 'rejected', 'all'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export type ReviewRequest = {
  id: number;
  state: 'pending' | 'approved' | 'rejected';
  scope: 'package' | 'version';
  reason?: string;
  version: string | null;
  requested: string;
  decided?: string;
  package: HubCard & { review_reason?: string; page: string };
  items: { kind: string; name: string; title: string; previews?: Record<string, string>; file?: string; audio?: string; sprite?: string }[];
  uploader: { id: string; name: string; email?: string; avatar?: string; trusted?: boolean; official?: boolean; used?: number; quota?: number | null };
};
export type HubPerson = {
  id: string;
  name: string;
  email?: string;
  avatar?: string;
  trusted: boolean;
  /** may ask for a package to be listed (an invite code from trymoga.app, made one by staff, or trusted) */
  creator?: boolean;
  packages: number;
  private: number;
  pending: number;
  used: number;
  quota: number | null;
};
export type Decided = {
  id: string | number;
  name?: string;
  state?: 'approved' | 'rejected';
  scope?: 'package' | 'version';
  version?: string | null;
  error?: string;
};

const enc = (name: string) => name.split('/').map(encodeURIComponent).join('/');
const signedIn = (what: string, asMoga = false) => {
  if (!token())
    throw new Error(
      asMoga ? `${what} is for the people who run the Hub: sign in first (hub_sign_in)` : `${what} needs an account: sign in first (hub_sign_in)`,
    );
  return asMoga ? adminAuthed() : authed();
};
const json = (body: unknown, what: string, asMoga = false): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
  headers: { ...signedIn(what, asMoga), 'content-type': 'application/json' },
});

/** A person's plan (user_…) or an organization's (org_…), as it stands now; with set, changed first. */
export const plan = (id: string, set?: Record<string, unknown>) =>
  call<Record<string, unknown>>(
    `/v1/admin/plans/${encodeURIComponent(id)}`,
    set ? { ...json(set, 'setting a plan', true), method: 'PUT' } : { headers: signedIn('reading a plan', true) },
  );

/** An organization's memberships removals have not ended at WorkOS (org_…); with membership and act, retries one now
 * or clears it first. MOGA only (a person who runs the Hub). */
export const orgEnding = (id: string, set?: { membership: string; act: 'retry' | 'clear' }) =>
  call<Record<string, unknown>>(
    `/v1/admin/orgs/${encodeURIComponent(id)}/ending`,
    set ? json(set, "retrying or clearing an organization's removals", true) : { headers: signedIn("reading an organization's removals", true) },
  );

/** The payments that wait for a person (hub/billing-review.ts); with id and note, says one was looked at first. MOGA only. */
export const payments = (set?: { id: string; note: string }) =>
  call<Record<string, unknown>>(
    '/v1/admin/payments',
    set ? json(set, 'settling a payment', true) : { headers: signedIn('reading the payments that wait', true) },
  );

/** Asks MOGA to list one of your packages; a trusted publisher's is public at once. */
export const requestPublic = (name: string) =>
  call<{ name: string; visibility: 'public' | 'private'; review?: string; request?: number }>(`/v1/packages/${enc(name)}/request`, {
    method: 'POST',
    headers: signedIn('asking for a package to be public'),
  });

/** The publication requests (pending by default, oldest first). MOGA only (a person who runs the Hub). */
export const reviews = (state: ReviewState = 'pending', limit = 50, offset = 0) =>
  call<{ state: string; total: number; requests: ReviewRequest[] }>(`/v1/admin/reviews?state=${state}&limit=${limit}&offset=${offset}`, {
    headers: signedIn('reviewing', true),
  });

/** Approves and rejects several at once, by request id or package name. MOGA only (a person who runs the Hub). */
export const decide = (o: { approve?: (string | number)[]; reject?: (string | number)[]; reason?: string; trust?: boolean }) =>
  call<{ decided: Decided[] }>('/v1/admin/reviews', json(o, 'reviewing', true));

/** People on the Hub with what they keep, their quota and whether trusted. MOGA only (a person who runs the Hub). */
export const people = (q = '', limit = 50, offset = 0) =>
  call<{ users: HubPerson[] }>(`/v1/admin/users?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`, { headers: signedIn('listing people', true) });

/** Marks someone trusted (or not), or sets what they may keep (bytes; null: the Hub's default). MOGA only (a person who runs the Hub). */
export const setPerson = (id: string, o: { trusted?: boolean; creator?: boolean; quota?: number | null }) =>
  call<{ id: string; trusted: boolean; used: number; quota: number | null }>(`/v1/admin/users/${encodeURIComponent(id)}`, json(o, 'trusting someone', true));
