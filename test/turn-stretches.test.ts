// A reply's frames in the chat: its changes by part of the film, and the stretches played one after another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { local, nextInReel, partsOf, reelOf, stretchOf, type Unit } from '../studio/features/turn-stretches.ts';

const place = (start: number, end: number) => ({ start, end, enter: start, at: start + 0.5 });
const unit = (id: string, scene: string | undefined, before?: [number, number], after?: [number, number], kind = 'layer'): Unit => ({
  id,
  kind,
  scene,
  before: before && place(...before),
  after: after && place(...after),
});

test('a change shows wherever the element is on screen on either side', () => {
  assert.deepEqual(stretchOf([unit('a', 'intro', [1, 3], [2, 4])]), { from: 1, to: 4 });
  // added: only after; removed: only before
  assert.deepEqual(stretchOf([unit('a', 'intro', undefined, [5, 6])]), { from: 5, to: 6 });
  assert.deepEqual(stretchOf([unit('a', 'intro', [7, 8])]), { from: 7, to: 8 });
  assert.equal(stretchOf([unit('en', undefined, undefined, undefined, 'file')]), null);
});

test('a few changes are each a part; more are grouped by the nested composition they are in, in time order', () => {
  const few = partsOf([unit('logo', 'endcard', [9, 10], [9, 10]), unit('kicker', 'intro', [0, 2], [0, 2])]);
  assert.deepEqual(
    few.map((p) => p.key),
    ['kicker', 'logo'],
  );
  const many = partsOf([
    unit('logo', 'endcard', [9, 10], [9, 10]),
    unit('url', 'endcard', [9.5, 10], [9.5, 10]),
    unit('kicker', 'intro', [0, 2], [0, 2]),
    unit('headline', 'intro', [0.2, 2], [0.2, 2]),
    unit('teaser', undefined, undefined, undefined, 'composition'),
  ]);
  assert.deepEqual(
    many.map((p) => [p.key, p.units.length]),
    [
      ['intro', 2],
      ['endcard', 2],
      ['', 1],
    ],
  );
});

test('the reel skips what did not change, merges near stretches and leaves out whole-film parts', () => {
  const parts = partsOf([
    unit('a', 'intro', [0, 1], [0, 1]),
    unit('b', 'intro', [1.1, 2], [1.1, 2]),
    unit('c', 'team', [2.2, 3], [2.2, 3]),
    unit('d', 'endcard', [9, 9.2], [9, 9.2]),
    unit('bg', 'ground', [0, 10.5], [0, 10.5]),
  ]);
  // intro 0–2 and team 2.2–3 are less than GAP apart; team and endcard are short, so they play MIN long; the ground is
  // whole-film
  assert.equal(
    local(
      parts.find((p) => p.key === 'ground')!,
      10.67,
    ),
    false,
  );
  const round = (r: { from: number; to: number }[]) => r.map((s) => ({ from: +s.from.toFixed(2), to: +s.to.toFixed(2) }));
  assert.deepEqual(round(reelOf(parts, 10.67)), [
    { from: 0, to: 3.4 },
    { from: 9, to: 10.2 },
  ]);
  // everything changed: nothing to skip, the whole film plays
  assert.deepEqual(reelOf(partsOf([unit('bg', 'ground', [0, 10], [0, 10])]), 10), []);
});

test('playing the reel: inside a stretch it goes on, between them it jumps to the next, past the last back to the first', () => {
  const reel = [
    { from: 0, to: 3 },
    { from: 9, to: 10.2 },
  ];
  assert.equal(nextInReel(reel, 1), null);
  assert.equal(nextInReel(reel, 3.1), 9);
  assert.equal(nextInReel(reel, 10.3), 0);
  assert.equal(nextInReel([], 4), null);
});
