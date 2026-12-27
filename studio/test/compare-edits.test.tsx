// A reply's change opens from its one line in the chat into compare mode on the composition's own tab (no tab of its
// own), whose tab column lists the agent's edits one by one over the elements (each by its full message, wrapped), a
// handle between the two: a press on one shows that edit alone before and after, the list staying; the compare bar's ✕
// takes the tab back to itself. Against `moga serve` with the seeded project
// (node scripts/studio-seed.ts): nsh test --target web test/compare-edits.test.tsx
import { expect, test } from 'nsh/test';
import { comparing } from './place';
import { open, THEMES } from './studio';

const TEASER = 'id:tab-tsx-compositions/teaser.tsx';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`compare edits ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
    });
    const shown = (edit: string) => app.accessibility(`id:compare-edit-${edit}`)?.selected === true;
    await app.film('teaser');
    // a finished reply's steps are folded into one line; its change is one line too
    await app.waitFor('id:reply-work-toggle', { timeout: 15000 });
    expect(app.shows('id:thinking')).toBe(false);
    await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
    await app.screenshot(out(`chat-clean-${colorScheme}`));
    await app.press('id:turn-changes-mdemo02');
    await app.waitFor('id:compare-edits', { timeout: 10000 });
    await comparing(app);
    expect(shown('all')).toBe(true);
    await app.screenshot(out(`compare-edits-all-${colorScheme}`));
    // one edit alone, the list staying
    await app.press('id:compare-edit-1');
    await app.waitUntil(() => shown('1') && !shown('all'), { timeout: 10000 });
    await comparing(app);
    await app.screenshot(out(`compare-edits-one-${colorScheme}`));
    // compare mode is the composition's own tab: no tab of its own came up
    expect(app.count(TEASER)).toBe(1);
    // ✕: the tab back to itself, the edits gone with the compare
    await app.press('id:diff-close');
    await app.waitUntil(() => !app.shows('id:stage-before') && !app.shows('id:compare-edits'), { timeout: 5000 });
    expect(app.shows(TEASER)).toBe(true);
  }, 90000);

// settings-entry.tsx
test('a press on an edit is kept while the project gets a newer version under it', async () => {
  const app = await open('./settings-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
  });
  const shown = (edit: string) => app.accessibility(`id:compare-edit-${edit}`)?.selected === true;
  await app.film('teaser');
  await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
  await app.press('id:turn-changes-mdemo02');
  await app.waitFor('id:compare-edits', { timeout: 10000 });
  await comparing(app);
  await app.settled();
  await app.dragAndHold('id:compare-edit-1', { x: 0, y: 0 }, { hold: 50 });
  await app.keyboard.press('f7');
  await app.drop();
  await app.waitUntil(() => shown('1') && !shown('all'), { timeout: 10000 });
}, 90000);
