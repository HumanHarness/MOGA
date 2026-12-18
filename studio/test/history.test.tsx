import { openHistoryMenu } from './place';
// History, from the preview header, a list of versions as a document's version history reads: a version made for a
// comment says it, a row pressed puts the composition's own tab in compare mode (✕ on the compare bar leaves it), and
// taking one back from the compare bar, and naming one, are versions of their own.
// nsh test --target web test/history.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { openVersion } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

const start = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });

// the demo's version made for the logo comment
const LOGO = '结尾 logo 放大到 260，看得清';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a list of versions: a version for a comment says it, a row opens compare mode (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(800);
    await openHistoryMenu(app);
    await app.waitFor('id:history-popup', { timeout: 10000 });
    // the whole project's versions
    await app.press('id:history-scope-project');
    await app.waitFor('id:history', { timeout: 10000 });
    // opening History compares nothing by itself: the preview stays on the composition
    expect(app.shows('id:stage-before')).toBe(false);
    // versions only: no comment cards
    expect(app.shows('id:history >> label:批注：标题出现太慢')).toBe(false);
    // a version made for a comment shows the comment's words under its title
    await app.waitFor('id:history >> text:logo 再大一点，手机上看不清', { timeout: 5000 });
    await app.wait(1000);
    await app.screenshot(out(`history-list-${colorScheme}`));
    // pressed, it is the one compared, in the composition's own tab, its controls over the play bar
    await app.press(`id:history >> text:${LOGO}`);
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.waitFor('id:compare-bar', { timeout: 10000 });
    expect(app.shows('id:compare-side')).toBe(true);
    expect(app.count('id:tab-handle-composition-teaser')).toBe(1);
    await app.waitUntil(() => app.count('id:playbar-range') > 0, { timeout: 10000 });
    await app.keyboard.press('Escape');
    await app.wait(2500);
    await app.screenshot(out(`history-logo-${colorScheme}`));
    // closing the compare from the compare bar
    await app.press('id:diff-close');
    await app.waitUntil(() => !app.shows('id:stage-before'), { timeout: 5000 });
  }, 90000);

test('taking a version back (light)', async () => {
  const app = await start('light');
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  // taking the logo version back from the compare bar: only what it changed, as a version of its own
  await openVersion(app, LOGO);
  const restores = () => app.texts().filter((t) => t.startsWith(`撤销：${LOGO}`)).length;
  await app.press('id:compare-revert');
  await openHistoryMenu(app);
  await app.waitFor('id:history-popup', { timeout: 10000 });
  await app.waitUntil(() => restores() > 0, { timeout: 10000 });
  await app.wait(400);
  await app.screenshot(out('history-reverted-light'));
}, 90000);

test('name a version in the project history and read it again after reopening', async () => {
  const app = await start('light');
  const name = `改完 logo ${Date.now()}`;
  await app.waitFor('id:stage', { timeout: 15000 });
  await openHistoryMenu(app);
  await app.press('id:history-scope-project');
  // a named version, from the whole project's tab
  await app.press('id:snapshot');
  await app.type('id:snapshot-name', name);
  await app.press('id:snapshot-save');
  await app.waitFor(`id:history >> text:${name}`, { timeout: 5000 });
  await app.keyboard.press('Escape');
  await app.waitUntil(() => !app.shows('id:history-popup'));
  await openHistoryMenu(app);
  await app.waitFor(`id:history >> text:${name}`);
  await app.wait(400);
  await app.screenshot(out('history-snapshot-light'));
}, 90000);

test("go back to a reply's checkpoint and undo it in the same conversation", async () => {
  const app = await start('light');
  const button = 'id:before-mdemo02';
  await app.waitFor(button, { timeout: 15000 });
  await app.press(button);
  await app.waitFor(`${button} >> text:撤销回退`, { timeout: 10000 });
  await app.press(button);
  await app.waitFor(`${button} >> text:回到这条之前`, { timeout: 10000 });
  const restores = app.requests().filter((r) => r.url.endsWith('/api/ops/restore'));
  expect(restores.length).toBe(2);
  const [back, undo] = restores.map((r) => JSON.parse(r.body!));
  expect(back.commit === undo.commit).toBe(false);
  expect(undo.message).toBe('撤销回退');
  await openHistoryMenu(app);
  await app.press('id:history-scope-project');
  await app.waitFor('id:history >> text:撤销回退');
}, 90000);
