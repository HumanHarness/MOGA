// A stand-in for WorkOS's API that pages its lists as WorkOS does (limit up to 100, default 10, `order` desc (newest
// first, WorkOS's default) or asc, the next page from list_metadata.after), and lets a test hold, fail or change things between one page and the next. What it
// leaves out of the real service: rate limits, the `before` cursor and every field the Hub does not read.
import http from 'node:http';

export type FakeMembership = {
  id: string;
  user_id: string;
  organization_id: string;
  status: string;
  role?: { slug: string };
};
export type FakeInvitation = {
  id: string;
  email: string;
  organization_id: string;
  state: string;
  created_at: string;
};
export type FakeSession = { id: string; user_id: string; status: string };
/** A list asked for: which (memberships, invitations, sessions), its page (0 the first), and the cursor it came with. */
export type ListCall = {
  kind: 'memberships' | 'invitations' | 'sessions';
  page: number;
  after: string | null;
  /** the order it asked for, if any */
  order: string | null;
  path: string;
};
/** Before a page is read and before it is sent: wait, answer with a status (an outage), or go on. */
export type Hold = (call: ListCall, phase: 'read' | 'send') => Promise<number | void> | number | void;

export async function fakeWorkos(key = 'sk_test') {
  const orgs = new Set<string>();
  const memberships: FakeMembership[] = [];
  const invitations: FakeInvitation[] = [];
  const sessions: FakeSession[] = [];
  const calls: ListCall[] = [];
  let n = 0;
  let hold: Hold = () => undefined;
  let down = 0;
  let refuse: ((method: string, path: string) => number | void) | null = null;
  let order: 'asc' | 'desc' = 'desc';
  const id = (p: string) => `${p}_${String(++n).padStart(6, '0')}`;
  const seq = (x: string) => Number(x.slice(x.lastIndexOf('_') + 1));

  async function list<T extends { id: string }>(res: http.ServerResponse, u: URL, kind: ListCall['kind'], all: () => T[]) {
    const after = u.searchParams.get('after');
    const path = u.pathname + key4(u);
    const before = calls.findLast((c) => c.path === path);
    const call: ListCall = {
      kind,
      page: after && before ? before.page + 1 : 0,
      after,
      order: u.searchParams.get('order'),
      path,
    };
    calls.push(call);
    const early = await hold(call, 'read');
    if (early) return send(res, { message: 'unavailable' }, early);
    const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit') ?? 10)));
    // newest first unless asked otherwise; a cursor is the last id of the page before, so one removed since still marks
    // where to go on
    const asc = (u.searchParams.get('order') ?? order) === 'asc';
    const sorted = all().sort((a, b) => (asc ? seq(a.id) - seq(b.id) : seq(b.id) - seq(a.id)));
    const from = after ? sorted.filter((x) => (asc ? seq(x.id) > seq(after) : seq(x.id) < seq(after))) : sorted;
    const data = from.slice(0, limit);
    const more = from.length > limit;
    const late = await hold(call, 'send');
    if (late) return send(res, { message: 'unavailable' }, late);
    send(res, {
      data,
      list_metadata: { before: null, after: more ? data.at(-1)!.id : null },
    });
  }
  // a list's identity apart from its cursor: who or which organization it is of
  const key4 = (u: URL) => `?${u.searchParams.get('organization_id') ?? ''}/${u.searchParams.get('user_id') ?? ''}`;
  const send = (res: http.ServerResponse, v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));

  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const b = JSON.parse(body || '{}');
    const u = new URL(req.url!, 'http://x');
    if (req.headers.authorization !== `Bearer ${key}`) return send(res, { message: 'unauthorized' }, 401);
    if (down) return send(res, { message: 'unavailable' }, down);
    const refused = refuse?.(req.method!, u.pathname);
    if (refused) return send(res, { message: 'unavailable' }, refused);
    const p = u.pathname;
    if (p === '/organizations' && req.method === 'POST') {
      const o = id('org');
      orgs.add(o);
      return send(res, { id: o, name: b.name }, 201);
    }
    const org = /^\/organizations\/(org_\w+)$/.exec(p);
    if (org && req.method === 'PUT') return send(res, { id: org[1], name: b.name });
    if (org && req.method === 'DELETE') {
      if (!orgs.delete(org[1]!)) return send(res, { message: 'Organization not found' }, 404);
      return res.writeHead(202, { 'content-type': 'text/plain' }).end('Accepted');
    }
    if (p === '/user_management/organization_memberships' && req.method === 'POST') {
      const m = {
        id: id('om'),
        user_id: b.user_id,
        organization_id: b.organization_id,
        status: 'active',
      };
      memberships.push(m);
      return send(res, m, 201);
    }
    if (p === '/user_management/organization_memberships')
      return list(res, u, 'memberships', () =>
        memberships.filter(
          (m) =>
            m.user_id === u.searchParams.get('user_id') &&
            orgs.has(m.organization_id) &&
            (!u.searchParams.has('organization_id') || m.organization_id === u.searchParams.get('organization_id')),
        ),
      );
    const om = /^\/user_management\/organization_memberships\/(om_\w+)$/.exec(p);
    if (om && req.method === 'DELETE') {
      const at = memberships.findIndex((m) => m.id === om[1]);
      if (at < 0) return send(res, { message: 'Organization membership not found' }, 404);
      memberships.splice(at, 1);
      return res.writeHead(202, { 'content-type': 'text/plain' }).end('Accepted');
    }
    if (p === '/user_management/invitations' && req.method === 'POST') {
      const i = {
        id: id('inv'),
        email: b.email,
        organization_id: b.organization_id,
        state: 'pending',
        created_at: new Date().toISOString(),
      };
      invitations.push(i);
      return send(res, i, 201);
    }
    if (p === '/user_management/invitations')
      return list(res, u, 'invitations', () => invitations.filter((i) => i.organization_id === u.searchParams.get('organization_id')));
    const inv = /^\/user_management\/invitations\/(inv_\w+)$/.exec(p);
    if (inv && req.method === 'GET') {
      const i = invitations.find((x) => x.id === inv[1]);
      return i ? send(res, i) : send(res, { message: 'Invitation not found' }, 404);
    }
    const revoke = /^\/user_management\/invitations\/(inv_\w+)\/revoke$/.exec(p);
    if (revoke) {
      const i = invitations.find((x) => x.id === revoke[1]);
      if (!i) return send(res, { message: 'Invitation not found' }, 404);
      i.state = 'revoked';
      return send(res, i);
    }
    const ss = /^\/user_management\/users\/(user_\w+)\/sessions$/.exec(p);
    if (ss) return list(res, u, 'sessions', () => sessions.filter((s) => s.user_id === ss[1]));
    if (p === '/user_management/sessions/revoke' && req.method === 'POST') {
      const s = sessions.find((x) => x.id === b.session_id);
      if (s) s.status = 'inactive';
      return send(res, {});
    }
    send(res, { message: `no route ${req.method} ${p}` }, 404);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
    orgs,
    memberships,
    invitations,
    sessions,
    calls,
    /** An organization WorkOS has, made outside the Hub's own routes (a test seeds its space itself). */
    org: () => {
      const o = id('org');
      orgs.add(o);
      return o;
    },
    /** A membership WorkOS made (an invitation accepted, or the dashboard). */
    join: (user: string, org: string, role?: string) => {
      const m: FakeMembership = {
        id: id('om'),
        user_id: user,
        organization_id: org,
        status: 'active',
        ...(role ? { role: { slug: role } } : {}),
      };
      memberships.push(m);
      return m;
    },
    /** A membership WorkOS removed outside the Hub (the dashboard, or SCIM). */
    drop: (user: string, org: string) => {
      const at = memberships.findIndex((m) => m.user_id === user && m.organization_id === org);
      if (at >= 0) memberships.splice(at, 1);
    },
    /** An invitation sent `at` (now unless given): newest first holds only while each is sent after the one before. */
    invite: (email: string, org: string, at = new Date()) => {
      const i = {
        id: id('inv'),
        email,
        organization_id: org,
        state: 'pending',
        created_at: at.toISOString(),
      };
      invitations.push(i);
      return i;
    },
    session: (user: string) => sessions.push({ id: id('session'), user_id: user, status: 'active' }),
    hold: (h: Hold) => {
      hold = h;
    },
    /** The order of a list that names none (WorkOS's is desc): a test changes it to show a read that relies on it. */
    order: (o: 'asc' | 'desc') => {
      order = o;
    },
    /** Every call answers this status (0: up again). */
    down: (status: number) => {
      down = status;
    },
    /** Calls `f` picks answer the status it gives (null: none refused): an outage of one kind of call. */
    refuse: (f: ((method: string, path: string) => number | void) | null) => {
      refuse = f;
    },
  };
}
