// Compare mode's 撤回此改动 under a changed row of the element list: a field a later edit changed again is listed first
// (the field, its value before the change and now) with 撤回其余字段 / 仍然覆盖 / 取消; with none, the row's part of the
// change goes back at once, as a version of its own, and the row says 已撤回.
// nsh test --target web test/element-revert.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, test } from 'nsh/test';
import { openHistoryMenu, quiet } from './place';
import { open, THEMES, type Studio } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const REVERT = 'id:element-revert-card';
const BACK = 'id:element-reverted-card';

async function compared(colorScheme: 'light' | 'dark', key: 'f6' | 'f7') {
  const app = await open('./element-revert-entry.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, storage: { 'moga.settings': ZH } });
  await app.waitFor('id:clock', { timeout: 60000 });
  await quiet(app);
  await app.keyboard.press(key);
  await app.waitFor(REVERT, { timeout: 30000 });
  return app;
}
/** The composition's file as the server has it. */
const written = async (app: Studio) => {
  await openHistoryMenu(app);
  await app.waitFor('id:history-popup', { timeout: 10000 });
};

for (const colorScheme of THEMES) {
  test(`撤回此改动 at once: a version of its own, which undo takes back (${colorScheme})`, async () => {
    const app = await compared(colorScheme, 'f7');
    await app.press(REVERT);
    expect(app.shows('id:revert-conflicts')).toBe(false);
    await app.waitFor(BACK, { timeout: 10000 });
    await app.screenshot(out(`element-revert-done-${colorScheme}`));
    await written(app);
    await app.waitFor('id:history-popup >> text:撤回 card/mark', { timeout: 10000 });
    await app.keyboard.press('Escape');
    await app.waitUntil(() => !app.shows('id:history-popup'), { timeout: 5000 });
    await app.keyboard.press('mod+z');
    await app.waitFor(REVERT, { timeout: 10000 });
  }, 120000);

  test(`撤回此改动 on a field changed again since asks first (${colorScheme})`, async () => {
    const app = await compared(colorScheme, 'f6');
    await app.press(REVERT);
    await app.waitFor('id:revert-conflicts', { timeout: 10000 });
    // the width changed again; the words did not, so they are not asked about
    expect(app.shows('id:revert-conflict-0 >> text:card/mark · w')).toBe(true);
    expect(app.shows('text:改动前 260')).toBe(true);
    expect(app.shows('text:现在 280')).toBe(true);
    expect(app.shows('id:revert-conflict-1')).toBe(false);
    await app.screenshot(out(`element-revert-conflicts-${colorScheme}`));
    // cancelled: nothing written, the row still offers it
    await app.press('id:revert-conflicts-cancel');
    await app.waitUntil(() => !app.shows('id:revert-conflicts'), { timeout: 5000 });
    expect(app.shows(REVERT)).toBe(true);
    // the rest: the words go back, the width stays as it is now and is asked about again
    await app.press(REVERT);
    await app.press('id:revert-conflicts-skip');
    // said once the change was read again
    await app.waitUntil(() => app.texts().some((t) => t.includes('保留了 1 个后来改过的字段')), { timeout: 10000 });
    expect(app.shows(BACK)).toBe(false);
    await app.press(REVERT);
    await app.waitFor('id:revert-conflict-0', { timeout: 10000 });
    // overwritten all the same: all of it is back
    await app.press('id:revert-conflicts-force');
    await app.waitFor(BACK, { timeout: 10000 });
  }, 120000);
}
