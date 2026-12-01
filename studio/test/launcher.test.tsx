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
    // confirmed once, the look and the panels are left to Settings
    await app.press('id:launch-look-done');
    await app.waitUntil(() => !app.shows('id:launch-look'), { timeout: 3000 });
    await app.screenshot(out(`launcher-confirmed-${colorScheme}`));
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

// the shortest way in: say what to make, pick the agent (the latest DeepSeek, as live tests use); a project is made for it and the Studio opens on the agent at work
for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen: AI starts the project (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live', storage: { 'moga.settings': ZH, 'moga.onboarded': '1' } });
    await app.waitFor('id:launch-ask', { timeout: 20000 });
    await app.waitFor('id:launch-engine-deepseek', { timeout: 10000 });
    await app.wait(2500); // the launch's zoom
    await app.type('id:launch-ask-text', `做一支 5 秒的片子：白底，中间一行大字「你好 MOGA ${colorScheme}」淡入`);
    await app.press('id:launch-engine-deepseek');
    await app.screenshot(out(`launcher-ask-${colorScheme}`));
    await app.press('id:launch-ask-go');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 15000 });
    await app.waitUntil(() => app.texts().some((t) => t.includes(`你好 MOGA ${colorScheme}`)), { timeout: 15000 });
    expect(app.texts().some((t) => t.startsWith('做一支 5 秒的片子'))).toBe(true);
    await app.wait(20000);
    await app.screenshot(out(`launcher-ask-working-${colorScheme}`));
    // when the agent is done, the film it made is in the preview
    await app.waitFor('id:send', { timeout: 180000 });
    await app.wait(1500);
    await app.screenshot(out(`launcher-ask-done-${colorScheme}`));
  }, 240000);

// an AI set up before folds the choice away: its name, and a way to change it
test('start screen: the AI set up before', async () => {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.settings': JSON.stringify({ engine: 'deepseek' }) },
  });
  await app.waitFor('id:launch-ai-chosen', { timeout: 20000 });
  expect(app.shows('id:launch-engine-deepseek')).toBe(false);
  expect(app.shows('id:launch-look')).toBe(false);
  await app.wait(2500);
  await app.screenshot(out('launcher-returning'));
  await app.press('id:launch-ai-change');
  await app.waitFor('id:launch-engine-deepseek');
});
