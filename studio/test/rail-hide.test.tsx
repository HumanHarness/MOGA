// Taking switches off the rail: a switch's right-click menu takes it off, and its panel closes with it wherever it shows;
// the rail's blank space lists every switch, checked while it is on the rail, and puts one back (its panel stays
// closed until asked for). What is taken off is kept, and Ctrl/⌘ with a number counts only the switches still there.
// nsh test test/rail-hide.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

async function boot(hidden?: string[]) {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.onboarded': '1',
      'moga.setup': 'done',
      'moga.seen-version': '9.9.9',
      ...(hidden ? { 'moga.rail-hidden': JSON.stringify(hidden) } : {}),
    },
  });
  await app.waitFor('id:rail-preview', { timeout: 30000 });
  await app.wait(800);
  return app;
}
const labels = (app: Awaited<ReturnType<typeof open>>) => (app.menu() ?? []).map((m) => m.label);

test('rail: a switch taken off the rail closes its panel, and the blank space puts it back', async () => {
  const app = await boot();
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library', { timeout: 3000 });

  // the switch's own menu: off the rail, and the library showing on screen closes with it
  await app.rightClick('id:rail-library');
  await app.wait(200);
  expect(labels(app)).toContain('从控制栏隐藏');
  // the switch's menu alone, not the blank space's around it
  expect(labels(app)).not.toContain('在控制栏显示');
  await app.chooseMenuItem('从控制栏隐藏');
  await app.wait(300);
  expect(app.shows('id:rail-library')).toBe(false);
  expect(app.shows('id:panel-library')).toBe(false);

  // the blank space lists every switch, the library unchecked; the others' panels stay as they were
  expect(app.shows('id:panel-chat')).toBe(true);
  // a right-click lands at the rail's middle: at this size, blank between the switches and the cloud at its foot
  await app.rightClick('id:rail-blank');
  await app.wait(200);
  const shown = app.menu() ?? [];
  for (const name of ['在控制栏显示', '对话', '素材', '素材市场', '预览']) expect(shown.map((m) => m.label)).toContain(name);
  expect(shown.map((m) => m.label)).not.toContain('设置');

  // the conversation taken off from there: its panel closes too
  await app.chooseMenuItem('对话');
  await app.wait(300);
  expect(app.shows('id:rail-chat')).toBe(false);
  expect(app.shows('id:panel-chat')).toBe(false);

  // put back: the switch comes back where it was, its panel still closed until pressed
  await app.rightClick('id:rail-blank');
  await app.wait(200);
  await app.chooseMenuItem('素材');
  await app.wait(300);
  expect(app.shows('id:rail-library')).toBe(true);
  expect(app.shows('id:panel-library')).toBe(false);
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library', { timeout: 3000 });
}, 90000);

test('rail: what is taken off is kept, and the numbers count the switches still there', async () => {
  const app = await boot(['chat']);
  expect(app.shows('id:rail-chat')).toBe(false);
  expect(app.shows('id:rail-library')).toBe(true);
  // the conversation was first: the library is now the first switch
  await app.keyboard.press('mod+1');
  await app.waitFor('id:panel-library', { timeout: 3000 });
}, 90000);

test('rail: a panel in a window of its own closes with its switch', async () => {
  const app = await boot();
  await app.rightClick('id:rail-library');
  await app.chooseMenuItem('在独立窗口中打开');
  await app.waitFor('id:window-library');
  await app.rightClick('id:rail-library');
  await app.chooseMenuItem('从控制栏隐藏');
  await app.wait(300);
  expect(app.windowIds()).not.toContain('panel-library');
  expect(app.shows('id:panel-library')).toBe(false);
  expect(app.shows('id:rail-library')).toBe(false);
}, 90000);
