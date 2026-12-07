// Picking the project's cover by hand, as Figma's Set as thumbnail: a composition's right-click menu in the library
// says 设为封面, then on the cover 恢复默认封面; the preview's frame, right-clicked where nothing is picked, says
// 把这一帧设为封面. Light and dark. Against a running `moga serve` with the seeded project (node scripts/studio-seed.ts).
// nsh test --target web test/set-cover.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`set the cover (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it
    await app.drag('id:rail-chat', { x: 0, y: 0 });

    await app.press('id:rail-library');
    await app.waitFor('id:item-composition-teaser', { timeout: 10000 });
    await app.rightClick('id:item-composition-teaser');
    await app.waitFor('id:menu-cover-composition-teaser', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`set-cover-menu-${colorScheme}`));
    await app.press('id:menu-cover-composition-teaser');
    await app.waitFor('text:已设为封面：Tobs teaser', { timeout: 60000 });

    // on the cover now: back to the default
    await app.rightClick('id:item-composition-teaser');
    await app.waitFor('id:menu-cover-composition-teaser-reset', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`set-cover-reset-${colorScheme}`));
    await app.press('id:menu-cover-composition-teaser-reset');
    await app.waitFor('text:已恢复默认封面', { timeout: 60000 });

    // the preview's frame, where nothing is picked: this frame of the composition
    await app.rightClick('id:stage');
    await app.waitFor('id:menu-set-cover-frame', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`set-cover-frame-${colorScheme}`));
    await app.press('id:menu-set-cover-frame');
    await app.waitFor('text:已设为封面：Tobs teaser', { timeout: 60000 });
    // a frame of it is the cover too: its row offers the way back, and the project is as it was
    await app.rightClick('id:item-composition-teaser');
    await app.waitFor('id:menu-cover-composition-teaser-reset', { timeout: 3000 });
    await app.press('id:menu-cover-composition-teaser-reset');
    await app.waitFor('text:已恢复默认封面', { timeout: 60000 });
  }, 180000);
