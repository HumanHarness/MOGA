// A cloud project's record in its room (hub/room-meta.ts, docs/decisions/hub.md#project-rooms): whose it is and its
// life, kept when the room is emptied, and a move between spaces run in the room that a cut-off finishes when asked
// again and a deletion after it lets go of every space (formal/move/Move.tla).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, spaces } from '../hub/local.ts';
import { MetaCore, spacesOf, type MetaAsk } from '../hub/room-meta.ts';
import { memoryStore } from '../hub/room-share.ts';
import { holds, link, listAsk, spaceUsed } from '../hub/space.ts';
import type { Env } from '../hub/worker.ts';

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
  await link(env, 'user_ana', `r:${ID}`, [k]);
  const m = new MetaCore(memoryStore(), env);
  await m.answer({ op: 'set', id: ID, meta: { name: 'Teaser' }, owner: 'user_ana' });
  const row = { id: ID, name: 'Teaser', latest: null, size: 0, cover: null, created: 't', updated: 't', deleting: null };
  await listAsk(env, 'user_ana', { op: 'project_add', row, max: null });
  const lists = async (owner: string) => ((await listAsk(env, owner, { op: 'projects' })).projects ?? []).map((p) => p.id);
  const move: MetaAsk = { op: 'move', id: ID, to: 'org_studio', scopes: [], quota: null };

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
  const back = (await m.answer({ op: 'move', id: ID, to: 'user_bo', scopes: [], quota: 10 })) as { meta: { owner: string; also: string[] }; error: string };
  assert.equal(back.error, 'quota');
  assert.equal(back.meta.owner, 'org_studio');
  assert.deepEqual(back.meta.also, []);
  assert.equal(await spaceUsed(env, 'user_bo'), 0);
  assert.deepEqual(await lists('user_bo'), [], 'and not listed there');

  await m.answer({ op: 'life', id: ID, life: 'deleting' });
  assert.match((await m.answer(move)).error!, /being deleted/, 'a project being deleted moves nowhere');
});
