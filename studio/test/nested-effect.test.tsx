// A picture effect on a nested composition (studio/features/tsx-picked.ts newestPick, core/node-edits.ts oneDrawing):
// three subtitles are nested as in timeline-nest-clips.test.tsx, the clip in their place is pressed on the timeline, and
// 硬投影 chosen in the palette goes on it: the clip keeps its place and length, its layer in the tab column holds the
// shadow, and the palette lists it among the layers an effect can be dropped on. Pictures land in
// out/studio-nsh/nested-effect-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--subtitles` (node
// scripts/studio-seed.ts --subtitles), whose `subs` it opens: nsh test --target web test/nested-effect.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`a nested composition takes a shadow from the palette (${colorScheme})`, async () => {
    const app = await open('./timeline-nest-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
    });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.wait(4000);
    await app.film('subs');
    await app.wait(1500);
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-sub1/line1', { timeout: 10000 });
    await app.keyboard.press('f7');
    await app.keyboard.press('f8');
    await app.wait(400);
    await app.choose('id:timeline-clip-sub3/line3', '嵌套为轨道合成');
    await app.waitFor('id:timeline-clip-sub3/line1', { timeout: 8000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    const nested = app.layout('id:timeline-clip-sub3/line1')!;

    // the clip pressed on the timeline is what an effect chosen now goes on
    await app.drag('id:timeline-clip-sub3/line1', { x: 0, y: 0 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', '硬投影');
    await app.waitFor('id:palette-row-effect:shadow-hard', { timeout: 5000 });
    expect(app.shows('id:palette-effect-target-line1')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`nested-effect-palette-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('已给 1 个图层加上「硬投影」')), { timeout: 10000 });
    await app.waitFor('id:tsx-node-shadow1', { timeout: 10000 });
    const now = app.layout('id:timeline-clip-sub3/line1')!;
    expect([now.x, now.width].map(Math.round)).toEqual([nested.x, nested.width].map(Math.round));
    // the preview draws the frame again with the shadow
    await app.wait(4000);
    await app.screenshot(out(`nested-effect-added-${colorScheme}`));

    // one undo takes the shadow away, the next the nesting
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:tsx-node-shadow1'), { timeout: 5000 });
    expect(app.shows('id:timeline-clip-sub3/line1')).toBe(true);
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-clip-sub1/line1', { timeout: 8000 });
  }, 120000);
