// Marks on a stretch keep it as a clip: the feedback panel plays the draft as it looked when it was judged.
// nsh test --target web test/clips.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the feedback panel plays a mark's clip (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:rail-history');
    await app.press('id:history-filter-feedback');
    await app.waitFor('label:播放当时的片段', { timeout: 10000 });
    await app.press('label:播放当时的片段 >> nth=0');
    await app.waitFor('label:停止播放片段', { timeout: 5000 });
    await app.wait(1500);
    await app.screenshot(out(`clips-${colorScheme}`));
  }, 60000);
