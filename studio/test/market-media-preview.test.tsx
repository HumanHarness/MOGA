// Media from the Marketplace play in the preview like the project's own: a clip of @moga/footage drawn frame by frame at
// several times, and a sound effect of @moga/sfx-whoosh on the composition (its element) and heard from its library
// row. Light and dark, 简体中文. Against `moga serve` on a copy of examples/sample with both imported from MOGA Hub
// (hub_import @moga/footage --items media:footage/leaf-shadows.mp4, @moga/sfx-whoosh --items
// media:sfx/whoosh/whoosh-fast-soft-01.ogg) and a 6 s composition media-check: the clip full frame, the whoosh at 1 s.
// nsh test --target web test/market-media-preview.test.tsx; the headless run also checks the whoosh is played.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The library re-renders its rows as a search settles: press once the row stays put. */
async function pressSettled(app: Awaited<ReturnType<typeof open>>, id: string) {
  for (let i = 0; ; i++) {
    try {
      await app.waitFor(id, { timeout: 5000 });
      return await app.press(id);
    } catch (e) {
      if (i >= 5) throw e;
      await app.wait(500);
    }
  }
}
const WHOOSH = 'media/sfx/whoosh/whoosh-fast-soft-01.ogg';

for (const colorScheme of ['light', 'dark'] as const)
  test(`imported media play in the preview ${colorScheme}`, async () => {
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
    await app.type('id:browse-search', 'media-check');
    await app.wait(1000);
    await pressSettled(app, 'id:item-composition-media-check');
    await pressSettled(app, 'id:open-composition-media-check');
    await app.waitFor('text:leaf', { timeout: 15000 });
    await app.waitFor('id:stage-ready', { timeout: 60000 });
    // the clip at three times: each its own frame
    for (const t of ['0.5', '3', '5.5']) {
      await app.clear('id:clock');
      await app.type('id:clock', t);
      await app.submit('id:clock');
      await app.wait(1500);
      await app.screenshot(out(`market-media-preview-${t}s-${colorScheme}`));
    }
    // the whoosh is on the composition (its own track, under the clip) and plays from its library row
    await app.waitUntil(() => app.texts().includes('whoosh'), { timeout: 10000 });
    await app.screenshot(out(`market-media-preview-tracks-${colorScheme}`));
    await app.press('id:rail-library');
    await app.clear('id:browse-search');
    await app.type('id:browse-search', 'whoosh');
    await pressSettled(app, `id:play-media-${WHOOSH}`);
    await app.wait(300);
    await app.screenshot(out(`market-media-preview-sound-${colorScheme}`));
  }, 180000);
