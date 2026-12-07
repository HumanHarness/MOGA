// PROTOTYPE (throwaway): pictures of the selection toolbar resized by its corners, its nearby cards in more rows.
// nsh test --target web test/toolbar-resize-prototype.test.tsx, against `moga serve` on 8790 with the seeded demo.
import { open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/toolbar-resize/${name}.png`;
const STAGE = process.env.SHOT_STAGE ?? 'after';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`toolbar resize ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout-preset': 'preview' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await pickOnFrame(app, SEEDED.headline);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(2500);
    await app.screenshot(out(`${STAGE}-1-default-${colorScheme}`));
    if (STAGE === 'before') return;
    // the top-left corner, out and up: wider and two more rows of cards
    await app.drag('id:toolbar-corner-tl', { x: -220, y: -260 });
    await app.wait(1500);
    await app.screenshot(out(`${STAGE}-2-bigger-${colorScheme}`));
    // the bottom-right corner, out: wider still
    await app.drag('id:toolbar-corner-br', { x: 160, y: 0 });
    await app.wait(1500);
    await app.screenshot(out(`${STAGE}-3-wider-${colorScheme}`));
  });
}

// a big window before anyone sizes it: wider, and two rows
for (const colorScheme of ['light', 'dark'] as const) {
  test(`toolbar default on a big window ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 2560,
      height: 1440,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await pickOnFrame(app, SEEDED.headline);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(2500);
    await app.screenshot(out(`after-4-big-window-${colorScheme}`));
  });
}
