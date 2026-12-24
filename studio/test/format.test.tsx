// A new composition with its size and frame rate, changing the format of the open one, and undoing that with the keys.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`composition format and undo (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // change the open film to 60 fps from its tab's menu; the frame count follows
    await app.rightClick('id:tab-tsx-compositions/teaser.tsx');
    await app.press('text:画幅、帧率和背景');
    await app.waitFor('id:format-dialog');
    expect(app.shows('id:format-kind-bar')).toBe(false);
    await app.press('id:segment-60');
    await app.screenshot(out(`format-edit-${colorScheme}`));
    await app.press('id:format-save');
    await app.waitFor('id:format-dialog', { timeout: 5000, state: 'gone' });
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
    await app.keyboard.press('mod+z');
    await frames(60);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('撤回：')), { timeout: 3000 });
    await app.screenshot(out(`undo-${colorScheme}`));
    await app.keyboard.press('mod+shift+z');
    await frames(120);
    await app.keyboard.press('mod+z');
    await frames(60);

    // a new vertical composition at 25 fps opens in its own tab
    await app.press('id:rail-library');
    await app.press('id:new-composition');
    await app.waitFor('id:format-name');
    await app.type('id:format-name', `vert-${colorScheme}`);
    // 9:16 for short video, then its 2K size; a custom size swaps sides; back to 9:16 1080p at 25 fps
    await app.press('id:shape-tall');
    await app.press('id:size-1440x2560');
    await app.waitFor('text:1440×2560 · 9:16 竖屏');
    await app.screenshot(out(`format-shapes-${colorScheme}`));
    await app.press('id:shape-custom');
    await app.press('id:format-swap');
    await app.waitFor('text:2560×1440 · 16:9 横屏');
    await app.screenshot(out(`format-custom-${colorScheme}`));
    await app.press('id:shape-tall');
    await app.press('id:size-1080x1920');
    await app.press('id:segment-25');
    await app.screenshot(out(`format-new-${colorScheme}`));
    await app.press('id:format-save');
    await app.waitFor(`id:tab-handle-tsx-compositions/vert-${colorScheme}.tsx`, { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`format-vertical-${colorScheme}`));
  }, 180000);
