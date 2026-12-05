// What is picked is talked about on a toolbar over the window, not in the 反馈与历史 panel, which a pick no longer opens:
// all of it shown at once with no hover (the path, 附近, tags: a touch screen has no hover), the grip moves it (inside
// the window, kept where it was left), Enter gives its words the focus, H hides the picked element and F shows it
// alone. nsh test --target web test/selection-toolbar.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
// the conversation and the preview: the 反馈与历史 panel is not on screen
const SIMPLE = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['preview'] },
    ],
  },
});
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a pick is talked about on the toolbar (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': SIMPLE },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // the headline, picked on the preview
    await pickOnFrame(app, SEEDED.headline);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    // the toolbar is where it is said
    expect(app.shows('id:toolbar-range')).toBe(true);
    // nothing waits for a hover: the path, the elements nearby and the tags are there from the pick on, the pointer
    // never having been over the toolbar
    expect(app.shows('id:toolbar-picked')).toBe(true);
    expect(app.shows('id:create-open')).toBe(true);
    await app.waitFor('id:toolbar-nearby', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`toolbar-${colorScheme}`));

    // F: the element alone, and back
    await app.keyboard.press('f');
    expect(app.accessibility('id:toolbar-focus')?.selected).toBe(true);
    await app.keyboard.press('f');
    expect(app.accessibility('id:toolbar-focus')?.selected).toBe(false);

    // H: hidden on the preview, and back
    await app.keyboard.press('h');
    expect(app.accessibility('id:toolbar-hide')?.selected).toBe(true);
    await app.keyboard.press('h');
    expect(app.accessibility('id:toolbar-hide')?.selected).toBe(false);

    // Enter: the words take the focus, so the next keys are words, not shortcuts
    await app.keyboard.press('enter');
    await app.keyboard.press('f');
    expect(app.value('id:toolbar-draft')).toBe('f');
    expect(app.accessibility('id:toolbar-focus')?.selected).toBe(false);
    await app.clear('id:toolbar-draft');

    // send: Enter does the chosen one (批注 + 引用 + 发送 by default: not pressed here, it would start an agent), Alt+Enter
    // the other (批注 + 引用: the note waits in the composer as a quote); the menu half chooses, naming both keys
    await app.type('id:toolbar-draft', '标题太挤');
    await app.keyboard.press('alt+enter');
    await app.waitUntil(() => app.value('id:toolbar-draft') === '', { timeout: 5000 });
    await app.press('id:toolbar-send-mode');
    await app.wait(300);
    await app.screenshot(out(`toolbar-send-menu-${colorScheme}`));
    await app.keyboard.press('escape');

    // long words: the field first takes a row of its own, send and the thumbs move below; cleared, one row again
    const field = () => app.layout('id:toolbar-draft')!;
    const actions = () => app.layout('id:toolbar-actions')!;
    expect(actions().y < field().y + field().height).toBe(true);
    await app.type('id:toolbar-draft', '标题和副标题挤在一起了，副标题往下挪一点，再把标题的字距收紧一些，看起来更整齐');
    await app.waitUntil(() => actions().y >= field().y + field().height, { timeout: 3000 });
    expect(field().width > app.layout('id:toolbar-words')!.width - 4).toBe(true);
    await app.wait(500);
    await app.screenshot(out(`toolbar-long-${colorScheme}`));
    await app.clear('id:toolbar-draft');
    await app.waitUntil(() => actions().y < field().y + field().height, { timeout: 3000 });

    // a new tag or dimension: the words, then 建标签 or 建维度, as tall as the field
    await app.press('id:create-open');
    await app.type('id:create-input', '节奏感');
    expect(app.layout('id:create-submit')!.height).toBe(app.layout('id:create-input')!.height);
    await app.wait(300);
    await app.screenshot(out(`toolbar-create-${colorScheme}`));
    await app.press('id:create-cancel');

    // its own surface moves it (here the 附近 label, no control), never out of the window, and it is kept there
    await app.waitFor('id:toolbar-nearby-label', { timeout: 5000 });
    const before = app.layout('id:selection-toolbar')!;
    await app.drag('id:toolbar-nearby-label', { x: -2000, y: -2000 });
    const moved = app.layout('id:selection-toolbar')!;
    expect(moved.x).toBe(0);
    expect(moved.y).toBe(0);
    expect(before.y > 0).toBe(true);
    await app.waitUntil(() => !!app.storage()['moga.toolbar-at'], { timeout: 3000 });
    await app.drag('id:toolbar-nearby-label', { x: 300, y: 200 });
    const again = app.layout('id:selection-toolbar')!;
    expect(again.x).toBe(300);
    expect(again.y).toBe(200);
    await app.wait(400);
    await app.screenshot(out(`toolbar-moved-${colorScheme}`));

    // several elements (a region circled on the frame): F shows only them, and Esc's ✕ lets the pick go
    await app.press('id:toolbar-close');
    await app.drag('id:inspector', { x: 160, y: 90 });
    await app.waitFor('id:toolbar-focus', { timeout: 5000 });
    await app.keyboard.press('f');
    expect(app.accessibility('id:toolbar-focus')?.selected).toBe(true);
    await app.keyboard.press('f');
    expect(app.accessibility('id:toolbar-focus')?.selected).toBe(false);
  }, 60000);
