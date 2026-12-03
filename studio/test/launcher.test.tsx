// The start screen, on every launch: the language at its top (how the window looks and the panels it starts with are
// asked when the first project opens); the
// sample project (the onboarding's way in), a new project, a new project the AI makes, a project folder, and the
// projects opened lately.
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
    // even the first time, nothing to fill in: the language at the top, then the ways in, and no API key until the AI
    // is the way in (the look and the layout are asked once a project opens)
    await app.waitFor('id:launch-lang', { timeout: 10000 });
    for (const id of ['sample', 'new', 'ai', 'open']) expect(app.shows(`id:launch-${id}`)).toBe(true);
    await app.wait(2500); // the launch's zoom
    expect(app.shows('id:launch-ask')).toBe(false);
    await app.wait(1000); // the scroll bar fades
    await app.screenshot(out(`launcher-${colorScheme}`));
    await app.press('id:launch-ai');
    await app.waitFor('id:launch-ask');
    await app.screenshot(out(`launcher-ai-${colorScheme}`));
    // a new project: its name, then the Studio on it, in the simple layout picked as it opens (no timeline)
    await app.press('id:launch-new');
    await app.waitFor('id:launch-field');
    expect(app.shows('id:launch-ask')).toBe(false);
    // a name of its own on every run: a project folder keeps its name
    await app.type('id:launch-field', `新品发布 ${colorScheme} ${Date.now() % 100000}`);
    await app.screenshot(out(`launcher-new-${colorScheme}`));
    await app.press('id:launch-go');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 10000 });
    // the first project opened asks how the window looks, then which way to work: chat only, chat and preview, or
    // with the timeline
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
    expect(app.shows('id:timeline')).toBe(false);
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

// the shortest way in: say what to make, pick the agent (the latest DeepSeek, as live tests use); a project is made for it and the Studio opens on the agent at work
for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen: AI starts the project (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done' },
    });
    await app.waitFor('id:launch-ai', { timeout: 20000 });
    await app.press('id:launch-ai');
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
    storage: { 'moga.ask-analytics': 'off', 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.settings': JSON.stringify({ engine: 'deepseek' }) },
  });
  await app.waitFor('id:launch-ai', { timeout: 20000 });
  await app.press('id:launch-ai');
  await app.waitFor('id:launch-ai-chosen');
  expect(app.shows('id:launch-engine-deepseek')).toBe(false);
  expect(app.shows('id:launch-look')).toBe(false);
  await app.wait(2500);
  await app.screenshot(out('launcher-returning'));
  await app.press('id:launch-ai-change');
  await app.waitFor('id:launch-engine-deepseek');
});
