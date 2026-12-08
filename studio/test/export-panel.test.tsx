// The Exports panel, light and dark: empty, it offers the composition on screen (its size, frame rate and length, and
// 渲染视频) and, with an element picked, what that element can become (a project component packed as a .mogapkg,
// an asset exported as a .moga folder); the top row's menu has every other way out (the picked layer alone among them); once a
// file is written the offers give way to the list.
// nsh test --target web test/export-panel.test.tsx, against a running `moga serve` with a project whose teaser has a
// component layer `score` (in scene action) drawing a project component, score-tile.
import { open, test } from 'nsh/test';
import { pickOnFrame } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`export panel ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:rail-exports');
    await app.waitFor('id:export-offer-render', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`export-panel-empty-${colorScheme}`));

    // a component layer picked on the preview: its component can be packed
    await pickOnFrame(app, 6.6);
    await app.waitFor('id:export-offer-component', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`export-panel-picked-${colorScheme}`));

    await app.press('id:exports-more');
    await app.wait(600);
    await app.screenshot(out(`export-panel-menu-${colorScheme}`));
    await app.keyboard.press('Escape');

    await app.press('id:export-offer-component');
    await app.waitFor('id:export-list', { timeout: 10000 });
    await app.waitFor('text:score-tile-1.0.0.mogapkg', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`export-panel-list-${colorScheme}`));
  }, 120000);
}
