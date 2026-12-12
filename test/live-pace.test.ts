// Live or baked (docs/decisions/studio.md#baked-frames): the stage counts the frames it paints itself and those its clock
// skipped, second by second of film (runtime/frame-pace.ts), and the Studio bakes only the seconds that skip more than a
// tenth of theirs (studio/features/pace-book.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_FRAMES, pacer, p95, type SecondPace } from '../runtime/frame-pace.ts';
import { record, paceOf } from '../studio/features/pace-book.ts';

/** Plays a film at `fps` from frame `from` to `to`, the clock landing on the frames `shown` lets through, each `gap` ms
 * after the one before; `live(n)` whether the page painted it. */
function play(fps: number, from: number, to: number, shown: (n: number) => boolean = () => true, live: (n: number) => boolean = () => true, gap = 16.7) {
  const heard: SecondPace[] = [];
  const p = pacer(fps, (s) => heard.push(s));
  let now = 0;
  for (let n = from; n < to; n++) {
    if (!shown(n)) continue;
    now += gap;
    p.frame(n / fps, live(n), now);
  }
  p.stop();
  return heard;
}

test('p95 of a second takes its worst twentieth', () => {
  assert.equal(p95([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 100]), 100);
});

test('each second is counted once it is left, and the last one when play stops', () => {
  assert.deepEqual(
    play(60, 0, 150).map((h) => [h.second, h.frames, h.skipped]),
    [
      [0, 60, 0],
      [1, 60, 0],
      [2, 30, 0],
    ],
  );
});

test('frames the clock skipped are counted in the second they belong to', () => {
  // second 1 paints every third frame, the frames across the boundary into second 2 included
  const heard = play(30, 0, 90, (n) => n < 30 || n >= 60 || n % 3 === 0);
  assert.deepEqual(
    heard.map((h) => [h.second, h.frames, h.skipped]),
    [
      [0, 30, 0],
      [1, 10, 20],
      [2, 30, 0],
    ],
  );
});

test('frames shown baked are not counted, and a second with too few live frames says nothing', () => {
  // second 0: the first half baked, then live; second 1 all baked
  const heard = play(60, 0, 120, undefined, (n) => (n < 60 ? n >= 30 : false));
  assert.deepEqual(
    heard.map((h) => [h.second, h.frames, h.skipped]),
    [[0, 30, 0]],
  );
  // a jump in near a second's end leaves fewer frames than MIN_FRAMES
  assert.deepEqual(play(60, 60 - MIN_FRAMES + 1, 60), []);
});

test('a second so heavy it paints fewer than MIN_FRAMES is still heard (the heavy ladder: 400 motion-blurred squares, 2 of 60)', () => {
  const heard = play(60, 0, 120, (n) => n < 60 || n % 30 === 0, undefined, 400);
  const last = heard.find((h) => h.second === 1)!;
  // 60 and 90 painted, the 29 between skipped (play stops at 120 with no frame after 90)
  assert.deepEqual([last.frames, last.skipped], [2, 29]);
  assert.equal(record(new Map(), 1, last.frames, last.skipped).pace, 'heavy');
});

test('a second is heavy past a tenth skipped (the promo: 3 of 60 kept up, 8–14 did not); light again after two light plays', () => {
  const book = new Map();
  assert.deepEqual(record(book, 3, 57, 3), { pace: 'light', turnedHeavy: false });
  assert.deepEqual(record(book, 4, 54, 6), { pace: 'light', turnedHeavy: false });
  assert.deepEqual(record(book, 89, 52, 8), { pace: 'heavy', turnedHeavy: true });
  assert.deepEqual(record(book, 6, 46, 14), { pace: 'heavy', turnedHeavy: true });
  assert.deepEqual(record(book, 6, 46, 14), { pace: 'heavy', turnedHeavy: false });
  assert.deepEqual(record(book, 6, 60, 0), { pace: 'heavy', turnedHeavy: false });
  assert.deepEqual(record(book, 6, 59, 1), { pace: 'light', turnedHeavy: false });
  assert.equal(paceOf(book, 6), 'light');
  assert.equal(paceOf(book, 9), undefined);
  // a short second counts by share: 2 skipped of 12 is heavy
  assert.equal(record(book, 0, 10, 2).pace, 'heavy');
});
