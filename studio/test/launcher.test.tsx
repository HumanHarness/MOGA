// The start screen, on every launch: the sample project (the onboarding's way in), a new project, a project folder,
// the projects opened lately, and how the window looks and which panels it starts with.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.settings': ZH, 'moga.onboarded': '1' },
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.waitFor('id:launch-recent', { timeout: 10000 });
    for (const id of ['sample', 'new', 'open']) expect(app.shows(`id:launch-${id}`)).toBe(true);
    await app.wait(2500); // the launch's zoom
    await app.screenshot(out(`launcher-${colorScheme}`));
    // a new project: its name, then the Studio on it
    await app.press('id:launch-new');
    await app.waitFor('id:launch-field');
    await app.type('id:launch-field', `新品发布 ${colorScheme}`);
    await app.screenshot(out(`launcher-new-${colorScheme}`));
    await app.press('id:launch-go');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 10000 });
    // back to it from the projects panel; the simple layout has no timeline
    await app.press('id:rail-projects');
    await app.press('id:project-launcher');
    await app.waitFor('id:launcher');
    await app.press('id:preset-simple');
    await app.screenshot(out(`launcher-simple-${colorScheme}`));
    await app.press(`id:launch-recent >> text:新品发布 ${colorScheme}`);
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 10000 });
    await app.wait(500);
    expect(app.shows('id:timeline')).toBe(false);
    await app.screenshot(out(`launcher-simple-studio-${colorScheme}`));
  }, 90000);

test('start screen: the appearance follows the pick', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1280,
    height: 800,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.settings': ZH, 'moga.onboarded': '1' },
  });
  await app.waitFor('id:launcher', { timeout: 20000 });
  await app.press('label:深色');
  await app.wait(300);
  await app.screenshot(out('launcher-picked-dark'));
});
