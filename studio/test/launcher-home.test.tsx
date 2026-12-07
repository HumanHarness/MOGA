// The Home once it is set up, laid out as a file browser: the sidebar (MOGA and Settings, who is signed in, the search,
// 首页 / 最近 / 素材市场, the folders projects are kept in, the cloud and organizations, 新建工程 and 打开) and what it
// picked, projects as cover cards. Each place, the search, a card's menu with 移动到, and 新建工程's places; wide and
// narrow, light and dark. Against a `moga serve` whose MOGA home indexes a folder or two (MOGA_SERVER).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const) {
  test(`home places (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-new', { timeout: 20000 });
    for (const id of ['new', 'open', 'search', 'settings']) expect(app.shows(`id:launch-${id}`)).toBe(true);
    await app.wait(3000); // the launch's glide, the projects and the Hub's answers
    await app.screenshot(out(`home-1440-${colorScheme}`));
    await app.press('id:home-nav-recent');
    await app.waitFor('id:home-recent');
    await app.wait(800);
    await app.screenshot(out(`home-recent-${colorScheme}`));
    if (app.shows('id:home-folder-客户项目')) {
      await app.press('id:home-folder-客户项目');
      await app.waitFor('id:home-folder');
      await app.wait(800);
      await app.screenshot(out(`home-folder-${colorScheme}`));
    }
    await app.press('id:home-nav-market');
    await app.waitFor('id:home-market');
    await app.wait(2500);
    await app.screenshot(out(`home-market-${colorScheme}`));
    await app.press('id:home-nav-cloud');
    await app.waitFor('id:home-cloud');
    await app.wait(500);
    await app.screenshot(out(`home-cloud-${colorScheme}`));
    // the search lists what matches, whatever place is picked
    await app.type('id:launch-search', '数据');
    await app.waitFor('id:home-search');
    await app.wait(500);
    await app.screenshot(out(`home-search-${colorScheme}`));
    await app.type('id:launch-search', '');
    // 新建工程: a name and a place, the picked place on a tonal fill
    await app.press('id:home-nav-home');
    await app.press('id:launch-new');
    await app.waitFor('id:launch-field');
    await app.type('id:launch-field', '新品发布');
    await app.wait(400);
    await app.screenshot(out(`home-new-${colorScheme}`));
  }, 90000);

  test(`home narrow (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 420, height: 860, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-new', { timeout: 20000 });
    expect(app.shows('id:home-sidebar')).toBe(false);
    await app.wait(3000);
    await app.screenshot(out(`home-narrow-${colorScheme}`));
  }, 60000);
}
