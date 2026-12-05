// The compare bar: how the frames are laid over each other (side by side, a wipe, onion skin, one side alone), outlining
// the changes (on to start with) and the corner tags sit in a row over the bar the frames play on: History's own frames
// here, where no preview is on screen. Side by side stays side by side when the frames are pressed or dragged.
// nsh test --target web test/compare-settings.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on
// 8790).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CHAT_ONLY = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat', 'library'] },
      { t: 'stack', id: 'b', tabs: ['history'] },
    ],
  },
});
const MANY = '换成实拍素材、纹理和光效，镜头慢推';

const start = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': CHAT_ONLY },
  });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the compare bar over the frames' play bar; outlined to start with, side by side keeps when dragged (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor(`id:history >> text:${MANY}`, { timeout: 20000 });
    await app.press(`id:history >> text:${MANY}`);
    await app.waitFor('id:compare-side', { timeout: 10000 });
    await app.waitFor('id:compare-bar', { timeout: 10000 });
    // the changed elements are outlined on both frames from the start, as a picked one is on the preview
    await app.wait(2500);
    await app.screenshot(out(`compare-bar-${colorScheme}`));
    await app.waitUntil(() => app.count('id:compare-inline-bar-range') > 0, { timeout: 8000 });
    // the outlines follow each frame as its page says where the elements are: either side is enough to see them on
    const outlined = () => ['before-changed', 'before-removed', 'after-changed', 'after-added'].reduce((n, k) => n + app.count(`id:compare-mark-${k}`), 0);
    await app.waitUntil(() => outlined() > 0, { timeout: 25000 });
    // outlining off, and back on
    await app.press('id:compare-marks');
    await app.waitUntil(() => outlined() === 0, { timeout: 5000 });
    await app.press('id:compare-marks');
    await app.waitUntil(() => outlined() > 0, { timeout: 25000 });
    // a wipe from its chip, then side by side again
    await app.press('id:look-wipe');
    await app.waitFor('id:compare-wipe', { timeout: 5000 });
    await app.wait(1500);
    await app.screenshot(out(`compare-bar-wipe-${colorScheme}`));
    await app.press('id:look-side');
    await app.waitFor('id:compare-side', { timeout: 5000 });
    // pressed or dragged across the frames: still side by side
    await app.drag('id:compare-drag >> nth=1', { x: -80, y: 0 });
    await app.wait(800);
    expect(app.shows('id:compare-side')).toBe(true);
    expect(app.shows('id:compare-wipe')).toBe(false);
  }, 90000);
}
