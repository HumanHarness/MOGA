// Work that waits on `<Html>` pages while the web version's tab is in the background (web/src/tab-behind.ts): the tab
// comes and goes at chance on a clock the test turns, and work gives up only once it has been behind for the limit on end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabBehind } from '../web/src/tab-behind.ts';
import { rng } from '../scripts/ui-perf/model.ts';

const LIMIT = 8;

test('work gives up after the limit behind on end, never sooner, and a job hears that it waits', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const random = rng(seed);
    let gaveUp = 0;
    let drawn = 0;
    for (let round = 0; round < 60; round++) {
      let hidden = false;
      const b = tabBehind(() => hidden, LIMIT, 1);
      let finish = () => {};
      const draw = b.during(new Promise<void>((ok) => (finish = ok)));
      let heard = 0;
      b.listen(() => heard++);
      let end: 'drawn' | 'behind' | undefined;
      void b
        .orEnd(draw, () => new Error('behind'))
        .then(
          () => (end = 'drawn'),
          () => (end = 'behind'),
        );
      let run = 0;
      let longest = 0;
      let seen = 0;
      const takes = random.int(1, 40);
      for (let i = 0; i < takes; i++) {
        if (random.int(0, 9) === 0) hidden = !hidden;
        now++;
        t.mock.timers.tick(1);
        for (let k = 0; k < 8; k++) await Promise.resolve();
        run = hidden ? run + 1 : 0;
        if (hidden) seen++;
        longest = Math.max(longest, run);
        // the first look that finds it behind starts the time
        assert.equal(end, longest > LIMIT ? 'behind' : undefined, `seed ${seed} round ${round}: behind ${longest} on end`);
      }
      assert.equal(heard, seen, 'a job hears each look that finds the tab behind');
      finish();
      for (let k = 0; k < 12; k++) await Promise.resolve();
      if (end === 'behind') gaveUp++;
      else drawn++;
      assert.ok(end);
      // nothing waited for: the tab may be behind as long as it likes
      hidden = true;
      now += 100;
      t.mock.timers.tick(100);
      assert.equal(heard, seen);
    }
    assert.ok(gaveUp > 3 && drawn > 3, `seed ${seed}: ${gaveUp} gave up, ${drawn} drawn`);
  }
});
