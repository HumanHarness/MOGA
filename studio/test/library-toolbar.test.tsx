// The library's toolbar: a search, a filter button whose menu holds the kinds, what kind of 素材 and which projects,
// and the grid/list switch as icons in the panel's header. Light and dark, the menu shut and open.
import { expect, open, test } from 'nsh/test';
import { libraryBesideChat } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const PH = 'after';
const out = (name: string) => `../out/toolbar/${PH}-${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`library toolbar ${colorScheme}`, async () => {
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
    await app.wait(1200);
    console.log('PANEL', JSON.stringify(app.layout('id:panel-library')));
    await app.screenshot(out(`library-${colorScheme}`));
    if (PH === 'before') {
      await app.press('id:kind-asset');
      await app.wait(600);
      await app.screenshot(out(`filtered-${colorScheme}`));
      return;
    }
    // the menu: kinds, then what kind of 素材 once 素材 is on, then which projects
    await app.press('id:library-filter');
    await app.waitFor('id:library-filters');
    await app.press('id:kind-asset');
    await app.waitFor('id:media-video');
    expect(app.shows('id:media-code')).toBe(false);
    expect(app.shows('id:media-web')).toBe(false);
    await app.wait(500);
    await app.screenshot(out(`filter-menu-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(400);
    // what is on shows under the search, each one a chip that takes it off
    await app.screenshot(out(`filtered-${colorScheme}`));
    await app.press('id:library-view-list');
    await app.wait(400);
    await app.screenshot(out(`list-${colorScheme}`));
    await app.press('label:移除 素材');
    await app.wait(300);
    expect(app.shows('id:active-filters')).toBe(false);
  }, 90000);
