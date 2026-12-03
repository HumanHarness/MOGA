// Every project is a window: opening another project from the start screen (全部工程) opens it in a window of its own and leaves
// this one on its project; opening it again brings that window forward instead of a second one. A New Window
// (Cmd/Ctrl+Shift+N) is a start screen of its own. The project windows open at quit come back at the next launch,
// and one closed does not.
// Windows need a desktop: nsh test test/windows.test.tsx (headless, as macOS). Live: `moga serve` on :8790.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const settings = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.setup': 'done' };
const projectWindows = (ids: string[]) => ids.filter((x) => x.startsWith('project-'));

test('a project opens in a window of its own, and comes back at the next launch', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, network: 'live', platform: 'macos', storage: settings });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-home');
  await app.waitFor('id:launch-back');

  // a new project: a window of its own, focused; this window goes back to its project
  const name = `窗口 ${Date.now() % 100000}`;
  await app.press('id:launch-new');
  await app.type('id:launch-field', name);
  await app.press('id:launch-go');
  await app.waitUntil(() => projectWindows(app.windowIds()).length === 1, { timeout: 10000 });
  const [win] = projectWindows(app.windowIds());
  expect(app.window(win!).state()?.focused).toBe(true);
  expect(app.window('main').state()?.focused).toBe(false);
  expect(app.shows('id:launcher')).toBe(false);
  expect(app.shows('text:Tobs teaser')).toBe(true);
  expect(JSON.parse(app.storage()['moga.windows'] ?? '[]')).toEqual([win!.slice('project-'.length)]);
  // the new project is empty: its window draws its own state, not the one it was opened from (no second stage)
  await app.waitFor('text:这个工程还没有合成', { timeout: 10000 });
  expect(app.count('id:stage-frame')).toBe(1);

  // opening it again from this window brings its window forward: no second one
  await app.press('id:rail-home >> nth=0');
  await app.waitFor(`label:打开工程 ${name}`, { timeout: 10000 });
  await app.press(`label:打开工程 ${name}`);
  await app.wait(300);
  expect(projectWindows(app.windowIds())).toEqual([win]);
  expect(app.window(win!).state()?.focused).toBe(true);

  // a new window: the start screen, in a window of its own
  await app.keyboard.press('mod+shift+n');
  await app.waitUntil(() => app.windowIds().some((x) => x.startsWith('window-')), { timeout: 5000 });

  // the next launch: the project's window opens again, behind the first
  const storage = app.storage();
  const again = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, network: 'live', platform: 'macos', storage });
  await again.waitFor('id:stage', { timeout: 20000 });
  await again.waitUntil(() => again.windowIds().includes(win!), { timeout: 10000 });
  expect(again.shows('text:Tobs teaser')).toBe(true);

  // closed, it is gone from the list and does not come back
  await again.window(win!).pressClose();
  expect(again.windowIds()).not.toContain(win);
  expect(JSON.parse(again.storage()['moga.windows'] ?? '[]')).toEqual([]);
  expect(again.windowIds()).toContain('main');
}, 90000);
