// The palette's pictures come first, and its chips wear the Marketplace's colours: a component's preview and an element's picture (cut from a frame of its
// composition) are drawn while the palette is open, ahead of baking the preview's seconds, without waiting for the
// Studio to be quiet. Against a running `moga serve` on the demo project (node scripts/studio-seed.ts); pictures in
// out/studio-nsh/.
import { expect, open, test } from 'nsh/test';

const storage = {
  'moga.ask-analytics': 'off',
  'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
  'moga.launcher': 'off',
};
const options = {
  locale: 'zh-CN',
  width: 1440,
  height: 900,
  network: 'live' as const,
};
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the palette draws components' and elements' pictures first (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { ...options, colorScheme, storage });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette-grid', { timeout: 3000 });
    // components: the kit's button, drawn on its own (preview_component)
    await app.type('id:palette-input', 'button');
    await app.waitFor('id:cover-component-m3e-button', { timeout: 30000 });
    await app.waitFor('id:cover-component-m3e-icon-button', { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`palette-pictures-components-${colorScheme}`));
    // elements: each cut from a frame of its composition, half a second into its stretch
    await app.clear('id:palette-input');
    await app.type('id:palette-input', 'cta');
    await app.waitFor('id:palette-picture-element:teaser#cta', {
      timeout: 30000,
    });
    expect(app.shows('id:palette-picture-element:teaser#cta')).toBe(true);
    // an asset smaller than its frame (a button) is cut to what it draws, enlarged
    await app.waitFor('id:cover-asset-ctaButton', { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`palette-pictures-elements-${colorScheme}`));
    // the list: the same pictures at the end of each row
    await app.press('id:palette-view-list');
    await app.waitFor('id:palette-list', { timeout: 3000 });
    await app.waitFor('id:palette-picture-element:teaser#cta', {
      timeout: 10000,
    });
    await app.wait(800);
    await app.screenshot(out(`palette-pictures-list-${colorScheme}`));
    // the chips in the Marketplace's colours, 素材's own kinds too
    await app.press('id:palette-view-grid');
    await app.clear('id:palette-input');
    await app.press('id:palette-kind-asset');
    await app.waitFor('id:palette-media-motion', { timeout: 3000 });
    await app.wait(3000);
    await app.screenshot(out(`palette-pictures-chips-${colorScheme}`));
  }, 180000);
