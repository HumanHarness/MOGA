// Blurred placeholders, light and dark: on a slow network the library's pictures and the 在线 cards show each
// picture's ThumbHash at once and fade the picture in over it once it arrives. Against a `moga serve` (here at 8790)
// and a MOGA Hub whose pictures and files answer late (a proxy that holds /media/, /files/, /v1/previews/ and
// /v1/covers/ for 8 s). nsh test --target web test/placeholder-shots.test.tsx
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`placeholders ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
    });
    await app.waitFor('id:rail-library', { timeout: 30000 });
    await app.press('id:rail-library');
    // the pictures and videos: webp and webm
    await app.type('id:browse-search', 'we');
    await app.waitUntil(() => !app.shows('id:card-composition-el-ch1'), { timeout: 15000 });
    await app.waitFor('id:card-media-media/coffee.webp', { timeout: 15000 });
    await app.wait(800);
    await app.screenshot(out(`placeholder-library-loading-${colorScheme}`));
    await app.wait(9000);
    await app.screenshot(out(`placeholder-library-loaded-${colorScheme}`));

    await app.clear('id:browse-search');
    await pickFilter(app, 'scope-online');
    await app.waitFor('id:online-@moga/stat-tile', { timeout: 15000 });
    await app.wait(1200);
    await app.screenshot(out(`placeholder-online-loading-${colorScheme}`));
    await app.wait(9000);
    await app.screenshot(out(`placeholder-online-loaded-${colorScheme}`));
  }, 90000);
