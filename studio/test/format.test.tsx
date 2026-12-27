// A new composition with its size and frame rate, changing the format of the open one, and undoing that with the keys.
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`composition format and undo (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH, 'moga.library-view': 'list' },
    });
    await app.staged({ timeout: 20000 });
    // change the open film to 60 fps from its tab's menu; the frame count follows
    await app.film('teaser');
    // what an agent changed before is kept by itself as the project opens, and says so where the undo below is said
    await app.settled();
    await app.choose('id:tab-handle-tsx-compositions/teaser.tsx', '画幅、帧率和背景');
    await app.waitFor('id:format-dialog');
    expect(app.shows('id:format-kind-bar')).toBe(false);
    await app.press('id:segment-60');
    await app.screenshot(out(`format-edit-${colorScheme}`));
    await app.press('id:format-save');
    await app.waitFor('id:format-dialog', { timeout: 5000, state: 'gone' });
    // the change is saved; the preview's title says the new rate once the project has been read again
    await app.waitUntil(() => app.texts().some((t) => t.includes('· 60 fps ·')));
    await app.press('id:clock-unit');
    await app.clear('id:clock');
    await app.type('id:clock', '120');
    await app.submit('id:clock');
    await app.waitUntil(() => app.value('id:clock') === '120', { timeout: 3000 });
    await app.press('id:clock-unit');
    await app.waitUntil(() => app.value('id:clock') === '0:02.00', { timeout: 3000 });
    // undo takes it back to 30 fps, redo to 60 again: the same 2 s is 60 frames, then 120
    const frames = async (n: number) => {
      await app.press('id:clock-unit');
      await app.waitUntil(() => app.value('id:clock') === String(n), { timeout: 5000 });
      await app.press('id:clock-unit');
    };
    // what was undone is said for a moment only, so it is looked for before the frames are read
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('撤回：')), { timeout: 3000 });
    await app.screenshot(out(`undo-${colorScheme}`));
    await frames(60);
    await app.keyboard.press('mod+shift+z');
    await frames(120);
    await app.keyboard.press('mod+z');
    await frames(60);
  }, 120000);
