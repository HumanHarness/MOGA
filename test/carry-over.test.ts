// What a Hub kept in D1 before rooms and spaces kept it (hub/legacy.ts, docs/decisions/hub.md#carry-over): a D1 filled
// as production held it before migration 0025, then migrated, is carried over the first time each room and space is
// asked, and by POST /v1/admin/carry-over for the rest. The old project lists, opens, saves again and keeps its saves; its
// old public link opens at its old URL, counts on from its old views and serves its chunks; favorites, curve presets,
// profile and storage setting come with the person; the sweep never takes a chunk a project not yet carried uses.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { seedSession } from '../hub/people.ts';
import { MetaCore } from '../hub/room-meta.ts';
import { carryAll } from '../hub/carry-over.ts';
import { chunkRow, claimChunk, landChunk } from '../hub/ledger.ts';
import { sweep } from '../hub/projects.ts';
import { personalAsk } from '../hub/space.ts';
import { tokenOf } from '../ops/cloud-share.ts';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-02T00:00:00.000Z';
const hex = (s: string) => createHash('sha256').update(s).digest('hex');
const c1 = `sha256-${hex('one')}`;
const c2 = `sha256-${hex('two')}`;
const OLD = 'sh_abcdefghijklmnopqrstuv';
const P1 = 'pjaaaaaaaaaaaaaaaaaaaa';
const P2 = 'pjbbbbbbbbbbbbbbbbbbbb';

/** Production's D1 as it was before 0025: projects, saves, a public link, favorites, presets, people. */
const env: Env = {
  DB: d1(':memory:', (db, m) => {
    if (m !== '0025_shares_in_rooms.sql') return;
    const run = (q: string, ...a: unknown[]) => db.prepare(q).run(...(a as never[]));
    run(
      `INSERT INTO users (id, name, avatar, email, created_at, updated_at, quota) VALUES ('user_ana', 'Ana Chosen', NULL, 'ana@example.com', ?, ?, 9000000000)`,
      T0,
      T0,
    );
    run(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES ('user_bo', 'Bo', 'bo@example.com', ?, ?)`, T0, T0);
    run(
      `INSERT INTO packages (name, kind, tag, created_at, updated_at, owner, favorites) VALUES ('@ana/spark', 'component', 'x-spark', ?, ?, 'user_ana', 1)`,
      T0,
      T0,
    );
    run(`INSERT INTO favorites (user_id, name, title, created_at) VALUES ('user_bo', '@ana/spark', 'Spark', ?)`, T0);
    run(`INSERT INTO curve_presets (user_id, id, name, ease, updated) VALUES ('user_bo', 'cp1', 'Soft', '[0.2,0,0.2,1]', 5)`);
    run(`INSERT INTO chunks (hash, size, created_at, spaces) VALUES (?, 10, ?, 0), (?, 20, ?, 0)`, c1, T0, c2, T0);
    run(
      `INSERT INTO projects (id, owner, name, latest, size, created_at, updated_at) VALUES (?, 'user_ana', 'Old film', 'snbbbbbbbbbbbbbbbbbbbb', 30, ?, ?), (?, 'user_ana', 'Other', NULL, 0, ?, ?)`,
      P1,
      T0,
      T1,
      P2,
      T0,
      T0,
    );
    run(
      `INSERT INTO snapshots (id, project, size, files, created_at) VALUES ('snaaaaaaaaaaaaaaaaaaaa', ?, 10, 1, ?), ('snbbbbbbbbbbbbbbbbbbbb', ?, 30, 2, ?)`,
      P1,
      T0,
      P1,
      T1,
    );
    // a space never built since 0014 counts none of these: D1's rows say which chunks each save uses
    run(
      `INSERT INTO snapshot_chunks (snapshot, hash) VALUES ('snaaaaaaaaaaaaaaaaaaaa', ?), ('snbbbbbbbbbbbbbbbbbbbb', ?), ('snbbbbbbbbbbbbbbbbbbbb', ?)`,
      c1,
      c1,
      c2,
    );
    run(
      `INSERT INTO shares (token, project, created_by, allow_copy, include, views, created_at, updated_at) VALUES (?, ?, 'user_ana', 1, 'chats,bogus', 7, ?, ?)`,
      OLD,
      P1,
      T0,
      T0,
    );
  }),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
};
const manifest = {
  format: 1,
  name: 'Old film',
  files: { 'moga.json': { size: 10, sha256: c1, chunks: [c1] }, 'b.bin': { size: 20, sha256: c2, chunks: [c2] } },
};
await env.BLOBS!.put('snapshots/snbbbbbbbbbbbbbbbbbbbb.json', new TextEncoder().encode(JSON.stringify(manifest)));
await env.BLOBS!.put(`chunks/${c1.slice(7)}`, new TextEncoder().encode('0123456789'));
await env.BLOBS!.put(`chunks/${c2.slice(7)}`, new TextEncoder().encode('01234567890123456789'));
const { server, url, pending } = await serve(env);
after(() => server.close());

const call = async (path: string, token: string | null, init: { method?: string; body?: unknown } = {}) => {
  const r = await fetch(`${url}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await r.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: r.status, body };
};
const ANA = `mh_user_ana.${'0'.repeat(64)}`;
const BO = `mh_user_bo.${'1'.repeat(64)}`;
await seedSession(env, 'user_ana', ANA);
await seedSession(env, 'user_bo', BO);
const row = (q: string, ...a: unknown[]) =>
  env
    .DB!.prepare(q)
    .bind(...a)
    .first<any>();

test('the migrations keep what D1 held before for the rooms and spaces to take, and the old link its index', async () => {
  assert.equal((await row(`SELECT count(*) AS n FROM legacy_projects`)).n, 2);
  assert.deepEqual({ ...(await row(`SELECT project FROM legacy_links WHERE token = ?`, OLD)) }, { project: P1 });
  assert.equal((await row(`SELECT email FROM legacy_people WHERE id = 'user_bo'`)).email, 'bo@example.com');
});

test('an old project lists, opens with its saves, and its old link opens at its old URL and counts on', async () => {
  const mine = await call('/v1/me/projects', ANA);
  assert.equal(mine.status, 200);
  // one never saved is not listed (made, not yet saved), though its room has its record
  assert.deepEqual(
    mine.body.projects.map((p: any) => [p.id, p.name, p.latest]),
    [[P1, 'Old film', 'snbbbbbbbbbbbbbbbbbbbb']],
  );
  assert.equal((await call(`/v1/projects/${P2}`, ANA)).body.name, 'Other');
  const p = await call(`/v1/projects/${P1}`, ANA);
  assert.equal(p.status, 200);
  assert.deepEqual(
    p.body.snapshots.map((s: any) => s.id),
    ['snbbbbbbbbbbbbbbbbbbbb', 'snaaaaaaaaaaaaaaaaaaaa'],
  );
  assert.equal((await call(`/v1/projects/${P1}/snapshots/snbbbbbbbbbbbbbbbbbbbb`, ANA)).body.name, 'Old film');
  // its line in the list is the one its room keeps (a list read after takes nothing twice)
  assert.equal((await call('/v1/me/projects', ANA)).body.projects.length, 1);
  // taken, D1 keeps nothing of the project but its old link's index
  assert.equal((await row(`SELECT count(*) AS n FROM legacy_snapshots`)).n, 0);
  assert.ok(await row(`SELECT 1 FROM legacy_links WHERE token = ?`, OLD));
  // the space holds the saves' chunks now
  assert.equal((await chunkRow(env, c2))?.spaces, 1);

  // the CLI reads the old URL's token as it reads a new one
  assert.equal(tokenOf(`https://app.trymoga.app/s/${OLD}`), OLD);
  const open = await call(`/v1/shares/${OLD}`, null);
  assert.equal(open.status, 200, JSON.stringify(open.body));
  assert.equal(open.body.name, 'Old film');
  const chunk = await fetch(`${url}/v1/chunks/${c2}?share=${OLD}`);
  assert.equal(chunk.status, 200);
  await Promise.all(pending);
  const own = await call(`/v1/projects/${P1}/share`, ANA);
  assert.equal(own.body.shared, true);
  assert.deepEqual(own.body.include, ['chats']);
  assert.equal(own.body.views, 8, 'its seven opens before, and this one');
  // the same link in the new shape opens too: one secret
  assert.equal((await call(`/v1/shares/${own.body.token}`, null)).status, 200);
});

test('an old project saves again in its room, and its old link stops when its owner stops it', async () => {
  const saved = await call(`/v1/projects/${P1}/snapshots`, ANA, { body: { manifest, base: 'snbbbbbbbbbbbbbbbbbbbb' } });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal((await call(`/v1/projects/${P1}`, ANA)).body.snapshots.length, 3);
  assert.equal((await call(`/v1/projects/${P1}/share`, ANA, { method: 'DELETE' })).status, 200);
  assert.equal((await call(`/v1/shares/${OLD}`, null)).status, 404);
});

test("a person's favorites, presets, profile and storage setting come with them; the package counts them", async () => {
  const favs = await call('/v1/me/favorites', BO);
  assert.deepEqual(
    favs.body.favorites.map((f: any) => f.name),
    ['@ana/spark'],
  );
  const presets = await call('/v1/me/curve-presets', BO);
  assert.deepEqual(
    presets.body.presets.map((p: any) => p.name),
    ['Soft'],
  );
  await Promise.all(pending);
  assert.equal((await row(`SELECT favorites FROM packages WHERE name = '@ana/spark'`)).favorites, 1);
  const me = await call('/v1/me', ANA);
  assert.equal(me.body.name, 'Ana Chosen');
  assert.equal((await personalAsk(env, 'user_ana', { op: 'quota' })).quota, 9000000000);
  assert.equal((await row(`SELECT count(*) AS n FROM legacy_favorites`)).n, 0);
});

test('the admin carry-over takes what nobody asked for yet, and asks again change nothing', async () => {
  const db = env.DB!;
  await db
    .prepare(
      `INSERT INTO legacy_projects (id, owner, name, latest, created_at, updated_at) VALUES ('pjcccccccccccccccccccc', 'user_bo', 'Late', 'snllllllllllllllllllll', ?, ?)`,
    )
    .bind(T0, T0)
    .run();
  await db
    .prepare(`INSERT INTO legacy_snapshots (id, project, size, files, created_at) VALUES ('snllllllllllllllllllll', 'pjcccccccccccccccccccc', 1, 1, ?)`)
    .bind(T0)
    .run();
  await db.prepare(`INSERT INTO legacy_people (id, name, email, quota) VALUES ('user_cy', 'Cy', 'cy@example.com', NULL)`).run();
  assert.equal((await call('/v1/admin/carry-over', BO, { method: 'POST' })).status, 403);
  const r = await fetch(`${url}/v1/admin/carry-over`, { method: 'POST', headers: { authorization: 'Bearer secret' } });
  assert.deepEqual(await r.json(), { projects: 1, people: 1, left: { projects: 0, people: 0 } });
  assert.deepEqual((await carryAll(env)).left, { projects: 0, people: 0 });
  assert.deepEqual(
    (await call('/v1/me/projects', BO)).body.projects.map((p: any) => p.name),
    ['Late'],
  );
});

test('a room cut off half way through taking its project takes it again whole, once; one with a record never does', async () => {
  const db = env.DB!;
  const P = 'pjdddddddddddddddddddd';
  await db
    .prepare(`INSERT INTO legacy_projects (id, owner, name, latest, created_at, updated_at) VALUES (?, 'user_ana', 'Cut', 'sncccccccccccccccccccc', ?, ?)`)
    .bind(P, T0, T0)
    .run();
  await db.prepare(`INSERT INTO legacy_snapshots (id, project, size, files, created_at) VALUES ('sncccccccccccccccccccc', ?, 1, 1, ?)`).bind(P, T0).run();
  await db.prepare(`INSERT INTO legacy_snapshot_chunks (snapshot, hash) VALUES ('sncccccccccccccccccccc', ?)`).bind(c1).run();
  const store = new Map<string, unknown>();
  const s = {
    get: async <V>(k: string) => store.get(k) as V | undefined,
    list: async <V>() => new Map<string, V>(),
    put: async (e: Record<string, unknown>) => void Object.entries(e).forEach(([k, v]) => store.set(k, v)),
    delete: async (ks: string[]) => ks.filter((k) => store.delete(k)).length,
  };
  // cut off after the list took it and before the record: the room has no record yet
  const spaces = env.SPACES!;
  let calls = 0;
  const cut = {
    ...env,
    SPACES: { ...spaces, get: (id: unknown) => ({ fetch: (r: Request) => (++calls > 1 ? Promise.reject(new Error('cut off')) : spaces.get(id).fetch(r)) }) },
  } as Env;
  await assert.rejects(new MetaCore(s, cut).answer({ op: 'get', id: P }));
  assert.equal(store.get('meta'), undefined);
  const m = await new MetaCore(s, env).answer({ op: 'get', id: P });
  assert.deepEqual([m.meta?.name, m.meta?.latest, m.meta?.life], ['Cut', 'sncccccccccccccccccccc', 'live']);
  assert.equal((await row(`SELECT count(*) AS n FROM legacy_projects WHERE id = ?`, P)).n, 0);
  // renamed since; a late carry finds the record and changes nothing
  await new MetaCore(s, env).answer({ op: 'set', id: P, meta: { name: 'Renamed' } });
  await db.prepare(`INSERT INTO legacy_projects (id, owner, name, created_at, updated_at) VALUES (?, 'user_ana', 'Cut', ?, ?)`).bind(P, T0, T0).run();
  assert.equal((await new MetaCore(s, env).answer({ op: 'get', id: P })).meta?.name, 'Renamed');
});

test('the sweep leaves a chunk a project not yet taken uses', async () => {
  const db = env.DB!;
  const c3 = `sha256-${hex('three')}`;
  await db.prepare(`INSERT INTO legacy_snapshot_chunks (snapshot, hash) VALUES ('snxxxxxxxxxxxxxxxxxxxx', ?)`).bind(c3).run();
  assert.ok(await claimChunk(env, c3));
  await env.BLOBS!.put(`chunks/${c3.slice(7)}`, new TextEncoder().encode('three'));
  assert.ok(await landChunk(env, c3, 5));
  // nobody counts it, and the hour is long past: only D1's old list keeps it
  await sweep(env, Date.now() + 2 * 3_600_000);
  assert.ok(await env.BLOBS!.get(`chunks/${c3.slice(7)}`));
  assert.ok(await chunkRow(env, c3));
});
