// Comparing a whole version: from History in the preview header, the composition's own tab goes into compare mode and
// plays the whole composition as the version found it and as it left it, unchanged parts and each side's own length
// included; the compare bar over the play bar sets how the two are looked at, and the play bar lights up where the
// changes lie.
// nsh test --target web test/compare-step.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { compareSetting, openVersion } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the demo's agent remakes the teaser (examples/showcase)
const STEP = '换成实拍素材、纹理和光效，镜头慢推';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a whole version, before and after (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(3000);
    await openVersion(app, STEP);
    // the whole version in the composition's own tab: both sides whole, the changes' stretches lit on the play bar
    expect(app.count('id:tab-handle-composition-teaser')).toBe(1);
    await app.waitFor('id:compare-bar', { timeout: 10000 });
    await app.waitUntil(() => app.count('id:playbar-range') > 0, { timeout: 10000 });
    await app.wait(3000);
    await app.screenshot(out(`compare-step-${colorScheme}`));
    // the corner labels turn off, to see the frames' corners, and back on
    await app.press('id:compare-labels');
    await app.wait(800);
    await app.screenshot(out(`compare-step-no-labels-${colorScheme}`));
    await app.press('id:compare-labels');
    await compareSetting(app, 'look-wipe');
    await app.waitFor('id:compare-wipe', { timeout: 5000 });
    await app.wait(2500);
    await app.screenshot(out(`compare-step-wipe-${colorScheme}`));
    await compareSetting(app, 'look-side');
    expect(app.shows('id:compare-side')).toBe(true);
    // ✕ on the compare bar: the tab back to itself
    await app.press('id:diff-close');
    await app.waitUntil(() => !app.shows('id:stage-before'), { timeout: 5000 });
    expect(app.shows('id:compare-bar')).toBe(false);
  }, 90000);
}
