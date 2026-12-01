// A brush across tracks follows them as they scroll: rows the wheel brings under a held pointer join the selection, and
// a pointer held near the bottom (or top) of the tracks keeps scrolling them.
// nsh test --target web test/brush-scroll.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

// a short window, so the tracks do not all fit and scroll under the ruler
const open_ = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 720,
    colorScheme,
    network: 'live',
    storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
  });

/** The selection's label: the stretch and the layers it takes from the rows it covers. */
const label = (app: Awaited<ReturnType<typeof open>>) => app.texts().find((t) => t.startsWith('一段 · ')) ?? '';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`brush across tracks while the wheel scrolls them (${colorScheme})`, async () => {
    const app = await open_(colorScheme);
    await app.waitFor('id:part-intro-kicker', { timeout: 15000 });
    const before = app.layout('id:part-intro-kicker')!;
    // press on the first track and pull a little to the right and down: a stretch over the rows the pointer covers
    await app.dragAndHold('id:part-intro-kicker', { x: 160, y: 30 });
    await app.wait(200);
    const held = label(app);
    expect(held).not.toBe('');
    // the wheel scrolls the tracks while the pointer stays put: the rows that pass under it join
    await app.scroll('id:tracks', 2000);
    await app.wait(400);
    expect(app.layout('id:part-intro-kicker')?.y ?? -1e9).toBeLessThan(before.y);
    const scrolled = label(app);
    expect(scrolled.length).toBeGreaterThan(held.length);
    await app.screenshot(out(`brush-scroll-${colorScheme}`));
    await app.drop();
    await app.press('label:取消选中');
  }, 60000);

  test(`a brush held at the bottom edge scrolls the tracks (${colorScheme})`, async () => {
    const app = await open_(colorScheme);
    await app.waitFor('id:part-intro-kicker', { timeout: 15000 });
    const tracks = app.layout('id:tracks')!;
    const from = app.layout('id:part-intro-kicker')!;
    const before = from.y;
    // pull to the last few pixels of the tracks and hold there
    await app.dragAndHold('id:part-intro-kicker', { x: 160, y: tracks.y + tracks.height - 6 - (from.y + from.height / 2) });
    await app.wait(1200);
    expect(app.layout('id:part-intro-kicker')?.y ?? -1e9).toBeLessThan(before);
    await app.screenshot(out(`brush-edge-${colorScheme}`));
    await app.drop();
    await app.press('label:取消选中');
  }, 60000);
}
