// The project settings' 色彩管理 (project-colour.tsx), light and dark: MOGA's built-in colour management, or an
// OpenColorIO config with its working space, as the project has it. Against `moga serve --project <a copy of
// examples/tobs>`, before and after `moga set_project_colour engine/fixture/ocio/mini-v1 --working ACEScg` there:
// nsh test --target web test/project-colour-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`project colour ${colorScheme}`, async () => {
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
    await app.press('id:project-menu');
    await app.press('label:工程设置…');
    await app.waitFor('id:project-colour-mode', { timeout: 10000 });
    await app.wait(800);
    const config = app.shows('id:project-colour-working');
    await app.screenshot(out(`project-colour-${config ? 'config' : 'built-in'}-${colorScheme}`));
    if (config) {
      await app.press('id:project-colour-working');
      await app.wait(500);
      await app.screenshot(out(`project-colour-working-${colorScheme}`));
    }
  }, 120000);
