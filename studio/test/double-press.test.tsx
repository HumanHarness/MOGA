// A double click (a double tap on an iPad) is counted from one press to the next, within half a second and a little room,
// so a relaxed double click on the preview still goes into what is under it: one level into a group, as in Figma, and an
// element that holds nothing opens alone in a tab. A library card or row opens in its tab the same way. Against a running `moga serve` (port 8790) on the demo project with its nested compositions
// (node scripts/studio-seed.ts --nested). Pictures in out/studio-nsh/double-press-*.png.
// nsh test --target web test/double-press.test.tsx
import { test } from 'nsh/test';
import { open, THEMES, type Studio } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/double-press-${name}.png`;
async function goTo(app: Studio, t: string) {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
  await app.wait(2500); // drawn there, by a software GPU too
}
/** Two presses on the middle of the frame, the second drifting a few points while down. The test agent takes about
 * 0.43 s from one press to the next: slower than the 350 ms the preview used to allow, as a relaxed double click or a
 * double tap is, but near enough the 500 ms allowed now that the agent's own pace sometimes runs over it, so the pair is
 * tried once more before the test fails. */
async function relaxedDouble(app: Studio, done: () => boolean, what: string) {
  for (let i = 0; i < 2; i++) {
    await app.drag('id:inspector', { x: 0, y: 0 });
    await app.drag('id:inspector', { x: 4, y: 3 });
    const did = await app.waitUntil(done, { timeout: 8000 }).then(
      () => true,
      () => false,
    );
    if (did) return;
  }
  throw new Error(`a relaxed double click did not ${what}`);
}
async function openComposition(app: Studio, name: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', name);
  await app.waitFor(`id:palette-row-composition:${name}`, { timeout: 5000 });
  await app.press(`id:palette-row-composition:${name}`);
  await app.waitFor(`id:tab-tsx-compositions/${name}.tsx`, { timeout: 5000 });
  await app.staged({ timeout: 20000 });
  // the stage has loaded (a time set before would be reset by the load)
  await app.wait(2000);
}
const launch = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    storage: {
      'moga.settings': ZH,
      'moga.tabs': JSON.stringify({ width: 240 }),
      'moga.library-view': 'grid',
    },
  });

for (const colorScheme of THEMES) {
  test(`a relaxed double click on the frame goes into the group there, then opens what it holds (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    await app.staged({ timeout: 20000 });
    // 5 s into the reel, shot-two shows: a group holding a group that holds the shot
    await openComposition(app, 'reel');
    await goTo(app, '5');
    const row = (id: string) => app.accessibility(`id:tsx-layer-${id}`)?.selected === true;
    await relaxedDouble(app, () => app.shows('id:pick-toolbar') && !row('shot-two'), 'go into the group');
    await app.screenshot(out(`inside-${colorScheme}`));
    // what holds nothing more here opens alone in a tab
    await relaxedDouble(app, () => app.shows('id:tab-tsx-compositions/reel.tsx#clock'), 'open the shot alone');
    await app.staged({ timeout: 20000 });
    await app.wait(1000);
    await app.screenshot(out(`shot-two-${colorScheme}`));
  }, 120000);

  test(`a double press on a library card opens it in its tab (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    await app.waitFor('id:rail-library', { timeout: 30000 });
    await app.press('id:rail-library');
    await app.waitFor('id:browse-search', { timeout: 10000 });
    await app.type('id:browse-search', 'coffee');
    await app.waitFor('id:card-media-media/coffee.webp', { timeout: 10000 });
    await app.press('id:card-media-media/coffee.webp >> text:coffee.webp');
    await app.press('id:card-media-media/coffee.webp >> text:coffee.webp');
    await app.waitFor('id:media-image', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`library-${colorScheme}`));
  }, 120000);
}
