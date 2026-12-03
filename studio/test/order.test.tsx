// Layer order from the timeline: the top row is the top layer, as in an editor or Figma, and each track's 层级 menu
// moves it among the layers of every scene it is in.
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const y = (app: Awaited<ReturnType<typeof open>>, track: string) => app.layout(`id:track-header-${track}`)!.y;

for (const colorScheme of ['light', 'dark'] as const)
  test(`layer order ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // only the intro open: other nested compositions have tracks by the same names
    await app.press('id:group-toggle-intro');
    await app.waitFor('id:order-title');
    // to the bottom first: its row is the lowest of the intro's
    await app.press('id:order-title');
    await app.press('text:移到最下层');
    await app.waitUntil(() => y(app, 'title') > y(app, 'subtitle') && y(app, 'title') > y(app, 'kicker'), { timeout: 5000 });
    await app.press('id:order-title');
    await app.wait(200);
    await app.screenshot(out(`order-menu-${colorScheme}`));
    await app.press('text:移到最上层');
    await app.waitUntil(() => y(app, 'title') < y(app, 'subtitle') && y(app, 'title') < y(app, 'kicker'), { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`order-front-${colorScheme}`));
  }, 90000);
