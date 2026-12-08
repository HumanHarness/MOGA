// A space (hub/space.ts): what a person keeps, counted once per content, kept as it comes and goes, and a quota that
// refuses in the same step that takes room. Against SpaceCore over node:sqlite, as hub/local.ts runs it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { d1, ledgers, spaces } from '../hub/local.ts';
import { chunkRow } from '../hub/ledger.ts';
import type { Env } from '../hub/worker.ts';
import type { Answer, Ask } from '../hub/space.ts';

const space = (name = 'user_ana', env: Partial<Env> = {}) => {
  const s = spaces(env);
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

// The chunk ledger's count of the spaces holding each chunk (hub/ledger.ts), which the sweep reads instead of a row per
// chunk a save or a room uses; the chunks were on the Hub before the ledger (D1's legacy_chunks, taken by each shard)
const H = (n: number) => `sha256-${String(n).repeat(64).slice(0, 64)}`;
async function counted() {
  const DB = d1();
  const t = new Date(0).toISOString();
  for (const n of [1, 2, 3]) await DB.prepare(`INSERT INTO legacy_chunks (hash, size, created_at) VALUES (?, 10, ?)`).bind(H(n), t).run();
  const env = { DB } as Env;
  env.LEDGERS = ledgers(env);
  const spaces = async (n: number) => (await chunkRow(env, H(n)))!;
  return { env, spaces };
}

test('D1 counts each space holding a chunk once, however many of its scopes use it, and marks when none does', async () => {
  const { env, spaces } = await counted();
  const ana = space('user_ana', env);
  const bo = space('user_bo', env);
  await ana({ op: 'reset', scopes: {} });
  await bo({ op: 'reset', scopes: {} });
  await ana({ op: 'link', scope: 's:a', items: [item(H(1), 10), item('pkg:x', 3)] });
  await ana({ op: 'link', scope: 's:b', items: [item(H(1), 10)] });
  await bo({ op: 'link', scope: 's:c', items: [item(H(1), 10)] });
  assert.equal((await spaces(1)).spaces, 2);
  await ana({ op: 'unlink', scope: 's:a' });
  assert.equal((await spaces(1)).spaces, 2, 'still used by s:b');
  await ana({ op: 'unlink', scope: 's:b' });
  await bo({ op: 'unlink', scope: 's:c' });
  assert.deepEqual([(await spaces(1)).spaces, !!(await spaces(1)).released], [0, true]);
});

test('a link refused over the quota leaves the count where it was', async () => {
  const { env, spaces } = await counted();
  const ana = space('user_ana', env);
  await ana({ op: 'reset', scopes: {} });
  assert.equal((await ana({ op: 'link', scope: 's:a', items: [item(H(2), 10)], limit: 5 })).ok, false);
  assert.equal((await spaces(2)).spaces, 0);
});

test("a room's file let go is kept, readable, until it expires; one that comes back is in use again", async () => {
  const { env, spaces } = await counted();
  const ana = space('user_ana', env);
  await ana({ op: 'reset', scopes: {} });
  await ana({ op: 'link', scope: 'r:p', items: [item(H(3), 10)] });
  assert.equal((await ana({ op: 'unlink', scope: 'r:p', hashes: [H(3)], keep: true })).used, 0, 'outside the quota');
  assert.equal((await spaces(3)).spaces, 1, 'still held');
  assert.equal((await ana({ op: 'reads', scopes: ['r:p'], project: 'p', hash: H(3) })).ok, true);
  await ana({ op: 'link', scope: 'r:p', items: [item(H(3), 10)] });
  await ana({ op: 'unlink', scope: 'r:p', hashes: [H(3)], keep: true });
  await ana({ op: 'expire', before: new Date(Date.now() + 1000).toISOString() });
  assert.equal((await spaces(3)).spaces, 0);
  assert.equal((await ana({ op: 'reads', scopes: ['r:p'], project: 'p', hash: H(3) })).ok, false);
});

test('a space built from what D1 kept before counts what it holds, once', async () => {
  const { env, spaces } = await counted();
  const ana = space('user_ana', env);
  const gone = [{ project: 'p', hash: H(2), at: new Date().toISOString() }];
  await ana({ op: 'reset', scopes: { 's:a': [item(H(1), 10)] }, gone });
  await ana({ op: 'reset', scopes: { 's:a': [item(H(1), 10)] }, gone });
  assert.deepEqual([(await spaces(1)).spaces, (await spaces(2)).spaces], [1, 1]);
  await ana({ op: 'reset', scopes: {} });
  assert.deepEqual([(await spaces(1)).spaces, (await spaces(2)).spaces], [0, 0]);
});

test('a reservation counts in the quota, is refused when it does not fit, and lapses a day after its last chunk', async () => {
  const { env, spaces } = await counted();
  const ana = space('user_ana', env);
  await ana({ op: 'reset', scopes: { 's:a': [item(H(1), 10)] } });
  assert.equal((await ana({ op: 'reserve', scope: 'u:p:x', items: [item(H(2), 10)], limit: 15 })).ok, false, '10 + 10 > 15');
  assert.equal((await ana({ op: 'used' })).used, 10);
  assert.equal((await ana({ op: 'reserve', scope: 'u:p:x', items: [item(H(2), 10)], limit: 20 })).ok, true);
  assert.equal((await ana({ op: 'used' })).used, 20, 'counted before a chunk came');
  assert.equal((await spaces(2)).spaces, 1, 'held, so the sweep leaves it');
  assert.equal((await ana({ op: 'holds', hash: H(2) })).ok, true);
  // not a day yet: kept
  await ana({ op: 'expire', before: new Date(0).toISOString(), reserved: new Date(Date.now() - 60_000).toISOString() });
  assert.equal((await ana({ op: 'used' })).used, 20);
  await ana({ op: 'expire', before: new Date(0).toISOString(), reserved: new Date(Date.now() + 60_000).toISOString() });
  assert.equal((await ana({ op: 'used' })).used, 10, 'lapsed');
  assert.equal((await spaces(2)).spaces, 0);
});

test('the room linking a reserved file lets the reservation go, and counts its bytes once', async () => {
  const ana = space();
  await ana({ op: 'reset', scopes: {} });
  await ana({ op: 'reserve', scope: 'u:p:x', items: [item('c1', 10), item('c2', 5)], limit: 15 });
  await ana({ op: 'link', scope: 'r:p', items: [item('c1', 10)] });
  assert.equal((await ana({ op: 'settle', project: 'p' })).used, 15, 'half linked: still reserved');
  await ana({ op: 'link', scope: 'r:p', items: [item('c2', 5)] });
  assert.equal((await ana({ op: 'settle', project: 'p' })).used, 15, 'whole: the room holds it now');
  assert.deepEqual((await ana({ op: 'export', scopes: ['u:p:x'] })).scopes, {});
});

test("a deleted project's reservations go at once, linked or not, and give their quota back", async () => {
  const { env, spaces } = await counted();
  const ana = space('user_ana', env);
  await ana({ op: 'reset', scopes: {} });
  await ana({ op: 'reserve', scope: 'u:p:x', items: [item(H(4), 10)], limit: null });
  await ana({ op: 'reserve', scope: 'u:p:y', items: [item(H(5), 5)], limit: null });
  await ana({ op: 'reserve', scope: 'u:pq:z', items: [item(H(6), 7)], limit: null });
  assert.equal((await ana({ op: 'used' })).used, 22);
  assert.equal((await ana({ op: 'release', project: 'p' })).used, 7, "only p's, not pq's");
  assert.equal((await ana({ op: 'holds', hash: H(4) })).ok, false, 'a chunk sent for it now needs room of its own');
  assert.deepEqual([(await spaces(4)).spaces, (await spaces(5)).spaces], [0, 0], 'the sweep may take them');
});
