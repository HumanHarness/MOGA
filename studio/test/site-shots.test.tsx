// Pictures of a website kept for its look: the library's 网站 素材, and @ in the composer.
// nsh test --target web test/site-shots.test.tsx, against the seeded demo with a site added (add_site).
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/codebase/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`site (${colorScheme})`, async () => {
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
    await app.type('id:composer', '照这个官网的风格做一个 15 秒宣传片 @tobs-s');
    await app.wait(1500);
    await app.screenshot(out(`site-mention-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.wait(800);
    await app.screenshot(out(`site-picked-${colorScheme}`));
    await app.clear('id:composer');
    await app.press('id:rail-library');
    await app.waitFor('id:browser', { timeout: 10000 });
    await pickFilter(app, 'kind-asset');
    await app.press('id:import-more');
    await app.press('label:添加文件夹引用（代码仓库）…');
    await app.type('id:codebase-path', 'https://deepseekbot.app');
    await app.wait(1000);
    await app.screenshot(out(`site-library-${colorScheme}`));
  }, 90000);
