// Exporting one layer alone with a transparent background, light and dark: a code layer picked on the timeline, the
// Exports panel offers its transparent video; the offer opens the dialog on that layer alone, as a WebM that keeps
// its alpha, and the video it writes is the layer's own size.
// nsh test --target web test/export-layer.test.tsx, against a running `moga serve` on a copy of examples/code.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`export layer ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:rail-exports');
    await app.waitFor('id:export-offer-render', { timeout: 10000 });
    // the three.js knot, a code layer, picked on the timeline
    await app.press('id:group-toggle-orbit');
    await app.waitFor('id:part-orbit-knot', { timeout: 5000 });
    await app.drag('id:part-orbit-knot', { x: 0 });
    await app.waitFor('id:export-offer-layer', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`export-layer-offer-${colorScheme}`));

    await app.press('id:export-offer-layer');
    await app.waitFor('id:export-dialog', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`export-layer-dialog-${colorScheme}`));

    await app.press('id:export-format-mov');
    await app.wait(400);
    await app.screenshot(out(`export-layer-prores-${colorScheme}`));
    await app.press('id:export-format-webm');
    await app.press('id:export-start');
    await app.waitFor('id:export-show-1', { timeout: 180000 });
    await app.wait(600);
    await app.screenshot(out(`export-layer-done-${colorScheme}`));
  }, 240000);
}
