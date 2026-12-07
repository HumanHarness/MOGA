// The play bar zoomed in (time-view.ts), on the web target: an element's tab with a minute of dense keyframes, zoomed
// to its second quarter (F12 in params-entry.tsx, as a wheel over the bar would). The bar then runs over that window
// only: the time at each end where it cuts the stretch, a scroll bar whose pill is the window, dragged to move it; and
// a drag of the playhead with Alt held moves time a tenth as fast. Pictures land in out/studio-nsh/time-zoom-*.png.
// Against a running `moga serve` (moga.server below names its address): nsh test --target web test/time-zoom.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the play bar zoomed in (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.server': SERVER,
        'moga.tabs': JSON.stringify({ width: 320 }),
        'moga.params': JSON.stringify({ snap: false, curves: false }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.wait(1500);
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f9');
    try {
      await app.waitFor('id:playbar-keys', { timeout: 20000 });
      await app.wait(2000);
      // the whole stretch: no row under the bar
      expect(app.shows('id:playbar-zoom')).toBe(false);
      await app.screenshot(out(`time-zoom-before-${colorScheme}`));

      await app.keyboard.press('f12');
      await app.waitFor('id:playbar-zoom', { timeout: 5000 });
      await app.wait(800);
      // both ends cut the minute: each says its time
      expect(app.texts().some((t) => /^0:1[45]\./.test(t))).toBe(true);
      expect(app.texts().some((t) => /^0:29\.|^0:30\./.test(t))).toBe(true);
      // the pill is about a quarter of the bar
      const bar = app.layout('id:playbar-zoom-bar')!;
      const pill = app.layout('id:playbar-zoom-pill')!;
      expect(pill.width > bar.width * 0.2 && pill.width < bar.width * 0.3).toBe(true);
      await app.screenshot(out(`time-zoom-in-${colorScheme}`));

      // the pill dragged right: the window moves on, its start chip with it
      await app.drag('id:playbar-zoom-pill', { x: bar.width * 0.25, y: 0 });
      await app.wait(600);
      const moved = app.layout('id:playbar-zoom-pill')!;
      expect(moved.x > pill.x + bar.width * 0.15).toBe(true);
      expect(app.texts().some((t) => /^0:(2[89]|3[01])\./.test(t))).toBe(true);
      await app.screenshot(out(`time-zoom-moved-${colorScheme}`));
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  });
