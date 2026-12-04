// A library folder with footage and sound, published as a bundle, light and dark: the publish dialog counts its media,
// and 在线 shows the card with them. Against a running `moga serve --project <a copy of examples/components with a
// folder 城市素材 holding stat-tile, media/footage/city-night.mp4 and media/footage/whoosh.wav>` whose MOGA_HUB_URL is
// `pnpm hub:local --sign-in-as Vain`. nsh test --target web test/media-bundle-shots.test.tsx
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`media bundle ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:folder-城市素材', { timeout: 15000 });
    await app.rightClick('id:folder-城市素材');
    await app.wait(400);
    await app.press('text:把文件夹发布到在线素材库');
    if (app.shows('id:sign-in-dialog')) await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.wait(1500);
    await app.type('id:publish-name', `city-footage-${colorScheme}`);
    await app.wait(400);
    await app.screenshot(out(`media-bundle-dialog-${colorScheme}`));
    await app.press('id:publish-go');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });

    await pickFilter(app, 'scope-online');
    await app.waitFor(`id:online-contents-city-footage-${colorScheme}`, { timeout: 10000 });
    await app.wait(1200);
    await app.screenshot(out(`media-bundle-online-${colorScheme}`));
  }, 150000);
