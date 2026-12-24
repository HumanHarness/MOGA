// The Home's projects: 最近 lists every one, the last opened first, in sections by when each was opened (today,
// yesterday, the past week, earlier); typing in the sidebar's search lists only the projects that match, whatever place
// is picked, and the sidebar stays where it is. 打开 offers a project folder or a .moga file.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.launcher': 'on', 'moga.settings': ZH };

for (const colorScheme of THEMES)
  test(`home projects: sections and search (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 1000, colorScheme, storage: READY });
    await app.waitFor('id:launch-recent', { timeout: 20000 });
    await app.press('id:home-nav-recent');
    await app.waitFor('id:launch-when-today');
    await app.wait(3000); // the launch's glide
    await app.screenshot(out(`launcher-sections-${colorScheme}`));
    // typing: no sections, only what matches; the sidebar stays where it was
    const y = (id: string) => app.layout(`id:${id}`)!.y;
    const before = [y('launch-search'), y('launch-new')];
    await app.type('id:launch-search', '片子');
    await app.waitFor('id:home-search');
    expect([y('launch-search'), y('launch-new')]).toEqual(before);
    expect(app.shows('id:launch-when-today')).toBe(false);
    await app.screenshot(out(`launcher-search-${colorScheme}`));
    await app.type('id:launch-search', '没有这个');
    await app.waitFor('id:launch-no-match');
    // 打开 offers a project folder or a .moga file over it
    await app.press('id:launch-open');
    await app.waitFor('id:launch-open-pack');
    expect(app.shows('id:launch-open-folder')).toBe(true);
    await app.screenshot(out(`launcher-open-${colorScheme}`));
    await app.press('id:launch-open');
    expect(app.shows('id:launch-open-choice')).toBe(false);
  }, 60000);
