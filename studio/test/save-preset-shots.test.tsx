// The pictures of save-preset.test.tsx, light and dark: a layer's menu, the dialog it opens to save and to export its
// preset, and the graph view's list of presets. Against `node scripts/studio-bench.ts --project <a seeded demo>`:
// nsh test --target web test/save-preset-shots.test.tsx. They land in out/studio-nsh/save-preset-*.png.
import { test } from 'nsh/test';
import { quiet } from './place';
import { open, THEMES } from './studio';

const BADGE = 'id:tsx-layer-badge';

for (const colorScheme of THEMES)
  test(`a layer's preset from its menu (${colorScheme})`, async () => {
    const app = await open('./save-preset-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
    });
    const shot = async (name: string) => {
      await quiet(app);
      await app.wait(600);
      await app.screenshot(`../out/studio-nsh/save-preset-${name}-${colorScheme}.png`);
    };
    await app.waitFor('id:rail-timeline', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor(BADGE, { timeout: 20000 });
    await quiet(app);
    await app.hover(BADGE);
    await app.rightClick(BADGE);
    await shot('menu');
    await app.press('text:存成预设…');
    await app.waitFor('id:preset-dialog', { timeout: 5000 });
    await app.press('id:preset-takes-effects');
    await app.clear('id:preset-name');
    await app.type('id:preset-name', 'neon');
    await shot('save');
    await app.press('id:preset-done');
    await app.waitFor('id:export-success', { timeout: 10000 });
    await shot('saved');
    await app.hover(BADGE);
    await app.rightClick(BADGE);
    await app.press('text:导出预设…');
    await app.waitFor('id:preset-dialog', { timeout: 5000 });
    await shot('export');
    await app.press('id:preset-done');
    await app.waitUntil(() => !app.shows('id:preset-dialog'), { timeout: 20000 });
    await shot('exported');
  }, 180000);
