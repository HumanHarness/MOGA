// The Marketplace laid out and used as trymoga.app/market is, light and dark, 简体中文: the site's chips, cards and order;
// an item chip listing items; a search under 全部 finding single items as well as packages; a bundle's page listing its
// items, each to open on its own; a clip playing in its item view and a sound effect heard in its own, both stopping
// when the view closes; and nothing reaching the library until 导入, which brings in exactly that one.
// Against `moga serve` on a fresh copy of examples/sample with MOGA_HUB_URL=https://hub.trymoga.app (the official
// footage and sound effects) where whoosh-deep-04.ogg was never imported.
// nsh test --target web test/market-like-site.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CLIP = 'footage/leaf-shadows.mp4';
const SOUND = 'sfx/whoosh/whoosh-deep-04.ogg';
const label = (app: App, id: string) => app.accessibility(id)?.name ?? '';

/** Presses once what it names has settled (a list re-renders as its answer comes in). */
async function pressSettled(app: App, id: string) {
  for (let k = 0; ; k++) {
    try {
      await app.waitFor(id, { timeout: 8000 });
      return await app.press(id);
    } catch (e) {
      if (k >= 4) throw e;
      await app.wait(500);
    }
  }
}

async function search(app: App, words: string) {
  await app.clear('id:market-search');
  await app.type('id:market-search', words);
  await app.submit('id:market-search');
}

/** Whether the library lists the sound (searched for by its name). */
async function inLibrary(app: App) {
  await app.press('id:rail-library');
  await app.clear('id:browse-search');
  await app.type('id:browse-search', 'whoosh-deep-04');
  await app.wait(1500);
  const there = app.shows(`id:row-media-media/${SOUND}`) || app.shows(`id:card-media-media/${SOUND}`);
  await app.clear('id:browse-search');
  await app.press('id:rail-market');
  return there;
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the Marketplace as on the site ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    const before = await inLibrary(app);
    await app.waitFor('id:online-grid', { timeout: 20000 });
    // the site's twelve chips, in its order, and its orders
    for (const k of ['all', 'project', 'bundle', 'component', 'skill', 'lut', 'token', 'rule', 'image', 'video', 'music', 'sfx'])
      expect(app.shows(`id:market-kind-${k}`)).toBe(true);
    expect(app.shows('id:market-sort')).toBe(true);
    await app.wait(2500);
    await app.screenshot(out(`market-site-all-${colorScheme}`));

    // 技能: skills one by one, from bundles
    await app.press('id:market-kind-skill');
    await app.waitFor('id:items-grid', { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`market-site-skills-${colorScheme}`));

    // a search under 全部 finds single files too
    await app.press('id:market-kind-all');
    await search(app, 'whoosh');
    await app.waitFor('id:market-found-items', { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`market-site-search-${colorScheme}`));

    // a bundle's page lists what it holds, each to open on its own
    await search(app, 'footage');
    await pressSettled(app, 'id:online-details-@moga/footage');
    await app.waitFor('id:market-detail-item-grid', { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`market-site-bundle-${colorScheme}`));
    await pressSettled(app, `id:market-detail-item-grid >> id:item-open-media-${CLIP}`);
    // the clip plays, muted, by itself; ❚❚ pauses it
    await app.waitFor('id:item-detail-video', { timeout: 15000 });
    expect(label(app, 'id:item-detail-play')).toContain('暂停');
    await app.wait(2500);
    await app.screenshot(out(`market-site-clip-${colorScheme}`));
    await app.press('id:item-detail-play');
    expect(label(app, 'id:item-detail-play')).toContain('播放');
    // 返回: back on the bundle's page, the clip gone
    await app.press('id:item-detail-back');
    expect(app.shows('id:item-detail-video')).toBe(false);
    expect(app.shows('id:market-detail-item-grid')).toBe(true);
    await app.press('id:market-detail-back');

    // 音效: a sound's own view plays it; closing it stops it
    await app.press('id:market-kind-sfx');
    await search(app, 'whoosh-deep');
    await pressSettled(app, `id:item-open-media-${SOUND}`);
    await app.waitFor('id:item-detail-wave', { timeout: 10000 });
    await app.press('id:item-detail-play');
    await app.waitUntil(() => label(app, 'id:item-detail-play').includes('暂停'), { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`market-site-sound-${colorScheme}`));
    await app.press('id:item-detail-back');
    expect(app.shows('id:item-detail')).toBe(false);
    await app.waitFor(`id:media-play-${SOUND}`, { timeout: 5000 });
    expect(label(app, `id:media-play-${SOUND}`)).toContain('播放');

    // nothing reached the library by seeing or hearing it; 导入 brings in that one
    expect(await inLibrary(app)).toBe(before);
    await app.press('id:market-kind-sfx');
    await search(app, 'whoosh-deep');
    await pressSettled(app, `id:item-open-media-${SOUND}`);
    if (!before) {
      await pressSettled(app, `id:item-detail >> id:item-import-media-${SOUND}`);
      await app.waitFor(`id:item-detail >> id:item-imported-media-${SOUND}`, { timeout: 30000 });
      await app.screenshot(out(`market-site-imported-${colorScheme}`));
      await app.press('id:item-detail-back');
      expect(await inLibrary(app)).toBe(true);
    }
  }, 300000);
