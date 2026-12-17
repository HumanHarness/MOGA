// A note keeps the frame it was written on (features/note-frames.tsx): opened in 反馈, its picture shows above its
// thread with the circled part drawn over it, a stretch's first and last side by side, and 存到素材库 under them.
// Light and dark. Against `moga serve` on its default port with the seeded project (node scripts/studio-seed.ts) and
// two notes written with frame: true (a moment on team with a region, and the stretch 1 s to 2.5 s):
//   nsh test --target web test/note-frame-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a note shows the frame it was written on (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    // the preview is not needed here
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.press('id:rail-chat');
    await app.press('id:hub-feedback');
    await app.waitFor('id:feedback-panel', { timeout: 10000 });
    for (const [said, name, pictures] of [
      ['中间这组卡片太挤了，间距再大一点', 'moment', 1],
      ['开头这段节奏太慢', 'stretch', 2],
    ] as const) {
      await app.waitUntil(() => app.texts().some((t) => t.startsWith(said)), { timeout: 5000 });
      await app.press(`id:feedback-list >> label:${said}`);
      await app.waitFor('id:feedback-unfolded', { timeout: 5000 });
      await app.press('id:feedback-open-thread');
      await app.waitFor('id:note-frames', { timeout: 5000 });
      expect(app.count('id:note-frame')).toBe(pictures);
      // the region is drawn once the picture has loaded and its size is known
      if (name === 'moment') await app.waitFor('id:note-frame-region', { timeout: 5000 });
      expect(app.shows('text:存到素材库')).toBe(true);
      await app.wait(800);
      await app.screenshot(out(`note-frame-${name}-${colorScheme}`));
      if (name === 'moment') {
        // 存到素材库: the picture comes into the library as one of its own
        await app.press('id:note-frame-keep');
        await app.waitFor('text:已存到素材库', { timeout: 10000 });
      }
      await app.press('id:feedback-back');
    }
  }, 120000);
