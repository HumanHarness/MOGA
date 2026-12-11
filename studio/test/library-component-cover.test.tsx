// The project's own components in the library, each shown by a picture of it drawn on its own (preview_component, in
// the Studio's light or dark), as compositions show a frame. nsh test --target web test/library-component-cover.test.tsx,
// against a freshly seeded demo (node scripts/studio-seed.ts), which has the m3e components.
import { expect, open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a component in the library shows a picture of it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-library');
    await pickFilter(app, 'kind-asset');
    await pickFilter(app, 'media-motion');
    await app.waitFor('id:card-component-m3e-button', { timeout: 15000 });
    // drawn while the Studio is quiet, one at a time
    await app.waitFor('id:cover-component-m3e-button', { timeout: 60000 });
    expect(app.shows('id:cover-component-m3e-button')).toBe(true);
    await app.wait(1500);
    await app.screenshot(out(`library-component-cover-${colorScheme}`));
  }, 120000);
