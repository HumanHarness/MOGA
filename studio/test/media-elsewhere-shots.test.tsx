// Media only on another device (ops/media-machine.ts elsewhere): the preview of a composition that uses one says so,
// and the file's own tab (MediaWait) says where it is and why: the cloud space was full (with how much more it needs),
// or it was kept off the cloud. Light and dark, 简体中文. Against `moga serve` on a copy of examples/sample whose media.json says
// studio-take.webm is only on "MacBook Pro" (over-quota, 700 MB short) and app.webm kept there, both gone here.
// nsh test --target web test/media-elsewhere-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const scheme of ['light', 'dark'] as const)
  test(`media only on another device (${scheme})`, async () => {
    const out = (name: string) => `../out/studio-nsh/media-elsewhere/${name}-${scheme}.png`;
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme: scheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:open-composition-el-frame-long', { timeout: 15000 });
    // the composition that shows app.webm: its header chip says the file is only on another device
    await app.press('id:open-composition-el-frame-long');
    await app.waitFor('id:media-chip', { timeout: 15000 });
    await app.wait(2000);
    await app.screenshot(out('1-composition'));
  }, 120000);
