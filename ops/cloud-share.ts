// Public read-only links to cloud projects (hub/shares.ts, docs/decisions/hub.md#public-shares), as this computer asks
// for them: a link anyone opens without an account (app.trymoga.app/s/<token>) shows the project as it is now, its work
// always and the parts its owner ticks. The operations are registry/shares.ts.
import fs from 'node:fs';
import path from 'node:path';
import { authed, call, hubUrl, token } from './hub.ts';
import { byBytes, cloudOf, cloudSave, fetchInto, freeDir, inParallel, openTuning, writeInto, type OpenResult } from './cloud.ts';
import { inMemory } from './cloud-fetch.ts';
import { listProjects, openProject } from './projects.ts';
import { addLater, comesLater, mediaLater, type Later } from './media-later.ts';
import type { Progress } from './cloud.ts';
import type { ShareView } from './project.ts';
import { SHARE_PARTS, type SharePart } from './package-format.ts';
import { coded } from '../core/error-code.ts';
import { writeFileAtomic } from './write-atomic.ts';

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
  allow_download?: boolean;
  start?: string | null;
  state?: 'live' | 'paused' | 'taken_down';
  taken_down?: string;
  /** opens by anyone outside the project's space since the link was turned on, and per UTC day the last 30 days (the
   * owner's alone: kept in the project's room, hub/room-share.ts) */
  views?: number;
  days?: { day: string; opens: number; visitors: number }[];
  created?: string;
  updated?: string;
};
export type SharePolicy = { id: string; public_share: 'off' | 'admins' | 'members'; plan: string | null };

const send = async <T>(p: string, method: string, body?: unknown) => {
  if (!token()) throw coded('account/signed_out', {}, 'public links need an account: sign in first (hub_sign_in)');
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
export const share = async (
  dir: string,
  o: { include?: SharePart[]; allow_copy?: boolean; allow_download?: boolean; start?: string | null; id?: string } = {},
) => {
  const { id, ...body } = o;
  return withUrl(await send<ShareInfo>(cloudProject(dir, id), 'POST', body));
};
export const unshare = async (dir: string, id?: string) => withUrl(await send<ShareInfo>(cloudProject(dir, id), 'DELETE'));
export const resetShare = async (dir: string, id?: string) => withUrl(await send<ShareInfo>(`${cloudProject(dir, id)}/reset`, 'POST', {}));
export const sharePolicy = (org: string, set?: SharePolicy['public_share']) =>
  send<SharePolicy>(`/v1/orgs/${encodeURIComponent(org)}/policy`, set ? 'PUT' : 'GET', set ? { public_share: set } : undefined);

/** What anyone sees through a link (GET /v1/shares/<token>). */
export type Shared = {
  token: string;
  project: string;
  name: string;
  publisher?: { name: string };
  source: 'room' | 'save';
  room?: string;
  rev?: number;
  updated: string | null;
  include: SharePart[];
  files: Record<string, unknown>;
  allow_copy: boolean;
  allow_download?: boolean;
  start: string | null;
};
type Bytes = { $bytes: { size: number; sha256: string; chunks: string[] } };
const isBytes = (v: unknown): v is Bytes => !!v && typeof v === 'object' && '$bytes' in (v as object);

/** The token a link names: a whole link (…/s/<token>?c=…), or the token alone. */
export function tokenOf(link: string): string {
  const m = /(?:^|\/s\/)(sh_(?:[A-Za-z0-9]{8,64}\.)?[a-z2-7]{22})(?:[/?#]|$)/.exec(link.trim());
  if (!m) throw new Error('not a public link of a MOGA project (…/s/sh_…)');
  return m[1]!;
}

/** Writes the files a link shows into a new folder: text as it came, bytes fetched chunk by chunk through the link.
 * later: its large media come after it (media-later.ts, through the link), listed, not fetched. */
async function writeShared(
  t: string,
  name: string,
  files: Record<string, unknown>,
  o: Progress & { later?: boolean },
): Promise<{ dir: string; total: number; later: number }> {
  const dir = freeDir(name);
  const coming = (rel: string, v: unknown): v is Bytes => !!o.later && isBytes(v) && comesLater(rel, v.$bytes.size);
  const entries = Object.entries(files).filter(([rel, v]) => !coming(rel, v));
  const later = Object.entries(files).filter((e): e is [string, Bytes] => coming(e[0], e[1]));
  const total = entries.reduce((n, [, v]) => n + (isBytes(v) ? v.$bytes.size : 0), 0);
  let done = 0;
  try {
    const texts = entries.filter(([, v]) => !isBytes(v));
    for (const [rel, v] of texts) writeInto(dir, rel, new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n'));
    // the same bytes under several names are fetched once (byBytes)
    await inParallel(
      byBytes(
        entries.filter((e): e is [string, Bytes] => isBytes(e[1])),
        ([, v]) => v.$bytes,
      ),
      openTuning.atOnce,
      async (same, signal) => {
        const [rel, v] = same[0]!;
        await fetchInto(
          dir,
          same.map(([r]) => r),
          v.$bytes,
          `share=${t}`,
          { signal },
        );
        done += v.$bytes.size * same.length;
        o.progress?.({ done, total, message: rel });
      },
      (same) => inMemory(same[0]![1].$bytes.size),
      openTuning.budget,
      o.signal,
    );
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  if (later.length)
    addLater(
      dir,
      later.map(([rel, v]): Later => ({ path: rel, size: v.$bytes.size, from: { share: t, hub: hubUrl(), sha256: v.$bytes.sha256, chunks: v.$bytes.chunks } })),
    );
  return { dir, total, later: later.length };
}
const setConfig = (dir: string, add: Record<string, unknown>) => {
  const cfg = path.join(dir, 'moga.json');
  const m = fs.existsSync(cfg) ? JSON.parse(fs.readFileSync(cfg, 'utf8')) : {};
  writeFileAtomic(cfg, JSON.stringify({ ...m, ...add }, null, 2) + '\n');
};

/** The folder a link was opened in before, if it is still listed. */
function viewOf(t: string): string | null {
  for (const p of listProjects()) {
    if (p.missing) continue;
    try {
      if (JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8')).view?.token === t) return p.dir;
    } catch {}
  }
  return null;
}

/** Opens what a public link shows as a project on this computer, to view: no account needed. Its moga.json says where
 * it came from (view), and no operation that changes a project runs in it (agent/claims.ts). Opened again, the same
 * folder (and project id) shows the link as it is now. Signed in, copy_shared makes a copy of one's own instead. */
export async function shareOpen(link: string, o: Progress & { name?: string; later?: boolean } = {}): Promise<OpenResult & { view: ShareView }> {
  const t = tokenOf(link);
  const s = await call<Shared>(`/v1/shares/${t}`);
  const written = await writeShared(t, o.name || s.name, s.files, o);
  const before = viewOf(t);
  if (before) {
    fs.rmSync(before, { recursive: true, force: true });
    fs.renameSync(written.dir, before);
  }
  const { dir, total } = before ? { dir: before, total: written.total } : written;
  const later = written.later;
  const view: ShareView = {
    hub: hubUrl(),
    token: t,
    project: s.project,
    name: s.name,
    ...(s.publisher ? { publisher: s.publisher.name } : {}),
    include: s.include,
    allow_copy: s.allow_copy,
    allow_download: !!s.allow_download,
    size: total + Object.values(s.files).reduce<number>((n, v) => n + (isBytes(v) ? 0 : (typeof v === 'string' ? v : JSON.stringify(v)).length), 0),
    opened: new Date().toISOString(),
  };
  setConfig(dir, { view });
  return {
    ...openProject(dir),
    cloud: s.project,
    snapshot: s.source,
    own: false,
    files: Object.keys(s.files).length,
    size: total,
    view,
    ...(later ? { later } : {}),
  };
}

/** Copies what a public link shows into one's own cloud, as a new project (in an organization's space with `space`):
 * the owner must allow copies; the copy is saved as any first save is, against one's own quota, its moga.json saying
 * where it came from, and it no longer follows the original. */
export async function copyShared(link: string, o: Progress & { name?: string; space?: string; later?: boolean } = {}) {
  const t = tokenOf(link);
  const c = await send<{ project: string; name: string; include: SharePart[]; size: number; files: Record<string, unknown> }>(
    `/v1/shares/${t}/copy`,
    'POST',
    {},
  );
  const { dir } = await writeShared(t, o.name || c.name, c.files, o);
  setConfig(dir, { from: { hub: hubUrl(), share: t, project: c.project, title: c.name, copied: new Date().toISOString() } });
  try {
    // the media still to come are named by the save as the link has them (their chunks are on the Hub already), and
    // come from the copy from then on, not the link, which its owner may close
    const saved = await cloudSave(dir, o.name || c.name, { ...o, space: o.space });
    const later = mediaLater(dir);
    if (later.length)
      addLater(
        dir,
        later.map((x): Later =>
          'share' in x.from ? { ...x, from: { cloud: saved.project, hub: x.from.hub, sha256: x.from.sha256, chunks: x.from.chunks } } : x,
        ),
      );
    return { ...openProject(dir), cloud: saved.project, from: c.project, include: c.include, size: c.size, ...(later.length ? { later: later.length } : {}) };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}
