// Public links, light and dark: the library's 工程 menu with 公开分享…, the owner's dialog (what the link shows, ticked),
// and a project opened from a link (the view bar, its download when allowed, and what a copy brings). Against a running
// `moga serve --project <a project saved to the cloud and shared>` whose MOGA_HUB_URL is
// `node scripts/hub-local.ts --sign-in-as Ana`, signed in; or against one serving the project
// share_open made (not signed in), the view's pictures.
// nsh test --target web test/public-share-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const opts = (colorScheme: 'light' | 'dark') =>
  ({
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.library-view': 'list',
    },
  }) as const;

for (const colorScheme of ['light', 'dark'] as const)
  test(`share a project publicly ${colorScheme}`, async () => {
    const app = await open('../App.tsx', opts(colorScheme));
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.wait(3000);
    if (app.shows('id:share-view-banner')) {
      await app.wait(1500);
      await app.screenshot(out(`public-view-${colorScheme}`));
      if (app.shows('id:share-view-download')) {
        await app.press('id:share-view-download');
        await app.wait(1500);
        await app.screenshot(out(`public-download-${colorScheme}`));
      }
      await app.press('id:share-view-copy');
      await app.waitFor('id:share-copy-dialog', { timeout: 5000 });
      await app.wait(500);
      await app.screenshot(out(`public-copy-${colorScheme}`));
      return;
    }
    await app.press('id:rail-library');
    await app.waitFor('id:project-menu', { timeout: 15000 });
    await app.press('id:project-menu');
    await app.wait(500);
    await app.screenshot(out(`public-menu-${colorScheme}`));
    await app.press('text:公开分享…');
    await app.waitFor('id:public-share-dialog', { timeout: 10000 });
    await app.waitFor('id:public-share-link', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`public-dialog-${colorScheme}`));
  }, 90000);
