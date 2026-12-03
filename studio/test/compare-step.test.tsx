// Comparing a whole step: from the history, the compare tab plays the whole composition as the step found it and as it
// left it, unchanged parts and each side's own length included, with where the changes lie drawn on the timeline;
// one element is looked at alone when it is pressed in the list, and pressed again it is the whole step once more.
// nsh test --target web test/compare-step.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';
import { compareSetting } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the demo's agent remakes the teaser (examples/showcase) and makes the end logo bigger; either is a step to look at
const STEP = '换成实拍素材、纹理和光效，镜头慢推';
const HEADLINE = 'c:teaser/intro/headline';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a whole step, before and after (${colorScheme})`, async () => {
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
    await app.press('id:rail-history');
    await app.waitFor('id:history', { timeout: 10000 });
    await app.press(`text:${STEP}`);
    // the whole step: both versions whole, the changes' stretches on the timeline
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.waitFor('id:compare-span-after', { timeout: 10000 });
    await app.wait(3000);
    await app.screenshot(out(`compare-step-${colorScheme}`));
    // the corner labels turn off, to see the frames' corners, and back on
    await app.press('id:compare-labels');
    await app.wait(800);
    await app.screenshot(out(`compare-step-no-labels-${colorScheme}`));
    await app.press('id:compare-labels');
    await compareSetting(app, 'look-wipe');
    await app.wait(2500);
    await app.screenshot(out(`compare-step-wipe-${colorScheme}`));
    await compareSetting(app, 'look-side');
    // one element of the step, pressed in the step's list; pressed again in the panel, back to the whole step
    await app.scroll('id:history', 400);
    await app.press(`id:version-unit-${HEADLINE}`);
    await app.wait(2500);
    await app.screenshot(out(`compare-step-element-${colorScheme}`));
    await app.press(`id:review-unit-${HEADLINE}`);
    await app.waitFor('id:compare-span-after', { timeout: 10000 });
  }, 90000);
}
