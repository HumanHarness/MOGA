// Filing the library by hand: 新建文件夹 makes a folder at once, named 新建文件夹 (新建文件夹 1 when that is taken), its
// name open to type over; a row dragged onto a folder moves into it, and dragged onto the composer it does nothing
// (@ references it). Light and dark. nsh test --target web test/library-organize.test.tsx, freshly seeded.
import { expect, open, test } from 'nsh/test';
import { dragTo, libraryBesideChat } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/organize/after-${name}.png`;
const mid = (r: { x: number; y: number; width: number; height: number }) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

for (const colorScheme of ['light', 'dark'] as const)
  test(`library organize ${colorScheme}`, async () => {
    // each run moves its own card: both share one project
    const name = colorScheme === 'light' ? 'aurora.webp' : 'coffee.webp';
    const card = `id:card-open-media-media/${name}`;
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1300,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await libraryBesideChat(app);
    await app.waitFor('id:library-grid', { timeout: 10000 });
    console.log('PANEL', JSON.stringify(app.layout('id:panel-library')));
    // the folder is there at once, its name selected to type over
    await app.press('id:new-folder');
    await app.waitFor('id:folder-name', { timeout: 5000 });
    // the project is shared by both runs: the first free one of 新建文件夹, 新建文件夹 1, …
    const first = app.value('id:folder-name')!;
    expect(/^新建文件夹( \d+)?$/.test(first)).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`new-folder-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitFor(`id:folder-${first}`, { timeout: 5000 });
    // a second one takes the next free name, and a typed name renames it
    await app.press('id:new-folder');
    await app.waitFor('id:folder-name', { timeout: 5000 });
    await app.wait(500);
    const second = app.value('id:folder-name')!;
    expect(second).toBe(`新建文件夹 ${first === '新建文件夹' ? 1 : Number(first.split(' ')[1]) + 1}`);
    await app.clear('id:folder-name');
    await app.type('id:folder-name', `卡片${colorScheme}`);
    await app.keyboard.press('enter');
    await app.waitFor(`id:folder-卡片${colorScheme}`, { timeout: 5000 });
    expect(app.shows(`id:folder-${second}`)).toBe(false);
    // dragged onto a folder: it moves in
    await dragTo(app, card, mid(app.layout(`id:folder-卡片${colorScheme}`)!));
    await app.wait(1200);
    await app.screenshot(out(`moved-${colorScheme}`));
    expect(app.shows(card)).toBe(false);
    await app.press(`id:folder-卡片${colorScheme}`);
    await app.waitFor(card, { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`in-folder-${colorScheme}`));
    // and back out, onto the path's top
    await dragTo(app, card, mid(app.layout('id:crumb-top')!));
    await app.wait(800);
    expect(app.shows(card)).toBe(false);
    // dragged onto the composer: nothing is referenced
    await app.press('id:crumb-top');
    await app.waitFor(card, { timeout: 5000 });
    await dragTo(app, card, mid(app.layout('id:composer')!));
    expect(app.shows(`id:composer >> label:引用 ${name}`)).toBe(false);
  }, 120000);
