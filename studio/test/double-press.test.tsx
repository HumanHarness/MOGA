// A double click (a double tap on an iPad) is counted from one press to the next, within half a second and a little room,
// so a relaxed double click on the preview still opens what is under it: the composition nested there (one level in, as
// a group in Figma), and a nested composition another names in its tab. A library card or row opens in its tab the same
// way. Against a running `moga serve` (port 8790) on the demo project with its nested compositions
// (node scripts/studio-seed.ts --nested). Pictures in out/studio-nsh/double-press-*.png.
// nsh test --target web test/double-press.test.tsx
import { open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/double-press-${name}.png`;
async function goTo(app: App, t: string) {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
  await app.wait(600);
}
/** Two presses on the middle of the frame, the second drifting a few points while down. The test agent takes about
 * 0.43 s from one press to the next: slower than the 350 ms the preview used to allow, as a relaxed double click or a
 * double tap is, but near enough the 500 ms allowed now that the agent's own pace sometimes runs over it, so the pair is
 * tried once more (after Escape lets go of what the first pair picked) before the test fails. */
async function relaxedDoubleOpens(app: App, selector: string) {
  for (let i = 0; i < 2; i++) {
    await app.drag('id:inspector', { x: 0, y: 0 });
    await app.drag('id:inspector', { x: 4, y: 3 });
    const opened = await app
      .waitUntil(() => app.shows(selector), { timeout: 4000 })
      .then(
        () => true,
        () => false,
      );
    if (opened) return;
    await app.keyboard.press('escape');
    await app.wait(300);
  }
  throw new Error(`a relaxed double click did not open ${selector}`);
}
async function openComposition(app: App, name: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', name);
  await app.waitFor(`id:palette-row-composition:${name}`, { timeout: 5000 });
  await app.press(`id:palette-row-composition:${name}`);
  await app.waitFor(`id:tab-composition-${name}`, { timeout: 5000 });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  // the stage has loaded (a time set before would be reset by the load)
  await app.wait(2000);
}
const launch = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.tabs': JSON.stringify({ width: 240 }),
      'moga.library-view': 'grid',
    },
  });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a relaxed double click on the frame goes into the composition there (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await openComposition(app, 'teaser');
    // 1 s into the teaser its intro plays: an element of it is under the middle, and the intro opens
    await goTo(app, '1');
    await app.screenshot(out(`teaser-${colorScheme}`));
    await relaxedDoubleOpens(app, 'id:tab-doc-layer:teaser##intro');
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.wait(1000);
    await app.screenshot(out(`intro-${colorScheme}`));

    // the reel at 5 s shows shot-two, a composition it names: a relaxed double click opens it in its tab
    await openComposition(app, 'reel');
    await goTo(app, '5');
    await relaxedDoubleOpens(app, 'id:tab-composition-shot-two');
    await app.wait(1000);
    await app.screenshot(out(`shot-two-${colorScheme}`));
  }, 120000);

  test(`a double press on a library card opens it in its tab (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    await app.waitFor('id:rail-library', { timeout: 30000 });
    await app.press('id:rail-library');
    await app.waitFor('id:card-media-media/coffee.webp', { timeout: 10000 });
    await app.press('id:card-media-media/coffee.webp >> text:coffee.webp');
    await app.press('id:card-media-media/coffee.webp >> text:coffee.webp');
    await app.waitFor('id:media-image', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`library-${colorScheme}`));
  }, 120000);
}
