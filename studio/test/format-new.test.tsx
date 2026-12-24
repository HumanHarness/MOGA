// A new composition from the library: its shape, size and frame rate picked in the dialog, a custom size swapped, and the
// composition opened in a tab of its own (changing one that is there is format.test.tsx). Pictures land in
// out/studio-nsh/format-*.png. nsh test test/format-new.test.tsx, against the seeded demo (node scripts/studio-seed.ts).
import { test } from 'nsh/test';
import { open, THEMES } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`a new composition's format (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH, 'moga.library-view': 'list' },
    });
    await app.staged({ timeout: 20000 });
    // a new vertical composition at 25 fps opens in its own tab
    await app.press('id:rail-library');
    await app.press('id:new-composition');
    await app.waitFor('id:format-name');
    await app.type('id:format-name', `vert-${colorScheme}`);
    // 9:16 for short video, then its 2K size; a custom size swaps sides; back to 9:16 1080p at 25 fps
    await app.press('id:shape-tall');
    await app.press('id:size-1440x2560');
    await app.waitFor('text:1440×2560 · 9:16 竖屏');
    await app.screenshot(out(`format-shapes-${colorScheme}`));
    await app.press('id:shape-custom');
    await app.press('id:format-swap');
    await app.waitFor('text:2560×1440 · 16:9 横屏');
    await app.screenshot(out(`format-custom-${colorScheme}`));
    await app.press('id:shape-tall');
    await app.press('id:size-1080x1920');
    await app.press('id:segment-25');
    await app.screenshot(out(`format-new-${colorScheme}`));
    await app.press('id:format-save');
    await app.waitFor(`id:tab-handle-tsx-compositions/vert-${colorScheme}.tsx`, { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`format-vertical-${colorScheme}`));
  }, 120000);
