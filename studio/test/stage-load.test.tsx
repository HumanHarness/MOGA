// The preview while its stage loads, and when it cannot: the frame at the composition's own size with its name and
// format (a pulsing skeleton), then, if the stage cannot open the composition, which step failed and the stage's
// own words, Retry and Copy details, and a snack bar at the bottom offering the same details for a report.
// nsh test --target web test/stage-load.test.tsx, against `moga serve --port 8790` on a copy of examples/sample with
// compositions/unplayable.json added: the project lists it, but the stage throws drawing it (a component layer whose
// tag is not an element name the browser can make), so the stage answers its load with an error:
//   { "version": 1, "meta": { "title": "Unplayable", "width": 1080, "height": 1920, "fps": 30 },
//     "scenes": [{ "id": "one", "start": 0, "end": 4,
//       "layers": [{ "id": "card", "type": "component", "props": { "tag": "pricing card", "x": 540, "y": 960 } }] }] }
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
    // a first launch asks about usage analytics (where this build can send them): answer, or the next press only closes it
    await app.waitFor('id:consent-dialog', { timeout: 3000 }).then(
      () => app.press('id:consent-no'),
      () => {},
    );
    await app.press('id:rail-library');
    await app.waitFor('id:open-composition-unplayable', { timeout: 10000 });
    await app.press('id:open-composition-unplayable');
    // the frame keeps the composition's size and says which one it is
    await app.waitFor('id:stage-skeleton-name', { timeout: 5000 });
    await app.waitFor('id:stage-failed', { timeout: 15000 });
    expect(app.shows('id:stage-retry')).toBe(true);
    expect(app.shows('id:stage-copy')).toBe(true);
    expect(app.shows('id:stage-error')).toBe(true);
    // the same news at the bottom of the window, with the details to copy
    expect(app.shows('id:notice-action')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`stage-failed-${colorScheme}`));
    // Copy details puts the diagnosis on the clipboard: what was shown, each step, the stage's own words
    await app.press('id:stage-copy');
    const copied = app.clipboard() ?? '';
    expect(copied.startsWith('MOGA preview diagnosis')).toBe(true);
    expect(copied.includes('composition unplayable')).toBe(true);
    expect(copied.includes('pricing card')).toBe(true);
    // retrying fails the same way rather than loading forever
    await app.press('id:stage-retry');
    await app.waitFor('id:stage-failed', { timeout: 15000 });
    // the composition that does open still opens
    await app.press('id:open-composition-promo');
    await app.waitFor('id:stage-ready', { timeout: 15000 });
  });
