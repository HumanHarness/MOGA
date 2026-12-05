// The market preview tab (素材预览), light and dark, 简体中文: a Marketplace component plays at its own size in the
// one tab, a clip from another package then shows in that same tab, 导入 there brings in exactly that clip, and closing
// the tab leaves the project and its library as they were. Against `moga serve` on a fresh copy of examples/sample
// with MOGA_HUB_URL=https://hub.trymoga.app.
// nsh test --target web test/market-preview-tab.test.tsx
import { expect, open, test, type App } from 'nsh/test';
import { closePanel } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const COMPONENT = 'ink-reveal';
const CLIP = 'footage/bokeh-night.mp4';
const label = (app: App, id: string) => app.accessibility(id)?.name ?? '';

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

/** Whether the library lists something by these words. */
async function inLibrary(app: App, words: string, id: string) {
  await app.press('id:rail-library');
  await app.clear('id:browse-search');
  await app.type('id:browse-search', words);
  await app.wait(1500);
  const there = app.shows(id);
  await app.clear('id:browse-search');
  await app.press('id:rail-market');
  return there;
}

// desktop, and iPad (11-inch, landscape)
const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad', width: 1180, height: 820 },
] as const;

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the market preview tab ${size.name} ${colorScheme}`, async () => {
      const shot = (what: string) => out(`market-preview-${what}-${size.name}-${colorScheme}`);
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
      });
      await app.waitFor('id:stage', { timeout: 20000 });
      // at iPad width, keep the Marketplace and the preview side by side
      if (size.name === 'ipad')
        for (const id of ['chat', 'history']) if (app.shows(`id:handle-${id}`)) await closePanel(app, id);
      const clipBefore = await inLibrary(app, 'bokeh-night', `id:row-reference-media/${CLIP}`);
      const tileBefore = await inLibrary(app, COMPONENT, `id:row-component-${COMPONENT}`);
      await app.waitFor('id:online-grid', { timeout: 20000 });

      // a component plays in the tab, at its own size
      await app.press('id:market-kind-component');
      await search(app, COMPONENT);
      await pressSettled(app, `id:item-preview-component-${COMPONENT}`);
      await app.waitFor('id:tab-market-market', { timeout: 10000 });
      await app.waitFor('id:market-preview-stage', { timeout: 20000 });
      await app.waitUntil(() => label(app, 'id:market-preview-play').includes('暂停'), { timeout: 30000 });
      await app.wait(1500);
      await app.screenshot(shot('component'));

      // another item, from another package: the same one tab shows it
      await app.press('id:market-kind-video');
      await search(app, 'bokeh');
      await pressSettled(app, `id:item-preview-media-${CLIP}`);
      await app.waitFor('id:item-detail-video', { timeout: 15000 });
      expect(app.shows('id:market-preview-stage')).toBe(false);
      expect(app.count('id:tab-market-market')).toBe(1);
      await app.wait(2000);
      await app.screenshot(shot('clip'));

      // seeing them brought nothing in
      expect(await inLibrary(app, COMPONENT, `id:row-component-${COMPONENT}`)).toBe(tileBefore);
      expect(await inLibrary(app, 'bokeh-night', `id:row-reference-media/${CLIP}`)).toBe(clipBefore);

      // 导入 in the tab brings in exactly that clip
      if (!clipBefore) {
        await pressSettled(app, `id:market-preview >> id:item-import-media-${CLIP}`);
        await app.waitFor(`id:market-preview >> id:item-imported-media-${CLIP}`, { timeout: 60000 });
        await app.screenshot(shot('imported'));
        expect(await inLibrary(app, 'bokeh-night', `id:row-reference-media/${CLIP}`)).toBe(true);
        expect(await inLibrary(app, COMPONENT, `id:row-component-${COMPONENT}`)).toBe(tileBefore);
      }

      // ✕ closes it; nothing else changed
      await pressSettled(app, 'id:market-preview-close');
      await app.waitUntil(() => !app.shows('id:tab-market-market'), { timeout: 5000 });
      expect(app.shows('id:market-preview')).toBe(false);
    }, 300000);
