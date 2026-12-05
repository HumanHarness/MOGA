// The Marketplace's media, light and dark: 音效 lists sounds one by one, each with its waveform, ▶ and length, and plays
// one at a time; 音乐 shows a CC-BY bed with its author and licence; 图片 shows pictures with their size; 视频 shows a
// poster and, under the pointer, one of the clip's ten frames; 导入 brings one sound alone into the project.
// Against a running `moga serve --project <a copy of examples/sample>` whose MOGA_HUB_URL is a local Hub with the
// official sound effects (`node scripts/sfx-package.ts --publish`) and a few media packages published.
// nsh test --target web test/market-media.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const WHOOSH = 'sfx/whoosh/whoosh-fast-soft-01.ogg';

for (const colorScheme of ['light', 'dark'] as const)
  test(`market media ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-market');
    await app.waitFor('id:online-grid', { timeout: 15000 });
    for (const k of ['image', 'video', 'music', 'sfx']) expect(app.shows(`id:market-kind-${k}`)).toBe(true);

    // 音效: sounds one by one, each to hear before importing; words narrow them, on Enter
    await app.press('id:market-kind-sfx');
    await app.waitFor('id:items-grid', { timeout: 15000 });
    await app.type('id:market-search', 'whoosh');
    await app.submit('id:market-search');
    await app.waitFor(`id:media-${WHOOSH}`, { timeout: 15000 });
    expect(app.shows('id:media-sfx/riser/riser-noise-01.ogg')).toBe(false);
    expect(app.shows(`id:media-wave-${WHOOSH}`)).toBe(true);
    expect(app.texts()).toContain('0.8 s');
    // the same sound in its category's pack and in the pack of all shows once
    expect(app.count(`id:media-${WHOOSH}`)).toBe(1);
    await app.press(`id:media-play-${WHOOSH}`);
    // it plays: its button now pauses it, and the waveform fills as it goes
    await app.waitUntil(() => (app.accessibility(`id:media-play-${WHOOSH}`)?.name ?? '').startsWith('暂停'), { timeout: 5000 });
    await app.wait(350);
    await app.screenshot(out(`market-media-sfx-${colorScheme}`));

    // one sound alone into the project
    // (already in from an earlier run, it says so)
    if (app.shows(`id:item-import-media-${WHOOSH}`)) await app.press(`id:item-import-media-${WHOOSH}`);
    await app.waitFor(`id:item-imported-media-${WHOOSH}`, { timeout: 20000 });

    // a cleared field lists every sound again
    await app.clear('id:market-search');
    await app.waitFor('id:media-sfx/click/click-soft-ui-01.ogg', { timeout: 10000 });

    // 音乐: a bed under a licence that asks for credit says who made it
    await app.press('id:market-kind-music');
    await app.waitFor('id:media-launch-sequence.mp3', { timeout: 15000 });
    // who made it, and the licence that asks for the credit
    expect(app.texts()).toContain('作者 Ana Lima · CC-BY 4.0 · MOGA');
    await app.wait(800);
    await app.screenshot(out(`market-media-music-${colorScheme}`));

    // 图片 and 视频
    await app.press('id:market-kind-image');
    await app.waitFor('id:media-coffee.webp', { timeout: 15000 });
    await app.wait(1200);
    await app.screenshot(out(`market-media-image-${colorScheme}`));
    await app.press('id:market-kind-video');
    await app.waitFor('id:media-video-studio-take.webm', { timeout: 15000 });
    await app.wait(800);
    await app.hover('id:media-video-studio-take.webm');
    await app.waitFor('id:media-frame-studio-take.webm', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`market-media-video-${colorScheme}`));
  }, 180000);
