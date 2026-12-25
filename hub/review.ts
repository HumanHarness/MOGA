// Upload review on MOGA Hub (DP14, docs/decisions/hub.md#review). What a person publishes goes into their private space:
// it keeps every URL a public package has (its page, its file, its covers, its media) but is in no list (search, items,
// hot tags, the registry), and its pages say noindex. To be listed it needs a publication request MOGA approves. MOGA
// itself and trusted publishers publish publicly at once; MOGA can still take anything down with a reason.
//
//   private ──request──▶ pending ──approve──▶ public
//                          │                    │
//                          └──reject (reason)──▶ rejected ◀── reject with no update waiting (a takedown)
//   rejected ──request──▶ pending
//   An untrusted owner's update of a public package is a version waiting (versions.state pending, a request of scope
//   version): the package stays public at the version approved before; approved, the update becomes the latest;
//   rejected, it is never listed and the package stays as it was.
//
//   Only a Marketplace creator (creators.ts: an invite code from trymoga.app, staff or trusted) asks; anyone else's
//   packages stay private.
//   POST /v1/packages/<name>/request          ask for it to be public (its owner, a creator); a trusted owner's goes public at once
//   GET  /v1/admin/reviews?state=&limit=&offset=   the requests (pending by default; approved, rejected, all), each with
//                                             the package as its card shows it, what it holds and who sent it  (MOGA)
//   POST /v1/admin/reviews { approve?, reject?, reason?, trust? }  decide several at once: ids are request ids or
//                                             package names; trust also marks their owners trusted           (MOGA)
//   GET  /v1/admin/users?q=&limit=&offset=    people with what they keep, their quota and whether trusted   (MOGA)
//   POST /v1/admin/users/<id> { trusted?, creator?, quota? }  mark someone trusted or a creator, or set what they may
//                                             keep                                                         (MOGA)
import { ownQuota, profileOf, setFlags } from './people.ts';
import { avatarUrl, fail, governs, json, now, OWNER, type Env, type Row, type Who } from './base.ts';
import { may, spaceOf, whoIs } from './who.ts';
import { actorOf, audit } from './audit.ts';
import { itemOut } from './items.ts';
import { card } from './listing.ts';
import { closedSpace, mb, quotaOf } from './plans.ts';
import { link, spaceUsed, syncPackages } from './space.ts';
import { chunkSizes } from './ledger.ts';
import { refreshLatest } from './versions.ts';
import { NAME } from '../ops/package-format.ts';
import { creatorOf, isCreator, NOT_CREATOR } from './creators.ts';

/** The headers a private package's page and file answer with: no index, no shared cache. */
export const PRIVATE = {
  'x-robots-tag': 'noindex, nofollow',
  'cache-control': 'private, no-store',
};

export const REVIEW_STATES = ['pending', 'approved', 'rejected'] as const;
export type Visibility = 'public' | 'private';

/** Whether this person's packages are public at once: MOGA, or someone MOGA trusts. */
export async function trusted(env: Env, who: Who): Promise<boolean> {
  if (who.admin) return true;
  const r = await env.DB.prepare(`SELECT trusted FROM users WHERE id = ?`).bind(who.id).first<{ trusted: number }>();
  return !!r?.trusted;
}

type Scope = 'package' | 'version';

/** Opens a request for a package (or points the one already open at its newest version). Scope package: a private
 * package asks to be public; version: an update of a public one waits, the version approved before staying latest. */
async function openRequest(env: Env, name: string, version: string | null, owner: string, scope: Scope): Promise<number> {
  // an update sent while an earlier one waits replaces it: only the newest is reviewed
  if (scope === 'version')
    await env.DB.prepare(`UPDATE versions SET state = 'yanked', reason = ? WHERE name = ? AND state = 'pending' AND version != ?`)
      .bind(`replaced by ${version} before review`, name, version)
      .run();
  const open = await env.DB.prepare(`SELECT id FROM review_requests WHERE name = ? AND state = 'pending'`).bind(name).first<{ id: number }>();
  if (open) {
    await env.DB.prepare(`UPDATE review_requests SET version = ? WHERE id = ?`).bind(version, open.id).run();
    return open.id;
  }
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO review_requests (name, version, owner, scope, state, created_at) VALUES (?, ?, ?, ?, 'pending', ?)`).bind(
      name,
      version,
      owner,
      scope,
      t,
    ),
    scope === 'package'
      ? env.DB.prepare(`UPDATE packages SET visibility = 'private', review = 'pending', review_reason = NULL WHERE name = ?`).bind(name)
      : env.DB.prepare(`UPDATE packages SET review = 'pending', review_reason = NULL WHERE name = ?`).bind(name),
  ]);
  const r = await env.DB.prepare(`SELECT id FROM review_requests WHERE name = ? AND state = 'pending'`).bind(name).first<{ id: number }>();
  return r!.id;
}

/** Where a publish leaves its package: its visibility, whether it asks for review, and whether the new version waits
 * for it (pending: an untrusted owner's update of a public package, which stays public at the version before). */
export type PublishPlan = { visibility: Visibility; request: boolean; pending: boolean };

/** Where a publish leaves its package, from who sends it and what they ask (x-moga-visibility: private keeps it
 * private; x-moga-request: public asks for it to be listed), and whether their private space has room for it. A
 * Response is a refusal. `had` is the package as it was (undefined: a new one). */
export async function planPublish(
  env: Env,
  req: Request,
  who: Who,
  had: { owner: string | null; visibility: string } | undefined,
  pkg: { hash: string; size: number; pieces: string[] },
): Promise<PublishPlan | Response> {
  const wantsPrivate = req.headers.get('x-moga-visibility') === 'private';
  const asks = req.headers.get('x-moga-request') === 'public';
  const owner = had?.owner ?? spaceOf(req, who);
  // MOGA publishing on someone's package changes nothing about who may see it
  const free = who.admin || (await trusted(env, who));
  // only a creator asks for a package to be listed; refused before anything is kept, so nothing is half done
  if (asks && !wantsPrivate && !free && had?.visibility !== 'public' && !(await isCreator(env, who)))
    return json({ error: NOT_CREATOR, creator: false }, 403, 'no-store');
  const plan: PublishPlan = wantsPrivate
    ? { visibility: 'private', request: false, pending: false }
    : free
      ? { visibility: !had || had.visibility === 'public' || asks ? 'public' : 'private', request: false, pending: false }
      : had?.visibility === 'public'
        ? { visibility: 'public', request: true, pending: true }
        : { visibility: 'private', request: asks, pending: false };
  if ((plan.visibility === 'private' || plan.pending) && owner !== 'moga') {
    const quota = await quotaOf(env, { id: owner, admin: false });
    if (quota !== null) {
      const sizes = await chunkSizes(env, pkg.pieces);
      const items = [{ hash: `pkg:${pkg.hash}`, size: pkg.size }, ...pkg.pieces.map((h) => ({ hash: h, size: sizes.get(h) ?? 0 }))];
      const { used, adds: more, ok } = await link(env, owner, `v:${pkg.hash}`, items, quota, true);
      if (!ok)
        return (
          (await closedSpace(env, owner)) ??
          json(
            {
              error: `your private space (${mb(quota)}) has ${mb(Math.max(0, quota - used))} left and this needs ${mb(more)}; delete a private package or cloud project, or ask for one to be public (hub_request_public)`,
              used,
              quota,
              needs: more,
            },
            413,
            'no-store',
          )
        );
    }
  }
  return plan;
}

/** After a publish: the package's visibility as planned, and its request opened when it needs one. */
export async function applyPublish(env: Env, name: string, owner: string, version: string | null, plan: PublishPlan) {
  const seen = await publishState(env, name, version, owner, plan);
  await syncPackages(env, owner);
  return seen;
}

async function publishState(env: Env, name: string, version: string | null, owner: string, plan: PublishPlan) {
  if (plan.request)
    return {
      visibility: plan.visibility,
      review: 'pending',
      ...(plan.pending ? { waiting: version } : {}),
      request: await openRequest(env, name, version, owner, plan.pending ? 'version' : 'package'),
    };
  await env.DB.prepare(`UPDATE packages SET visibility = ? WHERE name = ?`).bind(plan.visibility, name).run();
  // a request still open is about the newest version now
  if (plan.visibility === 'private')
    await env.DB.prepare(`UPDATE review_requests SET version = ? WHERE name = ? AND state = 'pending'`).bind(version, name).run();
  const p = await env.DB.prepare(`SELECT review FROM packages WHERE name = ?`).bind(name).first<{ review: string | null }>();
  return {
    visibility: plan.visibility,
    ...(p?.review ? { review: p.review } : {}),
  };
}

/** POST /v1/packages/<name>/request: its owner asks for it to be public. */
async function request(env: Env, who: Who, name: string): Promise<Response> {
  const p = await env.DB.prepare(`SELECT owner, visibility, review, latest FROM packages WHERE name = ?`).bind(name).first<Row>();
  if (!p) return fail(404, `no package ${name}`);
  if (!may(who, String(p.owner))) return fail(403, `${name} belongs to someone else`);
  if (!p.latest) return fail(409, `${name} has no version on the Hub to review`);
  if (p.visibility === 'public') return json({ name, visibility: 'public', review: p.review ?? undefined }, 200, 'no-store');
  if (!(await isCreator(env, who))) return json({ error: NOT_CREATOR, creator: false }, 403, 'no-store');
  // the lighter path: a trusted publisher needs no review
  if (await trusted(env, who)) {
    await env.DB.prepare(`UPDATE packages SET visibility = 'public', review = NULL, review_reason = NULL WHERE name = ?`).bind(name).run();
    await syncPackages(env, String(p.owner));
    return json({ name, visibility: 'public' }, 200, 'no-store');
  }
  const id = await openRequest(env, name, String(p.latest), String(p.owner), 'package');
  await syncPackages(env, String(p.owner));
  return json({ name, visibility: 'private', review: 'pending', request: id }, 200, 'no-store');
}

/** The package a request id or a package name points at. */
async function target(env: Env, id: string | number): Promise<{ name: string; request?: number } | null> {
  if (typeof id === 'number' || /^\d+$/.test(id)) {
    const r = await env.DB.prepare(`SELECT name FROM review_requests WHERE id = ?`).bind(Number(id)).first<{ name: string }>();
    return r ? { name: r.name, request: Number(id) } : null;
  }
  const p = await env.DB.prepare(`SELECT name FROM packages WHERE name = ?`).bind(id).first<{ name: string }>();
  return p ? { name: p.name } : null;
}

type Decided = {
  id: string | number;
  name?: string;
  state?: 'approved' | 'rejected';
  /** what the decision was about: the whole package, or one update of a public package */
  scope?: Scope;
  version?: string | null;
  error?: string;
};

/** Approves or rejects one package: the request open for it, or a new one for a package nobody asked about (MOGA
 * listing it directly, or taking a public one down). An update of a public package is decided alone: approved, it
 * becomes the latest; rejected, it is not listed and the package stays public at the version before. */
async function decide(env: Env, who: Who, id: string | number, state: 'approved' | 'rejected', reason: string | null, trust: boolean): Promise<Decided> {
  const by = actorOf(who);
  const t = await target(env, id);
  if (!t) return { id, error: 'no such request or package' };
  const p = await env.DB.prepare(`SELECT owner, latest FROM packages WHERE name = ?`).bind(t.name).first<{ owner: string; latest: string | null }>();
  if (!p) return { id, name: t.name, error: 'the package was deleted' };
  const at = now();
  const open = await env.DB.prepare(`SELECT id, scope, version FROM review_requests WHERE name = ? AND state = 'pending'`)
    .bind(t.name)
    .first<{ id: number; scope: Scope; version: string | null }>();
  // trusted from now: on the Marketplace, D1's row made if need be (people.ts)
  const trusting = trust && p.owner !== 'moga';
  if (trusting) await setFlags(env, p.owner, { trusted: true });
  const close = (r: { id: number }) =>
    env.DB.prepare(`UPDATE review_requests SET state = ?, reason = ?, decided_at = ?, decided_by = ? WHERE id = ?`).bind(state, reason, at, by, r.id);
  if (open?.scope === 'version') {
    await env.DB.batch([
      close(open),
      env.DB.prepare(`UPDATE versions SET state = ?, reason = ? WHERE name = ? AND version = ? AND state = 'pending'`).bind(
        state === 'approved' ? 'listed' : 'rejected',
        reason,
        t.name,
        open.version,
      ),
      env.DB.prepare(`UPDATE packages SET review = ?, review_reason = ? WHERE name = ?`).bind(state, reason, t.name),
    ]);
    await refreshLatest(env, t.name);
    await syncPackages(env, p.owner);
    await audit(env, who, 'review', `${t.name}@${open.version}`, { state, ...(reason ? { reason } : {}), ...(trusting ? { trust: true } : {}) });
    return { id, name: t.name, state, scope: 'version', version: open.version };
  }
  if (state === 'approved' && !p.latest) return { id, name: t.name, error: 'it has no version on the Hub' };
  await env.DB.batch([
    open
      ? close(open)
      : env.DB.prepare(
          `INSERT INTO review_requests (name, version, owner, state, reason, created_at, decided_at, decided_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(t.name, p.latest, p.owner, state, reason, at, at, by),
    env.DB.prepare(`UPDATE packages SET visibility = ?, review = ?, review_reason = ? WHERE name = ?`).bind(
      state === 'approved' ? 'public' : 'private',
      state,
      reason,
      t.name,
    ),
  ]);
  await syncPackages(env, p.owner);
  await audit(env, who, 'review', t.name, { state, ...(reason ? { reason } : {}), ...(trusting ? { trust: true } : {}) });
  return { id, name: t.name, state, scope: 'package' };
}

const page = (u: URL, most = 100) => ({
  limit: Math.min(most, Math.max(1, Number(u.searchParams.get('limit')) || 50)),
  offset: Math.max(0, Number(u.searchParams.get('offset')) || 0),
});

/** What a person keeps and may keep, as the admin's lists show it. */
async function space(env: Env, id: string) {
  return {
    used: await spaceUsed(env, id),
    quota: await quotaOf(env, { id, admin: false }),
  };
}

/** GET /v1/admin/reviews: the requests, oldest pending first (or newest decided first), each with all a reviewer needs. */
async function reviews(env: Env, u: URL): Promise<Response> {
  const state = u.searchParams.get('state') ?? 'pending';
  if (state !== 'all' && !(REVIEW_STATES as readonly string[]).includes(state)) return fail(400, `state is all or one of ${REVIEW_STATES.join(', ')}`);
  const { limit, offset } = page(u);
  const { results } = await env.DB.prepare(
    `SELECT p.*, r.id AS request_id, r.scope AS request_scope, r.state AS request_state, r.reason AS request_reason, r.version AS request_version, r.created_at AS requested_at,
       r.decided_at, r.decided_by, r.owner AS requester, v.hash, v.size, v.previews, v.placeholders, v.thumbs, v.manifest, v.items, ${OWNER},
       u.trusted AS owner_trusted
     FROM review_requests r JOIN packages p ON p.name = r.name
     LEFT JOIN versions v ON v.name = r.name AND v.version = coalesce(r.version, p.latest)
     LEFT JOIN users u ON u.id = p.owner
     WHERE ? = 'all' OR r.state = ?
     ORDER BY r.state != 'pending', CASE WHEN r.state = 'pending' THEN r.id END ASC, r.decided_at DESC, r.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(state, state, limit, offset)
    .all<Row>();
  const spaces = new Map<string, Awaited<ReturnType<typeof space>>>();
  // each uploader's space: what they keep, and their email from their profile (people.ts)
  const emails = new Map<string, string | null>();
  for (const r of results)
    if (r.owner !== 'moga' && !spaces.has(String(r.owner))) {
      spaces.set(String(r.owner), await space(env, String(r.owner)));
      emails.set(String(r.owner), String(r.owner).startsWith('user_') ? ((await profileOf(env, String(r.owner)))?.email ?? null) : null);
    }
  const total = await env.DB.prepare(`SELECT count(*) AS n FROM review_requests WHERE ? = 'all' OR state = ?`).bind(state, state).first<{ n: number }>();
  return json(
    {
      state,
      total: Number(total?.n ?? 0),
      requests: results.map((r) => ({
        id: Number(r.request_id),
        state: r.request_state,
        // package: make it public; version: list this update of a public package
        scope: r.request_scope,
        ...(r.request_reason ? { reason: r.request_reason } : {}),
        version: r.request_version,
        requested: r.requested_at,
        ...(r.decided_at ? { decided: r.decided_at, decided_by: r.decided_by } : {}),
        package: {
          ...card(r, u.origin),
          ...(r.review_reason ? { review_reason: r.review_reason } : {}),
          page: `https://trymoga.app/market/${String(r.name).replace(/^@/, '')}`,
        },
        // what it holds, each with its covers and, for media, the file, a sound to hear and its frames
        items: r.items && r.hash ? (JSON.parse(String(r.items)) as Parameters<typeof itemOut>[0][]).map((it) => itemOut(it, String(r.hash), u.origin)) : [],
        uploader:
          r.owner === 'moga'
            ? { id: 'moga', name: 'MOGA', official: true }
            : {
                id: r.owner,
                name: r.owner_name || 'someone',
                ...(emails.get(String(r.owner)) ? { email: emails.get(String(r.owner)) } : {}),
                avatar: avatarUrl(r, u.origin),
                trusted: !!r.owner_trusted,
                ...spaces.get(String(r.owner)),
              },
      })),
    },
    200,
    'no-store',
  );
}

/** POST /v1/admin/reviews: approve and reject several at once; every id answers on its own. */
async function decideMany(env: Env, req: Request, who: Who): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as {
    approve?: unknown;
    reject?: unknown;
    reason?: unknown;
    trust?: unknown;
  };
  const ids = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => (typeof x === 'number' ? x : String(x)));
  const approve = ids(b.approve);
  const reject = ids(b.reject);
  if (!approve.length && !reject.length) return fail(400, 'name what to approve or reject (request ids or package names)');
  if (approve.length + reject.length > 200) return fail(400, 'at most 200 at once');
  const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 500) : '';
  if (reject.length && !reason) return fail(400, 'a rejection needs a reason (its owner reads it)');
  const decided: Decided[] = [];
  for (const id of approve) decided.push(await decide(env, who, id, 'approved', null, b.trust === true));
  for (const id of reject) decided.push(await decide(env, who, id, 'rejected', reason, false));
  return json({ decided }, 200, 'no-store');
}

/** GET /v1/admin/users: the people the Marketplace shows (D1's users rows: they published, redeemed an invite or are
 * trusted), those with something waiting first, with what they keep; ?q= an id finds anyone, from their space. */
async function users(env: Env, u: URL): Promise<Response> {
  const { limit, offset } = page(u, 200);
  const raw = (u.searchParams.get('q') ?? '').trim();
  const q = raw.toLowerCase();
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.avatar, u.updated_at, u.created_at, u.trusted, u.creator,
       (SELECT count(*) FROM packages p WHERE p.owner = u.id) AS packages,
       (SELECT count(*) FROM packages p WHERE p.owner = u.id AND p.visibility = 'private') AS private,
       (SELECT count(*) FROM review_requests r WHERE r.owner = u.id AND r.state = 'pending') AS pending
     FROM users u
     WHERE ? = '' OR lower(u.name) LIKE ? ESCAPE '\\' OR u.id = ?
     ORDER BY pending DESC, u.created_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(q, like, raw, limit, offset)
    .all<Row>();
  const rows: Row[] = [...results];
  // an id finds anyone who signed in, on the Marketplace or not
  if (raw.startsWith('user_') && !rows.some((r) => r.id === raw)) {
    const p = await profileOf(env, raw);
    if (p)
      rows.push({
        id: raw,
        name: p.name,
        avatar: p.avatar,
        updated_at: p.updated,
        created_at: p.created,
        trusted: 0,
        creator: null,
        packages: 0,
        private: 0,
        pending: 0,
      });
  }
  const out = [];
  for (const r of rows) {
    const id = String(r.id);
    const p = await profileOf(env, id);
    const own = await ownQuota(env, id);
    out.push({
      id,
      name: p?.name ?? r.name,
      ...(p?.email ? { email: p.email } : {}),
      avatar: avatarUrl({ owner: id, owner_avatar: p?.avatar ?? r.avatar, owner_updated: p?.updated ?? r.updated_at }, u.origin),
      trusted: !!r.trusted,
      creator: creatorOf(r),
      packages: Number(r.packages),
      private: Number(r.private),
      pending: Number(r.pending),
      ...(await space(env, id)),
      ...(own !== null ? { own_quota: true } : {}),
      joined: p?.created ?? r.created_at,
    });
  }
  return json({ users: out }, 200, 'no-store');
}

/** POST /v1/admin/users/<id>: trusted or not; a creator or not (by hand, whatever invite they redeemed); a quota of
 * their own (bytes), or null for the Hub's default. */
async function setUser(env: Env, req: Request, who: Who, id: string): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as {
    trusted?: unknown;
    creator?: unknown;
    quota?: unknown;
  };
  if (!(await profileOf(env, id))) return fail(404, `no one with id ${id}`);
  if (b.trusted === undefined && b.creator === undefined && b.quota === undefined) return fail(400, 'set trusted, creator, quota or several');
  if (b.trusted !== undefined && typeof b.trusted !== 'boolean') return fail(400, 'trusted is true or false');
  if (b.creator !== undefined && typeof b.creator !== 'boolean') return fail(400, 'creator is true or false');
  if (b.quota !== undefined && b.quota !== null && !(Number.isInteger(b.quota) && (b.quota as number) >= 0))
    return fail(400, 'quota is a whole number of bytes, or null for the default');
  const t = now();
  if (b.quota !== undefined) await ownQuota(env, id, b.quota as number | null);
  // made a creator by hand keeps the invite they redeemed, if any; taken away forgets it
  if (b.trusted !== undefined || b.creator !== undefined)
    await setFlags(env, id, {
      ...(b.trusted !== undefined ? { trusted: b.trusted as boolean } : {}),
      ...(b.creator !== undefined ? { creator: b.creator ? { code: 'staff', at: t, keep: true } : null } : {}),
    });
  const r = await env.DB.prepare(`SELECT trusted, creator FROM users WHERE id = ?`).bind(id).first<{ trusted: number; creator: string | null }>();
  await audit(env, who, 'user', id, {
    ...(b.trusted !== undefined ? { trusted: b.trusted } : {}),
    ...(b.creator !== undefined ? { creator: b.creator } : {}),
    ...(b.quota !== undefined ? { quota: b.quota } : {}),
  });
  return json({ id, trusted: !!r?.trusted, creator: !!r?.creator, ...(await space(env, id)) }, 200, 'no-store');
}

/** What a package's owner sees beyond its card (why a request was rejected), and what MOGA sees to decide on its page
 * (moderation: who published it, whether they are trusted, the request waiting), so the site's detail page can show
 * its admin controls, which call the admin routes. Anyone else sees neither. */
export async function reviewFor(env: Env, req: Request, p: Row): Promise<Record<string, unknown>> {
  const who = await whoIs(req, env);
  if (!who || !may(who, String(p.owner))) return {};
  const reason = p.review_reason ? { review_reason: String(p.review_reason) } : {};
  if (!who.admin) return reason;
  const open = await env.DB.prepare(`SELECT id, scope, version, created_at FROM review_requests WHERE name = ? AND state = 'pending'`)
    .bind(p.name)
    .first<Row>();
  const u = p.owner === 'moga' ? null : await env.DB.prepare(`SELECT trusted FROM users WHERE id = ?`).bind(p.owner).first<{ trusted: number }>();
  return {
    ...reason,
    moderation: {
      owner: p.owner,
      trusted: p.owner === 'moga' || !!u?.trusted,
      ...(open ? { request: { id: Number(open.id), scope: open.scope, version: open.version, requested: open.created_at } } : {}),
    },
  };
}

/** The routes review adds: null for any other request. */
export async function reviewRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  const asks = /^\/v1\/packages\/(.+)\/request$/.exec(u.pathname);
  const admin = u.pathname === '/v1/admin/reviews' || u.pathname === '/v1/admin/users' || u.pathname.startsWith('/v1/admin/users/');
  if (!asks && !admin) return null;
  const name = asks ? asks[1].split('/').map(decodeURIComponent).join('/') : '';
  if (asks && !NAME.test(name)) return null;
  if (asks && req.method !== 'POST') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (asks) return request(env, who, name);
  if (!governs(who)) return fail(403, 'only MOGA reviews uploads');
  if (u.pathname === '/v1/admin/reviews')
    return req.method === 'GET' ? reviews(env, u) : req.method === 'POST' ? decideMany(env, req, who) : fail(405, 'method not allowed');
  if (u.pathname === '/v1/admin/users') return req.method === 'GET' ? users(env, u) : fail(405, 'method not allowed');
  const id = decodeURIComponent(u.pathname.slice('/v1/admin/users/'.length));
  return req.method === 'POST' && id ? setUser(env, req, who, id) : fail(405, 'method not allowed');
}

/** Whether a package published as one kind may publish its next version as another: only a bundle as its source
 * package, under the same name (docs/decisions/hub.md#source-packages); any other kind is another package. */
export const nextKindMay = (was: string, now: string) => was === now || (was === 'bundle' && now === 'source');
