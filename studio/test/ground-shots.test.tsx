// A new composition with a transparent ground, light and dark: the preview shows its own panel where nothing is
// painted, and the format dialog says the background is transparent. Against a running `moga serve` (port 8790) on a
// project whose latest change made a composition `clear` with new_composition, a card and a title in it (it opens on it).
// nsh test --target web test/ground-shots.test.tsx
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a transparent composition in the preview (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor('id:tab-tsx-compositions/clear.tsx', { timeout: 10000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.wait(1500);
    await app.screenshot(out(`ground-preview-${colorScheme}`));
    await app.rightClick('id:tab-tsx-compositions/clear.tsx');
    await app.press('text:画幅、帧率和背景');
    await app.waitFor('id:format-dialog');
    await app.waitFor('id:format-ground-body', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`ground-dialog-${colorScheme}`));
  });
