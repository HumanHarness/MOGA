// Time put in or cut out of a composition, read off where its clips stood (core/time-shift.ts): what only follows, and
// a moment on one side found on the other.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { follows, shiftedFrom, shiftedTo, shiftsBetween, type ClipPlace } from '../core/time-shift.ts';

const clip = (id: string, start: number, end: number, lane = 'v1'): ClipPlace => ({ id, lane, start, end });
const ends = (cs: ClipPlace[]) => Math.max(...cs.map((c) => c.end));
const between = (before: ClipPlace[], after: ClipPlace[], tracks = true) => shiftsBetween(before, after, { before: ends(before), after: ends(after) }, tracks);

const FILM = [clip('a', 0, 4), clip('b', 4, 7), clip('c', 7, 9), clip('title', 5, 6, 'v2')];

test('a clip inserted: what comes after follows, and the before side waits while it plays', () => {
  const after = [clip('a', 0, 4), clip('new', 4, 5.2), clip('b', 5.2, 8.2), clip('c', 8.2, 10.2), clip('title', 6.2, 7.2, 'v2')];
  const s = between(FILM, after);
  assert.deepEqual(s, [{ at: 4, by: 1.2 }]);
  assert.ok(follows(s, FILM[1]!, after[2]!));
  assert.ok(!follows(s, FILM[0]!, after[0]!), 'what stayed does not follow');
  assert.equal(shiftedTo(s, 4, true), 4, 'the clip before it still ends there');
  assert.equal(shiftedTo(s, 4), 5.2);
  assert.deepEqual(shiftedFrom(s, 3), { t: 3, waiting: false });
  assert.deepEqual(shiftedFrom(s, 4.6), { t: 4, waiting: true });
  assert.deepEqual(shiftedFrom(s, 6.2), { t: 5, waiting: false });
});

test('a clip trimmed with a ripple: time cut out at its old end', () => {
  const after = [clip('a', 0, 3), clip('b', 3, 6), clip('c', 6, 8), clip('title', 4, 5, 'v2')];
  const s = between(FILM, after);
  assert.deepEqual(s, [{ at: 3, by: -1 }]);
  assert.ok(follows(s, FILM[3]!, after[3]!));
  assert.ok(!follows(s, FILM[0]!, after[0]!), 'the clip trimmed is the change');
  assert.equal(shiftedTo(s, 3.5), 3, 'a moment cut out is at the cut');
  assert.deepEqual(shiftedFrom(s, 3), { t: 4, waiting: false });
});

test('time put in at one place and cut out at another', () => {
  // 1 s put in at 4, and c (7 to 9) taken out with its gap closed before d
  const before = [...FILM, clip('d', 9, 12)];
  const after = [clip('a', 0, 4), clip('new', 4, 5), clip('b', 5, 8), clip('title', 6, 7, 'v2'), clip('d', 8, 11)];
  const s = between(before, after);
  assert.deepEqual(s, [
    { at: 4, by: 1 },
    { at: 7, by: -2 },
  ]);
  for (const id of ['b', 'title', 'd'])
    assert.ok(
      follows(
        s,
        before.find((c) => c.id === id)!,
        after.find((c) => c.id === id)!,
      ),
      id,
    );
  for (const t of [0, 2, 3.9, 5.5, 7.5, 8.5, 10]) assert.ok(Math.abs(shiftedTo(s, shiftedFrom(s, t).t) - t) < 1e-6, `${t} there and back`);
});

test('music under the whole of it follows, longer by what was put in and shorter by what was cut out', () => {
  const music = clip('music', 0, 9, 'a1');
  assert.ok(follows([{ at: 4, by: 1.2 }], music, { start: 0, end: 10.2 }));
  assert.ok(follows([{ at: 3, by: -1 }], music, { start: 0, end: 8 }));
  assert.ok(!follows([{ at: 4, by: 1.2 }], music, { start: 0, end: 9 }), 'left where it was, nothing happened to it');
  // cut where its own end was
  assert.ok(!follows([{ at: 8, by: -1 }], music, { start: 0, end: 8 }));
});

test('one clip moved by hand is a change, not time put in', () => {
  // the last one, with nothing after it to have stayed
  assert.deepEqual(
    between(
      [...FILM, clip('end', 20, 21, 'v2')],
      [clip('a', 0, 4), clip('b', 4, 7), clip('c', 7.5, 9.5), clip('title', 5, 6, 'v2'), clip('end', 20, 21, 'v2')],
    ),
    [],
  );
  // one whose later neighbour stayed
  assert.deepEqual(between(FILM, [clip('a', 0, 4), clip('b', 4.5, 7.5), clip('c', 7, 9), clip('title', 5, 6, 'v2')]), []);
});

test('a track that does not sync stays while the rest follows', () => {
  const music = clip('music', 6, 9, 'a1');
  const after = [clip('a', 0, 4), clip('new', 4, 5), clip('b', 5, 8), clip('c', 8, 10), clip('title', 6, 7, 'v2'), music];
  const s = between([...FILM, music], after);
  assert.deepEqual(s, [{ at: 4, by: 1 }]);
  assert.ok(!follows(s, music, music));
});

test('layers need something that accounts for the time: two moved together are two changes', () => {
  const was = [clip('bg', 0, 9, ''), clip('x', 2, 4, ''), clip('y', 5, 7, '')];
  assert.deepEqual(between(was, [clip('bg', 0, 9, ''), clip('x', 3, 5, ''), clip('y', 6, 8, '')], false), []);
  assert.deepEqual(between(was, [clip('bg', 0, 9, ''), clip('new', 1, 2, ''), clip('x', 3, 5, ''), clip('y', 6, 8, '')], false), [{ at: 1, by: 1 }]);
});
