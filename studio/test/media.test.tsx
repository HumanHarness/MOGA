// The library's pictures and sounds are seen and heard, not only cited: each row has its file's kind on the left and,
// far right, a picture's thumbnail or a filled play button. A picture opens in a tab of its own, and so does a sound,
// with its play button and where it is. nsh test --target web test/media.test.tsx, against a freshly seeded demo.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`pictures and sounds in the library, and in a tab (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:thumb-media/coffee.webp', { timeout: 10000 });
    expect(app.shows('id:play-media-media/music.mp3')).toBe(true);
    expect(app.shows('id:play-reference-media/reference.mp4')).toBe(true);
    await app.wait(500);
    await app.screenshot(out(`library-media-${colorScheme}`));
    // the picture opens in a tab of its own, seen whole
    await app.press('id:thumb-media/coffee.webp');
    await app.waitFor('id:media-image', { timeout: 5000 });
    expect(app.texts()).toContain('coffee.webp');
    await app.wait(500);
    await app.screenshot(out(`media-image-${colorScheme}`));
    // a sound plays from its row, and its tab shows the same player
    await app.press('id:play-media-media/music.mp3');
    await app.waitFor('label:暂停 music.mp3', { timeout: 5000 });
    await app.press('id:open-media-media/music.mp3');
    await app.waitFor('id:media-sound', { timeout: 5000 });
    expect(app.shows('id:media-play')).toBe(true);
    await app.wait(500);
    await app.screenshot(out(`media-sound-${colorScheme}`));
    await app.press('id:media-play');
  }, 60000);
