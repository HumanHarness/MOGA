// The progress indicators while their value steps (test/progress/Strip.tsx), light and dark, on a manual clock: a frame
// every 33 ms from 0.9 s to 2.2 s, across the steps 0.18 → 0.31 → 0.62, so the line's end can be seen gliding to each
// step rather than jumping, and the wave travelling evenly. Evidence for a change to ui/progress.tsx, not a check. A
// screenshot takes a while on the web target, so each test takes a few frames, its app replaying the same clock.
// nsh test --target web test/progress-strip.test.tsx
import { expect, open, test } from 'nsh/test';

const FROM = 900;
const STEP = 33;
const PER = 8;
const out = (name: string) => `../out/progress-strip/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  for (let first = 0; first < 40; first += PER)
    test(`progress strip ${colorScheme} ${first}`, async () => {
      const app = await open('./progress/Strip.tsx', { width: 480, height: 120, colorScheme, clock: {} });
      await app.clock!.runFor(FROM + first * STEP);
      for (let n = first; n < first + PER; n++) {
        await app.screenshot(out(`${colorScheme}-${String(n).padStart(3, '0')}`));
        await app.clock!.runFor(STEP);
      }
      expect(app.texts().join(' ')).toContain('%');
    });
