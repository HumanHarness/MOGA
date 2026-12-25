// The launch: the mark plays the M3E loading indicator with the wordmark under it while the project loads, then the
// window zooms through the soft-burst into the app.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of THEMES)
  test(`the launch zooms through the mark (${colorScheme})`, async () => {
    // the test says when the project has loaded: with a server that answers fast, the launch is over before it is seen
    const app = await open('./splash-entry.tsx', { width: 1440, height: 900, colorScheme });
    await app.waitFor('id:splash-logo');
    const logo = app.layout('id:splash-logo')!;
    // the tile is in the very middle of the window, where the zoom goes through
    expect(Math.abs(logo.x + logo.width / 2 - 720)).toBeLessThan(1);
    expect(Math.abs(logo.y + logo.height / 2 - 450)).toBeLessThan(1);
    await app.wait(1000);
    expect(app.shows('id:splash-logo')).toBe(true);
    await app.screenshot(out(`splash-${colorScheme}`));
    await app.press('id:loaded');
    // only the zoom is left on the window, or not even that
    await app.waitUntil(() => !app.shows('id:splash-logo'));
    await app.screenshot(out(`splash-zoom-${colorScheme}`));
    await app.waitUntil(() => !app.shows('id:splash'));
  }, 60000);

test('the launch ends once the project has loaded', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900 });
  await app.waitFor('id:panel-chat', { timeout: 10000 });
  await app.waitUntil(() => !app.shows('id:splash'), { timeout: 10000 });
}, 60000);
