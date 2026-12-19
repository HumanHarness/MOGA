// The Home's 素材市场 plays what it shows, with no project open, as trymoga.app/market does: a package's page plays the
// first thing it holds, a chip each picks another; an item's 预览 (the eye on its card) opens its own view, playing.
// Each test opens the Home again, so each stays inside the runner's 30 s.
// Light and dark. Against a `moga serve` on MOGA_SERVER, with the live Hub (the one item on its own: a Hub with shared
// layers, `pnpm hub:local`).
// nsh test --target web test/home-market-play.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`the Home's market plays (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-new', { timeout: 20000 });
    await app.press('id:home-nav-market');
    await app.waitFor('id:online-details-@moga/backgrounds', { timeout: 20000 });
    await app.press('id:online-details-@moga/backgrounds');
    await app.waitFor('id:market-detail-stage', { timeout: 5000 });
    await app.waitFor('id:market-detail-play-component-film-grain', { timeout: 15000 });
    await app.waitFor('id:market-preview-frame', { timeout: 5000 });
    await app.wait(5000);
    await app.screenshot(out(`home-market-pack-${colorScheme}`));
    await app.press('id:market-detail-play-component-film-grain');
    await app.wait(5000);
    expect(app.shows('id:market-preview-webview')).toBe(true);
    await app.screenshot(out(`home-market-pack-pick-${colorScheme}`));
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`the Home's market plays one item on its own (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-new', { timeout: 20000 });
    await app.press('id:home-nav-market');
    // 图层 lists shared layers one by one; a card's 预览, with no project's preview tab here, opens the item's own view, playing
    await app.press('id:market-kind-layer');
    await app.waitFor('id:item-preview-layer-arrow-note', { timeout: 20000 });
    await app.press('id:item-preview-layer-arrow-note');
    await app.waitFor('id:item-detail', { timeout: 5000 });
    await app.waitFor('id:market-preview-frame', { timeout: 5000 });
    expect(app.shows('id:item-detail-preview')).toBe(false);
    await app.wait(5000);
    expect(app.shows('id:market-preview-webview')).toBe(true);
    await app.screenshot(out(`home-market-item-${colorScheme}`));
  });
