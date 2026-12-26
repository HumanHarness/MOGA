import { openHistoryMenu } from './place';
// Compare mode's 撤回此改动 under a changed row of the element list: a field a later edit changed again is listed first
// (the field, its value before the change and now) with 撤回其余字段 / 仍然覆盖 / 取消; with none, the row's part of the
// change goes back at once, as a version of its own, and the row says 已撤回.
// nsh test --target web test/element-revert.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts --review-changes, served on 28792).
import { expect, open, test } from 'nsh/test';
import { openVersion } from './place';

const SERVER = 'http://127.0.0.1:28792';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// Two edits to the logo of the end card.
const REMAKE = '缩小结尾标志';
const LOGO = '再放大结尾标志';

for (const colorScheme of ['light', 'dark'] as const)
  test(`撤回此改动: changed again since asks first; otherwise back at once, 已撤回 (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(2000);

    // the remake: its end card's logo size was changed again later, so the revert asks before writing anything
    await openVersion(app, REMAKE);
    await app.waitFor('id:element-revert-endcard-world', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`element-revert-rows-${colorScheme}`));
    await app.press('id:element-revert-endcard-world');
    await app.waitFor('id:revert-conflicts', { timeout: 10000 });
    await app.waitFor('id:revert-conflict-0', { timeout: 5000 });
    await app.waitFor('text:endcard-world/logo · size', { timeout: 5000 });
    expect(app.shows('text:改动前 260')).toBe(true);
    expect(app.shows('text:现在 280')).toBe(true);
    await app.wait(600);
    await app.screenshot(out(`element-revert-conflicts-${colorScheme}`));
    // cancelled: nothing written, the row still offers it
    await app.press('id:revert-conflicts-cancel');
    await app.waitUntil(() => !app.shows('id:revert-conflicts'), { timeout: 5000 });
    expect(app.shows('id:element-revert-endcard-world')).toBe(true);
    await app.press('id:diff-close');
    await app.waitUntil(() => !app.shows('id:stage-before'), { timeout: 5000 });

    // the logo step: nothing changed since, so it goes back at once
    await openVersion(app, LOGO);
    await app.waitFor('id:element-revert-endcard-world', { timeout: 10000 });
    await app.press('id:element-revert-endcard-world');
    expect(app.shows('id:revert-conflicts')).toBe(false);
    await app.waitFor('id:element-reverted-endcard-world', { timeout: 10000 });
    // a version of its own on top of the history
    await openHistoryMenu(app);
    await app.waitFor('id:history-popup', { timeout: 10000 });
    await app.waitFor('id:history-popup >> text:撤回 endcard-world/logo', { timeout: 10000 });
    await app.keyboard.press('Escape');
    await app.wait(1500);
    await app.screenshot(out(`element-revert-done-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitFor('text:撤回：撤回 endcard-world/logo', { timeout: 10000 });
  }, 120000);
