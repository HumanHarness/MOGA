// A component in the library opens in its own preview tab, as a composition does: its card's open button, or a double
// click on the card, shows it alone on a stage of its own, playing (component_stage), and the header's code button
// shows its source. nsh test --target web test/library-component-tab.test.tsx, against `pnpm serve` on a freshly
// seeded demo (node scripts/studio-seed.ts), which has the m3e components. Pictures in out/studio-nsh/.
import { expect, open, test, type App } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const TAG = 'm3e-button';
const label = (app: App, id: string) => app.accessibility(id)?.name ?? '';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a library component opens in its own preview tab (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.library-view': 'grid',
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-library');
    await pickFilter(app, 'kind-asset');
    await pickFilter(app, 'media-motion');
    await app.waitFor(`id:card-component-${TAG}`, { timeout: 15000 });
    // the card has its open button, beside @
    expect(app.shows(`id:open-component-${TAG}`)).toBe(true);
    await app.wait(1000);
    await app.screenshot(out(`library-component-tab-card-${colorScheme}`));

    // a double click on the card opens its tab, playing it alone
    await app.press(`id:card-component-${TAG} >> text:Button`);
    await app.press(`id:card-component-${TAG} >> text:Button`);
    await app.waitFor(`id:tab-doc-component:${TAG}`, { timeout: 10000 });
    await app.waitFor('id:component-stage-stage', { timeout: 20000 });
    await app.waitUntil(() => label(app, 'id:component-stage-play').includes('暂停'), { timeout: 30000 });
    await app.wait(1500);
    await app.screenshot(out(`library-component-tab-${colorScheme}`));

    // its source is one press away, and back
    await app.press('id:layer-source');
    await app.waitFor('id:doc-stage', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`library-component-tab-source-${colorScheme}`));
    await app.press('id:layer-source');
    await app.waitFor('id:component-stage-stage', { timeout: 10000 });

    // the open button opens the same tab, not another
    await app.press(`id:open-component-${TAG}`);
    await app.wait(500);
    expect(app.shows(`id:tab-doc-component:${TAG}`)).toBe(true);
  }, 150000);
