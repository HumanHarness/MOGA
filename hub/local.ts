// MOGA Hub on this computer: the Worker (worker.ts) served by Node over node:sqlite (D1's dialect) and a bucket in
// memory. Tests use it, and so does `pnpm hub:local` to try the online library without Cloudflare.
import fs from 'node:fs';
import http from 'node:http';
import * as esbuild from 'esbuild';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker, { type D1, type Env } from './worker.ts';
import { dataKeys, ledgerKeys, sealedR2, type RawR2 } from './at-rest.ts';
import { SpaceCore, SpaceHost, type Ask, type Sql } from './space.ts';
import { TallyCore, type TallyAsk } from './tally.ts';
import { LedgerCore, LedgerHost, ledgerAsk, type LedgerAsk } from './ledger.ts';
import { memoryStore, ShareCore, type ShareAsk } from './room-share.ts';
import { MetaCore, type MetaAsk } from './room-meta.ts';
import { RoomCore } from './room.ts';
import { applyFor, type Applying } from './room-apply.ts';
import type { Files } from '../core/sync-patch.ts';

const MIGRATIONS = path.join(import.meta.dirname, 'migrations');

/** D1 in SQLite, every migration applied; before: run on the database before each migration (a test that fills it as a
 * Hub of an older shape held it, then sees the migrations after carry it over). */
export function d1(file = ':memory:', before?: (db: DatabaseSync, migration: string) => void): D1 {
  const db = new DatabaseSync(file);
  for (const m of fs.readdirSync(MIGRATIONS).sort()) {
    before?.(db, m);
    db.exec(fs.readFileSync(path.join(MIGRATIONS, m), 'utf8'));
  }
  const stmt = (sql: string, args: unknown[] = []): any => ({
    bind: (...v: unknown[]) => stmt(sql, v),
    first: async () => (db.prepare(sql).get(...(args as never[])) as object | undefined) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    run: async () => db.prepare(sql).run(...(args as never[])),
    now: () => db.prepare(sql).run(...(args as never[])),
  });
  // all of a batch or none of it, as D1 does, with nothing else run in between
  const batch = async (all: any[]) => {
    db.exec('BEGIN');
    try {
      const done = all.map((s) => s.now());
      db.exec('COMMIT');
      return done;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return { prepare: (sql) => stmt(sql), batch };
}

export function r2(): RawR2 & { keys: () => string[]; raw: (k: string) => Uint8Array | undefined } {
  const m = new Map<string, Uint8Array>();
  const meta = new Map<string, Record<string, string> | undefined>();
  return {
    get: async (k, o) => {
      const b = m.get(k);
      if (!b) return null;
      const part = o?.range ? b.slice(o.range.offset, o.range.length === undefined ? undefined : o.range.offset + o.range.length) : b.slice();
      return { arrayBuffer: async () => part.slice().buffer, size: b.length, customMetadata: meta.get(k) };
    },
    head: async (k) => (m.has(k) ? { size: m.get(k)!.length } : null),
    put: async (k, v, o) => void (m.set(k, new Uint8Array(v)), meta.set(k, o?.customMetadata)),
    delete: async (k) => void (Array.isArray(k) ? k : [k]).forEach((x) => (m.delete(x), meta.delete(x))),
    list: async (o) => {
      const all = [...m.keys()].filter((k) => k.startsWith(o.prefix ?? '')).sort();
      const from = o.cursor ? all.indexOf(o.cursor) : 0;
      const page = all.slice(from, from + (o.limit ?? 1000));
      const next = all[from + page.length];
      return { objects: page.map((key) => ({ key, customMetadata: meta.get(key) })), truncated: !!next, cursor: next };
    },
    keys: () => [...m.keys()],
    raw: (k) => m.get(k),
  };
}

/** SQLite in memory, as a Durable Object's own storage. */
export function memorySql(): Sql {
  const db = new DatabaseSync(':memory:');
  return {
    all: (q, ...a) => db.prepare(q).all(...(a as never[])) as Record<string, unknown>[],
    tx: (fn) => {
      db.exec('BEGIN');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

/** Durable Objects in this process: one object per name, made by `make`, answering `answer`. */
function objects<T>(make: (name: string) => T, answer: (o: T, body: any, req: Request) => Promise<unknown> | unknown) {
  const all = new Map<string, T>();
  return {
    all,
    idFromName: (name: string) => name as unknown,
    get: (id: unknown) => ({
      fetch: async (req: Request) => {
        const name = String(id);
        if (!all.has(name)) all.set(name, make(name));
        return Response.json(await answer(all.get(name)!, await req.json(), req));
      },
    }),
  };
}

/** The spaces as Durable Objects would keep them: one SQLite database in memory per space, moving env's counts of
 * who holds each chunk (none without env.DB). */
export const spaces = (env: Partial<Env> = {}) => {
  if (env.DB) env.LEDGERS ??= ledgers(env as Env);
  return objects(
    () => new SpaceHost(new SpaceCore(memorySql()), env as Env),
    // no alarms here: what a space owes D1's audit trail goes at once, so a test reads it
    async (s, a: Ask, req) => {
      const r = await s.handle(a, req.headers.get('x-space') ?? undefined);
      if (a.op === 'audit_add') await s.sendOwed();
      return r;
    },
  );
};

/** The chunk ledger's shards (ledger.ts), each over SQLite in memory, taking D1's legacy_chunks rows as on Cloudflare. */
export const ledgers = (env: Env) =>
  objects(
    (name) => new LedgerHost(new LedgerCore(memorySql()), name, (shard, a) => ledgerAsk(env, shard, a), env),
    (l, a: LedgerAsk) => l.answer(a),
  );

/** The tallies, each writing to D1 as soon as it counts (no alarms here), so a test reads the counts at once. */
export const tallies = (env: Env) =>
  objects(
    () => new TallyCore(memorySql()),
    async (t, a: TallyAsk) => {
      const r = a.op === 'fan' ? t.fan(a) : { counted: await t.count(a) };
      await t.flush(env);
      return r;
    },
  );

/** The rooms, as far as a Hub on Node keeps them: each project's record (room-meta.ts, moved between env's spaces), its
 * public link and its counts (room-share.ts), and what a link reads of a live-synced project (`view`: what a test says
 * a room holds; otherwise what the Hub's own edits made it, POST /apply, kept in memory with no copy connected). A
 * room's id is its project's id. */
export const rooms = (view: (name: string) => unknown = () => null, env?: Env) => {
  const all = new Map<string, { store: ReturnType<typeof memoryStore>; share: ShareCore; meta: MetaCore; core: RoomCore }>();
  const turns = new Map<string, Promise<unknown>>();
  const room = (name: string) => {
    if (!all.has(name)) {
      const store = memoryStore();
      const meta = new MetaCore(store, env);
      let kept = { rev: 0, owner: null as string | null, files: {} as Files };
      const core = new RoomCore({
        load: async () => structuredClone(kept),
        save: async (rev, owner, files) => {
          kept = { rev, owner, files: { ...kept.files, ...files } };
          for (const [k, v] of Object.entries(files)) if (v === undefined) delete kept.files[k];
        },
        since: async () => null,
        ownerOf: async () => ((m) => (m?.life === 'live' ? m.owner : false))(await meta.get()),
      });
      all.set(name, { store, share: new ShareCore(store), meta, core });
    }
    return all.get(name)!;
  };
  return {
    all,
    idFromName: (name: string) => name as unknown,
    idFromString: (id: string) => id as unknown,
    get: (id: unknown) => ({
      fetch: async (req: Request) => {
        const name = String(id);
        const at = new URL(req.url).pathname;
        if (at === '/view') return Response.json(view(name) ?? { ...(await room(name).core.view()), at: null });
        if (at !== '/purge' && at !== '/share' && at !== '/meta' && at !== '/apply')
          return Response.json({ error: 'live sync is not available on this Hub' }, { status: 503 });
        const r = room(name);
        const a = at === '/purge' ? null : await req.json();
        // one ask at a time per room, as a Durable Object answers them
        const run = (turns.get(name) ?? Promise.resolve()).then(async () => {
          if (at === '/meta') return r.meta.answer(a as MetaAsk, r.core);
          if (at === '/apply') {
            const m = await r.meta.get();
            // no copy has a socket to this Hub's rooms (live sync is not available on it): no device is here, as Room.apply's
            // predicate says of a room with no sockets
            return m?.life === 'live' ? (await applyFor(r.core, a as Applying, () => false)).said : { error: 'this cloud project was deleted' };
          }
          if (at === '/share') {
            const out = (await r.share.answer(a as ShareAsk, name)) as { share?: unknown };
            return (a as ShareAsk).op === 'check' && out.share ? { ...out, meta: await r.meta.get() } : out;
          }
          // emptied, all but the project's record and saves (Room.purge)
          for (const k of r.store.all.keys()) if (k !== 'meta' && k !== 'name' && k !== 'snaps') r.store.all.delete(k);
          return { closed: 0 };
        });
        turns.set(
          name,
          run.catch(() => {}),
        );
        return Response.json(await run);
      },
    }),
  };
};

/** Serves the Worker on 127.0.0.1 (port 0 picks a free one); `pending` holds its waitUntil work. */
export async function serve(env: Env, port = 0) {
  env.SPACES ??= spaces(env);
  env.TALLIES ??= tallies(env);
  env.LEDGERS ??= ledgers(env);
  env.ROOMS ??= rooms(undefined, env);
  const pending: Promise<unknown>[] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    try {
      for await (const c of req) chunks.push(c as Buffer);
    } catch {
      // the client went while sending its body (a save cancelled half way through a chunk): no one to answer, and
      // thrown here it would end the process this Hub shares with its client
      return void res.destroy();
    }
    // the client's address, as Cloudflare hands it over (a download counts once per IP a day); a test may name another
    const headers = { 'cf-connecting-ip': req.socket.remoteAddress ?? 'local', ...(req.headers as Record<string, string>) };
    const r = await worker.fetch(
      new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks),
      }),
      { BUILD: esbuild, ...env, BLOBS: sealedR2(env.BLOBS, dataKeys(env), ledgerKeys(env)) },
      { waitUntil: (p) => void pending.push(p) },
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  // MOGA and this Hub often share one process (tests): work that holds it (rendering a cover, encoding a thumbnail) can
  // delay Node's 5-second idle close until a request is already on the socket, which then resets; a minute avoids it
  server.keepAliveTimeout = 60_000;
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  return { server, pending, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
}

/** A stand-in for WorkOS's device flow that confirms every code on the second ask, as `who`: sign-in without a browser
 * (and a browser's code, `code-…` with a verifier, at once),
 * for `pnpm hub:local --sign-in-as <name>` and tests. */
export async function fakeWorkos(who: { id: string; email: string; first_name: string; last_name?: string; profile_picture_url?: string }) {
  const asked = new Map<string, number>();
  let n = 0;
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const b = JSON.parse(body || '{}') as { device_code?: string; grant_type?: string; code?: string; code_verifier?: string };
    // the sign-in page a browser is sent to: signed in at once, back to where it came from with a code
    if (req.url?.startsWith('/user_management/authorize?')) {
      const q = new URL(req.url, 'http://workos').searchParams;
      const back = new URL(q.get('redirect_uri')!);
      back.searchParams.set('code', `code-${++n}`);
      if (q.get('state')) back.searchParams.set('state', q.get('state')!);
      return res.writeHead(302, { location: back.href }).end();
    }
    res.setHeader('content-type', 'application/json');
    if (req.url === '/user_management/authorize/device') {
      const code = `dev-${++n}`;
      return res.end(
        JSON.stringify({
          device_code: code,
          user_code: `MOGA-${String(1000 + n).slice(-4)}`,
          verification_uri: 'https://example.com/activate',
          verification_uri_complete: `https://example.com/activate?code=${code}`,
          interval: 1,
          expires_in: 300,
        }),
      );
    }
    // a browser's sign-in (authorization code with PKCE): the code is good once, with a verifier
    if (b.grant_type === 'authorization_code') {
      if (!b.code?.startsWith('code-') || !b.code_verifier || asked.has(b.code))
        return res.writeHead(400).end(JSON.stringify({ error: 'invalid_grant', error_description: 'the code is not valid' }));
      asked.set(b.code, 1);
      return res.end(JSON.stringify({ user: who, access_token: 'x', refresh_token: 'y' }));
    }
    const k = (asked.get(b.device_code ?? '') ?? 0) + 1;
    asked.set(b.device_code ?? '', k);
    if (k < 2) return res.writeHead(400).end(JSON.stringify({ error: 'authorization_pending' }));
    res.end(JSON.stringify({ user: who, access_token: 'x', refresh_token: 'y' }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
}
