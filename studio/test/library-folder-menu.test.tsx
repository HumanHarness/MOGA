// A library folder by hand: 新建文件夹 opens its name to type, and a click anywhere else keeps the name typed (as
// Enter does); its right-click menu opens, renames (asking for the name), moves and removes it (what it holds moves up a level, nothing is
// deleted). Light and dark. nsh test --target web test/library-folder-menu.test.tsx, freshly seeded.
import { expect, open, test } from 'nsh/test';
import { libraryBesideChat } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/organize/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a folder is named by clicking away, and its menu renames and removes it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await libraryBesideChat(app);
    await app.waitFor('id:library-grid', { timeout: 10000 });
    const named = `镜头${colorScheme}`;
    await app.press('id:new-folder');
    await app.waitFor('id:folder-name', { timeout: 5000 });
    await app.wait(300);
    await app.clear('id:folder-name');
    await app.type('id:folder-name', named);
    // a click somewhere else, no Enter: the folder takes the name typed
    await app.press('id:library-filter');
    await app.keyboard.press('escape');
    await app.waitFor(`id:folder-${named}`, { timeout: 5000 });
    expect(app.shows('id:folder-name')).toBe(false);

    // its menu: open, rename, move, publish, delete
    await app.rightClick(`id:folder-${named}`);
    await app.waitFor(`id:menu-rename-folder-${named}`, { timeout: 5000 });
    expect(app.shows(`id:menu-open-folder-${named}`)).toBe(true);
    expect(app.shows(`id:menu-delete-folder-${named}`)).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`folder-menu-${colorScheme}`));
    await app.press(`id:menu-rename-folder-${named}`);
    await app.waitFor('id:ask-name', { timeout: 5000 });
    expect(app.value('id:ask-name')).toBe(named);
    await app.clear('id:ask-name');
    await app.type('id:ask-name', `${named}2`);
    await app.press('id:ask-first-yes');
    await app.waitFor(`id:folder-${named}2`, { timeout: 5000 });

    // removed, after a yes: nothing in it is deleted
    await app.rightClick(`id:folder-${named}2`);
    await app.waitFor(`id:menu-delete-folder-${named}2`, { timeout: 5000 });
    await app.press(`id:menu-delete-folder-${named}2`);
    await app.waitFor('id:ask-first', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`folder-delete-ask-${colorScheme}`));
    await app.press('id:ask-first-yes');
    await app.waitUntil(() => !app.shows(`id:folder-${named}2`), { timeout: 5000 });
  }, 120000);
