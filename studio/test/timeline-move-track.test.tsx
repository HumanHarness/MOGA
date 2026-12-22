// A clip dragged up or down on the web target, in a track composition: the title dragged up lands on the empty track
// above (move_elements with track), at the same time, written once when let go; dragged down into the middle of the shot
// under it, it covers nothing and stays; a shot dragged into the one before it stops against it (docs/decisions/
// timeline.md#move); one undo puts each back. Pictures land in out/studio-nsh/timeline-move-track-*.png.
// With the clip halves off (docs/decisions/timeline.md#halves): a drag on a clip's body as without them.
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
      storage: { 'moga.ask-analytics': 'off', 'moga.timeline.halves': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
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

    // down onto track 1, into the middle of the first shot: no gap there holds it, so it stays, covering nothing
    await app.drag('id:timeline-clip-title', { x: 0, y: LANE });
    await app.wait(2000);
    expect(app.shows('id:timeline-clip-shot-a-2')).toBe(false);
    expect(Math.abs(app.layout('id:timeline-clip-title')!.y - before.y)).toBeLessThan(2);

    // shot-b (3 to 6 s) dragged 1 s later, then 2 s back: it stops against shot-a's end, at 3 s
    const shotA = app.layout('id:timeline-clip-shot-a')!;
    const b0 = app.layout('id:timeline-clip-shot-b')!;
    const perSecond = b0.width / 3;
    await app.drag('id:timeline-clip-shot-b', { x: perSecond, y: 0 });
    await app.waitUntil(() => Math.abs(app.layout('id:timeline-clip-shot-b')!.x - (b0.x + perSecond)) < 3, { timeout: 5000 });
    await app.drag('id:timeline-clip-shot-b', { x: -2 * perSecond, y: 0 });
    await app.waitUntil(() => Math.abs(app.layout('id:timeline-clip-shot-b')!.x - b0.x) < 3, { timeout: 5000 });
    expect(Math.abs(app.layout('id:timeline-clip-shot-a')!.width - shotA.width)).toBeLessThan(2);
    expect(app.shows('id:timeline-clip-shot-a-2')).toBe(false);
    await app.screenshot(out(`timeline-move-track-stop-${colorScheme}`));
    for (let k = 0; k < 2; k++) {
      await app.keyboard.press('mod+z');
      await app.wait(1500);
    }
    expect(Math.abs(app.layout('id:timeline-clip-shot-b')!.x - b0.x)).toBeLessThan(2);
  }, 120000);
