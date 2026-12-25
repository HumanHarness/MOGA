// Keyframes picked on the timeline's keyframe rows (studio/features/key-pick.ts): what a press picks, where a move
// leaves them, how far a drag may take them, what a box picks, and where a paste puts them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipsBetween, clipsInBox, keyId, keysInBox, keysInput, pastedKeys, pickedAfter, pressed, type LaneSlot } from '../studio/features/key-pick.ts';

const a = keyId({ element: 'intro', name: 'scale', frame: 6 });
const b = keyId({ element: 'intro', name: 'opacity', frame: 0 });

test('a press picks one alone; Shift, ⌘ or Ctrl adds it or takes it out; one already picked keeps the others', () => {
  assert.deepEqual([...pressed(new Set([b]), a, false)], [a]);
  assert.deepEqual([...pressed(new Set([b]), a, true)].sort(), [a, b].sort());
  assert.deepEqual([...pressed(new Set([a, b]), a, true)], [b]);
  assert.deepEqual([...pressed(new Set([a, b]), a, false)].sort(), [a, b].sort());
});

test('moved, they stay picked where they landed; the ops take them in seconds from the element start', () => {
  assert.deepEqual(
    [...pickedAfter(new Set([a, b]), 3)].sort(),
    [keyId({ element: 'intro', name: 'scale', frame: 9 }), keyId({ element: 'intro', name: 'opacity', frame: 3 })].sort(),
  );
  assert.deepEqual(keysInput(new Set([a]), 30), [{ element: 'intro', value: 'scale', t: 0.2 }]);
});

test('a box over the lanes picks the keyframes of every keyframe row it overlaps, between its two moments', () => {
  // intro's row (32), its Scale and X rows (28 each), card's row (32), its Opacity row (28); 30 fps
  const slots: LaneSlot[] = [
    { h: 32 },
    { h: 28, key: { element: 'intro', name: 'scale', start: 0, frames: [0, 30, 60] } },
    { h: 28, key: { element: 'intro', name: 'x', start: 0, frames: [15] } },
    { h: 32 },
    { h: 28, key: { element: 'card', name: 'opacity', start: 1, frames: [0, 15] } },
  ];
  const ids = (s: Set<string>) => [...s].sort();
  // over Scale and X, from 0.4 s to 1.2 s
  assert.deepEqual(
    ids(keysInBox(slots, 30, 40, 70, 0.4, 1.2)),
    [keyId({ element: 'intro', name: 'scale', frame: 30 }), keyId({ element: 'intro', name: 'x', frame: 15 })].sort(),
  );
  // drawn up and left, down to card's Opacity: its keyframes sit at 1 s and 1.5 s on the composition's clock
  assert.deepEqual(
    ids(keysInBox(slots, 30, 140, 100, 1.6, 0.9)),
    [keyId({ element: 'card', name: 'opacity', frame: 0 }), keyId({ element: 'card', name: 'opacity', frame: 15 })].sort(),
  );
  // over layer rows alone: none
  assert.equal(keysInBox(slots, 30, 2, 20, 0, 9).size, 0);
});

test("pasted keyframes: the earliest at the playhead, the rest as far after, from each element's start; a gone element's left out", () => {
  const copied = [
    { element: 'a', name: 'x', at: 40, v: 1, ease: 'linear' },
    { element: 'b', name: 'scale', at: 30, v: 2 },
    { element: 'gone', name: 'x', at: 35, v: 3 },
  ];
  // b's is the earliest: at the playhead; a's ten frames after, its element starting five frames in
  assert.deepEqual(pastedKeys(copied, 100, { a: 5, b: 0 }), [
    { element: 'a', name: 'x', frame: 105, v: 1, ease: 'linear' },
    { element: 'b', name: 'scale', frame: 100, v: 2 },
  ]);
});

test('a box over layer rows picks the elements whose clips run into its stretch, top first', () => {
  const rows: LaneSlot[] = [
    { h: 32, clips: [{ element: 'title', start: 0, end: 2 }] },
    { h: 20, key: { element: 'title', name: 'x', start: 0, frames: [0, 30] } },
    {
      h: 32,
      clips: [
        { element: 'card', start: 3, end: 5 },
        { element: 'logo', start: 1, end: 4 },
      ],
    },
  ];
  // across both layer rows from 1.5 s to 3.5 s: the title, then the card and the logo
  assert.deepEqual(clipsInBox(rows, 10, 70, 3.5, 1.5), ['title', 'card', 'logo']);
  // only the keyframe row: no element
  assert.deepEqual(clipsInBox(rows, 34, 50, 0, 5), []);
  // a stretch that only meets a clip's edge does not touch it
  assert.deepEqual(clipsInBox(rows, 60, 70, 4, 6), ['card']);
  assert.deepEqual(clipsInBox(rows, 0, 10, 2, 3), []);
});

test('Shift picks the clips in the rectangle two of them span, whichever was pressed first; none once either is gone', () => {
  const clip = (element: string, start: number, end: number) => ({ element, start, end });
  const rows = [
    { clips: [clip('v3/title', 0, 1), clip('v3/late', 8, 9)] },
    { clips: [clip('v2/logo', 2, 3)] },
    { clips: [clip('v1/a', 0, 2), clip('v1/b', 2, 4), clip('v1/c', 4, 6)] },
  ];
  assert.deepEqual(clipsBetween(rows, 'v1/a', 'v1/c'), ['v1/a', 'v1/b', 'v1/c']);
  // up to another row, the row between them too, and nothing past the later one's end
  assert.deepEqual(clipsBetween(rows, 'v1/b', 'v3/title').sort(), ['v1/a', 'v1/b', 'v2/logo', 'v3/title']);
  assert.deepEqual(clipsBetween(rows, 'v3/title', 'v1/b').sort(), ['v1/a', 'v1/b', 'v2/logo', 'v3/title']);
  assert.deepEqual(clipsBetween(rows, 'gone', 'v1/b'), []);
});
