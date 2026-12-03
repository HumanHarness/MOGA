// The logo at the top of the rail is the way out of a project to the start screen (every project, the ways to start
// one), which offers the way back to the project it was left from. Hovered, it plays and says where it leads.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const STORAGE = {
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  'moga.seen-version': '9.9.9',
  'moga.onboarded': '1',
  'moga.setup': 'done',
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`home: out of the project and back (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: STORAGE });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // it is the logo heading the rail, above every panel's switch; search sits down by Settings
    const home = app.layout('id:rail-home')!;
    const logo = app.layout('id:rail-logo')!;
    expect(logo.y).toBeGreaterThanOrEqual(home.y);
    expect(logo.y + logo.height).toBeLessThanOrEqual(home.y + home.height);
    expect(home.y).toBeLessThan(app.layout('id:rail-chat')!.y);
    expect(app.layout('id:rail-search')!.y).toBeGreaterThan(app.layout('id:rail-timeline')!.y);
    expect(app.layout('id:rail-search')!.y).toBeLessThan(app.layout('id:rail-settings')!.y);
    expect(app.texts()).not.toContain('全部工程');
    expect(app.shows('id:rail-home-hint')).toBe(false);
    await app.wait(1500);
    await app.screenshot(out(`home-project-${colorScheme}`));
    // hovered, it says it leads to every project
    await app.hover('id:rail-home');
    await app.waitFor('id:rail-home-hint', { timeout: 3000 });
    expect(app.texts().some((t) => t.includes('全部工程'))).toBe(true);
    await app.wait(800);
    await app.screenshot(out(`home-hover-${colorScheme}`));

    // the start screen, with the way back to the project at its top
    await app.press('id:rail-home');
    await app.waitFor('id:launcher');
    await app.waitFor('id:launch-back');
    expect(app.texts()).toContain('回到 Tobs');
    await app.wait(800);
    await app.screenshot(out(`home-launcher-${colorScheme}`));
    await app.press('id:launch-back');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 3000 });

    // from Settings too: Settings closes, the start screen shows
    await app.press('id:rail-settings');
    await app.press('id:rail-home');
    await app.waitFor('id:launch-back');
    await app.press('id:launch-back');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 3000 });
    expect(app.shows('id:stage')).toBe(true);
  }, 90000);

// an iPad held sideways (the web version): the logo is still at the top, and the start screen fits
for (const colorScheme of ['light', 'dark'] as const)
  test(`home on an iPad (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1180, height: 820, colorScheme, network: 'live', storage: STORAGE });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(1500);
    await app.screenshot(out(`home-ipad-${colorScheme}`));
    await app.press('id:rail-home');
    await app.waitFor('id:launch-back');
    await app.wait(800);
    await app.screenshot(out(`home-ipad-launcher-${colorScheme}`));
  }, 90000);

// the start screen at launch is not left from a project: no way back on it
test('home: the start screen at launch has no way back', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, network: 'live', storage: { ...STORAGE, 'moga.launcher': 'on' } });
  await app.waitFor('id:launcher', { timeout: 20000 });
  await app.waitFor('id:launch-recent', { timeout: 10000 });
  expect(app.shows('id:launch-back')).toBe(false);
}, 60000);
