// PROTOTYPE: the 历史 rows, as they are and in three compact looks (moga.history-row), light and dark. Looks only.
// nsh test --target web test/history-rows.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const look of ['now', 'a', 'b', 'c'])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`history rows ${look} (${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.history-row': look },
      });
      await app.waitFor('id:stage', { timeout: 15000 });
      if (!app.shows('id:history')) await app.press('id:rail-history');
      await app.waitFor('id:review-chip', { timeout: 15000 });
      await app.wait(1500);
      await app.screenshot(out(`history-row-${look}-${colorScheme}`));
    }, 60000);
