// The library's top row (添加素材 split button, 导出) and the drop hint, light and dark; a double click opens a card.
import { expect, open, test } from 'nsh/test';
import { pickFilter } from './place';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const PH = process.env.PHASE ?? 'after';
const out = (name: string) => `../out/lib/${PH}-${name}.png`;
const STORAGE = {
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  'moga.seen-version': '9.9.9',
  'moga.onboarded': '1',
  'moga.setup': 'done',
  'moga.library-view': 'grid',
};
for (const colorScheme of ['light', 'dark'] as const)
  test(`library ${colorScheme}`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: STORAGE });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    expect(app.shows('id:rail-projects')).toBe(false);
    await app.press('id:rail-library');
    await app.waitFor('id:library-actions');
    await app.wait(1500);
    await app.screenshot(out(`library-${colorScheme}`));
    await app.press('id:import-more');
    await app.wait(400);
    await app.screenshot(out(`add-menu-${colorScheme}`));
    await app.keyboard.press('escape');
    // nothing picked, nothing to export: what goes out of the whole project is the control bar's 工程 menu
    expect(app.shows('id:library-export')).toBe(false);
    await app.press('id:project-menu');
    await app.wait(400);
    await app.screenshot(out(`project-menu-${colorScheme}`));
    await app.keyboard.press('escape');
    // a card: a press picks it (a sound plays in place), a double click opens it in a tab
    await pickFilter(app, 'kind-asset');
    await app.waitFor('id:card-open-media-media/music.mp3', { timeout: 5000 });
    expect(app.shows('id:media-sound')).toBe(false);
    await app.press('id:card-open-media-media/music.mp3');
    await app.waitFor('label:暂停 music.mp3', { timeout: 5000 });
    expect(app.shows('id:media-sound')).toBe(false);
    await app.press('id:card-open-media-media/music.mp3');
    await app.press('id:card-open-media-media/music.mp3');
    await app.waitFor('id:media-sound', { timeout: 5000 });
    await app.screenshot(out(`double-${colorScheme}`));
    await pickFilter(app, 'kind-asset');
    // 全部工程: the start screen holds every project, and the way back
    await app.press('id:rail-home');
    await app.waitFor('id:launch-back');
    await app.wait(600);
    await app.screenshot(out(`launcher-${colorScheme}`));
    await app.press('id:launch-back');
  }, 90000);
