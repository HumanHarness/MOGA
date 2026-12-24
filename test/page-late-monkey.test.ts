// A frame of a page is late when it has itself been waited for too long, however long the page has been open
// (engine/src/outside/shim.js, #2579): frames asked at chance, each done after a time of its own, some never, on a
// clock the test turns.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchChromium } from './web-chromium.ts';

const shim = fs.readFileSync(path.join(import.meta.dirname, '../engine/src/outside/shim.js'), 'utf8');
const browser = await launchChromium();
after(() => browser.close());

type Shim = { goto(n: number, fps: number, s: object): void; shown(): number };
type Clocked = { turn(): void; __moga: Shim; moga: { onFrame(f: () => Promise<void>): void } };

/** Asks a page for `frames` frames, each allowed `limit` turns of the clock: how each ended, and how it should have. */
async function played(seed: number, frames: number, limit: number) {
  const page = await browser.newPage();
  await page.setContent('<body></body>');
  // the clock the shim finds: it moves only when `turn` is called
  await page.evaluate(() => {
    let now = 0;
    let due: { at: number; run: () => void }[] = [];
    let paints: (() => void)[] = [];
    window.setTimeout = ((run: () => void, ms = 0) => due.push({ at: now + ms, run })) as typeof window.setTimeout;
    window.requestAnimationFrame = (run) => paints.push(run as () => void);
    (window as unknown as Clocked).turn = () => {
      now++;
      const ready = due.filter((d) => d.at <= now);
      due = due.filter((d) => d.at > now);
      for (const d of ready) d.run();
      const painted = paints;
      paints = [];
      for (const run of painted) run();
    };
  });
  await page.addScriptTag({ content: shim });
  const ends = await page.evaluate(
    async ({ seed, frames, limit }) => {
      const w = window as unknown as Clocked;
      const roll = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
      const settled = () => new Promise<void>((r) => queueMicrotask(() => Promise.resolve().then(() => r())));
      await document.fonts.ready;
      let work: { left: number; done: () => void } | undefined;
      let takes = 0;
      w.moga.onFrame(() => new Promise<void>((done) => (work = { left: takes, done })));
      const ends: { frame: number; takes: number; shown: number }[] = [];
      for (let frame = 0; frame < frames; frame++) {
        // one in ten never ends; the others end well inside what they are allowed
        takes = roll(10) ? 1 + roll(limit - 2) : Infinity;
        work = undefined;
        w.__moga.goto(frame, 30, { mode: 'export', limit });
        let shown = 0;
        for (let i = 0; i < limit * 3 && !shown; i++) {
          w.turn();
          const mine = work as { left: number; done: () => void } | undefined;
          if (mine && --mine.left === 0) mine.done();
          for (let k = 0; k < 4; k++) await settled();
          shown = w.__moga.shown() === frame ? 0 : w.__moga.shown();
        }
        ends.push({ frame, takes, shown });
      }
      return ends;
    },
    { seed, frames, limit },
  );
  await page.close();
  return ends;
}

test('only a frame that was itself waited for too long is late', { timeout: 60_000 }, async () => {
  for (const seed of [1, 2, 3, 4]) {
    const ends = await played(seed, 200, 40);
    const never = ends.filter((e) => e.takes === Infinity);
    assert.ok(never.length > 5, 'some frames never end');
    for (const e of ends) {
      const ended = never.includes(e) ? e.shown > ends.length : e.shown === e.frame + 1;
      assert.ok(ended, `seed ${seed}: frame ${e.frame}, done after ${e.takes} of 40 turns, shows ${e.shown}`);
    }
  }
});
