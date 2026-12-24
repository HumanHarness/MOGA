// What the Hub asks WorkOS beyond signing in (worker.ts): organizations, their memberships and invitations, with the
// Hub's key (WORKOS_API_KEY); a person's organizations and whether they run the Hub, read from WorkOS and kept in their
// space (orgs.ts, who.ts); and WorkOS's events, which read them again at once.
import { fail, json, type Env, type Role } from './base.ts';
import { listAsk, orgAsk } from './space.ts';
import type { Ending } from './space-orgs.ts';

/** How long a person's organizations are trusted before they are read from WorkOS again. */
const STALE_MS = 10 * 60_000;

/** Calls WorkOS's API with the Hub's key; null when the Hub has none (organizations are then not available). */
export async function workos<T>(env: Env, path: string, init: RequestInit = {}): Promise<T> {
  const base = (env.WORKOS_API ?? 'https://api.workos.com').replace(/\/$/, '');
  const r = await fetch(`${base}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.WORKOS_API_KEY}`, 'content-type': 'application/json', ...(init.headers as Record<string, string>) },
  });
  const text = await r.text();
  // a DELETE answers 202 with a plain-text body ("Accepted"), not JSON: reading it as JSON failed every organization
  // deleted (E-C280) after WorkOS had already deleted it
  let b: Record<string, unknown> = {};
  try {
    b = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    b = { message: text.slice(0, 200) };
  }
  if (!r.ok) throw new WorkosError(r.status, `WorkOS: ${String(b.message ?? b.error_description ?? b.error ?? r.status)}`);
  return b as T;
}

/** WorkOS gives a list a page at a time (at most 100), and the next page's cursor in list_metadata.after. */
const PAGE = 100;
/** The most pages a list is read to: past them it is refused whole rather than kept in part. */
const MAX_PAGES = 100;

/** Every item of a WorkOS list, page after page. A page that fails fails the whole list: a part of it would say a
 * person left an organization they are still in, or that an organization has fewer invitations than it has. */
export async function workosList<T>(env: Env, path: string): Promise<T[]> {
  const r = await workosPages<T>(env, path);
  if (!r.whole) throw new WorkosError(502, `WorkOS: the list ${path.split('?')[0]} is longer than ${MAX_PAGES * PAGE}`);
  return r.data;
}

/** A WorkOS list up to MAX_PAGES pages, newest first, and whether that was all of it (a page that fails still fails
 * it): for a list that only grows, where what was read is worth more than nothing (an organization's invitations).
 * done: a page after which nothing older can matter to the caller; the read stops there and counts as whole. */
export async function workosPages<T>(env: Env, path: string, done?: (page: T[]) => boolean): Promise<{ data: T[]; whole: boolean }> {
  const out: T[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const cursor = after ? `&after=${encodeURIComponent(after)}` : '';
    const r: { data: T[]; list_metadata?: { after?: string | null } } = await workos(env, `${path}${sep}limit=${PAGE}${cursor}`);
    out.push(...r.data);
    after = r.list_metadata?.after ?? null;
    if (!after || done?.(r.data)) return { data: out, whole: true };
    if (seen.has(after)) throw new WorkosError(502, `WorkOS: the list ${path.split('?')[0]} gave the same page twice`);
    seen.add(after);
  }
  return { data: out, whole: false };
}

/** A refusal from WorkOS, with its status: a 404 on a DELETE means it is gone already. */
export class WorkosError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Deletes at WorkOS what may be gone already (a step done before, by an earlier try): a 404 is done. */
export async function workosGone(env: Env, path: string): Promise<void> {
  try {
    await workos(env, path, { method: 'DELETE' });
  } catch (e) {
    if (!(e instanceof WorkosError && e.status === 404)) throw e;
  }
}

/** How many memberships endMemberships asks WorkOS to end at once. */
const ENDING_AT_ONCE = 4;

/** A refusal WorkOS will give again (a 4xx other than a timeout or a rate limit), as against an outage worth waiting out. */
const lasting = (e: unknown) => e instanceof WorkosError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

/** Ends at WorkOS the memberships a removal from this organization has not ended yet (`list`, else those its space
 * still tries; space-orgs.ts ending_memberships), ENDING_AT_ONCE at a time: each that WorkOS ends, or finds gone,
 * leaves the list; one it fails to end stays there, keeping its person off the roster. A failure WorkOS would give
 * again (a 4xx) is logged once and kept as refused, tried again only when its person is invited again (orgs.ts
 * invite); an outage (a 5xx, a rate limit, no answer) is tried again at the organization's next removal or its
 * person's next read of WorkOS. Answers every membership still to end. Never fails on WorkOS: whoever tries has done
 * their own part already. */
export async function endMemberships(env: Env, org: string, list?: string[]): Promise<Ending[]> {
  const first = list ? null : await orgAsk(env, org, { op: 'ending' });
  const todo = [...new Set(list ?? first?.ending ?? [])];
  if (!todo.length && first) return first.held ?? [];
  const done: string[] = [];
  const failed: { membership: string; error: string; lasting: boolean }[] = [];
  const queue = [...todo];
  const end = async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const id = m;
      await workosGone(env, `/user_management/organization_memberships/${encodeURIComponent(id)}`).then(
        () => done.push(id),
        (e: Error) => {
          const stays = lasting(e);
          failed.push({ membership: id, error: e.message, lasting: stays });
          console.error(`workos: membership ${id} of ${org} ${stays ? 'refused, not tried again at each removal' : 'not ended yet'}: ${e.message}`);
        },
      );
    }
  };
  await Promise.all(Array.from({ length: Math.min(todo.length, ENDING_AT_ONCE) }, end));
  return (await orgAsk(env, org, { op: 'ending', done, failed })).held ?? [];
}

/** Who runs MOGA Hub besides its token: a person with the role ADMIN_ROLE in the WorkOS organization HUB_ADMIN_ORG
 * (MOGA's own, set in the WorkOS dashboard). They review uploads, see the people and set plans, as MOGA's token may. */
export const ADMIN_ROLE = 'org-moga-admin';
export type Membership = { id: string; user_id: string; organization_id: string; status: string; role?: { slug: string }; roles?: { slug: string }[] };
export const runsHub = (env: Env, m: Membership) =>
  !!env.HUB_ADMIN_ORG && m.organization_id === env.HUB_ADMIN_ORG && m.status === 'active' && [m.role, ...(m.roles ?? [])].some((r) => r?.slug === ADMIN_ROLE);

/** The user a WorkOS sign-in brings. */
export type WorkosUser = { id: string; email?: string; first_name?: string | null; last_name?: string | null; profile_picture_url?: string | null };

/** At sign-in: whether they run the Hub, read from WorkOS now (kept as their space had it when WorkOS cannot say). */
export async function signedInAdmin(env: Env, user: string): Promise<boolean> {
  if (!env.WORKOS_API_KEY || !env.SPACES) return false;
  return refresh(env, user).then(
    (r) => r.staff,
    () => false,
  );
}

type Fresh = { orgs: Record<string, Role>; staff: boolean };
/** A person's organizations and whether they run the Hub: what their space says, read again from WorkOS when it is
 * older than STALE_MS. WorkOS's events (workosEvents) read them again at once; this is the fallback when one is lost. */
export async function fresh(env: Env, user: string, kept: Fresh, at: string | null): Promise<Fresh> {
  if (!env.WORKOS_API_KEY || (at && Date.now() - Date.parse(at) < STALE_MS)) return kept;
  return refresh(env, user).catch(() => kept);
}

/** Reads a person's memberships from WorkOS (an invitation they accepted is one), every page, takes each role from its
 * organization's space, and keeps them in the person's space. The read takes a number before its first page, so a read
 * that began earlier and ends later, or one the Hub's own change came after, does not undo them (space-orgs.ts); what
 * it answers is what the person's space keeps after it. */
export const refreshOrgs = (env: Env, user: string) => refresh(env, user).then((r) => r.orgs);

async function refresh(env: Env, user: string, again = true): Promise<Fresh> {
  const { ticket } = await orgAsk(env, user, { op: 'orgs', begin: true });
  const data = await workosList<Membership>(env, `/user_management/organization_memberships?user_id=${encodeURIComponent(user)}`);
  const staff = data.some((m) => runsHub(env, m));
  const out: Record<string, Role> = {};
  // the membership each role was read for: a role the Hub changed meanwhile for another one is not this one's
  const found: Record<string, string> = {};
  for (const m of data) {
    if (m.organization_id === env.HUB_ADMIN_ORG || m.status !== 'active') continue;
    const view = await orgAsk(env, m.organization_id, { op: 'org' });
    // an organization of the same WorkOS account made elsewhere is not one of the Hub's
    if (!view.org || view.org.owner === '') continue;
    let me = view.members?.find((x) => x.user === user);
    // not on the roster, or on it with an older membership: joins as a member, unless the Hub removed this membership
    // since WorkOS listed it, when it stays off the roster
    if (!me || (me.membership && me.membership !== m.id)) {
      const open = !me && !view.org.gift && view.org.sub ? await pendingInvitations(env, m.organization_id) : null;
      if (open && !open.whole) continue;
      const joined = await orgAsk(env, m.organization_id, {
        op: 'member',
        user,
        role: 'member',
        membership: m.id,
        join: true,
        revision: view.revision,
        invitations: open?.list.length,
      });
      me = joined.members?.find((x) => x.user === user);
      // a membership the Hub removed and WorkOS has not ended yet: WorkOS answers now, so end what is left
      if (joined.ending?.includes(m.id)) await endMemberships(env, m.organization_id, joined.ending);
    }
    // a roster with a newer membership than this read listed has no role for this one: the read did not find it
    if (me && (!me.membership || me.membership === m.id)) {
      out[m.organization_id] = me.role;
      found[m.organization_id] = m.id;
    }
  }
  const kept = await orgAsk(env, user, { op: 'orgs', set: out, found, staff, ticket });
  // the Hub changed an organization this read did not list while it was under way: a read that begins now settles it
  if (!kept.orgsAt && again) return refresh(env, user, false);
  return { orgs: kept.orgs ?? {}, staff: !!kept.staff };
}

// Direct removal updates the organization. A WorkOS event updates the person's space.
// Both records must agree. If WorkOS cannot refresh a stale record, withhold delivery.
export async function remainsMember(env: Env, org: string, user: string) {
  const [cached, membership] = await Promise.all([orgAsk(env, user, { op: 'orgs' }), orgAsk(env, org, { op: 'member', user })]);
  if (!membership.ok) return false;
  const stale = !cached.orgsAt || Date.now() - Date.parse(cached.orgsAt) >= STALE_MS;
  const current = env.WORKOS_API_KEY && stale ? await refresh(env, user) : cached;
  return !!current.orgs?.[org];
}

// Notify idle copies too, including older projects. Limit concurrent requests. If a room
// cannot be reached, it still checks membership before its next operation or delivery.
export async function memberLeft(env: Env, org: string, user: string) {
  const rooms = env.ROOMS;
  if (!rooms) return;
  const list = await listAsk(env, org, { op: 'projects' }).catch(() => null);
  const queue = list?.projects ?? [];
  const send = async () => {
    for (let project = queue.pop(); project; project = queue.pop()) {
      const request = new Request('https://room/member-left', { method: 'POST', body: JSON.stringify({ org, user }) });
      try {
        const response = await rooms.get(rooms.idFromName(project.id)).fetch(request);
        await response.body?.cancel();
      } catch {
        // The room still checks admission on its own.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, send));
}

/** On signing out of MOGA: ends the person's WorkOS sessions, the sign-in page's memory of them in each browser, so the
 * next sign-in asks who is signing in instead of confirming the device code as whoever signed in there last (switching
 * accounts). MOGA keeps no WorkOS session of its own (the Hub's token is its own), so nothing else is signed out. Best
 * effort: signing out of MOGA never waits on WorkOS failing. */
export async function endBrowserSessions(env: Env, user: string): Promise<number> {
  if (!env.WORKOS_API_KEY) return 0;
  const data = await workosList<{ id: string; status?: string }>(env, `/user_management/users/${encodeURIComponent(user)}/sessions`);
  let ended = 0;
  for (const s of data.filter((x) => !x.status || x.status === 'active')) {
    await workos(env, '/user_management/sessions/revoke', { method: 'POST', body: JSON.stringify({ session_id: s.id }) });
    ended++;
  }
  return ended;
}

/** How old a WorkOS event may be (its signature's time) before it is refused as a replay. */
const EVENT_TOLERANCE_MS = 5 * 60_000;

/** POST /v1/workos/events: WorkOS's webhook. A membership made, changed or removed reads its person's organizations
 * and whether they run the Hub again at once. Signed with WORKOS_WEBHOOK_SECRET (WorkOS-Signature: t=…, v1=…, an
 * HMAC-SHA256 of `${t}.${body}`); anything unsigned or older than EVENT_TOLERANCE_MS is refused. */
export async function workosEvents(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  if (!env.WORKOS_WEBHOOK_SECRET || !env.WORKOS_API_KEY || !env.SPACES) return fail(503, 'WorkOS events are not set up on this hub');
  const body = await req.text();
  const sig = Object.fromEntries((req.headers.get('workos-signature') ?? '').split(',').map((p) => p.trim().split('=') as [string, string])) as {
    t?: string;
    v1?: string;
  };
  const t = Number(sig.t);
  // WorkOS sends milliseconds; seconds are read too
  const at = t < 1e12 ? t * 1000 : t;
  if (!sig.v1 || !Number.isFinite(at) || Math.abs(Date.now() - at) > EVENT_TOLERANCE_MS) return fail(401, 'not a WorkOS event');
  if (!equal(await hmac(env.WORKOS_WEBHOOK_SECRET, `${sig.t}.${body}`), sig.v1)) return fail(401, 'not a WorkOS event');
  const e = JSON.parse(body) as { event?: string; data?: Partial<Membership> };
  if (e.event?.startsWith('organization_membership.') && e.data?.user_id) {
    const { orgs } = await refresh(env, e.data.user_id);
    const org = e.data.organization_id;
    if (org && !orgs[org] && org !== env.HUB_ADMIN_ORG) await memberLeft(env, org, e.data.user_id);
  }
  return json({ ok: true }, 200, 'no-store');
}

async function hmac(secret: string, text: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const equal = (a: string, b: string) => a.length === b.length && [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;

export type Invitation = { id: string; email: string; state: string; expires_at?: string; created_at?: string };

/** The longest an invitation stays open: WorkOS's expires_in_days is 1 to 30 (default 7), and a day more for clocks. */
const OPEN_DAYS = 31;

/** An organization's open invitations, and whether they are all of them. WorkOS lists every invitation the
 * organization ever sent (accepted, expired and taken back too) and filters them by no state, so the list only grows.
 * It lists newest first by created_at, so once a page reaches one sent longer ago than an invitation stays open, none
 * after it can be open and the read stops; otherwise past workosPages's pages the newest are read and the rest left
 * (docs/decisions/hub.md#org-records). */
export async function pendingInvitations(env: Env, org: string): Promise<{ list: Invitation[]; whole: boolean }> {
  const before = Date.now() - OPEN_DAYS * 86_400_000;
  // newest first asked for, not left to WorkOS's default: the early stop below holds only in that order
  const r = await workosPages<Invitation>(env, `/user_management/invitations?organization_id=${encodeURIComponent(org)}&order=desc`, (page) =>
    page.some((i) => !!i.created_at && Date.parse(i.created_at) < before),
  );
  return { list: r.data.filter((i) => i.state === 'pending'), whole: r.whole };
}
