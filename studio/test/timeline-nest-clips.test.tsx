// 嵌套为轨道合成 on the web target (issue 2210; studio/features/timeline-clip-menu.ts, precompose.ts nestClips): three
// subtitles, each on a track of its own, picked together (F8, timeline-nest-entry.tsx) and nested from a clip's menu. One clip takes their place on
// the highest of their tracks, under the logo's track, from the first start to the last end; the snack bar's 打开 opens
// the new track composition, which holds them on their three tracks, and the undo key puts them back. Pictures land in
// out/studio-nsh/timeline-nest-clips-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--subtitles` (node
// scripts/studio-seed.ts --subtitles), whose `subs` it opens: nsh test --target web test/timeline-nest-clips.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** A picture of the window; on a computer without a GPU the preview cannot draw, and its notice would cover the tracks. */
async function shot(app: Awaited<ReturnType<typeof open>>, file: string) {
  if (app.shows('id:error-notice-close')) {
    await app.press('id:error-notice-close');
    await app.wait(400);
  }
  await app.screenshot(file);
}

for (const colorScheme of THEMES)
  test(`three subtitle clips nest as a track composition (${colorScheme})`, async () => {
    const app = await open('./timeline-nest-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.settings': ZH },
    });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.wait(4000);
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'subs');
    await app.waitFor('id:palette-row-composition:subs', { timeout: 5000 });
    await app.press('id:palette-row-composition:subs');
    await app.wait(1500);
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-sub1/line1', { timeout: 10000 });
    await app.keyboard.press('f7');
    await app.wait(600);
    await shot(app, out(`timeline-nest-clips-before-${colorScheme}`));

    // the three subtitles picked, then the menu of one of them
    await app.keyboard.press('f8');
    await app.wait(400);
    await app.choose('id:timeline-clip-sub3/line3', '嵌套为轨道合成');

    // one clip in their place, on the highest of their tracks, from 0.5 s to 6.5 s
    await app.waitFor('id:timeline-clip-sub3/line1', { timeout: 8000 });
    expect(app.shows('id:timeline-clip-sub1/line1')).toBe(false);
    expect(app.shows('id:timeline-clip-sub2/line2')).toBe(false);
    expect(app.shows('id:timeline-clip-logo/mark')).toBe(true);
    const nested = app.layout('id:timeline-clip-sub3/line1')!;
    const ground = app.layout('id:timeline-clip-main/ground')!;
    expect(nested.width).toBeGreaterThan(ground.width * 0.7);
    expect(nested.width).toBeLessThan(ground.width * 0.8);
    await app.wait(800);
    await shot(app, out(`timeline-nest-clips-after-${colorScheme}`));

    // 打开: the new composition, its three tracks holding the subtitles
    await app.press('id:notice-action');
    await app.waitFor('id:timeline-clip-sub1/line1', { timeout: 8000 });
    expect(app.shows('id:timeline-clip-sub2/line2')).toBe(true);
    expect(app.shows('id:timeline-clip-sub3/line3')).toBe(true);
    expect(app.shows('id:timeline-clip-main/ground')).toBe(false);
    // it opens in a tab of the kind it is, a TSX file's, so the preview finds it
    expect(app.shows('id:tab-tsx-compositions/line1.tsx')).toBe(true);
    await app.wait(800);
    await shot(app, out(`timeline-nest-clips-inside-${colorScheme}`));

    // back in subs, the undo key puts the three clips back where they were
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'subs');
    await app.waitFor('id:palette-row-composition:subs', { timeout: 5000 });
    await app.press('id:palette-row-composition:subs');
    await app.waitFor('id:timeline-clip-sub3/line1', { timeout: 8000 });
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-clip-sub1/line1', { timeout: 8000 });
    expect(app.shows('id:timeline-clip-sub2/line2')).toBe(true);
    expect(app.shows('id:timeline-clip-sub3/line3')).toBe(true);
    expect(app.shows('id:timeline-clip-sub3/line1')).toBe(false);
  }, 120000);
