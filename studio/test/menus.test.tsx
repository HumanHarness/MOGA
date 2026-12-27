// Right-click menus, light and dark, on the web target: the rail and panel headers make the same moves as the desktop's,
// a library row files, renames, copies and deletes (asking first), a preview tab, a play-bar tick, a version, a message
// and a conversation in the list each have their own. Against a running `moga serve` with the seeded project
// (node scripts/studio-seed.ts). Pictures land in out/menus/.
// nsh test --target web test/menus.test.tsx
import { expect, test } from 'nsh/test';
import { openHistoryMenu } from './place';
import { said } from './said';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/menus/${name}.png`;

for (const colorScheme of THEMES)
  test(`right-click menus ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      platform: 'web',
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH, 'moga.library-view': 'list' },
    });
    await app.film('teaser');

    // the rail: on the web too, the header's moves
    await app.rightClick('id:rail-library');
    await app.waitFor('text:放进这个面板当标签', { timeout: 3000 });
    await app.screenshot(out(`rail-${colorScheme}`));
    await app.keyboard.press('Escape');

    // a library row: open, quote, export, then move, rename, copy its name, and delete after asking
    await app.press('id:rail-library');
    await app.waitFor('id:item-composition-teaser', { timeout: 10000 });
    await app.rightClick('id:item-composition-teaser');
    await app.waitFor('id:menu-delete-composition-teaser', { timeout: 3000 });
    expect(app.shows('id:menu-rename-composition-teaser')).toBe(true);
    expect(app.shows('id:menu-copy-composition-teaser')).toBe(true);
    await app.screenshot(out(`library-${colorScheme}`));
    await app.press('id:menu-delete-composition-teaser');
    await app.waitFor('id:ask-first', { timeout: 3000 });
    await app.screenshot(out(`delete-ask-${colorScheme}`));
    // asked, and nothing goes until the person says so
    await app.press('id:ask-first-no');
    await app.waitUntil(() => !app.shows('id:ask-first'), { timeout: 3000 });
    expect(app.shows('id:item-composition-teaser')).toBe(true);

    // a preview tab: its format, the message, its name, a video, another name; pinning and where tabs go; closing
    await app.rightClick('id:tab-handle-tsx-compositions/teaser.tsx');
    await app.waitFor('id:tab-menu-rename', { timeout: 3000 });
    expect(app.shows('id:tab-menu-quote')).toBe(true);
    expect(app.shows('id:tab-menu-close')).toBe(true);
    await app.screenshot(out(`tab-${colorScheme}`));
    await app.keyboard.press('Escape');

    // what was said on the play bar (here a row of the chip it shares with a mark): open it, go there, quote it, settle it
    await app.rightClick(await said(app, '标题停太久，最后半秒画面是死的，提前接下一个动作'));
    await app.waitFor('text:跳到这里', { timeout: 3000 });
    await app.screenshot(out(`tick-${colorScheme}`));
    await app.keyboard.press('Escape');
    await app.keyboard.press('Escape');

    // a version in 历史: compare it, restore it or go back to before it, copy its id
    await openHistoryMenu(app);
    await app.press('id:history-scope-project');
    await app.waitFor('id:history >> text:结尾 logo 放大到 260，看得清');
    await app.rightClick('id:history >> text:结尾 logo 放大到 260，看得清');
    await app.waitFor('text:对比前后', { timeout: 3000 });
    expect(app.shows('text:复制 id')).toBe(true);
    await app.screenshot(out(`history-${colorScheme}`));
    await app.keyboard.press('Escape');

    // the conversation: a message, then a conversation in the list
    await app.press('id:rail-chat');
    await app.press('id:sessions');
    await app.rightClick('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('text:重命名…', { timeout: 3000 });
    await app.screenshot(out(`session-${colorScheme}`));
    await app.keyboard.press('Escape');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:messages', { timeout: 15000 });
    await app.rightClick('id:message-user');
    await app.waitFor('text:复制文字', { timeout: 3000 });
    expect(app.shows('text:再编辑一次')).toBe(true);
    await app.screenshot(out(`message-${colorScheme}`));
    await app.keyboard.press('Escape');
  }, 180_000);
