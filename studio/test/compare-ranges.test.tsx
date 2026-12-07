// Comparing a version: the play bar lights where the two versions play differently, each stretch in what happened
// there: an element added green, one gone (or cut short) red, one that moves or looks otherwise amber; not each
// element's whole span. The version is opened from History in the preview header, in compare mode on the composition's
// own tab. On a desktop window and an iPad-sized one, light and dark.
// nsh test --target web test/compare-ranges.test.tsx, against `moga serve` on 8790 with node scripts/studio-seed-diff.ts.
import { expect, open, test } from 'nsh/test';
import { closePanel, openVersion } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the newest version: one agent commit, worded by its operation (it has no message of its own)
const NEWEST = '改合成 teaser';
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
      await openVersion(app, NEWEST);
      await app.waitUntil(() => app.count('id:playbar-range') > 0, { timeout: 10000 });
      // the preview alone, so the play bar has its width
      await closePanel(app, 'chat');
      await app.wait(2500);
      // several stretches lit, not one bar over the whole film
      expect(app.count('id:playbar-range')).toBeGreaterThan(2);
      await app.screenshot(out(`compare-ranges-${size}-${colorScheme}`));
      // the element list shows only what the version changed (a nested composition with a change inside counts), the
      // rest a press away; a press on one takes the playhead to where its change starts playing: badge, added at 3.867 s
      await app.waitFor('id:element-row-team', { timeout: 5000 });
      expect(app.shows('id:element-row-action')).toBe(false);
      expect(app.shows('id:element-diff-rest')).toBe(true);
      await app.press('id:element-row-team');
      await app.waitFor('text:0:03.87', { timeout: 5000 });
      await app.wait(1500);
      await app.screenshot(out(`compare-ranges-jump-${size}-${colorScheme}`));
    }, 90000);
  }
