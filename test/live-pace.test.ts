// Live or baked (docs/decisions/studio.md#baked-frames): the stage times the frames it paints itself, second by second of
// film (runtime/frame-pace.ts), and the Studio bakes only the seconds that drop frames live (studio/features/live-pace.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_GAPS, pacer, p95, type SecondPace } from '../runtime/frame-pace.ts';
import { record, paceOf } from '../studio/features/pace-book.ts';

/** Plays `seconds` of a film at `fps` from `from`, each frame `gap(n)` ms after the one before; `live(n)` whether the
 * page painted it. */
function play(fps: number, from: number, frames: number, gap: (n: number) => number, live: (n: number) => boolean = () => true) {
  const heard: SecondPace[] = [];
  const p = pacer(fps, (s) => heard.push(s));
  let now = 0;
  for (let n = from; n < from + frames; n++) {
    now += gap(n);
    p.frame(n / fps, live(n), now);
  }
  p.stop();
  return heard;
}

test('p95 of a second takes its worst twentieth', () => {
  assert.equal(p95([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 100]), 100);
  assert.equal(p95(Array.from({ length: 60 }, () => 16.7)), 16.7);
});

test('each second played live is summed up once it is left, and the last one when play stops', () => {
  const heard = play(60, 0, 150, () => 16.7);
  assert.deepEqual(
    heard.map((h) => [h.second, h.frames, h.p95Ms]),
    [
      [0, 59, 16.7],
      [1, 59, 16.7],
      [2, 29, 16.7],
    ],
  );
});

test('a slow stretch shows in its own second only', () => {
  const heard = play(30, 0, 90, (n) => (n >= 30 && n < 60 ? 80 : 33.3));
  assert.deepEqual(
    heard.map((h) => h.p95Ms),
    [33.3, 80, 33.3],
  );
});

test('frames shown baked are not timed, and a second with too few live gaps says nothing', () => {
  // the first half of second 0 baked, then live; second 1 all baked
  const heard = play(
    60,
    0,
    120,
    () => 16.7,
    (n) => (n < 60 ? n >= 30 : false),
  );
  assert.deepEqual(
    heard.map((h) => [h.second, h.frames]),
    [[0, 29]],
  );
  // a jump in near a second's end leaves fewer gaps than MIN_GAPS
  assert.deepEqual(
    play(60, 60 - MIN_GAPS, MIN_GAPS, () => 16.7),
    [],
  );
});

test('a second over 1.5 frame budgets is heavy at once; back to light only after two light plays', () => {
  const book = new Map();
  assert.deepEqual(record(book, 3, 16.7, 60), {
    pace: 'light',
    turnedHeavy: false,
  });
  // 13.9 / 20.8 ms at 60 fps on a 144 Hz display keeps up
  assert.deepEqual(record(book, 4, 20.8, 60), {
    pace: 'light',
    turnedHeavy: false,
  });
  assert.deepEqual(record(book, 3, 40, 60), {
    pace: 'heavy',
    turnedHeavy: true,
  });
  assert.deepEqual(record(book, 3, 45, 60), {
    pace: 'heavy',
    turnedHeavy: false,
  });
  assert.deepEqual(record(book, 3, 16.7, 60), {
    pace: 'heavy',
    turnedHeavy: false,
  });
  assert.deepEqual(record(book, 3, 16.7, 60), {
    pace: 'light',
    turnedHeavy: false,
  });
  assert.equal(paceOf(book, 3), 'light');
  assert.equal(paceOf(book, 9), undefined);
  // 30 fps: the budget is 33.3 ms, heavy past 50
  assert.equal(record(book, 0, 49, 30).pace, 'light');
  assert.equal(record(book, 1, 51, 30).pace, 'heavy');
});
