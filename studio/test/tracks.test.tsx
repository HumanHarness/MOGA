// How the preview shows each track, from its header on the timeline: hidden, or alone (with the other soloed ones).
// A way of looking while giving feedback, not an edit.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`hide and solo tracks ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    // only the intro open: other nested compositions have tracks by the same names
    await app.press('id:group-toggle-intro');
    await app.press('id:hide-title');
    await app.waitFor('label:显示 title');
    await app.wait(500);
    await app.screenshot(out(`track-hidden-${colorScheme}`));
    await app.press('id:hide-title');
    await app.press('id:solo-subtitle');
    await app.waitFor('label:不再只看 subtitle');
    await app.wait(500);
    await app.screenshot(out(`track-solo-${colorScheme}`));
    await app.press('id:solo-subtitle');
    expect(app.shows('label:只看 subtitle')).toBe(true);
  }, 90000);
