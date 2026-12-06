// A space: whose cloud storage the Hub counts (docs/decisions/hub.md#quota). Today each person has one, named by
// their id; an organization will be one too, named by its own id, its members sharing its quota, its seats and its
// content. A space is a Durable Object with its own SQLite: what it holds and the bytes that come to, kept as each
// holding comes and goes, so a quota check reads one row and never scans, and checking and taking room are one step.
//
//   holds(hash, size, n)   each content the space keeps, counted once however often it is used (n: by how many scopes)
//   refs(scope, hash)      what uses it: s:<snapshot>, r:<project> (a live-synced room's files now), v:<package hash>
//                          (a private package's version, or one waiting for review: its file as pkg:<hash>, and its
//                          media's chunks)
//   meta(k, v)             used: the bytes held; built: when the space was last rebuilt from D1; seats (for later)
//   sessions(token_hash)   a person's own space: the sessions they signed in with, so checking a token reads no D1;
//                          meta orgs: the organizations they belong to and their role in each (orgs.ts), so checking
//                          a token also says what they may act for
//   members(user, role)    an organization's space: who belongs (WorkOS keeps the memberships, the space their roles);
//                          meta org: its name, owner, seats and quota
//
// D1 stays the record of what each snapshot, room and package uses (who may read a chunk, what the sweep may delete).
// A space that was never built, and every space once a day, is rebuilt from it, so a step that reached D1 and not the
// space is put right.
import { type Env } from './base.ts';

export type Item = { hash: string; size: number };
type Row = Record<string, unknown>;

/** What the space needs of SQLite: a statement's rows, and a transaction (undone when fn throws). */
export interface Sql {
  all(q: string, ...a: unknown[]): Row[];
  tx<T>(fn: () => T): T;
}

export type Ask =
  | { op: 'used' }
  /** keep these for scope; refused (nothing kept) when the space would go over limit; dry: only say what it adds */
  | { op: 'link'; scope: string; items: Item[]; limit?: number | null; dry?: boolean }
  /** let these go (all the scope's when hashes is left out) */
  | { op: 'unlink'; scope: string; hashes?: string[] }
  /** make the scopes starting with prefix exactly these */
  | { op: 'replace'; prefix: string; scopes: Record<string, Item[]> }
  /** forget everything and hold exactly these */
  | { op: 'reset'; scopes: Record<string, Item[]> }
  /** a person's session: keep it (login), check it, or end it (logout); hash: the sha256 of its token */
  | { op: 'login' | 'session' | 'logout'; hash: string }
  /** an organization: make or change its profile (set), and read it with its members */
  | { op: 'org'; set?: Partial<OrgProfile> }
  /** an organization's member: their role, or null to let them go */
  | { op: 'member'; user: string; role: Role | null; membership?: string }
  /** an organization's members as WorkOS has them: new ones join as members, ones gone leave, roles stay */
  | { op: 'members'; list: { user: string; membership: string }[] }
  /** a person's organizations and their role in each (set: as just read from WorkOS) */
  | { op: 'orgs'; set?: Record<string, Role> };
export type Role = 'owner' | 'admin' | 'member';
export type OrgProfile = { name: string; owner: string; seats: number; quota: number | null; created: string };
export type Member = { user: string; role: Role; membership: string | null };
export type Answer = {
  used: number;
  ok?: boolean;
  adds?: number;
  rebuild?: true;
  org?: OrgProfile | null;
  members?: Member[];
  orgs?: Record<string, Role>;
  /** when orgs was last read from WorkOS */
  orgsAt?: string | null;
};

export class SpaceCore {
  private sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(`CREATE TABLE IF NOT EXISTS holds (hash TEXT PRIMARY KEY, size INTEGER NOT NULL, n INTEGER NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS refs (scope TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (scope, hash))`);
    sql.all(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v)`);
    sql.all(`CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, created_at TEXT NOT NULL, used_at TEXT NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS members (user TEXT PRIMARY KEY, role TEXT NOT NULL, membership TEXT)`);
  }

  private orgs(): Pick<Answer, 'orgs' | 'orgsAt'> {
    return { orgs: JSON.parse(String(this.meta('orgs') ?? '{}')) as Record<string, Role>, orgsAt: (this.meta('orgs_at') as string | undefined) ?? null };
  }

  private org(): Answer {
    const raw = this.meta('org');
    return {
      used: this.used(),
      org: raw ? (JSON.parse(String(raw)) as OrgProfile) : null,
      members: this.sql.all(`SELECT user, role, membership FROM members ORDER BY rowid`).map((r) => ({
        user: String(r.user),
        role: r.role as Role,
        membership: (r.membership as string | null) ?? null,
      })),
    };
  }

  private orgAnswer(a: Extract<Ask, { op: 'org' | 'member' | 'members' | 'orgs' }>): Answer {
    if (a.op === 'orgs') {
      if (a.set) this.sql.tx(() => (this.setMeta('orgs', JSON.stringify(a.set)), this.setMeta('orgs_at', new Date().toISOString())));
      return { used: this.used(), ...this.orgs() };
    }
    if (a.op === 'org') {
      if (a.set) {
        const had = this.org().org;
        this.setMeta('org', JSON.stringify({ ...had, ...a.set }));
      }
      return this.org();
    }
    if (a.op === 'member') {
      if (a.role === null) this.sql.all(`DELETE FROM members WHERE user = ?`, a.user);
      else
        this.sql.all(
          `INSERT INTO members (user, role, membership) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET role = excluded.role, membership = coalesce(excluded.membership, membership)`,
          a.user,
          a.role,
          a.membership ?? null,
        );
      return this.org();
    }
    this.sql.tx(() => {
      const now = new Set(a.list.map((m) => m.user));
      for (const m of this.org().members ?? []) if (!now.has(m.user) && m.role !== 'owner') this.sql.all(`DELETE FROM members WHERE user = ?`, m.user);
      for (const m of a.list)
        this.sql.all(
          `INSERT INTO members (user, role, membership) VALUES (?, 'member', ?) ON CONFLICT (user) DO UPDATE SET membership = excluded.membership`,
          m.user,
          m.membership,
        );
    });
    return this.org();
  }

  private session(op: 'login' | 'session' | 'logout', hash: string): Answer {
    const t = new Date().toISOString();
    if (op === 'login') this.sql.all(`INSERT INTO sessions (token_hash, created_at, used_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, hash, t, t);
    if (op === 'logout') this.sql.all(`DELETE FROM sessions WHERE token_hash = ?`, hash);
    if (op !== 'session') return { used: this.used(), ok: true };
    const had = this.sql.all(`SELECT used_at FROM sessions WHERE token_hash = ?`, hash)[0];
    // when it was last used, to the day: enough to tell a live session from a forgotten one, written once a day
    if (had && String(had.used_at).slice(0, 10) !== t.slice(0, 10)) this.sql.all(`UPDATE sessions SET used_at = ? WHERE token_hash = ?`, t, hash);
    return { used: this.used(), ok: !!had, ...(had ? this.orgs() : {}) };
  }

  private meta(k: string): unknown {
    return this.sql.all(`SELECT v FROM meta WHERE k = ?`, k)[0]?.v;
  }
  private setMeta(k: string, v: unknown) {
    this.sql.all(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, k, v);
  }
  used(): number {
    return Number(this.meta('used') ?? 0);
  }

  answer(a: Ask): Answer {
    if (a.op === 'login' || a.op === 'session' || a.op === 'logout') return this.session(a.op, a.hash);
    if (a.op === 'org' || a.op === 'member' || a.op === 'members' || a.op === 'orgs') return this.orgAnswer(a);
    if (a.op === 'reset') return this.reset(a.scopes);
    if (this.meta('built') === undefined) return { used: 0, rebuild: true };
    if (a.op === 'used') return { used: this.used() };
    if (a.op === 'link') return this.link(a.scope, a.items, a.limit ?? null, !!a.dry);
    if (a.op === 'unlink') return this.sql.tx(() => (this.unlink(a.scope, a.hashes), { used: this.used() }));
    if (a.op === 'replace') return this.replace(a.prefix, a.scopes);
    throw new Error(`a space does not answer ${a.op}`);
  }

  private link(scope: string, items: Item[], limit: number | null, dry: boolean): Answer {
    // what the space does not hold yet; a space answers one ask at a time, so nothing comes between this and keeping it
    const fresh = new Map(items.filter((i) => !this.sql.all(`SELECT 1 FROM holds WHERE hash = ?`, i.hash).length).map((i) => [i.hash, i.size]));
    const adds = [...fresh.values()].reduce((n, s) => n + s, 0);
    const used = this.used();
    if (adds && limit !== null && used + adds > limit) return { used, ok: false, adds };
    if (!dry) this.sql.tx(() => this.add(scope, items));
    return { used: this.used(), ok: true, adds };
  }

  private add(scope: string, items: Item[]) {
    let used = this.used();
    for (const i of items) {
      if (this.sql.all(`SELECT 1 FROM refs WHERE scope = ? AND hash = ?`, scope, i.hash).length) continue;
      this.sql.all(`INSERT INTO refs (scope, hash) VALUES (?, ?)`, scope, i.hash);
      const had = this.sql.all(`SELECT n FROM holds WHERE hash = ?`, i.hash)[0];
      if (had) this.sql.all(`UPDATE holds SET n = n + 1 WHERE hash = ?`, i.hash);
      else {
        this.sql.all(`INSERT INTO holds (hash, size, n) VALUES (?, ?, 1)`, i.hash, i.size);
        used += i.size;
      }
    }
    this.setMeta('used', used);
  }

  private unlink(scope: string, hashes?: string[]) {
    const gone = hashes ?? this.sql.all(`SELECT hash FROM refs WHERE scope = ?`, scope).map((r) => String(r.hash));
    let used = this.used();
    for (const h of gone) {
      if (!this.sql.all(`SELECT 1 FROM refs WHERE scope = ? AND hash = ?`, scope, h).length) continue;
      this.sql.all(`DELETE FROM refs WHERE scope = ? AND hash = ?`, scope, h);
      const had = this.sql.all(`SELECT n, size FROM holds WHERE hash = ?`, h)[0]!;
      if (Number(had.n) > 1) this.sql.all(`UPDATE holds SET n = n - 1 WHERE hash = ?`, h);
      else {
        this.sql.all(`DELETE FROM holds WHERE hash = ?`, h);
        used -= Number(had.size);
      }
    }
    this.setMeta('used', used);
  }

  private replace(prefix: string, scopes: Record<string, Item[]>): Answer {
    return this.sql.tx(() => {
      const had = this.sql.all(`SELECT DISTINCT scope FROM refs WHERE substr(scope, 1, ?) = ?`, prefix.length, prefix).map((r) => String(r.scope));
      for (const s of had) if (!(s in scopes)) this.unlink(s);
      for (const [s, items] of Object.entries(scopes)) this.add(s, items);
      return { used: this.used() };
    });
  }

  private reset(scopes: Record<string, Item[]>): Answer {
    return this.sql.tx(() => {
      this.sql.all(`DELETE FROM refs`);
      this.sql.all(`DELETE FROM holds`);
      this.setMeta('used', 0);
      for (const [s, items] of Object.entries(scopes)) this.add(s, items);
      this.setMeta('built', new Date().toISOString());
      return { used: this.used() };
    });
  }
}

// What a Durable Object is given, as far as the space uses it (Cloudflare's own types are not a dependency here).
type DOState = {
  storage: { sql: { exec(q: string, ...a: unknown[]): { toArray(): Row[] } }; transactionSync<T>(fn: () => T): T };
};

/** The space as Cloudflare runs it: SpaceCore over the object's own SQLite, asked over fetch (POST an Ask). */
export class Space {
  private core: SpaceCore;
  constructor(state: DOState) {
    const s = state.storage;
    this.core = new SpaceCore({ all: (q, ...a) => s.sql.exec(q, ...a).toArray(), tx: (fn) => s.transactionSync(fn) });
  }
  async fetch(req: Request): Promise<Response> {
    return Response.json(this.core.answer((await req.json()) as Ask));
  }
}

/** The bytes of these chunks the Hub has, by hash. */
export async function chunkSizes(env: Env, hashes: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < hashes.length; i += 90) {
    const part = hashes.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT hash, size FROM chunks WHERE hash IN (${part.map(() => '?').join(',')})`)
      .bind(...part)
      .all<{ hash: string; size: number }>();
    for (const r of results) out.set(r.hash, r.size);
  }
  return out;
}

const group = (rows: { scope: string; hash: string; size: number }[], into: Record<string, Item[]> = {}) => {
  for (const r of rows) (into[r.scope] ??= []).push({ hash: r.hash, size: Number(r.size) });
  return into;
};

/** The scopes of a space's packages as D1 has them: each private version, or one waiting for review. */
async function packageScopes(env: Env, owner: string): Promise<Record<string, Item[]>> {
  const counted = `SELECT v.hash, max(v.size) AS size FROM versions v JOIN packages k ON k.name = v.name
    WHERE k.owner = ? AND (k.visibility = 'private' OR v.state = 'pending') GROUP BY v.hash`;
  const files = await env.DB.prepare(`SELECT 'v:' || hash AS scope, 'pkg:' || hash AS hash, size FROM (${counted})`)
    .bind(owner)
    .all<{ scope: string; hash: string; size: number }>();
  const pieces = await env.DB.prepare(
    `SELECT 'v:' || pc.package AS scope, pc.hash, c.size FROM package_chunks pc JOIN chunks c ON c.hash = pc.hash WHERE pc.package IN (SELECT hash FROM (${counted}))`,
  )
    .bind(owner)
    .all<{ scope: string; hash: string; size: number }>();
  return group(pieces.results, group(files.results));
}

/** Everything a space holds, as D1 has it. */
async function scopesOf(env: Env, owner: string): Promise<Record<string, Item[]>> {
  const snaps = await env.DB.prepare(
    `SELECT 's:' || sc.snapshot AS scope, sc.hash, c.size FROM snapshot_chunks sc JOIN snapshots s ON s.id = sc.snapshot
     JOIN projects p ON p.id = s.project JOIN chunks c ON c.hash = sc.hash WHERE p.owner = ?`,
  )
    .bind(owner)
    .all<{ scope: string; hash: string; size: number }>();
  const rooms = await env.DB.prepare(
    `SELECT 'r:' || rc.project AS scope, rc.hash, c.size FROM room_chunks rc JOIN projects p ON p.id = rc.project
     JOIN chunks c ON c.hash = rc.hash WHERE p.owner = ? AND rc.deleted_at IS NULL`,
  )
    .bind(owner)
    .all<{ scope: string; hash: string; size: number }>();
  return { ...group(snaps.results, group(rooms.results)), ...(await packageScopes(env, owner)) };
}

/** Sends one ask to the space of `owner`, as it is. */
async function send(env: Env, owner: string, a: Ask): Promise<Answer> {
  const spaces = env.SPACES;
  if (!spaces) throw new Error('this Hub has no SPACES binding');
  const stub = spaces.get(spaces.idFromName(owner));
  return (await (await stub.fetch(new Request('https://space/', { method: 'POST', body: JSON.stringify(a) }))).json()) as Answer;
}

/** Keeps, checks or ends a person's session in their own space; a session checked says their organizations too. */
export const session = (env: Env, user: string, op: 'login' | 'session' | 'logout', hash: string) => send(env, user, { op, hash });

/** Asks a space about its organization, or a person's space about their organizations (orgs.ts). */
export const orgAsk = (env: Env, space: string, a: Extract<Ask, { op: 'org' | 'member' | 'members' | 'orgs' }>) => send(env, space, a);

/** Asks the space of `owner` (a person's id, later an organization's); one never built is built from D1 first. */
async function ask(env: Env, owner: string, a: Ask): Promise<Answer> {
  const r = await send(env, owner, a);
  if (!r.rebuild) return r;
  await send(env, owner, { op: 'reset', scopes: await scopesOf(env, owner) });
  return send(env, owner, a);
}

/** The bytes a space keeps. */
export const spaceUsed = async (env: Env, owner: string) => (await ask(env, owner, { op: 'used' })).used;

/** Keeps items for scope in owner's space unless it would go over limit (null: no limit); dry only answers. */
export const link = (env: Env, owner: string, scope: string, items: Item[], limit: number | null = null, dry = false) =>
  ask(env, owner, { op: 'link', scope, items, limit, dry }) as Promise<Answer & { ok: boolean; adds: number }>;

/** Lets a scope go (or only these hashes of it). */
export const unlink = (env: Env, owner: string, scope: string, hashes?: string[]) => ask(env, owner, { op: 'unlink', scope, hashes });

/** Brings a space's packages in line with D1 after any of them was published, changed visibility, decided or deleted. */
export async function syncPackages(env: Env, owner: string | null | undefined) {
  if (owner) await ask(env, owner, { op: 'replace', prefix: 'v:', scopes: await packageScopes(env, owner) });
}

/** A live-synced room's files point at new chunks (added) or stopped pointing at some (gone): D1 keeps them under the
 * project (gone ones marked, kept 30 days outside the quota), the owner's space counts the ones in use. */
export async function keepRoomBytes(env: Env, project: string, added: string[], gone: string[]) {
  const t = new Date().toISOString();
  const stmts = [
    ...added.map((h) =>
      env.DB.prepare(
        `INSERT INTO room_chunks (project, hash, deleted_at) VALUES (?, ?, NULL) ON CONFLICT (project, hash) DO UPDATE SET deleted_at = NULL`,
      ).bind(project, h),
    ),
    ...gone.map((h) => env.DB.prepare(`UPDATE room_chunks SET deleted_at = ? WHERE project = ? AND hash = ?`).bind(t, project, h)),
  ];
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  const p = await env.DB.prepare(`SELECT owner FROM projects WHERE id = ?`).bind(project).first<{ owner: string }>();
  if (!p || !env.SPACES) return;
  if (added.length) {
    const sizes = await chunkSizes(env, added);
    await link(
      env,
      p.owner,
      `r:${project}`,
      added.filter((h) => sizes.has(h)).map((h) => ({ hash: h, size: sizes.get(h)! })),
    );
  }
  if (gone.length) await unlink(env, p.owner, `r:${project}`, gone);
}

/** Rebuilds every space from D1 (the daily cron): what a step that reached D1 and not its space left wrong is put right. */
export async function reconcile(env: Env) {
  const { results } = await env.DB.prepare(`SELECT DISTINCT owner FROM projects UNION SELECT DISTINCT owner FROM packages WHERE owner IS NOT NULL`).all<{
    owner: string;
  }>();
  for (const r of results) await ask(env, r.owner, { op: 'reset', scopes: await scopesOf(env, r.owner) });
}
