// The start screen's menus, light and dark, at a desktop's size and an iPad's: a right click (or a held finger) on a
// project's card in 最近 offers open, rename, duplicate, its folder and id, taking it off the list and deleting it; deleting
// asks first, naming the project and what goes with it; 取消 keeps it, and 删除 takes it off disk and off the list. The
// project opened last, loaded behind the start screen at launch, is in no window: it is deleted as any other. A project
// the window was in, left for the start screen, is deleted from here too: the question says its windows close, and
// on yes the window lets go of it (no way back to it) and it leaves the list. Pictures land in out/home-menus/.
// Against a running `moga serve` whose MOGA home lists, beside the project it serves, the projects 留着的片子,
// 删掉的片子-light, 删掉的片子-dark and 开着的片子-<desktop|ipad>-<light|dark> (`moga new_project <name>` with the
// same MOGA_HOME):
//   nsh test --target web test/home-menus.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };
const out = (name: string) => `../out/home-menus/${name}.png`;
const row = (name: string) => `label:打开工程 ${name}`;
/** Where a finger is held on a row: the row's inside, which hears long presses while the row takes taps. */
const held = (name: string) => `${row(name)} >> id:launch-project-hold`;

for (const size of [
  { id: 'desktop', width: 1440, height: 900 },
  { id: 'ipad', width: 1180, height: 820 },
] as const)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`start screen project menu ${size.id} ${colorScheme}`, async () => {
      const app = await open('../App.tsx', { locale: 'zh-CN', width: size.width, height: size.height, colorScheme, network: 'live', storage: READY });
      await app.waitFor('id:launch-recent', { timeout: 20000 });
      // 最近: every project, as cards (首页 shows two rows of them)
      await app.press('id:home-nav-recent');
      await app.waitFor('id:home-recent');
      await app.wait(3000); // the launch's zoom
      const shot = (what: string) => app.screenshot(out(`${what}-${size.id}-${colorScheme}`));

      // a held finger opens the same menu a right click does
      if (size.id === 'ipad') await app.longPress(held('留着的片子'));
      else await app.rightClick(row('留着的片子'));
      await app.waitFor('text:创建副本…', { timeout: 3000 });
      expect(app.shows('text:重命名')).toBe(true);
      expect(app.shows('text:复制文件夹路径')).toBe(true);
      expect(app.shows('text:从列表移除')).toBe(true);
      await app.wait(300);
      await shot('menu');
      // deleting asks first, naming the project and what goes; 取消 keeps it
      await app.press('text:删除…');
      await app.waitFor('id:ask-first', { timeout: 3000 });
      expect(app.shows('text:删除工程「留着的片子」？')).toBe(true);
      await app.wait(400);
      await shot('delete-ask');
      await app.press('id:ask-first-no');
      await app.wait(400);
      expect(app.shows(row('留着的片子'))).toBe(true);

      // the project opened last (the one the server serves, loaded behind the start screen) is in no window: its menu
      // deletes it as any other, without closing anything
      if (size.id === 'ipad') await app.longPress(held('Tobs'));
      else await app.rightClick(row('Tobs'));
      await app.waitFor('text:删除…', { timeout: 3000 });
      expect(app.enabled('text:删除…')).toBe(true);
      expect(app.enabled('text:从列表移除')).toBe(true);
      await app.wait(300);
      await shot('last-project');
      await app.press('text:删除…');
      await app.waitFor('id:ask-first', { timeout: 3000 });
      expect(app.shows('text:删除工程「Tobs」？')).toBe(true);
      expect(app.texts().some((t: string) => t.includes('它现在打开着'))).toBe(false);
      await app.press('id:ask-first-no');
      await app.wait(400);
      expect(app.shows(row('Tobs'))).toBe(true);

      // a project the window was in, left for the start screen: deleting it says its windows close, and does
      const opened = `开着的片子-${size.id}-${colorScheme}`;
      if (!app.shows(row(opened))) await app.press('id:launch-all');
      await app.press(row(opened));
      await app.waitFor('id:rail-home', { timeout: 20000 });
      await app.press('id:rail-home');
      await app.waitFor('id:launch-back', { timeout: 5000 });
      if (size.id === 'ipad') await app.longPress(held(opened));
      else await app.rightClick(row(opened));
      await app.waitFor('text:删除…', { timeout: 3000 });
      expect(app.enabled('text:删除…')).toBe(true);
      await app.press('text:删除…');
      await app.waitFor('id:ask-first', { timeout: 3000 });
      expect(app.texts().some((t: string) => t.includes('它现在打开着：会先关闭它打开的所有窗口。'))).toBe(true);
      await app.wait(400);
      await shot('delete-open-ask');
      await app.press('id:ask-first-yes');
      await app.waitFor(row(opened), { state: 'gone', timeout: 8000 });
      await app.waitFor('id:launch-note', { timeout: 3000 });
      expect(app.shows(`text:已把「${opened}」移到回收站`)).toBe(true);
      expect(app.shows('id:launch-back')).toBe(false);
      expect(app.shows(row('留着的片子'))).toBe(true);
      await app.wait(300);
      await shot('deleted-open');

      // a Marketplace project in 发现项目 (when the Hub answers): open a copy, or copy its page
      if (app.shows('text:MOGA 样例工程')) {
        await app.rightClick('text:MOGA 样例工程');
        await app.waitFor('text:复制链接', { timeout: 3000 });
        await app.wait(300);
        await shot('explore');
        await app.keyboard.press('Escape');
        await app.wait(300);
      }

      // said yes: its folder goes to the computer's Trash (Linux's here: 回收站) and it leaves the list
      if (size.id === 'desktop') {
        const name = `删掉的片子-${colorScheme}`;
        await app.rightClick(row(name));
        await app.waitFor('text:删除…', { timeout: 3000 });
        await app.press('text:删除…');
        await app.waitFor('id:ask-first', { timeout: 3000 });
        expect(app.shows('text:移到回收站')).toBe(true);
        await app.press('id:ask-first-yes');
        await app.waitFor(row(name), { state: 'gone', timeout: 5000 });
        await app.waitFor('id:launch-note', { timeout: 3000 });
        expect(app.shows(`text:已把「${name}」移到回收站`)).toBe(true);
        expect(app.shows(row('留着的片子'))).toBe(true);
        await app.wait(300);
        await shot('deleted');
      }
    }, 90_000);
