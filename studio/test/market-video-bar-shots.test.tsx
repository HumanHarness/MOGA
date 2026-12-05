// The Marketplace's clips play under the preview's own play bar, light and dark, desktop and iPad, 简体中文: a clip's
// own view (chrome-rings of @moga/footage) and the same clip in the preview's 素材预览 tab, its frame at the top of the
// tab. Against `moga serve` on a fresh copy of examples/sample with MOGA_HUB_URL=https://hub.trymoga.app.
// nsh test --target web test/market-video-bar-shots.test.tsx
import { expect, open, test, type App } from 'nsh/test';
import { closePanel } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CLIP = 'footage/chrome-rings.mp4';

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

const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad', width: 1180, height: 820 },
] as const;

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`a market clip's play bar ${size.name} ${colorScheme}`, async () => {
      const shot = (what: string) => out(`market-video-bar-${what}-${size.name}-${colorScheme}`);
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage', { timeout: 20000 });
      if (size.name === 'ipad') for (const id of ['chat', 'history']) if (app.shows(`id:handle-${id}`)) await closePanel(app, id);
      await app.press('id:rail-market');
      await app.waitFor('id:online-grid', { timeout: 20000 });
      await app.press('id:market-kind-video');
      await app.clear('id:market-search');
      await app.type('id:market-search', 'chrome');
      await app.submit('id:market-search');
      await pressSettled(app, `id:item-open-media-${CLIP}`);
      await app.waitFor('id:item-detail-video', { timeout: 15000 });
      await app.wait(2500);
      await app.screenshot(shot('detail'));
      await pressSettled(app, 'id:item-detail-preview');
      await app.waitFor('id:market-preview', { timeout: 15000 });
      await app.wait(2500);
      expect(app.shows('id:tab-market-market')).toBe(true);
      await app.screenshot(shot('tab'));
    }, 120000);
