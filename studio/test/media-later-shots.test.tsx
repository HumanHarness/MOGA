// A project opened from the web (a sample's .moga, a public project) opens before its video and sound are in: the
// library shows each with its own bar, grid and list, and the rail's 素材 switch rings how far all of them got. Light
// and dark. Against `moga serve` on a project opened with open_pack url from a slow server (each file a few seconds).
// nsh test --target web test/media-later-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const view of ['grid', 'list'] as const)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`media come after the project ${view} ${colorScheme}`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': view },
      });
      await app.waitFor('id:stage', { timeout: 20000 });
      await app.press('id:rail-library');
      await app.waitFor('id:browser');
      // every file still to come is listed at once, each with its bar
      await app.waitFor('id:importing-liftoff.mp4', { timeout: 15000 });
      await app.waitFor('id:importing-launch.mp3');
      await app.wait(2500);
      expect(app.shows('id:importing-plume.mp4')).toBe(true);
      await app.screenshot(out(`media-later-${view}-${colorScheme}`));
    }, 60000);
