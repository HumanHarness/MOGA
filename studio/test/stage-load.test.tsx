// The preview while its stage loads, and when it cannot: the frame at the composition's own size with its name and
// format (a pulsing skeleton), then, if the stage cannot open the composition, which step failed and the stage's
// own words, Retry and Copy details, and a snack bar at the bottom offering the same details for a report.
// nsh test --target web test/stage-load.test.tsx, against `moga serve` on a project with a composition named
// `broken` whose document the stage cannot open (see scripts in the PR: a scene with a layer of an unknown type).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the preview says why it cannot open, and offers the details (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:card-open-composition-broken', { timeout: 10000 });
    await app.press('id:card-open-composition-broken');
    // the frame keeps the composition's size and says what is coming
    await app.waitFor('id:stage-skeleton-name', { timeout: 5000 });
    await app.screenshot(out(`stage-skeleton-${colorScheme}`));
    await app.waitFor('id:stage-failed', { timeout: 15000 });
    expect(app.shows('id:stage-retry')).toBe(true);
    expect(app.shows('id:stage-copy')).toBe(true);
    expect(app.shows('id:stage-error')).toBe(true);
    // the same news at the bottom of the window, with the details to copy
    expect(app.shows('id:notice-action')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`stage-failed-${colorScheme}`));
    // retrying fails the same way rather than loading forever
    await app.press('id:stage-retry');
    await app.waitFor('id:stage-failed', { timeout: 15000 });
    // the composition that does open still opens
    await app.press('id:tab-composition-promo');
    await app.waitFor('id:stage-ready', { timeout: 15000 });
  });
