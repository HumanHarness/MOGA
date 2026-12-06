// Organizations on MOGA Hub (hub/orgs.ts, docs/decisions/hub.md#organizations), as this computer asks for them: a space
// several people share, with its members, invitations, roles, seats and use. The operations are registry/orgs.ts.
import { authed, call, token } from './hub.ts';

export type OrgRole = 'owner' | 'admin' | 'member';
/** One of your organizations, as the list shows it. */
export type OrgCard = { id: string; name: string; role: OrgRole; seats: number; members: number; used: number; quota: number };
/** An organization as its members see it. */
export type Org = {
  id: string;
  name: string;
  owner: string;
  /** how many people it holds, open invitations included, and how many are taken */
  seats: number;
  taken: number;
  used: number;
  quota: number;
  created: string;
  members: { id: string; name: string; email: string | null; avatar: string | null; role: OrgRole }[];
  invitations: { id: string; email: string; expires: string | null; created: string | null }[];
};

const need = () => {
  if (!token()) throw new Error('organizations need an account: sign in first (hub_sign_in)');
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
export const createOrg = (name: string) => send<Org>('/v1/orgs', 'POST', { name });
export const renameOrg = (id: string, name: string) => send<Org>(at(id), 'PATCH', { name });
export const deleteOrg = (id: string) => send<{ id: string; deleted: true }>(at(id), 'DELETE');
export const invite = (id: string, email: string) => send<Org>(`${at(id)}/invitations`, 'POST', { email });
export const revokeInvitation = (id: string, invitation: string) => send<Org>(`${at(id)}/invitations/${encodeURIComponent(invitation)}`, 'DELETE');
export const setRole = (id: string, user: string, role: OrgRole) => send<Org>(`${at(id)}/members/${encodeURIComponent(user)}`, 'PUT', { role });
export const removeMember = (id: string, user: string) => send<Org | { left: string }>(`${at(id)}/members/${encodeURIComponent(user)}`, 'DELETE');
