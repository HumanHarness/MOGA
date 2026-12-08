// The library's top without the project's name, and the 工程 menu's 工程设置… dialog (project-settings.tsx), light
// and dark: its name and 简介 are changed there and saved in moga.json (project_settings).
// Against `moga serve --project <a copy of examples/tobs>`:
// nsh test --target web test/project-settings-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`project settings ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
    });
    await app.waitFor('id:stage-frame', { timeout: 20000 });
    if (!app.shows('id:project-menu')) await app.press('id:rail-library');
    await app.waitFor('id:project-menu', { timeout: 15000 });
    await app.wait(800);
    // at the top of the library, no path and no project name
    expect(app.shows('id:crumbs')).toBe(false);
    await app.screenshot(out(`library-top-${colorScheme}`));
    await app.press('id:project-menu');
    await app.waitFor('label:工程设置…', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`project-menu-settings-${colorScheme}`));
    await app.press('label:工程设置…');
    await app.waitFor('id:project-settings-name', { timeout: 5000 });
    await app.waitUntil(() => app.value('id:project-settings-name') === 'Tobs', { timeout: 5000 });
    await app.clear('id:project-settings-about');
    await app.type('id:project-settings-about', '一支 30 秒的 Tobs 发布预告，给社交媒体用。');
    await app.wait(300);
    await app.screenshot(out(`project-settings-${colorScheme}`));
    await app.clear('id:project-settings-name');
    await app.type('id:project-settings-name', `Tobs 预告 ${colorScheme}`);
    await app.press('id:project-settings-save');
    await app.waitUntil(() => !app.shows('id:project-settings-name'), { timeout: 5000 });
    // opened again, it shows what was saved
    await app.press('id:project-menu');
    await app.press('label:工程设置…');
    await app.waitUntil(() => app.value('id:project-settings-name') === `Tobs 预告 ${colorScheme}`, { timeout: 5000 });
    expect(app.value('id:project-settings-about')).toBe('一支 30 秒的 Tobs 发布预告，给社交媒体用。');
    // back as it was, for the next run
    await app.clear('id:project-settings-name');
    await app.type('id:project-settings-name', 'Tobs');
    await app.clear('id:project-settings-about');
    await app.press('id:project-settings-save');
    await app.waitUntil(() => !app.shows('id:project-settings-name'), { timeout: 5000 });
  }, 120000);
