// A composition deleted on another device (live sync) or by a cloud agent closes its tab here too (#600): the change
// lands as several files at once, the deleted composition's among them, and its tab closes while the others stay. One
// renamed there keeps its tab here, under the new name.
// Light and dark; pictures in out/studio-nsh/remote-delete-*.png. Against a running `moga serve` with the seeded project
// (node scripts/studio-seed.ts, on 8796).
// nsh test --target web test/remote-delete.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// another `moga serve` may hold 8790: this one's is asked for by its port
const SERVER = 'http://127.0.0.1:8796';
const out = (name: string) => `../out/studio-nsh/remote-delete-${name}.png`;

/** The app with the two small compositions open after the teaser's, the second in front. */
async function seeded(colorScheme: 'light' | 'dark') {
  const app = await open('./remote-delete-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.server': SERVER },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  // in a headless browser the page's first click only wakes it
  await app.drag('id:rail-chat', { x: 0, y: 0 });
  await app.keyboard.press('f6');
  await app.waitFor('id:tab-composition-gone-b', { timeout: 10000 });
  await app.wait(2500);
  return app;
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a composition deleted on another device closes its tab (${colorScheme})`, async () => {
    const app = await seeded(colorScheme);
    await app.screenshot(out(`before-${colorScheme}`));

    await app.keyboard.press('f7');
    await app.waitFor('id:tab-composition-gone-b', { timeout: 10000, state: 'gone' }).catch(() => {});
    await app.wait(1500);
    await app.screenshot(out(`after-${colorScheme}`));
    expect(app.shows('id:tab-composition-gone-b')).toBe(false);
    expect(app.shows('id:tab-composition-gone-a')).toBe(true);
    expect(app.shows('id:tab-composition-teaser')).toBe(true);
    expect(app.shows('id:error-notice')).toBe(false);
  }, 60000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`a composition renamed on another device keeps its tab, under the new name (${colorScheme})`, async () => {
    const app = await seeded(colorScheme);
    await app.keyboard.press('f8');
    await app.waitFor('id:tab-composition-renamed-b', { timeout: 10000 }).catch(() => {});
    await app.wait(1500);
    await app.screenshot(out(`renamed-${colorScheme}`));
    expect(app.shows('id:tab-composition-renamed-b')).toBe(true);
    expect(app.shows('id:tab-composition-gone-b')).toBe(false);
    expect(app.shows('id:tab-composition-gone-a')).toBe(true);
    expect(app.shows('id:error-notice')).toBe(false);
  }, 60000);
