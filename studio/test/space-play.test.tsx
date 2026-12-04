// Space plays and pauses wherever the person last clicked, as in an editor: after a header's menu (工程) closes, its
// button keeps the focus but not Space; a click on the preview (the frame, the space around it, the play bar) takes the
// focus from a control Tab had reached. A control the keyboard focused still takes Space as its own press, and a
// button takes Return however it got the focus.
// nsh test --target web test/space-play.test.tsx, against `moga serve --project examples/tobs`.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const MENU_ITEM = 'text:把整个工程复制一份到工程文件夹';

const start = async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
    },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  if (!app.shows('id:project-menu')) await app.press('id:rail-library');
  await app.waitFor('id:project-menu', { timeout: 15000 });
  return app;
};

type App = Awaited<ReturnType<typeof start>>;

/** Space plays, then pauses, and opens no menu. */
async function spacePlays(app: App, after: string) {
  await app.keyboard.press('space');
  await app.waitFor('label:暂停', { timeout: 3000 }).catch(() => {
    throw new Error(`Space after ${after} did not play`);
  });
  expect(app.shows(MENU_ITEM)).toBe(false);
  await app.keyboard.press('space');
  await app.waitFor('label:播放', { timeout: 3000 });
}

/** The 工程 menu, opened with a click and closed with Escape: the focus goes back to its button. */
async function menuThenEscape(app: App) {
  await app.press('id:project-menu');
  await app.waitFor(MENU_ITEM, { timeout: 5000 });
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows(MENU_ITEM), { timeout: 3000 });
}

test('after a header menu closes, Space plays; Return, and Space once Tab reaches the button, press it', async () => {
  const app = await start();
  await menuThenEscape(app);
  await spacePlays(app, 'the 工程 menu closed');
  // Return stays the button's own press, even after a click
  await app.keyboard.press('enter');
  await app.waitFor(MENU_ITEM, { timeout: 3000 });
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows(MENU_ITEM), { timeout: 3000 });
  // Tab away and back: the keyboard focused the button, so Space presses it, as a button's key
  await app.keyboard.press('tab');
  await app.keyboard.press('shift+tab');
  await app.keyboard.press('space');
  await app.waitFor(MENU_ITEM, { timeout: 3000 });
  expect(app.shows('label:暂停')).toBe(false);
  await app.keyboard.press('escape');
}, 120000);

for (const [where, click] of [
  ['the frame', (app: App) => app.drag('id:inspector', { x: 0, y: 0 })],
  ['the play bar', (app: App) => app.drag('id:playbar', { x: 0, y: 0 })],
] as const)
  test(`a click on ${where} takes the focus: Space plays`, async () => {
    const app = await start();
    // a control the keyboard focused (Tab), which would take Space as its own press
    await menuThenEscape(app);
    await app.keyboard.press('tab');
    await app.keyboard.press('shift+tab');
    await click(app);
    await spacePlays(app, `a click on ${where}`);
    // the composer had the focus: the click takes it, and Space types nothing there
    if (!app.shows('id:composer')) await app.press('id:rail-chat');
    await app.type('id:composer', 'hi');
    await click(app);
    await spacePlays(app, `typing, then a click on ${where}`);
    expect(app.value('id:composer')).toBe('hi');
  }, 120000);
