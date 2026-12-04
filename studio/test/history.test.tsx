// History, a list of versions as a document's version history reads: the newest opens before and after on its own, a\n// version made for a comment says it, one waiting is kept or taken back whole, and going back to before one is a version\n// of its own.
// nsh test --target web test/history.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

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

// the demo's version made for the logo comment (Claude Code's step over MCP still waits for a look)
const LOGO = '结尾 logo 放大到 260，看得清';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a list of versions: the newest opens before and after, a version for a comment says it (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(800);
    await app.press('id:rail-history');
    await app.waitFor('id:history', { timeout: 10000 });
    // opening History opens the newest version, side by side with the changes outlined, its controls over the play bar
    await app.waitFor('id:history-looking', { timeout: 10000 });
    await app.waitFor('id:compare-bar', { timeout: 10000 });
    await app.waitFor('id:stage-before', { timeout: 10000 });
    expect(app.shows('id:compare-side')).toBe(true);
    await app.waitUntil(() => app.count('id:playbar-range') > 0, { timeout: 10000 });
    // versions only: no feedback composer, filters or scope toggle, no comment cards
    expect(app.shows('id:history-scope')).toBe(false);
    expect(app.shows('id:history-only-waiting')).toBe(false);
    expect(app.shows('id:history >> label:批注：标题出现太慢')).toBe(false);
    await app.wait(2500);
    await app.screenshot(out(`history-newest-${colorScheme}`));
    // a version made for a comment shows the comment's words under its title; pressed, it is the one compared
    await app.waitFor('id:history >> text:logo 再大一点，手机上看不清', { timeout: 5000 });
    await app.press(`id:history >> text:${LOGO}`);
    await app.waitFor(`id:history-looking >> text:${LOGO}`, { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`history-logo-${colorScheme}`));
    // an agent's version still waiting is kept or taken back whole, from its row
    await app.waitFor('label:保留这个版本', { timeout: 10000 });
    expect(app.shows('label:撤回这个版本')).toBe(true);
    // closing the compare from the held header
    await app.press('id:history-looking-close');
    await app.waitUntil(() => !app.shows('id:history-looking'), { timeout: 5000 });
  }, 90000);

test('a waiting version accepted whole; going back to before a version, then naming one (light)', async () => {
  const app = await start('light');
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  await app.press('id:rail-history');
  await app.waitFor('id:history', { timeout: 10000 });
  await app.waitFor('label:保留这个版本', { timeout: 10000 });
  await app.press('label:保留这个版本');
  await app.waitUntil(() => !app.shows('label:保留这个版本'), { timeout: 10000 });
  // going back to before the logo version: the project restored to just before it, as a version of its own
  await app.press(`id:history >> text:${LOGO}`);
  await app.waitFor(`id:history-looking >> text:${LOGO}`, { timeout: 10000 });
  const restores = () => app.texts().filter((t) => t.startsWith('恢复版本')).length;
  const before = restores();
  await app.press('id:compare-revert');
  await app.waitUntil(() => restores() > before, { timeout: 10000 });
  await app.wait(400);
  await app.screenshot(out('history-reverted-light'));
  // a named version
  await app.press('id:snapshot');
  await app.type('id:snapshot-name', '改完 logo');
  await app.press('id:snapshot-save');
  await app.waitFor('id:history >> text:改完 logo', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('history-snapshot-light'));
}, 90000);

test('a comment is a thread: what the agent changed, and the person says fixed or not yet (light)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  // the logo comment waits for the person's look
  await app.press('label:批注：logo 再大一点，手机上看不清');
  await app.waitFor('id:note-thread', { timeout: 5000 });
  await app.waitFor('id:review-accept', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('thread-waiting-light'));
  await app.press('id:review-reject');
  await app.waitFor('id:ask-options', { timeout: 5000 });
  await app.wait(300);
  await app.screenshot(out('thread-why-light'));
  await app.type('id:note-follow', '还是小，再大一点');
  await app.press('id:note-follow-send');
  await app.waitFor('text:还是小，再大一点', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('thread-reopened-light'));
}, 60000);

test('an accepted fix says what it keeps (dark)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'dark',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  // settled comments leave the track, like resolved comments in a document, until asked for
  await app.wait(300);
  await app.screenshot(out('comments-hidden-dark'));
  await app.press('id:show-resolved');
  await app.press('label:批注：按钮按下的时候形状来回变形');
  await app.waitFor('id:review-accepted', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('thread-accepted-dark'));
}, 60000);
