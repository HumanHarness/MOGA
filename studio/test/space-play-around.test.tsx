// Space plays after a click on the empty space below the canvas (around the play bar), even when Tab had focused a button (the 工程 menu's),
// which would otherwise take Space as its own press. The frame and the play bar: space-play.test.tsx (web target).
// Headless (touches at a point): nsh test test/space-play-around.test.tsx, against `moga serve --project examples/tobs`.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const MENU_ITEM = 'text:把整个工程复制一份到工程文件夹';

test('a click on the empty space below the canvas takes the focus: Space plays and pauses', async () => {
  const app = await open('../App.tsx', {
    width: 1600,
    height: 1000,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  // headless draws no stage (it is a web view): the frame's box is enough
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  if (!app.shows('id:project-menu')) await app.press('id:rail-library');
  // the 工程 menu's button, focused by the keyboard: Space would press it
  await app.press('id:project-menu');
  await app.waitFor(MENU_ITEM, { timeout: 5000 });
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows(MENU_ITEM), { timeout: 3000 });
  await app.keyboard.press('tab');
  await app.keyboard.press('shift+tab');
  // a click on the empty space below the canvas, left of the play bar
  const below = app.layout('id:preview-below')!;
  const position = { x: 8, y: below.height / 2 };
  // the tap itself plays (preview-tap-play-touch.test.tsx); Space, now the preview's, pauses again
  await app.touch([{ id: 1, actions: [{ type: 'down', target: 'id:preview-below', position }, { type: 'up' }] }]);
  await app.waitFor('label:暂停', { timeout: 3000 });
  await app.keyboard.press('space');
  await app.waitFor('label:播放', { timeout: 3000 });
  expect(app.shows(MENU_ITEM)).toBe(false);
}, 60000);
