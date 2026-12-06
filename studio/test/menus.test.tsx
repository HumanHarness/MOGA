// Right-click menus, light and dark, on the web target: the rail and panel headers make the same moves as the desktop's,
// a library row files, renames, copies and deletes (asking first), the preview's frame, a play-bar tick, a message
// and a conversation in the list each have their own. Against a running `moga serve` with the seeded project
// (node scripts/studio-seed.ts). Pictures land in out/menus/.
// nsh test --target web test/menus.test.tsx
import { expect, open, test } from 'nsh/test';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/menus/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`right-click menus ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it
    await app.drag('id:rail-chat', { x: 0, y: 0 });

    // the rail: on the web too, the header's moves
    await app.rightClick('id:rail-library');
    await app.waitFor('text:放进这个面板当标签', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`rail-${colorScheme}`));
    await app.keyboard.press('Escape');

    // a library row: open, quote, export, then move, rename, copy its name, and delete after asking
    await app.press('id:rail-library');
    await app.waitFor('id:item-composition-teaser', { timeout: 10000 });
    await app.rightClick('id:item-composition-teaser');
    await app.waitFor('id:menu-delete-composition-teaser', { timeout: 3000 });
    expect(app.shows('id:menu-rename-composition-teaser')).toBe(true);
    expect(app.shows('id:menu-copy-composition-teaser')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`library-${colorScheme}`));
    await app.press('id:menu-delete-composition-teaser');
    await app.waitFor('id:ask-first', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`delete-ask-${colorScheme}`));
    // asked, and nothing goes until the person says so
    await app.press('id:ask-first-no');
    await app.wait(400);
    expect(app.shows('id:item-composition-teaser')).toBe(true);

    // the preview: a right click on an element picks it and offers what the toolbar and the keys do (the pointer rests
    // on it first, as a hand's does, so the stage has said what is under it)
    await app.hover('id:inspector');
    await app.waitFor('id:hovered-box', { timeout: 5000 });
    await app.rightClick('id:inspector');
    await app.waitFor('id:menu-solo', { timeout: 3000 });
    expect(app.shows('id:menu-copy-id')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`preview-${colorScheme}`));
    // the menu's 取消选中 lets the pick go, and the toolbar with it
    await app.press('id:menu-clear');
    await app.wait(400);

    // a preview tab: its format, the message, its name, a video, another name; pinning and where tabs go; closing
    await app.rightClick('id:tab-handle-composition-teaser');
    await app.waitFor('id:tab-menu-rename', { timeout: 3000 });
    expect(app.shows('id:tab-menu-quote')).toBe(true);
    expect(app.shows('id:tab-menu-close')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`tab-${colorScheme}`));
    await app.keyboard.press('Escape');

    // what was said on the play bar (here a row of the chip it shares with a mark): open it, go there, quote it, settle it
    await app.rightClick(await said(app, '标题停太久，最后半秒画面是死的，提前接下一个动作'));
    await app.waitFor('text:跳到这里', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`tick-${colorScheme}`));
    await app.keyboard.press('Escape');
    await app.keyboard.press('Escape');

    // a version in 历史: compare it, restore it or go back to before it, copy its id
    await app.rightClick('text:结尾 logo 放大到 260，看得清');
    await app.waitFor('text:对比前后', { timeout: 3000 });
    expect(app.shows('text:复制 id')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`history-${colorScheme}`));
    await app.keyboard.press('Escape');

    // the conversation: a message, then a conversation in the list
    await app.press('id:rail-chat');
    await app.press('id:sessions');
    await app.rightClick('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('text:重命名…', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`session-${colorScheme}`));
    await app.keyboard.press('Escape');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:messages', { timeout: 15000 });
    await app.rightClick('id:message-user');
    await app.waitFor('text:复制文字', { timeout: 3000 });
    expect(app.shows('text:再编辑一次')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`message-${colorScheme}`));
    await app.keyboard.press('Escape');
  }, 180_000);
}
