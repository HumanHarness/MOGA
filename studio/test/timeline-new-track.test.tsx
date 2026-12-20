// A clip dragged to the line between two tracks, or above the top one, on the web target (issue 2166, docs/decisions/
// timeline.md §7.3): let go, a new track is added there and takes it, in one change
// (move_elements new_track), and one undo takes the track and the move back. Pictures land in
// out/studio-nsh/timeline-new-track-*.png.
// With the clip halves off (docs/decisions/timeline.md#halves): a drag on a clip's body as without them.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-new-track.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** A lane's height (timeline-panel.tsx). */
const LANE = 32;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip dragged between two tracks makes a new track there (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.timeline.halves': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    // the preview's engine is not needed here: the timeline is the Studio's own
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.wait(4000);
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.wait(1500);
    await app.press('id:rail-timeline');
    // a clip of a TSX track composition is named by its path, <track>/<clip>
    await app.waitFor('id:timeline-clip-v2/title', { timeout: 10000 });
    await app.wait(600);
    const before = app.layout('id:timeline-clip-v2/title')!;
    await app.screenshot(out(`timeline-new-track-before-${colorScheme}`));

    // half a lane up: the clip's middle on the line between track 3 and track 2 (the line it shows while held is
    // checked in test/timeline-new-track.test.ts: the web target cannot hold a drag)
    await app.drag('id:timeline-clip-v2/title', { x: 0, y: -LANE / 2 });
    await app.wait(2000);
    expect(app.shows('id:timeline-new-track-line')).toBe(false);
    // a new track (v4) between them, the title on it at the same time, and track 2 kept, empty
    expect(app.shows('id:timeline-row-v4')).toBe(true);
    const after = app.layout('id:timeline-clip-v4/title')!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
    expect(app.shows('id:timeline-row-v2')).toBe(true);
    expect(Math.abs(app.layout('id:timeline-row-v2')!.y - (before.y + LANE))).toBeLessThan(4);
    await app.keyboard.press('escape');
    await app.wait(500);
    await app.screenshot(out(`timeline-new-track-after-${colorScheme}`));
    // one undo takes the track and the move back
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(app.shows('id:timeline-row-v4')).toBe(false);
    expect(Math.abs(app.layout('id:timeline-clip-v2/title')!.y - before.y)).toBeLessThan(2);

    // above the top track: a new track on top
    await app.drag('id:timeline-clip-v2/title', { x: 0, y: -LANE * 1.5 });
    await app.wait(2000);
    expect(app.shows('id:timeline-row-v4')).toBe(true);
    expect(app.layout('id:timeline-clip-v4/title')!.y).toBeLessThan(app.layout('id:timeline-clip-v3/nest')!.y);
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(app.shows('id:timeline-row-v4')).toBe(false);
  }, 120000);
