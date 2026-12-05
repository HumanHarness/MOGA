// The preview's baked frames, on the play bar: left alone, the preview bakes the frames around the playhead (the bake
// operation) and a thin line along the track marks them; a frame shown there is the baked picture.
// nsh test --target web test/baked-band.test.tsx, against `moga serve` on a copy of examples/sample.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the conversation beside the preview, as most people keep them
const LAYOUT = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['preview'] },
    ],
  },
});

for (const [label, width, height] of [
  ['desktop', 1440, 900],
  ['ipad', 1194, 834],
] as const)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the play bar marks the baked stretch (${label}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'en',
        width,
        height,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'en' }), 'moga.launcher': 'off', 'moga.layout.v2': LAYOUT },
      });
      await app.waitFor('id:stage-ready', { timeout: 30000 });
      // the sample's main film (it has a ground of its own: a film without one is painted live)
      if (!app.shows('text:MOGA 宣传片 >> nth=1')) await app.press('text:MOGA 宣传片');
      // nothing picked: the play bar shows whole
      await app.wait(2000);
      while (app.shows('id:toolbar-close')) {
        await app.press('id:toolbar-close');
        await app.wait(500);
      }
      await app.screenshot(out(`baked-band-before-${label}-${colorScheme}`));
      // a second alone, then a few frames a call: the band appears and grows from the playhead
      await app.waitFor('id:playbar-band', { timeout: 150000 });
      const bar = app.layout('id:playbar')!;
      const band = app.layout('id:playbar-band >> nth=0')!;
      // on the track, inside the play bar's row
      expect(band.y).toBeGreaterThan(bar.y);
      expect(band.y + band.height).toBeLessThan(bar.y + bar.height);
      // a few seconds more: it widens around the playhead
      await app.wait(45000);
      await app.screenshot(out(`baked-band-${label}-${colorScheme}`));
    }, 240000);
