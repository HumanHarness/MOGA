// The start screen, on every launch: the first time, how the window looks and which panels it starts with; then the
// sample project (the onboarding's way in), a new project, a project folder (the system's folder picker), a .moga
// file, and the projects opened lately. No way in asks the AI for a film: that is the project's conversation.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
// what's new was seen: it would cover the start screen
const SEEN = { 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', ...SEEN },
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    // the first time, only the look and the panels: the ways in wait until they are confirmed
    await app.waitFor('id:launch-look', { timeout: 10000 });
    for (const id of ['sample', 'new', 'open', 'pack']) expect(app.shows(`id:launch-${id}`)).toBe(false);
    await app.wait(2500); // the launch's zoom
    await app.screenshot(out(`launcher-look-${colorScheme}`));
    await app.press('id:preset-simple');
    await app.press('id:launch-look-done');
    await app.waitUntil(() => !app.shows('id:launch-look'), { timeout: 3000 });
    // then the ways in; none of them asks the AI
    for (const id of ['sample', 'new', 'open', 'pack']) expect(app.shows(`id:launch-${id}`)).toBe(true);
    expect(app.shows('id:launch-ai')).toBe(false);
    await app.wait(1000); // the scroll bar fades
    await app.screenshot(out(`launcher-${colorScheme}`));
    // a new project: its name, then the Studio on it, in the simple layout picked above (no timeline)
    await app.press('id:launch-new');
    await app.waitFor('id:launch-field');
    // a name of its own on every run: a project folder keeps its name
    await app.type('id:launch-field', `新品发布 ${colorScheme} ${Date.now() % 100000}`);
    await app.screenshot(out(`launcher-new-${colorScheme}`));
    await app.press('id:launch-go');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 10000 });
    await app.wait(500);
    expect(app.shows('id:timeline')).toBe(false);
    await app.screenshot(out(`launcher-simple-studio-${colorScheme}`));
    // back to it from the rail's 全部工程: confirmed once, the look stays in Settings
    await app.press('id:rail-home');
    await app.waitFor('id:launch-recent');
    expect(app.shows('id:launch-look')).toBe(false);
  }, 90000);

test('start screen: the appearance follows the pick', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1280,
    height: 800,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1' },
  });
  await app.waitFor('id:launcher', { timeout: 20000 });
  await app.press('label:深色');
  await app.wait(300);
  await app.screenshot(out('launcher-picked-dark'));
});
