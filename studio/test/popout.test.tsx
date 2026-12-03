// A panel pops out of the layout into a window of its own from its handle's menu: a window the project's window owns.
// It leaves the layout as a hidden panel does, its rail switch brings that window to the front, and it docks back
// where it was from its menu, its button, or by closing the window. The preview stays in the layout.
// Windows need a desktop: nsh test test/popout.test.tsx (headless, as macOS).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('a panel pops out into its own window and docks back where it was', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:panel-chat', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library');
  const x = app.layout('id:handle-library')!.x;

  // the preview cannot pop out: its page is drawn once and kept
  await app.rightClick('id:handle-preview');
  expect((app.menu() ?? []).map((m) => m.label)).not.toContain('在独立窗口中打开');
  await app.closeMenu();

  // out: a window of its own, owned by the project's window; gone from the layout
  await app.rightClick('id:handle-library');
  await app.chooseMenuItem('在独立窗口中打开');
  await app.waitFor('id:window-library');
  expect(app.windowIds()).toContain('panel-library');
  expect(app.window('panel-library').state()).not.toBeNull();
  expect(app.shows('id:dock-library')).toBe(true);
  expect(app.shows('id:tabs-chat')).toBe(false);

  // its rail switch keeps it out (and brings its window forward)
  await app.press('id:rail-library');
  await app.wait(300);
  expect(app.windowIds()).toContain('panel-library');

  // back from its menu: where it was, a tab beside the conversation
  await app.rightClick('id:handle-library');
  expect((app.menu() ?? []).map((m) => m.label)).toEqual(['素材怎么用', '放回主窗口', '关闭']);
  await app.chooseMenuItem('放回主窗口');
  await app.wait(300);
  expect(app.windowIds()).not.toContain('panel-library');
  expect(Math.abs(app.layout('id:handle-library')!.x - x)).toBeLessThan(2);

  // out again, then the window's close button: back where it was too
  await app.rightClick('id:handle-library');
  await app.chooseMenuItem('在独立窗口中打开');
  await app.waitFor('id:window-library');
  await app.window('panel-library').pressClose();
  await app.wait(300);
  expect(app.windowIds()).not.toContain('panel-library');
  expect(app.shows('id:panel-library')).toBe(true);

  // out, then the dock button in its header
  await app.rightClick('id:handle-library');
  await app.chooseMenuItem('在独立窗口中打开');
  await app.waitFor('id:dock-library');
  await app.press('id:dock-library');
  await app.wait(300);
  expect(app.windowIds()).not.toContain('panel-library');
  expect(app.shows('id:panel-library')).toBe(true);
}, 120000);

test('a rail switch right-clicked opens, closes or pops out its panel', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:panel-chat', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library');

  // showing: close it, or a window of its own, then the header's moves
  await app.rightClick('id:rail-library');
  const shown = (app.menu() ?? []).map((m) => m.label);
  expect(shown.slice(0, shown.indexOf('关闭') + 2).slice(-2)).toEqual(['关闭', '在独立窗口中打开']);
  await app.chooseMenuItem('关闭');
  await app.wait(300);
  expect(app.shows('id:panel-library')).toBe(false);

  // not showing: open it
  await app.rightClick('id:rail-library');
  expect((app.menu() ?? []).map((m) => m.label)).toContain('打开');
  await app.chooseMenuItem('打开');
  await app.waitFor('id:panel-library');

  // straight into a window of its own, and back from the switch's menu
  await app.rightClick('id:rail-library');
  await app.chooseMenuItem('在独立窗口中打开');
  await app.waitFor('id:window-library');
  expect(app.windowIds()).toContain('panel-library');
  await app.rightClick('id:rail-library');
  expect((app.menu() ?? []).map((m) => m.label)).toContain('放回主窗口');
  await app.chooseMenuItem('放回主窗口');
  await app.wait(300);
  expect(app.windowIds()).not.toContain('panel-library');
  expect(app.shows('id:panel-library')).toBe(true);
}, 120000);
