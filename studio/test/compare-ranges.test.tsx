// Comparing a version: the play bar lights where the two versions play differently, each stretch in what happened
// there: an element added green, one gone (or cut short) red, one that moves or looks otherwise amber; not each
// element's whole span. On a desktop window and an iPad-sized one, light and dark.
// nsh test --target web test/compare-ranges.test.tsx, against `moga serve` on 8790 with node scripts/studio-seed-diff.ts.
import { expect, open, test } from 'nsh/test';
import { closePanel } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const SIZES = { desktop: { width: 1440, height: 900 }, ipad: { width: 1180, height: 820 } } as const;

for (const [size, box] of Object.entries(SIZES))
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the changes' stretches on the play bar, by kind (${size}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        ...box,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage', { timeout: 15000 });
      await app.wait(2000);
      await app.press('id:rail-history');
      await app.waitFor('id:history', { timeout: 10000 });
      await app.wait(1000);
      await app.waitFor('id:stage-before', { timeout: 10000 });
      await app.waitUntil(() => app.count('id:playbar-range') > 0, { timeout: 10000 });
      // the preview alone, so the play bar has its width
      await closePanel(app, 'history');
      await closePanel(app, 'chat');
      await app.wait(2500);
      // the newest version opens on its own; several stretches lit, not one bar over the whole film
      expect(app.count('id:playbar-range')).toBeGreaterThan(2);
      await app.screenshot(out(`compare-ranges-${size}-${colorScheme}`));
    }, 90000);
  }
