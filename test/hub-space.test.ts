// A space (hub/space.ts): what a person keeps, counted once per content, kept as it comes and goes, and a quota that
// refuses in the same step that takes room. Against SpaceCore over node:sqlite, as hub/local.ts runs it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spaces } from '../hub/local.ts';
import type { Answer, Ask } from '../hub/space.ts';

const space = (name = 'user_ana') => {
  const s = spaces();
  return async (a: Ask): Promise<Answer> =>
    (await (await s.get(s.idFromName(name)).fetch(new Request('https://space/', { method: 'POST', body: JSON.stringify(a) }))).json()) as Answer;
};
const item = (hash: string, size: number) => ({ hash, size });

test('a space never built asks to be built first', async () => {
  const ask = space();
  assert.deepEqual(await ask({ op: 'used' }), { used: 0, rebuild: true });
  assert.equal((await ask({ op: 'reset', scopes: { 's:a': [item('h1', 10)] } })).used, 10);
  assert.equal((await ask({ op: 'used' })).used, 10);
});

test('a content used by many scopes counts once, and goes when the last lets it go', async () => {
  const ask = space();
  await ask({ op: 'reset', scopes: {} });
  await ask({ op: 'link', scope: 's:a', items: [item('h1', 10), item('h2', 5)] });
  await ask({ op: 'link', scope: 'r:p', items: [item('h1', 10)] });
  // the same link twice changes nothing
  assert.equal((await ask({ op: 'link', scope: 'r:p', items: [item('h1', 10)] })).used, 15);
  assert.equal((await ask({ op: 'unlink', scope: 's:a' })).used, 10, 'h1 is still used by the room');
  assert.equal((await ask({ op: 'unlink', scope: 'r:p', hashes: ['h1'] })).used, 0);
});

test('a link that would go over the limit is refused and keeps nothing; dry only says what it adds', async () => {
  const ask = space();
  await ask({ op: 'reset', scopes: { 's:a': [item('h1', 60)] } });
  assert.deepEqual(await ask({ op: 'link', scope: 's:b', items: [item('h1', 60), item('h2', 30)], limit: 100, dry: true }), { used: 60, ok: true, adds: 30 });
  assert.equal((await ask({ op: 'used' })).used, 60, 'a dry link keeps nothing');
  assert.deepEqual(await ask({ op: 'link', scope: 's:b', items: [item('h2', 30), item('h3', 20)], limit: 100 }), { used: 60, ok: false, adds: 50 });
  assert.equal((await ask({ op: 'used' })).used, 60);
  // what the space already holds adds nothing, so it is kept even when the space is full
  assert.equal((await ask({ op: 'link', scope: 's:c', items: [item('h1', 60)], limit: 50 })).ok, true);
});

test('two saves racing for the last room: one is kept, the other refused', async () => {
  const ask = space();
  await ask({ op: 'reset', scopes: {} });
  const [a, b] = await Promise.all([
    ask({ op: 'link', scope: 's:a', items: [item('h1', 70)], limit: 100 }),
    ask({ op: 'link', scope: 's:b', items: [item('h2', 70)], limit: 100 }),
  ]);
  assert.deepEqual([a.ok, b.ok].sort(), [false, true]);
  assert.equal((await ask({ op: 'used' })).used, 70);
});

test('replace brings one kind of scope in line and leaves the others', async () => {
  const ask = space();
  await ask({ op: 'reset', scopes: { 's:a': [item('h1', 10)], 'v:p1': [item('pkg:p1', 3)] } });
  assert.equal((await ask({ op: 'replace', prefix: 'v:', scopes: { 'v:p2': [item('pkg:p2', 4), item('h1', 10)] } })).used, 14);
});

test("a person's sessions are kept in their own space: kept, checked, ended", async () => {
  const ask = space();
  assert.equal((await ask({ op: 'session', hash: 'h' })).ok, false);
  await ask({ op: 'login', hash: 'h' });
  assert.equal((await ask({ op: 'session', hash: 'h' })).ok, true);
  await ask({ op: 'logout', hash: 'h' });
  assert.equal((await ask({ op: 'session', hash: 'h' })).ok, false);
});
