// A project open in a window of its own is deleted from the first window's start screen: the question says its
// windows close; on yes its window closes, is not opened again at the next launch, and the project leaves the list.
// Windows need a desktop: nsh test test/delete-open-window.test.tsx (headless, as macOS). Live: `moga serve` on :8790.
import { expect, test } from 'nsh/test';
import { open } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const settings = { 'moga.settings': ZH };
const projectWindows = (ids: string[]) => ids.filter((x) => x.startsWith('project-'));

test('deleting a project open in another window closes that window', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, platform: 'macos', storage: settings });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-home');
  await app.waitFor('id:launch-back');
  await app.settled();

  // a new project, in a window of its own
  const name = `开着窗口 ${Date.now() % 100000}`;
  await app.press('id:launch-new');
  await app.type('id:launch-field', name);
  await app.press('id:launch-go');
  await app.waitUntil(() => projectWindows(app.windowIds()).length === 1, { timeout: 10000 });
  const [win] = projectWindows(app.windowIds());
  await app.settled();

  // the first window's start screen deletes it: the question says its windows close
  const row = `label:打开工程 ${name}`;
  await app.press('id:rail-home >> nth=0');
  await app.waitFor(row, { timeout: 10000 });
  // on the desktop the menu is the system's
  await app.rightClick(row);
  const item = (app.menu() ?? []).find((m) => m.label === '删除…');
  expect(item?.disabled ?? false).toBe(false);
  await app.chooseMenuItem('删除…');
  await app.waitFor('id:ask-first', { timeout: 3000 });
  expect(app.texts().some((t: string) => t.includes('它现在打开着：会先关闭它打开的所有窗口。'))).toBe(true);
  // the question shows in every window (ui/ask.tsx): answered in the first
  await app.press('id:ask-first-yes >> nth=0');

  // its window closes and is not opened again; the project leaves the list; the first window stays
  await app.waitUntil(() => !app.windowIds().includes(win!), { timeout: 10000 });
  await app.waitFor(row, { state: 'gone', timeout: 8000 });
  expect(app.windowIds()).toContain('main');
  expect(JSON.parse(app.storage()['moga.windows'] ?? '[]')).toEqual([]);
  expect(app.shows('id:launch-back')).toBe(true);
}, 90000);
