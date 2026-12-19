// Browsing the Marketplace, light and dark: the kind chips as on trymoga.app (全部 lists components and bundles, 工程
// projects, 图层 shared layers one by one), a search that runs on Enter only and a cleared field that lists everything again.
// Against a running `moga serve --project <a copy of examples/sample>` whose MOGA_HUB_URL is `pnpm hub:local`
// (`--projects` puts projects in 工程).
// nsh test --target web test/market-browse.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`market browse ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-market');
    await app.waitFor('id:online-grid', { timeout: 15000 });
    for (const k of ['all', 'project', 'bundle', 'layer', 'skill', 'lut', 'token', 'rule']) expect(app.shows(`id:market-kind-${k}`)).toBe(true);
    await app.wait(1500);
    await app.screenshot(out(`market-all-${colorScheme}`));
    const searches = () => app.requests().filter((r) => r.url.endsWith('/hub_search')).length;

    // typing alone asks nothing; Enter searches
    const before = searches();
    await app.type('id:market-search', 'stat');
    await app.wait(800);
    expect(searches()).toBe(before);
    expect(app.shows('id:online-@moga/expressive-shape')).toBe(true);
    await app.submit('id:market-search');
    await app.waitUntil(() => !app.shows('id:online-@moga/expressive-shape'), { timeout: 10000 });
    expect(app.shows('id:online-@moga/stat-tile')).toBe(true);

    // a cleared field lists everything again
    await app.clear('id:market-search');
    await app.waitFor('id:online-@moga/expressive-shape', { timeout: 10000 });

    // one kind at a time: 图层 lists shared layers one by one, each with its length (the official packs' layers)
    expect(app.shows('id:market-kind-component')).toBe(false);
    await app.press('id:market-kind-layer');
    await app.waitFor('id:item-layer-arrow-note', { timeout: 10000 });
    expect(app.shows('id:item-length-arrow-note')).toBe(true);
    await app.wait(1200);
    await app.screenshot(out(`market-layers-${colorScheme}`));
  }, 120000);
