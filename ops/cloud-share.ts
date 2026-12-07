// Public read-only links to cloud projects (hub/shares.ts, docs/decisions/hub.md#public-shares), as this computer asks
// for them: a link anyone opens without an account (app.trymoga.app/s/<token>) shows the project as it is now, its work
// always and the parts its owner ticks. The operations are registry/shares.ts.
import { authed, call, token } from './hub.ts';
import { cloudOf } from './cloud.ts';
import { SHARE_PARTS, type SharePart } from './package-format.ts';

/** Where a link opens: the web version's viewer. */
export const SHARE_APP = 'https://app.trymoga.app';
export { SHARE_PARTS, type SharePart };

/** A project's link as its owner sees it; allowed says whether its space may share now (and why not). */
export type ShareInfo = {
  project: string;
  shared: boolean;
  allowed: boolean;
  by?: 'members' | 'admins';
  reason?: 'plan' | 'policy';
  error?: string;
  token?: string;
  path?: string;
  url?: string;
  include?: SharePart[];
  allow_copy?: boolean;
  start?: string | null;
  state?: 'live' | 'paused' | 'taken_down';
  taken_down?: string;
  views?: number;
  created?: string;
  updated?: string;
};
export type SharePolicy = { id: string; public_share: 'off' | 'admins' | 'members'; plan: string | null };

const send = async <T>(p: string, method: string, body?: unknown) => {
  if (!token()) throw new Error('public links need an account: sign in first (hub_sign_in)');
  return call<T>(p, {
    method,
    headers: { ...authed(), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
};
const withUrl = (s: ShareInfo): ShareInfo => (s.path ? { ...s, url: `${SHARE_APP}${s.path}` } : s);
/** This project's cloud project, or the one named. */
function cloudProject(dir: string, id?: string) {
  const p = id ?? cloudOf(dir);
  if (!p) throw new Error('this project is not in the cloud yet: save it first (cloud_save); a link shows its cloud copy');
  return `/v1/projects/${encodeURIComponent(p)}/share`;
}

export const shareInfo = async (dir: string, id?: string) => withUrl(await send<ShareInfo>(cloudProject(dir, id), 'GET'));
export const share = async (dir: string, o: { include?: SharePart[]; allow_copy?: boolean; start?: string | null; id?: string } = {}) => {
  const { id, ...body } = o;
  return withUrl(await send<ShareInfo>(cloudProject(dir, id), 'POST', body));
};
export const unshare = async (dir: string, id?: string) => withUrl(await send<ShareInfo>(cloudProject(dir, id), 'DELETE'));
export const resetShare = async (dir: string, id?: string) => withUrl(await send<ShareInfo>(`${cloudProject(dir, id)}/reset`, 'POST', {}));
export const sharePolicy = (org: string, set?: SharePolicy['public_share']) =>
  send<SharePolicy>(`/v1/orgs/${encodeURIComponent(org)}/policy`, set ? 'PUT' : 'GET', set ? { public_share: set } : undefined);
