// A picture let go on the cover area becomes the cover: the area shows it, and a file that is not a picture is turned
// away with a reason. Headless (dropping files): nsh test test/cover-drop.test.tsx, against a running
// `moga serve --project <a copy of examples/components>` whose MOGA_HUB_URL is `pnpm hub:local --sign-in-as Vain`.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url).href.replace(/^asset:/, 'file://');
const MARK = new URL('../art/moga-mark.svg', import.meta.url).href.replace(/^asset:/, 'file://');

test('a picture dropped on the cover area becomes the cover', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'windows',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.library-view': 'list',
      'moga.onboarded': '1',
      'moga.seen-version': '99.0.0',
    },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:item-component-stat-tile', { timeout: 15000 });
  await app.rightClick('id:item-component-stat-tile');
  await app.chooseMenuItem('发布到素材市场…');
  if (
    await app.waitFor('id:sign-in-dialog', { timeout: 3000 }).then(
      () => true,
      () => false,
    )
  )
    await app.press('id:sign-in-go');
  await app.waitFor('id:publish-dialog', { timeout: 15000 });

  await app.dropFiles('id:publish-cover-drop', [MARK]);
  await app.waitFor('id:publish-cover-problem', { timeout: 5000 });
  expect(app.shows('id:publish-cover-image')).toBe(false);

  await app.dropFiles('id:publish-cover-drop', [fixture('banner-orange.png')]);
  await app.waitFor('id:publish-cover-image', { timeout: 5000 });
  expect(app.shows('id:publish-cover-problem')).toBe(false);
}, 90000);
