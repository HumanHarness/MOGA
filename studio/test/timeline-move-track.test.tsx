// A clip dragged up or down on the web target, in a track composition: shot-b dragged up lands in the gap on the track
// above (move_elements with track), at the same time, written once when let go; the title dragged down into the middle of the shot
// under it, it covers nothing and stays; a shot dragged into the one before it stops against it (docs/decisions/
// timeline.md#move); one undo puts each back. Pictures land in out/studio-nsh/timeline-move-track-*.png.
// With the clip halves off (docs/decisions/timeline.md#halves): a drag on a clip's body as without them.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-move-track.test.tsx
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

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
    await openTimeline(app, 'cut');
    await app.screenshot(out(`timeline-move-track-before-${colorScheme}`));
    const before = app.layout('id:timeline-clip-v1/shot-b')!;
    const destination = app.layout('id:timeline-row-v2')!;
    const lane = app.layout('id:timeline-row-v1')!.y - destination.y;

    // up onto track 2, after title: it lands there at the same time
    await app.drag('id:timeline-clip-v1/shot-b', { x: 0, y: -lane });
    await app.waitFor('id:timeline-clip-v2/shot-b', { timeout: 5000 });
    const after = app.layout('id:timeline-clip-v2/shot-b')!;
    expect(Math.abs(after.y - destination.y)).toBeLessThan(4);
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    await app.screenshot(out(`timeline-move-track-after-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-clip-v1/shot-b', { timeout: 5000 });
    expect(Math.abs(app.layout('id:timeline-clip-v1/shot-b')!.y - before.y)).toBeLessThan(2);

    // down onto track 1, into the middle of the first shot: no gap there holds it, so it stays, covering nothing
    const title = app.layout('id:timeline-clip-v2/title')!;
    await app.drag('id:timeline-clip-v2/title', { x: 0, y: lane });
    await app.wait(2000);
    expect(app.shows('id:timeline-clip-v1/shot-a-2')).toBe(false);
    expect(Math.abs(app.layout('id:timeline-clip-v2/title')!.y - title.y)).toBeLessThan(2);

    // shot-b (3 to 6 s) dragged 1 s later, then 2 s back: it stops against shot-a's end, at 3 s
    const shotA = app.layout('id:timeline-clip-v1/shot-a')!;
    const b0 = app.layout('id:timeline-clip-v1/shot-b')!;
    const perSecond = b0.width / 3;
    await app.drag('id:timeline-clip-v1/shot-b', { x: perSecond, y: 0 });
    // The drag already shows the new position. The scrollbar appears once the move is read back.
    await app.waitFor('id:timeline-time-thumb', { timeout: 5000 });
    expect(Math.abs(app.layout('id:timeline-clip-v1/shot-b')!.x - (b0.x + perSecond))).toBeLessThan(3);
    await app.drag('id:timeline-clip-v1/shot-b', { x: -2 * perSecond, y: 0 });
    await app.waitUntil(() => !app.shows('id:timeline-time-thumb'), { timeout: 5000 });
    expect(Math.abs(app.layout('id:timeline-clip-v1/shot-b')!.x - b0.x)).toBeLessThan(3);
    expect(Math.abs(app.layout('id:timeline-clip-v1/shot-a')!.width - shotA.width)).toBeLessThan(2);
    expect(app.shows('id:timeline-clip-v1/shot-a-2')).toBe(false);
    await app.screenshot(out(`timeline-move-track-stop-${colorScheme}`));
    for (let k = 0; k < 2; k++) {
      await app.keyboard.press('mod+z');
      await app.wait(1500);
    }
    expect(Math.abs(app.layout('id:timeline-clip-v1/shot-b')!.x - b0.x)).toBeLessThan(2);
  }, 120000);
