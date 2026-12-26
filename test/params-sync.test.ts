// How the Studio keeps an element's values in step with the document (studio/features/params-sync.ts): every move of
// the state machine against its table, a slow answer for an element or version left behind dropped, a document change
// while the first answer is on its way, and the values at the playhead worked out from the stops
// (studio/features/param-now.ts) as element_params' own `now` gives them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aim, answer, dataOf, fail, IDLE, move, seqOf, sends, SYNC, type ParamsSync, type Want } from '../studio/features/params-sync.ts';
import { nowOf, sampler } from '../studio/features/param-now.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

type D = { n: number };
const at = (element: string, version: string): Want => ({ composition: 'c', element, version });

test('the table: every state may stay, idle is reached from anywhere, and nothing jumps to ready without an answer', () => {
  for (const [from, to] of Object.entries(SYNC)) {
    assert.ok(to.includes(from as never), `${from} may stay`);
    assert.ok(to.includes('idle'), `${from} may go idle`);
  }
  assert.deepEqual(SYNC.idle, ['idle', 'loading']);
  assert.throws(() => move<D>(IDLE, { s: 'ready', want: at('a', '0'), data: { n: 1 } }), /cannot go from idle to ready/);
  assert.throws(() => move<D>({ s: 'ready', want: at('a', '0'), data: { n: 1 } }, { s: 'error', want: at('a', '0'), error: 'x' }), /ready to error/);
});

test('an element is asked for once, and its answer makes it ready', () => {
  let st: ParamsSync<D> = IDLE;
  const loading = aim(st, at('a', '0'), 1);
  assert.equal(loading.s, 'loading');
  assert.ok(sends(st, loading));
  st = loading;
  // aimed again at the same thing (the playhead moved, the list redrew): nothing new is sent
  const again = aim(st, at('a', '0'), 2);
  assert.equal(again, st);
  assert.ok(!sends(st, again));
  st = answer(st, 1, { n: 1 });
  assert.deepEqual(st, { s: 'ready', want: at('a', '0'), data: { n: 1 } });
  assert.equal(aim(st, at('a', '0'), 2), st);
});

test('a document change refreshes, showing the last answer until the next one comes', () => {
  let st: ParamsSync<D> = answer(aim<D>(IDLE, at('a', '0'), 1), 1, { n: 1 });
  st = aim(st, at('a', '1'), 2);
  assert.equal(st.s, 'refreshing');
  assert.deepEqual(dataOf(st), { n: 1 });
  st = answer(st, 2, { n: 2 });
  assert.equal(st.s, 'ready');
  assert.deepEqual(dataOf(st), { n: 2 });
});

test('switching projects with identical element and composition names forgets the previous project’s values', () => {
  const a = { ...at('kiko', '0'), project: 'a' };
  const b = { ...a, project: 'b' };
  const ready = answer(aim<D>(IDLE, a, 1), 1, { n: 1 });
  const next = aim(ready, b, 2);
  assert.equal(next.s, 'loading');
  assert.equal(dataOf(next), undefined);
  assert.equal(answer(next, 1, { n: 99 }), next);
});

test('a stale answer is dropped: one for a version since changed, and one for an element since left', () => {
  // two changes in a row: the answer to the first comes last and must not win
  let st: ParamsSync<D> = answer(aim<D>(IDLE, at('a', '0'), 1), 1, { n: 1 });
  st = aim(st, at('a', '1'), 2);
  st = aim(st, at('a', '2'), 3);
  assert.equal(st.s, 'refreshing');
  assert.equal(seqOf(st), 3);
  const late = answer(st, 2, { n: 99 });
  assert.equal(late, st, 'the answer to request 2 is not heard');
  st = answer(st, 3, { n: 3 });
  assert.deepEqual(dataOf(st), { n: 3 });
  // and once ready, a straggler changes nothing
  assert.equal(answer(st, 2, { n: 99 }), st);
  assert.equal(fail(st, 2, 'late'), st);

  // another element picked while the first one's answer is on its way: its answer is dropped, nothing of it shows
  let other: ParamsSync<D> = aim<D>(IDLE, at('a', '0'), 1);
  other = aim(other, at('b', '0'), 2);
  assert.equal(other.s, 'loading');
  assert.equal(dataOf(other), undefined);
  assert.equal(answer(other, 1, { n: 1 }), other);
  // and leaving a ready element for another shows nothing of the first meanwhile
  const ready = answer(other, 2, { n: 2 });
  const third = aim(ready, at('c', '0'), 3);
  assert.equal(third.s, 'loading');
  assert.equal(dataOf(third), undefined);
});

test('a document change while the first answer is on its way: the first is dropped, the second is the one shown', () => {
  let st: ParamsSync<D> = aim<D>(IDLE, at('a', '0'), 1);
  // nothing to show yet, so it stays loading, under the new number
  st = aim(st, at('a', '1'), 2);
  assert.equal(st.s, 'loading');
  assert.equal(seqOf(st), 2);
  assert.equal(answer(st, 1, { n: 1 }), st);
  assert.equal(fail(st, 1, 'gone'), st);
  st = answer(st, 2, { n: 2 });
  assert.deepEqual(st, { s: 'ready', want: at('a', '1'), data: { n: 2 } });
});

test('a failure keeps what was shown, waits for the next document change, and nothing goes idle until asked', () => {
  let st: ParamsSync<D> = answer(aim<D>(IDLE, at('a', '0'), 1), 1, { n: 1 });
  st = aim(st, at('a', '1'), 2);
  st = fail(st, 2, 'the server went away');
  assert.equal(st.s, 'error');
  assert.deepEqual(dataOf(st), { n: 1 });
  // aimed at the same version again: no retry storm
  assert.equal(aim(st, at('a', '1'), 3), st);
  // the next change asks again
  const next = aim(st, at('a', '2'), 3);
  assert.equal(next.s, 'refreshing');
  assert.ok(sends(st, next));
  // a first answer that fails holds nothing
  const first = fail(aim<D>(IDLE, at('b', '0'), 1), 1, 'no such element');
  assert.deepEqual(first, { s: 'error', want: at('b', '0'), error: 'no such element' });
  assert.equal(aim(first, at('b', '1'), 2).s, 'loading');
  // no element's tab in front: idle, from any state
  for (const s of [first, next, st]) assert.equal(aim(s, null, 9), IDLE);
});

test('the values at a moment from the stops: as the stage draws them, a baked path of thousands of stops at once', () => {
  const tokens = { 'md.sys.motion.spring.standard.spatial.default': { type: 'spring', value: { stiffness: 380, damping: 30 } } };
  // a stop alone holds its value; before the first stop a value is at the first
  assert.equal(sampler([{ t: 1, v: 5 }], tokens, 'light')(0), 5);
  assert.equal(sampler([{ t: 1, v: 5 }], tokens, 'light')(3), 5);
  const lin = sampler(
    [
      { t: 0, v: 0 },
      { t: 2, v: 100, ease: 'linear' },
    ],
    tokens,
    'light',
  );
  assert.equal(lin(-1), 0);
  assert.equal(lin(1), 50);
  assert.equal(lin(2), 100);
  assert.equal(lin(5), 100);
  // colours mix as hex, tokens in the theme asked for
  const col = { 'md.sys.color.primary': { type: 'color', value: '#000000', dark: '#ffffff' } };
  const c = sampler(
    [
      { t: 0, v: '{md.sys.color.primary}' },
      { t: 1, v: '#ff0000', ease: 'linear' },
    ],
    col,
    'dark',
  );
  assert.equal(c(0), '#ffffff');
  assert.equal(c(1), '#ff0000');
  // 20 000 stops: a moment costs a halving, not a walk
  const many = Array.from({ length: 20000 }, (_, k) => ({ t: k / 30, v: k, ease: 'linear' }));
  const big = sampler(many, tokens, 'light');
  const t0 = performance.now();
  for (let k = 0; k < 1000; k++) big((k * 666) / 1000);
  assert.ok(performance.now() - t0 < 200, 'a thousand moments over 20k stops in well under a frame each');
  assert.equal(big(100), 3000);
  assert.deepEqual(nowOf([{ name: 'a', stops: many }, { name: 'b' }], tokens, 'light')(1), { a: 30 });
});
