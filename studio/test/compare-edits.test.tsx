// A reply's change opens from its one line in the chat into compare mode on the composition's own tab (no tab of its
// own), whose tab column lists the agent's edits one by one over the elements (each by its full message, wrapped), a
// handle between the two: a press on one shows that edit alone before and after, the list staying; the compare bar's ✕
// takes the tab back to itself. Against `moga serve` with the seeded project
// (node scripts/studio-seed.ts --plain): nsh test --target web test/compare-edits.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`compare edits ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.library-view': 'list',
      },
    });
    await app.waitFor('id:messages', { timeout: 20000 });
    await app.press('id:sessions');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    // a finished reply's steps are folded into one line; its change is one line too
    await app.waitFor('id:reply-work-toggle', { timeout: 15000 });
    expect(app.shows('id:thinking')).toBe(false);
    await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
    await app.screenshot(out(`chat-clean-${colorScheme}`));
    await app.press('id:turn-changes-mdemo02');
    await app.waitFor('id:compare-edits', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`compare-edits-all-${colorScheme}`));
    // one edit alone, the list staying
    await app.press('id:compare-edit-1');
    await app.waitFor('id:compare-edits', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`compare-edits-one-${colorScheme}`));
    // compare mode is the composition's own tab: no tab of its own came up
    expect(app.count('id:tab-handle-composition-teaser')).toBe(1);
    // ✕: the tab back to itself, the edits gone with the compare
    await app.press('id:diff-close');
    await app.wait(500);
    expect(app.shows('id:stage-before')).toBe(false);
    expect(app.shows('id:compare-edits')).toBe(false);
    expect(app.shows('id:tab-handle-composition-teaser')).toBe(true);
  }, 90000);
