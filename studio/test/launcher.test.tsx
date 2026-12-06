// The start screen, on every launch: the language at its top (how the window looks and the panels it starts with are
// asked when the first project opens); the sample project (the onboarding's way in), a new project, a project folder
// (the system's folder picker), a .moga file, and the projects opened lately. No way in asks the AI for a film: that
// is the project's conversation.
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
    // even the first time, nothing to fill in: Settings (the language among them) at the top right, then the ways in; none of them asks the AI
    // (the look and the layout are asked once a project opens)
    await app.waitFor('id:launch-settings', { timeout: 10000 });
    for (const id of ['sample', 'new', 'open', 'pack']) expect(app.shows(`id:launch-${id}`)).toBe(true);
    expect(app.shows('id:launch-ai')).toBe(false);
    await app.wait(3500); // the launch's zoom, and the scroll bar fades
    await app.screenshot(out(`launcher-${colorScheme}`));
    // a new project: its name, then the Studio on it, in the simple layout picked as it opens (no 反馈与历史)
    await app.press('id:launch-new');
    await app.waitFor('id:launch-field');
    // a name of its own on every run: a project folder keeps its name
    await app.type('id:launch-field', `新品发布 ${colorScheme} ${Date.now() % 100000}`);
    await app.screenshot(out(`launcher-new-${colorScheme}`));
    await app.press('id:launch-go');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 10000 });
    // the first project opened asks how the window looks, then which way to work: chat only, chat and preview, or
    // with 反馈与历史 beside them
    await app.waitFor('id:setup-look', { timeout: 10000 });
    await app.wait(600);
    await app.screenshot(out(`launcher-setup-look-${colorScheme}`));
    await app.press('id:setup-next');
    await app.waitFor('id:preset-simple', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`launcher-layout-${colorScheme}`));
    await app.press('id:preset-simple');
    await app.press('id:layout-go');
    await app.waitUntil(() => !app.shows('id:layout-dialog'), { timeout: 3000 });
    await app.wait(500);
    expect(app.shows('id:history')).toBe(false);
    await app.screenshot(out(`launcher-simple-studio-${colorScheme}`));
    // back to it from the rail's 全部工程, and into it again: answered once, the look and the layout stay in Settings
    await app.press('id:rail-home');
    await app.waitFor('id:launch-recent');
  }, 90000);

test('first project: the appearance follows the pick', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1280,
    height: 800,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', ...SEEN },
  });
  await app.waitFor('id:launch-new', { timeout: 20000 });
  await app.press('id:launch-new');
  await app.type('id:launch-field', `外观 ${Date.now() % 100000}`);
  await app.press('id:launch-go');
  await app.waitFor('id:setup-look', { timeout: 10000 });
  await app.press('label:深色');
  await app.wait(300);
  await app.screenshot(out('launcher-picked-dark'));
});
