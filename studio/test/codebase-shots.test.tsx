// Before / after pictures of codebases in the library and @ in the composer.
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/codebase/${name}.png`;
const AFTER = true;
// nsh test --target web test/codebase-shots.test.tsx, against the seeded demo with a codebase linked (link_codebase).

for (const colorScheme of ['light', 'dark'] as const)
  test(`codebase (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:composer', { timeout: 20000 });
    await app.wait(1500);
    // @ a file: the composer list
    await app.type('id:composer', '@composer');
    await app.wait(1500);
    await app.screenshot(out(`mention-file-${colorScheme}`));
    await app.clear('id:composer');
    await app.type('id:composer', '@ui/chat');
    await app.wait(1500);
    await app.screenshot(out(`mention-folder-${colorScheme}`));
    if (AFTER) {
      // take the folder, then a file: both wait in the composer as references
      await app.keyboard.press('enter');
      await app.type('id:composer', '照这个文件夹里的组件，再参考 @composer.tsx');
      await app.wait(1500);
      await app.keyboard.press('enter');
      await app.wait(800);
      await app.screenshot(out(`picked-${colorScheme}`));
    }
    await app.clear('id:composer');
    // the library, 素材
    await app.press('id:rail-library');
    await app.waitFor('id:browser', { timeout: 10000 });
    await pickFilter(app, 'kind-asset');
    await app.wait(1200);
    await app.screenshot(out(`library-${colorScheme}`));
    if (AFTER) {
      await app.wait(1000);
      await app.press('id:import-more');
      await app.press('label:添加文件夹引用（代码仓库）…');
      await app.wait(600);
      await app.screenshot(out(`library-code-${colorScheme}`));
    }
  }, 90000);
