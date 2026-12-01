// Pictures of a panel mid-drag (the drop indicator), and of the Studio with the preview put away from its own header.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`drop indicator pictures (${colorScheme})`, async () => {
    const app = await open('./dock-shot.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library');
    await app.keyboard.press('f9');
    await app.waitFor('id:drop-right >> text:松开，素材放在右边', { timeout: 3000 });
    expect(app.shows('id:drag-chip')).toBe(true);
    await app.screenshot(out(`dock-drag-${colorScheme}`));
  }, 90000);
