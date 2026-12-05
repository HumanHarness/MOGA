// Which way a drag on the compare frames goes. 叠影 (onion skin): the value is how much of 改动后 shows, and a drag to
// the right, toward 改动后's tag at the top right, shows more of it. 滑杆 (wipe): the line follows the finger, 改动前 on
// its left and 改动后 on its right, as their tags and 并排 lay them out. Light and dark.
// Headless (touches at a point): nsh test test/compare-drag-direction.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { compareSetting } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// a step of the demo's history: it opens in a compare tab
const STEP = '结尾 logo 放大到 260，看得清';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a drag to the right on onion skin shows more of the after side; the wipe's line follows it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      platform: 'macos',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-frame', { timeout: 20000 });
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor(`id:history >> text:${STEP}`, { timeout: 10000 });
    await app.press(`id:history >> text:${STEP}`);
    await app.waitFor('id:compare-side', { timeout: 10000 });
    // the chip of the look picked says its value: how much of 改动后 shows, or where the wipe's line is
    const value = () => Number((app.texts().find((t) => /^\d+%$/.test(t)) ?? 'NaN%').slice(0, -1));
    const drag = (id: number, target: string, dx: number) => {
      const box = app.layout(target)!;
      const mid = { x: box.width / 2, y: box.height / 2 };
      return app.touch([
        {
          id,
          actions: [
            { type: 'down', target, position: mid },
            { type: 'move', position: { x: mid.x + dx / 2, y: mid.y } },
            { type: 'move', position: { x: mid.x + dx, y: mid.y } },
            { type: 'up' },
          ],
        },
      ]);
    };

    // onion skin: from the middle (50%), right shows more of 改动后, left more of 改动前
    await compareSetting(app, 'look-onion');
    await app.waitFor('id:compare-onion', { timeout: 5000 });
    // 改动前 is laid over 改动后: the less of it shows, the more of 改动后
    const beforeShows = () => app.viewStyle('id:onion-before')!.opacity ?? 1;
    expect(value()).toBe(50);
    await drag(1, 'id:compare-drag', 60);
    await app.wait(200);
    expect(value()).toBeGreaterThan(50);
    expect(beforeShows()).toBeLessThan(0.5);
    expect(Math.abs(beforeShows() - (1 - value() / 100))).toBeLessThan(0.02);
    await drag(2, 'id:compare-drag', -60);
    await app.wait(200);
    expect(value()).toBeLessThan(50);
    expect(beforeShows()).toBeGreaterThan(0.5);

    // the wipe: the line goes where the finger goes, 改动前 left of it and 改动后 right
    await compareSetting(app, 'look-wipe');
    await app.waitFor('id:wipe', { timeout: 5000 });
    const wipe = app.layout('id:wipe')!;
    await drag(3, 'id:wipe', 60);
    await app.wait(200);
    const at = value();
    expect(Math.abs(at / 100 - (wipe.width / 2 + 60) / wipe.width)).toBeLessThan(0.03);
    await drag(4, 'id:wipe', -60);
    await app.wait(200);
    expect(value()).toBeLessThan(50);
  }, 60000);
