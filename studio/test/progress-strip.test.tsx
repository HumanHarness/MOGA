// The progress indicators while their value steps (test/progress/Strip.tsx), light and dark: a frame every few
// milliseconds, so the line's end can be seen gliding to each step rather than jumping, and the wave travelling evenly.
// nsh test --target web test/progress-strip.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/progress-strip/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`progress strip ${colorScheme}`, async () => {
    const app = await open('./progress/Strip.tsx', { width: 480, height: 120, colorScheme });
    await app.waitFor('id:bar');
    for (let n = 0; n < 90; n++) {
      await app.screenshot(out(`${colorScheme}-${String(n).padStart(3, '0')}`));
      await app.wait(30);
    }
    expect(true).toBe(true);
  });
