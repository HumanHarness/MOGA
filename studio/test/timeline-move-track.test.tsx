// A clip dragged up or down on the web target, in a track composition: the title dragged up lands on the empty track
// above (move_elements with track), at the same time, written once when let go; dragged down into the middle of the shot
// under it, it overwrites that stretch, the shot cut in two around it; one undo puts each back. Pictures land in
// out/studio-nsh/timeline-move-track-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-move-track.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** A lane's height (timeline-panel.tsx). */
const LANE = 32;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip dragged onto another track (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.waitFor('id:tab-composition-cut', { timeout: 5000 });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-title', { timeout: 10000 });
    await app.wait(600);
    await app.screenshot(out(`timeline-move-track-before-${colorScheme}`));
    const before = app.layout('id:timeline-clip-title')!;
    const top = app.layout('id:timeline-row-v3')!;

    // up onto track 3, which is empty: it lands there at the same time
    await app.drag('id:timeline-clip-title', { x: 0, y: -LANE });
    await app.wait(2000);
    const after = app.layout('id:timeline-clip-title')!;
    expect(Math.abs(after.y - top.y)).toBeLessThan(4);
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    await app.screenshot(out(`timeline-move-track-after-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(Math.abs(app.layout('id:timeline-clip-title')!.y - before.y)).toBeLessThan(2);

    // down onto track 1, into the middle of the first shot: it covers that stretch, the shot cut in two around it
    const bottom = app.layout('id:timeline-row-v1')!;
    await app.drag('id:timeline-clip-title', { x: 0, y: LANE });
    await app.waitFor('id:timeline-clip-shot-a-2', { timeout: 5000 });
    await app.wait(1000);
    expect(Math.abs(app.layout('id:timeline-clip-title')!.y - bottom.y)).toBeLessThan(4);
    expect(app.layout('id:timeline-clip-shot-a')!.x + app.layout('id:timeline-clip-shot-a')!.width).toBeLessThan(before.x + 2);
    expect(Math.abs(app.layout('id:timeline-clip-shot-a-2')!.x - (before.x + before.width))).toBeLessThan(2);
    await app.screenshot(out(`timeline-move-track-overwrite-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(app.shows('id:timeline-clip-shot-a-2')).toBe(false);
    expect(Math.abs(app.layout('id:timeline-clip-title')!.y - before.y)).toBeLessThan(2);
  }, 120000);
