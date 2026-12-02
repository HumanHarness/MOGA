// Working across computers through files: a folder indexed in Settings lists the projects in it, and exporting puts a
// copy of this project there. Run against a freshly seeded demo, with /tmp/moga-shared-test made empty first.
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('index a folder and export the project into it', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-settings');
  await app.press('id:settings-nav-projects');
  await app.type('id:settings-folder', '/tmp/moga-shared-test');
  await app.submit('id:settings-folder');
  await app.waitFor('label:不再索引 /tmp/moga-shared-test', { timeout: 5000 });
  await app.wait(300);
  await app.screenshot(out('settings-folders-light'));
  await app.press('id:rail-projects');
  await app.press('id:project-export');
  await app.waitFor('id:notice >> text:导出到 /tmp/moga-shared-test/Tobs', { timeout: 10000 });
  await app.waitFor('text:在索引的文件夹里 · /tmp/moga-shared-test/Tobs', { timeout: 5000 });
  await app.screenshot(out('projects-exported-light'));
}, 60000);
