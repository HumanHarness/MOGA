// A cloud project's record in its room (hub/room-meta.ts, docs/decisions/hub.md#project-rooms): whose it is and its
// life, kept when the room is emptied, and a move between spaces run in the room that a cut-off finishes when asked
// again and a deletion after it lets go of every space (formal/move/Move.tla).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, spaces } from '../hub/local.ts';
import { KEEP, MetaCore, spacesOf, UNSAVED_MS, type MetaAsk } from '../hub/room-meta.ts';
import { memoryStore } from '../hub/room-share.ts';
import { holds, link, listAsk, spaceUsed } from '../hub/space.ts';
import type { Env } from '../hub/worker.ts';
import { claimChunk, landChunk } from '../hub/ledger.ts';

/** These chunks' bytes on the Hub, as an upload leaves them (a save or a room's link needs them there: ledger.ts). */
const onHub = async (env: Env, ...hashes: string[]) => {
  for (const h of hashes) {
    await claimChunk(env, h);
    await landChunk(env, h, 1);
  }
};

const ID = 'pjmeta000000000000000001';

test('a record is made with its owner, takes saves while live, and once deleting or gone never comes back', async () => {
  const m = new MetaCore(memoryStore());
  assert.deepEqual(await m.answer({ op: 'get' }), { meta: null }, 'a room with no record holds no project');
  assert.match((await m.answer({ op: 'set', id: ID, meta: { name: 'x' } })).error!, /names its owner/);
  const made = (await m.answer({ op: 'set', id: ID, meta: { name: 'Teaser', updated: 't1' }, owner: 'user_ana' })).meta!;
  assert.deepEqual(made, { id: ID, owner: 'user_ana', name: 'Teaser', latest: null, updated: 't1', life: 'live' });
  const saved = (await m.answer({ op: 'set', id: ID, meta: { latest: 'sn1', updated: 't2' }, owner: 'user_mallory' })).meta!;
  assert.equal(saved.owner, 'user_ana', 'a save names an owner only for a room with no record');
  assert.equal(saved.latest, 'sn1');
  assert.match((await m.answer({ op: 'set', id: 'pjother00000000000000001', meta: {}, owner: 'x' })).error!, /holds pjmeta/);
  assert.equal((await m.answer({ op: 'life', id: ID, life: 'deleting' })).meta!.life, 'deleting');
  assert.match((await m.answer({ op: 'set', id: ID, meta: { latest: 'sn2' } })).error!, /being deleted/);
  assert.match((await m.answer({ op: 'life', id: ID, life: 'live' })).error!, /deleting project cannot become live/);
  assert.equal((await m.answer({ op: 'life', id: ID, life: 'deleting' })).error, undefined, 'deleting again carries it on');
  assert.equal((await m.answer({ op: 'life', id: ID, life: 'gone' })).meta!.life, 'gone');
  assert.match((await m.answer({ op: 'life', id: ID, life: 'deleting' })).error!, /gone project cannot become deleting/);
  assert.match((await m.answer({ op: 'set', id: ID, meta: {}, owner: 'user_mallory' })).error!, /being deleted/);
  assert.equal((await m.answer({ op: 'get' })).meta!.life, 'gone');
});

test('a room with no record that is deleted keeps one, gone, so nobody starts it after', async () => {
  const m = new MetaCore(memoryStore());
  await m.answer({ op: 'life', id: ID, life: 'deleting' });
  await m.answer({ op: 'life', id: ID, life: 'gone' });
  assert.match((await m.answer({ op: 'set', id: ID, meta: {}, owner: 'user_mallory' })).error!, /being deleted/);
});

test('a move cut off half way names both spaces; asked again it finishes, and a deletion after lets go of both', async () => {
  const env = { DB: d1() } as Env;
  const inner = spaces(env);
  // a space that stops answering once `down` names it: the room's move is cut off there
  let down: string | null = null;
  env.SPACES = {
    ...inner,
    get: (id: unknown) => ({
      fetch: async (req: Request) => {
        const body = (await req.clone().json()) as { op: string };
        if (String(id) === down && body.op === 'unlink') throw new Error('cut off');
        return inner.get(id).fetch(req);
      },
    }),
  } as never;
  const k = { hash: 'sha256-' + 'a'.repeat(64), size: 1000 };
  await onHub(env, k.hash);
  await link(env, 'user_ana', `r:${ID}`, [k]);
  const m = new MetaCore(memoryStore(), env);
  await m.answer({ op: 'set', id: ID, meta: { name: 'Teaser' }, owner: 'user_ana' });
  const row = { id: ID, name: 'Teaser', latest: null, size: 0, cover: null, created: 't', updated: 't', deleting: null };
  await listAsk(env, 'user_ana', { op: 'project_add', row, max: null });
  const lists = async (owner: string) => ((await listAsk(env, owner, { op: 'projects' })).projects ?? []).map((p) => p.id);
  const move: MetaAsk = { op: 'move', id: ID, to: 'org_studio', quota: null };

  down = 'user_ana';
  await assert.rejects(m.answer(move), /cut off/);
  const half = (await m.answer({ op: 'get' })).meta!;
  assert.equal(half.owner, 'org_studio', 'the room says the new space');
  assert.deepEqual(half.also, ['user_ana'], 'and the space it left, not let go of yet');
  assert.deepEqual(spacesOf(half).sort(), ['org_studio', 'user_ana'], 'a deletion now lets go of both');
  assert.equal(await spaceUsed(env, 'user_ana'), 1000, 'counted twice for now');
  assert.deepEqual([await lists('user_ana'), await lists('org_studio')], [[ID], [ID]], 'and listed in both');

  down = null;
  const done = (await m.answer(move)).meta!;
  assert.deepEqual(done.also, [], 'asked again, it finishes');
  assert.equal(await spaceUsed(env, 'user_ana'), 0);
  assert.equal(await holds(env, 'org_studio', k.hash), true);
  assert.deepEqual([await lists('user_ana'), await lists('org_studio')], [[], [ID]], 'listed in the new space alone');

  // over the quota there: what was copied goes, and it stays where it was
  const back = (await m.answer({ op: 'move', id: ID, to: 'user_bo', quota: 10 })) as { meta: { owner: string; also: string[] }; error: string };
  assert.equal(back.error, 'quota');
  assert.equal(back.meta.owner, 'org_studio');
  assert.deepEqual(back.meta.also, []);
  assert.equal(await spaceUsed(env, 'user_bo'), 0);
  assert.deepEqual(await lists('user_bo'), [], 'and not listed there');

  await m.answer({ op: 'life', id: ID, life: 'deleting' });
  assert.match((await m.answer(move)).error!, /being deleted/, 'a project being deleted moves nowhere');
});

test('a save takes its chunks where the room says, refuses one behind or over quota, and keeps the newest KEEP', async () => {
  const gone: string[] = [];
  const env = { DB: d1(), BLOBS: { delete: async (k: string[]) => void gone.push(...k) } } as unknown as Env;
  env.SPACES = spaces(env) as never;
  const m = new MetaCore(memoryStore(), env);
  await m.answer({ op: 'set', id: ID, meta: { name: 'Teaser' }, owner: 'user_ana' });
  const k = (c: string) => ({ hash: 'sha256-' + c.repeat(64), size: 100 });
  await onHub(env, ...[...'0123456789abcdef'].map((c) => k(c).hash));
  const save = (n: number, more: Partial<Extract<MetaAsk, { op: 'save' }>> = {}): MetaAsk => ({
    op: 'save',
    id: ID,
    owner: 'user_ana',
    snap: { id: `sn${n}`, size: 100, files: 1, public: false, created: `t${String(n).padStart(2, '0')}` },
    name: `Teaser ${n}`,
    items: [k((n % 16).toString(16))],
    quota: null,
    ...more,
  });
  const first = await m.answer(save(1, { base: null }));
  assert.equal(first.meta!.latest, 'sn1');
  assert.equal(first.meta!.name, 'Teaser 1');
  assert.equal(await holds(env, 'user_ana', k('1').hash), true);
  assert.equal((await m.answer(save(2, { base: null }))).error, 'conflict', 'one in since: refused');
  assert.equal((await m.answer(save(2, { base: null, force: true }))).meta!.latest, 'sn2', 'unless forced');
  const pub = await m.answer({ ...save(3), snap: { ...(save(3) as { snap: object }).snap, public: true } } as MetaAsk);
  assert.equal(pub.meta!.latest, 'sn2', 'a public copy leaves the newest save as it was');
  const over = await m.answer(save(4, { quota: 250 }));
  assert.equal(over.error, 'quota');
  assert.equal(over.used, 400);
  assert.equal(await holds(env, 'user_ana', k('4').hash), false, 'nothing kept of it');
  assert.equal((await m.answer(save(4, { owner: 'user_bo' }))).error, 'moved', "another space's quota: ask again");
  for (let n = 4; n <= 12; n++) await m.answer(save(n));
  const snaps = (await m.answer({ op: 'snaps' })).snaps!;
  assert.equal(snaps.length, KEEP);
  assert.deepEqual(
    snaps.map((s) => s.id),
    ['sn12', 'sn11', 'sn10', 'sn9', 'sn8', 'sn7', 'sn6', 'sn5', 'sn4', 'sn3'],
    'newest first',
  );
  assert.deepEqual(gone, ['snapshots/sn1.json', 'snapshots/sn2.json'], 'the oldest let go, manifests and all');
  assert.equal(await holds(env, 'user_ana', k('1').hash), false);

  // after a move, the next save is counted in the new space
  await m.answer({ op: 'move', id: ID, to: 'org_studio', quota: null });
  assert.equal(await spaceUsed(env, 'user_ana'), 0);
  assert.equal((await m.answer(save(13))).error, 'moved');
  await m.answer(save(13, { owner: 'org_studio' }));
  assert.equal(await holds(env, 'org_studio', k('d').hash), true);
  assert.equal(await spaceUsed(env, 'user_ana'), 0, 'never in the space it left');

  // deleting: its saves are read with the record, and kept when the room is emptied until it is gone
  assert.equal((await m.answer({ op: 'life', id: ID, life: 'deleting' })).snaps!.length, KEEP);
  assert.match((await m.answer(save(14, { owner: 'org_studio' }))).error!, /being deleted/);
  assert.deepEqual((await m.answer({ op: 'life', id: ID, life: 'gone' })).snaps, []);
});

test('a day after it was made: a project never saved keeps its room documents as its first save and is listed, or is let go', async () => {
  const env = { DB: d1(), BLOBS: { delete: async () => {} } } as unknown as Env;
  env.SPACES = spaces(env) as never;
  const woke: number[] = [];
  const let_go: string[] = [];
  let holding = true;
  const k = { hash: 'sha256-' + 'c'.repeat(64), size: 20 };
  await onHub(env, k.hash);
  const hooks = {
    wake: async (t: number) => void woke.push(t),
    resume: async (_: Env, m: { id: string }) => void let_go.push(m.id),
    keep: async () => (holding ? { snap: { id: 'snkept', size: 20, files: 1, public: false, created: 't' }, items: [k] } : null),
  };
  const listed = async (id: string) => (await listAsk(env, 'user_ana', { op: 'project', id })).project;

  // made: woken a day later, in no list
  const kept = new MetaCore(memoryStore(), env, hooks);
  const t = Date.now();
  await kept.answer({ op: 'set', id: ID, meta: { name: 'Teaser', updated: 't0' }, owner: 'user_ana' });
  assert.equal(woke.length, 1);
  assert.ok(woke[0]! - t >= UNSAVED_MS - 1000, 'settled a day after it was made');
  assert.equal(await listed(ID), null, 'listed only by its first save');
  // its room holds documents: they are its first save, and it is listed
  await kept.alarm();
  assert.equal((await kept.get())!.latest, 'snkept');
  assert.equal((await listed(ID))!.latest, 'snkept');
  assert.equal(await holds(env, 'user_ana', k.hash), true);
  assert.deepEqual(let_go, []);

  // its room holds nothing: it is let go
  holding = false;
  const empty = new MetaCore(memoryStore(), env, hooks);
  const other = 'pjmeta000000000000000002';
  await empty.answer({ op: 'set', id: other, meta: { name: 'Empty' }, owner: 'user_ana' });
  await empty.alarm();
  assert.deepEqual(let_go, [other]);
  assert.equal(await listed(other), null);

  // saved by its maker, cut off before its space listed it: listed now
  const cut = new MetaCore(memoryStore(), env, hooks);
  const third = 'pjmeta000000000000000003';
  await cut.answer({ op: 'set', id: third, meta: { name: 'Cut' }, owner: 'user_ana' });
  const snap = { id: 'snmaker', size: 5, files: 1, public: false, created: 't1' };
  await cut.answer({ op: 'save', id: third, owner: 'user_ana', snap, name: 'Cut', items: [], quota: null, base: null });
  await cut.alarm();
  assert.equal((await listed(third))!.latest, 'snmaker');
  assert.deepEqual(let_go, [other], 'a saved project is never let go');
});
