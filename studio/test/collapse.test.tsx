// A panel closes three ways besides its menu's 关闭. A resize handle dragged into the close zone (within CLOSE_ZONE of
// the part's smallest size, held a moment) turns the part and the handle the error colour and says it is going away;
// let go there, its panels close; short of the zone nothing happens. And while a panel is moved by its header, the
// logo at the rail's top is a close target (a trash in the error container, filled while the panel is over it); let go
// there, the panel closes, and the logo comes back. A closed panel's rail switch brings it back.
// dragAndHold needs the headless desktop (or the Linux target, which also takes the pictures):
// nsh test test/collapse.test.tsx
import { expect, open, test } from 'nsh/test';
import { CLOSE_ZONE, goingAway } from '../ui/collapse';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The conversation's smallest width (App.tsx MIN_SIZE for a row). */
const MIN = 280;
const HANDLE = 'label:调整面板宽度 >> nth=0';

type App = Awaited<ReturnType<typeof open>>;
/** A picture where the platform draws the app (the Linux target); the headless host draws nothing to take. */
const shot = (app: App, name: string) => app.screenshot(out(name)).catch(() => undefined);
const mid = (app: App, sel: string) => {
  const r = app.layout(sel)!;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

async function launch(colorScheme: 'light' | 'dark') {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    platform: 'macos',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.onboarded': '1',
      'moga.setup': 'done',
      'moga.seen-version': '9.9.9',
    },
  });
  await app.setViewport(1440, 900);
  await app.waitFor('id:panel-chat', { timeout: 30000 });
  await app.wait(1200);
  return app;
}

test('the close zone: entered it is going away, dragged back out (or started in it and widened) it is not', () => {
  // the conversation (0) shrunk from 400 into the zone, then back out of it
  expect(goingAway([MIN + 20, 900], [400, 780], MIN)).toBe(0);
  expect(goingAway([MIN + CLOSE_ZONE + 2, 900], [400, 780], MIN)).toBe(null);
  // the part after the handle (1) pulled into its zone
  expect(goingAway([900, MIN + 10], [700, 480], MIN)).toBe(1);
  // started in the zone and widened a little: still in it, but not going away
  expect(goingAway([MIN + 30, 900], [MIN + 20, 910], MIN)).toBe(null);
  // pressed against its smallest size from the start
  expect(goingAway([MIN, 900], [MIN, 900], MIN)).toBe(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a resize into the close zone closes the part; one just short of it does not (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    const w0 = app.layout('id:panel-chat')!.width;

    // just short of the zone: no warning, and let go it stays, that narrow
    const short = MIN + CLOSE_ZONE + 16;
    await app.dragAndHold(HANDLE, { x: -(w0 - short), y: 0 });
    await app.wait(800);
    expect(app.shows('id:collapse-hint')).toBe(false);
    await app.drop();
    await app.wait(400);
    expect(app.shows('id:panel-chat')).toBe(true);
    expect(Math.abs(app.layout('id:panel-chat')!.width - short)).toBeLessThan(4);

    // into the zone (well above the smallest size): the part turns the error container, the label says what letting go does
    await app.dragAndHold(HANDLE, { x: -(short - (MIN + 20)), y: 0 });
    await app.waitFor('id:collapse-hint', { timeout: 3000 });
    expect(app.layout('id:panel-chat')!.width).toBeGreaterThan(MIN + 10);
    expect(app.viewStyle('id:collapse-hint')?.backgroundColor).toBeTruthy();
    expect(app.shows('text:松开，关闭对话')).toBe(true);
    await shot(app, `collapse-zone-${colorScheme}`);
    await app.drop();
    await app.wait(400);
    expect(app.shows('id:panel-chat')).toBe(false);
    expect(app.shows('id:collapse-hint')).toBe(false);

    // its switch brings it back
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
  }, 90000);

  test(`a panel moved onto the rail's logo closes, and the logo comes back (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    expect(app.shows('id:rail-logo')).toBe(true);
    const logo = mid(app, 'id:rail-logo');
    const from = mid(app, 'id:handle-chat');

    // moved anywhere: the logo is the close target, saying so
    const elsewhere = mid(app, 'id:panel-preview');
    await app.dragAndHold('id:handle-chat', { x: elsewhere.x - from.x, y: elsewhere.y - from.y });
    await app.waitFor('id:rail-hide', { timeout: 3000 });
    expect(app.shows('id:rail-logo')).toBe(false);
    expect(app.shows('id:rail-hide-over')).toBe(false);
    expect(app.shows('text:把面板拖到这里关闭')).toBe(true);
    await shot(app, `rail-hide-target-${colorScheme}`);
    await app.drop();
    await app.wait(400);
    // let go elsewhere: the logo is back, and the conversation still shows (wherever it went)
    expect(app.shows('id:rail-logo')).toBe(true);
    expect(app.shows('id:rail-hide')).toBe(false);
    expect(app.shows('id:panel-chat')).toBe(true);

    // over the logo: the stronger state, and what letting go does beside it
    const at = mid(app, 'id:handle-chat');
    await app.dragAndHold('id:handle-chat', { x: logo.x - at.x, y: logo.y - at.y });
    await app.waitFor('id:rail-hide-over', { timeout: 3000 });
    expect(app.shows('id:drop-hide')).toBe(true);
    expect(app.shows('text:松开，关闭对话')).toBe(true);
    await shot(app, `rail-hide-over-${colorScheme}`);
    await app.drop();
    await app.wait(400);
    // closed as 关闭 closes it; the logo is back
    expect(app.shows('id:panel-chat')).toBe(false);
    expect(app.shows('id:rail-logo')).toBe(true);
    expect(app.shows('id:rail-hide-over')).toBe(false);
    expect(app.shows('id:drop-hide')).toBe(false);
    await shot(app, `rail-hide-after-${colorScheme}`);

    // and its switch brings it back
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
  }, 90000);
}
