// A composition placed in another one: the icon at the end of its row in the layer list opens the composition it places
// in a tab of its own, where no other row has one (#2980), as the timeline clip's menu does; on the timeline the part of
// it that is trimmed off is drawn paler, and its edges, dragged further, stop at its first and last frame (#2981).
// Pictures land in out/studio-nsh/nested-ends-*.png.
// Its compositions come from the entry (F6): node scripts/studio-ui.ts studio/test/nested-ends.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const CLIP = 'id:timeline-clip-nest';
const SOURCE = 'id:timeline-source-nest';

for (const colorScheme of THEMES)
  test(`a nested composition opens from its row, and is trimmed no further than its ends (${colorScheme})`, async () => {
    const app = await open('./nested-ends-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.settings': ZH, 'moga.tabs': JSON.stringify({ width: 300 }) },
    });
    const shot = (what: string) => app.screenshot(`../out/studio-nsh/nested-ends-${what}-${colorScheme}.png`);
    await app.staged({ timeout: 30000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tab-tsx-compositions/film.tsx', { timeout: 10000 });
    await app.press('id:rail-timeline');
    await app.waitFor(CLIP, { timeout: 10000 });
    await app.waitFor(SOURCE);
    await app.wait(1200);
    await shot('trimmed');

    // the snap would catch the edges on whole seconds, which its ends are here
    await app.press('id:timeline-snap');
    const left = (id: string) => app.layout(id)!.x;
    const right = (id: string) => app.layout(id)!.x + app.layout(id)!.width;
    expect(left(SOURCE)).toBeLessThan(left(CLIP));
    expect(right(SOURCE)).toBeGreaterThan(right(CLIP));
    await app.drag('id:timeline-tail-nest', { x: 400, y: 0 });
    await app.waitUntil(() => Math.abs(right(CLIP) - right(SOURCE)) < 3, { timeout: 5000 });
    await app.drag('id:timeline-head-nest', { x: -250, y: 0 });
    await app.waitUntil(() => Math.abs(left(CLIP) - left(SOURCE)) < 3, { timeout: 5000 });
    // written, not only drawn: it stays there once the rows are read again
    await app.wait(1200);
    expect(Math.abs(right(CLIP) - right(SOURCE))).toBeLessThan(3);
    expect(Math.abs(left(CLIP) - left(SOURCE))).toBeLessThan(3);
    await shot('whole');
    await app.press('id:timeline-snap');

    expect(app.shows('id:tsx-open-source-ground')).toBe(false);
    await app.press('id:tsx-open-source-nest');
    await app.waitFor('id:tsx-layer-words', { timeout: 10000 });
    expect(app.shows('id:tab-tsx-compositions/opening.tsx')).toBe(true);
    await app.wait(800);
    await shot('opened');

    await app.press('id:tab-handle-tsx-compositions/film.tsx');
    await app.waitFor(CLIP, { timeout: 10000 });
    await app.choose(CLIP, '打开所嵌套的合成');
    await app.waitFor('id:tsx-layer-words', { timeout: 10000 });
  }, 120000);
