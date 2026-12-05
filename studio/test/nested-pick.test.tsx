// Nested compositions are picked by what shows at the playhead: in the reel, shot-one (on top) plays 0–2 s and shot-two
// (under it) from 4 s, both elements spanning the whole reel. A click at 5 s picks shot-two, not the shot on top whose
// picture has ended; at 1 s it picks shot-one. In the tab column's element list a press on a nested composition picks
// it like any element (the row is marked), its open button opens it in a tab. Against a running `moga serve` (port
// 8790) on the demo project with its nested compositions (node scripts/studio-seed.ts --nested). Pictures in
// out/studio-nsh/nested-pick-*.png.
// nsh test --target web test/nested-pick.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
async function goTo(app: App, t: string) {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
  await app.wait(600);
}
/** A click on the middle of the frame, where both shots are laid. */
const clickMiddle = (app: App) => app.drag('id:inspector', { x: 0, y: 0 });
/** The element's row in the list is marked picked, and the selection toolbar is up. */
const isPicked = (app: App, id: string) => app.accessibility(`id:element-row-${id}`)?.selected === true;
const picked = (app: App, id: string) => app.waitUntil(() => isPicked(app, id) && app.shows('id:selection-toolbar'), { timeout: 5000 });

for (const colorScheme of ['light', 'dark'] as const)
  test(`a click picks the nested composition shown at the playhead (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 240 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'reel');
    await app.waitFor('id:palette-row-composition:reel', { timeout: 5000 });
    await app.press('id:palette-row-composition:reel');
    await app.waitFor('id:tab-composition-reel', { timeout: 5000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // the reel's stage has loaded (a time set before would be reset by the load)
    await app.wait(2000);

    // 5 s: shot-one has ended, shot-two shows: the click picks shot-two, and its row in the list is marked
    await goTo(app, '5');
    await clickMiddle(app);
    await picked(app, 'shot-two');
    expect(isPicked(app, 'shot-one')).toBe(false);
    await app.wait(500);
    await app.screenshot(out(`nested-pick-five-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(300);

    // 1 s: shot-one plays over it and is the one picked
    await goTo(app, '1');
    await clickMiddle(app);
    await picked(app, 'shot-one');
    await app.keyboard.press('escape');
    await app.wait(300);

    // the element list: a press picks the nested composition instead of opening it
    await app.press('id:element-row-shot-two');
    await picked(app, 'shot-two');
    expect(app.shows('id:tab-composition-shot-two')).toBe(false);
    await app.wait(500);
    await app.screenshot(out(`nested-pick-list-${colorScheme}`));
    // its open button opens it in a tab
    await app.press('id:element-open-shot-two');
    await app.waitFor('id:tab-composition-shot-two', { timeout: 5000 });
  }, 120000);
