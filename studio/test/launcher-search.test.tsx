// The start screen's project list: the last opened first, in sections by when each was opened (today, yesterday, the
// past week, earlier); typing in its search drops the sections and lists only the projects that match.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen projects: sections and search (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 1000, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-recent', { timeout: 20000 });
    expect(app.shows('id:launch-when-today')).toBe(true);
    await app.wait(3000); // the launch's zoom
    await app.screenshot(out(`launcher-sections-${colorScheme}`));
    // the list grows downwards: the search field and the ways in stay where they were
    const y = (id: string) => app.layout(`id:${id}`)!.y;
    const before = [y('launch-search'), y('launch-sample')];
    await app.press('id:launch-all');
    await app.wait(300);
    expect([y('launch-search'), y('launch-sample')]).toEqual(before);
    expect(app.shows('id:launch-when-older')).toBe(true);
    await app.screenshot(out(`launcher-sections-all-${colorScheme}`));
    // typing: no sections, only what matches
    await app.type('id:launch-search', '新品');
    await app.wait(300);
    expect([y('launch-search'), y('launch-sample')]).toEqual(before);
    expect(app.shows('id:launch-when-today')).toBe(false);
    await app.screenshot(out(`launcher-search-${colorScheme}`));
    await app.type('id:launch-search', '没有这个');
    await app.waitFor('id:launch-no-match');
    // 打开工程 is one way in that offers a project folder or a .moga file under it
    await app.press('id:launch-open');
    await app.waitFor('id:launch-open-pack');
    expect(app.shows('id:launch-open-folder')).toBe(true);
    await app.screenshot(out(`launcher-open-${colorScheme}`));
    await app.press('id:launch-open');
    expect(app.shows('id:launch-open-choice')).toBe(false);
  }, 60000);
