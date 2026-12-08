// A person's favorites in their own space, counted in each package's tally (hub/space-personal.ts, hub/tally.ts,
// docs/decisions/hub.md#personal-spaces, formal/fans/Fans.tla): kept in one step, the tally told at once or by the
// space's alarm, and a message lost, sent twice or late, or for a package deleted and made again, leaving the count right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, memorySql } from '../hub/local.ts';
import { SpaceCore, SpaceHost } from '../hub/space.ts';
import { TallyCore } from '../hub/tally.ts';
import type { Env } from '../hub/worker.ts';

/** A Hub with one package's tally, which stops answering while `down`, and its count in D1. */
async function hub() {
  const env = { DB: d1() } as Env;
  await env.DB.prepare(`INSERT INTO packages (name, kind, tag, latest, created_at, updated_at) VALUES ('fx', 'component', 'fx', '1.0.0', 't1', 't1')`).run();
  const t = new TallyCore(memorySql());
  const state = { down: false, sent: 0 };
  env.TALLIES = {
    idFromName: (n: string) => n,
    get: () => ({
      fetch: async (req: Request) => {
        if (state.down) throw new Error('cut off');
        state.sent++;
        const r = t.fan(await req.json());
        await t.flush(env);
        return Response.json(r);
      },
    }),
  } as never;
  const card = async () => (await env.DB.prepare(`SELECT favorites FROM packages WHERE name = 'fx'`).first<{ favorites: number }>())!.favorites;
  const space = () => new SpaceHost(new SpaceCore(memorySql()), env);
  return { env, t, state, card, space };
}

test('a favorite is kept in one step of the space and its tally hears it at once; kept again counts once', async () => {
  const { card, space } = await hub();
  const ana = space();
  const kept = await ana.handle({ op: 'favorite', user: 'user_ana', name: 'fx', keep: true, title: 'FX', born: 't1' });
  assert.deepEqual([kept.changed, kept.count], [true, 1]);
  assert.equal(await card(), 1, "the package's card");
  assert.equal((await ana.handle({ op: 'favorite', user: 'user_ana', name: 'fx', keep: true, title: 'FX', born: 't1' })).changed, false);
  assert.deepEqual(
    (await ana.handle({ op: 'favorites' })).favorites!.map((f) => [f.name, f.born]),
    [['fx', 't1']],
  );
  assert.equal((await ana.handle({ op: 'favorite', user: 'user_ana', name: 'fx', keep: false })).count, 0);
  assert.equal(await card(), 0);
  assert.deepEqual((await ana.handle({ op: 'favorites' })).favorites, []);
});

test('a tally that does not answer is told again by the space, so the count comes right', async () => {
  const { state, card, space } = await hub();
  const ana = space();
  state.down = true;
  const kept = await ana.handle({ op: 'favorite', user: 'user_ana', name: 'fx', keep: true, title: 'FX', born: 't1' });
  assert.deepEqual([kept.changed, kept.count], [true, undefined], 'kept in the space; the tally did not hear');
  assert.equal(await card(), 0);
  assert.notEqual(ana.due(), null, 'the space wakes to tell it again');
  state.down = false;
  await ana.sendFans();
  assert.equal(await card(), 1);
  assert.equal(ana.due(), null, 'owed nothing more');
});

test('a message sent twice or late changes nothing; a package made again under the name forgets the old fans', async () => {
  const { env, t, card } = await hub();
  const fan = (user: string, keep: boolean, v: number, born = 't1') => t.fan({ op: 'fan', name: 'fx', user, keep, v, born });
  assert.equal(fan('user_ana', true, 1).count, 1);
  assert.equal(fan('user_ana', false, 2).count, 0);
  assert.equal(fan('user_ana', true, 1).count, 0, 'the older change, late: ignored');
  assert.equal(fan('user_bo', true, 5).count, 1);
  assert.equal(fan('user_bo', true, 5).count, 1, 'sent twice: counted once');
  await t.flush(env);
  assert.equal(await card(), 1);
  // deleted, and the name taken by a new package made at t2
  await env.DB.prepare(`UPDATE packages SET created_at = 't2', favorites = 0 WHERE name = 'fx'`).run();
  assert.equal(fan('user_cy', true, 1, 't2').count, 1, "the new package's first fan: the old ones forgotten");
  assert.equal(fan('user_bo', false, 6, 't1').count, 1, 'a change for the old package: ignored');
  await t.flush(env);
  assert.equal(await card(), 1);
});

test('a favorite of a package since made again names the old one; keeping the new one changes it', async () => {
  const { space } = await hub();
  const ana = space();
  await ana.handle({ op: 'favorite', user: 'user_ana', name: 'fx', keep: true, title: 'FX', born: 't1' });
  const again = await ana.handle({ op: 'favorite', user: 'user_ana', name: 'fx', keep: true, title: 'FX 2', born: 't2' });
  assert.equal(again.changed, true);
  assert.deepEqual(
    (await ana.handle({ op: 'favorites' })).favorites!.map((f) => [f.title, f.born]),
    [['FX 2', 't2']],
  );
});
