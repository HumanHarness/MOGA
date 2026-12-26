// The library opens as a grid of cards: each a 16:9 picture of the thing (a picture's own file, a frame of a
// composition, an asset or a video) or its kind's icon, with its title and what it is under it; a press opens it, a
// sound plays in place. 列表 switches back to rows. nsh test --target web test/library-grid.test.tsx, freshly seeded.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`the library as a grid of cards (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:library-grid', { timeout: 10000 });
    await app.waitFor('id:card-media-media/coffee.webp', { timeout: 10000 });
    // two cards side by side in the panel
    const a = app.layout('id:card-component-m3e-button')!,
      b = app.layout('id:card-component-m3e-chip')!;
    expect(a.y).toBe(b.y);
    expect(b.x > a.x + a.width).toBe(true);
    // frames of the composition and the video come in
    await app.wait(4000);
    await app.screenshot(out(`library-grid-${colorScheme}`));
    await app.scroll('id:library-grid', 1200);
    await app.waitFor('id:card-open-media-media/music.mp3', { timeout: 5000 });
    // a sound plays in place, its card says so
    await app.press('id:card-open-media-media/music.mp3');
    await app.waitFor('label:暂停 music.mp3', { timeout: 5000 });
    await app.press('id:card-open-media-media/music.mp3');
    // a picture opens in its tab on a double click
    await app.waitFor('id:card-open-media-media/coffee.webp', { timeout: 5000 });
    await app.press('id:card-open-media-media/coffee.webp');
    await app.press('id:card-open-media-media/coffee.webp');
    await app.waitFor('id:media-image', { timeout: 5000 });
    // 列表 goes back to rows
    await app.press('id:library-view-list');
    await app.waitFor('id:row-media-media/coffee.webp', { timeout: 5000 });
    await app.press('id:library-view-grid');
  }, 90000);
